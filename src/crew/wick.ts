import type { WickViewState } from './wick-life.js';

/**
 * What a Wick is doing.
 * - `follow`: in the Keeper's crew, keeping its place behind them.
 * - `idle`: standing alone (where it landed, at the Hearth after hatching or carrying); joins when the Keeper comes close or rings.
 * - `flight`: thrown, in the air.
 * - `carry`: walking to, or holding, a slot on a pumpkin.
 * - `kindle`: walking to, or standing at, a cold lantern and coaxing it alight.
 * - `clear`: burning a thorn barrier alongside the crew.
 * - `cling`: burning on one of the Gloam's legs.
 * - `snuffed`: flame out, tipped over; a lit Wick passing by relights it.
 * - `taken`: lifted into the dark by the Gloam; gone once the lift ends.
 * - `hatch`: hopping out of the Hearth.
 * - `lost`: gone for good (left in the dark at midnight, put out by a blow): fading out; or sucked up whole into the
 *   Snuffer's maw (`swallowed`), flying up into it.
 * - `ride`: aboard the teacup ferry, crossing the river (`seat`).
 */
export type WickState = 'fight' | 'follow' | 'idle' | 'flight' | 'carry' | 'clear' | 'kindle' | 'cling' | 'snuffed' | 'taken' | 'hatch' | 'lost' | 'ride';

/** On its own legs and on the move (following, carrying a pumpkin, answering the rally): the view's waddle, and the crew's footsteps. */
export const wickWalking = (wick: Wick): boolean =>
  (wick.state === 'follow' || wick.state === 'fight' || wick.state === 'carry' || (wick.state === 'idle' && wick.rallying)) && wick.vx * wick.vx + wick.vz * wick.vz > 0.18 * 0.18;

/** How a Wick's flame flickers at `time` (about 0.8..1): its light and its drawn flame breathe together. */
export const wickFlicker = (seed: number, time: number): number => 0.9 + Math.sin(time * 11 + seed * 60) * 0.05 + Math.sin(time * 23.7 + seed * 13) * 0.04;

export class Wick {
  state: WickState = 'idle';
  /** Seconds in the current state. */
  stateTime = 0;
  /** Ground position. `lift` is height above the ground (flights, lifts). */
  x = 0;
  z = 0;
  lift = 0;
  vx = 0;
  vz = 0;
  heading = 0;
  /** Previous step's pose, for interpolation. */
  px = 0;
  pz = 0;
  plift = 0;
  /** Place in the crew (follow order). */
  rank = 0;
  joinedAt = 0;
  /** Where it was snatched up from for a throw (it rises into the Keeper's hand before it flies). */
  grabX = 0;
  grabZ = 0;
  /** Flight path. */
  fromX = 0;
  fromZ = 0;
  fromLift = 0;
  toX = 0;
  toZ = 0;
  /** How high over the ground a throw ends: 0 on the ground, up at a crow for one thrown at a crow in the air. */
  toLift = 0;
  flightDuration = 0;
  apex = 0;
  /** Pumpkin (or lantern) and slot while carrying (kindling); `attached` once standing in the slot. */
  giftTarget = -1;
  pumpkin = -1;
  lantern = -1;
  bramble = -1;
  slot = -1;
  attached = false;
  /** Leg index while clinging to the Gloam. */
  leg = -1;
  /** Clinging: how far up the Gloam it has climbed (see `GLOAM.climb`); `pclimb` the last step's, for drawing. */
  climb = 0;
  pclimb = 0;
  /** Its place in the teacup while it rides across the river (it hops in from `fromX`, `fromZ`). */
  seat = -1;
  /** Shaken off the Gloam: this landing must not cling again. */
  flung = false;
  /** Hatched at dusk: runs to the Keeper on landing instead of waiting at the Hearth. */
  joinOnLanding = false;
  /**
   * Fresh from Old Jack (it has just pushed a pumpkin into his mouth, or hopped out of it): it answers the rally, walking
   * out to wait at the lit lantern on the Keeper's way home (`Rally`), until it joins them. No foe takes it meanwhile.
   */
  rallying = false;
  hp = 3;
  hurtGrace = 0;
  resting = 0;
  aid: Wick | null = null;
  helper: Wick | null = null;
  get availableForOrder(): boolean {
    return this.state==='follow' && !this.puppet && this.hp>1 && !this.aid;
  }
  returningGift = false;
  sidestepTime = 0;
  sidestepCooldown = 0;
  sidestepX = 0;
  sidestepZ = 0;
  opponent:{x:number;z:number}|null=null;
  flank = NaN;
  avoidYaw = NaN;
  lastGap = Infinity;
  lastEnemyX = 0;
  lastEnemyZ = 0;
  strikeDelay=0;
  pursuit=0;
  castFor=0;
  castYaw=0;
  /** Knocked flying by a blow at the Keeper (`Crew.strikeKeeper`): seconds it sits dizzy where it lands before it runs back. */
  dizzy = 0;
  /** A snuffed Wick counts up while a lit neighbour stands close; relit at the threshold. */
  relight = 0;
  /** Flame size, 0 when out, eases to 1 when lit. */
  flame = 1;
  /** How much of its light the Snuffer's draw has taken (0..1, `SNUFFER.draw`): its flame burns that much lower. */
  drawn = 0;
  /** How hard the Snuffer's draw has hold of it (0..1, `SNUFFER.draw.grip`): it loses that much of its footing. */
  gripped = 0;
  /** Sucked up whole into the Snuffer's maw (`lost`): it flies from `fromX`, `fromZ`, `fromLift` up to `liftTo…`. */
  swallowed = false;
  /** Hop cycle for presentation (advances while moving). */
  hop = 0;
  /**
   * A `taken` Wick held by its taker (the Gloam's fangs, the Snuffer's ribs) instead of gone at once: it stays, lifted to
   * where the taker keeps it (`liftTo…`, moved by the taker each step), until it is freed (`Crew.free`) or given up
   * (`Crew.forget`).
   */
  held = false;
  /** Where a `taken` Wick is being lifted toward. */
  liftToX = 0;
  liftToZ = 0;
  liftToHeight = 0;
  /** Tilt when snuffed (radians). */
  topple = 0;
  /**
   * Moved by a cutscene: the crew leaves its position, heading and gait to the script (it still burns, gutters and
   * can be snuffed), and it is never part of the Keeper's following.
   */
  puppet = false;
  /** What the crew's view keeps for it between frames (presentation only; null until the view has seen it). */
  view: WickViewState | null = null;
  readonly seed: number;

