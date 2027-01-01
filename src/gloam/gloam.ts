import { GLOAM, KEEPER, LANTERNS, LIGHT } from '../config.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NavGrid } from '../nav/nav-grid.js';
import { FlowField } from '../nav/flow-field.js';
import { stray, type Crew, type ClingTarget } from '../crew/crew.js';
import type { Wick } from '../crew/wick.js';
import type { Keeper } from '../keeper/keeper.js';
import type { LightField } from '../light/light-field.js';
import type { Feedback } from '../game/feedback.js';
import type { Lantern, Lanterns } from '../items/lanterns.js';
import type { Bramble, Brambles } from '../items/brambles.js';

import { Random } from '../util/random.js';
import { turnToward } from '../util/math.js';

/** The Gloam as what everyone else watches for (the Keeper's wariness, the Wicks' fear, Old Jack's worry). */
export interface Threat { readonly present: boolean; readonly x: number; readonly z: number }

export type GloamState = 'dormant' | 'arrive' | 'prowl' | 'watch' | 'stalk' | 'windup' | 'lunge' | 'retreat' | 'flee' | 'charge' | 'recoil'
  // Its fight at the Old Well (`fight`): circling the rim, crouched for a pounce or up in it, stunned, raging, beaten.
  | 'circle' | 'pounce' | 'dazed' | 'rage' | 'beaten';
/** What it does that the game answers (sounds, Granny, the view): the hunt's, and its fight's. */
export type GloamCall = 'watch' | 'strike' | 'lunge' | 'burn' | 'flee' | 'arrive' | 'banished' | 'charge' | 'bite' | 'recoil'
  | 'crash' | 'pounce' | 'land' | 'rage' | 'beaten' | 'repel';

/** Foot rest positions of the model (left side; right mirrors x), at scale 1, +Z forward. */
export const FEET: readonly [number, number][] = [[-1.63, 1.52], [-1.95, 0.6], [-1.99, -0.72], [-1.71, -1.57]];
/** Where on the lower leg a Wick clings: this fraction from the foot toward the hip. */
const CLING_UP = 0.42;
const HIP_HEIGHT = 1.0;
/** Its abdomen at scale 1 (the model's, `BODY` in gloam-shapes.ts): its middle, behind the body's, and its half sizes. */
export const ABDOMEN = { y: 1.16, z: -0.72, size: { x: 0.5, y: 0.4, z: 0.68 } } as const;
/** A Wick on its back stands at least this far (radians) up the abdomen's side. */
const BACK_RISE = 0.45;

/**
 * Where it stands to begin its fight in `ring`, the Keeper at (kx, kz): out at the ring's rim (`GLOAM.fight.rim`) across
 * from them, swung up to 70 degrees either way to a spot it can stand on with nothing tall (the wishing well, a house,
 * a trunk) on the line between them, so they face each other with nothing in between and the lens can see it from
 * behind the Keeper. Shared by its waking scene and the fight, so it never jumps between the two.
 */
export function fightSpot(map: ForestMap, ring: { x: number; z: number; radius: number }, kx: number, kz: number): { x: number; z: number } {
  const dx = ring.x - kx, dz = ring.z - kz, length = Math.sqrt(dx * dx + dz * dz) || 1, across = Math.atan2(dx / length, dz / length);
  const rim = ring.radius * GLOAM.fight.rim;
  let best = { x: ring.x + Math.sin(across) * rim, z: ring.z + Math.cos(across) * rim }, score = -Infinity;
  for (const swing of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.22, -1.22]) {
    const x = ring.x + Math.sin(across + swing) * rim, z = ring.z + Math.cos(across + swing) * rim;
    const value = (map.isClear(x, z, 0.6) ? 2 : 0) + (map.lineClear(kx, kz, x, z, 0.8, false) ? 4 : 0) - Math.abs(swing) * 0.5;
    if (value > score) { score = value; best = { x, z }; }
  }
  return best;
}

/**
 * A Wick's own spot on the abdomen (by `seed`), as a point on the unit sphere round its middle (times `ABDOMEN.size`,
 * on its hide): at least `BACK_RISE` up its side, anywhere round it. The view stands the Wick there; its light is there.
 */
export function backSpot(seed: number, out: { x: number; y: number; z: number }): void {
  const rise = BACK_RISE + ((seed * 7.31) % 1) * (Math.PI / 2 - BACK_RISE - 0.15), round = ((seed * 3.17) % 1 - 0.5) * Math.PI * 1.8;
  out.x = Math.cos(rise) * Math.sin(round); out.y = Math.sin(rise); out.z = Math.cos(rise) * Math.cos(round);
}
/** The mouth, at scale 1: front of the body, under the eyes. */
const MOUTH = { forward: 1.35, height: 0.85 };

/**
 * The Gloam: a spider as wide as a cottage that hunts the dark between the trees. It will not walk into bright
 * light, so a crew that stays together is safe; it feels along the light's edge, moves in quick bursts and freezes,
 * watches for a Wick left alone, hisses, and pounces. It keeps well away from Old Jack and from thorns on fire, starts
 * back from a flame landing by it or a lantern catching near it, and climbs over the houses in its way. Wicks thrown
 * onto its legs burn it, and enough burning drives it off for a while.
 */
export class Gloam implements ClingTarget {
  state: GloamState = 'dormant';
  stateTime = 0;
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  /** How fast it moved over its last step (m/s): thrown Wicks lead it. */
  vx = 0;
  vz = 0;
  heading = 0;
  pheading = 0;
  speed = 0;
  /** 0..1 rearing up before a lunge. */
  rear = 0;
  /** Accumulated burn from clinging Wicks; resets after it flees. */
  damage = 0;
  /** 0..1 how much it is burning right now (presentation). */
  burning = 0;
  /** 0..1 pulse when it shakes its legs. */
  shake = 0;
  /** 0..1 how afraid it is (light, fire, a flame landing by it, burning): the view pulls its legs in and rears it. */
  fear = 0;
  /** 0..1 how near the light ahead comes to what it will walk into: the view's front legs feel toward it. */
  wary = 0;
  /** Which side of it that light lies (its model's local x: below 0 the side of legs 0-3, above 0 of legs 4-7). */
  feelSide = 0;
  /** Seconds until it may strike again. */
  cooldown = 0;
  target: Wick | null = null;
  /** How fierce tonight is (0 on night 1). */
  aggression = 0;
  /** The beacon it guards while it is being kindled (the finale), or null. */
  guarding: Lantern | null = null;
  /** Driven off for good: the beacon caught. */
  banished = false;
  /** Sent away at the bell: it walks off into the dark and is gone for the hour. */
  private withdrawn = false;
  /**
   * Its fight at the Old Well (`beginFight`; null while it hunts): the ring of thorns it fights in. `fightPhase` is the
   * third it is in; `lane` its charge's way (`locked` once its aim is fixed) and `drop` where its pounce comes down;
   * `air` how high it is up in a pounce (metres). Beaten (`beaten`), it is gone for good.
   */
  fight: { x: number; z: number; radius: number } | null = null;
  fightPhase = 0;
  beaten = false;
  readonly lane = { fromX: 0, fromZ: 0, toX: 0, toZ: 0, locked: false };
  readonly drop = { x: 0, z: 0, locked: false };
  air = 0;
  /** Beaten, how far it has burned away (0..1: its end scene draws it shrivelling, `gloamDefeat`). Presentation. */
  wither = 0;
  private circleFor = 0;
  private orbit = 1;
  private charges = 0;
  private bit = false;
  private goalX = 0;
  private goalZ = 0;
  private fieldGoalX = Infinity;
  private fieldGoalZ = Infinity;
  private fieldAge = 0;
  private readonly field: FlowField;
  /** Walking distances from where it stands, when it picks somewhere to go (only places it can reach). */
  private readonly reach: FlowField;
  /** Seconds it has tried to walk without getting anywhere (a light it will not cross, a tight spot): it thinks again. */
  private stuck = 0;
  private progressX = 0;
  private progressZ = 0;
  private progressTime = 0;
  private shakeTimer: number = GLOAM.shakeInterval;
  private brightTime = 0;
  /** Each state's one-off (its call, its new goal) has happened. */
  private called = false;
  private watchFor = 4;
  private stepTimer = 0;
  private strikeCooldown = 9;
  /** Seconds until it may come for the Keeper (see `considerCharge`), how often it does this hour (0 never), and the Wicks on its legs last step. */
  private chargeTimer = 0;
  private chargeEvery = 0;
  private clingers = 0;
  private readonly random = new Random(777);
  /** The Wicks it carries in its fangs (held, `GLOAM.carry`), oldest first; and how far the oldest has struggled (0..1). */
  readonly carried: Wick[] = [];
  struggle = 0;
  private readonly legScratch = { x: 0, z: 0, y: 0 };
  private readonly direction = { x: 0, z: 0 };
  private readonly position = { x: 0, z: 0 };
  private readonly darkSpot = { x: 0, z: 0 };
  private readonly spot = { x: 0, y: 0, z: 0 };
  private readonly scale = GLOAM.scale;
  private lanterns: Lanterns | null = null;
  private brambles: Brambles | null = null;
  /** The steady lights its grid was last closed for (see `closePools`), whether it was guarding then, and the fires. */
  private poolsFor: readonly unknown[] | null = null;
  private poolsGuarding = false;
  private poolsFires = 0;
  /** Which lanterns were lit when it last looked (one catching near it makes it start back). */
  private readonly litLanterns: boolean[] = [];
  /** In a burst of quick steps (else frozen still), and for how much longer (see `GLOAM.pace`). */
  private bursting = true;
  private burstTime = 0;
  /** What it last recoiled from, and what it is retreating from. */
  private recoilX = 0;
  private recoilZ = 0;
  private awayX = 0;
  private awayZ = 0;

