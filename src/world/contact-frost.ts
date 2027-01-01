import * as N from 'three/tsl';
import type {NightRender} from '../render/night-material.js';
import type {Node} from 'three/webgpu';

// Match reflected skylight on both sides of the short, concave snow fillet.
export function contactFrost(night:NightRender,color:Node<'vec3'>,weight:Node<'float'>){
  const p=N.positionWorld;
  const fleck=N.texture(night.surface,p.xz.mul(1.17).add(p.y.mul(.45))).r.sub(.5);
  const bounced=night.moonColor.rgb.mul(N.vec3(1.29,1.08,.78)).mul(fleck.mul(.22).add(.94));
  return N.mix(color,bounced,weight.mul(.62));
}
