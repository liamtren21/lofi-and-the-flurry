import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { Sfx } from '../audio/sfx.js';
import { angleDelta, clamp, smoothstep } from '../util/math.js';
import { lensLayer } from '../render/lens-layer.js';
import { mergeGeometries } from '../render/shapes.js';
import { enableStorageInstanceMatrix } from '../render/instanced.js';
import { reducedMotion } from '../util/motion.js';

/** Each leg's hip along the body (fraction of `L`, + toward the tail) and its foot at rest: angle off forward, reach. */
const HIPS = [-0.1, -0.035, 0.03, 0.09];
const REST: readonly [number, number][] = [[0.62, 1.08], [1.28, 0.98], [1.95, 0.98], [2.55, 1.12]];
/**
 * Thigh, shin and foot (fractions of `L`): thigh and shin together a little longer than the farthest reach to the ankle,
 * so every leg bends at the knee; the foot lies along the glass.
 */
const THIGH = 0.54, SHIN = 0.56, TARSUS = 0.16;
/** The walk in, the stare, the scurry off (seconds come from the distances and these speeds, in `L` a second). */
const WALK = 2.3, SCURRY = 4.2, STARE = 1.1, STRIDE = 0.34;
/** Seconds to get up to speed; how near the stop (in `L`) it starts to slow; seconds the front legs take to rise and settle. */
const START = 0.15, SLOW = 0.6, FEEL_IN = 0.25, FEEL_OUT = 0.2;
/**
 * How far its body hangs off the glass (`L`); where its hips are, round the rim of the plate under its head (out from
 * its middle, and toward the glass); how far a stepping foot lifts.
 */
const BODY = { off: 0.3, hipOut: 0.1, hipUp: 0.1, lift: 0.5 } as const;

interface Point { x: number; y: number }

const H = new THREE.Vector3(), F = new THREE.Vector3(), K = new THREE.Vector3(), A = new THREE.Vector3(), D = new THREE.Vector3(), B = new THREE.Vector3();
const P = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4();

/**
 * Its material, writing what the lens layer keeps: how dark it is (lit a little from the room side, so its roundness
 * shows; `pale` for the plates of its underside), how much its edges catch the light behind it, and (`glint`) a cold
 * eyeshine.
 */
function spiderMaterial(glint = 0, pale = 0): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ name: glint ? 'Lens spider eyes' : pale ? 'Lens spider underside' : 'Lens spider' });
  material.toneMapped = false; material.fog = false;
  const normal = TSL.normalView, toward = TSL.positionView.negate().normalize();
  const shade = TSL.float(0.01 + pale).add(TSL.smoothstep(0.1, 1, normal.z.mul(0.6).add(normal.y.mul(0.4))).mul(0.035 + pale));
  const rim = TSL.float(1).sub(TSL.dot(normal, toward).abs()).clamp(0, 1).pow(2.0);
  material.fragmentNode = TSL.vec4(shade, rim, glint, 1);
  return material;
}

/** A ball scaled into an ellipsoid at (x, y, z) in the spider's frame (forward +y, toward the lens +z). */
function ellipsoid(rx: number, ry: number, rz: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z);
}

/** Non-indexed, positions and normals only, so the parts merge into one geometry. */
function plain(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  return flat;
}

/**
 * Its body: the head and the big abdomen, jaws, and a pelt of bristles standing off the abdomen and leaning back (a
 * blurred silhouette with fur on it reads as a spider; a smooth ball read as a ball), and its spinnerets.
 */
