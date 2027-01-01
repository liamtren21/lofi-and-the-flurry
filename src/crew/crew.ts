import { CREW, GLOAM, KEEPER, LANTERNS, LIGHT, RALLY, SNUFFER } from '../config.js';
import { BOUNDS, type ForestMap } from '../world/forest-map.js';
import type { NavGrid } from '../nav/nav-grid.js';
import type { FlowField } from '../nav/flow-field.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Pumpkin, Pumpkins } from '../items/pumpkin.js';
import type { Lanterns } from '../items/lanterns.js';
import type { Feedback } from '../game/feedback.js';
import type { LightField } from '../light/light-field.js';
import type { Brambles } from '../items/brambles.js';
import { CrewJobs } from './crew-jobs.js';
import type { RallyWay } from './rally.js';
import { Wick } from './wick.js';
import { turnToward } from '../util/math.js';

/**
 * A Wick a hunter may take: lit, on its own legs, and left alone in the dark (never one following the Keeper, nor one
 * within `GLOAM.safe` of them: no foe takes a Wick that is with you; nor one answering the rally, `Rally`).
 */
export function stray(wick: Wick, keeper: { x: number; z: number }): boolean {
  if (wick.state==='fight'||!wick.lit || wick.puppet || wick.joinOnLanding || wick.rallying || wick.state === 'follow' || wick.state === 'flight' || wick.state === 'hatch' || wick.state === 'cling' || wick.state === 'ride') return false;
  return (wick.x - keeper.x) ** 2 + (wick.z - keeper.z) ** 2 >= GLOAM.safe * GLOAM.safe;
}

/**
 * Something a thrown Wick strikes where it lands (a spiderling, a nest, a silk-wrapped keepsake): true when it did; one
 * on the move says where it will be `seconds` from now when a throw is aimed on it (into `out`, true), and one in the
 * air (`aloft`: the crows) how high up (`out.lift`), the throw then ending up there and asking `hit` with that `lift`.
 */
export interface Strike {
  readonly aloft?: boolean;
  hit(x: number, z: number, lift?: number, actor?: Wick): boolean;
  lead?(x: number, z: number, seconds: number, out: { x: number; z: number; lift?: number }): boolean;
}

/** What the Gloam offers a thrown Wick: somewhere to cling. */
export interface ClingTarget {
  readonly present: boolean;
  /** Can a Wick landing at (x, z) reach a leg? Returns the leg index or -1. */
  legNear(x: number, z: number): number;
  /**
   * World position (absolute height) of a clinging Wick: on `leg` where it grabbed it, up it as it `climb`s (see
   * `GLOAM.climb`) and onto its back; `seed` (0..1) picks this Wick's own spot.
   */
  clingPoint(leg: number, climb: number, seed: number, out: { x: number; z: number; y: number }): void;
  /** A throw aimed on or near it: where it will be `seconds` from now (into `out`), or false when (x, z) is not on it. */
  lead?(x: number, z: number, seconds: number, out: { x: number; z: number }): boolean;
  /** A lit Wick came down at (x, z) without catching hold: near enough, it starts back from the flame. */
  scare?(x: number, z: number): void;
  /** A Wick landing at (x, z) bounces off it instead, still lit (the Snuffer's coat of smoke). */
  repel?(x: number, z: number): boolean;
}

export interface CrewContext {
  map: ForestMap;
  grid: NavGrid;
  toKeeper: FlowField;
  keeper: Keeper;
  pumpkins: Pumpkins;
  lanterns: Lanterns;
  brambles: Brambles;
  gloam: ClingTarget;
  /** What else a thrown Wick can strike where it lands (it hops back to the Keeper after). */
  strikes: Strike[];
  light: LightField;
  feedback: Feedback;
  /** Where Wicks fresh from Old Jack go to meet the Keeper (`Rally`; none: they wait at home). */
  rally?: RallyWay | null;
  /** The teacup ferry, where riders sit (null until the night world makes it). */
  teacup?: { seatPose(seat: number, out: { x: number; z: number; y: number }): void } | null;
  /**
   * A boss battle is on (`Crew.holdJobs`): a thrown Wick takes up no work where it lands (no lantern, thorns or
   * pumpkin), only the foe; one that misses hops back to the Keeper.
   */
  jobsHeld?: boolean;
}

const GOLDEN = 2.399963229728653;


/** How far inside a fight's arena (as `holdJobs` holds it, a metre past its thorns) a Wick scattered by a blow lands at most. */
const ARENA_INSIDE = 2.5;

/**
 * The crew: every Wick in the woods, stepped at a fixed rate. Wicks follow the Keeper in a loose blob behind them,
 * fly where they are thrown and pick their own job on landing (carry, kindle, cling, relight), and come running at
 * the music box's call. They will not wade into water; a throw that lands in it snuffs the Wick, which washes up on the shore.
 */

const ATTACK_RADIUS = [.84,1.02,1.32,1.22] as const;
export class Crew {
  readonly wicks: Wick[] = [];
  /** Followers in rank order, rebuilt every step. */
  readonly followers: Wick[] = [];
  /** This night: Wicks taken (by the Gloam or a crow, and held too long), and gone for good (left outside at midnight,
   * put out by a blow, or swallowed by the Snuffer's draw). */
  takenTonight = 0;
  lostTonight = 0;
  /** Off on the title: the crew stands about without joining the Keeper. */
  recruiting = true;
  /** A boss's arena while its fight holds the crew (`holdJobs`): its blows put out only Wicks inside it. */
  private arena: { x: number; z: number; radius: number } | null = null;
  private nextId = 0;
  private joinClock = 0;
  private clock = 0;
  private crowdHeading = Math.PI;
  private rearHeading = Math.PI;
  private running = 0;
  // Spatial hash, 1 m cells over the walkable rectangle.
  private readonly cell = 1;
  private readonly columns = Math.ceil(BOUNDS.maxX - BOUNDS.minX) + 2;
  private readonly rows = Math.ceil(BOUNDS.maxZ - BOUNDS.minZ) + 2;
  private readonly heads = new Int32Array(this.columns * this.rows);
  private next = new Int32Array(256);
  private readonly slot = { x: 0, z: 0 };
  private readonly seat = { x: 0, z: 0, y: 0 };
  private readonly direction = { x: 0, z: 0 };
  private readonly position = { x: 0, z: 0 };
  private readonly aim = { x: 0, z: 0, lift: 0 as number | undefined };
  /** Positions before `separate` pushed them (x, z pairs). */
  private before = new Float64Array(0);
  private readonly leg = { x: 0, z: 0, y: 0 };
  private readonly removed: Wick[] = [];

  private readonly jobs: CrewJobs;
  constructor(private readonly context: CrewContext) {
    this.jobs = new CrewJobs(context, (wick, x, z, dt) => this.walkTo(wick, x, z, CREW.speed, dt, false), wick => this.snuff(wick), wick=>{this.join(wick);wick.returningGift=true;});
  }

  /** Simulation seconds: stands still while the game is paused. */
  get time(): number { return this.clock; }

  /** What thrown Wicks may cling to (the Gloam, once it exists). */
  useClingTarget(target: ClingTarget): void { this.context.gloam = target; }
  /** Something more a thrown Wick can strike. */
  addStrike(target: Strike): void { this.context.strikes.push(target); }
  useTeacup(teacup: CrewContext['teacup']): void { this.context.teacup = teacup; }
  useRally(rally: RallyWay): void { this.context.rally = rally; }

  /** The teacup's riders: every Wick following within `radius` of (x, z) hops in to a seat, up to `seats`. */
  board(x: number, z: number, radius: number, seats: number): number {
    let riders = 0;
    // Boarding can happen on the same tick that the haulers return, before followers refreshes.
    const ready=this.wicks.filter(w=>!w.puppet&&!w.held&&(w.state==='follow'||w.state==='idle'||w.state==='fight'||(w.state==='flight'&&w.joinOnLanding)));
    const gap=(w:Wick)=>(w.x-x)**2+(w.z-z)**2;
    for (const wick of ready.sort((a,b)=>gap(a)-gap(b))) {
      if (riders >= seats) break;
      const dx = wick.x - x, dz = wick.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      wick.joinOnLanding=false;wick.setState('ride');
      wick.seat = riders; wick.fromX = wick.x; wick.fromZ = wick.z; wick.fromLift = wick.lift;
      // Nearest first, a beat apart.
      wick.stateTime = -Math.sqrt(dx * dx + dz * dz) * 0.05;
      riders++;
    }
    return riders;
  }

