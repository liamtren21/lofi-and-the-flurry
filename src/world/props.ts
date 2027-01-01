import {haulLanes,footways} from './haul-lanes.js';
import { sites } from './village-sites.js';
import { villageRoofs } from './village-roofs.js';
import type { Circle, Point } from './forest-map.js';
import { Random } from '../util/random.js';
import { authoredClearance, PLACE_FOOTPRINTS } from './authored-places.js';
import { segmentDistance } from '../util/math.js';
import { TRAILS } from './forest-layout.js';
import { spread, spreadAll } from './stretch.js';
import { winterRoofs } from './winter-roofs.js';
import { winterScale,winterSize,doorOffset } from './winter-size.js';
import { houseKind, houseRoofHeight, type HouseRoofSurface } from './house-plan.js';

/** A cottage: its front (door and two windows) faces along +z turned by `yaw`. */
export interface CottageSpot { x: number; z: number; yaw: number }
/**
 * A fence: its line, and the runs it is built in (`spans`): a trail crossing it leaves an opening with a gate post
 * either side, so what you see and what stops you match (see `fenceSpans`).
 */
export interface FenceLine { points: Point[]; seed: number; spans: Point[][] }
export interface SignpostSpot { x: number; z: number; arms: number[] }
export interface LogSpot { x: number; z: number; yaw: number; length: number; radius: number }
export interface StumpSpot { x: number; z: number; radius: number; height: number }
export interface ScarecrowSpot { x: number; z: number; yaw: number }
export interface PerchSpot { x: number; y: number; z: number; yaw: number }
export interface TeacupSpot { x: number; z: number; yaw: number }
/** A village house in the woods, its front (door and lit windows) toward its lane. */
export interface HouseSpot { x: number; z: number; yaw: number; width: number; depth: number; storeys: 1 | 2; roof: 0 | 1 | 2; lit: number; seed: number }
export interface ChapelSpot { x: number; z: number; yaw: number }
/**
 * Something standing that blocks light and casts shadows (a building's ground plan: centre, turn, half width (local x)
 * and half depth (local z), roof height). `inset`: how far inside its edge it blocks (a wall keeps its
 * own lit face: 0.45 m, the default; a rock barely: a few centimetres).
 */
export interface Footprint { x: number; z: number; yaw: number; halfWidth: number; halfDepth: number; height: number; inset?: number }
/**
 * A warm light the props give off (cottage windows, a porch lantern): drawn into the static light layer. `home`: the
 * village home it belongs to (dark while that home's light is stolen; see `NightWorld.homes`).
 */
interface PropLight { x: number; z: number; radius: number; intensity: number; height: number; home?: number; cottage?: number }

export interface PropPlan {
  cottages: CottageSpot[];
  houses: readonly HouseSpot[];
  /** Lamps on posts by some of the homes, each lit with its home. */
  lamps: readonly HomeLamp[];
  chapel: ChapelSpot;
  fences: FenceLine[];
  signposts: SignpostSpot[];
  logs: LogSpot[];
  stumps: StumpSpot[];
  scarecrows: ScarecrowSpot[];
  crows: PerchSpot[];
  teacups: readonly TeacupSpot[];
  lights: PropLight[];
  /** Every building's footprint: they cast the moon's shadow and block the candle light behind them. */
  footprints: Footprint[];
}

/**
 * The hand-placed set: cottages with lit windows at the village edge behind the Hearth (home, seen from the woods)
 * and one lonely cottage deep in the north woods past the Gloam's Hollow; a crooked fence round the Crooked Fence clearing; a signpost where the three trails meet; a scarecrow at the
 * Bramble Patch. Trees keep clear of all of it.
 */
export const COTTAGES: CottageSpot[] = spreadAll([
  { x: -10.5, z: 41.2, yaw: Math.PI + 0.12 },
  { x: 9.8, z: 42.4, yaw: Math.PI - 0.18 },
  { x: -17, z: -68.5, yaw: 0.45 },
  // By the Old Well, facing the north trail: its windows glow ahead along the path from the night's first steps.
  { x: 7.8, z: -15.8, yaw: -0.9 },
]);
/**
 * The village, spread through the woods (Oct 6 2026, Ricardo: "a forest like village that their light got stolen"; it
 * stood in two rows behind the south fence before): homes a few metres off the lanes, their fronts to them, three each
 * side of the garden, two by the churchyard and the chapel facing the graves, one by the Old Well (the Well House is
 * the other), three along Orchard Row. Each home is lit by the lantern nearest it: dark from the theft until that
 * lantern burns again (`NightWorld.homes`). The spots were picked by `output/probes/home-spots.mts` (level ground,
 * clear of trails, water, lanterns, thorn walls and patches). The chapel is the last home.
 */
