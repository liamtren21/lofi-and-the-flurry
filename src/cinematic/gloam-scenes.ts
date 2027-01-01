import { graded, say, type SceneKit } from './cutscene.js';
import { LOOKS } from './grade.js';
import { Sequence } from './sequence.js';
import { breathe, easeInOut, easeOut, lens, steadied, track, type Pose, type Vec } from './shot.js';
import { lerp, smoothstep } from '../util/math.js';
import { fightSpot } from '../gloam/gloam.js';
import { local, WELL_HOUSE } from './places.js';

/** Where the Gloam is met: it steps in to (x, z) out of the dark at (backX, backZ), along a line the lens can see down. */
interface MeetingSpot { x: number; z: number; backX: number; backZ: number }

/** The line Granny names it with (said in the scene, so the night's alarm for its arrival is spent). */
/**
 * A ground point (x, z) moved `along` the way (ux, uz) and `across` it (positive to its right): where these scenes'
 * lenses stand, measured from the little Keeper, a door or the spider along the line between two of them.
 */
const offset = (x: number, z: number, ux: number, uz: number, along: number, across = 0): [number, number] => [x + ux * along + uz * across, z + uz * along - ux * across];

const MEETING_LINE = 'hint.gloam.arrive';

/**
 * The first time the Gloam comes (late in the second hour; until then only its brood has been seen): the night holds
 * still, its spiderlings run home to it out of the crew's light, eight eyes open in the dark beyond, and it steps into
 * the rim of the light, rears over the little Keeper and Granny names it; then it sinks back into the dark to hunt. The
 * Keeper and the crew start and watch it. Skipped, it lands back in the dark (`Stage.settle`), where its hunt begins.
 */
