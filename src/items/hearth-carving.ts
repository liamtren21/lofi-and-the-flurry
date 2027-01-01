import * as THREE from 'three';

/** How far up his skin the ground's contact darkening reaches (m): he sits heavy in the earth. */
export const JACK_FOOT = 1.3;

/**
 * A triangular cut (an eye, the nose), in units of the radius: its base runs from corner to corner (`cx`, `hw` its
 * middle and half width, `y0` its height there, `tilt` how much it rises toward the right corner), its peak stands
 * `height` above it at `apex` across (-1 the left corner … 1 the right), and `inner` is the side his nose is on.
 */
export interface Feature { cx: number; hw: number; y0: number; tilt: number; apex: number; height: number; inner: number }

function feature(left: readonly [number, number], right: readonly [number, number], peak: readonly [number, number], inner: number): Feature {
  const cx = (left[0] + right[0]) / 2, hw = (right[0] - left[0]) / 2, y0 = (left[1] + right[1]) / 2, tilt = (right[1] - left[1]) / 2;
  const apex = (peak[0] - cx) / hw;
  return { cx, hw, y0, tilt, apex, height: peak[1] - y0 - tilt * apex, inner };
}

/**
 * The carved face. Not quite a mirror: his right eye a little bigger with its inner corner dipped, the grin's corners
 * lifted into a smile and one broad square tooth, so he reads as a kindly old face, not a villain's.
 */
export const EYES: readonly [Feature, Feature] = [feature([-0.47, 0.13], [-0.14, 0.13], [-0.3, 0.42], 1), feature([0.13, 0.1], [0.5, 0.13], [0.31, 0.45], -1)];
export const NOSE = feature([-0.08, -0.02], [0.08, -0.02], [0, 0.11], 0);
/** The grin's upper and lower lips, each from the left corner to the right. */
const UPPER: readonly (readonly [number, number])[] = [[-0.6, -0.03], [-0.43, -0.17], [-0.33, -0.1], [-0.24, -0.21], [-0.08, -0.24], [-0.08, -0.16], [0.07, -0.16],
  [0.07, -0.24], [0.24, -0.21], [0.33, -0.1], [0.42, -0.17], [0.55, -0.05]];
const LOWER: readonly (readonly [number, number])[] = [[-0.6, -0.03], [-0.48, -0.31], [-0.26, -0.43], [-0.13, -0.37], [0, -0.45], [0.13, -0.37], [0.26, -0.43], [0.47, -0.31],
  [0.55, -0.05]];
/**
 * The grin as a strip of texels across his face (`from`…`to`, with room past the corners), its smile's middle and
 * half reach (for the corners' droop), and where it purses into an 'O'.
 */
export const GRIN = { from: -0.66, to: 0.62, texels: 160, middle: -0.025, reach: 0.575, o: [-0.01, -0.29] } as const;
/** How far a sleeper's closed eye sags in the middle. */
export const SAG = 0.05;
/** The patch floats this far (metres) over the skin it copies. */
const LIFT = 0.006;

/** A lip's height at x (between its points; a vertical step is taken from its left side). */
function along(lip: readonly (readonly [number, number])[], x: number): number {
  for (let i = 1; i < lip.length; i++) {
    const a = lip[i - 1], b = lip[i];
    if (b[0] > a[0] && x >= a[0] && x <= b[0]) return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
  }
  return lip[lip.length - 1][1];
}

/**
 * The grin at rest, texel by texel: the lips' middle line, half the gap between them (below zero past the corners,
 * so the lips stay shut there) and how both slope (per unit across), for the face's shader to part and bend.
 */
