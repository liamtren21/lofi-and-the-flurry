import {Vector3, type Object3D} from 'three';
import { calledElf, finaleCrew, gunnarMark } from '../cinematic/winter-marks.js';
import type { NightWorld } from '../game/night-world.js';
import type { Actors } from '../cinematic/actors.js';
import type { Wick } from '../crew/wick.js';
import type { LightDirection } from '../light/light-field.js';
import type { FigureShadow } from './figure-shadow.js';
import { clamp, hypot2, smoothstep } from '../util/math.js';
import { MOON_DIRECTION } from './night-material.js';
import { ContactShadows } from './contact-shadows.js';
import { OUTCROPS } from '../world/authored-places.js';

interface CastPose { x: number; z: number; dx: number; dz: number; length: number; opacity: number }
/** The Gloam as its shadows need it (see GloamView.caster). */
interface GloamCaster { shown: boolean; x: number; z: number; radius: number; feet: readonly { x: number; z: number; lift: number }[]; footCount: number; figure: FigureShadow }
/** A plant near the Keeper: where it stands and how big it is. */
interface PlantCaster { x: number; z: number; size: number }
/** Everything else standing in the night this frame that throws a shadow. */
export interface ShadowCasters {
  /** The story's actors (Granny, the Snuffer, the Heart Lantern set down). */
  actors: Actors | null;
  gloam: GloamCaster | null;
  /** The brood as drawn (`BroodView.figures`), the first `spiderCount` of them. */
  spiders: readonly FigureShadow[];
  spiderCount: number;
  /** The plants round the Keeper. */
  plants: readonly PlantCaster[];
}
/** A Wick's flame near a caster: where it burns and how much of its light reaches the caster. */
interface Flame { x: number; z: number; weight: number }

/** How far a Wick's flame throws shadows (m), and how many of the nearest flames each caster takes shadows from. */
const FLAME_REACH = 2.6;
const FLAMES_PER_CASTER = 3;
/**
 * A figure's shadow from a flame: how far each part of it is pushed per metre it stands over the ground, from the
 * flame's distance (nearer, the flame stands higher over what it lights), within these; the flame weight under which
 * the strongest light where it stands throws one too, and the least that one's opacity is (before `darkest`).
 */
const FIGURE = { perMetre: 1 / 1.5, least: 0.45, most: 1.8, ambient: 0.3, moonFloor: 0.38 } as const;
/** An isolated Wick's light direction is read every this many frames. */
const AIM_EVERY = 3;
/** How near the Keeper the rocks and the props throw shadows (m), and how far they may move before those are gathered again. */
const NEAR = { rocks: 11, props: 12, hold: 0.4 } as const;

/**
 * Ground contact and soft directional silhouettes share one bounded draw for the entire night: the Keeper, every Wick
 * and pumpkin, the spiders in their own shapes (`FigureShadow`) and the story's actors (Granny, the Snuffer, the Heart
 * Lantern set down). In the crew, each of the
 * nearest flames throws its own shadow of whatever stands near it, away from it, as dark as that flame is bright
 * there: a crowd's light comes from every side at once, and its averaged direction would cast nothing just where
 * the shadows should be thickest. Elsewhere a caster's shadow falls away from the strongest light where it stands
 * (the moon when no flame is near).
 */
