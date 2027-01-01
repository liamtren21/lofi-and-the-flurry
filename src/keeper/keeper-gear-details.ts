import * as THREE from 'three';
import { BRASS, KIND, LEATHER_DARK, THREAD, part } from './keeper-geometry.js';

/** The Keeper packs for a long night: a strapped wool blanket, rolled trail map and a worn moon clasp. */
export function packDetails(frame: THREE.Matrix4): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], blanket = new THREE.Color(0.055, 0.11, 0.083), paper = new THREE.Color(0.62, 0.48, 0.27);
  const add = (g: THREE.BufferGeometry, color: THREE.Color, kind: number): void => { parts.push(part(g.applyMatrix4(frame), color, { kind })); };
  add(new THREE.CylinderGeometry(0.063, 0.063, 0.43, 18, 3).rotateZ(Math.PI / 2).translate(0, 0.234, 0.006), blanket, KIND.wool);
  for (const side of [-1, 1]) {
    add(new THREE.TorusGeometry(0.065, 0.008, 5, 18).rotateY(Math.PI / 2).translate(side * 0.115, 0.234, 0.006), LEATHER_DARK, KIND.leather);
    const spiral: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28, a = t * Math.PI * 4, r = 0.009 + t * 0.045;
      spiral.push(new THREE.Vector3(side * 0.216, 0.234 + Math.sin(a) * r, 0.006 + Math.cos(a) * r));
    }
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiral), 28, 0.0025, 4, false), THREAD, KIND.wool);
  }
  add(new THREE.CylinderGeometry(0.027, 0.025, 0.24, 10).rotateZ(-0.09).translate(0.223, 0.112, 0.025), paper, KIND.wool);
  add(new THREE.TorusGeometry(0.023, 0.004, 4, 12).rotateX(Math.PI / 2).translate(0.233, 0.232, 0.025), THREAD, KIND.wool);
  add(new THREE.TorusGeometry(0.029, 0.003, 4, 12).rotateX(Math.PI / 2).translate(0.223, 0.102, 0.025), LEATHER_DARK, KIND.leather);
  add(new THREE.SphereGeometry(0.029, 12, 8).scale(1, 1, 0.14).translate(0, 0.067, -0.113), LEATHER_DARK, KIND.leather);
  add(new THREE.TorusGeometry(0.018, 0.003, 5, 16, Math.PI * 1.45).rotateZ(0.95).translate(0, 0.067, -0.119), BRASS, KIND.brass);
  return parts;
}

/** Brass pin barrel, individual comb teeth and corner screws inside the music box. */
export function musicMechanism(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], steel = new THREE.Color(0.3, 0.33, 0.32);
  for (let i = 0; i < 12; i++) {
    parts.push(part(new THREE.BoxGeometry(0.006, 0.002, 0.025 + (i % 4) * 0.002).translate(-0.06 + i * 0.011, 0.156, 0.014), steel, { kind: KIND.brass }));
    const a = i * 2.4;
    parts.push(part(new THREE.SphereGeometry(0.0028, 5, 3).translate(-0.06 + i * 0.011, 0.158 + Math.cos(a) * 0.013, -0.025 + Math.sin(a) * 0.013), BRASS, { kind: KIND.brass }));
  }
  for (const x of [-0.085, 0.085]) {
    parts.push(part(new THREE.BoxGeometry(0.015, 0.018, 0.025).translate(x, 0.157, -0.025), BRASS, { kind: KIND.brass }));
  }
  return parts;
}

/** Running stitches follow the hood's actual folded surface, including its animated tip weight. */
export function hoodStitches(surface: (angle: number, y: number) => THREE.Vector3, swing: (y: number) => number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 26; i++) {
    const y = 0.78 + i * 0.026, a = Math.PI;
    const from = surface(a - 0.03, y - 0.003), to = surface(a + 0.03, y + 0.003);
    const path = new THREE.LineCurve3(from, to);
    parts.push(part(new THREE.TubeGeometry(path, 1, 0.002, 4, false), THREAD, { kind: KIND.wool, flop: () => swing(y) }));
  }
  return parts;
}
