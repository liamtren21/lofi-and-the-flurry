import { kottarKey } from '../util/kottar-key.js';
import { SCARECROW } from '../world/props.js';
import type { NightWorld } from '../game/night-world.js';
import { REACTION, type Narrator, type Priority } from './narrator.js';
import type { FarTaunts } from './far-taunts.js';
import type { Pumpkin } from '../items/pumpkin.js';
import type { Lantern } from '../items/lanterns.js';
import type { Bramble } from '../items/brambles.js';
import type { BroodCall, TeacupEvent } from '../game/feedback.js';
import { inHearthGlow } from '../world/forest-map.js';
import { HOURS } from './hours.js';
import { spreadAll } from '../world/stretch.js';

/** Somewhere Granny has a word to say the first time the Keeper gets there. */
interface Place { id: string; x: number; z: number; radius: number }
const PLACES: readonly Place[] = spreadAll<Place>([
  { id: 'place.trail', x: 0, z: 15, radius: 5 },
  { id: 'place.teacup', x: -4.4, z: 11, radius: 5.5 },
  { id: 'place.bramble', x: -24, z: 12, radius: 7 },
  { id: 'place.post', x: SCARECROW.x, z: SCARECROW.z, radius: 4.5 },
  { id: 'place.fence', x: 21, z: 10, radius: 7 },
  { id: 'place.well', x: -3.5, z: -9.5, radius: 7 },
  { id: 'place.cottage', x: 5.6, z: -13.8, radius: 6 },
  { id: 'place.graves', x: -35, z: -29, radius: 9 },
  { id: 'place.stump', x: 32, z: -32, radius: 8 },
  { id: 'place.hollow', x: 2, z: -48, radius: 10 },
]);
/** v2: The Stolen Light's lore (the first story's visits do not count). */
const PLACES_KEY = kottarKey('places-v2');
/** Seconds without touching anything before Granny gets bored. */
const IDLE = 30;
/** Seconds without any progress before a gentle nudge about the way. */
const WANDER = 80;
/** How often she looks round the night (seconds): her decisions run on cooldowns of seconds, not frames. */
const GLANCE = 0.25;
/** How long a Gloam's arrival stays worth announcing when a story line holds the floor (seconds). */
const ARRIVAL_WINDOW = 20;
/** v1: what the player has shown they know, so Granny stops teaching it (kept between sessions). */
const LEARNED_KEY = kottarKey('learned-v1');
/**
 * Plays of the music box (held at least `tuneHold` seconds) before she stops teaching the tune, and relights before
 * she stops explaining them: past the first hour a player doing it all the time needs no telling how.
 */
const LEARN = { tunes: 3, tuneHold: 0.8, relights: 3, dodges: 2 } as const;
/**
 * A sight gets its word only as the Keeper comes upon it, within this many seconds of coming into its reach: said later
 * (the floor was taken), it lands out of the blue, on the heels of whatever was just said. Missed, it waits for the
 * next time the Keeper comes upon one.
 */
const FRESH = 6;
/** Longer for a story beat (the scarecrow's empty post) and a place's lore: worth it a little after arriving too. */
const FRESH_STORY = 20, FRESH_PLACE = 10;
/** Wicks on a big pumpkin, too few to budge it, this long (seconds): that is when how many it takes is worth telling. */
const SHORT_HANDED = 4;
/**
 * Quiet kept after a line before a hint or an aside of hers (seconds), by what that line was: a story verse is left to
 * ring (a pumpkin hint six seconds after one pulled the player out of it), an alarm a while, her own hints a while.
 * (Oct 13 2026, Ricardo: "review the amount of granny narrations again and see if we can decrease a bit": each a few
 * seconds longer, the allowances and alarms below smaller.)
 */
const AFTER: Record<Priority, number> = { story: 32, alert: 18, hint: 28, chatter: 36 };
/**
 * How many hints and how many asides (place lore, jokes) she has in her each hour (hours 1 to 5, the fifth's after):
 * fewer as the hours go by, as the little Keeper needs her less. Story beats and alarms are never counted.
 */
