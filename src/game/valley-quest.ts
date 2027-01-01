import {ValleyHazard} from './valley-hazard.js';
import {Mystic,ValleyEncounters,type Energy} from './valley-combat.js';
import type {NightWorld} from './night-world.js';
import type {Wick} from '../crew/wick.js';
import {loads,bays} from '../world/haul-lanes.js';
import {track} from '../world/freight.js';

const key='lofi.valley.mission.1';
const names=['The Empty Cup','First Drop','The Crossing','A Knot Below','Our Share','Before the Thaw','The First Cup'];
const roles=['Ember','Moss','Frost','Spark'];
const paths=loads.map((p,i)=>track([...p,bays[i]]));
const stop=paths.map(p=>p.getLength()-1.32);
type P={x:number,z:number};
const dist=(a:P,b:P)=>Math.hypot(a.x-b.x,a.z-b.z);
const jobs=[
 ['knock',0,0,41,'Answer the tapping ice'],
 ['flask',0,0,34,'Pick up the kalimba'],
 ['pump',1,0,33,'Hold lever & fit pin'],
 ['net',2,-2,10,'Cut the wheel free'],
 ['cable',2,-2,10,'Release the scout’s cable'],
 ['power',2,-2,10,'Stop the flow & power the trolley'],
 ['push',2,-2,10,'Escort the filter cores'],
 ['wrap',3,-6.9,-14.25,'Circle the well once'],
 ['rope',3,-6,-12,'Hold the crab’s net'],
 ['knots',3,-6,-12,'Untie the golden knots'],
 ['valves',4,34,-41,'Balance both branches'],
 ['wheel',4,34,-40,'Load the shared wheel'],
 ['haul',4,34,-40,'Escort the wheel to the river'],
 ['cross',5,0,-41,'Ride across to the dam'],
 ['joint',5,-2,-74,'Disable both rake joints'],
 ['brake',5,-1.3,-74,'Hold the red brake'],
 ['debris',5,-3.8,-74,'Pull out the branches'],
 ['isolate',5,-2,-74,'Isolate the motor'],
 ['axle',5,-2,-74,'Fit the shared wheel'],
 ['release',5,-1.3,-74,'Release on the green beat'],
 ['return',6,0,-50,'Take the ferry back'],
 ['sample',6,0,33,'Check the water at the pump'],
 ['cup',6,-26.99,25.45,'Fill the cup at Valley School'],
 ['end',6,-26.99,25.45,'The school has clean water']
] as const;


type Checkpoint={arrival?:boolean,i:number,bits:number,d:number,energy?:Energy,tune?:number,march?:number,rest?:number,rush?:number};
export function valleySave(){
 try{
  const data=JSON.parse(localStorage.getItem(key)||'null');
  if(data&&Number.isInteger(data.i)&&jobs[data.i])return data as Checkpoint;
 }catch{}
 return null;
}
export function journey(data:Checkpoint){
 const [,chapter,,,goal]=jobs[data.i];
 const notes=[
  'The school tap ran dry. Something knocked back when I tapped the ice.',
  'I played two notes on the elder’s kalimba. The Minis came running.',
  'We got the pump going. Now the filter cores need a ride across the valley.',
  'The cores made it. Down at the well, a crab has the net in a knot.',
  'The net is free. The orchard and the filter both need water.',
  'The growers lent us their wheel. We need it to fix the dam.',
  'Water’s moving again. I promised the first cup to the school.'
 ];
 return {chapter:names[chapter],goal,done:jobs[data.i][0]==='end',
  entries:notes.slice(0,chapter+1).map((line,i)=>[names[i],line])};
}
export function clearValley(){try{localStorage.removeItem(key)}catch{}}
const knots=[{x:-8.38,z:-12.55},{x:-6.3,z:-12},{x:-4.72,z:-13.2}];
export class ValleyQuest{
 readonly mystic:Mystic;
 shot?:import('../cinematic/valley-scenes.js').ValleyShot;
 speaker='';
 gesture=0;
 readonly hazard=new ValleyHazard();
 readonly encounters:ValleyEncounters;
 awaken(){if(this.mystic.activate())this.save()}
 i=0; bits=0; held=0; elapsed=0; distance=0; turn=0; angle?:number;
 notice=''; ttl=0; freeze=0; recall=0; serial=0; arrivalPending=false; saved=true;
 private lastStop=0;
 private checkpointTime=0;
 private previous='';
 checkpoint(force=false){
  const s=this.w.squad,m=this.mystic;
  const state=[s.tune,Math.ceil(s.rest),Math.ceil(s.rushRest),Math.ceil(s.march),m.charge,Math.ceil(m.legend)].join('/');
  if(force||state!==this.previous){this.previous=state;this.save()}
 }
 private snagTime=0;
 private get drifts(){return this.id==='push'?[4.3]:this.id==='haul'?[10,25]:[]}
 get snag(){
  const j=this.drifts.findIndex((d,i)=>this.distance>=d&&!(this.bits&(1<<i)));
  return j;
 }
 get obstruction(){
  if(this.snag<0)return;
  const path=paths[this.cargo];
  return path.getPoint((this.distance+1.25)/path.getLength());
 }
 get tug(){return this.id==='knots'&&this.hazard.name==='tug'&&this.hazard.struck&&this.freeze<=0}
 get warning(){return this.id==='knots'&&(this.hazard.warning>0||this.tug)}

