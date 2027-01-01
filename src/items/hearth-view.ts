import {model} from './winter-models.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Hearth, JackMood } from './hearth.js';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { glowSprite, mergeGeometries, pumpkinGeometry } from '../render/shapes.js';
import { gourdLeaf, modelPart } from '../render/model-primitives.js';
import { JACK_FOOT, carveHearth } from './hearth-carving.js';
import { JackFace, jackSkinGlow } from './jack-face.js';
import { reducedMotion } from '../util/motion.js';
import { clamp, hypot2 } from '../util/math.js';
import type { Threat } from '../gloam/gloam.js';
import { HEARTH } from '../config.js';

/** How he chews a pumpkin down (the simulation waits this long before the first Wick comes out). */
const CHEW = HEARTH.chew;

const RADIUS = 2.45;
const FLATTEN = 0.78;
/** His girth and how high his crown (and stem) stand over the ground, for a camera that must pass over him (m). */
export const JACK_SIZE = { radius: RADIUS, top: 7.9 } as const;

/**
 * His face in each mood: how open his eyes are (above 1 wide), the happy squint rising from below, the brows' tilt
 * (negative lifts the inner corners: sad), how open his mouth is (1 the whole carved grin), how round (an 'O') and how
 * it smiles (1 the carved smile, below 0 a frown), and how far each eye opens of that (left, right: one sleepy eye
 * peeking open).
 */
const MOODS: Record<Exclude<JackMood, 'auto'>, { open: number; squint: number; brow: number; mouth: number; round: number; smile: number; eyes?: readonly [number, number] }> = {
  asleep: { open: 0.07, squint: 0, brow: 0, mouth: 0.13, round: 0, smile: 0.8 },
  drowsy: { open: 0.4, squint: 0.08, brow: -0.04, mouth: 0.5, round: 0, smile: 0.9 },
  content: { open: 0.95, squint: 0.2, brow: 0, mouth: 0.96, round: 0, smile: 1 },
  happy: { open: 1, squint: 0.62, brow: -0.06, mouth: 1.12, round: 0, smile: 1.25 },
  surprised: { open: 1.3, squint: 0, brow: -0.12, mouth: 0.8, round: 1, smile: 1 },
  sad: { open: 0.6, squint: 0, brow: -0.34, mouth: 0.34, round: 0, smile: -0.3 },
  worried: { open: 1.05, squint: 0, brow: -0.24, mouth: 0.62, round: 0.4, smile: 0.25 },
  peek: { open: 1.05, squint: 0, brow: 0.06, mouth: 0.9, round: 0, smile: 1, eyes: [0.04, 1] },
};
/** Chewing a pumpkin down: his eyes arch happily and his grin works wide (its opening is the jaw's). */
const CHEWING = { squint: 0.45, round: 0, smile: 1.2 } as const;
/** Agape for a pumpkin tossed his way (mouth wide, eyes up), and the quick 'O' as he spits a new Wick out. */
const AGAPE = { open: 1.22, squint: 0, brow: -0.14, mouth: 1.75, round: 0.55 } as const;
const SPIT = { mouth: 1.2, round: 0.75 } as const;

/**
 * Old Jack (the Hearth): a jack-o'-lantern as big as a cottage, his carved face blazing from within. The face breathes
 * slowly, flares when a pumpkin goes in (with a gulp of the whole pumpkin), and its glow is the safe light of home.
 * Without his Heart Lantern he is drowsy: his carved eyes narrow under level lids, opening a little with every ward
 * lit; the theft makes them fly wide, then fall shut. His face lives, and the cuts themselves change shape
 * (`JackFace`): asleep, his eyes are shut in a sleeper's curve and his mouth a glowing slit that breathes; awake, the
 * hot cores of his eyes look about (at the little Keeper when near), his eyes arch happily over a pumpkin as he chomps
 * it, he worries when the Gloam prowls near, and a cutscene can set his mood.
 */
export class HearthView {
  readonly root = new THREE.Group();
  private readonly evergreen = model("tree");
  winterLights=0; winterHour=19; winterGift=-1; winterRise=0; notes=0; winding=0;
  private parcel?: THREE.Object3D;
  readonly giftAnchors:THREE.Object3D[]=[];