const ALLOWANCE = { hint: [4, 3, 2, 2, 2], chatter: [1, 1, 1, 1, 1] } as const;
/** Alarms (and the hints that repeat) said at most this many times an hour: after that the sounds say it (the howl, the Gloam's clicks). */
const ALARMS: Readonly<Record<string, number>> = {
  'hint.gloam.near': 1, 'hint.gloam.charge': 1, 'hint.gloam.taken': 1, 'hint.gloam.carried': 1, 'hint.gloam.flee': 1, 'hint.wind.rising': 1,
  'hint.wind.blown': 1, 'hint.brood.grab': 1,
};
/** Quiet before an alarm that can wait (the Gloam's arrival) follows a line (seconds). */
const BREATH = 1.5;

/** Is (x, z) within `reach` metres of the Keeper? */
function within(keeper: { x: number; z: number }, x: number, z: number, reach: number): boolean {
  const dx = x - keeper.x, dz = z - keeper.z;
  return dx * dx + dz * dz < reach * reach;
}

function loadSet(key: string): Set<string> {
  try { const raw = globalThis.localStorage?.getItem(key); return new Set(raw ? (JSON.parse(raw) as string[]).filter(id => typeof id === 'string') : []); } catch { return new Set(); }
}

function saveSet(key: string, set: Set<string>): void {
  try { globalThis.localStorage?.setItem(key, JSON.stringify([...set])); } catch { /* Not kept: heard again next session. */ }
}

/**
 * Granny in the night, through the music box until she is found: a word when something new shows up (a big pumpkin,
 * an old lantern, a ward, thorns, water, the empty scarecrow post), when things go wrong (the Gloam, the wind, a Wick
 * taken), a little lore the first time the Keeper reaches a place, a nudge when an hour stalls, and a brave joke when
 * nobody touches anything. She says less each hour, because the little Keeper needs her less, and she stops teaching
 * what the player has shown they know (the tune, relighting; `LEARN`). Informational nudges come at most once an hour.
 * Each line has its own reasons and cooldowns; the narrator decides whether it is the moment to speak at all.
 */
export class NightGuide {
  private readonly session = new Set<string>();
  private readonly tonight = new Set<string>();
  private readonly places = loadSet(PLACES_KEY);
  private readonly learned = loadSet(LEARNED_KEY);
  /** Plays of the box and relights counted toward `LEARN`, and how long the box has been held this time. */
  private tunes = 0;
  private relights = 0;
  private dodges = 0;
  /** Wicks won back from a taker (after two, winning one back needs no cheering on). */
  private rescues = 0;
  private ringFor = 0;
  private ringCounted = false;
  private readonly cooldowns = new Map<string, number>();
  private clock = 0;
  private nightTime = 0;
  private idleFor = 0;
  private progressAgo = 0;
  private aloneFor = 0;
  private biggest = 0;
  private night = 1;
  /** Time gathered since she last looked round, and seconds left to say the Gloam has arrived (0 when said or not owed). */
  private glance = 0;
  private arrivalOwed = 0;
  /**
   * The teacup floats but its crossing is still shut (the last hour's lanterns): "All aboard!" waits until it opens, so
   * she never calls the Keeper aboard a cup that will not go.
   */
  private aboardOwed = false;
  /** How much quieter she is this hour: cooldowns and her patience before a joke stretch by this. */
  private thin = 1;
  /** Hints and asides said this hour (see `ALLOWANCE`), and each capped alarm (`ALARMS`). */
  private readonly spent = { hint: 0, chatter: 0 };
  private readonly alarms = new Map<string, number>();
  /** When the Keeper came within reach of each kind of sight still in reach (see `FRESH`). */
  private readonly reached = new Map<string, number>();

  constructor(private readonly narrator: Narrator, private readonly far?: FarTaunts) {}

  /** A new night: per-night lines reset. */
  begin(night: number, crew: number): void {
    this.tonight.clear(); this.nightTime = 0; this.idleFor = 0; this.progressAgo = 0; this.aloneFor = 0; this.glance = 0; this.arrivalOwed = 0;
    this.aboardOwed = false;
    // A new run starts again from its own crew; later hours remember the biggest one seen.
    this.night = night; this.biggest = night <= 1 ? crew : Math.max(this.biggest, crew);
    this.thin = 1 + Math.min(4, night - 1) * 0.35;
    this.spent.hint = 0; this.spent.chatter = 0; this.alarms.clear(); this.reached.clear();
  }

