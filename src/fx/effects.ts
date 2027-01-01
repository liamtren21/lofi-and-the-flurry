import * as THREE from 'three';
import { VoxelParticles, VoxelSpawn } from './voxel-particles.js';
import { PuffSpawn, Puffs } from './puffs.js';
import { Random } from '../util/random.js';

/** Colours a burst picks from: kicked-up dirt, the leaves a gust carries, and torn grass (deep green to straw). */
const DIRT = [0x3a2a1c, 0x4a3522, 0x2e2418] as const;
const LEAVES = [0x6b3a12, 0x8a4b16, 0x5e6a22, 0x9c6a1e] as const;
const GRASS_BITS = [0x34521c, 0x4d6a22, 0x6d7030, 0x8b7d3e] as const;
/** Ash peeling off burned straw and cloth: charcoal to pale grey (a shade light, or at night it reads as black specks). */
const ASH = [0x2a2624, 0x46403a, 0x6a625a, 0x8c847a] as const;
/** A crow's feathers: blue-black to sooty grey (a shade light, or they vanish in the night). */
const FEATHERS = [0x1c1e26, 0x262833, 0x34363f] as const;
/** Straw knocked loose: old gold to weathered grey. */
const STRAW_BITS = [0x9a7a3a, 0xb8954a, 0x7c6a44, 0x8f8a74] as const;

/** How hard the Snuffer's draw speeds up what it sucks in (1/s: a negative drag; `Effects.suckIn`). */
const SUCK = 2.6;

/** The ground that debris is scuffed up from. */
export type Ground = 'grass' | 'leaves' | 'dirt';

/**
 * Every little burst in the night, from four particle pools: glowing embers and sparks (additive), smoke and
 * dust (soft), solid chips (pumpkin bits, dirt, leaves) and soft round puffs.
 */
export class Effects {
  private readonly glow: VoxelParticles;
  private readonly smoke: VoxelParticles;
  private readonly chips: VoxelParticles;
  /** Soft round puffs: footstep dust and thin flame smoke. */
  private readonly puffs: Puffs;
  private readonly puff = new PuffSpawn();
  private readonly spawn = new VoxelSpawn();
  private readonly random = new Random(31337);

  constructor(parent: THREE.Object3D) {
    this.glow = new VoxelParticles(parent, 'ember', 768, 'glow', { brightness: 1.4 });
    this.smoke = new VoxelParticles(parent, 'smoke', 384, 'soft', { opacity: 0.5 });
    // (Room for the Snuffer's draw: a cone of debris streaming into its maw as the crowd scrabbles against it.)
    this.chips = new VoxelParticles(parent, 'chip', 448, 'solid');
    this.puffs = new Puffs(parent, 640);
  }

  update(dt: number): void { this.glow.update(dt); this.smoke.update(dt); this.chips.update(dt); this.puffs.update(dt); }

  /**
   * A footfall: a couple of soft puffs of dust kicked back from the foot (walking `strength` ~0.5, running 1), and
   * when running a few flecks of dirt. (dirX, dirZ) is the way the Keeper moves.
   */
  footstep(x: number, y: number, z: number, strength: number, dirX: number, dirZ: number): void {
    const r = this.random, p = this.puff;
    for (let i = 0; i < 2 + Math.round(strength * 2); i++) {
      p.reset(); p.position.set(x + r.range(-0.06, 0.06), y + 0.03, z + r.range(-0.06, 0.06));
      const side = r.range(-0.5, 0.5);
      p.velocity.set((-dirX + dirZ * side) * r.range(0.25, 0.6) * strength, r.range(0.12, 0.35) * strength, (-dirZ - dirX * side) * r.range(0.25, 0.6) * strength);
      p.color.setRGB(0.42, 0.35, 0.28); p.opacity = r.range(0.16, 0.26) * (0.6 + strength * 0.4);
      p.life = r.range(0.7, 1.15); p.size = r.range(0.05, 0.08) * (0.7 + strength * 0.4); p.endScale = r.range(2.4, 3.2); p.drag = 3; p.gravity = 0.05;
      this.puffs.spawn(p);
    }
    if (strength < 0.85) return;
    const s = this.spawn;
    for (let i = 0; i < 2; i++) {
      s.reset(); s.position.set(x + r.range(-0.05, 0.05), y + 0.02, z + r.range(-0.05, 0.05));
      s.velocity.set(-dirX * r.range(0.6, 1.2) + r.range(-0.3, 0.3), r.range(0.8, 1.5), -dirZ * r.range(0.6, 1.2) + r.range(-0.3, 0.3));
      s.tint(r.pick(DIRT), 0.8); s.life = r.range(0.35, 0.55); s.size = r.range(0.014, 0.024); s.endScale = 0.7; s.gravity = -9; s.spin = 9; s.drag = 0.4;
      this.chips.spawn(s);
    }
  }