const lots: readonly HouseSpot[] = spreadAll([
  { x: -31, z: 14, yaw: 2.03, width: 4.2, depth: 3.4, storeys: 1, roof: 2, lit: 1, seed: 1 },
  { x: -14, z: 22, yaw: 3.06, width: 4.6, depth: 3.6, storeys: 2, roof: 0, lit: 2, seed: 2 },
  { x: -26, z: 28, yaw: 3.02, width: 3.8, depth: 3.2, storeys: 1, roof: 1, lit: 1, seed: 3 },
  { x: 10, z: 7, yaw: 0.38, width: 4.4, depth: 3.5, storeys: 2, roof: 1, lit: 2, seed: 4 },
  { x: 32, z: 17, yaw: -2.18, width: 4.0, depth: 3.4, storeys: 1, roof: 2, lit: 1, seed: 5 },
  { x: 15, z: 23, yaw: -2.71, width: 4.6, depth: 3.6, storeys: 2, roof: 0, lit: 2, seed: 6 },
  { x: -24, z: -9, yaw: -1.36, width: 3.8, depth: 3.2, storeys: 1, roof: 1, lit: 1, seed: 7 },
  { x: -29, z: -33, yaw: -0.62, width: 4.2, depth: 3.4, storeys: 1, roof: 2, lit: 2, seed: 8 },
  { x: 10.6, z: -5.2, yaw: -1.68, width: 4.4, depth: 3.5, storeys: 2, roof: 1, lit: 1, seed: 9 },
  { x: 38, z: -29, yaw: -1.57, width: 4.6, depth: 3.6, storeys: 2, roof: 0, lit: 2, seed: 10 },
  { x: 22, z: -5, yaw: 1.23, width: 4.0, depth: 3.4, storeys: 1, roof: 1, lit: 1, seed: 11 },
  { x: 25, z: -21, yaw: 1.57, width: 4.4, depth: 3.5, storeys: 2, roof: 2, lit: 1, seed: 12 },
]);
const VILLAGE = lots.map(h=>{
  const site=sites[h.seed];
  return site ? {...h,width:site.width,depth:site.depth} : h;
});
const cabin=sites[0]!;
export const GUNNAR_HOUSE={x:2-cabin.door,z:spread({x:2,z:-51}).z-6-3.55,yaw:0,width:cabin.width,depth:cabin.depth,seed:0};
const buildings=[...VILLAGE,GUNNAR_HOUSE];
// Blend steep lots into the path before cutting the river and pond beds.
export const levelLots = buildings.filter(h=>[0,2,5,6,9,10,12].includes(h.seed))
  .map(h=>({x:h.x,z:h.z,radius:Math.max(h.width,h.depth)*.5+.58,apron:h.seed===0?5.7:0}));
/** By the Mossy Graves, its tower and door toward them. */
export function soundDoor(kind:'bakery'|'clock'){
  const house=VILLAGE.find(h=>sites[h.seed]?.kind===kind);
  return house?doorway(house).door:undefined;
}
const CHAPEL: ChapelSpot = spread({ x: -46.5, z: -26, yaw: Math.PI / 2 });
/** The village's homes in order (the houses, then the chapel): where each stands, for its light and its lantern. */
export const HOMES: readonly Point[] = [...VILLAGE.map(house => ({ x: house.x, z: house.z })), { x: CHAPEL.x, z: CHAPEL.z }];
/** A lamp on a post by a home (by the chapel's gate, at the ends of two lanes), lit with it. */
interface HomeLamp { x: number; z: number; home: number }
const VILLAGE_LAMPS: readonly HomeLamp[] = spreadAll([{ x: -40.8, z: -22.6, home: VILLAGE.length }, { x: -27.6, z: 16.6, home: 0 }, { x: 34.2, z: -26.4, home: 9 }]);

