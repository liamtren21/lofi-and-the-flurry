import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { angleDelta } from '../util/math.js';
import { reducedMotion } from '../util/motion.js';
import type { Crow, Crows } from './crows.js';
import { enableStorageInstanceMatrix, poolDrawn } from '../render/instanced.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { uploadFirst } from '../render/upload.js';
import { silhouettes } from '../render/silhouette.js';
import { crowArm, crowBody, crowEyes, crowFeather, crowHand, crowLeg } from './crow-shapes.js';

/** Crows drawn at once (`Crows` has as many). */
const MOST = 4;
/** Drawn bigger than life: a crow the size of a Wick's arm span is lost against the night. */
const SIZE = 1.9;
/** Where each wing is hinged on the body, and its wrist out along the inner wing. */
const SHOULDER = new THREE.Vector3(0.042, 0.026, 0.036), WRIST = 0.168;
const HIP = new THREE.Vector3(0.021, -0.036, -0.012);
/**
 * The feathers of one wing: nine secondaries along the inner wing's trailing edge (span x, length, width, splay) and
 * nine primaries rooted along the hand (span x, length, width, angle closed and spread out from straight back), the
 * fifth to seventh longest so the tip is round and the outer ones splay into the crow's fingers. Twelve tail feathers.
 */
const SECONDARIES = Array.from({ length: 9 }, (_, i) => ({ x: 0.012 + i * 0.019, length: 0.098 + i * 0.002, width: 0.03, splay: 0.02 + i * 0.012 }));
const PRIMARIES = [0.118, 0.13, 0.142, 0.156, 0.17, 0.178, 0.174, 0.16, 0.142].map((length, i) => ({
  x: 0.004 + i * 0.0085, length, width: i < 4 ? 0.028 : 0.024 - (i - 4) * 0.0012, closed: 0.12 + i * 0.035, open: 0.24 + i * 0.13,
}));
const TAIL = 12;
const FEATHERS = (PRIMARIES.length + SECONDARIES.length) * 2 + TAIL;

/** How a crow holds itself this frame (eased from what it is doing). */
interface CrowPose {
  phase: number;
  /** Wing beat: rate (beats a second), depth (radians), held raise (a V while it glides or hovers). */
  rate: number; depth: number; raise: number;
  /** 0 spread wide … 1 swept back against the body. */
  fold: number;
  /** Primaries splayed apart (1) or closed into a point (0); the tail fanned (1) or closed (0). */
  fingers: number; fan: number;
  /** Legs: tucked back (0) … hanging (0.5) … reaching forward with the talons (1). */
  legs: number;
  /** Tumbling (struck): the roll it is spinning through. */
  tumble: number;
}

/**
 * The Snuffer's crows as drawn (`Crows` is the truth): black birds with a cold blue sheen and two ember pinpricks for
 * eyes (its eyes). Every feather of the wings and tail is its own instance, posed each frame: gliding round their circle
 * on spread wings with the fingers apart and a few beats now and then; beating with the wrist folding on the upstroke;
 * hanging over a Wick with quick deep beats and the tail fanned down as a brake; diving with the wings swept back and,
 * near the end, the talons thrown forward; labouring with a Wick in its feet; and knocked tumbling when a thrown Wick
 * strikes it. Instanced: one draw each for the bodies, eyes, inner wings, hands, feathers and legs.
 */
export class CrowView {
  private readonly bodies: THREE.InstancedMesh;
  private readonly eyes: THREE.InstancedMesh;
  private readonly arms: THREE.InstancedMesh;
  private readonly hands: THREE.InstancedMesh;
  private readonly feathers: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  /** The crows in the outline mask as holes: a Wick behind one is not outlined (`SilhouetteMask.addHoles`). */
  private readonly removeHoles: (() => void)[];
  private readonly poses = new Map<number, CrowPose>();
  private readonly body = new THREE.Matrix4();
  private readonly arm = new THREE.Matrix4();
  private readonly hand = new THREE.Matrix4();
  private readonly part = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly shift = new THREE.Matrix4();
  /** The left side is the right one mirrored across the body and turned over in its own thickness. */
  private readonly mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  private readonly over = new THREE.Matrix4().makeScale(1, -1, 1);
  /** (A leg is symmetric across, not through its thickness: the left one is turned across instead.) */
  private readonly across = new THREE.Matrix4().makeScale(-1, 1, 1);
  private readonly quaternion = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3(SIZE, SIZE, SIZE);
  private readonly wanted: Omit<CrowPose, 'phase'> = { rate: 0, depth: 0, raise: 0, fold: 0, fingers: 0, fan: 0, legs: 0, tumble: 0 };
  private feather = 0; private leg = 0; private wing = 0;

