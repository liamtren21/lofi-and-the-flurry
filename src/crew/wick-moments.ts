import type { Wick } from './wick.js';
import { angleDelta, clamp, lerp, smoothstep } from '../util/math.js';

export type WickMoment = 'quiet' | 'peek' | 'wave' | 'hop' | 'stumble' | 'huff' | 'startle' | 'land' | 'tada' | 'cheer' | 'dizzy' | 'shake'
  | 'yawn' | 'stretch' | 'scratch' | 'giggle' | 'chat' | 'highfive' | 'point' | 'doze' | 'wake' | 'wince' | 'relief' | 'dim' | 'hide';
export type WickMood = 'neutral' | 'happy' | 'shocked' | 'angry' | 'worried' | 'sleepy' | 'proud';

/** A pose being built for one frame, before it is eased into the Wick's live pose (see `WickLifePose`). */
export interface Target {
  lift: number; squash: number; pitch: number; roll: number; yaw: number;
  armL: number; armR: number; spreadL: number; spreadR: number;
  eyeOpen: number; eyeTilt: number; eyeX: number; eyeY: number; eyeWeight: number; flare: number;
  /** How far the flame leans out ahead of the Wick (as the wind leans it): toward a lantern, into thorns. */
  lean: number;
  /** How much longer its stubby wax arms stretch (metres): mittens that would fall short of a pumpkin it pushes. */
  reach: number;
}

/** The performer's side of a moment: the friend it plays to, the mood it shows, the hand it leads with (-1 left). */
interface Actor { peer: Wick | null; mood: WickMood; hand: number }

type Perform = (actor: Actor, wick: Wick, t: number, out: Target) => void;

export const free = (wick: Wick): boolean => wick.state === 'idle' || wick.state === 'follow';
/** A bump that rises and falls inside [a, b] of t. */
export const bump = (t: number, a: number, b: number): number => Math.sin(clamp((t - a) / (b - a), 0, 1) * Math.PI);

/** How long each moment plays (a doze lasts until a cue wakes it). */
export const LENGTH: Record<WickMoment, number> = {
  quiet: 0, peek: 2.1, wave: 2.1, hop: 0.8, stumble: 1.35, huff: 1.15, startle: 0.8, land: 0.5, tada: 1.1, cheer: 1.5, dizzy: 1.5,
  shake: 0.95, yawn: 2.3, stretch: 1.7, scratch: 1.9, giggle: 1.5, chat: 3.2, highfive: 1.25, point: 1.5, doze: Infinity,
  wake: 1.7, wince: 1.1, relief: 1.4, dim: 2.6, hide: Infinity,
};


/**
 * Both arms toward a pose by `weight` (blending from the base pose, so gestures never snap). Raise: 0 hanging, π/2
 * straight ahead, π straight up. Spread: out to the side from hanging straight down; 0.78 is how the arms rest, below
 * it they come in front of the body (negative crosses toward the middle), above it they open wide.
 */
function arms(out: Target, raise: number, spread: number, weight: number): void {
  out.armL = lerp(out.armL, raise, weight); out.armR = lerp(out.armR, raise, weight);
  out.spreadL = lerp(out.spreadL, spread, weight); out.spreadR = lerp(out.spreadR, spread, weight);
}

/** One hand for single-handed moments, by the actor's side (-1 left). */
function hand(side: number, out: Target, raise: number, spread: number, weight: number): void {
  if (side < 0) { out.armL = lerp(out.armL, raise, weight); out.spreadL = lerp(out.spreadL, spread, weight); }
  else { out.armR = lerp(out.armR, raise, weight); out.spreadR = lerp(out.spreadR, spread, weight); }
}

/** Turn toward the friend in a social moment (by `weight`), leading with the hand on its side; false once it has gone. */
function face(actor: Actor, wick: Wick, weight: number, out: Target, reach = 1.2): boolean {
  const peer = actor.peer;
  if (!peer || !free(peer)) return false;
  const dx = peer.x - wick.x, dz = peer.z - wick.z;
  if (dx * dx + dz * dz > 2.4 * 2.4) return false;
  const turn = angleDelta(wick.heading, Math.atan2(dx, dz));
  out.yaw = clamp(turn, -reach, reach) * weight;
  // Headings grow toward the model's +x side (its right hand, side +1).
  actor.hand = turn > 0 ? 1 : -1;
  return true;
}

