import * as ENGINE from '@gnsx/genesys.js';
import { BOARDS, type BoardEntry, type BoardSlug, type BoardView } from '../leaderboard/client.js';
import { KEEPSAKES } from '../leaderboard/score-rules.js';
import { hourName } from '../story/hours.js';
import type { ScoreKeeper } from '../leaderboard/scores.js';
import { BOARDS_ICON, KEEPSAKE_ICON, MOON_ICON, SUNRISE_ICON } from './icons.js';
import { baseOptions, finder, setText } from './ui-parts.js';

interface LeaderboardOptions extends ENGINE.BaseUIComponentOptions {
  keeper?: ScoreKeeper | null;
  onClose?: () => void;
  onTap?: () => void;
}

/** Rows on a board seen in full (the player's own row is pinned below when it is further down), and at a glance. */
const ROWS = 50;
const GLANCE = 10;
/** Boards read this recently are shown again without asking the service. */
const FRESH_MS = 20_000;

/**
 * What each board is, in the player's words: its name, what it ranks at a glance (`blurb`, one short line) and in full
 * (`about`), its icon (developer-authored), its unit.
 */
const INFO: Record<BoardSlug, { name: string; blurb: string; about: string; icon: string; unit: 'wick' | 'keepsake' | 'time' | 'points'; empty: string }> = {
  heroes: { name: 'Christmas Heroes', blurb: 'Best score at midnight', about: 'Finish the story · 100 per gift, 50 per lantern, 10 per Kottar home', icon: BOARDS_ICON, unit:'points', empty:'Bring the star home to set a score.' },
  fastest: { name: 'Fastest Christmas', blurb: 'Quickest story finish', about: 'Shortest time through all five hours, including retries', icon: MOON_ICON, unit:'time', empty:'No one has finished the story yet.' },
  family: { name: 'Kottar Family', blurb: 'Most rescues in one run', about: 'Free captured Kottar and finish the hour to bank your rescues', icon: SUNRISE_ICON, unit:'wick', empty:'Free a captured Kottar to join this board.' },
  memories: { name: 'Christmas Memories', blurb: 'Most memories collected', about: 'Memories in Ingrid’s album at the end of a successful hour', icon: KEEPSAKE_ICON, unit:'keepsake', empty:'Find a keepsake for Ingrid’s album.' },
};

type View = 'all' | BoardSlug;
interface Loaded { at: number; boards: Partial<Record<BoardSlug, BoardView>> }
/** One board's place at a glance. */
interface Glance { list: HTMLElement; state: HTMLElement }

/**
 * The leaderboards (Oct 13 2026, Ricardo: "improve ui to view all leaderboards cleanly and clearly"): first every
 * board at a glance (tonight's, all time, the dawn's and the keepsakes', each its top rows, as many as the screen has
 * room for up to `GLANCE`, and the player's own place), side by side on a wide screen; then any one in full. Names come from other players, so every
 * string goes in through textContent (only the icons, written here, are markup). The player can change their own name.
 */
