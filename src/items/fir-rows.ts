import { amber } from '../world/warm-lights.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import type { Arena, Brambles, Bramble } from './brambles.js';
import { THORN_WALLS, WITHER, wallStands, type ThornWall } from '../world/thornwood.js';
import { alongLine } from './briars.js';
import { Random } from '../util/random.js';

interface Fir {
  x:number; y:number; z:number; height:number; angle:number; along:number;
  detail:number; distance:number; lift:number;
}
const smooth = THREE.MathUtils.smoothstep;

// Keep the Tripo mesh at arm's length. The two distant meshes are independent
// 3D surface samples of the same fir, with baked colours from its diffuse map.
export class FirRows {
  private readonly walls:{wall:ThornWall;trees:Fir[]}[]=[];
  private readonly rings:{gate:Bramble;trees:Fir[]}[]=[];
  private arena?:{ring:Arena;trees:Fir[]};
  private readonly batches:THREE.InstancedMesh[]=[];
  private readonly queue:Fir[]=[];
  private readonly pose=new THREE.Object3D();
  private readonly frustum=new THREE.Frustum();
  private readonly projection=new THREE.Matrix4();
  private readonly bounds=new THREE.Sphere();

  constructor(private readonly map:ForestMap, night:NightRender, parent:THREE.Group,
    brambles:Brambles, original:THREE.Mesh, mid:THREE.Mesh, far:THREE.Mesh) {
    const rng=new Random(34270);
    for(const wall of THORN_WALLS){
      const trees:Fir[]=[];
      let run=0,next=0;
      for(let k=1;k<wall.points.length;k++){
        const a=wall.points[k-1],b=wall.points[k];
        const length=Math.hypot(b.x-a.x,b.z-a.z);
        if(!length)continue;
        const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length;
        for(;next<=run+length;next+=rng.range(1.12,1.31)){
          const x=a.x+dx*(next-run),z=a.z+dz*(next-run);
          if(map.inRiver(x,z,-.55)||map.roofTop(x,z)>-Infinity)continue;
          const offset=rng.range(-.13,.13);
          trees.push(this.plant(x-dz*offset,z+dx*offset,rng.range(2.05,2.73),next,rng));
          const side=trees.length % 4 === 1 ? .51 : -.51;
          trees.push(this.plant(x+dx*.56-dz*side,z+dz*.56+dx*side,rng.range(.94,1.47),next,rng));
        }
        run+=length;
      }
      this.walls.push({wall,trees});
    }
    for(const gate of brambles.list)if(!gate.gate){
      const {x,z,r}=gate.plan;
      this.rings.push({gate,trees:this.circle(x,z,r,false)});
    }
    const color=TSL.vertexColor().rgb;
    const gold=TSL.smoothstep(.42,.67,color.g).mul(TSL.smoothstep(.28,.53,color.r.sub(color.b)));
    const distant=night.createMaterial({name:'Snow fir rows',near:true,moon:1.16,candle:.76,
      albedo:color,rim:.07,wrap:.19,emissive:color.mul(.12).add(amber().mul(gold))});
    const capacity=this.walls.reduce((n,w)=>n+w.trees.length,0)+this.rings.reduce((n,w)=>n+w.trees.length,0)+256;
    for(const model of [original,mid,far]){
      const batch=new THREE.InstancedMesh(model.geometry,model===original?original.material:distant,model===original?7:capacity);
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.count=0;
      batch.frustumCulled=false;
      batch.name='Snow fir row '+this.batches.length;
      this.batches.push(batch);
      parent.add(batch);
    }
  }

  private plant(x:number,z:number,height:number,along:number,rng:Random):Fir{
    const y=this.map.ground(x,z)+.491*height-.06*height;
    return {x,y,z,height,angle:rng.range(0,Math.PI*2),along,detail:2,distance:0,lift:0};
  }

  private circle(x:number,z:number,r:number,arena:boolean){
    const count=Math.ceil(Math.PI*2*r/(arena?1.2:1.01)),rng=new Random(724+count);
    return Array.from({length:count},(_,i)=>{
      const a=i*2*Math.PI/count;
      return this.plant(x+r*Math.sin(a),z+r*Math.cos(a),arena?rng.range(2,2.65):rng.range(1.48,1.97),i/count,rng);
    });
  }

  private show(t:Fir,lift:number,eye:THREE.Vector3,arena=false){
    if(lift<=0)return;
    this.bounds.center.set(t.x,t.y,t.z);
    this.bounds.radius=t.height*.69;
    if(!this.frustum.intersectsSphere(this.bounds))return;
    const distance=eye.distanceTo(this.bounds.center);
    if(distance<(arena ? 2.8 : .65))return;
    t.distance=distance/t.height;
    t.lift=lift;
    this.queue.push(t);
  }

  update(b:Brambles,rise:number,camera:THREE.PerspectiveCamera){
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem);
    const eye=camera.position;
    this.queue.length=0;
    for(const {wall,trees} of this.walls){
      let clock=-1,origin=0;
      if(!wallStands(wall,b.zoneOpen)){
        let opener:Bramble|undefined;
        for(const lane of wall.between){
          const gate=lane==='garden'?undefined:b.gate(lane);
          if(gate?.cleared && (!opener||gate.clearTime<opener.clearTime))opener=gate;
        }
        if(!opener)continue;
        clock=opener.clearTime;
        origin=alongLine(wall.points,opener.plan.x,opener.plan.z);
      }
      for(const t of trees){
        const delay=Math.abs(t.along-origin)/WITHER.speed;
        const lift=smooth(rise-t.along*.004,0,.45)*(1-smooth(clock-delay,0,WITHER.fall));
        this.show(t,lift,eye);
      }
    }
    for(const {gate,trees} of this.rings){
      const lift=smooth(rise,.08,.55)*(gate.cleared?1-smooth(gate.clearTime,0,1.4):1);
      for(const t of trees)this.show(t,lift,eye);
    }
    const ring=b.ring;
    if(ring){
      const prev=this.arena?.ring;
      if(!prev||prev.x!==ring.x||prev.z!==ring.z||prev.radius!==ring.radius)
        this.arena={ring,trees:this.circle(ring.x,ring.z,ring.radius,true)};
      for(const t of this.arena!.trees){
        const lift=b.arenaUp?smooth(b.arenaTime-t.along*1.1,0,.55):1-smooth(b.arenaTime-t.along*2.4,0,WITHER.fall);
        this.show(t,lift,eye,true);
      }
    }
    for(const batch of this.batches)batch.count=0;
    // Prefer the largest projected trees, with hysteresis at the LOD boundaries.
    this.queue.sort((a,b)=>a.distance-b.distance);
    for(const t of this.queue){
      t.detail=t.distance<(t.detail===0?5.35:4.85)&&this.batches[0].count<7?0:t.distance<(t.detail===2?9:10)?1:2;
      const batch=this.batches[t.detail];
      this.pose.position.set(t.x,t.y-(1-t.lift)*t.height,t.z);
      this.pose.rotation.y=t.angle;
      this.pose.scale.setScalar(t.height);
      this.pose.updateMatrix();
      batch.setMatrixAt(batch.count++,this.pose.matrix);
    }
    for(const batch of this.batches){
      batch.visible=batch.count>0;
      if(batch.visible)batch.instanceMatrix.needsUpdate=true;
    }
  }

  dispose(){for(const batch of this.batches)batch.dispose();}
}
