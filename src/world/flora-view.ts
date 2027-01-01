import {haulClearance} from './haul-lanes.js';
import { winter, winterTone } from './winter-palette.js';
import { snowCover } from './snow-cover.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import type { ForestMap } from './forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { planFlora, type Placement } from './flora.js';
import { broadLeafGeometry, cornGeometry, fernGeometry, flowerGeometry, SEATING, toadstoolGeometry } from './flora-shapes.js';
import { Random } from '../util/random.js';
import { uploadFirst } from '../render/upload.js';
import { hypot2 } from '../util/math.js';
import type { TrampleField } from '../render/trample.js';
import { enableStorageInstanceMatrix, quadInstanced } from '../render/instanced.js';
import { handheld } from '../render/device-tier.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

/**
 * Plants are drawn within this distance of the camera; beyond it the fog has them anyway. Nearer on a phone (Oct 13
 * 2026: flowers, ferns, glowcaps, leaves and corn were a third of its triangles; it fades out from 16 m, not 24).
 */
const REACH = handheld() ? 28 : 36;
/**
 * Toward the reach a plant sinks into the ground (its height above its foot eased to nothing from `grow[0]` to
 * `grow[1]` metres short of `REACH`) and only then dissolves (`dissolve`, metres short of it): it grows up out of the
 * ground as the crew comes near (Oct 14 2026, Ricardo: "foliage is popping visible and doesn't slowly fade in or out";
 * a 9 m dissolve on its own read as plants flickering in and out pixel by pixel).
 */
const NEAR_FADE = { grow: [14, 3], dissolve: [7, 3] } as const;
/** How far (metres) the query point may move before `plantsNear` looks again. */
const NEAR_HOLD = 0.3;
type NearPlant = { x: number; z: number; size: number; d: number };
const byDistance = (a: NearPlant, b: NearPlant): number => a.d - b.d;
const CHUNK = 8;
const FIREFLIES = 64;
/** Fireflies drift in a disc this wide round the point `FIREFLY_AHEAD` metres in front of the camera; one left farther out than `FIREFLY_LEAVE` is carried to the front. */
const FIREFLY_DISC = 11;
const FIREFLY_LEAVE = 13;
const FIREFLY_AHEAD = 9;
/** At most this many are carried per frame, so a quick turn of the camera never resets the whole swarm at once. */
const FIREFLY_MOVES = 4;
/** A layer with no more placements than this gets an instance for every one of them (a few KB each). */
const FULL_CAPACITY = 2048;
/** Per plant: its tint, its sway phase, the height of its foot and its scale (the `scatter` attribute). */
const SCATTER = 4;
/**
 * How the trample field moves a plant (see TrampleField): how far its tip goes per metre of the field's bend (a fern's
 * tip is well above a blade of grass), how far down it is pressed where it is trodden (metres at the tip), and how much
 * it sinks as it is pushed over.
 */
const PRESSED = { bend: 1.9, trodden: 0.22, sink: 0.45 } as const;

interface Chunk { x: number; z: number; matrices: Float32Array; data: Float32Array; count: number }

/**
 * One kind of plant as one instanced draw. Its placements are bucketed into 8 m chunks; whenever the set of chunks
 * near and ahead of the camera changes, their instances are packed to the front of the buffer. Walking about only
 * repacks every few metres, and nothing behind the camera is drawn.
 */
class ScatterLayer {
  readonly mesh: THREE.InstancedMesh;
  private readonly scatter: THREE.InstancedBufferAttribute;
  private readonly chunks: Chunk[] = [];
  private readonly capacity: number;
  /** The chunks near and ahead now, and the ones packed last (-1: nothing packed yet). */
  private readonly visible: number[] = [];
  private readonly shown: number[] = [];
  private shownCount = -1;

