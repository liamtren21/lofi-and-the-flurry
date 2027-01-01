import { BROOD, CREW, KEEPER } from '../config.js';
import { sheltered } from '../crew/shelter.js';
import { inHearthGlow, type ForestMap } from '../world/forest-map.js';
import type { FlowField } from '../nav/flow-field.js';
import type { LightField } from '../light/light-field.js';
import { stray, type Crew, type Strike } from '../crew/crew.js';
import type { Wick } from '../crew/wick.js';
import type { Keeper } from '../keeper/keeper.js';
import type { Feedback } from '../game/feedback.js';
import type { Keepsakes } from '../items/keepsakes.js';
import type { Lanterns } from '../items/lanterns.js';
import { KEEPSAKES } from '../items/keepsake-plan.js';
import { Random } from '../util/random.js';
import { angleDelta, turnToward } from '../util/math.js';

export type SpiderlingState = 'hatch' | 'prowl' | 'creep' | 'drag' | 'flee' | 'home' | 'stalk' | 'rear' | 'pounce' | 'stunned' | 'pop' | 'gone';

/** One of the Gloam's brood: Wick-high, eight legs, two cold green eyes. */
export class Spiderling {
  frost=0;
  state: SpiderlingState = 'hatch';
  stateTime = 0;
  px = 0;
  pz = 0;
  heading = 0;
  pheading = 0;
  /** Running in a burst now (the view's legs scurry); its `timer` says how long this burst or pause has left. */
  running = false;
  /** Its pace along its heading now (metres a second): eased up and down (`BROOD.accel`, `brake`). */
  speed = 0;
  /** Up off the ground in its pounce (metres), for the view. */
  air = 0;
  /** Seconds before it may attack the Keeper again. */
  rest = 0;
  /** Its pounce: from where, at where (the Keeper's spot as its aim was fixed), and whether it has bitten yet. */
  fromX = 0;
  fromZ = 0;
  aimX = 0;
  aimZ = 0;
  bit = false;
  private timer = 0;
  prey: Wick | null = null;
  captive: Wick | null = null;
  /** A straggler it gave up on (out of its reach: across water, say): it does not go after it again. */
  avoid: Wick | null = null;
  /** Where it drags a catch to (the dark), or flees from. */
  awayX = 0;
  awayZ = 0;
  constructor(readonly id: number, public x: number, public z: number, readonly nest: number, readonly seed: number) { this.px = x; this.pz = z; }

  /** A burst of running, or a pause: true while it runs. */
  skitter(dt: number, random: Random): boolean {
    this.timer -= dt;
    if (this.timer <= 0) { this.running = !this.running; this.timer = this.running ? BROOD.burst * (0.7 + random.next() * 0.6) : BROOD.pause[0] + random.next() * (BROOD.pause[1] - BROOD.pause[0]); }
    return this.running;
  }
}

/** A nest of silk in the woods (each holds a keepsake): it hatches the brood while the Keeper is near, until it burns. */
export class Nest {
  hits = 0;
  burned = false;
  spawned = 0;
  timer = 0;
  constructor(readonly x: number, readonly z: number, readonly keepsake: number) {}
}

/**
 * The Gloam's brood (`BROOD`): spiderlings that scout the woods for it before it comes (the first hours), and hatch from
 * its nests. They dread the crew's light and circle it, and go for a Wick left alone in the dark (`stray`: never one with
 * the Keeper), dragging it off; a thrown Wick pops one (its catch drops free, lit), and the Keeper running up makes it
 * drop its catch and flee. They never touch a Wick with the Keeper; now and then one comes for the Keeper themselves
 * (`BROOD.attack`: stalk, rear, pounce, stunned), one at a time. A nest burns after enough Wicks land on it, freeing its
 * keepsake. No three.js in here.
 */
