import * as THREE from 'three';

/**
 * What was packed for a camera's view with a margin (the trees in view, the grass patches round it) holds until the
 * camera has moved more than `move` metres or turned more than `turn` radians since it was taken, or its lens changed.
 */
export class ViewHold {
  private readonly projection = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly facing = new THREE.Quaternion();
  private taken = false;

  constructor(private readonly move: number, private readonly turn: number) {}

  /** The camera still stands within the margin of where it was taken (never before it first was). */
  holds(camera: THREE.Camera): boolean {
    return this.taken && this.projection.equals(camera.projectionMatrix) && this.eye.distanceToSquared(camera.position) <= this.move * this.move
      && this.facing.angleTo(camera.quaternion) <= this.turn;
  }

  /** Take the camera's view as it is now. */
  take(camera: THREE.Camera): void {
    this.projection.copy(camera.projectionMatrix); this.eye.copy(camera.position); this.facing.copy(camera.quaternion); this.taken = true;
  }
}
