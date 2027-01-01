import { reducedMotion } from '../util/motion.js';
import { angleDelta, clamp, damp, hypot2, smoothstep } from '../util/math.js';
import { Kick } from './keeper-motion.js';
import type { Threat } from '../gloam/gloam.js';

/** Idle bits the Keeper does on their own, and reactions to the night. */
type KeeperAct = 'none' | 'look' | 'listen' | 'peek' | 'shift' | 'rock' | 'stretch' | 'shiver' | 'startle' | 'cheer' | 'gasp' | 'receive' | 'worry' | 'jolt' | 'resolve'
  | 'hood' | 'wonder';
/** What the night (or a cutscene) gives the Keeper to react to. */
export type KeeperReaction = 'cheer' | 'gasp' | 'receive' | 'worry' | 'jolt' | 'resolve' | 'present' | 'hood' | 'wonder';
const CUED = new Set<KeeperAct>(['startle', 'cheer', 'gasp', 'receive', 'worry', 'jolt', 'resolve', 'hood', 'wonder']);

/** The Keeper's situation this frame, all in presentation terms. */
export interface KeeperSituation {
  speed: number;
  /** Change of speed per second, measured over the simulation's fixed step so the lean is the same at every frame rate. */
  accel: number;
  /** Heading change per second (positive turning right) and the Keeper's heading. */
  turn: number;
  heading: number;
  x: number;
  z: number;
  calling: boolean;
  throwing: boolean;
  /** A cutscene is directing the Keeper: no fidgets of their own. */
  directed: boolean;
  /** The Gloam, when it is out. */
  threat: Threat | null;
  wind: number;
  /** The height of the Keeper's eyes in the world (for a focus with a height to look up or down to). */
  eyes: number;
}

/** Offsets laid over the walk, the throw and the waltz. Lengths in metres, angles in radians. */
export interface KeeperActPose {
  /** Body: down, squash (1 rest, above taller), lean forward, bank (positive leans left), turn. */
  dip: number;
  squash: number;
  lean: number;
  bank: number;
  twist: number;
  /** Head: turn (positive to the right), nod (positive down), tilt (positive to the left). */
  headYaw: number;
  headPitch: number;
  headRoll: number;
  /** Eyes: how open (1 rest), where they look (x right, y up), how happily narrowed. */
  eyeOpen: number;
  eyeX: number;
  eyeY: number;
  happy: number;
  /** The box: lifted on the arms, drawn to one side (positive right), its lid opened a little more. */
  boxRaise: number;
  boxSide: number;
  lid: number;
  /** Feet: tapping (left, right) and up on the toes. */
  tapL: number;
  tapR: number;
  toes: number;
}

const LENGTH: Record<KeeperAct, number> = {
  none: 0, look: 2.8, listen: 3.2, peek: 2.4, shift: 1.8, rock: 2.4, stretch: 2.4, shiver: 0.9, startle: 0.9, cheer: 1.2, gasp: 1.1,
  receive: 2.0, worry: 2.4, jolt: 1.6, resolve: 2.2, hood: 2.0, wonder: 2.2,
};
const bump = (t: number, a: number, b: number): number => Math.sin(clamp((t - a) / (b - a), 0, 1) * Math.PI);
/** In by `a` seconds, out over the last `b` seconds of `length`. */
const envelope = (t: number, length: number, a: number, b: number): number => smoothstep(0, a, t) * (1 - smoothstep(length - b, length, t));

/**
 * The Keeper as a character, in three layers (presentation only):
 *  - how they move: an anticipating dip before stepping off, a lean that follows the pace and overshoots when they
 *    stop short, a bank into turns with the head leading round, and a settle after landing a stop;
 *  - what they do when left alone: look round the woods, hold the box to their hood and listen, peek under its lid,
 *    shift their weight and tap a foot, rock heel to toe, stretch with the box held high, shiver in the wind;
 *  - how they react: a startled hop back when the Gloam comes close (then a wary crouch, eyes on it), a little cheer
 *    when a pumpkin comes home, a gasp when a Wick is taken; and, for the cartoon opening, a leap out of their boots
 *    and a firm nod as they make up their mind.
 */
