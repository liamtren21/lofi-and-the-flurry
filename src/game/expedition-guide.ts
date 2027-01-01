import { RescueGuide } from './rescue-guide.js';
import { NIGHT } from '../config.js';
import { FlowField } from '../nav/flow-field.js';
import type { NightWorld } from './night-world.js';
import type { Point } from '../world/forest-map.js';
import type { Lantern } from '../items/lanterns.js';
import type { Wick } from '../crew/wick.js';

/** Where the guide leads, and how much a crew is still needed there (its own pick weighs these). */
interface Destination extends Point {
  id: string;
  kind: 'pumpkin' | 'bramble' | 'lantern' | 'home' | 'crew' | 'goal' | 'rescue';
  required: number;
  assigned: number;
  /** A lantern's own pull (the Hallow-fire first, then a ward, then a trail lantern): lower goes first. */
  rank: number;
}

/** The longest route drawn (cells), and how often a cell is kept as a point of it. */
const ROUTE_CELLS = 350, ROUTE_EVERY = 4;

/**
 * Where the minimap leads, and the walkable way there: the hour's goal (home once it is done, or when the bell is
 * near); with no goal pinned, it picks for itself (the nearest job the crew can do, scored).
 */
export class ExpeditionGuide {
  private readonly rescueGuide = new RescueGuide();
  private readonly rescue: Destination = { id: 'rescue', kind: 'rescue', x: 0, z: 0, required: 0, assigned: 0, rank: 0 };
  target: Destination | null = null;
  readonly route: Point[] = [];
  private field: FlowField | null = null;
  /** What the route was last built for (the target, where it was, and how many thorns had burned). */
  private routeId = '';
  private routeX = NaN;
  private routeZ = NaN;
  private routeCleared = -1;
  /** The route's points, kept for reuse (it is redrawn six times a second). */
  private readonly points: Point[] = [];
  /** The hour's goal, when there is one: the guide leads there (home once it is done) instead of choosing. */
  private pinned: { x: number; z: number } | null = null;
  private pinnedHome = false;
  private readonly home: Destination = { id: 'home', kind: 'home', x: 0, z: 0, required: 0, assigned: 0, rank: 0 };
  private readonly goal: Destination = { id: 'goal', kind: 'goal', x: 0, z: 0, required: 0, assigned: 0, rank: 0 };

  reset(): void { this.target = null; this.routeId = ''; this.route.length = 0; this.pinned = null; this.pinnedHome = false; }

  /** Lead to `point` (the hour's goal), or home when `home`; neither: choose as before. */
  pin(point: { x: number; z: number } | null, home = false): void { this.pinned = point; this.pinnedHome = home; }

  update(world: NightWorld): void {
    const { map } = world, home = this.home, pinned = this.pinned;
    home.x = map.hearth.x; home.z = map.hearth.z - 4.2;
    const captive = this.rescueGuide.update(world);
    let target: Destination;
    if(world.route.active){target=this.goal;target.x=world.route.target.x;target.z=world.route.target.z;}
    else if (world.snuffer.present) { target = this.goal; target.x = world.snuffer.x; target.z = world.snuffer.z; }
    else if (captive) { target = this.rescue; target.x = captive.x; target.z = captive.z; }
    else if ((world.clock.running && world.clock.progress >= NIGHT.warningAt) || this.pinnedHome) target = home;
    else if (pinned) { target = this.goal; target.x = pinned.x; target.z = pinned.z; }
    else target = this.choose(world);
    this.target = target;
    this.field ??= new FlowField(world.grid);
    let cleared = 0;
    for (const bramble of world.brambles.list) if (bramble.cleared) cleared++;
    const x = Math.round(target.x), z = Math.round(target.z);
    if (target.id !== this.routeId || x !== this.routeX || z !== this.routeZ || cleared !== this.routeCleared) {
      this.routeId = target.id; this.routeX = x; this.routeZ = z; this.routeCleared = cleared;
      this.field.buildFrom(target.x, target.z);
    }
    this.trace(world);
  }

