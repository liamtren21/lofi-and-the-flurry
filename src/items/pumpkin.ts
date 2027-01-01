import { HEARTH, PUMPKINS } from '../config.js';
import type { ForestMap, PumpkinSize, PumpkinSpawn } from '../world/forest-map.js';
import type { FlowField } from '../nav/flow-field.js';
import type { Feedback } from '../game/feedback.js';
import { smoothstep, turnToward } from '../util/math.js';
import { JobSite } from './job-site.js';

type PumpkinState = 'rest' | 'carried' | 'delivering' | 'gone';

/**
 * How the crew pushes a pumpkin home. A pusher stands where its front (a wax column `body` metres round and `top` tall,
 * leaning on its feet) meets the pumpkin's skin at its `chest` and clears the bulge above. Wicks stand `spacing` apart
 * along a row, rows `rows` apart, and the front row goes no further round than `flank` radians either side of straight
 * behind. No two places are nearer than `CREW.spacing`, or the crowd's shuffle would keep a Wick from the place beside
 * one already pushing.
 */
export const PUSH = { body: 0.153, chest: 0.27, top: 0.46, spacing: 0.47, rows: 0.46, flank: 1.4 } as const;

/**
 * A pusher's pose by size (small, medium, large): its `lean` (radians: all its weight on a small one, nearly upright
 * under a big one's bulge), arms raised forward by `raise` and turned in by `spread` (measured from hanging straight
 * down), and how far its wax arms stretch (`reach`, metres; 2.8 cm more since the arms became the icon's short stubs,
 * Oct 11 2026) to put their ends on the skin. Shared by where the sim stands it and how the crew poses it.
 */
export const PUSH_POSE = { lean: [0.3, 0.1, 0.05], raise: [1.3, 1.65, 1.95], spread: [-0.45, -0.25, -0.1], reach: [0.058, 0.098, 0.098] } as const;

/** The crew's beat on a pumpkin (radians a second): every pusher shoves on it, and the pumpkin lurches with them. */
const HEAVE_RATE = Math.PI * 2 * 1.6;

/** The shove on pumpkin `id` at `time`, -1..1 and hardest at 1. Presentation only: the pushers' pose, the pumpkin's rock. */
export const heave = (id: number, time: number): number => Math.sin(time * HEAVE_RATE + id * 1.7);

/** Which side each shove tips the pumpkin onto, -1..1: one way on a shove, the other way on the next. */
export const heaveSide = (id: number, time: number): number => Math.sin((time * HEAVE_RATE + id * 1.7) / 2);

/** A pumpkin's half width `y` metres up (its middle stands 0.74 of its radius high, 0.78 of it tall each way, ribs 0.95 out). */
function widthAt(radius: number, y: number): number {
  const v = (y - radius * 0.74) / (radius * 0.78);
  return radius * 0.95 * Math.sqrt(Math.max(0, 1 - v * v));
}

/** How far from a pumpkin's middle a pusher stands: its chest on the skin, its top clear of the bulge above. */
function pushReach(radius: number, lean: number): number {
  const front = (y: number): number => PUSH.body * Math.cos(lean) + y * Math.sin(lean);
  return Math.max(widthAt(radius, PUSH.chest) + front(PUSH.chest), widthAt(radius, PUSH.top) + front(PUSH.top));
}

/**
 * Where each slot stands (angle round from straight behind, and distance from the middle): rows behind it, each filled
 * from the middle outward, right then left; the second row stands between the first's Wicks and pushes their backs.
 */
function pushLayout(count: number, reach: number, flank: number = PUSH.flank): { angle: number[]; distance: number[] } {
  const angle: number[] = [], distance: number[] = [];
  for (let row = 0; angle.length < count && row < 8; row++) {
    const d = reach + row * PUSH.rows, step = PUSH.spacing / d, stagger = row % 2 ? 0.5 : 0;
    for (let k = 0; angle.length < count; k++) {
      const offset = (k + stagger) * step;
      if (offset > flank) break;
      angle.push(offset); distance.push(d);
      if (offset > 0 && angle.length < count) { angle.push(-offset); distance.push(d); }
    }
  }
  return { angle, distance };
}

/**
 * Something pushed that is not one of the night's pumpkins (the teacup): its own footprint (`radius`, solid to the Wicks
 * walking round it), crowd and extra hands, where its pushers stand (`reach` from its middle) and whose pose they take
 * (`pose`, a pumpkin size). It hatches nothing.
 */
