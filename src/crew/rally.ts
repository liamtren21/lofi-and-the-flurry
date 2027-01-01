import { RALLY } from '../config.js';
import { FlowField } from '../nav/flow-field.js';
import type { NavGrid } from '../nav/nav-grid.js';
import { inHearthGlow, type ForestMap } from '../world/forest-map.js';
import type { Lantern, Lanterns } from '../items/lanterns.js';

/** Where the rallying Wicks head when it is not a lantern: Old Jack. */
export const HOME = -1;

/** What the crew asks of the rally for a Wick answering it (`Wick.rallying`). */
export interface RallyWay {
  /** The rally is out at a lantern (not home). */
  readonly out: boolean;
  /** Which way to walk from (x, z) toward the rally point (a unit vector into `out`); false: no way from there. */
  direction(x: number, z: number, out: { x: number; z: number }): boolean;
  /** At the rally point: in its lantern's light, or home in Old Jack's glow. */
  arrived(x: number, z: number): boolean;
  /** Out at a lantern, a Wick at (x, z) is within `RALLY.join` metres' walk of the Keeper: it runs to join them. */
  joins(x: number, z: number): boolean;
}

/**
 * Wicks fresh from Old Jack come out to meet the Keeper (Oct 14 2026 design review: the second half of every lane hour
 * was the walk home and back, near 80 m each way, to fetch each pumpkin's new Wicks). A Wick that has just pushed a
 * pumpkin into his mouth, or just hopped out of it, answers the rally (`Wick.rallying`): it walks out toward the lit
 * lantern nearest the Keeper by the crew's own ways (within the Keeper's field, `toKeeper`, and nearer them than Old Jack
 * by `RALLY.gain` metres at least), joins them as soon as it is within `RALLY.join` metres' walk of them, and else waits
 * in the lantern's light. With the Keeper home (within `RALLY.out` of Old Jack along the way), once the warning bell has
 * tolled, or with no lit lantern near the Keeper, the rally is home. There is one rally point for every Wick answering
 * it, moved to another lantern only once the Keeper has been nearest that one for `RALLY.settle` seconds.
 * Answering it they are under the lanterns' call: no foe takes one (`stray`), no gust blows one out, and every one is
 * safe at the bell once the rally is home (`NightWorld.safeAtBell`). Pure simulation.
 */
export class Rally implements RallyWay {
  /** Where they head now: a lantern's id, or `HOME`. */
  target = HOME;
  /** Where the Keeper's whereabouts say they should head, and for how long they have said so. */
  private wanted = HOME;
  private wantedFor = 0;
  /** Seconds to the next look at where the Keeper is. */
  private lookIn = 0;
  /** The way to the target lantern (built when first asked for, on the crew's grid), and which lantern it is for. */
  private field: FlowField | null = null;
  private fieldFor = HOME - 1;
  private readonly lit: Lantern[] = [];

  constructor(private readonly map: ForestMap, private readonly grid: NavGrid, private readonly carryGrid: NavGrid,
    private readonly lanterns: Lanterns, private readonly toHearth: FlowField, private readonly toKeeper: FlowField,
    private readonly farSide: (x: number, z: number) => boolean) {}

  get out(): boolean { return this.target !== HOME; }

  /** A new hour: the rally is home. */
  reset(): void { this.target = this.wanted = HOME; this.wantedFor = 0; this.lookIn = 0; this.fieldFor = HOME - 1; }

  /** The ways changed (thorns burned or rose round an arena): the way to its lantern is found again. */
  refresh(): void { this.fieldFor = HOME - 1; }

  /** Each step: `homeward` (the warning bell has tolled, or the hour is not running) sends it home at once. */
  update(dt: number, keeper: { x: number; z: number }, homeward: boolean): void {
    this.lookIn -= dt;
    if (homeward) { this.target = this.wanted = HOME; this.wantedFor = 0; this.lookIn = 0; return; }
    if (this.lookIn <= 0) { this.lookIn = RALLY.look; this.wanted = this.pick(keeper); }
    // (Home comes at once: the Keeper is there. Another lantern only once the Keeper has stayed by it.)
    if (this.wanted === this.target) { this.wantedFor = 0; return; }
    this.wantedFor += dt;
    if (this.wanted === HOME || this.wantedFor >= RALLY.settle) { this.target = this.wanted; this.wantedFor = 0; }
  }

  direction(x: number, z: number, out: { x: number; z: number }): boolean {
    if (this.target === HOME) return this.toHearth.direction(x, z, out);
    const lantern = this.lanterns.byId(this.target);
    if (!lantern) return false;
    let field = this.field;
    if (!field || this.fieldFor !== this.target) {
      field = this.field ??= new FlowField(this.grid);
      field.buildFromArea(lantern.x, lantern.z, RALLY.stop - 0.6);
      this.fieldFor = this.target;
    }
    return field.direction(x, z, out);
  }

  arrived(x: number, z: number): boolean {
    if (this.target === HOME) return inHearthGlow(this.map, x, z);
    const lantern = this.lanterns.byId(this.target);
    return !lantern || (x - lantern.x) ** 2 + (z - lantern.z) ** 2 < RALLY.stop * RALLY.stop;
  }

  joins(x: number, z: number): boolean {
    if (this.target === HOME) return false;
    const index = this.grid.index(x, z);
    return index >= 0 && this.toKeeper.within(index, RALLY.join);
  }

  /**
   * The lit lantern nearest the Keeper along the crew's ways (within the Keeper's field) that is nearer them than Old
   * Jack by `RALLY.gain` at least; home when the Keeper is within `RALLY.out` of Old Jack or none is. Over the river (no
   * way home on foot) the lit lantern nearest them on Old Jack's side: the landing's.
   */
  private pick(keeper: { x: number; z: number }): number {
    const lit = this.lit;
    lit.length = 0;
    for (const lantern of this.lanterns.list) if (lantern.lit && !lantern.beacon && !this.farSide(lantern.x, lantern.z)) lit.push(lantern);
    if (!lit.length) return HOME;
    const cell = this.carryGrid.nearestOpen(keeper.x, keeper.z, 4);
    const away = cell >= 0 ? this.toHearth.settle(cell) : Infinity;
    if (!Number.isFinite(away)) return this.farSide(keeper.x, keeper.z) ? this.nearest(keeper) : HOME;
    if (away <= RALLY.out) return HOME;
    // (Nearest as the crow flies first: no walk is shorter, so the Keeper's field is filled no further than it must be.)
    const kx = keeper.x, kz = keeper.z;
    lit.sort((a, b) => (a.x - kx) ** 2 + (a.z - kz) ** 2 - ((b.x - kx) ** 2 + (b.z - kz) ** 2) || a.id - b.id);
    let best = HOME, walk = away - RALLY.gain;
    for (const lantern of lit) {
      if ((lantern.x - kx) ** 2 + (lantern.z - kz) ** 2 >= walk * walk) break;
      const at = this.grid.nearestOpen(lantern.x, lantern.z, 2);
      if (at < 0 || !this.toKeeper.within(at, walk)) continue;
      walk = this.toKeeper.settle(at); best = lantern.id;
    }
    return best;
  }

  /** The lit lantern nearest (x, z) as the crow flies (from over the river: the landing's). */
  private nearest(at: { x: number; z: number }): number {
    let best = HOME, distance = Infinity;
    for (const lantern of this.lit) {
      const d = (lantern.x - at.x) ** 2 + (lantern.z - at.z) ** 2;
      if (d < distance) { distance = d; best = lantern.id; }
    }
    return best;
  }
}
