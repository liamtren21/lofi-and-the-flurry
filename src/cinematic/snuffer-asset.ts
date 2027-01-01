import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { SnufferPose } from './actors.js';
import { SNUFFER_CHEST_JOINT, type SnufferMotion } from './snuffer-motion.js';
import { SNUFFER } from '../config.js';
import { COAT_GRID, OPEN, onCloth } from './snuffer-rig.js';
import { BoneDangle, type DangleTuning } from './bone-dangle.js';
import { BRIM_KEY, brimOutline, brimShadow } from './snuffer-brim.js';
import { smoothstep } from '../util/math.js';
import { burnAway } from './snuffer-ash.js';
import { bakedSurface, loadProjectModel, releaseProjectModel, restSkeleton, sceneTextures, screenFraction } from '../render/imported-model.js';
import { DetailFade, screenLevel, detailMask } from '../render/detail-fade.js';

/** The packed Snuffer (`scripts/art/compress-snuffer.mjs`), through the engine's cache. The cache owns the source and its textures; every live actor owns its skeleton and material bindings. */
export function loadSnufferAsset(): Promise<THREE.Group> {
  return loadProjectModel('@project/assets/models/snuffer.glb', 'The Snuffer');
}

/** Once it is built (`SnufferAsset` copies all it draws but the textures), let the cache go of its source. */
export function releaseSnufferAsset(): void { releaseProjectModel('@project/assets/models/snuffer.glb'); }

/**
 * Its ember eyes, measured on the sculpt (model space, +Z ahead; its head's frame sits at `SNUFFER_HEAD`): each socket's
 * sunken middle and half its size across (kept unlit), the ember's place and size, and how far its glow spills over
 * the sacking round it. The left eye (from its own side, -X) is the narrow one. Measured again if the sculpt changes.
 */
interface SnufferEye { socket: readonly [number, number]; half: readonly [number, number]; ember: readonly [number, number, number]; radius: number; spill: readonly [number, number] }
export const SNUFFER_EYES: readonly [SnufferEye, SnufferEye] = [
  { socket: [-0.112, 2.915], half: [0.055, 0.034], ember: [-0.113, 2.914, 0.190], radius: 0.012, spill: [0.025, 0.085] },
  { socket: [0.111, 2.919], half: [0.066, 0.071], ember: [0.105, 2.911, 0.190], radius: 0.021, spill: [0.035, 0.115] },
];

interface JointBinding { bone: THREE.Bone; frame: THREE.Object3D; offset: THREE.Matrix4; }

/** Bones the performance has no frame of its own for, and the frame each rides (else the torso). */
const RIDES: Record<string, string> = { HatTip: 'Head', SleeveR: 'ForearmR', SleeveL: 'ForearmL' };
/** Bones whose vertices swing with the coat's cloth (the rest move with sleeves, hands, head and hat). */
const CLOTHED = new Set(['Root', 'Torso', 'Chest', 'Tail']);
/**
 * What dangles (`BoneDangle`, Oct 12 2026 review: a sine nodded the hat's whole head and the drapes were rigid): the
 * floppy crown of its hat lags the head's snaps and flight, and each bat-wing drape under a forearm hangs and swings
 * (`reach`: its tip at rest from the bone, model space, as the rig is built in `snuffer_p2_weights.py`).
 */
const DANGLES: readonly { bone: string; reach: readonly [number, number, number]; tuning: DangleTuning }[] = [
  { bone: 'HatTip', reach: [0, 0.26, 0], tuning: { stiffness: 110, damping: 9, hang: 0.12, most: 0.5 } },
  { bone: 'SleeveR', reach: [0, -0.39, 0], tuning: { stiffness: 38, damping: 4.5, hang: 0.85, most: 1.7 } },
  { bone: 'SleeveL', reach: [0, -0.39, 0], tuning: { stiffness: 38, damping: 4.5, hang: 0.85, most: 1.7 } },
];

/**
 * Shares each vertex's torso weight with the chest by its height (`SNUFFER.spine.band` about the hinge): all torso
 * below the band, all chest above it, so the coat bends smoothly through its middle. The chest takes a free influence
 * (or the smallest, folded into the torso's first).
 */
