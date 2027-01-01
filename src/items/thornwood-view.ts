import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from '../world/forest-map.js';
import type { Bramble, Brambles } from './brambles.js';
import { CaneBuilder, EMBER, perMesh, caneMaterial, tagGround } from './briars.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

// FirRows owns the trees. This view keeps the interactive gold gate badges.
interface KnotMesh { gate: Bramble; meshes: THREE.Mesh[] }
type Shading = Record<string,number>;
export class ThornwoodView {
  private readonly knots: KnotMesh[]=[];
  private readonly rise=TSL.uniform(1);
  constructor(map:ForestMap, private readonly night:NightRender, parent:THREE.Object3D, brambles:Brambles){
    const knots = this.knotMaterials();
    for (const gate of brambles.list) {
      if (!gate.gate) continue;
      const shading = { heat: 0, fall: 0, burnt: 0, centerX:gate.plan.x, centerZ:gate.plan.z, axisX:Math.cos(gate.plan.face!), axisZ:-Math.sin(gate.plan.face!), badge:0 };
      const meshes:THREE.Mesh[]=[];
      const star=this.mesh(parent,gate.plan.name+' star',gateStar(map,gate),knots.canes,{...shading,axisX:0,axisZ:0,badge:1});
      meshes.push(star);
      this.knots.push({ gate, meshes });
    }
  }

  private knotMaterials(): { canes: MeshBasicNodeMaterial } {
    const heat = perMesh('heat'), fall = perMesh('fall'), burnt = perMesh('burnt');
    const base = TSL.attribute<'float'>('base', 'float');
    const axis = TSL.vec2(perMesh('axisX'),perMesh('axisZ'));
    const offset = TSL.positionLocal.xz.sub(TSL.vec2(perMesh('centerX'),perMesh('centerZ'))).dot(axis);
    const delay = offset.abs().min(2).mul(.19);
    const open = TSL.smoothstep(delay,delay.add(.61),fall);
    const grown = TSL.smoothstep(.1,.6,this.rise);
    const slide = axis.mul(offset.mul(2).clamp(-1,1)).mul(open.mul(.78));
    const y = TSL.positionLocal.y.sub(base).mul(grown).sub(open.mul(3.9)).sub(grown.oneMinus().mul(.3));
    const position = TSL.vec3(TSL.positionLocal.x.add(slide.x),base.add(y),TSL.positionLocal.z.add(slide.y));
    const glow = EMBER.mul(perMesh('badge').mul(.29).add(heat.mul(TSL.float(1.35).sub(TSL.positionLocal.y.sub(base).mul(0.52)).clamp(0.15, 1.35))));
    return {
      canes: caneMaterial(this.night, position, glow, burnt, null, 'Thornwood knot canes'),
    };
  }

  private mesh(parent: THREE.Object3D, name: string, geometry: THREE.BufferGeometry, material: MeshBasicNodeMaterial, shading: Shading = {}): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    Object.assign(mesh.userData, shading);
    parent.add(mesh);
    releaseOnceDrawn(mesh);
    return mesh;
  }

  update(rise:number,time:number){
    this.rise.value=rise;
    const risen=rise>.005;
    for (const knot of this.knots) {
      const gate = knot.gate, gone = gate.cleared ? Math.max(0, 1 - gate.clearTime / 1.4) : 1;
      const smoulder = gate.sealed ? 0.03 + 0.015 * Math.sin(time * 1.9 + gate.id) : 0.075 + 0.04 * Math.sin(time * 2.5 + gate.id);
      const heat = gate.cleared ? Math.max(0, 0.95 - gate.clearTime * 0.5) : Math.max(smoulder, gate.progress * 0.78 * (0.85 + 0.15 * Math.sin(time * 13)));
      const visible = risen && (!gate.cleared || gate.clearTime < 1.4);
      for (const mesh of knot.meshes) {
        mesh.visible = visible;
        const shading = mesh.userData as Shading;
        shading.fall = 1 - gone; shading.heat = heat; shading.burnt = gate.cleared ? 1 : Math.min(1, gate.progress * 1.2);
      }
    }
  }

  dispose(){
    for(const {meshes} of this.knots)for(const mesh of meshes){
      mesh.removeFromParent();
      mesh.dispatchEvent({type:'dispose'});
      mesh.geometry.dispose();
    }
  }
}

// Folded gold star with a red enamel rim, facing the approach to each lane.
function gateStar(map:ForestMap,gate:Bramble):THREE.BufferGeometry {
  const kit=new CaneBuilder(), {x,z,face}=gate.plan;
  const nx=Math.sin(face!),nz=Math.cos(face!),y=map.ground(x,z)+1.62;
  function vertex(angle:number,r:number,d:number):number[]{
    const u=Math.sin(angle)*r;
    return [x+nx*d+nz*u,y+Math.cos(angle)*r,z+nz*d-nx*u];
  }
  const n=[nx,0,nz,nx,0,nz,nx,0,nz];
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5,b=(i+1)*Math.PI/5;
    const point=(angle:number,k:number,r:number,d:number)=>vertex(angle,k%2?r*.53:r,d);
    const l=point(a,i,.49,2.12),r=point(b,i+1,.49,2.12);
    const outerL=point(a,i,.6,2.08),outerR=point(b,i+1,.6,2.08);
    kit.add([...vertex(0,0,2.27),...l,...r],n,[0,2,1,0,1,2],i%2?'#ffde79':'#ee941c');
    kit.add([...l,...outerL,...outerR,...r],[...n,nx,0,nz],[0,2,1,0,3,2,0,1,2,0,2,3],'#af1228');
  }
  const [star]=kit.take();
  tagGround(star,map,null);
  return star;
}
