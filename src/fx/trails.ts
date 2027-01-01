import * as THREE from 'three';
import type { Effects, Ground } from './effects.js';
import type { NightWorld } from '../game/night-world.js';
import type { CrewView } from '../crew/crew-view.js';
import type { Wick } from '../crew/wick.js';
import type { ForestMap } from '../world/forest-map.js';
import { kindleBeat } from '../crew/wick-life.js';
import { LANTERN_HANG, postYaw } from '../items/lantern-hang.js';
import { STEP } from '../config.js';
import { angleDelta, hypot2 } from '../util/math.js';
import { keeperFootfall } from '../keeper/keeper.js';
import { grassAt, type GrassMap } from '../world/grass-field.js';

/** Puffs per second at most, across the whole crew: a crowd should breathe, not fog the screen. */
const WISPS = 9;
const PATTERS = 7;

/**
 * The small life of moving things: dust kicked up by the Keeper's footfalls (and a bloom when stopping short or
 * wheeling round), tiny puffs under hurrying Wicks, thin smoke curling off the flames and trailing behind a Wick on
 * the run, a lingering curl from a wick just snuffed, sparks streaming off a Wick in flight, and the crew's work:
 * debris scuffed up round a pumpkin pushed along, sparks thrown up into a lantern, embers where thorns burn.
 */
export class Trails {
  private footfall = 0;
  private lastSpeed = 0;
  private lastHeading = 0;
  private skidCooldown = 0;
  private wisps = 0;
  private patters = 0;
  private readonly point = new THREE.Vector3();

  /** `grass`: where the grass grows (what a pushed pumpkin tears up). */
  constructor(private readonly effects: Effects, private readonly grass: GrassMap | null = null) {}

  /** `time`: the presentation clock the crew's poses keep (a kindling Wick throws its spark on its own beat). */
  update(dt: number, sim: NightWorld, crew: CrewView | null, alpha: number, time: number): void {
    if (dt <= 0) return;
    this.keeper(dt, sim, alpha);
    this.crew(dt, sim, crew);
    this.jobs(dt, sim, crew, time);
  }

  private keeper(dt: number, sim: NightWorld, alpha: number): void {
    const keeper = sim.keeper, map = sim.map, speed = keeper.speed;
    const x = keeper.px + (keeper.x - keeper.px) * alpha, z = keeper.pz + (keeper.z - keeper.pz) * alpha;
    const index = keeperFootfall(keeper.stride);
    if (index !== this.footfall) {
      const planted = index > this.footfall;
      this.footfall = index;
      if (planted && speed > 0.6 && !sim.wading) {
        const side = index % 2 ? 0.12 : -0.12, cos = Math.cos(keeper.heading), sin = Math.sin(keeper.heading);
        const fx = x + side * cos + 0.06 * sin, fz = z - side * sin + 0.06 * cos;
        this.effects.footstep(fx, map.ground(fx, fz), fz, Math.min(1, Math.max(0.35, speed / 4.2)), keeper.vx / speed, keeper.vz / speed);
      }
    }
    // Stopping short, or wheeling round at speed: a wider bloom of dust.
    this.skidCooldown -= dt;
    let turn = keeper.heading - this.lastHeading;
    turn = Math.abs(angleDelta(0, turn)) / dt;
    const braking = (this.lastSpeed - speed) / dt;
    if (this.skidCooldown <= 0 && !sim.wading && ((this.lastSpeed > 3 && braking > 14) || (speed > 2.6 && turn > 7))) {
      this.skidCooldown = 0.45;
      const dirX = speed > 0.1 ? keeper.vx / speed : 0, dirZ = speed > 0.1 ? keeper.vz / speed : 0;
      this.effects.skid(x, map.ground(x, z), z, dirX, dirZ);
    }
    this.lastSpeed = speed; this.lastHeading = keeper.heading;
  }

  private crew(dt: number, sim: NightWorld, view: CrewView | null): void {
    const wicks = sim.crew.wicks, map = sim.map, effects = this.effects;
    if (!wicks.length) return;
    // Smoke off the flames: a few wisps a second, more from Wicks on the run, leaning back from where they go.
    this.wisps += dt * Math.min(WISPS, wicks.length * 0.3);
    while (this.wisps >= 1) {
      this.wisps -= 1;
      const wick = wicks[Math.floor(Math.random() * wicks.length)];
      if (!wick.lit || wick.flame < 0.6 || wick.state === 'flight') continue;
      const speed = wickSpeed(wick), flame = this.flame(wick, view, map);
      effects.wisp(flame.x, flame.y + 0.16, flame.z, speed > 1.5 ? 1.3 : 1, wick.vx, wick.vz);
    }
    // Tiny puffs under Wicks hurrying along.
    let moving = 0;
    for (const wick of wicks) if (!wick.lift && (wickSpeed(wick)) > 1.6) moving++;
    this.patters += dt * Math.min(PATTERS, moving * 0.45);
    while (this.patters >= 1) {
      this.patters -= 1;
      const wick = wicks[Math.floor(Math.random() * wicks.length)];
      if (wick.lift > 0.01 || (wickSpeed(wick)) < 1.6) continue;
      effects.patter(wick.x, map.ground(wick.x, wick.z), wick.z, 0.6);
    }
    for (const wick of wicks) {
      // A wick just snuffed keeps smoking for a few seconds, thinner as it cools.
      if (wick.state === 'snuffed' && wick.stateTime < 3.5 && Math.random() < dt * 9) {
        const cool = 1 - wick.stateTime / 3.5;
        effects.wisp(wick.x, map.ground(wick.x, wick.z) + 0.28, wick.z, 0.8 + cool * 1.4);
      }
    }
  }

