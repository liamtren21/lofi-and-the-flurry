import {dressValley} from './valley-scenery.js';
import {stationDetails,lodge,nursery,flumes,headworks,outlet,lantern} from './valley-craft.js';
import * as TSL from 'three/tsl';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {hash2} from '../util/random.js';
import {waterStage} from './thaw.js';
import * as T from 'three';
import {PropModelKit as Kit, SURFACE as S, type XYZ} from './prop-model-kit.js';
import {propMaterial} from './prop-material.js';
import {AUTHORED_PLACES} from './authored-places.js';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {GUNNAR_HOUSE,HOMES,pathDistance} from './props.js';
import type {ForestMap} from './forest-map.js';
import type {NightRender} from '../render/night-material.js';
import type {NightWorld} from '../game/night-world.js';

const brass='#efa94f', teal='#187086', iron='#284659', wood='#894531', cream='#fff0c9', ice='#c4ebff';
const {sin,cos,PI}=Math, front:XYZ=[0,0,0];
function drum(k:Kit,x:number,y:number,z:number,r:number,h:number,c:string,top=r){
  k.add(new T.CylinderGeometry(top,r,h,32),c,[x,y,z],front,[1,1,1],S.metal);
}
function valve(k:Kit,x:number,y:number,z:number,r:number){
  k.ring(r,r*.106,[x,y,z],brass,front);
  for(let i=0;i<6;i++)k.beam([x,y,z],[x+r*cos(i*PI/3),y+r*sin(i*PI/3),z],r*.052,brass,S.metal);
  k.stud([r*.24,r*.24,r*.19],[x,y,z],iron);
}
function dial(k:Kit,x:number,y:number,z:number,r:number){
  k.oval([r,r,.095],[x,y,z],cream,S.glaze);
  k.ring(r,.06,[x,y,z],brass,front);
  for(let i=0;i<13;i++){
    const a=(i-1)*PI/10;
    k.beam([x+r*cos(a)*.71,y+r*sin(a)*.71,z+.085],[x+r*cos(a)*.88,y+r*sin(a)*.88,z+.085],.018,i<3?'#bf3427':iron,S.metal);
  }
}
function rail(k:Kit,x:number,y:number,z:number){
  k.box([.3,2.8,.32],[x,y,z],wood);
  for(const dy of [-1.1,1.05])k.box([.35,.16,.36],[x,y+dy,z],brass,front,S.metal);
  k.oval([.24,.11,.24],[x,y+1.4,z],ice);
}
function arch(k:Kit){
  for(const side of [-1,1]){
    const x=side*2.65;
    for(let i=0;i<3;i++)k.box([1.06-i*.11,.42,.96-i*.1],[x,.12+i*.39,0],'#87959b',front,S.stone);
    k.box([.53,3.7,.56],[x,2.62,0],teal);
    for(const h of [1.17,3.82,4.24])k.box([.62,.14,.65],[x,h,0],brass,front,S.metal);
    k.beam([x,2.9,0],[side*1.5,4.05,0],.16,wood);
    k.box([3.85,.32,.94],[side*1.76,4.71,0],wood,[0,0,-side*.215]);
    k.box([3.96,.19,1.02],[side*1.76,4.97,0],ice,[0,0,-side*.215],S.stone);
  }
  k.box([6.65,.34,.63],[0,4.05,0],wood);
}
function pump(k:Kit){
  drum(k,0,.12,0,2.59,.54,'#465569');
  for(let i=0;i<24;i++){
    const a=i*PI/12;
    k.box([.646,.56,.44],[2.42*sin(a),.49,2.42*cos(a)],['#98999d','#b2a89a','#8f999e'][i%3],[0,a,0],S.stone);
    k.box([.66,.15,.52],[2.42*sin(a),.805,2.42*cos(a)],'#e4dac4',[0,a,0],S.stone);
  }
  k.ring(2.642,.035,[0,.59,0],brass);
  drum(k,0,.83,0,.94,.9,iron,.69);
  drum(k,0,2.41,0,.57,2.4,teal,.49);
  for(const h of [1.28,1.5,2.88,3.48,3.65])drum(k,0,h,0,h<2?.7:.606,.115,brass);
  k.oval([.61,.41,.61],[0,3.72,0],teal,S.metal);
  drum(k,0,4.15,0,.13,.28,brass);
  k.oval([.18,.19,.18],[0,4.32,0],brass,S.metal);
  k.curve([[0,2.44,.3],[0,2.54,1.04],[0,2.43,1.6],[0,2.13,1.65]],.16,teal,S.metal);
  drum(k,0,2.12,1.65,.204,.14,brass);
}
function lever(k:Kit){
  k.curve([[-.4,3.47,0],[-1,3.89,0],[-1.54,3.83,0],[-2.27,3.04,0]],.082,brass,S.metal);
  k.beam([-2.28,3.04,-.32],[-2.28,3.04,.32],.115,wood);
  k.beam([-.46,2.03,0],[-1.16,3.82,0],.055,iron,S.metal);
}
function gauge(k:Kit){
  dial(k,0,3.18,.61,.412);
  rail(k,1.47,1.69,-.55);
  for(let i=0;i<12;i++)k.box([i%3?.17:.33,.045,.065],[1.42, .93+i*.17,-.355],cream);
  k.curve([[0,1.04,0],[1.37,.89,0],[1.48,.74,-.51]],.115,teal,S.metal);
  valve(k,1.46,1.28,.14,.34);
}
// Filter Crossing: the canopy and risers share the station's static draw.
function filterLodge(k:Kit){
  const cedar='#ae6031', dark='#693621', copper='#cb7839';
  for(let j=0;j<36;j++){
    const a=j*PI/18;
    k.box([.193,1.42,.09],[1.106*sin(a),-.196,1.106*cos(a)],j%3?cedar:wood,[0,a,0]);
    if(!(j%2))k.stud([.025,.025,.025],[1.164*sin(a),.46,1.164*cos(a)],brass);
  }
  for(const y of [.015,.47])drum(k,0,y,0,1.159,.069,copper);
  for(const [z,r,h] of [[1.16,.63,-.035],[.99,.61,.18],[.91,.5,.36]]){
    drum(k,0,(h-.62)*.5,z,r,h+.62,wood);
    drum(k,0,h-.022,z,r+.012,.055,brass);
    drum(k,0,h+.012,z,r,.035,ice);
  }
  for(const side of [-1,1]){
    const x=side*.99, tilt=-side*.57;
    for(const z of [-.38,.38]){
      k.box([.167,2.83,.175],[x,1.91,z],cedar);
      k.box([.234,.49,.228],[x,.754,z],dark);
      for(const y of [.58,.966,3.02])k.box([.25,.066,.24],[x,y,z],copper,front,S.metal);
      k.beam([x,2.84,z],[x*.61,3.27,z],.074,wood);
    }
    k.box([.21,.18,1.69],[x,3.26,0],dark);
    k.box([1.8,.145,1.81],[.711*side,3.695,0],wood,[0,0,tilt]);
    // One rounded cap with a soft wind-scoured edge across the shingles.
    const cap=new T.BoxGeometry(1.98,.33,2.04,16,6,16);
    const pos=cap.attributes.position;
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i),v=pos.getY(i),w=pos.getZ(i);
      const p=new T.Vector3(u,v,w),q=p.clone().clamp(new T.Vector3(-.84,-.015,-.87),new T.Vector3(.84,.015,.87));
      p.sub(q).normalize().multiplyScalar(.15).add(q);
      pos.setXYZ(i,p.x+.018*sin(w*9),p.y+.021*cos(w*5+u*3)+.013*sin(u*8-w*4),p.z+.02*cos(u*9));
    }
    cap.computeVertexNormals();
    k.add(cap,ice,[side*.806,3.91,0],[0,0,tilt],[1,1,1],S.stone);
    for(let i=-4;i<=4;i++){
      const z=i*.209;
      k.box([1.82,.095,.202],[side*.772,3.79,z],i%2?'#305a59':'#406c64',[0,0,tilt]);

    }
    for(const z of [-.88,.88])k.box([1.86,.164,.128],[side*.757,3.656,z],cedar,[0,0,tilt]);
    for(let i=0;i<5;i++){
      const h=.11+.135*(1+sin(i*4+side));
      k.add(new T.ConeGeometry(.044,h,7),ice,[1.515*side,3.256-h*.5,i*.353-.7],[PI,0,0],[1,1,1],S.glaze);
    }
    const lx=side*1.085;
    k.beam([lx,3.31,.78],[lx,3.043,.78],.02,brass,S.metal);
    drum(k,lx,3.004,.78,.157,.098,copper,.054);
    drum(k,lx,2.698,.78,.106,.06,brass);
    for(const dx of [-.083,.083])for(const dz of [-.075,.075])
      k.beam([lx+dx,2.7,.78+dz],[lx+1.26*dx,2.97,.78+1.26*dz],.012,dark);
  }
  k.box([2.26,.132,.16],[0,3.26,.72],wood);
  for(let i=0;i<5;i++)k.box([1.87-i*.35,.126,.092],[0,3.375+i*.12,.72],i%2?wood:cedar);
  dial(k,0,3.584,.855,.197);
  k.stud([.095,.095,.081],[0,4.137,.957],brass);
  k.oval([.537,.088,.54],[-.65,1.377,-1.9],ice,S.stone);
}
function filter(k:Kit){
  filterLodge(k);
  drum(k,-.65,.61,-1.9,.53,1.5,teal);
  for(const y of [.14,1.21,1.35])drum(k,-.65,y,-1.9,.55,.075,brass);
  k.curve([[-.65,1.36,-1.9],[-.65,1.71,-1.8],[-.54,1.66,-.9],[-.57,1.6,0]],.1,iron,S.metal);
  drum(k,0,.2,0,1.12,.74,iron);
  for(const x of [-.57,0,.57]){
    drum(k,x,1.34,0,.255,1.66,teal);
    for(const y of [.61,.85,1.98,2.18])drum(k,x,y,0,.288,.105,brass);
    k.oval([.265,.23,.265],[x,2.21,0],iron,S.metal);
    for(let j=0;j<6;j++)for(const side of [-1,1])k.stud([.024,.024,.03],[x+side*.105,1.03+j*.158,.237],brass);
  }
  k.curve([[-.57,2.26,0],[-.5,2.62,0],[.5,2.62,0],[.57,2.26,0]],.075,brass,S.metal);
  k.beam([0,.99,.22],[0,.99,.61],.075,iron,S.metal);
  valve(k,0,.99,.62,.32);
}
function well(k:Kit){
  lodge(k,true);
  rail(k,1.82,1.38,.8);
  valve(k,1.82,1.27,1.02,.29);
  for(let i=0;i<18;i++){
    const a=i*PI/9;
    k.box([.52,.98,.37],[1.43*sin(a),.4,1.43*cos(a)],'#82929c',[0,a,0],S.stone);
  }
  k.ring(1.42,.138,[0,.94,0],iron);
  for(const x of [-1.3,1.3])rail(k,x,1.5,0);
  k.beam([-1.62,2.54,0],[1.62,2.54,0],.14,wood);
  for(const x of [-.72,0,.72]){
    k.curve([[x,.41,1.27],[x,.52,1.16],[x,1.73,.74],[x,2.39,.21],[x,2.42,-.16],[x,.38,-.26]],.137,teal,S.metal);
    valve(k,x,1.39,1.07,.258);
  }
}
function terrace(k:Kit){
  for(let i=0;i<16;i++){
    const a=.8+i*(PI*2-1.6)/15,x=1.85*sin(a),z=1.85*cos(a);
    drum(k,x,-.49,z,.21,.81,wood,.24);
    k.add(new T.CylinderGeometry(.309,.24,.59,16,1,true),wood,[x,.18,z]);
    k.add(new T.CylinderGeometry(.288,.267,.055,20),'#412d21',[x,.338,z],front,[1,1,1],S.wood);
    if(i!==0&&i!==15)k.oval([.29,.056,.29],[x,.406,z],'#52321a',S.wood);
    k.ring(.265,.023,[x,.07,z],iron);
    k.ring(.298,.032,[x,.43,z],brass);

  }
  for(const x of [-1.44,1.44]){rail(k,x,1.35,-.97);valve(k,x,1.32,-.6,.39)}
  lodge(k,false);
  flumes(k,false);
}
export function wheel(k:Kit,r:number){
  for(const z of [-.22,.22]){
    k.ring(r,.09,[0,0,z],wood,front,S.wood);
    k.ring(r*.89,.036,[0,0,z],brass,front);
    for(let i=0;i<8;i++)k.beam([0,0,z],[r*sin(i*PI/4),r*cos(i*PI/4),z],.069,wood);
  }
  for(let i=0;i<16;i++){const a=i*PI/8;k.box([.28,.136,.61],[r*sin(a),r*cos(a),0],teal,[0,0,-a])}
  valve(k,0,0,.31,.31);
}
export function dam(k:Kit){
  headworks(k);
  for(const side of [-1,1]){
    for(let i=0;i<8;i++)k.box([1.52,.67,1.38],[side*2.07,i*.64-.07,0],i%2?'#768999':'#9eaaa9',front,S.stone);
    k.box([1.71,.21,1.52],[side*2.07,4.86,0],ice);
    k.box([.21,4.85,.3],[side*1.36,2.36,.69],brass,front,S.metal);
  }
  k.box([5.51,.48,.9],[0,4.39,0],teal);
  k.box([2.66,4.5,.2],[0,2.05,-.44],iron);
}

