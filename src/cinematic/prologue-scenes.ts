import { Sequence } from './sequence.js';
import { easeInOut, easeOut, lens, steadied, type Pose } from './shot.js';
import { graded, hold, say, type SceneKit } from './cutscene.js';
import { LURK } from './places.js';
import { LOOKS } from './grade.js';
import type { Wick } from '../crew/wick.js';
import { angleDelta, lerp, smoothstep } from '../util/math.js';
import { spread } from '../world/stretch.js';

/** The Keeper's ground frame: position, forward and right (unit, world X/Z), read live. */
function keeperFrame(kit: SceneKit): { x: number; y: number; z: number; fx: number; fz: number; rx: number; rz: number } {
  const heading = kit.world.keeper.heading, at = kit.stage.keeperAt(drawn);
  const fx = Math.sin(heading), fz = Math.cos(heading);
  return { x: at.x, y: kit.world.map.ground(at.x, at.z), z: at.z, fx, fz, rx: -fz, rz: fx };
}
const drawn = { x: 0, z: 0 };

/** How long the first song plays (seconds). */
const FIRST_TUNE = 9.6;
/**
 * The music box's first song (Oct 10 2026, Ricardo: the first play in the lesson was "one note… poof" before the next
 * scene took over; "we want to make that first play magical"). The Keeper lifts the box and it opens on its glowing
 * velvet; the whole first phrase plays with nothing over it (no voice, the night's music gone); golden motes stream from
 * the box to the little flame in Old Jack's roots, which wakes, stretches and hops over to the Keeper in time with the
 * tune, while Old Jack's embers stir. Then Granny names Pip (`friendScene`).
 */
