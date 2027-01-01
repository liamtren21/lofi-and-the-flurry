import type * as THREE from 'three';
import { HaloPool } from '../render/halo-pool.js';


import type { ForestMap, Point } from '../world/forest-map.js';
import { splatAt, type LightSplat } from '../light/light-field.js';
import type { Bramble, Brambles } from '../items/brambles.js';
import { alongLine } from '../items/briars.js';
import { THORN_WALLS, WITHER, wallStands, type ThornWall } from '../world/thornwood.js';
import { Random } from '../util/random.js';

// Use the simulation clock for both the hedge and the moving sparkle fronts.
const FIRE = { knot:{spots:48}, ring:{spots:56}, wall:{spacing:.36}, light:{height:1.1,radius:5,intensity:.94} };
interface Spot { x: number; z: number; base: number; seed: number; order: number; along: number }
interface Site { barrier: Bramble; ring: boolean; spots: Spot[]; x: number; z: number }
interface Front { wall: ThornWall; spots: Spot[]; length: number; origin: Map<number, number> }

export class ThornFire {
  private readonly stars: HaloPool;
  private readonly sites: Site[] = [];
  private readonly fronts: Front[] = [];
  private lights = 0;

  constructor(parent: THREE.Object3D, private readonly map: ForestMap, brambles: Brambles) {
    this.stars = new HaloPool('Solstice stars', 768, parent, true);
    const random = new Random(5113);
    for (const barrier of brambles.list) {
      const plan = barrier.plan, ring = !barrier.gate, spots: Spot[] = [];
      const count = ring ? FIRE.ring.spots : FIRE.knot.spots;
      for (let i = 0; i < count; i++) {
        let x: number, z: number, base: number;
        if (ring) {
          // Round the ring's hedge, low in it.
          const angle = random.range(0, Math.PI * 2), r = plan.r + random.range(-0.35, 0.3);
          x = plan.x + Math.sin(angle) * r; z = plan.z + Math.cos(angle) * r; base = random.range(0.05, 0.45);
        } else {
          // Over the knot's mound, among its canes (it stands taller in the middle).
          const angle = random.range(0, Math.PI * 2), out = Math.sqrt(random.next()) * plan.r * 0.9;
          x = plan.x + Math.sin(angle) * out; z = plan.z + Math.cos(angle) * out;
          base = (2.6 - out / plan.r * 1.3) * random.range(0.04, 0.4);
        }
        // It catches first where the crew works it (the work site) and spreads from there.
        const order = Math.hypot(x - barrier.x, z - barrier.z) / (plan.r * 2.2);
        spots.push({ x, z, base, seed: random.next(), order, along: 0 });
      }
      spots.sort((a, b) => a.order - b.order);
      this.sites.push({ barrier, ring, spots, x: plan.x, z: plan.z });
    }
    for (const wall of THORN_WALLS) {
      const spots: Spot[] = [], points = wall.points;
      let run = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
        for (let d = i === 1 ? 0 : FIRE.wall.spacing * random.range(0.6, 1); d < length; d += FIRE.wall.spacing * random.range(0.8, 1.2)) {
          const side = random.range(-0.5, 0.5), x = a.x + ux * d - uz * side, z = a.z + uz * d + ux * side;
          if (map.inRiver(x, z, -0.55)) continue;
          spots.push({ x, z, base: random.range(0.05, 0.75), seed: random.next(), order: 0, along: run + d });
        }
        run += length;
      }
      this.fronts.push({ wall, spots, length: run, origin: new Map() });
    }
  }

  update(brambles:Brambles, time:number, lights:LightSplat[]):number {
    this.stars.begin();
    this.lights=0;
    for(const site of this.sites){
      const gate=site.barrier, t=gate.clearTime;
      if(!gate.cleared && (!gate.afire || gate.progress<=0)) continue;
      if(gate.cleared && t>=2.15) continue;
      const intensity=gate.cleared ? Math.min(1,(2.15-t)*.85) : gate.progress;
      this.light(site.x,site.z,intensity,lights);
      for(const spot of site.spots){
        const seed=spot.seed;
        if(!gate.cleared){
          if(spot.order>gate.progress+.1) continue;
          const phase=(time*.67+seed)%1;
          this.spark(spot.x,spot.z,spot.base+phase*1.92,Math.sin(Math.PI*phase)*.19,seed);
          continue;
        }
        const phase=(t-seed*.46)/1.68;
        if(phase<=0 || phase>=1) continue;
        const angle=seed*39+phase*1.1;
        const r=phase*(1+seed);
        const h=spot.base+.36+phase*(4.8+seed)-phase*phase*3.6;
        this.spark(spot.x+Math.sin(angle)*r,spot.z+Math.cos(angle)*r,h,Math.sin(phase*Math.PI)*(.16+.18*seed),seed);
      }
    }
    for(const front of this.fronts){
      if(wallStands(front.wall,brambles.zoneOpen)) continue;
      let opener:Bramble|undefined;
      for(const lane of front.wall.between){
        const g=lane==='garden'?undefined:brambles.gate(lane);
        if(g?.cleared && (!opener || g.clearTime<opener.clearTime)) opener=g;
      }
      if(!opener || opener.clearTime>front.length/WITHER.speed+2) continue;
      let origin=front.origin.get(opener.id);
      if(origin===undefined){
        origin=alongLine(front.wall.points,opener.plan.x,opener.plan.z);
        front.origin.set(opener.id,origin);
      }
      for(const spot of front.spots){
        const phase=(opener.clearTime-Math.abs(spot.along-origin)/WITHER.speed)/1.8;
        if(phase<=0 || phase>=1) continue;
        this.spark(spot.x+.38*Math.sin(spot.seed*39+phase*4),spot.z,spot.base+1.7+phase*1.6-spot.seed*1.2,.21*Math.sin(phase*Math.PI),spot.seed);
      }
      for(const side of [-1,1]){
        const d=origin+side*opener.clearTime*WITHER.speed;
        if(d<0 || d>front.length) continue;
        const at=pointAlong(front.wall.points,d);
        this.light(at.x,at.z,.64,lights);
      }
    }
    this.stars.end();
    return this.lights;
  }

  private spark(x:number,z:number,h:number,size:number,seed:number):void {
    if(size<.012) return;
    const cold=seed<.46;
    this.stars.add(x,this.map.ground(x,z)+h,z,size,cold ? .55:1.7,cold ? .93:.89,cold?1.45:.21);
  }

  private light(x: number, z: number, level: number, lights: LightSplat[]): void {
    if (level < 0.03) return;
    const light = splatAt(lights, this.lights);
    light.x = x; light.z = z; light.y = FIRE.light.height; light.radius = FIRE.light.radius * (0.6 + level * 0.4); light.intensity = FIRE.light.intensity * level;
    this.lights++;
  }

  dispose():void { this.stars.dispose(); }
}

function pointAlong(points: readonly Point[], along: number): Point {
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    if (along <= run + length) { const t = (along - run) / length; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; }
    run += length;
  }
  return points[points.length - 1];
}