export function gloamMeeting(kit: SceneKit, spot: MeetingSpot): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'gloam-meeting' }), { world, stage, sfx, view, narrator } = kit, map = world.map, keeper = world.keeper;
  const kx = keeper.x, kz = keeper.z;
  const length = Math.sqrt((spot.x - kx) ** 2 + (spot.z - kz) ** 2) || 1;
  // Along the line to it (u), and across it to the right (p).
  const ux = (spot.x - kx) / length, uz = (spot.z - kz) / length;
  const toward = Math.atan2(kx - spot.x, kz - spot.z);
  const at = (along: number, across: number, up: number): Vec => {
    const [x, z] = offset(kx, kz, ux, uz, along, across);
    return [x, map.ground(x, z) + up, z];
  };
  const back = [spot.backX, map.ground(spot.backX, spot.backZ) + 1.3, spot.backZ] as const;
  // It sets off at `walkIn` at 3 m/s and rears as it reaches the rim of the light.
  const walkIn = 2.0, reaches = walkIn + Math.sqrt((spot.backX - spot.x) ** 2 + (spot.backZ - spot.z) ** 2) / 3.0;
  const lineAt = 2.3, rows = narrator.rows(MEETING_LINE), named = lineAt + (rows[1] ?? 3.4), end = say(seq, kit, lineAt, MEETING_LINE, 'cold') + 0.9;
  const retreat = Math.max(named + 1.6, reaches + 1.4);
  graded(seq, kit);
  // Its brood runs home to it while the night stands still.
  seq.each(dt => world.brood.stepHoming(dt));

  seq.cue({ at: 0, start: () => {
    kit.grade.to(LOOKS.dread, 1.4);
    stage.gloam(spot.backX, spot.backZ, toward, 'watch');
    world.brood.recall(spot.backX, spot.backZ);
    stage.keeperWatch({ x: spot.backX, z: spot.backZ });
    stage.keeperAct('worry');
    for (const wick of world.crew.followers) if ((wick.x - kx) ** 2 + (wick.z - kz) ** 2 < 100) stage.perform(wick, 'startle', 0.15 + wick.seed * 0.6);
    if (!seq.skipping) sfx?.playAt('hiss', spot.backX, spot.backZ, { volume: 0.45, rate: 0.8 });
  } });
  // Eight eyes open in the dark.
  seq.cue({ at: 1.3, start: () => {
    stage.gloamEyes('windup');
    if (!seq.skipping) { sfx?.playAt('chitter', spot.backX, spot.backZ, { volume: 0.8 }); view.shake(0.06); }
  } });
  // Into the rim of the light.
  seq.cue({ at: walkIn, start: () => { stage.gloamEyes('stalk'); stage.gloamWalk([[spot.x, spot.z]], 3.0); stage.keeperWatch({ x: spot.x, z: spot.z }); } });
  seq.cue({ at: reaches, start: () => {
    stage.gloamRears(1); stage.gloamEyes('windup'); stage.keeperAct('gasp');
    if (!seq.skipping) { sfx?.playAt('hiss', spot.x, spot.z, { volume: 0.9, rate: 0.95 }); sfx?.playAt('chitter', spot.x, spot.z, { volume: 0.7 }); view.shake(0.14); }
  } });
  // Named, it sinks down and slips back into the dark: the hunt begins.
  seq.cue({ at: retreat, start: () => {
    stage.gloamRears(0); stage.gloamEyes('prowl'); stage.gloamWalk([[spot.backX, spot.backZ]], 2.4);
    stage.keeperWatch({ x: spot.backX, z: spot.backZ }); stage.keeperAct('resolve');
  } });
  seq.cue({ at: end, start: () => { stage.keeperWatch(null); stage.gloamEyes('watch'); } });

  // 1. From where the play camera was, in over the Keeper's shoulder, the long lens on the dark where the eyes open.
  const camera = view.camera.position, from: Vec = [camera.x, camera.y, camera.z];
  const shoulder = clear(kit, [at(-2.4, 0.8, 1.55), at(-2.4, -0.8, 1.55), at(-1.6, 0, 1.9), at(-3.0, 1.4, 1.7), at(-3.0, -1.4, 1.7)], back) ?? from;
  seq.shot(0, walkIn + 0.6, breathe(track([from, shoulder], [at(length * 0.8, 0, 1.0), back], [0.9, 0.7], easeOut), 0.03));
  // (Oct 13 2026 review: the little Keeper and the crew were never in the meeting, so nothing showed how big it is or
  // what it does to them.) As it rears: their face, from out toward it, eyes wide.
  const kEyes: Vec = [kx, map.ground(kx, kz) + 0.88, kz];
  const face = clear(kit, [at(1.9, 0.55, 0.92), at(1.9, -0.55, 0.92), at(1.5, 0, 1.0)], kEyes);
  if (face) seq.shot(reaches, named - reaches, breathe(track([face, [face[0] - ux * 0.15, face[1], face[2] - uz * 0.15]], [kEyes, [kEyes[0], kEyes[1] + 0.03, kEyes[2]]], [0.6, 0.57], easeOut), 0.01));
  // 2. From the side, as it comes on into the light.
  const into = [spot.x, 0, spot.z] as const;
  // (Down a ladder of lenses, nearer the crew each step, so the cut always changes the view: Oct 13 2026, the shot audit
  // found the fallback reusing the first shot's lens, a jump cut.)
  const side = clear(kit, [at(length * 0.45, 6.5, 2.2), at(length * 0.45, -6.5, 2.2), at(length * 0.3, 4.5, 1.8), at(length * 0.3, -4.5, 1.8),
    at(length * 0.2, 3, 1.1), at(length * 0.2, -3, 1.1), at(0.5, 1.6, 0.55), at(0.5, -1.6, 0.55)], back, into);
  const sideEnd = face ? reaches : named;
  seq.shot(walkIn + 0.6, sideEnd - walkIn - 0.6, side ? following(kit, side, 1.6, side[1] - map.ground(side[0], side[2]) < 0.8 ? 0.9 : 0.85)
    : breathe(track([at(length - low0(length), 1.6, 0.9)], [at(length - 1.3, 0, 1.6)], [0.9, 0.9], easeOut), 0.02));
  // 3. As it is named: from low behind the crew, the little Keeper and the Wicks small in the light below, the whole of
  // it reared up over them at the rim of the dark.
  const low = low0(length);
  const rim: Vec = [spot.x, map.ground(spot.x, spot.z) + 2, spot.z];
  const scale = clear(kit, [at(-3.3, 1.7, 0.65), at(-3.3, -1.7, 0.65), at(-2.6, 2.3, 0.8), at(-2.6, -2.3, 0.8)], rim);
  // (Where the woods behind them are too close for it, low and a little aside, the whole of it reared as it is named. A
  // side-on two-shot was tried and dropped: the clearance test sees trunks, not houses, and one stood across it.)
  seq.shot(named, retreat + 0.6 - named, scale
    ? breathe(track([scale, [scale[0] - ux * 0.3, scale[1] - 0.05, scale[2] - uz * 0.3]], [at(length * 0.72, 0, 2.3), at(length * 0.72, 0, 2.5)], [0.95, 0.9], easeInOut), 0.02)
    : breathe(track([at(length - low, 1.6, 0.9), at(length - low + 0.7, 1.3, 0.85)], [at(length - 1.3, 0, 1.9), at(length - 1.3, 0, 2.15)], [0.88, 0.8], easeInOut), 0.02));
  // 4. Back over the Keeper's shoulder as it goes, its eyes the last of it in the dark.
  // (A cut, not a half-second blend: across metres the blend read as a whip. Not the first shot's lens again either.)
  const after = clear(kit, [at(-3.2, -0.9, 2.1), at(-3.2, 0.9, 2.1), at(-2.2, 0, 2.4), at(-3.6, 1.6, 2.2), at(-3.6, -1.6, 2.2)].filter(eye => Math.hypot(eye[0] - shoulder[0], eye[2] - shoulder[2]) > 1.2), back) ?? from;
  seq.shot(retreat + 0.6, Math.max(1.2, end - retreat - 0.6), following(kit, after, 1.1, 0.88));
  return seq;
}

