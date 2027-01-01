import * as ENGINE from '@gnsx/genesys.js';
import { MotionScreen } from './motion-screen.js';
import { BOARDS_ICON, DARK_ICON, GLOAM_ICON, KEEPSAKE_ICON, LANTERN_ICON, LEDGER_ICON, SHARE_ICON, THORN_ICON, WIND_ICON } from './icons.js';
import { baseOptions, finder, nameTile, replay, setText, tileOptions } from './ui-parts.js';
import { ScreenStages } from './screen-stages.js';

/** What a line of the report is about, drawn at its start. */
export type ReportIcon = 'pumpkin' | 'wick' | 'lantern' | 'thorns' | 'gloam' | 'dark' | 'wind' | 'keepsake';
interface ReportStat { label: string; value: string; tone?: 'gain' | 'loss' | 'total'; icon?: ReportIcon }
/** The game's own art for pumpkins and Wicks; thin gold drawings (trusted markup) for the rest. */
const ART: Partial<Record<ReportIcon, string>> = { pumpkin: 'cc-art-pumpkin', wick: 'cc-art-wick' };
const DRAWN: Partial<Record<ReportIcon, string>> = { lantern: LANTERN_ICON, thorns: THORN_ICON, gloam: GLOAM_ICON, dark: DARK_ICON, wind: WIND_ICON, keepsake: KEEPSAKE_ICON };
export interface ReportView {
  kicker: string;
  title: string;
  line: string;
  stats: ReportStat[];
  next: string;
  danger?: boolean;
  /** Dawn after the last hour: the run's recap, and the credits a medallion away. */
  ending?: boolean;
  /** Every flame out: the game over screen (a snuffed Wick, what the hour played again keeps; no boards). */
  gameOver?: boolean;
  /**
   * A lost hour (every flame out, or the bell before its goal) opens on its verdict alone: its word ("GAME OVER"), why in
   * a line, TRY AGAIN and QUIT; the ledger is a medallion away (DETAILS) with BACK to the verdict.
   */
  verdict?: { title: string; why: string };
  /**
   * A finished hour or the dawn opens on its headline, its line and the one number that matters, large: the crew it
   * leaves (`label`; `note`, how it changed), then where it landed on the boards and the way on; the ledger, the share
   * card, the boards (and at dawn the credits) are medallions under it.
   */
  hero?: { value: string; label: string; note?: string };
}

interface ReportOptions extends ENGINE.BaseUIComponentOptions { onTurn?:()=>void;
  onNext?: () => void;
  onTitle?: () => void;
  onShare?: () => void;
  onBoards?: () => void;
}

/**
 * The end of a night: what came home, what was lost, how big the crew is for tomorrow, and where it landed on the boards.
 * Every report opens on its core (Oct 15 2026, Ricardo: of the game over, "GAME OVER should be the core message, and the
 * stats of why and what you had when that happened is optional/secondary"; then "review other UI screens… and improve
 * upon"): a lost hour's verdict, out of the black on slower timings (`data-stage-slow` in `report.html`), or a finished
 * hour's headline and crew. Its ledger (DETAILS) and the dawn's credits fade in through a blur (`ScreenStages`), BACK
 * (Escape, a pad's B) returns to the core.
 */
