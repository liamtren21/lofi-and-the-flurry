import * as THREE from 'three';
import { Sequence } from './sequence.js';
import { breathe, easeBack, easeInOut, easeOut, lens, steadied, track, type Pose, type Shot, type Vec } from './shot.js';
import { fader, graded, say, type SceneKit } from './cutscene.js';
import { LOOKS } from './grade.js';
import type { Wick } from '../crew/wick.js';
import { COTTAGES } from '../world/props.js';
import { DOOR, HEART_HANG, HOME, LURK, POST, SILL, STEP, WELL_HOUSE, levelled, lifted, local, sillLift } from './places.js';
import { CALL, flightPath } from './flight-path.js';
import { angleDelta, clamp, lerp, smoothstep } from '../util/math.js';
import { bump } from '../crew/wick-moments.js';
import { BURN_END, BURN_FLAME } from '../ui/logo-burn.js';

/** What the yard looks like once the opening is over: the prologue sets it and hands over Pip. */
export interface Tonight {
  /** Where the Keeper waits after the opening, and Pip beside them. */
  to: readonly [number, number];
  pip: Wick | null;
}

const HEARTH: Vec = [0, 0, 30];
/**
 * Where it stands to reach into Old Jack's grin (in front of his face, on the yard side, so the theft plays to the
 * camera), and how it faces (`THIEF_HEADING`), so its stretched fist closes exactly on the lantern's ring (found by
 * probe).
 */
const THIEF: readonly [number, number] = [-0.93, 33.64 + 1.3];
/**
 * The Heart Lantern hangs before Old Jack (`HEART_HANG`), 1.3 m further out and 0.13 m higher than it sat in his grin
 * when the thief's reach was measured: the thief stands that much further out, and floats that much higher, to close
 * its fist on the same ring.
 */
const THIEF_LIFT = 0.13;
const THIEF_HEADING = 2.25;
/** Where it carries the light off to after its goodbye: round Old Jack's west flank, toward the north lane. */
const LANE: readonly [number, number] = [-5.4, 28.6];
/** Where its first glide off the post toward Old Jack ends, floating low over the dark grass. */
const SNEAK: readonly [number, number] = [-13.4, 13.4];
/** The thief's size as it sweeps the village (its way through the woods is found for this size). */
const SWEEP_SCALE = 1;
/**
 * Pip's nook in Old Jack's roots, where the prologue puts it (`Prologue.stage`, the Hearth plus (2.25, 5.5)): the opening
 * plants it there (Oct 12 2026 review: Pip's flicker at the title had nothing behind it). The smallest candle dozes there
 * as Granny tells of the Wicks asleep in rows, wakes with the rest at the theft, and hides its flame in its mittens as
 * every other one is torn away; at the title it peeks out, the one light left.
 */
const PIP_NOOK: readonly [number, number] = [2.25, 35.5];
/** How long the thief basks in the Heart Lantern's warmth in its ribs (its want, so its redemption at dawn is earned). */
const BASK = 2.4;
/**
 * The title (`CinemaScreen.setLogoBurn`): how long the logo takes to burn in, how long it holds once its flame has
 * caught, and how long it takes to go out (`.cc-cinema-logo` in `cinema.css`) before the yard fades up.
 */
const TITLE = { burn: 3.1, hold: 1.7, out: 1.5 } as const;

/** Every line the opening speaks, to decode before it starts. */
export const INTRO_LINES = ['intro.once', 'intro.jack', 'intro.box', 'intro.legend', 'snuffer.name', 'snuffer.shush', 'snuffer.heart', 'snuffer.gloat', 'snuffer.bye', 'intro.stay'] as const;

/**
 * The opening, live on Halloween dusk. Granny almost pinches out the candle on her sill ("No, wait. Leave it burning."),
 * Old Jack blazes with every candle asleep at his roots, she gives the little Keeper her cloak and her music box (its
 * first song is saved for the player: `firstTuneScene`). Her old rhyme of the scarecrow that never had a light of its own breaks off on the rhyme word as
 * her candle dies, and the post in the field is empty: a straw arm reaches into Old Jack's grin and draws out the Heart
 * Lantern, every lantern dies along the path it takes, and Granny goes after the light ("I'll be back before—"). Her
 * lantern goes out far away. Then the title, and Pip's flicker in Old Jack's roots.
 */
export function introCinematic(kit: SceneKit, tonight: () => Tonight): Sequence {
  const o = opening(kit, tonight);
  dusk(o);
  leaveItBurning(o);
  oldJack(o);
  cloakAndBox(o);
  const { postY, keeperNow } = theLegend(o);
  const t = thiefKit(o);
  theTheft(o, t, postY);
  villageSweep(o, t);
  const stay = grannyGoes(o);
  keeperDecides(o, stay, keeperNow);
  titleBurns(o);
  return o.seq;
}

/**
 * What the opening's parts share: its sequence and kit, the places they shoot from, `verse` and the fade, the clock the
 * parts run on one after another (`at`), and the Wicks set out at dusk (some of them play again later).
 */
type Opening = ReturnType<typeof opening>;
function opening(kit: SceneKit, tonight: () => Tonight) {
  const { world, stage, narrator } = kit;
  const map = world.map, seq = Object.assign(new Sequence(), { name: 'opening' }), actors = stage.actors;
  const ground = (x: number, z: number): number => map.ground(x, z);
  const hearthY = ground(HEARTH[0], HEARTH[2]), homeY = ground(HOME.x, HOME.z) - 0.05;
  const mouth: Vec = [world.mouthX, ground(world.mouthX, world.mouthZ), world.mouthZ];
  const heartZ = HEARTH[2] + HEART_HANG.forward, heartAt: Vec = [HEARTH[0], ground(HEARTH[0], heartZ) + HEART_HANG.up, heartZ];
  const at3 = (lx: number, y: number, lz: number): Vec => levelled(HOME, homeY, lx, y, lz);
  // A point in her cottage's frame `up` over the ground there, and a world point `up` over the ground (as the shot lab
  // measures them).
  const atG = (lx: number, lz: number, up: number): Vec => lifted(HOME, ground, lx, lz, up);
  const atW = (x: number, z: number, up: number): Vec => [x, ground(x, z) + up, z];
  // The little Keeper waits a long step out from her (so each can be shot clean from beside the other) and comes up to
  // stand face to face below the step for the box, where their reaching hands meet the box she holds out (it is 0.42 m
  // ahead of her at full stretch, their hands 0.32 m ahead of them).
  const door = local(HOME, 0, DOOR), step = local(HOME, 0, STEP), keeperSpot = local(HOME, 0, STEP + 0.42 + 0.32), keeperStart = local(HOME, 0.15, STEP + 2.05);
  const sill = local(HOME, -SILL.x, SILL.z);
  // Granny's face and the little Keeper's eyes, where each looks to the other (refreshed while they move: she bends, they walk up).
  const grannyFace = { x: step[0], y: homeY + 1.35, z: step[1] }, keeperEyes = { x: keeperSpot[0], y: 0, z: keeperSpot[1] };
  /** The scarecrow hangs on its post in the field: the field's own pole and crossbar, which stay when it goes. */
  const scarecrow = { x: POST.x, z: POST.z };

  /** A verse from `at` (after `lead` seconds): when it starts, when its second couplet begins, when the shot may end. */
  const verse = (id: string, at: number, least: number, lead = 0.4, air = 1.6, tone: 'warm' | 'cold' = 'warm'): { start: number; turn: number; end: number } => {
    const start = at + lead;
    say(seq, kit, start, id, tone);
    const rows = narrator.rows(id), length = narrator.length(id);
    const turn = rows.length > 2 ? start + rows[2] - 0.3 : start + length * 0.5;
    return { start, turn, end: Math.max(at + least, start + length + air) };
  };

  // The fade and the grade ease on the scene's own clock.
  const fade = fader(seq, kit, 0, 1, 0.7);
  graded(seq, kit);
  return { kit, tonight, seq, actors, ground, hearthY, homeY, mouth, heartAt, at3, atG, atW, door, step, keeperSpot, keeperStart, sill, grannyFace,
    keeperEyes, scarecrow, verse, fade,
    /** Where the next part of the opening starts (seconds): each part moves it on. */
    at: 0,
    dancers: [] as Wick[], sillSleepers: [] as Wick[], window: null as Wick | null, pip: null as Wick | null,
    /** Pip in the opening (the prologue's Pip is another Wick, in the same nook, after the title). */
    littlest: null as Wick | null };
}

/** Halloween dusk, set up while the screen is black. */
function dusk(o: Opening): void {
  const { kit, seq, actors, ground, heartAt, door, step, keeperStart, sill, grannyFace, scarecrow } = o;
  const { world, stage, grade, bgm, ambience } = kit;
  seq.cue({ at: 0.75, start: () => {
    world.begin({ night: 1, crew: 0, lanterns: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], finale: false, won: false, title: true });
    world.clock.running = false; world.crew.recruiting = false;
    world.pumpkins.grow([
      { x: -5.6, z: 35.4, size: 1, patch: 'strays' }, { x: 6.3, z: 34.6, size: 0, patch: 'strays' }, { x: 5.4, z: 36.8, size: 0, patch: 'strays' },
      { x: -4.4, z: 37.6, size: 0, patch: 'strays' }, { x: -7.2, z: 27.4, size: 2, patch: 'strays' }, { x: 7.4, z: 26.6, size: 1, patch: 'strays' },
    ]);
    stage.reset(); world.crew.clear();
    // Before the theft there are no thorns: the thief's briars grow in behind Granny when she has gone up the lane.
    stage.thornwood(false, true);
    // Old Jack drowsy and content, the Heart Lantern hanging before him, its light streaming into his grin.
    stage.jack(0.88);
    Object.assign(actors.heart, { shown: true, x: heartAt[0], y: heartAt[1], z: heartAt[2], glow: 1, held: false, into: 0, tether: 1 });
    // Every candle asleep: round Old Jack's roots, and on the sills of the cottages behind him.
    o.dancers = stage.crowd(HEARTH[0], HEARTH[2], 22, 3.6, 4.8, 0.9);
    for (const wick of o.dancers) {
      // (None asleep right before his face: the thief floats there to reach into his grin.)
      const angle = Math.atan2(wick.x - HEARTH[0], wick.z - HEARTH[2]);
      if (Math.abs(angle) < 0.55) {
        const r = Math.hypot(wick.x - HEARTH[0], wick.z - HEARTH[2]), side = (angle < 0 ? -1 : 1) * (0.62 + Math.abs(angle) * 0.6 + wick.seed * 0.15);
        wick.x = wick.px = HEARTH[0] + Math.sin(side) * r; wick.z = wick.pz = HEARTH[2] + Math.cos(side) * r;
      }
      wick.heading = Math.atan2(wick.x - HEARTH[0], wick.z - HEARTH[2]) + (wick.seed - 0.5) * 0.8;
      stage.halt(wick); stage.perform(wick, 'doze', -wick.seed * 0.5);
    }
    o.window = stage.sleeper(sill[0], sill[1], sillLift(HOME, ground, -SILL.x), HOME.yaw);
    o.sillSleepers = [];
    for (const [spot, lx] of [[HOME, SILL.x], [COTTAGES[0], -SILL.x], [COTTAGES[0], SILL.x]] as const) {
      const [x, z] = local(spot, lx, SILL.z);
      o.sillSleepers.push(stage.sleeper(x, z, sillLift(spot, ground, lx), spot.yaw));
    }
    // Granny on her step with her hand lantern, the door open behind her; the little Keeper below the step.
    // Both hands rest on her cane until the brief music-box handover.
    Object.assign(actors.granny, { shown: true, x: step[0], z: step[1], heading: HOME.yaw, lantern: 1, stoop: 0, box: 0, offer: 0, stick: true });
    Object.assign(actors.granny.door, { shown: true, x: door[0], z: door[1], yaw: HOME.yaw, glow: 1 });
    stage.place(keeperStart[0], keeperStart[1], HOME.yaw + Math.PI);
    stage.keeperWatch(grannyFace);
    // Empty-handed: the music box is still Granny's.
    stage.keeperBox(false);
    // Pip, the smallest, asleep in its nook in Old Jack's roots.
    o.littlest = stage.spawn(PIP_NOOK[0], PIP_NOOK[1], Math.atan2(2.6, 2.2));
    stage.halt(o.littlest); stage.perform(o.littlest, 'doze', -0.3);
    // The scarecrow still on its post in the field.
    Object.assign(actors.snuffer, { shown: true, x: scarecrow.x, z: scarecrow.z, heading: POST.yaw,
      lift: 0, fly: 0, lean: 0, roll: 0.06, reach: 0, spread: 0, tilt: 0.1, eyes: 0, smoke: 0, burn: 0, heart: 0, scale: 1 });
    grade.cut(LOOKS.memory);
    bgm?.play('dusk');
    ambience?.setLevel(0.6); ambience?.setTension(0); ambience?.setWind(0);
  } });
}

