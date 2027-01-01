import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { heave, heaveSide, type Pumpkin, type Pumpkins } from './pumpkin.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import {PropModelKit} from '../world/prop-model-kit.js';
import {propMaterial} from '../world/prop-material.js';
import {filterCase} from '../world/freight.js';
import { HaloPool } from '../render/halo-pool.js';
import { reducedMotion } from '../util/motion.js';
import { HEARTH } from '../config.js';
import { GoalOutline } from '../render/goal-outline.js';
import { uploadFirst } from '../render/upload.js';
import { clamp, damp, hypot2 } from '../util/math.js';
import { enableStorageInstanceMatrix, poolDrawn } from '../render/instanced.js';

const CAPACITY = 80;
const SWAY = { stiffness: 220, damping: 12, lean: 0.05, shove: 0.05, waddle: 0.075, surge: 0.025, strain: 0.04, inertia: 0.025 } as const;

/** One pumpkin's rock and roll, kept from frame to frame. */
interface Sway { pitch: number; roll: number; pitchSpeed: number; rollSpeed: number; x: number; z: number; speed: number; accel: number; seen: number }

/** Every pumpkin of the night in one instanced draw: resting, pushed along by the crew, or drawn into the Hearth. */
export class PumpkinView {
  readonly mesh: THREE.InstancedMesh;
  /** The hour's pumpkins glow round their edges (see GoalOutline). */
  private readonly outline: GoalOutline;
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly tilt = new THREE.Euler();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly tip = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private readonly yaw = new THREE.Quaternion();
  private readonly sways = new Map<number, Sway>();
  private frame = 0;

  private readonly frustum=new THREE.Frustum();
  private readonly sphere=new THREE.Sphere();
  private readonly pivot=new THREE.Matrix4();
  private readonly stars:HaloPool;

  private readonly width:number;

  constructor(private readonly map: ForestMap, night: NightRender, parent: THREE.Object3D,
              private readonly anchors:THREE.Object3D[]) {
    this.stars=new HaloPool('Pickup sparks',256,parent,true);
    const k=new PropModelKit();filterCase(k);
    const geo=k.take();k.dispose();
    geo.computeBoundingBox();
    const bounds=geo.boundingBox!, center=bounds.getCenter(new THREE.Vector3());
    this.width=Math.max(bounds.max.x-bounds.min.x,bounds.max.z-bounds.min.z);
    // Align the bottom to the old push pivot, leaving the GLB vertices intact.
    this.pivot.makeTranslation(-center.x,-bounds.min.y-.74*this.width/1.64,-center.z);
    const material=propMaterial(night,'Supply case',1.36,undefined,false,true);
    this.mesh = new THREE.InstancedMesh(geo,material,CAPACITY);

    enableStorageInstanceMatrix(this.mesh);
    this.mesh.name = 'Filter supplies';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
    this.outline = new GoalOutline(this.mesh, CAPACITY);
  }

  /** `goal`: the hour asks for pumpkins (the ones lying in the woods are outlined). */
  update(pumpkins: Pumpkins, alpha: number, time: number, dt: number, goal = false, camera?:THREE.PerspectiveCamera): void {
    this.frame++;
    this.stars.begin();
    if(camera){
      camera.updateMatrixWorld();
      this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    }
    let count = 0;
    for (const pumpkin of pumpkins.list) {
      if(count>=CAPACITY)break;
      if(pumpkin.state==='gone'){
        if(pumpkin.pileSlot<0||pumpkin.pileSlot>=12)continue;
        this.position.set(pumpkin.x,this.map.ground(pumpkin.x,pumpkin.z)+.36,pumpkin.z);
        this.rotation.setFromEuler(this.tilt.set(0,pumpkin.heading,0));
        this.scale.setScalar(.34*1.64/this.width);
        this.outline.set(count,false);
        this.mesh.setMatrixAt(count++,this.matrix.compose(this.position,this.rotation,this.scale).multiply(this.pivot));
        continue;
      }
      const x = pumpkin.px + (pumpkin.x - pumpkin.px) * alpha, z = pumpkin.pz + (pumpkin.z - pumpkin.pz) * alpha;
      const r = pumpkin.radius;
      if(camera && pumpkin.state!=='delivering'){
        this.sphere.center.set(x,this.map.ground(x,z)+r,z);
        this.sphere.radius=2*r+.45;
        if(!this.frustum.intersectsSphere(this.sphere)) continue;
      }
      let size = r;
      if (pumpkin.state === 'delivering') {
        // The bow stays upright through the arc and settles into the pile.
        const t=clamp((pumpkin.stateTime-(1-alpha)/60)/HEARTH.mouth.toss,0,1);
        const land=THREE.MathUtils.smoothstep(t,.55,1);
        size=r*(1-land)+.34*land;
        const y=this.map.ground(x,z)+pumpkin.plift+(pumpkin.lift-pumpkin.plift)*alpha;
        this.position.set(x,y+r*.74+(.36-HEARTH.mouth.height)*land,z);
        this.tilt.set(0,pumpkin.heading+(reducedMotion?0:Math.PI*2*t*t*(3-2*t)),.14*Math.sin(Math.PI*t),'YXZ');
        this.rotation.setFromEuler(this.tilt);
        this.shimmer(t,size,2.2);
      } else {
        this.place(pumpkin,x,z,time,dt);
        if(pumpkin.state==='carried' && pumpkin.stateTime<.78){
          const t=pumpkin.stateTime/.78;
          if(!reducedMotion) this.position.y+=Math.sin(Math.PI*Math.min(1,t*1.8))*.29*r;
          this.shimmer(t,r,1.52);
        }
      }
      this.scale.setScalar(size*1.64/this.width);
      this.outline.set(count, goal && pumpkin.state === 'rest' && !pumpkin.locked);
      this.mesh.setMatrixAt(count++, this.matrix.compose(this.position, this.rotation, this.scale).multiply(this.pivot));
    }
    // The tree pile, Gunnar's parcel and the finale share the same GPU buffers.
    for(const anchor of this.anchors){
      if(!anchor.visible || count>=CAPACITY) continue;
      anchor.getWorldPosition(this.position);
      this.sphere.center.copy(this.position);this.sphere.radius=.65;
      if(camera && !this.frustum.intersectsSphere(this.sphere)) continue;
      anchor.getWorldQuaternion(this.rotation);
      this.scale.setScalar((anchor.name==='offering' ? .398:.56)/this.width);
      this.outline.set(count,false);
      this.mesh.setMatrixAt(count++,this.matrix.compose(this.position,this.rotation,this.scale).multiply(this.pivot));
    }
    this.stars.end();
    // Forget the pumpkins no longer drawn (eaten, or an earlier hour's crop).
    for (const [id, sway] of this.sways) if (sway.seen !== this.frame) this.sways.delete(id);
    this.mesh.count = count; this.mesh.visible = poolDrawn(count);
    this.outline.commit(count);
    uploadFirst(this.mesh.instanceMatrix, count);
  }