export class Report extends MotionScreen<ReportOptions> {
  private root: HTMLElement | null = null;
  private kicker: HTMLElement | null = null;
  private title: HTMLElement | null = null;
  private line: HTMLElement | null = null;
  private stats: HTMLElement | null = null;
  private place: HTMLElement | null = null;
  private noticeElement: HTMLElement | null = null;
  private card: HTMLImageElement | null = null;
  private coreKicker: HTMLElement | null = null;
  private verdict: HTMLElement | null = null;
  private why: HTMLElement | null = null;
  private hero: HTMLElement | null = null;
  private heroValue: HTMLElement | null = null;
  private heroLabel: HTMLElement | null = null;
  private heroNote: HTMLElement | null = null;
  private next: ENGINE.Button | null = null;
  private retry: ENGINE.Button | null = null;
  private quit: ENGINE.Button | null = null;
  private titleButton: ENGINE.Button | null = null;
  private readonly shares: ENGINE.Button[] = [];
  private readonly stages = new ScreenStages(() => this.root);
  private cardUrl: string | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/report.html', stylesPath: '@project/assets/ui/candle/report.css' };
  }

  protected override getDefaultOptions(): Required<ReportOptions> {
    return { ...baseOptions(), onTurn:()=>undefined, onNext: () => undefined, onTitle: () => undefined,
      onShare: () => undefined, onBoards: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.root = q('[data-report]'); this.kicker = q('[data-report-kicker]'); this.title = q('[data-report-title]');
    this.line = q('[data-report-line]'); this.stats = q('[data-report-stats]'); this.place = q('[data-report-place]');
    this.noticeElement = q('[data-report-notice]'); this.card = q('[data-report-share-card]') as HTMLImageElement | null;
    this.coreKicker = q('[data-report-core-kicker]'); this.verdict = q('[data-report-verdict]'); this.why = q('[data-report-why]');
    this.hero = q('[data-report-hero]'); this.heroValue = q('[data-report-hero-value]'); this.heroLabel = q('[data-report-hero-label]');
    this.heroNote = q('[data-report-hero-note]');
  }

  protected override async onInitialize(): Promise<void> {
    const slot = (name: string): HTMLElement | null => (this.layout?.querySelector(`[data-report-${name}]`) as HTMLElement | null) ?? null;
    const button = (host: HTMLElement | null, options: ENGINE.BaseUIComponentOptions & Record<string, unknown>): Promise<ENGINE.Button | null> =>
      host ? this.mountChild(ENGINE.Button, options, host) : Promise.resolve(null);
    const tile = async (name: string, label: string, icon: string, onClick: () => void): Promise<ENGINE.Button | null> => {
      const host = slot(name), made = await button(host, tileOptions(label, icon, onClick));
      if (host) nameTile(host, label);
      return made;
    };
    const share = (): void => this.options.onShare(), boards = (): void => this.options.onBoards();
    // The core: the way on and the way out, and the rest behind medallions.
    this.retry = await button(slot('retry'), { ...ENGINE.Button.presets.primaryLarge, label: 'TRY AGAIN', onClick: () => this.options.onNext() });
    this.quit = await button(slot('quit'), { ...ENGINE.Button.presets.secondary, label: 'QUIT', onClick: () => this.options.onTitle() });
    await tile('details', 'DETAILS', LEDGER_ICON, () => this.open('ledger'));
    const shareTile = await tile('share-tile', 'SHARE', SHARE_ICON, share);
    if (shareTile) this.shares.push(shareTile);
    await tile('boards-tile', 'BOARDS', BOARDS_ICON, boards);
    // The ledger's own row, and the credits' way back.
    this.next = await button(slot('next'), { ...ENGINE.Button.presets.primaryLarge, label: 'NEXT HOUR', onClick: () => this.options.onNext() });
    await button(slot('back'), { ...ENGINE.Button.presets.secondary, label: 'BACK', onClick: () => this.back() });
    const shareTag = await button(slot('share'), { ...ENGINE.Button.presets.secondary, label: 'SHARE', onClick: share });
    if (shareTag) this.shares.push(shareTag);
    await button(slot('boards'), { ...ENGINE.Button.presets.secondary, label: 'BOARDS', onClick: boards });
    this.titleButton = await button(slot('title-button'), { ...ENGINE.Button.presets.secondary, label: 'QUIT', onClick: () => this.options.onTitle() });
  }

  present(view: ReportView): void {
    if (!this.root) return;
    const root = this.root, verdict = view.verdict;
    root.dataset.tone = view.danger ? 'danger' : 'warm';
    root.dataset.ending = String(!!view.ending);
    root.dataset.gameover = String(!!view.gameOver);
    root.dataset.core = verdict ? 'verdict' : 'summary';
    root.dataset.card = 'false';
    this.writeCore(view);
    this.writeLedger(view);
    this.setPlacement('');
    this.notice('');
    // (A verdict comes up slowly out of the dark, once; back from the ledger it simply returns.)
    if (verdict) replay(root, 'fell'); else root.dataset.fell = 'false';
    this.stages.set('core', verdict ? 'slow' : 'stagger');
    this.show();
  }

  /** The core: a lost hour's word and why, or a finished hour's kicker, headline, line and crew; its way on and its medallions. */
  private writeCore(view: ReportView): void {
    const verdict = view.verdict, hero = view.hero;
    setText(this.coreKicker, verdict ? '' : view.kicker);
    setText(this.verdict, verdict?.title ?? view.title); setText(this.why, verdict?.why ?? view.line);
    if (this.hero) this.hero.hidden = !hero;
    setText(this.heroValue, hero?.value ?? ''); setText(this.heroLabel, hero?.label ?? ''); setText(this.heroNote, hero?.note ?? '');
    const tile = (name: string, shown: boolean): void => { const host = this.layout?.querySelector(`[data-report-${name}]`) as HTMLElement | null; if (host) host.hidden = !shown; };
    tile('share-tile', !verdict); tile('boards-tile', !verdict);
    this.retry?.setLabel(view.next);
    this.quit?.setLabel('QUIT');
  }

  /** The ledger: what the hour counted, a picture by each line. */
  private writeLedger(view: ReportView): void {
    if (!this.kicker || !this.title || !this.line || !this.stats) return;
    this.kicker.textContent = view.kicker; this.title.textContent = view.title; this.line.textContent = view.line;
    this.stats.replaceChildren(...view.stats.map(stat => {
      const row = document.createElement('li');
      if (stat.tone) row.dataset.tone = stat.tone;
      const icon = document.createElement('i'), label = document.createElement('span'), value = document.createElement('span');
      icon.className = 'cc-report-icon'; icon.setAttribute('aria-hidden', 'true');
      if (stat.icon && ART[stat.icon]) icon.classList.add('cc-art-icon', ART[stat.icon] ?? '');
      // (Markup from the game's own icon table only, looked up by key: never a string built from a night's data.)
      else if (stat.icon && DRAWN[stat.icon]) icon.innerHTML = DRAWN[stat.icon] ?? '';
      label.className = 'cc-report-label'; label.textContent = stat.label;
      value.className = 'cc-report-value'; value.textContent = stat.value;
      row.append(icon, label, value);
      return row;
    }));
    this.next?.setLabel(view.next);
    this.titleButton?.setLabel('QUIT');
  }

  /** From the ledger or the credits back to the core (Escape, a pad's B, BACK); false on the core itself. */
  back(): boolean {
    if (!this.getIsVisible() || this.stages.current === 'core') return false;
    this.options.onTurn();this.stages.go('core');
    return true;
  }

  /** The ledger (what the hour counted) or the dawn's credits. */
  private open(stage: 'ledger'): void {
    if (this.root) this.root.dataset.fell = 'false';
    this.options.onTurn();this.stages.go(stage);
  }

  /** Where the night landed on the boards ("#3 TONIGHT · #12 ALL TIME"); `best` when it beat the player's own best. */
  setPlacement(text: string, best = false): void {
    if (!this.place) return;
    this.place.textContent = text; this.place.dataset.best = String(best);
  }

  notice(text: string, seconds = 4): void {
    if (!this.noticeElement) return;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeElement.textContent = text;
    if (text) this.noticeTimer = setTimeout(() => { if (this.noticeElement) this.noticeElement.textContent = ''; }, seconds * 1000);
  }

  setSharing(sharing: boolean): void { for (const share of this.shares) share.setLoading(sharing); }

  /** Show the card itself, for a player to press and hold (or right-click) when nothing else could save it. */
  showCard(blob: Blob | null): void {
    if (!this.card || !this.root) return;
    if (this.cardUrl) URL.revokeObjectURL(this.cardUrl);
    this.cardUrl = blob ? URL.createObjectURL(blob) : null;
    if (this.cardUrl) this.card.src = this.cardUrl;
    this.root.dataset.card = String(!!this.cardUrl);
    // (It is shown in the ledger's place: a SHARE pressed on the core goes there.)
    if (this.cardUrl && this.stages.current !== 'ledger') this.open('ledger');
  }

  protected override onDestroy(): void {
    this.stages.cancel();
    this.shares.length = 0;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    if (this.cardUrl) URL.revokeObjectURL(this.cardUrl);
  }
}
