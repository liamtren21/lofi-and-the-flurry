/** Where "right" and "up the screen" point on the ground. */
interface ScreenAxes { rightX: number; rightZ: number; forwardX: number; forwardZ: number }

const copy = (from: ScreenAxes, to: ScreenAxes): void => {
  to.rightX = from.rightX; to.rightZ = from.rightZ; to.forwardX = from.forwardX; to.forwardZ = from.forwardZ;
};

/**
 * The turn that carries a walking direction on the screen onto the ground. It follows the camera, except when the scare
 * camera swings round to face the Gloam: a direction that was already held keeps the axes it was pressed in, so the
 * Keeper does not curve toward the Gloam under a thumb that is fleeing it. The hold lasts until the input is released or
 * changes direction, or the camera is turned by hand; a new press sees the camera as it is.
 */
export class WalkBasis implements ScreenAxes {
  rightX = 1;
  rightZ = 0;
  forwardX = 0;
  forwardZ = -1;
  /** The camera's axes on the last frame outside a scare, from before it started to swing. */
  private readonly before: ScreenAxes = { rightX: 1, rightZ: 0, forwardX: 0, forwardZ: -1 };
  private wasHeld = false;
  private scaring = false;
  private holding = false;
  private heldX = 0;
  private heldZ = 0;
  private heldLength = 0;

  /** Take this frame's input (`x`, `z` on the screen) and the camera's axes; `scare` is true while the scare camera frames the Gloam. */
  update(view: ScreenAxes, scare: boolean, x: number, z: number, turning: boolean): void {
    const length = Math.sqrt(x * x + z * z), held = length > 0.05;
    if (this.holding && (!held || turning || x * this.heldX + z * this.heldZ < 0.5 * length * this.heldLength)) this.holding = false;
    // The first frame of a scare: a direction already held is kept in the axes of the frame before the camera moved.
    if (scare && !this.scaring && this.wasHeld && held && !turning) {
      this.holding = true; this.heldX = x; this.heldZ = z; this.heldLength = length;
    }
    this.scaring = scare;
    if (this.holding) { copy(this.before, this); return; }
    copy(view, this);
    if (!scare) { copy(view, this.before); this.wasHeld = held; }
  }
}