  constructor(name: string, geometry: THREE.BufferGeometry, material: MeshBasicNodeMaterial, placements: readonly Placement[], parent: THREE.Object3D, tilt = 0) {
    const buckets = new Map<string, Placement[]>();
    for (const place of placements) {
      const key = `${Math.floor(place.x / CHUNK)},${Math.floor(place.z / CHUNK)}`;
      const list = buckets.get(key); if (list) list.push(place); else buckets.set(key, [place]);
    }
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), tip = new THREE.Quaternion(), position = new THREE.Vector3(), scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0), random = new Random(name.length * 97);
    for (const [key, list] of buckets) {
      const [cx, cz] = key.split(',').map(Number);
      const chunk: Chunk = { x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK, matrices: new Float32Array(list.length * 16), data: new Float32Array(list.length * SCATTER), count: list.length };
      list.forEach((place, i) => {
        rotation.setFromAxisAngle(up, place.yaw);
        if (tilt > 0) rotation.multiply(tip.setFromAxisAngle(side, random.range(-tilt, tilt)));
        matrix.compose(position.set(place.x, place.y, place.z), rotation, scale.setScalar(place.scale)).toArray(chunk.matrices, i * 16);
        const o = i * SCATTER;
        chunk.data[o] = place.tint; chunk.data[o + 1] = place.tint * 37.7 + i * 0.13; chunk.data[o + 2] = place.y; chunk.data[o + 3] = place.scale;
      });
      this.chunks.push(chunk);
    }
    // The most that can be in view. A layer clustered along the trails can have most of its plants in reach at once, so
    // the small ones hold every placement; only the carpets (grass, fallen leaves) are sized to what one spot reaches.
    this.capacity = Math.max(1, placements.length <= FULL_CAPACITY ? placements.length : Math.ceil(placements.length * 0.32));
    this.scatter = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * SCATTER), SCATTER);
    geometry.setAttribute('scatter', this.scatter);
    this.mesh = new THREE.InstancedMesh(geometry, material, this.capacity);
    enableStorageInstanceMatrix(this.mesh);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    parent.add(this.mesh);
    releaseOnceDrawn(this.mesh);
  }

  /** Every plant of this layer within `reach` of (x, z), handed to `add` (where, and its scale times `size`). */
  near(x: number, z: number, reach: number, size: number, add: (x: number, z: number, size: number) => void): void {
    const half = CHUNK * 0.71;
    for (const chunk of this.chunks) {
      if ((chunk.x - x) ** 2 + (chunk.z - z) ** 2 > (reach + half) ** 2) continue;
      const m = chunk.matrices;
      for (let i = 0; i < chunk.count; i++) {
        const px = m[i * 16 + 12], pz = m[i * 16 + 14];
        if ((px - x) ** 2 + (pz - z) ** 2 > reach * reach) continue;
        const a = m[i * 16], b = m[i * 16 + 1], c = m[i * 16 + 2];
        add(px, pz, Math.sqrt(a * a + b * b + c * c) * size);
      }
    }
  }

  /** Pack the chunks near (x, z) and ahead along (fx, fz). `warm` keeps at least one instance drawn, to compile it. */
  update(x: number, z: number, fx: number, fz: number, warm: boolean): void {
    const half = CHUNK * 0.71, far = (REACH + half) * (REACH + half), visible = this.visible, shown = this.shown;
    visible.length = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i], dx = chunk.x - x, dz = chunk.z - z;
      if (dx * dx + dz * dz > far || dx * fx + dz * fz < -half - 3) continue;
      visible.push(i);
    }
    if (warm && !visible.length && this.chunks.length) visible.push(0);
    // Only when the set of chunks has changed (walking about, every few metres) is anything packed.
    let same = visible.length === this.shownCount;
    for (let i = 0; same && i < visible.length; i++) same = visible[i] === shown[i];
    if (same) return;
    shown.length = 0; for (const index of visible) shown.push(index);
    this.shownCount = visible.length;
    const out = this.mesh.instanceMatrix.array as Float32Array, data = this.scatter.array as Float32Array;
    const near = visible.slice();
    let total = 0;
    for (const index of near) total += this.chunks[index].count;
    // Only the big carpet layers can overflow, and then the farthest chunks are the ones left out.
    if (total > this.capacity) {
      const away = (index: number): number => (this.chunks[index].x - x) ** 2 + (this.chunks[index].z - z) ** 2;
      near.sort((a, b) => away(a) - away(b));
    }
    let count = 0;
    for (const index of near) {
      const chunk = this.chunks[index], take = Math.min(chunk.count, this.capacity - count);
      if (take <= 0) break;
      out.set(chunk.matrices.subarray(0, take * 16), count * 16);
      data.set(chunk.data.subarray(0, take * SCATTER), count * SCATTER);
      count += take;
    }
    this.mesh.count = count;
    uploadFirst(this.mesh.instanceMatrix, count); uploadFirst(this.scatter, count);
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); }
}

