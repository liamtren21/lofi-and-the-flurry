import {valleyBossSites} from '../game/valley-hazard.js';
import {landingPose} from './freight.js';
import * as T from 'three';
import {costume,type Doll} from '../render/kottar-rig.js';
import type {NightRender} from '../render/night-material.js';
import type {NightWorld} from '../game/night-world.js';
import type {ForestMap} from './forest-map.js';
const paths={
 raft:'@project/assets/models/thaw/raft.glb',
 wellhouse:'@project/assets/models/thaw/wellhouse.glb',
 filterhouse:'@project/assets/models/thaw/filterhouse.glb',
 sluice:'@project/assets/models/thaw/sluice.glb',
 nursery:'@project/assets/models/thaw/nursery.glb',
 screen:'@project/assets/models/thaw/screen.glb',
 core:'@project/assets/models/thaw/core.glb',
 brake:'@project/assets/models/thaw/brake.glb',
 rake:'@project/assets/models/thaw/rake.glb',
 drain:'@project/assets/models/thaw/drain.glb',
 landing:'@project/assets/models/thaw/landing.glb',
 barrier:'@project/assets/models/thaw/barrier.glb',
 hoist:'@project/assets/models/thaw/hoist.glb',
 mill:'@project/assets/models/thaw/mill.glb',

 kalimba:'@project/assets/models/thaw/kalimba.glb',
 awakening:'@project/assets/models/thaw/awakening.glb',
 net:'@project/assets/models/thaw/net.glb',
 pipes:'@project/assets/models/thaw/pipes.glb',
 toolbox:'@project/assets/models/thaw/toolbox.glb',
 valve:'@project/assets/models/thaw/valve.glb',
 kid:'@project/assets/models/thaw/kid.glb',
 chief:'@project/assets/models/thaw/chief.glb',
 sage:'@project/assets/models/thaw/sage.glb',
 maker:'@project/assets/models/thaw/maker.glb',
 scout:'@project/assets/models/thaw/scout.glb',
 diver:'@project/assets/models/thaw/diver.glb',
 grower:'@project/assets/models/thaw/grower.glb',
 teacher:'@project/assets/models/thaw/teacher.glb',
 courier:'@project/assets/models/thaw/courier.glb',
 weaver:'@project/assets/models/thaw/weaver.glb',
 porter:'@project/assets/models/thaw/porter.glb',
 mechanic:'@project/assets/models/thaw/mechanic.glb',
 bubble:'@project/assets/models/thaw/bubble.glb',
 crab:'@project/assets/models/thaw/crab.glb',
 skimmer:'@project/assets/models/thaw/skimmer.glb',
 cup:'@project/assets/models/thaw/cup.glb',

 pin:'@project/assets/models/thaw/pin.glb',
 handle:'@project/assets/models/thaw/handle.glb',
 torch:'@project/assets/models/thaw/torch.glb',
 barrel:'@project/assets/models/thaw/barrel.glb',
 bucket:'@project/assets/models/thaw/bucket.glb',
 cart:'@project/assets/models/thaw/cart.glb',
 stones:'@project/assets/models/thaw/stones.glb',
 rock:'@project/assets/models/thaw/rock.glb',
 bush:'@project/assets/models/thaw/bush.glb',
 pine:'@project/assets/models/thaw/pine.glb',
 ice:'@project/assets/models/thaw/ice.glb',
 lamp:'@project/assets/models/thaw/lamp.glb',
 sign:'@project/assets/models/thaw/sign.glb',
 fence:'@project/assets/models/thaw/fence.glb',
 bench:'@project/assets/models/thaw/bench.glb',
 tap:'@project/assets/models/thaw/tap.glb',
 falls:'@project/assets/models/thaw/falls.glb',
 lock:'@project/assets/models/thaw/lock.glb',
 gate:'@project/assets/models/thaw/gate.glb',
 pump:'@project/assets/models/thaw/pump.glb',
 basin:'@project/assets/models/thaw/basin.glb',
};
type Name=keyof typeof paths;
type Kit=Awaited<ReturnType<typeof costume>>;
const villagers:[Name,number,number,number,string,number,number][]=[
 ['kid',-26,25.16,0.86,'Offer',22,23],['chief',1.35,34.1,1.13,'Welcome',0,2],
 ['sage',-2.46,32.44,1.07,'Inspect',1,2],['maker',-5.85,-73.5,1.2,'Hammer',14,19],
 ['scout',-6.45,10.78,1.06,'Wave',3,6],['diver',-9.03,-12.86,1.12,'Signal',7,9],
 ['grower',36.29,-40.66,1.08,'Turn',10,12],['teacher',-27.93,25.69,1.15,'Applaud',22,23],
 ['mechanic',2.61,32.14,1.08,'Hammer',2,2],['courier',-4.68,14.32,1.05,'Wave',4,6],
 ['weaver',-12.87,19.15,1.07,'Weave',0,23],['porter',4.71,-39.46,1.15,'Lift',12,13]
];
export class ValleyCast{
 private fanAngle=0;
 private fanSpeed=0;
 private kits=new Map<Name,Kit>();
 private dolls:Doll[]=[];
 private actors=new Map<Name,Doll>();
 private closed=false;
 readonly ready:Promise<void>;
 private kalimba?:T.Group;private cup?:T.Group;private iceCave?:T.Group;
 private gear=new Map<Name,T.Group>();private key?:T.Group;private water?:T.Object3D;
 private iceGate?:T.Group;private fall?:T.Group;
 private pending=new Set<Name>();
 private tools:[Name,number,number,number,number][]=[
  ['net',-2,10,2.13,0],['toolbox',1.63,32.54,1.48,-.36],
  ['pipes',-5.24,-74.25,1.82,.32],['valve',32.83,-41.69,1.91,.29]
 ];
 private streamTools(x:number,z:number,stage:number){
  for(const [id,px,pz,h,yaw] of this.tools){
   if((stage>3&&id==='net')||this.pending.has(id)||this.gear.has(id)||Math.hypot(px-x,pz-z)>21)continue;
   this.pending.add(id);
   costume(paths[id],false,true,this.night).then(kit=>{
    if(this.closed){kit.dispose();return}
    this.kits.set(id,kit);
    const m=id==='net'?this.add(id,0,.47,h,0,.23,this.root.getObjectByName('Filter trolley')!).model:this.add(id,px,pz,h,yaw).model;
    m.visible=false;this.gear.set(id,m);
   }).catch(e=>{console.error('Repair prop',id,e);setTimeout(()=>this.pending.delete(id),5000)});
  }
 }
 constructor(private map:ForestMap,private root:T.Group,private night:NightRender){
  const actors=new Set<string>([...villagers.map(v=>v[0]),'crab','skimmer','bubble']);
  this.ready=Promise.all((Object.keys(paths) as Name[]).filter(n=>!this.tools.some(t=>t[0]===n)).map(async n=>{
   const k=await costume(paths[n],false,!actors.has(n),night);
   if(this.closed)k.dispose();else this.kits.set(n,k);
  })).then(()=>{if(!this.closed)this.place()});
 }
 private add(id:Name,x:number,z:number,scale:number,yaw=0,y?:number,parent:T.Object3D=this.root){
  const d=this.kits.get(id)!.make(),m=d.model;
  this.dolls.push(d);m.name='Thaw '+id;m.position.set(x,y??this.map.ground(x,z),z);
  m.rotation.y=yaw;m.scale.setScalar(scale);parent.add(m);return d;
 }
 private littleCups:T.Group[]=[];
 private parts:T.BufferGeometry[]=[];
 // The sculpt is one indexed mesh. Split at the underside, keeping the UVs and normals.
 private trolley(cart:T.Object3D){
  const body=this.add('cart',0,-.091,3.35,Math.PI/2,-.017,cart).model;
  let mesh:T.Mesh|undefined;
  body.traverse(o=>{if(o instanceof T.Mesh)mesh=o});
  if(!mesh)throw Error('Missing trolley mesh');
  const g=mesh.geometry,p=g.getAttribute('position'),idx=g.index!;
  const bins:number[][]=[[],[],[],[],[]];
  for(let i=0;i<idx.count;i+=3){
   const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2);
   const x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
   const y=(p.getY(a)+p.getY(b)+p.getY(c))/3;
   const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
   const hub=x<-.03?-.135:.087;
   const wheel=y<.13||(Math.abs(z)>.073&&Math.hypot(x-hub,y-.078)<.081);
   bins[wheel?1+(z>0?2:0)+(x<-.03?1:0):0].push(a,b,c);
  }
  const sliced=(indices:number[])=>{
   const part=new T.BufferGeometry();
   for(const [name,value] of Object.entries(g.attributes))part.setAttribute(name,value);
   part.setIndex(indices);this.parts.push(part);return part;
  };
  mesh.geometry=sliced(bins[0]);
  cart.getObjectByName('Timber bed')!.visible=false;
  cart.children.filter(o=>o.name==='Suspension').forEach((w,i)=>{
   const pivot=new T.Group(),axle=new T.Group(),rim=new T.Mesh(sliced(bins[i+1]),mesh!.material);
   pivot.position.set(i%2?-.135:.087,.078,0);
   rim.position.copy(pivot.position).negate();axle.add(rim);pivot.add(axle);body.add(pivot);
   w.visible=false;w.userData.axle=axle;
  });
 }
 private passenger?:T.Group;
 private machinery?: (stage:number,time:number,dt:number)=>void;
 // Bubble is a transient image on the pool, never a resident or a quest target.
 private springImage?:(step:number,cinema:boolean,dt:number)=>void;
 private fitSpringImage(spring:T.Object3D){
  const surface=spring.getObjectByName('Spring water surface')!;
  const spirit=this.add('bubble',.86,1.48,1,0,.041,surface);
  const image=spirit.model;
  image.visible=false;
  image.rotation.x=-Math.PI/2;
  image.scale.set(1.04,1.04,.028);
  const materials=new Set<T.Material>();
  image.traverse(obj=>{
   if(!(obj instanceof T.Mesh))return;
   obj.castShadow=false;
   for(const mat of Array.isArray(obj.material)?obj.material:[obj.material]){
    mat.transparent=true;mat.depthWrite=false;mat.opacity=0;materials.add(mat);
   }
  });
  let last=-1,age=3;
  this.springImage=(step,cinema,dt)=>{
   if(last===2&&step===3)age=0;
   last=step;
   if(step!==3)age=3;
   if(!cinema)age=Math.min(3,age+dt);
   image.visible=!cinema&&age<3;
   if(!image.visible)return;
   const alpha=.56*Math.sin(Math.PI*age/3)**2;
   for(const mat of materials)mat.opacity=alpha;
   image.position.x=.86+.024*Math.sin(age*6);
   spirit.pose('Bless',dt);
  };
 }
 private freightDeck?:T.Object3D;
 private wheelCarrier?:T.Object3D;
 private fitWaterworks(){
  const group=(name:string)=>this.root.getObjectByName(name)!;
  const put=(parent:T.Object3D,id:Name,scale:number,x=0,y=0,z=0,yaw=0)=>
    this.add(id,x,z,scale,yaw,y,parent).model;
  const filter=group('Filter Crossing'),well=group('Well Junction'),garden=group('Orchard Terrace'),dam=group('Spillway Dam');
  const plant=put(filter,'filterhouse',4.04,0,-.09,-.26);
  put(filter,'hoist',4.5,-2.12,-.09,.81,.31);
  const cable=group('Intake cable');cable.position.set(-2.10,1.26,.88);cable.rotation.y=.31;cable.scale.x=.63;
  const stone=put(well,'wellhouse',4.28,0,-.11);
  const net=put(well,'screen',3.64,0,1.72,1.36);
  const orchard=put(garden,'nursery',4.85,0,-.053,-.48);
  const wall=put(dam,'sluice',5.96,0,-.31);
  const wheel=put(dam,'mill',2.89,0,2.68,1.15);
  const brake=put(dam,'brake',2.92,2.55,-.38,1.65);
  const lever=brake.getObjectByName('Lever')!;
  const shutter=wall.getObjectByName('Shutter')!;
  const small=orchard.getObjectByName('GardenWheel')!;
  const inlet=plant.getObjectByName('TapValve')!;
  const valves=[0,1,2].map(i=>stone.getObjectByName('Branch'+i)!);
  const rakes=[-1,1].map(side=>{
    const joint=group('Rake arm '+side);
    put(joint,'rake',2.1,0,-1.45);
    return {side,joint};
  });
  // Match both bank elevations to the cart's travel surface. The raft origin is deck level.

  const raft=put(group('Cable ferry'),'raft',3.32);
  this.wheelCarrier=group('Millwheel carrier');
  this.freightDeck=raft;raft.scale.z=2.28;
  this.passenger=put(this.root,'raft',4.55);
  this.passenger.scale.set(3.32,3.32,2.28);
  this.passenger.name='Passenger ferry';
  this.passenger.visible=false;
  for(const side of [-1,1]){
   const pose=landingPose(this.map,side),ramp=put(this.root,'landing',1);
   ramp.position.copy(pose.position);ramp.quaternion.copy(pose.quaternion);ramp.scale.copy(pose.scale);
  }
  const cargo=group('Strapped wheel');
  const load=put(cargo,'mill',1.08,0,1.05,0,Math.PI/2);
  load.scale.z=.95;
  for(const x of [-.161,.161])for(const z of [-.194,.194])put(group('Filter cores'),'core',1.06,x,.525,z);
  for(const {points} of this.map.beds.cuts){
   const [x,z]=points.at(-1)!,[px,pz]=points.at(-2)!;
   const a=Math.atan2(x-px,z-pz);
   const drain=put(this.root,'drain',6.95,x+.35*Math.sin(a),this.map.ground(x,z)-.53,z+.35*Math.cos(a),a+Math.PI);
   drain.scale.y=5.94;
  }
  for(const [x,z,u,v] of [[-13.5,7.78,-10.13,6.91],[-6.77,10.66,-5.07,9.65]]){
   const h=this.map.ground(x,z),rise=this.map.ground(u,v)-h,len=Math.hypot(u-x,v-z);
   const rail=put(this.root,'barrier',4.12,(x+u)/2,h+rise/2-.08,(z+v)/2,Math.atan2(z-v,u-x));
   rail.scale.x=2*Math.hypot(len,rise);rail.rotation.order='YXZ';rail.rotation.z=Math.atan2(rise,len);
  }
  let last=-1;
  this.machinery=(stage,time,dt)=>{
   const fade=last<0?1:1-Math.exp(-dt*4);last=stage;
   const sluice=this.map.sluice;
   const turn=(obj:T.Object3D,angle:number)=>obj.rotation.z+=(angle-obj.rotation.z)*fade;
   turn(inlet,stage>=2?1.68:0);
   valves.forEach((v,i)=>turn(v,stage>=3?(i%2?-1:1)*1.25:0));
   net.position.y+=((stage>=3?2.88:1.72)-net.position.y)*fade;
   net.visible=net.position.y<2.72;
   if(stage>=4)small.rotation.z-=dt*.42;
   wheel.visible=!!this.map.wheelMounted;
   if(stage>=5)wheel.rotation.z-=dt*.67;
   shutter.position.y+=((stage>=5?.51:.37)-shutter.position.y)*fade;
   turn(lever,sluice?.held||stage>=5?-.94:0);
   for(const {side,joint} of rakes){
    const swing=(stage>=5||sluice?.stopped) ? .049 : sluice ? .05+.79*Math.max(0,1-Math.abs(sluice.beat-1.25)/.65) : .28+.41*Math.sin(time*1.8+side);
    turn(joint,side*swing);
   }
  };
 }

 private place(){
  this.fitWaterworks();
  const group=(n:string)=>this.root.getObjectByName(n)!;
  for(const [n,x,z,h] of villagers){
   const d=this.add(n,x,z,h,z>20&&x< -20?Math.PI:0);
   this.actors.set(n,d);d.pose('Idle',0);
  }
  for(const [n,h] of [['crab',1.26],['skimmer',1.65]] as const){
   const {x,z}=valleyBossSites[n];
   let d=this.add(n,x,z,h);this.actors.set(n,d);d.pose('Idle',0)
  }
  const gate=group('Lofi Valley'),spring=group('Spring Square'),tap=group('School tap');
  gate.children.forEach(o=>o.visible=false);
  this.add('gate',0,0,6.9,0,-.16,gate);
  this.fitSpringImage(spring);
  spring.children[0].visible=false;
  for(const o of spring.children)if(o.type==='Group'||o.position.y>3)o.visible=false;
  const basin=this.add('basin',0,0,5.49,0,-.21,spring).model;
  basin.scale.y=2.37;
  this.add('pump',0,-.12,3.97,0,.12,spring);
  this.key=this.add('pin',-.67,2.37,1.36,0,.674,spring).model;
  this.add('handle',-1.02,2.27,1.04,.58,.674,spring);
  const oldTap=tap.children[0];oldTap.visible=false;
  this.add('tap',0,0,1.72,0,0,tap);
  this.cup=this.add('cup',0,.46,1.04,0,.644,tap).model;
  for(let j=0;j<4;j++){
   const cup=this.add('cup',0,0,.51).model;cup.visible=false;this.littleCups.push(cup);
  }
  this.water=group('First cup');
  this.kalimba=this.add('kalimba',0,34,.279).model;
  this.kalimba.rotation.x=-.22;

  for(const [x,z,yaw] of [[-7.9,24.1,-.4],[31,10,-.75]])this.add('cart',x,z,3.35,yaw);
  this.add('barrel',4.4,26.1,2.3,-.55);
  this.add('bucket',4.94,26.25,1.46,.5);
  this.add('bench',-36,-32.8,2.32,-.1);
  this.add('torch',-27.57,25.24,1.2,-.7);
  for(const id of ['Filter trolley','Millwheel carrier'])this.trolley(group(id));
  this.add('barrel',32.08,-42.3,2.18);this.add('bucket',-8.93,-13.51,1.55);
  this.add('sign',-3.77,33.03,3.37,.7);
  this.add('bench',-22.19,25.99,2.32,Math.PI,this.map.ground(-22.19,25.99)-.037);
  for(const s of [-1,1]){
   this.add('lamp',s*3.48,31.74,4.75);
   this.add('fence',-26+s*3.81,26.58,3.02,Math.PI);
   this.add('stones',s*3.37,43.2,2.41,s);
   this.add('bush',-26+s*4.72,25.98,1.54,s);
   this.add('pine',s*5.36,42.35,6.44,s);
   this.add('rock',s*4.26,43.86,3.05,s);
   this.add('ice',s*2.59,43.38,2.21,s);
  }
  const cliff=group('Awakening Falls');
  this.iceCave=this.add('awakening',0,2.8,6.8,0,1.05,cliff).model;
  this.fall=this.add('falls',0,1.74,9.8,0,1.19,cliff).model;
  cliff.getObjectByName('Frozen cascade')!.visible=false;
  this.iceGate=this.add('lock',-9.3,8.1,2.72,.4).model;
 }
 contacts(w:NightWorld,s:import('../render/actor-shadows.js').ActorShadows){
  for(const [name,d] of this.actors){
   if(!d.model.visible)continue;
   s.body(w,d.model,d.model.scale.x);
  }
 }
 update(w:NightWorld,t:number,dt:number){
  const q=w.valley;if(!q||!this.cup)return;
  this.machinery?.(q.water,t,dt);
  if(this.passenger){
   const boat=w.teacup;
   if(this.freightDeck){
    this.freightDeck.visible=q.i<13;
    // Winch the unloaded platform back while the wheel rolls on to the dam.
    const cart=this.freightDeck.parent!;
    const freight=this.wheelCarrier!;
    if(q.i===12&&freight.position.z< -51){
     cart.position.z=T.MathUtils.lerp(-48.84,-42.16,T.MathUtils.smoothstep(-freight.position.z,51,67));
    }
   }
   this.passenger.visible=q.i>=13&&boat.stage!=='land';
   this.passenger.position.set(boat.x,boat.floorY(),boat.z);
   this.passenger.rotation.y=boat.yaw+boat.spin;
  }
  const k=w.keeper,shot=q.shot;
  this.springImage?.(q.i,!!shot,dt);
  for(const [j,cup] of this.littleCups.entries()){
   cup.visible=shot?.id==='end';
   if(!cup.visible)continue;
   const x=-25.99+(j-1.5)*.56,z=23.28;
   cup.position.set(x,this.map.ground(x,z)+.01,z);
  }
  this.kalimba!.visible=shot?shot.id==='flask'&&shot.index===0:q.i===1;
  const harp=this.kalimba!,pass=shot?.id==='flask';
  harp.scale.setScalar(.279);
  // The elder keeps the instrument until Lofi takes it.
  harp.rotation.y=pass?-.45:0;
  this.iceCave!.visible=q.water===0;
  this.fall!.visible=q.water>0;
  if(q.i>0)this.streamTools(shot?.x??k.x,shot?.z??k.z,q.i);
  for(const [id,prop] of this.gear){
   const pos=id==='net'?prop.parent!.position:prop.position;
   prop.visible=(id!=='net'||q.i<=3)&&Math.hypot(pos.x-(shot?.x??k.x),pos.z-(shot?.z??k.z))<13;
  }
  this.cup.visible=true;
  if(q.complete){
   const kid=this.actors.get('kid')!.model.getObjectByName('HandL')!;
   if(this.cup.parent!==kid){kid.add(this.cup);this.cup.position.set(0,-.04,.092);this.cup.scale.setScalar(.83)}
  }else if(this.cup.parent?.name!=='School tap'){
   this.root.getObjectByName('School tap')!.add(this.cup);this.cup.position.set(0,.644,.46);this.cup.scale.setScalar(1.04)
  }
  this.key!.visible=q.i<=2;
  this.iceGate!.visible=q.i<=5;
  if(this.water)this.water.visible=q.i===22;
  for(const [i,[name,homeX,homeZ,h,duty,start,end]] of villagers.entries()){
   const atPump=name==='maker'&&q.i<=2,atDock=name==='scout'&&q.i===13;
   const x=atPump?.94:atDock?3.84:homeX,z=atPump?33.27:atDock?-39.8:homeZ;
   const d=this.actors.get(name)!,m=d.model;
   const distance=Math.hypot(k.x-x,k.z-z),speaking=q.speaker===name;
   if(shot){
    m.visible=name===shot.resident;
    if(!m.visible)continue;
    const arrive=shot.index===0?Math.max(0,1-shot.seconds/.59)**2:0;
    const px=shot.x+shot.sign*(.72+.32*arrive),pz=shot.z-.09*shot.sign;
    m.position.set(px,this.map.ground(px,pz),pz);
    m.rotation.y=(shot.sign<0?Math.PI:0)-.68-.36*arrive;
    const act=shot.id==='end'||shot.id==='flask'||shot.id==='pump'||shot.id==='wheel'||shot.id==='axle';
    const clip=arrive>.04?'Walk':act&&shot.u<.66?shot.gesture:speaking?'Speak':shot.u>.53?shot.gesture:'Idle';
    d.pose(clip,dt,undefined,1,.13);
    if(shot.id==='flask'&&shot.index===0){
     const hand=m.getObjectByName('HandR')!;
     hand.getWorldPosition(harp.position);
     this.root.worldToLocal(harp.position);
     harp.position.y-=.10;
    }
    const beat=Math.sin(Math.PI*shot.u);
    d.accent('Head',beat*(speaking?-.065:.12)+.042*Math.sin(shot.seconds*5.6),-.16*beat,.075*beat);
    d.expression(t+i*.83,shot.id==='end'||shot.id==='return'?.86:.14,speaking?shot.jaw:0,0,0,0,speaking?shot.round:0);
    if(speaking)d.accent('ForeR',-.26*beat,0,-.12*beat);
    continue;
   }
   if(m.position.z!==z){m.position.set(x,this.map.ground(x,z),z);m.rotation.y=z>20&&x< -20?Math.PI:0}
   m.visible=(distance<37||speaking||!!q.speaker);
   if(!m.visible)continue;
   const phase=(t+i*1.37)%7.8;
   const active=atPump||atDock||(q.i>=start&&q.i<=end);
   const wave=phase<1.88&&(active||distance<3.2);
   const idleWalk=!active&&!speaking&&distance>4&&name!=='kid'&&phase>3.8;
   const step=idleWalk?.37*Math.sin((phase-3.8)*Math.PI/2):0;
   let px=x+step;
   if(!this.map.isClear(px,z,.22)||this.map.waterAt(px,z))px=x;
   const lastX=m.position.x;
   m.position.x=T.MathUtils.damp(m.position.x,px,7,dt);
   m.position.y=this.map.ground(m.position.x,z);
   const angle=distance<5||speaking?Math.atan2(k.x-m.position.x,k.z-z):idleWalk?(Math.cos((phase-3.8)*Math.PI/2)>0?1:-1)*1.27:z>20&&x< -20?Math.PI:0;
   m.rotation.y+=Math.atan2(Math.sin(angle-m.rotation.y),Math.cos(angle-m.rotation.y))*(1-Math.exp(-dt*6));
   d.pose(speaking?'Speak':wave?duty:idleWalk&&px!==x?'Walk':'Idle',dt,undefined,1,.16);
   if(idleWalk&&!wave&&!speaking&&px!==x)d.stepLegs(dt,Math.abs(m.position.x-lastX),'walk');
   if(name==='chief'&&q.i===1){
    m.getObjectByName('HandR')!.getWorldPosition(harp.position);
    this.root.worldToLocal(harp.position);harp.position.y-=.1;
    harp.rotation.y=m.rotation.y;
   }
   d.expression(t+i*.83,wave?.62:.12);
  }
  for(const n of ['crab','skimmer'] as const){
   const d=this.actors.get(n)!,crab=n==='crab',zone=q.hazard;
   const active=q.id===(crab?'knots':'joint'),done=q.i>(crab?9:14);
   const m=d.model;
   m.visible=crab?q.i>=7&&q.i<=10:q.i>=13&&q.i<=17;
   if(!m.visible)continue;
   const x=m.position.x,z=m.position.z;
   m.position.y=this.map.ground(x,z);
   const home=crab?0:.25;
   const aiming=active&&(zone.name==='jet'||zone.name==='splash')&&(zone.warning||zone.flash);
   const target=aiming?Math.atan2(zone.x-x,zone.z-z):home;
   const diff=target-m.rotation.y;
   m.rotation.y+=Math.atan2(Math.sin(diff),Math.cos(diff))*(1-Math.exp(-dt*9));
   if(active&&(zone.warning||zone.flash)){
    const u=zone.warning?.69*zone.warning:.69+.31*(1-zone.flash);
    d.pose(zone.name,dt,u,1,.06);
   }else d.pose(done||q.freeze>0?'Rest':'Idle',dt);
   if(!crab){
    // Drive the impeller independently so mixer fades never rewind it.
    const fan=m.getObjectByName('Rotor');
    if(fan){
     const attack=active&&(zone.warning||zone.flash);
     const rpm=done||q.freeze>0?0:attack?(zone.name==='spin'?146:zone.name==='jet'?95:53):22;
     this.fanSpeed+=(rpm-this.fanSpeed)*(1-Math.exp(-dt*(rpm?7:4)));
     this.fanAngle=(this.fanAngle-dt*this.fanSpeed*Math.PI/30)%(2*Math.PI);
     fan.rotation.z=this.fanAngle;
    }
   }
  }
 }
 dispose(){this.closed=true;this.parts.forEach(g=>g.dispose());this.dolls.forEach(d=>d.dispose());this.kits.forEach(k=>k.dispose())}
}
