import * as ENGINE from '@gnsx/genesys.js';
import { baseOptions, ConfirmTap, finder, replay, setText } from './ui-parts.js';
import type { ControlKind } from './hud.js';
import { PAD_NAMES, type PadFamily } from './pad-names.js';

interface StoryOptions extends ENGINE.BaseUIComponentOptions {
  onSkip?: () => void;
}

/** The prologue's frame: the chapter name, a lesson card (what to do, and how), a marker on the goal, and a skip. */
export class StoryScreen extends ENGINE.BaseUIComponent<StoryOptions> {
  private root: HTMLElement | null = null;
  private goal: HTMLElement | null = null;
  private step: HTMLElement | null = null;
  private objective: HTMLElement | null = null;
  private hint: HTMLElement | null = null;
  private target: HTMLElement | null = null;
  private skip: ENGINE.Button | null = null;
  /** Its label as it stands: "Skip tutorial", with the key that asks for it on keys and a pad. */
  private skipLabel = 'Skip tutorial';
  private skipKey = '';
  /**
   * Keys and a pad skip by a press (F, a pad's View; Oct 15 2026 review: a pad could not reach the button at all),
   * which only asks: a second press while the question stands skips (as QUIT and NEW GAME confirm).
   */
  private readonly skipping = new ConfirmTap({
    ask: () => { this.skip?.setLabel('Press again to skip'); this.skipHost()?.setAttribute('data-confirm', 'true'); },
    act: () => this.options.onSkip(),
    settle: () => { this.skip?.setLabel(this.skipLabel); this.skipHost()?.removeAttribute('data-confirm'); },
  });
  /** What the target marker shows (its place in tenths of a percent); the template starts it hidden. */
  private shown = { hidden: true, left: NaN, top: NaN, offscreen: false };

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/story.html', stylesPath: '@project/assets/ui/candle/story.css' };
  }
  protected override getDefaultOptions(): Required<StoryOptions> {
    // (Built shown and hidden by the game right after: Genesys hides a component built hidden before it counts as
    // initialised, which only warns.)
    return { ...baseOptions(), onSkip: () => undefined };
  }
  protected override getInitialData(): Record<string, unknown> { return {}; }
  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.root = q('[data-story]'); this.goal = q('[data-story-goal]'); this.step = q('[data-story-step]');
    this.objective = q('[data-story-objective]'); this.hint = q('[data-story-hint]'); this.target = q('[data-story-target]');
  }
  protected override async onInitialize(): Promise<void> {
    const skip = this.layout?.querySelector('[data-story-skip]');
    if (skip) this.skip = await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label: this.skipLabel, onClick: () => this.options.onSkip() }, skip as HTMLElement);
  }

  /** The skip's key for the way the player plays (none on touch or with the mouse: the button is pressed). */
  setControls(kind: ControlKind, family: PadFamily): void {
    const key = kind === 'pad' ? PAD_NAMES[family].view : kind === 'keys' ? 'F' : '';
    // (Asked every frame: the words are built only when the key changes.)
    if (key === this.skipKey) return;
    this.skipKey = key;
    const label = key ? `Skip tutorial · ${key}` : 'Skip tutorial';
    this.skipLabel = label;
    this.skipping.settle();
  }

  /** F or a pad's View during a lesson: ask, then skip on the second press (not while a cutscene has the screen). */
  requestSkip(): void {
    if (!this.getIsVisible() || this.root?.dataset.cinematic === 'true') return;
    this.skipping.press();
  }

  private skipHost(): HTMLElement | null { return (this.layout?.querySelector('[data-story-skip]') as HTMLElement | null) ?? null; }

  /** A new lesson: step n of total, the objective and the control hint. */
  lesson(step: number, total: number, objective: string, hint: string): void {
    if (!this.goal || !this.objective || !this.step) return;
    this.step.textContent = `Lesson ${step} of ${total}`;
    this.objective.textContent = objective;
    this.setHint(hint);
    this.goal.dataset.visible = 'true';
    replay(this.goal, 'fresh');
    this.show();
  }

  /** No lesson on screen (between lessons and during cutscenes). */
  clearLesson(): void { if (this.goal) this.goal.dataset.visible = 'false'; this.pointTo(50, 50, '', false); }

  /** Cutscenes keep the world clear: no chapter name, skip button or marker. */
  setCinematic(cinematic: boolean): void { if (this.root) this.root.dataset.cinematic = String(cinematic); }

  setHint(text: string): void { setText(this.hint, text); }
  /** The marker's place in percent of the view. The prologue calls this every frame, so only what changed is written. */
  pointTo(x: number, y: number, label: string, offscreen: boolean): void {
    const target = this.target;
    if (!target) return;
    const shown = this.shown, hidden = !label, left = Math.round(x * 10), top = Math.round(y * 10);
    if (hidden !== shown.hidden) { shown.hidden = hidden; target.hidden = hidden; }
    if (left !== shown.left) { shown.left = left; target.style.left = `${left / 10}%`; }
    if (top !== shown.top) { shown.top = top; target.style.top = `${top / 10}%`; }
    if (offscreen !== shown.offscreen) { shown.offscreen = offscreen; target.dataset.offscreen = String(offscreen); }
    setText(target, label);
  }

  protected override onDestroy(): void { this.skipping.stop(); this.skip = null; }
}