  constructor(night: NightRender, parent: THREE.Object3D) {
    // Black under the crew's light: taking all of it (and wrapping it round) a crow hanging over the Wicks read as a brown
    // bird; it takes under half, from one side, and shows it in warm glints along its feathers. A thin rim: a feather
    // seen edge-on is all rim, and a stronger one lit the tail up as a pale stick.
    const feathers = night.createMaterial({ name: 'Crow feathers', vertexColors: true, near: true, candle: 0.42, wrap: 0.15, rim: 0.4, gloss: 0.4, sharpness: 26, sheen: 0.12, moon: 1.15, fuzz: 0.06 });
    const down = night.createMaterial({ name: 'Crow', vertexColors: true, near: true, candle: 0.45, wrap: 0.2, rim: 0.4, gloss: 0.26, sharpness: 18, moon: 1.1, fuzz: 0.24 });
    this.bodies = new THREE.InstancedMesh(crowBody(), down, MOST);
    this.arms = new THREE.InstancedMesh(crowArm(), feathers, MOST * 2);
    this.hands = new THREE.InstancedMesh(crowHand(), feathers, MOST * 2);
    this.feathers = new THREE.InstancedMesh(crowFeather(), feathers, MOST * FEATHERS);
    this.feathers.userData.maskGeometry = crowFeather(4, 3);
    this.legs = new THREE.InstancedMesh(crowLeg(), down, MOST * 2);
    const ember = new MeshBasicNodeMaterial({ name: 'Crow eyes' });
    ember.toneMapped = false; ember.fog = false;
    ember.colorNode = TSL.vec3(2.4, 0.7, 0.12);
    this.eyes = new THREE.InstancedMesh(crowEyes(), ember, MOST);
    const meshes = [this.bodies, this.eyes, this.arms, this.hands, this.feathers, this.legs];
    for (const mesh of meshes) { enableStorageInstanceMatrix(mesh); mesh.count = 0; mesh.frustumCulled = false; parent.add(mesh); releaseOnceDrawn(mesh); }
    this.removeHoles = [this.bodies, this.arms, this.hands, this.feathers, this.legs].map(mesh => silhouettes.addHoles(mesh));
  }

  update(crows: Crows, alpha: number, time: number, dt: number): void {
    let n = 0;
    this.feather = 0; this.leg = 0; this.wing = 0;
    for (const crow of crows.list) {
      if (!crow.out) { this.poses.delete(crow.id); continue; }
      this.pose(crow, n++, alpha, time, dt);
    }
    const was = this.bodies.count;
    this.bodies.count = this.eyes.count = n;
    this.arms.count = this.hands.count = this.wing;
    this.feathers.count = this.feather; this.legs.count = this.leg;
    const drawn = poolDrawn(n);
    for (const mesh of [this.bodies, this.eyes, this.arms, this.hands, this.feathers, this.legs]) mesh.visible = drawn;
    if (n > 0 || was > 0) {
      uploadFirst(this.bodies.instanceMatrix, n);
      uploadFirst(this.eyes.instanceMatrix, n);
      uploadFirst(this.arms.instanceMatrix, this.wing);
      uploadFirst(this.hands.instanceMatrix, this.wing);
      uploadFirst(this.feathers.instanceMatrix, this.feather);
      uploadFirst(this.legs.instanceMatrix, this.leg);
    }
  }

