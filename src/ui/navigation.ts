import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import { stamina, type Point } from '../game/delivery.js';
import type { NightWorld } from '../game/night-world.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import { ExpeditionGuide } from '../game/expedition-guide.js';
import { NightMap, type MapGoal, type MapIcon } from './night-map.js';
import { hourOf } from '../story/hours.js';
import { baseOptions } from './ui-parts.js';

/**
 * What a label shows is kept as numbers, so its text is only built when those change; whether it is shown, ready and
 * where it sits (`x`, `y` in tenths of a pixel) are kept the same way: every write to the page, even of the value
 * already there, makes the game loop's next size read recalculate style, so a frame that changes nothing writes nothing.
 */
interface WorkLabel {
  root: HTMLElement; count: HTMLElement; track: SVGCircleElement; fill: SVGCircleElement;
  labelKey: number; shown: boolean; ready: boolean; x: number; y: number; work: number;
}
/**
 * Something to work on near the Keeper: its place and the Wicks on it (`state`: for a sealed gate the hour its thorns
 * loosen). Its label is the count alone (Oct 11 2026, Ricardo: "We want to keep the 0/5 wicks. But not the sub header
 * below": "Light this lantern", "Burn the thorns" and the like are gone).
 */
interface WorkTarget { kind: number; x: number; z: number; height: number; d2: number; workers: number; required: number; state: number }

/**
 * What a label is on: a pumpkin, thorns, a lantern, a gate not yet loosened, the teacup to push, the teacup ferry, and
 * thorns or a ward held shut by a lane puzzle (a padlock alone: the puzzle's prompt says what it wants).
 */
const PUMPKIN = 0, BRAMBLE = 1, LANTERN = 2, SEALED = 3, CUP = 4, FERRY = 5, FERRY_SHUT = 6, HELD = 7;
/** What the map's pin shows for the guide's own suggestion (a Kottar to win back, the nearest job). */
const SUGGESTION_ICON: Readonly<Record<string, MapIcon>> = { rescue: 'crew', crew: 'crew', pumpkin: 'pumpkin', bramble: 'thorns', lantern: 'lantern', goal: 'lantern', home: 'lantern' };
/**
 * A job's medallion (Oct 12 2026, Ricardo: the "0/2 Wicks" text was too much text in the view: "rounded… with the number
 * and an icon and a ring that fills up when we get those wicks"): dark glass in a ring with one segment for each Wick
 * the job takes, lit as each arrives (one unbroken ring past `SEGMENTS`), the number it takes beside a Wick, and an
 * ember glow rising inside while the crew works it (kindling, burning). A gate not yet loosened shows a padlock, the
 * teacup at its mooring a teacup. Developer-authored markup only: the count goes in through `textContent`.
 */
const WORK_MARKUP = '<div class="cc-work"><span class="cc-work-heat"></span>'
  + '<svg class="cc-work-ring" viewBox="0 0 48 48" aria-hidden="true"><circle class="cc-work-track" cx="24" cy="24" r="21"/><circle class="cc-work-fill" cx="24" cy="24" r="21"/></svg>'
  + '<span class="cc-work-body"><span class="cc-art-icon cc-art-wick cc-work-icon"></span><span class="cc-gift-hats" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
  + '<svg class="cc-work-glyph cc-work-lock" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7.5V5.2a3 3 0 0 1 6 0v2.3" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3" y="7.2" width="10" height="7.3" rx="1.6" fill="currentColor"/></svg>'
  + '<svg class="cc-work-glyph cc-work-cup" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.6 5.6h10.2v1.6a5.1 5.1 0 0 1-10.2 0z" fill="currentColor"/><path d="M11.6 6.9a2.1 2.1 0 1 1 0 4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.2 14.3h12.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
  + '<span class="cc-work-count"></span></span></div>';
/** The ring's circumference (its radius 21 in a 48 box), the most Kottar it shows one by one, and the gap between them. */
const RING = 2 * Math.PI * 21, SEGMENTS = 12, SEGMENT_GAP = 2.4;

/** Labels appear on work within this many metres of the Keeper. */
const LABEL_RANGE = 12;

