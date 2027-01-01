import * as THREE from 'three';
import { beveledBox } from '../render/model-primitives.js';
import { hash2 } from '../util/random.js';
import { partSeed, SURFACE, tagPropSurface } from './prop-model-kit.js';
import { bakeOcclusion, OccluderBox, type OcclusionPart } from './prop-occlusion.js';
import { attachRig, type Rig } from './prop-motion.js';
import { flatten } from '../render/flat-geometry.js';

// The props' shared kit: palette, painters and the batch every hand-placed prop is built into.

export const WOOD = new THREE.Color(0.15, 0.085, 0.045);
export const WOOD_LIGHT = new THREE.Color(0.3, 0.19, 0.1);
export const FENCE_WOOD = new THREE.Color(0.19, 0.15, 0.11);
const PLASTER = new THREE.Color(0.24, 0.2, 0.15);
export const BEAM = new THREE.Color(0.08, 0.05, 0.03);
export const STONE = new THREE.Color(0.24, 0.22, 0.2);
export const BARK = new THREE.Color(0.13, 0.085, 0.05);
export const HEARTWOOD = new THREE.Color(0.42, 0.27, 0.14);
const MOSS = new THREE.Color(0.45, 0.58, 0.74);
export const BURLAP = new THREE.Color(0.36, 0.27, 0.15);
export const STRAW = new THREE.Color(0.55, 0.42, 0.16);
export const COAT = new THREE.Color(0.46, 0.036, 0.033);
const HAT = new THREE.Color(0.025, 0.02, 0.028);
export const CROW = new THREE.Color(0.016, 0.016, 0.022);
export const BRASS = new THREE.Color(0.7, 0.48, 0.18);

/** A flat colour, a colour by position and normal, or null to keep the geometry's own vertex colours. */
export type Painter = ((point: THREE.Vector3, normal: THREE.Vector3) => THREE.Color) & { surface?: number };
type Paint = THREE.Color | Painter | null;

/**
 * Collects props as world-space parts with vertex colours: one lit set, one glowing set, and the lit parts that move
 * (see prop-motion.ts), each of which has its own vertex layout and so its own mesh.
 */
