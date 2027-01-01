import {contactFrost} from './contact-frost.js';
import {graniteAt} from '../render/granite.js';
import { snowCover } from './snow-cover.js';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { WOOD_TEXELS, WOOD_TILE } from '../render/wood-texture.js';

/**
 * How the props' surfaces wear their age. Timber: the old-timber tile's fibres, splits and knots (`NightRender.wood`)
 * in each part's own frame, `contrast` of tone between pale fibres and dark years, splits `split` dark and `splitDepth`
 * deep, knots `knot` dark, rings on the cut ends; every board weathered toward silver-grey (`grey`, more on the faces
 * that look up at the sky: `bleach`), damp and dark toward its foot (`damp` metres up), its worn edges a little paler
 * (`wear`), pale lichen crusting the tops in patches (`lichen`), and dry: only a faint `gloss`. All of them take the candle light with a harder edge (`wrap`) than the soft
 * creatures do, so their shape and grooves read in it.
 */
const AGE = { contrast: 1.05, split: 0.85, splitDepth: 0.006, knot: 0.45, grey: 0.2, bleach: 0.32, damp: 0.5, wear: 0.22, lichen: 0.55, gloss: 0.022, wrap: 0.2 } as const;

/**
 * Timber, damp masonry, tarnished iron, cloth and glaze share one draw while retaining distinct surfaces. `position`
 * moves the vertices (and must turn the normals with them, as `propMotion` does): swinging lantern cages, crows.
 */
