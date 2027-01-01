import * as ENGINE from '@gnsx/genesys.js';
import type { ControlKind } from './hud.js';
import { PAD_NAMES, type PadFamily } from './pad-names.js';
import { baseOptions, finder, quantise01, setData } from './ui-parts.js';
import { BURN_END, BURN_FLAME, LogoBurn } from './logo-burn.js';

/** Centre of the star inside the O. */
const LOGO_STAR: readonly [number, number] = [0.2917, 0.442];

/** The title's stages: off, burning in (`LogoBurn`), coming up through a blur (no WebGL2), or the plain image. */
type LogoStage = 'off' | 'burn' | 'reveal' | 'full';

/** Seconds a skip must be held. */
const HOLD = 1.1;
/** How long the skip ring stays up after any key, tap or button (seconds). */
const SKIP_SHOWN = 2.6;
const RING = 94.25;
const SKIP_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);

/**
 * The cutscene frame: letterbox bars, a fade to black, the opening's title and a hold-to-skip ring that wakes when the
 * player presses anything. Bars and fade are set every frame from the cutscene's own clock (so they pause with it);
 * the skip hold is read here from the keyboard, the pointer and the pad while a cutscene runs.
 */
export class CinemaScreen extends ENGINE.BaseUIComponent<ENGINE.BaseUIComponentOptions> {
  private root: HTMLElement | null = null;
  private fade: HTMLElement | null = null;
  private logo: HTMLElement | null = null;
  private skip: HTMLElement | null = null;
  private skipKey: HTMLElement | null = null;
  private ring: SVGCircleElement | null = null;
  private shown = { bars: -1, fade: -1, ring: -1, skip: false, key: '' };
  private burner: LogoBurn | null = null;
  /** The logo for the burn's texture: pending (undefined), loaded, or not to be had (null: it comes up through a blur). */
  private burnSource: ImageBitmap | null | undefined = undefined;
  private burnFailed = false;
  private clicked=false;
  private armed = false;
  private keys = new Set<string>();
  private pointers = new Set<number>();
  private held = 0;
  private awake = 0;
  private credits: HTMLElement | null = null;


  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/cinema.html', stylesPath: '@project/assets/ui/candle/cinema.css' };
  }
  protected override getDefaultOptions(): Required<ENGINE.BaseUIComponentOptions> {
    return baseOptions();
  }
  protected override getInitialData(): Record<string, unknown> { return {}; }
  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.root = q('[data-cinema]'); this.fade = q('[data-cinema-fade]'); this.logo = q('[data-cinema-logo]');
    this.skip = q('[data-cinema-skip]'); this.skipKey = q('[data-cinema-key]');
    if(this.skip)this.skip.onclick=e=>{e.stopPropagation();if(this.armed)this.clicked=true;};
    this.ring = q<SVGCircleElement>('[data-cinema-ring]');
    this.credits = q('[data-cinema-credits]');
    // (Its burn's texture is fetched when the opening begins, `prepareLogo`: the image the template shows cannot be
    // uploaded to WebGL, see `LogoBurn`.)
    this.burnUrl = q<HTMLImageElement>('[data-cinema-logo-art]')?.src ?? '';
  }
  private burnUrl = '';

  /**
   * The opening is starting: fetch the logo for its burn (a minute or more before the title burns in). Not at boot: a
   * player who has seen the story never needs it, and it is a 1536 x 1024 bitmap (Oct 14 2026 review: 6 MB decoded for
   * everyone, then a WebGL context and texture kept all game). Let go again once the logo has burned in (`setLogoBurn`).
   */
  prepareLogo(): void {
    if (this.burnSource !== undefined || !this.burnUrl) return;
    this.burnSource = null;
    void LogoBurn.load(this.burnUrl).then(source => { if (this.burnSource === null && !this.burner) this.burnSource = source; else source?.close(); });
  }

  /** The burn is over (or the game is going): its GPU objects, drawing buffer and bitmap go (context stays reusable until destroy). */
  private releaseBurn(loseContext = false): void {
    this.burner?.dispose(loseContext); this.burner = null; this.burnFailed = false;
    this.burnSource?.close(); this.burnSource = undefined;
  }

  /** Clear the frame as a cutscene ends or is left: the skip hint, the black, the title, the credits. */
  reset(): void {
    this.arm(false); this.setFade(0); this.setLogo('off'); this.releaseBurn();
    this.setGreeting(false);
  }

  setGreeting(shown:boolean):void {
    if(!this.credits)return;
    this.credits.dataset.shown=String(shown);
    this.credits.setAttribute('aria-hidden',String(!shown));
  }

  /** 0 no bars … 1 full letterbox. */
  setBars(amount: number): void {
    const value = quantise01(amount, 1000);
    if (value === this.shown.bars || !this.root) return;
    this.shown.bars = value;
    this.root.style.setProperty('--bars', String(value));
  }

  /** 0 clear … 1 black. */
  setFade(amount: number): void {
    const value = quantise01(amount, 1000);
    if (value === this.shown.fade || !this.fade) return;
    this.shown.fade = value;
    this.fade.style.opacity = String(value);
  }

  /** The opening's title (`.cc-cinema-logo`): off (every part of it fading out together) or the whole logo, lit. */
  setLogo(stage: 'off' | 'full'): void { this.showLogo(stage, stage === 'full'); }

  /**
   * The logo burning in (`LogoBurn`), `burn` 0..`BURN_END` on the scene's clock: drawn on its canvas until the heat has
   * gone, then the image itself. Without WebGL2 (or its texture) it comes up through a soft blur instead, its flame
   * catching on the same beat.
   */
  setLogoBurn(burn: number, time: number): void {
    if (burn >= BURN_END) { this.setLogo('full'); this.releaseBurn(); return; }
    const logo = this.logo;
    if (!logo) return;
    if (!this.burner && !this.burnFailed && this.burnSource) {
      const canvas = logo.querySelector('[data-cinema-logo-burn]') as HTMLCanvasElement | null;
      this.burner = canvas ? LogoBurn.create(canvas, this.burnSource, LOGO_STAR) : null;
      this.burnFailed = !this.burner;
    }
    const lit = burn >= BURN_FLAME;
    if (!this.burner) { this.showLogo('reveal', lit); return; }
    const entering = logo.dataset.stage !== 'burn';
    this.showLogo('burn', lit);
    if (entering) {
      const mark = logo.querySelector('.cc-cinema-logo-mark') as HTMLElement | null;
      if (mark) this.burner.resize(mark.clientWidth, mark.clientHeight);
    }
    this.burner.draw(burn, time);
  }

  private showLogo(stage: LogoStage, lit: boolean): void {
    const logo = this.logo;
    if (!logo) return;
    setData(logo, 'stage', stage);
    setData(logo, 'flame', lit ? 'lit' : '');
  }

  /** The skip's key for the way the player plays: Space, the pad's bottom face button, or none on touch (hold anywhere). */
  setControls(kind: ControlKind, family: PadFamily): void {
    const key = kind === 'touch' ? '' : kind === 'pad' ? PAD_NAMES[family].south : 'Space';
    if (key === this.shown.key || !this.skipKey) return;
    this.shown.key = key;
    this.skipKey.textContent = key; this.skipKey.hidden = !key;
  }

  /** Listen for a skip hold while a cutscene runs. */
  arm(armed: boolean): void {
    if (armed === this.armed) return;
    this.clicked=false;this.armed = armed;
    this.keys.clear(); this.pointers.clear(); this.held = 0; this.awake = 0;
    if (armed) {
      window.addEventListener('keydown', this.keyDown, true); window.addEventListener('keyup', this.keyUp, true);
      window.addEventListener('pointerdown', this.pointerDown, true); window.addEventListener('pointerup', this.pointerUp, true);
      window.addEventListener('pointercancel', this.pointerUp, true); window.addEventListener('blur', this.blur);
    } else this.unlisten();
    this.drawSkip(0, armed);
  }

  /** Advance the hold; true once the skip has been held long enough. */
  update(dt: number): boolean {
    if (!this.armed) return false;
    if(this.clicked){this.clicked=false;return true;}
    const pad = this.padHeld();
    const holding = this.keys.size > 0 || this.pointers.size > 0 || pad;
    if (holding) this.awake = SKIP_SHOWN;
    this.awake = Math.max(0, this.awake - dt);
    this.held = holding ? this.held + dt : Math.max(0, this.held - dt * 3);
    this.drawSkip(Math.min(1, this.held / HOLD), this.armed);
    if (this.held < HOLD) return false;
    this.held = 0; this.keys.clear(); this.pointers.clear();
    return true;
  }

  /** The pad's bottom face button held skips; any other button only wakes the hint. */
  private padHeld(): boolean {
    const pads = globalThis.navigator?.getGamepads?.() ?? [];
    let held = false;
    for (const pad of pads) {
      if (!pad) continue;
      if (pad.buttons[0]?.pressed) held = true;
      else if (pad.buttons.some(button => button.pressed)) this.awake = SKIP_SHOWN;
    }
    return held;
  }

  private drawSkip(progress: number, visible: boolean): void {
    const ring = Math.round(progress * 100) / 100;
    if (ring !== this.shown.ring && this.ring) { this.shown.ring = ring; this.ring.style.strokeDashoffset = String(RING * (1 - ring)); }
    if (visible !== this.shown.skip && this.skip) { this.shown.skip = visible; this.skip.dataset.visible = String(visible); }
  }

  private keyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    this.awake = SKIP_SHOWN;
    if (SKIP_KEYS.has(event.code)) this.keys.add(event.code);
  };
  private keyUp = (event: KeyboardEvent): void => { this.keys.delete(event.code); };
  private pointerDown = (event: PointerEvent): void => {
    this.awake = SKIP_SHOWN;
    if(this.skip?.contains(event.target as Node))return;
    // Buttons (pause, sound) keep their own clicks.
    if ((event.target as Element | null)?.closest?.('.ui-button')) return;
    this.pointers.add(event.pointerId);
  };
  private pointerUp = (event: PointerEvent): void => { this.pointers.delete(event.pointerId); };
  private blur = (): void => { this.keys.clear(); this.pointers.clear(); };

  private unlisten(): void {
    window.removeEventListener('keydown', this.keyDown, true); window.removeEventListener('keyup', this.keyUp, true);
    window.removeEventListener('pointerdown', this.pointerDown, true); window.removeEventListener('pointerup', this.pointerUp, true);
    window.removeEventListener('pointercancel', this.pointerUp, true); window.removeEventListener('blur', this.blur);
  }

  protected override onDestroy(): void {
    this.unlisten(); this.releaseBurn(true); this.burnSource = null;

  }
}
