import * as THREE from 'three';
import { smoothNormals } from '../render/shapes.js';
import { PropModelKit, PALETTE as C, SURFACE, type XYZ } from './prop-model-kit.js';
import { angleDelta } from '../util/math.js';

const SIDES = 64;
const RINGS = 16;

/** A continuous, thick trunk: the lower edge rises into an arch, leaving the rim intact above it. */
function trunkPoint(angle: number, t: number, inside: boolean): THREE.Vector3 {
  const front = Math.abs(angleDelta(0, angle));
  const bottom = front < 0.67 ? 1.9 * Math.sqrt(1 - (front / 0.67) ** 2) : -0.12;
  const top = 3.1 + Math.sin(angle * 5 + 1) * 0.16 + Math.sin(angle * 13) * 0.08 + Math.sin(angle) * 0.19;
  const y = bottom + (top - bottom) * t;
  const flare = Math.exp(-Math.max(0, y) / 0.55);
  const bark = Math.sin(angle * 11 + Math.sin(y * 1.6) * 0.45) * 0.075 + Math.sin(angle * 23 - y * 0.7) * 0.025;
  const radius = 1.44 + flare * (0.62 + Math.max(0, Math.cos(angle * 7)) * 0.25) + bark
    - (inside ? 0.43 + flare * 0.47 : 0);
  return new THREE.Vector3(Math.sin(angle) * radius + Math.sin(y * 0.9) * 0.17, y,
    Math.cos(angle) * radius + Math.sin(y * 1.1) * 0.08);
}

function elderShell(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [];
  const bark = new THREE.Color('#715238'), interior = new THREE.Color('#302a21'), cut = new THREE.Color('#aa8550'), moss = new THREE.Color('#4b5830');
  const tint = new THREE.Color();
  const append = (point: THREE.Vector3, angle: number, inside: boolean, endgrain: boolean): void => {
    positions.push(point.x, point.y, point.z);
    const groove = 0.78 + Math.sin(angle * 11 + Math.sin(point.y * 1.6) * 0.45) * 0.19;
    tint.copy(endgrain ? cut : inside ? interior : bark).multiplyScalar(endgrain ? 0.9 + Math.sin(angle * 31) * 0.08 : groove);
    if (!endgrain && !inside) tint.lerp(moss, Math.exp(-Math.max(0, point.y) / 0.5) * 0.55);
    colors.push(tint.r, tint.g, tint.b);
  };
  const section = Array.from({ length: (RINGS + 1) * 2 }, (_, i) => ({
    inside: i > RINGS, t: i <= RINGS ? i / RINGS : (2 * RINGS + 1 - i) / RINGS,
  }));
  for (let i = 0; i < SIDES; i++) for (let j = 0; j < section.length; j++) {
    const a = i / SIDES * Math.PI * 2, b = (i + 1) / SIDES * Math.PI * 2;
    const s = section[j], next = section[(j + 1) % section.length], cutFace = s.inside !== next.inside;
    const p = trunkPoint(a, s.t, s.inside), q = trunkPoint(b, s.t, s.inside);
    const r = trunkPoint(a, next.t, next.inside), u = trunkPoint(b, next.t, next.inside);
    // The outside faces away from the trunk; the inside faces into the hollow.
    for (const [point, angle] of [[p, a], [q, b], [r, a], [q, b], [u, b], [r, a]] as const) append(point, angle, s.inside, cutFace);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return smoothNormals(geometry, 1.1);
}

export function hollowElder(kit: PropModelKit): void {
  kit.add(elderShell(), null);
  kit.oval([1.36, 0.04, 1.36], [0, 0, 0], '#18251b');
  // Broken grooves follow the actual fluted surface, with short forks around the arch and knots.
  for (let i = 0; i < 25; i++) {
    const a = i / 25 * Math.PI * 2, points: XYZ[] = [];
    for (let j = 0; j < 6; j++) {
      const t = 0.08 + j * 0.16, p = trunkPoint(a + Math.sin(t * 4 + i) * 0.018, t, false);
      points.push([p.x + Math.sin(a) * 0.007, p.y, p.z + Math.cos(a) * 0.007]);
    }
    kit.curve(points, 0.014, i % 2 ? '#3e3327' : '#9b754a');
  }
  for (let i = 0; i < 7; i++) {
    const a = 0.88 + i * 0.73, x = Math.sin(a), z = Math.cos(a);
    const points: XYZ[] = [[x * 1.63, 0.58, z * 1.63], [x * 2, 0.2, z * 2],
      [x * 2.45 + Math.sin(i) * 0.15, 0.06, z * 2.45], [x * 2.95, -0.09, z * 2.95]];
    kit.curve(points, 0.14, i % 2 ? '#685032' : '#4f402a');
  }
  // A snapped branch and its pale exposed end interrupt the silhouette.
  kit.curve([[-1.12, 1.7, -0.35], [-1.55, 2.13, -0.42], [-1.93, 2.5, -0.6]], 0.23, C.wood);
  kit.oval([0.24, 0.085, 0.23], [-1.93, 2.52, -0.6], C.endgrain, SURFACE.wood, [0, 0, -0.7]);
  for (let i = 0; i < 5; i++) {
    const x = 1.38 + Math.sin(i) * 0.15, y = 0.5 + i * 0.43, z = -0.15 + Math.cos(i * 2) * 0.45;
    const size = 0.48 - i * 0.035;
    kit.oval([size, 0.085, size * 0.75], [x, y, z], '#c2a87b', SURFACE.wood);
    kit.oval([size * 0.96, 0.1, size * 0.71], [x, y + 0.06, z], i % 2 ? '#9a6439' : '#9e4730', SURFACE.wood);
  }
}
