import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { BOUNDS, type ForestMap } from './forest-map.js';
import { villageClearance } from './props.js';
import type { NightRender } from '../render/night-material.js';
import { hash2 } from '../util/random.js';
import { uploadFirst } from '../render/upload.js';
import { enableStorageInstanceMatrix } from '../render/instanced.js';

/**
 * Great orb webs strung between two trunks deep in the woods (the Gloam's country): at most `count`, each between trees
 * `span` metres apart, well off the trails (`away` metres) and out of the clearings, no two nearer than `spacing`. A
 * web's silk is `thread` metres thick (never thinner than a pixel, only fainter); it fades out from `fade[0]` to
 * `fade[1]` metres away and in the last metres before the lens (`near`). It breathes in the air (`sway` metres).
 */
const WEBS = { count: 38, span: [4, 9.5], away: 4.5, spacing: 9, thread: 0.0028, fade: [24, 38], near: [0.8, 2.6], sway: 0.08 } as const;

/** One web: its anchors on the two trunks, its plane's floor and height, its hub, its size and its own seed. */
interface WebPlan { ax: number; az: number; bx: number; bz: number; floor: number; height: number; hubX: number; hubY: number; radius: number; seed: number }

/**
 * Where the webs hang, worked out from the trees (never from the seeded placement, so nothing else moves): pairs of
 * trunks the right way apart, deep in the woods, away from Old Jack, the village and the trails, the pairs picked by a
 * hash and kept apart from each other.
 */
function planWebs(map: ForestMap): WebPlan[] {
  const trees = map.trees.filter(tree => tree.x > BOUNDS.minX + 2 && tree.x < BOUNDS.maxX - 2 && tree.z > BOUNDS.minZ + 2 && tree.z < BOUNDS.maxZ - 2);
  const cell = WEBS.span[1], buckets = new Map<number, number[]>();
  const key = (i: number, j: number): number => i * 4096 + j;
  trees.forEach((tree, index) => {
    const k = key(Math.floor(tree.x / cell), Math.floor(tree.z / cell));
    const list = buckets.get(k); if (list) list.push(index); else buckets.set(k, [index]);
  });
  const deep = (x: number, z: number, margin: number): boolean => map.trailDistance(x, z) > margin && map.clearingWeight(x, z) < 0.2 && !villageClearance(x, z)
    && (x - map.hearth.x) ** 2 + (z - map.hearth.z) ** 2 > 18 * 18 && !map.waterAt(x, z, 1.5);
  const pairs: { a: number; b: number; score: number }[] = [];
  trees.forEach((tree, a) => {
    if (!deep(tree.x, tree.z, WEBS.away - 1.5)) return;
    const ci = Math.floor(tree.x / cell), cj = Math.floor(tree.z / cell);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      for (const b of buckets.get(key(i, j)) ?? []) {
        if (b <= a) continue;
        const other = trees[b], d = Math.hypot(other.x - tree.x, other.z - tree.z);
        if (d < WEBS.span[0] || d > WEBS.span[1] || !deep(other.x, other.z, WEBS.away - 1.5) || !deep((tree.x + other.x) / 2, (tree.z + other.z) / 2, WEBS.away)) continue;
        pairs.push({ a, b, score: hash2(Math.round(tree.x * 10), Math.round(other.z * 10), 6161) });
      }
    }
  });
  pairs.sort((p, q) => p.score - q.score);
  const plans: WebPlan[] = [];
  for (const { a, b } of pairs) {
    if (plans.length >= WEBS.count) break;
    const ta = trees[a], tb = trees[b], mx = (ta.x + tb.x) / 2, mz = (ta.z + tb.z) / 2;
    if (plans.some(plan => ((plan.ax + plan.bx) / 2 - mx) ** 2 + ((plan.az + plan.bz) / 2 - mz) ** 2 < WEBS.spacing * WEBS.spacing)) continue;
    // From trunk to trunk, a little inside each bark (the threads end in it).
    const dx = tb.x - ta.x, dz = tb.z - ta.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    const ax = ta.x + ux * ta.trunk * 0.45, az = ta.z + uz * ta.trunk * 0.45, bx = tb.x - ux * tb.trunk * 0.45, bz = tb.z - uz * tb.trunk * 0.45;
    const width = Math.hypot(bx - ax, bz - az), seed = hash2(a, b, 6173);
    const floor = Math.min(map.ground(ta.x, ta.z), map.ground(tb.x, tb.z));
    // The orb fills the open gap between the barks (never over a trunk); its frame threads reach the rest of the way.
    const barkA = ta.trunk * 0.6, gap = width - barkA - tb.trunk * 0.6;
    const radius = Math.min(gap * 0.44, 1.5 + seed * 1.6);
    const hubX = barkA + gap * (0.44 + hash2(a, b, 6179) * 0.12), hubY = radius + 0.5 + hash2(a, b, 6181) * 1.3;
    plans.push({ ax, az, bx, bz, floor, height: hubY + radius * 1.35, hubX, hubY, radius, seed });
  }
  return plans;
}