/** Where a house's door opens (a little out from it), and the nearest point on a trail's tread from there. */
function doorway(house: HouseSpot): { door: Point; lane: Point } {
  const fx = Math.sin(house.yaw), fz = Math.cos(house.yaw), rx = Math.cos(house.yaw), rz = -Math.sin(house.yaw), across = sites[house.seed]?.door ?? doorOffset[houseKind(house)]*winterScale(house), out = Math.max(house.depth / 2, sites[house.seed]?.front ?? 0) + 0.6;
  const door = { x: house.x + fx * out + rx * across, z: house.z + fz * out + rz * across };
  let lane = door, best = Infinity;
  for (const trail of TRAILS) for (let i = 1; i < trail.points.length; i++) {
    const a = trail.points[i - 1], b = trail.points[i], dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
    const t = length > 0 ? Math.max(0, Math.min(1, ((door.x - a.x) * dx + (door.z - a.z) * dz) / length)) : 0;
    const x = a.x + dx * t, z = a.z + dz * t, d = Math.hypot(door.x - x, door.z - z) - trail.width / 2;
    if (d < best) { best = d; const k = Math.max(0, d) / Math.max(1e-3, d + trail.width / 2); lane = { x: door.x + (x - door.x) * k, z: door.z + (z - door.z) * k }; }
  }
  return { door, lane };
}

/**
 * A building's gable roof as something to climb over (the Gloam walks over the houses as a spider would): in the
 * building's own frame (`x`, `z`, `yaw`, as its model), the ridge runs along local x (`alongZ`: along local z), the
 * roof reaching `along` either side of the middle that way and `across` either side of the ridge the other way (eaves
 * included); its eaves `eaves` over the floor where the walls' half span `wall` ends, rising `rise` to the ridge. Heights
 * are over the building's floor (the ground under its middle, less 5 cm, as the models stand).
 */
export interface Roof { x: number; z: number; yaw: number; alongZ: boolean; along: number; across: number; wall: number; eaves: number; rise: number; surface?: HouseRoofSurface; heightScale?: number }

/** Imported buildings use their measured curved surfaces, including the chapel's long nave. */
function roofs(): Roof[] {
  const surfaces:Record<string,HouseRoofSurface & {along:number;across:number}>={...winterRoofs,...villageRoofs};
  const measured=(spot:CottageSpot,kind:string,size:number):Roof=>{
    const surface=surfaces[kind];
    return {x:spot.x,z:spot.z,yaw:spot.yaw,alongZ:true,along:surface.along*size,across:surface.across*size,
      wall:surface.across*size*.82,eaves:size*.43,rise:0,surface,heightScale:size};
  };
  const list=COTTAGES.map(c=>measured(c,'cottage',winterSize.cottage));
  for(const h of VILLAGE)list.push(measured(h,sites[h.seed]?.kind??houseKind(h),sites[h.seed]?.scale??winterScale(h)));
  list.push(measured(CHAPEL,'chapel',winterSize.chapel));
  list.push(measured(GUNNAR_HOUSE,cabin.kind,cabin.scale));
  return list;
}
export const ROOFS: readonly Roof[] = roofs();

/**
 * How high the roof over (x, z) stands over its floor (local metres), or -1 where (x, z) is not under `roof`: the gable's
 * slope, the eaves running on past the walls a little lower.
 */
export function roofHeight(roof: Roof, x: number, z: number): number {
  const dx = x - roof.x, dz = z - roof.z, c = Math.cos(roof.yaw), s = Math.sin(roof.yaw);
  const lx = dx * c - dz * s, lz = dx * s + dz * c, along = Math.abs(roof.alongZ ? lz : lx), across = Math.abs(roof.alongZ ? lx : lz);
  if (along > roof.along || across > roof.across) return -1;
  if (roof.surface) {
    const halfX = roof.alongZ ? roof.across : roof.along, halfZ = roof.alongZ ? roof.along : roof.across;
    const height = houseRoofHeight(roof.surface, (lx / halfX + 1) / 2, (lz / halfZ + 1) / 2);
    return height < 0 ? -1 : height * (roof.heightScale ?? 1);
  }
  return roof.eaves + roof.rise * (1 - across / roof.wall);
}

