import { FlowField } from '../nav/flow-field.js';
import type { NavGrid } from '../nav/nav-grid.js';
import { RIVER_HALF, type ForestMap, type Point } from '../world/forest-map.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Feedback } from '../game/feedback.js';
import { smoothstep } from '../util/math.js';
import { CREW, KEEPER } from '../config.js';
import { TEACUPS } from '../world/props.js';
import { Pumpkin, TEACUP_ID, type Pumpkins } from './pumpkin.js';


/**
 * The old teacup by the brook ("so big you could bathe in it") is the river's ferry. On land it is pushed like a
 * pumpkin (`Pumpkins.cup`, too heavy for fewer than `required` Wicks), down the flow field to the landing at the foot
 * of Well Lane, where it slides into the water and floats. Moored at either bank, it takes the Keeper and every Wick
 * following near when the Keeper steps to it: they hop in, it spins slowly across with the current pulling it into a
 * curve, and they hop out on the other bank. Saved once launched (`Progress.teacup`); each hour it waits at the near bank.
 */
export const TEACUP = {
  /** Where it has stood since someone fled their supper (the prop plan's teacup). */
  home: TEACUPS[0],
  /**
   * Its foot (the footprint the Wicks walk round), where its pushers stand (`reach`: chests on the foot, under the
   * bowl), what it collides as against trees and rocks (`body`, the bowl), how many push it and its pace.
   */
  radius: 0.74, reach: 0.95, body: 1.05, required: 24, extra: 8, pace: 0.62,
  /** Its crowd reaches round its sides too (radians either side of straight behind), so they stand three rows deep, not five. */
  flank: 1.95,
  /** Where Well Lane meets the river. */
  crossing: {x:3,z:-45.5},
  /** Moored this far from the river's middle; the bank step this far past its edge; launched from this far past it. */
  moor: 2.15, step: 0.7, launchFrom: 1.6,
  /** Seconds to slide in; to wait for everyone to hop in; to cross; a hop in or out. */
  launch: 1.8, boarding: 1.1, ride: 6.5, hop: 0.55,
  /** The Keeper boards standing within `board` metres of the step for `boardTime` seconds; Wicks within `gather` come. */
  board: 1.6, boardTime: 0.5, gather: 10,
  /** Its foot sits this far under the surface afloat; the current pulls it this far downstream mid-crossing. */
  draft: 0.32, drift: 0,
} as const;

/** Passenger deck is flat, 28 cm above the river. */
export function floorAt(_radius: number): number { return TEACUP.draft + .28; }

/** Where the riders stand: rings on the floor round the Keeper, then a heap on top of them, a ring per layer smaller. */
const SEAT_RINGS: readonly (readonly [number, number, number])[] = [
  // radius, count, layer
  [0.46, 7, 0], [0.7, 11, 0], [0.9, 14, 0], [0.32, 6, 1], [0.6, 10, 1], [0.84, 14, 1], [0.45, 8, 2], [0.75, 13, 2],
];
const SEATS: { x: number; z: number; y: number }[] = [];
for (const [radius, count, layer] of SEAT_RINGS) {
  for (let i = 0; i < count; i++) {
    const angle = (i + (layer % 2) * 0.5) / count * Math.PI * 2 + radius * 3;
    SEATS.push({ x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, y: floorAt(radius) + layer * 0.3 });
  }
}
// Extra tiers track the field limit, so a full crew never gets silently split at the bank.
for (let layer = 3; SEATS.length < CREW.fieldLimit; layer++) {
  const count = Math.min(17, CREW.fieldLimit - SEATS.length);
  for (let i = 0; i < count; i++) {
    const radius = i < 6 ? 0.32 : 0.65, ringCount = i < 6 ? Math.min(6, count) : count - 6;
    const angle = (i < 6 ? i : i - 6) / ringCount * Math.PI * 2 + layer * 0.4;
    SEATS.push({ x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, y: floorAt(radius) + layer * 0.3 });
  }
}
export const TEACUP_SEATS = SEATS.length;

export type TeacupStage = 'land' | 'launch' | 'moored' | 'ferry';

/** How far from its middle it stands in the camera's way (its rim is about a metre out). */
const COVER = 1.25;

