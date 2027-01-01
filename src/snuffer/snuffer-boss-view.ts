import { SNUFFER } from '../config.js';
import type { Actors, SnufferGesture, SnufferPose } from '../cinematic/actors.js';
import { SNUFFER_ARM } from '../cinematic/snuffer-model.js';
import type { SnufferBoss, SnufferState } from './snuffer-boss.js';
import type { NightWorld } from '../game/night-world.js';
import type { BossMarks } from './boss-marks.js';
import { angleDelta, clamp, damp } from '../util/math.js';
import { splatAt } from '../light/light-field.js';

/**
 * How each state holds its arms, face and body (the rest eases between them); `bend` its spine (+ hunched over, -
 * arched back) and `twist` it (+ to its own left). Neither while its long arm is out or coiled (its reach is measured from
 * the shoulder at rest: its fist must land where the lane says).
 */
interface Look { spread: number; lean: number; reach: number; grin: number; brow: number; wide: number; right: SnufferGesture; left: SnufferGesture; bend: number; twist: number }
const LOOKS: Record<SnufferState, Look> = {
  dormant: { spread: 0.15, lean: 0.12, reach: 0, grin: 0.2, brow: -0.3, wide: 0, right: 'rest', left: 'rest', bend: 0.08, twist: 0 },
  listen: { spread: 0.1, lean: 0.08, reach: 0, grin: 0.45, brow: -0.6, wide: 0, right: 'rub', left: 'rub', bend: 0.2, twist: 0 },
  lurch: { spread: 0.35, lean: 0.3, reach: 0, grin: 0.8, brow: -0.2, wide: 0.3, right: 'claw', left: 'claw', bend: 0.12, twist: 0 },
  sweepWindup: { spread: 0.2, lean: -0.2, reach: -0.45, grin: 1, brow: -1, wide: 0.7, right: 'claw', left: 'rest', bend: 0.1, twist: -0.42 },
  recover: { spread: 0.45, lean: 0.2, reach: 0.6, grin: 0.9, brow: -0.4, wide: 0, right: 'open', left: 'rest', bend: 0.05, twist: 0.22 },
  // Its long arm drawn far back and low, its body coiled away from the lane; then thrown down it.
  grabWindup: { spread: -0.1, lean: -0.3, reach: -0.6, grin: 1, brow: -1, wide: 0.9, right: 'rest', left: 'claw', bend: 0, twist: 0 },
  grab: { spread: 0.2, lean: 0.6, reach: 1, grin: 1, brow: -1, wide: 1, right: 'rest', left: 'rest', bend: 0, twist: 0 },
  snagged: { spread: 0.2, lean: 0.55, reach: 1, grin: -0.7, brow: 0.8, wide: 0.6, right: 'rest', left: 'claw', bend: 0, twist: 0 },
  // Overbalanced by a blow that found nobody: lurching forward off its feet, arms windmilling.
  reeling: { spread: 0.75, lean: 0.62, reach: 0.25, grin: -0.8, brow: 0.9, wide: 1, right: 'open', left: 'open', bend: 0.36, twist: 0 },
  scorched: { spread: 1, lean: -0.3, reach: 0, grin: -1, brow: 1, wide: 1, right: 'rest', left: 'rest', bend: -0.38, twist: 0 },
  exposed: { spread: 0.25, lean: 0.38, reach: 0, grin: -0.8, brow: 0.6, wide: 0.2, right: 'rest', left: 'rest', bend: 0.38, twist: 0.12 },
  // Crowing over a blow that landed: leaning back, laughing, one sleeve raised, the other pointing at the little Keeper.
  gloat: { spread: 0.55, lean: -0.28, reach: 0.15, grin: 1, brow: -0.2, wide: 0.4, right: 'point', left: 'raise', bend: -0.36, twist: 0.2 },
  // Suspended off balance, limp (the motion lets its arms and head fall).
  toppled: { spread: 0.9, lean: -1.1, reach: 0, grin: -1, brow: 1, wide: 1, right: 'rest', left: 'rest', bend: 0, twist: 0 },
  rise: { spread: 0.8, lean: -0.2, reach: 0, grin: 1, brow: -0.8, wide: 0.4, right: 'claw', left: 'claw', bend: -0.22, twist: 0 },
  dive: { spread: 0.3, lean: 0.75, reach: 0.7, grin: 1, brow: -1, wide: 0.8, right: 'claw', left: 'claw', bend: 0.32, twist: 0 },
  land: { spread: 0.5, lean: 0.25, reach: 0.3, grin: 0.9, brow: -0.5, wide: 0, right: 'raise', left: 'rest', bend: 0.28, twist: 0.15 },
  hushWindup: { spread: 0.05, lean: 0.15, reach: 0, grin: 0.3, brow: -0.7, wide: 0, right: 'shush', left: 'rest', bend: 0.18, twist: 0 },
  // Its draw: reared back, chest out, claws up, its maw gaping; then arms flung wide, beckoning, drinking the light in.
  drawWindup: { spread: 0.9, lean: -0.32, reach: 0, grin: -0.3, brow: -0.9, wide: 1, right: 'claw', left: 'claw', bend: -0.32, twist: 0 },
  draw: { spread: 1.05, lean: -0.16, reach: 0, grin: -0.4, brow: -0.6, wide: 1, right: 'open', left: 'open', bend: -0.22, twist: 0 },
  hush: { spread: 0.6, lean: -0.1, reach: 0, grin: 0.5, brow: -0.6, wide: 0.5, right: 'open', left: 'open', bend: -0.28, twist: 0 },
  blaze: { spread: 1, lean: -0.35, reach: 0, grin: -1, brow: 1, wide: 1, right: 'rest', left: 'rest', bend: -0.48, twist: 0 },
  retreat: { spread: 0.25, lean: -0.08, reach: 0, grin: 0.2, brow: -0.8, wide: 0, right: 'rest', left: 'rest', bend: 0.1, twist: 0 },
  defeated: { spread: 1, lean: -0.3, reach: 0, grin: -1, brow: 1, wide: 1, right: 'rest', left: 'rest', bend: -0.42, twist: 0 },
};

