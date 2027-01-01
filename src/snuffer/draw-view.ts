import * as THREE from 'three';
import { SNUFFER } from '../config.js';
import { angleDelta } from '../util/math.js';
import type { SnufferBoss } from './snuffer-boss.js';
import type { Crew } from '../crew/crew.js';
import type { Wick } from '../crew/wick.js';
import type { CrewView } from '../crew/crew-view.js';
import type { Effects, Ground } from '../fx/effects.js';
import type { ForestMap } from '../world/forest-map.js';

/**
 * A second, at most: debris sucked up out of its cone (rearing back, at the end of its wind-up, and drawing, at full
 * strength), the crowd's scrabbling (shared by every Wick it has hold of) and ribbons of drawn light (shared the same
 * way: a crowd's each piled into one glowing blot over its face).
 */
const RATE = { windup: 30, draw: 90, scrabble: 24, ribbons: 30 } as const;

/**
 * The Snuffer's draw as it is seen (`SNUFFER.draw`; presentation only, the sim drags and swallows: `SnufferBoss.stepDraw`).
 * As it rears back the flames in its cone lean its way and grass, leaves and dust start to creep toward it; drawing,
 * the ground of its cone streams up into its maw, every Wick it has hold of scrabbles against it with its flame
 * stretched thin and ribbons of its light streaming in, and a Wick torn off its feet tumbles up into the maw trailing
 * sparks and vanishes in a burst at its lips (`onGulp`).
 */
export class DrawView {
  private readonly from = new THREE.Vector3();
  private readonly maw = new THREE.Vector3();
  /** Whether any flame leans its way (set until the draw lets go). */
  private leaning = false;
  /** The Wicks on their way into its maw (their ids), and those seen on their way this frame. */
  private readonly swallowing = new Set<number>();
  private readonly seen = new Set<number>();
  private clock = 0;
  /** A Wick gone into its maw (x, y, z): its gulp. */
  onGulp: ((x: number, y: number, z: number) => void) | null = null;

  constructor(private readonly crewView: CrewView, private readonly effects: Effects | null, private readonly map: ForestMap) {}

  /** Each frame; `ground` the ground's height under the Snuffer. */
  update(boss: SnufferBoss, crew: Crew, ground: number, dt: number): void {
    this.clock += dt;
    // (Nothing to show with no Snuffer about and nothing left over from its draw: it ran every frame of every hour.)
    if (this.idle(boss)) return;
    const draw = SNUFFER.draw, maw = this.maw;
    maw.y = ground + boss.maw(maw);
    this.swallowed(crew, dt);
    const on = boss.present && (boss.state === 'draw' || boss.state === 'drawWindup');
    if (!on) { this.letGo(crew); return; }
    const drawing = boss.state === 'draw';
    this.crewView.pullFlames(maw.x, maw.z, drawing ? 1 : 0.4);
    // Rearing back, the flames in its cone lean its way more and more (the telegraph: its cone on the ground is lost in
    // long grass), and flicker as if in a draught.
    const windup = drawing ? 1 : Math.min(1, boss.stateTime / draw.windup[boss.phase]);
    const strength = drawing ? Math.min(1, boss.stateTime / draw.ramp) : windup * windup * 0.3;
    this.leaning = true;
    this.debris(boss, strength, dt);
    let held = 0, gripped = 0;
    for (const wick of crew.wicks) { if (wick.lit && wick.drawn >= 0.04) held++; if (wick.lit && wick.gripped > 0.05) gripped++; }
    for (const wick of crew.wicks) {
      if (!wick.lit || wick.swallowed) continue;
      if (wick.view) wick.view.pulled = this.inCone(boss, wick.x, wick.z) ? windup * (0.75 + Math.sin(this.clock * 31 + wick.seed * 40) * 0.25) : 0;
      if (wick.gripped > 0.05) this.scrabble(wick, gripped, dt);
      if (wick.drawn < 0.04) continue;
      // (More from a flame drawn thinner; the glow pool is shared with every other effect.)
      if (Math.random() > dt * RATE.ribbons * (0.4 + wick.drawn) / held) continue;
      this.crewView.flamePoint(wick, this.from);
      this.effects?.stolenStream(this.from.x, this.from.y, this.from.z, maw.x, maw.y, maw.z, 0.1 + wick.drawn * 0.5);
    }
  }

