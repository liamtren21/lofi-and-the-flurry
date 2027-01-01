import { villageWick } from './wick-scenery.js';
import type { Crew } from './crew.js';
import type { Wick, WickState } from './wick.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Threat } from '../gloam/gloam.js';
import type { Rhythm } from '../audio/music-box.js';
import { heave, PUSH_POSE, type Pumpkins } from '../items/pumpkin.js';
import { reducedMotion } from '../util/motion.js';
import { angleDelta, clamp } from '../util/math.js';
import { ARM_REST } from './wick-geometry.js';
import { GLOAM } from '../config.js';
import { free, LENGTH, MOMENTS, type Target, type WickMood, type WickMoment } from './wick-moments.js';

/** Performances a Wick can give (`./wick-moments.ts`): idle bits of personality, reactions, moments with a friend. */
export type { WickMoment, WickMood };

/** What the rest of the night is doing, for the crew to react to. */
export interface WickScene {
  /** Old Jack, for quiet moments warming their hands in his garden. */
  home?: { x: number; z: number };
  /** The tune's beat while the music box plays (null when silent or before audio runs). */
  rhythm: Rhythm | null;
  /** The Keeper is playing the box loud: Wicks close by dance. */
  calling: boolean;
  /** 0..1: how hard the wind blows; and whether it is howling up to a gust. */
  wind: number;
  howling: boolean;
  /** The Gloam rearing to strike or lunging (Wicks near it cower). */
  striking: boolean;
  /** The night's pumpkins: a Wick pushing one leans into it by its size. */
  pumpkins: Pumpkins | null;
  /** 0..1 the Gloam shaking its legs: the Wicks on it hang on tight. */
  shake?: number;
}

/** Presentation only: never writes a Wick's position, task, flame strength or navigation state. */
export interface WickLifePose {
  moment: WickMoment;
  mood: WickMood;
  /** Body: hop height, squash (1 = rest, below squashed), lean forward, lean sideways, turn (radians). */
  lift: number;
  squash: number;
  pitch: number;
  roll: number;
  yaw: number;
  /** Arms (left, right): raised forward/up from hanging (0) to straight up (~2.8), and out to the side (negative: inward). */
  armL: number;
  armR: number;
  spreadL: number;
  spreadR: number;
  /** Eyes: how open (1 rest), the brows' tilt, where they look; `eyeWeight` how much this overrides the default face. */
  eyeOpen: number;
  eyeTilt: number;
  eyeX: number;
  eyeY: number;
  eyeWeight: number;
  /** Flame size: excited flames flare, scared ones shrink. */
  flare: number;
  /** How far the flame leans out ahead of the Wick (as the wind leans it): toward a lantern it kindles, into thorns. */
  lean: number;
  /** How much longer its stubby wax arms stretch (metres): mittens that would fall short of a pumpkin it pushes. */
  reach: number;
  peer: Wick | null;
}

export interface Life extends WickLifePose {
  previous: WickState;
  /** Metres per second it is moving this frame. */
  speed: number;
  elapsed: number;
  next: number;
  cycle: number;
  called: boolean;
  alarm: boolean;
  /** Which hand leads in waves, points and scratches. */
  hand: number;
  /** Moments cued for later (cutscenes), soonest first: the current one plays on until each is due. */
  cues: { moment: WickMoment; at: number }[];
}

/**
 * Everything the view keeps for one Wick between frames, on the Wick itself (`Wick.view`, null until the crew's view has
 * seen it): one lookup instead of one table per system. Presentation only, never read by the simulation.
 */
export interface WickViewState {
  life: Life;
  /** The eyes' eased expression (`WickExpressions`). */
  face: { open: number; tilt: number; x: number; y: number };
  /** The flame's lean and where it burns as drawn (`WickFlames`); null until drawn once. */
  flame: { bendX: number; bendZ: number; x: number; y: number; z: number } | null;
  /** The soft shadow's eased pose and the light direction it eases toward (`ActorShadows`); null until cast once. */
  shadow: { x: number; z: number; dx: number; dz: number; length: number; opacity: number; aimX: number; aimZ: number; aimLength: number; aimOpacity: number } | null;
  /** Metres per second this frame, and whether it is on the move on its own legs (`wickWalking`): worked out once for everyone. */
  speed: number;
  walking: boolean;
  /** Nobody can see it this frame (see `CrewView`): no instance is written, and its life ticks slowly. */
  hidden: boolean;
  /** Seconds since its life was last ticked, while it stays hidden. */
  lag: number;
  /** The ground's height under it as drawn this frame (the view's, worked out once). */
  ground: number;
  /** The last whole hop the footsteps heard (null before the first). */
  lastHop: number | null;
  /** In the Snuffer's cone as it rears back to draw (0..1, `DrawView`): its flame starts leaning toward the thief's maw. */
  pulled: number;
}

