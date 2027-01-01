import * as T from 'three';
import type {ForestMap} from './forest-map.js';

// Trace each solid against the terrain. A dense local snow surface rolls up
// against the traced contours without increasing the resolution of the valley.
export function snowCollar(map:ForestMap,cliff:T.Object3D){
  const step=12,w=18*step+1,h=7*step+1,count=w*h;
  const distance=new Float32Array(count).fill(4);
  const stamp=(x:number,z:number)=>{
    const u=(x+9)*step,v=(z-41)*step;
    if(u<0||v<0||u>w-1||v>h-1)return;
    const i=Math.round(u),j=Math.round(v);
    distance[i+j*w]=0;
  };
  for(const child of cliff.children){
    if(!(child instanceof T.Mesh))continue;
    const g=child.geometry as T.BufferGeometry,p=g.attributes.position,idx=g.index;
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),hits=[new T.Vector3(),new T.Vector3()];
    const read=(v:T.Vector3,i:number)=>{
      v.fromBufferAttribute(p,idx?idx.getX(i):i).applyMatrix4(cliff.matrix);
      v.y-=map.ground(v.x,v.z)+.16;
    };
    for(let i=0;i<(idx?.count??p.count);i+=3){
      read(a,i);read(b,i+1);read(c,i+2);
      if(Math.min(a.y,b.y,c.y)>0||Math.max(a.y,b.y,c.y)<=0)continue;
      let k=0;
      for(const [s,t] of [[a,b],[b,c],[c,a]])if((s.y>0)!==(t.y>0))
        hits[k++].lerpVectors(s,t,s.y/(s.y-t.y));
      const [u,v]=hits,steps=Math.max(1,Math.ceil(u.distanceTo(v)*step*1.5));
      for(let j=0;j<=steps;j++)stamp(u.x+(v.x-u.x)*j/steps,u.z+(v.z-u.z)*j/steps);
    }
  }
  for(const dir of [1,-1]){
    for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
      const q=dir===1?j*w+i:count-1-j*w-i;
      distance[q]=Math.min(distance[q],distance[q-dir]+1/step,distance[q-dir*w]+1/step,
        distance[q-dir*w-1]+Math.SQRT2/step,distance[q-dir*w+1]+Math.SQRT2/step);
    }
  }
  const positions=[],shades=[],faces=[],drifts=[];
  const smooth=T.MathUtils.smoothstep;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=-9+i/step,z=41+j/step,q=i+j*w;
    let d=0;
    for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)
      d+=distance[T.MathUtils.clamp(j+a,0,h-1)*w+T.MathUtils.clamp(i+b,0,w-1)]/25;
    const variation=.5+.24*Math.sin(4*x+2*z)+.19*Math.cos(z*7-x*3)+.07*Math.sin(13*x+z*8);
    const fade=smooth(Math.min(i,j,w-1-i,h-1-j),0,10);
    const shoulder=Math.exp(-((d/(.48+.26*variation))**2))*fade;
    const crease=Math.exp(-((d/.195)**2))*fade;
    const lift=shoulder*(.115+.185*variation)-.014*crease;
    positions.push(x,map.ground(x,z)+lift-.012,z);
    const shade=1-.24*crease-.08*shoulder;
    shades.push(shade*.98,shade,shade*1.015);drifts.push(lift*.65);
    if(i&&j)faces.push(q-w-1,q-1,q,q-w-1,q,q-w);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(shades,3));
  g.setAttribute('drift',new T.Float32BufferAttribute(drifts,1));
  g.setAttribute('bed',new T.BufferAttribute(new Float32Array(count).fill(2.5),1));
  g.setAttribute('warmth',new T.BufferAttribute(new Float32Array(count),1));
  g.setAttribute('wave',new T.BufferAttribute(new Float32Array(count*4),4));
  g.setIndex(faces);g.computeVertexNormals();
  return g;
}
