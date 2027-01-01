import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';

/**
 * The P2 Snuffer's hat brim, measured on the sculpt with `output/probes/snuffer-brim.mjs` (model space at rest, +y up,
 * +z ahead; measure again if the sculpt changes): the sack's axis, the brim's underside as a plane over it (height at
 * the axis, then its rise per metre across and ahead: it tilts up toward the front), and its outline, how far it reaches
 * from the axis in 32 sectors (the first straight ahead, turning toward +x, the Snuffer's right).
 */
const SNUFFER_BRIM = {
  axis: [-0.034, 0.176] as const,
  plane: [2.958, 0.003, 0.127] as const,
  outline: [0.38, 0.40, 0.43, 0.50, 0.52, 0.60, 0.66, 0.66, 0.65, 0.65, 0.63, 0.59, 0.55, 0.52, 0.52, 0.51,
    0.51, 0.52, 0.54, 0.55, 0.56, 0.58, 0.58, 0.57, 0.56, 0.56, 0.54, 0.47, 0.45, 0.42, 0.40, 0.39] as const,
};

/**
 * Where the brim's shadow is cast from (Oct 12 2026, Ricardo: the hat should shadow the top of its face in close-ups,
 * like the concept art): a key light above and ahead of its face, a little to its right, fixed to its head as a film's
 * key follows its actor, so the shadow reads in every close-up whichever way the night's lights fall on it (they mostly
 * come from the lens's side and the crew below, so a brim lit only by them cast nothing). How dark it makes the candle
 * light and the moon under the brim (the embers and their spill on the sacking are its own light: they glow out of it).
 */
// (A lower key throws a shorter shadow. At 39 degrees it reached the stitches and hid most of the face; Ricardo: "a bit
// higher… so it doesn't cover most of his face". At about 25 degrees its edge crosses the embers.)
export const BRIM_KEY = { direction: new THREE.Vector3(0.18, 0.47, 1).normalize(), candle: 0.8, moon: 0.88 } as const;

/** The outline as a small looping texture, read by angle. */
export function brimOutline(): THREE.DataTexture {
  const n = SNUFFER_BRIM.outline.length, pixels = new Uint16Array(n * 4);
  SNUFFER_BRIM.outline.forEach((r, i) => { pixels[i * 4] = THREE.DataUtils.toHalfFloat(r); pixels[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1); });
  const texture = new THREE.DataTexture(pixels, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false; texture.needsUpdate = true;
  return texture;
}

/**
 * How much of the key light the brim hides from this point of the sack (0..1), worked out on the sculpt at rest (the
 * face rides its head, so the shadow does too): from the point toward the key, up to the brim's plane; under the brim
 * where that crossing lies inside its outline, softer the further the brim is (a penumbra).
 */
export function brimShadow(outline: THREE.Texture): Node<'float'> {
  const p = TSL.positionGeometry, key = BRIM_KEY.direction, [a, across, ahead] = SNUFFER_BRIM.plane;
  const dx = p.x.sub(SNUFFER_BRIM.axis[0]), dz = p.z.sub(SNUFFER_BRIM.axis[1]);
  const climb = key.y - across * key.x - ahead * key.z;
  const t = TSL.float(a).add(dx.mul(across)).add(dz.mul(ahead)).sub(p.y).div(climb);
  const hx = dx.add(t.mul(key.x)), hz = dz.add(t.mul(key.z));
  const reach = TSL.texture(outline, TSL.vec2(TSL.fract(TSL.atan(hx, hz).div(Math.PI * 2)), 0.5)).r;
  const soft = t.max(0).mul(0.08).add(0.012);
  const covered = TSL.float(1).sub(TSL.smoothstep(reach.sub(soft), reach.add(soft), TSL.vec2(hx, hz).length()));
  // Only the sack takes it (`snufferCloth.x` off the coat: the mark baked by `mark_sack`). The sack up under the hat
  // lies above the brim's plane (the hat's underside rises to its band): looking back down the key it is still under
  // the brim, the deepest in its shadow. (Told apart by height alone it stayed lit: Oct 12 2026, Ricardo: "I see light
  // above the band below his hat".)
  const sack = TSL.attribute<'vec3'>('snufferCloth', 'vec3').x;
  return covered.mul(sack) as Node<'float'>;
}
