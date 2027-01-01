import { CREW, GLOAM, KEEPER, SNUFFER } from '../config.js';
import type { ForestMap } from '../world/forest-map.js';
import type { Crew, ClingTarget } from '../crew/crew.js';
import type { Wick } from '../crew/wick.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Feedback } from '../game/feedback.js';
import { Random } from '../util/random.js';
import { angleDelta, smoothstep, turnToward } from '../util/math.js';
import { ToppleFall } from './snuffer-swoon.js';

export type SnufferState =
  | 'dormant' | 'listen' | 'lurch' | 'sweepWindup' | 'recover' | 'grabWindup' | 'grab' | 'snagged' | 'reeling' | 'scorched'
  | 'exposed' | 'gloat' | 'toppled' | 'rise' | 'dive' | 'land' | 'hushWindup' | 'hush' | 'drawWindup' | 'draw' | 'blaze' | 'retreat' | 'defeated';

/** What the Snuffer just did, for sound, effects, Granny and the camera (`Feedback.snufferCall`). */
export type SnufferCall =
  | 'hear' | 'freeze' | 'sweepWindup' | 'sweep' | 'grabWindup' | 'grab' | 'snag' | 'reel' | 'scorched' | 'exposed' | 'topple' | 'thump' | 'bounce' | 'getUp'
  | 'shake' | 'slam' | 'smoke' | 'rise' | 'dive' | 'land' | 'hushWindup' | 'hush' | 'drawWindup' | 'draw' | 'swallow' | 'choke' | 'blaze' | 'fizzle' | 'struck' | 'gloat'
  | 'forgot' | 'defeated';

/** Where on its coat a Wick clings: six places round the hem, and up toward its shoulders as it climbs. */
const HOLDS = 6;

/**
 * The Snuffer as the final battle (see `SNUFFER`): the scarecrow thief in the Hollow once the Hallow-fire burns. It hears
 * the music box and lurches toward the tune on the beat, weaving; it freezes when the tune stops (musical statues). Every
 * blow it strikes is at the little Keeper (`Crew.strikeKeeper`: a roll passes through it; else they are knocked flat,
 * the Wicks nearest them go out for good as the blow's cost and the rest of the crew round them tumbles away, still lit): its sleeve up close (a backhand after it from the second phase), its long
 * arm lunging down a lane at them from further off, its swoop on their shadow when the silence lasts, its hush rolling
 * out from the second phase, and its draw, which sucks whole Wicks in its sight into its maw. The crew is the Keeper's life
 * and what fights it. Wrapped in smoke nothing hurts it,
 * until it is led across the fire (or lunges through it), which burns the smoke off and leaves it slumped at the fire's
 * edge, bare straw, for the crew to burn; a lunge that misses snags its arm in the earth, its smoke drawn down it, bare
 * for a moment too. Swarmed while bare it topples onto its back and the whole crew piles on. Thrown Wicks cling to it then
 * as they do to the Gloam (it is the crew's `ClingTarget` for the battle). No three.js in here: the view
 * (`SnufferBossView`) poses the cutscene actor from this.
 */
export class SnufferBoss implements ClingTarget {
  state: SnufferState = 'dormant';
  stateTime = 0;
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  heading = 0;
  pheading = 0;
  /** Its float over the ground (metres); `plift` the last step's. */
  lift: number = SNUFFER.hover;
  plift: number = SNUFFER.hover;
  vx = 0;
  vz = 0;
  /** 0, 1, 2: which third of its straw is burning. */
  phase = 0;
  straw: number = SNUFFER.straw;
  /** 1 wrapped in its smoke (nothing hurts it), 0 burned bare. */
  smoke = 1;
  /** How fiercely its straw burns (0..1, from the Wicks clinging to it). */
  burning = 0;
  /** A shake of its coat (1 as it shakes, fading). */
  shake = 0;
  /** Where the music box's tune pulls it on the beat: 0..1 through the current beat (the view lurches on it). */
  beatPhase = 0;
  /** Which swing of its sleeve this is: 0 the first, 1 the backhand after it (the other arm). */
  combo = 0;
  /** Completed sleeve swings, with the sleeve that struck (presentation survives an immediate backhand wind-up). */
  swings = 0;
  swingSide = 1;
  /** Seconds this wind-up lasts (each a little longer or shorter than the last: `sweep.vary`). */
  windup = 0;
  /** Its long arm's lane: which way it lunges (radians), where it set off from, and how far out the arm has shot (0..1). */
  laneHeading = 0;
  laneX = 0;
  laneZ = 0;
  armOut = 0;
  /** Wicks that have caught hold of its bare straw (counted up for good: the view flinches at each). */
  hits = 0;
  /** Its swoop's mark on the ground (while rising and diving). */
  markX = 0;
  markZ = 0;
  /** Its hush rolling out (metres from where it hushed; -1 none), and where it hushed from. */
  hushRadius = -1;
  hushX = 0;
  hushZ = 0;
  /** Where the Hallow-fire burns (the battle's middle). */
  fireX = 0;
  fireZ = 0;
  /** It has heard the tune once (Granny's line). */
  heard = false;
  private patience = 0;
  private hushTimer = 0;
  /** Its draw (`SNUFFER.draw`): its clock, its aim, and where the most of the crew stands in its sight (`drawAim`). */
  private drawTimer = 0;
  drawHeading = 0;
  /** How many Wicks it has sucked in this draw (`SNUFFER.draw.most`). */
  private gulped = 0;
  private readonly aim = { heading: 0, count: 0 };
  /** The Keeper's distance from the hush's middle last step (-1: not yet), and whether its ring has passed them. */
  private hushPrev = -1;
  private hushPassed = false;
  /** The ring rolling now is the last third's second one (it hushes twice). */
  private hushEcho = false;
  /** This hush's first ring knocked the Keeper flat (no second ring follows it). */
  private hushStruck = false;
  /** Seconds since one of its blows last knocked the Keeper flat (`SNUFFER.breather`). */
  private sinceStruck = Infinity;
  /** The tune has played long enough to count as heard (a snatch of it neither calls nor buys back its patience). */
  private tuned = false;
  /** Blows that knocked the Keeper flat since it was last bared (`wary.mercy` of them and it gloats). */
  private mercy = 0;
  /** Seconds since it was last bared (`wary.forget` of them and it forgets the fire). */
  private sinceBare = 0;
  /** Seconds enough of the crew have clung to it (toward a slam), and its shudder before one (-1 none). */
  private slamClock = 0;
  thrash = -1;
  /** Slams so far (counted up for good: the view whirls at each). */
  slams = 0;
  private clingers = 0;
  private called = false;
  private exposedFor = 0;
  /** It has toppled since it was last burned bare (once each time), and which way it faces as it lies. */
  private toppledOnce = false;
  private fallHeading = 0;
  /** Seconds it has stood at the music without a blow to strike, and lurched to it since it last struck. */
  private held = 0;
  private lurched = 0;
  private retreatX = 0;
  private retreatZ = 0;
  private diveFromX = 0;
  private diveFromZ = 0;
  private beatTime = 0;
  private readonly random = new Random(4242);
  private readonly position = { x: 0, z: 0 };

  constructor(private readonly map: ForestMap, private readonly crew: Crew, private readonly keeper: Keeper, private readonly feedback: Feedback) {}

  get present(): boolean { return this.state !== 'dormant'; }
  get scale(): number { return SNUFFER.scale; }
  /** Straw left, 0..1. */
  get health(): number { return Math.max(0, this.straw / SNUFFER.straw); }
  /** Bare straw: burned bare by the fire, snagged by its own lunge, reeling from a blow rolled through, or toppled. The crew can hurt it now. */
  get exposed(): boolean { return this.state === 'exposed' || this.state === 'snagged' || this.state === 'reeling' || this.state === 'gloat' || this.state === 'toppled'; }
  /** It has learned the fire (from phase `wary.from`) and not yet forgotten it (`wary.forget` seconds without being bared). */
  get wary(): boolean { return this.phase >= SNUFFER.wary.from && this.sinceBare < SNUFFER.wary.forget; }
  get toppled(): boolean { return this.state === 'toppled'; }
  /** How far over it has gone (0 upright … 1 flat on its back, `ToppleFall`): its clingers ride the same pose. */
  get fallen(): number {
    return this.toppled ? Math.min(1, Math.max(0, this.fall.angle / SNUFFER.topple.lie)) : 0;
  }
  /** Its fall when toppled (`ToppleFall`): over, down on the ground, bouncing, up again. */
  readonly fall = new ToppleFall();
  private thumped = false;
  /** Pitch and bank of its falling body, shared by the model and its passengers. */
  get tipped(): number { return this.toppled ? this.fall.angle : 0; }
  get bank(): number { return this.fallen * (1 - this.fall.down * 0.7) * (0.16 + Math.sin(this.stateTime * 2.1) * 0.06); }
  /**
   * How far its spine arches back over its chest as it goes over in the air (`SNUFFER.spine`; flat on the ground it lies
   * straight): its clingers ride it, as its view bends it.
   */
  get arch(): number { return SNUFFER.spine.arch * this.fallen * (1 - this.fall.down); }
  /** The middle of what can be hit: where it floats, or the middle of it as it lies. */
  get bodyX(): number { return this.x - Math.sin(this.heading) * this.lying(0.5); }
  get bodyZ(): number { return this.z - Math.cos(this.heading) * this.lying(0.5); }

