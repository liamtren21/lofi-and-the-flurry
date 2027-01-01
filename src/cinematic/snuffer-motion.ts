import * as THREE from 'three';
import { HEART_AT, HEART_SCALE, Spring } from './actor-parts.js';
import type { SnufferGesture, SnufferPose } from './actors.js';
import { coatCloth } from './snuffer-rig.js';
import { CoatCloth } from './coat-cloth.js';
import { angleDelta, clamp, hypot2, smoothstep } from '../util/math.js';
import { SNUFFER } from '../config.js';

/** Where the body hinges (it hung on its post's pole here), and where the Heart Lantern hangs in the ribs (body space). */
const BODY_Y = 1.45, CAGE_Y = 0.36, HEART_Y = CAGE_Y + HEART_AT * HEART_SCALE;
/** Where the head sits on the body. */
const HEAD_Y = 1.12;
/**
 * Its spine (`SNUFFER.spine`; Oct 14 2026, Ricardo: on its back in the final battle it was "stiff as a shovel"): the
 * chest joint over the hinge (body space). Everything above the waist hangs from it in `ribs`, which keeps the body's
 * own coordinates, so the head, the arms and the Heart's cage sit where they always did and follow the bend.
 */
const CHEST_Y = SNUFFER.spine.chest;
/** Body-space anchors above this ride the chest (`ribs`), the rest the body. */
const RIBS_FROM = CHEST_Y + 0.2;
/** Where the chest joint sits over its root (model units, before its scale), for the asset's weights. */
export const SNUFFER_CHEST_JOINT = BODY_Y + CHEST_Y;
/** Finger roots along the hand, and how each finger sits (spread about the hand's axis, length). The third is the pointer. */
const FINGERS = [
  { z: -0.07, yaw: 0.3, length: 0.36 }, { z: -0.025, yaw: 0.1, length: 0.44 }, { z: 0.02, yaw: -0.08, length: 0.42 },
  { z: 0.062, yaw: -0.26, length: 0.34 }, { z: 0.06, yaw: -0.95, length: 0.24, thumb: true },
];
/** Each finger bends at its root and at its knuckle (this far along it); a curl shares out between the two. */
const KNUCKLE = 0.38, ROOT_SHARE = 0.4, KNUCKLE_SHARE = 1.0;
/** The sleeve's two halves (shoulder to elbow, elbow to cuff), and where the palm sits on the hand. */
const UPPER = 0.35, FOREARM = 0.35;
const PALM = new THREE.Vector3(0.04, -0.01, 0);
/** Where the shoulders hang off the body (the right one; the left mirrors it). */
const SHOULDER = new THREE.Vector3(0.24, 1.0, 0);
/**
 * For posing it from outside (the final battle's long arm): the right shoulder over its root (model units, before its
 * scale), the body's hinge height, and the arm's reach from shoulder to fingertips at its own length.
 */
export const SNUFFER_ARM = { shoulderX: SHOULDER.x, shoulderY: SHOULDER.y, hinge: BODY_Y, length: UPPER + FOREARM + 0.5 } as const;
/** Where the Heart Lantern hangs in its ribs, over its root (model units, before its scale). */
export const SNUFFER_CHEST = BODY_Y + HEART_Y;
/** Where its head's frame sits over its root at rest (model units): the imported sculpt's head is measured from here. */
export const SNUFFER_HEAD = BODY_Y + HEAD_Y;

type V3 = readonly [number, number, number];

/**
 * Where flames take hold of it (`firePoint`): round its hem and up its coat (body space), on its head and hat (head
 * space), and along each arm (the upper sleeve, the forearm, the hand: each in its own bone's frame, so they follow a
 * gesture). Each is lit once its share (`seed`) is under the pose's `fire`.
 */
const FIRE_ANCHORS: readonly { at: 'body' | 'head' | 'upper' | 'elbow' | 'hand'; side: number; p: V3; seed: number }[] = (() => {
  const list: { at: 'body' | 'head' | 'upper' | 'elbow' | 'hand'; side: number; p: V3; seed: number }[] = [];
  const ring = (y: number, r: number, count: number, turn: number, z = 0): void => {
    for (let i = 0; i < count; i++) { const a = turn + i / count * Math.PI * 2; list.push({ at: 'body', side: 0, p: [Math.sin(a) * r, y, Math.cos(a) * r * 0.8 + z], seed: 0 }); }
  };
  ring(-1.0, 0.36, 6, 0); ring(-0.6, 0.34, 6, 0.5); ring(-0.15, 0.32, 5, 0.2); ring(0.45, 0.28, 4, 0.8, 0.02);
  list.push({ at: 'body', side: 0, p: [0.26, 0.95, 0], seed: 0 }, { at: 'body', side: 0, p: [-0.26, 0.95, 0], seed: 0 });
  for (const p of [[0, 0.12, 0.12], [0.16, 0.24, 0], [-0.16, 0.24, 0], [0.05, 0.52, -0.05]] as V3[]) list.push({ at: 'head', side: 0, p, seed: 0 });
  for (const side of [1, -1]) for (const [at, p] of [['upper', [0.18, 0, 0]], ['elbow', [0.17, 0, 0]], ['hand', [0.12, 0, 0]]] as const) list.push({ at, side, p, seed: 0 });
  // Their shares: the hem and the arms catch first, the head last (a golden-ratio shuffle within each).
  return list.map((anchor, i) => ({ ...anchor, seed: Math.min(0.98, (anchor.p[1] + 1.1) / 2.9 * 0.55 + ((i * 0.618034) % 1) * 0.45) }));
})();
/** How many places flames can burn on it. */
export const FIRE_POINTS = FIRE_ANCHORS.length;
/**
 * A gesture for the right hand, in body space (+z ahead of it, +x its right; the left hand mirrors it): where the palm
 * goes, which way the fingers point and the palm faces, which way the elbow sticks out, how far each finger curls, and
 * how the fingers move.
 */