export class Brood implements Strike {
  readonly spiders: Spiderling[] = [];
  readonly nests = KEEPSAKES.filter(spot => spot.kind === 'nest').map(spot => new Nest(spot.x, spot.z, spot.id));
  private night = 1;
  private lanterns: Lanterns | null = null;
  private nextId = 0;
  private scoutTimer = 0;
  /** The one spiderling attacking the Keeper now (one at a time), and seconds until another may start. */
  private attacker: Spiderling | null = null;
  private attackTimer = 0;
  private readonly random = new Random(919);
  private readonly position = { x: 0, z: 0 };
  private readonly way = { x: 0, z: 0 };

  constructor(private readonly map: ForestMap, private readonly crew: Crew, private readonly keeper: Keeper, private readonly toKeeper: FlowField,
    private readonly light: LightField, private readonly keepsakes: Keepsakes, private readonly feedback: Feedback) {}

  /** The woods' lanterns: a Wick in a lit one's pool is out of the brood's reach, as it is out of the Gloam's. */
  useWards(lanterns: Lanterns): void { this.lanterns = lanterns; }

  /** The Gloam was beaten: no spiderling scouts or hatches any more (its nests are left, silk round their keepsakes). */
  gone = false;

  reset(night: number): void {
    this.night = night;
    this.spiders.length = 0;
    for (const nest of this.nests) { nest.hits = 0; nest.burned = this.keepsakes.list[nest.keepsake]?.state === 'found'; nest.spawned = 0; nest.timer = 0; }
    // The first hour's first pack waits until the player has found their feet.
    this.scoutTimer = night === 1 ? BROOD.first : BROOD.ambient[0] * 0.5;
    this.attacker = null; this.attackTimer = this.attackEvery * 0.5;
  }

  /** Seconds between attacks on the Keeper this hour, about (`BROOD.attack.every`). */
  private get attackEvery(): number { const every = BROOD.attack.every; return every[Math.min(this.night, every.length - 1)]; }
  /** How long a spiderling rears before it pounces this hour (`BROOD.attack.windup`: slower early on, to learn it). */
  private get windup(): number { const windup = BROOD.attack.windup; return windup[Math.min(this.night, windup.length - 1)]; }

  /** A spiderling is coming for the Keeper (see `menace`). */
  get attacking(): boolean { return this.menace < Infinity; }

  /**
   * How soon a spiderling's pounce lands where the little Keeper is (seconds; Infinity when none is coming at them):
   * for teaching the roll (`DodgeCoach`).
   */
  get menace(): number {
    const spider = this.attacker, keeper = this.keeper;
    if (!spider) return Infinity;
    const distance = Math.sqrt((keeper.x - spider.x) ** 2 + (keeper.z - spider.z) ** 2);
    if (spider.state === 'rear') return Math.max(0, this.windup - spider.stateTime) + distance / BROOD.attack.leap;
    if (spider.state === 'pounce' && !spider.bit) return distance / BROOD.attack.leap;
    return Infinity;
  }

  /** Midnight (or the Gloam itself arriving to hunt): every spiderling slips away into the dark, any catch with it. */
  withdraw(): void {
    for (const spider of this.spiders) if (spider.captive) this.crew.forget(spider.captive);
    this.spiders.length = 0;
    this.attacker = null;
  }

  /**
   * The Gloam has come: every scout (not the nests' own) lets go of its catch (it drops free, lit) and runs home to it at
   * (x, z), gone into the dark when it gets there. Its scouting is done; the big one hunts now.
   */
  recall(x: number, z: number): void {
    for (const spider of this.spiders) {
      if (spider.nest >= 0 || spider.state === 'pop' || spider.state === 'gone') continue;
      this.drop(spider);
      if (spider === this.attacker) this.attacker = null;
      spider.prey = null; spider.air = 0; spider.awayX = x; spider.awayZ = z;
      this.enter(spider, 'home');
    }
  }

  /** Only the scouts running home (the rest hold still: the meeting's cutscene steps this while the night waits). */
  stepHoming(dt: number): void {
    for (const spider of this.spiders) {
      if (spider.state !== 'home') continue;
      spider.px = spider.x; spider.pz = spider.z; spider.pheading = spider.heading; spider.stateTime += dt;
      this.home(spider, dt);
    }
  }

