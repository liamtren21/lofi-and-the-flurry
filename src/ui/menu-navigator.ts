import type { CrewInput } from '../input/crew-input.js';

/** A menu that can be steered: its root, whether it is open now, and what going back does (none: back does nothing). */
export interface MenuLayer { readonly root: () => HTMLElement | null; readonly open: () => boolean; readonly back?: () => void }

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), a[href], [tabindex]:not([tabindex="-1"])';
/** Seconds a menu must be open before its main button takes focus or a press counts (a held throw or a mashed button must not press it as it opens). */
const SETTLE = 0.45;
/** Seconds between looks for a button to focus while none is. */
const RETRY = 0.15;
/** How far a step with nothing more that way scrolls a long page, in CSS pixels. */
const SCROLL = 140;

/**
 * Menus by controller and keyboard (Oct 12 2026: no menu could be worked from a controller, so a pad could not even
 * start a run; the keyboard only had Tab). The topmost open menu (`layers`, top first) is steered: a step from the
 * D-pad, the left stick or the arrow keys moves the focus to the nearest button that way (or scrolls a long page when
 * there is none), the pad's bottom face button presses the focused one (Enter and Space press it themselves), its right
 * face button goes back. While the player plays by pad or keys, a menu that opens gives its main button the focus; the
 * focused button wears its hover look (`data-nav` on the UI container, `theme.css`) until the pointer moves.
 */
export class MenuNavigator {
  private shown: HTMLElement | null = null;
  /**
   * The button last focused on each page (its root's `data-view`) of each menu, so coming back to a page (BACK from
   * CONTROLS, DETAILS) puts the focus where it left, not on the main button (Oct 15 2026 review), and so does coming back
   * to a menu from one opened over it (the book or the boards over the title or the pause: the focus was on PLAY or
   * RESUME again). Forgotten when a menu opens out of play.
   */
  private readonly memory = new Map<HTMLElement, Map<string, HTMLElement>>();
  private openFor = 0;
  /** Seconds to the next look for a button to focus while none is (a page still fading in has none to give). */
  private retryIn = 0;
  private steering = false;
  private container: HTMLElement | null = null;

  constructor(private readonly layers: readonly MenuLayer[]) {
    window.addEventListener('pointermove', this.pointer, true);
    window.addEventListener('pointerdown', this.pointer, true);
  }

  /** The menu open on top, if any (none while playing). */
  get open(): boolean { return this.layers.some(layer => layer.open()); }

  update(input: CrewInput, dt: number): void {
    const layer = this.layers.find(candidate => candidate.open()), root = layer?.root() ?? null;
    if (!layer || !root) { this.shown = null; if (this.memory.size) this.memory.clear(); return; }
    if (root !== this.shown) { this.shown = root; this.openFor = 0; this.retryIn = 0; }
    this.openFor += dt;
    const menu = input.menu, settled = this.openFor >= SETTLE, acting = !!(menu.x || menu.y || menu.press || menu.back);
    if (acting) this.steer(root, true);
    const focused = this.focusedIn(root, acting), page = root.dataset.view ?? '';
    if (focused) this.pages(root).set(page, focused);
    // (B also winds the music box: let go of it, or the Keeper plays it as the game comes back.)
    if (menu.back && settled && layer.back) { layer.back(); input.release(); return; }
    if (!focused) {
      // (Looked for a few times a second, not every frame: each look queries the page and reads its layout.)
      this.retryIn -= dt;
      if (this.retryIn <= 0 || acting) { this.retryIn = RETRY; this.focusFirst(root, page, input, settled); }
      return;
    }
    if (menu.press && settled) { focused.click(); input.release(); return; }
    if (menu.x || menu.y) this.step(root, focused, menu.x, menu.y);
  }

  /**
   * Nothing focused yet: the button last focused on this page, else the main one, once the menu has settled, for a
   * player on a pad or keys (or the first step or press of any).
   */
  private focusFirst(root: HTMLElement, page: string, input: CrewInput, settled: boolean): void {
    const menu = input.menu, wants = (input.device === 'pad' || input.device === 'keys') ? settled : (menu.x || menu.y || menu.press);
    if (wants) { this.focus(this.recall(root, page) ?? this.main(root)); this.steer(root, true); }
  }

  /**
   * To the nearest button that way, or down a long page when there is none. A list lying between them (a board's rows,
   * which hold no buttons) scrolls first, to its end, before the focus moves past it (Oct 15 2026 review: from the tabs a
   * pad jumped straight over the 25 rows to the name field).
   */
  private step(root: HTMLElement, focused: HTMLElement, dx: number, dy: number): void {
    // (Left and right move the caret in a text field.)
    if (dx && !dy && focused instanceof HTMLInputElement) return;
    const next = this.nearest(root, focused, dx, dy);
    if (dy && this.scrollBetween(root, focused, next, dy)) return;
    if (next) this.focus(next);
    else if (dy) this.scroll(root, dy);
  }

