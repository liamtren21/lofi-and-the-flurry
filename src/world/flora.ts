import type { ForestMap } from './forest-map.js';
import { Random } from '../util/random.js';
import { authoredClearance } from './authored-places.js';
import { COTTAGES, SCARECROW, TEACUPS, pathDistance, villageClearance } from './props.js';
import { plantAuthoredGardens } from './authored-flora.js';
import { segmentDistance } from '../util/math.js';

/** One planted thing: where, turned how, how big, and a 0..1 shade the shader turns into its colour. */
export interface Placement { x: number; y: number; z: number; yaw: number; scale: number; tint: number }

export interface FloraPlan {
  ferns: Placement[];
  broadLeaves: Placement[];
  /** Big leaves along the trail edges, taller than a Wick: they frame the near side of the view as the crew passes. */
  giantLeaves: Placement[];
  /** Not drawn (the grass is `GrassField`'s): still placed, so every plant planned after keeps its place. */
  grass: Placement[];
  toadstools: Placement[];
  flowers: Placement[];
  leaves: Placement[];
  pebbles: Placement[];
  /** The scarecrow's corn, hills of it in rows round its post (`plantCorn`). */
  corn: Placement[];
}

const SPACING = 1.15;

/**
 * Where the taller plants may grow: not in the Hearth's yard, on a cottage's doorstep or path, in the village or
 * on its footpaths, in the scarecrow's sightline, at a lantern's foot, in a pumpkin patch or on an authored place.
 */
function plantableAt(map: ForestMap): (x: number, z: number) => boolean {
  const patches = map.patchesFor(99), hearth = map.hearth;
  return (x: number, z: number): boolean => {
    if (authoredClearance(x, z, 0.08)) return false;
    const hx = x - hearth.x, hz = z - hearth.z;
    if (hx * hx + hz * hz < 8.5 * 8.5) return false;
    // A cottage's door step and the path up to it stay clear (Granny stands there).
    for (const cottage of COTTAGES) {
      const dx = x - (cottage.x + Math.sin(cottage.yaw) * 3), dz = z - (cottage.z + Math.cos(cottage.yaw) * 3);
      if (dx * dx + dz * dz < 2.7 * 2.7) return false;
    }
    if (villageClearance(x, z) || pathDistance(x, z) < 0.35) return false;
    // Nothing grows where the teacup stands (it is not solid ground: it can be pushed away).
    for (const cup of TEACUPS) { const dx = x - cup.x, dz = z - cup.z; if (dx * dx + dz * dz < 1.9 * 1.9) return false; }
    // The opening films the scarecrow's post from low in the field: keep that sightline open.
    if (segmentDistance(x, z, SCARECROW.x, SCARECROW.z, -14.8, 11.0) < 1.15) return false;
    for (const lantern of map.lanterns) {
      const dx = x - lantern.x, dz = z - lantern.z, reach = lantern.beacon ? 4 : 1.6;
      if (dx * dx + dz * dz < reach * reach) return false;
    }
    for (const patch of patches) {
      const dx = x - patch.x, dz = z - patch.z, reach = patch.radius + 1.4;
      if (dx * dx + dz * dz < reach * reach) return false;
    }
    return true;
  };
}

/**
 * Where the forest's set dressing grows, decided once from the map: ferns crowd the roots of trees and the tops of
 * the trail banks; broad leaves line path edges and pond shores; grass fills the clearings; toadstools cluster at
 * trunks (now and then a giant one); flowers dot the banks; fallen leaves and pebbles litter the floor and the
 * trails. Nothing grows on water, in the Hearth's yard, at a lantern or in a pumpkin patch; tall plants keep off
 * the trails. Purely visual: nothing here blocks anyone.
 */
export function planFlora(map: ForestMap): FloraPlan {
  const plan: FloraPlan = { ferns: [], broadLeaves: [], giantLeaves: [], grass: [], toadstools: [], flowers: [], leaves: [], pebbles: [], corn: [] };
  const random = new Random(9173);
  const kept = plantableAt(map);
  const put: Put = (list, x, z, scale, sink = 0) => {
    list.push({ x, y: map.ground(x, z) - sink * scale, z, yaw: random.range(0, Math.PI * 2), scale, tint: random.next() });
  };
  // (One stream of random numbers through every phase, in this order: the plan depends on it.)
  const grow = { map, plan, random, kept, put };
  growFloor(grow);
  growShores(grow);
  growBrookBanks(grow);
  growToadstools(grow);
  plantAuthoredGardens(plan, map);
  plantCorn(plan, map);
  plan.toadstools=plan.toadstools.filter(p=>segmentDistance(p.x,p.z,-13.3,12.59,-6.35,14.08)>1.45+1.25*p.scale);
  // Keep Mor Mus and the gift sleigh clear without changing the forest's random seed.
  for(const key of ['ferns','broadLeaves','giantLeaves','grass','flowers'] as const)
    plan[key]=plan[key].filter(p=>
      (p.x-map.hearth.x-5.1)**2+(p.z-map.hearth.z+6.3)**2>2.8**2 &&
      segmentDistance(p.x,p.z,-13.3,12.59,-6.35,14.08)>1.22+1.35*p.scale);
  return plan;
}

