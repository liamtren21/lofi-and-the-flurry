import type {WinterSound} from '../audio/winter-foley.js';
import {WELL_HOUSE,local,STEP} from './places.js';
import {Sequence} from './sequence.js';
import {track,easeInOut} from './shot.js';
import {Cutscene,say,type SceneKit} from './cutscene.js';
import {dist,scarfStop,looseMark,well,doorstep,knotAnchors,type Delivery} from '../game/delivery.js';
import type {NightWorld} from '../game/night-world.js';

const scenes:Record<string,WinterSound>={
  fir:'clock',fox:'snow',snow:'snow',cart:'wheel',safe:'loose',mouse:'parcel',
  bells:'chapel',bird:'wing',chapel:'chapel',stones:'cobble',trail:'snow',
  whistle:'drop',wool:'rope',lure:'rope',loose:'loose',reunion:'brush',buns:'parcel',
  secret:'snow',ingrid:'rope',foxLate:'brush',bundle:'parcel',scarf:'brush',packed:'parcel',
  notes:'chapel',last:'rope',goat:'hoof',knots:'rope',escort:'loose',door:'cobble',home:'runner',arrival:'parcel'
};
// Follow the edit, including cuts that move far away from the avatar in one frame.
function detailSound(seq:Sequence,kit:SceneKit,at:number,key:WinterSound,volume=.24,rate=1,pan=0){
  seq.cue({at,start:()=>{if(!seq.skipping)kit.sfx?.detail(key,volume,rate,pan);}});
}

// The squirrel, parcel and lamp use the same clock as the subtitle pages.
// The live gate has already released its collision. Only screenings stage the unlock.
export function firPass(kit:SceneKit,gate:import('../items/brambles.js').Bramble,preview=false){
  const {world:w}=kit,{x,z,face,lane}=gate.plan;
  const seq=new Sequence();
  seq.name='pass'+lane;
  const a=face!,s=Math.sin(a),c=Math.cos(a),floor=w.map.ground(x,z);
  const at=(side:number,up:number,forward:number):Vec=>[x+s*forward+c*side,floor+up,z+c*forward-s*side];
  const lead=preview?1.35:.34;
  if(preview){
    kit.stage.place(x+s*10,z+c*10,a+Math.PI);
    gate.progress=.83;
    seq.cue({at:0,length:lead,tick:u=>{gate.progress=.83+.17*u;},end:()=>w.openGate(lane!)});
  }
  for(const offset of [0,.55,1.15])detailSound(seq,kit,lead+offset,'brush',.42,.78+offset*.24,(offset-.55)*.94);
  seq.cue({at:lead,length:3.8,tick:(_,t)=>{if(preview)gate.clearTime=t;},
    end:()=>{gate.clearTime=Math.max(3.8,gate.clearTime);}});
  const church=lane==='church';
  seq.shot(0,lead+3.8,track([lane==='orchard'?at(-.65,3.6,6):at(-1.2,2.7,8.6),at(.12,church?2.42:3.6,lane==='orchard'?5.6:6.6),at(.5,church?1.7:3.4,4.3)],
    [at(0,1.25,.7),at(0,.66,-.4),at(0,1,-4)],[1,.96],easeInOut,{blur:.12}));
  return new Cutscene(seq,{letterbox:true,skippable:true,handBack:.65,onEnd:()=>{gate.clearTime=Math.max(3.8,gate.clearTime);}});
}