  /** `scouting`: the Gloam has not come yet this hour, so its brood scouts for it. */
  step(dt: number, scouting: boolean): void {
    this.hatchFromNests(dt);
    if (scouting && this.night <= BROOD.hours) this.scout(dt);
    this.attackTimer -= dt;
    for (const spider of this.spiders) this.stepSpider(spider, dt);
    for (let i = this.spiders.length - 1; i >= 0; i--) {
      const spider = this.spiders[i];
      if ((spider.state === 'pop' || spider.state === 'gone') && spider.stateTime > 0.5) { if (spider === this.attacker) this.attacker = null; this.spiders.splice(i, 1); }
    }
  }

  private hatchFromNests(dt: number): void {
    const keeper = this.keeper, nest = BROOD.nest;
    for (const [index, home] of this.nests.entries()) {
      if (home.burned || home.spawned >= nest.most || (home.x - keeper.x) ** 2 + (home.z - keeper.z) ** 2 > nest.wake * nest.wake) continue;
      home.timer -= dt;
      if (home.timer > 0) continue;
      home.timer = nest.every;
      let out = 0;
      for (const spider of this.spiders) if (spider.nest === index && spider.state !== 'pop' && spider.state !== 'gone') out++;
      if (out >= nest.alive) continue;
      home.spawned++;
      // (Out of its side, not its middle: one grown inside the sac showed through it.)
      const side = this.random.next() * Math.PI * 2;
      this.spawn(home.x + Math.cos(side) * nest.radius, home.z + Math.sin(side) * nest.radius, index);
      this.feedback.brood('hatch', home.x, home.z);
    }
  }

  /** Before the Gloam comes: now and then a pack scouts in out of the dark, from somewhere it can reach the crew from. */
  private scout(dt: number): void {
    this.scoutTimer -= dt;
    if (this.scoutTimer > 0) return;
    this.scoutTimer = BROOD.ambient[0] + this.random.next() * (BROOD.ambient[1] - BROOD.ambient[0]);
    let scouts = 0;
    for (const spider of this.spiders) if (spider.nest < 0 && spider.state !== 'pop' && spider.state !== 'gone') scouts++;
    if (scouts >= BROOD.scouts) return;
    // The darkest spot a little over 20 m off that has a way to the Keeper.
    const keeper = this.keeper, turn = this.random.next() * Math.PI * 2;
    let bestX = 0, bestZ = 0, best = Infinity;
    for (let i = 0; i < 10; i++) {
      const angle = turn + i / 10 * Math.PI * 2, x = keeper.x + Math.sin(angle) * 21, z = keeper.z + Math.cos(angle) * 21;
      if (!this.map.inBounds(x, z, 3) || !this.map.isClear(x, z, 0.3) || this.map.waterAt(x, z) || inHearthGlow(this.map, x, z)) continue;
      const way = this.toKeeper.distanceAt(x, z);
      if (!(way < 32)) continue;
      const light = this.light.lightAt(x, z);
      if (light < best) { best = light; bestX = x; bestZ = z; }
    }
    if (best === Infinity) return;
    const pack = BROOD.pack[0] + Math.floor(this.random.next() * (BROOD.pack[1] - BROOD.pack[0] + 1));
    for (let i = 0; i < pack; i++) this.spawn(bestX + (this.random.next() - 0.5) * 1.6, bestZ + (this.random.next() - 0.5) * 1.6, -1);
    this.feedback.brood('scout', bestX, bestZ);
  }

  private spawn(x: number, z: number, nest: number): void {
    const spider = new Spiderling(this.nextId++, x, z, nest, this.random.next());
    spider.heading = spider.pheading = Math.atan2(this.keeper.x - x, this.keeper.z - z);
    this.spiders.push(spider);
  }

