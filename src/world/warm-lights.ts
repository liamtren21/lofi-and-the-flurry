import * as TSL from 'three/tsl';

import type { Node } from 'three/webgpu';
import type { BakedSurface } from '../render/imported-model.js';
import type { NightRender } from '../render/night-material.js';

// Linear RGB shared by the window glass, festive bulbs and lit lanterns.
export const amber = () => TSL.vec3(2.92,1.26,.145);

// Streamed and resident houses use the same light response. The cottage's
// pre-lit diffuse texture is corrected before it enters the shared shader.
export function houseMaterial(night: NightRender, name: string, surface: BakedSurface,
  glass: Node<'float'>, bakedCottagePane?: Node<'float'>) {
  const { albedo, orm, normal } = surface;
  const level = TSL.reference('userData.houseLight','float',null);
  const seed = TSL.reference('userData.houseSeed','float',null);
  const flicker = TSL.sin(night.time.mul(2.1).add(seed)).mul(.04).add(.96);
  const base = bakedCottagePane ? albedo.mul(.62) : albedo;
  const tint = bakedCottagePane
    ? amber().mul(.76).add(TSL.vec3(0,-.045,.16).mul(bakedCottagePane))
    : amber();
  const color = base.mul(orm.r.mul(.22).add(.78))
    .mul(glass.mul(level.oneMinus()).mul(-.89).add(1));
  const windows = tint.mul(glass).mul(level).mul(flicker);
  return night.createMaterial({ name, albedo:color, normal, roughness:TSL.mix(orm.g.clamp(.32,.93),TSL.float(.16),glass), moon:1.12, candle:.85,
    near:true, shade:night.standingShade(), wrap:.22, rim:.09, diffuseFill:.26,
    emissive:color.mul(.115).add(windows) });
}