  constructor(private readonly map: ForestMap, private readonly grid: NavGrid, private readonly crew: Crew,
    private readonly keeper: Keeper, private readonly light: LightField, private readonly feedback: Feedback) {
    this.field = new FlowField(grid);
    this.reach = new FlowField(grid);
  }

  get present(): boolean { return this.state !== 'dormant'; }
  /** Going for a Wick: rearing to strike, or lunging. */
  get striking(): boolean { return this.state === 'windup' || this.state === 'lunge'; }

  /**
   * Walking off for good (banished, or withdrawn at the bell). The world steps it while this is true even outside the
   * night, so it does not stand frozen through the toll, the report or the finale.
   */
  get leaving(): boolean { return this.present && (this.banished || this.withdrawn); }

  /** The woods' lanterns, for the pools of light it keeps out of. */
  useWards(lanterns: Lanterns): void { this.lanterns = lanterns; }
  /** The thorns, for the fires it keeps away from. */
  useFires(brambles: Brambles): void { this.brambles = brambles; }

  /** A knot or ring of thorns on fire: being burned by its whole crowd, or just gone up. */
  private static ablaze(barrier: Bramble): boolean {
    return barrier.burning || (barrier.cleared && barrier.clearTime < 4);
  }

  /** The thorns on fire now, one bit each. */
  private fireMask(): number {
    let mask = 0;
    for (const barrier of this.brambles?.list ?? []) if (Gloam.ablaze(barrier)) mask |= 1 << barrier.id;
    return mask;
  }

  /**
   * How deep (x, z) lies in a light or fire it keeps out of (grown by `margin`): Old Jack (`GLOAM.keep.jack`), thorns
   * on fire (`keep.fire` past their reach) and lit lanterns' pools (`LANTERNS.gloamKeep`). 0 outside them all, else
   * metres inside the deepest. The Gloam never steps its body deeper in, and no Wick inside is prey.
   */
  private poolDepth(x: number, z: number, margin = 0): number {
    const jack = this.map.hearth, jx = x - jack.x, jz = z - jack.z;
    let depth = Math.max(0, GLOAM.keep.jack + margin - Math.sqrt(jx * jx + jz * jz));
    if (this.poolsFires) for (const barrier of this.brambles?.list ?? []) {
      if (!(this.poolsFires & (1 << barrier.id))) continue;
      const keep = barrier.plan.r + GLOAM.keep.fire + margin, dx = x - barrier.x, dz = z - barrier.z, squared = dx * dx + dz * dz;
      if (squared < keep * keep) depth = Math.max(depth, keep - Math.sqrt(squared));
    }
    // Guarding the Hallow-fire it braves the lanterns' light as it braves the crowd's (the far landing's lantern
    // stands by its Hollow).
    if (this.guarding) return depth;
    for (const lantern of this.lanterns?.list ?? []) {
      if (!lantern.lit || lantern.beacon) continue;
      const keep = lantern.gloamKeep + margin;
      const dx = x - lantern.x, dz = z - lantern.z, squared = dx * dx + dz * dz;
      if (squared < keep * keep) depth = Math.max(depth, keep - Math.sqrt(squared));
    }
    return depth;
  }

  /**
   * Its grid closes Old Jack's wide berth, the thorns on fire, every lit lantern's pool (to the depth its body keeps
   * out of) and wherever the steady light (the lanterns, the lit windows) is already nearly too bright for it, so its
   * ways round the woods go round the light instead of stopping dead at its edge. Redone whenever the steady lights or
   * the fires change; guarding the Hallow-fire it braves the lanterns and the light, and they open.
   */
  private closePools(): void {
    const statics = this.light.staticLights, fires = this.fireMask();
    if (statics === this.poolsFor && !!this.guarding === this.poolsGuarding && fires === this.poolsFires) return;
    if (statics !== this.poolsFor) this.noticeLanterns();
    this.poolsFor = statics; this.poolsGuarding = !!this.guarding; this.poolsFires = fires;
    const clearance = GLOAM.squeeze + 0.1, jack = this.map.hearth, circles: { x: number; z: number; r: number }[] = [];
    circles.push({ x: jack.x, z: jack.z, r: GLOAM.keep.jack - clearance });
    for (const barrier of this.brambles?.list ?? []) {
      if (fires & (1 << barrier.id)) circles.push({ x: barrier.x, z: barrier.z, r: barrier.plan.r + GLOAM.keep.fire - clearance });
    }
    if (this.guarding) { this.grid.setBarriers(circles); return; }
    for (const lantern of this.lanterns?.list ?? []) {
      if (!lantern.lit || lantern.beacon) continue;
      const keep = lantern.gloamKeep;
      circles.push({ x: lantern.x, z: lantern.z, r: keep - clearance });
    }
    const tolerance = this.tolerance * GLOAM.fear.edge, still = this.light.still;
    this.grid.setBarriers(circles, (x, z) => still.intensityAt(x, z) > tolerance);
  }

  /** The brightest light it walks its body into, tonight. */
  private get tolerance(): number { return GLOAM.lightTolerance * (1 + this.aggression * 0.3); }

  /** A lantern catching near it: it starts back from the new light. */
  private noticeLanterns(): void {
    for (const lantern of this.lanterns?.list ?? []) {
      const was = this.litLanterns[lantern.id] ?? lantern.lit;
      this.litLanterns[lantern.id] = lantern.lit;
      if (was || !lantern.lit || lantern.beacon || this.guarding) continue;
      const dx = lantern.x - this.x, dz = lantern.z - this.z, near = GLOAM.fear.lantern;
      if (dx * dx + dz * dz < near * near) this.recoilFrom(lantern.x, lantern.z, 1);
    }
  }

  /** Every lantern as it stands now (on arriving: one lit while it was away is no surprise). */
  private seeLanterns(): void {
    for (const lantern of this.lanterns?.list ?? []) this.litLanterns[lantern.id] = lantern.lit;
  }

  /**
   * A lit Wick came down near it without catching hold of a leg (thrown short or wide): it starts back from the flame.
   * Mid-pounce, mid-charge or already fleeing it pays no heed.
   */
  scare(x: number, z: number): void {
    if (this.fight) return;
    if (!this.present || this.banished || this.withdrawn) return;
    if (this.state === 'lunge' || this.state === 'charge' || this.state === 'flee' || (this.state === 'recoil' && this.stateTime < 0.35)) return;
    const dx = x - this.x, dz = z - this.z, near = GLOAM.fear.near * this.scale;
    if (dx * dx + dz * dz < near * near) this.recoilFrom(x, z, 0.8);
  }

  /** It starts back from (x, z): rearing, it hops away facing it, and will not strike for a moment. */
  private recoilFrom(x: number, z: number, fright: number): void {
    this.fear = Math.min(1, this.fear + fright);
    if (!this.present || this.state === 'lunge' || this.state === 'charge' || this.state === 'flee') return;
    this.recoilX = x; this.recoilZ = z; this.target = null;
    this.cooldown = Math.max(this.cooldown, GLOAM.fear.calm);
    this.enter('recoil');
    this.feedback.gloamCall('recoil', this.x, this.z);
  }

  /** The finale: while the beacon is being kindled the Gloam goes for the Wicks around it, into brighter light than usual. */
  defend(beacon: Lantern | null): void {
    if (this.banished || this.beaten) return;
    if (beacon && !this.guarding && this.state === 'dormant') this.arrive();
    this.guarding = beacon;
  }

  /** The beacon caught: the Gloam burns, shrieks and flees into the deep woods, gone for the night. */
  banish(): void {
    if (this.banished) return;
    this.banished = true; this.guarding = null;
    this.feedback.gloamCall('banished', this.x, this.z);
    this.dropCaptives();
    this.releaseClingers();
    this.target = null;
    if (this.present) this.enter('flee');
  }

  /** Prepare for a night: hidden in its hollow until it arrives. */
  reset(night: number): void {
    this.state = 'dormant'; this.stateTime = 0; this.damage = 0; this.burning = 0; this.target = null;
    this.fight = null; this.air = 0; this.fightPhase = 0; this.wither = 0;
    this.carried.length = 0; this.struggle = 0;
    this.fear = 0; this.wary = 0; this.feelSide = 0;
    this.guarding = null; this.banished = false; this.withdrawn = false;
    // Nothing of the last hour's gait or strike carries over into the next arrival.
    this.speed = 0; this.rear = 0; this.shake = 0; this.stepTimer = 0; this.brightTime = 0;
    this.aggression = Math.min(1, (night - 1) * 0.25);
    const cooldowns = GLOAM.strikeCooldown;
    this.strikeCooldown = cooldowns[Math.min(night - 1, cooldowns.length - 1)];
    this.cooldown = 4;
    const every = GLOAM.charge.every;
    this.chargeEvery = every[Math.min(night - 1, every.length - 1)];
    this.chargeTimer = this.chargeEvery * (0.6 + this.random.next() * 0.5);
    this.clingers = 0;
    this.x = this.px = this.map.lair.x; this.z = this.pz = this.map.lair.z; this.heading = this.pheading = 0;
  }

