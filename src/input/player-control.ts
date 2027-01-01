import * as THREE from 'three';
import { CAMERA, CREW, GLOAM, SNUFFER } from '../config.js';
import type { NightWorld } from '../game/night-world.js';
import type { Director } from '../game/director.js';
import type { CrewInput } from './crew-input.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { Stage } from '../cinematic/stage.js';
import { ASSIST, ThrowAssist } from '../game/throw-assist.js';
import { questAt } from '../game/quest-hover.js';
import { WalkBasis } from './walk-basis.js';
import { hypot2 } from '../util/math.js';

/**
 * The player's hands on the night (out of the game class, Oct 14 2026 refactor): walking in screen terms (turned with
 * the camera), where they aim (the mouse, a stick held over, or what is worth a Wick ahead: `ThrowAssist`), throwing
 * (held, or a tap each), the roll and the music box's call, into the world's intent each frame.
 */
export class PlayerControl {
  /** Where the player is aiming on the ground (the aim marker shows it). */
  readonly aim = new THREE.Vector3();
  /** Where a tap's throw is landing, and how long ago (seconds). */
  readonly tapMark = { x: 0, z: 0, age: Infinity };
  private readonly move = { x: 0, z: 0 };
  private readonly walk = new WalkBasis();
  private readonly tap = new THREE.Vector3();
  private readonly assist = new ThrowAssist();
  private readonly assisted = { x: 0, z: 0 };
  private throwCooldown = 0;
  private ringTime = 0;
  private sim: NightWorld | null = null;
  /** The terrain's height, for picking the ground under the cursor. */
  private readonly groundOf = (x: number, z: number): number => this.sim?.map.ground(x, z) ?? 0;

  /** `unlock`: a throw is a gesture (sound may start). */
  constructor(private readonly unlock: () => void, private readonly tell:(s:string)=>void=()=>{}) {}

  private cartAt(sim:NightWorld,view:FollowCamera,x:number,y:number){
    const r=sim.route;
    if(!r.active||r.hour!==1||r.scene)return false;
    const b=r.target,base=sim.map.ground(b.x,b.z);
    // Chassis, load and the raised handle behind the cart.
    return view.rayThroughUpright(x,y,b.x,b.z,1.14,base-.08,base+1.33) ||
      view.rayThroughUpright(x,y,b.x-.72*Math.sin(r.heading),b.z-.72*Math.cos(r.heading),.51,base+.52,base+1.48);
  }
  private nearby(sim:NightWorld){
    let who='',best=3.3;
    for(const [id,p] of sim.route.villagers){
      const d=Math.hypot(sim.keeper.x-p.x,sim.keeper.z-p.z)-p.r;
      if(d<best){who=id;best=d;}
    }
    return who;
  }
  private npc(sim:NightWorld,view:FollowCamera,x:number,y:number){
    let key='',nearest=Infinity;
    for(const [id,p] of sim.route.villagers){
      const eye=view.camera.position,d=Math.hypot(eye.x-p.x,eye.z-p.z);
      if(d>24||d>=nearest)continue;
      const floor=sim.map.ground(p.x,p.z);
      if(view.rayThroughUpright(x,y,p.x,p.z,p.r,floor+(id==='fir'?.94:.03),floor+p.h)){
        key=id;nearest=d;
      }
    }
    return key;
  }
  private dispatch(sim:NightWorld,point:THREE.Vector3,night:boolean,power=0){
    const gift=night && sim.pumpkins.list.find(g=>g.available && g.x===point.x && g.z===point.z);
    return gift ? sim.crew.sendToGift(gift,this.tell) : sim.throwAt(point.x,point.z,power);
  }

