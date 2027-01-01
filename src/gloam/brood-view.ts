import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from '../world/forest-map.js';
import { gloamMaterial } from './gloam-material.js';
import { packParts } from './gloam-model.js';
import { BODY as GLOAM_BODY, LEG, abdomenPart, carapacePart, cheliceraPart, femurPart, lowerPart } from './gloam-shapes.js';
import { angleDelta, hypot2 } from '../util/math.js';
import { reducedMotion } from '../util/motion.js';
import { BROOD } from '../config.js';
import type { Brood, Spiderling } from './brood.js';
import { FigureShadow } from '../render/figure-shadow.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { enableStorageInstanceMatrix, poolDrawn } from '../render/instanced.js';
import { uploadFirst } from '../render/upload.js';
import { silhouettes } from '../render/silhouette.js';

/** Spiderlings drawn at once, and their legs. */
const MOST = 24, LEGS = 8;
/** A leg's knee and foot in its own frame (`legGeometry`), for its shadow too; and the shadow's legs across (radius). */
const KNEE = new THREE.Vector3(0.17, 0.13, 0), FOOT = new THREE.Vector3(0.33, -0.29, 0), SHADOW_LEG = 0.035;
/** Each leg's root round the body (radians off its heading, from the front pair back), and how far out it reaches. */
const LEG_ANGLES = [0.55, 1.05, 1.6, 2.15];

/**
 * A spiderling is drawn from the Gloam's own shapes and with its own material (Oct 13 2026, Ricardo: "all spiders
 * should be as hairy as the gloam, same shader"), at `SCALE` of its size and `HAIR` of its hair (all of it: about 32k triangles a spiderling, the hair 15% of that).
 */
const SCALE = 0.24, HAIR = 1;
/** Where its head and abdomen sit, in its own frame (forward +z). */
const HEAD = new THREE.Vector3(0, 0.3, 0.06), BELLY = new THREE.Vector3(0, 0.33, -0.16);
const UP = new THREE.Vector3(0, 1, 0);

/** A part placed at `at`, turned so its +Y runs along `along`, at `scale`. */
function placed(at: THREE.Vector3, along: THREE.Vector3, scale: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize()), new THREE.Vector3().setScalar(scale));
}

/** Its body, made once: the Gloam's carapace (eyes and all), its marked abdomen and hairy jaws, at a spiderling's size. */
function bodyGeometry(): THREE.BufferGeometry {
  const carapace = new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE).premultiply(new THREE.Matrix4().makeTranslation(HEAD.x, HEAD.y, HEAD.z))
    .multiply(new THREE.Matrix4().makeTranslation(-GLOAM_BODY.carapace.x, -GLOAM_BODY.carapace.y, -GLOAM_BODY.carapace.z));
  const jaws = [-1, 1].map(side => ({
    part: cheliceraPart(side > 0 ? 1 : 2, HAIR),
    matrix: placed(new THREE.Vector3(side * 0.075, -0.06, 0.4).multiplyScalar(SCALE).add(HEAD), new THREE.Vector3(0, -0.75, 0.66), SCALE),
  }));
  return packParts([{ part: carapacePart(HAIR), matrix: carapace }, { part: abdomenPart(HAIR), matrix: placed(BELLY, UP, SCALE) }, ...jaws]);
}

/** One leg (+x out): the Gloam's thigh up to its knee and its lower leg down to its foot, each scaled to its length. */
function legGeometry(): THREE.BufferGeometry {
  const shin = FOOT.clone().sub(KNEE);
  return packParts([
    { part: femurPart(1, HAIR), matrix: placed(new THREE.Vector3(), KNEE, KNEE.length() / LEG.femur) },
    { part: lowerPart(1, HAIR), matrix: placed(KNEE, shin, shin.length() / LEG.lower) },
  ]);
}

/** A nest of silk: a lumpy, pale sac with a skirt of strands to the ground. */
function nestGeometry(): THREE.BufferGeometry {
  const sac = new THREE.IcosahedronGeometry(0.62, 3), position = sac.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const lump = 1 + Math.sin(v.x * 9.1 + v.y * 4.3) * 0.07 + Math.sin(v.z * 7.7 - v.y * 6.1) * 0.06;
    v.multiplyScalar(lump); v.y = v.y * 0.85 + 0.62;
    if (v.y < 0.2) v.y = 0.2 - (0.2 - v.y) * 0.3;
    position.setXYZ(i, v.x, v.y, v.z);
  }
  sac.computeVertexNormals();
  const flat = sac.index ? sac.toNonIndexed() : sac; if (flat !== sac) sac.dispose(); flat.deleteAttribute('uv');
  const p = flat.getAttribute('position'), colors: number[] = [];
  for (let i = 0; i < p.count; i++) { const shade = 0.55 + Math.min(1, p.getY(i) / 1.2) * 0.3; colors.push(shade, shade * 0.97, shade * 0.92); }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return flat;
}

