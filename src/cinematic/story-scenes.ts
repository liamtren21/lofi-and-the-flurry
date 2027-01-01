import { Sequence } from './sequence.js';
import { breathe, easeInOut, easeOut, lens, steadied, track, type Pose, type Vec } from './shot.js';
import { fader, graded, say, type SceneKit } from './cutscene.js';
import { LOOKS } from './grade.js';
import type { Wick } from '../crew/wick.js';
import type { Stage } from './stage.js';
import { COTTAGES } from '../world/props.js';
import { DOOR, HALLOW, HEART_HANG, HOME, LOOM, POST, SILL, STEP, WELL_HOUSE, levelled, lifted, local, sillLift } from './places.js';
import { lerp, smoothstep } from '../util/math.js';
import { SNUFFER_CHEST } from './snuffer-model.js';
import { HEART_AT, HEART_SCALE } from './actor-parts.js';
import { SNUFFER_TAKEN } from './actors.js';

/** Granny in the Well House doorway, the door lit behind her (from ten o'clock on, she stays there with her neighbours). */
// The cottage GLB includes the door and steps. Keep actors and lenses in the same local frame.
function porch(x:number,z:number){return local(WELL_HOUSE,x-.58,z+1.18);}
export function grannyAtWellHouse(stage: Stage): void {
  const step = porch(0, STEP), door = local(WELL_HOUSE, 0, DOOR), granny = stage.actors.granny;
  Object.assign(granny, { shown: true, x: step[0], z: step[1], heading: WELL_HOUSE.yaw, lantern: 0.75, stoop: 0 });
  Object.assign(granny.door, { shown: false, x: door[0], z: door[1], yaw: WELL_HOUSE.yaw, glow: 1 });
}

/** Dawn at home: Granny on her own doorstep, the door lit behind her, and Wicks asleep on her sills and her neighbour's. */
export function dawnAtHome(stage: Stage): void {
  const step = local(HOME, 0, STEP), door = local(HOME, 0, DOOR), map = stage.world.map;
  Object.assign(stage.actors.granny, { shown: true, x: step[0], z: step[1], heading: HOME.yaw, lantern: 0.3, stoop: 0.15 });
  Object.assign(stage.actors.granny.door, { shown: true, x: door[0], z: door[1], yaw: HOME.yaw, glow: 0.7 });
  for (const [spot, lx] of [[HOME, -SILL.x], [HOME, SILL.x], [COTTAGES[0], -SILL.x], [COTTAGES[0], SILL.x]] as const) {
    const [x, z] = local(spot, lx, SILL.z);
    stage.sleeper(x, z, sillLift(spot, (gx, gz) => map.ground(gx, gz), lx), spot.yaw);
  }
}

/** Nine Wicks asleep, curled at Old Jack's roots in the morning. */
export function sleepersAtJack(stage: Stage): void {
  const jack = stage.world.map.hearth;
  for (let i = 0; i < 9; i++) {
    const a = -1.1 + i * 0.28, r = 4.6 + (i % 2) * 0.7;
    stage.sleeper(jack.x + Math.sin(a) * r, jack.z + Math.cos(a) * r, 0, a + Math.PI);
  }
}

/** In the last hour the Snuffer looms (hovering, smoke rolling off it) behind the Hallow-fire, the Heart Lantern in its ribs. */
export function snufferInTheHollow(stage: Stage): void {
  Object.assign(stage.actors.snuffer, SNUFFER_TAKEN, { shown: true, x: LOOM.x, z: LOOM.z, heading: Math.atan2(HALLOW.x - LOOM.x, HALLOW.z + 20 - LOOM.z),
    lift: 0, lean: 0.12, roll: 0.05, spread: 0.15, tilt: -0.15, eyes: 1, smoke: 1, burn: 0, fire: 0, ash: 0, heart: 1, scale: 1.4 });
}

/**
 * The crew up the path behind the Keeper at (x, z). When ten o'clock opens at Granny's door the hour starts with every
 * Wick waiting at home round Old Jack (and the scene is about them crowding round her): then, with hardly anyone
 * following, every lit Wick standing about is set down in a loose crowd round `at` (each on open ground) and called
 * to follow, as the music box would. A Keeper who walked up with their crew keeps it as it is.
 */
function gatherCrew(world: SceneKit['world'], x: number, z: number, at: readonly [number, number]): void {
  const crew = world.crew, grid = world.grid;
  if (crew.followers.filter(wick => (wick.x - x) ** 2 + (wick.z - z) ** 2 < 64).length >= 3) return;
  let placed = 0;
  for (const wick of crew.wicks) {
    if (!wick.lit || (wick.state !== 'idle' && wick.state !== 'follow') || wick.puppet) continue;
    const angle = placed * 2.399963, radius = 0.45 + Math.sqrt(placed) * 0.38;
    placed++;
    const cell = grid.nearestOpen(at[0] + Math.cos(angle) * radius, at[1] + Math.sin(angle) * radius);
    if (cell < 0) continue;
    wick.x = wick.px = grid.centerX(cell) + (wick.seed - 0.5) * 0.2; wick.z = wick.pz = grid.centerZ(cell) + (wick.seed * 7 % 1 - 0.5) * 0.2;
    wick.vx = wick.vz = 0;
  }
  crew.ring(at[0], at[1], 0.6 + Math.sqrt(placed) * 0.38 + 1);
}

