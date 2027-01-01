import * as THREE from 'three';
import type { NightRender } from '../render/night-material.js';
import type { NightWorld } from '../game/night-world.js';
import type { ForestMap } from '../world/forest-map.js';
import type { Effects } from '../fx/effects.js';
import { glowSprite } from '../render/shapes.js';
import { HEART_AT, HEART_SCALE, emissiveRim, heartCage, heartShape, heartbeat, merged } from './actor-parts.js';
import { smoothstep } from '../util/math.js';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { HEART_HANG } from './places.js';

import type { KeeperTextures } from '../keeper/keeper-textures.js';
import { FIRE_POINTS, SnufferModel } from './snuffer-model.js';
import { SNUFFER_ASH } from './snuffer-ash.js';
import { FlameSprites } from '../fx/flame-sprites.js';
import type { Actors, SnufferPose, WatcherPose } from './actors.js';
import { HaloPool } from '../render/halo-pool.js';
import { loadSnufferAsset, releaseSnufferAsset } from './snuffer-asset.js';
import { disposeLoadedScene } from '../render/imported-model.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { silhouettes } from '../render/silhouette.js';
import { splatAt } from '../light/light-field.js';

/**
 * The imported story actors (about 28 MB together): their loaded scenes, owned by the engine's cache. Each is taken
 * out of this object once its model is built (others, such as the boot's own promise, still hold the object).
 */
export interface ActorSources { snuffer: THREE.Group | null }

/** Ingrid is loaded and animated exclusively by ToyCast. */
export async function loadActorSources(): Promise<ActorSources> {
  return {snuffer:await loadSnufferAsset()};
}

/** The Heart Lantern's halo (metres across, from afar), and the lens distances over which it draws in toward it. */
const HALO_SIZE = 1.5, HALO_NEAR = [1.5, 6] as const;

/** How far each actor can reach from its spot (arms flung out, a swinging lantern, a lit door), for telling when it is off screen. */
const SNUFFER_REACH = 2.7;

/** The tether's strands, the points along each, and how wide each strand is at its middle (metres). */
const TETHER = { strands: 3, points: 40, width: 0.022, twist: 0.06 } as const;

/**
 * The Heart Lantern's light streaming into Old Jack while it hangs before him: three thin strands of gold that twist
 * round one arc from the heart into his grin, pulses of light running along them into him, and now and then a spark
 * carried along. Camera-facing ribbons worked out on the CPU (360 points, only while it shows), in one additive draw.
 */
class HeartTether {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly attribute: THREE.BufferAttribute;
  private readonly strength = TSL.uniform(0);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private sparkAt = 0;