/**
 * The map (top right) and the work labels over what the crew can work on; they share the HUD's lifecycle, with no
 * global input listeners or timers. The map marks the hour's goals (`goals`, set by the Director) or else the guide's
 * suggestion, with the walk to it.
 */
export class Navigation extends ENGINE.BaseUIComponent<ENGINE.BaseUIComponentOptions> {
  readonly guide = new ExpeditionGuide();
  /** What the map marks gold this hour; empty: the guide's own suggestion. */
  readonly goals: MapGoal[] = [];
  /** What the goal's pins show; the hour's other goal (quieter pins: it is always a lane's lanterns) and theirs. */
  private icon: MapIcon = 'lantern';
  private readonly also: MapGoal[] = [];
  private map: NightMap | null = null;
  private drawnAt = -1;
  /** The last marks given were none (the hour's goal done: the walk home). */
  private goalsDone = false;
  private readonly suggestion: MapGoal = { x: 0, z: 0 };
  private readonly labels: WorkLabel[] = [];
  private readonly point = new THREE.Vector3();
  private readonly screen = new THREE.Vector2();
  private tick = -1;
  private mission: HTMLElement | null = null;
  private dimmed = false;
  bindMission(mission: HTMLElement | null): void { this.mission = mission; }
  private dimMission(on: boolean): void {
    if (this.dimmed === on) return;
    this.dimmed = on;
    this.mission?.toggleAttribute('data-parcel-hover', on);
  }
  private panels: HTMLElement[] = [];
  private excluded: DOMRect[] = [];
  private excludedDirty = true;
  private observer: ResizeObserver | null = null;
  private readonly markDirty = (): void => { this.excludedDirty = true; };
  /** Work within reach this frame, nearest first; the objects are kept and refilled so no frame allocates. */
  private readonly targets: WorkTarget[] = [];
  private targetCount = 0;
  private hovered = -1;
  private readonly careTags=new Map<number,HTMLElement>();
  private readonly careSlots:{x:number;y:number;tag:HTMLElement}[]=[];
  private readonly careLive = new Set<number>();
  private careOverMission=false;
  private rescueNotice?:HTMLElement;
  private interaction?:HTMLElement;
  private glow?:HTMLElement;
  private hintHalfWidth=0;
  private hoverRingY?:number;
  private rings=new Map<Point,HTMLElement>();
  private vitals(world:NightWorld,view:FollowCamera){
    const host=this.labels[0]?.root.parentElement,r=world.route;
    if(!host)return;
    const show=(p:Point,h:number,hp:number,max:number,boss=false)=>{
      if(hp<=0||hp>=max&&Math.hypot(world.keeper.x-p.x,world.keeper.z-p.z)>7)return;
      this.point.set(p.x,world.map.ground(p.x,p.z)+h,p.z);
      if(!view.toScreen(this.point,this.screen))return;
      const x=Math.round(this.screen.x),y=Math.round(this.screen.y)-18;
      if(x<0||x>view.viewportWidth||y<0||y>view.viewportHeight)return;
      let tag=this.rings.get(p);
      if(!tag){
        tag=document.createElement('div');
        tag.className='kt-vital'+(boss?' kt-guard':'');
        tag.setAttribute('aria-hidden','true');
        tag.innerHTML='<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="100"/></svg>';
        this.rings.set(p,tag);host.appendChild(tag);
      }
      tag.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';
      const missing=String(100-100*hp/max);
      if(tag.style.getPropertyValue('--missing')!==missing)tag.style.setProperty('--missing',missing);
      if(r.hint?.x===p.x&&r.hint.z===p.z)this.hoverRingY=y;
      this.visibleRings.add(p);
    };
    this.visibleRings.clear();
    this.hoverRingY=undefined;
    if(r.enabled&&!r.scene){
      if(!r.active){
        for(const a of r.locals)if(a.state!=='rest')show(a,a.lift+1.32,a.hp,stamina[a.kind]);
      }else if(r.hour!==1&&!r.escort&&!r.winding&&!r.pull&&!(r.hour===3&&r.progress>=4)){
        show(r.target,r.hour===2?3.9:r.hour===5&&r.progress<2?2.05:2.8,r.guard,r.maxGuard,true);
      }
    }
    for(const [p,tag] of this.rings)if(!this.visibleRings.has(p)){tag.remove();this.rings.delete(p);}
  }
  private visibleRings=new Set<Point>();
  private clearVitals(){
    for(const tag of this.rings.values())tag.remove();
    this.rings.clear();this.visibleRings.clear();
  }
  private interactionLabel(world:NightWorld,view:FollowCamera){
    const r=world.route,cart=r.cartStopped||(r.hour===1&&r.active&&r.hover==='bakeryCart');
    const actor=r.villagers.get(r.talkTarget);
    const hint=cart?undefined:r.hint;
    const p=cart?r.target:hint??actor,host=this.labels[0]?.root.parentElement;
    if(!hint&&this.glow)this.glow.hidden=true;
    const hide=()=>{if(this.glow)this.glow.hidden=true;if(this.interaction)this.interaction.hidden=true;};
    if(!host||!p||r.scene)return hide();
    const floor=world.map.ground(p.x,p.z);
    if(hint){
      if(!this.glow){
        this.glow=document.createElement('div');this.glow.className='kt-quest-glow';
        this.glow.setAttribute('aria-hidden','true');host.appendChild(this.glow);
      }
      this.point.set(p.x,floor+hint.height*.52,p.z);
      if(view.toScreen(this.point,this.screen)){
        const scale=view.viewportHeight/(2*Math.tan(view.camera.fov*Math.PI/360)*Math.max(1,this.point.distanceTo(view.camera.position)));
        const g=this.glow;
        if(g.hidden)g.hidden=false;
        g.style.opacity=hint.id==='nystan'||hint.id==='goat'||hint.id==='queen'||hint.id==='sled'||hint.id.startsWith('local')?'.35':'.8';
        g.style.transform='translate('+this.screen.x+'px,'+this.screen.y+'px) translate(-50%,-50%)';
        g.style.width=Math.min(350,Math.max(60,scale*hint.radius*3.7))+'px';
        g.style.height=Math.min(390,Math.max(65,scale*hint.height*1.6))+'px';
      }
    }
    this.point.set(p.x,floor+(cart?1.5:hint?Math.min(3.8,hint.height+.14):actor!.h+.19),p.z);
    if(!view.toScreen(this.point,this.screen))return hide();
    const x=Math.round(this.screen.x),y=Math.round(this.screen.y);
    if(x<0||x>view.viewportWidth||(!hint&&y<0)||y>view.viewportHeight)return hide();
    if(!this.interaction){
      const tag=this.interaction=document.createElement('div');
      tag.className='kt-action-hint';
      tag.innerHTML='<kbd></kbd><span></span>';
      host.appendChild(tag);
    }
    const tag=this.interaction;
    if(tag.hidden)tag.hidden=false;
    const state=cart?'cart'+r.progress:hint?hint.key+hint.text:r.talkKey;
    if(tag.dataset.state!==state){
      tag.dataset.state=state;
      tag.children[0].textContent=cart?(r.cartStopped?'✓':'Click'):hint?.key??r.talkKey;
      tag.children[1].textContent=cart?(r.cartStopped?'Safe · 3/3':'Brake · '+r.progress+'/3'):hint?.text??'Talk';
      this.hintHalfWidth=tag.offsetWidth/2+6;
    }
    const gap=hint?.id==='gift'||hint?.id==='rescue'?71:0;
    const edge=Math.min(view.viewportWidth/2,this.hintHalfWidth);
    tag.style.left=Math.min(view.viewportWidth-edge,Math.max(edge,x))+'px';
    const ring=this.hoverRingY;
    tag.style.top=(ring===undefined?Math.max(42,y-gap):ring<76?ring+66:ring-32)+'px';
  }
  private careOverlay(world:NightWorld,view:FollowCamera):void {
    const host=this.labels[0]?.root.parentElement;
    if(!host)return;
    let used=0;
    this.careLive.clear();
    this.careOverMission=false;
    const mission=this.mission && this.excluded[this.panels.indexOf(this.mission)];
    for(const w of world.crew.wicks){
      const down=w.state==='snuffed'&&w.hp===0;
      if(w.puppet||(!down&&(!w.lit||w.hp===3||w.hp===2&&w.hurtGrace<=0)))continue;
      this.point.set(w.x,world.map.ground(w.x,w.z)+w.lift+(down ? .36:.57),w.z);
      if(!view.toScreen(this.point,this.screen))continue;
      const x=Math.round(this.screen.x), y=Math.round(this.screen.y);
      if(x<0||x>view.viewportWidth||y<0||y>view.viewportHeight)continue;
      let tag=this.careTags.get(w.id);
      if(!tag){
        tag=document.createElement('div');tag.className='kt-care';
        tag.innerHTML='<span class="kt-help">Help!</span><span class="kt-breath" aria-hidden="true"><i></i><i></i><i></i></span><span class="kt-hearts" aria-hidden="true">♥♥♥</span>';
        tag.style.setProperty('--phase',(-w.seed*1.5).toFixed(2)+'s');
        host.appendChild(tag);this.careTags.set(w.id,tag);
      }
      this.careLive.add(w.id);
      if(tag.dataset.hp!==String(w.hp))tag.dataset.hp=String(w.hp);
      tag.style.transform='translate('+x+'px,'+y+'px)';
      if(down){
        if(mission&&x+30>mission.left&&x-30<mission.right&&y+26>mission.top&&y-68<mission.bottom)
          this.careOverMission=true;
        const slot=this.careSlots[used++]??={x,y,tag};
        slot.x=x;slot.y=y;slot.tag=tag;
        const inCall=world.keeper.ringing && Math.hypot(w.x-world.keeper.ringX,w.z-world.keeper.ringZ)<=world.keeper.ringRadius;
        tag.style.setProperty('--warm',Math.min(1,w.relight/(inCall ? .85:1.6)).toFixed(2));
      }
    }
    const bubbleWidth=used>2?50:Math.max(64,Math.min(80,view.viewportWidth*.05));
    // Keep tails short. Neighbours too close to fit take turns calling while both breathe.
    for(let i=0;i<used;i++){
      const p=this.careSlots[i];
      let overlap=false;
      const rank=(i+Math.floor(world.time/1.65))%used;
      for(let j=0;j<used;j++){
        if((j+Math.floor(world.time/1.65))%used>=rank) continue;
        const other=this.careSlots[j];
        if(Math.abs(p.x-other.x)<bubbleWidth && Math.abs(p.y-other.y)<bubbleWidth*.8){overlap=true;break;}
      }
      p.tag.toggleAttribute('data-compact',used>2);
      p.tag.toggleAttribute('data-quiet',overlap);
    }
    this.careSlots.length=used;
    for(const [id,tag] of this.careTags){
      if(!this.careLive.has(id)){tag.remove();this.careTags.delete(id);}
    }
    const left=world.crew.rescueLeft;
    if(left>0){
      if(!this.rescueNotice){
        const notice=this.rescueNotice=document.createElement('div');
        notice.className='kt-rescue-time';notice.setAttribute('role','status');host.appendChild(notice);
      }
      const line='Hold Space or the kalimba to help  ·  '+Math.ceil(left)+'s';
      if(this.rescueNotice.textContent!==line)this.rescueNotice.textContent=line;
    }else if(this.rescueNotice){this.rescueNotice.remove();this.rescueNotice=undefined;}
  }
  private readonly preview: NightWorld['crew']['followers'] = [];

