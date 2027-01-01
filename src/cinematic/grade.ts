import { finish } from '../render/finish.js';
import type { NightRender } from '../render/night-material.js';
import { damp } from '../util/math.js';

/** The image's mood: the finish's grade and the night's light, as one set of numbers that can be blended. */
interface Look {
  exposure: number;
  saturation: number;
  /** Warm lights over cool shadows: 1 is the play look, more is a golden memory. */
  split: number;
  vignette: number;
  glow: number;
  /** Candle light on every surface (1 as in play). */
  candles: number;
  fog: number;
  /** 0 night … 1 dawn: also turns the night into a warm memory when used a little. */
  dawn: number;
}

/** Every number in a look (blended each frame of a cutscene without asking `Object.keys` for them). */
const LOOK_KEYS: readonly (keyof Look)[] = ['exposure', 'saturation', 'split', 'vignette', 'glow', 'candles', 'fog', 'dawn'];

/** The look of play: what the finish and the night start with. */
const PLAY: Readonly<Look> = { exposure: 1.19, saturation: 1.23, split: 1, vignette: 0.45, glow: 0.7, candles: 1, fog: 0.045, dawn: 0 };

export const LOOKS = {
  play: PLAY,
  /** The Hearth in its glory: warm, golden, a little soft, like a story remembered. */
  memory: { exposure: 1.34, saturation: 1.18, split: 1.85, vignette: 0.62, glow: 1.05, candles: 1.2, fog: 0.032, dawn: 0.12 },
  /** The Gloam in the trees: drained, cold, the lights shrinking. */
  dread: { exposure: 1.08, saturation: 0.88, split: 0.55, vignette: 0.72, glow: 0.65, candles: 0.82, fog: 0.05, dawn: 0 },
  /** The dark after the lights went out. */
  cold: { exposure: 1.1, saturation: 1.05, split: 0.7, vignette: 0.6, glow: 0.6, candles: 1, fog: 0.05, dawn: 0 },
  /**
   * The thief's flight over the village: night-blue and moonlit, bright enough that it and the homes going dark under
   * it read at a glance, the fog thinned so the lanes carry (in `cold` the flight was black, the thief a speck).
   */
  moonlit: { exposure: 1.42, saturation: 1.08, split: 0.72, vignette: 0.5, glow: 0.72, candles: 1, fog: 0.028, dawn: 0 },
  /** Tonight, the return: moonlit and quiet, warming toward the story's hope. */
  tonight: { exposure: 1.45, saturation: 1.3, split: 1.05, vignette: 0.52, glow: 0.78, candles: 1, fog: 0.04, dawn: 0 },
  /** The Hearth blazing back to life: hot and bright. */
  blaze: { exposure: 1.38, saturation: 1.42, split: 1.35, vignette: 0.42, glow: 1.15, candles: 1.15, fog: 0.04, dawn: 0 },
  /** A lane wakes: a touch warmer and clearer than play, the candles fuller. */
  /** Every flame out (`Director.beginFall`): the colour drains and the dark closes in… */
  fading: { exposure: 0.72, saturation: 0.42, split: 0.5, vignette: 1.05, glow: 0.4, candles: 0.6, fog: 0.065, dawn: 0 },
  /** …until the woods are all black: the game over screen comes up out of it. */
  gone: { exposure: 0.03, saturation: 0.2, split: 0.5, vignette: 1.6, glow: 0.15, candles: 0.3, fog: 0.09, dawn: 0 },
  /** Sunrise over the village, the Heart Lantern home. */
  sunrise: { exposure: 1.32, saturation: 1.22, split: 1.25, vignette: 0.4, glow: 0.95, candles: 1.1, fog: 0.028, dawn: 1 },
} as const satisfies Record<string, Look>;

/**
 * Eases the grade between looks on the cutscene's clock and hands the image back to play exactly as it was. The
 * Director owns the night's grade in play; a cutscene owns it while it runs.
 */
export class Grade {
  private readonly now: Look = { ...PLAY };
  private target: Look = { ...PLAY };
  private rate = 2;
  active = false;
  /** The look play returns to after a cutscene: the play look, or the moonlit prologue before the Hearth is lit. */
  base: Readonly<Look> = PLAY;
  /** A look the next `release` lands on instead of the base (the finale leaves the dawn it ended on); used once. */
  landing: Readonly<Look> | null = null;

  constructor(private readonly night: NightRender) {}

  /** Blend toward `look` over about `seconds`. */
  to(look: Readonly<Look>, seconds = 1.5): void {
    this.target = { ...look }; this.rate = 3 / Math.max(0.05, seconds); this.active = true;
  }

  /** Jump straight to a look (a hard cut). */
  cut(look: Readonly<Look>): void { this.target = { ...look }; Object.assign(this.now, look); this.active = true; this.apply(); }

  update(dt: number): void {
    if (!this.active) return;
    const now = this.now, target = this.target;
    for (const key of LOOK_KEYS) now[key] = damp(now[key], target[key], this.rate, dt);
    this.apply();
  }

  private apply(): void {
    const now = this.now, night = this.night;
    finish.exposure.value = now.exposure; finish.saturation.value = now.saturation; finish.split.value = now.split;
    finish.vignette.value = now.vignette; finish.glow.value = now.glow;
    night.candleScale.value = now.candles; night.fogDensity.value = now.fog;
    night.setDawn(now.dawn);
  }

  /** Back to the base look at once (or the one set to land on); play owns the grade again. */
  release(): void {
    const look = this.landing ?? this.base;
    this.landing = null;
    Object.assign(this.now, look); this.target = { ...look };
    this.apply();
    this.active = false;
  }
}
