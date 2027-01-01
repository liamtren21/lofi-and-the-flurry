import { Vector3 } from 'three';
import type { NightWorld } from './night-world.js';
import type { Wick } from '../crew/wick.js';
import type { Pumpkin } from '../items/pumpkin.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { CrewInput } from '../input/crew-input.js';
import type { Sfx } from '../audio/sfx.js';
import type { StoryScreen } from '../ui/story.js';
import type { ControlKind } from '../ui/hud.js';
import type { Prompt } from '../ui/prompts.js';
import type { Narrator } from '../story/narrator.js';
import type { Tonight } from '../cinematic/intro.js';
import { Cutscene, type SceneKit } from '../cinematic/cutscene.js';
import { firstTuneScene, friendScene, kindleScene, promiseScene } from '../cinematic/prologue-scenes.js';
import { reachablePumpkinSpawns } from '../items/pumpkin-placement.js';
import { LOOKS } from '../cinematic/grade.js';
import { clamp } from '../util/math.js';
import { LESSONS, STORY, storyHint, type StoryBeat, storyPrompt } from './story-lines.js';

interface PrologueParts {
  world: NightWorld;
  screen: StoryScreen;
  view: FollowCamera;
  input: CrewInput;
  sfx: Sfx | null;
  narrator: Narrator;
  kit: () => SceneKit;
  /** Hand a cutscene to the Director to play. */
  play: (cutscene: Cutscene) => void;
  onComplete: () => void;
  /** The press a lesson asks for, in the middle of the view (null clears it): the HUD's lesson prompt. */
  prompt: (prompt: Prompt | null) => void;
}

const distance = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
/** The Hearth burns this low before the first pumpkin: a few embers in the dark. */
const EMBERS = 0.12;
/** Lines to decode one beat before they are needed. */
const AHEAD: Partial<Record<StoryBeat, readonly string[]>> = {
  find: ['tut.tune', 'tut.friend', 'tut.lead'],
  lead: ['tut.throw', 'tut.home'],
  throw: ['tut.kindle', 'tut.awaken', 'tut.gather'],
  gather: ['tut.promise', 'night.start.1'],
};
/** Seconds a lesson may stall before Granny nudges, and between nudges. */
const NUDGE = [11, 16] as const;

/**
 * The tutorial that follows the opening cinematic. Each lesson completes on a real action (waiting never completes
 * one), and the story moments between them play as short cutscenes: Pip joining, the cold Hearth blazing back to
 * life on the first pumpkin, and the promise before the first night.
 */
export class Prologue {
  beat: StoryBeat = 'find';
  private pip: Wick | null = null;
  private pumpkin: Pumpkin | null = null;
  private age = 0;
  private chirpAt = 0;
  private joinedFor = 0;
  private noticeFor = 0;
  private nudgeAt: number = NUDGE[0];
  private cutting = false;
  private swallowed = false;
  private missedThrow = false;
  private staged = false;
  private active = false;
  /** The beat and control kind the lesson hint on screen was written for (null: write it again). */
  private hintBeat: StoryBeat | null = null;
  private hintControls: ControlKind | null = null;
  private readonly point = new Vector3();
  private readonly home = { x: 0, z: 0 };
  /** Where the Keeper walks in from in the cinematic, and where the lessons start. */
  private readonly from = [0.9, 43.6] as const;
  private readonly start = { x: 0, z: 38.5 };

  constructor(private readonly parts: PrologueParts) {}

  get canMove(): boolean { return this.active && !this.cutting && !STORY[this.beat].cutscene; }
  get canCall(): boolean { return this.canMove && (this.beat === 'tune' || this.beat === 'lead' || this.beat === 'throw' || this.beat === 'gather'); }
  get canThrow(): boolean { return this.canMove && this.beat === 'throw'; }
  /** A story cutscene of the prologue is playing. */
  get inCutscene(): boolean { return this.cutting; }

