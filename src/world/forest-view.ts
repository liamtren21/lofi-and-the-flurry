import {graniteAt} from '../render/granite.js';
import { clockStone } from './clock-stone.js';
import { winter, winterTone } from './winter-palette.js';
import { snowCover } from './snow-cover.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { ForestMap, TreeSpot } from './forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { Random } from '../util/random.js';
import { mergeGeometries } from '../render/shapes.js';
import { flatten } from '../render/flat-geometry.js';
import { OAK_FORMS, oakGeometry } from './tree-shape.js';
import { chiselledRock, rockFormation } from './rock-shapes.js';
import { OUTCROPS } from './authored-places.js';
import { uploadFirst } from '../render/upload.js';
import { oakForm, treeLeans, treeTall } from './tree-form.js';
import { GlowMotes } from '../fx/glow-motes.js';
import { handheld } from '../render/device-tier.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { ViewHold } from '../render/view-hold.js';
import { enableStorageInstanceMatrix } from '../render/instanced.js';

/** A tree's bounding sphere per unit of scale: its centre this high, this radius (the crown reaches about 8 m up). */
const TREE_CENTRE = 4;
const TREE_BOUNDS = 5.8;
/**
 * Trees further than this are lost in the fog; the sky's painted treeline stands in for them. Nearer on a phone (Oct 13
 * 2026: up to 400,000 triangles of oaks a frame in the village; the fog is half thick by 45 m, where they now fade).
 */
const TREE_REACH = handheld() ? 52 : 62;
/** The trees are repacked only after the camera moved this far (m) or turned this far (rad); the cull is grown to cover both. */
const PACK_MOVE = 0.8;
const PACK_TURN = 0.026;
/** Metres of cull margin per metre of distance for a turn of `PACK_TURN` (its tangent, with some to spare). */
const PACK_SWING = 0.03;

/**
 * The scattered stones and glowcaps are packed with the trees, those in view and within this many metres (Oct 14 2026
 * review: all 339 stones and 99 glowcap clusters were drawn every frame, 140k triangles, a sixth of them ever in view;
 * out here the fog has taken nine tenths of anything).
 */
const SCATTER_REACH = 90;

/** Instances packed in view like the trees: the draw, every instance's matrix, and a sphere round each (x, y, z, radius). */
interface Scatter { mesh: THREE.InstancedMesh; matrices: Float32Array; spheres: Float32Array }

/**
 * How near the lens a trunk dissolves (metres: gone by the first, whole by the second). In play it backs right up to
 * one; in a boss's arena the fenced lens stands among the trees round its thorns, and a trunk a few metres off filled
 * a third of the view between the lens and the fight (Oct 13 2026), so they clear further out there.
 */
export const TRUNK_CLEAR = { play: [0.7, 1.7], arena: [2.4, 4.6] } as const;

/**
 * The woods: each oak form in one instanced draw, culled on the CPU each frame by packing only the trees in view to
 * the front of its instance buffer; rocks and glowing mushrooms are instanced draws packed the same way, and motes of
 * light float up round the mushrooms (`GlowMotes`).
 */
export class ForestView {
  /** Where trunks dissolve near the lens (see `TRUNK_CLEAR`). */
  readonly trunkClear = TSL.uniform(new THREE.Vector2(...TRUNK_CLEAR.play));
  /** Per oak form: its draw, its instances' extra data, and which trees grow to it. */
  private readonly trees: THREE.InstancedMesh[] = [];
  private readonly treeData: THREE.InstancedBufferAttribute[] = [];
  private readonly formTrees: number[][] = OAK_FORMS.map(() => []);
  /** The scattered stones (a few shapes, each its own batch) and the outcrops, in one mossy stone material. */
  private readonly masonry=clockStone();
  private readonly rocks: THREE.Mesh[];
  private readonly mushrooms: THREE.InstancedMesh;
  /** The stones' batches and the glowcaps, packed in view with the trees (`SCATTER_REACH`). */
  private readonly scatters: Scatter[] = [];
  /** The glowing motes rising from the glowcaps. */
  private readonly motes: GlowMotes;
  private readonly treeMatrices: Float32Array;
  /** Per tree, what its instance carries besides its matrix: tint, sway phase, and its crown's lean off the trail (see `treeLeans`). */
  private readonly treeExtra: Float32Array;
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly hold = new ViewHold(PACK_MOVE, PACK_TURN);
  private visibleTrees = -1;
  private disposed = false;

