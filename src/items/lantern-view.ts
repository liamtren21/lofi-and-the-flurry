import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { Lanterns } from './lanterns.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { HaloPool } from '../render/halo-pool.js';
import { propMaterial } from '../world/prop-material.js';
import { porchLamp } from '../world/cottage-model.js';
import { Moths, type MothHome } from '../fx/moths.js';
import { FlameSprites } from '../fx/flame-sprites.js';
import { flameFlicker } from '../light/shimmer.js';
import { beaconGeometry, BOWL_HEIGHT } from './lantern-geometry.js';
import { postYaw, LANTERN_HANG } from './lantern-hang.js';
import { enableStorageInstanceMatrix } from '../render/instanced.js';
import { uploadFirst } from '../render/upload.js';
import { silhouettes, type GoalHighlight } from '../render/silhouette.js';

/** A ring on the ground that fills clockwise with a lantern's kindling progress. */
function ringGeometry(): THREE.BufferGeometry {
  const ring = new THREE.RingGeometry(0.9, 1, 48, 1).rotateX(-Math.PI / 2);
  ring.deleteAttribute('uv');
  return ring;
}

export class LanternView {
  private readonly posts: {mesh:THREE.Mesh; goal:GoalHighlight}[]=[];
  private readonly flames: FlameSprites;
  private readonly rings: THREE.InstancedMesh;
  private readonly beaconMesh: THREE.Mesh | null;
  /** The Hallow-fire's pit outlined while it is the hour's goal (`SilhouetteMask.addGoal`). */
  private readonly beaconGoal: GoalHighlight | null;
  private readonly ringProgress: THREE.InstancedBufferAttribute;
  private readonly halos: HaloPool;
  /** Moths round the lit lanterns (the first homes, in lantern order) and the cottages' porch lamps (always lit). */
  private readonly moths: Moths;
  private lastTime = 0;
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  constructor(private readonly map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D, source: THREE.Mesh) {
    const spots = map.lanterns.filter(spot => !spot.beacon), count = spots.length;
    for (const spot of spots) {
      const mesh = source.clone();
      mesh.name = 'Kottar path lamp ' + spot.id;
      mesh.scale.setScalar(LANTERN_HANG.size);
      mesh.rotation.y = postYaw(spot.id) - Math.PI / 2;
      mesh.position.set(spot.x, map.ground(spot.x,spot.z) + LANTERN_HANG.origin, spot.z);
      mesh.userData.lampHeat = 0;
      parent.add(mesh);
      this.posts.push({mesh, goal:silhouettes.addGoal([mesh])});
    }
    this.flames = new FlameSprites(night, parent, 10, 'Beacon flames');

    this.ringProgress = new THREE.InstancedBufferAttribute(new Float32Array(count + 1), 1);
    const ring = ringGeometry();
    ring.setAttribute('ringProgress', this.ringProgress);
    const ringMaterial = new MeshBasicNodeMaterial({ name: 'Kindling rings', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    ringMaterial.toneMapped = false; ringMaterial.fog = false;
    // Fill clockwise from the top: brighter where kindled, faint where still to go.
    const angle = TSL.atan(TSL.positionGeometry.x, TSL.positionGeometry.z.negate()).div(Math.PI * 2).add(0.5);
    const done = TSL.step(angle, TSL.attribute<'float'>('ringProgress', 'float'));
    ringMaterial.colorNode = TSL.vec3(1.0, 0.68, 0.3).mul(done.mul(0.75).add(0.12));
    this.materials.push(ringMaterial);
    this.rings = new THREE.InstancedMesh(ring, ringMaterial, count + 1);
    this.rings.name = 'Kindling rings';
    this.rings.count = 0;

    const beacon = map.lanterns.find(spot => spot.beacon);
    this.beaconMesh = beacon ? new THREE.Mesh(beaconGeometry(), propMaterial(night, 'Old Beacon', 1)) : null;
    if (this.beaconMesh && beacon) {
      this.beaconMesh.name = 'Old Beacon';
      this.beaconMesh.position.set(beacon.x, map.ground(beacon.x, beacon.z) - 0.05, beacon.z);
    }

    this.halos = new HaloPool('Lantern halos', count + 4, parent);
    const homes: MothHome[] = spots.map(({x,z})=>({x,z,y:map.ground(x,z)+LANTERN_HANG.flame}));
    for (const cottage of map.props.cottages) homes.push(porchLamp(cottage, map.ground(cottage.x, cottage.z)));
    this.moths = new Moths(night, parent, homes);
    for (let home = count; home < homes.length; home++) this.moths.setLit(home, true);
    enableStorageInstanceMatrix(this.rings);
    for (const mesh of [this.rings, this.beaconMesh]) {
      if (!mesh) continue;
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = mesh === this.beaconMesh;
      parent.add(mesh);
    }
    this.rings.renderOrder = 4;
    this.beaconGoal = this.beaconMesh ? silhouettes.addGoal([this.beaconMesh]) : null;
  }

  /**
   * `warm` draws one of every part (flame, ring, halo) so a first visit compiles them behind the loading cover; `goal`:
   * the id of the lantern the hour asks for (outlined until it is lit), or -1.
   */
  update(lanterns: Lanterns, time: number, warm = false, goal = -1, eye?: THREE.Vector3): void {
    const progress = this.ringProgress.array as Float32Array;
    let lantern = 0, ring = 0;
    this.halos.begin(); this.flames.begin();
    for (const state of lanterns.list) {
      const x = state.x, z = state.z, ground = this.map.ground(x, z);
      // The flame flickers in time with the light it throws (the light field's flicker for this flame).
      const flicker = 1 + flameFlicker(x, z, time) * 2.2;
      // Lit, or warming as it is kindled.
      const heat = state.lit ? 1 : state.progress * 0.8;
      if (state.beacon) {
        this.beaconFire(state.lit, heat, x, ground, z, time, flicker);
        if (this.beaconGoal) this.beaconGoal.active = state.id === goal && !state.lit;
        if (!state.lit && state.active && state.progress > 0.005) this.ring(ring++, x, ground, z, 2.6, state.progress, progress);
        continue;
      }
      const post = this.posts[lantern];
      post.goal.active = state.id === goal && !state.lit;
      post.mesh.visible = !eye || eye.distanceToSquared(post.mesh.position) < 42*42 || state.id === goal;
      post.mesh.userData.lampHeat = heat * flicker;
      if (heat > .02 && post.mesh.visible) {
        this.halos.add(x, ground + LANTERN_HANG.flame, z, 1.04, heat*.46*flicker, heat*.193*flicker, heat*.047*flicker);
      }
      if (!state.lit && state.progress > 0.005) this.ring(ring++, x, ground, z, 0.8, state.progress, progress);
      this.moths.setLit(lantern, state.lit);
      lantern++;
    }
    this.moths.update(Math.min(0.1, Math.max(0, time - this.lastTime))); this.lastTime = time;
    if (warm) {
      // A tiny flame, ring and halo at the first lantern: enough to build their pipelines.
      const spot = lanterns.list[0];
      this.position.set(spot.x, this.map.ground(spot.x, spot.z) + 0.1, spot.z);
      this.flames.add(this.position.x, this.position.y, this.position.z, 1e-3, 0, 0, 0, 0, 0);
      if (ring === 0) { this.matrix.compose(this.position, this.rotation.identity(), this.scale.setScalar(1e-3)); this.rings.setMatrixAt(ring, this.matrix); progress[ring++] = 0.5; }
      this.halos.add(this.position.x, this.position.y, this.position.z, 1e-3, 0, 0, 0);
    }
    // (No ring being kindled: not drawn at all, rather than drawn with none.)
    this.rings.count = ring; this.rings.visible = ring > 0;
    uploadFirst(this.ringProgress, ring); uploadFirst(this.rings.instanceMatrix, ring);
    this.halos.end(); this.flames.end();
  }



  private ring(index: number, x: number, ground: number, z: number, radius: number, value: number, progress: Float32Array): void {
    this.position.set(x, ground + 0.07, z);
    this.rings.setMatrixAt(index, this.matrix.compose(this.position, this.rotation.identity(), this.scale.set(radius, 1, radius)));
    progress[index] = value;
  }

  /** Nine flames in the beacon's bowl, from embers to a roaring fire. */
  private beaconFire(lit: boolean, heat: number, x: number, ground: number, z: number, time: number, flicker: number): void {
    if (heat < 0.02) return;
    const y = ground + BOWL_HEIGHT + 0.3, wind = this.night.wind.value, direction = this.night.windDirection.value;
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4, r = i === 0 ? 0 : 0.35 + (i % 3) * 0.2;
      const lick = 1 + Math.sin(time * (7 + i) + i * 1.7) * 0.18;
      const size = (lit ? 6.5 : 4) * heat * (i === 0 ? 1.4 : 1 - (i % 3) * 0.15) * lick;
      const height = 0.165 * size * flicker;
      this.flames.add(x + Math.cos(angle) * r, y, z + Math.sin(angle) * r, height, direction.x * wind * height * 0.3, direction.y * wind * height * 0.3,
        (i * 0.173 + 0.31) % 1, 0.9 + heat * 0.2, 0.7, 1.2);
    }
    this.halos.add(x, y + 0.8, z, 2.2 * heat + 0.6, 0.95 * heat, 0.398 * heat, 0.097 * heat);
  }

  dispose(): void {
    for (const {mesh,goal} of this.posts) {
      goal.dispose();
      mesh.removeFromParent();
      mesh.dispatchEvent({type:'dispose'});
    }
    this.beaconGoal?.dispose();
    for (const mesh of [this.rings]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    this.flames.dispose();
    if (this.beaconMesh) { this.beaconMesh.removeFromParent(); this.beaconMesh.geometry.dispose(); this.beaconMesh.dispatchEvent({ type: 'dispose' }); }
    for (const material of this.materials) material.dispose();
    this.halos.dispose(); this.moths.dispose();
  }
}
