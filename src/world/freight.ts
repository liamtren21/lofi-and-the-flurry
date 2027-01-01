import {loads,bays} from './haul-lanes.js';
import * as T from 'three';
import {PropModelKit as Kit, SURFACE as S,type XYZ} from './prop-model-kit.js';
import type {ForestMap} from './forest-map.js';

type Point=[number,number];
const wood='#99582f',dark='#623421',brass='#df9c4b',iron='#24404a',teal='#197686';
const zero:XYZ=[0,0,0];
// Round each corner inside the tested clearance corridor.
export function track(points:Point[]){
  const path=new T.CurvePath<T.Vector3>();
  const pts=points.map(([x,z])=>new T.Vector3(x,0,z));
  let last=pts[0];
  for(let i=1;i<pts.length-1;i++){
    const p=pts[i],a=p.clone().lerp(pts[i-1],Math.min(.42,.63/p.distanceTo(pts[i-1])));
    const b=p.clone().lerp(pts[i+1],Math.min(.42,.63/p.distanceTo(pts[i+1])));
    path.add(new T.LineCurve3(last,a));path.add(new T.QuadraticBezierCurve3(a,p,b));last=b;
  }
  path.add(new T.LineCurve3(last,pts.at(-1)!));
  return path;
}
export function filterCase(k:Kit){
  k.box([.88,.66,.75],[0,.37,0],wood);
  for(const side of [-1,1]){
    k.box([.089,.73,.808],[side*.339,.376,0],dark);
    for(const h of [.13,.61])k.box([.97,.087,.82],[0,h,0],teal,zero,S.metal);
    for(const x of [-.34,.34])k.stud([.037,.037,.028],[x,.62,.423*side],brass);
    k.ring(.161,.037,[0,.363,side*.39],brass,zero);
    k.stud([.078,.104,.041],[0,.36,side*.394],'#56cacc');
  }
  k.box([.982,.077,.839],[0,.733,0],wood);
  k.curve([[-.155,.75,0],[-.13,.86,0],[.13,.86,0],[.155,.75,0]],.034,brass,S.metal);
}
// The two mooring posts in landing.glb are slightly skewed relative to its deck.
export function landingPose(map:ForestMap,side:number){
  const z=side===1?-41:-50,ground=map.ground(3,z),deck=map.waterAt(3,-45)!.level+.28;
  const pose=new T.Object3D();
  pose.position.set(3+side*.157,(deck+ground)/2-.015,z-side*.55);
  pose.rotation.set(-Math.atan2(ground-deck,1.1),side===1?0:Math.PI,0,'YXZ');
  pose.rotateY(.144);
  pose.scale.set(5.55,4.48,Math.hypot(1.1,ground-deck)/.30);
  pose.updateMatrix();
  return pose;
}
export class Freight {
  private ticks:((stage:number,dt:number)=>void)[]=[];
  constructor(map:ForestMap,parent:T.Group,material:T.Material){
    const k=new Kit();
    const bake=(g:T.Object3D,name:string)=>{
      const mesh=new T.Mesh(k.take(),material);mesh.name=name;g.add(mesh);return mesh;
    };
    const deckY=map.waterAt(3,-45)!.level+.28;
    const raft=new T.Group();raft.name='Cable ferry';parent.add(raft);
    const anchors=(side:number)=>new T.Vector3(...(side<0?[-.172,.062,-.155]:[.151,.062,-.108]));
    const near=landingPose(map,1),far=landingPose(map,-1);
    for(const sign of [-1,1])k.beam(anchors(sign).applyMatrix4(near.matrix).toArray(),anchors(-sign).applyMatrix4(far.matrix).toArray(),.019,iron,S.metal);
    bake(parent,'Haul ropes and landings');
    for(const [index,points] of loads.entries()){
      const road=track([...points,bays[index]]),length=road.getLength(),unload=length-1.32,start=index?4:2;
      const cart=new T.Group();cart.name=index?'Millwheel carrier':'Filter trolley';parent.add(cart);
      for(let j=-2;j<=2;j++)k.box([.164,.091,1.076],[.168*j,.466,0],j%2?wood:dark);
      for(const s of [-1,1]){
        for(const t of [-1,1])k.box([.074,.452,.076],[s*.398,.633,t*.492],dark);
        for(const h of [.575,.738]){
          k.box([.065,.115,1.058],[s*.392,h,0],teal);
          k.box([.749,.113,.064],[0,h,s*.503],wood);
        }
        k.beam([s*.34,.49,-.478],[s*.34,1.055,-.79],.042,wood);
        k.beam([-.493,.236,s*.328],[.493,.236,s*.328],.042,iron,S.metal);
      }
      k.beam([-.392,1.055,-.79],[.392,1.055,-.79],.053,brass,S.metal);
      bake(cart,'Timber bed');
      k.ring(.208,.028,[0,0,0],iron,[0,Math.PI/2,0]);
      for(let i=0;i<8;i++)k.beam([0,0,0],[0,.2*Math.sin(i*Math.PI/4),.2*Math.cos(i*Math.PI/4)],.017,wood);
      k.stud([.064,.055,.055],[0,0,0],brass);
      const wheel=k.take(),wheels:T.Mesh[]=[];
      for(const x of [-.466,.466])for(const z of [-.328,.328]){
        const m=new T.Mesh(wheel,material);m.name='Suspension';m.position.set(x,.236,z);cart.add(m);wheels.push(m);
      }
      const cargo=new T.Group();cargo.name=index?'Strapped wheel':'Filter cores';cart.add(cargo);
      const point=new T.Vector3(),ahead=new T.Vector3(),back=new T.Vector3();
      let distance=0,spin=0,placed=false;
      const hub=new T.Vector3();
      this.ticks.push((stage,dt)=>{
        const old=distance;
        if(map.shipment){
          const target=map.shipment[index];
          distance=Number.isFinite(target)?target:distance<unload-.05?length:Math.min(length,distance+dt*1.6);
        }else if(stage<start)distance=0;
        else if(stage>start)distance=length;
        else distance=Math.min(length,distance+dt*(index?2.86:1.69));
        cargo.visible=distance<unload&&(!index||map.wheelLoaded);
        if(placed&&distance===old)return;
        placed=true;
        const u=distance/length;
        road.getPoint(u,point);road.getPoint(Math.min(1,u+.29/length),ahead);road.getPoint(Math.max(0,u-.29/length),back);
        const {x,z}=point,yaw=Math.atan2(ahead.x-back.x,ahead.z-back.z);
        const onFerry=index&&z< -42.16&&z> -48.84;
        if(index)raft.position.set(3,deckY,T.MathUtils.clamp(z,-48.84,-42.16));
        const height=(a:number,b:number)=>{
          if(index&&b< -41&&b> -50)return T.MathUtils.lerp(deckY,map.ground(a,b> -45?-41:-50),Math.max(0,1-Math.min(-41-b,b+50)/1.1));
          return map.ground(a,b);
        };
        const across=(side:number)=>height(x+side*.466*Math.cos(yaw),z-side*.466*Math.sin(yaw));
        cart.position.set(x,(across(1)+across(-1))*.5,z);
        cart.rotation.set(-Math.atan2(height(ahead.x,ahead.z)-height(back.x,back.z),ahead.distanceTo(back)),yaw,Math.atan2(across(1)-across(-1),.932),'YXZ');
        if(!onFerry)spin+=(distance-old)/.236;
        // Short suspension travel keeps all four wheels planted on uneven shoulders.
        for(const w of wheels){
          w.rotation.x=spin;
          w.position.y=.236;
          for(let pass=0;pass<2;pass++){
            hub.copy(w.position).applyQuaternion(cart.quaternion).add(cart.position);
            w.position.y=T.MathUtils.clamp(w.position.y+height(hub.x,hub.z)+.236-hub.y,.127,.345);
          }
          const axle=w.userData.axle as T.Group|undefined;
          if(axle){
            axle.rotation.z=spin*.236/.262;
            axle.position.y=(w.position.y-.236)/3.35;
          }
        }

      });
    }
    k.dispose();this.update(0,0);
  }
  update(stage:number,dt:number){for(const tick of this.ticks)tick(stage,dt)}
}
