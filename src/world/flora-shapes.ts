import * as THREE from 'three';
import { bezier, indexed, mergeGeometries } from '../render/shapes.js';
import { Random } from '../util/random.js';

/**
 * Plant and floor-litter shapes for the forest's set dressing, each at unit scale. Every geometry carries a vertex
 * `color`, a `sway` (0 rooted … 1 free tip, for the breeze) and a `uv`; shapes that are cut out in the shader (fern
 * leaflets) use the uv for it. Normals lean upward so plants take light softly, like the ground they grow from.
 */

/**
 * How a plant is seated on uneven ground (metres above its foot, at its own scale): every part lower than `full`
 * follows the ground under itself, not the ground under the plant's middle, easing back to the plant's own shape by
 * `none`. So a fern's or a leaf rosette's resting tips lie on the soil of a slope instead of floating over it downhill
 * and sinking into it uphill, while its stalks and heart keep their shape. (Applied in `FloraView`'s vertex shader.)
 */
export const SEATING = { full: 0.04, none: 0.3 } as const;

interface Builder { positions: number[]; normals: number[]; colors: number[]; sways: number[]; uvs: number[]; indices: number[] }

const builder = (): Builder => ({ positions: [], normals: [], colors: [], sways: [], uvs: [], indices: [] });

function vertex(b: Builder, x: number, y: number, z: number, nx: number, ny: number, nz: number, color: THREE.Color, sway: number, u: number, v: number): number {
  b.positions.push(x, y, z); b.normals.push(nx, ny, nz); b.colors.push(color.r, color.g, color.b); b.sways.push(sway); b.uvs.push(u, v);
  return b.positions.length / 3 - 1;
}

function finish(b: Builder): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
  geometry.setAttribute('sway', new THREE.Float32BufferAttribute(b.sways, 1));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geometry.setIndex(b.indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** A ribbon along a spine: `point(t)` gives the spine and `width(t)` its half width, across `across` (unit, horizontal). */
function ribbon(b: Builder, segments: number, point: (t: number, out: THREE.Vector3) => void, width: (t: number) => number,
  across: THREE.Vector3, color: (t: number, out: THREE.Color) => void, swayScale = 1): void {
  const p = new THREE.Vector3(), next = new THREE.Vector3(), tangent = new THREE.Vector3(), normal = new THREE.Vector3(), c = new THREE.Color();
  const start = b.positions.length / 3, flipped: boolean[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    point(t, p); point(Math.min(1, t + 0.02), next);
    tangent.copy(next).sub(p).normalize();
    normal.crossVectors(across, tangent).normalize();
    flipped.push(normal.y < 0);
    if (normal.y < 0) normal.negate();
    // Lean the normal upward: soft, ground-like light.
    normal.lerp(new THREE.Vector3(0, 1, 0), 0.55).normalize();
    color(t, c);
    const w = width(t);
    vertex(b, p.x - across.x * w, p.y - across.y * w, p.z - across.z * w, normal.x, normal.y, normal.z, c, t * swayScale, t, 0);
    vertex(b, p.x + across.x * w, p.y + across.y * w, p.z + across.z * w, normal.x, normal.y, normal.z, c, t * swayScale, t, 1);
  }
  // Each segment wound the way its normal faces (up): seen from above, a face wound the other way is a back face, and a
  // double-sided material shades it with its normal turned to the ground.
  for (let i = 0; i < segments; i++) {
    const a = start + i * 2;
    if (flipped[i]) b.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else b.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

/** A fern: arching fronds round a crown, cut into leaflets by the shader. About a metre across at scale 1. */
export function fernGeometry(seed = 3): THREE.BufferGeometry {
  const b = builder(), random = new Random(seed), base = new THREE.Color(0.06, 0.15, 0.045), tip = new THREE.Color(0.16, 0.31, 0.075);
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const yaw = f / fronds * Math.PI * 2 + random.range(-0.22, 0.22), lift = random.range(0.5, 1.0), length = random.range(0.72, 1.08);
    const dx = Math.sin(yaw), dz = Math.cos(yaw), across = new THREE.Vector3(Math.cos(yaw), random.range(-0.15, 0.15), -Math.sin(yaw)).normalize();
    // Up from the crown, arching over and drooping at the tip; widest a third of the way out.
    ribbon(b, 12, (t, out) => out.set(dx * t * length * 0.95, (Math.sin(t * Math.PI * 0.78) * lift - t * t * 0.25) * length * 0.75, dz * t * length * 0.95),
      t => 0.14 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02 + 0.03)), 0.65) * length, across, (t, out) => out.copy(base).lerp(tip, Math.pow(t, 0.8)));
  }
  return finish(b);
}

