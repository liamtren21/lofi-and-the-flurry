/**
 * The story's other actors, as plain poses the stage sets from a scene's cues (so a skipped scene lands every end
 * state): the Snuffer, Granny and the Heart Lantern on its own. `ActorsView` draws them. Presentation only: nothing in
 * the simulation reads these.
 */

/** The scarecrow thief. Heights in metres, angles in radians, amounts 0..1. */
export interface SnufferPose {
  shown: boolean;
  x: number;
  z: number;
  heading: number;
  /** Raised (or sunk) from where it floats: rearing up in the fire, the climb up off its post. */
  lift: number;
  /**
   * Flying free (1): it left its pole on its post in the field and floats, coat billowing, empty sleeves drooping,
   * straw trailing, smoke curling off it. 0 hangs it on its post, arms along the crossbar (before the theft; at dawn).
   */
  fly: number;
  /** How limp it hangs (0..1: the topple's `fallen`, `SnufferBossView`): its coat goes slack and its flight's own float and accents fade out. */
  swoon: number;
  /** Lean forward (negative: back), and to its own left. */
  lean: number;
  roll: number;
  /**
   * Its spine (`SNUFFER.spine`): the chest curled forward over the waist (+, a hunch) or arched back (-), and twisted
   * to its own left (+). The motion lets the chest lag and swing past these.
   */
  bend: number;
  twist: number;
  /**
   * Down on the ground (0 in the air … 1 lying there: its fall, `ToppleFall`), and its blows against the ground: how many
   * so far and how hard the last (m/s), for the ragdoll's jolts (`SnufferMotion.jolt`).
   */
  downed: number;
  thuds: number;
  thud: number;
  /** The right arm reaching out and down (the theft), both arms flung up and out (the finale). */
  reach: number;
  /** The right arm stretched further still, in arm lengths (its long arm's lunge in the final battle). */
  stretch: number;
  /** Its straw fingers closing round what it holds (0 splayed, 1 a fist). */
  grip: number;
  spread: number;
  /** Head cocked to listen. */
  tilt: number;
  /** Ember eyes; black smoke rolling off it; its straw burning; the Heart Lantern's glow in its ribs. */
  eyes: number;
  smoke: number;
  burn: number;
  /** Real flames over it (0 none … 1 every patch of straw and coat alight), and how far it has burned away to ash from its hem up (0 whole … 1 gone). */
  fire: number;
  ash: number;
  heart: number;
  /** Its size: a scarecrow in the field, towering in the Hollow. */
  scale: number;
  /**
   * Its face, for close-ups: the stitched mouth dropped open (talking, 0..1: scenes feed it the voice's loudness), a grin
   * (-1 a sneer, 1 ear to ear), the brows (-1 a glare, 1 raised), the wide eye shut in a wink, both embers popped wide,
   * both shut (mock sleep).
   */
  talk: number;
  grin: number;
  brow: number;
  wink: number;
  wide: number;
  shut: number;
  /** How far its head turns to the lens (playing to the camera). */
  stare: number;
  /** Cartoon squash (-1) and stretch (1) of its whole body, a tremble, and a cackle (shoulders bouncing, head thrown back). */
  squash: number;
  shake: number;
  laugh: number;
  /** What each hand is doing (see `SnufferGesture`), and where a pointing finger points (world; null: at the lens). */
  right: SnufferGesture;
  left: SnufferGesture;
  aim: { x: number; y: number; z: number } | null;
}

/**
 * A hand acting on its own: `rest` leaves the arm to the pose (hanging, reaching, flung up). A finger to its lips, a
 * long finger pointed, a little finger wave, greedy rubbing or tapping fingertips before its chest, claws raised, a fist
 * held high (with what it holds), a palm turned up and out ("behold"), both palms together under its cheek (mock sleep:
 * give it to both hands).
 */
export type SnufferGesture = 'rest' | 'shush' | 'point' | 'wave' | 'rub' | 'steeple' | 'claw' | 'raise' | 'open' | 'pillow';