  /** The ground of its cone sucked up into its maw: grass, leaves and earth, a breath of dust. */
  private debris(boss: SnufferBoss, strength: number, dt: number): void {
    const effects = this.effects, draw = SNUFFER.draw, maw = this.maw;
    if (!effects || strength <= 0) return;
    let count = (boss.state === 'draw' ? RATE.draw : RATE.windup) * strength * dt;
    for (; count > 0; count--) {
      if (count < 1 && Math.random() > count) break;
      // Thicker toward the heart of its cone and nearer it, as its pull is.
      const off = (Math.random() + Math.random() - 1) * draw.cone, reach = 2.4 + (draw.range * 0.85 - 2.4) * Math.random() ** 1.4;
      const angle = boss.drawHeading + off, x = boss.x + Math.sin(angle) * reach, z = boss.z + Math.cos(angle) * reach;
      const roll = Math.random(), ground: Ground = roll < 0.55 ? 'grass' : roll < 0.85 ? 'leaves' : 'dirt';
      effects.suckIn(x, this.map.ground(x, z), z, maw.x, maw.y, maw.z, ground, 0.55 + reach * 0.07 + Math.random() * 0.25);
    }
  }

  /** A Wick it has hold of digging its heels in (one of `gripped`): torn grass and dust kicked out from under it toward the maw. */
  private scrabble(wick: Wick, gripped: number, dt: number): void {
    if (!this.effects || Math.random() > dt * RATE.scrabble * (0.4 + wick.gripped) / gripped) return;
    const dx = this.maw.x - wick.x, dz = this.maw.z - wick.z, length = Math.sqrt(dx * dx + dz * dz) || 1;
    this.effects.scuff(wick.x, this.map.ground(wick.x, wick.z), wick.z, dx / length, dz / length, Math.random() < 0.6 ? 'grass' : 'dirt', 0.3 + wick.gripped * 0.4);
  }

  /** Wicks on their way into its maw: sparks off them sucked in after them; gone in, a burst at its lips and a gulp. */
  private idle(boss: SnufferBoss): boolean { return !boss.present && !this.leaning && !this.swallowing.size; }

  /** Its draw is over: the flames stand up straight again. */
  private letGo(crew: Crew): void {
    if (!this.leaning) return;
    this.crewView.pullFlames(0, 0, 0);
    for (const wick of crew.wicks) if (wick.view && !wick.swallowed) wick.view.pulled = 0;
    this.leaning = false;
  }

  private swallowed(crew: Crew, dt: number): void {
    const maw = this.maw, seen = this.seen;
    seen.clear();
    for (const wick of crew.wicks) {
      if (wick.state !== 'lost' || !wick.swallowed) continue;
      seen.add(wick.id);
      this.swallowing.add(wick.id);
      if (wick.view) wick.view.pulled = 1;
      if (Math.random() > dt * 30) continue;
      this.crewView.flamePoint(wick, this.from);
      this.effects?.suckSpark(this.from.x, this.from.y, this.from.z, maw.x, maw.y, maw.z, 0.18 + Math.random() * 0.12);
    }
    for (const id of this.swallowing) {
      if (seen.has(id)) continue;
      this.swallowing.delete(id);
      this.effects?.absorbLight(maw.x, maw.y, maw.z);
      this.effects?.snuff(maw.x, maw.y, maw.z);
      this.onGulp?.(maw.x, maw.y, maw.z);
    }
  }

  /** In its draw's cone and reach (the view's own look: the sim also asks whether it can see the Wick). */
  private inCone(boss: SnufferBoss, x: number, z: number): boolean {
    const draw = SNUFFER.draw, dx = x - boss.x, dz = z - boss.z;
    if (dx * dx + dz * dz > draw.range * draw.range) return false;
    return Math.abs(angleDelta(boss.drawHeading, Math.atan2(dx, dz))) < draw.cone;
  }
}
