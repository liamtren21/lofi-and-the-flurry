import * as TSL from 'three/tsl';
import { EYE, EYE_RADIUS, MOUTH_Y } from './wick-geometry.js';
import type { Node } from 'three/webgpu';
import type { Keeper } from '../keeper/keeper.js';
import type { Wick } from './wick.js';
import type { Life, WickViewState } from './wick-life.js';
import { clamp } from '../util/math.js';
import type { Threat } from '../gloam/gloam.js';

interface Expression { open: number; tilt: number; x: number; y: number }

/** Per-character easing belongs to the view (on each Wick's `view` state, so departed Wicks release it with them). */
export class WickExpressions {
  private readonly target: Expression = { open: 1, tilt: 0, x: 0, y: 0 };

  /** `blend` is the frame's ease fraction (`1 - exp(-12 * dt)`, dt at most 0.1), the same for every Wick. */
  write(wick: Wick, view: WickViewState, keeper: Keeper, threat: Threat, blend: number, time: number, out: Float32Array, index: number): void {
    const face = view.face, life = view.life;
    let open = 1, tilt = 0.04, lookX = 0, lookY = 0;
    // Short, held glances with eased saccades, independently phased for every candle.
    const glance = Math.floor((time + wick.seed * 8) / (1.8 + wick.seed));
    lookX = Math.sin(glance * 3.7 + wick.seed * 19) * 0.009;
    lookY = Math.cos(glance * 2.1 + wick.seed * 31) * 0.004;
    switch (wick.state) {
      case 'carry': open = 0.72; tilt = 0.32; lookY = wick.attached ? 0.012 : 0.004; break;
      case 'clear': case 'kindle': open = 0.86; tilt = 0.14; lookY = 0.018; break;
      case 'cling': open = 0.59; tilt = 0.52; lookY = 0.008; break;
      case 'flight': case 'taken': open = 1.42; tilt = -0.08; lookY = 0.01; break;
      case 'hatch': open = 1.16; tilt = 0.1; lookY = 0.014; break;
      case 'snuffed': case 'lost': open = 0.38; tilt = -0.26; lookY = -0.018; break;
      case 'follow': case 'idle': {
        const dx = keeper.x - wick.x, dz = keeper.z - wick.z;
        if (wick.state === 'follow' || (keeper.ringing && dx * dx + dz * dz < 64)) {
          lookX = Math.sin(Math.atan2(dx, dz) - wick.heading) * 0.011;
          lookY = 0.007;
          if (keeper.ringing) { open = 0.66; tilt = -0.08; lookY = 0.014; }
        }
        const tx = threat.x - wick.x, tz = threat.z - wick.z;
        if (threat.present && tx * tx + tz * tz < 64) {
          open = 1.24; tilt = -0.18; lookY = 0.01;
          lookX = Math.sin(Math.atan2(tx, tz) - wick.heading) * 0.013 + Math.sin(time * 15 + wick.seed * 40) * 0.0015;
        }
        break;
      }
    }
    const target = this.target;
    target.open = open; target.tilt = tilt; target.x = lookX; target.y = lookY;
    this.emote(wick, life, target);
    face.open += (target.open - face.open) * blend; face.tilt += (target.tilt - face.tilt) * blend;
    face.x += (target.x - face.x) * blend; face.y += (target.y - face.y) * blend;
    const cycle = (time + wick.seed * 7) % (2.6 + wick.seed * 2.8);
    // Fast close, slightly slower opening. A blink squashes both the eye and its white catchlight together.
    const blink = cycle < 0.065 ? 1 - cycle / 0.065 : cycle < 0.18 ? (cycle - 0.065) / 0.115 : 1;
    const offset = index * 4;
    out[offset] = face.open * (0.09 + clamp(blink, 0, 1) * 0.91);
    out[offset + 1] = face.tilt; out[offset + 2] = face.x; out[offset + 3] = face.y;
  }
  private emote(wick: Wick, life: Life, target: Expression): void {
    if (life.peer) {
      const peer = life.peer;
      target.x = Math.sin(Math.atan2(peer.x - wick.x, peer.z - wick.z) - wick.heading - life.yaw) * 0.018;
      target.y = 0.002;
    }
    switch (life.mood) {
      case 'shocked': target.open = 1.45; target.tilt = -0.04; target.y = 0.01; break;
      case 'angry': target.open = 0.38; target.tilt = 0.55; target.y = -0.004; break;
      case 'happy': target.open = 0.64; target.tilt = -0.08; target.y = 0.012; break;
      case 'worried': target.open = 1.15; target.tilt = -0.25; break;
      case 'sleepy': target.open = 0.3; target.tilt = -0.2; target.y = -0.006; break;
      case 'proud': target.open = 0.72; target.tilt = -0.12; target.y = 0.014; break;
      default: break;
    }
    // An authored face (a squeeze under a heavy pumpkin, a dizzy eye roll, a yawn) overrides the rest by its weight.
    const weight = clamp(life.eyeWeight, 0, 1);
    if (weight > 0) {
      target.open += (life.eyeOpen - target.open) * weight; target.tilt += (life.eyeTilt - target.tilt) * weight;
      target.x += (life.eyeX - target.x) * weight; target.y += (life.eyeY - target.y) * weight;
    }
    // Negative openness carries a happy arch in the same float; positive eyes keep their round/sleepy silhouette.
    const happy = life.mood === 'happy' || life.mood === 'proud';
    if (happy && wick.state !== 'flight' && wick.state !== 'ride') target.open = -Math.min(0.22, target.open * 0.32);
  }

}