  get role(){return this.id%4;}
  constructor(readonly id: number) {
    this.seed = (Math.imul(id + 1, 2654435761) >>> 0) / 4294967296;
  }

  /** True while the flame burns and the Wick can shed light and do things. */
  get lit(): boolean { return this.state !== 'snuffed' && this.state !== 'taken' && this.state !== 'lost'; }
  /** True while it can be called by the music box or picked up by the Keeper walking past. */
  get callable(): boolean { return this.state==='fight'||this.state === 'idle' || this.state === 'carry' || this.state === 'kindle' || this.state === 'clear' || this.state === 'cling'; }

  get working(): boolean { return this.state === 'carry' || this.state === 'kindle' || this.state === 'clear'; }
  get fixed(): boolean { return this.working && this.attached; }
  /** On its own feet on the ground (not thrown, lifted, clinging, dropped from a sill or carried off). */
  get onFoot(): boolean { return this.lift <= 0.05 && (this.state==='fight'||this.state === 'follow' || this.state === 'idle' || this.state === 'carry' || this.state === 'kindle' || this.state === 'clear' || this.state === 'snuffed'); }

  snow = 0;
  setState(state: WickState): void {
    if (this.aid) { this.aid.helper=null; this.aid=null; }
    if (this.helper) { this.helper.aid=null; this.helper=null; }
    if (this.state==='snuffed' && this.hp===0 && state!=='snuffed' && state!=='lost') {
      this.hp=3;this.hurtGrace=2.5;
    }
    this.resting=0;
    this.snow = 0;
    this.giftTarget = -1;
    this.sidestepTime=0;
    this.flank=this.avoidYaw=NaN;this.lastGap=Infinity;
    this.opponent=null;this.pursuit=this.strikeDelay=0;this.castFor=0;this.returningGift=false;
    this.state = state;
    this.stateTime = 0;
  }

  /**
   * Off on a hop (`hatch`) from where it stands, `fromLift` up, to (x, z): `seconds` long, its arc `apex` high; `join`
   * the Keeper's crew as it lands.
   */
  hopTo(x: number, z: number, seconds: number, apex: number, join: boolean, fromLift = this.lift): void {
    this.setState('hatch');
    this.fromX = this.x; this.fromZ = this.z; this.fromLift = fromLift;
    this.toX = x; this.toZ = z; this.flightDuration = seconds; this.apex = apex; this.joinOnLanding = join;
  }

  /** Remember this step's pose before moving, for interpolated drawing. */
  remember(): void { this.px = this.x; this.pz = this.z; this.plift = this.lift; this.pclimb = this.climb; }
}