  private stepSpider(spider: Spiderling, dt: number): void {
    spider.px = spider.x; spider.pz = spider.z; spider.pheading = spider.heading;
    if(spider.frost>0 && spider.state!=='pop' && spider.state!=='gone'){spider.frost=Math.max(0,spider.frost-dt);return;}
    spider.stateTime += dt; spider.rest -= dt;
    switch (spider.state) {
      case 'hatch': if (spider.stateTime > 0.6) this.enter(spider, 'prowl'); break;
      case 'prowl': this.prowl(spider, dt); break;
      case 'creep': this.creep(spider, dt); break;
      case 'drag': this.drag(spider, dt); break;
      case 'flee': this.flee(spider, dt); break;
      case 'home': this.home(spider, dt); break;
      case 'stalk': this.stalk(spider, dt); break;
      case 'rear': this.rear(spider, dt); break;
      case 'pounce': this.pounce(spider); break;
      case 'stunned': this.stunned(spider, dt); break;
      case 'pop': case 'gone': spider.air = Math.max(0, spider.air - dt * 3); break;
    }
  }

  // ---- Its attack on the little Keeper ----

  /**
   * One at a time, now and then, from near enough, while the Keeper is up, on foot and out of Old Jack's glow, and has
   * more than `mercy` Wicks lit (a bite costs one: the brood never nibbles the last of a crew away).
   */
  private mayAttack(spider: Spiderling): boolean {
    const keeper = this.keeper, range = BROOD.attack.range;
    if (this.attacker || this.attackTimer > 0 || spider.rest > 0 || spider.captive || keeper.aboard || keeper.down > 0 || this.crew.lit <= BROOD.attack.mercy) return false;
    if ((keeper.x - spider.x) ** 2 + (keeper.z - spider.z) ** 2 > range * range) return false;
    return !inHearthGlow(this.map, keeper.x, keeper.z);
  }

  /** In low and steady at the Keeper (a thrown Wick pops it now); near enough, it rears. */
  private stalk(spider: Spiderling, dt: number): void {
    const keeper = this.keeper, dx = keeper.x - spider.x, dz = keeper.z - spider.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (spider.stateTime > BROOD.attack.give || keeper.aboard || inHearthGlow(this.map, keeper.x, keeper.z)) { this.endAttack(spider); return; }
    if (distance < BROOD.attack.reach && spider.speed < 1.2) {
      this.enter(spider, 'rear');
      this.feedback.brood('hiss', spider.x, spider.z);
      return;
    }
    // (Braking into its rear as it closes in.)
    this.move(spider, dx, dz, distance < BROOD.attack.reach ? 0 : BROOD.attack.stalk, dt);
  }

  /** Reared up, hissing, its aim on the Keeper until the last moment: then it pounces where they stood. */
  private rear(spider: Spiderling, dt: number): void {
    const keeper = this.keeper, windup = this.windup;
    this.brake(spider, dt);
    if (spider.stateTime < windup - BROOD.attack.lock) { spider.aimX = keeper.x; spider.aimZ = keeper.z; }
    // (Facing its aim, not the Keeper, once it is locked: it turned a jump's width in one step as it leapt.)
    spider.heading = turnToward(spider.heading, Math.atan2(spider.aimX - spider.x, spider.aimZ - spider.z), dt * BROOD.turn);
    if (spider.stateTime < windup) return;
    spider.fromX = spider.x; spider.fromZ = spider.z; spider.bit = false;
    // (Its leap reaches a little past where they stood, never further than `far`.)
    const dx = spider.aimX - spider.x, dz = spider.aimZ - spider.z, distance = Math.sqrt(dx * dx + dz * dz) || 1, reach = Math.min(BROOD.attack.far, distance + 0.6);
    spider.aimX = spider.x + dx / distance * reach; spider.aimZ = spider.z + dz / distance * reach;
    spider.heading = Math.atan2(dx, dz);
    this.enter(spider, 'pounce');
    this.feedback.brood('pounce', spider.x, spider.z);
  }

