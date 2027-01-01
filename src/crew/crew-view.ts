import { MiniMotion } from './mini-motion.js';
import { KeeperCharm } from '../keeper/keeper-charm.js';
import { calledElf, finaleCrew, type WinterAction } from '../cinematic/winter-marks.js';
import { costume, type Doll } from '../render/kottar-rig.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, StorageInstancedBufferAttribute, type Node } from 'three/webgpu';
import type { Crew } from './crew.js';
import { wickWalking, type Wick } from './wick.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import type { Keeper } from '../keeper/keeper.js';
import { ARM_PIVOT, ARM_REST, BODY_HEIGHT, FOOT, LEG_PIVOT, WICK_TOP, wickGeometry, type WickDetail } from './wick-geometry.js';
import { eyeOffset, mouthOffset, WickExpressions } from './wick-expressions.js';
import type { Threat } from '../gloam/gloam.js';
import { climbPhase, pummelBeat, WickLife, type WickLifePose, type WickScene } from './wick-life.js';
import { WickFlames } from './wick-flames.js';
import { silhouettes } from '../render/silhouette.js';
import { uploadFirst } from '../render/upload.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import type { ClingSeat } from '../gloam/gloam-view.js';
import { GLOAM } from '../config.js';
import { smoothstep } from '../util/math.js';
import { poolDrawn } from '../render/instanced.js';

const CAPACITY = 160;
/**
 * A Wick nobody can see is not drawn, shadowed or eased every frame. It is hidden when it is farther from the lens than
 * `HIDE.far` metres, or more than `HIDE.margin` metres outside the view's sides or behind the lens (its flame's glow and
 * shadow reach a few metres; heights are not tested, so a Wick in the air or on a slope never drops out early).
 */
const HIDE = { far: 150, margin: 5 };
/**
 * A Wick shown smaller than this on screen (its wax's height, device pixels at the resolution drawn) is drawn at the far
 * level of detail (`WICK_DETAIL`): at that size its sixteen sides are within a pixel of round. About 5 m from the lens
 * on a Retina laptop; every close-up stays near.
 */
const FAR_PIXELS = 140;
/** Drawn a little larger than they collide, so a crew reads clearly. */
const WICK_SCALE = 1.3;
/** How much longer the arms reach (model units) for each whole turn the step phase carries (see the pose). */
const ARM_STRETCH = 0.004;
/** Wax tints: most Wicks are cream, a few honey, peach, lavender, mint or rose. */
// Ivory and honey shades of the icon's wax (no lilac or mint: Oct 11 2026, the crowd keeps to the art's wax).
const TINTS = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 0.93, 0.8], [1, 0.9, 0.82], [0.97, 0.95, 0.92], [1, 0.95, 0.86], [1, 0.88, 0.76]];
/** Tints packed into one float each (exact: 24 bits fit a float's mantissa), to keep the vertex streams under eight. */
const PACKED = TINTS.map(([r, g, b]) => Math.round(r * 255) * 65536 + Math.round(g * 255) * 256 + Math.round(b * 255));


/**
 * Its legs: the step phase and how hard they walk (negative tucks them under in a hop). Feet tuck under in a hop; a
 * toppled or tumbling Wick keeps its legs still. Pushing a pumpkin it takes short steps, and scrabbles its feet in place
 * while the pumpkin will not budge. Climbing the Gloam its feet scrabble with each reach up the leg; up on its back they
 * stamp as it fights.
 */
function legPose(wick: Wick, life: WickLifePose, moving: boolean, time: number, out: { phase: number; walk: number }): void {
  const pushing = wick.state === 'carry' && wick.attached && wick.pumpkin >= 0;
  if (wick.state === 'cling') {
    const climbing = wick.climb < GLOAM.climb.back;
    out.phase = climbing ? climbPhase(wick) : pummelBeat(wick, time); out.walk = climbing ? 0.85 : 0.5;
  } else if (pushing) {
    out.phase = moving ? wick.hop * Math.PI : time * 11 + wick.seed * 20; out.walk = moving ? 0.7 : 0.45;
  } else {
    out.phase = wick.hop * Math.PI;
    out.walk = moving ? 1 : wick.state !== 'flight' ? -Math.min(1, Math.max(0, life.lift) * 9) : 0;
  }
}

/** Rotate `point` about the X axis through height `pivotY` by `angle`. */
function swingX(point: Node<'vec3'>, pivotY: Node<'float'>, angle: Node<'float'>): Node<'vec3'> {
  const y = point.y.sub(pivotY), c = TSL.cos(angle), s = TSL.sin(angle);
  return TSL.vec3(point.x, y.mul(c).sub(point.z.mul(s)).add(pivotY), y.mul(s).add(point.z.mul(c)));
}

/** Rotate `point` about the Z axis through the origin by `angle`. */
function turnZ(point: Node<'vec3'>, angle: Node<'float'>): Node<'vec3'> {
  const c = TSL.cos(angle), s = TSL.sin(angle);
  return TSL.vec3(point.x.mul(c).sub(point.y.mul(s)), point.x.mul(s).add(point.y.mul(c)), point.z);
}

