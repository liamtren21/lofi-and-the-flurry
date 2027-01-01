import * as THREE from 'three';
import { mergeGeometries } from '../render/shapes.js';

/**
 * The golden locket (+z its face): a dome on its edge with a ring at the top and a garnet in its middle. A keepsake not yet
 * loaded stands in as one (`KeepsakeView`), and it is the charm the Keeper wears and holds up (`KeeperCharm`, `KeeperView`).
 */
export function charmGeometry(): THREE.BufferGeometry {
  const profile = [new THREE.Vector2(0, 0.034), new THREE.Vector2(0.06, 0.03), new THREE.Vector2(0.12, 0.02), new THREE.Vector2(0.15, 0.008), new THREE.Vector2(0.155, 0),
    new THREE.Vector2(0.15, -0.008), new THREE.Vector2(0.12, -0.02), new THREE.Vector2(0.06, -0.03), new THREE.Vector2(0, -0.034)];
  const body = new THREE.LatheGeometry(profile, 28).rotateX(Math.PI / 2);
  const ring = new THREE.TorusGeometry(0.035, 0.009, 6, 14).translate(0, 0.19, 0);
  const gem = new THREE.SphereGeometry(0.035, 10, 8).scale(1, 1, 0.7);
  const parts = [body, ring, gem].map(geometry => { const flat = geometry.index ? geometry.toNonIndexed() : geometry; if (flat !== geometry) geometry.dispose(); flat.deleteAttribute('uv'); return flat; });
  // (The garnet glows red; the gold is a colour, set in the material.)
  const colors = parts.map((part, i) => new THREE.Float32BufferAttribute(new Float32Array(part.getAttribute('position').count * 3).fill(i === 2 ? 0 : 1), 3));
  for (const [i, part] of parts.entries()) part.setAttribute('color', colors[i]);
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}