  /**
   * A lane puzzle solved (Oct 14 2026). When it held a ward shut (its thorns or the ward itself, still held as it is
   * solved: `NightWorld.letGoForPuzzles` lets go right after), the moment it lets go is said at once or not at all
   * (`REACTION`), and before the camera's flight to the ward, which waits for a story line: the bells rung and the
   * thorns burning by themselves, the millstone home and the orchard's ward free to light.
   */
  puzzleSolved(world: NightWorld, x: number, z: number): void {
    const puzzle = world.puzzles.list.find(spot => spot.plan.x === x && spot.plan.z === z), opens = puzzle?.plan.opens;
    if (!puzzle || !opens) return;
    const held = (opens.bramble !== undefined && world.brambles.byId(opens.bramble)?.held === true)
      || (opens.lantern !== undefined && world.lanterns.byId(opens.lantern)?.held === true);
    const line = puzzle.plan.kind === 'chimes' ? 'story.bells.rung' : 'story.millstone.home';
    this.progressed();
    if (held && this.narrator.has(line)) this.narrator.say(line, { priority: 'story', fresh: REACTION });
  }

  /** A crow hangs over a Wick to take it: the first time a session, how to stop it (once heard, never again). */
  crowRaid(): void {
    if (this.session.has('crows.raid') || !this.narrator.has('hint.crows.raid')) return;
    if (this.narrator.say('hint.crows.raid', { priority: 'alert', fresh: REACTION })) this.session.add('crows.raid');
  }
  /** The flock knocked out of the air to the last crow: a cheer. */
  crowsScattered(): void {
    this.progressed();
    if (this.narrator.has('story.crows.scattered')) this.narrator.say('story.crows.scattered', { priority: 'story', fresh: REACTION });
  }

  /** A ward lantern caught: the first time, Old Jack's eye is worth a word (after the lane's own line). */
  wardLit(): void {
    this.progressed();
    if (!this.session.has('story.jack.eye')) { this.session.add('story.jack.eye'); this.cooldowns.set('story.jack.eye', this.clock + 9); }
  }

  /** The player touched a control this frame. */
  active(): void { this.idleFor = 0; }
  /** Something got done: a pickup, a delivery, a lantern, thorns, a recruit. */
  progressed(): void { this.progressAgo = 0; }

  // ---- Events (from the Director's listener) ----

  delivered(): void {
    this.progressed();
    // (Once an hour: the chomp and the hatching say the rest.)
    if (!this.tonight.has('delivered') && this.speak('hint.delivered', 'hint')) this.tonight.add('delivered');
  }
  pickedUp(pumpkin: Pumpkin): void {
    this.progressed();
    // Got one that size moving already: no telling how many it takes.
    if (pumpkin.size === 2) this.session.add('hint.pumpkin.giant'); else if (pumpkin.size === 1) this.session.add('hint.pumpkin.big');
  }
  /**
   * Homes got their light back as a lantern caught (a ward's own line says so for its lane): the windows catching. The
   * first time a session it is the story (giving the light back), never lost behind another line; after that a hint,
   * once a night.
   */
  homesWoke(lantern: Lantern): void {
    this.progressed();
    if (lantern.ward || this.tonight.has('homes')) return;
    const first = !this.session.has('homes');
    if (this.speak('story.ward.lit', first ? 'story' : 'hint')) { this.tonight.add('homes'); this.session.add('homes'); }
  }