export interface LoadShape { radius: number; required: number; extra: number; reach: number; pose: PumpkinSize; flank?: number }

export class Pumpkin extends JobSite {
  paceFactor = 1;
  state: PumpkinState = 'rest';
  locked = false;
  stateTime = 0;
  x: number;
  z: number;
  px: number;
  pz: number;
  heading: number;
  /** The way it is pushed: toward Old Jack along the carriers' field. Its pushers line up behind it (`slotPosition`). */
  course: number;
  /** Height above the ground (0 while it is pushed along it; rising into the Hearth on delivery). */
  lift = 0;
  plift = 0;
  /** Where the carriers tossed it from, toward Old Jack's grin (see `HEARTH.mouth`). */
  pileSlot=-1;
  tossX = 0;
  tossZ = 0;
  tossLift = 0;
  readonly radius: number;
  readonly required: number;
  readonly value: number;
  /** Each slot's place behind it: the angle round from straight behind, and the distance from its middle. */
  private readonly layout: { angle: number[]; distance: number[] };

  constructor(readonly id: number, readonly size: PumpkinSize, x: number, z: number, readonly patch: string, heading: number, shape?: LoadShape) {
    super(shape ? shape.required + shape.extra : PUMPKINS.carriers[size] + PUMPKINS.extraSlots[size]);
    this.x = this.px = x; this.z = this.pz = z; this.heading = this.course = heading;
    this.radius = shape?.radius ?? PUMPKINS.radius[size];
    this.required = shape?.required ?? PUMPKINS.carriers[size];
    this.value = shape ? 0 : PUMPKINS.value[size];
    this.layout = pushLayout(this.slots.length, shape?.reach ?? pushReach(this.radius, PUSH_POSE.lean[size]), shape?.flank);
  }

  /** Wicks standing in their slots. Kept by the crew each step. */
  carriers = 0;
  /** Where a Wick can stand: a slot elsewhere is never handed out (the teacup's big crowd by the brook). */
  standable: ((x: number, z: number) => boolean) | null = null;

  override freeSlot(): number {
    if (!this.standable) return super.freeSlot();
    for (let slot = 0; slot < this.slots.length; slot++) {
      if (this.slots[slot] !== -1) continue;
      this.slotPosition(slot, this.free);
      if (this.standable(this.free.x, this.free.z)) return slot;
    }
    return -1;
  }
  private readonly free = { x: 0, z: 0 };
  get available(): boolean { return this.state === 'rest' || this.state === 'carried'; }

  /**
   * Ground position of a push slot: behind the pumpkin (against `course`), hands on it, the first to come straight
   * behind; with more hands a crescent round its back, and a second row pushing the first.
   */
  slotPosition(slot: number, out: { x: number; z: number }): void {
    const angle = this.course + this.layout.angle[slot], reach = this.layout.distance[slot];
    out.x = this.x - Math.sin(angle) * reach; out.z = this.z - Math.cos(angle) * reach;
  }

  /** How far round from straight behind a slot stands (radians): a pusher there turns in toward the middle. */
  slotTurn(slot: number): number { return this.layout.angle[slot]; }
}

/** The id a Wick pushing the teacup holds in `Wick.pumpkin` (the night's pumpkins count up from 0). */
export const TEACUP_ID = 1 << 20;
/** The first id of the puzzles' heavy loads (`Pumpkins.heavy`: the cellar's millstone). */
export const HEAVY_ID = TEACUP_ID + 16;

/**
 * Where the loads stand near enough to push a body out of them (`Pumpkins.pushOut`): a coarse grid over the woods, a cell
 * marked when some load's reach (its footprint, the biggest body, a cell's slop) touches it. A body in an unmarked cell
 * cannot be pushed, so it skips the loads entirely: the same result, far fewer tests (Oct 14 2026 review: some 4,000 a
 * step with 100 Wicks; the step 0.16 -> 0.13 ms, its garbage 161 -> 91 KB, every sim trace byte-identical). Metres.
 */
const ZONE = { cell: 2, min: -72, size: 160, body: 0.6 } as const;
const ZONE_CELLS = ZONE.size / ZONE.cell;

