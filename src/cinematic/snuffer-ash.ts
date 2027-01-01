import * as TSL from 'three/tsl';
import type * as THREE from 'three';
import type { Node } from 'three/webgpu';

/**
 * The Snuffer burning away to ash (the finale), shared by every one of its materials: the burn front's height over the
 * ground it stands on, in its own units (its scale's metres; far below while it is whole), that ground and its scale.
 * Above the front it is whole, charring black toward it; at the front an ember edge glows; below it, gone.
 */
export const SNUFFER_ASH = { front: TSL.uniform(-100), ground: TSL.uniform(0), scale: TSL.uniform(1) };

/**
 * Where the burn front has reached on this pixel: kept (1 whole, 0 gone), how charred (0 black … 1 untouched), the
 * ember edge's glow. `wool`: the Keeper's wool texture, whose fibres make the front ragged.
 */
export function burnAway(wool: THREE.Texture): { kept: Node<'float'>; char: Node<'float'>; glow: Node<'vec3'> } {
  const p = TSL.positionWorld, height = p.y.sub(SNUFFER_ASH.ground).div(SNUFFER_ASH.scale);
  // A ragged front: the wool's fibres (in world metres) and a slow wave, so it eats in tongues, not a level line.
  const noise = (TSL.texture(wool, p.xz.mul(0.23).add(p.y.mul(0.17))) as Node<'vec4'>).r.mul(0.5)
    .add(TSL.sin(p.x.mul(2.3).add(p.y.mul(3.1)).add(p.z.mul(1.7))).mul(0.14));
  const edge = height.add(noise.mul(0.75)).sub(SNUFFER_ASH.front);
  const rim = TSL.float(1).sub(TSL.smoothstep(0, 0.1, edge)), warm = TSL.float(1).sub(TSL.smoothstep(0.05, 0.4, edge));
  return { kept: TSL.step(0, edge), char: TSL.smoothstep(0.02, 0.5, edge), glow: TSL.vec3(3.4, 1.15, 0.22).mul(rim).add(TSL.vec3(0.5, 0.12, 0.02).mul(warm)) };
}