  lanternLit(lantern: Lantern): void {
    this.progressed();
    if (lantern.beacon) return;
    // One lit: no telling how to light the next.
    this.session.add('lantern.2');
    // (The first two a session; after that the lantern catching says it.)
    if (!this.session.has('lantern.lit.1') || !this.session.has('lantern.lit.2')) {
      if (this.speak('hint.lantern.lit', 'hint')) this.session.add(this.session.has('lantern.lit.1') ? 'lantern.lit.2' : 'lantern.lit.1');
    }
  }
  /** Thorns burned: a lane's gate opens it (the Well Lane gate with Granny still lost behind it is hers to cheer). */
  brambleCleared(barrier: Bramble, found: boolean): void {
    this.progressed();
    if (!barrier.gate) { this.session.add('hint.thorns'); return; }
    this.narrator.say(barrier.plan.lane === 'well' && !found ? 'story.gate.well' : 'story.gate.open', { priority: 'story', fresh: REACTION });
  }
  /** The teacup afloat for the first time; the first crossing in it. */
  teacup(event: TeacupEvent): void {
    this.progressed();
    if (event === 'launched') this.aboardOwed = true;
    if (event === 'boarded') { this.aboardOwed = false; this.once('story.teacup.cross', 'hint'); }
  }
  snuffed(): void { if (this.nightTime > 4 && !this.learned.has('relight')) this.speak('hint.snuffed', 'hint', 70); }
  /** A snuffed Wick lit again: after a few, relighting needs no explaining. */
  relit(): void { if (++this.relights >= LEARN.relights) this.learn('relight'); }
  /**
   * A Wick seized. Held (it can still be won back) by the Gloam: how to win it back; by a spiderling, its own line
   * (`brood`). Taken outright (no carrying): it is gone.
   */
  taken(held: boolean, byGloam: boolean): void {
    if (!held) this.speak('hint.gloam.taken', 'alert', 18, 'cold');
    else if (byGloam) this.speak('hint.gloam.carried', 'alert', 30, 'cold');
  }
  /** A held Wick kept too long: now it is gone. */
  lost(): void { this.speak('hint.gloam.taken', 'alert', 18, 'cold'); }
  /** A held Wick won back: a cheer the first time tonight (the skill is shown, so after a few it is learned). */
  freed(): void {
    if (this.narrator.has('hint.freed') && !this.tonight.has('freed') && !this.learned.has('rescue') && this.speak('hint.freed', 'alert', 0)) this.tonight.add('freed');
    if (++this.rescues >= 2) this.learn('rescue');
  }
  gloam(kind: string): void {
    if (kind === 'charge') this.speak('hint.gloam.charge', 'alert', 45, 'cold');
    // (Once she has named it, at its first meeting or its first arrival, its later arrivals need no word: the chitter,
    // the candles guttering and the music say it.)
    if (kind === 'arrive' && !this.tonight.has('gloam') && !this.learned.has('gloam')) {
      // Never over a line (it would cut a hint off a word in): owed, and said as soon as she has drawn breath.
      if (this.mayAlarm() && this.speak('hint.gloam.arrive', 'alert', 0, 'cold')) { this.tonight.add('gloam'); this.learn('gloam'); } else this.arrivalOwed = ARRIVAL_WINDOW;
    }
    if (kind === 'burn') this.speak('hint.gloam.flee', 'hint', 40);
  }
  /** The Gloam's first meeting said its name in a cutscene: its arrival needs no alarm tonight. */
  metGloam(): void { this.tonight.add('gloam'); this.learn('gloam'); this.arrivalOwed = 0; }
  windRising(): void { this.speak('hint.wind.rising', 'alert', 30, 'cold'); }
  gust(blown: number): void { if (blown > 0) this.speak('hint.wind.blown', 'hint', 50); }

  // ---- Every frame of the night ----

  /** The Gloam's brood: what they are the first time, their nest the first time one hatches, and when one takes a straggler. */
  brood(kind: BroodCall): void {
    if ((kind === 'scout' || kind === 'hatch') && !this.tonight.has('brood')) { if (this.speak('hint.brood.first', 'alert', 0, 'cold')) this.tonight.add('brood'); return; }
    if (kind === 'hatch' && !this.tonight.has('brood.nest')) { if (this.speak('hint.brood.nest', 'alert', 0)) this.tonight.add('brood.nest'); return; }
    if (kind === 'grab') this.speak('hint.brood.grab', 'alert', 40, 'cold');
  }

  /** A keepsake in silk struck: Granny says to keep at it (once a night). */
  keepsake(kind: 'freed' | 'silk' | 'revealed'): void {
    if (kind === 'silk' && !this.tonight.has('keepsake.silk') && this.speak('hint.keepsake.silk', 'alert', 0)) this.tonight.add('keepsake.silk');
    // The first one ever brought up by the tune: Granny says so (once, for good: `learned`).
    if (kind === 'revealed' && !this.learned.has('hidden') && this.narrator.has('hint.keepsake.hidden') && this.speak('hint.keepsake.hidden', 'alert', 0)) this.learn('hidden');
  }

