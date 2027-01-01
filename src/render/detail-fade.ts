import type * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { NightRender } from './night-material.js';

/**
 * Cross-fading between a model's detail levels (Oct 11 2026, Ricardo: "When LOD models and grass pop in, we see that,
 * we want everything to fade smoothly"). For a moment both levels draw: the one coming in where the night's dither is
 * under the fade's progress, the one going out everywhere else, so between them every pixel is drawn exactly once (the
 * same dither in both; one level's dissolve alone against `1 - t` in the other would leave holes).
 *
 * Each mesh carries its part in its `userData` (read per render object, so meshes sharing a material fade apart):
 * `detailFade` the progress (1 when settled) and `detailOut` 1 on the level going out.
 */
export function detailMask(night: NightRender): Node<'float'> {
  const progress = TSL.reference('userData.detailFade', 'float', null), out = TSL.reference('userData.detailOut', 'float', null);
  const coming = night.dissolveBy(progress);
  return TSL.mix(coming, TSL.float(1).sub(coming), out) as Node<'float'>;
}

/** Put a mesh's fade fields in place (a mesh drawn with `detailMask` must have them before its first frame). */
function settleFade(mesh: THREE.Object3D): void { mesh.userData.detailFade = 1; mesh.userData.detailOut = 0; }

/**
 * The fade between one model's levels (`levels[i]`: the meshes of level i): `show(level)` starts a cross-fade from
 * what shows now (a new one mid-fade starts from the level coming in), `step(dt)` runs it (`seconds` long).
 */
export class DetailFade {
  /** The level showing (or coming in), the one going out (-1 none), and how far the fade has come. */
  level: number;
  private from = -1;
  private progress = 1;

  constructor(private readonly levels: readonly (readonly THREE.Object3D[])[], level: number, private readonly seconds = 0.4) {
    this.level = level;
    for (const meshes of levels) for (const mesh of meshes) settleFade(mesh);
    this.apply();
  }

  show(level: number): void {
    if (level === this.level) return;
    this.from = this.level; this.level = level; this.progress = 0;
    this.apply();
  }

  /** Every level drawn (to compile and upload them all), or back to the fade's own. */
  warm(all: boolean): void {
    if (!all) { this.apply(); return; }
    for (const meshes of this.levels) for (const mesh of meshes) { mesh.visible = true; settleFade(mesh); }
  }

  step(dt: number): void {
    if (this.from < 0) return;
    this.progress = Math.min(1, this.progress + dt / this.seconds);
    if (this.progress >= 1) this.from = -1;
    this.apply();
  }

  private apply(): void {
    for (let i = 0; i < this.levels.length; i++) {
      const coming = i === this.level, going = i === this.from;
      for (const mesh of this.levels[i]) {
        mesh.visible = coming || going;
        mesh.userData.detailFade = this.from < 0 ? 1 : this.progress;
        mesh.userData.detailOut = going ? 1 : 0;
      }
    }
  }
}

/**
 * A detail level (0 finest … 2 coarsest) by how much of the screen something fills (`fraction`), with some hysteresis
 * round the one it shows now (`level`): the finest above `finest` (to keep it, to come to it; only when `close` lets
 * it), the coarsest below `coarsest` (to keep it, to come to it), else the middle one.
 */
export function screenLevel(level: number, fraction: number, finest: readonly [number, number], coarsest: readonly [number, number], close = true): number {
  const high = level === 0 ? finest[0] : finest[1], low = level === 2 ? coarsest[0] : coarsest[1];
  return close && fraction > high ? 0 : fraction < low ? 2 : 1;
}