  placeGift(visible:boolean,x:number,y:number,z:number,yaw:number){
    if(!visible){if(this.parcel)this.parcel.visible=false;return;}
    if(!this.parcel){
      this.parcel=this.evergreen.getObjectByName('offering')!.clone();
      this.parcel.name='questParcel';
      this.giftAnchors.push(this.parcel);
      this.root.add(this.parcel);
    }
    this.parcel.visible=true;
    this.parcel.position.set(x,y,z).sub(this.root.position);
    this.parcel.rotation.y=yaw;
  }
  private readonly heat = TSL.uniform(1);
  /** 1 alight, toward 0 cold: dims the carved face down to a few embers deep inside. */
  private readonly alight = TSL.uniform(1);
  /** His carved face: its cuts and their shapes (the lids, the squint, the brows, the mouth, where he looks). */
  readonly face: JackFace;
  /** How awake he is, eased toward `Hearth.awake`, and how far open his eyes are (before a blink). */
  private awake = 0.4;
  speech:number|null=null;
  private open = 0.4;
  /** Seconds he has been asleep (alight), for his snoring. */
  private dozing = 0;
  /** Where his Zs rise from: above his head, toward his right. */
  readonly snoreFrom = new THREE.Vector3();
  private visitorNear = false;
  private welcome = 0;
  private welcomeAt = 0;
  private glanceAt = 0;
  private readonly glance = new THREE.Vector2();
  private readonly body: THREE.Group = new THREE.Group();
  private readonly glow: { mesh: THREE.Mesh; strength: { value: number } };
  private readonly meshes: THREE.Mesh[] = [];

