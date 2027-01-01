import type * as THREE from 'three';
import type { ForestMap } from '../world/forest-map.js';
import { hypot2 } from '../util/math.js';

/** Bakes into the shade mask (see `propShadowMask`): R is contact darkening, G the moon's shadow. All once, at load, after the mask is built. */
export class ShadeBake {
  constructor(private readonly texture: THREE.DataTexture, private readonly params: THREE.Vector4, private readonly moon: THREE.Vector3) {}

  /** The mask's texels and where they lie: its data, its size, its corner and one texel's size (m). */
  private get grid(): { data: Uint8Array; columns: number; rows: number; minX: number; minZ: number; texel: number } {
    const image = this.texture.image, columns = image.width;
    return { data: image.data as Uint8Array, columns, rows: image.height, minX: this.params.x, minZ: this.params.y, texel: 1 / (this.params.z * columns) };
  }

  /**
   * Darken the ground a little under each of these (plants, stones): `strength` at the centre, gone at `radius`. Into
   * the shade mask's contact channel (it dims all light there), once, after the mask is built.
   */
  contact(spots: readonly { x: number; z: number; radius: number; strength: number }[]): void {
    const { data, columns, rows, minX, minZ, texel } = this.grid;
    for (const spot of spots) {
      const c0 = Math.max(0, Math.floor((spot.x - spot.radius - minX) / texel)), c1 = Math.min(columns - 1, Math.floor((spot.x + spot.radius - minX) / texel));
      const r0 = Math.max(0, Math.floor((spot.z - spot.radius - minZ) / texel)), r1 = Math.min(rows - 1, Math.floor((spot.z + spot.radius - minZ) / texel));
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const dx = minX + (column + 0.5) * texel - spot.x, dz = minZ + (row + 0.5) * texel - spot.z, d = Math.sqrt(dx * dx + dz * dz) / spot.radius;
        if (d >= 1) continue;
        const index = (row * columns + column) * 4, value = Math.round((1 - d * d) * (1 - d * d) * spot.strength * 255);
        if (value > data[index]) data[index] = value;
      }
    }
    this.texture.needsUpdate = true;
  }

  /**
   * The ground's own moon shadow: the moon stands low in the north, so a crest throws a long soft shadow down the slope
   * behind it and the hollows beyond a ridge lie dark. Each texel looks toward the moon for ground that rises above its
   * line of sight (softer the farther the rise), into the shade mask's moon channel. Once, at load.
   */
  terrainMoon(map: ForestMap): void {
    const { data, columns, rows, minX, minZ, texel } = this.grid;
    const away = hypot2(this.moon.x, this.moon.z), dx = this.moon.x / away, dz = this.moon.z / away, slope = this.moon.y / away;
    let maxGround = map.stream.bridge.deck;
    for (let r = 0; r < map.heightRows; r++) for (let c = 0; c < map.heightColumns; c++) {
      const h = map.sample(c, r);
      if (h > maxGround) maxGround = h;
    }
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const px = minX + (column + 0.5) * texel, pz = minZ + (row + 0.5) * texel, from = map.ground(px, pz) + 0.12;
      let worst = -1;
      for (let t = 0.8; t <= 34; t += 0.6 + t * 0.05) {
        const threshold = Math.max(-0.6, worst);
        if (worst >= 0.6 || (slope + threshold * 0.045 >= 0 && from + t * slope + threshold * (0.12 + t * 0.045) >= maxGround)) break;
        const over = map.ground(px + dx * t, pz + dz * t) - (from + t * slope);
        const soft = over / (0.12 + t * 0.045);
        if (soft > worst) worst = soft;
      }
      if (worst <= -0.6) continue;
      const k = Math.min(1, (worst + 0.6) / 1.2), shade = k * k * (3 - 2 * k) * 0.7, index = (row * columns + column) * 4 + 1;
      data[index] = Math.max(data[index], Math.round(shade * 255));
    }
    this.texture.needsUpdate = true;
  }

  /**
   * The low moon's shadow of round things (rocks): each a soft disc `radius` wide swept away from the moon for as far as
   * its `height` throws it, fading toward its end, into the shade mask's moon channel; and a little contact darkening
   * round its foot. Once, after the mask is built.
   */
  moonShadow(casters: readonly { x: number; z: number; radius: number; height: number; strength?: number }[]): void {
    const { data, columns, rows, minX, minZ, texel } = this.grid;
    const away = hypot2(this.moon.x, this.moon.z), ax = -this.moon.x / away, az = -this.moon.z / away;
    const slope = this.moon.y / away;
    for (const caster of casters) {
      const length = Math.min(caster.height / slope, caster.height * 4.5), reach = caster.radius + 0.6;
      const x0 = Math.min(caster.x, caster.x + ax * length) - reach, x1 = Math.max(caster.x, caster.x + ax * length) + reach;
      const z0 = Math.min(caster.z, caster.z + az * length) - reach, z1 = Math.max(caster.z, caster.z + az * length) + reach;
      const c0 = Math.max(0, Math.floor((x0 - minX) / texel)), c1 = Math.min(columns - 1, Math.floor((x1 - minX) / texel));
      const r0 = Math.max(0, Math.floor((z0 - minZ) / texel)), r1 = Math.min(rows - 1, Math.floor((z1 - minZ) / texel));
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const px = minX + (column + 0.5) * texel - caster.x, pz = minZ + (row + 0.5) * texel - caster.z;
        // Along the shadow and across it: a capsule from the caster away from the moon, widening a little and fading.
        const along = Math.max(0, Math.min(length, px * ax + pz * az)), dx = px - ax * along, dz = pz - az * along;
        const width = caster.radius * (1 + along / Math.max(0.01, length) * 0.3), across = hypot2(dx, dz) / width;
        const strength = caster.strength ?? 1;
        const shade = across >= 1 ? 0 : (1 - across * across) * 0.6 * strength * (1 - (along / Math.max(0.01, length)) ** 1.5);
        const near = hypot2(px, pz) / (caster.radius * 1.25), contact = near >= 1 ? 0 : (1 - near * near) ** 2 * 0.5 * strength;
        const index = (row * columns + column) * 4;
        data[index] = Math.max(data[index], Math.round(contact * 255));
        data[index + 1] = Math.max(data[index + 1], Math.round(shade * 255));
      }
    }
    this.texture.needsUpdate = true;
  }

  /**
   * What stands on the ground (props, Old Jack): a contact ring hugging its foot (`radius` round, `foot` dark up to its
   * edge and gone a little way out, farther round a big thing: at full strength no flame lights the ground there, and
   * read by the thing itself it darkens its own foot) and the low moon's shadow (`moonShadow`, `strength` of it).
   * Once, after the mask is built.
   */
  standing(casters: readonly { x: number; z: number; radius: number; height: number; strength?: number; foot?: number }[]): void {
    const { data, columns, rows, minX, minZ, texel } = this.grid;
    for (const caster of casters) {
      const reach = Math.min(1, Math.max(0.45, Math.min(caster.height, caster.radius * 3) * 0.4)), outer = caster.radius + reach;
      const c0 = Math.max(0, Math.floor((caster.x - outer - minX) / texel)), c1 = Math.min(columns - 1, Math.floor((caster.x + outer - minX) / texel));
      const r0 = Math.max(0, Math.floor((caster.z - outer - minZ) / texel)), r1 = Math.min(rows - 1, Math.floor((caster.z + outer - minZ) / texel));
      const strength = caster.foot ?? 1;
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const d = hypot2(minX + (column + 0.5) * texel - caster.x, minZ + (row + 0.5) * texel - caster.z);
        if (d >= outer) continue;
        const t = Math.min(1, Math.max(0, (d - caster.radius - 0.05) / reach)), index = (row * columns + column) * 4;
        data[index] = Math.max(data[index], Math.round((1 - t * t * (3 - 2 * t)) * strength * 255));
      }
    }
    this.texture.needsUpdate = true;
    this.moonShadow(casters);
  }
}
