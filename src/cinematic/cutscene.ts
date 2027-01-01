import type { NightWorld } from '../game/night-world.js';
import type { Narrator } from '../story/narrator.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { CinemaScreen } from '../ui/cinema.js';
import type { Sfx } from '../audio/sfx.js';
import type { Bgm } from '../audio/bgm.js';
import type { Ambience } from '../audio/ambience.js';
import type { Effects } from '../fx/effects.js';
import type { Stage } from './stage.js';
import type { Grade } from './grade.js';
import type { Sequence } from './sequence.js';

/** Everything a scene script may direct. */
export interface SceneKit {
  world: NightWorld;
  stage: Stage;
  narrator: Narrator;
  grade: Grade;
  view: FollowCamera;
  cinema: CinemaScreen | null;
  sfx: Sfx | null;
  /** The background music (the music box itself plays when the stage has the Keeper play it: `stage.box`). */
  bgm: Bgm | null;
  ambience: Ambience | null;
  effects: Effects | null;
}

interface CutsceneOptions {
  /** Letterbox bars while it plays (the big story moments). */
  letterbox?: boolean;
  /** Hold to skip. */
  skippable?: boolean;
  /** Seconds the camera takes to ease back into play afterwards. */
  handBack?: number;
  /**
   * Keep the lens on the scene's last frame afterwards (the finale: the report lies over its dawn; handed back, the
   * follow camera stood behind a Keeper facing Granny's door, inside her cottage. Oct 13 2026 shot audit).
   */
  holdFrame?: boolean;
  /** Called once it has played out or been skipped. */
  onEnd: (skipped: boolean) => void;
}

/** A sequence the Director plays with the camera, letterbox and skip handled for it. */
export class Cutscene {
  constructor(readonly sequence: Sequence, readonly options: CutsceneOptions) {}
}

/** Speak a story line at `at`; returns the time it has finished. */
export function say(sequence: Sequence, kit: SceneKit, at: number, id: string, tone: 'warm' | 'cold' = 'warm'): number {
  // Fetch before the shot starts so the first syllable lands on its camera cue.
  void kit.narrator.preload([id]);
  sequence.cue({ at, start: () => { if (!sequence.skipping) kit.narrator.say(id, { priority: 'story', tone, cut: true }); } });
  return at + kit.narrator.length(id);
}

/** How long a shot carrying this line should hold: the line plus air around it, and never less than `least`. */
export function hold(kit: SceneKit, id: string, least: number, air = 1.6): number {
  return Math.max(least, kit.narrator.length(id) + air);
}

/** The grade breathes on the scene's own clock. */
export function graded(sequence: Sequence, kit: SceneKit): void { sequence.each(dt => kit.grade.update(dt)); }

/**
 * The heading nearest `prefer` for which `ok` holds, trying every `PI / steps` round either way (nearest first, the
 * positive turn before the negative); `prefer` itself if none does.
 */
export function nearestHeading(prefer: number, steps: number, ok: (heading: number) => boolean): number {
  for (let i = 0; i < steps * 2; i++) {
    const a = prefer + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / steps;
    if (ok(a)) return a;
  }
  return prefer;
}

/** The cinema's fade to black (1) on the scene's own clock: from `from` it eases at a steady pace toward where the scene sends it. */
export interface Fader {
  /** Ease to `target` over `seconds` (from wherever it is: the pace is a whole fade over `seconds`). */
  to(target: number, seconds: number): void;
  /** Jump to `value` at once. */
  cut(value: number): void;
}
export function fader(sequence: Sequence, kit: SceneKit, from: number, to = from, seconds = 1): Fader {
  let fade = from, target = to, rate = 1 / Math.max(0.05, seconds);
  sequence.each(dt => { fade += Math.sign(target - fade) * Math.min(Math.abs(target - fade), rate * dt); kit.cinema?.setFade(fade); });
  return {
    to(next, length) { target = next; rate = 1 / Math.max(0.05, length); },
    cut(value) { fade = target = value; kit.cinema?.setFade(value); },
  };
}