export class LeaderboardSheet extends ENGINE.BaseUIComponent<LeaderboardOptions> {
  private root: HTMLElement | null = null;
  private all: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private me: HTMLElement | null = null;
  private state: HTMLElement | null = null;
  private kicker: HTMLElement | null = null;
  private title: HTMLElement | null = null;
  private sub: HTMLElement | null = null;
  private unit: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private save: HTMLButtonElement | null = null;
  private hint: HTMLElement | null = null;
  private readonly tabs = new Map<BoardSlug, HTMLButtonElement>();
  private readonly glances = new Map<BoardSlug, Glance>();
  private readonly cache = new Map<View, Loaded>();
  private view: View = 'all';
  /** Bumped on every load and view change, so an answer that arrives after the player moved on is dropped. */
  private request = 0;
  /** The player's rows to animate in: right after a night landed on the boards. */
  private fresh = false;

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/board.html', stylesPath: '@project/assets/ui/candle/board.css' };
  }

  protected override getDefaultOptions(): Required<LeaderboardOptions> {
    return { ...baseOptions(), keeper: null, onClose: () => undefined, onTap: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.root = q('[data-board]'); this.all = q('[data-board-all]'); this.list = q('[data-board-list]'); this.me = q('[data-board-me]');
    this.state = q('[data-board-state]'); this.kicker = q('[data-board-kicker]'); this.title = q('[data-board-title]');
    this.sub = q('[data-board-sub]'); this.unit = q('[data-board-unit]');
    this.input = q('[data-board-input]') as HTMLInputElement | null;
    this.save = q('[data-board-save]') as HTMLButtonElement | null;
    this.hint = q('[data-board-hint]');
  }

  protected override async onInitialize(): Promise<void> {
    this.build();
    this.layout?.querySelector('[data-board-back]')?.addEventListener('click', () => { this.options.onTap(); this.go('all'); });
    this.layout?.querySelector('[data-board-scrim]')?.addEventListener('click', () => this.options.onClose());
    this.layout?.querySelector('[data-board-form]')?.addEventListener('submit', event => { event.preventDefault(); void this.rename(); });
    const done = this.layout?.querySelector('[data-board-done]') as HTMLElement | null;
    if (done) await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.primaryLarge, label: 'DONE', onClick: () => this.options.onClose() }, done);
    // Typing a name never reaches the game (its window handler swallows Space and zooms the camera on Z, X, - and =):
    // neither the key going down nor its release.
    for (const type of ['keydown', 'keyup'] as const) this.input?.addEventListener(type, event => { if (event.key !== 'Escape') event.stopPropagation(); });
  }

  /** Each board's place at a glance and its tab when seen in full. */
  private build(): void {
    const tabs = this.layout?.querySelector('[data-board-tabs]') as HTMLElement | null;
    for (const slug of BOARDS) {
      const info = INFO[slug];
      const block = element('section', 'cc-board-block');
      block.dataset.slug = slug;
      const head = element('button', 'cc-board-block-head') as HTMLButtonElement;
      head.type = 'button';
      head.setAttribute('aria-label', `${info.name}: see the whole board`);
      const icon = element('span', 'cc-board-icon');
      icon.innerHTML = info.icon;
      const words = element('span', 'cc-board-block-words');
      words.append(element('span', 'cc-board-block-name', info.name), element('span', 'cc-board-block-about', info.blurb));
      head.append(icon, words);
      const list = element('ol', 'cc-board-mini');
      const state = element('p', 'cc-board-mini-state');
      const more = element('button', 'cc-board-more', 'SEE ALL') as HTMLButtonElement;
      more.type = 'button';
      more.setAttribute('aria-label', `See all of ${info.name}`);
      for (const button of [head, more]) button.addEventListener('click', () => { this.options.onTap(); this.go(slug); });
      block.append(head, list, state, more);
      this.all?.appendChild(block);
      this.glances.set(slug, { list, state });

      const tab = element('button', 'cc-board-tab') as HTMLButtonElement;
      tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.dataset.tab = slug;
      const tabIcon = element('span', 'cc-board-tab-icon');
      tabIcon.innerHTML = info.icon;
      tab.append(tabIcon, element('span', 'cc-board-tab-name', info.name));
      tab.addEventListener('click', () => { this.options.onTap(); this.go(slug); });
      tabs?.appendChild(tab);
      this.tabs.set(slug, tab);
    }
  }

  get isOpen(): boolean { return this.root?.dataset.open === 'true'; }

  /** Slide in on every board at a glance; `fresh` when a night was just saved (the player's rows pop in). */
  open(fresh = false): void {
    if (fresh) { this.cache.clear(); this.fresh = true; }
    const keeper = this.options.keeper;
    if (this.input && keeper) this.input.value = keeper.named ? keeper.name : '';
    if (this.input) this.input.placeholder = keeper?.name ?? '';
    this.setHint(keeper?.named ? '' : 'Pick a name for the boards, or keep this one.');
    if (this.root) { this.root.inert = false; this.root.dataset.open = 'true'; this.root.setAttribute('aria-hidden', 'false'); }
    this.go('all');
  }

  close(): void {
    this.input?.blur();
    if (this.root) { this.root.inert = true; this.root.dataset.open = 'false'; this.root.setAttribute('aria-hidden', 'true'); }
  }

  /** Back (Escape, a pad's back button): from a board to all of them, from there out. */
  back(): void {
    if (this.view !== 'all') this.go('all'); else this.options.onClose();
  }

  /** On the overview of every board (where back closes the sheet). */
  get atOverview(): boolean { return this.view === 'all'; }

  /** The service has new rows (a night was saved): read afresh next time, and now if the sheet is already open. */
  invalidate(): void {
    this.cache.clear();
    if (this.isOpen) { this.fresh = true; void this.load(this.view); }
  }

  private go(view: View): void {
    // Whatever is still on its way belongs to the view the player just left.
    this.request++;
    this.view = view;
    if (this.root) this.root.dataset.view = view === 'all' ? 'all' : 'one';
    for (const [slug, tab] of this.tabs) tab.setAttribute('aria-selected', String(slug === view));
    if (view === 'all') {
      setText(this.kicker, 'The village records'); setText(this.title, 'LEADERBOARDS');
      setText(this.sub, 'Pick a board to see it in full');
    } else {
      setText(this.kicker, 'Leaderboard'); setText(this.title, INFO[view].name); setText(this.sub, INFO[view].about);
      setText(this.unit, {heroes:'Points',fastest:'Time',family:'Rescues',memories:'Memories'}[view]);
      this.list?.replaceChildren(); this.me?.replaceChildren();
    }
    const cached = this.cache.get(view);
    if (cached && Date.now() - cached.at < FRESH_MS) { this.render(view, cached); return; }
    void this.load(view);
  }

  private async load(view: View): Promise<void> {
    const keeper = this.options.keeper, request = ++this.request;
    if (!keeper) return;
    if (view === 'all') for (const glance of this.glances.values()) { glance.list.replaceChildren(); setText(glance.state, 'Checking the village records…'); }
    else { this.list?.replaceChildren(); this.me?.replaceChildren(); setText(this.state, 'Checking the village records…'); }
    try {
      const boards = await keeper.client.boards(keeper.player, view === 'all' ? GLANCE : ROWS, view === 'all' ? undefined : [view]);
      if (request !== this.request) return;
      const loaded = { at: Date.now(), boards };
      this.cache.set(view, loaded);
      this.render(view, loaded);
    } catch {
      if (request !== this.request) return;
      const out = 'Out of reach right now. Try again in a bit!';
      if (view === 'all') for (const glance of this.glances.values()) setText(glance.state, out);
      else setText(this.state, `The board is ${out.charAt(0).toLowerCase()}${out.slice(1)}`);
    }
  }

  private render(view: View, { boards }: Loaded): void {
    const player = this.options.keeper?.player ?? null, fresh = this.fresh;
    this.fresh = false;
    if (view === 'all') this.renderAll(boards, player, fresh); else this.renderOne(view, boards[view], player, fresh);
  }

  /** Every board at a glance. */
  private renderAll(boards: Loaded['boards'], player: string | null, fresh: boolean): void {
    for (const slug of BOARDS) {
      const glance = this.glances.get(slug), board = boards[slug];
      if (!glance) continue;
      const rows = board?.rows ?? [];
      glance.list.replaceChildren(...this.rows(slug, rows, board?.mine ?? null, player, fresh, false));
      setText(glance.state, rows.length ? '' : board ? INFO[slug].empty : 'Closed for now.');
    }
  }

  /** One board in full, the player's own row pinned under it when it is further down. */
  private renderOne(slug: BoardSlug, board: BoardView | undefined, player: string | null, fresh: boolean): void {
    const rows = board?.rows ?? [], mine = board?.mine ?? null;
    this.list?.replaceChildren(...this.rows(slug, rows, null, player, fresh, true));
    const listed = !!player && rows.some(entry => entry.player === player);
    this.me?.replaceChildren(...(mine && !listed ? [this.row(slug, mine, true, fresh, true)] : []));
    if (board && board.total > 0) setText(this.sub, `${INFO[slug].about} · ${board.total.toLocaleString('en-US')} keeper${board.total === 1 ? '' : 's'}`);
    setText(this.state, rows.length ? '' : board ? INFO[slug].empty : 'This board is closed for now.');
    if (fresh) this.list?.querySelector<HTMLElement>('[data-you="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  /** A board's rows, and at a glance the player's own after a gap when it is further down. */
  private rows(slug: BoardSlug, rows: readonly BoardEntry[], mine: BoardEntry | null, player: string | null, fresh: boolean, full: boolean): HTMLElement[] {
    const items = rows.map(entry => this.row(slug, entry, !!player && entry.player === player, fresh, full));
    if (mine && !rows.some(entry => entry.player === mine.player)) {
      items.push(element('li', 'cc-board-gap'));
      items.push(this.row(slug, mine, true, fresh, full));
    }
    return items;
  }

  private row(slug: BoardSlug, entry: BoardEntry, you: boolean, fresh: boolean, full: boolean): HTMLElement {
    const info = INFO[slug];
    const item = element('li', 'cc-board-row');
    item.dataset.you = String(you);
    if (you && fresh) item.dataset.fresh = 'true';
    const medal = element('span', 'cc-board-rank', `${entry.rank}`);
    if (entry.rank <= 3) medal.dataset.medal = String(entry.rank);
    const who = element('span', 'cc-board-who');
    const name = element('span', 'cc-board-name-text');
    name.append(element('span', 'text', entry.name));
    if (you) name.append(element('span', 'cc-board-you', 'YOU'));
    who.append(name);
    if (full) who.append(element('span', 'cc-board-detail', this.detail(slug, entry)));
    const score = element('span', 'cc-board-score');
    const unit = element('i', `cc-art-icon ${info.unit === 'keepsake' ? 'cc-art-locket' : 'cc-art-wick'}`);
    unit.setAttribute('aria-hidden', 'true');
    if (slug==='family'||slug==='memories') score.append(unit);
    const display = slug==='fastest' ? `${Math.floor(entry.score/60)}:${String(entry.score%60).padStart(2,'0')}` : entry.score.toLocaleString('en-US');
    score.append(element('b', 'cc-board-points', display));
    item.append(medal, who, score);
    const counted = entry.score+' '+{heroes:'points',fastest:'seconds',family:'rescues',memories:'memories'}[slug];
    item.setAttribute('aria-label', `${entry.rank}. ${entry.name}${you ? ' (you)' : ''}: ${counted}`);
    return item;
  }

  /** The line under a name on a board seen in full: when it was done (and with how many lanterns burning). */
  private detail(slug: BoardSlug, entry: BoardEntry): string {
    if (slug === 'memories') return entry.score >= KEEPSAKES ? 'The whole book!' : `${entry.score} of ${KEEPSAKES} · by ${hourName(entry.night)}`;
    const lanterns = entry.lanterns > 0 ? ` · ${entry.lanterns} lantern${entry.lanterns === 1 ? '' : 's'}` : '';
    return `${hourName(entry.night)}${lanterns}`;
  }

  private async rename(): Promise<void> {
    const keeper = this.options.keeper, input = this.input;
    if (!keeper || !input) return;
    this.options.onTap();
    if (this.save) this.save.disabled = true;
    const error = await keeper.rename(input.value);
    if (this.save) this.save.disabled = false;
    if (error) { this.setHint(error, true); return; }
    input.value = keeper.name; input.blur();
    this.setHint(keeper.player ? 'Saved! That is you on every board.' : 'Saved! It goes up with your next hour.');
    this.cache.clear(); void this.load(this.view);
  }

  private setHint(text: string, bad = false): void {
    if (!this.hint) return;
    this.hint.textContent = text; this.hint.dataset.tone = bad ? 'bad' : 'plain';
  }

  protected override onDestroy(): void {
    this.tabs.clear(); this.glances.clear(); this.cache.clear();
    this.root = this.all = this.list = this.me = this.state = this.kicker = this.title = this.sub = this.unit = this.input = this.save = this.hint = null;
  }
}

/** An element with a class and (as text, never markup) its words. */
function element(tag: string, className: string, text = ''): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  if (text) made.textContent = text;
  return made;
}
