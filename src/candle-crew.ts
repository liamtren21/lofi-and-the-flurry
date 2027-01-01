import { WinterLandmarks,loadLandmarks,releaseLandmarks } from './world/winter-landmarks.js';
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import { CALL, GLOAM, MAX_STEPS_PER_FRAME, STEP } from './config.js';
import { NightWorld } from './game/night-world.js';
import { Presenter } from './game/presenter.js';
import { WorldFx } from './game/world-fx.js';
import {loadDusk} from './render/winter-light.js';
import { Director } from './game/director.js';
import { NightRender } from './render/night-material.js';
import { GroundView } from './world/ground-view.js';
import { ForestView, TRUNK_CLEAR } from './world/forest-view.js';
import { HearthView } from './items/hearth-view.js';
import { PumpkinView } from './items/pumpkin-view.js';
import { LanternView } from './items/lantern-view.js';
import { WaterView } from './world/water-view.js';
import { ThornFire } from './fx/thorn-fire.js';
import { SkyView } from './world/sky-view.js';
import { FloraView } from './world/flora-view.js';
import { FallingLeaves } from './fx/falling-leaves.js';
import { PropsView } from './world/props-view.js';
import { clearBoxCache } from './world/prop-kit.js';
import { loadHouseAssets, releaseHouseAssets } from './world/house-assets.js';
import { disposeLoadedScene } from './render/imported-model.js';
import { TuneFx } from './fx/tune-fx.js';
import { ActorShadows, type ShadowCasters } from './render/actor-shadows.js';
import { finish, installFinish, uninstallFinish } from './render/finish.js';
import { lensLayer } from './render/lens-layer.js';
import { silhouettes, type SilhouetteMask } from './render/silhouette.js';
import { CrewView } from './crew/crew-view.js';
import type { WickScene } from './crew/wick-life.js';
import { KeeperView } from './keeper/keeper-view.js';
import { Effects } from './fx/effects.js';
import { Trails } from './fx/trails.js';
import { Markers } from './fx/markers.js';
import { BossMarks } from './snuffer/boss-marks.js';
import { SnufferBossView } from './snuffer/snuffer-boss-view.js';
import { DrawView } from './snuffer/draw-view.js';
import { PuzzleView } from './items/puzzle-view.js';
import { KEEPSAKE_MODEL, KeepsakeView } from './items/keepsake-view.js';
import { KeepsakeModels } from './items/keepsake-models.js';
import { FollowCamera } from './camera/follow-camera.js';
import { CrewInput } from './input/crew-input.js';
import { coarsePointer } from './input/coarse-pointer.js';
import { CombatAudio } from './audio/combat-audio.js';
import {VillageMix} from './audio/village-mix.js';
import { Sfx } from './audio/sfx.js';
import { Footsteps } from './audio/footsteps.js';
import { KEEPSAKE_REWARDS, loadCharm, saveCharm } from './game/keepsake-rewards.js';
import { Bgm } from './audio/bgm.js';
import { Ambience } from './audio/ambience.js';
import { WoodlandView } from './world/woodland-view.js';
import { SpaceTrack } from './audio/space-track.js';
import type { MelodyNote, Rhythm } from './audio/music-box.js';
import { Voice } from './audio/voice.js';
import { Narrator } from './story/narrator.js';
import { Subtitles } from './ui/subtitles.js';
import {gunnarMark} from './cinematic/winter-marks.js';
import { CinemaScreen } from './ui/cinema.js';
import { MenuNavigator } from './ui/menu-navigator.js';
import { lightIngrid } from './cinematic/ingrid-light.js';
import { flightPath } from './cinematic/flight-path.js';
import { Stage } from './cinematic/stage.js';
import { Grade } from './cinematic/grade.js';
import { installMasterLimiter } from './audio/master.js';
import { holdPlaybackSession, holdingPlaybackSession, pausePlaybackSession, releasePlaybackSession } from './audio/session.js';
import { CandleTheme } from './ui/theme.js';
import { TitleScreen } from './ui/title.js';
import { SquadView } from './game/squad-view.js';
import { Hud } from './ui/hud.js';
import { Overlay } from './ui/overlay.js';
import { Report } from './ui/report.js';
import { PauseMenu } from './ui/pause.js';
import { KeepsakeBookScreen } from './ui/keepsake-book-screen.js';
import { HowToScreen } from './ui/how-to-screen.js';
import { loadKeepsakes } from './game/keepsake-book.js';
import { StoryScreen } from './ui/story.js';
import { TouchControls } from './ui/touch-controls.js';
import { LeaderboardSheet } from './ui/leaderboard.js';
import { ScoreKeeper } from './leaderboard/scores.js';
import { NightSharing } from './ui/night-sharing.js';
import { bootScreenFor } from './ui/boot-screen.js';
import { gpuSettled, hasWebGPUStorage } from './render/gpu.js';
import { QualityGovernor } from './game/quality.js';
import { prefs } from './game/prefs.js';
import { hypot2 } from './util/math.js';
import { TrampleField } from './render/trample.js';
import { TrailMap } from './render/trail-map.js';
import { GrassField, bakeGrass } from './world/grass-field.js';
import { clearPendingGeometries, releaseUploaded } from './render/memory-budget.js';
import { handheld, lightMode, safeGraphics, retryGraphics } from './render/device-tier.js';
import { storageInstancing, warmUp } from './render/instanced.js';
import { GoalRing } from './render/goal-outline.js';
import { PlayerControl } from './input/player-control.js';

/** Milliseconds within which a frame with no sim step since reuses the last light map (see `present`). */
const LIGHT_REUSE = 12;

/** Seconds a tap's landing shows on the ground. */
const TAP_MARK = 0.6;
/** Events that count as a user gesture for starting audio on every browser, iOS included. */
const GESTURES = ['pointerdown', 'touchend', 'click', 'keydown'] as const;

/** Resolves after `count` rendered frames, or after `limit` ms if frames stall for longer than that. */
function renderedFrames(count: number, limit: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, limit);
    const next = (): void => { if (--count <= 0) { clearTimeout(timer); resolve(); } else requestAnimationFrame(next); };
    requestAnimationFrame(next);
  });
}

/** Resolves after the next frame (or a short timeout, so a hidden tab goes on too): the cover repaints between boot stages. */
function nextFrame(): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 50);
    requestAnimationFrame(() => { clearTimeout(timer); setTimeout(resolve, 0); });
  });
}

