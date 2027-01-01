import * as THREE from 'three';
import type { ClothGrid, ClothTuning } from '../cinematic/coat-cloth.js';
import { mergeGeometries } from '../render/shapes.js';
import { beveledBox } from '../render/model-primitives.js';
import { makeHoodSpine } from './hood-spine.js';
import { hoodStitches, musicMechanism, packDetails } from './keeper-gear-details.js';
import {
  BAND, BRASS, FACE, GLASS, GLOVE, HOOD_INSIDE, KIND, LEATHER, LEATHER_DARK, LINING, PATCH, ROBE, SCARF, SOLE, THREAD, WOOD, WOOD_DARK,
  assemble, part, profileAt, revolve, roundedBox, smooth, spline, sweep, type PartOptions,
} from './keeper-geometry.js';

// --- The robe -------------------------------------------------------------------------------------------------------

/** The robe's side, hem to neck. */
const ROBE_SIDE = [[0.356, 0.1], [0.379, 0.116], [0.373, 0.17], [0.353, 0.26], [0.321, 0.36], [0.283, 0.46], [0.241, 0.55], [0.2, 0.63], [0.164, 0.7], [0.12, 0.745]] as const;
/** Drape folds round the robe, -1..1 at angle a: three sizes, so no two folds match. */
const robeFold = (a: number): number => 0.55 * Math.sin(a * 7 + 0.3) + 0.3 * Math.sin(a * 12 + 1.9) + 0.15 * Math.sin(a * 19 + 0.7);
/** How far the hem dips and rises at angle a, fading out above it. */
const hemWave = (a: number, y: number): number => 0.01 * Math.sin(a * 5 + 1.2) * (1 - smooth(y, 0.1, 0.22));

/** The robe's radius at angle a and height y: folded deepest at the hem, a little flatter behind, where the pack sits. */
function robeRadius(a: number, y: number): number {
  const back = Math.cos(a) < 0 ? 1 - 0.07 * -Math.cos(a) * smooth(y, 0.33, 0.6) : 1;
  return profileAt(ROBE_SIDE, y) * (1 + robeFold(a) * 0.075 * (1 - smooth(y, 0.14, 0.62))) * back;
}

/** A point on the robe's surface at angle a, height y, `lift` metres proud of the cloth. */
function onRobe(a: number, y: number, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
  const r = robeRadius(a, y) + lift;
  return out.set(Math.sin(a) * r, y + hemWave(a, y), Math.cos(a) * r);
}

function robe(): THREE.BufferGeometry {
  const rows: [number, number][] = [[0, 0.1], ...ROBE_SIDE.map(([r, y]) => [r, y] as [number, number]), [0, 0.76]];
  // More rows where the folds are: between the given ones, halfway.
  const fine: [number, number][] = [];
  rows.forEach((row, i) => { fine.push(row); const next = rows[i + 1]; if (next && i > 0 && i < rows.length - 2) fine.push([(row[0] + next[0]) / 2, (row[1] + next[1]) / 2]); });
  const geometry = revolve(fine, 64, (a, y, r, out) => {
    if (r === 0) { out.set(0, y, 0); return; }
    onRobe(a, y, 0, out);
  });
  // Fold valleys in shadow, ridges catching the light, the hem a little darker with wear and the neck in the cowl's shade.
  return part(geometry, ROBE, { kind: KIND.wool, shade: (_i, x, y, z) => {
    const a = Math.atan2(x, z), depth = 1 - smooth(y, 0.14, 0.62);
    return (0.78 + 0.36 * robeFold(a) * (0.35 + depth * 0.65)) * (0.86 + 0.14 * smooth(y, 0.1, 0.2)) * (1 - 0.3 * smooth(y, 0.6, 0.72));
  } });
}

/**
 * The robe as cloth (Oct 6 2026, Ricardo: "make our player model's hoodie also cloth like … without any major
 * performance impact"): a ring of particles all the way round it (`columns`), from the hem up to the chest (`rows`,
 * `bottom` to `top`), those from `sewn` up held by the body; each may stray at most `slack` metres from its cut at the
 * hem, less toward the sewn rows. Everything on the body mesh moves with the cloth where it hangs on it (`robeCloth`,
 * the `keeperCloth` attribute); above the top row (the cowl, the shoulders) nothing does.
 */
export const ROBE_CLOTH = { columns: 16, rows: 8, bottom: 0.1, top: 0.59, sewn: 0.5, slack: 0.09 } as const;
/**
 * How it moves: heavy wool on a figure that starts and stops sharply, so it is damped against the body's own motion
 * (`follow`) and held by its slack, with air drag toward the wind (it trails a run), and it buckles rather than standing
 * stiff (`compress`); `wind` is the air's speed (m/s) at full strength. Tuned with `output/probes/keeper-cloth.mts`.
 */
