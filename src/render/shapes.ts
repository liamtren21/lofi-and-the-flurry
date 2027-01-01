import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { gourdLeaf, modelPart } from './model-primitives.js';
import { flatten } from './flat-geometry.js';

const ORANGE = new THREE.Color(0.78, 0.2, 0.025);
const GROOVE = new THREE.Color(0.42, 0.09, 0.015);
const UNDERSIDE = new THREE.Color(0.5, 0.22, 0.04);

/**
 * A ribbed pumpkin of radius 1 (height 0.78), with a dimple on top and a stem, coloured per vertex.
 * Shared by the crop and the Hearth.
 */
export function pumpkinGeometry(ribs = 10, stemHeight = 0.24): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, ribs * 5, 18);
  const flat = flatten(sphere);
  const p = flat.getAttribute('position'), colors = new Float32Array(p.count * 3), color = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const angle = Math.atan2(z, x), rib = 0.5 + 0.5 * Math.cos(angle * ribs + Math.sin(y * 3 + angle * 2) * 0.16);
    const swell = (0.86 + 0.14 * Math.sqrt(rib)) * (1 + Math.sin(angle * 3 + 0.7) * 0.018);
    const pole = Math.exp(-(x * x + z * z) * 7);
    const ny = y * 0.78 - Math.sign(y) * pole * 0.13 + x * 0.018;
    p.setXYZ(i, x * swell, ny, z * swell);
    color.copy(GROOVE).lerp(ORANGE, Math.sqrt(rib)).lerp(UNDERSIDE, Math.max(0, -y) * 0.35)
      .multiplyScalar(0.94 + Math.sin(angle * 17 + y * 29) * 0.018 + Math.sin(y * 13 - angle * 7) * 0.035);
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  const stemSource = new THREE.CylinderGeometry(0.043, 0.092, stemHeight, 12, 7).translate(0, 0.6 + stemHeight / 2, 0);
  const sp = stemSource.getAttribute('position');
  // A curl at the top of the stem.
  for (let i = 0; i < sp.count; i++) {
    const up = (sp.getY(i) - 0.6) / stemHeight, a = Math.atan2(sp.getZ(i), sp.getX(i)), flute = 1 + Math.cos(a * 6) * 0.16;
    sp.setXYZ(i, sp.getX(i) * flute + up * up * 0.14, sp.getY(i), sp.getZ(i) * flute - up * up * 0.025);
  }
  stemSource.computeVertexNormals();
  const stem = flatten(stemSource); stem.deleteAttribute('uv');
  const stemColors = new Float32Array(stem.getAttribute('position').count * 3);
  const stemPos = stem.getAttribute('position'), stemColor = new THREE.Color();
  for (let i = 0; i < stemPos.count; i++) {
    const y = stemPos.getY(i), worn = THREE.MathUtils.smoothstep(y, 0.6 + stemHeight * 0.7, 0.6 + stemHeight);
    stemColor.setRGB(0.16 + worn * 0.12, 0.19 + worn * 0.055, 0.055 + worn * 0.045).toArray(stemColors, i * 3);
  }
  stem.setAttribute('color', new THREE.BufferAttribute(stemColors, 3));
  const collar = modelPart(new THREE.TorusGeometry(0.083, 0.018, 5, 18).rotateX(Math.PI / 2).translate(0, 0.655, 0), new THREE.Color(0.16, 0.2, 0.065));
  const leafSource = gourdLeaf(0.47, 0.36).rotateY(-0.6).rotateZ(-0.2).translate(0.05, 0.65, 0);
  const leaf = flatten(leafSource);
  const curl: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, a = t * Math.PI * 3.2, r = 0.085 * (1 - t * 0.75);
    curl.push(new THREE.Vector3(-0.04 - t * 0.28, 0.67 + Math.sin(a) * r + t * 0.035, Math.cos(a) * r));
  }
  const tendril = modelPart(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curl), 28, 0.009, 5, false), new THREE.Color(0.19, 0.23, 0.06));
  const parts = [flat, stem, collar, leaf, tendril], merged = mergeGeometries(parts);
  parts.forEach(piece => piece.dispose());
  return indexed(smoothNormals(merged, 1.2));
}

/**
 * Smooth shading for a non-indexed geometry: each corner's normal averages (by area) the faces that meet at its point
 * and lie within `crease` of its own face, so curved parts shade smoothly while real edges (a box's corners, the foot
 * of a stem) stay crisp. Without it a toNonIndexed() geometry can only be flat-shaded, which reads as low-poly.
 */
