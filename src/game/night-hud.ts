import { chapters } from '../story/melody.js';
import { NIGHT } from '../config.js';
import type { NightWorld } from './night-world.js';
import type { Hud } from '../ui/hud.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { Prompt } from '../ui/prompts.js';
import type { NightGuide } from '../story/night-guide.js';
import type { FinalBattle } from './final-battle.js';
import type { GloamBattle } from './gloam-battle.js';
import type { HourEnding } from './hour-ending.js';
import { COACH, DodgeCoach } from './dodge-coach.js';
import { PuzzlePrompt } from './puzzle-prompt.js';
import { GOAL_ICON, HourGoals, type HourGoal } from './hour-goal.js';
import { HOURS, roundTitle, tollWord } from '../story/hours.js';
import { KEEPSAKES } from '../items/keepsake-plan.js';
import type { Phase } from './director.js';
import type { CrewInput } from '../input/crew-input.js';

/** What the HUD reads off the Director each frame (`NightHud`). */
export interface NightHudHost {
  readonly world: NightWorld;
  readonly hud: Hud;
  readonly view: FollowCamera;
  readonly input: CrewInput;
  readonly battle: FinalBattle;
  readonly lair: GloamBattle;
  readonly guide: NightGuide;
  readonly hourEnding: HourEnding;
  /** The night's phase; whether a story moment plays, the player may act, a card is up. */
  readonly phase: Phase;
  readonly cutscene: boolean;
  readonly playable: boolean;
  /** A boss's fight is under way (its scenes too), or in play (`Director.inBossFight`, `bossFightOn`). */
  readonly inBossFight: boolean;
  readonly bossFightOn: boolean;
  readonly cardShown: boolean;
  /** The hour ended early (home with its goal done). */
  readonly early: boolean;
  /** From the run's progress: won (the Heart home), Ingrid found, the Gloam beaten; keepsakes in the book. */
  readonly runWon: boolean;
  readonly found: boolean;
  readonly gloamBeaten: boolean;
  readonly keepsakes: number;
  hitStop(seconds: number, scale: number, ease: boolean): void;
}

/**
 * The night's HUD fed from the world each frame (out of the Director, Oct 14 2026 refactor): the crew (the Keeper's
 * life), the clock, the keepsakes, the map, the hour's goal (`HourGoals`: worked out here, its rows, pins and the
 * views' outlines, `NightWorld.goalTargets`), the end-hour action, the battle bar, the roll's lesson and the
 * middle prompt (a lane puzzle, or why the last hour's teacup waits).
 */
export class NightHud {
  /** The hour's goals, and the goal as last worked out (null until the night's first frame). */
  readonly goals = new HourGoals();
  goal: HourGoal | null = null;
  private readonly dodge = new DodgeCoach();
  private readonly puzzlePrompt = new PuzzlePrompt();
  /** Why the last hour's teacup will not take the Keeper across yet (`ferryPrompt`), and the count it was written for. */
  private ferryWait: Prompt | null = null;
  private ferryLeft = -1;
  /** A boss's fight was on last frame (the crew count switches to its arena's). */
  private fighting = false;

  constructor(private readonly host: NightHudHost) {}

  /** A new hour: its goals from the start. */
  begin(night: number): void { this.goals.begin(this.host.world, night); this.goal = null; this.host.hud.resetCrew(); }