export class KeeperLife {
  readonly pose: KeeperActPose = {
    dip: 0, squash: 1, lean: 0, bank: 0, twist: 0, headYaw: 0, headPitch: 0, headRoll: 0,
    eyeOpen: 1, eyeX: 0, eyeY: 0, happy: 0, boxRaise: 0, boxSide: 0, lid: 0, tapL: 0, tapR: 0, toes: 0,
  };
  private readonly target: KeeperActPose = { ...this.pose };
  private act: KeeperAct = 'none';
  private elapsed = 0;
  private side = 1;
  private idle = 0;
  private still = 0;
  private next = 3;
  private count = 0;
  private wary = false;
  private lastSpeed = 0;
  private readonly lean = new Kick(120, 8);
  private readonly bob = new Kick(260, 11);

  /**
   * A point in the world the Keeper watches (a cutscene: Granny going up the lane), or null. With a height `y` the
   * head tips to it too: up at Granny's face as she hands over the box (Oct 10 2026, Ricardo: "I don't properly look up").
   */
  focus: { x: number; z: number; y?: number } | null = null;

  /** Something happened worth a reaction (the director's events). */
  react(reaction: KeeperReaction): void {
    // (Holding a keepsake up is the view's own pose: `KeeperView.present`.)
    if (this.act === 'startle' || reaction === 'present') return;
    this.begin(reaction);
  }

  update(dt: number, time: number, at: KeeperSituation): KeeperActPose {
    const t = this.target, moving = at.speed > 0.25;
    this.reset(t);
    this.locomotion(dt, at, t);
    this.watch(at, t);
    this.follow(at, t);
    this.choose(dt, time, at, moving);
    if (this.act !== 'none') {
      this.elapsed += dt;
      if (this.elapsed >= LENGTH[this.act]) this.act = 'none';
      else this.perform(this.act, Math.max(0, this.elapsed), t);
    }
    this.ease(dt);
    return this.pose;
  }

  private reset(t: KeeperActPose): void {
    t.dip = 0; t.squash = 1; t.lean = 0; t.bank = 0; t.twist = 0; t.headYaw = 0; t.headPitch = 0; t.headRoll = 0;
    t.eyeOpen = 1; t.eyeX = 0; t.eyeY = 0; t.happy = 0; t.boxRaise = 0; t.boxSide = 0; t.lid = 0; t.tapL = 0; t.tapR = 0; t.toes = 0;
  }

  /** Stepping off, stopping, turning: anticipation, follow-through and banking. */
  private locomotion(dt: number, at: KeeperSituation, t: KeeperActPose): void {
    const speed = at.speed, drop = (speed - this.lastSpeed) / Math.max(dt, 1e-3);
    // From standing still, a little dip and a lean back before the first step, as if pushing off.
    if (this.lastSpeed < 0.2 && speed >= 0.2 && this.still > 0.35) { this.bob.kick(-0.55); this.lean.kick(-0.9); }
    // Stopping short from a run: the body carries on forward, then settles back with a small bob.
    if (this.lastSpeed > 2.2 && speed < 0.6 && drop < -6) { this.lean.kick(1.6); this.bob.kick(-0.4); }
    this.lastSpeed = speed;
    this.still = speed < 0.2 ? this.still + dt : 0;
    t.lean += this.lean.step(dt, clamp(at.accel * 0.006, -0.06, 0.08));
    t.dip -= this.bob.step(dt, 0);
    // Bank into a turn and look round it first.
    const turn = clamp(at.turn, -6, 6), pace = Math.min(1, speed / 3);
    t.bank += -turn * pace * 0.022;
    t.headYaw += clamp(turn * 0.08, -0.3, 0.3);
  }

  /** The Gloam close by: a startled hop the first time, then a wary crouch with the eyes on it. */
  private watch(at: KeeperSituation, t: KeeperActPose): void {
    const threat = at.threat;
    const near = !!threat?.present && hypot2(threat.x - at.x, threat.z - at.z) < 9;
    if (near && !this.wary && this.act !== 'startle') this.begin('startle');
    this.wary = near;
    if (!near || !threat) return;
    const turn = angleDelta(at.heading, Math.atan2(threat.x - at.x, threat.z - at.z));
    t.headYaw += clamp(turn, -1.1, 1.1) * 0.7; t.eyeX += clamp(Math.sin(turn), -1, 1) * 0.7;
    t.dip += 0.025; t.squash *= 0.97; t.lean -= 0.04; t.eyeOpen = Math.max(t.eyeOpen, 1.25);
  }