/** What the ferry moves besides itself: the crew it boards (hops in to seats and out to the bank). */
export interface TeacupCrew {
  /** Every Wick following within `radius` of (x, z) hops in to a seat; how many came. */
  board(x: number, z: number, radius: number, seats: number): number;
  /** Every rider hops out to the bank round (x, z), on the side away from the water (`awayX`, `awayZ`). */
  alight(x: number, z: number, awayX: number, awayZ: number): void;
}

export class Teacup {
  stage: TeacupStage = 'land';
  stageTime = 0;
  /** The load the crew pushes while it is on land (`TEACUP_ID`); its place is the cup's there. */
  readonly load: Pumpkin;
  /** Where it is, which way its handle points (`yaw`, radians as a heading) and how far it has spun on the crossing. */
  x: number = TEACUP.home.x;
  z: number = TEACUP.home.z;
  yaw: number = TEACUP.home.yaw;
  spin = 0;
  /** Height of its foot (world). */
  y = 0;
  px = this.x;
  pz = this.z;
  pyaw = this.yaw;
  pspin = 0;
  py = 0;
  /** Moored (or leaving) at this bank: 0 the near one (Old Jack's side), 1 the far one (the Hollow's). */
  side = 0;
  /** The Keeper is aboard (hopping in, riding, or hopping out until `keeperOut` runs out). */
  keeperAboard = false;
  /** No boarding (a boss battle holds the Keeper in its arena). */
  locked = false;
  /**
   * The ferry is the last hour's crossing (Oct 11 2026, Ricardo: being able to push it "before the last hour ... doesn't
   * make any sense"): before then it stands at home and no Wick takes it up (its load is locked, its label hidden).
   */
  inSeason = false;
  /** Seconds the Keeper has stood at the step; boarding waits for them to step away after alighting. */
  private waiting = 0;
  private armed = true;
  riders = 0;
  /** Where the Keeper hopped in from and hops out to (the step), and when. */
  readonly hopFrom = { x: 0, z: 0 };
  readonly hopTo = { x: 0, z: 0 };
  /** The crossing, worked out from the river: moorings, bank steps, launch point, the way across and downstream. */
  readonly moorings: [Point, Point];
  readonly steps: [Point, Point];
  readonly launchPoint: Point;
  private readonly across: Point;
  private readonly flow: Point;
  private readonly level: number;
  /** The way to the landing for the crew pushing it. */
  readonly toLanding: FlowField;

  constructor(private readonly map: ForestMap, private readonly grid: NavGrid, private readonly pumpkins: Pumpkins, private readonly keeper: Keeper,
    private readonly crew: TeacupCrew, private readonly feedback: Feedback) {
    // Both decks travel on the same guide cables as the wheel cart.
    const {x,z}=TEACUP.crossing;
    this.across={x:0,z:1};this.flow={x:1,z:0};
    this.level=map.waterAt(x,-45)!.level;
    this.moorings=[{x,z:-42.16},{x,z:-48.84}];
    this.steps=[{x,z:-40.65},{x,z:-50.35}];
    this.launchPoint={x,z:-40};
    this.load = new Pumpkin(TEACUP_ID, 1, TEACUP.home.x, TEACUP.home.z, 'teacup', TEACUP.home.yaw,
      { radius: TEACUP.radius, required: TEACUP.required, extra: TEACUP.extra, reach: TEACUP.reach, pose: 1, flank: TEACUP.flank });
    this.toLanding = new FlowField(grid);
    // Its crowd is big, and it starts beside the brook: a place a Wick cannot stand in is never handed out.
    this.load.standable = (x, z) => map.isClear(x, z, 0.14) && !map.waterAt(x, z, 0.1);
  }

  /** The surface it floats on (its foot sits `draft` under it). */
  get afloatY(): number { return this.level - TEACUP.draft; }
  get launched(): boolean { return this.stage !== 'land'; }
  get ferrying(): boolean { return this.stage === 'ferry'; }