  /** The leap: an arc to its aim; the Keeper under it on the way is knocked flat, a Wick put out (a roll passes through). */
  private pounce(spider: Spiderling): void {
    const leap = BROOD.attack.leap, length = Math.sqrt((spider.aimX - spider.fromX) ** 2 + (spider.aimZ - spider.fromZ) ** 2) || 0.01;
    const u = Math.min(1, spider.stateTime * leap / length);
    this.position.x = spider.fromX + (spider.aimX - spider.fromX) * u; this.position.z = spider.fromZ + (spider.aimZ - spider.fromZ) * u;
    this.map.resolveCircle(this.position, CREW.radius);
    spider.x = this.position.x; spider.z = this.position.z; spider.speed = leap;
    spider.air = Math.sin(Math.PI * u) * Math.min(0.55, length * 0.12);
    const keeper = this.keeper, bite = BROOD.attack.bite;
    if (!spider.bit && (keeper.x - spider.x) ** 2 + (keeper.z - spider.z) ** 2 < bite * bite) {
      spider.bit = true;
      if (this.crew.strikeKeeper(spider.x, spider.z, KEEPER.blows.brood)) this.feedback.brood('bite', spider.x, spider.z);
    }
    if (u < 1) return;
    spider.air = 0; spider.speed = 0;
    this.enter(spider, 'stunned');
  }

  /** Landed, dazed a moment (the crew's chance to pop it), then off it runs. */
  private stunned(spider: Spiderling, dt: number): void {
    this.brake(spider, dt);
    if (spider.stateTime > BROOD.attack.stun) this.endAttack(spider);
  }

  /** Its attack over (or given up): it runs off, rests, and the next may come in a while. */
  private endAttack(spider: Spiderling): void {
    if (spider === this.attacker) this.attacker = null;
    spider.rest = BROOD.attack.rest * (0.8 + this.random.next() * 0.4); spider.air = 0;
    this.attackTimer = Math.max(BROOD.attack.gap, this.attackEvery * (0.7 + this.random.next() * 0.6));
    this.enter(spider, 'flee');
  }

  /** Circling the crew out at the edge of its light, on the lookout for a straggler. */
  private prowl(spider: Spiderling, dt: number): void {
    if (this.dreads(spider)) return;
    if (this.mayAttack(spider)) { this.attacker = spider; this.enter(spider, 'stalk'); return; }
    const prey = this.nearestStray(spider);
    if (prey) { spider.prey = prey; this.enter(spider, 'creep'); return; }
    const keeper = this.keeper, dx = spider.x - keeper.x, dz = spider.z - keeper.z, distance = Math.sqrt(dx * dx + dz * dz) || 1;
    if (!spider.skitter(dt, this.random)) { this.brake(spider, dt); return; }
    if (distance > BROOD.ring + 4 && this.toKeeper.direction(spider.x, spider.z, this.way)) this.move(spider, this.way.x, this.way.z, BROOD.run, dt);
    else {
      // Round it, edging to its ring: each its own way round.
      const side = spider.seed < 0.5 ? 1 : -1, out = (distance - BROOD.ring) * 0.4;
      this.move(spider, -dz / distance * side - dx / distance * out, dx / distance * side - dz / distance * out, BROOD.run * 0.8, dt);
    }
  }

