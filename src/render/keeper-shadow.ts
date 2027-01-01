import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { LightDirection, LightField } from '../light/light-field.js';
import { clamp, damp, hypot2, smoothstep } from '../util/math.js';

/**
 * A soft projection of the Keeper's robe and hood into the ground's lighting shader. It follows the dominant
 * candle direction and dissolves when the crew surrounds them. Evaluating on the floor itself follows every
 * slope and preserves its stone relief, without another scene pass or a shadow map for each flame.
 */
export class KeeperShadow {
  /** Keeper x/z, projected length, opacity. */
  readonly anchor = TSL.uniform(new THREE.Vector4(0, 0, 1, 0));
  /** Direction away from the candles, smoothed as the crew moves. */
  readonly direction = TSL.uniform(new THREE.Vector2(0, -1));
  private readonly sample: LightDirection = { x: 0, z: 0, height: 0, intensity: 0 };

  constructor(private readonly light: LightField) {}

  update(x: number, z: number, dt: number): void {
    this.light.directionAt(x, z, this.sample);
    const light = this.sample, coherence = hypot2(light.x, light.z), anchor = this.anchor.value, direction = this.direction.value;
    const moved = hypot2(x - anchor.x, z - anchor.y) > 3, rate = moved ? 1 : 1 - Math.exp(-10 * dt);
    if (coherence > 0.06) {
      direction.x += (-light.x / coherence - direction.x) * rate;
      direction.y += (-light.z / coherence - direction.y) * rate;
    }
    anchor.x = x; anchor.y = z;
    anchor.z = damp(anchor.z, clamp(2.8 / (0.65 + light.height), 0.85, 3.2), 8, dt);
    const strength = smoothstep(0.1, 0.65, coherence) * light.intensity / (0.55 + light.intensity) * 0.86;
    anchor.w = moved ? strength : damp(anchor.w, strength, 10, dt);
  }

  mask(position: Node<'vec3'>): Node<'float'> {
    return TSL.Fn(() => {
      const delta = position.xz.sub(this.anchor.xy), direction = this.direction.div(this.direction.length().max(0.001));
      const along = TSL.dot(delta, direction), across = TSL.dot(delta, TSL.vec2(direction.y, direction.x.negate()));
      const length = this.anchor.z, progress = along.div(length).clamp(0, 1);
      const robe = TSL.max(across.abs().sub(TSL.mix(0.27, 0.46, progress)), TSL.max(along.negate().sub(0.08), along.sub(length.mul(0.76))));
      const hood = TSL.vec2(across.div(0.49), along.sub(length.mul(0.82)).div(length.mul(0.26))).length().sub(1).mul(0.4);
      const edge = TSL.min(robe, hood), softness = progress.mul(0.24).add(0.065);
      return TSL.float(1).sub(TSL.smoothstep(softness.negate(), softness, edge))
        .mul(TSL.float(1).sub(progress.mul(0.25))).mul(this.anchor.w);
    })() as Node<'float'>;
  }
}