export const ROBE_TUNING: ClothTuning & { wind: number } = { step: 1 / 120, damping: 0.96, passes: 2, gravity: 9.8, air: 0.25, billow: 0, inside: 0.94, jump: 0.6, cut: [8, 40], height: 0.55, follow: 1, drag: 1.6, compress: 0.1, wind: 3 };

export function robeCloth(): ClothGrid {
  const { columns, rows, bottom, top, sewn, slack: most } = ROBE_CLOTH, count = columns * rows;
  const rest = new Float32Array(count * 3), pinned = new Uint8Array(count), slack = new Float32Array(count), point = new THREE.Vector3();
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const i = row * columns + column, y = bottom + (top - bottom) * row / (rows - 1);
    onRobe(-Math.PI + (column / columns) * Math.PI * 2, y, 0, point);
    rest[i * 3] = point.x; rest[i * 3 + 1] = point.y; rest[i * 3 + 2] = point.z;
    pinned[i] = y >= sewn ? 1 : 0;
    slack[i] = most * Math.max(0, 1 - (y - bottom) / (sewn - bottom)) ** 1.3;
  }
  return { columns, rows, rest, pinned, slack, closed: true };
}

/** Where a point of the body hangs on the robe's cloth: (u round from the back, v up from the hem), both 0..1. */
function clothCoordinates(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const { bottom, top } = ROBE_CLOTH, position = geometry.getAttribute('position'), at = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    at[i * 2] = (Math.atan2(position.getX(i), position.getZ(i)) + Math.PI) / (Math.PI * 2);
    at[i * 2 + 1] = Math.min(1, Math.max(0, (position.getY(i) - bottom) / (top - bottom)));
  }
  geometry.setAttribute('keeperCloth', new THREE.BufferAttribute(at, 2));
  return geometry;
}

/** The embroidered band round the hem, standing just proud of the folds. */
function hemBand(): THREE.BufferGeometry {
  const rows: [number, number][] = [[0, 0.112], [0, 0.135], [0, 0.158], [0, 0.182], [0, 0.205]];
  const geometry = revolve(rows, 96, (a, y, _r, out) => onRobe(a, y, 0.0045, out));
  return part(geometry, BAND, { kind: KIND.band, repeats: 6 });
}

/** A patch mended onto the robe low on its back, darker cloth stitched round with pale thread: a traveller's wear. */
function patch(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const center = { a: Math.PI - 0.62, y: 0.27 }, halfA = 0.13, halfY = 0.055, across = 8, along = 6;
  const cloth = robeGrid(across, along, false, (i, j, point) => {
    // A slightly skewed rectangle, as if sewn on by hand.
    const v = i / along, u = j / across, a = center.a + (u * 2 - 1) * halfA + (v - 0.5) * 0.03, y = center.y + (v * 2 - 1) * halfY + (u - 0.5) * 0.008;
    onRobe(a, y, 0.0035, point);
    return [u, v];
  });
  parts.push(part(cloth, PATCH, { kind: KIND.wool }));
  // Running stitches round its edge.
  const stitch = (a: number, y: number, along: THREE.Vector3): void => {
    const at = onRobe(a, y, 0.0055), dash = new THREE.BoxGeometry(0.011, 0.0028, 0.0028);
    dash.lookAt(along); dash.translate(at.x, at.y, at.z);
    parts.push(part(dash, THREAD, { kind: KIND.leather }));
  };
  const inset = 0.012;
  for (let k = 0; k <= 10; k++) {
    const a = center.a - halfA + inset + (2 * (halfA - inset)) * (k / 10);
    for (const y of [center.y - halfY + inset, center.y + halfY - inset]) stitch(a, y, new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)));
  }
  for (let k = 1; k < 4; k++) {
    const y = center.y - halfY + inset + (2 * (halfY - inset)) * (k / 4);
    for (const a of [center.a - halfA + inset * 2.4, center.a + halfA - inset * 2.4]) stitch(a, y, new THREE.Vector3(0, 1, 0));
  }
  const result = mergeGeometries(parts); parts.forEach(piece => piece.dispose()); return result;
}

/** An embroidered band down the front of the robe, from the cowl to the hem band. */
function frontBand(): THREE.BufferGeometry {
  const across = 6, along = 28, top = 0.64, bottom = 0.21, half = 0.1;
  const geometry = robeGrid(across, along, true, (i, j, point) => {
    const t = i / along, y = top + (bottom - top) * t, a = -half + (2 * half) * (j / across);
    onRobe(a, y, 0.005, point);
    return [t, j / across];
  });
  return part(geometry, BAND, { kind: KIND.band, repeats: 2 });
}