function bodyGeometry(): THREE.BufferGeometry {
  const parts = [ellipsoid(0.17, 0.2, 0.11, 0, 0.02, -BODY.off), ellipsoid(0.25, 0.33, 0.21, 0, -0.36, -BODY.off - 0.06),
    ellipsoid(0.05, 0.07, 0.05, -0.045, 0.2, -BODY.off + 0.04), ellipsoid(0.05, 0.07, 0.05, 0.045, 0.2, -BODY.off + 0.04)].map(plain);
  const centre = new THREE.Vector3(0, -0.36, -BODY.off - 0.06), radii = new THREE.Vector3(0.25, 0.33, 0.21), normal = new THREE.Vector3();
  const bristle = new THREE.ConeGeometry(0.009, 1, 4).translate(0, 0.5, 0), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (let i = 0; i < PELT; i++) {
    // (Spread evenly round it: a Fibonacci sphere.)
    const y = 1 - (i + 0.5) / PELT * 2, ring = Math.sqrt(1 - y * y), angle = i * 2.39996;
    normal.set(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
    const at = new THREE.Vector3(normal.x * radii.x, normal.y * radii.y, normal.z * radii.z).add(centre);
    q.setFromUnitVectors(UP, normal.add(new THREE.Vector3(0, -0.5, 0)).normalize());
    parts.push(plain(bristle.clone().applyMatrix4(m.compose(at, q, S.set(1, 0.05 + (i * 0.618 % 1) * 0.05, 1)))));
  }
  bristle.dispose();
  for (const side of [-1, 1]) parts.push(plain(new THREE.ConeGeometry(0.022, 0.07, 6).rotateX(Math.PI).rotateZ(side * 0.25).translate(side * 0.02, -0.7, -BODY.off - 0.04)));
  return mergeGeometries(parts);
}

/**
 * What its underside shows through the glass (Oct 13 2026, Ricardo: "we should see the underside of the spider on the
 * lens walking"): the pale breast plate under its head with the lip before it, the legs springing from round its rim,
 * the two pale book-lung patches at the front of the abdomen and a pale stripe down its belly.
 */
function undersideGeometry(): THREE.BufferGeometry {
  const near = (rz: number, z: number): number => -BODY.off + rz + z;
  return mergeGeometries([
    ellipsoid(0.095, 0.12, 0.025, 0, 0.01, near(0.11, -0.01)), ellipsoid(0.04, 0.03, 0.015, 0, 0.145, near(0.1, -0.02)),
    ellipsoid(0.05, 0.035, 0.012, -0.075, -0.13, near(0.13, 0)), ellipsoid(0.05, 0.035, 0.012, 0.075, -0.13, near(0.13, 0)),
    ellipsoid(0.06, 0.2, 0.01, 0, -0.4, near(0.15, -0.005)),
  ].map(plain));
}

/** Bristles along each leg's thigh and shin, and over its abdomen (as hairy as the Gloam: Oct 13 2026, Ricardo). */
const BRISTLES = 12, PELT = 260;

/** The spider: body and jaws, eyes, and its legs and palps (posed each frame). */
class SpiderModel {
  readonly root = new THREE.Group();
  /** Each leg's (and palp's) thigh, shin and foot, the knuckles at its hip, knee and ankle, and its bristles. */
  private readonly thighs: THREE.InstancedMesh;
  private readonly shins: THREE.InstancedMesh;
  private readonly feet: THREE.InstancedMesh;
  private readonly knuckles: THREE.InstancedMesh;
  private readonly bristles: THREE.InstancedMesh;
  private readonly fangs: THREE.Mesh[] = [];
  private readonly flesh = spiderMaterial();
  private readonly pale = spiderMaterial(0, 0.03);
  private readonly eyes = spiderMaterial(1);

  constructor() {
    this.root.name = 'Lens spider';
    this.root.add(new THREE.Mesh(bodyGeometry(), this.flesh), new THREE.Mesh(undersideGeometry(), this.pale));
    for (const side of [-1, 1]) {
      // Fangs hanging from the jaws toward the glass, working while it stares.
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.09, 8).rotateX(Math.PI / 2).translate(0, 0, 0.045), this.flesh);
      fang.position.set(side * 0.045, 0.24, -BODY.off + 0.06); fang.rotation.set(-0.5, side * 0.3, 0);
      this.fangs.push(fang); this.root.add(fang);
      // (Its eyes are on the front of its head: two catch the light over the jaws.)
      this.root.add(new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8).translate(side * 0.04, 0.215, -BODY.off - 0.02), this.eyes));
    }
    this.thighs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.036, 0.045, 1, 8).translate(0, 0.5, 0), this.flesh, 10);
    this.shins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.024, 0.036, 1, 8).translate(0, 0.5, 0), this.flesh, 10);
    this.feet = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.01, 0.022, 1, 6).translate(0, 0.5, 0), this.flesh, 10);
    this.knuckles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.044, 10, 8), this.flesh, 30);
    this.bristles = new THREE.InstancedMesh(new THREE.ConeGeometry(0.008, 1, 4).translate(0, 0.5, 0), this.flesh, 10 * 2 * BRISTLES);
    for (const mesh of [this.thighs, this.shins, this.feet, this.knuckles, this.bristles]) { enableStorageInstanceMatrix(mesh); mesh.frustumCulled = false; this.root.add(mesh); }
  }

  /** A segment from `a` to `b` (its geometry runs up +y from 0 to 1), with bristles along it from `bristle` on. */
  private segment(mesh: THREE.InstancedMesh, index: number, a: THREE.Vector3, b: THREE.Vector3, bristle = -1): void {
    D.subVectors(b, a);
    const length = D.length() || 1e-3;
    D.divideScalar(length);
    Q.setFromUnitVectors(UP, D);
    mesh.setMatrixAt(index, M.compose(a, Q, S.set(1, length, 1)));
    if (bristle < 0) return;
    // Round the segment and leaning toward its far end, as a spider's leg hairs do.
    E1.set(D.y, -D.x, 0); if (E1.lengthSq() < 1e-4) E1.set(1, 0, 0);
    E1.normalize(); E2.crossVectors(D, E1);
    for (let k = 0; k < BRISTLES; k++) {
      const turn = (index * 3 + k) * 2.39996, along = (k + 0.5) / BRISTLES;
      P.copy(a).addScaledVector(D, length * along);
      B.copy(E1).multiplyScalar(Math.cos(turn)).addScaledVector(E2, Math.sin(turn)).addScaledVector(D, 0.7).normalize();
      Q.setFromUnitVectors(UP, B);
      this.bristles.setMatrixAt(bristle + k, M.compose(P, Q, S.set(1, 0.07 + (k % 2) * 0.03, 1)));
    }
  }

  /**
   * One leg (or palp, `index` 8 and 9): from its hip to its foot on the glass, the knee bent up off the glass and
   * outward, the last short segment lying along the glass to the foot.
   */
  leg(index: number, hip: THREE.Vector3, foot: THREE.Vector3, thigh: number, shin: number, tarsus: number): void {
    // Its ankle: back from the foot toward the hip, a little off the glass.
    D.set(hip.x - foot.x, hip.y - foot.y, 0);
    const flat = D.length() || 1e-3;
    A.copy(foot).addScaledVector(D, tarsus * 0.92 / flat); A.z -= tarsus * 0.35;
    D.subVectors(A, hip);
    const length = D.length() || 1e-3, d = Math.min(thigh + shin - 1e-3, Math.max(Math.abs(thigh - shin) + 1e-3, length));
    D.divideScalar(length);
    // (Up off the glass, and out the way the leg reaches.)
    B.set(D.x * 0.5, D.y * 0.5, -1);
    B.addScaledVector(D, -B.dot(D)).normalize();
    const along = (thigh * thigh - shin * shin + d * d) / (2 * d), up = Math.sqrt(Math.max(0, thigh * thigh - along * along));
    K.copy(hip).addScaledVector(D, along).addScaledVector(B, up);
    this.segment(this.thighs, index, hip, K, index * 2 * BRISTLES);
    this.segment(this.shins, index, K, A, (index * 2 + 1) * BRISTLES);
    this.segment(this.feet, index, A, foot);
    this.knuckles.setMatrixAt(index * 3, M.makeTranslation(hip.x, hip.y, hip.z));
    this.knuckles.setMatrixAt(index * 3 + 1, M.makeTranslation(K.x, K.y, K.z));
    this.knuckles.setMatrixAt(index * 3 + 2, M.makeTranslation(A.x, A.y, A.z).multiply(M2.makeScale(0.7, 0.7, 0.7)));
  }

  /** Its fangs open by `open` (0..1). */
  jaws(open: number): void { for (const [i, fang] of this.fangs.entries()) fang.rotation.y = (i ? 1 : -1) * (0.3 + open * 0.35); }

  posed(): void { for (const mesh of [this.thighs, this.shins, this.feet, this.knuckles, this.bristles]) mesh.instanceMatrix.needsUpdate = true; }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) (mesh as THREE.InstancedMesh).dispose();
      else mesh.dispatchEvent({ type: 'dispose' });
    });
    this.flesh.dispose(); this.pale.dispose(); this.eyes.dispose();
  }
}