/** The buildings' footprints: the cottages, the village houses (their jettied upper storey included) and the chapel. */
function footprints(): Footprint[] {
  const list: Footprint[] = COTTAGES.map(c => ({ x: c.x, z: c.z, yaw: c.yaw, halfWidth: 1.84, halfDepth: 2.02, height: winterSize.cottage*.981 }));
  for (const h of VILLAGE) list.push({ x: h.x, z: h.z, yaw: h.yaw, halfWidth: h.width / 2 + 0.15, halfDepth: h.depth / 2 + (h.storeys === 2 ? 0.37 : 0.15), height: sites[h.seed]?.height??winterScale(h)*.981 });
  list.push({ x: CHAPEL.x,z: CHAPEL.z,yaw: CHAPEL.yaw,halfWidth:2.83,halfDepth:3.88,height:10.2 });
  list.push({...GUNNAR_HOUSE,halfWidth:cabin.width/2,halfDepth:cabin.depth/2,height:cabin.height});
  return list;
}

/**
 * Footpaths: from every village door to its lane through the woods (and from the chapel's), the path out of Old Jack's
 * yard through the gate in its fence, and the worn ways from the two yard cottages' steps to Old Jack. Drawn on the
 * ground only (see `propShadowMask`); plants and trees keep off them.
 */
export const PATHS: readonly { points: readonly Point[]; width: number }[] = [
  { width: 1.6, points: [{ x: 0.6, z: 38.6 }, { x: 0.4, z: 42.5 }, { x: 0.3, z: 45.3 }, { x: 0.3, z: 48.2 }] },
  { width: 1.3, points: [{ x: 10.0, z: 39.4 }, { x: 7.2, z: 38.4 }, { x: 4.0, z: 37.6 }, { x: 1.0, z: 37.4 }] },
  { width: 1.3, points: [{ x: -10.7, z: 38.9 }, { x: -7.4, z: 38.2 }, { x: -4.2, z: 37.7 }, { x: -1.0, z: 37.5 }] },
  {width:1.38,points:[{x:-8.43,z:11.1},{x:-8.15,z:12.22},{x:-7.36,z:13.05},{x:-6.68,z:14.2}]},
  // From each door out to its lane (a step out before it turns, so it leaves the door square).
  ...VILLAGE.map(house => {
    const { door, lane } = doorway(house), fx = Math.sin(house.yaw), fz = Math.cos(house.yaw);
    return { width: 1.1, points: [door, { x: door.x + fx * 0.9, z: door.z + fz * 0.9 }, lane] };
  }),
  (() => {
    const fx = Math.sin(CHAPEL.yaw), fz = Math.cos(CHAPEL.yaw), door = { x: CHAPEL.x + fx * 4.1, z: CHAPEL.z + fz * 4.1 };
    return { width: 1.3, points: [door, { x: door.x + fx * 4.2, z: door.z + fz * 4.2 + 0.6 }] };
  })(),
];

// Visual paths extend from the verge to the trail centre without changing
// the collision, route planner, or the authored positions of front doors.
export function pavedRoutes(trails:typeof TRAILS){
  const links=PATHS.slice(3).map(path=>{
    const end=path.points[path.points.length-1];
    let best=1.5*1.5,join:Point|undefined;
    for(const trail of trails)for(let i=1;i<trail.points.length;i++){
      const a=trail.points[i-1],b=trail.points[i],dx=b.x-a.x,dz=b.z-a.z;
      const t=Math.max(0,Math.min(1,((end.x-a.x)*dx+(end.z-a.z)*dz)/(dx*dx+dz*dz||1)));
      const x=a.x+dx*t,z=a.z+dz*t,d=(x-end.x)**2+(z-end.z)**2;
      if(d<best){best=d;join={x,z};}
    }
    return join&&best>.001?{width:path.width,points:[...path.points,join]}:path;
  });
  return [...footways,...haulLanes,...links,
    {width:1.3,points:[...PATHS[2].points,...PATHS[1].points.slice().reverse()]},
    {width:1.6,points:[{x:.6,z:37.45},...PATHS[0].points]},...trails];
}

/** Each footpath's bounds, so a point far from one skips its segments. */
const PATH_BOUNDS = PATHS.map(path => ({
  minX: Math.min(...path.points.map(p => p.x)), maxX: Math.max(...path.points.map(p => p.x)),
  minZ: Math.min(...path.points.map(p => p.z)), maxZ: Math.max(...path.points.map(p => p.z)),
}));