  /** Watching a cue's focus: the head turns to it (the eyes lead), the shoulders a little after. */
  private follow(at: KeeperSituation, t: KeeperActPose): void {
    const focus = this.focus;
    if (!focus) return;
    const turn = angleDelta(at.heading, Math.atan2(focus.x - at.x, focus.z - at.z));
    t.headYaw += clamp(turn, -1.25, 1.25) * 0.85; t.eyeX += clamp(Math.sin(turn), -1, 1) * 0.8; t.twist += clamp(turn, -1, 1) * 0.18;
    if (focus.y === undefined) return;
    // Up (or down) to it: the head tips back, the eyes lead, and the body leans back a little to look up.
    const up = clamp(Math.atan2(focus.y - at.eyes, Math.max(0.2, hypot2(focus.x - at.x, focus.z - at.z))), -0.5, 1.1);
    t.headPitch -= up * 0.72; t.eyeY += clamp(up * 1.4, -0.6, 1); t.lean -= Math.max(0, up) * 0.07;
  }

  /** Left alone a moment, the Keeper finds something to do, more restless the longer they wait. */
  private choose(dt: number, time: number, at: KeeperSituation, moving: boolean): void {
    const free = !moving && !at.calling && !at.throwing && !this.wary && !at.directed;
    this.idle = free ? this.idle + dt : 0;
    if (!free) {
      if (this.act !== 'none' && !CUED.has(this.act)) this.act = 'none';
      if (this.next < time + 2.2) this.next = time + 2.2;
      return;
    }
    if (this.act !== 'none' || time < this.next || this.idle < 2) return;
    this.count++;
    const pick = (Math.sin(this.count * 91.7 + 13.1) * 43758.5453) % 1, roll = Math.abs(pick);
    let act: KeeperAct;
    if (at.wind > 0.3 && roll < 0.4) act = 'shiver';
    else if (this.idle > 12 && roll < 0.45) act = roll < 0.22 ? 'rock' : 'stretch';
    else act = (['look', 'listen', 'peek', 'shift', 'look', 'rock', 'shift', 'stretch'] as const)[Math.floor(roll * 8)];
    this.begin(act);
    this.next = time + LENGTH[act] + 2.5 + roll * 3.5;
  }

  private begin(act: KeeperAct): void {
    this.act = act; this.elapsed = 0; this.side = -this.side;
  }