/**
 * A spiderling on the lens (Oct 12 2026, Ricardo: "a subtle jumpscare… one coming to us from behind the 'fourth wall'…
 * walking on the glass of the camera"): the first time the brood comes near in a run, one walks in from a bottom
 * corner across the glass, out of focus as anything that close to the lens is, stops and looks at you (front legs
 * feeling the air, fangs working, a hiss), then scurries off the way it came. A real spider (Oct 13 2026, Ricardo: the
 * drawn one looked "flat, and not the actual 3D spiders walking on them"): modelled, seen from below through the glass
 * it walks on (`lensLayer`), its feet planted on the glass on an alternating gait and its knees bent up away from it,
 * dark and backlit by the night beyond. Tiny taps on the glass as its feet come down. About four seconds.
 */
export class LensSpider {
  private model: SpiderModel | null = null;
  private sfx: Sfx | null = null;
  private active = false;
  private stage: 'in' | 'stare' | 'out' = 'in';
  private time = 0;
  private walked = 0;
  private lastStep = 0;
  private size = 200;
  private width = 0;
  private height = 0;
  private heading = 0;
  /** Where its legs' gait stood when it stopped, and the next whole step it settles to (all feet down). */
  private settleFrom = 0;
  private settleTo = 0;
  private readonly at: Point = { x: 0, y: 0 };
  private readonly halt: Point = { x: 0, y: 0 };
  private readonly exit: Point = { x: 0, y: 0 };