/** The ease-toward-target fractions `1 - exp(-rate * dt)` for the rates `animate` uses, worked out once per step length. */
interface Ease { f30: number; f24: number; f10: number; fArm: number; f14: number; f12: number; f8: number }
const ease = (dt: number, out: Ease): Ease => {
  out.f30 = 1 - Math.exp(-30 * dt); out.f24 = 1 - Math.exp(-24 * dt); out.f10 = 1 - Math.exp(-10 * dt);
  out.fArm = 1 - Math.exp(-(reducedMotion ? 6 : 20) * dt);
  out.f14 = 1 - Math.exp(-14 * dt); out.f12 = 1 - Math.exp(-12 * dt); out.f8 = 1 - Math.exp(-8 * dt);
  return out;
};
/** A hidden Wick's life is ticked every this many frames (staggered by id), with the time it missed. */
const HIDDEN_EVERY = 6;

const random = (seed: number, cycle: number): number => {
  const n = Math.sin(seed * 163.7 + cycle * 73.13) * 43758.5453;
  return n - Math.floor(n);
};
const airborne = (state: WickState): boolean => state === 'flight' || state === 'hatch';
/** Idle performances by temperament, past a friend's: [chance up to, moment for a lively Wick, for a calm one]. */
const SOLO: [number, WickMoment, WickMoment][] = [
  [0.44, 'hop', 'peek'], [0.54, 'stretch', 'stretch'], [0.62, 'scratch', 'scratch'], [0.69, 'giggle', 'yawn'],
  [0.76, 'huff', 'stumble'], [0.86, 'point', 'point'], [1, 'peek', 'peek'],
];
/** Moments a friend joins in on, and what the friend does (with a beat of delay). */
const DUETS: Partial<Record<WickMoment, [WickMoment, number]>> = { highfive: ['highfive', 0], chat: ['chat', 0.4], giggle: ['giggle', 0.15], wave: ['peek', 0] };

/**
 * Where a kindling Wick is in its turn, 0..1: at 0 it bounces and throws a spark up into the lantern. Each slot round
 * the ring has its own place in the beat, so the throws go round one after another.
 */
export const kindleBeat = (wick: Wick, time: number): number => {
  const beat = time * 0.9 + wick.slot * 0.37 + wick.lantern * 0.11;
  return beat - Math.floor(beat);
};

/** A climbing Wick's reach-and-pull cycle (radians), from how far up the Gloam it has got: it stops when it does. */
export const climbPhase = (wick: Wick): number => wick.climb * 46 + wick.seed * 6;

/** A Wick on the Gloam's back pummelling it (radians): a mitten comes down twice a cycle (`clinging`, `WorldFx`'s sparks). */
export const pummelBeat = (wick: Wick, time: number): number => time * 7.5 + wick.seed * 20;

/** Moments that are reactions: they play out even when the Wick is busy. */
const REACTIONS = new Set<WickMoment>(['land', 'tada', 'dizzy', 'shake', 'cheer', 'dim', 'relief']);

/**
 * The Wicks as characters. Each one layers three things every frame:
 *  - what it is doing (its state): a hurried run leaning in, a strain under a pumpkin that has not lifted yet, a proud
 *    march once it has, "wheee" with arms up in flight, hands warming at a lantern, a hug round a Gloam leg;
 *  - a moment it is performing: idle bits chosen by its temperament (yawns, stretches, head scratches, giggles,
 *    peeks, chats and high fives with a neighbour), reactions (a squash on landing, sometimes dizzy; a ta-da out of
 *    the Hearth; a wet-dog shake after being relit; a cheer when a job is done; a startle), or a cutscene's cue;
 *  - the night around it: dancing on the beat while the music box plays close by, shielding its flame from a gust,
 *    cowering with its mittens up by its face when the Gloam strikes nearby, and following a Wick flying overhead.
 * Everything is eased, so moments blend in and out; nothing here touches the simulation.
 */
export class WickLife {
  onMoment: (wick: Wick, moment: WickMoment) => void = () => undefined;
  private tick = 0;
  private readonly shared: Ease = { f30: 0, f24: 0, f10: 0, fArm: 0, f14: 0, f12: 0, f8: 0 };
  private readonly own: Ease = { f30: 0, f24: 0, f10: 0, fArm: 0, f14: 0, f12: 0, f8: 0 };
  private nextPerformance = 0;
  private time = 0;
  /** The story's clock (the crew's simulation time), which stands still while the game is paused: cues are due on it. */
  private story = 0;
  private readonly target: Target = { lift: 0, squash: 1, pitch: 0, roll: 0, yaw: 0, armL: 0, armR: 0, spreadL: ARM_REST, spreadR: ARM_REST,
    eyeOpen: 1, eyeTilt: 0, eyeX: 0, eyeY: 0, eyeWeight: 0, flare: 1, lean: 0, reach: 0 };
  private readonly flying: Wick[] = [];