/** Seconds its slam's whirl takes. */
const WHIRL = 0.42;

/** Its size in the Hollow before it wakes and after it burns (`snufferInTheHollow`). */
const HOLLOW_SCALE = 1.4;

/**
 * The final battle as it is drawn: the cutscene actor posed from the battle's state every frame (`SnufferBoss` is the
 * truth; this is presentation only), and its marks on the ground. It floats and lurches on the tune's beat, banking into
 * each weave, freezes with a shiver when the tune stops, draws its sleeve back before it swings (the other sleeve for the
 * backhand), coils its long arm back and throws it down its lane (stretching it all the way to the lane's end, where a
 * miss buries its fist), stumbles off balance when a blow is rolled through, writhes when the fire takes its smoke,
 * slumps bare at the fire's edge, flinches at every Wick
 * that catches hold, goes over flat on its back when swarmed, rises and dives with its claws out, hushes with a finger
 * to its lips, and blazes up at each third of its straw.
 */
export class SnufferBossView {
  private laugh = 0;
  /**
   * The eased lean, roll, bend and twist before this frame's jolts (a flinch, a swing's follow-through, the slam's
   * shudder): kept apart from the pose's fields, which take those on top each frame (eased from the pose itself, every
   * jolt piled up frame on frame: a shudder bent it 4 radians, against the clamps).
   */
  private readonly eased = { lean: 0, roll: 0, bend: 0, twist: 0 };
  private lastTime = -1;
  /** Its maw gaping for its draw (0..1, kept over the voice's mouth: `speak`). */
  private gape = 0;
  private squash = 0;
  /** A jolt each time a Wick catches hold (fading), and which way it jerks. */
  private flinch = 0;
  private flinchSide = 1;
  private hits = 0;
  private last: SnufferState = 'dormant';
  private seen = false;
  /** Slams seen, and how far through the whirl of the last one (seconds; `WHIRL` done). */
  private slams = 0;
  private whirl = 9;
  private swings = 0;
  private swing = 1;
  private swingSide = 1;
  private readonly speakingAim = { x: 0, y: 0, z: 0 };

  constructor(private readonly marks: BossMarks) {}