function spineWeights(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, joints: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  weights: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, torso: number, chest: number): void {
  const hinge = SNUFFER_CHEST_JOINT - SNUFFER.spine.chest, [low, high] = SNUFFER.spine.band;
  for (let i = 0; i < position.count; i++) {
    const share = smoothstep(hinge + low, hinge + high, position.getY(i));
    if (share <= 0) continue;
    let slot = -1;
    for (let k = 0; k < 4; k++) if (joints.getComponent(i, k) === torso && weights.getComponent(i, k) > 0) { slot = k; break; }
    if (slot < 0) continue;
    let weight = weights.getComponent(i, slot), free = -1, least = Infinity, leastSlot = -1;
    for (let k = 0; k < 4; k++) {
      if (k === slot) continue;
      const w = weights.getComponent(i, k);
      if (w <= 0) { free = k; break; }
      if (w < least) { least = w; leastSlot = k; }
    }
    if (free < 0) { weight += least; free = leastSlot; }
    weights.setComponent(i, slot, weight * (1 - share));
    joints.setComponent(i, free, chest);
    weights.setComponent(i, free, weight * share);
  }
}

export class SnufferAsset {
  readonly meshes: THREE.SkinnedMesh[] = [];
  readonly materials: THREE.Material[] = [];
  readonly textures: THREE.Texture[];
  readonly skeleton: THREE.Skeleton;
  readonly eyes = TSL.uniform(0);
  private readonly eyeOpen = TSL.uniform(new THREE.Vector2(1, 1));
  readonly clothFrame = TSL.uniform(new THREE.Matrix3());
  private readonly bindings: JointBinding[] = [];
  private readonly target = new THREE.Matrix4();
  private readonly world = new THREE.Matrix4();
  private readonly levels: THREE.SkinnedMesh[][] = [[], [], []];
  /** The brim's outline by angle, for its shadow on the face (the asset's own: disposed with it). */
  readonly brimOutline = brimOutline();
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly values: Record<string, number> = {};
  private detail = 1;