export function gateScene(kit:SceneKit,squirrel:Delivery['locals'][number],gift:{x:number,z:number},lamp:{x:number,z:number}){
  const {world:w,narrator,stage}=kit, k=w.keeper;
  const seq=new Sequence(), id='night.start.1';
  seq.name='gateGreeting';
  narrator.stop();
  w.stopRinging();
  const start=.25, end=say(seq,kit,start,id)+.3;
  const [,reply,parcel,,light]=narrator.rows(id).map(t=>t+start);
  seq.cue({at:start,length:parcel-start,tick:(_,t)=>{w.route.greeter=squirrel;w.route.greeting=t;},end:()=>{w.route.greeter=undefined;w.route.greeting=-1;}});
  detailSound(seq,kit,start,'snow',.2,1.42);
  detailSound(seq,kit,parcel+.12,'parcel');
  detailSound(seq,kit,light+.1,'spark');
  const midX=(k.x+squirrel.x)/2,midZ=(k.z+squirrel.z)/2;
  const floor=w.map.ground(midX,midZ);
  const dx=squirrel.x-k.x,dz=squirrel.z-k.z;
  const gap=Math.max(.1,Math.hypot(dx,dz)), d=Math.max(4.3,gap*1.3);
  const eye=(scale:number,h:number):Vec=>[midX+dz/gap*d*scale,floor+h,midZ-dx/gap*d*scale];
  const heading=squirrel.heading;
  squirrel.moving=false;
  squirrel.heading=Math.atan2(-dx,-dz);
  stage.faceToward(squirrel.x,squirrel.z);
  stage.keeperWatch({x:squirrel.x,y:w.map.ground(squirrel.x,squirrel.z)+.76,z:squirrel.z});
  seq.cue({at:reply,start:()=>{if(!seq.skipping)stage.keeperAct('gasp');}});
  seq.shot(0,parcel,track([eye(1.1,1.8),eye(1,1.22)],[[midX,floor+.67,midZ]], [.93,.88],easeInOut,{blur:.24}));
  const detail=(p:{x:number,z:number},height:number)=>{
    const y=w.map.ground(p.x,p.z);
    return track([[p.x+1.95,y+height+2.1,p.z+4.1],[p.x+1.2,y+height+1.4,p.z+3.45]],
      [[p.x,y+height,p.z]],[.98,.89],easeInOut,{blur:.26});
  };
  seq.shot(parcel,light-parcel,detail(gift,.32));
  seq.shot(light,end-light,detail(lamp,1.18));
  return new Cutscene(seq,{letterbox:true,skippable:true,handBack:.65,onEnd:()=>{
    stage.keeperWatch(null);
    w.route.greeter=undefined;w.route.greeting=-1;
    squirrel.heading=heading;
    narrator.stop();
    narrator.hush(2);
  }});
}

export function nextEncounter(w:NightWorld){
  const r=w.route;
  if(!r.enabled||!w.clock.running||r.scene)return '';
  if(r.active&&r.encounter&&!r.escort&&dist(w.keeper,r.target)<10){
    return ['','cart','bird','wool','','goat'][r.encounter]||'';
  }
  if(r.rescued>0&&r.rescued<4)return ['','safe','chapel','loose'][r.rescued];
  if(!r.active&&w.clock.night===4&&w.melody.parcel&&!r.seen.has('bundle'))return 'bundle';
  if(r.active&&r.hour===3&&r.progress>=4&&!r.seen.has('lure'))return 'lure';
  if(r.active&&r.hour===5){
    if(!r.escort&&r.progress>=2&&!r.seen.has('knots'))return 'knots';
    if(r.escort&&!r.seen.has('escort'))return 'escort';
    if(r.loaded&&!r.seen.has('home'))return 'home';
    if(r.visitor&&dist(w.keeper,doorstep)<3&&!r.seen.has('arrival'))return 'arrival';
  }
  return '';
}