  constructor(map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const hearth = map.hearth;
    this.root.name = 'Hearth';
    this.root.position.set(hearth.x, map.ground(hearth.x, hearth.z) + RADIUS * FLATTEN * 0.92, hearth.z);
    this.snoreFrom.set(hearth.x + RADIUS * 0.45, this.root.position.y + RADIUS * FLATTEN * 0.95, hearth.z + RADIUS * 0.55);
    const shell = pumpkinGeometry(12, 0.32);
    shell.scale(RADIUS, RADIUS, RADIUS);
    // The skin glows faintly around the carved holes, as if lit through.
    const facing = TSL.normalGeometry.z.max(0);
    const pores = night.relief(TSL.positionGeometry, TSL.normalGeometry, 0.25);
    const shellMaterial = night.createMaterial({ name: 'Hearth shell', near: true, albedo: TSL.vertexColor().rgb.mul(pores.mul(0.3).add(0.82)),
      gloss: 0.22, sharpness: 40, sheen: 0.04, bump: pores, bumpDepth: 0.012, shade: night.standingShade(JACK_FOOT),
      emissive: TSL.vec3(0.55, 0.18, 0.02).mul(facing.mul(facing).mul(0.25)).mul(this.heat).mul(jackSkinGlow(night)) });
    const body = new THREE.Mesh(shell, shellMaterial);
    this.face = new JackFace(night, RADIUS, this.heat, this.alight);
    const face = new THREE.Mesh(carveHearth(shell, RADIUS), this.face.material);
    // (Drawn first, so the shell under it is not lit twice.)
    face.renderOrder = -1;
    // A small haze over the carved face, laid on it (and squashing with it). The shared light field supplies the large
    // pool on the ground.
    this.glow = glowSprite('Hearth glow', new THREE.Color(1.0, 0.38, 0.08), 1.55, { flat: true });
    this.glow.mesh.position.set(0, -0.2, RADIUS + 0.05);
    // Leaves around the foot.
    const leafParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const angle = i / 7 * Math.PI * 2 + 0.4;
      if (Math.sin(angle) > 0.55) continue;
      const leaf = gourdLeaf(1.55, 1.18).rotateY(Math.PI / 2 - angle).translate(Math.cos(angle) * RADIUS * 0.72, -RADIUS * FLATTEN * 0.86, Math.sin(angle) * RADIUS * 0.72);
      const flat = leaf.toNonIndexed(); leaf.dispose(); flat.deleteAttribute('uv');
      leafParts.push(flat);
      const path = new THREE.CatmullRomCurve3([new THREE.Vector3(Math.cos(angle) * 1.4, -1.62, Math.sin(angle) * 1.4),
        new THREE.Vector3(Math.cos(angle + 0.2) * 2.3, -1.7, Math.sin(angle + 0.2) * 2.3),
        new THREE.Vector3(Math.cos(angle + 0.4) * 2.9, -1.72, Math.sin(angle + 0.4) * 2.9)]);
      leafParts.push(modelPart(new THREE.TubeGeometry(path, 16, 0.04, 6, false), '#596833'));
    }
    const leafGeometry = mergeGeometries(leafParts); leafParts.forEach(part => part.dispose());
    const leaves = new THREE.Mesh(leafGeometry, night.createMaterial({ name: 'Hearth leaves', vertexColors: true, side: THREE.DoubleSide, gloss: 0.15,
      shade: night.shade(TSL.positionWorld).mul(TSL.vec2(0.6, 1)) }));
    this.meshes.push(body, face, leaves);
    // The pumpkin itself (not its leaves) squashes as it gulps a pumpkin down.
    for (const mesh of [body, face, this.glow.mesh]) this.body.add(mesh);
    for (const mesh of this.meshes) mesh.frustumCulled = false;
    this.root.add(this.body, leaves);
    this.body.visible=false;leaves.visible=false;
    const needles=night.createMaterial({name:'Evergreen',near:true,albedo:TSL.vertexColor().rgb.mul(.63),emissive:TSL.vertexColor().rgb.mul(.07),gloss:.15});
    this.evergreen.traverse((m: THREE.Object3D)=>{if(m instanceof THREE.Mesh && !m.parent?.name.startsWith('lit'))m.material=needles});
    this.evergreen.traverse((o:THREE.Object3D)=>{
      if(o.name==='offering') this.giftAnchors.push(o);
    });
    // Keep the story actors and the travelling star, replacing the old tree as a unit.
    for(const o of [...this.evergreen.children] as THREE.Object3D[]){
      if(o.name==='giftAnchor0' || o.name==='giftAnchor2'){
        const sign=o.name==='giftAnchor0'?-1:1;
        o.position.set(sign*2.31,.34,3.92);
        this.giftAnchors.push(o);
      }else if(o.name.startsWith('litNote')){
        o.position.set(o.position.x*1.58,5.69+(o.position.y-3.545)*1.58,2.86-(o.position.y-3.545)*.28);
      }else if(o.name==='hour' || o.name==='minute'){
        o.position.set(0,5.69,o.name==='minute'?2.99:2.95);
        o.scale.setScalar(1.5);
      }else if(o.name!=='offering')o.removeFromParent();
    }
    this.evergreen.position.y=-RADIUS*FLATTEN*.92;this.evergreen.visible=false;this.root.add(this.evergreen);
    parent.add(this.root);
  }

  /** A pumpkin is on its way into his grin this frame (he opens wide for it), and how far he leans in for it. */
  private incoming = false;
  private lean = 0;
  /** Bites taken since he was made (each chew of a pumpkin is one: the game crunches on each), and the last one's index. */
  bites = 0;
  private lastBite = -1;

  /** How far into a bite his jaw is (0 shut … 1 wide), while he chews a pumpkin just down; 0 otherwise. */
  private chewing(hearth: Hearth): number {
    const g = hearth.gulp;
    if (g >= CHEW.seconds - 0.35) return 0;
    return 0.5 - 0.5 * Math.cos(g / (CHEW.seconds - 0.35) * CHEW.bites * Math.PI * 2);
  }

  /** `keeper`: the little Keeper, for his eyes to follow; `threat`: the Gloam, which worries him when it prowls near. */

  update(hearth: Hearth, time: number, dt = 1 / 60, keeper: { x: number; z: number } | null = null, threat: Threat | null = null, incoming = false): void {
    this.incoming = incoming;
    this.welcome = Math.max(0, this.welcome - dt);
    this.evergreen.userData.animate(time,this.winterRise,this.winterLights,this.winterHour,this.winterGift,this.notes,this.winding);
    this.evergreen.scale.y=1+.026*Math.sin(Math.min(1,hearth.gulp)*Math.PI);
    const near = !!keeper && hypot2(keeper.x - hearth.x, keeper.z - hearth.z) < 8;
    if (near && !this.visitorNear && time > this.welcomeAt && hearth.mood === 'auto' && hearth.awake > 0.45) { this.welcome = 2; this.welcomeAt = time + 8; }
    this.visitorNear = near;
    const breathe = 0.85 + Math.sin(time * 1.6) * 0.08 + Math.sin(time * 7.3) * 0.04 + Math.sin(time * 13.1) * 0.03;
    // Lids ease (fly open fast, droop slowly), with a slow sleepy blink while he is drowsy.
    // (Wide with alarm, they slam shut.)
    const target = hearth.awake, rate = target > this.awake ? 9 : this.awake > 1.05 && target < 0.4 ? 7 : 1.6;
    this.awake += (target - this.awake) * (1 - Math.exp(-dt * rate));
    this.feel(hearth, time, dt, threat);
    this.watch(hearth, keeper, time, dt);
    // Blinks: slow and heavy while he is drowsy, every fourth one drooping halfway shut for a moment; quick and rare
    // when he is awake. (Wide-eyed alarm never blinks.)
    const cycle = time * 0.23, phase = cycle % 1, droop = Math.floor(cycle) % 4 === 3;
    const blink = this.awake > 1.05 ? 0 : this.awake < 0.95
      ? (droop ? Math.sin(Math.min(1, Math.max(0, (phase - 0.55) / 0.32)) * Math.PI) * 0.55 : Math.max(0, 1 - Math.abs(phase - 0.6) / 0.05))
      : Math.max(0, 1 - Math.abs((time * 0.17) % 1 - 0.5) / 0.025);
    this.face.lid.value = (this.speech===null?this.open:Math.max(.9,this.open)) * (1 - blink * 0.85);
    const sleeping = 1 - Math.min(1, Math.max(0, (this.awake - 0.15) / 0.15));
    this.pose(hearth, time, dt, sleeping);
    const kindle = Math.max(0, Math.min(1, hearth.kindle));
    // Asleep, his glow swells and sinks with each slow breath.
    const heat = (breathe + hearth.glow * 0.9) * kindle * (1 - sleeping * 0.3 + sleeping * 0.3 * Math.sin(time * 0.55));
    this.heat.value = heat;
    this.alight.value = Math.min(1, kindle * kindle * 1.6);
    this.glow.strength.value = 0.22 * heat;
  }

  /** His body: breathing, the gulp's squash, cheeks bulging as he chews, a welcoming wobble, leaning in to catch. */
  private pose(hearth: Hearth, time: number, dt: number, sleeping: number): void {
    // He breathes: a slow swell of the whole pumpkin, deeper asleep. The gulp: a quick squash down and out, then a rebound.
    const breath = Math.sin(time * 0.55) * (0.012 + sleeping * 0.01);
    const g = hearth.gulp, squash = g < 0.75 ? Math.sin(g / 0.75 * Math.PI) * (g < 0.3 ? 1 : 0.5) * 0.07 : 0;
    // Chewing, his cheeks bulge with each bite; then one big swallow before the first Wick comes out.
    const chew = this.chewing(hearth), swallow = g > CHEW.seconds - 0.35 && g < CHEW.seconds ? Math.sin((g - CHEW.seconds + 0.35) / 0.35 * Math.PI) * 0.05 : 0;
    const bulge = chew * 0.035 + swallow;
    this.body.scale.set(1 + squash + bulge - breath * 0.5, 1 - squash * 1.2 - swallow * 1.4 + breath, 1 + squash + bulge - breath * 0.5);
    this.body.rotation.z = this.welcome > 0 ? Math.sin((2 - this.welcome) * Math.PI) * 0.018 * (reducedMotion ? 0.25 : 1) : 0;
    // Agape for a pumpkin coming his way, he leans in to catch it.
    this.lean += ((this.incoming ? 1 : 0) - this.lean) * (1 - Math.exp(-dt * (this.incoming ? 5 : 3)));
    this.body.rotation.x = this.lean * 0.07;
    const bite = hearth.gulp < CHEW.seconds ? Math.floor(hearth.gulp / CHEW.seconds * CHEW.bites) : -1;
    if (bite !== this.lastBite) { this.lastBite = bite; if (bite >= 0) this.bites++; }
  }

  /**
   * His mood: a cutscene's, or the night's: asleep, drowsy or content by how awake he is (wide-eyed alarm above 1),
   * worried while the Gloam prowls near, happy with a pumpkin just down (chomping it first) or Wicks hatching.
   */
  private feel(hearth: Hearth, time: number, dt: number, threat: Threat | null): void {
    const set = hearth.mood, auto = set === 'auto';
    // (Before the first ward is lit he sleeps; each ward wakes him a step.)
    let mood: Exclude<JackMood, 'auto'> = set !== 'auto' ? set : this.awake < 0.45 ? 'asleep' : this.awake < 0.75 ? 'drowsy' : this.awake > 1.05 ? 'surprised' : 'content';
    if (auto && mood !== 'asleep' && mood !== 'surprised') {
      if (threat?.present && hypot2(threat.x - hearth.x, threat.z - hearth.z) < 14) mood = 'worried';
      if (hearth.gulp < 4 || hearth.glow > 0.45 || (this.welcome > 0 && mood !== 'worried')) mood = 'happy';
    }
    // Snoring once he has really dropped off (a slow blink is not sleep), alight and not in the middle of a meal.
    this.dozing = this.winterLights<1 && this.winterGift<0 && mood === 'asleep' && hearth.kindle > 0.5 ? this.dozing + dt : 0;
    const { face, chewing, quick } = this.faceFor(mood, hearth, auto), ease = 1 - Math.exp(-dt * 6);
    // Drowsy, his lids follow how awake he is.
    this.open += ((mood === 'drowsy' ? this.awake : face.open) - this.open) * ease;
    const { squint, brow, round, smile, pupil } = this.face;
    squint.value += (face.squint - squint.value) * ease;
    brow.value += (face.brow - brow.value) * ease;
    round.value += (face.round - round.value) * ease;
    smile.value += (face.smile - smile.value) * ease;
    // Chewing: big slow bites, shut each time; asleep, the slit of his mouth breathes.
    const mouth = this.speech!==null?.23+this.speech*1.26:chewing ? 0.12 + 0.95 * this.chewing(hearth) : face.mouth + (mood === 'asleep' ? Math.sin(time * 0.55) * 0.05 : 0);
    this.face.mouth.value += (mouth - this.face.mouth.value) * (1 - Math.exp(-dt * (quick || this.speech!==null ? 24 : 9)));
    pupil.value += ((mood === 'surprised' ? 0.045 : mood === 'happy' ? 0.075 : 0.065) - pupil.value) * ease;
    const eyes = this.face.eyes.value, each = face.eyes ?? [1, 1];
    eyes.x += (each[0] - eyes.x) * ease; eyes.y += (each[1] - eyes.y) * ease;
  }

  /**
   * The face for a mood, in the night's own moments: agape for a pumpkin tossed his way, a quick 'O' spitting out a
   * Wick, chewing a pumpkin just down (`chewing`: the jaw works; `quick`: the mouth moves fast).
   */
  private faceFor(mood: Exclude<JackMood, 'auto'>, hearth: Hearth, auto: boolean): { face: (typeof MOODS)[keyof typeof MOODS]; chewing: boolean; quick: boolean } {
    const base = MOODS[mood];
    if (auto && this.incoming) return { face: { ...base, ...AGAPE }, chewing: false, quick: false };
    if (auto && hearth.spat < 0.3) return { face: { ...base, ...SPIT }, chewing: false, quick: true };
    if (auto && hearth.gulp < CHEW.seconds) return { face: { ...base, ...CHEWING }, chewing: true, quick: true };
    return { face: base, chewing: false, quick: false };
  }

  /** Where he looks: a cutscene's point, the little Keeper when near, otherwise about the clearing now and then. */
  private watch(hearth: Hearth, keeper: { x: number; z: number } | null, time: number, dt: number): void {
    const target = hearth.look ?? (keeper && hypot2(keeper.x - hearth.x, keeper.z - hearth.z) < 16 ? keeper : null);
    let x = this.glance.x, y = this.glance.y;
    if (target) {
      // His face looks out along +z: across is how far to the side, and he looks down at anyone small and near.
      const dx = target.x - hearth.x, dz = target.z - hearth.z;
      x = clamp(dx / Math.max(2.5, dz + 3), -1, 1); y = -0.45;
    } else if (time > this.glanceAt) {
      this.glanceAt = time + 1.6 + ((time * 7.31) % 1) * 2.4;
      this.glance.set(((time * 5.17) % 1) * 1.6 - 0.8, ((time * 3.71) % 1) * 0.8 - 0.5);
      x = this.glance.x; y = this.glance.y;
    }
    // Sad, he looks down.
    if (this.face.brow.value < -0.2 && this.open < 0.8) y = Math.min(y, -0.7);
    const look = this.face.look.value, rate = 1 - Math.exp(-dt * 7);
    look.x += (x - look.x) * rate; look.y += (y - look.y) * rate;
  }

  /** Truly asleep (not a blink): the Zs rise. */
  get snoring(): boolean { return this.dozing > 1.5 && this.notes===0; }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of this.meshes) mesh.geometry.dispose();
    this.glow.mesh.geometry.dispose();
    (this.glow.mesh.material as THREE.Material).dispose();
    this.face.dispose();
  }
}
