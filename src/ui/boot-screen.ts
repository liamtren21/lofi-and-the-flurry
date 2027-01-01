import { completedModels } from '../render/imported-model.js';
import {retryGraphics,lightMode,safeGraphics} from '../render/device-tier.js';
import * as ENGINE from '@gnsx/genesys.js';
import { BOOT_STYLES } from './boot-styles.js';

/** Real milestones of booting, in order; each fills the hairline a step further. */
type BootStage = 'boot' | 'woods' | 'crew' | 'gloam' | 'warm' | 'ready';

const STAGES: readonly BootStage[] = ['boot', 'woods', 'crew', 'gloam', 'warm', 'ready'];
const STATUS: Record<BootStage, string> = {
  boot: 'Finding the valley…',
  woods: 'Settling the snow…',
  crew: 'Waking the Minis…',
  gloam: 'Hanging the lanterns…',
  warm: 'Checking the kalimba…',
  ready: 'Listen for the tapping.',
};
/** Long enough that a fast (cached) load never flashes the cover. */
const MINIMUM_VISIBLE_MS = 900;
/** The full line is seen for a moment before the cover lifts. */
const FULL_LINE_MS = 320;
/** The cover's fade (boot-styles.ts: 0.7 s) and a frame to spare. */
const LIFT_MS = 760;
const SLOW_STAGE_MS = 12_000;
const STALLED_MS = 90_000;
const FONTS: readonly [string, string][] = [
  ['@project/assets/ui/fonts/Baloo2/Baloo2-ExtraBold.ttf', '700'],
  ['@project/assets/ui/fonts/Baloo2/Baloo2-Bold.ttf', '600'],
];
let fontPromise: Promise<void> | null = null;

const screens = new WeakMap<HTMLElement, BootScreen>();

/** The cover over a game container (or one of its ancestors), while it is still up. */
export function bootScreenFor(container: HTMLElement | null | undefined): BootScreen | undefined {
  for (let element = container ?? null; element; element = element.parentElement) {
    const screen = screens.get(element);
    if (screen) return screen;
  }
  return undefined;
}

/**
 * The loading cover: painted by the game loop before the World, the UI kit or any stylesheet exists, so
 * nothing half-built ever shows. The game reports real milestones; the cover lifts only once the title is
 * ready and has been drawn, and never sooner than a moment after it appeared.
 */
export class BootScreen {
  private readonly overlay: ENGINE.UIElement;
  private readonly status: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly shownAt = performance.now();
  private readonly watchdog: ReturnType<typeof setInterval>;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private state: 'loading' | 'revealing' | 'failed' | 'gone' = 'loading';
  private stageTime = 0;
  private idleTime = 0;
  private observedModels = 0;
  private lastWatch = performance.now();

  constructor(private readonly container: HTMLElement) {
    screens.get(container)?.destroy();
    this.overlay = new ENGINE.UIElement({
      className: 'cc-boot',
      // Trusted, developer-authored markup; the status text is set with textContent.
      innerHTML: `<style>${BOOT_STYLES}</style>
        <div class="cc-boot-view" aria-hidden="true"></div>
        <div class="cc-boot-snow" aria-hidden="true">${Array.from({length:3},(_,layer)=>{
          const count=[58,36,15][layer];
          const flakes=Array.from({length:count},(_,i)=>{
            const duration=(17-4*layer)*(.8+Math.random()*.45);
            const size=(1.7+layer*1.55)*(.74+Math.random()*.6);
            return `<i style="left:${(i+Math.random())*100/count}%;width:${size}px;--drift:${Math.random()*9-3}vw;animation-duration:${duration}s;animation-delay:-${Math.random()*duration}s"></i>`;
          });
          return `<span>${flakes.join('')}</span>`;
        }).join('')}</div>
        <strong class="cc-boot-brand" aria-label="Lofi &amp; The Flurry">Lofi</strong>
        <div class="cc-boot-line" aria-hidden="true"><div class="cc-boot-fill"><i class="cc-boot-star"></i></div></div>
        <div class="cc-boot-tail">
          <p class="cc-boot-status" role="status" aria-live="polite" aria-atomic="true"></p>
          <p class="cc-boot-hint"></p>
          <button class="cc-boot-reload" type="button">RELOAD</button>
        </div>`,
    });
    this.status = this.overlay.querySelector('.cc-boot-status')!;
    this.hint = this.overlay.querySelector('.cc-boot-hint')!;
    this.overlay.querySelector('.cc-boot-reload')?.addEventListener('click', retryGraphics);
    this.overlay.setAttribute('aria-busy', 'true');
    this.overlay.appendTo(container);
    screens.set(container, this);
    this.setStage('boot');
    this.watchdog = setInterval(() => this.watch(), 1000);
    void this.preloadArt('--wordmark', 'flurry.png');
    void this.preloadArt('--village', 'dawn.webp');

    void loadFont();
  }

  private async preloadArt(property: string, file: string): Promise<void> {
    try {
      const url = (await ENGINE.resolveAssetPathsInText('@project/assets/ui/valley/' + file)).trim();
      const image = new Image();
      image.src = url;
      await image.decode();
      if (this.state === 'gone') return;
      this.overlay.element.style.setProperty(property, 'url("' + image.src + '")');
      if (property === '--wordmark') this.overlay.querySelector('.cc-boot-brand')?.setAttribute('data-art', '');
    } catch { /* A missing illustration must never block startup. */ }
  }


