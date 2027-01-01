import * as THREE from 'three';
import { PALETTE as C, PropModelKit, SURFACE, type XYZ } from './prop-model-kit.js';

/** Open slatted crate: the seams, corner battens, diagonal brace and nail heads are real geometry. */
function crate(kit: PropModelKit, at: XYZ, size = 1): void {
  const [x, y, z] = at, w = size * 0.95, d = size * 0.72;
  kit.box([w, 0.08, d], [x, y + 0.04, z], C.darkWood);
  for (const side of [-1, 1]) {
    for (let row = 0; row < 3; row++) {
      kit.box([w, size * 0.16, 0.06], [x, y + size * (0.14 + row * 0.19), z + side * d / 2], C.wood);
      kit.box([0.06, size * 0.16, d], [x + side * w / 2, y + size * (0.14 + row * 0.19), z], C.endgrain);
    }
    for (const end of [-1, 1]) {
      kit.box([0.085, size * 0.68, 0.09], [x + side * w / 2, y + size * 0.34, z + end * d / 2], C.endgrain);
      kit.oval([0.025, 0.025, 0.015], [x + side * w * 0.42, y + size * 0.51, z + end * (d / 2 + 0.04)], C.iron, SURFACE.metal);
    }
  }
  kit.box([w * 0.85, 0.07, 0.035], [x, y + size * 0.31, z + d / 2 + 0.045], C.darkWood, [0, 0, 0.45]);
}

function basket(kit: PropModelKit, at: XYZ, size = 1): void {
  const [x, y, z] = at;
  const profile = [[0, 0], [0.23, 0], [0.31, 0.12], [0.38, 0.46], [0.34, 0.46], [0.27, 0.12], [0, 0.08]];
  kit.add(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1])), 20), '#91734c', at, [0, 0, 0], [size, size, size]);
  for (let row = 0; row < 5; row++) kit.ring((0.27 + row * 0.024) * size, 0.018 * size,
    [x, y + (0.1 + row * 0.08) * size, z], '#b19768', [Math.PI / 2, 0, 0], SURFACE.wood);
  for (let rib = 0; rib < 16; rib++) {
    const a = rib / 16 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    kit.curve([[x + c * 0.235 * size, y + 0.035 * size, z + s * 0.235 * size],
      [x + c * 0.32 * size, y + 0.18 * size, z + s * 0.32 * size],
      [x + c * 0.379 * size, y + 0.45 * size, z + s * 0.379 * size]], 0.012 * size, '#b29a6b');
  }
  kit.curve([[x - size * 0.35, y + size * 0.43, z], [x - size * 0.27, y + size * 0.95, z],
    [x + size * 0.27, y + size * 0.95, z], [x + size * 0.35, y + size * 0.43, z]], 0.028, '#9e8055');
}

function wheel(kit: PropModelKit, x: number, z: number): void {
  const at: XYZ = [x, 0.6, z];
  kit.ring(0.57, 0.065, at, C.darkWood, [0, Math.PI / 2, 0], SURFACE.wood);
  kit.ring(0.61, 0.024, at, C.iron, [0, Math.PI / 2, 0]);
  for (let spoke = 0; spoke < 10; spoke++) {
    const a = spoke / 10 * Math.PI * 2;
    kit.beam(at, [x, 0.6 + Math.sin(a) * 0.55, z + Math.cos(a) * 0.55], 0.028, C.endgrain);
    kit.add(new THREE.SphereGeometry(0.022, 6, 4), C.brass, [x + Math.sign(x) * 0.058, 0.6 + Math.sin(a) * 0.57, z + Math.cos(a) * 0.57], [0, 0, 0], [0.4, 1, 1], SURFACE.metal);
  }
  kit.oval([0.15, 0.13, 0.13], at, C.brass, SURFACE.metal);
}

