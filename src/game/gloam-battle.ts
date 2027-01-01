import { GLOAM } from '../config.js';
import type { BossHost } from './boss-host.js';
import type { Foe } from '../ui/hud.js';
import { Cutscene } from '../cinematic/cutscene.js';
import { gloamDefeat, gloamLair } from '../cinematic/gloam-scenes.js';
import { GLOAM_ARENA, LAIR_CREW } from '../world/landmarks.js';
import type { GloamCall } from '../gloam/gloam.js';

/** What the fight needs from the Director that runs it: a boss's host, and what to do once it is beaten. */
export interface LairHost extends BossHost {
  /** It is beaten and gone (the run remembers; Ingrid's door is free). */
  won(): void;
  /** Beaten, before its end scene: kept at once, so a tab closed (or quit) during the scene keeps the win. */
  beaten(): void;
  /** The fight is on (its scene over): where a lost one is tried again (`Director.keepFight`). */
  begun(): void;
}

/** Ingrid's words in the fight (said once each per fight, the first time it happens). */
const WORDS = { dazed: 'hint.gloam.dazed', pounce: 'hint.gloam.pounce', rage: 'hint.gloam.rage' } as const;
/** The play camera watching it: leaning a quarter of the way toward it, a little further back (the ring fences it in). */
const WATCH = { lean: 0.25, back: 2.5 } as const;

/**
 * The Gloam's fight at the Old Well (Oct 10 2026, Ricardo: "The Gloam should be a boss battle, like the Scarecrow. Once
 * we beat him, he's gone. And his spawnlings as well. So midway the adventure… with some battle-arena"), as the night
 * runs it (the fight itself is the Gloam's `fight` mode): from nine o'clock, Well Lane's thorns burned, the Keeper
 * stepping into the Old Well's clearing wakes it (`gloamLair`: it drops out of its web over the well, the thief's
 * thorns close round the clearing); its hide turns every Wick until it is dazed by a charge or a pounce that missed; it
 * rages at each burned third; beaten, it burns away (`gloamDefeat`), its brood with it, and Granny's door is free. It
 * owns the fight's battle bar, goal card and music. The Director asks whether it is `off`, `waking`, `on` or `ending`.
 */
export class GloamBattle {
  state: 'off' | 'waking' | 'on' | 'ending' = 'off';
  private readonly said = new Set<string>();
  private readonly foe: Foe = { name: 'Nystan', health: 1, phases: 3, captives: 0, struggle: 0, status: '', hot: false };
  private readonly mark = [{ x: 0, z: 0 }];
  private beatenFor = 0;
  /** The third of it the next fight starts at (a lost fight tried again keeps the thirds it burned). */
  resumeAt = 0;

  constructor(private readonly host: LairHost) {}

  /** Its fight is due (`ready`): the Keeper has stepped well into the Old Well's clearing. */
  inLair(): boolean {
    const keeper = this.host.world.keeper, reach = GLOAM_ARENA.radius - 4.2;
    if ((keeper.x - GLOAM_ARENA.x) ** 2 + (keeper.z - GLOAM_ARENA.z) ** 2 >= reach * reach || keeper.aboard) return false;
    // (Not for less of a crew than its goal asks for: the goal said "Grow to 12 Wicks" while four walked in and woke it.
    // Counted last: it walks the whole crew, and this is asked every frame of three hours.)
    return this.host.world.survivors >= LAIR_CREW;
  }

  /** It wakes: the clock stops, the night holds still for its crawl out from behind the Well House, and the thorns close round. */
  wake(): void {
    const { world, view } = this.host, keeper = world.keeper;
    this.state = 'waking';
    world.clock.running = false;
    world.stopRinging();
    // Make sure the Keeper and every following Wick stand well inside the ring before the thorns close behind them.
    const dx = keeper.x - GLOAM_ARENA.x, dz = keeper.z - GLOAM_ARENA.z, dist = Math.hypot(dx, dz), maxDist = GLOAM_ARENA.radius - 3.2;
    if (dist > maxDist && dist > 1e-3) {
      keeper.x = keeper.px = GLOAM_ARENA.x + dx / dist * maxDist;
      keeper.z = keeper.pz = GLOAM_ARENA.z + dz / dist * maxDist;
    }
    this.gatherInside(keeper.x, keeper.z);
    world.expectArena(GLOAM_ARENA);
    // Away scouts slip off (no spiderling in its fight); the follow camera turns to face the far side of the ring.
    world.brood.withdraw();
    view.face(Math.atan2(GLOAM_ARENA.x - keeper.x, GLOAM_ARENA.z - keeper.z));
    this.host.play(new Cutscene(gloamLair(this.host.kit(), GLOAM_ARENA), { letterbox: true, skippable: true, handBack: 1.2, onEnd: () => this.start() }));
  }

  private start(): void {
    if (this.state !== 'waking') return;
    const { world, view, hud, narrator } = this.host;
    this.state = 'on'; this.said.clear(); this.beatenFor = 0;
    world.beginGloamFight(GLOAM_ARENA, this.resumeAt);
    this.resumeAt = 0;
    this.host.begun();
    view.setZoom(1);
    view.watch(world.gloam.x, world.gloam.z, WATCH.lean, WATCH.back);
    narrator.stop();
    hud.announce('Nystan', 'Trouble at the well', 'foe');
  }

