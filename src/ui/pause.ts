import * as ENGINE from '@gnsx/genesys.js';
import { MotionScreen } from './motion-screen.js';
import type { ControlKind } from './hud.js';
import type { PadFamily } from './pad-names.js';
import { controlRows, schemeOf, type Scheme } from './controls.js';
import { ConfirmTap, baseOptions, nameTile, tileOptions } from './ui-parts.js';
import { ScreenStages } from './screen-stages.js';
import { CONTROLS_ICON, KEEPSAKE_ICON, SETTINGS_ICON } from './icons.js';
import { coarsePointer } from '../input/coarse-pointer.js';

interface PauseOptions extends ENGINE.BaseUIComponentOptions { onTurn?:()=>void;
  onResume?: () => void;
  onQuit?: () => void;
  /** Open Granny's sticker book. */
  onBook?: () => void;
  /** Granny's narration: 'full' (hints, lore and jokes in the night) or 'story' only. */
  narration?: 'full' | 'story';
  onNarration?: (mode: 'full' | 'story') => void;
  /** Sound on or off (the HUD's speaker, here too). */
  muted?: boolean;
  onSound?: (muted: boolean) => void;
}


const NARRATION: readonly ['full' | 'story', string][] = [['full', 'Story + hints'], ['story', 'Story only']];
/** The pages behind the core's medallions. */
import {bindMixer} from '../audio/valley-mix.js';
const PAGES: readonly ['controls' | 'settings', string, string][] = [['controls', 'CONTROLS', CONTROLS_ICON], ['settings', 'SETTINGS', SETTINGS_ICON]];

/**
 * The pause: it opens on its core (PAUSED, RESUME and QUIT); the controls for the way the player is playing, the
 * settings (Granny's narration, story and hints or the story only; the sound) and the keepsake book are a medallion
 * away (`pause.css`).
 */