export function harvestCart(kit: PropModelKit): void {
  // A narrow, slightly sagging plank bed, four spoked wheels and two long pulling handles.
  for (let i = 0; i < 7; i++) kit.box([1.8, 0.11, 0.27], [0, 0.79 + Math.sin(i) * 0.013, -0.86 + i * 0.29], C.wood);
  for (const z of [-0.68, 0.72]) {
    kit.beam([-1.15, 0.6, z], [1.15, 0.6, z], 0.07, C.iron, SURFACE.metal);
    for (const x of [-1.11, 1.11]) wheel(kit, x, z);
  }
  for (const side of [-1, 1]) {
    for (const z of [-0.99, 0.99]) kit.box([0.11, 0.93, 0.12], [side * 0.88, 1.18, z], C.endgrain, [0, 0, side * -0.06]);
    for (let row = 0; row < 3; row++) {
      kit.box([0.065, 0.16, 2.12], [side * (0.89 + row * 0.016), 0.99 + row * 0.22, 0], C.wood, [0.012 * side, 0, side * -0.04]);
      kit.box([1.87, 0.16, 0.075], [0, 0.99 + row * 0.22, side * 1.03], C.endgrain);
    }
    kit.beam([side * 0.64, 0.66, 0.6], [side * 0.56, 0.29, 2.65], 0.048, C.darkWood);
  }
  // Spare filter cylinders secured for the crossing.
  for(const x of [-.41,.41])for(const z of [-.63,0,.63]){
    const h=.73+.09*Math.cos(4*x+3*z);
    kit.add(new THREE.CylinderGeometry(.267,.27,h,16),'#25626a',[x,.85+h*.5,z],[0,0,0],[1,1,1],SURFACE.metal);
    for(const y of [.94,.79+h])kit.ring(.266,.027,[x,y,z],'#dda153');
    kit.oval([.251,.082,.251],[x,.86+h,z],'#f4deb2');
  }
  for(const x of [-.4,.4])kit.curve([[x,1.24,-1.06],[x,1.76,-.69],[x,1.79,.1],[x,1.73,.73],[x,1.24,1.06]],.033,'#e8bb77',SURFACE.cloth);
  crate(kit, [-1.95, 0, -0.6], 0.8);
  basket(kit, [1.7, 0, 0.7], 0.9);
}

export function harvestGateway(kit: PropModelKit): void {
  for (const side of [-1, 1]) {
    kit.beam([side * 2.65, -0.2, 0], [side * 2.53, 3.15, -0.1], 0.15, C.darkWood);
    kit.box([0.52, 0.24, 0.52], [side * 2.65, 0.08, 0], C.stone, [0, side * 0.12, 0], SURFACE.stone);
    kit.beam([side * 2.58, 2.03, 0], [side * 1.7, 2.91, 0], 0.065, C.endgrain);
    for (let i = 0; i < 5; i++) kit.ring(0.163, 0.018, [side * 2.57, 2.7 + i * 0.05, -0.075], '#bba575', [Math.PI / 2, 0, 0], SURFACE.cloth);
  }
  kit.box([5.94,.37,.42],[0,3.1,0],'#9b532c');
  kit.box([3.5,.78,.17],[0,3.12,.24],'#c6833b');
  kit.box([3.38,.67,.12],[0,3.12,.36],'#582718');
  for(const side of [-1,1]){
    kit.box([.36,1.42,.36],[side*2.6,1.23,-.04],'#b82927',[0,0,side*.035]);
    for(let i=0;i<4;i++)kit.box([.37,.038,.375],[side*2.6,.59+Math.floor(i/2)*1.18+i%2*.065,-.04],'#fff0c0');
    for(let i=0;i<4;i++)kit.oval([.23,.11,.12],[side*(1.85+i*.17),3.14,.255],'#255647',SURFACE.cloth,[0,0,side*(i%2?.5:-.5)]);
    for(let i=0;i<3;i++)kit.oval([.068,.068,.068],[side*(1.91+i*.092),3.13+(i%2)*.08,.39],'#e52c24');
  }
  for(let i=-11;i<=11;i++)kit.oval([.265,.115+.025*Math.sin(i*2),.265],[i*.255,Math.abs(i)<7?3.515:3.29,Math.abs(i)<7?.25:0],'#eef6ff');
  // Raised strokes on the board. The globe replaces the O, with the stolen star in its centre.
  const ivory='#fff1c8';
  const letters=[
    [[0,0,0,1],[0,.4,.79,1],[.2,.55,.82,0]],[],
    [[0,1,.84,1],[.42,1,.42,0]],[[0,1,.84,1],[.42,1,.42,0]],
    [[0,0,.41,1],[.41,1,.82,0],[.2,.36,.62,.36]],
    [[0,0,0,1],[0,1,.55,1],[.55,1,.77,.79],[.77,.79,.56,.52],[.56,.52,0,.52],[.32,.52,.83,0]]];
  letters.forEach((strokes,i)=>{
    const x=-1.514+i*.517;
    for(const [a,b,c,d] of strokes)kit.beam([x+a*.47,2.905+b*.438,.445],[x+c*.47,2.905+d*.438,.445],.044,ivory);
  });
  kit.ring(.184,.04,[-.795,3.139,.45],ivory,[0,0,0],SURFACE.wood);
  kit.box([.25,.061,.056],[-.795,2.917,.45],ivory);
  const star=new THREE.Shape();
  for(let i=0;i<10;i++){
    const r=i%2?.057:.131, a=i*Math.PI/5;
    if(i===0)star.moveTo(0,r);else star.lineTo(r*Math.sin(a),r*Math.cos(a));
  }
  star.closePath();
  kit.add(new THREE.ExtrudeGeometry(star,{depth:.04,bevelEnabled:false}),'#ffba24',[-.795,3.14,.436]);
}

