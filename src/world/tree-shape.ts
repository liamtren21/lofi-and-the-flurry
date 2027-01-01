import * as THREE from 'three';
import { Random } from '../util/random.js';
import { bezier, indexed, mergeGeometries, smoothNormals } from '../render/shapes.js';
import { flatten } from '../render/flat-geometry.js';

/**
 * How each oak grows, in metres for a tree of scale 1: where its trunk forks, how many limbs it has, how far out and up
 * they reach and into how many branches each splits, how far the trunk leans; `low`: one long limb swept out low to a
 * side, the crown sitting off over it.
 */
interface OakForm { fork: number; limbs: number; out: readonly [number, number]; up: readonly [number, number]; branches: readonly [number, number]; lean: number; low: boolean }
/**
 * The oaks of the woods, so they are not one tree a thousand times: a broad old oak with a spreading crown, a tall one
 * with its limbs swept up, and a crooked one with its crown off to one side. Each keeps its crown about the same size
 * and height (the trees' culling sphere and the canopy's moon shade, `crownsOf`, count on it).
 */
export const OAK_FORMS: readonly OakForm[] = [
  { fork: 3, limbs: 5, out: [1.5, 2.2], up: [1.6, 2.3], branches: [1, 2], lean: 0.25, low: false },
  { fork: 3.4, limbs: 4, out: [1, 1.6], up: [2.2, 3], branches: [1, 2], lean: 0.18, low: false },
  { fork: 2.6, limbs: 4, out: [1.4, 2], up: [1.8, 2.6], branches: [1, 2], lean: 0.4, low: true },
];

/**
 * Tags every vertex of a part: `treePart` = (leaf: 0 bark / 1 foliage, shade: a per-part random tone).
 * Non-indexed, uv dropped, so all parts merge into one geometry.
 */
function tag(geometry: THREE.BufferGeometry, leaf: number, shade: number): THREE.BufferGeometry {
  const flat = flatten(geometry);
  flat.deleteAttribute('uv');
  const count = flat.getAttribute('position').count, parts = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { parts[i * 2] = leaf; parts[i * 2 + 1] = shade; }
  flat.setAttribute('treePart', new THREE.BufferAttribute(parts, 2));
  return flat;
}

/**
 * A tube along `points` (rings `sides` around), its radius per ring from `radius(ring, angle)`. Rings are framed by
 * parallel transport, so a bending limb never twists. Open at both ends: they are buried in the ground, the trunk or
 * the leaves.
 */
function tube(points: THREE.Vector3[], sides: number, radius: (ring: number, angle: number) => number): THREE.BufferGeometry {
  const rings: THREE.Vector3[][] = [];
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    tangent.subVectors(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    if (i === 0) normal.crossVectors(tangent, Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));
    // Carry the previous ring's normal over, square to the new tangent.
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    binormal.crossVectors(tangent, normal);
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j <= sides; j++) {
      const angle = (j % sides) / sides * Math.PI * 2, r = radius(i, angle);
      ring.push(points[i].clone().addScaledVector(normal, Math.cos(angle) * r).addScaledVector(binormal, Math.sin(angle) * r));
    }
    rings.push(ring);
  }
  // Wound outward: the angle turns from `normal` toward tangent × normal, so a ring's next corner comes before the next
  // ring's (wound the other way the oaks drew inside out: the near wall culled, the far wall's inside showing).
  const positions: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < sides; j++) {
    const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j], d = rings[i + 1][j + 1];
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return smoothNormals(geometry, Math.PI);
}

/**
 * A clump of leaves: a cushion (wider than it is tall) pushed in and out by a few broad waves and a finer crinkle, its
 * underside flattened; finer for the big clumps that make a crown's outline (180 triangles), coarser for small ones.
 */