/** How far from the Gloam the low reared shot stands, when the meeting's line is `length` long. */
const low0 = (length: number): number => Math.min(7.5, length - 1.5);

/**
 * The first of `eyes` that stands clear (nothing standing within 1.4 m) and sees `target` (and `also`) past nothing tall,
 * with room round the line of sight (Oct 13 2026: a trunk half a metre off the line beside the lens filled a third of
 * the frame).
 */
function clear(kit: SceneKit, eyes: readonly Vec[], target: Vec, also?: Vec): Vec | null {
  const map = kit.world.map;
  for (const eye of eyes) {
    if (!map.isClear(eye[0], eye[2], 1.4) || !map.lineClear(eye[0], eye[2], target[0], target[2], 0.95)) continue;
    if (!also || map.lineClear(eye[0], eye[2], also[0], also[2], 0.5)) return eye;
  }
  return null;
}

/** A still lens at `eye` that keeps the Gloam in frame, `up` metres over its feet, at field of view `fov`. */
function following(kit: SceneKit, eye: Vec, up: number, fov: number): (out: Pose, u: number, seconds: number) => void {
  const { world } = kit, gloam = world.gloam;
  // (Eased after it like a camera operator would: its bursts and freezes jerked a look that rode it exactly.)
  return breathe(steadied((out: Pose, u: number) => {
    out.x = eye[0]; out.y = eye[1]; out.z = eye[2];
    out.tx = gloam.x; out.ty = world.map.ground(gloam.x, gloam.z) + up + gloam.rear * 0.6; out.tz = gloam.z;
    lens(out, lerp(fov, fov * 0.94, easeInOut(u)));
  }, 4, 1.8), 0.03);
}

/** Granny's words as the Gloam's fight begins and as it ends. */
const LAIR_LINE = 'story.gloam.lair', BEATEN_LINE = 'story.gloam.beaten';

