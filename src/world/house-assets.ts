import { HOMES } from './props.js';
import { GUNNAR_HOUSE } from './props.js';
import { sites } from './village-sites.js';
import { VillageStream } from './village-stream.js';
import { houseMaterial } from './warm-lights.js';
import { HaloPool } from '../render/halo-pool.js';
import { winterSize,winterScale } from './winter-size.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from './forest-map.js';
import type { Chimney } from './village-model.js';
import { houseKind, type HouseKind } from './house-plan.js';
import { bakedSurface, loadProjectModel, releaseProjectModel, sceneTextures, screenFraction } from '../render/imported-model.js';

type BuildingKind = HouseKind | 'chapel' | 'school' | 'lodge' | 'workshop';
export type HouseSources = Record<BuildingKind, THREE.Group>;
interface Prototype { meshes: THREE.Mesh[]; chimney: THREE.Vector3 | null; height: number }
interface House { root: THREE.Group; meshes: THREE.Mesh[]; home: number }

export async function loadHouseAssets(): Promise<HouseSources> {
  const [cottage,thatch,timber,chapel,school,lodge,workshop]=await Promise.all([
    loadProjectModel('@project/assets/models/thaw/cottage.glb','cottage'),
    loadProjectModel('@project/assets/models/thaw/round.glb','round'),
    loadProjectModel('@project/assets/models/thaw/tower.glb','tower'),
    loadProjectModel('@project/assets/models/thaw/chalet.glb','chalet'),
    loadProjectModel('@project/assets/models/thaw/school.glb','school'),
    loadProjectModel('@project/assets/models/thaw/lodge.glb','lodge'),
    loadProjectModel('@project/assets/models/thaw/workshop.glb','workshop'),
  ]);
  return {cottage,thatch,timber,chapel,school,lodge,workshop};
}

/** Drop the loaded house scenes from the engine cache once `HouseView` owns their geometries and textures. */
export function releaseHouseAssets(): void {
  for(const id of ['cottage','round','tower','chalet','school','lodge','workshop'])releaseProjectModel('@project/assets/models/thaw/'+id+'.glb');
}

/** Shared Tripo house meshes, per-home candlelight, and one full-resolution mesh per building. */
export class HouseView {
  readonly root = new THREE.Group();
  private readonly stream: VillageStream;
  private readonly halos: HaloPool;
  private readonly eye = new THREE.Vector3();
  private readonly windowsill: {point:THREE.Vector3, radius:number, mesh:THREE.Mesh}[] = [];