const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);

/**
 * A round stalk along `points`, `sides` round, its radius at each point from `radius(t)` (rings carried along by
 * parallel transport, so it never twists). Its uv is (0, 0.5): no leaf veins or worn rim on it.
 */
function stalk(b: Builder, points: readonly THREE.Vector3[], radius: (t: number) => number, color: (t: number, out: THREE.Color) => void,
  sway: (t: number) => number, sides = 5): void {
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3(), dir = new THREE.Vector3(), c = new THREE.Color();
  const start = b.positions.length / 3, rings = points.length;
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    tangent.subVectors(points[Math.min(rings - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    if (i === 0) normal.crossVectors(tangent, Math.abs(tangent.y) < 0.9 ? UP : SIDE).normalize();
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    binormal.crossVectors(tangent, normal);
    color(t, c);
    const r = radius(t), p = points[i];
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2;
      dir.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a));
      vertex(b, p.x + dir.x * r, p.y + dir.y * r, p.z + dir.z * r, dir.x, dir.y, dir.z, c, sway(t), 0, 0.5);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < sides; j++) {
    const a = start + i * (sides + 1) + j, d = a + sides + 1;
    // Wound outward like its normals (a double-sided material flips the normal of a face seen from behind).
    b.indices.push(a, a + 1, d, a + 1, d + 1, d);
  }
}

/** One broad leaf's blade: where it starts (its stalk's top), which way, how long and wide, and how it lies. */
interface Blade { base: THREE.Vector3; yaw: number; length: number; width: number; tip: number; rise: number; fold: number; lobes: number; tone: number }

/**
 * A heart-shaped blade from the top of its stalk: the two round lobes either side of the stalk curl back past it, the
 * blade arches up and over along its midrib (a curve through `rise`) to its tip at height `tip` (on the ground for an
 * old leaf), folded up along the midrib and cupped at the rim. The uv runs along (x) and across (y) it for its veins.
 */
function blade(b: Builder, leaf: Blade, dark: THREE.Color, light: THREE.Color): void {
  const along = 9, across = 6, c = new THREE.Color(), start = b.positions.length / 3;
  const fx = Math.sin(leaf.yaw), fz = Math.cos(leaf.yaw), rx = Math.cos(leaf.yaw), rz = -Math.sin(leaf.yaw);
  // The midrib in its own upright plane: out along the ground (s) and up (y), so its length stays near `length`.
  const drop = leaf.base.y - leaf.tip, reach = Math.sqrt(Math.max(0.05, leaf.length * leaf.length - drop * drop)) * 0.94;
  for (let i = 0; i <= along; i++) {
    const u = i / along, w = 1 - u;
    const s = 2 * w * u * reach * 0.38 + u * u * reach, y = w * w * leaf.base.y + 2 * w * u * (leaf.base.y + leaf.length * leaf.rise) + u * u * leaf.tip;
    // A heart: broad and round at the base, broadest a third of the way out, drawn to a point at the tip.
    const half = leaf.width * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.2 + u * 0.8)), 0.72) * (1 - u * 0.12);
    for (let j = 0; j <= across; j++) {
      const v = j / across * 2 - 1, side = v * half;
      // The lobes curl back past the stalk (the heart's notch), the rim cups up, the halves fold up off the midrib.
      const back = leaf.lobes * leaf.length * v * v * Math.pow(w, 5);
      const lift = Math.abs(v) * leaf.fold * leaf.length * (1 - u * 0.5) + v * v * v * v * 0.03 * leaf.length;
      c.copy(dark).lerp(light, (0.3 + 0.7 * (1 - Math.abs(v)) * (0.55 + u * 0.45)) * leaf.tone);
      vertex(b, leaf.base.x + fx * (s - back) + rx * side, Math.max(0.006, y + lift), leaf.base.z + fz * (s - back) + rz * side, 0, 1, 0, c,
        0.45 + 0.4 * u * (leaf.tip > 0.08 ? 1 : 1 - u * 0.6), u, v * 0.5 + 0.5);
    }
  }
  const row = across + 1;
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
    const a = start + i * row + j, d = a + row;
    b.indices.push(a, d, a + 1, a + 1, d, d + 1);
  }
}

