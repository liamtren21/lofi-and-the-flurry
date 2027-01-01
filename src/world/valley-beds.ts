import {pathDistance} from './props.js';
import {smoothstep} from '../util/math.js';
import type {ForestMap} from './forest-map.js';


type Point=[number,number];
type Cut={stage:number,r:number,points:Point[]};
// A metre grid drives footing. A finer field preserves shallow furrows at oblique angles.
// Red = cross section, green = opening chapter, blue = downstream travel, alpha = exposed soil.
export class ValleyBeds {
  readonly x=-30;
  readonly z=-82;
  readonly unit=.125;
  readonly width=584;
  readonly rows=944;
  readonly pixels=new Uint8Array(this.width*this.rows*4);
  readonly contact=new Uint8Array(this.width*this.rows);
  contactVersion=0;
  // Bake a soft, elliptical footprint in world space, independent of camera and sun.
  seat(x:number,z:number,rx:number,rz:number,yaw:number){
    const radius=1.55*Math.max(rx,rz)+.09,c=Math.cos(yaw),s=Math.sin(yaw);
    const i0=Math.max(0,Math.floor((x-radius-this.x)/this.unit)),i1=Math.min(this.width-1,Math.ceil((x+radius-this.x)/this.unit));
    const j0=Math.max(0,Math.floor((z-radius-this.z)/this.unit)),j1=Math.min(this.rows-1,Math.ceil((z+radius-this.z)/this.unit));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const dx=this.x+i*this.unit-x,dz=this.z+j*this.unit-z;
      const d=Math.hypot((dx*c-dz*s)/(rx+.045),(dx*s+dz*c)/(rz+.045)),k=j*this.width+i;
      this.contact[k]=Math.max(this.contact[k],Math.round(255*Math.min(1,rx*8)*(1-smoothstep(.36,1.58,d))));
    }
    this.contactVersion++;
  }
  readonly cuts:Cut[]=[];
  constructor(){
    const cut=(stage:number,r:number,...points:Point[])=>this.cuts.push({stage,r,points});
    // Only the downhill spillway is an open channel. Pressurised lines are
    // buried and the nursery flumes have their own grade above the soil.
    cut(5,1.29,[-3.9,-76.45],[-3.52,-74.84],[-3.44,-73.44],[-4.1,-72.3],[-5.6,-71.4],[-6.62,-70.52]);
    for(const c of this.cuts)this.trace(c);
    // Wide dry apron, stepped orchard beds and flanking gravel in the spillway yard.
    for(let j=0;j<this.rows;j++){
      const z=this.z+j*this.unit;
      if(!((z>=-47&&z<=-36)||(z>=23&&z<=36)||(z>=-80&&z<=-69)))continue;
      for(let i=0;i<this.width;i++){
        const x=this.x+i*this.unit,k=4*(j*this.width+i);
        const d=z>20 ? Math.hypot(x,z-30)-3.31 : z< -60 ?
          Math.hypot((x+3.6)*.86,z+74.4)-2.83 :
          Math.hypot(x-35,z+43.25)-2.26;
        this.pixels[k+3]=Math.max(this.pixels[k+3],Math.round(220*(1-smoothstep(-.5,1,d))));
      }
    }
  }
  private trace({points,r,stage}:Cut){
    const lengths=points.slice(1).map(([x,z],i)=>Math.hypot(x-points[i][0],z-points[i][1]));
    const total=lengths.reduce((a,b)=>a+b,0);
    let walked=0;
    lengths.forEach((len,n)=>{
      const [x,z]=points[n],[ex,ez]=points[n+1],dx=ex-x,dz=ez-z;
      const reach=r*2.45;
      for(let j=Math.ceil((Math.min(z,ez)-reach-this.z)/this.unit);j<=(Math.max(z,ez)+reach-this.z)/this.unit;j++)
        for(let i=Math.ceil((Math.min(x,ex)-reach-this.x)/this.unit);i<=(Math.max(x,ex)+reach-this.x)/this.unit;i++){
          if(i<0||j<0||i>=this.width||j>=this.rows)continue;
          const u=this.x+i*this.unit-x,v=this.z+j*this.unit-z;
          const t=Math.max(0,Math.min(1,(u*dx+v*dz)/(len*len)));
          const bend=.12*Math.sin(1.75*x+1.75*u+.84*(z+v))+.058*Math.sin(3.7*(z+v)-2.35*(x+u));
          const d=Math.hypot(u-t*dx,v-t*dz)/(r*(1+bend)),k=(j*this.width+i)*4;
          const strength=Math.round(255*Math.max(0,1-d*.5));
          if(strength<=this.pixels[k])continue;
          this.pixels[k]=strength;
          this.pixels[k+1]=stage*48;
          this.pixels[k+2]=Math.round(255*(walked+t*len)/total);
          this.pixels[k+3]=Math.round(255*(1-smoothstep(.8,1.82,d)));
        }
      walked+=len;
    });
  }
  section(x:number,z:number){
    const i=Math.round((x-this.x)/this.unit),j=Math.round((z-this.z)/this.unit);
    return i<0||j<0||i>=this.width||j>=this.rows?0:this.pixels[(j*this.width+i)*4]/255;
  }
  sculpt(map:ForestMap,h:Float32Array,clearance:Float32Array){
    for(let i=0;i<h.length;i++){
      const x=map.heightOrigin.x+i%map.heightColumns,z=map.heightOrigin.z+Math.floor(i/map.heightColumns);
      const v=this.section(x,z);
      if(v===0||!clearance[i]||map.waterAt(x,z,.5)||map.onBridge(x,z))continue;
      const protect=smoothstep(.15,1.05,Math.min(map.trailDistance(x,z),pathDistance(x,z)))*clearance[i];
      // The tail drops below the culvert sill, including the last metre
      // where the original snow bank sloped back towards the wheel.
      const sill=(1-smoothstep(-6.95,-5.35,x));
      h[i]-=protect*sill*.135*smoothstep(.17,.67,v);
      h[i]+=protect*(.057*smoothstep(.04,.27,v)*(1-smoothstep(.32,.58,v))-.15*smoothstep(.37,.94,v));
    }
  }
}