/**
 * Ten o'clock at the Well House: the door opens on Granny, alive, her neighbours behind her. She looks down at the Wicks
 * crowding round your feet ("Oh. They've taken to you."), tells you where the thief took the light, and stays to keep
 * them safe while you finish the work. `onFound` runs once she is found (even if the scene is skipped).
 *
 * Shot like a film scene (Oct 6 2026, Ricardo: the first cut showed her back and blurred hoods across her face): a
 * wide as the door opens, then cuts on the rows of her two verses (the take's own marks, `Narrator.rows`) between her
 * face and the Keeper's (each shot from beside the other, never past them), the crowd of flames, a two-shot as she
 * reaches down, the lit house, her look out toward the Hollow, and the Keeper turning to face the woods. The Keeper
 * stops a long step below her, their faces 0.7 m apart: stood under her chin (as the scene first had it), every angle
 * put one face behind the other or a hood across the lens. Every lens keeps to the house's left (one side of the line
 * between them) and is set over the ground under it.
 */
export function reunionScene(kit: SceneKit, onFound: () => void): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'reunion' }), { world, stage, sfx, bgm, narrator } = kit, map = world.map, actors = stage.actors;
  graded(seq, kit);
  seq.cue({at:.42,start:()=>{if(!seq.skipping)sfx?.detail('snow',.19,1.14);}});
  // A point in the Well House's frame (x across its front, z out of its door), `up` metres over the ground there.
  const at = (lx: number, lz: number, up: number): Vec => lifted(WELL_HOUSE, (x, z) => map.ground(x, z), lx-.58, lz+1.18, up);
  // Granny on her step; the Keeper comes up the path to stand a long step below her, a little to her left.
  const from = porch(0.8, 6), near = porch(0.3, 3.7), step = porch(0, STEP);
  // Their faces as they stand there (measured in the scene): hers as she looks down at the Keeper, the Keeper's in the
  // hood as they look up at her.

  // Where she looks when she speaks of the Hollow: most of the way round toward it (along the house front, into the woods).
  const outward = lerp(WELL_HOUSE.yaw, Math.atan2(HALLOW.x - step[0], HALLOW.z - step[1]), 0.6);
  const lineA = 2.6, rowsA = narrator.rows('story.reunion').map(row => lineA + row), endA = lineA + narrator.length('story.reunion');
  const lineB = endA + 0.8, rowsB = narrator.rows('story.reunion.where').map(row => lineB + row), endB = lineB + narrator.length('story.reunion.where');
  const length = endB + 1.8;
  // Cut a breath before each row; the first row's second sentence ("Every Wick in your crew.") cuts to the crowd.
  const crowd = lerp(rowsA[0], rowsA[1], 0.47);
  void narrator.preload(['story.reunion', 'story.reunion.where']);
  // The hour holds still while the story plays: the bell cannot strike over the reunion.
  let clockRan = false;
  seq.cue({ at: 0, start: () => {
    clockRan = world.clock.running; world.clock.running = false;
    kit.grade.to(LOOKS.tonight, 1);
    stage.place(from[0], from[1], WELL_HOUSE.yaw + Math.PI);
    gatherCrew(world, from[0], from[1], porch(0.6, 7.6));
    grannyAtWellHouse(stage);
    actors.granny.lantern = 0.4; actors.granny.door.glow = 0;
    bgm?.play(null);
    sfx?.playAt('relight', WELL_HOUSE.x, WELL_HOUSE.z, { volume: 0.6, rate: 0.7 });
  } });
  // The door swings open on the light inside, and the little Keeper hurries up the path to her.
  seq.cue({ at: 0.6, length: 1.4, tick: u => { actors.granny.door.glow = easeOut(u); actors.granny.lantern = 0.4 + u * 0.6; } });
  seq.cue({ at: 0.35, start: () => { stage.walk([[near[0], near[1]]], 0.8); stage.keeperWatch(actors.granny); } });
  say(seq, kit, lineA, 'story.reunion');
  seq.cue({ at: lineA - 0.8, start: () => { bgm?.play('dusk'); kit.grade.to(LOOKS.memory, 4); } });
  seq.cue({ at: lineA + 0.9, start: () => stage.keeperAct('cheer') });
  seq.cue({ at: crowd, start: () => { for (const wick of world.crew.followers.slice(0, 10)) stage.perform(wick, 'wave', wick.seed * 0.6); } });
  // She bends to the Keeper over the first verse (reaching down to them as she remembers the lanterns going out), and comes
  // half up again for its last line.
  const toKeeper = Math.atan2(near[0] - step[0], near[1] - step[1]);
  seq.cue({ at: crowd, length: rowsA[3] - crowd, tick: u => {
    const g = actors.granny, e = easeInOut(Math.min(1, u * 1.6));
    g.stoop = e * 0.9; g.heading = lerp(WELL_HOUSE.yaw, toKeeper, e * 0.7);
    g.offer = 0.62 * Math.sin(Math.min(1, Math.max(0, (u - 0.55) / 0.45)) * Math.PI);
  }, end: () => { actors.granny.offer = 0; } });
  seq.cue({ at: rowsA[3], length: 1.6, tick: u => { actors.granny.stoop = 0.9 - easeInOut(u) * 0.45; } });
  say(seq, kit, lineB, 'story.reunion.where');
  // Speaking of the thief she straightens and looks out toward the Hollow; then turns back down to the Keeper.
  seq.cue({ at: lineB - 0.2, start: () => kit.grade.to(LOOKS.cold, 2.5) });
  seq.cue({ at: lineB + 0.3, length: 1.7, tick: u => {
    const g = actors.granny, e = easeInOut(u);
    g.stoop = 0.45 * (1 - e); g.heading = lerp(lerp(WELL_HOUSE.yaw, toKeeper, 0.7), outward, e);
  } });
  // (She looks back down to the Keeper as her line about the light ends, in the close-up, so the next shot finds her
  // facing them: half turned, her lantern hangs across her face from the Keeper's side.)
  seq.cue({ at: rowsB[2] - 0.7, start: () => kit.grade.to(LOOKS.memory, 2) });
  seq.cue({ at: rowsB[2] - 0.6, length: 1.5, tick: u => {
    const g = actors.granny, e = easeInOut(u);
    g.stoop = 0.35 * e; g.heading = lerp(outward, toKeeper, e);
  } });
  // "You know just what to do": the Keeper turns from her to face the woods, the crowd round them.
  seq.cue({ at: rowsB[3] + 1.2, start: () => { stage.keeperWatch(null); stage.walk([[near[0] + Math.sin(WELL_HOUSE.yaw) * 0.7, near[1] + Math.cos(WELL_HOUSE.yaw) * 0.7]], 0.55); } });
  seq.cue({ at: length - 1.6, start: () => kit.grade.to(kit.grade.base, 1.4) });
  seq.cue({ at: length - 0.1, start: () => { stage.keeperWatch(null); onFound(); }, end: () => { actors.granny.heading = WELL_HOUSE.yaw; actors.granny.stoop = 0; actors.granny.offer = 0; } });
  seq.cue({ at: length, start: () => { if (clockRan) world.clock.running = true; } });

  // Keep both faces above the caption, even on the sloping snow at the porch.
  const doorY=map.ground(step[0],step[1]);
  const portrait=(side:number,forward:number,up:number):Vec=>{
    const [x,z]=porch(side,forward);
    return [x,Math.max(doorY+up,map.ground(x,z)+.85),z];
  };
  const face:Vec=[step[0],doorY+1.05,step[1]];
  const beats=[0,...rowsA,...rowsB,length];
  for(let i=0;i<beats.length-1;i++){
    const wide=i===0||i===4||i===8;
    const side=wide?-3.4:i%2?-2.55:-3.1;
    const z=wide?9.6:i%2?6.25:5.25;
    const height=wide?2.15:1.54;
    const aim=wide?portrait(.07,3.12,1.05):face;
    seq.shot(beats[i],beats[i+1]-beats[i],track(
      [portrait(side,z,height),portrait(side+.37,z-.38,height-.08)],
      [aim],[wide?.86:.8,wide?.83:.77],easeInOut,{blur:.24}));
  }
  return seq;
}

