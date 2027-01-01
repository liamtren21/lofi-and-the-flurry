import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import { GLOAM } from '../config.js';
import { ABDOMEN, backSpot, FEET, type Gloam } from './gloam.js';
import type { Wick } from '../crew/wick.js';
import type { Circle, ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { glowSprite } from '../render/shapes.js';
import { FlameSprites } from '../fx/flame-sprites.js';
import { reducedMotion } from '../util/motion.js';
import { buildGloamRig, type GloamRig, type RigLeg } from './gloam-model.js';
import { GloamGait } from './gloam-gait.js';
import { GloamFootholds } from './gloam-footholds.js';
import { BODY, EYES, LEG, lowerBend } from './gloam-shapes.js';
import { EYESHINE, gloamMaterial } from './gloam-material.js';
import { angleDelta, damp, hypot2, lerp, smoothstep } from '../util/math.js';
import { FigureShadow } from '../render/figure-shadow.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { silhouettes } from '../render/silhouette.js';

/** Where the body feels the ground for its tilt and height: this far ahead/behind and to each side (model units). */
const SPAN = { along: 0.62, across: 0.85 };
/**
 * How far the body tilts to the ground at most (radians; `climb` going up or down a wall, where the ground under its
 * span steps more than `step` metres), and how quickly it settles (per second).
 */
const TILT = { max: 0.38, climb: 0.65, step: 1.2, rate: 6 };
/**
 * The pounce: how long its leap takes (s) and how high it carries the body (metres); the crouch before it (how deep,
 * over the last `crouchTime` seconds of the wind-up); the hop back of a recoil (`hop`, over `hopTime`).
 */
const LEAP = { time: 0.34, height: 0.95, crouch: 0.32, crouchTime: 0.28, hop: 0.38, hopTime: 0.3 } as const;
/** The abdomen behind the body's core (metres from its middle at its scale) and how wide it is: it swings clear of trunks. */
const TAIL = { back: -ABDOMEN.z * GLOAM.scale, radius: ABDOMEN.size.x * GLOAM.scale, most: 0.55 } as const;
/**
 * Its poses (model units, for the legs at x < 0; the others mirror them): the front legs raised to strike and the
 * second pair braced under them; the front legs reaching as it lunges; how high a leg with a Wick on it is held off
 * the ground; how low it sinks to watch (metres).
 */
const POSE = {
  raised: new THREE.Vector3(-1.0, 2.1, 1.7), braced: new THREE.Vector3(-1.6, 0.85, 1.3), reach: new THREE.Vector3(-0.85, 0.9, 2.4),
  held: 0.16, crouch: 0.24, stance: 0.93,
} as const;
/** A taken Wick's middle over its base (metres): the front legs close round there. */
const WICK_MIDDLE = 0.12;
/**
 * Where a climbing Wick sits (model units): on the lower leg from `from` (a fraction from the knee) up to just under the
 * knee, its axis `hug` off the leg's surface on its outer side; along the top of the thigh; on its back, its own spot
 * on the abdomen (`backSpot`, shared with the hunt so its light is where it is drawn), `sink` into its hair. `turn` is how
 * much of the climb (in `GLOAM.climb` units) it takes to turn from one part to the next; a leg with Wicks on it is held
 * up `held` off the ground and flails.
 */
const SEAT = { from: 0.55, hug: 0.072, tibia: 0.062, femur: 0.072, sink: 0.012, turn: 0.05, held: 0.45 } as const;

/** A clinging Wick as drawn on the Gloam this frame: its feet (world), its turn (world), and whether it is up on the back. */
export interface ClingSeat { x: number; y: number; z: number; readonly quaternion: THREE.Quaternion; back: boolean }
/** A Wick climbing a lower leg faces it from outside, its head toward the knee; on the thigh it stands on top, facing the hip. */
const LOWER_TURN = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0)));
const FEMUR_TURN = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));
/** Seconds it takes to dissolve in when it arrives, and out when it goes. */
const FADE = { in: 1.4, out: 1.1 } as const;
/**
 * Fire on it when it burns: how tall its flames get (metres, at full burn), and how long it stays ablaze once the
 * burning drives it off (seconds), so it is seen to run away on fire.
 */
const FIRE = { tall: 0.62, ablaze: 4.5 } as const;

const T = new THREE.Vector3(), V = new THREE.Vector3(), K = new THREE.Vector3(), F = new THREE.Vector3();
const D = new THREE.Vector3(), E = new THREE.Vector3(), O = new THREE.Vector3(), Q = new THREE.Vector3(), R = new THREE.Vector3(), Z = new THREE.Vector3();
const S = new THREE.Vector3(), OFFSET = new THREE.Vector3(), M = new THREE.Matrix4(), H = new THREE.Vector3();
/** Its shadow's limbs across (radii, metres: a little softer than the legs themselves). */
const SHADOW_LEG = { femur: 0.13, lower: 0.08 } as const;
const SEAT_A = new THREE.Vector3(), SEAT_B = new THREE.Vector3(), SEAT_C = new THREE.Vector3(), SEAT_N = new THREE.Vector3(), SEAT_F = new THREE.Vector3();
const TURN_A = new THREE.Quaternion(), TURN_B = new THREE.Quaternion(), TURN_W = new THREE.Quaternion(), TURN_M = new THREE.Quaternion();

/** Straight out from the body's middle toward a hip, level (model space). */
function outward(hip: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.set(hip.x, 0, hip.z - BODY.carapace.z).normalize();
}


/**
 * The Gloam on screen: a great hunting spider built in code (see gloam-shapes), one skinned draw. It walks on its own
 * feet: each stays planted where it came down while the body moves on, and steps when it is left behind, on
 * alternating fours (see GloamGait), every leg solved to reach its foot on the real ground with its knee standing high.
 * It crouches to watch, feeling the air with its front legs; rears to strike; reaches as it lunges; holds a taken Wick
 * before its fangs; and holds up a leg with a burning Wick on it. Its body takes only what candle light reaches it,
 * so up close you see a dark, hairy mass with pale bands and markings; from anywhere you see its eyes.
 */
