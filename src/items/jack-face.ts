import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { EYES, GRIN, JACK_FOOT, NOSE, SAG, grinProfile, type Feature } from './hearth-carving.js';

type Float = Node<'float'>;
type Vec2 = Node<'vec2'>;
type Vec3 = Node<'vec3'>;

/**
 * How much of his fire glows through his skin at this height: less toward the ground, where his belly curves under
 * into the dark (shared by the shell and the face patch over it, so they meet without a seam).
 */
export function jackSkinGlow(night: NightRender): Node<'float'> {
  const above = TSL.positionWorld.y.sub(night.groundAt(TSL.positionWorld));
  return TSL.mix(TSL.float(0.15), TSL.float(1), TSL.smoothstep(0.1, JACK_FOOT + 0.4, above));
}

/** How deep the knife went (the shell's thickness), in units of his radius. */
const WALL = 0.065;
/** The bevel along every cut edge (narrower on a thin slit, so a sliver of glow stays). */
const BEVEL = 0.014;
/** How far a frown pulls the grin's corners below its carved smile, per unit of `smile` under 1. */
const CORNERS = 0.26;
/** How far from a cut his skin still catches its glow. */
const SPILL = 0.05;
/** At most this far across per unit deep does a look into a cut travel: a grazing look meets the wall, not the next cut. */
const SLANT = 2.2;

/** A cut at a point: its signed distance (below zero inside, in units of the radius) and half its height there. */
interface Cut { d: Float; half: Float }
interface Triangle { cx: Float; hw: Float; y0: Float; tilt: Float; apex: Float; height: Float }

const triangleOf = (feature: Feature): Triangle => ({ cx: TSL.float(feature.cx), hw: TSL.float(feature.hw), y0: TSL.float(feature.y0),
  tilt: TSL.float(feature.tilt), apex: TSL.float(feature.apex), height: TSL.float(feature.height) });

/**
 * A triangular cut (an eye, the nose): the band between its base and a tent rising to its peak. Below 1, `open` cuts
 * the top level like a lid (tilted by `lidTilt`), above 1 the whole tent stretches (wide with alarm); `squint` lifts the
 * base in the middle (a happy eye's arch) and `shut` sags it (a sleeper's closed eye). The distance is measured across
 * each edge's slope, so bevels keep their width on the steep sides.
 */
function triangle(p: Vec2, shape: Triangle, open: Float, lidTilt: Float, squint: Float, shut: Float): Cut {
  const t = p.x.sub(shape.cx).div(shape.hw), rising = t.lessThan(shape.apex);
  const tent = TSL.select(rising, t.add(1).div(shape.apex.add(1)), TSL.float(1).sub(t).div(TSL.float(1).sub(shape.apex)));
  const tentSlope = TSL.select(rising, TSL.float(1).div(shape.apex.add(1)), TSL.float(-1).div(TSL.float(1).sub(shape.apex)));
  const lid = open.sub(lidTilt.mul(t)), wide = open.greaterThan(1);
  const reach = TSL.select(wide, tent.mul(open), TSL.min(tent, lid));
  const reachSlope = TSL.select(wide, tentSlope.mul(open), TSL.select(tent.lessThan(lid), tentSlope, lidTilt.negate()));
  const arch = TSL.float(1).sub(t.mul(t)).max(0), archSlope = TSL.select(t.abs().lessThan(1), t.mul(-2), TSL.float(0));
  const sag = shut.mul(SAG), lift = squint.mul(shape.height).mul(0.72);
  const base = shape.y0.add(shape.tilt.mul(t)).sub(sag.mul(arch));
  const bottom = base.add(lift.mul(arch)), top = base.add(shape.height.mul(reach));
  const bottomSlope = shape.tilt.add(lift.sub(sag).mul(archSlope)).div(shape.hw);
  const topSlope = shape.tilt.sub(sag.mul(archSlope)).add(shape.height.mul(reachSlope)).div(shape.hw);
  const d = TSL.max(p.y.sub(top).div(topSlope.mul(topSlope).add(1).sqrt()), bottom.sub(p.y).div(bottomSlope.mul(bottomSlope).add(1).sqrt()));
  return { d, half: top.sub(bottom).mul(0.5).max(0) };
}

/**
 * The grin: its lips part about their middle line (`mouth`: 0 shut, 1 the carved grin, above 1 agape, the teeth with
 * them), its corners droop as the smile goes (`smile`: 1 the carved smile, 0 flat, below 0 a frown) and it purses into
 * an 'O' with `round`.
 */
