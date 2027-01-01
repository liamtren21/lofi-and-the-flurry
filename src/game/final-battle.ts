import { SNUFFER } from '../config.js';
import type { BossHost } from './boss-host.js';
import type { Foe } from '../ui/hud.js';
import { SnufferDialogue } from '../story/snuffer-dialogue.js';
import { Cutscene } from '../cinematic/cutscene.js';
import { snufferWakes, snufferPhase } from '../cinematic/snuffer-scenes.js';
import { LOOM } from '../world/landmarks.js';
import type { SnufferBoss, SnufferCall } from '../snuffer/snuffer-boss.js';

/**
 * How the play camera watches the Snuffer (`FollowCamera.watch`): its focus leaning this far toward it, the lens this
 * much further off and looking this far up (Oct 13 2026: five metres further, low as the fight's lens now stands, it was
 * small behind its fire; nearer, looking up as play's lens does, its hat left the frame).
 */
const WATCH = { lean: 0.3, back: 2.5, lookUp: 0.16 } as const;

/** What the battle needs from the Director that runs it: a boss's host, and the finale to hand over to. */
export interface BattleHost extends BossHost {
  /** Beaten and drifted back into the fire: the finale plays. */
  finale(): void;
  /** The fight is on (its scene over): where a lost one is tried again (`Director.keepFight`). */
  begun(): void;
}

/**
 * The final battle against the Snuffer, as the night runs it (the fight itself is `SnufferBoss`): the Hallow-fire caught,
 * it wakes in a cutscene (`snufferWakes`), the battle starts with its name across the view, each burned third plays its
 * short blaze scene, and beaten it hands over to the finale. It owns the Snuffer's dialogue, the battle bar, the goal
 * card and the music's tension while it lasts. The Director asks it whether it is `off`, `waking` or `on`.
 */
export class FinalBattle {
  state: 'off' | 'waking' | 'on' = 'off';
  readonly dialogue: SnufferDialogue;
  private shownPhase = 0;
  /** The third of its straw the next fight starts at (a lost fight tried again keeps the thirds it burned). */
  resumeAt = 0;
  /** The battle bar's words, written into one object (it is set every frame). */
  private readonly foe: Foe = { name: 'The Frost', health: 1, phases: SNUFFER.phases, captives: 0, struggle: 0, status: '', hot: false };
  private readonly mark = [{ x: 0, z: 0 }];

  constructor(private readonly host: BattleHost) {
    this.dialogue = new SnufferDialogue(host.narrator);
  }

  /** The beacon caught: the clock stops (no bell in the battle) and the Snuffer wakes in the fire's glow. */
  wake(): void {
    const { world, view } = this.host;
    this.state = 'waking';
    world.clock.running = false;
    world.stopRinging();
    // (Whatever Granny was saying stops: it is the thief's scene now.)
    this.host.narrator.stop();
    // The follow camera turns to face it now, behind the scene, so the scene hands back to a view of it; the arena's
    // thorns are built as the scene starts, not as the fight does.
    view.face(Math.atan2(LOOM.x - world.keeper.x, LOOM.z - world.keeper.z));
    world.expectArena(world.snufferArena);
    this.host.play(new Cutscene(snufferWakes(this.host.kit()), { letterbox: true, skippable: true, handBack: 1.2, onEnd: () => this.start() }));
  }

  private start(): void {
    if (this.state !== 'waking') return;
    const { world, view, narrator, hud } = this.host;
    this.state = 'on';
    this.shownPhase = this.resumeAt; this.dialogue.begin();
    world.beginBattle(LOOM.x, LOOM.z, this.resumeAt);
    this.resumeAt = 0;
    this.host.begun();
    // The middle shot, low enough to see up a towering foe (the watch stands it further off and leans it toward it).
    view.setZoom(1);
    view.watch(LOOM.x, LOOM.z, WATCH.lean, WATCH.back, WATCH.lookUp);
    narrator.stop();
    hud.announce('The Frost', 'The star is trapped inside', 'foe');
  }

  /**
   * Each frame of the battle: its dialogue, the camera keeping the Snuffer in view, a burned third's blaze scene, and,
   * beaten and back in the fire, the finale. True when it took the frame (a scene began or the battle ended).
   */
  update(dt: number): boolean {
    const { world, view, narrator } = this.host, boss = world.snuffer;
    this.dialogue.update(dt, boss);
    view.watch(boss.x, boss.z, WATCH.lean, WATCH.back, WATCH.lookUp);
    if (boss.state === 'blaze' && boss.phase > this.shownPhase) {
      this.shownPhase = boss.phase;
      this.host.resetTime();
      world.stopRinging();
      narrator.stop();
      this.host.play(new Cutscene(snufferPhase(this.host.kit(), boss), { letterbox: true, skippable: true, handBack: 1.1,
        onEnd: () => { boss.finishBlaze(); this.dialogue.afterScene(); } }));
      return true;
    }
    if (!boss.finished) return false;
    this.stop();
    this.host.finale();
    return true;
  }

