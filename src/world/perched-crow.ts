import * as THREE from 'three';
import { at, CROW, frame, point, type Kit, type Painter } from './prop-kit.js';
import { CROW_PART, crowPart } from './prop-motion.js';
import { SURFACE } from './prop-model-kit.js';
import type { PerchSpot } from './props.js';

/** A colour on a chosen prop surface (the props' material shades each its own way: glaze is glossy, cloth soft). */
const on = (color: THREE.Color, surface: number): Painter => Object.assign(() => color, { surface });
/** Glossy blue-black flight feathers, the soft black of its body, a black beak and feet, dark brown eyes with a glint. */
const WING = on(new THREE.Color(0.02, 0.022, 0.036), SURFACE.glaze);
const BODY = on(CROW, SURFACE.cloth);
const BILL = on(new THREE.Color(0.03, 0.03, 0.034), SURFACE.glaze);
const EYE = on(new THREE.Color(0.05, 0.034, 0.024), SURFACE.glaze);
const GLINT = on(new THREE.Color(0.55, 0.56, 0.62), SURFACE.glaze);

/** A lathe along +z (from `profile`'s (radius, along) pairs, from its back end to its front: drawn that way, it faces out). */
function along(profile: readonly (readonly [number, number])[], points: number, segments: number): THREE.BufferGeometry {
  const curve = new THREE.SplineCurve(profile.map(([r, z]) => new THREE.Vector2(r, z)));
  return new THREE.LatheGeometry(curve.getPoints(points), segments).rotateX(Math.PI / 2);
}

/** A feather: a long thin leaf, its base at the origin, lying flat and pointing back (-z). */
const feather = (width: number, length: number): THREE.BufferGeometry =>
  new THREE.SphereGeometry(1, 10, 5).scale(width, width * 0.28, length / 2).translate(0, 0, -length / 2);

/**
 * A crow on its perch, after a real one (Oct 11 2026, Ricardo: the crow on the scarecrow's shoulder looked "too low poly
 * and simplistic"; it was two balls, a cone and a board): a tapered body with a full breast, sitting tail-down; folded
 * wings whose long primaries cross over the tail; a neck, a head with a ruff under the throat and the heavy, curved
 * crow's bill with its bristles over the nostrils; dark eyes that catch a glint; a fanned tail of separate feathers;
 * thin legs whose toes grip the perch. The parts carry the crow's rig (see prop-motion.ts: the head glances about and
 * dips to peck, the tail flicks, the body breathes and now and then ruffles up, and every so often the bird hops round
 * to face another way), each built round the same pivot as before (`CROW_PIVOT`).
 */
export function perchedCrow(kit: Kit, spot: PerchSpot, ground: number, index: number): void {
  const base = frame(spot.x, ground + spot.y, spot.z, spot.yaw), feet = point(base, 0, 0, 0), phase = 0.13 + index * 0.37;
  const rig = (part: number) => crowPart(part, feet, spot.yaw, phase), place = at(base, 0, 0, 0).clone();
  const add = (geometry: THREE.BufferGeometry, paint: Painter, part: number): void => kit.add(geometry, paint, place, false, rig(part));

  // The body: full at the breast, tapering back to the tail, sitting with its head up and tail down.
  const body = along([[0, -0.125], [0.018, -0.118], [0.034, -0.096], [0.05, -0.062], [0.062, -0.022], [0.067, 0.018], [0.063, 0.052], [0.051, 0.078], [0.032, 0.097], [0, 0.107]], 18, 16)
    .scale(0.8, 0.94, 1).rotateX(-0.42).translate(0, 0.078, 0);
  add(body, BODY, CROW_PART.body);
  for (const side of [-1, 1]) {
    // A folded wing along each flank, and its primaries: long and layered, reaching back over the tail.
    add(new THREE.SphereGeometry(1, 14, 9).scale(0.017, 0.044, 0.125).rotateX(-0.36).rotateY(side * 0.06).translate(side * 0.047, 0.088, -0.022), WING, CROW_PART.body);
    for (let k = 0; k < 3; k++) {
      const primary = feather(0.012 - k * 0.0015, 0.1 - k * 0.012).rotateZ(side * 0.5).rotateX(-0.3).rotateY(side * (0.1 - k * 0.04))
        .translate(side * (0.038 - k * 0.009), 0.07 - k * 0.006, -0.07 - k * 0.006);
      add(primary, WING, CROW_PART.body);
    }
  }

  // The head on its neck, a ruff of feathers under the throat, the heavy bill curving down a little to its tip.
  add(new THREE.SphereGeometry(1, 12, 9).scale(0.034, 0.04, 0.046).translate(0, 0.128, 0.078), BODY, CROW_PART.head);
  add(new THREE.SphereGeometry(1, 16, 12).scale(0.037, 0.039, 0.045).translate(0, 0.155, 0.098), BODY, CROW_PART.head);
  add(new THREE.SphereGeometry(1, 10, 7).scale(0.025, 0.02, 0.028).translate(0, 0.133, 0.118), BODY, CROW_PART.head);
  const bill = (length: number, thick: number, drop: number): THREE.BufferGeometry => {
    const shape = along([[0, 0], [thick, 0.003], [thick * 0.92, length * 0.28], [thick * 0.7, length * 0.56], [thick * 0.4, length * 0.82], [thick * 0.12, length * 0.96], [0, length]], 12, 10);
    const p = shape.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / length; p.setY(i, p.getY(i) - drop * t * t); }
    shape.computeVertexNormals();
    return shape;
  };
  add(bill(0.072, 0.0165, 0.012).scale(0.74, 0.92, 1).rotateX(0.1).translate(0, 0.153, 0.128), BILL, CROW_PART.head);
  add(bill(0.058, 0.012, 0.004).scale(0.72, 0.6, 1).rotateX(0.14).translate(0, 0.143, 0.128), BILL, CROW_PART.head);
  add(new THREE.SphereGeometry(1, 10, 6).scale(0.013, 0.007, 0.02).translate(0, 0.164, 0.137), BODY, CROW_PART.head);
  for (const side of [-1, 1]) {
    add(new THREE.SphereGeometry(0.0074, 10, 8).translate(side * 0.0305, 0.161, 0.119), EYE, CROW_PART.head);
    add(new THREE.SphereGeometry(0.0021, 6, 4).translate(side * 0.036, 0.1635, 0.123), GLINT, CROW_PART.head);
  }

  // The tail: seven feathers fanned a little and drooping, the middle ones on top.
  for (let k = -3; k <= 3; k++) {
    add(feather(0.014, 0.085).rotateX(-0.38).rotateY(k * 0.07).translate(0, 0.056 - Math.abs(k) * 0.002, -0.088), WING, CROW_PART.tail);
  }

  // Legs down to the perch, three toes forward and one back round it.
  for (const side of [-1, 1]) {
    const x = side * 0.018;
    add(new THREE.CapsuleGeometry(0.0045, 0.036, 3, 6).rotateX(0.2).translate(x, 0.026, 0.016), BILL, CROW_PART.legs);
    for (const spread of [-0.35, 0, 0.35]) add(new THREE.CapsuleGeometry(0.0028, 0.022, 2, 5).rotateX(Math.PI / 2).rotateY(spread).translate(x + Math.sin(spread) * 0.012, 0.004, 0.022 + Math.cos(spread) * 0.012), BILL, CROW_PART.legs);
    add(new THREE.CapsuleGeometry(0.0028, 0.016, 2, 5).rotateX(Math.PI / 2).translate(x, 0.004, 0.002), BILL, CROW_PART.legs);
  }
}
