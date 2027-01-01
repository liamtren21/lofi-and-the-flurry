import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from '../world/forest-map.js';
import type { Effects } from '../fx/effects.js';
import { splatAt, type LightSplat } from '../light/light-field.js';

import { KEEPSAKE } from '../config.js';
import type { Keepsakes } from './keepsakes.js';
import { smoothstep } from '../util/math.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { enableStorageInstanceMatrix, poolDrawn } from '../render/instanced.js';
import { uploadFirst } from '../render/upload.js';
import type { KeepsakeModels } from './keepsake-models.js';
import { KEEPSAKES } from './keepsake-plan.js';

/**
 * Each keepsake's own model (`KeepsakeModels`): asked for once it lies free within `reach` metres of the Keeper (well
 * before its gleam shows, so none pops in in sight), drawn `size` metres across within `shown` metres (past it, deep in the
 * fog, it is left out of the frame), and let go `release` seconds after it is found (the Keeper holds up a copy of it,
 * `held` metres across, meanwhile).
 */
export const KEEPSAKE_MODEL = { reach: 45, shown: 60, size: 0.36, held: 0.5, release: 6 } as const;

/** Silk wrapped round a keepsake: a lumpy pale cocoon, stood on end. */
function cocoonGeometry(): THREE.BufferGeometry {
  const sac = new THREE.IcosahedronGeometry(0.3, 3), position = sac.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const wound = 1 + Math.sin(v.y * 42 + v.x * 6) * 0.04 + Math.sin(v.x * 11 - v.z * 9) * 0.05;
    v.set(v.x * wound, v.y * 1.6 * wound + 0.5, v.z * wound);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  sac.computeVertexNormals();
  const flat = sac.index ? sac.toNonIndexed() : sac; if (flat !== sac) sac.dispose(); flat.deleteAttribute('uv');
  return flat;
}

/**
 * The keepsakes as drawn (`Keepsakes` is the truth): one lying free is its own model (`KEEPSAKE_MODEL`; the ice crystal
 * until it has loaded) floating at a Wick's height over the ground, turning slowly and bobbing, a warm halo round it, a
 * sparkle now and then and its own light on the ground (drawn only); one in silk is a pale cocoon glowing faintly from
 * inside, shrinking and charring as Wicks burn at it. (One in a nest is the brood's: `BroodView`.) Instanced: a draw
 * each for lockets, halos and cocoons; a draw for each model shown.
 */
export class KeepsakeView {
  private readonly charms: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly cocoons: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly axis = new THREE.Vector3(0, 1, 0);
  private sparkle = 0;
  /** Models placed in the woods, by keepsake id, and when each found one was found (its model let go after a while). */
  private readonly placed = new Map<number, THREE.Group>();
  private readonly found = new Map<number, number>();

  constructor(night: NightRender, private readonly map: ForestMap, private readonly effects: Effects | null, private readonly parent: THREE.Object3D,
    private readonly models: KeepsakeModels | null = null) {
    const ice=night.createMaterial({name:'Spring crystal',near:true,gloss:1.2,sharpness:42,sheen:.25,rim:.44,
      albedo:TSL.vec3(.14,.65,.85),emissive:TSL.vec3(.07,.29,.4)});
    this.charms=new THREE.InstancedMesh(new THREE.OctahedronGeometry(.17).scale(.77,1.23,.77),ice,KEEPSAKES.length);
    const halo = new MeshBasicNodeMaterial({ name: 'Keepsake halo', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    halo.toneMapped = false; halo.fog = false;
    // (Fainter since each keepsake is its own painted model, and drawn in as the lens comes near: up close, an additive
    // haze the keepsake's size washed it into an orange ball.)
    const facing = TSL.dot(TSL.normalView, TSL.vec3(0, 0, 1)).abs(), away = TSL.positionWorld.sub(TSL.cameraPosition).length();
    halo.colorNode = TSL.vec3(1.0, 0.62, 0.2).mul(facing.pow(2.5)).mul(TSL.sin(night.time.mul(2.4)).mul(0.07).add(0.24)).mul(TSL.smoothstep(2.5, 8, away));
    this.halos = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, 2), halo, KEEPSAKES.length);
    this.halos.renderOrder = 5;
    const silk = night.createMaterial({ name: 'Keepsake silk', near: true, fuzz: 0.6, rim: 0.4, translucent: 0.6, moon: 1.1,
      albedo: TSL.vec3(0.78, 0.76, 0.72), emissive: TSL.vec3(0.6, 0.38, 0.1).mul(TSL.sin(night.time.mul(2)).mul(0.04).add(0.12)) });
    this.cocoons = new THREE.InstancedMesh(cocoonGeometry(), silk, KEEPSAKES.length);
    for (const mesh of [this.charms, this.halos, this.cocoons]) { enableStorageInstanceMatrix(mesh); mesh.count = 0; mesh.frustumCulled = false; parent.add(mesh); releaseOnceDrawn(mesh); }
  }

