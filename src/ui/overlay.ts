import * as ENGINE from '@gnsx/genesys.js';
import { baseOptions, finder, quantise01, replay } from './ui-parts.js';

type Tone = 'warm' | 'danger';

/** Big hour cards ("7 O'CLOCK"), a one-line warning (the Gloam's charge), and a darkness vignette that deepens with danger. */
export class Overlay extends ENGINE.BaseUIComponent<ENGINE.BaseUIComponentOptions> {
  private card: HTMLElement | null = null;
  private kicker: HTMLElement | null = null;
  private title: HTMLElement | null = null;
  private sub: HTMLElement | null = null;
  private toastElement: HTMLElement | null = null;
  private vignette: HTMLElement | null = null;
  private cardTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private shownDarkness = -1;

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/overlay.html', stylesPath: '@project/assets/ui/candle/overlay.css' };
  }

  protected override getDefaultOptions(): Required<ENGINE.BaseUIComponentOptions> {
    return baseOptions();
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.card = q('[data-card]'); this.kicker = q('[data-card-kicker]'); this.title = q('[data-card-title]'); this.sub = q('[data-card-sub]');
    this.toastElement = q('[data-toast]'); this.vignette = q('[data-vignette]');
  }

  /** A centred title card that fades out after `seconds` (0 keeps it until `hideCard`). */
  showCard(kicker: string, title: string, sub: string, seconds = 3.2, tone: Tone = 'warm'): void {
    if (!this.card || !this.kicker || !this.title || !this.sub) return;
    if (this.cardTimer) clearTimeout(this.cardTimer);
    this.cardTimer = null;
    this.kicker.textContent = kicker; this.title.textContent = title; this.sub.textContent = sub;
    this.card.dataset.tone = tone;
    this.card.dataset.compact = String(!sub);
    this.card.dataset.long = String(title.length > 16);
    replay(this.card, 'visible');
    if (seconds > 0) this.cardTimer = setTimeout(() => this.hideCard(), seconds * 1000);
  }

  hideCard(): void {
    if (this.cardTimer) clearTimeout(this.cardTimer);
    this.cardTimer = null;
    if (this.card) this.card.dataset.visible = 'false';
  }

  /** A title card is up (the HUD's work labels keep out of its way). */
  get cardShown(): boolean { return this.card?.dataset.visible === 'true'; }

  /** A warning over the view for a few seconds (the only one is the Gloam's charge, which Granny has no line for). */
  warn(text: string, seconds = 3.4): void {
    const element = this.toastElement;
    if (!element) return;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    element.textContent = text; element.dataset.visible = 'true';
    this.toastTimer = setTimeout(() => { element.dataset.visible = 'false'; }, seconds * 1000);
  }

  /** The warning gone at once (the night left: the fall, a cutscene, the title). */
  hideToast(): void {
    if (this.toastTimer) { clearTimeout(this.toastTimer); this.toastTimer = null; }
    if (this.toastElement) this.toastElement.dataset.visible = 'false';
  }

  /** 0 clear … 1 the edges of the screen are black. */
  setDarkness(amount: number): void {
    const rounded = quantise01(amount, 20);
    if (rounded === this.shownDarkness || !this.vignette) return;
    this.shownDarkness = rounded;
    this.vignette.style.opacity = String(rounded);
  }

  protected override onDestroy(): void {
    if (this.cardTimer) clearTimeout(this.cardTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }
}