export class ActorShadows extends ContactShadows {
  castModels?:import('../game/toy-cast.js').ToyCast;
  // Read the final visual pose, including cutscene blocking and root motion.
  private readonly joints=new WeakMap<Object3D,(Object3D|undefined)[]>();
  private readonly point=new Vector3();
  body(sim:NightWorld,model:Object3D,size:number){
    if(!model.visible)return;
    let parts=this.joints.get(model);
    if(!parts){
      parts=['FootL','FootR','Hips','Chest','Head'].map(n=>model.getObjectByName(n));
      this.joints.set(model,parts);
    }
    model.updateWorldMatrix(true,true);
    const pos=this.point.setFromMatrixPosition(model.matrixWorld);
    const x=pos.x,z=pos.z,base=sim.map.ground(x,z);
    const lift=Math.max(0,pos.y-base),fade=1-smoothstep(.03,1.65,lift);
    if(fade<=0)return;
    const aim=this.ambient(sim,model,x,z,1,1);
    const dx=aim?.dx??.6,dz=aim?.dz??-.8;
    const reach=clamp(aim?.length??.72,.42,.94);
    const strength=fade*clamp(.19+(aim?.opacity??0)*.55,.23,.43);
    this.oval(x,z,dx,dz,size*.55,size*.44,.44*fade);
    if(!parts[2]){
      this.cast(x,z,dx,dz,size*reach,size*.33,strength);
      return;
    }
    for(let i=0;i<parts.length;i++){
      const joint=parts[i];if(!joint)continue;
      pos.setFromMatrixPosition(joint.matrixWorld);
      const h=Math.max(0,pos.y-base);
      if(i<2){
        const contact=1-smoothstep(.10*size,.33*size,pos.y-sim.map.ground(pos.x,pos.z));
        this.add(pos.x,pos.z,.21*size,.66*contact);
      }else{
        const r=(i===4?.314:.345)*size;
        this.oval(pos.x+dx*h*reach,pos.z+dz*h*reach,dx,dz,r*1.19,r,strength);
        if(h<.25*size)this.add(pos.x,pos.z,r,.46*fade);
      }
    }
  }
  private readonly light: LightDirection = { x: 0, z: 0, height: 0, intensity: 0 };
  private readonly poses = new WeakMap<object, CastPose>();
  /** The light a caster's shadow falls away from (see `ambient`): its way (unit), length and opacity. */
  private readonly aim = { dx: 0, dz: 0, length: 0, opacity: 0 };
  /** The way away from the light last read (`awayFromLight`). */
  private readonly away = { x: 0, z: 0 };
  /** This frame's ease fractions `1 - exp(-rate * dt)` for the casters' shadows (10 a second) and the Wicks' (12). */
  private casterEase = 0;
  private wickEase = 0;
  private frame = 0;
  private readonly flames: Flame[] = Array.from({ length: FLAMES_PER_CASTER }, () => ({ x: 0, z: 0, weight: 0 }));
  /**
   * This frame's lit flames, gathered once for every caster's question (see `flamesNear`): where each burns as drawn
   * (at the frame's `alpha`), how bright, whose; filed by grid cell (`FLAME_REACH` square) in `order`, cell by cell from
   * `start`.
   */
  private flameX = new Float64Array(64);
  private flameZ = new Float64Array(64);
  private strength = new Float64Array(64);
  private owners: (Wick | null)[] = [];
  private order = new Int32Array(64);
  private cellOf = new Int32Array(64);
  private start = new Int32Array(1);
  private cursor = new Int32Array(1);
  private gridX = 0;
  private gridZ = 0;
  private columns = 0;
  private rows = 0;