  /** The act in progress, `t` seconds in, onto the target pose. */
  private perform(act: KeeperAct, t: number, out: KeeperActPose): void {
    const side = this.side, length = LENGTH[act];
    switch (act) {
      case 'look': {
        // The eyes go first, the head follows, the body turns a touch; a glance the other way before coming back.
        const eyes = envelope(t, length, 0.18, 0.4), head = envelope(t, length, 0.55, 0.6), back = bump(t, 1.6, 2.2);
        out.eyeX += side * (eyes - back * 1.6);
        out.headYaw += side * 0.7 * head - side * back * 0.45; out.twist += side * 0.12 * head;
        out.headPitch -= 0.06 * head;
        break;
      }
      case 'listen': {
        // The box held up beside the hood, head tilted to it, eyes closed happily, swaying a little to the tune.
        const w = envelope(t, length, 0.5, 0.6), sway = Math.sin(t * 4.2) * w;
        out.boxRaise += 0.95 * w; out.boxSide += side * 0.11 * w; out.headRoll -= side * 0.22 * w; out.headYaw += side * 0.18 * w;
        out.happy = Math.max(out.happy, w); out.bank -= side * 0.03 * w + sway * 0.02; out.dip -= Math.abs(sway) * 0.006;
        break;
      }
      case 'peek': {
        // The lid eased open, a lean in and a long look inside; a little lift of surprise at what glows there.
        const w = envelope(t, length, 0.45, 0.5), wonder = bump(t, 0.8, 1.7);
        out.lid += 0.75 * w; out.boxRaise += 0.3 * w; out.headPitch += 0.3 * w; out.lean += 0.07 * w;
        out.eyeY -= 0.9 * w; out.eyeOpen = 1 + wonder * 0.35; out.toes += wonder * 0.5;
        break;
      }
      case 'shift': {
        // Weight over to one foot; the other taps twice.
        const w = envelope(t, length, 0.3, 0.4);
        out.bank -= side * 0.06 * w; out.dip += 0.008 * w; out.headRoll += side * 0.06 * w;
        const tap = bump(t, 0.5, 0.75) + bump(t, 0.95, 1.2);
        if (side > 0) out.tapL += tap; else out.tapR += tap;
        break;
      }
      case 'rock': {
        // Bored: heel to toe, up and back, twice, gazing up at the sky.
        const w = envelope(t, length, 0.25, 0.35), rock = Math.sin(t * Math.PI * 2 / 1.1);
        out.lean += rock * 0.07 * w; out.toes += Math.max(0, rock) * w; out.eyeY += 0.8 * w; out.headPitch -= 0.12 * w;
        break;
      }
      case 'stretch': {
        // The box lifted high on both arms, a lean back and a long stretch tall, eyes shut, then a shake back down.
        const w = envelope(t, length, 0.5, 0.55), shake = bump(t, 1.8, 2.3) * Math.sin(t * 42);
        out.boxRaise += 1.7 * w; out.lean -= 0.14 * w; out.squash *= 1 + 0.05 * w; out.toes += 0.7 * w;
        out.happy = Math.max(out.happy, w * 0.9); out.headPitch -= 0.2 * w; out.twist += shake * 0.05;
        break;
      }
      case 'shiver': {
        const w = envelope(t, length, 0.08, 0.3), shake = Math.sin(t * 58) * w;
        out.twist += shake * 0.05; out.bank += shake * 0.02; out.squash *= 1 - 0.04 * w; out.dip += 0.015 * w;
        out.eyeOpen = Math.min(out.eyeOpen, 1 - 0.55 * w); out.boxSide -= 0.02 * w;
        break;
      }
      case 'startle': {
        // A hop back, eyes wide, the box clutched close.
        const hop = bump(t, 0.05, 0.35), w = envelope(t, length, 0.06, 0.4);
        out.dip -= hop * 0.07; out.lean -= 0.16 * w; out.eyeOpen = Math.max(out.eyeOpen, 1 + 0.6 * w); out.boxRaise -= 0.15 * w;
        out.squash *= 1 + hop * 0.06 - bump(t, 0.35, 0.5) * 0.06;
        break;
      }
      case 'cheer': {
        // A pumpkin home: a little hop with the box raised, eyes smiling.
        const hop = bump(t, 0.1, 0.45) + bump(t, 0.55, 0.85) * 0.6, w = envelope(t, length, 0.12, 0.35);
        out.dip -= hop * 0.06; out.boxRaise += 0.8 * w; out.happy = Math.max(out.happy, w); out.squash *= 1 + hop * 0.05;
        out.headPitch -= 0.15 * w;
        break;
      }
      case 'gasp': {
        // A Wick taken: a flinch back, eyes wide, the box pulled in.
        const w = envelope(t, length, 0.05, 0.6);
        out.lean -= 0.1 * w; out.eyeOpen = Math.max(out.eyeOpen, 1 + 0.5 * w); out.boxRaise -= 0.12 * w; out.dip += 0.02 * w;
        out.headPitch -= 0.08 * w;
        break;
      }
      case 'receive': {
        // Given the box: eyes go wide first, then a reach up to take it, and it is hugged close with a happy bounce.
        const reach = bump(t, 0.25, 1.1), hug = smoothstep(0.9, 1.3, t) * envelope(t, length, 0.1, 0.5), bounce = bump(t, 1.2, 1.55);
        out.eyeOpen = Math.max(out.eyeOpen, 1 + 0.35 * bump(t, 0, 0.9)); out.happy = Math.max(out.happy, 0.6 * reach + hug);
        out.lean += 0.08 * reach; out.boxRaise += 0.45 * reach + 0.1 * hug; out.toes += 0.6 * reach;
        out.dip -= bounce * 0.05; out.squash *= 1 + bounce * 0.05; out.headPitch -= 0.12 * reach;
        break;
      }
      case 'worry': {
        // Something terrible in the dark: wide eyes, then smaller; the box clutched in; a shiver.
        const w = envelope(t, length, 0.15, 0.6), shrink = smoothstep(0.6, 1.2, t);
        out.eyeOpen = Math.max(out.eyeOpen * 0.9, 1.3 - shrink * 0.45); out.headPitch += 0.12 * w * shrink; out.boxRaise -= 0.15 * w;
        out.dip += 0.018 * w; out.squash *= 1 - 0.03 * w; out.bank += Math.sin(t * 38) * 0.012 * w * shrink;
        break;
      }
      case 'jolt': {
        // A cartoon fright: a leap straight up out of their boots, eyes popping, the box flung up and caught, a squash
        // on landing and a tremble after.
        const up = bump(t, 0.05, 0.55), land = bump(t, 0.55, 0.75), w = envelope(t, length, 0.05, 0.5), tremble = smoothstep(0.7, 0.9, t) * w;
        out.dip -= up * 0.32; out.squash *= 1 + up * 0.12 - land * 0.16; out.toes += up;
        out.eyeOpen = Math.max(out.eyeOpen, 1 + 0.9 * w); out.boxRaise += 1.1 * up - 0.12 * tremble; out.lean -= 0.12 * w;
        out.twist += Math.sin(t * 61) * 0.03 * tremble; out.bank += Math.sin(t * 47) * 0.015 * tremble; out.headPitch -= 0.1 * up;
        break;
      }
      case 'resolve': {
        // Making up their mind: a deep breath in (standing taller), one firm nod, the box held out ahead, eyes set.
        const breath = bump(t, 0.1, 0.9), nod = bump(t, 0.9, 1.3), w = envelope(t, length, 0.3, 0.6);
        out.squash *= 1 + breath * 0.05; out.headPitch += nod * 0.3 - breath * 0.08; out.boxRaise += 0.35 * w; out.lean += 0.06 * w;
        out.eyeOpen = Math.min(out.eyeOpen, 1 - 0.3 * smoothstep(0.9, 1.2, t) * w);
        break;
      }
      case 'hood': {
        // Granny's hood is a bit wide (the opening, Oct 12 2026): stopping short, it slumps down over their eyes (head
        // bowed, the eyes hidden in it, a little wobble) until she tugs it back: up it pops and the eyes blink open, happy.
        const slump = smoothstep(0.02, 0.22, t) * (1 - smoothstep(1.05, 1.25, t)), pop = bump(t, 1.1, 1.5), w = envelope(t, length, 0.05, 0.45);
        out.headPitch += 0.62 * slump - 0.14 * pop; out.headRoll += Math.sin(t * 8.5) * 0.07 * slump;
        out.eyeOpen = Math.min(out.eyeOpen, 1 - slump) + 0.25 * pop; out.dip += 0.02 * slump - 0.05 * pop;
        out.squash *= 1 - 0.04 * slump + 0.05 * pop; out.happy = Math.max(out.happy, pop + smoothstep(1.3, 1.6, t) * w * 0.7);
        out.twist += Math.sin(t * 6) * 0.05 * slump;
        break;
      }
      case 'wonder': {
        // "Tonight YOU will lead all the Wicks": the eyes go wide and the head comes up, a breath held, then a small,
        // proud bounce and the eyes smiling.
        const wide = bump(t, 0.05, 1.2), proud = smoothstep(1.0, 1.5, t) * envelope(t, length, 0.1, 0.5), bounce = bump(t, 1.15, 1.5);
        out.eyeOpen = Math.max(out.eyeOpen, 1 + 0.55 * wide); out.headPitch -= 0.16 * wide + 0.06 * proud; out.lean -= 0.05 * wide;
        out.squash *= 1 + 0.04 * wide + bounce * 0.05; out.dip -= bounce * 0.05; out.toes += bounce * 0.8;
        out.happy = Math.max(out.happy, proud * 0.9);
        break;
      }
      case 'none': break;
    }
  }