interface Hand {
  at: V3; fingers: V3; palm: V3; elbow: V3; curl: readonly number[]; motion: 'still' | 'wiggle' | 'drum' | 'rub';
  /** The left hand's own goals (body space, not mirrored), for a gesture both hands make on one side. */
  left?: { at: V3; fingers: V3; palm: V3; elbow: V3 };
}
/*
 * Fitted to the imported sculpt (Oct 11 2026, Ricardo: in the opening's close-ups "his hands are often in his face/hat";
 * measured with output/probes/snuffer-measure.mjs and output/tools/snuffer-hands-dump.json): in body space its face's
 * front stands at z 0.32 from y 1.25 to 1.40, its eyes at y 1.46, and the hat's brim from y 1.50 juts 0.58 forward and
 * 0.59 to each side. Every gesture keeps its fingertips in front of the face and under or outside the brim.
 */
const HANDS: Record<Exclude<SnufferGesture, 'rest'>, Hand> = {
  // The hand low before its chest, one long straw finger reaching up to the stitched lips (its tip just in front of them).
  shush: { at: [-0.03, 0.86, 0.47], fingers: [-0.04, 1, -0.16], palm: [-1, 0, 0.35], elbow: [1, -0.8, 0.1], curl: [1.35, 1.35, 0, 1.35, 1.0], motion: 'still' },
  // (Where it points is worked out each frame: at `aim`, or at the lens.)
  point: { at: [0, 0, 0], fingers: [0, 0, 1], palm: [0, -1, 0], elbow: [0.6, -1, -0.3], curl: [1.3, 1.25, 0, 1.3, 0.3], motion: 'still' },
  // A little finger wave by its cheek ("nighty-night").
  wave: { at: [0.62, 1.0, 0.32], fingers: [0.45, 1, 0.15], palm: [0, 0.1, 1], elbow: [1, -1, 0], curl: [0.25, 0.2, 0.2, 0.25, 0.45], motion: 'wiggle' },
  // Greedy rubbing before its chest.
  rub: { at: [0.07, 0.86, 0.44], fingers: [-0.2, 0.45, 1], palm: [-1, 0, 0], elbow: [0.8, -1, -0.2], curl: [0.75, 0.7, 0.7, 0.75, 0.5], motion: 'rub' },
  // Fingertips together, tapping, plotting.
  steeple: { at: [0.17, 0.84, 0.34], fingers: [-0.35, 0.6, 0.7], palm: [-1, 0, 0.1], elbow: [1, -0.6, -0.4], curl: [0.2, 0.12, 0.12, 0.2, 0.3], motion: 'drum' },
  // Claws raised beside its cheeks, under the brim, hooked at you.
  claw: { at: [0.5, 1.08, 0.34], fingers: [0.15, 0.55, 1], palm: [0, -0.35, 1], elbow: [1, -0.5, -0.2], curl: [0.95, 0.9, 0.9, 0.95, 0.75], motion: 'wiggle' },
  // A fist held high and out past the brim (what it holds hangs beside its face, not in front of it).
  raise: { at: [0.72, 1.46, 0.2], fingers: [0.2, 0.3, 1], palm: [-0.2, -1, 0], elbow: [1, -0.6, -0.2], curl: [1.25, 1.25, 1.25, 1.25, 0.8], motion: 'still' },
  // A palm turned up and out: "behold".
  open: { at: [0.7, 1.02, 0.3], fingers: [1, 0.25, 0.45], palm: [0, 1, 0.1], elbow: [0, -1, -0.4], curl: [0.15, 0.1, 0.1, 0.15, 0.25], motion: 'wiggle' },
  // Palms together by its right cheek, its head laid on them (tilt it that way): "let the old pumpkin snore".
  // (Palms under the cheek, fingers out to the side below the brim.)
  pillow: { at: [0.36, 1.12, 0.17], fingers: [0.7, 0.7, 0.15], palm: [-0.7, 0.7, 0], elbow: [1, -1, -0.2], curl: [0.1, 0.05, 0.05, 0.1, 0.3], motion: 'still',
    left: { at: [0.3, 1.1, 0.18], fingers: [0.7, 0.68, 0.14], palm: [0.7, -0.7, 0], elbow: [-0.3, -1, 0.6] } },
};

/** A damped spring on a point or a direction (a `Spring` per axis). */
class SpringVec {
  readonly value = new THREE.Vector3();
  private readonly axes: Spring[];
  constructor(stiffness: number, damping: number) { this.axes = [0, 1, 2].map(() => new Spring(stiffness, damping)); }
  step(goal: THREE.Vector3, dt: number): THREE.Vector3 { return this.value.set(this.axes[0].step(goal.x, dt), this.axes[1].step(goal.y, dt), this.axes[2].step(goal.z, dt)); }
  kick(x: number, y: number, z: number): void { this.axes[0].kick(x); this.axes[1].kick(y); this.axes[2].kick(z); }
  reset(to: THREE.Vector3): void { this.axes[0].reset(to.x); this.axes[1].reset(to.y); this.axes[2].reset(to.z); this.value.copy(to); }
}

/**
 * One arm: hung at the shoulder (the scene's own pose turns it: hanging, reaching, flung up), bending at the elbow and
 * the wrist for a gesture, five fingers jointed at root and knuckle. A gesture's goals ease in with a little overshoot.
 */
interface Arm {
  root: THREE.Group;
  /** The left arm is the right one mirrored across the body. */
  mirror: THREE.Group;
  upper: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Group;
  fingers: { root: THREE.Group; knuckle: THREE.Group }[];
  side: 1 | -1;
  at: SpringVec;
  point: SpringVec;
  palm: SpringVec;
  pole: SpringVec;
  weight: Spring;
  gesture: SnufferGesture;
}

