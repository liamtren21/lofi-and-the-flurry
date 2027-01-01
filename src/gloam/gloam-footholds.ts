import * as THREE from 'three';
import { GLOAM } from '../config.js';
import type { ForestMap } from '../world/forest-map.js';
import type { GloamRig, RigLeg } from './gloam-model.js';
import { LEG } from './gloam-shapes.js';
import { segmentDistance, hypot2 } from '../util/math.js';

/**
 * Where its feet may come down (metres): a leg passes no nearer than `leg` to a trunk between its hip and its foot (it
 * steps again past `cross` of that once planted); a foot comes down no nearer than `eave` to under an eave, onto a roof
 * only where that is at most `reachUp` over its hip, and within `plant` of the leg's whole length (`reach`) from its
 * hip (once planted, it steps again past `keep` of it: climbing down off a roof leaves the feet up there out of reach).
 * A foothold whose leg would cross a trunk moves round the hip (`turns`, radians) and in or out (`pulls`) to the
 * nearest one that is clear.
 */
const CLEAR = {
  leg: 0.3, cross: 0.15, eave: 0.55, reachUp: 1.3, reach: (LEG.femur + LEG.lower) * GLOAM.scale, plant: 0.93, keep: 0.99,
  turns: [0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1, 1.45, -1.45], pulls: [1, 0.82, 1.15, 0.66],
} as const;
/** Where along a step its leg is checked for trunks, and how far aside (metres, either way) a step may bow round one. */
const SWING = [0.25, 0.5, 0.75] as const, BOWS = [0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3] as const;
/** How many frames apart a planted foot's foothold and crossing are worked out afresh. */
const RECHECK = 4;
const SPOT = { x: 0, z: 0 };
const LEG_T = new THREE.Vector3(), LEG_K = new THREE.Vector3(), LEG_F = new THREE.Vector3(), POSED = new THREE.Vector3();
const HIP = new THREE.Vector3();

/** What the footholds need of the view they serve. */
export interface FootholdHost {
  readonly map: ForestMap;
  /** The model group, its world matrix current. */
  readonly model: THREE.Object3D;
  rig(): GloamRig | null;
  /** The two-bone solve: the knee and foot for a leg reaching `target` (model space). */
  solve(leg: RigLeg, target: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3): void;
  /** Whether leg `leg`'s foot is mid-step. */
  stepping(leg: number): boolean;
}

/**
 * Where the Gloam's feet may come down, and what its legs may sweep through (see `CLEAR`): worked out for the view, which
 * hands the gait its `foothold`, `crossing` and `route`, and draws a posed foot back with `unclip`.
 */
export class GloamFootholds {
  /** Each hip this frame (world x, y, z): where its leg starts, for the footholds' lines. */
  private readonly hips = new Float64Array(24);
  /** The model's world matrix inverted, this frame; what stands solid within a leg's reach of it (x, z, r). */
  private readonly inverse = new THREE.Matrix4();
  private readonly solids: number[] = [];
  /**
   * A planted foot's foothold and crossing are worked out afresh every few frames (`RECHECK`, staggered by leg); in
   * between its foothold keeps the same offset from where it would rest, and its crossing the last answer.
   */
  /** Stepped once a frame by the view. */
  frame = 0;
  private readonly heldX = new Float64Array(8);
  private readonly heldZ = new Float64Array(8);
  private readonly held = new Uint8Array(8);
  private readonly crossed = new Uint8Array(8);
  constructor(private readonly host: FootholdHost) {}

  /** A hidden Gloam forgets its holds. */
  reset(): void { this.held.fill(0); }