  // Count heads, not strength. In All mode use the same carrier priority as sendToGift.
  private giftHats(world: NightWorld, target: WorkTarget): number {
    const crew = world.crew;
    let strength = 0, hats = 0, count = 0;
    for (const w of crew.wicks) {
      if ((w.state === 'flight' && w.giftTarget === target.state) || (w.state === 'carry' && w.pumpkin === target.state)) {
        strength += w.role === 1 ? 2 : 1;
        hats |= 1 << w.role;
        count++;
      }
    }
    if (strength < target.required) {
      hats = count = 0;
      if (crew.selected >= 0) {
        hats = 1 << crew.selected;
        count = Math.ceil((target.required - strength) / (crew.selected === 1 ? 2 : 1));
      } else {
        this.preview.length = 0;
        while (strength < target.required) {
          const w = crew.nextCarrier(target.required-strength, this.preview);
          if (!w) {
            hats = 15;
            count += target.required - strength;
            break;
          }
          this.preview.push(w);
          hats |= 1 << w.role;
          strength += w.role === 1 ? 2 : 1;
          count++;
        }
      }
    }
    return count * 16 + hats;
  }

  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/navigation.html', stylesPath: '@project/assets/ui/candle/navigation.css' };
  }
  protected override getDefaultOptions(): Required<ENGINE.BaseUIComponentOptions> {
    return baseOptions();
  }
  protected override getInitialData(): Record<string, unknown> { return {}; }
  protected override cacheElements(): void { /* The map and labels mount in onInitialize. */ }
  protected override async onInitialize(): Promise<void> {
    const mapSlot = this.layout?.querySelector('[data-night-map]'), labelSlot = this.layout?.querySelector('[data-work-labels]');
    if (!mapSlot || !labelSlot) return;
    this.map = await this.mountChild(NightMap, { size: 320, worldRadius: 40, playerColor: 'transparent', position: 'none' }, mapSlot);
    for (let i = 0; i < 3; i++) {
      const root = document.createElement('div'); root.className = 'cc-work-label'; root.hidden = true;
      root.innerHTML = WORK_MARKUP;
      labelSlot.appendChild(root);
      const count = root.querySelector('.cc-work-count') as HTMLElement;
      const track = root.querySelector('.cc-work-track') as SVGCircleElement, fill = root.querySelector('.cc-work-fill') as SVGCircleElement;
      this.labels.push({ root, count, track, fill, labelKey: -1, shown: false, ready: false, x: NaN, y: NaN, work: -1 });
    }
    window.addEventListener('resize', this.markDirty);
  }

  reset(): void { this.guide.reset(); this.tick = -1; this.drawnAt = -1; this.goals.length = 0; this.goalsDone = false; this.excludedDirty = true; }

  /**
   * The hour's goal on the map (its marks, drawn with `icon`, the walk to the first), or null once it is done (the walk
   * home); `also` where the hour's other goal is still open.
   */
  setGoals(marks: readonly MapGoal[] | null, icon: MapIcon = 'lantern', also: readonly MapGoal[] | null = null): void {
    // Called every frame: the map is redrawn at once only when the marks come or go (moving marks show on its next
    // 30 Hz frame); clearing `drawnAt` each call drew it every display frame.
    const count = marks?.length ?? 0, alsoCount = also?.length ?? 0;
    if (count !== this.goals.length || (marks === null) !== this.goalsDone || icon !== this.icon || alsoCount !== this.also.length) this.drawnAt = -1;
    this.goalsDone = marks === null;
    this.icon = icon;
    this.goals.length = 0;
    if (marks) for (const mark of marks) this.goals.push(mark);
    this.also.length = 0;
    if (also) for (const mark of also) this.also.push(mark);
    this.guide.pin(marks?.[0] ?? null, marks === null);
  }

  /** Take the task labels off the screen (a cutscene, the dawn). */
  hideLabels(): void { this.clearVitals(); if(this.glow)this.glow.hidden=true; if(this.interaction)this.interaction.hidden=true; this.dimMission(false); for (const label of this.labels) this.showLabel(label, false); }

  /** Show or hide a label; the page is touched only when that changes. */
  private showLabel(label: WorkLabel, shown: boolean): void {
    if (label.shown === shown) return;
    label.shown = shown; label.root.hidden = !shown;
  }

  update(world: NightWorld, view: FollowCamera, pointer: { x: number; y: number; valid: boolean } | null = null): void {
    const tick = Math.floor(world.time * 6);
    if (tick !== this.tick) {
      this.tick = tick; this.guide.update(world);
      if (!this.panels.length) {
        const map = this.labels[0]?.root.closest('.cc-navigation')?.querySelector('[data-night-map]') as HTMLElement | null;
        const hud = map?.closest('[data-hud]') as HTMLElement | null, goal = this.mission ?? hud?.querySelector('[data-hud-mission]') as HTMLElement | null;
        const clock = hud?.querySelector('[data-hud-clock]') as HTMLElement | null;
        this.panels = [goal, map, clock].filter((panel): panel is HTMLElement => !!panel);
        if (this.panels.length && typeof ResizeObserver !== 'undefined') {
          this.observer?.disconnect();
          this.observer = new ResizeObserver(this.markDirty);
          for (const panel of this.panels) this.observer.observe(panel);
          if (hud) this.observer.observe(hud);
        }
        this.excludedDirty = true;
      }
      if (this.excludedDirty || typeof ResizeObserver === 'undefined') {
        this.excludedDirty = false;
        this.excluded = this.panels.map(panel => panel.getBoundingClientRect());
        // (The map's pins grow a little when it is shown small: authored for a map about 250 px wide.)
        const mapRect = this.excluded[this.panels.findIndex(panel => panel.matches('[data-night-map]'))];
        if (this.map && mapRect?.width) this.map.pinScale = Math.min(1.45, Math.max(1, 250 / mapRect.width));
      }
    }
    // The map turns with the camera, so it is drawn at thirty frames a second.
    const frame = Math.floor(world.time * 30);
    if (frame !== this.drawnAt) {
      this.drawnAt = frame;
      const target = this.guide.target;
      let goals: readonly MapGoal[] = this.goals, icon = this.icon;
      if (target && (target.kind === 'rescue' || (!goals.length && target.kind !== 'home'))) {
        this.suggestion.x = target.x; this.suggestion.z = target.z; goals = [this.suggestion]; icon = SUGGESTION_ICON[target.kind];
      }
      this.map?.draw(world, view.yaw, goals, icon, this.also, 'lantern', this.guide.route, world.time);
    }
    this.vitals(world,view);
    this.interactionLabel(world,view);
    this.careOverlay(world,view);
    if(world.valley)this.hideLabels();else this.workLabels(world, view, pointer);
  }

  /** Keep a piece of work if it is within reach, in its place by distance (equal distances keep the order they came in). */
  private reach(kind: number, x: number, z: number, height: number, keeper: { x: number; z: number }, workers: number, required: number, state: number): void {
    const dx = x - keeper.x, dz = z - keeper.z, d2 = dx * dx + dz * dz;
    if (kind !== PUMPKIN && d2 > LABEL_RANGE * LABEL_RANGE) return;
    let at = this.targetCount;
    const target = this.targets[at] ??= { kind: 0, x: 0, z: 0, height: 0, d2: 0, workers: 0, required: 0, state: 0 };
    while (at > 0 && this.targets[at - 1].d2 > d2) { this.targets[at] = this.targets[at - 1]; at--; }
    this.targets[at] = target;
    target.kind = kind; target.x = x; target.z = z; target.height = height; target.d2 = d2;
    target.workers = workers; target.required = required; target.state = state;
    this.targetCount++;
  }

  private workLabels(world: NightWorld, view: FollowCamera, pointer: { x: number; y: number; valid: boolean } | null): void {
    if (pointer?.valid) this.gather(world); else this.targetCount = 0;
    let used = 0, dim = false;
    this.hovered = -1;
    if (pointer?.valid) {
      const parcel = !world.inArena && world.pumpkins.pickGift(view,pointer.x,pointer.y);
      if (parcel && !parcel.locked) this.reach(PUMPKIN,parcel.x,parcel.z,parcel.radius*1.76+parcel.lift,
        world.keeper,parcel.carriers,parcel.required,parcel.id);
      let nearest = 38 * 38;
      for (let i = 0; i < this.targetCount; i++) {
        const target = this.targets[i];
        if (target.kind === PUMPKIN) {
          this.hovered = i;
          break;
        }
        this.point.set(target.x, world.map.ground(target.x, target.z) + target.height, target.z);
        if (!view.toScreen(this.point, this.screen)) continue;
        const distance = (this.screen.x - pointer.x) ** 2 + (this.screen.y - pointer.y) ** 2;
        if (distance < nearest) { nearest = distance; this.hovered = i; }
      }
    }
    for (let i = 0; i < this.targetCount && used < this.labels.length; i++) {
      if (this.hovered !== i) continue;
      const target = this.targets[i];
      this.point.set(target.x, world.map.ground(target.x, target.z) + target.height, target.z);
      const gift = target.kind === PUMPKIN;
      if (!view.toScreen(this.point, this.screen)) continue;
      if (gift ? (this.screen.x < 32 || this.screen.x > view.viewportWidth - 32 || this.screen.y < 64 || this.screen.y > view.viewportHeight) : this.screen.x < 55 || this.screen.x > view.viewportWidth - 55 || this.screen.y < 120 || this.screen.y > view.viewportHeight - 110) continue;
      const x = this.screen.x, y = this.screen.y;
      if (gift && this.mission) {
        const rect = this.excluded[this.panels.indexOf(this.mission)];
        dim = !!rect && x + 38 > rect.left && x - 38 < rect.right && y + 72 > rect.top && y - 72 < rect.bottom;
      }
      if (this.covered(x, y, gift)) continue;
      const entry = this.labels[used++], { root } = entry;
      this.showLabel(entry, true);
      const ready = target.workers >= target.required;
      if (ready !== entry.ready) { entry.ready = ready; root.dataset.ready = String(ready); }
      // A label that has not moved a tenth of a pixel keeps the transform it has.
      const tx = Math.round(x * 10), ty = Math.round(y * 10);
      if (tx !== entry.x || ty !== entry.y) {
        entry.x = tx; entry.y = ty;
        root.style.transform = `translate(${(tx / 10).toFixed(1)}px, ${(ty / 10).toFixed(1)}px) translate(-50%, -100%)`;
      }
      const badge = gift ? this.giftHats(world, target) : 0;
      const labelKey = gift ? 1000000 + badge * 1024 + target.workers * 32 + target.required : target.kind === FERRY ? -2 : target.kind === HELD ? -5000 : target.kind === FERRY_SHUT ? -1000 - target.required : target.kind === SEALED ? -3 - target.required : target.workers * 1024 + target.required;
      if (entry.labelKey !== labelKey) { entry.labelKey = labelKey; this.paint(entry, target, badge); }
      // The work's own progress (a lantern kindling, thorns burning: `state` 1 + percent once the crew is all there).
      const work = ready && (target.kind === LANTERN || target.kind === BRAMBLE) ? Math.max(0, target.state - 1) : 0;
      if (work !== entry.work) { entry.work = work; root.style.setProperty('--work', (work / 100).toFixed(2)); }
    }
    this.dimMission(dim || this.careOverMission);
    for (; used < this.labels.length; used++) this.showLabel(this.labels[used], false);
  }

  /** A medallion for its job: what it shows (a Wick and the number, a padlock, the teacup) and its ring lit to the Wicks there. */
  private paint(entry: WorkLabel, target: WorkTarget, badge: number): void {
    const kind = target.kind === FERRY ? 'cup' : target.kind === SEALED || target.kind === FERRY_SHUT || target.kind === HELD ? 'lock' : 'wick', need = target.required;
    entry.root.dataset.kind = kind;
    entry.count.textContent = kind === 'cup' || target.kind === HELD ? '' : String(need);
    entry.root.dataset.digits = target.kind === HELD ? '0' : need >= 10 ? '2' : '1';
    entry.root.setAttribute('aria-label', kind === 'cup' ? 'The teacup' : target.kind === HELD ? 'Shut until its puzzle is solved' : target.kind === FERRY_SHUT ? `The teacup waits: ${need} ${need === 1 ? 'lantern' : 'lanterns'} still dark`
      : kind === 'lock' ? `Takes ${need} Kottar` : `${target.workers} of ${need} Kottar`);
    entry.root.toggleAttribute('data-gift', !!badge);
    if (badge) {
      const n = badge >> 4;
      entry.count.textContent = String(n);
      entry.root.dataset.digits = n > 9 ? '2' : '1';
      const hats = entry.root.querySelector<HTMLElement>('.cc-gift-hats')!;
      let colors = 0;
      for (let i = 0; i < 4; i++) {
        const show = !!(badge & (1 << i));
        (hats.children[i] as HTMLElement).hidden = !show;
        if (show) colors++;
      }
      hats.dataset.colors = String(colors);
      entry.root.setAttribute('aria-label', n + (target.workers >= need ? ' Kottar carrying' : ' Kottar needed'));
    }
    const have = kind === 'wick' ? Math.min(target.workers, need) : 0;
    if (kind === 'cup' || need <= 0) { entry.track.style.strokeDasharray = 'none'; entry.fill.style.strokeDasharray = `0 ${RING}`; return; }
    if (need > SEGMENTS) {
      entry.track.style.strokeDasharray = 'none';
      entry.fill.style.strokeDasharray = `${(RING * have / need).toFixed(2)} ${RING.toFixed(2)}`;
      return;
    }
    // One segment a Wick, the first starting at the top just past a half gap.
    const gap = Math.min(SEGMENT_GAP, RING / need * 0.3), segment = RING / need - gap, half = (gap / 2).toFixed(2);
    const pair = `${segment.toFixed(2)} ${gap.toFixed(2)}`;
    entry.track.style.strokeDasharray = `0 ${half} ${Array(need).fill(pair).join(' ')}`;
    entry.fill.style.strokeDasharray = have ? `0 ${half} ${Array(have).fill(pair).join(' ')} 0 ${RING.toFixed(2)}` : `0 ${RING.toFixed(2)}`;
  }

  /** Everything within reach to label this frame, nearest first. */
  private gather(world: NightWorld): void {
    const { keeper } = world;
    this.targetCount = 0;
    // (In a boss battle there is no other work: no labels.)
    if (world.inArena) return;
    this.gatherFires(world);
    const cup = world.teacup, load = cup.load;
    if (cup.stage === 'land' && !load.locked) this.reach(CUP, cup.x, cup.z, 2.6, keeper, load.carriers, load.required, load.state === 'carried' ? 0 : 1);
    else if (cup.stage === 'moored' && !cup.keeperAboard) {
      // (The last hour's crossing waits for every lantern on this side: a padlock and how many are still dark.)
      const shut = cup.side === 0 && world.crossingShut;
      this.reach(shut ? FERRY_SHUT : FERRY, cup.steps[cup.side].x, cup.steps[cup.side].z, 1.6, keeper, 0, shut ? world.lanternsLeft : 0, 0);
    }
  }

  /** Thorns and lanterns: open to work, sealed till their hour, or held shut by a lane puzzle. */
  private gatherFires(world: NightWorld): void {
    const { keeper } = world;
    for (const b of world.brambles.list) {
      const height = b.gate ? 2.9 : 1.8;
      if (b.open) this.reach(BRAMBLE, b.x, b.z, height, keeper, b.workers, b.required, b.workers >= b.required ? 1 + Math.floor(b.progress * 100) : 0);
      else if (b.sealed) this.reach(SEALED, b.x, b.z, height, keeper, 0, b.required, hourOf(b.plan.night) - 12);
      else if (b.held && b.standing) this.reach(HELD, b.x, b.z, height, keeper, 0, 0, 0);
    }
    for (const l of world.lanterns.list) {
      if (l.open) this.reach(LANTERN, l.x, l.z, l.beacon ? 3 : 2.1, keeper, l.workers, l.required, l.workers >= l.required ? 1 + Math.floor(l.progress * 100) : 0);
      else if (l.held && l.active && !l.lit) this.reach(HELD, l.x, l.z, 2.1, keeper, 0, 0, 0);
    }
  }

  /** Whether the HUD panels sit where a label at this point would be drawn. */
  private covered(x: number, y: number, gift: boolean): boolean {
    for (let i=0;i<this.excluded.length;i++) {
      if (gift && this.panels[i] === this.mission) continue;
      const rect = this.excluded[i];
      if (x + 34 > rect.left && x - 34 < rect.right && y > rect.top && y - 70 < rect.bottom) return true;
    }
    return false;
  }

  protected override onDestroy(): void {
    this.clearVitals();
    this.glow?.remove();this.glow=undefined;
    this.interaction?.remove();this.interaction=undefined;
    this.careTags.clear();this.rescueNotice=undefined;
    this.observer?.disconnect(); this.observer = null;
    window.removeEventListener('resize', this.markDirty);
    this.labels.length = 0; this.map = null; this.panels = []; this.excluded = [];
  }
}