/** Happy, closed-arc eyes looking up a little (`open` how far shut). */
function beam(out: Target, weight: number, open = 0.55): void {
  out.eyeOpen = open; out.eyeTilt = -0.1; out.eyeY = 0.012; out.eyeWeight = weight;
}

const peek: Perform = (actor, wick, t, out) => {
  const weight = smoothstep(0, 0.25, t) * (1 - smoothstep(1.55, 2.1, t));
  if (face(actor, wick, weight, out, 1.05)) out.roll = -Math.sign(out.yaw) * 0.07 * weight;
  else actor.peer = null;
};

const wave: Perform = (actor, wick, t, out) => {
  peek(actor, wick, t, out);
  const weight = smoothstep(0, 0.25, t) * (1 - smoothstep(1.55, 2.1, t));
  // Hand up beside the head, waving side to side from the elbow (well, the whole stub).
  hand(actor.hand, out, 2.6, 1.05 + Math.sin(t * 13) * 0.3, weight);
  actor.mood = 'happy';
};

/** A hop of joy, or a startled jump: crouch, spring with arms up, land with a squash. */
function jump(scared: boolean): Perform {
  return (actor, wick, t, out) => {
    const crouch = bump(t, 0, 0.13), up = bump(t, 0.13, 0.53), landing = bump(t, 0.53, 0.73);
    out.lift += up * (scared ? 0.19 : 0.13 + wick.seed * 0.055);
    out.squash *= 1 - crouch * 0.18 + up * 0.1 - landing * 0.2;
    out.roll += actor.hand * up * 0.13;
    arms(out, scared ? 2.4 : 2.7, scared ? 1.45 : 1.0, up);
    out.flare = scared ? 0.78 : 1 + up * 0.25;
    if (scared) { out.eyeOpen = 1.5; out.eyeTilt = -0.15; out.eyeWeight = 1; }
    actor.mood = scared ? 'shocked' : 'happy';
  };
}

/** Squash on impact, a little rebound, arms thrown out for balance. */
const land: Perform = (_actor, _wick, t, out) => {
  const impact = bump(t, 0, 0.16), rebound = bump(t, 0.16, 0.38);
  out.squash *= 1 - impact * 0.26 + rebound * 0.08;
  out.lift += rebound * 0.03;
  arms(out, 0.9, 1.45, impact);
  out.eyeOpen = 1 - impact * 0.6; out.eyeWeight = Math.max(out.eyeWeight, impact);
};

/** Landed hard: a woozy circle of the body and the eyes rolling round, then a shake to clear it. */
const dizzy: Perform = (_actor, _wick, t, out) => {
  const woozy = 1 - smoothstep(0.9, 1.4, t), wobble = t * 9;
  out.squash *= 1 - bump(t, 0, 0.16) * 0.24;
  out.roll += Math.sin(wobble) * 0.16 * woozy; out.pitch += Math.cos(wobble) * 0.1 * woozy;
  out.eyeX = Math.sin(wobble) * 0.012 * woozy; out.eyeY = Math.cos(wobble) * 0.008 * woozy; out.eyeOpen = 0.9;
  out.eyeWeight = Math.max(woozy, out.eyeWeight * (1 - woozy));
  out.yaw = Math.sin(clamp((t - 1.1) / 0.35, 0, 1) * Math.PI * 4) * 0.25 * (1 - woozy);
  arms(out, 0.5, 1.15, woozy);
};

/** Out of the Hearth: arms flung wide, a little hop, all flame. */
const tada: Perform = (actor, _wick, t, out) => {
  const pop = bump(t, 0, 0.5), hold = smoothstep(0, 0.2, t) * (1 - smoothstep(0.8, 1.1, t));
  out.lift += pop * 0.08; out.squash *= 1 + pop * 0.08;
  arms(out, 2.5, 1.35, hold);
  beam(out, hold, 0.6); out.flare = 1 + hold * 0.4;
  actor.mood = 'happy';
};

