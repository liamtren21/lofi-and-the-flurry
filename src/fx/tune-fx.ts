import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node, type UniformNode } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { MelodyNote, Rhythm } from '../audio/music-box.js';
import { BOX_BEAT } from '../audio/globe-chimes.js';
import { uploadFirst } from '../render/upload.js';
import { easeBack, hypot2, smoothstep } from '../util/math.js';
import { Random } from '../util/random.js';
import { poolDrawn, quadInstanced } from '../render/instanced.js';

/** Notes and ribbons fade out between these distances from the lens (metres), so none blooms across a close shot. */
const LENS_FADE = { from: 0.9, to: 2.2 } as const;

/** Notes and the twinkles they leave, in one draw; and the five shared ribbons, in another. */
const CAPACITY = 200;
const TRAILS = 5;
/** Segments along each trailing ribbon. */
const TRAIL_SEGMENTS = 96;
// Keep the original widening spiral, beat surge and camera tilt. One phrase
// shares its path so the five ribbons pass through several notes at once.
const SWIRL = { tilt: 0.45, from: -2.1, sweep: 4.6, reach: 1.12, lift: 1.08, surge: 0.65, start: 0.28, grown: 0.55, follow: 6 } as const;
const GOLD = new THREE.Color(1.0, 0.72, 0.28);
/** Glyphs, by index in the shader. */
const Glyph = { Quaver: 0, Crotchet: 1, Beamed: 2, Semiquaver: 3, Sparkle: 4, Snooze: 5 } as const;
type Glyph = (typeof Glyph)[keyof typeof Glyph];

/** Soft inside-ness from a signed distance-like value (negative inside). */
const soft = (d: Node<'float'>, edge = 0.035): Node<'float'> => TSL.float(1).sub(TSL.smoothstep(-edge, edge, d));

/** A note head: an oval `HEAD.wide` by `HEAD.high` (times its scale), tipped `HEAD.tilt`; and a stem's half width. */
const HEAD = { wide: 0.29, high: 0.2, tilt: -0.4 } as const;
const STEM = 0.042;
/** How far right of its middle a head reaches, and how far down that point sits (worked out once from HEAD). */
const HEAD_RIGHT = ((): { x: number; y: number } => {
  const c = Math.cos(HEAD.tilt), s = Math.sin(HEAD.tilt), a2 = HEAD.wide ** 2, b2 = HEAD.high ** 2;
  const xx = a2 * c * c + b2 * s * s, xy = (a2 - b2) * c * s, length = Math.sqrt(xx);
  return { x: xx / length, y: xy / length };
})();

/** A tilted oval note head centred at (cx, cy). */
function head(p: Node<'vec2'>, cx: number, cy: number, scale = 1): Node<'float'> {
  const h = p.sub(TSL.vec2(cx, cy)), c = Math.cos(HEAD.tilt), s = Math.sin(HEAD.tilt);
  const hx = h.x.mul(c).add(h.y.mul(s)).div(HEAD.wide * scale), hy = h.x.mul(-s).add(h.y.mul(c)).div(HEAD.high * scale);
  return soft(TSL.sqrt(hx.mul(hx).add(hy.mul(hy))).sub(1).mul(0.22));
}

/**
 * A stem rising to `top` from the right edge of the head at (cx, cy): flush with the head's rightmost point and
 * reaching down into the head, so head and stem are one unbroken shape. Returns the shape and the stem's middle x.
 */
function stemOn(p: Node<'vec2'>, cx: number, cy: number, top: number, scale = 1): { shape: Node<'float'>; x: number } {
  const x = cx + HEAD_RIGHT.x * scale - STEM, bottom = cy + HEAD_RIGHT.y * scale + 0.02;
  return { shape: soft(TSL.max(p.x.sub(x).abs().sub(STEM), p.y.sub((bottom + top) / 2).abs().sub((top - bottom) / 2))), x };
}