  /** The ground's height at (x, z) (for its view). */
  groundAt(x: number, z: number): number { return this.map.ground(x, z); }

  /**
   * How far back from its middle (metres; ahead is negative) a point `u` along it lies (0 its hem, 1 its hat), as
   * fallen now: it lies about its middle, its hem ahead and its head behind.
   */
  lying(u: number): number { return (u * 2.95 - 1.2) * SNUFFER.scale * Math.sin(this.tipped); }

  /** Its long arm's aim is fixed now (the last moments of the wind-up): the lane will not follow the Keeper any more. */
  get locked(): boolean { return this.state === 'grabWindup' && this.stateTime >= this.windup - SNUFFER.grab.lock; }
  /** How far through its dive it is (0 as it sets off, 1 on its mark; 0 while not diving): the view closes its ring on it. */
  get diveProgress(): number {
    if (this.state !== 'dive') return 0;
    const total = Math.max(0.5, Math.sqrt((this.markX - this.diveFromX) ** 2 + (this.markZ - this.diveFromZ) ** 2));
    return Math.min(1, Math.max(0, 1 - Math.sqrt((this.markX - this.x) ** 2 + (this.markZ - this.z) ** 2) / total));
  }

  /**
   * How soon a blow of its lands where the little Keeper is (seconds; Infinity when none is coming at them): its sleeve,
   * its long arm, its slam, its swoop, its hush and its draw. For teaching the roll (`DodgeCoach`).
   */
  get menace(): number {
    const keeper = this.keeper, dx = keeper.x - this.x, dz = keeper.z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    const toMark = (): number => Math.sqrt((keeper.x - this.markX) ** 2 + (keeper.z - this.markZ) ** 2);
    switch (this.state) {
      case 'sweepWindup': return this.inArc(keeper.x, keeper.z, 1.2) ? Math.max(0, this.windup - this.stateTime) : Infinity;
      case 'grabWindup': case 'grab': {
        const grab = SNUFFER.grab, off = Math.abs(angleDelta(this.laneHeading, Math.atan2(dx, dz)));
        if (distance > grab.reach + 1 || off > 0.6) return Infinity;
        return this.state === 'grab' ? Math.max(0, grab.out - this.stateTime) : Math.max(0, this.windup - this.stateTime) + grab.out;
      }
      case 'snagged': case 'exposed': case 'reeling': case 'gloat': case 'toppled': return this.slamMenace();
      case 'rise': case 'dive': {
        const swoop = SNUFFER.swoop, flight = Math.sqrt((this.markX - this.x) ** 2 + (this.markZ - this.z) ** 2) / swoop.speed;
        if (toMark() > swoop.radius + 1) return Infinity;
        return this.state === 'rise' ? Math.max(0, swoop.rise - this.stateTime) + flight : flight;
      }
      case 'hushWindup': case 'hush': return this.hushMenace(distance);
      case 'drawWindup': case 'draw': return this.drawMenace(dx, dz, distance);
      default: return Infinity;
    }
  }

  /**
   * Bare, its shudder before a slam, and the slam it gets up from a topple with (Oct 15 2026 review: only a snag's was
   * taught, and players walked in close to throw as it rose).
   */
  private slamMenace(): number {
    const keeper = this.keeper, reach = SNUFFER.slam.reach + 0.6;
    if ((keeper.x - this.bodyX) ** 2 + (keeper.z - this.bodyZ) ** 2 >= reach * reach) return Infinity;
    if (this.thrash >= 0) return this.thrash;
    return this.state === 'toppled' ? Math.max(0, SNUFFER.topple.time - this.stateTime) : Infinity;
  }

  /** Its hush: winding up (`distance` from it to the Keeper), or its ring on its way to them. */
  private hushMenace(distance: number): number {
    if (this.state === 'hushWindup') {
      const windup = this.hushEcho ? SNUFFER.hush.windup * 0.45 : SNUFFER.hush.windup;
      return distance < SNUFFER.hush.reach ? Math.max(0, windup - this.stateTime) + distance / SNUFFER.hush.speed : Infinity;
    }
    const keeper = this.keeper, d = Math.sqrt((keeper.x - this.hushX) ** 2 + (keeper.z - this.hushZ) ** 2);
    return !this.hushPassed && this.hushRadius >= 0 && d > this.hushRadius ? (d - this.hushRadius) / SNUFFER.hush.speed : Infinity;
  }

  /** Its draw's menace: the crew follows the Keeper, so the Keeper in its cone (`dx`, `dz` from it) is the crew in it. */
  private drawMenace(dx: number, dz: number, distance: number): number {
    const draw = SNUFFER.draw;
    if (distance > draw.range + 1 || Math.abs(angleDelta(this.drawHeading, Math.atan2(dx, dz))) > draw.cone * 1.15) return Infinity;
    // (Drawing, it stays a threat to roll from, but past its first moment no longer "landing now": the coach's first-time
    // slow motion ends there rather than holding through the whole draw.)
    if (this.state === 'draw') return this.stateTime < draw.ramp ? 0 : 0.6;
    return Math.max(0, draw.windup[this.phase] - this.stateTime);
  }

  /** Defeated, and drifted back into the fire's heart: the finale can take over. */
  get finished(): boolean { return this.state === 'defeated' && this.stateTime >= SNUFFER.fall; }

  /** The battle begins: it stands at (x, z), the Hallow-fire at (fireX, fireZ). */
  begin(x: number, z: number, fireX: number, fireZ: number, phase = 0): void {
    this.x = this.px = x; this.z = this.pz = z; this.fireX = fireX; this.fireZ = fireZ;
    this.heading = this.pheading = Math.atan2(fireX - x, fireZ - z);
    this.lift = this.plift = SNUFFER.hover; this.vx = this.vz = 0;
    const clamped = Math.max(0, Math.min(SNUFFER.phases - 1, phase));
    const per = SNUFFER.straw / SNUFFER.phases;
    this.phase = clamped; this.straw = SNUFFER.straw - per * clamped;
    this.smoke = 1; this.burning = 0; this.shake = 0; this.hushRadius = -1;
    this.clingers = 0; this.heard = clamped > 0; this.hits = 0; this.armOut = 0; this.combo = 0; this.toppledOnce = false;
    this.slams = 0; this.swings = 0; this.swingSide = 1; this.held = 0; this.lurched = 0; this.beatTime = 0;
    this.hushPrev = -1; this.hushPassed = false; this.hushEcho = false; this.hushStruck = false; this.tuned = false; this.mercy = 0; this.sinceBare = 0;
    this.sinceStruck = Infinity;
    this.enter('listen');
    // The first quiet is a little longer: time to understand what it is doing.
    this.patience = SNUFFER.patience[clamped] + (clamped === 0 ? 2.5 : 1.2);
    this.hushTimer = SNUFFER.hush.every[Math.max(1, clamped)];
    this.drawTimer = clamped === 0 ? SNUFFER.draw.first : SNUFFER.draw.every[clamped];
  }

  /** The battle is over (won, or the hour lost): it is gone. */
  end(): void { this.state = 'dormant'; this.stateTime = 0; this.hushRadius = -1; this.armOut = 0; }

