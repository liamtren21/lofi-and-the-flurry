import type { Sfx } from './sfx.js';
import type { NightWorld } from '../game/night-world.js';
import { CREW, FOOTSTEPS, KEEPER } from '../config.js';
import { keeperFootfall } from '../keeper/keeper.js';
import type { Wick } from '../crew/wick.js';
import { grassAt, type GrassMap } from '../world/grass-field.js';

export class Footsteps {
  private footfall = 0;
  private clock = 0;
  private nextPatter = 0;
  private sfxTime=0;

  constructor(private readonly sfx: Sfx, private readonly grass: GrassMap | null) {}

  update(dt: number, sim: NightWorld): void {
    this.clock += dt;
    this.keeper(sim);
    this.crew(sim);
  }

  private keeper(sim: NightWorld): void {
    const keeper = sim.keeper, index = keeperFootfall(keeper.stride);
    if (index === this.footfall) return;
    const planted = index > this.footfall, speed = keeper.speed;
    this.footfall = index;
    if (!planted || speed < 0.6 || this.sfxTime > this.clock) return;
    this.sfxTime=this.clock+.115;
    const sfx = this.sfx, map = sim.map, x = keeper.x, z = keeper.z;
    const pace = Math.min(1, Math.max(0.35, speed / (KEEPER.speed * (sim.wading ? 0.55 : 1))));
    // Left and right feet a shade apart, and no two steps quite alike.
    const rate = (index % 2 ? 1.02 : 0.98) * (0.96 + Math.random() * 0.08);
    if (sim.wading) { sfx.playAt('wade', x, z, { volume: FOOTSTEPS.wade * pace, rate }); return; }
    if (map.onBridge(x, z)) { sfx.winter('plank',keeper,FOOTSTEPS.plank*pace,rate); return; }
    if(keeper.rolling>0)return;
    const road=map.trailDistance(x,z)<0;
    sfx.winter(road?'cobble':'snow',keeper,(road ? .23 : .38)*pace,rate);
    const grass=this.grass?grassAt(this.grass,x,z):0;
    if (grass > 0.1) sfx.playAt('swish', x, z, { volume: FOOTSTEPS.grass * grass * pace, rate });
  }

  private crew(sim: NightWorld): void {
    const sfx = this.sfx, near = FOOTSTEPS.near * FOOTSTEPS.near, walk = FOOTSTEPS.walk * FOOTSTEPS.walk;
    let walking = 0, candidates = 0, heard: Wick | null = null;
    for (const wick of sim.crew.wicks) {
      // (Its last whole hop lives on the view's state for it: a footfall is a hop crossing a whole number.)
      const view = wick.view;
      if (!view) continue;
      const hop = Math.floor(wick.hop), last = view.lastHop;
      view.lastHop = hop;
      if (!view.walking || wick.lift > 0.05 || view.speed * view.speed < walk) continue;
      const dx = wick.x - sfx.listenerX, dz = wick.z - sfx.listenerZ;
      if (dx * dx + dz * dz > near) continue;
      walking++;
      // Any of this frame's footfalls is as likely as the others to be the one heard.
      if (last !== null && hop > last && hop - last < 4 && Math.random() * ++candidates < 1) heard = wick;
    }
    if (!heard || this.clock < this.nextPatter) return;
    const crowd = Math.min(1, walking / FOOTSTEPS.crowd), gap = FOOTSTEPS.gap[0] + (FOOTSTEPS.gap[1] - FOOTSTEPS.gap[0]) * crowd;
    this.nextPatter = this.clock + gap * (0.8 + Math.random() * 0.4);
    const pace = Math.min(1, Math.sqrt(heard.vx * heard.vx + heard.vz * heard.vz) / CREW.speed);
    const volume = FOOTSTEPS.patter * (0.4 + pace * 0.6) / Math.sqrt(1 + walking * FOOTSTEPS.crowdSoftening);
    const rate = (0.88 + heard.seed * 0.3) * (0.95 + Math.random() * 0.1);
    // Keep the leader's footfall clear when the group lands together.
    const surface=sim.map.onBridge(heard.x,heard.z)?'plank':sim.map.trailDistance(heard.x,heard.z)<0?'cobble':'snow';
    sfx.winter(surface,heard,volume*.55,rate*1.56,.13,0,true);
  }
}