  /** Read the player's intent for this frame: walking, aiming, throwing and the music box. */
  update(dt: number, sim: NightWorld, director: Director, input: CrewInput, view: FollowCamera, stage: Stage | null): void {
    this.sim = sim;
    input.move(this.move);
    this.watchActivity(director, input);
    const playing = director.playable;
    // Walking is in screen terms: turn it with the camera. The camera turns by hand, by swipe, or recentres.
    const sx = this.move.x, sz = this.move.z, walk = this.walk;
    walk.update(view, director.scaring, sx, sz, input.turnAxis !== 0 || input.swipe !== 0 || input.recentrePressed);
    this.move.x = sx * walk.rightX - sz * walk.forwardX; this.move.z = sx * walk.rightZ - sz * walk.forwardZ;
    if (playing) {
      view.turn(input.turnAxis * CAMERA.turnSpeed * dt - input.swipe * CAMERA.swipeTurn);
      if (input.recentrePressed) view.recentre(sim.keeper.heading);
    }
    sim.intent.moveX = playing ? this.move.x : 0; sim.intent.moveZ = playing ? this.move.z : 0;
    const talk=playing&&director.phase==='night'&&!input.draggingCamera;
    const pointer=input.pointer;
    const r=sim.route,mouse=talk&&pointer.valid&&input.aimSource==='mouse';
    r.talkKey=input.device==='pad'?'L3':'E';
    const cart=mouse&&!sim.valley&&this.cartAt(sim,view,pointer.x,pointer.y);
    r.endHint=mouse?director.endHint:undefined;
    r.hint=mouse&&!cart&&!sim.valley?questAt(sim,view,pointer.x,pointer.y):undefined;
    const person=mouse&&!cart&&!sim.valley?this.npc(sim,view,pointer.x,pointer.y):'';
    r.hover=cart?'bakeryCart':r.hint?.id??person;
    r.talkTarget=talk&&!sim.valley&&input.aimSource!=='touch' ? person||this.nearby(sim):'';
    input.talkCursor(!!cart||!!r.hint?.aim||!!(mouse&&this.valleyAt(sim,view,pointer.x,pointer.y)));
    if(talk&&!sim.valley){
      const tap=input.taps[0];
      const who=input.talkPressed?r.talkTarget:
        tap&&!this.cartAt(sim,view,tap.x,tap.y)?this.npc(sim,view,tap.x,tap.y):'';
      if(who&&!r.cartStopped&&director.meet(who)){
        this.unlock();input.talkCursor(false);sim.stopRinging();this.ringTime=0;
        sim.intent.moveX=sim.intent.moveZ=0;return;
      }
    }
    this.aimPoint(sim, input, view, this.aim);
    if (director.phase === 'intro') director.prologue.aim(this.aim);
    sim.intent.aimX = this.aim.x; sim.intent.aimZ = this.aim.z;
    sim.crew.aimOrder=playing && sim.crew.selected<0 && input.charge>.12 ? sim.route.throwOrder(this.aim.x,this.aim.z) : '';
    sim.squad.charge=playing && director.canThrow && director.phase==='night'?input.charge:0;
    if (!playing) { sim.stopRinging(); this.ringTime = 0; if (!director.paused) stage?.steer(); return; }
    this.act(dt, sim, director, input, view);
  }

  /** Rolling, throwing (held, or a tap each) and the music box, in play. */
  private act(dt: number, sim: NightWorld, director: Director, input: CrewInput, view: FollowCamera): void {
    const keeper = sim.keeper;
    // (A roll goes the way the stick points this frame: `intent.move` is set already.)
    if (input.rollPressed && director.canThrow) sim.dodge();
    this.throwCooldown -= dt;
    const night=director.phase==='night';
    if (night && input.homePressed) {
      sim.squad.tune = 0;
      // Let the release branch below clear ringing even if H and Space-up share a frame.
    }
    if(night&&input.rolePressed===5)sim.crew.selected=(sim.crew.selected+2)%5-1;
    else if(night&&input.rolePressed>=0)sim.crew.selected=sim.crew.selected===input.rolePressed-1?-1:input.rolePressed-1;
    if(night&&sim.valley){
      if(input.awakenPressed)sim.valley.awaken();
      if(input.talkPressed||(input.knotPressed&&sim.valley.id==='knots'))sim.valley.act();
    }else if(night&&input.knotPressed)sim.route.select();
    if(night && director.canCall && !input.homePressed && input.tunePressed){
      if(input.ringHeld)sim.route.say('Release the kalimba to change tune');
      else if(!sim.melody.notes)sim.route.say('Repair the pump to learn a tune');
      else sim.squad.switchTune(sim);
    }
    if(night && director.canThrow && input.rushPressed && sim.squad.rush(sim,this.aim.x,this.aim.z)) this.unlock();
    if(director.canThrow && input.shot>=0 && this.throwCooldown<=0){
      const power=night && input.shot>=.38 ? input.shot : 0;
      const target=night && this.pickGround(sim,view,input.releasePoint.x,input.releasePoint.y,this.tap)
        ? this.tap : this.aim;
      if(sim.valley&&Math.hypot(target.x-sim.valley.target.x,target.z-sim.valley.target.z)<1.9)sim.valley.act();
      else if(this.dispatch(sim,target,night,power))this.unlock();
      this.throwCooldown=CREW.throwInterval;
    }
    if (director.canThrow && input.repeatThrow && this.throwCooldown <= 0) {
      if (this.dispatch(sim,this.aim,night)) this.unlock();
      this.throwCooldown = CREW.throwInterval;
    }
    for (const tap of input.taps) {
      if (!director.canThrow) break;
      if(sim.valley&&this.pickGround(sim,view,tap.x,tap.y,this.tap)&&Math.hypot(this.tap.x-sim.valley.target.x,this.tap.z-sim.valley.target.z)<2){sim.valley.act();continue;}
      if (this.pickGround(sim, view, tap.x, tap.y, this.tap) && this.dispatch(sim,this.tap,night)) { this.tapMark.x = this.tap.x; this.tapMark.z = this.tap.z; this.tapMark.age = 0; }
    }
    if (director.canCall && input.ringHeld) {
      this.ringTime += dt;
      // The mouse and the right stick held over place the ring; keys, touch and a stick at rest ring round the Keeper.
      const atAim = !input.hudRing && director.phase !== 'intro' && ((input.aimSource === 'mouse' && input.pointer.valid) || (input.aimSource === 'pad' && hypot2(input.padAim.x, input.padAim.z) > 0.2));
      sim.ring(atAim ? this.aim.x : keeper.x, atAim ? this.aim.z : keeper.z, this.ringTime);
    } else if (this.ringTime > 0) { this.ringTime = 0; sim.stopRinging(); }
  }

