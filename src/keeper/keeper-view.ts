import { KalimbaRig, holdKalimba } from './kalimba-rig.js';
import { loadProjectModel } from '../render/imported-model.js';
import { costume, type Doll } from '../render/kottar-rig.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { handheld } from '../render/device-tier.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { GAIT_STEPS, type Keeper } from './keeper.js';
import { stridePose, fallPose } from './britta-motion.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { KeeperCharm } from './keeper-charm.js';
import { KeeperEyes } from './keeper-eyes.js';
import { keeperTextures, type KeeperTextures } from './keeper-textures.js';
import { CROWN, HEAD_PIVOT, PACK_PIVOT, LANTERN_HOOK, ARM_ROOT, HAND, ROBE_CLOTH, ROBE_TUNING, armGeometry, backpackGeometry, bodyGeometry, bootGeometry, crankGeometry, headGeometry, lanternGeometry, lidGeometry, musicBoxGeometry, robeCloth } from './keeper-shapes.js';
import { keeperMaterial, turnXZ } from './keeper-material.js';
import { HoodDangle, KeeperMotion, Spring } from './keeper-motion.js';
import { KeeperLife, type KeeperActPose, type KeeperReaction, type KeeperSituation } from './keeper-life.js';
import { angleDelta, easeBack, lerp, smoothstep } from '../util/math.js';
import { KEEPER } from '../config.js';
import type { Rhythm } from '../audio/music-box.js';
import { silhouettes } from '../render/silhouette.js';
import type { Threat } from '../gloam/gloam.js';
import { CoatCloth } from '../cinematic/coat-cloth.js';
import { reducedMotion } from '../util/motion.js';
import { charmGeometry } from '../items/charm-geometry.js';
import type { Effects } from '../fx/effects.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

/** The Keeper's eyes above their feet (metres): where a cutscene's focus with a height is looked up or down to from. */
const EYES_UP = 0.72;

/** Seconds of a throw after the grab: the whip, the follow-through and the recovery. */
const WHIP = 0.08, FOLLOW = 0.14, RECOVER = 0.2;

/**
 * A sidearm toss, `t` seconds into a throw: the throwing arm's pitch (negative lifts it) and swing (positive out to the
 * side and back), the torso's twist, a forward lean, a hop, and how much the left hand alone holds the box. The hood is
 * too big for an overhand throw to read, so the hand goes out wide, where it is seen from every side.
 */
function throwPose(t: number, out: { pitch: number; swing: number; twist: number; lean: number; hop: number; hold: number }): void {
  const grab = KEEPER.throwGrab;
  out.pitch = 0; out.swing = 0; out.twist = 0; out.lean = 0; out.hop = 0; out.hold = 0;
  if (t < 0 || t > grab + WHIP + FOLLOW + RECOVER) return;
  out.hold = 1 - smoothstep(0, 1, (t - grab - WHIP - FOLLOW) / RECOVER);
  if (t < grab) {
    // Wind up: the hand swings out to the side and back, catching the Wick, as the torso turns away.
    const e = smoothstep(0, 1, t / grab);
    out.pitch = -0.75 * e; out.swing = 1.75 * e; out.twist = 0.3 * e; out.lean = -0.04 * e;
  } else if (t < grab + WHIP) {
    // The whip: round and forward at shoulder height, fast, the torso unwinding through it.
    const u = (t - grab) / WHIP, e = u * u;
    out.pitch = lerp(-0.75, -0.45, e); out.swing = lerp(1.75, -0.2, e); out.twist = lerp(0.3, -0.36, e); out.lean = lerp(-0.04, 0.14, e);
    out.hop = Math.sin(u * Math.PI) * 0.022;
  } else if (t < grab + WHIP + FOLLOW) {
    // Follow-through: across the body and down.
    const u = (t - grab - WHIP) / FOLLOW, e = 1 - (1 - u) * (1 - u);
    out.pitch = lerp(-0.45, 0.15, e); out.swing = lerp(-0.2, -0.75, e); out.twist = lerp(-0.36, -0.18, e); out.lean = lerp(0.14, 0.06, e);
  } else {
    // Back to holding the box.
    const e = smoothstep(0, 1, (t - grab - WHIP - FOLLOW) / RECOVER);
    out.pitch = lerp(0.15, 0, e); out.swing = lerp(-0.75, 0, e); out.twist = lerp(-0.18, 0, e); out.lean = lerp(0.06, 0, e);
  }
}

/** Where the arms hinge: the box rises from the chest to the face on this pivot. */
const SHOULDER = { y: 0.64, z: 0.04 };
/** The box raised to call the crew: how far the arms swing up (radians at full lift) and how much longer they reach. */
const BOX_UP = { angle: 1.4, reach: 0.32 } as const;

/**
 * A keepsake held up high (the "item get"): seconds of the crouch (the lens swinging round meanwhile, `ItemGetShot`), the
 * snap up, the hold and the lowering; where each hand reaches, from its shoulder, in the arms' frame (up and a little out
 * and forward: a V, so the mittens show either side of the hood), how much the stubby arms stretch to get there; where the
 * locket hangs over the hood, how big it is and which way it faces (toward the lens's usual side, rocking).
 */
const PRESENT = { crouch: 0.32, raise: 0.24, hold: 2.0, lower: 0.45, reach: new THREE.Vector3(0.05, 0.97, 0.2), stretch: 0.55, shrug: 0.05,
  at: new THREE.Vector3(0, 0.74, 0.12), size: 1.25, face: 0.3, rock: 0.42 };
const PRESENT_TIME = PRESENT.crouch + PRESENT.raise + PRESENT.hold + PRESENT.lower;
/** How bright its rays burn (they bloom; past about 1 they wash the locket out). */
const RAY_GLOW = 0.75;
/** Each arm's length from its shoulder to its mitten, in its own frame (left, right): what a stretch lengthens. */
const ARM_AXIS = ([-1, 1] as const).map(side => new THREE.Vector3(side * (HAND.x - ARM_ROOT.x), HAND.y - ARM_ROOT.y, HAND.z - ARM_ROOT.z).normalize());
/** Each arm turned from how it holds the box to reaching up for the locket (left, right). */
const REACH_UP = ([-1, 1] as const).map((side, i) => new THREE.Quaternion().setFromUnitVectors(ARM_AXIS[i], new THREE.Vector3(side * PRESENT.reach.x, PRESENT.reach.y, PRESENT.reach.z).normalize()));