/**
 * A grid of cloth laid on the robe, `along` + 1 rows of `across` + 1 points (`place` puts row i, column j and gives its
 * uv), wound to face out of the robe (`flip` for a grid whose rows run the other way round it).
 */
function robeGrid(across: number, along: number, flip: boolean, place: (i: number, j: number, point: THREE.Vector3) => [number, number]): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], point = new THREE.Vector3();
  for (let i = 0; i <= along; i++) for (let j = 0; j <= across; j++) {
    const [u, v] = place(i, j, point);
    positions.push(point.x, point.y, point.z); uvs.push(u, v);
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
    const a = i * (across + 1) + j, b = a + 1, c = a + across + 1, d = c + 1;
    if (flip) indices.push(a, c, b, b, c, d); else indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// --- The hood ---------------------------------------------------------------------------------------------------------

/**
 * The hood's side, from under the head (closed: Oct 13 2026, Ricardo: it was "open at the bottom, looks weird when he
 * looks upwards"; it now rounds in under the head like a sack, so it turns any way) through the rim that rests on the
 * cowl up to the crown, then on along its soft tip: above `CROWN` the second number is the distance along the tip's
 * spine, not a height. The tip tapers to a neck and ends in a round, slightly fuller bulb (a nightcap's end, never a
 * point).
 */
const HOOD_SIDE = [[0, 0.62], [0.066, 0.6229], [0.1275, 0.6314], [0.18, 0.645], [0.221, 0.6625], [0.246, 0.683], [0.255, 0.705], [0.287, 0.732], [0.306, 0.765], [0.318, 0.8], [0.323, 0.84], [0.324, 0.88], [0.32, 0.92], [0.312, 0.96], [0.298, 1.0],
  [0.278, 1.04], [0.255, 1.08], [0.228, 1.12], [0.198, 1.16], [0.169, 1.2], [0.143, 1.24], [0.121, 1.28], [0.104, 1.32], [0.091, 1.36], [0.082, 1.4],
  [0.076, 1.44], [0.074, 1.47], [0.075, 1.5], [0.0685, 1.5317], [0.0505, 1.5572], [0.0265, 1.5713], [0, 1.575]] as const;
/** Where the tip leaves the crown and starts to bend; how long its spine is. */
export const CROWN = 1.04;
const TIP_LENGTH = 1.575 - CROWN;
/** The face opening: an ellipse on the hood's front, ±FACE_A radians wide and ±FACE_H tall round FACE_Y. */
const FACE_A = 0.98, FACE_H = 0.172, FACE_Y = 0.905;

/** How far into the face opening (a, y) is: above 0 inside, 0 on its edge. */
const faceDepth = (a: number, y: number): number => 1 - (a / FACE_A) ** 2 - ((y - FACE_Y) / FACE_H) ** 2;

/** Soft folds where the hood's cloth gathers: creased round the tip's base, draped folds down the back and sides. */
function hoodFold(a: number, y: number): number {
  const tip = Math.sin(a * 5 + 0.4) * smooth(y, 1.0, 1.2) * (1 - smooth(y, 1.3, 1.44));
  const drape = (0.6 * Math.sin(a * 4 + 1.1) + 0.4 * Math.sin(a * 7 + 2.3)) * smooth(y, 0.72, 0.86) * (1 - smooth(y, 1.08, 1.3)) * (0.4 + 0.6 * Math.max(0, -Math.cos(a)));
  return tip * 0.045 + drape * 0.042;
}

/** Angular distance from the middle of the back, where the hood's two halves are sewn together. */
const fromBack = (a: number): number => Math.PI - Math.abs(a);

/** The hood's surface at (a, y) before the opening is pressed in: folded, fuller behind, a seam ridge up the back. */
function hoodRadius(a: number, y: number): number {
  const fuller = 1 + 0.045 * Math.max(0, -Math.cos(a)) * smooth(y, 0.76, 1.0);
  const seam = 0.006 * Math.exp(-((fromBack(a) / 0.035) ** 2)) * smooth(y, 0.72, 0.8) * (1 - smooth(y, 1.44, 1.52));
  return profileAt(HOOD_SIDE, y) * (1 + hoodFold(a, y)) * fuller + seam;
}

/**
 * The tip's spine: it rises off the crown, then bends over backward and to the right, until its end hangs well out
 * over the back.
 */
const { bendTip, tipWeight } = makeHoodSpine({
  crown: CROWN, length: TIP_LENGTH, steps: 96, lean: new THREE.Vector3(0.62, 0, -0.78),
  bend: s => 2.05 * smooth(s, 0.02, 0.47),
});

function hood(): THREE.BufferGeometry {
  const rows = HOOD_SIDE.map(([r, y]) => [r, y] as [number, number]);
  const flops: number[] = [], inside: number[] = [];
  const geometry = revolve(rows, 56, (a, y, r, out, index) => {
    // The opening is pressed into the hood, a hollow round the face.
    const depth = faceDepth(a, y), hollow = depth > 0 ? smooth(depth, 0, 0.3) : 0;
    const radius = r === 0 ? 0 : hoodRadius(a, y) * (1 - 0.5 * hollow);
    out.set(Math.sin(a) * radius, y, Math.cos(a) * radius);
    bendTip(out, y);
    flops[index] = tipWeight(y); inside[index] = hollow;
  });
  return part(geometry, ROBE, { kind: KIND.wool, flop: i => flops[i], shade: (i, x, y, z) => {
    // Darker inside the opening and in the folds' valleys, lighter on their ridges and along the seam.
    const a = Math.atan2(x, z), fold = hoodFold(a, y) / 0.055;
    const tone = (0.9 + 0.1 * smooth(y, 1.0, 1.3) - 0.05 * smooth(y, 1.46, 1.575)) * (1 + fold * 0.35) * (1 + 0.12 * Math.exp(-((fromBack(a) / 0.04) ** 2)))
      // (Its underside, in the cowl's shade.)
      * THREE.MathUtils.lerp(0.6, 1, smooth(y, 0.62, 0.705));
    return THREE.MathUtils.lerp(tone, HOOD_INSIDE.r / ROBE.r, inside[i]);
  } });
}

/** The rolled, embroidered rim round the face opening. */
function hoodRim(): THREE.BufferGeometry {
  const centers: THREE.Vector3[] = [], normals: THREE.Vector3[] = [], steps = 72;
  for (let s = 0; s < steps; s++) {
    const t = s / steps * Math.PI * 2, a = FACE_A * Math.cos(t), y = FACE_Y + FACE_H * Math.sin(t), r = hoodRadius(a, y) + 0.012;
    const point = new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
    bendTip(point, y);
    centers.push(point); normals.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a)));
  }
  return part(sweep(centers, normals, 0.034, 0.026, 14, { closed: true }), BAND, { kind: KIND.band, repeats: 4 });
}

