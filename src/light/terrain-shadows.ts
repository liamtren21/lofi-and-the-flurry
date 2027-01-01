/**
 * The ground itself as an occluder for the static lights, as drawn (`LightField.drawn`; gameplay reads the layer
 * without it): a lantern on one side of a rise does not light the slope beyond it. Each lit texel looks back along the
 * line to the flame for ground that rises above it, softly (the deeper the rise cuts in, the darker), so a crest throws
 * a soft shadow down the far side.
 */
export class TerrainShadows {
  constructor(private readonly ground: (x: number, z: number) => number) {}

  /**
   * Shade a light's patch past the rises: for every texel of the patch inside its circle that still sees the light
   * (`open` above 0), multiply in how much of a flame `light.y` metres over its ground reaches that ground point: 1 all
   * of it … 0 none. The patch is as in `TrunkShadows.shade`.
   */
  shade(light: { x: number; y: number; z: number; radius: number }, originX: number, originZ: number, t: number, c0: number, c1: number, r0: number, r1: number,
    open: Float64Array): void {
    const lx = light.x, lz = light.z, rSq = light.radius * light.radius, width = c1 - c0 + 1;
    const from = this.ground(lx, lz) + light.y;
    for (let row = r0; row <= r1; row++) {
      const sz = lz - (originZ + (row + 0.5) * t), szSq = sz * sz;
      if (szSq >= rSq) continue;
      for (let column = c0, g = (row - r0) * width; column <= c1; column++, g++) {
        const sx = lx - (originX + (column + 0.5) * t);
        if (sx * sx + szSq >= rSq || open[g] <= 0) continue;
        const px = lx - sx, pz = lz - sz, dx = px - lx, dz = pz - lz, distance = Math.sqrt(dx * dx + dz * dz);
        // Close by, nothing rises between; the samples need to be a metre apart or so to find a crest.
        if (distance < 1.6) continue;
        const to = this.ground(px, pz) + 0.3, steps = Math.min(10, Math.ceil(distance / 0.9));
        let deepest = 0;
        for (let i = 1; i < steps; i++) {
          const f = i / steps, rise = this.ground(lx + dx * f, lz + dz * f) - (from + (to - from) * f);
          if (rise > deepest) deepest = rise;
        }
        const k = Math.min(1, deepest / 0.45);
        open[g] *= 1 - k * k * (3 - 2 * k);
      }
    }
  }
}
