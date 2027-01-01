import { SNUFFER } from '../config.js';
import type { SnufferBoss } from '../snuffer/snuffer-boss.js';
import { angleDelta, lerp, smoothstep } from '../util/math.js';
import { graded, nearestHeading, say, type SceneKit } from './cutscene.js';
import { LOOKS } from './grade.js';
import { HALLOW, LOOM } from './places.js';
import type { ForestMap } from '../world/forest-map.js';
import { Sequence } from './sequence.js';
import { breathe, easeInOut, easeOut, lens, steadied, track, type Pose, type Vec } from './shot.js';
import { snufferInTheHollow } from './story-scenes.js';
import { SNUFFER_TAKEN } from './actors.js';

/** Camera positions in front of the spirit, regardless of which side the Keeper approached from. */
function framing(x: number, y: number, z: number, heading: number): (side: number, forward: number, up: number) => Vec {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return (side, forward, up) => [x + side * cos + forward * sin, y + up, z - side * sin + forward * cos];
}

/**
 * Which way to stand a close lens from the Snuffer (out to about 5 m): under open sky inside the Hallow-fire's clearing
 * (no trunk within 3 m, its crown over the lens), clear of the fire (its glow and near blur wash a frame beige), as near
 * as that allows to the way toward the little Keeper (`toward`).
 */
function lensHeading(map: ForestMap, x: number, z: number, toward: number): number {
  return nearestHeading(toward, 8, a => {
    const lx = x + Math.sin(a) * 5, lz = z + Math.cos(a) * 5, fire = Math.hypot(lx - HALLOW.x, lz - HALLOW.z);
    // (Both of the shots' lenses stand a little either side of that line.)
    return fire >= 2.8 && fire <= 11 && map.isClear(lx, lz, 3.4)
      && map.isClear(x + Math.sin(a + 0.35) * 5, z + Math.cos(a + 0.35) * 5, 3) && map.isClear(x + Math.sin(a - 0.35) * 5, z + Math.cos(a - 0.35) * 5, 3);
  });
}

/**
 * Its arrival (Oct 14 2026, Ricardo: "only then when we light the pit, the snuffer should arrive on the zone to fight
 * us"; it used to loom behind the cold fire all hour): seconds of it, a shriek far up in the dark, then the thief
 * spiralling down out of the night sky over the Hollow, smoke trailing and the stolen heart beating in its ribs, to
 * settle behind the fire. It stays inside the clearing (the spiral is never wider than `radius` round its spot), and
 * the lens watches from low under open sky beside where it lands, off to the side of the fire, looking up.
 */
const ARRIVE = { length: 2.7, height: 17, radius: 6.5, turns: 1.15 } as const;