  /** The view's state for this Wick, made on first sight. */
  state(wick: Wick, time: number): WickViewState { return wick.view ?? this.born(wick, time); }

  /** Perform now, on cue (cutscenes): a hop of joy, a startle, a wave or a cheer, `delay` seconds from now. */
  perform(wick: Wick, moment: WickMoment, delay = 0): void {
    if (!wick.lit) return;
    // A puppet spawned this frame has no life yet: give it one so the cue is not lost.
    const life = (wick.view ?? this.born(wick, this.time)).life;
    if (delay <= 0) { this.start(life, moment, -delay); return; }
    // Later: whatever it is doing (a doze, say) carries on until then. A pause holds the cue back with the cutscene.
    life.cues.push({ moment, at: this.story + delay });
    life.cues.sort((a, b) => a.at - b.at);
  }

  update(crew: Crew, keeper: Keeper, threat: Threat, dt: number, time: number, scene: WickScene | null = null): void {
    this.time = time; this.story = crew.time;
    this.flying.length = 0;
    for (const wick of crew.wicks) if (wick.state === 'flight' && wick.stateTime > 0) this.flying.push(wick);
    this.tick++;
    ease(dt, this.shared);
    for (const wick of crew.wicks) {
      const view = wick.view ?? this.born(wick, time), life = view.life;
      // Out of sight, a Wick's life ticks slowly with the time it missed, so its damps catch up.
      view.lag += dt;
      const hidden = view.hidden;
      if (hidden && (this.tick + wick.id) % HIDDEN_EVERY !== 0) continue;
      const step = view.lag, easing = step === dt ? this.shared : ease(step, this.own);
      view.lag = 0;
      const previousMoment = life.moment;
      life.speed = view.speed;
      while (life.cues.length && life.cues[0].at <= this.story) { const cue = life.cues.shift(); if (cue && wick.lit) this.start(life, cue.moment, this.story - cue.at); }
      this.react(life, wick, keeper, threat, scene);
      // (Nobody starts a performance out of sight: they would use up the crew's turns.)
      if (!hidden || life.moment !== 'quiet' || !free(wick)) this.choose(life, wick, crew, keeper, threat, time);
      if (life.moment !== previousMoment && life.moment !== 'quiet' && !life.called) this.onMoment(wick, life.moment);
      life.elapsed += Math.min(step, 0.1);
      this.animate(life, wick, keeper, threat, scene, easing);
      life.previous = wick.state;
    }
  }

  private born(wick: Wick, time: number): WickViewState {
    const life: Life = { moment: 'quiet', mood: 'neutral', lift: 0, squash: 1, pitch: 0, roll: 0, yaw: 0, armL: 0, armR: 0, spreadL: ARM_REST, spreadR: ARM_REST,
      eyeOpen: 1, eyeTilt: 0, eyeX: 0, eyeY: 0, eyeWeight: 0, flare: 1, lean: 0, reach: 0, peer: null,
      previous: wick.state, speed: 0, elapsed: 0, next: time + 1.2 + wick.seed * 7, cycle: 0, called: false, alarm: false, hand: wick.seed < 0.5 ? -1 : 1, cues: [] };
    const view: WickViewState = { life, face: { open: 1, tilt: 0, x: 0, y: 0 }, flame: null, shadow: null, speed: 0, walking: false, hidden: false, ground: 0, lag: 0, lastHop: null, pulled: 0 };
    wick.view = view;
    return view;
  }

  // ---- Choosing what to do ----

  /** Reactions to what just happened: landing, hatching, relighting, a job done, the Gloam, the music box. */
  private react(life: Life, wick: Wick, keeper: Keeper, threat: Threat, scene: WickScene | null): void {
    const kx = wick.x - keeper.x, kz = wick.z - keeper.z, tx = wick.x - threat.x, tz = wick.z - threat.z;
    const nearCall = keeper.ringing && kx * kx + kz * kz < 7 * 7;
    const alarm = threat.present && tx * tx + tz * tz < 7 * 7;
    // Put out (even asleep): it opens its eyes on the dark and sags.
    if (wick.state === 'snuffed' && life.previous !== 'snuffed') { life.cues.length = 0; this.start(life, 'dim'); }
    const reaction = wick.lit ? this.reaction(life, wick) : null;
    // A candle asleep (by day, on a sill) sleeps through the tune and the Gloam alike: only a cue wakes it.
    if (life.moment === 'doze') { life.called = nearCall; life.alarm = alarm; return; }
    if (reaction) this.start(life, reaction);
    else if (free(wick) && alarm && !life.alarm) this.start(life, 'startle', -wick.seed * 0.16);
    else if (free(wick) && nearCall && !life.called && !alarm && !scene?.rhythm) this.start(life, 'hop', -wick.seed * 0.25);
    life.called = nearCall; life.alarm = alarm;
  }

