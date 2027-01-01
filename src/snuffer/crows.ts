import { CROWS } from '../config.js';
import { sheltered } from '../crew/shelter.js';
import { inHearthGlow, type ForestMap } from '../world/forest-map.js';
import type { Crew, Strike } from '../crew/crew.js';
import type { Wick } from '../crew/wick.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Feedback } from '../game/feedback.js';
import type { Lanterns } from '../items/lanterns.js';
import { Random } from '../util/random.js';

export type CrowState = 'away' | 'arrive' | 'circle' | 'mark' | 'dive' | 'carry' | 'struck' | 'leave';
/**
 * What the flock just did, for the presenter (sounds, feathers) and the Director (the name across the view, Granny):
 * `mark` a raider has picked its Wick and hangs over it calling, `struck` a thrown Wick knocked one out of the air,
 * `scatter` the last of the visit's flock was knocked down (gone for the hour).
 */
export type CrowCall = 'arrive' | 'caw' | 'mark' | 'dive' | 'grab' | 'drop' | 'struck' | 'scatter' | 'leave';

/** The most crows out at once (the last hour's flock). */
const MOST = 4;

export class Crow {
  x = 0; y = 0; z = 0;
  /** Where it was a step ago, for drawing between steps. */
  px = 0; py = 0; pz = 0; pheading = 0;
  heading = 0;
  vx = 0; vy = 0; vz = 0;
  state: CrowState = 'away';
  stateTime = 0;
  /** Its place round the flock's circle, its own way round (+1 or -1), how wide and how high. */
  angle = 0; turn = 1; radius = 7; height = 8;
  prey: Wick | null = null;
  captive: Wick | null = null;
  /** 0..1: the music box's tune loosening its grip. */
  struggle = 0;
  /** Knocked out of the air this visit: it flies off and is not back until the flock comes again. */
  beaten = false;
  /** In the flock this visit (came with it, beaten or not). */
  flying = false;
  constructor(readonly id: number, readonly seed: number) {}
  /** Out where it can be seen (and drawn). */
  get out(): boolean { return this.state !== 'away'; }
  /** Diving or carrying: down low, where a Wick thrown under it strikes it as it lands. */
  get low(): boolean { return this.state === 'dive' || this.state === 'carry'; }
  /** Within a throw's reach: circling low before the Keeper, hanging over a Wick, diving or carrying one. */
  get hittable(): boolean { return this.state === 'circle' || this.state === 'mark' || this.state === 'dive' || this.state === 'carry'; }
}

/**
 * The Snuffer's crows (`CROWS`): pure simulation, no scene objects. A flock comes now and then in the last hours and
 * circles low before the Keeper, and raids the crew: one at a time a crow picks a Wick at the tail of it (a stray first),
 * hangs over it calling (the warning), dives, takes it and carries it off low round the Keeper. A thrown Wick knocks a
 * crow out of the air wherever it flies within reach (it drops what it holds and is gone for the visit), the music box's
 * tune makes a carrier let go, and a flock knocked down to the last crow is gone for the rest of the hour. They are the
 * scarecrow's, so they never come for the little Keeper, never put a flame out and never take the crew's last few.
 */
export class Crows implements Strike {
  readonly list: Crow[] = [];
  /** A thrown Wick strikes crows in the air (`Strike.aloft`). */
  readonly aloft = true;
  private active = false;
  private present = false;
  /** The flock was knocked down to the last crow this hour: it does not come again until the next. */
  private scattered = false;
  /** Seconds to the flock's coming, or (present) to its going. */
  private timer = 0;
  private raidTimer = 0;
  private raids = true;
  private cawTimer = 0;
  private hour = 0;
  private lanterns: Lanterns | null = null;
  private readonly centre = { x: 0, z: 0 };
  private readonly random = new Random(4471);

  constructor(private readonly map: ForestMap, private readonly crew: Crew, private readonly keeper: Keeper, private readonly feedback: Feedback) {
    for (let i = 0; i < MOST; i++) this.list.push(new Crow(i, (i * 0.618 + 0.21) % 1));
  }

