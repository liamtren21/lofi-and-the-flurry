import { loadProjectModel } from '../render/imported-model.js';
import * as TSL from 'three/tsl';
import * as THREE from 'three';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from './forest-map.js';
import { AUTHORED_PLACES, GARDEN_WALLS, type GardenWall, type PlaceKind } from './authored-places.js';
import { PropModelKit, PALETTE as C } from './prop-model-kit.js';
import { forgottenPicnic, harvestCart, harvestGateway, keeperSupplies } from './harvest-models.js';
import { moonGarden, wishingWell } from './woodland-models.js';
import { hollowElder } from './elder-model.js';
import { Random } from '../util/random.js';
import { propMaterial } from './prop-material.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

const BUILDERS: Record<PlaceKind, (kit: PropModelKit) => void> = {
  gateway: harvestGateway, cart: harvestCart, well: wishingWell, graves: moonGarden,
  stump: hollowElder, picnic: forgottenPicnic, supplies: keeperSupplies,
};

/** Stones step with the ground, with missing coping and a few slumped pieces at each end. */
function gardenWall(kit: PropModelKit, wall: GardenWall, map: ForestMap): void {
  const random = new Random(wall.seed * 733);
  kit.frame(0, 0, 0);
  for (let i = 1; i < wall.points.length; i++) {
    const a = wall.points[i - 1], b = wall.points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.ceil(length / 0.67), yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const courses = Math.max(2, Math.round(wall.height / 0.22));
    for (let row = 0; row < courses; row++) for (let k = 0; k < count; k++) {
      if (row === courses - 1 && random.next() < 0.17) continue;
      const t = Math.min(1, (k + 0.35 + row % 2 * 0.35) / count), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      kit.stone([0.38 + random.range(0, 0.07), 0.145, 0.3], [x, map.ground(x, z) + 0.08 + row * 0.22, z],
        k % 3 ? C.stone : '#9a9479', yaw + Math.PI / 2 + random.range(-0.07, 0.07));
    }
  }
}

/** One static batch per place, wall or outcrop, with one shared material and ordinary frustum culling. */
export class AuthoredView {
  gatewayReady:Promise<void>=Promise.resolve();
  private gate?: THREE.Group;
  readonly gateFocus=TSL.uniform(new THREE.Vector4(0,0,0,0));
  private disposed = false;
  private readonly meshes: THREE.Mesh[] = [];

  constructor(map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const material = propMaterial(night, 'Authored woodland props', 1.25);
    const kit = new PropModelKit();
    const finish = (name: string): void => {
      const mesh = new THREE.Mesh(kit.take(), material);
      mesh.name = name; mesh.matrixAutoUpdate = false;
      parent.add(mesh); this.meshes.push(mesh);
      releaseOnceDrawn(mesh);
    };
    try {
      for (const place of AUTHORED_PLACES) {
        if (['gateway','picnic','well','stump','cart','supplies','graves'].includes(place.kind)) continue;
        // Settled a little toward the lowest ground under it, so on a slope it sits in the ground instead of over it.
        kit.frame(place.x, map.settleUnder(place.x, place.z, 1.3, 1.3, place.yaw, 0.75, 0.22), place.z, place.kind==='gateway'?place.yaw+Math.PI:place.yaw);
        BUILDERS[place.kind](kit); finish(place.name);
      }
      GARDEN_WALLS.forEach((wall, i) => { gardenWall(kit, wall, map); finish(`Old garden wall ${i + 1}`); });
    } finally { kit.dispose(); }
  }

  dispose(): void {
    this.disposed = true;
    this.gate?.removeFromParent();
    for (const mesh of this.meshes) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    this.meshes.length = 0;
  }
}