  /**
   * Per frame. The Keeper stands at (kx, kz); the stones and props whose shadows are thrown are those round (ax, az)
   * (the Keeper in play, the lens's focus in a cutscene: Oct 14 2026, a sweep 40 m off drew only the Keeper's yard).
   */
  update(sim: NightWorld, alpha: number, kx: number, kz: number, dt: number, casters: ShadowCasters, ax = kx, az = kz, valleyCast?:(s:ActorShadows)=>void): void {
    const { actors, gloam, plants } = casters;
    this.frame++;
    this.casterEase = 1 - Math.exp(-dt * 10); this.wickEase = 1 - Math.exp(-dt * 12);
    this.begin();
    if(sim.valley&&valleyCast){
      valleyCast(this);
      this.gatherFlames(sim,alpha);
      this.rocks(sim,ax,az);
      this.props(sim,ax,az);
      this.plantShadows(plants);
      this.end();return;
    }
    const finale=sim.winter.gift>=0;
    const action=sim.winter.action;
    const mark=gunnarMark(sim.map.hearth,finale,sim.route.gunnar,action.turn);
    this.add(mark.footX,mark.footZ,.74,.34);
    this.add(mark.footX,mark.footZ,.40,.39);
    this.castModels?.contacts(this);
    if(action.call>=0){
      this.add(kx,kz,.39,.48);
      for(let i=0;i<Math.min(8,sim.crew.wicks.length);i++){
        const p=calledElf(i,action);
        if(p.visible)this.add(p.x,p.z,.24,.36*(1-p.lift));
      }
      this.end();return;
    }
    if(finale){

      // The scene moves the cast out of gameplay formation. Do not project
      // shadows from their old positions or the flames still simulated there.
      this.add(kx,kz,.38,.42);

      for(let i=0;i<Math.min(sim.crew.wicks.length,finaleCrew.length);i++){
        const p=finaleCrew[i];
        this.add(p.x,p.z,.24,.32);
      }
      this.end();
      return;
    }
    this.gatherFlames(sim, alpha);
    this.add(kx, kz, 0.56, 0.7);
    // The Keeper's robe throws a shadow away from each flame round them.
    for (let i = 0, found = this.flamesNear(kx, kz, null); i < found; i++) this.castAway(kx, kz, this.flames[i], 0.42, 0.75, 1.9, 0.7);
    for (const wick of sim.crew.wicks) this.wick(sim, wick, alpha);
    this.rocks(sim, ax, az);
    this.props(sim, ax, az);
    if (gloam?.shown) this.gloam(sim, gloam);
    for (let i = 0; i < casters.spiderCount; i++) {
      const spider = casters.spiders[i];
      if (!spider.shown || !spider.ovalCount) continue;
      this.add(spider.x, spider.z, spider.reach * 0.45, 0.5);
      this.figure(sim, spider, 2);
    }
    this.plantShadows(plants);
    for (const pumpkin of sim.pumpkins.list) {
      if (pumpkin.state === 'gone' || pumpkin.lift > 1.2) continue;
      const x = pumpkin.px + (pumpkin.x - pumpkin.px) * alpha, z = pumpkin.pz + (pumpkin.z - pumpkin.pz) * alpha, grounded = 1 - pumpkin.lift / 1.2;
      this.add(x, z, pumpkin.radius * 1.2 * grounded);
      this.castFrom(sim, pumpkin, x, z, pumpkin.radius * 1.7, pumpkin.radius * 0.95, grounded * grounded);
    }
    // The teacup: on land it stands on the ground like a big pumpkin (afloat, the water takes no shadow).
    const cup = sim.teacup;
    if (cup.stage === 'land') {
      const x = cup.px + (cup.x - cup.px) * alpha, z = cup.pz + (cup.z - cup.pz) * alpha;
      this.add(x, z, 1.25, 0.7);
      this.castFrom(sim, cup, x, z, 2.3, 1.5, 1);
    }
    if (actors) this.story(sim, actors);
    this.end();
  }

  private plantShadows(plants:ShadowCasters['plants']){
    // The plants round the Keeper: each nearest flame throws a lacy shadow of them.
    for (const plant of plants) {
      for (let i = 0, found = this.flamesNear(plant.x, plant.z, null); i < found; i++) {
        const flame = this.flames[i], dx = plant.x - flame.x, dz = plant.z - flame.z, distance = hypot2(dx, dz);
        this.cast(plant.x, plant.z, dx / distance, dz / distance, Math.min(plant.size * 3.2, Math.max(plant.size * 1.1, distance * 1.4)), plant.size * 0.9,
          Math.min(0.5, flame.weight * 0.7), true);
      }
    }
  }

