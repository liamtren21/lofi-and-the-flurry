import {legendSeconds} from '../game/valley-combat.js';
import {PAD_NAMES} from './pad-names.js';
import {actions,minis} from './valley-guide.js';
import {lesson,villagers} from './valley-lessons.js';
import type {ValleyQuest} from '../game/valley-quest.js';
import { attacks } from '../game/delivery.js';
import type { CrewInput } from '../input/crew-input.js';
import { tunes,tuneHelp } from '../game/winter-squad.js';
import * as ENGINE from '@gnsx/genesys.js';
import { MotionScreen } from './motion-screen.js';
import { RescueGuide } from '../game/rescue-guide.js';
import type { GoalRow, MapIcon } from '../game/hour-goal.js';
import type { MapGoal } from './night-map.js';
import { CROWS, GLOAM } from '../config.js';
import { Navigation } from './navigation.js';
import type { NightWorld } from '../game/night-world.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import { PAUSE_ICON, SOUND_OFF_ICON, SOUND_ON_ICON } from './icons.js';
import { HOURS } from '../story/hours.js';
import { baseOptions, finder, replay, restartAnimations } from './ui-parts.js';
import type { PadFamily } from './pad-names.js';
import { glyphs, PROMPT_ORDER, promptKey, type Prompt, type PromptLine, type PromptSlot } from './prompts.js';

interface HudOptions extends ENGINE.BaseUIComponentOptions {
  muted?: boolean;
  onToggleSound?: (muted: boolean) => void;
  onPause?: () => void;
  onEndHour?: () => void;
}

/** A foe for the battle bar: what is left of it (0..1), its phases (diamonds; 0 none), the Wicks it holds and how far the oldest has struggled, what it is doing, and whether it is burning now. */
export interface Foe { name: string; health: number; phases: number; captives: number; struggle: number; status: string; hot: boolean }

/** Which controls the action badges name. */
export type ControlKind = 'mouse' | 'keys' | 'pad' | 'touch';
/** Down to this many lit Kottar, the crew's count beats red (the crew is the Keeper's life). */
const CREW_LOW = 5;

/** A point on the dial's arc: centre (100, 112), radius 72, from the hour's start at the left to the bell at the right. */
const arcPoint = (progress: number): { x: number; y: number } => {
  const angle = Math.PI * (1 - Math.max(0, Math.min(1, progress)));
  return { x: 100 + Math.cos(angle) * 72, y: 112 - Math.sin(angle) * 72 };
};

/**
 * The night's HUD (Oct 11 2026 pass, Ricardo: it "feels cluttered and busy and not well organized"): the moon dial with
 * the counts under it (top left), the map with sound and pause (top right) and the hour's goal right
 * under it (each of the hour's goals a row of its own), and in the middle of the view, only when something asks for a
 * press, one prompt with the keys to press (`prompts.ts`). No standing key legend: touch has its own buttons, and the
 * pause lists every control (Oct 11 2026, Ricardo: the actions' corner "only needed on touch devices").
 */
