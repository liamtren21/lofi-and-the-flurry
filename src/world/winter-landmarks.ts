import { ChristmasCast } from './christmas-cast.js';
import { amber } from './warm-lights.js';
import { FirRows } from '../items/fir-rows.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { NightRender } from '../render/night-material.js';
import { bakedSurface, loadProjectModel, releaseProjectModel, sceneTextures } from '../render/imported-model.js';
import type { ForestMap } from './forest-map.js';
import type { JackFace } from '../items/jack-face.js';
import type { Brambles } from '../items/brambles.js';

export function loadLandmarks(){
  return Promise.all([
    loadProjectModel('@project/assets/models/thaw/bridge.glb','Brook bridge'),
    loadProjectModel('@project/assets/models/thaw/lamp.glb','Village lamp'),
    loadProjectModel('@project/assets/models/thaw/torch.glb','Wooden lantern')
  ]);
}
export function releaseLandmarks(){
  releaseProjectModel('@project/assets/models/thaw/bridge.glb');
  for(const id of ['lamp','torch']) releaseProjectModel('@project/assets/models/thaw/'+id+'.glb');
}

import {Waterworks} from './waterworks.js';
export class WinterLandmarks {
  readonly works:Waterworks;
  private readonly light=TSL.uniform(0);
  readonly focus=TSL.uniform(0);
  private readonly rows:FirRows;
  readonly cast:ChristmasCast;
  private readonly trees:{mesh:THREE.Mesh,x:number,y:number,z:number,side:number,id:number}[]=[];
  private readonly group=new THREE.Group();
  private readonly textures:THREE.Texture[];
  private readonly geometry:THREE.BufferGeometry[];
  constructor(map:ForestMap,night:NightRender,parent:THREE.Object3D,face:JackFace,brambles:Brambles,models:THREE.Group[]){
    const meshes=models.map(o=>o.getObjectByProperty('isMesh',true) as THREE.Mesh);
    this.textures=models.flatMap(sceneTextures);
    const [bridge,tall,short]=meshes;
    // Lighting masks and fixtures expect a unit-height, centred prototype.
    // Never edit the shared ground-origin GLBs used in the square.
    for(const lamp of [tall,short]){
      lamp.geometry=lamp.geometry.clone();
      lamp.geometry.computeBoundingBox();
      const {min,max}=lamp.geometry.boundingBox!,s=.98/(max.y-min.y);
      lamp.geometry.translate(0,-(max.y+min.y)/2,0).scale(s,s,s);
    }
    this.geometry=meshes.map(m=>m.geometry);
    this.works=new Waterworks(map,night,this.group);
    const b=map.stream.bridge;
    { const mesh=bridge;
      const {albedo,normal,orm}=bakedSurface(mesh.material as THREE.Material,'Winter landscape');
      const lamp=TSL.smoothstep(.45,.73,albedo.g).mul(TSL.smoothstep(.3,.58,albedo.r.sub(albedo.b)));
      mesh.material=night.createMaterial({name:'Snow bridge',roughness:orm.g.clamp(.25,.95),normal,near:true,moon:1.16,candle:.76,
        albedo:albedo.mul(orm.r.mul(.22).add(.78)),rim:.07,wrap:.19,emissive:albedo.mul(.12).add(amber().mul(lamp))});
    }
    bridge.name='Filter Crossing footbridge';
    bridge.scale.setScalar(b.length/.98);
    bridge.rotation.set(-Math.atan(b.grade),b.yaw,0,'YXZ');
    bridge.scale.x=b.width/.32;
    bridge.position.set(b.x,b.deck-.145*bridge.scale.z,b.z);
    this.group.add(bridge);
    const shard=new THREE.CylinderGeometry(.103,.31,.99,7,3);
    const pos=shard.attributes.position;
    const shades=[];
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      pos.setXYZ(i,x+.092*y,y+Math.max(y,0)*(x-z)*1.3,z);
      const v=y+.5;
      shades.push(.096+.53*v,.42+.46*v,.59+.4*v);
    }
    shard.computeVertexNormals();
    shard.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
    this.geometry.push(shard);
    const ice=new THREE.Mesh(shard,night.createMaterial({name:'Channel ice',near:true,roughness:TSL.float(.23),albedo:TSL.vertexColor().rgb,emissive:TSL.vec3(.018,.068,.095)}));
    for(const gate of brambles.list){
      if(!gate.gate)continue;
      const {x,z,face}=gate.plan;
      for(const side of [-1,0,1]){
        const d=side ? .9:.63, a=face!;
        const px=x+Math.sin(a)*d+Math.cos(a)*side*.94,pz=z+Math.cos(a)*d-Math.sin(a)*side*.94;
        const mesh=ice.clone(), scale=side===0?3.26:side<0?2.13:2.4;
        mesh.name=gate.plan.name+' ice lock';
        mesh.rotation.y=a-Math.PI/2+side*.81;
        mesh.scale.setScalar(scale);
        this.trees.push({mesh,x:px,y:map.ground(px,pz)+.491*scale-.13,z:pz,side,id:gate.id});
        this.group.add(mesh);
      }
    }
    this.cast=new ChristmasCast(map,night,this.group,brambles,tall,short);
    this.rows=new FirRows(map,night,this.group,brambles,ice,ice.clone(),ice.clone());
    parent.add(this.group);
    releaseLandmarks();
  }
  update(brambles:Brambles,rise:number,lights:number,camera:THREE.PerspectiveCamera){
    this.rows.update(brambles,rise,camera);
    this.light.value=lights;
    for(const t of this.trees){
      const gate=brambles.byId(t.id)!;
      const fall=gate.cleared?THREE.MathUtils.smoothstep(gate.clearTime,Math.abs(t.side)*.3,1.08+Math.abs(t.side)*.28):0;
      const sink=1-THREE.MathUtils.smoothstep(rise,.1,.6);
      t.mesh.visible=fall<1 && sink<1;
      const a=gate.plan.face!,slide=t.side*.76*fall;
      t.mesh.position.set(t.x+slide*Math.cos(a),t.y-3.45*(fall+sink),t.z-slide*Math.sin(a));
    }
  }
  dispose(){
    this.works.dispose();this.cast.dispose();
    this.rows.dispose();
    this.group.removeFromParent();
    for(const geo of this.geometry)geo.dispose();
    for(const tex of this.textures)tex.dispose();
  }
}