export class GloamView {
  readonly root = new THREE.Group();
  private readonly model = new THREE.Group();
  private rig: GloamRig | null = null;
  /** Its body in the outline mask as a hole: a Wick behind it is not outlined (`SilhouetteMask.addHoles`). */
  private removeHoles: (() => void) | null = null;
  private material: MeshBasicNodeMaterial | null = null;
  private readonly gait: GloamGait;
  private readonly footholds: GloamFootholds;
  private readonly eyeGlow = TSL.uniform(1);
  private readonly burn = TSL.uniform(0);
  /** How much of it is there (0..1): it dissolves in as it arrives and out as it goes, never popping. */
  private readonly presence = TSL.uniform(0);
  private readonly sprites: { mesh: THREE.Mesh; strength: { value: number } }[] = [];
  /**
   * What its shadows need this frame: whether it is out, where its body is and how wide, its feet (x, z, how high over
   * the ground: a lifted foot casts a fainter spot) and its posed figure (body and every leg) for a shadow in its shape.
   */
  readonly caster = { shown: false, x: 0, z: 0, radius: 0, feet: Array.from({ length: 8 }, () => ({ x: 0, z: 0, lift: 0 })), footCount: 0,
    figure: Object.assign(new FigureShadow(), { darkest: 0.62, limbOpacity: 0.85 }) };
  /** A foot coming down or the fangs clicking shut: where, how hard (0..1), and which. */
  onClick: ((x: number, z: number, strength: number, kind: 'foot' | 'fang') => void) | null = null;
  /** The body's tilt to the ground under it (eased), and its height over the ground at its centre. */
  private pitch = 0;
  private roll = 0;
  private lift = 0;
  private shown = false;
  private lastX = 0;
  private lastZ = 0;
  private lastHeading = 0;
  /** Its velocity (m/s) and how fast it turns (rad/s), smoothed. */
  private vx = 0;
  private vz = 0;
  private turning = 0;
  /** How far into each pose it is (0..1). */
  private watching = 0;
  private lunging = 0;
  private holding = 0;
  /** Each leg: how much it is held up (and flailing) for the Wicks climbing it, and how many are. */
  private readonly clung = new Float64Array(8);
  private readonly clingers = new Uint8Array(8);
  /** Where each clinging Wick is drawn this frame, by Wick id (`CrewView` draws them there). */
  readonly seats = new Map<number, ClingSeat>();
  private readonly spareSeats: ClingSeat[] = [];
  /** A taken Wick, in the body's frame. */
  private readonly prey = new THREE.Vector3();
  private readonly preyWorld = new THREE.Vector3();
  private readonly homes = new Float64Array(16);
  /** Watching, it twitches now and then: a stiff spring on its heading. */
  private twitch = 0;
  private twitchSpeed = 0;
  private nextTwitch = 2;
  /** Its fangs chatter in short bursts while it watches. */
  private chatter = 0;
  private nextChatter = 3;
  private fangsShut = true;
  private readonly feelerTwitch = [0, 0];
  private nextFeeler = 1;
  /** Its fire: flames on spots of its legs and body (in each bone's frame), how ablaze it is, and whether it was fleeing. */
  private fire: FlameSprites | null = null;
  private readonly fireSpots: { bone: THREE.Bone; at: THREE.Vector3; seed: number }[] = [];
  private ablaze = 0;
  private fleeing = false;
  /** Fear, the light felt ahead and the abdomen's dodge round a trunk, eased; the pounce's leap and the recoil's hop. */
  private afraid = 0;
  private feeling = 0;
  private dodge = 0;
  private dodgeLift = 0;
  /** Dazed in its fight (eased 0..1): slumped and reeling, legs splayed. */
  private dazed = 0;
  private leap = 0;
  /** Coiled low on the ground before a boss pounce (0..1), and heavy landing compression (0..1). */
  private coiled = 0;
  private impact = 0;
  private wasHighJump = false;
  /** Up in a leap (its landing click comes as it drops back under a fifth of it). */
  private airborne = false;
  private disposed = false;

  constructor(private readonly map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D) {
    this.root.name = 'Gloam';
    this.root.visible = false;
    this.model.scale.setScalar(GLOAM.scale);
    this.root.add(this.model);
    parent.add(this.root);
    // Feet stand on what they step onto (a stone, a log, a fence rail, a roof), come down beside trunks, never in them,
    // and never with a trunk between them and their hip.
    this.footholds = new GloamFootholds({ map, model: this.model, rig: () => this.rig, solve: (leg, target, knee, foot) => this.solve(leg, target, knee, foot), stepping: leg => this.gait.feet[leg].stepping });
    this.gait = new GloamGait((x, z) => map.surfaceAt(x, z), (leg, point) => this.footholds.foothold(leg, point),
      (leg, x, z) => this.footholds.crossing(leg, x, z),
      (leg, ax, az, bx, bz, out) => this.footholds.route(leg, ax, az, bx, bz, out));
    this.gait.onLand = (_leg, x, _y, z, strength) => this.onClick?.(x, z, strength, 'foot');
  }