export class PauseMenu extends MotionScreen<PauseOptions> {
  private narration: 'full' | 'story' = 'full';
  private scheme: Scheme | null = null;
  private family: PadFamily = 'xbox';
  private readonly choices = new Map<'full' | 'story', HTMLElement>();
  private readonly sounds = new Map<boolean, HTMLElement>();
  private muted = false;
  private quit: ENGINE.Button | null = null;
  private readonly stages = new ScreenStages(() => (this.layout?.querySelector('[data-pause]') as HTMLElement | null) ?? null);
  /**
   * Leaving keeps what the hour lit and burned but not its crew's growth, so the first press only asks; a second press
   * while the question stands quits (as NEW GAME on the title).
   */
  private readonly quitting = new ConfirmTap({
    ask: () => { this.quit?.setLabel('PRESS AGAIN TO QUIT'); this.quitHost()?.setAttribute('data-confirm', 'true'); },
    act: () => this.options.onQuit(),
    settle: () => { this.quit?.setLabel('QUIT'); this.quitHost()?.removeAttribute('data-confirm'); },
  });

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/pause.html', stylesPath: '@project/assets/ui/candle/pause.css' };
  }

  protected override getDefaultOptions(): Required<PauseOptions> {
    return { ...baseOptions(), onTurn:()=>undefined, onResume: () => undefined, onQuit: () => undefined, onBook: () => undefined,
      narration: 'full', onNarration: () => undefined, muted: false, onSound: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  private refreshMix?:()=>void;
  protected override async onInitialize(): Promise<void> {
    const panel=this.layout?.querySelector('[data-pause] [data-mix]');
    if(panel instanceof HTMLElement)this.refreshMix=bindMixer(panel);
    this.setControls(coarsePointer() ? 'touch' : 'mouse');
    const resume = this.layout?.querySelector('[data-pause-resume]'), quit = this.layout?.querySelector('[data-pause-quit]');
    if (resume) await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.primaryLarge, label: 'RESUME', onClick: () => this.options.onResume() }, resume);
    if (quit) this.quit = await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondary, label: 'QUIT', onClick: () => this.quitting.press() }, quit);
    for (const [page, label, icon] of PAGES) {
      const host = this.layout?.querySelector(`[data-pause-open="${page}"]`);
      if (!host) continue;
      await this.mountChild(ENGINE.Button, tileOptions(label, icon, () => {this.refreshMix?.();this.options.onTurn();this.stages.go(page);}), host as HTMLElement);
      nameTile(host, label);
    }
    const book = this.layout?.querySelector('[data-pause-book]');
    if (book) { await this.mountChild(ENGINE.Button, tileOptions('MEMORIES', KEEPSAKE_ICON, () => this.options.onBook()), book as HTMLElement); nameTile(book, 'MEMORIES'); }
    for (const back of (this.layout?.querySelectorAll('[data-pause-back]') ?? []) as Iterable<HTMLElement>) {
      await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondary, label: 'BACK', onClick: () => this.back() }, back);
    }
    this.stages.set('core');
    this.narration = this.options.narration;
    const narration = this.layout?.querySelector('[data-pause-narration]');
    if (narration) {
      for (const [mode, label] of NARRATION) {
        const slot = document.createElement('div');
        if (this.choices.size) slot.dataset.sep = '';
        narration.appendChild(slot);
        this.choices.set(mode, slot);
        await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label, onClick: () => this.choose(mode) }, slot);
      }
      this.markChoice();
    }
    this.muted = this.options.muted;
    const sound = this.layout?.querySelector('[data-pause-sound]');
    if (sound) {
      for (const [muted, label] of [[false, 'On'], [true, 'Off']] as const) {
        const slot = document.createElement('div');
        if (this.sounds.size) slot.dataset.sep = '';
        sound.appendChild(slot);
        this.sounds.set(muted, slot);
        await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label, onClick: () => { if (muted !== this.muted) { this.setMuted(muted); this.options.onSound(muted); } } }, slot);
      }
      this.setMuted(this.muted);
    }
  }

  /** The sound as it is now (switched here, on the HUD or on the title). */
  setMuted(muted: boolean): void {
    this.muted = muted;
    for (const [value, slot] of this.sounds) {
      slot.dataset.selected = String(value === muted);
      slot.querySelector('button')?.setAttribute('aria-pressed', String(value === muted));
    }
  }

  /** Opened, it comes up on its core (from the night, or back from the keepsake book). */
  public override show(): void {
    if (!this.getIsVisible()) this.stages.set('core');
    super.show();
  }

  /** From a page back to the core (Escape, a pad's B, BACK); false on the core itself, where back resumes. */
  back(): boolean {
    if (this.stages.current === 'core' || !this.getIsVisible()) return false;
    this.options.onTurn();this.stages.go('core');
    return true;
  }

  private quitHost(): HTMLElement | null { return (this.layout?.querySelector('[data-pause-quit]') as HTMLElement | null) ?? null; }

  protected override onHide(): void { this.quitting.settle(); }

  /** List the controls for the way the player is playing now (written only when that changes). */
  setControls(kind: ControlKind, family: PadFamily = 'xbox'): void {
    const scheme = schemeOf(kind);
    if (scheme === this.scheme && family === this.family) return;
    const list = this.layout?.querySelector('[data-pause-controls]');
    if (!list) return;
    this.scheme = scheme; this.family = family;
    list.replaceChildren(...controlRows(scheme, family));
  }

  private choose(mode: 'full' | 'story'): void {
    if (mode === this.narration) return;
    this.narration = mode;
    this.markChoice();
    this.options.onNarration(mode);
  }

  private markChoice(): void {
    for (const [mode, slot] of this.choices) {
      slot.dataset.selected = String(mode === this.narration);
      slot.querySelector('button')?.setAttribute('aria-pressed', String(mode === this.narration));
    }
  }

  protected override onDestroy(): void { this.quitting.stop(); this.stages.cancel(); this.choices.clear(); this.sounds.clear(); this.quit = null; }
}