  /** Tell the Director when the player touches any control (Granny's idle jokes wait for a still pad). */
  private watchActivity(director: Director, input: CrewInput): void {
    const touched = Math.abs(this.move.x) + Math.abs(this.move.z) > 0.05 || input.talkPressed || input.ringHeld || input.throwHeld || input.taps.length > 0 || input.rollPressed || input.rushPressed || input.tunePressed || input.shot>=0
      || input.turnAxis !== 0 || input.swipe !== 0 || input.zoomSteps !== 0 || input.recentrePressed;
    if (touched) director.noteActivity();
  }

  /**
   * The ground under a screen point: where the view ray meets the terrain; aimed at the sky, the plane at the Keeper's
   * height (the throw is clamped to its range anyway).
   */
  private valleyAt(sim:NightWorld,view:FollowCamera,x:number,y:number){
    const q=sim.valley;
    if(!q||q.complete)return;
    const p=q.obstruction??q.target,h=sim.map.ground(p.x,p.z);
    if(view.rayThroughUpright(x,y,p.x,p.z,q.cargo>=0?1.12:.76,h,h+2.62))return p;
  }

  private pickGround(sim: NightWorld, view: FollowCamera, x: number, y: number, out: THREE.Vector3,useHover=false): boolean {
    const marker=this.valleyAt(sim,view,x,y);
    if(marker){out.set(marker.x,sim.map.ground(marker.x,marker.z),marker.z);return true;}
    if(this.cartAt(sim,view,x,y)){
      const b=sim.route.target;
      out.set(b.x,sim.map.ground(b.x,b.z),b.z);
      return true;
    }
    const hint=sim.valley?undefined:useHover ? sim.route.hint : questAt(sim,view,x,y);
    if(hint?.aim&&hint.id!=='gift'){
      out.set(hint.x,sim.map.ground(hint.x,hint.z),hint.z);
      return true;
    }
    // A visible parcel badge promises a carry order, even with an enemy in the same sightline.
    const gift = !sim.inArena && sim.pumpkins.pickGift(view,x,y);
    if (gift) {
      out.set(gift.x,sim.map.ground(gift.x,gift.z)+gift.lift,gift.z);
      return true;
    }
    // On a towering foe (the Snuffer, the Gloam): at its feet, not the ground the ray finds far behind it.
    const route=sim.route;
    const pick=(p:{x:number,z:number},r:number,h:number)=>{
      const y=sim.map.ground(p.x,p.z);
      if(!view.rayThroughUpright(x,yScreen,p.x,p.z,r,y,y+h))return false;
      out.set(p.x,y,p.z);return true;
    };
    const yScreen=y;
    if(route.active&&route.hour!==1&&!route.escort&&pick(route.target,1.45,3.6))return true;
    if(!route.active)for(const a of route.locals)if(a.state!=='rest'&&pick(a,.58,1+a.lift))return true;
    const boss = sim.snuffer, gloam = sim.gloam;
    if (boss.present) {
      // (Toppled, a short wide column round the middle of it as it lies.)
      const bx = boss.bodyX, bz = boss.bodyZ, ground = sim.map.ground(bx, bz), s = SNUFFER.scale, lying = boss.toppled;
      if (view.rayThroughUpright(x, y, bx, bz, lying ? 2.2 : 0.55 * s, lying ? ground : ground + boss.lift, lying ? ground + 1.4 * s : ground + boss.lift + 3.2 * s)) { out.set(bx, ground, bz); return true; }
    }
    if (gloam.present && !gloam.leaving) {
      const ground = sim.map.ground(gloam.x, gloam.z), s = GLOAM.scale;
      if (view.rayThroughUpright(x, y, gloam.x, gloam.z, 0.9 * s, ground, ground + 1.6 * s)) { out.set(gloam.x, ground, gloam.z); return true; }
    }
    // On a crow within reach (circling, hanging over a Wick, diving or carrying one off): under it (the throw leads it).
    for (const crow of sim.crows.list) {
      if (!crow.hittable) continue;
      if (view.rayThroughUpright(x, y, crow.x, crow.z, 1.1, crow.y - 1.2, crow.y + 0.8)) { out.set(crow.x, sim.map.ground(crow.x, crow.z), crow.z); return true; }
    }
    // On a nest of silk, or a keepsake wrapped in it: at it.
    const keeper = sim.keeper;
    for (const nest of sim.brood.nests) {
      if (nest.burned || (nest.x - keeper.x) ** 2 + (nest.z - keeper.z) ** 2 > 400) continue;
      const ground = sim.map.ground(nest.x, nest.z);
      if (view.rayThroughUpright(x, y, nest.x, nest.z, 0.75, ground, ground + 1.3)) { out.set(nest.x, ground, nest.z); return true; }
    }
    for (const keepsake of sim.keepsakes.list) {
      if (keepsake.state !== 'wrapped' || keepsake.spot.kind !== 'silk' || (keepsake.x - keeper.x) ** 2 + (keepsake.z - keeper.z) ** 2 > 400) continue;
      const ground = sim.map.ground(keepsake.x, keepsake.z);
      if (view.rayThroughUpright(x, y, keepsake.x, keepsake.z, 0.5, ground, ground + 1.1)) { out.set(keepsake.x, ground, keepsake.z); return true; }
    }
    return view.pickGround(x, y, this.groundOf, out) || view.groundAt(x, y, sim.map.ground(sim.keeper.x, sim.keeper.z), out);
  }

