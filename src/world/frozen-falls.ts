import {contactFrost} from './contact-frost.js';
import * as T from 'three';
import * as N from 'three/tsl';
import type {NightRender} from '../render/night-material.js';
import {hash2} from '../util/random.js';

export function makeIce(night:NightRender){
  const p=N.positionWorld,mask=N.uv(),bare=mask.x.oneMinus();
  const crust=night.surfaceRelief(3.6),grain=night.surfaceRelief(.77,.35);
  const fold=p.y.add(p.x.mul(.18)).add(p.z.mul(.13)).add(p.x.mul(1.41).sin().mul(.17)).add(crust.mul(.24));
  const vein=fold.mul(1.86).fract().sub(.5).abs().smoothstep(.012,.074).oneMinus();
  const seam=p.x.mul(.83).add(p.y.mul(.28)).add(p.z.mul(.63)).add(fold.mul(3.2).sin().mul(.06)).add(crust.mul(.22));
  const cut=seam.fract().sub(.5).abs().smoothstep(.003,.021).oneMinus().mul(crust.smoothstep(.41,.67));
  const detail=crust.sub(.5).mul(.62).add(grain.sub(.5).mul(.31)).add(vein.mul(.074)).sub(cut.mul(.26));
  // The packed snow climbs the foot of the ice in uneven scallops.
  const nearFalls=p.z.smoothstep(41,43);
  const snowline=crust.mul(.29).add(grain.mul(.067)).add(p.x.mul(4.2).sin().mul(.062));
  const cover=p.y.sub(night.groundAt(p)).sub(snowline).smoothstep(.025,.255).oneMinus().mul(nearFalls);
  const base=N.attribute<'vec3'>('color','vec3');
  const result=night.createMaterial({name:'Firn and deep glacier ice',moon:1.12,near:true,wrap:.34,rim:.062,
    albedo:N.mix(base.mul(N.mix(N.vec3(.63,.72,.71),N.vec3(1,1,1),mask.x)).mul(detail.mul(bare.mul(.73).add(.27)).add(1)),N.vec3(.39,.415,.435),cover),
    emissive:N.vec3(.002,.048,.074).mul(mask.y.mul(.65).add(.35)).mul(bare),
    roughness:crust.mul(.26).add(.36).add(mask.x.mul(.34)),gloss:bare.mul(.038).add(.008),sharpness:23,
    bump:crust.mul(.021).add(grain.mul(.005)).sub(cut.mul(.003)),bumpDepth:1});
  result.colorNode=contactFrost(night,result.colorNode as import('three/webgpu').Node<'vec3'>,cover);
  return result;
}