  /** Come out of the hollow, somewhere dark and away from the crew. */
  arrive(): void {
    if (this.state !== 'dormant' || this.banished || this.beaten) return;
    // (Wider before giving up: from its far lair, a hundred metres off, it would never be seen.)
    const spot = this.darkSpotNear(this.keeper.x, this.keeper.z, 24, 34) ?? this.darkSpotNear(this.keeper.x, this.keeper.z, 18, 46) ?? this.map.lair;
    this.x = this.px = spot.x; this.z = this.pz = spot.z;
    this.heading = this.pheading = Math.atan2(this.keeper.x - spot.x, this.keeper.z - spot.z);
    this.seeLanterns();
    this.enter('arrive');
    this.feedback.gloamCall('arrive', this.x, this.z);
  }

  /**
   * Its first meeting with the Keeper (the Director's `gloamMeeting` cutscene): a spot `GLOAM.meet.near` metres from them on
   * a line nothing tall stands across (trunks, houses, thorns: the lens looks along it), with a way back out into the
   * dark `meet.back` metres further along the same line; both open to it, out of every pool it keeps out of and out of
   * the water. Prefers the way `heading` looks (the play camera's) and dark ground. No random draws. False when no
   * such line runs from where the Keeper stands.
   */
  meetingSpot(heading: number, out: { x: number; z: number; backX: number; backZ: number }): boolean {
    // Over open ground first; else seen over the thorns (it stands taller than they do).
    return this.meetingLine(heading, out, true) || this.meetingLine(heading, out, false);
  }

