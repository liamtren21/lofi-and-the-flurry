import * as ENGINE from '@gnsx/genesys.js';
import { MotionScreen } from './motion-screen.js';
import { baseOptions } from './ui-parts.js';

interface TouchControlsOptions extends ENGINE.BaseUIComponentOptions {
  onCall?: (held: boolean) => void;
  onRoll?: () => void;
}

/** The floating stick under the left thumb, a big music box button to hold for calling the crew, and a roll button beside it. */
export class TouchControls extends MotionScreen<TouchControlsOptions> {
  private stick: HTMLElement | null = null;
  private knob: HTMLElement | null = null;
  private callButton: HTMLButtonElement | null = null;
  private rollButton: HTMLButtonElement | null = null;
  private callPointer: number | null = null;
  private shownActive = false;
  /** Where the stick and its knob were last written, in tenths of a pixel: a thumb held still writes nothing. */
  private shownStick = { originX: NaN, originY: NaN, knobX: NaN, knobY: NaN };

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/touch.html', stylesPath: '@project/assets/ui/candle/touch.css' };
  }

  protected override getDefaultOptions(): Required<TouchControlsOptions> {
    return { ...baseOptions(), onCall: () => undefined, onRoll: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    this.stick = this.layout?.querySelector('[data-stick]') ?? null;
    this.knob = this.layout?.querySelector('[data-stick-knob]') ?? null;
    this.callButton = (this.layout?.querySelector('[data-call]') as HTMLButtonElement | null) ?? null;
    this.rollButton = (this.layout?.querySelector('[data-roll]') as HTMLButtonElement | null) ?? null;
  }

  protected override async onInitialize(): Promise<void> {
    const roll = this.rollButton;
    if (roll) {
      roll.addEventListener('pointerdown', this.rollDown);
      roll.addEventListener('pointerup', this.rollUp);
      roll.addEventListener('pointercancel', this.rollUp);
      roll.addEventListener('contextmenu', event => event.preventDefault());
    }
    const button = this.callButton;
    if (!button) return;
    button.addEventListener('pointerdown', this.down);
    button.addEventListener('pointerup', this.up);
    button.addEventListener('pointercancel', this.up);
    button.addEventListener('lostpointercapture', this.up);
    button.addEventListener('contextmenu', event => event.preventDefault());
  }

  private down = (event: PointerEvent): void => {
    if (this.callPointer !== null || this.callButton?.hidden) return;
    this.callPointer = event.pointerId;
    this.callButton?.setPointerCapture?.(event.pointerId);
    if (this.callButton) this.callButton.dataset.held = 'true';
    this.options.onCall(true);
    event.preventDefault();
  };

  private rollDown = (event: PointerEvent): void => {
    if (this.rollButton?.hidden) return;
    if (this.rollButton) this.rollButton.dataset.held = 'true';
    this.options.onRoll();
    event.preventDefault();
  };

  private rollUp = (): void => { if (this.rollButton) this.rollButton.dataset.held = 'false'; };

  /** The roll button shows only while the Keeper can roll (on foot, in play). */
  setRollAvailable(available: boolean): void {
    const button = this.rollButton;
    if (button && button.hidden === available) button.hidden = !available;
  }

  setWind(amount:number){
    const v=Math.round(amount*360)+'deg';
    if(this.callButton&&this.callButton.style.getPropertyValue('--wind')!==v)this.callButton.style.setProperty('--wind',v);
  }
  setCallAvailable(available: boolean): void {
    const button = this.callButton;
    if (!button || button.hidden === !available) return;
    button.hidden = !available;
    if (!available && this.callPointer !== null) {
      const pointer = this.callPointer;
      this.callPointer = null; button.dataset.held = 'false';
      if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
      this.options.onCall(false);
    }
  }

  private up = (event: PointerEvent): void => {
    if (event.pointerId !== this.callPointer) return;
    this.callPointer = null;
    if (this.callButton) this.callButton.dataset.held = 'false';
    this.options.onCall(false);
  };

  /** Draw the stick where the thumb is. */
  setStick(active: boolean, originX: number, originY: number, x: number, y: number): void {
    if (!this.stick || !this.knob) return;
    if (active !== this.shownActive) { this.shownActive = active; this.stick.dataset.active = String(active); }
    if (!active) return;
    // The stick's origin changes once per touch and moves layout, so it is written only then; the knob follows the thumb.
    const shown = this.shownStick, ox = Math.round(originX * 10), oy = Math.round(originY * 10);
    if (ox !== shown.originX || oy !== shown.originY) {
      shown.originX = ox; shown.originY = oy;
      this.stick.style.left = `${ox / 10}px`; this.stick.style.top = `${oy / 10}px`;
    }
    const kx = Math.round((x - originX) * 10), ky = Math.round((y - originY) * 10);
    if (kx !== shown.knobX || ky !== shown.knobY) {
      shown.knobX = kx; shown.knobY = ky;
      this.knob.style.transform = `translate(${kx / 10}px, ${ky / 10}px)`;
    }
  }

  protected override onDestroy(): void {
    this.rollButton?.removeEventListener('pointerdown', this.rollDown);
    this.rollButton?.removeEventListener('pointerup', this.rollUp);
    this.rollButton?.removeEventListener('pointercancel', this.rollUp);
    this.callButton?.removeEventListener('pointerdown', this.down);
    this.callButton?.removeEventListener('pointerup', this.up);
    this.callButton?.removeEventListener('pointercancel', this.up);
    this.callButton?.removeEventListener('lostpointercapture', this.up);
  }
}
