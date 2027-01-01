import { MIMIC } from '../config.js';
import type { NightWorld } from './night-world.js';
import type { Narrator } from '../story/narrator.js';
import type { Sfx } from '../audio/sfx.js';
import type { CombatAudio } from '../audio/combat-audio.js';
import type { Ambience } from '../audio/ambience.js';
import type { Effects } from '../fx/effects.js';
import type { MimicLure } from '../fx/mimic-lure.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import { saveProgress, type Progress } from './progress.js';

export interface MimicHost {
  readonly world: NightWorld;
  readonly narrator: Narrator;
  readonly view: FollowCamera;
  readonly sfx: Sfx | null;
  readonly combat: CombatAudio | null;
  readonly ambience: Ambience | null;
  readonly effects: Effects | null;
  readonly lure: MimicLure | null;
  /** The candles shudder (the Director's gutter), at least this much. */
  shudder(amount: number): void;
  /** The hour's music off (false) and back (true). */
  music(on: boolean): void;
}

type Step = 'off' | 'wait' | 'static' | 'hush' | 'call' | 'gone' | 'after';

/**
 * The voice that only sounds like Granny (see `MIMIC`): the thief, who already finished her rhyme in the opening, trying
 * her voice on the little Keeper while she is lost. Once a run; it plays in the night itself (no cutscene, no letterbox):
 * her voice breaking up in the box, a cold wisp-light where none should be, the call, the light snuffed and two ember eyes,
 * then Granny, close and frightened. Presentation and words only: nothing in the simulation changes.
 */
export class MimicScare {
  private step: Step = 'off';
  private time = 0;
  private settled = 0;
  private look = 0;
  private glow = 0;
  private eyes = 0;
  private readonly spot = { x: 0, y: 0, z: 0 };
  private progress: Progress | null = null;

  constructor(private readonly host: MimicHost) {}

  /** Playing out (the Director keeps Granny's hints back meanwhile). */
  get active(): boolean { return this.step !== 'off' && this.step !== 'wait'; }

  /** A new hour: the voice may call in this one (once a run, in its hours, while Granny is still lost). */
  begin(night: number, progress: Progress): void {
    this.stop();
    this.progress = progress;
    this.step = !progress.mimicked && !progress.found && (MIMIC.hours as readonly number[]).includes(night) ? 'wait' : 'off';
    this.settled = 0; this.look = 0;
  }

  /** `free`: the night runs on its own (no cutscene, goal flight, keepsake held up, fight or arena). */
  update(dt: number, free: boolean): void {
    if (this.step === 'off') return;
    if (this.step === 'wait') { this.watch(dt, free); return; }
    // A story moment taking the night over: the call breaks off (heard to its end, it counts as made).
    if (!free) { this.stop(); return; }
    this.time += dt;
    const { narrator } = this.host;
    const spoken = (least: number, most: number): boolean => (this.time > least && !narrator.speaking) || this.time > most;
    switch (this.step) {
      case 'static':
        if (spoken(1, 11)) this.enter('hush');
        break;
      case 'hush':
        this.glow = Math.min(1, this.time / MIMIC.fadeIn);
        if (this.time >= MIMIC.hush) { narrator.say('story.mimic.1', { priority: 'story', cut: true }); this.enter('call'); }
        break;
      case 'call':
        // It beckons: the light breathes brighter and dimmer as the voice calls.
        this.glow = 0.82 + Math.sin(this.time * 2.4) * 0.18;
        if (spoken(1.5, 14)) this.snuff();
        break;
      case 'gone':
        this.glow = Math.max(0, this.glow - dt / 0.12);
        this.eyes = this.time < 0.25 ? 0 : this.time < 0.25 + MIMIC.eyes ? Math.min(1, (this.time - 0.25) / 0.15) : Math.max(0, this.eyes - dt / 0.08);
        if (this.time > 0.25 + MIMIC.eyes + MIMIC.after) { narrator.say('story.mimic.after', { priority: 'story' }); this.enter('after'); }
        break;
      case 'after':
        this.eyes = 0;
        if (spoken(1, 12)) this.finish();
        break;
    }
    this.draw();
  }

  /** Out of the hour (the bell, the title, a story moment): every trace of it gone, the music and the night's sounds back. */
  stop(): void {
    const wasPlaying = this.active;
    if (wasPlaying && this.step !== 'after' && this.step !== 'gone') this.step = 'wait';
    else if (wasPlaying) this.step = 'off';
    this.glow = 0; this.eyes = 0; this.settled = 0;
    this.host.world.lure.intensity = 0;
    this.host.lure?.hide();
    if (wasPlaying) { this.host.music(true); this.host.ambience?.setLevel(1); }
  }

  /** Waiting for its moment: out in the dark, Granny quiet, a dark spot ahead to call from, all for a moment. */
  private watch(dt: number, free: boolean): void {
    this.look -= dt;
    if (this.look > 0) return;
    this.look = 0.5;
    if (free && this.due() && this.findSpot()) this.settled += 0.5; else this.settled = 0;
    if (this.settled >= MIMIC.settle) this.start();
  }