  /** `container` is the view it walks across (its size sets the spider's). */
  constructor(private readonly container: HTMLElement) {}

  /** On the glass now. */
  get busy(): boolean { return this.active; }

  /** In it comes, from a bottom corner; false (and nothing) for people who ask for less motion. */
  play(sfx: Sfx | null): boolean {
    if (this.active || reducedMotion) return false;
    const width = this.container.clientWidth, height = this.container.clientHeight;
    if (width < 50 || height < 50) return false;
    // (Read once: the engine reads the container's size each frame, so a read after a write here would force a layout.)
    this.width = width; this.height = height;
    this.sfx = sfx;
    this.size = Math.min(width, height) * 0.3;
    const side = Math.random() < 0.5 ? -1 : 1, L = this.size;
    this.at.x = side < 0 ? -1.4 * L : width + 1.4 * L; this.at.y = height + 0.6 * L;
    this.halt.x = side < 0 ? width * 0.24 : width * 0.76; this.halt.y = height * 0.52;
    this.exit.x = side < 0 ? -1.6 * L : width + 1.6 * L; this.exit.y = height * 0.18;
    this.heading = Math.atan2(this.halt.x - this.at.x, -(this.halt.y - this.at.y));
    this.stage = 'in'; this.time = 0; this.walked = 0; this.lastStep = 0;
    this.active = true;
    if (!this.model) { this.model = new SpiderModel(); lensLayer.scene.add(this.model.root); }
    lensLayer.active = true;
    this.draw(0);
    // A dry scrabble from its corner (no cartoon sting: it should creep, not announce itself).
    sfx?.play('chitter', { volume: 0.22, rate: 2.4, pan: side * 0.6 });
    return true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.time += dt;
    const L = this.size;
    if (this.stage === 'in' && this.walk(this.halt, WALK * L, dt, true)) {
      this.stage = 'stare'; this.time = 0;
      // Its feet finish the step they were in (to the next whole step, every foot down) as it stops.
      const stride = STRIDE * L;
      this.settleFrom = this.walked; this.settleTo = Math.ceil(this.walked / stride - 0.05) * stride;
      this.sfx?.play('hiss', { volume: 0.18, rate: 2.6, pan: this.pan() });
    } else if (this.stage === 'stare') {
      this.walked = this.settleFrom + (this.settleTo - this.settleFrom) * smoothstep(0, 0.22, this.time);
      // It turns a little toward the middle of the view, as if looking at you.
      const look = Math.atan2(this.width / 2 - this.at.x, -(this.height * 0.45 - this.at.y));
      this.heading += angleDelta(this.heading, look) * Math.min(1, dt * 3);
      if (this.time > STARE) {
        this.stage = 'out'; this.time = 0;
        this.sfx?.play('chitter', { volume: 0.2, rate: 2.9, pan: this.pan() });
      }
    } else if (this.stage === 'out' && this.walk(this.exit, SCURRY * L, dt, false)) { this.hide(); return; }
    this.draw(this.stage === 'stare' ? this.time : 0);
  }