  /** A keepsake found (`total` in the book now): the first ever, a part of the woods complete, or every one. */
  keepsakeFound(total: number, area: boolean, all: boolean): void {
    if (all) this.narrator.say('story.keepsake.all', { priority: 'story', fresh: REACTION });
    else if (area) this.narrator.say('story.keepsake.area', { priority: 'story', fresh: REACTION });
    else if (total === 1) this.speak('hint.keepsake.first', 'alert', 0);
  }

  /** Whether the player has learned `skill` (remembered across runs in `kottar:learned-v1`). */
  knows(skill: string): boolean { return this.learned.has(skill); }

  /** Rolled clear of a blow: after a few the roll is learned and its prompt stops (`DodgeCoach`). */
  rolledClear(): void { if (++this.dodges >= LEARN.dodges) this.learn('roll'); }

  /** Knocked flat (by the Snuffer or the Gloam's charge): Granny says how to roll clear, the first time tonight. */
  keeperStruck(): void {
    if (!this.tonight.has('roll') && this.speak('hint.roll', 'alert', 0)) this.tonight.add('roll');
  }

  update(dt: number, world: NightWorld, urgent: boolean): void {
    this.clock += dt; this.nightTime += dt; this.idleFor += dt; this.progressAgo += dt;
    this.arrivalOwed = Math.max(0, this.arrivalOwed - dt);
    this.watchTune(world.keeper.ringing, dt);
    if (this.aboardOwed && !world.crossingShut && world.teacup.stage === 'moored' && this.narrator.say('story.teacup.launch', { priority: 'story' }) !== null) this.aboardOwed = false;
    // The clocks above run every frame; looking round the night does not need to.
    this.glance += dt;
    if (this.glance < GLANCE) return;
    const span = this.glance;
    this.glance = 0;
    const { keeper, crew, gloam } = world;
    if (crew.followers.length > 0 || inHearthGlow(world.map, keeper.x, keeper.z)) this.aloneFor = 0; else this.aloneFor += span;
    if (this.nightTime < 6) return;
    // The final boss speaks for himself; the HUD carries combat instructions.
    if (world.snuffer.present) return;
    if (this.arrivalOwed > 0 && this.mayAlarm() && this.speak('hint.gloam.arrive', 'alert', 0, 'cold')) { this.tonight.add('gloam'); this.learn('gloam'); this.arrivalOwed = 0; }
    const danger = gloam.present && (gloam.state === 'stalk' || gloam.state === 'windup' || gloam.state === 'lunge') && within(keeper, gloam.x, gloam.z, 16);
    if (danger) { this.speak('hint.gloam.near', 'alert', 45, 'cold'); return; }
    // The record only moves up once she has actually said so, or a busy moment would lose the line for good.
    const size = crew.size + world.hearth.waiting;
    // (Not while they are coming out to the Keeper on the rally: there is nothing to fetch.)
    if (size >= Math.max(25, this.biggest + 15) && !world.rally.out && this.speak('hint.hatched.many', 'hint')) this.biggest = size;
    if (urgent) return;
    this.lookAtCrops(world);
    this.lookAtSights(world);
    this.lookAtPlaces(world);
    this.watchCrew(world);
    this.watchRally(world);
    this.watchIdle(world);
  }

  /** Each play of the music box held long enough counts toward knowing the tune. */
  private watchTune(ringing: boolean, dt: number): void {
    if (!ringing) { this.ringFor = 0; this.ringCounted = false; return; }
    this.ringFor += dt;
    if (this.ringCounted || this.ringFor < LEARN.tuneHold) return;
    this.ringCounted = true;
    if (++this.tunes >= LEARN.tunes) this.learn('tune');
  }

  private learn(skill: string): void {
    if (this.learned.has(skill)) return;
    this.learned.add(skill);
    saveSet(LEARNED_KEY, this.learned);
  }

