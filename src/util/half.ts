const scratch = new Float32Array(1);
const bits = new Uint32Array(scratch.buffer);

/**
 * Float to IEEE half (truncating, flushing tiny values to zero), for the half-float data textures written every frame
 * (the light layers, the trample field): fast enough for a few tens of thousands a frame.
 */
export function toHalf(value: number): number {
  scratch[0] = value;
  const x = bits[0], sign = (x >>> 16) & 0x8000, exponent = ((x >>> 23) & 0xff) - 112;
  if (exponent <= 0) return sign;
  if (exponent >= 31) return sign | 0x7bff;
  return sign | (exponent << 10) | ((x >>> 13) & 0x3ff);
}
