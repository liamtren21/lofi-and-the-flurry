import { HaloPool } from '../render/halo-pool.js';
import { amber } from './warm-lights.js';
import {dressVillage,snowFriend} from './christmas.js';
import { PUZZLES } from '../items/puzzle-plan.js';
import { puzzleDecor } from './puzzle-model.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import type { ForestMap } from './forest-map.js';
import { HOMES, type FenceLine, type LogSpot, type ScarecrowSpot, type SignpostSpot, type StumpSpot } from './props.js';
import type { NightRender } from '../render/night-material.js';
import type { PropCaster } from './prop-casters.js';
import { mergeGeometries } from '../render/shapes.js';
import { Random, hash2 } from '../util/random.js';
import { TeacupView } from './teacup-view.js';
import { AuthoredView } from './authored-view.js';
import { propMaterial } from './prop-material.js';
import { propMotion, sway } from './prop-motion.js';
import { perchedCrow } from './perched-crow.js';
import { endgrainDetails } from './woodwork-details.js';
import { stoneWall } from './stone-wall.js';

import { at, BARK, BEAM, box, BRASS, BURLAP, child, clearBoxCache, COAT, FENCE_WOOD, frame, HEARTWOOD, Kit, mossy, STRAW, weathered, WOOD, WOOD_LIGHT } from './prop-kit.js';
import { type Chimney } from './village-model.js';
import { HouseView, type HouseSources } from './house-assets.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

/** A fence, run by run (a trail through it leaves an opening between two stout gate posts: see `fenceSpans`). */
function fence(kit: Kit, line: FenceLine, map: ForestMap): void {
  const random = new Random(500 + line.seed), wood = weathered(FENCE_WOOD, 0.4, line.seed);
  const first = line.points[0], end = line.points[line.points.length - 1];
  for (const span of line.spans) {
    const posts: THREE.Vector3[] = [];
    for (let i = 1; i < span.length; i++) {
      const a = span[i - 1], b = span[i], length = Math.hypot(b.x - a.x, b.z - a.z), count = Math.max(1, Math.round(length / 1.6));
      for (let k = i === 1 ? 0 : 1; k <= count; k++) {
        const x = a.x + (b.x - a.x) * k / count + random.range(-0.06, 0.06), z = a.z + (b.z - a.z) * k / count + random.range(-0.06, 0.06);
        posts.push(new THREE.Vector3(x, map.ground(x, z), z));
      }
    }
    posts.forEach((post, index) => {
      // The posts either side of an opening are gate posts: thicker, taller, with a cap.
      const atEnd = index === 0 || index === posts.length - 1;
      const gate = atEnd && Math.hypot(post.x - first.x, post.z - first.z) > 0.3 && Math.hypot(post.x - end.x, post.z - end.z) > 0.3;
      const lean = gate ? random.range(-0.03, 0.03) : random.range(-0.09, 0.09), roll = gate ? 0 : random.range(-0.09, 0.09);
      const height = gate ? random.range(1.32, 1.42) : random.range(1.02, 1.18), thick = gate ? 0.17 : 0.11;
      kit.add(box(thick, height, thick), wood, at(new THREE.Matrix4(), post.x, post.y + height / 2 - 0.08, post.z, lean, random.range(0, 3), roll));
      kit.add(new THREE.IcosahedronGeometry(thick*.88,1),new THREE.Color(.8,.86,.94),at(new THREE.Matrix4(),post.x,post.y+height-.045,post.z,0,0,0,1,.51,1));
      if (gate) kit.add(box(thick + 0.06, 0.05, thick + 0.06), wood, at(new THREE.Matrix4(), post.x, post.y + height - 0.06, post.z, 0, random.range(0, 3), 0));
    });
    rails(kit, posts, wood, random);
  }
}

/** Two rails between each pair of posts, sagging a little, now and then one fallen away. */
function rails(kit: Kit, posts: readonly THREE.Vector3[], wood: ReturnType<typeof weathered>, random: Random): void {
  for (let i = 1; i < posts.length; i++) {
    const a = posts[i - 1], b = posts[i], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
    for (const h of [0.42, 0.82]) {
      if (random.next() < 0.1) continue;
      const sag = random.range(-0.05, 0.05), tilt = Math.atan2(b.y - a.y + sag, length);
      if(h>.8)kit.add(box(.116,.053,length+.115),new THREE.Color(.8,.86,.96),at(new THREE.Matrix4(),(a.x+b.x)/2,(a.y+b.y)/2+h+.064,(a.z+b.z)/2,-tilt,yaw,0));
      kit.add(box(0.06, 0.1, length + 0.12), wood, at(new THREE.Matrix4(), (a.x + b.x) / 2, (a.y + b.y) / 2 + h, (a.z + b.z) / 2, -tilt, yaw, 0));
    }
  }
}