  /** The crew strung out, left behind, or waiting at home (the tune is only taught until the player knows it). */
  private watchCrew(world: NightWorld): void {
    const { keeper, crew } = world;
    const teachTune = !this.learned.has('tune');
    if (teachTune && this.aloneFor > 10 && crew.size > 0) { this.aloneFor = -30; this.speak('hint.alone', 'hint', 60); }
    // (Out at a lantern the rally brings them: they do not wait at home.)
    if (world.hearth.waiting >= 6 && crew.followers.length < 5 && !world.rally.out && !within(keeper, world.map.hearth.x, world.map.hearth.z, 22)) this.hourly('hint.home.waiting');
    if (!teachTune) return;
    for (const wick of crew.wicks) {
      if (wick.state !== 'idle' || wick.stateTime < 6 || wick.rallying) continue;
      if (!within(keeper, wick.x, wick.z, 7) && !inHearthGlow(world.map, wick.x, wick.z)) { this.speak('hint.stragglers', 'hint', 55); break; }
    }
  }

  /** A night going nowhere gets a nudge; a player who has put the controls down gets a joke. */
  private watchIdle(world: NightWorld): void {
    const { keeper, gloam } = world;
    if (this.progressAgo > WANDER && this.idleFor < 5) { this.progressAgo = WANDER * 0.4; this.hourly('hint.wander'); }
    const calm = !gloam.present || !within(keeper, gloam.x, gloam.z, 24);
    // (From the second hour the thief, calling from the woods, sometimes takes her joke's place.)
    if (this.idleFor > IDLE * this.thin && calm && world.weather.state === 'calm' && this.nightTime > 14 && (this.far?.idle() || this.speak('idle', 'chatter', 38))) this.idleFor = 0;
  }

  /**
   * Pumpkins near the Keeper, and the ones that need more hands than one: every kind gets its word as the Keeper comes
   * upon it, and a big one again when Wicks are on it but too few to budge it (the moment how many it takes matters).
   */
  private lookAtCrops(world: NightWorld): void {
    const keeper = world.keeper;
    let giant = false, big = false, small = false, short = 0;
    for (const pumpkin of world.pumpkins.list) {
      if (pumpkin.state !== 'rest' || pumpkin.locked || !within(keeper, pumpkin.x, pumpkin.z, 12)) continue;
      if (pumpkin.size > 0 && pumpkin.carriers > 0 && pumpkin.carriers < pumpkin.required) short = Math.max(short, pumpkin.size);
      if (!within(keeper, pumpkin.x, pumpkin.z, 9)) continue;
      if (pumpkin.size === 2) giant = true; else if (pumpkin.size === 1) big = true; else small = true;
    }
    if (this.fresh('giant', giant) || this.held('giant.short', short === 2, SHORT_HANDED)) this.once('hint.pumpkin.giant', 'hint');
    if (this.fresh('big', big) || this.held('big.short', short === 1, SHORT_HANDED)) this.once('hint.pumpkin.big', 'hint');
    if (this.fresh('small', small && !giant && !big) && this.night <= 2 && !this.tonight.has('pumpkin') && world.pumpkins.delivered === 0 && this.speak('hint.pumpkin', 'hint')) this.tonight.add('pumpkin');
  }