 private helpers:Wick[]=[];
 get cartHelpers(){return this.helpers.length}
 private posts=new Map<number,{a:Wick,p:P}>();
 private hold(role:number,p:P){
  if(this.posts.has(role))return;
  const a=this.friend(role)??this.friend();if(!a)return;
  const goal={...p};this.w.map.resolveCircle(goal,.24);
  a.puppet=true;this.posts.set(role,{a,p:goal});
 }
 private staff(){
  const roles=this.id==='pump'?[1,0]:this.id==='power'?[2,3]:this.id==='valves'?[0,1]:[];
  roles.forEach((role,j)=>{
   if((this.bits>>j)&1)this.hold(role,{x:this.target.x+(j?1:-1)*.84,z:this.target.z+.15});
  });
  if(this.id==='knots')this.hold(1,{x:-7.24,z:-11.74});
  if(this.i>=16&&this.i<=19)this.hold(1,{x:-1.21,z:-74.49});
 }
 private leavePosts(){
  for(const {a} of this.posts.values()){
   a.puppet=false;a.vx=a.vz=0;a.setState('follow');
  }
  this.posts.clear();
 }
 private get job(){return jobs[this.i]}
 get id(){return this.job[0]}
 get chapter(){return this.job[1]}
 get title(){return names[this.chapter]}
 get label(){return this.job[4]}
 get rows(){
  const labels=this.id==='pump'?['Moss · Lever','Ember · Pin']:this.id==='power'?['Frost · Inlet','Spark · Motor']:this.id==='valves'?['Ember · Filter','Moss · Orchard']:null;
  return labels?.map((text,j)=>({text,have:(this.bits>>j)&1,need:1,done:!!(this.bits&(1<<j))}))??null;
 }
 get water(){return this.i>=20?5:this.i>=12?4:this.i>=10?3:this.i>=7?2:this.i>=3?1:0}
 get cargo(){return this.id==='push'?0:this.id==='haul'?1:-1}
 get beat(){return this.elapsed%3.6}
 get open(){return this.freeze>0||this.beat>=1.9&&this.beat<3.35}
 get count(){return (this.bits&1)+((this.bits>>1)&1)+((this.bits>>2)&1)}
 get complete(){return this.id==='end'}
 get progress(){
  switch(this.id){
   case 'pump':case 'power':case 'joint':return this.count/2;
   case 'knots':return this.count/3;
   case 'wrap':return Math.min(1,Math.abs(this.turn)/(Math.PI*1.92));
   case 'valves':return this.bits===3?.5+this.held/6:this.count/4;
   case 'push':case 'haul':return this.distance/stop[this.cargo];
   case 'knock':return this.held/.9;
   case 'end':return 1;
   default:return 0;
  }
 }
 constructor(readonly w:NightWorld,data=valleySave(),readonly preview=false){
  this.mystic=new Mystic(w,data?.energy);
  this.encounters=new ValleyEncounters(w);
  w.route.enabled=true;
  if(data){
   this.i=data.i;this.arrivalPending=data.arrival===true;this.bits=(data.bits|0)&(this.id==='knots'?7:3);
   if(this.cargo>=0)this.distance=Math.min(stop[this.cargo],Math.max(0,Number(data.d)||0));
  }
  this.sync();
  const seconds=(n:number|undefined,max:number)=>Number.isFinite(n)?Math.max(0,Math.min(max,n!)):0;
  w.squad.tune=Math.floor(seconds(data?.tune,w.melody.notes));
  w.squad.rest=seconds(data?.rest,10);w.squad.rushRest=seconds(data?.rush,7);w.squad.march=seconds(data?.march,7);
  this.lastStop=this.distance;
  const c=w.teacup;
  if(this.i>=14&&this.i<=20){c.side=1;c.x=c.px=c.moorings[1].x;c.z=c.pz=c.moorings[1].z;}
  const spawn=this.i===0?[0,39]:this.i<3?[0,34]:this.i<=6?[-2,11.5]:this.i<=9?[-6,-12]:this.i<=12?[34,-40]:this.i===13?[3,-40]:this.i<=20?[3,-51]:this.i===21?[0,34]:[-25,24.5];
  if(this.id==='haul'&&this.target.z<=-40.85){spawn[0]=3;spawn[1]=-40}
  else if(this.cargo>=0&&this.distance>0){
   const p=this.target;spawn[0]=p.x;spawn[1]=p.z;
  }
  if(data&&this.i>=14&&this.i<20){spawn[0]=-1;spawn[1]=-73}
  w.keeper.place(spawn[0],spawn[1],0);
  w.crew.clear();w.hearth.pouring=0;
  for(let i=0;i<(this.i<5?2:8);i++)w.crew.spawn(spawn[0]+(i%4-1.5)*.35,spawn[1]+.45+Math.floor(i/4)*.38,'follow');
  this.staff();w.map.thaw.advance(this.water,0,true);
  this.tell(this.i===0?'Three days without water. Can you hear the ice?':this.label);
 }
 private sync(){
  const w=this.w;
  w.clock.night=w.route.hour=Math.min(5,Math.max(1,this.chapter));
  w.melody.notes=Math.min(4,this.water);
  w.teacup.locked=this.i!==13&&this.i!==20&&!this.complete;w.teacup.inSeason=this.i>=13;
  w.restored=this.water===5;
  w.map.cableReleased=this.i>=5;
  w.map.wheelLoaded=this.i>=12;
  w.map.wheelMounted=this.i>=19;
  w.map.shipment=[this.i>6?Infinity:this.i===6?this.distance:0,this.i>12?Infinity:this.i===12?this.distance:0];
 }
 arrived(){if(this.arrivalPending){this.arrivalPending=false;this.save()}}
 private save(){
  if(this.preview)return;
  try{localStorage.setItem(key,JSON.stringify({i:this.i,arrival:this.arrivalPending,bits:this.bits,d:this.distance,energy:this.mystic.snapshot(),tune:this.w.squad.tune,rest:this.w.squad.rest,rush:this.w.squad.rushRest,march:this.w.squad.march}));this.saved=true}catch{this.saved=false}
 }
 revealKeepsake(){
  if(this.i>=2)this.tell('The kalimba made something sparkle nearby!');
 }
 private tell(text:string){this.notice=text;this.ttl=3.2}
 private advance(text:string){
  if(this.complete)return;
  for(const a of this.helpers){a.puppet=false;a.setState('follow');a.vx=a.vz=0}
  // Keep the previous first-colour save key to prevent duplicate milestone rewards.
  if(['push','knots','haul'].includes(this.id))this.mystic.gain(25,'station-'+this.id+'0');
  this.helpers=[];this.snagTime=0;this.freeze=0;this.hazard.reset();this.i++;this.serial++;this.arrivalPending=['net','wrap','valves','joint','sample'].includes(this.id);this.bits=this.distance=this.held=this.lastStop=this.elapsed=0;
  if(!(this.i>=17&&this.i<=19))this.leavePosts();
  if(this.id==='power'){
   const k=this.w.keeper;
   for(let i=this.w.crew.wicks.length;i<8;i++)this.w.crew.spawn(k.x+Math.sin(i),k.z+Math.cos(i),'follow');
  }
  this.encounters.clear();
  if(this.id==='cross'||this.id==='return'){
   // Regroup on the departure bank before the one-way crossing locks behind us.
   const {keeper,crew}=this.w;
   crew.warm(keeper.x,keeper.z,Infinity);
   for(const c of crew.wicks)if(c.lit&&!c.puppet){
    c.setState('follow');c.x=c.px=keeper.x;c.z=c.pz=keeper.z;c.vx=c.vz=0;
   }
  }
  this.sync();this.staff();this.save();this.tell(text);
 }
 get target():P{
  const w=this.w;
  if(this.cargo>=0)return paths[this.cargo].getPoint(this.distance/paths[this.cargo].getLength());
  if(this.id==='cross'||this.id==='return')return w.teacup.steps[w.teacup.side];
  if(this.id==='knots')return this.remaining.sort((a,b)=>dist(a,w.keeper)-dist(b,w.keeper))[0]??knots[0];
  if(this.id==='joint')return {x:this.bits?-1.4:-4.97,z:-74};
  return {x:this.job[2],z:this.job[3]};
 }
 get remaining(){return knots.filter((_,i)=>!(this.bits&(1<<i)))}
 get close(){if(this.id==="cross"||this.id==="return")return dist(this.w.keeper,this.target)<1.6;return dist(this.w.keeper,this.target)<(this.id==='knots'?2.5:this.cargo>=0?4.8:3.6)}
 get hint(){
  if(!this.saved&&this.ttl>0)return 'Storage unavailable · keep this tab open';
  if(this.snag>=0&&this.close)return 'Snow on the track · hold Space or send a Mini with E';
  if(this.warning&&this.close)return this.tug?'Wait for the net to slacken':this.hazard.spec.label+' · Step outside the circle!';
  if(this.ttl>0)return this.notice;
  if(this.complete)return 'Dawn · Explore the valley';
  if(this.id==='wrap'&&dist(this.w.keeper,this.target)<5.4)return 'Circle the well · '+Math.round(this.progress*100)+'%';
  if(this.w.teacup.keeperAboard)return 'Stay aboard';
  if(this.id==='haul'&&this.target.z<=-40.85)return 'Wait at the landing · '+Math.round(this.progress*100)+'%';
  if(!this.close)return 'Follow the marker · '+Math.ceil(dist(this.w.keeper,this.target))+' m';
  switch(this.id){
   case 'knock':return 'Hold Space to answer the tapping';
   case 'pump':return [this.bits&1?'Lever held':'Moss · lever',this.bits&2?'Pin ready':'Ember · pin'].join(' / ')+' · E';
   case 'power':return [this.bits&1?'Frozen':'Frost',this.bits&2?'Powered':'Spark'].join(' / ')+' · E';
   case 'rope':case 'brake':return 'E · Send Moss';
   case 'isolate':return 'E · Send Spark';
   case 'knots':return 'E · '+this.count+' / 3 knots';
   case 'valves':return this.bits===3?'Both green · hold '+(3-this.held).toFixed(1)+' s':(this.bits&1?'Filter ✓':'Filter')+' / '+(this.bits&2?'Orchard ✓':'Orchard')+' · E';
   case 'push':case 'haul':return 'Stay beside the cart · '+this.helpers.length+'/2 · '+Math.round(this.progress*100)+'%';
   case 'cross':case 'return':return this.close?'E · Board the ferry':'Walk to the landing';
   case 'joint':case 'release':return this.open?'E · Now!':'Wait for green · dodge the sweep';
   default:return 'E · '+this.label;
  }
 }
 private friend(role=-1){
  return this.w.crew.wicks.find(a=>a.lit&&!a.puppet&&a.onFoot&&(a.state==='follow'||a.state==='idle')&&(role<0||a.role===role)&&dist(a,this.w.keeper)<8)
 }
 act(){
  if(!this.close||this.complete||this.w.teacup.keeperAboard||this.w.keeper.dazed>0)return;
  if(this.id==='cross'||this.id==='return'){this.w.teacup.boardNow();return}
  if(!['joint','release'].includes(this.id)||this.open)this.gesture=.72;
  // Station jobs choose their specialist independently of the combat filter.
  let role=this.w.crew.selected;
  const pair=this.id==='pump'?[1,0]:this.id==='power'?[2,3]:this.id==='valves'?[0,1]:null;
  if(pair){
   const left=pair.filter((_,j)=>!(this.bits&(1<<j)));
   if(!left.length)return;
   if(!left.includes(role)||!this.friend(role))role=left.find(n=>this.friend(n))??left[0];
  }else if(this.id==='brake'||this.id==='rope')role=1;
  else if(this.id==='isolate')role=3;
  const check=(n:number)=>{
   if(role!==n){this.tell('Select '+(n+1)+' · '+roles[n]);return false}
   const a=this.friend(n);
   if(!a){this.tell('Call a Mini · '+roles[n]);return false}
   const p=this.target;
   if(this.id==='isolate')a.hopTo(p.x+.59,p.z+.24,.5,.72,true);
   this.w.route.burst(p,[0xf67941,0x84da63,0x73e2ff,0xffdf61][n],.92,.26,'blast');
   return true;
  };
  if(this.snag>=0){
   const a=this.friend(role)??this.friend();
   if(!a){this.tell('Call a Mini or hold Space');return}
   const p=this.obstruction!;
   a.hopTo(p.x,p.z,.46,.68,true);this.clearDrift();return;
  }
  switch(this.id){
   case 'flask':this.advance('Play the kalimba to call the Minis. Check the lever and pin.');break;
   case 'pump':case 'power':case 'valves':{
    const a=this.id==='power'?2:this.id==='pump'?1:0,b=this.id==='power'?3:this.id==='pump'?0:1;
    if(role!==a&&role!==b){this.tell('Choose '+(a+1)+' or '+(b+1)+' first');return}
    if(!check(role))return;
    this.mystic.gain(15,this.id+role);
    this.bits|=role===a?1:2;this.staff();if(this.bits!==3||this.id==='valves')this.save();this.ttl=0;
    if(this.bits===3&&this.id!=='valves')this.advance(this.id==='pump'?'Mud and torn netting. Check the filter.':'Two Minis can move the trolley now.');
    break;
   }
   case 'net':this.advance('The wheel is free. The scout is still caught.');break;
   case 'cable':this.advance('Scout · I’m free! Freeze the inlet and connect the power.');break;
   case 'rope':if(check(1)){this.mystic.gain(15,'rope');this.advance('Moss has the rope. Free the crab.')}break;
   case 'knots':if(this.tug)return;this.bits|=1<<knots.indexOf(this.target);this.ttl=0;if(this.bits!==7)this.save();
    if(this.bits===7)this.advance('Well Diver · Three pipes pulling from one stream.');break;
   case 'wheel':this.advance('Orchard Keeper · Give me the heavy end.');break;
   case 'joint':if(this.open){this.bits|=this.bits?2:1;this.elapsed=0;this.hazard.reset();if(this.bits!==3)this.save();if(this.bits===3)this.advance('Both rakes stopped. Hold the brake.');else this.tell('One joint left.')}break;
   case 'brake':if(check(1)){this.mystic.gain(15,'brake');this.advance('Brake held. Clear the intake.')}break;
   case 'debris':this.advance('Branches clear. Disconnect the motor.');break;
   case 'isolate':if(check(3)){this.mystic.gain(15,'isolate');this.advance('Power off. Align the axle.')}break;
   case 'axle':this.advance('Wheel seated. Wait for green.');break;
   case 'release':if(this.open)this.advance('Water is flowing. Check the pump before anyone drinks.');break;
   case 'sample':this.advance('Water Sage · It’s clear. Take the first cup to school.');break;
   case 'cup':this.advance('The first cup · Clean water at last.');break;
  }
 }
 private clearDrift(){
  const p=this.obstruction;if(!p)return;
  this.w.route.burst(p,0xbbefff,1.34,.4,'blast');
  this.bits|=1<<this.snag;this.snagTime=0;this.save();this.ttl=0;
 }
 step(dt:number,ring:boolean){
  const w=this.w,k=w.keeper;
  this.gesture=Math.max(0,this.gesture-dt);
  this.ttl-=dt;
  this.mystic.step(dt);
  this.checkpointTime+=dt;if(this.checkpointTime>=1){this.checkpointTime=0;this.checkpoint()}
  this.encounters.step(dt);
  this.staff();
  for(const {a,p} of this.posts.values()){
   const dx=p.x-a.x,dz=p.z-a.z,s=Math.min(1,dt*5/Math.max(.001,Math.hypot(dx,dz)));
   a.x+=dx*s;a.z+=dz*s;a.vx=dx*s/dt;a.vz=dz*s/dt;
   a.heading=s<1?Math.atan2(dx,dz):Math.PI;
  }
  if(this.freeze>0)this.freeze=Math.max(0,this.freeze-dt);
  else this.elapsed+=dt;
  this.recall=ring&&!w.teacup.keeperAboard?this.recall+dt:0;
  if(this.recall>=.6)w.crew.warm(k.x,k.z,3.2);
  if(this.recall>=1.5){
   this.recall=0;
   // A Mini left behind at the other bank must not lock the brake sequence.
   for(const a of w.crew.wicks){
    if(!a.lit||a.puppet||a.state==='ride'||dist(a,k)<8)continue;
    if(a.working)continue;
    a.x=a.px=k.x;a.z=a.pz=k.z;a.hopTo(k.x+.36*Math.cos(a.id),k.z+.36*Math.sin(a.id),.42,.38,true,0);
   }
  }
  w.teacup.locked=this.i!==13&&this.i!==20&&!this.complete;
  w.map.sluice={stopped:this.i>=15,held:this.i>=16&&this.i<20,clear:this.i>=17,beat:this.beat};
  const zone=this.hazard;
  if(zone.step(this.id,this.elapsed,this.freeze>0,this.bits,k)){
   const {radius,color,push}=zone.spec;
   w.route.burst(zone,color,radius,.32,'blast');
   if(zone.name==='tug')for(const p of this.remaining)w.route.burst(zone,color,1,.45,'link',p);
   for(const c of w.crew.wicks){
    if(!zone.contains(c)||c.puppet||!c.lit||!c.onFoot)continue;
    if(this.id==='joint'){w.crew.hurt(c);continue}
    if(c.state!=='follow')continue;
    const d=dist(c,zone)||1;
    const dest={x:c.x+(c.x-zone.x)/d*.75,z:c.z+(c.z-zone.z)/d*.75};
    w.map.resolveCircle(dest,.24);
    if(!w.map.waterAt(dest.x,dest.z))c.hopTo(dest.x,dest.z,.38,.48,true);
   }
   if(zone.contains(k)&&!k.rolling){
    k.knock(k.x-zone.x,k.z-zone.z||.001,push);
    if(this.id==='joint'){k.dazed=.42;this.tell('Glide out of the marked area!')}
   }
  }
  if(this.id==='knock'){
   this.held=this.close&&ring?this.held+dt:0;
   if(this.held>=.9)this.advance('The elder has a kalimba for you at the spring.');
  }else if(this.id==='wrap'){
   const p=this.target,r=dist(k,p),a=Math.atan2(k.z-p.z,k.x-p.x);
   if(r<1.7||r>5.4){this.angle=undefined;this.turn=0;return}
   if(this.angle!==undefined){const d=a-this.angle;this.turn+=Math.atan2(Math.sin(d),Math.cos(d))}
   this.angle=a;if(this.progress>=1)this.advance('The net is tight. Hold it with Moss.');
  }else if(this.id==='valves'&&this.bits===3){
   this.held=this.close?this.held+dt:0;
   if(this.held>=3)this.advance('Both branches are flowing. Load the wheel.');
  }else if(this.cargo>=0){
   const i=this.cargo;
   const docked=i===1&&this.target.z<=-40.85;
   if(docked&&this.helpers.length){
    for(const a of this.helpers){a.puppet=false;a.setState('follow');a.vx=a.vz=0}
    this.helpers=[];
   }
   while(!docked&&this.helpers.length<2){
    const a=this.friend();if(!a)break;
    a.puppet=true;this.helpers.push(a)
   }
   if(this.snag>=0){
    this.snagTime=ring&&this.close?this.snagTime+dt:0;
    if(this.snagTime>=.72)this.clearDrift();
   }
   const moving=this.snag<0&&this.close&&this.helpers.length===2&&this.helpers.every(a=>dist(a,this.target)<2.4);
   if(moving||docked)this.distance=Math.min(stop[i],this.distance+dt*(i?2.86:1.69)*(w.squad.march>0?1.45:1));
   const p=this.target;
   this.helpers.forEach((a,j)=>{
    const dir=paths[i].getTangent(this.distance/paths[i].getLength());
    const offset=(j?1:-1)*.36;
    const dx=p.x-dir.x*.91+dir.z*offset-a.x,dz=p.z-dir.z*.91-dir.x*offset-a.z;
    const s=Math.min(1,dt*5/Math.max(.001,Math.hypot(dx,dz)));
    a.vx=dx*s/dt;a.vz=dz*s/dt;a.x+=dx*s;a.z+=dz*s;a.heading=Math.atan2(dir.x,dir.z);
   });
   w.map.shipment![i]=this.distance;
   if(this.distance-this.lastStop>2){this.lastStop=this.distance;this.save()}
   if(this.distance>=stop[i]){
    
    this.advance(i?'The wheel reached the dam. Take the passenger ferry.':'The filter is running. Follow the pressure line to the well.');
   }
  }else if(this.id==='cross'||this.id==='return'){
   if(!w.teacup.keeperAboard&&w.teacup.side===(this.id==='cross'?1:0))this.advance(this.id==='cross'?'Stay clear of the rakes. Hit each joint as it retracts.':'Check the water at Spring Square.');
  }
 }
}
