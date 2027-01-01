import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type UniformNode } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { mergeGeometries } from '../render/shapes.js';
import { modelPart } from '../render/model-primitives.js';

/** Shared building blocks for the story's actors (the Snuffer, Granny, the Heart Lantern): parts, limbs, the Heart Lantern's cage, glow. */

const BRASS = new THREE.Color(0.62, 0.42, 0.16);

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();

/** A part: coloured, placed and turned (Euler XYZ), scaled. */
export function put(geometry: THREE.BufferGeometry, color: THREE.Color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const part = modelPart(geometry, color);
  if (!part.getAttribute('normal')) part.computeVertexNormals();
  return part.applyMatrix4(m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz)));
}

/** A bent limb or finger: a smooth tube through `points`, thinning from `radius` toward its end. */
export function limb(points: THREE.Vector3[], radius: number, color: THREE.Color, sides = 6, end = 0.6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points), segments = Math.max(4, points.length * 3);
  const tube = new THREE.TubeGeometry(curve, segments, radius, sides, false), position = tube.getAttribute('position');
  // Taper: pull each ring toward the curve by how far along it sits.
  const point = new THREE.Vector3(), here = new THREE.Vector3();
  for (let ring = 0; ring <= segments; ring++) {
    const t = ring / segments, scale = 1 - (1 - end) * t;
    curve.getPointAt(t, point);
    for (let side = 0; side <= sides; side++) {
      const i = ring * (sides + 1) + side;
      here.fromBufferAttribute(position, i).sub(point).multiplyScalar(scale).add(point);
      position.setXYZ(i, here.x, here.y, here.z);
    }
  }
  tube.computeVertexNormals();
  return modelPart(tube, color);
}

export const merged = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => { const g = mergeGeometries(parts); parts.forEach(part => part.dispose()); return g; };

/**
 * The Heart Lantern's own cage (about 0.3 m tall at scale 1, its base at y = 0): a round brass birdcage of six bowed
 * bars between a footed base and a domed cap, a finial and a carrying ring. Its heart hangs at `HEART_AT` × scale.
 */
export const HEART_AT = 0.135;
/** The Heart Lantern's one size, in Old Jack's grin, in the thief's ribs and carried home. */
export const HEART_SCALE = 1.8;
export function heartCage(scale = 1): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], h = 0.27 * scale, r = 0.085 * scale;
  parts.push(put(new THREE.CylinderGeometry(r * 1.05, r * 1.2, 0.03 * scale, 12), BRASS, 0, 0.015 * scale, 0));
  parts.push(put(new THREE.TorusGeometry(r * 1.08, 0.008 * scale, 4, 16), BRASS, 0, 0.035 * scale, 0, Math.PI / 2, 0, 0));
  for (let i = 0; i < 6; i++) {
    // Half a step round, so a gap (not a bar) sits in front of the heart.
    const a = (i + 0.5) / 6 * Math.PI * 2, points: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4, bow = r * (1 + Math.sin(t * Math.PI) * 0.38); points.push(new THREE.Vector3(Math.sin(a) * bow, 0.03 * scale + t * (h - 0.03 * scale), Math.cos(a) * bow)); }
    parts.push(limb(points, 0.007 * scale, BRASS, 4, 1));
  }
  parts.push(put(new THREE.SphereGeometry(r * 1.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), BRASS, 0, h - 0.01 * scale, 0, 0, 0, 0, 1, 0.55, 1));
  parts.push(put(new THREE.SphereGeometry(0.014 * scale, 8, 6), BRASS, 0, h + 0.06 * scale, 0));
  parts.push(put(new THREE.TorusGeometry(0.032 * scale, 0.006 * scale, 4, 12), BRASS, 0, h + 0.1 * scale, 0));
  return parts;
}

/**
 * The heart's surface (Taubin's heart, its depth along y): below 0 inside. x across, y through it (front to back),
 * z up; about 2.3 wide, 2.2 tall and 1.3 deep.
 */
function heartField(x: number, y: number, z: number): number {
  const a = x * x + 2.25 * y * y + z * z - 1, z3 = z * z * z;
  return a * a * a - x * x * z3 - 0.1125 * y * y * z3;
}