/** Distance to the nearest village footpath, minus its half width (negative on the path). */
export function pathDistance(x: number, z: number): number {
  let best = Infinity;
  for (let k = 0; k < PATHS.length; k++) {
    const path = PATHS[k], bounds = PATH_BOUNDS[k];
    // No nearer than its bounds: if that is no better than the best so far, its segments cannot be either.
    const reach = best + path.width / 2, ox = Math.max(bounds.minX - x, 0, x - bounds.maxX), oz = Math.max(bounds.minZ - z, 0, z - bounds.maxZ);
    if (reach < 0 || ox * ox + oz * oz >= reach * reach) continue;
    const points = path.points;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      best = Math.min(best, segmentDistance(x, z, a.x, a.z, b.x, b.z) - path.width / 2);
    }
  }
  return best;
}

/**
 * The village's light: each house's lit windows and porch warm the ground before its door, the chapel's windows its
 * yard, and the lamps theirs; every one belongs to its home (stolen and given back with it).
 */
function villageLights(): PropLight[] {
  const lights: PropLight[] = VILLAGE.map((house, home) => ({ ...doorway(house).door, radius: 4.2, intensity: 0.36 + house.lit * 0.08, height: 1.6, home }));
  lights.push({ x: CHAPEL.x + Math.sin(CHAPEL.yaw) * 7.5, z: CHAPEL.z + Math.cos(CHAPEL.yaw) * 7.5, radius: 4.6, intensity: 0.42, height: 2.2, home: VILLAGE.length });
  for (const lamp of VILLAGE_LAMPS) lights.push({ x: lamp.x, z: lamp.z, radius: 3.6, intensity: 0.42, height: 2.4, home: lamp.home });
  return lights;
}

const GLOAM_CLEAR = spread({ x: -2.2, z: -10.2 });

/** True inside the enlarged Old Well boss arena floor, kept free of procedural trees, rocks, logs and stumps. */
export function gloamArenaClearance(x: number, z: number, margin = 0): boolean {
  const dx = x - GLOAM_CLEAR.x, dz = z - GLOAM_CLEAR.z, r = 12.6 + margin;
  return dx * dx + dz * dz < r * r;
}

/**
 * True on the village's ground (each house and its yard, the chapel and its graves, the footpaths, and the Old Well
 * boss arena floor), where no tree, fern or grass grows. (The trees there are still thrown, so every other tree keeps
 * its place: see `plantTrees`.)
 */
export function villageClearance(x: number, z: number, grass = false): boolean {
  const yard = grass ? 3.25 : 4.4;
  if (gloamArenaClearance(x, z)) return true;
  for (const house of buildings) {
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz < Math.max(yard * yard,(house.width**2+house.depth**2)*.31)) return true;
    if (!grass && Math.abs(dx)<8 && Math.abs(dz)<8) {
      const s=Math.sin(house.yaw), c=Math.cos(house.yaw), forward=dx*s+dz*c;
      if(forward>0 && forward<house.depth/2+4 && Math.abs(dx*c-dz*s)<house.width/2+.65) return true;
    }
  }
  // The chapel: an oval from its back wall out over its graves.
  const c = Math.cos(CHAPEL.yaw), s = Math.sin(CHAPEL.yaw), dx = x - CHAPEL.x - s * 1.5, dz = z - CHAPEL.z - c * 1.5;
  const across = dx * c - dz * s, along = dx * s + dz * c;
  if (across * across / 49 + along * along / 110 < 1) return true;
  return pathDistance(x, z) < (grass ? .34 : .9);
}

/**
 * The imported chapel's walls, as pairs of circles (radius 1.3 m, one each side: how far across, how far along the nave
 * toward the tower), fitted to its walls at hip height by `output/probes/chapel-solids-fit.mjs` (Oct 11 2026): no wall
 * stands more than 0.2 m outside them and none reaches more than 0.41 m past a wall. The old hand-built chapel's five
 * circles left the imported tower's sides 1.1 m outside and stood 1.4 m past its back wall. Fit them again if the model
 * changes. The Gloam climbs the nave (along < 4.5), not the tower.
 */
const CHAPEL_SOLIDS: readonly (readonly [number, number])[] = [
  [1.35,-2.55],[1.35,-1.25],[1.35,0],[1.35,1.35],[1.35,2.6],
];

/**
 * Where the village stands solid (each house along its width, the chapel along its nave and round its tower, the lamp
 * posts): blocked last, after every seeded placement (see the `ForestMap` constructor).
 */