/** What the finale's parts share: its sequence and kit, where the Hollow and Old Jack stand, and the Heart's way home. */
interface Finale {
  readonly seq: Sequence;
  readonly kit: SceneKit;
  readonly hollowY: number;
  readonly jackY: number;
  /** The Heart Lantern on the move: its ground point and heading, for the carriers. */
  readonly lantern: { x: number; z: number; heading: number };
  /** Where the carriers keep their places round (`Stage.carry`). */
  readonly carry: () => { x: number; z: number; heading: number };
  /** Set the Heart down on the move at (x, z), heading that way. */
  readonly setLantern: (x: number, z: number, heading: number) => void;
  /** The Wicks carrying it now. */
  carriers: Wick[];
}

/**
 * The Hallow-fire catches: the Snuffer, caught in its light, flings up its arms and burns free of its smoke; its eyes go
 * out and the Heart Lantern drops from its ribs. The Wicks lift it and carry it home past every lamp you lit, Old Jack
 * swallows it and wakes wide, the lanterns answer down every lane, and the sun comes up on Wicks asleep on the sills,
 * the scarecrow's empty post in the corn and Granny at her door.
 */
export function finaleScene(kit: SceneKit): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'finale' }), map = kit.world.map, heart = kit.stage.actors.heart;
  graded(seq, kit);
  void kit.narrator.preload(['story.home', 'story.dawn', 'story.end']);
  const lantern: { x: number; z: number; heading: number } = { x: HALLOW.x, z: HALLOW.z + 2.6, heading: Math.PI };
  const f: Finale = { seq, kit, hollowY: map.ground(HALLOW.x, HALLOW.z), jackY: map.ground(0, 30), lantern, carriers: [], carry: () => lantern,
    setLantern: (x, z, heading) => {
      lantern.x = x; lantern.z = z; lantern.heading = heading;
      Object.assign(heart, { shown: true, x, y: map.ground(x, z) + 0.82, z, glow: 1 });
    } };
  burnToAsh(f);
  carryHome(f);
  goodnight(f, dawnAtHomeAgain(f, homeAtJack(f)));
  return seq;
}

