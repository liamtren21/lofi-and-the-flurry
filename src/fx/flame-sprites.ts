import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { uploadFirst } from '../render/upload.js';
import { disposeMesh, instancedFrom, poolDrawn } from '../render/instanced.js';

/** How far each flame's sheet reaches past the flame for its glow, in flame heights: below the wick, above the tip, to each side. */
const SHEET = { below: 0.3, above: 0.45, side: 0.6 } as const;
/** A flame's half width at its widest, in flame heights (times its own `width`). */
const WIDTH = 0.215;
/**
 * The Wicks' flames carry the icon's heart (Oct 11 2026): a soft heart-shaped core at the flame's widest, its bottom
 * point `from` flame heights above the wick, `tall` flame heights tall; pale gold, kept in range (white clips to a blot).
 */
const HEART = { from: 0.17, tall: 0.26, color: [2.2, 1.78, 0.92] } as const;

/**
 * Candle flames, any number in one instanced draw: the Wicks', the lanterns', the Hallow-fire's. Each is a sheet that
 * turns to the camera about the flame's own spine, which rises from the wick and leans (with the wind, a run) in world
 * space: Klemen Lozar's trick, so a flame leans like a real one from every side and looks round from above. On it: a
 * teardrop with a soft, rippling edge, whose tip rising noise breaks into tongues; a small warm-yellow heart low in it, gold
 * round that and orange toward the edge and up the tip, a little blue at the wick; and its glow round it. Additive:
 * flames are light, and their hearts burn bright enough for the finish to bloom them.
 */
export class FlameSprites {
  readonly mesh: THREE.Mesh;
  private readonly material: MeshBasicNodeMaterial;
  private readonly geometry: THREE.InstancedBufferGeometry;
  /** Per flame: the wick (xyz) and the flame's height in metres (w). */
  private readonly at: THREE.InstancedBufferAttribute;
  /** Per flame: its lean at the tip (x, z metres, world), its seed, how bright it burns. */
  private readonly look: THREE.InstancedBufferAttribute;
  /** Per flame: how strong its glow, how wide it is (1 as drawn). */
  private readonly glow: THREE.InstancedBufferAttribute;
  private count = 0;

  /** `heart`: its core is the Wick icon's heart, not a round glow (the Wicks' flames only). */
  constructor(private readonly night: NightRender, parent: THREE.Object3D, private readonly capacity: number, name: string, private readonly heart = false) {
    // A strip up the spine, subdivided so the lean bends it smoothly.
    this.geometry = instancedFrom(new THREE.PlaneGeometry(2, 1, 1, 14).translate(0, 0.5, 0));
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.geometry.setAttribute('flameAt', this.at); this.geometry.setAttribute('flameLook', this.look); this.geometry.setAttribute('flameGlow', this.glow);
    this.geometry.instanceCount = 0;
    this.material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.material.toneMapped = false; this.material.fog = false;
    const at = TSL.attribute<'vec4'>('flameAt', 'vec4'), look = TSL.attribute<'vec4'>('flameLook', 'vec4'), glow = TSL.attribute<'vec2'>('flameGlow', 'vec2');
    const height = at.w, across = TSL.positionGeometry.x, up = TSL.positionGeometry.y.mul(1 + SHEET.below + SHEET.above).sub(SHEET.below);
    // The spine: up from the wick, leaning toward the tip (and past it).
    const lean = TSL.vec3(look.x, 0, look.y).mul(up.clamp(0, 1.45).pow(2));
    const spine = TSL.vec3(at.x, at.y, at.z).add(TSL.vec3(0, up.mul(height), 0)).add(lean);
    const centre = TSL.cameraViewMatrix.mul(TSL.vec4(spine, 1));
    // Turned to the camera about the spine; nudged toward it so the glow plays over a candle's lip instead of under it.
    this.material.vertexNode = TSL.cameraProjectionMatrix.mul(centre.add(TSL.vec4(across.mul(height).mul(SHEET.side), 0, height.mul(0.1), 0)));
    this.material.colorNode = this.flame(across.mul(SHEET.side), up, look, glow);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    parent.add(this.mesh);
  }

