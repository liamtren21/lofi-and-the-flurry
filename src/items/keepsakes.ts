import { KEEPSAKE } from '../config.js';
import type { Feedback } from '../game/feedback.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Strike } from '../crew/crew.js';
import { KEEPSAKES, type KeepsakeSpot } from './keepsake-plan.js';
import { PUZZLES, SHRINE_RADIUS } from './puzzle-plan.js';

/**
 * A sealed one, freed, drifts out of its shrine's doorway over `seconds` to stand `step` metres past the shrine's wall
 * (Oct 14 2026, Ricardo: the wayside shrine's plate opened it, "but we then cannot get the collectible... it's too small
 * for me to get it out": every sealed keepsake stood at its shrine's middle, inside the solid shrine, 1.27 m at the
 * nearest from a Keeper who picks up within `KEEPSAKE.pick`, 1.15 m, so none of the three could be taken).
 */
const EMERGE = { seconds: 1.8, step: 0.65 } as const;

/**
 * Where a keepsake is at: hidden under the leaves (until the tune is played near), still wrapped (silk, or in a nest),
 * lying free for the Keeper, or found (in the book).
 */
export type KeepsakeState = 'buried' | 'wrapped' | 'free' | 'found';

export class Keepsake {
  state: KeepsakeState = 'free';
  /** Wicks that have struck its silk; seconds the tune has been heard near it (hidden). */
  hits = 0;
  heard = 0;
  /** Where it is: where it lies, or for a sealed one freed, on its way out of its shrine's doorway (`emerge` 0..1). */
  x: number;
  z: number;
  emerge = 1;
  /** A sealed one's place on its shrine's step, before the doorway (its own place otherwise). */
  private readonly outX: number;
  private readonly outZ: number;
  constructor(readonly spot: KeepsakeSpot) {
    this.x = spot.x; this.z = spot.z;
    const shrine = spot.kind === 'sealed' ? PUZZLES.find(puzzle => puzzle.keepsake === spot.id) : undefined;
    const out = SHRINE_RADIUS + EMERGE.step;
    this.outX = shrine ? shrine.x + Math.sin(shrine.yaw) * out : spot.x;
    this.outZ = shrine ? shrine.z + Math.cos(shrine.yaw) * out : spot.z;
  }
  get id(): number { return this.spot.id; }
  /** Put it back where it lies (a new hour). */
  home(): void { this.x = this.spot.x; this.z = this.spot.z; this.emerge = 1; }
  /** Freed from its shrine: it sets out through the doorway. */
  leaveShrine(): void { if (this.outX !== this.spot.x || this.outZ !== this.spot.z) this.emerge = 0; }
  /** On its way out of the doorway: eased out onto the step. */
  drift(dt: number): void {
    if (this.emerge >= 1) return;
    this.emerge = Math.min(1, this.emerge + dt / EMERGE.seconds);
    const e = this.emerge * this.emerge * (3 - 2 * this.emerge);
    this.x = this.spot.x + (this.outX - this.spot.x) * e; this.z = this.spot.z + (this.outZ - this.spot.z) * e;
  }
}

/**
 * The village's lost keepsakes this night (`KEEPSAKES`): one lying free is picked up as the Keeper walks to it; one in
 * silk burns free after `KEEPSAKE.silk` thrown Wicks strike it; one in a nest is freed when the brood's nest burns
 * (`release`). Found ones stay found (the book: `reset` takes them). No three.js in here.
 */
export class Keepsakes implements Strike {
  readonly list = KEEPSAKES.map(spot => new Keepsake(spot));
  /** Found this night, in order. */
  readonly tonight: number[] = [];

  constructor(private readonly keeper: Keeper, private readonly feedback: Feedback) {}

  reset(found: ReadonlySet<number>): void {
    this.tonight.length = 0;
    for (const keepsake of this.list) {
      keepsake.hits = 0; keepsake.heard = 0;
      keepsake.home();
      const kind = keepsake.spot.kind;
      keepsake.state = found.has(keepsake.id) ? 'found' : kind === 'open' ? 'free' : kind === 'hidden' ? 'buried' : 'wrapped';
    }
  }

  /**
   * The Keeper walks up to one lying free: found. The tune played near one hidden under the leaves brings it up. (Not
   * in a boss's arena: no treasure hunting mid-fight.)
   */
  step(dt: number, fighting = false): void {
    const keeper = this.keeper, reach = KEEPSAKE.pick;
    for (const keepsake of this.list) keepsake.drift(dt);
    if (keeper.aboard || fighting) return;
    if (keeper.ringing) this.listen(dt);
    for (const keepsake of this.list) {
      if (keepsake.state !== 'free' || keepsake.emerge < 1 || (keepsake.x - keeper.x) ** 2 + (keepsake.z - keeper.z) ** 2 > reach * reach) continue;
      keepsake.state = 'found';
      this.tonight.push(keepsake.id);
      this.feedback.keepsake('found', keepsake.id, keepsake.x, keepsake.z);
    }
  }

  /** The tune is playing: a hidden one near the Keeper (or near their ring) that hears it long enough rises up, free. */
  private listen(dt: number): void {
    const keeper = this.keeper, reach = KEEPSAKE.reveal, ring = keeper.ringRadius + reach;
    for (const keepsake of this.list) {
      if (keepsake.state !== 'buried') continue;
      const near = (keepsake.x - keeper.x) ** 2 + (keepsake.z - keeper.z) ** 2 < reach * reach || (keepsake.x - keeper.ringX) ** 2 + (keepsake.z - keeper.ringZ) ** 2 < ring * ring;
      keepsake.heard = near ? keepsake.heard + dt : 0;
      if (keepsake.heard < KEEPSAKE.hum) continue;
      keepsake.state = 'free';
      this.feedback.keepsake('revealed', keepsake.id, keepsake.x, keepsake.z);
    }
  }

  /** A thrown Wick lands on a silk-wrapped one: it burns at the silk, and enough of them burn it free. */
  hit(x: number, z: number): boolean {
    for (const keepsake of this.list) {
      if (keepsake.state !== 'wrapped' || keepsake.spot.kind !== 'silk') continue;
      if ((keepsake.x - x) ** 2 + (keepsake.z - z) ** 2 > KEEPSAKE.radius * KEEPSAKE.radius) continue;
      keepsake.hits++;
      this.feedback.keepsake('silk', keepsake.id, keepsake.x, keepsake.z);
      if (keepsake.hits >= KEEPSAKE.silk) this.release(keepsake.id);
      return true;
    }
    return false;
  }

  /** Free a wrapped one (its silk burned, or the nest round it). */
  release(id: number): void {
    const keepsake = this.list[id];
    if (!keepsake || keepsake.state !== 'wrapped') return;
    keepsake.state = 'free';
    if (keepsake.spot.kind === 'sealed') keepsake.leaveShrine();
    this.feedback.keepsake('freed', keepsake.id, keepsake.x, keepsake.z);
  }
}