export class Kit {
  readonly solid: THREE.BufferGeometry[] = [];
  readonly glow: THREE.BufferGeometry[] = [];
  readonly moving: THREE.BufferGeometry[] = [];
  /** The village home this kit's glowing parts belong to (their light is stolen and given back with it), or -1. */
  home = -1;
  /** Every part as a box, for the occlusion baked before the kit is merged (`bake`). */
  private readonly occlusion: OcclusionPart[] = [];
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  /**
   * Add `geometry` placed by `matrix`, painted, to the lit or the glowing set, or (given a `rig`) to the moving one.
   * A glowing part flickers on its own candle: `glow` can be a number naming the candle, so the several parts of one
   * window share it (else each part is its own, by where it is).
   */
  add(geometry: THREE.BufferGeometry, paint: Paint, matrix: THREE.Matrix4, glow: boolean | number = false, rig?: Rig): void {
    const flat = flatten(geometry);
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    const e = matrix.elements;
    tagPropSurface(flat, typeof paint === 'function' ? paint.surface ?? SURFACE.wood : surfaceKind(paint), partSeed(e[12], e[13], e[14]));
    flat.computeBoundingBox();
    // (A glowing pane shades its frame like any other part, but takes no shade: it is lit from within.)
    this.occlusion.push({ geometry: flat, box: OccluderBox.fromLocal(flat.boundingBox!, matrix), receive: glow === false });
    flat.applyMatrix4(matrix);
    if (flat.getAttribute('uv')) flat.deleteAttribute('uv');
    if (rig) { attachRig(flat, rig); this.moving.push(flat); }
    // (A candle may be named 0: only `false` is unlit.)
    else if (glow !== false) { candle(flat, typeof glow === 'number' ? glow : null); homeOf(flat, this.home); this.glow.push(flat); }
    else this.solid.push(flat);
    if (paint === null && flat.getAttribute('color')) return;
    const positions = flat.getAttribute('position'), normals = flat.getAttribute('normal'), colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const c = paint === null ? STONE : typeof paint === 'function' ? paint(this.point.fromBufferAttribute(positions, i), this.normal.fromBufferAttribute(normals, i)) : paint;
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  /** Bake the corners' and crevices' occlusion into every part's colours (see `bakeOcclusion`): once, before merging. */
  bake(): void {
    bakeOcclusion(this.occlusion);
    this.occlusion.length = 0;
  }
}

const m = new THREE.Matrix4(), local = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
/** A placement matrix: `base` (the prop's frame) times a local offset, rotation (Euler) and scale. */
export function at(base: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  local.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz));
  return m.multiplyMatrices(base, local);
}
/** A frame of its own inside `base` (a window, a sign's arm): at (x, y, z), turned `yaw` about the vertical. A new matrix (`at` reuses one). */
export const child = (base: THREE.Matrix4, x: number, y: number, z: number, yaw = 0): THREE.Matrix4 => at(base, x, y, z, 0, yaw, 0).clone();
/** The world position of (x, y, z) in `base`'s frame: where a moving part's pivot is. */
export const point = (base: THREE.Matrix4, x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyMatrix4(base);
/** The yaw a frame (from `frame`, perhaps leaned a little) faces: the way its local +z points on the ground. */
export const headingOf = (base: THREE.Matrix4): number => Math.atan2(base.elements[8], base.elements[10]);
export const frame = (x: number, y: number, z: number, yaw: number): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
/** Bevelled boxes by size, built once each: the props ask for some 2,200 of only about 130 sizes. */
const boxes = new Map<string, THREE.BufferGeometry>();
/** A bevelled box `w` by `h` by `d` (a copy: `Kit.add` takes it over). */
export function box(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `${w},${h},${d}`;
  let made = boxes.get(key);
  if (!made) { made = beveledBox(w, h, d, Math.min(w, h, d) * 0.12); boxes.set(key, made); }
  return made.clone();
}

/** Free the bevelled-box template cache once `PropsView` has merged all world props. */
export function clearBoxCache(): void {
  for (const geometry of boxes.values()) geometry.dispose();
  boxes.clear();
}

/** Give a glowing part its candle (`glowSeed`, 0..1): named, or by where the part's middle is. */
function candle(geometry: THREE.BufferGeometry, name: number | null): void {
  let seed: number;
  if (name !== null) seed = hash2(Math.round(name), 7, 19);
  else {
    geometry.computeBoundingBox();
    const middle = geometry.boundingBox!.getCenter(new THREE.Vector3());
    seed = hash2(Math.round(middle.x * 8), Math.round(middle.z * 8), Math.round(middle.y * 8) + 23);
  }
  geometry.setAttribute('glowSeed', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(seed), 1));
}

/** Tag a glowing part with its home (-1: always lit): every glowing part carries it, so they merge. */
function homeOf(geometry: THREE.BufferGeometry, home: number): void {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('home', new THREE.BufferAttribute(new Float32Array(count).fill(home), 1));
}

function surfaceKind(color: THREE.Color | null): number {
  if (!color) return SURFACE.glaze;
  if (color === STONE || color === PLASTER) return SURFACE.stone;
  if (color === BRASS) return SURFACE.metal;
  if ([BURLAP, STRAW, COAT, HAT, CROW].includes(color)) return SURFACE.cloth;
  return SURFACE.wood;
}

/** A triangle (both faces) from three points, for gable ends. */
export function triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, b]);
  geometry.computeVertexNormals();
  return geometry;
}

/** Weathered variation: the same colour a little lighter or darker by where it is. */
export const weathered = (color: THREE.Color, amount: number, seed: number): Painter => {
  const out = new THREE.Color();
  return Object.assign((p: THREE.Vector3) => out.copy(color).multiplyScalar(1 - amount / 2 + hash2(Math.round(p.x * 7), Math.round(p.z * 7) + Math.round(p.y * 5) * 131, seed) * amount), { surface: surfaceKind(color) });
};
/** Mossy on top. */
export const mossy = (color: THREE.Color, seed: number): Painter => {
  const out = new THREE.Color();
  return (p: THREE.Vector3, n: THREE.Vector3) => out.copy(color).lerp(MOSS, THREE.MathUtils.smoothstep(n.y + (hash2(Math.round(p.x * 6), Math.round(p.z * 6), seed) - 0.5) * 0.5, 0.35, 0.8));
};