  readonly chimneys: Chimney[] = [];
  private readonly houses: House[] = [];
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor(sources: HouseSources, map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    this.stream=new VillageStream(night);
    // Window centers in facade coordinates, just outside the glass.
    const panes: Record<BuildingKind, number[][]> = {workshop:[[-.19,.59,.26,.13],[.23,.26,.33,.1]],school:[],lodge:[],
      cottage:[[.146,.325,.345,.255],[0,.597,.347,.19],[-.35,.313,0,.22],[.35,.313,0,.22]],
      timber:[[-.105,.497,.246,.16],[.105,.497,.246,.16],[.074,.167,.206,.175]],
      thatch:[[.097,.256,.275,.26],[-.225,.25,.255,.135]],
      chapel:[[0,.474,.323,.155], ...[-1,1].flatMap(sign=>[-.2,0,.18].map(z=>[sign*.292,.205,z,.113]))],
    };
    this.root.name = 'Storybook houses';
    const prototypes = {} as Record<BuildingKind, Prototype>;
    const seenTextures = new Set<THREE.Texture>();
    for (const kind of ['cottage', 'thatch', 'timber', 'chapel','school','lodge','workshop'] as const) {
      const source = sources[kind]; source.updateMatrixWorld(true);
      for (const tex of sceneTextures(source)) if (!seenTextures.has(tex)) { seenTextures.add(tex); this.textures.push(tex); }
      const node = source.getObjectByProperty('isMesh', true) as THREE.Mesh;
      if (!node?.geometry.index) throw Error('Missing village mesh '+kind);
      this.geometries.push(node.geometry);
      const surface = bakedSurface(node.material as THREE.Material,kind);
      const { albedo } = surface;
      const h=TSL.positionLocal.y;
      const glass=TSL.smoothstep(.28,.62,albedo.g).mul(TSL.smoothstep(.19,.53,albedo.r.sub(albedo.b))).mul(TSL.smoothstep(.11,.2,h));
      const material=houseMaterial(night,'Valley '+kind,surface,glass);
      this.materials.push(material);
      const mesh = node.clone();
      mesh.material = material;
      mesh.geometry.computeBoundingBox();
      const bounds = mesh.geometry.boundingBox!;
      const top = {workshop:[.24,.92,-.04],school:null,lodge:null,timber:[.137,.979,-.101], cottage:[.204,.979,-.103], thatch:[.229,.979,.006], chapel:null}[kind];
      prototypes[kind] = {meshes:[mesh], chimney:top ? new THREE.Vector3(...top) : null, height:bounds.max.y-bounds.min.y};
    }
    const place = (kind:BuildingKind,name:string,home:number,x:number,z:number,yaw:number,size:number,seed:number) => {
      if(seed===3)kind='school';
      else if(seed===2)kind='lodge';
      else if(seed===6)kind='workshop';
      else if(seed===4)kind='chapel';
      const proto=prototypes[kind], root=new THREE.Group();
      const site=kind==='workshop'?undefined:sites[seed];
      if(kind==='workshop')size=5.45;
      if(site) size=site.scale;
      root.name=name;
      root.position.set(x,map.ground(x,z)-.06,z);
      root.rotation.y=yaw;
      root.scale.setScalar(size);
      const mesh=proto.meshes[0].clone();
      mesh.name=name+' · '+(site?.kind??kind);

      mesh.userData.houseLight=.12;
      mesh.userData.houseSeed=seed;
      mesh.rotation.y=0;
      mesh.position.y=-mesh.geometry.boundingBox!.min.y;
      mesh.updateMatrix(); mesh.matrixAutoUpdate=false;
      root.add(mesh);this.root.add(root);root.updateMatrixWorld(true);root.matrixAutoUpdate=false;
      for(const [u,v,w,r] of site?.panes??panes[kind]){
        const point=new THREE.Vector3(u,v,w).applyMatrix4(root.matrixWorld);
        this.windowsill.push({point,radius:r*size,mesh});
      }
      const chimney=site?(site.chimney?new THREE.Vector3(...site.chimney):null):proto.chimney;
      if(chimney){
        const {x,y,z}=chimney.clone().applyMatrix4(root.matrixWorld);
        this.chimneys.push({x,y,z,home});
      }
      const house={root,meshes:[mesh],home};
      this.houses.push(house);
      return house;
    };
    map.props.cottages.forEach((p,i)=>{
      const name='Cottage '+i;
      place('cottage',name,HOMES.length+i,p.x,p.z,p.yaw,winterSize.cottage,i+31);
    });
    map.props.houses.forEach((p,i)=>place(houseKind(p),'Home '+i,i,p.x,p.z,p.yaw,winterScale(p),p.seed));
    place('cottage','Gunnar',HOMES.length+map.props.cottages.length,GUNNAR_HOUSE.x,GUNNAR_HOUSE.z,0,sites[0]!.scale,0);
    const p=map.props.chapel;
    place('chapel','Chapel',map.props.houses.length,p.x,p.z,p.yaw,winterSize.chapel,41);

    this.halos = new HaloPool('Warm window light',this.windowsill.length,parent);
    parent.add(this.root);
    releaseHouseAssets();
  }

  updateHomes(levels: readonly number[]): void {
    for(const house of this.houses){
      const warmth=.12+.88*levels[house.home];
      for(const mesh of house.meshes)mesh.userData.houseLight=warmth;
    }
  }

  // Retain the source mesh at every distance. Three handles frustum culling.
  updateDetail(camera:THREE.Camera,_warming:boolean,_dt:number):void {
    camera.getWorldPosition(this.eye);
    this.stream.update(this.eye);
    this.halos.begin();
    for(const {point,radius,mesh} of this.windowsill){
      if(!mesh.visible)continue;
      const power=.34*mesh.userData.houseLight*(1-THREE.MathUtils.smoothstep(this.eye.distanceTo(point),14,38));
      if(power>0) this.halos.add(point.x,point.y,point.z,radius,power,power*.41,power*.095);
    }
    this.halos.end();
  }

  dispose(): void {
    this.stream.dispose();
    this.halos.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.length = 0;
    for (const house of this.houses) for (const mesh of house.meshes) mesh.dispatchEvent({ type: 'dispose' });
    this.root.removeFromParent(); this.root.clear(); this.houses.length = 0;
    for (const texture of this.textures) texture.dispose();
    this.textures.length = 0;
    for (const material of this.materials) material.dispose();
    this.materials.length = 0;
  }
}
