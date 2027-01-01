import {ValleyBeds} from './valley-beds.js';
import {Thaw} from './thaw.js';
import { LANDMARKS, TRAILS } from './forest-layout.js';
import type { Ward } from '../story/hours.js';
import { harvestFor, PATCHES } from './harvest-plan.js';
import { fbm, hash2, Random, valueNoise } from '../util/random.js';
import { alongTrail, GRADE, joinGrade, landFrom, pondHeight, PONDS, rawLand, riverHeight, RIVER_HALF, RIVER_PATH, RIVER_VALLEY, SEED, smoothGrade, smoothPath, STREAM_HALF, STREAM_PATH, streamHeight } from './terrain-height.js';
export { RIVER_HALF } from './terrain-height.js';
import { clamp, lerp, segmentDistance, smoothstep } from '../util/math.js';
import { HEARTH } from '../config.js';
import { puzzleSolids } from '../items/puzzle-plan.js';
import { PLACE_FOOTPRINTS } from './authored-places.js';
import { fieldClearance, gloamArenaClearance, levelLots, planProps, propClearance, type PropPlan, type Roof, roofHeight, ROOFS, teacupClearance, villageClearance, villageSolids } from './props.js';
import { vistaClearance } from './terrain-forms.js';
import { spreadAll, spreadZ, unspreadZ } from './stretch.js';

export interface Point { x: number; z: number }
/**
 * An obstacle's footprint; `low` (metres) marks one low enough for the Gloam to step over (a stone, a fence, a log): how
 * tall it stands; `climb`, a building the Gloam climbs over (its roof: `ForestMap.roofs`). Both still stop everyone else.
 */
export interface Circle { x: number; z: number; r: number; low?: number; climb?: boolean }
export type PumpkinSize = 0 | 1 | 2;

export interface Landmark extends Circle { id: string; name: string }
export interface Trail { id: string; points: Point[]; width: number }
export interface TreeSpot { x: number; z: number; scale: number; yaw: number; tint: number; trunk: number }
interface RockSpot { x: number; z: number; scale: number; yaw: number; squash: number }
interface MushroomSpot { x: number; z: number; scale: number }
export interface PatchPlan { id: string; name: string; x: number; z: number; radius: number; unlockNight: number; sizes: (night: number) => PumpkinSize[] }
export interface PumpkinSpawn { patch: string; x: number; z: number; size: PumpkinSize }
/**
 * An old lantern on a post (or, for `beacon`, the Hallow-fire's great brazier in the Hollow). `ward`: one of the three
 * lanterns that guard a lane of the village (see `src/story/hours.ts`).
 */
export interface LanternSpot { id: number; x: number; z: number; required: number; beacon: boolean; ward?: Ward }
/** Still water in a shallow basin: an ellipse with half axes `rx`, `rz`, turned by `yaw`; `level` is its surface. */
export interface Pond { x: number; z: number; rx: number; rz: number; yaw: number; level: number }

/** The walkable rectangle; a thicket of trees fills the band around it and beyond. (Its south end moved with `spread`.) */
export const BOUNDS = { minX: -58, maxX: 58, minZ: Math.floor(spreadZ(-62)), maxZ: 46 } as const;
/**
 * The walkable edge: an ellipse filling the rectangle (all but round; Oct 6 2026, Ricardo: "circular ideally, not a
 * square"), a dry-stone wall standing along it (`WALL_OUT` metres beyond). Placement still reads the rectangle, so the
 * woods' seeded layout did not move; only what stands on the wall's line is not grown (see `wallDistance`).
 */
export const EDGE = edge({ x: 0, z: -8, rx: 57.2, rz: 53.6 });
/** The walkable ellipse as it was authored, stretched south with the lanes (`spread`): its north end stays put. */
function edge(authored: { x: number; z: number; rx: number; rz: number }): { readonly x: number; readonly z: number; readonly rx: number; readonly rz: number } {
  const north = authored.z + authored.rz, south = spreadZ(authored.z - authored.rz);
  return { x: authored.x, z: (north + south) / 2, rx: authored.rx, rz: (north - south) / 2 };
}
export const WALL_OUT = 0.45;
/** Trees keep growing this far past the walkable edge, so the woods never end in a void. */
const APRON = 18;

/**
 * Lanterns beside the trails and at clearing edges, and how many Wicks it takes to kindle each. Three chains run out
 * from Old Jack: Well Lane north (0, 3, 4, then 9 by the river's near landing), Churchyard Lane west (1, 5, 7) and
 * Orchard Row east (2, 6, 8); each lane ends at its ward lantern. Across the river in the Hollow stands only the
 * Hallow-fire (in code still the beacon).
 */
const LANTERNS: Omit<LanternSpot, 'id'>[] = spreadAll([
  { x: 1.1, z: 14, required: 2, beacon: false },
  { x: -17, z: 10.6, required: 2, beacon: false },
  // (Moved clear of the Harvest thorns' ring, and 3 clear of the Well Lane gate's knot: Oct 10 2026, Ricardo, "some
  // lanterns are in the thorns we need to burn".)
  { x: 14.6, z: 15.6, required: 2, beacon: false },
  { x: -5.2, z: -5.2, required: 3, beacon: false },
  { x: 3.6, z: -11.5, required: 5, beacon: false, ward: 'well' },
  { x: -29.4, z: -6, required: 3, beacon: false },
  { x: 26.4, z: -10, required: 3, beacon: false },
  // The Churchyard ward inside the Moon garden's ring of thorns (it stood in the ring itself): burn them to reach it.
  { x: -31.6, z: -24.4, required: 6, beacon: false, ward: 'church' },
  { x: 25.6, z: -27.4, required: 6, beacon: false, ward: 'orchard' },
  { x: 3.4, z: -29, required: 4, beacon: false },
  { x: 2, z: -51, required: 12, beacon: true },
]);

/** A brook: a channel of water whose surface only falls downstream, crossed by a footbridge where the trail meets it. */
interface Stream {
  /** The centreline, upstream first, a little over half a metre apart. */
  points: Point[];
  /** Water level at each point. */
  levels: number[];
  /** At each point, the unit normal across the brook (to its left looking downstream: the way down it is (z, -x)). */
  across: Point[];
  /** Half the water's width. */
  half: number;
  /** The footbridge: where, which way, how long and wide, and its deck's height (walkers walk on it, the brook runs under). */
  bridge: { x: number; z: number; yaw: number; length: number; width: number; deck: number; grade: number };
}

/** A river: a brook's channel, wider and deep, with no bridge (see `RIVER_PATH`). */
export type River = Omit<Stream, 'bridge'>;

/**
 * The whole forest as plain data: ground height, trails, clearings, every tree, rock and mushroom, and where
 * pumpkins grow on each night. Built once from a fixed seed, so every visit plays the same woods.
 */
export class ForestMap {
  readonly beds=new ValleyBeds();
  readonly landmarks = LANDMARKS;
  readonly trails = TRAILS;
  readonly hearth: Landmark = LANDMARKS[0];
  readonly lair: Landmark = LANDMARKS[LANDMARKS.length - 1];
  readonly trees: TreeSpot[] = [];
  /** Every tree the seeded throw kept, drawn or not (the glowcaps grow at their roots in this order). */
  private readonly thrown: TreeSpot[] = [];
  readonly rocks: RockSpot[] = [];
  readonly mushrooms: MushroomSpot[] = [];
  /** Cottages, fences, the signpost, logs, stumps, the scarecrow and its crows (see props.ts). */
  readonly props: PropPlan;
  /** Solid circles: tree trunks, rocks, lantern posts and the Hearth itself. */
  readonly obstacles: Circle[] = [];
  /** The buildings' roofs, which the Gloam climbs over (`roofTop`, `surfaceAt`); each with its floor's height. */
  readonly roofs: readonly (Roof & { floor: number; reach: number })[];
  /**
   * The river's deep water as solid circles down its middle (built once): it holds back the Keeper, the crew and what
   * they push, like the thorns, and the Gloam wades it.
   */
  readonly deep: readonly Circle[];
  /** The thorns standing tonight (see `setThorns`); owned by the night simulation. */
  private thorns: readonly Circle[] = [];
  /** Every barrier (the deep water, then the thorns) and, per 4 m cell, the ones touching it (see `setThorns`). */
  private barrierList: readonly Circle[] = [];
  private barrierCells: number[][] = [];
  private barrierSeen = new Uint32Array(0);
  private barrierStamp = 0;
  readonly lanterns: LanternSpot[] = LANTERNS.map((spot, id) => ({ ...spot, id }));
  readonly ponds: Pond[];
  readonly stream: Stream;
  readonly river: River;
  /** The streams answer water queries as a narrow pond along their flow at the nearest point (reused, never kept). */
  private readonly streamPond: Pond = { x: 0, z: 0, rx: 2.5, rz: STREAM_HALF, yaw: 0, level: 0 };
  private readonly riverPond: Pond = { x: 0, z: 0, rx: 5, rz: RIVER_HALF, yaw: 0, level: 0 };
  private readonly streamBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private readonly riverBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  /** Coarse lookup of obstacles by 4 m cell. */
  private readonly cellSize = 4;
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: number[][];
  /** Ground heights sampled every metre over the whole forest, apron included (see `ground`). */
  readonly heightOrigin = { x: BOUNDS.minX - APRON, z: BOUNDS.minZ - APRON };
  readonly heightColumns: number;
  readonly heightRows: number;
  private readonly heights: Float32Array;
  readonly powderRelief: Float32Array;
  /** Each trail's graded height every `GRADE.step` metres along it, and its length to each corner (see `trailGrade`). */
  private grades: { corners: number[]; heights: Float32Array; length: number }[] = [];
  private readonly gradeHit = { distance: 0, height: 0 };
  private bridgeSin = 0;
  private bridgeCos = 1;