  update(keepsakes: Keepsakes, time: number, dt: number, keeperX: number, keeperZ: number, filming=false): void {
    if(filming){
      this.charms.visible=this.halos.visible=this.cocoons.visible=false;
      for(const model of this.placed.values())model.visible=false;
      return;
    }
    let free = 0, lockets = 0, wrapped = 0;
    this.sparkle -= dt;
    const sparkle = this.sparkle <= 0;
    if (sparkle) this.sparkle = 0.18;
    for (const keepsake of keepsakes.list) {
      const ground = this.map.ground(keepsake.x, keepsake.z), phase = keepsake.id * 1.7;
      const away = Math.sqrt((keepsake.x - keeperX) ** 2 + (keepsake.z - keeperZ) ** 2);
      if (keepsake.state === 'free') {
        // Its gleam is for the near: full within `near`, gone by `far` (a crowd of halos across the woods gave them all away).
        const gleam = 1 - smoothstep(KEEPSAKE.near, KEEPSAKE.far, away);
        const y = ground + .28 + Math.sin(time * 1.6 + phase) * .035;
        this.quaternion.setFromAxisAngle(this.axis, time * 1.3 + phase);
        const model = this.model(keepsake.id, away);
        if (model) { model.position.set(keepsake.x, y, keepsake.z); model.quaternion.copy(this.quaternion); model.visible = away < KEEPSAKE_MODEL.shown; }
        else {
          this.matrix.compose(this.position.set(keepsake.x, y, keepsake.z), this.quaternion, this.scale.setScalar(.72));
          this.charms.setMatrixAt(lockets++, this.matrix);
        }
        this.position.set(keepsake.x, y, keepsake.z);
        this.matrix.compose(this.position, this.quaternion, this.scale.setScalar((1.6 + Math.sin(time * 2.4 + phase) * 0.12) * gleam));
        this.halos.setMatrixAt(free, this.matrix);
        free++;
        // A sparkle off it now and then: often close by, rarely from further off.
        if (sparkle && away < KEEPSAKE.far && Math.random() < (away < KEEPSAKE.near ? 0.6 : 0.08)) {
          this.effects?.ember(keepsake.x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.3, keepsake.z + (Math.random() - 0.5) * 0.4, 0.6);
        }
        continue;
      }
      const placed = this.placed.get(keepsake.id);
      if (placed) placed.visible = false;
      if (keepsake.state === 'found') this.letGo(keepsake.id, time);
      else if (keepsake.state === 'buried') {
        // Under the leaves: only a faint glint at the ground now and then, for a Keeper close enough to wonder.
        if (sparkle && away < KEEPSAKE.near && Math.random() < 0.05) this.effects?.ember(keepsake.x + (Math.random() - 0.5) * 0.6, ground + 0.12, keepsake.z + (Math.random() - 0.5) * 0.6, 0.35);
      } else if (keepsake.state === 'wrapped' && keepsake.spot.kind === 'silk') {
        const shrink = 1 - keepsake.hits / KEEPSAKE.silk * 0.35, breathe = 1 + Math.sin(time * 1.2 + phase) * 0.025;
        this.quaternion.setFromAxisAngle(this.axis, phase);
        this.matrix.compose(this.position.set(keepsake.x, ground, keepsake.z), this.quaternion, this.scale.set(1.5 * shrink * breathe, 1.5 * shrink / breathe, 1.5 * shrink * breathe));
        this.cocoons.setMatrixAt(wrapped++, this.matrix);
      }
    }
    const wasFree = this.halos.count, wasLockets = this.charms.count, wasWrapped = this.cocoons.count;
    this.charms.count = lockets; this.halos.count = free; this.cocoons.count = wrapped;
    this.charms.visible = poolDrawn(lockets); this.halos.visible = poolDrawn(free); this.cocoons.visible = poolDrawn(wrapped);
    if (lockets > 0 || wasLockets > 0) uploadFirst(this.charms.instanceMatrix, lockets);
    if (free > 0 || wasFree > 0) uploadFirst(this.halos.instanceMatrix, free);
    if (wrapped > 0 || wasWrapped > 0) uploadFirst(this.cocoons.instanceMatrix, wrapped);
  }

  /** Keepsake `id`'s model in the woods, placed once loaded (asked for within reach), else null: the ice crystal stands in. */
  private model(id: number, away: number): THREE.Group | null {
    const placed = this.placed.get(id);
    if (placed || !this.models || away > KEEPSAKE_MODEL.reach) return placed ?? null;
    const model = this.models.create(id, KEEPSAKE_MODEL.size);
    if (!model) return null;
    this.parent.add(model);
    this.placed.set(id, model);
    return model;
  }

  /** Found: its model leaves the woods, and the models let it go once the Keeper has held up their copy. */
  private letGo(id: number, time: number): void {
    const at = this.found.get(id);
    if (at === undefined) { this.found.set(id, time); return; }
    if (at < 0 || time - at < KEEPSAKE_MODEL.release) return;
    this.found.set(id, -1);
    const placed = this.placed.get(id);
    if (placed) {
      placed.traverse(node => { if ((node as THREE.Mesh).isMesh) node.dispatchEvent({ type: 'dispose' }); });
      placed.removeFromParent();
    }
    this.placed.delete(id);
    this.models?.release(id);
  }

  /** The nearest few lying free light the ground round them (drawn light only), after the frame's fires are counted. */
  lend(keepsakes: Keepsakes, fires: LightSplat[], count: number, keeperX: number, keeperZ: number, time: number): number {
    let lent = 0;
    for (const keepsake of keepsakes.list) {
      if (lent >= 3 || keepsake.state !== 'free' || (keepsake.x - keeperX) ** 2 + (keepsake.z - keeperZ) ** 2 > (KEEPSAKE.near + 3) ** 2) continue;
      const light = splatAt(fires, count + lent);
      light.x = keepsake.x; light.z = keepsake.z; light.y = this.map.ground(keepsake.x, keepsake.z) + .28;
      light.radius = 4; light.intensity = 1 + Math.sin(time * 2.4 + keepsake.id) * 0.1;
      lent++;
    }
    return count + lent;
  }

  dispose(): void {
    for (const model of this.placed.values()) {
      model.traverse(node => { if ((node as THREE.Mesh).isMesh) node.dispatchEvent({ type: 'dispose' }); });
      model.removeFromParent();
    }
    this.placed.clear();
    for (const mesh of [this.charms, this.halos, this.cocoons]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); (mesh.material as THREE.Material).dispose(); }
  }
}