export function firstTuneScene(kit: SceneKit, pip: Wick): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'first-tune' }), { world, stage, sfx, effects, bgm, view, narrator } = kit, map = world.map;
  graded(seq, kit);
  const ground = (x: number, z: number): number => map.ground(x, z);
  /** Where the box is held up, about (for the motes to stream from). */
  const box = (): { x: number; y: number; z: number } => { const k = keeperFrame(kit); return { x: k.x + k.fx * 0.32, y: k.y + 1.25, z: k.z + k.fz * 0.32 }; };
  seq.cue({ at: 0, start: () => {
    narrator.stop(); narrator.hush(FIRST_TUNE + 2);
    stage.box = true; bgm?.play(null);
    kit.grade.to(LOOKS.memory, 2.4);
    stage.keeperWatch(pip);
    // (The stage moves only puppets: Pip is one for the song, and joins the crew after it.) It turns toward the tune,
    // so it wakes facing the lens (Oct 13 2026: its waking was shot from behind).
    pip.puppet = true; stage.halt(pip);
    const k = keeperFrame(kit); pip.heading = Math.atan2(k.x - pip.x, k.z - pip.z);
  } });
  // The lid opens on its glow: a soft flare and a sparkle rising off it.
  seq.cue({ at: 0.75, start: () => { if (seq.skipping) return; const b = box(); effects?.flare(b.x, b.y, b.z, false); effects?.hatch(b.x, b.y + 0.1, b.z); } });
  // Golden motes ride the tune to the little flame, a stream every half beat.
  for (let i = 0; i < 12; i++) seq.cue({ at: 1.5 + i * 0.38, start: () => {
    if (seq.skipping) return;
    const b = box();
    effects?.kindle(b.x, b.y, b.z, pip.x + Math.sin(i * 2.4) * 0.15, ground(pip.x, pip.z) + 0.45, pip.z + Math.cos(i * 2.4) * 0.15);
  } });
  // The little flame stirs, wakes and stretches, its light swelling.
  seq.cue({ at: 2.4, start: () => { stage.halt(pip); stage.perform(pip, 'wake'); if (!seq.skipping) sfx?.playAt('relight', pip.x, pip.z, { volume: 0.35, rate: 1.2 }); } });
  seq.cue({ at: 3.9, start: () => { stage.perform(pip, 'stretch'); if (!seq.skipping) effects?.relight(pip.x, ground(pip.x, pip.z) + 0.5, pip.z); } });
  // Old Jack's embers stir to the tune, and his lids flicker.
  seq.cue({ at: 3.2, length: 3.4, tick: u => { world.hearth.glow = Math.max(world.hearth.glow, 0.35 * Math.sin(u * Math.PI)); stage.jack(0.12 + 0.22 * Math.sin(u * Math.PI)); }, end: () => stage.jack(0.12) });
  // And over it hops, on the beat, to stand beside the Keeper.
  const beside = { x: 0, z: 0 };
  seq.cue({ at: 5.6, start: () => {
    const k = keeperFrame(kit), dx = pip.x - k.x, dz = pip.z - k.z, d = Math.max(0.5, Math.hypot(dx, dz));
    beside.x = k.x + dx / d * 0.95 + k.rx * 0.2; beside.z = k.z + dz / d * 0.95 + k.rz * 0.2;
    stage.perform(pip, 'hop'); stage.goTo(pip, beside.x, beside.z, 0.8, Math.atan2(k.x - beside.x, k.z - beside.z));
    if (!seq.skipping) sfx?.playAt('chirp', pip.x, pip.z, { volume: 0.5, rate: 1.2 });
  } });
  seq.cue({ at: 7.0, start: () => stage.perform(pip, 'hop') });
  seq.cue({ at: 8.3, start: () => { stage.perform(pip, 'cheer'); if (!seq.skipping) sfx?.playAt('join', pip.x, pip.z, { volume: 0.5, rate: 1.1 }); } });
  seq.cue({ at: FIRST_TUNE - 0.4, start: () => { stage.box = false; stage.keeperWatch(null); kit.grade.to(LOOKS.tonight, 1.6); bgm?.play('dusk'); } });
  seq.cue({ at: FIRST_TUNE - 0.05, start: () => { pip.puppet = false; } });

  // 1. From where the play camera was, round and down to a low three-quarter on the Keeper as the box goes up and opens.
  const from = { x: 0, y: 0, z: 0, set: false };
  seq.shot(0, 3.3, (out: Pose, u: number) => {
    const k = keeperFrame(kit), e = easeInOut(u);
    if (!from.set) { const c = view.camera.position; from.x = c.x; from.y = c.y; from.z = c.z; from.set = true; }
    // Toward Pip's side of the Keeper, so the next shot (at Pip) does not cross the line.
    const toPip = Math.sign((pip.x - k.x) * k.rx + (pip.z - k.z) * k.rz) || 1;
    const ex = k.x + k.fx * 1.9 + k.rx * 1.1 * toPip, ez = k.z + k.fz * 1.9 + k.rz * 1.1 * toPip;
    // Round the Keeper on an arc (a straight move from behind them to their front passed right by the hood).
    const a0 = Math.atan2(from.x - k.x, from.z - k.z), a1 = Math.atan2(ex - k.x, ez - k.z);
    const a = a0 + angleDelta(a0, a1) * e, r = lerp(Math.hypot(from.x - k.x, from.z - k.z), Math.hypot(ex - k.x, ez - k.z), e);
    out.x = k.x + Math.sin(a) * r; out.z = k.z + Math.cos(a) * r; out.y = lerp(from.y, k.y + 0.55, e);
    out.tx = k.x + k.fx * 0.2; out.tz = k.z + k.fz * 0.2; out.ty = k.y + lerp(0.75, 1.05, e);
    lens(out, lerp(0.9, 0.72, e));
  });
  // 2. Down at the little flame's height in Old Jack's roots as the motes reach it and it wakes: from the Keeper's
  // side of it, before its face, the motes streaming in past the lens.
  seq.shot(3.3, 2.9, (out: Pose, u: number) => {
    const k = keeperFrame(kit), e = easeOut(u), dx = k.x - pip.x, dz = k.z - pip.z, d = Math.max(0.5, Math.hypot(dx, dz));
    const toPip = Math.sign((pip.x - k.x) * k.rx + (pip.z - k.z) * k.rz) || 1, sx = k.rx * toPip, sz = k.rz * toPip, py = ground(pip.x, pip.z);
    const ahead = Math.min(lerp(1.3, 1.15, e), d * 0.6);
    out.x = pip.x + dx / d * ahead + sx * 0.8; out.z = pip.z + dz / d * ahead + sz * 0.8; out.y = py + lerp(0.46, 0.5, e);
    out.tx = pip.x; out.tz = pip.z; out.ty = py + 0.47;
    lens(out, lerp(0.8, 0.76, e)); out.focus = Math.hypot(ahead, 0.8);
  });
  // 3. A low two-shot as it hops over to the Keeper on the beat, the box still glowing up high.
  seq.shot(6.2, FIRST_TUNE - 6.2, (out: Pose, u: number) => {
    const k = keeperFrame(kit), e = easeInOut(u), mx = (k.x + pip.x) / 2, mz = (k.z + pip.z) / 2;
    let ax = pip.x - k.x, az = pip.z - k.z;
    const span = Math.max(0.4, Math.hypot(ax, az)); ax /= span; az /= span;
    const side = (k.fx * -az + k.fz * ax) >= 0 ? 1 : -1, reach = lerp(3.4, 2.8, e) + span * 0.3;
    out.x = mx - az * side * reach; out.z = mz + ax * side * reach; out.y = k.y + lerp(0.55, 0.75, e);
    out.tx = mx; out.tz = mz; out.ty = k.y + 0.7;
    lens(out, lerp(0.86, 0.8, e));
  });
  return seq;
}

/** Seconds into a scene where row `row` of a spoken line (said at `at`) is `f` of the way through: her words lead the picture. */
function inRow(kit: SceneKit, id: string, at: number): (row: number, f: number) => number {
  const rows = kit.narrator.rows(id), end = kit.narrator.length(id);
  return (row, f) => at + lerp(rows[row] ?? end, rows[row + 1] ?? end, f);
}

/**
 * Pip joins: Granny names the little Wick beside the Keeper. Covered like a film scene (Oct 13 2026 shot audit: it was
 * one static low two-shot of the Keeper's back for 20 s): the two-shot, Pip close as she names it, its skip from the
 * side, a high look down on it as she says it is afraid of the dark (it hides its flame), the Keeper's face as she owns
 * she is too (they look out at the dark), and the two-shot again as Pip cheers and the Keeper nods. Every lens keeps to
 * the side of the line between them that the camera already was on.
 */