  /** A phase confrontation has played the blaze; resume the fight without another passive wait. */
  finishBlaze(): void {
    if (this.state !== 'blaze') return;
    this.lift = this.plift = SNUFFER.hover;
    this.heading = this.pheading = Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z);
    this.retreat();
  }

  step(dt: number): void {
    this.px = this.x; this.pz = this.z; this.pheading = this.heading; this.plift = this.lift;
    if (!this.present) return;
    this.stateTime += dt;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.burnFromClingers(dt);
    if (!this.present) return;
    this.countDown(dt);
    this.stepState(dt);
    this.keepInArena();
    this.vx = dt > 0 ? (this.x - this.px) / dt : 0; this.vz = dt > 0 ? (this.z - this.pz) / dt : 0;
  }

  /**
   * Its clocks that run whatever it is doing: the hush comes due (it waits for it to listen or lurch to start one), and
   * the fire it learned fades from its mind while nothing bares it.
   */
  private countDown(dt: number): void {
    const was = this.wary;
    if (this.exposed || this.state === 'scorched' || this.state === 'blaze') this.sinceBare = 0;
    else this.sinceBare += dt;
    if (was && !this.wary) this.feedback.snufferCall('forgot', this.x, this.z);
    this.sinceStruck += dt;
    const busy = this.state === 'blaze' || this.state === 'defeated' || this.exposed;
    if (this.phase >= SNUFFER.hush.from && this.state !== 'hushWindup' && this.state !== 'hush' && !busy) this.hushTimer -= dt;
    if (this.state !== 'drawWindup' && this.state !== 'draw' && !busy) this.drawTimer -= dt;
  }

  private stepState(dt: number): void {
    switch (this.state) {
      case 'listen': this.stepListen(dt); break;
      case 'lurch': this.stepLurch(dt); break;
      case 'sweepWindup': this.stepSweepWindup(dt); break;
      case 'recover': this.stepRecover(dt); break;
      case 'grabWindup': this.stepGrabWindup(dt); break;
      case 'grab': this.stepGrab(dt); break;
      case 'snagged': this.stepSnagged(dt); break;
      case 'reeling': this.stepReeling(dt); break;
      case 'scorched': this.stepScorched(dt); break;
      case 'exposed': this.stepExposed(dt); break;
      case 'gloat': this.stepGloat(dt); break;
      case 'toppled': this.stepToppled(dt); break;
      case 'rise': this.stepRise(dt); break;
      case 'dive': this.stepDive(dt); break;
      case 'land': this.lift += (SNUFFER.hover - this.lift) * Math.min(1, dt * 4); if (this.stateTime > SNUFFER.swoop.land) this.listen(); break;
      case 'hushWindup': this.stepHushWindup(dt); break;
      case 'drawWindup': this.stepDrawWindup(dt); break;
      case 'draw': this.stepDraw(dt); break;
      case 'hush': this.stepHush(dt); break;
      case 'blaze': this.lift += (SNUFFER.hover + 1.2 - this.lift) * Math.min(1, dt * 2); if (this.stateTime > SNUFFER.blaze) this.retreat(); break;
      case 'retreat': this.stepRetreat(dt); break;
      case 'defeated': this.stepDefeated(dt); break;
    }
  }

  // ---- Listening and lurching to the tune ----

  /** Frozen still (musical statues). Silence too long and it strikes; from phase two it hushes now and then. */
  private stepListen(dt: number): void {
    this.lift += (SNUFFER.hover - this.lift) * Math.min(1, dt * 3);
    this.armOut = Math.max(0, this.armOut - dt * 3);
    this.regrowSmoke(dt);
    if (this.keeper.ringing) { this.enter('lurch'); return; }
    this.patience -= dt;
    if (this.hushDue() || this.drawDue()) return;
    if (this.patience <= 0) this.strike();
  }

  /** The tune plays: it lurches toward it on the beat, weaving, swings if it gets close, and burns if it crosses the fire. */
  private stepLurch(dt: number): void {
    const keeper = this.keeper;
    if (!this.called) { this.called = true; this.beatTime = 0; this.heard = true; }
    // (Only a tune that keeps playing a moment is heard: tapping the box neither calls nor freezes it every tap.)
    if (!this.tuned && this.stateTime >= 0.3) { this.tuned = true; this.feedback.snufferCall('hear', this.x, this.z); }
    if (!keeper.ringing) {
      if (this.tuned) this.feedback.snufferCall('freeze', this.x, this.z);
      // A snatch of the tune does not buy back its patience: only a proper spell of it does.
      const left = this.patience, played = this.stateTime;
      this.listen();
      if (played < 1.5) this.patience = Math.min(this.patience, Math.max(0.6, left));
      return;
    }
    // A snatch of the tune spends its patience as silence does (chattering the box cannot hold it still for ever).
    if (this.stateTime < 1.5) this.patience -= dt;
    if (this.hushDue() || this.drawDue()) return;
    this.lift += (SNUFFER.hover - this.lift) * Math.min(1, dt * 3);
    this.armOut = Math.max(0, this.armOut - dt * 3);
    this.regrowSmoke(dt);
    // On the beat: a lunge at the beat, easing off between (a pulse that peaks just after each beat).
    this.beatTime += dt;
    this.beatPhase = (this.beatTime / SNUFFER.beat) % 1;
    const pulse = Math.pow(Math.max(0, Math.cos(this.beatPhase * Math.PI * 2 - 0.6)), 3);
    const dx = keeper.x - this.x, dz = keeper.z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    this.heading = turnToward(this.heading, Math.atan2(dx, dz), dt * 5);
    if (distance > SNUFFER.close) {
      // Each beat swings it out to one side and the next to the other (straight on when its way crosses the fire, so
      // the lure stays sure).
      const crosses = this.wayCrossesFire(keeper.x, keeper.z);
      const side = crosses ? this.roundFire(dx, dz) : (Math.floor(this.beatTime / SNUFFER.beat) % 2 === 0 ? 1 : -1) * SNUFFER.weave;
      const angle = Math.atan2(dx, dz) + side, step = Math.min(distance - SNUFFER.close, SNUFFER.lurch[this.phase] * 2.2 * pulse * dt);
      this.x += Math.sin(angle) * step; this.z += Math.cos(angle) * step;
      // (Played to from beyond the Hollow it is held at its edge: that counts as stuck too, or it would wait for ever.)
      const fx = keeper.x - this.fireX, fz = keeper.z - this.fireZ, beyond = SNUFFER.arena + 1;
      this.held = fx * fx + fz * fz > beyond * beyond ? this.held + dt : 0;
    } else this.held += dt;
    if (this.crossesFire()) return;
    if (this.keeperInSweep()) { this.windSweep(0); return; }
    // From the second phase it will not be led all the way: now and then it lunges at the Keeper mid-lure.
    this.lurched += dt;
    const during = SNUFFER.grab.during[this.phase];
    if (during > 0 && this.lurched > during && this.grabbable(distance)) { this.lurched = 0; this.windGrab(); return; }
    // Led round and round the fire with no lunge to make: it takes to the air instead.
    if (during > 0 && this.lurched > during + 4) { this.lurched = 0; this.rise(); return; }
    // At the music with no swing to strike (the Keeper behind it, say): it strikes another way.
    if (this.held > SNUFFER.stuck) { this.held = 0; this.strike(); }
  }

  /**
   * Its way to the tune crosses the fire: in the first phase it goes straight on (the lure works); once it has learned
   * the fire it turns aside round it, the shorter way, enough that its next step stays `wary.clear` past the flames.
   */
  private roundFire(dx: number, dz: number): number {
    if (!this.wary) return 0;
    const fx = this.fireX - this.x, fz = this.fireZ - this.z, distance = Math.sqrt(fx * fx + fz * fz);
    const clear = SNUFFER.fire.radius + SNUFFER.wary.clear;
    // Which side of the fire the Keeper is on, from its way there: turn away from the fire's side.
    const cross = dx * fz - dz * fx, away = cross >= 0 ? -1 : 1;
    const needed = Math.asin(Math.min(1, clear / Math.max(distance, 0.01)));
    const offset = Math.abs(angleDelta(Math.atan2(dx, dz), Math.atan2(fx, fz)));
    return away * Math.max(0, needed - offset + 0.15);
  }

  /** Does its way to (x, z) pass over the Hallow-fire? */
  private wayCrossesFire(x: number, z: number): boolean {
    return segmentNear(this.x, this.z, x, z, this.fireX, this.fireZ, SNUFFER.fire.radius + 0.6);
  }

  /** Out of patience (or stuck at the music): its sleeve if the Keeper is in reach, else its long arm or its swoop. */
  private strike(): void {
    const keeper = this.keeper, grab = SNUFFER.grab;
    const distance = Math.sqrt((keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2);
    if (distance < SNUFFER.sweep.reach) { this.windSweep(0); return; }
    if (this.grabbable(distance) && this.random.next() < grab.chance[this.phase]) { this.windGrab(); return; }
    this.rise();
  }

  /**
   * The Keeper is in its long arm's reach, `distance` away (not too close, not too far, on foot); once it has learned
   * the fire, not with its flames in the way (it will not lunge through them: lead it round where its arm can miss).
   */
  private grabbable(distance: number): boolean {
    const grab = SNUFFER.grab, keeper = this.keeper;
    if (distance <= grab.near || distance >= grab.reach - 0.5 || keeper.aboard) return false;
    if (!this.wary) return true;
    const heading = Math.atan2(keeper.x - this.x, keeper.z - this.z);
    return !this.wayCrossesFire(this.x + Math.sin(heading) * grab.reach, this.z + Math.cos(heading) * grab.reach);
  }

  // ---- Its sleeve ----

  /** The Keeper within its reach and before it: close enough to swing at. */
  private keeperInSweep(): boolean { return this.inArc(this.keeper.x, this.keeper.z, 1); }

  /** In front of it, within reach of its sleeve (`slack` times its reach). */
  private inArc(x: number, z: number, slack: number): boolean {
    const dx = x - this.x, dz = z - this.z, reach = SNUFFER.sweep.reach * slack;
    if (dx * dx + dz * dz > reach * reach) return false;
    return Math.abs(angleDelta(this.heading, Math.atan2(dx, dz))) < SNUFFER.sweep.arc / 2 * slack;
  }

  /** Draw a sleeve back: the first swing (`combo` 0) a little longer or shorter each time, a backhand (1) quicker. */
  private windSweep(combo: number): void {
    const sweep = SNUFFER.sweep;
    this.enter('sweepWindup');
    this.combo = combo;
    this.windup = combo ? sweep.again : sweep.windup * (1 + (this.random.next() * 2 - 1) * sweep.vary);
    this.feedback.snufferCall('sweepWindup', this.x, this.z);
  }

  /** The sleeve drawn back (a hiss of straw), its aim following the Keeper until the last moment, then swept. */
  private stepSweepWindup(dt: number): void {
    const keeper = this.keeper;
    if (this.stateTime < this.windup - 0.18) this.heading = turnToward(this.heading, Math.atan2(keeper.x - this.x, keeper.z - this.z), dt * 3.2);
    if (this.stateTime < this.windup) return;
    this.swings++; this.swingSide = this.combo ? -1 : 1;
    this.feedback.snufferCall('sweep', this.x, this.z);
    const blow = this.inArc(keeper.x, keeper.z, 1.1) ? this.blow(this.x, this.z, KEEPER.blows.snufferSweep) : 'missed';
    // Rolled right through it, or rolled clear as it swung: overbalanced either way.
    if (blow === 'rolled' || (blow === 'missed' && this.rolledNear(SNUFFER.sweep.reach * 1.6))) { this.reel(); return; }
    // From the second phase a backhand follows, while the Keeper is still about (and up).
    if (this.combo === 0 && this.phase >= SNUFFER.sweep.combo && keeper.down <= 0 && (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < (SNUFFER.sweep.reach * 1.5) ** 2) {
      this.windSweep(1);
      return;
    }
    this.enter('recover');
  }

  /** Gathering itself after a blow: it hops back a little from where it struck. */
  private stepRecover(dt: number): void {
    this.armOut = Math.max(0, this.armOut - dt * 2.5);
    if (this.stateTime < 0.35) {
      const back = this.heading + Math.PI, step = dt * 3.2 * (1 - this.stateTime / 0.35);
      this.x += Math.sin(back) * step; this.z += Math.cos(back) * step;
    }
    if (this.stateTime > SNUFFER.sweep.recover) this.listen();
  }

  // ---- Its long arm ----

  private windGrab(): void {
    const grab = SNUFFER.grab;
    this.enter('grabWindup');
    this.windup = grab.windup * (1 + (this.random.next() * 2 - 1) * SNUFFER.sweep.vary);
    this.laneHeading = Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z);
    this.laneX = this.x; this.laneZ = this.z;
    this.feedback.snufferCall('grabWindup', this.x, this.z);
  }

  /** Its arm drawn far back, its aim following the Keeper down its lane, fixed for the last moment: then it lunges. */
  private stepGrabWindup(dt: number): void {
    const keeper = this.keeper;
    this.regrowSmoke(dt);
    if (!this.locked) this.laneHeading = turnToward(this.laneHeading, Math.atan2(keeper.x - this.x, keeper.z - this.z), dt * 2.6);
    this.heading = turnToward(this.heading, this.laneHeading, dt * 6);
    this.lift += (SNUFFER.hover + 0.35 - this.lift) * Math.min(1, dt * 3);
    this.laneX = this.x; this.laneZ = this.z;
    if (this.stateTime < this.windup) return;
    this.heading = this.laneHeading;
    this.enter('grab');
    this.feedback.snufferCall('grab', this.x, this.z);
  }

  /**
   * The lunge: its body darts `dash` metres down the lane as its arm shoots out to the lane's end. Through the fire, its
   * smoke catches; the Keeper in the lane is knocked flat; missed, its arm snags in the earth.
   */
  private stepGrab(dt: number): void {
    const grab = SNUFFER.grab, u = Math.min(1, this.stateTime / grab.out), ease = 1 - (1 - u) * (1 - u);
    const sin = Math.sin(this.laneHeading), cos = Math.cos(this.laneHeading);
    this.x = this.laneX + sin * grab.dash * ease; this.z = this.laneZ + cos * grab.dash * ease;
    this.armOut = ease;
    this.lift += (SNUFFER.hover - this.lift) * Math.min(1, dt * 8);
    if (u < 1) return;
    const endX = this.laneX + sin * grab.reach, endZ = this.laneZ + cos * grab.reach;
    if (this.smoke >= 0.5 && this.laneNear(endX, endZ, this.fireX, this.fireZ, SNUFFER.fire.radius * 0.85)) {
      this.enter('scorched');
      this.feedback.snufferCall('scorched', this.x, this.z);
      return;
    }
    const keeper = this.keeper;
    if (this.laneNear(endX, endZ, keeper.x, keeper.z, grab.width / 2 + 0.32) && this.blow(this.x, this.z, KEEPER.blows.snufferGrab) === 'struck') { this.enter('recover'); return; }
    // Missed: its fist buried in the earth, its smoke streaming down its arm. Bare, for a moment.
    this.toppledOnce = false;
    this.enter('snagged');
    this.feedback.snufferCall('snag', endX, endZ);
  }

  /** Is (px, pz) within `reach` of its lunge's lane (from where it set off to (endX, endZ))? */
  private laneNear(endX: number, endZ: number, px: number, pz: number, reach: number): boolean {
    return segmentNear(this.laneX, this.laneZ, endX, endZ, px, pz, reach);
  }

  /** Its arm stuck in the earth, tugging: bare straw until it wrenches free, flinging off its clingers (still lit). */
  private stepSnagged(dt: number): void {
    this.smoke = Math.max(0.15, this.smoke - dt * 4);
    this.armOut = 1;
    this.shake = Math.max(this.shake, 0.35 + 0.25 * Math.sin(this.stateTime * 9));
    if (this.stateTime < SNUFFER.grab.snag) return;
    this.feedback.snufferCall('smoke', this.x, this.z);
    this.releaseClingers();
    this.enter('recover');
  }

  // ---- Its blows ----

  /**
   * A blow at the Keeper from (fromX, fromZ), as hard as `cost` Wicks (`KEEPER.blows`): it lands (`struck`: they are
   * knocked flat, that many Wicks go out, the rest of the crew round them tumbles), or they roll right through it
   * (`rolled`), or it finds no one (`missed`).
   */
  private blow(fromX: number, fromZ: number, cost: number): 'struck' | 'rolled' | 'missed' {
    const rolled = this.keeper.dodging;
    if (this.crew.strikeKeeper(fromX, fromZ, cost)) { this.mercy++; this.sinceStruck = 0; this.feedback.snufferCall('struck', this.x, this.z); return 'struck'; }
    return rolled ? 'rolled' : 'missed';
  }

  /** The Keeper is in the guarded part of a roll within `reach` of it: rolled clear of a blow just as it landed. */
  private rolledNear(reach: number): boolean {
    const keeper = this.keeper;
    return keeper.dodging && (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < reach * reach;
  }

  /** Rolled right through: it overbalances, its own swing throwing off its smoke. Bare, for a moment. */
  private reel(): void {
    this.toppledOnce = false;
    this.armOut = 0;
    this.enter('reeling');
    this.feedback.snufferCall('reel', this.x, this.z);
  }

  /** Stumbling, bare straw: until it gathers itself, flinging off its clingers (still lit). */
  private stepReeling(dt: number): void {
    this.smoke = Math.max(0.1, this.smoke - dt * 5);
    this.lift += (SNUFFER.hover - 0.1 - this.lift) * Math.min(1, dt * 4);
    // A stagger back from where it swung.
    if (this.stateTime < 0.5) {
      const back = this.heading + Math.PI, step = dt * 2.2 * (1 - this.stateTime / 0.5);
      this.x += Math.sin(back) * step; this.z += Math.cos(back) * step;
    }
    if (this.stateTime < SNUFFER.reel) return;
    this.feedback.snufferCall('smoke', this.x, this.z);
    this.releaseClingers();
    this.enter('recover');
  }

  // ---- The fire ----

  /** Smoky, low and over the Hallow-fire: the flames take its smoke. */
  private crossesFire(): boolean {
    if (this.smoke < 0.5 || this.lift > SNUFFER.fireHeight) return false;
    const dx = this.x - this.fireX, dz = this.z - this.fireZ;
    if (dx * dx + dz * dz > SNUFFER.fire.radius * SNUFFER.fire.radius) return false;
    this.enter('scorched');
    this.feedback.snufferCall('scorched', this.x, this.z);
    return true;
  }

  /** Writhing in the fire as its smoke burns away; it staggers out to the fire's edge, the way it came in. */
  private stepScorched(dt: number): void {
    const fire = SNUFFER.fire, u = Math.min(1, this.stateTime / fire.scorch);
    this.smoke = Math.max(0, 1 - u * 1.2);
    this.armOut = Math.max(0, this.armOut - dt * 2);
    let dx = this.x - this.fireX, dz = this.z - this.fireZ;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < 0.01) { dx = -Math.sin(this.heading); dz = -Math.cos(this.heading); } else { dx /= distance; dz /= distance; }
    const edge = fire.radius + fire.out;
    if (distance < edge) {
      const step = Math.min(edge - distance, dt * 2.6);
      this.x += dx * step; this.z += dz * step;
    }
    this.heading = turnToward(this.heading, Math.atan2(this.fireX - this.x, this.fireZ - this.z), dt * 3);
    this.lift += (SNUFFER.slump * 0.5 - this.lift) * Math.min(1, dt * 3);
    if (u < 1) return;
    this.smoke = 0;
    this.exposedFor = SNUFFER.exposed[this.phase];
    this.toppledOnce = false;
    this.enter('exposed');
    this.feedback.snufferCall('exposed', this.x, this.z);
  }

  /** Slumped at the fire's edge, bare straw: the crew's moment. Then its smoke gathers again and it flies off. */
  private stepExposed(dt: number): void {
    this.lift += (SNUFFER.slump - this.lift) * Math.min(1, dt * 3);
    this.heading = turnToward(this.heading, Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), dt * 0.8);
    if (this.stateTime < this.exposedFor) return;
    this.feedback.snufferCall('smoke', this.x, this.z);
    this.releaseClingers();
    this.retreat();
  }

  /** It has knocked the Keeper flat once too often: it gloats, laughing, its smoke forgotten. Bare, for a moment. */
  private gloat(): void {
    this.mercy = 0; this.toppledOnce = false; this.armOut = 0;
    this.enter('gloat');
    this.feedback.snufferCall('gloat', this.x, this.z);
  }

  /** Crowing over its blow, risen a little, turned to the Keeper and laughing: then its smoke gathers and it flies off. */
  private stepGloat(dt: number): void {
    this.smoke = Math.max(0, this.smoke - dt * 4);
    this.lift += (SNUFFER.hover + 0.25 - this.lift) * Math.min(1, dt * 3);
    this.heading = turnToward(this.heading, Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), dt * 2);
    if (this.stateTime < SNUFFER.gloat) return;
    this.feedback.snufferCall('smoke', this.x, this.z);
    this.releaseClingers();
    this.retreat();
  }

  /**
   * Swarmed: over onto its back it goes, and every lit Wick near enough leaps on of its own accord, the nearest first
   * (the crew piles on). Then it heaves itself up, throwing them all off (still lit), and makes off in its smoke.
   */
  private topple(): void {
    this.toppledOnce = true;
    this.armOut = 0;
    // It goes over sideways to the Keeper (so its whole length is seen, and the crew can swarm all along it), on the side
    // away from the flames: it turns as it falls, to lie back that way.
    const toKeeper = Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), fx = this.fireX - this.x, fz = this.fireZ - this.z;
    const left = toKeeper + Math.PI / 2, backX = -Math.sin(left), backZ = -Math.cos(left);
    this.fallHeading = backX * fx + backZ * fz > 0 ? toKeeper - Math.PI / 2 : left;
    this.fall.begin(this.lift + SNUFFER.topple.hinge * SNUFFER.scale); this.thumped = false;
    this.enter('toppled');
    this.feedback.snufferCall('topple', this.x, this.z);
    const topple = SNUFFER.topple, room = topple.holds - this.clingers, rally: Wick[] = [];
    for (const wick of this.crew.wicks) {
      if (!wick.lit || wick.puppet || (wick.state !== 'follow' && wick.state !== 'idle')) continue;
      if ((wick.x - this.x) ** 2 + (wick.z - this.z) ** 2 < topple.rally * topple.rally) rally.push(wick);
    }
    rally.sort((a, b) => ((a.x - this.x) ** 2 + (a.z - this.z) ** 2) - ((b.x - this.x) ** 2 + (b.z - this.z) ** 2) || a.id - b.id);
    const sin = Math.sin(this.fallHeading), cos = Math.cos(this.fallHeading);
    for (let i = 0; i < Math.min(room, rally.length); i++) {
      // Onto its body as it will lie (along `fallHeading`, its hem about 2.5 m ahead of its middle, its head 3.5 m
      // behind), a beat apart.
      const wick = rally[i], back = -1.6 + ((i * 0.618) % 1) * 4.2, across = (wick.seed - 0.5) * 1.2;
      const flight = 0.5 + i * 0.07, drift = ToppleFall.slideAt(flight);
      this.crew.leap(wick, this.x - sin * (back + drift) + cos * across, this.z - cos * (back + drift) - sin * across, flight);
    }
  }

  /** Over and down onto the ground, bouncing and sliding back (`ToppleFall`), then up into the air and shaking the crew off. */
  private stepToppled(dt: number): void {
    const topple = SNUFFER.topple, fall = this.fall, slid = fall.slid;
    this.smoke = 0;
    this.heading = turnToward(this.heading, this.fallHeading, dt * 3.2);
    const getting = fall.getting;
    // Its first hard blow against the ground is the thump (its ends may slap down a moment before); the rest bounces.
    if (fall.step(dt) && fall.impact > 1.6) {
      const thump = !this.thumped && fall.impact > 4;
      if (thump) this.thumped = true;
      this.feedback.snufferCall(thump ? 'thump' : 'bounce', this.bodyX, this.bodyZ);
    }
    // Up off the ground and into the air with a rush.
    if (fall.getting && !getting) this.feedback.snufferCall('getUp', this.x, this.z);
    this.lift = fall.height - topple.hinge * SNUFFER.scale;
    const drift = fall.slid - slid;
    this.x -= Math.sin(this.fallHeading) * drift; this.z -= Math.cos(this.fallHeading) * drift;
    if (this.stateTime < topple.time) return;
    this.slam();
    this.retreat();
  }

  private regrowSmoke(dt: number): void { this.smoke = Math.min(1, this.smoke + dt * 0.8); }

  // ---- Burning ----

  /**
   * Every Wick clinging to its bare straw burns it, a little more as each catches hold, and all of it the harder the
   * bigger the crew (`Crew.might`); it shakes some off now and then.
   */
  private burnFromClingers(dt: number): void {
    let clingers = 0;
    const might = this.crew.might;
    for (const wick of this.crew.wicks) if (wick.state === 'cling') clingers++;
    if (clingers > this.clingers && this.exposed) { this.straw -= (clingers - this.clingers) * SNUFFER.clingBurn * might; this.hits += clingers - this.clingers; }
    this.clingers = clingers;
    const toppled = this.toppled;
    this.burning += ((this.exposed ? Math.min(1, clingers / 4) : this.state === 'scorched' ? 0.6 : this.state === 'blaze' ? 1 : 0) - this.burning) * Math.min(1, dt * 3);
    if (!this.exposed) return;
    this.straw -= Math.min(clingers, toppled ? SNUFFER.topple.burners : SNUFFER.burners) * SNUFFER.burnPerWick * might * dt;
    if (this.checkThresholds()) return;
    // Swarmed while bare: over it goes.
    if (!toppled && !this.toppledOnce && clingers >= SNUFFER.topple.crowd[this.phase]) { this.topple(); return; }
    if (toppled) return;
    // Clung to long enough, it shudders, then slams them all off.
    if (this.thrash >= 0) {
      this.thrash -= dt; this.shake = 1;
      if (this.thrash < 0) this.slam();
      return;
    }
    const slam = SNUFFER.slam;
    this.slamClock = clingers >= slam.crowd[this.phase] ? this.slamClock + dt : Math.max(0, this.slamClock - dt * 0.5);
    if (this.slamClock < slam.after[this.phase]) return;
    this.slamClock = 0; this.thrash = slam.windup;
    this.feedback.snufferCall('shake', this.x, this.z);
  }

  /** It throws every Wick off it (still lit: they run back to be thrown again); the blast knocks down a Keeper too close. */
  private slam(): void {
    this.thrash = -1; this.slamClock = 0; this.slams++;
    for (const wick of this.crew.wicks) if (wick.state === 'cling') this.fling(wick, 2.4);
    this.feedback.snufferCall('slam', this.bodyX, this.bodyZ);
    const keeper = this.keeper, reach = SNUFFER.slam.reach;
    if ((keeper.x - this.bodyX) ** 2 + (keeper.z - this.bodyZ) ** 2 < reach * reach) this.blow(this.bodyX, this.bodyZ, KEEPER.blows.snufferSlam);
  }

  /** A third of its straw gone: its coat catches. The last third: it is beaten. True when it did either. */
  private checkThresholds(): boolean {
    if (this.straw <= 0) { this.defeat(); return true; }
    const per = SNUFFER.straw / SNUFFER.phases, next = SNUFFER.straw - per * (this.phase + 1);
    if (this.straw > next) return false;
    this.straw = next;
    this.phase = Math.min(SNUFFER.phases - 1, this.phase + 1);
    this.releaseClingers();
    this.feedback.snufferCall('blaze', this.x, this.z);
    this.hushTimer = SNUFFER.hush.every[this.phase] || 0;
    this.drawTimer = SNUFFER.draw.every[this.phase];
    this.armOut = 0;
    this.enter('blaze');
    return true;
  }

  private defeat(): void {
    this.straw = 0;
    this.releaseClingers();
    this.enter('defeated');
    this.feedback.snufferCall('defeated', this.x, this.z);
  }

  /** Beaten: it reels back into the heart of the Hallow-fire (where the finale finds it burning). */
  private stepDefeated(dt: number): void {
    const u = Math.min(1, this.stateTime / SNUFFER.fall);
    this.x += (this.fireX - this.x) * Math.min(1, dt * 1.3);
    this.z += (this.fireZ - 4.2 - this.z) * Math.min(1, dt * 1.3);
    this.lift = SNUFFER.hover + Math.sin(u * Math.PI) * 1.4;
    this.armOut = Math.max(0, this.armOut - dt * 2);
    this.heading = turnToward(this.heading, Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), dt * 2);
  }

  // ---- Swooping ----

  /** It rises, and its shadow falls on the Keeper (it follows them until just before it dives). */
  private rise(): void {
    this.markX = this.keeper.x; this.markZ = this.keeper.z;
    this.constrainMark();
    this.enter('rise');
    this.feedback.snufferCall('rise', this.markX, this.markZ);
  }

  private stepRise(dt: number): void {
    const swoop = SNUFFER.swoop, keeper = this.keeper;
    this.lift += (swoop.height - this.lift) * Math.min(1, dt * 2.5);
    if (this.stateTime < swoop.rise - swoop.lock) {
      this.markX += (keeper.x - this.markX) * Math.min(1, dt * 3.5); this.markZ += (keeper.z - this.markZ) * Math.min(1, dt * 3.5);
    }
    this.constrainMark();
    this.heading = turnToward(this.heading, Math.atan2(this.markX - this.x, this.markZ - this.z), dt * 4);
    this.armOut = Math.max(0, this.armOut - dt * 3);
    this.regrowSmoke(dt);
    if (this.stateTime < swoop.rise) return;
    this.diveFromX = this.x; this.diveFromZ = this.z;
    this.enter('dive');
    this.feedback.snufferCall('dive', this.x, this.z);
  }

  /** Down at the mark; over the fire on the way, smoky, it crashes into the flames instead. */
  private stepDive(dt: number): void {
    const dx = this.markX - this.x, dz = this.markZ - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    const total = Math.max(0.5, Math.hypot(this.markX - this.diveFromX, this.markZ - this.diveFromZ));
    const step = Math.min(distance, SNUFFER.swoop.speed * dt);
    if (distance > 0.01) { this.x += dx / distance * step; this.z += dz / distance * step; this.heading = Math.atan2(dx, dz); }
    // High until the last stretch, then down onto the mark (so only a fire close before the mark can catch its smoke).
    const left = Math.max(0, distance - step) / total, high = Math.min(1, left / 0.45);
    this.lift = SNUFFER.swoop.height * high * high * (3 - 2 * high);
    if (this.crossesFire()) return;
    if (distance - step > 0.05) {
      // A changed constraint must never strand the fight in a shielded dive. Recover without a remote impact.
      if (this.stateTime > SNUFFER.arena * 2 / SNUFFER.swoop.speed + 1) { this.lift = 0; this.reel(); }
      return;
    }
    this.landOnMark();
  }

  /** It crashes down on its mark: the Keeper under it is knocked flat; Wicks standing there are bowled aside, still lit. */
  private landOnMark(): void {
    const radius = SNUFFER.swoop.radius, keeper = this.keeper;
    const blow = (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2 < radius * radius ? this.blow(this.x, this.z, KEEPER.blows.snufferDive) : 'missed';
    for (const wick of this.crew.wicks) {
      if (!wick.lit || wick.puppet || (wick.state !== 'follow' && wick.state !== 'idle')) continue;
      if ((wick.x - this.x) ** 2 + (wick.z - this.z) ** 2 < radius * radius) this.bowl(wick);
    }
    this.feedback.snufferCall('land', this.x, this.z);
    if (blow === 'rolled' || (blow === 'missed' && this.rolledNear(radius * 2.2))) { this.reel(); return; }
    this.enter('land');
  }

  // ---- Drawing the light ----

  /** Its draw comes due (its clock in `countDown`) with enough of the crew in its sight: it rears back toward them. */
  private drawDue(): boolean {
    // (Never on the heels of a blow that landed: the crew it scattered lay dizzy in its line, and a knockdown and a draw
    // together cost a dozen Wicks in three seconds. Oct 15 2026 review.)
    if (this.drawTimer > 0 || this.sinceStruck < SNUFFER.breather) return false;
    if (!this.drawAim(this.heading, Math.PI) || this.aim.count < SNUFFER.draw.need) { this.drawTimer = 1.2; return false; }
    this.drawTimer = SNUFFER.draw.every[this.phase];
    this.drawHeading = this.aim.heading;
    this.gulped = 0;
    this.enter('drawWindup');
    this.feedback.snufferCall('drawWindup', this.x, this.z);
    return true;
  }

  /** Its aim is fixed now (the last moment of its draw's wind-up): get out of its sight. */
  get drawLocked(): boolean { return this.state === 'draw' || (this.state === 'drawWindup' && this.stateTime >= SNUFFER.draw.windup[this.phase] - SNUFFER.draw.lock); }

  /** Rearing back, gaping toward the crew, its aim following them until it is fixed for the last moment. */
  private stepDrawWindup(dt: number): void {
    const draw = SNUFFER.draw, windup = draw.windup[this.phase];
    this.lift += (SNUFFER.hover + 0.6 - this.lift) * Math.min(1, dt * 2.5);
    this.armOut = Math.max(0, this.armOut - dt * 3);
    if (!this.drawLocked && this.drawAim(this.drawHeading, draw.cone * 2.2)) this.drawHeading = turnToward(this.drawHeading, this.aim.heading, dt * 2.4);
    this.heading = turnToward(this.heading, this.drawHeading, dt * 5);
    if (this.stateTime < windup) return;
    this.heading = this.drawHeading;
    this.enter('draw');
    this.feedback.snufferCall('draw', this.x, this.z);
  }

  /**
   * The draw: every lit Wick in its cone that it can see loses its footing (`Wick.gripped`) and is dragged toward it,
   * harder at the heart of its cone and as the draw ramps up, its flame drawn out toward the maw (`Wick.drawn`); one
   * whose light is drawn out, or dragged in under it, is torn off its feet and sucked up whole into its maw
   * (`Crew.swallow`: lost for good, the crew is the Keeper's life), at most `most` a draw and never the last `mercy` lit
   * in the fight, each healing its straw a little. Out of its cone in time, a Wick's light comes back.
   */
  private stepDraw(dt: number): void {
    const draw = SNUFFER.draw, crew = this.crew, spot = this.position;
    this.lift += (SNUFFER.hover + 0.6 - this.lift) * Math.min(1, dt * 2.5);
    this.heading = this.drawHeading;
    this.shake = Math.max(this.shake, 0.25);
    const ramp = smoothstep(0, draw.ramp, this.stateTime), mawHeight = this.maw(this.mawAt);
    for (const wick of crew.wicks) {
      if (!this.drawable(wick)) continue;
      const k = this.inCone(wick, this.drawHeading) * ramp;
      if (k <= 0 || !this.inSight(wick.x, wick.z)) continue;
      // (What its light gets back each step, `Crew.stepFlame`, is taken first.)
      wick.drawn = Math.min(1, wick.drawn + (draw.rate * k + draw.recover) * dt);
      wick.gripped = Math.max(wick.gripped, draw.grip * k);
      const dx = this.x - wick.x, dz = this.z - wick.z, distance = Math.sqrt(dx * dx + dz * dz);
      if (distance > draw.gulp) {
        const step = Math.min(distance - draw.gulp * 0.9, draw.pull * k * dt) / distance;
        spot.x = wick.x + dx * step; spot.z = wick.z + dz * step;
        this.map.resolveCircle(spot, CREW.radius);
        wick.x = spot.x; wick.z = spot.z;
        if (wick.drawn < 1) continue;
      }
      // Torn off its feet: up into its maw, whole (its maw full, or the crew down to its last few, it is left gasping).
      if (this.gulped >= draw.most[this.phase] || crew.litInFight <= draw.mercy) continue;
      this.gulped++;
      crew.swallow(wick, this.mawAt.x, this.mawAt.z, mawHeight, draw.swallow[0] + distance * draw.swallow[1]);
      this.feedback.snufferCall('swallow', wick.x, wick.z);
      const per = SNUFFER.straw / SNUFFER.phases;
      this.straw = Math.min(SNUFFER.straw - per * this.phase, this.straw + draw.heal);
    }
    if (this.stateTime < draw.time) return;
    this.enter('recover');
  }

  /** Where its maw is on the ground plan (`out`), and how high over the ground under it (`SNUFFER.draw.maw`). */
  maw(out: { x: number; z: number }): number {
    const maw = SNUFFER.draw.maw, scale = SNUFFER.scale;
    out.x = this.x + Math.sin(this.heading) * maw.ahead * scale; out.z = this.z + Math.cos(this.heading) * maw.ahead * scale;
    return this.lift + maw.up * scale;
  }
  private readonly mawAt = { x: 0, z: 0 };

  /** Choked on a flame thrown into its maw as it drew: it reels, coughing, bare. */
  private choke(): void {
    this.toppledOnce = false; this.armOut = 0; this.smoke = 0;
    this.enter('reeling');
    this.feedback.snufferCall('choke', this.x, this.z);
  }

  /**
   * Where the most of the crew stands in its sight within `spread` of `around`: `aim.heading` toward them, and how many
   * lit Wicks are in its cone that way (`aim.count`). False when it sees none.
   */
  private drawAim(around: number, spread: number): boolean {
    let sx = 0, sz = 0, seen = 0;
    for (const wick of this.crew.wicks) {
      if (!this.drawable(wick)) continue;
      const dx = wick.x - this.x, dz = wick.z - this.z;
      if (Math.abs(angleDelta(around, Math.atan2(dx, dz))) > spread || !this.inSight(wick.x, wick.z)) continue;
      sx += dx; sz += dz; seen++;
    }
    this.aim.count = 0;
    if (!seen) return false;
    const heading = Math.atan2(sx, sz);
    for (const wick of this.crew.wicks) if (this.drawable(wick) && this.inCone(wick, heading) > 0 && this.inSight(wick.x, wick.z)) this.aim.count++;
    this.aim.heading = heading;
    return true;
  }

  /** A lit Wick of the fight's on its own feet within its draw's reach. */
  private drawable(wick: Wick): boolean {
    if (!wick.lit || wick.puppet || wick.state === 'flight' || wick.state === 'hatch' || wick.state === 'cling') return false;
    return (wick.x - this.x) ** 2 + (wick.z - this.z) ** 2 < SNUFFER.draw.range * SNUFFER.draw.range;
  }

  /** How hard its draw along `heading` takes a Wick (0 outside its cone or reach, 1 at its heart close by). */
  private inCone(wick: Wick, heading: number): number {
    const draw = SNUFFER.draw, dx = wick.x - this.x, dz = wick.z - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (distance > draw.range) return 0;
    const off = Math.abs(angleDelta(heading, Math.atan2(dx, dz)));
    return off > draw.cone ? 0 : Math.sqrt(1 - off / draw.cone) * (1 - 0.5 * distance / draw.range);
  }

  /** Can it see (x, z) from where it floats: nothing tall between, nor the Hallow-fire, nor the Keeper standing in the way? */
  private inSight(x: number, z: number): boolean {
    if (segmentNear(this.x, this.z, x, z, this.fireX, this.fireZ, SNUFFER.fire.radius * 0.6)) return false;
    const keeper = this.keeper, toKeeper = (keeper.x - this.x) ** 2 + (keeper.z - this.z) ** 2, toWick = (x - this.x) ** 2 + (z - this.z) ** 2;
    if (toKeeper < toWick && segmentNear(this.x, this.z, x, z, keeper.x, keeper.z, 0.6)) return false;
    return this.map.lineClear(this.x, this.z, x, z, 0.1, false);
  }

  // ---- Hushing ----

  /** From phase two, now and then (its clock runs in `countDown`): a finger to its lips. True when it started one. */
  private hushDue(): boolean {
    if (this.phase < SNUFFER.hush.from || this.hushTimer > 0 || this.sinceStruck < SNUFFER.breather) return false;
    this.hushTimer = SNUFFER.hush.every[this.phase];
    this.hushEcho = false; this.hushStruck = false;
    this.enter('hushWindup');
    this.feedback.snufferCall('hushWindup', this.x, this.z);
    return true;
  }

  private stepHushWindup(dt: number): void {
    this.lift += (SNUFFER.hover + 0.4 - this.lift) * Math.min(1, dt * 2);
    this.heading = turnToward(this.heading, Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), dt * 3);
    const windup = this.hushEcho ? SNUFFER.hush.windup * 0.45 : SNUFFER.hush.windup;
    if (this.stateTime < windup) return;
    this.hushX = this.x; this.hushZ = this.z; this.hushRadius = 0; this.hushPrev = -1; this.hushPassed = false;
    this.enter('hush');
    this.feedback.snufferCall('hush', this.x, this.z);
  }

  /**
   * The hush rolls out: as it passes the Keeper it knocks them flat; rolled through as it comes, it reels at once. The
   * ring passes them when it crosses where they are now or were last step (a Keeper running or rolling at it is not
   * skipped over). In the last third a second ring follows the first after a quick second wind-up.
   */
  private stepHush(dt: number): void {
    const hush = SNUFFER.hush, from = this.hushRadius, to = Math.min(hush.reach, from + hush.speed * dt), keeper = this.keeper;
    this.hushRadius = to;
    const d = Math.sqrt((keeper.x - this.hushX) ** 2 + (keeper.z - this.hushZ) ** 2), prev = this.hushPrev < 0 ? d : this.hushPrev;
    this.hushPrev = d;
    if (!this.hushPassed && Math.max(d, prev) >= from && Math.min(d, prev) < to) {
      this.hushPassed = true;
      const blow = this.blow(this.hushX, this.hushZ, KEEPER.blows.snufferHush);
      if (blow === 'rolled') { this.hushRadius = -1; this.reel(); return; }
      if (blow === 'struck') this.hushStruck = true;
    }
    // (Not after a first ring that knocked the Keeper flat: the second reached them just as they were back up, twice the
    // Wicks for one mistake. Oct 15 2026 review.)
    const echoReady = this.phase >= SNUFFER.phases - 1 && !this.hushEcho && !this.hushStruck && (to >= hush.reach * 0.65 || (this.hushPassed && to >= d + 2.8));
    if (echoReady) {
      // Again, from where it floats now: the last third hushes twice with a brief second pulse wind-up.
      this.hushEcho = true; this.hushRadius = -1;
      this.enter('hushWindup');
      this.feedback.snufferCall('hushWindup', this.x, this.z);
      return;
    }
    if (to < hush.reach) return;
    this.hushRadius = -1;
    this.listen();
  }

  // ---- Moving off ----

  /** Off to a spot away from the fire and the Keeper, its smoke gathering round it as it goes. */
  private retreat(): void {
    const keeper = this.keeper, away = Math.atan2(this.fireX - keeper.x, this.fireZ - keeper.z);
    const angle = away + (this.random.next() - 0.5) * 2.2, retreat = SNUFFER.retreat;
    const radius = retreat.near + this.random.next() * (retreat.far - retreat.near);
    this.retreatX = this.fireX + Math.sin(angle) * radius; this.retreatZ = this.fireZ + Math.cos(angle) * radius;
    this.enter('retreat');
  }

  private stepRetreat(dt: number): void {
    const dx = this.retreatX - this.x, dz = this.retreatZ - this.z, distance = Math.sqrt(dx * dx + dz * dz);
    const step = Math.min(distance, SNUFFER.retreat.speed * dt);
    // Withdraw like a watching spirit: glide away while keeping the Keeper in front of its face and hands.
    if (distance > 0.01) { this.x += dx / distance * step; this.z += dz / distance * step; }
    this.heading = turnToward(this.heading, Math.atan2(this.keeper.x - this.x, this.keeper.z - this.z), dt * 4);
    this.lift += (SNUFFER.hover + 0.9 - this.lift) * Math.min(1, dt * 2);
    this.armOut = Math.max(0, this.armOut - dt * 3);
    this.regrowSmoke(dt);
    if (distance - step < 0.1 || this.stateTime > 4) { this.listen(); this.patience *= SNUFFER.retreat.patience; }
  }

  private listen(): void {
    if (this.phase >= SNUFFER.wary.from && this.mercy >= SNUFFER.wary.mercy) { this.gloat(); return; }
    this.patience = SNUFFER.patience[this.phase];
    this.enter('listen');
  }

  private enter(state: SnufferState): void {
    this.state = state; this.stateTime = 0; this.called = false; this.thrash = -1; this.slamClock = 0; this.tuned = false;
    if (state === 'exposed' || state === 'snagged' || state === 'reeling' || state === 'toppled') this.mercy = 0;
    // (Its time lurching to the tune counts across every stop and start of it, until it strikes: no stalling it by
    // tapping the box.)
    if (state !== 'listen' && state !== 'lurch') this.lurched = 0;
  }

  /** Telegraph and impact share a reachable destination inside the same arena constraint. */
  private constrainMark(): void {
    const dx = this.markX - this.fireX, dz = this.markZ - this.fireZ, distance = Math.hypot(dx, dz);
    const radius = SNUFFER.arena - 0.1;
    if (distance <= radius) return;
    this.markX = this.fireX + dx / distance * radius; this.markZ = this.fireZ + dz / distance * radius;
  }

  /** It never leaves the Hollow: within `arena` metres of the fire. */
  private keepInArena(): void {
    const dx = this.x - this.fireX, dz = this.z - this.fireZ, distance = Math.sqrt(dx * dx + dz * dz), arena = SNUFFER.arena;
    if (distance <= arena) return;
    this.x = this.fireX + dx / distance * arena; this.z = this.fireZ + dz / distance * arena;
  }

  // ---- What the crew sees of it (`ClingTarget`) ----

  /** Only bare straw can be held: a Wick landing within its body's reach while it is bare grabs its coat. */
  legNear(x: number, z: number): number {
    // (Shuddering before a slam, its coat whips: nothing catches hold.)
    if (!this.exposed || this.thrash >= 0 || this.clingers >= (this.toppled ? SNUFFER.topple.holds : SNUFFER.holds)) return -1;
    if (this.toppled) {
      // Anywhere along it as it lies: from its hem to its hat.
      const sin = Math.sin(this.heading), cos = Math.cos(this.heading), back = -((x - this.x) * sin + (z - this.z) * cos), across = (x - this.x) * cos - (z - this.z) * sin;
      const from = this.lying(0), to = this.lying(1);
      if (back < from - 0.8 || back > to + 0.8 || Math.abs(across) > 1.5) return -1;
      return Math.max(0, Math.min(HOLDS - 1, Math.floor((back - from) / Math.max(0.5, to - from) * HOLDS)));
    }
    const dx = x - this.x, dz = z - this.z;
    if (dx * dx + dz * dz > SNUFFER.body * SNUFFER.body) return -1;
    const around = Math.atan2(dx, dz) - this.heading;
    return ((Math.round(around / (Math.PI * 2) * HOLDS) % HOLDS) + HOLDS) % HOLDS;
  }

  /**
   * A clinging Wick: on the coat's hem at its hold, climbing toward the shoulders (`climb` 0..1); toppled, spread along
   * its body where it lies on its back (it rides it down as it falls).
   */
  clingPoint(leg: number, climb: number, seed: number, out: { x: number; z: number; y: number }): void {
    const s = SNUFFER.scale, k = Math.min(1, climb / GLOAM.climb.back), sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    const angle = this.heading + (leg / HOLDS) * Math.PI * 2 + (seed - 0.5) * 0.5, radius = (0.38 - k * 0.1) * s;
    const ground = this.map.ground(this.x, this.z);
    let x = this.x + Math.sin(angle) * radius, z = this.z + Math.cos(angle) * radius;
    let y = ground + this.lift + (0.35 + k * 1.75 + seed * 0.12) * s;
    const tipped = this.tipped;
    if (this.toppled) {
      // Crawl from the upright hold onto its front continuously, then ride the body's pitch AND bank.
      const topple = SNUFFER.topple, u = Math.min(0.85, (leg + seed) / HOLDS * 0.75 + k * 0.15), a = (u * 2.95 - 1.2) * s;
      const blend = smoothstep(0, 0.8, this.fallen), localAngle = angle - this.heading;
      const side = Math.sin(localAngle) * radius, front = Math.cos(localAngle) * radius;
      const up = y - ground - this.lift - topple.hinge * s;
      const across = side + ((seed - 0.5) * 0.5 * s - side) * blend;
      let along = up + (a - up) * blend, depth = front + (topple.thick * s - front) * blend;
      // Above its chest the body arches back further (the spine's bend, about the chest joint).
      const pivot = SNUFFER.spine.chest * s, above = along - pivot;
      if (above > 0) {
        const arch = this.arch, ca = Math.cos(arch), sa = Math.sin(arch);
        along = pivot + above * ca + depth * sa; depth = depth * ca - above * sa;
      }
      const bank = this.bank, c = Math.cos(bank), b = Math.sin(bank);
      const rx = across * c - along * b, ry = across * b + along * c;
      const rz = -ry * Math.sin(tipped) + depth * Math.cos(tipped);
      x = this.x + cos * rx + sin * rz; z = this.z - sin * rx + cos * rz;
      y = ground + this.lift + topple.hinge * s + ry * Math.cos(tipped) + depth * Math.sin(tipped);
    }
    out.x = x; out.z = z;
    out.y = Math.max(this.map.ground(out.x, out.z), y);
  }

  /** A throw aimed on it goes where it is (it hardly moves while it can be hurt). */
  lead(x: number, z: number, seconds: number, out: { x: number; z: number }): boolean {
    if (!this.present || this.state === 'defeated') return false;
    const reach = SNUFFER.body + 1.2 + this.lying(0.5), bx = this.bodyX, bz = this.bodyZ;
    if ((x - bx) ** 2 + (z - bz) ** 2 > reach * reach) return false;
    // (Lying, a throw goes where it was aimed along it.)
    if (this.toppled) { out.x = x; out.z = z; return true; }
    out.x = this.x + this.vx * seconds; out.z = this.z + this.vz * seconds;
    return true;
  }

  /** Wrapped in smoke: a Wick landing on it bounces off (still lit). */
  repel(x: number, z: number): boolean {
    // A Wick thrown into its gaping maw as it draws: it chokes on the flame (coughing the Wick back out), reeling bare.
    const gaping = this.state === 'draw' || (this.state === 'drawWindup' && this.stateTime > SNUFFER.draw.windup[this.phase] * 0.4);
    if (this.present && gaping && (x - this.x) ** 2 + (z - this.z) ** 2 < (SNUFFER.body + 0.6) ** 2) { this.choke(); return true; }
    if (!this.present || this.exposed || this.state === 'defeated' || this.smoke < 0.5) return false;
    const hit = (x - this.x) ** 2 + (z - this.z) ** 2 < SNUFFER.body * SNUFFER.body;
    if (hit) this.feedback.snufferCall('fizzle', x, z);
    return hit;
  }

  /** Bowled aside by its landing: a tumble out of the ring, still lit (a follower runs back to the Keeper after). */
  private bowl(wick: Wick): void {
    const angle = Math.atan2(wick.x - this.x, wick.z - this.z), reach = SNUFFER.swoop.radius + 0.8 + this.random.next() * 1.2;
    this.position.x = this.x + Math.sin(angle) * reach; this.position.z = this.z + Math.cos(angle) * reach;
    this.map.resolveCircle(this.position, CREW.radius);
    this.crew.bowl(wick, this.position.x, this.position.z);
  }

  private releaseClingers(): void { for (const wick of this.crew.wicks) if (wick.state === 'cling') this.fling(wick); }

  /** Shaken off its coat (still lit): a hop away from it to the ground, then back to the Keeper to be thrown again. */
  private fling(wick: Wick, further = 0): void {
    const angle = Math.atan2(wick.x - this.x, wick.z - this.z) + (this.random.next() - 0.5) * 1.2, reach = 1.6 + further + this.random.next() * 1.6;
    this.position.x = this.x + Math.sin(angle) * (SNUFFER.body + reach); this.position.z = this.z + Math.cos(angle) * (SNUFFER.body + reach);
    this.map.resolveCircle(this.position, CREW.radius);
    this.crew.bowl(wick, this.position.x, this.position.z, true);
  }
}

/** Does the segment from (ax, az) to (bx, bz) pass within `reach` of (px, pz)? */
function segmentNear(ax: number, az: number, bx: number, bz: number, px: number, pz: number, reach: number): boolean {
  const vx = bx - ax, vz = bz - az, length = vx * vx + vz * vz;
  const u = length > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / length)) : 0;
  const cx = ax + vx * u - px, cz = az + vz * u - pz;
  return cx * cx + cz * cz < reach * reach;
}
