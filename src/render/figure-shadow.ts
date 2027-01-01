/** A soft oval of a figure's body: where it is (`h` metres over the ground there), its long axis (unit) and radii. */
export interface ShadowOval { x: number; z: number; h: number; ax: number; az: number; length: number; width: number }
/** One limb of a figure, from one point to another (each `h` metres over the ground under it), `width` across. */
export interface ShadowLimb { ax: number; az: number; ah: number; bx: number; bz: number; bh: number; width: number }

/**
 * A figure's shadow kept in its own shape (Oct 13 2026, Ricardo: the spiderlings cast no shadow, and the Gloam's was a
 * smudge, not a spider's): its view lists its posed parts each frame, body ovals and limbs as strokes, and
 * `ActorShadows` lays them on the ground away from each light near it, each part further the higher it is.
 */
export class FigureShadow {
  shown = false;
  /** Its middle (where the lights are asked for) and how far it reaches from there. */
  x = 0;
  z = 0;
  reach = 0;
  /** How dark its shadow may get (0..1), and how dark its limbs are next to its body. */
  darkest = 0.6;
  limbOpacity = 0.8;
  readonly ovals: ShadowOval[] = [];
  readonly limbs: ShadowLimb[] = [];
  ovalCount = 0;
  limbCount = 0;

  begin(x: number, z: number, reach: number): void {
    this.shown = true; this.x = x; this.z = z; this.reach = reach; this.ovalCount = 0; this.limbCount = 0;
  }

  oval(x: number, z: number, h: number, ax: number, az: number, length: number, width: number): void {
    const oval = this.ovals[this.ovalCount] ??= { x: 0, z: 0, h: 0, ax: 0, az: 1, length: 0, width: 0 };
    oval.x = x; oval.z = z; oval.h = h; oval.ax = ax; oval.az = az; oval.length = length; oval.width = width;
    this.ovalCount++;
  }

  limb(ax: number, az: number, ah: number, bx: number, bz: number, bh: number, width: number): void {
    const limb = this.limbs[this.limbCount] ??= { ax: 0, az: 0, ah: 0, bx: 0, bz: 0, bh: 0, width: 0 };
    limb.ax = ax; limb.az = az; limb.ah = ah; limb.bx = bx; limb.bz = bz; limb.bh = bh; limb.width = width;
    this.limbCount++;
  }
}