/**
 * A plump heart (point down, about 0.1 m tall at scale 1), centred on the origin and facing +z (Oct 10 2026, Ricardo:
 * the old one "looks like 2 circles with a triangle"). A fine sphere is shrunk onto the heart's surface along each of
 * its directions from the middle (the first crossing outward, so the dimple between the lobes stays a soft valley),
 * and every normal comes from the surface's own gradient: smooth all over, no seam where the sphere's edges meet.
 */
export function heartShape(scale = 1): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 48, 36), position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normals = new Float32Array(position.count * 3), size = 0.046 * scale, e = 1e-3;
  for (let i = 0; i < position.count; i++) {
    // The sphere's direction in the heart's own axes (its up is the sphere's y, its depth the sphere's z).
    const dx = position.getX(i), dz = position.getY(i), dy = position.getZ(i);
    let inside = 0, outside = 0.05;
    while (outside < 2.5 && heartField(dx * outside, dy * outside, dz * outside) < 0) { inside = outside; outside += 0.05; }
    for (let k = 0; k < 24; k++) {
      const mid = (inside + outside) / 2;
      if (heartField(dx * mid, dy * mid, dz * mid) < 0) inside = mid; else outside = mid;
    }
    const r = (inside + outside) / 2, x = dx * r, y = dy * r, z = dz * r;
    // (Lifted so the heart's middle, not its point, sits on the origin.)
    position.setXYZ(i, x * size, (z - 0.12) * size, y * size);
    const gx = heartField(x + e, y, z) - heartField(x - e, y, z), gy = heartField(x, y + e, z) - heartField(x, y - e, z), gz = heartField(x, y, z + e) - heartField(x, y, z - e);
    const length = Math.hypot(gx, gy, gz) || 1;
    normals[i * 3] = gx / length; normals[i * 3 + 1] = gz / length; normals[i * 3 + 2] = gy / length;
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

/** The heartbeat a Heart Lantern pulses with: lub-dub, then rest (0..1). */
export function heartbeat(time: number): number {
  const x = time % 1.15;
  return Math.exp(-((x / 0.07) ** 2)) + 0.6 * Math.exp(-(((x - 0.24) / 0.08) ** 2)) + Math.exp(-(((x - 1.15) / 0.07) ** 2));
}

/**
 * A glowing heart: hotter in the middle, deep orange toward its edges (so it reads as a rounded light, not a flat
 * sticker), times a 0..n uniform, with the same slow flicker.
 */
export function emissiveRim(name: string, edge: THREE.Color, core: THREE.Color, night: NightRender): { material: MeshBasicNodeMaterial; level: UniformNode<'float', number> } {
  const level = TSL.uniform(1), material = new MeshBasicNodeMaterial({ name });
  material.toneMapped = false; material.fog = false;
  const flicker = TSL.sin(night.time.mul(9.1).add(TSL.positionGeometry.y.mul(20))).mul(0.06).add(0.94);
  const facing = TSL.normalView.z.abs().pow(2);
  material.colorNode = TSL.mix(TSL.vec3(edge.r, edge.g, edge.b), TSL.vec3(core.r, core.g, core.b), facing).mul(level).mul(flicker);
  return { material, level };
}

/** An emissive material: `color` times a 0..n uniform, with a slow flicker. */
export function emissive(name: string, color: THREE.Color, night: NightRender): { material: MeshBasicNodeMaterial; level: UniformNode<'float', number> } {
  const level = TSL.uniform(1), material = new MeshBasicNodeMaterial({ name });
  material.toneMapped = false; material.fog = false;
  const flicker = TSL.sin(night.time.mul(9.1).add(TSL.positionGeometry.y.mul(20))).mul(0.06).add(0.94);
  material.colorNode = TSL.vec3(color.r, color.g, color.b).mul(level).mul(flicker);
  return { material, level };
}

/**
 * A damped spring on one number: `step` pulls it toward a target (with its own stiffness and damping, or a step's:
 * the Snuffer's spine softens as it swoons); `kick` gives it a shove.
 */
export class Spring {
  value = 0;
  velocity = 0;
  constructor(private readonly stiffness = 0, private readonly damping = 0) {}
  step(target: number, dt: number, stiffness = this.stiffness, damping = this.damping): number {
    const h = Math.min(dt, 1 / 30);
    this.velocity += ((target - this.value) * stiffness - this.velocity * damping) * h;
    this.value += this.velocity * h;
    return this.value;
  }
  kick(velocity: number): void { this.velocity += velocity; }
  reset(value = 0): void { this.value = value; this.velocity = 0; }
}