/** Arrives out of the dark, then a confrontation of its own: the stolen heart, the threat, the fight. Skips land the same battle pose. */
export function snufferWakes(kit: SceneKit): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'snuffer-wakes' }), { world, stage, narrator, sfx, bgm, view } = kit;
  const s = stage.actors.snuffer, k = world.keeper, y = world.map.ground(LOOM.x, LOOM.z);
  const heading = Math.atan2(k.x - LOOM.x, k.z - LOOM.z), at = framing(LOOM.x, y, LOOM.z, heading);
  const line = 'snuffer.challenge', a = ARRIVE.length, start = a + 0.85, rows = narrator.rows(line);
  const second = start + rows[1], heart = start + rows[2], threat = start + rows[3];
  const end = say(seq, kit, start, line, 'cold');
  graded(seq, kit);
  // Out of the sky beyond the fire (the far side from the little Keeper), round and down onto its spot.
  const from = heading + Math.PI, kGround = world.map.ground(k.x, k.z);
  const descend = (u: number): void => {
    const e = easeOut(u), r = ARRIVE.radius * (1 - e) * (1 - e), angle = from + ARRIVE.turns * Math.PI * 2 * e;
    s.x = LOOM.x + Math.sin(angle) * r; s.z = LOOM.z + Math.cos(angle) * r;
    s.lift = ARRIVE.height * Math.pow(1 - e, 1.6);
    // Leaning into the dive along its way round, turning to face the Keeper as it settles.
    const along = angle + Math.PI / 2, settle = smoothstep(0.55, 1, u);
    s.heading = along + angleDelta(along, heading) * settle;
    s.lean = 0.5 * (1 - settle) + 0.12 * settle; s.roll = 0.25 * (1 - settle);
  };
  seq.cue({ at: 0, length: a, start: () => {
    Object.assign(s, SNUFFER_TAKEN, { shown: true, spread: 0.55, tilt: 0, eyes: 1.5, smoke: 1.7, burn: 0,
      fire: 0, ash: 0, heart: 1.3, scale: 1.4, talk: 0, grin: 0.6, brow: -1, wink: 0, wide: 0, shut: 0, stare: 0,
      squash: 0, shake: 0, laugh: 0, right: 'claw', left: 'claw' });
    descend(0);
    kit.grade.to(LOOKS.dread, 1.4); bgm?.play('ember');
    if (!seq.skipping) sfx?.playAt('shriek', s.x, s.z, { volume: 0.7, rate: 0.55 });
  }, tick: u => descend(u), end: () => descend(1) });
  seq.cue({ at: 0.45, start: () => {
    stage.keeperAct('gasp'); stage.keeperWatch({ x: LOOM.x, z: LOOM.z, y: y + 4 });
    for (const wick of world.crew.followers) stage.perform(wick, 'startle', 0.2 + wick.seed * 0.5);
    if (!seq.skipping) sfx?.playAt('swoop', LOOM.x, LOOM.z, { volume: 0.8, rate: 0.6 });
  } });
  seq.cue({ at: a, start: () => {
    snufferInTheHollow(stage); s.heading = heading; stage.keeperWatch(null);
    if (!seq.skipping) { sfx?.play('stinger', { volume: 0.8 }); view.shake(0.2); }
  } });
  // (Low under open sky beside where it lands, off to the side of the fire (`lensHeading`), looking up at it coming down
  // out of the dark and following it in: from behind the little Keeper the fire stood in the middle of the frame and
  // the thief was a speck behind it. Oct 14 2026 capture.)
  const back = Math.atan2(k.x - LOOM.x, k.z - LOOM.z), side = lensHeading(world.map, LOOM.x, LOOM.z, back + Math.PI / 2);
  const eye: Vec = [LOOM.x + Math.sin(side) * 6.8, y + 1.1, LOOM.z + Math.cos(side) * 6.8];
  seq.shot(0, a, steadied((out: Pose) => {
    out.x = eye[0]; out.y = eye[1]; out.z = eye[2];
    out.tx = s.x; out.ty = world.map.ground(s.x, s.z) + s.lift + 2.4; out.tz = s.z;
    lens(out, 1.1);
  }, 4, 1.6));
  seq.cue({ at: a + 0.1, length: 1.6, tick: u => {
    const e = easeOut(u); s.eyes = 1 + e * 0.65; s.lift = e * 0.3; s.smoke = 1 + e * 0.5;
    s.wide = e * 0.5; s.brow = -e; s.grin = e; s.spread = 0.15 + e * 0.4;
  } });
  seq.cue({ at: start, length: end - start, tick: (_u, t) => { s.talk = narrator.mouth(line, t); s.stare = 0.9; }, end: () => { s.talk = 0; } });
  seq.cue({ at: second, start: () => { s.right = 'point'; s.aim = { x: k.x, y: world.map.ground(k.x, k.z) + 0.6, z: k.z }; } });
  seq.cue({ at: heart, length: Math.max(1, threat - heart), start: () => { s.right = 'claw'; s.left = 'raise'; s.aim = null; }, tick: u => {
    const e = easeInOut(u); s.scale = lerp(1.4, SNUFFER.scale, e); s.lift = 0.3 + Math.sin(u * Math.PI) * 0.4;
    s.heart = 1 + Math.sin(u * Math.PI) * 0.7; s.smoke = 1.5 + Math.sin(u * Math.PI) * 0.4;
  }, end: () => { s.scale = SNUFFER.scale; s.heart = 1; } });
  seq.cue({ at: threat, length: end - threat, start: () => { s.left = 'claw'; sfx?.playAt('suck', LOOM.x, LOOM.z, { volume: 0.55, rate: 0.65 }); }, tick: u => {
    s.lean = lerp(0.05, 0.3, easeOut(u)); s.lift = lerp(0.3, 0, u); s.spread = 0.65; s.brow = -1;
  } });
  seq.cue({ at: end + 0.45, start: () => {
    Object.assign(s, { lift: 0, scale: SNUFFER.scale, swoon: 0, bend: 0, twist: 0, downed: 0, talk: 0, stare: 0, lean: 0.08, roll: 0,
      right: 'rest', left: 'rest', aim: null, spread: 0.2, smoke: 1, wide: 0, eyes: 1, brow: -0.5, grin: 0.5 });
  } });
  // (Oct 13 2026 review: it woke in a still wide, its face small. Now close on it as its eyes catch and it rises, then
  // back to the whole of it in the fire's light as it speaks; off to the side of the fire, as below.)
  // (Its face is 4.3 m up as it swells in the fire: aimed lower, the close shot framed its ribs.)
  const near = at(1.7, 2.4, 4.05), wide = at(2.8, 7.4, 1.4), nearLook = at(0, 0, 4.35), wideLook = at(0, 0, 3.45);
  seq.shot(a, second - a, breathe((out: Pose, _u: number, t: number) => {
    const e = easeInOut(Math.max(0, Math.min(1, (t - 1.7) / Math.max(0.5, second - a - 2.2))));
    out.x = lerp(near[0], wide[0], e); out.y = lerp(near[1], wide[1], e); out.z = lerp(near[2], wide[2], e);
    out.tx = lerp(nearLook[0], wideLook[0], e); out.ty = lerp(nearLook[1], wideLook[1], e); out.tz = lerp(nearLook[2], wideLook[2], e);
    lens(out, lerp(0.52, 0.92, e));
  }, 0.02));
  // "And you've brought me your candles": the little Keeper and the crew, small, startled, from beside them (the fire
  // to the side of the lens), before it goes on.
  const toIt = Math.atan2(LOOM.x - k.x, LOOM.z - k.z);
  const crewEye: Vec = [k.x + Math.sin(toIt) * 1.7 + Math.cos(toIt) * 1.5, kGround + 0.8, k.z + Math.cos(toIt) * 1.7 - Math.sin(toIt) * 1.5];
  seq.cue({ at: second + 0.1, start: () => { stage.keeperAct('worry'); for (const wick of world.crew.followers) stage.perform(wick, 'startle', wick.seed * 0.4); } });
  seq.shot(second, 2.2, breathe(track([crewEye, [crewEye[0], crewEye[1] + 0.05, crewEye[2]]], [[k.x, kGround + 0.65, k.z], [k.x, kGround + 0.68, k.z]], [0.72, 0.68], easeOut), 0.012));
  // (The Hallow-fire burns 4.2 m before it: the lenses keep off to the side of it. Over it, its glow and the near blur of
  // its flames washed two shots beige.)
  seq.shot(second + 2.2, heart - second - 2.2, breathe(track([at(3.4, 2.6, 3.4), at(3.0, 2.3, 3.6)], [at(0, 0, 3.9), at(0, 0, 3.95)], [0.8, 0.76], easeInOut), 0.02));
  // (It swells half again as big over this shot: the lens stands back and rises with its chest, the heart in its ribs.)
  seq.shot(heart, threat - heart, breathe(track([at(2.8, 6.4, 3.5), at(2.4, 5.8, 4.3)], [at(0, 0, 4.3), at(0, 0, 5.1)], [0.95, 0.9], easeInOut), 0.03));
  seq.shot(threat, end + 0.45 - threat, breathe(track([at(-3.4, 6.8, 1.4), at(-2.8, 6.0, 1.6)], [at(0, 0, 4.6), at(0, 0, 4.7)], [0.95, 0.9], easeOut), 0.025));
  // The fight's own view to hand back from: low behind the little Keeper and the crew, the Snuffer towering over its
  // fire (Oct 14 2026: from the last close shot the hand-back swung the lens 12 m back past the flames, the thief out of
  // the frame and the fire filling it, as play began).
  const settle = end + 0.45, ox = Math.sin(back), oz = Math.cos(back);
  const over: Vec = [k.x + ox * 5.2 + oz * 1.1, kGround + 1.8, k.z + oz * 5.2 - ox * 1.1];
  seq.shot(settle, 1.5, breathe(track([over, [over[0] - ox * 0.4, over[1] - 0.15, over[2] - oz * 0.4]],
    [[LOOM.x, y + 3.4, LOOM.z], [LOOM.x, y + 3.2, LOOM.z]], [0.98, 0.95], easeOut), 0.015));
  return seq;
}