/** Distance from `p` to the segment a–b (in the web's plane). */
const segment = (p: Node<'vec2'>, a: Node<'vec2'>, b: Node<'vec2'>): Node<'float'> => {
  const pa = p.sub(a), ba = b.sub(a);
  const t = pa.dot(ba).div(ba.dot(ba).max(1e-5)).clamp(0, 1);
  return pa.sub(ba.mul(t)).length() as Node<'float'>;
};

/**
 * The webs: one instanced draw of flat panels, one per web, standing between its two trunks; everything on a panel is
 * drawn by its shader in the panel's own metres: the spokes from the hub, the sticky spiral wound out between them in
 * straight runs from spoke to spoke (here and there torn), the tight mesh at the hub, the frame threads out to both
 * trunks, a bridge line across the top and a drop line to the undergrowth, and beads of dew that glint. The silk is
 * only seen where light catches it: silver by the moon, gold by a flame. Additive, so it never hides what is behind it.
 */
export class SpiderWebs {
  private readonly mesh: THREE.InstancedMesh | null = null;
  /** Every web's matrix, shape and hub, and a sphere round it; the draw holds only those near enough to be seen (`update`). */
  private readonly matrices: Float32Array = new Float32Array(0);
  private readonly shapes: Float32Array = new Float32Array(0);
  private readonly hubs: Float32Array = new Float32Array(0);
  private readonly spheres: THREE.Sphere[] = [];
  /** The webs drawn now, by index (`drawn` of them), and the ones that would be this frame. */
  private drawn = -1;
  private readonly shown: Int32Array = new Int32Array(0);
  private readonly next: Int32Array = new Int32Array(0);
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();

  constructor(map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const plans = planWebs(map);
    if (!plans.length) return;
    const geometry = new THREE.PlaneGeometry(1, 1, 6, 6).translate(0.5, 0.5, 0);
    const shape = new THREE.InstancedBufferAttribute(new Float32Array(plans.length * 4), 4);
    const hub = new THREE.InstancedBufferAttribute(new Float32Array(plans.length * 4), 4);
    geometry.setAttribute('webShape', shape); geometry.setAttribute('webHub', hub);
    const mesh = new THREE.InstancedMesh(geometry, this.material(night), plans.length);
    const matrix = new THREE.Matrix4(), along = new THREE.Vector3(), up = new THREE.Vector3(), across = new THREE.Vector3();
    plans.forEach((plan, i) => {
      const width = Math.hypot(plan.bx - plan.ax, plan.bz - plan.az);
      along.set(plan.bx - plan.ax, 0, plan.bz - plan.az);
      up.set(0, plan.height, 0);
      across.set(-(plan.bz - plan.az) / width, 0, (plan.bx - plan.ax) / width);
      matrix.makeBasis(along, up, across).setPosition(plan.ax, plan.floor, plan.az);
      mesh.setMatrixAt(i, matrix);
      shape.setXYZW(i, width, plan.height, plan.radius, plan.seed);
      hub.setXYZW(i, plan.hubX, plan.hubY, across.x, across.z);
      this.spheres.push(new THREE.Sphere(new THREE.Vector3((plan.ax + plan.bx) / 2, plan.floor + plan.height / 2, (plan.az + plan.bz) / 2), Math.hypot(width, plan.height) / 2 + WEBS.sway));
    });
    this.matrices = (mesh.instanceMatrix.array as Float32Array).slice();
    this.shapes = (shape.array as Float32Array).slice(); this.hubs = (hub.array as Float32Array).slice();
    this.shown = new Int32Array(plans.length); this.next = new Int32Array(plans.length);
    enableStorageInstanceMatrix(mesh);
    mesh.name = 'Spider webs';
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    parent.add(mesh);
    this.mesh = mesh;
  }