/** The dark, glossy head inside the hood (the eyes are their own mesh, on its front). */
function head(): THREE.BufferGeometry {
  return part(new THREE.SphereGeometry(0.2, 28, 20).translate(0, FACE_Y, 0.055), FACE, { kind: KIND.face });
}

// --- The cowl -----------------------------------------------------------------------------------------------------------

/** A rust cowl wrapped twice round the neck, rucked into small folds, one end hanging down the back on the left. */
function cowl(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const wrap = (major: number, minor: number, y: number, tiltX: number, tiltZ: number, seed: number): THREE.BufferGeometry => {
    const torus = new THREE.TorusGeometry(major, minor, 16, 56);
    const p = torus.getAttribute('position'), n = torus.getAttribute('normal'), uv = torus.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      // Rucks: small folds round the wrap, offset across the tube so they twist a little.
      const ruck = 0.0095 * Math.sin(uv.getX(i) * Math.PI * 2 * 11 + uv.getY(i) * Math.PI * 2 * 1.5 + seed) + 0.004 * Math.sin(uv.getX(i) * Math.PI * 2 * 23 + seed * 3);
      p.setXYZ(i, p.getX(i) + n.getX(i) * ruck, p.getY(i) + n.getY(i) * ruck, p.getZ(i) + n.getZ(i) * ruck);
    }
    torus.rotateX(Math.PI / 2).rotateX(tiltX).rotateZ(tiltZ).translate(0, y, 0.01);
    torus.computeVertexNormals();
    return torus;
  };
  parts.push(part(wrap(0.212, 0.068, 0.708, 0.12, 0, 0.3), SCARF, { kind: KIND.wool, shade: (_i, _x, y) => 0.85 + 0.25 * smooth(y, 0.66, 0.76) }));
  parts.push(part(wrap(0.226, 0.06, 0.646, -0.06, 0.07, 1.7), SCARF, { kind: KIND.wool, shade: (_i, _x, y) => 0.78 + 0.22 * smooth(y, 0.62, 0.69) }));
  // The hanging end: a flat, wrinkled length of cloth down the back on the left, with a short fringe.
  const path = spline([new THREE.Vector3(-0.15, 0.67, -0.12), new THREE.Vector3(-0.205, 0.6, -0.16), new THREE.Vector3(-0.225, 0.5, -0.172), new THREE.Vector3(-0.228, 0.42, -0.168)], 6);
  const normals = path.map(c => new THREE.Vector3(c.x, 0, c.z).normalize());
  const tail = sweep(path, normals, 0.046, 0.012, 12, { size: (i, around) => 1 + 0.08 * Math.sin(i * 1.7 + around * 9) });
  parts.push(part(tail, SCARF, { kind: KIND.wool, flop: i => 0.3 + (i / tail.getAttribute('position').count) * 0.5, shade: (_i, _x, y) => 0.8 + 0.2 * smooth(y, 0.42, 0.6) }));
  const end = path[path.length - 1], dir = new THREE.Vector3(end.x, 0, end.z).normalize(), across = new THREE.Vector3(-dir.z, 0, dir.x);
  for (let k = 0; k < 7; k++) {
    const offset = (k / 6 - 0.5) * 0.08, tassel = new THREE.CapsuleGeometry(0.0045, 0.03, 2, 5);
    tassel.translate(end.x + across.x * offset, end.y - 0.022, end.z + across.z * offset);
    parts.push(part(tassel, SCARF, { kind: KIND.wool, shade: () => 0.85 }));
  }
  return mergeGeometries(parts);
}