/** 1. "Leave it burning": the candle on her sill, then Granny in her lit doorway. */
function leaveItBurning(o: Opening): void {
  const { kit, seq, actors, at3, atG, step, sill, verse, fade } = o;
  const { stage, narrator } = kit;

  // 1. "Leave it burning": close on the candle asleep on her sill; then past it to Granny in her lit doorway.
  o.at = 0.8;
  const once = verse('intro.once', o.at, 10, 0.4, 1.8);
  seq.cue({ at: o.at + 0.5, start: () => fade.to(0, 2.6) });
  // She turns to the candle on her sill and leans to pinch it out… and stops at 'No, wait'.
  const onceRows = narrator.rows('intro.once'), noWait = once.start + (onceRows[1] ?? 3.8);
  const sillward = Math.atan2(sill[0] - step[0], sill[1] - step[1]), atSill = lerp(HOME.yaw, sillward, 0.8);
  seq.cue({ at: once.start, length: noWait - once.start, tick: u => { const g = actors.granny, e = easeInOut(Math.min(1, u * 1.3)); g.heading = lerp(HOME.yaw, atSill, e); g.stoop = e * 0.85; } });
  // (All the way back to the little Keeper: left a fifth turned to her window, she handed the box over askew.)
  seq.cue({ at: noWait + 0.2, length: 1.4, tick: u => { const g = actors.granny, e = easeInOut(u); g.stoop = 0.85 * (1 - e); g.heading = lerp(atSill, HOME.yaw, e); } });
  // In its sleep the candle winces at 'blow out the light', puffs up with relief at 'No, wait', then dozes on.
  seq.cue({ at: noWait - 1.1, start: () => { if (o.window) { stage.perform(o.window, 'wince'); stage.perform(o.window, 'relief', 1.1); stage.perform(o.window, 'doze', 2.5); } } });
  // A wide from down her garden path as her door glows: her on her step, the little Keeper a long step below her, the
  // candle asleep on her sill (everyone in it at once, nobody's hood across the lens); then in close on the candle as
  // she spares it.
  seq.shot(o.at, noWait - 0.35 - o.at, breathe(track([atG(-2.0, 8.6, 1.6), atG(-1.8, 8.1, 1.62)], [atG(-0.55, 2.5, 1.0), atG(-0.6, 2.45, 1.02)],
    [0.7, 0.66], easeOut, { focus: [5.4, 5.0] }), 0.02));
  seq.shot(noWait - 0.35, once.turn - noWait + 0.35, breathe(track([at3(-0.4, 1.7, 4.4), at3(-0.6, 1.62, 3.9)], [at3(-1.3, 1.55, 1.95), at3(-1.3, 1.52, 1.95)],
    [0.74, 0.68], easeOut, { focus: [2.6, 2.1] }), 0.02));
  // "There's a light in each window…": her face from beside the little Keeper, a slow push in; on "and tonight you will
  // lead all the Wicks" their face as it lands on them (eyes wide, a breath held, a proud little bounce); back to her as
  // she smiles down at them. (Oct 12 2026 review: ten seconds on one still close-up, and the line is about them.)
  const tonightAt = once.start + 11.5, wakeAt = once.start + 14.3;
  seq.shot(once.turn, tonightAt - once.turn, breathe(track([atG(-0.9, 3.85, 1.05), atG(-0.8, 3.72, 1.07)], [atG(-0.02, 2.69, 1.27), atG(-0.02, 2.69, 1.28)],
    [0.56, 0.55], easeInOut), 0.012));
  seq.cue({ at: once.start + 12.3, start: () => stage.keeperAct('wonder') });
  // (Low between the two of them, before the little Keeper, her lit doorway behind the lens on their face.)
  seq.shot(tonightAt, wakeAt - tonightAt, breathe(track([atG(-0.5, 2.95, 0.98), atG(-0.45, 3.08, 0.98)], [atG(0.15, 4.4, 0.86), atG(0.15, 4.4, 0.87)],
    [0.62, 0.58], easeOut, { focus: [1.6, 1.45] }), 0.01));
  seq.shot(wakeAt, once.end - wakeAt, breathe(track([atG(-0.8, 3.72, 1.07), atG(-0.72, 3.6, 1.09)], [atG(-0.02, 2.69, 1.28), atG(-0.02, 2.69, 1.29)],
    [0.55, 0.53], easeInOut), 0.012));
  o.at = once.end;
}

/** 2. Old Jack blazing, and the candles asleep at his roots. */
function oldJack(o: Opening): void {
  const { kit, seq, ground, hearthY, mouth, verse } = o;
  const { world, stage, narrator } = kit;

  // 2. Old Jack: over the yard to him blazing, then down at Wick height among the candles asleep at his roots.
  const jack = verse('intro.jack', o.at, 13, 0.3);
  seq.shot(o.at, jack.turn - o.at, track([[6.4, hearthY + 2.6, 40.2], [4.6, hearthY + 3.4, 38.6], [2.6, hearthY + 3.9, 37.2]],
    [[0.6, hearthY + 1.9, 31.4], [0.2, hearthY + 1.7, 31.0], [0, hearthY + 1.6, 30.8]], [0.95, 0.9], easeInOut));
  // "…and his candles, the Wicks, sleep in rows down below": down off his grin to Wick height, onto the smallest of
  // them asleep in its nook in his roots (Pip), the rows of sleepers behind it; it yawns in its sleep.
  const rowsAt = jack.start + 12.3, pipY = ground(PIP_NOOK[0], PIP_NOOK[1]);
  seq.shot(jack.turn, rowsAt - jack.turn, breathe(track([[1.9, mouth[1] + 0.32, 37.6], [1.6, mouth[1] + 0.33, 37.3]],
    [[0, mouth[1] + 1.15, 32.5], [0, mouth[1] + 1.25, 32.45]], [0.84, 0.8], easeOut, { focus: [4.6, 4.4] }), 0.03));
  seq.shot(rowsAt, jack.end - rowsAt, breathe(track([[2.7, mouth[1] + 1.05, 38.4], [3.35, pipY + 0.42, 37.25], [3.3, pipY + 0.36, 36.95]],
    [[0.4, mouth[1] + 0.9, 33.0], [1.6, pipY + 0.45, 34.4], [PIP_NOOK[0], pipY + 0.3, PIP_NOOK[1]]], [0.7, 0.62], easeInOut, { focus: [5.0, 1.75] }), 0.012));
  seq.cue({ at: jack.start + 14.2, start: () => { if (o.littlest) { stage.perform(o.littlest, 'yawn'); stage.perform(o.littlest, 'doze', 2.3); } } });
  seq.cue({ at: o.at, length: jack.end - o.at, tick: u => { world.hearth.glow = Math.max(world.hearth.glow, 0.3 + 0.25 * Math.sin(u * 30)); } });
  // At 'a very large mouse' he gives one big, slow, contented blink.
  seq.cue({ at: jack.start + (narrator.rows('intro.jack')[1] ?? 3) + 1.4, length: 1.2, tick: u => stage.jack(0.88 - Math.sin(u * Math.PI) * 0.8), end: () => stage.jack(0.88) });
  o.at = jack.end;
}

/** 3. The cloak and the box. */
function cloakAndBox(o: Opening): void {
  const { kit, seq, actors, ground, hearthY, homeY, atG, keeperSpot, grannyFace, keeperEyes, verse } = o;
  const { stage, narrator } = kit;

  // 3. The cloak and the box (Oct 10 2026, Ricardo: she must hand it over turned to the little Keeper, looking down
  // into their eyes as they look up at her; and no tune yet: "we want to make that first play magical", so its first
  // song is the player's own, in the lesson: `firstTuneScene`). She calls the little Keeper up to her step; face to
  // face she bends and offers the box with her lower hand, her eyes on theirs, and it changes hands as the couplet turns;
  // they hug it close, looking up at her; both look over at the candles asleep round Old Jack ("they'll follow you,
  // every last one"); then she pats the hood. The candles sleep on.
  const box = verse('intro.box', o.at, 14, 0.4, 1.8), boxRows = narrator.rows('intro.box');
  const follow = box.start + (boxRows[2] ?? 6.5) - 0.2, homeLine = box.start + (boxRows[3] ?? 9.5) - 0.1;
  const roots = { x: HEARTH[0] - 1.2, y: hearthY + 0.35, z: HEARTH[2] + 4.2 };
  const drawnKeeper = { x: 0, z: 0 };
  seq.cue({ at: o.at, length: box.end - o.at, tick: () => {
    const g = actors.granny;
    grannyFace.x = g.x + Math.sin(g.heading) * 0.12; grannyFace.z = g.z + Math.cos(g.heading) * 0.12; grannyFace.y = homeY + 1.38 - g.stoop * 0.3;
    stage.keeperAt(drawnKeeper);
    keeperEyes.x = drawnKeeper.x; keeperEyes.z = drawnKeeper.z; keeperEyes.y = ground(drawnKeeper.x, drawnKeeper.z) + 0.72;
  } });
  seq.cue({ at: o.at + 0.5, start: () => { stage.walk([[keeperSpot[0], keeperSpot[1]]], 0.5); stage.keeperWatch(grannyFace); actors.granny.gaze = keeperEyes; } });
  // Her upper hand stays on the cane; the lower hand briefly brings out the box as the couplet turns.
  const handOver = box.turn - 0.2, offerAt = handOver - 2.2;
  // (Oct 11 2026: from low beside her hip, between her and the lens nothing but the box changing hands: the imported
  // Granny is broad, and the Keeper stands a hand's breadth from her robe, so the old side-on two-shot showed her in
  // profile with her head out of the frame. Framed in output/tools/shot-lab.py, granny-intro-moments.json.)
  // "The hood's a bit wide": stopping short below her, the hood slumps down over their eyes, and she tugs it back up
  // (Oct 12 2026 review: they wear the cloak from the start, so her gift was said, not seen; now it is a moment).
  const hoodAt = box.start + 2.15, hoodEnd = box.start + 3.95;
  seq.cue({ at: hoodAt, start: () => stage.keeperAct('hood') });
  seq.cue({ at: box.start + 2.75, length: 1.1, tick: u => { const g = actors.granny; g.pat = bump(u, 0.05, 0.95); g.stoop = 0.3 * bump(u, 0, 1); }, end: () => { actors.granny.pat = 0; actors.granny.stoop = 0; } });
  seq.shot(o.at, hoodAt - 0.1 - o.at, breathe(track([atG(-1.5, 3.75, 1.3), atG(-1.4, 3.65, 1.3)], [atG(0.03, 2.86, 1.16), atG(0.03, 2.85, 1.14)], [0.7, 0.68], easeInOut), 0.012));
  // (From before the little Keeper, beside her: their head and shoulders as the hood swallows their eyes, her mitten
  // coming in to tug it; the lens follows them as they come to a stop.)
  const hooded = { x: 0, z: 0 }, hoodEye = atG(1.35, 2.1, 1.12), hoodPast = atG(1.25, 2.15, 1.1);
  seq.shot(hoodAt - 0.1, hoodEnd - hoodAt + 0.1, (out: Pose, u: number) => {
    stage.keeperAt(hooded);
    const e = easeOut(u), ky = ground(hooded.x, hooded.z);
    out.x = lerp(hoodEye[0], hoodPast[0], e); out.y = lerp(hoodEye[1], hoodPast[1], e); out.z = lerp(hoodEye[2], hoodPast[2], e);
    out.tx = hooded.x; out.ty = ky + 0.88; out.tz = hooded.z; lens(out, lerp(0.66, 0.62, e));
  });
  seq.shot(hoodEnd, box.turn + 0.9 - hoodEnd, breathe(track([atG(-1.6, 3.45, 1.24), atG(-1.5, 3.4, 1.22)], [atG(0.03, 2.85, 1.08), atG(0.03, 2.84, 1.06)], [0.7, 0.68], easeInOut), 0.012));
  // The little Keeper reaches up for it (the reach peaks as it changes hands), takes it, and hugs it close.
  seq.cue({ at: handOver - 0.67, start: () => stage.keeperAct('receive') });
  // Square to her, eyes on her face, as she bends down with it (and she turned square to them).
  seq.cue({ at: offerAt - 0.3, start: () => { stage.face(HOME.yaw + Math.PI); actors.granny.heading = HOME.yaw; } });
  seq.cue({ at: offerAt, length: Math.max(0.6, handOver - offerAt), start: () => { actors.granny.box = 1; }, tick: u => { const e = easeInOut(Math.min(1, u * 1.25)); actors.granny.stoop = e * 0.75; actors.granny.offer = e; } });
  // The box leaves her hand as it reaches theirs; her hand lingers a beat, then returns to the cane.
  seq.cue({ at: handOver, length: 1.8, start: () => { actors.granny.box = 0; stage.keeperBox(true); },
    tick: u => { const e = easeInOut(Math.max(0, u * 1.8 - 0.4) / 1.4); actors.granny.stoop = 0.75 * (1 - e) + 0.2 * e; actors.granny.offer = 1 - e; }, end: () => { actors.granny.offer = 0; actors.granny.stoop = 0.2; stage.keeperBox(true); } });
  // "When they hear it, they'll follow you, every last one": both look over at the candles asleep round Old Jack.
  seq.cue({ at: follow, start: () => { stage.keeperWatch(roots); actors.granny.gaze = roots; } });
  // "Just make sure you bring all of them home": eyes back on each other, and she pats the hood.
  seq.cue({ at: homeLine, start: () => { stage.keeperWatch(grannyFace); actors.granny.gaze = keeperEyes; } });
  seq.cue({ at: homeLine + 0.3, length: 2.4, tick: u => { const g = actors.granny; g.stoop = 0.2 + 0.4 * bump(u, 0.05, 0.85); g.pat = bump(u, 0.2, 0.8); }, end: () => { actors.granny.pat = 0; } });
  seq.cue({ at: box.end - 0.2, start: () => { stage.keeperWatch(null); actors.granny.gaze = null; actors.granny.stoop = 0; } });
  // Down at Wick height among the candles asleep at his roots; then back to the door, the box hugged close.
  const wakeShot = box.turn + 0.9;
  seq.shot(wakeShot, 4.6, breathe(track([[-2.2, hearthY + 0.55, 38.8], [-1.0, hearthY + 0.62, 37.9]], [[0.5, hearthY + 0.5, 33.6], [0.3, hearthY + 0.7, 33.4]],
    [0.82, 0.76], easeOut, { focus: [5.4, 4.6] }), 0.02));
  // The two of them from the garden as she pats the little Keeper's hood, her lit doorway behind them.
  seq.shot(wakeShot + 4.6, Math.max(1.5, box.end - wakeShot - 4.6), breathe(track([atG(-2.5, 3.9, 1.3), atG(-2.3, 3.75, 1.28)], [atG(-0.1, 2.8, 1.0), atG(-0.1, 2.8, 1.02)],
    [0.62, 0.6], easeInOut), 0.012));
  o.at = box.end;
}

