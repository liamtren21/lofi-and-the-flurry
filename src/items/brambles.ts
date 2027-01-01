import type { Circle, ForestMap } from '../world/forest-map.js';
import type { Ward } from '../story/hours.js';
import { THORN_WALLS, WALL, wallCircles, wallStands, type Zone } from '../world/thornwood.js';
import { segmentDistance } from '../util/math.js';
import { JobSite } from './job-site.js';
import { spreadAll } from '../world/stretch.js';

export interface BramblePlan extends Circle {
  id: number;
  /**
   * `ring`: thorns round a harvest clearing (`patch`), worked from their south face. `gate`: the knot of thorns across
   * a lane's trail in the Thornwood walls (`lane`), worked from the garden side (`face`, the way it faces: radians as a
   * heading), from round `night` (the hour the bell loosens it) on.
   */
  kind: 'ring' | 'gate';
  patch: string;
  lane?: Ward;
  face?: number;
  name: string;
  required: number;
  night: number;
  /** Seconds of burning it takes with enough Wicks at it. */
  burn: number;
}

/**
 * Rings enclose harvest clearings; gates are the Thornwood's knots (`src/world/thornwood.ts`): each lane's woods open
 * when its knot burns, from its own hour (the hour the story goes there: the churchyard at eight, the Well House at
 * nine, the orchard at ten) and only with a crowd big enough, so the night opens up one lane at a time. Its crowds
 * (12, 22, 32 since Oct 14 2026: 20 and 28 until the rally brought each pumpkin's new Wicks out to the Keeper) keep
 * each gate most of a typical crew (`output/probes/wick-economy.mts`). Ids are saved
 * (`Progress.brambles`): never reuse one (2 was the Hollow's ring, gone with the river).
 */
export const BRAMBLE_PLANS: readonly BramblePlan[] = spreadAll<BramblePlan>([
  { id: 0, kind: 'ring', patch: 'fence', name: 'Harvest thorns', x: 22, z: 10, r: 4.8, required: 5, night: 1, burn: 5 },
  { id: 1, kind: 'ring', patch: 'graves', name: 'Moon garden thorns', x: -34, z: -26, r: 5.8, required: 10, night: 2, burn: 7 },
  { id: 3, kind: 'gate', patch: '', lane: 'church', name: 'Churchyard Lane thorns', x: -27.6, z: 4.8, r: 1.7, face: Math.atan2(3.6, 7.2), required: 12, night: 2, burn: 8 },
  { id: 4, kind: 'gate', patch: '', lane: 'well', name: 'Well Lane thorns', x: -3, z: 0.2, r: 1.7, face: Math.atan2(0.6, 4.1), required: 22, night: 3, burn: 10 },
  { id: 5, kind: 'gate', patch: '', lane: 'orchard', name: 'Orchard Row thorns', x: 25.6, z: 0, r: 1.7, face: Math.atan2(-3.6, 10), required: 32, night: 4, burn: 12 },
]);

/**
 * Where the Wicks burning a gate stand: rows round its garden face (the first `first` metres off its thorns), `spacing`
 * apart, no further round than `flank` and never in the wall either side.
 */
const GATE_ROWS = { first: 0.3, rows: 0.5, spacing: 0.47, flank: 1.25 } as const;

export class Bramble extends JobSite {
  active = false;
  cleared = false;
  progress = 0;
  workers = 0;
  clearTime = 1e4;
  /** A gate's slots: the angle round from its face and the distance from its middle. */
  private readonly layout: { angle: number[]; distance: number[] } | null;

  constructor(readonly plan: BramblePlan) {
    super(plan.kind === 'gate' ? plan.required + 3 : plan.required);
    this.layout = plan.kind === 'gate' ? gateLayout(this.slots.length, plan) : null;
  }
  get id(): number { return this.plan.id; }
  get gate(): boolean { return this.plan.kind === 'gate'; }
  /** Where the crew works it: a ring's south face, a gate's garden face. */
  get x(): number { return this.gate ? this.plan.x + Math.sin(this.plan.face!) * (this.plan.r + GATE_ROWS.first) : this.plan.x; }
  get z(): number { return this.gate ? this.plan.z + Math.cos(this.plan.face!) * (this.plan.r + GATE_ROWS.first) : this.plan.z + this.plan.r + 0.25; }
  get required(): number { return this.plan.required; }
  /** Held shut by a lane puzzle (`PuzzlePlan.opens`): it stands and takes no fire until the puzzle is solved. */
  held = false;
  /** Solved its puzzle: it burns away by itself, no crowd needed (and no work for one: not `open`). */
  forced = false;
  /** Open to the crew's work: thrown Wicks take it up, its label shows. */
  get open(): boolean { return this.active && !this.cleared && !this.held && !this.forced; }
  /** It can burn now: open to the crew, or burning away by itself (`forced`). */
  get afire(): boolean { return this.active && !this.cleared && !this.held; }
  /** A gate before its hour: it stands, but no fire takes to it yet. */
  get sealed(): boolean { return !this.active && !this.cleared; }
  /** In the way: solid, and shutting its patch's pumpkins in (held by a puzzle too). */
  get standing(): boolean { return this.active && !this.cleared; }
  /** On fire: its whole crowd at it (or its puzzle solved: `forced`) and the burn begun. */
  get burning(): boolean { return this.afire && this.progress > 0 && (this.workers >= this.required || this.forced); }

