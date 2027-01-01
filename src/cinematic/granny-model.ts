import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { NightRender } from '../render/night-material.js';
import type { KeeperTextures } from '../keeper/keeper-textures.js';
import { keeperMaterial } from '../keeper/keeper-material.js';
import { lampEyeGeometry, lampEyeMaterial } from '../keeper/keeper-eyes.js';
import { crankGeometry, lidGeometry, musicBoxGeometry } from '../keeper/keeper-shapes.js';
import { Spring, emissive } from './actor-parts.js';
import { glowSprite } from '../render/shapes.js';
import { angleDelta, clamp, smoothstep } from '../util/math.js';
import type { GrannyPose } from './actors.js';
import { buildGrannyAsset, LANTERN_CENTRE, LANTERN_HOOK, STAFF_FOOT, type GrannyBones, type GrannyDetail } from './granny-asset.js';
import { GrannyLantern } from './granny-lantern.js';

// Contact points measured on the approved mesh, in metres (+Z forward). Her posture is already in the mesh.
const STAFF_HAND = new THREE.Vector3(-0.253, 0.890, 0.247);
const BOX_HAND = new THREE.Vector3(-0.232, 0.776, 0.215);
const EYES = new THREE.Vector3(0.024, 1.206, 0.204);
const SCALE = 1.12;
/**
 * Her gait (model units, before `SCALE`): a cycle is two steps over `stride` metres of travel, each boot reaching
 * `reach` forward and back of her hips (about half a step, so a planted boot hardly slides) and lifted `lift` as it
 * swings, tucked in `tuck`, rolled `roll` heel to toe; her hips shifted `shift` over the standing foot and dropped `hipDrop`
 * on the swinging side, her body leaning `lean` over the standing foot. Turning: at most `turnRate` rad/s, `turnStep`
 * metres of stepping a radian, the hips leading by `hipsLead` of what is left to turn, a planted boot holding `footHold`.
 */
const GAIT = { stride: 0.7, reach: 0.15, lift: 0.06, tuck: 0.025, roll: 0.32, shift: 0.026, hipDrop: 0.04, lean: 0.1,
  turnRate: 2.2, turnStep: 0.45, hipsLead: 0.35, footHold: 0.5 } as const;
/** The nod on her voice's accents: an accent this far over her voice's slow average starts one, no sooner than `gap` s apart. */
const NOD = { onset: 0.3, gap: 0.2, kick: 2.7 } as const;
/**
 * The music box as she holds it: sitting in her lower mitten (`BOX_GRIP` out from the mitten to its middle; the box is
 * 0.23 m wide, 0.165 tall in her frame). It comes up from her belt (`BOX_POCKET`) as she brings it out.
 */
const BOX_GRIP = 0.135, BOX_POCKET = new THREE.Vector3(-0.2, 0.5, 0.2);