  /** Build it (in code: nothing to download). */
  load(): void {
    if (this.disposed || this.rig) return;
    this.material = gloamMaterial(this.night, this.eyeGlow, this.burn, this.presence);
    this.rig = buildGloamRig(this.material);
    this.model.add(this.rig.mesh);
    // (On a phone its 2.5 MB of geometry leaves the CPU once drawn: nothing reads it back. Oct 14 2026 review.)
    releaseOnceDrawn(this.rig.mesh);
    for (const eye of [EYES[0], EYES[4]]) {
      const sprite = glowSprite('Gloam eye glow', new THREE.Color(EYESHINE.r, EYESHINE.g, EYESHINE.b).multiplyScalar(0.6), 0.24);
      sprite.mesh.position.copy(eye.centre).setZ(eye.centre.z + eye.radius * 1.2);
      this.model.add(sprite.mesh);
      this.sprites.push(sprite);
    }
    this.restPose();
    this.removeHoles = silhouettes.addHoles(this.model);
    this.fire = new FlameSprites(this.night, this.root.parent ?? this.root, 24, 'Gloam fire');
    // Where it burns: along each leg and over its back, in an order that spreads the first flames out.
    const spots: { bone: THREE.Bone; at: THREE.Vector3 }[] = [];
    this.rig.legs.forEach(leg => {
      spots.push({ bone: leg.femur, at: new THREE.Vector3(0, LEG.femur * 0.62, 0) }, { bone: leg.lower, at: new THREE.Vector3(0, LEG.lower * 0.22, 0) });
    });
    spots.push({ bone: this.rig.belly, at: new THREE.Vector3(0, BODY.abdomenSize.y * 0.92, 0.1) }, { bone: this.rig.belly, at: new THREE.Vector3(0.2, BODY.abdomenSize.y * 0.8, -0.3) },
      { bone: this.rig.belly, at: new THREE.Vector3(-0.22, BODY.abdomenSize.y * 0.78, -0.25) }, { bone: this.rig.belly, at: new THREE.Vector3(0, BODY.abdomenSize.y * 0.7, -0.5) });
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[(i * 7) % spots.length];
      this.fireSpots.push({ ...spot, seed: ((i * 0.618034) % 1) });
    }
  }

  /**
   * Fire on it while it burns, and for a while after the burning drives it off: flames on its legs and back, more and
   * taller the more it burns, leaning back from the way it runs.
   */
  private bonesWorldFresh = false;
  private ensureBonesWorld(): void {
    if (!this.bonesWorldFresh && this.rig) {
      this.rig.mesh.updateMatrixWorld(true);
      this.bonesWorldFresh = true;
    }
  }

  private flames(gloam: Gloam, dt: number, time: number): void {
    const fire = this.fire;
    if (!fire) return;
    const fleeing = gloam.state === 'flee';
    if (fleeing && !this.fleeing && gloam.burning > 0.2) this.ablaze = 1;
    this.fleeing = fleeing;
    this.ablaze = Math.max(0, this.ablaze - dt / FIRE.ablaze);
    const level = Math.max(gloam.burning * 0.85, this.ablaze);
    fire.begin();
    if (level > 0.04 && this.rig) {
      this.ensureBonesWorld();
      const count = Math.min(this.fireSpots.length, Math.ceil(level * this.fireSpots.length));
      for (let i = 0; i < count; i++) {
        const spot = this.fireSpots[i];
        spot.bone.localToWorld(V.copy(spot.at));
        const flicker = 0.85 + Math.sin(time * (9 + spot.seed * 7) + spot.seed * 40) * 0.15;
        const tall = FIRE.tall * (0.55 + level * 0.45) * (0.7 + spot.seed * 0.5) * flicker;
        fire.add(V.x, V.y - tall * 0.15, V.z, tall, -this.vx * 0.03, -this.vz * 0.03, spot.seed, 0.9, 0.9, 1.25);
      }
    }
    fire.end();
  }

  /** Standing at rest (before it first appears: the warm-up draws it). */
  private restPose(): void {
    const rig = this.rig;
    if (!rig) return;
    for (let i = 0; i < 8; i++) {
      const foot = FEET[i % 4];
      T.set(foot[0] * (i < 4 ? 1 : -1), 0, foot[1]);
      this.solve(rig.legs[i], T, K, F);
      this.place(rig.legs[i], K, F);
    }
    this.poseFace(0, 0, 0, 0, 0);
  }

  update(gloam: Gloam, alpha: number, dt: number, time: number, wicks: readonly Wick[]): void {
    const rig = this.rig;
    this.caster.shown = false; this.caster.figure.shown = false;
    this.clearSeats();
    // Gone (or not yet loaded): it dissolves where it last stood, frozen, then is hidden.
    if (!rig || !gloam.present) {
      this.presence.value = Math.max(0, this.presence.value - dt / FADE.out);
      this.root.visible = !!rig && this.presence.value > 0.01;
      if (!this.root.visible) { this.shown = false; this.gait.reset(); this.ablaze = 0; this.footholds.reset(); }
      this.fire?.begin(); this.fire?.end();
      return;
    }
    // Back somewhere new while still fading out: it comes in afresh there.
    // (Its pace, gait and footholds start afresh too: carried over, the jump read as a run and its feet reached metres off.)
    if (this.shown && hypot2(gloam.x - this.lastX, gloam.z - this.lastZ) > 6) { this.presence.value = 0; this.shown = false; this.gait.reset(); this.footholds.reset(); }
    this.presence.value = Math.min(1, this.presence.value + dt / FADE.in);
    this.root.visible = true;
    const x = gloam.px + (gloam.x - gloam.px) * alpha, z = gloam.pz + (gloam.z - gloam.pz) * alpha;
    const heading = gloam.pheading + angleDelta(gloam.pheading, gloam.heading) * alpha;
    this.footholds.frame++;
    this.track(x, z, heading, dt);
    this.attend(gloam, wicks, alpha, dt);
    this.twitchStep(dt);
    this.placeBody(gloam, x, z, heading, dt, time);
    this.footholds.findHips(x, z);
    this.walk(x, z, heading);
    if (gloam.air <= 0.05) this.gait.update(this.homes, this.vx, this.vz, GLOAM.scale, dt, this.turning);
    this.model.worldToLocal(this.prey.copy(this.preyWorld));
    this.caster.figure.begin(x, z, GLOAM.scale * (LEG.femur + LEG.lower) * 0.7);
    this.bonesWorldFresh = false;
    this.poseLegs(gloam, time);
    this.poseAbdomen(gloam, time, x, z, heading, dt);
    this.castBody();
    this.poseFace(gloam.rear, dt, time, x, z);
    this.seatClingers(wicks, alpha);
    this.flames(gloam, dt, time);
    const caster = this.caster;
    caster.shown = true; caster.x = x; caster.z = z; caster.radius = GLOAM.scale * 0.62;
    // Eyes flare as it watches or winds up to strike, and when it is frightened.
    const intent = (gloam.state === 'windup' || gloam.state === 'lunge' || gloam.state === 'charge' || gloam.state === 'pounce' ? 1.8 : gloam.state === 'watch' || gloam.state === 'arrive' ? 1.25 : 0.95) + this.afraid * 0.45;
    const flicker = 0.92 + Math.sin(time * 3.1) * 0.05 + Math.sin(time * 17) * 0.03;
    this.eyeGlow.value = intent * flicker;
    this.burn.value = gloam.burning;
    for (const sprite of this.sprites) sprite.strength.value = 0.3 * intent * flicker * this.presence.value;
  }

  /** How fast it moves and turns (smoothed), from where it is drawn. */
  private track(x: number, z: number, heading: number, dt: number): void {
    if (!this.shown || dt <= 0) {
      if (!this.shown) { this.vx = 0; this.vz = 0; this.turning = 0; }
      this.shown = true; this.lastX = x; this.lastZ = z; this.lastHeading = heading;
      return;
    }
    const k = 1 - Math.exp(-dt * 10);
    this.vx += ((x - this.lastX) / dt - this.vx) * k; this.vz += ((z - this.lastZ) / dt - this.vz) * k;
    this.turning += (angleDelta(this.lastHeading, heading) / dt - this.turning) * k;
    this.lastX = x; this.lastZ = z; this.lastHeading = heading;
  }

  /**
   * The pounce: up off the ground and down on its prey; coming down it lands with a click and compresses its legs.
   * When landing from the boss fight's ballistic jump (`wasHighJump`), all 8 feet snap to their new landing spots at once.
   */
  private leapFrom(gloam: Gloam, dt: number): void {
    const highJump = gloam.air > 0.05;
    if (highJump) this.wasHighJump = true;
    else if (this.wasHighJump) {
      this.wasHighJump = false;
      // (Down: the leap is over. Easing it out from 1 here lifted the body 0.75 m off the ground for a fifth of a second
      // as it touched down, a pop where the landing should squash. Oct 14 2026 review.)
      this.leap = 0;
      this.impact = 1;
      this.gait.reset();
      this.footholds.reset();
    }
    const leap = gloam.state === 'lunge' ? Math.sin(Math.PI * Math.min(1, gloam.stateTime / LEAP.time)) : highJump ? 1 : damp(this.leap, 0, 14, dt);
    if (leap > 0.4) this.airborne = true;
    else if (this.airborne && leap < 0.2) { this.airborne = false; if (!reducedMotion) this.onClick?.(gloam.x, gloam.z, 1, 'foot'); }
    this.leap = leap;
  }

  /** Its poses, eased; the Wicks clinging to each leg, and a taken one. */
  private attend(gloam: Gloam, wicks: readonly Wick[], alpha: number, dt: number): void {
    const state = gloam.state;
    const pounceCoil = state === 'pounce' && gloam.air <= 0.02 ? 1 : 0;
    this.coiled = damp(this.coiled, pounceCoil, 10, dt);
    this.impact = Math.max(0, this.impact - dt * 4.2);
    this.watching = damp(this.watching, state === 'watch' || state === 'stalk' || state === 'arrive' ? 1 : 0, 3, dt);
    this.lunging = damp(this.lunging, state === 'lunge' || (state === 'charge' && gloam.stateTime > GLOAM.charge.windup) ? 1 : 0, 10, dt);
    // (Beaten, it draws its legs in as it burns.)
    this.afraid = damp(this.afraid, state === 'beaten' ? 1 : gloam.fear, 5, dt);
    this.dazed = damp(this.dazed, state === 'dazed' ? 1 : 0, 6, dt);
    this.feeling = damp(this.feeling, gloam.wary, 6, dt);
    this.leapFrom(gloam, dt);
    let taken = false;
    this.clingers.fill(0);
    for (const wick of wicks) {
      if (wick.state !== 'cling' && wick.state !== 'taken') continue;
      // Where it is drawn: the Wick's own interpolated position.
      const wx = wick.px + (wick.x - wick.px) * alpha, wz = wick.pz + (wick.z - wick.pz) * alpha;
      const wy = this.map.ground(wx, wz) + wick.plift + (wick.lift - wick.plift) * alpha + WICK_MIDDLE;
      if (wick.state === 'taken') { this.preyWorld.set(wx, wy, wz); taken = true; continue; }
      // A leg holds up while a Wick still climbs it (one up on the back has let go of it).
      if (wick.leg >= 0 && wick.leg < 8 && wick.climb < GLOAM.climb.hip) this.clingers[wick.leg]++;
    }
    for (let i = 0; i < 8; i++) this.clung[i] = damp(this.clung[i], this.clingers[i] > 0 ? 1 : 0, 9, dt);
    this.holding = damp(this.holding, taken ? 1 : 0, 6, dt);
  }

  /** Watching, it holds still, then jerks a little and is still again: a stiff spring kicked now and then. */
  private twitchStep(dt: number): void {
    this.nextTwitch -= dt;
    if (this.nextTwitch <= 0) {
      this.nextTwitch = 1.8 + Math.random() * 3.5;
      if (this.watching > 0.5 && !reducedMotion) this.twitchSpeed += (Math.random() < 0.5 ? -1 : 1) * 1.6;
    }
    this.twitchSpeed += (-this.twitch * 220 - this.twitchSpeed * 18) * dt;
    this.twitch += this.twitchSpeed * dt;
  }

  /**
   * The body: fitted to the ground (or the roof) under it, dipping a little while legs are in the air and leaning off
   * the side that has lifted; low and head-down to watch, reared up to strike, crouching before it pounces and carried
   * up in the leap, high on its legs and leaning back when frightened (trembling), hopping back as it recoils, shaking
   * when it shakes and shuddering as it burns.
   */
  private placeBody(gloam: Gloam, x: number, z: number, heading: number, dt: number, time: number): void {
    const shake = gloam.shake * gloam.shake * (reducedMotion ? 0.3 : 1), calm = reducedMotion ? 0.3 : 1;
    const jitter = shake > 0.01 ? Math.sin(time * 70) * 0.08 * shake : 0;
    this.fitGround(x, z, heading, dt);
    let near = 0, far = 0;
    for (let i = 0; i < 8; i++) { if (i < 4) near += this.gait.feet[i].lift; else far += this.gait.feet[i].lift; }
    // The crouch before the spring (the last moments of the wind-up), and the little hop back of a recoil.
    const windup = gloam.state === 'windup' ? smoothstep(0, 1, (gloam.stateTime - (0.75 - gloam.aggression * 0.2 - LEAP.crouchTime)) / LEAP.crouchTime) : 0;
    const hop = gloam.state === 'recoil' ? Math.sin(Math.PI * Math.min(1, gloam.stateTime / LEAP.hopTime)) * LEAP.hop : 0;
    const burn = gloam.burning * calm, tremble = (this.afraid * 0.012 + burn * 0.035) * Math.sin(time * 41);
    // Its fight: up in a pounce (`air`); coiled low before springing; compressed on smash landing (`impact`); dazed, slumped low.
    const reel = this.dazed * (-0.38 + Math.sin(time * 2.2) * 0.05), sink = gloam.wither * 0.7;
    const lungeLift = gloam.air > 0.02 ? 0 : this.leap * LEAP.height;
    const squash = Math.sin(this.impact * Math.PI) * 0.28 + this.coiled * 0.34;
    // During the ballistic pounce jump, pitch nose-up on ascent and nose-down on descent toward the target.
    let jumpPitch = 0;
    if (gloam.state === 'pounce' && gloam.air > 0.02) {
      const p = GLOAM.fight.pounce, u = Math.max(0, Math.min(1, (gloam.stateTime - p.rise - p.track) / p.fall));
      jumpPitch = (u - 0.45) * 0.65;
    }
    const height = this.lift + gloam.rear * 0.5 - (near + far) * 0.05 - this.watching * POSE.crouch + Math.sin(time * 1.3) * 0.02 + Math.sin(time * 61) * 0.05 * shake
      + this.afraid * 0.22 - windup * LEAP.crouch - squash + lungeLift + hop + gloam.air + reel - sink;
    this.root.position.set(x, this.map.ground(x, z) + height, z);
    this.root.scale.setScalar(1 - gloam.wither * 0.8);
    this.root.rotation.set(this.pitch - gloam.rear * 0.32 + this.watching * 0.07 - this.afraid * 0.1 + windup * 0.12 + this.coiled * 0.16 - (gloam.air > 0.02 ? 0 : this.leap * 0.15) + jumpPitch + Math.sin(time * 37) * 0.03 * burn,
      heading + this.twitch + jitter + this.dazed * Math.sin(time * 1.7) * 0.12,
      this.roll + (far - near) * 0.03 + Math.sin(time * 53) * 0.05 * shake + tremble + this.dazed * Math.sin(time * 2.2) * 0.1, 'YXZ');
    // Only `root -> model` is read before legs and abdomen are posed; bones update lazily via `ensureBonesWorld()`.
    this.model.updateWorldMatrix(true, false);
  }

  /**
   * Where each foot would rest now (world): a little inside the game's rest spots (see Gloam.legPoint), so a foot
   * left behind mid-stride is still in reach; splayed wider as it crouches or coils to pounce.
   */
  private walk(x: number, z: number, heading: number): void {
    // (Frightened, it draws its legs in under it; coiled to pounce or squashed on impact, its knees splay wider.)
    const s = GLOAM.scale * (POSE.stance + this.watching * 0.08 + this.coiled * 0.14 + this.impact * 0.08 - this.afraid * 0.1), sin = Math.sin(heading), cos = Math.cos(heading);
    for (let i = 0; i < 8; i++) {
      const foot = FEET[i % 4], lx = foot[0] * (i < 4 ? 1 : -1) * s, lz = foot[1] * s;
      this.homes[i * 2] = x + lx * cos + lz * sin;
      this.homes[i * 2 + 1] = z - lx * sin + lz * cos;
    }
  }

  /**
   * Every leg to its foot (the gait's, or a pose's), held up through a Wick on it, tucked and reaching in a ballistic
   * pounce jump, thrashing as it burns; and the feet for the shadows.
   */
  private poseLegs(gloam: Gloam, time: number): void {
    const rig = this.rig;
    if (!rig) return;
    this.caster.footCount = 0;
    const burn = gloam.burning * (reducedMotion ? 0.3 : 1);
    const highJump = gloam.air > 0.02;
    const pounce = GLOAM.fight.pounce;
    const jumpU = highJump && gloam.state === 'pounce'
      ? Math.max(0, Math.min(1, (gloam.stateTime - pounce.rise - pounce.track) / pounce.fall))
      : 0.5;
    for (let i = 0; i < 8; i++) {
      const leg = rig.legs[i], foot = this.gait.feet[i], side = i < 4 ? 1 : -1, row = i % 4;
      if (highJump) {
        // In the ballistic jump: pose legs in model space so they never stretch back toward takeoff on the ground.
        // Ascent (jumpU < 0.5): hind legs kick back then tuck; Descent (jumpU >= 0.5): all legs reach down and forward to smash.
        const base = FEET[row];
        const descent = smoothstep(0, 1, (jumpU - 0.35) / 0.65);
        const kick = row >= 2 ? (1 - smoothstep(0, 1, jumpU / 0.45)) * 0.45 : 0;
        const spread = lerp(0.76, 1.06, descent);
        const reachY = lerp(0.28, -0.42, descent) - (row === 0 ? 0.12 * descent : 0);
        const reachZ = base[1] * lerp(0.82, 1.12, descent) - kick + (row <= 1 ? 0.28 * descent : 0);
        T.set(base[0] * side * spread, reachY, reachZ);
      } else {
        this.model.worldToLocal(T.set(foot.x, foot.y, foot.z));
        // In a short hunting lunge the feet leave the ground and draw up under it, the front ones reaching for the prey.
        if (this.leap > 0.01 && row !== 0) T.lerp(V.set(T.x * 0.78, 0.3, T.z * 0.8), this.leap * 0.65);
      }
      // Dazed, its legs splay out flat round it.
      if (this.dazed > 0.01) T.lerp(V.set(T.x * 1.22, T.y - 0.1, T.z * 1.18), this.dazed * 0.6);
      if (row === 0) this.frontLeg(T, side, gloam, time, highJump, jumpU);
      else if (row === 1 && gloam.rear > 0 && !highJump) T.lerp(V.copy(POSE.braced).setX(POSE.braced.x * side), gloam.rear * 0.6);
      if (burn > 0.05) {
        // On fire it thrashes: every leg kicks and flails.
        V.set(T.x * 0.9 + Math.sin(time * 19 + i * 2.3) * 0.2, T.y + 0.3 + Math.sin(time * 23 + i * 1.7) * 0.22, T.z + Math.sin(time * 17 + i * 1.1) * 0.16);
        T.lerp(V, Math.min(0.6, burn * 0.6));
      }
      if (this.clung[i] > 0.001) {
        // Wicks climbing it: the foot comes up off the ground and the leg flails to shake them off (hard as it shakes).
        const shake = gloam.shake * (reducedMotion ? 0.3 : 1);
        V.set(T.x * 0.86 + Math.sin(time * 4.3 + i * 2.1) * 0.08 + Math.sin(time * 37 + i) * 0.14 * shake,
          SEAT.held + Math.sin(time * 5.3 + i * 1.7) * 0.07 + Math.sin(time * 43 + i * 3) * 0.12 * shake,
          T.z * 0.9 + Math.sin(time * 3.7 + i) * 0.09);
        T.lerp(V, this.clung[i]);
      }
      // A pose that would put the leg through a trunk (reaching, feeling the light, flailing) gives way to its foot.
      if (!highJump && (row === 0 || burn > 0.05 || this.clung[i] > 0.001)) this.footholds.unclip(i, T, foot);
      this.solve(leg, T, K, F);
      this.place(leg, K, F);
      this.model.localToWorld(F);
      const spot = this.caster.feet[this.caster.footCount++], footHeight = F.y - this.map.ground(F.x, F.z);
      spot.x = F.x; spot.z = F.z; spot.lift = Math.max(0, footHeight - 0.06);
      // Its shadow's leg: hip to knee to foot, each point as high as it stands.
      this.model.localToWorld(K); this.model.localToWorld(H.copy(leg.hip));
      const kneeHeight = K.y - this.map.ground(K.x, K.z), size = this.root.scale.x;
      this.caster.figure.limb(H.x, H.z, H.y - this.map.ground(H.x, H.z), K.x, K.z, kneeHeight, SHADOW_LEG.femur * size);
      this.caster.figure.limb(K.x, K.z, kneeHeight, F.x, F.z, Math.max(0, footHeight), SHADOW_LEG.lower * size);
    }
  }

  /**
   * The front legs: feeling the air as it watches, reaching out and snatching back from the light it feels at its edge
   * (the leg on that side), raised before it when frightened, raised to strike, reaching as it lunges or dives in a
   * pounce, holding a taken Wick.
   */
  private frontLeg(target: THREE.Vector3, side: number, gloam: Gloam, time: number, highJump = false, jumpU = 0): void {
    if (highJump) {
      const dive = smoothstep(0, 1, (jumpU - 0.25) / 0.75);
      target.lerp(V.set(-0.92 * side, lerp(1.35, -0.35, dive), lerp(1.85, 2.35, dive)), 0.85);
      return;
    }
    const rear = gloam.rear;
    if (this.watching > 0.01) {
      target.y += this.watching * (0.1 + Math.max(0, Math.sin(time * 2.3 + side * 1.9)) * 0.32);
      target.z += this.watching * 0.12;
    }
    // (Its legs at x < 0 are `side` 1: the light is on their side when it lies at local x < 0.)
    const lightSide = gloam.feelSide === 0 || (side > 0 ? gloam.feelSide < 0 : gloam.feelSide > 0);
    if (this.feeling > 0.01 && lightSide) {
      const tap = Math.max(0, Math.sin(time * 5.2 + side));
      target.lerp(V.set(POSE.reach.x * side * 1.1, 0.7 + tap * 0.35, 2.1 - tap * 0.25), this.feeling * (0.45 + tap * 0.4) * (1 - this.afraid * 0.5));
    }
    if (this.afraid > 0.01) target.lerp(V.set(POSE.raised.x * side * 0.9, 1.45 + Math.sin(time * 31 + side) * 0.03, 1.45), this.afraid * 0.45);
    if (rear > 0) target.lerp(V.set(POSE.raised.x * side, POSE.raised.y + Math.sin(time * 9 + side) * 0.08, POSE.raised.z), Math.min(1, rear * 1.2));
    if (this.lunging > 0.01) target.lerp(V.copy(POSE.reach).setX(POSE.reach.x * side), this.lunging);
    if (this.holding > 0.01) target.lerp(V.copy(this.prey).add(OFFSET.set(-0.24 * side, 0.04, 0)), this.holding);
  }

  /** Two bones from the hip to `target` (model space): the knee standing high above the line, a little outward. */
  private solve(leg: RigLeg, target: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3): void {
    const hip = leg.hip, upper = LEG.femur, lower = LEG.lower;
    D.subVectors(target, hip);
    const distance = Math.min(upper + lower - 1e-3, Math.max(lower - upper + 1e-3, D.length()));
    D.normalize();
    outward(hip, O);
    Q.set(0, 1, 0).addScaledVector(O, 0.35);
    Q.addScaledVector(D, -Q.dot(D));
    if (Q.lengthSq() < 1e-6) Q.copy(O);
    Q.normalize();
    const cosine = (upper * upper + distance * distance - lower * lower) / (2 * upper * distance);
    const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
    knee.copy(hip).addScaledVector(D, upper * cosine).addScaledVector(Q, upper * sine);
    foot.subVectors(target, knee).normalize().multiplyScalar(lower).add(knee);
  }

  /** Last frame's seats go back to the spares. */
  private clearSeats(): void {
    for (const seat of this.seats.values()) this.spareSeats.push(seat);
    this.seats.clear();
  }

  /**
   * Seat every clinging Wick on the posed body: climbing the outer side of its lower leg toward the knee (facing the
   * leg, head up it), then running along the top of the thigh to the hip, then up onto a spot on its abdomen (standing
   * on it, facing its head), turning smoothly from each part to the next. `Wick.climb` says how far it has got.
   */
  private seatClingers(wicks: readonly Wick[], alpha: number): void {
    const rig = this.rig;
    if (!rig) return;
    let any = false;
    for (const wick of wicks) if (wick.state === 'cling' && wick.leg >= 0 && wick.leg < 8) { any = true; break; }
    if (!any) return;
    this.ensureBonesWorld();
    const c = GLOAM.climb, turn = SEAT.turn;
    for (const wick of wicks) {
      if (wick.state !== 'cling' || wick.leg < 0 || wick.leg >= 8) continue;
      const leg = rig.legs[wick.leg], climb = wick.pclimb + (wick.climb - wick.pclimb) * alpha;
      const seat = this.spareSeats.pop() ?? { x: 0, y: 0, z: 0, quaternion: new THREE.Quaternion(), back: false };
      seat.back = climb >= c.back;
      if (climb < c.knee + turn) {
        this.lowerSeat(leg, Math.min(1, climb / c.knee), SEAT_A, TURN_A);
        if (climb > c.knee - turn) {
          this.femurSeat(leg, 0, SEAT_B, TURN_B);
          const k = smoothstep(0, 1, (climb - c.knee + turn) / (2 * turn));
          SEAT_A.lerp(SEAT_B, k); TURN_A.slerp(TURN_B, k);
        }
      } else if (climb < c.hip) {
        // (Along the thigh from where the turn onto it left the Wick, its knee end.)
        this.femurSeat(leg, (climb - c.knee - turn) / (c.hip - c.knee - turn), SEAT_A, TURN_A);
      } else {
        // Over the hip and up onto its back along a little arc.
        this.femurSeat(leg, 1, SEAT_B, TURN_B);
        this.backSeat(wick.seed, SEAT_C, TURN_W);
        const k = Math.min(1, (climb - c.hip) / (c.back - c.hip)), e = smoothstep(0, 1, k);
        rig.mesh.localToWorld(SEAT_N.set(0, 1, 0)).sub(rig.mesh.localToWorld(SEAT_F.set(0, 0, 0))).normalize();
        SEAT_F.copy(SEAT_B).lerp(SEAT_C, 0.35).addScaledVector(SEAT_N, 0.55);
        SEAT_A.copy(SEAT_B).multiplyScalar((1 - k) * (1 - k)).addScaledVector(SEAT_F, 2 * k * (1 - k)).addScaledVector(SEAT_C, k * k);
        TURN_A.copy(TURN_B).slerp(TURN_W, e);
      }
      seat.x = SEAT_A.x; seat.y = SEAT_A.y; seat.z = SEAT_A.z; seat.quaternion.copy(TURN_A);
      this.seats.set(wick.id, seat);
    }
  }

  /** On the lower leg, `u` of the way from its grip up to the knee: feet and turn (world). */
  private lowerSeat(leg: RigLeg, u: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const t = SEAT.from + (0.03 - SEAT.from) * u;
    leg.lower.localToWorld(at.set(lowerBend(t) + SEAT.tibia + SEAT.hug, t * LEG.lower, 0));
    leg.lower.getWorldQuaternion(turn).multiply(LOWER_TURN);
  }

  /** On top of the thigh, `u` of the way from the knee to the hip: feet and turn (world). */
  private femurSeat(leg: RigLeg, u: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const y = LEG.femur - 0.03 + (0.06 - LEG.femur + 0.03) * u;
    leg.femur.localToWorld(at.set(SEAT.femur, y, 0));
    leg.femur.getWorldQuaternion(turn).multiply(FEMUR_TURN);
  }

  /** Its own spot on the abdomen (by `seed`): feet on the hide, standing up off it, facing the head (world). */
  private backSeat(seed: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const rig = this.rig!, size = BODY.abdomenSize;
    backSpot(seed, SEAT_N);
    at.set(SEAT_N.x * size.x, SEAT_N.y * size.y, SEAT_N.z * size.z);
    SEAT_N.set(at.x / (size.x * size.x), at.y / (size.y * size.y), at.z / (size.z * size.z)).normalize();
    at.addScaledVector(SEAT_N, -SEAT.sink);
    rig.belly.localToWorld(at);
    // Up off the hide; its face toward the Gloam's head, along the hide.
    rig.belly.getWorldQuaternion(turn);
    SEAT_N.applyQuaternion(turn);
    SEAT_F.set(0, 0, 1).applyQuaternion(rig.mesh.getWorldQuaternion(TURN_M));
    SEAT_F.addScaledVector(SEAT_N, -SEAT_F.dot(SEAT_N));
    if (SEAT_F.lengthSq() < 1e-6) SEAT_F.set(1, 0, 0);
    SEAT_F.normalize();
    S.crossVectors(SEAT_N, SEAT_F);
    turn.setFromRotationMatrix(M.makeBasis(S, SEAT_N, SEAT_F));
  }

  /** Put a leg's bones on its knee and foot: the thigh's length is fixed, so the lower leg starts right where it ends. */
  private place(leg: RigLeg, knee: THREE.Vector3, foot: THREE.Vector3): void {
    outward(leg.hip, O);
    R.set(0, 1, 0).addScaledVector(O, 0.6);
    D.subVectors(knee, leg.hip).normalize();
    E.copy(leg.hip).addScaledVector(D, LEG.femur);
    this.orient(leg.femur, leg.hip, D, R);
    D.subVectors(foot, E).normalize();
    this.orient(leg.lower, E, D, R);
  }

  /** A bone at `at` with its +Y along `along` and its +X toward `reference` (as near as it can be, square to +Y). */
  private orient(bone: THREE.Bone, at: THREE.Vector3, along: THREE.Vector3, reference: THREE.Vector3): void {
    bone.position.copy(at);
    Z.copy(reference).addScaledVector(along, -reference.dot(along));
    if (Z.lengthSq() < 1e-4) Z.set(0, 0, 1).addScaledVector(along, -along.z);
    Z.normalize();
    S.crossVectors(Z, along);
    M.makeBasis(Z, along, S);
    bone.quaternion.setFromRotationMatrix(M);
  }

  /**
   * The abdomen: breathing, swinging behind a turn and with the stride, raised as it crouches, lowered as it rears,
   * tucked under when frightened; and swung and lifted clear of a trunk beside it (it reaches well behind the core the
   * Gloam steers by).
   */
  private poseAbdomen(gloam: Gloam, time: number, x: number, z: number, heading: number, dt: number): void {
    const rig = this.rig;
    if (!rig) return;
    const breath = Math.sin(time * 1.3);
    rig.belly.scale.set(1 + breath * 0.022, 1 + breath * 0.032, 1 + breath * 0.012);
    let near = 0, far = 0;
    for (let i = 0; i < 8; i++) { if (i < 4) near += this.gait.feet[i].lift; else far += this.gait.feet[i].lift; }
    // The nearest trunk overlapping the abdomen: swing away from its side, and lift.
    const sin = Math.sin(heading), cos = Math.cos(heading), ax = x - sin * TAIL.back, az = z - cos * TAIL.back;
    const tail = this.tail;
    tail.x = ax; tail.z = az; tail.sin = sin; tail.cos = cos; tail.dodge = 0; tail.lift = 0;
    this.map.forObstaclesNear(ax, az, TAIL.radius + 2, this.tailTrunk);
    this.dodge = damp(this.dodge, tail.dodge, 6, dt); this.dodgeLift = damp(this.dodgeLift, tail.lift, 6, dt);
    const swing = THREE.MathUtils.clamp(-this.turning * 0.16, -0.32, 0.32) + (near - far) * 0.05 + this.dodge;
    rig.abdomen.rotation.set(this.watching * 0.1 - gloam.rear * 0.15 + Math.sin(time * 1.3 + 0.8) * 0.015 - this.dodgeLift - this.afraid * 0.12 + this.leap * 0.2, swing, 0);
  }

  /** Its body for its shadow: the carapace and the abdomen, each an oval along the way it points. */
  private castBody(): void {
    const rig = this.rig;
    if (!rig) return;
    rig.belly.getWorldPosition(V);
    this.model.localToWorld(T.copy(BODY.carapace));
    const dx = T.x - V.x, dz = T.z - V.z, d = hypot2(dx, dz) || 1, ax = dx / d, az = dz / d, s = GLOAM.scale * this.root.scale.x;
    const figure = this.caster.figure;
    figure.oval(T.x, T.z, T.y - this.map.ground(T.x, T.z), ax, az, BODY.carapaceSize.z * s, BODY.carapaceSize.x * s);
    figure.oval(V.x, V.z, V.y - this.map.ground(V.x, V.z), ax, az, BODY.abdomenSize.z * s, BODY.abdomenSize.x * s);
  }

  /** The abdomen's look round for trunks (one visitor made once, its state in `tail`: no closure per frame). */
  private readonly tail = { x: 0, z: 0, sin: 0, cos: 1, dodge: 0, lift: 0 };
  private readonly tailTrunk = (circle: Circle): void => {
    if (circle.low !== undefined || circle.climb) return;
    const tail = this.tail, dx = circle.x - tail.x, dz = circle.z - tail.z, overlap = TAIL.radius + circle.r - Math.sqrt(dx * dx + dz * dz);
    if (overlap <= 0) return;
    const across = dx * tail.cos - dz * tail.sin, push = Math.min(TAIL.most, overlap / TAIL.back * 1.4);
    if (push > Math.abs(tail.dodge)) { tail.dodge = across > 0 ? push : -push; tail.lift = Math.min(0.35, overlap * 0.3); }
  };

  /**
   * The face: the fangs part to strike and work at a taken Wick, and chatter in short dry bursts while it watches
   * (a click as they shut); the feelers tap with the walk, taste the air as it watches, twitch, and reach for a
   * taken Wick.
   */
  private poseFace(rear: number, dt: number, time: number, x: number, z: number): void {
    const rig = this.rig;
    if (!rig) return;
    let open = Math.max(rear, this.lunging, this.holding * (0.55 + Math.sin(time * 13) * 0.45));
    this.nextChatter -= dt;
    if (this.nextChatter <= 0) {
      this.nextChatter = 2.5 + Math.random() * 4;
      if (this.watching > 0.5) this.chatter = 0.4 + Math.random() * 0.35;
    }
    if (this.chatter > 0) {
      this.chatter -= dt;
      const cycle = Math.max(0, Math.sin(time * 72));
      open = Math.max(open, cycle * 0.45);
      const shut = cycle < 0.12;
      if (shut && !this.fangsShut) this.onClick?.(x, z, 0.5, 'fang');
      this.fangsShut = shut;
    }
    this.nextFeeler -= dt;
    if (this.nextFeeler <= 0) {
      this.nextFeeler = 0.4 + Math.random() * 1.6;
      if (!reducedMotion) this.feelerTwitch[Math.random() < 0.5 ? 0 : 1] = (Math.random() - 0.3) * 0.5;
    }
    const moving = Math.min(1, hypot2(this.vx, this.vz) / 1.5);
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1, fang = rig.fangs[k], feeler = rig.feelers[k];
      // Fangs hang down and forward, spreading as they open; each hooks in toward the other (its −X).
      D.set(-side * (0.08 + open * 0.42), -0.86 + open * 0.3, 0.5 + open * 0.25).normalize();
      this.orient(fang, fang.position, D, O.set(-side, 0, 0));
      this.feelerTwitch[k] *= Math.exp(-dt * 9);
      const raise = Math.sin(time * 7.5 + k * Math.PI) * 0.12 * moving + Math.sin(time * 2.6 + k * 1.7) * 0.22 * this.watching + this.feelerTwitch[k] + rear * 0.6;
      const attend = this.watching * (1 - this.holding) * (reducedMotion ? 0.2 : 1);
      const reach = Math.max(0, Math.sin(time * 1.2 + k * Math.PI)) * attend;
      D.set(-side * 0.35 + THREE.MathUtils.clamp(this.prey.x * 0.12, -0.15, 0.15) * reach, -0.5 + raise + reach * 0.08, 1 + reach * 0.16).normalize();
      if (this.holding > 0.01) D.lerp(V.subVectors(this.prey, feeler.position).normalize(), this.holding).normalize();
      this.orient(feeler, feeler.position, D, O.set(-side, 0.4, 0));
    }
  }

  /**
   * Lean the body to the ground under its legs: pitch from the ground ahead and behind, roll from either side, and sit
   * at the mean of those heights (so on a rise or in a dip its legs reach both ways evenly).
   */
  private fitGround(x: number, z: number, heading: number, dt: number): void {
    const s = GLOAM.scale, sin = Math.sin(heading), cos = Math.cos(heading), along = SPAN.along * s, across = SPAN.across * s;
    // The surface under its span, the low things it climbs over included (a stone, a log, a fence it straddles) and the
    // roofs it walks over.
    // (Every frame it is drawn: plain calls, no closures.)
    const map = this.map;
    const front = map.surfaceAt(x + sin * along, z + cos * along), back = map.surfaceAt(x - sin * along, z - cos * along);
    const right = map.surfaceAt(x + cos * across, z - sin * across), left = map.surfaceAt(x - cos * across, z + sin * across), centre = map.ground(x, z);
    // Going up or down a wall it tilts much further.
    const most = Math.abs(front - back) > TILT.step || Math.abs(right - left) > TILT.step ? TILT.climb : TILT.max;
    const k = 1 - Math.exp(-dt * TILT.rate);
    this.pitch += (Math.max(-most, Math.min(most, -Math.atan2(front - back, along * 2))) - this.pitch) * k;
    this.roll += (Math.max(-most, Math.min(most, Math.atan2(right - left, across * 2))) - this.roll) * k;
    // Over something low it lifts its body clear of it as it climbs across.
    const over = Math.max((front + back + right + left) / 4, map.surfaceAt(x, z) - 0.2);
    this.lift += (over - centre - this.lift) * k;
  }

  dispose(): void {
    this.disposed = true;
    this.removeHoles?.(); this.removeHoles = null;
    this.root.removeFromParent();
    this.material?.dispose();
    this.fire?.dispose();
    this.rig?.mesh.geometry.dispose();
    this.rig?.mesh.skeleton.dispose();
    for (const sprite of this.sprites) { sprite.mesh.geometry.dispose(); (sprite.mesh.material as THREE.Material).dispose(); }
  }
}