// --- The pack ------------------------------------------------------------------------------------------------------------

/**
 * The pack's own frame: its centre on the back, tilted so its foot leans out over the robe's flare (the soft cloak
 * gives a little where it presses in). Built in this frame, so every strap, stitch and pocket stays where it belongs.
 */
const PACK_FRAME = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.5, -0.33), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.28), new THREE.Vector3(1, 1, 1));
const PACK = { width: 0.34, height: 0.36, depth: 0.17 } as const;
/** Where the little lantern hangs from the pack (its hook), in the body's space: under the pack's right foot. */
export const LANTERN_HOOK = new THREE.Vector3(-0.13, -PACK.height / 2 + 0.006, -PACK.depth / 2 + 0.02).applyMatrix4(PACK_FRAME);

function pack(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, color: THREE.Color, kind: number, shade?: PartOptions['shade']): void => {
    parts.push(part(geometry.applyMatrix4(PACK_FRAME), color, { kind, shade }));
  };
  const leather = (geometry: THREE.BufferGeometry, color = LEATHER): void => add(geometry, color, KIND.leather);
  const brass = (geometry: THREE.BufferGeometry): void => add(geometry, BRASS, KIND.brass);
  const halfW = PACK.width / 2, halfH = PACK.height / 2, back = -PACK.depth / 2;
  // The satchel, a little paler where it bulges and is rubbed.
  add(roundedBox(PACK.width, PACK.height, PACK.depth, 0.3), LEATHER, KIND.leather, (_i, x, y, z) => {
    const local = new THREE.Vector3(x, y, z).applyMatrix4(new THREE.Matrix4().copy(PACK_FRAME).invert());
    return 0.88 + 0.22 * (1 - Math.min(1, Math.abs(local.x) / halfW)) * (1 - Math.min(1, Math.abs(local.y) / halfH));
  });
  // The flap: over the top and down the back to below the middle, its edge stitched.
  const flapTop = halfH + 0.01, flapBottom = -0.04, flapHeight = flapTop - flapBottom, flapMiddle = (flapTop + flapBottom) / 2;
  leather(roundedBox(PACK.width + 0.014, flapHeight, 0.03, 0.5).translate(0, flapMiddle, back - 0.008), LEATHER_DARK);
  leather(roundedBox(PACK.width + 0.014, 0.03, PACK.depth + 0.012, 0.5).translate(0, halfH - 0.005, -0.004), LEATHER_DARK);
  const flapBack = back - 0.023;
  for (let x = -halfW + 0.022; x <= halfW - 0.021; x += 0.022) leather(new THREE.BoxGeometry(0.012, 0.0035, 0.003).translate(x, flapBottom + 0.014, flapBack - 0.0012), THREAD);
  for (const side of [-1, 1]) for (let y = flapBottom + 0.032; y <= flapTop - 0.03; y += 0.022) leather(new THREE.BoxGeometry(0.0035, 0.012, 0.003).translate(side * (halfW - 0.01), y, flapBack - 0.0012), THREAD);
  // Two straps down the flap, buckled to straps on the body, their ends riveted.
  for (const side of [-1, 1]) {
    const x = side * 0.08, buckle = flapBottom - 0.01;
    leather(new THREE.BoxGeometry(0.04, flapTop - buckle, 0.008).translate(x, (flapTop + buckle) / 2, flapBack - 0.004), LEATHER_DARK);
    leather(new THREE.BoxGeometry(0.04, 0.1, 0.008).translate(x, buckle - 0.045, back - 0.003), LEATHER_DARK);
    for (const [w, h, dx, dy] of [[0.058, 0.007, 0, 0.018], [0.058, 0.007, 0, -0.018], [0.007, 0.043, 0.0255, 0], [0.007, 0.043, -0.0255, 0]]) {
      brass(new THREE.BoxGeometry(w, h, 0.007).translate(x + dx, buckle + dy, flapBack - 0.01));
    }
    brass(new THREE.BoxGeometry(0.0045, 0.032, 0.0045).translate(x, buckle, flapBack - 0.014));
    brass(new THREE.SphereGeometry(0.006, 8, 6).translate(x, flapTop - 0.04, flapBack - 0.009));
    brass(new THREE.SphereGeometry(0.006, 8, 6).translate(x, buckle - 0.08, back - 0.009));
  }
  // Side pockets with their own flaps and brass snaps.
  for (const side of [-1, 1]) {
    leather(roundedBox(0.064, 0.16, 0.11, 0.35).translate(side * (halfW + 0.03), -0.05, 0));
    leather(roundedBox(0.072, 0.05, 0.118, 0.5).translate(side * (halfW + 0.033), 0.03, 0), LEATHER_DARK);
    brass(new THREE.SphereGeometry(0.0072, 8, 6).translate(side * (halfW + 0.068), 0.014, 0));
  }
  // A carrying loop on top, and the ring the lantern hangs from.
  leather(new THREE.TorusGeometry(0.042, 0.008, 6, 16, Math.PI).translate(0, halfH + 0.012, 0), LEATHER_DARK);
  brass(new THREE.TorusGeometry(0.012, 0.0028, 6, 12).rotateY(Math.PI / 2).translate(-0.13, -halfH + 0.012, back + 0.02));
  return mergeGeometries(parts);
}