/** 4. The legend of the scarecrow, broken off as her candle dies. Returns the post's foot and where the Keeper is drawn. */
function theLegend(o: Opening): { postY: number; keeperNow: { x: number; z: number } } {
  const { kit, seq, actors, ground, at3, atW, step, grannyFace, scarecrow, verse } = o;
  const { stage, grade, bgm, ambience } = kit;

  // 4. The legend: low under the scarecrow in the field, one lantern on it; the rhyme breaks off as her candle dies.
  const legend = verse('intro.legend', o.at, 13, 0.4, 0.6, 'cold');
  seq.cue({ at: o.at, start: () => { grade.to(LOOKS.tonight, 3); stage.jackMood('auto'); } });
  const postY = ground(POST.x, POST.z);
  // Low before it on its post from the open field to its west, its arms along the crossbar against the night sky (the
  // old tree beside the post stands behind it; from where the lens stood before, a trunk close by blurred over a third
  // of the frame). Clear lines checked against the map's trunks.
  const watchingAt = legend.start + 4.15;
  seq.shot(o.at, watchingAt - o.at, breathe(track([atW(-21.4, 14.1, 0.95), atW(-21.1, 13.75, 0.98)], [atW(-18.2, 7.4, 2.75), atW(-18.2, 7.4, 2.78)],
    [0.66, 0.62], easeOut), 0.03));
  // "…has been watching the lane since before I was born": the little Keeper looks off toward the dark field and
  // shrinks, the box clutched (Oct 12 2026 review: their fear of the dark, planted where the story begins to frighten;
  // leading the crew into it is what they grow into).
  const fieldLook = { x: POST.x, y: postY + 2.4, z: POST.z }, keeperNow = { x: 0, z: 0 };
  seq.cue({ at: watchingAt - 0.5, start: () => { stage.faceToward(fieldLook.x, fieldLook.z); stage.keeperWatch(fieldLook); } });
  seq.cue({ at: watchingAt + 0.45, start: () => stage.keeperAct('worry') });
  seq.shot(watchingAt, legend.turn - watchingAt, (out: Pose, u: number) => {
    // From out toward the field before them, low: their face turned toward us and the dark, her lit door behind them.
    stage.keeperAt(keeperNow);
    const ky = ground(keeperNow.x, keeperNow.z), dx = fieldLook.x - keeperNow.x, dz = fieldLook.z - keeperNow.z, d = Math.hypot(dx, dz) || 1, e = easeOut(u);
    const back = lerp(1.75, 1.5, e), side = 0.42;
    out.x = keeperNow.x + dx / d * back - dz / d * side; out.z = keeperNow.z + dz / d * back + dx / d * side; out.y = ky + 0.82;
    out.tx = keeperNow.x; out.ty = ky + 0.86; out.tz = keeperNow.z; lens(out, lerp(0.62, 0.58, e)); out.focus = back;
  });
  const broken = legend.end - 0.2;
  // Close on it on its post; on "with no light of its own" the lens sinks to the hollow cage of its ribs (empty: what
  // it wants, and what it will steal), and back up to its sleeping face for the rhyme word.
  const hollowFrom = legend.start + 11.4 - legend.turn, hollowTo = legend.start + 14.0 - legend.turn;
  seq.shot(legend.turn, broken - 0.5 - legend.turn, (out: Pose, u: number, seconds: number) => {
    const e = easeInOut(u), dip = easeInOut(clamp((seconds - hollowFrom) / 0.9, 0, 1)) * (1 - easeInOut(clamp((seconds - hollowTo + 0.8) / 0.8, 0, 1)));
    out.x = lerp(-16.7, -17.0, e); out.y = postY + lerp(2.5, 2.6, e) - dip * 0.45; out.z = lerp(9.6, 9.2, e);
    out.tx = scarecrow.x; out.ty = postY + lerp(2.85, 2.88, e) - dip * 0.78; out.tz = scarecrow.z;
    lens(out, lerp(0.62, 0.55, e)); out.focus = lerp(2.6, 2.1, e);
  });
  // Just before the rhyme word a faint glow stirs in its sockets (it catches properly on the cut).
  seq.cue({ at: broken - 1.1, length: 0.8, tick: u => { actors.snuffer.eyes = 0.14 * u * (0.7 + 0.3 * Math.sin(u * 40)); } });
  // On the missing rhyme word: her candle goes out (we are on it as it gutters), and the tune sags and stops.
  seq.cue({ at: broken, start: () => { if (o.window) stage.snuff(o.window); bgm?.play(null); stage.faceToward(step[0], step[1]); stage.keeperWatch(grannyFace); } });
  seq.shot(broken - 0.5, 1.6, breathe(track([at3(-0.55, 1.75, 3.95), at3(-0.6, 1.75, 3.85)], [at3(-SILL.x, 1.75, SILL.z), at3(-SILL.x, 1.74, SILL.z)], [0.62, 0.6], easeOut, { focus: [2.1, 2.0] }), 0.01));
  seq.cue({ at: broken + 0.6, start: () => { ambience?.setTension(0.3); } });
  o.at = broken + 1.1;
  return { postY, keeperNow };
}

/** The thief's toolkit for its scenes: its face and chest, lenses held in its frame, its lines, and a light torn into it. */
type Thief = ReturnType<typeof thiefKit>;
function thiefKit(o: Opening) {
  const { kit, seq, actors, ground } = o;
  const { sfx, effects, narrator } = kit;

  // 5. The thief, played like a cartoon villain (Oct 6 2026, Ricardo: "closeups of the enemy, him talking to the
  // camera… more exaggerated"). A smash cut from her dead candle to its sack face, embers flaring: it finishes her rhyme
  // to us ("...by name"), shushes us, pops up off its pole and tiptoes away over the field on air; at Old Jack it gloats
  // over the Heart Lantern beating in his grin, rubbing its claws; snatches it on a rubber arm (his double take, the
  // little Keeper jumping out of their boots); and, lantern held high, tells us every light will go out as the candles
  // and the lanterns die on its words. It talks in its own rhyme (recorded takes: `snuffer.*`); its mouth follows them.
  const thief = actors.snuffer;
  /**
   * Between its eyes, from its pose with its lean (its sway and its float left out): the imported sculpt's eyes stand
   * 1.47 m over the hinge of its body (1.45 m up) and 0.2 m before its axis, so a lens aimed at its axis, or blind to
   * its lean, put its face at the frame's edge or out of it (Oct 11 2026).
   */
  const faceAt: [number, number, number] = [0, 0, 0];
  const face = (): Vec => {
    const l = thief.lean, s = thief.scale, up = 1.45 + 1.465 * Math.cos(l) - 0.2 * Math.sin(l), ahead = 1.465 * Math.sin(l) + 0.2 * Math.cos(l);
    faceAt[0] = thief.x + Math.sin(thief.heading) * ahead * s; faceAt[1] = ground(thief.x, thief.z) + thief.lift + up * s; faceAt[2] = thief.z + Math.cos(thief.heading) * ahead * s;
    return faceAt;
  };
  const eyesY = (): number => face()[1];
  /** The cage in its ribs, about (where a stolen flame flies to). */
  const chest = (): Vec => [thief.x + Math.sin(thief.heading) * 0.05, ground(thief.x, thief.z) + thief.lift + 2.05 * thief.scale, thief.z + Math.cos(thief.heading) * 0.05];
  /**
   * A lens held in the thief's own frame: `back` metres out before it (turned `side` radians off its heading), `up`
   * from its eyes, looking at its eyes (raised `lookUp`); each eased from its first to its second value.
   */
  const onThief = (back: [number, number], side: [number, number], up: [number, number], fov: [number, number], lookUp = 0, roll = 0, ease = easeInOut): Shot =>
    (out: Pose, u: number) => {
      const e = ease(u), a = thief.heading + lerp(side[0], side[1], e), d = lerp(back[0], back[1], e), [fx, y, fz] = face();
      out.x = fx + Math.sin(a) * d; out.z = fz + Math.cos(a) * d; out.y = y + lerp(up[0], up[1], e);
      out.tx = fx; out.ty = y + lookUp; out.tz = fz; lens(out, lerp(fov[0], fov[1], e), roll);
    };
  /** It says a line at `at`, its mouth following the take: when its rows start (seconds into it), and when it ends. */
  const speak = (id: string, from: number): { rows: number[]; end: number } => {
    say(seq, kit, from, id, 'cold');
    const length = narrator.length(id);
    seq.cue({ at: from, length, tick: u => { thief.talk = narrator.mouth(id, u * length); }, end: () => { thief.talk = 0; } });
    return { rows: narrator.rows(id), end: from + length };
  };
  /** Active flame streams being siphoned into the Snuffer's moving rib-cage during the village flight. */
  const siphons: { x: number; y: number; z: number; age: number; span: number }[] = [];
  const claw: { timer: number; side: 'left' | 'right' } = { timer: 0, side: 'left' };
  /** A flame torn off into its ribs: the stream of light, and the little suck as it goes. */
  const steal = (x: number, y: number, z: number, loud = 0.5, trackChest = false): void => {
    const [cx, cy, cz] = chest();
    const dist = Math.hypot(cx - x, cz - z);
    effects?.stolen(x, y, z, cx, cy, cz, 0.42 + Math.min(0.45, dist * 0.022));
    if (trackChest) {
      siphons.push({ x, y, z, age: 0, span: 0.38 + Math.min(0.28, dist * 0.018) });
      const toTarget = Math.atan2(x - thief.x, z - thief.z);
      claw.side = angleDelta(thief.heading, toTarget) >= 0 ? 'left' : 'right';
      claw.timer = 0.42;
    }
    if (loud > 0) sfx?.playAt('suck', x, z, { volume: loud, rate: 0.9 + Math.random() * 0.25, minGap: 0.08 });
  };
  return { thief, face, eyesY, chest, onThief, speak, siphons, claw, steal };
}