  /** A change of state worth a reaction: out of the Hearth, back on the ground, relit, or a job done. */
  private reaction(life: Life, wick: Wick): WickMoment | null {
    const was = life.previous, now = wick.state;
    if (was === now) return null;
    if (was === 'taken' && now === 'hatch') return 'relief';
    if (was === 'hatch') return wick.dizzy > 0 ? 'dizzy' : 'tada';
    if (was === 'flight' && !airborne(now)) return random(wick.seed, life.cycle + 3) < 0.22 ? 'dizzy' : 'land';
    if (was === 'snuffed') return 'shake';
    const done = (was === 'carry' || was === 'kindle' || was === 'clear') && now === 'idle';
    return done && random(wick.seed, life.cycle + 5) < 0.7 ? 'cheer' : null;
  }

  /** Now and then a free Wick does something of its own, by temperament; some moments need a friend close by. */
  private choose(life: Life, wick: Wick, crew: Crew, keeper: Keeper, threat: Threat, time: number): void {
    if (!free(wick)) {
      if (!REACTIONS.has(life.moment)) { life.moment = 'quiet'; life.peer = null; }
      return;
    }
    if (life.moment !== 'quiet' || time < life.next || time < this.nextPerformance || life.alarm || life.called) return;
    // Not while hurrying along, with the Keeper on the move, or with the Gloam about.
    const tx = wick.x - threat.x, tz = wick.z - threat.z;
    const busy = life.speed > 0.65 || keeper.speed > 0.8 || (threat.present && tx * tx + tz * tz < 14 * 14);
    if (busy) { life.next = time + 1 + wick.seed; return; }
    life.cycle++;
    const pick = random(wick.seed, life.cycle), peer = this.neighbour(wick, crew);
    life.peer = peer;
    const moment = peer && pick < 0.34 ? this.duet(pick, wick.seed) : this.solo(pick, wick.seed);
    this.start(life, moment);
    life.next = time + 6 + random(wick.seed, life.cycle + 9) * 9;
    if (peer) this.invite(wick, peer, moment, time);
    // A big crew should have a few performances at once, not a hundred at the same time.
    this.nextPerformance = time + 0.45;
  }

  private duet(pick: number, energy: number): WickMoment {
    return pick < 0.1 + energy * 0.08 ? 'highfive' : pick < 0.22 ? 'chat' : pick < 0.28 ? 'giggle' : 'wave';
  }

  private solo(pick: number, energy: number): WickMoment {
    for (const [chance, lively, calm] of SOLO) if (pick < chance) return energy > 0.6 ? lively : calm;
    return 'peek';
  }

  /** A friend joins in: the other half of a chat, a high five, a giggle, or a peek back at a wave. */
  private invite(wick: Wick, peer: Wick, moment: WickMoment, time: number): void {
    const duet = DUETS[moment], partner = peer.view?.life;
    if (!duet || partner?.moment !== 'quiet' || peer.vx * peer.vx + peer.vz * peer.vz > 0.65 * 0.65) return;
    partner.peer = wick; partner.next = time + 7 + peer.seed * 7;
    this.start(partner, duet[0], -duet[1]);
  }

  private neighbour(wick: Wick, crew: Crew): Wick | null {
    let peer: Wick | null = null, best = 1.8 * 1.8;
    for (const other of crew.wicks) {
      if (other === wick || !free(other)) continue;
      const dx = other.x - wick.x, dz = other.z - wick.z, distance = dx * dx + dz * dz;
      if (distance > 0.04 && distance < best) { peer = other; best = distance; }
    }
    return peer;
  }

  private start(life: Life, moment: WickMoment, elapsed = 0): void {
    life.moment = moment; life.elapsed = elapsed;
    if (moment === 'startle' || moment === 'hop' || REACTIONS.has(moment)) life.peer = null;
  }

  // ---- Posing ----