  /** A pumpkin on the ground, resting or pushed: its rock and roll (`SWAY`), flush on the slope under it. */
  private place(pumpkin: Pumpkin, x: number, z: number, time: number, dt: number): void {
    let sway = this.sways.get(pumpkin.id);
    if (!sway) { sway = { pitch: 0, roll: 0, pitchSpeed: 0, rollSpeed: 0, x, z, speed: 0, accel: 0, seen: 0 }; this.sways.set(pumpkin.id, sway); }
    sway.seen = this.frame;
    // How fast it goes and how fast that changes, smoothed (frames come unevenly).
    if (dt > 0) {
      const speed = damp(sway.speed, hypot2(x - sway.x, z - sway.z) / dt, 12, dt);
      sway.accel = damp(sway.accel, (speed - sway.speed) / dt, 10, dt); sway.speed = speed;
    }
    sway.x = x; sway.z = z;
    let pitch = 0, roll = 0, surge = 0;
    if (pumpkin.state === 'carried') {
      // Each shove tips it forward and on, onto one side and then the other; starting off, it lags back.
      const going = clamp(sway.speed / 1.2, 0, 1), push = Math.max(0, heave(pumpkin.id, time));
      pitch = SWAY.lean * going + SWAY.shove * push - clamp(sway.accel, -3, 3) * SWAY.inertia;
      roll = SWAY.waddle * (0.4 + going * 0.6) * heaveSide(pumpkin.id, time);
      surge = SWAY.surge * push * going;
    } else if (pumpkin.carriers > 0) {
      // Too few hands yet: it rocks toward them and back as they strain.
      pitch = SWAY.strain * Math.min(1, pumpkin.carriers / pumpkin.required) * heave(pumpkin.id, time);
    }
    // A spring toward that, in small steps (stable at any frame rate): it lags, overshoots a little and settles.
    for (let left = Math.min(dt, 0.1); left > 1e-6;) {
      const h = Math.min(1 / 120, left); left -= h;
      sway.pitchSpeed += ((pitch - sway.pitch) * SWAY.stiffness - sway.pitchSpeed * SWAY.damping) * h; sway.pitch += sway.pitchSpeed * h;
      sway.rollSpeed += ((roll - sway.roll) * SWAY.stiffness - sway.rollSpeed * SWAY.damping) * h; sway.roll += sway.rollSpeed * h;
    }
    // Flush on sloping ground: tipped with the ground under it, along its way (fx, fz) and across.
    const map = this.map, r = pumpkin.radius, reach = r * 0.8, fx = Math.sin(pumpkin.course), fz = Math.cos(pumpkin.course);
    const ahead = map.ground(x + fx * reach, z + fz * reach) - map.ground(x - fx * reach, z - fz * reach);
    const across = map.ground(x - fz * reach, z + fx * reach) - map.ground(x + fz * reach, z - fx * reach);
    const p = sway.pitch - Math.atan2(ahead, reach * 2), q = sway.roll - Math.atan2(across, reach * 2);
    // Tipped forward about the axis across its way, over to its side about its way, after turning to its heading.
    this.tip.setFromAxisAngle(this.axis.set(fz, 0, -fx), p);
    this.turn.setFromAxisAngle(this.axis.set(fx, 0, fz), q);
    this.yaw.setFromAxisAngle(this.up, pumpkin.heading);
    this.rotation.copy(this.tip).multiply(this.turn).multiply(this.yaw);
    // It rocks on the edge it stands on, so its middle goes over with it.
    const h = r * 0.74, sp = Math.sin(p), sq = Math.sin(q);
    this.position.set(x + (fx * sp - fz * sq) * h + fx * surge, map.ground(x, z) + h * Math.cos(p) * Math.cos(q), z + (fz * sp + fx * sq) * h + fz * surge);
  }

  private shimmer(t:number,r:number,spread:number):void {
    const k=Math.sin(Math.PI*t),p=this.position;
    if(k<=0 || reducedMotion) return;
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6+t*1.45, radius=r*(1.05+spread*.48*t);
      const y=p.y+r*(-.32+2*t+.34*Math.sin(3*a));
      this.stars.add(p.x+Math.sin(a)*radius,y,p.z+Math.cos(a)*radius,
        (.08+r*.17)*k*(i%2 ? .68:1),i%3?1.62:.67,.95,i%3 ? .18:1.32);
    }
  }

  dispose(): void { this.stars.dispose(); this.outline.dispose(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); }
}