/**
 * A clump of broad leaves, like hosta or burdock, grounded: every leaf on its own round stalk rising from one crown in
 * the soil, the young ones standing up in the middle, the old ones arching out and laying their tips on the ground
 * round it (on thin flat stalks no one could see, the blades read as leaves floating over the grass). About a metre
 * across and half a metre tall at scale 1: up out of the grass carpet.
 */
export function broadLeafGeometry(seed = 5): THREE.BufferGeometry {
  const stalks = builder(), blades = builder(), random = new Random(seed);
  const dark = new THREE.Color(0.035, 0.095, 0.035), light = new THREE.Color(0.085, 0.2, 0.06);
  const stalkLow = new THREE.Color(0.11, 0.13, 0.06), stalkHigh = new THREE.Color(0.1, 0.2, 0.07);
  const outer = 6, inner = 3, turn = random.range(0, Math.PI * 2);
  for (let l = 0; l < outer + inner; l++) {
    const young = l >= outer;
    const yaw = young ? turn + (l - outer + 0.5) / inner * Math.PI * 2 + random.range(-0.4, 0.4) : turn + l / outer * Math.PI * 2 + random.range(-0.28, 0.28);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    // The stalk: up out of the crown and bending outward at the top, where the blade starts.
    const height = young ? random.range(0.3, 0.42) : random.range(0.14, 0.24), out = young ? random.range(0.03, 0.07) : random.range(0.11, 0.2);
    const root = new THREE.Vector3(random.range(-0.025, 0.025), -0.03, random.range(-0.025, 0.025));
    const top = new THREE.Vector3(root.x + fx * out, height, root.z + fz * out);
    const bend = new THREE.Vector3(root.x + fx * out * 0.15, height * 0.85, root.z + fz * out * 0.15);
    const thick = young ? random.range(0.009, 0.012) : random.range(0.012, 0.016);
    stalk(stalks, bezier(root, bend, top, 5), t => thick * (1.25 - t * 0.4), (t, o) => o.copy(stalkLow).lerp(stalkHigh, t), t => t * 0.5);
    const length = young ? random.range(0.3, 0.4) : random.range(0.44, 0.62);
    blade(blades, {
      base: top, yaw, length, width: length * random.range(0.66, 0.8),
      // Old leaves lay their tips on the ground; young ones hold theirs up.
      tip: young ? height * random.range(0.6, 0.85) : random.range(0.01, 0.04), rise: young ? random.range(0.32, 0.45) : random.range(0.16, 0.26),
      fold: random.range(0.08, 0.15), lobes: random.range(0.08, 0.14), tone: young ? random.range(1.05, 1.2) : random.range(0.78, 1),
    }, dark, light);
  }
  const stalkGeometry = finish(stalks), bladeGeometry = finish(blades);
  // Smooth normals over the curved blades, leaned up a little so they take light softly.
  bladeGeometry.computeVertexNormals();
  const normals = bladeGeometry.getAttribute('normal'), n = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    n.fromBufferAttribute(normals, i); if (n.y < 0) n.negate();
    n.lerp(UP, 0.25).normalize(); normals.setXYZ(i, n.x, n.y, n.z);
  }
  const parts = [stalkGeometry.toNonIndexed(), bladeGeometry.toNonIndexed()];
  stalkGeometry.dispose(); bladeGeometry.dispose();
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return indexed(merged);
}