/** Where the Gloam waits unseen behind Granny's Well House, the corner it creeps round, and the webbed doorway it rears before. */
interface Entrance { from: readonly [number, number]; corner: readonly [number, number]; door: readonly [number, number] }

/**
 * Its way into its lair: on the ground from behind Granny's webbed-up Well House (`WELL_HOUSE`), creeping round the
 * cottage's eastern eaves to the front of her webbed door (`door`), never across a roof (walking across a roof eave
 * jumped its height by several metres and made it float in mid-air).
 */
function lairEntrance(): Entrance {
  return {
    from: local(WELL_HOUSE, 2.8, -3.4),
    corner: local(WELL_HOUSE, 4.1, 0.3),
    door: local(WELL_HOUSE, 0.9, 3.8),
  };
}

/**
 * The Gloam's lair (its fight at the Old Well, `GloamBattle`): the night holds still as the little Keeper steps into the
 * clearing; legs come creeping round the corner from behind Granny's webbed-up Well House, the Gloam steps before her
 * webbed door and rears up there as Granny names it, then stalks across the clearing to its fight spot, rears and
 * screeches with a burst of dust, and the thief's thorns burst up round the clearing behind the crew, shutting them in
 * with it. Granny, through the box, tells how to beat it. Skipped, it lands where it stands for the fight (`Stage.settle`),
 * thorns up.
 */