  update(): void {
    const { world, hud, hourEnding } = this.host, clock = world.clock;
    // (In a boss's fight the Wicks in its arena are all the life there is, those shut out or waiting at Old Jack cannot
    // come: "5 / 60" read as sixty to lose. Switching counts is no loss to shake the count for. Oct 15 2026 review.)
    const fighting = this.host.bossFightOn;
    if (fighting !== this.fighting) { this.fighting = fighting; hud.resetCrew(); }
    const down=world.crew.downCount(fighting);
    const active=fighting?world.crew.litInFight:world.crew.lit;
    hud.setCrew(active,Math.min(active,world.crew.followers.length),down+(fighting?0:world.hearth.waiting));
    if(world.valley)hud.setClock(clock.night,world.valley.water+' / 5',world.valley.water/5,false);
    else hud.setClock(clock.night, clock.label, clock.progress, clock.progress >= NIGHT.warningAt);
    hud.setKeepsakes(this.host.keepsakes, KEEPSAKES.length);
    // (No work labels under an hour's title card: they read through it.)
    hud.updateNavigation(world, this.host.view, this.host.phase === 'night' && !this.host.cutscene && !this.host.cardShown, this.host.input.pointer.valid && this.host.input.aimSource === 'mouse' &&
      !this.host.input.draggingCamera && world.route.hover==='gift' ? this.host.input.pointer : null,this.host.input);
    hud.setBattle(this.host.bossFightOn);
    const q=world.valley;
    if(q){
      hud.setEndHour(false,false,0);hud.setGoalRows(q.rows);
      hud.setGoals(q.complete?null:[q.target],q.id==='cross'||q.id==='return'?'teacup':'lantern');
      hud.setMission(q.title,q.label,false,q.complete);
      hud.setGoalProgress(Math.round(q.progress*100),q.progress>0?100:0);
      hud.valleyHelp(q,this.host.input,!this.host.cutscene&&!this.host.cardShown);
      return;
    }
    this.mission();
    // (The Wicks still out are only counted while the End hour action is offered: it scans the whole crew.)
    const endable = this.host.playable && !this.host.inBossFight && hourEnding.available(world, this.goal);
    hud.setEndHour(endable, hourEnding.remaining >= 0, endable ? hourEnding.outside(world) : 0);
    this.foe();
    this.coachDodge();
    this.promptPuzzle();
  }

  /** The hour's goal (at the right of the view), its progress, and its marks on the map. */
  private mission(): void {
    const { world, hud, battle, lair, hourEnding, phase } = this.host;
    const night = world.clock.night;
    if (phase !== 'night') { world.clearGoalTargets(); hud.setGoalRows(null); }
    if (phase === 'midnight') {
      if (this.host.early) hud.setMission('The hour is done', 'The Kottar are home', false, true);
      else hud.setMission('The bell tolls', 'Into the tree\'s glow!', true);
      hud.setGoalProgress(0, 0); return;
    }
    if (phase === 'dawn') { hud.setMission('Dawn', 'The star is home'); hud.setGoalProgress(0, 0); return; }
    if (battle.state !== 'off' || (world.beaconLit && !world.route.enabled && !world.route.done && !this.host.runWon)) { hud.setGoalRows(null); battle.mission(); return; }
    if (lair.state !== 'off') { hud.setGoalRows(null); lair.mission(); return; }
    const goal = this.goal = this.goals.update(world, this.host.found, this.host.gloamBeaten);
    // Two goals: each its own row (both must be done to finish the hour); one: the single line with its progress.
    hud.setGoalRows(goal.done || world.clock.progress >= NIGHT.warningAt ? null : goal.rows);
    hud.setGoals(goal.done ? null : goal.marks, GOAL_ICON[goal.kind], goal.done ? null : goal.also);
    this.outline(goal);
    if (world.clock.progress >= NIGHT.warningAt && hourEnding.remaining < 0 && goal.done) {
      // (A lit ward keeps its Wicks safe too: `NightWorld.safeAtTheBell`.)
      hud.setMission(`The bell strikes ${tollWord(night)}`, world.wardsLit > 0 ? 'Every Kottar home, or by a lit ward!' : 'Every Kottar home!', true);
      hud.setGoalProgress(0, 0); return;
    }
    if (goal.done) {
      const outside = hourEnding.outside(world), count = Math.ceil(hourEnding.remaining);
      const text = hourEnding.remaining < 0 ? 'Back to the tree to end the hour'
        : outside > 0 ? `Ending in ${count}… ${outside} Kottar still out` : `Ending in ${count}…`;
      hud.setMission(chapters[night-1]?.clue || 'Goal done!', text, outside > 0, true);
      hud.setGoalProgress(0, 0); return;
    }
    // (Short, Oct 11 2026, Ricardo: "Could we shorten the quest names/labels?": the hour, and what to do; the map marks where.)
    const r=world.route;
    const guard=r.active&&!r.escort&&r.hour!==1&&!r.winding&&!(r.hour===3&&r.progress>=4);
    const title=r.hour===1?'Stop the cart':r.title+(guard?' · Guard '+r.guard+'/'+r.maxGuard:'');
    hud.setMission(world.route.active?title:night<=4 ? chapters[night-1].name+' · '+world.melody.notes+'/4' : night===5 ? chapters[4].name : 'Another Christmas Eve', goal.text);
    hud.setGoalProgress(goal.rows.length > 1 ? 0 : goal.have, goal.rows.length > 1 ? 0 : goal.need);
  }

