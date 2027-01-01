import * as THREE from 'three';

/** The geometry without an index (consuming the source, which is disposed if a copy was made). */
export function flatten(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  return flat;
}

/** Flatten, drop the uvs and fill a constant vertex colour. */
export function flatPaint(geometry: THREE.BufferGeometry, tint: THREE.Color): THREE.BufferGeometry {
  const flat = flatten(geometry);
  flat.deleteAttribute('uv');
  const count = flat.getAttribute('position').count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}