const IDENTITY = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
const tm = new THREE.Matrix4(), inverse = new THREE.Matrix4();
const qUpper = new THREE.Quaternion(), qBend = new THREE.Quaternion(), qFore = new THREE.Quaternion(), qHand = new THREE.Quaternion(), qWrist = new THREE.Quaternion();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3(), v6 = new THREE.Vector3();
const r1 = new THREE.Vector3(), r2 = new THREE.Vector3(), r3 = new THREE.Vector3(), r4 = new THREE.Vector3(), r5 = new THREE.Vector3(), r6 = new THREE.Vector3();
const goalAt = new THREE.Vector3(), goalPoint = new THREE.Vector3(), goalPalm = new THREE.Vector3(), goalPole = new THREE.Vector3();
const lensBody = new THREE.Vector3(), aimBody = new THREE.Vector3();

/**
 * Two-bone reach from the shoulder (the origin) to `wrist`, the elbow out toward `pole`: the upper arm's turn (from
 * along +x) into `upper`, and the elbow's bend about the upper arm's own z, returned. Out of reach, the arm points at it.
 */
function reach(wrist: THREE.Vector3, pole: THREE.Vector3, upper: THREE.Quaternion): number {
  const span = clamp(wrist.length(), Math.abs(UPPER - FOREARM) + 0.02, UPPER + FOREARM - 1e-3);
  const toward = r1.copy(wrist).normalize();
  const cos = clamp((UPPER * UPPER + span * span - FOREARM * FOREARM) / (2 * UPPER * span), -1, 1), sin = Math.sqrt(1 - cos * cos);
  const across = r2.copy(pole).addScaledVector(toward, -pole.dot(toward));
  if (across.lengthSq() < 1e-8) across.set(0, -1, 0).addScaledVector(toward, toward.y);
  across.normalize();
  const along = r3.copy(toward).multiplyScalar(cos).addScaledVector(across, sin);
  const fore = r4.copy(toward).multiplyScalar(span).addScaledVector(along, -UPPER).normalize();
  const bend = Math.acos(clamp(along.dot(fore), -1, 1));
  const axis = r5.crossVectors(along, fore);
  if (axis.lengthSq() < 1e-8) axis.crossVectors(along, across);
  axis.normalize();
  upper.setFromRotationMatrix(tm.makeBasis(along, r6.crossVectors(axis, along), axis));
  return bend;
}

const qRibs = new THREE.Quaternion(), qLimp = new THREE.Quaternion(), down = new THREE.Vector3(), sideways = new THREE.Vector3(), ahead = new THREE.Vector3();
const shoulder = new THREE.Vector3();
/** An arm from shoulder to fingertips, hanging (model units). */
const ARM_LENGTH = UPPER + FOREARM + 0.42;
const ARM_AXIS = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)];

/** Pose-driven acting shared by every imported detail level. No render geometry is constructed here. */
export class SnufferMotion {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  /** The chest joint (`CHEST_Y` over the hinge), and under it everything above the waist in the body's own coordinates. */
  readonly chest = new THREE.Group();
  readonly ribs = new THREE.Group();
  readonly head = new THREE.Group();
  readonly rightArm: THREE.Group;
  readonly leftArm: THREE.Group;
  readonly frames = new Map<string, THREE.Object3D>();
  readonly cloth = new CoatCloth(coatCloth());
  private readonly arms: Arm[] = [];
  private billow = 0;
  blinkL = 0;
  blinkR = 0;
  eyeLevel = 0;

  constructor() {
    this.body.position.y = BODY_Y; this.root.add(this.body);
    this.chest.position.y = CHEST_Y; this.chest.rotation.order = 'YXZ'; this.body.add(this.chest);
    this.ribs.position.y = -CHEST_Y; this.chest.add(this.ribs);
    this.head.position.y = HEAD_Y; this.head.rotation.order = 'YXZ'; this.ribs.add(this.head);
    this.frames.set('Root', this.root); this.frames.set('Torso', this.body); this.frames.set('Chest', this.ribs); this.frames.set('Head', this.head);
    this.rightArm = this.buildArm(1); this.leftArm = this.buildArm(-1);
  }

  // Motion state, eased from how the pose moves it.
  private lastLift = 0;
  private rise = 0;
  private ready = false;
  private readonly land = new Spring(70, 7);
  private readonly flop = new Spring(36, 3.4);
  private readonly nod = new Spring(90, 8);
  private readonly snapTilt = new Spring(150, 11);
  private readonly snapTurn = new Spring(120, 10);
  private readonly coat = new Spring(30, 4);
  /** Cartoon squash and stretch, springy so it jiggles as it settles. */
  private readonly squash = new Spring(220, 9);
  private snapAt = 0;
  /** The spine's lag behind the body (pitch, roll, its heading unwrapped), and the neck's behind the chest. */
  private readonly spinePitch = new Spring();
  private readonly spineRoll = new Spring();
  private readonly spineYaw = new Spring();
  private readonly neckPitch = new Spring();
  private readonly neckRoll = new Spring();
  private yaw = 0;
  private spineReady = false;
  /** The neck's lag this frame (added to the head's own turn in `face`). */
  private readonly neck = { pitch: 0, roll: 0, limp: 0 };
  /** Where each arm falls as it goes limp (world space, swinging), and how limp it was last frame. */
  private readonly hangs = [new SpringVec(24, 3.4), new SpringVec(24, 3.4)];
  private limpWas = 0;
  private leanWas = 0;
  /** How fast it is going over (radians a second, eased): the air under the coat as it falls. */
  private tumble = 0;
  /** Its blows against the ground seen so far (`SnufferPose.thuds`), and the coat's flap from the last (fading). */
  private thuds = 0;
  private flap = 0;
  /** How fast it flies (m/s, eased), and its velocity over the ground, from where it was last frame. */
  speed = 0;
  vx = 0;
  vz = 0;
  private readonly last = { x: 0, z: 0 };
  private tilt = 0;
  private turn = 0;
  private watch = 0;
  private lastEyes = 0;
  mouth = 0;
  smile = 0;
  private blinkAt = 2;
  private blinkFrom = -1;

