import { gunnarMark, type WinterAction } from '../cinematic/winter-marks.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { HaloPool } from '../render/halo-pool.js';
import { bakedSurface } from '../render/imported-model.js';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from './forest-map.js';
import type { Brambles } from '../items/brambles.js';
import { amber } from './warm-lights.js';
import {PropModelKit} from './prop-model-kit.js';
import {propMaterial} from './prop-material.js';

export class ChristmasCast {
  readonly focus=TSL.uniform(0);
  readonly pools:THREE.Vector3[]=[];
  private readonly lamps:{mesh:THREE.Mesh;center:THREE.Vector3;radius:number;home?:number}[]=[];
  private readonly badges:{mesh:THREE.Mesh;id:number;y:number}[]=[];
  private readonly halo:HaloPool;
  private readonly h:THREE.Vector3;
  readonly post:THREE.Mesh;
  private readonly hanging:THREE.Mesh;

  readonly mountLamp=(base:THREE.Matrix4,x:number,y:number,z:number)=>{
    const mesh=this.hanging.clone();
    mesh.name='Kottar hanging lantern';
    mesh.scale.setScalar(.55);
    mesh.position.set(x,y,z).applyMatrix4(base);
    mesh.quaternion.setFromRotationMatrix(base);
    mesh.rotateY(-Math.PI/2);
    const center=mesh.position.clone();
    center.y+=.034*.55;
    this.lamps.push({mesh,center,radius:.55});
    this.pools.push(center);
    this.parent.add(mesh);
  };

  constructor(private readonly map:ForestMap,night:NightRender,private readonly parent:THREE.Group,
    brambles:Brambles,tall:THREE.Mesh,short:THREE.Mesh){
    this.halo=new HaloPool('Christmas lanterns and star',256,parent);
    const {x,z}=map.hearth;
    this.h=new THREE.Vector3(x,map.ground(x,z),z);
    const kit=new PropModelKit();
    kit.ring(.36,.055,[0,0,0],'#ffc351',[0,0,0]);
    for(let i=0;i<6;i++){
      const a=Math.PI*i/3;
      kit.beam([0,0,0],[.36*Math.cos(a),.36*Math.sin(a),0],.028,'#d98124');
    }
    kit.stud([.115,.115,.085],[0,0,0],'#34bfd7');
    this.valve=kit.take();kit.dispose();
    const brass=propMaterial(night,'Channel valve',1.7);
    for(const gate of brambles.list)if(gate.gate){
      const {x,z,face}=gate.plan,a=face!;
      const mesh=new THREE.Mesh(this.valve,brass),y=map.ground(x,z)+1.62;
      mesh.name=gate.plan.name+' valve';
      mesh.position.set(x+Math.sin(a)*2.16,y,z+Math.cos(a)*2.16);
      mesh.rotation.y=a;
      mesh.scale.setScalar(1.08);
      this.badges.push({mesh,id:gate.id,y});
      parent.add(mesh);
    }
    const pulse=TSL.sin(night.time.mul(2.1)).mul(.04).add(.96);
    this.post=tall;this.hanging=short;
    for(const model of [tall,short]){
      const post=model===tall;
      const {normal,albedo,orm}=bakedSurface(model.material as THREE.Material,'Christmas lamp');
      const y=TSL.positionLocal.y;
      const pane=TSL.smoothstep(post ? .135:-.095,post ? .175:-.068,y)
        .mul(TSL.smoothstep(post ? .303:.203,post ? .337:.23,y).oneMinus())
        .mul(TSL.smoothstep(.145,.41,albedo.g)).mul(TSL.smoothstep(.18,.43,albedo.r.sub(albedo.b)));
      model.userData.lampHeat=1;
      const heat=TSL.reference('userData.lampHeat','float',null);
      const surface=albedo.mul(pane.mul(heat.min(1).oneMinus()).mul(-.91).add(1));
      model.material=night.createMaterial({name:post?'Red lamppost':'Hanging lantern',near:true,
        normal,roughness:TSL.mix(orm.g.clamp(.22,.89),TSL.float(.13),pane),albedo:surface,wrap:.22,moon:1.07,candle:.54,rim:.09,emissive:surface.mul(.115).add(amber().mul(pane).mul(pulse).mul(heat))});
    }
    const put=(source:THREE.Mesh,x:number,z:number,size:number,yaw:number,home?:number)=>{
      const mesh=source.clone(),y=map.ground(x,z)-.032;
      mesh.name=source===tall?'Village lamp':'Bridge lantern';
      mesh.scale.setScalar(size);
      mesh.rotation.y=yaw-Math.PI/2;
      mesh.position.set(x,y+.49*size,z);
      const center=mesh.position.clone();
      center.y+=(source===tall ? .235:.034)*size;
      this.lamps.push({mesh,center,home,radius:source===tall?1.18:.72});
      if(home===undefined)this.pools.push(center);
      parent.add(mesh);
    };
    const chapel=map.props.chapel;
    for(const side of [-1,1])for(const j of [0,3]){
      const offset=new THREE.Vector3(side*(1.94+j*.32),0,4.5+j*.9)
        .applyAxisAngle(new THREE.Vector3(0,1,0),chapel.yaw);
      put(tall,chapel.x+offset.x,chapel.z+offset.z,2.12,chapel.yaw-side*Math.PI/4,map.props.houses.length);
    }
    for(const p of map.props.lamps)put(tall,p.x,p.z,3.18,Math.atan2(x-p.x,z-p.z),p.home);
    for(const side of [-1,1])put(tall,x+side*4.65,z+4.98,2.86,-side*.49);
    const b=map.stream.bridge;
    for(const side of [-1,1])for(const end of [-1,1]){
      const a=b.yaw,d=end*(b.length*.5+.43),u=side*1.52;
      put(short,b.x+Math.sin(a)*d+Math.cos(a)*u,b.z+Math.cos(a)*d-Math.sin(a)*u,.96,end<0?0:Math.PI);
    }
  }
  gesture=0;
  update(time:number,eye:THREE.Vector3,gift:number,rise:number,lights:number,brambles:Brambles,growth:number,visitor:{x:number,z:number,receive:number}|null,action:WinterAction,levels:readonly number[]=[]){
    this.halo.begin();
    const glow=(p:THREE.Vector3,r:number,power:number)=>{
      this.halo.add(p.x,p.y,p.z,r,power,power*.419,power*.102);
    };
    const flicker=.96+.04*Math.sin(time*2.1);
    for(const {mesh,center,radius,home} of this.lamps){
      const heat=mesh.userData.lampHeat=home===undefined?1:levels[home]??0;
      const d=eye.distanceTo(center);
      mesh.visible=d<(radius<.6?23:49);
      if(mesh.visible)glow(center,radius,heat*.50*flicker*(1-THREE.MathUtils.smoothstep(d,30,48)));
    }
    
    for(const {mesh,id,y} of this.badges){
      const gate=brambles.byId(id)!;
      const fall=gate.cleared?THREE.MathUtils.smoothstep(gate.clearTime,0,1.08):0;
      mesh.position.y=y-3.45*(fall+1-THREE.MathUtils.smoothstep(growth,.1,.6));
      mesh.visible=growth>.1&&fall<1;
      if(mesh.visible)glow(mesh.position,.95,.23+.23*gate.progress);
    }
    this.halo.end();
  }
  private readonly valve:THREE.BufferGeometry;
  dispose(){this.valve.dispose();this.halo.dispose();}
}