  /**
   * Debris scuffed up where something is pushed over the ground at (x, y, z), thrown out along (outX, outZ) (a unit
   * vector on the ground) and up: slivers of torn grass, flakes of fallen leaf that flutter down, or crumbs of earth,
   * by the `ground`, with a breath of dust (thickest off bare earth). `strength`: about 0.3 for a Wick's scrabbling
   * foot, 1 for a big pumpkin ploughing along.
   */
  scuff(x: number, y: number, z: number, outX: number, outZ: number, ground: Ground, strength = 1): void {
    const r = this.random, s = this.spawn, chips = 1 + Math.round(strength * r.range(0.4, 2));
    for (let i = 0; i < chips; i++) {
      s.reset(); s.position.set(x + r.range(-0.04, 0.04), y + 0.015, z + r.range(-0.04, 0.04));
      const fling = r.range(0.35, 0.9) * (0.5 + strength * 0.5), side = r.range(-0.45, 0.45);
      s.velocity.set((outX - outZ * side) * fling, r.range(0.55, 1.3) * (0.5 + strength * 0.5), (outZ + outX * side) * fling);
      s.spin = r.range(6, 14); s.endScale = 0.7;
      // (A shade brighter than the ground they come off, or at night they read as black specks.)
      if (ground === 'grass') { s.tint(r.pick(GRASS_BITS), 1.35); s.size = r.range(0.011, 0.016); s.stretch = r.range(3, 5); s.gravity = -6; s.drag = 1.8; s.life = r.range(0.55, 0.85); }
      else if (ground === 'leaves') { s.tint(r.pick(LEAVES), 1.3); s.size = r.range(0.026, 0.04); s.stretch = 0.18; s.gravity = -3.5; s.drag = 3; s.life = r.range(0.7, 1.1); }
      else { s.tint(r.pick(DIRT), 1.4); s.size = r.range(0.013, 0.024); s.gravity = -9; s.drag = 0.6; s.life = r.range(0.4, 0.65); }
      this.chips.spawn(s);
    }
    if (!r.chance(ground === 'dirt' ? 0.9 : ground === 'leaves' ? 0.45 : 0.25)) return;
    const p = this.puff.reset();
    p.position.set(x, y + 0.03, z);
    p.velocity.set(outX * 0.2 * strength + r.range(-0.08, 0.08), r.range(0.06, 0.16), outZ * 0.2 * strength + r.range(-0.08, 0.08));
    p.color.setRGB(0.43, 0.37, 0.3); p.opacity = r.range(0.1, 0.18) * (0.5 + strength * 0.5);
    p.life = r.range(0.8, 1.3); p.size = r.range(0.05, 0.08) * (0.6 + strength * 0.4); p.endScale = 3; p.drag = 2.4; p.gravity = 0.03;
    this.puffs.spawn(p);
  }

  /** A skid: a wider bloom of dust when the Keeper stops short or wheels round. */
  skid(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const r = this.random, p = this.puff;
    for (let i = 0; i < 6; i++) {
      p.reset(); p.position.set(x + r.range(-0.12, 0.12), y + 0.03, z + r.range(-0.12, 0.12));
      const angle = r.range(0, Math.PI * 2), speed = r.range(0.2, 0.55);
      p.velocity.set(Math.cos(angle) * speed + dirX * 0.5, r.range(0.1, 0.3), Math.sin(angle) * speed + dirZ * 0.5);
      p.color.setRGB(0.44, 0.37, 0.3); p.opacity = r.range(0.18, 0.28);
      p.life = r.range(0.8, 1.3); p.size = r.range(0.07, 0.11); p.endScale = 3; p.drag = 2.6; p.gravity = 0.04;
      this.puffs.spawn(p);
    }
  }

  /** A tiny puff under a Wick: a landing, or a hurried step. */
  patter(x: number, y: number, z: number, strength = 1): void {
    const r = this.random, p = this.puff;
    for (let i = 0; i < (strength > 0.7 ? 3 : 1); i++) {
      p.reset(); p.position.set(x + r.range(-0.05, 0.05), y + 0.02, z + r.range(-0.05, 0.05));
      const angle = r.range(0, Math.PI * 2), speed = r.range(0.1, 0.3) * strength;
      p.velocity.set(Math.cos(angle) * speed, r.range(0.05, 0.18), Math.sin(angle) * speed);
      p.color.setRGB(0.45, 0.38, 0.3); p.opacity = r.range(0.12, 0.2) * strength;
      p.life = r.range(0.5, 0.8); p.size = r.range(0.03, 0.05); p.endScale = 2.6; p.drag = 3.2; p.gravity = 0.03;
      this.puffs.spawn(p);
    }
  }

  /** A thin wisp of smoke curling up off a flame; `trail` (m/s) leans it back from a Wick on the move. */
  wisp(x: number, y: number, z: number, strength = 1, trailX = 0, trailZ = 0): void {
    const r = this.random, p = this.puff.reset();
    p.position.set(x + r.range(-0.015, 0.015), y, z + r.range(-0.015, 0.015));
    p.velocity.set(r.range(-0.05, 0.05) - trailX * 0.4, r.range(0.22, 0.4), r.range(-0.05, 0.05) - trailZ * 0.4);
    p.color.setRGB(0.36, 0.33, 0.36); p.opacity = r.range(0.08, 0.14) * strength;
    p.life = r.range(1.3, 2.1); p.size = r.range(0.018, 0.03); p.endScale = r.range(4, 6); p.drag = 1.1; p.gravity = 0.06;
    this.puffs.spawn(p);
  }