function lathe(b: Builder, profile: [number, number][], segments: number, color: (y: number, out: THREE.Color) => void, sway: (y: number) => number, capMark = 0): void {
  const start = b.positions.length / 3, c = new THREE.Color();
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    profile.forEach(([r, y], j) => {
      const [pr, py] = profile[Math.max(0, j - 1)], [nr, ny] = profile[Math.min(profile.length - 1, j + 1)];
      // Normal from the profile's slope, turned round the axis.
      const tx = nr - pr, ty = ny - py, length = Math.hypot(tx, ty) || 1;
      color(y, c);
      vertex(b, r * sa, y, r * ca, (ty / length) * sa, -tx / length, (ty / length) * ca, c, sway(y), capMark, j / (profile.length - 1));
    });
  }
  const rows = profile.length;
  for (let i = 0; i < segments; i++) for (let j = 0; j < rows - 1; j++) {
    const a = start + i * rows + j, d = start + (i + 1) * rows + j;
    b.indices.push(a, d, a + 1, a + 1, d, d + 1);
  }
}

/**
 * A toadstool with a younger one leaning off its foot: a pale stalk swelling to a bulb in the ground, a drooping ring
 * (skirt) under a broad red-brown cap whose rim curls under over the gills (the shader dots it with pale warts);
 * the young one's cap still round. About 0.5 m tall at scale 1.
 */
export function toadstoolGeometry(): THREE.BufferGeometry {
  const stalkColor = new THREE.Color(0.78, 0.72, 0.6), stalkFoot = new THREE.Color(0.55, 0.47, 0.36), skirt = new THREE.Color(0.82, 0.77, 0.66);
  const gills = new THREE.Color(0.5, 0.4, 0.3), cap = new THREE.Color(0.5, 0.13, 0.06), capTop = new THREE.Color(0.62, 0.2, 0.08);
  const stalkTone = (y: number, o: THREE.Color): THREE.Color => o.copy(stalkFoot).lerp(stalkColor, Math.min(1, y / 0.12));
  const capTone = (low: number, span: number) => (y: number, o: THREE.Color): THREE.Color => (y < low ? o.copy(gills) : o.copy(cap).lerp(capTop, (y - low) / span));
  const grown = builder(), young = builder();
  lathe(grown, [[0, -0.02], [0.085, -0.02], [0.092, 0.025], [0.07, 0.075], [0.06, 0.2], [0.057, 0.31], [0.058, 0.39], [0, 0.39]], 10, stalkTone, y => y * 0.6);
  // The ring: a thin skirt hanging from high on the stalk.
  lathe(grown, [[0.058, 0.32], [0.075, 0.305], [0.09, 0.28], [0.087, 0.274], [0.064, 0.3], [0.056, 0.315]], 12, (_y, o) => o.copy(skirt), () => 0.4);
  lathe(grown, [[0.055, 0.365], [0.2, 0.345], [0.255, 0.35], [0.275, 0.37], [0.27, 0.395], [0.24, 0.44], [0.17, 0.495], [0.08, 0.525], [0, 0.532]], 16, capTone(0.36, 0.17), () => 0.25, 1);
  // The young one: shorter, its cap still a rounded dome over the gills, leaning out.
  lathe(young, [[0, -0.02], [0.06, -0.02], [0.066, 0.02], [0.048, 0.06], [0.042, 0.17], [0.044, 0.2], [0, 0.2]], 8, stalkTone, y => y * 0.6);
  lathe(young, [[0.04, 0.18], [0.13, 0.17], [0.16, 0.2], [0.155, 0.25], [0.12, 0.3], [0.06, 0.325], [0, 0.33]], 12, capTone(0.185, 0.14), () => 0.3, 1);
  const youngGeometry = finish(young).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0.17, 0, 0.07),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0.6, -0.3)), new THREE.Vector3(0.62, 0.62, 0.62)));
  const parts = [finish(grown).toNonIndexed(), youngGeometry.toNonIndexed()];
  youngGeometry.dispose();
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return merged;
}