/** Every pumpkin of the night: where it grows, who carries it, and its walk home along the Hearth's flow field. */
export class Pumpkins {
  /** Use the same parcel and bow hit volume for picking and for the carrier badge. */
  pickGift(view: import('../camera/follow-camera.js').FollowCamera, x:number, y:number): Pumpkin | undefined {
    let closest = Infinity, hit: Pumpkin | undefined;
    for (const gift of this.list) {
      if (!gift.available) continue;
      const depth = (view.camera.position.x-gift.x)**2 + (view.camera.position.z-gift.z)**2;
      if (depth >= closest) continue;
      const r = gift.radius, base = this.map.ground(gift.x,gift.z) + gift.lift;
      if (!view.rayThroughUpright(x,y,gift.x,gift.z,r*1.08,base-r*.65,base+r*1.88)) continue;
      closest = depth;
      hit = gift;
    }
    return hit;
  }

  readonly list: Pumpkin[] = [];
  /** The teacup while it stands on land to be pushed (`TEACUP_ID`; stepped by `Teacup`, never delivered), else null. */
  cup: Pumpkin | null = null;
  /** The puzzles' heavy loads (`HEAVY_ID` on: the millstone; stepped by `Puzzles`, never delivered), pushed as the cup is. */
  readonly heavy: Pumpkin[] = [];
  delivered = 0;
  private nextPileSlot=0;
  private nextId = 0;
  private readonly direction = { x: 0, z: 0 };
  private readonly position = { x: 0, z: 0 };

  constructor(private readonly map: ForestMap, private readonly feedback: Feedback) {}

  /** Is a pumpkin on its way into Old Jack's mouth? */
  get delivering(): boolean {
    for (const pumpkin of this.list) if (pumpkin.state === 'delivering') return true;
    return false;
  }

  /** Replace the field with this night's crop. */
  grow(spawns: readonly PumpkinSpawn[]): void {
    this.list.length = 0;
    this.delivered = 0;this.nextPileSlot=0;
    for (const spawn of spawns) {
      const heading = ((Math.imul(this.nextId + 7, 2246822519) >>> 0) / 4294967296) * Math.PI * 2;
      this.list.push(new Pumpkin(this.nextId++, spawn.size, spawn.x, spawn.z, spawn.patch, heading));
    }
  }

  byId(id: number): Pumpkin | undefined {
    if (id === TEACUP_ID) return this.cup ?? undefined;
    if (id >= HEAVY_ID) return this.heavy.find(load => load.id === id);
    // Ids run on from one crop to the next, so a crop's pumpkins are consecutive.
    const first = this.list[0];
    return first ? this.list[id - first.id] : undefined;
  }

  /** The nearest pumpkin with a free slot whose edge is within `reach` of (x, z). */
  nearestOpen(x: number, z: number, reach: number): Pumpkin | null {
    let best: Pumpkin | null = null, bestDistance = Infinity;
    for (const pumpkin of this.list) { const d = Pumpkins.openEdge(pumpkin, x, z); if (d < reach && d < bestDistance) { bestDistance = d; best = pumpkin; } }
    for (const load of this.heavy) { const d = Pumpkins.openEdge(load, x, z); if (d < reach && d < bestDistance) { bestDistance = d; best = load; } }
    const cup = this.cup;
    if (cup) { const d = Pumpkins.openEdge(cup, x, z); if (d < reach && d < bestDistance) best = cup; }
    return best;
  }

  /** How far from (x, z) the edge of a load with a free slot is (Infinity when it is gone, locked or full). */
  private static openEdge(load: Pumpkin, x: number, z: number): number {
    if (!load.available || load.locked || load.freeSlot() < 0) return Infinity;
    const dx = load.x - x, dz = load.z - z;
    return Math.sqrt(dx * dx + dz * dz) - load.radius;
  }

  /**
   * Pumpkins are solid (Oct 10 2026, Ricardo: the Keeper and the Wicks "walk through pumpkins… we should walk around
   * them"): push a body of `radius` at `p` out of every pumpkin lying or being pushed in the woods, except the one it
   * works (`except`, a pumpkin's id). True when it moved.
   */
  pushOut(p: { x: number; z: number }, radius: number, except = -1): boolean {
    if (!this.zoneFresh) this.fillZone();
    const c = Math.floor((p.x - ZONE.min) / ZONE.cell), r = Math.floor((p.z - ZONE.min) / ZONE.cell);
    if (radius <= ZONE.body && c >= 0 && c < ZONE_CELLS && r >= 0 && r < ZONE_CELLS && this.zone[r * ZONE_CELLS + c] === 0) return false;
    let moved = false;
    for (const pumpkin of this.list) if (Pumpkins.shove(p, radius, pumpkin, except)) moved = true;
    // (The puzzles' heavy loads are solid too: a millstone is walked round, not through.)
    for (const load of this.heavy) if (Pumpkins.shove(p, radius, load, except)) moved = true;
    return moved;
  }