  /** A cinematic takes over the actor and camera; no stale attack marker remains under it. */
  hideMarks(): void { this.marks.hide(); }

  /** Taunts act toward the Keeper, while attack wind-ups and vulnerable poses keep their own silhouettes. */
  speak(world: NightWorld, s: SnufferPose, line: string | null, mouth: number): void {
    s.talk = Math.max(mouth, this.gape);
    const boss = world.snuffer;
    if (!line?.startsWith('snuffer.') || (boss.state !== 'listen' && boss.state !== 'retreat')) return;
    const keeper = world.keeper, aim = this.speakingAim;
    aim.x = keeper.x; aim.z = keeper.z; aim.y = world.map.ground(keeper.x, keeper.z) + 0.65;
    const taunt = line.startsWith('snuffer.tune') || line === 'snuffer.hunt' || line.startsWith('snuffer.threat');
    const inFront = (keeper.x - boss.x) * Math.sin(s.heading) + (keeper.z - boss.z) * Math.cos(s.heading) > 0;
    s.right = taunt ? inFront ? 'point' : 'steeple' : 'claw'; s.left = taunt ? inFront ? 'open' : 'steeple' : 'rest'; s.aim = aim;
    s.tilt *= 0.4; s.grin = taunt ? 0.7 : -0.5;
    s.eyes = Math.max(s.eyes, 1.1 + mouth * 0.15);
  }

  update(boss: SnufferBoss, actors: Actors, alpha: number, time: number, dt: number): void {
    const s = actors.snuffer, heart = actors.heart, marks = this.marks;
    // Handed back after something else posed it (a blaze scene): ease on from that pose.
    if (time - this.lastTime > 0.25) Object.assign(this.eased, { lean: s.lean, roll: s.roll, bend: s.bend, twist: s.twist });
    this.lastTime = time;
    if (!boss.present) {
      if (this.seen) { this.seen = false; marks.hide(); }
      this.last = 'dormant'; this.hits = 0; this.slams = 0; this.whirl = 9;
      this.swings = 0; this.swing = 1;
      return;
    }
    const state = boss.state;
    if (state !== this.last) this.changed(this.last, state);
    this.last = state;
    this.seen = true;
    if (boss.hits > this.hits) { this.flinch = Math.min(1.6, this.flinch + 0.55 * (boss.hits - this.hits)); this.flinchSide = -this.flinchSide; }
    this.hits = boss.hits;
    this.laugh = boss.state === 'gloat' ? Math.max(this.laugh, 0.85) : Math.max(0, this.laugh - dt * 0.7);
    this.squash = damp(this.squash, 0, 5, dt);
    this.flinch = Math.max(0, this.flinch - dt * 4);
    const flinch = this.flinch * (1 - boss.fallen * 0.6);
    this.body(boss, s, alpha, time, dt, flinch);
    if (boss.swings !== this.swings) { this.swings = boss.swings; this.swing = 0; this.swingSide = boss.swingSide; }
    // Follow through even when the simulation goes straight into the second sleeve's wind-up.
    if (this.swing < 0.3) {
      this.swing += dt;
      const u = Math.min(1, this.swing / 0.3), force = Math.sin(Math.PI * u);
      s.heading += this.swingSide * force * 0.9; s.roll = this.swingSide * force * 0.3; s.twist += this.swingSide * force * 0.55;
      s.spread = Math.max(s.spread, force * 1.15); s.reach = Math.max(s.reach, force * 0.9); s.lean = Math.max(s.lean, force * 0.32);
    }
    if (state === 'toppled') this.fall(boss, s, time);
    // Its slam: a whirl round on itself, sleeves flung out (each slam, counted by the battle).
    if (boss.slams > this.slams) { this.slams = boss.slams; this.whirl = 0; }
    if (this.whirl < WHIRL) { this.whirl += dt; const u = Math.min(1, this.whirl / WHIRL); s.heading += (1 - (1 - u) * (1 - u)) * Math.PI * 2; s.spread = Math.max(s.spread, 1.2 * Math.sin(u * Math.PI)); }
    // Shuddering before it: sleeves clutched in, hunched, fire flaring.
    if (boss.thrash >= 0) { const u = 1 - boss.thrash / SNUFFER.slam.windup; s.spread = -0.15 * u; s.lean += 0.2 * u; s.squash = -0.3 * u; s.bend += 0.45 * u; }
    this.face(boss, s, dt, flinch);
    const gape = state === 'draw' ? 0.9 + Math.sin(time * 23) * 0.08 : state === 'drawWindup' ? Math.min(1, boss.stateTime / 0.6) * 0.8 : 0;
    this.gape = damp(this.gape, gape, 10, dt);
    if (state === 'draw' || state === 'drawWindup') s.eyes = Math.max(s.eyes, boss.drawLocked ? 1.8 : 1.3);
    heart.shown = false; heart.held = false;
    this.mark(boss, time);
  }