// Tapered closed contours. Every fracture cuts the lip and continues through the ice.
export function cascade(end:boolean,shelf:boolean,base?: (x:number,z:number)=>number){
  const pos:number[]=[],rgb:number[]=[],uv:number[]=[],indices:number[]=[];
  const palette=['#0c4365','#136786','#3299b4','#79c1d3','#b5dce9','#eff5ff'].map(c=>new T.Color(c));
  const {sin,cos,PI}=Math;
  let seed=end?713:157;
  function block(x:number,y:number,z:number,rx:number,h:number,rz:number,lean:number,drop=false){
    const id=seed++,rand=(a:number)=>hash2(id,a,37),phase=rand(5)*6.28;
    const chip=shelf&&h<.77&&rx<.9;
    const n=drop?10:chip?11:rx>1?60:32,start=pos.length/3;
    const splits=Array.from({length:5},(_,i)=>[.19+i*.69+rand(11+i)*.39,.11+.22*rand(i+23),.046+rand(i+55)*.082]);
    const profile=chip?[[0,.79,0],[.38,1,.15],[.66,.86,.84],[.91,.53,1],[1,.19,1]]:drop?[[0,.03,0],[.28,.38,0],[.71,.72,0],[.96,1,0],[1,.53,.4]]:
      [[0,.76,0],[.11,1.07,0],[.24,1,0],[.43,.91,0],[.6,.96,0],[.78,.97,0],[.865,1,0],[.903,1.035,.06],[.92,1.069,.9],[.958,1.045,1],[.984,.945,1],[1,.69,1],[1.014,.31,1]];
    for(const [j,[t,r,snow]] of profile.entries()){
      for(let i=0;i<n;i++){
        const a=i*2*PI/n,theta=a+.092*sin(4*t+phase)+.044*cos(3*a+phase);
        const dx=cos(theta),dz=sin(theta);
        let slit=0;
        if(!drop)for(const [angle,depth,width] of splits)slit+=depth*Math.exp(-(((a-angle)/width)**2));
        const crack=Math.min(1,slit*4);
        const radial=r*(1+.07*sin(3*a+phase)+.057*cos(5*a-phase+t*2)+.026*sin(a*13+phase)-slit)/(dx**4+dz**4)**.25;
        const lip=(.09*sin(2*a+phase)+.039*cos(5*a)-.054*crack)*t*r*Math.min(1,2.26/h);
        pos.push(x+dx*rx*radial+lean*t,y+h*(t+lip),z+dz*rz*radial+rz*(.42*(1-t)**4-.22*t**8)-(drop?.64*t**7:0));
        const tone=Math.max(0,Math.min(5,(1-snow)*(1.04+2.36*t+.32*sin(phase+4*a)-crack*2.56+.24*sin(phase)+(drop?.85:0))+5*snow));
        const col=palette[Math.floor(tone)].clone().lerp(palette[Math.ceil(tone)],tone%1);
        rgb.push(col.r,col.g,col.b);uv.push(snow,crack);
        if(j){
          const q=start+j*n+i,w=start+j*n+(i+1)%n;
          indices.push(q-n,q,w,w,w-n,q-n);
        }
      }
    }
    for(const top of [true,false]){
      const b=start+(top?profile.length-1:0)*n;
      for(let i=1;i<n-1;i++)indices.push(b,b+i+(top?1:0),b+i+(top?0:1));
    }
  }
  if(!shelf){
    const scale=end?1.24:1;
    block(-.2,0,1.72,4.65,6.57*scale,1.28,.25);
    for(const [x,z,r,h,d,l] of [
      [-4.33,2.03,1.52,5.17,1.33,.58],[-2.97,2.34,1.36,6.62,1.04,-.27],
      [-1.55,2.29,1.29,7.21,1.23,.33],[.17,2.37,1.34,7.55,1.06,-.32],
      [1.87,2.27,1.15,6.86,1.48,-.21],[3.47,2.1,1.34,6.27,1.13,-.23],
      [4.39,2.35,1.04,4.28,1.38,.15],[-3.78,3.12,1.11,3.94,1.02,.28],
      [-2.24,3.23,.86,3.07,.72,-.09],[2.82,3.02,1.09,4.83,.91,.15],
      [1.46,3.06,.87,3.39,.94,.27],[-.68,3.05,1.36,2.61,.83,.11]
    ])block(x,0,z,r,h*scale,d,l);
    for(const [x,y,z] of [[-3.14,6.17,3.34],[-.07,7.05,3.42],[1.79,6.45,3.63],[2.92,4.5,3.84],[-3.62,3.68,4.01]]){
      const count=3+Math.floor(hash2(seed,6)*5);

      for(let i=0;i<count;i++){
        const h=.26+hash2(i,seed)**1.55*1.48;
        const offset=(i/(count-1)-.5)*.82+.065*sin(3*i+seed);
        block(x+offset,y*scale-h,z-.099+.085*sin(i+seed),.037+h*.044,h+.045,.19,.04*sin(i),true);
      }
    }
  }else{
    for(let i=-7;i<=7;i++){
      const h=.61+hash2(i,15)*1.18;
      block(i*.61,.87,3.94+hash2(i,39)*.48,.43+hash2(i,32)*.48,h,.5+hash2(i,36)*.35,-i*.027);
    }
  }
  if(shelf&&base){
    block(-3.17,1.03,4.22,.74,1.16,.66,.08);
    // Banked snow closes gaps beneath overhangs and feathers out into the path.
    for(let i=-11;i<=11;i++){
      const x=i*.415,z=4.03+.12*sin(i*1.31);
      const h=.23+hash2(i,39)*.32+.19*Math.abs(x)/4;
      block(x,base(x,z)-h*.66,z,.63+.22*hash2(i,77),h,.42+.17*hash2(i,78),.03);
    }
    for(let i=0;i<38;i++){
      const x=(hash2(i,121)-.5)*9.8;
      const z=4.37+hash2(i,104)**2*.85+.21*sin(x*2);
      const w=(.054+.30*hash2(i,23)**2)*Math.max(.31,1-(z-4.4)*.36);
      const h=w*(.43+hash2(i,17)*.51);
      block(x,base(x,z)-h*.51,z,w,h,w*(.58+.49*hash2(i,81)),w*.26);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}