function grin(p: Vec2, profile: THREE.Texture, mouth: Float, smile: Float, round: Float): Cut {
  const rest = TSL.texture(profile, TSL.vec2(p.x.sub(GRIN.from).div(GRIN.to - GRIN.from), 0.5));
  const t = p.x.sub(GRIN.middle).div(GRIN.reach), droop = TSL.float(1).sub(smile).mul(CORNERS);
  const bend = t.mul(t).min(1.21), bendSlope = TSL.select(t.abs().lessThan(1.1), t.mul(2 / GRIN.reach), TSL.float(0));
  // (Past the corners the lips stay shut however far the mouth is: there the gap is not scaled.)
  const parting = TSL.select(rest.y.greaterThan(0), mouth, TSL.float(1));
  const middle = rest.x.sub(droop.mul(bend)), half = rest.y.mul(parting);
  const above = TSL.select(p.y.greaterThanEqual(middle), TSL.float(1), TSL.float(-1));
  const slope = rest.z.sub(droop.mul(bendSlope)).add(rest.w.mul(parting).mul(above));
  const lips = p.y.sub(middle).abs().sub(half).div(slope.mul(slope).add(1).sqrt());
  // The 'O': an oval about the grin's middle, rounder the wider he gapes.
  const width = mouth.mul(0.03).add(0.12), height = mouth.mul(0.07).add(0.075);
  const oval = TSL.vec2(p.x.sub(GRIN.o[0]).div(width), p.y.sub(GRIN.o[1]).div(height)).length().sub(1).mul(TSL.min(width, height));
  return { d: TSL.mix(lips, oval, round), half: TSL.mix(half, height, round) };
}

/**
 * Old Jack's carved face, cut in the shader of a patch of his skin (`carveHearth`): the eyes, nose and grin are
 * distance fields that change shape with his mood, so the cuts themselves narrow, arch, gape and round. Each cut is
 * a real hole in the look of it: a bevel at its edge, and a wall as deep as the shell, seen on the far side of the cut
 * as the eye's ray goes in; past the wall he is hollow: the ray crosses his middle, where a big flame burns (it moves
 * against the cuts as you move, so it reads as deep inside), and goes on to his inner back wall, lit by it; the hot
 * cores of his eyes burn deeper still.
 */
export class JackFace {
  /** How far open his eyes are (0 shut … 1 open, above 1 wide in alarm), and how far each opens of that (left, right). */
  readonly lid = TSL.uniform(0.4);
  readonly eyes = TSL.uniform(new THREE.Vector2(1, 1));
  /** The happy squint (the lower lids rising) and the brows' tilt (below 0 sad: the inner corners lift). */
  readonly squint = TSL.uniform(0);
  readonly brow = TSL.uniform(0);
  /** The mouth: how far open (1 the carved grin), how round (an 'O') and how it smiles (1 carved, 0 flat, below 0 a frown). */
  readonly mouth = TSL.uniform(0.5);
  readonly round = TSL.uniform(0);
  readonly smile = TSL.uniform(1);
  /** Where the hot cores of his eyes look (-1..1 across, up), and how big they are. */
  readonly look = TSL.uniform(new THREE.Vector2());
  readonly pupil = TSL.uniform(0.065);
  readonly material: MeshBasicNodeMaterial;
  private readonly profile = grinProfile();
  private readonly nose = triangleOf(NOSE);