export class Hud extends MotionScreen<HudOptions> {
  private bindings?:CrewInput;
  private lastNote=-1;
  private lastRoute:NightWorld['route']|undefined;
  private squadLabel:HTMLElement|null=null;
  private readonly rescueGuide = new RescueGuide();
  private prompt: HTMLElement | null = null;
  private promptMain: HTMLElement | null = null;
  private promptExtra: HTMLElement | null = null;
  private readonly prompts = new Map<PromptSlot, Prompt>();
  private promptShown = '';
  private promptTaps = false;
  private promptSlot: PromptSlot | null = null;
  private goalRows: HTMLElement | null = null;
  private rowsShown = '';
  private navigation: Navigation | null = null;
  private navigationActive = false;
  private dial: HTMLElement | null = null;
  private night: HTMLElement | null = null;
  private time: HTMLElement | null = null;
  private moon: SVGGElement | null = null;
  private done: SVGPathElement | null = null;
  private crew: HTMLElement | null = null;
  private count: HTMLElement | null = null;
  private sub: HTMLElement | null = null;
  private keepsakes: HTMLElement | null = null;
  /** "−N" rising off the crew's count as Kottar go out. */
  private loss: HTMLElement | null = null;
  private keepsakeCount: HTMLElement | null = null;
  private keepsakeTotal: HTMLElement | null = null;
  private mission: HTMLElement | null = null;
  private missionTitle: HTMLElement | null = null;
  private missionText: HTMLElement | null = null;
  private goalProgress: HTMLElement | null = null;
  private goalBar: HTMLElement | null = null;
  private goalCount: HTMLElement | null = null;
  private sound: ENGINE.Button | null = null;
  private muted = false;
  private foe: HTMLElement | null = null;
  private foeLag: HTMLElement | null = null;
  private announcer: HTMLElement | null = null;
  private announceTitle: HTMLElement | null = null;
  private announceKicker: HTMLElement | null = null;
  private announceIcon: HTMLElement | null = null;
  private foeName: HTMLElement | null = null;
  private foeFill: HTMLElement | null = null;
  private foePips: HTMLElement | null = null;
  private foeStatus: HTMLElement | null = null;
  private foeCaptives: HTMLElement | null = null;
  private foeWicks: HTMLElement | null = null;
  private foeStruggle: HTMLElement | null = null;
  private readonly foeShown = { visible: false, name: '', health: -1, phases: -1, captives: -1, struggle: -1, status: '', hot: false };
  private shown = { count: -1, sub: -1, time: '', moon: -1, urgent: false, keepsakes: -1, keepsakeTotal: -1, night: -1, low: false, missionTitle: '', missionText: '', missionUrgent: false, missionDone: false, controls: '', goalDone: -1, goalTotal: -1, percent: -1 };

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/hud.html', stylesPath: '@project/assets/ui/candle/hud.css' };
  }

  protected override getDefaultOptions(): Required<HudOptions> {
    return { ...baseOptions(), muted: false, onToggleSound: () => undefined, onPause: () => undefined, onEndHour: () => undefined };
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override cacheElements(): void {
    const q = finder(() => this.layout);
    this.prompt = q('[data-hud-prompt]'); this.promptMain = q('[data-hud-prompt-main]'); this.promptExtra = q('[data-hud-prompt-extra]');
    this.squadLabel=q('[data-squad]');
    const globe=this.squadLabel?.querySelector<HTMLElement>('.music-key');
    if(globe){
      globe.setAttribute('role','button');
      globe.setAttribute('aria-label','Hold Space to play the kalimba');
      let pointer:number|null=null;
      globe.addEventListener('pointerdown',e=>{
        if(!this.bindings || pointer!==null || e.button!==0)return;
        e.preventDefault();
        pointer=e.pointerId;
        globe.setPointerCapture(pointer);
        this.bindings.hudRing=true;
      });
      const release=(e:PointerEvent)=>{
        if(pointer!==e.pointerId)return;
        pointer=null;
        if(this.bindings)this.bindings.hudRing=false;
      };
      globe.addEventListener('pointerup',release);
      globe.addEventListener('pointercancel',release);
      globe.addEventListener('lostpointercapture',release);
    }
    if(this.squadLabel){
      const row=document.createElement('div');row.className='vf-energy';row.hidden=true;
      const btn=document.createElement('button');
      btn.type='button';btn.dataset.order='legend';
      btn.title='Hits, rescues and jobs charge the team. Awaken for 15 seconds at 100%.';
      row.append(btn);
      this.squadLabel.querySelector('.hat-row')?.after(row);
    }
    this.squadLabel?.querySelectorAll<HTMLElement>('[data-order]').forEach(button=>{
      button.setAttribute('role','button');
      button.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')this.bindings?.touchOrder();});
      button.addEventListener('click',()=>this.bindings?.squadAction(button.dataset.order!));
    });
    this.goalRows = q('[data-hud-goal-rows]');
    // (A prompt that does what it says when tapped: the hour's end, on touch above all.)
    this.prompt?.addEventListener('click', () => { if (this.promptTaps) this.options.onEndHour(); });
    this.dial = q('[data-hud-clock]'); this.night = q('[data-hud-night]'); this.time = q('[data-hud-time]');
    this.moon = q<SVGGElement>('[data-hud-moon]'); this.done = q<SVGPathElement>('[data-hud-done]');
    this.crew = q('[data-hud-crew]'); this.count = q('[data-hud-count]'); this.sub = q('[data-hud-sub]');
    this.loss = q('[data-hud-loss]');
    this.keepsakes = q('[data-hud-keepsakes]'); this.keepsakeCount = q('[data-hud-keepsake-count]'); this.keepsakeTotal = q('[data-hud-keepsake-total]');
    this.mission = q('[data-hud-mission]'); this.missionTitle = q('[data-hud-mission-title]'); this.missionText = q('[data-hud-mission-text]');
    this.goalProgress = q('[data-hud-goal-progress]'); this.goalBar = q('[data-hud-goal-bar]'); this.goalCount = q('[data-hud-goal-count]');
    this.foe = q('[data-hud-foe]'); this.foeName = q('[data-hud-foe-name]'); this.foeFill = q('[data-hud-foe-fill]'); this.foePips = q('[data-hud-foe-pips]');
    this.foeLag = q('[data-hud-foe-lag]');
    this.announcer = q('[data-hud-announce]'); this.announceTitle = q('[data-hud-announce-title]'); this.announceKicker = q('[data-hud-announce-kicker]'); this.announceIcon = q('[data-hud-announce-icon]');
    // (Over or cut off: a cutscene hiding the HUD cancels the animation, and shown again it would have played the whole
    // banner a second time after the scene: Oct 13 2026, THE SNUFFER after every blaze scene.)
    const settleAnnounce = (event: AnimationEvent): void => {
      if (event.target !== this.announcer) return;
      // (Not when `announce` restarted it: the old run is cancelled while the new one plays on.)
      if (event.type === 'animationcancel' && this.announcer?.getAnimations().length) return;
      if (this.announcer) this.announcer.hidden = true;
      if (this.mission) delete this.mission.dataset.hushed;
    };
    this.announcer?.addEventListener('animationend', settleAnnounce);
    this.announcer?.addEventListener('animationcancel', settleAnnounce);
    this.foeStatus = q('[data-hud-foe-status]'); this.foeCaptives = q('[data-hud-foe-captives]'); this.foeWicks = q('[data-hud-foe-wicks]'); this.foeStruggle = q('[data-hud-foe-struggle]');
  }

  /** Sound switched elsewhere (the pause, the title): the speaker follows. */
  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.layout?.querySelector('[data-hud-corner]')?.setAttribute('data-muted', String(muted));
    this.sound?.setIcon(muted ? SOUND_OFF_ICON : SOUND_ON_ICON);
  }

  protected override async onInitialize(): Promise<void> {
    const corner = this.layout?.querySelector('[data-hud-corner]');
    if (!corner) return;
    this.muted = this.options.muted;
    corner.setAttribute('data-muted', String(this.muted));
    this.sound = await this.mountChild(ENGINE.Button, {
      ...ENGINE.Button.presets.secondarySmall, label: '', icon: this.muted ? SOUND_OFF_ICON : SOUND_ON_ICON,
      onClick: () => { this.setMuted(!this.muted); this.options.onToggleSound(this.muted); },
    }, corner);
    await this.mountChild(ENGINE.Button, { ...ENGINE.Button.presets.secondarySmall, label: '', icon: PAUSE_ICON, onClick: () => this.options.onPause() }, corner);
    corner.querySelectorAll('button')[0]?.setAttribute('aria-label', 'Sound');
    corner.querySelectorAll('button')[1]?.setAttribute('aria-label', 'Pause');
    const navigation = this.layout?.querySelector('[data-hud-navigation]');
    if (navigation) {
      this.navigation = await this.mountChild(Navigation, {}, navigation);
      this.navigation.bindMission(this.mission);
    }
  }

  updateNavigation(world: NightWorld, view: FollowCamera, active: boolean, pointer: { x: number; y: number; valid: boolean } | null = null,input?:CrewInput): void {
    this.bindings=input;
    if (active !== this.navigationActive) {
      this.navigationActive = active;
      if (active) this.navigation?.show(); else { this.navigation?.hide(); this.navigation?.hideLabels(); }
    }
    if (active) this.navigation?.update(world, view, pointer);
    const label=this.squadLabel;
    if(label){
      label.hidden=!active||!world.clock.running;
      if(!label.hidden){
        const s=world.squad,crew=world.crew,role=crew.selected,route=world.route;
        if(this.lastRoute!==route){this.lastNote=-1;this.lastRoute=route;}
        const learned=world.melody.notes;
        if(this.lastNote!==learned&&learned>0){
          route.say(tunes[learned]+' · '+tuneHelp[learned]);
          route.hintTime=5;
          if(this.lastNote>=0)route.cheer=1.4;
        }
        this.lastNote=learned;
        const counts=[0,0,0,0],p=world.keeper;
        let n=0;
        for(const k of crew.followers)if(k.availableForOrder&&Math.hypot(k.x-p.x,k.z-p.z)<3.2){counts[k.role]++;n++;}
        const keys=input?.controls!=='touch'&&input?.controls!=='pad';
        if(label.dataset.device!==input?.controls)label.dataset.device=input?.controls??'mouse';
        const hats=label.querySelectorAll<HTMLElement>('.hat-row i');
        hats.forEach((hat,i)=>{
          const title=(world.valley?minis[i]:attacks[i].name)+' · '+counts[i]+' ready';
          if(hat.title!==title){hat.title=title;hat.setAttribute('aria-label',title);}
          const text=String(counts[i]);
          const key=keys?String(i+1):'';if(hat.dataset.key!==key)hat.dataset.key=key;
          if(hat.textContent!==text)hat.textContent=text;
          hat.classList.toggle('empty',!counts[i]);
        });
        const order=(action:string)=>label.querySelector<HTMLElement>('[data-order="'+action+'"]')!;
        const m=world.valley?.mystic;
        const energy=label.querySelector<HTMLElement>('.vf-energy')!;
        energy.hidden=!m;
        if(m){
          const b=order('legend'),active=m.legend>0;
          const pct=active?Math.ceil(m.legend/legendSeconds*100):m.charge;
          const key=keys?'Q':input?.controls==='pad'?PAD_NAMES[input.padFamily].north:'';
          const text=active?'Sui Legend · '+Math.ceil(m.legend)+'s':
            m.ready?(key?key+' · ':'')+'Awaken':'Mystic · '+pct+'%';
          if(b.textContent!==text)b.textContent=text;
          if(b.style.getPropertyValue('--pct')!==pct+'%')b.style.setProperty('--pct',pct+'%');
          b.classList.toggle('ready',m.ready);
          b.classList.toggle('active',active);
        }
        const home=order('home');
        home.hidden=!s.tune;
        const homeLabel=keys?'H · Home':'Home';
        if(home.textContent!==homeLabel)home.textContent=homeLabel;
        const knot=order('knot');
        if(knot.textContent!==(keys?'V · Knot':'Knot'))knot.textContent=keys?'V · Knot':'Knot';
        knot.hidden=world.valley?true:!(route.active&&route.hour===5&&route.progress>=2&&!route.escort);
        const globe=label.querySelector<HTMLElement>('.music-key')!;
        const seconds=Math.ceil(s.rest);
        const caption=s.tune&&seconds?'Wait '+seconds+'s':s.winding?'Hold '+Math.floor(s.winding*100)+'%':'';
        const timing=globe.querySelector('small')!;
        if(timing.textContent!==caption)timing.textContent=caption;
        globe.classList.toggle('playing',p.ringing);
        if(label.dataset.tune!==String(s.tune))label.dataset.tune=String(s.tune);
        if(label.dataset.keys!==String(keys))label.dataset.keys=String(keys);
        order('rush').classList.toggle('resting',s.rushRest>0);
        const fill=s.tune&&s.rest?1-s.rest/10:s.winding;
        const angle=Math.round(fill*360)+'deg';
        if(globe.style.getPropertyValue('--wind')!==angle)globe.style.setProperty('--wind',angle);
        globe.classList.toggle('waiting',!!s.tune&&s.rest>0);
        const rush=s.rushRest>0?'Rush · '+Math.ceil(s.rushRest)+'s':'Rush · '+(n<3?n+'/3':n);
        const line=rush+(s.march>0?' · Gifts +45% '+Math.ceil(s.march)+'s':'');
        const song=tunes[s.tune]+(!s.tune?' · Free':'')+(s.tune&&seconds?' · '+seconds+'s':'');
        const detail=route.assistLabel?route.assistLabel:role<0?(keys?'1–4  Roles · All':'All Kottar'):(counts[role]?attacks[role].name+' · '+attacks[role].damage:'None nearby')+(keys?' · 0 All':' · All');
        const hint=['Blue → Red · Shatter ice','Green → Red · Blast','Blue → Gold · Spread frost','Green → Gold · Spread briars'][role];
        const tip=s.charge>.12?'Power '+Math.round(s.charge*100)+'%':route.hintTime>0?route.tip:
          route.active?route.task:hint||(s.tune?tuneHelp[s.tune]:world.clock.night===1&&!world.pumpkins.delivered?(keys?'Click a gift · Hold Space to call':'Pick a gift · Hold globe to call'):'');
        const road=world.pumpkins.list.filter(g=>g.state==='carried'||g.state==='delivering');
        const returning=crew.wicks.filter(k=>k.returningGift).length;
        const status=label.querySelector<HTMLElement>('.gift-status')!;
        const info=road.length?'🎁 '+road.length+' → Village Tree':returning?'✓ Delivered · '+returning+' returning':'';
        if(status.textContent!==info)status.textContent=info;
        const next=world.valley?[song,s.march>0?rush+' · Haul +45% '+Math.ceil(s.march)+'s':rush,role<0?'All Minis':minis[role]+' · '+counts[role],route.hintTime>0?route.tip:s.tune?tuneHelp[s.tune]:''].join('\n'):song+'\n'+line+'\n'+detail+'\n'+tip;
        if(this.dial)this.dial.classList.toggle('time-held',route.active);
        if(label.dataset.lines!==next){
          label.dataset.lines=next;
          const rows=next.split('\n');
          label.dataset.role=String(role);
          Array.from(label.children).slice(0,4).forEach((cell,i)=>cell.textContent=rows[i]??'');
        }
      }
    }
    this.updateRescue(world, view, active);
  }

  /**
   * Offered only at Old Jack after the goal: the hour's end as the prompt in the middle of the view (tap it on touch).
   * Pressed, it counts down; press again or step away to keep exploring.
   */
  setEndHour(available: boolean, pending: boolean, outside: number): void {
    if (!available) { this.setPrompt('end', null); return; }
    const out = outside > 0 ? { text: `${outside} ${outside === 1 ? 'Kottar is' : 'Kottar are'} still out in the woods` } : null;
    this.setPrompt('end', pending
      ? { main: { action: 'endHour', text: 'to keep exploring' }, extra: out, tap: true }
      : { main: { action: 'endHour', text: 'to end the hour' }, extra: out, tap: true });
  }

  /** A Wick carried off (by the Gloam or a spiderling): what to do, how long is left, and which way, as the middle prompt. */
  private updateRescue(world: NightWorld, view: FollowCamera, active: boolean): void {
    const local=active&&world.route.locals.find(a=>a.bag.length);
    if(local){
      this.setPrompt('rescue',{main:{text:local.kind+' · play nearby or throw to rescue '+local.bag.length},extra:{text:Math.ceil(local.time)+'s'}});
      return;
    }
    const target = active ? this.rescueGuide.update(world) : null;
    if (!target) { this.setPrompt('rescue', null); return; }
    const dx = target.x - world.keeper.x, dz = target.z - world.keeper.z, distance = Math.sqrt(dx * dx + dz * dz);
    const seconds = Math.ceil(target.seconds), metres = Math.ceil(distance), brood = target.kind === 'brood', crow = target.kind === 'crow';
    const far = distance > (crow ? CROWS.carry.hear : GLOAM.carry.hear);
    const c = Math.cos(view.yaw), s = Math.sin(view.yaw);
    const arrow = Math.round(Math.atan2(dx * c - dz * s, -(dx * s + dz * c)) * 180 / Math.PI);
    const left = { text: `${seconds}s to win it back · ${metres} m` };
    this.setPrompt('rescue', brood ? { main: { text: 'Run to the spider to free your Kottar', arrow }, extra: left }
      : far ? { main: { text: crow ? 'After that crow!' : 'Get closer to Nystan', arrow }, extra: left }
      : { main: { action: 'call', hold: true, text: 'to free your Kottar' }, extra: left });
  }

  /**
   * Ask for a press in the middle of the view (null withdraws it). Each asker has its own slot; the most urgent shown
   * (`PROMPT_ORDER`). Cheap to call every frame: it redraws only when what shows changes.
   */
  valleyHelp(q:ValleyQuest,input:CrewInput,visible:boolean){
    this.prompt?.toggleAttribute('data-playing-kalimba',q.w.keeper.ringing&&input.controls!=='touch');
    // Keep the crest unobstructed without suppressing timed warnings or rescue cues.
    if(q.mystic?.legend>legendSeconds-2.05 && q.saved && !q.warning &&
       q.id!=='joint' && q.id!=='release' && !q.w.crew.wicks?.some(c=>c.state==='snuffed')){
      this.setPrompt('lesson',null);
      return;
    }
    const info=lesson(q,actions(input.controls,input.padFamily));
    if(this.prompt&&this.prompt.dataset.guide!==info.face)this.prompt.dataset.guide=info.face;
    const role=String(info.role+1);
    if(this.squadLabel&&this.squadLabel.dataset.valley!==role)this.squadLabel.dataset.valley=role;
    this.setPrompt('lesson',visible?{main:{text:info.line},extra:{text:villagers[info.face]+' · '+q.title}}:null);
  }

  setPrompt(slot: PromptSlot, prompt: Prompt | null): void {
    if (prompt) this.prompts.set(slot, prompt); else this.prompts.delete(slot);
    this.drawPrompt();
  }

  /**
   * Withdraw every prompt: leaving the night, nothing it asked for stays (a fight's "Roll now!" quit to the title stood
   * over the opening replayed from there: the night's feed that withdraws it had stopped).
   */
  clearPrompts(): void { this.prompts.clear(); this.drawPrompt(); }

  private drawPrompt(): void {
    const kind = (this.shown.controls || 'mouse') as ControlKind;
    let prompt: Prompt | null = null, from: PromptSlot | null = null;
    for (const slot of PROMPT_ORDER) { const p = this.prompts.get(slot); if (p) { prompt = p; from = slot; break; } }
    const key = promptKey(prompt, kind, this.padFamily);
    if (key === this.promptShown) return;
    this.promptShown = key;
    const root = this.prompt;
    if (!root || !this.promptMain || !this.promptExtra) return;
    root.hidden = !prompt;
    if (!prompt) this.promptSlot = null;
    this.promptTaps = !!prompt?.tap;
    root.dataset.tap = String(this.promptTaps);
    root.dataset.urgent = String(!!prompt?.urgent);
    if (!prompt) return;
    this.fillLine(this.promptMain, prompt.main, kind);
    this.promptExtra.hidden = !prompt.extra;
    if (prompt.extra) this.fillLine(this.promptExtra, prompt.extra, kind);
    // (It fades in when it appears or another asker takes over, not when its own words change: "Roll out of its way"
    // turning to "Roll now!" must not blink out at the moment that matters.)
    if (from !== this.promptSlot) this.restart(root, 'fresh');
    this.promptSlot = from;
  }

  /** One prompt line: an arrow, "Hold", the keys as engraved tags, then the words (all as text: never markup). */
  private fillLine(element: HTMLElement, line: PromptLine, kind: ControlKind): void {
    const parts: Node[] = [];
    if (line.arrow !== undefined) {
      const arrow = document.createElement('span'); arrow.className = 'cc-prompt-arrow'; arrow.textContent = '↑'; arrow.style.transform = `rotate(${line.arrow}deg)`;
      parts.push(arrow);
    }
    if (line.action) {
      if (line.hold) { const hold = document.createElement('span'); hold.className = 'cc-prompt-hold'; hold.textContent = 'Hold'; parts.push(hold); }
      for (const glyph of glyphs(line.action, kind, this.padFamily)) {
        const tag = document.createElement('kbd'); tag.className = 'cc-prompt-key'; tag.dataset.kind = glyph.kind; tag.textContent = glyph.label; parts.push(tag);
      }
    }
    const words = document.createElement('span'); words.className = 'cc-prompt-text'; words.textContent = line.text; parts.push(words);
    element.replaceChildren(...parts);
  }

  /**
   * The hour's goals as rows of their own (null, or one: the single goal line above shows instead), each with its count
   * and a thin line of progress; one done is ticked and glows, the rest stay as they are. Rebuilt only when what they say
   * changes (it is called every frame); a row that just got done bumps.
   */
  setGoalRows(rows: readonly GoalRow[] | null): void {
    const list = this.goalRows, shown = rows && rows.length > 1 ? rows : null;
    const key = shown ? shown.map(row => `${row.text}|${Math.min(row.have, row.need)}|${row.need}|${row.lead ? 1 : 0}|${row.done}`).join('/') : '';
    if (key === this.rowsShown || !list) return;
    const before = this.rowsShown.split('/');
    this.rowsShown = key;
    list.hidden = !shown;
    if (this.mission) this.mission.dataset.rows = String(!!shown);
    if (!shown) { list.replaceChildren(); return; }
    // (The one the map and the outline lead to: the first still open, unless a later row leads while it waits.)
    const leads = shown.findIndex(row => row.lead && !row.done);
    let current = false;
    list.replaceChildren(...shown.map((row, index) => {
      const item = document.createElement('li'), text = document.createElement('span'), meter = document.createElement('span'), bar = document.createElement('i'), count = document.createElement('b');
      item.className = 'cc-goal-row'; item.dataset.done = String(row.done);
      if (!row.done && !current && (leads < 0 || index === leads)) { current = true; item.dataset.current = 'true'; }
      text.className = 'cc-goal-row-text'; text.textContent = row.text;
      const icons: [RegExp,string][] = [
        [/sleigh|cart|runner/i,'sleigh'], [/wool|wrap|knot|yarn|well/i,'yarn'],
        [/bell|chime/i,'bell'], [/gift|parcel/i,'gift'], [/light|lamp|lantern/i,'lamp'],
        [/music|song|note|play|carol/i,'note'], [/fir|tree|path/i,'fir'], [/help|save|rescue|free/i,'heart'],
      ];
      item.dataset.art = icons.find(([pattern])=>pattern.test(row.text))?.[1] ?? 'star';
      meter.className = 'cc-goal-row-meter';
      bar.style.setProperty('--done', `${Math.round(Math.min(1, row.need > 0 ? row.have / row.need : row.done ? 1 : 0) * 100)}%`);
      count.textContent = row.need > 0 ? `${Math.min(row.have, row.need)} / ${row.need}` : row.done ? 'Done' : '';
      meter.append(bar, count);
      item.append(text, meter);
      if (row.done && before[index] && !before[index].endsWith('|true')) item.dataset.bump = 'true';
      return item;
    }));
  }

  /** The hour's goal on the map (its pins show `icon`), or null once it is done (the map leads home); `also` the hour's other goal. */
  setGoals(marks: readonly MapGoal[] | null, icon: MapIcon = 'lantern', also: readonly MapGoal[] | null = null): void { this.navigation?.setGoals(marks, icon, also); }

  /** A new hour: its first crew count is no loss (a retried hour starts smaller than the last one ended). */
  resetCrew(): void { this.shown.sub = -1; }

  /**
   * The crew, the Keeper's life: how many follow you, out of every lit Wick in the woods and those waiting at home; a
   * loss shakes it red with "−N", and down to `CREW_LOW` lit it beats.
   */
  setCrew(total: number, following: number, waiting: number): void {
    if (following !== this.shown.count && this.count && this.crew) {
      const grew = this.shown.count >= 0 && following > this.shown.count;
      this.shown.count = following; this.count.textContent = String(following);
      if (grew) this.restart(this.crew, 'bump');
    }
    // (Every frame: numbers compared first, the words built only when they change.)
    const sub = total + waiting;
    if (sub !== this.shown.sub && this.sub) {
      // (Fewer than before: Wicks gone out. The crew is the Keeper's life, so it shows like a blow taken.)
      if (this.shown.sub > sub && this.shown.sub >= 0 && this.crew && this.loss) { this.loss.textContent = `\u2212${this.shown.sub - sub}`; this.restart(this.crew, 'hurt'); }
      this.shown.sub = sub; this.sub.textContent = `/ ${sub}`;
    }
    const low = total > 0 && total <= CREW_LOW;
    if (low !== this.shown.low && this.crew) { this.shown.low = low; this.crew.dataset.low = String(low); }
  }

  /** The hour: the moon rides the dial from its start to the bell; the last stretch glows red once the warning bell has tolled. */
  setClock(night: number, label: string, progress: number, urgent: boolean): void {
    // The five hours of Halloween night; past the win, another Halloween's last hour.
    if (night !== this.shown.night && this.night) { this.shown.night = night; this.night.textContent = night <= HOURS ? `WATER` : 'CHRISTMAS'; }
    if (label !== this.shown.time && this.time) { this.shown.time = label; this.time.textContent = label; }
    const step = Math.round(progress * 400) / 400;
    if (step !== this.shown.moon) {
      this.shown.moon = step;
      const { x, y } = arcPoint(step);
      this.moon?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      this.done?.setAttribute('d', `M28 112 A72 72 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    if (urgent !== this.shown.urgent && this.dial) { this.shown.urgent = urgent; this.dial.dataset.urgent = String(urgent); }
  }

  /** A boss fight is on (on a portrait phone the goal card gives its room to the battle bar). */
  setBattle(on: boolean): void {
    if (on === this.battle) return;
    this.battle = on;
    const root = this.layout?.querySelector('[data-hud]') as HTMLElement | null;
    if (root) root.dataset.battle = String(on);
  }
  private battle = false;

  /** Keepsakes in Ingrid's sticker book, out of all the village lost (they stay found for good). */
  setKeepsakes(found: number, total: number): void {
    if (found !== this.shown.keepsakes && this.keepsakeCount && this.keepsakes) {
      const grew = this.shown.keepsakes >= 0 && found > this.shown.keepsakes;
      this.shown.keepsakes = found; this.keepsakeCount.textContent = String(found);
      if (grew) this.restart(this.keepsakes, 'bump');
    }
    if (total !== this.shown.keepsakeTotal && this.keepsakeTotal) { this.shown.keepsakeTotal = total; this.keepsakeTotal.textContent = `/ ${total}`; }
  }

  /**
   * The hour's goal: a kicker and one line; `urgent` when the bell is close, `done` (gold) once the goal
   * is met. A new goal pulses once.
   */
  setMission(title: string, text: string, urgent = false, done = false): void {
    const shown = this.shown;
    if (title === shown.missionTitle && text === shown.missionText && urgent === shown.missionUrgent && done === shown.missionDone) return;
    const changed = title !== shown.missionTitle || text !== shown.missionText;
    shown.missionTitle = title; shown.missionText = text; shown.missionUrgent = urgent; shown.missionDone = done;
    // Only the flags may have changed: the words are left alone then.
    if (this.missionTitle && this.missionTitle.textContent !== title) this.missionTitle.textContent = title;
    if (this.missionText && this.missionText.textContent !== text) this.missionText.textContent = text;
    if (this.mission) { this.mission.dataset.urgent = String(urgent); this.mission.dataset.done = String(done); if (changed) this.restart(this.mission, 'bump'); }
  }

  /** The goal's progress bar (`total` 0 hides it). */
  setGoalProgress(done: number, total: number): void {
    if (done === this.shown.goalDone && total === this.shown.goalTotal) return;
    this.shown.goalDone = done; this.shown.goalTotal = total;
    const none = total <= 0;
    if (this.goalProgress && this.goalProgress.hidden !== none) this.goalProgress.hidden = none;
    if (none) return;
    // Counts that move the bar by less than a percent (or past the total) leave it and the words as they are.
    const percent = Math.round(Math.min(1, done / total) * 100), count = `${Math.min(done, total)} / ${total}`;
    if (percent !== this.shown.percent) { this.shown.percent = percent; this.goalBar?.style.setProperty('--done', `${percent}%`); }
    if (this.goalCount && this.goalCount.textContent !== count) this.goalCount.textContent = count;
  }

  /** The battle bar (null hides it). Each part is written only when it changes (it is called every frame). */
  setFoe(foe: Foe | null): void {
    const shown = this.foeShown, visible = !!foe;
    if (visible !== shown.visible) { shown.visible = visible; if (this.foe) this.foe.hidden = !visible; }
    if (!foe) return;
    if (foe.name !== shown.name) { shown.name = foe.name; if (this.foeName) this.foeName.textContent = foe.name; }
    const health = Math.round(foe.health * 200) / 200;
    if (health !== shown.health) {
      shown.health = health;
      if (this.foeFill) this.foeFill.style.transform = `scaleX(${health})`;
      if (this.foeLag) this.foeLag.style.transform = `scaleX(${health})`;
    }
    if (foe.phases !== shown.phases) {
      shown.phases = foe.phases;
      if (this.foePips) {
        this.foePips.replaceChildren();
        for (let i = 1; i < foe.phases; i++) { const pip = document.createElement('i'); pip.style.left = `${(i / foe.phases) * 100}%`; this.foePips.appendChild(pip); }
      }
    }
    if (foe.status !== shown.status) { shown.status = foe.status; if (this.foeStatus) this.foeStatus.textContent = foe.status; }
    if (foe.hot !== shown.hot) { shown.hot = foe.hot; this.foe?.setAttribute('data-hot', String(foe.hot)); }
    if (foe.captives !== shown.captives) {
      shown.captives = foe.captives;
      if (this.foeCaptives) this.foeCaptives.hidden = foe.captives === 0;
      if (this.foeWicks) {
        this.foeWicks.replaceChildren();
        for (let i = 0; i < foe.captives; i++) { const wick = document.createElement('span'); wick.className = 'cc-art-icon cc-art-wick'; this.foeWicks.appendChild(wick); }
      }
    }
    const struggle = Math.round(foe.struggle * 50) / 50;
    if (struggle !== shown.struggle) { shown.struggle = struggle; if (this.foeStruggle) this.foeStruggle.style.transform = `scaleX(${struggle})`; }
  }

  /**
   * A name across the view: the foe's the moment the battle begins (`foe`), the victory on a dark band (`victory`), or a
   * keepsake found, its sticker over its name (`keepsake`).
   * It fades in, holds and fades away of itself.
   */
  announce(title: string, subtitle: string, kind: 'foe' | 'victory' | 'keepsake', icon = ''): void {
    const element = this.announcer;
    if (!element) return;
    // (A keepsake's sticker over its name: trusted markup, `KEEPSAKE_ART`.)
    if (this.announceIcon) { this.announceIcon.innerHTML = icon; this.announceIcon.hidden = !icon; }
    if (this.announceTitle) this.announceTitle.textContent = title;
    if (this.announceKicker) this.announceKicker.textContent = subtitle;
    const wasShown = !element.hidden;
    element.dataset.kind = kind;
    element.hidden = false;
    // (A name across the view stands where the goal does: the goal steps back while it shows.)
    if (this.mission) { if (kind === 'keepsake') delete this.mission.dataset.hushed; else this.mission.dataset.hushed = 'true'; }
    // (Restart the animation if one is still showing.)
    if (wasShown) restartAnimations(element);
  }

  /** Spell the prompt's keys for what the player holds (a controller by its family's names). */
  setControls(kind: ControlKind, family: PadFamily = 'xbox'): void {
    if (kind === this.shown.controls && family === this.padFamily) return;
    this.shown.controls = kind; this.padFamily = family;
    // (The subtitles and the prompt make room for the touch buttons by it: `subtitles.css`, `hud.css`.)
    const root = this.layout?.querySelector('[data-hud]') as HTMLElement | null;
    if (root) root.dataset.controls = kind;
    this.drawPrompt();
  }
  private padFamily: PadFamily = 'xbox';

  /** Story captions teach the actions before the timed expedition HUD appears. */
  setPrologue(active: boolean): void {
    const root = this.layout?.querySelector('[data-hud]') as HTMLElement | null;
    if (root) root.dataset.prologue = String(active);
    this.navigation?.reset();
  }

  private restart(element: HTMLElement, flag: string): void {
    replay(element, flag);
  }

  protected override onDestroy(): void { this.sound = null; this.prompts.clear(); }
}

