import * as THREE from 'three';
import { mergeGeometries } from '../render/shapes.js';
import { flatten } from '../render/flat-geometry.js';

/** A small crow silhouette: a tapered body, beak, fan tail and separate fingered wings. */
export function crowGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (source: THREE.BufferGeometry, wing = 0): void => {
    const flat = flatten(source);
    flat.deleteAttribute('uv');
    flat.setAttribute('wing', new THREE.Float32BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(wing), 1));
    parts.push(flat);
  };
  add(new THREE.SphereGeometry(1, 8, 5).scale(0.105, 0.085, 0.28));
  add(new THREE.SphereGeometry(1, 7, 4).scale(0.082, 0.074, 0.09).translate(0, 0.035, 0.26));
  add(new THREE.ConeGeometry(0.044, 0.15, 5).rotateX(Math.PI / 2).translate(0, 0.024, 0.37));
  const polygon = (outline: readonly (readonly [number, number])[], wing: number): void => {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
    const geometry = new THREE.ShapeGeometry(shape);
    // Shape XY becomes XZ; the leading edge catches a little of the moon.
    geometry.rotateX(Math.PI / 2);
    add(geometry, wing);
  };
  polygon([[-0.07, -0.2], [-0.14, -0.48], [-0.1, -0.51], [0, -0.53], [0.1, -0.51], [0.14, -0.48], [0.07, -0.2]], 0);
  const wing: readonly (readonly [number, number])[] = [
    [0.075, -0.13], [0.32, -0.2], [0.57, -0.12], [0.86, 0.02],
    [0.66, 0], [0.84, 0.09], [0.63, 0.06], [0.78, 0.17],
    [0.57, 0.11], [0.66, 0.23], [0.46, 0.17], [0.5, 0.28], [0.24, 0.17], [0.075, 0.14],
  ];
  for (const side of [-1, 1]) polygon(wing.map(([x, z]) => [x * side, z] as const), side);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}