/** The pointed end of a signpost board: a triangle 0.18 long, as thick as the board, pointing along +z. */
function arrowTip(): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(0, -0.1), new THREE.Vector2(0.18, 0), new THREE.Vector2(0, 0.1)]);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.025, 0, 0);
}

function signpost(kit: Kit, spot: SignpostSpot, ground: number): void {
  const base = frame(spot.x, ground, spot.z, 0);
  kit.add(box(0.13, 2.05, 0.13), weathered(WOOD, 0.25, 9), at(base, 0, 1.0, 0));
  kit.add(new THREE.ConeGeometry(0.13, 0.14, 4), BEAM, at(base, 0, 2.1, 0, 0, Math.PI / 4, 0));
  spot.arms.forEach((yaw, i) => {
    const arm = child(base, 0, 1.78 - i * 0.28, 0, yaw);
    kit.add(box(0.05, 0.2, 0.78), weathered(WOOD_LIGHT, 0.3, 10 + i), at(arm, 0, 0, 0.45, 0, 0, (hash2(i, 7, 3) - 0.5) * 0.1));
    kit.add(arrowTip(), WOOD_LIGHT, at(arm, 0, 0, 0.84));
    for (const side of [-1, 1]) kit.add(new THREE.SphereGeometry(0.015, 6, 4), BRASS, at(arm, side * 0.029, 0, 0.16));
  });
}

function log(kit: Kit, spot: LogSpot, map: ForestMap): void {
  const y = map.ground(spot.x, spot.z) + spot.radius * 0.75;
  const base = frame(spot.x, y, spot.z, spot.yaw);
  for (const side of [-1, 1]) kit.add(endgrainDetails(spot.radius), null, at(base, side * (spot.length / 2 + 0.004), 0, 0, 0, side * Math.PI / 2));
  const axisX = Math.cos(spot.yaw), axisZ = -Math.sin(spot.yaw), bark = mossy(BARK, 11);
  const body = new THREE.CylinderGeometry(spot.radius, spot.radius * 1.06, spot.length, 12, 1).rotateZ(Math.PI / 2);
  kit.add(body, (p, n) => (Math.abs(n.x * axisX + n.z * axisZ) > 0.95 ? HEARTWOOD : bark(p, n)), at(base, 0, 0, 0));
  kit.add(new THREE.CylinderGeometry(0.05, 0.07, 0.4, 6), BARK, at(base, spot.length * 0.18, spot.radius * 0.7, 0, 0, 0, -0.6));
}

function stump(kit: Kit, spot: StumpSpot, map: ForestMap): void {
  const ground = map.ground(spot.x, spot.z), r = spot.radius, h = spot.height;
  const base = frame(spot.x, ground - 0.04, spot.z, hash2(Math.round(spot.x), Math.round(spot.z), 2) * 6);
  kit.add(endgrainDetails(r * 0.98), null, at(base, 0, h + 0.006, 0, -Math.PI / 2));
  const side = new THREE.LatheGeometry([[r * 1.4, 0], [r * 1.12, 0.1], [r * 1.0, 0.28], [r * 0.98, h]].map(([a, b]) => new THREE.Vector2(a, b)), 14);
  side.computeVertexNormals();
  kit.add(side, mossy(BARK, 12), base);
  const top = new THREE.CircleGeometry(r * 0.98, 16).rotateX(-Math.PI / 2).translate(0, h, 0);
  const rings = new THREE.Color();
  kit.add(top, (p) => rings.copy(HEARTWOOD).multiplyScalar(0.8 + 0.25 * Math.sin(Math.hypot(p.x - spot.x, p.z - spot.z) / r * 14)), base);
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.4;
    kit.add(new THREE.ConeGeometry(0.09, 0.5, 5), BARK, at(base, Math.cos(a) * r * 1.15, 0.06, Math.sin(a) * r * 1.15, Math.sin(a) * 1.3, 0, -Math.cos(a) * 1.3));
  }
}

// Keep the original footprint and facing of the field marker.
function scarecrow(kit: Kit, spot: ScarecrowSpot, ground: number): void {
  const base = frame(spot.x, ground, spot.z, spot.yaw);
  snowFriend(kit,base);
}