  /** A new hour: on land at home (not yet launched: an hour played again starts it there too), or moored at the near bank. */
  reset(launched: boolean): void {
    this.stageTime = 0; this.spin = 0; this.keeperAboard = false; this.waiting = 0; this.armed = true; this.riders = 0; this.staged = -1;
    const load = this.load;
    load.slots.fill(-1); load.carriers = 0; load.locked = false; load.state = 'rest'; load.stateTime = 0;
    if (launched) {
      this.stage = 'moored'; this.side = 0;
      this.x = this.moorings[0].x; this.z = this.moorings[0].z; this.y = this.afloatY;
      this.yaw = 0;
      this.pumpkins.cup = null;
    } else {
      this.stage = 'land'; this.side = 0;
      load.x = load.px = TEACUP.home.x; load.z = load.pz = TEACUP.home.z; load.heading = load.course = TEACUP.home.yaw;
      this.x = load.x; this.z = load.z; this.yaw = TEACUP.home.yaw; this.y = this.map.ground(this.x, this.z);
      this.pumpkins.cup = load;
    }
    this.snap();
  }

  /** The way to the landing changed (thorns burned): rebuild it, and lock the cup while it cannot get there, or out of its hour. */
  refreshRoute(): void {
    this.toLanding.buildFromArea(this.launchPoint.x, this.launchPoint.z, 1.2);
    if (this.stage !== 'land') return;
    const cell = this.grid.nearestOpen(this.load.x, this.load.z, 4);
    this.load.locked = !this.inSeason || cell < 0 || !Number.isFinite(this.toLanding.settle(cell));
  }

  step(dt: number): void {
    this.px = this.x; this.pz = this.z; this.pyaw = this.yaw; this.pspin = this.spin; this.py = this.y;
    this.stageTime += dt;
    if (this.staged >= 0) { this.stageAcross(this.staged); return; }
    if (this.stage === 'land') this.stepLand(dt);
    else if (this.stage === 'launch') this.stepLaunch();
    else if (this.stage === 'moored') this.stepMoored(dt);
    else this.stepFerry();
  }

  private stepLand(dt: number): void {
    const load = this.load, pumpkins = this.pumpkins;
    load.px = load.x; load.pz = load.z;
    load.stateTime += dt;
    if (pumpkins.heave(load)) pumpkins.push(load, this.toLanding, dt, TEACUP.pace, TEACUP.body);
    else pumpkins.aim(load, this.toLanding, dt);
    this.x = load.x; this.z = load.z; this.y = this.map.ground(this.x, this.z);
    // It turns with the push, its handle trailing.
    if (load.state === 'carried') this.yaw = load.heading + Math.PI;
    const dx = load.x - this.launchPoint.x, dz = load.z - this.launchPoint.z;
    if (load.state === 'carried' && dx * dx + dz * dz < 0.9 * 0.9) {
      // At the water's edge: the pushers let go and it slides in.
      load.state = 'gone'; load.slots.fill(-1); pumpkins.cup = null;
      this.stage = 'launch'; this.stageTime = 0;
      this.hopFrom.x = this.x; this.hopFrom.z = this.z;
      this.feedback.teacupLaunched(this);
    }
  }

  /** Off the bank into the water: it slides to its mooring and settles afloat, rocking. */
  private stepLaunch(): void {
    const t = Math.min(1, this.stageTime / TEACUP.launch), ease = t * t * (3 - 2 * t), moor = this.moorings[0];
    this.x = this.hopFrom.x + (moor.x - this.hopFrom.x) * ease; this.z = this.hopFrom.z + (moor.z - this.hopFrom.z) * ease;
    const ground = this.map.ground(this.x, this.z);
    this.y = Math.max(this.afloatY, ground) * (1 - smoothstep(0.35, 0.8, t)) + this.afloatY * smoothstep(0.35, 0.8, t);
    if (t >= 1) { this.stage = 'moored'; this.side = 0; this.stageTime = 0; this.armed = true; this.waiting = 0; }
  }

