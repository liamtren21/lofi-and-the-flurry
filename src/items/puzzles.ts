import { PUZZLE } from '../config.js';
import { FlowField } from '../nav/flow-field.js';
import type { NavGrid } from '../nav/nav-grid.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Wick } from '../crew/wick.js';
import type { Feedback } from '../game/feedback.js';
import type { Keepsakes } from './keepsakes.js';
import { HEAVY_ID, Pumpkin, type Pumpkins } from './pumpkin.js';
import { PUZZLES, type PuzzlePlan } from './puzzle-plan.js';

/** A lane puzzle as it stands tonight: sealed, or open (its door sinking, then sunk). */
export class Puzzle {
  open = false;
  /** How far its door has sunk (0 shut .. 1 open), for the view. */
  door = 0;
  /** Chimes: which stones are lit (rung in turn so far), the one the tune is ringing at (-1 none) and for how long. */
  readonly lit: boolean[];
  rung = 0;
  ringing = -1;
  ringFor = 0;
  /** A wrong stone was rung: seconds the stones flash dark (for the view). */
  sour = 0;
  /** Plate: the Wicks standing on it now. */
  weight = 0;
  /** Stone: the millstone the crew pushes (`Pumpkins.heavy`), and how far it has rolled (metres, for the view's turn). */
  readonly load: Pumpkin | null;
  rolled = 0;
  constructor(readonly plan: PuzzlePlan, id: number) {
    this.lit = plan.kind === 'chimes' ? plan.stones.map(() => false) : [];
    const stone = PUZZLE.stone;
    this.load = plan.kind === 'stone'
      ? new Pumpkin(HEAVY_ID + id, 1, plan.start[0], plan.start[1], 'millstone', 0, { radius: stone.radius, required: stone.required, extra: stone.extra, reach: stone.reach, pose: 1 })
      : null;
  }
}

/** What a puzzle wants of the Wicks: those standing idle and lit, for a plate to count. */
export interface PuzzleCrew { readonly wicks: readonly Wick[] }

/**
 * The lane puzzles (`PUZZLES`): bell stones rung with the tune in order (a wrong one and they all go dark), a plate that
 * opens its shrine with `PUZZLE.plate.need` Wicks standing on it (thrown there they stay, until the tune calls them
 * home), and a millstone the crew pushes like the teacup (`Pumpkins.heavy`) down its way into its socket. Solved, the
 * shrine's door sinks and its keepsake is free to take (`Keepsakes.release`). A puzzle whose keepsake is found stands
 * open from the start. No three.js in here.
 */
export class Puzzles {
  bellsLocked=false;
  readonly list: Puzzle[] = PUZZLES.map((plan, i) => new Puzzle(plan, i));
  /** Each millstone's way to its socket (rebuilt as thorns burn: `refreshRoutes`). */
  private readonly ways = new Map<Puzzle, FlowField>();

  constructor(private readonly grid: NavGrid, private readonly pumpkins: Pumpkins, private readonly keeper: Keeper,
    private readonly crew: PuzzleCrew, private readonly keepsakes: Keepsakes, private readonly feedback: Feedback) {
    for (const puzzle of this.list) {
      if (!puzzle.load) continue;
      this.ways.set(puzzle, new FlowField(grid));
      pumpkins.heavy.push(puzzle.load);
    }
  }

  /** A new hour: each sealed, its stones dark and its millstone back where it started; open if its keepsake is found. */
  reset(found: ReadonlySet<number>): void {
    for (const puzzle of this.list) {
      const plan = puzzle.plan, done = found.has(plan.keepsake);
      puzzle.open = done; puzzle.door = done ? 1 : 0; puzzle.rung = 0; puzzle.ringing = -1; puzzle.ringFor = 0; puzzle.sour = 0; puzzle.weight = 0; puzzle.rolled = 0;
      puzzle.lit.fill(done);
      const load = puzzle.load;
      if (!load || plan.kind !== 'stone') continue;
      const [x, z] = done ? plan.socket : plan.start;
      load.x = load.px = x; load.z = load.pz = z; load.slots.fill(-1); load.carriers = 0; load.stateTime = 0;
      load.state = done ? 'gone' : 'rest';
      load.heading = load.course = Math.atan2(plan.socket[0] - plan.start[0], plan.socket[1] - plan.start[1]);
    }
    this.refreshRoutes();
  }

  /** The ways changed (thorns burned): each millstone's way home, locked while its socket cannot be reached. */
  refreshRoutes(): void {
    for (const [puzzle, way] of this.ways) {
      const plan = puzzle.plan, load = puzzle.load!;
      if (plan.kind !== 'stone') continue;
      way.buildFromArea(plan.socket[0], plan.socket[1], 0.6);
      const cell = this.grid.nearestOpen(load.x, load.z, 4);
      load.locked = cell < 0 || !Number.isFinite(way.settle(cell));
    }
  }

  step(dt: number): void {
    for (const puzzle of this.list) {
      if (puzzle.open) { puzzle.door = Math.min(1, puzzle.door + dt / PUZZLE.open); continue; }
      puzzle.sour = Math.max(0, puzzle.sour - dt);
      const plan = puzzle.plan;
      if (plan.kind === 'chimes') { if(!this.bellsLocked)this.listen(puzzle, plan.stones, plan.order, dt); }
      else if (plan.kind === 'plate') this.weigh(puzzle, plan.plate);
      else this.roll(puzzle, plan.socket, dt);
    }
  }