  /** A list between the focused button and the next one that way (`dy`), scrolled a step if it can still go that way. */
  private scrollBetween(root: HTMLElement, focused: HTMLElement, next: HTMLElement | null, dy: number): boolean {
    const from = focused.getBoundingClientRect(), to = next?.getBoundingClientRect() ?? null;
    for (const element of root.querySelectorAll<HTMLElement>('ol, ul, [data-scroll]')) {
      const list = element.parentElement?.scrollHeight && element.parentElement.scrollHeight > element.parentElement.clientHeight + 4 ? element.parentElement : element;
      if (list.contains(focused) || list.scrollHeight <= list.clientHeight + 4) continue;
      const box = list.getBoundingClientRect();
      if (box.height < 2) continue;
      const between = dy > 0 ? box.top >= from.bottom - 2 && (!to || box.top < to.top) : box.bottom <= from.top + 2 && (!to || box.bottom > to.bottom);
      const room = dy > 0 ? list.scrollTop + list.clientHeight < list.scrollHeight - 2 : list.scrollTop > 2;
      if (!between || !room) continue;
      list.scrollBy({ top: dy * SCROLL, behavior: 'smooth' });
      return true;
    }
    return false;
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.pointer, true);
    window.removeEventListener('pointerdown', this.pointer, true);
    this.steer(null, false);
    this.memory.clear();
    this.shown = null;
    this.container = null;
  }

  /**
   * The button focused in the menu. Whether it can still be seen (a layout and style read) is asked only when a step or
   * press wants it: this runs every frame a menu is open (Oct 14 2026 review: a forced layout a frame on the report).
   */
  private focusedIn(root: HTMLElement, acting: boolean): HTMLElement | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === root || !root.contains(active)) return null;
    return !acting || this.visible(active) ? active : null;
  }

  /** A menu's remembered buttons by page. */
  private pages(root: HTMLElement): Map<string, HTMLElement> {
    let pages = this.memory.get(root);
    if (!pages) { pages = new Map(); this.memory.set(root, pages); }
    return pages;
  }

  /** The button last focused on this page, if it is still there to be pressed. */
  private recall(root: HTMLElement, page: string): HTMLElement | null {
    const last = this.memory.get(root)?.get(page);
    return last && root.contains(last) && this.visible(last) && !last.matches(':disabled') ? last : null;
  }

  /** The menu's main action: its primary button, else the first that shows. */
  private main(root: HTMLElement): HTMLElement | null {
    const all = this.focusables(root);
    return all.find(element => element.classList.contains('variant-primary')) ?? all[0] ?? null;
  }

  private focusables(root: HTMLElement): HTMLElement[] {
    const out: HTMLElement[] = [];
    for (const element of root.querySelectorAll<HTMLElement>(FOCUSABLE)) if (this.visible(element)) out.push(element);
    return out;
  }

  private visible(element: HTMLElement): boolean {
    if (element.closest('[inert], [aria-hidden="true"]')) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && style.pointerEvents !== 'none';
  }

  /**
   * The button nearest the focused one in the step's direction: ahead of it, scored by the distance along the step plus
   * twice the distance across it (so a button straight below beats a nearer one off to the side).
   */
  private nearest(root: HTMLElement, from: HTMLElement, dx: number, dy: number): HTMLElement | null {
    const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const element of this.focusables(root)) {
      if (element === from) continue;
      const b = element.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const along = (bx - ax) * dx + (by - ay) * dy, across = Math.abs((bx - ax) * dy - (by - ay) * dx);
      if (along < 4) continue;
      const score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = element; }
    }
    return best;
  }

  /** A long page (the keepsake book, how to play) scrolls when there is no button further that way. */
  private scroll(root: HTMLElement, dy: number): void {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.scrollHeight <= element.clientHeight + 4) continue;
      const overflow = getComputedStyle(element).overflowY;
      if (overflow !== 'auto' && overflow !== 'scroll') continue;
      element.scrollBy({ top: dy * SCROLL, behavior: 'smooth' });
      return;
    }
  }

  private focus(element: HTMLElement | null): void {
    if (!element) return;
    element.focus({ preventScroll: false });
    element.scrollIntoView?.({ block: 'nearest' });
  }

  /** Marks the UI container while a menu is steered, so the focused button shows (CSS), and clears it. */
  private steer(root: HTMLElement | null, on: boolean): void {
    const container = root?.closest<HTMLElement>('#ui-container') ?? this.container;
    if (!container) return;
    this.container = container;
    if (on === this.steering) return;
    this.steering = on;
    container.dataset.nav = String(on);
  }

  private pointer = (event: PointerEvent): void => {
    if (event.type === 'pointermove' && !event.movementX && !event.movementY) return;
    this.steer(this.container, false);
  };
}