  /** The woods' lanterns: a Wick in a lit one's pool is out of the crows' reach, as it is out of the Gloam's. */
  useWards(lanterns: Lanterns): void { this.lanterns = lanterns; }

  /** A new hour: the crows come in it from `CROWS.from` until the Snuffer is beaten (`won`). */
  reset(night: number, won: boolean): void {
    this.active = !won && night >= CROWS.from;
    this.hour = Math.max(0, night - CROWS.from);
    this.present = false; this.scattered = false;
    this.timer = CROWS.first;
    for (const crow of this.list) { crow.state = 'away'; crow.stateTime = 0; crow.prey = null; crow.captive = null; crow.beaten = false; crow.flying = false; }
  }

  /** The battle begins, or the bell: every crow flies off, dropping what it holds (lit: it hops back). No flock comes again until `reset`. */
  withdraw(): void {
    for (const crow of this.list) if (crow.out) this.send(crow);
    this.present = false;
    this.active = false;
  }

  /** Is this Wick held by a crow (for Granny's word on how to win it back)? */
  holds(wick: Wick): boolean { return this.list.some(crow => crow.captive === wick); }

  /** The crow carrying a Wick off soonest to be lost, if any. */
  get carrying(): Crow | null {
    let best: Crow | null = null;
    for (const crow of this.list) if (crow.state === 'carry' && crow.captive && (!best || crow.stateTime > best.stateTime)) best = crow;
    return best;
  }

  /** `allowed`: the night runs on its own, with no boss battle or arena up; `raids`: they may raid (not at the ferry). */
  step(dt: number, allowed: boolean, raids = true): void {
    for (const crow of this.list) { crow.px = crow.x; crow.py = crow.y; crow.pz = crow.z; crow.pheading = crow.heading; crow.stateTime += dt; }
    this.raids = raids;
    if (this.active && allowed) this.schedule(dt);
    else if (this.present) { for (const crow of this.list) if (crow.out && crow.state !== 'leave') this.send(crow); this.present = false; this.timer = Math.max(this.timer, 8); }
    this.follow(dt);
    for (const crow of this.list) this.stepCrow(crow, dt);
  }

  /** The flock comes and goes; while it is here, now and then one raids the crew, and they call to each other. */
  private schedule(dt: number): void {
    if (this.scattered) return;
    this.timer -= dt;
    if (!this.present) { if (this.timer <= 0) this.arrive(); return; }
    if (this.timer <= 0 && !this.carrying) { this.present = false; this.timer = this.range(CROWS.between); for (const crow of this.list) if (crow.out) this.send(crow); return; }
    this.raidTimer -= dt;
    if (this.raidTimer <= 0 && this.raids) { this.raidTimer = this.range(CROWS.raid.every); this.tryRaid(); }
    this.cawTimer -= dt;
    if (this.cawTimer <= 0) {
      this.cawTimer = 3 + this.random.next() * 4;
      const circling = this.list.filter(crow => crow.state === 'circle');
      const crow = circling[Math.floor(this.random.next() * circling.length)];
      if (crow) this.feedback.crows?.('caw', crow.x, crow.z);
    }
  }