export function conversation(w:NightWorld,id:string){
  const n=w.clock.night;
  switch(id){
    case 'host':return n<=2?'mouse':w.melody.parcel?'packed':'buns';
    case 'mother':return 'cart';
    case 'ingrid':return n===5?'last':w.melody.parcel?'scarf':'ingrid';
    case 'fox':return n===1?'fox':n<4?'trail':'foxLate';
    case 'snow':return n===5?'door':n>=4?'secret':'snow';
    case 'fir':return n===1?'fir':n===2&&!w.route.done?'bells':n===2?'chapel':n===3?'whistle':'notes';
    case 'goat':return w.route.loaded?'home':'escort';
    default:return '';
  }
}
type Vec=[number,number,number];
export function clearVisit(r:Delivery){
  r.speaker=null;r.scene=r.sceneActor='';r.sceneU=r.sceneTime=r.sceneBeat=0;r.hover='';
}
export function villageScene(kit:SceneKit,id:string,key=''){
  const {world:w,stage,narrator}=kit,r=w.route;
  const seq=new Sequence();
  const cart=id==='cart'||id==='safe',saved=id==='safe';
  const actor=r.villagers.get(key);
  const sled=id==='bundle'||id==='home';
  const at=id==='bundle'?scarfStop(w.hearth):id==='home'?r.cart:
    id==='arrival'?r.visitor??doorstep:id==='loose'?looseMark(r):cart?r.boss:actor??r.boss;
  const yaw=id==='bundle'?-1.12:id==='home'?r.sledYaw:id==='arrival'?0:cart||['bird','chapel','goat','escort','knots'].includes(id)&&!key?r.heading:actor?.yaw??Math.atan2(w.keeper.x-at.x,w.keeper.z-at.z);
  const y=w.map.ground(at.x,at.z);
  const h=sled?.97:id==='arrival'?1.4:cart?1.05:actor?actor.h*.62:id==='bird'||id==='chapel'?2.35:id==='goat'||id==='escort'?1.5:1;
  const point=(side:number,up:number,forward:number):Vec=>[
    at.x+Math.cos(yaw)*side+Math.sin(yaw)*forward,y+up,
    at.z-Math.sin(yaw)*side+Math.cos(yaw)*forward];
  const close=(side:number,height:number,front:number)=>track(
    [point(side,height,front),point(side*.64,height-.18,front*.88)],
    [point(0,h,cart?-1.14:0)],[.94,.87],easeInOut,{blur:.38});
  r.scene=id;r.sceneActor=key||(id==='bundle'?'host':id==='arrival'?'snow':'');r.hover='';r.sceneBeat=r.sceneTime=0;
  if(!key){
    r.seen.add(id);
    if(['cart','bird','wool','goat'].includes(id))r.encounter=0;
    if(['safe','chapel','loose'].includes(id))r.rescued=0;
  }
  w.stopRinging();w.squad.charge=0;narrator.stop();
  seq.cue({at:0,start:()=>{
    stage.faceToward(at.x,at.z);
    stage.keeperWatch({x:at.x,y:y+h,z:at.z});
    if(seq.skipping)return;
    if(cart&&!saved||id==='wool'||id==='knots')stage.keeperAct('worry');
    else if(['safe','chapel','loose','bundle','escort'].includes(id))stage.keeperAct('cheer');
    else if(['bird','goat','lure'].includes(id))stage.keeperAct('gasp');
    else if(['home','arrival'].includes(id))stage.keeperAct('resolve');
  }});
  // The tree shares a few of Britta's response cues with the fox and chapel.
  const reply=key==='fir'?(id==='chapel'?'stones':id):
    ['bird','chapel','wool','loose','lure','goat','knots','escort','home'].includes(id)?id:'';
  const open=reply && narrator.has('v.reply.'+reply)?say(seq,kit,.36,'v.reply.'+reply)+.16:0;
  const main=open||.36;
  const first=say(seq,kit,main,'v.'+id)+.35;
  // Each camera cue starts with the subtitle it illustrates, including off-camera instructions.
  const cut=main+narrator.rows('v.'+id)[1];
  const k=w.keeper, ky=w.map.ground(k.x,k.z);
  const toward=Math.atan2(at.x-k.x,at.z-k.z);
  const britta=(side=1)=>{
    const eye=(a:number,d:number):Vec=>[k.x+Math.sin(toward+side*a)*d,ky+(id==='door'?2.18:1.26),k.z+Math.cos(toward+side*a)*d];
    return track([eye(.98,3.25),eye(.87,2.87)],[[k.x,ky+.8,k.z]],[.89,.86],easeInOut,{blur:.22});
  };
  if(open){
    const p=id==='home'?r.boss:at;
    const yarn=['wool','loose','lure'].includes(id);
    const a=id==='home'?r.heading+.48:id==='lure'?r.heading:yarn?Math.atan2(k.x-p.x,k.z-p.z):yaw;
    const localEye=(side:number,up:number,d:number):Vec=>[p.x+Math.cos(a)*side+Math.sin(a)*d,w.map.ground(p.x,p.z)+up,p.z-Math.sin(a)*side+Math.cos(a)*d];
    const bird=id==='bird'||id==='chapel';
    const level=bird?(id==='bird'?2.39:2.08):id==='loose'?.52:id==='lure'?.55:id==='wool'?.83:1.62;
    const d=bird?4.4:id==='loose'||id==='lure'?2.36:yarn?3.28:3.6;
    if(key==='fir'){
      const {x,z}=w.hearth, floor=w.map.ground(x,z);
      seq.shot(0,open,track([[x-1.1,floor+1.6,z+8.8],[x-.55,floor+1.38,z+7.65]],[[x,floor+1.17,z+2]],[.86,.81],easeInOut,{blur:.15}));
    }else{
      seq.shot(0,open,track([localEye(yarn?.52:1.15,level+(yarn?1.43:.75),d+.4),localEye(yarn?.26:.68,level+(yarn?.93:.34),d)],
        [localEye(0,level,0)],[.97,.89],easeInOut,{blur:.18}));
    }
    seq.cue({at:open,start:()=>{if(!seq.skipping)stage.keeperAct(id==='escort'?'cheer':'wonder');}});
  }
  const sound=scenes[key==='fir'&&id==='chapel'?'stones':id];
  if(sound)detailSound(seq,kit,.32,sound,.23,.94);
  if(id==='goat'||id==='bird')detailSound(seq,kit,.68,scenes[id],.18,1.09);
  if(id==='knots'||id==='loose'||id==='safe')detailSound(seq,kit,cut+.1,'loose',.19);
  if(id==='bundle'||id==='arrival')detailSound(seq,kit,cut+.1,'brush',.18,1.16);
  if(!cart)seq.cue({at:cut,start:()=>{
    r.sceneBeat=1;
    if(seq.skipping)return;
    if(id==='door'||id==='arrival')stage.keeperAct('cheer');
    else if(id==='fox'||id==='foxLate'||id==='trail')stage.keeperAct('wonder');
    else if(id==='knots'||id==='bird'||id==='goat')stage.keeperAct('resolve');
    else if(id==='secret'||id==='snow')stage.keeperAct('worry');
  }});
  let end=first;
  if(cart){
    // Stay on the same side of the axle for the approach and the wheel insert.
    const [cx,,cz]=point(4,0,0);
    const side=w.map.ground(cx,cz)>y+.55?-1:1;

    seq.shot(0,cut,track([point(4.5*side,2.56,2.5),point(3.95*side,1.79,1.8)],
      [point(0,.86,-.8),point(0,.87,-.46)],[.95,.92],easeInOut,{blur:.3}));
    seq.shot(cut,first-cut,close(3.4*side,1.64,.88));
    end=say(seq,kit,first,saved?'v.west':'v.brake')+.42;
    seq.cue({at:first,start:()=>{r.sceneBeat=1;}});
    const insert=first+narrator.rows(saved?'v.west':'v.brake')[1];
    if(!saved)detailSound(seq,kit,insert+.1,'wheel',.32,.68);
    seq.shot(first,insert-first,saved?close(2.75*side,1.55,1.3):britta());
    seq.shot(insert,end-insert,saved?britta():
      track([point(1.94*side,1.25,1.13),point(1.65*side,.78,.74)],[point(.35*side,.35,.27)],[.94,.89],easeInOut,{blur:.22}));
  }else if(id==='loose'){
    const [x,z]=local(WELL_HOUSE,0,STEP);
    const door:Vec=[x,w.map.ground(x,z)+1.24,z];
    const lane=(off:number,d:number):Vec=>{
      const [px,pz]=local(WELL_HOUSE,off,d);
      return [px,Math.max(door[1]+.52,w.map.ground(px,pz)+1.5),pz];
    };
    seq.shot(open,cut-open,track([point(-3.4,3.3,4.7),point(-2.4,2.4,3.7)],[point(0,.81,0)],[.93,.88]));
    seq.shot(cut,end-cut,track([lane(-2.3,9),lane(-1.4,7.3)],[door],[.95,.87]));
  }else if(id==='bundle'){
    seq.shot(0,cut,track([point(3.4,2.15,1.3),point(2.9,1.89,.83)],
      [point(0,1,-.48)],[.99,.96],easeInOut,{blur:.22}));
    seq.shot(cut,end-cut,track([point(2.35,1.8,1.28),point(1.85,1.6,.55)],
      [point(0,.92,0)],[.87,.76],easeInOut,{blur:.26}));
  }else if(id==='arrival'||id==='door'){
    const porch=(dx:number,dy:number,dz:number):Vec=>[at.x+dx,y+dy,at.z+dz];
    const arrival=id==='arrival';
    seq.shot(0,cut,track(arrival?[porch(2.25,1.8,3.2),porch(1.45,1.46,2.75)]:
      [porch(1.1,2.1,5.3),porch(.55,1.46,3.6)],
      [porch(-.34,1.04,0)],[.98,.91],easeInOut,{blur:.12}));
    // Keep the reverse angle on Britta's side of the traces.
    seq.shot(cut,end-cut,arrival&&k.x<at.x-1.6?
      track([[k.x-.82,ky+1.66,k.z-3.45],[k.x-.32,ky+1.45,k.z-2.95]],
        [[k.x,ky+.81,k.z]],[.93,.88],easeInOut,{blur:.16}):britta(1));
  }else if(key==='fir'){
    const x=w.hearth.x,z=w.hearth.z,base=w.map.ground(x,z);
    seq.shot(open,cut-open,track([[x+1.1,base+1.5,z+8.7],[.4,base+1.43,z+8.15]],
      [[x,base+1.23,z+2]],[.93,.9],easeInOut,{blur:.17}));
    seq.shot(cut,end-cut,track([[2.7,base+6.1,z+11],[1.1,base+5.7,z+10]],
      [[x,base+5.08,z+2]],[.89,.79],easeInOut,{blur:.2}));
  }else if(sled){

    seq.shot(open,cut-open,track([point(2.8,2.25,1.25),point(1.85,1.62,.55)],
      [point(0,.92,0)],[.87,.76],easeInOut,{blur:.32}));
    const to:Vec=[doorstep.x,w.map.ground(doorstep.x,doorstep.z)+1,doorstep.z];
    const reveal:Vec[]=[[doorstep.x-3,to[1]+2.3,doorstep.z+5],[doorstep.x-1.1,to[1]+.74,doorstep.z+3.6]];
    seq.shot(cut,end-cut,track(reveal,[to],[.95,.91],easeInOut,{blur:.16}));
  }else if(!key&&['bird','chapel','wool','loose','lure','goat','knots','escort','arrival'].includes(id)){

    const flying=id==='bird'||id==='chapel';
    const goat=id==='goat'||id==='knots'||id==='escort';
    const aim=flying?2.35:goat?1.38:id==='loose'?.77:1.23;
    const [i,j,k]=knotAnchors[r.choice];
    const focus=id==='knots'?point(i,j,k):id==='goat'?[r.cart.x,w.map.ground(r.cart.x,r.cart.z)+.25,r.cart.z] as Vec:
      id==='lure'||id==='wool'?[well.x,w.map.ground(well.x,well.z)+.96,well.z] as Vec:
      point(0,id==='chapel'?.38:aim,id==='chapel'?1.2:goat?.8:0);
    seq.shot(open,cut-open,track(flying?[point(1.8,aim+1,4.7),point(.46,aim+.18,4.15)]:
      goat?[point(4.7,aim+1.78,5.2),point(2.7,aim+.72,4.4)]:
      [point(-4.5,aim+2.3,5.6),point(-2.8,aim+.55,4.6)],
      [point(0,aim,0)],[1,.91],easeInOut,{blur:.22}));
    const wide=id==='lure'||id==='wool'||id==='goat';
    seq.shot(cut,end-cut,track(id==='goat'?[point(5,2.1,1),point(4,1.28,-2.8)]:wide?[point(-6,4,3),point(-7,5,1)]:
      [point(2.1,aim+.65,4.6),point(1.1,focus[1]-y+.68,id==='knots'?3.1:3.8)],
      [point(0,aim,0),focus],[.96,wide?1:.84],easeInOut,{blur:wide?.12:.3}));
  }else{
    const d=key==='fir'?6.5:actor?Math.max(3.3,actor.h*2.65):6.5;
    seq.shot(open,cut-open,track([point(-d*.53,h+2.3,d*1.25),point(-d*.27,h+1.25,d)],
      [point(0,h,0)],[1,.93],easeInOut,{blur:.3}));
    seq.shot(cut,end-cut,close(d*.28,h+.71,d*.83));
  }
  seq.cue({at:0,length:end,tick:u=>{r.sceneTime=Math.max(0,u*end-open);r.sceneU=r.sceneTime/(end-open);}});
  return new Cutscene(seq,{letterbox:true,skippable:true,handBack:.68,onEnd:()=>{
    stage.keeperWatch(null);
    if(['snow','secret','door','arrival'].includes(id))w.winter.action.nod=0;
    clearVisit(r);
    narrator.stop();
    if(r.active)r.say(r.task);
    else if(saved)r.say(w.lanterns.list.slice(0,3).some(l=>!l.lit)?'Light the three paths':'Play the globe by the tree');
  }});
}
