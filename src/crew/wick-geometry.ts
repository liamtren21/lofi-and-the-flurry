import * as THREE from 'three';
import { indexed, mergeGeometries, smoothNormals } from '../render/shapes.js';
import { angleDelta } from '../util/math.js';

/** The wax column: it stands on little legs from FOOT up to the melted lip at BODY_HEIGHT. */
export const FOOT = 0.05;
export const BODY_HEIGHT = 0.345;
/** Where the flame sits: the tip of the charred wick, in the pool inside the lip. */
export const WICK_TOP = 0.36;
/**
 * The eyes' centres (x either side, y up): their blinks and squints pivot here. As in the icon (Oct 11 2026, Ricardo:
 * "as small as the reference… seated inside of the candle"): each about a fifth of the column's width and a quarter
 * of it tall, set wide and halfway up, sitting in a shallow cup pressed into the wax (`SOCKET`).
 */
export const EYE = { x: 0.056, y: 0.2, z: 0.106 };
/** Each eye's half width and half height as it shows (metres), and the cup in the wax round it: its depth and reach. */
const EYE_SIZE = { x: 0.022, y: 0.033 } as const;
const SOCKET = { depth: 0.004, x: 0.04, y: 0.055 } as const;
/** The column's radius round the eyes: a glance or a blink slides an eye round it, never into the wax (`eyeOffset`). */
export const EYE_RADIUS = columnRadius(EYE.y);
/** Where the hidden mouth sits (it shows only in a gasp). */
export const MOUTH_Y = 0.135;
/**
 * Ivory wax, as in the Wick icon (`assets/ui/candle/icons/wick-v1.webp`, Oct 11 2026, Ricardo: the Wicks did not match
 * "the artwork we use for the button"): cream at the top under the flame, a shade warmer toward the feet. Its warm glow
 * is light from the flame inside (the material's `inner`), not a tan wax.
 */
const WAX_TOP = new THREE.Color(1.0, 0.95, 0.8);
const WAX_BOTTOM = new THREE.Color(0.97, 0.88, 0.69);
export const LEG_PIVOT = { x: 0.052, y: 0.072 };
export const ARM_PIVOT = { x: 0.112, y: 0.205 };
/** How far the arms are modelled out from hanging straight down (radians); the rig measures spread from straight down. */
export const ARM_REST = 0.78;
/** From the shoulder to the round end of an arm (metres, at size 1). */
export const ARM_LENGTH = 0.098;
/**
 * How finely a Wick is built (each entry: points along a lathe's profile or a sphere's rings, then its sides): `near` for
 * a Wick that shows large on screen (and every close-up), `far` for the crowd beyond (`CrewView`, Oct 13 2026
 * performance pass: a hundred Wicks at 5,800 triangles each, drawn twice with their silhouettes, were the frame's
 * largest geometry; the far one is about 2,300). Same parts, rig tags and proportions, so a Wick changes level without
 * a pop.
 */
export const WICK_DETAIL = {
  near: { column: [30, 32], drip: [12, 8], eye: [16, 12], glint: [8, 6], arm: [14, 10], leg: [3, 8], foot: [10, 7], mouth: [4, 14], pool: 24, wick: [6, 6], ember: [8, 6] },
  // (The column's profile keeps about a point per control point: fewer and the rolled lip loses its shape.)
  far: { column: [20, 16], drip: [7, 5], eye: [10, 8], glint: [6, 4], arm: [8, 7], leg: [2, 6], foot: [8, 5], mouth: [3, 8], pool: 12, wick: [4, 4], ember: [6, 4] },
  // Only the silhouette mask's far Wicks (Oct 13 2026, phones: the mask drew every far Wick again at the far level, a
  // fifth of a phone's triangles): its outline is blurred over two rings of taps, so the shape is all it needs.
  mask: { column: [10, 9], drip: [4, 3], eye: [4, 3], glint: [3, 2], arm: [5, 5], leg: [1, 4], foot: [4, 3], mouth: [2, 3], pool: 6, wick: [2, 3], ember: [3, 2] },
} as const;
export type WickDetail = keyof typeof WICK_DETAIL;