  constructor(night: NightRender, parent: THREE.Object3D) {
    const { strands, points } = TETHER, count = strands * points * 2;
    this.positions = new Float32Array(count * 3);
    const along = new Float32Array(count), side = new Float32Array(count), strand = new Float32Array(count), indices: number[] = [];
    for (let s = 0; s < strands; s++) for (let i = 0; i < points; i++) {
      const v = (s * points + i) * 2;
      along[v] = along[v + 1] = i / (points - 1); side[v] = -1; side[v + 1] = 1; strand[v] = strand[v + 1] = s;
      if (i > 0) indices.push(v - 2, v - 1, v, v - 1, v + 1, v);
    }
    const geometry = new THREE.BufferGeometry();
    this.attribute = new THREE.BufferAttribute(this.positions, 3);
    geometry.setAttribute('position', this.attribute);
    geometry.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geometry.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geometry.setAttribute('strand', new THREE.BufferAttribute(strand, 1));
    geometry.setIndex(indices);
    const material = new MeshBasicNodeMaterial({ name: 'Heart tether', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    const t = TSL.attribute<'float'>('along', 'float'), across = TSL.attribute<'float'>('side', 'float'), which = TSL.attribute<'float'>('strand', 'float');
    // Pulses of light running from the heart (0) into Old Jack (1), each strand its own beat; soft across, faded at each end.
    const wave = TSL.sin(t.mul(9).sub(night.time.mul(2.4)).add(which.mul(2.1)).mul(Math.PI)).mul(0.5).add(0.5);
    const pulse = wave.pow(6).mul(1.4).add(0.3), soft = TSL.float(1).sub(across.mul(across)).pow(1.5);
    const ends = TSL.smoothstep(0, 0.1, t).mul(TSL.float(1).sub(TSL.smoothstep(0.82, 1, t).mul(0.75)));
    material.colorNode = TSL.vec3(1.0, 0.6, 0.2).mul(pulse).mul(soft).mul(ends).mul(this.strength);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'Heart tether'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /**
   * From the heart at (hx, hy, hz) into the grin at (gx, gy, gz), `strength` 0..1, the strands facing `lens`. Sparks
   * (`effects.kindle`) ride along it now and then.
   */
  update(hx: number, hy: number, hz: number, gx: number, gy: number, gz: number, strength: number, time: number, lens: THREE.Vector3 | null, effects: Effects | null): void {
    this.mesh.visible = strength > 0.01;
    if (!this.mesh.visible) return;
    this.strength.value = strength;
    const { strands, points, width, twist } = TETHER, a = this.a.set(hx, hy, hz), c = this.c.set(gx, gy, gz);
    // An arc up and over from the heart to the grin.
    const b = this.b.set((hx + gx) / 2, Math.max(hy, gy) + 0.32, (hz + gz) / 2);
    for (let s = 0; s < strands; s++) for (let i = 0; i < points; i++) {
      const u = i / (points - 1), w = 1 - u, p = this.p;
      p.set(w * w * a.x + 2 * w * u * b.x + u * u * c.x, w * w * a.y + 2 * w * u * b.y + u * u * c.y, w * w * a.z + 2 * w * u * b.z + u * u * c.z);
      this.tangent.set(2 * w * (b.x - a.x) + 2 * u * (c.x - b.x), 2 * w * (b.y - a.y) + 2 * u * (c.y - b.y), 2 * w * (b.z - a.z) + 2 * u * (c.z - b.z)).normalize();
      // Each strand winds round the arc (out at the middle, together at the ends), turning slowly.
      this.up.set(0, 1, 0);
      this.side.crossVectors(this.tangent, this.up).normalize();
      this.up.crossVectors(this.side, this.tangent);
      const angle = u * Math.PI * 3 + s * (Math.PI * 2 / strands) + time * 1.3, out = twist * Math.sin(u * Math.PI);
      p.addScaledVector(this.side, Math.cos(angle) * out).addScaledVector(this.up, Math.sin(angle) * out);
      // Turned to the lens.
      if (lens) this.across.subVectors(lens, p); else this.across.set(0, 0, 1);
      this.across.cross(this.tangent).normalize().multiplyScalar(width * (0.45 + 0.55 * Math.sin(u * Math.PI)));
      const v = ((s * points + i) * 2) * 3;
      this.positions[v] = p.x - this.across.x; this.positions[v + 1] = p.y - this.across.y; this.positions[v + 2] = p.z - this.across.z;
      this.positions[v + 3] = p.x + this.across.x; this.positions[v + 4] = p.y + this.across.y; this.positions[v + 5] = p.z + this.across.z;
    }
    this.attribute.needsUpdate = true;
    if (effects && strength > 0.5 && time > this.sparkAt) { this.sparkAt = time + 0.45; effects.kindle(hx, hy, hz, gx, gy, gz); }
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

/** The Heart Lantern carried on its own: the round brass birdcage, a heart of light beating in it. */
class HeartModel {
  readonly root = new THREE.Group();
  readonly core: { level: { value: number } };
  readonly glow: { mesh: THREE.Mesh; strength: { value: number }; size: { value: number } };
  readonly meshes: THREE.Mesh[] = [];
  readonly materials: THREE.Material[] = [];
  private readonly beat: THREE.Mesh;
  private readonly sway = { x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0, ready: false };

  constructor(night: NightRender, parent: THREE.Object3D) {
    const metal = night.createMaterial({ name: 'Heart Lantern cage', near: true, vertexColors: true, gloss: 0.5, sharpness: 30, rim: 0.3 });
    const core = emissiveRim('Heart Lantern core', new THREE.Color(1.5, 0.5, 0.08), new THREE.Color(1.9, 1.3, 0.65), night);
    this.core = core; this.materials.push(metal, core.material);
    const frame = new THREE.Mesh(merged(heartCage(HEART_SCALE)), metal);
    this.beat = new THREE.Mesh(heartShape(HEART_SCALE * 1.1), core.material);
    this.beat.position.y = HEART_AT * HEART_SCALE;
    // (Lifted toward the eye: in Old Jack's grin, a halo this wide would otherwise be cut off by his face from an angle.)
    this.glow = glowSprite('Heart Lantern halo', new THREE.Color(1, 0.6, 0.2), HALO_SIZE, { lift: 0.9 });
    this.glow.mesh.position.y = HEART_AT * HEART_SCALE;
    this.meshes.push(frame, this.beat);
    for (const mesh of this.meshes) mesh.frustumCulled = false;
    this.root.add(frame, this.beat, this.glow.mesh);
    this.root.visible = false;
    parent.add(this.root);
  }

  /** Swinging a little after wherever it is carried, the heart turning and beating. */
  update(x: number, y: number, z: number, glow: number, time: number, dt: number): void {
    const sway = this.sway, h = Math.min(dt, 1 / 30);
    if (!sway.ready || (x - sway.px) ** 2 + (z - sway.pz) ** 2 > 2.25) { sway.ready = true; sway.x = sway.z = sway.vx = sway.vz = 0; sway.px = x; sway.pz = z; }
    // A pendulum hung from its ring: it lags behind the way it is carried and swings back.
    const ax = (x - sway.px) / Math.max(dt, 1e-3), az = (z - sway.pz) / Math.max(dt, 1e-3);
    sway.vx += (-sway.x * 30 - sway.vx * 3 - ax * 0.6) * h; sway.vz += (-sway.z * 30 - sway.vz * 3 - az * 0.6) * h;
    sway.x += sway.vx * h; sway.z += sway.vz * h; sway.px = x; sway.pz = z;
    this.root.position.set(x, y, z);
    this.root.rotation.set(Math.sin(time * 1.7) * 0.05 - sway.z * 0.4, time * 0.35, Math.sin(time * 1.3) * 0.05 + sway.x * 0.4);
    const beat = heartbeat(time);
    this.beat.scale.setScalar(1 + beat * 0.09);
    this.beat.rotation.y = -time * 0.35 + Math.sin(time * 0.8) * 0.4;
    this.core.level.value = glow * (0.85 + beat * 0.35);
    this.glow.strength.value = glow * (0.5 + beat * 0.22);
  }

  /**
   * `distance` from the lens (metres; Infinity unknown): its halo draws in toward the lantern as the lens comes near,
   * as the Snuffer's ember haze does. Held up before a close shot, a halo 1.5 m wide washed the whole frame beige.
   */
  near(distance: number): void {
    const near = smoothstep(HALO_NEAR[0], HALO_NEAR[1], distance);
    this.glow.size.value = HALO_SIZE * (0.3 + 0.7 * near);
    this.glow.strength.value *= 0.55 + 0.45 * near;
  }
}

/**
 * The eight eyes (metres at size 1, across and up from the middle of the front pair): the big front pair, the small pair
 * outside them, and the two pairs above; each with its radius and the order it opens in.
 */
const WATCHER_EYES: readonly (readonly [number, number, number, number])[] = [
  [-0.075, 0, 0.07, 0], [0.075, 0, 0.07, 0], [-0.21, 0.025, 0.045, 1], [0.21, 0.025, 0.045, 1],
  [-0.09, 0.12, 0.04, 2], [0.09, 0.12, 0.04, 2], [-0.25, 0.13, 0.038, 3], [0.25, 0.13, 0.038, 3],
];

/**
 * Draws the story's actors from their poses (see `actors.ts`) and lends the world their light: Granny's hand lantern,
 * a lit doorway, the Heart Lantern in the Snuffer's ribs or carried home. Smoke rolls off the Snuffer and its straw
 * throws sparks as it burns. Each model eases its own follow-through from how its pose moves between frames.
 */
export class ActorsView {
  // Built one by one on demand (see `prepare`): a player who has seen the story gets the title without paying for them.
  private snuffer!: SnufferModel;
  /** The Snuffer in the outline mask as a hole: a Wick behind it is not outlined (`SilhouetteMask.addHoles`). */
  private removeHoles: (() => void) | null = null;
  private heart!: HeartModel;
  private tether: HeartTether | null = null;
  /** How many of the two models exist (snuffer, heart, in that order). */
  private built = 0;
  private smokeTimer = 0;
  /** Flames over the Snuffer while it burns (made with its model). */
  private fire: FlameSprites | null = null;
  private flameTime = 0;
  private readonly point = new THREE.Vector3();
  private readonly flamePoint = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly keeper = { x: 0, z: 0 };
  /** Where the camera is this frame (the Snuffer plays to it), when it was given one. */
  private readonly lens = new THREE.Vector3();
  private lensKnown = false;
  private map: ForestMap | null = null;
  /** The ground under a point, made once for the models to call every frame. */
  private readonly ground = (x: number, z: number): number => this.map?.ground(x, z) ?? 0;
  /** What the camera sees this frame, when it was given one: an actor outside it is not posed or drawn. */
  private culling = false;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly view = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();

  /**
   * `textures`: the Keeper's cloth, thread, leather and wood, which Granny (the old Keeper) is made of too, and the
   * scarecrow's coat and hat (its sacking and straw are its own).
   */
  constructor(private readonly night: NightRender, private readonly parent: THREE.Object3D, private readonly effects: Effects | null, private readonly textures: KeeperTextures) {
    this.watchers = new HaloPool('Eyes in the dark', WATCHER_EYES.length * 2, parent);
    this.watchers.end();
  }
  private readonly watchers: HaloPool;
  private watching = false;

  /**
   * The imported Snuffer, once they have loaded (`provide`): nothing can be built before. Let go once both
   * are built (their models own copies of all they draw), and the engine's cache with them.
   */
  private sources: ActorSources | null = null;
  private provided = false;

  /** Hand over the loaded models (the boot waits for them only on a first visit, whose opening needs them at once). */
  provide(sources: ActorSources): void { this.sources = sources; this.provided = true; }

  /** True once the imported models are here (the title holds its play buttons until then). */
  get loaded(): boolean { return this.provided; }

  /** True once every model is built. */
  get ready(): boolean { return this.built >= 2; }

  /**
   * Builds the next model that is missing (about 450 ms in all, in two slices: the Snuffer with its textures,
   * the Heart Lantern). Returns true when there is nothing left to build. Safe to call at any time; frames that must draw
   * an actor call it until it is done, so nothing depends on idle time.
   */
  prepare(): boolean {
    const sources = this.sources;
    if (!this.provided) return false;
    // (Each source goes as soon as its model is built: they and their copies together were the boot's peak.)
    if (this.built === 0 && sources?.snuffer) {
      this.snuffer = new SnufferModel(this.night, this.textures.wool, sources.snuffer);
      this.parent.add(this.snuffer.root); releaseOnceDrawn(this.snuffer.root);
      this.removeHoles = silhouettes.addHoles(this.snuffer.root);
      this.fire = new FlameSprites(this.night, this.parent, FIRE_POINTS + 4, 'Snuffer fire');
      sources.snuffer = null; releaseSnufferAsset();
      this.sources=null;
    } else if (this.built === 1) this.heart = new HeartModel(this.night, this.parent);
    if (this.built < 2) this.built++;
    return this.ready;
  }

  /**
   * Per frame. `warming`: behind the loading cover, show every model once so its shaders compile before the story needs
   * them; `buried` does it unseen anywhere (under the ground ahead of the lens: a returning player's actors are built
   * after the cover lifts, and the Snuffer, which no longer looms all the last hour, compiled as it arrived: a 0.5 s
   * freeze as its scene began, Oct 14 2026). With a `camera`, an actor it cannot see is neither posed nor drawn (it still
   * lends its light to the world).
   */
  update(actors: Actors, world: NightWorld, time: number, dt: number, warming = false, camera: THREE.Camera | null = null, cinematic = false, buried = false): void {
    world.glowCount = 0;
    this.drawWatcher(actors.watcher, time);
    // Nothing to draw or light while no actor is shown: the models can wait. One that is needed is built right now.
    if (!this.ready) {
      // (Without its models (still loading) nothing can show: the title holds play until they are here.)
      if (!this.provided || !(actors.snuffer.shown || actors.granny.shown || actors.granny.door.shown || actors.heart.shown)) return;
      while (!this.prepare());
    }
    this.map = world.map;
    this.culling = !!camera && !warming;
    this.lensKnown = !!camera;
    if (camera) camera.getWorldPosition(this.lens);
    if (camera && this.culling) {
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, this.view.copy(camera.matrixWorld).invert());
      this.frustum.setFromProjectionMatrix(this.viewProjection, camera.coordinateSystem, camera.reversedDepth);
    }
    this.snuffer.detail(camera, cinematic, warming, dt);
    this.drawSnuffer(actors, world, time, dt);
    this.lightIngrid(actors, world, time);
    this.drawHeart(actors, world, time, dt);
    if (!warming) return;
    const hearth = world.map.hearth;
    let x = hearth.x, z = hearth.z + 3, y = world.map.ground(x, z);
    if (buried && camera) {
      // Some 18 m ahead of the lens and well under the ground there: inside the view (so it is drawn), hidden by the earth.
      camera.getWorldDirection(this.point);
      x = this.lens.x + this.point.x * 18; z = this.lens.z + this.point.z * 18; y = world.map.ground(x, z) - 7;
    }
    for (const root of [this.snuffer.root, this.heart.root]) { if (!root.visible || buried) root.position.set(x, y, z); root.visible = true; }
  }

  /** True when a sphere is on screen (always, while no camera is culling). */
  private seen(x: number, y: number, z: number, radius: number): boolean {
    if (!this.culling) return true;
    this.sphere.center.set(x, y, z); this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  private light(world: NightWorld, x: number, y: number, z: number, radius: number, intensity: number): void {
    if (intensity <= 0.01) return;
    const splat = splatAt(world.glows, world.glowCount);
    // (Its height above the ground, as every light's: a world height lifted it metres too high on the hills.)
    splat.x = x; splat.y = Math.max(0.05, y - world.map.ground(x, z)); splat.z = z; splat.radius = radius; splat.intensity = intensity;
    world.glowCount++;
  }

  private drawSnuffer(actors: Actors, world: NightWorld, time: number, dt: number): void {
    const pose = actors.snuffer, model = this.snuffer;
    if (!pose.shown) { model.root.visible = false; model.reset(); this.fire?.begin(); this.fire?.end(); return; }
    const ground = world.map.ground(pose.x, pose.z), scale = pose.scale;
    const heartRadius = 5.2 + Math.max(0, pose.heart - 1) * 3.5;
    // (The Heart Lantern in its fist is placed from the posed hand, so a thief holding it is always posed.)
    if (!actors.heart.held && !this.seen(pose.x, ground + pose.lift + 1.7 * scale, pose.z, (SNUFFER_REACH + Math.max(0, pose.stretch) * 1.2) * scale)) {
      // Out of sight: not posed or smoking, but the Heart Lantern in its ribs still lights what is on screen.
      model.root.visible = false; model.reset(); this.fire?.begin(); this.fire?.end();
      model.chestAt(pose, ground, this.point);
      this.light(world, this.point.x, this.point.y, this.point.z, heartRadius, pose.heart * (0.78 + heartbeat(time) * 0.12));
      return;
    }
    model.root.visible = true;
    const keeper = world.keeper, alpha = world.alpha;
    this.keeper.x = keeper.px + (keeper.x - keeper.px) * alpha; this.keeper.z = keeper.pz + (keeper.z - keeper.pz) * alpha;
    model.update(pose, ground, time, dt, this.keeper, this.lensKnown ? this.lens : null);
    model.chestPoint(this.point);
    this.light(world, this.point.x, this.point.y, this.point.z, heartRadius, pose.heart * (0.78 + heartbeat(time) * 0.12));
    this.burn(pose, model, world, ground, dt);
    this.emitSnufferSmoke(pose, model, ground, dt);
  }

  private emitSnufferSmoke(pose: SnufferPose, model: SnufferModel, ground: number, dt: number): void {
    // Black smoke off its shoulders and hat (flying, curling off its hem and streaming behind it); sparks while its straw burns.
    this.smokeTimer -= dt;
    if (this.smokeTimer > 0 || (pose.smoke <= 0.05 && pose.burn <= 0.05)) return;
    const speed = model.speed;
    this.smokeTimer = 0.09 / (1 + speed * 0.22);
    const hem = pose.fly > 0.5 && Math.random() < 0.5;
    if (hem) this.point.set((Math.random() - 0.5) * 0.8, -0.05 + Math.random() * 0.15, (Math.random() - 0.5) * 0.6).applyMatrix4(model.body.matrixWorld);
    else this.point.set((Math.random() - 0.5) * 0.6, 0.9 + Math.random() * 0.4, (Math.random() - 0.5) * 0.4).applyMatrix4(model.ribs.matrixWorld);
    if (pose.smoke > 0.05) {
      this.effects?.wisp(this.point.x, this.point.y, this.point.z, 1.6 * pose.smoke, model.vx * 0.35, model.vz * 0.35);
      if (pose.fly > 0.5 && speed > 1.2) {
        this.effects?.snufferWake(this.point.x, this.point.y, this.point.z, model.vx, model.vz, pose.smoke, pose.heart);
        if (pose.lift < 1.8 && speed > 3.5 && Math.random() < 0.45) {
          this.effects?.scuff(pose.x + (Math.random() - 0.5) * 0.8, ground, pose.z + (Math.random() - 0.5) * 0.8, -model.vx / speed, -model.vz / speed, 'leaves', 0.65);
        }
      }
    }
    if (pose.burn > 0.05 && Math.random() < pose.burn) this.effects?.ember(this.point.x, this.point.y - 0.6, this.point.z, 0.9);
  }

  /**
   * The Snuffer on fire: real flames on its straw and coat where they have caught (`pose.fire`), and, as it burns away
   * (`pose.ash`), the front climbing it from the hem: everything under it gone (its materials cut it away, `SNUFFER_ASH`),
   * the flames gathered thickest along it, eating upward, ash and embers peeling off it.
   */
  private burn(pose: SnufferPose, model: SnufferModel, world: NightWorld, ground: number, dt: number): void {
    const flames = this.fire, ash = pose.ash, s = pose.scale;
    // (In its own units over the ground: its hem at about 0.3, its hat's crown about 3.2.)
    const front = ash > 0 ? -0.35 + ash * 3.95 : -100;
    SNUFFER_ASH.front.value = front; SNUFFER_ASH.ground.value = ground; SNUFFER_ASH.scale.value = s;
    if (!flames) return;
    flames.begin();
    if (pose.fire > 0.01 || ash > 0) {
      // `model.update` already refreshed `body -> ribs -> head/arms` matrices this frame.
      let lit = 0;
      for (let i = 0; i < FIRE_POINTS; i++) {
        const share = model.firePoint(i, this.flamePoint), p = this.flamePoint, height = (p.y - ground) / s;
        if (height < front - 0.05) continue;
        // Along the burn front it roars; elsewhere it burns where it has caught, growing as the fire takes hold.
        const eating = ash > 0 ? Math.max(0, 1 - Math.abs(height - front - 0.2) / 0.55) : 0;
        const caught = share < pose.fire ? Math.min(1, 0.45 + (pose.fire - share) * 3) : 0;
        const strength = Math.max(caught, eating);
        if (strength < 0.05) continue;
        // Many wide, dim flames overlapping make a fire (bright ones add up to a blot, as on the thorns): each its own
        // size and flicker, rooted a little off its anchor.
        const seed = (i * 0.618034) % 1, flicker = 0.82 + Math.sin(this.flameTime * (8 + seed * 7) + seed * 40) * 0.18;
        const tall = (0.26 + seed * 0.24) * s * strength * (1 + eating * 0.35) * flicker;
        const jx = Math.sin(i * 12.9898) * 0.09 * s, jz = Math.cos(i * 78.233) * 0.09 * s;
        flames.add(p.x + jx, p.y - tall * 0.3, p.z + jz, tall, Math.sin(i * 1.7 + this.flameTime * 2) * tall * 0.1, Math.cos(i * 2.3 + this.flameTime * 1.7) * tall * 0.1,
          seed, 0.42, 0.22, 1.9 + eating * 0.4);
        lit += strength;
        const r = Math.random();
        if (r < dt * 2.5 * strength) this.effects?.fireSpark(p.x, p.y + tall * 0.6, p.z, 0, 0);
        else if (r < dt * 4 * strength) this.effects?.ember(p.x, p.y + tall * 0.4, p.z, 1.2);
        if (eating > 0.35 && Math.random() < dt * 14 * eating) this.effects?.ash(p.x, p.y, p.z, eating);
        if (eating > 0.5 && Math.random() < dt * 3) this.effects?.fireSmoke(p.x, p.y + tall, p.z, 0.8, 0, 0);
      }
      // Its own fire lights it and the ground round it.
      model.chestPoint(this.point);
      if (lit > 0.5) this.light(world, this.point.x, this.point.y - 0.5 * s, this.point.z, 3.2 * s, Math.min(2.2, 0.4 + lit * 0.09));
    }
    this.flameTime += dt;
    flames.end();
  }

  /** Keep the scene lighting without attaching a second doll or a fake door. */
  private lightIngrid(actors: Actors, world: NightWorld, time: number): void {
    const pose=actors.granny, door=pose.door;
    if(pose.shown && pose.lantern>0){
      const flicker=.88+Math.sin(time*11)*.06+Math.sin(time*23)*.04;
      this.light(world,pose.x,world.map.ground(pose.x,pose.z)+1.1,pose.z,4.2,pose.lantern*.65*flicker);
    }
    if(door.shown)this.light(world,door.x+Math.sin(door.yaw)*.8,world.map.ground(door.x,door.z)+1.1,door.z+Math.cos(door.yaw)*.8,4.5,door.glow*.7);
  }

  private drawHeart(actors: Actors, world: NightWorld, time: number, dt: number): void {
    const pose = actors.heart, model = this.heart;
    model.root.visible = pose.shown;
    if (!pose.shown) { if (this.tether) this.tether.mesh.visible = false; return; }
    let x = pose.x, y = pose.y, z = pose.z;
    if (pose.held && actors.snuffer.shown) {
      // Hanging by its ring from the thief's fist, then drawn into the cage in its ribs.
      this.snuffer.handPoint(this.hand).y -= 0.37 * HEART_SCALE;
      this.snuffer.chestPoint(this.chest).y -= HEART_AT * HEART_SCALE;
      const e = smoothstep(0, 1, pose.into);
      x = this.hand.x + (this.chest.x - this.hand.x) * e; y = this.hand.y + (this.chest.y - this.hand.y) * e + Math.sin(e * Math.PI) * 0.25; z = this.hand.z + (this.chest.z - this.hand.z) * e;
    }
    model.update(x, y, z, pose.glow, time, dt);
    model.near(this.lensKnown ? Math.sqrt((this.lens.x - x) ** 2 + (this.lens.y - y) ** 2 + (this.lens.z - z) ** 2) : Infinity);
    this.light(world, x, y + HEART_AT * HEART_SCALE, z, 7, pose.glow * (1.2 + heartbeat(time) * 0.15));
    // Hanging before Old Jack, its light streams into his grin.
    if (pose.tether > 0.01 && !pose.held) {
      this.tether ??= new HeartTether(this.night, this.parent);
      const hearth = world.map.hearth, grinZ = hearth.z + HEART_HANG.grin.forward;
      this.tether.update(x, y + HEART_AT * HEART_SCALE, z, hearth.x, world.map.ground(hearth.x, grinZ) + HEART_HANG.grin.up, grinZ, pose.tether * pose.glow, time,
        this.lensKnown ? this.lens : null, this.effects);
    } else this.tether?.update(0, 0, 0, 0, 0, 0, 0, time, null, null);
  }

  /** A spider's eight eyes in the dark (`WatcherPose`): cold eyeshine, opening pair by pair, with a slow uneven shimmer. */
  private drawWatcher(pose: WatcherPose, time: number): void {
    const halos = this.watchers;
    if (!pose.shown || pose.open <= 0.001) {
      if (this.watching) { halos.begin(); halos.end(); this.watching = false; }
      return;
    }
    const rx = Math.cos(pose.heading), rz = -Math.sin(pose.heading), lid = 1 - pose.blink, s = pose.size;
    halos.begin();
    WATCHER_EYES.forEach(([x, y, r, order], i) => {
      const open = smoothstep(order * 0.16, order * 0.16 + 0.35, pose.open) * lid;
      if (open <= 0.002) return;
      const shimmer = 0.85 + 0.15 * Math.sin(time * (2.3 + i * 0.37) + i * 1.7);
      const ex = pose.x + rx * x * s, ey = pose.y + y * s, ez = pose.z + rz * x * s, e = open * shimmer;
      halos.add(ex, ey, ez, r * s, 1.5 * e, 2.1 * e, 1.75 * e);
      halos.add(ex, ey, ez, r * 3.2 * s, 0.18 * e, 0.5 * e, 0.36 * e);
    });
    halos.end();
    this.watching = true;
  }

  dispose(): void {
    this.removeHoles?.(); this.removeHoles = null;
    this.watchers.dispose();
    this.fire?.dispose();
    this.tether?.dispose(); this.tether = null;
    if (this.sources?.snuffer) { disposeLoadedScene(this.sources.snuffer); releaseSnufferAsset(); }
    this.sources = null;
    const models = [this.snuffer, this.heart].slice(0, this.built);
    for (const model of models) {
      for (const mesh of model.meshes) { mesh.removeFromParent(); mesh.dispatchEvent({ type: 'dispose' }); mesh.geometry.dispose(); }
      for (const material of model.materials) material.dispose();
      model.glow.mesh.dispatchEvent({ type: 'dispose' });
      model.glow.mesh.geometry.dispose(); (model.glow.mesh.material as THREE.Material).dispose();
    }
    if (this.built > 0) {
      this.snuffer.disposeRig();
      for (const texture of this.snuffer.textures) texture.dispose();
      this.snuffer.root.removeFromParent();
    }
    if (this.built > 1) this.heart.root.removeFromParent();
  }
}