  /** With no goal pinned: the nearest job the crew can do (a pumpkin, thorns, a lantern, strays), or home. */
  private choose(world: NightWorld): Destination {
    const { keeper, crew, hearth } = world, home = this.home, candidates: Destination[] = [];
    for (const p of world.pumpkins.list) {
      if (p.state !== 'rest' || p.locked || p.assigned >= p.required) continue;
      candidates.push({ id: `pumpkin:${p.id}`, kind: 'pumpkin', x: p.x, z: p.z, required: p.required, assigned: p.assigned, rank: 0 });
    }
    for (const b of world.brambles.list) if (b.open) candidates.push({ id: `bramble:${b.id}`, kind: 'bramble', x: b.x, z: b.z + 0.65, required: b.required, assigned: b.assigned, rank: 0 });
    // Lanterns the Keeper can walk to: not behind the Thornwood's walls, and over the river only from over the river.
    const across = world.teacup.farSide(keeper.x, keeper.z);
    for (const l of world.lanterns.list) {
      if (!l.open || world.grid.nearestOpen(l.x, l.z, 2) < 0) continue;
      if (world.teacup.farSide(l.x, l.z) ? !across : across || !world.reachesHome(l.x, l.z)) continue;
      candidates.push(lanternDestination(l));
    }
    let closest: { x: number; z: number } | null = null, closestDistance = Infinity;
    for (const w of crew.wicks) {
      if (!waiting(world, w)) continue;
      const d = Math.hypot(w.x - keeper.x, w.z - keeper.z);
      if (d <= closestDistance) { closestDistance = d; closest = w; }
    }
    if (closest) candidates.push({ id: 'crew', kind: 'crew', x: closest.x, z: closest.z, required: 0, assigned: 0, rank: 0 });
    candidates.push(home);
    const followers = crew.followers.length, last = this.target?.id;
    const score = (d: Destination): number => {
      const shortage = Math.max(0, d.required - d.assigned - followers);
      const priority = (d.kind === 'bramble' || d.kind === 'lantern') && d.assigned >= d.required ? -60
        : d.kind === 'home' ? (hearth.waiting > 0 && followers === 0 ? -20 : 200)
        : d.kind === 'lantern' ? d.rank
          : d.kind === 'crew' ? (followers < 5 ? -25 : 70) : d.kind === 'bramble' ? 8 : 0;
      return Math.hypot(d.x - keeper.x, d.z - keeper.z) + shortage * 45 + priority - (d.id === last ? 6 : 0);
    };
    let best = home, bestScore = score(home);
    for (const d of candidates) { const s = score(d); if (s < bestScore) { best = d; bestScore = s; } }
    return best;
  }

  /** A downhill walk on the navigation grid from the Keeper (diagonal moves obey the same corner rule as carriers). */
  private trace(world: NightWorld): void {
    this.route.length = 0;
    const field = this.field, grid = world.grid;
    if (!field) return;
    let cell = grid.nearestOpen(world.keeper.x, world.keeper.z);
    if (cell < 0 || !Number.isFinite(field.settle(cell))) return;
    this.push(world.keeper.x, world.keeper.z);
    for (let step = 0; step < ROUTE_CELLS && cell >= 0; step++) {
      if (step % ROUTE_EVERY === 0 || field.settle(cell) === 0) this.push(grid.centerX(cell), grid.centerZ(cell));
      cell = field.downhill(cell);
    }
  }

  private push(x: number, z: number): void {
    const point = this.points[this.route.length] ??= { x: 0, z: 0 };
    point.x = x; point.z = z;
    this.route.push(point);
  }
}

/** A Wick out there waiting for the crew: alone, snuffed, or at a job short of hands with no one following. */
function waiting(world: NightWorld, w: Wick): boolean {
  if (w.state === 'idle' || w.state === 'snuffed') return true;
  if (world.crew.followers.length > 0) return false;
  if (w.state === 'carry') return world.pumpkins.byId(w.pumpkin)?.state === 'rest';
  const site = w.state === 'kindle' ? world.lanterns.byId(w.lantern) : w.state === 'clear' ? world.brambles.byId(w.bramble) : null;
  return !!site && site.workers < site.required;
}

/** An unlit lantern as a destination: the Hallow-fire, a lane's ward, or a trail lantern. */
function lanternDestination(l: Lantern): Destination {
  let assigned = 0;
  for (const id of l.slots) if (id >= 0) assigned++;
  return { id: `lantern:${l.id}`, kind: 'lantern', x: l.x, z: l.z + 0.65, required: l.required, assigned, rank: l.beacon ? -25 : l.ward ? 70 : 55 };
}
