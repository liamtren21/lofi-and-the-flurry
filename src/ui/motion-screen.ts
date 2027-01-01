import * as ENGINE from '@gnsx/genesys.js';
import { reducedMotion } from '../util/motion.js';

/** Menus and HUDs keep their existing visibility/input contract while their painted parts settle in or fade away. */
export abstract class MotionScreen<T extends ENGINE.BaseUIComponentOptions> extends ENGINE.BaseUIComponent<T> {
  private motion: Animation[] = [];
  private revision = 0;
  private presented = false;

  public override show(): void {
    if (!this.isInitialized) { super.show(); return; }
    if (this.isVisible && this.presented) return;
    const interrupted = this.motion.length > 0;
    super.show();
    this.presented = true;
    const root = this.layout?.querySelector('.cc') as HTMLElement | null;
    if (root) root.inert = false;
    this.transition(true, interrupted);
  }

  public override hide(): void {
    if (!this.isInitialized || !this.presented) { super.hide(); return; }
    if (!this.isVisible) return;
    // Gameplay and keyboard handling see the closed screen immediately, including during an interrupted entrance.
    this.isVisible = false;
    this.onHide();
    const root = this.layout?.querySelector('.cc') as HTMLElement | null;
    if (root) root.inert = true;
    this.transition(false, true);
  }

  private transition(enter: boolean, fromCurrent: boolean): void {
    const parts = [...(this.layout?.querySelectorAll('[data-motion-part]') ?? [])] as HTMLElement[];
    const start = parts.map(part => {
      const style = getComputedStyle(part);
      return { opacity: style.opacity, translate: style.translate, filter: style.filter };
    });
    this.cancelMotion();
    const revision = this.revision;
    if (reducedMotion || !parts.length) {
      if (!enter) this.layout?.getElement().hide();
      return;
    }
    // Each part fades through a soft blur (Oct 12 2026, Ricardo: "a nice blur and opacity transition for all components"),
    // except a veil (its offset "0 0"): it carries the menu's backdrop blur, which a filter on it would smear at the edges.
    // (The animations are cancelled once they finish, so no filter is left behind to become a backdrop root.)
    const blur = (part: HTMLElement): string => part.dataset.motionPart === '0 0' ? 'none' : 'blur(10px)';
    this.motion = parts.map((part, index) => part.animate([
      fromCurrent ? start[index] : { opacity: 0, translate: part.dataset.motionPart || '0 12px', filter: blur(part) },
      { opacity: enter ? 1 : 0, translate: enter ? '0 0' : part.dataset.motionPart || '0 8px', filter: enter ? 'none' : blur(part) },
    ], {
      duration: enter ? 380 : 180,
      delay: enter && !fromCurrent ? Number(part.dataset.motionDelay || 0) : 0,
      easing: enter ? 'cubic-bezier(.16, 1, .3, 1)' : 'cubic-bezier(.4, 0, 1, 1)',
      fill: 'both',
    }));
    void Promise.allSettled(this.motion.map(animation => animation.finished)).then(() => {
      if (this.revision !== revision) return;
      if (!enter) this.layout?.getElement().hide();
      this.cancelMotion();
    });
  }

  private cancelMotion(): void {
    this.revision++;
    for (const animation of this.motion) animation.cancel();
    this.motion.length = 0;
  }

  public override destroy(): void {
    this.cancelMotion();
    super.destroy();
  }
}