/** Granny: a stooped shadow with her hand lantern, and the lit doorway behind her when she stands in one. */
export interface GrannyPose {
  shown: boolean;
  x: number;
  z: number;
  heading: number;
  /** Her hand lantern's light. */
  lantern: number;
  /** A lit open door behind her: where (the door's centre at the threshold) and how bright. */
  door: { shown: boolean; x: number; z: number; yaw: number; glow: number };
  /** Lean forward (stooping over the box, reaching for a candle). */
  stoop: number;
  /** Her music box in her hand (0/1), and offering it (0..1): she leans in with it held out in her lower mitten. */
  box: number;
  offer: number;
  /** Bending in over the little Keeper where she looks (`gaze`) in small dips, as if patting their hood (0..1; her arms keep the sculpt's pose). */
  pat: number;
  /** How loud her voice is as she speaks (0..1, `Narrator.grannyVoice`, set each frame): her head nods with it. */
  talk: number;
  /** Her walking stick in her other hand (she leaves it by the door to hand over the box). */
  stick: boolean;
  /** Her head (and shoulders) turned from where she faces: a glance back over her shoulder is about ±2. */
  look: number;
  /**
   * A point her eyes rest on (world metres), or null: her head turns and tips to it, down to the little Keeper's face
   * as she hands them the box (Oct 10 2026, Ricardo: she "doesn't look down to my eyes").
   */
  gaze: { x: number; y: number; z: number } | null;
}

/**
 * The Heart Lantern on its own (in Old Jack's grin, carried home). `held`: in the Snuffer's fist instead of at x/y/z,
 * and `into` (0..1) carries it from the fist into the cage in its ribs.
 */
interface HeartPose {
  shown: boolean; x: number; y: number; z: number; glow: number; held: boolean; into: number;
  /** Its light streaming into Old Jack's grin (0..1: `HeartTether` in actors-view.ts), while it hangs before him. */
  tether: number;
}

/**
 * Something watching from the dark (the opening's first glimpse of the Gloam, Oct 12 2026: its legs were lost in the
 * dark, eyes read there): a spider's eight eyes at x/y/z, set across `heading`'s right; `open` (0..1) opens them one pair
 * after another, `blink` (0..1) shuts them all.
 */
export interface WatcherPose { shown: boolean; x: number; y: number; z: number; heading: number; open: number; blink: number; size: number }

export class Actors {
  readonly snuffer: SnufferPose = blankSnuffer();
  readonly granny: GrannyPose = blankGranny();
  readonly heart: HeartPose = { shown: false, x: 0, y: 0, z: 0, glow: 1, held: false, into: 0, tether: 0 };
  readonly watcher: WatcherPose = { shown: false, x: 0, y: 0, z: 0, heading: 0, open: 0, blink: 0, size: 1 };

  reset(): void {
    Object.assign(this.snuffer, blankSnuffer());
    const door = this.granny.door;
    Object.assign(this.granny, blankGranny(), { door });
    Object.assign(door, blankGranny().door);
    Object.assign(this.heart, { shown: false, x: 0, y: 0, z: 0, glow: 1, held: false, into: 0, tether: 0 });
    Object.assign(this.watcher, { shown: false, open: 0, blink: 0, size: 1 });
  }
}

/** What a scene sets as it takes the Snuffer over (from the fight, or anywhere): flying, its spine straight, no reach, grip or aim. */
export const SNUFFER_TAKEN = { fly: 1, swoon: 0, bend: 0, twist: 0, downed: 0, reach: 0, stretch: 0, grip: 0, aim: null } as const satisfies Partial<SnufferPose>;

function blankSnuffer(): SnufferPose {
  return { shown: false, x: 0, z: 0, heading: 0, lift: 0, fly: 1, swoon: 0, lean: 0, roll: 0, bend: 0, twist: 0, downed: 0, thuds: 0, thud: 0, reach: 0, stretch: 0, grip: 0, spread: 0, tilt: 0, eyes: 1, smoke: 1, burn: 0, fire: 0, ash: 0, heart: 1, scale: 1,
    talk: 0, grin: 0, brow: 0, wink: 0, wide: 0, shut: 0, stare: 0, squash: 0, shake: 0, laugh: 0, right: 'rest', left: 'rest', aim: null };
}

function blankGranny(): GrannyPose {
  return { shown: false, x: 0, z: 0, heading: 0, lantern: 1, door: { shown: false, x: 0, z: 0, yaw: 0, glow: 1 }, stoop: 0, box: 0, offer: 0, pat: 0, talk: 0, stick: true, look: 0, gaze: null };
}