/** Eyes and catchlights share tags 5/6 and the same pivot; deform before the full instance transform. */
export function eyeOffset(shape: Node<'vec3'>, tag: Node<'float'>, face: Node<'vec4'>): Node<'vec3'> {
  const isEye = TSL.step(4.5, tag).mul(TSL.step(tag, 6.5)), side = TSL.float(1).sub(TSL.mod(tag, 2).mul(2));
  const cx = side.mul(EYE.x), x = shape.x.sub(cx), y = shape.y.sub(EYE.y);
  const opening = face.x.abs(), happy = TSL.step(face.x, -0.001);
  const width = opening.sub(1).max(0).mul(0.75).add(1), angle = face.y.mul(side);
  const c = TSL.cos(angle), s = TSL.sin(angle);
  // Shut, an eye is a soft sleeping arc (low in the middle, the ends lifted) a little wider than open, not a hairline.
  const shut = TSL.float(1).sub(TSL.smoothstep(0, 0.3, opening));
  const ex = x.mul(width).mul(shut.mul(0.35).add(1));
  // An angry inner lid slopes down over the eye; its catchlight follows the same deformation.
  const lid = TSL.smoothstep(0, 0.026, y).mul(x.mul(side).negate().max(0)).mul(face.y.max(0)).mul(1.4);
  const ey = y.mul(opening).sub(lid).add(x.mul(x).mul(16).sub(0.007).mul(shut).mul(TSL.float(1).sub(happy.mul(2))));
  const px = ex.mul(c).sub(ey.mul(s)).add(cx).add(face.z);
  // Moved across the face it slides round the column (the eyes lie flat in the wax: moved straight sideways, one edge
  // sank into the curve).
  const round = TSL.float(EYE_RADIUS * EYE_RADIUS);
  const pz = shape.z.add(round.sub(px.mul(px)).max(0).sqrt().sub(round.sub(shape.x.mul(shape.x)).max(0).sqrt()));
  const posed = TSL.vec3(px, ex.mul(s).add(ey.mul(c)).add(EYE.y).add(face.w), pz);
  return posed.sub(shape).mul(isEye);
}

/**
 * The mouth shows only in a gasp, a little round 'O' (the icon's face is two eyes and nothing else: Oct 11 2026); the
 * rest of the time it is shrunk to a point and sunk into the wax. A small sideways bias toward whatever the eyes watch.
 */
export function mouthOffset(shape: Node<'vec3'>, tag: Node<'float'>, face: Node<'vec4'>): Node<'vec3'> {
  const mouth = TSL.step(6.5, tag), shown = TSL.smoothstep(1.08, 1.45, face.x);
  const x = shape.x.mul(shown).add(face.z.mul(0.35).mul(shown));
  const y = shape.y.sub(MOUTH_Y).mul(shown.mul(1.15)).add(MOUTH_Y);
  return TSL.vec3(x, y, shape.z.sub(TSL.float(1).sub(shown).mul(0.01))).sub(shape).mul(mouth);
}