  private animate(life: Life, wick: Wick, keeper: Keeper, threat: Threat, scene: WickScene | null, f: Ease): void {
    const target = this.target, t = Math.max(0, life.elapsed);
    life.mood = 'neutral';
    this.base(life, wick, target, scene);
    villageWick(life, wick, scene, this.time, target);
    MOMENTS[life.moment](life, wick, t, target);
    this.night(life, wick, keeper, threat, scene, target);
    this.gaze(wick, threat, target);
    if (life.moment !== 'quiet' && t > LENGTH[life.moment]) { life.moment = 'quiet'; life.peer = null; }
    // Ease every channel toward its target: body fast, arms quick, eyes and flame a touch softer.
    const amount = reducedMotion ? 0.35 : 1;
    life.lift += (target.lift * amount - life.lift) * f.f30;
    life.squash += (1 + (target.squash - 1) * amount - life.squash) * f.f30;
    life.pitch += (target.pitch * amount - life.pitch) * f.f24; life.roll += (target.roll * amount - life.roll) * f.f24;
    life.yaw += (target.yaw * amount - life.yaw) * f.f10;
    // Arms follow more slowly when motion is reduced, which also takes the edge off their quick waves and flails.
    life.armL += (target.armL - life.armL) * f.fArm; life.armR += (target.armR - life.armR) * f.fArm;
    life.spreadL += (target.spreadL - life.spreadL) * f.fArm; life.spreadR += (target.spreadR - life.spreadR) * f.fArm;
    life.eyeOpen += (target.eyeOpen - life.eyeOpen) * f.f14; life.eyeTilt += (target.eyeTilt - life.eyeTilt) * f.f14;
    life.eyeX += (target.eyeX - life.eyeX) * f.f12; life.eyeY += (target.eyeY - life.eyeY) * f.f12;
    life.eyeWeight += (target.eyeWeight - life.eyeWeight) * f.f10;
    life.flare += (target.flare - life.flare) * f.f8; life.lean += (target.lean - life.lean) * f.f8;
    life.reach += (target.reach - life.reach) * f.fArm;
  }

  /**
   * In the Snuffer's draw (`Wick.gripped`): digging in against it, leaning hard away (it runs from it, so it faces away),
   * mittens flailing, eyes squeezed shut, its feet slipping out from under it.
   */
  private gripped(life: Life, wick: Wick, out: Target): void {
    const time = this.time, hold = Math.min(1, wick.gripped / 0.6), flail = Math.sin(time * 19 + wick.seed * 20);
    out.armL = 2.2 + flail * 0.5 * hold; out.armR = 2.2 - flail * 0.5 * hold; out.spreadL = out.spreadR = 1.1;
    out.pitch = 0.3 * hold; out.roll = Math.sin(time * 13 + wick.seed * 7) * 0.08 * hold; out.squash = 0.96 + Math.abs(flail) * 0.04;
    out.eyeOpen = 0.4; out.eyeTilt = 0.3; out.eyeWeight = 1; out.flare = 0.85;
    life.mood = 'worried';
  }