  /** What the views outline for the hour's goal (`NightWorld.goalTargets`): nothing once it is done. */
  private outline(goal: HourGoal): void {
    const world = this.host.world, targets = world.goalTargets;
    if (goal.done) { world.clearGoalTargets(); return; }
    targets.pumpkins = goal.kind === 'pumpkins' || goal.kind === 'grow';
    targets.lantern = goal.lantern; targets.bramble = goal.bramble;
    targets.teacup = goal.kind === 'teacup' || goal.kind === 'cross';
    targets.millstone = goal.kind === 'stone';
  }

  /** The battle bar: the Snuffer's straw in the battle; else the Gloam's burns while it is close and hunting (or holds a Kottar). */
  private foe(): void {
    const { world, hud } = this.host;
    if (this.host.phase !== 'night' || this.host.cutscene) { hud.setFoe(null); return; }
    const fight = this.host.battle.foeBar() ?? this.host.lair.foeBar();
    if (fight) { hud.setFoe(fight); return; }
    if (world.gloam.beaten) { hud.setFoe(null); return; }
    const gloam = world.gloam, keeper = world.keeper;
    const near = (gloam.x - keeper.x) ** 2 + (gloam.z - keeper.z) ** 2 < 30 * 30;
    const hunting = gloam.state === 'stalk' || gloam.state === 'windup' || gloam.state === 'lunge' || gloam.state === 'charge';
    if (gloam.present && !gloam.leaving && near && (hunting || gloam.carried.length > 0 || gloam.burning > 0.05)) {
      const status = gloam.carried.length ? (gloam.struggle > 0.05 ? 'Keep playing! It\'s wriggling free!' : 'Play the snow globe to pull it free!')
        : gloam.state === 'charge' ? 'It charges! Throw Kottar at it!' : gloam.burning > 0.05 ? 'The ice is breaking!' : 'Hunting';
      hud.setFoe({ name: 'Nystan', health: gloam.fearHealth, phases: 0, captives: gloam.carried.length, struggle: gloam.struggle, status, hot: gloam.burning > 0.05 });
      return;
    }
    hud.setFoe(null);
  }

  /** The roll's lesson: while a blow is coming at the little Keeper, its keys in the middle of the view (`DodgeCoach`). */
  private coachDodge(): void {
    const { world, hud } = this.host;
    if (this.host.phase !== 'night' || this.host.cutscene) { hud.setPrompt('danger', null); return; }
    const menace = Math.min(world.gloam.present ? world.gloam.menace : Infinity, world.snuffer.present ? world.snuffer.menace : Infinity, world.brood.menace);
    const lesson = this.dodge.update(menace, world.keeper.rolling > 0, this.host.guide.knows('roll'));
    hud.setPrompt('danger', lesson.prompt);
    // (The first blow ever: time slows until they roll, the keys throbbing in the middle of the view.)
    if (lesson.slow) this.host.hitStop(0.12, COACH.slow, true);
  }

  /**
   * A sealed lane puzzle near the Keeper: what it wants, as the quietest middle prompt (not in a fight). At the last
   * hour's teacup while its crossing waits for the lanterns, why it will not go (in the same slot: no puzzle is near).
   */
  private promptPuzzle(): void {
    const { world, hud } = this.host, playing = this.host.phase === 'night' && !this.host.cutscene && !this.host.inBossFight;
    if(playing&&world.route.active){hud.setPrompt('puzzle',null);return;}
    if (playing && this.goal?.kind === 'tune' && world.melody.nearTree(world.keeper, world.hearth)) {
      hud.setPrompt('puzzle', {main:{action:'call',hold:true,text:'Wind the clock'}});
      return;
    }
    hud.setPrompt('puzzle', (playing ? this.ferryPrompt() : null) ?? this.puzzlePrompt.for(playing ? world.puzzles.nearest() : null));
  }

  /** The Keeper at the teacup's step on the tree's side while lanterns there are still dark: light them first. */
  private ferryPrompt(): Prompt | null {
    const world = this.host.world, cup = world.teacup, step = cup.steps[0], keeper = world.keeper;
    if (!world.crossingShut || cup.stage !== 'moored' || cup.side !== 0 || (keeper.x - step.x) ** 2 + (keeper.z - step.z) ** 2 > 4.5 * 4.5) return null;
    const left = world.lanternsLeft;
    if (left !== this.ferryLeft || !this.ferryWait) {
      this.ferryLeft = left;
      this.ferryWait = { main: { text: 'Light every lantern first' }, extra: { text: `${left} ${left === 1 ? 'lantern' : 'lanterns'} still dark` } };
    }
    return this.ferryWait;
  }
}