/** Trail things are merged by the square of this many metres they stand in. */
const CELL = 20;

/**
 * The hand-placed props of the woods (see props.ts), built once into merged meshes, one pair per place (each cottage,
 * each village home, the chapel, the trail's odds and ends) so the camera only draws the places it can see. Each place
 * has a lit mesh, lit like the rest of the night, and a glowing one for what shines (cottage windows, a porch lantern, a
 * carved pumpkin), each on its own flickering candle. A village home's glow follows its light (stolen by the thief and
 * given back as its lantern burns: `updateHomes`; Oct 10 2026, Ricardo: no figures in the windows, the "generic avatar
 * shadows" are gone). What moves (crows, the cloth on the scarecrow's post,
 * curtains, herbs, a bell, the weathervanes) is gathered from every place into one more mesh, moved in the vertex shader
 * from the clock and the wind (see prop-motion.ts), so nothing needs updating per frame.
 */
export class PropsView {
  get gatewayReady(){return this.authored.gatewayReady;}
  readonly buildings: HouseView;
  private readonly stringHalos:HaloPool;
  private readonly stringBulbs:{p:THREE.Vector3;r:number}[]=[];
  readonly festiveLights:THREE.Vector3[]=[];
  /** Every chimney top (cottages and the village), where the smoke rises from. */
  readonly chimneys: Chimney[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  private readonly glowMaterial: MeshBasicNodeMaterial;
  /** The teacup (it moves with the ferry: see `TeacupView.update`). */
  readonly teacups: TeacupView[];
  private readonly authored: AuthoredView;
  /** Each village home's light as drawn (0..1), for the shader. */
  private readonly levels: ReturnType<typeof TSL.uniformArray>;
  homeLevel:readonly number[]=[];

  constructor(map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D, houses: HouseSources, mountLamp: Parameters<typeof dressVillage>[4], casters: readonly PropCaster[] = []) {
    const plan = map.props, places = new Map<string, Kit>();
    // Each thing standing in the woods darkens the ground round its foot and throws the low moon's long shadow.
    night.stampStanding(casters.map(caster => ({ x: caster.x, z: caster.z, radius: caster.wide * 0.5, height: caster.height, strength: caster.shadow, foot: caster.foot })));
    const place = (name: string): Kit => {
      let kit = places.get(name);
      if (!kit) { kit = new Kit(); places.set(name, kit); }
      return kit;
    };
    this.authored = new AuthoredView(map, night, parent);
    this.buildings = new HouseView(houses, map, night, parent);
    this.chimneys.push(...this.buildings.chimneys);
    this.teacups = []; // The passenger ferry shares the imported freight deck.
    // Each village home its own place (its glow tagged with it, see `Kit.home`); the chapel is the last home; a lamp
    // goes with the home it lights.
    const homeKit = (index: number): Kit => { const kit = place(index === plan.houses.length ? 'Chapel' : `Home ${index}`); kit.home = index; return kit; };
    // The lane puzzles' shrines and fixtures (what moves on them is `PuzzleView`).
    for (const puzzle of PUZZLES) puzzleDecor(place(`Puzzle ${puzzle.id}`), puzzle, (x, z) => map.ground(x, z));

    // The trail's odds and ends too (a fence run goes with the square its middle stands in): one mesh for all of them
    // spanned the whole map, so it was drawn whatever the camera saw.
    const trail = (x: number, z: number): Kit => place(`Trail ${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    for (const line of plan.fences) { const middle = line.points[Math.floor(line.points.length / 2)]; fence(trail(middle.x, middle.z), line, map); }
    for (const spot of plan.signposts) signpost(trail(spot.x, spot.z), spot, map.ground(spot.x, spot.z));
    for (const spot of plan.logs) log(trail(spot.x, spot.z), spot, map);
    for (const spot of plan.stumps) stump(trail(spot.x, spot.z), spot, map);

    plan.crows.forEach((spot, i) => perchedCrow(trail(spot.x, spot.z), spot, map.ground(spot.x, spot.z), i));

    stoneWall(map, trail);
    // Thaw houses and the bridge carry their own light fixtures.

    const material = propMaterial(night, 'Props', 0.8);
    this.glowMaterial = new MeshBasicNodeMaterial({ name: 'Prop lights' });
    this.glowMaterial.toneMapped = false; this.glowMaterial.fog = false;
    // Candlelight behind glass, each window its own candle (`glowSeed`): a slow breath, an unsteady quiver, and now and
    // then a draught that dips the flame; dimmer it turns a deeper orange. It fades into the fog with distance.
    const seed = TSL.attribute<'float'>('glowSeed', 'float'), tick = night.time.add(seed.mul(61));
    const breath = TSL.sin(tick.mul(0.55)).mul(0.5).add(TSL.sin(tick.mul(0.31).add(1.7)).mul(0.5));
    const quiver = TSL.sin(tick.mul(7.1)).mul(0.5).add(TSL.sin(tick.mul(12.9).add(seed.mul(9))).mul(0.3)).add(TSL.sin(tick.mul(3.3)).mul(0.2));
    const draught = TSL.smoothstep(0.985, 1, TSL.sin(tick.mul(0.21).add(seed.mul(5))));
    const flicker = breath.mul(0.07).add(quiver.mul(0.05)).add(0.9).mul(TSL.float(1).sub(draught.mul(0.22)));
    const where = TSL.positionWorld;
    const distance = TSL.cameraPosition.distance(where);
    const fade = TSL.float(1).sub(TSL.float(1).sub(night.fogClear(distance)).mul(0.7));
    // A village home's light: dark while the thief has it, catching again with a sputter (see `updateHomes`).
    this.levels = TSL.uniformArray(new Array(HOMES.length+plan.cottages.length+1).fill(0), 'float');
    const home = TSL.attribute<'float'>('home', 'float'), index = TSL.int(home.max(0));
    const level = TSL.select(home.lessThan(0), TSL.float(1), this.levels.element(index) as unknown as Node<'float'>);
    this.glowMaterial.colorNode = amber().mul(flicker).mul(fade)
      .mul(level);
    // Still parts keep exact bounds, so the camera culls each place like any other mesh. The parts that move are one
    // draw for the whole map (a crow, the cloth on the scarecrow's post, a weathervane), padded for how far they swing.
    const add = (parts: THREE.BufferGeometry[], name: string, mat: THREE.Material, pad = 0): void => {
      if (!parts.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
      parts.forEach(part => part.dispose());
      if (pad) mesh.geometry.boundingSphere!.radius += pad;
      mesh.name = name; mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh); parent.add(mesh);
    };
    const moving: THREE.BufferGeometry[] = [];
    // (About 0.2 s at load for every place together; see prop-occlusion.ts.)
    for (const kit of places.values()) kit.bake();
    for (const [name, kit] of places) {
      if(name.startsWith('Trail '))for(const light of kit.glow){
        light.computeBoundingBox();
        const p=light.boundingBox!.getCenter(new THREE.Vector3());
        this.festiveLights.push(p);
        const size=light.boundingBox!.getSize(new THREE.Vector3());
        this.stringBulbs.push({p,r:size.y>.23 ? .68 : .32});
      }
      add(kit.solid, `Props ${name}`, material);
      add(kit.glow, `Prop lights ${name}`, this.glowMaterial);
      moving.push(...kit.moving);
    }
    this.stringHalos=new HaloPool('Tree lanterns and garlands',Math.max(1,this.stringBulbs.length),parent);
    this.stringHalos.begin();
    for(const {p,r} of this.stringBulbs){
      const power=r*.46;
      this.stringHalos.add(p.x,p.y,p.z,r,power,power*.419,power*.102);
    }
    this.stringHalos.end();
    add(moving, 'Props moving', propMaterial(night, 'Props moving', 0.8, propMotion(night)), 2);
    // Never read or changed on the CPU again: on a phone their arrays go once the GPU has them, and the buildings' too.
    for (const mesh of this.meshes) releaseOnceDrawn(mesh);
    releaseOnceDrawn(this.buildings.root);
    clearBoxCache();
  }

  clearGate(x:number,y:number,z:number,active:boolean):void {
    this.authored.gateFocus.value.set(x,y,z,active?1:0);
  }

  updateHomes(levels:readonly number[]): void {
    this.homeLevel=levels;
    const bulbs=this.levels.array as number[];
    for(let i=0;i<levels.length;i++) bulbs[i]=THREE.MathUtils.smoothstep(levels[i],.38,1);
    this.buildings.updateHomes(levels);
  }

  dispose(): void {
    clearBoxCache();
    this.buildings.dispose();
    this.authored.dispose();
    for (const cup of this.teacups) cup.dispose();
    for (const mesh of this.meshes) { mesh.removeFromParent(); mesh.dispatchEvent({ type: 'dispose' }); mesh.geometry.dispose(); }
    this.glowMaterial.dispose();
    this.stringHalos.dispose();
  }
}