/** A job done: two hops, arms high. */
const cheer: Perform = (actor, _wick, t, out) => {
  const one = bump(t, 0.05, 0.5), two = bump(t, 0.6, 1.05), up = smoothstep(0, 0.12, t) * (1 - smoothstep(1.2, 1.5, t));
  out.lift += (one + two * 0.8) * 0.11; out.squash *= 1 - bump(t, 0.5, 0.6) * 0.15 + (one + two) * 0.06;
  arms(out, 2.8, 0.95 + Math.sin(t * 16) * 0.16, up);
  beam(out, up); out.flare = 1 + up * 0.3;
  actor.mood = 'happy';
};

/** Relit: a wet-dog shake all over, then a happy bounce. */
const shake: Perform = (_actor, _wick, t, out) => {
  const shaking = 1 - smoothstep(0.35, 0.6, t);
  out.yaw = Math.sin(t * 46) * 0.32 * shaking; out.roll += Math.sin(t * 46 + 1) * 0.06 * shaking;
  arms(out, 0.35, 1.3, shaking);
  out.lift += bump(t, 0.6, 0.9) * 0.07; out.eyeOpen = 0.3 + (1 - shaking) * 0.4; out.eyeWeight = 1 - smoothstep(0.7, 0.95, t);
  out.flare = 1.2;
};

/** Trips flat on its face, flails, and gets up cross. */
const stumble: Perform = (actor, _wick, t, out) => {
  const fall = smoothstep(0.05, 0.28, t) * (1 - smoothstep(0.53, 0.87, t)), recovery = bump(t, 0.77, 1.07);
  out.pitch += fall * 1.24; out.roll += actor.hand * fall * 0.14;
  // Lift the pivot by the wax radius as it tips, keeping the face above the ground.
  out.lift += Math.sin(fall * 1.24) * 0.14 + recovery * 0.07;
  out.squash *= 1 - fall * 0.06 + recovery * 0.05;
  arms(out, 1.7, 1.15 + Math.sin(t * 35) * 0.2, fall);
  actor.mood = t < 0.57 ? 'shocked' : 'angry';
};

/** Arms folded, a stamp, a toss of the head. */
const huff: Perform = (actor, _wick, t, out) => {
  const weight = bump(t, 0, 1.15);
  out.squash *= 1 + weight * 0.045; out.roll += Math.sin(t * 18) * 0.045 * weight; out.pitch -= weight * 0.07;
  // Fists on hips (near enough, without elbows): arms back and out.
  arms(out, -0.3, 1.2, weight);
  out.yaw = actor.hand * 0.35 * weight;
  actor.mood = 'angry';
};

/** A big stretch up, eyes shut, flame sagging, then a satisfied settle. */
const yawn: Perform = (actor, _wick, t, out) => {
  const up = bump(t, 0.1, 1.7), shut = smoothstep(0.2, 0.5, t) * (1 - smoothstep(1.5, 1.9, t));
  out.squash *= 1 + up * 0.12; out.lift += up * 0.015; out.pitch -= up * 0.14;
  arms(out, 2.75, 1.05, up);
  out.eyeOpen = 1 - shut * 0.92; out.eyeTilt = -0.2 * shut; out.eyeWeight = shut; out.flare = 1 - up * 0.25;
  actor.mood = 'sleepy';
};

/** Arms up, a lean one way and then the other. */
const stretch: Perform = (_actor, _wick, t, out) => {
  const up = bump(t, 0, 1.7), lean = Math.sin(clamp(t / 1.7, 0, 1) * Math.PI * 2);
  arms(out, 2.95, 0.85, up);
  out.roll += lean * 0.16 * up; out.squash *= 1 + up * 0.06;
};

/** A hand up to the top of the head, rubbing; a puzzled look up and to the side. */
const scratch: Perform = (actor, _wick, t, out) => {
  const weight = smoothstep(0, 0.25, t) * (1 - smoothstep(1.55, 1.9, t)), side = actor.hand;
  hand(side, out, 2.75, 0.72 + Math.sin(t * 15) * 0.12, weight);
  out.roll += -side * 0.09 * weight;
  out.eyeX = side * 0.01 * weight; out.eyeY = 0.014 * weight; out.eyeTilt = 0.2 * weight; out.eyeOpen = 0.9; out.eyeWeight = weight;
};