/** One instanced draw of the Wicks at one level of detail (`WICK_DETAIL`), with its own per-Wick streams and silhouette. */
interface WickBatch {
  readonly mesh: THREE.InstancedMesh;
  /** Per Wick: its pose (step, walk, arm raises); its look (packed wax tint, arm spreads, how brightly it burns); its face. */
  readonly pose: THREE.InstancedBufferAttribute;
  readonly look: THREE.InstancedBufferAttribute;
  readonly face: THREE.InstancedBufferAttribute;
  readonly removeSilhouette: () => void;
  /** Wicks written this frame. */
  count: number;
}

/** The Wicks' wax at one level of detail: the mesh, its streams, its material (the rig in the vertex shader) and silhouette. */
function wickBatch(night: NightRender, detail: WickDetail, name: string, storageMatrices = false): WickBatch {
  const body = wickGeometry(detail);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4).fill(1), 4);
  const face = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  const matrixData = new Float32Array(CAPACITY * 16);
  const matrices = storageMatrices
    ? new StorageInstancedBufferAttribute(matrixData, 16)
    : new THREE.InstancedBufferAttribute(matrixData, 16);
  matrices.setUsage(THREE.StaticDrawUsage);
  body.setAttribute('wickPose', pose);
  body.setAttribute('wickLook', look);
  body.setAttribute('wickFace', face);
  const part = TSL.attribute<'vec3'>('part', 'vec3'), wax = part.x, shine = part.y, limb = part.z;
  const posed = TSL.attribute<'vec4'>('wickPose', 'vec4'), looks = TSL.attribute<'vec4'>('wickLook', 'vec4');
  // Look: (wax tint packed as r·65536 + g·256 + b in 0..255, left arm spread, right arm spread, how brightly it burns).
  const packed = looks.x, red = TSL.floor(packed.div(65536)), green = TSL.floor(TSL.mod(packed, 65536).div(256));
  const tint = TSL.vec3(red, green, TSL.mod(packed, 256)).div(255), glow = looks.w;
  // Pose: (step phase, walking 0..1 or a tucked jump as negative, left arm raise, right arm raise); the step phase also
  // carries, in whole turns, how far the arms stretch (`ARM_STRETCH` a turn). Deform in model space: the legs step in
  // turn (or tuck under in a hop); each arm lengthens (its shaft stretches, the mitten keeps its shape and goes out
  // with it), turns out to the side by its spread (measured from hanging straight down, so a raise of π points it
  // straight up) and then swings forward and up by its raise, and the walk swings the hanging arms against the legs.
  const side = TSL.float(1).sub(TSL.mod(limb, 2).mul(2)), left = TSL.step(limb, 3.5);
  const isLeg = TSL.step(0.5, limb).mul(TSL.step(limb, 2.5)), isArm = TSL.step(2.5, limb).mul(TSL.step(limb, 4.5));
  const walk = posed.y.max(0), tuck = posed.y.negate().max(0), shape = TSL.positionGeometry;
  const stride = TSL.sin(posed.x).mul(walk);
  const legSwing = stride.mul(side).mul(0.6).add(tuck.mul(0.55));
  // Toe/heel roll, strongest on the swinging foot; the ankle bends separately from the leg.
  const toe = stride.mul(side).mul(-0.2).mul(TSL.float(1).sub(TSL.smoothstep(0.025, 0.065, shape.y)));
  const legged = swingX(swingX(shape, TSL.float(0.025), toe), TSL.float(LEG_PIVOT.y), legSwing);
  const raise = TSL.mix(posed.w, posed.z, left), spread = TSL.mix(looks.z, looks.y, left).sub(ARM_REST).mul(side);
  const armSwing = stride.mul(side).mul(-0.55).mul(TSL.float(1).sub(raise.mul(0.6)).max(0)).sub(raise);
  const pivot = TSL.vec3(side.mul(ARM_PIVOT.x), ARM_PIVOT.y, 0), fromShoulder = shape.sub(pivot);
  const armAxis = TSL.vec3(side.mul(Math.sin(ARM_REST)), -Math.cos(ARM_REST), 0);
  const stretch = TSL.floor(posed.x.div(Math.PI * 2)).mul(ARM_STRETCH);
  const lengthened = fromShoulder.add(armAxis.mul(TSL.smoothstep(0.012, 0.06, TSL.dot(fromShoulder, armAxis)).mul(stretch)));
  const armed = swingX(turnZ(lengthened, spread).add(pivot), TSL.float(ARM_PIVOT.y), armSwing);
  const offset = TSL.mix(TSL.mix(shape, legged, isLeg), armed, isArm).sub(shape)
    .add(eyeOffset(shape, limb, TSL.attribute<'vec4'>('wickFace', 'vec4')))
    .add(mouthOffset(shape, limb, TSL.attribute<'vec4'>('wickFace', 'vec4')));
  // The limbs' normals turn with them, or a raised arm would still be lit as if it hung down (dark on top).
  const normal = TSL.normalGeometry;
  const posedNormal = TSL.mix(TSL.mix(normal, swingX(normal, TSL.float(0), legSwing.add(toe)), isLeg), swingX(turnZ(normal, spread), TSL.float(0), armSwing), isArm);
  // Three applies instancing before positionNode. Transform the deformation as a vector with that same matrix,
  // so the eyes stay on the face during throws, topples, waddle and squash (translation must not apply twice).
  // On WebGPU a StorageInstancedBufferAttribute updates only when `needsUpdate` is set (and respects `uploadFirst`),
  // whereas `TSL.buffer` compiles a uniform buffer that re-uploads all 160 matrices on every draw call.
  const matrixBuffer = storageMatrices
    ? TSL.storage(matrices as StorageInstancedBufferAttribute, 'mat4' as const, CAPACITY)
    : TSL.buffer(matrices.array, 'mat4' as const, CAPACITY);
  // Three 0.186's Instance.js uses BufferNode.element; the matching types omit that array accessor.
  const instance = (matrixBuffer as typeof matrixBuffer & { element(index: Node): Node<'mat4'> }).element(TSL.instanceIndex);
  // Three's instancing has already set the local normal from the rest pose; replace it with the posed one (the
  // varying that carries it to the fragment stage is written after this, as for instancing itself). The instance
  // matrix itself stands in for its inverse transpose: the squash is mild, and it spares a 3×3 inverse per vertex.
  const position = TSL.Fn(() => {
    TSL.normalLocal.assign(instance.mul(TSL.vec4(posedNormal, 0)).xyz.normalize());
    return TSL.positionLocal.add(instance.mul(TSL.vec4(offset, 0)).xyz);
  })();
  // Lit wax glows from inside like a candle shade: honey-gold under the flame and through the rim, cream lower down,
  // and its edges glow where the light passes through the thinnest wax. The crowd's light only grazes it (candle
  // 0.45): at full strength every body bleached to white in a crowd.
  const height = TSL.positionGeometry.y.sub(FOOT).div(BODY_HEIGHT - FOOT).clamp(0, 1);
  const rim = TSL.float(1).sub(TSL.dot(TSL.normalView, TSL.vec3(0, 0, 1)).abs()).pow(2);
  // The thin melted lip glows brightest: the flame shines straight through it, like the icon's honeyed rim.
  const lip = TSL.smoothstep(0.86, 1.0, height);
  // (As in the icon: the glow gathers under the rim and fades down the column, which stays cream.)
  const inner = wax.mul(height.pow(2.2).mul(0.85).add(0.06).add(rim.mul(0.2)).add(lip.mul(0.6))).mul(glow);
  const warmth = TSL.mix(TSL.vec3(0.98, 0.64, 0.3), TSL.vec3(1.0, 0.78, 0.38), height);
  const emissive = warmth.mul(tint).mul(inner).add(TSL.vec3(1, 0.97, 0.9).mul(shine).mul(glow.mul(0.6).add(0.3)));
  const pores = night.relief(shape, TSL.normalGeometry, 0.035);
  const albedo = TSL.vertexColor().rgb.mul(TSL.mix(TSL.vec3(1), tint, wax)).mul(pores.mul(wax).mul(0.08).add(0.96));
  // Wax is glossy and soft at once: a broad sheen over the column, a tight shine on drips, eyes and the honey pool.
  // The eyes are glossy black, as in the icon: they take no candle light and no broad sheen (warm and moon glints
  // spread over them read brown and navy); their white catchlights give them their shine.
  const eyeball = TSL.step(4.5, limb).mul(TSL.step(limb, 6.5)).mul(TSL.float(1).sub(TSL.step(0.05, shine)));
  const bodyMaterial = night.createMaterial({ name: 'Wick wax', near: true, albedo, emissive, moon: 0.5, candle: 0.4, position,
    gloss: TSL.mix(wax.mul(-0.12).add(0.5).add(shine.mul(0.6)), TSL.float(0.04), eyeball), sharpness: 40, sheen: wax.mul(0.12),
    rim: TSL.float(0.2).mul(TSL.float(1).sub(eyeball)), candleOcclusion: eyeball.mul(0.92), bump: pores.mul(wax), bumpDepth: 0.0006 });
  const mesh = new THREE.InstancedMesh(body, bodyMaterial, 0);
  mesh.instanceMatrix = matrices;
  mesh.name = name;
  mesh.frustumCulled = false; mesh.count = 0;
  // Hidden behind something, every Wick shows through it as its own shadowed shape (see `silhouettes`). The far
  // Wicks' shape there is coarser still (`WICK_DETAIL.mask`), on the same per-Wick streams.
  const outline = detail === 'far' ? wickGeometry('mask') : body;
  if (outline !== body) { outline.setAttribute('wickPose', pose); outline.setAttribute('wickLook', look); outline.setAttribute('wickFace', face); }
  // (Only a burning Wick: one put out, lost or fading away has no outline. Its flame is the look's w.)
  const removeMask = silhouettes.addCrowd(mesh, position, TSL.positionGeometry.y.mul(WICK_SCALE), outline, looks.w);
  const removeSilhouette = (): void => { removeMask(); if (outline !== body) outline.dispose(); };
  return { mesh, pose, look, face, removeSilhouette, count: 0 };
}