  private buildArm(side: 1 | -1): THREE.Group {
    const root = new THREE.Group(); root.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z); this.ribs.add(root);
    const mirror = new THREE.Group(); mirror.scale.x = side; mirror.updateMatrix(); root.add(mirror);
    const upper = new THREE.Group(); mirror.add(upper);
    const elbow = new THREE.Group(); elbow.position.x = UPPER; upper.add(elbow);
    const hand = new THREE.Group(); hand.position.set(FOREARM, 0, 0); elbow.add(hand);
    const fingers: Arm['fingers'] = [];
    for (const [i, spec] of FINGERS.entries()) {
      const finger = new THREE.Group(); finger.position.set(0.02, -0.01, spec.z); finger.rotation.y = spec.yaw; hand.add(finger);
      const l = spec.length, crook = spec.thumb ? 0.03 : 0.05, knot = new THREE.Vector3(l * KNUCKLE, -crook * 0.4, 0);
      // Long, knuckled, a little crooked: two bends and a frayed point, twine bound round the knuckle.
      
      const knuckle = new THREE.Group(); knuckle.position.copy(knot); finger.add(knuckle);
      fingers.push({ root: finger, knuckle });
      const tag = side > 0 ? 'R' : 'L';
      this.frames.set(`Finger${tag}${i}_0`, finger); this.frames.set(`Finger${tag}${i}_1`, knuckle);
    }
    const tag = side > 0 ? 'R' : 'L';
    this.frames.set('UpperArm' + tag, upper); this.frames.set('Forearm' + tag, elbow); this.frames.set('Hand' + tag, hand);
    this.arms.push({ root, mirror, upper, elbow, hand, fingers, side, at: new SpringVec(170, 15), point: new SpringVec(170, 15), palm: new SpringVec(170, 15),
      pole: new SpringVec(120, 14), weight: new Spring(170, 15), gesture: 'rest' });
    return root;
  }

  update(pose: SnufferPose, ground: number, time: number, dt: number, watch: { x: number; z: number } | null, lens: THREE.Vector3 | null = null): void {
    // Alive: eyes lit or smoking. Even dead on its post, the wind still stirs its straw and sleeves a little.
    const alive = Math.min(1, pose.eyes + pose.smoke), stir = Math.max(alive, 0.3);
    // Its embers catching: the head jerks round at once.
    if (pose.eyes > 0.45 && this.lastEyes <= 0.45) { this.snapTurn.kick(-3); this.nod.kick(-2); this.snapAt = time + 1.2; }
    this.lastEyes = pose.eyes;
    // Flying: an uneasy float, two slow swells out of step (stilled while it reaches, so its fist finds its mark).
    const fly = pose.fly, free = 1 - pose.swoon, still = (1 - Math.min(1, Math.abs(pose.reach))) * free;
    const float = fly * still * (Math.sin(time * 1.15) * 0.065 + Math.sin(time * 0.43 + 1) * 0.045);
    this.root.position.set(pose.x, ground + pose.lift + float, pose.z);
    this.root.rotation.set(0, pose.heading, 0);
    this.root.scale.setScalar(pose.scale);
    const invDt = this.ready ? 1 / Math.max(dt, 1e-3) : 0;
    const rawVx = (pose.x - this.last.x) * invDt, rawVz = (pose.z - this.last.z) * invDt;
    const moved = hypot2(rawVx, rawVz), blend = 1 - Math.exp(-dt * 8);
    if (moved < 25) {
      this.vx += (rawVx - this.vx) * blend;
      this.vz += (rawVz - this.vz) * blend;
      this.speed += (Math.min(14, moved) - this.speed) * (1 - Math.exp(-dt * 6));
    } else {
      this.vx = this.vz = this.speed = 0;
      this.cloth.reset(); this.spineReady = false;
    }
    this.last.x = pose.x; this.last.z = pose.z;
    // Hops: stretch going up, squash as it lands, the body dipping at its hinge, the arms flopping after.
    if (!this.ready) {
      this.ready = true; this.lastLift = pose.lift; this.mouth = 0; this.smile = pose.grin;
      for (const spring of [this.land, this.flop, this.nod, this.coat, this.squash]) spring.reset();
      for (const arm of this.arms) arm.weight.reset(pose[arm.side > 0 ? 'right' : 'left'] === 'rest' ? 0 : 1);
    }
    const rise = (pose.lift - this.lastLift) / Math.max(dt, 1e-3);
    this.rise += (rise - this.rise) * (1 - Math.exp(-dt * 14));
    // (Not while it streaks along: skimming the ferns in its swoop, its root dips under the ground.)
    if (fly < 0.5 && this.lastLift > 0.025 && pose.lift <= 0.025 && this.rise < -0.3 && this.speed < 2) { this.land.kick(-2.2); this.flop.kick(-3.5); this.nod.kick(2.5); this.coat.kick(5); }
    this.lastLift = pose.lift;
    // A cackle bounces it at the shoulders; hop-stretch only applies when grounded on its pole (1 - fly).
    const cackle = pose.laugh * Math.abs(Math.sin(time * 9.5)), grounded = 1 - fly;
    const land = this.land.step(0, dt), stretch = free * (grounded * Math.max(-0.1, Math.min(0.12, this.rise * 0.07)) + land * 0.6 + this.squash.step(pose.squash * 0.38, dt));
    this.body.position.y = BODY_Y + land * 0.22 + cackle * 0.035;
    this.body.scale.set(1 / Math.sqrt(1 + stretch), 1 + stretch, 1 / Math.sqrt(1 + stretch));
    // The coat billows while it flies, more as it speeds along (the air under it, on its cloth: see `step` below).
    this.billow = Math.min(1.3, Math.max(0, this.coat.step(Math.min(1, Math.abs(this.rise) * 0.35 * grounded), dt)) + fly * (0.2 + Math.min(0.65, this.speed * 0.1) + Math.sin(time * 2.3) * 0.05));
    // A slow, unnatural poise when still; a shudder while its straw burns; a tremble of fury or glee.
    const sway = Math.sin(time * 0.65) * 0.014 * stir, shudder = Math.sin(time * 41) * 0.025 * pose.burn + Math.sin(time * 47) * 0.02 * pose.shake;
    // In flight it leans into its way like a hunting bird, banking cleanly without side-to-side waddling.
    const hunt = fly * Math.max(0, Math.min(0.32, this.speed * 0.065) - Math.max(0, pose.lean));
    const drift = fly * Math.sin(time * 0.48 + 0.7) * 0.018 * stir * (1 - Math.min(1, this.speed * 0.22));
    this.body.rotation.set(pose.lean + (hunt + shudder) * free, 0, pose.roll + (sway + drift + Math.sin(time * 37) * 0.02 * pose.burn + Math.sin(time * 53) * 0.025 * pose.shake) * free);
    this.spine(pose, pose.lean + hunt * free, pose.roll + (sway + drift) * free, dt);
    // It keeps its head turned toward the little Keeper while they are near.
    if (watch) {
      const bearing = Math.atan2(watch.x - pose.x, watch.z - pose.z) - pose.heading, near = (watch.x - pose.x) ** 2 + (watch.z - pose.z) ** 2 < 196 ? 1 : 0;
      this.watch += (Math.max(-0.9, Math.min(0.9, angleDelta(0, bearing))) * near - this.watch) * Math.min(1, dt * 1.1);
    }
    // Only `root -> body -> chest -> ribs` is needed here (cloth step, lens/aim local transform, limp shoulders);
    // `SnufferAsset.update` updates the posed head/arms and bones afterward.
    this.ribs.updateWorldMatrix(true, false);
    // The coat's cloth, carried by the body as it is now: it lags, swings and settles of itself.
    this.cloth.wind.x = -this.vx * 0.45; this.cloth.wind.z = -this.vz * 0.45;
    // Swooning, the coat hangs loose with its weight and the air under it billows it as it goes over.
    const lean = this.body.rotation.x, rate = this.ready ? Math.abs(lean - this.leanWas) * invDt : 0;
    this.leanWas = lean;
    this.tumble += (Math.min(3, rate) - this.tumble) * (1 - Math.exp(-dt * 6));
    this.cloth.slack = pose.swoon;
    this.flap = Math.max(0, this.flap - dt * 2.5);
    this.cloth.step(this.body.matrixWorld, dt, time, this.billow + Math.min(0.9, this.tumble * 0.45) * pose.swoon + this.flap);
    // (Where the lens and the aim are, in the frame the head and the arms hang from.)
    if (lens) this.ribs.worldToLocal(lensBody.copy(lens));
    else lensBody.set(0, HEAD_Y + 0.3, 4);
    this.face(pose, time, dt, alive, cackle);
    // Arms: reaching (the right forward and down), flung up (both), and flopping after every landing.
    const flop = this.flop.step(Math.max(-0.4, Math.min(0.4, -this.rise * 0.18 * grounded)), dt);
    const hang = Math.sin(time * 1.3) * 0.04 * stir + Math.sin(time * 19) * 0.05 * pose.laugh;
    // Off its crossbar the empty sleeves droop forward, swaying out of step (not while flung up or reaching).
    const droop = fly * (1 - Math.min(1, pose.spread)) * still, swing = droop * Math.sin(time * 0.9) * 0.08, swing2 = droop * Math.sin(time * 0.8 + 2.1) * 0.08;
    this.rightArm.rotation.set(0, -pose.reach * 1.45 - droop * 0.38, -0.08 + pose.spread * 0.9 - pose.reach * 0.38 + flop + hang - droop * 0.78 + swing);
    // A thief's arm: it stretches out, straw unravelling, as far as it needs to reach (and draws back to size).
    this.rightArm.scale.set(1 + Math.max(0, pose.reach) * 0.85 + pose.stretch, 1, 1);
    this.leftArm.rotation.set(0, pose.reach * 0.25 + droop * 0.38, 0.08 - pose.spread * 0.9 - flop - hang + droop * 0.78 - swing2);
    this.limp(pose.swoon, dt, ground, pose.scale);
    if (pose.aim) this.ribs.worldToLocal(aimBody.set(pose.aim.x, pose.aim.y, pose.aim.z));
    else aimBody.copy(lensBody);
    for (const arm of this.arms) {
      this.act(arm, arm.side > 0 ? pose.right : pose.left, time, dt, droop * (1 - Math.min(1, pose.reach + pose.spread + pose.stretch)));
      // Limp, each elbow gives and each hand hangs from its wrist, swinging a little out of step.
      if (pose.swoon > 0.001) {
        const k = pose.swoon, side = arm.side;
        arm.elbow.rotation.z += k * (0.42 + Math.sin(time * 1.6 + side) * 0.08);
        arm.hand.rotation.z -= k * (0.55 + Math.sin(time * 1.9 + side * 2) * 0.1);
      }
    }
    this.curl(time, pose, stir, droop);

    // Keep the painted amber cores visibly incandescent after the night renderer tones and fogs them.
    this.eyeLevel = pose.eyes * (0.85 + Math.sin(time * 13) * 0.1 + Math.sin(time * 31) * 0.05) * 8;
  }

  /**
   * The head and the face: long stillness, then a subtle shift to a new angle, turned toward the little Keeper, or to
   * the lens as it stares; the jaw dropping with its voice (or a cackle), the grin, the brows, each ember narrowing,
   * popping or winking, and now and then a quick blink.
   */
  private face(pose: SnufferPose, time: number, dt: number, alive: number, cackle: number): void {
    if (time > this.snapAt) {
      this.snapAt = time + 2.5 + Math.random() * 3.5;
      this.tilt = (Math.random() - 0.5) * 0.2; this.turn = (Math.random() - 0.5) * 0.22;
    }
    const flightCalm = 1 - Math.min(0.85, this.speed * 0.2);
    const tilt = this.snapTilt.step(this.tilt * alive * flightCalm, dt), turn = this.snapTurn.step(this.turn * alive * flightCalm, dt);
    const nod = this.nod.step(0, dt);
    // The jaw opens fast and shuts a little slower, as a mouth does.
    const open = Math.max(pose.talk, pose.laugh * (0.35 + 0.55 * cackle));
    this.mouth += (open - this.mouth) * (1 - Math.exp(-dt * (open > this.mouth ? 32 : 15)));
    this.smile += (pose.grin - this.smile) * (1 - Math.exp(-dt * 10));
    // The head toward the lens (from about its eyes), and thrown back in a cackle; a small nod on its loud words.
    const dx = lensBody.x, dy = lensBody.y - HEAD_Y - 0.32, dz = lensBody.z;
    const toward = clamp(Math.atan2(dx, dz), -1.35, 1.35), up = clamp(Math.atan2(dy, hypot2(dx, dz)), -0.65, 0.7), stare = pose.stare;
    const restX = -0.1 + nod * 0.12 + Math.sin(time * 0.9) * 0.03 * alive;
    const limp = this.neck.limp, restY = (turn + this.watch * alive) * (1 - pose.reach * 0.6) * (1 - limp), lag = 1 - stare;
    this.head.rotation.set(restX + (-up - restX) * stare - pose.laugh * 0.26 - cackle * 0.06 + this.mouth * 0.05 + this.neck.pitch * lag,
      restY + (toward + turn * 0.18 - restY) * stare, pose.tilt + tilt * (1 - stare * 0.85) + this.neck.roll * lag);
    // Embers: narrowed in a glare, popped wide, the wide one shut in a wink; a blink now and then.
    if (time > this.blinkAt) { this.blinkFrom = time; this.blinkAt = time + 2.6 + Math.random() * 3.2; }
    const blink = Math.max(0, 1 - Math.abs(time - this.blinkFrom - 0.08) / 0.08) * alive;
    this.blinkL = Math.max(blink, pose.shut);
    // The imported concept's wide eye is on the opposite side of the former generated head.
    this.blinkR = Math.max(blink, pose.shut, pose.wink);
  }

  /**
   * A hand acting a gesture: its goals (body space, the left hand's mirrored) ease toward the gesture's with a little
   * overshoot, and the arm bends at the shoulder, elbow and wrist to put the palm there (two-bone reach in the arm's
   * own frame, as the scene's pose hangs it this frame), blended over that pose by how far the gesture has come in.
   */
  private act(arm: Arm, gesture: SnufferGesture, time: number, dt: number, hover: number): void {
    const side = arm.side;
    if (gesture !== 'rest') {
      const hand = HANDS[gesture];
      if (gesture === 'point') {
        // At its aim from the shoulder, the arm all but straight.
        const shoulder = v1.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
        const way = v2.copy(aimBody).sub(shoulder);
        if (way.lengthSq() < 1e-4) way.set(0, 0, 1);
        way.normalize();
        goalAt.copy(shoulder).addScaledVector(way, 0.66); goalPoint.copy(way);
        goalPalm.set(0, -1, 0).addScaledVector(way, way.y).normalize();
      } else if (side < 0 && hand.left) {
        const own = hand.left;
        goalAt.set(...own.at); goalPoint.set(...own.fingers).normalize(); goalPalm.set(...own.palm).normalize();
      } else {
        goalAt.set(hand.at[0] * side, hand.at[1], hand.at[2]);
        goalPoint.set(hand.fingers[0] * side, hand.fingers[1], hand.fingers[2]).normalize();
        goalPalm.set(hand.palm[0] * side, hand.palm[1], hand.palm[2]).normalize();
      }
      if (side < 0 && hand.left) goalPole.set(...hand.left.elbow).normalize();
      else goalPole.set(hand.elbow[0] * side, hand.elbow[1], hand.elbow[2]).normalize();
      // From rest, it starts on the gesture (no sweep in from wherever the last one was).
      if (arm.weight.value < 0.02) { arm.at.reset(goalAt); arm.point.reset(goalPoint); arm.palm.reset(goalPalm); arm.pole.reset(goalPole); }
      arm.gesture = gesture;
    }
    const weight = clamp(arm.weight.step(gesture === 'rest' ? 0 : 1, dt), 0, 1.15);
    if (gesture !== 'rest') { arm.at.step(goalAt, dt); arm.point.step(goalPoint, dt); arm.palm.step(goalPalm, dt); arm.pole.step(goalPole, dt); }
    if (weight < 0.002) {
      arm.upper.quaternion.identity();
      arm.elbow.rotation.set(0, 0, hover * (0.12 + Math.sin(time * 1.1 + side) * 0.055));
      arm.hand.rotation.set(Math.sin(time * 0.9 + side * 2) * hover * 0.07, 0, -hover * (0.1 + Math.sin(time * 1.1 + side - 0.6) * 0.055));
      return;
    }
    // Greedy rubbing: the hands slide over each other.
    const at = v1.copy(arm.at.value);
    if (arm.gesture === 'rub') { at.y += Math.sin(time * 11) * 0.028 * side; at.z += Math.cos(time * 11) * 0.014; }
    // Into the arm's own frame as it hangs now (mirrored for the left).
    arm.root.updateMatrix();
    inverse.multiplyMatrices(arm.root.matrix, arm.mirror.matrix).invert();
    const point = v2.copy(arm.point.value).transformDirection(inverse);
    const palm = v3.copy(arm.palm.value).transformDirection(inverse);
    // The hand's frame: fingers along +x, the palm facing -y (the way the fingers curl).
    const y = v4.copy(palm).addScaledVector(point, -palm.dot(point)).negate();
    if (y.lengthSq() < 1e-6) y.set(0, 1, 0).addScaledVector(point, -point.y);
    y.normalize();
    const z = v5.crossVectors(point, y).normalize();
    y.crossVectors(z, point);
    qHand.setFromRotationMatrix(tm.makeBasis(point, y, z));
    // The wrist goes where the palm lands, less where the palm sits on the hand.
    const wrist = at.applyMatrix4(inverse).sub(v6.copy(PALM).applyQuaternion(qHand));
    const bend = reach(wrist, v2.copy(arm.pole.value).transformDirection(inverse), qUpper);
    qBend.setFromAxisAngle(Z, bend);
    qFore.multiplyQuaternions(qUpper, qBend);
    qWrist.copy(qFore).invert().multiply(qHand);
    const w = Math.min(1, weight);
    arm.upper.quaternion.slerpQuaternions(IDENTITY, qUpper, w);
    arm.elbow.quaternion.setFromAxisAngle(Z, bend * w);
    arm.hand.quaternion.slerpQuaternions(IDENTITY, qWrist, w);
  }

  /**
   * Fingers ripple one after another, splay as the arm reaches, close round what it grips; in flight they hook into
   * claws. A gesture takes them over as it comes in: a finger held straight, a little wave, tapping, rubbing. A curl
   * bends each finger at its root and its knuckle.
   */
  private curl(time: number, pose: SnufferPose, alive: number, claw: number): void {
    for (const [side, arm] of this.arms.entries()) {
      const fingers = arm.fingers, reach = side === 0 ? pose.reach : 0, weight = clamp(arm.weight.value, 0, 1);
      const hand = arm.gesture === 'rest' ? null : HANDS[arm.gesture];
      for (let i = 0; i < fingers.length; i++) {
        const ripple = 0.3 + claw * 0.4 + Math.sin(time * 2.2 - i * 0.75 + side * 1.7) * 0.25 * alive + Math.sin(time * 7.3 + i * 2.1) * 0.04 * alive;
        const open = ripple + (-0.25 - ripple) * smoothstep(0.2, 0.8, reach);
        let curl = open + (1.25 - open) * pose.grip * (side === 0 ? 1 : 0.4);
        // Limp, the straw fingers fall open, a little crooked.
        curl += (0.18 + i * 0.05 - curl) * pose.swoon;
        if (hand && weight > 0.001) {
          const thumb = FINGERS[i].thumb ? 0.5 : 1;
          let acted = hand.curl[i];
          if (hand.motion === 'wiggle') acted += Math.sin(time * 11 - i * 0.9) * 0.38 * thumb;
          else if (hand.motion === 'drum') acted += Math.max(0, Math.sin(time * 13 - i * 1.2)) * 0.35 * thumb;
          else if (hand.motion === 'rub') acted += Math.sin(time * 11 + i) * 0.12;
          else if (acted < 0.05) acted += Math.sin(time * 23 + i) * 0.02;
          curl += (acted - curl) * weight;
        }
        const finger = fingers[i], thumb = FINGERS[i].thumb;
        finger.root.rotation.z = -curl * ROOT_SHARE * (thumb ? 0.6 : 1);
        finger.root.rotation.x = thumb ? -curl * 0.5 : 0;
        finger.knuckle.rotation.z = -curl * KNUCKLE_SHARE * (thumb ? 0.6 : 1);
      }
    }
  }

  /**
   * The spine: the chest follows the body's own pitch, roll and turn (`steadyPitch`, `steadyRoll`: without the
   * shudders, which it shares) on springs, over the bend and twist the pose asks for, so it lags a lurch, a whirl or a
   * fall and swings past it; softer the more it swoons, all but limp on its back. Not while its arm reaches (the theft's
   * and the long arm's reach are measured from its shoulder as the bend leaves it). Then the neck lags the chest the
   * same way, its head lolling back and toward the ground as it swoons.
   */
  private spine(pose: SnufferPose, steadyPitch: number, steadyRoll: number, dt: number): void {
    const limp = pose.swoon, follow = 1 - Math.min(1, Math.abs(pose.reach) + pose.stretch);
    this.yaw += angleDelta(this.yaw, pose.heading);
    // Struck the ground since last frame (its fall, `ToppleFall`): the jolt runs through it.
    if (pose.thuds !== this.thuds) { this.thuds = pose.thuds; if (pose.thud > 0) this.jolt(Math.min(1.5, pose.thud / 6)); }
    if (!this.spineReady) {
      this.spineReady = true;
      this.spinePitch.reset(steadyPitch + pose.bend); this.spineRoll.reset(steadyRoll); this.spineYaw.reset(this.yaw + pose.twist);
      this.neckPitch.reset(steadyPitch + pose.bend); this.neckRoll.reset(steadyRoll);
    }
    const stiff = 70 - 46 * limp, damping = 7.5 - 4.2 * limp;
    const pitch = this.spinePitch.step(steadyPitch + pose.bend, dt, stiff, damping) - steadyPitch;
    const roll = this.spineRoll.step(steadyRoll, dt, stiff, damping) - steadyRoll;
    const twist = this.spineYaw.step(this.yaw + pose.twist, dt, stiff * 0.7, damping) - this.yaw;
    const bend = clamp(pose.bend + (pitch - pose.bend) * follow, -1.05, 0.85);
    const turn = clamp(pose.twist + (twist - pose.twist) * follow, -0.75, 0.75), lean = clamp(roll * follow, -0.5, 0.5);
    this.chest.rotation.set(bend, turn, lean);
    // The neck: the head lags the chest, and swooning lolls back (and toward the ground as it banks).
    const chestPitch = steadyPitch + bend, chestRoll = steadyRoll + lean;
    const nStiff = 95 - 68 * limp, nDamping = 9 - 5.4 * limp;
    // (On the ground its hat will not let it fall back: the head tips forward against it and rolls to one side.)
    const grounded = pose.downed, side = steadyRoll < 0 ? -1 : 1;
    const neckPitch = this.neckPitch.step(chestPitch - 0.5 * limp * (1 - grounded) + 0.3 * grounded, dt, nStiff, nDamping) - chestPitch;
    const neckRoll = this.neckRoll.step(chestRoll + steadyRoll * 1.6 * limp * (1 - grounded) + 0.38 * side * grounded, dt, nStiff, nDamping) - chestRoll;
    const freedom = 0.35 + 0.65 * limp;
    this.neck.pitch = clamp(neckPitch * freedom * follow, -0.95, 0.6);
    this.neck.roll = clamp(neckRoll * freedom * follow, -0.6, 0.6);
    this.neck.limp = limp;
  }

  /**
   * A blow against the ground (`k` 0..1.5, by how hard it struck): the jolt runs through it like a rag doll's, its chest
   * and head bouncing up off the ground, both arms flung up to flop back down, its body squashed, its coat flapping.
   */
  private jolt(k: number): void {
    this.spinePitch.velocity += 2.6 * k; this.neckPitch.velocity += 5 * k; this.neckRoll.velocity += (this.thuds % 2 ? 2 : -2) * k;
    for (const spring of this.hangs) spring.kick(0, 5.5 * k, 0);
    this.squash.kick(-5 * k);
    this.flap = Math.max(this.flap, 0.9 * k);
  }

  /**
   * Swooning, the arms go limp: each falls toward the ground from its shoulder, a little out from its side (off the
   * coat), on a slow spring in the world (so as it goes over they swing up past it before they drop, and swing as it
   * bounces), blended over the pose's own hold by how far it has swooned. They never reach through the ground under
   * it (`ground`, metres): lying there, they splay out over it.
   */
  private limp(limp: number, dt: number, ground: number, scale: number): void {
    if (limp < 0.001) { this.limpWas = 0; return; }
    this.ribs.updateWorldMatrix(true, false);
    // (Its world turn without its size or squash: the matrix carries both.)
    this.ribs.getWorldQuaternion(qRibs);
    sideways.set(1, 0, 0).applyQuaternion(qRibs); ahead.set(0, 0, 1).applyQuaternion(qRibs);
    for (let index = 0; index < this.arms.length; index++) {
      const arm = this.arms[index], spring = this.hangs[index], axis = ARM_AXIS[index];
      // (From where the arm points as it starts to go.)
      if (this.limpWas < 0.001) {
        arm.root.updateWorldMatrix(false, false);
        spring.reset(down.copy(axis).transformDirection(arm.root.matrixWorld));
      }
      down.set(0, -1, 0).addScaledVector(sideways, arm.side * 0.55).addScaledVector(ahead, 0.18).normalize();
      // How far below level it can fall from its shoulder before its hand would be in the ground.
      arm.root.getWorldPosition(shoulder);
      const room = (shoulder.y - ground - 0.12 * scale) / (ARM_LENGTH * scale), most = room >= 1 ? Math.PI / 2 : Math.asin(Math.max(-0.3, room));
      const level = Math.hypot(down.x, down.z), drop = Math.atan2(-down.y, level);
      if (drop > most && level > 1e-4) {
        const c = Math.cos(most) / level;
        down.set(down.x * c, -Math.sin(most), down.z * c);
      }
      const fall = spring.step(down, dt);
      down.copy(fall).normalize().applyQuaternion(qLimp.copy(qRibs).invert());
      qLimp.setFromUnitVectors(axis, down);
      arm.root.quaternion.slerp(qLimp, limp);
    }
    this.limpWas = limp;
  }

  /** Where the right hand holds what it grips (world space, this frame). */
  handPoint(out: THREE.Vector3): THREE.Vector3 {
    const hand = this.arms[0].hand;
    hand.updateWorldMatrix(true, false);
    return out.set(0.24, -0.06, 0).applyMatrix4(hand.matrixWorld);
  }

  /** About where the heart hangs in its ribs for a pose (world space), without posing the model: its lean and sway are left out. */
  chestAt(pose: SnufferPose, ground: number, out: THREE.Vector3): THREE.Vector3 {
    const scale = pose.scale;
    return out.set(pose.x + Math.sin(pose.heading) * 0.04 * scale, ground + pose.lift + (BODY_Y + HEART_Y) * scale, pose.z + Math.cos(pose.heading) * 0.04 * scale);
  }

  /** The heart of the cage in its ribs (world space, this frame). */
  chestPoint(out: THREE.Vector3): THREE.Vector3 {
    this.ribs.updateWorldMatrix(true, false);
    return out.set(0, HEART_Y, 0.04).applyMatrix4(this.ribs.matrixWorld);
  }

  /**
   * The `index`th place a flame can burn on it, in world space as posed this frame (into `out`); returns its share of
   * the fire (lit once the pose's `fire` passes it).
   */
  firePoint(index: number, out: THREE.Vector3): number {
    const anchor = FIRE_ANCHORS[index];
    const arm = anchor.side ? this.arms[anchor.side > 0 ? 0 : 1] : null;
    const frame = anchor.at === 'body' ? anchor.p[1] > RIBS_FROM ? this.ribs : this.body : anchor.at === 'head' ? this.head : arm ? arm[anchor.at] : this.body;
    out.set(anchor.p[0], anchor.p[1], anchor.p[2]).applyMatrix4(frame.matrixWorld);
    return anchor.seed;
  }

  /** Forget its motion (a new scene). */
  reset(): void { this.ready = false; this.spineReady = false; this.limpWas = 0; this.watch = 0; this.tilt = this.turn = 0; this.speed = 0; this.snapTilt.reset(); this.snapTurn.reset(); this.cloth.reset(); }
}