  constructor(private readonly map: ForestMap, private readonly night: NightRender, private readonly parent: THREE.Object3D) {
    this.treeMatrices = new Float32Array(map.trees.length * 16);
    this.treeExtra = new Float32Array(map.trees.length * 4);
    const lean = treeLeans(map);
    map.trees.forEach((_tree, i) => this.formTrees[oakForm(i)].push(i));
    map.trees.forEach((tree, i) => {
      this.treeExtra[i * 4] = tree.tint * 0.5 + 0.5; this.treeExtra[i * 4 + 1] = i * 2.399;
      this.treeExtra[i * 4 + 2] = lean[i * 2]; this.treeExtra[i * 4 + 3] = lean[i * 2 + 1];
    });
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), position = new THREE.Vector3(), scale = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    map.trees.forEach((tree, index) => {
      position.set(tree.x, map.ground(tree.x, tree.z) - 0.05, tree.z);
      rotation.setFromAxisAngle(up, tree.yaw);
      // Some trees taller and slimmer, some squat: one shape, a forest of different oaks.
      scale.set(tree.scale, tree.scale * treeTall(index), tree.scale);
      matrix.compose(position, rotation, scale).toArray(this.treeMatrices, index * 16);
    });
    this.rocks = this.buildRocks(matrix, rotation, position, scale, up);
    this.mushrooms = this.buildMushrooms(matrix, rotation, position, scale, up);
    this.motes = new GlowMotes(night, parent, map.mushrooms.map(spot => ({ x: spot.x, y: map.ground(spot.x, spot.z), z: spot.z, size: spot.scale * 1.6 })));
  }

  /** Build the oaks (procedural: nothing to download, but kept async for the boot sequence). */
  async load(): Promise<void> {
    if (this.disposed) return;
    const part = TSL.attribute<'vec2'>('treePart', 'vec2'), leaf = part.x, shade = part.y;
    const treeData = TSL.attribute<'vec4'>('treeData', 'vec4');
    const local = TSL.positionGeometry;
    // Bark: dark furrowed oak streaked up the trunk (the relief texture wrapped round the trunk six times and stretched
    // tall), moss over the roots and up the damp side (worked out per vertex: patches half a metre across).
    const around = TSL.atan(local.z, local.x).mul(6 / (2 * Math.PI));
    const furrows = TSL.texture(this.night.surface, TSL.vec2(around, local.y.mul(0.22))).r.sub(0.5).mul(2.2);
    const barkTone = TSL.mix(TSL.vec3(0.05, 0.04, 0.034), TSL.vec3(0.18, 0.103, 0.055), TSL.smoothstep(-0.4, 0.45, furrows));
    const damp = TSL.vertexStage(TSL.normalGeometry.dot(TSL.vec3(0.35, 0.55, 0.76)).add(TSL.mx_noise_float(local.mul(1.7)).mul(0.55)));
    const low = TSL.float(1).sub(TSL.smoothstep(0.5, 2.6, local.y)).mul(0.75).add(0.25);
    const bark = TSL.mix(barkTone, TSL.vec3(0.045, 0.08, 0.025), TSL.smoothstep(0.2, 0.7, damp).mul(low).mul(0.9));
    // Leaves: clusters of light and dark from the relief texture in the tree's own space (so they sway with it);
    // each clump and each tree its own green.
    const clusters = this.night.relief(local, TSL.normalGeometry, 1.1).sub(0.5).mul(2.4);
    const green = TSL.mix(winterTone(winter.fir), winterTone(winter.firLight), shade).mul(TSL.mix(0.82, 1.18, treeData.x));
    const foot = TSL.mix(TSL.smoothstep(0, 0.8, local.y).mul(0.45).add(0.55), TSL.float(1), leaf);
    // Snow follows the actual crown normals. Keep sheltered undersides and pockets of needles.
    const exposure = TSL.normalGeometry.y.add(clusters.mul(0.52)).add(shade.sub(0.5).mul(0.17));
    const drift = TSL.smoothstep(.48, .78, exposure);
    const powder = TSL.mix(winterTone(winter.shaded), winterTone(winter.powder), TSL.smoothstep(-0.14,0.92,exposure));
    const canopy = TSL.mix(green.mul(clusters.mul(0.36).add(0.94)), powder, drift);
    const branchSnow = TSL.smoothstep(0.67,0.96,TSL.normalGeometry.y.add(furrows.mul(0.14)));
    const albedo = TSL.mix(TSL.mix(bark, powder, branchSnow), canopy, leaf).mul(foot);
    const relief = TSL.mix(furrows.mul(0.035), clusters.mul(TSL.mix(0.29,0.085,drift)), leaf);
    // A leafy outline: toward a clump's silhouette the leaves thin into gaps (alpha-tested) where the clusters are
    // thin, so crowns are ragged against the sky instead of round.
    const facing = TSL.dot(TSL.normalView, TSL.positionView.negate().normalize()).abs();
    const fringe = clusters.mul(0.5).add(0.5);
    const leafy = TSL.step(TSL.float(1).sub(facing).mul(1.5).sub(0.3), fringe);
    // Leaves right by the lens dissolve (dithered), so a raised camera looks past the crowns, not into a green wall.
    // (A trunk the lens backs right up to dissolves too, at a metre or so, rather than filling the view with bark:
    // `trunkClear`.)
    const depth = TSL.positionView.z.negate(), dither = this.night.dither();
    const near = TSL.step(dither, TSL.smoothstep(2.5, 6.5, depth)), trunkNear = TSL.step(dither, TSL.smoothstep(this.trunkClear.x, this.trunkClear.y, depth));
    const opacity = TSL.mix(trunkNear, leafy.mul(near), leaf);
    const height = TSL.positionGeometry.y.div(7).clamp(0, 1.2);
    const time = this.night.time, phase = treeData.y;
    // A gentle breeze always; in a gust the crowns lean hard downwind and shudder. Each tree leans its own way.
    const bend = height.mul(height);
    // Slow waves travel across neighbouring crowns; individual leaf clumps flutter a little faster.
    const air = time.mul(0.64).add(TSL.positionLocal.x.mul(0.09)).add(TSL.positionLocal.z.mul(0.065));
    const breath = TSL.sin(time.mul(0.21).add(phase)).mul(0.3).add(0.7);
    const breeze = TSL.vec3(TSL.sin(air).mul(0.15).add(TSL.sin(time.mul(0.91).add(phase)).mul(0.065)), 0,
      TSL.cos(air.mul(0.83).add(phase.mul(0.2))).mul(0.12)).mul(bend).mul(breath);
    const flutter = TSL.sin(time.mul(2.5).add(local.x.mul(3.7)).add(local.z.mul(2.3)).add(phase)).mul(leaf).mul(0.026);
    const shudder = TSL.sin(time.mul(7.3).add(phase.mul(3))).mul(0.25).add(1);
    const gust = TSL.vec3(this.night.windDirection.x, 0, this.night.windDirection.y).mul(this.night.wind.mul(bend).mul(0.9).mul(shudder));
    // Each tree leans its own way a little, and trees by a trail lean their crowns out of it.
    const lean = TSL.vec3(TSL.sin(phase.mul(1.7)).mul(0.45).add(treeData.z), 0, TSL.cos(phase.mul(1.3)).mul(0.45).add(treeData.w)).mul(bend);
    // Roots and the buttresses' feet follow the ground under them, wherever the slope or a bank falls away.
    const swayed = TSL.positionLocal.add(breeze).add(gust).add(lean).add(TSL.vec3(flutter, flutter.mul(0.3), flutter.mul(0.5)));
    const hug = TSL.float(1).sub(TSL.smoothstep(0.18, 0.7, local.y)).mul(TSL.float(1).sub(leaf));
    const rooted = TSL.vec3(swayed.x, TSL.mix(swayed.y, this.night.groundAt(swayed).add(local.y.mul(1.1)), hug), swayed.z);
    // (Trees past their reach are not drawn: they dissolve away before it rather than pop.)
    // (Gone 6 m short of the cull: the cull goes by the trunk, the fade by each pixel, and a crown reaching 5 m nearer was
    // still a quarter dithered in when it was dropped, a pop at its near edge.)
    const material = this.night.createMaterial({ name: 'Old oaks', albedo, position: rooted, opacity, fade: { from: TREE_REACH - 17, to: TREE_REACH - 6 },
      emissive: albedo.mul(.12), moon: 1.16, wrap: .19, candle: .76,
      bump: relief, bumpDepth: 1, gloss: leaf.mul(0.06), sharpness: 16 });
    // One draw per oak form, all in the one material.
    OAK_FORMS.forEach((_form, index) => {
      const geometry = oakGeometry(index), capacity = Math.max(1, this.formTrees[index].length);
      const data = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      geometry.setAttribute('treeData', data);
      const trees = new THREE.InstancedMesh(geometry, material, capacity);
      enableStorageInstanceMatrix(trees);
      trees.name = 'Old oaks';
      trees.frustumCulled = false;
      trees.matrixAutoUpdate = false;
      trees.count = 0;
      this.trees.push(trees); this.treeData.push(data);
      this.parent.add(trees);
      releaseOnceDrawn(trees);
    });
  }

  /** Pack the trees the camera can see to the front of the instance buffer. Cheap; skips when the view is unchanged. */
  update(camera: THREE.Camera): void {
    if (!this.trees.length) return;
    camera.updateMatrixWorld();
    const eye = camera.position;
    // The pack is made with a margin (below), so it holds until the camera has moved or turned past what that covers.
    if (this.visibleTrees >= 0 && this.hold.holds(camera)) return;
    this.hold.take(camera);
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    const spots: readonly TreeSpot[] = this.map.trees, matrices = this.treeMatrices, extras = this.treeExtra;
    const far = (TREE_REACH + PACK_MOVE) * (TREE_REACH + PACK_MOVE);
    let visible = 0;
    this.trees.forEach((trees, form) => {
      const data = this.treeData[form], out = trees.instanceMatrix.array as Float32Array, extra = data.array as Float32Array;
      let count = 0;
      for (const i of this.formTrees[form]) {
        const tree = spots[i], dx = tree.x - eye.x, dz = tree.z - eye.z;
        if (dx * dx + dz * dz > far) continue;
        this.sphere.center.set(tree.x, matrices[i * 16 + 13] + TREE_CENTRE * tree.scale, tree.z);
        // A sphere grown by what the camera may move and by what it may turn (at this distance): nothing at the edge pops.
        this.sphere.radius = TREE_BOUNDS * tree.scale + PACK_MOVE + Math.sqrt(dx * dx + dz * dz) * PACK_SWING;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        for (let k = 0, to = count * 16, from = i * 16; k < 16; k++) out[to + k] = matrices[from + k];
        for (let k = 0, to = count * 4, from = i * 4; k < 4; k++) extra[to + k] = extras[from + k];
        count++;
      }
      trees.count = count;
      uploadFirst(trees.instanceMatrix, count); uploadFirst(data, count);
      visible += count;
    });
    this.visibleTrees = visible;
    for (const scatter of this.scatters) this.packScatter(scatter, eye);
  }

  /** Pack the stones or glowcaps in view (with the trees' margins) and within `SCATTER_REACH` to the front of the draw. */
  private packScatter({ mesh, matrices, spheres }: Scatter, eye: THREE.Vector3): void {
    const out = mesh.instanceMatrix.array as Float32Array, total = spheres.length / 4;
    let count = 0;
    for (let i = 0; i < total; i++) {
      const dx = spheres[i * 4] - eye.x, dz = spheres[i * 4 + 2] - eye.z, d2 = dx * dx + dz * dz;
      if (d2 > SCATTER_REACH * SCATTER_REACH) continue;
      this.sphere.center.set(spheres[i * 4], spheres[i * 4 + 1], spheres[i * 4 + 2]);
      this.sphere.radius = spheres[i * 4 + 3] + PACK_MOVE + Math.sqrt(d2) * PACK_SWING;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      for (let k = 0, to = count * 16, from = i * 16; k < 16; k++) out[to + k] = matrices[from + k];
      count++;
    }
    mesh.count = count; mesh.visible = count > 0;
    if (count) uploadFirst(mesh.instanceMatrix, count);
  }

  /** A batch of instances (as set) to pack in view from now on; `sphere` gives each one's (x, y, z, radius). */
  private scatter(mesh: THREE.InstancedMesh, sphere: (index: number) => readonly [number, number, number, number]): void {
    const spheres = new Float32Array(mesh.count * 4);
    for (let i = 0; i < mesh.count; i++) spheres.set(sphere(i), i * 4);
    this.scatters.push({ mesh, matrices: (mesh.instanceMatrix.array as Float32Array).slice(0, mesh.count * 16), spheres });
  }

  /** Draw every tree once, so a first visit compiles and uploads behind the loading cover. */
  showAllTrees(): void {
    this.trees.forEach((trees, form) => {
      const data = this.treeData[form], out = trees.instanceMatrix.array as Float32Array, extra = data.array as Float32Array;
      this.formTrees[form].forEach((i, n) => { out.set(this.treeMatrices.subarray(i * 16, i * 16 + 16), n * 16); extra.set(this.treeExtra.subarray(i * 4, i * 4 + 4), n * 4); });
      trees.count = this.formTrees[form].length;
      trees.instanceMatrix.clearUpdateRanges(); trees.instanceMatrix.needsUpdate = true;
      data.clearUpdateRanges(); data.needsUpdate = true;
    });
    for (const { mesh, matrices } of this.scatters) {
      (mesh.instanceMatrix.array as Float32Array).set(matrices);
      mesh.count = matrices.length / 16; mesh.visible = true;
      mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.needsUpdate = true;
    }
    this.visibleTrees = -1;
  }

  private buildRocks(matrix: THREE.Matrix4, rotation: THREE.Quaternion, position: THREE.Vector3, scale: THREE.Vector3, up: THREE.Vector3): THREE.Mesh[] {
    // World-space projections keep the tower's stone grain at one scale on every formation.
    const stone=TSL.texture(this.masonry);
    const broad=TSL.mx_noise_float(TSL.positionWorld.mul(2.1));
    const sample=TSL.triplanarTexture(stone,stone,stone,TSL.float(1.85),
      TSL.positionWorld.add(broad.mul(.022)),TSL.normalWorldGeometry).rgb;
    const granite=graniteAt(this.night.granite);
    const {cover:cap,powder}=snowCover(.48,.88);
    const slope=TSL.smoothstep(.14,.96,cap.add(granite.height.sub(.5).mul(3.36).mul(cap).mul(cap.oneMinus())));
    const above=TSL.positionWorld.y.sub(this.night.groundAt(TSL.positionWorld));
    const collar=TSL.smoothstep(-.04,.165,above.add(broad.mul(.092))).oneMinus();
    const cover=slope.mul(TSL.smoothstep(.025,.25,above)).max(collar.mul(.92));
    const bare=cover.oneMinus();
    const foot=TSL.smoothstep(-.05,.36,above).mul(.3).add(.7);
    const tone=TSL.mix(sample,granite.color,.73).mul(TSL.vertexColor().r.mul(1.25).add(.79)).mul(foot);
    const albedo=TSL.mix(tone,powder,cover);
    const material=this.night.createMaterial({name:'Clock tower stone and snow',near:true,albedo,
      diffuseFill:.21,wrap:.22,roughness:granite.rough,gloss:bare.mul(.026),sharpness:24,fuzz:cover.mul(.32),
      bump:granite.height.mul(bare).add(broad.mul(.04)),bumpDepth:.014});
    const meshes: THREE.Mesh[] = [];
    // The scattered stones: four shapes, each stone one of them (by its place in the list), turned and sized its own way.
    const shapes = [11, 23, 37, 53].map(seed => chiselledRock(seed, 3));
    shapes.forEach((shape, variant) => {
      const mine = this.map.rocks.filter((_, index) => index % shapes.length === variant);
      const rocks = new THREE.InstancedMesh(shape, material, Math.max(1, mine.length));
      rocks.name = 'Mossy rocks';
      mine.forEach((rock, index) => {
        // Settled into a slope (its downhill side reaches the ground) and sunk a little everywhere.
        position.set(rock.x, this.map.settleUnder(rock.x, rock.z, rock.scale * 0.45, rock.scale * 0.45, 0, 1, 0.3) - 0.05 * rock.scale, rock.z);
        rotation.setFromAxisAngle(up, rock.yaw);
        const layer=Math.sin(rock.x*7.1+rock.z*3.4), aspect=Math.cos(rock.x*8.2-rock.z*6.3);
        scale.set(rock.scale * (.59+.102*aspect), rock.scale * rock.squash * (.66+.18*layer), rock.scale * (.54-.096*aspect));
        this.map.beds.seat(rock.x,rock.z,scale.x,scale.z,rock.yaw);
        rocks.setMatrixAt(index, matrix.compose(position, rotation, scale));
      });
      rocks.count = mine.length;
      this.scatter(rocks, i => [mine[i].x, this.map.ground(mine[i].x, mine[i].z) + mine[i].scale * 0.3, mine[i].z, mine[i].scale * 0.8]);
      enableStorageInstanceMatrix(rocks);
      rocks.frustumCulled = false; rocks.matrixAutoUpdate = false;
      this.parent.add(rocks); releaseOnceDrawn(rocks); meshes.push(rocks);
    });
    // They shade the ground round their feet and throw the low moon's shadow (and block the candle light: LightField.drawnOccluders).
    this.night.stampMoonShadow([
      ...this.map.rocks.map(rock => ({ x: rock.x, z: rock.z, radius: rock.scale * 0.55, height: rock.scale * rock.squash * 0.7 })),
      ...OUTCROPS.map(rock => ({ x: rock.x, z: rock.z, radius: Math.max(rock.sx, rock.sz) * 0.5, height: rock.sy * 1.1 })),
    ]);
    // The outcrops: formations of stones round a tall one (see rockFormation), each its own.
    OUTCROPS.forEach((rock, index) => {
      const formation = new THREE.Mesh(rockFormation(101 + index * 17, rock.sx, rock.sy, rock.sz), material);
      formation.position.set(rock.x, this.map.settleUnder(rock.x, rock.z, rock.sx * 0.5, rock.sz * 0.5, rock.yaw, 0.7, 0.35) - 0.04, rock.z);
      formation.rotation.y = rock.yaw;
      formation.name = `Rock outcrop ${index + 1}`;
      formation.updateMatrix(); formation.matrixAutoUpdate = false;
      this.parent.add(formation); releaseOnceDrawn(formation); meshes.push(formation);
    });
    return meshes;
  }

  private buildMushrooms(matrix: THREE.Matrix4, rotation: THREE.Quaternion, position: THREE.Vector3, scale: THREE.Vector3, up: THREE.Vector3): THREE.InstancedMesh {
    // A little cluster of fairy bonnets: slim pale stems and glowing bell caps, three sizes leaning apart. The `glow`
    // attribute marks the caps; `around` is the angle round each one's own stem (for its gills).
    const stemProfile = [[0.026, 0], [0.023, 0.02], [0.018, 0.07], [0.016, 0.13], [0.02, 0.152]];
    const capProfile = [[0, 0.15], [0.05, 0.145], [0.078, 0.136], [0.088, 0.128], [0.086, 0.138], [0.077, 0.163], [0.061, 0.189], [0.041, 0.211], [0.018, 0.227], [0, 0.233]];
    const cluster: [x: number, z: number, size: number, lean: number, turn: number][] = [[0, 0, 1, 0.08, 0], [0.075, 0.035, 0.74, 0.28, 0.5], [-0.05, 0.065, 0.52, 0.34, 2.3]];
    const parts: THREE.BufferGeometry[] = [];
    for (const [x, z, size, lean, turn] of cluster) {
      const place = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean * Math.cos(turn), turn, lean * Math.sin(turn))), new THREE.Vector3(size, size * (1.05 - size * 0.05), size));
      [stemProfile, capProfile].forEach((profile, index) => {
        const part = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), index ? 12 : 7);
        const flat = flatten(part);
        const positions = flat.getAttribute('position'), count = positions.count, around = new Float32Array(count);
        for (let i = 0; i < count; i++) around[i] = Math.atan2(positions.getZ(i), positions.getX(i));
        flat.applyMatrix4(place);
        flat.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(index), 1));
        flat.setAttribute('around', new THREE.BufferAttribute(around, 1));
        flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(index ? 0.6 : 0.75), 3));
        flat.deleteAttribute('uv');
        parts.push(flat);
      });
    }
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    const glow = TSL.attribute<'float'>('glow', 'float');
    const pulse = TSL.sin(this.night.time.mul(1.3).add(TSL.positionWorld.x.mul(0.7))).mul(0.15).add(0.85);
    const underside = TSL.float(1).sub(TSL.smoothstep(-0.25, 0.2, TSL.normalGeometry.y)).mul(glow);
    const gills = TSL.sin(TSL.attribute<'float'>('around', 'float').mul(24)).mul(0.1).add(0.9);
    const capLight = glow.mul(TSL.mix(TSL.float(1), gills.mul(0.5), underside));
    const capSnow = snowCover();
    const material = this.night.createMaterial({ name: 'Glowcaps', albedo: TSL.mix(TSL.vertexColor().rgb,capSnow.powder,capSnow.cover), gloss: 0.2, sharpness: 24,
      emissive: TSL.vec3(0.27, 1.12, 0.93).mul(capLight).mul(pulse) });
    const mushrooms = new THREE.InstancedMesh(geometry, material, Math.max(1, this.map.mushrooms.length));
    mushrooms.name = 'Glowcaps';
    const random = new Random(99);
    this.map.mushrooms.forEach((spot, index) => {
      position.set(spot.x, this.map.ground(spot.x, spot.z), spot.z);
      rotation.setFromAxisAngle(up, random.range(0, Math.PI * 2));
      scale.setScalar(spot.scale * 1.6);
      mushrooms.setMatrixAt(index, matrix.compose(position, rotation, scale));
    });
    mushrooms.count = this.map.mushrooms.length;
    const spots = this.map.mushrooms;
    this.scatter(mushrooms, i => [spots[i].x, this.map.ground(spots[i].x, spots[i].z) + 0.2 * spots[i].scale, spots[i].z, 0.5 * spots[i].scale]);
    enableStorageInstanceMatrix(mushrooms);
    mushrooms.frustumCulled = false; mushrooms.matrixAutoUpdate = false;
    this.parent.add(mushrooms); releaseOnceDrawn(mushrooms);
    return mushrooms;
  }

  dispose(): void {
    this.disposed = true;
    for (const mesh of [...this.trees, this.mushrooms]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    // (`dispose` frees what the mesh itself holds on the GPU: an instanced one's instance buffers.)
    for (const rock of this.rocks) { rock.removeFromParent(); rock.geometry.dispose(); rock.dispose(); }
    this.masonry.dispose();
    this.motes.dispose();
  }
}