  /**
   * Per frame: the draw holds only the webs in view and nearer than they fade out (`WEBS.fade`), every one of them
   * while `warming` (Oct 14 2026 review: all 38 panels were shaded every frame, the far ones to nothing; up to a
   * millisecond and a half of the GPU in the woods).
   */
  update(camera: THREE.Camera, warming = false): void {
    const mesh = this.mesh;
    if (!mesh) return;
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.position;
    let count = 0, same = true;
    for (let i = 0; i < this.spheres.length; i++) {
      const sphere = this.spheres[i];
      if (!warming && (eye.distanceTo(sphere.center) - sphere.radius > WEBS.fade[1] || !this.frustum.intersectsSphere(sphere))) continue;
      if (this.shown[count] !== i) same = false;
      this.next[count++] = i;
    }
    if (same && count === this.drawn) return;
    this.drawn = count;
    mesh.count = count; mesh.visible = count > 0;
    const shape = mesh.geometry.getAttribute('webShape') as THREE.InstancedBufferAttribute, hub = mesh.geometry.getAttribute('webHub') as THREE.InstancedBufferAttribute;
    const matrices = mesh.instanceMatrix.array as Float32Array, shapes = shape.array as Float32Array, hubs = hub.array as Float32Array;
    for (let k = 0; k < count; k++) {
      const i = this.next[k];
      this.shown[k] = i;
      matrices.set(this.matrices.subarray(i * 16, i * 16 + 16), k * 16);
      shapes.set(this.shapes.subarray(i * 4, i * 4 + 4), k * 4); hubs.set(this.hubs.subarray(i * 4, i * 4 + 4), k * 4);
    }
    if (count === 0) return;
    for (const attribute of [mesh.instanceMatrix, shape, hub]) uploadFirst(attribute, count);
  }