/** 1-2. It burns to ash in the Hallow-fire and the Heart drops free. */
function burnToAsh(f: Finale): void {
  const { seq, kit, hollowY, lantern } = f, { world, stage, sfx, bgm, effects, view } = kit, map = world.map, actors = stage.actors;
  const s = actors.snuffer, heart = actors.heart;
  // 1. It burns: every scrap of it alight, arms flung up, rearing in the flames with a long shriek.
  seq.cue({ at: 0, start: () => {
    snufferInTheHollow(stage);
    s.fire = 1; s.burn = 1;
    kit.grade.to(LOOKS.blaze, 1.2);
    bgm?.play('watch');
    sfx?.play('beacon', { volume: 0.8, rate: 0.9 });
    sfx?.playAt('crackle', LOOM.x, LOOM.z, { volume: 1, rate: 0.5 });
    sfx?.playAt('shriek', LOOM.x, LOOM.z, { volume: 0.9, rate: 0.62 });
    view.shake(0.4);
  } });
  seq.cue({ at: 0.3, length: 1.6, tick: u => {
    // A crouch into itself first, then it flings its arms up (overshooting, shuddering back) and rears off the ground.
    const t = u * 1.6, crouch = Math.min(1, t / 0.2), fling = t < 0.4 ? 0 : 1 - Math.exp(-8 * (t - 0.4)) * Math.cos(15 * (t - 0.4)), e = easeOut(Math.min(1, Math.max(0, (t - 0.2) / 1.4)));
    s.spread = 0.15 + 0.85 * fling; s.lift = t < 0.2 ? -0.07 * crouch : 0.45 * Math.min(1, (t - 0.2) / 0.9);
    s.lean = t < 0.2 ? 0.12 + 0.13 * crouch : lerp(0.25, -0.25, e); s.tilt = lerp(-0.15, 0.35, e); s.burn = 1; s.fire = 1; s.smoke = 1 + e * 0.6; s.shake = 0.6 * e;
  }, end: () => { s.spread = 1; s.lift = 0.45; s.lean = -0.25; s.tilt = 0.35; s.burn = 1; s.fire = 1; s.smoke = 1.6; s.shake = 0.6; } });
  seq.cue({ at: 1.4, start: () => { effects?.flare(LOOM.x, hollowY + 2.6, LOOM.z, true); sfx?.playAt('hiss', LOOM.x, LOOM.z, { volume: 0.9, rate: 0.6 }); } });
  // 2. Burned to ash: the fire eats it from the hem up, ash and embers peeling off the front; its eyes gutter out last;
  // the Heart Lantern is all that is left, hanging in the air where its ribs were, blazing.
  const hanging = (): { x: number; y: number; z: number } => ({ x: LOOM.x + Math.sin(s.heading) * 0.04 * s.scale,
    y: hollowY + s.lift + SNUFFER_CHEST * s.scale - HEART_AT * HEART_SCALE, z: LOOM.z + Math.cos(s.heading) * 0.04 * s.scale });
  const freed = (glow: number, bob: number): void => { const at = hanging(); Object.assign(heart, { shown: true, x: at.x, y: at.y + bob, z: at.z, glow, held: false, into: 0 }); };
  seq.cue({ at: 1.7, length: 3, tick: u => {
    const e = easeInOut(u);
    s.ash = e; s.smoke = 1.6 * (1 - e); s.eyes = 1 - smoothstep(0.66, 0.84, e); s.shake = 0.6 * (1 - e);
    // The front reaches its ribs: the heart in them is free.
    if (e > 0.55 && s.heart > 0) { s.heart = 0; sfx?.playAt('suck', LOOM.x, LOOM.z, { volume: 0.7, rate: 1.3 }); }
    if (s.heart === 0) freed(1.25 + Math.sin(u * 30) * 0.1, Math.sin(u * 7) * 0.04);
  }, end: () => {
    s.ash = 1; s.eyes = 0; s.heart = 0; s.smoke = 0; s.fire = 0; s.shown = false;
    freed(1.3, 0);
    effects?.flare(LOOM.x, hollowY + 3.2, LOOM.z, false);
    sfx?.playAt('crackle', LOOM.x, LOOM.z, { volume: 0.8, rate: 1.4 });
  } });
  seq.cue({ at: 4.7, length: 0.25, tick: u => freed(1.3 + u * 0.3, Math.sin(u * Math.PI) * 0.06) });
  seq.cue({ at: 4.95, length: 0.9, tick: u => {
    // A 0.55 s fall, then two little bounces; the light stutters as it hits.
    const t = u * 0.9, f = Math.min(1, t / 0.55), floor = map.ground(lantern.x, lantern.z) + 0.25, from = hanging();
    const bounce = t < 0.55 ? 0 : t < 0.75 ? Math.sin((t - 0.55) / 0.2 * Math.PI) * 0.22 : Math.sin(Math.min(1, (t - 0.75) / 0.15) * Math.PI) * 0.07;
    Object.assign(heart, { shown: true, x: lerp(from.x, lantern.x, f), y: lerp(from.y, floor, f * f) + bounce, z: lerp(from.z, lantern.z, f), glow: t < 0.55 ? 1.3 : 1 - Math.abs(Math.sin(t * 45)) * 0.4 * (1 - (t - 0.55) / 0.35) });
  }, end: () => { s.heart = 0; sfx?.playAt('thud', lantern.x, lantern.z, { volume: 0.9, rate: 0.95 }); view.shake(0.25); effects?.dust(lantern.x, hollowY, lantern.z, 1); } });
  // (Oct 13 2026 review: one shot through the Hallow-fire, its flames a yellow blot across the thief burning to ash
  // behind it. Now three, from beside it with the fire off to the side: it rears up in the flames; the burn front
  // climbing it to its eyes as they gutter out; the Heart hanging where its ribs were, and dropping.)
  const fx = HALLOW.x - LOOM.x, fz = HALLOW.z - LOOM.z, fl = Math.hypot(fx, fz) || 1, dx = fx / fl, dz = fz / fl;
  const sideOf = (sign: number, out: number, along: number): [number, number] => [LOOM.x + dz * sign * out + dx * along, LOOM.z - dx * sign * out + dz * along];
  const open = (sign: number): boolean => { const [x, z] = sideOf(sign, 6, 0.8); return map.isClear(x, z, 1.2) && map.lineClear(x, z, LOOM.x, LOOM.z, 0.6); };
  const sign = open(1) ? 1 : open(-1) ? -1 : 1;
  const rearEye = sideOf(sign, 6.2, 1.0), burnEye = sideOf(sign, 4.3, -0.5), heartEye = sideOf(sign, 2.6, -0.3);
  seq.shot(0, 1.75, breathe((out: Pose, u: number) => {
    out.x = rearEye[0]; out.z = rearEye[1]; out.y = hollowY + 2.0;
    out.tx = LOOM.x; out.tz = LOOM.z; out.ty = hollowY + s.lift + 2.7 * s.scale * 0.85; lens(out, lerp(0.86, 0.8, easeOut(u)));
  }, 0.03));
  seq.shot(1.75, 2.15, (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = burnEye[0]; out.z = burnEye[1]; out.y = hollowY + lerp(1.5, 2.6, e);
    out.tx = LOOM.x; out.tz = LOOM.z; out.ty = hollowY + s.lift + lerp(0.9, SNUFFER_CHEST + 0.95, easeInOut(Math.min(1, s.ash * 1.1))) * s.scale;
    lens(out, lerp(0.78, 0.7, e));
  });
  // (The Heart hanging free where its ribs were, from the moment the front frees it: a third of a second read as a flash.)
  seq.shot(3.9, 1.15, (out: Pose, u: number) => {
    out.x = heartEye[0]; out.z = heartEye[1]; out.y = Math.max(hollowY + 1.2, heart.y - 0.2);
    out.tx = heart.x; out.ty = heart.y + 0.1; out.tz = heart.z; lens(out, lerp(0.74, 0.68, u));
  });
  // (It drops past the fire to where the Wicks take it up: side on to its fall, the fire at the frame's edge. Followed
  // from beside the thief, the fire bowl stood across the frame.)
  const lx = HALLOW.x, lz = HALLOW.z + 2.6, mid: [number, number] = [(HALLOW.x + lx) / 2, (HALLOW.z + lz) / 2];
  const dropEye: [number, number] = [mid[0] + dz * sign * 4.4 + dx * 0.6, mid[1] - dx * sign * 4.4 + dz * 0.6];
  seq.shot(5.05, 0.95, (out: Pose, u: number) => {
    out.x = dropEye[0]; out.z = dropEye[1]; out.y = map.ground(dropEye[0], dropEye[1]) + 1.1;
    out.tx = lerp(heart.x, lx, 0.5); out.ty = Math.max(hollowY + 0.5, heart.y); out.tz = lerp(heart.z, lz, 0.5); lens(out, lerp(0.9, 0.84, u));
  });
}

