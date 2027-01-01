export const clamp = (value: number, min: number, max: number): number => (value < min ? min : value > max ? max : value);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Ease in and out (smoother-step, clamped): slow start, slow landing, like a dolly on a track. */
export const easeInOut = (t: number): number => { const u = clamp(t, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
/** A long, gentle settle at the end (cranes and pull-backs). */
export const easeOut = (t: number): number => { const u = clamp(t, 0, 1); return 1 - Math.pow(1 - u, 3); };
/** A snap that overshoots its mark and settles back onto it (by about a tenth at the default `c`). */
export const easeBack = (t: number, c = 1.70158): number => { const u = clamp(t, 0, 1) - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
/** A cosine ease in and out over 0..1 (clamped). Not the smoother-step ease of the cinematic shots. */
export const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2;
/** Frame-rate independent exponential approach. */
export const damp = (current: number, target: number, rate: number, dt: number): number => lerp(current, target, 1 - Math.exp(-rate * dt));

/** Shortest signed difference between two angles, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta <= -Math.PI) delta += Math.PI * 2;
  return delta;
}

/** Turn `from` toward `to` by at most `maxStep` radians. */
export function turnToward(from: number, to: number, maxStep: number): number {
  const delta = angleDelta(from, to);
  return from + clamp(delta, -maxStep, maxStep);
}

/** Distance from point (px, pz) to segment (ax, az)-(bx, bz). */
export function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1) : 0;
  const cx = ax + dx * t - px, cz = az + dz * t - pz;
  return Math.sqrt(cx * cx + cz * cz);
}

/**
 * Length of (x, z), for presentation's hot loops: `Math.hypot` is many times slower and allocates there. (Simulation
 * code keeps `Math.hypot`: its last bit differs, and the night's trace with it.)
 */
export const hypot2 = (x: number, z: number): number => Math.sqrt(x * x + z * z);