/** Part tags: 0 body, 1/2 legs, 3/4 arms, 5/6 eyes (including their catchlights), 7 mouth. */
type Limb = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** The column's radius at a height: a soft barrel, round at the foot, swelling a little where the wax has slumped. */
function columnRadius(y: number): number {
  const t = THREE.MathUtils.clamp((y - FOOT) / (BODY_HEIGHT - FOOT), 0, 1);
  return 0.118 + 0.007 * Math.sin(t * Math.PI) - 0.004 * t;
}

/**
 * Tags one part of the body with a colour and a `part` (how much it glows like lit wax, an eye shine, its limb).
 * Packed into one attribute: WebGPU allows only eight vertex buffers per draw.
 */
function paint(geometry: THREE.BufferGeometry, color: THREE.Color | null, wax: number, shine = 0, limb: Limb = 0): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const positions = flat.getAttribute('position'), count = positions.count;
  const colors = new Float32Array(count * 3), tags = new Float32Array(count * 3);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    if (color) tint.copy(color); else tint.copy(WAX_BOTTOM).lerp(WAX_TOP, THREE.MathUtils.clamp((positions.getY(i) - FOOT) / (BODY_HEIGHT - FOOT), 0, 1) ** 0.8);
    colors[i * 3] = tint.r; colors[i * 3 + 1] = tint.g; colors[i * 3 + 2] = tint.b;
    tags[i * 3] = wax; tags[i * 3 + 1] = shine; tags[i * 3 + 2] = limb;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.setAttribute('part', new THREE.BufferAttribute(tags, 3));
  flat.deleteAttribute('uv');
  if (flat !== geometry) geometry.dispose();
  return flat;
}

/**
 * One drip: a run of wax from the lip down the column, broad where it spilled over, a thick run and a round end (the
 * icon's drips are the column's own wax; paler glossy ones with a bead read as glass). Built upright (a lathe), flattened against the wax and turned to `angle`.
 */
function drip(angle: number, length: number, thickness: number, [points, sides]: readonly [number, number]): THREE.BufferGeometry {
  const t = thickness;
  const profile = [[0, -length - t * 0.95], [t * 0.6, -length - t * 0.8], [t * 0.92, -length - t * 0.3], [t * 0.95, -length + t * 0.3],
    [t * 0.84, -length + t * 1.1], [t * 0.86, -length * 0.55], [t * 1.0, -length * 0.2], [t * 1.25, -0.006], [t * 1.3, 0.006], [0, 0.014]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const shape = new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(points), sides);
  const top = BODY_HEIGHT - 0.008;
  // Lying on the wax, a little sunk into it, so it reads as a fat rivulet that ran down and set.
  shape.scale(1, 1, 0.7).translate(0, top, 0);
  const position = shape.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), r = columnRadius(y) - t * 0.12;
    position.setZ(i, position.getZ(i) + r);
  }
  return shape.rotateY(angle);
}

/**
 * A candle with a face, after the game's Wick icon: a chunky ivory wax column with a thick, lumpy melted lip round a
 * honey pool, fat drips of the same wax, a charred wick with an ember at its tip, two big glossy black eyes that each
 * catch two lights, stubby tapered arms and round little feet.
 */
