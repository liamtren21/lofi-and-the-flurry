import * as THREE from 'three';
import { dataTexture } from '../render/data-texture.js';

/** Frames in one wingbeat, and the size of each (texels). */
export const BAT_FRAMES = 8;
const WIDTH = 64, HEIGHT = 32, SAMPLES = 4;

type Point = readonly [number, number];

/** One wing (the right one; mirrored for the left) at wing position `f`, -1 (swept down) … 1 (raised high). */
function wing(f: number): Point[] {
  const tips: Point[] = [[0.93, -0.02 + 0.4 * f], [0.76, -0.2 + 0.3 * f], [0.57, -0.26 + 0.2 * f], [0.38, -0.23 + 0.1 * f]];
  const outline: Point[] = [[0.07, 0.03], [0.5, 0.17 + 0.2 * f], tips[0]];
  // The edge between the finger tips curves back up toward the arm: the scalloped hem of a bat's wing.
  for (let i = 1; i < tips.length; i++) {
    const a = tips[i - 1], b = tips[i];
    outline.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.085], b);
  }
  outline.push([0.2, -0.19], [0.07, -0.17]);
  return outline;
}

/** A polygon as flat coordinates and its bounds (a point outside them needs no edge tests). */
interface Shape { xs: Float64Array; ys: Float64Array; minX: number; maxX: number; minY: number; maxY: number }

function shape(points: readonly Point[]): Shape {
  const xs = Float64Array.from(points, p => p[0]), ys = Float64Array.from(points, p => p[1]);
  return { xs, ys, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Even-odd test of (x, y) against the polygon. */
function inside(polygon: Shape, x: number, y: number): boolean {
  if (x < polygon.minX || x > polygon.maxX || y < polygon.minY || y > polygon.maxY) return false;
  const xs = polygon.xs, ys = polygon.ys;
  let hit = false;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
    const xi = xs[i], yi = ys[i], xj = xs[j], yj = ys[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** A bat as a silhouette (x across −1 … 1, y up −0.5 … 0.5): body, head, ears and two wings at position `f`. */
function covers(wings: Shape, mirrored: Shape, x: number, y: number): boolean {
  const body = (x / 0.08) ** 2 + ((y + 0.02) / 0.2) ** 2 < 1, head = (x / 0.075) ** 2 + ((y - 0.2) / 0.075) ** 2 < 1;
  const ear = Math.abs(x) > 0.03 && Math.abs(x) < 0.085 && y > 0.22 && y < 0.37 - (Math.abs(x) - 0.03) * 2.2;
  return body || head || ear || inside(wings, x, y) || inside(mirrored, x, y);
}

/**
 * The bat's flight as a strip of silhouettes in one texture (R: coverage), `BAT_FRAMES` wingbeat frames side by side.
 * Painted once from polygons, with no canvas: `u` runs across the frames, `v` up the bat.
 */
export function batAtlas(): THREE.DataTexture {
  const data = new Uint8Array(WIDTH * BAT_FRAMES * HEIGHT);
  for (let frame = 0; frame < BAT_FRAMES; frame++) {
    // A full beat: up, down and back up again.
    const f = Math.cos(frame / BAT_FRAMES * Math.PI * 2), outline = wing(f);
    const right = shape(outline), left = shape(outline.map(([x, y]) => [-x, y] as const).reverse());
    for (let row = 0; row < HEIGHT; row++) for (let column = 0; column < WIDTH; column++) {
      let hits = 0;
      for (let sy = 0; sy < SAMPLES; sy++) for (let sx = 0; sx < SAMPLES; sx++) {
        const x = ((column + (sx + 0.5) / SAMPLES) / WIDTH) * 2 - 1, y = (row + (sy + 0.5) / SAMPLES) / HEIGHT - 0.5;
        if (covers(right, left, x, y)) hits++;
      }
      data[row * WIDTH * BAT_FRAMES + frame * WIDTH + column] = Math.round(hits / (SAMPLES * SAMPLES) * 255);
    }
  }
  return dataTexture(data, WIDTH * BAT_FRAMES, HEIGHT, THREE.RedFormat, THREE.UnsignedByteType, { name: 'Bat silhouettes', onceUploaded: true });
}
