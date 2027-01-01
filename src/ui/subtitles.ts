import {readAloud} from './valley-guide.js';
import {villagers,type GuideId} from './valley-lessons.js';
import {dialogueRows,names,type SpeakerId} from '../story/speakers.js';
import * as ENGINE from '@gnsx/genesys.js';
import { baseOptions, setData } from './ui-parts.js';

type SubtitleMode = 'play' | 'cinema' | 'report';

interface Word { element: HTMLElement; at: number; said: boolean }
interface Row { speaker:SpeakerId; page:number; element: HTMLElement; at: number; on: boolean; shown: boolean; words: Word[] }
/** Rows on screen at once: a quatrain is shown as two couplets. */
const PAGE = 2;

/**
 * The narrator's words at the bottom of the screen: each line of the couplet appears as she starts it and its words
 * are inked in as they are said, the rhyme at the end catching the light. Timing comes from the narrator (the
 * recorded take, or an estimate while there is none). Text is set with textContent only.
 */
export class Subtitles extends ENGINE.BaseUIComponent<ENGINE.BaseUIComponentOptions> {
  private root: HTMLElement | null = null;
  private caption: HTMLElement | null = null;
  private rows: Row[] = [];
  private visible = false;

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/subtitles.html', stylesPath: '@project/assets/ui/candle/subtitles.css' };
  }
  protected override getDefaultOptions(): Required<ENGINE.BaseUIComponentOptions> {
    return baseOptions();
  }
  protected override getInitialData(): Record<string, unknown> { return {}; }
  protected override cacheElements(): void {
    this.root = this.layout?.querySelector('[data-subtitles]') ?? null;
    this.caption = this.layout?.querySelector('[data-subtitles-caption]') ?? null;
  }

  setMode(mode: SubtitleMode): void { setData(this.root, 'mode', mode); }

  /**
   * Lay out a spoken line: `rows` are its text lines, `starts` when each begins and `ends` when each is fully said
   * (seconds). Words are spread over their row by length.
   */
  private guide?:GuideId;
  private reading?:SpeechSynthesisUtterance;
  private muted=false;
  setMuted(value:boolean){this.muted=value;if(value)this.stopReading()}
  pauseReading(paused:boolean){
    if(!this.reading)return;
    if(paused)window.speechSynthesis.pause();else window.speechSynthesis.resume();
  }
  private stopReading(){
    if(!this.reading)return;
    this.reading=undefined;
    window.speechSynthesis.cancel();
    if(window.speechSynthesis.paused)window.speechSynthesis.resume();
  }
  private readLine(text:string,duration:number){
    this.stopReading();
    if(!this.guide||this.muted||!readAloud()||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
    const u=new SpeechSynthesisUtterance(text);
    u.lang='en-US';
    u.pitch=this.guide==='kid'?1.18:this.guide==='chief'||this.guide==='maker'?.88:1;
    u.rate=Math.min(1.26,Math.max(.96,text.split(/\s+/).length/(duration*2.7)));
    u.onend=u.onerror=()=>{if(this.reading===u)this.reading=undefined};
    this.reading=u;
    try{window.speechSynthesis.speak(u)}catch{this.reading=undefined}
  }
  protected override onDestroy(){this.stopReading()}
  present(rows: readonly string[], starts: readonly number[], ends: readonly number[], tone: 'warm' | 'cold' = 'warm', channel = 'live',id='',recorded=false): void {
    const caption = this.caption;
    if (!caption || !this.root) return;
    this.root.dataset.tone = tone;
    // Through the music box the words come faint and crackling; the wrong voice is cold and unsteady.
    this.root.dataset.channel = channel;
    const plate=this.root.querySelector<HTMLElement>('.cc-speaker');
    this.guide=channel==='valley'?id.slice(7) as GuideId:undefined;
    if(recorded)this.stopReading();else this.readLine(rows.join(' '),ends[0]/.76);
    if(plate)plate.style.display='';
    const partsByRow=dialogueRows(id,rows,channel);
    let page=0,pageStart=0;
    this.rows = partsByRow.map(({text,speaker}, index) => {
      if(index-pageStart>=PAGE || (index>0 && (id==='night.start.1' || id.startsWith('v.') || id.startsWith('winter.') || id.startsWith('story.reunion') || partsByRow[index-1].speaker!==speaker))){page++;pageStart=index;}
      const row = document.createElement('span');
      row.className = 'cc-subtitles-line';
      const parts = text.split(/\s+/).filter(Boolean);
      const weights = parts.map(part => part.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5);
      const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
      const start = starts[index] ?? 0, span = Math.max(0.3, (ends[index] ?? start + 2) - start);
      let walked = 0;
      const words = parts.map((part, at) => {
        const word = document.createElement('span');
        word.className = 'cc-subtitles-word';
        word.textContent = part;
        if (at === parts.length - 1) word.dataset.rhyme = 'true';
        const time = start + span * (walked / total) * 0.94;
        walked += weights[at];
        row.append(word);
        if (at < parts.length - 1) row.append(document.createTextNode(' '));
        return { element: word, at: time, said: false };
      });
      return { speaker,page,element: row, at: start, on: false, shown: true, words };
    });
    caption.replaceChildren(...this.rows.map(row => row.element));
    this.setTime(0);
    this.setVisible(true);
  }

  /** Seconds into the line: show rows and ink words that have been reached, a couplet at a time. */
  setTime(seconds: number): void {
    let current = 0;
    this.rows.forEach((row, index) => { if (seconds >= row.at) current = index; });
    const active=this.rows[current];
    if(!active)return;
    const page=active.page;
    const speaking=this.guide||active.speaker;
    if(this.root&&this.root.dataset.speaker!==speaking){
      this.root.dataset.speaker=speaking;
      const name=this.root.querySelector('[data-voice-name]');
      if(name)name.textContent=this.guide?villagers[this.guide]:names[active.speaker];
    }
    this.rows.forEach((row, index) => {
      const shown = row.page===page;
      if (shown !== row.shown) { row.shown = shown; row.element.hidden = !shown; }
    });
    for (const row of this.rows) {
      const on = seconds >= row.at;
      if (on !== row.on) { row.on = on; row.element.dataset.on = String(on); }
      for (const word of row.words) {
        const said = seconds >= word.at;
        if (said !== word.said) { word.said = said; word.element.dataset.said = String(said); }
      }
    }
  }

  clear(): void { this.stopReading();this.setVisible(false); }

  private setVisible(visible: boolean): void {
    if (visible === this.visible || !this.root) return;
    this.visible = visible;
    this.root.dataset.visible = String(visible);
  }
}