export function gloamLair(kit: SceneKit, ring: { x: number; z: number; radius: number }): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'gloam-lair' }), { world, stage, sfx, view, bgm, effects } = kit, map = world.map, keeper = world.keeper, gloam = world.gloam;
  const kx = keeper.x, kz = keeper.z;
  // Across the ring from the Keeper with nothing tall between them, where its fight starts it (`fightSpot`).
  const spot = fightSpot(map, ring, kx, kz), gx = spot.x, gz = spot.z, gy = map.ground(gx, gz);
  const dx = gx - kx, dz = gz - kz, length = Math.sqrt(dx * dx + dz * dz) || 1, ux = dx / length, uz = dz / length;
  const toward = Math.atan2(kx - gx, kz - gz);
  const way = lairEntrance(), [fx, fz] = way.from, [cx0, cz0] = way.corner, [ox, oz] = way.door;
  // Its beats: creeping out from behind the Well House, rearing before Granny's webbed door, stalking into the clearing, at its spot.
  const crest = 3.6, descend = 5.6, arrive = 9.4, thorns = 10.6, settle = 13.0;
  const end = Math.max(14.5, say(seq, kit, 0.6, LAIR_LINE, 'cold') + 0.8);
  graded(seq, kit);
  seq.cue({ at: 0, start: () => {
    kit.grade.to(LOOKS.dread, 1.2); bgm?.play('stalk');
    stage.gloam(fx, fz, Math.atan2(cx0 - fx, cz0 - fz), 'stalk'); gloam.air = 0;
    stage.keeperWatch({ x: ox, z: oz, y: map.ground(ox, oz) + 1.1 }); stage.keeperAct('worry');
    for (const wick of world.crew.followers) stage.perform(wick, 'startle', 0.4 + wick.seed * 0.8);
    if (!seq.skipping) sfx?.playAt('chitter', ox, oz, { volume: 0.7, rate: 0.75 });
  } });
  // Creeping out from behind Granny's Well House around its corner to the webbed doorway on the ground.
  const emergeDist = Math.hypot(cx0 - fx, cz0 - fz) + Math.hypot(ox - cx0, oz - cz0);
  seq.cue({ at: 0.25, start: () => stage.gloamWalk([[cx0, cz0], [ox, oz]], emergeDist / (crest - 0.25)) });
  // Before the webbed cottage door: it rears, its eyes flare, a hiss and a puff of dust.
  seq.cue({ at: crest + 0.1, start: () => {
    stage.gloamRears(0.75); stage.gloamEyes('windup'); stage.keeperAct('gasp');
    if (!seq.skipping) {
      effects?.dust(ox, map.ground(ox, oz) + 0.1, oz, 1.4);
      sfx?.playAt('hiss', ox, oz, { volume: 0.85, rate: 0.7 }); sfx?.playAt('chitter', ox, oz, { volume: 0.9 });
    }
  } });
  // Across the clearing from the cottage door to its fight spot, quick and low on the ground.
  seq.cue({ at: descend, start: () => {
    stage.gloamRears(0); stage.gloamEyes('stalk');
    stage.gloamWalk([[gx, gz]], Math.hypot(gx - ox, gz - oz) / (arrive - descend));
    stage.keeperWatch({ x: gx, z: gz, y: gy + 1.4 });
    if (!seq.skipping) { effects?.dust(ox, map.ground(ox, oz) + 0.1, oz, 1.6); sfx?.playAt('step', ox, oz, { volume: 0.55, rate: 0.75 }); }
  } });
  // At its spot: it turns on the Keeper, rears and screeches; smoke puffs billow out and the thorns burst up round the clearing.
  seq.cue({ at: arrive, length: 0.6, tick: u => { gloam.heading = lerp(gloam.heading, toward, u); } });
  seq.cue({ at: arrive + 0.2, start: () => {
    stage.gloamRears(1); stage.gloamEyes('windup'); stage.keeperAct('jolt');
    if (seq.skipping) return;
    view.shake(0.5); effects?.gloamSmash(gx, gy + 0.1, gz, 1.25);
    sfx?.playAt('shriek', gx, gz, { volume: 0.55, rate: 0.85 }); sfx?.playAt('chitter', gx, gz, { volume: 0.9 });
  } });
  seq.cue({ at: thorns, start: () => { world.holdArena(ring); if (!seq.skipping) { sfx?.play('crackle', { volume: 0.6, rate: 0.5 }); sfx?.play('stinger', { volume: 0.45, rate: 0.8 }); } } });
  seq.cue({ at: settle, start: () => { stage.gloamRears(0); stage.gloamEyes('watch'); stage.keeperAct('resolve'); } });
  seq.cue({ at: end - 0.3, start: () => { stage.keeperWatch(null); gloam.air = 0; } });

  const at = (x: number, z: number, up: number): Vec => [x, map.ground(x, z) + up, z];
  /** Its body on the ground, with its rear added. */
  const body = (up: number): number => map.ground(gloam.x, gloam.z) + up + gloam.rear * 0.6;
  const pick = (lenses: [number, number][], up: number, target: Vec): Vec => {
    const eyes = lenses.map(([x, z]) => at(x, z, up));
    return clear(kit, eyes, target) ?? eyes[0];
  };
  const doorTarget: Vec = [ox, map.ground(ox, oz) + 0.9, oz];
  const hx = ox - kx, hz = oz - kz, hl = Math.sqrt(hx * hx + hz * hz) || 1, hux = hx / hl, huz = hz / hl;
  // 1. Over the Keeper's shoulder toward Granny's webbed-up Well House as legs creep round its corner onto the porch.
  const back = pick([offset(kx, kz, hux, huz, -2.2, -0.8), offset(kx, kz, hux, huz, -2.2, 0.8), offset(kx, kz, hux, huz, -1.6)], 1.4, doorTarget);
  seq.shot(0, crest - 0.2, breathe((out: Pose, u: number) => {
    out.x = back[0]; out.y = back[1]; out.z = back[2];
    out.tx = lerp(cx0, ox, easeInOut(u)); out.tz = lerp(cz0, oz, easeInOut(u)); out.ty = doorTarget[1] + lerp(0.1, 0.45, easeInOut(u));
    lens(out, lerp(0.52, 0.46, easeInOut(u)));
  }, 0.015));
  // 2. Low in the clearing, looking toward Granny's webbed doorway as the Gloam rears before it and Granny names it.
  const under = pick([offset(ox, oz, hux, huz, -6.2, 1.8), offset(ox, oz, hux, huz, -6.2, -1.8), offset(kx, kz, hux, huz, 4.2)], 1.0, doorTarget);
  seq.shot(crest - 0.2, descend + 0.6 - crest + 0.2, breathe(steadied((out: Pose, u: number) => {
    out.x = under[0]; out.y = under[1]; out.z = under[2];
    out.tx = gloam.x; out.tz = gloam.z; out.ty = body(0.95);
    lens(out, lerp(0.62, 0.56, easeOut(u)));
  }, 4, 1.8), 0.02));
  // 3. From the side as it stalks across the clearing from the cottage to its fight spot, the lens panning with it.
  const cx = (ox + gx) / 2, cz = (oz + gz) / 2, sx = gx - ox, sz = gz - oz, sl = Math.sqrt(sx * sx + sz * sz) || 1;
  const vx = sx / sl, vz = sz / sl, side = pick([offset(cx, cz, vx, vz, 0, 7), offset(cx, cz, vx, vz, 0, -7), offset(cx, cz, vx, vz, 0, 5)], 2.2, at(cx, cz, 1));
  seq.shot(descend + 0.6, arrive - 1.0 - descend - 0.6, breathe(steadied((out: Pose, u: number) => {
    out.x = side[0]; out.y = side[1]; out.z = side[2];
    out.tx = gloam.x; out.tz = gloam.z; out.ty = body(1.0);
    lens(out, lerp(0.92, 0.86, u));
  }, 4, 1.8), 0.02));
  // 4. Over the little Keeper and the crew as it comes on, turns on them, rears and screeches.
  const over = pick([offset(kx, kz, ux, uz, -2.2, 0.76), offset(kx, kz, ux, uz, -2.2, -0.76), offset(kx, kz, ux, uz, -1.6)], 1.9, at(gx, gz, 1));
  seq.shot(arrive - 1.0, thorns + 0.15 - arrive + 1.0, breathe(steadied((out: Pose, u: number) => {
    out.x = over[0]; out.y = over[1]; out.z = over[2];
    // (Its whole rear in frame: aimed at its body's foot, the screech went out of the top.)
    out.tx = gloam.x; out.tz = gloam.z; out.ty = body(1.35);
    lens(out, lerp(0.8, 0.74, easeOut(u)));
  }, 4, 1.8), 0.03));
  // 5. Craning up behind the little Keeper as the thorns burst up all round: the Keeper and the crew below, the spider
  // across the ring, the thorns rising behind it.
  const crane = pick([offset(kx, kz, ux, uz, -4, -1.5), offset(kx, kz, ux, uz, -4, 1.5), offset(kx, kz, ux, uz, -2.5)], 0, at(gx, gz, 1));
  // (Aimed a little nearer the crew than the middle, wide: the little Keeper had dropped below the frame.)
  const mx = lerp(kx, gx, 0.3), mz = lerp(kz, gz, 0.3), my = map.ground(mx, mz) + 0.3;
  seq.shot(thorns + 0.15, settle - thorns - 0.15, (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = crane[0]; out.z = crane[2]; out.y = crane[1] + lerp(2.5, 3.8, e);
    out.tx = mx; out.tz = mz; out.ty = my;
    lens(out, 1.08);
  });
  // 6. The little Keeper's face, set, the spider soft behind them.
  const front = at(...offset(kx, kz, ux, uz, 2.4, 0.8), 0.75);
  seq.shot(settle, end - settle, breathe(track([front, [front[0] - ux * 0.3, front[1], front[2] - uz * 0.3]], [at(kx, kz, 0.75), at(kx, kz, 0.8)], [0.62, 0.58], easeInOut, { focus: [2.5, 2.4] }), 0.012));
  return seq;
}