  /** The pose of what the Wick is doing: standing, running, carrying, kindling, flying, clinging, hatching, out. */
  private base(life: Life, wick: Wick, out: Target, scene: WickScene | null): void {
    const time = this.time, seed = wick.seed, speed = life.speed;
    out.lift = 0; out.squash = 1; out.pitch = 0; out.roll = 0; out.yaw = 0;
    out.armL = 0; out.armR = 0; out.spreadL = ARM_REST; out.spreadR = ARM_REST;
    out.eyeOpen = 1; out.eyeTilt = 0; out.eyeX = 0; out.eyeY = 0; out.eyeWeight = 0; out.flare = 1; out.lean = 0; out.reach = 0;
    // On its way to a job: the same busy run as anywhere else.
    if (!wick.attached && (wick.state === 'carry' || wick.state === 'kindle' || wick.state === 'clear')) { if (speed > 0.18) this.running(speed, out); return; }
    switch (wick.state) {
      case 'idle': case 'follow': {
        if (wick.gripped > 0.12) this.gripped(life, wick, out);
        else if (speed > 0.18) this.running(speed, out);
        else {
          // Breathing, and a slow shift of weight from foot to foot.
          out.squash = 1 + Math.sin(time * 2.1 + seed * 30) * 0.012;
          out.roll = Math.sin(time * 0.7 + seed * 11) * 0.025;
          out.spreadL = ARM_REST - 0.06 + Math.sin(time * 1.3 + seed * 5) * 0.04; out.spreadR = ARM_REST - 0.06 + Math.sin(time * 1.3 + seed * 5 + 1.2) * 0.04;
        }
        break;
      }
      case 'carry': if (wick.pumpkin < 0) this.holding(life, wick, out); else this.pushing(life, wick, out, scene); break;
      case 'kindle': {
        // Kindling a lantern: arms up to the cage overhead, flame reaching for it, and in turn round the ring each one
        // bounces and throws a spark up into the glass (`kindleBeat`: the spark itself is the Trails' to throw).
        const pump = Math.max(0, 1 - kindleBeat(wick, time) * 4.5) ** 2;
        // Reaching up and forward to the cage in a V (straight up, the stubby arms would hide behind the head; spread
        // wide, this rig's raised arms point out to the sides instead).
        out.armL = out.armR = 2.5 + pump * 0.25; out.spreadL = out.spreadR = 0.7 + pump * 0.1;
        out.pitch = -0.1 - pump * 0.05; out.lift = pump * 0.045; out.squash = 1 + pump * 0.06;
        out.eyeOpen = 0.95; out.eyeY = 0.016; out.eyeWeight = 0.85; out.flare = 1.14 + pump * 0.3; out.lean = 0.07 + pump * 0.08;
        life.mood = 'happy';
        break;
      }
      case 'clear': {
        // Burning back the thorns: leaning in with both mittens out, its flame pressed into the brambles, flaring as it works.
        const work = Math.max(0, Math.sin(time * 9 + seed * 20));
        out.armL = out.armR = 1.55 + work * 0.08; out.spreadL = out.spreadR = 0.46 + work * 0.05;
        out.pitch = 0.24 + work * 0.03; out.flare = 1.18 + work * 0.12; out.lean = 0.12 + work * 0.05;
        out.eyeOpen = 0.55; out.eyeTilt = 0.25; out.eyeWeight = 0.8;
        break;
      }
      case 'flight': {
        if (wick.stateTime < 0) { out.armL = out.armR = 1.2; out.spreadL = out.spreadR = 1.2; out.eyeOpen = 1.3; out.eyeWeight = 0.8; break; }
        // Wheee: arms up and out, eyes wide, flame streaming.
        out.armL = out.armR = 2.7; out.spreadL = out.spreadR = 1.05 + Math.sin(time * 14 + seed) * 0.12;
        out.eyeOpen = 1.4; out.eyeTilt = -0.12; out.eyeY = 0.012; out.eyeWeight = 1; out.flare = 1.3;
        life.mood = 'happy';
        break;
      }
      case 'cling': this.clinging(life, wick, out, scene?.shake ?? 0); break;
      case 'hatch': out.armL = out.armR = 0.6; out.spreadL = out.spreadR = 0.3; out.eyeOpen = 1.2; out.eyeWeight = 0.8; break;
      case 'ride': {
        // In the teacup as it spins: hopping in arms up, then holding on and swaying, now and then a "wheee" (a V of
        // arms up, eyes wide) as it comes round.
        if (wick.stateTime < 0.5) { out.armL = out.armR = 2.3; out.spreadL = out.spreadR = 0.95; out.eyeOpen = 1.3; out.eyeWeight = 0.8; break; }
        const whee = Math.max(0, Math.sin(time * 1.9 + seed * 9)) ** 3;
        out.armL = out.armR = 0.9 + whee * 1.7; out.spreadL = out.spreadR = 0.5 + whee * 0.55;
        out.roll = Math.sin(time * 2.4 + seed * 6) * 0.08; out.squash = 1 + Math.sin(time * 4.8 + seed * 13) * 0.02;
        out.eyeOpen = 1 + whee * 0.35; out.eyeWeight = 0.7; out.flare = 1.05 + whee * 0.2;
        life.mood = 'happy';
        break;
      }
      case 'taken': {
        // Flailing as it is lifted away.
        out.armL = 2.4 + Math.sin(time * 21) * 0.6; out.armR = 2.4 + Math.sin(time * 21 + 2) * 0.6; out.spreadL = out.spreadR = 1.25;
        out.eyeOpen = 1.5; out.eyeTilt = -0.2; out.eyeWeight = 1; out.flare = 0.7;
        break;
      }
      case 'snuffed': case 'lost': this.out(life, wick, out); break;
    }
  }

  /** Out: cold, slumped, arms hanging, eyes sad (a gust, a pond, the dark); or flailing on its way into the Snuffer's maw. */
  private out(life: Life, wick: Wick, out: Target): void {
    life.mood = 'worried';
    if (wick.swallowed) {
      const flail = this.time * 24 + wick.seed * 9;
      out.armL = 2.5 + Math.sin(flail) * 0.6; out.armR = 2.5 + Math.sin(flail + 2.2) * 0.6;
      out.spreadL = out.spreadR = 1.3; out.eyeOpen = 1.6; out.eyeTilt = -0.25; out.eyeWeight = 1; out.flare = 1.2;
      return;
    }
    out.spreadL = out.spreadR = 0.52; out.pitch = 0.16; out.squash = 0.96; out.flare = 0;
    out.eyeOpen = 0.95; out.eyeTilt = 0.3; out.eyeY = -0.012; out.eyeWeight = 0.7;
  }