/** Schedules `work` when the browser is idle (or soon after, where it has no idle callbacks) and returns a cancel handle. */
function whenIdle(work: () => void): () => void {
  const g = globalThis as {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (g.requestIdleCallback) {
    const handle = g.requestIdleCallback(work, { timeout: 2000 });
    return () => g.cancelIdleCallback?.(handle);
  }
  const timer = setTimeout(work, 60);
  return () => clearTimeout(timer);
}

/**
 * Kottar: Until Midnight — help Britta return the star to the village.
 * This root owns every system and runs the fixed step.
 */
@ENGINE.GameClass()
export class CandleCrewGame extends ENGINE.SceneNode {
  ready = false;
  private sim: NightWorld | null = null;
  private presenter: Presenter | null = null;
  private director: Director | null = null;
  private night: NightRender | null = null;
  private view: FollowCamera | null = null;
  private ground: GroundView | null = null;
  private forest: ForestView | null = null;
  private landmarks:WinterLandmarks|null=null;
  private hearthView: HearthView | null = null;
  private pumpkinView: PumpkinView | null = null;
  private lanternView: LanternView | null = null;
  private waterView: WaterView | null = null;
  private thornFire: ThornFire | null = null;
  /** The thorns the hour asks to burn, ringed on the ground. */
  private goalRing: GoalRing | null = null;
  private skyView: SkyView | null = null;
  private woodland: WoodlandView | null = null;
  private flora: FloraView | null = null;
  /** The grass, and the field of little springs everyone on foot presses into it and the plants (render only). */
  private grass: GrassField | null = null;
  private trample: TrampleField | null = null;
  /** The paths trodden through the grass, kept for a while (see TrailMap). */
  private paths: TrailMap | null = null;
  private leaves: FallingLeaves | null = null;
  private readonly leafAhead = new THREE.Vector3();
  private props: PropsView | null = null;
  /** Whether a village home is lit now (read by the props view every frame; made once, not a closure per frame). */
  private tintFlask(area:number|null){
    const style=document.documentElement.style;
    if(area===null)style.removeProperty('--valley-pin');
    else style.setProperty('--valley-pin',KEEPSAKE_REWARDS[area].color);
  }
  private tune: TuneFx | null = null;
  private shadows: ActorShadows | null = null;
  private readonly boxPoint = new THREE.Vector3();
  /** The tune, for the Keeper's waltz and the notes: where it is, and the melody notes that sounded this frame. */
  private readonly rhythm: Rhythm = { beat: 0, phase: 0, length: 0.5 };
  private readonly melody: MelodyNote[] = [];
  /** What the crew reacts to this frame: the tune, the wind, the Gloam striking. */
  private readonly wickScene: WickScene = { rhythm: null, calling: false, wind: 0, howling: false, striking: false, pumpkins: null, shake: 0 };
  private readonly shadowCasters: ShadowCasters = { actors: null, gloam: null, spiders: [], spiderCount: 0, plants: [] };
  private finishReady = false;
  /** The finish's knobs, for tuning the look in a running game (captures, the console). */
  readonly finish = finish;
  /** The see-through figures (`enabled`, for tuning and A/B in a running game). */
  readonly silhouettes: SilhouetteMask = silhouettes;
  private squadView:SquadView|null=null;
  private crewView: CrewView | null = null;
  private keeperView: KeeperView | null = null;
  private effects: Effects | null = null;
  private trails: Trails | null = null;
  private markers: Markers | null = null;
  private bossMarks: BossMarks | null = null;
  private bossView: SnufferBossView | null = null;
  /** The Snuffer's draw as it is seen: flames straining, ribbons of light (`SNUFFER.draw`). */
  private drawView: DrawView | null = null;
  private keepsakeView: KeepsakeView | null = null;
  private keepsakeModels: KeepsakeModels | null = null;
  private puzzleView: PuzzleView | null = null;
  private input: CrewInput | null = null;
  private readonly villageMix=new VillageMix();
  private sfx: Sfx | null = null;
  private combat: CombatAudio | null = null;
  private footsteps: Footsteps | null = null;
  private bgm: Bgm | null = null;
  private ambience: Ambience | null = null;
  private box: SpaceTrack | null = null;
  private voice: Voice | null = null;
  private subtitles: Subtitles | null = null;
  private cinema: CinemaScreen | null = null;
  private menus: MenuNavigator | null = null;
  private narrator: Narrator | null = null;
  private stage: Stage | null = null;
  /** The story's other actors: the Snuffer, Granny, the Heart Lantern. */
  private board: LeaderboardSheet | null = null;
  private readonly scores = new ScoreKeeper();
  /** Each hour's end going out: its card, the boards and SHARE. */
  private readonly sharing = new NightSharing({ report: () => this.report, board: () => this.board, shown: () => this.director?.outcome ?? null }, this.scores);
  private quality: QualityGovernor | null = null;
  private theme: CandleTheme | null = null;
  private title: TitleScreen | null = null;
  private hud: Hud | null = null;
  private overlay: Overlay | null = null;
  private report: Report | null = null;
  private pause: PauseMenu | null = null;
  private book: KeepsakeBookScreen | null = null;
  private howTo: HowToScreen | null = null;
  private story: StoryScreen | null = null;
  private touch: TouchControls | null = null;
  private removeLimiter: (() => void) | null = null;
  private disposed = false;
  private removeGraphicsWatch?: () => void;
  private watchGraphics(container:HTMLElement, backend?:{gl?:WebGL2RenderingContext;device?:GPUDevice}):void {
    let active=true;
    let notice:HTMLDivElement|undefined;
    const lost = () => {
      if (!active || this.disposed || notice) return;
      notice=document.createElement('div');
      notice.setAttribute('role','alert');
      notice.style.cssText='position:absolute;inset:0;z-index:2147483647;display:grid;place-content:center;justify-items:center;gap:18px;background:#22233c;color:#ffedcb;text-align:center;font:bold 20px KottarBaloo,sans-serif;padding:24px';
      notice.textContent='Lofi lost the graphics connection. Close other 3D tabs before reloading.';
      const reload=document.createElement('button');
      reload.textContent=safeGraphics?'Reload in safe mode':lightMode?'Try safe mode':'Reload with lighter graphics';
      reload.style.cssText='font:inherit;border:2px solid #ffda93;border-radius:24px;background:#a62331;color:white;padding:10px 20px;cursor:pointer';
      reload.onclick=retryGraphics;
      notice.append(reload);
      container.append(notice);
      reload.focus();
    };
    const canvas=backend?.gl?.canvas;
    canvas?.addEventListener('webglcontextlost',lost);
    void backend?.device?.lost?.then(info=>{if(info.reason!=='destroyed')lost();});
    this.removeGraphicsWatch=()=>{active=false;canvas?.removeEventListener('webglcontextlost',lost);notice?.remove();};
  }
  private readonly fx = this.makeFx();
  private accumulator = 0;
  private clock = 0;
  private readonly center = { x: 0, z: 0 };
  /** The player's hands: walking, aiming, throwing, the roll and the call. */
  private readonly player = new PlayerControl(() => this.unlock(), text=>this.overlay?.warn(text,1.75));
  /** When the game became ready (ms): a window that loses focus in its first second (a frame settling) does not pause it. */
  private readyAt = 0;
  private castCover?:HTMLElement;
  private waitingForCast(sim:NightWorld,director:Director|null){
    if(!this.ready||!director||!this.squadView)return false;
    const message=sim.valley?this.squadView.cast.valleyReady(sim):director.phase==='title'?'':this.squadView.cast.prepare(sim.route.hour,director.phase==='intro');
    if(!message){
      if(this.castCover)this.castCover.hidden=true;
      return false;
    }
    if(this.castCover){
      this.castCover.hidden=false;
      if(this.castCover.textContent!==message)this.castCover.textContent=message;
    }
    return true;
  }
  private lastFrameAt = 0;
  private readonly sleepingChildren = new WeakSet<THREE.Object3D>();
  private readonly keeperPoint = new THREE.Vector3();

  constructor() { super(); this.isRoot = true; }

  /** The small presentation helpers, reading the views the boot builds. */
  private makeFx(): WorldFx {
    const root = this;
    return new WorldFx({
      get trample() { return root.trample; }, get paths() { return root.paths; }, get stage() { return root.stage; },
      get crewView() { return root.crewView; }, get effects() { return root.effects; }, get sfx() { return root.sfx; }, get props() { return root.props; },
    });
  }

  override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    this.disposed = false;
    void this.boot().catch(error => {
      if (this.disposed) return;
      console.error('Lofi & The Flurry:', error);
      bootScreenFor(this.getWorld()?.gameContainer)?.fail('Lofi couldn’t start.');
    });
    return true;
  }

  private async boot(): Promise<void> {
    const world = this.getWorld();
    if (!world?.gameContainer) throw new Error('Missing game viewport.');
    const loading = world.beginLoadingTask('Waking the Minis…');
    try {
      await this.bootWorld(world, world.gameContainer, loading);
    } finally {
      loading.end();
    }
  }

  private async bootWorld(world: ENGINE.World, container: HTMLElement, loading: ENGINE.WorldLoadingTask): Promise<void> {
    // The loader is DOM. Do not draw the half-built valley every frame
    // while the actor and building decoders compete for memory.
    if(lightMode)this.visible=false;
    const duskReady=loadDusk();
    const cover = bootScreenFor(container), ui = world.uiManager, muted = prefs.muted();
    // Size the renderer and `r.ScreenPercentage` up front so no target is first allocated at native Retina scale on handhelds.
    this.quality = new QualityGovernor(world);
    const webgpuStorage = hasWebGPUStorage(world);
    const backend = (world.getRenderer()?.asWebGPU() as { backend?: { gl?: WebGL2RenderingContext; device?: GPUDevice } } | null)?.backend;
    this.watchGraphics(container,backend);
    storageInstancing.on = webgpuStorage || !backend?.gl;
    // Start network fetches (houses, UI stylesheets/templates/fonts, and desktop actor rigs) immediately so I/O overlaps CPU generation.
    let housesHandedOff = false;
    const houseAssetsPromise = loadHouseAssets();
    houseAssetsPromise.then(sources => {
      if (!this.disposed || housesHandedOff) return;
      for (const group of Object.values(sources)) disposeLoadedScene(group);
      releaseHouseAssets();
    }).catch(() => undefined);
    this.theme = new CandleTheme(ui, {});
    this.title = new TitleScreen(ui, { muted, onSound: this.setMuted, onPlay: this.play, onNewGame: this.newGame, onBoards: () => this.openBoard(), onBook: this.openBook, onStory: () => { if (!this.playable) return; this.unlock(); this.sfx?.menu('page',.21); this.director?.replayStory(); }, onHowTo: this.openHowTo });
    this.story = new StoryScreen(ui, { onSkip: () => { this.unlock(); this.director?.skipStory(); this.sfx?.play('ui',{rate:.85}); } });
    this.subtitles = new Subtitles(ui, {});
    this.cinema = new CinemaScreen(ui, {});
    this.hud = new Hud(ui, { muted, onToggleSound: this.setMuted, onEndHour: () => this.director?.requestEndHour(), onPause: () => { this.unlock(); this.director?.pause(); } });
    this.overlay = new Overlay(ui, {});
    this.report = new Report(ui, { onTurn:()=>this.sfx?.menu('page',.14,1.18), onNext: () => { this.unlock(); this.sfx?.play('ui'); this.board?.close(); this.director?.next(); },
      onTitle: () => { this.sfx?.play('ui'); this.board?.close(); this.director?.enterTitle(); }, onShare: this.share, onBoards: () => this.openBoard(true) });
    this.board = new LeaderboardSheet(ui, { keeper: this.scores, onClose: () => { this.sfx?.play('ui', { rate: 0.85 }); this.board?.close(); },
      onTap: () => { this.unlock(); this.sfx?.play('ui', { rate: 1.2 }); } });
    this.book = new KeepsakeBookScreen(ui, { onClose: this.closeBook, onCharm: this.equipCharm });
    this.howTo = new HowToScreen(ui, { onTurn:()=>this.sfx?.menu('page',.14,1.18), onClose: this.closeHowTo });
    this.pause = new PauseMenu(ui, { onTurn:()=>this.sfx?.menu('page',.14,1.18), onResume: this.resume, onQuit: () => { this.sfx?.play('ui'); this.director?.quitToTitle(); }, onBook: this.openBook,
      muted, onSound: this.setMuted,
      narration: prefs.narration(), onNarration: mode => { this.sfx?.play('ui', { rate: 1.1 }); prefs.setNarration(mode); if (this.narrator) this.narrator.mode = mode; } });
    this.touch = new TouchControls(ui, { onCall: held => { this.unlock(); if (this.input) this.input.touchRing = held; }, onRoll: () => { this.unlock(); if (this.input) this.input.rollPressed = true; } });
    const uiReady = (async (): Promise<void> => {
      await this.theme!.initialize();
      if (this.disposed) return;
      await Promise.all([this.overlay!, this.hud!, this.touch!, this.report!, this.pause!, this.book!, this.howTo!, this.title!, this.board!, this.story!, this.subtitles!, this.cinema!].map(component => component.initialize()));
      if (this.disposed) return;
      this.hud?.hide(); this.report?.hide(); this.pause?.hide(); this.book?.hide(); this.howTo?.hide(); this.touch?.hide(); this.story?.hide();
      await this.theme!.fontsReady();
    })();
    uiReady.catch(() => undefined);

    // The simulation first: everything else draws or plays what it reports.
    this.presenter = new Presenter();
    const sim = this.sim = new NightWorld(this.presenter);
    // (On a phone the drawn light is redrawn every other frame: see LightField.drawnEvery.)
    if (handheld()) sim.light.drawnEvery = 2;
    const night = this.night = new NightRender(sim.light, sim.map);
    silhouettes.ground = position => night.groundExact(position);
    this.view = new FollowCamera(world, this);
    // The finish turns depth back into distance with the camera's own clip range.
    finish.near.value = this.view.camera.near; finish.far.value = this.view.camera.far;
    this.view.terrain = (x, z) => sim.map.ground(x, z);
    // (And the teacup: stepping off it at the far landing, the lens stood behind it and saw only its side. Oct 14 2026.)
    this.view.roofs = (x, z) => Math.max(sim.map.roofTop(x, z), sim.teacup.coverAt(x, z));
    // (The thickets stand up to about 3.2 m, their cards reaching about a metre past the walls' circles: `THICKET` in
    // thornwood-view.ts.)
    this.view.thorns = (x, z) => sim.map.thornAt(x, z, 1) ? sim.map.ground(x, z) + 3.2 : -Infinity;
    const hearth = sim.map.hearth;
    this.view.snap(hearth.x, sim.map.ground(hearth.x, hearth.z + 3), hearth.z + 3.5);
    cover?.setStage('woods');
    loading.update(0.15, 'Snowing over the village…');
    if (!await this.settled()) return;
    // Where the grass grows, baked once: the ground under it, the grass itself, trails and footsteps read it.
    const grassMap = bakeGrass(sim.map);
    try {
      this.sfx = new Sfx(world);
      void this.sfx.loadRecorded();
      this.footsteps = new Footsteps(this.sfx, grassMap);
      this.ambience = new Ambience(world);
      // Ricardo's tracks: two under the night (`Bgm`), and the music box's own song, played when it is wound.
      this.bgm = new Bgm(world);
      this.box = new SpaceTrack(world);
      this.voice = new Voice(world);
      this.combat = new CombatAudio(this.sfx, () => !!this.voice?.speaking, () => sim.snuffer.present);
      void this.combat.load();
      this.removeLimiter = installMasterLimiter(world);
    } catch (error) { console.warn('Lofi & The Flurry: sound is unavailable.', error); }
    this.applyMuted(muted);

    this.paths = new TrailMap();
    this.ground = new GroundView(sim.map, night, this, grassMap, this.paths);
    this.forest = new ForestView(sim.map, night, this);
    // The decorative forest webs stay off in winter. Gameplay traps remain in the simulation.
    this.hearthView = new HearthView(sim.map, night, this);

    this.waterView = new WaterView(sim.map, night, this);
    this.skyView = new SkyView(night, this);
    this.woodland = new WoodlandView(sim.map, night, this);
    if (!await this.settled()) return;
    this.trample = new TrampleField();
    this.flora = new FloraView(sim.map, night, this.trample, this);
    this.grass = new GrassField(sim.map, night, this.trample, this.paths, this, grassMap, handheld());
    this.leaves = new FallingLeaves(sim.map, night, this);
    // Gate badges are now instances of the stitched star in WinterLandmarks.
    this.goalRing = new GoalRing(night, this);
    this.effects = new Effects(this);
    this.trails = new Trails(this.effects, grassMap);
    this.markers = new Markers(sim.map, night, this);
    // The spiderlings' feet: tiny dry ticks, the nearest walker's only (the Gloam's own clicks are deeper and louder).
    const keepsakeModels = this.keepsakeModels = new KeepsakeModels(night, this, world);
    this.keepsakeView = new KeepsakeView(night, sim.map, this.effects, this, keepsakeModels);
    const landscape=loadLandmarks();
    landscape.then(groups=>{
      if(this.disposed && !this.landmarks){for(const g of groups)disposeLoadedScene(g);releaseLandmarks();}
    }).catch(()=>undefined);
    const [, houseAssets, models] = await Promise.all([this.forest.load(), houseAssetsPromise, landscape]);
    if (this.disposed) return;
    this.landmarks=new WinterLandmarks(sim.map,night,this,this.hearthView.face,sim.brambles,models);
    this.lanternView = new LanternView(sim.map, night, this, this.landmarks.cast.post);
    housesHandedOff = true;
    this.props = new PropsView(sim.map, night, this, houseAssets, this.landmarks.cast.mountLamp, sim.casters);
    this.ground.bankFalls(sim.map,this.landmarks.works.root);
    this.ground.stampLights(sim.map,[...this.props.festiveLights,...this.landmarks.cast.pools]);
    night.sealShadeMask();
    // On handhelds, start actor glTF downloads only after house source buffers have been extracted and released.
    cover?.setStage('crew');
    loading.update(0.55, 'Waking the Minis…');
    if (!await this.settled()) return;
    this.squadView=new SquadView(this,night);
    const cast=this.squadView.cast;
    
    this.crewView = new CrewView(sim.map, night, this, webgpuStorage);
    this.drawView = new DrawView(this.crewView, this.effects, sim.map);
    // A Wick gone into the Snuffer's maw: its flame snuffed out in a gulp.
    this.drawView.onGulp = (x, _y, z) => { this.sfx?.playAt('snuff', x, z, { volume: 0.9, rate: 0.7, minGap: 0.05 }); this.sfx?.playAt('pop', x, z, { volume: 0.6, rate: 0.5, minGap: 0.05 }); };
    this.keeperView = new KeeperView(sim.map, night, this);
    const pins=loadCharm(loadKeepsakes());
    this.tintFlask(pins);
    this.keeperView.setCharm(pins);
    this.crewView.setCharm(pins);
    this.keeperView.effects = this.effects;
    this.tune = new TuneFx(night, this);
    this.shadows = new ActorShadows(night, this);
    cover?.setStage('gloam');
    loading.update(0.75, 'Hanging the lanterns…');
    if (!await this.settled()) return;
    await uiReady;
    if (this.disposed) return;
    // Menus by controller and keyboard, the topmost open one first.
    const menuRoot = (selector: string) => (): HTMLElement | null => world.gameContainer?.querySelector<HTMLElement>(selector) ?? null;
    const title = this.title, board = this.board, book = this.book, howTo = this.howTo, pause = this.pause, report = this.report;
    this.menus = new MenuNavigator([
      { root: menuRoot('.cc-howto'), open: () => howTo.getIsVisible(), back: this.howToBack },
      { root: menuRoot('.cc-book'), open: () => book.getIsVisible(), back: this.closeBook },
      { root: menuRoot('.cc-board'), open: () => board.isOpen, back: this.boardBack },
      { root: menuRoot('.cc-pause'), open: () => pause.getIsVisible(), back: this.pauseBack },
      { root: menuRoot('.cc-report'), open: () => report.getIsVisible(), back: this.reportBack },
      { root: menuRoot('.cc-title'), open: () => title.getIsVisible() && title.active },
    ]);

    this.presenter.attach(sim.map, this.sfx, this.effects, this.view, this.combat);
    this.crewView.life.onMoment = (wick, moment) => this.presenter?.wickMoment(wick, moment);
    this.presenter.keeperReaction = reaction => {if(!sim.valley||reaction!=='present')this.keeperView?.react(reaction)};
    // (A keepsake found is held up as its own model; until it has loaded, the golden locket.)
    this.presenter.keepsakeHeld = id => {if(!sim.valley)this.keeperView?.holdKeepsake(keepsakeModels.create(id, KEEPSAKE_MODEL.held))};
    this.input = new CrewInput(world);
    this.narrator = new Narrator(this.voice, this.subtitles);
    this.narrator.mode = prefs.narration();
    const crewView = this.crewView;
    this.stage = new Stage({ world: sim, life: () => crewView.life, effects: this.effects, sfx: this.sfx });
    this.stage.keeperAct = act => this.keeperView?.react(act);
    this.stage.keeperWatch = point => this.keeperView?.watch(point);
    this.stage.keeperBox = shown => this.keeperView?.showBox(shown);
    this.director = new Director({ world: sim, hud: this.hud, overlay: this.overlay, title: this.title, report: this.report, pause: this.pause, story: this.story,
      input: this.input, view: this.view, night, presenter: this.presenter, sfx: this.sfx, ambience: this.ambience, bgm: this.bgm,
      narrator: this.narrator, subtitles: this.subtitles, stage: this.stage, grade: new Grade(night), cinema: this.cinema, effects: this.effects,
      combat: this.combat });
    this.director.onOutcome = outcome => this.sharing.ended(outcome);
    this.director.onCharm = area => this.equipCharm(area, true);
    this.director.enterTitle();

    // Draw everything once behind the cover, the Gloam and every marker included, so a first visit compiles
    // its shaders now and not when the Gloam first steps out of the dark.
    await Promise.all([this.keeperView.globeReady,this.keeperView.brittaReady,this.crewView.modelReady,this.props.gatewayReady,this.landmarks.works.valleyCast.ready,duskReady]);
    if(this.disposed)return;
    cover?.setStage('warm');
    loading.update(0.9, 'Lighting the lanterns…');
    if (!await this.settled()) return;
    // Warm only visible forest batches, including on desktop.
    if(lightMode && !safeGraphics){
      this.visible=true;
      this.updateMatrixWorld(true);
    }
    this.warming = true;
    warmUp.on = !lightMode;
    try {
      await renderedFrames(2, 3000);
      loading.end();
      await world.whenReady({ timeoutMs: 9000, steadyFrames: 1 });
      await gpuSettled(world, 9000);
    } finally {
      this.warming = warmUp.on = false;
    }
    keepsakeModels.warmed();
    await renderedFrames(1, 1000);
    if (this.disposed) return;
    document.addEventListener('visibilitychange', this.visibility);
    window.addEventListener('blur', this.awayFromWindow);
    window.addEventListener('pagehide', this.awayFromWindow);
    for (const type of GESTURES) window.addEventListener(type, this.gesture, { capture: true, passive: true });
    this.castCover=document.createElement('div');
    this.castCover.style.cssText='position:absolute;inset:0;z-index:99999;background:#241d35;color:#fff0cd;text-align:center;align-content:center;font:bold 18px Nunito,sans-serif';
    this.castCover.hidden=true;
    container.append(this.castCover);
    this.ready = true; this.readyAt = performance.now();
    this.title.setReady(this.playable);
    cover?.reveal(this.title.menuElement, () => this.title?.arrive());
    // Nights an earlier visit could not save go up now.
    if(window.parent!==window&&new URLSearchParams(location.search).get('screening')==='1'){
      // The gallery controls live outside the game iframe. A real click there
      // must also unlock this frame's Web Audio context before the first cue.
      try {
        if (window.parent.location.origin === location.origin) {
          this.theatreHost = window.parent;
          for (const type of GESTURES) this.theatreHost.addEventListener(type, this.gesture, {capture:true,passive:true});
          if (this.getWorld()?.audioListener?.context.state !== 'running')
            this.theatreHost.postMessage({kind:'kottar-audio-locked'},location.origin);
        }
      } catch { /* Cross-origin embeds rely on gestures inside the game. */ }
      this.director.openTheatre();
    }else this.scores.flush();
  }
  /** A frame for the loading cover to paint its milestone; false if the game ended meanwhile. */
  private async settled(): Promise<boolean> { await nextFrame(); return !this.disposed; }
  private warming = false;
  /** The sim time and the moment the light map was last summed (`shine`). */
  private readonly shone = { time: -1, at: -Infinity };

  /**
   * Sum the light map from where things stand after the last step. A frame with no step since, under `LIGHT_REUSE` ms
   * after the last sum (a 120 Hz screen), keeps it; at 60 Hz, slow motion included, every frame sums (Oct 14 2026
   * review: at 120 Hz it was summed twice a step).
   */
  private shine(sim: NightWorld): void {
    const now = performance.now();
    if (sim.time === this.shone.time && now - this.shone.at <= LIGHT_REUSE) return;
    sim.shine(this.center.x, this.center.z, this.clock);
    this.shone.time = sim.time; this.shone.at = now;
  }

  /**
   * The finish's focus: the shot's own, else the Keeper. Watching a boss, it sits a little past the Keeper and the
   * miniature blur eases off, so a foe 15-20 m off behind its fire reads as more than a dark smear (Oct 14 2026 capture
   * of the Snuffer's fight).
   */
  private focusFinish(view: FollowCamera, sim: NightWorld, kx: number, kz: number): void {
    finish.paused.value = this.director?.paused ? 1 : 0;
    if (view.focusDistance !== null) { finish.focus.value = view.focusDistance; finish.blur.value = view.blur; return; }
    const watching = view.watchingFoe;
    finish.focus.value = view.camera.position.distanceTo(this.keeperPoint.set(kx, sim.map.ground(kx, kz) + 0.5, kz)) * (1 + 0.28 * watching);
    finish.blur.value = view.blur * (1 - 0.4 * watching);
  }
  private cancelPrepare: (() => void) | null = null;

  /**
   * After the title is up, in idle slices: the story's actors (a model per slice) if they are not built yet, then the
   * opening's flight through the woods (found once per map, 160 ms). A scene that needs either before then builds it
   * itself, so none of this is needed for correctness. Each slice is a block of 100 ms or more, so slices only run while
   * nothing moves (the title, a report, the pause menu): during an hour or a cutscene they wait, or play would hitch.
   */
  private prepareLater(): void {
    const defer = (ms: number): void => {
      const timer = setTimeout(() => { this.cancelPrepare = null; if (!this.disposed) this.cancelPrepare = whenIdle(step); }, ms);
      this.cancelPrepare = () => clearTimeout(timer);
    };
    const step = (): void => {
      this.cancelPrepare = null;
      if (this.disposed) return;
      const director = this.director;
      if (director && !director.paused && !((director.phase === 'title' || director.phase === 'report') && !director.cinematic)) {
        defer(1000);
        return;
      }
      const map = this.sim?.map;
      if (map) flightPath(map, 1);
    };
    this.cancelPrepare = whenIdle(step);
  }

  /** Booted, with the story's actors loaded: every way out of the title may need them (an hour's scenes, the opening). */
  private get playable(): boolean { return this.ready; }
  private play = (): void => { if (!this.playable) return; this.unlock(); this.sfx?.play('ui'); this.director?.play(); };
  private newGame = (): void => { if (!this.playable) return; this.unlock(); this.sfx?.play('ui'); this.director?.newGame(); };

  private readonly equipCharm = (area: number | null, quiet = false): void => {
    const found = loadKeepsakes();
    saveCharm(area, found);
    const pins = loadCharm(found);
    this.tintFlask(pins);
    this.keeperView?.setCharm(pins);
    this.crewView?.setCharm(pins);
    if (!quiet) this.sfx?.play('ui', { rate: 1.1 });
  };

  /** Close the sticker book (back to the pause, if it was opened from there). */
  private readonly closeBook = (): void => {
    this.sfx?.menu('page',.17,.85);
    this.book?.close();
    if (this.director?.paused) this.pause?.show();
  };

  /** How to play, over the title. */
  private readonly openHowTo = (): void => {
    if (!this.title?.active) return;
    this.unlock(); this.sfx?.play('ui', { rate: 1.1 });
    this.howTo?.open(this.input?.controls ?? 'mouse', this.input?.padFamily ?? 'xbox');
  };

  private readonly closeHowTo = (): void => { this.sfx?.play('ui', { rate: 0.85 }); this.howTo?.close(); };
  /** Back a step in how to play: from the controls to the rules, or out. */
  private readonly howToBack = (): void => {
    if (!this.howTo?.back()) this.closeHowTo();
  };
  /** Back out of the pause into the night. */
  private readonly resume = (): void => { this.sfx?.play('ui'); this.director?.resume(); };
  /** Back a step in the pause: from one of its pages to its core, or out into the night. */
  private readonly pauseBack = (): void => {
    if (!this.pause?.back()) this.resume();
  };
  /** Back from a report's ledger or credits to its core (on the core there is nowhere further back). */
  private readonly reportBack = (): void => { this.report?.back(); };
  /** Back a step in the boards (from one board to all of them, or out). */
  private readonly boardBack = (): void => {
    // (Closing from the overview, `onClose` plays the click itself: played here too, it sounded twice.)
    if (!this.board?.atOverview) this.sfx?.play('ui', { rate: 0.85 });
    this.board?.back();
  };

  /** Granny's sticker book, over the title or the pause. */
  private readonly openBook = (): void => {
    // (Only from the title taking presses or the pause: never over an hour that is running.)
    if (!(this.director?.paused || this.title?.active)) return;
    this.unlock(); this.sfx?.menu('page',.2);
    // (Over the pause, the pause steps aside for it and comes back as it closes.)
    if (this.director?.paused) this.pause?.hide();
    this.book?.open(loadKeepsakes());
  };

  private openBoard(fresh = false): void {
    if (!this.ready || this.board?.isOpen) return;
    this.unlock(); this.sfx?.play('ui');
    this.board?.open(fresh);
  }

  private share = (): void => {
    if (!this.sharing.share()) return;
    this.unlock(); this.sfx?.play('ui', { rate: 1.2 });
  };

  /** Every tap is a user gesture: the moment browsers allow sound to start. */
  private unlock(): void {
    holdPlaybackSession();
    this.sfx?.unlock();
    this.bgm?.unlock();
    const context = this.getWorld()?.audioListener?.context;
    if (context && context.state === 'running') this.ambience?.start();
    else if (context) void context.resume().then(() => this.ambience?.start()).catch(() => undefined);
  }

  private theatreHost?: Window;
  private gesture = (): void => {
    if (this.disposed) return;
    if (this.getWorld()?.audioListener?.context.state === 'running' && holdingPlaybackSession()) { this.ambience?.start(); return; }
    this.unlock();
  };

  private setMuted = (muted: boolean): void => {
    prefs.setMuted(muted);
    this.applyMuted(muted);
    // (One switch, shown in three places.)
    this.hud?.setMuted(muted); this.title?.setMuted(muted); this.pause?.setMuted(muted);
    if (!muted) {this.unlock();this.sfx?.play('ui');}
  };

  private applyMuted(muted: boolean): void { this.subtitles?.setMuted(muted);this.getWorld()?.globalAudioManager.getBus('Master')?.setVolume(muted ? 0 : 1); }

  private visibility = (): void => {
    const hidden = document.hidden;
    this.input?.release(true); this.accumulator = 0; this.lastFrameAt = 0;
    this.sfx?.setHidden(hidden); this.ambience?.setHidden(hidden); this.box?.setHidden(hidden); this.voice?.setHidden(hidden); this.bgm?.setHidden(hidden);
    if (hidden) { pausePlaybackSession(); this.director?.pause(); return; }
    const context = this.getWorld()?.audioListener?.context;
    if (context && context.state !== 'running' && context.state !== 'closed') void context.resume().catch(() => undefined);
  };

  /** Another window took the focus (alt-tab, a second monitor) while this page stays visible: the hour waits. */
  private awayFromWindow = (): void => {
    if (this.disposed || !this.ready || performance.now() - this.readyAt < 1000) return;
    this.director?.pause();
  };

  override tickPostPhysics(deltaTime: number): void {
    super.tickPostPhysics(deltaTime);
    const { sim, night, view, director, input } = this;
    if (this.disposed || (!this.ready && !this.warming) || !sim || !night || !view) return;
    const now = performance.now();
    const rawFrameSeconds = this.lastFrameAt > 0 ? (now - this.lastFrameAt) * 0.001 : deltaTime;
    this.lastFrameAt = now;
    const real = Math.min(0.067, Math.max(0, deltaTime));
    if(this.waitingForCast(sim,director)){input?.endFrame();return;}
    this.clock += real;
    this.quality?.sample(rawFrameSeconds, !!director?.simulating && !document.hidden);
    if (director && input && this.ready && !document.hidden) this.control(real, sim, director, input, view);
    // The opaque illustrated title needs no scene passes on memory-constrained devices.
    if(safeGraphics && director){
      this.visible=director.phase!=='title'||director.cinematic;
      if(!this.visible){input?.endFrame();return;}
    }
    this.stepSimulation(real, sim, director);
    director?.update(real);
    if(this.waitingForCast(sim,director)){input?.endFrame();return;}
    this.present(sim.alpha, real, sim, night, view);
    input?.endFrame();
  }

  private stepSimulation(real: number, sim: NightWorld, director: Director | null): void {
    const paused = director?.paused ?? false;
    if (!paused && !document.hidden) {
      this.accumulator += real * (director?.timeScale ?? 1);
      const playing = director?.simulating ?? false;
      for (let steps = 0; this.accumulator >= STEP; steps++) {
        if (steps === MAX_STEPS_PER_FRAME) { this.accumulator = STEP * 0.5; break; }
        sim.step(STEP, playing);
        this.accumulator -= STEP;
      }
    }
    sim.alpha = paused ? 1 : this.accumulator / STEP;
  }

  /** Read the player's intent for this frame (`PlayerControl`), after the menus and their keys. */
  private control(dt: number, sim: NightWorld, director: Director, input: CrewInput, view: FollowCamera): void {
    this.menus?.update(input, dt);
    this.menuKeys(director, input, view);
    this.player.update(dt, sim, director, input, view, this.stage);
  }

  /** Pause and zoom (a scripted shot keeps its own lens). */
  private menuKeys(director: Director, input: CrewInput, view: FollowCamera): void {
    if (this.book?.getIsVisible()) {
      if (input.pausePressed) this.closeBook();
      return;
    }
    if (this.howTo?.getIsVisible()) {
      if (input.pausePressed) this.howToBack();
      return;
    }
    if (this.board?.isOpen) {
      if (input.pausePressed) this.boardBack();
      return;
    }
    if (input.pausePressed) {
      if (this.report?.getIsVisible()) this.reportBack();
      else if (director.paused) this.pauseBack();
      else director.pause();
    }
    // (In the prologue there is no hour to end: F or a pad's View asks to skip the tutorial instead.)
    if (input.endHourPressed) { if (director.phase === 'intro') this.story?.requestSkip(); else director.requestEndHour(); }
    if (input.zoomSteps && !view.directed && director.playable) view.zoom(Math.sign(input.zoomSteps));
  }


  /** The music box plays loud while the crew is called, or while a cutscene has the Keeper play it. */
  private get boxPlaying(): boolean {
    const director = this.director, keeper = this.sim?.keeper;
    return !!keeper?.ringing && !director?.paused && (!!director?.canCall || !!director?.cinematic);
  }

  /** The tune, its glow on the Keeper and the crew, and its pulse for the notes and ribbons. */
  private pluckCount=0;
  private sincePluck=0;
  private windingGlobe=false;
  private playMusicBox(sim: NightWorld, dt: number): number {
    const playing = this.boxPlaying;
    if(!sim.valley&&playing&&!this.windingGlobe)this.sfx?.menu('ratchet',.18,1.06);
    this.windingGlobe=playing;

    this.bgm?.setCalling(playing);
    this.bgm?.setSpeaking(!!this.narrator?.speaking||!!this.voice?.speaking);
    this.ambience?.setSpeaking(!!this.narrator?.speaking||!!this.voice?.speaking);

    sim.musicBox += ((playing ? 1 : 0) - sim.musicBox) * Math.min(1, dt * (playing ? 6 : 3));
    return playing?(1-this.rhythm.phase)**2:0;
  }

  /** The Keeper, the crew and the tune: everyone who moves to the music box's beat. */
  private presentCast(sim: NightWorld, view: FollowCamera, alpha: number, dt: number, kx: number, kz: number): void {
    const keeper = sim.keeper, callPulse = this.playMusicBox(sim, dt);
    // The box's beat and the notes it played since the last frame, from the tune actually sounding.
    const calling=this.boxPlaying;
    if(!calling){this.pluckCount=0;this.sincePluck=0}
    if(sim.valley&&calling){
      this.sincePluck+=dt;
      this.rhythm.length=.675;
      this.rhythm.phase=Math.min(1,this.sincePluck/this.rhythm.length);
      this.rhythm.beat=Math.max(0,Math.floor((this.pluckCount-1)/2));
    }
    const rhythm=calling?this.rhythm:null;
    this.melody.length=0;
    const scene = this.wickScene, gloam = sim.gloam, weather = sim.weather;
    scene.pumpkins = sim.pumpkins; scene.home = sim.map.hearth;
    scene.calling = this.boxPlaying; scene.rhythm = scene.calling ? rhythm : null;
    scene.wind = weather.state === 'blowing' ? weather.strength : 0; scene.howling = weather.state === 'rising';
    scene.striking = gloam.striking;
    scene.shake = gloam.shake;
    if(this.crewView)this.crewView.charging=sim.squad.charge;
    if(this.crewView){
      this.crewView.cheering=sim.route.cheer;
      this.crewView.action=sim.winter.action;
      this.crewView.celebrating=sim.winter.gift>=0;
    }
    const awakened=(sim.valley?.mystic.legend??0)>0;
    if(this.crewView)this.crewView.legend=awakened;
    const quest=sim.valley;
    if(this.crewView)this.crewView.valleyShot=quest?.shot;
    if(this.keeperView)this.keeperView.shot=quest?.shot;
    if(this.keeperView)this.keeperView.jobPose=quest?.speaker==='lofi'?'Speak':quest?.gesture?quest.complete?'Cheer':'Work':quest?.id==='sample'&&quest.close?'Inspect':'';
    if(this.keeperView){
      this.keeperView.tune=sim.squad.tune;
      this.keeperView.canPlay=!!this.director?.simulating&&!this.director.paused&&!document.hidden;
    }
    const contact=this.box?.update(calling&&!!this.keeperView?.canPlay&&!!quest&&quest.i>=2&&keeper.down<=0&&keeper.rolling<=0,!!this.voice?.speaking);
    if(this.keeperView)this.keeperView.contact=contact;
    if(contact){
      this.rhythm.length=contact.length;
      this.rhythm.beat=contact.beat;
      this.rhythm.phase=contact.phase;
    }
    this.keeperView?.setLegend(awakened);
    this.keeperView?.showBox(!!quest&&(quest.shot?.id==="flask"?quest.shot.index>0:quest.i>=2));
    this.crewView?.update(sim.crew, alpha, this.clock, dt, keeper, gloam, scene, view.viewportHeight);
    this.trails?.update(dt, sim, this.crewView, alpha, this.clock);
    this.footsteps?.update(dt, sim);
    if(this.keeperView){
      const n=this.narrator;
      this.keeperView.speechTime=n?.at??0;
      this.keeperView.speech=n?.speaker==='Britta'&&n.line?n.mouth(n.line,n.at):0;
    }
    this.keeperView?.update(keeper, alpha, dt, this.clock, callPulse, rhythm, gloam, !!this.director?.cinematic);
    if(this.keeperView&&this.keeperView.plucked>=0&&calling){
      const key=this.keeperView.plucked;
      if(!contact)this.sfx?.valley.pluck(key,!!this.voice?.speaking);
      const step=this.pluckCount++;
      if(!contact&&step%2===0){this.sincePluck=0;this.rhythm.phase=0;this.rhythm.beat=step/2}
      this.melody.push({time:this.clock,midi:[81,77,74,72,76,79,83][key],strength:step%2?.72:1,onBeat:step%2===0,accent:step%6===0});
    }
    this.presentShadows(sim, view, alpha, dt, kx, kz);
    if (this.keeperView) this.tune?.update(dt, calling, this.keeperView.boxPosition(this.boxPoint), view.camera.position, callPulse, this.melody, rhythm,sim.winter.action.call>=0?.41:1,!!contact);
  }

  /** The figures', stones', props' and plants' shadows on the ground (`ActorShadows`). */
  private presentShadows(sim: NightWorld, view: FollowCamera, alpha: number, dt: number, kx: number, kz: number): void {
    if (!this.shadows) return;
    const casters = this.shadowCasters;
    casters.actors = this.stage?.actors ?? null;

    // (In a cutscene the stones', props' and plants' shadows go round what the lens looks at, not the Keeper.)
    const around = this.director?.cinematic ? view.focus : null, ax = around?.x ?? kx, az = around?.z ?? kz;
    if (this.flora) casters.plants = this.flora.plantsNear(ax, az);
    this.shadows.castModels=this.squadView?.cast;
    this.shadows.update(sim, alpha, kx, kz, dt, casters, ax, az, shadows=>{
      const hero=this.keeperView?.shadowModel;
      if(hero)shadows.body(sim,hero,1.04);
      this.crewView?.contacts(sim,shadows);
      this.landmarks?.works.valleyCast.contacts(sim,shadows);
    });
  }

  /** On a phone, geometry the GPU now holds leaves the CPU (see memory-budget.ts). */
  private releaseUploaded(world: ENGINE.World | null): void { releaseUploaded(world?.getRenderer()?.asWebGPU()); }

  /** Draw the frame: camera, light, every view, markers and particles. */
  private present(alpha: number, dt: number, sim: NightWorld, night: NightRender, view: FollowCamera): void {
    const keeper = sim.keeper;
    const kx = keeper.px + (keeper.x - keeper.px) * alpha, kz = keeper.pz + (keeper.z - keeper.pz) * alpha;
    // In a boss's arena the lens stays inside its thorns. Riding the teacup the Keeper is carried over the water: the
    // camera follows them up off the riverbed.
    view.fence(sim.inArena ? sim.brambles.ring : null);
    // (Its play camera stands among the trees round the thorns: they clear further from the lens. Never a scene's lens.)
    const clear = sim.inArena && !view.directed ? TRUNK_CLEAR.arena : TRUNK_CLEAR.play;
    this.forest?.trunkClear.value.set(clear[0], clear[1]);
    view.update(dt, kx, sim.map.ground(kx, kz) + 0.45 + keeper.plift + (keeper.lift - keeper.plift) * alpha, kz, keeper.vx, keeper.vz);
    view.viewCenter(this.center);
    this.shine(sim);
    night.sync(this.clock);
    night.keeperShadow.update(kx, kz, dt);
    if(sim.valley)night.keeperShadow.anchor.value.w=0;
    sim.route.villagers.clear();
    this.presentWorld(sim, view, alpha, dt);
    const world = this.getWorld(), background = world?.getRenderScene().background;
    if (background instanceof THREE.Color) background.copy(night.sky);
    // The miniature finish (depth of field, glow, vignette) once the post-processing pipeline exists; it keeps
    // the Keeper and the crew in focus.
    if (world && !safeGraphics && !this.finishReady) this.finishReady = installFinish(world);
    this.releaseUploaded(world);
    this.focusFinish(view, sim, kx, kz);
    // Cutscenes are framed by hand: no figures shown through what stands in front of them.
    const strength = silhouettes.strength;
    const shown = this.director?.cinematic || !silhouettes.enabled ? 0 : 1;
    strength.value += (shown - strength.value) * Math.min(1, dt * 4);
    // (The hour's goal breathes: `GOAL_OUTLINE`.)
    silhouettes.goalPulse.value = 0.78 + 0.22 * Math.sin(this.clock * 1.7);
    // (Gone, the mask is not drawn at all.)
    if (!shown && strength.value < 0.01) strength.value = 0;
    night.windDirection.value.set(sim.weather.dirX, sim.weather.dirZ);
    // The Gloam first: Wicks clinging to it are drawn where its posed legs and back are this frame.
    this.presentCast(sim, view, alpha, dt, kx, kz);
    this.effects?.update(dt);
    this.fx.embers(dt, sim, this.clock);
    this.fx.chimneySmoke(dt, sim, view);
    this.presentControls(sim, dt);
    this.combat?.update(!!this.director?.paused);
    if (this.sfx) { this.sfx.listenerX = view.focus.x; this.sfx.listenerZ = view.focus.z; this.sfx.listenerRightX = view.rightX; this.sfx.listenerRightZ = view.rightZ; }
    this.ambience?.setListener(view.focus.x, view.focus.z, view.rightX, view.rightZ);
    const paused=!!this.director?.paused;
    this.bgm?.setPaused(paused);
    this.ambience?.update(dt,sim,this.sfx,paused,this.director?.phase!=='title');
    if(this.sfx&&!paused)this.sfx.valley.update(sim,!!this.director?.simulating,!!this.voice?.speaking,this.sfx);
    if(this.sfx&&!paused)this.villageMix.update(sim,this.sfx,!!this.director?.simulating,!!this.voice?.speaking);
  }

  /**
   * Hidden direct children (the Snuffer's 91 bones, Granny's 30, the Gloam's 28, boss marks, goal rings) skip the scene's
   * `updateMatrixWorld` walk completely instead of only setting `matrixWorldAutoUpdate = false` (which still walked every
   * child and bone). Shown again, the woken subtree is force-updated at once; `getWorldPosition` on a hidden bone still
   * works because `matrixWorldAutoUpdate` stays `true`.
   */
  override updateMatrixWorld(force?: boolean): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
        this.matrixWorldVersion++;
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const children = this.children;
    for (let i = 0, length = children.length; i < length; i++) {
      const child = children[i];
      if (!child.visible) {
        this.sleepingChildren.add(child);
        continue;
      }
      const woke = this.sleepingChildren.delete(child);
      child.updateMatrixWorld(force || woke);
    }
  }

  /**
   * The Thornwood grows in (the opening) and withers as gates burn; the teacup goes with the ferry, rings spreading
   * round it on the water (else round the Keeper's legs as they wade); the Well House lit once Granny is found.
   */
  private presentThornwood(sim: NightWorld, alpha: number, dt: number): void {
    const wood = sim.thornwood;
    wood.rise += Math.sign(wood.target - wood.rise) * Math.min(Math.abs(wood.target - wood.rise), dt / 2.6);
    const burn = sim.goalTargets.bramble >= 0 ? sim.brambles.list.find(bramble => bramble.id === sim.goalTargets.bramble) : undefined;
    // (Drawn in the warm-up too, so its shader is built behind the cover.)
    if (burn && !burn.cleared) this.goalRing?.show(burn.plan.x, burn.plan.z, burn.plan.r + 0.9);
    else if (this.warming) this.goalRing?.show(sim.keeper.x, sim.keeper.z, 2);
    else this.goalRing?.hide();
    sim.fireCount = this.thornFire?.update(sim.brambles, this.clock, sim.fires) ?? 0;
    const cup = sim.teacup, afloat = cup.stage !== 'land';
    const teacup = this.props?.teacups[0];
    if (teacup) { teacup.update(cup, sim.map, alpha, this.clock, dt); teacup.goal.active = sim.goalTargets.teacup||sim.route.hover==='cross'; }
    this.ground?.syncBeds(sim.map);
    this.waterView?.update(dt, afloat ? cup.x : sim.keeper.x, afloat ? cup.z : sim.keeper.z, afloat ? cup.ferrying || cup.stage === 'launch' : sim.wading);
    if(this.ground && this.props){
      const celebrate=this.director?.phase==='title' || (sim.winter.crown ??
        (this.director?.progress.runWon || sim.clock.night>5 || (sim.route.hour===5 && sim.route.done)));
      this.props.clearGate(sim.keeper.x,sim.map.ground(sim.keeper.x,sim.keeper.z)+.69,sim.keeper.z,
        this.director?.phase==='night' && !this.director.cinematic);
      this.ground.village.update(sim,dt,celebrate);
      this.props.updateHomes(this.ground.village.levels);
    }
  }

  private presentActors(sim: NightWorld, alpha: number, dt: number): void {
    // The final battle poses the Snuffer from its state (outside the battle the stage's scenes pose it).
    if (this.stage && !this.director?.cinematic) {
      this.bossView?.update(sim.snuffer, this.stage.actors, alpha, this.clock, dt);
      if (sim.snuffer.present) this.bossView?.speak(sim, this.stage.actors.snuffer, this.narrator?.line ?? null, this.narrator?.snufferMouth ?? 0);
      this.drawView?.update(sim.snuffer, sim.crew, sim.map.ground(sim.snuffer.x, sim.snuffer.z), dt);
    } else this.bossView?.hideMarks();
    this.gloamMarks(sim);
    if (this.stage) {
      // (Granny nods with her own voice when she speaks on screen.)
      this.stage.actors.granny.talk = this.narrator?.grannyVoice ?? 0;
      this.squadView?.cast.ingrid(this.stage.actors.granny);
      lightIngrid(this.stage.actors, sim, this.clock);
    }
  }

  /** Was the Gloam's fight showing its marks last frame (they are cleared once, as it ends). */
  private gloamMarked = false;

  /**
   * The Gloam's fight's marks on the ground (the Snuffer's `BossMarks`): the lane its charge will run down, chevrons
   * racing once its aim is fixed; and, as it pounces, the shadow it will come down on with a ring closing in.
   */
  private gloamMarks(sim: NightWorld): void {
    const marks = this.bossMarks, gloam = sim.gloam;
    if (!marks) return;
    if (!gloam.fight || this.director?.cinematic) { if (this.gloamMarked) { this.gloamMarked = false; marks.hide(); } return; }
    this.gloamMarked = true;
    const lane = gloam.lane, charge = GLOAM.fight.charge;
    if (gloam.state === 'charge') {
      // Before its aim is fixed the lane points at the Keeper; then it holds.
      const keeper = sim.keeper, dx = keeper.x - gloam.x, dz = keeper.z - gloam.z, d = hypot2(dx, dz) || 1;
      const x1 = lane.locked ? lane.toX : gloam.x + dx / d * (d + 4), z1 = lane.locked ? lane.toZ : gloam.z + dz / d * (d + 4);
      marks.lane.set(lane.locked ? lane.fromX : gloam.x, lane.locked ? lane.fromZ : gloam.z, x1, z1, charge.reach * 1.3, 1, lane.locked ? 1 : 0);
    } else marks.lane.set(0, 0, 0, 0, 0, 0, 0);
    if (gloam.state === 'pounce') {
      const pounce = GLOAM.fight.pounce, total = pounce.rise + pounce.track + pounce.fall;
      const coming = Math.min(1, Math.max(0, gloam.stateTime / total));
      marks.shadow.set(gloam.drop.x, gloam.drop.z, pounce.radius * 1.05, 0.25 + coming * 0.55);
      marks.swoop.set(gloam.drop.x, gloam.drop.z, pounce.radius, 0.9 + coming * 0.5 + Math.sin(this.clock * 14) * 0.35);
      marks.closing.set(gloam.drop.x, gloam.drop.z, pounce.radius * (1 - coming) + 0.25, 1.1 + coming * 0.5);
    } else { marks.shadow.set(0, 0, 0, 0); marks.swoop.set(0, 0, 0, 0); marks.closing.set(0, 0, 0, 0); }
    if (gloam.state === 'rage' && gloam.stateTime < 1.1) {
      const u = gloam.stateTime / 1.1;
      marks.slam.set(gloam.x, gloam.z, 0, 3.6, 1 - u);
      marks.hush.set(gloam.x, gloam.z, 1.4 + u * 5.2, 1.5 * (1 - u));
    } else { marks.slam.hide(); marks.hush.set(0, 0, 0, 0); }
  }

  private presentWorld(sim: NightWorld, view: FollowCamera, alpha: number, dt: number): void {
    // ToyCast.begin clears last frame's doll visibility. Register Ingrid only after that reset.
    sim.route.speaker=this.narrator?.speaker??null;
    const voice=this.narrator;
    sim.route.bossSpeech=voice?.line&&(voice.speaker==='Kyrkskatan'||voice.speaker==='Nystan'||voice.speaker==='Julbocken')?voice.mouth(voice.line,voice.at):0;
    sim.route.mouseSpeech=voice?.speaker==='MorMus'&&voice.line?voice.mouth(voice.line,voice.at):0;
    if(this.hearthView)this.hearthView.speech=voice?.speaker==='Fir'&&voice.line?voice.mouth(voice.line,voice.at):null;
    if(!this.director?.paused)this.combat?.reactions(sim.route,sim.keeper);
    this.squadView?.update(sim,this.clock,dt,view.camera.position);
    this.presentActors(sim, alpha, dt);
    const bites = this.hearthView?.bites ?? 0;
    if(this.hearthView){
      const {winter,clock}=sim;
      const won=winter.crown ?? (this.director?.progress.runWon || clock.night>5);
      this.hearthView.winterHour=won ? (this.director?.phase==='intro' ? 18.99 : 24) : Math.min(24,18+Math.max(1,clock.night)+clock.progress);
      this.hearthView.winterLights=won?1:Math.min(.92,Math.max(0,clock.night-1)*.19+sim.lanternsTonight*.04);
      this.hearthView.winterGift=winter.gift;
      this.hearthView.notes=sim.melody.notes;
      this.hearthView.winding=sim.melody.winding;
      const ferry=sim.teacup, aboard=clock.night===5;
      this.hearthView.placeGift(this.director?.phase==='night' && sim.melody.parcel && clock.night<=5 && !sim.beaconLit,
        aboard ? ferry.x : sim.hearth.x+.82, aboard ? ferry.y+1.16 : sim.map.ground(sim.hearth.x,sim.hearth.z)+.36,
        aboard ? ferry.z : sim.hearth.z+3.72, aboard ? ferry.yaw : .28);
      this.hearthView.winterRise=winter.rise;
    }
    this.landmarks?.works.update(sim,this.clock,dt);
    this.landmarks?.update(sim.brambles,sim.thornwood.rise,this.hearthView?.winterLights ?? 0,view.camera);
    if(this.landmarks){
      const r=sim.route;
      this.landmarks.focus.value=r.hover==='fir'?.55:0;
      this.landmarks.cast.focus.value=r.hover==='snow'?1:0;
      if(r.enabled&&(!r.active||r.escort)){
        const mark=gunnarMark(sim.hearth,false,r.gunnar);
        r.villagers.set('snow',{x:mark.x,z:mark.z,h:1.74,r:.61,yaw:mark.yaw+Math.PI/2});
        r.villagers.set('fir',{x:sim.hearth.x,z:sim.hearth.z+1.65,h:2.75,r:1.06,yaw:0});
      }
      const lift=Math.sin(Math.PI*Math.min(1,Math.max(0,(r.sceneTime-.56)/2.65)))**2;
      this.landmarks.cast.gesture=lift*(r.scene==='door'?.95:r.scene==='arrival'?-.84:r.scene==='secret'?-.61:r.scene==='snow'?.72:0);
      if(r.scene==='snow'||r.scene==='secret'||r.scene==='door'||r.scene==='arrival'){
        const u=Math.min(1,Math.max(0,(r.sceneTime-.36)/1.55));
        sim.winter.action.nod=r.speaker==='Gunnar'?Math.sin(Math.PI*u)**2*(r.scene==='secret'?.82:-.63):0;
      }
    }
    this.landmarks?.cast.update(this.clock,view.camera.position,sim.winter.gift,sim.winter.rise,this.hearthView?.winterLights ?? 0,sim.brambles,sim.thornwood.rise,sim.route.gunnar,sim.winter.action,this.props?.homeLevel);
    this.hearthView?.update(sim.hearth, this.clock, dt, sim.keeper, sim.gloam, sim.pumpkins.delivering);
    // Each bite of a pumpkin he chews: a big crunch.
    if (this.hearthView && this.hearthView.bites > bites) {
      const hearth = sim.map.hearth;
      this.sfx?.playAt('pickup', hearth.x, hearth.z + 2, { volume: 0.7, rate: 0.62 + Math.random() * 0.08 });
      this.sfx?.playAt('crackle', hearth.x, hearth.z + 2, { volume: 0.35, rate: 1.25 });
    }
    if (!sim.valley&&this.hearthView) this.tune?.snore(dt, this.hearthView.snoring, this.hearthView.snoreFrom);
    this.presentThornwood(sim, alpha, dt);
    this.pumpkinView?.update(sim.pumpkins, alpha, this.clock, dt, sim.goalTargets.pumpkins, view.camera);
    this.bossView?.lend(sim.snuffer, sim, this.clock);
    this.presentWild(sim, alpha, dt);
    this.lanternView?.update(sim.lanterns, this.clock, this.warming, sim.route.hint?.lamp??sim.goalTargets.lantern, view.camera.position);

    this.skyView?.update(view.camera);
    this.woodland?.update(this.clock, dt, view.camera, sim.light);
    this.forest?.update(view.camera);
    this.props?.buildings.updateDetail(view.camera, this.warming, dt);
    this.flora?.update(view.camera, this.warming);
    this.grass?.update(view.camera, this.warming);
    this.fx.tread(sim, dt, alpha);
    // Centre the snowfall just ahead of the camera.
    const forward = view.camera.getWorldDirection(this.leafAhead), ahead = hypot2(forward.x, forward.z) || 1;
    this.leaves?.update(view.camera.position.x + forward.x / ahead * 7, view.camera.position.z + forward.z / ahead * 7, this.clock);
  }

  /** The brood and the crows, the keepsakes and the lane puzzles, as the night has them now. */
  private presentWild(sim: NightWorld, alpha: number, dt: number): void {
    const keeper = sim.keeper;
    this.keepsakeView?.update(sim.keepsakes, this.clock, dt, keeper.x, keeper.z, !!sim.valley?.shot);
    this.puzzleView?.update(alpha, this.clock, sim.goalTargets.millstone||sim.route.hover==='stone');
    if (this.keepsakeView&&!sim.valley?.shot) sim.fireCount = this.keepsakeView.lend(sim.keepsakes, sim.fires, sim.fireCount, keeper.x, keeper.z, this.clock);
  }

  /** Aim marker (on touch, a tap's landing), call ring and the touch stick. */
  private presentControls(sim: NightWorld, dt: number): void {
    const director = this.director, input = this.input, keeper = sim.keeper;
    const playing = director?.playable;
    const showAim = director?.canThrow && !!input && !input.draggingCamera && (input.aimSource !== 'touch');
    const tap = this.player.tapMark;
    tap.age += dt;
    if (!showAim && !this.warming && tap.age < TAP_MARK) this.markers?.aim(true, tap.x, tap.z, true, this.clock, tap.age / TAP_MARK);
    else this.markers?.aim(showAim || this.warming, this.player.aim.x, this.player.aim.z, !!sim.crew.nextThrow() && !keeper.busy, this.clock);
    // A cutscene's music box has no call ring (radius 0).
    this.markers?.ring(keeper.ringRadius > 0 || this.warming, keeper.ringX, keeper.ringZ, this.warming ? CALL.minRadius : keeper.ringRadius, this.clock);
    if(input?.controls==='touch')this.touch?.setWind(sim.squad.tune&&sim.squad.rest?1-sim.squad.rest/10:sim.squad.winding);
    if (this.touch && input) this.presentTouch(this.touch, input, !!playing, !!director?.canCall, !!director?.canThrow && !keeper.aboard);
  }

  /** Which controls the HUD and the pause list (for the way the player plays), and the touch stick and buttons. */
  private presentTouch(touch: TouchControls, input: CrewInput, playing: boolean, canCall: boolean, canRoll: boolean): void {
    // (The last way the player played: a coarse pointer only decides it before they have touched anything, so a pad or a
    // keyboard on a tablet gets its own prompts and no touch overlay.)
    const controls = input.controls, coarse = controls === 'touch';
    this.hud?.setControls(controls, input.padFamily);
    // (The pause lists the controls for the same way of playing; both write only when it changes.)
    this.pause?.setControls(controls, input.padFamily);
    this.cinema?.setControls(controls, input.padFamily);
    this.story?.setControls(controls, input.padFamily);
    const showTouch = playing && coarse;
    touch.setCallAvailable(canCall);
    touch.setRollAvailable(canRoll);
    if (showTouch !== touch.getIsVisible()) { if (showTouch) touch.show(); else touch.hide(); }
    if (showTouch) touch.setStick(input.stick.active, input.stick.originX, input.stick.originY, input.stick.x, input.stick.y);
  }

  override endPlay(): boolean {
    if (!super.endPlay()) return false;
    this.castCover?.remove();
    this.removeGraphicsWatch?.();
    this.disposed = true; this.ready = false;
    this.cancelPrepare?.(); this.cancelPrepare = null;
    for (const type of GESTURES) this.theatreHost?.removeEventListener(type,this.gesture,{capture:true});
    this.theatreHost=undefined;
    document.removeEventListener('visibilitychange', this.visibility);
    window.removeEventListener('blur', this.awayFromWindow);
    window.removeEventListener('pagehide', this.awayFromWindow);
    for (const type of GESTURES) window.removeEventListener(type, this.gesture, { capture: true });
    releasePlaybackSession();
    this.quality?.dispose(); this.quality = null;
    this.director?.dispose();
    this.scores.dispose();
    this.squadView?.dispose();this.squadView=null;
    this.input?.dispose(); this.combat?.dispose(); this.sfx?.dispose(); this.ambience?.dispose(); this.box?.dispose(); this.bgm?.dispose(); this.voice?.dispose(); this.removeLimiter?.(); this.removeLimiter = null;
    const world = this.getWorld();
    bootScreenFor(world?.gameContainer)?.destroy();
    for (const component of [this.title, this.hud, this.overlay, this.report, this.pause, this.touch, this.board, this.book, this.howTo, this.story, this.subtitles, this.cinema, this.theme]) component?.destroy();
    this.menus?.dispose(); this.menus = null;
    for (const view of [this.woodland, this.lanternView, this.waterView, this.thornFire, this.goalRing, this.skyView, this.flora, this.grass, this.trample, this.paths, this.leaves, this.props, this.tune, this.shadows,
      this.effects, this.markers, this.bossMarks, this.keepsakeView, this.keepsakeModels, this.puzzleView, this.keeperView, this.crewView, this.pumpkinView, this.landmarks, this.hearthView, this.forest, this.ground, this.view, this.night]) view?.dispose();
    uninstallFinish(world); this.finishReady = false;
    silhouettes.reset();
    lensLayer.reset();
    clearPendingGeometries();
    clearBoxCache();
    this.woodland = null; this.flora = null; this.grass = null; this.trample = null; this.paths = null; this.leaves = null; this.props = null; this.tune = null; this.shadows = null; this.trails = null;
    this.lanternView = null; this.waterView = null; this.thornFire = null; this.goalRing = null; this.skyView = null; this.box = null; this.bgm = null; this.board = null; this.book = null; this.howTo = null;
    this.voice = null; this.subtitles = null; this.cinema = null; this.narrator = null; this.stage = null;
    this.input = null; this.combat = null; this.sfx = null; this.footsteps = null; this.ambience = null; this.title = null; this.hud = null; this.overlay = null; this.report = null;
    this.pause = null; this.story = null; this.touch = null; this.theme = null; this.effects = null; this.markers = null; this.bossMarks = null; this.bossView = null; this.drawView = null; this.keepsakeView = null; this.keepsakeModels = null; this.puzzleView = null; this.keeperView = null;
    this.crewView = null; this.pumpkinView = null; this.landmarks=null; this.hearthView = null; this.forest = null; this.ground = null; this.view = null; this.night = null;
    this.director = null; this.sim = null; this.presenter = null;
    return true;
  }
}