  /** Woodsmoke from a chimney: a slow, broad, grey-blue puff that leans with the breeze as it climbs and spreads. */
  chimney(x: number, y: number, z: number, driftX: number, driftZ: number): void {
    const r = this.random, p = this.puff.reset();
    p.position.set(x + r.range(-0.08, 0.08), y, z + r.range(-0.08, 0.08));
    p.velocity.set(driftX + r.range(-0.05, 0.05), r.range(0.35, 0.55), driftZ + r.range(-0.05, 0.05));
    p.color.setRGB(0.26, 0.27, 0.32); p.opacity = r.range(0.1, 0.16);
    p.life = r.range(4.5, 6.5); p.size = r.range(0.2, 0.28); p.endScale = r.range(4, 5.5); p.drag = 0.25; p.gravity = 0.02;
    this.puffs.spawn(p);
    // Now and then the hearth below spits a spark that climbs out with the smoke, rides the breeze and dies.
    if (r.chance(0.04)) {
      const s = this.spawn.reset();
      s.position.set(x + r.range(-0.07, 0.07), y, z + r.range(-0.07, 0.07));
      s.velocity.set(driftX * 1.6 + r.range(-0.2, 0.2), r.range(0.9, 1.6), driftZ * 1.6 + r.range(-0.2, 0.2));
      s.color.setRGB(1, r.range(0.55, 0.75), 0.18); s.endColor.setRGB(0.6, 0.12, 0.02);
      s.life = r.range(1, 1.8); s.size = r.range(0.02, 0.035); s.endScale = 0.15; s.drag = 0.5; s.gravity = -0.4; s.spin = 3;
      this.glow.spawn(s);
    }
  }

  /**
   * Smoke off burning thorns: a broad dark puff that billows up and leans with the wind (driftX, driftZ m/s), lit a
   * little warm from below by the fire it rises from; `strength` 0..1 how thick.
   */
  fireSmoke(x: number, y: number, z: number, strength: number, driftX: number, driftZ: number): void {
    const r = this.random, p = this.puff.reset();
    p.position.set(x + r.range(-0.25, 0.25), y, z + r.range(-0.25, 0.25));
    p.velocity.set(driftX + r.range(-0.12, 0.12), r.range(0.55, 1.0), driftZ + r.range(-0.12, 0.12));
    const warm = r.range(0, 0.06);
    p.color.setRGB(0.2 + warm, 0.18 + warm * 0.4, 0.19); p.opacity = r.range(0.14, 0.24) * strength;
    p.life = r.range(2.2, 3.4); p.size = r.range(0.28, 0.42); p.endScale = r.range(3.5, 5); p.drag = 0.45; p.gravity = 0.08;
    this.puffs.spawn(p);
  }

  /** Sparks flying up off a fire: quicker and higher than a flame's ember, some caught and carried off by the wind. */
  fireSpark(x: number, y: number, z: number, driftX: number, driftZ: number): void {
    const r = this.random, s = this.spawn.reset();
    s.position.set(x + r.range(-0.2, 0.2), y, z + r.range(-0.2, 0.2));
    s.velocity.set(driftX * 1.5 + r.range(-0.45, 0.45), r.range(1.4, 3.1), driftZ * 1.5 + r.range(-0.45, 0.45));
    s.color.setRGB(1, r.range(0.55, 0.85), r.range(0.15, 0.3)); s.endColor.setRGB(0.55, 0.1, 0.02);
    s.life = r.range(0.8, 1.7); s.size = r.range(0.02, 0.04); s.endScale = 0.2; s.drag = 0.7; s.gravity = -0.3; s.spin = 5;
    this.glow.spawn(s);
  }