  /** `heat`: how hot his fire burns (breath, gulps); `alight`: 1 lit … 0 cold (a few embers deep inside). */
  constructor(night: NightRender, radius: number, heat: Float, alight: Float) {
    const skin = TSL.attribute<'vec3'>('skin', 'vec3'), p = skin.xy.div(radius);
    // The eye's ray goes on into the shell, straight back from his face (+z, as he was carved), in his own frame.
    const toEye = TSL.modelWorldMatrixInverse.mul(TSL.vec4(TSL.cameraPosition, 1)).xyz.sub(TSL.positionLocal).normalize();
    const slant = toEye.xy.div(toEye.z.max(0.2)), lean = slant.div(slant.length().div(SLANT).max(1));
    const at = this.cuts(p), below = this.cuts(p.sub(lean.mul(WALL)));
    const edge = TSL.fwidth(at.d).mul(0.7).max(1e-4), deepEdge = TSL.fwidth(below.d).mul(0.7).max(1e-4);
    const cut = TSL.float(1).sub(TSL.smoothstep(edge.negate(), edge, at.d));
    const bevel = TSL.min(BEVEL, at.half.mul(0.4)).max(0.002);
    const onBevel = TSL.smoothstep(bevel.negate().sub(edge), bevel.negate().add(edge), at.d);
    // Below the bevel the cut goes straight in: the ray either reaches the fire or meets the wall, this far down it.
    const through = TSL.float(1).sub(TSL.smoothstep(deepEdge.negate(), deepEdge, below.d.add(bevel)));
    const top = at.d.add(bevel), foot = below.d.add(bevel), down = top.div(top.sub(foot).min(-1e-5)).clamp(0, 1);
    const flicker = TSL.sin(night.time.mul(2.3).add(skin.x.mul(2.2)).add(skin.y.mul(3))).mul(0.06).add(0.94);
    // Hotter deeper in each cut and toward the middle of his face, like flame deep inside; cold, only a red ember stays.
    const deep = below.d.negate().div(0.055).clamp(0, 1).mul(p.y.add(0.1).abs().oneMinus().clamp(0, 1));
    const ember = TSL.vec3(0.32, 0.035, 0.004).mul(deep.mul(deep)).mul(TSL.sin(night.time.mul(1.7).add(skin.x.mul(5))).mul(0.3).add(0.7));
    const fire = TSL.mix(ember, this.hollow(night, radius, toEye, heat, flicker), alight);
    // The hot cores of his eyes, deeper still, where he is looking. Wide with alarm, his eyes burn brighter.
    const core = p.sub(lean.mul(WALL * 1.8)), side = core.x.lessThan(0), [left, right] = EYES;
    const pick = (a: number, b: number): Float => TSL.select(side, TSL.float(a), TSL.float(b));
    const coreOpen = this.lid.mul(TSL.select(side, this.eyes.x, this.eyes.y)).min(1);
    const toward = core.sub(TSL.vec2(pick(left.cx, right.cx), pick(left.y0, right.y0).add(pick(left.height, right.height).mul(coreOpen).mul(0.36)))
      .add(this.look.mul(TSL.vec2(0.075, 0.05))));
    const gaze = TSL.mix(TSL.float(1), TSL.exp(TSL.dot(toward, toward).div(this.pupil.mul(this.pupil)).negate()).mul(0.95).add(0.8), below.eye);
    const wide = this.lid.sub(1).max(0).mul(below.eye).mul(1.6).add(1);
    // The cut flesh, lit by the fire within: faint at the skin, brighter down the bevel and on down the wall to its foot.
    const glowing = TSL.vec3(1.0, 0.5, 0.12).mul(heat.mul(0.3).add(0.5)).mul(alight);
    const wall = glowing.mul(down.pow(1.5).mul(0.6).add(0.38));
    const lip = glowing.mul(at.d.negate().div(bevel).clamp(0, 1).mul(0.3).add(0.08));
    const flesh = TSL.mix(TSL.vec3(0.42, 0.21, 0.04).mul(TSL.float(1).sub(through)), TSL.vec3(0.5, 0.26, 0.06), onBevel);
    // What shows through a cut (his fire, its noise, the hot cores) is worked out only where there is a cut: most of
    // the patch is plain skin. (The cuts' edges, their derivatives and the grin's texture stay outside the branch:
    // they need every pixel, and a texture's derivatives are not to be had inside one.)
    const inside = TSL.Fn(() => {
      const seen = TSL.vec3(0, 0, 0).toVar('jackInside');
      TSL.If(cut.greaterThan(0), () => { seen.assign(TSL.mix(TSL.mix(wall, fire.mul(gaze).mul(wide), through), lip, onBevel)); });
      return seen;
    })();
    // Uncut, the patch is his skin (as the shell draws it), catching the glow spilling out of each cut.
    const pores = night.relief(skin, TSL.normalGeometry, 0.25), facing = TSL.normalGeometry.z.max(0);
    const skinGlow = TSL.vec3(0.55, 0.18, 0.02).mul(facing.mul(facing).mul(0.25)).mul(heat).mul(jackSkinGlow(night));
    const spill = TSL.vec3(1.0, 0.36, 0.06).mul(TSL.float(1).sub(TSL.smoothstep(0, SPILL, at.d)).pow(2)).mul(heat.mul(alight).mul(0.22));
    this.material = night.createMaterial({ name: 'Old Jack carved face', near: true, albedo: TSL.mix(TSL.vertexColor().rgb.mul(pores.mul(0.3).add(0.82)), flesh, cut),
      emissive: TSL.mix(skinGlow.add(spill), inside, cut), gloss: TSL.mix(TSL.float(0.22), TSL.float(0.06), cut), sharpness: 40,
      sheen: TSL.float(0.04).mul(TSL.float(1).sub(cut)), bump: pores, bumpDepth: 0.012, shade: night.standingShade(JACK_FOOT) });
  }