export function clump(center: THREE.Vector3, radius: number, random: Random): THREE.BufferGeometry {
  const sphere = new THREE.IcosahedronGeometry(1, radius > 1.15 ? 2 : 1);
  const p = sphere.getAttribute('position'), v = new THREE.Vector3();
  const phase = [random.range(0, 6), random.range(0, 6), random.range(0, 6)], wide = random.range(1.08, 1.24), tall = random.range(0.74, 0.88);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // The same point always moves the same way (an icosphere repeats its corners per face).
    const lump = Math.sin(v.x * 2.3 + phase[0]) * Math.sin(v.y * 2.7 + phase[1]) * Math.sin(v.z * 2.1 + phase[2]);
    const crinkle = Math.sin(v.x * 5.3 + phase[1]) * Math.sin(v.y * 4.9 + phase[2]) * Math.sin(v.z * 5.7 + phase[0]);
    v.multiplyScalar(radius * (1 + lump * 0.22 + crinkle * 0.07));
    v.x *= wide; v.z *= wide; v.y *= tall;
    if (v.y < 0) v.y *= 0.62;
    p.setXYZ(i, v.x + center.x, v.y + center.y, v.z + center.z);
  }
  return tag(smoothNormals(sphere, Math.PI), 1, random.next());
}

/** The point `t` (0..1) of the way along a polyline of evenly spaced points. */
function along(points: readonly THREE.Vector3[], t: number): THREE.Vector3 {
  const at = t * (points.length - 1), i = Math.min(points.length - 2, Math.floor(at));
  return points[i].clone().lerp(points[i + 1], at - i);
}

/**
 * An old oak for the night woods, in metres for scale 1, grown to one of the `OAK_FORMS`: a buttressed trunk whose
 * roots crawl over the ground, forking into limbs that split into branches, each branch ending in a clump of leaves
 * and the limbs carrying more, so the crown five to eight metres up is a broken heap of leaf masses with gaps where
 * the branches show, not a few balls. Seen from a Wick's height the near trees are trunks and roots and the far ones
 * a dark, leafy crown against the sky. One geometry with a `treePart` attribute: the shader tells bark from leaves.
 */
