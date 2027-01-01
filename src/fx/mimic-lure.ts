import type * as THREE from 'three';
import { HaloPool } from '../render/halo-pool.js';

/**
 * The light the voice that only sounds like Granny calls from (`MimicScare`): a pale, cold wisp hanging in the dark (the
 * old corpse-light that leads travellers off the path; nothing warm in these woods looks like it), and, once it is
 * snuffed, a pair of ember eyes where it was. Camera-facing halos only (one draw); the faint glow it throws on the ground
 * is NightWorld's render-only `lure` light.
 */
export class MimicLure {
  private readonly halos: HaloPool;
  private shown = false;

  constructor(parent: THREE.Object3D) {
    this.halos = new HaloPool('Mimic lure', 6, parent);
    this.halos.end();
  }

  /**
   * `glow` 0..1 for the lamp, `eyes` 0..1 for the ember eyes; (rightX, rightZ) is the camera's right on the ground, so
   * the eyes sit side by side as seen.
   */
  draw(x: number, y: number, z: number, glow: number, eyes: number, rightX: number, rightZ: number, time: number): void {
    if (glow <= 0.002 && eyes <= 0.002) { this.hide(); return; }
    const halos = this.halos;
    halos.begin();
    if (glow > 0.002) {
      // An uneven breathing, too slow to be a flame's.
      const flicker = 0.84 + Math.sin(time * 3.1) * 0.09 + Math.sin(time * 1.3 + 1.3) * 0.07;
      const g = glow * flicker;
      halos.add(x, y, z, 2.2, 0.13 * g, 0.28 * g, 0.27 * g);
      halos.add(x, y, z, 0.6, 0.45 * g, 0.8 * g, 0.75 * g);
      halos.add(x, y, z, 0.2, 1.3 * g, 1.65 * g, 1.55 * g);
    }
    if (eyes > 0.002) {
      // (Big and hot enough to read through the far blur at a dozen metres.)
      const e = eyes, spread = 0.25;
      for (const side of [-1, 1]) {
        const ex = x + rightX * spread * side, ez = z + rightZ * spread * side;
        halos.add(ex, y, ez, 0.085, 2.5 * e, 0.78 * e, 0.12 * e);
        halos.add(ex, y, ez, 0.26, 0.75 * e, 0.17 * e, 0.03 * e);
      }
    }
    halos.end();
    this.shown = true;
  }

  hide(): void {
    if (!this.shown) return;
    this.halos.begin(); this.halos.end();
    this.shown = false;
  }

  dispose(): void { this.halos.dispose(); }
}