/** The theft, beat by beat (H1-H6): it finishes her rhyme, shushes us, steals the Heart, gloats and says goodnight. */
function theTheft(o: Opening, t: Thief, postY: number): void {
  const { kit, seq, actors, ground, mouth, heartAt, atG, atW } = o;
  const { world, stage, grade, sfx, bgm, ambience, effects } = kit;
  const { thief, face, eyesY, chest, onThief, speak, steal } = t;

  // H1 "...by name": the smash cut. Its sack face fills the screen, three-quarters on, embers flaring as it speaks; its
  // head creaks round to us; then, bitter, we pull back to see it strung up on its crossbar, straining at the twine.
  const N = o.at;
  seq.cue({ at: N - 0.25, start: () => {
    grade.cut(LOOKS.dread); ambience?.setTension(0.45);
    // (At full level: at 0.45 under the thief's lines the music sat 7-14 dB below Granny's scenes. Oct 14 2026, Ricardo:
    // "improve the audio level of the bgm when the snuffer appears during the intro".)
    bgm?.play('ember');
    Object.assign(thief, { stare: 0, grin: 0.15, brow: -0.2, shake: 0, talk: 0 });
    sfx?.playAt('crackle', POST.x, POST.z, { volume: 0.9, rate: 0.5 });
    sfx?.play('stinger', { volume: 0.55, rate: 1.06 });
  } });
  seq.cue({ at: N - 0.2, length: 0.4, tick: u => { thief.eyes = 1.2 * easeOut(u); }, end: () => { thief.eyes = 1; } });
  const name = speak('snuffer.name', N);
  // ("...by name. [creaking]": the head turns to us with a creak of old wood.)
  seq.cue({ at: N + 1.3, length: 0.75, start: () => sfx?.playAt('plank', POST.x, POST.z, { volume: 0.8, rate: 0.5 }), tick: u => { thief.stare = easeInOut(u); } });
  seq.cue({ at: N + 2.1, length: 0.6, tick: u => { thief.brow = lerp(-0.2, -0.65, u); thief.grin = lerp(0.15, 0.5, u); } });
  seq.cue({ at: N + name.rows[1] - 0.15, length: name.end - N - name.rows[1] + 0.3,
    tick: u => { thief.grin = lerp(0.5, -0.6, Math.min(1, u * 3)); thief.brow = -0.9; thief.shake = 0.32 * bump(u, 0.1, 0.9); thief.tilt = lerp(0.1, -0.06, easeInOut(u)); },
    end: () => { thief.shake = 0; thief.tilt = 0.08; } });
  seq.shot(N - 0.3, 2.45, onThief([1.75, 1.6], [0.62, 0.55], [-0.04, -0.03], [0.5, 0.47], -0.08));
  seq.shot(N + 2.15, name.rows[1] - 2.25, breathe(onThief([1.6, 1.32], [0.06, 0.02], [-0.08, -0.06], [0.48, 0.45], -0.07, 0.04), 0.008));
  // (Pulling back to its whole strung-up figure, head and hat kept in frame while it speaks: it had looked at its chest.)
  // (Eased out of the close-up, one move back: a cut 13 degrees round from nearly the same place read as a jump.)
  seq.shot(N + name.rows[1] - 0.1, name.end - N - name.rows[1] + 0.65, onThief([1.8, 4.3], [-0.2, -0.34], [-0.4, -0.85], [0.52, 0.74], -0.35, 0, easeOut), 0.7);

  // H2 "Shhh": a hand slips free of the crossbar and lays one long claw on its stitched lips; "not a word, not a creak, not
  // a peep" (leaning in at us); "let the old pumpkin snore" (it lifts weightlessly off its pole in a curl of dark smoke);
  // "let the little ones sleep" (eyes flare open, and away it glides low over the dark grass).
  const M = name.end + 0.55;
  const shush = speak('snuffer.shush', M);
  const snore = M + shush.rows[1];
  seq.cue({ at: M + 0.05, start: () => { thief.right = 'shush'; thief.brow = 0.35; thief.grin = 0.25; sfx?.playAt('plank', POST.x, POST.z, { volume: 0.45, rate: 0.7 }); } });
  seq.cue({ at: M + 1.0, length: Math.max(0.6, snore - 0.6 - (M + 1.0)), tick: u => {
    thief.tilt = 0.08 - 0.12 * smoothstep(0.1, 0.55, u) * (1 - smoothstep(0.7, 0.98, u));
    thief.lean = 0.22 * smoothstep(0.45, 0.95, u); thief.brow = lerp(0.35, -0.45, smoothstep(0.45, 0.9, u));
  } });
  // Unfastening from its pole: it draws back slightly, then floats weightlessly upward as dark soot curls off its straw.
  seq.cue({ at: snore - 0.6, length: 0.5, start: () => { thief.right = 'rest'; }, tick: u => {
    const e = easeInOut(u);
    thief.lean = lerp(0.22, -0.06, e); thief.spread = 0.25 * e;
  } });
  seq.cue({ at: snore - 0.1, length: 0.6, start: () => {
    sfx?.playAt('swoop', POST.x, POST.z, { volume: 0.75, rate: 0.72 });
    sfx?.playAt('crackle', POST.x, POST.z, { volume: 0.55, rate: 0.55 });
  }, tick: u => {
    const e = easeInOut(u);
    thief.fly = smoothstep(0, 0.4, u);
    thief.lift = 1.25 * e;
    thief.lean = lerp(-0.06, 0.14, e);
    thief.spread = 0.25 * (1 - e);
    thief.smoke = 0.55 * e;
  } });
  seq.cue({ at: snore + 0.5, length: 1.9, start: () => { thief.right = 'steeple'; thief.left = 'steeple'; thief.grin = 0.45; thief.brow = 0.15; },
    tick: u => {
      thief.shut = smoothstep(0.05, 0.3, u) * (1 - smoothstep(0.88, 1, u));
      thief.tilt = lerp(0.08, -0.18, smoothstep(0, 0.35, u)) * (1 - smoothstep(0.85, 1, u)) + 0.08 * smoothstep(0.85, 1, u);
    },
    end: () => { thief.right = 'rest'; thief.left = 'rest'; thief.shut = 0; } });
  const sneak = M + 7.45, sneakLen = shush.end - sneak + 1.2;
  const glideHeading = Math.atan2(SNEAK[0] - POST.x, SNEAK[1] - POST.z);
  const sneakEndY = ground(SNEAK[0], SNEAK[1]);
  // (Gliding weightlessly through the dark field: driven directly on the sequence clock so position and camera never drift.)
  seq.cue({ at: sneak, length: sneakLen, start: () => {
    thief.right = 'shush'; thief.left = 'open'; thief.brow = -0.35; thief.grin = 0.55;
    sfx?.playAt('swoop', POST.x, POST.z, { volume: 0.65, rate: 0.8 });
  }, tick: u => {
    const e = easeInOut(u), turn = smoothstep(0, 0.45, u);
    thief.x = lerp(POST.x, SNEAK[0], e);
    thief.z = lerp(POST.z, SNEAK[1], e);
    thief.heading = POST.yaw + angleDelta(POST.yaw, glideHeading) * turn;
    thief.lift = 1.25 - 0.18 * e + 0.06 * Math.sin(u * Math.PI);
    thief.roll = lerp(0.06, 0, turn) - 0.1 * Math.sin(u * Math.PI);
    thief.lean = lerp(0.14, 0.34, e);
    thief.squash = 0;
  }, end: () => { thief.right = 'rest'; thief.left = 'rest'; thief.roll = 0; thief.squash = 0; } });
  // Before it, head and shoulders and the finger at its lips; low and wide as it rises free of the pole (the lens stays
  // put and tips up after it); then gliding alongside it on a smooth low rail as it floats off from right to left.
  seq.shot(M - 0.1, snore - 0.65 - M + 0.1, breathe(onThief([1.65, 1.45], [0.14, 0.1], [-0.32, -0.25], [0.56, 0.52], -0.22), 0.01));
  // (Round to its right: the old tree beside the post stands to its left.)
  const popEye = atW(POST.x + Math.sin(POST.yaw - 0.42) * 3.7, POST.z + Math.cos(POST.yaw - 0.42) * 3.7, 0.95);
  seq.shot(snore - 0.65, sneak - snore + 0.6, (out: Pose, u: number) => {
    out.x = popEye[0]; out.y = popEye[1]; out.z = popEye[2];
    out.tx = POST.x; out.ty = postY + 2.45 + thief.lift * 0.95; out.tz = POST.z; lens(out, lerp(0.76, 0.72, u));
  });
  const sneakEye0: Vec = [POST.x + 2.95, postY + 1.4, POST.z + 0.95], sneakEye1: Vec = [SNEAK[0] + 2.55, sneakEndY + 1.45, SNEAK[1] + 0.65];
  const sneakLook0: Vec = [POST.x + 0.15, postY + 2.55, POST.z + 0.18], sneakLook1: Vec = [SNEAK[0] + 0.2, sneakEndY + 2.4, SNEAK[1] + 0.24];
  seq.shot(sneak - 0.05, sneakLen + 0.05, track([sneakEye0, sneakEye1], [sneakLook0, sneakLook1], [0.66, 0.6], easeInOut));

  // H3 "There it beats in his grin": before Old Jack's face, where its reach was measured, fingertips tapping; over its
  // shoulder onto the Heart Lantern; from the lantern back up at its greedy face, lit from below; "such a bright little
  // thing" (rubbing its claws, embers popping wide); "for so dark of a night" (round to us, glaring, grinning).
  const P = shush.end + 1.25;
  seq.cue({ at: P - 0.05, start: () => {
    Object.assign(thief, { shown: true, x: THIEF[0], z: THIEF[1], heading: THIEF_HEADING, fly: 1, lift: THIEF_LIFT, lean: 0.12, roll: 0, reach: 0, grip: 0, spread: 0, tilt: -0.1,
      eyes: 1, smoke: 0.35, burn: 0, fire: 0, ash: 0, heart: 0, scale: 1.1, stare: 0, right: 'steeple', left: 'steeple', wide: 0.35, grin: 0.55, brow: 0.1, shut: 0, squash: 0 });
    stage.keeperWatch(thief); stage.faceToward(THIEF[0], THIEF[1]);
    sfx?.playAt('crackle', THIEF[0], THIEF[1], { volume: 0.6, rate: 0.55 });
  } });
  const greed = speak('snuffer.heart', P);
  seq.cue({ at: P + greed.rows[1] - 0.15, start: () => { thief.right = 'rub'; thief.left = 'rub'; thief.wide = 0.85; thief.grin = 0.9; thief.brow = 0.35; } });
  seq.cue({ at: P + 7.05, length: 0.6, start: () => { thief.right = 'rest'; thief.left = 'rest'; }, tick: u => { thief.stare = easeInOut(u); thief.brow = lerp(0.35, -0.95, u); thief.grin = 1; thief.wide = lerp(0.85, 0.2, u); thief.lean = lerp(0.12, 0.3, u); } });
  const lantern: Vec = [heartAt[0], heartAt[1] + 0.24, heartAt[2]];
  // (Side on, from the yard: its profile on one side, the lantern beating in the grin on the other.)
  seq.shot(P - 0.05, 2.5, breathe(track([atW(2.75, 36.6, 2.55), atW(2.5, 36.4, 2.6)], [[-0.45, mouth[1] + 2.8, 34.25], [-0.45, mouth[1] + 2.85, 34.25]], [0.82, 0.78], easeInOut), 0.012));
  seq.shot(P + 2.45, greed.rows[1] - 2.45, breathe(track([[lantern[0] + 1.2, lantern[1] + 0.25, lantern[2] + 1.9], [lantern[0] + 0.95, lantern[1] + 0.2, lantern[2] + 1.6]],
    [lantern, lantern], [0.42, 0.38], easeOut), 0.01));
  seq.shot(P + greed.rows[1], 7.05 - greed.rows[1], (out: Pose, u: number) => {
    // From beside the lantern, up at its face, the heart's glow on it from below.
    const e = easeInOut(u), y = eyesY(), dx = thief.x - lantern[0], dz = thief.z - lantern[2], d = Math.hypot(dx, dz) || 1;
    // (Off to the side of the line from the lantern to it, so its rubbing hands do not hide its face.)
    // (Up level with its chin: from the lantern's height the imported claws, rubbing before it, covered its face.)
    out.x = lantern[0] - dx / d * 0.25 + dz / d * 0.85; out.y = Math.max(lantern[1] + 0.45, y - lerp(0.42, 0.34, e)); out.z = lantern[2] - dz / d * 0.25 - dx / d * 0.85;
    const [fx, , fz] = face();
    out.tx = fx; out.ty = y - 0.05; out.tz = fz; lens(out, lerp(0.72, 0.66, e), -0.05);
  });
  seq.shot(P + 7.0, greed.end - P - 7.0 + 0.35, onThief([2.3, 1.75], [0.3, 0.22], [-0.14, -0.1], [0.5, 0.46], -0.08));

  // H4 The snatch: a coiled draw-back, and the straw arm lunges into the grin; the fist closes on the light and wrenches
  // it free, the lantern held high. Old Jack's double take as his light goes; the little Keeper jumps out of their boots;
  // the candles round him start up.
  const Q = greed.end + 0.35;
  seq.cue({ at: Q, length: 0.45, start: () => { thief.stare = 0; thief.brow = -1; thief.grin = 0.85; thief.heading = THIEF_HEADING; thief.lean = 0.12; },
    tick: u => { const e = easeOut(u); thief.lean = lerp(0.12, -0.08, e); thief.reach = -0.22 * e; } });
  seq.cue({ at: Q + 0.45, length: 0.2, start: () => sfx?.playAt('throw', THIEF[0], THIEF[1], { volume: 0.9, rate: 0.7 }),
    tick: u => { const e = easeOut(u); thief.reach = lerp(-0.22, 1.06, e); thief.lean = lerp(-0.08, 0.34, e); } });
  seq.cue({ at: Q + 0.65, length: 0.12, tick: u => { thief.grip = u; thief.reach = lerp(1.06, 1, u); } });
  // (Its glow dims in the thief's fist: held up close to the lens, its full halo hazed every shot.)
  seq.cue({ at: Q + 0.72, start: () => {
    Object.assign(actors.heart, { held: true, into: 0, glow: 0.5, tether: 0 });
    sfx?.playAt('pop', mouth[0], mouth[2], { volume: 1, rate: 0.75 }); stage.jack(1.3); kit.view.shake(0.2);
    // Its light, torn from him, snaps back into his grin in a spray of sparks.
    if (!seq.skipping) { effects?.flare(heartAt[0], heartAt[1] + 0.3, heartAt[2] - 0.6, false); effects?.hatch(mouth[0], mouth[1] + 1.45, HEARTH[2] + HEART_HANG.grin.forward); }
  } });
  seq.cue({ at: Q + 0.82, length: 0.32, start: () => sfx?.playAt('swoop', THIEF[0], THIEF[1], { volume: 0.75, rate: 0.9 }),
    tick: u => { const e = easeInOut(u); thief.reach = 1 - e; thief.lean = lerp(0.34, 0.08, e); } });
  seq.cue({ at: Q + 1.14, length: 0.6, start: () => { thief.right = 'raise'; thief.reach = 0; thief.wide = 0.6; },
    tick: u => { thief.lean = lerp(0.08, 0.14, easeOut(u)); } });
  seq.cue({ at: Q + 0.95, length: 1.1, tick: u => stage.jack(u < 0.32 ? 1.3 : u < 0.45 ? 0.5 : 1.5), end: () => stage.jack(1.35) });
  // (The candles asleep round him start awake.)
  seq.cue({ at: Q + 1.0, start: () => { for (const wick of o.dancers) { stage.perform(wick, 'wake'); stage.perform(wick, 'startle', 0.25 + wick.seed * 0.3); } } });
  // (On the cut to them, after his double take: the chain of reactions plays one after another.)
  seq.cue({ at: Q + 1.9, start: () => stage.keeperAct('jolt') });
  seq.cue({ at: Q + 1.7, start: () => { stage.hearth(0.15, 2.4, true); sfx?.playAt('snuff', mouth[0], mouth[2], { volume: 0.9, rate: 0.6 }); stage.jackMood('sad', { x: THIEF[0], z: THIEF[1] }); } });
  // (Oct 12 2026 review: the theft, the story's turn, was one wide with the snatch small in it. Now: the wind-up side on;
  // close on the Heart Lantern as the straw fist shoots in, closes on it and yanks it away; his face; theirs.)
  seq.shot(Q, 0.5, onThief([2.4, 2.25], [0.75, 0.7], [-0.32, -0.3], [0.64, 0.62], -0.2));
  {
    // From the yard side of the lantern, his grin glowing behind it, the arm coming in from the thief's side.
    const tx = lantern[0] - THIEF[0], tz = lantern[2] - THIEF[1], tl = Math.hypot(tx, tz) || 1, ax = -tz / tl, az = tx / tl, pick = az > 0 ? 1 : -1;
    const insert: Vec = [lantern[0] + ax * pick * 1.55 + tx / tl * 0.5, lantern[1] + 0.2, lantern[2] + az * pick * 1.55 + tz / tl * 0.5];
    seq.shot(Q + 0.5, 0.62, (out: Pose, u: number) => {
      out.x = insert[0]; out.y = insert[1]; out.z = insert[2];
      out.tx = lerp(lantern[0], lantern[0] - tx / tl * 0.3, easeOut(u)); out.ty = lantern[1] - 0.04; out.tz = lerp(lantern[2], lantern[2] - tz / tl * 0.3, easeOut(u));
      lens(out, lerp(0.66, 0.7, u)); out.focus = 1.7;
    });
  }
  // (A crash zoom on his face as his eyes fly wide.)
  seq.shot(Q + 1.12, 0.85, (out: Pose, u: number) => {
    out.x = mouth[0] + 2.3; out.y = mouth[1] + 1.92; out.z = mouth[2] + 4.3; out.tx = mouth[0] + 0.15; out.ty = mouth[1] + 1.92; out.tz = mouth[2];
    lens(out, lerp(1.05, 0.75, easeBack(Math.min(1, u * 3))));
  });
  const keeperFace: Vec = atG(0, STEP + 1.01, 0.7);
  // (From the way they look, toward the thief, a little off it: their face as they jump, Granny in her door behind.)
  const toThief = Math.atan2(THIEF[0] - keeperFace[0], THIEF[1] - keeperFace[2]) + 0.35;
  const jolt = atW(keeperFace[0] + Math.sin(toThief) * 2.5, keeperFace[2] + Math.cos(toThief) * 2.5, 0.95);
  seq.shot(Q + 1.97, 1.38, breathe(track([jolt, [jolt[0], jolt[1] + 0.03, jolt[2]]], [[keeperFace[0], keeperFace[1] + 0.3, keeperFace[2]], [keeperFace[0], keeperFace[1] + 0.25, keeperFace[2]]], [0.88, 0.85], easeOut), 0.01));
  // Pip wakes with them all, and ducks: crouched small, its flame cupped in its mittens.
  seq.cue({ at: Q + 1.0, start: () => { if (o.littlest) stage.perform(o.littlest, 'wake'); } });
  seq.cue({ at: Q + 1.6, start: () => { if (o.littlest) stage.perform(o.littlest, 'hide'); } });

  // H5 The gloat, lantern held high: "No more candles" (every candle round Old Jack torn out into it), "no lanterns"
  // (the two nearest), "no light in the lane" (on down the lane), "every Wick will go out" (a long finger at us), "and
  // not one burns again!" (claws up), and a cackle; the lantern goes into the cage in its ribs.
  const R = Q + 3.95;
  const gloat = speak('snuffer.gloat', R);
  seq.cue({ at: R - 0.05, start: () => { thief.stare = 1; thief.left = 'open'; thief.brow = -0.45; thief.grin = 0.8; thief.wide = 0.3; } });
  // It rises and turns from Old Jack to us (and the yard), his dark face behind it.
  seq.cue({ at: R - 0.6, length: 1.2, tick: u => { thief.lift = lerp(THIEF_LIFT, 0.5, easeOut(u)); thief.heading = lerp(THIEF_HEADING, -0.15, easeInOut(u)); } });
  let snuffed: Wick[] = [];
  seq.cue({ at: R + 0.35, length: 1.3,
    start: () => { const away = (wick: Wick): number => (wick.x - THIEF[0]) ** 2 + (wick.z - THIEF[1]) ** 2; snuffed = o.dancers.filter(wick => wick.lit).sort((a, b) => away(a) - away(b)); },
    tick: u => {
      for (let i = 0, out = Math.floor(u * snuffed.length); i < out && i < snuffed.length; i++) {
        const wick = snuffed[i];
        if (!wick.lit) continue;
        steal(wick.x, ground(wick.x, wick.z) + 0.38, wick.z, i % 4 === 0 ? 0.35 : 0);
        stage.snuff(wick);
      }
    },
    end: () => { for (const wick of o.dancers) stage.snuff(wick); } });
  const darken = (ids: readonly number[], from: number, gap: number): void => ids.forEach((id, i) => seq.cue({ at: from + i * gap, start: () => {
    const spot = world.lanterns.list[id];
    if (spot?.lit) steal(spot.x, ground(spot.x, spot.z) + 1.75, spot.z, 0.6);
    stage.lantern(id, false);
  } }));
  darken([0, 3], R + 1.85, 0.45);
  darken([4, 9], R + 3.1, 0.5);
  seq.cue({ at: R + 4.85, start: () => { thief.left = 'point'; thief.brow = -0.9; thief.grin = 0.6; } });
  seq.cue({ at: R + 6.6, start: () => { thief.left = 'claw'; thief.wide = 1; thief.brow = -1; } });
  seq.cue({ at: R + 8.75, length: gloat.end - R - 8.75 + 0.3, start: () => { thief.left = 'rest'; thief.wide = 0.4; thief.grin = 1; sfx?.play('stinger', { volume: 0.65 }); kit.view.shake(0.12); },
    tick: u => { thief.laugh = Math.min(1, u * 6) * (1 - smoothstep(0.85, 1, u)); }, end: () => { thief.laugh = 0; } });
  // ...and in goes the lantern, into the cage in its ribs.
  seq.cue({ at: R + 9.2, length: 0.7, start: () => { thief.right = 'rest'; }, tick: u => { actors.heart.into = u; },
    end: () => { Object.assign(actors.heart, { shown: false, held: false, into: 0 }); thief.heart = 1; thief.grip = 0; sfx?.playAt('pop', THIEF[0], THIEF[1], { volume: 0.6, rate: 0.6 }); } });
  // Low before it, Old Jack dark behind; from behind it down the lane as the lanterns die there; close, its finger on
  // us; and low and tipped for the cackle.
  // (Down among the candles as their flames stream up into it. From its left: from its right, the lantern held high in
  // its right hand stood before its face as it turned to us.)
  const amongEye = atW(-2.2, 38.3, 0.45);
  seq.shot(R - 0.6, 1.5, (out: Pose, u: number) => {
    const [fx, fy, fz] = face();
    out.x = amongEye[0]; out.y = amongEye[1]; out.z = amongEye[2]; out.tx = fx; out.ty = fy - 0.4; out.tz = fz;
    lens(out, lerp(0.98, 0.92, easeInOut(u)));
  });
  // (Down by Pip in its nook: every flame round it streaming up into the thief, its own cupped in its mittens.)
  {
    const toThief = Math.atan2(THIEF[0] - PIP_NOOK[0], THIEF[1] - PIP_NOOK[1]), away = toThief + Math.PI + 0.5, pipAt: Vec = [PIP_NOOK[0], ground(PIP_NOOK[0], PIP_NOOK[1]) + 0.28, PIP_NOOK[1]];
    const eye: Vec = [PIP_NOOK[0] + Math.sin(away) * 1.9, pipAt[1] + 0.02, PIP_NOOK[1] + Math.cos(away) * 1.9];
    seq.shot(R + 0.9, 0.95, (out: Pose, u: number) => {
      out.x = eye[0]; out.y = eye[1]; out.z = eye[2]; out.tx = pipAt[0]; out.ty = pipAt[1] + 0.12 + u * 0.04; out.tz = pipAt[2];
      lens(out, lerp(0.6, 0.56, u)); out.focus = 1.9;
    });
  }
  seq.shot(R + 1.85, 2.95, breathe(onThief([3.3, 2.9], [-0.42, -0.36], [-1.45, -1.35], [0.66, 0.6], -0.45, 0.06), 0.015));
  // (Round to its other side for the finger at us, and low on the near side for the cackle: three framings from nearly
  // one place had cut together as jumps.)
  seq.shot(R + 4.8, 3.95, onThief([2.6, 2.2], [0.34, 0.27], [-0.32, -0.26], [0.58, 0.54], -0.1));
  seq.shot(R + 8.75, gloat.end - R - 8.75 + 0.45, breathe(onThief([2.3, 1.85], [-0.62, -0.55], [-1.35, -1.15], [0.66, 0.6], -0.2, -0.1), 0.02));

  // The Heart in its ribs, it basks (Oct 12 2026 review: its want, seen before its wickedness; Granny's legend said it
  // had "no light of its own", and at dawn it is given one): its eyes close, it leans back into the warmth with its
  // claws cradling its chest, a long breath in, the heart beating in it; then its eyes snap open on the little Keeper.
  const basking = gloat.end + 0.45;
  seq.cue({ at: basking - 0.1, length: BASK, start: () => {
    Object.assign(thief, { right: 'steeple', left: 'steeple', laugh: 0, stare: 0 });
    sfx?.playAt('suck', THIEF[0], THIEF[1], { volume: 0.28, rate: 0.45 });
  }, tick: u => {
    const close = smoothstep(0.08, 0.3, u) * (1 - smoothstep(0.86, 0.93, u)), snap = smoothstep(0.86, 0.95, u);
    thief.shut = close; thief.grin = lerp(0.3, 0.95, snap); thief.brow = lerp(0.45, -0.85, snap); thief.wide = 0.6 * snap;
    thief.lean = lerp(0.1, -0.16, close) + 0.3 * snap; thief.squash = 0.06 * Math.sin(u * Math.PI) * (1 - snap); thief.tilt = 0.1 - 0.12 * close;
    thief.eyes = 1 - 0.35 * close + 0.3 * snap;
  }, end: () => { thief.right = 'rest'; thief.left = 'rest'; thief.shut = 0; thief.eyes = 1; thief.tilt = 0.1; thief.squash = 0; } });
  // (Its heart, beating slow and warm in it.)
  for (const beat of [0.55, 0.85, 1.45, 1.75]) seq.cue({ at: basking + beat, start: () => sfx?.playAt('thud', THIEF[0], THIEF[1], { volume: 0.42, rate: 0.95 }) });
  seq.cue({ at: basking + BASK * 0.88, start: () => { sfx?.playAt('crackle', THIEF[0], THIEF[1], { volume: 0.5, rate: 0.6 }); stage.keeperAct('gasp'); } });
  // (Close and a little below, the light in its ribs warm on its face, a slow push in.)
  seq.shot(basking, BASK, breathe(onThief([3.0, 2.55], [0.3, 0.26], [-0.3, -0.24], [0.6, 0.55], -0.3, 0.02), 0.008));

  // H6 "Nighty-night, little Keeper": it swoops across the yard to the little Keeper by her door, leans down to them
  // with a little finger wave and a wink, chuckles, and surges up into the night sky in a billow of dark soot.
  const B = basking + BASK, bye: readonly [number, number] = local(HOME, 0.05, STEP + 2.25), fromB: readonly [number, number] = [THIEF[0], THIEF[1]];
  seq.cue({ at: B, length: 0.95, start: () => { thief.stare = 0; thief.left = 'rest'; sfx?.playAt('swoop', bye[0], bye[1], { volume: 0.9 }); },
    tick: u => {
      const e = easeInOut(u);
      thief.x = lerp(fromB[0], bye[0], e); thief.z = lerp(fromB[1], bye[1], e); thief.lift = 0.5 + Math.sin(e * Math.PI) * 1.4 - e * 0.5;
      thief.heading = Math.atan2(bye[0] - fromB[0], bye[1] - fromB[1]) + (HOME.yaw + Math.PI - Math.atan2(bye[0] - fromB[0], bye[1] - fromB[1])) * smoothstep(0.55, 1, u);
      thief.lean = 0.35 * Math.sin(e * Math.PI);
    } });
  const night = speak('snuffer.bye', B + 1.0);
  seq.cue({ at: B + 0.95, length: 0.5, start: () => { Object.assign(thief, { heading: HOME.yaw + Math.PI, lean: 0.42, stare: 1, right: 'wave', grin: 0.95, brow: 0.3, wide: 0 }); },
    tick: u => { thief.lift = 0.5 * (1 - easeOut(u)); } });
  seq.cue({ at: B + 1.0 + 1.25, length: 0.9, tick: u => { thief.wink = bump(u, 0, 1); } });
  seq.cue({ at: B + 1.0 + 2.35, length: 1.1, tick: u => { thief.laugh = 0.55 * bump(u, 0, 1); } });
  const zipAt = night.end + 1.05;
  seq.cue({ at: zipAt, length: 0.55, start: () => {
    thief.right = 'rest'; thief.spread = 0.35; sfx?.playAt('swoop', bye[0], bye[1], { volume: 0.95, rate: 1.08 }); kit.view.shake(0.08);
    const [cx, cy, cz] = chest();
    for (let i = 0; i < 4; i++) effects?.snuff(cx + (Math.random() - 0.5) * 0.6, cy - 0.6 + i * 0.25, cz + (Math.random() - 0.5) * 0.6);
  }, tick: u => {
    const e = u * u;
    thief.lift = 0.5 + 8.5 * e;
    thief.x = lerp(bye[0], LANE[0], e * 0.55);
    thief.z = lerp(bye[1], LANE[1], e * 0.55);
    thief.lean = lerp(0.42, -0.18, easeOut(u));
    thief.roll = -0.22 * Math.sin(u * Math.PI);
  },
  end: () => { thief.shown = false; thief.spread = 0; thief.roll = 0; stage.keeperAct('worry'); } });
  // Whipped round with it as it swoops in; over the little Keeper's shoulder, low, up at it leaning down to them; and
  // their face as it surges away.
  const whip = atG(-1.7, STEP + 1.3, 1.15);
  seq.shot(B, 0.85, (out: Pose) => { const [fx, fy, fz] = face(); out.x = whip[0]; out.y = whip[1]; out.z = whip[2]; out.tx = fx; out.ty = fy - 0.45; out.tz = fz; lens(out, 0.85); });
  // (Through the little Keeper's eyes (Oct 12 2026 review: it was shot level): from their height, wide, up at it leaning
  // down over them, filling the top of the frame; held a moment past the launch, so it streaks up out of the frame.)
  const leaning: [number, number, number] = [bye[0], 0, bye[1]], small = { x: 0, z: 0 };
  seq.shot(B + 0.85, zipAt + 0.45 - B - 0.85, (out: Pose, _u: number, seconds: number) => {
    const e = easeOut(Math.min(1, seconds / 2.5));
    if (seconds < zipAt - B - 0.85) { const [fx, fy, fz] = face(); leaning[0] = fx; leaning[1] = fy; leaning[2] = fz; }
    stage.keeperAt(small);
    const ky = ground(small.x, small.z), dx = leaning[0] - small.x, dz = leaning[2] - small.z, d = Math.hypot(dx, dz) || 1, ahead = lerp(0.2, 0.32, e);
    out.x = small.x + dx / d * ahead + dz / d * 0.08; out.y = ky + 0.62; out.z = small.z + dz / d * ahead - dx / d * 0.08;
    out.tx = leaning[0]; out.ty = leaning[1] - 0.12; out.tz = leaning[2]; lens(out, lerp(1.02, 0.94, e), 0.06);
  });
  // (Their face turned up after it: a little further back and higher, so the look up has room above it.)
  // (By then they have turned back to Granny in her door: from in front, out in the yard, it showed the back of their
  // hood. From their left it has their face and her shawl beside it; framed in shot-lab.py, intro-fix-moments.json.)
  const lookingUp: Vec = [keeperFace[0], keeperFace[1] + 0.22, keeperFace[2]];
  seq.shot(zipAt + 0.45, 1.3, breathe(track([[keeperFace[0] - 1.75, keeperFace[1] + 0.52, keeperFace[2] + 0.05], [keeperFace[0] - 1.6, keeperFace[1] + 0.5, keeperFace[2] + 0.05]], [lookingUp, lookingUp], [0.62, 0.6], easeOut), 0.012));
  seq.cue({ at: zipAt + 1.75, start: () => stage.keeperWatch(null) });
  o.at = zipAt + 1.75;
}

