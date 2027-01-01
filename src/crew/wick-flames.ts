import type * as THREE from 'three';
import { wickFlicker, type Wick } from './wick.js';
import type { WickViewState } from './wick-life.js';
import type { NightRender } from '../render/night-material.js';
import { FlameSprites } from '../fx/flame-sprites.js';
import { clamp, hypot2 } from '../util/math.js';

/** A Wick's flame height in metres at size 1 (the wick's own scale). */
const FLAME_HEIGHT = 0.26;

/**
 * The Wicks' flames (see FlameSprites): each leans with the wind and against its Wick's run, eased so a stop lets it
 * swing back upright, and keeps its own proportions and rhythm from its Wick, so a neighbour coming or going never
 * changes it. A crowd's glows add up, so each glows less the more company it has.
 */
export class WickFlames {
  readonly mesh: THREE.Mesh;
  private readonly sprites: FlameSprites;
  /** The Snuffer's maw while it draws (`DrawView`): a drawn Wick's flame strains toward (x, z), `strength` 0 none. */
  readonly pull = { x: 0, z: 0, strength: 0 };

  constructor(private readonly night: NightRender, parent: THREE.Object3D, capacity: number) {
    this.sprites = new FlameSprites(night, parent, capacity, 'Wick flames', true);
    this.mesh = this.sprites.mesh;
  }

  begin(): void { this.sprites.begin(); }

  /**
   * A Wick's flame at `base` (the top of its wax), `scale` its size: `company` the light from everyone else round it;
   * `ease` the frame's `1 - exp(-8 * dt)`, the same for every flame; `flare` is the character's: excited flames swell,
   * frightened ones shrink; `lean` reaches the flame out ahead of it.
   */
  add(wick: Wick, view: WickViewState, base: THREE.Vector3, scale: number, company: number, ease: number, time: number, flare = 1, lean = 0): void {
    if (wick.flame <= 0.03) return;
    let pose = view.flame;
    if (!pose) { pose = { bendX: 0, bendZ: 0, x: base.x, y: base.y, z: base.z }; view.flame = pose; }
    const seed = wick.seed, wind = this.night.wind.value, direction = this.night.windDirection.value;
    const speed = view.speed, drag = speed > 0.01 ? Math.min(speed, 6) / speed * 0.016 : 0;
    let bendX = direction.x * wind * 0.16 - wick.vx * drag + Math.sin(wick.heading) * lean, bendZ = direction.y * wind * 0.16 - wick.vz * drag + Math.cos(wick.heading) * lean;
    // Drawn by the Snuffer: its flame strains toward the thief's maw, stretched thin.
    // (As it rears back, the flames in its cone already lean its way: `WickViewState.pulled`.)
    const pull = this.pull, drawn = wick.drawn, pulled = view.pulled;
    let reach = 1;
    if ((drawn > 0.005 || pulled > 0.005) && pull.strength > 0) {
      const draw = drawn > 0.005 ? Math.min(1, 0.3 + drawn * 1.4) * pull.strength : 0;
      const dx = pull.x - base.x, dz = pull.z - base.z, distance = hypot2(dx, dz) || 1, k = Math.max(draw, pulled * 0.55) * 0.6;
      bendX += dx / distance * k; bendZ += dz / distance * k; reach = 1 + drawn * 0.6;
    }
    pose.bendX += (bendX - pose.bendX) * ease;
    pose.bendZ += (bendZ - pose.bendZ) * ease;
    const flicker = wickFlicker(seed, time);
    const stretch = flicker + Math.sin(time * (4.1 + seed * 2) + seed * 19) * 0.085;
    const tall = (0.86 + ((seed * 17) % 1) * 0.3) * stretch * (1 - wind * 0.16) * reach;
    // (A plump teardrop, as in the icon, round enough to hold its heart.)
    const wide = (0.92 + ((seed * 13) % 1) * 0.24) / Math.sqrt(stretch);
    const size = wick.flame * scale * 1.08 * flare, height = FLAME_HEIGHT * size * tall;
    const glow = clamp(flicker * 1.1 / (1 + Math.max(0, company - 0.6) * 0.5), 0, 1.2);
    this.sprites.add(base.x, base.y - height * 0.04, base.z, height, pose.bendX * size * 1.4, pose.bendZ * size * 1.4, seed,
      clamp(wick.flame, 0, 1) * (0.82 + flicker * 0.2), glow, wide);
    pose.x = base.x + pose.bendX * 0.4; pose.y = base.y + height * 0.35; pose.z = base.z + pose.bendZ * 0.4;
  }

  end(): void { this.sprites.end(); }

  point(wick: Wick, out: THREE.Vector3): boolean {
    // (A Wick nobody sees is not drawn: its pose is where it was when last seen.)
    const pose = wick.view?.flame;
    if (!pose || wick.view?.hidden) return false;
    out.set(pose.x, pose.y, pose.z); return true;
  }

  dispose(): void { this.sprites.dispose(); }
}