  slotPosition(slot: number, out: { x: number; z: number }): void {
    if (this.layout) {
      const angle = this.plan.face! + this.layout.angle[slot], reach = this.layout.distance[slot];
      out.x = this.plan.x + Math.sin(angle) * reach; out.z = this.plan.z + Math.cos(angle) * reach;
      return;
    }
    const angle = (slot / Math.max(1, this.slots.length - 1) - 0.5) * 1.65;
    const radius = this.plan.r + 0.8;
    out.x = this.plan.x + Math.sin(angle) * radius;
    out.z = this.plan.z + Math.cos(angle) * radius;
  }
}

/** Rows round a gate's face, each filled from the middle outward; the second row stands between the first's Wicks. */
function gateLayout(count: number, plan: BramblePlan): { angle: number[]; distance: number[] } {
  const angle: number[] = [], distance: number[] = [];
  // Clear of the walls running off either side of the knot (a Wick's own radius and a little more).
  const free = (offset: number, d: number): boolean => {
    const x = plan.x + Math.sin(plan.face! + offset) * d, z = plan.z + Math.cos(plan.face! + offset) * d;
    return !THORN_WALLS.some(wall => wall.points.some((a, i) => i > 0 && segmentDistance(x, z, wall.points[i - 1].x, wall.points[i - 1].z, a.x, a.z) < WALL.radius + 0.25));
  };
  for (let row = 0; angle.length < count && row < 12; row++) {
    const d = plan.r + GATE_ROWS.first + row * GATE_ROWS.rows, step = GATE_ROWS.spacing / d, stagger = row % 2 ? 0.5 : 0;
    for (let k = 0; angle.length < count; k++) {
      const offset = (k + stagger) * step;
      if (offset > GATE_ROWS.flank) break;
      if (free(offset, d)) { angle.push(offset); distance.push(d); }
      if (offset > 0 && angle.length < count && free(-offset, d)) { angle.push(-offset); distance.push(d); }
    }
  }
  return { angle, distance };
}

/** Crew strength is a hard threshold. Recalling or losing workers pauses the burn. */
export class Brambles {
  readonly list = BRAMBLE_PLANS.map(plan => new Bramble(plan));
  /**
   * Each by its id (ids skip numbers, so not `list[id]`) and each lane's gate: looked up per kindling Wick per step and
   * per wall per frame, so kept in tables instead of searching the list with a closure each time.
   */
  private readonly byIds: (Bramble | undefined)[] = [];
  private readonly gates = new Map<Ward, Bramble>();
  /** The Thornwood's walls as solid circles, worked out once. */
  private readonly walls = THORN_WALLS.map(wall => ({ wall, circles: wallCircles(wall) }));
  /**
   * A boss battle's ring of thorns (`setArena`): it closes round the arena as the fight starts and withers when it ends,
   * solid while it stands, so neither the Keeper nor the crew leaves (nor wanders in). `ring` is the last one raised
   * (kept as it withers), `arenaTime` the seconds since it rose or fell.
   */
  ring: Arena | null = null;
  /**
   * A ring about to rise (a boss waking, its scene playing): presentation only, so the view can build its thicket while
   * the scene starts instead of as the fight does (the briars take most of a second to build: Oct 14 2026).
   */
  expected: Arena | null = null;
  arenaUp = false;
  arenaTime = 1e4;
  private arenaCircles: Circle[] = [];
  constructor(private readonly map: ForestMap) {
    for (const barrier of this.list) {
      this.byIds[barrier.id] = barrier;
      if (barrier.gate && barrier.plan.lane && !this.gates.has(barrier.plan.lane)) this.gates.set(barrier.plan.lane, barrier);
    }
  }