  private due(): boolean {
    const { world, narrator } = this.host, keeper = world.keeper, hearth = world.map.hearth, clock = world.clock;
    if (clock.progress < MIMIC.from || clock.progress > MIMIC.until || !clock.running) return false;
    if (narrator.speaking || narrator.quietFor < MIMIC.quiet) return false;
    if (keeper.down > 0 || keeper.aboard || Math.hypot(keeper.x - hearth.x, keeper.z - hearth.z) < MIMIC.far) return false;
    // (Not with the Gloam close or a spiderling coming at the Keeper: one fright at a time.)
    if (world.brood.attacking) return false;
    const gloam = world.gloam;
    return gloam.state === 'dormant' || gloam.beaten || Math.hypot(gloam.x - keeper.x, gloam.z - keeper.z) > 20;
  }

  /**
   * A dark spot ahead in the view, on open ground, that the Keeper can see: glimpsed between the trunks is fine (and
   * eerier), so a stretch or two of the way may pass one, but not the last one before it; it hangs over the thorns.
   */
  private findSpot(): boolean {
    const { world, view } = this.host, keeper = world.keeper, map = world.map, hearth = map.hearth;
    const ahead = Math.atan2(view.forwardX, view.forwardZ);
    for (const turn of [0, 0.32, -0.32, 0.62, -0.62]) {
      for (const distance of MIMIC.distance) {
        const x = keeper.x + Math.sin(ahead + turn) * distance, z = keeper.z + Math.cos(ahead + turn) * distance;
        if (!map.inside(x, z, 2) || !map.isClear(x, z, 0.5) || map.waterAt(x, z, 1)) continue;
        if (Math.hypot(x - hearth.x, z - hearth.z) < MIMIC.far || world.light.lightAt(x, z) > MIMIC.dark) continue;
        if (!this.glimpsed(keeper.x, keeper.z, x, z)) continue;
        this.spot.x = x; this.spot.z = z; this.spot.y = map.ground(x, z) + MIMIC.light.height;
        return true;
      }
    }
    return false;
  }

  /** The way from the Keeper to the spot in stretches: the last open, at most `MIMIC.blocked` of the others past a trunk. */
  private glimpsed(ax: number, az: number, bx: number, bz: number): boolean {
    const map = this.host.world.map, stretches = MIMIC.stretches;
    let blocked = 0;
    for (let i = 0; i < stretches; i++) {
      const u0 = i / stretches, u1 = (i + 1) / stretches;
      if (map.lineClear(ax + (bx - ax) * u0, az + (bz - az) * u0, ax + (bx - ax) * u1, az + (bz - az) * u1, 0, false)) continue;
      if (i === stretches - 1 || ++blocked > MIMIC.blocked) return false;
    }
    return true;
  }

  private start(): void {
    const { narrator, ambience } = this.host;
    if (!narrator.say('hint.box.static', { priority: 'story' })) { this.settled = 0; return; }
    this.enter('static');
    // The brood's scouts let go of whatever they hold and scurry off toward where the light will be.
    this.host.world.brood.recall(this.spot.x, this.spot.z);
    this.host.shudder(1);
    this.host.music(false);
    ambience?.setLevel(0.25);
  }

  /** The call is over: the light goes out like a pinched wick, and two embers look back out of the dark. */
  private snuff(): void {
    const { effects, sfx, combat } = this.host, { x, y, z } = this.spot;
    effects?.snuff(x, y, z);
    sfx?.playAt('snuff', x, z, { volume: 0.9 });
    sfx?.play('stinger', { volume: 0.4, rate: 0.75 });
    combat?.play('snuffer-cackle', x, z);
    this.host.shudder(1.4);
    // Heard to the end: it has called, and will not again this run.
    if (this.progress) { this.progress.mimicked = true; saveProgress(this.progress); }
    this.enter('gone');
  }

  private finish(): void {
    this.step = 'off';
    this.host.music(true);
    this.host.ambience?.setLevel(1);
    // A beat of quiet before the night's own chatter comes back.
    this.host.narrator.hush(12);
  }

  private enter(step: Step): void { this.step = step; this.time = 0; }

  private draw(): void {
    const { world, view, lure } = this.host, spot = this.spot, time = performance.now() / 1000;
    const bob = Math.sin(time * 1.7) * 0.1, y = spot.y + bob;
    const splat = world.lure;
    splat.x = spot.x; splat.y = y; splat.z = spot.z;
    splat.radius = MIMIC.light.radius; splat.intensity = MIMIC.light.intensity * this.glow;
    // The camera's right on the ground: the eyes side by side as seen.
    lure?.draw(spot.x, y, spot.z, this.glow, this.eyes, -view.forwardZ, view.forwardX, time);
  }
}
