import * as T from 'three';
import {groundGoat,soles} from './goat-ground.js';
import {costume,type Doll} from '../render/kottar-rig.js';
import {releaseProjectModel} from '../render/imported-model.js';
import type {ContactShadows} from '../render/contact-shadows.js';
import type {NightWorld} from './night-world.js';
import type {GrannyPose} from '../cinematic/actors.js';
import {scarfStop,dist,type Local,type Point} from './delivery.js';

const paths={
  Vante:'@project/assets/models/thaw/frog.glb',
  Nystan:'@project/assets/models/cast/Nystan.glb',
  Julbocken:'@project/assets/models/cast/Julbocken.glb',
  Bun:'@project/assets/models/cast/Bun.glb',
  Ekorre:'@project/assets/models/thaw/squirrel.glb',
  Halmkalv:'@project/assets/models/thaw/yak.glb',
  Fox:'@project/assets/models/cast/Fox.glb',
  Honey:'@project/assets/models/cast/Honey.glb',
  Pushcart:'@project/assets/models/cast/Pushcart.glb',
  Sleigh:'@project/assets/models/cast/Sleigh.glb',
  Kyrkskatan:'@project/assets/models/cast/Kyrkskatan.glb',
  Cranberry:'@project/assets/models/cast/Cranberry.glb',
  Mus:'@project/assets/models/cast/Mus.glb',
  MorMus:'@project/assets/models/cast/MorMus.glb',
  Pine:'@project/assets/models/cast/Pine.glb',
  Igelkott:'@project/assets/models/thaw/hedgehog.glb',
  Ingrid:'@project/assets/models/cast/Ingrid.glb',
  Skata:'@project/assets/models/thaw/bird.glb',
};
type Name=keyof typeof paths;
type Kit=Awaited<ReturnType<typeof costume>>;
type Entry={pending?:Promise<void>;kit?:Kit;age:number;failed?:boolean};
type Actor={name:Name;doll:Doll;age:number;mouth?:T.Object3D;lipRest?:T.Vector3};
const props=new Set<Name>(['Cranberry','Pine','Honey','Bun','Sleigh','Pushcart']);
export class ToyCast{
  private kits=new Map<Name,Entry>();
  private actors=new Map<string,Actor>();
  private closed=false;
  private dt=0;
  private foxAngle=0;
  private eye=new T.Vector3();
  private w!:NightWorld;
  private prev={x:NaN,z:NaN};
  private hour=0;
  private speechHold=0;
  private footCycles=new WeakMap<Local,{x:number,z:number,cycle:number,clip:string}>();
  constructor(private parent:T.Object3D,private night?:import("../render/night-material.js").NightRender){}
  private required=new Set<Name>();
  private plan='';
  private waiting=true;
  private error='';
  // Keep the current cast resident across cuts, even when a character is off camera.
  prepare(hour:number,intro=false){
    const plan=intro?'intro':String(hour);
    if(plan!==this.plan){
      this.plan=plan;
      const sled:Name[]=['Sleigh','Honey','Pine','Cranberry'];
      const chapters:Name[][]=[
        ['Ingrid','Ekorre','Fox'],
        ['Ekorre','Igelkott','MorMus','Pushcart','Mus','Bun'],
        ['Skata','Ekorre','Kyrkskatan'],
        ['Vante','Skata','Nystan'],
        ['Halmkalv','Vante','Ekorre',...sled],
        ['Igelkott','Halmkalv','Julbocken',...sled],
      ];
      this.required=new Set<Name>(intro?['Julbocken',...sled]:chapters[hour]??[]);
      this.required.add('Ingrid');
      this.required.add('Fox');
      if(hour>1&&!intro)this.required.add('MorMus');
      this.waiting=true;
    }
    if(!this.waiting)return '';
    let pending=false;
    this.error='';
    for(const name of this.required){
      if(this.load(name))continue;
      pending=true;
      if(this.kits.get(name)?.failed)this.error='Could not load '+name+'. Please reload.';
    }
    this.waiting=pending;
    return this.error||(pending?'Loading…':'');
  }
  valleyReady(w:NightWorld){
    this.required.clear();
    for(const a of w.route.locals)if(a.hp>0){
      this.required.add(a.kind);
      if(!this.load(a.kind))return this.kits.get(a.kind)?.failed?'A valley creature could not load. Reload to retry.':'Preparing the crossing…';
    }
    return '';
  }
  async prepareOpening(){
    this.prepare(0);
    await Promise.all([...this.required].map(name=>this.kits.get(name)?.pending));
    if(this.prepare(0))throw new Error(this.error||'Cast unavailable');
  }
  private load(name:Name){
    let item=this.kits.get(name);
    if(!item){
      const slot:Entry={age:0};this.kits.set(name,slot);item=slot;
      slot.pending=costume(paths[name],false,props.has(name),this.night).then(kit=>{
        if(this.closed){kit.dispose();releaseProjectModel(paths[name]);kit.disposeEvicted();}
        else slot.kit=kit;
      }).catch(e=>{slot.failed=true;console.error('Cast load',name,e);});
    }
    item.age=0;return item.kit;
  }
  begin(w:NightWorld,t:number,dt:number,eye:T.Vector3){
    this.w=w;this.dt=Math.min(.08,dt);this.eye.copy(eye);
    if(this.hour!==w.route.hour){
      for(const a of this.actors.values())a.age=6;
      for(const e of this.kits.values())e.age=11;
      this.hour=w.route.hour;
    }

    for(const [key,a] of this.actors){
      a.doll.model.visible=false;a.age+=dt;
      if(a.age>5){a.doll.dispose();this.actors.delete(key);}
    }
    for(const [key,e] of this.kits){
      e.age+=dt;
      if(!this.required.has(key)&&e.kit&&e.age>10){e.kit.dispose();releaseProjectModel(paths[key]);e.kit.disposeEvicted();this.kits.delete(key);}
    }
    if(w.valley)return;
    if(w.winter.action.parade>=0){
      this.load('Julbocken');this.load('Sleigh');
      for(const name of ['Bun','Honey','Pine','Cranberry'] as const)this.load(name);
    }
    if(w.route.enabled&&!w.route.active&&!w.route.cartStopped&&!['safe','chapel','loose'].includes(w.route.scene)){
      if(w.clock.night===1&&w.pumpkins.delivered>=2){this.load('MorMus');this.load('Pushcart');this.load('Mus');this.load('Bun');}
      if(w.route.scene!=='safe'&&w.clock.running&&(w.clock.night>1||w.route.done)){
        const packed=w.clock.night===4&&w.melody.parcel;
        const park=scarfStop(w.hearth);
        const mouse=packed?{x:park.x+1.5,z:park.z-.5}:{x:-8.75,z:14.79};
        const near=dist(mouse,w.keeper)<4.5;
        const heading=w.route.scene==='bundle'?-1.25:near?Math.atan2(w.keeper.x-mouse.x,w.keeper.z-mouse.z):.45;
        this.draw('host','MorMus',mouse,heading,1.79,near&&(w.keeper.ringing||w.route.cheer>0)?'Cheer':near?'Speak':'Idle');
      }
      if(w.clock.night===3&&w.brambles.gate('well')?.cleared)this.load('Ingrid');
      if(w.clock.night===5&&w.keeper.z<-43){this.load('Julbocken');this.load('Sleigh');}
      const angle=this.foxAngle,home={x:w.hearth.x-3.8+.58*Math.sin(angle),z:w.hearth.z-4.1+.46*Math.cos(angle)};
      const near=dist(home,w.keeper)<4.2;
      if(!near&&!w.route.scene)this.foxAngle+=this.dt*.68;
      const a=near?Math.atan2(w.keeper.x-home.x,w.keeper.z-home.z):Math.atan2(.58*Math.cos(angle),-.46*Math.sin(angle));
      this.draw('fox','Fox',home,a,1.04,(w.keeper.ringing||w.route.cheer>0)&&near?'PlayBow':near?'Listen':'Trot');
    }
  }
  draw(key:string,name:Name,p:Point,yaw:number,size:number,clip='',up=0,base?:number,frozen=false,phase?:number){
    const d=dist(p,this.eye),limit=name==='Pushcart'?24:props.has(name)?18:name==='Mus'?14:24;
    if(d>limit+5)return true;
    const kit=this.load(name);
    if(!kit)return false;
    if(d>limit)return true;
    let a=this.actors.get(key);
    if(!a||a.name!==name){
      a?.doll.dispose();
      const doll=kit.make();this.parent.add(doll.model);
      a={name,doll,age:0,mouth:doll.model.getObjectByName('Mouth')};
      this.actors.set(key,a);
    }
    const o=a.doll.model;o.visible=true;a.age=0;
    o.position.set(p.x,(base??this.w.map.ground(p.x,p.z))+up,p.z);
    o.rotation.set(0,yaw,0,'YXZ');o.scale.setScalar(size);
    if(name==='Julbocken')groundGoat(o,this.w.map);
    if(name==='Pushcart'){
      for(let i=1;i<=4;i++){
        const wheel=o.getObjectByName('Wheel'+i);
        if(wheel)wheel.rotation.x=(phase??0)/(.124*size);
      }
    }
    const r=this.w.route;
    const friendly=key==='ingrid'||key==='host'||key==='fox'||key==='mother'||key==='goat'&&r.escort;
    if(friendly||key==='bakeryCart'||key==='queen'||key==='nystan'||key==='sled'||key==='goat'||key.startsWith('local')){
      if(friendly)r.villagers.set(key,{x:p.x,z:p.z,h:size,r:key==='fox'?.55:key==='goat'?.92:.63,yaw});
      const lit=r.hover===key?1:0;
      if(o.userData.highlight!==lit){
        o.userData.highlight=lit;
        o.traverse(child=>{if((child as T.Mesh).isMesh)child.userData.focused=lit;});
      }
      if(r.sceneActor===key){
        if(key==='host')clip=r.speaker==='MorMus'?'Speak':'Idle';
        if(key==='fox')clip=!r.sceneBeat?'Listen':r.sceneU<.75?'PlayBow':'Idle';
        if(key==='ingrid')clip=r.speaker!=='Ingrid'?'Idle':r.sceneTime<1?'Wave':r.sceneU>.68?'Offer':'Speak';
      }else if(r.scene&&['host','fox','ingrid'].includes(key))clip='Idle';
    }
    const t=r.sceneTime;
    const gesture=(start:number,duration:number)=>Math.sin(Math.PI*Math.min(1,Math.max(0,(t-start)/duration)))**2;
    if(r.scene){
      if(name==='MorMus'&&clip==='Cheer'&&t>1.16)clip='Idle';
      if(name==='MorMus'&&r.scene==='safe'&&t>1.16&&r.speaker==='MorMus')clip='Speak';
      if(key==='ingrid'&&clip==='Offer')phase=Math.min(.54,Math.max(0,(r.sceneU-.68)*3));
      if(key==='fox'&&clip==='PlayBow')phase=Math.min(.98,Math.max(0,(r.sceneU-.44)*3.3));
      if(key==='goat'&&clip==='Bow')phase=Math.min(.97,t/2.65);
      if(key==='goat'&&clip==='Stamp'&&t>1.2)clip='Idle';
    }
    if(a.lipRest&&a.mouth)a.mouth.scale.copy(a.lipRest);
    if(clip)a.doll.pose(clip,frozen?0:this.dt,phase,1,name==='Igelkott'&&clip==='Roll'?.05:.13);
    if(r.scene && r.speaker===name && r.bossSpeech>0){
      const beat=Math.min(1,r.bossSpeech*1.4);
      if(name==='Kyrkskatan')a.doll.accent('Beak',.19*beat);
      if(name==='Julbocken'){
        a.doll.accent('Head',.055*beat);
        a.doll.accent('Beard',-.085*beat);
      }
      if(name==='Nystan'){
        a.doll.accent('ClawL',-.13*beat,0,.08*beat);
        a.doll.accent('ClawR',-.1*beat,0,-.08*beat);
      }
    }
    if(name==='MorMus'&&a.mouth){
      (a.lipRest??=new T.Vector3()).copy(a.mouth.scale);
      if(r.scene){
        const talk=Math.min(1,r.mouseSpeech*1.6);
        a.mouth.scale.set(1+.12*talk,.39+.8*talk,1);
      }
    }
    if(r.scene&&clip!=='Push'){
      if(name==='MorMus'){
        const reach=r.scene==='bundle'?gesture(.6,2.7):gesture(1.2,1.6);
        a.doll.accent('ArmR',-.52*reach,0,-.26*reach);
        a.doll.accent('ElbowR',-.35*reach);
        a.doll.accent('Head',.19*reach,.36*reach);
      }else if(key==='fox'){
        const listen=gesture(.44,2.3);
        a.doll.accent('Head',0,-.32*listen,.26*listen);
        a.doll.accent('EarL',-.4*gesture(.55,.56));
      }
    }
    return true;
  }
  // Tap the final poses, including staged offsets and flying height, once per frame.
  contacts(dst:ContactShadows){
    for(const [key,a] of this.actors){
      const o=a.doll.model;
      if(!o.visible||key==='ingrid'||key.startsWith('cargo'))continue;
      const {x,z,y}=o.position,sy=o.scale.y;
      const lift=Math.max(0,y-this.w.map.ground(x,z));
      const dx=Math.sin(o.rotation.y),dz=Math.cos(o.rotation.y);
      const opacity=1/(1+lift*2);
      const sled=a.name==='Sleigh',cart=a.name==='Pushcart',goat=a.name==='Julbocken';
      const length=cart?.56:sled?.52:goat?.46:.34;
      dst.oval(x,z,dx,dz,sy*length,sy*(cart?.44:.32),.54*opacity);
      dst.cast(x,z,.82,-.572,sy*1.14,sy*.33,.24*opacity);
      if(goat){
        const e=o.matrix.elements;
        o.updateMatrix();
        for(const [u,v] of soles)dst.add(x+e[0]*u+e[8]*v,z+e[2]*u+e[10]*v,sy*.109,.76);
      }else if(cart||sled){
        for(const side of [-1,1]){
          const xx=x+side*dz*sy*(cart?.264:sled?.184:.104);
          const zz=z-side*dx*sy*(cart?.264:sled?.184:.104);
          if(sled)dst.oval(xx,zz,dx,dz,.44*sy,.09*sy,.6);
          else for(const end of [-1,1]){
            const d=sy*end*(cart?.273:.18);
            dst.add(xx+dx*d,zz+dz*d,sy*.128,.69);
          }
        }
      }else dst.add(x,z,sy*.195,.51*opacity);
    }
  }
  ingrid(p:GrannyPose){
    if(!p.shown){this.prev.x=NaN;this.speechHold=0;return false;}
    const walking=dist(p,this.prev)>.0004;
    this.prev.x=p.x;this.prev.z=p.z;
    this.speechHold=p.talk>.02?.18:Math.max(0,this.speechHold-this.dt);
    const clip=walking?'Walk':p.offer>.1||p.pat>.15?'Offer':this.speechHold>0?'Speak':'Idle';
    if(!this.draw('ingrid','Ingrid',p,p.heading,1.77,clip))return false;
    const a=this.actors.get('ingrid');
    if(a?.mouth)a.mouth.scale.set(1+.12*p.talk,.39+.8*Math.min(1,p.talk*1.6),1);
    if(a)a.doll.accent('Head',p.stoop*.11,Math.max(-.43,Math.min(.43,p.look*.45)));
    return true;
  }
  local(a:Local,j:number){
    const key='local'+j,k=a.kind,run=a.state==='dash',wind=a.state==='warn',rest=a.state==='rest'||a.state==='stuck',back=a.state==='return';
    const cast=a.special;
    const trick=k==='Ekorre'&&a.lock>0&&!this.w.route.scene?({throw:'Throw',pounce:'Pounce',sweep:'Sweep',dodge:'Dodge'} as const)[a.trick]:'';
    let clip=trick?trick:cast?(k==='Vante'?'Hop':k==='Skata'?'Fly':k==='Igelkott'?'Shake':'Stamp'):a.moving&&!run&&!back&&!wind?
      (k==='Igelkott'?'Scurry':k==='Halmkalv'?'Trot':k==='Ekorre'?'Run':k==='Vante'?'Hop':'Fly'):
      k==='Vante'?(run?'Leap':wind?'Ready':rest?'Stun':back?'Hop':'Idle'):
      k==='Skata'?(rest?'Stun':run?'Dive':back?'Carry':'Fly'):
      k==='Halmkalv'?(run?'Charge':wind?'Stamp':a.state==='stuck'?'Shake':rest?'Stuck':back?'Trot':'Idle'):
      k==='Ekorre'?(back&&dist(a,a.home)>.4?'Run':a.bag.length?(a.time>5.2?'Catch':'Guard'):rest?'Release':a.lock>=.5?'Guard':a.lock>0?'Release':'Idle'):
      run?'Roll':wind?'Curl':rest?(a.time<1.48?'Shake':'Dazed'):back&&dist(a,a.home)>.4?'Scurry':'Idle';
    const size={Vante:1.12,Skata:1.15,Halmkalv:1.18,Ekorre:1.04,Igelkott:1.17}[k];
    // Sample the authored poses. Keep all bind transforms and dimensions intact.
    const u=cast?Math.min(1,cast.elapsed/cast.duration):0;
    const settle=cast?Math.max(0,1-(cast.elapsed-cast.duration)/.29):0;
    const pulse=cast?.hit?Math.min(1,settle):Math.sin(u*Math.PI/2);
    let phase:number|undefined=trick?1-a.lock/(trick==='Dodge'?.34:1.18)
      :cast?u*(k==='Skata'?.46:k==='Igelkott'?.75:.98)
      :wind&&clip!=='Fly'?1-a.time/a.windup:run&&(k==='Skata'||k==='Vante')?1-a.time/Math.max(.01,a.delay):undefined;
    // Keep each creature's feet and rolling shell in phase with its actual displacement.
    const motion=this.footCycles.get(a)??{x:a.x,z:a.z,clip,cycle:0};
    const delta=Math.hypot(a.x-motion.x,a.z-motion.z);
    // Finish the forward roll upright before blending to the recovery stance.
    const finishing=motion.clip==='Roll'&&clip!=='Roll'&&motion.cycle>0&&motion.cycle<1;
    if(finishing){
      if(a.frost<=0)motion.cycle=Math.min(1,motion.cycle+this.dt*3.5);
      clip='Roll';
      phase=Math.min(.99999,motion.cycle);
    }
    if(clip!==motion.clip)motion.cycle=0;
    if(!finishing&&!cast&&['Roll','Trot','Scurry','Run','Charge','Hop'].includes(clip)){
      const stride=clip==='Roll'?2*Math.PI*.333:clip==='Trot'?.85:clip==='Charge'?1.56:clip==='Scurry'?.505:clip==='Hop'?.72:.61;
      if(a.frost<=0&&delta<2)motion.cycle=(motion.cycle+Math.min(delta/(size*stride),this.dt*(clip==='Charge'?4.6:3.55)))%1;
      phase=motion.cycle;
    }
    motion.x=a.x;motion.z=a.z;motion.clip=clip;this.footCycles.set(a,motion);
    const rise=cast&&k==='Skata'?.32*Math.sin(u*Math.PI):cast&&k==='Vante'?.48*Math.sin(u*Math.PI):0;
    const twist=cast&&k==='Igelkott'?.32*Math.sin(u*Math.PI*4):0;
    const ok=this.draw(key,k,a,a.heading+twist,size,clip,a.lift+rise,undefined,a.frost>0,phase);
    const doll=this.actors.get(key)?.doll;
    const o=doll?.model;
    if(doll&&k==='Ekorre'&&this.w.route.greeter===a&&this.w.route.greeting>=0){
      const t=this.w.route.greeting;
      const wave=Math.sin(Math.PI*Math.min(1,t/1.85))**2;
      doll.accent('ArmL',-.68*wave,0,.37*wave);
      doll.accent('ElbowL',-.45*wave,0,.26*wave*Math.sin(t*9));
      doll.accent('Tail',.19*wave,.25*wave);
      doll.accent('Head',0,.28*wave,.14*wave);
    }
    if(o&&a.hp<=0){
      const f=Math.min(1,Math.max(.001,(a.time-8.5)*2));
      o.scale.multiplyScalar(f);o.position.y+=.45*Math.sin(f*Math.PI);
    }
    if(o&&cast&&k==='Skata')o.rotation.x+=.38*pulse;
    if(o&&cast&&k==='Vante')o.rotation.x+=.29*pulse;
    if(o&&!cast&&a.recoil>0){
      const kick=Math.sin(Math.PI*a.recoil/.24);
      o.position.y+=kick*.13;o.rotation.x-=kick*.21;
    }
    return ok;
  }
  cargo(origin:Point,yaw:number,floor:number,bakery:boolean,packed=true){
    // Local offsets follow the floor of each GLB, including its baked slope.
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const put=(id:number,name:Name,x:number,z:number,size:number,rise:number,turn:number)=>{
      const base=floor+(bakery?.466+.041*z:.511-.077*z)+rise;
      this.draw('cargo'+id,name,{x:origin.x+x*c+z*s,z:origin.z+z*c-x*s},yaw+turn,size,'',0,base);
    };
    if(bakery){
      for(let row=0;row<4;row++){
        const z=(row-1.5)*.254;
        for(let col=0;col<2;col++){
          const i=row*2+col;
          put(i,'Bun',(col-.5)*.277,z,.257,0,i*1.8);
        }
        put(8+row,'Bun',row%2?.022:-.022,z,.253,.114,row*2.3+.4);
      }
      return;
    }
    for(let row=0;row<4;row++){
      const z=-.545+row*.362;
      for(let col=0;col<2;col++){
        const i=2*row+col;
        const name=i===0||i===7?'Cranberry':i%3===0?'Pine':'Honey';
        put(i,name,(col-.5)*.368,z,name==='Cranberry'?.49:.378,0,(i%3-1)*.05);
      }
    }
    // Leave the centre clear for Gunnar's scarf on the return trip.
    put(8,'Pine',.158,-.54,.34,.268,.14);
    put(9,'Honey',-.16,.54,.35,.319,-.09);
    if(!packed)put(10,'Cranberry',-.14,-.15,.46,.277,-.12);
  }
  dispose(){
    this.closed=true;
    for(const a of this.actors.values())a.doll.dispose();
    for(const [name,e] of this.kits)if(e.kit){e.kit.dispose();releaseProjectModel(paths[name]);e.kit.disposeEvicted();}
    this.kits.clear();this.actors.clear();
  }
}
