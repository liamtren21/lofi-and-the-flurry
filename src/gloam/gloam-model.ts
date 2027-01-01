import * as THREE from 'three';
import { abdomenPart, BODY, carapacePart, cheliceraPart, feelerPart, femurPart, HIPS, lowerPart, type Part } from './gloam-shapes.js';

/** Where a fang and a feeler hang from the face (left; the right mirrors it), in the body's frame. */
export const FACE = { fang: new THREE.Vector3(-0.075, 0.98, 0.74), feeler: new THREE.Vector3(-0.15, 0.97, 0.68) } as const;

/** One leg's bones: the thigh at the hip and the lower leg at the knee, both aimed by the view each frame. */
export interface RigLeg { readonly hip: THREE.Vector3; readonly femur: THREE.Bone; readonly lower: THREE.Bone }

/** The Gloam as one skinned mesh over a flat skeleton: one draw however it moves. */
export interface GloamRig {
  readonly mesh: THREE.SkinnedMesh;
  /** At the waist, carrying the belly (whose scale breathes). */
  readonly abdomen: THREE.Bone;
  readonly belly: THREE.Bone;
  /** The eight legs in the game's order (see Gloam.legPoint): 0–3 on the left (x < 0) front to back, 4–7 on the right. */
  readonly legs: readonly RigLeg[];
  /** Left then right. */
  readonly fangs: readonly THREE.Bone[];
  readonly feelers: readonly THREE.Bone[];
}

/**
 * Build the Gloam: every part rigidly on its own bone (an arthropod's segments do not bend; its joints do, and each
 * knee and hip has a knuckle that covers it at any angle). The bones' bind pose is the identity, so each part's
 * vertices are in its bone's own frame and a bone placed and turned in the body's frame carries its part there.
 */
export function buildGloamRig(material: THREE.Material): GloamRig {
  const bones: THREE.Bone[] = [], parts: { part: Part; bone: number }[] = [];
  const bone = (name: string, parent: THREE.Bone | null, at?: THREE.Vector3): THREE.Bone => {
    const made = new THREE.Bone();
    made.name = name;
    if (at) made.position.copy(at);
    parent?.add(made);
    bones.push(made);
    return made;
  };
  const carry = (target: THREE.Bone, piece: Part): void => { parts.push({ part: piece, bone: bones.indexOf(target) }); };
  const body = bone('Gloam body', null);
  carry(body, carapacePart());
  const abdomen = bone('Gloam abdomen', body, BODY.pedicel);
  const belly = bone('Gloam belly', abdomen, BODY.abdomen.clone().sub(BODY.pedicel));
  carry(belly, abdomenPart());
  const legs: RigLeg[] = [];
  for (let leg = 0; leg < 8; leg++) {
    const hip = HIPS[leg % 4].clone();
    if (leg >= 4) hip.x = -hip.x;
    const femur = bone(`Gloam leg ${leg} thigh`, body, hip), lower = bone(`Gloam leg ${leg} lower`, body);
    carry(femur, femurPart(leg));
    carry(lower, lowerPart(leg));
    legs.push({ hip, femur, lower });
  }
  const fangs: THREE.Bone[] = [], feelers: THREE.Bone[] = [];
  for (const side of [1, -1]) {
    const fang = bone('Gloam fang', body, FACE.fang.clone().setX(FACE.fang.x * side));
    const feeler = bone('Gloam feeler', body, FACE.feeler.clone().setX(FACE.feeler.x * side));
    carry(fang, cheliceraPart(side > 0 ? 1 : 2));
    carry(feeler, feelerPart(side > 0 ? 1 : 2));
    fangs.push(fang); feelers.push(feeler);
  }
  const mesh = new THREE.SkinnedMesh(assemble(parts), material);
  mesh.name = 'Gloam';
  mesh.frustumCulled = false;
  mesh.add(body);
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  return { mesh, abdomen, belly, legs, fangs, feelers };
}

/**
 * Parts in one plain geometry (no skin), each placed by its `matrix`: the Gloam's own shapes for its brood (drawn
 * instanced with the Gloam's material, so they are as hairy as it is).
 */
export function packParts(pieces: readonly { part: Part; matrix: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const geometry = assemble(pieces.map(({ part }) => ({ part, bone: 0 })));
  geometry.deleteAttribute('skinIndex'); geometry.deleteAttribute('skinWeight');
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), v = new THREE.Vector3(), turn = new THREE.Matrix3();
  let first = 0;
  for (const { part, matrix } of pieces) {
    turn.getNormalMatrix(matrix);
    const count = part.positions.length / 3;
    for (let i = first; i < first + count; i++) {
      position.setXYZ(i, ...v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray());
      normal.setXYZ(i, ...v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray());
    }
    first += count;
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/** All the parts in one geometry, each vertex wholly on its part's bone. */
function assemble(parts: readonly { part: Part; bone: number }[]): THREE.BufferGeometry {
  let count = 0, indexCount = 0;
  for (const { part } of parts) { count += part.positions.length / 3; indexCount += part.indices.length; }
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3);
  const fur = new Float32Array(count), eye = new Float32Array(count), mark = new Float32Array(count * 4), skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
  const index = count > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let first = 0, cursor = 0;
  for (const { part, bone } of parts) {
    position.set(part.positions, first * 3); normal.set(part.normals, first * 3); color.set(part.colors, first * 3);
    fur.set(part.fur, first); eye.set(part.eye, first); mark.set(part.mark, first * 4);
    const vertices = part.positions.length / 3;
    for (let k = 0; k < vertices; k++) { skinIndex[(first + k) * 4] = bone; skinWeight[(first + k) * 4] = 1; }
    for (const value of part.indices) index[cursor++] = first + value;
    first += vertices;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('fur', new THREE.BufferAttribute(fur, 1));
  geometry.setAttribute('eye', new THREE.BufferAttribute(eye, 1));
  geometry.setAttribute('mark', new THREE.BufferAttribute(mark, 4));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