/** A hanging bell (unit size, its stalk at the origin, opening down -y): narrow at the top, its rim flared and scalloped. */
function bellGeometry(): THREE.BufferGeometry {
  const bell = new THREE.LatheGeometry([[0.002, 0], [0.014, -0.008], [0.018, -0.027], [0.028, -0.041]].map(p => new THREE.Vector2(...p)), 10);
  const p = bell.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Five petal tips round the rim, curled out.
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), rim = Math.max(0, (-y - 0.025) / 0.016), wave = 1 + Math.cos(a * 5) * 0.16 * rim;
    p.setXYZ(i, p.getX(i) * wave, y - Math.cos(a * 5) * 0.004 * rim, p.getZ(i) * wave);
  }
  bell.computeVertexNormals();
  return bell;
}

/**
 * A clump of nodding bell flowers, like bluebells: arching stems with their bells hanging along one side of the top,
 * smaller toward the tip, over a rosette of strap leaves lying out from the foot (no stem stands bare). About 0.45 m
 * tall at scale 1.
 */
export function flowerGeometry(seed = 11, petal = new THREE.Color(0.42, 0.24, 0.78)): THREE.BufferGeometry {
  const b = builder(), random = new Random(seed), stem = new THREE.Color(0.08, 0.18, 0.06), leaf = new THREE.Color(0.06, 0.16, 0.05), leafTip = new THREE.Color(0.11, 0.24, 0.07);
  const parts: THREE.BufferGeometry[] = [], shape = bellGeometry(), place = new THREE.Matrix4(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3();
  const rim = new THREE.Color(0.55, 0.43, 0.72);
  // Strap leaves from the foot, arching out and down to the ground.
  for (let l = 0; l < 6; l++) {
    const yaw = l / 6 * Math.PI * 2 + random.range(-0.4, 0.4), length = random.range(0.18, 0.28), rise = random.range(0.07, 0.12);
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    ribbon(b, 5, (t, o) => o.set(dx * t * length, Math.sin(t * Math.PI * 0.85) * rise + 0.004, dz * t * length), t => 0.011 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)) + 0.002,
      new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), (t, o) => o.copy(leaf).lerp(leafTip, t), 0.7);
  }
  for (let s = 0; s < 4; s++) {
    const yaw = s / 4 * Math.PI * 2 + random.range(-0.5, 0.5), height = random.range(0.32, 0.46), over = random.range(0.06, 0.11);
    const dx = Math.sin(yaw), dz = Math.cos(yaw), root = new THREE.Vector3(dx * 0.02, -0.02, dz * 0.02);
    // Straight up, then bowing over at the top toward the side the bells hang on.
    const top = new THREE.Vector3(dx * (0.04 + over), height, dz * (0.04 + over)), pull = new THREE.Vector3(dx * 0.02, height * 1.12, dz * 0.02);
    const spine = bezier(root, pull, top, 6);
    stalk(b, spine, t => 0.0042 * (1.2 - t * 0.5), (_t, o) => o.copy(stem), t => t, 4);
    const bells = random.int(3, 6);
    for (let k = 0; k < bells; k++) {
      // Along the top third of the stem, each on a short stalk out to the side, opening down and a little out.
      const t = 1 - k * 0.11 - random.range(0, 0.03), i = Math.min(spine.length - 1, Math.floor(t * (spine.length - 1))), f = t * (spine.length - 1) - i;
      const a = spine[Math.max(0, i)], c = spine[Math.min(spine.length - 1, i + 1)];
      at.copy(a).lerp(c, f).add(new THREE.Vector3(dx * 0.012 + random.range(-0.008, 0.008), -0.012, dz * 0.012 + random.range(-0.008, 0.008)));
      const scale = (1 - k * 0.09) * random.range(0.85, 1.1) * 1.15;
      turn.setFromAxisAngle(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), random.range(0.25, 0.55));
      const bell = shape.clone().applyMatrix4(place.compose(at, turn, size.setScalar(scale)));
      const flat = bell.toNonIndexed(); bell.dispose();
      const count = flat.getAttribute('position').count, tint = petal.clone().multiplyScalar(random.range(0.8, 1.15));
      const colors = new Float32Array(count * 3), c3 = new THREE.Color(), uv = flat.getAttribute('uv');
      for (let v = 0; v < count; v++) c3.copy(tint).lerp(rim, (1 - uv.getY(v)) ** 4 * 0.65).toArray(colors, v * 3);
      flat.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      flat.setAttribute('sway', new THREE.Float32BufferAttribute(new Array(count).fill(1), 1));
      parts.push(flat);
    }
  }
  shape.dispose();
  const stems = finish(b);
  parts.unshift(stems.toNonIndexed());
  stems.dispose();
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return merged;
}