  /** Every rider hops out onto the bank round (x, z), fanned out away from the water (`awayX`, `awayZ`), and follows on. */
  alight(x: number, z: number, awayX: number, awayZ: number): void {
    const map = this.context.map, side = { x: awayZ, z: -awayX };
    let n = 0;
    for (const wick of this.wicks) {
      if (wick.state !== 'ride') continue;
      const row = Math.floor(n / 7), along = (n % 7 - 3) * 0.42 + (row % 2) * 0.21;
      this.position.x = x + awayX * (0.9 + row * 0.45) + side.x * along; this.position.z = z + awayZ * (0.9 + row * 0.45) + side.z * along;
      map.resolveCircle(this.position, CREW.radius);
      wick.hopTo(this.position.x, this.position.z, 0.5 + n * 0.012, 0.45, true);
      wick.seat = -1;
      n++;
    }
  }

  /** Wicks that still count as the crew (not taken or lost). */
  get size(): number { let count = 0; for (const wick of this.wicks) if (wick.state !== 'taken' && wick.state !== 'lost') count++; return count; }
  /** Captives still within a rescue window; they do not occupy a field slot. */
  get captives(): number { let count = 0; for (const wick of this.wicks) if (wick.held && wick.state === 'taken') count++; return count; }
  get lit(): number { let count = 0; for (const wick of this.wicks) if (wick.lit) count++; return count; }
  /** Lit Wicks of the crew itself, never a cutscene's puppets (the dawn's score: the credits leave sleepers on the sills). */
  get litCrew(): number { let count = 0; for (const wick of this.wicks) if (wick.lit && !wick.puppet) count++; return count; }

  spawn(x: number, z: number, state: Wick['state'] = 'idle'): Wick {
    const wick = new Wick(this.nextId++);
    wick.x = wick.px = x; wick.z = wick.pz = z; wick.heading = Math.PI;
    wick.setState(state);
    if (state === 'follow') wick.joinedAt = this.joinClock++;
    this.wicks.push(wick);
    return wick;
  }

  /** Normal play: step out beside the presents, alternating sides. Keep the
   * original arrival timer for recruitment, without borrowing the throw arc. */
  enterFromGifts(x:number,z:number,follow:boolean,side=this.nextId%2===0?-1:1):Wick {
    const lane=Math.floor(this.nextId/2)%3;
    const wick=this.spawn(x+side*1.64,z+4.04,'hatch');
    wick.joinOnLanding=follow;
    wick.rallying=!follow;
    wick.fromX=wick.x; wick.fromZ=wick.z;
    wick.fromLift=wick.lift=wick.plift=wick.apex=0;
    wick.toX=x+side*(1.1+lane*.57); wick.toZ=z+5.98+lane*.15;
    wick.heading=Math.atan2(wick.toX-wick.x,wick.toZ-wick.z);
    wick.flightDuration=CREW.hatchTime;
    this.context.feedback.hatched(wick);
    return wick;
  }

  clear(): void {
    this.nextId=0;
    // (Their pumpkins, lanterns and thorns let go of them too: a slot left holding a gone Wick is never free again.)
    for (const wick of this.wicks) this.jobs.leave(wick);
    this.rescueLeft=-1;this.aidClock=0;
    this.aimOrder='';
    this.wicks.length = 0; this.followers.length = 0; this.takenTonight = 0; this.lostTonight = 0;
    this.rearHeading = this.crowdHeading = this.context.keeper.heading;this.running=0;
  }

  /** Throw the follower nearest the Keeper toward (x, z). False when nobody is close enough to grab. */
  // Only free followers can rush. Jobs, captives and Kottar already flying are left alone.
  readyCount(): number {
    const k = this.context.keeper;
    return this.followers.filter(w => w.availableForOrder && Math.hypot(w.x-k.x,w.z-k.z)<3.2).length;
  }

  rush(x:number,z:number): number {
    const k=this.context.keeper, n=this.readyCount();
    if(n<3 || k.busy) return 0;
    const angle=Math.hypot(x-k.x,z-k.z)<.4 ? k.heading : Math.atan2(x-k.x,z-k.z);
    let sent=0;
    for(let i=0;i<n;i++){
      const offset=((i%5)-Math.min(n-1,4)/2)*.085;
      if(this.throwToward(k.x+Math.sin(angle+offset)*CREW.throwRange,k.z+Math.cos(angle+offset)*CREW.throwRange,1,true)) sent++;
    }
    return sent;
  }

  selected=-1;
  aimOrder='';
  nextThrow(all=false, excluded?: readonly Wick[], order=all?'':this.aimOrder):Wick|null {
    const keeper = this.context.keeper;
    let best: Wick | null = null, bestDistance = Infinity;
    for (const wick of this.followers) {
      if(!wick.availableForOrder||excluded?.includes(wick)||(!all&&this.selected>=0&&wick.role!==this.selected)) continue;
      const dx = wick.x - keeper.x, dz = wick.z - keeper.z, d = dx * dx + dz * dz;
      if (d >= 3.2 * 3.2) continue;
      // Manual selection always wins. Distance breaks ties within a role.
      const preference=order.indexOf(String(wick.role));
      const score = order && this.selected < 0 ? d + 11 * (preference<0 ? order.length : preference) : d;
      if (score < bestDistance) { bestDistance = score; best = wick; }
    }
    return best;
  }

  nextCarrier(missing:number, excluded?:readonly Wick[]):Wick|null {
    // Save a strong carrier for a heavy parcel when only one point is missing.
    return this.nextThrow(false,excluded,missing>=2?'1':'0231');
  }

  /** An explicit gift order sends only the missing strength, counting helpers still in flight. */
  sendToGift(gift:Pumpkin, tell:(text:string)=>void):boolean {
    const {keeper,map}=this.context;
    if(!gift.available || gift.state==='carried'){tell('Already on the way to the tree');return false;}
    if(gift.locked){tell('Open the nearby gate first');return false;}
    if(this.context.jobsHeld || keeper.busy){tell('Finish the current action first');return false;}
    if(Math.hypot(gift.x-keeper.x,gift.z-keeper.z)>CREW.throwRange+gift.radius){
      tell('Move closer to the gift');return false;
    }
    if(map.throwReach(keeper.x,keeper.z,gift.x,gift.z,CREW.radius)<1){
      tell('Find a clear path to the gift');return false;
    }
    let strength=0, sent=0;
    for(const w of this.wicks){
      if((w.state==='flight' && w.giftTarget===gift.id)||(w.state==='carry' && w.pumpkin===gift.id))
        strength+=w.role===1?2:1;
    }
    while(strength<gift.required){
      const w=this.nextCarrier(gift.required-strength);
      if(!w || !this.launch(w,gift.x,gift.z,0,false,gift))break;
      strength+=w.role===1?2:1;
      sent++;
    }
    if(strength>=gift.required)tell('Kottar are taking the gift to the Village Tree');
    else if(this.selected>=0)tell('Press the selected role again for all Kottar');
    else tell('Gift strength '+strength+' / '+gift.required+' · Call more Kottar');
    return sent>0;
  }

  throwToward(x: number, z: number, snow=0, wave=false, order=''): boolean {
    const best=this.nextThrow(wave,undefined,order);
    if (!best) { this.context.feedback.noThrow(); return false; }
    return this.launch(best,x,z,snow,wave);
  }

