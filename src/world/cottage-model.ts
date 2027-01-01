import * as THREE from 'three';
import type { CottageSpot } from './props.js';
import {snowFriend} from './christmas.js';
import { Random } from '../util/random.js';
import { at, BEAM, box, BRASS, child, frame, type Kit, point, STONE, weathered, WOOD, WOOD_LIGHT } from './prop-kit.js';
import { sway } from './prop-motion.js';
import { ivy } from './storybook-parts.js';
import { COTTAGES } from './props.js';

/** The porch lantern beside each cottage door, in the cottage's frame. */
const PORCH = { x: 0.82, y: 2.08, z: 1.9 };

/** Where a cottage's porch lantern burns (world space), for the moths that gather round it. */
export function porchLamp(spot: CottageSpot, ground: number): THREE.Vector3 {
  return point(frame(spot.x, ground - 0.05, spot.z, spot.yaw), PORCH.x, PORCH.y, PORCH.z);
}

/**
 * `groundAt` is the ground's height anywhere: what stands outside the walls (the pumpkins at the door, the broom, the
 * water butt, the woodpile) sits on the ground under it, not at the height of the ground under the cottage's middle.
 */
export function cottageDecor(kit: Kit, spot: CottageSpot, ground: number, groundAt: (x: number, z: number) => number = () => ground): void {
  const base = frame(spot.x, ground - 0.05, spot.z, spot.yaw);
  // How far the ground under (x, z) in the cottage's frame lies above (or below) the cottage's own floor.
  const lift = (x: number, z: number): number => { const p = point(base, x, 0, z); return groundAt(p.x, p.z) - (ground - 0.05); };
  const which = COTTAGES.indexOf(spot);
  if (which === 3) ivy(kit, base, 2.05, 1.82, 3.04, 0, 14);
  // The imported house owns its walls, door, roof and windows; these are the living story props.
  kit.add(box(0.8, 0.02, 0.5), new THREE.Color(0.18, 0.11, 0.05), at(base, 0, 0.17, 2.1));
  // (The herbs hang by their stems and turn in the draught.)
  for (let i = 0; i < 3; i++) {
    const bunch = at(base, 0.62 + i * 0.08, 1.86, 1.95, Math.PI, 0, (i - 1) * 0.15);
    kit.add(new THREE.ConeGeometry(0.05, 0.26, 5), new THREE.Color(0.1, 0.13, 0.05), bunch, false, sway(point(bunch, 0, -0.13, 0), which * 0.31 + i * 0.27, 0.14, 0.3));
  }
  kit.add(box(0.16, 0.2, 0.16), BEAM, at(base, PORCH.x, PORCH.y, PORCH.z));
  kit.add(box(0.1, 0.13, 0.1), STONE, at(base, PORCH.x, PORCH.y, PORCH.z), true);
  // Deep candle shelves keep the opening/finale Wick positions at SILL in places.ts.
  const sill = (x: number): void => {
    const w = child(base, x, 1.83, 1.77, 0);
    kit.add(box(0.96, 0.07, 0.36), weathered(WOOD_LIGHT, 0.25, 9), at(w, 0, -0.405, 0.16));
    for (const sx of [-0.38, 0.38]) kit.add(box(0.07, 0.18, 0.22), BEAM, at(w, sx, -0.53, 0.09));
    // The dish: a shallow brass saucer with a rolled rim, wax pooled in it from years of candles.
    kit.add(new THREE.CylinderGeometry(0.16, 0.13, 0.022, 16), BRASS, at(w, 0, -0.359, 0.17));
    kit.add(new THREE.TorusGeometry(0.155, 0.009, 4, 18), BRASS, at(w, 0, -0.348, 0.17, Math.PI / 2, 0, 0));
    kit.add(new THREE.CylinderGeometry(0.11, 0.12, 0.006, 12), new THREE.Color(0.86, 0.8, 0.66), at(w, 0, -0.346, 0.17));
  };
  sill(-1.35); sill(1.35);
  // Fir wreath and two lacquered berries.
  const random = new Random(Math.round(spot.x * 13 + spot.z * 7));
  const leaves = [new THREE.Color(0.02, .17, .07), new THREE.Color(.026, .22, .1), new THREE.Color(.015, .095, .04), new THREE.Color(0.12, 0.16, 0.05)];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    kit.add(new THREE.SphereGeometry(0.06, 6, 4), leaves[(i + Math.floor(random.next() * 3)) % 4], at(base, Math.cos(a) * 0.2, 1.85 + Math.sin(a) * 0.2, 1.9, 0, 0, a, 1.3, 0.7, 0.5));
  }
  kit.add(new THREE.IcosahedronGeometry(1,1), new THREE.Color(.81,.02,.025), at(base, -0.06, 1.68, 1.93, 0, 0, 0, 0.09, 0.08, 0.09));
  kit.add(new THREE.IcosahedronGeometry(1,1), new THREE.Color(.81,.02,.025), at(base, 0.07, 1.67, 1.93, 0, 0.6, 0, 0.07, 0.06, 0.07));
  // A broom by the door, a water butt at the corner, and a woodpile along the side wall under the eaves.
  const broom = lift(-0.76, 1.98), butt = lift(-2.5, 1.5), pile = lift(2.45, -0.9);
  kit.add(new THREE.CylinderGeometry(0.018, 0.018, 1.3, 5), WOOD_LIGHT, at(base, -0.78, 1.15 + broom, 1.95, 0.12, 0, 0.1));
  kit.add(new THREE.ConeGeometry(0.16, 0.42, 8), new THREE.Color(0.32, 0.24, 0.1), at(base, -0.72, 0.62 + broom, 2.02, 0.12, 0, 0.1));
  kit.add(new THREE.CylinderGeometry(0.3, 0.27, 0.78, 10), weathered(WOOD, 0.3, 8), at(base, -2.5, 0.42 + butt, 1.5));
  for (const y of [0.2, 0.62]) kit.add(new THREE.TorusGeometry(0.29, 0.02, 4, 14), new THREE.Color(0.1, 0.1, 0.11), at(base, -2.5, y + butt, 1.5, Math.PI / 2, 0, 0));
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 4), col = i % 4;
    kit.add(new THREE.CylinderGeometry(0.085, 0.085, 0.62, 6), weathered(WOOD_LIGHT, 0.45, 20 + i), at(base, 2.45, 0.38 + pile + row * 0.16, -1.2 + col * 0.18 + (row % 2) * 0.09, 0, 0, Math.PI / 2));
  }
  const left=lift(-.95,2.25),right=lift(.98,2.3);
  snowFriend(kit,at(base,-.95,left,2.25,0,.27,0,.73,.73,.73).clone());
  const pot=child(base,.98,right,2.3);
  kit.add(new THREE.CylinderGeometry(.235,.185,.32,10),new THREE.Color(.57,.047,.038),at(pot,0,.16,0));
  for(let i=0;i<3;i++){
    const r=.38-i*.077;
    for(let k=0;k<7;k++){
      const a=k*2*Math.PI/7+i*.41;
      kit.add(new THREE.IcosahedronGeometry(1,1),new THREE.Color(.018,.106,.064),
        at(child(pot,0,.44+i*.27,0,a),0,.04,r*.57,.32,0,0,r*.51,.145,r*.72));
    }
  }
  kit.add(new THREE.IcosahedronGeometry(.113,1),BRASS,at(pot,0,1.21,0),true);
}
