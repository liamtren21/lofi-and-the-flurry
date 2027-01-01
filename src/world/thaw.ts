import {AUTHORED_PLACES} from './authored-places.js';
import type {LightField} from '../light/light-field.js';

const crossing=AUTHORED_PLACES.find(p=>p.kind==='picnic')!;
const lamps=[-1.085,1.085].map(u=>{
  const c=Math.cos(crossing.yaw),s=Math.sin(crossing.yaw);
  return {x:crossing.x+u*c+.78*s,z:crossing.z-u*s+.78*c,y:2.834,radius:3.85,intensity:.65};
});
const serviceLights=[
  {...AUTHORED_PLACES.find(p=>p.kind==='well')!,stage:3,dx:1.34,dz:.71,y:2.64},
  {...AUTHORED_PLACES.find(p=>p.kind==='stump')!,stage:4,dx:1.47,dz:-.35,y:2.53},
  {x:-3.9,z:-76.45,yaw:.25,stage:5,dx:2.68,dz:1.28,y:3.78}
].flatMap(p=>[-1,1].map(s=>({
  x:p.x+s*p.dx*Math.cos(p.yaw)+p.dz*Math.sin(p.yaw),
  z:p.z-s*p.dx*Math.sin(p.yaw)+p.dz*Math.cos(p.yaw),
  y:p.y,stage:p.stage,radius:4.12,intensity:.71
})));
// Render-only spill. Do not reveal enemies or change light puzzle checks.
export function crossingLight(light:LightField,stage:number){
  if(stage>=2)for(const lamp of lamps)light.addDrawn(lamp);
  for(const lamp of serviceLights)if(stage>=lamp.stage)light.addDrawn(lamp);
}

import type {NightWorld} from '../game/night-world.js';

// Shared by the simulation, scenery and water material. The prologue also
// sets crown=true, so it must never count as the final restoration.
export function waterStage(w:Pick<NightWorld,'clock'|'route'|'winter'|'restored'>){
  const quest=(w as NightWorld).valley; if(quest)return quest.water;
  const n=w.clock.night;
  if(w.restored || n>5 || (n===5 && w.winter.crown===true)) return 5;
  return Math.max(0,Math.min(5,Math.max(n-1,w.route.done?w.route.hour:0)));
}

export class Thaw {
  stage=0;
  elapsed=0;
  front=0;
  clean=0;
  advance(stage:number,dt:number,reset=false){
    if(this.stage!==stage)this.elapsed=0;
    this.stage=stage;
    this.elapsed=reset?1:Math.min(1,this.elapsed+dt/(stage===5?6:2.8));
    const running=stage>=2;
    this.front=running?(reset?1:Math.min(1,this.front+dt/6)):0;
    this.clean=stage>=5?(reset?1:Math.min(1,this.clean+dt/3)):0;
  }
  // The brook bends east then south. This monotonic projection gives both
  // banks and the terminal pool a common arrival time.
  arrival(x:number,z:number){
    return Math.max(.04,Math.min(.94,.06+(x+14.5+(9.6-z)*.72)*.032));
  }
  wet(x:number,z:number){return this.front>=this.arrival(x,z)}
}