  /** Ease toward the target: body quick, head and eyes a little softer. */
  private ease(dt: number): void {
    const p = this.pose, t = this.target, amount = reducedMotion ? 0.4 : 1;
    p.dip = damp(p.dip, t.dip * amount, 22, dt); p.squash = damp(p.squash, 1 + (t.squash - 1) * amount, 22, dt);
    p.lean = damp(p.lean, t.lean * amount, 16, dt); p.bank = damp(p.bank, t.bank * amount, 12, dt); p.twist = damp(p.twist, t.twist * amount, 14, dt);
    p.headYaw = damp(p.headYaw, t.headYaw, 9, dt); p.headPitch = damp(p.headPitch, t.headPitch, 10, dt); p.headRoll = damp(p.headRoll, t.headRoll, 10, dt);
    p.eyeOpen = damp(p.eyeOpen, t.eyeOpen, 16, dt); p.eyeX = damp(p.eyeX, t.eyeX, 18, dt); p.eyeY = damp(p.eyeY, t.eyeY, 18, dt);
    p.happy = damp(p.happy, t.happy, 12, dt);
    p.boxRaise = damp(p.boxRaise, t.boxRaise, 9, dt); p.boxSide = damp(p.boxSide, t.boxSide, 9, dt); p.lid = damp(p.lid, t.lid, 8, dt);
    p.tapL = damp(p.tapL, t.tapL, 30, dt); p.tapR = damp(p.tapR, t.tapR, 30, dt); p.toes = damp(p.toes, t.toes, 14, dt);
  }
}
