import * as THREE from 'three';
import { indexed, mergeGeometries, smoothNormals } from '../render/shapes.js';
import { addClothNap } from '../render/cloth-nap-geometry.js';

/**
 * The Keeper's model, built from parts at load. Every vertex carries a base `color` and a `keeperPart`
 * (kind, embroidery repeats, how much it flops): the Keeper's shader dresses each kind in its own cloth, thread,
 * leather, brass or wood. Units are metres; the Keeper faces +z, the ground is y = 0, the hood's tip is ~1.4 m up.
 */
export const KIND = { wool: 0, band: 1, leather: 2, brass: 3, wood: 4, face: 5, glass: 6, lining: 7 } as const;

// Linear colours. Maroon wool with a lot of blue in it: the candles' light has little blue, so this is what keeps the
// cloth wine-red in their glow instead of orange. A rust cowl, like the concept's.
export const ROBE = new THREE.Color(0.03, 0.085, 0.28);
export const HOOD_INSIDE = new THREE.Color(0.012, 0.006, 0.01);
export const BAND = new THREE.Color(0.44, 0.021, 0.032);
export const SCARF = new THREE.Color(0.22, 0.072, 0.03);
export const LEATHER = new THREE.Color(0.07, 0.04, 0.022);
export const LEATHER_DARK = new THREE.Color(0.045, 0.026, 0.015);
export const THREAD = new THREE.Color(0.32, 0.24, 0.14);
export const BRASS = new THREE.Color(0.78, 0.55, 0.22);
export const WOOD = new THREE.Color(0.24, 0.11, 0.045);
export const WOOD_DARK = new THREE.Color(0.12, 0.05, 0.02);
export const LINING = new THREE.Color(0.3, 0.028, 0.038);
export const GLOVE = new THREE.Color(0.05, 0.03, 0.019);
export const GLASS = new THREE.Color(0.17, 0.085, 0.02);
export const FACE = new THREE.Color(0.0022, 0.002, 0.003);
export const SOLE = new THREE.Color(0.025, 0.016, 0.012);
export const PATCH = new THREE.Color(0.055, 0.03, 0.03);

export const smooth = (x: number, a: number, b: number): number => THREE.MathUtils.smoothstep(x, a, b);
const wrapAngle = (a: number): number => (a > Math.PI ? a - Math.PI * 2 : a);

export interface PartOptions {
  kind: number;
  /** Embroidery tiles along the band's u (kind band). */
  repeats?: number;
  /** Per-vertex flop weight (the hood's tip), by vertex index before the part is flattened. */
  flop?: (index: number) => number;
  /** Per-vertex shade on the base colour (fold shadows, worn ridges), by index and position. */
  shade?: (index: number, x: number, y: number, z: number) => number;
}

/** Tag a part (colour, kind, repeats, flop), give it a uv if it has none, and flatten it for merging. */
export function part(geometry: THREE.BufferGeometry, color: THREE.Color, options: PartOptions): THREE.BufferGeometry {
  const position = geometry.getAttribute('position'), count = position.count;
  const colors = new Float32Array(count * 3), parts = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const shade = options.shade ? options.shade(i, position.getX(i), position.getY(i), position.getZ(i)) : 1;
    colors[i * 3] = color.r * shade; colors[i * 3 + 1] = color.g * shade; colors[i * 3 + 2] = color.b * shade;
    parts[i * 3] = options.kind; parts[i * 3 + 1] = options.repeats ?? 1; parts[i * 3 + 2] = options.flop ? options.flop(i) : 0;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('keeperPart', new THREE.BufferAttribute(parts, 3));
  if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  return flat;
}

/** Merge parts, smooth their shading (crisp where they meet at an edge), and weld them for the GPU. */
export function assemble(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  parts.forEach(piece => piece.dispose());
  const geometry = indexed(smoothNormals(merged, 1.05));
  const kinds = geometry.getAttribute('keeperPart');
  addClothNap(geometry, vertex => kinds.getX(vertex) === KIND.wool);
  return geometry;
}

