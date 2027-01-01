import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { Random } from '../util/random.js';
import { lerp } from '../util/math.js';
import { reducedMotion } from '../util/motion.js';

/** A lamp the moths gather round (world space: where the flame burns). */
export interface MothHome { x: number; y: number; z: number }

/** Tuning: moths to a lamp, their wingspan (m), how wide they circle (m), and how fast the lamp draws them in (1/s). */
const MOTHS = { perHome: 3, span: 0.075, radius: [0.36, 0.7], draw: 0.5, fadeNear: 22, fadeFar: 36 } as const;

/**
 * Moths round the lamps: a few pale specks circling each lit lantern and porch lamp, fluttering and flitting in a loose
 * orbit. One instanced draw (twelve vertices a moth); they fly entirely in the vertex shader from the clock, and the
 * CPU only says which lamps are lit. A lamp that has just caught draws them in over a few seconds, one by one, and
 * they thin out with distance (a speck that small would only shimmer) and are gone at dawn.
 */
export class Moths {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: MeshBasicNodeMaterial;
  /** Per moth: how drawn in it is (0 asleep … 1 circling). */
  private readonly drawn: THREE.InstancedBufferAttribute;
  private readonly level: Float32Array;
  private readonly want: Float32Array;
  private readonly homes: number;
  /** True until the first update has written every moth. */
  private fresh = true;

  constructor(night: NightRender, parent: THREE.Object3D, homes: readonly MothHome[]) {
    const per = MOTHS.perHome, count = homes.length * per, random = new Random(2929);
    this.homes = homes.length;
    this.level = new Float32Array(homes.length); this.want = new Float32Array(homes.length);
    // One moth, flat: two wings seen from above, each a quad folded at the body (x across, z forward).
    const half = [[0, 0.012], [-0.04, 0.018], [-0.036, -0.016], [0, -0.01]] as const, positions: number[] = [];
    for (const side of [1, -1]) {
      const wing = half.map(([x, z]) => [x * side * MOTHS.span / 0.08, 0, z * MOTHS.span / 0.08] as const);
      for (const index of [0, 1, 2, 0, 2, 3]) positions.push(...wing[index]);
    }
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.instanceCount = count;
    // Per moth: its lamp and a phase; how it flies (orbit radius, signed speed, wingbeats a second, how late it comes).
    const lamps = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4), flight = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.drawn = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    homes.forEach((home, h) => {
      for (let k = 0; k < per; k++) {
        const i = h * per + k;
        lamps.setXYZW(i, home.x, home.y, home.z, random.range(0, 6.2832));
        flight.setXYZW(i, random.range(MOTHS.radius[0], MOTHS.radius[1]), random.range(1.3, 2.9) * (random.chance(0.5) ? 1 : -1), random.range(11, 16), (k + random.next()) / per * 0.6);
      }
    });
    this.geometry.setAttribute('mothLamp', lamps); this.geometry.setAttribute('mothFlight', flight); this.geometry.setAttribute('mothDrawn', this.drawn);

    const lamp = TSL.attribute<'vec4'>('mothLamp', 'vec4'), fly = TSL.attribute<'vec4'>('mothFlight', 'vec4'), drawn = TSL.attribute<'float'>('mothDrawn', 'float');
    const time = night.time, phase = lamp.w;
    // A loose orbit that speeds up and slows, drifts in and out, and bobs about the flame's height.
    const angle = time.mul(fly.y).add(phase).add(TSL.sin(time.mul(0.7).add(phase.mul(1.7))).mul(0.8));
    const radius = fly.x.mul(TSL.sin(time.mul(1.3).add(phase.mul(2.3))).mul(0.25).add(1));
    const bob = TSL.sin(time.mul(0.9).add(phase.mul(3.1))).mul(0.25).add(TSL.sin(time.mul(2.3).add(phase.mul(1.3))).mul(0.1)).add(0.1);
    const centre = lamp.xyz.add(TSL.vec3(TSL.cos(angle).mul(radius), bob, TSL.sin(angle).mul(radius)));
    // Nose along the orbit; wings beat (tips up and down) at ~13 Hz, a little faster for the smaller moths.
    const heading = TSL.atan(TSL.sin(angle).negate().mul(TSL.sign(fly.y)), TSL.cos(angle).mul(TSL.sign(fly.y)));
    const beat = TSL.sin(time.mul(fly.z).mul(Math.PI * 2).add(phase.mul(9))).mul(reducedMotion ? 0.5 : 0.9);
    const p = TSL.positionGeometry;
    const flapped = TSL.vec3(p.x.mul(TSL.cos(beat)), p.x.abs().mul(TSL.sin(beat)), p.z);
    const turned = TSL.vec3(flapped.x.mul(TSL.cos(heading)).add(flapped.z.mul(TSL.sin(heading))), flapped.y, flapped.z.mul(TSL.cos(heading)).sub(flapped.x.mul(TSL.sin(heading))));
    // Present when its lamp is lit and it has been drawn in; thinning out with distance; gone at dawn.
    const near = TSL.float(1).sub(TSL.smoothstep(MOTHS.fadeNear, MOTHS.fadeFar, TSL.cameraPosition.distance(centre)));
    const size = TSL.smoothstep(fly.w, fly.w.add(0.3), drawn).mul(near).mul(TSL.float(1).sub(night.dawn));
    this.material = new MeshBasicNodeMaterial({ name: 'Moths', side: THREE.DoubleSide });
    this.material.toneMapped = false; this.material.fog = false;
    this.material.positionNode = centre.add(turned.mul(size));
    // Pale wings lit by the lamp they circle: warm, brightest as the wing turns to the light.
    this.material.colorNode = TSL.vec3(1.0, 0.8, 0.52).mul(TSL.sin(beat).abs().mul(0.4).add(0.75));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Moths'; this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  /** The lamp `home` (its index in the list given) is lit or not. */
  setLit(home: number, lit: boolean): void { this.want[home] = lit ? 1 : 0; }

  /** Draw the moths of lit lamps in, and let those of cold lamps go. */
  update(dt: number): void {
    const per = MOTHS.perHome, drawn = this.drawn.array as Float32Array, ease = 1 - Math.exp(-MOTHS.draw * dt);
    let changed = this.fresh;
    for (let h = 0; h < this.homes; h++) {
      const level = lerp(this.level[h], this.want[h], ease);
      if (!this.fresh && Math.abs(level - this.level[h]) < 1e-4) continue;
      this.level[h] = level; changed = true;
      for (let k = 0; k < per; k++) drawn[h * per + k] = level;
    }
    if (changed) { this.drawn.clearUpdateRanges(); this.drawn.needsUpdate = true; }
    this.fresh = false;
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