export function grinProfile(): THREE.DataTexture {
  const { from, to, texels } = GRIN, step = (to - from) / texels, left = UPPER[0], right = UPPER[UPPER.length - 1];
  const middle = new Float32Array(texels), half = new Float32Array(texels);
  for (let i = 0; i < texels; i++) {
    const x = from + step * (i + 0.5);
    if (x <= left[0] || x >= right[0]) {
      const corner = x <= left[0] ? left : right;
      middle[i] = corner[1]; half[i] = -Math.abs(x - corner[0]) * 1.2;
    } else {
      const up = along(UPPER, x), down = along(LOWER, x);
      middle[i] = (up + down) / 2; half[i] = (up - down) / 2;
    }
  }
  const data = new Uint16Array(texels * 4);
  for (let i = 0; i < texels; i++) {
    const a = Math.max(0, i - 1), b = Math.min(texels - 1, i + 1), run = (b - a) * step;
    const texel = [middle[i], half[i], (middle[b] - middle[a]) / run, (half[b] - half[a]) / run];
    for (let c = 0; c < 4; c++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(texel[c]);
  }
  const texture = new THREE.DataTexture(data, texels, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false; texture.needsUpdate = true;
  return texture;
}

/**
 * Where his face can open at its widest, sleepiest, gaping or frowning, with the skin its glow spills onto around
 * it: boxes (x0, x1, y0, y1) in units of the radius.
 */
function reaches(): [number, number, number, number][] {
  const margin = 0.07, boxes: [number, number, number, number][] = [];
  for (const cut of [...EYES, NOSE]) {
    boxes.push([cut.cx - cut.hw - margin, cut.cx + cut.hw + margin, cut.y0 - Math.abs(cut.tilt) - SAG - margin, cut.y0 + Math.abs(cut.tilt) + cut.height * 1.35 + margin]);
  }
  boxes.push([GRIN.from - 0.03, GRIN.to + 0.03, -0.6, 0.12]);
  return boxes;
}

/**
 * The skin over his face as a patch of its own, a hair above the shell: a copy of the shell's front triangles (every
 * one that reaches where a cut can open), so its colour, normals and pores are the pumpkin's and, where nothing is cut,
 * it is the pumpkin; `skin` keeps the point on the shell under each corner. Its shader cuts the face through it
 * (`JackFace`), straight back from his face, so the walls of the ribs are cut too where they cross a cut.
 */
export function carveHearth(shell: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const position = shell.getAttribute('position'), normals = shell.getAttribute('normal'), colors = shell.getAttribute('color'), index = shell.getIndex();
  const boxes = reaches().map(box => box.map(edge => edge * radius));
  const kept = new Map<number, number>(), faces: number[] = [], corners = [0, 0, 0];
  for (let i = 0; i < (index ? index.count : position.count); i += 3) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, front = true;
    for (let c = 0; c < 3; c++) {
      const v = index ? index.getX(i + c) : i + c, x = position.getX(v), y = position.getY(v);
      corners[c] = v; front &&= position.getZ(v) > radius * 0.25;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (!front || !boxes.some(box => x1 >= box[0] && x0 <= box[1] && y1 >= box[2] && y0 <= box[3])) continue;
    for (const v of corners) {
      let at = kept.get(v);
      if (at === undefined) { at = kept.size; kept.set(v, at); }
      faces.push(at);
    }
  }
  const skin = new Float32Array(kept.size * 3), lifted = new Float32Array(kept.size * 3), normal = new Float32Array(kept.size * 3), color = new Float32Array(kept.size * 3);
  for (const [v, at] of kept) {
    const nx = normals.getX(v), ny = normals.getY(v), nz = normals.getZ(v), x = position.getX(v), y = position.getY(v), z = position.getZ(v);
    skin.set([x, y, z], at * 3); lifted.set([x + nx * LIFT, y + ny * LIFT, z + nz * LIFT], at * 3);
    normal.set([nx, ny, nz], at * 3); color.set([colors.getX(v), colors.getY(v), colors.getZ(v)], at * 3);
  }
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position', new THREE.BufferAttribute(lifted, 3));
  patch.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  patch.setAttribute('color', new THREE.BufferAttribute(color, 3));
  patch.setAttribute('skin', new THREE.BufferAttribute(skin, 3));
  patch.setIndex(faces);
  return patch;
}
