import * as THREE from 'three';
import { flatPaint } from './flat-geometry.js';

/** A solid chamfered box: 44 triangles, with broad flat faces and narrow edges that catch the light. */
export function beveledBox(width = 1, height = 1, depth = 1, bevel = 0.045): THREE.BufferGeometry {
  const half = [width / 2, height / 2, depth / 2], b = Math.min(bevel, ...half.map(v => v * 0.35));
  const inner = half.map(v => v - b), positions: number[] = [];
  const cross = new THREE.Vector3(), edge = new THREE.Vector3(), center = new THREE.Vector3();
  const face = (points: number[][]): void => {
    center.set(0, 0, 0); points.forEach(p => center.add(new THREE.Vector3(...p)));
    cross.set(...points[1] as [number, number, number]).sub(new THREE.Vector3(...points[0]));
    edge.set(...points[2] as [number, number, number]).sub(new THREE.Vector3(...points[0]));
    if (cross.cross(edge).dot(center) < 0) points.reverse();
    for (let i = 1; i < points.length - 1; i++) positions.push(...points[0], ...points[i], ...points[i + 1]);
  };
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
    const a = (axis + 1) % 3, c = (axis + 2) % 3;
    face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const p = [0, 0, 0]; p[axis] = half[axis] * sign; p[a] = inner[a] * u; p[c] = inner[c] * v; return p;
    }));
  }
  for (let axis = 0; axis < 3; axis++) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    face([[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([end, side]) => {
      const p = [0, 0, 0]; p[axis] = inner[axis] * end;
      p[u] = (side ? inner[u] : half[u]) * a; p[v] = (side ? half[v] : inner[v]) * b; return p;
    }));
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    face([[half[0] * x, inner[1] * y, inner[2] * z], [inner[0] * x, half[1] * y, inner[2] * z], [inner[0] * x, inner[1] * y, half[2] * z]]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals(); return geometry;
}

/** Broad, five-lobed gourd leaf with a cupped blade and a raised central fold. Stem at the origin, tip along +z. */
export function gourdLeaf(length = 1, width = 0.75): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const rings = 4, sides = 30, dark = new THREE.Color('#31472a'), light = new THREE.Color('#657c3c'), color = new THREE.Color();
  for (let ring = 0; ring <= rings; ring++) for (let i = 0; i <= sides; i++) {
    const a = i / sides * Math.PI * 2, t = ring / rings, lobes = 0.82 + 0.18 * Math.cos(a * 5 + Math.PI / 2);
    const x = Math.cos(a) * width * 0.5 * lobes * t, z = length * (0.46 + Math.sin(a) * lobes * t * 0.52);
    const y = length * (0.035 + Math.sin(z / length * Math.PI) * 0.09 - Math.pow(t, 3) * 0.03) + Math.abs(x) * 0.12;
    positions.push(x, y, z);
    const vein = Math.pow(Math.max(0, Math.cos(a * 5 + Math.PI / 2)), 14) * (1 - t * 0.45);
    color.copy(dark).lerp(light, 0.2 + (1 - t) * 0.35 + vein * 0.35); color.toArray(colors, colors.length);
    if (ring < rings && i < sides) { const p = ring * (sides + 1) + i, q = p + sides + 1; indices.push(p, p + 1, q, p + 1, q + 1, q); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/** Paint a rigid part for the shared vertex-colour model batches. Consumes the source geometry. */
export function modelPart(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  return flatPaint(geometry, new THREE.Color(color));
}
