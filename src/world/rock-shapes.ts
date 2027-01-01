import * as THREE from 'three';
import { indexed, mergeGeometries, smoothNormals } from '../render/shapes.js';
import { flatten } from '../render/flat-geometry.js';
import { Random } from '../util/random.js';
import { bakeOcclusion, OccluderBox, type OcclusionPart } from './prop-occlusion.js';

/** Weathered stone and the moss it grows (the moss itself is drawn in the shader, by how a face turns up). */
const STONE = new THREE.Color(0.27, 0.25, 0.22);
const DAMP = new THREE.Color(0.15, 0.15, 0.14);
const LICHEN = new THREE.Color(0.42, 0.38, 0.24);

/**
 * One chiselled stone, about a metre across, its foot at y 0: an ellipsoid cut by a handful of planes into flat faces
 * with crisp edges (a frost-split field stone, not a blob), its foot cut flat where it sits in the earth, faint
 * ledges where its layers weathered back, and a little wear so no face is glass. Vertex colours: each face its own
 * tone of stone, darker and damp low down and in streaks down its sides, a fleck of lichen here and there.
 */
export function chiselledRock(seed: number, detail = 2, flat = 0, weld = true): THREE.BufferGeometry {
  const random = new Random(seed * 7919 + 13);
  const source = new THREE.IcosahedronGeometry(1, detail), positions = source.getAttribute('position');
  const stretch = new THREE.Vector3(random.range(0.85, 1.2), random.range(0.62, 0.9) * (1 - flat * 0.6), random.range(0.8, 1.1));
  // The cuts: a few steep sides and slanted shoulders, one or two near the top; the foot cut level into the earth.
  const cuts = Array.from({ length: random.int(7, 11) }, (_, i) => {
    const up = i < 2 ? random.range(0.55, 0.95) : random.range(-0.25, 0.5);
    const angle = random.range(0, Math.PI * 2), side = Math.sqrt(Math.max(0, 1 - up * up));
    return { normal: new THREE.Vector3(Math.cos(angle) * side, up, Math.sin(angle) * side), at: random.range(0.62, 0.86) };
  });
  const ledges = random.range(9, 15), ledgePhase = random.range(0, 6);
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).normalize().multiply(stretch);
    for (const cut of cuts) {
      const over = point.dot(cut.normal) - cut.at * (cut.normal.y > 0.5 ? stretch.y : 1);
      if (over > 0) point.addScaledVector(cut.normal, -over);
    }
    // Its layers: thin ledges where the softer bands weathered back.
    const band = Math.sin(point.y * ledges * Math.PI + ledgePhase);
    point.x *= 1 - Math.max(0, band) ** 6 * 0.035; point.z *= 1 - Math.max(0, band) ** 6 * 0.035;
    // The foot, cut level a little below the middle.
    const foot = -stretch.y * 0.42;
    if (point.y < foot) point.y = foot + (point.y - foot) * 0.15;
    positions.setXYZ(i, point.x, point.y - foot, point.z);
  }
  const flatShaded = flatten(source);
  flatShaded.deleteAttribute('normal'); flatShaded.deleteAttribute('uv');
  // Continuous normals keep the snow line smooth across the cut faces.
  const smooth = smoothNormals(flatShaded, Math.PI);
  const p = smooth.getAttribute('position'), n = smooth.getAttribute('normal'), colors = new Float32Array(p.count * 3), color = new THREE.Color();
  const top = Math.max(...Array.from({ length: p.count }, (_, i) => p.getY(i)));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), height = y / Math.max(0.01, top);
    // Each face its own tone (from which way it faces), darker low down and damp in streaks running down the sides.
    const face = 0.86 + Math.sin(n.getX(i) * 5.1 + n.getZ(i) * 3.7 + seed) * 0.08 + n.getY(i) * 0.06;
    const streak = Math.max(0, Math.sin(Math.atan2(z, x) * 7 + seed * 3)) ** 4 * (1 - height) * 0.7;
    color.copy(STONE).multiplyScalar(face * (0.72 + height * 0.3)).lerp(DAMP, streak);
    const fleck = Math.sin(x * 23.1 + seed) * Math.sin(z * 19.7 - seed) * Math.sin(y * 17.3);
    if (fleck > 0.82) color.lerp(LICHEN, 0.55);
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
  }
  smooth.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // (Unwelded when it is a part of something larger, which welds it all at once.)
  return weld ? indexed(smooth) : smooth;
}

/**
 * A rocky outcrop of `sx` × `sy` × `sz` metres, its foot at y 0: a tall main stone, tilted; two or three smaller ones
 * leaning on it; a flat slab at its foot; and scree round it. Laid out from `seed`, so each outcrop is its own.
 */
export function rockFormation(seed: number, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const random = new Random(seed * 104729 + 7), parts: THREE.BufferGeometry[] = [], stones: OcclusionPart[] = [];
  const place = (geometry: THREE.BufferGeometry, scale: THREE.Vector3, x: number, y: number, z: number, yaw: number, tiltX: number, tiltZ: number): void => {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, yaw, tiltZ, 'YXZ')), scale);
    geometry.computeBoundingBox();
    // (Each stone shades the ones it leans on and the slab at its foot: see bakeOcclusion.)
    stones.push({ geometry, box: OccluderBox.fromLocal(geometry.boundingBox!, matrix), receive: true });
    geometry.applyMatrix4(matrix);
    parts.push(geometry);
  };
  // The main stone.
  place(chiselledRock(seed, 3, 0, false), new THREE.Vector3(sx * 0.62, sy * 1.05, sz * 0.6), 0, -0.05, 0, random.range(0, 6.28), random.range(-0.12, 0.12), random.range(-0.15, 0.15));
  // Stones leaning on it.
  const leaners = random.int(2, 4);
  for (let i = 0; i < leaners; i++) {
    const angle = random.range(0, Math.PI * 2), out = random.range(0.48, 0.66), size = random.range(0.45, 0.72);
    place(chiselledRock(seed + 11 + i, 2, 0, false), new THREE.Vector3(sx * size * 0.58, sy * size * 0.8, sz * size * 0.58),
      Math.cos(angle) * sx * out, -0.06, Math.sin(angle) * sz * out, random.range(0, 6.28), Math.sin(angle) * -0.28, Math.cos(angle) * 0.28);
  }
  // A flat slab at its foot.
  const slabAngle = random.range(0, Math.PI * 2);
  place(chiselledRock(seed + 23, 2, 1, false), new THREE.Vector3(sx * 0.42, sy * 0.3, sz * 0.38), Math.cos(slabAngle) * sx * 0.55, -0.08, Math.sin(slabAngle) * sz * 0.55,
    random.range(0, 6.28), random.range(-0.06, 0.06), random.range(-0.06, 0.06));
  // Scree.
  const scree = random.int(6, 11);
  for (let i = 0; i < scree; i++) {
    const angle = random.range(0, Math.PI * 2), out = random.range(0.6, 1.0), size = random.range(0.07, 0.2);
    place(chiselledRock(seed + 41 + i, 1, 0, false), new THREE.Vector3(size, size * random.range(0.5, 0.9), size), Math.cos(angle) * sx * out, -0.03,
      Math.sin(angle) * sz * out, random.range(0, 6.28), random.range(-0.3, 0.3), random.range(-0.3, 0.3));
  }
  bakeOcclusion(stones);
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return indexed(merged);
}
