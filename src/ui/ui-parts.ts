import * as ENGINE from '@gnsx/genesys.js';

/** Every Kottar screen's base options: placed by its own CSS, shown, no extra classes or styles (fresh each call). */
export function baseOptions(): Required<ENGINE.BaseUIComponentOptions> {
  return { position: 'none', visible: true, customClasses: [], customStyles: {} };
}

/** A finder for the elements of a screen's template (null before it has a layout, or when the selector misses). */
export function finder(root: () => { querySelector(selector: string): Element | null } | null | undefined): <T extends Element = HTMLElement>(selector: string) => T | null {
  return <T extends Element = HTMLElement>(selector: string): T | null => (root()?.querySelector(selector) as T | null) ?? null;
}

/**
 * Write `text` into an element only when it differs: a DOM write forces a layout, and the engine reads the container's
 * size every frame.
 */
export function setText(target: HTMLElement | null | undefined, text: string): void { if (target && target.textContent !== text) target.textContent = text; }

/** Set a data attribute only when it differs (see `setText`). */
export function setData(target: HTMLElement | null | undefined, key: string, value: string): void { if (target && target.dataset[key] !== value) target.dataset[key] = value; }

/** Rewind and replay active CSS animations on `target` and its subtree without forcing a synchronous layout reflow. */
export function restartAnimations(target: Element): void {
  for (const anim of target.getAnimations?.({ subtree: true }) ?? []) {
    anim.currentTime = 0;
    anim.play();
  }
}

/** Play an entrance keyed on a data attribute again without reading `offsetWidth` or forcing layout. */
export function replay(target: HTMLElement, key: string): void {
  if (target.dataset[key] === 'true') restartAnimations(target);
  else target.dataset[key] = 'true';
}

/** `amount` held to 0..1 and rounded to `steps` (so a style is written once a step, not every frame). */
export const quantise01 = (amount: number, steps: number): number => Math.round(Math.max(0, Math.min(1, amount)) * steps) / steps;

/**
 * One of a screen's quieter actions as a medallion (`.cc-tiles` in `theme.css`): its icon in a gold ring, its short name
 * in spaced capitals under it, the whole tile one button.
 */
export function tileOptions(label: string, icon: string, onClick: () => void): ENGINE.BaseUIComponentOptions & Record<string, unknown> {
  return { ...ENGINE.Button.presets.secondary, label, icon, onClick };
}

/** A medallion's name for a screen reader, in words rather than spelled-out capitals. */
export function nameTile(host: Element, name: string): void {
  host.querySelector('button')?.setAttribute('aria-label', name.charAt(0) + name.slice(1).toLowerCase());
}

/** How long a costly action's question stands before it settles back (ms). */
const CONFIRM_MS = 3200;

/**
 * A costly action (NEW GAME erases the run, QUIT TO TITLE costs the hour): the first press only asks (`ask`: the button
 * says to press again), a second while the question stands does it (`act`), and after `CONFIRM_MS` it settles back
 * (`settle`) by itself.
 */
export class ConfirmTap {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly steps: { ask(): void; act(): void; settle(): void }) {}

  press(): void {
    if (this.timer) { this.settle(); this.steps.act(); return; }
    this.steps.ask();
    this.timer = setTimeout(() => this.settle(), CONFIRM_MS);
  }

  /** Back to not asked. */
  settle(): void { this.stop(); this.steps.settle(); }

  /** Forget the question without touching the button (it is going away). */
  stop(): void { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
}