export function villageSolids(): Circle[] {
  const solids: Circle[] = [];
  for (const house of buildings) {
    if(sites[house.seed]){
      const r=Math.min(house.width,house.depth)*.48;
      const reach=Math.max(house.width,house.depth)/2-r*.85;
      const yaw=house.yaw-(house.depth>house.width?Math.PI/2:0);
      for(const d of [-reach,0,reach])solids.push({x:house.x+d*Math.cos(yaw),z:house.z-d*Math.sin(yaw),r,climb:true});
      continue;
    }
    const rx = Math.cos(house.yaw), rz = -Math.sin(house.yaw), r = Math.min(1.9, house.depth / 2 + 0.2), reach = house.width / 2 - r * 0.6;
    for (const along of [-reach, 0, reach]) solids.push({ x: house.x + rx * along, z: house.z + rz * along, r, climb: true });
  }
  const c = Math.cos(CHAPEL.yaw), s = Math.sin(CHAPEL.yaw);
  for (const [across, along] of CHAPEL_SOLIDS) for (const side of [-1, 1]) {
    const x = across * side;
    solids.push({ x: CHAPEL.x + c * x + s * along, z: CHAPEL.z - s * x + c * along, r: 1.3, climb: along < 4.5 });
  }
  for (const lamp of VILLAGE_LAMPS) solids.push({ x: lamp.x, z: lamp.z, r: 0.14 });
  return solids;
}

/**
 * The open ground beyond Old Jack's yard, past the wall (where the village stood until Oct 6 2026): fields, no woods.
 * Its outline is kept just as the village's was, so the seeded woods all round it did not move.
 */
const FIELD_PLOTS: readonly Point[] = [
  { x: -27.5, z: 50.6 }, { x: -20.6, z: 49.6 }, { x: -13.4, z: 50.4 }, { x: -5.8, z: 51.4 }, { x: 2.4, z: 52.2 }, { x: 17.2, z: 50.4 },
  { x: 24.4, z: 49.8 }, { x: 31.0, z: 52.6 }, { x: -24.0, z: 58.4 }, { x: 0.6, z: 59.6 }, { x: 9.6, z: 58.2 }, { x: 20.8, z: 58.6 },
];
export function fieldClearance(x: number, z: number): boolean {
  if (z > 45.6 && z < 53 && Math.abs(x) < 30) return true;
  for (const plot of FIELD_PLOTS) { const dx = x - plot.x, dz = z - plot.z; if (dx * dx + dz * dz < 4.4 * 4.4) return true; }
  const dx = x + 11.4, dz = z - 61.4 + 1.5;
  return dx * dx / 49 + dz * dz / 110 < 1;
}

/** How far from a trail's tread a fence stops, leaving an opening for the path. */
const FENCE_GATE = 0.55;

/**
 * A fence's runs between the trails it crosses: walked in 0.2 m steps, broken wherever a trail's tread is within
 * `FENCE_GATE`, each run keeping its own ends and the line's corners.
 */
function fenceSpans(points: readonly Point[], site: { trailDistance(x: number, z: number): number }): Point[][] {
  const spans: Point[][] = [];
  let run: Point[] = [], last: Point | null = null;
  const close = (): void => { if (last && run[run.length - 1] !== last) run.push(last); if (run.length > 1) spans.push(run); run = []; last = null; };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const point = { x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps };
      if (site.trailDistance(point.x, point.z) < FENCE_GATE) { close(); continue; }
      if (!run.length || k === steps) run.push(point);
      last = point;
    }
  }
  close();
  return spans;
}

const SIGNPOST: SignpostSpot = { x: -1.9, z: 18.3, arms: [Math.PI + 0.1, -Math.PI / 2 - 0.15, Math.PI / 2 + 0.3] };
/** The scarecrow's post at the Bramble Patch: the one place its cutscenes, lore and sight-line read from. */
export const SCARECROW: ScarecrowSpot = { x: -18.2, z: 7.4, yaw: 0.6 };
/** An abandoned human-sized cup makes the crew's small scale clear on the first trip to the brook. */
export const TEACUPS: readonly TeacupSpot[] = [{ x: -6.2, z: 11.6, yaw: -0.25 }];