  /**
   * Set the yard after the theft: Old Jack down to embers and asleep, one small pumpkin along the path, Pip among his
   * roots, and the Keeper in the yard. Returns where the opening leaves the Keeper.
   */
  stage(): Tonight {
    const { world } = this.parts, hearth = world.map.hearth;
    world.begin({ night: 1, crew: 0, lanterns: [], finale: false, won: false });
    world.clock.running = false;
    world.crew.recruiting = false;
    world.setHearthKindle(EMBERS);
    // Old Jack sleeps without his Heart Lantern: lids all but shut over a few embers.
    world.hearth.awake = 0.12;
    // Until the Hearth is lit again, the lessons keep the cinematic's moonlit exposure.
    this.parts.kit().grade.base = LOOKS.tonight;
    const spot = this.safeSpot(hearth.x, hearth.z + 8.5);
    this.start.x = spot.x; this.start.z = spot.z;
    world.keeper.place(this.from[0], this.from[1], Math.PI);
    this.home.x = world.mouthX; this.home.z = world.mouthZ + 2.7;
    world.pumpkins.grow(reachablePumpkinSpawns([{ x: hearth.x + 8, z: hearth.z + 0.5, size: 0, patch: 'The first offering' }], world.map, world.carryGrid, world.toHearth));
    this.pumpkin = world.pumpkins.list[0];
    const nook = this.safeSpot(hearth.x + 2.25, hearth.z + 5.5);
    this.pip = world.crew.spawn(nook.x, nook.z);
    this.pip.heading = Math.atan2(spot.x - nook.x, spot.z - nook.z);
    world.intent.moveX = world.intent.moveZ = 0; world.stopRinging();
    this.staged = true;
    return { to: [spot.x, spot.z], pip: this.pip };
  }

  /** The cinematic is over (or was skipped): the first lesson starts where it left the Keeper. */
  begin(skipped: boolean): void {
    if (!this.staged) this.stage();
    const { world, input, view } = this.parts, keeper = world.keeper;
    if (distance(keeper, this.start) > 0.8) keeper.place(this.start.x, this.start.z, Math.PI - 0.25);
    this.still(); input.enabled = true;
    view.setZoom(1);
    this.active = true; this.cutting = false; this.swallowed = false; this.missedThrow = false;
    this.joinedFor = 0; this.noticeFor = 0;
    this.parts.screen.show(); this.parts.screen.setCinematic(false);
    this.parts.kit().grade.release();
    // Skipped, Granny's first word through the box comes with the lesson (said once: `enter` says it).
    this.enter('find', !skipped);
  }

  private safeSpot(x: number, z: number): { x: number; z: number } {
    const grid = this.parts.world.grid, cell = grid.nearestOpen(x, z, 12);
    return cell >= 0 ? { x: grid.centerX(cell), z: grid.centerZ(cell) } : { x, z };
  }

  private enter(beat: StoryBeat, quiet = false): void {
    this.beat = beat; this.age = 0; this.chirpAt = 0; this.joinedFor = 0; this.nudgeAt = NUDGE[0];
    // Decode the next story moment's lines a beat early, so its cutscene starts in time with them.
    const ahead = AHEAD[beat];
    if (ahead) void this.parts.narrator.preload(ahead);
    const { screen, narrator } = this.parts, step = STORY[beat];
    this.still();
    if (step.cutscene) { screen.clearLesson(); this.parts.prompt(null); this.cut(beat); return; }
    // (Done before Granny finished the last lesson: she ends that sentence and goes on to this one.)
    if (!quiet) narrator.say(step.voice, { priority: 'story', handover: true });
    const lesson = LESSONS.indexOf(beat) + 1;
    screen.lesson(lesson, LESSONS.length, step.objective ?? '', storyHint(beat, this.controls()));
    this.parts.prompt(storyPrompt(beat));
    this.hintBeat = null;
  }

  /** Play a story moment as a cutscene, then carry on with the next lesson. */
  private cut(beat: StoryBeat): void {
    const kit = this.parts.kit();
    this.cutting = true;
    this.parts.screen.setCinematic(true);
    const next: Partial<Record<StoryBeat, StoryBeat>> = { friend: 'lead', kindle: 'gather' };
    const done = (): void => {
      this.cutting = false;
      this.parts.screen.setCinematic(false);
      const following = next[beat];
      if (following) this.enter(following); else this.parts.onComplete();
    };
    if (beat === 'friend' && this.pip) this.parts.play(new Cutscene(friendScene(kit, this.pip), { letterbox: true, skippable: true, handBack: 1.3, onEnd: done }));
    else if (beat === 'kindle') this.parts.play(new Cutscene(kindleScene(kit, this.pip), { letterbox: true, skippable: true, handBack: 1.6, onEnd: done }));
    else if (beat === 'promise') this.parts.play(new Cutscene(promiseScene(kit), { letterbox: true, skippable: true, handBack: 2.2, onEnd: done }));
    else done();
  }