  /** A new step: the loads may have moved since the zone was drawn (`ZONE`); it is drawn again when next asked. */
  stale(): void { this.zoneFresh = false; }
  private readonly zone = new Uint8Array(ZONE_CELLS * ZONE_CELLS);
  private zoneFresh = false;
  private fillZone(): void {
    const zone = this.zone;
    zone.fill(0);
    for (const loads of [this.list, this.heavy]) for (const load of loads) {
      if (!load.available) continue;
      const reach = load.radius * 0.92 + ZONE.body + ZONE.cell;
      const c0 = Math.max(0, Math.floor((load.x - reach - ZONE.min) / ZONE.cell)), c1 = Math.min(ZONE_CELLS - 1, Math.floor((load.x + reach - ZONE.min) / ZONE.cell));
      const r0 = Math.max(0, Math.floor((load.z - reach - ZONE.min) / ZONE.cell)), r1 = Math.min(ZONE_CELLS - 1, Math.floor((load.z + reach - ZONE.min) / ZONE.cell));
      for (let r = r0; r <= r1; r++) zone.fill(1, r * ZONE_CELLS + c0, r * ZONE_CELLS + c1 + 1);
    }
    this.zoneFresh = true;
  }

  /** Push a body of `radius` at `p` out of one load (not the one it works, `except`). True when it moved. */
  private static shove(p: { x: number; z: number }, radius: number, pumpkin: Pumpkin, except: number): boolean {
    if (pumpkin.id === except || !pumpkin.available) return false;
    const dx = p.x - pumpkin.x, dz = p.z - pumpkin.z, reach = pumpkin.radius * 0.92 + radius, dSq = dx * dx + dz * dz;
    if (dSq >= reach * reach) return false;
    const d = Math.sqrt(dSq);
    if (d < 1e-4) { p.x += reach; return true; }
    const push = (reach - d) / d;
    p.x += dx * push; p.z += dz * push;
    return true;
  }

  /** The pumpkin still out in the woods whose footprint, grown by `margin`, covers (x, z), if any. */
  under(x: number, z: number, margin: number): Pumpkin | null {
    for (const pumpkin of this.list) if (Pumpkins.covers(pumpkin, x, z, margin)) return pumpkin;
    for (const load of this.heavy) if (Pumpkins.covers(load, x, z, margin)) return load;
    return this.cup && Pumpkins.covers(this.cup, x, z, margin) ? this.cup : null;
  }

  /** Whether a load still out in the woods covers (x, z) with its footprint grown by `margin`. */
  private static covers(load: Pumpkin, x: number, z: number, margin: number): boolean {
    const dx = x - load.x, dz = z - load.z, reach = load.radius + margin;
    return load.available && dx * dx + dz * dz < reach * reach;
  }

  /** Free whatever slot this Wick held. */
  release(pumpkinId: number, wickId: number): void {
    this.byId(pumpkinId)?.release(wickId);
  }