export function friendScene(kit: SceneKit, pip: Wick): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'friend' }), { stage, sfx, world } = kit, map = world.map;
  graded(seq, kit);
  const lineAt = 0.35, length = hold(kit, 'tut.friend', 6, 1.2), word = inRow(kit, 'tut.friend', lineAt);
  // "Pip!", "Just look at that skip!", "Pip's afraid…", "Well, between you and me", "Pip will help", "Wait and see".
  const nameAt = word(0, 0.44), skipAt = word(1, 0.6), darkAt = word(2, 0.12), meAt = word(2, 0.57), helpAt = word(3, 0.45), seeAt = word(3, 0.73);
  // The line between them, taken once as the scene opens (they stand where they are for it): its middle, the way from
  // the Keeper to Pip (a), the camera's side of it (s), Pip's spot.
  const line = { kx: 0, kz: 0, px: 0, pz: 0, ax: 0, az: 0, sx: 0, sz: 0, span: 0, y: 0, set: false };
  const take = (): void => {
    if (line.set) return;
    const k = keeperFrame(kit);
    let ax = pip.x - k.x, az = pip.z - k.z;
    const span = Math.max(0.3, Math.hypot(ax, az)); ax /= span; az /= span;
    const mx = (k.x + pip.x) * 0.5, mz = (k.z + pip.z) * 0.5, camera = kit.view.camera.position, toward = (camera.x - mx) * -az + (camera.z - mz) * ax;
    Object.assign(line, { kx: k.x, kz: k.z, px: pip.x, pz: pip.z, ax, az, sx: toward >= 0 ? -az : az, sz: toward >= 0 ? ax : -ax, span, y: k.y, set: true });
  };
  // (Pip stays a puppet beside the Keeper while Granny names it, then joins the crew: following, it ran round behind
  // the Keeper, out of the shot.)
  seq.cue({ at: 0, start: () => { take(); kit.grade.to(LOOKS.tonight, 1.2); pip.puppet = true; stage.halt(pip); stage.faceToward(pip.x, pip.z); } });
  seq.cue({ at: length - 0.05, start: () => { pip.puppet = false; } });
  say(seq, kit, lineAt, 'tut.friend');
  seq.cue({ at: 0.75, start: () => { stage.perform(pip, 'hop'); sfx?.playAt('chirp', pip.x, pip.z, { volume: 0.55, rate: 1.25 }); } });
  // Named, it hops and waves up at the Keeper.
  seq.cue({ at: nameAt, start: () => { stage.perform(pip, 'hop'); sfx?.playAt('join', pip.x, pip.z, { volume: 0.5, rate: 1.1 }); } });
  seq.cue({ at: word(0, 0.8), start: () => stage.perform(pip, 'wave') });
  // "Just look at that skip!": a few skipping hops out along the line and back.
  seq.cue({ at: skipAt, start: () => {
    stage.goTo(pip, line.px + line.ax * 0.6, line.pz + line.az * 0.6, 0.75, Math.atan2(line.ax, line.az));
    stage.perform(pip, 'hop'); if (!seq.skipping) sfx?.playAt('chirp', pip.x, pip.z, { volume: 0.4, rate: 1.4 });
  } });
  seq.cue({ at: skipAt + 0.45, start: () => stage.perform(pip, 'hop') });
  seq.cue({ at: skipAt + 0.95, start: () => { stage.goTo(pip, line.px, line.pz, 0.75, Math.atan2(-line.ax, -line.az)); stage.perform(pip, 'hop'); } });
  seq.cue({ at: skipAt + 1.45, start: () => stage.perform(pip, 'tada') });
  // Afraid of the dark, it hides its flame in its mittens.
  seq.cue({ at: darkAt, start: () => stage.perform(pip, 'hide') });
  // "So am I, just a bit": the Keeper looks out at the dark (past the lens, on its side, so their face is seen) and shrinks.
  seq.cue({ at: meAt + 0.6, start: () => stage.keeperWatch({ x: line.kx + line.sx * 2.2 + line.ax * 5, z: line.kz + line.sz * 2.2 + line.az * 5, y: line.y + 1.1 }) });
  seq.cue({ at: word(3, 0.05), start: () => stage.keeperAct('worry') });
  // "Pip will help": Pip cheers up at them, they look back down at it, and "wait and see" they nod.
  seq.cue({ at: helpAt, start: () => { stage.keeperWatch(pip); stage.perform(pip, 'cheer', 0.15); sfx?.playAt('join', pip.x, pip.z, { volume: 0.45, rate: 1.25 }); } });
  seq.cue({ at: seeAt, start: () => stage.keeperAct('resolve') });
  seq.cue({ at: length - 1.2, start: () => kit.grade.to(kit.grade.base, 1) });
  seq.cue({ at: length - 0.3, start: () => stage.keeperWatch(null) });

  const ground = (x: number, z: number): number => map.ground(x, z);
  // 1. The low two-shot from the side of the line.
  seq.shot(0, nameAt - 0.25, (out: Pose, u: number) => {
    take();
    const e = easeInOut(u), mx = (line.kx + line.px) * 0.5, mz = (line.kz + line.pz) * 0.5, reach = lerp(3.3, 3.0, e) + line.span * 0.4;
    out.x = mx + line.sx * reach; out.z = mz + line.sz * reach; out.y = line.y + lerp(0.5, 0.55, e);
    out.tx = mx; out.tz = mz; out.ty = line.y + 0.5;
    lens(out, lerp(0.86, 0.82, e));
  });
  // 2. Pip close, three-quarters before it from beside the Keeper, as she names it.
  seq.shot(nameAt - 0.25, skipAt - 0.5 - (nameAt - 0.25), (out: Pose, u: number) => {
    const e = easeInOut(u), py = ground(line.px, line.pz), back = lerp(1.08, 0.98, e), side = lerp(0.95, 0.86, e);
    out.x = line.px - line.ax * back + line.sx * side; out.z = line.pz - line.az * back + line.sz * side; out.y = py + 0.5;
    out.tx = pip.x; out.tz = pip.z; out.ty = py + 0.42;
    lens(out, 0.7); out.focus = Math.hypot(back, side);
  });
  // 3. Its skip, from the side: out along the line and back, the Keeper at the edge of the frame.
  seq.shot(skipAt - 0.5, darkAt + 0.05 - (skipAt - 0.5), (out: Pose, u: number) => {
    const e = easeOut(u), py = ground(line.px, line.pz), cx = line.px + line.ax * 0.3, cz = line.pz + line.az * 0.3;
    out.x = cx + line.sx * lerp(2.65, 2.5, e); out.z = cz + line.sz * lerp(2.65, 2.5, e); out.y = py + 0.48;
    out.tx = cx; out.tz = cz; out.ty = py + 0.46;
    lens(out, 0.86); out.focus = 2.6;
  });
  // 4. Afraid of the dark: down on it from above, small, hiding its flame.
  seq.shot(darkAt + 0.05, meAt - 0.2 - (darkAt + 0.05), (out: Pose, u: number) => {
    const e = easeInOut(u), py = ground(line.px, line.pz);
    out.x = line.px - line.ax * 1.0 + line.sx * lerp(1.0, 0.92, e); out.z = line.pz - line.az * 1.0 + line.sz * lerp(1.0, 0.92, e); out.y = py + lerp(1.15, 1.08, e);
    out.tx = pip.x; out.tz = pip.z; out.ty = py + 0.3;
    lens(out, 0.72); out.focus = 1.75;
  });
  // 5. The Keeper's face, three-quarters from before them, as they look out at the dark.
  seq.shot(meAt - 0.2, helpAt - 0.25 - (meAt - 0.2), (out: Pose, u: number) => {
    const e = easeInOut(u), k = keeperFrame(kit), ahead = lerp(1.05, 0.95, e), reach = lerp(1.15, 1.05, e);
    out.x = k.x + line.ax * ahead + line.sx * reach; out.z = k.z + line.az * ahead + line.sz * reach; out.y = k.y + 0.9;
    out.tx = k.x; out.tz = k.z; out.ty = k.y + 0.9;
    lens(out, 0.72); out.focus = Math.hypot(ahead, reach);
  });
  // 6. The two-shot again, closer, as Pip cheers and the Keeper nods.
  seq.shot(helpAt - 0.25, length - (helpAt - 0.25), (out: Pose, u: number) => {
    const e = easeInOut(u), k = keeperFrame(kit), mx = (k.x + pip.x) * 0.5, mz = (k.z + pip.z) * 0.5, reach = lerp(2.5, 2.3, e) + line.span * 0.4;
    out.x = mx + line.sx * reach; out.z = mz + line.sz * reach; out.y = line.y + lerp(0.55, 0.6, e);
    out.tx = mx; out.tz = mz; out.ty = line.y + 0.55;
    lens(out, lerp(0.82, 0.8, e));
  });
  return seq;
}