  private launch(best:Wick,x:number,z:number,snow:number,wave:boolean,gift?:Pumpkin):boolean {
    const keeper=this.context.keeper;
    // Aimed at the Gloam, the throw goes where it will be when the Wick comes down (a charge covers metres in a throw).
    let toLift = 0;
    const gloam = this.context.gloam, flight = (tx: number, tz: number): number =>
      KEEPER.throwGrab + Math.max(0.3, Math.min(Math.hypot(tx - keeper.x, tz - keeper.z), CREW.throwRange) / CREW.throwSpeed);
    if (!gift && !wave && gloam.lead?.(x, z, flight(x, z), this.position)) {
      const firstX = this.position.x, firstZ = this.position.z;
      gloam.lead(x, z, flight(firstX, firstZ), this.position);
      x = this.position.x; z = this.position.z;
    } else if(!gift && !wave) {
      // (A skittering spiderling: where it will be; a crow in the air: where it will be, up there.)
      this.aim.lift = 0;
      for (const target of this.context.strikes) if (target.lead?.(x, z, flight(x, z), this.aim)) { x = this.aim.x; z = this.aim.z; toLift = this.aim.lift ?? 0; break; }
    }
    // (Too far for the arc to reach it up there: thrown along the ground that way.)
    if (toLift > 0 && (x - keeper.x) ** 2 + (z - keeper.z) ** 2 > CREW.throwRange * CREW.throwRange) toLift = 0;
    // Aimed at a pumpkin, a Wick comes down against it, not on top of it: beyond it when thrown past its middle,
    // else on the near side (it walks round to push from behind).
    const pumpkin = wave || toLift > 0 ? null : gift ?? this.context.pumpkins.under(x, z, 0.22);
    if (pumpkin) {
      const rim = pumpkin.radius + 0.22;
      let ox = x - pumpkin.x, oz = z - pumpkin.z;
      if (ox * ox + oz * oz < (pumpkin.radius * 0.3) ** 2) { ox = keeper.x - pumpkin.x; oz = keeper.z - pumpkin.z; }
      const length = Math.sqrt(ox * ox + oz * oz) || 1;
      x = pumpkin.x + ox / length * rim; z = pumpkin.z + oz / length * rim;
    }
    let dx = x - keeper.x, dz = z - keeper.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance > CREW.throwRange) { dx *= CREW.throwRange / distance; dz *= CREW.throwRange / distance; }
    // Never over thorns or the river: a Wick thrown at a wall comes down at its foot.
    const share = this.context.map.throwReach(keeper.x, keeper.z, keeper.x + dx, keeper.z + dz, CREW.radius);
    if (share < 1) { dx *= share; dz *= share; toLift = 0; }
    const reach = Math.min(distance, CREW.throwRange) * share;
    best.setState('flight');
    if(gift)best.giftTarget=gift.id;
    // Snatched up into the throwing hand (over the right shoulder) for a moment, then thrown from there.
    const hand = KEEPER.throwHand, heading = keeper.heading, cos = Math.cos(heading), sin = Math.sin(heading);
    best.grabX = best.x; best.grabZ = best.z;
    best.fromX = keeper.x + hand.side * cos + hand.ahead * sin; best.fromZ = keeper.z - hand.side * sin + hand.ahead * cos;
    best.fromLift = hand.height;
    best.stateTime = -KEEPER.throwGrab;
    best.toX = keeper.x + dx; best.toZ = keeper.z + dz;
    // (A throw at a crow ends up in the air at it: nothing on the ground to keep out of.)
    if (toLift <= 0) {
      this.position.x = best.toX; this.position.z = best.toZ;
      this.context.map.resolveCircle(this.position, CREW.radius);
      best.toX = this.position.x; best.toZ = this.position.z;
    }
    best.toLift = toLift;
    best.flightDuration = Math.max(0.3, reach / CREW.throwSpeed);
    best.apex = toLift > 0 ? 0.3 + reach * 0.04 : 0.55 + reach * 0.1;
    best.heading = Math.atan2(dx, dz);
    if(snow>0)best.snow=snow;
    if(snow>0 && !toLift){
      best.snow=snow;
      best.apex=.18;
      best.flightDuration=Math.max(.36,reach/12);
      if(wave){
        best.fromX=best.x;best.fromZ=best.z;best.fromLift=.12;
        best.stateTime=0;
        const fraction=this.context.map.throwReach(best.x,best.z,best.toX,best.toZ,CREW.radius);
        best.toX=best.x+(best.toX-best.x)*fraction;
        best.toZ=best.z+(best.toZ-best.z)*fraction;
      }
    }
    const sound=(!wave && !gift) || keeper.throwSwing<=0;
    keeper.throwSwing = 0.25;
    if(sound)this.context.feedback.thrown(best);
    return true;
  }

  /** The music box's call: every Wick that can hear it within `radius` of (x, z) drops what it is doing and follows. */
  warm(x:number,z:number,r:number){
    for(const w of this.wicks)if(w.state==='snuffed' && !w.puppet && Math.hypot(w.x-x,w.z-z)<r){
      w.relight=w.topple=0;this.join(w);this.context.feedback.relit(w);
    }
  }

  ring(x: number, z: number, radius: number): number {
    let joined = 0;
    for (const wick of this.wicks) {
      if (!wick.callable) continue;
      // In a boss battle a clinging Wick is doing the one job the fight asks of it (and the boss will fling it back,
      // still lit, when the opening closes): the music box gathers stray Wicks without pulling climbers off the boss.
      if (this.context.jobsHeld && wick.state === 'cling') continue;
      const dx = wick.x - x, dz = wick.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      this.join(wick);
      joined++;
    }
    return joined;
  }

  /**
   * The crew gathered round (x, z) at once (the Gloam's fight gathers them inside its thorns): `all` every lit Wick on its own feet or on a foe within `radius` of where the Keeper was (a fight), or
   * else only those following. Each stands in the crowd round the spot, following.
   */
  regroup(x: number, z: number, all = false, fromX = 0, fromZ = 0, radius = Infinity): number {
    let count = 0;
    for (const wick of this.wicks) {
      if (wick.puppet || !wick.lit || wick.held) continue;
      const near = (wick.x - fromX) ** 2 + (wick.z - fromZ) ** 2 < radius * radius;
      const comes = wick.state === 'follow' || (all && near && (wick.state === 'idle' || wick.state === 'cling' || wick.state === 'flight' || wick.state === 'hatch'));
      if (!comes) continue;
      const angle = count * GOLDEN, r = 0.9 + Math.sqrt(count + 1) * 0.42;
      this.position.x = x + Math.sin(angle) * r; this.position.z = z + Math.cos(angle) * r;
      this.context.map.resolveCircle(this.position, CREW.radius);
      this.jobs.leave(wick);
      wick.x = wick.px = this.position.x; wick.z = wick.pz = this.position.z; wick.lift = wick.plift = 0; wick.vx = wick.vz = 0;
      wick.leg = -1; wick.climb = wick.pclimb = 0; wick.dizzy = 0; wick.flung = false; wick.joinOnLanding = false;
      wick.setState('follow'); wick.joinedAt = this.joinClock++;
      count++;
    }
    return count;
  }

  /**
   * A boss battle begins (`held`) or ends: while it lasts thrown Wicks take up no work, and every Wick at work within
   * `radius` of (x, z) (a lantern, thorns, a pumpkin in the arena) leaves it and runs to the Keeper.
   */
  holdJobs(held: boolean, x = 0, z = 0, radius = 0): void {
    this.context.jobsHeld = held;
    this.arena = held ? { x, z, radius } : null;
    if (!held) return;
    for (const wick of this.wicks) {
      if (wick.state !== 'carry' && wick.state !== 'kindle' && wick.state !== 'clear') continue;
      if ((wick.x - x) ** 2 + (wick.z - z) ** 2 < radius * radius) this.join(wick);
    }
  }

  /**
   * Taken up: lifted toward (toX, toZ) `height` over the ground there. `held`: the taker keeps it (moving `liftTo…` each
   * step, `height` then a world height) until it is freed or forgotten; otherwise it is gone once lifted.
   */
  take(wick: Wick, toX: number, toZ: number, height: number, held = false): void {
    this.jobs.leave(wick);
    wick.setState('taken');
    wick.liftToX = toX; wick.liftToZ = toZ; wick.liftToHeight = height;
    wick.held = held;
    this.takenTonight++;
    this.context.feedback.taken(wick);
  }

  /**
   * A held Wick wins free: its flame flares up again and it hops from where it is held down to (x, z), and runs back
   * to the Keeper. It counts as the crew's again (not taken tonight).
   */
  free(wick: Wick, x: number, z: number): void {
    if (wick.state !== 'taken' || !wick.held) return;
    wick.held = false;
    this.position.x = x; this.position.z = z;
    this.context.map.resolveCircle(this.position, CREW.radius);
    wick.hopTo(this.position.x, this.position.z, 0.7, 0.6, true);
    this.takenTonight = Math.max(0, this.takenTonight - 1);
    this.context.feedback.freed(wick);
  }

  /**
   * A blow aimed at the Keeper from (fromX, fromZ), as hard as `cost` Wicks (`KEEPER.blows`). Rolling (or just up from a
   * fall) it passes through them: false. Else they are knocked flat, the `cost` lit Wicks nearest them go out for good
   * (the crew is the Keeper's life; in a fight only those in its arena), and every other Wick on its own legs round them tumbles away
   * from the blow, still lit, lands dizzy and runs back after a moment (`KEEPER.struck`).
   */
  strikeKeeper(fromX: number, fromZ: number, cost: number): boolean {
    const keeper = this.context.keeper, struck = KEEPER.struck;
    if (keeper.untouchable || keeper.down > 0 || keeper.aboard) { if (keeper.dodging) this.context.feedback.keeperDodged(keeper.x, keeper.z); return false; }
    keeper.knockDown(fromX, fromZ);
    const out = this.flameOut(cost);
    for (const wick of this.wicks) {
      if (wick.puppet || (wick.state !== 'follow' && wick.state !== 'idle')) continue;
      const dx = wick.x - keeper.x, dz = wick.z - keeper.z;
      if (dx * dx + dz * dz > struck.scatter * struck.scatter) continue;
      // Away from the blow, fanned out a little by each Wick's own seed.
      const angle = Math.atan2(wick.x - fromX, wick.z - fromZ) + (wick.seed - 0.5) * 1.6, reach = 1.4 + wick.seed * 1.8;
      this.position.x = wick.x + Math.sin(angle) * reach; this.position.z = wick.z + Math.cos(angle) * reach;
      this.keepInFight(this.position);
      this.context.map.resolveCircle(this.position, CREW.radius);
      this.jobs.leave(wick);
      wick.hopTo(this.position.x, this.position.z, 0.5 + wick.seed * 0.2, 0.55, true);
      wick.dizzy = struck.dizzy * (0.8 + wick.seed * 0.4);
    }
    this.context.feedback.keeperStruck(keeper.x, keeper.z, fromX, fromZ, out);
    return true;
  }

  /**
   * A blow's cost: the `count` lit Wicks nearest the Keeper go out for good (fading where they stand). How many did. In
   * a boss's fight only Wicks in its arena (those shut out by its thorns, waiting by Old Jack, are not in it).
   */
  private flameOut(count: number): number {
    const keeper = this.context.keeper;
    let out = 0;
    for (; out < count; out++) {
      let nearest: Wick | null = null, best = Infinity;
      for (const wick of this.wicks) {
        if (!wick.lit || wick.puppet || !this.inArena(wick)) continue;
        const d = (wick.x - keeper.x) ** 2 + (wick.z - keeper.z) ** 2;
        if (d < best) { best = d; nearest = wick; }
      }
      if (!nearest) break;
      this.jobs.leave(nearest);
      nearest.setState('lost');
      // (One after another, a beat apart.)
      nearest.stateTime = -out * 0.12;
    }
    this.lostTonight += out;
    return out;
  }

  /**
   * Sucked up whole into the Snuffer's maw by its draw (`SNUFFER.draw`): lost for good, as a blow's cost is (the crew is
   * the Keeper's life), it leaves the ground where it stands and flies up into (toX, toZ) `height` metres over the
   * ground over `seconds`, faster as it goes (`stepSwallowed`).
   */
  swallow(wick: Wick, toX: number, toZ: number, height: number, seconds: number): void {
    this.jobs.leave(wick);
    wick.setState('lost'); wick.swallowed = true; wick.flightDuration = seconds;
    wick.fromX = wick.x; wick.fromZ = wick.z; wick.fromLift = wick.lift;
    wick.liftToX = toX; wick.liftToZ = toZ; wick.liftToHeight = height;
    wick.vx = wick.vz = 0;
    this.lostTonight++;
  }

  /** On its way into the maw: yanked up off its feet in a little hop, then sucked in, quicker and quicker. */
  private stepSwallowed(wick: Wick): void {
    const t = Math.min(1, wick.stateTime / wick.flightDuration), pull = t * t;
    wick.x = wick.fromX + (wick.liftToX - wick.fromX) * pull; wick.z = wick.fromZ + (wick.liftToZ - wick.fromZ) * pull;
    wick.lift = wick.fromLift + (wick.liftToHeight - wick.fromLift) * pull + Math.sin(t * Math.PI) * 0.7;
    if (t >= 1) this.removed.push(wick);
  }

  /**
   * Where a Wick knocked, flung or shaken off in a boss's fight comes down: `point` drawn back inside its arena (in
   * place), never over its thorns: a Wick out there is shut out of the fight for good (Oct 14 2026: a Gloam that crashed
   * into the thorns at the rim shook its clingers off over them).
   */
  keepInFight(point: { x: number; z: number }): void {
    const arena = this.arena;
    if (!arena) return;
    const ax = point.x - arena.x, az = point.z - arena.z, out = Math.hypot(ax, az), most = arena.radius - ARENA_INSIDE;
    if (out > most) { point.x = arena.x + ax / out * most; point.z = arena.z + az / out * most; }
  }

  /** Whether a Wick stands in the fight's arena (always, with no fight on). */
  private inArena(wick: Wick): boolean {
    const arena = this.arena;
    return !arena || (wick.x - arena.x) ** 2 + (wick.z - arena.z) ** 2 < arena.radius * arena.radius;
  }

  /** Lit Wicks of the crew that can still fight: in a boss's arena while one holds them (`holdJobs`), else all. */
  get litInFight(): number { let count = 0; for (const wick of this.wicks) if (wick.lit && !wick.puppet && this.inArena(wick)) count++; return count; }

  /** The crew's might against a foe (`CREW.might`): more Wicks lit, harder every one of them burns it. */
  get might(): number {
    const might = CREW.might;
    return Math.min(might.most, might.floor + might.rise * Math.sqrt(this.lit / might.base));
  }

  /**
   * A Wick leaps of its own accord onto (x, z) (a foe toppled before it: the crew piles on), `delay` seconds from now:
   * a thrown Wick's flight from where it stands, so it clings where it lands.
   */
  leap(wick: Wick, x: number, z: number, delay: number): void {
    if (!wick.lit || wick.state === 'flight') return;
    this.jobs.leave(wick);
    const dx = x - wick.x, dz = z - wick.z, reach = Math.sqrt(dx * dx + dz * dz);
    wick.setState('flight');
    wick.grabX = wick.fromX = wick.x; wick.grabZ = wick.fromZ = wick.z; wick.fromLift = wick.lift;
    // Waiting its turn, then the little crouch a throw's snatch-up makes (standing still): a ripple of leaps from the nearest out.
    wick.stateTime = -KEEPER.throwGrab - delay;
    wick.toX = x; wick.toZ = z;
    wick.flightDuration = Math.max(0.35, reach / 11); wick.apex = 0.6 + reach * 0.05;
    wick.heading = Math.atan2(dx, dz);
  }

  /**
   * Bowled over or shaken off (the Snuffer landing beside it, throwing off its clingers): it tumbles from where it is to
   * (x, z), still lit; one that was following, or `rejoin`, runs back to the Keeper, the rest stand about there.
   */
  bowl(wick: Wick, x: number, z: number, rejoin = false): void {
    if (!wick.lit) return;
    const following = wick.state === 'follow';
    this.jobs.leave(wick);
    this.position.x = x; this.position.z = z; this.keepInFight(this.position);
    if (this.position.x !== x || this.position.z !== z) { this.context.map.resolveCircle(this.position, CREW.radius); x = this.position.x; z = this.position.z; }
    wick.hopTo(x, z, 0.55 + Math.min(0.25, wick.lift * 0.08), 0.5, following || rejoin);
    wick.leg = -1; wick.climb = 0;
  }

  /** A held Wick is given up for good: carried off into the dark (it goes as a taken Wick does). */
  forget(wick: Wick): void {
    if (wick.state !== 'taken' || !wick.held) return;
    wick.held = false;
    this.context.feedback.lost(wick);
  }

  downCount(arena:boolean):number {
    let count=0;
    for(const c of this.wicks)if(!c.puppet && c.state==='snuffed' && c.hp===0 && (!arena||this.inArena(c)))count++;
    return count;
  }
  rescueLeft = -1;
  private aidClock = 0;

  hurt(w: Wick): boolean {
    if (w.puppet || !w.lit || w.held || w.hurtGrace>0 || !w.onFoot) return false;
    w.hp=Math.max(0,w.hp-1);
    w.hurtGrace=1.45;
    w.resting=0;
    this.context.feedback.kottarHit?.(w);
    if (!w.hp) {
      w.vx=w.vz=0;
      this.snuff(w);
    } else if (w.hp===1) {
      this.join(w);
      w.returningGift=true;
    }
    return true;
  }

  /** Rescue only nearby companions with an unobstructed approach. Never cancel a job. */
  care(dt:number):void {
    const {keeper,grid}=this.context;
    const call=keeper.ringing;
    this.aidClock-=dt;
    const assign=this.aidClock<=0;
    if(assign)this.aidClock=.24;
    for(const w of this.wicks){
      if(w.puppet)continue;
      w.hurtGrace=Math.max(0,w.hurtGrace-dt);
      if(w.hp===1 && w.state==='follow'){
        const home=Math.hypot(w.x-keeper.x,w.z-keeper.z)<3.3;
        w.resting=home?w.resting+dt:0;
        if(w.resting>=4){w.hp=2;w.resting=0;}
      }
      if(w.state!=='snuffed'||w.hp!==0)continue;
      // Local, intermittent breath. The audio bus keeps the whole group below one puff per second.
      if(w.stateTime>0 && Math.floor((w.stateTime+.75)/1.55)!==Math.floor((w.stateTime+dt+.75)/1.55)
        && Math.hypot(w.x-keeper.x,w.z-keeper.z)<7)this.context.feedback.coldBreath?.(w);
      const buddy=w.helper;
      if(buddy && (call||buddy.hp<2||buddy.state!=='follow'||Math.hypot(buddy.x-keeper.x,buddy.z-keeper.z)>9||
          !grid.lineClear(buddy.x,buddy.z,w.x,w.z))){
        buddy.aid=null;w.helper=null;
      }
      if(!assign||call||w.helper||w.stateTime<.55||Math.hypot(w.x-keeper.x,w.z-keeper.z)>8)continue;
      let nearest=6, best:Wick|null=null;
      for(const c of this.followers){
        if(!c.availableForOrder||c.returningGift)continue;
        const gap=Math.hypot(c.x-w.x,c.z-w.z);
        if(gap<nearest && grid.lineClear(c.x,c.z,w.x,w.z)){nearest=gap;best=c;}
      }
      if(best){w.helper=best;best.aid=w;}
    }
  }

  /** Put a Wick's flame out where it stands. */
  snuff(wick: Wick): void {
    if (!wick.lit) return;
    this.jobs.leave(wick);
    wick.setState('snuffed');
    wick.relight = 0; wick.drawn = 0;
    wick.topple = (wick.seed - 0.5) * 2.4;
    this.context.feedback.snuffed(wick);
  }

  /** Midnight: every Wick outside the Hearth's glow (and not otherwise `isSafe`) goes out, the farthest first. */
  loseOutside(isSafe: (wick: Wick) => boolean): number {
    let lost = 0;
    const hearth = this.context.map.hearth;
    for (const wick of this.wicks) {
      if (wick.state === 'taken' || wick.state === 'lost') continue;
      if (isSafe(wick)) continue;
      this.jobs.leave(wick);
      wick.setState('lost');
      const dx = wick.x - hearth.x, dz = wick.z - hearth.z;
      // Negative time staggers the fade: far ones first, near ones last.
      wick.stateTime = -Math.max(0, 2.2 - Math.sqrt(dx * dx + dz * dz) * 0.03) - wick.seed * 0.4;
      lost++;
    }
    this.lostTonight += lost;
    return lost;
  }

  /**
   * A gust of wind: every lit Wick on the ground that nothing shelters may be blown out. Returns how many were.
   * `sheltered` says whether a spot is safe (near the Keeper, the Hearth, a lit lantern); a tight crowd shelters itself.
   */
  blowOut(sheltered: (x: number, z: number) => boolean, chance: number, roll: () => number, huddle: number): number {
    let blown = 0;
    for (const wick of this.wicks) {
      // (Answering the rally it walks the lanterns' way: sheltered.)
      if (!wick.lit || wick.rallying || wick.state === 'flight' || wick.state === 'hatch' || wick.state === 'cling' || wick.state === 'ride') continue;
      if (sheltered(wick.x, wick.z) || this.company(wick) > huddle) continue;
      if (roll() < chance) { this.snuff(wick); blown++; }
    }
    return blown;
  }

  /** Light this Wick gets from everything except itself. */
  company(wick: Wick): number {
    return Math.max(0, this.context.light.lightAt(wick.x, wick.z) - (wick.lit ? LIGHT.wick.intensity : 0));
  }

  step(dt: number): void {
    const keeper = this.context.keeper;
    this.clock += dt;
    for (const wick of this.wicks) { wick.remember(); wick.stateTime += dt; }
    this.rankFollowers();
    if (keeper.speed > 0.4) this.crowdHeading = turnToward(this.crowdHeading, keeper.heading, 4 * dt);
    const bend=this.crowdHeading-this.rearHeading;
    this.rearHeading+=Math.atan2(Math.sin(bend),Math.cos(bend))*(1-Math.exp(-dt*5));
    this.running+=(Math.min(1,keeper.speed/3.5)-this.running)*(1-Math.exp(-dt*4));
    this.jobs.countWorkers(this.wicks);
    for (const wick of this.wicks) this.stepWick(wick, dt);
    this.buildHash();
    this.separate();
    this.relightPass(dt);
    if (this.removed.length) {
      for (const wick of this.removed) { const at = this.wicks.indexOf(wick); if (at >= 0) this.wicks.splice(at, 1); }
      this.removed.length = 0;
    }
  }

  private stepWick(wick: Wick, dt: number): void {
    const context = this.context, keeper = context.keeper;
    this.stepFlame(wick, dt);
    if(wick.castFor>0)wick.castFor=Math.max(0,wick.castFor-dt);
    if (wick.puppet) return;
    if (wick.working) { this.jobs.step(wick, dt); return; }
    switch (wick.state) {
      case 'fight': {
        const a=wick.opponent;
        if(!a){this.join(wick);break;}
        this.settle(wick,dt);
        this.pursue(wick,a,dt);
        break;
      }
      case 'follow': {
        this.settle(wick, dt);
        const dx = wick.x - keeper.x, dz = wick.z - keeper.z;
        if(wick.returningGift&&dx*dx+dz*dz<3.2*3.2)wick.returningGift=false;
        if (!wick.returningGift && dx * dx + dz * dz > 30 * 30 && !context.toKeeper.direction(wick.x,wick.z,this.direction)) { wick.setState('idle'); break; }
        if (wick.aid && wick.aid.state==='snuffed' && !keeper.ringing) {
          const a=wick.aid;
          this.walkTo(wick,a.x,a.z,CREW.speed,dt,false);
          wick.heading=Math.atan2(a.x-wick.x,a.z-wick.z);
          break;
        }
        if (wick.sidestepCooldown>0) wick.sidestepCooldown=Math.max(0,wick.sidestepCooldown-dt);
        if (keeper.ringing || keeper.aboard || dx*dx+dz*dz>10.24) wick.sidestepTime=0;
        if (wick.sidestepTime>0) {
          wick.sidestepTime-=dt;
          this.walkTo(wick,wick.sidestepX,wick.sidestepZ,CREW.speed,dt,false);
          break;
        }
        this.formationSlot(wick.rank, this.followers.length, wick.seed, this.slot);
        // A straggler aims for Lofi before attempting to regain its lane.
        const gap=Math.hypot(dx,dz);
        const catchUp=Math.min(1,Math.max(0,(gap-3.6)/2.4));
        this.slot.x+=(keeper.x-this.slot.x)*catchUp;
        this.slot.z+=(keeper.z-this.slot.z)*catchUp;
        this.groundSlot(this.slot);
        // (A place in the crowd that falls on a pumpkin is taken beside it: it is solid.)
        context.pumpkins.pushOut(this.slot, CREW.radius);
        // Scurrying after a Keeper who rolls away; in the Snuffer's draw, its feet slipping out from under it.
        const pace = keeper.rolling > 0 ? CREW.speed * KEEPER.roll.crew : CREW.speed*(wick.returningGift?1.32:1+.4*catchUp);
        this.walkTo(wick, this.slot.x, this.slot.z, wick.gripped > 0 ? pace * (1 - wick.gripped) : pace, dt, true);
        break;
      }
      case 'idle': if (wick.dizzy > 0) this.stepDizzy(wick, dt); else this.stepIdle(wick, dt); break;
      case 'flight': this.stepFlight(wick); break;
      case 'ride': this.stepRide(wick); break;
      case 'hatch': {
        const t = Math.min(1, wick.stateTime / wick.flightDuration);
        wick.x = wick.fromX + (wick.toX - wick.fromX) * t; wick.z = wick.fromZ + (wick.toZ - wick.fromZ) * t;
        wick.lift = wick.fromLift * (1 - t) + 4 * wick.apex * t * (1 - t);
        wick.heading = Math.atan2(wick.toX - wick.fromX, wick.toZ - wick.fromZ);
        if (t >= 1) {
          wick.lift = 0; wick.setState('idle');
          if (wick.apex>0 || wick.fromLift>0) this.context.feedback.landed(wick);
          // Knocked flying, it sits dizzy a moment first (the idle step sends it back).
          if (wick.joinOnLanding && wick.dizzy <= 0) { wick.joinOnLanding = false; this.join(wick); }
        }
        break;
      }
      case 'cling': {
        if (!context.gloam.present) { this.drop(wick); break; }
        // Climbing it: up the leg, over the hip, onto its back.
        wick.climb = Math.min(1, wick.climb + dt * GLOAM.climb.speed * (0.8 + wick.seed * 0.4));
        context.gloam.clingPoint(wick.leg, wick.climb, wick.seed, this.leg);
        // The leg point is a world height; a Wick's lift is measured from the ground beneath it.
        wick.x = this.leg.x; wick.z = this.leg.z; wick.lift = this.leg.y - context.map.ground(this.leg.x, this.leg.z);
        break;
      }
      case 'snuffed': {
        wick.vx *= Math.max(0, 1 - dt * 6); wick.vz *= Math.max(0, 1 - dt * 6);
        this.settle(wick, dt, 4);
        break;
      }
      case 'taken': {
        if (wick.held) { this.stepHeld(wick, dt); break; }
        const t = Math.min(1, wick.stateTime / 1.35), ease = t * t * (3 - 2 * t);
        wick.x += (wick.liftToX - wick.x) * Math.min(1, dt * 5);
        wick.z += (wick.liftToZ - wick.z) * Math.min(1, dt * 5);
        wick.lift = ease * wick.liftToHeight;
        if (t >= 1) this.removed.push(wick);
        break;
      }
      case 'lost': {
        if (wick.swallowed) { this.stepSwallowed(wick); break; }
        this.settle(wick, dt, 4);
        if (wick.stateTime > 1.6) this.removed.push(wick);
        break;
      }
    }
  }

  /** Its flame grows while lit and dies when out (held by a taker, it burns low: a captive light that can be won back). */
  private stepFlame(wick: Wick, dt: number): void {
    // (Out of the Snuffer's draw, its light comes back.)
    if (wick.drawn > 0) wick.drawn = Math.max(0, wick.drawn - SNUFFER.draw.recover * dt);
    if (wick.gripped > 0) wick.gripped = Math.max(0, wick.gripped - dt * 5);
    // (Sucked into the Snuffer's maw, its flame streams in ahead of it.)
    const flame = wick.lit ? 1 - wick.drawn * 0.85 : wick.swallowed ? 0.8 : wick.held && wick.state === 'taken' ? 0.45 : 0;
    wick.flame += (flame - wick.flame) * Math.min(1, dt * (flame > 0 ? 3 : 9));
  }

  /**
   * Held by a taker: it follows its grip (`liftToHeight` is then a world height), quicker once lifted so it stays in the
   * fangs or the ribs as they move.
   */
  private stepHeld(wick: Wick, dt: number): void {
    const follow = Math.min(1, dt * (wick.stateTime < 1.35 ? 5 : 14));
    wick.x += (wick.liftToX - wick.x) * follow; wick.z += (wick.liftToZ - wick.z) * follow;
    wick.lift += (Math.max(0, wick.liftToHeight - this.context.map.ground(wick.x, wick.z)) - wick.lift) * follow;
  }

  /** In the teacup: hopping in from the bank, then sitting in it as it floats and spins. */
  private stepRide(wick: Wick): void {
    const cup = this.context.teacup, map = this.context.map;
    if (!cup) { wick.setState('idle'); wick.lift = 0; return; }
    cup.seatPose(wick.seat, this.seat);
    const t = Math.max(0, Math.min(1, wick.stateTime / 0.5)), ease = t * t * (3 - 2 * t);
    wick.x = wick.fromX + (this.seat.x - wick.fromX) * ease; wick.z = wick.fromZ + (this.seat.z - wick.fromZ) * ease;
    const fromY = map.ground(wick.fromX, wick.fromZ) + wick.fromLift;
    wick.lift = fromY + (this.seat.y - fromY) * ease + Math.sin(t * Math.PI) * 0.55 - map.ground(wick.x, wick.z);
    wick.vx = wick.vz = 0;
    if (t < 1) wick.heading = Math.atan2(this.seat.x - wick.fromX, this.seat.z - wick.fromZ);
  }

  landed?: (k:Wick)=>void;
  contact?: (k:Wick)=>boolean;
  sweep: ((x:number,z:number,r:number,actor:Wick)=>void) | null = null;
  private stepFlight(wick: Wick): void {
    // (A Wick about to leap of its own accord waits its turn: `leap`.)
    if (wick.stateTime < -KEEPER.throwGrab) return;
    if (wick.stateTime < 0) {
      // Snatched up: a quick hop from where it stood into the Keeper's raised hand.
      const u = 1 + wick.stateTime / KEEPER.throwGrab, ease = 1 - (1 - u) * (1 - u);
      wick.x = wick.grabX + (wick.fromX - wick.grabX) * ease; wick.z = wick.grabZ + (wick.fromZ - wick.grabZ) * ease;
      wick.lift = wick.fromLift * ease + Math.sin(u * Math.PI) * 0.12;
      return;
    }
    const t = Math.min(wick.flightDuration, wick.stateTime) / wick.flightDuration;
    wick.x = wick.fromX + (wick.toX - wick.fromX) * t; wick.z = wick.fromZ + (wick.toZ - wick.fromZ) * t;
    wick.lift = wick.fromLift * (1 - t) + wick.toLift * t + 4 * wick.apex * t * (1 - t);
    if(wick.snow>0&&!wick.toLift){
      wick.lift=wick.fromLift*Math.max(0,1-t*4)+.15*Math.sin(t*Math.PI);
      if(t>=.2 && !this.context.map.surfaceWaterAt(wick.x,wick.z)) this.sweep?.(wick.x,wick.z,.35+wick.snow*(.2+.38*t),wick);
    }
    if(!wick.flung&&wick.lit&&wick.giftTarget<0&&t<1&&t>=(wick.snow?.2:.56)&&
       !this.context.map.surfaceWaterAt(wick.x,wick.z)&&this.contact?.(wick)){
      if(!wick.held&&wick.state!=='fight')this.jobs.bounce(wick);
      return;
    }
    if (t >= 1) { if (wick.toLift > 0) this.jobs.strikeAloft(wick); else {if(!wick.flung&&wick.giftTarget<0&&!this.context.map.surfaceWaterAt(wick.x,wick.z))this.landed?.(wick);this.jobs.land(wick);} }
  }

  /** Ease a Wick that was held up (hanging on the Gloam, on a pumpkin, thrown) back down to the ground. */
  private settle(wick: Wick, dt: number, rate = 6): void {
    if (wick.lift > 0) wick.lift = Math.max(0, wick.lift - dt * rate);
  }

  /**
   * Standing about: it settles, and joins the Keeper when they walk up to it (or turns to watch them). Answering the
   * rally (`Wick.rallying`), it walks out toward the rally point and waits there, and joins the Keeper as soon as it is
   * within `RALLY.join` metres' walk of them while the rally is out at a lantern.
   */
  private stepIdle(wick: Wick, dt: number): void {
    const keeper = this.context.keeper, rally = wick.rallying ? this.context.rally : null;
    this.settle(wick, dt);
    const walking = !!rally && wick.stateTime > RALLY.after && !rally.arrived(wick.x, wick.z) && rally.direction(wick.x, wick.z, this.direction);
    if (walking) {
      const speed = CREW.speed * RALLY.pace, blend = Math.min(1, CREW.acceleration * dt / speed);
      wick.vx += (this.direction.x * speed - wick.vx) * blend; wick.vz += (this.direction.z * speed - wick.vz) * blend;
    } else { wick.vx *= Math.max(0, 1 - dt * 10); wick.vz *= Math.max(0, 1 - dt * 10); }
    this.moveBy(wick, wick.vx * dt, wick.vz * dt);
    const dx = wick.x - keeper.x, dz = wick.z - keeper.z;
    if (this.recruiting && wick.stateTime > 0.35 && (dx * dx + dz * dz < KEEPER.recruitRadius * KEEPER.recruitRadius || rally?.joins(wick.x, wick.z))) this.join(wick);
    else if (walking) {
      const moved = Math.sqrt(wick.vx * wick.vx + wick.vz * wick.vz);
      if (moved > 0.25) { wick.heading = turnToward(wick.heading, Math.atan2(wick.vx, wick.vz), dt * 10); wick.hop += moved * dt * 2.6; }
    } else if (wick.stateTime > 0.6) wick.heading = turnToward(wick.heading, Math.atan2(keeper.x - wick.x, keeper.z - wick.z), dt * 1.5);
  }

  /** Sat dizzy where it landed after a blow: once it wears off it runs back to the Keeper (or stays put, told to). */
  private stepDizzy(wick: Wick, dt: number): void {
    this.settle(wick, dt);
    wick.vx *= Math.max(0, 1 - dt * 10); wick.vz *= Math.max(0, 1 - dt * 10);
    this.moveBy(wick, wick.vx * dt, wick.vz * dt);
    wick.dizzy = Math.max(0, wick.dizzy - dt);
    if (wick.dizzy > 0) return;
    if (wick.joinOnLanding) { wick.joinOnLanding = false; this.join(wick); }
  }

  private join(wick: Wick): void {
    this.jobs.leave(wick);
    wick.dizzy = 0; wick.rallying = false;
    wick.setState('follow');
    wick.joinedAt = this.joinClock++;
    this.context.feedback.joined(wick);
  }

  /** Drop from the Gloam to the ground beside it. */
  private drop(wick: Wick): void {
    wick.setState('idle'); wick.leg = -1; wick.climb = 0;
    this.position.x = wick.x; this.position.z = wick.z;
    this.context.map.resolveCircle(this.position, CREW.radius);
    wick.x = this.position.x; wick.z = this.position.z; wick.lift = 0;
  }

  /** Reserve a clear approach once per engagement. A stationary target should not make the crew orbit. */
  private chooseFlank(w: Wick, a: {x:number;z:number}, radius: number): number {
    const grid = this.context.grid;
    const start = Math.atan2(w.x-a.x,w.z-a.z);
    let best = start, cost = Infinity;
    for (let i=0;i<12;i++) {
      const yaw = start+i*Math.PI/6;
      const x = a.x+Math.sin(yaw)*radius, z = a.z+Math.cos(yaw)*radius;
      const cell = grid.index(x,z);
      if (cell<0 || grid.blocked[cell]) continue;
      let score = Math.hypot(w.x-x,w.z-z) + (grid.lineClear(w.x,w.z,x,z)?0:6);
      for (const other of this.wicks) {
        if (other===w || other.opponent!==a || !Number.isFinite(other.flank)) continue;
        score += Math.max(0,Math.cos(yaw-other.flank)-.48)*5;
      }
      if (score<cost) { cost=score;best=yaw; }
    }
    return best;
  }

  private pursue(w: Wick, a: {x:number;z:number}, dt:number): void {
    const gap = Math.hypot(w.x-a.x,w.z-a.z);
    const radius = ATTACK_RADIUS[w.role];
    const first = !Number.isFinite(w.flank);
    if (first) w.flank=this.chooseFlank(w,a,radius);
    // Short, bounded lead. Never follow a teleport or predict a route through a wall.
    const dx=first?0:a.x-w.lastEnemyX, dz=first?0:a.z-w.lastEnemyZ;
    w.lastEnemyX=a.x; w.lastEnemyZ=a.z;
    const lead=Math.min(.18/Math.max(dt,.001),.56/Math.max(.001,Math.hypot(dx,dz)));
    let yaw=w.flank;
    if (Number.isFinite(w.avoidYaw) && Math.cos(yaw-w.avoidYaw)>.35) {
      yaw=w.avoidYaw+(Math.sin(yaw-w.avoidYaw)>=0?1:-1)*1.65;
    }
    let x=a.x+Math.sin(yaw)*radius+dx*lead, z=a.z+Math.cos(yaw)*radius+dz*lead;
    const grid=this.context.grid;
    if (!grid.lineClear(w.x,w.z,x,z)) {
      if (first || Math.floor(w.stateTime*4)!==Math.floor((w.stateTime-dt)*4))
        w.flank=this.chooseFlank(w,a,radius);
      x=a.x+Math.sin(w.flank)*radius; z=a.z+Math.cos(w.flank)*radius;
    }
    this.walkTo(w,x,z,gap>2.2?9:7.8,dt,false);
    w.heading=Math.atan2(a.x-w.x,a.z-w.z);
    const closing=gap < w.lastGap-.32*dt;
    w.pursuit=gap<=1.85?0:closing?Math.max(0,w.pursuit-dt):w.pursuit+dt;
    w.lastGap=gap;
    if(w.pursuit>2.5)this.join(w);
  }

  /** One short sidestep per warning, only for free followers near the predicted landing. */
  evadeLanding(x:number,z:number,yaw:number,duration:number):void {
    const {grid,keeper}=this.context;
    if (keeper.ringing || keeper.aboard) return;
    const rx=Math.cos(yaw), rz=-Math.sin(yaw);
    for (const w of this.followers) {
      if (w.state!=='follow'||w.puppet||w.sidestepCooldown>0||w.gripped>0||w.returningGift) continue;
      const dx=w.x-x, dz=w.z-z;
      if (dx*dx+dz*dz>2.89) continue;
      const lateral=dx*rx+dz*rz;
      const side=Math.abs(lateral)<.08?(w.id%2?1:-1):Math.sign(lateral);
      const shift=side*Math.max(.45,Math.min(1.7,1.92-Math.abs(lateral)));
      const sx=w.x+rx*shift,sz=w.z+rz*shift;
      if (Math.hypot(sx-keeper.x,sz-keeper.z)>3.15 || !grid.lineClear(w.x,w.z,sx,sz)) continue;
      w.sidestepTime=duration;w.sidestepCooldown=3.5;
      w.sidestepX=sx;w.sidestepZ=sz;
    }
  }

  private rankFollowers(): void {
    const followers = this.followers;
    followers.length = 0;
    for (const wick of this.wicks) if (wick.state === 'follow' && !wick.puppet) followers.push(wick);
    let ordered = true;
    for (let i = 1; i < followers.length && ordered; i++) ordered = followers[i - 1].joinedAt <= followers[i].joinedAt;
    if (!ordered) followers.sort(byJoin);
    for (let i = 0; i < followers.length; i++) followers[i].rank = i;
  }

  /** Keep each pair on its side through a turn and fan out when Lofi stops. */
  private formationSlot(rank: number, count: number, seed: number, out: { x: number; z: number }): void {
    const keeper=this.context.keeper, row=Math.floor(rank/2);
    const side=rank%2===0?1:-1, run=this.running;
    const lag=Math.min(.8,row*.21+.09*seed);
    const delta=this.rearHeading-this.crowdHeading;
    const heading=this.crowdHeading+lag*Math.atan2(Math.sin(delta),Math.cos(delta));
    const trail=.72+.19*seed+row*.47+run*(.18+row*.14);
    const fan=(1-run)*(.14+.18*Math.min(1,row/2));
    const lane=count===1?.42:side*(.36+row*.065+.18*seed+fan)+.17;
    out.x=keeper.x-Math.sin(heading)*trail-Math.cos(heading)*lane;
    out.z=keeper.z-Math.cos(heading)*trail+Math.sin(heading)*lane;
  }

  /**
   * A formation slot over water or behind a trunk is pulled toward the Keeper, an eighth at a time, until the Keeper can
   * see it: near the brook or on the bridge the crowd bunches on the Keeper's side instead of pressing into the water.
   */
  private groundSlot(slot: { x: number; z: number }): void {
    const keeper = this.context.keeper, grid = this.context.grid;
    for (let k = 0; k < 8; k++) {
      const index = grid.index(slot.x, slot.z);
      if (index >= 0 && !grid.blocked[index] && grid.lineClear(keeper.x, keeper.z, slot.x, slot.z)) return;
      slot.x += (keeper.x - slot.x) / (8 - k); slot.z += (keeper.z - slot.z) / (8 - k);
    }
  }

  /** Steer toward (x, z), arriving softly; far away and out of sight, follow the flow field around trunks. */
  private walkTo(wick: Wick, x: number, z: number, speed: number, dt: number, useField: boolean): void {
    const context = this.context;
    let dx = x - wick.x, dz = z - wick.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    let wantX = 0, wantZ = 0;
    if (distance > 0.04) {
      if (useField && distance > .65 && !context.grid.lineClear(wick.x, wick.z, x, z) && context.toKeeper.direction(wick.x, wick.z, this.direction)) {
        dx = this.direction.x; dz = this.direction.z;
        wantX = dx * speed; wantZ = dz * speed;
      } else {
        const pace = Math.min(speed, distance * (useField?3.55+wick.seed*.85:3.4));
        wantX = dx / distance * pace; wantZ = dz / distance * pace;
      }
    }
    const blend = Math.min(1, CREW.acceleration * dt / speed);
    wick.vx += (wantX - wick.vx) * blend; wick.vz += (wantZ - wick.vz) * blend;
    this.moveBy(wick, wick.vx * dt, wick.vz * dt);
    const moved = Math.sqrt(wick.vx * wick.vx + wick.vz * wick.vz);
    if (moved > 0.25) { wick.heading = turnToward(wick.heading, Math.atan2(wick.vx, wick.vz), dt * 10); wick.hop += moved * dt * 2.6; }
    else {
      const face=useField&&context.keeper.speed<.3
        ?Math.atan2(context.keeper.x-wick.x,context.keeper.z-wick.z):context.keeper.heading;
      wick.heading=turnToward(wick.heading,face,dt*(2.3+wick.seed*1.7));
    }
  }

  /** Walk a step, sliding around trunks and along the brook's bank; a Wick stops at a pond's edge rather than step in. */
  private moveBy(wick: Wick, dx: number, dz: number): void {
    const map = this.context.map;
    this.position.x = wick.x + dx; this.position.z = wick.z + dz;
    map.resolveCircle(this.position, CREW.radius);
    if (!map.inBrook(wick.x, wick.z)) map.pushOutOfBrook(this.position, wick);
    const water = map.surfaceWaterAt(this.position.x, this.position.z, 0.05);
    if (water && !map.surfaceWaterAt(wick.x, wick.z, 0.05)) {
      // A pond's shore: slide round it (the step scaled out onto the shore line) instead of stopping dead against it.
      const shore = map.ponds.includes(water) ? 1.07 / Math.max(1e-3, map.pondDistance(water, this.position.x, this.position.z)) : 0;
      if (!shore) { wick.vx *= 0.3; wick.vz *= 0.3; return; }
      this.position.x = water.x + (this.position.x - water.x) * shore; this.position.z = water.z + (this.position.z - water.z) * shore;
      map.resolveCircle(this.position, CREW.radius);
      if (map.surfaceWaterAt(this.position.x, this.position.z, 0.05)) { wick.vx *= 0.3; wick.vz *= 0.3; return; }
    }
    wick.x = this.position.x; wick.z = this.position.z;
  }

  private buildHash(): void {
    this.heads.fill(-1);
    if (this.next.length < this.wicks.length) this.next = new Int32Array(this.wicks.length * 2);
    for (let i = 0; i < this.wicks.length; i++) {
      const wick = this.wicks[i];
      if (wick.puppet || wick.state === 'flight' || wick.state === 'taken' || wick.state === 'lost' || wick.state === 'cling' || wick.state === 'ride') { this.next[i] = -2; continue; }
      const cell = this.cellOf(wick.x, wick.z);
      this.next[i] = this.heads[cell]; this.heads[cell] = i;
    }
  }

  private cellOf(x: number, z: number): number {
    const column = Math.max(0, Math.min(this.columns - 1, Math.floor((x - BOUNDS.minX) / this.cell) + 1));
    const row = Math.max(0, Math.min(this.rows - 1, Math.floor((z - BOUNDS.minZ) / this.cell) + 1));
    return row * this.columns + column;
  }

  /** Push overlapping Wicks apart (`apart`) and out of the Keeper. Wicks at work in their places do not budge. */
  private separate(): void {
    const keeper = this.context.keeper, spacing = CREW.spacing, keep = KEEPER.radius + CREW.radius + 0.05;
    // Where each stood before being pushed: a push that ends in the water is undone.
    if (this.before.length < this.wicks.length * 2) this.before = new Float64Array(this.wicks.length * 4);
    for (let i = 0; i < this.wicks.length; i++) { this.before[i * 2] = this.wicks[i].x; this.before[i * 2 + 1] = this.wicks[i].z; }
    for (let i = 0; i < this.wicks.length; i++) {
      if (this.next[i] === -2) continue;
      const a = this.wicks[i];
      const fixedA = a.fixed;
      const column = Math.floor((a.x - BOUNDS.minX) / this.cell) + 1, row = Math.floor((a.z - BOUNDS.minZ) / this.cell) + 1;
      for (let r = row - 1; r <= row + 1; r++) {
        if (r < 0 || r >= this.rows) continue;
        for (let c = column - 1; c <= column + 1; c++) {
          if (c < 0 || c >= this.columns) continue;
          for (let j = this.heads[r * this.columns + c]; j >= 0; j = this.next[j]) if (j > i) this.apart(a, this.wicks[j], spacing);
        }
      }
      if (!fixedA) {
        const dx = a.x - keeper.x, dz = a.z - keeper.z, dSq = dx * dx + dz * dz;
        if (dSq < keep * keep && dSq > 1e-8) { const d = Math.sqrt(dSq), push = (keep - d) / d; a.x += dx * push; a.z += dz * push; }
        // Round the pumpkins, not through them (the one it works it may touch).
        if (a.onFoot && !a.puppet) this.context.pumpkins.pushOut(a, CREW.radius, a.state === 'carry' ? a.pumpkin : -1);
      }
    }
    this.undoWetPushes();
  }

  /**
   * Push two Wicks apart to `spacing`, half each. A Wick at work in its place does not budge, and one on its way to its
   * place (behind a pumpkin, at thorns, round a lantern) squeezes past the others (round a crowded pumpkin, gate or
   * lantern they would otherwise jam).
   */
  private apart(a: Wick, b: Wick, spacing: number): void {
    const dx = b.x - a.x, dz = b.z - a.z, dSq = dx * dx + dz * dz;
    if (dSq >= spacing * spacing || dSq < 1e-8) return;
    const fixedA = a.fixed, fixedB = b.fixed;
    if (fixedA && fixedB) return;
    if ((a.working && !a.attached) || (b.working && !b.attached)) return;
    const d = Math.sqrt(dSq), push = (spacing - d) / d, shareA = fixedA ? 0 : fixedB ? 1 : 0.5, shareB = 1 - shareA;
    a.x -= dx * push * shareA; a.z -= dz * push * shareA;
    b.x += dx * push * shareB; b.z += dz * push * shareB;
  }

  /** A push that moved a Wick from dry ground into the water is undone. */
  private undoWetPushes(): void {
    const map = this.context.map;
    for (let i = 0; i < this.wicks.length; i++) {
      const wick = this.wicks[i], x = this.before[i * 2], z = this.before[i * 2 + 1];
      if (wick.x === x && wick.z === z) continue;
      if (map.surfaceWaterAt(wick.x, wick.z, 0.05) && !map.surfaceWaterAt(x, z, 0.05)) { wick.x = x; wick.z = z; }
    }
  }

  /** Snuffed Wicks catch fire again from a lit Wick standing close. */
  private relightPass(dt: number): void {
    const radius = CREW.relightRadius;
    for (let i = 0; i < this.wicks.length; i++) {
      const wick = this.wicks[i];
      if (wick.state !== 'snuffed' || this.next[i] === -2) continue;
      let lighter: Wick | null = null;
      const column = Math.floor((wick.x - BOUNDS.minX) / this.cell) + 1, row = Math.floor((wick.z - BOUNDS.minZ) / this.cell) + 1;
      for (let r = row - 1; r <= row + 1 && !lighter; r++) {
        if (r < 0 || r >= this.rows) continue;
        for (let c = column - 1; c <= column + 1 && !lighter; c++) {
          if (c < 0 || c >= this.columns) continue;
          for (let j = this.heads[r * this.columns + c]; j >= 0; j = this.next[j]) {
            const other = this.wicks[j];
            if (other === wick || !other.lit || other.state === 'hatch') continue;
            const dx = other.x - wick.x, dz = other.z - wick.z;
            if (dx * dx + dz * dz < radius * radius) { lighter = other; break; }
          }
        }
      }
      // A lit lantern close by is as good as a lit Wick.
      const lantern = lighter && wick.hp>0 ? null : this.context.lanterns.litNear(wick.x, wick.z, LANTERNS.relightRadius);
      const k=this.context.keeper;
      const down=wick.hp===0;
      const music=down && k.ringing && Math.hypot(wick.x-k.ringX,wick.z-k.ringZ)<=k.ringRadius;
      const rescuing=down ? (music || lantern || (wick.helper && Math.hypot(wick.x-wick.helper.x,wick.z-wick.helper.z)<.72)) : lighter||lantern;
      wick.relight = rescuing ? wick.relight + dt : Math.max(0, wick.relight - dt);
      if (rescuing && wick.relight >= (down ? (music ? .85 : 1.6) : CREW.relightTime)) {
        wick.relight = 0;
        if (down || lighter?.state === 'follow') this.join(wick); else { wick.setState('idle'); }
        wick.topple = 0;
        this.context.feedback.relit(wick);
      }
    }
  }
}

function byJoin(a: Wick, b: Wick): number { return a.joinedAt - b.joinedAt; }