/** 6. Every light in the woods: its sweep round the village. */
function villageSweep(o: Opening, t: Thief): void {
  const { kit, seq, actors, ground, hearthY, atW } = o;
  const { world, stage, grade, sfx, bgm, ambience, effects } = kit;
  const { thief, chest, siphons, claw, steal } = t;
  let heartPulse = 0;

  // 6. Every light in the woods (Oct 6 2026, Ricardo: "fly around the map to steal/put out every flame/light"): off it
  // streaks over Old Jack's dark yard and round the whole village in one long swoop, home by home and lantern by lantern,
  // every window's light torn out into its ribs as it passes, the chapel's bell tolling as it rounds the tower, the Well
  // House dark, and on north to go to ground in the Hollow. The woods are black behind it; amber eyes open in the trees.
  // (Its way between its calls is found through the woods: under the leaves and round every trunk and home, never
  // through a roof; Oct 6 2026, Ricardo: "he shouldn't go through roofs". See `FlightPath`.)
  const flight = flightPath(world.map, SWEEP_SCALE);
  const flightPoint = new THREE.Vector3(), flightAhead = new THREE.Vector3(), flightTurn = new THREE.Vector3();
  /**
   * The sweep is told in six district shots: in each the thief flies a stretch of its way at `SWEEP.speed`, and the cut
   * to the next carries it on to the next district. Each shot's `before` fraction places the call partway into the leg
   * so the camera sees the window or lantern still burning before the Snuffer swoops in and claws its flame into his ribs.
   */
  const SWEEP = { speed: 11.2 } as const;
  const legs: { call: number; span: number; before: number }[] = [
    { call: 0, span: 27, before: 0 },
    { call: CALL.gardenHome, span: 18, before: 0.45 },
    { call: CALL.churchyard, span: 25, before: 0.22 },
    { call: CALL.chapelTower, span: 26, before: 0.55 },
    { call: CALL.wellHouse, span: 24, before: 0.45 },
    { call: CALL.northWoods, span: 28, before: 0.15 },
  ];
  const sweep = o.at, length = flight.length;
  const chapelCall = flight.passes(CALL.chapelTower);
  /** Each shot's stretch of the way (fractions) and when it starts (scene seconds). */
  const stretches: { from: number; to: number; start: number; seconds: number }[] = [];
  let clock = sweep;
  for (const leg of legs) {
    const call = leg.call === 0 ? 0 : flight.passes(leg.call), from = Math.max(0, call - leg.span * leg.before / length);
    const to = Math.min(1, from + leg.span / length), seconds = Math.max(1.6, (to - from) * length / SWEEP.speed);
    stretches.push({ from, to, start: clock, seconds });
    clock += seconds;
  }
  const sweepTime = clock - sweep;
  /** When the shot meeting the thief at call `index` starts (scene seconds). */
  const passing = (index: number): number => stretches[Math.max(0, legs.findIndex(leg => leg.call === index))].start;
  /** How far along its way it is (0..1) at `t` seconds into the sweep. */
  const along = (t: number): number => {
    let k = 0;
    while (k + 1 < stretches.length && sweep + t >= stretches[k + 1].start) k++;
    const s = stretches[k];
    return lerp(s.from, s.to, clamp((sweep + t - s.start) / s.seconds, 0, 1));
  };
  const houses = world.map.props.houses, chapelSpot = world.map.props.chapel;
  /** Where a home's lit window is (its middle, the front ground-floor window, out from the wall) for the light to fly from. */
  const windowOf = (home: number): Vec => {
    const spot = home < houses.length ? houses[home] : chapelSpot, fx = Math.sin(spot.yaw), fz = Math.cos(spot.yaw);
    const out = home < houses.length ? houses[home].depth / 2 + 0.2 : 7.2, x = spot.x + fx * out, z = spot.z + fz * out;
    return [x, ground(x, z) + (home < houses.length ? 1.8 : 4.2), z];
  };
  let tolled = false;
  seq.cue({ at: sweep - 0.3, start: () => { grade.to(LOOKS.moonlit, 2.5); bgm?.play('ember'); ambience?.setTension(0.5); } });
  /** How far along its way it is (0..1), for a lens that rides its own way behind it. */
  let flown = 0;
  /**
   * The chase: a lens on its own way `lag` metres behind it (that way is clear of every trunk, roof and crown it passes,
   * so the lens is too), `rise` metres above, looking past it down the lane, the windows going dark under it. The lens
   * eases after that point (a camera on a crane, not on the curve), so no kink in the way shakes it.
   */
  const CHASE_OPEN = 0.45;
  const chase = (lag: number, rise: number, fov: number): Shot => {
    const want = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3(), on = new THREE.Vector3();
    let last = -1;
    return steadied((out: Pose, u: number, seconds: number) => {
      flight.at(Math.max(0, flown - lag / length), want); want.y += rise + CHASE_OPEN * Math.max(0, 1 - seconds);
      const fresh = last < 0 || seconds < last, dt = fresh ? 0 : seconds - last;
      last = seconds;
      on.set(thief.x, ground(thief.x, thief.z) + thief.lift + 1.15, thief.z);
      if (fresh) { eye.copy(want); look.copy(on); }
      eye.lerp(want, 1 - Math.exp(-dt * 6.5));
      look.lerp(on, 1 - Math.exp(-dt * 11));
      out.x = eye.x; out.y = eye.y; out.z = eye.z; out.tx = look.x; out.ty = look.y; out.tz = look.z;
      lens(out, lerp(fov, fov * 0.94, u));
    }, 6, 1.9);
  };
  /**
   * Its claw at a light it siphons, `amount` 0..1 of the way out. (`reach` stretches only its right arm: a light on its
   * left is clawed with the arms flung wider instead, or the right arm lunged while the left hand clawed. Oct 14 2026.)
   */
  const clawAt = (amount: number): void => {
    const right = claw.side === 'right';
    thief.left = amount > 0 && !right ? 'claw' : 'rest';
    thief.right = amount > 0 && right ? 'claw' : 'rest';
    thief.reach = right ? 0.55 * amount : 0;
    thief.spread = 0.25 + (right ? 0.35 : 0.6) * amount;
  };
  const tickSweepLights = (dt: number): void => {
    // Active claw reach toward nearby lights being siphoned, and rib-cage glow surge on absorption.
    claw.timer = Math.max(0, claw.timer - dt);
    clawAt(claw.timer > 0 ? Math.sin(clamp(claw.timer / 0.42, 0, 1) * Math.PI) : 0);
    heartPulse = Math.max(0, heartPulse - dt * 2.2);
    thief.heart = 1 + heartPulse * 0.65;
    // Tick homing flame streams into the Snuffer's live moving chest.
    const [cx, cy, cz] = chest();
    for (let s = siphons.length - 1; s >= 0; s--) {
      const item = siphons[s];
      item.age += dt;
      effects?.stolenStream(item.x, item.y, item.z, cx, cy, cz, clamp(item.age / item.span, 0, 1));
      if (item.age >= item.span) {
        effects?.absorbLight(cx, cy, cz);
        heartPulse = 1;
        siphons.splice(s, 1);
      }
    }
    // Whatever light it passes, it takes: each home's windows and porch, each lantern, the Well House.
    // Measure distance to the actual lit window (`windowOf(i)`) so lights aren't triggered prematurely through back walls.
    for (const [i, home] of world.homes.entries()) {
      if (home.stolen) continue;
      const [wx, wy, wz] = windowOf(i);
      const triggerR = i === houses.length ? 8.2 : 6.8;
      if ((thief.x - wx) ** 2 + (thief.z - wz) ** 2 > triggerR * triggerR && (thief.x - home.x) ** 2 + (thief.z - home.z) ** 2 > 6.8 * 6.8) continue;
      steal(wx, wy, wz, 0.75, true); world.stealHome(i);
      if (i === houses.length && !tolled) {
        tolled = true;
        sfx?.play('toll', { volume: 0.85, rate: 0.9 });
        kit.view.shake(0.16);
        effects?.feathers(wx, wy + 1.2, wz);
      }
    }
    for (const lantern of world.lanterns.list) {
      if (!lantern.lit || lantern.beacon || (thief.x - lantern.x) ** 2 + (thief.z - lantern.z) ** 2 > 6.5 * 6.5) continue;
      steal(lantern.x, ground(lantern.x, lantern.z) + 1.75, lantern.z, 0.65, true); stage.lantern(lantern.id, false);
    }
    if (world.wellHouseLit) {
      const [px, pz] = local(WELL_HOUSE, 0, 2.6);
      if ((thief.x - px) ** 2 + (thief.z - pz) ** 2 < 7.2 * 7.2) {
        steal(px, ground(px, pz) + 1.8, pz, 0.75, true); world.lightWellHouse(false);
      }
    }
  };
  let sweepClock = -1;
  seq.cue({ at: sweep, length: sweepTime, start: () => {
    Object.assign(thief, { shown: true, fly: 1, heart: 1, smoke: 1, eyes: 1, scale: SWEEP_SCALE, lean: 0.48, roll: 0, reach: 0, grip: 0, stare: 0, talk: 0, laugh: 0, squash: 0,
      right: 'rest', left: 'rest', grin: 0.9, brow: -0.65, wink: 0, wide: 0.25, spread: 0.25 });
    sfx?.play('swoop', { volume: 0.85, rate: 0.88 });
    sweepClock = -1;
    siphons.length = 0; claw.timer = 0; heartPulse = 0;
    // (Pip hid its flame so well it went out: dark among the others now, until it peeks out after the title.)
    if (o.littlest) stage.snuff(o.littlest);
    // In Shot 1, as he sweeps out of Old Jack's yard, tear the flames from the sleeping windowsill Wicks.
    o.sillSleepers.forEach((wick, idx) => {
      if (!wick.lit) return;
      seq.cue({ at: sweep + 0.14 + idx * 0.16, start: () => {
        if (!wick.lit) return;
        steal(wick.x, ground(wick.x, wick.z) + wick.lift + 0.35, wick.z, 0.45, true);
        stage.snuff(wick);
      } });
    });
  }, tick: (_u, t) => {
    const u = along(t), before = flown, cut = sweepClock < 0 || Math.abs(u - before) * length > 4;
    const dt = sweepClock < 0 ? 0 : Math.max(0, t - sweepClock);
    sweepClock = t; flown = u;
    if (cut) sfx?.playAt('swoop', thief.x, thief.z, { volume: 0.55, rate: 0.82 + Math.random() * 0.18, minGap: 0.35 });
    const ahead = 3 / length;
    flight.at(u, flightPoint); flight.at(u + ahead, flightAhead);
    // Soar higher as he sweeps past the Chapel's stained-glass window and belfry.
    const chapelDist = (u - chapelCall) * length;
    const chapelArc = 2.2 * Math.exp(-((chapelDist / 9.5) ** 2));
    thief.x = flightPoint.x; thief.z = flightPoint.z;
    thief.lift = Math.max(0.75, flightPoint.y - ground(flightPoint.x, flightPoint.z) + chapelArc);
    // Its heading, bank, and forward pitch ease after the way's and land at once on a cut.
    const heading = Math.atan2(flightAhead.x - flightPoint.x, flightAhead.z - flightPoint.z);
    flight.at(u + ahead * 3, flightTurn);
    const turnRate = angleDelta(heading, Math.atan2(flightTurn.x - flightAhead.x, flightTurn.z - flightAhead.z));
    const bank = clamp(-turnRate * 1.75, -0.52, 0.52);
    const climb = clamp((flightAhead.y - flightPoint.y) * 0.18, -0.15, 0.22);
    const targetLean = clamp(0.46 + Math.abs(bank) * 0.22 - climb, 0.28, 0.64);
    if (cut) { thief.heading = heading; thief.roll = bank; thief.lean = targetLean; }
    else {
      thief.heading += angleDelta(thief.heading, heading) * (1 - Math.exp(-dt * 7));
      thief.roll += (bank - thief.roll) * (1 - Math.exp(-dt * 4.5));
      thief.lean += (targetLean - thief.lean) * (1 - Math.exp(-dt * 5));
    }
    tickSweepLights(dt);
  }, end: () => {
    // (Whatever it missed goes dark too: a skipped scene lands with the woods black.)
    siphons.length = 0;
    for (const wick of o.sillSleepers) stage.snuff(wick);
    for (const [i] of world.homes.entries()) world.stealHome(i);
    for (const lantern of world.lanterns.list) if (!lantern.beacon) stage.lantern(lantern.id, false);
    world.lightWellHouse(false);
    thief.shown = false; thief.heart = 1; thief.reach = 0; thief.spread = 0;
  } });
  // 1. Off over Old Jack: sweeping low-to-high crane shot past Old Jack's darkened grin as the Snuffer rips the last
  // windowsill candle flames into his ribs and banks west to tear out Cottage 2's window light.
  seq.shot(sweep, passing(CALL.gardenHome) - sweep, steadied((out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = lerp(3.2, -2.4, e); out.y = hearthY + lerp(2.6, 5.2, e); out.z = lerp(38.2, 33.8, e);
    out.tx = thief.x; out.ty = ground(thief.x, thief.z) + thief.lift + 1.25; out.tz = thief.z;
    lens(out, lerp(0.92, 0.8, e));
  }, 5, 1.8));
  // 2. Close by the garden cottage's glowing window (`houses[1]`): the camera frames the warm window as the Snuffer
  // swoops in, claws the flame out in a living stream of golden motes, and pans after him down the lane toward Lantern 1.
  const byHome = windowOf(1), homeYaw = houses[1].yaw;
  const byEye = atW(byHome[0] + Math.sin(homeYaw) * 4.8 + Math.cos(homeYaw) * 3.2, byHome[2] + Math.cos(homeYaw) * 4.8 - Math.sin(homeYaw) * 3.2, 1.45);
  seq.shot(passing(CALL.gardenHome), passing(CALL.churchyard) - passing(CALL.gardenHome), steadied((out: Pose, u: number) => {
    const e = easeInOut(u), follow = smoothstep(0.2, 0.85, u) * 0.65;
    out.x = byEye[0] - Math.sin(homeYaw) * 0.6 * e; out.y = byEye[1] + 0.35 * e; out.z = byEye[2] - Math.cos(homeYaw) * 0.6 * e;
    out.tx = lerp(byHome[0], thief.x, follow);
    out.ty = lerp(byHome[1], ground(thief.x, thief.z) + thief.lift + 1.25, follow);
    out.tz = lerp(byHome[2], thief.z, follow);
    lens(out, lerp(0.76, 0.7, e));
  }, 5, 1.7));
  // 3. Into the churchyard on his tail: chasing low behind his billowing soot wake as Cottage 0, Cottage 6, and Lantern 5
  // are ripped out into his glowing rib-cage one after another.
  seq.shot(passing(CALL.churchyard), passing(CALL.chapelTower) - passing(CALL.churchyard), breathe(chase(6.2, 1.15, 0.9), 0.018));
  // 4. Soaring round the Chapel tower: as the Snuffer climbs past the high stained-glass window, the bell tolls, crow
  // feathers scatter, and the window's light streams into his chest.
  const chapelWindow = windowOf(houses.length);
  const chapelEye = atW(chapelSpot.x + 11.5, chapelSpot.z + 8.5, 1.35);
  seq.shot(passing(CALL.chapelTower), passing(CALL.wellHouse) - passing(CALL.chapelTower), steadied((out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = chapelEye[0] - 1.2 * e; out.y = chapelEye[1] + 0.6 * e; out.z = chapelEye[2] - 0.8 * e;
    const thiefY = ground(thief.x, thief.z) + thief.lift + 1.3;
    out.tx = lerp(chapelWindow[0], thief.x, 0.72);
    out.ty = lerp(thiefY, chapelWindow[1] + 0.4, 0.42);
    out.tz = lerp(chapelWindow[2], thief.z, 0.72);
    lens(out, lerp(0.92, 0.86, e));
  }, 5, 1.7));
  // 5. By the Old Well terrace: watching the Snuffer swoop low across the Well House porch, ripping its light out into
  // his ribs before banking north toward the woods.
  const [wellPorchX, wellPorchZ] = local(WELL_HOUSE, 0, 2.6);
  const wellPorch: Vec = [wellPorchX, ground(wellPorchX, wellPorchZ) + 1.8, wellPorchZ];
  const wellEye = atW(WELL_HOUSE.x - 1.4, WELL_HOUSE.z + 10.8, 1.55);
  seq.shot(passing(CALL.wellHouse), passing(CALL.northWoods) - passing(CALL.wellHouse), steadied((out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = wellEye[0] + 0.8 * e; out.y = wellEye[1] + 0.35 * e; out.z = wellEye[2] - 1.1 * e;
    out.tx = lerp(thief.x, wellPorch[0], 0.38);
    out.ty = lerp(ground(thief.x, thief.z) + thief.lift + 1.35, wellPorch[1], 0.38);
    out.tz = lerp(thief.z, wellPorch[2], 0.38);
    lens(out, lerp(0.86, 0.8, e));
  }, 5, 1.7));
  // 6. On his tail up the north forest lane into the Hollow: low under the oak crowns as he snatches the last lane lights
  // and vanishes into the dark trees.
  seq.shot(passing(CALL.northWoods), sweep + sweepTime - passing(CALL.northWoods), breathe(chase(7.2, 1.35, 0.86), 0.018));
  o.at = sweep + sweepTime;
  // Back in the black yard: one toll more, and amber eyes open between the trees.
  seq.cue({ at: o.at + 0.6, start: () => { sfx?.play('toll', { volume: 0.75, rate: 0.85 }); kit.view.shake(0.2); grade.to(LOOKS.dread, 1.6); bgm?.play('watch'); } });
  // (Oct 12 2026 review: its legs were lost in the dark; eyes read there. From by Old Jack's dark cheek, looking off
  // into the trees at the clearing's edge: a pair of cold eyes opens, then the others, pair by pair; a blink; gone.)
  const watcher = actors.watcher, lurkY = ground(LURK[0], LURK[1]) + 1.55;
  seq.cue({ at: o.at + 1.3, length: 3.6, start: () => {
    Object.assign(watcher, { shown: true, x: LURK[0], y: lurkY, z: LURK[1], heading: Math.atan2(HEARTH[0] - LURK[0], HEARTH[2] + 3 - LURK[1]), open: 0, blink: 0, size: 1.5 });
    sfx?.playAt('chitter', LURK[0], LURK[1], { volume: 0.55, rate: 0.85 });
  }, tick: u => { watcher.open = smoothstep(0, 0.5, u) * (1 - smoothstep(0.86, 1, u)); watcher.blink = bump(u, 0.62, 0.7); },
  end: () => { watcher.shown = false; watcher.open = 0; } });
  seq.cue({ at: o.at + 3.1, start: () => sfx?.playAt('click', LURK[0], LURK[1], { volume: 0.4, rate: 0.7 }) });
  seq.shot(o.at, 5.4, breathe(track([[-0.9, hearthY + 1.25, 34.4], [-1.5, hearthY + 1.18, 34.0]], [[LURK[0], lurkY - 0.1, LURK[1]], [LURK[0], lurkY, LURK[1]]], [0.6, 0.52], easeInOut, { focus: [9.6, 9.2] }), 0.01));
  o.at += 5.4;
}