  /** Granny (her own lantern, held out ahead, throws her shadow behind her), the Snuffer (fading as it hops) and the Heart Lantern set down. */
  private story(sim: NightWorld, actors: Actors): void {
    const granny = actors.granny, snuffer = actors.snuffer, heart = actors.heart;
    if (granny.shown) {
      this.add(granny.x, granny.z, 0.5, 0.8);
      this.castFrom(sim, granny, granny.x, granny.z, 1.5, 0.36, 1);
    }
    if (snuffer.shown && snuffer.ash < 0.95) {
      // Flying (its coat's hem a metre and a half up, no pole to the ground) it throws a wide, faint shadow; burning
      // away to ash, less and less of one.
      const height = Math.max(0, snuffer.lift) + snuffer.fly * 1.1, grounded = clamp(1 - height / 2.6, 0, 1) * (1 - snuffer.ash), scale = snuffer.scale;
      // (Never under 0.6 of a grounded one's cast, flying: it all but vanished at a metre and a quarter up. Oct 14 2026.)
      this.add(snuffer.x, snuffer.z, 0.42 * scale + height * 0.14, 0.7 * grounded * grounded);
      this.castFrom(sim, snuffer, snuffer.x, snuffer.z, 2.3 * scale * (1 - snuffer.ash * 0.8), 0.44 * scale + height * 0.12,
        Math.max(grounded * grounded, 0.6 * (1 - snuffer.ash)));
    }
    if (heart.shown && !heart.held) {
      const above = heart.y - sim.map.ground(heart.x, heart.z);
      if (above < 0.9) this.add(heart.x, heart.z, 0.34, 0.5 * (1 - Math.max(0, above) / 0.9));
    }
  }

  /**
   * A soft shadow thrown away from the strongest light at (x, z), the moon when no flame is near, for something `tall`
   * metres high and `wide` across: long from a low flame, short from a high one. Eased per caster, so it does not
   * flicker as the crew walks about.
   */
  private castFrom(sim: NightWorld, key: object, x: number, z: number, tall: number, wide: number, strength: number): void {
    const aim = this.ambient(sim, key, x, z, tall, strength);
    if (aim) this.cast(x, z, aim.dx, aim.dz, aim.length, wide, aim.opacity);
  }

  /**
   * Reads the light at (x, z) (all but Wick `except`'s own flame) into `light`, and the way a shadow falls from it into
   * `away` (from the moon when no flame is near); returns how much of that light is the candles'.
   */
  private awayFromLight(sim: NightWorld, x: number, z: number, except?: number): number {
    sim.light.directionAt(x, z, this.light, except);
    const light = this.light, coherence = hypot2(light.x, light.z);
    let dx = -MOON_DIRECTION.x, dz = -MOON_DIRECTION.z;
    if (coherence > 0.06) { dx = -light.x; dz = -light.z; }
    const norm = Math.max(0.001, hypot2(dx, dz));
    this.away.x = dx / norm; this.away.z = dz / norm;
    return smoothstep(0.08, 0.65, coherence) * light.intensity / (0.35 + light.intensity);
  }

  /**
   * The way the strongest light at (x, z) throws a shadow (the moon's when no flame is near), how long for something
   * `tall` metres high and how dark: eased per caster (`key`). Null while it has no way yet.
   */
  private ambient(sim: NightWorld, key: object, x: number, z: number, tall: number, strength: number): { dx: number; dz: number; length: number; opacity: number } | null {
    const candle = this.awayFromLight(sim, x, z), light = this.light, dx = this.away.x, dz = this.away.z;
    // (Darker than a Wick's: a big figure blocks most of the flame.)
    const opacity = (0.12 / (1 + light.intensity) + candle * 0.72) * strength;
    const length = clamp(tall * 1.1 / (0.35 + light.height * 0.8), tall * 0.45, tall * 2.2);
    let pose = this.poses.get(key);
    if (!pose) { pose = { x, z, dx, dz, length, opacity }; this.poses.set(key, pose); }
    const blend = hypot2(x - pose.x, z - pose.z) > 3 ? 1 : this.casterEase;
    pose.x = x; pose.z = z;
    pose.dx += (dx - pose.dx) * blend; pose.dz += (dz - pose.dz) * blend;
    pose.length += (length - pose.length) * blend; pose.opacity += (opacity - pose.opacity) * blend;
    const directionLength = hypot2(pose.dx, pose.dz);
    if (directionLength < 0.01) return null;
    const aim = this.aim;
    aim.dx = pose.dx / directionLength; aim.dz = pose.dz / directionLength; aim.length = pose.length; aim.opacity = pose.opacity;
    return aim;
  }