  /**
   * Where the player is aiming on the ground. The mouse aims where it points. A right stick held over aims the way it
   * points, as far as it is pushed (to the throw's reach), onto what is worth a Wick in a narrow cone that way if there
   * is something; keys, and a pad with its stick at rest, aim at what is worth a Wick ahead (`ThrowAssist`), else a few
   * metres ahead.
   */
  private aimPoint(sim: NightWorld, input: CrewInput, view: FollowCamera, out: THREE.Vector3): void {
    const keeper = sim.keeper, assist = this.assist, found = this.assisted;
    if (input.aimSource === 'mouse' && input.pointer.valid && this.pickGround(sim, view, input.pointer.x, input.pointer.y, out,true)) return;
    const ax = input.padAim.x, az = input.padAim.z, push = Math.min(1, hypot2(ax, az));
    if (input.aimSource === 'pad' && push > 0.2) {
      const dx = ax * view.rightX - az * view.forwardX, dz = ax * view.rightZ - az * view.forwardZ;
      const length = hypot2(dx, dz) || 1, ux = dx / length, uz = dz / length;
      if (assist.find(sim, keeper.x, keeper.z, ux, uz, ASSIST.stickCone, found)) { out.set(found.x, 0, found.z); return; }
      const reach = 2 + (CREW.throwRange - 2) * (push - 0.2) / 0.8;
      out.set(keeper.x + ux * reach, 0, keeper.z + uz * reach);
      return;
    }
    const hx = Math.sin(keeper.heading), hz = Math.cos(keeper.heading);
    if (assist.find(sim, keeper.x, keeper.z, hx, hz, ASSIST.cone, found)) { out.set(found.x, 0, found.z); return; }
    out.set(keeper.x + hx * 4.5, 0, keeper.z + hz * 4.5);
  }
}