/** One short challenge per burned third. The crew is released before this scene, and play resumes immediately after. */
export function snufferPhase(kit: SceneKit, boss: SnufferBoss): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'snuffer-phase' }), { stage, world, narrator, view, sfx } = kit, s = stage.actors.snuffer;
  const y = world.map.ground(boss.x, boss.z), heading = Math.atan2(world.keeper.x - boss.x, world.keeper.z - boss.z);
  const at = framing(boss.x, y, boss.z, lensHeading(world.map, boss.x, boss.z, heading)), wideAt = framing(boss.x, y, boss.z, heading), line = boss.phase === 1 ? 'snuffer.phase.1' : 'snuffer.phase.2';
  const end = say(seq, kit, 0.3, line, 'cold'), startLift = boss.lift, final = boss.phase === 2;
  // (The pull-back starts a little sooner and takes its time: in under a second it raced out at 30 m/s.)
  const emphasis = 0.3 + narrator.rows(line)[1], pullBack = end - 1.5;
  graded(seq, kit);
  seq.cue({ at: 0, start: () => {
    Object.assign(s, SNUFFER_TAKEN, { x: boss.x, z: boss.z, heading, scale: SNUFFER.scale, lean: -0.15, roll: 0,
      right: final ? 'rest' : 'shush', left: 'rest',
      grin: -0.4, brow: -1, wide: 0.3, fire: 0.8, smoke: 0.3, stare: 1, squash: 0, shake: 0.15, laugh: 0, tilt: 0 });
    kit.grade.to(LOOKS.dread, 0.5);
    if (!seq.skipping) { view.shake(0.15); sfx?.playAt('suck', boss.x, boss.z, { volume: 0.5, rate: 0.65 }); }
  } });
  seq.cue({ at: 0, length: end, tick: (u, t) => {
    const reveal = easeInOut((t - emphasis + 0.45) / 1.1), settle = easeInOut((t - pullBack) / 0.8);
    s.talk = narrator.mouth(line, t - 0.3); s.fire = 0.8 * (1 - easeOut(u)); s.smoke = 0.3 + easeInOut(u) * 1.1;
    s.lift = lerp(startLift, 0, easeOut(t / 0.9)) + (final ? reveal * 0.65 : Math.sin(u * Math.PI) * 0.25) * (1 - settle);
    s.eyes = lerp(1.2 + reveal * (final ? 0.8 : 0.35), 1, settle); s.heart = 1 + (final ? Math.sin(u * Math.PI) * 0.35 : 0);
    s.spread = lerp(final ? lerp(0.2, 0.85, reveal) : 0.3, 0.25, settle);
    s.lean = lerp(final ? lerp(0.3, -0.12, reveal) : lerp(-0.1, 0.2, reveal), -0.08, settle);
    s.roll = final ? -Math.sin(u * Math.PI) * 0.09 * (1 - settle) : 0; s.tilt = final ? 0 : (1 - reveal) * 0.2;
    s.stare = 1 - settle;
  } });
  seq.cue({ at: emphasis, start: () => {
    s.right = final ? 'open' : 'point'; s.left = final ? 'open' : 'steeple';
    s.grin = final ? -0.6 : 0.85;
    if (!seq.skipping) sfx?.playAt('suck', boss.x, boss.z, { volume: final ? 0.4 : 0.2, rate: 0.7 });
  } });
  seq.cue({ at: pullBack, start: () => { s.right = 'rest'; s.left = 'rest'; } });
  seq.cue({ at: end + 0.25, start: () => {
    Object.assign(s, { talk: 0, lift: 0, stare: 0, eyes: 1, heart: 1, fire: 0, smoke: 1, lean: -0.08, roll: 0, tilt: 0, right: 'rest', left: 'rest', shake: 0 });
  } });
  // (Oct 13 2026 review: 4.5 m up and 7.8 m out toward the Keeper, the lenses stood in the crowns at the arena's edge,
  // leaves across its face. Now under open sky inside the clearing (`lensHeading`), below the crowns, looking up at it.)
  // (Two clearly different framings, cut, not blended over 0.2 s: low and wide from its one side, then nearer and
  // higher from its other for the line's turn. Too alike, the cut between them read as a jump.)
  const out1 = 5.6, out2 = final ? 4.4 : 3.9;
  seq.shot(0, emphasis, breathe(track([at(2.4, out1, 2.4), at(2.0, out1 - 0.6, 2.7)],
    [at(0, 0, final ? 4.5 : 5.0), at(0, 0, 5.2)], [0.98, 0.94], easeOut), 0.02));
  seq.shot(emphasis, pullBack - emphasis, breathe(track([at(-1.3, out2, 3.4), at(-1.1, out2 - 0.3, 3.5)],
    [at(0, 0, final ? 5.9 : 5.4), at(0, 0, final ? 6.3 : 5.4)], [0.9, 0.86], easeOut), 0.02));
  // Re-establish both combatants while the last words finish; the follow camera continues from this wider view.
  const distance = Math.hypot(world.keeper.x - boss.x, world.keeper.z - boss.z);
  const height = Math.max(7.5, world.map.ground(world.keeper.x, world.keeper.z) - y + 6.5);
  seq.shot(pullBack, end + 0.25 - pullBack, track([wideAt(3, Math.max(12, distance + 8.5), height)],
    [wideAt(0, distance * 0.55, 3.3)], [1, 1]), end + 0.25 - pullBack);
  return seq;
}