/** Straps stay on the shoulders while the suspended pack moves beneath its upper attachment. */
function shoulderStraps(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const path = spline([[Math.PI - 0.34, 0.64], [Math.PI / 2 + 0.55, 0.69], [Math.PI / 2, 0.69], [0.82, 0.6], [0.6, 0.47], [0.66, 0.37]]
      .map(([a, y]) => onRobe(side * a, y, 0.006)), 5);
    const normals = path.map(c => new THREE.Vector3(c.x, 0, c.z).normalize());
    parts.push(part(sweep(path, normals, 0.019, 0.0045, 8), LEATHER_DARK, { kind: KIND.leather }));
  }
  return mergeGeometries(parts);
}

export const HEAD_PIVOT = new THREE.Vector3(0, 0.705, 0);
export const PACK_PIVOT = new THREE.Vector3(0, 0.64, -0.26);

/** Torso and shoulder straps, hung on the robe's cloth. The head and suspended pack each have their own motion. */
export function bodyGeometry(): THREE.BufferGeometry {
  return clothCoordinates(assemble([robe(), hemBand(), frontBand(), patch(), cowl(), shoulderStraps()]));
}

export function headGeometry(): THREE.BufferGeometry {
 const pieces:THREE.BufferGeometry[]=[];
 function tuft(x:number,y:number,z:number,rx:number,ry:number,rz:number,c:number,kind:PartOptions['kind']=KIND.wool,w=0){
   pieces.push(part(new THREE.SphereGeometry(1,14,10).scale(rx,ry,rz).translate(x,y,z),new THREE.Color(c),{kind,flop:()=>w}));
 }
 tuft(0,.91,.041,.244,.227,.21,0xffbf87,KIND.face);
 tuft(0,.915,-.058,.281,.266,.213,0x803e21);
 tuft(0,1.124,-.032,.31,.25,.302,0xc62939);
 tuft(0,1.072,-.006,.337,.084,.314,0xb9132b);
 for(let j=0;j<38;j++){const a=j*Math.PI/19;tuft(.322*Math.sin(a),1.063,.302*Math.cos(a),.027,.064,.027,0xd12135)}
 tuft(-.022,1.43,-.058,.142,.143,.142,0xe7343a,KIND.wool,.81);
 tuft(0,.877,.255,.021,.021,.017,0xdf844f,KIND.face);
 for(const side of [-1,1]){
   tuft(.127*side,.859,.213,.041,.024,.012,0xf07d62,KIND.face);
   for(let i=0;i<5;i++)tuft(side*(.2+i*.047),.894-.044*i,.022+i*.018,.077-i*.005,.073,.063,i===4?0xc82c39:0x9e4d28);
   tuft(side*.432,.713,.12,.058,.055,.055,0x733119);
   tuft(side*.188,.99,.129,.061,.093,.051,0x8a4226);
 }
 for(let i=-3;i<=3;i++)tuft(.009*i,.829+.001*i*i,.237,.008,.005,.009,0x752327,KIND.face);
 for(let j=0;j<18;j++)tuft(.214*Math.sin(j*Math.PI/9),.71,.19*Math.cos(j*Math.PI/9),.066,.058,.065,0xffeacf);
 return assemble(pieces).translate(0,-HEAD_PIVOT.y,0);
}

export function backpackGeometry(): THREE.BufferGeometry {
  return assemble([pack(), ...packDetails(PACK_FRAME)]).translate(-PACK_PIVOT.x, -PACK_PIVOT.y, -PACK_PIVOT.z);
}

