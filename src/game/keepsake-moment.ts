import { HOMES } from '../world/props.js';
import type { NightWorld } from './night-world.js';
import type { Hud } from '../ui/hud.js';
import type { CrewInput } from '../input/crew-input.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { Sfx } from '../audio/sfx.js';
import type { Bgm } from '../audio/bgm.js';
import type { NightGuide } from '../story/night-guide.js';
import type { Stage } from '../cinematic/stage.js';
import type { Effects } from '../fx/effects.js';
import { loadKeepsakes, saveKeepsakes } from './keepsake-book.js';
import { KEEPSAKES, KEEPSAKE_AREAS } from '../items/keepsake-plan.js';
import { KEEPSAKE_ART } from '../ui/keepsake-art.js';
import { pose } from '../cinematic/shot.js';
import { ItemGetShot } from '../camera/item-get-shot.js';
import { KEEPSAKE_REWARDS, loadCharm } from './keepsake-rewards.js';
import { hypot2 } from '../util/math.js';

/** What a keepsake found needs from the Director that runs the night. */
export interface KeepsakeMomentHost {
  readonly world: NightWorld;
  readonly view: FollowCamera;
  readonly stage: Stage;
  readonly hud: Hud;
  readonly input: CrewInput;
  readonly sfx: Sfx | null;
  readonly bgm?: Bgm | null;
  readonly effects: Effects | null;
  readonly guide: NightGuide;
  /** A cutscene plays: no keepsake is held up over one. */
  readonly cutscene: boolean;
  /** A part of the woods' keepsakes all found, its charm not worn yet: wear it (`CandleCrewGame.equipCharm`). */
  onCharm(area: number): void;
}

/**
 * The village's lost keepsakes as the night meets them (out of the Director, Oct 14 2026 cleanup): Granny's sticker book
 * (`book`, found for good), a keepsake found held up high (the night stands still while it lasts: `holding`), and the
 * village's celebration once every one is home.
 */
export class KeepsakeMoment {
  /** The keepsakes in Granny's sticker book (they stay found for good). */
  readonly book = loadKeepsakes();
  /** Seconds into a keepsake held up (-1: none), and the lens's shot for it. */
  private time = -1;
  private shot: ItemGetShot | null = null;
  private readonly pose = pose([0, 0, 0], [0, 0, -1]);
  /** Seconds into the village's celebration of every keepsake home (-1: none under way). */
  private festivity = -1;

  constructor(private readonly host: KeepsakeMomentHost) {}

  /** A keepsake is held up: the night stands still (`Director.simulating`, `playable`). */
  get holding(): boolean { return this.time >= 0; }

  /** A keepsake found: into the book for good, held up high, its sticker across the view, and a word from Granny the first time (or a part, or all, complete). */
  found(id: number): void {
    const spot = KEEPSAKES[id], book = this.book, host = this.host;
    if (!spot) return;
    if(!host.world.valley)this.holdUp();
    book.add(id); saveKeepsakes(book);
    const area = KEEPSAKES.filter(other => other.area === spot.area), got = area.filter(other => book.has(other.id)).length;
    const complete = got === area.length, worn = complete && loadCharm(book) === null;
    if (worn) host.onCharm(spot.area);
    host.hud.announce(spot.name, complete ? `${KEEPSAKE_REWARDS[spot.area].name} star pins unlocked${worn ? ' & worn' : ''}` : `Memory · ${got} of ${area.length} · ${KEEPSAKE_AREAS[spot.area]}`, 'keepsake', KEEPSAKE_ART[id]);
    if(!host.world.valley)host.guide.keepsakeFound(book.size, got === area.length, book.size === KEEPSAKES.length);
    // Every last one home: the village answers, as Granny's line promises, once the keepsake has been held up.
    if (!host.world.valley && book.size === KEEPSAKES.length) this.festivity = 0;
  }

  /** Frame by frame: the keepsake held up; true while it holds the night still. */
  update(dt: number): boolean {
    const shot = this.shot;
    if (this.time < 0 || !shot) return false;
    this.time += dt;
    if (this.time < shot.duration) { this.host.view.direct(shot.pose(this.time, this.pose)); return true; }
    // (The swing back ends where the play camera was, so it carries on from there without a cut.)
    this.end(0.25);
    return false;
  }

  /** Out of it all at once (the night calmed: a fall, a new hour), the lens handed back over `handBack` seconds. */
  clear(handBack = 0): void { this.end(handBack); this.festivity = -1; }

  /**
   * Every keepsake home (Oct 12 2026: Granny's "the village will dance, and the chapel bell ring!" had nothing behind it):
   * the chapel bell rings a peal, the homes answer one after another out from the little Keeper with a chime and sparks
   * over their roofs, and the crew cheers. Waits for the keepsake's held-up moment to end; the night goes on meanwhile.
   */
  celebrate(dt: number): void {
    if (this.festivity < 0 || this.holding) return;
    const { world, sfx, effects, stage } = this.host, keeper = world.keeper, was = this.festivity;
    const t = this.festivity += dt, passed = (at: number): boolean => was < at && t >= at;
    // The peal: three strokes, each a little brighter.
    // (The chapel is the last of the homes.)
    const chapel = HOMES[HOMES.length - 1];
    [[0, 1.2], [0.75, 1.35], [1.5, 1.5]].forEach(([at, rate], stroke) => { if (passed(at)) sfx?.playAt('toll', chapel.x, chapel.z, { volume: 0.75 - stroke * 0.1, rate }); });
    if (passed(0.2)) {
      sfx?.play('triad', { volume: 0.5 });
      for (const wick of world.crew.followers) stage.perform(wick, 'cheer', Math.random() * 0.6);
    }
    // The homes, nearest first: a bright chime and a burst of sparks over the roof.
    HOMES.forEach((home, index) => {
      const at = 0.6 + hypot2(home.x - keeper.x, home.z - keeper.z) / 22 + index * 0.02;
      if (!passed(at)) return;
      sfx?.playAt('chime', home.x, home.z, { volume: 0.6, rate: 1 + (index % 3) * 0.26 });
      const y = world.map.ground(home.x, home.z) + 6;
      effects?.flare(home.x, y, home.z, true); effects?.hatch(home.x, y + 0.8, home.z);
    });
    if (t > 6) this.festivity = -1;
  }

  /**
   * The keepsake held up high, as a hero holds a treasure just found: the night stands still, the lens swings round in
   * front of the Keeper, low, looking up at it (`ItemGetShot`), the crew round them cheers, the music dips under the
   * fanfare; then the lens swings back to where it was and it all goes on.
   */
  private holdUp(): void {
    const { world, view, stage, bgm, input } = this.host, keeper = world.keeper;
    if (this.holding || this.host.cutscene) return;
    this.time = 0;
    world.stopRinging(); input.release();
    this.shot = new ItemGetShot(world.map, view.camera, keeper.x, keeper.z, keeper.heading);
    for (const wick of world.crew.wicks) {
      if (!wick.lit || (wick.x - keeper.x) ** 2 + (wick.z - keeper.z) ** 2 > 81) continue;
      stage.perform(wick, 'cheer', 0.45 + wick.seed * 0.35);
    }
    bgm?.setFanfare(true);
  }

  private end(handBack: number): void {
    if (this.time < 0) return;
    this.time = -1; this.shot = null;
    this.host.view.undirect(handBack);
    this.host.bgm?.setFanfare(false);
  }
}