/** A fallen leaf lying flat, its outline lobed like an oak's, about 0.18 m long at scale 1 (white: tinted per leaf). */
export function fallenLeafGeometry(): THREE.BufferGeometry {
  const b = builder(), white = new THREE.Color(1, 1, 1), vein = new THREE.Color(0.7, 0.7, 0.7);
  const center = vertex(b, 0, 0.012, 0, 0, 1, 0, vein, 0, 0.5, 0.5);
  const rim = 14;
  for (let i = 0; i <= rim; i++) {
    const a = i / rim * Math.PI * 2, lobe = 1 + 0.18 * Math.cos(a * 5);
    const x = Math.sin(a) * 0.05 * lobe, z = Math.cos(a) * 0.09 * lobe + 0.01, y = 0.004 + Math.abs(Math.sin(a)) * 0.012;
    vertex(b, x, y, z, 0, 1, 0, white, 0, 0.5 + Math.sin(a) * 0.5, 0.5 + Math.cos(a) * 0.5);
    if (i > 0) b.indices.push(center, center + i, center + i + 1);
  }
  return finish(b);
}

/** A small rounded stone, grey-brown. */
export function pebbleGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1).scale(1, 0.55, 0.85);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(count).fill(0).flatMap(() => [0.32, 0.29, 0.25]), 3));
  geometry.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(count), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * A leaf along `point(t)`, `width(t)` its half width across `across`; like `ribbon`, but its sway runs from `base` (how
 * much the stalk sways where it grows) out to `base + reach` at its tip, so it bends with its stalk instead of tearing off.
 */
function leaf(b: Builder, segments: number, point: (t: number, out: THREE.Vector3) => void, width: (t: number) => number,
  across: THREE.Vector3, color: (t: number, out: THREE.Color) => void, base: number, reach: number): void {
  const first = b.positions.length / 3;
  ribbon(b, segments, point, width, across, color, 0);
  // (Two vertices a row, one row per segment step from the stalk out.)
  for (let i = first; i < b.positions.length / 3; i++) b.sways[i] = base + reach * Math.floor((i - first) / 2) / segments;
}

/**
 * A hill of field corn left standing late into October (Oct 12 2026: the opening's legend has the scarecrow "stand
 * guard in the corn"): three dry stalks two metres tall from one spot, each with long ribbon leaves arching out from its
 * nodes (some snapped, hanging down the stalk), a tassel gone to straw and a husked ear. Straw and tan, a little green
 * left low down. About 2 m tall at scale 1; it sways and parts like the other plants (nothing blocks).
 */