  /** Waiting at a bank for the Keeper to step to it. */
  boardNow(){
    if(this.stage!=='moored'||this.keeperAboard||this.locked||!this.inSeason)return;
    const p=this.steps[this.side];
    if(Math.hypot(this.keeper.x-p.x,this.keeper.z-p.z)>=TEACUP.board)return;
    this.armed=true;this.waiting=TEACUP.boardTime;this.stepMoored(0);
  }
  private stepMoored(dt: number): void {
    const moor = this.moorings[this.side], step = this.steps[this.side], keeper = this.keeper;
    this.x = moor.x; this.z = moor.z; this.y = this.afloatY;
    if (this.keeperAboard) {
      // Hopping out onto the bank.
      if (this.stageTime >= TEACUP.hop) this.keeperAboard = false;
      return;
    }
    const dx = keeper.x - step.x, dz = keeper.z - step.z, near = dx * dx + dz * dz < TEACUP.board * TEACUP.board;
    if (!near) { this.armed = true; this.waiting = 0; return; }
    if (!this.armed || keeper.dazed > 0 || this.locked || !this.inSeason) return;
    this.waiting += dt;
    if (this.waiting < TEACUP.boardTime) return;
    // All aboard: the Keeper hops in, and the crew round them after.
    this.keeperAboard = true; this.armed = false; this.waiting = 0;
    this.hopFrom.x = keeper.x; this.hopFrom.z = keeper.z;
    this.riders = this.crew.board(keeper.x, keeper.z, TEACUP.gather, TEACUP_SEATS);
    this.stage = 'ferry'; this.stageTime = 0;
    this.feedback.teacupBoarded(this);
  }

  /**
   * A cutscene's crossing (the finale carries the Heart Lantern home in it): `t` 0..1 from the far bank's mooring to the
   * near one, spinning and swung downstream as a ride is, no one boarding or alighting; null hands it back to the night,
   * moored at the near bank (it is wherever the Keeper left it before). The night's own steps leave it alone meanwhile.
   */
  stageCrossing(t: number | null): void {
    if (t === null) {
      if (this.staged < 0) return;
      this.staged = -1;
      this.stage = 'moored'; this.side = 0; this.stageTime = 0; this.spin = this.pspin = 0; this.armed = false; this.riders = 0;
      this.x = this.px = this.moorings[0].x; this.z = this.pz = this.moorings[0].z; this.y = this.py = this.afloatY;
      return;
    }
    if (this.staged < 0) { this.stage = 'ferry'; this.keeperAboard = false; this.pumpkins.cup = null; }
    this.staged = Math.max(0, Math.min(1, t));
    this.stageAcross(this.staged);
  }
  /** Where a staged crossing (`stageCrossing`) has it, `t` of the way. */
  private stageAcross(t: number): void { this.crossAt(this.moorings[1], this.moorings[0], t); }

  /** On its way across, `t` of the way from `from` to `to`: easing off and in, swung downstream by the current, yawing slightly with the current. */
  private crossAt(from: { x: number; z: number }, to: { x: number; z: number }, t: number): void {
    const ease = t * t * (3 - 2 * t), swing = Math.sin(t * Math.PI) * TEACUP.drift;
    this.x = from.x + (to.x - from.x) * ease + this.flow.x * swing;
    this.z = from.z + (to.z - from.z) * ease + this.flow.z * swing;
    this.spin = 0; this.y = this.afloatY;
  }
  /** A cutscene's crossing in progress (0..1), or -1. */
  private staged = -1;
  /** The top of its rim over (x, z), or -Infinity off it (the follow camera keeps its lens on the Keeper's side of it, as of a roof). */
  coverAt(x: number, z: number): number {
    // (Not while the Keeper rides in it: the lens looks down into it then.)
    if (this.keeperAboard) return -Infinity;
    const dx = x - this.x, dz = z - this.z;
    return dx * dx + dz * dz < COVER * COVER ? this.y + floorAt(1.02) : -Infinity;
  }

  /** Its floor's height inside at `radius` metres from its middle (where a seated Wick sits), over the water it floats on. */
  floorY(radius = 0): number { return this.y + floorAt(radius); }

  /** Across the river, spinning slowly, swung downstream by the current on the way. */
  private stepFerry(): void {
    const from = this.moorings[this.side], to = this.moorings[1 - this.side];
    const t = Math.min(1, Math.max(0, this.stageTime - TEACUP.boarding) / TEACUP.ride);
    this.crossAt(from, to, t);
    if (t < 1) return;
    // Over: everyone hops out onto the far step, and the cup waits there (it spun a whole turn: its handle is back).
    this.spin = 0; this.pspin = 0;
    this.side = 1 - this.side;
    const step = this.steps[this.side], away = this.side === 0 ? 1 : -1;
    this.hopFrom.x = this.x; this.hopFrom.z = this.z; this.hopTo.x = step.x; this.hopTo.z = step.z;
    this.crew.alight(step.x, step.z, this.across.x * away, this.across.z * away);
    this.riders = 0;
    this.stage = 'moored'; this.stageTime = 0; this.armed = false;
    this.feedback.teacupLanded(this);
  }