/** 3. The Wicks carry the Heart home: down the Hollow road, over the river in the teacup, up past the landing and through the garden. */
function carryHome(f: Finale): void {
  const { seq, kit, lantern, carry, setLantern } = f, { world, stage, bgm, effects } = kit, map = world.map, actors = stage.actors;
  const s = actors.snuffer, heart = actors.heart;
  // 3. The Wicks gather under it and lift: the procession home. Down the Hollow road to the far landing, over the river
  // in the teacup, up from the near landing past its lantern, then through the garden to Old Jack (Oct 14 2026, Ricardo:
  // "the wicks carry the heart through the river... which is water, which they cant": the first leg still ran from the
  // middle of the river to the near bank, laid out before the lanes were spread; the teacup "took them over between the
  // shots" only in a comment).
  const cup = world.teacup, farStep = cup.steps[1], nearStep = cup.steps[0], landing = world.lanterns.list[9];
  const across = { x: cup.moorings[0].x - cup.moorings[1].x, z: cup.moorings[0].z - cup.moorings[1].z };
  const acrossLength = Math.hypot(across.x, across.z) || 1;
  across.x /= acrossLength; across.z /= acrossLength;
  /** A clear spot for a lens `out` metres to one side of (x, z) across the way `heading` (the side the woods leave open). */
  const besideWay = (x: number, z: number, heading: number, out: number, back: number): [number, number] => {
    const sx = Math.cos(heading), sz = -Math.sin(heading), bx = -Math.sin(heading), bz = -Math.cos(heading);
    for (const side of [1, -1]) {
      const px = x + sx * out * side + bx * back, pz = z + sz * out * side + bz * back;
      if (map.isClear(px, pz, 0.7) && !map.inRiver(px, pz, 0.5)) return [px, pz];
    }
    return [x + sx * out + bx * back, z + sz * out + bz * back];
  };
  seq.cue({ at: 6, start: () => {
    s.shown = false;
    kit.grade.to(LOOKS.memory, 3);
    bgm?.play('dusk');
    f.carriers = [];
    for (let i = 0; i < 14; i++) f.carriers.push(stage.spawn(lantern.x + Math.sin(i) * 1.5, lantern.z + Math.cos(i) * 1.5, Math.PI));
    stage.carry(f.carriers, carry);
    setLantern(lantern.x, lantern.z, Math.PI);
  } });
  say(seq, kit, 6.6, 'story.home');
  // (Each leg: when, how long, the way; the lens beside it, its height over the ground there.)
  const roadHeading = Math.atan2(farStep.x - lantern.x, farStep.z - lantern.z);
  const roadEye = besideWay(farStep.x, farStep.z, roadHeading, 4.4, -1.6);
  const climbTo: [number, number] = landing ? [landing.x + Math.sin(Math.atan2(landing.x - nearStep.x, landing.z - nearStep.z)) * 2.4, landing.z + Math.cos(Math.atan2(landing.x - nearStep.x, landing.z - nearStep.z)) * 2.4] : [nearStep.x, nearStep.z + 7];
  const climbHeading = Math.atan2(climbTo[0] - nearStep.x, climbTo[1] - nearStep.z);
  const climbEye = besideWay(climbTo[0], climbTo[1], climbHeading, 2.6, 1.4);
  const legs: [number, number, readonly (readonly [number, number])[], Vec, Vec][] = [
    // Down the Hollow road to the far landing, seen from beside the road there as it comes.
    // (High over the verge's broad leaves, looking down the road at it: at 1 m and at 1.7 m one filled a third of the
    // frame. Oct 14 2026 captures.)
    [6, 4.6, [[lantern.x, lantern.z], [farStep.x, farStep.z]], [roadEye[0], 2.8, roadEye[1]], [farStep.x, 0.7, farStep.z]],
    // (The teacup carries it over: see below.) Up from the near landing past its lantern, watched from beside the lantern.
    [16, 4.2, [[nearStep.x, nearStep.z], climbTo], [climbEye[0], 1.1, climbEye[1]], [nearStep.x, 0.7, nearStep.z]],
    [20.2, 4.4, [[-1.6, 2.4], [-1.2, 9.6]], [3.4, 1.9, 13.8], [-1.4, 0.7, 5]],
    // (South of Granny's harvest cart: from beside it the lens stood in the cart: Oct 13 2026 shot audit.)
    [24.6, 3.2, [[0.4, 21], [-3.9, 27.6]], [-6.0, 1.0, 21.0], [-3.9, 0.9, 27.6]],
    // (From the west of the yard: from the east, Old Jack's face stood between the lens and the light a third of the time.)
    [27.8, 3.2, [[-3.9, 27.6], [-2.2, 34.6]], [-7.5, 1.1, 38.5], [-2.4, 0.9, 34.6]],
  ];
  for (const [at, length, path, eye, look] of legs) {
    seq.cue({ at, start: () => {
      const [x, z] = path[0];
      setLantern(x, z, Math.atan2(path[1][0] - x, path[1][1] - z));
      if (!f.carriers.length) {
        for (let i = 0; i < 14; i++) f.carriers.push(stage.spawn(x + Math.sin(i) * 1.2, z + Math.cos(i) * 1.2, lantern.heading));
        stage.carry(f.carriers, carry);
      }
      for (const wick of f.carriers) { wick.x = wick.px = x + (wick.x - lantern.x) * 0.1; wick.z = wick.pz = z + (wick.z - lantern.z) * 0.1; }
    } });
    seq.cue({ at, length, tick: u => {
      const [ax, az] = path[0], [bx, bz] = path[1], e = easeInOut(u);
      setLantern(lerp(ax, bx, e), lerp(az, bz, e), Math.atan2(bx - ax, bz - az));
    } });
    // (The look follows the light itself, eased like an operator's pan: it had slid between two fixed points, the light
    // out of the frame for half a leg.)
    const from: Vec = [eye[0], map.ground(eye[0], eye[2]) + eye[1], eye[2]];
    const drift = Math.atan2(path[1][0] - path[0][0], path[1][1] - path[0][1]), to: Vec = [from[0] + Math.sin(drift) * 0.6, from[1] + 0.2, from[2] + Math.cos(drift) * 0.6];
    seq.shot(at, length, breathe(steadied((out: Pose, u: number) => {
      const e = easeInOut(u);
      out.x = lerp(from[0], to[0], e); out.y = lerp(from[1], to[1], e); out.z = lerp(from[2], to[2], e);
      out.tx = heart.shown ? heart.x : look[0]; out.ty = heart.shown ? heart.y : map.ground(look[0], look[2]) + look[1]; out.tz = heart.shown ? heart.z : look[2];
      lens(out, lerp(0.86, 0.8, e));
    }, 4, 1.4), 0.02));
  }
  // Over the river in the teacup: its f.carriers seated in it round the Heart, which rides glowing in its middle, the cup
  // spinning slowly across with the current swinging it downstream (`Teacup.stageCrossing`), seen from the near bank.
  const crossAt = 10.6, crossLength = 5.4;
  let riders: Wick[] = [];
  seq.cue({ at: crossAt, length: crossLength, start: () => {
    stage.dismiss(f.carriers); f.carriers = [];
    cup.stageCrossing(0);
    riders = [];
    for (let i = 0; i < 9; i++) {
      const ring = i < 4 ? 0.42 : 0.7, count = i < 4 ? 4 : 5, angle = (i < 4 ? i : i - 4) / count * Math.PI * 2 + (i < 4 ? 0.3 : 0);
      const wick = stage.spawn(cup.x, cup.z, angle);
      wick.setState('carry'); wick.attached = true;
      stage.move(wick, w => {
        const a = angle + cup.spin, x = cup.x + Math.sin(a) * ring, z = cup.z + Math.cos(a) * ring;
        w.x = w.px = x; w.z = w.pz = z; w.vx = w.vz = 0;
        // (Heaped up a little, as the ride's own seats are: on its floor they were hidden by its rim.)
        w.lift = w.plift = cup.floorY(ring) + 0.42 - map.ground(x, z);
        w.heading = a + Math.PI;
      });
      riders.push(wick);
    }
  }, tick: u => {
    cup.stageCrossing(u);
    Object.assign(heart, { shown: true, x: cup.x, y: cup.floorY(0) + 1.4 + Math.sin(u * 9) * 0.03, z: cup.z, glow: 1.15 });
  }, end: () => {
    cup.stageCrossing(1);
    stage.dismiss(riders); riders = [];
    cup.stageCrossing(null);
  } });
  // (Up the near bank and off to the side, looking down into the cup as it comes over: from low on the bank its wall hid
  // the Heart and its riders, and as it came in it filled the frame. Oct 14 2026 capture.)
  const bankEye = besideWay(cup.moorings[0].x + across.x * 4.2, cup.moorings[0].z + across.z * 4.2, Math.atan2(across.x, across.z), 6.4, 0);
  seq.shot(crossAt, crossLength, breathe(steadied((out: Pose, u: number) => {
    out.x = bankEye[0]; out.z = bankEye[1]; out.y = Math.max(map.ground(bankEye[0], bankEye[1]) + 1.6, cup.floorY(0) + 4.2) + u * 0.2;
    out.tx = cup.x; out.ty = cup.floorY(0) + 1.0; out.tz = cup.z;
    lens(out, lerp(0.86, 0.8, easeInOut(u)));
  }, 3, 1.2), 0.015));
  // The lanterns along the way flare as the light passes.
  for (const [id, at] of [[9, 17.4], [4, 19.4], [3, 20.4], [0, 25.6]] as const) seq.cue({ at, start: () => { const lamp = world.lanterns.list[id]; if (lamp?.lit) effects?.relight(lamp.x, map.ground(lamp.x, lamp.z) + 1.75, lamp.z); } });
}