/**
 * The first pumpkin goes in and the cold Hearth catches: it sputters, then blazes up, the clearing floods with
 * warm light, and it hatches two brand-new Wicks. Granny tells it, then that the old crew is stirring inside.
 *
 * The picture keeps time with her words (Oct 13 2026 shot audit: it blazed and hatched 5 s before she told it, and
 * the 37 s scene was two shots): a low look up at the grin as it rumbles, a cut in as his cheeks glow, closer on his
 * eyes as one opens wide, the grin as the Wicks pop out on her "pop! and a pop!", one of them as it tumbles out, the
 * Keeper clapping, a slow push into the grin ("hear them stir deep inside?"), the yard, his sad face as she tells of
 * the Heart Lantern, and the Keeper's face set on getting it back. Every lens keeps to the west of the line from Old
 * Jack to the Keeper.
 */
export function kindleScene(kit: SceneKit, pip: Wick | null): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'kindle' }), { world, stage, sfx, effects, view } = kit, map = world.map, hearth = map.hearth;
  graded(seq, kit);
  const y = map.ground(hearth.x, hearth.z), mouthX = world.mouthX, mouthZ = world.mouthZ;
  const kindleAt = 0.4, kindleEnd = say(seq, kit, kindleAt, 'tut.kindle');
  const awakenAt = Math.max(kindleEnd + 0.5, 6.2);
  const awakenEnd = say(seq, kit, awakenAt, 'tut.awaken');
  const length = Math.max(awakenEnd + 1.2, 10.5);
  const kindle = inRow(kit, 'tut.kindle', kindleAt), awaken = inRow(kit, 'tut.awaken', awakenAt);
  // "…great rumble", "his cheeks glow", "one eye opens", "pop!" twice, "Out they tumble", "I'm clapping";
  // "the Heart Lantern's gone", "halfway", "we must get his light back".
  const rumbleAt = kindle(0, 0.68), blazeAt = kindle(1, 0.2), eyeAt = kindle(1, 0.64), pops = [kindle(2, 0.13), kindle(2, 0.3)] as const;
  const outAt = kindle(2, 0.47), clapAt = kindle(3, 0.45);
  const boldAt = awaken(1, 0), goneAt = awaken(2, 0.35), halfAt = awaken(3, 0.25), mustAt = awaken(3, 0.45);
  seq.cue({ at: 0, start: () => {
    kit.grade.to(LOOKS.tonight, 0.8);
    // The Keeper steps aside to watch, so nothing stands between the lens and the grin.
    const keeper = world.keeper;
    if (Math.hypot(keeper.x - (hearth.x + 3.1), keeper.z - (hearth.z + 6.3)) > 0.5) stage.place(hearth.x + 3.1, hearth.z + 6.3, Math.atan2(-3.1, -6.3));
    else stage.faceToward(hearth.x, hearth.z);
  } });
  // Down it goes…
  seq.cue({ at: 1.3, start: () => {
    stage.hearth(0.42, 1.1, true);
    stage.jack(0.24);
    effects?.flare(hearth.x, y + 1.6, hearth.z + 2.3, false);
    sfx?.playAt('crackle', hearth.x, hearth.z, { volume: 0.8, rate: 0.85 });
    view.shake(0.12);
  } });
  // …with a sleepy great rumble inside…
  seq.cue({ at: rumbleAt, start: () => { if (seq.skipping) return; sfx?.playAt('crackle', hearth.x, hearth.z, { volume: 0.7, rate: 0.6 }); view.shake(0.22); } });
  seq.cue({ at: rumbleAt, length: 1.2, tick: u => { world.hearth.glow = Math.max(world.hearth.glow, 0.35 * Math.sin(u * Math.PI)); } });
  // …and his cheeks glow like toast: he roars back to life, still asleep.
  seq.cue({ at: blazeAt, start: () => {
    stage.hearth(1, 1.5);
    stage.jack(0.3); stage.jackMood('asleep');
    world.hearth.glow = 1;
    kit.grade.to(LOOKS.blaze, 0.9);
    effects?.flare(hearth.x, y + 2.2, hearth.z + 2.4, true);
    effects?.deliver(hearth.x, y + 3.4, hearth.z + 0.6);
    sfx?.playAt('kindled', hearth.x, hearth.z, { volume: 1, rate: 0.8 });
    sfx?.play('beacon', { volume: 0.55, rate: 1.25 });
    view.shake(0.5);
  } });
  seq.cue({ at: blazeAt, length: 3, tick: u => { world.hearth.glow = Math.max(world.hearth.glow, 1 - u * 0.4); } });
  // …and one eye opens wide (the other stays heavy: his Heart Lantern is still missing).
  seq.cue({ at: eyeAt, start: () => { stage.jack(0.42); stage.jackMood('peek'); } });
  // Two helpers step out beside the gifts.
  const hatched: Wick[] = [];
  for (const at of pops) {
    seq.cue({ at, start: () => {
      const left=at===pops[0];
      const wick=world.crew.enterFromGifts(hearth.x,hearth.z,false,left?-1:1);
      wick.toX=mouthX+(left?-1.6:1.7);
      wick.toZ=mouthZ+(left?3.1:2.55);
      world.hearth.glow = 1;
      hatched.push(wick);
    } });
  }
  // "I'm clapping. Are you?"
  seq.cue({ at: clapAt, start: () => {
    stage.keeperAct('cheer');
    if (pip) stage.perform(pip, 'cheer', 0.15);
    for (const wick of hatched) stage.perform(wick, 'cheer', 0.3);
  } });
  // "Hear them stir deep inside?": his fire throbs.
  seq.cue({ at: awakenAt, start: () => kit.grade.to(LOOKS.memory, 3) });
  seq.cue({ at: awakenAt, length: 4.2, tick: u => { world.hearth.glow = Math.max(world.hearth.glow, 0.5 * Math.max(0, Math.sin(u * Math.PI * 6))); } });
  // The Heart Lantern's gone: he saddens, then sinks half asleep; the Keeper looks up at him and nods.
  seq.cue({ at: goneAt - 0.6, start: () => stage.keeperWatch({ x: hearth.x, z: hearth.z + 2.3, y: y + 2.3 }) });
  seq.cue({ at: goneAt, start: () => stage.jackMood('sad') });
  seq.cue({ at: halfAt, start: () => stage.jackMood('drowsy') });
  seq.cue({ at: mustAt, start: () => stage.keeperAct('resolve') });
  // From here on the yard is lit by the Hearth: play's own look.
  seq.cue({ at: length - 1.6, start: () => { kit.grade.base = LOOKS.play; kit.grade.to(LOOKS.play, 1.4); stage.jackMood('auto'); } });
  seq.cue({ at: length - 0.3, start: () => stage.keeperWatch(null) });

  /** A lens on the Keeper keeps a step clear of the little crew round them (a flame right before it washes the frame). */
  const clearOfCrew = (out: Pose): void => {
    for (const wick of world.crew.wicks) {
      const dx = out.x - wick.x, dz = out.z - wick.z, d = Math.hypot(dx, dz);
      if (d < 1.2 && d > 1e-3) { out.x += dx / d * (1.2 - d); out.z += dz / d * (1.2 - d); }
    }
  };
  /** The Keeper, and the way from them to Old Jack and to its west (the side every lens keeps to). */
  const toJack = (): { x: number; y: number; z: number; ux: number; uz: number; wx: number; wz: number } => {
    const k = keeperFrame(kit), dx = hearth.x - k.x, dz = hearth.z - k.z, d = Math.max(0.5, Math.hypot(dx, dz)), ux = dx / d, uz = dz / d;
    // West of the line: the side the first shot stands on.
    const flip = (-3 - k.x) * -uz + (hearth.z + 9.5 - k.z) * ux >= 0 ? 1 : -1;
    return { x: k.x, y: k.y, z: k.z, ux, uz, wx: -uz * flip, wz: ux * flip };
  };
  // 1. Low and to the west, looking up at the grin as it gulps and rumbles, the small Keeper watching on the right.
  seq.shot(0, blazeAt, (out: Pose, u: number) => {
    const e = easeOut(u);
    out.x = lerp(-3.6, -2.8, e); out.z = hearth.z + lerp(10.2, 9.0, e); out.y = y + lerp(0.4, 0.55, e);
    out.tx = hearth.x + lerp(1.0, 0.75, e); out.tz = hearth.z + 2.6; out.ty = y + lerp(1.55, 1.95, e);
    lens(out, lerp(0.95, 0.88, e));
  });
  // 2. In on the blaze: his whole face filling the frame as his cheeks glow.
  seq.shot(blazeAt, eyeAt - 0.35 - blazeAt, (out: Pose, u: number) => {
    const e = easeOut(u);
    out.x = hearth.x + lerp(-1.5, -1.3, e); out.z = hearth.z + lerp(6.5, 6.1, e); out.y = y + lerp(0.7, 0.78, e);
    out.tx = hearth.x + 0.15; out.tz = hearth.z + 2.3; out.ty = y + 1.9;
    lens(out, 0.9);
  });
  // 3. Level with his eyes, close: one opens wide, the other stays shut.
  seq.shot(eyeAt - 0.35, pops[0] - 0.5 - (eyeAt - 0.35), (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = hearth.x + lerp(0.05, 0.1, e); out.z = hearth.z + lerp(6.0, 5.7, e); out.y = y + lerp(2.2, 2.25, e);
    out.tx = hearth.x + 0.05; out.tz = hearth.z + 2.3; out.ty = y + 2.3;
    lens(out, lerp(0.64, 0.6, e));
  });
  // 4. Low before the grin, wide enough for both: pop, and pop.
  seq.shot(pops[0] - 0.5, outAt + 1.1 - (pops[0] - 0.5), (out: Pose, u: number) => {
    const e = easeOut(u);
    out.x = hearth.x + lerp(0.5, 0.35, e); out.z = hearth.z + lerp(9.8, 9.4, e); out.y = y + lerp(0.45, 0.5, e);
    out.tx = hearth.x - 0.05; out.tz = hearth.z + 3.6; out.ty = y + 1.05;
    lens(out, 0.95);
  });
  // 5. Down with the first of them as it tumbles out and finds its feet.
  const first = (): { x: number; y: number; z: number } => {
    const wick = hatched[0], x = wick ? wick.x : mouthX - 1.6, z = wick ? wick.z : mouthZ + 3.1;
    return { x, y: map.ground(x, z), z };
  };
  seq.shot(outAt + 1.1, clapAt - 0.25 - (outAt + 1.1), steadied((out: Pose, u: number) => {
    const e = easeInOut(u), at = first(), heading = hatched[0]?.heading ?? Math.PI, fx = Math.sin(heading), fz = Math.cos(heading), ahead = lerp(1.35, 1.15, e);
    out.x = at.x + fx * ahead + fz * 0.5; out.z = at.z + fz * ahead - fx * 0.5; out.y = at.y + 0.4;
    out.tx = at.x; out.tz = at.z; out.ty = at.y + 0.38;
    lens(out, lerp(0.74, 0.7, e)); out.focus = Math.hypot(ahead, 0.5);
  }, 4, 1.6));
  // 6. The Keeper clapping, three-quarters from before them.
  seq.shot(clapAt - 0.25, awakenAt - 0.2 - (clapAt - 0.25), (out: Pose, u: number) => {
    const e = easeInOut(u), k = toJack(), ahead = lerp(1.7, 1.55, e), aside = lerp(1.45, 1.35, e);
    out.x = k.x + k.ux * ahead + k.wx * aside; out.z = k.z + k.uz * ahead + k.wz * aside; out.y = k.y + 1.2;
    out.tx = k.x; out.tz = k.z; out.ty = k.y + 0.72;
    clearOfCrew(out);
    lens(out, 0.8); out.focus = Math.hypot(out.x - k.x, out.z - k.z, 0.5);
  });
  // 7. A slow push into the glowing grin: "hear them stir, deep inside?"
  seq.shot(awakenAt - 0.2, boldAt - 0.15 - (awakenAt - 0.2), (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = hearth.x + lerp(-0.3, -0.15, e); out.z = hearth.z + lerp(8.2, 5.5, e); out.y = y + lerp(1.05, 1.2, e);
    out.tx = hearth.x; out.tz = hearth.z + 2.3; out.ty = y + 1.3;
    lens(out, lerp(0.85, 0.74, e));
  });
  // 8. The yard: Old Jack, the Keeper and the little crew (every pumpkin means more of them).
  seq.shot(boldAt - 0.15, goneAt - 0.75 - (boldAt - 0.15), (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = lerp(-2.6, -3.4, e); out.z = hearth.z + lerp(10.4, 11.6, e); out.y = y + lerp(1.1, 1.7, e);
    out.tx = lerp(0.2, pip ? (pip.x + mouthX) * 0.5 : 0, e * 0.3); out.tz = hearth.z + lerp(3.8, 4.6, e); out.ty = y + lerp(0.9, 0.8, e);
    lens(out, 0.92);
  });
  // 9. Up at his face from below as she tells of the Heart Lantern: sad, then sinking half asleep.
  seq.shot(goneAt - 0.75, mustAt - 0.25 - (goneAt - 0.75), (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = hearth.x + lerp(0.6, 0.5, e); out.z = hearth.z + lerp(6.4, 6.0, e); out.y = y + lerp(0.8, 0.85, e);
    out.tx = hearth.x; out.tz = hearth.z + 2.3; out.ty = y + 1.75;
    lens(out, 0.8);
  });
  // 10. The Keeper's face, low before them, lit by his fire: "we must get his light back."
  seq.shot(mustAt - 0.25, length - (mustAt - 0.25), (out: Pose, u: number) => {
    const e = easeInOut(u), k = toJack(), ahead = lerp(1.7, 1.55, e), aside = lerp(1.25, 1.15, e);
    out.x = k.x + k.ux * ahead + k.wx * aside; out.z = k.z + k.uz * ahead + k.wz * aside; out.y = k.y + 0.55;
    out.tx = k.x; out.tz = k.z; out.ty = k.y + 0.88;
    clearOfCrew(out);
    lens(out, 0.8); out.focus = Math.hypot(out.x - k.x, out.z - k.z);
  });
  return seq;
}