  private arrive(): void {
    this.present = true;
    this.timer = this.range(CROWS.stay);
    this.raidTimer = CROWS.raid.first;
    this.cawTimer = 2;
    this.aimCentre();
    const count = CROWS.flock[Math.min(this.hour, CROWS.flock.length - 1)];
    const from = this.random.next() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const crow = this.list[i];
      // In from far off, high, out of the dark beyond the trees.
      const a = from + (i - count / 2) * 0.35, ground = this.map.ground(this.centre.x, this.centre.z);
      crow.x = crow.px = this.centre.x + Math.sin(a) * 34; crow.z = crow.pz = this.centre.z + Math.cos(a) * 34; crow.y = crow.py = ground + 16;
      crow.vx = crow.vy = crow.vz = 0;
      crow.angle = (i / count) * Math.PI * 2; crow.turn = i % 2 === 0 ? 1 : -1;
      crow.radius = this.range(CROWS.radius); crow.height = this.range(CROWS.height);
      crow.prey = null; crow.captive = null; crow.struggle = 0; crow.beaten = false; crow.flying = true;
      this.enter(crow, 'arrive');
    }
    for (let i = count; i < MOST; i++) this.list[i].flying = false;
    this.feedback.crows?.('arrive', this.centre.x, this.centre.z);
  }

  /**
   * Where the flock circles: a little ahead of the way the little Keeper faces (the play camera looks over their shoulder,
   * low: circling higher or behind them, the crows are never seen), never in Old Jack's glow (pushed out of it, away
   * from him).
   */
  private aimCentre(out = this.centre): void {
    const keeper = this.keeper, hearth = this.map.hearth;
    let dx = keeper.x - hearth.x, dz = keeper.z - hearth.z;
    const length = Math.sqrt(dx * dx + dz * dz) || 1; dx /= length; dz /= length;
    let x = keeper.x + Math.sin(keeper.heading) * CROWS.ahead, z = keeper.z + Math.cos(keeper.heading) * CROWS.ahead;
    for (let i = 0; i < 12 && inHearthGlow(this.map, x, z); i++) { x += dx * 2; z += dz * 2; }
    out.x = x; out.z = z;
  }

  private readonly target = { x: 0, z: 0 };
  /** The flock drifts after the Keeper (slower than they walk: it keeps up as they stop). */
  private follow(dt: number): void {
    if (!this.present) return;
    this.aimCentre(this.target);
    const dx = this.target.x - this.centre.x, dz = this.target.z - this.centre.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-3) return;
    const step = Math.min(d, 2.4 * dt);
    this.centre.x += dx / d * step; this.centre.z += dz / d * step;
  }

  /** One circling crow picks a Wick to take (a stray first, else the one furthest back in the crew) and hangs over it. */
  private tryRaid(): void {
    let carriers = 0;
    for (const crow of this.list) if (crow.state === 'mark' || crow.state === 'dive' || crow.state === 'carry') carriers++;
    if (carriers >= CROWS.raid.carriers) return;
    const prey = this.pickPrey();
    if (!prey) return;
    let raider: Crow | null = null, best = Infinity;
    for (const crow of this.list) {
      if (crow.state !== 'circle') continue;
      const d = (crow.x - prey.x) ** 2 + (crow.z - prey.z) ** 2;
      if (d < best) { best = d; raider = crow; }
    }
    if (!raider) return;
    raider.prey = prey;
    this.enter(raider, 'mark');
    this.feedback.crows?.('mark', raider.x, raider.z, raider.y);
  }

  /**
   * The Wick a raid goes for: lit and on its own feet (following the Keeper or standing about; never at work, aboard,
   * answering the rally or sheltered in Old Jack's glow or a lantern's pool), not right by the Keeper, within `sense` of
   * the flock; a stray before any follower, then the one furthest from the Keeper. None while the crew is down to
   * `raid.mercy` lit Wicks: the thief's birds steal, they do not end a night.
   */
  private pickPrey(): Wick | null {
    if (this.crew.litCrew <= CROWS.raid.mercy) return null;
    const keeper = this.keeper, near = CROWS.raid.near * CROWS.raid.near, sense = CROWS.sense * CROWS.sense;
    let best: Wick | null = null, bestScore = -Infinity;
    for (const wick of this.crew.wicks) {
      if (!this.raidable(wick) || this.list.some(crow => crow.prey === wick)) continue;
      if ((wick.x - this.centre.x) ** 2 + (wick.z - this.centre.z) ** 2 > sense) continue;
      const toKeeper = (wick.x - keeper.x) ** 2 + (wick.z - keeper.z) ** 2;
      if (toKeeper < near) continue;
      const score = (wick.state === 'idle' ? 1000 : 0) + toKeeper;
      if (score > bestScore) { bestScore = score; best = wick; }
    }
    return best;
  }

  private raidable(wick: Wick): boolean {
    if (!wick.lit || wick.puppet || wick.rallying || wick.joinOnLanding || wick.lift > 0.05) return false;
    if (wick.state !== 'follow' && wick.state !== 'idle') return false;
    return !sheltered(wick.x, wick.z, this.map, this.lanterns);
  }

  private stepCrow(crow: Crow, dt: number): void {
    switch (crow.state) {
      case 'away': return;
      case 'arrive': {
        this.circleSpot(crow, dt);
        this.fly(crow, this.spot.x, this.spot.y, this.spot.z, CROWS.speed * 1.6, dt, 2.2);
        if ((crow.x - this.spot.x) ** 2 + (crow.z - this.spot.z) ** 2 < 9 || crow.stateTime > 5) this.enter(crow, 'circle');
        return;
      }
      case 'circle':
        this.circleSpot(crow, dt);
        this.fly(crow, this.spot.x, this.spot.y, this.spot.z, CROWS.speed, dt, 3);
        return;
      case 'mark': this.mark(crow, dt); return;
      case 'dive': this.dive(crow, dt); return;
      case 'carry': this.carry(crow, dt); return;
      case 'struck': {
        // Knocked tumbling: it drops, beats its way level and flies off.
        crow.vy -= 9 * dt * Math.max(0, 1 - crow.stateTime / CROWS.strike.tumble);
        crow.vx *= Math.max(0, 1 - dt * 1.5); crow.vz *= Math.max(0, 1 - dt * 1.5);
        crow.x += crow.vx * dt; crow.y = Math.max(this.map.ground(crow.x, crow.z) + 0.8, crow.y + crow.vy * dt); crow.z += crow.vz * dt;
        if (crow.stateTime > CROWS.strike.tumble) this.enter(crow, 'leave');
        return;
      }
      case 'leave': {
        // Off and up over the trees, into the dark.
        const dx = crow.x - this.keeper.x, dz = crow.z - this.keeper.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
        this.fly(crow, crow.x + dx / d * 20, this.map.ground(crow.x, crow.z) + 18, crow.z + dz / d * 20, CROWS.speed * 1.5, dt, 2.5);
        if (crow.stateTime > 4) this.enter(crow, 'away');
        return;
      }
    }
  }

  private readonly spot = { x: 0, y: 0, z: 0 };
  /** Its point on the circle, a little ahead of where it is round it (so it flies round, not at the middle). */
  private circleSpot(crow: Crow, dt: number): void {
    crow.angle += crow.turn * CROWS.speed / crow.radius * dt;
    const a = crow.angle + crow.turn * 0.35, ground = this.map.ground(this.centre.x, this.centre.z);
    this.spot.x = this.centre.x + Math.cos(a) * crow.radius; this.spot.z = this.centre.z + Math.sin(a) * crow.radius;
    this.spot.y = ground + crow.height + Math.sin(crow.stateTime * 0.7 + crow.seed * 9) * 0.4;
  }

  /** Is its prey still one to take (gone into the light, to work, aboard or into the Keeper's arms, it gives up)? */
  private stillPrey(crow: Crow): Wick | null {
    const prey = crow.prey;
    if (!prey || !this.raidable(prey)) return null;
    const keeper = this.keeper;
    return (prey.x - keeper.x) ** 2 + (prey.z - keeper.z) ** 2 < (CROWS.raid.near * 0.6) ** 2 ? null : prey;
  }

  /** Hanging over its Wick, beating hard and calling: the moment to knock it down. Then down it goes. */
  private mark(crow: Crow, dt: number): void {
    const prey = this.stillPrey(crow);
    if (!prey) { crow.prey = null; this.enter(crow, 'circle'); return; }
    // Up over the crew a little short of it toward the Keeper (in the picture: the furthest follower is nearest the lens).
    const keeper = this.keeper, dx = prey.x - keeper.x, dz = prey.z - keeper.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
    const x = prey.x - dx / d * CROWS.raid.over, z = prey.z - dz / d * CROWS.raid.over;
    this.fly(crow, x, this.map.ground(x, z) + CROWS.raid.height, z, CROWS.speed * 1.2, dt, 4);
    if (crow.stateTime < CROWS.raid.mark) return;
    this.enter(crow, 'dive');
    this.feedback.crows?.('dive', crow.x, crow.z, crow.y);
  }

  /** Down at its Wick; there, it takes it up (or, its prey gone back to the Keeper or into the light, it climbs off). */
  private dive(crow: Crow, dt: number): void {
    const prey = this.stillPrey(crow);
    if (!prey || crow.stateTime > 3) { crow.prey = null; this.enter(crow, 'circle'); return; }
    const ty = this.map.ground(prey.x, prey.z) + 0.5;
    this.fly(crow, prey.x, ty, prey.z, CROWS.dive, dt, 5);
    if ((crow.x - prey.x) ** 2 + (crow.z - prey.z) ** 2 + (crow.y - ty) ** 2 > 0.7 * 0.7) return;
    crow.captive = prey; crow.prey = null; crow.struggle = 0;
    this.crew.take(prey, crow.x, crow.z, crow.y - 0.42, true);
    this.enter(crow, 'carry');
    this.feedback.crows?.('grab', crow.x, crow.z, crow.y);
  }

  /**
   * Low and heavy with its catch, it labours round the little Keeper (`carry.ring` metres out: always within a throw or
   * the tune, never off over the thorns or the river where they cannot follow); the tune makes it struggle and let go;
   * held long enough, it flies off with it and it is gone.
   */
  private carry(crow: Crow, dt: number): void {
    const captive = crow.captive, keeper = this.keeper;
    if (!captive || captive.state !== 'taken' || !captive.held) { crow.captive = null; this.enter(crow, 'leave'); return; }
    if (keeper.ringing && (keeper.x - crow.x) ** 2 + (keeper.z - crow.z) ** 2 < CROWS.carry.hear * CROWS.carry.hear) {
      crow.struggle += dt / CROWS.carry.wriggle;
      if (crow.struggle >= 1) { this.drop(crow); this.enter(crow, 'leave'); return; }
    }
    if (crow.stateTime > CROWS.carry.hold) {
      this.crew.forget(captive); crow.captive = null;
      this.enter(crow, 'leave');
      this.feedback.crows?.('leave', crow.x, crow.z);
      return;
    }
    const dx = crow.x - keeper.x, dz = crow.z - keeper.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
    // Round the Keeper (each its own way), easing out to its ring.
    const out = (CROWS.carry.ring - d) * 0.5, tx = -dz / d * crow.turn + dx / d * out, tz = dx / d * crow.turn + dz / d * out;
    this.fly(crow, crow.x + tx * 4, this.map.ground(crow.x, crow.z) + CROWS.carry.height, crow.z + tz * 4, CROWS.carry.speed, dt, 3);
    captive.liftToX = crow.x; captive.liftToZ = crow.z; captive.liftToHeight = crow.y - 0.42;
  }

  /** Lets its catch fall (lit: it lands and hops back to the Keeper). */
  private drop(crow: Crow): void {
    const captive = crow.captive;
    crow.captive = null;
    if (!captive) return;
    this.crew.free(captive, crow.x, crow.z);
    this.feedback.crows?.('drop', crow.x, crow.z, crow.y);
  }

  /** Away it goes, dropping what it holds. */
  private send(crow: Crow): void {
    this.drop(crow);
    crow.prey = null;
    this.enter(crow, 'leave');
  }

  /**
   * Knocked out of the air: it lets go of what it holds, tumbles and flies off, gone for the visit; the last of the
   * visit's flock knocked down, the flock is gone for the hour.
   */
  private strike(crow: Crow): void {
    this.drop(crow);
    crow.prey = null; crow.beaten = true;
    crow.vy = Math.max(crow.vy, 1.5);
    this.enter(crow, 'struck');
    this.feedback.crows?.('struck', crow.x, crow.z, crow.y);
    if (!this.list.some(other => other.flying && !other.beaten)) {
      this.scattered = true; this.present = false;
      this.feedback.crows?.('scatter', crow.x, crow.z, crow.y);
    }
  }

  /** Steer toward (x, y, z) at up to `speed`, turning as sharply as `sharp` allows, slowing as it gets there. */
  private fly(crow: Crow, x: number, y: number, z: number, speed: number, dt: number, sharp: number): void {
    const dx = x - crow.x, dy = y - crow.y, dz = z - crow.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const want = Math.min(speed, d * 3), k = Math.min(1, dt * sharp);
    crow.vx += (dx / d * want - crow.vx) * k; crow.vy += (dy / d * want - crow.vy) * k; crow.vz += (dz / d * want - crow.vz) * k;
    crow.x += crow.vx * dt; crow.y += crow.vy * dt; crow.z += crow.vz * dt;
    if (crow.vx * crow.vx + crow.vz * crow.vz > 0.04) crow.heading = Math.atan2(crow.vx, crow.vz);
  }

  private enter(crow: Crow, state: CrowState): void { crow.state = state; crow.stateTime = 0; }

  private range(span: readonly [number, number] | readonly number[]): number { return span[0] + this.random.next() * (span[1] - span[0]); }

  /**
   * A throw aimed on (or near) a crow within reach goes where it will be when the Wick gets there: one circling or
   * hanging over a Wick is struck up there (`out.lift`, its height over the ground then); one diving or carrying is
   * struck from below, the Wick coming down under it.
   */
  lead(x: number, z: number, seconds: number, out: { x: number; z: number; lift?: number }): boolean {
    let target: Crow | null = null, best = Infinity;
    for (const crow of this.list) {
      if (!crow.hittable) continue;
      // (A circling crow only for a throw aimed right at it: a throw at work under the flock goes to the work.)
      const d = (crow.x - x) ** 2 + (crow.z - z) ** 2, reach = crow.state === 'circle' ? CROWS.strike.circling : CROWS.strike.aim;
      if (d < reach * reach && d < best) { best = d; target = crow; }
    }
    if (!target) return false;
    if (target.low) { out.x = target.x + target.vx * seconds * 0.8; out.z = target.z + target.vz * seconds * 0.8; out.lift = 0; return true; }
    if (target.state === 'circle') {
      // Round its circle: where it will be on it (the flock's middle drifts too slowly to matter in a throw).
      const a = target.angle + target.turn * CROWS.speed / target.radius * seconds;
      out.x = this.centre.x + Math.cos(a) * target.radius; out.z = this.centre.z + Math.sin(a) * target.radius;
    } else { out.x = target.x + target.vx * seconds; out.z = target.z + target.vz * seconds; }
    out.lift = Math.max(0.6, target.y + target.vy * seconds - this.map.ground(out.x, out.z));
    return true;
  }

  /**
   * A thrown Wick at (x, z): `lift` up (at the end of an arc thrown at a crow in the air), it strikes one within
   * `strike.radius` and `strike.height` of it; landing on the ground, a crow diving or carrying low over it within `hit`.
   */
  hit(x: number, z: number, lift?: number): boolean {
    for (const crow of this.list) {
      if (!crow.hittable) continue;
      if (lift !== undefined) {
        const up = crow.y - this.map.ground(x, z) - lift;
        if ((crow.x - x) ** 2 + (crow.z - z) ** 2 > CROWS.strike.radius * CROWS.strike.radius || Math.abs(up) > CROWS.strike.height) continue;
      } else {
        if (!crow.low || crow.y - this.map.ground(crow.x, crow.z) > CROWS.low) continue;
        if ((crow.x - x) ** 2 + (crow.z - z) ** 2 > CROWS.hit * CROWS.hit) continue;
      }
      this.strike(crow);
      return true;
    }
    return false;
  }
}
