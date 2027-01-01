import * as THREE from 'three';
import { mergeGeometries } from '../render/shapes.js';
import { flatPaint } from '../render/flat-geometry.js';

/**
 * The flying crow's parts (Oct 15 2026, Ricardo: "improve the visuals of those birds": they were an egg, a cone, two flat
 * slabs and a board), after a real crow in flight: a deep tapered body, a head on a short neck with a shaggy throat and
 * the heavy curved bill, broad wings of separate feathers (an inner wing and a hand of coverts, nine secondaries along
 * the inner wing's trailing edge, nine primaries fanning from the hand into the crow's splayed "fingers"), a fan of
 * twelve tail feathers and legs that tuck back or reach down with their talons. Built in metres before the view's
 * `SIZE`, forward +z, up +y, the right wing out along +x. Wing parts are symmetric through their thickness, so a left
 * wing is the right one mirrored and turned over (`CrowView`) with one geometry each.
 */

/** Feather black with a cold blue sheen, a little lighter at the shafts and edges; the bill and feet dark grey. */
export const CROW_BLACK = new THREE.Color(0.021, 0.023, 0.036);
const SHAFT = new THREE.Color(0.05, 0.052, 0.064);
const EDGE = new THREE.Color(0.032, 0.034, 0.05);
const BILL = new THREE.Color(0.055, 0.053, 0.056);

/** A lathe along +z from (radius, along) pairs, back to front (as the perched crow's). */
function along(profile: readonly (readonly [number, number])[], points: number, segments: number): THREE.BufferGeometry {
  const curve = new THREE.SplineCurve(profile.map(([r, z]) => new THREE.Vector2(r, z)));
  return new THREE.LatheGeometry(curve.getPoints(points), segments).rotateX(Math.PI / 2);
}

/** The heavy crow's bill: a tapered lathe, its top line curving down to the tip. */
function bill(length: number, thick: number, drop: number): THREE.BufferGeometry {
  const shape = along([[0, 0], [thick, 0.003], [thick * 0.92, length * 0.28], [thick * 0.7, length * 0.56], [thick * 0.4, length * 0.82], [thick * 0.12, length * 0.96], [0, length]], 12, 10);
  const p = shape.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / length; p.setY(i, p.getY(i) - drop * t * t); }
  shape.computeVertexNormals();
  return shape;
}

/** How far the neck carries the head up above the body's line at `z` (and its slope there). */
const NECK = { from: 0.045, to: 0.135, rise: 0.026 };
function neckLift(z: number): number {
  const t = Math.min(1, Math.max(0, (z - NECK.from) / (NECK.to - NECK.from)));
  return NECK.rise * t * t * (3 - 2 * t);
}
function neckSlope(z: number): number {
  const t = (z - NECK.from) / (NECK.to - NECK.from);
  return t <= 0 || t >= 1 ? 0 : NECK.rise * 6 * t * (1 - t) / (NECK.to - NECK.from);
}

/**
 * Body, neck, head with its shaggy throat, and the bill (one draw). Body, neck and head are one lathe whose line rises
 * through the neck (separate spheres for neck and head read as beads on a string from below), its normals sheared with
 * it: a seam's normals worked out again would crease the belly.
 */
export function crowBody(): THREE.BufferGeometry {
  const body = along([[0, -0.15], [0.016, -0.14], [0.03, -0.115], [0.047, -0.075], [0.058, -0.03], [0.063, 0.015], [0.059, 0.052], [0.049, 0.082],
    [0.041, 0.104], [0.0385, 0.124], [0.0395, 0.146], [0.036, 0.166], [0.028, 0.181], [0.015, 0.192], [0, 0.197]], 30, 18).scale(0.86, 0.94, 1);
  const p = body.getAttribute('position'), n = body.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), ny = n.getY(i), nz = n.getZ(i) - neckSlope(z) * ny, nx = n.getX(i), length = Math.hypot(nx, ny, nz) || 1;
    p.setY(i, p.getY(i) + neckLift(z));
    n.setXYZ(i, nx / length, ny / length, nz / length);
  }
  // The throat's hackles, a little shaggy under the chin, and the bristles over the nostrils.
  const throat = new THREE.SphereGeometry(1, 12, 8).scale(0.028, 0.022, 0.034).translate(0, 0.002, 0.14);
  const bristles = new THREE.SphereGeometry(1, 10, 6).scale(0.014, 0.008, 0.02).translate(0, 0.036, 0.184);
  const upper = bill(0.074, 0.0165, 0.012).scale(0.74, 0.92, 1).rotateX(0.08).translate(0, 0.026, 0.178);
  const lower = bill(0.06, 0.012, 0.004).scale(0.72, 0.6, 1).rotateX(0.12).translate(0, 0.016, 0.178);
  return mergeGeometries([flatPaint(body, CROW_BLACK), flatPaint(throat, EDGE), flatPaint(bristles, EDGE), flatPaint(upper, BILL), flatPaint(lower, BILL)]);
}

/** The ember eyes (the Snuffer's), either side of the head. */
export function crowEyes(): THREE.BufferGeometry {
  return mergeGeometries([-1, 1].map(side => flatPaint(new THREE.SphereGeometry(0.0085, 8, 6).translate(side * 0.026, 0.034, 0.17), CROW_BLACK)));
}

/**
 * A plate of a wing (the inner wing, or the hand's coverts) along +x: at each `stations` entry its span `x`, the leading
 * edge's `front` and the trailing edge's `back` (z), its `thick`ness at the leading edge (thinning to a feather's edge
 * behind); top and bottom alike, the leading edge rounded, darker bands for the rows of coverts.
 */
