import * as THREE from 'three';

/**
 * Occlusion baked into the props' vertex colours at load: where one part meets or stands close to another (a post
 * under its beam, the slats of a cart, a rail at its post, the eaves over a wall) the light reaching in is cut, so the
 * corners and crevices darken as they would under any light. Each part counts as a box (`OccluderBox`); a vertex is
 * shaded by every other box within `reach` metres that its face looks toward, more the nearer and the more squarely,
 * less for a slender one, at most `most` dark.
 */
const OCCLUSION = { reach: 0.42, strength: 1.25, most: 0.68, cell: 1 } as const;

/** A part as an occluder: its centre, its three axes (unit) and how far it reaches along each (world space). */
export class OccluderBox {
  constructor(readonly center: THREE.Vector3, readonly axes: readonly THREE.Vector3[], readonly half: readonly number[]) {}

  /** The box round `local` (a part's own bounds) as `matrix` places it. */
  static fromLocal(local: THREE.Box3, matrix: THREE.Matrix4): OccluderBox {
    const center = local.getCenter(new THREE.Vector3()).applyMatrix4(matrix), size = local.getSize(new THREE.Vector3());
    const axes = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(matrix, i));
    const half = axes.map((axis, i) => axis.length() * size.getComponent(i) / 2);
    for (const axis of axes) axis.normalize();
    return new OccluderBox(center, axes, half);
  }

  /** A round beam from `a` to `b`, `radius` thick. */
  static beam(a: THREE.Vector3, b: THREE.Vector3, radius: number): OccluderBox {
    const along = b.clone().sub(a), length = along.length();
    along.divideScalar(length || 1);
    const side = Math.abs(along.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const across = side.cross(along).normalize(), third = along.clone().cross(across).normalize();
    return new OccluderBox(a.clone().add(b).multiplyScalar(0.5), [along, across, third], [length / 2, radius, radius]);
  }

  get radius(): number { return Math.hypot(this.half[0], this.half[1], this.half[2]); }
}

/** A part to bake: its (placed) geometry, its box (null: it shades nothing), and whether it takes shade itself. */
export interface OcclusionPart { geometry: THREE.BufferGeometry; box: OccluderBox | null; receive: boolean }

/** Darken every receiving part's vertex colours by the boxes of the parts round it (see `OCCLUSION`). */
export function bakeOcclusion(parts: readonly OcclusionPart[]): void {
  const { reach, strength, most, cell } = OCCLUSION;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number, k: number): number => ((i + 2048) * 4096 + (j + 2048)) * 4096 + (k + 2048);
  // Each box flat in arrays (its centre, axes, half sizes, and its world bounds grown by the reach), and how much it
  // can shade: a slender one (a rope, a thin rail seen end on) less than a broad one.
  const count = parts.length, data = new Float64Array(count * 21), weight = new Float64Array(count);
  parts.forEach((part, index) => {
    const box = part.box;
    if (!box) return;
    const sorted = [...box.half].sort((a, b) => b - a);
    weight[index] = Math.min(1, sorted[1] / 0.07) * Math.min(1, (sorted[1] + sorted[2]) / 0.1);
    const o = index * 21, c = box.center;
    data[o] = c.x; data[o + 1] = c.y; data[o + 2] = c.z;
    for (let a = 0; a < 3; a++) { const axis = box.axes[a]; data[o + 3 + a * 3] = axis.x; data[o + 4 + a * 3] = axis.y; data[o + 5 + a * 3] = axis.z; data[o + 12 + a] = box.half[a]; }
    // Its world bounds, from how far each axis reaches along x, y and z.
    for (let k = 0; k < 3; k++) {
      let extent = 0;
      for (let a = 0; a < 3; a++) extent += Math.abs(data[o + 3 + a * 3 + k]) * box.half[a];
      data[o + 15 + k] = (k === 0 ? c.x : k === 1 ? c.y : c.z) - extent - reach;
      data[o + 18 + k] = (k === 0 ? c.x : k === 1 ? c.y : c.z) + extent + reach;
    }
    if (weight[index] === 0) return;
    for (let i = Math.floor(data[o + 15] / cell); i <= Math.floor(data[o + 18] / cell); i++)
      for (let j = Math.floor(data[o + 16] / cell); j <= Math.floor(data[o + 19] / cell); j++)
        for (let k = Math.floor(data[o + 17] / cell); k <= Math.floor(data[o + 20] / cell); k++) {
          const at = key(i, j, k), list = grid.get(at);
          if (list) list.push(index); else grid.set(at, [index]);
        }
  });
  // A part's unindexed faces repeat each corner: shade each place (and facing) once.
  const seen = new Map<number, number>();
  parts.forEach((part, own) => {
    if (!part.receive) return;
    const positions = part.geometry.getAttribute('position'), normals = part.geometry.getAttribute('normal'), colors = part.geometry.getAttribute('color');
    if (!positions || !normals || !colors) return;
    seen.clear();
    for (let v = 0; v < positions.count; v++) {
      const px = positions.getX(v), py = positions.getY(v), pz = positions.getZ(v), nx = normals.getX(v), ny = normals.getY(v), nz = normals.getZ(v);
      const corner = Math.imul(Math.round(px * 1000), 73856093) ^ Math.imul(Math.round(py * 1000), 19349663) ^ Math.imul(Math.round(pz * 1000), 83492791)
        ^ Math.imul(Math.round(nx * 100) + 1000 * Math.round(ny * 100) + 1000000 * Math.round(nz * 100), 2654435761);
      let shade = seen.get(corner);
      if (shade === undefined) {
        shade = 1;
        const list = grid.get(key(Math.floor(px / cell), Math.floor(py / cell), Math.floor(pz / cell)));
        if (list) {
          let sum = 0;
          for (const index of list) {
            const o = index * 21;
            if (index === own || px < data[o + 15] || px > data[o + 18] || py < data[o + 16] || py > data[o + 19] || pz < data[o + 17] || pz > data[o + 20]) continue;
            // The nearest point of the box.
            const dx = px - data[o], dy = py - data[o + 1], dz = pz - data[o + 2];
            let wx = data[o] - px, wy = data[o + 1] - py, wz = data[o + 2] - pz;
            for (let a = 0; a < 3; a++) {
              const ax = data[o + 3 + a * 3], ay = data[o + 4 + a * 3], az = data[o + 5 + a * 3], half = data[o + 12 + a];
              const t = Math.max(-half, Math.min(half, dx * ax + dy * ay + dz * az));
              wx += ax * t; wy += ay * t; wz += az * t;
            }
            const d = Math.sqrt(wx * wx + wy * wy + wz * wz);
            if (d >= reach) continue;
            // (Inside another part: hidden in it, as dark as it gets.)
            if (d < 1e-4) { sum += 2; continue; }
            const facing = (wx * nx + wy * ny + wz * nz) / d;
            if (facing < -0.05) continue;
            const near = 1 - d / reach;
            sum += near * near * (0.3 + 0.7 * Math.max(0, facing)) * weight[index];
          }
          if (sum > 0) shade = 1 - most * (1 - Math.exp(-sum * strength));
        }
        seen.set(corner, shade);
      }
      if (shade < 1) colors.setXYZ(v, colors.getX(v) * shade, colors.getY(v) * shade, colors.getZ(v) * shade);
    }
    colors.needsUpdate = true;
  });
}
