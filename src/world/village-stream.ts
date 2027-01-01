import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { NightRender } from '../render/night-material.js';
import { bakedSurface, disposeLoadedScene, loadProjectModel, releaseProjectModel } from '../render/imported-model.js';
import { lowMemory } from '../render/memory-budget.js';
import type { VillageSite } from './village-sites.js';
import { houseMaterial } from './warm-lights.js';

interface Lot {
  mesh:THREE.Mesh;
  site:VillageSite;
  distance:number;
  retry:number;
  unload?:()=>void;
}

// Decode one full-resolution building at a time. The wider eviction radius keeps
// a camera turning at the edge of a lane from repeatedly fetching its neighbour.
export class VillageStream {
  private lots:Lot[]=[];
  private busy=false;
  private closed=false;
  constructor(private night:NightRender){}
  register(mesh:THREE.Mesh,site:VillageSite){
    mesh.visible=false;
    this.lots.push({mesh,site,distance:Infinity,retry:0});
  }
  update(eye:THREE.Vector3){
    const range=lowMemory()?29:45;
    let next:Lot|undefined;
    for(const lot of this.lots){
      const p=lot.mesh.parent!.position;
      lot.distance=Math.hypot(p.x-eye.x,p.z-eye.z);
      if(lot.unload){
        if(lot.distance>range+13){lot.unload();lot.unload=undefined;}
      }else if(lot.distance<range && lot.retry<=performance.now() && (!next||lot.distance<next.distance))next=lot;
    }
    if(next&&!this.busy)void this.open(next);
  }
  private async open(lot:Lot){
    this.busy=true;
    const {site,mesh}=lot;
    let scene:THREE.Group|undefined;
    try{
      scene=await loadProjectModel(site.path,site.kind);
      releaseProjectModel(site.path);
      if(this.closed){disposeLoadedScene(scene);return;}
      const node=scene.getObjectByProperty('isMesh',true) as THREE.Mesh;
      if(!node?.geometry.getAttribute('_pane'))throw Error('Missing pane weights');
      const surface=bakedSurface(node.material as THREE.Material,site.kind);
      const glass=TSL.attribute('_pane','vec4').x;
      const material=houseMaterial(this.night,'Village '+site.kind,surface,glass);
      const original=mesh.geometry, fallback=mesh.material;
      mesh.geometry=node.geometry;
      mesh.geometry.computeBoundingBox();
      mesh.position.y=-mesh.geometry.boundingBox!.min.y;
      mesh.material=material;
      mesh.updateMatrix();mesh.updateMatrixWorld(true);mesh.visible=true;
      lot.unload=()=>{
        mesh.visible=false;
        mesh.dispatchEvent({type:'dispose'});
        mesh.geometry=original;mesh.material=fallback;
        this.night.releaseMaterial(material);
        disposeLoadedScene(scene!);
      };
    }catch(e){
      if(scene)disposeLoadedScene(scene);
      lot.retry=performance.now()+15000;
      console.error('Village house',site.kind,e);
    }finally{this.busy=false;}
  }
  dispose(){
    this.closed=true;
    for(const lot of this.lots)lot.unload?.();
    this.lots.length=0;
  }
}
