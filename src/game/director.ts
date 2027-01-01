import { chapters, noteRates } from '../story/melody.js';
import type { CombatAudio } from '../audio/combat-audio.js';
import { GLOAM, NIGHT } from '../config.js';
import { reducedMotion } from '../util/motion.js';
import type { NightSetup, NightWorld } from './night-world.js';
import type { Hud } from '../ui/hud.js';
import type { Overlay } from '../ui/overlay.js';
import type { TitleScreen } from '../ui/title.js';
import type { Report } from '../ui/report.js';
import type { PauseMenu } from '../ui/pause.js';
import type { StoryScreen } from '../ui/story.js';
import {prepareDialogue,valleyScene} from '../cinematic/valley-scenes.js';
import {valleySave,clearValley} from './valley-quest.js';
import type { CrewInput } from '../input/crew-input.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { Sfx } from '../audio/sfx.js';
import type { Ambience } from '../audio/ambience.js';
import type { Bgm } from '../audio/bgm.js';
import type { Presenter } from './presenter.js';
import type { NightRender } from '../render/night-material.js';
import { canContinue, hasSeenStory, loadProgress, rememberStory, restartProgress, saveProgress, type Progress, type RunTally } from './progress.js';
import { Prologue } from './prologue.js';
import { REACTION, type Narrator } from '../story/narrator.js';
import { NightGuide } from '../story/night-guide.js';
import { FarTaunts } from '../story/far-taunts.js';
import type { Stage } from '../cinematic/stage.js';
import { LOOKS, type Grade } from '../cinematic/grade.js';
import { Cutscene, type SceneKit } from '../cinematic/cutscene.js';
import {firPass,gateScene,clearVisit,conversation,nextEncounter,villageScene} from '../cinematic/village-scenes.js';
import { winterBook } from '../cinematic/winter-book.js';
import type { CinemaScreen } from '../ui/cinema.js';
import type { Subtitles } from '../ui/subtitles.js';
import type { Effects } from '../fx/effects.js';
import { releaseCanvas, requestFrame } from '../ui/capture.js';
import { creditsScene } from '../cinematic/credits-scene.js';
import { GRANNY_HOUR, HOURS, WARDS, roundTitle, tollTitle } from '../story/hours.js';
import { grannyAtWellHouse, reunionScene } from '../cinematic/story-scenes.js';
import { gloamMeeting } from '../cinematic/gloam-scenes.js';
import { FinalBattle } from './final-battle.js';
import { GloamBattle } from './gloam-battle.js';

import { WELL_DOOR } from '../world/landmarks.js';
import { FightRetry, type FightCheckpoint, type FightFoe } from './fight-retry.js';
import type { HourGoal } from './hour-goal.js';
import { NightHud } from './night-hud.js';
import { pose } from '../cinematic/shot.js';
import { DirectorCamera } from './director-camera.js';
import { HourEnding } from './hour-ending.js';
import { reportView } from './night-report.js';
import { clamp, hypot2, smoothstep } from '../util/math.js';
import type { BossHost } from './boss-host.js';
import { KeepsakeMoment } from './keepsake-moment.js';

/** Let burned thorns wither before showing the next goal. */
const AFTER_THORNS = 4.5;
/**
 * The dark falling when every flame is out (`beginFall`), seconds: how long until the game over screen, when the colour
 * has drained and the black begins, when the low toll sounds; time slows from `slow` to `held` (a held breath).
 */
const FALL = { seconds: 3.6, black: 1.4, toll: 1.1, slow: 0.4, held: 0.06 } as const;
/** The Gloam's first meeting waits for a line to stage it on until this much of the hour has gone (then it just comes). */
const MEET_BY = 0.8;

export type Phase = 'title' | 'intro' | 'night' | 'fallen' | 'dawn' | 'midnight' | 'report';

interface DirectorParts {
  world: NightWorld;
  hud: Hud;
  overlay: Overlay;
  title: TitleScreen;
  report: Report;
  pause: PauseMenu;
  story: StoryScreen;
  input: CrewInput;
  view: FollowCamera;
  night: NightRender;
  presenter: Presenter;
  sfx: Sfx | null;
  ambience: Ambience | null;
  bgm?: Bgm | null;
  narrator: Narrator;
  subtitles: Subtitles;
  stage: Stage;
  grade: Grade;
  cinema: CinemaScreen | null;
  effects: Effects | null;
  combat?: CombatAudio | null;
}

/** What a finished night was, for the report and the share card. */
export interface NightOutcome {
  night: number;
  crewAtStart: number;
  survivors: number;
  rescued: number;
  pumpkins: number;
  hatched: number;
  taken: number;
  /** The Gloam is beaten: what carried Kottar off was the Snuffer's crows (else the Gloam or its brood). */
  gloamBeaten: boolean;
  lost: number;
  blown: number;
  lanterns: number;
  lanternsTonight: number;
  totalLanterns: number;
  victory: boolean;
  gameOver: boolean;
  /** The hour's goal was not met by the bell (its text): the hour is played again. */
  retry: string | null;
  /** A frame from the night, for the share card (owned by the director). */
  photo: HTMLCanvasElement | null;
  /** At dawn: the whole run in numbers, for the recap. */
  run?: RunTally;
  /** Every flame out in a boss's fight: TRY AGAIN goes back to it (`FightRetry`) with this crew, these thirds of it kept burned. */
  fightRetry?: { foe: FightFoe; crew: number; thirds: number };
}




/**
 * How far the title's picture slides right on a wide screen (share of the width): the scene centred in what the logo's
 * column leaves (its padding and width as `title.css` sets them: 4.5vw, then min(38vw, 640px)).
 */
function titleShift(width: number): number {
  const column = (0.045 * width + Math.min(0.38 * width, 640)) / Math.max(1, width);
  return clamp((column + 1) / 2 - 0.5, 0.1, 0.22);
}
/** How long the bell's warning may wait behind a line (it holds until midnight is near; an alarm goes stale in 5 s). */
const BELL_FRESH = 30;


/** Seconds into the finale when the share card's frame is taken (the procession nearing the tree). */
const DAWN_PHOTO = 19;


/**
 * The flow of the game: the title over Old Jack (in code, the Hearth), each hour of Halloween night from its card to
 * the bell that strikes the next, the report, and the run through the five hours to the last, when the Hallow-fire is
 * lit, the Heart Lantern comes home and the dawn breaks.
 */

import {dialogue} from '../cinematic/valley-lines.js';