/** 7. "Stay by Old Jack": Granny goes after the light. Returns her verse's timing. */
function grannyGoes(o: Opening): Verse {
  const { kit, seq, actors, ground, hearthY, verse } = o;
  const { stage, grade, sfx, ambience, narrator } = kit;

  // 7. "Stay by Old Jack": Granny has come down to the little Keeper with her lantern. She bends to them, pats the
  // hood, looks up the dark lane, and sets off after the light, slowly, then faster; at the gate of the dark she
  // glances back once. The Keeper watches her go. Far up the lane her lantern gutters and goes out.
  const stay = verse('intro.stay', o.at, 13.5, 0.3, 0.4, 'cold');
  const rows = narrator.rows('intro.stay'), keeperAt: readonly [number, number] = [2.4, 36.4], beside: readonly [number, number] = [3.55, 37.3];
  const toward = (from: readonly [number, number], to: readonly [number, number]): number => Math.atan2(to[0] - from[0], to[1] - from[1]);
  const setOff = stay.start + (rows[2] ?? 6) - 0.6, glance = stay.start + (rows[3] ?? 9) + 0.2;
  seq.cue({ at: o.at, start: () => {
    grade.to(LOOKS.tonight, 2); ambience?.setTension(0.2);
    stage.place(keeperAt[0], keeperAt[1], toward(keeperAt, beside));
    Object.assign(actors.granny, { shown: true, x: beside[0], z: beside[1], heading: toward(beside, keeperAt), box: 0, offer: 0, stoop: 0.15, stick: true, look: 0, lantern: 1 });
    stage.keeperWatch(actors.granny);
  } });
  // She bends to the child and pats the hood.
  // (Her eyes on theirs as she bends, her free mitten patting the hood: Oct 12 2026, the reach alone did not read.)
  const keeperHead = { x: keeperAt[0], y: ground(keeperAt[0], keeperAt[1]) + 0.92, z: keeperAt[1] };
  seq.cue({ at: o.at + 0.3, length: 2.6, start: () => { actors.granny.gaze = keeperHead; },
    tick: u => { const g = actors.granny; g.stoop = 0.15 + 0.4 * Math.sin(Math.min(1, u * 1.6) * Math.PI / 2) * (1 - smoothstep(0.75, 1, u)); g.pat = bump(u, 0.25, 0.8); },
    end: () => { actors.granny.pat = 0; actors.granny.gaze = null; } });
  // 'It has taken the Heart': she straightens and turns to the lane.
  seq.cue({ at: stay.start + (rows[1] ?? 3) - 0.2, length: 0.9, tick: u => { actors.granny.heading = lerp(toward(beside, keeperAt), toward(beside, [2.4, 26.4]), easeInOut(u)); actors.granny.stoop = 0.15 * (1 - u); } });
  // (Wide round the candles at Old Jack's roots: Oct 10 2026, Ricardo saw her walk straight through them.)
  seq.cue({ at: setOff, start: () => {
    stage.grannyWalk([[4.6, 34.9], [6.1, 31.0], [5.7, 26.6], [3.2, 22.9], [1.0, 20.2], [-0.6, 15], [-2.4, 6], [-2.4, -2]], 1.2);
    stage.faceToward(1.2, 22);
  } });
  // At the edge of the dark she glances back over her shoulder, once.
  seq.cue({ at: glance, length: 1.9, tick: u => { actors.granny.look = 2.1 * bump(u, 0, 1); }, end: () => { actors.granny.look = 0; } });
  // Over the little Keeper's shoulder, up at her face as she bends to them; then, cut on her turn to the lane, the two
  // of them from before her, her face lit by her lantern. (Side on, the imported Granny's deep hood hid her face, and
  // it showed her back once she turned; framed in shot-lab.py, intro-fix-moments.json and intro-fix3-moments.json.
  // Heights over the ground where they stand: Old Jack's hollow lies lower than her spot.)
  const kEye: Vec = [2.59, ground(keeperAt[0], keeperAt[1]) + 0.92, 36.57], gEye: Vec = [3.33, ground(beside[0], beside[1]) + 1.33, 37.15];
  const turned = stay.start + (rows[1] ?? 3) + 0.3, twoShot: Vec = [(kEye[0] + gEye[0]) / 2, (kEye[1] + gEye[1]) / 2, (kEye[2] + gEye[2]) / 2];
  // (Further round beside the little Keeper than behind them, so their hood is a sliver at the frame's edge, not a third
  // of it: Oct 12 2026 review.)
  seq.shot(o.at, turned - o.at, breathe(track([[kEye[0] - 1.45, kEye[1] + 0.42, kEye[2] + 0.42], [kEye[0] - 1.38, kEye[1] + 0.42, kEye[2] + 0.4]],
    [[gEye[0], gEye[1] - 0.1, gEye[2]], [gEye[0], gEye[1] - 0.14, gEye[2]]], [0.7, 0.66], easeOut), 0.015));
  seq.shot(turned, setOff + 0.4 - turned, breathe(track([[twoShot[0] + 2.6, twoShot[1] + 0.2, twoShot[2] - 2.2], [twoShot[0] + 2.35, twoShot[1] + 0.22, twoShot[2] - 1.95]],
    [[twoShot[0], twoShot[1] + 0.05, twoShot[2]], [twoShot[0], twoShot[1] + 0.05, twoShot[2]]], [0.66, 0.62], easeOut), 0.02));
  // From beside the little Keeper: she walks away past Old Jack's cheek and up the lane (their hood kept out of it).
  seq.shot(setOff + 0.4, stay.end - 2.8 - setOff - 0.4, (out: Pose, u: number) => {
    // (Far enough back that she is whole as she passes it: from 1.7 m it framed her waist.)
    const e = easeInOut(u), g = actors.granny, x = lerp(5.6, 5.3, e), z = lerp(39.6, 39.2, e);
    out.x = x; out.y = ground(x, z) + lerp(1.35, 1.4, e); out.z = z;
    out.tx = g.x; out.ty = ground(g.x, g.z) + 1.05; out.tz = g.z; lens(out, lerp(0.62, 0.55, e));
  });
  // The Keeper's face as she goes, the box held close.
  seq.shot(stay.end - 2.8, 2.4, breathe(track([[4.8, hearthY + 0.8, 31.6], [4.6, hearthY + 0.8, 31.9]], [[2.4, hearthY + 0.85, 36.4], [2.4, hearthY + 0.85, 36.4]], [0.56, 0.54], easeOut, { focus: [5.0, 4.7] }), 0.015));
  // After her up the lane, from behind and off Old Jack's shoulder (the lane runs behind him from the Keeper's spot, so
  // he filled any lens from there): her lantern gutters and goes out, leaving her dark; the line stays unfinished.
  // (Her way now swings wide round the candles at his roots, close past the old long lens from the east: it framed her
  // waist. Framed in shot-lab.py, intro-fix-moments.json.)
  seq.shot(stay.end - 0.4, 2.3, (out: Pose, u: number) => {
    const g = actors.granny, x = lerp(7.2, 7.1, u), z = lerp(33.8, 33.7, u);
    out.x = x; out.y = ground(x, z) + lerp(2.2, 2.25, u); out.z = z;
    out.tx = g.x; out.ty = ground(g.x, g.z) + 0.9; out.tz = g.z; lens(out, lerp(0.45, 0.43, u));
  });
  seq.cue({ at: stay.end + 0.1, length: 1.3, tick: u => { actors.granny.lantern = Math.max(0, (1 - u) * (0.85 + 0.15 * Math.sin(u * 38)) * (u > 0.55 ? (u < 0.62 ? 0.2 : 1) : 1)); },
    end: () => { actors.granny.lantern = 0; } });
  seq.cue({ at: stay.end + 0.9, start: () => { const g = actors.granny; stage.grannyWalk([[g.x, g.z]], 0.1); sfx?.playAt('snuff', g.x, g.z, { volume: 0.5, rate: 0.8 }); } });
  // And the thorns close behind her: the thief's briars grow up across every lane, shutting her in up there.
  seq.cue({ at: stay.end + 1.1, start: () => { stage.thornwood(true); sfx?.play('crackle', { volume: 0.35, rate: 0.55 }); } });
  return stay;
}