  /** The tune played by a bell stone rings it: the next in order lights, a wrong one puts them all out. */
  private listen(puzzle: Puzzle, stones: readonly (readonly [number, number])[], order: readonly number[], dt: number): void {
    const keeper = this.keeper, reach = PUZZLE.chimes.reach;
    // (The nearest stone within reach: two stand a little over 2 m apart.)
    let at = -1, nearest = reach * reach;
    if (keeper.ringing) for (let i = 0; i < stones.length; i++) {
      const d = (keeper.x - stones[i][0]) ** 2 + (keeper.z - stones[i][1]) ** 2;
      if (d < nearest) { nearest = d; at = i; }
    }
    if (at !== puzzle.ringing) { puzzle.ringing = at; puzzle.ringFor = 0; }
    if (at < 0 || puzzle.lit[at]) return;
    puzzle.ringFor += dt;
    if (puzzle.ringFor < PUZZLE.chimes.hold) return;
    const [x, z] = stones[at];
    if (order[puzzle.rung] === at) {
      puzzle.lit[at] = true; puzzle.rung++;
      this.feedback.puzzle('chime', x, z, puzzle.rung - 1);
      if (puzzle.rung >= order.length) this.solve(puzzle);
      return;
    }
    // Out of order: a sour clunk, and every stone goes dark again.
    puzzle.lit.fill(false); puzzle.rung = 0; puzzle.sour = 0.8;
    this.feedback.puzzle('wrong', x, z);
  }

  /** The Wicks standing on the plate (idle and lit): enough at once and the shrine opens. */
  private weigh(puzzle: Puzzle, plate: readonly [number, number]): void {
    const radius = PUZZLE.plate.radius;
    let weight = 0;
    for (const wick of this.crew.wicks) {
      if (wick.state !== 'idle' || !wick.lit || wick.puppet || wick.lift > 0.05) continue;
      if ((wick.x - plate[0]) ** 2 + (wick.z - plate[1]) ** 2 < radius * radius) weight++;
    }
    if (weight !== puzzle.weight) {
      if (weight > puzzle.weight) this.feedback.puzzle('plate', plate[0], plate[1], Math.min(weight, PUZZLE.plate.need));
      puzzle.weight = weight;
    }
    if (weight >= PUZZLE.plate.need) this.solve(puzzle);
  }

  /** Pushed by enough Wicks it rolls down its way; at its socket it drops in. */
  private roll(puzzle: Puzzle, socket: readonly [number, number], dt: number): void {
    const load = puzzle.load!, way = this.ways.get(puzzle)!, stone = PUZZLE.stone;
    if (load.state === 'gone') return;
    load.px = load.x; load.pz = load.z; load.stateTime += dt;
    if (this.pumpkins.heave(load)) this.pumpkins.push(load, way, dt, stone.pace, stone.body);
    else this.pumpkins.aim(load, way, dt);
    puzzle.rolled += Math.sqrt((load.x - load.px) ** 2 + (load.z - load.pz) ** 2);
    if ((load.x - socket[0]) ** 2 + (load.z - socket[1]) ** 2 > stone.home * stone.home) return;
    // Home: it drops into its socket, its pushers let go.
    load.x = socket[0]; load.z = socket[1]; load.state = 'gone'; load.slots.fill(-1);
    this.feedback.puzzle('rolled', socket[0], socket[1]);
    this.solve(puzzle);
  }

  private solve(puzzle: Puzzle): void {
    if (puzzle.open) return;
    puzzle.open = true;
    puzzle.lit.fill(true);
    this.keepsakes.release(puzzle.plan.keepsake);
    this.feedback.puzzle('solved', puzzle.plan.x, puzzle.plan.z);
  }

  /** The unsolved puzzle holding this thorn ring or lantern shut (`PuzzlePlan.opens`), if any. */
  holding(what: { bramble?: number; lantern?: number }): Puzzle | null {
    for (const puzzle of this.list) {
      const opens = puzzle.plan.opens;
      if (puzzle.open || !opens) continue;
      if ((what.bramble !== undefined && opens.bramble === what.bramble) || (what.lantern !== undefined && opens.lantern === what.lantern)) return puzzle;
    }
    return null;
  }

  /** The sealed puzzle nearest the Keeper within `PUZZLE.near` (its prompt's), if any. */
  nearest(): Puzzle | null {
    const keeper = this.keeper, near = PUZZLE.near;
    let best: Puzzle | null = null, bestDistance = near * near;
    for (const puzzle of this.list) {
      if (puzzle.open) continue;
      const plan = puzzle.plan, at = plan.kind === 'stone' && puzzle.load ? puzzle.load : plan;
      const d = Math.min((keeper.x - plan.x) ** 2 + (keeper.z - plan.z) ** 2, (keeper.x - at.x) ** 2 + (keeper.z - at.z) ** 2);
      if (d < bestDistance) { bestDistance = d; best = puzzle; }
    }
    return best;
  }
}
