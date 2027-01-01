import * as THREE from 'three';
import { Random } from '../util/random.js';
import { ABDOMEN } from './gloam.js';

/**
 * The Gloam's parts, in model units (the view scales them by GLOAM.scale), each built in the frame of the bone that
 * carries it: a leg segment, a feeler or a fang along its own +Y from its joint; the carapace and its eyes in the
 * body's frame (+Z forward, the feet's floor at y 0); the abdomen about its own centre. Vertex colours carry the
 * base tones and the pale rings at the joints; `fur` (0 bare chitin … 1 hairy) tells the shader where the velvet
 * catches the light, `eye` how much an eye shines, and `mark` where on the carapace or abdomen a point lies (the
 * shader draws their markings per pixel: a body this coarse cannot hold them in its vertices).
 */

/** Near-black with a little warmth, its dark brown, the pale ochre of its rings and the light tips of its hairs. */
export const TONES = {
  dark: new THREE.Color(0.06, 0.048, 0.045), brown: new THREE.Color(0.15, 0.1, 0.07),
  pale: new THREE.Color(0.42, 0.34, 0.23), bone: new THREE.Color(0.56, 0.48, 0.35),
} as const;
const { dark: DARK, brown: BROWN, pale: PALE } = TONES;
const TIPS = new THREE.Color(0.24, 0.18, 0.12);
/** Bare chitin: fangs, claws, eyes. */
const CHITIN = new THREE.Color(0.014, 0.012, 0.012);

/** What `mark.w` says a vertex is: drawn by its vertex colour, or by the abdomen's or the carapace's markings. */
const MARK = { plain: 0, abdomen: 1, carapace: 2 } as const;

/**
 * Leg proportions: the thigh from the hip up to the knee, the lower leg from the knee down to the claw (its tibia,
 * metatarsus and tarsus, jointed at these fractions), and how thick each is where it starts and ends.
 */
export const LEG = {
  femur: 1.22, lower: 1.62, joints: [0.44, 0.86],
  thick: { femur: [0.08, 0.064], tibia: [0.066, 0.056], metatarsus: [0.046, 0.036], tarsus: [0.032, 0.022] },
} as const;

/** Where the carapace and the abdomen sit and how big they are, and the waist the abdomen hangs from. */
export const BODY = {
  carapace: new THREE.Vector3(0, 1.04, 0.34), carapaceSize: new THREE.Vector3(0.4, 0.22, 0.46),
  abdomen: new THREE.Vector3(0, ABDOMEN.y, ABDOMEN.z), abdomenSize: new THREE.Vector3(ABDOMEN.size.x, ABDOMEN.size.y, ABDOMEN.size.z),
  pedicel: new THREE.Vector3(0, 1.02, -0.1),
} as const;

/** Where each leg joins the body, front to back, on the left (x < 0; the right mirrors it): round the carapace's rim. */
export const HIPS: readonly THREE.Vector3[] = [40, 72, 106, 140].map(degrees => {
  const angle = degrees * Math.PI / 180;
  return new THREE.Vector3(-Math.sin(angle) * 0.31, 1.0, BODY.carapace.z + Math.cos(angle) * 0.35);
});

/** One part's vertices, for the bone that carries it. */
export interface Part { positions: number[]; normals: number[]; colors: number[]; fur: number[]; eye: number[]; mark: number[]; indices: number[] }
const part = (): Part => ({ positions: [], normals: [], colors: [], fur: [], eye: [], mark: [], indices: [] });

const P = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Vector3(), A = new THREE.Vector3(), X = new THREE.Vector3();
const U = new THREE.Vector3(), W = new THREE.Vector3(), TIP = new THREE.Vector3(), B1 = new THREE.Vector3(), B2 = new THREE.Vector3();
const Z_AXIS = new THREE.Vector3(0, 0, 1), ORIGIN = new THREE.Vector3(), NO_MARK = new THREE.Vector4();
const color = new THREE.Color();

function vertex(p: Part, point: THREE.Vector3, normal: THREE.Vector3, tint: THREE.Color, fur: number, eye = 0, mark = NO_MARK): number {
  p.positions.push(point.x, point.y, point.z); p.normals.push(normal.x, normal.y, normal.z);
  p.colors.push(tint.r, tint.g, tint.b); p.fur.push(fur); p.eye.push(eye); p.mark.push(mark.x, mark.y, mark.z, mark.w);
  return p.positions.length / 3 - 1;
}