export function keeperSupplies(kit: PropModelKit): void {
  crate(kit, [-0.5, 0, 0], 1.1);
  crate(kit, [-0.48, 0.74, -0.05], 0.8);
  basket(kit, [0.8, 0, 0.42], 1.25);
  kit.box([0.5, 0.025, 0.68], [-0.44, 1.28, 0.05], '#867551', [0, 0.12, 0], SURFACE.cloth);
  for (let i = 0; i < 4; i++) kit.beam([-0.92 + i * 0.15, 0.2, 0.05], [-0.68 + i * 0.15, 1.65, -0.18], 0.025, C.endgrain);
}

/** Human-sized cutlery and a chipped saucer, beside the existing teacup. */
export function forgottenPicnic(kit: PropModelKit): void {
  const section = [[0, 0.06], [0.7, 0.06], [1.03, 0.14], [1.12, 0.26], [1.1, 0.3], [0.98, 0.22], [0.65, 0.12], [0, 0.12]];
  kit.add(new THREE.LatheGeometry(section.map(p => new THREE.Vector2(p[0], p[1])), 48), C.wax, [0, -0.06, 0], [-0.1, 0, 0.13], [1, 1, 1], SURFACE.glaze);
  kit.ring(1.04, 0.022, [0, 0.18, 0], '#7d93a7', [Math.PI / 2 - 0.1, 0, 0.13], SURFACE.glaze);
  // Oval concave spoon bowl with a neck and a curved handle climbing the bank.
  const bowlSection = [[0, 0], [0.24, 0.018], [0.55, 0.045], [0.84, 0.11], [1, 0.18],
    [0.99, 0.207], [0.83, 0.145], [0.54, 0.08], [0.23, 0.052], [0, 0.036]];
  kit.add(new THREE.LatheGeometry(bowlSection.map(p => new THREE.Vector2(p[0], p[1])), 32),
    '#a4b0aa', [-0.3, 0.18, 0.04], [0, 0.15, 0], [0.48, 1, 0.67], SURFACE.metal);
  kit.curve([[-0.3, 0.35, -0.55], [-0.35, 0.41, -1], [-0.5, 0.58, -1.65], [-0.65, 0.77, -2.3]], 0.067, '#a4b0aa', SURFACE.metal);
  kit.oval([0.14, 0.055, 0.32], [-0.65, 0.79, -2.37], '#a4b0aa', SURFACE.metal, [0.3, 0, 0]);
  for (const [x, z, turn] of [[0.53, 0.2, 0.3], [0.28, -0.35, -0.2]]) kit.box([0.28, 0.28, 0.3], [x, 0.25, z], '#d7cfab', [0.06, turn, 0.05], SURFACE.stone);
}
