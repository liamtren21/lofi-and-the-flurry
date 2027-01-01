import { snowCover } from './snow-cover.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { NightRender } from '../render/night-material.js';
import { mergeGeometries } from '../render/shapes.js';
import { Random } from '../util/random.js';
import type { TeacupSpot } from './props.js';
import type { ForestMap } from './forest-map.js';
import { TEACUP, type Teacup } from '../items/teacup.js';
import { heaveSide, TEACUP_ID } from '../items/pumpkin.js';
import { angleDelta, lerp } from '../util/math.js';
import { flatPaint } from '../render/flat-geometry.js';
import { silhouettes, type GoalHighlight } from '../render/silhouette.js';
import { releaseSourceOnUpload } from '../render/memory-budget.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Faded cobalt fern transfers, crazing and tea stains, painted once on the cup's own small texture. */
function porcelainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The porcelain texture needs a 2D canvas.');
  const random = new Random(731);
  ctx.fillStyle = '#d3c4a3'; ctx.fillRect(0, 0, 1024, 512);
  const stain = ctx.createLinearGradient(0, 0, 0, 512);
  stain.addColorStop(0, '#766650'); stain.addColorStop(0.09, '#c7b897');
  stain.addColorStop(0.27, '#e7ddc3'); stain.addColorStop(0.66, '#c8ba9d'); stain.addColorStop(1, '#625f39');
  ctx.fillStyle = stain; ctx.fillRect(0, 0, 1024, 512);
  for (const y of [23, 38, 427, 440]) {
    ctx.fillStyle = '#384e67'; ctx.fillRect(0, y, 1024, y === 23 ? 7 : 3);
  }
  for (let motif = 0; motif < 8; motif++) {
    ctx.save(); ctx.translate(motif * 128 + 56, 303); ctx.rotate(-0.22 + (motif % 2) * 0.44);
    ctx.strokeStyle = '#3d566d'; ctx.fillStyle = '#3d566d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-8, 37); ctx.quadraticCurveTo(6, -24, -10, -101); ctx.stroke();
    for (let i = 0; i < 6; i++) for (const side of [-1, 1]) {
      const y = 13 - i * 18, length = 26 - i * 2;
      ctx.beginPath(); ctx.moveTo(0, y);
      ctx.bezierCurveTo(side * 7, y - 20, side * length, y - 30, side * (length + 2), y - 27);
      ctx.bezierCurveTo(side * length, y - 7, side * 8, y - 2, 0, y); ctx.fill();
    }
    ctx.restore();
  }
  // Hairline cracks and pinholes break up the glaze without introducing a large runtime noise shader.
  ctx.strokeStyle = 'rgba(66, 50, 36, 0.17)'; ctx.lineWidth = 0.65;
  for (let i = 0; i < 115; i++) {
    let x = random.range(0, 1024), y = random.range(0, 512);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let segment = 0; segment < 4; segment++) { x += random.range(-12, 12); y += random.range(3, 14); ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let i = 0; i < 4400; i++) {
    const y = random.range(0, 512), edge = Math.abs(y - 256) / 256;
    ctx.fillStyle = `rgba(63, 47, 27, ${0.035 + edge * edge * 0.2})`;
    ctx.beginPath(); ctx.ellipse(random.range(0, 1024), y, random.range(0.3, 1.6), random.range(0.4, 2.1), 0, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 80; i++) {
    const x = random.range(0, 1024), y = random.range(20, 65), length = random.range(15, 110);
    const drip = ctx.createLinearGradient(0, y, 0, y + length);
    drip.addColorStop(0, 'rgba(73, 53, 28, 0.2)'); drip.addColorStop(1, 'rgba(73, 53, 28, 0)');
    ctx.fillStyle = drip; ctx.fillRect(x, y, random.range(1, 4), length);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Weathered fern porcelain'; texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping; texture.anisotropy = 4;
  return releaseSourceOnUpload(texture);
}

/**
 * A hollow cup with a proper handle, and the moss ring where it stood. It moves with the ferry (`Teacup`): tipped
 * where it was left, set upright and leaning into the push as the crew drives it, sliding off the bank into the
 * river, and afloat, bobbing and spinning slowly as it crosses. Three draws; NightRender owns materials.
 */
export class TeacupView {
  private readonly group = new THREE.Group();
  /** The moss stays where the cup stood since the summer, a ring round a bare patch once it has gone. */
  private readonly moss = new THREE.Group();
  private readonly texture = porcelainTexture();
  private readonly meshes: THREE.Mesh[] = [];
  /** 0 tipped as it was left at home … 1 set upright (pushed, or afloat). */
  private upright = 0;
  /** The cup outlined while it is the hour's goal (`SilhouetteMask.addGoal`): set `active`. */
  readonly goal: GoalHighlight;
  private readonly spin = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  /** How it was left at home, tipped against its moss. */
  private readonly resting = new THREE.Quaternion();

  constructor(private readonly spot: TeacupSpot, private readonly ground: number, night: NightRender, parent: THREE.Object3D) {
    this.group.name = 'Sleigh';
    this.group.position.set(spot.x, ground - 0.17, spot.z);
    this.group.rotation.set(-0.08, spot.yaw, 0.24);
    parent.add(this.group);
    this.moss.name = 'Teacup moss';
    this.moss.position.copy(this.group.position); this.moss.rotation.copy(this.group.rotation);
    this.resting.copy(this.group.quaternion);
    parent.add(this.moss);
    // The original ferry still handles boarding, displacement and bank approach.
    const parts: THREE.BufferGeometry[]=[];
    const plank=(x:number,y:number,z:number,w:number,h:number,d:number,color:number)=>{
      parts.push(flatPaint(new THREE.BoxGeometry(w,h,d).translate(x,y,z),new THREE.Color(color)));
    };
    const red=0xac162b,gold=0xf6ba4f;
    plank(0,.33,0,1.91,.15,2.14,0x943711);
    plank(0,1,-.99,2.03,1.29,.15,red);plank(0,1.66,-.99,2.1,.074,.18,gold);
    plank(0,.71,1,1.98,.71,.14,red);plank(0,1.09,1,2,.08,.19,gold);
    for(const side of [-1,1]){
      const x=.96*side;
      plank(x,.69,0,.12,.77,2.13,red);
      plank(x,1.1,0,.14,.06,2.13,gold);
      plank(x,.47,0,.14,.06,2.13,gold);
      for(const z of [-.76,.76])plank(x*.82,.205,z,.109,.37,.1,gold);
      const rail=new THREE.CatmullRomCurve3([[-1.28,.08],[-.95,.07],[.88,.07],[1.3,.18],[1.39,.41],[1.28,.5],[1.2,.42]].map(([z,y])=>new THREE.Vector3(x*.82,y,z)));
      parts.push(flatPaint(new THREE.TubeGeometry(rail,32,.057,8,false),new THREE.Color(gold)));
      for(const z of [-.65,0,.65])parts.push(flatPaint(new THREE.OctahedronGeometry(.166).scale(.3,1,.73).translate(x*1.071,.78,z),new THREE.Color(gold)));
    }
    const runner = snowCover(0.18,0.66);
    this.add(mergeGeometries(parts),night.createMaterial({name:'Sleigh',albedo:TSL.mix(TSL.vertexColor().rgb,runner.powder,runner.cover),near:true,gloss:.25,shade:night.standingShade()}));
    parts.forEach(part=>part.dispose());
    const random = new Random(833), moss: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.399, radius = random.range(0.65, 0.97), size = random.range(0.12, 0.28);
      moss.push(flatPaint(new THREE.IcosahedronGeometry(size, 1).scale(1.2, 0.42, 0.8)
        .translate(Math.cos(angle) * radius, 0.17 + random.range(-0.02, 0.04), Math.sin(angle) * radius),
      new THREE.Color(0.7, 0.82, 1.0).multiplyScalar(random.range(0.65, 1.3))));
    }
    const carpet = mergeGeometries(moss); moss.forEach(part => part.dispose());
    this.add(carpet, night.createMaterial({ name: 'Teacup moss', vertexColors: true,
      bump: night.surfaceRelief(0.12, 0), bumpDepth: 0.025, fuzz: 0.35 }), this.moss);
    this.group.updateMatrixWorld(true); this.moss.updateMatrixWorld(true);
    this.goal = silhouettes.addGoal([this.group]);
  }

  /** Per frame, from the ferry (interpolated by `alpha`). */
  update(cup: Teacup, map: ForestMap, alpha: number, time: number, dt: number): void {
    const x = cup.px + (cup.x - cup.px) * alpha, z = cup.pz + (cup.z - cup.pz) * alpha;
    const home = cup.stage === 'land' && cup.load.state === 'rest' && Math.abs(x - this.spot.x) + Math.abs(z - this.spot.z) < 0.05;
    this.upright = home ? Math.max(0, this.upright - dt * 0.2) : Math.min(1, this.upright + dt * 1.6);
    const up = this.upright * this.upright * (3 - 2 * this.upright);
    const yaw = cup.pyaw + angleDelta(cup.pyaw, cup.yaw) * alpha + cup.pspin + (cup.spin - cup.pspin) * alpha;
    let y: number, pitch = 0, roll = 0;
    if (cup.stage === 'land') {
      // Upright on its foot as it is pushed, leaning a little and rocking with the crew's shoves.
      const pushed = cup.load.state === 'carried';
      y = lerp(this.ground - 0.17, map.ground(x, z) - 0.04, up);
      pitch = pushed ? -0.035 : 0; roll = pushed ? heaveSide(TEACUP_ID, time) * 0.025 : 0;
    } else {
      // Afloat, bobbing; tipping toward the water as it slides off the bank.
      const sliding = cup.stage === 'launch' ? Math.sin(Math.min(1, cup.stageTime / TEACUP.launch) * Math.PI) : 0;
      y = cup.py + (cup.y - cup.py) * alpha + Math.sin(time * 1.4) * 0.025 + Math.sin(time * 2.3 + 1) * 0.012 * (1 - sliding);
      pitch = Math.sin(time * 0.9) * 0.03 + sliding * 0.22; roll = Math.sin(time * 1.15 + 2) * 0.035;
    }
    this.group.position.set(x, y, z);
    // Turned to its heading, then tipped about its own axes; tipped as it was left at home until it is set upright.
    this.spin.setFromAxisAngle(UP, yaw);
    this.tilt.setFromEuler(this.euler.set(pitch, 0, roll));
    this.spin.multiply(this.tilt);
    this.group.quaternion.slerpQuaternions(this.resting, this.spin, up);
    this.group.updateMatrixWorld(true);
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, into: THREE.Group = this.group): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material.name;
    this.meshes.push(mesh); into.add(mesh);
  }

  dispose(): void {
    this.goal.dispose();
    this.group.removeFromParent(); this.moss.removeFromParent();
    for (const mesh of this.meshes) mesh.geometry.dispose();
    this.texture.dispose();
  }
}