/** 4. Home in Old Jack's grin: he wakes wide and every lantern answers. Returns when the dawn begins. */
function homeAtJack(f: Finale): number {
  const { seq, kit, jackY } = f, { world, stage, sfx, bgm, effects, view } = kit, map = world.map, actors = stage.actors;
  const heart = actors.heart;
  // 4. It floats up to its place before Old Jack, its light streams back into his grin, and he wakes wide: the blaze,
  // every lantern answering, the sky beginning to pale.
  const home = 31.2, hangZ = map.hearth.z + HEART_HANG.forward, hangY = map.ground(map.hearth.x, hangZ) + HEART_HANG.up;
  seq.cue({ at: home, length: 1.2, tick: u => {
    const e = easeInOut(u);
    Object.assign(heart, { x: lerp(-2.2, map.hearth.x, e), y: lerp(map.ground(-2.2, 34.6) + 0.82, hangY, e) + Math.sin(e * Math.PI) * 0.8, z: lerp(34.6, hangZ, e), tether: 0 });
  }, end: () => {
    Object.assign(heart, { shown: true, x: map.hearth.x, y: hangY, z: hangZ, glow: 1.3, held: false, into: 0, tether: 1 });
    world.hearth.receive(0); world.hearth.glow = 1;
    stage.jack(1); stage.hearth(1, 0.6); stage.jackMood('happy');
    stage.clear(f.carriers); f.carriers = [];
    effects?.deliver(0, jackY + 3.4, 30.6); effects?.flare(0, jackY + 2.2, 32.4, true);
    sfx?.playAt('kindled', 0, 30, { volume: 1, rate: 0.7 }); sfx?.play('beacon', { volume: 0.7, rate: 1.1 });
    view.shake(0.45);
    kit.grade.to(LOOKS.blaze, 0.8);
    bgm?.play('dusk');
  } });
  for (let i = 0; i <= 9; i++) seq.cue({ at: home + 1.6 + i * 0.22, start: () => stage.lantern(i, true) });
  seq.shot(home, 5.5, breathe(track([[2.2, jackY + 0.7, 38.4], [1.8, jackY + 0.9, 37.6]], [[0, jackY + 1.7, 31.6], [0, jackY + 2.0, 31.2]], [0.92, 0.84], easeOut), 0.03));
  return home + 5.5;
}