export function propMaterial(night: NightRender, name: string, moon = 1.1, position?: Node<'vec3'>, riverStone=false, sheltered=false, fractured=false): MeshBasicNodeMaterial {
  const surface = TSL.attribute<'float'>('propSurface', 'float'), p = TSL.attribute<'vec4'>('propLocal', 'vec4');
  // The kind is the whole part of the tag, the part's own seed its fraction (see `tagPropSurface`).
  const kind = TSL.floor(surface.add(0.001)), seed = TSL.fract(surface).div(0.45);
  const is = (k: number) => TSL.float(1).sub(kind.sub(k).abs().min(1));
  const wood = is(0), stone = is(1), metal = is(2), cloth = is(3), glaze = is(4);
  const grain = night.surfaceRelief(0.45, 0.1);
  // Timber: across the part's face and along it, the tile offset by the part's own seed.
  const across = p.x.add(p.y.mul(0.83)), along = p.z;
  const timberUv = TSL.vec2(across.div(WOOD_TILE.across), along.div(WOOD_TILE.along)).add(TSL.vec2(seed.mul(7.31), seed.mul(3.17)));
  const timber = TSL.texture(night.wood, timberUv);
  // Its relief only where a texel spans a pixel or more (finer, the bent normals stipple the boards), from a softer mip.
  const crisp = TSL.float(1).sub(TSL.smoothstep(0.5, 1.6, TSL.fwidth(timberUv).length().mul(WOOD_TEXELS)));
  const relief = TSL.texture(night.wood, timberUv).bias(TSL.float(1)).a;
  const ends = TSL.smoothstep(0.72, 0.96, p.w);
  // The cut ends show their rings, finer toward the heart, cracked across.
  const rings = TSL.sin(p.xy.length().mul(105).add(grain.mul(2.5))).mul(0.5).add(0.5);
  const fibre = TSL.mix(timber.r, rings.mul(0.45).add(0.35), ends);
  const split = timber.g.mul(TSL.float(1).sub(ends)), knot = timber.b.mul(TSL.float(1).sub(ends));
  const strata = TSL.sin(TSL.positionWorld.y.mul(15).add(grain.mul(4))).mul(0.035);
  const woodTone = fibre.sub(0.5).mul(AGE.contrast).add(1).mul(TSL.float(1).sub(split.mul(AGE.split))).mul(TSL.float(1).sub(knot.mul(AGE.knot)));
  const tone = TSL.mix(TSL.float(0.85).add(grain.mul(0.25)).add(strata.mul(stone)), woodTone.mul(grain.mul(0.3).add(0.85)), wood);
  const base = TSL.vertexColor().rgb;
  // Weathered: old wood goes silver-grey, most where it faces the sky; dark and damp toward the ground.
  const normal = TSL.normalWorld, sky = TSL.smoothstep(0.3, 0.95, normal.y);
  const grey = TSL.vec3(TSL.luminance(base)).mul(TSL.vec3(1.08, 1.02, 0.94)).mul(1.25);
  const weathered = TSL.mix(base, grey, sky.mul(AGE.bleach).add(AGE.grey).mul(wood));
  const above = TSL.positionWorld.y.sub(night.groundAt(TSL.positionWorld)).max(0);
  const damp = TSL.float(1).sub(TSL.smoothstep(0, AGE.damp, above)).mul(wood.add(stone.mul(0.6)));
  // Worn edges catch the light paler: where the surface turns sharply (a bevel), not across a broad round.
  const curvature = TSL.fwidth(normal).length().div(TSL.fwidth(TSL.positionWorld).length().max(1e-5));
  const wear = TSL.smoothstep(18, 70, curvature).mul(wood.mul(AGE.wear).add(stone.mul(0.12)));
  const patina = TSL.smoothstep(0.57, 0.76, grain).mul(metal).mul(0.4);
  const aged = weathered.mul(tone).mul(TSL.float(1).sub(damp.mul(0.35))).mul(wear.add(1));
  // Lichen: pale grey-green crusts in patches on the old wood that faces the sky (where the relief is highest).
  const crust = TSL.smoothstep(0.6, 0.68, grain.add(timber.r.mul(0.12))).mul(TSL.smoothstep(0.15, 0.7, normal.y)).mul(wood).mul(AGE.lichen);
  const {cover:cap,powder} = riverStone ? snowCover(.58,.96) : snowCover();
  const granite=riverStone ? graniteAt(night.granite) : null;
  const edge=granite ? granite.height.sub(.5).mul(.89).mul(stone) : TSL.float(0);
  const settled=sheltered ? cap.mul(TSL.smoothstep(2.52,3.16,above)) : riverStone ? TSL.smoothstep(.25,1,cap.add(edge.mul(cap.mul(cap.oneMinus()).mul(4)))).mul(TSL.smoothstep(.055,.22,above)).mul(.91) : cap;
  const cover=fractured ? settled.max(TSL.smoothstep(.135,.43,above.add(edge.mul(.32))).oneMinus().mul(.89)) : settled;
  const dry = cover.oneMinus();
  const uncovered = TSL.mix(TSL.mix(aged, TSL.vec3(0.13, 0.15, 0.1), crust), TSL.vec3(0.045, 0.075, 0.06), patina);
  const rock=granite ? granite.color.mul(fractured ? base.mul(3.55).add(.23) : base.mul(2.4).add(.71)).mul(TSL.smoothstep(.01,.22,above).mul(.34).add(.66)) : uncovered;
  const albedo = TSL.mix(granite ? TSL.mix(uncovered,rock,stone) : uncovered,powder,cover);
  const bump = grain.mul(stone.mul(0.025).add(wood.mul(0.004)).add(metal.mul(0.0015)).add(cloth.mul(0.002)))
    .add(relief.sub(0.5).mul(AGE.splitDepth * 2).mul(wood).mul(TSL.float(1).sub(ends)).mul(crisp))
    .add(rings.mul(0.0008).mul(wood).mul(ends));
  // Dry timber: the faintest sheen, on the smooth fibres only, none in a split.
  const woodGloss = TSL.float(AGE.gloss).mul(fibre.mul(0.7).add(0.5)).mul(TSL.float(1).sub(split));
  // The shade on the ground reaches up their feet and walls: dark where they stand, in the moon shadow of a house or a crown.
  const result=night.createMaterial({ name, albedo, moon, near: true, rim: riverStone ? .035 : .12, position, shade: night.standingShade(), wrap: AGE.wrap,
    roughness:granite ? TSL.mix(TSL.float(.54),granite.rough,stone).add(cover.mul(.09)) : undefined,
    gloss: woodGloss.mul(wood).add(stone.mul(riverStone ? .029 : .13)).add(metal.mul(0.53)).add(glaze.mul(0.44)).add(cloth.mul(0.06)).mul(dry).add(cover.mul(0.012)), sharpness: 42,
    sheen: metal.mul(0.045).add(glaze.mul(0.025)).mul(dry), bump: granite ? TSL.mix(bump,granite.height.mul(.013),stone).mul(dry) : bump.mul(dry), bumpDepth: 1, fuzz: cloth.mul(0.13) });
  if(fractured)result.colorNode=contactFrost(night,result.colorNode as Node<'vec3'>,TSL.smoothstep(.12,.31,above.add(edge.mul(.19))).oneMinus().mul(TSL.smoothstep(41,43,TSL.positionWorld.z)));
  return result;
}