  constructor() {
    this.grades = this.buildGrades();
    // Each pond's surface sits a little under the lowest point of its rim, before the basin is carved.
    this.ponds = PONDS.map(pond => {
      let rim = Infinity;
      for (let i = 0; i < 12; i++) {
        const angle = i / 12 * Math.PI * 2, cos = Math.cos(pond.yaw), sin = Math.sin(pond.yaw);
        const lx = Math.cos(angle) * pond.rx * 1.1, lz = Math.sin(angle) * pond.rz * 1.1;
        rim = Math.min(rim, this.landHeight(pond.x + lx * cos - lz * sin, pond.z + lx * sin + lz * cos));
      }
      return { ...pond, level: rim - 0.06 };
    });
    this.stream = this.buildStream();
    this.bridgeSin = Math.sin(this.stream.bridge.yaw); this.bridgeCos = Math.cos(this.stream.bridge.yaw);
    this.river = this.buildRiver();
    this.columns = Math.ceil((BOUNDS.maxX - BOUNDS.minX + APRON * 2) / this.cellSize);
    this.rows = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ + APRON * 2) / this.cellSize);
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
    this.deep = this.deepWater();
    this.setThorns([]);
    this.heightColumns = BOUNDS.maxX - BOUNDS.minX + APRON * 2 + 1;
    this.heightRows = BOUNDS.maxZ - BOUNDS.minZ + APRON * 2 + 1;
    this.heights = new Float32Array(this.heightColumns * this.heightRows);
    for (let row = 0; row < this.heightRows; row++) for (let column = 0; column < this.heightColumns; column++) {
      this.heights[row * this.heightColumns + column] = this.height(this.heightOrigin.x + column, this.heightOrigin.z + row);
    }
    const random = new Random(SEED);
    this.addObstacle({ x: this.hearth.x, z: this.hearth.z, r: 2.7 });
    for (const lantern of this.lanterns) this.addObstacle({ x: lantern.x, z: lantern.z, r: lantern.beacon ? 1.15 : 0.2 });
    const treeStart=this.obstacles.length;
    this.plantTrees(random);
    const treeEnd=this.obstacles.length;
    this.props = planProps(this, circle => this.addObstacle(circle), random);
    const clearance = new Float32Array(this.heights.length).fill(1);
    // Meet the imported masonry with the existing continuous terrain, including the
    // surrounding grid cells used for interpolation. Feather the slope outside the walls.
    for (const p of this.props.footprints) {
      const level=this.ground(p.x,p.z), c=Math.cos(p.yaw), s=Math.sin(p.yaw);
      const reach=Math.ceil(Math.hypot(p.halfWidth,p.halfDepth)+4);
      const x=p.x-this.heightOrigin.x, z=p.z-this.heightOrigin.z;
      for(let j=Math.max(0,Math.floor(z-reach));j<=Math.min(z+reach,this.heightRows-1);j++){
        for(let i=Math.max(0,Math.floor(x-reach));i<=Math.min(x+reach,this.heightColumns-1);i++){
          const u=Math.abs((i-x)*c-(j-z)*s)-p.halfWidth;
          const v=Math.abs((i-x)*s+(j-z)*c)-p.halfDepth;
          const distance=Math.hypot(Math.max(0,u),Math.max(0,v));
          if(distance>=3.2)continue;
          const k=j*this.heightColumns+i;
          clearance[k]=Math.min(clearance[k],smoothstep(1.3,3.2,distance));
          this.heights[k]=lerp(level,this.heights[k],smoothstep(1.12,3.2,distance));
        }
      }
    }
    const rockStart=this.obstacles.length;
    this.placeRocks(random);
    const rockEnd=this.obstacles.length;
    this.placeEdge(random);
    this.placeMushrooms(random);
    // Clear procedural trunks, stones, logs and stumps from the enlarged Gloam boss arena floor after all seeded RNG calls
    // have run (preserving the woods' RNG stream), while keeping Old Jack, lanterns, authored landmarks and buildings.
    const inChannel=(x:number,z:number)=>this.beds.section(x,z)>.22;
    for(const list of [this.trees,this.rocks]){
      for(let i=list.length-1;i>=0;i--)if(inChannel(list[i].x,list[i].z))list.splice(i,1);
    }
    const kept: Circle[] = [];
    for (let i = 0; i < this.obstacles.length; i++) {
      const circle = this.obstacles[i];
      // Keep the seeded placement order, then discard invisible village trunks
      // and stones before rebuilding the collision grid. Leave map edges solid.
      const scattered = (i >= treeStart && i < treeEnd) || (i >= rockStart && i < rockEnd);
      if (scattered && (inChannel(circle.x,circle.z)||this.damLot(circle.x,circle.z)||villageClearance(circle.x, circle.z))) continue;
      const authored = i <= this.lanterns.length || circle.climb || PLACE_FOOTPRINTS.some(p => Math.hypot(p.x - circle.x, p.z - circle.z) < 0.25);
      if (authored || !gloamArenaClearance(circle.x, circle.z, -0.4)) kept.push(circle);
    }
    if (kept.length !== this.obstacles.length) {
      this.obstacles.length = 0;
      for (const cell of this.cells) cell.length = 0;
      for (const circle of kept) this.addObstacle(circle);
    }
    // The village's houses, the chapel and the lamps are solid last, so nothing placed before them moved when they
    // came into the woods (what would have stood where they stand is still placed, but not drawn: see `hidden`).
    for (const circle of villageSolids()) this.addObstacle(circle);
    for(let i=-2;i<=2;i++)this.addObstacle({x:-3.9+i*Math.cos(.25),z:-76.45-i*Math.sin(.25),r:.81});
    for(const offset of [-.34,0,.34])this.addObstacle({x:-22.19+offset,z:25.99,r:.235});
    const spill=this.beds.cuts[0].points;
    const [cx,cz]=spill[spill.length-1],[px,pz]=spill[spill.length-2];
    const heading=Math.atan2(cx-px,cz-pz);
    for(const offset of [-1,0,1])this.addObstacle({
      x:cx+offset*Math.cos(heading)+.51*Math.sin(heading),
      z:cz-offset*Math.sin(heading)+.51*Math.cos(heading),r:.84
    });
    // (And the lane puzzles' shrines and bell stones, the same way.)
    for (const circle of puzzleSolids()) this.addObstacle(circle);
    this.powderRelief = this.driftSnow(clearance);
    // A bank of windblown snow at the toe of the falls. Keep the cliff anchor at z=45.
    for(let z=41;z<45;z++)for(let x=-8;x<=8;x++){
      const edge=42.92+.43*Math.sin(x*1.71)+.29*Math.cos(x*.83);
      const depth=smoothstep(edge-1,edge+1.48,z)*(1-smoothstep(5,8,Math.abs(x)));
      const rise=depth*(.32+.31*smoothstep(.4,2.9,Math.abs(x))+.115*Math.sin(2*x+z));
      this.heights[(z-this.heightOrigin.z)*this.heightColumns+x-this.heightOrigin.x]+=rise;
    }
    // Grade the earth under the foundations before carving the water channels.
    for(const [x,z,r] of [[-6.9,-14.25,1.87],[35,-43.25,2.35],[-8.6,10.4,1.54]]){
      const base=this.ground(x,z);
      for(let i=Math.floor(x)-6;i<=x+6;i++)for(let j=Math.floor(z)-6;j<=z+6;j++){
        const d=Math.hypot(i-x,j-z);
        if(d>r+3||this.waterAt(i,j,.15))continue;
        const ix=(j-this.heightOrigin.z)*this.heightColumns+i-this.heightOrigin.x;
        this.heights[ix]=lerp(base,this.heights[ix],smoothstep(r+.48,r+3,d));
      }
    }
    this.beds.sculpt(this,this.heights,clearance);
    this.roofs = ROOFS.map(roof => ({ ...roof, floor: this.ground(roof.x, roof.z) - 0.05, reach: Math.hypot(roof.along, roof.across) }));
  }

  // Sculpt the shared height field after placement, without consuming the forest RNG.
  private driftSnow(clearance:Float32Array){
    const drift=new Float32Array(this.heights.length), cols=this.heightColumns;
    const shelter=(x:number,z:number,r:number)=>{
      const cx=x-this.heightOrigin.x+.31, cz=z-this.heightOrigin.z+.19;
      const span=Math.ceil(r+2);
      for(let j=Math.max(0,Math.floor(cz-span));j<=Math.min(this.heightRows-1,cz+span);j++)
        for(let i=Math.max(0,Math.floor(cx-span));i<=Math.min(cols-1,cx+span);i++){
          const d=Math.hypot((i-cx)*.87,j-cz), k=j*cols+i;
          drift[k]=Math.max(drift[k],.16*(1-smoothstep(r*.45,r+1.65,d)));
        }
    };
    for(const tree of this.trees)shelter(tree.x,tree.z,tree.trunk);
    for(const rock of this.rocks)shelter(rock.x,rock.z,rock.scale*.55);
    const anchors=[this.hearth,this.stream.bridge,{x:-3.9,z:-76.45},...PLACE_FOOTPRINTS];
    for(let k=0;k<drift.length;k++){
      const x=this.heightOrigin.x+k%cols,z=this.heightOrigin.z+Math.floor(k/cols);
      let weight=clearance[k]*smoothstep(1.24,3.45,this.trailDistance(x,z));
      if(weight && !this.waterAt(x,z,.36)){
        for(const a of anchors)weight=Math.min(weight,smoothstep(4.6,7,Math.hypot(x-a.x,z-a.z)));
        const warp=valueNoise(x*.16,z*.16,321);
        const wave=valueNoise((x*.8-z*.6)/7,(x*.6+z*.8)/2.9+warp*.44,322);
        drift[k]=weight*(drift[k]+.19*(.5+.5*wave)**2+.026*(1+warp));

      }else drift[k]=0;
    }
    // A small tent filter softens steep banks. Preserve every zero in the
    // clearance mask and feather the last snow sample toward bare ground.
    const raw=drift.slice();
    for(let k=0;k<raw.length;k++){
      if(!raw[k])continue;
      const left=k%cols ? raw[k-1] : raw[k], right=(k+1)%cols ? raw[k+1] : raw[k];
      const mean=(left+right+(raw[k-cols]??raw[k])+(raw[k+cols]??raw[k]))*.25;
      drift[k]=(.55*raw[k]+.45*mean)*smoothstep(0,.045,raw[k]);
      this.heights[k]+=drift[k];
    }
    return drift;
  }

  /** The top of the roof over (x, z) (absolute height), or -Infinity where no roof is. */
  roofTop(x: number, z: number): number {
    let top = -Infinity;
    for (const roof of this.roofs) {
      if (Math.abs(x - roof.x) > roof.reach || Math.abs(z - roof.z) > roof.reach) continue;
      const height = roofHeight(roof, x, z);
      if (height >= 0) top = Math.max(top, roof.floor + height);
    }
    return top;
  }

  /**
   * Moves a foothold (in place) out from under the eaves: a point outside every roof but within `gap` of one goes out
   * to `gap` from its edge (a leg coming down there would pass through the eave). With `onto` false, a point on a roof
   * goes off it the same way, over its nearest edge (a roof too high for the leg to reach). True if it moved.
   */
  offRoofs(point: { x: number; z: number }, gap: number, onto = true): boolean {
    let moved = false;
    for (const roof of this.roofs) {
      if (Math.abs(point.x - roof.x) > roof.reach + gap || Math.abs(point.z - roof.z) > roof.reach + gap) continue;
      const c = Math.cos(roof.yaw), s = Math.sin(roof.yaw), dx = point.x - roof.x, dz = point.z - roof.z;
      let lx = dx * c - dz * s, lz = dx * s + dz * c;
      const hx = roof.alongZ ? roof.across : roof.along, hz = roof.alongZ ? roof.along : roof.across;
      const ox = Math.abs(lx) - hx, oz = Math.abs(lz) - hz;
      if (ox <= 0 && oz <= 0) {
        if (onto) continue;
        if (ox > oz) lx = Math.sign(lx || 1) * (hx + gap); else lz = Math.sign(lz || 1) * (hz + gap);
      } else {
        const outX = Math.max(ox, 0), outZ = Math.max(oz, 0), out = Math.sqrt(outX * outX + outZ * outZ);
        if (out >= gap) continue;
        if (outX > 0 && outZ > 0) { lx = Math.sign(lx) * (hx + outX * gap / out); lz = Math.sign(lz) * (hz + outZ * gap / out); }
        else if (outX > 0) lx = Math.sign(lx) * (hx + gap);
        else lz = Math.sign(lz) * (hz + gap);
      }
      point.x = roof.x + lx * c + lz * s; point.z = roof.z - lx * s + lz * c;
      moved = true;
    }
    return moved;
  }

  /** What a climber stands on at (x, z): the ground, a low thing on it (a stone, a log, a rail) or a roof. */
  surfaceAt(x: number, z: number): number {
    return Math.max(this.ground(x, z) + this.lowAt(x, z), this.roofTop(x, z));
  }

  /** Inside the walkable edge (the ellipse), by `margin` metres. */
  inside(x: number, z: number, margin = 0): boolean {
    const u = (x - EDGE.x) / Math.max(1, EDGE.rx - margin), v = (z - EDGE.z) / Math.max(1, EDGE.rz - margin);
    return u * u + v * v < 1;
  }

  /** About how far (x, z) is from the line of the wall round the woods (exact on a circle; this ellipse is nearly one). */
  wallDistance(x: number, z: number): number {
    const dx = x - EDGE.x, dz = z - EDGE.z, length = Math.hypot(dx, dz) || 1, ux = dx / length, uz = dz / length;
    const reach = 1 / Math.sqrt((ux / EDGE.rx) ** 2 + (uz / EDGE.rz) ** 2);
    return Math.abs(length - reach - WALL_OUT);
  }

  /** Where a village home or the wall round the woods stands: what the seeded placement puts there is not drawn. */
  private damLot(x:number,z:number){return Math.abs(x+3.9)<3.45 && Math.abs(z+76.45)<2.55}
  private hidden(x: number, z: number, radius: number): boolean { return this.damLot(x,z) || villageClearance(x, z) || this.wallDistance(x, z) < radius + 0.55; }

  /**
   * The lowest ground under a shape set down at (x, z): a rectangle `halfWidth` by `halfDepth` turned by `yaw` (its
   * corners and edge middles), so whatever stands there can reach down to it instead of floating where the ground falls.
   */
  lowestUnder(x: number, z: number, halfWidth: number, halfDepth = halfWidth, yaw = 0): number {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    let low = this.ground(x, z);
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      const lx = u * halfWidth, lz = v * halfDepth;
      low = Math.min(low, this.ground(x + lx * cos + lz * sin, z - lx * sin + lz * cos));
    }
    return low;
  }

  /**
   * Where to set down something `halfWidth` by `halfDepth` (turned by `yaw`) at (x, z): toward the lowest ground under it
   * by `share`, so on a slope its downhill side reaches the ground, but never more than `most` metres below the ground
   * at its centre. The lowest point under a wide shape can be a cliff's foot or a brook's channel: uncapped, the big
   * teacup sank a metre and a half into its shelf.
   */
  settleUnder(x: number, z: number, halfWidth: number, halfDepth = halfWidth, yaw = 0, share = 1, most = 0.25): number {
    const centre = this.ground(x, z), low = this.lowestUnder(x, z, halfWidth, halfDepth, yaw);
    return centre - Math.min(most, (centre - low) * share);
  }

  /**
   * Ground height from the metre grid: the surface the ground mesh draws. Each cell is two triangles split along
   * alternating diagonals (see GroundView), so this follows the triangle the point is in, not a bilinear patch, which
   * would float or sink things by up to a few decimetres where the grid is twisted (the brook's banks). Cheap; use at runtime.
   */
  ground(x: number, z: number): number {
    const gx = clamp(x - this.heightOrigin.x, 0, this.heightColumns - 1.001), gz = clamp(z - this.heightOrigin.z, 0, this.heightRows - 1.001);
    const column = Math.floor(gx), row = Math.floor(gz), fx = gx - column, fz = gz - row;
    const i = row * this.heightColumns + column, h = this.heights;
    // The cell's corners: a top-left, b top-right, c bottom-left, d bottom-right.
    const a = h[i], b = h[i + 1], c = h[i + this.heightColumns], d = h[i + this.heightColumns + 1];
    const land = (row + column) & 1 ? (fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz))
      : fx >= fz ? a + (b - a) * fx + (d - b) * fz : a + (d - c) * fx + (c - a) * fz;
    // On the footbridge you stand on its deck, over the brook's channel.
    if (!this.onBridge(x,z)) return land;
    const span=this.stream.bridge;
    const ratio=((x-span.x)*this.bridgeSin+(z-span.z)*this.bridgeCos)/span.length+.5;
    const sampleIndex=Math.min(11,Math.max(0,Math.floor(ratio*12)));
    const lift=DECK[sampleIndex]+(DECK[sampleIndex+1]-DECK[sampleIndex])*(ratio*12-sampleIndex);
    return Math.max(land,span.deck+span.grade*(ratio-.5)*span.length+lift*span.length/.98);
  }

  /** Height of the metre grid at an integer sample, for building the ground mesh. */
  sample(column: number, row: number): number { return this.heights[row * this.heightColumns + column]; }

  /** Ground height: gentle rolls, flattened in clearings and along trails, dipping into pond basins. Slow; `ground` is the runtime query. */
  height(x: number, z: number): number {
    let height = this.landHeight(x, z);
    for (const lot of levelLots) {
      // A level unloading strip extends from Gunnar's door under the runners.
      const dx=x-lot.x, dz=z-lot.z-Math.min(lot.apron,Math.max(0,z-lot.z)), outer=lot.radius+3+lot.apron*.55;
      if (dx*dx+dz*dz >= outer*outer) continue;
      height=lerp(this.landHeight(lot.x,lot.z),height,smoothstep(lot.radius,outer,Math.hypot(dx,dz)));
    }
    for (const pond of this.ponds ?? []) height = pondHeight(height, pond, this.pondDistance(pond, x, z));
    // The brook's channel, the same profile across its width, under the footbridge too (`ground` stands you on its deck).
    if (this.stream) {
      const hit = this.nearestOnStream(x, z, STREAM_HALF * 1.6);
      if (hit) height = streamHeight(height, hit.level, hit.distance);
    }
    // The river: the land slopes down to its banks (a valley, not a gorge where it cuts through a rise), and its channel
    // is deep (no wading across).
    const river = this.nearestOnRiver(x, z, RIVER_VALLEY);
    if (river) height = riverHeight(height, river.level, river.distance);
    return height;
  }

  /** On the footbridge's deck (where the bank is kept whole and nobody gets wet). */
  onBridge(x: number, z: number): boolean {
    const b = this.stream?.bridge;
    if (!b) return false;
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > b.length || Math.abs(dz) > b.length) return false;
    const along = dx * this.bridgeSin + dz * this.bridgeCos, across = dx * this.bridgeCos - dz * this.bridgeSin;
    return Math.abs(along) < b.length / 2 && Math.abs(across) < b.width / 2;
  }

  /** The closest point on the brook's centreline within `reach`: where, how far, its level and its flow. Allocation free. */
  readonly thaw=new Thaw();
  shipment?:number[];
  cableReleased=false;
  wheelLoaded=true;wheelMounted=true;
  sluice?:{stopped:boolean,held:boolean,clear:boolean,beat:number};
  // Keep waterAt as the full footprint for procedural placement and navigation.
  // Actors and sound query the actual water as it returns.
  surfaceWaterAt(x:number,z:number,margin=0){
    const p=this.waterAt(x,z,margin);
    return p && (p===this.streamPond || p===this.ponds[1]) && !this.thaw.wet(p.x,p.z) ? null : p;
  }
  bedDistance(x:number,z:number){
    const d=this.nearestOnStream(x,z,3)?.distance;
    return Math.min(d===undefined?3:d/STREAM_HALF,this.pondDistance(this.ponds[1],x,z));
  }
  streamInEarshot(x:number,z:number){
    const hit=this.stream?this.nearestOnStream(x,z,11):null;
    return hit && this.thaw.wet(hit.x,hit.z)?hit:null;
  }

  private nearestOnStream(x: number, z: number, reach: number): { x: number; z: number; distance: number; level: number; dirX: number; dirZ: number } | null {
    return this.nearestOn(this.stream, this.streamBox, x, z, reach);
  }

  /** The same on the river. */
  private nearestOnRiver(x: number, z: number, reach: number): { x: number; z: number; distance: number; level: number; dirX: number; dirZ: number } | null {
    return this.river ? this.nearestOn(this.river, this.riverBox, x, z, reach) : null;
  }

  private nearestOn(stream: River, box: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, reach: number): { x: number; z: number; distance: number; level: number; dirX: number; dirZ: number } | null {
    if (x < box.minX - reach || x > box.maxX + reach || z < box.minZ - reach || z > box.maxZ + reach) return null;
    // Nowhere near the water: the scan below would find nothing (see `WaterReach`), so the answer is the same.
    const far = this.waterReach(stream, box), cell = far.cellAt(x, z);
    if (cell >= 0 && far.clear[cell] >= reach) return null;
    const points = stream.points, levels = stream.levels, hit = this.streamHit;
    // Only the segments that could be nearest anywhere in the cell, in their own order (outside the grid: every one).
    const from = cell >= 0 ? far.start[cell] : 0, to = cell >= 0 ? from + far.count[cell] : points.length - 1, list = far.segments;
    let best = reach * reach, found = false;
    for (let k = from; k < to; k++) {
      const i = cell >= 0 ? list[k] : k + 1;
      const a = points[i - 1], b = points[i], ux = b.x - a.x, uz = b.z - a.z, lengthSq = ux * ux + uz * uz;
      const t = clamp(((x - a.x) * ux + (z - a.z) * uz) / lengthSq, 0, 1), cx = a.x + ux * t, cz = a.z + uz * t;
      const d = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (d >= best) continue;
      best = d; found = true;
      const length = Math.sqrt(lengthSq);
      hit.x = cx; hit.z = cz; hit.level = levels[i - 1] + (levels[i] - levels[i - 1]) * t; hit.dirX = ux / length; hit.dirZ = uz / length;
    }
    if (!found) return null;
    hit.distance = Math.sqrt(best);
    return hit;
  }
  private readonly streamHit = { x: 0, z: 0, distance: 0, level: 0, dirX: 1, dirZ: 0 };
  private readonly reaches = new Map<River, WaterReach>();

  /** The water's clearance grid for a channel, built the first time it is asked about (its points are final by then). */
  private waterReach(stream: River, box: { minX: number; maxX: number; minZ: number; maxZ: number }): WaterReach {
    let reach = this.reaches.get(stream);
    if (!reach) { reach = new WaterReach(stream.points, box); this.reaches.set(stream, reach); }
    return reach;
  }

  /** Smooth the brook's path, give each point a level under its lower bank, falling downstream, and find the bridge. */
  private buildStream(): Stream {
    const channel = this.channel(STREAM_PATH, STREAM_HALF, 0.7, this.streamBox);
    // The footbridge carries the north trail over the brook: centred where they cross, running along the trail.
    const crossing = { x: -2.05, z: 6.2 }, trailDir = { x: -2, z: -11 }, yaw = Math.atan2(trailDir.x, trailDir.z), length = 6.4;
    // Its deck sits a little over the trail at both ends (the trail is graded level across, so the two match closely).
    const ends = [-1, 1].map(side => this.landHeight(crossing.x + Math.sin(yaw) * length / 2 * side, crossing.z + Math.cos(yaw) * length / 2 * side));
    return { ...channel, bridge: { x: crossing.x, z: crossing.z, yaw, length, width: 2.04, deck: (ends[0]+ends[1])*.5 + .012, grade:(ends[1]-ends[0])/length } };
  }

  /** The river the same way (its level from banks a little further out). */
  private buildRiver(): River { return this.channel(RIVER_PATH, RIVER_HALF, 1.4, this.riverBox); }

  /**
   * A channel down `path` (smoothed, a point every 0.6 m or so), `half` wide each side, its water a little under the
   * lower of its banks `bank` metres past its edge and only ever falling downstream; fills `box` with its extent.
   */
  private channel(path: readonly Point[], half: number, bank: number, box: { minX: number; maxX: number; minZ: number; maxZ: number }): River {
    const points = smoothPath(path);
    const levels: number[] = [], across: Point[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length, reach = half + bank, p = points[i];
      across.push({ x: nx, z: nz });
      const lower = Math.min(this.landHeight(p.x + nx * reach, p.z + nz * reach), this.landHeight(p.x - nx * reach, p.z - nz * reach));
      levels.push(Math.min(lower - 0.1, i > 0 ? levels[i - 1] : Infinity));
    }
    box.minX = Math.min(...points.map(p => p.x)); box.maxX = Math.max(...points.map(p => p.x));
    box.minZ = Math.min(...points.map(p => p.z)); box.maxZ = Math.max(...points.map(p => p.z));
    return { points, levels, across, half };
  }

  /**
   * The river's deep water as circles down its middle, overlapping so their edges stay within a few centimetres of a
   * straight bank, reaching to just short of its water's edge.
   */
  private deepWater(): Circle[] {
    const circles: Circle[] = [], points = this.river.points, r = RIVER_HALF - 0.15;
    let since = Infinity;
    for (let i = 0; i < points.length; i++) {
      if (i > 0) since += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      if (since < 0.7 && i < points.length - 1) continue;
      circles.push({ x: points[i].x, z: points[i].z, r }); since = 0;
    }
    return circles;
  }

  /**
   * The land before ponds are carved in: rolling hills and hummocks, gentler in the clearings, and trails worn half
   * a metre down between raised banks, so a path reads as a path from a low camera.
   */
  private landHeight(x: number, z: number): number {
    const grade = this.trailGrade(x, z), trail = grade.distance, clearing = this.clearingWeight(x, z);
    // (The land's rolls and hills are read where they were authored: they stretch with the lanes.)
    return landFrom(rawLand(x, unspreadZ(z), trail, clearing), grade.height, x, z, trail, clearing);
  }

  /**
   * The nearest trail to (x, z): how far from its tread (`distance`, as `trailDistance`) and its graded height there
   * (`height`). One object, refilled.
   */
  private trailGrade(x: number, z: number, skip = -1): { distance: number; height: number } {
    let best = Infinity, height = 0;
    this.trails.forEach((trail, index) => {
      const grade = this.grades[index];
      if (index === skip || !grade) return;
      const points = trail.points;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], ux = b.x - a.x, uz = b.z - a.z, lengthSq = ux * ux + uz * uz;
        const t = clamp(((x - a.x) * ux + (z - a.z) * uz) / lengthSq, 0, 1), cx = a.x + ux * t, cz = a.z + uz * t;
        const d = Math.sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)) - trail.width / 2;
        if (d >= best) continue;
        best = d;
        const at = (grade.corners[i - 1] + (grade.corners[i] - grade.corners[i - 1]) * t) / GRADE.step, k = Math.min(grade.heights.length - 2, Math.floor(at));
        height = grade.heights[k] + (grade.heights[k + 1] - grade.heights[k]) * (at - k);
      }
    });
    // Before the grades exist (while they are being built), the plain distance.
    if (!this.grades.length) best = this.trailDistance(x, z);
    this.gradeHit.distance = best; this.gradeHit.height = height;
    return this.gradeHit;
  }

  /** Sample the land under each trail's centreline, smooth it along the trail, and join trails that meet. */
  private buildGrades(): { corners: number[]; heights: Float32Array; length: number }[] {
    const grades = this.trails.map(trail => {
      const corners = [0];
      for (let i = 1; i < trail.points.length; i++) corners.push(corners[i - 1] + Math.hypot(trail.points[i].x - trail.points[i - 1].x, trail.points[i].z - trail.points[i - 1].z));
      const length = corners[corners.length - 1], count = Math.max(2, Math.ceil(length / GRADE.step) + 2), raw = new Float32Array(count);
      for (let k = 0; k < count; k++) {
        const at = alongTrail(trail, corners, Math.min(length, k * GRADE.step));
        raw[k] = rawLand(at.x, unspreadZ(at.z), this.trailDistance(at.x, at.z), this.clearingWeight(at.x, at.z));
      }
      const heights = smoothGrade(raw);
      return { corners, heights, length };
    });
    this.grades = grades;
    // A trail that begins or ends on another takes that one's height there, easing into its own over `join` metres.
    this.trails.forEach((trail, index) => {
      const grade = grades[index];
      for (const end of [0, 1]) {
        const point = end ? trail.points[trail.points.length - 1] : trail.points[0];
        const other = this.trailGrade(point.x, point.z, index);
        if (other.distance > 0.5) continue;
        joinGrade(grade.heights, end, other.height);
      }
    });
    return grades;
  }

  /** Distance from a pond's centre in units of its own radius: under 1 is water. */
  pondDistance(pond: Omit<Pond, 'level'>, x: number, z: number): number {
    const dx = x - pond.x, dz = z - pond.z, cos = Math.cos(pond.yaw), sin = Math.sin(pond.yaw);
    const lx = (dx * cos + dz * sin) / pond.rx, lz = (-dx * sin + dz * cos) / pond.rz;
    return Math.sqrt(lx * lx + lz * lz);
  }

  /** The pond (x, z) is in, or null. `margin` widens every pond (in units of its radius). */
  waterAt(x: number, z: number, margin = 0): Pond | null {
    for (const pond of this.ponds) {
      const dx = x - pond.x, dz = z - pond.z, reach = Math.max(pond.rx, pond.rz) * (1 + margin);
      if (dx * dx + dz * dz > reach * reach) continue;
      if (this.pondDistance(pond, x, z) < 1 + margin) return pond;
    }
    // The brook, except on the footbridge: a narrow pond along the flow at the nearest point of the channel.
    if (this.stream && !this.onBridge(x, z)) {
      const hit = this.nearestOnStream(x, z, STREAM_HALF * (1 + margin));
      if (hit) {
        const pond = this.streamPond;
        pond.x = hit.x; pond.z = hit.z; pond.yaw = Math.atan2(hit.dirZ, hit.dirX); pond.level = hit.level;
        return pond;
      }
    }
    // The river the same way.
    const river = this.nearestOnRiver(x, z, RIVER_HALF * (1 + margin));
    if (river) {
      const pond = this.riverPond;
      pond.x = river.x; pond.z = river.z; pond.yaw = Math.atan2(river.dirZ, river.dirX); pond.level = river.level;
      return pond;
    }
    return null;
  }

  /** The river's middle nearest (x, z) within `reach`: where, how far, its water level and which way it flows (a copy). */
  riverAt(x: number, z: number, reach = 40): { x: number; z: number; distance: number; level: number; dirX: number; dirZ: number } | null {
    const hit = this.nearestOnRiver(x, z, reach);
    return hit ? { ...hit } : null;
  }

  /** In the river, with its half width grown by `margin` metres. */
  inRiver(x: number, z: number, margin = 0): boolean { return this.nearestOnRiver(x, z, RIVER_HALF + margin) !== null; }

  /** In the brook (not on the footbridge), with its half width grown by `margin` metres. */
  inBrook(x: number, z: number, margin = 0): boolean {
    return !!this.stream && !this.onBridge(x, z) && this.nearestOnStream(x, z, STREAM_HALF + margin) !== null;
  }

  /**
   * Push `point` out of the brook to just past its bank, across the flow, toward the side `from` is on (where the walker
   * came from); true if it was in. Walkers then slide along the bank instead of stopping dead at the water.
   */
  pushOutOfBrook(point: Point, from: Point): boolean {
    if (!this.stream || this.onBridge(point.x, point.z)) return false;
    const hit = this.nearestOnStream(point.x, point.z, STREAM_HALF * 1.05);
    if (!hit) return false;
    // Across the flow, on the side `from` is on.
    let nx = -hit.dirZ, nz = hit.dirX;
    if ((from.x - hit.x) * nx + (from.z - hit.z) * nz < 0) { nx = -nx; nz = -nz; }
    const along = (point.x - hit.x) * hit.dirX + (point.z - hit.z) * hit.dirZ;
    point.x = hit.x + hit.dirX * along + nx * STREAM_HALF * 1.06;
    point.z = hit.z + hit.dirZ * along + nz * STREAM_HALF * 1.06;
    return true;
  }

  /** The nearest dry point to (x, z) just outside a pond's edge. */
  shoreOf(pond: Pond, x: number, z: number, out: { x: number; z: number }): void {
    let dx = x - pond.x, dz = z - pond.z;
    if (dx * dx + dz * dz < 1e-6) dx = 1;
    const length = Math.sqrt(dx * dx + dz * dz);
    dx /= length; dz /= length;
    // Walk outward until dry: ellipses are not circles.
    for (let r = 0.2; r < Math.max(pond.rx, pond.rz) * 2 + 2; r += 0.2) {
      const px = pond.x + dx * r, pz = pond.z + dz * r;
      if (this.pondDistance(pond, px, pz) > 1.12) { out.x = px; out.z = pz; return; }
    }
    out.x = x; out.z = z;
  }

  /** 1 inside a clearing, fading to 0 just outside it. */
  clearingWeight(x: number, z: number): number {
    let weight = 0;
    for (const mark of this.landmarks) {
      const dx = x - mark.x, dz = z - mark.z, d = Math.sqrt(dx * dx + dz * dz);
      weight = Math.max(weight, 1 - smoothstep(mark.r * 0.8, mark.r + 3, d));
    }
    return weight;
  }

  /** Distance to the nearest trail centreline, minus its half width (negative on the trail). */
  trailDistance(x: number, z: number): number {
    let best = Infinity;
    for (const trail of this.trails) {
      const points = trail.points;
      for (let i = 1; i < points.length; i++) {
        const d = segmentDistance(x, z, points[i - 1].x, points[i - 1].z, points[i].x, points[i].z) - trail.width / 2;
        if (d < best) best = d;
      }
    }
    return best;
  }

  /** Inside the walkable rectangle, with a margin. */
  inBounds(x: number, z: number, margin = 0): boolean {
    return x > BOUNDS.minX + margin && x < BOUNDS.maxX - margin && z > BOUNDS.minZ + margin && z < BOUNDS.maxZ - margin;
  }

  /** Daylight colour of the ground (the night lighting darkens it), written into `out`. */
  groundColor(x: number, z: number, out: { r: number; g: number; b: number }): void {
    const variation = fbm(x / 9, z / 9, SEED + 101), litter = this.litter(x, z);
    // Moss and grass, with drifts of fallen leaves.
    let r = lerp(0.07, 0.1, variation * 0.5 + 0.5), g = lerp(0.12, 0.16, variation * 0.5 + 0.5), b = lerp(0.04, 0.055, variation * 0.5 + 0.5);
    r = lerp(r, 0.27, litter * 0.75); g = lerp(g, 0.12, litter * 0.75); b = lerp(b, 0.05, litter * 0.75);
    // Clearings grow shorter, paler grass; the yard around the Hearth is trodden earth and fallen leaves.
    const clearing = this.clearingWeight(x, z) * 0.45;
    r = lerp(r, 0.1, clearing); g = lerp(g, 0.145, clearing); b = lerp(b, 0.05, clearing);
    const yard = this.yard(x, z);
    const leaves = 0.5 + 0.5 * valueNoise(x * 0.9, z * 0.9, SEED + 55);
    r = lerp(r, lerp(0.24, 0.34, leaves), yard * 0.85); g = lerp(g, lerp(0.11, 0.15, leaves), yard * 0.85); b = lerp(b, 0.05, yard * 0.85);
    // Trodden dirt on the trails.
    const trail = this.trodden(x, z);
    r = lerp(r, 0.2, trail); g = lerp(g, 0.115, trail); b = lerp(b, 0.06, trail);
    // Wet black mud around still water.
    const pond = this.waterAt(x, z, 0.35);
    if (pond) {
      const wet = 1 - smoothstep(0.9, 1.35, this.pondDistance(pond, x, z));
      r = lerp(r, 0.06, wet); g = lerp(g, 0.045, wet); b = lerp(b, 0.03, wet);
    }
    // Sloping banks reveal sandy soil between the moss and leaf beds.
    const slope = Math.hypot(this.ground(x + 0.5, z) - this.ground(x - 0.5, z), this.ground(x, z + 0.5) - this.ground(x, z - 0.5));
    const exposed = smoothstep(0.35, 0.9, slope) * (1 - trail * 0.6);
    r = lerp(r, 0.21, exposed); g = lerp(g, 0.18, exposed); b = lerp(b, 0.12, exposed);
    // Darker soil under the trees.
    const shade = this.treeShade(x, z);
    out.r = r * shade; out.g = g * shade; out.b = b * shade;
  }

  /** How thick the fallen leaves lie at (x, z), 0…1, as the ground is coloured: the Keeper's steps rustle through them. */
  leafLitter(x: number, z: number): number {
    return Math.max(this.litter(x, z) * 0.75 * (1 - this.clearingWeight(x, z) * 0.45), this.yard(x, z) * 0.85) * (1 - this.trodden(x, z));
  }

  /** Drifts of fallen leaves through the woods, 0…1. */
  private litter(x: number, z: number): number { return smoothstep(0.15, 0.55, fbm(x / 14 + 40, z / 14, SEED + 202)); }

  /** The yard round the Hearth, trodden earth and fallen leaves: 1 within 5 m of it, 0 past 12 m. */
  private yard(x: number, z: number): number {
    const hx = x - this.hearth.x, hz = z - this.hearth.z;
    return 1 - smoothstep(5, 12, Math.sqrt(hx * hx + hz * hz));
  }

  /** Trodden dirt: 1 on a trail, fading out past its edges. */
  private trodden(x: number, z: number): number {
    return 1 - smoothstep(-0.4, 0.9, this.trailDistance(x, z) + valueNoise(x * 0.8, z * 0.8, SEED + 9) * 0.35);
  }

  /** 0.55 at a trunk, rising to 1 a few metres away: baked ambient occlusion for the ground. */
  treeShade(x: number, z: number): number {
    let shade = 1;
    this.forObstaclesNear(x, z, 3.2, circle => {
      const dx = x - circle.x, dz = z - circle.z, d = Math.sqrt(dx * dx + dz * dz);
      shade = Math.min(shade, lerp(0.55, 1, smoothstep(circle.r * 0.6, circle.r + 2.6, d)));
    });
    return shade;
  }

  /**
   * How high the low things here stand over the ground (a stone's top, a fence rail, a log), for feet that step onto
   * them and a body that climbs over them: full height over their middle, easing off to their edge; 0 off them.
   */
  lowAt(x: number, z: number): number {
    let top = 0;
    this.forObstaclesNear(x, z, 1.5, circle => {
      if (circle.low === undefined) return;
      const dx = x - circle.x, dz = z - circle.z, dSq = dx * dx + dz * dz;
      if (dSq < circle.r * circle.r) top = Math.max(top, circle.low * smoothstep(circle.r, circle.r * 0.55, Math.sqrt(dSq)));
    });
    return top;
  }

  /** Calls `visit` for every obstacle whose cell is within `radius` of (x, z). */
  forObstaclesNear(x: number, z: number, radius: number, visit: (circle: Circle) => void): void {
    const c0 = this.column(x - radius), c1 = this.column(x + radius), r0 = this.row(z - radius), r1 = this.row(z + radius);
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      for (const index of this.cells[row * this.columns + column]) visit(this.obstacles[index]);
    }
  }

  /**
   * Pushes a circle at (x, z) of radius r out of every obstacle; returns true if it moved. A `stepping` walker (the
   * Gloam) steps over the low ones, climbs over the buildings and goes through the thorns.
   */
  resolveCircle(position: { x: number; z: number }, radius: number, stepping = false): boolean {
    let moved = false;
    const c0 = this.column(position.x - radius - 3), c1 = this.column(position.x + radius + 3);
    const r0 = this.row(position.z - radius - 3), r1 = this.row(position.z + radius + 3);
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      for (const index of this.cells[row * this.columns + column]) {
        const circle = this.obstacles[index];
        if (stepping && (circle.low !== undefined || circle.climb)) continue;
        const dx = position.x - circle.x, dz = position.z - circle.z, min = circle.r + radius;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq >= min * min) continue;
        const distance = Math.sqrt(distanceSq) || 0.0001;
        position.x = circle.x + dx / distance * min; position.z = circle.z + dz / distance * min;
        moved = true;
      }
    }
    if (!stepping && this.barrierList.length) {
      const stamp = this.nextBarrierStamp(), list = this.barrierList, seen = this.barrierSeen;
      const bc0 = this.column(position.x - radius - 1), bc1 = this.column(position.x + radius + 1);
      const br0 = this.row(position.z - radius - 1), br1 = this.row(position.z + radius + 1);
      for (let row = br0; row <= br1; row++) for (let column = bc0; column <= bc1; column++) {
        for (const index of this.barrierCells[row * this.columns + column]) {
          if (seen[index] === stamp) continue;
          seen[index] = stamp;
          const circle = list[index], dx = position.x - circle.x, dz = position.z - circle.z, min = circle.r + radius;
          const distance = Math.hypot(dx, dz);
          if (distance >= min) continue;
          position.x = circle.x + (distance > 0.0001 ? dx / distance : 0) * min;
          position.z = circle.z + (distance > 0.0001 ? dz / distance : 1) * min;
          moved = true;
        }
      }
    }
    // Kept inside the walkable edge (the wall round the woods).
    const margin = radius + 0.2;
    if (!this.inside(position.x, position.z, margin)) {
      const u = (position.x - EDGE.x) / (EDGE.rx - margin), v = (position.z - EDGE.z) / (EDGE.rz - margin), k = 0.9999 / Math.hypot(u, v);
      position.x = EDGE.x + u * k * (EDGE.rx - margin); position.z = EDGE.z + v * k * (EDGE.rz - margin); moved = true;
    }
    return moved;
  }

  /** True when (x, z) is clear of every obstacle by `radius` (a `stepping` walker steps over the low ones, climbs the buildings and goes through the thorns). */
  isClear(x: number, z: number, radius: number, stepping = false): boolean {
    let clear = this.inBounds(x, z, radius);
    if (clear) this.forObstaclesNear(x, z, radius + 3, circle => {
      if (stepping && (circle.low !== undefined || circle.climb)) return;
      const dx = x - circle.x, dz = z - circle.z, min = circle.r + radius;
      if (dx * dx + dz * dz < min * min) clear = false;
    });
    return clear && (stepping || !this.barrierAt(x, z, radius));
  }

  /**
   * Nothing tall (a trunk, a house, a big rock: anything not stepped over) and no thorns (unless `thorns` is false: a
   * tall thing can be seen over them) within `pad` metres of the line from (ax, az) to (bx, bz), sampled every 1.2 m: a
   * lens (or an eye) can see along it. Presentation and staging only.
   */
  lineClear(ax: number, az: number, bx: number, bz: number, pad: number, thorns = true): boolean {
    const length = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2), steps = Math.max(1, Math.ceil(length / 1.2));
    let clear = true;
    for (let i = 1; i <= steps && clear; i++) {
      const u = i / steps, x = ax + (bx - ax) * u, z = az + (bz - az) * u;
      if (thorns && this.barrierAt(x, z, pad)) return false;
      this.forObstaclesNear(x, z, pad + 2, circle => {
        if (circle.low !== undefined) return;
        const reach = circle.r + pad;
        if ((circle.x - x) ** 2 + (circle.z - z) ** 2 < reach * reach) clear = false;
      });
    }
    return clear;
  }

  /** The thorns standing tonight: solid to the Keeper, the crew and what they push (the Gloam walks through them). */
  setThorns(thorns: readonly Circle[]): void {
    this.thorns = thorns;
    const list = this.barrierList = [...this.deep, ...thorns], cells = this.barrierCells = Array.from({ length: this.columns * this.rows }, (): number[] => []);
    // Each circle in every cell its square touches, so a query only looks at the cells round the point itself.
    list.forEach((circle, index) => {
      const c0 = this.column(circle.x - circle.r), c1 = this.column(circle.x + circle.r), r0 = this.row(circle.z - circle.r), r1 = this.row(circle.z + circle.r);
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) cells[row * this.columns + column].push(index);
    });
    if (this.barrierSeen.length < list.length) this.barrierSeen = new Uint32Array(list.length * 2);
  }

  /** The thorns standing tonight (the grids rasterise them; the deep water is in their base already). */
  get barriers(): readonly Circle[] { return this.thorns; }

  /**
   * Whether the thorns standing tonight come within `pad` metres of (x, z) (the deep water, which a lens may pass over,
   * aside). Presentation only.
   */
  thornAt(x: number, z: number, pad = 0): boolean {
    if (this.barrierList.length <= this.deep.length) return false;
    const stamp = this.nextBarrierStamp(), list = this.barrierList, seen = this.barrierSeen, deep = this.deep.length;
    const c0 = this.column(x - pad), c1 = this.column(x + pad), r0 = this.row(z - pad), r1 = this.row(z + pad);
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      for (const index of this.barrierCells[row * this.columns + column]) {
        if (index < deep || seen[index] === stamp) continue;
        seen[index] = stamp;
        const circle = list[index];
        if ((x - circle.x) ** 2 + (z - circle.z) ** 2 < (circle.r + pad) ** 2) return true;
      }
    }
    return false;
  }

  /** True when a circle of `radius` at (x, z) overlaps a thorn or the river's deep water. */
  barrierAt(x: number, z: number, radius: number): boolean {
    if (!this.barrierList.length) return false;
    const stamp = this.nextBarrierStamp(), list = this.barrierList, seen = this.barrierSeen;
    const c0 = this.column(x - radius), c1 = this.column(x + radius), r0 = this.row(z - radius), r1 = this.row(z + radius);
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      for (const index of this.barrierCells[row * this.columns + column]) {
        if (seen[index] === stamp) continue;
        seen[index] = stamp;
        const circle = list[index];
        if ((x - circle.x) ** 2 + (z - circle.z) ** 2 < (circle.r + radius) ** 2) return true;
      }
    }
    return false;
  }

  /**
   * How far a throw from (x0, z0) toward (x1, z1) may go before it would come down in thorns or deep water, as a share
   * of the way (1: all of it). A Wick thrown at a wall lands at its foot, never over it.
   */
  throwReach(x0: number, z0: number, x1: number, z1: number, radius: number): number {
    const dx = x1 - x0, dz = z1 - z0, length = Math.sqrt(dx * dx + dz * dz), steps = Math.ceil(length / 0.2);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.barrierAt(x0 + dx * t, z0 + dz * t, radius)) return Math.max(0, (i - 1) / steps - 0.35 / Math.max(length, 0.35));
    }
    return 1;
  }

  private nextBarrierStamp(): number {
    if (++this.barrierStamp >= 0xffffffff) { this.barrierSeen.fill(0); this.barrierStamp = 1; }
    return this.barrierStamp;
  }

  /** The pumpkins that grow on a given night (1-based). Positions are fixed per night. */
  pumpkinsFor(night: number): PumpkinSpawn[] {
    return harvestFor(this, night);
  }

  /** Every patch that is open on a given night, for the night's briefing. */
  patchesFor(night: number): PatchPlan[] { return PATCHES.filter(patch => patch.id !== 'strays' && night >= patch.unlockNight); }

  private plantTrees(random: Random): void {
    const minX = BOUNDS.minX - APRON, maxX = BOUNDS.maxX + APRON, minZ = BOUNDS.minZ - APRON, maxZ = BOUNDS.maxZ + APRON;
    // Dart throwing on a hash grid: each candidate must keep its own spacing from every accepted tree (each accepted
    // tree keeps its own spacing with it, worked out once).
    const grid = new Map<number, { x: number; z: number; spacing: number }[]>(), key = (cx: number, cz: number): number => cx * 4096 + cz;
    const area = (maxX - minX) * (maxZ - minZ), attempts = Math.floor(area / 1.4);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const x = random.range(minX, maxX), z = random.range(minZ, maxZ);
      const spacing = this.treeSpacing(x, z);
      if (spacing <= 0) continue;
      const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
      let crowded = false;
      for (let ox = -1; ox <= 1 && !crowded; ox++) for (let oz = -1; oz <= 1 && !crowded; oz++) {
        for (const other of grid.get(key(cx + ox, cz + oz)) ?? []) {
          const dx = other.x - x, dz = other.z - z, min = Math.min(spacing, other.spacing);
          if (dx * dx + dz * dz < min * min) { crowded = true; break; }
        }
      }
      if (crowded) continue;
      const edge = this.inBounds(x, z, 2) ? 0 : 1;
      const scale = random.range(0.85, 1.25) + edge * random.range(0.1, 0.4);
      const tree: TreeSpot = { x, z, scale, yaw: random.range(0, Math.PI * 2), tint: random.range(-1, 1), trunk: 0.5 * scale };
      const entry = { x, z, spacing }, list = grid.get(key(cx, cz));
      if (list) list.push(entry); else grid.set(key(cx, cz), [entry]);
      // The fields beyond the yard are open ground: the dart-throw would put trees there, and they still crowd their
      // neighbours (so every other tree keeps its place), but are not grown.
      if (fieldClearance(x, z)) continue;
      this.addObstacle({ x, z, r: tree.trunk });
      this.thrown.push(tree);
      // Where a village home or the wall stands the tree still blocks (so every rock and log after keeps its place) but
      // is not drawn.
      if (this.hidden(x, z, tree.trunk)) continue;
      this.trees.push(tree);
    }
  }

  /** Spacing between trees here, or 0 where none may grow. */
  private treeSpacing(x: number, z: number): number {
    if (this.clearingWeight(x, z) > 0.12 || propClearance(x, z) || vistaClearance(x, unspreadZ(z))) return 0;
    if (this.waterAt(x, z, 0.45)) return 0;
    if (this.trailDistance(x, z) < 2.6) return 0;
    // The far side of the Hearth is the village edge: open field, no woods.
    const hx = x - this.hearth.x, hz = z - this.hearth.z;
    if (hz > 2 && Math.abs(hx) < 16 && z < BOUNDS.maxZ - 1) return 0;
    if (!this.inBounds(x, z, 3)) return 2.7;
    const toEdge = Math.min(x - BOUNDS.minX, BOUNDS.maxX - x, z - BOUNDS.minZ, BOUNDS.maxZ - z);
    const deep = smoothstep(10, 60, Math.sqrt(hx * hx + hz * hz));
    return lerp(lerp(5.2, 4.2, deep), 3.4, 1 - smoothstep(3, 14, toEdge));
  }

  /**
   * The edge of the woods: a tumble of big boulders along the walkable rectangle's rim (the trees and the rising ground
   * behind them), so the world ends at something you can see rather than an invisible wall. The village fence is the
   * edge along the south where it runs; water and trails are left alone.
   */
  private placeEdge(random: Random): void {
    const corners: Point[] = [{ x: BOUNDS.minX, z: BOUNDS.minZ }, { x: BOUNDS.maxX, z: BOUNDS.minZ }, { x: BOUNDS.maxX, z: BOUNDS.maxZ }, { x: BOUNDS.minX, z: BOUNDS.maxZ }];
    for (let side = 0; side < 4; side++) {
      const a = corners[side], b = corners[(side + 1) % 4], length = Math.hypot(b.x - a.x, b.z - a.z);
      const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length, nx = uz, nz = -ux;
      for (let along = random.range(0, 1.5); along < length; along += random.range(2.1, 3.3)) {
        const inward = random.range(-0.2, 1.1), x = a.x + ux * along - nx * inward, z = a.z + uz * along - nz * inward;
        if (z > BOUNDS.maxZ - 3 && Math.abs(x) < 18) continue;
        if (this.waterAt(x, z, 0.6) || this.trailDistance(x, z) < 1.2) continue;
        const scale = random.range(1.7, 3.1), rock = { x, z, scale, yaw: random.range(0, Math.PI * 2), squash: random.range(0.62, 0.95) };
        if (!this.hidden(x, z, scale * 0.6)) this.rocks.push(rock);
        this.addObstacle({ x, z, r: scale * 0.6 });
      }
    }
  }

  private placeRocks(random: Random): void {
    let placed = 0;
    // Mossy stones line the trails along the top of their banks, with gaps between them.
    for (const trail of this.trails) {
      for (let i = 1; i < trail.points.length; i++) {
        const a = trail.points[i - 1], b = trail.points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
        const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
        for (let along = random.range(0.5, 2); along < length; along += random.range(1.6, 3.4)) {
          const side = random.next() < 0.5 ? -1 : 1, offset = trail.width / 2 + random.range(0.8, 1.6);
          const x = a.x + ux * along - uz * offset * side, z = a.z + uz * along + ux * offset * side;
          if (!this.inBounds(x, z, 2) || this.clearingWeight(x, z) > 0.3 || this.waterAt(x, z, 0.5) || this.trailDistance(x, z) < 0.6 || teacupClearance(x, z, 0.8)) continue;
          const scale = random.range(0.3, 0.75);
          if (!this.isClear(x, z, scale * 0.7 + 0.25)) continue;
          const squash = random.range(0.5, 0.8), rock = { x, z, scale, yaw: random.range(0, Math.PI * 2), squash };
          placed++;
          if (!this.hidden(x, z, scale * 0.7)) this.rocks.push(rock);
          this.addObstacle({ x, z, r: scale * 0.7, low: scale * squash * 0.7 });
        }
      }
    }
    // (Counted as placed, drawn or not: one hidden under a home or the wall must not send the search on for another.)
    for (let attempt = 0; attempt < 600 && placed < 260; attempt++) {
      const x = random.range(BOUNDS.minX + 3, BOUNDS.maxX - 3), z = random.range(BOUNDS.minZ + 3, BOUNDS.maxZ - 3);
      if (this.clearingWeight(x, z) > 0.5 || this.trailDistance(x, z) < 1 || this.waterAt(x, z, 0.4) || teacupClearance(x, z, 1)) continue;
      const scale = random.range(0.35, 0.95);
      if (!this.isClear(x, z, scale + 0.4)) continue;
      const squash = random.range(0.55, 0.85), rock = { x, z, scale, yaw: random.range(0, Math.PI * 2), squash };
      placed++;
      if (!this.hidden(x, z, scale * 0.85)) this.rocks.push(rock);
      this.addObstacle({ x, z, r: scale * 0.85, low: scale * squash * 0.7 });
    }
  }

  private placeMushrooms(random: Random): void {
    // Clusters of glowing caps at the roots of some trees: faint, cold landmarks in the dark.
    for (const tree of this.thrown) {
      if (!this.inBounds(tree.x, tree.z, 4) || hash2(Math.round(tree.x * 10), Math.round(tree.z * 10), SEED) > 0.13) continue;
      const count = random.int(2, 5), angle = random.range(0, Math.PI * 2);
      // (Once a hue: still drawn, so every mushroom and stone placed after keeps its place.)
      random.next();
      for (let i = 0; i < count; i++) {
        const a = angle + random.range(-0.7, 0.7), d = tree.trunk + random.range(0.25, 0.9);
        const spot = { x: tree.x + Math.cos(a) * d, z: tree.z + Math.sin(a) * d, scale: random.range(0.6, 1.3) };
        if (!this.hidden(spot.x, spot.z, 0.2)) this.mushrooms.push(spot);
      }
    }
  }

  private addObstacle(circle: Circle): void {
    const index = this.obstacles.push(circle) - 1;
    this.cells[this.row(circle.z) * this.columns + this.column(circle.x)].push(index);
  }

  private column(x: number): number { return clamp(Math.floor((x - BOUNDS.minX + APRON) / this.cellSize), 0, this.columns - 1); }
  private row(z: number): number { return clamp(Math.floor((z - BOUNDS.minZ + APRON) / this.cellSize), 0, this.rows - 1); }
}

