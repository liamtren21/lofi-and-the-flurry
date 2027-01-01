import { reducedMotion } from '../util/motion.js';

/** A stage's parts coming in: each this long after the one before it, each taking this long (ms). */
const STAGGER = 55;
const IN_MS = 400;
/** The stage shown going out (ms). */
const OUT_MS = 170;
const SETTLE = 'cubic-bezier(.16, 1, .3, 1)';

/**
 * A screen shown one part at a time (Oct 15 2026, Ricardo: the pause and the game over "show a lot of data and stats
 * and how-to's. The core message is lost… start with the core message and then fade/blur into the other panel"): its
 * template's sections marked `data-stage="<name>"`, one shown at once. The others are `hidden` and `inert`, so neither
 * the pointer nor `MenuNavigator` finds their buttons. Going to another fades the shown one's parts (`data-stage-part`)
 * out through a soft blur, then brings the next one's up out of one, a part after another. The stage shown is the
 * screen root's `data-view`, for its CSS.
 *
 * A part waiting to come in is `visibility: hidden` (the first keyframe, filled backwards), so a press cannot land on a
 * button not yet seen. Every animation is cancelled once it ends: no filter is left behind (see `MotionScreen`).
 */
export class ScreenStages {
  private shown = '';
  private motion: Animation[] = [];
  private revision = 0;

  constructor(private readonly root: () => HTMLElement | null) {}

  /** The stage shown, or on its way in. */
  get current(): string { return this.shown; }

  /**
   * Show `name`: at once (`none`: the screen's own entrance covers it), its parts coming in one after another
   * (`stagger`), or on their own timings (`slow`: `data-stage-slow="<delay> <duration>"`, ms; a part without one comes
   * in the usual way).
   */
  set(name: string, entrance: 'none' | 'stagger' | 'slow' = 'none'): void {
    this.cancel();
    this.reveal(name);
    if (entrance !== 'none') this.enter(name, entrance === 'slow');
  }

  /** From the stage shown to `name`: its parts out through a blur, then the next one's in. */
  go(name: string): void {
    if (name === this.shown) return;
    const from = this.stage(this.shown);
    this.cancel();
    if (reducedMotion || !from) { this.reveal(name); return; }
    // (It takes no more presses as it goes.)
    from.inert = true;
    this.shown = name;
    const revision = this.revision;
    this.motion = this.parts(from).map(part => part.animate(
      [{ opacity: 1, translate: '0 0', filter: 'none' }, { opacity: 0, translate: '0 -6px', filter: 'blur(8px)' }],
      { duration: OUT_MS, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'both' }));
    void Promise.allSettled(this.motion.map(animation => animation.finished)).then(() => {
      if (this.revision !== revision) return;
      this.cancel();
      this.reveal(name);
      this.enter(name, false);
    });
  }

  /** Stop what is moving (each part is left as it is laid out). */
  cancel(): void {
    this.revision++;
    for (const animation of this.motion) animation.cancel();
    this.motion.length = 0;
  }

  private enter(name: string, slow: boolean): void {
    const stage = this.stage(name);
    if (reducedMotion || !stage) return;
    const revision = this.revision;
    this.motion = this.parts(stage).map((part, index) => {
      const [delay, duration] = slow && part.dataset.stageSlow ? part.dataset.stageSlow.split(' ').map(Number) : [index * STAGGER, IN_MS];
      return part.animate([
        { opacity: 0, translate: '0 10px', filter: 'blur(10px)', visibility: 'hidden' },
        { opacity: 1, translate: '0 0', filter: 'none', visibility: 'visible' },
      ], { duration, delay, easing: SETTLE, fill: 'both' });
    });
    void Promise.allSettled(this.motion.map(animation => animation.finished)).then(() => { if (this.revision === revision) this.cancel(); });
  }

  private reveal(name: string): void {
    const root = this.root();
    if (!root) return;
    for (const stage of root.querySelectorAll<HTMLElement>('[data-stage]')) {
      const off = stage.dataset.stage !== name;
      stage.hidden = off; stage.inert = off;
    }
    root.dataset.view = name;
    this.shown = name;
  }

  private stage(name: string): HTMLElement | null {
    return name ? this.root()?.querySelector<HTMLElement>(`[data-stage="${name}"]`) ?? null : null;
  }

  private parts(stage: HTMLElement): HTMLElement[] { return [...stage.querySelectorAll<HTMLElement>('[data-stage-part]')]; }
}