/**
 * The Gloam's brood as drawn (`Brood` is the truth): each spiderling a small Gloam (its shapes, hair and material) on
 * eight legs that scurry while it runs and stand still between its bursts, its eyes shining back cold green, crouched
 * low as it creeps, a catch held under it; popped, it bursts and shrinks away (the presenter's sparks). Its nests: pale
 * lumpy sacs of silk, breathing, charring and shrinking as Wicks burn at them, gone once burned. Instanced: one draw each
 * for bodies, legs, their eyeshine and the nests.
 */
export class BroodView {
  private readonly bodies: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  /** The eyeshine round each pair: what gives one away out in the dark, and what to throw at. */
  private readonly shine: THREE.InstancedMesh;
  private readonly nests: THREE.InstancedMesh;
  /** The spiderlings in the outline mask as holes: a Wick behind one is not outlined (`SilhouetteMask.addHoles`). */
  private readonly removeHoles: (() => void)[];
  private readonly gait = new Map<number, number>();
  /**
   * Each spiderling's pace as drawn (where it was drawn last, and its speed smoothed): its legs and bob follow what the
   * eye sees, not the last simulation step (a paused night, a cutscene or slow motion left them scurrying in place).
   */
  private readonly pace = new Map<number, { x: number; z: number; speed: number }>();
  /** Each drawn spiderling's figure for its shadow (`ActorShadows`): its body and every leg as posed this frame. */
  readonly figures = Array.from({ length: MOST }, () => Object.assign(new FigureShadow(), { darkest: 0.5, limbOpacity: 0.9 }));
  figureCount = 0;
  /** Where the ear is (the little Keeper): only spiderlings this near tick their feet. */
  readonly ear = { x: 0, z: 0 };
  /** A spiderling's feet coming down near the ear (one tick a frame at most). */
  onStep?: (x: number, z: number, strength: number) => void;
  private ticked = false;
  private readonly live = new Set<number>();
  private readonly matrix = new THREE.Matrix4();
  private readonly leg = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly hip = new THREE.Vector3();
  private readonly knee = new THREE.Vector3();
  private readonly foot = new THREE.Vector3();

  constructor(night: NightRender, private readonly map: ForestMap, parent: THREE.Object3D) {
    // (The Gloam's material: its combed fur, velvet edge, markings and eyeshine; its eyes a little brighter, so a small
    // one glints back out of the dark beyond the crew's light.)
    const flesh = gloamMaterial(night, TSL.uniform(1.8), TSL.uniform(0), TSL.uniform(1));
    this.bodies = new THREE.InstancedMesh(bodyGeometry(), flesh, MOST);
    this.legs = new THREE.InstancedMesh(legGeometry(), flesh, MOST * LEGS);
    const glow = new MeshBasicNodeMaterial({ name: 'Spiderling eyeshine', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    glow.toneMapped = false; glow.fog = false;
    glow.colorNode = TSL.vec3(0.25, 0.9, 0.45).mul(TSL.dot(TSL.normalView, TSL.vec3(0, 0, 1)).abs().pow(3)).mul(TSL.sin(night.time.mul(3.1)).mul(0.1).add(0.55));
    // (A small glint over its eyes, a few pixels from the play camera: as wide as its head, it read as a green ball.)
    this.shine = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.04, 1).translate(0, 0.33, 0.15), glow, MOST);
    this.shine.renderOrder = 5;
    const silk = night.createMaterial({ name: 'Brood nest silk', vertexColors: true, near: true, fuzz: 0.6, rim: 0.4, translucent: 0.5, moon: 1.1,
      emissive: TSL.vec3(0.5, 0.32, 0.08).mul(TSL.smoothstep(0.3, 1.0, TSL.positionGeometry.y).oneMinus()).mul(0.12) });
    this.nests = new THREE.InstancedMesh(nestGeometry(), silk, 8);
    for (const mesh of [this.bodies, this.legs, this.shine, this.nests]) { enableStorageInstanceMatrix(mesh); mesh.count = 0; mesh.frustumCulled = false; parent.add(mesh); releaseOnceDrawn(mesh); }
    this.removeHoles = [this.bodies, this.legs].map(mesh => silhouettes.addHoles(mesh));
  }