/**
 * The forest's set dressing: ferns, broad leaves, toadstools, flowers, fallen leaves and pebbles, each kind one
 * instanced draw lit by the same candle light as everything else (so the crew's light reveals the undergrowth as
 * it passes), stirred by the breeze, bent by gusts and swished aside by whoever walks through (the trample field:
 * they spring back with a wobble); and fireflies drifting in the dark. The grass is its own field (`GrassField`).
 */
export class FloraView {
  private readonly layers: ScatterLayer[] = [];
  /** The leafy layers that throw candle shadows (see `plantsNear`). */
  private ferns: ScatterLayer | null = null;
  private broadLeaves: ScatterLayer | null = null;
  private giantLeaves: ScatterLayer | null = null;
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly fireflies: THREE.Mesh;
  private readonly fireflyGeometry: THREE.InstancedBufferGeometry;
  private readonly fireflyAnchors: THREE.InstancedBufferAttribute;
  private fireflySeeded = false;
  private readonly random = new Random(4417);

  constructor(private readonly map: ForestMap, night: NightRender, trample: TrampleField, parent: THREE.Object3D) {
    const plan = planFlora(map);
    for(const layer of [plan.ferns,plan.broadLeaves,plan.giantLeaves,plan.flowers,plan.corn,plan.toadstools]){
      for(let i=layer.length-1;i>=0;i--)if(haulClearance(layer[i].x,layer[i].z)||map.beds.section(layer[i].x,layer[i].z)>.17)layer.splice(i,1);
    }
    const scatter = TSL.attribute<'vec4'>('scatter', 'vec4'), sway = TSL.attribute<'float'>('sway', 'float');
    // Seated on the soil (`SEATING`): a plant is set down at the ground under its middle; every low part of it (a
    // resting leaf tip, a frond's end, a companion's foot) follows the ground under itself instead, easing back into
    // the plant's own shape higher up. (`positionLocal` is already where the instance puts it; `scatter.z` its foot.)
    const seat = (position: Node<'vec3'>): Node<'vec3'> => {
      const follow = TSL.float(1).sub(TSL.smoothstep(SEATING.full, SEATING.none, position.y.sub(scatter.z).div(scatter.w)));
      return position.add(TSL.vec3(0, night.groundExact(position).sub(scatter.z).mul(follow), 0));
    };
    const seated = seat(TSL.positionLocal);
    const time = night.time, phase = scatter.y;
    // The breeze stirs the free tips; a gust bends everything hard and makes it shiver.
    const air = time.mul(0.64).add(TSL.positionLocal.x.mul(0.09)).add(TSL.positionLocal.z.mul(0.065));
    const breeze = TSL.sin(air).mul(0.045).add(TSL.sin(time.mul(1.2).add(phase)).mul(0.024));
    const flutter = TSL.sin(time.mul(3.1).add(phase).add(TSL.positionGeometry.x.mul(5))).mul(0.009);
    const gust = night.wind.mul(TSL.sin(time.mul(7).add(phase)).mul(0.04).add(0.14));
    const bend = sway.mul(sway);
    // Walked through, the plants swish aside (the tips most, a little down), pressed down where they are trodden, and
    // spring back behind with a wobble: all from the trample field where each part of the plant is.
    const pressed = trample.at(TSL.positionLocal);
    const shove = pressed.xy.mul(PRESSED.bend).add(pressed.zw.mul(PRESSED.trodden));
    const push = TSL.vec3(shove.x, shove.length().mul(-PRESSED.sink).sub(pressed.zw.length().mul(PRESSED.trodden)), shove.y);
    const swaying = seated.add(TSL.vec3(breeze.add(flutter).add(gust.mul(night.windDirection.x)), flutter.mul(0.25),
      TSL.cos(air.mul(0.83).add(phase.mul(0.2))).mul(0.035).add(gust.mul(night.windDirection.y))).add(push).mul(bend));
    // Each plant a little lighter or darker, a little yellower or bluer.
    const varied = (strength: number): Node<'vec3'> => TSL.vertexColor().rgb.mul(TSL.mix(TSL.vec3(0.82, 0.86, 0.95), TSL.vec3(1.15, 1.08, 0.9), scatter.x.mul(strength).add(0.5 - strength / 2)));
    // Sunk toward the reach (`NEAR_FADE`): the height above its foot eased away with the distance from the lens.
    const grown = (position: Node<'vec3'>): Node<'vec3'> => {
      const away = position.xz.sub(TSL.cameraPosition.xz).length();
      const grow = TSL.float(1).sub(TSL.smoothstep(REACH - NEAR_FADE.grow[0], REACH - NEAR_FADE.grow[1], away));
      return TSL.vec3(position.x, scatter.z.add(position.y.sub(scatter.z).mul(grow)), position.z);
    };
    const material = (name: string, options: Partial<Parameters<NightRender['createMaterial']>[0]>): MeshBasicNodeMaterial => {
      // (The plants take only a little of the ground's contact darkening: it is the shade they cast, not one they stand in.)
      // Patches past their reach are left out by whole chunks: each plant has sunk and dissolved away well before that.
      const made = night.createMaterial({ name, side: THREE.DoubleSide, shade: night.shade(TSL.positionWorld).mul(TSL.vec2(0.3, 1)),
        fade: { from: REACH - NEAR_FADE.dissolve[0], to: REACH - NEAR_FADE.dissolve[1] }, ...options, position: grown(options.position ?? swaying) });
      this.materials.push(made);
      return made;
    };
    // Fern fronds are cut into leaflets: rounded, slanting toward the frond's tip, narrowing to a point at the edge,
    // a little gap between each, either side of a rib.
    const frond = TSL.uv(), across = frond.y.sub(0.5).abs().mul(2);
    const pinna = TSL.fract(frond.x.sub(across.mul(0.07)).mul(17)).sub(0.5).abs().mul(2);
    const pinnaWidth = TSL.float(1).sub(across.mul(across)).max(0).sqrt().mul(0.9);
    const fernShape = TSL.max(TSL.float(1).sub(TSL.smoothstep(0.04, 0.08, across)), TSL.float(1).sub(TSL.smoothstep(pinnaWidth.sub(0.12), pinnaWidth, pinna)))
      .mul(TSL.float(1).sub(TSL.smoothstep(0.94, 1, across)));
    // Each leaflet darker at its edge and lighter along the rib: the frond reads as many leaves, not a strip.
    // Snow held along the rib and on the upper face of each bent frond.
    const frost = TSL.smoothstep(.78, 1.03, TSL.normalGeometry.y.abs().mul(.64).add(frond.x.mul(.42))
      .sub(across.mul(0.25)).add(TSL.sin(frond.x.mul(12).add(phase)).mul(.16)));
    const snow = TSL.mix(winterTone(winter.shaded),winterTone(winter.powder),frost);
    const icy = (color: typeof snow) => TSL.mix(TSL.mix(winterTone(winter.fir), winterTone(winter.blade), color.g.mul(4).clamp(0,1)), snow, frost);
    const fernColor = varied(0.8).mul(TSL.float(1).sub(pinna.mul(0.35)).mul(TSL.float(1).sub(across.mul(0.25))));
    // Broad leaves: a pale midrib and curving side veins, the blade darkening toward its rim.
    const leafAlong = frond.x, leafAcross = frond.y.sub(0.5).abs().mul(2);
    const midrib = TSL.float(1).sub(TSL.smoothstep(0.03, 0.07, leafAcross));
    const sideVeins = TSL.float(1).sub(TSL.smoothstep(0.04, 0.1, TSL.fract(leafAlong.sub(leafAcross.mul(0.45)).mul(6)).sub(0.5).abs())).mul(TSL.smoothstep(0.08, 0.2, leafAcross));
    const veins = TSL.max(midrib, sideVeins.mul(0.6)).mul(TSL.step(0.001, leafAlong));
    const leafBase = TSL.mix(varied(0.7).mul(TSL.float(1).sub(leafAcross.mul(leafAcross).mul(0.3))), TSL.vec3(0.18, 0.28, 0.1), veins.mul(0.55));
    const wornRim = TSL.smoothstep(0.77, 1, leafAcross).mul(TSL.sin(leafAlong.mul(21).add(phase)).mul(0.25).add(0.3)).mul(scatter.x);
    const leafColor = TSL.mix(leafBase, TSL.vec3(0.13, 0.13, 0.043), wornRim);
    // Toadstool caps are dotted with pale warts (only on the cap's top, not its gills underneath), larger toward the
    // middle, and the red goes a little orange toward the rim.
    const capMark = frond.x, capTop = TSL.smoothstep(0.1, 0.4, TSL.normalGeometry.y).mul(capMark);
    const warts = TSL.smoothstep(0.32, 0.4, TSL.mx_noise_float(TSL.positionGeometry.mul(26))).mul(capTop);
    const caps = snowCover();
    const toadstoolColor = TSL.mix(varied(0.6), TSL.vec3(0.88, 0.82, 0.7), warts);
    const layer = (name: string, geometry: THREE.BufferGeometry, made: MeshBasicNodeMaterial, places: Placement[], tilt = 0): ScatterLayer => {
      const scatter = new ScatterLayer(name, geometry, made, places, parent, tilt);
      this.layers.push(scatter);
      return scatter;
    };
    // The leafy plants take the nearest flames per pixel too: their glints, and the glow of a flame seen through a leaf.
    this.ferns = layer('Ferns', fernGeometry(), material('Ferns', { albedo: icy(fernColor).mul(TSL.float(1).sub(pinna.mul(0.17))), opacity: fernShape, gloss: .08, sharpness: 22, moon: 1.16, near: true, translucent: .35 }), plan.ferns);
    const broadLeaves = material('Broad leaves', { albedo: icy(leafColor).mul(veins.mul(0.1).add(0.9)), gloss: TSL.float(.14).sub(veins.mul(.08)), sharpness: 36, sheen: 0.05, moon: 1.15, bump: veins, bumpDepth: 0.0008,
      near: true, translucent: .34 });
    this.broadLeaves = layer('Broad leaves', broadLeafGeometry(), broadLeaves, plan.broadLeaves);
    this.giantLeaves = layer('Giant leaves', broadLeafGeometry(17), broadLeaves, plan.giantLeaves);
    // (A damp cap, not a lacquered one: a soft sheen; the warts are dry.)
    layer('Toadstools', toadstoolGeometry(), material('Toadstools', { albedo: TSL.mix(toadstoolColor,caps.powder,caps.cover), gloss: TSL.float(0.24).sub(warts.mul(0.2)), sharpness: 18, sheen: 0.03,
      moon: 0.9, position: seated }), plan.toadstools);
    layer('Flowers', flowerGeometry(), material('Flowers', { albedo: TSL.mix(varied(0.9), snow, TSL.normalGeometry.y.abs().mul(.25)), moon: 1.2, near: true, translucent: 0.8 }), plan.flowers);
    // The scarecrow's corn: dry tan straw with a paler midrib down each leaf, a little sheen. Taller than the Keeper,
    // so it dissolves close to the lens (walked into, it filled the play camera's view), as well as far off.
    const cornRib = TSL.float(1).sub(TSL.smoothstep(0.05, 0.16, leafAcross)).mul(TSL.step(0.001, leafAlong));
    const lensGap = TSL.positionWorld.sub(TSL.cameraPosition).length(), flat = TSL.positionWorld.xz.sub(TSL.cameraPosition.xz).length();
    const cornFade = TSL.smoothstep(1.6, 3.8, lensGap).mul(TSL.float(1).sub(TSL.smoothstep(REACH - NEAR_FADE.dissolve[0], REACH - NEAR_FADE.dissolve[1], flat)));
    layer('Corn', cornGeometry(), material('Corn', { albedo: TSL.mix(varied(0.55).mul(0.55),snow,frost.mul(0.65).add(cornRib.mul(0.1)).add(0.24)), gloss: 0.18, sharpness: 16, sheen: 0.03,
      moon: 1.0, near: true, translucent: 0.4, fade: cornFade }), plan.corn);
    // And under the low moon they throw faint lacy shadows of their own, away from it.
    night.stampMoonShadow([
      ...plan.ferns.map(place => ({ x: place.x, z: place.z, radius: 0.32 * place.scale + 0.08, height: 0.5 * place.scale, strength: 0.45 })),
      ...plan.giantLeaves.map(place => ({ x: place.x, z: place.z, radius: 0.6 * place.scale + 0.1, height: 0.9 * place.scale, strength: 0.6 })),
      ...plan.broadLeaves.map(place => ({ x: place.x, z: place.z, radius: 0.28 * place.scale + 0.06, height: 0.4 * place.scale, strength: 0.4 })),
      ...plan.corn.map(place => ({ x: place.x, z: place.z, radius: 0.3 * place.scale, height: 1.9 * place.scale, strength: 0.5 })),
    ]);
    // The plants shade the ground a little under them (ferns and leaves most), so they stand in it rather than on it.
    night.stampContact([
      ...plan.ferns.map(place => ({ x: place.x, z: place.z, radius: 0.55 * place.scale + 0.2, strength: 0.42 })),
      ...plan.broadLeaves.map(place => ({ x: place.x, z: place.z, radius: 0.45 * place.scale + 0.2, strength: 0.35 })),
      ...plan.giantLeaves.map(place => ({ x: place.x, z: place.z, radius: 0.9 * place.scale + 0.25, strength: 0.45 })),
      ...plan.corn.map(place => ({ x: place.x, z: place.z, radius: 0.4 * place.scale, strength: 0.35 })),
    ]);
    // Fireflies: soft warm-gold sparks drifting round anchors scattered ahead of the camera.
    this.fireflyGeometry = quadInstanced(2, 2);
    this.fireflyAnchors = new THREE.InstancedBufferAttribute(new Float32Array(FIREFLIES * 4), 4);
    this.fireflyGeometry.setAttribute('anchor', this.fireflyAnchors);
    this.fireflyGeometry.instanceCount = FIREFLIES;
    const anchor = TSL.attribute<'vec4'>('anchor', 'vec4'), seed = anchor.w;
    const drift = TSL.vec3(TSL.sin(time.mul(0.41).add(seed)).mul(0.9).add(TSL.sin(time.mul(1.3).add(seed.mul(3))).mul(0.2)),
      TSL.sin(time.mul(0.63).add(seed.mul(2))).mul(0.35), TSL.cos(time.mul(0.37).add(seed.mul(1.7))).mul(0.9));
    const center = TSL.cameraViewMatrix.mul(TSL.vec4(anchor.xyz.add(drift), 1));
    const glowMaterial = new MeshBasicNodeMaterial({ name: 'Fireflies', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    glowMaterial.toneMapped = false; glowMaterial.fog = false;
    glowMaterial.vertexNode = TSL.cameraProjectionMatrix.mul(center.add(TSL.vec4(TSL.positionGeometry.xy.mul(0.05), 0, 0)));
    const r = TSL.positionGeometry.xy.length();
    const blink = TSL.pow(TSL.sin(time.mul(TSL.float(1.1).add(TSL.fract(seed).mul(0.9))).add(seed.mul(5))).mul(0.5).add(0.5), 3);
    glowMaterial.colorNode = TSL.vec3(1.0, 0.8, 0.34).mul(TSL.exp(r.mul(r).mul(-7)).mul(blink).mul(0.55).add(TSL.exp(r.mul(r).mul(-30)).mul(blink).mul(1.1)));
    this.materials.push(glowMaterial);
    this.fireflies = new THREE.Mesh(this.fireflyGeometry, glowMaterial);
    this.fireflies.name = 'Fireflies';
    this.fireflies.frustumCulled = false;
    this.fireflies.renderOrder = 6;
    parent.add(this.fireflies);
  }

  /**
   * The leafy plants round (x, z) that throw candle shadows (ferns, broad and giant leaves), nearest first, at most
   * `most`: the same list every call (refilled).
   */
  plantsNear(x: number, z: number, reach = 5.5, most = 36): readonly { x: number; z: number; size: number }[] {
    const out = this.nearPlants, last = this.nearQuery;
    // The plants never move: the list holds until the query point has moved a little (or asks for something else).
    if (last.valid && last.reach === reach && last.most === most && (x - last.x) ** 2 + (z - last.z) ** 2 <= NEAR_HOLD * NEAR_HOLD) return out;
    last.valid = true; last.x = x; last.z = z; last.reach = reach; last.most = most;
    out.length = 0;
    this.nearX = x; this.nearZ = z;
    this.ferns?.near(x, z, reach, 0.55, this.addPlant);
    this.broadLeaves?.near(x, z, reach, 0.42, this.addPlant);
    this.giantLeaves?.near(x, z, reach, 0.9, this.addPlant);
    if (out.length > most) { out.sort(byDistance); out.length = most; }
    return out;
  }
  private readonly addPlant = (px: number, pz: number, size: number): void => {
    const out = this.nearPlants, plant = this.plantPool[out.length] ??= { x: 0, z: 0, size: 0, d: 0 };
    plant.x = px; plant.z = pz; plant.size = size; plant.d = (px - this.nearX) ** 2 + (pz - this.nearZ) ** 2;
    out.push(plant);
  };
  private nearX = 0;
  private nearZ = 0;
  private readonly nearQuery = { valid: false, x: 0, z: 0, reach: 0, most: 0 };
  private readonly nearPlants: NearPlant[] = [];
  /** The plants handed out, reused frame after frame. */
  private readonly plantPool: NearPlant[] = [];

  /** Per frame: plants near and ahead of the camera, fireflies resettled when the view has moved on. */
  update(camera: THREE.PerspectiveCamera, warm = false): void {
    const forward = camera.getWorldDirection(this.forward);
    const length = hypot2(forward.x, forward.z) || 1, fx = forward.x / length, fz = forward.z / length;
    const x = camera.position.x, z = camera.position.z;
    for (const layer of this.layers) layer.update(x, z, fx, fz, warm);
    this.settleFireflies(x + fx * FIREFLY_AHEAD, z + fz * FIREFLY_AHEAD, fx, fz);
  }

  /**
   * Fireflies stay in the sharp band round the crew, a few metres either side of it. Each keeps its place in the world;
   * only those left far behind are carried to the front half of the band, a few a frame (the first call seeds them all).
   */
  private settleFireflies(ax: number, az: number, fx: number, fz: number): void {
    const anchors = this.fireflyAnchors.array as Float32Array, random = this.random, heading = Math.atan2(fz, fx);
    let moves = this.fireflySeeded ? FIREFLY_MOVES : FIREFLIES;
    for (let i = 0; i < FIREFLIES && moves > 0; i++) {
      const o = i * 4;
      const dx = anchors[o] - ax, dz = anchors[o + 2] - az;
      if (this.fireflySeeded && dx * dx + dz * dz <= FIREFLY_LEAVE * FIREFLY_LEAVE) continue;
      const a = this.fireflySeeded ? heading + random.range(-Math.PI / 2, Math.PI / 2) : random.range(0, Math.PI * 2), d = Math.sqrt(random.next()) * FIREFLY_DISC;
      const px = ax + Math.cos(a) * d, pz = az + Math.sin(a) * d;
      anchors[o] = px; anchors[o + 1] = this.map.ground(px, pz) + random.range(0.35, 1.5); anchors[o + 2] = pz; anchors[o + 3] = random.range(0, 100);
      moves--;
    }
    if (!this.fireflySeeded || moves < FIREFLY_MOVES) this.fireflyAnchors.needsUpdate = true;
    this.fireflySeeded = true;
  }
  private readonly forward = new THREE.Vector3();

  dispose(): void {
    for (const layer of this.layers) layer.dispose();
    this.fireflies.removeFromParent(); this.fireflyGeometry.dispose();
    for (const made of this.materials) made.dispose();
  }
}