  /** The flame and its glow at (u across, v up), both in flame heights from the wick. */
  private flame(u: Node<'float'>, v: Node<'float'>, look: Node<'vec4'>, glow: Node<'vec2'>): Node<'vec3'> {
    const time = this.night.time, seed = look.z;
    // It sways a little as it burns, more toward the tip.
    const sway = TSL.sin(time.mul(TSL.float(6.3).add(seed.mul(2.4))).add(seed.mul(41))).mul(0.035)
      .add(TSL.sin(time.mul(13.7).add(seed.mul(17))).mul(0.016)).mul(v.clamp(0, 1.2).pow(2));
    const x = u.sub(sway);
    // The teardrop: round at the wick, widest a third of the way up, drawn to a point at the tip.
    const t = v.clamp(0, 1.12).div(1.12);
    const ripple = TSL.sin(v.mul(17).sub(time.mul(9.5)).add(seed.mul(23))).mul(0.06).mul(t).add(1);
    const half = TSL.pow(TSL.sin(TSL.pow(t, 0.6).mul(Math.PI)), 0.82).mul(WIDTH).mul(glow.y).mul(ripple).max(1e-3);
    const d = x.abs().div(half);
    let body: Node<'float'> = TSL.float(1).sub(TSL.smoothstep(0.62, 1.0, d)).mul(TSL.smoothstep(-0.02, 0.05, v)).mul(TSL.float(1).sub(TSL.smoothstep(1.0, 1.12, v)));
    // Rising noise eats the upper flame away (Lozar): its tip breaks into tongues that lick up and go.
    const noise = TSL.mx_fractal_noise_float(TSL.vec3(x.mul(8.5), v.mul(3.6).sub(time.mul(3.4)), seed.mul(19)), 3, 2, 0.5).mul(0.5).add(0.5);
    const eat = TSL.smoothstep(0.42, 1.12, v).mul(0.95);
    body = body.mul(TSL.mix(TSL.float(1), TSL.smoothstep(eat.sub(0.1), eat.add(0.06), noise.add(TSL.float(1).sub(d).mul(0.22))), TSL.smoothstep(0.38, 0.7, v)));
    // A small hot heart low in the flame, warm yellow (white would clip to a pale blot); amber-gold round it, deep
    // orange toward the edge and up the tip; blue at the wick. The orange carries the flame: keep it in range.
    const heart = TSL.float(1).sub(TSL.smoothstep(0, 0.5, d)).mul(TSL.smoothstep(0.03, 0.15, v)).mul(TSL.float(1).sub(TSL.smoothstep(0.26, 0.6, v)));
    const outer = TSL.max(TSL.smoothstep(0.4, 0.95, v), d.mul(d));
    let color: Node<'vec3'> = TSL.mix(TSL.vec3(1.75, 0.8, 0.14), TSL.vec3(1.25, 0.31, 0.03), outer);
    color = this.heart ? TSL.mix(TSL.mix(color, TSL.vec3(2.0, 1.2, 0.36), heart.mul(0.6)), TSL.vec3(...HEART.color), heartShape(x, v)) : TSL.mix(color, TSL.vec3(2.3, 1.68, 0.72), heart);
    const blue = TSL.float(1).sub(TSL.smoothstep(0.0, 0.13, v)).mul(TSL.float(1).sub(TSL.smoothstep(0.2, 0.8, d))).mul(0.55);
    color = TSL.mix(color, TSL.vec3(0.32, 0.48, 1.35), blue);
    // Its glow: a tight warm halo and a wider faint one about the flame's middle.
    const offset = TSL.vec2(x, v.sub(0.36).mul(0.72)), r2 = offset.dot(offset);
    const halo = TSL.exp(r2.mul(-34)).mul(0.28).add(TSL.exp(r2.mul(-7.5)).mul(0.13)).mul(glow.x);
    return color.mul(body).add(TSL.vec3(1.6, 0.5, 0.08).mul(halo)).mul(look.w) as Node<'vec3'>;
  }

  begin(): void { this.count = 0; }

  /**
   * A flame burning up from the wick at (x, y, z), `height` metres tall, its tip leaning (leanX, leanZ) metres; `seed`
   * (0..1) its own rhythm, `bright` how bright it burns, `glow` how strong its glow, `width` how wide (1 as drawn).
   */
  add(x: number, y: number, z: number, height: number, leanX: number, leanZ: number, seed: number, bright: number, glow: number, width = 1): void {
    if (this.count >= this.capacity) return;
    const at = this.at.array as Float32Array, look = this.look.array as Float32Array, glows = this.glow.array as Float32Array, offset = this.count * 4;
    at[offset] = x; at[offset + 1] = y; at[offset + 2] = z; at[offset + 3] = height;
    look[offset] = leanX; look[offset + 1] = leanZ; look[offset + 2] = seed; look[offset + 3] = bright;
    glows[this.count * 2] = glow; glows[this.count * 2 + 1] = width;
    this.count++;
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    if (!(this.mesh.visible = poolDrawn(this.count))) return;
    uploadFirst(this.at, this.count); uploadFirst(this.look, this.count); uploadFirst(this.glow, this.count);
  }

  dispose(): void {
    disposeMesh(this.mesh, this.material);
  }
}

/**
 * How much (0..1, soft-edged) the point (x across, v up, in flame heights) lies inside the flame's heart: Inigo Quilez's
 * heart distance (its point at the bottom, lobes up), both its branches worked out and one picked (no branch in it).
 */
function heartShape(x: Node<'float'>, v: Node<'float'>): Node<'float'> {
  const size = HEART.tall / 1.1, px = x.abs().div(size), py = v.sub(HEART.from).div(size);
  const lobe = TSL.vec2(px.sub(0.25), py.sub(0.75)).length().sub(Math.SQRT2 / 4);
  const fold = px.add(py).max(0).mul(0.5);
  const point = TSL.min(TSL.vec2(px, py.sub(1)).dot(TSL.vec2(px, py.sub(1))), TSL.vec2(px.sub(fold), py.sub(fold)).dot(TSL.vec2(px.sub(fold), py.sub(fold))))
    .sqrt().mul(TSL.sign(px.sub(py)));
  const distance = TSL.select(px.add(py).greaterThan(1), lobe, point);
  return TSL.float(1).sub(TSL.smoothstep(-0.14, 0.1, distance));
}
