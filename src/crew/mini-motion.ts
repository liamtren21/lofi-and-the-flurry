import type {Doll} from '../render/kottar-rig.js';
import type {Wick} from './wick.js';
import type {Keeper} from '../keeper/keeper.js';


const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const wrap=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));
// Ember bounds, Moss takes longer planted steps, Frost glides, Spark scurries.
const styles=[
 {stride:.85,lean:.19},
 {stride:.92,lean:.13},
 {stride:.87,lean:.11},
 {stride:.77,lean:.17}
];
export class MiniMotion {
 private x=NaN; private z=NaN; private yaw=0;
 private pace=0; private bank=0; private gaze=0;
 private waiting=0; private stepping=false;
 reset(){this.x=NaN;this.waiting=this.pace=this.bank=this.gaze=0;this.stepping=false}
 pose(d:Doll,w:Wick,k:Keeper,dt:number,time:number,work:boolean){
  const m=d.model,{x,z}=m.position,s=styles[w.role];
  const dist=Math.hypot(x-this.x,z-this.z);
  const fresh=!Number.isFinite(dist)||dist>1.5;
  if(fresh){this.yaw=w.heading;this.pace=Math.hypot(w.vx,w.vz)}
  const travel=fresh?0:dist;
  this.x=x;this.z=z;
  const ease=1-Math.exp(-dt*14);
  const actual=dt>0?Math.min(8,travel/dt):this.pace;
  this.pace+=(actual-this.pace)*ease;
  this.stepping=this.pace>(this.stepping?.12:.26);
  this.waiting=this.stepping?0:this.waiting+dt;
  const run=clamp((this.pace-.65)/3.55);
  const turn=wrap(w.heading-this.yaw);
  this.yaw=w.heading;
  this.bank+=(Math.max(-1,Math.min(1,turn/Math.max(.001,dt*6)))-this.bank)*ease;
  const gaze=wrap(Math.atan2(k.x-x,k.z-z)-w.heading);
  const attention=clamp((this.waiting-.17-w.seed*.39)*3);
  const glance=Math.max(0,Math.sin(time*1.38+w.seed*42))**6;
  const look=work?0:attention*(Math.max(-.58,Math.min(.58,gaze))*.84+glance*(w.seed-.5)*.8)+this.bank*.26;
  this.gaze+=(look-this.gaze)*(1-Math.exp(-dt*9));
  if(work)d.pose('Work',dt,undefined,.94+.14*w.seed);
  else if(this.stepping)d.pose('Walk',dt,undefined,1,.12);
  else d.pose('Idle',dt,undefined,.83+.31*w.seed,.16);
  if(this.stepping)d.stepLegs(dt,travel,work?'carry':'mini',!work,.85/s.stride);
  d.accent('Head',work?.11:-attention*(k.ringing?.31:.13)-.06*run,this.gaze,.065*attention*glance);
  d.accent('Chest',work?.19*run:s.lean*run,.09*this.bank,-.16*this.bank*run);
 }
}