  /** An old lantern, thorns, water and, on the last night, the beacon. */
  private lookAtSights(world: NightWorld): void {
    const { keeper, map } = world;
    const lantern = world.lanterns.list.some(spot => spot.open && !spot.beacon && within(keeper, spot.x, spot.z, 8));
    if (this.fresh('lantern', lantern) && world.crew.followers.length >= 2 && !this.session.has('lantern.2') && this.speak('hint.lantern', 'hint', 30)) {
      this.session.add(this.session.has('lantern.1') ? 'lantern.2' : 'lantern.1');
    }
    const ward = world.lanterns.list.some(spot => spot.open && spot.ward && within(keeper, spot.x, spot.z, 9));
    if (this.fresh('ward', ward)) this.once('hint.ward', 'hint');
    if (this.session.has('story.jack.eye') && !this.session.has('jack.eye.said') && (this.cooldowns.get('story.jack.eye') ?? 0) <= this.clock && this.narrator.say('story.jack.eye', { priority: 'hint' })) this.session.add('jack.eye.said');
    if (this.fresh('post', within(keeper, SCARECROW.x, SCARECROW.z, 15), FRESH_STORY)) this.once('story.post', 'hint');
    if (this.fresh('doorstep', world.pumpkins.list.some(pumpkin => pumpkin.patch === 'doorstep' && pumpkin.state === 'rest' && within(keeper, pumpkin.x, pumpkin.z, 10)))) this.once('hint.doorstep', 'hint');
    if (this.fresh('thorns', world.brambles.list.some(bramble => !bramble.gate && bramble.open && within(keeper, bramble.x, bramble.z, 9)))) this.once('hint.thorns', 'hint');
    this.lookAtThornwood(world);
    this.lookAtHomes(world);
    this.lookAtPuzzles(world);
    if (this.fresh('water', !!map.surfaceWaterAt(keeper.x, keeper.z, 2.5) && !map.inRiver(keeper.x, keeper.z, 4))) this.once('hint.water', 'hint');
    const beacon = world.lanterns.beacon;
    if (beacon?.open && this.night >= HOURS && within(keeper, beacon.x, beacon.z, 18) && !this.tonight.has('beacon')) {
      // First sight of the cold Hallow-fire: how many it takes. (Not `story.hollow`, "There it stands in the Hallow-fire":
      // since Oct 14 2026 the thief no longer looms there before it is lit; it arrives as the fire catches.)
      if (this.speak('hint.beacon.near', 'alert', 0, 'cold')) this.tonight.add('beacon');
    }
  }

  /**
   * A lane puzzle's shrine still shut, come upon: what it wants, once (Oct 12 2026: they had no word at all; one line each,
   * at hint priority, so it counts in the hour's allowance like any other).
   */
  private lookAtPuzzles(world: NightWorld): void {
    const keeper = world.keeper, puzzle = world.puzzles.list.find(spot => !spot.open && within(keeper, spot.plan.x, spot.plan.z, 9));
    const line = puzzle ? `hint.puzzle.${puzzle.plan.kind}` : '';
    if (this.fresh('puzzle', !!puzzle) && puzzle && this.narrator.has(line)) this.once(line, 'hint');
  }

  /**
   * The Thornwood's gates (shut until their hour; then how big a crowd they take), the river, and the teacup that
   * crosses it (pushable once Well Lane is open).
   */
  private lookAtThornwood(world: NightWorld): void {
    const { keeper, map, teacup } = world;
    const gate = world.brambles.list.find(spot => spot.gate && !spot.cleared && within(keeper, spot.x, spot.z, 10));
    if (this.fresh('gate', !!gate) && gate) {
      if (gate.sealed) this.once('hint.gate.sealed', 'hint');
      else if (world.survivors < gate.required) this.hourly('hint.gate.small');
      else this.once('hint.gate.open', 'hint');
    }
    const river = map.riverAt(keeper.x, keeper.z, 12);
    // Its word is about the teacup, which only floats in the last hour (`Teacup.inSeason`): before then, say nothing.
    if (this.fresh('river', !!river && river.distance < 10 && !teacup.farSide(keeper.x, keeper.z)) && this.night >= HOURS) this.once('hint.river', 'hint');
    const cup = teacup.load;
    const atCup = teacup.stage === 'land' && !cup.locked && within(keeper, cup.x, cup.z, 8);
    if (this.fresh('cup', atCup) && (this.session.has('hint.river') || this.night >= HOURS)) this.once('hint.teacup.push', 'hint');
  }

  /** Passing a home the thief left dark: how its light comes back (once a session). */
  private lookAtHomes(world: NightWorld): void {
    if (this.session.has('hint.home.dark')) return;
    const keeper = world.keeper, dark = world.homes.find(home => !home.lit && within(keeper, home.x, home.z, 9));
    if (this.fresh('home', !!dark) && dark) this.once('hint.home.dark', 'hint');
  }