/** True when (x, z) is inside the Hearth's protective glow. */
export function inHearthGlow(map: ForestMap, x: number, z: number, margin = 0): boolean {
  const dx = x - map.hearth.x, dz = z - map.hearth.z;
  return dx * dx + dz * dz < (HEARTH.safeRadius - margin) ** 2;
}

/**
 * A 2 m grid round a channel that spares `nearestOn` its scan of every segment (a tenth of the simulation's time, asked
 * several times per Wick per step and for every height near the river). Per cell: how far the path lies at the least
 * (the distance from the cell's middle less its half diagonal and a hair), so a query reaching no further finds nothing;
 * and the few segments that could be nearest anywhere in it, in their own order, so the scan of those picks the same
 * segment as the scan of all (ties too: a segment left out is further than the winner). The answers are the old ones
 * exactly (the night's digests prove it). A cell is worked out the first time it is asked about (one full scan), so the
 * woods far from any query never cost anything.
 */
class WaterReach {
  private static readonly CELL = 2;
  /** Past the channel's box: the widest reach any query asks (the river's valley) is well inside it. */
  private static readonly MARGIN = 34;
  private readonly originX: number;
  private readonly originZ: number;
  private readonly columns: number;
  private readonly rows: number;
  /** Per cell: the least distance from anywhere in it to the path (worked out the first time the cell is asked about). */
  readonly clear: Float64Array;
  /** Per cell, `segments[start..start + count]`: the segments (by their end point's index) that could be nearest. */
  readonly start: Int32Array;
  readonly count: Int32Array;
  segments = new Int32Array(1024);
  private used = 0;
  private readonly done: Uint8Array;
  private readonly distances: Float64Array;

