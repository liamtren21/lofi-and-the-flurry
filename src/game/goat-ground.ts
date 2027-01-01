import type {Object3D} from 'three';
import type {ForestMap} from '../world/forest-map.js';

// Sole centres in Julbocken.glb, in BackR, FrontR, BackL, FrontL order.
export const soles=[[-.107,-.236],[-.087,.192],[.106,-.234],[.086,.190]] as const;
export function groundGoat(o:Object3D,map:Pick<ForestMap,'ground'>){
  const {x,z}=o.position, size=o.scale.y, yaw=o.rotation.y;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  let pitch=0,roll=0;
  // Reproject after tilting. The hoof spacing shortens on steep slopes.
  for(let pass=0;pass<3;pass++){
    const cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll);
    let front=0,rear=0,left=0,right=0,base=Infinity;
    for(const [u,v] of soles){
      const side=u*cr*size,forward=(v*cp+u*sr*sp)*size;
      const h=map.ground(x+c*side+s*forward,z+c*forward-s*side);
      if(v>0)front+=h;else rear+=h;
      if(u>0)left+=h;else right+=h;
      base=Math.min(base,h-(u*sr*cp-v*sp)*size);
    }
    if(pass===2){o.position.y=base-.004*size;break;}
    pitch=Math.asin(Math.max(-.55,Math.min(.55,(rear-front)/(.852*size))));
    roll=Math.asin(Math.max(-.45,Math.min(.45,(left-right)/(.386*size*Math.cos(pitch)))));
  }
  o.rotation.set(pitch,yaw,roll,'YXZ');
}