  /** The battle is over (won, lost, or the hour left): the Snuffer gone, the camera and the HUD back to the night's. */
  stop(): void {
    if (this.state === 'off') return;
    this.state = 'off';
    // (Out of any hit-stop or slow motion the battle left running.)
    this.host.resetTime();
    this.host.world.endBattle();
    this.host.view.watch(null);
    this.host.view.setZoom(1);
    this.host.hud.setFoe(null);
    // (Its barks are done with: their decoded takes may go.)
    this.dialogue.release();
  }

  /**
   * What the Snuffer just did: its own words (`SnufferDialogue`), and the big moments landing with weight: a heartbeat
   * of stillness as it topples or its coat catches, a long slow breath as the last of its straw burns (and the banner).
   */
  call(kind: SnufferCall): void {
    this.dialogue.event(kind);
    const host = this.host;
    if (kind === 'topple') host.hitStop(0.07, 0.4);
    else if (kind === 'thump') host.hitStop(0.08, 0.1);
    else if (kind === 'blaze') host.hitStop(0.2, 0.05);
    else if (kind === 'snag' || kind === 'reel' || kind === 'gloat') host.hitStop(0.07, 0.1);
    else if (kind === 'defeated') { host.hitStop(1.5, 0.22, true); host.hud.announce('Gunnar is free', 'Take the star home', 'victory'); }
  }

  /** The battle bar while it is on (null when there is no Snuffer to show): its straw and what to do about it now. */
  foeBar(): Foe | null {
    const boss = this.host.world.snuffer;
    if (this.state !== 'on' || !boss.present) return null;
    const foe = this.foe;
    foe.health = boss.health; foe.status = status(boss); foe.hot = boss.exposed;
    return foe;
  }

  /**
   * The goal card and map mark while it lasts: one steady line and how much of its straw has burned (Oct 10 2026,
   * Ricardo: the card "changes all the time" in the battle; what to do this moment is the battle bar's).
   */
  mission(): void {
    const { world, hud } = this.host, boss = world.snuffer, burned = Math.round((1 - boss.health) * 100);
    this.mark[0].x = boss.x; this.mark[0].z = boss.z;
    hud.setGoals(boss.present ? this.mark : null);
    world.clearGoalTargets();
    hud.setMission('The Frost', 'Free Gunnar from the ice', false);
    hud.setGoalProgress(burned, 100);
  }

  /** The music's tension while the Snuffer fights (null when it is not about). */
  tension(): number | null {
    const boss = this.host.world.snuffer;
    if (!boss.present || boss.state === 'defeated') return null;
    const attacking = boss.state === 'dive' || boss.state === 'hush' || boss.state === 'grab' || boss.state === 'sweepWindup' || boss.state === 'draw';
    return 0.38 + boss.phase * 0.12 + (attacking ? 0.2 : 0);
  }
}

/** What the Snuffer is doing, in a few words for the battle bar (what to do about it). */
function status(boss: SnufferBoss): string {
  switch (boss.state) {
    case 'toppled': return 'It is down: throw your Kottar, then back away!';
    case 'snagged': return 'Its arm is stuck: throw your Kottar!';
    case 'reeling': return 'It stumbles: throw your Kottar!';
    case 'exposed': return 'Cracked ice: throw your Kottar!';
    case 'gloat': return 'It gloats, bare: throw your Kottar!';
    case 'scorched': return 'The frost is melting!';
    case 'sweepWindup': return 'Its sleeve draws back: glide!';
    case 'grabWindup': case 'grab': return 'Its long arm: get out of its line!';
    case 'hushWindup': case 'hush': return 'The hush: glide through the ring!';
    case 'drawWindup': case 'draw': return 'It draws your Kottar in: glide aside, or throw one in its mouth!';
    case 'rise': case 'dive': return 'Its shadow is on you: run or glide!';
    case 'blaze': return 'The ice gives way!';
    case 'defeated': return 'The ice is breaking!';
    default: return !boss.wary ? (boss.phase < SNUFFER.wary.from ? 'Wrapped in ice: lure it through the fire' : 'It forgot the fire: lure it through!')
      : 'It keeps clear of the fire: make its long arm miss, or glide through a blow';
  }
}