/** Along a bent centre line at `t`: where the centre is, which way the line runs, and the direction across it in its bend. */
function frameAt(t: number, length: number, bend: (t: number) => number): void {
  C.set(bend(t), t * length, 0);
  const a = Math.max(0, t - 0.004), b = Math.min(1, t + 0.004);
  A.set(bend(b) - bend(a), (b - a) * length, 0).normalize();
  X.set(A.y, -A.x, 0);
}

/** Ring positions along a tube: evenly spaced, and close together either side of each joint so its pale ring is crisp. */
function ringsAt(count: number, joints: readonly number[]): number[] {
  const list = new Set<number>();
  for (let r = 0; r <= count; r++) list.add(r / count);
  for (const joint of joints) for (const d of [-0.05, -0.025, -0.008, 0, 0.008, 0.025, 0.05]) if (joint + d >= 0 && joint + d <= 1) list.add(joint + d);
  return [...list].sort((a, b) => a - b);
}

/** A tube along +Y from 0 to `length`, `radius(t)` wide, bent toward +X by `bend(t)`, coloured by `paint(t)`. */
function tube(p: Part, length: number, radius: (t: number) => number, bend: (t: number) => number,
  paint: (t: number, out: THREE.Color) => void, fur: number, rings: readonly number[], sides = 10): void {
  const first = p.positions.length / 3;
  for (const t of rings) {
    frameAt(t, length, bend);
    paint(t, color);
    for (let s = 0; s < sides; s++) {
      const angle = s / sides * Math.PI * 2;
      N.copy(X).multiplyScalar(Math.cos(angle)).addScaledVector(Z_AXIS, Math.sin(angle));
      vertex(p, P.copy(C).addScaledVector(N, radius(t)), N, color, fur);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < sides; s++) {
    const a = first + r * sides + s, b = first + r * sides + (s + 1) % sides;
    p.indices.push(a, a + sides, b, b, a + sides, b + sides);
  }
}

/** A thin blade from `base` out along `out`, raked along `rake`: a hair or a spine, seen from both sides, its tip lighter. */
function blade(p: Part, base: THREE.Vector3, out: THREE.Vector3, rake: THREE.Vector3, size: number, tint: THREE.Color, width = 0.0045, stand = 0.85): void {
  W.crossVectors(out, rake).normalize().multiplyScalar(width);
  TIP.copy(base).addScaledVector(out, size * stand).addScaledVector(rake, size * (1.15 - stand));
  const a = vertex(p, B1.copy(base).add(W), out, tint, 1), b = vertex(p, B2.copy(base).sub(W), out, tint, 1);
  const c = vertex(p, TIP, out, color.copy(tint).lerp(TIPS, 0.6), 1);
  p.indices.push(a, b, c, a, c, b);
}

/** Hairs standing off a tube, raked toward its tip; and a few long dark spines. */
function bristles(p: Part, count: number, spines: number, length: number, radius: (t: number) => number, bend: (t: number) => number,
  long: readonly [number, number], random: Random, from = 0.05, to = 0.95): void {
  for (let i = 0; i < count + spines; i++) {
    const t = random.range(from, to), angle = random.range(0, Math.PI * 2), spine = i >= count;
    frameAt(t, length, bend);
    N.copy(X).multiplyScalar(Math.cos(angle)).addScaledVector(Z_AXIS, Math.sin(angle));
    const base = P.copy(C).addScaledVector(N, radius(t) * 0.9).clone();
    if (spine) blade(p, base, N, A, random.range(0.11, 0.17), DARK, 0.007, 0.55);
    else blade(p, base, N, A, random.range(long[0], long[1]), random.chance(0.35) ? BROWN : DARK);
  }
}

/** An ellipsoid (a sphere `shape`d, then stretched to `radii`), its vertices painted by where they lie on the sphere. */
function ellipsoid(p: Part, centre: THREE.Vector3, radii: THREE.Vector3, paint: (unit: THREE.Vector3, normal: THREE.Vector3, out: THREE.Color) => void,
  fur: number, { shape, eye = 0, mark = MARK.plain, detail = [28, 20] }:
  { shape?: (point: THREE.Vector3) => void; eye?: number; mark?: number; detail?: readonly [number, number] } = {}): void {
  const sphere = new THREE.SphereGeometry(1, detail[0], detail[1]), source = sphere.getAttribute('position'), first = p.positions.length / 3;
  const where = new THREE.Vector4();
  for (let i = 0; i < source.count; i++) {
    U.fromBufferAttribute(source, i); P.copy(U); shape?.(P);
    N.set(P.x / radii.x, P.y / radii.y, P.z / radii.z).normalize();
    paint(U, N, color);
    where.set(U.x, U.y, U.z, mark);
    vertex(p, P.multiply(radii).add(centre), N, color, fur, eye, mark === MARK.plain ? NO_MARK : where);
  }
  const index = sphere.getIndex();
  if (index) for (let i = 0; i < index.count; i++) p.indices.push(first + index.getX(i));
  sphere.dispose();
}

/** A short tapered stub at `at` along `direction` (spinnerets, claws). */
function stub(p: Part, at: THREE.Vector3, direction: THREE.Vector3, length: number, radius: number, tint: THREE.Color, fur: number): void {
  const piece = part();
  tube(piece, length, t => radius * (1 - t * 0.85), straight, (_, out) => out.copy(tint), fur, [0, 0.33, 0.66, 1], 6);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  append(p, piece, turn, at);
}

/** Add `piece` to `p`, turned by `turn` and moved to `at`. */
function append(p: Part, piece: Part, turn: THREE.Quaternion, at: THREE.Vector3): void {
  const first = p.positions.length / 3;
  for (let i = 0; i < piece.positions.length; i += 3) {
    P.fromArray(piece.positions, i).applyQuaternion(turn).add(at); N.fromArray(piece.normals, i).applyQuaternion(turn);
    p.positions.push(P.x, P.y, P.z); p.normals.push(N.x, N.y, N.z);
  }
  for (const value of piece.colors) p.colors.push(value);
  for (const value of piece.fur) p.fur.push(value);
  for (const value of piece.eye) p.eye.push(value);
  for (const value of piece.mark) p.mark.push(value);
  for (const index of piece.indices) p.indices.push(first + index);
}

/** A joint: a round knuckle just wider than the leg, so the leg looks whole however far it bends. */
function knuckle(p: Part, at: THREE.Vector3, radius: number): void {
  ellipsoid(p, at, new THREE.Vector3(radius, radius, radius), (_, n, out) => out.copy(BROWN).lerp(DARK, 0.4 + Math.max(0, -n.y) * 0.4), 1, { detail: [12, 8] });
}

/** A leg segment's tone: dark, with a pale ring just inside each of its joints, as on a wolf spider's legs. */
const ringed = (joints: readonly number[]) => (t: number, out: THREE.Color): void => {
  let ring = 0;
  for (const joint of joints) ring = Math.max(ring, 1 - Math.min(1, Math.abs(t - joint) / 0.03));
  out.copy(DARK).lerp(BROWN, 0.35 + Math.sin(t * 23) * 0.1).lerp(PALE, ring * 0.85);
};
function straight(): number { return 0; }
const taper = (from: number, to: number, t: number): number => from + (to - from) * t;

/**
 * The thigh, from the hip up to the knee (its +Y): thick, a little bowed, hairy and spined, knuckles at both ends.
 * (`hair` thins its hairs for its brood, drawn small and many: the Gloam's own is 1, exactly as built.)
 */
export function femurPart(seed: number, hair = 1): Part {
  const p = part(), random = new Random(seed * 31 + 5), [from, to] = LEG.thick.femur;
  const radius = (t: number): number => taper(from, to, t);
  const bow = (t: number): number => Math.sin(t * Math.PI) * 0.04;
  tube(p, LEG.femur, radius, bow, ringed([0.03, 0.965]), 1, ringsAt(16, [0.03, 0.965]));
  bristles(p, Math.round(150 * hair), Math.round(7 * hair), LEG.femur, radius, bow, [0.06, 0.12], random);
  knuckle(p, ORIGIN, from * 1.12);
  knuckle(p, new THREE.Vector3(0, LEG.femur, 0), to * 1.18);
  return p;
}

/** Where the lower leg's centre runs: the tibia straight down from the knee, the metatarsus angled out, the tarsus hooked back. */
export function lowerBend(t: number): number {
  const [tibia, tarsus] = LEG.joints, length = LEG.lower;
  if (t <= tibia) return 0;
  if (t <= tarsus) return (t - tibia) * length * 0.2;
  return (tarsus - tibia) * length * 0.2 - (t - tarsus) * length * 0.55;
}

/** The lower leg, from the knee down to the claw: tibia, metatarsus and tarsus, each thinner, jointed, hairy and spined. */
export function lowerPart(seed: number, hair = 1): Part {
  const p = part(), random = new Random(seed * 37 + 11), [tibiaEnd, tarsusStart] = LEG.joints, thick = LEG.thick;
  const radius = (t: number): number => t <= tibiaEnd ? taper(thick.tibia[0], thick.tibia[1], t / tibiaEnd)
    : t <= tarsusStart ? taper(thick.metatarsus[0], thick.metatarsus[1], (t - tibiaEnd) / (tarsusStart - tibiaEnd))
      : taper(thick.tarsus[0], thick.tarsus[1], (t - tarsusStart) / (1 - tarsusStart));
  tube(p, LEG.lower, radius, lowerBend, ringed([0.025, tibiaEnd - 0.02, tarsusStart - 0.02]), 1, ringsAt(24, [0.025, tibiaEnd, tarsusStart]));
  bristles(p, Math.round(170 * hair), Math.round(9 * hair), LEG.lower, radius, lowerBend, [0.05, 0.1], random, 0.04, 0.84);
  bristles(p, Math.round(26 * hair), 0, LEG.lower, radius, lowerBend, [0.04, 0.07], random, 0.86, 0.98);
  for (const [t, size] of [[tibiaEnd, thick.tibia[1] * 1.1], [tarsusStart, thick.metatarsus[1] * 1.12]] as const) {
    frameAt(t, LEG.lower, lowerBend);
    knuckle(p, C.clone(), size);
  }
  frameAt(1, LEG.lower, lowerBend);
  const tip = C.clone(), along = A.clone();
  knuckle(p, tip, thick.tarsus[1] * 1.1);
  stub(p, tip, along, 0.07, 0.016, CHITIN, 0);
  return p;
}

/** The carapace's sphere, before stretching: its underside flat, its head rising toward the eyes. */
function carapaceShape(point: THREE.Vector3): void {
  if (point.y < 0) point.y *= 0.55;
  if (point.z > 0) { point.z *= 1.06; point.y += Math.max(0, point.y) * point.z * 0.25; }
}

/** The eight eyes, left first then right: where each sits (body frame), how big, how much it shines. */
export const EYES: readonly { centre: THREE.Vector3; radius: number; shine: number }[] = (() => {
  // (yaw from straight ahead, pitch up, radius, shine): the big forward pair, a row of four small ones under them, two
  // on top looking out to the sides.
  const layout = [[0.2, 0.36, 0.062, 1], [0.08, 0.12, 0.03, 0.55], [0.28, 0.1, 0.03, 0.55], [0.52, 0.62, 0.046, 0.75]] as const;
  const eyes: { centre: THREE.Vector3; radius: number; shine: number }[] = [];
  for (const side of [-1, 1]) for (const [yaw, pitch, radius, shine] of layout) {
    const point = new THREE.Vector3(Math.sin(yaw) * side * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    carapaceShape(point);
    const size = BODY.carapaceSize, normal = new THREE.Vector3(point.x / size.x, point.y / size.y, point.z / size.z).normalize();
    eyes.push({ centre: point.multiply(size).add(BODY.carapace).addScaledVector(normal, radius * 0.3), radius, shine });
  }
  return eyes;
})();

/** The carapace (its markings drawn by the shader), hairs over its back, and its eyes. */
export function carapacePart(hair = 1): Part {
  const p = part(), random = new Random(53), size = BODY.carapaceSize;
  ellipsoid(p, BODY.carapace, size, (_, n, out) => out.copy(BROWN).lerp(DARK, Math.max(0, -n.y) * 0.8), 0.55, { shape: carapaceShape, mark: MARK.carapace });
  const back = new THREE.Vector3();
  for (let i = 0; i < Math.round(160 * hair); i++) {
    const angle = random.range(0, Math.PI * 2), up = random.range(0.2, 0.95), out = Math.sqrt(1 - up * up);
    U.set(Math.cos(angle) * out, up, Math.sin(angle) * out); carapaceShape(U);
    N.set(U.x / size.x, U.y / size.y, U.z / size.z).normalize();
    const base = U.multiply(size).add(BODY.carapace).clone(), normal = N.clone();
    back.set(0, 0, -1).addScaledVector(normal, normal.z).normalize();
    blade(p, base, normal, back, random.range(0.035, 0.07), random.chance(0.4) ? BROWN : DARK, 0.004, 0.6);
  }
  for (const eye of EYES) {
    ellipsoid(p, eye.centre, new THREE.Vector3(eye.radius, eye.radius, eye.radius), (_, __, out) => out.copy(CHITIN), 0, { eye: eye.shine, detail: [14, 10] });
  }
  return p;
}

/** The abdomen's sphere, before stretching: narrower toward the waist, a little pointed at the spinnerets, gently lumpy. */
function abdomenShape(point: THREE.Vector3): void {
  const front = Math.max(0, point.z), lumps = 1 + Math.sin(point.x * 7.3 + point.z * 3.1) * Math.sin(point.y * 6.1 - point.z * 4.7) * 0.025;
  point.x *= (1 - front * 0.2) * lumps; point.y *= (1 - front * 0.12) * lumps;
  point.z *= 1 + Math.max(0, -point.z) ** 2 * 0.08;
}

/** The abdomen, about its own centre (its markings drawn by the shader): hairy all over, its spinnerets at the tip. */
export function abdomenPart(hair = 1): Part {
  const p = part(), random = new Random(91), size = BODY.abdomenSize, toward = new THREE.Vector3(), rake = new THREE.Vector3();
  ellipsoid(p, ORIGIN, size, (_, n, out) => out.copy(BROWN).lerp(DARK, Math.max(0, -n.y) * 0.75), 1, { shape: abdomenShape, mark: MARK.abdomen, detail: [36, 26] });
  for (let i = 0; i < Math.round(1100 * hair); i++) {
    const z = random.range(-1, 1), angle = random.range(0, Math.PI * 2), ring = Math.sqrt(1 - z * z);
    U.set(Math.cos(angle) * ring, Math.sin(angle) * ring, z); abdomenShape(U);
    N.set(U.x / size.x, U.y / size.y, U.z / size.z).normalize();
    const base = U.multiply(size).clone(), normal = N.clone();
    toward.set(0, -0.3, -1);
    rake.copy(toward).addScaledVector(normal, -normal.dot(toward)).normalize();
    blade(p, base, normal, rake, random.range(0.04, 0.09), random.chance(0.35) ? BROWN : DARK, 0.0045, 0.7);
  }
  for (const side of [-1, 1]) stub(p, new THREE.Vector3(side * 0.06, -0.1, -size.z * 0.98), new THREE.Vector3(side * 0.3, -0.5, -1), 0.14, 0.034, BROWN, 0.5);
  return p;
}

/** A chelicera, hanging down and forward from the face (its +Y): a hairy bulb, its black fang hooked under its tip. */
export function cheliceraPart(seed: number, hair = 1): Part {
  const p = part(), random = new Random(seed * 41 + 3);
  const radius = (t: number): number => 0.07 * Math.sin(Math.PI * (0.22 + t * 0.7)) + 0.016;
  tube(p, 0.27, radius, straight, (t, out) => out.copy(DARK).lerp(BROWN, 0.25 + t * 0.2), 1, ringsAt(8, []));
  bristles(p, Math.round(34 * hair), 0, 0.27, radius, straight, [0.03, 0.06], random, 0.1, 0.85);
  const fang = part();
  tube(fang, 0.16, t => 0.024 * (1 - t) + 0.003, t => -t * t * 0.08, (_, out) => out.copy(CHITIN), 0, ringsAt(6, []), 6);
  append(p, fang, new THREE.Quaternion(), new THREE.Vector3(0, 0.25, 0));
  return p;
}

/** A feeler (pedipalp), reaching forward from beside the fangs (its +Y): two hairy segments, ringed at the joint, a blunt tip. */
export function feelerPart(seed: number): Part {
  const p = part(), random = new Random(seed * 43 + 7);
  const radius = (t: number): number => 0.036 * (1 - t * 0.3);
  const bow = (t: number): number => Math.sin(t * Math.PI) * 0.05;
  tube(p, 0.44, radius, bow, ringed([0.55]), 1, ringsAt(10, [0.55]), 8);
  bristles(p, 34, 2, 0.44, radius, bow, [0.03, 0.06], random);
  frameAt(0.55, 0.44, bow);
  knuckle(p, C.clone(), 0.034);
  frameAt(1, 0.44, bow);
  ellipsoid(p, C.clone(), new THREE.Vector3(0.036, 0.05, 0.036), (_, __, out) => out.copy(DARK), 1, { detail: [10, 8] });
  return p;
}
