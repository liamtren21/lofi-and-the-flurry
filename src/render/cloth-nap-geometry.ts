import * as THREE from 'three';

interface Fibre { triangle: number; a: number; b: number; c: number }

/**
 * Short, raked wool fibres, merged into an owned mesh so they use its material and deformation in the same draw: about
 * 1400 a square metre over every triangle whose three corners `cloth` accepts, each a thin sliver 4–9 mm long lying
 * with the drape. Each fibre takes its triangle's interpolated attributes (its skin from the nearest corner), so it
 * moves with whatever moves the surface. `twoSidedMaterial`: the mesh's material draws both sides, so one winding will
 * do. Morph targets would need fibres of their own: a mesh with them is refused.
 */
export function addClothNap(geometry: THREE.BufferGeometry, cloth: (vertex: number) => boolean, twoSidedMaterial = false): void {
  const index = geometry.getIndex(), position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  if (!index || !normal) return;
  if (Object.keys(geometry.morphAttributes).length) throw new Error('addClothNap: morph targets are not carried onto the fibres');
  let seed = 8137;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3();
  const edge = new THREE.Vector3(), cross = new THREE.Vector3(), fibres: Fibre[] = [];
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const a = index.getX(triangle), b = index.getX(triangle + 1), c = index.getX(triangle + 2);
    if (!cloth(a) || !cloth(b) || !cloth(c)) continue;
    p.fromBufferAttribute(position, a); q.fromBufferAttribute(position, b); r.fromBufferAttribute(position, c);
    const expected = cross.crossVectors(edge.subVectors(q, p), r.sub(p)).length() * 0.5 * 1400;
    const count = Math.floor(expected) + (random() < expected % 1 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const along = Math.sqrt(random()), across = random();
      fibres.push({ triangle, a: 1 - along, b: along * (1 - across), c: along * across });
    }
  }
  if (!fibres.length) return;
  const originalCount = position.count, total = originalCount + fibres.length * 3;
  const buffers = new Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>();
  const attributes = Object.entries(geometry.attributes).map(([name, source]) => {
    // Preserve glTF packing AND interleaving so the full sculpt keeps its compact, coherent vertex fetches.
    const ArrayType = source.array.constructor as THREE.TypedArrayConstructor;
    if (source instanceof THREE.InterleavedBufferAttribute) {
      let buffer = buffers.get(source.data);
      if (!buffer) {
        buffer = new THREE.InterleavedBuffer(new ArrayType(total * source.data.stride), source.data.stride);
        buffer.array.set(source.data.array); buffers.set(source.data, buffer);
      }
      return { name, source, target: new THREE.InterleavedBufferAttribute(buffer, source.itemSize, source.offset, source.normalized) };
    }
    const target = new THREE.BufferAttribute(new ArrayType(total * source.itemSize), source.itemSize, source.normalized);
    target.array.set(source.array); target.gpuType = source.gpuType;
    return { name, source, target };
  });
  const positions = attributes.find(attribute => attribute.name === 'position')!.target;
  const normals = attributes.find(attribute => attribute.name === 'normal')!.target;
  const indicesPerFibre = twoSidedMaterial ? 3 : 6;
  const IndexArray = total > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(index.count + fibres.length * indicesPerFibre);
  indices.set(index.array);
  const out = new THREE.Vector3(), rake = new THREE.Vector3(), wide = new THREE.Vector3(), tip = new THREE.Vector3();
  fibres.forEach((fibre, i) => {
    const a = index.getX(fibre.triangle), b = index.getX(fibre.triangle + 1), c = index.getX(fibre.triangle + 2);
    const first = originalCount + i * 3;
    const nearest = fibre.a > fibre.b && fibre.a > fibre.c ? a : fibre.b > fibre.c ? b : c;
    for (const { name, source, target } of attributes) {
      for (let component = 0; component < source.itemSize; component++) {
        // Bone IDs cannot be interpolated. Keep their weights paired with the same anchor vertex.
        const value = name === 'skinIndex' || name === 'skinWeight' ? source.getComponent(nearest, component)
          : source.getComponent(a, component) * fibre.a + source.getComponent(b, component) * fibre.b + source.getComponent(c, component) * fibre.c;
        for (let corner = 0; corner < 3; corner++) target.setComponent(first + corner, component, value);
      }
    }
    p.fromBufferAttribute(positions, first);
    out.fromBufferAttribute(normals, first).normalize();
    // Wool lies mostly with the drape, with a little irregular curl; unlike the Gloam's upright guard hairs.
    rake.set(0, -1, 0).addScaledVector(out, out.y);
    if (rake.lengthSq() < 0.01) rake.set(1, 0, 0).addScaledVector(out, -out.x);
    rake.normalize().applyAxisAngle(out, (random() - 0.5) * 1.5);
    wide.crossVectors(out, rake).normalize().multiplyScalar(0.00045 + random() * 0.0003);
    const length = 0.004 + random() * 0.005;
    tip.copy(p).addScaledVector(out, length * 0.55).addScaledVector(rake, length * 0.8);
    positions.setXYZ(first, p.x - wide.x, p.y - wide.y, p.z - wide.z);
    positions.setXYZ(first + 1, p.x + wide.x, p.y + wide.y, p.z + wide.z);
    positions.setXYZ(first + 2, tip.x, tip.y, tip.z);
    for (let corner = 0; corner < 3; corner++) normals.setXYZ(first + corner, out.x, out.y, out.z);
    const offset = index.count + i * indicesPerFibre;
    indices.set([first, first + 1, first + 2], offset);
    if (!twoSidedMaterial) indices.set([first, first + 2, first + 1], offset + 3);
  });
  for (const { name, target } of attributes) geometry.setAttribute(name, target);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
}