export function oakGeometry(form = 0, seed = 7 + form * 16): THREE.BufferGeometry {
  const oak = OAK_FORMS[form], fork = oak.fork, random = new Random(seed);
  const parts: THREE.BufferGeometry[] = [];
  // Trunk: a gentle S up to the fork, flaring into buttress lobes at the foot.
  const lean = new THREE.Vector3(random.range(-oak.lean, oak.lean), 0, random.range(-oak.lean, oak.lean));
  const spine: THREE.Vector3[] = [];
  const heights = [-0.35, 0, 0.12, 0.28, 0.5, 0.8, 1.2, 1.7, fork * 0.71, fork * 0.87, fork, fork + 0.35];
  for (const y of heights) {
    const t = Math.max(0, y) / fork;
    spine.push(new THREE.Vector3(lean.x * Math.sin(t * 2.4), y, lean.z * Math.sin(t * 2.4)));
  }
  const lobeA = random.range(0, Math.PI * 2), lobeB = random.range(0, Math.PI * 2);
  const trunk = tube(spine, 16, (ring, angle) => {
    const y = Math.max(0, heights[ring]), t = y / fork;
    const base = 0.4 * (1 - t * 0.42) + 0.22 * Math.exp(-y / 0.3);
    const lobes = 0.55 * Math.max(0, Math.cos(angle * 5 + lobeA)) ** 2 + 0.3 * Math.max(0, Math.cos(angle * 3 + lobeB)) ** 2;
    const knots = 0.05 * Math.sin(angle * 7 + y * 3.1) * Math.sin(y * 4.3 + lobeA);
    return base * (1 + lobes * Math.exp(-y / 0.45) + knots);
  });
  parts.push(tag(trunk, 0, random.next()));
  // Raised bark around old branch scars; kept shallow so they belong to the trunk's silhouette.
  for (const [y, angle, radius] of [[1.15, 0.4, 0.105], [2.05, 3.1, 0.075]]) {
    const t = y / fork, r = 0.4 * (1 - t * 0.42);
    const knot = new THREE.TorusGeometry(radius, 0.027, 5, 16).scale(1, 1.4, 0.65).rotateY(angle)
      .translate(lean.x * Math.sin(t * 2.4) + Math.sin(angle) * r, y, lean.z * Math.sin(t * 2.4) + Math.cos(angle) * r);
    parts.push(tag(knot, 0, 0.3));
  }
  // Surface roots running out from the buttresses and down into the earth.
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 - lobeA / 5 + random.range(-0.2, 0.2), reach = random.range(1.05, 1.6);
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(random.range(-0.35, 0.35));
    const start = dir.clone().multiplyScalar(0.3).setY(0.22), end = dir.clone().multiplyScalar(reach).add(side).setY(-0.1);
    const control = dir.clone().multiplyScalar(reach * 0.55).setY(0.12);
    const thick = random.range(0.11, 0.16);
    parts.push(tag(tube(bezier(start, control, end, 6), 7, ring => thick * (1 - ring / 6 * 0.8)), 0, random.next()));
  }
  if (form !== 2) {
    // Grow a leader from the actual fork. Each whorl supports separate, swept boughs.
    const base = spine[spine.length - 2];
    const apex = base.clone().setY(form ? 8.55 : 8.12).addScaledVector(lean, 0.9);
    const stem = bezier(base, base.clone().setY(5.9), apex, 9);
    parts.push(tag(tube(stem, 8, i => 0.23 - 0.022 * i), 0, random.next()));
    const phase = random.range(0, 6.28);
    const origin = new THREE.Vector3();
    for (let level = 0; level < 6; level++) {
      const t = level / 6;
      const count = [8, 7, 7, 6, 5, 4][level];
      for (let j = 0; j < count; j++) {
        const angle = phase + level * 2.4 + (j + random.range(-0.13, 0.13)) * Math.PI * 2 / count;
        const start = along(stem, t + random.range(0.012, 0.064));
        const span = (form ? 2.35 : 2.84) * (1 - 0.88 * t) * random.range(0.84, 1.1);
        const drop = random.range(0.32, 0.68) * (1 - t) - 0.18 * t;
        const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
        const end = start.clone().addScaledVector(dir, span);
        end.y -= drop;
        const mid = start.clone().lerp(end, 0.52);
        mid.y -= 0.17;
        const branch = bezier(start, mid, end, 4);
        if (level < 3) parts.push(tag(tube(branch, 4, i => 0.092 - i * 0.021), 0, random.next()));
        // Reuse the oak's crinkled cushions, stretched along each limb and tapered at its tips.
        const spray = (at: number, reach: number, width: number, turn: number) => {
          const g = clump(origin, 1, random);
          const pos = g.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i) / 1.2, y = pos.getY(i), z = pos.getZ(i);
            const taper = 1 - x * 0.37;
            pos.setXYZ(i, x * reach, y * (0.57 - t * 0.16) * taper + x*x*0.115 - x*drop*reach/span, z * width * taper);
          }
          const c = along(branch, at);
          g.rotateY(-angle - turn).translate(c.x, c.y + 0.09, c.z);
          parts.push(smoothNormals(g, Math.PI));
        };
        spray(0.46, span * 0.62, 0.56 - t * 0.25, 0);
        if (level < 4) spray(0.72, span * 0.34, 0.34 - t * 0.12, (j%2 ? 1 : -1) * 0.49);
      }
    }
    parts.push(clump(origin, 0.6, random).scale(0.62, 1.95, 0.62).translate(apex.x, apex.y - 0.36, apex.z));
  } else {
    // Limbs from the fork out and up; each splits into branches, each branch ending in a clump of leaves, and the limb
    // carries one more past where it splits.
    const top = spine[spine.length - 2];
    const crown: { at: THREE.Vector3; radius: number }[] = [];
    const turn = random.range(0, Math.PI * 2);
    for (let i = 0; i < oak.limbs; i++) {
      const sweep = oak.low && i === 0;
      const angle = turn + (i / oak.limbs) * Math.PI * 2 + random.range(-0.35, 0.35);
      const out = sweep ? random.range(2.5, 2.9) : random.range(oak.out[0], oak.out[1]), up = sweep ? random.range(1, 1.4) : random.range(oak.up[0], oak.up[1]);
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const end = new THREE.Vector3(top.x + ca * out, top.y + up, top.z + sa * out);
      const control = new THREE.Vector3(top.x + ca * out * (sweep ? 0.55 : 0.25), top.y + up * (sweep ? 0.3 : 0.55), top.z + sa * out * (sweep ? 0.55 : 0.25));
      const limb = bezier(top.clone().setY(top.y - 0.25), control, end, 6);
      parts.push(tag(tube(limb, 8, ring => 0.2 * (1 - ring / 6 * 0.68)), 0, random.next()));
      const split = along(limb, 0.62), branches = random.int(oak.branches[0], oak.branches[1] + 1);
      for (let k = 0; k < branches; k++) {
        const spread = angle + (k - (branches - 1) / 2) * 0.8 + random.range(-0.25, 0.25), reach = random.range(0.8, 1.35), rise = random.range(0.5, 1.15);
        const tip = new THREE.Vector3(split.x + Math.cos(spread) * reach, split.y + rise, split.z + Math.sin(spread) * reach);
        const pull = new THREE.Vector3(split.x + Math.cos(spread) * reach * 0.35, split.y + rise * 0.7, split.z + Math.sin(spread) * reach * 0.35);
        parts.push(tag(tube(bezier(split, pull, tip, 4), 5, ring => 0.085 * (1 - ring / 4 * 0.6)), 0, random.next()));
        crown.push({ at: tip.clone().add(new THREE.Vector3(0, random.range(0.15, 0.4), 0)), radius: random.range(1.1, 1.4) });
      }
      crown.push({ at: end.clone().add(new THREE.Vector3(0, random.range(0.25, 0.55), 0)), radius: random.range(1.3, 1.6) });
    }
    // A leader up the middle with a clump at its top, and one more in the crown's heart.
    const crest = new THREE.Vector3(top.x + random.range(-0.3, 0.3), top.y + 3.4, top.z + random.range(-0.3, 0.3));
    parts.push(tag(tube(bezier(top, top.clone().setY(top.y + 1.7), crest, 5), 8, ring => 0.16 * (1 - ring / 5 * 0.7)), 0, random.next()));
    crown.push({ at: crest.clone().add(new THREE.Vector3(0, 0.4, 0)), radius: random.range(1.45, 1.7) });
    crown.push({ at: new THREE.Vector3(top.x + random.range(-0.5, 0.5), top.y + random.range(2.2, 2.7), top.z + random.range(-0.5, 0.5)), radius: random.range(1.35, 1.6) });
    for (const leaves of crown) parts.push(clump(leaves.at, leaves.radius, random));
  }
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  if (seed === 7 + form * 16 && !undersides.has(form)) undersides.set(form, underside(merged));
  return indexed(merged);
}