export function cornGeometry(seed = 17): THREE.BufferGeometry {
  const b = builder(), random = new Random(seed);
  const stalkLow = new THREE.Color(0.33, 0.31, 0.16), stalkHigh = new THREE.Color(0.6, 0.5, 0.29);
  const leafNode = new THREE.Color(0.47, 0.42, 0.22), leafMid = new THREE.Color(0.58, 0.47, 0.26), leafTip = new THREE.Color(0.31, 0.21, 0.11);
  const husk = new THREE.Color(0.68, 0.58, 0.37), tassel = new THREE.Color(0.72, 0.6, 0.36);
  const point = new THREE.Vector3();
  for (let s = 0; s < 3; s++) {
    const height = random.range(1.55, 2.0), angle = s / 3 * Math.PI * 2 + random.range(-0.4, 0.4), off = s === 0 ? 0.03 : random.range(0.1, 0.2);
    const bx = Math.sin(angle) * off, bz = Math.cos(angle) * off, lean = random.range(0.03, 0.12), leanYaw = random.range(0, Math.PI * 2);
    const tipX = bx + Math.sin(leanYaw) * lean * height, tipZ = bz + Math.cos(leanYaw) * lean * height;
    const along = (t: number, out: THREE.Vector3): THREE.Vector3 => out.set(bx + (tipX - bx) * t * t, t * height, bz + (tipZ - bz) * t * t);
    const spine = Array.from({ length: 11 }, (_, i) => along(i / 10, new THREE.Vector3()));
    stalk(b, spine, t => (t < 0.06 ? 0.032 - t * 0.15 : 0.023 - t * 0.011), (t, out) => out.copy(stalkLow).lerp(stalkHigh, Math.min(1, t * 1.6)), t => t, 5);
    // The leaves, from nodes up the stalk, turning half way round from one to the next.
    const leaves = random.int(8, 11);
    let yaw = random.range(0, Math.PI * 2);
    for (let l = 0; l < leaves; l++) {
      const h = 0.14 + (l / leaves) * 0.72 + random.range(-0.02, 0.02), node = along(h, new THREE.Vector3());
      yaw += Math.PI + random.range(-0.5, 0.5);
      const dx = Math.sin(yaw), dz = Math.cos(yaw), length = random.range(0.5, 0.82) * (1.1 - h * 0.4), broken = random.next() < 0.28;
      const rise = broken ? -0.2 : random.range(0.35, 0.65), droop = broken ? random.range(0.9, 1.3) : random.range(0.55, 0.95);
      const across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      leaf(b, 9, (t, out) => {
        // Up and out from its node, over and down at its tip (a snapped one hangs nearly straight down the stalk).
        const out_ = t * length * (broken ? 0.35 : 0.85), up = (Math.sin(t * Math.PI * 0.55) * rise - t * t * droop * 0.55) * length;
        out.set(node.x + dx * out_, Math.max(0.03, node.y + up), node.z + dz * out_);
      }, t => 0.045 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)), 0.5) * (1 - t * 0.35), across,
      (t, out) => { out.copy(leafNode).lerp(leafMid, Math.min(1, t * 2.2)); if (t > 0.55) out.lerp(leafTip, (t - 0.55) / 0.45 * (broken ? 1 : 0.8)); }, h, 0.35);
    }
    // The tassel: thin straw sprays up and out of its top.
    const top = along(1, new THREE.Vector3()), sprays = random.int(5, 7);
    for (let k = 0; k < sprays; k++) {
      const a = k / sprays * Math.PI * 2 + random.range(-0.3, 0.3), dx = Math.sin(a), dz = Math.cos(a), length = random.range(0.18, 0.3);
      leaf(b, 4, (t, out) => out.set(top.x + dx * t * length * 0.5, top.y + (Math.sin(t * Math.PI * 0.6) * 0.8 - t * t * 0.35) * length, top.z + dz * t * length * 0.5),
        () => 0.006, new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), (_t, out) => out.copy(tassel), 1, 0.1);
    }
    // The ear: a husked cob angled out from the stalk at about half its height, its husk's tip loose.
    const earAt = random.range(0.42, 0.56), earBase = along(earAt, new THREE.Vector3()), earYaw = random.range(0, Math.PI * 2), tilt = 0.6;
    const ex = Math.sin(earYaw) * Math.sin(tilt), ez = Math.cos(earYaw) * Math.sin(tilt), ey = Math.cos(tilt);
    const ear = [0, 0.33, 0.66, 1].map(t => new THREE.Vector3(earBase.x + ex * t * 0.24, earBase.y + ey * t * 0.24, earBase.z + ez * t * 0.24));
    stalk(b, ear, t => 0.022 + Math.sin(Math.min(1, t * 1.2) * Math.PI) * 0.018 - t * 0.012, (_t, out) => out.copy(husk), () => earAt, 6);
    point.copy(ear[3]);
    leaf(b, 4, (t, out) => out.set(point.x + ex * t * 0.12, point.y + (ey * 0.5 - t * 0.4) * t * 0.12, point.z + ez * t * 0.12), t => 0.018 * (1 - t * 0.8),
      new THREE.Vector3(Math.cos(earYaw), 0, -Math.sin(earYaw)), (t, out) => { out.copy(husk).lerp(leafTip, t * 0.6); }, earAt, 0.05);
  }
  return finish(b);
}