  /**
   * On the Gloam (`Wick.climb`; its view seats it on the leg or the back). Climbing: hand over hand up the leg, each
   * mitten reaching up in turn as the feet scrabble, hugged in to it, eyes narrowed. Up on its back: fighting it,
   * pummelling the hide with both mittens in turn, its flame thrust down into it and flaring on each blow, stamping,
   * furious. As it shakes, every Wick on it clings tight with its eyes squeezed shut.
   */
  private clinging(life: Life, wick: Wick, out: Target, shake: number): void {
    const time = this.time, seed = wick.seed;
    if (shake > 0.3) {
      const tremble = Math.sin(time * 53 + seed * 30);
      out.armL = out.armR = 1.7; out.spreadL = out.spreadR = 0.22; out.squash = 0.88 + tremble * 0.02; out.roll = tremble * 0.08;
      out.eyeOpen = 0.12; out.eyeTilt = 0.3; out.eyeWeight = 1; out.flare = 0.9;
      life.mood = 'worried';
      return;
    }
    if (wick.climb < GLOAM.climb.back) {
      const reach = Math.sin(climbPhase(wick));
      out.armL = 2.35 + reach * 0.5; out.armR = 2.35 - reach * 0.5; out.spreadL = out.spreadR = 0.4;
      out.pitch = 0.2; out.roll = reach * 0.07; out.squash = 0.95 + Math.abs(reach) * 0.05;
      out.eyeOpen = 0.65; out.eyeTilt = 0.4; out.eyeY = 0.01; out.eyeWeight = 1; out.flare = 1.2 + Math.abs(reach) * 0.12;
      life.mood = 'angry';
      return;
    }
    const beat = pummelBeat(wick, time), left = Math.max(0, Math.sin(beat)) ** 2, right = Math.max(0, -Math.sin(beat)) ** 2, blow = left + right;
    out.armL = 2.5 - left * 1.6; out.armR = 2.5 - right * 1.6; out.spreadL = 0.55 + left * 0.2; out.spreadR = 0.55 + right * 0.2;
    out.pitch = 0.18 + blow * 0.2; out.lift = (1 - blow) * 0.04; out.squash = 1.03 - blow * 0.09; out.roll = (left - right) * 0.08;
    out.eyeOpen = 0.55; out.eyeTilt = 0.6; out.eyeWeight = 1; out.flare = 1.3 + blow * 0.45; out.lean = 0.1 + blow * 0.12;
    life.mood = 'angry';
  }

  /**
   * Pushing a pumpkin home with the others (`Pumpkin.slotPosition`): leaning into it with its mittens on the skin
   * (`PUSH_POSE`, by its size: all its weight on a small one, nearly upright under a big one's bulge), shoving on the
   * crew's beat (`heave`, which rocks the pumpkin too). Until it budges: gritting its teeth (its eyes, anyway),
   * trembling, straining harder; once it rolls along, a steadier, determined push.
   */
  private pushing(life: Life, wick: Wick, out: Target, scene: WickScene | null): void {
    const time = this.time, size = scene?.pumpkins?.byId(wick.pumpkin)?.size ?? 0, push = Math.max(0, heave(wick.pumpkin, time)), budging = life.speed < 0.2;
    out.armL = out.armR = PUSH_POSE.raise[size] + push * 0.06; out.spreadL = out.spreadR = PUSH_POSE.spread[size];
    out.pitch = PUSH_POSE.lean[size] + (budging ? 0.05 : 0) + push * 0.03; out.reach = PUSH_POSE.reach[size];
    out.squash = 0.95 - push * 0.035; out.flare = 1.05 + push * 0.08;
    if (budging) {
      const effort = Math.sin(time * 19 + wick.seed * 40);
      out.roll = effort * 0.03; out.squash -= 0.015 + effort * 0.012;
      out.eyeOpen = 0.42; out.eyeTilt = 0.42; out.eyeY = 0.004; out.eyeWeight = 1;
    } else { out.eyeOpen = 0.6; out.eyeTilt = 0.3; out.eyeWeight = 0.8; }
    life.mood = 'angry';
  }

  /**
   * Holding a load up together (the Heart Lantern, in a cutscene): arms up under it, straining and wobbling until it
   * lifts, a proud march once it does.
   */
  private holding(life: Life, wick: Wick, out: Target): void {
    const straining = life.speed < 0.2;
    out.armL = out.armR = straining ? 2.55 : 2.75; out.spreadL = out.spreadR = straining ? 1.05 : 0.95;
    if (straining) {
      const effort = Math.sin(this.time * 19 + wick.seed * 40);
      out.squash = 0.9 + effort * 0.025; out.roll = effort * 0.035; out.pitch = -0.04;
      out.eyeOpen = 0.45; out.eyeTilt = 0.38; out.eyeY = 0.01; out.eyeWeight = 1; out.flare = 1.08 + effort * 0.05;
      life.mood = 'angry';
    } else { out.eyeOpen = 0.8; out.eyeTilt = -0.06; out.eyeY = 0.012; out.eyeWeight = 0.7; life.mood = 'proud'; }
  }

  /** A busy little run: leaning in, arms out a bit for balance, the faster the more. */
  private running(speed: number, out: Target): void {
    const run = clamp(speed / 4.5, 0, 1);
    out.pitch = 0.05 + run * 0.12; out.spreadL = out.spreadR = ARM_REST + 0.06 + run * 0.22; out.flare = 1 + run * 0.08;
  }