/**
 * The Keeper on screen: a hooded figure in maroon wool with scrollwork-embroidered bands, a rust cowl, a leather pack
 * with a little brass lantern swinging under it, and the music box held at the chest. A waddle with a bob and sway;
 * the robe is cloth (it swings after each step, lags the walk and flares on a turn), the hood's tip and the cowl's
 * end flop. The crank always turns
 * (it is the night's music); calling the crew raises the box to the face on both arms, spins the crank and opens the
 * lid on the glowing velvet inside.
 */
export class KeeperView {
  speech=0;
  speechTime=0;
  readonly globeReady:Promise<void>;
  readonly brittaReady:Promise<void>;
  private readonly charm: KeeperCharm;
  private musicTree?: THREE.Object3D;
  private windKey?: THREE.Object3D;
  private musicAngle = 0;
  private readonly globeMaterials = new Set<THREE.Material>();
  get shadowModel(){return this.root.visible?this.britta?.model:undefined}
  private britta?: Doll;
  private wardrobe?: Awaited<ReturnType<typeof costume>>;
  private gone=false;
  private removeSilhouette: () => void;
  readonly root = new THREE.Group();
  /** The whole figure tumbling (a dodge roll, a fall): turned about `inner`'s pivot, a little over the ground. */
  private readonly tumble = new THREE.Group();
  private readonly inner = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly backpack = new THREE.Group();
  private readonly motion = new KeeperMotion();
  private readonly arms = new THREE.Group();
  /** Each arm swings on its own shoulder: the right throws and turns the crank, the left keeps the box. */
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  /** Each arm's sleeve and mitten, lengthened along the arm (not thickened) when it reaches up high (left, right). */
  private readonly armStretch = [new THREE.Group(), new THREE.Group()];
  private readonly armSwing = new Spring(1500, 62);
  private readonly pose = { pitch: 0, swing: 0, twist: 0, lean: 0, hop: 0, hold: 0 };
  private throwClock = 9;
  private lastSwing = 0;
  private wasCalling = false;
  private dip = 9;
  private bar = 0;
  private readonly box = new THREE.Group();
  private readonly lid = new THREE.Group();
  private readonly crank = new THREE.Group();
  private readonly lantern = new THREE.Group();
  private readonly feet: THREE.Mesh[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  private readonly eyes = new KeeperEyes();
  /** The cloth, thread, leather and wood textures, shared with Granny (the old Keeper is made of the same stuff). */
  readonly textures: KeeperTextures;
  private readonly boxGlow = TSL.uniform(0);
  /** The cowl tail's swing: (sideways, backward). */
  private readonly flop = TSL.uniform(new THREE.Vector2());
  /** The hood tip's swing about the crown: (whole tip about X, about Z, its bulb about X, about Z). */
  private readonly dangle = TSL.uniform(new THREE.Vector4());
  private readonly hoodTip = new HoodDangle();
  private readonly crown = new THREE.Vector3();
  readonly life = new KeeperLife();
  /** The robe's cloth, carried by the figure as it moves (its offsets a little texture the robe's shader reads). */
  private readonly robe = new CoatCloth(robeCloth(), handheld() ? { ...ROBE_TUNING, most: 2 } : ROBE_TUNING);
  private readonly pendulum = new Spring(55, 3.2);
  private readonly gesture = new Spring(105, 12);
  private crankAngle = 0;
  private crankSpeed = 2.2;
  private lift = 0;
  private lastHeading = 0;
  /** Seconds since the Keeper was knocked flat (the fall's own clock). */
  private downTime = 0;
  /** Seconds into holding a keepsake up (`PRESENT`; past `PRESENT_TIME` none), the locket held, its rays, the sparkles' clock. */
  private presentClock = 9;
  private readonly locket: THREE.Group = new THREE.Group();
  /** The golden locket, and the keepsake just found held up in its place (its own model, once loaded). */
  private readonly charmMesh: THREE.Mesh;
  private held: THREE.Object3D | null = null;
  private readonly rays: { mesh: THREE.Mesh; strength: { value: number } };
  private sparkleTimer = 0;
  private readonly sparklePoint = new THREE.Vector3();
  /** Where its sparkles go (set once the effects exist). */
  effects: Effects | null = null;
  /** Scratch the frame fills in and hands to the Keeper's life, the waltz and the cloth: nothing is allocated per frame. */
  private readonly situation: KeeperSituation = { speed: 0, accel: 0, turn: 0, heading: 0, x: 0, z: 0, calling: false, throwing: false, directed: false, threat: null, wind: 0, eyes: 0 };
  private readonly waltz = { sway: 0, bob: 0, tap: 0, side: 0, bar: 0 };
  private readonly breeze = { windSide: 0, windAhead: 0, gust: 1 };

  constructor(private readonly map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D) {
    this.root.name = 'Keeper';
    this.textures = keeperTextures();
    // The body: the cowl's end flops; the robe (and all that lies on it: bands, patch, straps) moves with its cloth,
    // each vertex by the cloth's offset where it hangs on it (`keeperCloth`: round, up), the ring joined at the back.
    const part = TSL.attribute<'vec3'>('keeperPart', 'vec3'), at = TSL.attribute<'vec2'>('keeperCloth', 'vec2'), { columns, rows } = ROBE_CLOTH;
    const hang = TSL.texture(this.robe.texture, TSL.vec2(at.x.add(0.5 / columns), at.y.mul((rows - 1) / rows).add(0.5 / rows))).xyz.mul(reducedMotion ? 0.4 : 1);
    const displaced = TSL.positionLocal.add(TSL.vec3(this.flop.x, 0, this.flop.y).mul(part.z.mul(part.z))).add(hang);
    const body = new THREE.Mesh(bodyGeometry(), keeperMaterial(night, this.textures, 'Keeper', { position: displaced }));
    // Everything that moves as a whole shares one material; the velvet inside the box glows while it plays loud.
    const gear = keeperMaterial(night, this.textures, 'Keeper gear', { glow: this.boxGlow });
    // The hood's tip swings about the crown, the bulb further than the rest (the weight runs 0 at the crown to 1 at
    // its end); its normals turn with it so the light stays true as it flops.
    const hinge = TSL.vec3(0, CROWN - HEAD_PIVOT.y, 0), weight = part.z, end = weight.mul(weight).mul(weight.sqrt());
    const swingX = this.dangle.x.mul(weight).add(this.dangle.z.mul(end)), swingZ = this.dangle.y.mul(weight).add(this.dangle.w.mul(end));
    const hood = new THREE.Mesh(headGeometry(), keeperMaterial(night, this.textures, 'Keeper hood', {
      eyes: { centre: this.eyes.centre, spread: 0.066, reach: 0.055, strength: 0.024, open: this.eyes.open },
      position: TSL.Fn(() => {
        TSL.normalLocal.assign(turnXZ(TSL.normalLocal, swingX, swingZ));
        return turnXZ(TSL.positionLocal.sub(hinge), swingX, swingZ).add(hinge);
      })(),
    }));
    const pack = new THREE.Mesh(backpackGeometry(), gear);
    this.head.name = 'Keeper head'; this.backpack.name = 'Keeper backpack';
    this.head.position.copy(HEAD_PIVOT); this.backpack.position.copy(PACK_PIVOT);
    const leftArmMesh = new THREE.Mesh(armGeometry(-1), gear), rightArmMesh = new THREE.Mesh(armGeometry(1), gear);
    this.leftArm.position.set(-ARM_ROOT.x, ARM_ROOT.y, ARM_ROOT.z); this.leftArm.add(this.stretchable(0, leftArmMesh));
    this.rightArm.position.set(ARM_ROOT.x, ARM_ROOT.y, ARM_ROOT.z); this.rightArm.add(this.stretchable(1, rightArmMesh));
    // Pitch the arm, then swing it about the shoulder's upright: a sidearm arc.
    this.rightArm.rotation.order = 'YXZ'; this.leftArm.rotation.order = 'YXZ';
    const boxBody = new THREE.Mesh(musicBoxGeometry(), gear), lid = new THREE.Mesh(lidGeometry(), gear), crank = new THREE.Mesh(crankGeometry(), gear);
    const lanternMesh = new THREE.Mesh(lanternGeometry(), gear);
    this.lid.position.set(0, 0.146, -0.09); this.lid.add(lid);
    this.crank.position.set(0.123, 0.075, 0); this.crank.add(crank);
    this.box.add(boxBody, this.lid, this.crank);
    this.lid.visible=false;
    const crystal=new THREE.Mesh(new THREE.SphereGeometry(.143,28,20),new THREE.MeshBasicMaterial({color:0xbce6ff,transparent:true,opacity:.24,depthWrite:false}));
    crystal.position.y=.204;this.box.add(crystal);this.meshes.push(crystal);
    const originalBox = new THREE.Group();
    originalBox.add(boxBody,this.lid,this.crank,crystal);
    originalBox.visible=false;this.box.add(originalBox);
    this.charm = new KeeperCharm();
    this.globeReady=costume('@project/assets/models/thaw/kalimba.glb',false,true,this.night).then(kit=>{
      if(this.gone){kit.dispose();return}
      this.flaskKit=kit;this.flask=kit.make();
      originalBox.visible=false;this.box.add(this.flask.model);
    });
    this.box.position.set(0, -0.25, 0.27);
    this.arms.position.set(0, SHOULDER.y, SHOULDER.z);
    this.arms.add(this.leftArm, this.rightArm, this.box);
    this.lantern.position.copy(LANTERN_HOOK).sub(PACK_PIVOT);
    this.lantern.scale.setScalar(1.45);
    this.lantern.add(lanternMesh);
    const boots = bootGeometry();
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(boots, gear);
      foot.position.set(side * 0.12, 0, 0.1);
      this.feet.push(foot); this.inner.add(foot);
    }
    this.head.add(hood, this.eyes.mesh);
    this.backpack.add(pack, this.lantern);
    this.figure.add(body, this.head, this.backpack, this.arms);
    this.inner.add(this.figure);
    this.tumble.add(this.inner);
    this.root.add(this.tumble);
    this.meshes.push(body, hood, pack, leftArmMesh, rightArmMesh, boxBody, lid, crank, lanternMesh, ...this.feet);
    for (const mesh of this.meshes) mesh.frustumCulled = false;
    // Hidden behind a trunk, a fern or a rise, the Keeper shows through it as one shadowed shape (the foreground stays
    // whole); the eyes, lid and crank are too small to change its outline.
    for (const mesh of [lid, crank]) mesh.userData.silhouette = false;
    // The keepsake raised overhead: a gold locket that turns, and gold rays fanning out behind it (camera-facing, additive).
    const gold = new MeshBasicNodeMaterial({ name: 'Keeper keepsake' });
    gold.toneMapped = false; gold.fog = false;
    // Lit as if by a soft light above and to the left of the lens, with a hot glint where it catches it, a warm rim and the
    // night mirrored in it (dark below, bright above), so the dome reads as worked gold however it turns; its face is
    // engraved (two rings and a beaded border round a sunburst); the garnet glows from within.
    const n = TSL.normalView, key = TSL.vec3(-0.45, 0.65, 0.6).normalize(), half = key.add(TSL.vec3(0, 0, 1)).normalize();
    const diffuse = TSL.dot(n, key).max(0), glint = TSL.dot(n, half).max(0).pow(42), rim = TSL.float(1).sub(TSL.dot(n, TSL.vec3(0, 0, 1)).abs()).pow(2);
    const metal = TSL.vertexColor().r, local = TSL.positionLocal, r = local.xy.length(), around = TSL.atan(local.y, local.x);
    const groove = (at: number, width: number) => TSL.exp(r.sub(at).div(width).pow(2).negate());
    const beads = groove(0.141, 0.006).mul(TSL.cos(around.mul(30)).max(0).pow(2));
    const rays = TSL.cos(around.mul(12)).max(0).pow(6).mul(TSL.smoothstep(0.042, 0.05, r)).mul(TSL.smoothstep(0.1, 0.09, r));
    const face = TSL.smoothstep(0.004, 0.012, local.z.abs()).mul(TSL.smoothstep(0.158, 0.15, r));
    const cut = TSL.float(1).sub(groove(0.104, 0.0035).add(groove(0.128, 0.0035)).mul(0.6).add(rays.mul(0.35)).sub(beads.mul(0.5)).mul(face)).clamp(0.2, 1.3);
    const mirror = TSL.mix(TSL.vec3(0.3, 0.14, 0.04), TSL.vec3(1.0, 0.74, 0.32), TSL.smoothstep(-0.25, 0.55, n.y));
    const gilt = mirror.mul(diffuse.mul(0.6).add(0.3)).mul(cut).add(TSL.vec3(1.0, 0.86, 0.6).mul(glint).mul(1.3)).add(TSL.vec3(0.9, 0.45, 0.1).mul(rim).mul(0.45));
    gold.colorNode = TSL.mix(TSL.vec3(0.55, 0.05, 0.03).add(TSL.vec3(1.0, 0.5, 0.4).mul(glint)), gilt, metal);
    const charm = this.charmMesh = new THREE.Mesh(charmGeometry(), gold);
    charm.scale.setScalar(PRESENT.size);
    this.rays = raySprite(night);
    this.locket.add(charm, this.rays.mesh);
    this.locket.position.copy(PRESENT.at); this.locket.visible = false;
    this.arms.add(this.locket);
    for (const mesh of [charm, this.rays.mesh]) { mesh.frustumCulled = false; mesh.userData.silhouette = false; }
    this.meshes.push(charm, this.rays.mesh);
    this.removeSilhouette = silhouettes.addFigure(this.root);
    parent.add(this.root);
    releaseOnceDrawn(this.root);
    this.brittaReady=Promise.all([
      costume('@project/assets/models/thaw/lofi.glb',false,false,this.night),
      costume('@project/assets/models/thaw/legend.glb',false,false,this.night)
    ]).then(kits=>{
      if(this.gone){kits.forEach(k=>k.dispose());return}
      this.forms=kits.map(k=>k.make());this.kits=kits;
      this.tumble.visible=false;this.root.add(this.locket);
      for(const d of this.forms){this.root.add(d.model);d.model.visible=false;d.pose('Idle',0)}
      this.setLegend(false)
    });
  }
    shot?:import('../cinematic/valley-scenes.js').ValleyShot;
  jobPose='';
  private forms:Doll[]=[];
  private strum=0;
  private kalimba=new KalimbaRig();
  contact?:import('../audio/space-track.js').Contact;
  plucked=-1;
  tune=0;
  canPlay=false;
  private equipped=false;
  private kits:Awaited<ReturnType<typeof costume>>[]=[];
  private flaskKit?:Awaited<ReturnType<typeof costume>>;
  private flask?:Doll;
  setLegend(active:boolean){
    const next=this.forms[+active];
    if(!next||next===this.britta)return;
    this.removeSilhouette();
    if(this.britta)this.britta.model.visible=false;
    this.britta=next;next.model.visible=true;
    next.model.getObjectByName('Chest')!.add(this.box);
    this.removeSilhouette=silhouettes.addFigure(next.model);
  }