  /** Step every pumpkin. `toHearth` is the carriers' flow field; returns pumpkins that finished delivery this step. */
  step(dt: number, toHearth: FlowField, onDelivered: (pumpkin: Pumpkin) => void): void {
    const hearth = this.map.hearth;
    for (const pumpkin of this.list) {
      pumpkin.px = pumpkin.x; pumpkin.pz = pumpkin.z; pumpkin.plift = pumpkin.lift;
      pumpkin.stateTime += dt;
      if (pumpkin.state === 'gone') continue;
      if (pumpkin.state === 'delivering') {
        // Place parcels in rows across the snowy apron in front of the tree.
        const mouth = HEARTH.mouth, t = Math.min(1, pumpkin.stateTime / mouth.toss), slot=pumpkin.pileSlot%12,
          column=(slot%6)-2.5, mx=hearth.x+column*.65, mz=hearth.z+4.16-.068*column*column+Math.floor(slot/6)*.63;
        pumpkin.x = pumpkin.tossX + (mx - pumpkin.tossX) * t;
        pumpkin.z = pumpkin.tossZ + (mz - pumpkin.tossZ) * t;
        // Its middle reaches the grin: the view stands a pumpkin 0.74 of its radius over its lift.
        const into = mouth.height - pumpkin.radius * 0.74 + this.map.ground(mx,mz) - this.map.ground(pumpkin.x, pumpkin.z);
        pumpkin.lift = pumpkin.tossLift + (into - pumpkin.tossLift) * t + 4 * mouth.arc * t * (1 - t);
        if (t >= 1) {
          pumpkin.state = 'gone'; pumpkin.stateTime = 0;
          this.delivered++;
          onDelivered(pumpkin);
          this.feedback.delivered(pumpkin);
        }
        continue;
      }
      if (!this.heave(pumpkin)) {
        // Wicks on their way to it line up behind it, against the way home.
        this.aim(pumpkin, toHearth, dt);
        continue;
      }
      if (!this.push(pumpkin, toHearth, dt, (pumpkin.size === 2 ? 0.85 : 1)*pumpkin.paceFactor, pumpkin.radius * 0.8)) continue;
      // Brought round to his face: up it goes into his grin.
      const dx = pumpkin.x - hearth.x, dz = pumpkin.z - hearth.z - HEARTH.intake.forward;
      if (dx * dx + dz * dz < (HEARTH.intake.radius + pumpkin.radius) ** 2) {
        pumpkin.pileSlot=this.nextPileSlot++;
        pumpkin.state = 'delivering'; pumpkin.stateTime = 0;
        pumpkin.tossX = pumpkin.x; pumpkin.tossZ = pumpkin.z; pumpkin.tossLift = pumpkin.lift;
        pumpkin.slots.fill(-1);
      }
    }
  }

  /**
   * A load is taken up once enough pushers stand at it (`required`, unless it is `locked`) and put down when too few are
   * left; true while it is pushed (`carried`). Pumpkins, the teacup and the millstone alike.
   */
  heave(load: Pumpkin): boolean {
    const ready = !load.locked && load.carriers >= load.required;
    if (ready && load.state === 'rest') { load.state = 'carried'; load.stateTime = 0; this.feedback.pickedUp(load); }
    if (!ready && load.state === 'carried') { load.state = 'rest'; load.stateTime = 0; }
    return load.state === 'carried';
  }

  /**
   * Pushed along the ground down `field` (`pace` times a pumpkin's pace, colliding as a circle of `body`): a heave or two
   * in place gets it going, then it gathers speed; extra hands make it quicker, up to a point. False where the field
   * does not reach.
   */
  push(pumpkin: Pumpkin, field: FlowField, dt: number, pace: number, body: number): boolean {
    const extra = (pumpkin.carriers - pumpkin.required) / Math.max(1, pumpkin.required);
    const speed = Math.min(2.3, 1.35 * (1 + extra * 0.55)) * pace * smoothstep(0.12, 0.7, pumpkin.stateTime);
    if (!field.direction(pumpkin.x, pumpkin.z, this.direction)) return false;
    this.position.x = pumpkin.x + this.direction.x * speed * dt;
    this.position.z = pumpkin.z + this.direction.z * speed * dt;
    this.map.resolveCircle(this.position, body);
    pumpkin.x = this.position.x; pumpkin.z = this.position.z;
    const way = Math.atan2(this.direction.x, this.direction.z);
    pumpkin.heading = turnToward(pumpkin.heading, way, 2.2 * dt);
    pumpkin.course = turnToward(pumpkin.course, way, 3 * dt);
    return true;
  }

  /** Line a resting load up behind its way along `field` while Wicks are on their way to it. */
  aim(pumpkin: Pumpkin, field: FlowField, dt: number): void {
    if (pumpkin.assigned > 0 && field.direction(pumpkin.x, pumpkin.z, this.direction)) {
      pumpkin.course = turnToward(pumpkin.course, Math.atan2(this.direction.x, this.direction.z), 4 * dt);
    }
  }

  /** Pumpkins still out in the woods. */
  get remaining(): number { let count = 0; for (const pumpkin of this.list) if (pumpkin.available) count++; return count; }
}