  /** Where it floats and how it holds itself: the lurch on the beat, banking into each weave, its arms, the fall. */
  private body(boss: SnufferBoss, s: SnufferPose, alpha: number, time: number, dt: number, flinch: number): void {
    const state = boss.state, look = LOOKS[state];
    const x = boss.px + (boss.x - boss.px) * alpha, z = boss.pz + (boss.z - boss.pz) * alpha;
    const heading = boss.pheading + angleDelta(boss.pheading, boss.heading) * alpha, lift = boss.plift + (boss.lift - boss.plift) * alpha;
    const quick = state === 'dive' || state === 'scorched' || state === 'blaze' || state === 'grab', rate = quick ? 10 : 4;
    const lurch = state === 'lurch' ? Math.pow(Math.max(0, Math.cos(boss.beatPhase * Math.PI * 2 - 0.6)), 3) : 0;
    // Frozen (musical statues): a held breath, a tremble in the straw.
    const frozen = state === 'listen' ? 1 : 0;
    // Beaten, it burns back down to the size it stood in the Hollow (where the finale finds it).
    const shrink = state === 'defeated' ? Math.min(1, boss.stateTime / SNUFFER.fall) : 0;
    const fallen = boss.fallen;
    s.swoon = fallen;
    // Banking into each weave of its lurch (its sideways speed against where it faces).
    const sideways = (boss.vx * Math.cos(heading) - boss.vz * Math.sin(heading)) * (state === 'lurch' ? 1 : 0);
    s.shown = true; s.x = x; s.z = z; s.heading = heading; s.fly = 1; s.downed = 0; s.scale = SNUFFER.scale + (HOLLOW_SCALE - SNUFFER.scale) * shrink;
    s.lift = lift - SNUFFER.hover + lurch * 0.18 + Math.sin(time * 1.7) * 0.06 * (1 - frozen) * (1 - fallen);
    s.spread = damp(s.spread, look.spread + lurch * 0.35, rate, dt);
    const eased = this.eased;
    eased.lean = damp(eased.lean, look.lean + lurch * 0.2, rate, dt);
    s.lean = eased.lean - flinch * 0.12;
    s.reach = damp(s.reach, this.reach(boss, look), state === 'grab' ? 24 : rate, dt);
    const sway = state === 'exposed' || state === 'snagged' ? 0.18 : state === 'reeling' ? Math.sin(time * 5.5) * 0.3 : 0;
    eased.roll = damp(eased.roll, Math.sin(time * 0.9) * 0.06 + sway + (boss.combo && state === 'sweepWindup' ? -0.22 : 0) + clamp(sideways * 0.06, -0.25, 0.25), 3, dt);
    s.roll = eased.roll + flinch * 0.1 * this.flinchSide;
    s.tilt = damp(s.tilt, frozen ? 0.25 : state === 'lurch' ? -0.1 : 0, 3, dt);
    // The backhand swings the other sleeve.
    const backhand = state === 'sweepWindup' && boss.combo === 1;
    s.right = backhand ? look.left : look.right; s.left = backhand ? look.right : look.left; s.aim = null;
    s.grip = damp(s.grip, state === 'grab' || state === 'snagged' ? 1 : 0, 10, dt);
    s.stretch = this.stretch(boss, s.lean);
    s.squash = this.squash + flinch * 0.25;
    this.spine(state, s, lurch + flinch * 0.8, backhand, rate, time, dt);
  }

