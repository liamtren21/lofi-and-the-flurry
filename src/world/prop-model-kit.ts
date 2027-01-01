import * as THREE from 'three';
import { mergeGeometries, pumpkinGeometry, smoothNormals } from '../render/shapes.js';
import { hash2 } from '../util/random.js';
import { beveledBox } from '../render/model-primitives.js';
import { bakeOcclusion, OccluderBox, type OcclusionPart } from './prop-occlusion.js';
import { flatten } from '../render/flat-geometry.js';

export type XYZ = readonly [number, number, number];
export const SURFACE = { wood: 0, stone: 1, metal: 2, cloth: 3, glaze: 4 } as const;
export const PALETTE = {
  wood: '#68402a', endgrain: '#9a7146', darkWood: '#352b25', stone: '#737c7b', moss: '#58663b',
  iron: '#3b4c50', brass: '#b59756', wax: '#d6c9a5', terracotta: '#9e553d', cloth: '#765233',
} as const;

/**
 * Keep the grain in each part's own frame; w marks the end of the timber rather than its long sides. The part's own
 * `seed` (0..1) rides in the surface kind's fraction (kind + seed · 0.45), so no two boards wear the same grain.
 */
export function tagPropSurface(geometry: THREE.BufferGeometry, surface: number, seed = 0): void {
  if (geometry.getAttribute('propSurface')) return;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()), dimensions = [size.x, size.y, size.z];
  const axis = dimensions.indexOf(Math.max(...dimensions)), a = (axis + 1) % 3, b = (axis + 2) % 3;
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), grain = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    grain[i * 4] = p.getComponent(i, a); grain[i * 4 + 1] = p.getComponent(i, b); grain[i * 4 + 2] = p.getComponent(i, axis);
    grain[i * 4 + 3] = Math.abs(n.getComponent(i, axis));
  }
  geometry.setAttribute('propLocal', new THREE.BufferAttribute(grain, 4));
  geometry.setAttribute('propSurface', new THREE.BufferAttribute(new Float32Array(p.count).fill(surface + Math.min(0.999, Math.max(0, seed)) * 0.45), 1));
}

/** A part's own seed (0..1) from where it stands. */
export const partSeed = (x: number, y: number, z: number): number => hash2(Math.round(x * 13), Math.round(z * 13) + Math.round(y * 13) * 977, 4337);

/**
 * A hewn timber or a rough pole, one unit long and one unit round (scaled per use): ten sides worked toward seven
 * flat adze faces, its round lumpy and tapering a little, so no two posts read as the same smooth tube.
 */