  /**
   * Where the Keeper is while aboard (x, z and height of their feet over the ground there): hopping in from where
   * they stood, standing in the middle, or hopping out onto the step. False when they are not aboard.
   */
  keeperPose(out: { x: number; z: number; lift: number; heading: number }): boolean {
    if (!this.keeperAboard) return false;
    const inside = this.y + floorAt(0);
    if (this.stage === 'ferry' && this.stageTime < TEACUP.hop) {
      out.heading = Math.atan2(this.x - this.hopFrom.x, this.z - this.hopFrom.z);
      return this.hop(this.hopFrom.x, this.hopFrom.z, null, this.stageTime / TEACUP.hop, inside, out);
    }
    if (this.stage === 'moored') {
      out.heading = Math.atan2(this.hopTo.x - this.x, this.hopTo.z - this.z);
      return this.hop(this.hopFrom.x, this.hopFrom.z, this.hopTo, this.stageTime / TEACUP.hop, inside, out);
    }
    // Riding: turning with the cup, from facing the far bank.
    out.heading = Math.atan2(-this.across.x, -this.across.z) + (this.side === 0 ? 0 : Math.PI) + this.spin;
    out.x = this.x; out.z = this.z; out.lift = inside - this.map.ground(this.x, this.z);
    return true;
  }

  /** A hop between the cup's middle and a point on the bank (in when `to` is null, out to `to` otherwise). */
  private hop(x: number, z: number, to: Point | null, t: number, inside: number, out: { x: number; z: number; lift: number }): boolean {
    const u = Math.min(1, t), ease = u * u * (3 - 2 * u);
    const ax = to ? this.x : x, az = to ? this.z : z, bx = to ? to.x : this.x, bz = to ? to.z : this.z;
    out.x = ax + (bx - ax) * ease; out.z = az + (bz - az) * ease;
    const fromY = to ? inside : this.map.ground(x, z), toY = to ? this.map.ground(to.x, to.z) : inside;
    out.lift = fromY + (toY - fromY) * ease + Math.sin(u * Math.PI) * 0.75 - this.map.ground(out.x, out.z);
    return true;
  }

  /** Is (x, z) over the river from Old Jack (in the Hollow's woods)? */
  farSide(x: number, z: number): boolean {
    const hit = this.map.riverAt(x, z, 60);
    // Left of the flow is Old Jack's side all along the river (it runs west to east, the Hollow north of it).
    return !!hit && (x - hit.x) * -hit.dirZ + (z - hit.z) * hit.dirX < 0;
  }

  /** On land the cup is solid to the Keeper: they are kept out of its bowl. */
  shoulder(keeper: Keeper): void {
    if (this.stage !== 'land') return;
    const dx = keeper.x - this.x, dz = keeper.z - this.z, rim = TEACUP.body + KEEPER.radius, near = dx * dx + dz * dz;
    if (near >= rim * rim || near < 1e-8) return;
    const d = Math.sqrt(near);
    keeper.x = this.x + dx / d * rim; keeper.z = this.z + dz / d * rim;
  }

  /** Seat `seat`'s place (x, z) and the height of a Wick's foot there (world). */
  seatPose(seat: number, out: { x: number; z: number; y: number }): void {
    if(seat>=0&&seat<8){
      // Two rows keep the centre clear for Lofi and avoid the side rails.
      out.x=this.x+((seat%4)-1.5)*.359;
      out.z=this.z+(seat<4?-.54:.54);
      out.y=this.floorY();
      return;
    }
    const s = SEATS[Math.min(seat, SEATS.length - 1)], turn = this.yaw + this.spin, cos = Math.cos(turn), sin = Math.sin(turn);
    out.x = this.x + s.x * cos + s.z * sin; out.z = this.z - s.x * sin + s.z * cos; out.y = this.y + s.y;
  }

  private snap(): void { this.px = this.x; this.pz = this.z; this.pyaw = this.yaw; this.pspin = this.spin; this.py = this.y; }
}