type Site={x:number,z:number,yaw:number};
const place=(kind:string)=>AUTHORED_PLACES.find(p=>p.kind===kind)!;
export const stations=[
  {id:'spring',title:'Spring Square',spot:{x:0,z:30,yaw:0},build:pump,height:.56,width:1.55,front:2.675},
  {id:'filter',title:'Filter Crossing',spot:place('picnic'),build:filter,height:3.155,width:1.708,front:.957},
  {id:'well',title:'Well Junction',spot:place('well'),build:well,height:3.09,width:2.24,front:.97},
  {id:'orchard',title:'Orchard Terrace',spot:place('stump'),build:terrace,height:2.99,width:2.44,front:-.095},
  {id:'dam',title:'Spillway Dam',spot:{x:-3.9,z:GUNNAR_HOUSE.z-3.65,yaw:.25},build:dam,height:5.29,width:2.39,front:1.58},
  {id:'gate',title:'Lofi Valley',spot:place('gateway'),build:arch,height:4.03,width:3.75,front:.415}
];
function plaque(text:string,width:number){
  const c=document.createElement('canvas');c.width=768;c.height=156;
  const ctx=c.getContext('2d')!;
  ctx.fillStyle='#173c48';ctx.strokeStyle='#dfa968';ctx.lineWidth=9;
  ctx.beginPath();ctx.roundRect(7,7,754,142,45);ctx.fill();ctx.stroke();
  ctx.font='bold 76px Georgia, serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#ffe7ac';ctx.fillText(text,384,81,660);
  for(const x of [32,736]){ctx.beginPath();ctx.arc(x,78,7,0,2*PI);ctx.fill()}
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
  return new T.Mesh(new T.PlaneGeometry(width,width*156/768),new T.MeshBasicMaterial({map:texture,alphaTest:.45}));
}
import {ValleyCast} from './valley-cast.js';
export class Waterworks {
  readonly valleyCast:ValleyCast;
  readonly root=new T.Group();
  private readonly drift=new T.Group();
  private readonly loop=new T.Mesh(new T.RingGeometry(2.82,2.91,96),new T.MeshBasicMaterial({color:0x85fff0,transparent:true,opacity:.68,depthWrite:false,side:T.DoubleSide}));
  private readonly beacon=new T.Mesh(new T.OctahedronGeometry(.22),new T.MeshBasicMaterial({color:0xffdc62}));
  private readonly knotRings=Array.from({length:3},()=>new T.Mesh(new T.TorusGeometry(.23,.05,8,24),new T.MeshBasicMaterial({color:0xffca37})));
  private readonly sweep=new T.Mesh(new T.RingGeometry(1.3,3.4,48,1,0,Math.PI),new T.MeshBasicMaterial({color:0xff5533,transparent:true,opacity:.37,side:T.DoubleSide,depthWrite:false}));
  private readonly animate:((time:number,stage:number,dt:number)=>void)[]=[];
  private readonly materials=new Set<T.Material>();
  constructor(map:ForestMap,night:NightRender,parent:T.Object3D,Cast=ValleyCast){
    const k=new Kit(),material=propMaterial(night,'Valley waterworks',1.48,undefined,false,true);
    this.materials.add(material);
    const group=(spot:Site,title:string)=>{
      const g=new T.Group();g.name=title;
      g.position.set(spot.x,map.ground(spot.x,spot.z),spot.z);g.rotation.y=spot.yaw;
      this.root.add(g);return g;
    };
    const moving=(g:T.Group,x:number,y:number,z:number)=>{
      const obj=new T.Mesh(k.take(),material);obj.position.set(x,y,z);g.add(obj);return obj;
    };
    const clearRun=new MeshBasicNodeMaterial(),runTime=TSL.uniform(0),runTint=TSL.uniform(new T.Color());
    const streak=TSL.sin(TSL.positionWorld.y.mul(18).add(runTime.mul(8)).add(TSL.positionWorld.x.mul(12)));
    const rim=TSL.normalView.z.abs().oneMinus();
    clearRun.colorNode=runTint.mul(streak.mul(.12).add(.84)).add(rim.pow(2).mul(.32));
    clearRun.transparent=true;clearRun.opacity=.83;clearRun.depthWrite=false;
    this.animate.push((t,s)=>{runTime.value=t;runTint.value.setHex(s===1?0xb67b46:s<5?0x559da5:0x5ab6bc)});
    const flow=(g:T.Group,x:number,y:number,z:number,r:number,h:number,stage:number)=>{
      const water=new T.Mesh(new T.CylinderGeometry(r,r*.86,h,20),clearRun);
      water.position.set(x,y,z);g.add(water);
      this.animate.push((t,s)=>{
        water.visible=s>=stage;

        const pulse=s===1 ? .56+.44*sin(t*3.6) : 1;
        water.scale.x=water.scale.z=pulse*(1+.043*sin(t*9+x));
      });
    };
    for(const {id,spot,title,build,height,width,front:z} of stations){
      const g=group(spot,title);

      // Bake contact shadows with the same local orientation as the station.
      const seat=(x:number,z:number,a:number,b:number)=>{
        const c=Math.cos(spot.yaw),s=Math.sin(spot.yaw);
        map.beds.seat(spot.x+x*c+z*s,spot.z+z*c-x*s,a,b,spot.yaw);
      };
      if(id==='well')seat(0,0,1.76,1.76);
      if(id==='spring')seat(0,0,2.93,2.93);
      if(id==='filter'){seat(0,0,1.34,1.39);seat(0,1.28,.79,.73);seat(-.65,-1.9,.63,.63)}
      if(id==='dam')for(const sign of [-1,1])seat(sign*2.07,0,1.27,1.22);
      if(id==='gate')for(const sign of [-1,1])seat(sign*2.65,0,.78,.76);
      if(id==='orchard')for(let j=0;j<16;j++){
        const a=.8+j*(2*PI-1.6)/15;
        seat(1.85*sin(a),1.85*cos(a),.32,.32);
      }
      if(id==='filter'||id==='well'||id==='orchard'||id==='dam'){
        if(id==='orchard'){
          // Follow the two inner flumes of the imported nursery, in station space.
          const runs=new T.Group();runs.name='Nursery flow';runs.visible=false;g.add(runs);
          for(const side of [-1,1]){
            const path=new T.CatmullRomCurve3([[.85,-1.02],[1.13,-.5],[1.21,.18],[1.24,.95],[1.22,1.53],[1.09,1.96]].map(([x,z])=>new T.Vector3(side*x,.38-.009*z,z-.48)));
            runs.add(new T.Mesh(new T.TubeGeometry(path,32,.039,8,false),clearRun));
          }
          this.animate.push((t,stage)=>{runs.visible=stage>=4;runs.position.y=.003*sin(3*t)});
        }
        if(id==='dam'){
          const sheet=new T.Mesh(new T.PlaneGeometry(1.52,2.46,22,15),clearRun);
          const p=sheet.geometry.getAttribute('position');
          for(let j=0;j<p.count;j++){
            const v=.5-p.getY(j)/2.46;
            p.setXYZ(j,p.getX(j)*(1+v*.08),1.49-2.3*v*v,.52+1.41*v+.024*sin(p.getX(j)*19));
          }
          sheet.geometry.computeVertexNormals();sheet.name='Spillway curtain';g.add(sheet);
          this.animate.push((_,stage)=>{sheet.visible=stage>=5});
        }
        continue;
      }
      build(k);stationDetails(k,id);
      if(id==='spring')gauge(k);
      moving(g,0,0,0);
      const board=plaque(title,width);board.position.set(0,height,z);g.add(board);
      if(id==='gate'){const back=board.clone();back.rotation.y=PI;back.position.z=-z;g.add(back)}
      if(id==='spring'){
        const pivot=new T.Group();pivot.position.set(-.4,3.47,0);g.add(pivot);
        lever(k);moving(pivot,.4,-3.47,0);
        let stroke=0;
        this.animate.push((t,s,dt)=>{
          stroke+=((s===1?1:0)-stroke)*(1-Math.exp(-dt*4));
          pivot.rotation.z=stroke*(.12-.21*Math.cos(t*3.6));
        });
        const pool=new MeshBasicNodeMaterial(),clock=TSL.uniform(0),tint=TSL.uniform(new T.Color());
        const uv=TSL.positionLocal.xz,dist=uv.sub(TSL.vec2(-.92,1.04)).length();
        const waves=TSL.sin(dist.mul(21).sub(clock.mul(5))).mul(.045)
          .add(TSL.sin(uv.x.mul(5).add(clock)).mul(.052)).add(TSL.cos(uv.y.mul(8).sub(clock)).mul(.038));
        const inner=TSL.smoothstep(.75,1.99,uv.length()).mul(.56).add(.52);
        pool.colorNode=tint.mul(inner.add(waves)).mul(TSL.smoothstep(2.04,2.25,uv.length()).mul(-.53).add(1));
        const basin=new T.Mesh(new T.CylinderGeometry(2.21,2.21,.045,64),pool);
        basin.name='Spring water surface';g.add(basin);basin.position.y=.41;
        for(let i=0;i<7;i++){
          const a=i*.92;
          k.curve([[.91*sin(a),0,.91*cos(a)],[1.46*sin(a+.12),0,1.46*cos(a+.12)],[1.61*sin(a),0,1.61*cos(a)],[2.18*sin(a+.19),0,2.18*cos(a+.19)]],.026,'#291f22');
        }
        moving(g,0,.44,0);
        flow(g,-.92,.976,1.04,.069,1.11,1);
        // Two travelling crests remain inside the stone rim at all levels.
        for(const phase of [0,.5]){
          const ring=new T.Mesh(new T.RingGeometry(.93,1,40),
            new T.MeshBasicMaterial({transparent:true,depthWrite:false}));
          ring.rotation.x=-PI/2;g.add(ring);
          this.animate.push((t,s)=>{
            ring.visible=s>0;
            const cycle=(t*.82+phase)%1;
            ring.position.set(-.92,basin.position.y+.028,1.04);
            ring.scale.setScalar(.09+.435*cycle);
            ring.material.color.setHex(s===1?0xffd796:0xd7faff);
            ring.material.opacity=.58*Math.sin(PI*cycle);
          });
        }
        k.beam([0,0,0],[0,.27,0],.027,'#b33f26',S.metal);
        k.stud([.07,.07,.045],[0,0,0],brass);
        const hand=moving(g,0,3.18,.735);
        this.animate.push((t,s,dt)=>{
          hand.rotation.z=1.7-s*.67+.025*sin(t*3);
          basin.position.y+=((s?.49+s*.023:.41)-basin.position.y)*(1-Math.exp(-dt*2));
          clock.value=s?t:0;
          tint.value.setHex(s===0?0x775542:s===1?0xa46942:s<5?0x417a83:0x328e9b);
        });
      }
    }
    map.beds.seat(-22.19,25.99,.6,.29,Math.PI);
    const school=group({...HOMES[2],yaw:3.02},'School');
    const schoolSign=plaque('Valley School',1.57);
    schoolSign.position.set(0,2.19,1.045);school.add(schoolSign);
    // Tap beside the school entrance, fed by the pressure main below the path.
    const tap=group({x:HOMES[2].x-.99,z:HOMES[2].z-2.55,yaw:3.02},'School tap');
    map.beds.seat(tap.position.x,tap.position.z,.51,.51,3.02);
    outlet(k);moving(tap,0,0,0);
    flow(tap,0,1,.47,.021,.36,5);
    const cup=new T.Mesh(new T.CylinderGeometry(.128,.119,.021,20),new T.MeshBasicMaterial({color:0x579ba7}));
    cup.name='First cup';cup.position.set(0,.687,.47);tap.add(cup);
    this.animate.push((t,s,dt)=>{
      cup.visible=s>=5;cup.position.y+=((s>=5?.851:.687)-cup.position.y)*(1-Math.exp(-dt*1.2));
    });
    // Shared, welded prototypes. Round the ridges between erosion planes, then
    // bake the pieces into the existing static batches, including their wet feet.
    const prototypes=Array.from({length:24},(_,i)=>{
      const src=new T.IcosahedronGeometry(1,i<8?1:3);
      src.deleteAttribute('uv');src.deleteAttribute('normal');
      const g=mergeVertices(src);src.dispose();
      const pos=g.getAttribute('position'), phase=hash2(i,7)*6.28;
      const color=new T.Color(['#938376','#78695f','#a28c75','#776e6c','#807861','#6c6360'][i%6]);
      const rgb=new Float32Array(3*pos.count);
      for(let j=0;j<pos.count;j++){
        const u=pos.getX(j),v=pos.getY(j),w=pos.getZ(j);
        const f=1+.14*sin(3*u+2*w+phase)+.074*cos(5*w-3*v+phase);
        const x=u*f+.23*v*sin(phase),z=w*f-.19*v;
        const crown=.58+.22*sin(phase)+.16*x-.12*z;
        const y=v*f-.84*Math.max(0,v*f-crown)+.12*x*cos(phase);
        pos.setXYZ(j,x-.64*Math.max(0,x+.36*z-.71),y,z);
        const strata=.078*cos(y*14+u*2+phase)+.04*sin(7*w+phase);
        color.clone().multiplyScalar(.74+.34*y+strata).toArray(rgb,3*j);
      }
      g.setAttribute('color',new T.BufferAttribute(rgb,3));g.computeVertexNormals();
      return g;
    });
    const shoal=(cx:number,cz:number,r:number,yaw:number,key:number)=>{
      const count=r>.21?4+Math.floor(5*hash2(key,21)):2;
      for(let j=0;j<count;j++){
        const rand=(n:number)=>hash2(key,j,n);
        const size=r*(j===0?1:j===1?.46+rand(1)*.29:.13+rand(1)**2*.31);
        const a=yaw+rand(2)*6.28,d=j===0?0:r*(.84+rand(3)*1.23);
        const x=cx+sin(a)*d,z=cz+cos(a)*d;
        if(map.onBridge(x,z)||Math.min(map.trailDistance(x,z),pathDistance(x,z))<size*1.35||map.beds.section(x,z)>.78)continue;
        const h=size*(.42+.73*rand(4)),y=map.ground(x,z)-h*(.07+.24*rand(5));
        const shape=prototypes[(size>.16?8:0)+Math.floor(rand(6)*(size>.16?16:8))];
        const spin=yaw+rand(8)*2-.95,rx=size*(.57+rand(10)*.46),rz=size*(.86+rand(11)*.62);
        map.beds.seat(x,z,rx,rz,spin);
        k.add(shape.clone(),null,[x,y,z],[rand(7)*.46-.23,spin,rand(9)*.46-.23],[rx,h,rz],S.stone,false);
      }
    };
    for(const side of [-1,1]){
      for(let i=0;i<4;i++){
        const x=-3.9+side*(2.76+i*.42),z=-76.45-side*.69+i*.32;
        shoal(x,z,[.74,1.05,.67,.46][i],.56,11000+side*20+i);
      }
    }
    // Recessed culverts and worn stone lips, batched once for the whole valley.
    for(const [index,{points,r,stage}] of map.beds.cuts.entries()){
      const [x,z]=points[points.length-1], [px,pz]=points[points.length-2];
      const angle=Math.atan2(x-px,z-pz);
      const y=map.ground(x,z);
      const span=r*.98;
      map.beds.seat(x,z,span,span*.53,angle);
      // Water runs below the headwall into the buried main. Leave the upstream face open.
      k.frame(x,y,z,angle);
      for(const side of [-1,1])k.stone([1.24,1.04,1.33],[side*.78,.044,1.94],'#74665b',side*.41);
      k.frame(0,0,0);
      for(const sign of [-1,1]){
        for(const dz of [.39,1.02,1.62]){
          const dx=sign*(dz>1.5?1.53:1.96);
          shoal(x+cos(angle)*dx+sin(angle)*dz,z-sin(angle)*dx+cos(angle)*dz,.62,angle,630+sign*8+Math.round(dz*5));
        }
      }
      for(const side of [-1,1]){
        const off=side*span*.84;
        shoal(x+off*cos(angle),z-off*sin(angle),Math.min(.34,.43*r),angle,530+index*7+side);
      }
      for(let j=1;j<points.length;j++){
        const [x0,z0]=points[j-1],[x1,z1]=points[j],len=Math.hypot(x1-x0,z1-z0);
        const yaw=Math.atan2(x1-x0,z1-z0);
        for(const side of [-1,1]){
          const key=137*index+17*j+side*5;
          for(let pos=.07+hash2(key,7)*.57,i=1;pos<len;pos+=.38+hash2(key,i++,20)*.94){
            const seed=key*100+i, t=pos/len;
            const off=side*r*(.81+.41*hash2(seed,12));
            const x=x0+t*(x1-x0)+cos(yaw)*off,z=z0+t*(z1-z0)-sin(yaw)*off;
            if(map.waterAt(x,z,.2)||map.beds.section(x,z)>.66)continue;
            const radius=(.112+.29*hash2(seed,18)**1.6)*(stage===5?1.35:.86);
            shoal(x,z,radius,yaw,seed);
          }
        }
      }
    }
    const edges=propMaterial(night,'Valley channels',1.18,undefined,true);
    this.materials.add(edges);
    const banks=new T.Mesh(k.take(),edges);banks.name='Channel edges and drains';this.root.add(banks);
    // Dress both sides of the crossing in one static batch. Keep sight lines
    // across the valve and the connection to the paved lane clear.
    for(const [i,[x,z]] of [[-13.56,8.05],[-12.73,7.94],[-11.7,7.56],[-10.52,7.16],[-9.21,6.96],[-7.36,6.39],[-6.03,6.05],
        [-13.5,10.31],[-12.11,9.97],[-10.91,9.55],[-10.27,10.04],[-7.03,9.57],[-6.31,8.87],[-5.17,8.05],[-4.32,7.84]].entries()){
      const r=.21+.23*hash2(i,87,4);
      shoal(x,z,r,1.79,2000+i);
      for(let j=0;j<8;j++){
        const a=j*2.4,dx=x-.21+.08*sin(a),dz=z+.08*cos(a),h=.16+.24*hash2(i,j,12);
        const y=map.ground(dx,dz);
        k.add(new T.ConeGeometry(.028,h,5),j%3?'#b88446':'#dbb878',[dx,y+h*.39,dz],[.61*cos(a),0,.67*sin(a)],[1,1,1],S.cloth,false);
      }
    }
    const vergeMaterial=propMaterial(night,'Crossing verge',1.21,undefined,true);
    this.materials.add(vergeMaterial);
    const verge=new T.Mesh(k.take(),vergeMaterial);
    verge.name='Crossing banks';this.root.add(verge);
    // Low pebbles embedded in the banks. The deck, both exits and paths
    // stay clear. Bake into one mesh rather than one draw per stone.
    const brook=map.stream;
    if(brook){
      let count=0;
      for(const [i,p] of brook.points.entries()){
        const normal=brook.across[i];
        for(const side of [-1,1]){
          const rand=(seed:number)=>hash2(i,side,seed);
          if(rand(1)<.29)continue;
          const d=side*(.61+rand(2)*.52);
          const x=p.x+d*normal.x,z=p.z+d*normal.z;
          if(map.onBridge(x,z)||Math.hypot(x-brook.bridge.x,z-brook.bridge.z)<2.12||map.trailDistance(x,z)<.19)continue;
          shoal(x,z,.08+rand(3)**1.7*.27,Math.atan2(normal.z,-normal.x),3000+i*3+side);
          count++;
        }
      }
      if(count){
        const bank=propMaterial(night,'Wet cobbles',1.18,undefined,true);
        this.materials.add(bank);
        const stones=new T.Mesh(k.take(),bank);
        stones.name='Brook banks';
        this.root.add(stones);
      }
    }
    for(const g of prototypes)g.dispose();
    const routes:number[][][]=[
      [[-6.62,-70.52],[-2,-61],[-1,-51],[-1,-40],[-2,-25],[-6.9,-14.25]],
      [[35,-43.25],[32,-35],[24,-31],[14,-24],[-2,-25]],
      [[-6.9,-14.25],[-5,-3],[-4,3],[-4,9],[-8.6,10.4]],
      [[-8.6,10.4],[-4,13],[-3.7,20],[-2.65,21.7],[-2,26],[0,30]],
      [[0,30],[-7,30],[-14,27.4],[-22,26],[tap.position.x,tap.position.z]]
    ];
    for(const [i,points] of routes.entries()){
      const path:T.Vector3[]=[];
      for(let j=1;j<points.length;j++){
        const [ax,az]=points[j-1],[bx,bz]=points[j],count=Math.ceil(Math.hypot(bx-ax,bz-az)/.42);
        for(let q=j===1?0:1;q<=count;q++){
          const x=ax+(bx-ax)*q/count,z=az+(bz-az)*q/count;
          path.push(new T.Vector3(x,map.ground(x,z)-.19,z));
        }
      }
      const curve=new T.CatmullRomCurve3(path);
      const pipe=new T.Mesh(new T.TubeGeometry(curve,path.length,.082,10),new T.MeshBasicMaterial({color:0x835336}));
      pipe.name='Buried conduit '+i;this.root.add(pipe);
      const bead=new T.Mesh(new T.SphereGeometry(.085,10,8),new T.MeshBasicMaterial({color:0x98eeff}));
      this.root.add(bead);
      this.animate.push((t,s)=>{
        const active=s>=[5,4,3,2,5][i];
        bead.visible=active&&i!==4;
        pipe.material.color.setHex(active?(s===5?0x368c9b:0x42777c):0x835336);
        if(bead.visible){curve.getPointAt(t*2.6/curve.getLength()%1,bead.position);bead.position.y=map.ground(bead.position.x,bead.position.z)+.04}
      });
    }
    const cliffStone=propMaterial(night,'Fractured granite',1.18,undefined,true,false,true);
    dressValley(map,this.root,material,cliffStone,this.animate,night);
    this.loop.rotation.x=-Math.PI/2;
    this.loop.position.set(-6.9,0,-14.25);
    const verts=this.loop.geometry.attributes.position;
    for(let i=0;i<verts.count;i++)verts.setZ(i,map.ground(-6.9+verts.getX(i),-14.25-verts.getY(i))+.072);
    for(let i=-2;i<=2;i++){
      const lump=new T.Mesh(new T.IcosahedronGeometry(.46,2),new T.MeshStandardMaterial({color:0xddeaff,roughness:.94}));
      lump.scale.set(1.05,1.18-Math.abs(i)*.27,1);
      lump.position.set(i*.31,.05,Math.sin(i*3.8)*.23);this.drift.add(lump);
    }
    this.root.add(this.drift,this.loop,this.beacon,this.sweep,...this.knotRings);
    this.sweep.rotation.x=Math.PI/2;
    k.dispose();parent.add(this.root);this.valleyCast=new Cast(map,this.root,night);
  }
  update(sim:NightWorld,t:number,dt:number){
    this.valleyCast.update(sim,t,dt);
    const q=sim.valley,b=this.beacon;
    b.visible=!!q&&!q.shot&&!q.complete&&!sim.teacup.keeperAboard;
    const snow=q?.obstruction;
    this.drift.visible=!!snow;
    if(snow&&q){
      this.drift.position.set(snow.x,sim.map.ground(snow.x,snow.z),snow.z);
      this.drift.rotation.y=Math.atan2(snow.x-q.target.x,snow.z-q.target.z);
    }
    this.loop.visible=!q?.shot&&(q?.id==='wrap'||!!q?.warning);
    this.loop.material.color.setHex(q?.warning?(q.tug?0xff6846:0xffb65a):0x85fff0);
    this.sweep.visible=!q?.shot&&q?.id==='joint';
    const knots=!q?.shot&&q?.id==='knots'?q.remaining:[];
    this.knotRings.forEach((r,i)=>{
      r.visible=!!knots[i];if(!r.visible)return;
      const {x,z}=knots[i];r.material.color.setHex(q?.tug?0xff6746:0xffca37);r.position.set(x,sim.map.ground(x,z)+.72+(q?.tug?.16*Math.sin(t*14):0),z);r.rotation.y=t;
    });
    if(q&&b.visible){
      const {x,z}=snow??q.target;
      b.position.set(x,sim.map.ground(x,z)+(q.cargo>=0?2.43:1.65)+.12*Math.sin(t*3),z);
      b.rotation.y=t*1.8;
      const timed=q.id==='joint'||q.id==='release';
      b.material.color.setHex(timed?(q.open?0x56ffad:0xff6746):0xffde69);
      if(this.sweep.visible){
        this.sweep.position.set(-3.9,sim.map.ground(-3.9,-74)+.12,-76.45);
        this.sweep.material.color.copy(b.material.color);
        this.sweep.material.opacity=q.open?.12:.24+.15*Math.sin(q.beat*6);
      }
    }
    const stage=waterStage(sim);
    for(const tick of this.animate)tick(t,stage,dt);
  }
  dispose(){
    this.valleyCast.dispose();this.root.removeFromParent();
    this.root.traverse(obj=>{
      if(obj instanceof T.Mesh){obj.geometry.dispose();this.materials.add(obj.material)}
    });
    for(const mat of this.materials){if(mat instanceof T.MeshBasicMaterial||mat instanceof T.SpriteMaterial)mat.map?.dispose();mat.dispose()}
  }
}
