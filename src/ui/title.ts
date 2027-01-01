import * as ENGINE from '@gnsx/genesys.js';
import {journey,valleySave} from '../game/valley-quest.js';
import {bindMixer} from '../audio/valley-mix.js';
import { HOURS, hourName } from '../story/hours.js';
import { baseOptions, ConfirmTap, nameTile, replay, tileOptions } from './ui-parts.js';
import { BOARDS_ICON, HOW_TO_ICON, KEEPSAKE_ICON, NEW_GAME_ICON, SOUND_OFF_ICON, SOUND_ON_ICON, STORY_ICON, SETTINGS_ICON, SUNRISE_ICON } from './icons.js';

interface TitleScreenOptions extends ENGINE.BaseUIComponentOptions {
  onPlay?: () => void;
  onNewGame?: () => void;
  onBoards?: () => void;
  /** Open Granny's sticker book. */
  onBook?: () => void;
  onStory?: () => void;
  /** Open how to play. */
  onHowTo?: () => void;
  /** Sound on or off from the title (its speaker in the top right corner, as in play). */
  muted?: boolean;
  onSound?: (muted: boolean) => void;
}

/**
 * The title's wide layout (Oct 12 2026, Ricardo: "on widescreens, could we have the logo left and the scene on the right?"):
 * the logo and menu in a column on the left, the camera's picture slid right (`FollowCamera.lensShift`). The same query
 * as `title.css`.
 */
const WIDE_TITLE = '(min-aspect-ratio: 3/2) and (min-width: 960px) and (min-height: 541px)';

/**
 * Logo and PLAY (or CONTINUE · HOUR n), and under it the quieter actions as a row of medallions, each an icon with a
 * short name under it (Oct 12 2026, Ricardo: the menu was "text heavy… add icons maybe for better scanning"): the
 * keepsakes, the boards, how to play, the story again (once seen) and NEW GAME (with a saved run). Under them, quietly,
 * the player's record (Oct 15 2026, Ricardo: the line "Best: 38 Wicks home" over PLAY was "strange and cramped"): a
 * Wick and the biggest crew brought home, and once the story is won the Heart Lantern home. (No tagline or line of keys
 * any more: how to play has its own page, `HowToScreen`.)
 */
