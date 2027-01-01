import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { Random } from '../util/random.js';
import { reducedMotion } from '../util/motion.js';
import { disposeMesh, quadInstanced } from '../render/instanced.js';

/** A cluster of glowcaps the motes rise from: where it stands (on the ground) and how big it is (its scale). */
export interface MoteSource { x: number; y: number; z: number; size: number }

/**
 * Tuning: motes to a cluster; how long one takes to rise and fade (s); how high it rises and how wide its spiral grows
 * (m, at a cluster's own size); its glow's half size (m); where it thins out with distance (m).
 */
const MOTES = { perSource: 8, life: [3.6, 6.4], rise: [0.35, 0.8], spread: [0.12, 0.4], size: 0.055, bright: 3.2, fadeNear: 18, fadeFar: 30 } as const;

/**
 * Glowing motes round the glowcaps: tiny cyan-green sparks that rise from the caps in a lazy spiral, swaying, fading in
 * as they leave and out as they drift off, each on its own loop, and twinkling with the caps' own pulse. One instanced
 * draw of camera-facing glows; they float entirely in the vertex shader from the clock (the CPU never touches them),
 * thin out with distance and are gone at dawn.
 */
export class GlowMotes {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: MeshBasicNodeMaterial;

  constructor(night: NightRender, parent: THREE.Object3D, sources: readonly MoteSource[]) {
    const per = MOTES.perSource, count = Math.max(1, sources.length * per), random = new Random(5821);
    this.geometry = quadInstanced(2, 2);
    this.geometry.instanceCount = sources.length * per;
    // Per mote: where it rises from (a little above the caps) and its phase; how it rises (seconds a loop, how high,
    // how wide its spiral grows, which way it turns).
    const homes = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4), paths = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    sources.forEach((source, s) => {
      for (let k = 0; k < per; k++) {
        const i = s * per + k, a = random.range(0, Math.PI * 2), r = random.range(0, 0.08) * source.size;
        homes.setXYZW(i, source.x + Math.cos(a) * r, source.y + random.range(0.16, 0.26) * source.size, source.z + Math.sin(a) * r, random.next());
        paths.setXYZW(i, random.range(MOTES.life[0], MOTES.life[1]), random.range(MOTES.rise[0], MOTES.rise[1]) * Math.sqrt(source.size),
          random.range(MOTES.spread[0], MOTES.spread[1]) * Math.sqrt(source.size), random.chance(0.5) ? 1 : -1);
      }
    });
    this.geometry.setAttribute('moteHome', homes); this.geometry.setAttribute('motePath', paths);

    const home = TSL.attribute<'vec4'>('moteHome', 'vec4'), path = TSL.attribute<'vec4'>('motePath', 'vec4');
    const time = night.time, seed = home.w, slow = reducedMotion ? 0.6 : 1;
    // Where it is in its loop (0 leaving the caps … 1 gone), each mote its own length and phase.
    const age = TSL.fract(time.mul(slow).div(path.x).add(seed));
    // Up in a lazy spiral that widens as it goes, swaying on the air.
    const angle = seed.mul(Math.PI * 2).add(age.mul(path.w).mul(Math.PI * 2 * 1.3));
    const reach = path.z.mul(age.mul(0.8).add(0.2));
    const sway = TSL.vec3(TSL.sin(time.mul(0.8).add(seed.mul(17))).mul(0.05), 0, TSL.cos(time.mul(0.7).add(seed.mul(23))).mul(0.05));
    const rise = path.y.mul(age.mul(TSL.float(2).sub(age)));
    const centre = home.xyz.add(TSL.vec3(TSL.cos(angle).mul(reach), rise, TSL.sin(angle).mul(reach))).add(sway.mul(age));
    // Fading in as it leaves the caps and out as it drifts away; twinkling, brighter as the caps' glow swells (their
    // pulse: see the glowcaps' material).
    const life = TSL.smoothstep(0, 0.15, age).mul(TSL.float(1).sub(TSL.smoothstep(0.55, 1, age)));
    // (A sparkle, not a throb: mostly a soft glow, now and then a sharp flash.)
    const twinkle = TSL.pow(TSL.sin(time.mul(TSL.float(5.5).add(seed.mul(4)).mul(slow)).add(seed.mul(31))).mul(0.5).add(0.5), 3).mul(0.6).add(0.45);
    const pulse = TSL.sin(time.mul(1.3).add(home.x.mul(0.7))).mul(0.15).add(0.85);
    const near = TSL.float(1).sub(TSL.smoothstep(MOTES.fadeNear, MOTES.fadeFar, TSL.cameraPosition.distance(centre)));
    const glow = life.mul(twinkle).mul(pulse).mul(near).mul(TSL.float(1).sub(night.dawn));
    // A camera-facing glow: a bright speck in a soft halo, the size of its glow following its brightness a little.
    const view = TSL.cameraViewMatrix.mul(TSL.vec4(centre, 1));
    const corner = TSL.positionGeometry.xy.mul(TSL.float(MOTES.size).mul(glow.mul(0.4).add(0.6)));
    this.material = new MeshBasicNodeMaterial({ name: 'Glow motes', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.material.toneMapped = false; this.material.fog = false;
    this.material.vertexNode = TSL.cameraProjectionMatrix.mul(view.add(TSL.vec4(corner, 0, 0)));
    const r = TSL.positionGeometry.xy.length();
    // (Bright enough to read through the night grade and to catch the finish's halo, like a flame's glint.)
    this.material.colorNode = TSL.vec3(0.42, 1.0, 0.86).mul(TSL.exp(r.mul(r).mul(-4)).mul(0.22).add(TSL.exp(r.mul(r).mul(-40)).mul(1))).mul(glow.mul(MOTES.bright));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Glow motes'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    parent.add(this.mesh);
  }

  dispose(): void { disposeMesh(this.mesh, this.material); }
}