  /** What this crow is doing, as wingbeats, fold, fingers, tail and legs to ease toward. */
  private want(crow: Crow, time: number): Omit<CrowPose, 'phase'> {
    const glide = Math.max(0, Math.sin(time * 0.55 + crow.seed * 11)), out = this.wanted;
    switch (crow.state) {
      case 'circle': case 'arrive':
        // Gliding round on spread wings, a few beats now and then.
        out.rate = 3.3; out.depth = 0.08 + 0.62 * glide * glide; out.raise = 0.16 * (1 - glide); out.fold = 0.04; out.fingers = 1; out.fan = 0.4; out.legs = 0; out.tumble = 0;
        return out;
      case 'mark':
        // Hanging over its Wick: quick deep beats, tail fanned down as a brake, legs let down.
        out.rate = 5.6; out.depth = 0.95; out.raise = 0.18; out.fold = 0.12; out.fingers = 0.85; out.fan = 1; out.legs = 0.45; out.tumble = 0;
        return out;
      case 'dive': {
        // Wings swept back; near its Wick it flares them and throws its talons forward.
        const prey = crow.prey, near = prey ? Math.max(0, 1 - Math.sqrt((crow.x - prey.x) ** 2 + (crow.z - prey.z) ** 2) / 2.2) : 0;
        out.rate = 9; out.depth = 0.12 + 0.6 * near; out.raise = 0.45 - 0.5 * near; out.fold = 0.7 * (1 - near); out.fingers = 0.15 + 0.7 * near; out.fan = 0.15 + 0.8 * near; out.legs = near; out.tumble = 0;
        return out;
      }
      case 'carry':
        out.rate = 5.2; out.depth = 1.0; out.raise = 0.05; out.fold = 0.1; out.fingers = 0.9; out.fan = 0.85; out.legs = 0.5; out.tumble = 0;
        return out;
      case 'struck':
        out.rate = 8; out.depth = 1.2; out.raise = 0; out.fold = 0.3; out.fingers = 1; out.fan = 1; out.legs = 0.6; out.tumble = 1;
        return out;
      default:
        out.rate = 4.6; out.depth = 0.9; out.raise = 0; out.fold = 0.06; out.fingers = 0.9; out.fan = 0.3; out.legs = 0; out.tumble = 0;
        return out;
    }
  }

