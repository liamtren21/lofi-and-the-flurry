import {cascade,makeIce} from './frozen-falls.js';
import type {NightRender} from '../render/night-material.js';
import * as T from 'three';
import {hash2} from '../util/random.js';
import {PropModelKit as Kit,SURFACE as S,type XYZ} from './prop-model-kit.js';
import type {ForestMap} from './forest-map.js';
import {Freight} from './freight.js';
const {sin,cos,PI}=Math;
const cedar='#965032',gold='#d79537',iron='#1c414d',rope='#ac7645',zero:XYZ=[0,0,0];
// Jointed granite: deep vertical faults cross sloping bedding planes.
// Build each silhouette once, then merge it into the existing cliff draw.
function outcrop(k:Kit,size:XYZ,at:XYZ,tint:string,yaw:number){
  const seed=Math.round(at[0]*137+at[1]*427+at[2]*73);
  const rand=(i:number)=>hash2(seed,i,173);
  const n=size[0]>1.5?24:14;
  const phase=rand(1)*PI*2,tilt=rand(2)*.57-.28;
  const lip=rand(3)*.54-.27;
  const rings=[[-.96,.56],[-.74,.96],[-.39,1.03],[lip-.14,1],[lip-.05,.71],[lip,1.07],[.54,.95],[.78,.89],[.9,.67],[.93,.3]];
  const points:number[]=[],faces:number[]=[],colors:number[]=[];
  const base=new T.Color(tint);
  for(const [j,[h,r]] of rings.entries())for(let i=0;i<n;i++){
    const a=2*PI*i/n,theta=a+.031*sin(h*5+phase)+.057*sin(3*a+phase);
    const x=cos(theta),z=sin(theta);
    const fault=Math.max(0,cos(5*a+phase+.29*h))**8;
    const cut=.084*sin(3*a+phase)+.082*cos(7*a+phase*2)+.054*sin(11*a+4*h)-.204*fault;
    const radial=r*(1+cut+.074*(rand(j*100+i+100)-.5))/(x**4+z**4)**.25;
    const y=h+r*(tilt*x+.083*z+.067*sin(4*a+phase)+.069*(rand(2000+i)-.5))+.026*sin(7*a+3*h);
    points.push(x*radial+.24*h*sin(phase),y,z*radial+.19*h*cos(phase));
    const shade=(j===4?.18:j===3?.61:1)*(.94+.19*sin(a*3+phase)-fault*.62+.14*rand(500+i));
    colors.push(base.r*shade,base.g*shade,base.b*shade);
    if(j){
      const q=j*n+i,b=j*n+(i+1)%n;
      faces.push(q-n,q,b,b,b-n,q-n);
    }
  }
  const top=(rings.length-1)*n;
  for(let i=1;i<n-1;i++)faces.push(0,i,i+1,top,top+i+1,top+i);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(faces);geo.computeVertexNormals();
  const rock=geo.toNonIndexed(),soft=rock.attributes.normal.clone();
  rock.computeVertexNormals();
  const normal=rock.attributes.normal,v=new T.Vector3(),w=new T.Vector3();
  for(let i=0;i<normal.count;i++){
    v.fromBufferAttribute(normal,i);w.fromBufferAttribute(soft,i);
    v.lerp(w,v.dot(w)>.6?.58:.22).normalize();
    normal.setXYZ(i,v.x,v.y,v.z);
  }
  k.add(rock,null,at,[0,yaw,0],size,S.stone,false);
  geo.dispose();
}
type Action=(time:number,stage:number,dt:number)=>void;
export function dressValley(map:ForestMap,root:T.Group,material:T.Material,stone:T.Material,animate:Action[],night:NightRender){
  const glacier=makeIce(night);
  const k=new Kit();
  const add=(parent:T.Object3D,name:string,mat=material)=>{
    const item=new T.Mesh(k.take(),mat);item.name=name;parent.add(item);return item;
  };
  const station=(name:string)=>root.getObjectByName(name)!;
  const freight=new Freight(map,root,material);
  animate.push((t,s,dt)=>freight.update(s,dt));
  // Both cliffs lie beyond the movement boundary. The frozen lip overlooks the first gate.
  for(const end of [false,true]){
    const cliff=new T.Group();
    cliff.name=end?'Upper watershed':'Awakening Falls';
    cliff.position.set(end?-4:0,map.ground(end?-4:0,end?-76:45)-1.42,end?-81:49);
    cliff.rotation.y=end?0:PI;root.add(cliff);
    const n=end?9:7;
    for(let i=-n;i<=n;i++){
      if(!end&&Math.abs(i)<2)continue;
      const x=i*2.48, h=6+hash2(i,21)*3.6+(end?3.1:0);
      const z=hash2(i,225)*1.43-1.4;
      for(let j=0;j<3;j++){
        const r=hash2(i,j,54);
        outcrop(k,[2.45+r,h*(.28+.113*hash2(i,j,63)),2.09+r],[x+.46*sin(j+i),h*(.11+.29*j+.063*sin(i*3+j)),z-j*.61],j%2?'#605963':'#7a797e',r*1.74);
      }
      if(Math.abs(i)>1)outcrop(k,[1.96,1.53,1.74],[x,1.17,1.61],'#8c8894',i*.58);
    }
    if(!end)for(const side of [-1,1]){
      for(const [x,y,z,r,h] of [[5.94,2.54,2.35,1.62,1.84],[5.24,1.37,3.69,1.43,1.17],[4.12,1.29,4.42,.92,.85],[3.54,1.28,4.81,.55,.43],[2.84,1.36,4.84,.33,.24]]){
        const q=hash2(x*100,side);
        outcrop(k,[r,h*(.79+q*.57),r*.93],[side*(x+.38*q),y,z+.31*q],'#797c82',q*2);
      }
    }
    if(!end)for(const side of [-1,1]){
      for(const [x,y,z,w,h] of [[6.01,4.32,1.97,1.53,.74],[6.99,2.41,3.02,1.23,1.14],[5.56,2.09,3.67,.82,.86],[7.81,1.54,3.7,.87,.64]]){
        outcrop(k,[w,h*(1+.31*side),w*.79],[side*x,y+.41*side,z],'#4f4646',side*x);
      }
      for(let i=0;i<11;i++){
        const w=.18+hash2(i,side,103)**2*.51;
        outcrop(k,[w,w*(.52+hash2(i,side,45)),w*.84],
          [side*(3.12+i*.47),1.39,4.79-i*.16+.51*sin(i*4+side)],'#685f60',i*.83);
      }
    }
    if(end)for(const side of [-1,1]){
      // Let the moraine sink into the actual bank on each side of the sluice.
      for(let i=0;i<20;i++){
        const q=hash2(i,side,84),x=side*(3.8+i*.55+.27*q);
        const z=3.52+.42*sin(.71*i+side)+.48*q;
        const y=map.ground(x+cliff.position.x,z+cliff.position.z)-cliff.position.y;
        const r=.55+.69*q;
        outcrop(k,[r,r*(.57+.46*hash2(i,side,36)),r*.87],[x,y-.08,z],'#777580',i*1.72);
        const w=.14+.29*hash2(i,side,60),toe=z+.73+.4*q;
        const base=map.ground(x+cliff.position.x,toe+cliff.position.z)-cliff.position.y;
        outcrop(k,[w,w*.63,w*.84],[x,base-.04,toe],'#777580',side*i);
      }
    }
    add(cliff,'Layered granite',stone);
    const frozen=new T.Mesh(cascade(end,false),glacier);
    frozen.name='Frozen cascade';cliff.add(frozen);
    if(!end){
      const shell=new T.Mesh(cascade(false,true,(x,z)=>map.ground(-x,49-z)-cliff.position.y),glacier);
      shell.name='Thawing ice shelf';cliff.add(shell);
      animate.push((t,s,dt)=>{
        shell.position.y+=((s?-1.62:0)-shell.position.y)*(1-Math.exp(-dt*1.4));
      });
    }
  }
  // A hoist that takes up slack at the same stage as the first clean cylinder.
  const filter=station('Filter Crossing');
  k.curve([[-.94,0,0],[0,-.72,0],[.94,0,0]],.027,rope,S.cloth);
  const line=add(filter,'Intake cable');line.position.set(0,2.04,1.136);
  animate.push((t,s,dt)=>{line.scale.y+=((s>=2||map.cableReleased?.09:1)-line.scale.y)*(1-Math.exp(-dt*2.6))});
  const dam=station('Spillway Dam');
  for(const side of [-1,1]){
    k.beam([0,.04,0],[0,-1.48,0],.063,iron,S.metal);
    for(const y of [0,-1.37])k.ring(.089,.028,[0,y,0],gold);
    k.beam([0,0,-.56],[0,0,.06],.085,iron,S.metal);
    const arm=add(dam,'Rake arm '+side);arm.position.set(side*1.92,2.15,1.39);
  }
  for(let i=0;i<7;i++){
    const x=(i-3)*.27,h=.3+.44*hash2(i,24);
    k.beam([x-.42,h-.25,0],[x+.46,h+.14,.04],.048,cedar);
    k.beam([x,h-.094,0],[x+.19,h+.29,0],.029,rope);
  }
  const jam=add(dam,'Trapped driftwood');jam.position.z=1.51;
  animate.push((_,s)=>{jam.visible=s<5&&!map.sluice?.clear});
  k.dispose();
}