  /**
   * An arm's mesh in a group turned so its local y runs along the arm, inside one turned back: scaling that group's y
   * lengthens the arm from its shoulder without thickening it (`armStretch`).
   */
  private stretchable(index: 0 | 1, mesh: THREE.Mesh): THREE.Object3D {
    const along = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ARM_AXIS[index]), back = new THREE.Group();
    this.armStretch[index].quaternion.copy(along);
    back.quaternion.copy(along).invert();
    back.add(mesh); this.armStretch[index].add(back);
    return this.armStretch[index];
  }

  /**
   * The keepsake about to be held up (its own model, `KeepsakeModels.create`; null: the golden locket). Let go once the
   * moment is over.
   */
  holdKeepsake(model: THREE.Object3D | null): void {
    this.held?.removeFromParent();
    this.held = model;
    this.charmMesh.visible = !model;
    if (model) { model.traverse(part => { part.frustumCulled = false; part.userData.silhouette = false; }); this.locket.add(model); }
  }

  /** A moment in the night worth a reaction from the Keeper: a pumpkin home, a Wick taken, a keepsake to hold up high. */
  react(reaction: KeeperReaction): void {
    if (reaction === 'present') { this.presentClock = 0; this.sparkleTimer = 0; return; }
    this.life.react(reaction);
  }
  /** Keep watching a point in the world (a cutscene's focus), or stop with null. */
  watch(point: { x: number; z: number; y?: number } | null): void { this.life.focus = point; }

  /**
   * Per frame. `rhythm` is where the tune is (when audio runs): playing the box, the Keeper sways a bar to each side,
   * bobs on the beat and turns the crank once a bar. `threat` is the Gloam, for a wary look.
   */
  update(keeper: Keeper, alpha: number, dt: number, time: number, callPulse = 0, rhythm: Rhythm | null = null, threat: Threat | null = null, directed = false): void {
    const x = keeper.px + (keeper.x - keeper.px) * alpha, z = keeper.pz + (keeper.z - keeper.pz) * alpha;
    const speed = keeper.speed, walking = Math.min(1, speed / 3);
    // Facing and stride advance in simulation steps like the position, so they are blended the same way.
    const heading = keeper.pheading + angleDelta(keeper.pheading, keeper.heading) * alpha;
    const step = (keeper.pstride + (keeper.stride - keeper.pstride) * alpha) * GAIT_STEPS;
    this.root.position.set(x, this.map.ground(x, z) + keeper.plift + (keeper.lift - keeper.plift) * alpha, z);
    this.root.rotation.set(0, heading, 0);
    // (The cloth, the hood and the lantern are worked out upright: the tumble turns them all with the figure at the end.)
    this.tumble.position.set(0, 0, 0); this.tumble.rotation.set(0, 0, 0); this.inner.position.set(0, 0, 0);
    // A throw starts each time the swing timer jumps back up.
    if (keeper.throwSwing > this.lastSwing + 0.01) this.throwClock = 0;
    this.lastSwing = keeper.throwSwing;
    this.throwClock += dt;
    throwPose(this.throwClock, this.pose);
    const calling = keeper.ringing;
    // Advance only while the call is active. A new note resumes the same angle.
    if(calling) this.musicAngle=(this.musicAngle+dt*Math.PI*.72)%(2*Math.PI);
    if(this.musicTree && this.windKey){
      this.musicTree.rotation.y=this.musicAngle;
      this.windKey.rotation.x=-4*this.musicAngle;
    }
    // Turning (and throwing) flings the hem and the lantern outward.
    const turn = angleDelta(this.lastHeading, heading) / Math.max(dt, 1e-3);
    this.lastHeading = heading;
    const at = this.situation;
    at.speed = speed; at.accel = keeper.accel; at.turn = turn; at.heading = heading; at.x = x; at.z = z;
    at.calling = calling; at.throwing = this.throwClock < 0.6; at.directed = directed || keeper.busy; at.threat = threat; at.wind = this.night.wind.value;
    at.eyes = this.root.position.y + EYES_UP;
    const act = this.life.update(dt, time, at);
    // The waltz: which way to sway this bar, and how hard the beat lands.
    const beat = this.beat(rhythm, time, calling);
    if (calling && !this.wasCalling) this.dip = 0;
    this.wasCalling = calling;
    this.dip += dt;
    const breath = Math.sin(time * 1.8) * (1 - walking);
    this.gait(step, walking, breath, beat, act);
    if (!keeper.busy && !keeper.aboard && !directed) this.groundFeet(x, z, heading);
    const fling = THREE.MathUtils.clamp(turn, -4, 4) + this.pose.twist * 2.5;
    const { windSide, windAhead, gust } = this.cloth(heading, dt, time, step, walking, fling);
    this.motion.update(dt, step * Math.PI, walking, fling, windSide * gust - beat.sway * 0.35 * this.lift, windAhead * gust, breath);
    this.head.position.y = HEAD_PIVOT.y + this.motion.bounce.x;
    this.head.rotation.set(this.motion.head.x - beat.bob * 1.6 * this.lift + act.headPitch, -this.motion.head.z * 0.35 - this.pose.twist * 0.4 + act.headYaw,
      this.motion.head.z - beat.sway * 0.09 * this.lift + act.headRoll);
    this.backpack.position.y = PACK_PIVOT.y + this.motion.bounce.z;
    this.backpack.rotation.set(this.motion.pack.x, -this.motion.pack.z * 0.3, this.motion.pack.z);
    this.flop.value.set(this.motion.hood.x, this.motion.hood.z);
    this.playBox(dt, calling, callPulse, beat, step, walking);
    // The hood's tip: from where its crown actually went this frame.
    this.head.updateWorldMatrix(true, false);
    this.crown.set(0, CROWN - HEAD_PIVOT.y, 0).applyMatrix4(this.head.matrixWorld);
    this.hoodTip.update(dt, this.crown.x, this.crown.y, this.crown.z, heading, this.figure.rotation.x + this.head.rotation.x,
      this.figure.rotation.z + this.head.rotation.z, speed, windSide * gust, windAhead * gust);
    const swing = this.hoodTip.angles;
    this.dangle.value.set(swing.baseX, swing.baseZ, swing.tipX, swing.tipZ);
    this.eyes.update(dt, time, calling, walking, act, this.lift, this.throwClock);
    this.present(dt, time);
    this.tumbleFigure(keeper, alpha, dt);
    if(this.britta){
      const b=this.britta;
      b.model.position.set(0,0,0);
      b.model.rotation.set(0,0,0);
      this.root.visible=!(this.shot&&(this.shot.id==='return'&&this.shot.site!=='dam'||this.shot.id==='knock'&&this.shot.site==='school'));
      if(this.shot){
        const f=this.shot,arrive=f.index===0?Math.max(0,1-f.seconds/.65)**2:0;
        const x=f.x-f.sign*(.72+.46*arrive),z=f.z+.035*f.sign;
        this.root.position.set(x,this.map.ground(x,z),z);
        this.root.rotation.y=(f.sign<0?Math.PI:0)+.79+arrive*.41;
        const speaking=f.actor==='lofi',beat=Math.sin(f.u*Math.PI);
        const pose=arrive>.04?'Walk':speaking&&f.u<.66?'Speak':f.u>.38?f.hero:'Idle';
        b.pose(pose,dt,undefined,1,.145);
        b.accent('Head',beat*(f.team?.22:.045)+.052*Math.sin(f.seconds*5),.22*beat,-.066*beat);
        b.accent('Chest',.045*beat,.09*beat);
      }else if(keeper.down>0){
        this.throwClock=1;
        b.pose(keeper.fallSide<0?'FallRight':'Fall',dt,1-keeper.down/KEEPER.struck.down,1,.04);
      }else if(keeper.rolling>0) b.pose('Glide',dt,keeper.rolling/KEEPER.roll.time,1,.055);
      else if(this.throwClock<.51) b.pose('Throw',dt,this.throwClock/.51,1,.04);
      else if(calling || this.locket.visible) b.pose('Call',dt);
      else if(this.jobPose&&speed<.12)b.pose(this.jobPose,dt);
      else if(speed>.12) b.pose('Walk',dt);
      else b.pose('Idle',dt);
      if(!this.shot&&speed>.12&&keeper.down<=0&&keeper.rolling<=0){
        b.stepLegs(dt,speed*dt,'walk',!calling&&!this.locket.visible&&this.throwClock>=.51,1,step*.5);
      }
      if(!this.shot&&directed&&keeper.down<=0&&keeper.rolling<=0&&this.throwClock>=.51){
        b.accent('Spine',act.lean,act.twist,act.bank);
        b.accent('Head',act.headPitch,act.headYaw,act.headRoll);
        // The arms and globe share the chest frame, so lift them together.
        b.accent('Chest',-.24*act.boxRaise,act.boxSide*.32);
        b.model.position.y=Math.max(0,-act.dip);
      }
      if(this.shot){
        const f=this.shot, speaking=f.actor==='lofi';
        b.expression(time,f.hero==='Cheer'?.84:.14,speaking?f.jaw:0,0,0,0,speaking?f.round:0);
      }else if(keeper.down>0)b.expression(time,0,0,0,0,Math.min(1,keeper.down*2));
      else b.expression(time,Math.min(.88,.12+.53*this.lift+.64*act.happy),this.speech,this.speechTime,Math.max(0,act.eyeOpen-1));
      const playing=this.canPlay&&calling&&this.equipped&&!this.locket.visible&&keeper.down<=0&&keeper.rolling<=0&&this.throwClock>=.51;
      
      this.strum=THREE.MathUtils.damp(this.strum,playing?1:0,16,dt);
      const u=this.strum;
      this.box.visible=this.equipped&&!this.locket.visible&&!!this.flask;
      holdKalimba(this.box,u);
      if(this.box.visible)this.kalimba.carry(this.box,b.model,b===this.forms[1],u,
        this.throwClock<.51||!!this.jobPose||this.shot?.hero==='Work', keeper.down>0);
      this.plucked=this.kalimba.update(playing,dt,this.tune,this.contact);
      this.locket.position.y+=this.locket.visible ? .64:0;
    }
  }

  /**
   * Holding a keepsake up high, as a hero does a treasure just found: a little crouch, then up on the toes with both
   * arms flung overhead, the music box set aside and the locket in the hands, turning and blazing with gold rays behind
   * it, sparkles bursting off it as it goes up and drifting off it while it is held; eyes closed in happy arches; then down
   * again, the box back in the hands.
   */
  private present(dt: number, time: number): void {
    if (this.presentClock >= PRESENT_TIME) return;
    const t = this.presentClock += dt, p = PRESENT, up = p.crouch + p.raise, down = up + p.hold;
    if (t >= PRESENT_TIME) { this.locket.visible = false; this.box.visible = true; for (const arm of this.armStretch) arm.scale.y = 1; this.arms.position.y = SHOULDER.y; this.holdKeepsake(null); return; }
    // How far up the arms are (an overshoot as they snap up), and how crouched or stretched the body is.
    const raise = t < p.crouch ? -0.15 * Math.sin(t / p.crouch * Math.PI / 2) : t < up ? easeBack((t - p.crouch) / p.raise, 1.9) : t < down ? 1 : 1 - smoothstep(0, 1, (t - down) / p.lower);
    const crouch = t < p.crouch ? Math.sin(t / p.crouch * Math.PI / 2) : t < up ? 1 - (t - p.crouch) / p.raise : 0;
    const hop = t >= p.crouch && t < up + 0.25 ? Math.sin(Math.min(1, (t - p.crouch) / (p.raise + 0.25)) * Math.PI) * 0.09 : 0;
    const held = Math.max(0, Math.min(1, raise)), over = Math.max(0, raise - 1);
    // The arms leave the box and reach up in a V either side of the hood (the shoulders shrugging up), stretching to
    // hold it high over it.
    this.arms.rotation.set(this.arms.rotation.x * (1 - held) + Math.sin(time * 3.2) * 0.03 * held, this.arms.rotation.y * (1 - held), 0);
    this.arms.position.y = SHOULDER.y + p.shrug * held;
    this.leftArm.quaternion.slerp(REACH_UP[0], held); this.rightArm.quaternion.slerp(REACH_UP[1], held);
    for (const arm of this.armStretch) arm.scale.y = 1 + held * p.stretch + over * 0.4;
    this.box.visible = raise < 0.35;
    this.locket.visible = raise >= 0.35;
    // The locket over the hood, facing the lens and rocking so its dome catches the light, bobbing with the arms.
    this.locket.position.set(p.at.x, p.at.y + Math.sin(time * 2.6) * 0.015 + over * 0.08, p.at.z);
    this.locket.rotation.set(Math.sin(time * 2.1) * 0.06, p.face + Math.sin(time * 1.7) * p.rock, Math.sin(time * 2.3) * 0.05);
    this.locket.scale.setScalar(0.4 + 0.6 * held);
    this.rays.strength.value = held * RAY_GLOW * (0.85 + Math.sin(time * 5) * 0.15);
    this.rays.mesh.rotation.z = time * 0.35;
    const squash = 1 - crouch * 0.12 + hop * 0.6;
    this.figure.position.y += hop - crouch * 0.05;
    this.figure.scale.set(this.figure.scale.x / Math.sqrt(squash), this.figure.scale.y * squash, this.figure.scale.z / Math.sqrt(squash));
    // Looking up at it with eyes closed in a delighted smile.
    this.head.rotation.x -= 0.12 * held;
    this.eyes.smile(held);
    // Sparkles: a burst as it goes up, then a few drifting off it.
    this.sparkleTimer -= dt;
    if (held > 0.3 && this.effects && this.sparkleTimer <= 0) {
      this.locket.getWorldPosition(this.sparklePoint);
      const burst = t < up + 0.1;
      if (burst) { this.effects.hatch(this.sparklePoint.x, this.sparklePoint.y, this.sparklePoint.z); this.effects.flare(this.sparklePoint.x, this.sparklePoint.y, this.sparklePoint.z, false); }
      else this.effects.ember(this.sparklePoint.x + (Math.random() - 0.5) * 0.3, this.sparklePoint.y, this.sparklePoint.z + (Math.random() - 0.5) * 0.3, 0.7);
      this.sparkleTimer = burst ? 0.12 : 0.07;
    }
  }

  /**
   * A dodge roll: a dip, then head over heels forward once round, curled small, and up onto the feet with a little
   * squash. Knocked flat: thrown back onto the bottom and shoulders with a bounce, then a hop back up. The whole figure
   * (feet and all) turns about a pivot a little over the ground.
   */
  private tumbleFigure(keeper: Keeper, alpha: number, dt: number): void {
    const roll = KEEPER.roll;
    let pitch = 0, pivot = 0.36, curl = 0, lift = 0;
    if (keeper.rolling > 0) {
      // (Between steps: the roll's clock interpolated like the position.)
      const u = Math.min(1, Math.max(0, keeper.rolling - (1 - alpha) / 60) / roll.time);
      const turn = smoothstep(0.08, 0.9, u);
      pitch = turn * Math.PI * 2;
      curl = Math.sin(Math.min(1, u * 1.15) * Math.PI);
      lift = -curl * 0.12;
      this.downTime = 0;
    } else if (keeper.down > 0) {
      this.downTime += dt;
      const fall = smoothstep(0, 0.16, this.downTime), up = smoothstep(0, 0.32, keeper.down);
      const bounce = Math.max(0, Math.sin(Math.min(1, (this.downTime - 0.16) / 0.3) * Math.PI)) * 0.12 * (this.downTime > 0.16 ? 1 : 0);
      pitch = -1.2 * Math.min(fall, up) - bounce * 0.8;
      pivot = 0.06;
      lift = (1 - up) * Math.sin((1 - keeper.down / 0.32) * Math.PI) * 0.08 * (keeper.down < 0.32 ? 1 : 0);
      curl = 0.25 * Math.min(fall, up);
    } else this.downTime = 0;
    if (pitch === 0 && curl === 0 && lift === 0) return;
    this.tumble.position.set(0, pivot + lift, 0);
    this.tumble.rotation.set(pitch, 0, 0);
    this.inner.position.set(0, -pivot, 0);
    // Curled into a ball as it tumbles.
    const squash = 1 - curl * 0.22;
    this.figure.scale.set(this.figure.scale.x / Math.sqrt(squash), this.figure.scale.y * squash, this.figure.scale.z / Math.sqrt(squash));
  }

  /**
   * The walk: low as each foot lands, high as the other passes it, leaning over the standing foot; feet that roll from
   * heel to toe; and on top the Keeper's own moments (a dip before stepping off, a lean, a bank into turns, taps).
   */
  private gait(step: number, walking: number, breath: number, beat: { bob: number; sway: number; side: number; tap: number }, act: KeeperActPose): void {
    const pose = this.pose, passing = Math.abs(Math.cos(step * Math.PI)), over = -Math.cos(step * Math.PI);
    const dip = this.dip < 0.2 ? Math.sin(this.dip / 0.2 * Math.PI) * 0.035 : 0;
    this.figure.position.y = passing * 0.05 * walking + breath * 0.006 + pose.hop - dip + beat.bob * this.lift - act.dip + act.toes * 0.03;
    this.figure.rotation.set(walking * 0.1 + breath * 0.008 + pose.lean + act.lean, pose.twist + act.twist,
      over * 0.06 * walking + beat.sway * 0.075 * this.lift + act.bank);
    // Squashed a touch as a foot lands, stretched as it passes; and the Keeper's own squash and stretch on top.
    const squash = (1 - (1 - passing) * 0.035 * walking + passing * 0.012 * walking + breath * 0.004) * act.squash;
    this.figure.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    for (let i = 0; i < 2; i++) {
      const phase = step * Math.PI + i * Math.PI, swing = Math.max(0, Math.cos(phase)), foot = this.feet[i];
      foot.position.z = 0.1 + Math.sin(phase) * 0.13 * walking;
      // Heel up as it leaves the ground behind, toe up as it reaches forward to land; up on the toes when rocking.
      const roll = -Math.sin(phase) * 0.45 * Math.sqrt(swing) * walking + act.toes * 0.4;
      foot.rotation.x = roll;
      // Playing, one foot taps the downbeat: left one bar, right the next.
      const tap = (beat.side === (i === 0 ? -1 : 1) ? beat.tap * this.lift : 0) + (i === 0 ? act.tapL : act.tapR);
      foot.position.y = swing * 0.055 * walking + tap * 0.028 + Math.abs(Math.sin(roll)) * 0.1;
    }
  }

  private groundFeet(x: number, z: number, heading: number): void {
    const sin = Math.sin(heading), cos = Math.cos(heading), ground = this.map.ground(x, z);
    for (const foot of this.feet) {
      const at = foot.position, wx = x + at.x * cos + at.z * sin, wz = z - at.x * sin + at.z * cos;
      at.y += THREE.MathUtils.clamp(this.map.ground(wx, wz) - ground, -0.04, 0.07);
    }
  }

  /** The robe's cloth and the lantern: swung by each step and every turn, pushed by the wind. */
  private cloth(heading: number, dt: number, time: number, step: number, walking: number, fling: number): { windSide: number; windAhead: number; gust: number } {
    // A gust pushes the cloth and the lantern downwind (turned into the figure's own space).
    const wind = this.night.wind.value, windX = this.night.windDirection.value.x, windZ = this.night.windDirection.value.y;
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const windSide = (windX * cos - windZ * sin) * wind, windAhead = (windX * sin + windZ * cos) * wind;
    const gust = Math.sin(time * 9.7) * 0.25 + 1, waddle = Math.sin(step * Math.PI);
    // The robe, carried by the figure as it is now (the gait has set it): it lags, swings and settles of itself.
    this.figure.updateWorldMatrix(true, false);
    this.robe.wind.x = windX * wind * gust * ROBE_TUNING.wind; this.robe.wind.z = windZ * wind * gust * ROBE_TUNING.wind;
    this.robe.step(this.figure.matrixWorld, dt, time, 0);
    // The lantern swings behind and side to side.
    // (Turning the lantern about x by +θ swings its foot back; about z by +θ, to its left: the wind's way.)
    this.pendulum.step(dt, walking * 0.32 + Math.sin(time * 1.3) * 0.03 - windAhead * 0.5, waddle * 0.22 * walking + fling * 0.06 + windSide * 0.5);
    this.lantern.rotation.set(this.pendulum.x, 0, this.pendulum.z);
    const breeze = this.breeze;
    breeze.windSide = windSide; breeze.windAhead = windAhead; breeze.gust = gust;
    return breeze;
  }

  /**
   * The music box. Softly playing, the crank turns slowly at the chest. Called, both arms lift it high over the hood
   * (after a little dip), the lid springs open on the glowing velvet, the right hand turns the crank once a bar in
   * time with the tune, and the box tips with the waltz. A throw takes the right hand off: the left hand keeps it.
   */
  private playBox(dt: number, calling: boolean, callPulse: number, beat: { sway: number; bar: number }, step: number, walking: number): void {
    const pose = this.pose;
    this.gesture.step(dt, calling ? 1 : 0, this.lift);
    this.lift = THREE.MathUtils.clamp(this.gesture.x, 0, 1.08);
    // The crank: slow while the night's music plays, locked to the bar while called.
    if (calling) this.crankAngle = this.bar * Math.PI * 2;
    else { this.crankSpeed += (2.2 - this.crankSpeed) * (1 - Math.exp(-dt * 9)); this.crankAngle = (this.crankAngle + dt * this.crankSpeed) % (Math.PI * 2); }
    this.crank.rotation.x = this.crankAngle;
    // Raised to the face, the arms reach out a little longer and a little less steeply, so the box comes up in front of
    // the hood instead of into its rim (Oct 11 2026, Ricardo: "when we lift it up, it goes through our hood").
    const raise = this.lift * BOX_UP.angle, reach = 1 + this.lift * BOX_UP.reach;
    for (const arm of this.armStretch) arm.scale.y = reach;
    const act = this.life.pose, held = act.boxRaise * (1 - this.lift);
    this.arms.rotation.set(-raise - held + Math.sin(step * Math.PI * 2) * 0.03 * walking - callPulse * 0.018, act.boxSide * 3.7 * (1 - this.lift), 0);
    // Turning the crank: the right hand circles with its handle (only while it is on the box).
    const cranking = this.lift * (1 - pose.hold);
    this.armSwing.step(dt, pose.pitch + Math.sin(this.crankAngle) * 0.1 * cranking, pose.swing + Math.cos(this.crankAngle) * 0.07 * cranking);
    this.rightArm.rotation.set(this.armSwing.x, this.armSwing.z, 0);
    this.leftArm.rotation.set(0, 0, pose.hold * 0.08);
    // Kept level as it rises, tipping with the waltz; shifted onto the left hand while the right one throws.
    this.box.position.set(-0.045 * pose.hold, -0.25 * reach, 0.27 * reach);
    this.box.rotation.set(raise + held - 0.08, 0, beat.sway * 0.1 * this.lift + pose.hold * 0.12);
    this.box.scale.setScalar(1 + this.lift * 0.2);
    this.lid.rotation.x = -(0.15 + THREE.MathUtils.clamp(this.gesture.z, 0, 1.08) * 1.25 + act.lid * 0.9);
    // Peeking under the lid lets a little of the velvet's glow out.
    this.boxGlow.value = this.lift * (0.65 + callPulse * 0.55) + act.lid * 0.3;
  }

  /** The waltz from the tune's own clock (or a steady stand-in before the audio runs): sway, bob, foot tap, bar progress. */
  private beat(rhythm: Rhythm | null, time: number, calling: boolean): { sway: number; bob: number; tap: number; side: number; bar: number } {
    let index: number, phase: number;
    if (rhythm) { index = rhythm.beat; phase = rhythm.phase; } else { const beats = time / 0.58; index = Math.floor(beats); phase = beats - index; }
    const inBar = ((index % 3) + 3) % 3, barIndex = Math.floor(index / 3);
    const kick = (1 - phase) * (1 - phase);
    const bar = (inBar + phase) / 3;
    if (calling) this.bar = bar;
    // One sway to a side across a whole bar, the other way the next.
    const side = barIndex % 2 === 0 ? -1 : 1;
    const waltz = this.waltz;
    waltz.sway = Math.sin(bar * Math.PI) * side; waltz.bob = (inBar === 0 ? 0.024 : 0.01) * kick; waltz.tap = inBar === 0 ? kick : 0; waltz.side = side; waltz.bar = bar;
    return waltz;
  }

  /** Where the music box is in the world, for the tune's effects. */
  setCharm(area: number | null): void { this.charm.setArea(area); if(this.britta)this.charm.sync(this.britta.model); }

  boxPosition(out: THREE.Vector3): THREE.Vector3 { return this.box.getWorldPosition(out); }
  /** Show or hide the music box in the Keeper's hands (in the opening it is still Granny's until she hands it over). */
  showBox(shown: boolean): void { this.equipped=shown; this.box.visible=shown; }

  dispose(): void {
    this.removeSilhouette();
    for(const mat of this.globeMaterials)mat.dispose();
    
    this.gone=true; this.forms.forEach(d=>d.dispose());this.kits.forEach(k=>k.dispose());this.flask?.dispose();this.flaskKit?.dispose();
    this.root.removeFromParent();
    const geometries = new Set(this.meshes.map(mesh => mesh.geometry));
    for (const geometry of geometries) geometry.dispose();
    const materials = new Set(this.meshes.map(mesh => mesh.material as THREE.Material));
    for (const material of materials) material.dispose();
    this.robe.texture.dispose();
    this.eyes.dispose();
    this.charm.dispose();
    for (const texture of Object.values(this.textures)) texture.dispose();
  }
}