/** A tapering flag curling off a stem's top at (x, y), overlapping the stem. */
function flag(p: Node<'vec2'>, x: number, y: number): Node<'float'> {
  const fx = p.x.sub(x), curve = TSL.float(y).sub(fx.mul(1.5)).add(fx.mul(fx).mul(1.6));
  return soft(TSL.max(p.y.sub(curve).abs().sub(TSL.float(0.09).sub(fx.mul(0.13))), TSL.max(fx.negate().sub(STEM), fx.sub(0.42))));
}

/** The note shapes, each drawn in the quad's -1..1 space; `glyph` picks one. */
function glyphShape(p: Node<'vec2'>, glyph: Node<'float'>): Node<'float'> {
  const pick = (index: number): Node<'float'> => TSL.float(1).sub(TSL.step(0.5, glyph.sub(index).abs()));
  // ♪ a quaver, ♩ a crotchet, ♫ two beamed quavers, ♬-like semiquaver with two flags, and a four-point sparkle.
  const quaverStem = stemOn(p, -0.22, -0.42, 0.66);
  const quaver = TSL.max(head(p, -0.22, -0.42), TSL.max(quaverStem.shape, flag(p, quaverStem.x, 0.66)));
  const crotchetStem = stemOn(p, -0.14, -0.44, 0.7);
  const crotchet = TSL.max(head(p, -0.14, -0.44), crotchetStem.shape);
  // Two heads, their stems up into one beam: the beam's middle line runs through both stem tops.
  const beamAt = (x: number): number => 0.6 + (x + 0.2) * 0.2;
  const left = stemOn(p, -0.46, -0.48, beamAt(-0.46 + HEAD_RIGHT.x * 0.85 - STEM), 0.85), right = stemOn(p, 0.26, -0.34, beamAt(0.26 + HEAD_RIGHT.x * 0.85 - STEM), 0.85);
  const beamLine = p.y.sub(TSL.float(0.6).add(p.x.add(0.2).mul(0.2)));
  const beam = soft(TSL.max(beamLine.abs().sub(0.085), TSL.max(p.x.negate().add(left.x - STEM), p.x.sub(right.x + STEM))));
  const beamed = TSL.max(TSL.max(head(p, -0.46, -0.48, 0.85), head(p, 0.26, -0.34, 0.85)), TSL.max(TSL.max(left.shape, right.shape), beam));
  const semiquaver = TSL.max(quaver, flag(p, quaverStem.x, 0.43));
  const ax = p.x.abs(), ay = p.y.abs();
  const sparkle = TSL.exp(ax.mul(ay).mul(-60)).mul(TSL.float(1).sub(TSL.smoothstep(0.1, 0.95, p.length())))
    .add(TSL.exp(p.dot(p).mul(-18)).mul(0.6));
  // A sleeper's Z: two bars and the stroke between them.
  const bars = soft(TSL.max(p.y.abs().sub(0.5).abs().sub(0.09), p.x.abs().sub(0.42)));
  const stroke = soft(TSL.max(p.x.mul(0.77).add(p.y.mul(-0.64)).abs().sub(0.075), p.y.abs().sub(0.5)));
  return quaver.mul(pick(Glyph.Quaver)).add(crotchet.mul(pick(Glyph.Crotchet))).add(beamed.mul(pick(Glyph.Beamed)))
    .add(semiquaver.mul(pick(Glyph.Semiquaver))).add(sparkle.mul(pick(Glyph.Sparkle))).add(TSL.max(bars, stroke).mul(pick(Glyph.Snooze))) as Node<'float'>;
}

/** A melody note's way round the Keeper (see SWIRL): its height when it set out, how far along it is (seconds, surging on the beat), its path and which way round. */
interface Orbit { base: number; progress: number; from: number; sweep: number; reach: number; lift: number; turn: 1 | -1; lane: number }