  constructor(private readonly points: readonly { x: number; z: number }[], box: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    const cell = WaterReach.CELL, margin = WaterReach.MARGIN;
    this.originX = box.minX - margin; this.originZ = box.minZ - margin;
    this.columns = Math.ceil((box.maxX - box.minX + margin * 2) / cell); this.rows = Math.ceil((box.maxZ - box.minZ + margin * 2) / cell);
    const cells = this.columns * this.rows;
    this.clear = new Float64Array(cells); this.start = new Int32Array(cells); this.count = new Int32Array(cells);
    this.done = new Uint8Array(cells); this.distances = new Float64Array(points.length);
  }

  /** The grid cell holding (x, z), worked out if it is new; -1 outside the grid (there every segment is scanned). */
  cellAt(x: number, z: number): number {
    const column = Math.floor((x - this.originX) / WaterReach.CELL), row = Math.floor((z - this.originZ) / WaterReach.CELL);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return -1;
    const index = row * this.columns + column;
    if (!this.done[index]) this.fill(index, this.originX + (column + 0.5) * WaterReach.CELL, this.originZ + (row + 0.5) * WaterReach.CELL);
    return index;
  }

  private fill(index: number, x: number, z: number): void {
    const points = this.points, distances = this.distances, half = WaterReach.CELL * Math.SQRT1_2, slack = 0.01;
    let best = Infinity;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], ux = b.x - a.x, uz = b.z - a.z, lengthSq = ux * ux + uz * uz;
      const t = lengthSq > 0 ? clamp(((x - a.x) * ux + (z - a.z) * uz) / lengthSq, 0, 1) : 0;
      const dx = x - (a.x + ux * t), dz = z - (a.z + uz * t), d = dx * dx + dz * dz;
      distances[i] = d;
      if (d < best) best = d;
    }
    const nearest = Math.sqrt(best), keep = (nearest + half * 2 + slack) ** 2;
    this.clear[index] = nearest - half - slack;
    // Anywhere in the cell the nearest segment is within `nearest + half`; a segment further than that from every point of
    // the cell (its distance from the middle less `half`) can neither win nor tie, so it is left out.
    this.start[index] = this.used;
    for (let i = 1; i < points.length; i++) {
      if (distances[i] > keep) continue;
      if (this.used === this.segments.length) { const grown = new Int32Array(this.used * 2); grown.set(this.segments); this.segments = grown; }
      this.segments[this.used++] = i;
    }
    this.count[index] = this.used - this.start[index];
    this.done[index] = 1;
  }
}

// Measured centerline of the levelled Tripo bridge, sampled between the two banks.
const DECK=[.018,.038,.056,.061,.079,.082,.085,.081,.069,.054,.032,.002,-.02];
