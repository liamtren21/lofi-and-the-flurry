import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { NightRender } from '../render/night-material.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import type { ForestMap } from '../world/forest-map.js';
import { Random } from '../util/random.js';
import { BRAMBLE_PLANS, type Brambles, type BramblePlan } from './brambles.js';
import { CaneBuilder, FirBuilder, EMBER, perMesh, briarMaterial, caneMaterial, tagGround } from './briars.js';

/**
 * The thorn rings round the harvest clearings (the Thornwood's walls and knots are ThornwoodView's): a dense 3D ring
 * of cambered briar crowns, low skirt banks, and arching 3D thorny canes (`cane` and `archCane`), smouldering in its
 * roots and glowing bright as the crew burns it before sinking away underground. Every ring shares one pair of
 * materials, each mesh carrying its own heat, fall and char (`userData`). Materials belong to NightRender.
 */
export class BrambleView {
  private readonly hedges = new Map<number, THREE.Mesh[]>();

  private readonly rise = TSL.uniform(1);

  constructor(map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const heat = perMesh('heat'), fall = perMesh('fall'), burnt = perMesh('burnt'), base = TSL.attribute<'float'>('base', 'float');
    const grown = TSL.smoothstep(0.08, 0.55, this.rise);
    const rawHeight = TSL.float(1).sub(fall).mul(grown);
    const sink = TSL.float(1).sub(rawHeight).mul(0.28);
    const position = TSL.vec3(TSL.positionLocal.x, base.sub(sink).add(TSL.positionLocal.y.sub(base).mul(grown).sub(fall.mul(2.8))), TSL.positionLocal.z);
    const glow = EMBER.mul(heat.mul(TSL.float(1.3).sub(TSL.positionLocal.y.sub(base).mul(0.5)).clamp(0.18, 1.3)));
    const crownMaterial = briarMaterial(night, position, glow, 'Harvest thorns', burnt);
    const canesMaterial = caneMaterial(night, position, glow, burnt, null, 'Harvest thorn canes');
    for (const plan of BRAMBLE_PLANS) {
      if (plan.kind !== 'ring') continue;
      const { crowns, canes } = ringThicket(map, plan);
      const crownMesh = new THREE.Mesh(crowns, crownMaterial);
      crownMesh.name = plan.name;
      const caneMesh = new THREE.Mesh(canes, canesMaterial);
      caneMesh.name = `${plan.name} canes`;
      for (const mesh of [crownMesh, caneMesh]) { Object.assign(mesh.userData, { heat: 0, fall: 0, burnt: 0 }); parent.add(mesh); releaseOnceDrawn(mesh); }
      this.hedges.set(plan.id, [crownMesh, caneMesh]);
    }
  }

  update(brambles: Brambles, time = 0, rise = 1): void {
    this.rise.value = rise;
    const risen = rise > 0.005;
    for (const barrier of brambles.list) {
      const meshes = this.hedges.get(barrier.id);
      if (!meshes) continue;
      const visible = risen && (!barrier.cleared || barrier.clearTime < 1.4);
      const smoulder = barrier.active ? 0.065 + 0.035 * Math.sin(time * 2.4 + barrier.id) : 0.025 + 0.012 * Math.sin(time * 1.8 + barrier.id);
      const heat = barrier.cleared ? Math.max(0, 0.95 - barrier.clearTime * 0.5) : Math.max(smoulder, barrier.progress * 0.75 * (0.85 + 0.15 * Math.sin(time * 13)));
      for (const mesh of meshes) {
        mesh.visible = visible;
        const shading = mesh.userData as Record<string, number>;
        shading.burnt = barrier.cleared ? 1 : Math.min(1, barrier.progress * 1.2);
        shading.fall = barrier.cleared ? Math.min(1, barrier.clearTime / 1.4) ** 2 : 0;
        shading.heat = heat;
      }
    }
  }

  dispose(): void {
    for (const meshes of this.hedges.values()) for (const mesh of meshes) { mesh.removeFromParent(); mesh.dispatchEvent({ type: 'dispose' }); mesh.geometry.dispose(); }

  }
}

/**
 * A ring of briar clumps round a clearing: cambered flanking crowns, low outer skirt banks, angled cross-crowns, and
 * arching 3D thorny canes (`cane` and `archCane`) all round the ring in world space.
 */
function ringThicket(map: ForestMap, plan: BramblePlan): { crowns: THREE.BufferGeometry; canes: THREE.BufferGeometry } {
  const builder = new FirBuilder(), kit = new CaneBuilder(), random = new Random(plan.id * 811 + 5);
  const count=Math.ceil(2*Math.PI*plan.r/1.04);
  for(let i=0;i<count;i++){
    const a=i*2*Math.PI/count,r=plan.r+random.range(-.09,.09);
    builder.fir(map,kit,random,plan.x+Math.sin(a)*r,plan.z+Math.cos(a)*r,random.range(1.36,1.94),.72);
  }
  const crowns = builder.take(), [canes] = kit.take();
  tagGround(crowns, map, null); tagGround(canes, map, null);
  return { crowns, canes };
}