  /** The first time the Keeper reaches a place, a little of its story (remembered between visits). */
  private lookAtPlaces(world: NightWorld): void {
    const keeper = world.keeper;
    const place = PLACES.find(spot => !this.places.has(spot.id) && within(keeper, spot.x, spot.z, spot.radius));
    // (Only on arriving: told a minute after, standing about, it is not about anything.)
    if (!this.fresh('place', !!place, FRESH_PLACE) || !place || !this.speak(place.id, 'chatter', 0, place.id === 'place.hollow' ? 'cold' : 'warm')) return;
    this.places.add(place.id);
    saveSet(PLACES_KEY, this.places);
  }

  /**
   * The first new Wicks out on the rally (`Rally`): they come out to meet the Keeper, and lit lanterns help. Once a
   * session (counted once it is heard), while they are seen walking: a reaction to what is happening, said like the
   * others (story priority, `REACTION`: it waits behind a line and is dropped if it cannot start soon, then asked again
   * while new Wicks still walk). As a hint it never came: a hint waits 24 s after a joke, the thief's far calls and the
   * mimic took the gaps, and by then the Wicks had joined the Keeper (a test of the eight o'clock hour).
   */
  private watchRally(world: NightWorld): void {
    if (this.session.has('hint.rally')) return;
    if (this.narrator.line === 'hint.rally') { this.session.add('hint.rally'); return; }
    if (!world.rally.out || !this.narrator.has('hint.rally')) return;
    if (world.crew.wicks.some(wick => wick.rallying && wick.state === 'idle' && wick.stateTime > 3 && !inHearthGlow(world.map, wick.x, wick.z))) this.narrator.say('hint.rally', { priority: 'story', fresh: REACTION });
  }

  /** At most once an hour. */
  private hourly(id: string): void {
    if (this.tonight.has(id)) return;
    if (this.speak(id, 'hint')) this.tonight.add(id);
  }

  /** Once per session. */
  private once(id: string, priority: Priority): void {
    if (this.session.has(id)) return;
    if (this.speak(id, priority)) this.session.add(id);
  }

  /** True while `near` holds and it began to hold no more than `window` seconds ago: the Keeper just came upon it. */
  private fresh(kind: string, near: boolean, window = FRESH): boolean {
    return this.since(kind, near) <= window;
  }

  /** True once `holds` has held for `seconds` on end (and for as long as it goes on holding). */
  private held(kind: string, holds: boolean, seconds: number): boolean {
    const time = this.since(kind, holds);
    return time >= seconds && time < Infinity;
  }

  /** Seconds `holds` has held on end (Infinity while it does not). */
  private since(kind: string, holds: boolean): number {
    if (!holds) { this.reached.delete(kind); return Infinity; }
    const since = this.reached.get(kind);
    if (since === undefined) { this.reached.set(kind, this.clock); return 0; }
    return this.clock - since;
  }

  /** An alarm that can wait is not said over a line, nor on its very heels. */
  private mayAlarm(): boolean { return !this.narrator.speaking && this.narrator.quietFor >= BREATH; }

  /**
   * Speak if the narrator lets us, this line's own cooldown has passed and, for a hint or an aside, the hour still has
   * one in it and the last line has been left its quiet (`AFTER`; the story's own beats said as hints are not held to
   * either); true when spoken.
   */
  private speak(id: string, priority: Priority, cooldown = 0, tone: 'warm' | 'cold' = 'warm'): boolean {
    if ((this.cooldowns.get(id) ?? -Infinity) > this.clock) return false;
    if (!this.narrator.has(id)) return false;
    const aside = (priority === 'hint' || priority === 'chatter') && !id.startsWith('story.');
    if (aside && this.spent[priority] >= ALLOWANCE[priority][Math.min(this.night, ALLOWANCE[priority].length) - 1]) return false;
    if (aside && this.narrator.quietFor < Math.max(AFTER[priority], AFTER[this.narrator.lastSpoken])) return false;
    const cap = ALARMS[id], said = this.alarms.get(id) ?? 0;
    if (cap !== undefined && said >= cap) return false;
    if (!this.narrator.say(id, { priority, tone })) return false;
    if (aside) this.spent[priority]++;
    if (cap !== undefined) this.alarms.set(id, said + 1);
    // Alerts keep their pace; hints and jokes thin out as the hours go by.
    if (cooldown > 0) this.cooldowns.set(id, this.clock + cooldown * (priority === 'alert' ? 1 : this.thin));
    return true;
  }
}