/**
 * The crew on screen: three draws for any number of Wicks (wax bodies near and far, and flames with their glow). Every
 * frame each Wick's pose is interpolated between simulation steps and given its waddle, squash and flicker; its legs and
 * arms swing in the vertex shader from a per-Wick pose; each is drawn near or far by how large it shows (`FAR_PIXELS`).
 */
export class CrewView {
  readonly modelReady:Promise<void>;
  action?:WinterAction;
  celebrating=false;
  private kit?: Awaited<ReturnType<typeof costume>>;
  private readonly pools=new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY*4),4);
  private readonly spill=new THREE.Mesh(new THREE.InstancedBufferGeometry(),new MeshBasicNodeMaterial());
  private gone=false;
  private readonly pins = new KeeperCharm();
  setCharm(area:number|null):void {
    this.pins.setArea(area);
    for (const elf of this.elves.values()) this.pins.sync(elf.doll.model);
  }
  contacts(sim:import('../game/night-world.js').NightWorld,s:import('../render/actor-shadows.js').ActorShadows){
    for(const {doll} of this.elves.values())if(doll.model.visible)s.body(sim,doll.model,.56*doll.model.scale.x);
  }
  valleyShot?:import('../cinematic/valley-scenes.js').ValleyShot;
  private elves=new Map<number,{doll:Doll, gait:MiniMotion, flying:boolean, landing:number}>();
  private readonly present=new Set<number>();
  /** The near level's draw (the far one is `far.mesh`). */
  readonly bodies: THREE.InstancedMesh;
  readonly flames: THREE.Mesh;
  private readonly near: WickBatch;
  private readonly far: WickBatch;
  /** Each Wick's squared distance from the lens this frame, by its place in the crew (Infinity with no lens). */
  private distances = new Float32Array(CAPACITY);
  /** Whether Wicks far from the lens are drawn at the far level (`FAR_PIXELS`); off draws every one near (A/B reviews). */
  farLevel = true;
  private readonly expressions = new WickExpressions();
  readonly life = new WickLife();
  private readonly fire: WickFlames;
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly legs = { phase: 0, walk: 0 };
  private lens: THREE.Camera | null = null;
  /** Where the Wicks clinging to the Gloam are drawn this frame (its view seats them on its legs and back). */
  seats: ReadonlyMap<number, ClingSeat> | null = null;

  constructor(private readonly map: ForestMap, night: NightRender, private readonly parent: THREE.Object3D, storageMatrices = false) {
    this.near = wickBatch(night, 'near', 'Wick bodies', storageMatrices);
    this.far = wickBatch(night, 'far', 'Wick bodies (far)', storageMatrices);
    this.bodies = this.near.mesh;
    this.fire = new WickFlames(night, parent, CAPACITY);
    this.flames = this.fire.mesh;
    // A single terrain-following draw for all the little pools of amber light.
    const grid=new THREE.PlaneGeometry(2,2,8,8).rotateX(-Math.PI/2);
    const {geometry,material}=this.spill;
    geometry.setIndex(grid.index);
    geometry.setAttribute('position',grid.attributes.position);
    geometry.setAttribute('uv',grid.attributes.uv);
    geometry.setAttribute('pool',this.pools);
    geometry.instanceCount=0;
    const info=TSL.attribute('pool','vec4'),local=TSL.positionGeometry;
    const foot=TSL.vec3(info.x.add(local.x.mul(info.z)),0,info.y.add(local.z.mul(info.z)));
    material.positionNode=TSL.vec3(foot.x,night.groundExact(foot).add(.018),foot.z);
    material.colorNode=TSL.vec3(1,.37,.055);
    material.opacityNode=TSL.uv().sub(.5).length().mul(2).oneMinus().max(0).pow(2.3).mul(info.w);
    material.transparent=true;material.depthWrite=false;material.blending=THREE.AdditiveBlending;
    this.spill.frustumCulled=false;this.spill.name='Kottar • snow light';
    parent.add(this.near.mesh, this.far.mesh,this.spill);
    releaseOnceDrawn(this.near.mesh);
    releaseOnceDrawn(this.far.mesh);
    this.modelReady=Promise.all([
      costume('@project/assets/models/thaw/ember.glb',false,false,night),
      costume('@project/assets/models/thaw/moss.glb',false,false,night),
      costume('@project/assets/models/thaw/frost.glb',false,false,night),
      costume('@project/assets/models/thaw/spark.glb',false,false,night),
      costume('@project/assets/models/thaw/volcanic.glb',false,false,night),
      costume('@project/assets/models/thaw/slime.glb',false,false,night),
      costume('@project/assets/models/thaw/silver.glb',false,false,night),
      costume('@project/assets/models/thaw/zeues.glb',false,false,night),
    ]).then(kits=>{
      if(this.gone)kits.forEach(k=>k.dispose());
      else {this.variants=kits;this.kit=kits[0]}
    });
  }
  legend=false;
  private variants:Awaited<ReturnType<typeof costume>>[]=[];

  /** The play camera: a child of the game's root, found on first need. Null when there is none (nobody is hidden then). */
  private camera(): THREE.Camera | null {
    if (this.lens?.parent === this.parent) return this.lens;
    this.lens = null;
    for (const child of this.parent.children) if ((child as THREE.Camera).isCamera) { this.lens = child as THREE.Camera; break; }
    return this.lens;
  }

  cheering=0;
  charging=0;
  update(crew: Crew, alpha: number, time: number, dt: number, keeper: Keeper, threat: Threat, scene: WickScene | null = null, viewportHeight = 0): void {
    const farSq = this.prepare(crew, alpha, time, viewportHeight);
    this.life.update(crew, keeper, threat, dt, time, scene);
    this.fire.begin();
    let pools=0;
    const near = this.near, far = this.far, blink = 1 - Math.exp(-Math.min(dt, 0.1) * 12), flicker = 1 - Math.exp(-8 * dt);
    near.count = far.count = 0;
    this.present.clear();
    for(const elf of this.elves.values()) elf.doll.model.visible=false;
    const wicks = crew.wicks;
    const curling=this.charging>.12?crew.nextThrow():null;
    for (let i = 0; i < wicks.length; i++) {
      if (near.count + far.count >= CAPACITY) break;
      const wick = wicks[i], view = wick.view;
      this.present.add(wick.id);
      const called=this.action && this.action.call>=0 ? calledElf(i,this.action):null;
      if (!view || (called ? i>=8||!called.visible : this.celebrating ? i>=finaleCrew.length : view.hidden)) continue;
      const life = view.life, moving = view.walking;
      const batch = this.farLevel && this.distances[i] > farSq ? far : near, index = batch.count++;
      const shrink = this.placeBody(wick, life, moving, alpha, time, batch, index);
      if(this.kit){
        let elf=this.elves.get(wick.id);
        const variant=wick.role+(this.legend?4:0);
        if(elf&&elf.doll.model.userData.variant!==variant){elf.doll.dispose();elf=undefined}
        if(!elf){
          const doll=this.variants[variant].make();doll.model.userData.variant=variant;
          this.pins.attach(doll.model,true);
          this.parent.add(doll.model);
          elf={doll,gait:new MiniMotion(),flying:false,landing:0};
          this.elves.set(wick.id,elf);
        }
        const {doll}=elf, model=doll.model;
        model.visible=true;
        model.position.copy(this.position);
        model.quaternion.copy(this.rotation);
        model.scale.copy(this.scale).multiplyScalar(WICK_TOP/.55);
        const flying=wick.state==='flight';
        const shot=this.valleyShot;
        const grounded=!shot&&!called&&!this.celebrating&&wick!==curling&&
          (wick.state==='follow'||wick.state==='idle'||wick.puppet||wick.working);
        if(!grounded)elf.gait.reset();
        if(shot){
          if(!shot.team||i>=4){model.visible=false;continue}
          const final=shot.id==='end',x=shot.x+shot.sign*(i-1.5)*.56,z=shot.z+shot.sign*(final?.71:.64);
          const arrival=shot.index===0?Math.max(0,1-(shot.seconds-i*.07)/.65):0;
          const pz=z+.52*shot.sign*arrival;
          model.position.set(x,this.map.ground(x,pz),pz);
          model.rotation.set(0,(shot.sign<0?Math.PI:0)+(1.5-i)*.23,0);
          model.scale.setScalar(.78);
          doll.pose(arrival>0?'Walk':final?(shot.index>=3?'Cheer':'Idle'):i%2?'Work':'Idle',dt,undefined,1+i*.055);
          continue;
        }else if(wick.state==='ride'){
          model.rotation.set(0,keeper.heading+.11*Math.sin(time*1.7+wick.seed*7),0);
          model.scale.setScalar(.74);
          doll.pose(wick.stateTime<.52?'Cheer':'Idle',dt,undefined,.96+wick.seed*.17);
        }else if(called){
          model.position.set(called.x,this.map.ground(called.x,called.z)+called.lift,called.z);
          model.rotation.set(0,called.yaw,0);
          model.scale.setScalar(.83);
          doll.pose('Cheer',dt,undefined,1.2);
        }else if(this.celebrating){
          // Stage the surviving crew outside the railway. Do not change simulation coordinates.
          const {x,z,sign,row}=finaleCrew[i];
          const wave=Math.max(0,(this.action?.cheer??0)*14-row*.25);
          const hop=wave<3?.23*Math.abs(Math.sin(wave*Math.PI)):0;
          model.position.set(x,this.map.ground(x,z)+hop,z);
          model.rotation.set(0,-sign*1.63,0);
          model.scale.setScalar(.83);
          doll.pose('Idle',dt,undefined,.91+wick.seed*.26);
        }else if(wick.state==='hatch' && wick.apex===0 && wick.fromLift===0){
          model.position.y=this.map.ground(model.position.x,model.position.z);
          model.rotation.set(0,wick.heading,0);
          doll.pose('Walk',dt,undefined,1.18);
          elf.landing=0;
        }else if(wick.state==='snuffed' && wick.hp===0){
          model.rotation.set(0,wick.heading,0);
          model.position.y=this.map.ground(model.position.x,model.position.z);
          model.scale.y*=1+.034*Math.sin(wick.stateTime*4.2);
          doll.pose('Curl',dt,Math.min(1,wick.stateTime/.34),1,0);
          elf.landing=0;
        }else if(wick===curling){
          doll.pose('Curl',dt,Math.min(1,this.charging*2),1,0);
        }else if(wick.castFor>0&&wick.state==='fight'){
          const u=1-wick.castFor/.48;
          model.rotation.set(0,wick.castYaw,0);
          model.position.y+=Math.sin(Math.PI*u)*.36;
          doll.pose('Attack',dt,u,1,.045);
        }else if(flying){
          model.rotation.set(0,wick.heading,0);
          // Finish a whole roll before landing, even on a short throw.
          if(wick.stateTime<0) doll.pose('Curl',dt,Math.max(0,1+wick.stateTime/.09),1,0);
          else {
            const turns=Math.max(1,Math.round(Math.hypot(wick.toX-wick.fromX,wick.toZ-wick.fromZ)/2.1));
            doll.pose('Roll',dt,(turns*wick.stateTime/wick.flightDuration)%1,1,0);
            model.scale.multiplyScalar(1.12);
          }
          elf.landing=0;
        } else {
          if(elf.flying) elf.landing=.24;
          if(elf.landing>0){
            doll.pose('Uncurl',dt,1-elf.landing/.24,1,0);
            elf.landing=Math.max(0,elf.landing-dt);
          } else if(wick.state==='snuffed'||wick.state==='lost'||wick.state==='taken') doll.pose('Hold',dt,0);
          else if(this.cheering>0)doll.pose('Cheer',dt);
          else if(grounded)elf.gait.pose(doll,wick,keeper,dt,time,wick.working||wick.puppet);
          else if(moving) doll.pose('Walk',dt,undefined,Math.min(1.75,.65+view.speed*.21));
          else doll.pose('Idle',dt,undefined,.87+wick.seed*.25);
        }
        doll.expression(time+wick.seed*11,0);
        if(this.cheering>0&&!called&&!this.celebrating&&wick.state==='follow'){
          const phase=(1.4-this.cheering)*2.3-(i%5)*.09;
          if(phase>0&&phase<2){
            const hop=Math.abs(Math.sin(Math.PI*phase));
            model.position.y+=hop*.24;model.rotation.z+=hop*(i%2?-.18:.18);
            doll.expression(time+wick.seed*11,hop);
          }
        }
        const ember=(called||this.celebrating||wick.lit)?1+.09*Math.sin(time*3.2+wick.seed*13):0;
        const vitality=called||this.celebrating?1:wick.hp===1 ? .32:wick.hp===2 ? .74:1;
        if(!called&&!this.celebrating&&wick.hurtGrace>1.19&&wick.hp<3){
          model.rotation.z+=Math.sin((1.45-wick.hurtGrace)*24)*.15;
        }
        for(const part of doll.luminous)part.userData.ember=ember*vitality;
        if(ember){
          const {x,y,z}=model.position;
          const contact=1-smoothstep(.04,.48,y-this.map.ground(x,z));
          if(contact>0)this.pools.setXYZW(pools++,x,z,.43*model.scale.x,.62*contact*ember*vitality);
        }
        elf.flying=flying;
      }
      this.writePose(wick, life, moving, batch, index, shrink / WICK_SCALE, time);
      this.expressions.write(wick, view, keeper, threat, blink, time, batch.face.array as Float32Array, index);
      const top = WICK_TOP * this.scale.y;
      this.axis.set(0, top, 0).applyQuaternion(this.rotation);
      this.position.add(this.axis);
      this.fire.add(wick, view, this.position, shrink, crew.company(wick), flicker, time, life.flare, life.lean);
    }
    for (const batch of [near, far]) {
      // (An empty batch is left out of the frame: the far one whenever every Wick is near, the near one when all are far.)
      batch.mesh.count = this.kit ? 0 : batch.count; batch.mesh.visible = poolDrawn(batch.mesh.count);
      if (!batch.mesh.visible) continue;
      uploadFirst(batch.mesh.instanceMatrix, batch.count);
      uploadFirst(batch.pose, batch.count); uploadFirst(batch.look, batch.count); uploadFirst(batch.face, batch.count);
    }
    this.fire.end();
    this.spill.geometry.instanceCount=pools;
    this.spill.visible=pools>0;
    if(pools)uploadFirst(this.pools,pools);
    if(this.kit){
      this.flames.visible=false;
      for(const [id,elf] of this.elves) if(!this.present.has(id)){elf.doll.dispose();this.elves.delete(id);}
    }
  }

  /**
   * Each Wick's speed and gait once for the frame, whether the lens can see it (see `HIDE`) and how far from it it is;
   * returns the squared distance past which a Wick is drawn far (see `FAR_PIXELS`).
   */
  private prepare(crew: Crew, alpha: number, time: number, viewportHeight = 0): number {
    const lens = this.camera();
    let ex = 0, ey = 0, ez = 0, fx = 0, fy = 0, fz = 0, rx = 0, ry = 0, rz = 0, side = 0, reach = 0, farSq = Infinity;
    if (crew.wicks.length > this.distances.length) this.distances = new Float32Array(crew.wicks.length * 2);
    if (lens) {
      const e = lens.matrixWorld.elements;
      ex = e[12]; ey = e[13]; ez = e[14]; fx = -e[8]; fy = -e[9]; fz = -e[10]; rx = e[0]; ry = e[1]; rz = e[2];
      // The view's half width at a metre out (the projection's x scale is its inverse), and the margin along a side plane.
      const slope = 1 / Math.abs(lens.projectionMatrix.elements[0] || 1);
      side = slope; reach = HIDE.margin * Math.sqrt(1 + slope * slope);
      // A Wick's wax (about 0.45 m) shows `FAR_PIXELS` tall at this distance, at the most the view is drawn at.
      const pixels = (viewportHeight || globalThis.innerHeight || 900) * Math.min(globalThis.devicePixelRatio || 1, 1.5);
      const distance = 0.45 * Math.abs(lens.projectionMatrix.elements[5]) * pixels / (2 * FAR_PIXELS);
      farSq = distance * distance;
    }
    const far = HIDE.far * HIDE.far, wicks = crew.wicks;
    for (let i = 0; i < wicks.length; i++) {
      const wick = wicks[i], view = this.life.state(wick, time);
      const vx = wick.vx, vz = wick.vz;
      view.speed = Math.sqrt(vx * vx + vz * vz);
      view.walking = wickWalking(wick);
      let hidden = false;
      const x = wick.px + (wick.x - wick.px) * alpha, z = wick.pz + (wick.z - wick.pz) * alpha;
      view.ground = this.map.ground(x, z);
      this.distances[i] = Infinity;
      if (lens) {
        const dx = x - ex, dz = z - ez;
        if (dx * dx + dz * dz > far) hidden = true;
        else {
          const dy = view.ground + wick.plift + (wick.lift - wick.plift) * alpha + 0.5 - ey;
          const ahead = dx * fx + dy * fy + dz * fz, across = Math.abs(dx * rx + dy * ry + dz * rz);
          hidden = ahead < -HIDE.margin || across > ahead * side + reach;
          this.distances[i] = dx * dx + dy * dy + dz * dz;
        }
      }
      view.hidden = hidden && wick.state!=='ride';
    }
    return farSq;
  }

  private placeBody(wick: Wick, life: WickLifePose, moving: boolean, alpha: number, time: number, batch: WickBatch, body: number): number {
    const x = wick.px + (wick.x - wick.px) * alpha, z = wick.pz + (wick.z - wick.pz) * alpha;
    const lift = wick.plift + (wick.lift - wick.plift) * alpha;
    const ground = wick.view?.ground ?? this.map.ground(x, z);
    const fading = wick.swallowed ? 1 - smoothstep(0.6, 1, wick.stateTime / wick.flightDuration) * 0.9
      : wick.state === 'lost' ? Math.max(0, Math.min(1, 1 - wick.stateTime / 1.6)) : wick.state === 'taken' ? (wick.held ? 1 : Math.max(0, 1 - wick.stateTime / 1.35)) : 1;
    // Waddling: a small bob per step on its little legs; standing Wicks breathe.
    const stepWave = moving ? Math.abs(Math.sin(wick.hop * Math.PI)) : Math.max(0, Math.sin(time * 2.2 + wick.seed * 30)) * 0.15;
    const airborne = wick.state === 'flight' || wick.state === 'hatch' || wick.state === 'cling' || wick.state === 'taken' || wick.swallowed;
    const bob = airborne || this.kit ? 0 : stepWave * 0.03;
    const squash = this.kit ? life.squash : (wick.state === 'flight' ? 1.1 : 1 - (moving ? (1 - stepWave) * 0.05 : 0) + stepWave * 0.03) * life.squash;
    const seat = wick.state === 'cling' ? this.seats?.get(wick.id) : undefined;
    if (seat) {
      // Climbing the Gloam: on its leg or its back as its view seats it, leaning and hopping along its own up.
      this.rotation.copy(seat.quaternion);
      this.axis.set(1, 0, 0); this.tilt.setFromAxisAngle(this.axis, life.pitch); this.rotation.multiply(this.tilt);
      this.axis.set(0, 0, 1); this.tilt.setFromAxisAngle(this.axis, life.roll); this.rotation.multiply(this.tilt);
      this.axis.set(0, life.lift, 0).applyQuaternion(seat.quaternion);
      this.position.set(seat.x, seat.y, seat.z).add(this.axis);
    } else {
      this.position.set(x, ground + lift + bob + (life.lift), z);
      this.orient(wick, life, moving, airborne);
    }
    const tall = 0.94 + wick.seed * 0.14, shrink = fading * WICK_SCALE;
    const plump = 0.96 + (1 - wick.seed) * 0.12;
    this.scale.set(shrink * plump / Math.sqrt(squash), shrink * squash * tall, shrink * plump / Math.sqrt(squash));
    this.matrix.compose(this.position, this.rotation, this.scale);
    batch.mesh.setMatrixAt(body, this.matrix);
    return shrink;
  }

  private orient(wick: Wick, life: WickLifePose, moving: boolean, airborne: boolean): void {
    this.rotation.setFromAxisAngle(this.up, wick.heading + life.yaw);
    if (wick.swallowed) {
      // Sucked up into the Snuffer's maw: tumbling head over heels, rolling a little its own way.
      this.axis.set(Math.cos(wick.heading), 0, -Math.sin(wick.heading));
      this.tilt.setFromAxisAngle(this.axis, wick.stateTime * 15);
      this.rotation.premultiply(this.tilt);
      this.axis.set(Math.sin(wick.heading), 0, Math.cos(wick.heading));
      this.tilt.setFromAxisAngle(this.axis, (wick.seed - 0.5) * wick.stateTime * 9);
      this.rotation.premultiply(this.tilt);
    } else if (wick.state === 'snuffed' || wick.state === 'lost') {
      // Tipped over on its side.
      const topple = wick.state === 'snuffed' ? Math.min(1, wick.stateTime * 4) : 1;
      this.axis.set(Math.cos(wick.heading), 0, -Math.sin(wick.heading));
      this.tilt.setFromAxisAngle(this.axis, (wick.topple || 1.2) * topple * 1.1);
      this.rotation.premultiply(this.tilt);
    } else if (wick.state === 'flight') {
      this.axis.set(Math.cos(wick.heading), 0, -Math.sin(wick.heading));
      this.tilt.setFromAxisAngle(this.axis, Math.max(0, wick.stateTime) * 14);
      this.rotation.premultiply(this.tilt);
    } else if (moving && !this.kit) {
      // A side-to-side waddle in time with the steps.
      this.axis.set(Math.sin(wick.heading), 0, Math.cos(wick.heading));
      this.tilt.setFromAxisAngle(this.axis, Math.sin(wick.hop * Math.PI) * 0.09);
      this.rotation.premultiply(this.tilt);
    }
    if (!airborne && wick.state !== 'snuffed' && wick.state !== 'lost') {
      this.axis.set(1, 0, 0); this.tilt.setFromAxisAngle(this.axis, life.pitch); this.rotation.multiply(this.tilt);
      this.axis.set(0, 0, 1); this.tilt.setFromAxisAngle(this.axis, life.roll); this.rotation.multiply(this.tilt);
    }
  }

  private writePose(wick: Wick, life: WickLifePose, moving: boolean, batch: WickBatch, body: number, fading: number, time: number): void {
    const poses = batch.pose.array as Float32Array, looks = batch.look.array as Float32Array, offset = body * 4;
    const stretch = Math.min(30, Math.round(life.reach / WICK_SCALE / ARM_STRETCH));
    legPose(wick, life, moving, time, this.legs);
    poses[offset] = this.legs.phase % (Math.PI * 2) + stretch * Math.PI * 2;
    poses[offset + 1] = this.legs.walk;
    poses[offset + 2] = life.armL; poses[offset + 3] = life.armR;
    looks[offset] = PACKED[Math.floor(wick.seed * 977) % PACKED.length];
    looks[offset + 1] = life.spreadL; looks[offset + 2] = life.spreadR; looks[offset + 3] = wick.flame * fading;
  }

  /** The Snuffer's maw while it draws (`DrawView`): drawn Wicks' flames strain toward (x, z); `strength` 0 lets them go. */
  pullFlames(x: number, z: number, strength: number): void { const pull = this.fire.pull; pull.x = x; pull.z = z; pull.strength = strength; }

  /** Point of a Wick's flame (for effects). */
  flamePoint(wick: Wick, out: THREE.Vector3): THREE.Vector3 {
    if (this.fire.point(wick, out)) return out;
    return out.set(wick.x, this.map.ground(wick.x, wick.z) + wick.lift + (WICK_TOP + 0.07) * WICK_SCALE, wick.z);
  }

  dispose(): void {
    this.pins.dispose(); this.gone=true; for(const elf of this.elves.values()) elf.doll.dispose(); this.elves.clear(); this.variants.forEach(k=>k.dispose());
    for (const batch of [this.near, this.far]) {
      batch.removeSilhouette();
      batch.mesh.removeFromParent(); batch.mesh.geometry.dispose(); (batch.mesh.material as THREE.Material).dispose(); batch.mesh.dispose();
    }
    this.fire.dispose();
    this.spill.removeFromParent();this.spill.material.dispose();this.spill.geometry.dispose();
  }
}