/** Kept free of stones where the teacup stands (it is not solid ground, so placement would not see it otherwise). */
export function teacupClearance(x: number, z: number, margin = 0): boolean {
  for (const cup of TEACUPS) { const dx = x - cup.x, dz = z - cup.z; if (dx * dx + dz * dz < (1.5 + margin) ** 2) return true; }
  return false;
}
/** Room every authored prop needs, kept free of trees. */
const AUTHORED_CLEAR: Circle[] = [
  ...COTTAGES.map(c => ({ x: c.x, z: c.z, r: 4.6 })),
  { x: SIGNPOST.x, z: SIGNPOST.z, r: 1.2 },
  { x: SCARECROW.x, z: SCARECROW.z, r: 1.4 },
  ...TEACUPS.map(c => ({ x: c.x, z: c.z, r: 2.4 })),
];

/** True where an authored prop stands, so no tree grows there. */
export function propClearance(x: number, z: number): boolean {
  if (authoredClearance(x, z)) return true;
  for (const c of AUTHORED_CLEAR) { const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < c.r * c.r) return true; }
  return false;
}

/** What the props need from the map while they are placed. */
interface PropSite {
  readonly trails: readonly { points: Point[]; width: number }[];
  trailDistance(x: number, z: number): number;
  clearingWeight(x: number, z: number): number;
  waterAt(x: number, z: number, margin?: number): unknown;
  inBounds(x: number, z: number, margin?: number): boolean;
  isClear(x: number, z: number, radius: number): boolean;
  readonly lanterns: readonly { x: number; z: number }[];
}

/** Lay out the props, blocking what is solid through `block`. Deterministic. */
export function planProps(site: PropSite, block: (circle: Circle) => void, random: Random): PropPlan {
  for (const footprint of PLACE_FOOTPRINTS) block(footprint);
  const plan: PropPlan = { cottages: COTTAGES, houses: VILLAGE, lamps: VILLAGE_LAMPS, chapel: CHAPEL, fences: [], signposts: [SIGNPOST], logs: [], stumps: [], scarecrows: [SCARECROW], crows: [], teacups: TEACUPS, lights: [], footprints: footprints() };

  // (The teacup is not solid ground any more: it can be pushed away, see `src/items/teacup.ts`.)
  // Cottages: solid, and their windows and porch lanterns warm the ground in front.
  for (const cottage of COTTAGES) {
    const fx = Math.sin(cottage.yaw), fz = Math.cos(cottage.yaw), rx = Math.cos(cottage.yaw), rz = -Math.sin(cottage.yaw);
    for (const along of [-.58, 0, .58]) block({ x: cottage.x + rx * along, z: cottage.z + rz * along, r: 1.95, climb: true });
    plan.lights.push({ cottage:COTTAGES.indexOf(cottage), x: cottage.x + fx * 2.6, z: cottage.z + fz * 2.6, radius: 5, intensity: 0.55, height: 1.7 });
  }
  plan.lights.push(...villageLights());
  planFences(plan, site, block);
  block({ x: SIGNPOST.x, z: SIGNPOST.z, r: 0.18 });
  block({ x: SCARECROW.x, z: SCARECROW.z, r: 0.25 });
  perchCrows(plan);
  // (The logs draw from `random` first, then the stumps: the woods depend on that order.)
  placeLogs(plan, site, block, random);
  placeStumps(plan, site, block, random);
  return plan;
}

/**
 * A crooked fence round the north side of the Crooked Fence clearing. (The village fence behind Old Jack's yard is gone:
 * the stone wall round the woods runs there now, see `stone-wall.ts`.)
 */
function planFences(plan: PropPlan, site: PropSite, block: (circle: Circle) => void): void {
  const arc: Point[] = [];
  for (let i = 0; i <= 7; i++) { const a = -2.75 + i * 0.3; arc.push(spread({ x: 22 + Math.cos(a) * 8.3, z: 10 + Math.sin(a) * 8.3 })); }
  // (Crows perch on it by index, see `perchCrows`.)
  plan.fences.push({ points: arc, seed: 2, spans: fenceSpans(arc, site) });
  // Each run of fence blocks along its whole length, ends included (the openings are where the trails go through).
  for (const fence of plan.fences) for (const span of fence.spans) {
    for (let i = 1; i < span.length; i++) {
      const a = span[i - 1], b = span[i], length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(length / 0.36));
      for (let k = i === 1 ? 0 : 1; k <= steps; k++) block({ x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps, r: 0.17, low: 1.05 });
    }
  }
}