  /** The night's pull: the Gloam, the wind and the music box override what a Wick was doing. */
  private night(life: Life, wick: Wick, keeper: Keeper, threat: Threat, scene: WickScene | null, out: Target): void {
    if (!scene || !wick.lit || life.moment === 'doze') return;
    const standing = free(wick) && life.speed < 0.9;
    const tx = wick.x - threat.x, tz = wick.z - threat.z;
    if (scene.striking && threat.present && tx * tx + tz * tz < 6 * 6 && free(wick)) {
      // Cowering: squashed low, mittens up by its face, trembling, flame shrunk.
      const tremble = Math.sin(this.time * 47 + wick.seed * 30);
      out.squash = 0.8 + tremble * 0.015; out.pitch = -0.08; out.roll = tremble * 0.035; out.lift = 0;
      out.armL = out.armR = 1.85; out.spreadL = out.spreadR = 0.42;
      out.eyeOpen = 0.18; out.eyeTilt = -0.25; out.eyeWeight = 1; out.flare = 0.62;
      life.mood = 'worried';
      return;
    }
    if ((scene.howling || scene.wind > 0.35) && standing) {
      // A gust coming: crouch, both arms up round the flame to shield it, squinting into the wind.
      const hold = Math.max(scene.howling ? 1 : 0, scene.wind);
      out.squash = Math.min(out.squash, 1 - 0.1 * hold); out.pitch += 0.12 * hold;
      out.armL = out.armR = 2.6 * hold; out.spreadL = out.spreadR = ARM_REST + (0.9 - ARM_REST) * hold;
      out.eyeOpen = 0.4; out.eyeTilt = 0.2; out.eyeWeight = hold; out.flare = 1 - 0.2 * hold;
      return;
    }
    const rhythm = scene.rhythm;
    const kx = wick.x - keeper.x, kz = wick.z - keeper.z;
    if (scene.calling && rhythm && standing && kx * kx + kz * kz < 9 * 9) {
      // Dancing to the music box: a bob on every beat (bigger on the bar's first), a sway across each bar, arms up
      // in turn (both, left, right), a little twist, eyes happy, flame pulsing with the tune.
      const inBar = ((rhythm.beat % 3) + 3) % 3, kick = (1 - rhythm.phase) ** 2, bar = (inBar + rhythm.phase) / 3;
      const swing = Math.floor(rhythm.beat / 3) % 2 ? 1 : -1, style = wick.seed;
      out.lift = kick * (inBar === 0 ? 0.07 : 0.035) * (0.8 + style * 0.4);
      out.squash = 1 - kick * 0.08 + Math.sin(rhythm.phase * Math.PI) * 0.04;
      out.roll = Math.sin(bar * Math.PI) * swing * 0.14;
      out.yaw = Math.sin(bar * Math.PI) * swing * 0.3 * (style > 0.5 ? 1 : -1);
      const left = inBar === 1 ? 1 : inBar === 0 ? 0.85 : 0.15, right = inBar === 2 ? 1 : inBar === 0 ? 0.85 : 0.15;
      out.armL = 2.75 * left; out.armR = 2.75 * right; out.spreadL = ARM_REST + left * 0.3; out.spreadR = ARM_REST + right * 0.3;
      out.eyeOpen = 0.5; out.eyeTilt = -0.1; out.eyeY = 0.012; out.eyeWeight = 1; out.flare = 1.08 + kick * 0.18;
      life.mood = 'happy';
    }
  }

  /** Eyes go where the action is: the Gloam close by, or a Wick flying overhead. */
  private gaze(wick: Wick, threat: Threat, out: Target): void {
    if (!free(wick) || out.eyeWeight > 0.95) return;
    let tx = 0, tz = 0, up = 0, found = false;
    const gx = wick.x - threat.x, gz = wick.z - threat.z;
    if (threat.present && gx * gx + gz * gz < 9 * 9) { tx = threat.x; tz = threat.z; up = 0.012; found = true; }
    else {
      let best = 6 * 6;
      for (const other of this.flying) {
        const dx = other.x - wick.x, dz = other.z - wick.z, d = dx * dx + dz * dz;
        if (other !== wick && d < best) { best = d; tx = other.x; tz = other.z; up = Math.min(0.02, other.lift * 0.012); found = true; }
      }
    }
    if (!found) return;
    const turn = angleDelta(wick.heading + out.yaw, Math.atan2(tx - wick.x, tz - wick.z));
    out.yaw += clamp(turn, -0.9, 0.9) * 0.45;
    out.eyeX = Math.sin(clamp(turn, -1.4, 1.4)) * 0.014; out.eyeY = up;
    out.eyeWeight = Math.max(out.eyeWeight, 0.85);
  }
}
