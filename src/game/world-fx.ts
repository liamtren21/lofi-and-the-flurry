import * as THREE from 'three';
import { GLOAM, STEP } from '../config.js';
import type { NightWorld } from './night-world.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { TrampleField, Walker } from '../render/trample.js';
import { TRAMPLE } from '../render/trample.js';
import type { TrailMap } from '../render/trail-map.js';
import type { Stage } from '../cinematic/stage.js';
import type { CrewView } from '../crew/crew-view.js';
import { pummelBeat } from '../crew/wick-life.js';
import type { Effects } from '../fx/effects.js';
import type { Sfx } from '../audio/sfx.js';
import type { PropsView } from '../world/props-view.js';
import { hypot2 } from '../util/math.js';

/** What the world's small presentation reads, looked up on each call (the root builds its views over the boot). */
export interface WorldFxSources {
  readonly trample: TrampleField | null;
  readonly paths: TrailMap | null;
  readonly stage: Stage | null;
  readonly crewView: CrewView | null;
  readonly effects: Effects | null;
  readonly sfx: Sfx | null;
  readonly props: PropsView | null;
}

/** Presentation only: everyone on foot pressing the grass aside, embers off the flames, smoke from the chimneys. */
export class WorldFx {
  private readonly walkers: Walker[] = [];
  private smokeClock = 0;
  private emberBudget = 0;

  constructor(private readonly from: WorldFxSources) {}

  /**
   * Everyone on foot presses the grass and the plants aside (the trample field): the Keeper, every Wick on the ground,
   * Granny when she is out, the Gloam's planted feet, and every pumpkin the crew pushes along.
   */
  tread(sim: NightWorld, dt: number, alpha: number): void {
    const { trample, paths, stage } = this.from;
    if (!trample) return;
    const keeper = sim.keeper, kx = keeper.px + (keeper.x - keeper.px) * alpha, kz = keeper.pz + (keeper.z - keeper.pz) * alpha;
    this.walkerCount = 0;
    this.stepOn(kx, kz, TRAMPLE.keeper, keeper.vx, keeper.vz);
    for (const wick of sim.crew.wicks) {
      if (wick.lift > 0.15 || wick.state === 'taken' || wick.state === 'lost' || wick.state === 'hatch') continue;
      this.stepOn(wick.px + (wick.x - wick.px) * alpha, wick.pz + (wick.z - wick.pz) * alpha, TRAMPLE.wick, wick.vx, wick.vz);
    }
    const granny = stage?.actors.granny;
    if (granny?.shown) this.stepOn(granny.x, granny.z, TRAMPLE.granny, 0, 0);
    // A pumpkin pushed along parts the grass and lays a swath down the way it goes; one lying in the grass sits in a
    // nest of its own (the path only: nothing parts round it while it lies still).
    for (const pumpkin of sim.pumpkins.list) {
      if (pumpkin.state !== 'carried' && pumpkin.state !== 'rest') continue;
      const carried = pumpkin.state === 'carried', tread = this.pumpkinTread;
      tread.radius = carried ? pumpkin.radius * TRAMPLE.pumpkin.radius : 0; tread.tread = pumpkin.radius * TRAMPLE.pumpkin.tread;
      this.stepOn(pumpkin.px + (pumpkin.x - pumpkin.px) * alpha, pumpkin.pz + (pumpkin.z - pumpkin.pz) * alpha, tread,
        (pumpkin.x - pumpkin.px) / STEP, (pumpkin.z - pumpkin.pz) / STEP);
    }
    trample.update(dt, kx, kz, this.walkers, this.walkerCount);
    paths?.update(dt, this.walkers, this.walkerCount);
  }
  private walkerCount = 0;
  /** A pumpkin's tread (its sizes set per pumpkin). */
  private readonly pumpkinTread = { radius: 0, push: TRAMPLE.pumpkin.push, tread: 0 };

  /** One more walker on the ground this frame, going (vx, vz) metres a second. */
  private stepOn(x: number, z: number, kind: { radius: number; push: number; tread: number }, vx: number, vz: number): void {
    const walker = this.walkers[this.walkerCount++] ??= { x: 0, z: 0, radius: 0, push: 0, tread: 0, vx: 0, vz: 0 };
    walker.x = x; walker.z = z; walker.radius = kind.radius; walker.push = kind.push; walker.tread = kind.tread; walker.vx = vx; walker.vz = vz;
  }

  /**
   * A few embers drift up from the crew's flames (from where each is drawn, so those on the Gloam shed theirs up on
   * its legs and back); and every blow a Wick lands on the Gloam's back throws sparks off its flame with a crackle.
   */
  embers(dt: number, sim: NightWorld, clock: number): void {
    const { effects, crewView: view, sfx } = this.from;
    if (!effects || !view) return;
    const wicks = sim.crew.wicks, point = this.emberPoint;
    this.emberBudget += dt * Math.min(14, wicks.length * 0.3);
    while (this.emberBudget >= 1) {
      this.emberBudget -= 1;
      if (!wicks.length) break;
      const wick = wicks[Math.floor(Math.random() * wicks.length)];
      if (wick.flame < 0.5) continue;
      view.flamePoint(wick, point);
      effects.ember(point.x, point.y, point.z, wick.state === 'cling' ? 1.6 : 1);
    }
    // The blows land where the fighting pose (`WickLife.clinging`) brings a mitten down: twice a beat cycle (none while
    // it shakes: they cling on tight then).
    const back = GLOAM.climb.back;
    if (sim.gloam.shake > 0.3) return;
    for (const wick of wicks) {
      if (wick.state !== 'cling' || wick.climb < back || wick.flame < 0.5) continue;
      // (A mitten comes down where `sin(beat)` peaks or troughs: each half-turn from a quarter in.)
      const now = pummelBeat(wick, clock) - Math.PI / 2, before = pummelBeat(wick, clock - dt) - Math.PI / 2;
      if (Math.floor(now / Math.PI) === Math.floor(before / Math.PI)) continue;
      view.flamePoint(wick, point);
      effects.burn(point.x, point.y - 0.12, point.z);
      sfx?.playAt('crackle', point.x, point.z, { volume: 0.22 + Math.random() * 0.12, rate: 1.1 + Math.random() * 0.3, minGap: 0.11 });
    }
  }
  private readonly emberPoint = new THREE.Vector3();

  /** Woodsmoke from every chimney near enough to see, a puff about every 0.7 s each, leaning with the wind. */
  chimneySmoke(dt: number, sim: NightWorld, view: FollowCamera): void {
    const { effects, props } = this.from, chimneys = props?.chimneys;
    if (!effects || !chimneys) return;
    this.smokeClock += dt;
    if (this.smokeClock < 0.7) return;
    this.smokeClock -= 0.7;
    const eye = view.camera.position, drift = 0.18 + sim.weather.strength * 0.5;
    for (const chimney of chimneys) {
      if (props.homeLevel[chimney.home]<.68) continue;
      if (hypot2(chimney.x - eye.x, chimney.z - eye.z) > 55 || Math.random() < 0.3) continue;
      effects.chimney(chimney.x, chimney.y, chimney.z, sim.weather.dirX * drift, sim.weather.dirZ * drift);
    }
  }
}