  /**
   * Each frame of the fight: the camera keeping it in view and, beaten, its end (`gloamDefeat`) once its shriek has
   * rung out. True when it took the frame (the end scene began).
   */
  update(dt: number): boolean {
    if (this.state !== 'on') return false;
    const { world, view } = this.host, gloam = world.gloam;
    const pouncing = gloam.state === 'pounce', lift = Math.min(1, gloam.air / 3.5);
    const wx = pouncing ? gloam.x + (gloam.drop.x - gloam.x) * 0.45 : gloam.x;
    const wz = pouncing ? gloam.z + (gloam.drop.z - gloam.z) * 0.45 : gloam.z;
    view.watch(wx, wz, WATCH.lean + lift * 0.08, WATCH.back + lift * 1.6);
    if (gloam.state !== 'beaten') return false;
    if (this.beatenFor === 0) this.host.beaten();
    this.beatenFor += dt;
    if (this.beatenFor < 1.1) return false;
    this.state = 'ending';
    this.host.resetTime();
    this.host.narrator.stop();
    this.host.play(new Cutscene(gloamDefeat(this.host.kit()), { letterbox: true, skippable: true, handBack: 1.4, onEnd: () => this.finish() }));
    return true;
  }

  /**
   * Burned away: the ring withers, its brood is gone with it, the clock runs again, and the night goes on. The fight
   * stopped the clock but could start just before the bell: a win always leaves time to bring the crew home.
   */
  private finish(): void {
    const { world, view, hud } = this.host, clock = world.clock;
    world.endGloamFight(true);
    clock.elapsed = Math.min(clock.elapsed, Math.max(0, clock.duration - GLOAM.fight.after));
    clock.running = true;
    view.watch(null); view.setZoom(1);
    hud.setFoe(null);
    this.state = 'off';
    hud.announce('The well is clear', 'Ingrid can open her door', 'victory');
    this.host.won();
  }

  /** The night moved on mid-fight (a skipped hour, the title): out of it, the Gloam back to its hunting. */
  stop(): void {
    if (this.state === 'off') return;
    this.state = 'off';
    this.host.resetTime();
    this.host.world.endGloamFight(false);
    this.host.view.watch(null);
    this.host.hud.setFoe(null);
  }

  /**
   * The crew gathered round a spot a step from the Keeper at (x, z) toward the ring's middle, close enough in that the
   * whole crowd (`Crew.regroup` spirals it out, about 4 m for 60 Wicks) stands inside the thorns: gathered round the
   * Keeper themselves, a big crew's outer Wicks stood in or past the wall and were shut out of the fight.
   */
  private gatherInside(x: number, z: number): void {
    const { world } = this.host, ring = GLOAM_ARENA, count = world.crew.followers.length;
    const crowd = 0.9 + Math.sqrt(count + 1) * 0.42, room = Math.max(0, ring.radius - 2 - crowd);
    const dx = x - ring.x, dz = z - ring.z, dist = Math.hypot(dx, dz) || 1, at = Math.min(room, Math.max(0, dist - 1.1));
    world.crew.regroup(ring.x + dx / dist * at, ring.z + dz / dist * at, false, ring.x, ring.z, ring.radius + 2);
  }

  /** What the Gloam just did in its fight: Ingrid's word the first time, and the big moments landing with weight. */
  call(kind: GloamCall): void {
    if (this.state !== 'on') return;
    const host = this.host;
    if (kind === 'crash' || kind === 'land') { host.hitStop(0.09, 0.08); if (host.world.gloam.state === 'dazed') this.word('dazed'); }
    else if (kind === 'pounce') this.word('pounce');
    else if (kind === 'rage') { host.hitStop(0.3, 0.05); this.word('rage'); }
    else if (kind === 'beaten') { host.hitStop(1.3, 0.2, true); host.hud.announce('The yarn came loose', 'Nystan’s had enough', 'victory'); }
  }

  private word(kind: keyof typeof WORDS): void {
    const id = WORDS[kind], narrator = this.host.narrator;
    if (this.said.has(id) || !narrator.has(id)) return;
    if (narrator.say(id, { priority: 'alert', tone: 'cold' })) this.said.add(id);
  }

  /** The battle bar while it lasts: how much of it is left, and what to do about it now. */
  foeBar(): Foe | null {
    const gloam = this.host.world.gloam;
    if (this.state !== 'on' || !gloam.fight) return null;
    const foe = this.foe;
    foe.health = gloam.fightHealth; foe.status = status(gloam.state, gloam.fightPhase); foe.hot = gloam.state === 'dazed';
    return foe;
  }

  /** The goal card and map mark while it lasts (one steady line; what to do this moment is the battle bar's). */
  mission(): void {
    const { world, hud } = this.host, gloam = world.gloam, burned = Math.round((1 - gloam.fightHealth) * 100);
    this.mark[0].x = gloam.x; this.mark[0].z = gloam.z;
    hud.setGoals(this.mark);
    world.clearGoalTargets();
    hud.setMission('Nystan', 'Throw Kottar when Nystan is dizzy', false);
    hud.setGoalProgress(burned, 100);
  }

  /** The music's tension while it fights (null when it is not). */
  tension(): number | null {
    const gloam = this.host.world.gloam;
    if (this.state !== 'on') return null;
    const striking = gloam.state === 'charge' || gloam.state === 'pounce' || gloam.state === 'rage';
    return 0.4 + gloam.fightPhase * 0.12 + (striking ? 0.2 : 0);
  }
}

/** What the Gloam is doing, in a few words for the battle bar (what to do about it). */
function status(state: string, phase: number): string {
  switch (state) {
    case 'dazed': return 'Dazed! Throw your Kottar!';
    case 'charge': return 'It charges: roll out of its lane!';
    case 'pounce': return 'Its shadow is on you: roll out!';
    case 'rage': return 'It rages!';
    case 'beaten': return 'The ice is breaking!';
    default: return phase >= GLOAM.fight.pounce.from ? 'Its hide turns your Kottar: dodge, then strike' : 'Make it charge, glide aside, then strike';
  }
}
