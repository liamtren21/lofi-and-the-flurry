import type {Sfx} from './sfx.js';
import type {WinterSound} from './winter-foley.js';
import {keys} from './kalimba-keys.js';
import type {NightWorld} from '../game/night-world.js';
import type {ValleyQuest} from '../game/valley-quest.js';

// Damped resonators and filtered impacts. Cache the short sounds on first use.
const cues={
 knock:[580,1.98,.18,.14],flask:[659.25,1,.91,.02],tine:[523.25,1,.86,.02],pump:[183,1.83,.21,.42],
 net:[436,.41,.17,.93],cable:[265,1.71,.29,.34],power:[145,2.35,.38,.11],
 push:[122,.71,.12,.54],wrap:[305,.62,.22,.66],rope:[190,1.46,.23,.46],
 knots:[510,1.52,.16,.39],valves:[338,.71,.27,.33],wheel:[132,.64,.3,.55],
 haul:[95,1.29,.15,.52],cross:[215,1.24,.3,.56],joint:[490,.46,.26,.29],
 brake:[210,.32,.35,.71],debris:[111,1.78,.28,.96],isolate:[302,.26,.42,.12],
 axle:[161,1.09,.35,.38],release:[296,1.58,.6,.24],return:[265,.65,.42,.42],
 sample:[436,2.24,.2,.15],cup:[765,1.48,.44,.07],end:[643,1.39,.29,.04],
 tug:[238,.37,.36,.48],claw:[383,.33,.25,.78],splash:[510,.32,.42,.84],
 left:[143,1.52,.32,.64],right:[198,.48,.29,.54],jet:[763,.46,.36,.83],spin:[107,3.5,.46,.35],
 warn:[216,1.44,.36,.26],green:[946,1.13,.22,.05],legend:[161,4.8,.94,.14],
 frost:[1160,.54,.55,.2],heal:[433,1.84,.51,.06],rush:[180,2.64,.33,.5],
 ready:[764,1.23,.24,.03],snow:[99,.62,.31,.99],well:[394,.54,.5,.09]
} as const;
type Cue=keyof typeof cues;
export function renderCue(name:Cue,rate:number){
 const [hz,ratio,time,noise]=cues[name],samples=new Float32Array(Math.ceil(rate*time));
 let phase=0,grain=0,seed=hz;
 for(let i=0;i<samples.length;i++){
  const t=i/rate,u=t/time;
  phase+=Math.PI*2*hz*(1+(ratio-1)*u*u)/rate;
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  grain+=.24*(seed/2147483648-1-grain);
  if(name==='tine'||name==='flask'){
   const attack=Math.min(1,t/.003),tail=(1-u)**2;
   samples[i]=attack*tail*(.82*Math.sin(phase)*Math.exp(-2.6*t)+.22*Math.sin(phase*5.91)*Math.exp(-28*t)+.13*Math.sin(phase*2.01)*Math.exp(-11*t)+grain*.16*Math.exp(-105*t));
   continue;
  }
  const body=Math.sin(phase)+.38*Math.sin(phase*2.37)*Math.exp(-7*u)+.18*Math.sin(phase*4.08)*Math.exp(-16*u);
  samples[i]=Math.min(1,t/.004)*(1-u)**3*(body*(1-noise)+grain*noise*2);
 }
 return samples;
}
const materials:Partial<Record<Cue,WinterSound>>={
 flask:'parcel',pump:'ratchet',net:'brush',cable:'loose',power:'spark',push:'wheel',
 wrap:'rope',rope:'rope',knots:'loose',valves:'ratchet',wheel:'plank',haul:'wheel',
 joint:'block',brake:'ratchet',debris:'briar',isolate:'spark',axle:'block',
 release:'water',sample:'drop',cup:'water',cross:'plank',return:'plank'
};
export class ValleyFoley{
 private bank=new Map<Cue,AudioBuffer>();
 private active=new Set<AudioBufferSourceNode>();
 private prev?:ValleyQuest;
 private job='';private bits=0;private distance=0;private ring=false;
 private impact=false;private danger=false;private green=false;private rest=0;private legend=0;
 private previousTarget={x:0,z:0};
 private prevWater=0;private progress=0;private ferry=false;private blocked=false;
 private fallen=new WeakSet<object>();
 private nextCall=0;private nextWarning=0;
 constructor(private ctx:AudioContext,private out:GainNode){}
 pluck(index:number,speaking:boolean){
  this.play('tine',speaking?.055:.17,keys[index][3]/cues.tine[0]);
 }
 play(name:Cue,level=.17,rate=1,delay=0){
  if(this.ctx.state!=='running'||(name!=='tine'&&this.active.size>=12))return;
  let buffer=this.bank.get(name);
  if(!buffer){
   const a=renderCue(name,24000);
   buffer=this.ctx.createBuffer(1,a.length,24000);buffer.getChannelData(0).set(a);this.bank.set(name,buffer);
  }
  const s=this.ctx.createBufferSource(),g=this.ctx.createGain();
  s.buffer=buffer;s.playbackRate.value=rate;g.gain.value=level;
  s.connect(g).connect(this.out);this.active.add(s);
  s.onended=()=>{s.disconnect();g.disconnect();this.active.delete(s)};
  s.start(this.ctx.currentTime+delay);
 }
 stop(){for(const s of this.active)s.stop();this.active.clear();this.ring=false}
 update(w:NightWorld,live:boolean,speaking:boolean,fx?:Sfx){
  const q=w.valley;
  if(!q){this.prev=undefined;return}
  const now=this.ctx.currentTime,s=w.squad,k=w.keeper;
  const same=q===this.prev,changed=same&&q.id!==this.job;
  const level=speaking?.055:.17;
  const target=q.target;
  const cue=(name:WinterSound,p:{x:number,z:number},gain:number,rate=1,gap=.17,delay=0)=>
   fx?.winter(name,p,gain*(speaking?.38:k.ringing?.65:1),rate,gap,delay);
  if(changed||same&&q.bits!==this.bits){
   const sound=materials[this.job as Cue];
   if(sound)cue(sound,this.previousTarget,.32,.93+.055*q.count);
   if(q.water>this.prevWater)cue('water',this.previousTarget,.32,.84,.4,.22);
  }
  if(changed){
   if(!fx||!materials[this.job as Cue]||this.job==='flask'||this.job==='cup')this.play(this.job as Cue,level);
   if(this.job==='cup'){this.play('end',.15,1,.24);this.play('end',.1,1.1,.43)}
  }else if(same&&this.bits!==q.bits&&(!fx||q.cargo>=0||!materials[q.id as Cue]))this.play(q.cargo>=0?'snow':q.id,level,1+.07*q.count);
  if(live&&same){
   if(q.mystic.legend>this.legend){this.play('legend',.18);this.play('frost',.12,.85,.45);this.play('heal',.14,1.24,.53)}
   if(s.rest>this.rest)this.play((['knock','wheel','frost','heal','rush'] as const)[s.tune],level);
   if(this.rest>0&&!s.rest)this.play('ready',.07);
   if(q.i<2&&k.ringing&&(!this.ring||now>=this.nextCall)&&now>=this.nextCall-.85){
    this.play('knock',.135);this.play('knock',.09,.89,.174);this.nextCall=now+1.35;
   }
   if(q.cargo>=0&&q.distance-this.distance>.96){
    this.distance=q.distance;cue('wheel',target,.29,q.id==='haul'?.81:1.08,.23);
   }
   const nearby=q.close||q.hazard.contains(k);
   const danger=nearby&&q.hazard.warning>0;
   const hit=nearby&&q.hazard.flash>0;
   if(hit&&!this.impact)this.play(q.hazard.name,.22);
   this.impact=hit;
   const green=q.close&&(q.id==='joint'||q.id==='release')&&q.open;
   if(danger&&!this.danger&&now>this.nextWarning){this.play('warn',.15);this.nextWarning=now+.75}
   if(green&&!this.green)this.play('green',.12);
   this.danger=danger;this.green=green;
   if(!changed&&q.id==='wrap'&&Math.floor(q.progress*6)>Math.floor(this.progress*6))
    cue('rope',target,.28,.78+.42*q.progress,.28);
   if(!changed&&q.id==='valves'&&q.bits===3&&Math.floor(q.held)>Math.floor(this.progress))
    cue('clock',target,.19,.92+.09*q.held);
   if(q.cargo>=0&&q.snag>=0&&!this.blocked)cue('snow',target,.41,.69);
   if(w.teacup.ferrying!==this.ferry)cue('rope',w.teacup,.33,this.ferry?.79:1.13);
   for(const mini of w.crew.wicks){
    if(mini.state==='snuffed'){
     if(!this.fallen.has(mini)){this.fallen.add(mini);cue('puff',mini,.34,.78,.26)}
    }else if(mini.lit&&this.fallen.delete(mini))cue('spring',mini,.27,1.14,.18);
   }
  }
  if(!same)this.fallen=new WeakSet();
  this.previousTarget.x=target.x;this.previousTarget.z=target.z;
  this.prevWater=q.water;this.progress=q.id==='valves'?q.held:q.progress;
  this.blocked=q.cargo>=0&&q.snag>=0;this.ferry=w.teacup.ferrying;
  if(!same||changed)this.distance=q.distance;
  this.prev=q;this.job=q.id;this.bits=q.bits;this.rest=s.rest;this.legend=q.mystic.legend;this.ring=live&&k.ringing;
 }
}