/** Hands to the face, shaking with giggles, eyes squeezed happy. */
const giggle: Perform = (actor, wick, t, out) => {
  const weight = smoothstep(0, 0.2, t) * (1 - smoothstep(1.2, 1.5, t)), shaking = Math.sin(t * 34) * weight;
  // Mittens up to the cheeks.
  arms(out, 1.8, 0.4, weight);
  out.lift += Math.abs(shaking) * 0.012; out.roll += shaking * 0.04; out.pitch += 0.06 * weight;
  out.eyeOpen = 0.35; out.eyeTilt = -0.12; out.eyeWeight = weight; out.flare = 1 + Math.abs(shaking) * 0.1;
  face(actor, wick, weight, out);
  actor.mood = 'happy';
};

/** Turned to a friend, taking turns: the talker bobs with each word and gestures; the listener nods. */
const chat: Perform = (actor, wick, t, out) => {
  const weight = smoothstep(0, 0.3, t) * (1 - smoothstep(2.8, 3.2, t));
  face(actor, wick, weight, out);
  if (Math.sin(t * 3.4 + wick.seed) > 0) {
    out.lift += Math.abs(Math.sin(t * 11)) * 0.018 * weight;
    const gesture = Math.max(0, Math.sin(t * 2.3 + wick.seed * 7)) * weight;
    hand(actor.hand, out, 1.35, 1.0, gesture);
    out.eyeOpen = 1.1; out.eyeWeight = weight * 0.6;
  } else {
    out.pitch += Math.max(0, Math.sin(t * 6)) * 0.08 * weight;
    out.eyeOpen = 0.8; out.eyeTilt = -0.06; out.eyeWeight = weight * 0.6;
  }
};

/** Face each other, hop, slap hands at the top, land grinning. */
const highfive: Perform = (actor, wick, t, out) => {
  const weight = smoothstep(0, 0.15, t) * (1 - smoothstep(1.0, 1.25, t)), up = bump(t, 0.3, 0.75);
  face(actor, wick, weight, out);
  out.lift += up * 0.12; out.squash *= 1 - bump(t, 0.15, 0.3) * 0.15 + up * 0.08 - bump(t, 0.75, 0.9) * 0.14;
  const reach = smoothstep(0.15, 0.45, t) * (1 - smoothstep(0.85, 1.1, t));
  hand(actor.hand, out, 2.75, 0.95, reach);
  out.eyeOpen = t > 0.55 ? 0.5 : 1.15; out.eyeTilt = -0.1; out.eyeWeight = weight; out.flare = 1 + up * 0.3;
  actor.mood = 'happy';
};

/** "Look, over there!": an arm out ahead, a glance back up at the Keeper. */
const point: Perform = (actor, _wick, t, out) => {
  const weight = smoothstep(0, 0.2, t) * (1 - smoothstep(1.2, 1.5, t));
  hand(actor.hand, out, 1.62, 0.2, weight);
  out.lift += bump(t, 0.05, 0.3) * 0.04; out.pitch += 0.06 * weight;
  out.eyeOpen = 1.2; out.eyeY = t > 0.7 ? 0.015 : 0; out.eyeWeight = weight * 0.8;
};

/** Asleep as an ordinary candle (by day, on a sill, at dawn): eyes shut, slumped, breathing slowly, flame low. */
const doze: Perform = (actor, wick, t, out) => {
  // Deep slow breaths the flame breathes with, a drowsy sway, and now and then a nod that jerks back up.
  const weight = smoothstep(0, 0.6, t), breath = Math.sin(t * 1.3 + wick.seed * 9), nod = bump((t + wick.seed * 11) % 9, 6.2, 7.4);
  out.squash *= 1 - weight * 0.05 + breath * 0.03 * weight; out.pitch += (0.12 + nod * 0.14) * weight;
  out.roll += (0.05 * (wick.seed - 0.5) + Math.sin(t * 0.42 + wick.seed * 5) * 0.035) * weight;
  out.armL = out.armR = 0; out.spreadL = out.spreadR = 0.62 + breath * 0.04;
  out.eyeOpen = 0.1; out.eyeTilt = -0.15; out.eyeY = -0.006; out.eyeWeight = weight; out.flare = 1 - weight * 0.45 + breath * 0.07 * weight;
  actor.mood = 'sleepy';
};