  /** Off the glass at once (a cutscene, the bell, the title). */
  hide(): void {
    this.active = false;
    lensLayer.active = false;
  }

  dispose(): void { this.hide(); this.model?.dispose(); this.model = null; }

  /** Where it is across the view, for the stereo: -1 left … 1 right. */
  private pan(): number { return clamp((this.at.x / Math.max(1, this.width)) * 2 - 1, -1, 1) * 0.7; }

  /** Toward `to` at `speed` px a second (getting up to it, and slowing to a stop when `stop`), turning to face its way; true when it is there. */
  private walk(to: Point, speed: number, dt: number, stop: boolean): boolean {
    const dx = to.x - this.at.x, dy = to.y - this.at.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) return true;
    const pace = Math.min(1, this.time / START) * (stop ? Math.max(0.22, Math.min(1, d / (SLOW * this.size))) : 1);
    const step = Math.min(d, Math.max(0.2, speed * pace) * dt);
    this.at.x += dx / d * step; this.at.y += dy / d * step;
    this.walked += step;
    this.heading += angleDelta(this.heading, Math.atan2(dx, -dy)) * Math.min(1, dt * 8);
    // A tap on the glass each time a set of feet comes down.
    const steps = Math.floor(this.walked / (STRIDE * this.size));
    if (steps !== this.lastStep) { this.lastStep = steps; this.sfx?.play('click', { volume: 0.05, rate: 2 + Math.random() * 0.4, pan: this.pan() }); }
    return d - step < 1;
  }

  /**
   * The spider where it is, on the glass (`at` in the view's pixels, `heading` clockwise from up): legs on an alternating
   * gait (feet planted while the body passes over them, then lifted off the glass and swung ahead), the front pair
   * feeling the air and the fangs working while it stares (`stare` seconds into it).
   */
  private draw(stare: number): void {
    const model = this.model;
    if (!model) return;
    const L = this.size, unit = lensLayer.glass / this.height;
    model.root.position.set((this.at.x - this.width / 2) * unit, -(this.at.y - this.height / 2) * unit, 0);
    model.root.rotation.set(0, 0, -this.heading);
    model.root.scale.setScalar(L * unit);
    const phase = this.walked / (STRIDE * L);
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? -1 : 1, pair = i % 4, [angle, reach] = REST[pair];
      // Alternating fours: pairs 0 and 2 of one side with 1 and 3 of the other.
      const group = (pair + (side > 0 ? 1 : 0)) % 2, p = (phase + group) % 2;
      const stance = p < 1, offset = stance ? STRIDE * (0.5 - p) : STRIDE * (-0.5 + (p - 1)), lift = stance ? 0 : Math.sin((p - 1) * Math.PI);
      // The front pair rises off the glass to feel the air once its feet have settled, and comes down before it turns to go.
      const feel = pair === 0 && stare > 0
        ? (Math.sin(stare * 9 + side) * 0.18 + 0.3) * smoothstep(0.12, 0.12 + FEEL_IN, stare) * (1 - smoothstep(STARE - FEEL_OUT, STARE, stare)) : 0;
      H.set(side * BODY.hipOut, -HIPS[pair], -BODY.off + BODY.hipUp);
      const pull = 1 - lift * 0.08;
      F.set(side * Math.sin(angle) * reach * pull, (Math.cos(angle) * reach + offset) * pull + feel * 0.4, -lift * STRIDE * BODY.lift - feel * 0.9);
      model.leg(i, H, F, THIGH, SHIN, TARSUS);
    }
    // The palps: short feelers before its jaws, tapping as it stares.
    for (const side of [-1, 1]) {
      const tap = stare > 0 ? Math.max(0, Math.sin(stare * 11 + side * 1.7)) * 0.08 : 0;
      model.leg(side < 0 ? 8 : 9, H.set(side * 0.06, 0.17, -BODY.off + 0.02), F.set(side * 0.13, 0.38, -0.1 - tap), 0.14, 0.14, 0.06);
    }
    model.jaws(stare > 0 ? Math.max(0, Math.sin(stare * 7)) * smoothstep(0.2, 0.4, stare) : 0);
    model.posed();
  }
}