function wingPlate(stations: readonly (readonly [number, number, number, number])[]): THREE.BufferGeometry {
  const chord = 9, positions: number[] = [], colors: number[] = [], index: number[] = [];
  const color = new THREE.Color();
  for (let side = 0; side < 2; side++) {
    const up = side === 0 ? 1 : -1, base = positions.length / 3;
    for (const [x, front, back, thick] of stations) {
      for (let c = 0; c < chord; c++) {
        const u = c / (chord - 1), z = front + (back - front) * u;
        // Thick and round at the leading edge, thinning to the trailing edge.
        const half = thick * 0.5 * Math.sqrt(Math.max(0, 1 - u)) * (u < 0.12 ? Math.sqrt(u / 0.12) * 0.7 + 0.3 : 1);
        positions.push(x, up * half, z);
        // Rows of coverts: a band darker toward each row's edge.
        const band = (u * 3.2) % 1;
        color.copy(CROW_BLACK).lerp(EDGE, 0.15 + 0.45 * band * band);
        colors.push(color.r, color.g, color.b);
      }
    }
    for (let s = 0; s < stations.length - 1; s++) for (let c = 0; c < chord - 1; c++) {
      const a = base + s * chord + c, b = a + chord;
      if (up > 0) index.push(a, a + 1, b, a + 1, b + 1, b); else index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  // The edges between top and bottom: the leading edge, the trailing edge, the root and the tip.
  const top = 0, bottom = stations.length * chord;
  for (let s = 0; s < stations.length - 1; s++) {
    for (const c of [0, chord - 1]) {
      const a = top + s * chord + c, b = top + (s + 1) * chord + c, a2 = bottom + s * chord + c, b2 = bottom + (s + 1) * chord + c;
      if (c === 0) index.push(a, b, a2, a2, b, b2); else index.push(a, a2, b, a2, b2, b);
    }
  }
  for (const s of [0, stations.length - 1]) for (let c = 0; c < chord - 1; c++) {
    const a = top + s * chord + c, b = bottom + s * chord + c;
    if (s === 0) index.push(a, b, a + 1, a + 1, b, b + 1); else index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The inner wing (shoulder to wrist, 0.17 m) with its coverts. */
export const crowArm = (): THREE.BufferGeometry => wingPlate([[0, 0.05, -0.045, 0.026], [0.04, 0.052, -0.044, 0.022], [0.09, 0.05, -0.04, 0.017], [0.135, 0.044, -0.034, 0.013], [0.17, 0.036, -0.026, 0.01]]);
/** The hand's coverts (wrist outward), where the primaries root. */
export const crowHand = (): THREE.BufferGeometry => wingPlate([[0, 0.036, -0.026, 0.01], [0.03, 0.032, -0.024, 0.008], [0.06, 0.024, -0.018, 0.006], [0.085, 0.012, -0.008, 0.004]]);

/**
 * One feather (posed per instance and scaled: x its width, y with it, z its length): a vane 1 wide and 1 long from its
 * root at the origin back along -z to a rounded tip, its shaft lighter down the middle and its edges a little lighter,
 * top and bottom alike. `along` × `across` vertices a side: the outline mask's stand-in is 4 × 3 (24 triangles against
 * 216; it only marks where a crow covers the crew, Oct 16 2026 perf review: a flock's feathers were 80k triangles there).
 */
export function crowFeather(along = 10, across = 7): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], index: number[] = [];
  const color = new THREE.Color();
  for (let side = 0; side < 2; side++) {
    const up = side === 0 ? 1 : -1, base = positions.length / 3;
    for (let i = 0; i < along; i++) {
      const t = i / (along - 1);
      // Narrow at the root, full through the middle, rounded at the tip.
      const width = t < 0.2 ? 0.35 + 0.65 * Math.sin(t / 0.2 * Math.PI / 2) : t < 0.72 ? 1 : Math.sqrt(Math.max(0, 1 - ((t - 0.72) / 0.28) ** 2));
      for (let j = 0; j < across; j++) {
        const u = j / (across - 1) * 2 - 1;
        const thick = 0.022 * (1 - Math.abs(u) * 0.8) * (1 - t * 0.6);
        positions.push(u * width * 0.5, up * thick, -t);
        const shaft = Math.max(0, 1 - Math.abs(u) * 4), rim = Math.max(0, Math.abs(u) * 1.6 - 0.6);
        color.copy(CROW_BLACK).lerp(EDGE, rim * 0.7).lerp(SHAFT, shaft * 0.6 * (1 - t * 0.5));
        colors.push(color.r, color.g, color.b);
      }
    }
    for (let i = 0; i < along - 1; i++) for (let j = 0; j < across - 1; j++) {
      const a = base + i * across + j, b = a + across;
      if (up > 0) index.push(a, b, a + 1, a + 1, b, b + 1); else index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A leg from the hip down -y: a scaled shank, three toes forward and one back, each with a hooked claw. */
export function crowLeg(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.CapsuleGeometry(0.0048, 0.044, 3, 6).translate(0, -0.026, 0)];
  const toe = (yaw: number, length: number, back: boolean): void => {
    const dir = back ? -1 : 1;
    parts.push(new THREE.CapsuleGeometry(0.0032, length, 2, 5).rotateX(Math.PI / 2).translate(0, 0, dir * length * 0.5).rotateY(yaw).translate(0, -0.052, 0));
    parts.push(new THREE.ConeGeometry(0.0028, 0.012, 5).rotateX(dir * Math.PI / 2 + dir * 0.6).translate(0, -0.004, dir * (length + 0.006)).rotateY(yaw).translate(0, -0.052, 0));
  };
  for (const yaw of [-0.38, 0, 0.38]) toe(yaw, 0.026, false);
  toe(0, 0.018, true);
  return flatPaint(mergeGeometries(parts.map(p => p.toNonIndexed())), BILL);
}