/** Radius of a side profile ([r, y] pairs, y rising) at height y. */
export function profileAt(profile: readonly (readonly [number, number])[], y: number): number {
  if (y <= profile[0][1]) return profile[0][0];
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
    if (y <= y1) return r0 + (r1 - r0) * (y - y0) / (y1 - y0);
  }
  return profile[profile.length - 1][0];
}

/**
 * A surface of revolution: `rows` ([r, y], bottom to top) swept round the y axis, angle 0 facing +z. `place` sets each
 * vertex's final position from its angle (-π..π), height and radius. uv: u round, v up the rows.
 */
export function revolve(rows: readonly (readonly [number, number])[], segments: number, place: (a: number, y: number, r: number, out: THREE.Vector3, index: number) => void): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], point = new THREE.Vector3();
  for (let row = 0; row < rows.length; row++) for (let column = 0; column <= segments; column++) {
    const [r, y] = rows[row];
    place(wrapAngle((column / segments) * Math.PI * 2), y, r, point, row * (segments + 1) + column);
    positions.push(point.x, point.y, point.z); uvs.push(column / segments, row / (rows.length - 1));
  }
  for (let row = 0; row < rows.length - 1; row++) for (let column = 0; column < segments; column++) {
    const a = row * (segments + 1) + column, b = a + 1, c = a + segments + 1, d = c + 1;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A tube swept along `centers`: its cross-section an ellipse, `out` deep along `normals[i]` (the side facing out) and
 * `wide` across, both scaled per ring by `size(i)`. Closed loops join their ends. uv: u along, v round (v = 0.5 faces
 * out), or swapped.
 */
export function sweep(centers: THREE.Vector3[], normals: THREE.Vector3[], wide: number, out: number, sides: number, options: { closed?: boolean; size?: (i: number, around: number) => number; swapUv?: boolean } = {}): THREE.BufferGeometry {
  const n = centers.length, rings = options.closed ? n + 1 : n;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const k = i % n;
    const prev = options.closed ? centers[(k - 1 + n) % n] : centers[Math.max(0, k - 1)], next = options.closed ? centers[(k + 1) % n] : centers[Math.min(n - 1, k + 1)];
    tangent.subVectors(next, prev).normalize();
    normal.copy(normals[k]).addScaledVector(tangent, -normals[k].dot(tangent)).normalize();
    binormal.crossVectors(tangent, normal);
    for (let j = 0; j <= sides; j++) {
      const around = j / sides, theta = (around - 0.5) * Math.PI * 2, scale = options.size ? options.size(k, around) : 1;
      positions.push(centers[k].x + (normal.x * Math.cos(theta) * out + binormal.x * Math.sin(theta) * wide) * scale,
        centers[k].y + (normal.y * Math.cos(theta) * out + binormal.y * Math.sin(theta) * wide) * scale,
        centers[k].z + (normal.z * Math.cos(theta) * out + binormal.z * Math.sin(theta) * wide) * scale);
      const along = i / (rings - 1);
      if (options.swapUv) uvs.push(around, along); else uvs.push(along, around);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < sides; j++) {
    const a = i * (sides + 1) + j, b = a + 1, c = a + sides + 1, d = c + 1;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Points along a Catmull-Rom curve through `points`, `steps` per span. */
export function spline(points: THREE.Vector3[], steps: number): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return curve.getPoints((points.length - 1) * steps);
}

/** A box with softly rounded edges and corners (`round` 0 sharp … 1 a pillow), for leather goods. */
export function roundedBox(width: number, height: number, depth: number, round = 0.35): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, 20, 14), p = sphere.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const reach = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
    v.multiplyScalar(THREE.MathUtils.lerp(1 / reach, 1, round));
    p.setXYZ(i, v.x * width / 2, v.y * height / 2, v.z * depth / 2);
  }
  sphere.computeVertexNormals();
  return sphere;
}