/** 5. Dawn on Granny's verse, from the sills to the empty post and back to her door. Returns when the last verse starts. */
function dawnAtHomeAgain(f: Finale, dawn: number): number {
  const { seq, kit } = f, { world, stage, effects } = kit, map = world.map, actors = stage.actors;
  const s = actors.snuffer;
  // 5. Dawn, on Granny's verse: the Wicks asleep on the sills and Granny looking at them; the scarecrow's field, its
  // post empty in the corn, the last of its ash drifting off on the breeze (it burned in the Hollow: the dawn used to
  // hang it back on its post, and the report then lost it from the held frame); Granny and the little Keeper at her door.
  seq.cue({ at: dawn, start: () => {
    kit.grade.to(LOOKS.sunrise, 7);
    s.shown = false;
    dawnAtHome(stage);
    const keeperAt = local(HOME, 0.4, 3.5);
    stage.place(keeperAt[0], keeperAt[1], HOME.yaw + Math.PI);
  } });
  const verse = 'story.dawn', spoken = dawn + 0.8, rows = kit.narrator.rows(verse), dawnLine = say(seq, kit, spoken, verse);
  const homeY = map.ground(HOME.x, HOME.z);
  const sill = local(HOME, -SILL.x, SILL.z), sillPull = local(HOME, -0.5, 4.8), at3 = (lx: number, y: number, lz: number): Vec => levelled(HOME, homeY, lx, y, lz);
  // (Cut on its rows: the sill on the first, her face on the second, the field on the third and fourth, the doorstep on the last two.)
  const row = (i: number, fallback: number): number => spoken + (rows[i] ?? fallback);
  const toFace = row(1, 4.5), toField = row(2, 8.5) - 0.3, toDoor = row(4, 15.5) - 0.3, closing = Math.max(dawnLine + 0.9, toDoor + 5);
  seq.shot(dawn, toFace - dawn, breathe(track([[sillPull[0], homeY + 1.6, sillPull[1]], [sillPull[0], homeY + 1.75, sillPull[1] + 0.2]],
    [[sill[0], homeY + 1.4, sill[1]], [sill[0], homeY + 1.38, sill[1]]], [0.7, 0.68], easeInOut, { focus: [3.2, 3.2] }), 0.02));
  // (Her face as she looks at it, from beside the sill (she turns to it: from the garden we only saw her back).)
  // (Her eyes in the frame's upper third: aimed at them, they sat low under her hood's crown.)
  seq.shot(toFace, toField - toFace, breathe(track([at3(-1.8, 1.32, 2.8), at3(-1.7, 1.34, 2.85)], [at3(-0.05, 1.08, 2.35), at3(-0.05, 1.08, 2.35)], [0.64, 0.6], easeInOut, { focus: [1.85, 1.75] }), 0.012));
  seq.cue({ at: toFace, start: () => { const g = actors.granny; g.heading = Math.atan2(sill[0] - g.x, sill[1] - g.z); g.look = 0; } });
  // The empty post in the corn, from the open field to its west (as the opening first showed it; from the east the old
  // tree beside it stood across half the frame), a slow push in; ash and a few last embers lift off it on the breeze.
  const postY = map.ground(POST.x, POST.z), field = (x: number, z: number, up: number): Vec => [x, map.ground(x, z) + up, z];
  const fx2 = -21.4 - POST.x, fz2 = 14.1 - POST.z, fl2 = Math.hypot(fx2, fz2) || 1, near = field(POST.x + fx2 / fl2 * 4.6, POST.z + fz2 / fl2 * 4.6, 2.0);
  seq.shot(toField, toDoor - toField, breathe(track([field(-21.4, 14.1, 1.3), near], [[POST.x, postY + 1.9, POST.z], [POST.x, postY + 2.1, POST.z]],
    [0.74, 0.62], easeInOut, { focus: [7.4, 4.6] }), 0.012));
  for (let i = 0; i < 4; i++) seq.cue({ at: toField + 0.5 + i * 1.1, start: () => { if (!seq.skipping) effects?.ash(POST.x, postY + 2.2 + i * 0.1, POST.z, 0.7); } });
  // Back at her door: Granny and the little Keeper, both sills, the lit house.
  seq.shot(toDoor, closing - toDoor, breathe(track([at3(0.2, 1.5, 7.6), at3(0.2, 1.55, 8.5)], [at3(0, 1.2, 2.2), at3(0, 1.2, 2.2)], [0.86, 0.95], easeInOut), 0.02));
  seq.cue({ at: toDoor + 0.6, start: () => { stage.keeperAct('resolve'); stage.keeperWatch({ x: actors.granny.x, z: actors.granny.z, y: homeY + 1.4 }); } });
  return closing;
}