  setStage(stage: BootStage): void {
    if (this.state !== 'loading') return;
    this.overlay.element.style.setProperty('--p', ((STAGES.indexOf(stage) + 1) / STAGES.length).toFixed(3));
    this.status.textContent = STATUS[stage];
    this.hint.textContent = '';
    this.stageTime = 0;this.idleTime=0;
  }

  /**
   * Everything underneath is ready: lift the cover after two drawn frames (and the minimum time). A cover that gave up
   * waiting lifts too: a slow phone can finish booting after the stall message went up.
   */
  reveal(menu: HTMLElement | null, onLift?: () => void): void {
    if (this.state === 'revealing' || this.state === 'gone') return;
    this.state = 'loading';
    this.overlay.setAttribute('data-state', 'loading');
    this.overlay.setAttribute('data-complete', 'true');
    this.setStage('ready');
    this.state = 'revealing';
    const elapsed = performance.now() - this.shownAt;
    const wait = Math.max(FULL_LINE_MS, MINIMUM_VISIBLE_MS - elapsed);
    this.later(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.state !== 'revealing') return;
      this.flyToTitle(menu, onLift);
    })), wait);
  }

  /** Match the live menu rectangle, including changes in orientation and save slots. */
  private flyToTitle(menu: HTMLElement | null, onLift?: () => void): void {
    const target = menu?.querySelector<HTMLElement>('.cc-logo');
    const source = this.overlay.element.querySelector<HTMLElement>('.cc-boot-brand');
    const finish = () => {
      if (this.state !== 'revealing') return;
      this.overlay.setAttribute('data-state', 'revealing');
      this.overlay.setAttribute('aria-busy', 'false');
      onLift?.();
      if (target && menu?.hasAttribute('data-handoff')) {
        const phase = source?.querySelector('.cc-boot-glow')?.getAnimations()[0]?.currentTime;
        const glow = target.querySelector('.k-star')?.getAnimations()[0];
        if (glow && typeof phase === 'number') glow.currentTime = phase;
      }
      this.later(() => this.destroy(), LIFT_MS);
    };
    if (!menu || !target || !source?.hasAttribute('data-art') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    menu.setAttribute('data-handoff','');
    this.overlay.setAttribute('data-flight','');
    this.overlay.setAttribute('data-state', 'flying');
    const start = performance.now();
    const frame = (now: number) => {
      if (this.state !== 'revealing') return;
      const box = this.overlay.element.getBoundingClientRect();
      const end = target.getBoundingClientRect();
      if (!end.width || !box.width) { finish(); return; }
      const t = Math.max(0, Math.min(1, (now-start)/860));
      const ease = t*t*(3-2*t);
      const x = end.left + end.width/2 - box.left - box.width/2;
      const y = end.top + end.height/2 - box.top - box.height*0.5;
      const fromY = box.height * (matchMedia('(orientation:portrait)').matches ? -.05 : -.06);
      const arc = Math.min(44, box.height*.058) * Math.sin(Math.PI*ease);
      const scale = 1 + (end.width/source.offsetWidth-1)*ease;
      source.style.transform = `translate(-50%,-50%) translate(${x*ease}px,${fromY*(1-ease)+y*ease-arc}px) scale(${scale})`;
      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    frame(start);
  }

  fail(message: string): void {
    if (this.state === 'gone') return;
    this.state = 'failed';
    this.overlay.setAttribute('data-state', 'failed');
    this.status.textContent = message;
    this.hint.textContent = safeGraphics ? 'Close other 3D tabs and reload.' : lightMode ? 'Reload in safe mode.' : 'Reload with lighter graphics to try again.';
  }

  destroy(): void {
    if (this.state === 'gone') return;
    this.state = 'gone';
    clearInterval(this.watchdog);
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.overlay.remove();
    if (screens.get(this.container) === this) screens.delete(this.container);
  }

  private later(callback: () => void, ms: number): void {
    const timer = setTimeout(() => { this.timers.delete(timer); callback(); }, ms);
    this.timers.add(timer);
  }

  /** Time only counts while the page is visible: a backgrounded tab is not a stalled load. */
  private watch(): void {
    const now = performance.now(), step = Math.min(1500, now - this.lastWatch);
    this.lastWatch = now;
    if (this.state !== 'loading' || document.hidden) return;
    this.stageTime += step; this.idleTime += step;
    if(this.observedModels!==completedModels){
      this.observedModels=completedModels;
      this.idleTime=0;
    }
    if (this.idleTime > STALLED_MS) this.fail('The village is taking too long to load.');
    else if (this.stageTime > SLOW_STAGE_MS) this.hint.textContent = 'Almost ready… the snow is settling.';
  }
}

/** Baloo 2 for the cover's lettering and UI theme cache as early as possible; until it lands, a rounded system font stands in. */
function loadFont(): Promise<void> {
  if (fontPromise) return fontPromise;
  fontPromise = (async () => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
    await Promise.all(FONTS.map(async ([asset, weight]) => {
      try {
        const url = /^\S+/.exec((await ENGINE.resolveAssetPathsInText(asset)).trim())?.[0];
        if (!url) return;
        const face = new FontFace('KottarBaloo', `url("${url}")`, { weight });
        document.fonts.add(await face.load());
      } catch { /* The fallback font is fine. */ }
    }));
  })();
  return fontPromise;
}