/**
 * The corn the scarecrow guards (Oct 12 2026: Granny's legend says it "stands guard in the corn", and the field round its
 * post was bare grass). Hills of corn in rough rows across its back and out to its sides, the post itself and its front
 * left open; never on a trail, in a tree's or a rock's place, by lantern 1, or across the opening's lenses on it. Its own
 * random stream, planted last: every other plant keeps its place. Purely visual (it parts round whoever walks in).
 */
function plantCorn(plan: FloraPlan, map: ForestMap): void {
  const random = new Random(5021), fx = Math.sin(SCARECROW.yaw), fz = Math.cos(SCARECROW.yaw), rx = fz, rz = -fx;
  const lantern = map.lanterns[1];
  // (Where the opening's lenses stand to film it: the legend's wide, its close-up, the pop off the pole.)
  const lenses: readonly (readonly [number, number])[] = [[-21.2, 13.85], [-16.85, 9.4], [SCARECROW.x + Math.sin(SCARECROW.yaw - 0.42) * 3.7, SCARECROW.z + Math.cos(SCARECROW.yaw - 0.42) * 3.7]];
  for (let row = -5; row <= 1; row++) for (let col = -9; col <= 9; col++) {
    const along = row * 0.78 + random.range(-0.12, 0.12), side = col * 0.5 + random.range(-0.14, 0.14), gap = random.next();
    // The front rows only out at its sides (it looks over them), and now and then a hill missing.
    if (gap < 0.12 || (row >= 0 && Math.abs(side) < 2.2) || Math.hypot(along, side) < 1.25) continue;
    const x = SCARECROW.x + fx * along + rx * side, z = SCARECROW.z + fz * along + rz * side;
    if (map.trailDistance(x, z) < 0.6 || map.waterAt(x, z, 0.3) || !map.isClear(x, z, 0.35)) continue;
    if (lantern && (x - lantern.x) ** 2 + (z - lantern.z) ** 2 < 2.4 * 2.4) continue;
    if (lenses.some(([lx, lz]) => segmentDistance(x, z, lx, lz, SCARECROW.x, SCARECROW.z) < 1.0 && (x - SCARECROW.x) ** 2 + (z - SCARECROW.z) ** 2 > 1.5 * 1.5)) continue;
    plan.corn.push({ x, y: map.ground(x, z), z, yaw: random.range(0, Math.PI * 2), scale: random.range(0.82, 1.05), tint: random.next() });
  }
}

/** Add a placement to a list, `sink` (of its scale) into the ground. */
type Put = (list: Placement[], x: number, z: number, scale: number, sink?: number) => void;
/** What every phase of the planting shares: the map, the plan so far, the one random stream, where plants may grow and how to put one. */
interface Planting { map: ForestMap; plan: FloraPlan; random: Random; kept: (x: number, z: number) => boolean; put: Put }

/** The forest floor, cell by cell: litter and pebbles everywhere, grass, ferns, broad and giant leaves and flowers where they may grow. */
function growFloor(planting: Planting): void {
  const { map, plan, random, kept, put } = planting;
  const minX = map.heightOrigin.x + 1, minZ = map.heightOrigin.z + 1;
  const maxX = map.heightOrigin.x + map.heightColumns - 2, maxZ = map.heightOrigin.z + map.heightRows - 2;
  for (let gz = minZ; gz < maxZ; gz += SPACING) for (let gx = minX; gx < maxX; gx += SPACING) {
    const x = gx + random.range(-0.45, 0.45) * SPACING, z = gz + random.range(-0.45, 0.45) * SPACING;
    if (map.waterAt(x, z, 0.25)) continue;
    const trail = map.trailDistance(x, z), clearing = map.clearingWeight(x, z), open = kept(x, z);
    const roots = 1 - map.treeShade(x, z), outside = !map.inBounds(x, z, 0);
    // Litter everywhere: thinner on the trodden trails.
    if (random.next() < (trail < 0 ? 0.35 : 0.8)) put(plan.leaves, x + random.range(-0.4, 0.4), z + random.range(-0.4, 0.4), random.range(0.8, 1.35));
    if (trail < 0.7 && random.next() < 0.55) put(plan.pebbles, x + random.range(-0.4, 0.4), z + random.range(-0.4, 0.4), random.range(0.035, 0.09), 0.3);
    if (!open) continue;
    growLow(planting, x, z, trail, clearing, roots, outside);
    growLeaves(planting, x, z, trail, clearing);
  }
}

