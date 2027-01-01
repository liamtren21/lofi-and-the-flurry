type Point=[number,number];
export const loads:Point[][]=[
  [[-2,10],[-2,11.5],[-4,13.5],[-4.5,13.5],[-6.5,11.5],[-6.5,11]],
  [[34,-40],[33.5,-40],[31,-37.5],[15.5,-37.5],[15,-37],[6.5,-37],[5.5,-38],[5,-38],[3,-40],[3,-41],[3,-50],[3,-51],[2.5,-51.5],[2.5,-54.5],[2,-55],[2,-56],[1,-57],[1,-61],[0,-62],[0,-63],[-1,-64],[-1,-73]]
];

// Service bays are unpaved. The last leg is travelled empty.
export const bays:Point[]=[[-5.87,9.81],[.05,-73.85]];
// Leave the ferry span unpaved.
export const haulLanes=[loads[0],loads[1].slice(0,10),loads[1].slice(10)].map(line=>({
 width:1.52,points:line.map(([x,z])=>({x,z}))
}));
export function haulClearance(x:number,z:number){
  if((x+5.87)**2+(z-9.81)**2<1.18||(x-.05)**2+(z+73.85)**2<1.18)return true;
  if(onFootway(x,z))return true;
  if(z>14||z< -74||x< -8||x>35||(z<9&&z> -36))return false;
  for(const {points} of haulLanes)for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=b.x-a.x,dz=b.z-a.z;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
    if((x-a.x-dx*t)**2+(z-a.z-dz*t)**2<.91)return true;
  }
  return false;
}

function lane(width:number,...line:Point[]){
  return {width,points:line.map(([x,z])=>({x,z}))};
}
const loop=Array.from({length:33},(_,i):Point=>[3.72*Math.sin(i*Math.PI/16),30+3.72*Math.cos(i*Math.PI/16)]);
export const footways=[
  lane(1.69,...loop),
  lane(1.72,[0,24],[0,26.28]),
  lane(1.66,[0,33.72],[.16,35.46],[.6,37.45]),
  lane(1.36,[-3.72,30],[-6.6,29.5],[-10.3,28.7],[-15,28.37],[-19,27.9],[-22.7,27.2],[-24.2,25.7],[-24.9,24.5]),
  lane(1.34,[-1.42,-12.04],[-3.3,-11.32],[-4.9,-11.36],[-6.25,-12.08]),
  lane(1.38,[34,-40],[34.2,-40.99],[34.56,-41.5],[34.88,-42.6]),
  lane(1.19,[-1,-73],[-1.41,-74.1],[-2.15,-74.69]),
  lane(1.16,[-1.45,-40.45],[-.7,-40.1],[1.2,-40.3],[2.12,-40.2],[3,-40]),
  lane(1.18,[-1.82,-50.12],[-.6,-50],[.65,-50.04],[1.53,-50.6],[3,-51]),
  lane(1.26,[-2,10],[-1.36,10]),
];
const edges=footways.flatMap(({points,width})=>points.slice(1).map((b,i)=>{
  const a=points[i],dx=b.x-a.x,dz=b.z-a.z,r=width*.5+.12;
  return {x:a.x,z:a.z,dx,dz,r,min:Math.min(a.z,b.z)-r,max:Math.max(a.z,b.z)+r};
}));
export function onFootway(x:number,z:number){
  for(const e of edges){
    if(z<e.min||z>e.max)continue;
    const u=x-e.x,v=z-e.z,t=Math.max(0,Math.min(1,(u*e.dx+v*e.dz)/(e.dx*e.dx+e.dz*e.dz)));
    if((u-e.dx*t)**2+(v-e.dz*t)**2<e.r*e.r)return true;
  }
  return false;
}