/** The approved Tripo Granny (`granny-asset.ts`), driven by the same story poses as the other actors. */
export class GrannyModel {
  readonly root = new THREE.Group();
  readonly lantern = { level: TSL.uniform(1) };
  readonly glow: ReturnType<typeof glowSprite>;
  readonly door: THREE.Mesh;
  readonly doorLight: ReturnType<typeof emissive>;
  readonly meshes: THREE.Mesh[];
  readonly materials: THREE.Material[];
  private readonly rigTextures: THREE.Texture[];
  private readonly bones: GrannyBones;
  private readonly skeleton: THREE.Skeleton;
  private readonly levels: GrannyDetail;
  private readonly staff: THREE.Mesh;
  private readonly lanternHang = new THREE.Group();
  private readonly candle: GrannyLantern;
  private readonly box = new THREE.Group();
  private readonly eyeLight = TSL.uniform(0.9);
  private readonly eyeBulbs: THREE.Mesh;
  // Named anchors also make cinematic framing independent of mesh topology.
  private readonly eyes = new THREE.Object3D();
  private readonly head: THREE.Bone;
  private readonly staffArm: THREE.Bone;
  private readonly boxArm: THREE.Bone;
  private readonly staffGrip = new THREE.Object3D();
  private readonly boxGrip = new THREE.Object3D();
  private readonly rest = new Map<THREE.Bone, THREE.Vector3>();
  private readonly last = { x: 0, z: 0, ready: false };
  private readonly stoop = new Spring(30, 7.5);
  private readonly reach = new Spring(34, 7);
  private readonly look = new Spring(14, 6);
  private readonly swingX = new Spring(26, 4);
  private readonly swingZ = new Spring(26, 4);
  private readonly hoodX = new Spring(24, 4);
  private readonly hoodZ = new Spring(24, 4);
  /**
   * Her head's turn and nod (Oct 11 2026, Ricardo: in the opening she "just snaps into different movements, such as her
   * looking down"): a cue sets where she looks at once; these ease her there, a little slower than a glance so it reads
   * as an old lady's.
   */
  private readonly headYaw = new Spring(26, 9);
  private readonly headPitch = new Spring(22, 8.5);
  /**
   * Her acting (Oct 12 2026, Ricardo: review her animations; in close-ups she stood still as she spoke): a nod on each
   * accent of her voice (`nod`, from how far its loudness runs above its own slow average, `voice`), and a slow tilt
   * and sway while she speaks (`speaking`); her bending in over the little Keeper (`patting`); the box coming up from her
   * belt (`boxIn`).
   *
   * (Oct 12 2026, later, Ricardo: "when she talks her head doesn't even wobble with her lines": the old nod was a slow
   * spring fed the accents, which smoothed every one of them away, leaving a degree or two.) Now each accent's onset kicks
   * a quick spring (`NOD`), in radians, and her head sways and tilts on two slow rhythms while she speaks.
   */
  private readonly nod = new Spring(120, 14);
  private sinceNod = 1;
  private readonly speaking = new Spring(6, 4);
  private voice = 0;
  /** How fast she is turning on the spot (rad/s, eased): turning, she steps round instead of spinning on a turntable. */
  private spin = 0;
  private readonly patting = new Spring(18, 6.5);
  private boxIn = 0;
  private speed = 0;
  private phase = 0;
  private heading = 0;
  private blink = 2;
  private readonly foot = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly local = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly hook = new THREE.Vector3();
  private readonly oldHook = new THREE.Vector3();
  private hooked = false;
  private readonly planted = new THREE.Vector3();
  private readonly plantFrom = new THREE.Vector3();
  private plantSet = false;
  private plantCycle = 0;
  private plantSwing = 1;
  private readonly joints: THREE.Bone[];