export class Director {
  private reel='';
  private sendTime=-1;
  private reelState(state:string){
    const seq=this.cutscene?.sequence;
    window.parent.postMessage({kind:'kottar-reel',id:this.reel,state,time:seq?.time??0,duration:seq?.duration??0},location.origin);
  }
  openTheatre(){
    this.reel='waiting';
    window.addEventListener('message',this.reelCommand);
    this.reelState('ready');
  }
  private reelCommand=(e:MessageEvent)=>{
    if(e.source!==window.parent||e.origin!==location.origin||e.data?.kind!=='kottar-screen')return;
    const {id,night,cmd}=e.data;
    if(cmd==='pause'){
      if(!this.cutscene)return;
      this.paused=!this.paused;
      if(this.paused)this.parts.narrator.pause();else this.parts.narrator.resume();
      this.reelState(this.paused?'paused':'playing');return;
    }
    if(cmd!=='show'||typeof id!=='string'||!Number.isInteger(night)||night<1||night>5)return;
    const screeningIndex=Object.keys(dialogue).indexOf(id);
    if(screeningIndex<0)return;
    const {title,input,hud,overlay,night:sky,narrator,view,report,story,effects,world,subtitles}=this.parts;
    this.paused=false;narrator.resume();this.reel=id;this.sendTime=-1;
    this.clearStage();subtitles.clear();view.undirect(0);view.lensShift=0;effects?.clear();
    this.phase='dawn';this.phaseTime=0;
    title.hide();hud.hide();overlay.hideCard();overlay.setDarkness(0);report.hide();story.hide();
    input.enabled=false;
    try{
      world.begin({...this.setup(),valley:true,screeningIndex,night:1,crew:8,lanterns:[],brambles:[0,1,2,3,4,5],teacup:true,gloamBeaten:true,found:true,finale:false,won:false},false);
      sky.setDawn(screeningIndex>=20?1:0);
      const film=valleyScene(world,id,subtitles,()=>{this.paused=true;this.reelState('ended')},narrator.dialogueVoice)!;
      film.options.holdFrame=true;
      this.playCutscene(film);
      this.reelState('playing');
    }catch(err){console.error(err);this.reelState('error');}
  };
  phase: Phase = 'title';
  paused = false;
  /** Simulation speed: dips while the Gloam rears to strike, so the scare lands and the music box can still save the Wick. */
  timeScale = 1;
  /** Seconds into a keepsake held up high (time held still, the lens on the Keeper; -1 none), its camera move and lens. */
  /** A hit-stop holding time at `stopScale` for `stopFor` more seconds (real time), then snapping or easing back. */
  private stopFor = 0;
  private stopScale = 1;
  private stopEase = false;
  progress: Progress = loadProgress();
  /** The last finished night, for sharing. */
  outcome: NightOutcome | null = null;
  /** Keepsakes found: the book, one held up high, the village's celebration of every one home. */
  private readonly keepsake: KeepsakeMoment;
  /** A part of the woods' keepsakes all found: its charm, worn on the box and pack (`CandleCrewGame.equipCharm`). */
  onCharm: (area: number) => void = () => undefined;
  /** Called with each finished night (scores, share card). */
  onOutcome: (outcome: NightOutcome) => void = () => undefined;
  private scareFraming = false;
  /** 1 when every flame shudders (the Gloam has come), easing back to 0. */
  private gutter = 0;
  /** The Gloam is arriving into its first meeting (its cutscene names it: no alarm from Ingrid's guide). */
  private meeting = false;
  /** Where its first meeting is staged, and seconds until the next look for a line to stage it on. */
  private readonly meetSpot = { x: 0, z: 0, backX: 0, backZ: 0 };
  private meetLook = 0;
  private phaseTime = 0;
  private warned = false;
  private tolls = 0;
  private tollTimer = 0;
  private hatchedTonight = 0;
  /** Seconds spent in this hour (its cutscenes too), for the run's tally. */
  private hourTime = 0;
  /** What of this hour the run's tally already holds (a fight tried again: the hour up to it, counted when it was lost). */
  private runBase = { hatched: 0, pumpkins: 0, lost: 0, seconds: 0 };
  /** A boss's fight as it began this hour, while it is fought: where a lost one is tried again. */
  private readonly fights = new FightRetry();
  private crewAtStart = 0;
  /** The latest good frame of the night for the share card, and when to take the next. */
  private photo: HTMLCanvasElement | null = null;
  private photoTimer = 0;
  readonly prologue: Prologue;
  /** Ingrid's word in the night: hints, alarms, lore and jokes. */
  readonly guide: NightGuide;
  /** The thief calling out of the woods while the hours go on. */
  private readonly far: FarTaunts;
  /** Frames of the player's night for the credits roll. */
  /** The final battle (`FinalBattle`): off, the Snuffer waking (its cutscene), or on. */
  private readonly battle: FinalBattle;
  /** The Gloam's fight at the Old Well (the third hour; beaten, it is gone for good). */
  private readonly lair: GloamBattle;
  /** The Frost's crows have been named this visit (`Hud.announce`, their first flock). */
  private crowsNamed = false;
  private storySeen = hasSeenStory();
  private replayingStory = false;
  /** The cutscene playing (the intro, a story moment), and the letterbox easing in and out around it. */
  private cutscene: Cutscene | null = null;
  private bars = 0;
  /** Waiting for the intro's lines to decode before it starts. */
  private introPending = false;
  /** The midnight bell has rung and its verse is still to be said. */
  private bellPending = false;
  /** Ingrid has told this session that a lit ward keeps its Kottar safe at the bell (`night.bell.ward`). */
  private wardBellSaid = false;
  /** Seconds the Keeper has stood at the Well House door with Granny not yet found (the reunion waits a beat). */
  private reunionAt = -1;
  /** The night's HUD, and with it the hour's goal (`NightHud.goals`, `.goal`). */
  private readonly feed: NightHud;
  private lastQuest=0;
  private pendingArrival='';
  private afterHandoff=false;
  private get goal(): HourGoal | null { return this.feed.goal; }
  private readonly camera: DirectorCamera;
  /** Home with the goal done: seconds until the hour ends early (negative: not counting), and whether it did. */
  private readonly hourEnding = new HourEnding();
  private early = false;
  /** The dark fell this hour (`beginFall`): its grade is let go when the next hour starts. */
  private fell = false;
  private fallTolled = false;
  /** The player's own zoom before the fall drew the lens in (a fight's is its own: 1). */
  private zoomBeforeFall = 1;
  /** The reunion plays at the start of this hour, wherever the Keeper is. */
  private forceReunion = false;
  private leaveTitleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly parts: DirectorParts) {
    this.prologue = new Prologue({ world: parts.world, screen: parts.story, view: parts.view, input: parts.input, sfx: parts.sfx, narrator: parts.narrator,
      kit: () => this.kit, play: cutscene => this.playCutscene(cutscene), onComplete: () => this.finishStory(false), prompt: prompt => parts.hud.setPrompt('lesson', prompt) });
    this.far = new FarTaunts(parts.narrator);
    this.guide = new NightGuide(parts.narrator, this.far);
    const boss: BossHost = { world: parts.world, view: parts.view, hud: parts.hud, narrator: parts.narrator, kit: () => this.kit,
      play: cutscene => this.playCutscene(cutscene), hitStop: (seconds, scale, ease) => this.hitStop(seconds, scale, ease),
      resetTime: () => { this.stopFor = 0; this.timeScale = 1; } };
    this.battle = new FinalBattle({ ...boss, finale: () => this.beginFinale(), begun: () => this.keepFight('snuffer') });
    this.lair = new GloamBattle({ ...boss, won: () => this.gloamBeaten(), beaten: () => this.keepGloamBeaten(), begun: () => this.keepFight('gloam') });
    this.camera = new DirectorCamera(parts);
     
    const director = this;
    this.keepsake = new KeepsakeMoment({ world: parts.world, view: parts.view, stage: parts.stage, hud: parts.hud, input: parts.input, sfx: parts.sfx,
      bgm: parts.bgm, effects: parts.effects, guide: this.guide, get cutscene() { return !!director.cutscene; }, onCharm: area => this.onCharm(area) });
    this.feed = new NightHud({
      input: parts.input,
      world: parts.world, hud: parts.hud, view: parts.view, battle: this.battle, lair: this.lair, guide: this.guide, hourEnding: this.hourEnding,
      get phase() { return director.phase; }, get cutscene() { return !!director.cutscene; }, get playable() { return director.playable; }, get inBossFight() { return director.inBossFight; }, get bossFightOn() { return director.bossFightOn; },
      get cardShown() { return parts.overlay.cardShown; }, get early() { return director.early; },
      get runWon() { return director.progress.runWon; }, get found() { return director.progress.found; }, get gloamBeaten() { return director.progress.gloamBeaten; },
      get keepsakes() { return director.keepsake.book.size; },
      hitStop: (seconds, scale, ease) => this.hitStop(seconds, scale, ease),
    });

    // Granny tells what happens (the Gloam, the wind, a lantern caught, the bell): no line of text says it again over
    // the view. The charge also keeps an immediate control cue when a story line has the floor.
    const { overlay } = parts;
    const night = (): boolean => this.phase === 'night';
    // (The night's news mostly matters only at night: not on the title, in the opening or under a report.)
    const atNight = <A extends unknown[]>(handler: (...args: A) => void) => (...args: A): void => { if (night()) handler(...args); };
    parts.presenter.listener = {
      // Seized (held: it can still be won back), or gone at once; lost for good later if it is not.
      onTaken: atNight(wick => { this.guide.taken(wick.held, parts.world.gloam.carried.includes(wick) || parts.world.crows.holds(wick)); }),
      onLost: atNight(() => { this.guide.lost(); }),
      onFreed: atNight(() => { this.progress.run.rescued++; this.guide.freed(); }),
      onSnuffed: atNight(() => { this.guide.snuffed(); }),
      onRelit: atNight(() => { this.guide.relit(); }),
      onPickedUp: atNight(pumpkin => { this.guide.pickedUp(pumpkin); }),
      onDelivered: pumpkin => {
        this.hatchedTonight += pumpkin.value;
        if (!night()) return;
        this.guide.delivered();
        // (Not the first of the hour: Granny's own word on it has the floor.)
        if (parts.world.pumpkins.delivered >= 2) this.far.owe('fed');
      },
      onGloam: atNight(kind => {
        // (In its fight the fight answers it: no hunting alarms.)
        if (this.lair.state === 'on') { this.lair.call(kind); return; }
        if (kind === 'arrive') { this.gutter = 1; if (this.meeting) return; }
        if (kind === 'charge') overlay.warn('Nystan’s charging! Glide aside or throw a Kottar!');
        this.guide.gloam(kind);
      }),
      onBrambleCleared: atNight(barrier => {
        this.keepGains();
        this.guide.brambleCleared(barrier, this.progress.found);
        if (barrier.gate) this.far.owe('gate');
        // The camera stays to watch the walls it opened wither before it shows the next goal.
        if (barrier.gate) {
          this.camera.hold(AFTER_THORNS);
          if(this.simulating)this.playCutscene(firPass(this.kit,barrier));
        }
      }),
      onSnuffer: atNight(kind => {
        this.battle.call(kind);
      }),
      onKeepsake: atNight((kind, id) => { if (kind === 'found') this.keepsake.found(id); else if(parts.world.valley){
          if(kind==='revealed')parts.world.valley.revealKeepsake();
        }else this.guide.keepsake(kind); }),
      onBrood: atNight(kind => { this.guide.brood(kind); }),
      // The first flock of a visit is named as it comes, with how to beat it; its first raid of a session gets Granny's
      // warning, a struck crow a heartbeat's stop, and the flock scattered for the hour a banner and her cheer.
      onCrows: atNight(kind => {
        if (kind === 'arrive' && !this.crowsNamed) { this.crowsNamed = true; parts.hud.announce('The frost crows', 'Knock them down with a thrown Kottar', 'foe'); }
        else if (kind === 'mark') this.guide.crowRaid();
        else if (kind === 'struck') this.hitStop(0.07, 0.15);
        else if (kind === 'scatter') { parts.hud.announce('Crows scattered', 'Gone for the hour', 'victory'); this.guide.crowsScattered(); }
      }),
      onKeeper: atNight(event => {
        // Knocked flat: a heartbeat of stillness on the blow. Rolled clear of one: a breath of slow motion.
        if (event === 'struck') { this.hitStop(0.1, 0.04); if (!parts.world.snuffer.present) this.guide.keeperStruck(); }
        else if (event === 'dodged') { this.hitStop(0.22, 0.35, true); this.guide.rolledClear(); }
      }),
      onTeacup: atNight(event => { this.keepGains(); this.guide.teacup(event); }),
      onLanternLit: atNight(lantern => {
        this.keepGains();
        if (lantern.ward) { this.wardLit(lantern.ward); return; }
        this.guide.lanternLit(lantern);
      }),
      onHomesWoke: atNight((_homes, lantern) => { this.guide.homesWoke(lantern); }),
      onPuzzleSolved: atNight((x, z) => { this.guide.puzzleSolved(parts.world, x, z); }),
      onWindRising: () => this.guide.windRising(),
      onGust: blown => this.guide.gust(blown),
    };
  }

  /** What a scene script may direct. */
  get kit(): SceneKit {
    const { world, stage, narrator, grade, view, cinema, sfx, ambience, effects } = this.parts;
    return { world, stage, narrator, grade, view, cinema, sfx, bgm: this.parts.bgm ?? null, ambience, effects };
  }

  /** True while a cutscene holds the camera. */
  get cinematic(): boolean { return !!this.cutscene; }

  /** True while the night is in play: its clock, wind and Gloam run (not on a card, in pause or in a story moment). */
  /** A boss's fight is under way, from its waking scene to its end (`FinalBattle`, `GloamBattle`). */
  get inBossFight(): boolean { return this.battle.state !== 'off' || this.lair.state !== 'off'; }
  /** A boss's fight is in play (not in one of its scenes). */
  get bossFightOn(): boolean { return this.battle.state === 'on' || this.lair.state === 'on'; }

  get simulating(): boolean { return this.phase === 'night' && !this.cutscene && !this.paused && this.camera.reveal < 0 && !this.keepsake.holding; }

  /** True while the camera is framing a Gloam about to strike (the walking directions must not swing with it). */
  get scaring(): boolean { return this.scareFraming; }

  /** The player touched something: Ingrid's idle jokes wait. */
  noteActivity(): void { this.guide.active(); }

  /** Play a cutscene; the one before it (if any) is cut short. */
  playCutscene(cutscene: Cutscene): void {
    if (this.cutscene) this.endCutscene(true);
     
    // (No hit-stop or slow motion carried in: a crow struck or a roll just before the fire caught slowed the scene's
    // staged walks against its own clock, as the bosses' end scenes already knew.)
    this.stopFor = 0; this.timeScale = 1; this.parts.overlay.hideToast();
    this.cutscene = cutscene;
    if(this.parts.world.route.scene)this.parts.overlay.hideCard();
    // A story moment in the night takes the whole screen: the HUD steps aside until it is over.
    if (cutscene.options.letterbox && (this.phase === 'night' || this.phase === 'dawn')) this.parts.hud.hide();
    this.parts.input.release();
    this.parts.cinema?.arm(!!cutscene.options.skippable && !this.paused);
  }

  /** Per frame: the cutscene's clock, its camera, the bars, and the hold-to-skip. */
  private runCutscene(dt: number): void {
    const { cinema, view, subtitles } = this.parts, cutscene = this.cutscene;
    const want = cutscene?.options.letterbox ? 1 : 0;
    this.bars += Math.sign(want - this.bars) * Math.min(Math.abs(want - this.bars), dt * (want ? 1.4 : 1.1));
    cinema?.setBars(this.bars * this.bars * (3 - 2 * this.bars));
    subtitles.setMode(this.phase === 'report' ? 'report' : this.bars > 0.5 ? 'cinema' : 'play');
    if (!cutscene) return;
    if (cutscene.options.skippable && cinema?.update(dt)) { this.endCutscene(true); this.parts.sfx?.play('ui',{rate:.85}); return; }
    cutscene.sequence.update(dt, false);
    this.parts.stage.update(dt);
    cutscene.sequence.frame();
    if (cutscene.sequence.framing) view.direct(cutscene.sequence.camera);
    if (cutscene.sequence.done) this.endCutscene(false);
  }

  /**
   * Finish the running cutscene: skipped ones land every cue's end state quietly (no sound, voice, jolts or sparks
   * from the cues that never played). `notify` false leaves out its onEnd (the caller moves the story on itself).
   */
  private endCutscene(skipped: boolean, notify = true): void {
    const cutscene = this.cutscene;
    if (!cutscene) return;
    this.cutscene = null;
    const { sfx, narrator, stage, view, cinema, grade, effects } = this.parts;
    if (skipped) {
      sfx?.setHidden(true); narrator.setHidden(true);
      cutscene.sequence.skip();
      stage.settle();
      // Stopped while still hidden: un-hiding first restarts the paused take for the moment it takes to fade out.
      narrator.stop();
      sfx?.setHidden(document.hidden); narrator.setHidden(document.hidden);
      view.calm(); effects?.clear();
    }
    const action=this.parts.world.winter.action;
    action.parade=action.call=-1;
    action.nod=action.turn=action.bow=action.cheer=0;
    stage.box = false;
    stage.walk([]);
    if (cutscene.sequence.framing) {
      // Hand back from where the scene ends, not from the frame before the skip.
      if (skipped || cutscene.options.holdFrame) view.direct(cutscene.sequence.camera);
      if (!cutscene.options.holdFrame) view.undirect(skipped ? 0.9 : cutscene.options.handBack ?? 1.4);
    }
    grade.release();
    cinema?.reset();
    this.parts.input.release();
    if (this.phase === 'night'){
      this.parts.hud.show();
      if(this.parts.world.route.scene)this.camera.hold(3);
    }
    if(!notify&&this.parts.world.valley)this.parts.subtitles.clear();
    if (notify) cutscene.options.onEnd(skipped);
  }

  /** Stop any cutscene and clear the stage (leaving for the title). */
  private clearStage(): void {
    if(this.parts.world.valley){
      this.parts.world.valley.shot=undefined;this.parts.world.valley.speaker='';
      this.parts.subtitles.clear();this.parts.narrator.dialogueVoice?.stop(.025);
    }
    clearVisit(this.parts.world.route);
    if (this.cutscene) { this.cutscene = null; this.parts.view.undirect(0); }
    this.battle.stop(); this.lair.stop();
    // (The Snuffer's barks are pinned from the last hour's start: before its fire is lit `stop` has nothing to end, and
    // they stayed decoded through the title, tens of megabytes on a phone.)
    this.battle.dialogue.release();
    this.camera.abort();
    this.introPending = false;
    const { stage, narrator, grade, cinema } = this.parts;
    stage.reset(); narrator.stop(); grade.release();
    cinema?.reset();
  }

  get playable(): boolean { return !this.paused && !this.cutscene && !this.keepsake.holding && this.camera.reveal < 0 && (this.phase === 'night' || (this.phase === 'intro' && this.prologue.canMove)); }
  get canCall(): boolean { return this.playable && (this.phase === 'night' || this.prologue.canCall); }
  get canThrow(): boolean { return this.playable && (this.phase === 'night' || this.prologue.canThrow); }

  private setup(title = false): NightSetup {
    const progress = this.progress, night = progress.night;
    return { night, crew: Math.max(1, progress.crew), lanterns: progress.lanterns, brambles: progress.brambles, teacup: progress.teacup, found: progress.found,
      keepsakes: [...this.keepsake.book], gloamBeaten: progress.gloamBeaten, finale: night >= HOURS && !progress.runWon, won: progress.runWon, title };
  }

  /** The title: the crew waits in front of the Hearth, the camera low and close. */
  enterTitle(): void {
    const { world, hud, title, report, view, overlay } = this.parts;
    if (this.leaveTitleTimer) { clearTimeout(this.leaveTitleTimer); this.leaveTitleTimer = null; }
    world.winter.crown=null;world.winter.gift=-1;
    this.phase = 'title'; this.phaseTime = 0; this.paused = false; this.fights.checkpoint = null;
    this.calm();
    this.clearStage();
    this.prologue.leave(); hud.setPrologue(false);
    this.progress = loadProgress();
    this.storySeen ||= hasSeenStory();
    world.begin(this.setup(true));
    world.clock.running = false;
    hud.hide(); hud.clearPrompts(); report.hide(); this.parts.pause.hide(); overlay.hideCard(); overlay.setDarkness(0.15);
    title.show(); title.arrive();
    const saved=valleySave();
    title.setRun(1, !!saved, false);
    title.setRecord(0,saved?.i===23);
    this.parts.input.enabled = false;
    const hearth = world.map.hearth;
    // Low and close, looking up at the Hearth's face over the waiting crew.
    view.frame(hearth.x, world.map.ground(hearth.x, hearth.z) + 1.4, hearth.z + 2.2, 13.5, 0.36);
    view.snap(hearth.x, world.map.ground(hearth.x, hearth.z) + 1.4, hearth.z + 2.2);
    view.lensShift = title.wide ? titleShift(view.viewportWidth) : 0; view.settleShift();
    this.parts.night.candleScale.value = 1;
    this.parts.night.setDawn(0);
    this.parts.ambience?.setLevel(0.55); this.parts.ambience?.setTension(0); this.parts.ambience?.setWind(0);
    this.parts.bgm?.setTension(0); this.parts.bgm?.play('dusk');
    // Whatever was paused is gone with the night: the voice may speak again.
    this.parts.narrator.resume();
  }

  /** The title's camera breathes: a slow drift round the Hearth's face, like a crane that never quite settles. */
  private titleDrift(): void {
    const { world, view } = this.parts, hearth = world.map.hearth, t = this.phaseTime;
    const cy = world.map.ground(hearth.x, hearth.z) + 1.4, cz = hearth.z + 2.2;
    const yaw = Math.sin(t * 0.06) * 0.16, elevation = 0.36 + Math.sin(t * 0.045) * 0.035, distance = 13.5 + Math.sin(t * 0.05 + 1) * 0.6;
    const across = Math.cos(elevation) * distance;
    this.titlePose.x = hearth.x + Math.sin(yaw) * across; this.titlePose.y = cy + Math.sin(elevation) * distance; this.titlePose.z = cz + Math.cos(yaw) * across;
    this.titlePose.tx = hearth.x + Math.sin(t * 0.08) * 0.25; this.titlePose.ty = cy + Math.sin(t * 0.07) * 0.1; this.titlePose.tz = cz;
    view.direct(this.titlePose);
  }
  private readonly titlePose = pose([0, 0, 0], [0, 0, -1]);

  /** PLAY / CONTINUE. */
  play(): void {
    if (this.phase !== 'title') return;
    
    this.startNight();
  }

  /** NEW GAME: start over from night 1 (records are kept). */
  newGame(): void {
    if (this.phase !== 'title') return;
    clearValley();this.progress = restartProgress(this.progress);
    saveProgress(this.progress);
    this.startNight();
  }

  replayStory(): void { if (this.phase === 'title') this.startStory(true); }
  skipStory(): void {
    if (this.phase !== 'intro' || this.paused) return;
    // The tutorial is left behind whole: the cutscene's own ending would move it on a step first.
    if (this.cutscene) this.endCutscene(true, false);
    this.finishStory(true);
  }

  /**
   * The story: the opening cinematic, then the playable prologue. A replay from the title shows the cinematic only.
   * The intro's recorded lines are decoded first (briefly, behind the title's fade) so it starts in time with them.
   */
  private startStory(replay: boolean): void {
    const { hud, report, overlay, night, narrator } = this.parts;
    this.replayingStory = replay;
    this.phase = 'intro'; this.phaseTime = 0; this.paused = false; this.timeScale = 1;
    this.leaveTitle();
    report.hide(); overlay.hideCard(); overlay.setDarkness(0);
    hud.setPrologue(true); hud.show();
    this.parts.story.hide();
    night.setDawn(0); night.candleScale.value = 1; night.fogDensity.value = 0.045;
    this.parts.ambience?.setLevel(0.65); this.parts.ambience?.setTension(0); this.parts.ambience?.setWind(0);
    this.parts.bgm?.setTension(0);
    this.parts.input.enabled = false;
    narrator.stop();
    this.introPending=false;
    this.playCutscene(new Cutscene(winterBook(this.kit,false), {letterbox:true,skippable:true,handBack:0,
      onEnd:()=>this.finishStory(true)}));
  }

  private finishStory(skipped: boolean): void {
    this.parts.world.winter.crown=null; this.parts.narrator.stop();
    this.storySeen = true; rememberStory();
    this.clearStage();
    this.prologue.leave(); this.parts.hud.setPrologue(false);
    if (this.replayingStory) { this.enterTitle(); return; }
    this.progress = restartProgress(this.progress); saveProgress(this.progress);
    this.startNight(!skipped);
  }

  /** An hour begins (or is played again); `fight`, a lost boss fight is tried again in its arena instead. */
  private startNight(keepCrew = false, fight: FightCheckpoint | null = null): void {
    const { world, hud, report, input } = this.parts;
    const setup:NightSetup = {...this.setup(),valley:true,night:1,crew:8,lanterns:[],brambles:[0,1,2,3,4,5],teacup:true,gloamBeaten:true,found:true,finale:false,won:false};
    const night=setup.night;
    this.fights.checkpoint = fight;
    this.runBase = { hatched: 0, pumpkins: 0, lost: 0, seconds: 0 };
    this.prologue.leave(); hud.setPrologue(false);
    this.battle.stop(); this.lair.stop();
    world.begin(setup, keepCrew);
    if(!world.valley)world.melody.begin(night,this.progress.parcel);
    if(this.progress.parcel)world.route.seen.add('bundle');
    this.feed.begin(night); this.camera.reset(); this.hourEnding.remaining = -1; this.early = false;
    // Decode the big scenes' lines ahead, so the reunion and the dawn never wait on audio.
    if (!this.progress.found && night >= GRANNY_HOUR) void this.parts.narrator.preload(['story.reunion', 'story.reunion.where']);
    if (setup.finale) void this.parts.narrator.preload(['story.home', 'story.dawn', 'story.end']);
    this.phase = 'night'; this.phaseTime = 0; this.warned = false; this.bellPending = false; this.tolls = 0; this.hatchedTonight = 0; this.hourTime = 0;
    this.calm();
    // (Out of the black the last hour fell into.)
    if (this.fell) { this.fell = false; this.parts.grade.release(); this.parts.view.setZoom(this.zoomBeforeFall); }
    this.crewAtStart = setup.crew;
    releaseCanvas(this.photo); this.photo = null; this.photoTimer = 7;
    this.leaveTitle();
    report.hide(); hud.show();
    input.enabled = true; input.release();
    this.parts.night.setDawn(0);
    // (A fight tried again opens on the fight: no flight from the gate, no hour card.)
    if (!world.valley&&(!fight || world.route.enabled)) this.openHour(setup);
    this.parts.ambience?.setLevel(1);
    this.nightMusic();
    if(world.valley){
      this.parts.narrator.stop();this.parts.stage.reset();this.parts.overlay.hideCard();
      this.parts.night.setDawn(world.valley.water===5?1:0);this.lastQuest=0;
      this.pendingArrival=world.valley.arrivalPending?world.valley.id:'';this.afterHandoff=false;
      const k=world.keeper,v=this.parts.view;
      const aim=world.valley.target;
      const heading=Math.atan2(aim.x-k.x,aim.z-k.z);
      v.release();v.undirect(0);v.face(heading);v.snap(k.x,world.map.ground(k.x,k.z)+.45,k.z);
      if(world.valley.id==='knock')this.valleyMoment();
      else prepareDialogue(this.pendingArrival||Object.keys(dialogue)[world.valley.i+1],this.parts.narrator.dialogueVoice);
      return;
    }
    this.guide.begin(night, setup.crew);
    this.far.begin(night);
    // Granny is lost and speaks through the box until she is found in the Well House; then she is close by.
    this.parts.narrator.channel = this.progress.found ? 'clear' : 'box';
    this.reunionAt = -1; this.forceReunion = false;
    // Found, Granny keeps her neighbours safe in the Well House doorway; the Snuffer only appears once the Hallow-fire is lit.
    const stage = this.parts.stage;
    stage.reset();
    if (this.progress.found) grannyAtWellHouse(stage);
    if (setup.finale && !world.route.enabled) this.battle.dialogue.prepare(); else this.battle.dialogue.release();
    if (fight && !world.route.enabled) { this.resumeFight(fight); return; }
    // Past the last hour: the Hallow-fire still to light (the last hour tried again), or another Halloween.
    // Still not found by ten o'clock: you go looking, and the hour opens at the Well House door.
    // (Well Lane's thorns are taken as burned: the hour opens past them.)
    // (With the Gloam still nesting at the Old Well, the hour is its fight first: the reunion follows its defeat.)
    if (!this.progress.found && night > GRANNY_HOUR && night <= HOURS) {
      this.parts.world.openGate('well');
      if (this.progress.gloamBeaten) { this.reunionAt = 0.8; this.forceReunion = true; return; }
    }
    // (Nine o'clock played again after she was found: its verse is her calling through the box to come up Well Lane.)
    if (this.progress.found && night === GRANNY_HOUR) return;
    if(night===1 && world.route.enabled){
      this.parts.narrator.stop();
      this.parts.narrator.hush(5);
      return;
    }
    const opening = this.openingVerse(night);
    // (`handover`: the report's line still going as NEXT HOUR or TRY AGAIN is pressed ends its sentence, and the verse
    // follows: waiting it out, the verse and the goal tour timed to it came seconds late over the new hour.)
    this.parts.narrator.say(this.parts.narrator.has(opening) ? opening : 'night.start.more', { priority: 'story', handover: true });
    this.parts.narrator.hush(4);
  }

  /**
   * The hour's verse. The eight and ten o'clock ones name the lane puzzle holding its way (the crypt's bells, the
   * millstone); with that puzzle solved in an earlier run (its keepsake in the book, it holds nothing) their older verse
   * is said, which names none (Oct 15 2026, Ricardo: "fix please": a returning player was asked to ring bells already rung).
   */
  private openingVerse(night: number): string {
    if (night === 3 && this.progress.found) return 'night.start.3.found';
    if (night === 3 && this.progress.gloamBeaten) return 'night.start.3.clear';
    if (night === 5 && this.parts.world.teacup.launched) return 'night.start.5.ready';
    if (night === 4 && this.progress.parcel) return 'night.start.packed';
    if (night > HOURS) return 'night.start.more';
    const world = this.parts.world;
    const held = night === 2 ? world.brambles.list.some(ring => ring.held) : night === 4 ? world.lanterns.list.some(lantern => lantern.held) : true;
    return held ? `night.start.${night}` : `night.start.${night}.solved`;
  }

  /**
   * No cut: the camera rises from the title's low view (or the dawn) over Old Jack's crown and comes down behind the
   * Keeper at the forest gate, never through him (see NightOpening); the follow camera takes over where it lands. The
   * hour's card and a toll.
   */
  private openHour(setup: NightSetup): void {
    this.camera.beginOpening();
    // A last hour tried again is still eleven o'clock; past the win, another Halloween.
    this.parts.overlay.showCard(this.cardKicker(setup), roundTitle(setup.finale ? HOURS : setup.night), '', setup.finale ? 4.6 : 3.4);
    this.parts.sfx?.play('toll', { volume: 0.45 });
  }

  /** A boss's fight is on: the hour as it stands is where a lost one is tried again (`FightRetry`). */
  private keepFight(foe: FightFoe): void { this.fights.keep(foe, this.parts.world, { hatched: this.hatchedTonight, hourTime: this.hourTime }); }

  /**
   * TRY AGAIN after a lost boss fight (`FightRetry`): the world as the fight began, the hour's own counts as they stood,
   * and the foe woken with its arrival skipped (the scene's end lands it, the arena's thorns and the lens where the
   * fight begins), at the furthest third of it burned.
   */
  private resumeFight(fight: FightCheckpoint): void {
    this.fights.restore(this.parts.world, fight);
    this.hatchedTonight = fight.hatched; this.hourTime = fight.hourTime;
    this.runBase = { hatched: fight.hatched, pumpkins: fight.pumpkins, lost: fight.lost + fight.taken, seconds: fight.hourTime };
    if (fight.foe === 'snuffer') { this.battle.resumeAt = fight.phase; this.battle.wake(); }
    else { this.lair.resumeAt = fight.phase; this.lair.wake(); }
    this.endCutscene(true);
  }

  /** The title fades out (and is hidden once it has, unless the title came back meanwhile). */
  private leaveTitle(): void {
    const title = this.parts.title;
    title.leave();
    if (this.leaveTitleTimer) clearTimeout(this.leaveTitleTimer);
    this.leaveTitleTimer = setTimeout(() => {
      this.leaveTitleTimer = null;
      if (this.phase !== 'title') title.hide();
    }, 520);
  }

  dispose(): void {
    if(this.reel)window.removeEventListener('message',this.reelCommand);
    if (this.leaveTitleTimer) { clearTimeout(this.leaveTitleTimer); this.leaveTitleTimer = null; }
    this.calm();
    this.clearStage();
    releaseCanvas(this.photo);
    this.photo = null;
    if (this.outcome) this.outcome.photo = null;
  }

  /** No scare left over from an hour that ended mid-strike: no slow motion, no framing, no shudder. */
  private calm(): void {
    // (The scare's framing let go of too: left on, the fall's draw-in to the Keeper kept the Gloam's strike in frame.)
    if (this.scareFraming) this.parts.view.release();
    this.timeScale = 1; this.stopFor = 0; this.scareFraming = false; this.gutter = 0; this.keepsake.clear();  
    this.parts.overlay.hideToast();
  }

  private cardKicker(setup: NightSetup): string {
    if (setup.finale) return 'THE LAST HOUR';
    if (setup.night > HOURS) return `EPILOGUE · ${setup.crew} KOTTAR`;
    return chapters[setup.night-1].name.toUpperCase();
  }

  /**
   * Save what the hour has won for good as it is won (lanterns lit, thorns burned, the teacup afloat), not only at the
   * bell: those stay through a retried hour anyway, so a tab closed mid-hour should not cost them.
   */
  private keepGains(): void {
    const { world } = this.parts, progress = this.progress;
    progress.lanterns = world.lanterns.litIds;
    progress.brambles = world.brambles.clearedIds;
    progress.teacup = world.teacup.launched;
    saveProgress(progress);
  }

  /**
   * A ward lantern burns again: its lane wakes (windows, a warmer look), Old Jack's eye opens a little more, and Granny
   * hears it. Lighting Well Lane's from nine o'clock on leads to her.
   */
  private wardLit(ward: keyof typeof WARDS): void {
    const { narrator, sfx, world } = this.parts;
    sfx?.play('kindled', { volume: 0.7, rate: 0.82 });
    world.hearth.wake(world.wardsLit);
    narrator.say(WARDS[ward].line, { priority: 'story', fresh: REACTION });
    this.guide.wardLit();
    this.far.owe('ward');
  }

  /** The night, the prologue, the bell and the finale can be paused (a window losing focus does it too). */
  pause(): void {
    if(this.reel)return;
    if (this.phase === 'title' || this.phase === 'report' || this.phase === 'fallen' || this.paused) return;
    this.paused = true;
    this.parts.world.valley?.checkpoint(true);this.parts.sfx?.valley.stop();
    this.parts.input.release(); this.parts.input.enabled = false;
    this.parts.story.hide(); this.parts.world.stopRinging(); 
    this.parts.subtitles.pauseReading(true);this.parts.narrator.pause(); this.parts.cinema?.arm(false);
    this.parts.sfx?.play('ui',{rate:.87});
    this.parts.pause.show();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.parts.pause.hide();
    this.parts.input.enabled = this.phase === 'night' || this.phase === 'intro';
    if (this.phase === 'intro' && !this.introPending && !(this.cutscene && !this.prologue.inCutscene)) this.parts.story.show();
    this.parts.subtitles.pauseReading(false);this.parts.narrator.resume();
    this.parts.cinema?.arm(!!this.cutscene?.options.skippable);
  }

  quitToTitle(): void { this.parts.world.valley?.checkpoint(true);this.parts.pause.hide(); this.enterTitle(); }

  private valleyMoment(part:'all'|'depart'|'arrive'='all',override?:string){
    const {world,subtitles,overlay,hud}=this.parts,q=world.valley;
    if(!q)return;
    const scene=valleyScene(world,override??q.id,subtitles,()=>{
      if(part==='arrive'||(part==='all'&&!override))q.arrived();
      const upcoming=part==='depart'||override?q.id:Object.keys(dialogue)[q.i+1];
      if(upcoming)prepareDialogue(upcoming,this.parts.narrator.dialogueVoice);
      q.ttl=0;
      const k=world.keeper,p=q.target;
      if(!q.complete&&Math.hypot(p.x-k.x,p.z-k.z)>.4)this.parts.view.face(Math.atan2(p.x-k.x,p.z-k.z));
      if(q.complete){
        overlay.showCard('The First Cup','Lofi & The Flurry','Explore the valley or pause to return to the menu',4.5,'warm');
        hud.setPrompt('lesson',null);
      }
    },this.parts.narrator.dialogueVoice,part);
    if(scene)this.playCutscene(scene);
  }

  /** Per frame, after the simulation stepped. */
  update(dt: number): void {
    if (this.paused) return;
    this.phaseTime += dt;
    if (this.phase === 'night' || this.phase === 'midnight') this.hourTime += dt;
    this.parts.narrator.update(dt);
    this.runCutscene(dt);
    if(this.reel){
      if(this.cutscene&&this.phaseTime-this.sendTime>.2){this.sendTime=this.phaseTime;this.reelState('playing');}
      return;
    }
    // On a wide screen the title's picture slides right of the logo's column (and back as the night begins).
    this.parts.view.lensShift = this.phase === 'title' && !this.cutscene && this.parts.title.wide ? titleShift(this.parts.view.viewportWidth) : 0;
    if (this.phase === 'title' && !this.cutscene) this.titleDrift();
    if (this.phase === 'title' || this.phase === 'report') return;
    if (this.phase === 'intro') { this.prologue.update(dt); return; }
    if (this.phase === 'fallen') { this.updateFall(dt); return; }
    const q=this.parts.world.valley;
    if(q&&this.phase==='night'){
      if(this.cutscene)return;
      this.updateMood(dt);this.feed.update();this.keepsake.update(dt);
      if(this.lastQuest!==q.serial){
        this.lastQuest=q.serial;
        if(q.water===5)this.parts.night.setDawn(1);
        this.pendingArrival='';
        this.afterHandoff=false;
        // The handoff belongs to the pickup interaction, not the distant ice.
        if(q.id==='flask')return;
        if(q.id==='pump'){this.afterHandoff=true;this.valleyMoment('all','flask');return}
        if(['net','wrap','valves'].includes(q.id)){
          this.pendingArrival=q.id;this.valleyMoment('depart');return;
        }
        if(['joint','sample'].includes(q.id)){this.pendingArrival=q.id;prepareDialogue(q.id,this.parts.narrator.dialogueVoice);return}
        this.valleyMoment();
      }else if(this.afterHandoff){
        this.afterHandoff=false;this.valleyMoment();
      }else if(this.pendingArrival===q.id){
        const k=this.parts.world.keeper,p=q.target;
        if(Math.hypot(k.x-p.x,k.z-p.z)<6.4){
          this.pendingArrival='';
          this.valleyMoment(q.id==='joint'||q.id==='sample'?'all':'arrive');
        }
      }
      return;
    }
    const melody=this.parts.world.melody, before=melody.notes;
    this.feed.update();
    if(this.phase==='night'){
      if(melody.parcel && this.progress.night===4 && !this.progress.parcel){
        this.progress.parcel=true;
        this.keepGains();
        this.parts.hud.announce('For Gunnar','Gift set aside','victory');
      }
      if(melody.notes>before && melody.notes<=4){
        const chapter=chapters[melody.notes-1];
        this.parts.hud.announce('Note '+melody.notes+' of 4',chapter.clue,'victory');
        for(let i=0;i<melody.notes;i++) this.parts.sfx?.play('chime',{
          rate:noteRates[i],volume:.34,delay:i*.31,minGap:0
        });
      }
    }
    this.updateMood(dt);
    if (this.keepsake.update(dt)) return;
    if (this.phase === 'night') this.updateNight(dt);
    else if (this.phase === 'midnight') this.updateMidnight(dt);
    else if (this.phase === 'dawn') this.updateDawn();
  }

  /** The night's mood: the ambience and music by its tension, the dark round the view, the candles' burn, the fog and the wind. */
  private updateMood(dt: number): void {
    const { world, overlay, night } = this.parts, clock = world.clock, tension = this.tension();
    this.parts.ambience?.setTension(tension);
    this.parts.ambience?.setWind(world.weather.strength);
    this.parts.bgm?.setTension(tension);
    if(this.phase==='night'&&world.route.enabled&&!this.keepsake.holding)this.parts.bgm?.village(world.clock.night,world.route.active,world.route.escort);
    const darkness = this.phase === 'midnight' ? (this.early ? 0.55 : 0.95) : this.phase === 'dawn' ? Math.max(0, 0.25 - this.phaseTime * 0.06) : 0.22 + tension * 0.35 + (clock.progress > NIGHT.warningAt ? 0.15 : 0);
    overlay.setDarkness(darkness);
    // The candles burn a little lower as the night goes on, shudder when the Gloam comes, and flare at dawn. The shudder
    // is slow (about 2 Hz, never a strobe) and, for people who ask for less motion, a single dip.
    this.gutter = Math.max(0, this.gutter - dt * 0.6);
    const shudder = this.gutter > 0 ? this.gutter * (reducedMotion ? 0.2 : 0.28 + 0.1 * Math.sin(this.phaseTime * 13)) : 0;
    if (this.phase === 'midnight' && !this.early) night.candleScale.value = Math.max(0.55, night.candleScale.value - dt * 0.2);
    else if (this.phase === 'dawn') night.candleScale.value = Math.min(1.25, night.candleScale.value + dt * 0.2);
    // Each lane woken (a ward burning) makes every candle burn a little warmer for the rest of the night.
    else night.candleScale.value = (1 - clock.progress * 0.12) * (1 - shudder) * (1 + world.wardsLit * 0.04);
    night.fogDensity.value = this.phase === 'dawn' ? Math.max(0.02, night.fogDensity.value - dt * 0.01) : 0.045 + clock.progress * 0.02;
    night.wind.value = world.weather.strength;
  }

  meet(key:string){
    const w=this.parts.world,r=w.route;
    if(!this.playable||this.phase!=='night'||!r.villagers.has(key))return false;
    const line=conversation(w,key);
    if(!line)return false;
    this.playCutscene(villageScene(this.kit,line,key));return true;
  }
  private updateNight(dt: number): void {
    // A story moment holds the night still (the clock, the wind and the Gloam wait: see `simulating`).
    if (this.cutscene) { this.camera.dropOpening(); return; }
    this.camera.flyOpening(dt);
    const { world } = this.parts;
    const clock = world.clock;
    if (world.crew.rescueLeft>=0 && this.crewCannotRecover(dt)) return;
    if(this.playable){
      const r=world.route;
      if(r.enabled && clock.night===1 && this.phaseTime>=3.5 && !r.seen.has('gateGreeting')){
        r.seen.add('gateGreeting');
        const goal=this.goal;
        const squirrel=r.locals.find(a=>a.kind==='Ekorre'&&a.hp>0);
        if(goal?.kind==='pumpkins' && !goal.done && squirrel && !r.active &&
          Math.hypot(squirrel.x-world.keeper.x,squirrel.z-world.keeper.z)<8){
          const [gift,lamp]=this.feed.goals.stops(world,goal);
          if(gift && lamp){
            this.camera.coveredByScene(goal.id);
            this.playCutscene(gateScene(this.kit,squirrel,gift,lamp));
            return;
          }
        }
      }
      const scene=nextEncounter(world);
      // Let the final brake register above the stopped cart before cutting away.
      if(scene==='safe'&&world.route.cartStopped&&world.route.cheer>.68)return;
      if(scene){this.playCutscene(villageScene(this.kit,scene));return;}
    }
    this.watchClock(dt);
    this.scareCamera(dt);
    if(world.route.perfect){world.route.perfect=false;if(!reducedMotion)this.hitStop(.18,.48,true);}
    this.holdHitStop(dt);
    this.speakNight(dt);
    this.watchReunion(dt);
    if (this.cutscene) return;
    // The crew is the Keeper's life: every flame out, the hour is lost (before a fight's own step, which may hold the rest).
    if (this.crewCannotRecover(dt)) return;
    // The Hallow-fire caught: the Snuffer wakes immediately (before watchGoal can react to the finished goal).
    if(world.route.done&&world.route.hour===5){this.camera.abort();this.beginFinale();return;}
    if(world.route.enabled&&world.gloam.beaten&&!this.progress.gloamBeaten)this.gloamBeaten();
    if(world.route.active){this.bellPending=false;this.tolls=0;return;}
    if (!world.route.enabled && world.beaconLit && this.battle.state === 'off') { this.bellPending = false; this.tolls = 0; this.camera.abort(); this.battle.wake(); return; }
    if (this.battle.state === 'on' && this.battle.update(dt)) return;
    // (In the battle the goal is the Snuffer: no flight out to show a goal, no hour ending early.)
    if (!this.inBossFight && this.watchGoal(dt)) return;
    // The Gloam's lair: stepping into the Old Well's clearing from nine o'clock wakes its fight.
    if (this.lair.state === 'on' && this.lair.update(dt)) return;
    if (!world.route.enabled && this.lairDue()) { this.lair.wake(); return; }
    // Now and then, a frame of the crew on the move for the share card.
    this.photoTimer -= dt;
    if (this.photoTimer <= 0 && (world.crew.followers.length >= 4 || !this.photo)) { this.photoTimer = 16; this.snapshot(); }
    if (clock.running && clock.finished) this.beginMidnight();
  }

  /**
   * Granny's word in the night (not while the camera flies out to show a new goal: that is the hour's own moment, time
   * held still; nor while the voice that only sounds like her calls), and that voice, waiting for its moment.
   */
  private speakNight(dt: number): void {
    const { world } = this.parts, free = this.simulating && !this.inBossFight && !world.inArena;
    if (this.camera.reveal < 0 && this.lair.state === 'off') this.guide.update(dt, world, world.clock.progress >= NIGHT.warningAt);
    // (The thief calls from the woods only in free play, and never once it is in the Hollow, fighting or redeemed.)
    this.keepsake.celebrate(dt);
    if(world.route.enabled)return;
    this.far.update(dt, free && this.camera.reveal < 0 && !world.snuffer.present && !this.progress.runWon && world.clock.running);
  }



  /**
   * The Gloam's fight is due: from nine o'clock (and before midnight's last hour has its own foe), Well Lane's thorns
   * burned, the Gloam not yet beaten, and the little Keeper stepping into the Old Well's clearing (not mid goal-flight,
   * keepsake or hit-stop).
   */
  private lairDue(): boolean {
    const { world } = this.parts, night = world.clock.night;
    if (this.lair.state !== 'off' || this.progress.gloamBeaten || world.gloam.beaten || night < GRANNY_HOUR || night >= HOURS) return false;
    if (this.camera.reveal >= 0 || this.stopFor > 0 || !world.brambles.gate('well')?.cleared) return false;
    return this.lair.inLair();
  }

  /**
   * The Gloam is beaten (its end scene still to play): kept for good this run at once (Oct 15 2026 review: it was kept
   * only after the scene, so quitting or a phone reloading the tab during it meant the whole fight again).
   */
  private keepGloamBeaten(): void { this.progress.gloamBeaten = true; this.progress.metGloam = true; saveProgress(this.progress); this.fights.checkpoint = null; }

  /** The Gloam's end scene is over: the night's music back; past nine o'clock with Ingrid still not found, she is found at once. */
  private gloamBeaten(): void {
    this.keepGloamBeaten();
    this.nightMusic();
    if (!this.progress.found && this.parts.world.clock.night > GRANNY_HOUR) { this.reunionAt = 0; this.forceReunion = true; }
  }

  /** Only a running exploration hour may summon the hunter or warn that the bell is near. */
  private watchClock(dt: number): void {
    const { world } = this.parts;
    const clock = world.clock, night = clock.night;
    if (!clock.running || this.inBossFight) return;
    const arrival = NIGHT.gloamArrival[Math.min(night - 1, NIGHT.gloamArrival.length - 1)];
    // From nine o'clock until its boss battle at the Old Well is won, the Gloam waits in its lair instead of roaming the woods.
    const nestingInLair = !this.progress.gloamBeaten && night >= GRANNY_HOUR && night < HOURS;
    if (!world.route.enabled && !nestingInLair && clock.progress >= arrival && world.gloam.state === 'dormant' && !world.gloam.banished) this.gloamArrives(dt);
    if (!this.warned && clock.progress >= NIGHT.warningAt) {
      this.warned = true;
      this.tolls = 3; this.tollTimer = 0;
      this.bellPending = true;
    }
    // The bell's verse waits for a gap if Granny is in the middle of an alarm (once a run, from nine o'clock, the thief
    // says it from the woods instead).
    if (this.bellPending) {
      const far = this.progress.runWon ? null : this.far.bell(), narrator = this.parts.narrator;
      // (The first time it nears with a ward lit, she says a lit ward keeps its Wicks safe too: `LANTERNS.haven`.)
      const ward = !far && !this.wardBellSaid && world.wardsLit > 0 && narrator.has('night.bell.ward');
      if (narrator.say(far ?? (ward ? 'night.bell.ward' : 'night.bell'), { priority: 'alert', fresh: BELL_FRESH })) {
        this.bellPending = false;
        if (far) this.far.saidBell(far);
        if (ward) this.wardBellSaid = true;
      }
    }
    this.ringTolls(dt);
  }

  /**
   * The Gloam comes for the hour. The first time this run (late in the second hour: only its brood has been seen till
   * now) the night holds still for its meeting (`gloamMeeting`): its spiderlings run home to it, it steps out of the
   * dark in front of the little Keeper, rears, is named, and slips back into the dark to hunt. Waits out a goal flight,
   * a keepsake held up or a hit-stop, and, while the Keeper stands where no line can be staged (deep in Old Jack's
   * garden, which it keeps out of), comes a little later (looked for twice a second, up to `MEET_BY` of the hour); then
   * it simply arrives (and Granny says so).
   */
  private gloamArrives(dt: number): void {
    const { world, view } = this.parts, gloam = world.gloam, keeper = world.keeper, spot = this.meetSpot;
    const meet = !this.progress.metGloam && !keeper.aboard && keeper.down <= 0;
    let staged = false;
    if (meet) {
      if (this.camera.reveal >= 0 || this.stopFor > 0) return;
      this.meetLook -= dt;
      if (this.meetLook > 0) return;
      this.meetLook = 0.5;
      staged = gloam.meetingSpot(Math.atan2(view.forwardX, view.forwardZ), spot);
      // (Only its own hour waits for a line: an hour after, it comes on time, met or not.)
      if (!staged && world.clock.progress < MEET_BY && world.clock.night <= NIGHT.gloamArrival.findIndex(at => at <= 1) + 1) return;
    }
    this.meeting = staged;
    gloam.arrive();
    this.meeting = false;
    // Its scouts' work is done: they run home to it (the big one hunts now).
    world.brood.recall(gloam.x, gloam.z);
    if (!staged) return;
    this.progress.metGloam = true; saveProgress(this.progress);
    this.guide.metGloam();
    this.playCutscene(new Cutscene(gloamMeeting(this.kit, spot), { letterbox: true, skippable: true, handBack: 1.3, onEnd: () => {
      gloam.resume();
      this.parts.hud.announce('Nystan', 'Watch for the loose thread', 'foe');
    } }));
  }

  /**
   * Every flame out is the hour lost (the crew is the Keeper's life: `KEEPER.blows`): no Wick lit, none held captive
   * to win back, and (outside a boss's fight) none waiting in Old Jack. In a fight only the Wicks in its arena count:
   * those shut out by its thorns cannot come. Wicks lying snuffed that no lantern can relight end the hour early instead.
   */
  private crewCannotRecover(dt:number): boolean {
    const { world } = this.parts, fighting = this.bossFightOn;
    const crew=world.crew;
    if (fighting ? crew.litInFight>0 : crew.litCrew>0 || world.hearth.waiting>0) {
      crew.rescueLeft=-1;
      return false;
    }
    if (crew.downCount(fighting)>0) {
      crew.rescueLeft=crew.rescueLeft<0?10:Math.max(0,crew.rescueLeft-dt);
      if(crew.rescueLeft===0)this.beginFall();
      return true;
    }
    crew.rescueLeft=-1;
    if (!fighting && crew.captives>0) return false;
    if (fighting || world.crew.size === 0) { this.beginFall(); return true; }
    if (!world.relightable) { this.beginMidnight(); return true; }
    return false;
  }


  /** Hold time at `scale` for `seconds` (real time), then snap back (or, `ease`, let it ease back). */
  private hitStop(seconds: number, scale: number, ease = false): void {
    if (seconds <= this.stopFor && scale >= this.stopScale) return;
    this.stopFor = seconds * (reducedMotion ? 0.5 : 1); this.stopScale = scale; this.stopEase = ease;
  }

  private holdHitStop(dt: number): void {
    if (this.stopFor <= 0) return;
    this.stopFor -= dt;
    if (this.stopFor > 0) this.timeScale = this.stopScale;
    else if (!this.stopEase) this.timeScale = 1;
  }

  /** When the Gloam rears up near the crew, the camera drops low toward it and time slows for a heartbeat. */
  private scareCamera(dt: number): void {
    const { world, view } = this.parts;
    if (this.inBossFight) {
      if (this.scareFraming) { this.scareFraming = false; view.release(); }
      // (An eased hit-stop in a fight eases back too: the roll's breath of slow motion and the coach's first slow stayed
      // at 0.35 and 0.3 until another hit-stop happened to reset them.)
      this.timeScale += (1 - this.timeScale) * Math.min(1, dt * 3);
      return;
    }
    const gloam = world.gloam, keeper = world.keeper;
    const dx = gloam.x - keeper.x, dz = gloam.z - keeper.z;
    // (A charge is framed only while it rears: then the player needs the view to aim their throws at it.)
    const rearing = gloam.state === 'charge' && gloam.stateTime < GLOAM.charge.windup;
    const striking = (gloam.striking || rearing) && dx * dx + dz * dz < 20 * 20;
    if (striking) {
      // Low behind the Keeper, looking past them up at the Gloam.
      const mx = keeper.x + dx * 0.45, mz = keeper.z + dz * 0.45;
      view.frame(mx, world.map.ground(mx, mz) + 0.9, mz, 10, 0.3, Math.atan2(-dx, -dz));
      this.scareFraming = true;
    } else if (this.scareFraming) { this.scareFraming = false; view.release(); }
    const goal = gloam.state === 'windup' && striking ? 0.45 : 1;
    this.timeScale += (goal - this.timeScale) * Math.min(1, dt * (goal < this.timeScale ? 10 : 3));
  }

  /**
   * The Hallow-fire caught: the finale plays (the Snuffer burned free, the Heart Lantern carried home, Old Jack awake,
   * the sunrise), then the dawn's report. Its Wick puppets are cleared before the score is counted.
   */
  private beginFinale(): void {
    const { world, input, overlay } = this.parts;
    this.keepWin(); this.fights.checkpoint = null;
    this.phase = 'dawn'; this.phaseTime = 0; this.calm();
    input.release(); input.enabled = false;
    world.stopRinging();
    overlay.hideCard();
    this.parts.bgm?.village(1,false,false);
    this.parts.ambience?.setLevel(0.6); this.parts.ambience?.setTension(0);
    this.parts.narrator.channel = 'clear';
    this.playCutscene(new Cutscene(winterBook(this.kit,true), { letterbox: true, skippable: true, holdFrame: true, onEnd: () => this.afterFinale() }));
  }

  /**
   * The Snuffer is beaten: the win is kept now, not after the finale and the credits (Oct 15 2026 review: two and a half
   * minutes in which a tab closed, a quit or a phone reloading it lost the win and played the last hour again). The
   * dawn's report (`endNight`) still counts the hour, posts it and keeps the run's tally.
   */
  private keepWin(): void {
    const { world } = this.parts, progress = this.progress, night = world.clock.night;
    const crew = Math.max(1, world.crew.litCrew + world.hearth.waiting);
    progress.won = true; progress.runWon = true;
    progress.bestCrew = Math.max(progress.bestCrew, crew);
    progress.bestNights = Math.max(progress.bestNights, night);
    progress.night = Math.max(progress.night, night + 1); progress.crew = crew;
    this.keepGains();
  }

  /**
   * The finale has faded to black on Granny's "The end": the village is set for the morning and the credits roll
   * (`creditsScene`, over the dawn with frames of the player's night), then the dawn's report on the credits' last frame.
   */
  private afterFinale(): void {
    this.parts.world.winter.gift=-1;this.parts.world.winter.crown=null;
    const { world, night, stage, cinema } = this.parts;
    stage.reset();
    world.hearth.wake(3, true); world.setHearthKindle(1);
    for (const lantern of world.lanterns.list) if (!lantern.beacon && !lantern.lit) world.setLanternLit(lantern.id, true);
    night.setDawn(1);
    this.parts.bgm?.play('dusk');
    // (Still black from the finale's fade: the credits fade up out of it.)
    cinema?.setFade(1);
    this.playCutscene(new Cutscene(creditsScene(this.kit), { letterbox: true, skippable: true, holdFrame: true, onEnd: () => this.endNight(false, true) }));
  }

  private snapshot(): void {
    void requestFrame().then(frame => {
      if (!frame) return;
      releaseCanvas(this.photo);
      this.photo = frame;
    });
  }

  /**
   * Every flame out (Oct 14 2026, Ricardo: "we need a proper game over screen"): before it, the dark falls. Time slows
   * to a held breath, the lens draws in on the little Keeper, the colour drains and the vignette closes, the music
   * stops on a last snuff and a low toll, and the woods go black; the game over screen (`reportView`) comes up out of
   * it. A fight ends with the black (its foe and thorns stay in the frame until then).
   */
  private beginFall(): void {
    const { world, input, hud, overlay, view, grade, narrator } = this.parts;
    // (Lost in a boss's fight: the thirds of it burned so far stay burned on the next try.)
    if (this.battle.state === 'on') this.fights.fell(world.snuffer.phase);
    else if (this.lair.state === 'on') this.fights.fell(world.gloam.fightPhase);
    this.zoomBeforeFall = this.bossFightOn ? 1 : view.zoomLevel;
    this.phase = 'fallen'; this.phaseTime = 0; this.fell = true; this.fallTolled = false;
    this.calm(); this.timeScale = FALL.slow;
    input.release(); input.enabled = false;
    hud.hide(); overlay.hideCard();
    world.stopRinging(); world.clearGoalTargets();
    narrator.stop();
    view.setZoom(0);
    grade.to(LOOKS.fading, FALL.seconds - FALL.black);
    this.parts.bgm?.play(null);
    this.parts.ambience?.setLevel(0.3);
    this.parts.sfx?.play('snuff', { volume: 0.9, rate: 0.75 });
    this.parts.stage.keeperAct('gasp');
  }

  private updateFall(dt: number): void {
    const { grade } = this.parts;
    this.timeScale = Math.max(FALL.held, this.timeScale - dt * 0.45);
    // A low toll, and the little Keeper shrinks into the dark.
    if (!this.fallTolled && this.phaseTime > FALL.toll) { this.fallTolled = true; this.parts.sfx?.play('toll', { volume: 0.7, rate: 0.78 }); this.parts.stage.keeperAct('worry'); }
    if (this.phaseTime > FALL.seconds - FALL.black && this.phaseTime - dt <= FALL.seconds - FALL.black) grade.to(LOOKS.gone, FALL.black * 0.55);
    grade.update(dt);
    this.parts.overlay.setDarkness(0.4 + 0.6 * smoothstep(0, FALL.seconds, this.phaseTime));
    if (this.phaseTime < FALL.seconds) return;
    // (Out of the fight under the black: its thorns, its hold on the camera, any hit-stop the last blow left running.)
    this.battle.stop(); this.lair.stop(); this.calm();
    this.endNight(true);
  }

  private updateDawn(): void {
    if (this.photoTimer > -1000 && this.phaseTime > DAWN_PHOTO) { this.photoTimer = -1000; this.snapshot(); }
  }

  private beginMidnight(early = false): void {
    const { world, input, view, overlay } = this.parts;
    this.battle.stop(); this.lair.stop();
    this.phase = 'midnight'; this.phaseTime = 0; this.calm(); this.early = early;
    input.release(); input.enabled = false;
    world.stopRinging();
    const hearth = world.map.hearth;
    view.frame(hearth.x, world.map.ground(hearth.x, hearth.z), hearth.z + 2, 24);
    this.tolls = 4; this.tollTimer = 0;
    if (early) overlay.showCard('THE HOUR IS DONE', `On to ${tollTitle(world.clock.night).toLowerCase()}`, 'The hour ends early. Everyone under the tree is safe.', 3.6, 'warm');
    else overlay.showCard('THE BELL TOLLS', tollTitle(world.clock.night), 'Kottar outside the tree’s glow or a lit ward will be lost.', 3.6, 'danger');
    const lost = world.midnight();
    // (With the hour's goal missed and everyone home, there is nothing to be proud of yet: the report says what is left.)
    const missed = !early && !!this.goal && !this.goal.done;
    // (The hour is over: what Granny is saying ends with its sentence, and what waited to be said about it goes.)
    if (lost > 0) this.parts.narrator.say('night.midnight.lost', { priority: 'story', tone: 'cold', handover: true });
    else if (!missed) this.parts.narrator.say('night.midnight.safe', { priority: 'story', tone: 'warm', handover: true });
    // Home early, the warm tune; at the bell, the music falls silent under the tolling.
    this.parts.bgm?.play(early ? 'dusk' : null);
  }

  private updateMidnight(dt: number): void {
    this.ringTolls(dt);
    if (this.phaseTime > Math.max(4.2, this.parts.narrator.speaking ? 6.5 : 0)) this.endNight(false);
  }

  private ringTolls(dt: number): void {
    if (this.tolls <= 0) return;
    this.tollTimer -= dt;
    if (this.tollTimer > 0) return;
    this.tollTimer = 1.15;
    this.tolls--;
    this.parts.sfx?.play('toll', { volume: 0.8, rate: 0.98 + this.tolls * 0.01 });
  }

  /** The night is over (midnight, dawn, or every flame lost): report, save, and set up tomorrow. */
  private endNight(wiped: boolean, victory = false): void {
    const { world, report, input, overlay, hud } = this.parts;
    this.phase = 'report'; this.phaseTime = 0;
    // The goal's outlines go with the hour (the report and the title show none).
    world.clearGoalTargets();
    input.release(); input.enabled = false;
    hud.hide(); overlay.hideCard();
    // At dawn everyone still lit comes home.
    const night = world.clock.night, survivors = wiped ? 0 : victory ? world.crew.litCrew + world.hearth.waiting : world.survivors;
    const progress = this.progress;
    const gameOver = survivors === 0;
    // The bell rang before the hour's goal was met (home early, it was): the hour is played again.
    const missed = !gameOver && !victory && !this.early && this.goal && !this.goal.done ? this.goal.text : null;
    const run = this.tallyRun(gameOver || !!missed);
    // (Lost in a boss's fight: TRY AGAIN goes back to it.)
    const fight = gameOver ? this.fights.lost(night) : null;
    const outcome: NightOutcome = {
      night, rescued: run.rescued, crewAtStart: this.crewAtStart, survivors, pumpkins: world.pumpkins.delivered, hatched: this.hatchedTonight, taken: world.crew.takenTonight, gloamBeaten: world.gloam.beaten,
      lost: world.crew.lostTonight, blown: world.blownTonight, lanterns: world.lanterns.litCount, lanternsTonight: world.lanternsTonight,
      totalLanterns: world.lanterns.total, victory, gameOver, retry: missed, photo: this.photo, run: victory ? { ...run } : undefined,
      fightRetry: fight ? { foe: fight.foe, crew: fight.inFight, thirds: fight.phase } : undefined,
    };
    this.outcome = outcome;
    if (!gameOver) {
      progress.bestCrew = Math.max(progress.bestCrew, survivors);
      if (victory) { progress.won = true; progress.runWon = true; }
      // Lanterns lit and thorns cleared stay so. Played again, the hour starts as it began, with the crew it set out
      // with (and the score service sees an hour that can be real: the first starts with the first crew).
      if (!missed) { progress.bestNights = Math.max(progress.bestNights, night); progress.night = night + 1; progress.crew = survivors; }
    }
    // Every flame out is an hour played again too, from the crew it began with, everything lit and burned kept (Oct 12
    // 2026: it used to start the whole run over at seven o'clock, the harshest blow for the easiest slip).
    this.keepGains();
    report.present(reportView(outcome, world));
    if (gameOver) this.parts.narrator.say('night.gameover', { priority: 'story', tone: 'cold' });
    this.parts.sfx?.play('deliver', { volume: 0.4, rate: gameOver ? 0.6 : 1 });
    this.parts.ambience?.setLevel(0.35);
    this.parts.bgm?.play(gameOver ? 'watch' : 'dusk');
    this.onOutcome(outcome);
  }

  /** The run's tally takes the hour in (what of it the tally holds already, a fight tried again, is not counted twice). */
  private tallyRun(tried: boolean): RunTally {
    const { world } = this.parts, run = this.progress.run, base = this.runBase;
    run.hatched += this.hatchedTonight - base.hatched; run.pumpkins += world.pumpkins.delivered - base.pumpkins;
    run.lost += world.crew.lostTonight + world.crew.takenTonight - base.lost;
    run.seconds += Math.round(this.hourTime - base.seconds);
    if (tried) run.tries++;
    return run;
  }

  /** NEXT HOUR / TRY AGAIN / ANOTHER CHRISTMAS EVE (a boss's fight lost: TRY AGAIN in its arena). */
  next(): void {
    if (this.phase !== 'report') return;
    this.startNight(false, this.outcome?.fightRetry ? this.fights.checkpoint : null);
  }

  /**
   * Ten o'clock or later, Well Lane awake, and the Keeper at the Well House door: Granny is found. Her voice is close
   * from then on, and she waits in the doorway with her neighbours.
   */
  private watchReunion(dt: number): void {
    const { world, stage, narrator } = this.parts;
    // (Its web is over her door until the Gloam is beaten.)
    if (this.progress.found || this.cutscene || !this.progress.gloamBeaten) { this.reunionAt = -1; return; }
    if (this.forceReunion) {
      if (this.phaseTime < 3.4) return;
    } else {
      if (world.clock.night < GRANNY_HOUR || !this.wellLaneAwake) { this.reunionAt = -1; return; }
      const keeper = world.keeper, striking = world.gloam.striking;
      const dx = keeper.x - WELL_DOOR[0], dz = keeper.z - WELL_DOOR[1];
      if (dx * dx + dz * dz > 9 * 9 || striking) { this.reunionAt = -1; return; }
      this.reunionAt = this.reunionAt < 0 ? 0 : this.reunionAt + dt;
      if (this.reunionAt < 0.8 || (narrator.speaking && this.reunionAt < 6)) return;
    }
    this.forceReunion = false; this.timeScale = 1;
    narrator.stop();
    this.playCutscene(new Cutscene(reunionScene(this.kit, () => {
      this.progress.found = true; saveProgress(this.progress);
      narrator.channel = 'clear';
      world.lightWellHouse(true);
      grannyAtWellHouse(stage);
    }), { letterbox: true, skippable: true, handBack: 1.6, onEnd: () => { this.nightMusic(); this.far.owe('found'); } }));
  }

  /** The hour's own track (after a story moment in the night too). */
  private nightMusic(): void {
    const {route,clock}=this.parts.world;
    this.parts.bgm?.village(clock.night,route.active,route.escort);
  }

  private get wellLaneAwake(): boolean {
    for (const lantern of this.parts.world.lanterns.list) if (lantern.ward === 'well') return lantern.lit;
    return false;
  }

  /** Explicit HUD/key/pad action; paused and cinematic input cannot finish an hour. */
  get endHint(){
    const w=this.parts.world,t=this.hourEnding.remaining;
    if(!this.goal?.done||this.goal.kind==='beacon'||this.inBossFight)return;
    if(t>=0)return {key:'F',text:'Cancel · '+Math.ceil(t)+'s'};
    if(w.pumpkins.delivering)return {key:'Wait',text:'Gift on its way'};
    return {key:this.hourEnding.available(w,this.goal)?'F':'Move closer',text:'End hour · ✓'};
  }

  requestEndHour(): void {
    if (!this.parts.world.valley && this.playable && this.phase === 'night' && !this.inBossFight) this.hourEnding.toggle(this.parts.world, this.goal);
  }

  /** Reveal a new goal, or count down an explicitly requested departure. */
  private watchGoal(dt: number): boolean {
    const goal = this.goal;
    if (!goal || (this.parts.world.clock.night===1 && this.phaseTime<3.5)) return false;
    const cinema=this.parts.cinema;
    if(this.camera.reveal>=0&&cinema?.update(dt)){
      this.camera.abort();this.parts.input.release();cinema.arm(false);return true;
    }
    const touring=this.camera.revealGoal(dt,goal,this.phaseTime,this.scareFraming,()=>this.feed.goals.stops(this.parts.world,goal));
    cinema?.arm(touring);
    if(touring)return true;
    if (!this.hourEnding.update(dt, this.parts.world, goal)) return false;
    this.beginMidnight(true);
    return true;
  }

  /** How close the Gloam is to taking someone: 0 calm … 1 striking. */
  private tension(): number {
    const { world } = this.parts;
    const fight = this.phase === 'night' ? this.battle.tension() ?? this.lair.tension() : null;
    if (fight !== null) return fight;
    if (this.phase !== 'night') return 0;
    const gloam = world.gloam, keeper = world.keeper;
    // The brood too (Oct 12 2026 review: in the first hours, before the Gloam, the night never tensed): one coming for the
    // Keeper, or a pack near, quiets the crickets and brings up the drone like the big one does.
    let brood = 0;
    if (world.brood.attacking) brood = 0.65;
    else for (const spider of world.brood.spiders) {
      if (spider.state === 'pop' || spider.state === 'gone' || spider.state === 'home') continue;
      brood = Math.max(brood, 0.3 * Math.max(0, 1 - hypot2(spider.x - keeper.x, spider.z - keeper.z) / 14));
    }
    if (!gloam.present) return brood;
    const dx = gloam.x - keeper.x, dz = gloam.z - keeper.z, near = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz) / 26);
    const intent = gloam.state === 'windup' || gloam.state === 'lunge' || gloam.state === 'charge' ? 1 : gloam.state === 'stalk' ? 0.7 : gloam.state === 'watch' || gloam.state === 'arrive' ? 0.45 : gloam.state === 'flee' ? 0.1 : 0.3;
    return Math.max(brood, Math.min(1, intent * (0.4 + near * 0.8)));
  }
}

