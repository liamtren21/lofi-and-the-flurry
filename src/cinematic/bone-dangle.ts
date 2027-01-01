import * as THREE from 'three';

/** How a dangling bone moves: the spring on its tip (per second squared, per second), how far toward hanging straight down it settles (0 held as the rig holds it, 1 plumb), and how far from the rig's hold it may swing (radians). */
export interface DangleTuning { stiffness: number; damping: number; hang: number; most: number }

const rigid = new THREE.Vector3(), origin = new THREE.Vector3(), goal = new THREE.Vector3(), local = new THREE.Vector3(), turn = new THREE.Quaternion();
const IDENTITY = new THREE.Quaternion();

/**
 * A bone that hangs and lags behind what carries it (Oct 12 2026, the P2 Snuffer's review: its hat's floppy crown and
 * the bat-wing drapes under its forearms were rigid, so a raised arm stuck its drape out like a fin). After the rig has
 * placed the bone with its parent each frame, a point at its tip is sprung toward where the rig holds it, eased toward
 * hanging plumb by `hang`, kept at the bone's length, and the bone is turned to aim at it.
 */
export class BoneDangle {
  /** Its tip in its own frame at rest. */
  private readonly tip: THREE.Vector3;
  private readonly rest: THREE.Vector3;
  private readonly point = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private ready = false;

  /** `reach`: from the bone's origin to its tip at rest, in the frame its world matrix maps from (model space at bind). */
  constructor(readonly bone: THREE.Bone, reach: THREE.Vector3, private readonly tuning: DangleTuning) {
    bone.updateWorldMatrix(true, false);
    this.tip = bone.worldToLocal(new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).add(reach));
    this.rest = this.tip.clone().normalize();
  }

  /** Hang it where it is on the next step (a cut, a new scene). */
  reset(): void { this.ready = false; }

  /** After the rig has set the bone this frame: swing its tip and turn the bone to it. */
  step(dt: number): void {
    const bone = this.bone, t = this.tuning, point = this.point;
    bone.updateWorldMatrix(false, false);
    rigid.copy(this.tip).applyMatrix4(bone.matrixWorld);
    origin.setFromMatrixPosition(bone.matrixWorld);
    const length = rigid.distanceTo(origin);
    goal.set(origin.x, origin.y - length, origin.z).sub(rigid).multiplyScalar(t.hang).add(rigid);
    if (!this.ready || point.distanceToSquared(goal) > 4 * length * length) {
      point.copy(goal); this.velocity.set(0, 0, 0); this.ready = true;
    } else {
      const h = Math.min(dt, 1 / 30);
      this.velocity.addScaledVector(goal.sub(point), t.stiffness * h).multiplyScalar(Math.max(0, 1 - t.damping * h));
      point.addScaledVector(this.velocity, h);
    }
    // It is a bone: its tip stays its length from where it hangs.
    point.sub(origin).setLength(length).add(origin);
    local.copy(point);
    bone.worldToLocal(local).normalize();
    turn.setFromUnitVectors(this.rest, local);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)));
    if (angle > t.most) turn.slerpQuaternions(IDENTITY, turn, t.most / angle);
    bone.quaternion.multiply(turn);
    bone.updateMatrixWorld(true);
  }
}
