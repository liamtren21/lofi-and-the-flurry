import * as THREE from 'three';
import { LIGHT } from '../config.js';
import type { LightField, LightSplat } from '../light/light-field.js';
import type { ForestMap, LanternSpot } from '../world/forest-map.js';
import { LANTERN_HANG, postYaw } from '../items/lantern-hang.js';
import { flameFlicker } from '../light/shimmer.js';
import { BODY_HEIGHT } from '../crew/wick-geometry.js';

/** A candidate for the near lights (see `NearLights.pick`): how far from the view's centre (squared), the flame, its strength, what stands under it and its rhythm (0..1). */
interface NearPick { distance: number; x: number; y: number; z: number; w: number; radius: number; top: number; phase: number }

const fract = (value: number): number => value - Math.floor(value);
/** A rhythm (0..1) from where a flame burns, for one that stays put. */
const placePhase = (x: number, z: number): number => fract(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);

/** Which flames are lit per pixel this frame (see `LIGHT.near`): picked on the CPU from the light field, written into the render's uniform arrays. */
export class NearLights {
  /** Candidates for the near lights, reused every frame, and the nearest of them, nearest first. */
  private readonly nearPicks: NearPick[] = [];
  private readonly chosen: NearPick[] = [];
  /** The lit lanterns among the static lights (and where each hangs), found again only when the static lights change. */
  private lanternLights: { light: LightSplat; spot: LanternSpot }[] = [];
  private lanternLightsOf: readonly LightSplat[] | null = null;

  constructor(private readonly light: LightField, private readonly map: ForestMap) {}

  /**
   * Choose the lights lit per pixel: the crew's flames and the lit lanterns nearest the light window's centre (the
   * camera's focus). A Wick's flame stands over its own body; a lantern's over its cage's iron floor, which shades the
   * ground and the post below (no light falls straight down through a lantern's base).
   */
  pick(x: number, z: number, time: number, lights: THREE.Vector4[], bodies: THREE.Vector4[], bounds: THREE.Vector4): void {
    const map = this.map, near = LIGHT.near;
    let count = 0;
    const moving = this.light.movingLights;
    for (let i = 0; i < this.light.movingTotal; i++) {
      const light = moving[i] as LightSplat & { owner?: number };
      if (light.intensity <= 0 || light.radius > near.widest) continue;
      const ground = map.ground(light.x, light.z), y = ground + light.y;
      // A Wick (a light with an owner) burns on top of its own body: its flame is about 0.075 m over the wax. Its
      // flicker is its own wherever it walks (from who it is: from where it is would roll a new one every frame).
      const wick = light.owner !== undefined;
      this.offer(count++, x, z, light.x, y, light.z, light.intensity * near.strength, wick ? 0.13 : 0, y - (LIGHT.wick.height - BODY_HEIGHT),
        wick ? fract(light.owner! * 0.6180339887) : placePhase(light.x, light.z));
    }
    for (const { light, spot } of this.lanterns()) {
      const yaw = postYaw(spot.id), ground = map.ground(spot.x, spot.z), lx = spot.x + Math.sin(yaw) * LANTERN_HANG.out, lz = spot.z + Math.cos(yaw) * LANTERN_HANG.out;
      // (It flickers with the flame, as its pool does: the light field's own flicker for this light.)
      this.offer(count++, x, z, lx, ground + LANTERN_HANG.flame, lz, light.intensity * near.strength * (1 + flameFlicker(light.x, light.z, time)),
        LANTERN_HANG.floorHalf, ground + LANTERN_HANG.floor, placePhase(lx, lz));
    }
    // The nearest `near.count`, nearest first (the first offered stays ahead on a tie).
    const chosen = this.chosen;
    chosen.length = 0;
    for (let i = 0; i < count; i++) {
      const pick = this.nearPicks[i];
      if (chosen.length === near.count && pick.distance >= chosen[near.count - 1].distance) continue;
      let at = chosen.length < near.count ? chosen.length : near.count - 1;
      chosen[at] = pick;
      for (; at > 0 && chosen[at - 1].distance > pick.distance; at--) { chosen[at] = chosen[at - 1]; chosen[at - 1] = pick; }
    }
    // The flames' own light flickers and dances on what it lights (render only): each its own rhythm, a quick shimmer
    // and a slow breath, and its heart wavers a few centimetres, so the glow and the glints move.
    const used = chosen.length;
    for (const pick of chosen) {
      const phase = pick.phase * Math.PI * 2;
      const quick = Math.sin(time * 10.3 + phase) * 0.6 + Math.sin(time * 16.7 + phase * 1.7) * 0.4, slow = Math.sin(time * 2.1 + phase * 0.6);
      pick.w *= 1 + quick * near.flicker + slow * near.flicker * 0.5;
      pick.x += Math.sin(time * 7.3 + phase * 2.1) * near.dance; pick.z += Math.cos(time * 6.1 + phase * 1.3) * near.dance;
      pick.y += Math.sin(time * 9.7 + phase) * near.dance * 0.5;
    }
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < used; i++) { cx += chosen[i].x / used; cy += chosen[i].y / used; cz += chosen[i].z / used; }
    let radius = 0;
    for (let i = 0; i < near.count; i++) {
      const pick = chosen[i];
      if (pick) {
        lights[i].set(pick.x, pick.y, pick.z, pick.w); bodies[i].set(pick.radius, pick.top, 0, 0);
        const dx = pick.x - cx, dy = pick.y - cy, dz = pick.z - cz;
        radius = Math.max(radius, Math.sqrt(dx * dx + dy * dy + dz * dz));
      } else { lights[i].set(0, -1e4, 0, 0); bodies[i].set(0, 0, 0, 0); }
    }
    bounds.set(cx, used ? cy : -1e4, cz, used ? radius + near.reach : 0);
  }

  /** Fill candidate `i` for the near lights: a flame at (lx, ly, lz) of strength `w`, what stands under it, its rhythm. */
  private offer(i: number, x: number, z: number, lx: number, ly: number, lz: number, w: number, radius: number, top: number, phase: number): void {
    const pick = this.nearPicks[i] ??= { distance: 0, x: 0, y: 0, z: 0, w: 0, radius: 0, top: 0, phase: 0 };
    pick.distance = (lx - x) * (lx - x) + (lz - z) * (lz - z);
    pick.x = lx; pick.y = ly; pick.z = lz; pick.w = w; pick.radius = radius; pick.top = top; pick.phase = phase;
  }

  /** The lit lanterns among the static lights (not the Hallow-fire, nor steady or too wide lights), with their spots. */
  private lanterns(): readonly { light: LightSplat; spot: LanternSpot }[] {
    const statics = this.light.staticLights;
    if (statics !== this.lanternLightsOf) {
      this.lanternLightsOf = statics;
      this.lanternLights = [];
      for (const light of statics) {
        if (light.steady || light.radius > LIGHT.near.widest) continue;
        const spot = this.map.lanterns.find(lantern => !lantern.beacon && Math.abs(lantern.x - light.x) + Math.abs(lantern.z - light.z) < 0.01);
        if (spot) this.lanternLights.push({ light, spot });
      }
    }
    return this.lanternLights;
  }
}