/** 6. The end, as a bedtime story ends, fading to black for the credits. */
function goodnight(f: Finale, closing: number): void {
  const { seq, kit, jackY } = f, { world, stage } = kit, map = world.map;
  // 6. The end, as a bedtime story ends: Granny's last verse over Old Jack in the morning, the Heart home in his grin and
  // his Wicks asleep round him, the lens drawing slowly back and up from his face, and the picture fades to black on
  // "The end" (the credits roll from the black). (From her doorstep up over the roofs it ended on the back of his head.)
  const last = say(seq, kit, closing + 0.3, 'story.end'), end = last + 2.4;
  const faceOn = (d: number, up: number, side: number): Vec => [map.hearth.x + side, map.ground(map.hearth.x + side, map.hearth.z + d) + up, map.hearth.z + d];
  seq.cue({ at: closing, start: () => sleepersAtJack(stage) });
  seq.shot(closing, end - closing, breathe(track([faceOn(8.5, 1.5, 0.6), faceOn(12.5, 3.2, 1.2), faceOn(17, 6.4, 1.6)],
    [[map.hearth.x, jackY + 2.2, map.hearth.z], [map.hearth.x, jackY + 2.6, map.hearth.z], [map.hearth.x, jackY + 3.2, map.hearth.z]], [0.86, 1.0], easeInOut), 0.02));
  const fade = fader(seq, kit, 0, 0, 2.2);
  seq.cue({ at: last - 1.4, start: () => fade.to(1, 2.2) });
  seq.cue({ at: end, start: () => { kit.grade.landing = LOOKS.sunrise; fade.cut(1); } });
}