  update(dt: number): void {
    if (!this.active) return;
    this.age += dt; this.noticeFor = Math.max(0, this.noticeFor - dt);
    const { world, sfx, screen } = this.parts, pip = this.pip, pumpkin = this.pumpkin;
    if ((this.beat === 'find' || this.beat === 'tune') && pip && this.age >= this.chirpAt) {
      sfx?.playAt('chirp', pip.x, pip.z, { volume: 0.48, rate: 0.92, minGap: 2 });
      this.chirpAt = this.age + 4.5;
    }
    if (this.beat === 'kindle' && pumpkin && !this.swallowed && world.pumpkins.delivered > 0) {
      // The Hearth hatches this first pumpkin's Wicks itself, once it has caught.
      this.swallowed = true; world.hearth.pending = 0;
    }
    if (pip && pumpkin && !this.cutting) this.progress(dt, pip, pumpkin);
    this.recover();
    this.nudge();
    if (this.noticeFor === 0 && !this.cutting) this.showHint();
    if (!this.cutting) this.target(); else screen.pointTo(50, 50, '', false);
    // The night clock, wind and Gloam stay asleep until the Director starts the expedition.
    world.clock.running = false;
  }

  private progress(dt: number, pip: Wick, pumpkin: Pumpkin): void {
    const { world } = this.parts, keeper = world.keeper;
    switch (this.beat) {
      case 'find':
        if (distance(keeper, pip) < 2.4 && distance(keeper, this.start) > 0.6) this.enter('tune');
        break;
      case 'tune':
        // The first time the box is wound, its whole first phrase plays as a moment of its own.
        if (keeper.ringing) this.firstTune(pip);
        break;
      case 'lead':
        if (pip.state === 'follow' && distance(keeper, pumpkin) < 5 && distance(keeper, pip) < 3.4) this.enter('throw');
        break;
      case 'throw': this.progressThrow(pip, pumpkin); break;
      case 'home':
        if (pumpkin.state === 'delivering' || pumpkin.state === 'gone' || world.pumpkins.delivered > 0) this.enter('kindle');
        break;
      case 'gather':
        this.joinedFor = world.crew.followers.length >= 3 && keeper.ringing ? this.joinedFor + dt : 0;
        if (this.joinedFor > 0.5) this.enter('promise');
        break;
      default: break;
    }
  }

  /** The Keeper stands still: what the player held let go, no walk, the box shut. */
  private still(): void {
    const { input, world } = this.parts;
    input.release(); world.intent.moveX = world.intent.moveZ = 0; world.stopRinging();
  }

  /** The music box's first song (`firstTuneScene`): Pip wakes to it and hops over; then Granny names Pip. */
  private firstTune(pip: Wick): void {
    const { world, screen } = this.parts;
    this.still();
    screen.clearLesson(); this.parts.prompt(null);
    this.cutting = true;
    screen.setCinematic(true);
    this.parts.play(new Cutscene(firstTuneScene(this.parts.kit(), pip), { letterbox: true, skippable: true, handBack: 0.6, onEnd: () => {
      this.cutting = false; screen.setCinematic(false);
      // (Pip stands with the Keeper now: it follows from here.)
      if (pip.state !== 'follow') world.crew.ring(pip.x, pip.z, 0.5);
      this.enter('friend');
    } }));
  }

  private progressThrow(pip: Wick, pumpkin: Pumpkin): void {
    if (pumpkin.state === 'carried' || pumpkin.state === 'delivering') { this.enter('home'); return; }
    // Thrown and landed without grabbing it: call Pip back and try again.
    if (pip.state === 'idle' && pip.stateTime > 0.4 && !this.missedThrow) {
      this.missedThrow = true;
      this.parts.narrator.say('tut.throw.miss', { priority: 'hint' });
    }
    if (pip.state === 'follow') this.missedThrow = false;
  }