/** Waking from a doze: the flame swells, the eyes come open slowly, a big stretch-yawn up onto its toes. */
const wake: Perform = (actor, _wick, t, out) => {
  const open = smoothstep(0.25, 0.9, t), stretch = bump(t, 0.5, 1.5);
  out.eyeOpen = lerp(0.06, 1.15, open); out.eyeTilt = lerp(-0.15, -0.05, open); out.eyeY = lerp(-0.006, 0.004, open); out.eyeWeight = 1;
  out.flare = lerp(0.55, 1.08, smoothstep(0, 0.7, t)) + stretch * 0.12;
  out.pitch += lerp(0.12, -0.06, smoothstep(0.3, 1.0, t)); out.squash *= 1 + stretch * 0.09;
  arms(out, 2.75, 1.05, stretch);
  actor.mood = t < 0.6 ? 'sleepy' : 'happy';
};

/** Asleep, it winces at a threat (a hand reaching to pinch it out): eyes screwed shut, flame ducked, hands up. */
const wince: Perform = (actor, _wick, t, out) => {
  const weight = smoothstep(0, 0.15, t) * (1 - smoothstep(0.85, 1.1, t));
  out.flare = lerp(out.flare, 0.42, weight); out.squash *= 1 - weight * 0.07; out.pitch -= weight * 0.06;
  arms(out, 1.65, 0.42, weight);
  out.eyeOpen = 0.04; out.eyeTilt = lerp(-0.15, 0.5, weight); out.eyeWeight = 1;
  actor.mood = 'worried';
};

/** Spared: the flame puffs up with relief, a little bounce, a sleepy smile, hands clasped. */
const relief: Perform = (actor, _wick, t, out) => {
  const weight = smoothstep(0, 0.2, t) * (1 - smoothstep(1.1, 1.4, t));
  out.flare = 1 + bump(t, 0.05, 0.8) * 0.3; out.lift += bump(t, 0.1, 0.45) * 0.05; out.squash *= 1 + bump(t, 0.1, 0.45) * 0.06;
  arms(out, 1.25, 0.22, weight);
  out.eyeOpen = 0.08; out.eyeTilt = -0.28; out.eyeY = 0.004; out.eyeWeight = 1;
  actor.mood = 'happy';
};

/** Put out: its eyes come open slowly, it looks up at its own cold wick, then down, and sags. */
const dim: Perform = (actor, _wick, t, out) => {
  const blink = bump(t, 1.55, 1.8);
  out.eyeOpen = lerp(0.12, 1.05, smoothstep(0, 0.6, t)) * (1 - blink * 0.9);
  out.eyeY = 0.014 * bump(t, 0.5, 1.25) - 0.018 * smoothstep(1.2, 1.6, t); out.eyeTilt = 0.32 * smoothstep(0.9, 1.6, t); out.eyeWeight = 1;
  out.pitch += 0.22 * smoothstep(0.9, 1.5, t); out.squash *= 1 - 0.05 * smoothstep(1, 1.6, t);
  arms(out, 0, 0.5, smoothstep(0.8, 1.4, t));
  actor.mood = 'worried';
};

/**
 * Hiding from the thief (the opening: Pip, the one candle it never takes): crouched small, both mittens cupped round its
 * own flame, which shrinks to a bead, eyes wide and peeking, trembling. Held until a cue moves it on.
 */
const hide: Perform = (actor, _wick, t, out) => {
  const w = smoothstep(0, 0.3, t), tremble = Math.sin(t * 47) * w;
  out.squash *= 1 - 0.14 * w; out.pitch += 0.1 * w; out.roll += tremble * 0.025; out.lift = 0;
  arms(out, 2.6, 0.95, w);
  out.eyeOpen = lerp(out.eyeOpen, 1.25, w); out.eyeTilt = 0.18 * w; out.eyeY = -0.006 * w; out.eyeX = Math.sin(t * 0.9) * 0.01 * w; out.eyeWeight = w;
  out.flare = lerp(out.flare, 0.28, w);
  actor.mood = 'worried';
};

/** Every moment's performance, layered over the pose of what the Wick is doing. */
export const MOMENTS: Record<WickMoment, Perform> = {
  quiet: () => undefined, peek, wave, hop: jump(false), startle: jump(true), land, dizzy, tada, cheer, shake, stumble, huff,
  yawn, stretch, scratch, giggle, chat, highfive, point, doze, wake, wince, relief, dim, hide,
};