  private pose(crow: Crow, index: number, alpha: number, time: number, dt: number): void {
    const x = crow.px + (crow.x - crow.px) * alpha, y = crow.py + (crow.y - crow.py) * alpha, z = crow.pz + (crow.z - crow.pz) * alpha;
    const heading = crow.pheading + angleDelta(crow.pheading, crow.heading) * alpha;
    const speed = Math.sqrt(crow.vx * crow.vx + crow.vz * crow.vz), turning = angleDelta(crow.pheading, crow.heading) * 60;
    const want = this.want(crow, time);
    let pose = this.poses.get(crow.id);
    if (!pose) { pose = { phase: crow.seed * 6, ...want }; this.poses.set(crow.id, pose); }
    // Eased toward what it is doing (quick: a dive's flare is a fraction of a second).
    const k = Math.min(1, dt * 7);
    for (const key of ['rate', 'depth', 'raise', 'fold', 'fingers', 'fan', 'legs', 'tumble'] as const) pose[key] += (want[key] - pose[key]) * k;
    const depth = pose.depth * (reducedMotion ? 0.5 : 1);
    pose.phase += dt * pose.rate * Math.PI * 2;
    const beat = Math.sin(pose.phase), lift = Math.cos(pose.phase);
    // The upstroke folds the wrist and closes the fingers; the downstroke spreads them.
    const upstroke = Math.max(0, lift), elevation = pose.raise + beat * depth;
    const fold = Math.min(1, pose.fold + upstroke * 0.42 * Math.min(1, depth)), fingers = pose.fingers * (1 - upstroke * 0.55 * Math.min(1, depth));

    // Banking into its turns, nose down as it drops and up as it climbs, tail low and heavy carrying; struck, it rolls over.
    const bank = Math.max(-0.7, Math.min(0.7, -turning * 0.12)) + pose.tumble * Math.sin(crow.stateTime * 11) * 1.4;
    const pitch = Math.atan2(-crow.vy, Math.max(0.5, speed)) * 0.75 + (crow.state === 'carry' ? -0.22 : 0) + (crow.state === 'mark' ? -0.35 : 0) + pose.tumble * 0.6;
    this.euler.set(pitch, heading, bank, 'YXZ');
    this.quaternion.setFromEuler(this.euler);
    // (Bobbing against each beat: the body rises as the wings come down.)
    this.position.set(x, y - beat * depth * 0.035, z);
    this.body.compose(this.position, this.quaternion, this.scale);
    this.bodies.setMatrixAt(index, this.body);
    this.eyes.setMatrixAt(index, this.body);

    for (const side of [1, -1]) {
      // Inner wing: hinged at the shoulder, raised by the beat, swept back by the fold, its leading edge up a little.
      this.local.makeTranslation(SHOULDER.x, SHOULDER.y, SHOULDER.z);
      this.local.multiply(this.turn.makeRotationY(fold * 1.15)).multiply(this.turn.makeRotationZ(elevation)).multiply(this.turn.makeRotationX(-0.08 - fold * 0.1));
      this.place(this.arm, this.local, side);
      this.arms.setMatrixAt(this.wing, this.arm);
      // The hand at the wrist: folded back further, lagging the beat.
      const handLocal = this.shift.copy(this.local).multiply(this.turn.makeTranslation(WRIST, 0, 0))
        .multiply(this.turn.makeRotationY(fold * 1.6)).multiply(this.turn.makeRotationZ(Math.sin(pose.phase - 0.9) * depth * 0.45));
      this.place(this.hand, handLocal, side);
      this.hands.setMatrixAt(this.wing, this.hand);
      this.wing++;
      // Secondaries along the inner wing's trailing edge, splaying a little outward and closing up as it folds.
      for (const f of SECONDARIES) {
        this.part.copy(this.local).multiply(this.turn.makeTranslation(f.x, 0, -0.03)).multiply(this.turn.makeRotationY(-f.splay * (1 - fold)))
          .multiply(this.turn.makeScale(f.width, f.width, f.length));
        this.placeFeather(this.part, side);
      }
      // Primaries fanning from the hand: spread into fingers, or closed into a point as the wrist folds.
      for (const f of PRIMARIES) {
        const angle = f.closed + (f.open - f.closed) * fingers * (1 - fold * 0.8);
        this.part.copy(handLocal).multiply(this.turn.makeTranslation(f.x, 0, -0.008)).multiply(this.turn.makeRotationY(-angle))
          .multiply(this.turn.makeScale(f.width, f.width, f.length));
        this.placeFeather(this.part, side);
      }
    }
    // The tail: twelve feathers fanned from the rump (the middle ones on top), pitched down as a brake.
    const fan = 0.08 + 0.42 * pose.fan, droop = 0.05 + 0.3 * pose.fan;
    for (let i = 0; i < TAIL; i++) {
      const u = (i - (TAIL - 1) / 2) / ((TAIL - 1) / 2), length = 0.16 - Math.abs(u) * 0.012;
      this.part.makeTranslation(0, 0.012 - Math.abs(u) * 0.004, -0.128).multiply(this.turn.makeRotationX(-droop)).multiply(this.turn.makeRotationY(-u * fan))
        .multiply(this.turn.makeScale(0.032, 0.032, length));
      this.feathers.setMatrixAt(this.feather++, this.shift.multiplyMatrices(this.body, this.part));
    }
    // Legs: tucked back under the tail in flight, let down, or thrown forward with the talons out.
    const swing = pose.legs < 0.5 ? 1.45 - pose.legs * 2 * 1.35 : 0.1 - (pose.legs - 0.5) * 2 * 0.75;
    for (const side of [1, -1]) {
      this.local.makeTranslation(HIP.x, HIP.y, HIP.z).multiply(this.turn.makeRotationX(swing));
      this.place(this.part, this.local, side, this.across);
      this.legs.setMatrixAt(this.leg++, this.part);
    }
  }

  /**
   * `out` = the body · this side's `local`: the left mirrored across the body and turned over in its own symmetry
   * (`flip`, its thickness for a wing part), so the two reflections make a turn and its faces stay the right way out.
   */
  private place(out: THREE.Matrix4, local: THREE.Matrix4, side: number, flip = this.over): void {
    if (side > 0) out.multiplyMatrices(this.body, local);
    else out.multiplyMatrices(this.body, this.mirror).multiply(local).multiply(flip);
  }

  private placeFeather(local: THREE.Matrix4, side: number): void {
    this.place(this.arm, local, side);
    this.feathers.setMatrixAt(this.feather++, this.arm);
  }

  dispose(): void {
    for (const remove of this.removeHoles) remove();
    (this.feathers.userData.maskGeometry as THREE.BufferGeometry | undefined)?.dispose();
    for (const mesh of [this.bodies, this.eyes, this.arms, this.hands, this.feathers, this.legs]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); (mesh.material as THREE.Material).dispose(); }
  }
}