/** The little Keeper decides, alone in the dark yard. */
function keeperDecides(o: Opening, stay: Verse, keeperNow: { x: number; z: number }): void {
  const { kit, tonight, seq, ground, fade } = o;
  const { world, stage, grade, bgm, ambience } = kit;
  // The little Keeper decides (Oct 12 2026 review: for three minutes they only watched). Alone in the dark yard, they
  // shrink (the dark they were afraid of), look down at the box in their hands, take a breath, nod, hold it out, and
  // take one step up the lane after her. Then the slow fade (Oct 10 2026, Ricardo: no "cartoony circular transition").
  const decide = stay.end + 1.9, lookDown = { x: 0, y: 0, z: 0 }, upLane = { x: 1.0, y: 0, z: 20.2 };
  seq.cue({ at: decide - 0.1, start: () => stage.keeperAct('worry') });
  seq.cue({ at: decide + 1.4, start: () => {
    stage.keeperAt(keeperNow);
    const dx = upLane.x - keeperNow.x, dz = upLane.z - keeperNow.z, d = Math.hypot(dx, dz) || 1;
    Object.assign(lookDown, { x: keeperNow.x + dx / d * 0.3, y: ground(keeperNow.x, keeperNow.z) + 0.3, z: keeperNow.z + dz / d * 0.3 });
    stage.keeperWatch(lookDown);
  } });
  seq.cue({ at: decide + 2.3, start: () => { upLane.y = ground(upLane.x, upLane.z) + 1.4; stage.keeperWatch(upLane); stage.keeperAct('resolve'); } });
  seq.cue({ at: decide + 3.7, start: () => {
    stage.keeperAt(keeperNow);
    const dx = upLane.x - keeperNow.x, dz = upLane.z - keeperNow.z, d = Math.hypot(dx, dz) || 1;
    stage.walk([[keeperNow.x + dx / d * 0.5, keeperNow.z + dz / d * 0.5]], 0.5);
  } });
  // (Low before them, up the lane side, their face toward us and the dark they are about to walk into: a slow push in.)
  seq.shot(decide - 0.2, 5.4, (out: Pose, u: number) => {
    stage.keeperAt(keeperNow);
    const ky = ground(keeperNow.x, keeperNow.z), dx = upLane.x - keeperNow.x, dz = upLane.z - keeperNow.z, d = Math.hypot(dx, dz) || 1, e = easeInOut(u);
    const ahead = lerp(2.2, 1.75, e), side = 0.36;
    out.x = keeperNow.x + dx / d * ahead + dz / d * side; out.z = keeperNow.z + dz / d * ahead - dx / d * side; out.y = ky + lerp(0.62, 0.68, e);
    out.tx = keeperNow.x; out.ty = ky + 0.8; out.tz = keeperNow.z; lens(out, lerp(0.64, 0.58, e)); out.focus = ahead;
  });
  seq.cue({ at: decide + 3.9, start: () => fade.to(1, 1.6) });
  o.at = decide + 5.7;

  // ---- The yard tonight (behind black): the title, then Pip's flicker in Old Jack's roots ----
  seq.cue({ at: o.at, start: () => {
    stage.reset();
    world.crew.clear();
    const now = tonight();
    o.pip = now.pip;
    stage.place(now.to[0], now.to[1], o.pip ? Math.atan2(o.pip.x - now.to[0], o.pip.z - now.to[1]) : Math.PI);
    grade.cut(LOOKS.tonight);
    ambience?.setTension(0); ambience?.setLevel(0.7);
    // (Black from the iris to the fade under the title.)
    fade.cut(1);
    bgm?.play('dusk');
  } });
}