interface Note {
  x: number; y: number; z: number;
  age: number; life: number;
  glyph: Glyph; size: number;
  /** Sideways drift (metres per second along the screen's right) and its sway. */
  drift: number; phase: number; sway: number;
  rise: number; spin: number; tilt: number;
  /** Seconds until this note leaves its next twinkle (notes only). */
  trail: number;
  shimmer: number;
  /** A melody note swirls round the Keeper; twinkles and Old Jack's Zs drift on their own. */
  orbit: Orbit | null;
}


/** The stand-in note sung before audio may play (reused). */
const STAND_IN: MelodyNote = { time: 0, midi: 74, strength: 0.8, onBeat: true, accent: false };

/** A strip `TRAIL_SEGMENTS` long and two vertices across: uv.x runs from a ribbon's tail (0) to its head (1). */
function trailGeometry(): THREE.InstancedBufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
    for (const side of [0, 1]) { positions.push(0, 0, 0); uvs.push(i / TRAIL_SEGMENTS, side); }
    if (i > 0) { const a = (i - 1) * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** Notes rise from the globe along the original spiral. Five strands share
 * the same arc and shimmer, fading ahead of and behind the visible phrase. */
export class TuneFx {
  private readonly noteMaterial: MeshBasicNodeMaterial;
  private readonly noteGeometry: THREE.InstancedBufferGeometry;
  private readonly notesMesh: THREE.Mesh;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly trailMaterial: MeshBasicNodeMaterial;
  private readonly trailGeometry: THREE.InstancedBufferGeometry;
  private readonly trailsMesh: THREE.Mesh;
  private readonly trailPath: THREE.InstancedBufferAttribute;
  private readonly trailWay: THREE.InstancedBufferAttribute;
  private readonly trailLook: THREE.InstancedBufferAttribute;
  private readonly beatGlow = TSL.uniform(0);
  private readonly notes: Note[] = [];
  /** The swirl's middle (eased after the box), its frame (the camera's right, the side toward it tilted, the leaning axis), and the beat's kick. */
  private readonly centre = new THREE.Vector3();
  private centred = false;
  private readonly swirlRight = new THREE.Vector3();
  private readonly swirlNear = new THREE.Vector3();
  private readonly swirlAxis = new THREE.Vector3();
  /** The same, for the ribbons' shader. */
  private readonly uniforms: { centre: UniformNode<'vec3', THREE.Vector3>; right: UniformNode<'vec3', THREE.Vector3>; near: UniformNode<'vec3', THREE.Vector3>; axis: UniformNode<'vec3', THREE.Vector3> };
  private kick = 0;
  private scale=1;
  private lastGlyph=-Infinity;
  private readonly eye=new THREE.Vector3();
  private readonly tangent=new THREE.Vector3();
  private readonly side=new THREE.Vector3();
  private readonly phrase={base:0,from:SWIRL.from as number,reach:0,lift:0};
  private clock = 0;
  /** Seconds since the last melody note arrived: a stand-in tune keeps the box alive before audio is allowed. */
  private silent = 0;
  /** Frames left in which an invisible ribbon is drawn, so its additive pipeline compiles during boot and not when the box is first wound. */
  private warmFrames = 6;
  /** A seeded stream (no global Math.random in a capture), and the twinkles born during a step (added after it). */
  private readonly stream = new Random(9301);
  private readonly born: Note[] = [];
  /** Seconds to the next snore Z, and which of the run of three is next. */
  private snoozing = 0;
  private snoozeCount = 0;
  private readonly right = new THREE.Vector3();

  constructor(night: NightRender, parent: THREE.Object3D) {
    // Notes and twinkles: camera-facing quads; per instance a place (x, y, z, alpha) and a look (glyph, angle, size, shimmer).
    this.noteGeometry = quadInstanced(2, 2);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.noteGeometry.setAttribute('notePlace', this.place);
    this.noteGeometry.setAttribute('noteLook', this.look);
    this.noteGeometry.instanceCount = 0;
    const place = TSL.attribute<'vec4'>('notePlace', 'vec4'), look = TSL.attribute<'vec4'>('noteLook', 'vec4');
    this.noteMaterial = new MeshBasicNodeMaterial({ name: 'Tune notes', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.noteMaterial.toneMapped = false; this.noteMaterial.fog = false;
    const center = TSL.cameraViewMatrix.mul(TSL.vec4(place.xyz, 1));
    const corner = TSL.positionGeometry.xy, c = TSL.cos(look.y), s = TSL.sin(look.y);
    const turned = TSL.vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c)));
    this.noteMaterial.vertexNode = TSL.cameraProjectionMatrix.mul(center.add(TSL.vec4(turned.mul(look.z), 0.05, 0)));
    const p = corner, shape = glyphShape(p, look.x);
    // Gold leaf: deeper at the foot, pale at the top, and a band of light sweeping across it now and then.
    const leaf = TSL.mix(TSL.vec3(1.0, 0.58, 0.18), TSL.vec3(1.0, 0.9, 0.62), p.y.mul(0.5).add(0.5).clamp(0, 1));
    const sweep = TSL.smoothstep(0.82, 1, TSL.sin(p.x.add(p.y).mul(1.6).sub(night.time.mul(2.2)).add(look.w)));
    const halo = TSL.exp(p.dot(p).mul(-2.6)).mul(0.22);
    // A note that swirls right up to the lens (a cutscene's close shot) fades away before it can fill the frame with gold.
    const close = TSL.smoothstep(LENS_FADE.from, LENS_FADE.to, TSL.varying(center.z.negate(), 'vNoteDepth'));
    this.noteMaterial.colorNode = leaf.mul(shape.mul(TSL.float(1.9).add(sweep.mul(1.6)))).add(TSL.vec3(GOLD.r, GOLD.g, GOLD.b).mul(halo)).mul(place.w).mul(close);
    this.notesMesh = new THREE.Mesh(this.noteGeometry, this.noteMaterial);
    this.notesMesh.name = 'Tune notes';
    this.notesMesh.frustumCulled = false;
    this.notesMesh.renderOrder = 7;

    // The ribbons: the phrase's shared path, worked out on the GPU from its path (the same as `swirl`) between its tail and itself.
    this.uniforms = { centre: TSL.uniform(new THREE.Vector3()), right: TSL.uniform(new THREE.Vector3()), near: TSL.uniform(new THREE.Vector3()), axis: TSL.uniform(new THREE.Vector3()) };
    this.trailGeometry = trailGeometry();
    this.trailPath = new THREE.InstancedBufferAttribute(new Float32Array(TRAILS * 4), 4);
    this.trailWay = new THREE.InstancedBufferAttribute(new Float32Array(TRAILS * 4), 4);
    this.trailLook = new THREE.InstancedBufferAttribute(new Float32Array(TRAILS * 4), 4);
    this.trailGeometry.setAttribute('trailPath', this.trailPath);
    this.trailGeometry.setAttribute('trailWay', this.trailWay);
    this.trailGeometry.setAttribute('trailLook', this.trailLook);
    this.trailGeometry.instanceCount = 0;
    this.trailMaterial = new MeshBasicNodeMaterial({ name: 'Tune ribbons', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.trailMaterial.toneMapped = false; this.trailMaterial.fog = false;
    const { centre, right, near, axis } = this.uniforms;
    const path = TSL.attribute<'vec4'>('trailPath', 'vec4'), way = TSL.attribute<'vec4'>('trailWay', 'vec4'), style = TSL.attribute<'vec4'>('trailLook', 'vec4');
    const along = TSL.uv().x, across = TSL.uv().y.mul(2).sub(1);
    const at = (q: Node<'float'>): Node<'vec3'> => {
      const back = TSL.float(1).sub(q), out = TSL.float(1).sub(back.mul(back).mul(back)), round = TSL.float(1).sub(back.mul(back));
      const swept = path.x.add(path.y.mul(round)), angle = TSL.mix(TSL.float(Math.PI).sub(swept), swept, way.y.mul(0.5).add(0.5));
      const radius = TSL.float(0.08).add(path.z.sub(0.08).mul(out)), height = path.w.mul(round).add(TSL.sin(q.mul(Math.PI)).mul(0.12));
      return TSL.vec3(centre.x, way.x, centre.z).add(right.mul(TSL.cos(angle).mul(radius))).add(near.mul(TSL.sin(angle).mul(radius))).add(axis.mul(height));
    };
    const q = TSL.mix(way.z.sub(style.y).max(0), way.z, along);
    const point = at(q), tangent = at(q.add(0.006)).sub(at(q.sub(0.006)));
    const side = TSL.cross(tangent, TSL.cameraPosition.sub(point)).normalize();
    const width = style.x.mul(TSL.float(0.3).add(TSL.sin(along.mul(Math.PI)).mul(0.7)));
    const viewed = TSL.cameraViewMatrix.mul(TSL.vec4(point.add(side.mul(width.mul(across).add(style.w))), 1));
    this.trailMaterial.vertexNode = TSL.cameraProjectionMatrix.mul(viewed);
    // Keep the original shimmer and soften both open ends.
    const fromBox = TSL.smoothstep(0, 0.12, q), toTail = TSL.smoothstep(0, .24, along).mul(TSL.smoothstep(.72,1,along).oneMinus()), edge = TSL.float(1).sub(across.mul(across));
    const shine = TSL.smoothstep(0.8, 1, along).mul(0.9);
    const shimmer = TSL.sin(along.mul(16).sub(night.time.mul(5)).add(style.z)).mul(0.18).add(0.82);
    this.trailMaterial.colorNode = TSL.vec3(GOLD.r, GOLD.g, GOLD.b).mul(toTail.mul(TSL.float(1.25).add(shine)).mul(shimmer).mul(this.beatGlow.mul(0.5).add(1)))
      .mul(fromBox).mul(edge).mul(way.w).mul(TSL.smoothstep(LENS_FADE.from, LENS_FADE.to, TSL.varying(viewed.z.negate(), 'vRibbonDepth')));
    this.trailsMesh = new THREE.Mesh(this.trailGeometry, this.trailMaterial);
    this.trailsMesh.name = 'Tune ribbons';
    this.trailsMesh.frustumCulled = false;
    this.trailsMesh.renderOrder = 6;
    parent.add(this.trailsMesh, this.notesMesh);
  }

  /**
   * Per frame: `calling` while the box plays loud; `box` is where it is, `eye` the camera; `melody` the notes that
   * sounded since the last frame and `rhythm` where the tune is (both empty or null before the audio clock runs).
   */
  update(dt: number, calling: boolean, box: THREE.Vector3, eye: THREE.Vector3, pulse = 0, melody: readonly MelodyNote[] = [], rhythm: Rhythm | null = null, scale=1, recorded=false): void {
    this.clock += dt;
    this.beatGlow.value = rhythm ? (1 - rhythm.phase) ** 2 * (rhythm.beat % 3 === 0 ? 1 : 0.55) : pulse;
    // The screen's right, at the box: twinkles and Zs drift and sway across the view, never toward or away from it.
    this.right.set(eye.z - box.z, 0, -(eye.x - box.x)).normalize();
    // The swirl's frame: the camera's right, the side toward the camera (tipped down), and the axis leaning toward it.
    const toward = hypot2(eye.x - box.x, eye.z - box.z) || 1, tx = (eye.x - box.x) / toward, tz = (eye.z - box.z) / toward;
    const low=1-smoothstep(.22,.66,(eye.y-box.y)/toward);
    const tilt=SWIRL.tilt+.23*low;
    this.swirlRight.set(this.right.x, 0, this.right.z);
    this.swirlNear.set(tx * Math.cos(tilt), -Math.sin(tilt), tz * Math.cos(tilt));
    this.swirlAxis.set(tx * Math.sin(tilt), Math.cos(tilt), tz * Math.sin(tilt));
    if (!this.centred) { this.centre.copy(box); this.centred = true; }
    const follow = Math.min(1, dt * SWIRL.follow);
    this.centre.x += (box.x - this.centre.x) * follow; this.centre.z += (box.z - this.centre.z) * follow;
    this.uniforms.centre.value.copy(this.centre); this.uniforms.right.value.copy(this.swirlRight);
    this.uniforms.near.value.copy(this.swirlNear); this.uniforms.axis.value.copy(this.swirlAxis);
    this.kick = rhythm ? (1 - rhythm.phase) ** 2 : 0;
    this.eye.copy(eye);
    this.scale=scale;
    this.centre.y+=(box.y-this.centre.y)*follow;
    this.phrase.base=this.centre.y+.12*scale;
    this.phrase.from=SWIRL.from-.27*low+.18*Math.sin(this.clock*1.24);
    this.phrase.reach=SWIRL.reach*(1.52+.12*Math.sin(this.clock*1.52))*scale;
    this.phrase.lift=SWIRL.lift*(1.56+.2*low+.16*Math.sin(this.clock*1.1))*scale;
    if (calling) {
      for (const note of melody) this.sing(box, note);
      this.silent = melody.length ? 0 : this.silent + dt;
      // Before audio may play (or if it never does), a quiet stand-in keeps the tune's pace.
      if (!recorded && this.silent > BOX_BEAT) {
        this.silent = 0;
        STAND_IN.midi = 72 + Math.floor(this.random() * 10); STAND_IN.accent = this.random() < 0.34;
        this.sing(box, STAND_IN);
      }
    } else this.silent = 0.5;
    this.step(dt);
  }

  /**
   * Old Jack snoring: while `asleep`, a little run of three Zs, each bigger than the last, drifts up from `top` and away,
   * then a long breath before the next. (Moved and drawn with the notes.)
   */
  snore(dt: number, asleep: boolean, top: THREE.Vector3): void {
    if (!asleep) { this.snoozing = 0; return; }
    this.snoozing -= dt;
    if (this.snoozing > 0) return;
    const r = this.random();
    this.add({ x: top.x + this.right.x * 0.2 * this.snoozeCount, y: top.y, z: top.z + this.right.z * 0.2 * this.snoozeCount, age: 0, life: 3.4,
      glyph: Glyph.Snooze, size: 0.22 + this.snoozeCount * 0.08, drift: 0.16, phase: r * 6, sway: 0.05, rise: 0.34, spin: 0, tilt: -0.22, trail: 99, shimmer: r * 6, orbit: null });
    this.snoozeCount = (this.snoozeCount + 1) % 3;
    this.snoozing = this.snoozeCount === 0 ? 2.6 : 0.55;
  }

  /**
   * A note of the song floats out of the box: on the beat big and wide (the bar's first beamed).
   * Pitch places each head on a line or in a space.
   */
  private sing(box: THREE.Vector3, note: MelodyNote): void {
    const r = (): number => this.random(), pitch = Math.max(-1, Math.min(1, (note.midi - 76) / 10)), main = note.onBeat;
    if(this.clock-this.lastGlyph<.19)return;
    this.lastGlyph=this.clock;
    const glyph = note.accent ? Glyph.Beamed : main ? (r() < 0.5 ? Glyph.Quaver : Glyph.Crotchet) : (r() < 0.5 ? Glyph.Semiquaver : Glyph.Quaver);
    this.add({
      x:box.x,y:box.y+.12,z:box.z,age:0,life:4.15,glyph,
      size:this.scale*.84*(note.accent ? .4 : main ? .31+r()*.06 : .2+r()*.05),
      drift: 0, phase: r() * Math.PI * 2, sway: 0, rise: 0, spin: (r() - 0.5) * 0.4, tilt: (r() - 0.5) * 0.35, trail: 0.22 + r() * 0.15, shimmer: r() * 6,
      orbit:{...this.phrase,progress:0,sweep:SWIRL.sweep,turn:1,lane:Math.round(pitch*3)*.5},
    });
  }

  private add(note: Note): void {
    if (this.notes.length >= CAPACITY) this.notes.shift();
    this.notes.push(note);
  }

  /** Move every note and twinkle; write the instances (notes, twinkles, and each swirling note's ribbon). */
  private step(dt: number): void {
    const place = this.place.array as Float32Array, look = this.look.array as Float32Array;
    let count = 0;
    // On the beat the swirling notes surge outward, gliding between (averaged over a beat, the surge adds a third).
    const surge = (1 + SWIRL.surge * this.kick) / (1 + SWIRL.surge / 3);
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      n.age += dt;
      if (n.orbit) {
        n.orbit.progress += dt * surge;
        if (n.orbit.progress >= n.life) { this.notes.splice(i, 1); continue; }
        Object.assign(n.orbit,this.phrase);
        this.swirl(n, n.orbit);
      } else {
        if (n.age >= n.life) { this.notes.splice(i, 1); continue; }
        // A slow rise that eases off, a gentle S of a sway across the view, a breath of drift.
        const slow = 1 - 0.45 * (n.age / n.life);
        const sway = Math.cos(n.age * 2.4 + n.phase) * n.sway * 2.4 * dt;
        n.y += n.rise * slow * dt;
        n.x += this.right.x * (n.drift * dt + sway); n.z += this.right.z * (n.drift * dt + sway);
      }
      if (n.glyph !== Glyph.Sparkle && n.glyph !== Glyph.Snooze) {
        n.trail -= dt;
        const way = n.orbit ? n.orbit.progress / n.life : n.age / n.life;
        if (n.trail <= 0 && way > 0.12 && way < 0.75) {
          n.trail = 0.3 + this.random() * 0.18;
          const r = this.random();
          this.born.push({ x: n.x + (r - 0.5) * 0.08, y: n.y - 0.08, z: n.z + (this.random() - 0.5) * 0.08, age: 0, life: 0.7 + r * 0.4, glyph: Glyph.Sparkle,
            size: 0.045 + r * 0.035, drift: 0, phase: r * 6, sway: 0.01, rise: 0.06, spin: 1.5, tilt: 0, trail: 99, shimmer: 0, orbit: null });
        }
      }
    }
    // (Added only now: a full pool drops its oldest note, which would shift the notes under the loop above.)
    for (const note of this.born) this.add(note);
    this.born.length = 0;
    const path = this.trailPath.array as Float32Array, way = this.trailWay.array as Float32Array, style = this.trailLook.array as Float32Array;
    let trails=0,first=1,last=0,light=0;
    for (const n of this.notes) {
      if (count >= CAPACITY) break;
      const sparkle = n.glyph === Glyph.Sparkle;
      let grow: number, alpha: number;
      if (n.orbit) {
        // Small and faint at the box, fading in as it grows to full size, a breath bigger on each beat; then it fades out.
        const o = n.orbit, along = Math.min(1, o.progress / n.life), grown = Math.min(1, along / SWIRL.grown);
        grow = (SWIRL.start + (1 - SWIRL.start) * (1 - (1 - grown) ** 3)) * (1 + this.kick * 0.1) * (1 - 0.15 * smoothstep(0.8, 1, along));
        alpha = smoothstep(0, 0.18, along) * (1 - smoothstep(.64, .92, along));
        first=Math.min(first,along);
        last=Math.max(last,along);
        light=Math.max(light,alpha);
      } else {
        const t = n.age / n.life;
        grow = sparkle ? Math.sin(Math.min(1, t) * Math.PI) : easeBack(n.age / 0.42, 1.2) * (1 - 0.3 * Math.max(0, (t - 0.6) / 0.4));
        alpha = sparkle ? Math.sin(t * Math.PI) * 0.8 : Math.min(1, n.age / 0.3) * (1 - Math.max(0, (t - 0.55) / 0.45) ** 1.6);
      }
      const angle = n.tilt + Math.sin(n.age * 1.1 + n.phase) * 0.18 + n.spin * n.age * (sparkle ? 1 : 0.15);
      const at = count * 4;
      // Notes already in the air finish their way and fade even after the box stops.
      place[at] = n.x; place[at + 1] = n.y; place[at + 2] = n.z; place[at + 3] = alpha;
      look[at] = n.glyph; look[at + 1] = angle; look[at + 2] = n.size * grow; look[at + 3] = n.shimmer;
      count++;
    }
    // An open staff extends beyond both outer notes. Only its ends dissolve.
    if(light>0){
      const end=Math.min(.95,last+.16),start=Math.max(.016,first-.12);
      if(end>start)for(let lane=-2;lane<=2;lane++){
        const at=4*trails++;
        path[at]=this.phrase.from;path[at+1]=SWIRL.sweep;path[at+2]=this.phrase.reach;path[at+3]=this.phrase.lift;
        way[at]=this.phrase.base;way[at+1]=1;way[at+2]=end;way[at+3]=light*.56;
        style[at]=.016*this.scale;style[at+1]=end-start;style[at+2]=0;style[at+3]=lane*.102*this.scale;
      }
    }
    // While warming up, one ribbon is drawn at no strength, so its pipeline is built at boot.
    if (!trails && this.warmFrames > 0) { this.warmFrames--; way.fill(0, 0, 4); style.fill(0, 0, 4); trails = 1; }
    this.noteGeometry.instanceCount = count;
    this.trailGeometry.instanceCount = trails;
    // (Silent, no note or ribbon is drawn: they were bound and drawn empty all game.)
    this.notesMesh.visible = poolDrawn(count); this.trailsMesh.visible = poolDrawn(trails);
    uploadFirst(this.place, count); uploadFirst(this.look, count);
    uploadFirst(this.trailPath, trails); uploadFirst(this.trailWay, trails); uploadFirst(this.trailLook, trails);
  }

  /**
   * Where a melody note is on its way: out from the box in a widening spiral round the swirl's middle, along the
   * leaning axis as it rises (see SWIRL; the ribbons' shader works out the same way).
   */
  private swirl(n: Note, orbit: Orbit): void {
    const way = Math.min(1, orbit.progress / n.life), out = 1 - (1 - way) ** 3, round = 1 - (1 - way) ** 2;
    // (Turning the other way, its path is the mirror image across the line toward the camera.)
    const sweep = orbit.from + orbit.sweep * round, angle = orbit.turn > 0 ? sweep : Math.PI - sweep;
    const radius = 0.08 + (orbit.reach - 0.08) * out, height = orbit.lift * round + Math.sin(way * Math.PI) * 0.12;
    const across = Math.cos(angle) * radius, near = Math.sin(angle) * radius, R = this.swirlRight, N = this.swirlNear, A = this.swirlAxis;
    n.x = this.centre.x + R.x * across + N.x * near + A.x * height;
    n.y = orbit.base + N.y * near + A.y * height;
    n.z = this.centre.z + R.z * across + N.z * near + A.z * height;
    // Offset across the original ribbon using its projected normal.
    const dr=3*(orbit.reach-.08)*(1-way)**2,da=2*orbit.sweep*(1-way);
    const dh=2*orbit.lift*(1-way)+.12*Math.PI*Math.cos(way*Math.PI);
    this.tangent.copy(R).multiplyScalar(dr*Math.cos(angle)-near*da)
      .addScaledVector(N,dr*Math.sin(angle)+across*da).addScaledVector(A,dh);
    this.side.set(this.eye.x-n.x,this.eye.y-n.y,this.eye.z-n.z).cross(this.tangent).normalize().multiplyScalar(orbit.lane*.102*this.scale);
    n.x-=this.side.x;n.y-=this.side.y;n.z-=this.side.z;
  }

  private random(): number { return this.stream.next(); }

  dispose(): void {
    this.notesMesh.removeFromParent(); this.trailsMesh.removeFromParent();
    this.noteGeometry.dispose(); this.trailGeometry.dispose(); this.noteMaterial.dispose(); this.trailMaterial.dispose();
  }
}