  reset(cleared: readonly number[], night: number): void {
    for (const barrier of this.list) {
      barrier.active = night >= barrier.plan.night;
      barrier.cleared = cleared.includes(barrier.id);
      barrier.progress = barrier.cleared ? 1 : 0;
      // (Long since: a ring or wall burned in an earlier hour is simply gone, with no collapse or wither replayed.)
      barrier.workers = 0; barrier.clearTime = 1e4; barrier.slots.fill(-1); barrier.held = false; barrier.forced = false;
    }
    this.arenaUp = false; this.arenaTime = 1e4; this.arenaCircles = []; this.expected = null;
    this.refreshCollision();
  }

  /** Raise a battle's ring of thorns round (x, z) at `radius`, or (null) let it wither. */
  setArena(ring: Arena | null): void {
    if (!ring && !this.arenaUp) return;
    if (ring) this.ring = ring;
    this.arenaUp = !!ring; this.arenaTime = 0;
    this.arenaCircles = ring ? arenaCircles(ring) : [];
    this.refreshCollision();
  }
  get clearedIds(): number[] { return this.list.filter(b => b.cleared).map(b => b.id); }
  /** How many have burned (no array: the map asks every frame). */
  get clearedCount(): number { let count = 0; for (const barrier of this.list) if (barrier.cleared) count++; return count; }
  byId(id: number): Bramble | undefined { return id >= 0 ? this.byIds[id] : undefined; }
  blocks(patch: string): boolean { return this.list.some(b => b.standing && b.plan.patch === patch); }
  /** The gate into a lane's woods. */
  gate(lane: Ward): Bramble | undefined { return this.gates.get(lane); }
  /** Is this part of the woods open: the garden always, a lane once its gate has burned. */
  readonly zoneOpen = (zone: Zone): boolean => zone === 'garden' || this.gate(zone)?.cleared === true;
  /** The Thornwood's walls still standing. */
  standingWalls(): typeof THORN_WALLS[number][] { return this.walls.filter(entry => wallStands(entry.wall, this.zoneOpen)).map(entry => entry.wall); }

  nearestOpen(x: number, z: number, reach: number): Bramble | null {
    let result: Bramble | null = null, distance = reach;
    for (const barrier of this.list) {
      if (!barrier.open || barrier.freeSlot() < 0) continue;
      const d = Math.hypot(x - barrier.x, z - barrier.z);
      if (d < distance) { distance = d; result = barrier; }
    }
    return result;
  }
  release(id: number, wick: number): void {
    this.byId(id)?.release(wick);
  }

  step(dt: number, onCleared: (barrier: Bramble) => void): void {
    this.arenaTime += dt;
    for (const barrier of this.list) {
      barrier.clearTime += dt;
      if (!barrier.afire || (barrier.workers < barrier.required && !barrier.forced)) continue;
      barrier.progress = Math.min(1, barrier.progress + dt / barrier.plan.burn);
      if (barrier.progress < 1) continue;
      barrier.cleared = true; barrier.clearTime = 0; barrier.slots.fill(-1);
      this.refreshCollision();
      onCleared(barrier);
    }
  }

  /** Burn a lane's gate outright (a story moment that carries the Keeper past it): its walls go as if long burned. */
  burnGate(lane: Ward): boolean {
    const gate = this.gate(lane);
    if (!gate || gate.cleared) return false;
    gate.cleared = true; gate.progress = 1; gate.clearTime = 1e4; gate.slots.fill(-1);
    this.refreshCollision();
    return true;
  }

  /** Solid: the rings still closed, every gate not yet burned, and the walls still standing. */
  private refreshCollision(): void {
    const thorns: Circle[] = [];
    for (const barrier of this.list) {
      if (barrier.gate ? !barrier.cleared : barrier.standing) thorns.push(barrier.plan);
    }
    for (const { wall, circles } of this.walls) if (wallStands(wall, this.zoneOpen)) thorns.push(...circles);
    thorns.push(...this.arenaCircles);
    this.map.setThorns(thorns);
  }
}

/** A boss battle's arena: the ring of thorns round (x, z), `radius` metres out. */
export interface Arena { x: number; z: number; radius: number }

/** An arena's ring as solid circles, a thorn wall's thickness and spacing apart. */
export function arenaCircles(ring: Arena): Circle[] {
  const count = Math.max(8, Math.ceil(Math.PI * 2 * ring.radius / WALL.spacing)), circles: Circle[] = [];
  for (let i = 0; i < count; i++) {
    const angle = i / count * Math.PI * 2;
    circles.push({ x: ring.x + Math.sin(angle) * ring.radius, z: ring.z + Math.cos(angle) * ring.radius, r: WALL.radius });
  }
  return circles;
}
