import type * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { TONES } from './gloam-shapes.js';

/**
 * Its eyeshine: cold and sickly against the candles' gold. Like a real spider's it is retroreflective: a hard little
 * point at the heart of each glossy black eye, brightest looking straight in (the Keeper's lantern is by the eye).
 */
export const EYESHINE = { r: 0.72, g: 1, b: 0.62 } as const;

const tone = (color: THREE.Color): Node<'vec3'> => TSL.vec3(color.r, color.g, color.b);
const below = (edge: number, width: number, x: Node<'float'>): Node<'float'> => TSL.float(1).sub(TSL.smoothstep(edge, edge + width, x));

/**
 * The abdomen's markings at `u` (where on its unit sphere, +Z toward the carapace): the dark leaf of its folium down
 * the back with pale chevrons across it and a pale outline, two pale spots at its front, mottled brown flanks, dark
 * beneath.
 */
function abdomenTone(u: Node<'vec3'>, mottle: Node<'float'>): Node<'vec3'> {
  const along = u.z.negate(), across = u.x.abs(), up = u.y;
  const width = TSL.float(1).sub(along.mul(along).mul(0.55)).mul(0.3);
  const back = TSL.smoothstep(-0.05, 0.35, up);
  const leaf = TSL.smoothstep(0, 0.035, width.sub(across)).mul(back);
  const chevron = TSL.smoothstep(0.8, 0.97, TSL.sin(along.mul(1.05).add(across.mul(1.5)).mul(13))).mul(leaf);
  const outline = below(0.01, 0.025, across.sub(width).abs()).mul(back);
  const spots = below(0.06, 0.03, TSL.vec2(across.sub(0.24), u.z.sub(0.5)).length()).mul(TSL.smoothstep(0.25, 0.45, up));
  const flank = TSL.mix(tone(TONES.dark), tone(TONES.brown), mottle.mul(0.8).add(0.2));
  const pale = TSL.max(chevron, TSL.max(outline.mul(0.7), spots.mul(0.75))).mul(0.85);
  const marked = TSL.mix(TSL.mix(flank, tone(TONES.dark), leaf.mul(0.9)), tone(TONES.bone), pale);
  return TSL.mix(marked, tone(TONES.dark), below(-0.6, 0.6, up).mul(0.75)) as Node<'vec3'>;
}

/** The carapace's markings at `u`: a pale stripe down its middle and along each side, dark lines raying from its centre. */
function carapaceTone(u: Node<'vec3'>): Node<'vec3'> {
  const top = TSL.smoothstep(-0.1, 0.5, u.y), across = u.x.abs();
  const rays = TSL.pow(TSL.sin(TSL.atan(u.x, u.z.add(0.25)).mul(5)).abs(), 3).mul(top);
  const stripe = below(0.08, 0.06, across).mul(top), flank = below(0.05, 0.05, across.sub(0.62).abs()).mul(top);
  const base = TSL.mix(tone(TONES.brown), tone(TONES.dark), rays.mul(0.5).add(0.45));
  const marked = TSL.mix(base, tone(TONES.pale), TSL.min(1, stripe.mul(0.75).add(flank.mul(0.55))));
  return TSL.mix(marked, tone(TONES.dark), below(-0.5, 0.5, u.y).mul(0.8)) as Node<'vec3'>;
}

/**
 * Combed hair, cheaply: the night's surface noise stretched along the way the hairs lie (down a leg; back toward the
 * spinnerets on the body) into fine streaks, dark between them and light along them, fading out with distance before
 * they can shimmer.
 */
function strands(night: NightRender, body: Node<'float'>): Node<'float'> {
  const comb = TSL.mix(TSL.vec3(1.6, 0.2, 1.6), TSL.vec3(1.6, 1.6, 0.2), body);
  const streak = night.relief(TSL.positionGeometry.mul(comb), TSL.normalGeometry, 0.05);
  const near = below(5, 11, TSL.positionView.length());
  return TSL.mix(TSL.float(1), TSL.mix(TSL.float(0.45), TSL.float(1.45), streak), near) as Node<'float'>;
}

/**
 * The Gloam's one material. Vertex colours carry its base tones and joint rings; the carapace and abdomen are marked
 * per pixel; hairy parts (`fur`) are combed into strands, take a soft velvet edge from the flames and the moon and
 * glow warm where a flame stands behind them; bare chitin and the eyes are glossy, and the eyes shine back at the
 * camera. Burning, its hairs smoulder in drifting patches. It dissolves in and out (`presence`) as it comes and goes.
 */
export function gloamMaterial(night: NightRender, eyeGlow: Node<'float'>, burn: Node<'float'>, presence: Node<'float'>): MeshBasicNodeMaterial {
  const tint = TSL.attribute<'vec3'>('color', 'vec3'), fur = TSL.attribute<'float'>('fur', 'float'), eye = TSL.attribute<'float'>('eye', 'float');
  const mark = TSL.attribute<'vec4'>('mark', 'vec4'), u = mark.xyz, kind = mark.w;
  const abdomen = TSL.step(0.5, kind).mul(TSL.step(kind, 1.5)), carapace = TSL.step(1.5, kind);
  // Local coordinates keep the mottling and the hair on the skin as the bones move.
  const pores = night.relief(TSL.positionGeometry, TSL.normalGeometry, 0.05);
  // (Branching the markings to the carapace and abdomen measured no faster, Oct 2026: its cost is the near flames and
  // the reliefs, not this.)
  const marked = TSL.mix(TSL.mix(tint, abdomenTone(u, pores), abdomen), carapaceTone(u), carapace);
  const albedo = marked.mul(pores.mul(0.22).add(0.86)).mul(TSL.mix(TSL.float(1), strands(night, TSL.step(0.5, kind)), fur));
  const facing = TSL.dot(TSL.normalView, TSL.positionView.negate().normalize()).max(0);
  const shine = TSL.vec3(EYESHINE.r, EYESHINE.g, EYESHINE.b).mul(facing.pow(10).mul(1.1).add(0.05)).mul(eye).mul(eyeGlow);
  const p = TSL.positionGeometry, drift = night.time.mul(0.8);
  const embers = TSL.smoothstep(0.25, 0.7, TSL.sin(p.x.mul(9.1).add(drift)).mul(TSL.sin(p.y.mul(7.3).sub(drift))).mul(TSL.sin(p.z.mul(8.7).add(p.y.mul(3)))));
  const smoulder = TSL.vec3(1, 0.3, 0.04).mul(burn.mul(fur).mul(embers.mul(0.97).add(0.03)).mul(0.7));
  // (No outline of its own in its fight: Oct 11 2026, Ricardo: it looked "heavily glow outlined"... "keep it as how he
  // was outside of this fight... A subtle moonlight glow is great. But that's all." The moon's rim on its fur is that.)
  return night.createMaterial({ name: 'Gloam', albedo: albedo as Node<'vec3'>, moon: 0.6,
    gloss: TSL.float(1).sub(fur).mul(0.32).add(0.05).add(eye.mul(3)), sharpness: 64, fuzz: fur.mul(0.6), rim: fur.mul(0.16).add(0.04),
    bump: pores, bumpDepth: 0.002, near: true, translucent: 0.5, emissive: shine.add(smoulder), fade: presence });
}