export function smoothNormals(geometry: THREE.BufferGeometry, crease = Math.PI / 3): THREE.BufferGeometry {
  const position = geometry.getAttribute('position'), count = position.count, faces = Math.floor(count / 3);
  const weighted = new Float32Array(faces * 3), unit = new Float32Array(faces * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < faces; f++) {
    a.fromBufferAttribute(position, f * 3); b.fromBufferAttribute(position, f * 3 + 1); c.fromBufferAttribute(position, f * 3 + 2);
    b.sub(a); c.sub(a); b.cross(c);
    weighted[f * 3] = b.x; weighted[f * 3 + 1] = b.y; weighted[f * 3 + 2] = b.z;
    const length = b.length() || 1;
    unit[f * 3] = b.x / length; unit[f * 3 + 1] = b.y / length; unit[f * 3 + 2] = b.z / length;
  }
  // Corners sharing a point, by their position rounded to a tenth of a millimetre.
  const groups = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
    const group = groups.get(key);
    if (group) group.push(i); else groups.set(key, [i]);
  }
  const normals = new Float32Array(count * 3), limit = Math.cos(crease);
  for (const group of groups.values()) {
    for (const i of group) {
      const f = Math.floor(i / 3);
      let x = 0, y = 0, z = 0;
      for (const j of group) {
        const g = Math.floor(j / 3);
        if (unit[f * 3] * unit[g * 3] + unit[f * 3 + 1] * unit[g * 3 + 1] + unit[f * 3 + 2] * unit[g * 3 + 2] < limit) continue;
        x += weighted[g * 3]; y += weighted[g * 3 + 1]; z += weighted[g * 3 + 2];
      }
      const length = Math.hypot(x, y, z);
      if (length > 0) { normals[i * 3] = x / length; normals[i * 3 + 1] = y / length; normals[i * 3 + 2] = z / length; } else normals[i * 3 + 1] = 1;
    }
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

/**
 * Weld a non-indexed geometry: corners whose every attribute matches become one indexed vertex. Built shapes are
 * non-indexed so their parts can be merged and smoothed; welded at the end, the vertex shader runs once per corner
 * instead of three times per triangle.
 */
export function indexed(geometry: THREE.BufferGeometry, precision = 1e4): THREE.BufferGeometry {
  if (geometry.index) return geometry;
  const names = Object.keys(geometry.attributes), attributes = names.map(name => geometry.getAttribute(name));
  const count = attributes[0].count, lookup = new Map<string, number>(), remap = new Uint32Array(count), unique: number[] = [];
  for (let i = 0; i < count; i++) {
    let key = '';
    for (const attribute of attributes) for (let c = 0; c < attribute.itemSize; c++) key += `${Math.round(attribute.getComponent(i, c) * precision)},`;
    let index = lookup.get(key);
    if (index === undefined) { index = unique.length; unique.push(i); lookup.set(key, index); }
    remap[i] = index;
  }
  const result = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const attribute = attributes[k], size = attribute.itemSize, array = new Float32Array(unique.length * size);
    unique.forEach((source, i) => { for (let c = 0; c < size; c++) array[i * size + c] = attribute.getComponent(source, c); });
    result.setAttribute(name, new THREE.BufferAttribute(array, size));
  });
  result.setIndex(new THREE.BufferAttribute(unique.length > 65535 ? remap : new Uint16Array(remap), 1));
  result.computeBoundingSphere();
  geometry.dispose();
  return result;
}

/** Concatenate non-indexed geometries sharing the same attribute layout. */
export function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of Object.keys(parts[0].attributes)) {
    const size = parts[0].getAttribute(name).itemSize;
    const total = parts.reduce((sum, part) => sum + part.getAttribute(name).count, 0);
    const array = new Float32Array(total * size);
    let offset = 0;
    for (const part of parts) {
      const attribute = part.getAttribute(name);
      for (let i = 0; i < attribute.count; i++) for (let c = 0; c < size; c++) array[(offset + i) * size + c] = attribute.getComponent(i, c);
      offset += attribute.count;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * A soft additive glow that faces the camera, sized in metres: the stand-in for bloom around bright things (the Gloam's
 * eyes, a lantern). `lift` brings it that far toward the eye, so a surface it sits by does not cut it off; `flat` lays
 * it in its own xy plane facing +z instead (the haze over Old Jack's face: turned to the camera, a quad that wide would
 * cut into the pumpkin from an angle, and lose the part behind the skin). `strength` and `size` can be animated.
 */
export function glowSprite(name: string, color: THREE.Color, size: number, { lift = 0.015, flat = false } = {}): { mesh: THREE.Mesh; strength: { value: number }; size: { value: number } } {
  const strength = TSL.uniform(1), radius = TSL.uniform(size);
  const material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending });
  material.toneMapped = false; material.fog = false;
  if (flat) material.positionNode = TSL.vec3(TSL.positionGeometry.xy.mul(radius), 0);
  else material.vertexNode = TSL.cameraProjectionMatrix.mul(TSL.modelViewMatrix.mul(TSL.vec4(0, 0, 0, 1)).add(TSL.vec4(TSL.positionGeometry.xy.mul(radius), lift, 0)));
  const r = TSL.positionGeometry.xy.length(), fall = TSL.float(1).sub(r.mul(r)).clamp(0, 1);
  material.colorNode = TSL.vec3(color.r, color.g, color.b).mul(fall.mul(fall).mul(fall)).mul(strength);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.name = name; mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, strength, size: radius };
}

/** Points along a quadratic Bézier from `a` through the pull of `control` to `b`. */
export function bezier(a: THREE.Vector3, control: THREE.Vector3, b: THREE.Vector3, steps: number): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    points.push(new THREE.Vector3().addScaledVector(a, u * u).addScaledVector(control, 2 * u * t).addScaledVector(b, t * t));
  }
  return points;
}