/**
 * Gold rays fanning out round a treasure held up (camera-facing, additive): a dozen soft spokes turning slowly over a warm
 * core, fading out toward their tips. `strength` 0 hides it.
 */
function raySprite(night: NightRender): { mesh: THREE.Mesh; strength: { value: number } } {
  const strength = TSL.uniform(0), size = 0.95;
  const material = new MeshBasicNodeMaterial({ name: 'Keepsake rays', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  material.toneMapped = false; material.fog = false;
  // (Facing the lens from where it hangs, set a little behind the locket so it shines out from behind it.)
  material.vertexNode = TSL.cameraProjectionMatrix.mul(TSL.modelViewMatrix.mul(TSL.vec4(0, 0, 0, 1)).add(TSL.vec4(TSL.positionGeometry.xy.mul(size), -0.22, 0)));
  const uv = TSL.positionGeometry.xy, r = uv.length(), angle = TSL.atan(uv.y, uv.x), time = night.time;
  const spokes = TSL.abs(TSL.sin(angle.mul(6).add(time.mul(0.5)))).pow(7).add(TSL.abs(TSL.sin(angle.mul(9).sub(time.mul(0.3)))).pow(12).mul(0.6));
  const fall = TSL.float(1).sub(r).clamp(0, 1), core = TSL.exp(r.mul(r).mul(-18));
  // Four-pointed stars twinkling round it, each on its own slow orbit and beat.
  const glints = [[0.5, 0.4, 0.5, 3.1, 0], [0.66, 2.2, -0.4, 2.3, 1.7], [0.42, 3.9, 0.6, 3.7, 3.1], [0.74, 5.1, -0.3, 2.7, 4.4], [0.58, 1.3, 0.35, 4.1, 5.6]].map(([radius, start, spin, beat, phase]) => {
    const at = time.mul(spin).add(start), d = uv.sub(TSL.vec2(TSL.cos(at), TSL.sin(at)).mul(radius)).abs();
    const twinkle = TSL.sin(time.mul(beat).add(phase)).max(0).pow(3);
    return TSL.exp(d.x.mul(-70).sub(d.y.mul(9))).add(TSL.exp(d.y.mul(-70).sub(d.x.mul(9)))).add(TSL.exp(d.dot(d).mul(-900)).mul(1.5)).mul(twinkle);
  });
  const stars = glints.slice(1).reduce((sum, glint) => sum.add(glint), glints[0]);
  material.colorNode = TSL.vec3(1.0, 0.7, 0.28).mul(spokes.mul(fall.mul(fall)).mul(0.9).add(core.mul(1.1))).add(TSL.vec3(1.0, 0.88, 0.6).mul(stars)).mul(strength);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.name = 'Keepsake rays'; mesh.renderOrder = 7;
  return { mesh, strength };
}