  /**
   * Where each hip is now (world), for the legs' lines; the model's inverse; and the trunks, posts and big rocks within
   * a leg's reach (a leg steps over or onto the low things and the roofs).
   */
  findHips(x: number, z: number): void {
    const rig = this.host.rig();
    if (!rig) return;
    for (let i = 0; i < 8; i++) {
      this.host.model.localToWorld(HIP.copy(rig.legs[i].hip));
      this.hips[i * 3] = HIP.x; this.hips[i * 3 + 1] = HIP.y; this.hips[i * 3 + 2] = HIP.z;
    }
    this.inverse.copy(this.host.model.matrixWorld).invert();
    const solids = this.solids;
    solids.length = 0;
    this.host.map.forObstaclesNear(x, z, (LEG.femur + LEG.lower) * GLOAM.scale + 1, circle => {
      if (circle.low === undefined && !circle.climb) solids.push(circle.x, circle.z, circle.r);
    });
  }

  /**
   * How deep leg `leg`, reaching to a foot at (x, z) on what stands there, cuts into something solid (with `pad` to
   * spare; 0 when clear): its thigh from the hip to the knee and its lower leg on to the foot, seen from above, the knee
   * where the leg's own solve puts it (high, and a little out from the line).
   */
  private cuts(leg: number, x: number, z: number, pad: number): number {
    const rig = this.host.rig();
    if (!rig || !this.solids.length) return 0;
    LEG_T.set(x, this.host.map.surfaceAt(x, z), z).applyMatrix4(this.inverse);
    this.host.solve(rig.legs[leg], LEG_T, LEG_K, LEG_F);
    LEG_K.applyMatrix4(this.host.model.matrixWorld);
    const hx = this.hips[leg * 3], hz = this.hips[leg * 3 + 2], solids = this.solids;
    let deepest = 0;
    for (let i = 0; i < solids.length; i += 3) {
      const cx = solids[i], cz = solids[i + 1], reach = solids[i + 2] + pad;
      const near = Math.min(segmentDistance(cx, cz, hx, hz, LEG_K.x, LEG_K.z), segmentDistance(cx, cz, LEG_K.x, LEG_K.z, x, z));
      if (near < reach) deepest = Math.max(deepest, reach - near);
    }
    return deepest;
  }

  /**
   * Where leg `leg` can put its foot down near `point` (in place): off whatever solid stands there, not under an eave
   * nor up on a roof it cannot reach from its hip, and with nothing standing in the way of its leg (a trunk, a post, the
   * chapel's tower: it moves round the hip, in or out, to the nearest foothold whose leg passes clear, or failing that
   * the one that cuts least).
   */
  foothold(leg: number, point: { x: number; z: number }): void {
    const rx = point.x, rz = point.z;
    if (this.held[leg] && !this.host.stepping(leg) && (this.frame + leg) % RECHECK !== 0) {
      point.x += this.heldX[leg]; point.z += this.heldZ[leg];
      return;
    }
    this.findFoothold(leg, point);
    this.heldX[leg] = point.x - rx; this.heldZ[leg] = point.z - rz; this.held[leg] = 1;
  }

  /** Whether a planted foot's leg cuts into something or is out of reach now (worked out every `RECHECK` frames). */
  crossing(leg: number, x: number, z: number): boolean {
    if ((this.frame + leg) % RECHECK === 0) this.crossed[leg] = this.cuts(leg, x, z, CLEAR.cross) > 0 || this.beyond(leg, x, z, CLEAR.keep) > 0 ? 1 : 0;
    return this.crossed[leg] === 1;
  }

  private findFoothold(leg: number, point: { x: number; z: number }): void {
    const hx = this.hips[leg * 3], hz = this.hips[leg * 3 + 2];
    this.settle(leg, point);
    const first = this.cuts(leg, point.x, point.z, CLEAR.leg);
    if (first <= 0) return;
    const dx = point.x - hx, dz = point.z - hz;
    let bestX = point.x, bestZ = point.z, best = first * 100;
    for (const pull of CLEAR.pulls) for (const turn of CLEAR.turns) {
      const c = Math.cos(turn), s = Math.sin(turn);
      SPOT.x = hx + (dx * c + dz * s) * pull; SPOT.z = hz + (dz * c - dx * s) * pull;
      this.settle(leg, SPOT);
      const score = this.cuts(leg, SPOT.x, SPOT.z, CLEAR.leg) * 100 + (SPOT.x - point.x) ** 2 + (SPOT.z - point.z) ** 2;
      if (score < best) { best = score; bestX = SPOT.x; bestZ = SPOT.z; }
    }
    point.x = bestX; point.z = bestZ;
  }

