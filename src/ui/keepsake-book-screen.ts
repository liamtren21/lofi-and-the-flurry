import * as ENGINE from '@gnsx/genesys.js';
import { MotionScreen } from './motion-screen.js';
import { baseOptions } from './ui-parts.js';
import { KEEPSAKES, KEEPSAKE_AREAS } from '../items/keepsake-plan.js';
import { KEEPSAKE_ART, KEEPSAKE_UNKNOWN } from './keepsake-art.js';
import { KEEPSAKE_REWARDS, loadCharm, regionComplete } from '../game/keepsake-rewards.js';
import { coarsePointer } from '../input/coarse-pointer.js';

interface BookOptions extends ENGINE.BaseUIComponentOptions { onClose?: () => void; onCharm?: (area: number | null) => void }
interface Sticker { figure: HTMLElement; art: HTMLElement; caption: HTMLElement }
interface Page { tally: HTMLElement; button: ENGINE.Button; reward: HTMLElement }

// In the order of the permanent save IDs in keepsake-plan.
const memories = [
  "The smallest Mini brought a cup. We had to explain what a thimble was.",
  "I planted three last spring. A squirrel planted this one in my pocket.",
  "The children took turns wearing it while they waited for water.",
  "Someone saved me the last one. There’s a tooth missing from the bite.",
  "We both wished for the tap to work. That counts twice, surely?",
  "It fits the toolbox. Now where did we put the toolbox?",
  "The scout used this to check which way the draught blew.",
  "Every bend in the creek is here, even the one we missed.",
  "The scout wore it upside down so she could see the wings.",
  "Five points. One for each of us.",
  "It landed on dry stone. That’s how we knew the well was empty.",
  "One ring meant lower away. Two meant I’d caught something.",
  "There was a frog in the bucket. He looked terribly pleased.",
  "Moss tapped the pipe with it. Something tapped back.",
  "It rolled uphill. Then I saw the little claw underneath.",
  "The grower marked the first tree to bear fruit with a yellow ribbon.",
  "It popped off when we heaved the wheel onto the cart.",
  "You can hear the bees through the wood if you put your ear close.",
  "We raced two corks down the channels to check the split.",
  "The other one is still waving from the scarecrow.",
  "Two short rings and the ferryman saves you a seat.",
  "Frost found this in the ice and kept it cold all the way home.",
  "Full of washers. The mechanic swears they’re worth more than coins.",
  "I slipped it into my pocket and sat on it. We shared the crumbs.",
  "From here you can see the school window. Someone left a light on for us."
];
export class KeepsakeBookScreen extends MotionScreen<BookOptions> {
  private area = 0;
  private readonly tabs: HTMLButtonElement[] = [];
  private select(area: number): void {
    this.area = area;
    this.pages.forEach((page,i) => {
      page.reward.parentElement!.hidden = area !== i;
      this.tabs[i].setAttribute('aria-pressed', String(area === i));
    });
    const group = KEEPSAKES.filter(x=>x.area===area);
    this.read((group.find(x=>this.found.has(x.id)) ?? group[0]).id);
  }
  private read(id:number): void {
    const item = KEEPSAKES.find(x=>x.id===id)!;
    const known = this.found.has(id);
    this.layout!.querySelector('[data-item]')!.textContent = known ? item.name : "Field hint";
    this.layout!.querySelector('[data-memory-story]')!.textContent = known ? memories[id] : item.hint;
    this.stickers.forEach((entry,i)=>entry.figure.setAttribute('aria-pressed', String(i===id)));
  }
  private found: ReadonlySet<number> = new Set();
  private readonly stickers: Sticker[] = [];
  private readonly pages: Page[] = [];

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/book.html', stylesPath: '@project/assets/ui/candle/book.css' };
  }
  protected override getDefaultOptions(): Required<BookOptions> { return { ...baseOptions(), onClose: () => undefined, onCharm: () => undefined }; }
  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override async onInitialize(): Promise<void> {
    const close = this.layout?.querySelector('[data-book-close]');
    if (close) await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.primary, label: 'CLOSE', onClick: () => this.options.onClose() }, close);
    const pages = this.layout?.querySelector('[data-book-pages]');
    if (!pages) return;
    for (const [area, name] of KEEPSAKE_AREAS.entries()) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.onclick = () => this.select(area);
      this.layout!.querySelector('[data-regions]')!.append(tab);
      this.tabs.push(tab);
      const section = document.createElement('section'), title = document.createElement('p'), row = document.createElement('div');
      section.className = 'cc-book-area'; title.className = 'cc-book-area-name'; row.className = 'cc-book-row';
      const tally = document.createElement('span'); title.append(name, tally);
      for (const spot of KEEPSAKES.filter(spot => spot.area === area)) {
        const figure = document.createElement('figure'), art = document.createElement('span'), caption = document.createElement('figcaption');
        figure.className = 'cc-sticker'; art.className = 'cc-sticker-art';
        figure.style.setProperty('--tilt', `${((spot.id * 37) % 13) - 6}deg`);
        figure.tabIndex = 0;
        figure.setAttribute('role','button');
        figure.onpointerenter = figure.onfocus = figure.onclick = () => this.read(spot.id);
        figure.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.read(spot.id); }
        };
        figure.append(art, caption); row.appendChild(figure);
        this.stickers[spot.id] = { figure, art, caption };
      }
      const reward = document.createElement('div'); reward.className = 'cc-book-reward';
      reward.style.setProperty('--charm-color', KEEPSAKE_REWARDS[area].color);
      section.append(title, row, reward); pages.appendChild(section);
      const button = await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label: '', onClick: () => {
        if (!regionComplete(this.found, area)) return;
        this.options.onCharm(loadCharm(this.found) === area ? null : area);
        this.refresh();
      } }, reward);
      this.pages.push({ tally, button, reward });
    }
  }

  open(found: ReadonlySet<number>): void { this.found = new Set(found); this.refresh(); this.select(this.area); this.show(); }

  private refresh(): void {
    const count = this.layout?.querySelector('[data-book-count]');
    if (count) count.textContent = `${this.found.size} of ${KEEPSAKES.length} found`;
    const tip = this.layout?.querySelector('[data-book-tip]');
    if (tip) tip.textContent = `${coarsePointer() ? 'Tap' : 'Select'} a keepsake for a story or a hint. Find five in a district to unlock pins that tint your kalimba’s glow.`;
    for (const spot of KEEPSAKES) {
      const sticker = this.stickers[spot.id];
      if (!sticker) continue;
      const has = this.found.has(spot.id);
      sticker.figure.dataset.found = String(has);
      sticker.art.innerHTML = has ? KEEPSAKE_ART[spot.id] : KEEPSAKE_UNKNOWN;
      sticker.caption.textContent = has ? spot.name : '';
      sticker.figure.setAttribute('aria-label', has ? spot.name : 'Field hint. '+spot.hint);
    }
    const selected = loadCharm(this.found);
    for (const [area, page] of this.pages.entries()) {
      const spots = KEEPSAKES.filter(spot => spot.area === area), complete = regionComplete(this.found, area);
      page.tally.textContent = `${spots.filter(spot => this.found.has(spot.id)).length} / ${spots.length}`;
      this.tabs[area].textContent = KEEPSAKE_AREAS[area] + '  ' + page.tally.textContent;
      page.button.setDisabled(!complete);
      page.button.setLabel(`${selected === area ? 'Remove' : complete ? 'Wear' : 'Locked ·'} ${KEEPSAKE_REWARDS[area].name} pins`);
      page.reward.dataset.equipped = String(selected === area);
    }
  }

  close(): void { this.hide(); }
  protected override onDestroy(): void { this.tabs.length = 0; this.pages.length = 0; this.stickers.length = 0; this.found = new Set(); }
}