  /**
   * Its spine (`SnufferPose.bend`, `twist`): hunched over on the beat of its lurch, doubled up at each Wick that
   * catches hold (`hunch`), thrown back laughing, writhing in the fire, twisted to the other side for the backhand.
   */
  private spine(state: SnufferState, s: SnufferPose, hunch: number, backhand: boolean, rate: number, time: number, dt: number): void {
    const look = LOOKS[state];
    const writhe = state === 'scorched' || state === 'blaze' ? Math.sin(time * 6.5) * 0.16 : state === 'reeling' ? Math.sin(time * 5.5 + 0.8) * 0.2 : 0;
    // (Straight while its long arm is coiled or out: see `Look`.)
    const arm = state === 'grabWindup' || state === 'grab' || state === 'snagged' ? 0 : 1;
    const eased = this.eased;
    s.bend = eased.bend = damp(eased.bend, (look.bend + hunch * 0.22 - this.laugh * 0.3 + writhe) * arm, rate, dt);
    s.twist = eased.twist = damp(eased.twist, (backhand ? -look.twist : look.twist) + (state === 'reeling' ? Math.sin(time * 3.1) * 0.25 : 0), rate, dt);
  }

  /**
   * Airborne recoil and recovery. Body and Wicks share the simulation's pitch, bank, arch and drifting centre. The rest
   * is the motion's (Oct 14 2026, Ricardo: it fell "stiff as a shovel"): the spine arches back over the chest and
   * breathes there, the chest and head lag the fall and swing past it, the head lolls, the arms and hands go limp and
   * fall toward the ground, the coat hangs loose and billows as it goes over (`SnufferMotion.spine`, `limp`, `swoon`).
   */
  private fall(boss: SnufferBoss, s: SnufferPose, time: number): void {
    const fallen = boss.fallen, eased = this.eased;
    // (The eased pose follows it, so getting up eases on from where it lies.)
    s.lean = eased.lean = -boss.tipped;
    s.roll = eased.roll = boss.bank;
    const fall = boss.fall, air = 1 - fall.down;
    s.bend = eased.bend = -boss.arch + Math.sin(time * 1.7) * 0.07 * fallen * air;
    s.twist = eased.twist = Math.sin(time * 1.3 + 0.6) * 0.14 * fallen * air;
    s.downed = fall.down; s.thuds = fall.impacts; s.thud = fall.impact;
    s.spread = 0.25 * (1 - fallen);
  }

  /** Its draw's cone: drawn in as it rears back (bands running in toward it), bright once its aim is fixed and as it draws. */
  private drawMark(boss: SnufferBoss): void {
    const state = boss.state, mark = this.marks.draw;
    if (state !== 'drawWindup' && state !== 'draw') { mark.hide(); return; }
    const draw = SNUFFER.draw, progress = state === 'draw' ? (boss.stateTime * 2.2) % 1 : Math.min(1, boss.stateTime / draw.windup[boss.phase]);
    mark.set(boss.x, boss.z, boss.drawHeading, draw.range, progress, state === 'draw' ? 1 : boss.drawLocked ? 0.9 : 0.55);
  }