  /**
   * The crew at work: debris a pushed pumpkin ploughs up off its front and flanks, and its pushers' feet scrabble up
   * (torn grass, leaf flakes or earth, by what is underfoot: `ground`); a spark each kindling Wick throws up into the
   * lantern's glass when its turn comes round (`kindleBeat`, the beat its pose bounces on); and embers and a breath of
   * smoke where Wicks burn back the thorns.
   */
  private jobs(dt: number, sim: NightWorld, view: CrewView | null, time: number): void {
    const map = sim.map, effects = this.effects;
    for (const pumpkin of sim.pumpkins.list) {
      if (pumpkin.state !== 'carried') continue;
      const speed = hypot2(pumpkin.x - pumpkin.px, pumpkin.z - pumpkin.pz) / STEP, r = pumpkin.radius;
      if (speed < 0.3 || Math.random() > dt * speed * (4 + r * 8)) continue;
      // Out from its middle, somewhere round its front and flanks, where it meets the ground.
      const turn = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 1.3), c = Math.cos(turn), s = Math.sin(turn);
      const fx = Math.sin(pumpkin.course), fz = Math.cos(pumpkin.course), ox = fx * c + fz * s, oz = fz * c - fx * s;
      const x = pumpkin.x + ox * r * 0.75, z = pumpkin.z + oz * r * 0.75;
      effects.scuff(x, map.ground(x, z), z, ox, oz, this.ground(map, x, z), 0.5 + r * 0.6);
    }
    for (const wick of sim.crew.wicks) {
      if (wick.state === 'carry' && wick.attached && wick.pumpkin >= 0) {
        // Scrabbling for a grip while it will not budge, and now and then on the move.
        if (Math.random() > dt * ((wickSpeed(wick)) < 0.2 ? 3 : 1.2)) continue;
        const bx = -Math.sin(wick.heading), bz = -Math.cos(wick.heading), x = wick.x + bx * 0.1, z = wick.z + bz * 0.1;
        effects.scuff(x, map.ground(x, z), z, bx, bz, this.ground(map, x, z), 0.3);
        continue;
      }
      if (!wick.attached || !wick.lit) continue;
      if (wick.state === 'kindle') {
        if (kindleBeat(wick, time) >= kindleBeat(wick, time - dt)) continue;
        const lantern = sim.lanterns.byId(wick.lantern);
        if (!lantern) continue;
        // Into the trail lantern's cage, where its flame will burn; into the beacon's bowl.
        const ground = map.ground(lantern.x, lantern.z), yaw = lantern.beacon ? 0 : postYaw(lantern.id), out = lantern.beacon ? 0 : LANTERN_HANG.out;
        const flame = this.flame(wick, view, map);
        effects.kindle(flame.x, flame.y + 0.04, flame.z, lantern.x + Math.sin(yaw) * out, ground + (lantern.beacon ? 2.4 : LANTERN_HANG.flame), lantern.z + Math.cos(yaw) * out);
      } else if (wick.state === 'clear' && Math.random() < dt * 4) {
        const flame = this.flame(wick, view, map), x = flame.x + Math.sin(wick.heading) * 0.12, z = flame.z + Math.cos(wick.heading) * 0.12;
        effects.ember(x, flame.y, z, 0.8);
        if (Math.random() < 0.5) effects.wisp(x, flame.y + 0.05, z, 1.4);
      }
    }
  }

  /** The tip of a Wick's flame (as drawn, when the crew is drawn). */
  private flame(wick: Wick, view: CrewView | null, map: ForestMap): THREE.Vector3 {
    if (view) return view.flamePoint(wick, this.point);
    return this.point.set(wick.x, map.ground(wick.x, wick.z) + wick.lift + 0.55, wick.z);
  }

  /** What is underfoot at (x, z), for the debris it throws up: a trail's bare earth, fallen leaves, grass, or soil. */
  private ground(map: ForestMap, x: number, z: number): Ground {
    if (map.trailDistance(x, z) < 0.15) return 'dirt';
    const grass = this.grass ? grassAt(this.grass, x, z) : 0;
    if (map.leafLitter(x, z) * (1 - grass * 0.7) > 0.3) return 'leaves';
    return grass > 0.25 ? 'grass' : 'dirt';
  }
}

/** A Wick's speed this frame: the view's (worked out once per frame), or from its velocity before the view has seen it. */
function wickSpeed(wick: Wick): number { return wick.view?.speed ?? hypot2(wick.vx, wick.vz); }
