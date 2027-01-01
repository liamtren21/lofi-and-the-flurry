import * as THREE from 'three';
import { PALETTE as C, PropModelKit, SURFACE, type XYZ } from './prop-model-kit.js';

function build(draw: (kit: PropModelKit) => void): THREE.BufferGeometry {
  const kit = new PropModelKit(); draw(kit); const geometry = kit.take(); kit.dispose(); return geometry;
}

function nail(kit: PropModelKit, position: XYZ, rotation: XYZ = [0, 0, 0]): void {
  kit.add(new THREE.SphereGeometry(1, 6, 4), C.iron, position, rotation, [0.018, 0.018, 0.008], SURFACE.metal);
}

/** Concentric cut rings and radial splits, in the XY plane facing +z. */
export function endgrainDetails(radius: number): THREE.BufferGeometry {
  return build(kit => {
    // The growth rings: flat hairlines on the cut face (a tube this thin is under a pixel wide anyway, at four times
    // the vertices), a little off round.
    for (let ring = 1; ring <= 4; ring++) {
      const r = radius * ring * 0.18;
      const geometry = new THREE.RingGeometry(r - radius * 0.009, r + radius * 0.009, 24, 1);
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getY(i), p.getX(i)), warp = 1 + Math.sin(a * 3 + ring) * 0.035;
        p.setXY(i, p.getX(i) * warp, p.getY(i) * warp);
      }
      kit.add(geometry, '#62402b', [radius * 0.035, 0, 0], [0, 0, 0], [1, 1, 1]);
    }
    for (let i = 0; i < 3; i++) {
      const a = i * 2.4 + 0.4;
      kit.curve([[Math.cos(a) * radius * 0.53, Math.sin(a) * radius * 0.53, 0],
        [Math.cos(a + 0.05) * radius * 0.73, Math.sin(a + 0.05) * radius * 0.73, 0],
        [Math.cos(a) * radius * 0.96, Math.sin(a) * radius * 0.96, 0]], radius * 0.011, C.darkWood);
    }
  });
}

export function bridgeDetails(width: number, length: number): THREE.BufferGeometry {
  return build(kit => {
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.06);
      for (const z of [-length / 2 + 0.15, 0, length / 2 - 0.15]) {
        for (let wrap = 0; wrap < 3; wrap++) kit.add(new THREE.TorusGeometry(0.07, 0.009, 4, 12), '#9d8a61',
          [x, 0.82 + wrap * 0.024, z], [Math.PI / 2, 0, 0], [1, 1, 1], SURFACE.cloth);
      }
      for (let z = -length / 2 + 0.29; z < length / 2 - 0.1; z += 0.38) nail(kit, [x, 0.034, z], [Math.PI / 2, 0, 0]);
    }
  });
}