  constructor(source: THREE.Group, private readonly motion: SnufferMotion, night: NightRender, wool: THREE.DataTexture) {
    this.textures = sceneTextures(source);
    const original = source.getObjectByName('SnufferCoat_LOD0');
    if (!(original instanceof THREE.SkinnedMesh)) throw new Error('Snuffer asset is missing its production skeleton');
    const { bones: ordered, byName } = restSkeleton(original.skeleton.bones, motion.root);
    for (const [name, bone] of byName) this.bones.set(name, bone);
    for (const name of ['Root', 'Torso', 'Head', 'HatTip', 'HandR', 'HandL', 'FingerR2_0', 'FingerL2_0', 'SleeveR', 'SleeveL']) {
      if (!this.bones.has(name)) throw new Error(`Snuffer asset is missing joint ${name}`);
    }
    motion.root.updateMatrixWorld(true);
    // Finger pivots follow the painted anatomy, while the existing gesture curves retain their timing.
    for (const [name, frame] of motion.frames) {
      if (!name.startsWith('Finger')) continue;
      const bone = this.bones.get(name);
      if (!bone || !frame.parent) throw new Error(`Snuffer asset is missing finger ${name}`);
      bone.getWorldPosition(frame.position); frame.parent.worldToLocal(frame.position);
      frame.updateWorldMatrix(false, true);
    }
    motion.root.updateMatrixWorld(true);
    // Its spine (`SNUFFER.spine`; Oct 14 2026, the sculpt's coat is one bone from hem to shoulders): a chest bone at the
    // chest joint, a child of the torso, square to the root, ridden by the motion's `ribs`; the coat's weights are shared
    // between the two below (`spineWeights`).
    const torso = this.bones.get('Torso')!, chest = new THREE.Bone();
    chest.name = 'Chest'; torso.add(chest);
    const joint = motion.root.localToWorld(new THREE.Vector3(0, SNUFFER_CHEST_JOINT, 0));
    chest.position.copy(torso.worldToLocal(joint));
    chest.quaternion.copy(torso.getWorldQuaternion(new THREE.Quaternion())).invert().multiply(motion.root.getWorldQuaternion(new THREE.Quaternion()));
    chest.updateMatrixWorld(true);
    ordered.push(chest); this.bones.set('Chest', chest);
    const spine = { torso: ordered.indexOf(torso), chest: ordered.length - 1 };
    for (const bone of ordered) {
      const frame = motion.frames.get(bone.name) ?? motion.frames.get(RIDES[bone.name] ?? 'Torso')!;
      this.bindings.push({ bone, frame, offset: frame.matrixWorld.clone().invert().multiply(bone.matrixWorld) });
    }
    // Sort parent-before-child so `update()` can refresh each bone in O(1) without recursively walking descendants.
    const depthOf = (bone: THREE.Object3D): number => {
      let depth = 0;
      for (let at = bone.parent; at && at !== motion.root; at = at.parent) depth++;
      return depth;
    };
    this.bindings.sort((a, b) => depthOf(a.bone) - depthOf(b.bone));
    this.skeleton = new THREE.Skeleton(ordered);
    this.dangles = DANGLES.map(({ bone, reach, tuning }) => new BoneDangle(this.bones.get(bone)!, new THREE.Vector3(...reach), tuning));
    const clothed = ordered.map(bone => CLOTHED.has(bone.name));
    const materialMap = new Map<THREE.Material, THREE.Material>();
    const ash = burnAway(wool), mask = detailMask(night);
    // The hat's shadow on the top of its face (`snuffer-brim.ts`): the sack, its lids and its stitches take it.
    const brim = brimShadow(this.brimOutline), underBrim = { candleOcclusion: brim.mul(BRIM_KEY.candle), shade: TSL.vec2(0, brim.mul(BRIM_KEY.moon)) };
    source.traverse(node => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const lod = Number(node.name.slice(-1));
      if (!Number.isInteger(lod) || lod < 0 || lod > 2) throw new Error(`Unclassified Snuffer mesh ${node.name}`);
      if (Array.isArray(node.material)) throw new Error(`Unexpected material split in ${node.name}`);
      const skin = node.material as THREE.MeshStandardMaterial;
      let material = materialMap.get(skin);
      if (!material) {
        if (!skin.map) {
          // Flax thread needs the close lantern light; only the mouth's backing
          // should stay unlit. Sharing its low-light treatment flattened stitches.
          const thread = node.name.startsWith('MouthStitches');
          material = night.createMaterial({ name: `Snuffer · ${skin.name}`, albedo: TSL.vec3(skin.color.r, skin.color.g, skin.color.b).mul(ash.char),
            moon: thread ? 0.65 : 0.06, candle: thread ? 0.5 : 0.04, near: thread, fuzz: thread ? 0.12 : 0, gloss: thread ? 0.025 : 0,
            opacity: ash.kept.mul(mask), side: THREE.DoubleSide, ...(thread ? underBrim : {}) });
        } else {
          const { albedo, orm, normal } = bakedSurface(skin, `The Snuffer's ${skin.name}`);
          // The face's own material (its eye sockets: "recessed burlap sockets") keeps the deep recess unlit, feathering
          // its shadow along the sculpted wall into the burlap rim, and takes the embers' spill.
          const sockets = skin.name.includes('recessed'), at = TSL.positionGeometry;
          const [left, right] = SNUFFER_EYES;
          const recess = (eye: SnufferEye) => TSL.float(1).sub(TSL.smoothstep(0.8, 1.3, at.xy.sub(TSL.vec2(...eye.socket)).div(TSL.vec2(...eye.half)).length()));
          const glowOf = (eye: SnufferEye, open: Node<'float'>) => TSL.float(1).sub(TSL.smoothstep(eye.spill[0], eye.spill[1], at.sub(TSL.vec3(...eye.ember)).length())).mul(open);
          // P2's painted iris is not a light source. Keep the actual backing black,
          // feather into the cloth. The closing lids have their own fabric material.
          const cavity = sockets ? TSL.max(recess(left), recess(right))
            .mul(TSL.smoothstep(0.10, 0.14, at.z)).mul(TSL.float(1).sub(TSL.smoothstep(0.24, 0.30, at.z))) : TSL.float(0);
          const spill = sockets ? TSL.max(glowOf(left, this.eyeOpen.x), glowOf(right, this.eyeOpen.y)) : TSL.float(0);
          const emission = TSL.vec3(1, 0.18, 0.012).mul(spill).mul(0.035).mul(this.eyes).mul(TSL.float(1).sub(cavity));
          const grid = TSL.attribute<'vec3'>('snufferCloth', 'vec3');
          const offset = TSL.texture(motion.cloth.texture, TSL.vec2(grid.x.mul((COAT_GRID.columns - 1) / COAT_GRID.columns).add(0.5 / COAT_GRID.columns), grid.y.mul((COAT_GRID.rows - 1) / COAT_GRID.rows).add(0.5 / COAT_GRID.rows))).xyz.mul(grid.z);
          material = night.createMaterial({ name: `Snuffer · ${skin.name}`, albedo: albedo.mul(orm.r.mul(0.35).add(0.65)).mul(ash.char), normal,
            moon: 0.75, candle: 0.68, near: true, gloss: TSL.float(1).sub(orm.g).mul(0.10).add(orm.b.mul(0.18)), sharpness: 28,
            fuzz: orm.g.mul(TSL.float(1).sub(orm.b)).mul(0.18),
            emissive: emission.add(ash.glow), opacity: ash.kept.mul(mask), side: THREE.DoubleSide,
            position: TSL.positionLocal.add(this.clothFrame.mul(offset)), ...(/^Snuffer(Face|Lids)/.test(node.name) ? underBrim : {}) });
          if (sockets) {
            const surface = material as MeshBasicNodeMaterial;
            surface.colorNode = TSL.mix(surface.colorNode as Node<'vec3'>, TSL.vec3(0.001, 0.0003, 0.0001), cavity);
          }
        }
        materialMap.set(skin, material); this.materials.push(material);
      }
      const geometry = node.geometry.clone();
      const position = geometry.getAttribute('position'), joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight');
      spineWeights(position, joints, weights, spine.torso, spine.chest);
      // The burlap sack under the hat, marked in the sculpt (`mark_sack` in snuffer_p2_face.py): the brim's shadow falls on it.
      const sackMark = geometry.getAttribute('_sack'), coat = node.name.startsWith('SnufferCoat');
      geometry.deleteAttribute('_sack');
      const grid = new Float32Array(position.count * 3), spot = { u: 0, v: 0 };
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        onCloth(x, y - 1.45, z, spot);
        grid[i * 3] = spot.u; grid[i * 3 + 1] = spot.v; const sourceHeight = y < 1.45 ? (y - 0.25) / 1.2 : 1 + (y - 1.45) * 0.62 / 1.12;
        // Only what the torso carries swings with the cloth: a sleeve, a drape or a hand moves with its own bones (a
        // drape took the cloth's offset where it hung at rest, wherever its arm had gone).
        let carried = 0;
        for (let k = 0; k < 4; k++) if (clothed[joints.getComponent(i, k)]) carried += weights.getComponent(i, k);
        // The open coat has separate front edges: the straw down the middle stays put, and nearer each lapel follows it
        // (by the angle round the body, so nothing splits down the middle).
        const fabric = carried * smoothstep(0.12, OPEN, Math.abs(Math.atan2(x, z))) * smoothstep(0.06, 0.18, Math.hypot(x, z));
        // (How much of the cloth's swing each vertex takes: all of it at the hem, easing toward the sewn shoulders. Oct 11
        // 2026, Ricardo: "for the snuffers jacket please add some nice cloth physics": at 0.45 at most it hardly moved.)
        const swing = 1 - 0.45 * smoothstep(0.25, 0.95, sourceHeight);
        grid[i * 3 + 2] = coat ? (1 - smoothstep(0.9, 1.45, sourceHeight)) * fabric * swing : 0;
        // (Off the coat no vertex takes the cloth, so its place on the grid is free: it carries the sack's mark instead,
        // for the brim's shadow; the lids and stitches are sack all over. One more attribute would be a 9th vertex buffer.)
        if (!coat) grid[i * 3] = sackMark ? sackMark.getX(i) : 1;
      }
      geometry.setAttribute('snufferCloth', new THREE.BufferAttribute(grid, 3));
      const mesh = buildLodSkinnedMesh(node, geometry, material, lod);
      // ActorsView culls the whole articulated figure, including stretched arms and its attached effects.
      mesh.frustumCulled = false; motion.root.add(mesh); mesh.bind(this.skeleton, new THREE.Matrix4());
      this.meshes.push(mesh); this.levels[lod].push(mesh);
    });
    if (this.levels.some(meshes => meshes.length !== 5)) throw new Error('Snuffer asset is missing a detail level');
    for (const name of ['MouthOpen', 'BlinkL', 'BlinkR', 'AngryL', 'AngryR', 'SmileL', 'SmileR']) {
      if (!this.levels[0].some(mesh => mesh.morphTargetDictionary?.[name] !== undefined)) throw new Error(`Snuffer asset is missing expression ${name}`);
    }
    this.fade = new DetailFade(this.levels, 1);
  }

  /** Its levels' cross-fade (`detailMask` in its materials, with the burn-away's shape). */
  private readonly fade: DetailFade;
  private readonly dangles: BoneDangle[];
  private warmed = false;

  /** Pick its level by how much of the screen it fills (the finest only in a close-up), cross-fading to it. */
  selectDetail(camera: THREE.Camera | null, cinematic: boolean, warming: boolean, dt: number): void {
    if (warming) { this.fade.warm(true); this.warmed = true; return; }
    if (this.warmed) { this.warmed = false; this.fade.warm(false); }
    let level = 1;
    if (camera) {
      const fraction = screenFraction(camera, this.motion.root.getWorldPosition(this.scratch), 3.4 * this.motion.root.scale.y, camera.getWorldPosition(this.cameraPoint));
      level = screenLevel(this.detail, fraction, [0.55, 0.65], [0.23, 0.18], cinematic);
    }
    this.detail = level;
    this.fade.show(level);
    this.fade.step(dt);
  }
  private readonly scratch = new THREE.Vector3();
  private readonly cameraPoint = new THREE.Vector3();

  update(pose: SnufferPose, time: number, dt: number): void {
    const m = this.motion;
    // Update root's ancestors and the control-frame hierarchy (`body -> chest -> ribs -> head/arms/fingers`),
    // skipping the 15 SkinnedMeshes and 30+ bones that are about to be posed below.
    m.root.updateWorldMatrix(true, false);
    m.body.updateMatrixWorld(true);
    // Each control frame's delta is applied to the imported rest frame. Left-arm mirroring cancels at bind time.
    // `bindings` is sorted parent-before-child so `bone.parent.matrixWorld` is already fresh and each bone only
    // updates its own world matrix without recursively walking descendants.
    for (const binding of this.bindings) {
      const { bone, frame, offset } = binding;
      this.target.multiplyMatrices(frame.matrixWorld, offset);
      this.world.copy(bone.parent!.matrixWorld).invert().multiply(this.target);
      this.world.decompose(bone.position, bone.quaternion, bone.scale);
      bone.updateWorldMatrix(false, false);
    }
    // Then what dangles from them: the hat's crown and the drapes (the coat has its cloth).
    for (const dangle of this.dangles) dangle.step(dt);
    this.clothFrame.value.setFromMatrix4(m.body.matrix);
    this.eyes.value = m.eyeLevel; this.eyeOpen.value.set(1 - m.blinkL, 1 - m.blinkR);
    const v = this.values, glare = Math.max(0, -pose.brow), raised = Math.max(0, pose.brow);
    v.MouthOpen = Math.min(1, m.mouth); v.SmileL = v.SmileR = Math.max(0, m.smile); v.FrownL = v.FrownR = Math.max(0, -m.smile);
    v.BlinkL = m.blinkL; v.BlinkR = m.blinkR;
    v.AngryL = v.AngryR = glare; v.BrowUpL = v.BrowUpR = raised;
    v.WideL = v.WideR = pose.wide;
    // P2's closing fabric follows the expression under it, so a wide or raised
    // eye still seals on a blink. The tiny lid-only shapes cost no extra bones.
    v.LidWideL = m.blinkL * pose.wide; v.LidWideR = m.blinkR * pose.wide;
    v.LidBrowUpL = m.blinkL * raised; v.LidBrowUpR = m.blinkR * raised;
    v.LidAngryL = m.blinkL * glare; v.LidAngryR = m.blinkR * glare;
    v.MouthPucker = m.mouth * (0.12 + 0.08 * Math.sin(time * 9)); v.MouthWide = m.mouth * 0.15;
    const gaze = Math.sin(time * 0.43) * 0.22 * (1 - pose.shut);
    v.LookInL = v.LookOutR = Math.max(0, gaze); v.LookOutL = v.LookInR = Math.max(0, -gaze);
    for (const mesh of this.meshes) {
      if (!mesh.visible || !mesh.morphTargetInfluences || !mesh.morphTargetDictionary) continue;
      for (const name in mesh.morphTargetDictionary) mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]] = v[name] ?? 0;
    }
  }

  /** Hang what dangles where the rig holds it (a cut, a new scene). */
  reset(): void { for (const dangle of this.dangles) dangle.reset(); }

  dispose(): void { this.skeleton.dispose(); this.brimOutline.dispose(); }
}

/** LOD2 only appears below 18% screen height where mouth/lid morphs are sub-pixel; skipping them saves ~5.1 MB and 20 morph texture fetches/vertex. */
function buildLodSkinnedMesh(node: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, material: THREE.Material, lod: number): THREE.SkinnedMesh {
  if (lod === 2) geometry.morphAttributes = {};
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = node.name;
  if (lod < 2) {
    mesh.morphTargetDictionary = { ...node.morphTargetDictionary };
    if (node.morphTargetInfluences) mesh.morphTargetInfluences = node.morphTargetInfluences.map(() => 0);
  }
  return mesh;
}