/** The little brass lantern (cold: the Keeper carries no light), hanging from its bail at the origin. */
export function lanternGeometry(): THREE.BufferGeometry {
  const brass = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => part(geometry, BRASS, { kind: KIND.brass });
  const parts = [
    brass(new THREE.TorusGeometry(0.019, 0.0024, 6, 14, Math.PI).translate(0, -0.021, 0)),
    brass(new THREE.SphereGeometry(0.006, 8, 6).translate(0, -0.024, 0)),
    brass(new THREE.ConeGeometry(0.03, 0.022, 14).translate(0, -0.035, 0)),
    brass(new THREE.CylinderGeometry(0.031, 0.031, 0.004, 14).translate(0, -0.048, 0)),
    part(new THREE.CylinderGeometry(0.023, 0.023, 0.05, 14).translate(0, -0.075, 0), GLASS, { kind: KIND.glass }),
    brass(new THREE.CylinderGeometry(0.031, 0.029, 0.009, 14).translate(0, -0.104, 0)),
    brass(new THREE.SphereGeometry(0.0065, 8, 6).translate(0, -0.112, 0)),
  ];
  for (let k = 0; k < 4; k++) {
    const angle = Math.PI / 4 + k * Math.PI / 2;
    parts.push(brass(new THREE.BoxGeometry(0.004, 0.052, 0.004).translate(Math.cos(angle) * 0.025, -0.075, Math.sin(angle) * 0.025)));
  }
  return assemble(parts);
}

// --- Arms and the box ---------------------------------------------------------------------------------------------------

/** Where the hands hold the box, in the arms' space (the shoulder pivot is the origin). */
export const HAND = { x: 0.152, y: -0.178, z: 0.268 } as const;

/** Where each arm hinges, relative to the arms' common pivot (SHOULDER in the view): the top of the sleeve. */
export const ARM_ROOT = { x: 0.2, y: -0.005, z: -0.02 } as const;

/** One arm (side -1 or 1), built round its own shoulder so it can swing on its own: throwing, cranking. */
export function armGeometry(side: -1 | 1): THREE.BufferGeometry {
  return armsGeometry([side]).translate(-side * ARM_ROOT.x, -ARM_ROOT.y, -ARM_ROOT.z);
}

/** Wide wool sleeves flaring to embroidered cuffs, and leather mittens with a thumb. */
function armsGeometry(sides: readonly (-1 | 1)[] = [-1, 1]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of sides) {
    const path = spline([new THREE.Vector3(side * 0.2, -0.005, -0.02), new THREE.Vector3(side * 0.228, -0.085, 0.085), new THREE.Vector3(side * 0.2, -0.14, 0.19),
      new THREE.Vector3(side * 0.168, -0.163, 0.236)], 4);
    const last = path.length - 1;
    const normals = path.map(() => new THREE.Vector3(side, 0.4, 0).normalize());
    // Flaring toward the cuff, with soft wrinkles at the elbow.
    const radius = (i: number): number => { const t = i / last; return (0.06 + 0.024 * t ** 1.5) * (1 + 0.05 * Math.sin(t * Math.PI * 8) * Math.exp(-(((t - 0.4) / 0.18) ** 2))); };
    parts.push(part(sweep(path, normals, 1, 1, 16, { size: radius }), ROBE, { kind: KIND.wool, shade: (_i, _x, y) => 0.82 + 0.2 * smooth(y, -0.17, -0.02) }));
    // The cuff: an embroidered band round the end of the sleeve, a little proud of it.
    const cuffPath = path.slice(last - 2), cuffNormals = normals.slice(last - 2);
    parts.push(part(sweep(cuffPath, cuffNormals, 1, 1, 24, { size: i => radius(last - 2 + i) + 0.005, swapUv: true }), BAND, { kind: KIND.band, repeats: 3 }));
    // Inside the sleeve's mouth: dark.
    const mouth = new THREE.CircleGeometry(radius(last) * 0.95, 16);
    mouth.lookAt(path[last].clone().sub(path[last - 1]));
    mouth.translate(path[last].x, path[last].y, path[last].z);
    parts.push(part(mouth, HOOD_INSIDE, { kind: KIND.wool }));
    // The mitten and its thumb.
    parts.push(part(new THREE.SphereGeometry(0.05, 16, 12).scale(0.86, 1, 1.18).translate(side * HAND.x, HAND.y, HAND.z), GLOVE, { kind: KIND.leather }));
    const thumb = new THREE.CapsuleGeometry(0.015, 0.024, 4, 8).rotateX(-0.6).rotateZ(side * 0.5).translate(side * (HAND.x - 0.022), HAND.y + 0.035, HAND.z + 0.025);
    parts.push(part(thumb, GLOVE, { kind: KIND.leather }));
  }
  return assemble(parts);
}

