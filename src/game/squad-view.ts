import { bakeryPass, goatMark } from '../cinematic/winter-marks.js';
import {CombatFx} from '../fx/combat-fx.js';
import {ToyCast} from './toy-cast.js';
import * as THREE from 'three';
import type { NightWorld } from './night-world.js';

// A removable wooden stand-in. Gameplay owns positions and contacts independently of the GLB.
function litSphere(width:number,height:number){
  // The village lights use custom shaders, so bake the soft fill into the proxy.
  const geometry=new THREE.SphereGeometry(1,width,height);
  const n=geometry.getAttribute('normal'), rgb:number[]=[];
  for(let i=0;i<n.count;i++){
    const light=.7+.25*n.getY(i)-.1*n.getX(i)+.12*n.getZ(i);
    rgb.push(light,light,light+.04);
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  return geometry;
}
import {makeScarf} from './gunnar-scarf.js';
import {scarfStop,looseMark,knotAnchors,well,routeLights,type Point} from './delivery.js';
const red=0xc52d3b,cream=0xffedcb,gold=0xffbc39,ink=0x302132,navy=0x294568;
class DeliveryView{
  wrap?:ReturnType<typeof makeScarf>;
  sphere=litSphere(12,9);
  box=new THREE.BoxGeometry(2,2,2);
  batches=new Map<number,THREE.InstancedMesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>>();
  constructor(private root:THREE.Object3D){}
  dispose(){
    for(const m of this.batches.values()){m.removeFromParent();m.material.dispose();m.dispose();}
    if(this.wrap){this.wrap.removeFromParent();this.wrap.geometry.dispose();this.wrap.material.map?.dispose();this.wrap.material.dispose();}
    this.sphere.dispose();this.box.dispose();this.batches.clear();
  }
  update(w:NightWorld,t:number,cast:ToyCast){
    const r=w.route,view=this;
    if(this.wrap)this.wrap.visible=false;
    for(const m of this.batches.values())m.count=0;
    const pose=new THREE.Object3D(),up=new THREE.Vector3(0,1,0);
    let x=0,y=0,z=0,s=0,c=1,scale=1;
    function origin(p:Point,a=0,h=0,size=1){
      x=p.x;z=p.z;y=w.map.ground(x,z)+h;s=Math.sin(a);c=Math.cos(a);scale=size;
    }
    function point(i:number,j:number,k:number){return new THREE.Vector3(x+(c*i+s*k)*scale,y+j*scale,z+(c*k-s*i)*scale);}
    function stamp(col:number,box=false){

      const id=box?col+0x1000000:col;
      let m=view.batches.get(id);
      if(!m){
        m=new THREE.InstancedMesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>(
          box?view.box:view.sphere,new THREE.MeshBasicMaterial({color:col,vertexColors:!box}),box?48:192);
        m.frustumCulled=false;m.count=0;view.batches.set(id,m);view.root.add(m);
      }
      if(m.count>=m.instanceMatrix.count)return;
      pose.updateMatrix();m.setMatrixAt(m.count++,pose.matrix);
    }
    function dot(col:number,i:number,j:number,k:number,a:number,b=a,f=a,box=false){
      pose.position.copy(point(i,j,k));pose.rotation.set(0,Math.atan2(s,c),0);pose.scale.set(a,b,f).multiplyScalar(scale);stamp(col,box);
    }
    function line(col:number,p:THREE.Vector3,q:THREE.Vector3,width:number){
      pose.position.lerpVectors(p,q,.5);const v=q.sub(p);pose.scale.set(width,v.length()*.5+width,width);
      pose.quaternion.setFromUnitVectors(up,v.normalize());stamp(col);
    }
    const sides=[-1,1],beat=Math.sin(t*10);
    if(!r.scene&&!r.active)for(const [j,a] of r.locals.entries()){
      if(a.hp<=0&&a.time<8.5)continue;
      origin(a,a.heading,a.lift+(a.state==='rest'?0:.033*Math.abs(beat)),a.state==='rest'?.66:1);
      cast.local(a,j);


    }
    if(w.valley)return;
    if(r.enabled&&r.hour===5&&r.escort&&r.scene!=='escort'){
      for(const [j,p] of routeLights.entries()){
        origin(p);
        dot(0x744437,0,.58,0,.07,.59,.07,true);
        dot(navy,0,1.18,0,.2,.05,.2,true);
        dot(j<r.lights?0xffde83:0x685875,0,1.4,0,.14,.2,.14,true);
        dot(navy,0,1.65,0,.22,.07,.22,true);
        dot(cream,0,1.74,0,.27,.09,.27);
        if(j<r.lights)dot(gold,0,.06,0,.46,.045,.46);
      }
    }
    function scarf(){
      if(r.scene==='bundle'||r.scene==='home'&&!r.sceneActor){
        const u=Math.min(1,r.sceneU*4.5);
        y+=.51*(1-u*u);
      }
      // Folded red wool draped across the cargo, with two cream bands and a fringe.
      if(!view.wrap){view.wrap=makeScarf();view.root.add(view.wrap);}
      view.wrap.visible=true;view.wrap.position.set(x,y,z);view.wrap.rotation.y=Math.atan2(s,c);
      for(const side of sides)for(let i=-4;i<=4;i++)
        dot(0xaa2234,side*.56,.595,.05+.046*i,.016,.053,.018);
    }
    const action=w.winter.action;
    if(r.enabled&&w.clock.night===4&&w.melody.parcel&&!r.active&&action.parade<=0){
      const p=scarfStop(w.hearth);
      if(cast.draw('sled','Sleigh',p,-1.12,2.23)&&(r.scene==="bundle"||Math.hypot(p.x-w.keeper.x,p.z-w.keeper.z)<15)){
        origin(p,-1.12);cast.cargo(p,-1.12,y,false);
        scarf();
      }
    }
    if(action.parade>0){
      const shop=w.map.props.houses.find(h=>h.seed===2)!;
      const {goat,sled,yaw,travel}=bakeryPass(shop,action.parade);
      cast.draw('goat','Julbocken',goat,yaw,1.85,'Pull',0,undefined,false,travel/(.94*1.85/2.67)%1);
      origin(sled,yaw);
      for(const side of sides){
        const offset=side*.26;
        const end=new THREE.Vector3(goat.x+offset*Math.cos(yaw),w.map.ground(goat.x,goat.z)+.6,goat.z-offset*Math.sin(yaw));
        line(0xe2b467,point(side*.32,.51,.88),end,.028);
      }
      cast.draw('sled','Sleigh',sled,yaw,2.23);
      cast.cargo(sled,yaw,w.map.ground(sled.x,sled.z),false);
    }else if(w.winter.gift>=0){
      const moving=action.arrival<1||action.bow>0&&action.bow<1;
      cast.draw('goat','Julbocken',goatMark(action),-1.76+.48*action.bow,1.85,
        moving?'Trot':action.bow>=1?'Bow':'Idle');
    }
    const saved=r.scene==='safe',cartScene=saved||r.scene==='cart';
    const loose=r.scene==='loose',drop=r.scene==='chapel'&&!r.sceneActor;
    if(r.active||r.cartStopped||saved||loose||drop){
      const slide=cartScene?-(saved?.36:1.65)*Math.pow(Math.max(0,1-r.sceneTime/2.7),saved?3:1):0;
      const u=r.sceneU;
      const special=r.scene?undefined:r.pattern;
      const phase=special?Math.min(1,special.elapsed/special.duration):0;
      const beatLeft=r.strikePeriod-r.time%r.strikePeriod;
      const b=loose?looseMark(r):cartScene?{x:r.boss.x+slide*Math.sin(r.heading),z:r.boss.z+slide*Math.cos(r.heading)}:r.boss;
      const first=!loose&&r.hour===1,bird=!loose&&r.hour===2,core=loose||r.hour===3;
      if(first||!loose&&r.hour===5){
        const cart=first?b:r.cart;
        const yaw=first?r.heading:r.sledYaw;
        origin(cart,yaw);
        // Source handle centre (0,.580,-.507), aligned with the Push mittens.
        const pusher=point(.04,0,-1.23);
        if(first){
          if(cast.draw('bakeryCart','Pushcart',cart,yaw,1.65,'',0,undefined,false,r.travel+slide))
            cast.cargo(cart,yaw,y,true);
        }else{
          const sled=cast.draw('sled','Sleigh',cart,yaw,2.23);
          if(sled)cast.cargo(cart,yaw,y,false,r.loaded);
        }
        if(r.loaded&&!first)scarf();
        if(first){
          const p=pusher;
          const pushing=!r.cartStopped&&!saved&&(!cartScene||r.sceneTime<2.7);
          const clip=pushing?'Push':saved&&!r.sceneBeat?'Cheer':r.speaker==='MorMus'?'Speak':'Idle';
          cast.draw('mother','MorMus',p,yaw,1.79,clip,0,undefined,false,pushing?((r.travel+slide)/.36%1+1)%1:undefined);
          if(cartScene){
            for(const sign of sides){
              const u=Math.max(0,Math.min(1,(r.sceneTime-(sign===1?.35:0))/2.2));
              const kid=point(sign*(saved?1.48-.8*u:.75+1.36*u),0,saved?.3-1.24*u:.42+u);
              cast.draw('kid'+sign,'Mus',kid,yaw+(saved?Math.PI+sign*.66:sign*.75),.56,
                u<1?saved?'Scurry':'Flee':'Idle');
            }
          }
        }
        else{
          if(r.progress<2||r.convoy){
            for(const side of sides){
              const offset=side*.37;
              const end=new THREE.Vector3(b.x+offset*Math.cos(r.heading),w.map.ground(b.x,b.z)+.86,b.z-offset*Math.sin(r.heading));
              line(0xe2b467,point(side*.32,.51,.88),end,.033);
            }
          }
          origin(b,r.heading,0,1.65);
          const clip=special?'Stamp':r.scene==='goat'?(!r.sceneBeat?'Stamp':'Shake'):r.scene==='knots'?(!r.sceneBeat?'Shake':'Idle'):
            r.scene==='escort'||r.scene==='arrival'?'Bow':r.scene==='home'?'Idle':r.pull?'Shake':r.loaded?(r.walking?(r.convoy?'Pull':'Trot'):'Idle'):r.escort?'Idle':r.charge>0?'Charge':r.warning<.9?'Stamp':'Trot';
          if(cast.draw('goat','Julbocken',b,r.heading,2.67,clip,0,undefined,false,special?phase*.99:r.loaded&&r.walking?r.travel/.94%1:undefined)&&r.progress>=2&&!r.escort&&r.speaker!=='Julbocken'){
            origin(b,r.heading);
            const [i,j,k]=knotAnchors[r.choice];
            dot(gold,i,j,k,.125+.025*beat);
            for(let n=0;n<10;n++){
              const a=t*2+n*Math.PI/5;dot(cream,i+.24*Math.cos(a),j+.24*Math.sin(a),k,.036);
            }
          }
        }
      }else if(bird){
        const diving=r.scene==='bird';
        const slam=!r.scene&&!special&&beatLeft<=.85;
        const h=special?1.22+.51*Math.sin(phase*Math.PI):slam?1.22-.74*(1-beatLeft/.85)**2:drop?1.14-.66*Math.sin(Math.PI*u):diving?1.45-.91*Math.sin(Math.PI*u)**4:1.22+.1*beat-.74*Math.max(0,1-(r.time%r.strikePeriod)/.49)*(r.time>1&&!r.pattern?1:0);
        cast.draw('queen','Kyrkskatan',b,r.heading,2.56,special?'Chime':slam?'Dive':drop?(u<.5?'Stun':'Fly'):diving?(u<.29?'Chime':u<.63?'Dive':'Fly'):r.cooldown>0?'Stun':r.time%r.strikePeriod>r.strikePeriod-1?'Chime':'Fly',h,undefined,false,special?phase*.46:slam?(1-beatLeft/.85)*.95:undefined);
        if(drop&&r.speaker!=='Kyrkskatan'){
          origin(b,r.heading);
          for(let j=-1;j<=1;j++){
            const f=Math.min(1,Math.max(0,(u-.19-.06*j)*2.28));
            const z=.63+.64*f,up=.13+(1.92-1.92*f*f)+.24*Math.sin(Math.PI*f);
            dot(gold,j*.61*f,up,z,.13);
            dot(gold,j*.61*f,up+.17,z,.046,.16,.046);
          }
        }
      }else if(core){
        const size=loose?.58:1.06-.12*r.progress;origin(b,0,size);
        const yaw=loose||r.progress<4?Math.atan2(w.keeper.x-b.x,w.keeper.z-b.z):r.heading;
        const lash=!r.scene&&r.progress<4&&beatLeft<.71;
        const motion=special?'Wind':lash?'Rush':loose?'Stun':r.scene==='lure'?'Wind':r.scene==='wool'?(u<.46?'Scuttle':'Wind'):r.charge>0?'Rush':r.winding||r.progress>=4&&r.warning>0?'Wind':r.progress<4?'Scuttle':'Idle';
        cast.draw('nystan','Nystan',b,special?r.heading+Math.PI*2*phase:yaw,loose?1.63:2.55-.23*r.progress,motion,0,undefined,false,special?phase*.71:lash?1-beatLeft/.71:undefined);
        for(let j=loose||r.speaker==='Nystan'?4:r.progress;j<4;j++)dot(cream,Math.cos(j*1.57+t)*size*1.3,0,Math.sin(j*1.57+t)*size*1.3,.12);
        if(r.scene==='wool'||r.scene==='lure'){
          const start=point(0,0,0);
          origin(well);
          let prev=start;
          const a=Math.atan2(b.x-well.x,b.z-well.z);
          const count=Math.floor(60*Math.min(1,u*1.65));
          for(let j=0;j<=count;j++){
            const az=a+j*Math.PI/30;
            const next=point(Math.sin(az)*1.72,.82+j*.004,Math.cos(az)*1.72);
            line(red,prev,next.clone(),.049);prev=next;
          }
        }else if(r.winding&&!loose){
          const knot=new THREE.Vector3(well.x,w.map.ground(well.x,well.z)+.92,well.z);
          line(red,point(0,0,0),knot.clone(),.054);
          line(red,knot,new THREE.Vector3(w.keeper.x,w.map.ground(w.keeper.x,w.keeper.z)+.7,w.keeper.z),.054);
          for(let j=0;j<Math.abs(r.turn)*15;j++){
            const a=r.last-Math.sign(r.turn)*j/15;origin(well,a);dot(red,0,.86+j*.009,1.68,.09);
          }
        }
      }

      origin(r.target);const h=(r.escort?1.8:first||r.target===r.cart?1.93:3.25)+.12*beat;
      if(!r.scene){dot(gold,0,h,0,.115,.36,.115);dot(gold,0,h,0,.31,.107,.31);}
      if(r.escort&&!r.scene)for(let j=0;j<20;j++)dot(gold,1.7*Math.sin(j*.314),.095,1.7*Math.cos(j*.314),.075);
    }
    for(const m of this.batches.values()){m.visible=m.count>0;if(m.visible)m.instanceMatrix.needsUpdate=true;}
  }
}

export class SquadView{
  private readonly combat:CombatFx;
  private delivery:DeliveryView;
  readonly cast:ToyCast;
  constructor(private parent:THREE.Object3D,night?:import("../render/night-material.js").NightRender){this.combat=new CombatFx(parent);this.delivery=new DeliveryView(parent);this.cast=new ToyCast(parent,night);}
  update(w:NightWorld,time:number,dt:number,eye:THREE.Vector3){
    this.cast.begin(w,time,dt,eye);
    this.delivery.update(w,time,this.cast);
    this.combat.update(w,time,eye);
  }
  dispose(){
    this.cast.dispose();this.delivery.dispose();this.combat.dispose();
  }
}