  /** After a straggler, low and quick; taking it at last. */
  private creep(spider: Spiderling, dt: number): void {
    const prey = spider.prey;
    if (!prey || !stray(prey, this.keeper) || this.dreads(spider)) { spider.prey = null; if (spider.state === 'creep') this.enter(spider, 'prowl'); return; }
    // (It runs straight at its prey: one it cannot reach in time, across water or round a wall, it gives up on.)
    if (spider.stateTime > BROOD.chase) { spider.avoid = prey; spider.prey = null; this.enter(spider, 'flee'); return; }
    const dx = prey.x - spider.x, dz = prey.z - spider.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < 0.45) {
      this.crew.take(prey, spider.x, spider.z, 0.18, true);
      spider.captive = prey; spider.prey = null;
      // Off with it, away from the Keeper.
      const kx = spider.x - this.keeper.x, kz = spider.z - this.keeper.z, away = Math.sqrt(kx * kx + kz * kz) || 1;
      spider.awayX = kx / away; spider.awayZ = kz / away;
      this.enter(spider, 'drag');
      this.feedback.brood('grab', spider.x, spider.z);
      return;
    }
    if (spider.skitter(dt, this.random) || distance < 2) this.move(spider, dx, dz, distance < 2 ? BROOD.creep : BROOD.run, dt);
    else this.brake(spider, dt);
  }

  /** Dragging its catch off into the dark; held long enough, the Wick is gone. The Keeper running up makes it let go. */
  private drag(spider: Spiderling, dt: number): void {
    const captive = spider.captive, keeper = this.keeper;
    if (!captive || captive.state !== 'taken' || !captive.held) { spider.captive = null; this.enter(spider, 'flee'); return; }
    if ((keeper.x - spider.x) ** 2 + (keeper.z - spider.z) ** 2 < BROOD.scare * BROOD.scare) { this.drop(spider); this.enter(spider, 'flee'); return; }
    if (spider.stateTime > BROOD.hold) {
      this.crew.forget(captive); spider.captive = null;
      // Gone with it into the dark.
      this.enter(spider, 'gone');
      return;
    }
    this.move(spider, spider.awayX, spider.awayZ, BROOD.drag, dt);
    captive.liftToX = spider.x - Math.sin(spider.heading) * 0.25; captive.liftToZ = spider.z - Math.cos(spider.heading) * 0.25;
    captive.liftToHeight = this.map.ground(spider.x, spider.z) + 0.12;
  }

  /** Scuttling off from the light or the Keeper. */
  private flee(spider: Spiderling, dt: number): void {
    const keeper = this.keeper, dx = spider.x - keeper.x, dz = spider.z - keeper.z, distance = Math.sqrt(dx * dx + dz * dz) || 1;
    this.move(spider, dx / distance, dz / distance, BROOD.run, dt);
    if (spider.stateTime > 1.6) this.enter(spider, 'prowl');
  }

  /** Running home to the Gloam (at `awayX`, `awayZ`): in quick bursts, until it reaches it (or has run long enough into the dark). */
  private home(spider: Spiderling, dt: number): void {
    const dx = spider.awayX - spider.x, dz = spider.awayZ - spider.z;
    if (dx * dx + dz * dz < BROOD.home * BROOD.home || spider.stateTime > 5) { this.enter(spider, 'gone'); return; }
    if (spider.skitter(dt, this.random) || spider.stateTime < 0.4) this.move(spider, dx, dz, BROOD.run * 1.15, dt);
    else this.brake(spider, dt);
  }

  /** Too much light where it stands (the crew marching on it): it runs. */
  private dreads(spider: Spiderling): boolean {
    if (this.light.lightAt(spider.x, spider.z) < BROOD.dread && !inHearthGlow(this.map, spider.x, spider.z)) return false;
    spider.prey = null;
    this.enter(spider, 'flee');
    return true;
  }

  private nearestStray(spider: Spiderling): Wick | null {
    let best: Wick | null = null, bestDistance = BROOD.sense * BROOD.sense;
    for (const wick of this.crew.wicks) {
      if (wick === spider.avoid || !stray(wick, this.keeper) || this.light.lightAt(wick.x, wick.z) >= BROOD.dread || this.sheltered(wick)) continue;
      const d = (wick.x - spider.x) ** 2 + (wick.z - spider.z) ** 2;
      if (d < bestDistance) { bestDistance = d; best = wick; }
    }
    return best;
  }

  /** In Old Jack's glow or a lit lantern's pool: safe from the brood (as from the Gloam), however faint its own flame. */
  private sheltered(wick: Wick): boolean { return sheltered(wick.x, wick.z, this.map, this.lanterns); }

  /**
   * Toward (dx, dz) at up to `speed`, as the Gloam moves: it turns toward its way first (the further it must turn, the
   * slower it goes) and eases its pace up and down, along its heading.
   */
  private move(spider: Spiderling, dx: number, dz: number, speed: number, dt: number): void {
    const length = Math.sqrt(dx * dx + dz * dz);
    if (length < 1e-4) { this.brake(spider, dt); return; }
    const want = Math.atan2(dx, dz), off = Math.min(Math.PI / 2, Math.abs(angleDelta(spider.heading, want)));
    spider.heading = turnToward(spider.heading, want, dt * BROOD.turn);
    const pace = speed * Math.cos(off);
    spider.speed = pace > spider.speed ? Math.min(pace, spider.speed + BROOD.accel * dt) : Math.max(pace, spider.speed - BROOD.brake * dt);
    this.advance(spider, dt);
  }

  /** Easing to a stop. */
  private brake(spider: Spiderling, dt: number): void {
    spider.speed = Math.max(0, spider.speed - BROOD.brake * dt);
    this.advance(spider, dt);
  }

  private advance(spider: Spiderling, dt: number): void {
    if (spider.speed <= 1e-4) return;
    this.position.x = spider.x + Math.sin(spider.heading) * spider.speed * dt; this.position.z = spider.z + Math.cos(spider.heading) * spider.speed * dt;
    this.map.resolveCircle(this.position, CREW.radius);
    spider.x = this.position.x; spider.z = this.position.z;
  }

  private drop(spider: Spiderling): void {
    const captive = spider.captive;
    spider.captive = null;
    if (!captive) return;
    this.crew.free(captive, spider.x + Math.sin(spider.heading + Math.PI) * 0.8, spider.z + Math.cos(spider.heading + Math.PI) * 0.8);
    this.feedback.brood('drop', spider.x, spider.z);
  }

  private enter(spider: Spiderling, state: SpiderlingState): void { spider.state = state; spider.stateTime = 0; }

  /** A throw aimed on (or near) a spiderling goes where it will be when the Wick comes down (it runs in straight bursts). */
  lead(x: number, z: number, seconds: number, out: { x: number; z: number }): boolean {
    let target: Spiderling | null = null, best = 1.6 * 1.6;
    for (const spider of this.spiders) {
      if (spider.state === 'pop' || spider.state === 'gone' || spider.state === 'hatch') continue;
      const d = (spider.x - x) ** 2 + (spider.z - z) ** 2;
      if (d < best) { best = d; target = spider; }
    }
    if (!target) return false;
    // (Its pace over the last step, as a run: a pause is still.)
    const vx = (target.x - target.px) * 60, vz = (target.z - target.pz) * 60;
    out.x = target.x + vx * seconds * 0.6; out.z = target.z + vz * seconds * 0.6;
    return true;
  }

  /** A thrown Wick lands on a spiderling (it pops, its catch dropping free) or on a nest (it burns at the silk). */
  sweep(x:number,z:number,r:number):void {
    for(const s of this.spiders){
      if(s.state!=='pop' && s.state!=='gone' && Math.hypot(s.x-x,s.z-z)<r+.32) this.hit(s.x,s.z);
    }
  }

  hit(x: number, z: number): boolean {
    let target: Spiderling | null = null, best = BROOD.hit * BROOD.hit;
    for (const spider of this.spiders) {
      if (spider.state === 'pop' || spider.state === 'gone') continue;
      const d = (spider.x - x) ** 2 + (spider.z - z) ** 2;
      if (d < best) { best = d; target = spider; }
    }
    if (target) {
      this.drop(target);
      if (target === this.attacker) { this.attacker = null; this.attackTimer = Math.max(this.attackTimer, BROOD.attack.gap); }
      target.air = Math.min(target.air, 0.3);
      this.enter(target, 'pop');
      this.feedback.brood('pop', target.x, target.z);
      return true;
    }
    for (const nest of this.nests) {
      if (nest.burned || (nest.x - x) ** 2 + (nest.z - z) ** 2 > BROOD.nest.radius * BROOD.nest.radius) continue;
      nest.hits++;
      if (nest.hits >= BROOD.nest.hits) {
        nest.burned = true;
        this.feedback.brood('nestBurned', nest.x, nest.z);
        this.keepsakes.release(nest.keepsake);
      } else this.feedback.brood('nest', nest.x, nest.z);
      return true;
    }
    return false;
  }
}