/** An open cell of the floor, first: grass, and ferns on the banks, at the roots and outside the bounds. */
function growLow({ map, plan, random, put }: Planting, x: number, z: number, trail: number, clearing: number, roots: number, outside: boolean): void {
  if (trail > -0.1 && random.next() < (clearing > 0.3 ? 0.65 : 0.4) * (roots > 0.3 ? 0.5 : 1)) put(plan.grass, x, z, random.range(0.7, 1.3));
  if (trail > 0.55 && clearing < 0.35) {
    const bank = trail > 0.8 && trail < 4 ? 0.36 : 0;
    if (random.next() < 0.07 + roots * 0.35 + bank + (outside ? 0.1 : 0) && map.isClear(x, z, 0.2)) put(plan.ferns, x, z, random.range(0.85, 1.6) * (outside ? 1.25 : 1));
  }
}

/** Then: broad or giant leaves by the paths, and now and then flowers. */
function growLeaves({ map, plan, random, put }: Planting, x: number, z: number, trail: number, clearing: number): void {
  if (trail > 0.2 && trail < 2.8 && clearing < 0.5 && random.next() < 0.16 && map.isClear(x, z, 0.25)) put(plan.broadLeaves, x, z, random.range(0.75, 1.3));
  else if (trail > 0.9 && trail < 3.2 && clearing < 0.3 && random.next() < 0.07 && map.isClear(x, z, 0.6)) put(plan.giantLeaves, x, z, random.range(1.7, 2.5));
  if (trail > 0.4 && (clearing > 0.15 || trail < 3) && random.next() < 0.045) {
    const count = random.int(1, 3);
    for (let i = 0; i < count; i++) put(plan.flowers, x + random.range(-0.5, 0.5), z + random.range(-0.5, 0.5), random.range(0.8, 1.25));
  }
}

/** Broad leaves crowd the pond shores. */
function growShores({ map, plan, random, kept, put }: Planting): void {
  for (const pond of map.ponds) {
    const ring = Math.ceil((pond.rx + pond.rz) * 3);
    for (let i = 0; i < ring; i++) {
      if (random.next() < 0.45) continue;
      const a = i / ring * Math.PI * 2 + random.range(-0.1, 0.1), d = random.range(1.12, 1.45), cos = Math.cos(pond.yaw), sin = Math.sin(pond.yaw);
      const lx = Math.cos(a) * pond.rx * d, lz = Math.sin(a) * pond.rz * d, x = pond.x + lx * cos - lz * sin, z = pond.z + lx * sin + lz * cos;
      if (kept(x, z) && map.isClear(x, z, 0.25)) put(plan.broadLeaves, x, z, random.range(0.7, 1.15));
    }
  }
}

/** The brook's banks: broad leaves and grass leaning over the water, none on the footbridge. */
function growBrookBanks({ map, plan, random, kept, put }: Planting): void {
  const brook = map.stream;
  for (let i = 0; i < brook.points.length; i += 2) {
    const nx = brook.across[i].x, nz = brook.across[i].z;
    for (const side of [-1, 1]) {
      const reach = brook.half * random.range(1.2, 1.7), x = brook.points[i].x + nx * side * reach, z = brook.points[i].z + nz * side * reach;
      if (map.onBridge(x, z) || !kept(x, z) || map.trailDistance(x, z) < 0.3) continue;
      const roll = random.next();
      if (roll < 0.45 && map.isClear(x, z, 0.25)) put(plan.broadLeaves, x, z, random.range(0.7, 1.2));
      else if (roll < 0.85) put(plan.grass, x, z, random.range(0.8, 1.3));
    }
  }
}

/** Toadstools in rings at the roots of some trees; one ring in a dozen holds a giant. */
function growToadstools({ map, plan, random, kept, put }: Planting): void {
  for (const tree of map.trees) {
    if (random.next() > 0.13) continue;
    const count = random.int(1, 4), angle = random.range(0, Math.PI * 2), giant = random.next() < 0.08;
    for (let i = 0; i < count; i++) {
      const a = angle + random.range(-0.8, 0.8), d = tree.trunk + random.range(0.35, 1.4);
      const x = tree.x + Math.cos(a) * d, z = tree.z + Math.sin(a) * d;
      if (map.waterAt(x, z, 0.3) || map.trailDistance(x, z) < 0.4 || !kept(x, z)) continue;
      put(plan.toadstools, x, z, giant && i === 0 ? random.range(2.6, 3.4) : random.range(0.6, 1.6));
    }
  }
}