  private material(night: NightRender): MeshBasicNodeMaterial {
    const shape = TSL.attribute<'vec4'>('webShape', 'vec4'), hubAt = TSL.attribute<'vec4'>('webHub', 'vec4');
    const size = shape.xy, radius = shape.z, seed = shape.w, normal = TSL.vec3(hubAt.z, 0, hubAt.w);
    const uv = TSL.uv(), time = night.time;
    // It breathes in the air: the middle of the panel bellies out and back, more in the wind.
    const belly = TSL.sin(uv.x.mul(Math.PI)).mul(TSL.sin(uv.y.mul(Math.PI)));
    const breath = TSL.sin(time.mul(0.9).add(seed.mul(31))).mul(0.6).add(TSL.sin(time.mul(2.3).add(seed.mul(13))).mul(0.4));
    const sway = belly.mul(breath).mul(TSL.float(WEBS.sway).add(night.wind.mul(0.12)));
    const material = new MeshBasicNodeMaterial({ name: 'Spider webs', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    material.positionNode = TSL.positionLocal.add(normal.mul(sway));

    // In the panel's own metres, from the hub. Only pixels the lens is not right up against work the silk out, and only
    // those inside the orb's round its spokes, spiral and hub (Oct 14 2026: a panel spans trunk to trunk, and in the
    // woods the play camera stood half a metre before one, so it filled the whole picture, every pixel of it faded out
    // by the lens and still paying for the silk: 1.6 ms of GPU at Retina's 1.5). The fade before the lens is worked out
    // per pixel for it (it was per vertex, a metre apart).
    const p = uv.mul(size), hub = hubAt.xy, d = p.sub(hub);
    const lens = TSL.positionWorld.sub(TSL.cameraPosition).length();
    const close = TSL.smoothstep(WEBS.near[0], WEBS.near[1], lens);
    const silk = TSL.Fn(() => {
      const r = d.length().toVar('webR');
      // How many metres a pixel spans here: a thread is never thinner than that, only fainter. (Derivatives outside the branches.)
      const pixel = TSL.max(TSL.fwidth(p.x), TSL.fwidth(p.y)).max(1e-4), width = TSL.max(pixel, WEBS.thread).toVar('webWidth');
      const strength = TSL.float(WEBS.thread).div(width).toVar('webStrength');
      const shown = close.toVar('webClose');
      const line = (distance: Node<'float'>): Node<'float'> => TSL.float(1).sub(TSL.smoothstep(width.mul(0.5), width.mul(1.5), distance)).mul(strength) as Node<'float'>;
      const thread = TSL.float(0).toVar('webSilk'), dew = TSL.float(0).toVar('webDew');
      TSL.If(shown.greaterThan(0), () => {
        // Frame threads out to both trunks, a bridge line across the top, and a drop line down to the undergrowth.
        const w = size.x, top = hub.y.add(radius.mul(1.18));
        const anchor = (x: Node<'float'>, y: Node<'float'>): Node<'float'> => {
          const to = TSL.vec2(x, y), from = hub.add(to.sub(hub).normalize().mul(radius.mul(0.86)));
          return segment(p, from, to);
        };
        let frames: Node<'float'> = segment(p, TSL.vec2(0, top), TSL.vec2(w, top.sub(seed.sub(0.5).mul(0.4))));
        frames = TSL.min(frames, anchor(TSL.float(0), hub.y.add(radius.mul(0.75)))) as Node<'float'>;
        frames = TSL.min(frames, anchor(TSL.float(0), hub.y.sub(radius.mul(0.55)))) as Node<'float'>;
        frames = TSL.min(frames, anchor(w, hub.y.add(radius.mul(seed.mul(0.5).add(0.45))))) as Node<'float'>;
        frames = TSL.min(frames, anchor(w, hub.y.sub(radius.mul(0.7)))) as Node<'float'>;
        frames = TSL.min(frames, anchor(hub.x.add(radius.mul(seed.sub(0.5).mul(0.8))), TSL.float(0.05))) as Node<'float'>;
        thread.assign(line(frames as Node<'float'>).mul(0.9));
        // (The rim's widest is `radius` × 1.02.)
        TSL.If(r.lessThan(radius.mul(1.03).add(width)), () => {
          const angle = TSL.atan(d.y, d.x);
          // Its outline is not a circle: a lopsided round, a little different in every web.
          const rim = radius.mul(TSL.sin(angle.mul(3).add(seed.mul(17))).mul(0.08).add(TSL.sin(angle.mul(7).add(seed.mul(5))).mul(0.04)).add(0.9));
          const within = TSL.float(1).sub(TSL.smoothstep(rim, rim.add(width), r));
          // Spokes.
          const spokes = TSL.floor(seed.mul(9).add(15)), sector = angle.div(Math.PI * 2).mul(spokes), off = TSL.fract(sector.add(0.5)).sub(0.5);
          const spokeLine = line(off.abs().mul((Math.PI * 2)).div(spokes).mul(r)).mul(within).mul(TSL.step(0.03, r));
          // The spiral, in straight runs from spoke to spoke (measured along the sector's bisector), torn here and there.
          const pitch = seed.mul(0.035).add(0.07), chord = r.mul(TSL.cos(off.mul(Math.PI * 2).div(spokes)));
          const turn = chord.div(pitch).sub(angle.div(Math.PI * 2)), spiralDistance = TSL.fract(turn).sub(0.5).abs().mul(pitch);
          const piece = TSL.vec2(TSL.floor(sector), TSL.floor(turn));
          const torn = TSL.step(TSL.fract(TSL.sin(piece.dot(TSL.vec2(12.9898, 78.233)).add(seed.mul(91))).mul(43758.5453)), 0.13);
          const spiralBand = TSL.smoothstep(rim.mul(0.2), rim.mul(0.24), r).mul(TSL.float(1).sub(TSL.smoothstep(rim.mul(0.9), rim.mul(0.94), r)));
          const spiral = line(spiralDistance).mul(spiralBand).mul(TSL.float(1).sub(torn));
          // The hub: a tight little mesh of rings.
          const hubRings = line(TSL.fract(r.div(0.022)).sub(0.5).abs().mul(0.022)).mul(TSL.float(1).sub(TSL.smoothstep(rim.mul(0.1), rim.mul(0.14), r))).mul(0.8);
          thread.assign(TSL.max(TSL.max(spokeLine, spiral), TSL.max(hubRings, thread)));
          // Dew: beads along the spiral that glint now and then as the eye moves.
          const bead = TSL.pow(TSL.sin(sector.mul(Math.PI * 3).add(turn.mul(1.7))).abs(), 24);
          const glint = TSL.sin(time.mul(1.7).add(piece.x.mul(2.1)).add(piece.y.mul(3.3)).add(TSL.cameraPosition.x.add(TSL.cameraPosition.z).mul(1.3))).mul(0.5).add(0.5);
          dew.assign(spiral.mul(bead).mul(glint.pow(3)).mul(2.2));
        });
      });
      return thread.add(dew).mul(shown);
    })();
    // Lit by what reaches it: the moon's silver always a little, a flame's gold where one is near (per vertex: across a
    // panel the light changes slowly, and the silk is all the panel's pixels have to work out).
    const position = TSL.positionWorld, facing = normal.mul(TSL.sign(normal.dot(TSL.cameraPosition.sub(position))).add(0.001));
    const candles = night.candles(position, facing, position.y.sub(night.groundAt(position)));
    const light = TSL.vertexStage(night.moonColor.mul(0.55).add(night.candleColor.mul(candles).mul(1.15)) as Node<'vec3'>);
    // Fades: away into the woods and the fog (and out before the lens: `close`, per pixel).
    const distance = position.sub(TSL.cameraPosition).length();
    const fade = TSL.float(1).sub(TSL.smoothstep(WEBS.fade[0], WEBS.fade[1], distance));
    const fog = night.fogClear(distance);
    const seen = TSL.vertexStage(fade.mul(fog) as Node<'float'>);
    material.colorNode = TSL.vec3(0.62, 0.68, 0.78).mul(light);
    material.opacityNode = silk.mul(0.55).mul(seen);
    return material;
  }

  dispose(): void {
    if (!this.mesh) return;
    this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose();
  }
}