/**
 * The promise before seven o'clock: Granny, through the box, sets the night's one rule. Covered on her rows (Oct 13
 * 2026 shot audit: one rise from behind the Keeper ended on a blur of Old Jack's crown and his snores, the eyes and
 * the stolen light never in the frame): the Keeper and the little crew beside Old Jack, a crane up over his pool of
 * light ("every flame must be home in Jack's glow"), a dark lantern on the lane with the stolen light bobbing away far
 * beyond the thorns, the Keeper with the box ("I'll talk through the box"), and over their shoulder, as she promises to
 * be with them all night, eight cold eyes opening in the dark at the clearing's edge.
 */
export function promiseScene(kit: SceneKit): Sequence {
  const seq = Object.assign(new Sequence(), { name: 'promise' }), { world, stage, sfx, ambience, view } = kit, map = world.map, hearth = map.hearth;
  graded(seq, kit);
  const lineAt = 0.4, lineEnd = say(seq, kit, lineAt, 'tut.promise'), word = inRow(kit, 'tut.promise', lineAt);
  const ruleAt = word(1, 0) - 0.15, lanternsAt = word(2, 0) - 0.15, boxAt = word(3, 0) - 0.15, lostAt = word(2, 0.82);
  // The eyes open as she says "all night".
  const eyesAt = Math.max(lineEnd - 0.5, boxAt + 2.6), length = Math.max(hold(kit, 'tut.promise', 9.5, 1.6), eyesAt + 3.4);
  seq.cue({ at: 0, start: () => kit.grade.to(LOOKS.tonight, 1.5) });
  // (Eyes in the dark between the trunks, where the opening's watcher looked in from: Oct 13 2026.)
  const watcher = stage.actors.watcher, eyesY = map.ground(LURK[0], LURK[1]) + 1.5;
  seq.cue({ at: eyesAt, length: 3.2, start: () => {
    Object.assign(watcher, { shown: true, x: LURK[0], y: eyesY, z: LURK[1], heading: Math.atan2(world.keeper.x - LURK[0], world.keeper.z - LURK[1]), open: 0, blink: 0, size: 1.4 });
    if (!seq.skipping) sfx?.playAt('chitter', LURK[0], LURK[1], { volume: 0.55 });
    ambience?.setTension(0.4);
  }, tick: u => { watcher.open = Math.min(1, u * 2.2) * (1 - Math.max(0, (u - 0.82) / 0.18)); watcher.blink = Math.max(0, 1 - Math.abs(u - 0.6) / 0.05); },
  end: () => { watcher.shown = false; watcher.open = 0; ambience?.setTension(0); } });
  // The Heart Lantern, far down Well Lane past its thorns, bobbing away on the thief's hops (high enough to be seen
  // over the briars).
  const far0 = spread({ x: -3.2, z: -1.4 }), far1 = spread({ x: -2.4, z: -8 });
  seq.cue({ at: 0, length, tick: (u, seconds = 0) => {
    const heart = stage.actors.heart, hop = Math.abs(Math.sin(seconds * 2.6)), x = lerp(far0.x, far1.x, u), z = lerp(far0.z, far1.z, u);
    Object.assign(heart, { shown: true, x, y: map.ground(x, z) + 2.9 + hop * 0.35, z, glow: 0.85 });
  }, end: () => { stage.actors.heart.shown = false; } });
  // "And I'll talk through the box": the Keeper looks down at it in their hands, then up.
  seq.cue({ at: boxAt + 0.3, start: () => { const k = keeperFrame(kit); stage.keeperWatch({ x: k.x + k.fx * 0.45, z: k.z + k.fz * 0.45, y: k.y + 0.55 }); } });
  seq.cue({ at: word(3, 0.5), start: () => { stage.keeperWatch(null); stage.keeperAct('resolve'); } });
  seq.cue({ at: length - 1.4, start: () => kit.grade.to(kit.grade.base, 1.2) });

  // The line from the Keeper to Old Jack's face and the camera's side of it, taken once as the scene opens.
  const line = { x: 0, y: 0, z: 0, ux: 0, uz: 0, vx: 0, vz: 0, set: false };
  const take = (): void => {
    if (line.set) return;
    const k = keeperFrame(kit), fx = hearth.x, fz = hearth.z + 2.3, d = Math.max(0.5, Math.hypot(fx - k.x, fz - k.z)), ux = (fx - k.x) / d, uz = (fz - k.z) / d;
    const camera = view.camera.position, side = (camera.x - k.x) * -uz + (camera.z - k.z) * ux >= 0 ? 1 : -1;
    Object.assign(line, { x: k.x, y: k.y, z: k.z, ux, uz, vx: -uz * side, vz: ux * side, set: true });
  };
  seq.cue({ at: 0, start: take });
  // 1. The little crew beside Old Jack, from the side (well clear of the box's notes): "five long hours until midnight".
  seq.shot(0, ruleAt, (out: Pose, u: number) => {
    take();
    const e = easeInOut(u);
    out.x = line.x + line.ux * lerp(1.0, 1.3, e) + line.vx * lerp(4.0, 3.7, e); out.z = line.z + line.uz * lerp(1.0, 1.3, e) + line.vz * lerp(4.0, 3.7, e);
    out.y = line.y + lerp(0.75, 0.9, e);
    out.tx = line.x + line.ux * 2.0; out.tz = line.z + line.uz * 2.0; out.ty = line.y + 1.0;
    lens(out, lerp(0.95, 0.9, e));
  });
  // 2. Up and back over them from behind: Old Jack's pool of light on the dark ground, the crew in it.
  seq.shot(ruleAt, lanternsAt - ruleAt, (out: Pose, u: number) => {
    const e = easeInOut(u);
    out.x = line.x + line.ux * lerp(-1.1, -4.2, e) + line.vx * lerp(2.4, 5.2, e); out.z = line.z + line.uz * lerp(-1.1, -4.2, e) + line.vz * lerp(2.4, 5.2, e);
    out.y = line.y + lerp(2.2, 7.4, e);
    out.tx = line.x + line.ux * lerp(0.8, 2.8, e); out.tz = line.z + line.uz * lerp(0.8, 2.8, e); out.ty = line.y + lerp(0.5, 0.1, e);
    lens(out, lerp(0.9, 0.95, e));
  });
  // 3. A dark lantern on the lane, and far beyond the thorns the stolen light bobbing away (the focus racks out to it).
  const lantern = map.lanterns[0], lanternY = map.ground(lantern.x, lantern.z);
  seq.shot(lanternsAt, boxAt - lanternsAt, (out: Pose, u: number, seconds = 0) => {
    const e = easeInOut(u), at = lanternsAt + seconds;
    out.x = lantern.x + lerp(1.65, 1.45, e); out.z = lantern.z + lerp(3.7, 3.2, e); out.y = lanternY + lerp(1.5, 1.6, e);
    out.tx = lantern.x - 0.3; out.tz = lantern.z - 6; out.ty = lanternY + 1.9;
    lens(out, 0.8); out.focus = lerp(4, 19, smoothstep(lostAt - 1.3, lostAt + 0.1, at));
  });
  // 4. The Keeper with the box, three-quarters from before them: "and I'll talk through the box".
  seq.shot(boxAt, eyesAt - 0.15 - boxAt, (out: Pose, u: number) => {
    const e = easeInOut(u), k = keeperFrame(kit), ahead = lerp(1.85, 1.65, e), aside = lerp(0.8, 0.72, e);
    out.x = k.x + k.fx * ahead + line.vx * aside; out.z = k.z + k.fz * ahead + line.vz * aside; out.y = k.y + 0.85;
    out.tx = k.x; out.tz = k.z; out.ty = k.y + 0.8;
    lens(out, 0.74); out.focus = Math.hypot(ahead, aside);
  });
  // 5. Over their shoulder: "I'll be with you all night" — and eight cold eyes open in the dark at the clearing's edge.
  seq.shot(eyesAt - 0.15, length - (eyesAt - 0.15), (out: Pose, u: number) => {
    const e = easeInOut(u), k = keeperFrame(kit), dx = LURK[0] - k.x, dz = LURK[1] - k.z, d = Math.max(1, Math.hypot(dx, dz)), ax = dx / d, az = dz / d;
    const back = lerp(2.3, 2.15, e);
    out.x = k.x - ax * back - az * 0.85; out.z = k.z - az * back + ax * 0.85; out.y = k.y + 1.3;
    out.tx = LURK[0]; out.tz = LURK[1]; out.ty = eyesY - 0.1;
    lens(out, lerp(0.66, 0.62, e)); out.focus = d + back;
  });
  return seq;
}