  /** Its face, embers, smoke, burning straw and tremble: wincing at each Wick that catches hold, flaring as its aim is fixed. */
  private face(boss: SnufferBoss, s: SnufferPose, dt: number, flinch: number): void {
    const state = boss.state, look = LOOKS[state];
    s.grin = damp(s.grin, look.grin - flinch * 0.6, 6, dt); s.brow = damp(s.brow, look.brow + flinch * 0.8, 6, dt); s.wide = damp(s.wide, look.wide + flinch * 0.5, 6, dt);
    // Its embers flare as its long arm's aim is fixed: the moment to get out of the lane.
    s.eyes = boss.locked ? 1.9 : state === 'grabWindup' ? 1.25 : 1;
    s.smoke = damp(s.smoke, boss.smoke * 1.1 + (state === 'scorched' ? 0.5 : 0), 5, dt);
    // Its straw blackens as it burns away, and flares while Wicks cling to it.
    s.burn = clamp((1 - boss.health) * 0.45 + boss.burning * 0.55 + (state === 'scorched' || state === 'blaze' ? 0.4 : 0) + flinch * 0.2, 0, 1);
    // Real flames: where the clinging crew has set its bare straw alight, all over as the fire takes its smoke, as its
    // coat blazes up, and as it reels beaten into the fire.
    const fire = state === 'blaze' || state === 'defeated' ? 1 : state === 'scorched' ? 0.45 + 0.4 * Math.min(1, boss.stateTime / SNUFFER.fire.scorch)
      : boss.exposed ? boss.burning * 0.65 + (state === 'toppled' ? 0.2 : 0) : 0;
    s.fire = damp(s.fire, fire, fire > s.fire ? 6 : 2, dt);
    s.ash = 0;
    s.heart = 1;
    s.talk = damp(s.talk, 0, 8, dt);
    s.stare = damp(s.stare, this.laugh > 0.3 ? 0.6 : 0, 3, dt);
    s.laugh = this.laugh;
    s.wink = 0; s.shut = 0;
    // A tremble: holding its breath frozen, writhing in the fire, struggling bare or on its back, coiling for a lunge.
    s.shake = Math.max(boss.shake, state === 'listen' ? 0.12 : 0, state === 'scorched' ? 0.7 : 0, state === 'exposed' ? 0.15 : 0, state === 'toppled' ? 0.45 : 0,
      state === 'grabWindup' ? boss.stateTime / Math.max(0.1, boss.windup) * 0.35 : 0, flinch * 0.6);
  }

  /** How far its arm reaches: drawn back and flung out by the look; its long arm out by how far the lunge has shot it. */
  private reach(boss: SnufferBoss, look: Look): number {
    if (boss.state === 'grab' || boss.state === 'snagged') return boss.armOut;
    if (boss.state === 'grabWindup') return look.reach * Math.min(1, boss.stateTime / 0.4);
    return look.reach;
  }

  /**
   * Its long arm, from the right shoulder (as the lean tips it) to the lane's end on the ground: how many arm lengths more
   * than a reach it stretches, as far as the lunge has shot it out.
   */
  private stretch(boss: SnufferBoss, lean: number): number {
    if (boss.armOut <= 0.01) return 0;
    const s = SNUFFER.scale, grab = SNUFFER.grab;
    const shoulderAhead = Math.sin(lean) * SNUFFER_ARM.shoulderY * s;
    const shoulderUp = boss.lift + (SNUFFER_ARM.hinge + Math.cos(lean) * SNUFFER_ARM.shoulderY) * s;
    const ahead = Math.max(0.5, grab.reach - grab.dash * Math.min(1, boss.armOut) - shoulderAhead), down = Math.max(0, shoulderUp - 0.25);
    const want = Math.sqrt(ahead * ahead + down * down) / (SNUFFER_ARM.length * s);
    return Math.max(0, (want - 1.85) * boss.armOut);
  }

  /**
   * The Hallow-fire's light on it (and its own straw's, burning): drawn light only, after the thorns' fires have set the
   * frame's count, so its dark coat reads against the dark woods.
   */
  lend(boss: SnufferBoss, world: NightWorld, time: number): void {
    if (!boss.present) return;
    const fires = world.fires, i = world.fireCount;
    const light = splatAt(fires, i);
    const toward = 0.35, s = SNUFFER.scale;
    light.x = boss.x + (boss.fireX - boss.x) * toward; light.z = boss.z + (boss.fireZ - boss.z) * toward;
    // (Above the ground, as every light's height is.)
    light.y = Math.max(0.6, boss.lift + 1.6 * s * (1 - boss.fallen * 0.7));
    light.radius = 4.5 * s; light.intensity = 1.7 + boss.burning * 0.9 + Math.sin(time * 9) * 0.06;
    world.fireCount = i + 1;
  }

  /** Moments that land on a change of state: a squash as it lands or slams down, a stretch as it rises, a cackle after a blow. */
  private changed(from: SnufferState, to: SnufferState): void {
    if (to === 'land' || (from === 'dive' && to === 'scorched') || to === 'snagged' || to === 'reeling') this.squash = -0.8;
    if (to === 'rise' || to === 'blaze' || to === 'grab') this.squash = 0.6;
    if (to === 'recover' || to === 'land' || to === 'gloat') this.laugh = 1;
    if (to === 'listen' && from === 'hush') this.laugh = 0.6;
  }