function hewnLog(variant: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 10, 8), p = geometry.getAttribute('position');
  const facets = 7, turn = hash2(variant, 1, 4341) * Math.PI;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const angle = Math.atan2(z, x), sector = Math.PI * 2 / facets;
    const within = ((angle - turn) % sector + sector) % sector - sector / 2;
    const flat = Math.cos(sector / 2) / Math.cos(within);
    const lumps = 1 + Math.sin(angle * 3 + y * 5 + variant * 2.1) * 0.04 + Math.sin(y * 13 + angle * 2 + variant) * 0.025;
    const scale = (0.62 * flat + 0.38) * lumps * (1 - (y + 0.5) * 0.07) * 1.04;
    p.setXYZ(i, x * scale, y, z * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A build-only collection: primitives are cloned from a few templates and merged per authored place. */
export class PropModelKit {
  private readonly parts: OcclusionPart[] = [];
  /** The next part's box, when its maker knows it better than its bounds do (a slanted beam). */
  private pendingBox: OccluderBox | null = null;
  private readonly templates = new Map<string, THREE.BufferGeometry>();
  private readonly base = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly point = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  frame(x: number, y: number, z: number, yaw = 0): void {
    this.base.compose(this.point.set(x, y, z), this.rotation.setFromEuler(this.euler.set(0, yaw, 0)), this.scale.set(1, 1, 1));
  }

  private template(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geometry = this.templates.get(key);
    if (!geometry) { geometry = create(); this.templates.set(key, geometry); }
    return new THREE.BufferGeometry().copy(geometry);
  }

  /** `occlude`: whether the part shades what is round it (a rope, a ribbon or a ring of lashing does not). */
  add(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation | null, position: XYZ = [0, 0, 0],
    rotation: XYZ = [0, 0, 0], scale: XYZ = [1, 1, 1], surface: number = SURFACE.wood, occlude = true): void {
    const flat = flatten(geometry);
    flat.deleteAttribute('uv');
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    this.point.fromArray(position).applyMatrix4(this.base);
    tagPropSurface(flat, surface, partSeed(this.point.x, this.point.y, this.point.z));
    this.local.compose(this.point.fromArray(position), this.rotation.setFromEuler(this.euler.set(...rotation)), this.scale.fromArray(scale));
    this.matrix.multiplyMatrices(this.base, this.local);
    flat.computeBoundingBox();
    const box = this.pendingBox ?? (occlude ? OccluderBox.fromLocal(flat.boundingBox!, this.matrix) : null);
    this.pendingBox = null;
    flat.applyMatrix4(this.matrix);
    const p = flat.getAttribute('position'), n = flat.getAttribute('normal');
    if (color !== null || !flat.getAttribute('color')) {
      const tint = new THREE.Color(color ?? PALETTE.stone), moss = new THREE.Color(PALETTE.moss), shade = new THREE.Color();
      const colors = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const grain = hash2(Math.round(p.getX(i) * 4), Math.round(p.getZ(i) * 4) + Math.round(p.getY(i) * 7) * 31, 871);
        shade.copy(tint).multiplyScalar(0.84 + grain * 0.26);
        if (surface === SURFACE.stone) shade.lerp(moss, Math.max(0, n.getY(i) - 0.35) * (0.55 + grain * 0.35));
        shade.toArray(colors, i * 3);
      }
      flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    this.parts.push({ geometry: flat, box, receive: true });
  }

  box(size: XYZ, at: XYZ, color: THREE.ColorRepresentation, rotation: XYZ = [0, 0, 0], surface: number = SURFACE.wood): void {
    this.add(this.template(`box:${size.join(':')}`, () => beveledBox(...size, Math.min(...size) * 0.12)), color, at, rotation, [1, 1, 1], surface);
  }

  oval(size: XYZ, at: XYZ, color: THREE.ColorRepresentation, surface: number = SURFACE.stone, rotation: XYZ = [0, 0, 0]): void {
    this.add(this.template('sphere', () => new THREE.SphereGeometry(1, 16, 10)), color, at, rotation, size, surface);
  }

  /** Small fasteners need a highlight and silhouette, with fewer segments than a large rounded prop. */
  stud(size: XYZ, at: XYZ, color: THREE.ColorRepresentation, rotation: XYZ = [0, 0, 0]): void {
    this.add(this.template('stud', () => new THREE.SphereGeometry(1, 8, 5)), color, at, rotation, size, SURFACE.metal);
  }

  stone(size: XYZ, at: XYZ, color: THREE.ColorRepresentation, yaw = 0): void {
    this.add(this.template('stone', () => {
      const geometry = new THREE.IcosahedronGeometry(1, 2), p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const bulge = 1 + Math.sin(x * 5.2 + z * 3.1) * Math.cos(y * 4.3 - z) * 0.085;
        p.setXYZ(i, x * bulge, Math.max(-0.78, Math.min(0.82, y * bulge)), z * bulge);
      }
      return smoothNormals(geometry, 1.1);
    }), color, at, [0, yaw, 0], size, SURFACE.stone);
  }

  beam(from: XYZ, to: XYZ, radius: number, color: THREE.ColorRepresentation, surface: number = SURFACE.wood): void {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), length = a.distanceTo(b);
    const variant = Math.floor(hash2(Math.round((a.x + b.x) * 10), Math.round((a.y + b.z) * 10), 4339) * 3);
    const geometry = this.template(`beam:${variant}`, () => hewnLog(variant));
    geometry.scale(radius, length, radius);
    const wa = a.clone().applyMatrix4(this.base), wb = b.clone().applyMatrix4(this.base);
    tagPropSurface(geometry, surface, partSeed((wa.x + wb.x) / 2, (wa.y + wb.y) / 2, (wa.z + wb.z) / 2));
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    const center = a.add(b).multiplyScalar(0.5);
    this.pendingBox = OccluderBox.beam(wa, wb, radius);
    this.add(geometry, color, [center.x, center.y, center.z], [0, 0, 0], [1, 1, 1], surface);
  }

  ring(radius: number, thickness: number, at: XYZ, color: THREE.ColorRepresentation,
    rotation: XYZ = [Math.PI / 2, 0, 0], surface: number = SURFACE.metal): void {
    this.add(new THREE.TorusGeometry(radius, thickness, 6, 28), color, at, rotation, [1, 1, 1], surface, false);
  }

  curve(points: readonly XYZ[], thickness: number, color: THREE.ColorRepresentation, surface: number = SURFACE.wood): void {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    // (Its bounds would be a box round the whole curve: a thin bent thing shades nothing.)
    this.add(new THREE.TubeGeometry(curve, Math.max(12, points.length * 4), thickness, 5, false), color, [0, 0, 0], [0, 0, 0], [1, 1, 1], surface, thickness > 0.05);
  }

  pumpkin(at: XYZ, scale: number, yaw = 0): void {
    const a=1.5*scale,rot:XYZ=[0,yaw,0];
    this.box([a,a*.92,a],at,'#ad253a',rot);
    this.box([a*.17,a*.97,a*1.03],at,'#ffcb5b',rot);
    this.box([a*1.03,a*.97,a*.17],at,'#ffcb5b',rot);
  }

  take(): THREE.BufferGeometry {
    bakeOcclusion(this.parts);
    const merged = mergeGeometries(this.parts.map(part => part.geometry));
    for (const part of this.parts) part.geometry.dispose();
    this.parts.length = 0;
    merged.computeBoundingBox();
    return merged;
  }

  dispose(): void {
    for (const part of this.parts) part.geometry.dispose();
    for (const template of this.templates.values()) template.dispose();
    this.parts.length = 0; this.templates.clear();
  }
}
