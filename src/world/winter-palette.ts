import { Color } from 'three';
import * as TSL from 'three/tsl';

// sRGB swatches from the small fir and bridge. Moonlight supplies the blue tint.
// Vertex colours use setHex directly. Shader constants need linear RGB.
export const winter = {
  powder: 0xeadbd0, fresh: 0xe1d4c7, packed: 0xc6bbb4, shaded: 0xbbaea6,
  firShade: 0x2d3314, fir: 0x53602c, firLight: 0x68723c,
  root: 0x61694b, blade: 0x65723e, dry: 0x80854d, shoot: 0x84945b,
} as const;

export function winterTone(hex: number) {
  const c = new Color(hex);
  return TSL.vec3(c.r, c.g, c.b);
}