  /** A lesson that has stalled gets a gentle word from Granny. */
  private nudge(): void {
    const step = STORY[this.beat];
    if (this.cutting || !step.nudge || this.beat === 'throw' || this.age < this.nudgeAt) return;
    this.nudgeAt = this.age + NUDGE[1];
    this.parts.narrator.say(step.nudge, { priority: 'hint' });
  }

  /** The first companion cannot be lost while learning to throw. */
  private recover(): void {
    const { world, screen } = this.parts, pip = this.pip;
    if (!pip || pip.state !== 'snuffed' || pip.stateTime < 2) return;
    const spot = this.safeSpot(this.home.x, this.home.z);
    pip.x = pip.px = spot.x; pip.z = pip.pz = spot.z; pip.lift = pip.plift = 0;
    pip.vx = pip.vz = 0; pip.setState('idle'); pip.relight = 0;
    world.feedback.relit(pip);
    this.noticeFor = 7; this.hintBeat = null;
    screen.setHint('Pip’s warming up by the tree. Play the globe nearby to call Pip back.');
  }

  /** Keys and a controller aim at this first lesson's one pumpkin, wherever the Keeper faces. Mouse and touch aim freely. */
  aim(out: { x: number; z: number }): void {
    const source = this.parts.input.aimSource;
    if (this.beat !== 'throw' || !this.pumpkin || source === 'mouse' || source === 'touch') return;
    out.x = this.pumpkin.x; out.z = this.pumpkin.z;
  }

  /** The lesson's control hint, written again only when the beat or the way the player plays changes. */
  private showHint(): void {
    const controls = this.controls();
    if (this.hintBeat === this.beat && this.hintControls === controls) return;
    this.hintBeat = this.beat; this.hintControls = controls;
    this.parts.screen.setHint(storyHint(this.beat, controls));
  }

  private controls(): ControlKind { return this.parts.input.controls; }

  private target(): void {
    const { world } = this.parts;
    let target: { x: number; z: number } | null = null, name = '';
    if (this.beat === 'find' || this.beat === 'tune') { target = this.pip; name = 'Pip'; }
    if (this.beat === 'lead' || this.beat === 'throw') {
      const missed = this.pip?.state === 'idle' || this.pip?.state === 'snuffed';
      target = missed ? this.pip : this.pumpkin; name = missed ? 'Call Pip back' : 'First gift';
    }
    if (this.beat === 'home') { target = this.home; name = 'Village tree'; }
    if (this.beat === 'gather') { target = world.crew.wicks.find(wick => wick.state === 'idle') ?? this.home; name = 'Call them close'; }
    this.pointTo(target, name);
  }

  private pointTo(target: { x: number; z: number } | null, name: string): void {
    const { world, screen, view } = this.parts;
    if (!target) { screen.pointTo(50, 50, '', false); return; }
    this.point.set(target.x, world.map.ground(target.x, target.z) + 1.05, target.z).applyMatrix4(view.camera.matrixWorldInverse);
    const behind = this.point.z > 0;
    this.point.applyMatrix4(view.camera.projectionMatrix);
    if (behind) { this.point.x *= -1; this.point.y *= -1; }
    const x = this.point.x * 50 + 50, y = -this.point.y * 50 + 50;
    const offscreen = behind || x < 12 || x > 88 || y < 18 || y > 67;
    const portrait = view.viewportHeight > view.viewportWidth;
    const direction = behind ? 'Turn around · ' : !offscreen ? '' : x < 18 ? '← ' : x > 82 ? '→ ' : y < 18 ? '↑ ' : '↓ ';
    screen.pointTo(clamp(x, 18, 82), clamp(y, portrait ? 47 : 20, portrait ? 77 : 67), `${direction}${name} · ${Math.round(distance(world.keeper, target))} m`, offscreen);
  }

  leave(): void {
    this.active = false; this.cutting = false; this.staged = false;
    const grade = this.parts.kit().grade;
    grade.base = LOOKS.play; grade.release();
    this.parts.screen.clearLesson(); this.parts.prompt(null); this.parts.screen.hide(); this.parts.view.release(); this.parts.world.crew.recruiting = true;
    this.parts.input.release(); this.parts.world.stopRinging();
  }
}