/** Rings out from the trunk (metres, form space) that `oakUnderside` measures the leaves in. */
export const UNDERSIDE_RING = 0.5;
const undersides = new Map<number, Float32Array>();

/** How low the leaves hang in each ring out from the trunk (form space; Infinity where none reach). */
function underside(geometry: THREE.BufferGeometry): Float32Array {
  const p = geometry.getAttribute('position'), part = geometry.getAttribute('treePart'), lowest = new Float32Array(16).fill(Infinity);
  for (let i = 0; i < p.count; i++) {
    if (part.getX(i) < 0.5) continue;
    const ring = Math.min(15, Math.floor(Math.hypot(p.getX(i), p.getZ(i)) / UNDERSIDE_RING));
    lowest[ring] = Math.min(lowest[ring], p.getY(i));
  }
  return lowest;
}

/**
 * The underside of an oak form's crown: how low its leaves hang in each `UNDERSIDE_RING` out from its trunk (form
 * metres, before a tree's scale; Infinity past its reach), for what flies under the trees (the Snuffer's swoop round
 * the village). Measured from the form as grown, once (the woods grow every form at load, so it is usually there).
 */
export function oakUnderside(form: number): Float32Array {
  if (!undersides.has(form)) oakGeometry(form).dispose();
  return undersides.get(form)!;
}