export function wickGeometry(detail: WickDetail = 'near'): THREE.BufferGeometry {
  const fine = WICK_DETAIL[detail];
  const black = new THREE.Color(0.035, 0.022, 0.018), white = new THREE.Color(1, 1, 1);
  // The original per-limb attributes still drive CrewView's gait and throw pose.
  const pine=new THREE.Color(0x8a4420), moss=new THREE.Color(0x638347);
  const parts = [
    paint(new THREE.SphereGeometry(.123,fine.pool,10).scale(1,.94,1).translate(0,.194,0),new THREE.Color(0xffc18e),.15),
    paint(new THREE.SphereGeometry(.116,fine.pool,6).scale(1,.62,1).translate(0,.101,0),pine,.25),
    paint(new THREE.ConeGeometry(.148,.132,fine.pool).translate(0,.317,0),moss,.08),
    paint(new THREE.TorusGeometry(.129,.018,5,fine.pool).rotateX(1.57).translate(0,.259,0),moss,.12),
    paint(new THREE.SphereGeometry(.031,8,5).translate(0,.379,0),new THREE.Color(0xffcc61),.92)
  ];
  for(let j=0;j<2;j++)for(let i=0;i<9;i++){
    const a=(i+j*.5)*Math.PI*2/9;
    parts.push(paint(new THREE.SphereGeometry(.05,detail==='near'?8:5,4).scale(1,.7,.54).rotateY(a).translate(.102*Math.sin(a),.071+.034*j,.102*Math.cos(a)),new THREE.Color(j?0xc06726:0xa04716),.44));
  }
  for (const side of [-1, 1]) {
    const limb = (side < 0 ? 5 : 6) as Limb;
    // Glossy black eyes in their cups: a nearly flat lens whose rim sinks below the cup's floor (so the wax closes round
    // it; drawn a sixth larger than it shows for that) and whose middle rises just to the column's surface. One small
    // light each, high in the eye and toward the face's middle, as in the icon.
    // Each lies on the wax where it is: turned to face out from the column there (27 degrees round from the front: a
    // lens facing straight ahead sank into the curve on one side), its middle just at the surface.
    const radius = EYE_RADIUS, turn = side * Math.asin(EYE.x / radius), lens = { x: EYE_SIZE.x * 1.17, y: EYE_SIZE.y * 1.17, z: 0.006 };
    const inset = radius - SOCKET.depth - 0.001, at = new THREE.Vector3(Math.sin(turn) * inset, EYE.y, Math.cos(turn) * inset);
    parts.push(paint(new THREE.SphereGeometry(1, fine.eye[0], fine.eye[1]).scale(lens.x, lens.y, lens.z).rotateY(turn).translate(at.x, at.y, at.z), black, 0, 0, limb));
    const glint = { x: -side * 0.0065, y: 0.017 }, rise = lens.z * Math.sqrt(Math.max(0, 1 - (glint.x / lens.x) ** 2 - (glint.y / lens.y) ** 2));
    parts.push(paint(new THREE.SphereGeometry(0.0068, fine.glint[0], fine.glint[1]).scale(1, 1.1, 0.5).translate(glint.x, glint.y, rise - 0.0006).rotateY(turn).translate(at.x, at.y, at.z), white, 0, 1, limb));
    // Stubby arms out from the sides, as in the icon: short thick nubs of wax tapering to a round end (no mitten or
    // thumb: long arms with ball hands read as sausages). Still long enough that a raised one clears the wax: a Wick's
    // whole body language is in these two stubs. Built along the arm (down from the shoulder) and turned out to rest.
    const armLimb = (side < 0 ? 3 : 4) as Limb, hand = WAX_BOTTOM.clone().lerp(WAX_TOP, 0.62);
    // (Up from the round end to the shoulder: a lathe drawn top to bottom faces inward.)
    const stub = [[0, -ARM_LENGTH], [0.017, -ARM_LENGTH + 0.002], [0.026, -ARM_LENGTH + 0.013], [0.029, -ARM_LENGTH + 0.03], [0.033, -0.05],
      [0.036, -0.02], [0.034, 0.002], [0, 0.004]].map(([r, y]) => new THREE.Vector2(r, y));
    const arm = new THREE.LatheGeometry(new THREE.SplineCurve(stub).getPoints(fine.arm[0]), fine.arm[1]).scale(1, 1, 0.9)
      .rotateZ(side * ARM_REST).translate(side * ARM_PIVOT.x, ARM_PIVOT.y, 0.014);
    parts.push(paint(arm, hand, 0.85, 0, armLimb));
    // Little legs on round, flat-bottomed feet.
    const legLimb = (side < 0 ? 1 : 2) as Limb;
    const leg = new THREE.CapsuleGeometry(0.033, 0.03, fine.leg[0], fine.leg[1]).translate(side * LEG_PIVOT.x, LEG_PIVOT.y - 0.04, 0);
    const foot = new THREE.SphereGeometry(0.04, fine.foot[0], fine.foot[1]).scale(1, 0.55, 1.3).translate(side * LEG_PIVOT.x, 0.016, 0.016);
    parts.push(paint(leg, WAX_BOTTOM, 0.6, 0, legLimb), paint(foot, WAX_BOTTOM, 0.5, 0, legLimb));
  }
  // The icon's face is two eyes and nothing else: no blush. A little mouth sits sunk in the wax, out of sight, and only
  // opens into an 'O' when a Wick gasps (`mouthOffset`).
  parts.push(paint(new THREE.TorusGeometry(0.012, 0.0028, fine.mouth[0], fine.mouth[1]).translate(0, MOUTH_Y, columnRadius(MOUTH_Y) + 0.002), black, 0, 0, 7));
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return indexed(smoothNormals(merged, 1.0));
}