  /** The swoop's mark, its long arm's lane, the hush rolling out, and the fire's edge while its smoke still wraps it. */
  private mark(boss: SnufferBoss, time: number): void {
    const marks = this.marks, state = boss.state, radius = SNUFFER.swoop.radius;
    if (state === 'sweepWindup') marks.sweep.set(boss.x, boss.z, boss.heading, SNUFFER.sweep.reach * 1.1,
      boss.stateTime / boss.windup, 0.6 + 0.4 * Math.min(1, boss.stateTime / boss.windup));
    else marks.sweep.hide();
    this.drawMark(boss);
    if (boss.thrash >= 0) marks.slam.set(boss.bodyX, boss.bodyZ, 0, SNUFFER.slam.reach, 1 - boss.thrash / SNUFFER.slam.windup);
    else if (boss.toppled && boss.stateTime > SNUFFER.topple.time - SNUFFER.slam.windup)
      marks.slam.set(boss.bodyX, boss.bodyZ, 0, SNUFFER.slam.reach, 1 - (SNUFFER.topple.time - boss.stateTime) / SNUFFER.slam.windup);
    else marks.slam.hide();
    if (state === 'rise' || state === 'dive') {
      const coming = state === 'rise' ? Math.min(1, boss.stateTime / SNUFFER.swoop.rise) * 0.6 : 0.6 + 0.4 * boss.diveProgress;
      // Its shadow darkens as it comes down; a red rim round it and a ring closing in on its middle.
      marks.shadow.set(boss.markX, boss.markZ, radius * 1.05, 0.35 + coming * 0.45);
      marks.swoop.set(boss.markX, boss.markZ, radius, 1.4 + Math.sin(time * 14) * 0.4);
      marks.closing.set(boss.markX, boss.markZ, radius * (1 - coming) + 0.25, 1.6);
    } else { marks.shadow.set(0, 0, 0, 0); marks.swoop.set(0, 0, 0, 0); marks.closing.set(0, 0, 0, 0); }
    if (state === 'grabWindup' || (state === 'grab' && boss.armOut < 0.6)) {
      // The lane its arm will lunge down: faint as it starts to draw back, burning once its aim is fixed.
      const grab = SNUFFER.grab, sin = Math.sin(boss.laneHeading), cos = Math.cos(boss.laneHeading), lock = boss.locked || state === 'grab' ? 1 : 0;
      const grow = state === 'grab' ? 1 : Math.min(1, boss.stateTime / Math.max(0.1, boss.windup - grab.lock));
      const startX = boss.laneX + sin * 0.8, startZ = boss.laneZ + cos * 0.8;
      marks.lane.set(startX, startZ, boss.laneX + sin * grab.reach, boss.laneZ + cos * grab.reach, grab.width,
        (0.45 + grow * 0.75 + lock * (0.5 + Math.sin(time * 22) * 0.25)) * (state === 'grab' ? 1 - boss.armOut : 1), lock);
    } else marks.lane.set(0, 0, 0, 0, 0, 0, 0);
    if (state === 'hushWindup') marks.hush.set(boss.x, boss.z, 1 + Math.sin(time * 10) * 0.2, 1);
    else if (state === 'hush') marks.hush.set(boss.hushX, boss.hushZ, Math.max(0.3, boss.hushRadius), 1.8 * (1 - boss.hushRadius / SNUFFER.hush.reach) + 0.3);
    else marks.hush.set(0, 0, 0, 0);
    const swoopCrosses = (state === 'rise' || state === 'dive') && boss.smoke > 0.5;
    const lure = boss.smoke > 0.5 && state !== 'defeated' && state !== 'blaze' && (!boss.wary || swoopCrosses);
    marks.fire.set(boss.fireX, boss.fireZ, SNUFFER.fire.radius, lure ? (swoopCrosses ? 0.45 : 0.8) + Math.sin(time * 2.8) * 0.2 : 0);
  }
}
