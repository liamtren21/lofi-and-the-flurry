import { GUNNAR_HOUSE, HOMES } from './props.js';
import type { ForestMap } from './forest-map.js';
import type { NightWorld } from '../game/night-world.js';

export function nearestPost(map:ForestMap, p:{x:number;z:number}) {
  let best=Infinity, post=-1;
  for(const l of map.lanterns){
    const d=Math.hypot(l.x-p.x,l.z-p.z);
    if(!l.beacon && d<best){best=d;post=l.id;}
  }
  return post;
}

// Use the same ordering as the home attribute on roof bulbs, followed by cottages and Gunnar.
export class VillageLight {
  readonly levels:number[]=[];
  readonly elapsed:number[]=[];
  readonly paths;
  constructor(map:ForestMap){
    const lots=[...map.props.houses,map.props.chapel,...map.props.cottages,GUNNAR_HOUSE];
    this.paths=lots.map((lot,i)=>{
      const post=nearestPost(map,lot);
      const l=map.lanterns.find(l=>l.id===post)!;
      const special=i===HOMES.length+3 || i===lots.length-1;
      const porch=i===HOMES.length-1?7.5:2.55;
      const x=lot.x+Math.sin(lot.yaw)*porch,z=lot.z+Math.cos(lot.yaw)*porch;
      const dx=special?0:x-l.x,dz=special?0:z-l.z;
      this.elapsed.push(0); this.levels.push(0);
      return {post,x,z,dx,dz,delay:Math.min(2.65,Math.hypot(dx,dz)/10)+.04*(i%4)};
    });
  }

  update(sim:NightWorld,dt:number,celebrate:boolean){
    for(const [i,path] of this.paths.entries()){
      const on=celebrate || (i<HOMES.length ? sim.homes[i].lit
        : i===HOMES.length+3 ? sim.wellHouseLit
        : i===this.paths.length-1 ? sim.route.lights>=3 || !!sim.route.visitor
        : sim.lanterns.list[path.post].lit);
      // More recovered notes bring the glow down each newly lit path sooner.
      const tempo=1+.075*(sim.melody?.notes??0);
      const t=this.elapsed[i]=on?Math.min(path.delay+1.4,this.elapsed[i]+dt*tempo):0;
      const v=Math.max(0,Math.min(1,(t-path.delay)/.95));
      this.levels[i]=on?v*v*(3-2*v):Math.max(0,this.levels[i]-3*dt);
    }
  }

  // One vertex lookup per ground sample. Only the travelling crest lights the connecting snow.
  field(map:ForestMap){
    const cols=map.heightColumns, rows=map.heightRows, data=new Float32Array(cols*rows*4);
    for(const [i,{x,z,dx,dz,delay}] of this.paths.entries()){
      const ox=x-dx-map.heightOrigin.x,oz=z-dz-map.heightOrigin.z;
      for(let b=Math.max(0,Math.floor(oz+Math.min(0,dz)-3));b<Math.min(rows,oz+Math.max(0,dz)+3);b++){
        for(let a=Math.max(0,Math.floor(ox+Math.min(0,dx)-3));a<Math.min(cols,ox+Math.max(0,dx)+3);a++){
          const u=a-ox,v=b-oz;
          const f=Math.max(0,Math.min(1,(u*dx+v*dz)/Math.max(.001,dx*dx+dz*dz)));
          const width=Math.max(0,1-((u-f*dx)**2+(v-f*dz)**2)/8)**2;
          const k=4*(b*cols+a);
          if(width<=data[k+2])continue;
          data[k]=i;data[k+1]=delay*f;data[k+2]=width;
          data[k+3]=Math.max(0,1-((u-dx)**2+(v-dz)**2)/9)**2;
        }
      }
    }
    return data;
  }
}