  update(brood: Brood, alpha: number, time: number, dt: number): void {
    this.ticked = false;
    let n = 0;
    for (const spider of brood.spiders) {
      if (n >= MOST) break;
      this.pose(spider, n, alpha, time, dt);
      n++;
    }
    // (Every frame: nothing to upload with none out, and the gaits of spiderlings gone are dropped only when the count
    // falls, never by searching the brood for each.)
    const was = this.bodies.count;
    this.bodies.count = this.shine.count = n; this.legs.count = n * LEGS; this.figureCount = n;
    this.bodies.visible = this.shine.visible = this.legs.visible = poolDrawn(n);
    if (n > 0 || was > 0) {
      uploadFirst(this.bodies.instanceMatrix, n);
      uploadFirst(this.shine.instanceMatrix, n);
      uploadFirst(this.legs.instanceMatrix, n * LEGS);
    }
    if (this.gait.size > n) this.dropGaits(brood);
    let m = 0;
    for (const nest of brood.nests) {
      if (nest.burned) continue;
      const ground = this.map.ground(nest.x, nest.z), breathe = 1 + Math.sin(time * 1.4 + nest.x) * 0.03, size = 1 - nest.hits / BROOD.nest.hits * 0.3;
      this.position.set(nest.x, ground, nest.z); this.scale.set(size * breathe, size / breathe, size * breathe);
      this.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, nest.x * 1.3);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.nests.setMatrixAt(m++, this.matrix);
    }
    const wasNests = this.nests.count;
    this.nests.count = m; this.nests.visible = poolDrawn(m);
    if (m > 0 || wasNests > 0) uploadFirst(this.nests.instanceMatrix, m);
  }

  /** Forget the gait of every spiderling no longer out. */
  private dropGaits(brood: Brood): void {
    this.live.clear();
    for (const spider of brood.spiders) this.live.add(spider.id);
    for (const id of this.gait.keys()) if (!this.live.has(id)) { this.gait.delete(id); this.pace.delete(id); }
  }

  /**
   * Its pace as drawn (smoothed from where it was drawn last) and its gait's phase moved on by it; a tick of its feet
   * each time a set comes down near the ear (never more than one a frame). Returns the pace (metres a second).
   */
  private stride(spider: Spiderling, x: number, z: number, dt: number): number {
    let pace = this.pace.get(spider.id);
    if (!pace) { pace = { x, z, speed: 0 }; this.pace.set(spider.id, pace); }
    if (dt > 0) pace.speed += (Math.min(12, hypot2(x - pace.x, z - pace.z) / dt) - pace.speed) * (1 - Math.exp(-dt * 14));
    pace.x = x; pace.z = z;
    const before = this.gait.get(spider.id) ?? spider.seed * 10, gait = before + dt * pace.speed * 9;
    this.gait.set(spider.id, gait);
    if (!this.ticked && this.onStep && pace.speed > 0.6 && Math.floor(gait / Math.PI) !== Math.floor(before / Math.PI)
      && (x - this.ear.x) ** 2 + (z - this.ear.z) ** 2 < 14 * 14) { this.ticked = true; this.onStep(x, z, Math.min(1, pace.speed / 4)); }
    return pace.speed;
  }

  /** One spiderling: its body bobbing on its gait, crouched creeping, shrinking as it pops; its legs stepping in alternating fours. */
  private pose(spider: Spiderling, index: number, alpha: number, time: number, dt: number): void {
    const x = spider.px + (spider.x - spider.px) * alpha, z = spider.pz + (spider.z - spider.pz) * alpha;
    const heading = spider.pheading + angleDelta(spider.pheading, spider.heading) * alpha;
    const moved = this.stride(spider, x, z, dt), gait = this.gait.get(spider.id) ?? 0;
    const gone = spider.state === 'pop' || spider.state === 'gone' ? Math.min(1, spider.stateTime / 0.45) : 0;
    const hatch = spider.state === 'hatch' ? Math.min(1, spider.stateTime / 0.6) : 1;
    const size = 1.85 * hatch * (1 - gone * gone), low = spider.state === 'creep' || spider.state === 'drag' || spider.state === 'stalk' ? 0.8 : 1;
    // (Drawn a little bigger since Oct 11 2026, so a small Gloam reads in the grass when it comes for the Keeper.)
    // Its attack, as the Gloam's: reared up on its back legs, front legs high (`rear`); up in its leap (`air`); dazed after,
    // rocking (`daze`).
    const rear = spider.state === 'rear' ? Math.min(1, spider.stateTime / 0.22) : 0, leaping = spider.state === 'pounce' ? 1 : 0;
    const daze = spider.state === 'stunned' ? Math.max(0, 1 - spider.stateTime / BROOD.attack.stun) : 0;
    const ground = this.map.ground(x, z) + spider.air + rear * 0.05, bob = Math.abs(Math.sin(gait)) * 0.015 * Math.min(1, moved);
    const resting = 1 - Math.min(1, moved), detail = reducedMotion ? 0.25 : 1;
    const breathe = Math.sin(time * 2.2 + spider.seed * 12) * 0.018 * resting * detail;
    const searching = spider.state === 'prowl' ? Math.sin(time * 1.8 + spider.seed * 7) * 0.07 * resting * detail : 0;
    this.euler.set(-breathe - rear * 0.55 + leaping * 0.25, heading + searching, Math.sin(gait) * 0.028 * Math.min(1, moved) * detail + Math.sin(time * 19 + spider.seed * 9) * 0.24 * daze * detail);
    this.quaternion.setFromEuler(this.euler);
    this.position.set(x, ground + bob - (1 - low) * 0.05, z); this.scale.set(size * (1 - breathe * 0.5), size * low * (1 + breathe), size);
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.bodies.setMatrixAt(index, this.matrix);
    this.shine.setMatrixAt(index, this.matrix);
    // Its shadow's body: abdomen and head as one oval along its heading, as high as it is carried.
    const figure = this.figures[index], under = this.map.ground(x, z), sin = Math.sin(heading), cos = Math.cos(heading);
    figure.begin(x, z, 0.62 * size);
    if (size > 0.05) figure.oval(x - sin * 0.05 * size, z - cos * 0.05 * size, this.position.y - under + 0.3 * size * low, sin, cos, 0.25 * size, 0.13 * size);
    for (let leg = 0; leg < LEGS; leg++) {
      // Out to its side at its root's angle from forward (the leg is drawn along +x: a turn of `root` points it there),
      // swung fore and aft and lifted as it steps in alternating fours; a tremble while it stands.
      const side = leg < 4 ? 1 : -1, pair = leg % 4, a = LEG_ANGLES[pair], root = Math.atan2(-Math.cos(a), side * Math.sin(a));
      const phase = gait + ((pair + (side > 0 ? 0 : 1)) % 2 === 0 ? 0 : Math.PI), walking = Math.min(1, moved);
      // (Reared: the front pairs raised and pawing; leaping: reaching ahead, the back pairs trailing; dazed: twitching.)
      const raise = rear * (pair === 0 ? 1.15 + Math.sin(time * 9 + side) * 0.12 : pair === 1 ? 0.5 : 0) + leaping * (pair < 2 ? 0.45 : -0.1);
      // (A turn about up swings a leg on the +x side backward and one on the −x side forward: the stride takes `side`, so
      // every lifted leg swings ahead and every planted one sweeps back, as the leap's reach already did.)
      const swing = -side * Math.sin(phase) * 0.35 * walking * (1 - leaping) + leaping * (pair < 2 ? -0.35 : 0.35) * side + Math.sin(time * 23 + leg * 1.7) * 0.18 * daze * detail;
      const lift = Math.max(0, Math.cos(phase)) * 0.3 * walking * (1 - leaping) + raise + (pair === 0 ? Math.max(0, Math.sin(time * 2.1 + side + spider.seed * 5)) * 0.1 : Math.sin(time * 5 + leg) * 0.008) * resting * detail;
      this.euler.set(0, heading + root + swing, lift, 'YXZ');
      this.quaternion.setFromEuler(this.euler);
      this.leg.compose(this.position.set(x, ground + 0.3 * low * size + bob, z), this.quaternion, this.scale.set(size, size * low, size));
      this.legs.setMatrixAt(index * LEGS + leg, this.leg);
      if (size <= 0.05) continue;
      const hip = this.hip.set(0, 0, 0).applyMatrix4(this.leg), knee = this.knee.copy(KNEE).applyMatrix4(this.leg), foot = this.foot.copy(FOOT).applyMatrix4(this.leg);
      const kneeUp = knee.y - under, footUp = Math.max(0, foot.y - under);
      figure.limb(hip.x, hip.z, hip.y - under, knee.x, knee.z, kneeUp, SHADOW_LEG);
      figure.limb(knee.x, knee.z, kneeUp, foot.x, foot.z, footUp, SHADOW_LEG);
    }
  }

  dispose(): void {
    for (const remove of this.removeHoles) remove();
    for (const mesh of [this.bodies, this.legs, this.shine, this.nests]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); (mesh.material as THREE.Material).dispose(); }
  }
}