  /**
   * A figure's own shadow in its own shape (`FigureShadow`: a spider's body and every leg), thrown away from each of the
   * `most` flames nearest it and, where none of them is strong, from the strongest light where it stands (the moon when
   * no flame is near): each part laid on the ground where that light pushes it, further the higher it stands.
   */
  private figure(sim: NightWorld, figure: FigureShadow, most: number): void {
    const found = Math.min(most, this.flamesNear(figure.x, figure.z, null, figure.reach));
    let strongest = 0;
    for (let i = 0; i < found; i++) {
      const flame = this.flames[i], dx = figure.x - flame.x, dz = figure.z - flame.z, distance = hypot2(dx, dz) || 1;
      strongest = Math.max(strongest, flame.weight);
      this.project(figure, dx / distance, dz / distance, clamp(distance * FIGURE.perMetre, FIGURE.least, FIGURE.most), Math.min(figure.darkest, flame.weight * 0.9));
    }
    if (strongest >= FIGURE.ambient) return;
    // (Kept from going under `moonFloor`: at the moon's faint 0.1 a spider's legs were lost on the dark ground.)
    const aim = this.ambient(sim, figure, figure.x, figure.z, 1, 1);
    if (aim) this.project(figure, aim.dx, aim.dz, aim.length, Math.max(aim.opacity, FIGURE.moonFloor) * figure.darkest * (1 - strongest / FIGURE.ambient));
  }

  /** Every part of `figure` on the ground, pushed along (dx, dz) by `slope` metres per metre it stands up. */
  private project(figure: FigureShadow, dx: number, dz: number, slope: number, opacity: number): void {
    if (opacity < 0.01) return;
    for (let i = 0; i < figure.ovalCount; i++) {
      const oval = figure.ovals[i], push = oval.h * slope;
      this.oval(oval.x + dx * push, oval.z + dz * push, oval.ax, oval.az, oval.length, oval.width, opacity);
    }
    const limbOpacity = opacity * figure.limbOpacity;
    for (let i = 0; i < figure.limbCount; i++) {
      const limb = figure.limbs[i], a = limb.ah * slope, b = limb.bh * slope;
      this.stroke(limb.ax + dx * a, limb.az + dz * a, limb.bx + dx * b, limb.bz + dz * b, limb.width, limbOpacity);
    }
  }