/** The music box: a wooden chest on brass feet, framed panels, brass corners and a carved medallion; inside, red velvet and the brass drum. */
export function musicBoxGeometry(): THREE.BufferGeometry {
  const red = new THREE.Color(0xb12026), gold = new THREE.Color(0xffc351);
  const pieces = [
    part(new THREE.CylinderGeometry(.118,.135,.093,28).translate(0,.052,0),red,{kind:KIND.wood}),
    part(new THREE.CylinderGeometry(.124,.125,.012,28).translate(0,.099,0),gold,{kind:KIND.brass}),
    part(new THREE.CylinderGeometry(.138,.138,.012,28).translate(0,.008,0),gold,{kind:KIND.brass}),
    part(new THREE.SphereGeometry(.11,16,8).scale(1,.25,1).translate(0,.1,0),THREAD,{kind:KIND.wool}),
    part(new THREE.OctahedronGeometry(.023).translate(0,.307,0),gold,{kind:KIND.brass})
  ];
  for(let i=0;i<3;i++)pieces.push(part(new THREE.ConeGeometry(.085-.016*i,.11,12).translate(0,.171+i*.045,0),new THREE.Color(0x1b6944),{kind:KIND.wood}));
  for(let i=0;i<8;i++)pieces.push(part(new THREE.SphereGeometry(.009,6,5).translate(Math.sin(i*2)*.055,.154+i*.014,Math.cos(i*2)*.055),gold,{kind:KIND.brass}));
  return assemble(pieces);
}

/** The lid, hinged at its back edge (the group origin): a raised panel, brass edging and rosette, velvet beneath, a latch. */
export function lidGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const brass = (geometry: THREE.BufferGeometry): void => { parts.push(part(geometry, BRASS, { kind: KIND.brass })); };
  parts.push(part(new THREE.BoxGeometry(0.25, 0.022, 0.18).translate(0, 0.011, 0.09), WOOD, { kind: KIND.wood }));
  parts.push(part(new THREE.BoxGeometry(0.19, 0.008, 0.12).translate(0, 0.026, 0.09), WOOD, { kind: KIND.wood, shade: () => 1.15 }));
  brass(new THREE.BoxGeometry(0.25, 0.008, 0.006).translate(0, 0.017, 0.18));
  for (const x of [-1, 1]) brass(new THREE.BoxGeometry(0.006, 0.008, 0.18).translate(x * 0.125, 0.017, 0.09));
  brass(new THREE.CylinderGeometry(0.022, 0.022, 0.004, 20).translate(0, 0.031, 0.09));
  brass(new THREE.SphereGeometry(0.007, 8, 6).scale(1, 0.6, 1).translate(0, 0.034, 0.09));
  brass(new THREE.BoxGeometry(0.03, 0.02, 0.005).translate(0, 0.002, 0.184));
  parts.push(part(new THREE.BoxGeometry(0.22, 0.003, 0.15).translate(0, -0.0015, 0.09), LINING, { kind: KIND.lining }));
  return assemble(parts);
}

/** The winding key on the box's right side: a brass shaft and bent arm with a wooden knob. */
export function crankGeometry(): THREE.BufferGeometry {
  return assemble([
    part(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 12).rotateZ(Math.PI / 2).translate(0.004, 0, 0), BRASS, { kind: KIND.brass }),
    part(new THREE.CylinderGeometry(0.0065, 0.0065, 0.045, 8).rotateZ(Math.PI / 2).translate(0.025, 0, 0), BRASS, { kind: KIND.brass }),
    part(new THREE.BoxGeometry(0.01, 0.07, 0.012).translate(0.048, 0.03, 0), BRASS, { kind: KIND.brass }),
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.032, 12).rotateZ(Math.PI / 2).translate(0.066, 0.062, 0), WOOD, { kind: KIND.wood }),
    part(new THREE.SphereGeometry(0.0068, 8, 6).translate(0.083, 0.062, 0), BRASS, { kind: KIND.brass }),
  ]);
}

/** A soft leather boot with a dark sole. */
export function bootGeometry(): THREE.BufferGeometry {
  return assemble([
    part(new THREE.SphereGeometry(0.085, 18, 12).scale(0.82, 0.62, 1.28).translate(0, 0.05, 0), LEATHER, { kind: KIND.leather }),
    part(new THREE.CylinderGeometry(0.07, 0.07, 0.016, 18).scale(0.84, 1, 1.3).translate(0, 0.008, 0.004), SOLE, { kind: KIND.leather }),
    part(new THREE.TorusGeometry(0.068, 0.005, 5, 20).rotateX(Math.PI / 2).scale(0.85, 1, 1.31).translate(0, 0.022, 0.004), THREAD, { kind: KIND.leather }),
  ]);
}