  /**
   * What the eye sees through a cut: where its ray crosses his middle (the plane through his centre, units of his
   * radius) a teardrop flame burns, licking and swaying, white-gold at its heart and red at its edges; around and
   * behind it his inner wall glows, brightest by the flame. Colours stay in range so the flame keeps its orange.
   */
  private hollow(night: NightRender, radius: number, toEye: Vec3, heat: Float, flicker: Float): Vec3 {
    const time = night.time, surface = TSL.positionLocal;
    const middle = surface.xy.sub(toEye.xy.mul(surface.z.div(toEye.z.max(0.2)))).div(radius);
    const rise = middle.y.add(0.58).div(1.22).clamp(0, 1);
    const lick = TSL.mx_fractal_noise_float(TSL.vec3(middle.x.mul(3.2), middle.y.mul(2.4).sub(time.mul(2.7)), time.mul(0.35)), 3, 2, 0.5);
    const sway = TSL.sin(time.mul(2.1).add(middle.y.mul(3.4))).mul(0.07).mul(rise).add(lick.mul(0.05).mul(rise));
    const width = TSL.float(1).sub(rise).sqrt().mul(rise.add(0.08).pow(0.35)).mul(0.66).mul(heat.mul(0.15).add(0.9)).max(1e-3);
    const across = middle.x.sub(sway).div(width).abs();
    const inside = TSL.step(-0.6, middle.y).mul(TSL.step(middle.y, 0.66));
    const flame = TSL.float(1).sub(TSL.smoothstep(0.62, 1.0, across.add(lick.mul(0.35)).add(rise.pow(3).mul(0.35)))).mul(inside).mul(flicker);
    const core = TSL.float(1).sub(across).clamp(0, 1).mul(TSL.float(1).sub(rise).pow(0.6));
    const flameColor = TSL.mix(TSL.mix(TSL.vec3(0.8, 0.17, 0.015), TSL.vec3(1.25, 0.6, 0.1), core.sqrt()), TSL.vec3(1.4, 1.05, 0.6), core.pow(2.5));
    // His inside wall, lit by the flame: warm everywhere, brightest beside it, breathing with it.
    const near = TSL.vec2(middle.x.mul(0.8), middle.y.add(0.05)).length();
    const wall = TSL.vec3(0.62, 0.17, 0.02).mul(TSL.float(1.1).sub(near.mul(0.8)).clamp(0.15, 1)).mul(heat.mul(0.3).add(0.62)).mul(flicker);
    return TSL.mix(wall, flameColor.mul(heat.mul(0.2).add(0.9)), flame) as Vec3;
  }

  /** Every cut of his face at `p` (units of the radius): the nearest one's distance and half height, and whether it is an eye. */
  private cuts(p: Vec2): Cut & { eye: Float } {
    const left = p.x.lessThan(0), [l, r] = EYES;
    const pick = (a: number, b: number): Float => TSL.select(left, TSL.float(a), TSL.float(b));
    const open = this.lid.mul(TSL.select(left, this.eyes.x, this.eyes.y)), inner = pick(l.inner, r.inner);
    // Sad, the peak leans toward his nose and the lid lifts there (the outer corner droops); stern, the other way.
    const apex = pick(l.apex, r.apex).sub(this.brow.mul(inner).mul(0.8)).clamp(-0.75, 0.75);
    const shut = TSL.float(1).sub(TSL.smoothstep(0.05, 0.35, open));
    const eye = triangle(p, { cx: pick(l.cx, r.cx), hw: pick(l.hw, r.hw), y0: pick(l.y0, r.y0), tilt: pick(l.tilt, r.tilt), apex, height: pick(l.height, r.height) },
      open, this.brow.mul(inner).mul(0.45), this.squint, shut);
    const nose = triangle(p, this.nose, TSL.float(1), TSL.float(0), TSL.float(0), TSL.float(0));
    const mouth = grin(p, this.profile, this.mouth, this.smile, this.round);
    const others = TSL.min(nose.d, mouth.d), isEye = eye.d.lessThan(others);
    return { d: TSL.min(eye.d, others), half: TSL.select(isEye, eye.half, TSL.select(nose.d.lessThan(mouth.d), nose.half, mouth.half)),
      eye: TSL.select(isEye, TSL.float(1), TSL.float(0)) };
  }

  dispose(): void { this.profile.dispose(); }
}
