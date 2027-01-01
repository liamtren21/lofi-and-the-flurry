import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from '../world/forest-map.js';
import { reducedMotion } from '../util/motion.js';
import { Random } from '../util/random.js';
import { disposeMesh, instancedFrom } from '../render/instanced.js';

// Snow falls across the clearing as well as beneath the trees. Reuse the original particle pool.
const SNOW = { count: 600, reach: 10, flutter: 0.17, rest: .18, fade: .52, size: 0.083 } as const;

export class FallingLeaves {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  /** Per flake: where it let go (xyz) and when (w). */
  private readonly start: THREE.InstancedBufferAttribute;
  /** Per flake: its drift (x, z m/s), the ground where it lands (y), its seed (w). */
  private readonly drift: THREE.InstancedBufferAttribute;
  /** Flakes emitted so far (for tests). */
  released = 0;
  private next = -Infinity;
  private slot = 0;
  private lastX = 0;
  private lastZ = 0;
  private readonly stream = new Random(9301);

  constructor(private readonly map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D) {
    this.geometry = instancedFrom(new THREE.PlaneGeometry(1, 1), ['position', 'normal', 'uv']);
    this.start = new THREE.InstancedBufferAttribute(new Float32Array(SNOW.count * 4).fill(-1e4), 4);
    this.drift = new THREE.InstancedBufferAttribute(new Float32Array(SNOW.count * 4), 4);
    this.geometry.setAttribute('leafStart', this.start); this.geometry.setAttribute('leafDrift', this.drift);
    this.geometry.instanceCount = SNOW.count;
    const material = night.createMaterial({ name: 'Snowfall', side: THREE.DoubleSide, near: true, translucent: 0.6, gloss: 0.12, sharpness: 20,
      albedo: this.color(), opacity: this.shape(), position: this.motion() });
    material.alphaTest=.015;
    material.transparent=true;
    material.depthWrite=false;
    this.mesh = new THREE.Mesh(this.geometry, material as MeshBasicNodeMaterial);
    this.mesh.name = 'Snowfall'; this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  /** Drift to the ground or roof and fade on contact. */
  private motion(): Node<'vec3'> {
    const start = TSL.attribute<'vec4'>('leafStart', 'vec4'), drift = TSL.attribute<'vec4'>('leafDrift', 'vec4');
    const seed = drift.w, age = this.night.time.sub(start.w).max(0);
    const speed = seed.mul(.48).add(.56);
    const landing = start.y.sub(drift.y).div(speed).max(0.01), falling = age.min(landing), landed = TSL.step(landing, age);
    // Ease into the sideways sway.
    const swing = TSL.sin(falling.mul(TSL.float(.86).add(seed.mul(.84))).add(seed.mul(17))).mul(SNOW.flutter).mul(falling.mul(0.8).min(1));
    const across = TSL.vec2(TSL.cos(seed.mul(9.1)), TSL.sin(seed.mul(9.1)));
    const centre = TSL.vec3(start.x.add(drift.x.mul(falling)).add(across.x.mul(swing)), start.y.sub(falling.mul(speed)).max(drift.y.add(0.025)),
      start.z.add(drift.z.mul(falling)).add(across.y.mul(swing)));
    // Face the lens so small flakes stay soft even when the camera turns.
    const size = seed.mul(.94).add(.48).mul(SNOW.size);
    const pixel = TSL.positionGeometry.mul(size);
    const turned = TSL.cameraWorldMatrix.mul(TSL.vec4(pixel,0)).xyz;
    // Lying a while, then shrinking away; nothing before it lets go.
    const lying = age.sub(landing), fade = TSL.float(1).sub(TSL.smoothstep(SNOW.rest, SNOW.rest + SNOW.fade, lying)).mul(TSL.step(0, this.night.time.sub(start.w)));
    return centre.add(turned.mul(fade)) as Node<'vec3'>;
  }

  private shape(): Node<'float'> {
    return TSL.float(1).sub(TSL.smoothstep(.1,.5,TSL.uv().sub(.5).length())).mul(.84);
  }
  private color(): Node<'vec3'> { return TSL.vec3(2.3,2.5,2.9); }

  /** Overlapping swells and lulls, independent of render FPS. */
  update(x: number, z: number, time: number): void {
    if (reducedMotion) { this.mesh.visible=false; this.next=-Infinity; return; }
    this.mesh.visible=true;
    const cut=(x-this.lastX)**2+(z-this.lastZ)**2>36;
    this.lastX=x; this.lastZ=z;
    if(!cut&&time<this.next)return;
    // Seed different heights on entry, without replaying every missed frame.
    const prime=cut||time-this.next>1;
    if(prime){
      this.start.array.fill(-1e4);
      this.slot=0;
      this.next=time-8;
    }
    const first=this.slot;
    const wind = Math.min(1, Math.max(0,this.night.wind.value));
    // Down in the sheltered square the snowfall is lighter than on the pass.
    const exposure=.7+.28*Math.min(1,Math.abs(z-29)/29)+.22*Math.min(1,Math.abs(x)/27);
    while(this.next<=time){
      const t=this.next;
      const swell=.5+.32*Math.sin(t*.39+1.2)+.18*Math.sin(t*.83);
      this.emit(x,z,t,wind);
      this.next+=(.68+.64*this.random())/((20+34*swell+5*wind)*exposure);
    }
    for(const buffer of [this.start,this.drift]){
      buffer.clearUpdateRanges();
      if(prime||this.slot<=first)buffer.addUpdateRange(0,SNOW.count*4);
      else buffer.addUpdateRange(first*4,(this.slot-first)*4);
      buffer.needsUpdate=true;
    }
  }

  private emit(x:number,z:number,time:number,wind:number):void {
    const direction=this.night.windDirection.value;
    const seed=this.random();
    this.released++;
    const angle = this.random()*Math.PI*2, r=Math.sqrt(this.random())*SNOW.reach;
    const sx=x+Math.cos(angle)*r, sz=z+Math.sin(angle)*r;
    const sy=this.map.ground(sx,sz)+5+this.random()*3;
    // It drifts with the wind it let go in (and a little of its own).
    const dx = direction.x * wind * .48 + (this.random() - 0.5) * 0.3, dz = direction.y * wind * .48 + (this.random() - 0.5) * 0.3;
    // Where it comes down: the ground under where its drift has carried it by then.
    const fallFor = (sy - this.map.ground(sx, sz)) / (.56+.48*seed), lx = sx + dx * fallFor, lz = sz + dz * fallFor;
    const land = Math.min(sy,Math.max(this.map.ground(lx,lz),this.map.roofTop(lx,lz)));
    const i = this.slot, starts = this.start.array as Float32Array, drifts = this.drift.array as Float32Array;
    this.slot = (this.slot + 1) % SNOW.count;
    const o = i * 4;
    starts[o] = sx; starts[o + 1] = Math.max(sy, land + 1); starts[o + 2] = sz; starts[o + 3] = time;
    drifts[o] = dx; drifts[o + 1] = land; drifts[o + 2] = dz; drifts[o + 3] = seed;
  }

  private random(): number { return this.stream.next(); }

  dispose(): void { disposeMesh(this.mesh); }
}