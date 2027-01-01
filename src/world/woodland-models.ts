import * as THREE from 'three';
import { PALETTE as C, PropModelKit, SURFACE } from './prop-model-kit.js';
import { GRAVE_MARKERS } from './authored-places.js';

export function wishingWell(kit: PropModelKit): void {
  const stones = ['#737e7b', '#8a8a77', '#647779', '#77755d'];
  for (let course = 0; course < 4; course++) for (let i = 0; i < 16; i++) {
    const a = (i + (course % 2) * 0.5) / 16 * Math.PI * 2;
    kit.box([0.45, 0.24, 0.37], [Math.sin(a) * 1.2, 0.12 + course * 0.26, Math.cos(a) * 1.2],
      stones[(i + course) % stones.length], [0, a, Math.sin(i * 2.7) * 0.025], SURFACE.stone);
  }
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    kit.box([0.47, 0.17, 0.53], [Math.sin(a) * 1.2, 1.1 + Math.sin(i * 3.7) * 0.014, Math.cos(a) * 1.2],
      '#989980', [0, a, 0], SURFACE.stone);
  }
  kit.add(new THREE.CylinderGeometry(1.03, 1.03, 0.035, 32), '#0b171b', [0, 0.035, 0], [0, 0, 0], [1, 1, 1], SURFACE.glaze);
  for (const side of [-1, 1]) {
    kit.box([0.19, 3.26, 0.24], [side * 1.48, 1.56, 0], C.darkWood, [0, 0, side * 0.03]);
    kit.beam([side * 1.46, 2.5, 0], [side * 0.7, 3.8, 0], 0.075, C.endgrain);
    kit.beam([0, 4.13, -1.45], [side * 1.95, 2.97, -1.45], 0.07, C.darkWood);
    kit.beam([0, 4.13, 1.45], [side * 1.95, 2.97, 1.45], 0.07, C.darkWood);
    for (let row = 0; row < 6; row++) {
      const x = (row + 0.5) * 0.31 * side, y = 4.1 - Math.abs(x) * 0.59;
      // A broken outer shingle gives the roof its asymmetry.
      const depth = side === 1 && row === 5 ? 1.95 : 2.84;
      kit.box([0.39, 0.075, depth], [x, y, depth < 2 ? -0.42 : Math.sin(row * 3.1) * 0.04],
        row % 2 ? '#554a39' : '#70634a', [0, 0, side * -0.53]);
    }
  }
  kit.beam([0, 4.18, -1.58], [0, 4.18, 1.62], 0.1, C.endgrain);
  kit.beam([-1.7, 2.25, 0], [1.73, 2.25, 0], 0.15, C.wood);
  for (let i = 0; i < 9; i++) kit.ring(0.159, 0.022, [-0.24 + i * 0.055, 2.25, 0], '#b1a076', [0, Math.PI / 2, 0], SURFACE.cloth);
  kit.beam([0, 2.25, 0.155], [0, 0.28, 0.155], 0.025, '#c0ab7a', SURFACE.cloth);
  kit.beam([1.74, 2.25, 0], [1.74, 1.86, 0], 0.046, C.iron, SURFACE.metal);
  kit.beam([1.74, 1.86, 0], [2.06, 1.86, 0], 0.065, C.endgrain);
  const bucket = [[0, 0], [0.24, 0], [0.31, 0.48], [0.26, 0.48], [0.19, 0.08], [0, 0.08]];
  kit.add(new THREE.LatheGeometry(bucket.map(p => new THREE.Vector2(p[0], p[1])), 16), C.wood, [1.82, 0.02, 0.8]);
  for (let stave = 0; stave < 16; stave++) {
    const a = stave / 16 * Math.PI * 2;
    kit.beam([1.82 + Math.sin(a) * 0.244, 0.04, 0.8 + Math.cos(a) * 0.244],
      [1.82 + Math.sin(a) * 0.308, 0.5, 0.8 + Math.cos(a) * 0.308], 0.008, C.darkWood);
  }
  for (const y of [0.13, 0.4]) kit.ring(0.24 + y * 0.12, 0.025, [1.82, y, 0.8], C.iron);
  kit.curve([[1.52, 0.46, 0.8], [1.56, 0.78, 0.8], [2.07, 0.78, 0.8], [2.12, 0.46, 0.8]], 0.021, C.iron, SURFACE.metal);
}

// Each old marker footprint now carries an illuminated miniature house.
export function moonGarden(kit: PropModelKit): void {
  for (const [i,{x,z,width,height}] of GRAVE_MARKERS.entries()){
    kit.box([width+.22,.16,.64],[x,.05,z],C.stone);
    kit.box([width,height*.69,.48],[x,.13+height*.345,z],i%2?'#a52a28':'#32695b');
    for(const side of [-1,1]){
      kit.box([width*.72,.13,.67],[x+side*width*.28,height*.69+.18,z],'#eff7fc',[0,0,-side*.51]);
      kit.box([.13,.21,.04],[x+side*width*.21,height*.41+.09,z+.248],'#ffcf60');
    }
  }
  // Low wrought-iron remnants behind the markers: finials, an arched gate and an ivy curl.
  for (const side of [-1, 1]) {
    kit.box([0.42, 1.2, 0.42], [side * 4.15, 0.5, -0.2], C.stone, [0, side * 0.05, 0], SURFACE.stone);
    kit.oval([0.3, 0.16, 0.3], [side * 4.15, 1.15, -0.2], C.stone);
    for (let i = 0; i < 5; i++) {
      const x = side * (0.55 + i * 0.7), y = 0.92 + Math.sin(i) * 0.12;
      kit.beam([x, 0, -1.7], [x, y, -1.7], 0.024, C.iron, SURFACE.metal);
      kit.add(new THREE.ConeGeometry(0.06, 0.18, 4), C.iron, [x, y + 0.06, -1.7], [0, 0, 0], [1, 1, 1], SURFACE.metal);
    }
    kit.beam([side * 0.55, 0.56, -1.7], [side * 3.5, 0.56, -1.7], 0.024, C.iron, SURFACE.metal);
  }
}