  /**
   * Flakes of ash peeling off something burning away at (x, y, z): dark, light as paper, lifted on the heat with a few
   * still glowing at their edges, tumbling as they drift off.
   */
  ash(x: number, y: number, z: number, strength = 1): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < 1 + Math.round(strength * 2); i++) {
      s.reset(); s.position.set(x + r.range(-0.18, 0.18), y + r.range(-0.1, 0.1), z + r.range(-0.18, 0.18));
      s.velocity.set(r.range(-0.45, 0.45), r.range(0.5, 1.4) * strength, r.range(-0.45, 0.45));
      s.tint(r.pick(ASH), 1.2); s.size = r.range(0.022, 0.05); s.stretch = 0.25; s.endScale = 0.5;
      s.gravity = r.range(0.2, 0.7); s.drag = 2.2; s.spin = r.range(4, 11); s.life = r.range(1.3, 2.4);
      this.chips.spawn(s);
    }
    if (r.chance(0.5 * strength)) this.ember(x, y, z, 1.3);
  }

  /**
   * Straw and dust knocked out of something big hitting the ground at (x, y, z): golden straws flung out and up, a
   * low bloom of dust. `strength` 1 for the scarecrow crashing flat.
   */
  strawBurst(x: number, y: number, z: number, strength = 1): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < Math.round(6 * strength); i++) {
      s.reset(); s.position.set(x + r.range(-0.3, 0.3), y + r.range(0.05, 0.4), z + r.range(-0.3, 0.3));
      const angle = r.range(0, Math.PI * 2), fling = r.range(0.8, 2.4) * strength;
      s.velocity.set(Math.cos(angle) * fling, r.range(1.2, 3) * strength, Math.sin(angle) * fling);
      s.tint(r.pick(STRAW_BITS), 1.3); s.size = r.range(0.012, 0.02); s.stretch = r.range(5, 9); s.gravity = -6; s.drag = 1.4; s.spin = r.range(6, 14);
      s.life = r.range(0.8, 1.3); s.endScale = 0.8;
      this.chips.spawn(s);
    }
    const p = this.puff;
    for (let i = 0; i < Math.round(5 * strength); i++) {
      p.reset(); p.position.set(x + r.range(-0.6, 0.6), y + 0.05, z + r.range(-0.6, 0.6));
      const angle = r.range(0, Math.PI * 2), speed = r.range(0.6, 1.6) * strength;
      p.velocity.set(Math.cos(angle) * speed, r.range(0.15, 0.45), Math.sin(angle) * speed);
      p.color.setRGB(0.42, 0.36, 0.3); p.opacity = r.range(0.2, 0.32);
      p.life = r.range(1.1, 1.8); p.size = r.range(0.14, 0.24); p.endScale = 3.2; p.drag = 2.2; p.gravity = 0.04;
      this.puffs.spawn(p);
    }
  }

  /** A single ember drifting up from a flame. */
  ember(x: number, y: number, z: number, strength = 1): void {
    const r = this.random, s = this.spawn.reset();
    s.position.set(x + r.range(-0.03, 0.03), y, z + r.range(-0.03, 0.03));
    s.velocity.set(r.range(-0.15, 0.15), r.range(0.5, 1.1) * strength, r.range(-0.15, 0.15));
    s.color.setRGB(1, r.range(0.5, 0.75), 0.15); s.endColor.setRGB(0.6, 0.12, 0.02);
    s.life = r.range(0.6, 1.3); s.size = r.range(0.018, 0.032); s.endScale = 0.2; s.drag = 0.6; s.gravity = 0.25; s.spin = 4;
    this.glow.spawn(s);
  }

  /**
   * A spark thrown from a Wick's flame (fx, fy, fz) into a lantern's glass (tx, ty, tz): it arcs up over the cage and
   * drops in as it goes out, a short tail of fainter ones behind it.
   */
  kindle(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number): void {
    const r = this.random, s = this.spawn, gravity = -2.2;
    for (let i = 0; i < 4; i++) {
      const time = r.range(0.5, 0.58) + i * 0.06;
      s.reset(); s.position.set(fx + r.range(-0.02, 0.02), fy, fz + r.range(-0.02, 0.02));
      s.velocity.set((tx - fx) / time, (ty - fy - 0.5 * gravity * time * time) / time, (tz - fz) / time);
      s.color.setRGB(1, r.range(0.75, 0.9), 0.36); s.endColor.setRGB(1, 0.52, 0.12);
      s.life = time; s.size = [0.052, 0.036, 0.028, 0.022][i] * r.range(0.9, 1.1); s.endScale = 0.45; s.gravity = gravity; s.spin = 6;
      this.glow.spawn(s);
    }
  }

  /**
   * A flame stolen (the thief's opening): its light torn off in a stream of motes flying to (tx, ty, tz), the cage in
   * the thief's ribs, on a rising arc over `seconds`, with a flash of sparks and smoke where it was wrenched free.
   */
  stolen(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, seconds = 0.55): void {
    const r = this.random, s = this.spawn, gravity = -2.2;
    for (let i = 0; i < 14; i++) {
      const time = seconds * r.range(0.8, 1.12) + i * 0.032;
      const spread = r.range(-0.08, 0.08);
      s.reset(); s.position.set(fx + spread, fy + r.range(-0.02, 0.08), fz + r.range(-0.08, 0.08));
      s.velocity.set((tx - fx) / time + r.range(-0.25, 0.25), (ty - fy - 0.5 * gravity * time * time) / time + r.range(0.1, 0.45), (tz - fz) / time + r.range(-0.25, 0.25));
      s.color.setRGB(1, r.range(0.76, 0.95), r.range(0.32, 0.52)); s.endColor.setRGB(1, 0.42, 0.08);
      s.life = time; s.size = r.range(0.05, 0.09) * (i < 2 ? 1.55 : 1); s.stretch = r.range(1.6, 2.6); s.endScale = 0.45; s.gravity = gravity; s.spin = 8;
      this.glow.spawn(s);
    }
    for (let i = 0; i < 6; i++) this.spark(fx, fy + 0.04, fz, 1.6, i % 2 ? 0xffb84d : 0xfff0c4);
  }

  /**
   * A living ribbon of stolen light streaming from (fx, fy, fz) into the Snuffer's moving chest (tx, ty, tz) at progress `u` (0..1).
   */
  stolenStream(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, u: number): void {
    const r = this.random, s = this.spawn;
    const head = Math.min(0.85, u * 0.85), w = 1 - head;
    const mx = (fx + tx) * 0.5, my = Math.max(fy, ty) + 1.1, mz = (fz + tz) * 0.5;
    const sx = w * w * fx + 2 * w * head * mx + head * head * tx;
    const sy = w * w * fy + 2 * w * head * my + head * head * ty;
    const sz = w * w * fz + 2 * w * head * mz + head * head * tz;
    const rem = Math.max(0.14, (1 - head) * 0.38), gravity = -1.8;
    for (let i = 0; i < 3; i++) {
      const time = rem * r.range(0.85, 1.15);
      s.reset();
      s.position.set(sx + r.range(-0.1, 0.1), sy + r.range(-0.08, 0.1), sz + r.range(-0.1, 0.1));
      s.velocity.set((tx - s.position.x) / time, (ty - s.position.y - 0.5 * gravity * time * time) / time, (tz - s.position.z) / time);
      s.color.setRGB(1, r.range(0.78, 0.96), r.range(0.38, 0.6)); s.endColor.setRGB(1, 0.48, 0.12);
      s.life = time; s.size = r.range(0.055, 0.095) * (i === 0 ? 1.35 : 1); s.stretch = r.range(1.8, 3.0); s.endScale = 0.4; s.gravity = gravity; s.spin = 7;
      this.glow.spawn(s);
    }
  }

  /**
   * Debris sucked off the ground at (fx, fy, fz) into the Snuffer's maw at (tx, ty, tz) by its draw: it creeps along at
   * first, then is whipped up and in, quicker and quicker (a negative drag), arriving as it dies after `seconds`. Torn
   * grass, leaf flakes or crumbs of earth by the `ground`, now and then a breath of dust.
   */
  suckIn(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, ground: Ground, seconds: number): void {
    const r = this.random, s = this.spawn.reset(), lift = 2.4;
    const reach = (Math.exp(SUCK * seconds) - 1) / SUCK;
    s.position.set(fx, fy + 0.03, fz);
    s.velocity.set((tx - fx) / reach, (ty - fy - 0.03 - 0.5 * lift * seconds * seconds) / reach, (tz - fz) / reach);
    s.life = seconds; s.drag = -SUCK; s.gravity = lift; s.spin = r.range(8, 18); s.endScale = 0.5;
    // (Bigger than a footstep's: they must read from the fight's camera, metres off.)
    if (ground === 'grass') { s.tint(r.pick(GRASS_BITS), 1.6); s.size = r.range(0.026, 0.038); s.stretch = r.range(3, 4.5); }
    else if (ground === 'leaves') { s.tint(r.pick(LEAVES), 1.55); s.size = r.range(0.06, 0.09); s.stretch = 0.2; }
    else { s.tint(r.pick(DIRT), 1.6); s.size = r.range(0.03, 0.05); }
    this.chips.spawn(s);
    if (!r.chance(0.3)) return;
    const p = this.puff.reset(), dust = seconds * 1.15, far = (Math.exp(SUCK * dust) - 1) / SUCK;
    p.position.set(fx, fy + 0.05, fz);
    p.velocity.set((tx - fx) / far, (ty - fy - 0.05) / far, (tz - fz) / far);
    p.color.setRGB(0.45, 0.4, 0.34); p.opacity = r.range(0.12, 0.2);
    p.life = dust; p.size = r.range(0.16, 0.26); p.endScale = 1.6; p.drag = -SUCK; p.gravity = 0;
    this.puffs.spawn(p);
  }

  /** A spark of a Wick's flame, or of a Wick being swallowed, sucked into the maw at (tx, ty, tz) the same way. */
  suckSpark(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, seconds: number): void {
    const r = this.random, s = this.spawn.reset(), reach = (Math.exp(SUCK * seconds) - 1) / SUCK;
    s.position.set(fx + r.range(-0.04, 0.04), fy, fz + r.range(-0.04, 0.04));
    s.velocity.set((tx - s.position.x) / reach, (ty - fy) / reach, (tz - s.position.z) / reach);
    s.color.setRGB(1, r.range(0.6, 0.85), r.range(0.2, 0.36)); s.endColor.setRGB(1, 0.42, 0.08);
    s.life = seconds; s.size = r.range(0.022, 0.04); s.stretch = r.range(1.5, 2.5); s.endScale = 0.35; s.drag = -SUCK; s.spin = 7;
    this.glow.spawn(s);
  }

  /** A stolen flame slamming home into the cage in the Snuffer's ribs: a golden burst of sparks and embers. */
  absorbLight(x: number, y: number, z: number): void {
    for (let i = 0; i < 12; i++) this.spark(x, y, z, 2.2, i % 3 ? 0xffb347 : 0xfff2c6);
    for (let i = 0; i < 4; i++) this.ember(x + this.random.range(-0.2, 0.2), y - 0.1, z + this.random.range(-0.2, 0.2), 1.6);
  }

  /**
   * The Snuffer's wake in flight at (x, y, z) with velocity (vx, vz): dark billowing soot puffs and trailing golden
   * embers from the Heart Lantern in its ribs.
   */
  snufferWake(x: number, y: number, z: number, vx: number, vz: number, strength = 1, heart = 0): void {
    const r = this.random, p = this.puff.reset();
    p.position.set(x + r.range(-0.28, 0.28), y + r.range(-0.2, 0.35), z + r.range(-0.28, 0.28));
    p.velocity.set(-vx * 0.22 + r.range(-0.35, 0.35), r.range(0.15, 0.55), -vz * 0.22 + r.range(-0.35, 0.35));
    p.color.setRGB(0.14, 0.13, 0.16); p.opacity = r.range(0.18, 0.3) * Math.min(1.4, strength);
    p.life = r.range(0.9, 1.5); p.size = r.range(0.16, 0.28); p.endScale = r.range(2.8, 4.2); p.drag = 1.6; p.gravity = 0.05;
    this.puffs.spawn(p);
    if (heart > 0.2 && r.chance(0.65)) {
      const s = this.spawn.reset();
      s.position.set(x + r.range(-0.18, 0.18), y + r.range(-0.1, 0.2), z + r.range(-0.18, 0.18));
      s.velocity.set(-vx * 0.18 + r.range(-0.4, 0.4), r.range(0.25, 0.9), -vz * 0.18 + r.range(-0.4, 0.4));
      s.color.setRGB(1, r.range(0.6, 0.85), 0.22); s.endColor.setRGB(0.65, 0.14, 0.02);
      s.life = r.range(0.55, 1.1); s.size = r.range(0.028, 0.052); s.stretch = r.range(1.4, 2.2); s.endScale = 0.2; s.drag = 0.9; s.gravity = 0.15; s.spin = 5;
      this.glow.spawn(s);
    }
  }

  /** A flame put out: a puff of grey smoke and a few dying sparks. */
  snuff(x: number, y: number, z: number): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < 9; i++) {
      s.reset(); s.position.set(x + r.range(-0.05, 0.05), y + r.range(0, 0.06), z + r.range(-0.05, 0.05));
      s.velocity.set(r.range(-0.25, 0.25), r.range(0.4, 0.9), r.range(-0.25, 0.25));
      s.tint(0x2b2a30, 1); s.endColor.setRGB(0.05, 0.05, 0.06);
      s.life = r.range(0.9, 1.6); s.size = r.range(0.07, 0.13); s.endScale = 2.2; s.drag = 1.4; s.spin = 1.5; s.gravity = 0.15;
      this.smoke.spawn(s);
    }
    for (let i = 0; i < 5; i++) this.spark(x, y, z, 1.2, 0x9a3a10);
  }

  /** A Wick catching fire again. */
  relight(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) this.spark(x, y, z, 1.8, i % 3 ? 0xffb347 : 0xfff1c2);
  }

  /** Clinging to the Gloam: a shower of sparks. */
  burn(x: number, y: number, z: number): void { for (let i = 0; i < 3; i++) this.spark(x, y, z, 1.5, i ? 0xff7a1f : 0xffd36b); }

  /** A pumpkin swallowed by the Hearth: orange chips and a burst of light. */
  deliver(x: number, y: number, z: number): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < 18; i++) {
      s.reset(); s.position.set(x + r.range(-0.3, 0.3), y + r.range(0, 0.3), z + r.range(-0.3, 0.3));
      const angle = r.range(0, Math.PI * 2), speed = r.range(1.5, 3.5);
      s.velocity.set(Math.cos(angle) * speed, r.range(2.5, 5), Math.sin(angle) * speed);
      s.tint([0xc6213c,0xffd575,0x279b82,0xfff5dc][i%4], 0.9); s.life = r.range(.82,1.4); s.size = r.range(.035,.078); s.endScale = .18;
      s.gravity = -6.5; s.spin = 11; s.drag = 1.35;
      this.chips.spawn(s);
    }
    for (let i = 0; i < 26; i++) this.spark(x, y + 0.5, z, 3.2, i % 2 ? 0xffc35a : 0xc9eeff);
  }

  /** Leaves torn loose by a gust, streaming across the view around (x, z) toward (dirX, dirZ). */
  leaves(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < 42; i++) {
      s.reset();
      // Start upwind of the view so they cross it.
      const across = r.range(-14, 14), back = r.range(10, 18);
      s.position.set(x - dirX * back - dirZ * across, y + r.range(0.3, 4), z - dirZ * back + dirX * across);
      const speed = r.range(9, 15);
      s.velocity.set(dirX * speed, r.range(-0.5, 1.2), dirZ * speed);
      s.tint(r.pick(LEAVES), r.range(0.35, 0.6));
      s.life = r.range(1.8, 2.6); s.size = r.range(0.06, 0.11); s.stretch = 0.2; s.endScale = 0.8; s.spin = r.range(6, 14); s.gravity = -0.6; s.drag = 0.2;
      this.chips.spawn(s);
    }
  }

  /** Black feathers knocked loose (a crow struck, or labouring with its catch): a few, tumbling slowly down. */
  feathers(x: number, y: number, z: number, count = 7): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < count; i++) {
      s.reset();
      s.position.set(x + r.range(-0.2, 0.2), y + r.range(-0.1, 0.2), z + r.range(-0.2, 0.2));
      s.velocity.set(r.range(-1.6, 1.6), r.range(0.2, 1.6), r.range(-1.6, 1.6));
      s.tint(r.pick(FEATHERS), r.range(0.8, 1));
      s.life = r.range(1.6, 2.4); s.size = r.range(0.07, 0.11); s.stretch = 0.35; s.endScale = 0.9; s.spin = r.range(4, 9); s.gravity = -0.9; s.drag = 1.4;
      this.chips.spawn(s);
    }
  }

  /** A splash and a ring of droplets. */
  splash(x: number, y: number, z: number): void {
    const r = this.random, s = this.spawn;
    for (let i = 0; i < 14; i++) {
      s.reset(); s.position.set(x, y + 0.05, z);
      const angle = r.range(0, Math.PI * 2), speed = r.range(0.8, 2.2);
      s.velocity.set(Math.cos(angle) * speed, r.range(1.5, 3.2), Math.sin(angle) * speed);
      s.tint(0x2a3b52, 0.9); s.life = r.range(0.4, 0.7); s.size = r.range(0.03, 0.06); s.endScale = 0.4; s.gravity = -12; s.spin = 3;
      this.chips.spawn(s);
    }
  }

  /** A lantern (or the beacon) catching: a burst of sparks climbing out of it. */
  flare(x: number, y: number, z: number, big: boolean): void {
    for (let i = 0; i < (big ? 90 : 26); i++) this.spark(x, y, z, big ? 5 : 2.4, i % 3 ? 0xffc35a : 0xfff1c2);
    if (big) for (let i = 0; i < 30; i++) this.ember(x + this.random.range(-1, 1), y, z + this.random.range(-1, 1), 3);
  }

  /** A new Wick hopping out of the Hearth's mouth. */
  hatch(x: number, y: number, z: number): void { for (let i = 0; i < 8; i++) this.spark(x, y, z, 1.6, i % 2 ? 0xffc35a : 0xfff1c2); }

  /** Dust and smoke puffs thrown up by the Gloam's steps, lunges, and attacks. */
  dust(x: number, y: number, z: number, strength: number): void {
    const r = this.random, p = this.puff, s = this.spawn;
    const puffCount = Math.max(3, Math.round(4 + strength * 3.5));
    for (let i = 0; i < puffCount; i++) {
      const a = (i / puffCount) * Math.PI * 2 + r.range(-0.35, 0.35);
      const dist = r.range(0.08, 0.38) * Math.min(1.6, 0.6 + strength * 0.45);
      const speed = r.range(0.55, 1.35) * strength;
      p.reset();
      p.position.set(x + Math.cos(a) * dist, y + r.range(0.05, 0.16), z + Math.sin(a) * dist);
      p.velocity.set(Math.cos(a) * speed, r.range(0.22, 0.65) * Math.min(1.8, 0.7 + strength * 0.4), Math.sin(a) * speed);
      if (i % 2) p.color.setRGB(0.48, 0.42, 0.35); else p.color.setRGB(0.38, 0.33, 0.28);
      p.opacity = r.range(0.24, 0.38) * Math.min(1.3, 0.65 + strength * 0.35);
      p.life = r.range(0.6, 1.05); p.size = r.range(0.11, 0.2) * Math.min(1.5, 0.75 + strength * 0.3);
      p.endScale = r.range(2.4, 3.2); p.gravity = 0.04; p.drag = 2.6;
      this.puffs.spawn(p);
    }
    const smokeCount = Math.max(2, Math.round(2 + strength * 2));
    for (let i = 0; i < smokeCount; i++) {
      s.reset(); s.position.set(x + r.range(-0.38, 0.38), y + 0.08, z + r.range(-0.38, 0.38));
      s.velocity.set(r.range(-0.75, 0.75), r.range(0.25, 0.7), r.range(-0.75, 0.75)).multiplyScalar(strength);
      s.tint(i % 2 ? 0x5c5248 : 0x433b34, 0.3); s.endColor.setRGB(0.16, 0.14, 0.12);
      s.life = r.range(0.65, 1.15); s.size = r.range(0.13, 0.24); s.endScale = 2.4; s.drag = 2.2; s.spin = 1.4;
      this.smoke.spawn(s);
    }
    if (strength > 0.75) {
      const chips = Math.min(8, Math.round(strength * 3));
      for (let i = 0; i < chips; i++) {
        const a = r.range(0, Math.PI * 2), sp = r.range(0.9, 2.2) * Math.min(1.8, strength * 0.75);
        s.reset();
        s.position.set(x + Math.cos(a) * 0.24, y + 0.06, z + Math.sin(a) * 0.24);
        s.velocity.set(Math.cos(a) * sp, r.range(1.1, 2.5), Math.sin(a) * sp);
        s.tint(i % 3 === 0 ? 0x6b533b : i % 3 === 1 ? 0x4f6036 : 0x82694d, 0.2); s.endColor.copy(s.color).multiplyScalar(0.5);
        s.life = r.range(0.32, 0.6); s.size = r.range(0.03, 0.058); s.endScale = 0.5; s.gravity = -9.5; s.drag = 1.2; s.spin = 11;
        this.chips.spawn(s);
      }
    }
  }

  /** A single spider leg pricking into the earth: a crisp little puff of dust and soil at the foot's tip. */
  gloamFoot(x: number, y: number, z: number, strength: number): void {
    const r = this.random, p = this.puff, s = this.spawn;
    const count = strength > 0.65 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const a = r.range(0, Math.PI * 2), sp = r.range(0.25, 0.75) * (0.5 + strength * 0.7);
      p.reset();
      p.position.set(x + r.range(-0.08, 0.08), y + 0.04, z + r.range(-0.08, 0.08));
      p.velocity.set(Math.cos(a) * sp, r.range(0.14, 0.38) * (0.6 + strength * 0.5), Math.sin(a) * sp);
      if (i % 2) p.color.setRGB(0.45, 0.39, 0.32); else p.color.setRGB(0.36, 0.31, 0.26);
      p.opacity = r.range(0.2, 0.32) * (0.6 + strength * 0.4);
      p.life = r.range(0.42, 0.75); p.size = r.range(0.065, 0.115) * (0.75 + strength * 0.35);
      p.endScale = r.range(2.2, 2.9); p.gravity = 0.03; p.drag = 2.8;
      this.puffs.spawn(p);
    }
    if (strength > 0.55) {
      s.reset();
      s.position.set(x, y + 0.04, z);
      s.velocity.set(r.range(-0.9, 0.9), r.range(0.9, 1.8) * strength, r.range(-0.9, 0.9));
      s.tint(0x6e563d, 0.2); s.endColor.copy(s.color).multiplyScalar(0.5);
      s.life = r.range(0.25, 0.45); s.size = r.range(0.025, 0.045); s.endScale = 0.5; s.gravity = -9.5; s.drag = 1.1; s.spin = 10;
      this.chips.spawn(s);
    }
  }

  /**
   * Heavy spider impact (pounce smash-down, wall crash, or phase roar): a radial shockwave ring of billowing smoke puffs,
   * a central rising dust plume, and flying clods of earth and leaves.
   */
  gloamSmash(x: number, y: number, z: number, strength = 1): void {
    const r = this.random, p = this.puff, s = this.spawn;
    const ringCount = Math.round(16 + strength * 8);
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + r.range(-0.14, 0.14);
      const speed = r.range(2.0, 4.2) * (0.7 + strength * 0.4);
      const rad = r.range(0.35, 0.95);
      p.reset();
      p.position.set(x + Math.cos(a) * rad, y + r.range(0.05, 0.18), z + Math.sin(a) * rad);
      p.velocity.set(Math.cos(a) * speed, r.range(0.25, 0.85) * strength, Math.sin(a) * speed);
      if (i % 2) p.color.setRGB(0.52, 0.45, 0.38); else p.color.setRGB(0.41, 0.36, 0.3);
      p.opacity = r.range(0.28, 0.45) * Math.min(1.3, 0.75 + strength * 0.25);
      p.life = r.range(0.7, 1.25); p.size = r.range(0.14, 0.26) * (0.8 + strength * 0.25);
      p.endScale = r.range(2.6, 3.5); p.gravity = 0.05; p.drag = 2.7;
      this.puffs.spawn(p);
    }
    const plumeCount = Math.round(8 + strength * 4);
    for (let i = 0; i < plumeCount; i++) {
      const a = r.range(0, Math.PI * 2), sp = r.range(0.5, 1.8) * strength;
      s.reset();
      s.position.set(x + Math.cos(a) * 0.45, y + r.range(0.1, 0.35), z + Math.sin(a) * 0.45);
      s.velocity.set(Math.cos(a) * sp, r.range(0.8, 2.0) * strength, Math.sin(a) * sp);
      s.tint(i % 2 ? 0x685d52 : 0x4d443c, 0.25); s.endColor.setRGB(0.18, 0.16, 0.14);
      s.life = r.range(0.75, 1.35); s.size = r.range(0.2, 0.34); s.endScale = 2.5; s.gravity = -0.25; s.drag = 2.1; s.spin = 1.6;
      this.smoke.spawn(s);
    }
    const chipCount = Math.round(12 + strength * 6);
    for (let i = 0; i < chipCount; i++) {
      const a = r.range(0, Math.PI * 2), sp = r.range(1.6, 3.8) * (0.75 + strength * 0.3);
      s.reset();
      s.position.set(x + Math.cos(a) * 0.4, y + 0.08, z + Math.sin(a) * 0.4);
      s.velocity.set(Math.cos(a) * sp, r.range(1.8, 3.8) * (0.8 + strength * 0.25), Math.sin(a) * sp);
      s.tint(i % 3 === 0 ? 0x73593f : i % 3 === 1 ? 0x526438 : 0x8a7052, 0.2); s.endColor.copy(s.color).multiplyScalar(0.5);
      s.life = r.range(0.4, 0.78); s.size = r.range(0.036, 0.068); s.endScale = 0.45; s.gravity = -9.8; s.drag = 1.1; s.spin = 12;
      this.chips.spawn(s);
    }
  }

  /** The last of a flame, lifted into the dark. */
  taken(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) this.spark(x, y, z, 1.4, i % 2 ? 0xff6a1a : 0x7a2a0a);
    this.snuff(x, y, z);
  }

  private spark(x: number, y: number, z: number, speed: number, color: number): void {
    const r = this.random, s = this.spawn.reset();
    s.position.set(x, y, z);
    const angle = r.range(0, Math.PI * 2), up = r.range(0.3, 1);
    s.velocity.set(Math.cos(angle) * speed * (1 - up * 0.5), up * speed * 1.2, Math.sin(angle) * speed * (1 - up * 0.5));
    s.tint(color, 1); s.endColor.setRGB(0.5, 0.08, 0.01);
    s.life = r.range(0.35, 0.8); s.size = r.range(0.02, 0.045); s.endScale = 0.1; s.gravity = -3; s.drag = 1.2; s.spin = 10;
    this.glow.spawn(s);
  }

  /** Every particle gone at once. */
  clear(): void { this.glow.clear(); this.smoke.clear(); this.chips.clear(); this.puffs.clear(); }

  dispose(): void { this.glow.dispose(); this.smoke.dispose(); this.chips.dispose(); this.puffs.dispose(); }
}