  /**
   * How far aside a step of leg `leg` from (ax, az) to (bx, bz) bows (into `out`, at mid-swing) so its leg never sweeps
   * through a trunk on the way: straight if that is clear, else the least bow either side that is.
   */
  route(leg: number, ax: number, az: number, bx: number, bz: number, out: { x: number; z: number }): void {
    const clear = (ox: number, oz: number): boolean => {
      for (const t of SWING) {
        const k = Math.sin(Math.PI * t);
        if (this.cuts(leg, ax + (bx - ax) * t + ox * k, az + (bz - az) * t + oz * k, CLEAR.cross) > 0) return false;
      }
      return true;
    };
    out.x = 0; out.z = 0;
    if (clear(0, 0)) return;
    const length = hypot2(bx - ax, bz - az) || 1, px = -(bz - az) / length, pz = (bx - ax) / length;
    for (const bow of BOWS) if (clear(px * bow, pz * bow)) { out.x = px * bow; out.z = pz * bow; return; }
  }

  /**
   * A foothold for `leg` off trunks and posts, out from under the eaves, off a roof standing too high over its hip, and
   * drawn in toward the hip until the leg reaches it.
   */
  private settle(leg: number, point: { x: number; z: number }): void {
    const map = this.host.map, hx = this.hips[leg * 3], hy = this.hips[leg * 3 + 1], hz = this.hips[leg * 3 + 2];
    map.resolveCircle(point, 0.14, true);
    map.offRoofs(point, CLEAR.eave, map.roofTop(point.x, point.z) <= hy + CLEAR.reachUp);
    if (this.beyond(leg, point.x, point.z, CLEAR.plant) <= 0) return;
    // (As far out from the hip as the leg reaches at that height.)
    const reach = CLEAR.reach * CLEAR.plant, rise = map.surfaceAt(point.x, point.z) - hy, dx = point.x - hx, dz = point.z - hz;
    const level = Math.sqrt(Math.max(0, reach * reach - rise * rise)), out = Math.sqrt(dx * dx + dz * dz) || 1;
    point.x = hx + dx / out * level; point.z = hz + dz / out * level;
    map.resolveCircle(point, 0.14, true);
  }

  /** How far a foot at (x, z), on what stands there, lies past `share` of leg `leg`'s whole length from its hip (≤ 0 in reach). */
  private beyond(leg: number, x: number, z: number, share: number): number {
    const dx = x - this.hips[leg * 3], dy = this.host.map.surfaceAt(x, z) - this.hips[leg * 3 + 1], dz = z - this.hips[leg * 3 + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - CLEAR.reach * share;
  }

  /** A posed foot (model space, in place) drawn back toward its planted one while the pose puts the leg through something solid. */
  unclip(leg: number, target: THREE.Vector3, foot: { x: number; y: number; z: number }): void {
    POSED.copy(target).applyMatrix4(this.host.model.matrixWorld);
    if (hypot2(POSED.x - foot.x, POSED.z - foot.z) < 0.3 || this.cuts(leg, POSED.x, POSED.z, 0) <= 0) return;
    this.host.model.worldToLocal(POSED.set(foot.x, foot.y, foot.z));
    for (const back of [0.5, 0.8, 1]) {
      LEG_T.copy(target).lerp(POSED, back).applyMatrix4(this.host.model.matrixWorld);
      if (back === 1 || this.cuts(leg, LEG_T.x, LEG_T.z, 0) <= 0) { target.lerp(POSED, back); return; }
    }
  }
}