/**
 * The Gloam beaten: it shrieks and burns, curls its legs in and shrivels away to ash and embers, the thorns round the
 * clearing wither, its brood is gone with it, and Granny, through the box, cries that the web is off her door.
 */
export function gloamDefeat(kit: SceneKit): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'gloam-defeat' }), { world, stage, sfx, view, effects } = kit, map = world.map, gloam = world.gloam, keeper = world.keeper;
  const gx = gloam.x, gz = gloam.z, gy = map.ground(gx, gz);
  const lineAt = 3.2, end = Math.max(8.5, say(seq, kit, lineAt, BEATEN_LINE) + 0.8);
  graded(seq, kit);
  seq.cue({ at: 0, start: () => {
    kit.grade.to(LOOKS.blaze, 0.8);
    gloam.burning = 1; gloam.rear = 1;
    if (!seq.skipping) { sfx?.playAt('shriek', gx, gz, { volume: 0.7, rate: 0.7 }); view.shake(0.4); }
    stage.keeperWatch({ x: gx, z: gz, y: gy + 1 });
  } });
  // It burns away from the legs in, embers and ash peeling off it.
  seq.cue({ at: 0.7, length: 2.8, tick: u => {
    gloam.wither = smoothstep(0, 1, u); gloam.burning = 1; gloam.rear = Math.max(0, 1 - u * 1.5);
    if (!seq.skipping && Math.random() < 0.6) effects?.ash(gx + (Math.random() - 0.5) * 2.5, gy + 1 + Math.random() * 1.2, gz + (Math.random() - 0.5) * 2.5, 1.2);
  }, end: () => { gloam.wither = 1; } });
  seq.cue({ at: 2.2, start: () => { world.holdArena(null); if (!seq.skipping) sfx?.play('crackle', { volume: 0.5, rate: 0.7 }); } });
  seq.cue({ at: 3.0, start: () => {
    stage.keeperAct('cheer');
    for (const wick of world.crew.followers) stage.perform(wick, 'cheer', wick.seed * 0.6);
  } });
  seq.cue({ at: end - 0.3, start: () => stage.keeperWatch(null) });
  const kx = keeper.x, kz = keeper.z, dx = gx - kx, dz = gz - kz, length = Math.sqrt(dx * dx + dz * dz) || 1, ux = dx / length, uz = dz / length;
  const at = (x: number, z: number, up: number): Vec => [x, map.ground(x, z) + up, z];
  // (Oct 13 2026 review: the first lens was among its legs, burning spots filling the frame; the second stood in the
  // hedge at the ring's edge, seven seconds of blurred leaves. Now:) 1. The whole of it, from out across the clearing,
  // rearing in its flames and shrivelling down.
  const wholes = [offset(gx, gz, ux, uz, -9, 3), offset(gx, gz, ux, uz, -9, -3), offset(gx, gz, ux, uz, 0, 8.5), offset(gx, gz, ux, uz, 0, -8.5)].map(([x, z]) => at(x, z, 2.2));
  const whole = clear(kit, wholes, at(gx, gz, 1.2)) ?? wholes[0];
  seq.shot(0, 3.4, breathe(track([whole, [whole[0] - ux * 0.5, whole[1] - 0.3, whole[2] - uz * 0.5]], [at(gx, gz, 1.9), at(gx, gz, 0.7)], [0.88, 0.84], easeInOut), 0.03));
  // 2. From where it burned, low: the little Keeper and the crew cheering, its last embers drifting up between us.
  // (Up over the Wicks crowded round them: from their height the candles stood across the little Keeper's face.)
  const cheers = [offset(kx, kz, ux, uz, 3.4, 0.9), offset(kx, kz, ux, uz, 3.4, -0.9), offset(kx, kz, ux, uz, 2.6, 1.6), offset(kx, kz, ux, uz, 2.6, -1.6)]
    .map(([x, z]) => at(x, z, 1.3));
  const cheer = clear(kit, cheers, at(kx, kz, 0.7)) ?? cheers[0];
  seq.shot(3.4, end - 3.4, breathe(track([cheer, [cheer[0] + ux * 0.35, cheer[1] + 0.06, cheer[2] + uz * 0.35]], [at(kx, kz, 0.72), at(kx, kz, 0.78)], [0.8, 0.74], easeOut, { focus: [3.5, 3.85] }), 0.015));
  return seq;
}