export class TitleScreen extends ENGINE.BaseUIComponent<TitleScreenOptions> {
  private readonly wideQuery = globalThis.matchMedia?.(WIDE_TITLE) ?? null;
  /** Laid out wide (see `WIDE_TITLE`). */
  get wide(): boolean { return this.wideQuery?.matches ?? false; }
  private root: HTMLElement | null = null;
  private record: HTMLElement | null = null;
  private play: ENGINE.Button | null = null;
  private fresh: ENGINE.Button | null = null;
  private sound: ENGINE.Button | null = null;
  private muted = false;
  /** The saved hour, and the timer of a NEW GAME that has been asked once and waits for its confirming tap. */
  private night = 1;
  /** NEW GAME wipes the saved run, so the first tap only asks; a second tap while the question stands erases it. */
  private readonly erase = new ConfirmTap({
    ask: () => {
      this.fresh?.setLabel('TAP AGAIN');
      this.freshHost()?.setAttribute('data-confirm', 'true');
      this.freshHost()?.querySelector('button')?.setAttribute('aria-label', 'Tap again to restart the valley');
    },
    act: () => this.options.onNewGame(),
    settle: () => {
      this.fresh?.setLabel('NEW GAME');
      this.freshHost()?.removeAttribute('data-confirm');
      this.freshHost()?.querySelector('button')?.setAttribute('aria-label', 'New game');
    },
  });

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/title.html', stylesPath: '@project/assets/ui/candle/title.css' };
  }

  protected override getDefaultOptions(): Required<TitleScreenOptions> {
    return { ...baseOptions(), onPlay: () => undefined, onNewGame: () => undefined, onBoards: () => undefined, onBook: () => undefined, onStory: () => undefined, onHowTo: () => undefined,
      muted: false, onSound: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    this.root = this.layout?.querySelector('[data-title]') ?? null;
    this.record = this.layout?.querySelector('[data-title-record]') ?? null;
    const icon = this.layout?.querySelector('[data-title-record-icon]');
    // (Trusted markup from the game's own icon table.)
    if (icon) icon.innerHTML = SUNRISE_ICON;
  }

  protected override async onInitialize(): Promise<void> {
    // The boot cover waits for UI initialization: reveal the title with its artwork already decoded.
    const air = this.root?.querySelector('.lake-air');
    if (air) {
      // Coordinates follow the painting even when its edges are cropped on phones.
      const add = (kind:string,x:number,y:number,w:number,d:number) => {
        const el=document.createElement('i');
        el.className=kind;
        el.style.cssText=`left:${x}%;top:${y}%;width:${w}%;animation-duration:${d}s;animation-delay:-${Math.random()*d}s`;
        air.append(el);
      };
      for(let i=0;i<82;i++) add('flake',Math.random()*100,-2,.09+Math.random()**3*.37,9+Math.random()*17);
    }
    const logo = this.layout?.querySelector('[data-title-logo]');
    if (logo instanceof HTMLImageElement) await logo.decode().catch(() => undefined);
    const play = this.layout?.querySelector('[data-title-play]'), fresh = this.layout?.querySelector('[data-title-new]');
    if (play) this.play = await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.primaryLarge, label: 'PLAY', loading: true, onClick: () => this.options.onPlay() }, play);
    if (fresh) this.fresh = await this.tile(fresh, 'NEW GAME', NEW_GAME_ICON, () => this.erase.press());
    const book = this.layout?.querySelector('[data-title-book]');
    if (book) await this.tile(book, 'Memories', KEEPSAKE_ICON, () => this.options.onBook());
    const boards = this.layout?.querySelector('[data-title-boards]');
    if (boards) await this.tile(boards, 'Boards', BOARDS_ICON, () => this.options.onBoards());
    const howTo = this.layout?.querySelector('[data-title-howto]');
    if (howTo) await this.tile(howTo, 'How to Play', HOW_TO_ICON, () => this.options.onHowTo());
    const settings=this.root?.querySelector<HTMLElement>('[data-title-mix]');
    const panel=this.root?.querySelector<HTMLDialogElement>('.vf-settings');
    if(settings&&panel){
      const refresh=bindMixer(panel.querySelector<HTMLElement>('[data-mix]')!);
      panel.addEventListener('keydown',e=>e.stopPropagation());
      await this.tile(settings,'Settings',SETTINGS_ICON,()=>{refresh();panel.showModal()});
    }
    const sound = this.layout?.querySelector('[data-title-sound]');
    this.muted = this.options.muted;
    if(this.root) this.root.dataset.muted = String(this.muted);
    if (sound) {
      this.sound = await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label: '', icon: this.muted ? SOUND_OFF_ICON : SOUND_ON_ICON,
        onClick: () => { this.setMuted(!this.muted); this.options.onSound(this.muted); } }, sound);
      sound.querySelector('button')?.setAttribute('aria-label', 'Sound');
    }
    const story = this.layout?.querySelector('[data-title-story]');
    if (story) await this.tile(story, 'Story', STORY_ICON, () => this.options.onStory(), 'Replay the story');
  }

  /** One of the quieter actions: a medallion with its icon, its short name under it (`.cc-title-tiles` in `title.css`). */
  private async tile(host: HTMLElement, label: string, icon: string, onClick: () => void, name = label): Promise<ENGINE.Button> {
    const button = await this.mountChild(ENGINE.Button, tileOptions(label, icon, onClick), host);
    nameTile(host, name);
    return button;
  }

  /** Taking presses (not leaving, not waiting behind the opening). */
  get menuElement(): HTMLElement | null { return this.root; }
  get active(): boolean { return this.root?.dataset.active === 'true'; }

  setReady(ready: boolean): void {
    this.play?.setLoading(!ready);
    if (this.root) this.root.dataset.ready = String(ready);
  }

  /** PLAY for a fresh start; CONTINUE · HOUR n (with NEW GAME beside it) when a run is saved. */
  setRun(night: number, canContinue: boolean, storySeen = true): void {
    this.night = night; this.erase.settle();
    if (this.root) this.root.dataset.saved = String(canContinue);
    // (Short enough for a phone: "CONTINUE · ANOTHER HALLOWEEN" ran off both edges.)
    this.play?.setLabel(canContinue ? ('CONTINUE') : 'Play');
    const host = this.freshHost();
    if (host) host.hidden = !canContinue;
    const story = this.layout?.querySelector('[data-title-story]') as HTMLElement | null;
    if (story) story.hidden = !storySeen;
  }

  /** The record under the menu: the biggest crew brought home (0: none yet) and whether the story is won; hidden with neither. */
  setRecord(crew: number, won: boolean): void {
    const record = this.record;
    if (!record) return;
    const number = record.querySelector('[data-title-record-number]'), crewItem = record.querySelector('[data-title-record-crew]') as HTMLElement | null;
    const wonItem = record.querySelector('[data-title-record-won]') as HTMLElement | null;
    if (number) number.textContent = String(crew);
    if (crewItem) crewItem.hidden = crew <= 0;
    if (wonItem) wonItem.hidden = !won;
    const link=record.querySelector<HTMLButtonElement>('[data-journal]');
    const panel=this.root?.querySelector<HTMLDialogElement>('.vf-journal');
    const data=valleySave();
    record.hidden=!data&&crew<=0&&!won;
    if(!link||!panel)return;
    link.hidden=!data;
    if(!data)return;
    const page=journey(data);
    link.textContent=page.done?'Journal':'Journal · '+page.chapter;
    link.onclick=()=>{
      panel.querySelector('[data-next-job]')!.textContent=page.done?'The first cup made it to school.':'Next · '+page.goal;
      const log=panel.querySelector('[data-log]')!;
      log.replaceChildren();
      for(const [title,line] of [...page.entries].reverse()){
        const h=document.createElement('h3'),p=document.createElement('p');
        h.textContent=title;p.textContent=line;log.append(h,p);
      }
      panel.showModal();panel.scrollTop=0;
    };
    panel.onkeydown=e=>e.stopPropagation();
  }

  /** The speaker shows the sound as it is now (switched here, in play or in the pause). */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if(this.root) this.root.dataset.muted = String(muted);
    this.sound?.setIcon(muted ? SOUND_OFF_ICON : SOUND_ON_ICON);
  }

  private freshHost(): HTMLElement | null { return this.layout?.querySelector('[data-title-new]') as HTMLElement | null; }

  leave(): void {
    this.root?.removeAttribute('data-handoff');
    this.erase.settle();
    if (this.root) { this.root.dataset.active = 'false'; this.root.dataset.leaving = 'true'; }
  }

  arrive(): void {
    if (!this.root) return;
    // Restart the entrance even when returning from a story replay before the layout was hidden.
    this.root.dataset.leaving = 'false'; replay(this.root, 'active');
  }

  protected override onHide(): void {
    this.root?.removeAttribute('data-handoff');
    this.erase.settle();
    if (this.root) this.root.dataset.active = 'false';
  }

  protected override onDestroy(): void {
    this.erase.stop();
    this.fresh = null; this.play = null; this.sound = null;
    this.root = null; this.record = null;
  }
}