  /**
   * The lit Wicks' flames nearest (x, z) (not `self`'s: a candle casts no shadow from its own flame), up to
   * FLAMES_PER_CASTER of them in `flames`, strongest first; how many. Weighted as a Wick's light falls off, from the
   * caster's edge (`radius` from its middle).
   */
  private flamesNear(x: number, z: number, self: Wick | null, radius = 0): number {
    const flames = this.flames, reach = FLAME_REACH * FLAME_REACH, far = FLAME_REACH + radius, outer = far * far;
    const px = this.flameX, pz = this.flameZ;
    const c0 = Math.max(0, Math.floor((x - far - this.gridX) / FLAME_REACH)), c1 = Math.min(this.columns - 1, Math.floor((x + far - this.gridX) / FLAME_REACH));
    const r0 = Math.max(0, Math.floor((z - far - this.gridZ) / FLAME_REACH)), r1 = Math.min(this.rows - 1, Math.floor((z + far - this.gridZ) / FLAME_REACH));
    let found = 0;
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const cell = row * this.columns + column;
      for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
        const index = this.order[k];
        if (self && this.owners[index] === self) continue;
        const ox = px[index], oz = pz[index], dx = ox - x, dz = oz - z;
        let d2 = dx * dx + dz * dz;
        if (d2 >= outer || d2 < 1e-4) continue;
        if (radius > 0) d2 = Math.max(0, Math.sqrt(d2) - radius) ** 2;
        const fall = 1 - d2 / reach, weight = this.strength[index] * fall * fall;
        if (found === FLAMES_PER_CASTER && weight <= flames[found - 1].weight) continue;
        let i = found < FLAMES_PER_CASTER ? found++ : found - 1;
        while (i > 0 && flames[i - 1].weight < weight) { flames[i].x = flames[i - 1].x; flames[i].z = flames[i - 1].z; flames[i].weight = flames[i - 1].weight; i--; }
        flames[i].x = ox; flames[i].z = oz; flames[i].weight = weight;
      }
    }
    return found;
  }

  /** Gather this frame's lit flames once and file them by cell (see `flamesNear`). */
  private gatherFlames(sim: NightWorld, alpha: number): void {
    let count = 0, minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const wick of sim.crew.wicks) {
      if (!wick.lit || wick.flame < 0.05) continue;
      if (count === this.flameX.length) this.grow();
      const x = wick.px + (wick.x - wick.px) * alpha, z = wick.pz + (wick.z - wick.pz) * alpha;
      this.flameX[count] = x; this.flameZ[count] = z;
      this.strength[count] = wick.flame; this.owners[count] = wick;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      count++;
    }
    // The story's own lights (Granny's lantern, her door, the Heart Lantern, the Snuffer's chest) throw shadows too
    // (Oct 14 2026: at Granny's door the Keeper's shadow was one faint oval).
    for (let i = 0; i < sim.glowCount; i++) {
      const glow = sim.glows[i];
      if (glow.intensity < 0.05) continue;
      if (count === this.flameX.length) this.grow();
      this.flameX[count] = glow.x; this.flameZ[count] = glow.z;
      this.strength[count] = Math.min(1, glow.intensity); this.owners[count] = null;
      minX = Math.min(minX, glow.x); maxX = Math.max(maxX, glow.x); minZ = Math.min(minZ, glow.z); maxZ = Math.max(maxZ, glow.z);
      count++;
    }
    if (!count) { this.columns = this.rows = 0; return; }
    this.gridX = minX - FLAME_REACH; this.gridZ = minZ - FLAME_REACH;
    this.columns = Math.floor((maxX - this.gridX) / FLAME_REACH) + 2; this.rows = Math.floor((maxZ - this.gridZ) / FLAME_REACH) + 2;
    const cells = this.columns * this.rows;
    if (this.start.length < cells + 1) { this.start = new Int32Array((cells + 1) * 2); this.cursor = new Int32Array((cells + 1) * 2); }
    this.start.fill(0, 0, cells + 1);
    for (let i = 0; i < count; i++) {
      const cell = Math.floor((this.flameZ[i] - this.gridZ) / FLAME_REACH) * this.columns + Math.floor((this.flameX[i] - this.gridX) / FLAME_REACH);
      this.cellOf[i] = cell; this.start[cell + 1]++;
    }
    for (let i = 0; i < cells; i++) this.start[i + 1] += this.start[i];
    // Counting sort, keeping the crew's own order within a cell.
    this.cursor.set(this.start.subarray(0, cells));
    for (let i = 0; i < count; i++) this.order[this.cursor[this.cellOf[i]]++] = i;
  }

  private grow(): void {
    const size = this.flameX.length * 2;
    for (const key of ['flameX', 'flameZ', 'strength'] as const) { const bigger = new Float64Array(size); bigger.set(this[key]); this[key] = bigger; }
    this.order = new Int32Array(size); this.cellOf = new Int32Array(size);
  }

  /**
   * The Gloam: dark under its body, a spot under each planted foot, and its own shadow in its shape (body and every
   * leg) thrown away from each flame near it (from the strongest light where it stands when none is strong).
   */
  private gloam(sim: NightWorld, gloam: GloamCaster): void {
    this.add(gloam.x, gloam.z, gloam.radius * 0.85, 0.42);
    for (let i = 0; i < gloam.footCount; i++) {
      const foot = gloam.feet[i], grounded = Math.max(0, 1 - foot.lift / 0.6);
      if (grounded > 0.05) this.add(foot.x, foot.z, 0.2 + foot.lift * 0.2, 0.6 * grounded);
    }
    if (gloam.figure.shown) this.figure(sim, gloam.figure, FLAMES_PER_CASTER);
  }

  /** The rocks and props near the Keeper, gathered again once the Keeper has moved `NEAR.hold` from where they were gathered. */
  private nearValid = false;
  private nearX = 0;
  private nearZ = 0;
  private nearMap: object | null = null;
  private readonly nearRockIndices: number[] = [];
  private readonly nearOutcropIndices: number[] = [];
  private readonly nearPropIndices: number[] = [];

  private refreshNear(sim: NightWorld, kx: number, kz: number): void {
    const hold = NEAR.hold;
    if (this.nearValid && this.nearMap === sim.map && (kx - this.nearX) ** 2 + (kz - this.nearZ) ** 2 <= hold * hold) return;
    this.nearValid = true; this.nearX = kx; this.nearZ = kz; this.nearMap = sim.map;
    const rockReach = (NEAR.rocks + hold) ** 2, propReach = (NEAR.props + hold) ** 2;
    this.nearRockIndices.length = 0;
    const rocks = sim.map.rocks;
    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i];
      if (rock.scale >= 0.4 && (rock.x - kx) ** 2 + (rock.z - kz) ** 2 <= rockReach) this.nearRockIndices.push(i);
    }
    this.nearOutcropIndices.length = 0;
    for (let i = 0; i < OUTCROPS.length; i++) {
      const rock = OUTCROPS[i];
      if ((rock.x - kx) ** 2 + (rock.z - kz) ** 2 <= rockReach) this.nearOutcropIndices.push(i);
    }
    this.nearPropIndices.length = 0;
    const casters = sim.casters;
    for (let i = 0; i < casters.length; i++) {
      const prop = casters[i];
      if ((prop.x - kx) ** 2 + (prop.z - kz) ** 2 <= propReach) this.nearPropIndices.push(i);
    }
  }

  /** The rocks near the Keeper: each of the nearest flames throws its shadow, as it throws a Wick's. */
  private rocks(sim: NightWorld, kx: number, kz: number): void {
    this.refreshNear(sim, kx, kz);
    const near = NEAR.rocks * NEAR.rocks, rocks = sim.map.rocks;
    for (const index of this.nearRockIndices) {
      const rock = rocks[index];
      if ((rock.x - kx) ** 2 + (rock.z - kz) ** 2 > near) continue;
      for (let i = 0, found = this.flamesNear(rock.x, rock.z, null); i < found; i++) {
        this.castAway(rock.x, rock.z, this.flames[i], rock.scale * 0.85, rock.scale * 0.9, rock.scale * 2.6, 0.72);
      }
    }
    for (const index of this.nearOutcropIndices) {
      const rock = OUTCROPS[index];
      if ((rock.x - kx) ** 2 + (rock.z - kz) ** 2 > near) continue;
      const wide = Math.max(rock.sx, rock.sz) * 0.8;
      for (let i = 0, found = this.flamesNear(rock.x, rock.z, null); i < found; i++) this.castAway(rock.x, rock.z, this.flames[i], wide, rock.sy, rock.sy * 2.6, 0.75);
    }
  }

  /**
   * What stands round the Keeper (fences, posts, the well, carts, teacups, Old Jack): each of the nearest flames
   * throws its shadow as it throws a Wick's, as solid as the thing is (a rail fence's is airy).
   */
  private props(sim: NightWorld, kx: number, kz: number): void {
    const near = NEAR.props * NEAR.props, casters = sim.casters;
    for (const index of this.nearPropIndices) {
      const prop = casters[index];
      if ((prop.x - kx) ** 2 + (prop.z - kz) ** 2 > near) continue;
      const radius = prop.wide * 0.5, tall = Math.min(prop.height, 2.4);
      for (let i = 0, found = this.flamesNear(prop.x, prop.z, null, radius); i < found && this.flames[i].weight > 0.05; i++) {
        this.castAway(prop.x, prop.z, this.flames[i], prop.wide * 0.7, radius + tall * 0.5, radius + tall * 2.2, 0.7 * prop.shadow);
      }
    }
  }

  /**
   * The shadow `flame` throws of a caster at (x, z), `wide` across: away from it, longer the farther it is (a flame at
   * the caster's own height throws a long one), as dark as its light here (at most `darkest`).
   */
  private castAway(x: number, z: number, flame: Flame, wide: number, shortest: number, longest: number, darkest: number): void {
    const dx = x - flame.x, dz = z - flame.z, distance = hypot2(dx, dz);
    this.cast(x, z, dx / distance, dz / distance, clamp(distance * 1.7, shortest, longest), wide, Math.min(darkest, flame.weight * 0.95));
  }

  private wick(sim: NightWorld, wick: Wick, alpha: number): void {
    const view = wick.view;
    // Nobody sees it (see CrewView): no disc, no shadow, and the others' flames still count (`gatherFlames`).
    if (!view || view.hidden || wick.state === 'taken' || wick.state === 'lost') return;
    const life = view.life;
    const x = wick.px + (wick.x - wick.px) * alpha, z = wick.pz + (wick.z - wick.pz) * alpha;
    const lift = Math.max(0, wick.plift + (wick.lift - wick.plift) * alpha + life.lift);
    if (lift > 2.2) return;
    const grounded = 1 - lift / 2.2;
    // Dark right round its foot: its own flame never reaches there, and its body hides the ground from the others.
    this.add(x, z, 0.31 + lift * 0.06, 0.7 * grounded * grounded);
    if (lift < 0.3) {
      const found = this.flamesNear(x, z, wick), height = wick.state === 'snuffed' ? 0.5 : 1;
      for (let i = 0; i < found; i++) this.castAway(x, z, this.flames[i], 0.25, 0.42 * height, 1.15 * height, 0.62 * grounded);
      // With flames all round, those are its shadows; alone, it still casts one from the light where it stands.
      if (found > 0 && this.flames[0].weight > 0.25) return;
    }
    let pose = view.shadow;
    // The light where it stands (every moving light is asked) is read every few frames, staggered by id: the pose eases
    // toward it over about a tenth of a second anyway.
    if (!pose || (this.frame + wick.id) % AIM_EVERY === 0) {
      // Sample the actual emitters, excluding this candle: it cannot cast a shadow from its own flame.
      const candle = this.awayFromLight(sim, x, z, wick.id), light = this.light, dx = this.away.x, dz = this.away.z;
      const opacity = 0.08 / (1 + light.intensity) + candle * 0.46;
      const length = clamp(0.95 / (0.4 + light.height), 0.38, 1.35);
      if (!pose) { pose = { x, z, dx, dz, length, opacity, aimX: dx, aimZ: dz, aimLength: length, aimOpacity: opacity }; view.shadow = pose; }
      else { pose.aimX = dx; pose.aimZ = dz; pose.aimLength = length; pose.aimOpacity = opacity; }
    }
    const blend = hypot2(x - pose.x, z - pose.z) > 3 ? 1 : this.wickEase;
    pose.x = x; pose.z = z;
    pose.dx += (pose.aimX - pose.dx) * blend; pose.dz += (pose.aimZ - pose.dz) * blend;
    pose.length += (pose.aimLength - pose.length) * blend; pose.opacity += (pose.aimOpacity - pose.opacity) * blend;
    const directionLength = hypot2(pose.dx, pose.dz);
    if (directionLength < 0.01) return;
    const dirX = pose.dx / directionLength, dirZ = pose.dz / directionLength;
    const height = wick.state === 'snuffed' ? 0.5 : Math.max(0.5, Math.cos(life.pitch));
    this.cast(x + dirX * lift * 0.4, z + dirZ * lift * 0.4, dirX, dirZ, pose.length * height + lift * 0.25,
      0.23 + lift * 0.12, pose.opacity * grounded * grounded);
  }
}