  constructor(night: NightRender, parent: THREE.Object3D, textures: KeeperTextures, asset: THREE.Group) {
    const rig = buildGrannyAsset(asset, night, this.root, this.lantern.level, this.eyeLight);
    this.joints = Object.values(rig.bones);
    this.bones = rig.bones; this.skeleton = rig.skeleton; this.staff = rig.staff; this.levels = rig.detail;
    this.head = rig.bones.head; this.staffArm = rig.bones.staffArm; this.boxArm = rig.bones.boxArm;
    this.meshes = [...rig.bodies, rig.staff, rig.lamp]; this.materials = [...rig.materials]; this.rigTextures = rig.textures;
    for (const bone of this.joints) this.rest.set(bone, bone.position.clone());
    const anchor = (point: THREE.Vector3, object: THREE.Object3D, bone: THREE.Bone) => {
      bone.updateWorldMatrix(true, false); object.position.copy(point); bone.worldToLocal(object.position); bone.add(object);
    };
    anchor(STAFF_HAND, this.staffGrip, this.staffArm); anchor(BOX_HAND, this.boxGrip, this.boxArm); anchor(EYES, this.eyes, this.head);
    const eyeMaterial = lampEyeMaterial('Granny · lamp eyes');
    this.eyeBulbs = new THREE.Mesh(lampEyeGeometry(0.017, 0.063, 1.3), eyeMaterial);
    this.eyeBulbs.name = 'Granny · lamp eyes'; this.eyeBulbs.position.set(0.006, 0, -0.012);
    this.eyeBulbs.frustumCulled = false; this.eyeBulbs.userData.silhouette = false;
    this.eyes.add(this.eyeBulbs); this.meshes.push(this.eyeBulbs); this.materials.push(eyeMaterial);
    this.root.add(this.staff, this.lanternHang); this.lanternHang.add(rig.lamp);
    this.candle = new GrannyLantern(night, this.root, this.lanternHang);
    this.glow = glowSprite('Granny lantern glow', new THREE.Color(1, 0.58, 0.22), 0.29);
    this.glow.mesh.position.copy(LANTERN_CENTRE); this.lanternHang.add(this.glow.mesh);
    const boxMaterial = keeperMaterial(night, textures, 'Granny music box', { glow: TSL.uniform(0), candle: 0.6 });
    this.materials.push(boxMaterial);
    const add = (geometry: THREE.BufferGeometry, into: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geometry, boxMaterial); mesh.frustumCulled = false; this.meshes.push(mesh); into.add(mesh);
    };
    add(musicBoxGeometry(), this.box);
    const lid = new THREE.Group(), crank = new THREE.Group();
    lid.position.set(0, 0.146, -0.09); crank.position.set(0.123, 0.075, 0);
    this.box.add(lid, crank); add(lidGeometry(), lid); add(crankGeometry(), crank);
    this.root.add(this.box); this.box.scale.setScalar(1 / SCALE);
    const door = this.doorLight = emissive('Doorway', new THREE.Color(1.15, 0.6, 0.24), night);
    this.door = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.7), door.material);
    this.meshes.push(this.door); this.materials.push(door.material); this.door.frustumCulled = false;
    this.root.name = 'Granny'; this.root.scale.setScalar(SCALE); this.root.visible = this.door.visible = false;
    parent.add(this.root, this.door);
  }

  update(pose: GrannyPose, ground: (x: number, z: number) => number, time: number, dt: number, light: THREE.Vector3): void {
    const moved = this.last.ready ? Math.hypot(pose.x - this.last.x, pose.z - this.last.z) : 0;
    if (!this.last.ready || moved > 1.2) this.settle(pose);
    else {
      this.speed += (moved / Math.max(dt, 0.001) - this.speed) * Math.min(1, dt * 8);
      this.phase += moved / GAIT.stride;
    }
    this.last.x = pose.x; this.last.z = pose.z;
    const turn = angleDelta(this.heading, pose.heading);
    // (She turns no faster than an old lady can, and each radian on the spot is a few shuffling steps round.)
    const turned = clamp(turn * Math.min(1, dt * 5), -GAIT.turnRate * dt, GAIT.turnRate * dt);
    this.heading += turned;
    this.spin += (Math.abs(turned) / Math.max(dt, 0.001) - this.spin) * Math.min(1, dt * 8);
    this.phase += Math.abs(turned) * GAIT.turnStep / GAIT.stride;
    this.root.position.set(pose.x, ground(pose.x, pose.z), pose.z); this.root.rotation.y = this.heading;
    const walk = Math.max(smoothstep(0.04, 0.40, this.speed), smoothstep(0.15, 0.8, this.spin) * 0.85);
    const beat = Math.sin(this.phase * Math.PI * 2), side = Math.cos(this.phase * Math.PI * 2);
    const stoop = this.stoop.step(pose.stoop, dt), offer = clamp(this.reach.step(pose.offer, dt), 0, 1);
    const look = this.look.step(pose.look, dt);
    // Her voice: an accent is the loudness above its own slow average; she speaks while there is any of it.
    this.voice += (pose.talk - this.voice) * Math.min(1, dt * 2.5);
    const accent = pose.talk - this.voice;
    this.sinceNod += dt;
    if (accent > NOD.onset && this.sinceNod > NOD.gap) { this.nod.kick(NOD.kick * clamp(accent, NOD.onset, 1)); this.sinceNod = 0; }
    const nod = this.nod.step(0, dt), speaking = clamp(this.speaking.step(pose.talk > 0.05 ? 1 : 0, dt), 0, 1);
    for (const bone of this.joints) { bone.position.copy(this.rest.get(bone)!); bone.rotation.set(0, 0, 0); }
    const b = this.bones;
    // The shuffle (Oct 12 2026; again later that day, Ricardo: "she doesn't walk and her feet are stuck… when she turns
    // she sort of glides"): steps as long as her travel (`GAIT.stride`, two steps a cycle, so a planted boot hardly slides),
    // each boot lifted and rolled heel to toe as it swings, her hips shifting over the standing foot (`side`: +1 while the
    // left one swings) and dropping a little on the swinging side, her body leaning over the standing foot, her head kept
    // level over it all. Turning on the spot her hips lead the turn and she steps round.
    const hipsRoll = side * GAIT.hipDrop * walk, torsoRoll = -side * GAIT.lean * walk;
    b.hips.position.y += (1 - Math.cos(this.phase * Math.PI * 4)) * 0.011 * walk;
    b.hips.position.x += side * GAIT.shift * walk;
    b.hips.rotation.set(stoop * 0.12 + walk * 0.04, look * 0.10 + beat * 0.05 * walk + clamp(turn, -1, 1) * GAIT.hipsLead, hipsRoll);
    // (Offering, her whole upper body leans in with what she holds; patting, she bends in over the little Keeper in small dips.)
    const pat = clamp(this.patting.step(pose.pat, dt), 0, 1), dip = pat * (0.05 + Math.max(0, Math.sin(time * 9)) * 0.035);
    b.torso.rotation.set(stoop * 0.25 + walk * 0.05 + nod * 0.3 + Math.sin(time * 1.6) * 0.008 + offer * 0.2 + dip, look * 0.24 - beat * 0.04 * walk, torsoRoll);
    let headYaw = clamp(turn * 0.6 + look * 0.45 + Math.sin(time * 0.47) * 0.055, -0.65, 0.65);
    let headPitch = -stoop * 0.22 - walk * 0.06 + Math.sin(time * 0.8) * 0.015;
    if (pose.gaze) {
      const dx = pose.gaze.x - pose.x, dz = pose.gaze.z - pose.z;
      headYaw = clamp(angleDelta(this.heading, Math.atan2(dx, dz)) - b.torso.rotation.y, -0.75, 0.75);
      headPitch = clamp(Math.atan2(this.root.position.y + EYES.y * SCALE - pose.gaze.y, Math.max(0.3, Math.hypot(dx, dz))) - stoop * 0.37, -0.35, 0.6);
    }
    headYaw = this.headYaw.step(headYaw, dt); headPitch = this.headPitch.step(headPitch, dt);
    // (Speaking: a nod on each accent, and her head swaying and tilting on two rhythms each while she talks, livelier as
    // her voice rises.)
    const lively = speaking * (0.7 + Math.min(0.6, this.voice * 1.5));
    const talkYaw = (Math.sin(time * 3.1) * 0.065 + Math.sin(time * 1.7 + 2) * 0.045) * lively;
    const talkTilt = (Math.sin(time * 2.3 + 1) * 0.05 + Math.sin(time * 1.1) * 0.03) * lively;
    b.head.rotation.set(headPitch + nod + Math.sin(time * 4.2 + 0.5) * 0.02 * lively, headYaw + talkYaw,
      Math.sin(time * 0.43) * 0.018 + talkTilt - (hipsRoll + torsoRoll) * 0.7);
    b.hood.rotation.set(this.hoodX.step(-headPitch * 0.3 - nod * 0.5 + beat * walk * 0.055, dt), 0, this.hoodZ.step(turn * 0.2 - talkTilt * 0.3, dt));
    b.braid.rotation.set(-stoop * 0.28 + Math.sin(time * 1.3) * 0.012 + walk * 0.06, 0, -beat * walk * 0.1);
    for (const [bone, sign] of [[b.footL, 1], [b.footR, -1]] as const) {
      // (Forward and back as the body passes over it; up and in while it swings, toe down as it leaves, heel first as it lands;
      // turning, the planted one keeps a little of where it pointed.)
      const lift = Math.max(0, sign * side);
      bone.position.z += sign * beat * walk * GAIT.reach;
      bone.position.y += lift * GAIT.lift * walk;
      bone.position.x += -Math.sign(bone.position.x || sign) * lift * GAIT.tuck * walk;
      bone.rotation.x = -sign * beat * walk * GAIT.roll;
      bone.rotation.y = -clamp(turn, -0.6, 0.6) * GAIT.footHold * (1 - lift);
    }
    // Her arms keep the sculpt's pose and move only with her body (Oct 13 2026, Ricardo: animating her hands apart from
    // the model "stretches other body mesh with it. Since it's glued to each other": the shawl and robe are skinned to
    // the sleeves). An offer or a pat is her whole upper body leaning in (her torso, above), the box sits in her lower
    // mitten, the lantern hangs from her mitten, and the crook is aimed at where her mitten is.
    // Only `root` is read here; `staffGrip`/`boxGrip` update their own bone chain on demand via `getWorldPosition()`.
    this.root.updateWorldMatrix(true, false);
    this.placeStaff(ground, walk, dt);
    if (!pose.stick && pose.door.shown) this.leanByDoor(pose.door, ground);
    this.staff.visible = pose.stick || pose.door.shown;
    this.boxIn = pose.box > 0.5 ? Math.min(1, this.boxIn + dt / 0.45) : 0;
    const rise = smoothstep(0, 1, this.boxIn);
    this.box.visible = pose.box > 0.5;
    if (this.box.visible) this.holdBox(offer, rise);
    this.staff.updateMatrix();
    if (this.staff.visible) this.hook.copy(LANTERN_HOOK).sub(STAFF_FOOT).applyMatrix4(this.staff.matrix);
    else { this.root.worldToLocal(this.staffGrip.getWorldPosition(this.hook)); this.hook.y -= 0.025; }
    if (!this.hooked) { this.oldHook.copy(this.hook); this.hooked = true; }
    const vx = (this.hook.x - this.oldHook.x) / Math.max(dt, 0.001), vz = (this.hook.z - this.oldHook.z) / Math.max(dt, 0.001);
    this.oldHook.copy(this.hook);
    this.lanternHang.position.copy(this.hook);
    this.lanternHang.rotation.set(this.swingX.step(clamp(vz * 0.15 + beat * walk * 0.07, -0.3, 0.3), dt), 0, this.swingZ.step(clamp(-vx * 0.15 - turn * 0.15, -0.3, 0.3), dt));
    this.blink -= dt; if (this.blink < -0.12) this.blink = 2.5 + Math.random() * 3;
    this.eyeLight.value = this.blink < 0 ? 0.12 : 0.8;
    this.eyeBulbs.scale.y = this.eyeLight.value / 0.8;
    this.lantern.level.value = pose.lantern * (1.1 + Math.sin(time * 11) * 0.07 + Math.sin(time * 23) * 0.05);
    this.candle.update(this.lantern.level.value, SCALE);
    this.glow.strength.value = pose.lantern * 0.065;
    // `this.candle.update` already refreshed `this.lanternHang.matrixWorld`.
    light.copy(LANTERN_CENTRE).applyMatrix4(this.lanternHang.matrixWorld);
  }

  /**
   * The box sitting in her lower mitten (her arms keep their sculpted pose: see `update`), tipped toward the little
   * Keeper as she offers it, and grown in from small as it comes up from her belt (`rise`), so it never pops into her hands.
   */
  private holdBox(offer: number, rise: number): void {
    this.root.worldToLocal(this.boxGrip.getWorldPosition(this.hand));
    this.box.position.set(this.hand.x + BOX_GRIP, this.hand.y - 0.07, this.hand.z).lerp(BOX_POCKET, 1 - rise);
    this.box.rotation.set(offer * 0.12, 0, 0);
    this.box.scale.setScalar((0.55 + 0.45 * rise) / SCALE);
  }

  /** Plant in world space: the body walks past the tip before lifting it for the next shuffle. */
  private placeStaff(ground: (x: number, z: number) => number, walk: number, dt: number): void {
    this.root.localToWorld(this.foot.copy(STAFF_FOOT));
    const cycle = Math.floor(this.phase);
    if (!this.plantSet) {
      this.planted.copy(this.foot); this.plantFrom.copy(this.foot); this.plantSwing = 1; this.plantSet = true;
    } else if ((walk > 0.2 && cycle !== this.plantCycle) || this.foot.distanceToSquared(this.planted) > 0.07) {
      this.plantFrom.lerpVectors(this.plantFrom, this.planted, smoothstep(0, 1, this.plantSwing));
      this.planted.copy(this.foot);
      this.planted.x += Math.sin(this.heading) * walk * 0.10; this.planted.z += Math.cos(this.heading) * walk * 0.10;
      this.plantSwing = 0;
    }
    this.plantCycle = cycle; this.plantSwing = Math.min(1, this.plantSwing + dt / 0.30);
    this.foot.lerpVectors(this.plantFrom, this.planted, smoothstep(0, 1, this.plantSwing));
    this.foot.y = ground(this.foot.x, this.foot.z) + STAFF_FOOT.y * SCALE + Math.sin(this.plantSwing * Math.PI) * 0.04;
    this.root.worldToLocal(this.foot); this.staff.position.copy(this.foot);
    // (Through her mitten where her body has carried it.)
    this.root.worldToLocal(this.staffGrip.getWorldPosition(this.hand));
    this.from.subVectors(STAFF_HAND, STAFF_FOOT).normalize(); this.to.subVectors(this.hand, this.foot).normalize();
    this.staff.quaternion.setFromUnitVectors(this.from, this.to);
  }

  private leanByDoor(door: GrannyPose['door'], ground: (x: number, z: number) => number): void {
    const sin = Math.sin(door.yaw), cos = Math.cos(door.yaw), x = door.x + cos * 0.68 + sin * 0.26, z = door.z - sin * 0.68 + cos * 0.26;
    this.staff.position.copy(this.root.worldToLocal(this.local.set(x, ground(x, z), z)));
    this.staff.rotation.set(-0.12, door.yaw - this.heading, 0.12);
  }

  lanternAt(pose: GrannyPose, ground: number, out: THREE.Vector3): THREE.Vector3 {
    if (!pose.stick && pose.door.shown) {
      const sin = Math.sin(pose.door.yaw), cos = Math.cos(pose.door.yaw);
      return out.set(pose.door.x + cos * 0.35 + sin * 0.45, ground + 1.4, pose.door.z - sin * 0.35 + cos * 0.45);
    }
    // (On the crook's hook, or hung from her upper mitten: as `update` hangs it, without posing her.)
    const hang = pose.stick ? LANTERN_HOOK : STAFF_HAND, drop = pose.stick ? 0 : 0.025;
    const sin = Math.sin(pose.heading), cos = Math.cos(pose.heading), x = hang.x, z = hang.z;
    return out.set(pose.x + (sin * z + cos * x) * SCALE, ground + (hang.y - drop + LANTERN_CENTRE.y) * SCALE, pose.z + (cos * z - sin * x) * SCALE);
  }

  private settle(pose: GrannyPose): void {
    this.last.ready = true; this.speed = 0; this.heading = pose.heading; this.hooked = false; this.plantSet = false;
    this.stoop.reset(pose.stoop); this.reach.reset(pose.offer); this.look.reset(pose.look);
    for (const spring of [this.swingX, this.swingZ, this.hoodX, this.hoodZ, this.headYaw, this.headPitch, this.nod, this.speaking]) spring.reset();
    this.patting.reset(pose.pat); this.voice = 0; this.boxIn = pose.box > 0.5 ? 1 : 0;
  }
  reset(): void { this.last.ready = false; }
  /** Pick her detail level for this frame's lens (see `GrannyDetail`). */
  detail(camera: THREE.Camera | null, cinematic: boolean, warming: boolean, dt: number): void { this.levels.select(camera, cinematic, warming, dt); }
  disposeRig(): void {
    this.skeleton.dispose();
    this.candle.dispose();
    for (const texture of this.rigTextures) texture.dispose();
  }
}