/** The title burns in, and the yard fades up on Pip's flicker. */
function titleBurns(o: Opening): void {
  const { kit, seq, ground, fade } = o;
  const { stage, grade, cinema, sfx, effects } = kit;
  // The title burns in (Oct 12 2026, Ricardo: "make the logo appear with fire… and that fire then ends up in the little
  // fire on the logo"): a fire front closes over the new logo onto the candle on its L, whose flame catches (`LogoBurn`).
  // It holds; then wordmark, flame and kicker go out together, and only then does the yard fade up on Pip's flicker in
  // Old Jack's roots (Oct 13 2026, Ricardo: the flame and the kicker lingered over the yard).
  const titled = o.at + 0.3, burnt = titled + TITLE.burn, faded = burnt + TITLE.hold;
  seq.cue({ at: titled, length: TITLE.burn, start: () => sfx?.play('crackle', { volume: 0.45, rate: 0.7 }), tick: (u, t) => cinema?.setLogoBurn(u * BURN_END, t), end: () => cinema?.setLogoBurn(BURN_END, 0) });
  seq.cue({ at: titled + TITLE.burn * BURN_FLAME / BURN_END, start: () => sfx?.play('relight', { volume: 0.55 }) });
  seq.cue({ at: faded, start: () => cinema?.setLogo('off') });
  seq.cue({ at: faded + TITLE.out, start: () => fade.to(0, 1.8) });
  const peekAt = faded + TITLE.out + 1.4 - o.at;
  seq.cue({ at: o.at + peekAt, start: () => { if (o.pip) { stage.perform(o.pip, 'peek'); sfx?.playAt('chirp', o.pip.x, o.pip.z, { volume: 0.55, rate: 1.05 }); } } });
  const spark = { x: 0, y: 0, z: 0 }, keeper = { x: 0, z: 0 };
  seq.shot(o.at, peekAt + 2.0, (out: Pose, _u: number, seconds: number) => {
    // From well behind the little Keeper's shoulder (sharp, at the frame's side), on past them and down to the little
    // flame in Old Jack's roots as it peeks out (a close shot past a hood blurred across the lens read badly).
    stage.keeperAt(keeper);
    const target = o.pip ?? { x: keeper.x, z: keeper.z - 4 };
    spark.x = target.x; spark.z = target.z; spark.y = ground(target.x, target.z);
    const ky = ground(keeper.x, keeper.z), dx = spark.x - keeper.x, dz = spark.z - keeper.z, d = Math.max(0.5, Math.sqrt(dx * dx + dz * dz)), fx = dx / d, fz = dz / d;
    const e = easeInOut(Math.min(1, Math.max(0, seconds - (peekAt - 2.4)) / 4.3));
    // Along the way from the Keeper to the flame: from 2.6 m behind them to 0.95 m short of it, from 1.4 m to the side
    // to almost square on, from shoulder height down to the flame's.
    const along = lerp(-2.6, d - 0.95, e), side = lerp(1.4, 0.12, e), up = lerp(ky + 1.05, spark.y + 0.3, e) + Math.sin(e * Math.PI) * 0.15;
    out.x = keeper.x + fx * along - fz * side; out.z = keeper.z + fz * along + fx * side; out.y = up;
    out.tx = lerp(keeper.x + fx * 1.5, spark.x, Math.min(1, e * 1.3)); out.tz = lerp(keeper.z + fz * 1.5, spark.z, Math.min(1, e * 1.3)); out.ty = lerp(ky + 0.7, spark.y + 0.32, Math.min(1, e * 1.3));
    lens(out, lerp(0.8, 0.6, e));
  });
  seq.cue({ at: o.at + peekAt, start: () => grade.to(grade.base, 2) });
  o.at += peekAt + 2.0;

  seq.cue({ at: o.at, start: () => { grade.release(); cinema?.setLogo('off'); fade.cut(0); effects?.clear(); } });
}

/** A verse's timing (`Opening.verse`). */
type Verse = ReturnType<Opening['verse']>;
