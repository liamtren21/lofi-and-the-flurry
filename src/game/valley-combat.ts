import type {NightWorld} from './night-world.js';
import {Local,type Species} from './delivery.js';
import type {Wick} from '../crew/wick.js';

export const forms=['Volcanic','Slime','Silver Surfer','Zeues'];
export type Energy={charge:number,legend:number,earned:string[]};
type LegacyEnergy={power:number[],remaining:number[],legend:number,earned:string[]};
export const legendSeconds=15;
export class Mystic {
 charge=0;
 legend=0;
 private earned=new Set<string>();
 private down=new Set<Wick>();
 message='';ttl=0;
 constructor(private w:NightWorld,data?:Energy|LegacyEnergy){
  if(!data)return;
  const clamp=(v:number,n:number)=>Number.isFinite(v)?Math.min(n,Math.max(0,v)):0;
  // Old saves keep the average progress and the longest unexpired transformation.
  this.charge='charge' in data?clamp(data.charge,100):
   Math.round([0,1,2,3].reduce((sum,i)=>sum+clamp(data.power?.[i],100),0)/4);
  this.legend=clamp(data.legend,legendSeconds);
  if('remaining' in data&&Array.isArray(data.remaining))
   for(const t of data.remaining)this.legend=Math.max(this.legend,clamp(t,legendSeconds));
  if(Array.isArray(data.earned))this.earned=new Set(data.earned);
 }
 snapshot():Energy{return {charge:this.charge,legend:this.legend,earned:[...this.earned]}}
 gain(amount:number,job?:string){
  if(job&&this.earned.has(job))return;
  if(job)this.earned.add(job);
  if(this.legend>0||this.ready)return;
  this.charge=Math.min(100,this.charge+amount);
  if(this.ready)this.say('Sui Legend ready');
 }
 say(s:string){this.message=s;this.ttl=2}
 get ready(){return this.charge>=100&&this.legend===0}
 activate(){
  if(this.legend>0)return false;
  if(!this.ready){this.say('Team charge · '+this.charge+'%');return false}
  this.legend=legendSeconds;this.charge=0;
  this.ttl=0;
  return true;
 }
 step(dt:number){
  this.ttl-=dt;this.legend=Math.max(0,this.legend-dt);
  for(const c of this.w.crew.wicks){
   if(c.state==='snuffed')this.down.add(c);
   else if(c.lit&&this.down.delete(c))this.gain(20);
  }
 }
}

// The valley owns spawns. Delivery supplies movement, contact, telegraphs and recall only.
export class ValleyEncounters {
 private phase='';
 private waves=0;
 constructor(private w:NightWorld){}
 clear(){
  const r=this.w.route;
  r.release(this.w);
  for(const c of this.w.crew.wicks)if(c.state==='fight')c.setState('follow');
  r.shots.length=r.acorns.length=r.locals.length=0;
 }
 private spawn(kind:Species,x:number,z:number){
  const m=this.w.map;
  for(let j=0;j<32;j++){
   const px=x+Math.sin(j*2.4)*j*.14,pz=z+Math.cos(j*2.4)*j*.14;
   if(m.isClear(px,pz,.48)&&!m.waterAt(px,pz)){
    const a=new Local(kind,px,pz);a.time=1.35;this.w.route.locals.push(a);return;
   }
  }
 }
 step(dt:number){
  const w=this.w,q=w.valley!,r=w.route;
  if(q.id!==this.phase){
   this.phase=q.id;this.clear();this.waves=0;
   if(q.id==='net')this.spawn('Ekorre',2,18);
   if(q.id==='wrap')this.spawn('Vante',-5,-6);
   if(q.id==='valves')this.spawn('Halmkalv',27,-36);
   if(q.id==='joint')this.spawn('Skata',-2,-63);
  }
  if(q.cargo>=0&&q.distance>=(this.waves?16:1)&&this.waves<=q.cargo){
   const p=q.target;
   this.spawn(q.cargo===0?'Igelkott':this.waves?'Skata':'Halmkalv',p.x+(q.cargo?-4:2),p.z+(q.cargo?1:-3));
   this.waves++;
  }
  r.step(w,dt);r.defend(w,dt);
 }
}