  private meetingLine(heading: number, out: { x: number; z: number; backX: number; backZ: number }, thorns: boolean): boolean {
    const keeper = this.keeper;
    let best = Infinity;
    const meet = GLOAM.meet;
    for (const near of meet.near) for (let i = 0; i < meet.angles; i++) {
      const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI * 2 / meet.angles), angle = heading + turn;
      const sin = Math.sin(angle), cos = Math.cos(angle), far = near + meet.back;
      const x = keeper.x + sin * near, z = keeper.z + cos * near, backX = keeper.x + sin * far, backZ = keeper.z + cos * far;
      if (!this.canMeetAt(x, z) || !this.canMeetAt(backX, backZ) || !this.map.lineClear(keeper.x, keeper.z, backX, backZ, meet.sight, thorns)) continue;
      const score = Math.abs(turn) * 2 + this.light.lightAt(x, z) * 2 + this.light.lightAt(backX, backZ) * 3 + Math.abs(near - meet.near[0]) * 0.2;
      if (score < best) { best = score; out.x = x; out.z = z; out.backX = backX; out.backZ = backZ; }
    }
    return best < Infinity;
  }

  /** Room for its body, open in its grid, outside every pool it keeps out of, and dry. */
  private canMeetAt(x: number, z: number): boolean {
    if (!this.map.inside(x, z, 3) || !this.map.isClear(x, z, GLOAM.squeeze, true) || this.map.waterAt(x, z, 1)) return false;
    const cell = this.grid.index(x, z);
    return cell >= 0 && !this.grid.blocked[cell] && this.poolDepth(x, z, 1) <= 0;
  }

  /** The meeting is over (its cutscene placed it): it slips off into the dark to hunt. */
  resume(): void {
    this.target = null; this.speed = 0; this.rear = 0; this.shake = 0; this.fear = 0;
    this.pickProwlGoal();
  }

  /** Midnight: it withdraws into the dark. */
  withdraw(): void {
    if (!this.present) return;
    this.withdrawn = true; this.target = null;
    // At the bell what it holds goes with it into the dark (lost at midnight, not freed to be lost a moment later).
    for (const wick of this.carried) this.crew.forget(wick);
    this.carried.length = 0; this.struggle = 0;
    this.enter('flee'); this.releaseClingers(); this.feedback.gloamCall('flee', this.x, this.z);
    // Until the world steps it again it must not tread in place at its old pace.
    this.speed = 0; this.rear = 0;
  }

  /** The leg a Wick landing at (x, z) grabs: the nearest one, if it landed close to a leg or under the body. */
  legNear(x: number, z: number): number {
    if (!this.present || this.state === 'flee') return -1;
    // In its fight only a dazed one can be caught hold of (its hide turns them otherwise: `repel`).
    if (this.fight && this.state !== 'dazed') return -1;
    let nearest = -1, nearestDistance = Infinity;
    for (let leg = 0; leg < 8; leg++) {
      this.legPoint(leg, this.legScratch);
      const lx = x - this.legScratch.x, lz = z - this.legScratch.z, d = lx * lx + lz * lz;
      if (d < nearestDistance) { nearestDistance = d; nearest = leg; }
    }
    const dx = x - this.x, dz = z - this.z;
    const underBody = dx * dx + dz * dz < (1.9 * this.scale) ** 2;
    return underBody || nearestDistance < (1.2 * this.scale) ** 2 ? nearest : -1;
  }

  /** A leg's clinging point, as a world position. `seed` (0..1) moves it along the leg and a little across, so Wicks on one leg do not stack. */
  legPoint(leg: number, out: { x: number; z: number; y: number }, seed = 0.5): void {
    const side = leg < 4 ? 1 : -1, foot = FEET[leg % 4];
    const up = CLING_UP + (seed - 0.5) * 0.25, across = ((seed * 13) % 1 - 0.5) * 0.12;
    // The leg runs from the foot toward the body along (runX, runZ); `across` moves the point sideways of that.
    const runX = (0.32 - foot[0]) * side, runZ = -foot[1] * 0.5, run = Math.sqrt(runX * runX + runZ * runZ) || 1;
    const lx = foot[0] * side * (1 - up) + 0.32 * side * up - runZ / run * across, lz = foot[1] * (1 - up * 0.5) + runX / run * across;
    const s = this.scale, sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    // Rotate the model's local (x, z) by the heading (yaw about +Y, +Z forward).
    out.x = this.x + (lx * cos + lz * sin) * s;
    out.z = this.z + (-lx * sin + lz * cos) * s;
    out.y = this.map.surfaceAt(out.x, out.z) + HIP_HEIGHT * up * s * 0.9 + 0.1;
  }

  /**
   * Where a clinging Wick is (world, absolute height): at its grip on `leg`, then up toward the hip as it climbs, and on
   * its back from `GLOAM.climb.back` (a spot on the abdomen by `seed`). Gameplay's rough line (its light, its embers);
   * the view seats the Wick on the posed legs and body.
   */
  clingPoint(leg: number, climb: number, seed: number, out: { x: number; z: number; y: number }): void {
    this.legPoint(leg, out, seed);
    if (climb <= 0) return;
    const s = this.scale, sin = Math.sin(this.heading), cos = Math.cos(this.heading), size = ABDOMEN.size, spot = this.spot;
    backSpot(seed, spot);
    const lx = spot.x * size.x, lz = ABDOMEN.z + spot.z * size.z;
    const backX = this.x + (lx * cos + lz * sin) * s, backZ = this.z + (-lx * sin + lz * cos) * s;
    const backY = this.map.surfaceAt(this.x, this.z) + (ABDOMEN.y + spot.y * size.y) * s;
    const k = Math.min(1, climb / GLOAM.climb.back), ease = k * k * (3 - 2 * k);
    out.x += (backX - out.x) * ease; out.z += (backZ - out.z) * ease; out.y += (backY - out.y) * ease;
  }

  /** A throw aimed on its body or within a stride of it: where its body will be `seconds` from now, as it moves now. */
  lead(x: number, z: number, seconds: number, out: { x: number; z: number }): boolean {
    if (!this.present || this.state === 'flee') return false;
    const reach = 2.6 * this.scale;
    if ((x - this.x) ** 2 + (z - this.z) ** 2 > reach * reach) return false;
    out.x = this.x + this.vx * seconds; out.z = this.z + this.vz * seconds;
    return true;
  }

  /** Where a taken Wick is lifted to. */
  mouth(out: { x: number; z: number; y: number }): void {
    const s = this.scale;
    out.x = this.x + Math.sin(this.heading) * MOUTH.forward * s;
    out.z = this.z + Math.cos(this.heading) * MOUTH.forward * s;
    out.y = this.map.surfaceAt(this.x, this.z) + MOUTH.height * s;
  }

  step(dt: number): void {
    this.px = this.x; this.pz = this.z; this.pheading = this.heading;
    this.stateTime += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.shake = Math.max(0, this.shake - dt * 3);
    if (!this.present) return;
    if (this.fight) { this.stepFight(dt); this.afterStep(dt); return; }
    this.closePools();
    this.fieldAge += dt;
    this.burnFromClingers(dt);
    this.fear = Math.max(this.burning, this.fear - dt * GLOAM.fear.decay);
    this.feel(dt);
    if (this.state !== 'flee' && this.state !== 'lunge' && this.state !== 'charge') this.checkBrightness(dt);
    if (this.state !== 'charge' && this.state !== 'flee') this.chargeTimer -= dt;
    // A lantern caught round it while it stood there: it backs out of the light.
    if ((this.state === 'watch' || this.state === 'arrive') && this.poolDepth(this.x, this.z) > 0.5) this.pickProwlGoal();
    this.stepState(dt);
    this.holdCaptives(dt);
    if (this.state !== 'windup' && this.state !== 'charge' && this.state !== 'recoil' && this.state !== 'pounce') this.rear = Math.max(0, this.rear - dt * 3);
    this.afterStep(dt);
  }

  /** Every step's end: its velocity (thrown Wicks lead it), its burning dying down, and its footfalls. */
  private afterStep(dt: number): void {
    this.vx = dt > 0 ? (this.x - this.px) / dt : 0; this.vz = dt > 0 ? (this.z - this.pz) / dt : 0;
    this.burning = Math.max(0, this.burning - dt * 1.5);
    if (this.speed > 0.2 && this.air <= 0) {
      this.stepTimer -= dt * this.speed;
      if (this.stepTimer <= 0) {
        const stride = this.speed > 5 ? 0.62 : 0.85;
        this.stepTimer = stride * this.scale * 0.5;
        this.feedback.gloamStep(this.x, this.z, Math.min(1.4, this.speed / 3.6));
      }
    }
  }

  // ---- Its fight at the Old Well ----

  /** How much of it is left in its fight (1 whole … 0 beaten), for the battle bar. */
  get fightHealth(): number { return Math.max(0, 1 - this.damage / GLOAM.fight.health); }

  /**
   * How soon a blow of its lands where the little Keeper is (seconds; Infinity when none is coming at them): its charge
   * (hunting, or down its lane in its fight) and its pounce. For teaching the roll (`DodgeCoach`).
   */
  get menace(): number {
    const keeper = this.keeper, dx = keeper.x - this.x, dz = keeper.z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (this.state === 'charge' && this.fight) {
      const charge = GLOAM.fight.charge, windup = this.charges > 0 ? charge.windup * 0.6 : charge.windup, speed = charge.speed[this.fightPhase];
      if (this.stateTime < windup) return windup - this.stateTime + distance / speed;
      // Running its lane: only while the Keeper is still ahead of it in the lane.
      const ahead = (dx * Math.sin(this.heading) + dz * Math.cos(this.heading)) / (distance || 1);
      return ahead > 0.8 ? distance / speed : Infinity;
    }
    if (this.state === 'charge') {
      const charge = GLOAM.charge;
      return distance > charge.range ? Infinity : Math.max(0, charge.windup - this.stateTime) + Math.max(0, distance - GLOAM.reach * 0.8) / charge.speed;
    }
    if (this.state === 'pounce') {
      const pounce = GLOAM.fight.pounce, lands = pounce.rise + pounce.track + pounce.fall;
      const under = (keeper.x - this.drop.x) ** 2 + (keeper.z - this.drop.z) ** 2 < (pounce.radius + 1) ** 2;
      return under || !this.drop.locked ? Math.max(0, lands - this.stateTime) : Infinity;
    }
    return Infinity;
  }

  /**
   * Its fight begins in the ring at (x, z): it stands across the ring from the Keeper, whole, and circles. What it held
   * falls free and no Wick clings to it.
   */
  beginFight(ring: { x: number; z: number; radius: number }, phase = 0): void {
    this.fight = ring;
    this.dropCaptives(); this.releaseClingers();
    const keeper = this.keeper, spot = fightSpot(this.map, ring, keeper.x, keeper.z);
    this.x = this.px = spot.x; this.z = this.pz = spot.z;
    this.heading = this.pheading = Math.atan2(keeper.x - this.x, keeper.z - this.z);
    const clamped = Math.max(0, Math.min(2, phase));
    this.damage = (GLOAM.fight.health / 3) * clamped;
    this.burning = 0; this.fightPhase = clamped; this.air = 0; this.wither = 0; this.rear = 0; this.fear = 0; this.wary = 0; this.shake = 0;
    this.banished = false; this.withdrawn = false; this.guarding = null; this.target = null; this.charges = 0;
    this.lane.locked = false; this.drop.locked = false;
    this.enter('circle');
    this.circleFor = GLOAM.fight.circle[clamped] + 1;
  }

  /** The fight is over (won, or the night moved on): out of its ring. Beaten, it is gone for good. */
  endFight(): void {
    if (!this.fight) return;
    this.fight = null; this.air = 0; this.lane.locked = false; this.drop.locked = false;
    if (this.beaten) { this.state = 'dormant'; this.stateTime = 0; this.speed = 0; this.banished = true; }
    else this.pickProwlGoal();
  }

  /** A Wick landing on it while its hide is up (not dazed) bounces off, still lit. */
  repel(x: number, z: number): boolean {
    if (!this.fight || this.state === 'dazed' || this.state === 'beaten') return false;
    const hit = (x - this.x) ** 2 + (z - this.z) ** 2 < (2.4 * this.scale) ** 2;
    if (hit) this.feedback.gloamCall('repel', x, z);
    return hit;
  }

  private stepFight(dt: number): void {
    const F = GLOAM.fight;
    this.fightBurn(dt);
    if (this.state !== 'beaten') {
      if (this.fightHealth <= 0) {
        this.air = 0; this.speed = 0; this.releaseClingers(); this.enter('beaten');
        this.feedback.gloamCall('beaten', this.x, this.z);
        return;
      }
      const third = Math.min(2, Math.floor((1 - this.fightHealth) * 3));
      if (third > this.fightPhase && this.state !== 'rage' && this.air <= 0) {
        this.fightPhase = third; this.releaseClingers(); this.lane.locked = false; this.drop.locked = false; this.enter('rage');
        this.feedback.gloamCall('rage', this.x, this.z);
        return;
      }
    }
    switch (this.state) {
      case 'circle': this.stepCircle(dt); break;
      case 'charge': this.stepLaneCharge(dt); break;
      case 'pounce': this.stepPounce(dt); break;
      case 'dazed':
        this.speed = 0; this.rear = Math.max(0, this.rear - dt * 3);
        if (this.stateTime > F.dazed[this.fightPhase]) { this.releaseClingers(); this.shake = 1; this.circleFor = F.circle[this.fightPhase] * 0.8; this.enter('circle'); }
        break;
      case 'rage':
        this.speed = 0; this.rear = Math.min(1, this.rear + dt * 3); this.shake = Math.max(this.shake, 0.6);
        this.faceToward(this.keeper.x, this.keeper.z, dt, 2);
        if (this.stateTime > F.rage) { this.circleFor = F.circle[this.fightPhase]; this.enter('circle'); }
        break;
      case 'beaten': this.speed = 0; this.rear = Math.max(0, this.rear - dt); this.burning = 1; break;
      default: this.enter('circle'); break;
    }
  }

  /** Burned by its clingers (only a dazed one has any): harder while dazed, never driven off: it fights to the end. */
  private fightBurn(dt: number): void {
    const burn = this.clingBurn(), clingers = this.counted;
    this.clingers = clingers;
    if (!clingers || this.state === 'beaten') return;
    // (The bigger the crew, the harder each Wick burns: `Crew.might`.)
    this.damage += burn * GLOAM.fight.burn * this.crew.might * dt;
    this.burning = Math.min(1, this.burning + burn * dt * 0.8);
  }

  /** Round the rim of its ring in the dark, its eyes on the Keeper, in quick bursts; then it strikes. */
  private stepCircle(dt: number): void {
    const fight = this.fight!, F = GLOAM.fight, keeper = this.keeper;
    this.air = 0; this.rear = Math.max(0, this.rear - dt * 3);
    const angle = Math.atan2(this.x - fight.x, this.z - fight.z), rim = fight.radius * F.rim, step = this.pace('stalk', dt) > 0 ? 1 : 0.25;
    const ahead = angle + this.orbit * 0.55, tx = fight.x + Math.sin(ahead) * rim, tz = fight.z + Math.cos(ahead) * rim;
    this.fightMove(tx, tz, (3.2 + this.fightPhase * 0.5) * step, dt);
    // (Looking in at the Keeper as it goes, not along its way.)
    this.heading = turnToward(this.heading, Math.atan2(keeper.x - this.x, keeper.z - this.z), dt * 1.6);
    if (this.stuck > 0.8) { this.orbit = -this.orbit; this.stuck = 0; }
    if (this.stateTime < this.circleFor) return;
    if (this.random.next() < 0.3) this.orbit = -this.orbit;
    this.charges = 0;
    const pounceChance = this.fightPhase === 0 ? 0.35 : 0.5;
    const pounce = this.fightPhase >= F.pounce.from && this.random.next() < pounceChance;
    this.lane.locked = false; this.drop.locked = false; this.bit = false;
    this.enter(pounce ? 'pounce' : 'charge');
    if (pounce) {
      this.lane.fromX = this.x; this.lane.fromZ = this.z;
      this.drop.x = keeper.x; this.drop.z = keeper.z;
      this.feedback.gloamCall('strike', this.x, this.z);
    } else {
      this.feedback.gloamCall('charge', this.x, this.z);
    }
  }

  /**
   * Its charge: it rears and hisses, its aim fixed on where the Keeper stands `lock` seconds before it goes; then it runs
   * the lane to the ring's far side. Reaching the Keeper on the way, it bites (a roll passes through). Missing, it
   * crashes at the lane's end (or into a trunk) and lies dazed; the last third, it turns and charges once more first.
   */
  private stepLaneCharge(dt: number): void {
    const charge = GLOAM.fight.charge, keeper = this.keeper, windup = this.charges > 0 ? charge.windup * 0.6 : charge.windup;
    if (this.stateTime < windup) {
      this.speed = 0; this.rear = Math.min(1, this.rear + dt * 3.2);
      this.faceToward(keeper.x, keeper.z, dt, 3.5);
      if (!this.lane.locked && this.stateTime >= windup - charge.lock) this.lockLane(keeper.x, keeper.z);
      return;
    }
    if (!this.lane.locked) this.lockLane(keeper.x, keeper.z);
    if (this.stateTime - dt < windup) this.feedback.gloamCall('lunge', this.x, this.z);
    this.rear = Math.max(0, this.rear - dt * 5);
    const lane = this.lane, before = this.x * 1e3 + this.z;
    const left = this.fightMove(lane.toX, lane.toZ, charge.speed[this.fightPhase], dt);
    if (!this.bit && (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < charge.reach * charge.reach) {
      this.bit = true;
      if (this.crew.strikeKeeper(this.x, this.z, KEEPER.blows.gloamCharge)) { this.feedback.gloamCall('bite', this.x, this.z); this.lane.locked = false; this.circleFor = GLOAM.fight.circle[this.fightPhase]; this.enter('circle'); return; }
    }
    const blocked = this.stateTime > windup + 0.25 && Math.abs(this.x * 1e3 + this.z - before) < 1e-6;
    if (left > 0.7 && !blocked && this.stateTime < windup + 3) return;
    this.lane.locked = false;
    // The last third: round it comes and charges again before it tires.
    if (this.fightPhase >= 2 && this.charges + 1 < charge.twice) { this.charges++; this.bit = false; this.stateTime = 0; this.feedback.gloamCall('charge', this.x, this.z); return; }
    this.feedback.gloamCall('crash', this.x, this.z);
    this.shake = 1;
    this.enter('dazed');
  }

  /** Its lane: from where it stands through (x, z) to the ring's far side. */
  private lockLane(x: number, z: number): void {
    const fight = this.fight!, lane = this.lane;
    let dx = x - this.x, dz = z - this.z;
    const length = Math.sqrt(dx * dx + dz * dz) || 1; dx /= length; dz /= length;
    // Where the ray leaves the ring (less a body length): solve |p + t d - c| = r.
    const r = fight.radius - 1.6, ox = this.x - fight.x, oz = this.z - fight.z, b = ox * dx + oz * dz, c = ox * ox + oz * oz - r * r;
    const t = -b + Math.sqrt(Math.max(0, b * b - c));
    lane.fromX = this.x; lane.fromZ = this.z; lane.toX = this.x + dx * t; lane.toZ = this.z + dz * t; lane.locked = true;
  }

  /**
   * Its pounce: it stays on the ground coiling low while its target ring tracks the Keeper (`rise + track`, locking for
   * the final `lock` seconds), then springs in a single fast ballistic parabolic arc (`air = 4 * height * u * (1 - u)`)
   * straight from takeoff to `(drop.x, drop.z)` with zero mid-air float or hover. Under it, the Keeper is knocked flat
   * (a roll passes through); missed, it smashes down dazed.
   */
  private stepPounce(dt: number): void {
    const pounce = GLOAM.fight.pounce, keeper = this.keeper, t = this.stateTime, fight = this.fight!;
    const crouch = pounce.rise + pounce.track;
    if (t < crouch) {
      this.air = 0;
      this.speed = 0;
      // First rears its forelegs to hiss, then coils low on the ground ready to spring.
      this.rear = t < pounce.rise ? Math.min(1, this.rear + dt * 3) : Math.max(0.2, this.rear - dt * 2.2);
      if (!this.drop.locked && t < crouch - pounce.lock) {
        this.drop.x += (keeper.x - this.drop.x) * Math.min(1, dt * 6);
        this.drop.z += (keeper.z - this.drop.z) * Math.min(1, dt * 6);
        const dx = this.drop.x - fight.x, dz = this.drop.z - fight.z, d = Math.sqrt(dx * dx + dz * dz), maxR = fight.radius - 1.6;
        if (d > maxR && d > 1e-3) { this.drop.x = fight.x + dx / d * maxR; this.drop.z = fight.z + dz / d * maxR; }
      } else {
        this.drop.locked = true;
      }
      this.faceToward(this.drop.x, this.drop.z, dt, 5);
      this.lane.fromX = this.x; this.lane.fromZ = this.z;
      return;
    }
    if (!this.lane.locked) {
      this.lane.locked = true;
      this.drop.locked = true;
      this.feedback.gloamCall('pounce', this.x, this.z);
    }
    const u = Math.min(1, (t - crouch) / pounce.fall);
    this.rear = 0;
    this.x = this.lane.fromX + (this.drop.x - this.lane.fromX) * u;
    this.z = this.lane.fromZ + (this.drop.z - this.lane.fromZ) * u;
    this.clampToRing(fight);
    // Pure ballistic parabola: rises cleanly from 0 at takeoff, peaks at u = 0.5, and smashes straight down at u = 1.
    this.air = 4 * pounce.height * u * (1 - u);
    this.speed = Math.sqrt((this.drop.x - this.lane.fromX) ** 2 + (this.drop.z - this.lane.fromZ) ** 2) / pounce.fall;
    if (u < 1) return;
    this.air = 0; this.speed = 0; this.drop.locked = false; this.lane.locked = false;
    this.feedback.gloamCall('land', this.x, this.z);
    if ((keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < pounce.radius * pounce.radius && this.crew.strikeKeeper(this.x, this.z, KEEPER.blows.gloamPounce)) {
      this.feedback.gloamCall('bite', this.x, this.z); this.circleFor = GLOAM.fight.circle[this.fightPhase]; this.enter('circle'); return;
    }
    this.shake = 1;
    this.enter('dazed');
  }

  /** Straight toward (x, z) round what stands in its way, kept inside its ring. Returns the distance left. */
  private fightMove(x: number, z: number, speed: number, dt: number): number {
    const dx = x - this.x, dz = z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < 0.15 || speed <= 0) { this.speed = 0; return distance; }
    this.heading = turnToward(this.heading, Math.atan2(dx, dz), dt * (speed > 6 ? 8 : 4));
    const move = Math.min(distance, speed * dt);
    this.position.x = this.x + dx / distance * move; this.position.z = this.z + dz / distance * move;
    this.map.resolveCircle(this.position, GLOAM.squeeze, true);
    const before = this.x, beforeZ = this.z;
    this.x = this.position.x; this.z = this.position.z;
    this.clampToRing(this.fight!);
    const moved = Math.hypot(this.x - before, this.z - beforeZ);
    this.stuck = moved < move * 0.3 ? this.stuck + dt : 0;
    this.speed = moved / dt;
    return Math.sqrt((x - this.x) ** 2 + (z - this.z) ** 2);
  }

  private clampToRing(fight: { x: number; z: number; radius: number }): void {
    const dx = this.x - fight.x, dz = this.z - fight.z, d = Math.sqrt(dx * dx + dz * dz), most = fight.radius - 1.4;
    if (d > most) { this.x = fight.x + dx / d * most; this.z = fight.z + dz / d * most; }
  }

  private stepState(dt: number): void {
    switch (this.state) {
      case 'arrive': this.stepArrive(dt); break;
      case 'prowl': this.stepProwl(dt); break;
      case 'watch': this.stepWatch(dt); break;
      case 'stalk': this.stepStalk(dt); break;
      case 'windup': this.stepWindup(dt); break;
      case 'lunge': this.stepLunge(dt); break;
      case 'retreat': this.stepRetreat(dt); break;
      case 'flee': this.stepFlee(dt); break;
      case 'charge': this.stepCharge(dt); break;
      case 'recoil': this.stepRecoil(dt); break;
    }
  }

  /** Stands in the dark a moment, eyes on the crew, before it starts to prowl. */
  private stepArrive(dt: number): void {
    this.speed = 0;
    this.faceToward(this.keeper.x, this.keeper.z, dt, 1.2);
    if (this.stateTime > 3.2) this.pickProwlGoal();
  }

  private stepProwl(dt: number): void {
    if (this.considerCharge()) return;
    const pace = this.pace('prowl', dt);
    const left = pace > 0 ? this.walkToward(this.goalX, this.goalZ, GLOAM.roamSpeed * (1 + this.aggression * 0.3) * pace, dt, true) : this.hold(this.goalX, this.goalZ, dt);
    if (left < 1.5 || this.stateTime > 14) this.enter('watch');
    // Getting nowhere (a light in the way, a tight spot): somewhere else, then.
    else if (this.stuck > 1.2) { this.pickProwlGoal(); return; }
    this.considerStalking();
  }

  /** Still, at the edge of the light, eyes on the Keeper: the creepiest it gets without moving. */
  private stepWatch(dt: number): void {
    if (this.considerCharge()) return;
    this.speed = 0;
    this.faceToward(this.keeper.x, this.keeper.z, dt, 1.4);
    if (!this.called && this.stateTime > 0.2) { this.called = true; this.feedback.gloamCall('watch', this.x, this.z); }
    this.considerStalking();
    if (this.state === 'watch' && this.stateTime > this.watchFor) this.pickProwlGoal();
  }

  private stepStalk(dt: number): void {
    const target = this.target;
    if (!target || !this.isPrey(target)) { this.target = null; this.enter('watch'); return; }
    // It creeps up in short dashes, freezing between them (a pounce is near once it is close enough).
    const pace = this.pace('stalk', dt);
    const distance = pace > 0 ? this.walkToward(target.x, target.z, GLOAM.stalkSpeed * (1 + this.aggression * 0.4) * pace, dt, true) : this.hold(target.x, target.z, dt);
    if (distance < GLOAM.reach + 0.6 * this.scale) this.enter('windup');
    else if (this.stateTime > 16 || this.stuck > 1.6) { this.target = null; this.pickProwlGoal(); }
  }

  /** The hiss is the warning: play the music box now and the Wick is gone from its reach. */
  private stepWindup(dt: number): void {
    const target = this.target;
    this.speed = 0;
    this.rear = Math.min(1, this.rear + dt * 3);
    if (target) this.faceToward(target.x, target.z, dt, 4);
    if (!this.called) { this.called = true; this.feedback.gloamCall('strike', this.x, this.z); }
    if (!target || !this.isPrey(target, true)) { this.target = null; this.rear = 0; this.retreatFrom(this.keeper.x, this.keeper.z); return; }
    if (this.stateTime > 0.75 - this.aggression * 0.2) { this.enter('lunge'); this.feedback.gloamCall('lunge', this.x, this.z); }
  }

  private stepLunge(dt: number): void {
    const target = this.target;
    this.rear = Math.max(0, this.rear - dt * 4);
    if (!target || !this.isPrey(target, true)) { this.target = null; this.retreatFrom(this.keeper.x, this.keeper.z); return; }
    const distance = this.walkToward(target.x, target.z, GLOAM.lungeSpeed, dt, false);
    if (distance < GLOAM.reach * 0.75) {
      this.seize(target);
      this.target = null;
      this.cooldown = this.guarding ? 2.6 : this.strikeCooldown;
      this.retreatFrom(this.keeper.x, this.keeper.z);
    } else if (this.stateTime > 0.8) { this.target = null; this.retreatFrom(this.keeper.x, this.keeper.z); }
  }

  /** Back off into the dark, away from (x, z). */
  private retreatFrom(x: number, z: number): void {
    this.awayX = x; this.awayZ = z;
    this.enter('retreat');
  }

  /**
   * Starts back from a flame or a light (`recoilFrom`): rearing, it faces it and hops back from it, quick at first,
   * never deeper into a light it keeps out of; then it watches it, or, badly frightened, backs off into the dark.
   */
  private stepRecoil(dt: number): void {
    const fear = GLOAM.fear, t = Math.min(1, this.stateTime / fear.recoil);
    this.faceToward(this.recoilX, this.recoilZ, dt, 5);
    this.rear = Math.max(this.rear, 0.75 * (1 - t));
    let ax = this.x - this.recoilX, az = this.z - this.recoilZ;
    const length = Math.sqrt(ax * ax + az * az);
    if (length > 1e-3) { ax /= length; az /= length; } else { ax = -Math.sin(this.heading); az = -Math.cos(this.heading); }
    this.speed = 2 * fear.hop / fear.recoil * (1 - t);
    this.position.x = this.x + ax * this.speed * dt; this.position.z = this.z + az * this.speed * dt;
    if (this.poolDepth(this.position.x, this.position.z) <= this.poolDepth(this.x, this.z)) {
      this.map.resolveCircle(this.position, GLOAM.squeeze, true);
      this.x = this.position.x; this.z = this.position.z;
    }
    if (this.stateTime < fear.recoil) return;
    this.speed = 0;
    if (this.fear > 0.75) this.retreatFrom(this.recoilX, this.recoilZ);
    else this.enter('watch');
  }

  private stepRetreat(dt: number): void {
    if (!this.called) {
      this.called = true;
      const spot = this.darkSpotNear(this.x, this.z, 9, 15, this.awayX, this.awayZ);
      this.goalX = spot?.x ?? this.x; this.goalZ = spot?.z ?? this.z;
    }
    this.walkToward(this.goalX, this.goalZ, GLOAM.roamSpeed * 1.4, dt, true);
    if (this.stateTime > 5 || this.stuck > 1.2) this.enter('watch');
  }

  private stepFlee(dt: number): void {
    if (!this.called) {
      this.called = true;
      const dx = this.x - this.keeper.x, dz = this.z - this.keeper.z, length = Math.sqrt(dx * dx + dz * dz) || 1;
      this.goalX = this.x + dx / length * 26; this.goalZ = this.z + dz / length * 26;
    }
    const gone = this.banished || this.withdrawn;
    this.walkToward(this.goalX, this.goalZ, GLOAM.fleeSpeed * (gone ? 1.3 : 1), dt, !gone);
    // Blocked on its way out: away by another way.
    if (this.stuck > 1.2) {
      const spot = this.darkSpotNear(this.x, this.z, 12, 24, this.keeper.x, this.keeper.z);
      if (spot) { this.goalX = spot.x; this.goalZ = spot.z; }
      this.stuck = 0;
    }
    // Banished or withdrawn, it is gone once it is out of sight; guarding the beacon, it comes back sooner.
    if (gone) { if (this.stateTime > 5) { this.state = 'dormant'; this.stateTime = 0; this.speed = 0; } return; }
    if (this.stateTime > GLOAM.fleeTime * (this.guarding ? 0.55 : 1)) { this.damage = 0; this.cooldown = this.guarding ? 2 : this.strikeCooldown; this.pickProwlGoal(); }
  }

  private enter(state: GloamState): void {
    this.state = state; this.stateTime = 0; this.called = false; this.stuck = 0; this.progressTime = 0;
    if (state === 'watch') this.watchFor = 3.5 + this.random.next() * 2;
    // Setting off it goes at once; locking onto a Wick it freezes first.
    if (state === 'prowl') { this.bursting = true; this.burstTime = this.range(GLOAM.pace.prowl.go); }
    if (state === 'stalk') { this.bursting = false; this.burstTime = 0.3 + this.random.next() * 0.4; }
  }

  private range([low, high]: readonly [number, number]): number { return low + this.random.next() * (high - low); }

  /** Its stop-start pace (`GLOAM.pace`): how fast it goes now, times its speed (0 while it holds still). */
  private pace(kind: 'prowl' | 'stalk', dt: number): number {
    const pace = GLOAM.pace[kind];
    this.burstTime -= dt;
    if (this.burstTime <= 0) {
      this.bursting = !this.bursting;
      this.burstTime = this.range(this.bursting ? pace.go : pace.stop);
    }
    return this.bursting ? pace.fast : 0;
  }

  /** Frozen between bursts: still, turning a little toward (x, z), not counted as stuck. Returns the distance there. */
  private hold(x: number, z: number, dt: number): number {
    this.speed = 0; this.progressTime = 0;
    this.faceToward(x, z, dt, 0.7);
    const dx = x - this.x, dz = z - this.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  /** Start hunting the loneliest Wick it can sense, if there is one and it is ready (and not shaken). */
  private considerStalking(): void {
    if (this.cooldown > 0 || this.banished || this.fear > 0.5) return;
    let best: Wick | null = null, bestScore = Infinity;
    for (const wick of this.crew.wicks) {
      const dx = wick.x - this.x, dz = wick.z - this.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d > (this.guarding ? 60 : GLOAM.senseRadius) || !this.isPrey(wick)) continue;
      const score = d + this.crew.company(wick) * 20;
      if (score < bestScore) { bestScore = score; best = wick; }
    }
    if (best) { this.target = best; this.enter('stalk'); }
  }

  /** Lit, on the ground, outside what it keeps away from (Old Jack, fire, lit lanterns), and with little light from anyone else. */
  private isPrey(wick: Wick, committed = false): boolean {
    // Never one with the Keeper: following them, or close by them. Only a Wick left alone in the dark.
    if (!stray(wick, this.keeper)) return false;
    if (this.poolDepth(wick.x, wick.z) > 0) return false;
    // Guarding the beacon, every Wick kindling it is fair game, crowd or not.
    if (this.guarding && wick.state === 'kindle' && wick.lantern === this.guarding.id) return true;
    // Once committed it tolerates a little more company: only a real crowd (or the music box) saves the Wick.
    return this.crew.company(wick) < LIGHT.stragglerLight * (committed ? 2.2 : 1) * (1 + this.aggression * 0.5);
  }

  /**
   * Too bright where it stands: light flooding over it (the crew marching on it) makes it start back from where the
   * light comes from; too bright for too long burns it and drives it off.
   */
  private checkBrightness(dt: number): void {
    const light = this.light.lightAt(this.x, this.z);
    this.brightTime = light > GLOAM.lightBurn ? this.brightTime + dt : Math.max(0, this.brightTime - dt * 2);
    if (this.brightTime > 0.6) { this.brightTime = 0; this.burnOut(); return; }
    if (light < this.tolerance * GLOAM.fear.glare || this.state === 'windup' || this.state === 'recoil' || this.guarding) return;
    this.lightSource(this.x, this.z, this.spot);
    this.recoilFrom(this.spot.x, this.spot.z, 0.5);
  }

  /** Where the light at (x, z) comes from: a point 4 m up its slope, toward the brighter side (ahead when it is even). */
  private lightSource(x: number, z: number, out: { x: number; z: number }): void {
    const e = 1.5, light = this.light;
    const gx = light.lightAt(x + e, z) - light.lightAt(x - e, z), gz = light.lightAt(x, z + e) - light.lightAt(x, z - e);
    const length = Math.sqrt(gx * gx + gz * gz);
    if (length < 1e-5) { out.x = x + Math.sin(this.heading) * 4; out.z = z + Math.cos(this.heading) * 4; return; }
    out.x = x + gx / length * 4; out.z = z + gz / length * 4;
  }

  /** It feels the light a few metres ahead of it (`wary`, for its front legs): how near it comes to its tolerance. */
  private feel(dt: number): void {
    const reach = 1.1 * this.scale, ahead = this.light.lightAt(this.x + Math.sin(this.heading) * reach, this.z + Math.cos(this.heading) * reach);
    const near = Math.max(0, Math.min(1, (ahead / this.tolerance - 0.45) / 0.55));
    this.wary = Math.max(near, this.wary - dt * 1.5);
  }

  private burnFromClingers(dt: number): void {
    const burn = this.clingBurn(), clingers = this.counted;
    // Charging, each Wick that lands on it burns it at once: the crew can stop it, if they are quick.
    const charging = this.state === 'charge';
    if (charging && clingers > this.clingers) { this.damage += (clingers - this.clingers) * GLOAM.charge.clingBurn * this.crew.might; this.burning = Math.min(1, this.burning + 0.35); }
    this.clingers = clingers;
    if (clingers === 0) { this.shakeTimer = GLOAM.shakeInterval; if (charging && this.damage >= this.fleeDamage) this.burnOut(); return; }
    this.damage += burn * GLOAM.burnPerWick * this.crew.might * dt;
    this.burning = Math.min(1, this.burning + burn * dt * 0.8);
    if (this.state === 'flee') return;
    if (this.damage >= this.fleeDamage) { this.burnOut(); return; }
    this.shakeTimer -= dt;
    if (this.shakeTimer > 0) return;
    this.shakeLegs();
  }

  /** It shakes its legs: some Wicks are flung off (still lit: they can be thrown again), those still on a leg slip back down it. */
  private shakeLegs(): void {
    this.shakeTimer = GLOAM.shakeInterval * (0.8 + this.random.next() * 0.4);
    this.shake = 1;
    for (const wick of this.crew.wicks) {
      if (wick.state !== 'cling') continue;
      const roll = this.random.next();
      if (roll < GLOAM.shakeFling) this.fling(wick);
      else if (wick.climb < GLOAM.climb.back) wick.climb = Math.max(0, wick.climb - GLOAM.climb.slip);
    }
  }

  /** Clingers counted the last time `clingBurn` was asked. */
  private counted = 0;
  /** How hard the Wicks clinging to it burn it together, counting them (`counted`): one up on its back burns it `backBurn` times as hard as one on a leg. */
  private clingBurn(): number {
    let clingers = 0, burn = 0;
    for (const wick of this.crew.wicks) {
      if (wick.state !== 'cling') continue;
      clingers++; burn += wick.climb >= GLOAM.climb.back ? GLOAM.climb.backBurn : 1;
    }
    this.counted = clingers;
    return burn;
  }

  /** How far it is from being burned off (1 unharmed, 0 fleeing), for the battle bar. */
  get fearHealth(): number { return this.state === 'flee' ? 0 : Math.max(0, 1 - this.damage / this.fleeDamage); }

  /** How much burning drives it off: less in the middle of a charge. */
  private get fleeDamage(): number { return GLOAM.fleeAt * (1 + this.aggression * 0.5) * (this.state === 'charge' ? GLOAM.charge.fleeAt : 1); }

  /**
   * Now and then, instead of a straggler, it comes for the Keeper and the crew: from the second hour, when they are in
   * range with a few Wicks and not safe in Old Jack's glow or a lit lantern's pool.
   */
  private considerCharge(): boolean {
    const charge = GLOAM.charge, keeper = this.keeper;
    if (!this.chargeEvery || this.chargeTimer > 0 || this.cooldown > 0 || this.guarding || this.banished || this.withdrawn) return false;
    const dx = keeper.x - this.x, dz = keeper.z - this.z;
    if (dx * dx + dz * dz > charge.range * charge.range || this.crew.followers.length < charge.crew || this.fear > 0.5) return false;
    if (this.poolDepth(keeper.x, keeper.z, 2) > 0 || keeper.aboard) return false;
    this.chargeTimer = this.chargeEvery * (0.75 + this.random.next() * 0.5);
    this.target = null;
    this.enter('charge');
    this.feedback.gloamCall('charge', this.x, this.z);
    return true;
  }

  /** It rears and hisses, then runs at the Keeper through the crew's light; reaching them, it bites. */
  private stepCharge(dt: number): void {
    const charge = GLOAM.charge, keeper = this.keeper;
    if (this.stateTime < charge.windup) { this.faceToward(keeper.x, keeper.z, dt, 3); this.speed = 0; this.rear = Math.min(1, this.rear + dt * 3); return; }
    this.rear = Math.max(0, this.rear - dt * 4);
    // Safe near Old Jack, by a fire or in a lit lantern's pool, or out of patience: it gives up.
    if (this.poolDepth(keeper.x, keeper.z) > 0 || keeper.aboard || this.stateTime > charge.windup + charge.give || this.stuck > 1.6) {
      this.cooldown = this.strikeCooldown; this.retreatFrom(keeper.x, keeper.z); return;
    }
    const distance = this.walkToward(keeper.x, keeper.z, charge.speed * (1 + this.aggression * 0.08) * (1 - this.burning * charge.burnSlows), dt, false);
    if (distance < GLOAM.reach * 0.8) this.bite();
  }

  /**
   * The bite: the Keeper is knocked flat, Wicks put out (`KEEPER.blows`) and the rest of the crew round them scattered,
   * unless they roll clear; then it runs on past.
   */
  private bite(): void {
    const keeper = this.keeper;
    this.crew.strikeKeeper(this.x, this.z, KEEPER.blows.gloamBite);
    this.feedback.gloamCall('bite', this.x, this.z);
    this.cooldown = this.strikeCooldown;
    this.retreatFrom(keeper.x, keeper.z);
  }

  /** Take a Wick in its fangs: carried while there is room (`GLOAM.carry`), or gone at once as before. */
  private seize(wick: Wick): void {
    this.mouth(this.legScratch);
    const carry = GLOAM.carry, held = carry.hold > 0 && this.carried.length < carry.most;
    this.crew.take(wick, this.legScratch.x, this.legScratch.z, held ? this.legScratch.y : this.legScratch.y - this.map.ground(wick.x, wick.z), held);
    if (held) this.carried.push(wick);
  }

  /**
   * Its captives ride in its fangs: lost after `GLOAM.carry.hold` seconds, and the oldest struggles free while the music
   * box plays within `hear` metres (`struggle` filling over `wriggle` seconds).
   */
  private holdCaptives(dt: number): void {
    const carried = this.carried, carry = GLOAM.carry;
    if (!carried.length) { this.struggle = 0; return; }
    this.mouth(this.legScratch);
    for (let i = carried.length - 1; i >= 0; i--) {
      const wick = carried[i];
      if (wick.state !== 'taken' || !wick.held) { carried.splice(i, 1); continue; }
      if (wick.stateTime > carry.hold || !this.present) { this.crew.forget(wick); carried.splice(i, 1); continue; }
      // Side by side across its fangs.
      const across = (i - (carried.length - 1) / 2) * 0.32 * this.scale * 0.5;
      wick.liftToX = this.legScratch.x + Math.cos(this.heading) * across; wick.liftToZ = this.legScratch.z - Math.sin(this.heading) * across;
      wick.liftToHeight = this.legScratch.y - 0.15;
    }
    if (!carried.length) { this.struggle = 0; return; }
    const keeper = this.keeper, hear = carry.hear;
    if (keeper.ringing && (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < hear * hear) {
      this.struggle += dt / carry.wriggle;
      if (this.struggle >= 1) { this.struggle = 0; this.freeCaptive(carried[0]); }
    } else this.struggle = Math.max(0, this.struggle - dt * 0.6);
  }

  /** A captive wins free: it hops out of its fangs toward the Keeper and runs home to them; the Gloam shakes its head, stung. */
  private freeCaptive(wick: Wick): void {
    const index = this.carried.indexOf(wick);
    if (index >= 0) this.carried.splice(index, 1);
    const dx = this.keeper.x - this.x, dz = this.keeper.z - this.z, length = Math.sqrt(dx * dx + dz * dz) || 1, out = 1.6 * this.scale;
    this.crew.free(wick, this.x + dx / length * out, this.z + dz / length * out);
    this.shake = 1;
  }

  /** Every captive falls (burned off, banished, or gone at midnight). */
  private dropCaptives(): void { while (this.carried.length) this.freeCaptive(this.carried[0]); }

  private burnOut(): void {
    this.feedback.gloamCall('burn', this.x, this.z);
    this.dropCaptives();
    this.releaseClingers();
    this.target = null;
    this.enter('flee');
  }

  private releaseClingers(): void { for (const wick of this.crew.wicks) if (wick.state === 'cling') this.fling(wick); }

  private fling(wick: Wick): void {
    const angle = this.random.next() * Math.PI * 2, reach = 1.5 + this.random.next() * 2;
    wick.setState('flight');
    wick.fromX = wick.x; wick.fromZ = wick.z; wick.fromLift = wick.lift;
    // (Off its back: a hop up and out past the abdomen on the Wick's own side.)
    const back = wick.climb > GLOAM.climb.hip;
    if (back) this.offBack(wick, 0.8 + (reach - 1.5) * 0.6, this.position);
    else {
      this.position.x = wick.x + Math.cos(angle) * reach; this.position.z = wick.z + Math.sin(angle) * reach;
      this.map.resolveCircle(this.position, 0.2);
    }
    // (In its fight, never out over the thorns.)
    const x = this.position.x, z = this.position.z;
    this.crew.keepInFight(this.position);
    if (this.position.x !== x || this.position.z !== z) this.map.resolveCircle(this.position, 0.2);
    wick.toX = this.position.x; wick.toZ = this.position.z;
    wick.flightDuration = 0.5; wick.apex = back ? 1.1 : 0.8; wick.leg = -1; wick.climb = 0;
    // Landing near the Gloam must not cling straight back on.
    wick.flung = true;
    wick.heading = angle;
  }

  /**
   * Where a Wick leaving its back comes down: off the abdomen's flank on the Wick's own side, a little toward the end it
   * stood nearer, `beyond` metres past its hide (straight down, or thrown back over it, the Wick would pass through the
   * body; off the front it would land under the waist).
   */
  private offBack(wick: Wick, beyond: number, out: { x: number; z: number }): void {
    const s = this.scale, sin = Math.sin(this.heading), cos = Math.cos(this.heading), a = ABDOMEN.size.x * s, c = ABDOMEN.size.z * s;
    const cx = this.x + ABDOMEN.z * sin * s, cz = this.z + ABDOMEN.z * cos * s;
    // The Wick's place from the abdomen's middle in the Gloam's own frame: which flank, and how far along the body.
    const wx = wick.x - cx, wz = wick.z - cz, across = wx * cos - wz * sin, along = (wx * sin + wz * cos) / c;
    const side = Math.abs(across) > 1e-3 ? Math.sign(across) : wick.seed < 0.5 ? -1 : 1, tilt = Math.max(-0.5, Math.min(0.5, along));
    const length = Math.sqrt(1 + tilt * tilt), lx = side / length, lz = tilt / length;
    // The hide's reach that way (the abdomen seen from above is an ellipse), and on past it; past a trunk or a stone
    // standing there too (pushed off it, the Wick could land back under the body).
    let reach = 1 / Math.sqrt((lx / a) ** 2 + (lz / c) ** 2) + beyond;
    for (let tries = 0; tries < 5; tries++, reach += 0.4) {
      out.x = cx + (lx * cos + lz * sin) * reach; out.z = cz + (-lx * sin + lz * cos) * reach;
      if (this.map.isClear(out.x, out.z, 0.2)) break;
    }
    this.map.resolveCircle(out, 0.2);
  }

  private pickProwlGoal(): void {
    // Guarding, it circles its beacon; otherwise it circles the Keeper.
    const cx = this.guarding?.x ?? this.keeper.x, cz = this.guarding?.z ?? this.keeper.z;
    const spot = this.darkSpotNear(cx, cz, this.guarding ? 6 : 9 - this.aggression * 2, this.guarding ? 11 : 15);
    this.goalX = spot?.x ?? this.x; this.goalZ = spot?.z ?? this.z;
    this.enter('prowl');
  }

  /**
   * A clear, dark spot between `near` and `far` metres from (cx, cz), preferring the side away from (awayX, awayZ). The
   * answer is one shared object (`darkSpot`), good until the next call.
   */
  private darkSpotNear(cx: number, cz: number, near: number, far: number, awayX?: number, awayZ?: number): { x: number; z: number } | null {
    let found = false, bestX = 0, bestZ = 0, bestScore = Infinity;
    // Only somewhere it can walk to, by a way not much longer than the crow flies.
    // (Somewhere it could not path out of, it judges by the crow's flight and shoulders its way out.)
    const reachable = Math.hypot(cx - this.x, cz - this.z) + far;
    const mapped = this.reach.buildFrom(this.x, this.z, reachable * 2.2 + 10);
    for (let attempt = 0; attempt < 24; attempt++) {
      const angle = this.random.next() * Math.PI * 2, distance = near + this.random.next() * (far - near);
      const x = cx + Math.cos(angle) * distance, z = cz + Math.sin(angle) * distance;
      if (!this.map.isClear(x, z, GLOAM.squeeze, true)) continue;
      const cell = this.grid.index(x, z);
      if (cell < 0 || this.grid.blocked[cell] || (mapped && !this.reach.within(cell, Math.hypot(x - this.x, z - this.z) * 2.2 + 10))) continue;
      if (this.poolDepth(x, z, LANTERNS.gloamKeep.margin) > 0) continue;
      let score = this.light.lightAt(x, z) * 10 + this.random.next();
      if (awayX !== undefined && awayZ !== undefined) {
        const ax = x - awayX, az = z - awayZ;
        score -= Math.sqrt(ax * ax + az * az) * 0.2;
      }
      if (score < bestScore) { bestScore = score; found = true; bestX = x; bestZ = z; }
    }
    if (!found) return null;
    this.darkSpot.x = bestX; this.darkSpot.z = bestZ;
    return this.darkSpot;
  }

  private faceToward(x: number, z: number, dt: number, rate: number): void {
    this.heading = turnToward(this.heading, Math.atan2(x - this.x, z - this.z), dt * rate);
  }

  /** Counts the seconds it has been trying to walk somewhere without getting closer (judged every 0.6 s). */
  private trackProgress(dt: number, distance: number): void {
    if (this.progressTime === 0) { this.progressX = this.x; this.progressZ = this.z; }
    this.progressTime += dt;
    if (this.progressTime < 0.6) return;
    const moved = Math.hypot(this.x - this.progressX, this.z - this.progressZ);
    this.stuck = moved < 0.3 && distance > 1.6 ? this.stuck + this.progressTime : 0;
    this.progressTime = 0;
  }

  /**
   * The step ahead (in `position`) is too bright: it turns off its way toward the darker side, further and further and
   * then the other way, until a step stays in the dark (into `position`). False when none does (hemmed in by light).
   */
  private skirt(dirX: number, dirZ: number, tolerance: number): boolean {
    const step = Math.sqrt((this.position.x - this.x) ** 2 + (this.position.z - this.z) ** 2);
    if (step < 1e-4) return false;
    this.lightSource(this.x, this.z, this.spot);
    const lx = this.spot.x - this.x, lz = this.spot.z - this.z, cos = Math.cos(this.heading), sin = Math.sin(this.heading);
    // The light's side in its own frame (local x), and so the way to turn first: away from it.
    const side = lx * cos - lz * sin, first = side > 0 ? -1 : 1;
    this.feelSide = Math.sign(side); this.wary = 1;
    for (const angle of [0.55, 1.05, 1.55, 2.1]) for (const turn of [first, -first]) {
      const c = Math.cos(angle * turn), s = Math.sin(angle * turn);
      const x = this.x + (dirX * c + dirZ * s) * step, z = this.z + (dirZ * c - dirX * s) * step;
      if (this.light.lightAt(x, z) > tolerance) continue;
      this.position.x = x; this.position.z = z;
      return true;
    }
    return false;
  }

  /** Walk toward (x, z), around trunks, never into bright light unless `bold`. Returns the remaining distance. */
  private walkToward(x: number, z: number, speed: number, dt: number, careful: boolean): number {
    const dx = x - this.x, dz = z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < 0.2) { this.speed = 0; return distance; }
    let dirX = dx / distance, dirZ = dz / distance;
    if (!this.grid.lineClear(this.x, this.z, x, z)) {
      const moved = Math.abs(x - this.fieldGoalX) + Math.abs(z - this.fieldGoalZ);
      if (moved > 2 || this.fieldAge > 1.2) {
        this.field.buildFrom(x, z, 150); this.fieldGoalX = x; this.fieldGoalZ = z; this.fieldAge = 0;
      }
      if (this.field.direction(this.x, this.z, this.direction)) { dirX = this.direction.x; dirZ = this.direction.z; }
    }
    // Mostly it turns first, then walks; turning, it sidesteps a little the way it means to go (so it can back out of a
    // tight spot instead of pressing on a trunk while it turns).
    this.heading = turnToward(this.heading, Math.atan2(dirX, dirZ), dt * (speed > 5 ? 5 : 2.4));
    const facing = Math.cos(this.heading - Math.atan2(dirX, dirZ)), ahead = speed * Math.max(0, facing), aside = speed * 0.25 * (1 - Math.max(0, facing));
    const slow = Math.min(1, distance / 1.5 + 0.3);
    this.position.x = this.x + (Math.sin(this.heading) * ahead + dirX * aside) * slow * dt;
    this.position.z = this.z + (Math.cos(this.heading) * ahead + dirZ * aside) * slow * dt;
    this.trackProgress(dt, distance);
    const tolerance = this.tolerance * (this.guarding ? 2.6 : 1);
    // Light ahead it will not walk into: it feels along its edge for a darker way, and only stops when hemmed in.
    if (careful && this.light.lightAt(this.position.x, this.position.z) > tolerance && !this.skirt(dirX, dirZ, tolerance)) {
      this.speed = 0;
      return distance;
    }
    // Never deeper into a lit lantern's pool, careful or not (out of one is always allowed).
    const deeper = this.poolDepth(this.position.x, this.position.z), here = this.poolDepth(this.x, this.z);
    if (deeper > here) { this.speed = 0; return distance; }
    // Its core squeezes between trunks (the legs straddle them); it steps over stones, fences and logs.
    this.map.resolveCircle(this.position, GLOAM.squeeze, true);
    const stepX = this.position.x - this.x, stepZ = this.position.z - this.z;
    this.x = this.position.x; this.z = this.position.z;
    this.speed = Math.sqrt(stepX * stepX + stepZ * stepZ) / dt;
    return distance;
  }
}