/** Crows: on the signpost, the scarecrow's arm and a few fence posts. */
function perchCrows(plan: PropPlan): void {
  plan.crows.push({ x: SIGNPOST.x, y: 2.08, z: SIGNPOST.z, yaw: 2.2 });
  plan.crows.push({ x: SCARECROW.x + Math.cos(SCARECROW.yaw) * 0.55, y: 2.44, z: SCARECROW.z - Math.sin(SCARECROW.yaw) * 0.55, yaw: SCARECROW.yaw + 1.2 });
  for (const [index, yaw] of [[2, -0.6], [5, 2.4]] as const) {
    const p = plan.fences[0].points[index];
    plan.crows.push({ x: p.x, y: 1.2, z: p.z, yaw });
  }
  // And one on the wall behind Old Jack's yard, by the cottage of Granny's neighbour.
  plan.crows.push({ x: -6, y: 0.98, z: 45.76, yaw: 0.3 });
}

/** Whether (x, z) is within `reach` of a lantern. */
function nearLantern(site: PropSite, x: number, z: number, reach: number): boolean {
  for (const lantern of site.lanterns) { const dx = x - lantern.x, dz = z - lantern.z; if (dx * dx + dz * dz < reach * reach) return true; }
  return false;
}

/** Fallen logs along the tops of the trail banks, roughly following the trail. */
function placeLogs(plan: PropPlan, site: PropSite, block: (circle: Circle) => void, random: Random): void {
  for (const trail of site.trails) {
    for (let i = 1; i < trail.points.length && plan.logs.length < 12; i++) {
      if (random.next() < 0.35) continue;
      const a = trail.points[i - 1], b = trail.points[i], t = random.range(0.3, 0.7), length = random.range(2.2, 3.6), radius = random.range(0.2, 0.32);
      const ux = b.x - a.x, uz = b.z - a.z, run = Math.hypot(ux, uz), side = random.next() < 0.5 ? -1 : 1, offset = trail.width / 2 + random.range(2.2, 3.4);
      const x = a.x + ux * t - (uz / run) * offset * side, z = a.z + uz * t + (ux / run) * offset * side;
      const yaw = Math.atan2(ux, uz) + Math.PI / 2 + random.range(-0.35, 0.35);
      const dx = Math.sin(yaw + Math.PI / 2), dz = Math.cos(yaw + Math.PI / 2);
      let clear = site.inBounds(x, z, 3) && site.clearingWeight(x, z) < 0.1 && !site.waterAt(x, z, 0.6) && !nearLantern(site, x, z, 3);
      for (let s = -0.5; clear && s <= 0.5; s += 0.25) {
        const px = x + dx * s * length, pz = z + dz * s * length;
        clear = site.isClear(px, pz, radius + 0.3) && site.trailDistance(px, pz) > 1;
      }
      if (!clear) continue;
      // (Where a village home stands now it still blocks, so every stump after keeps its place, but is not drawn.)
      if (!villageClearance(x, z)) plan.logs.push({ x, z, yaw, length, radius });
      for (let s = -0.4; s <= 0.41; s += 0.2) block({ x: x + dx * s * length, z: z + dz * s * length, r: radius + 0.05, low: radius * 2 });
    }
  }
}

/** Old stumps here and there beside the trails. */
function placeStumps(plan: PropPlan, site: PropSite, block: (circle: Circle) => void, random: Random): void {
  // (Counted as placed, drawn or not: one under a village home must not send the search on for another.)
  let placed = 0;
  for (let attempt = 0; attempt < 220 && placed < 14; attempt++) {
    const trail = site.trails[random.int(0, site.trails.length)], i = random.int(1, trail.points.length);
    const a = trail.points[i - 1], b = trail.points[i], t = random.next(), side = random.next() < 0.5 ? -1 : 1;
    const ux = b.x - a.x, uz = b.z - a.z, run = Math.hypot(ux, uz), offset = trail.width / 2 + random.range(1.4, 4.5);
    const x = a.x + ux * t - (uz / run) * offset * side, z = a.z + uz * t + (ux / run) * offset * side;
    const radius = random.range(0.3, 0.55);
    if (!site.inBounds(x, z, 2) || site.clearingWeight(x, z) > 0.1 || site.waterAt(x, z, 0.5) || nearLantern(site, x, z, 2.5) || site.trailDistance(x, z) < 1 || !site.isClear(x, z, radius + 0.35)) continue;
    const height = random.range(0.3, 0.6);
    placed++;
    if (!villageClearance(x, z)) plan.stumps.push({ x, z, radius, height });
    block({ x, z, r: radius, low: height });
  }
}
