import * as THREE from 'three';

export interface HoodSpineOptions {
  /** Height of the crown, where the tip's spine leaves the upright hood. */
  crown: number;
  /** The tip's length along its spine. */
  length: number;
  /** Samples along the spine. */
  steps: number;
  /** Where the spine leans to as it bends over (normalised here). */
  lean: THREE.Vector3;
  /** How far the spine has bent from upright (radians) at a distance `s` along it. */
  bend: (s: number) => number;
}

/**
 * A hood tip's spine, shared by the Keeper's and Granny's hoods: it rises off the crown and bends over, sampled once;
 * each cross-section is turned to face along it, so the cloth keeps its thickness.
 */
export function makeHoodSpine({ crown, length, steps, lean, bend }: HoodSpineOptions): {
  /** Above the crown, carry a point of the upright hood (its ring at height y) out along the bent spine. */
  bendTip: (point: THREE.Vector3, y: number) => void;
  /** How much a point swings with the tip: 0 at the crown, 1 at its end. */
  tipWeight: (y: number) => number;
} {
  const up = new THREE.Vector3(0, 1, 0), dir = lean.clone().normalize();
  const points: THREE.Vector3[] = [], turns: THREE.Quaternion[] = [], at = new THREE.Vector3(0, crown, 0), along = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const angle = bend(i / steps * length);
    along.copy(up).multiplyScalar(Math.cos(angle)).addScaledVector(dir, Math.sin(angle));
    points.push(at.clone()); turns.push(new THREE.Quaternion().setFromUnitVectors(up, along));
    at.addScaledVector(along, length / steps);
  }
  const spineTurn = new THREE.Quaternion(), spineAt = new THREE.Vector3(), ring = new THREE.Vector3();
  return {
    bendTip(point, y) {
      const s = y - crown;
      if (s <= 0) return;
      const f = Math.min(1, s / length) * steps, i = Math.min(steps - 1, Math.floor(f)), t = f - i;
      spineAt.lerpVectors(points[i], points[i + 1], t);
      spineTurn.slerpQuaternions(turns[i], turns[i + 1], t);
      ring.set(point.x, 0, point.z).applyQuaternion(spineTurn);
      point.copy(spineAt).add(ring);
    },
    tipWeight: y => Math.min(1, Math.max(0, y - crown) / length),
  };
}
