import {waterStage,crossingLight} from '../world/thaw.js';
import {winterAction} from '../cinematic/winter-marks.js';
import {Delivery,attacks} from './delivery.js';
import { WinterSquad } from './winter-squad.js';
import { Melody } from '../story/melody.js';
import { Crows } from '../snuffer/crows.js';
import { CALL, CREW, GLOAM, HEARTH, KEEPER, LANTERNS, LIGHT, NIGHT, SNUFFER, WIND } from '../config.js';
import { ForestMap, inHearthGlow, type PumpkinSpawn } from '../world/forest-map.js';
import { NavGrid } from '../nav/nav-grid.js';
import { FlowField } from '../nav/flow-field.js';
import { LightField, type LightSplat } from '../light/light-field.js';
import { Keeper, type KeeperIntent } from '../keeper/keeper.js';
import { Crew } from '../crew/crew.js';
import { wickFlicker, type Wick } from '../crew/wick.js';
import { HOME, Rally } from '../crew/rally.js';
import { Pumpkins } from '../items/pumpkin.js';
import { reachablePumpkinSpawns } from '../items/pumpkin-placement.js';
import { Hearth } from '../items/hearth.js';
import { Brambles, type Arena } from '../items/brambles.js';
import { Lanterns, type Lantern } from '../items/lanterns.js';
import { Teacup } from '../items/teacup.js';
import { OUTCROPS } from '../world/authored-places.js';
import { propCasters, propOccluders, type PropCaster } from '../world/prop-casters.js';
import { Gloam } from '../gloam/gloam.js';
import { SnufferBoss } from '../snuffer/snuffer-boss.js';
import { Brood } from '../gloam/brood.js';
import { Keepsakes } from '../items/keepsakes.js';
import { Puzzles } from '../items/puzzles.js';
import { NightClock } from '../night/night-clock.js';
import { Weather } from '../night/weather.js';
import type { Feedback } from './feedback.js';
import { nearestPost } from '../world/village-light.js';
import { HOMES } from '../world/props.js';
import { HOURS, type Ward } from '../story/hours.js';

/** Where the Well House's porch light shines (as the prop plan puts every cottage's, 2.6 m out of its door). */



/**
 * A village home (the plan's houses, then the chapel): the lantern it is lit by (the nearest, not the beacon), whether
 * the thief has taken its light (the opening takes them one by one as it flies over), and whether it is lit now: its
 * lantern burns and the thief has not taken it. Every night begins with none taken, so a home is dark until its lantern
 * burns again (the lanterns lit on earlier nights keep theirs).
 */
export interface Home { x: number; z: number; waker: number; stolen: boolean; lit: boolean }

/** What a night starts from: how many Wicks, which lanterns already burn, and whether the beacon answers. */
import {ValleyQuest} from './valley-quest.js';
export interface NightSetup {
  valley?:boolean;
  screeningIndex?:number;
  night: number;
  crew: number;
  lanterns: readonly number[];
  brambles?: readonly number[];
  /** The teacup has been launched: it waits afloat at the river's near landing. */
  teacup?: boolean;
  /** Granny has been found in the Well House: its windows and porch are lit (dark and still until then). */
  found?: boolean;
  /** Keepsakes already in the sticker book (they are not out in the woods again). */
  keepsakes?: readonly number[];
  /** The Gloam was beaten at the Old Well: it and its brood are gone for good. */
  gloamBeaten?: boolean;
  finale: boolean;
  /** This run has brought the Heart Lantern home: the beacon burns over the Hollow every hour now. */
  won: boolean;
  title?: boolean;
}

/**
 * The neighbours' thanks: from the hour after a ward lantern is lit, two small pumpkins wait on doorsteps in its lane
 * (ordinary pumpkins, so the score's hatch rules hold; at most six more an hour).
 */
function doorsteps(map: ForestMap, litIds: readonly number[]): PumpkinSpawn[] {
  const spawns: PumpkinSpawn[] = [];
  for (const spot of map.lanterns) {
    if (!spot.ward || !litIds.includes(spot.id)) continue;
    spawns.push({ patch: 'doorstep', x: spot.x - 1.7, z: spot.z + 1.9, size: 0 }, { patch: 'doorstep', x: spot.x + 1.9, z: spot.z + 1.5, size: 0 });
  }
  return spawns;
}

/**
 * Every simulated thing of one night, stepped together at the fixed rate: the Keeper, the crew, the pumpkins,
 * the lanterns, the Hearth, the Gloam, the wind and the clock. No three.js in here.
 */
export class NightWorld {
  route=new Delivery();
  readonly squad=new WinterSquad();
  readonly melody=new Melody();
  // Scene overrides never enter the saved game.
  winter = { action:winterAction(), rise: 0, gift: -1, crown: null as boolean | null };
  valley?:ValleyQuest;
  readonly map: ForestMap;
  private readonly cottagePosts:number[];
  /** What stands in the woods and throws a shadow (render only: the drawn light, the shade mask, the actors' shadow pass). */
  readonly casters: readonly PropCaster[];
  readonly light = new LightField();
  readonly grid: NavGrid;
  readonly carryGrid: NavGrid;
  readonly gloamGrid: NavGrid;
  readonly toHearth: FlowField;
  readonly toKeeper: FlowField;
  readonly keeper = new Keeper();
  readonly crew: Crew;
  readonly pumpkins: Pumpkins;
  readonly lanterns: Lanterns;
  readonly brambles: Brambles;
  readonly teacup: Teacup;
  readonly hearth: Hearth;
  readonly gloam: Gloam;
  /** The final battle's Snuffer (dormant until `beginBattle`). */
  readonly snuffer: SnufferBoss;
  /** The village's lost keepsakes, and the Gloam's brood (its spiderlings and their nests). */
  readonly keepsakes: Keepsakes;
  /** The lane puzzles, each sealing a keepsake in its shrine (`puzzle-plan.ts`). */
  readonly puzzles: Puzzles;
  /** Where Wicks fresh from Old Jack go to meet the Keeper (the first lit lantern on their way home, or home). */
  readonly rally: Rally;
  readonly brood: Brood;
  /** The Snuffer's crows, in the last hours (`CROWS`). */
  readonly crows: Crows;
  readonly clock = new NightClock();
  readonly weather = new Weather();
  readonly intent: KeeperIntent = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, dodge: false };
  /**
   * What the hour's goal asks for, for the views to outline (render only): the pumpkins, one lantern or one bramble (its
   * thorns to burn; -1 none), or the teacup.
   */
  readonly goalTargets = { pumpkins: false, lantern: -1, bramble: -1, teacup: false, millstone: false };
  /** Simulated seconds this night (drives flicker and wobble). */
  time = 0;

  /** Nothing outlined (a fight, the report, a new night). */
  clearGoalTargets(): void {
    const targets = this.goalTargets;
    targets.pumpkins = false; targets.lantern = -1; targets.bramble = -1; targets.teacup = false; targets.millstone = false;
  }
  /** Lanterns lit tonight (not counting earlier nights), and whether the beacon caught. */
  lanternsTonight = 0;
  beaconLit = false;
  private finaleNight = false;
  /** Wicks the wind blew out tonight. */
  blownTonight = 0;
  private keeperFieldAge = Infinity;
  private keeperFieldX = Infinity;
  private keeperFieldZ = Infinity;
  /** The Keeper is standing in a pond. */
  restored=false;
  wading = false;
  private readonly kindled = new Set<number>();
  /** The village's homes and their light (see `Home`). */
  readonly homes: Home[];

  constructor(readonly feedback: Feedback) {
    this.map = new ForestMap();
    this.casters = propCasters(this.map);
    // Candle light stops at the cottages' walls (and throws their shadows). The trunks shade the drawn light only.
    this.light.occluders = this.map.props.footprints;
    this.light.useTerrain((x, z) => this.map.ground(x, z));
    // The bigger rocks and the outcrops shade the candle light as it is drawn (not as gameplay reads it).
    this.light.drawnOccluders = [...this.map.props.footprints,
      ...this.map.rocks.filter(rock => rock.scale > 0.55).map(rock => ({ x: rock.x, z: rock.z, yaw: rock.yaw, halfWidth: rock.scale * 0.5, halfDepth: rock.scale * 0.45,
        height: rock.scale * rock.squash * 0.75, inset: 0.04 })),
      ...OUTCROPS.map(rock => ({ x: rock.x, z: rock.z, yaw: rock.yaw, halfWidth: rock.sx * 0.42, halfDepth: rock.sz * 0.42, height: rock.sy, inset: 0.06 })),
      // And the solid props (the well, carts, the big stump, teacups, garden walls).
      ...propOccluders(this.casters)];
    this.light.useTrunks(this.map.trees);
    this.grid = new NavGrid(this.map, 0.3);
    this.carryGrid = new NavGrid(this.map, 0.85);
    // As wide as its body squeezes (a narrower grid leads it into gaps it cannot fit, where it presses on a trunk for
    // good); it steps over the low things.
    this.gloamGrid = new NavGrid(this.map, GLOAM.squeeze + 0.1, false, true);
    this.toHearth = new FlowField(this.carryGrid);
    this.toHearth.buildFromArea(this.map.hearth.x, this.map.hearth.z + HEARTH.intake.forward, HEARTH.intake.radius);
    this.toKeeper = new FlowField(this.grid);
    this.hearth = new Hearth(this.map.hearth.x, this.map.hearth.z);
    this.pumpkins = new Pumpkins(this.map, feedback);
    this.lanterns = new Lanterns(this.map);
    this.brambles = new Brambles(this.map);
    this.crew = new Crew({ map: this.map, grid: this.grid, toKeeper: this.toKeeper, keeper: this.keeper, pumpkins: this.pumpkins,
      lanterns: this.lanterns, brambles: this.brambles, gloam: { present: false, legNear: () => -1, clingPoint: () => undefined }, strikes: [], light: this.light, feedback });
    this.gloam = new Gloam(this.map, this.gloamGrid, this.crew, this.keeper, this.light, feedback);
    this.gloam.useWards(this.lanterns);
    this.gloam.useFires(this.brambles);
    // The crew can only cling to a real Gloam: swap the stand-in now that it exists.
    this.crew.useClingTarget(this.gloam);
    this.snuffer = new SnufferBoss(this.map, this.crew, this.keeper, feedback);
    this.keepsakes = new Keepsakes(this.keeper, feedback);
    this.brood = new Brood(this.map, this.crew, this.keeper, this.toKeeper, this.light, this.keepsakes, feedback);
    this.brood.useWards(this.lanterns);
    this.crew.addStrike({
      aloft:true,
      hit:(x,z,_h,k)=>!!k&&this.route.hit(this,x,z,k),
      lead:(x,z,secs,out)=>{
        const r=this.route;
        if(r.enabled&&!r.active){
          const a=r.locals.find(a=>a.state!=='rest'&&Math.hypot(a.x-x,a.z-z)<.8);
          if(!a)return false;
          const d=a.state==='dash'&&a.frost<=0?Math.min(a.time,secs)*(a.kind==='Halmkalv'?9:6):0;
          out.x=a.x+Math.sin(a.heading)*d;out.z=a.z+Math.cos(a.heading)*d;
          out.lift=a.kind==='Skata'?a.lift:0;
          return true;
        }
        if(!r.active||r.escort||Math.hypot(x-r.target.x,z-r.target.z)>1.3)return false;
        if(r.hour===1){
          out.x=r.boss.x+Math.sin(r.heading)*r.speed*Math.min(.45,secs);
          out.z=r.boss.z+Math.cos(r.heading)*r.speed*Math.min(.45,secs);
        }else if(r.hour===2||r.hour===3&&r.progress<4){
          r.orbit(r.time+secs,out);
          if(r.hour===2)out.lift=1.5;
          if(r.hour!==2)this.map.resolveCircle(out,.53);
        }else{
          const d=Math.min(secs,Math.max(0,r.charge))*r.speed*(r.target===r.cart?.5:1);
          out.x=x+d*Math.sin(r.heading);out.z=z+d*Math.cos(r.heading);
        }
        return true;
      }
    });
    this.crew.landed=k=>{if(this.route.enabled)this.route.burst(k,0xd8f1ff,.58,.095,'blast');};
    this.crew.contact=k=>this.route.hit(this,k.x,k.z,k,true);
    this.crew.sweep=(x,z,r)=>this.brood.sweep(x,z,r);
    this.crew.addStrike(this.brood); this.crew.addStrike(this.keepsakes);
    this.crows = new Crows(this.map, this.crew, this.keeper, feedback);
    this.crows.useWards(this.lanterns);
    this.crew.addStrike(this.crows);
    this.teacup = new Teacup(this.map, this.carryGrid, this.pumpkins, this.keeper, this.crew, feedback);
    this.crew.useTeacup(this.teacup);
    this.puzzles = new Puzzles(this.carryGrid, this.pumpkins, this.keeper, this.crew, this.keepsakes, feedback);
    this.rally = new Rally(this.map, this.grid, this.carryGrid, this.lanterns, this.toHearth, this.toKeeper, (x, z) => this.teacup.farSide(x, z));
    this.crew.useRally(this.rally);
    this.cottagePosts=this.map.props.cottages.map(p=>nearestPost(this.map,p));
    this.homes = HOMES.map(spot => {
      const waker=nearestPost(this.map,spot);
      return { x: spot.x, z: spot.z, waker, stolen: false, lit: false };
    });
    this.refreshHomes();
    this.light.setStatic(this.staticLights());
  }

  get mouthX(): number { return this.map.hearth.x; }
  get mouthZ(): number { return this.map.hearth.z + HEARTH.mouth.hatch; }

  /**
   * Set up a night: tonight's pumpkins grow, earlier lanterns burn on, and the crew pours out of the Hearth's mouth
   * and runs to the Keeper, who waits on the forest side. On the title the crew already stands in front of the face.
   */
  begin(setup: NightSetup, keepCrew = false): void {
    this.valley=undefined;this.map.shipment=undefined;this.map.cableReleased=false;this.map.wheelLoaded=this.map.wheelMounted=true;this.map.sluice=undefined;this.route.release(this);this.route=new Delivery();this.crew.selected=-1;this.crew.rescueLeft=-1;
    this.puzzles.bellsLocked=false;
    this.squad.reset();
    this.melody.begin(setup.night);
    this.winter.action=winterAction();this.winter.rise=0; this.winter.gift=-1; this.winter.crown=null;
    const { night, crew: crewCount, title = false } = setup;
    this.time = 0; this.lanternsTonight = 0; this.beaconLit = false; this.blownTonight = 0; this.wading = false;
    this.clearGoalTargets();
    this.kindled.clear();
    const hearth = this.map.hearth;
    if (!keepCrew) {
      if (title) this.keeper.place(hearth.x, hearth.z + 4.6, 0);
      else this.keeper.place(hearth.x, hearth.z - 9, Math.PI);
    }
    this.intent.moveX = this.intent.moveZ = 0; this.stopRinging();
    this.crew.recruiting = !title;
    if (!keepCrew) this.crew.clear();
    this.crew.takenTonight = this.crew.lostTonight = 0;
    this.hearth.pending = 0; this.hearth.stored = 0; this.hearth.pouring = 0; this.hearth.kindle = 1;
    if (title) {
      const outside = Math.min(crewCount, CREW.fieldLimit);
      for (let i = 0; i < outside; i++) {
        // Standing about between the Keeper and the camera.
        const angle = i * 2.399963, r = 0.55 + Math.sqrt(i + 1) * 0.36;
        this.crew.spawn(this.keeper.x + Math.cos(angle) * r, this.keeper.z + 1.1 + Math.abs(Math.sin(angle)) * r * 0.7, 'idle');
      }
      this.hearth.stored = crewCount - outside;
    } else this.hearth.pouring = Math.max(0, crewCount - this.crew.size);
    // Place against the permanent terrain first: unopened crops must remain inside their thorns.
    this.teacup.inSeason = !title && night >= HOURS;
    this.teacup.reset(!title && setup.teacup === true);
    this.map.setThorns([]); this.refreshRoutes();
    const crop = [...this.map.pumpkinsFor(night), ...(title ? [] : doorsteps(this.map, setup.lanterns))];
    this.pumpkins.grow(reachablePumpkinSpawns(crop, this.map, this.carryGrid, this.toHearth));
    this.brambles.reset(setup.brambles ?? [], night); this.refreshRoutes();
    this.thornwood.rise = 1; this.thornwood.target = 1;
    this.lanterns.reset(setup.lanterns, setup.finale, setup.won);
    this.finaleNight = setup.finale && !setup.won;
    for (const home of this.homes) home.stolen = false;
    this.refreshHomes();
    // Before Granny is found the Well House is dark and still (she and the neighbours huddle inside without a candle).
    this.wellHouseLit = title || setup.found !== false;
    this.light.setStatic(this.staticLights());
    this.gloam.reset(night);
    this.gloam.beaten = setup.gloamBeaten === true;
    this.keepsakes.reset(new Set(setup.keepsakes ?? []));
    this.puzzles.reset(new Set(setup.keepsakes ?? []));
    this.holdForPuzzles();
    this.rally.reset();
    this.brood.reset(title ? 99 : night);
    // The winter route replaces the old nest and raid encounters, including free play after midnight.
    this.brood.gone = true;
    this.crows.reset(0, true);
    for (const nest of this.brood.nests) {
      nest.burned = true;
      this.keepsakes.release(nest.keepsake);
    }
    this.endBattle();
    // (The brambles' reset took down any arena's thorns.)
    this.crew.holdJobs(false);
    this.refreshFinaleLocks();
    // Old Jack wakes a step for each ward burning, fully once the Heart Lantern has come home.
    this.hearth.wake(this.wardsLit, setup.won);
    this.weather.plan(title ? 1 : night);
    this.clock.start(night);
    this.restored=setup.won;
    this.map.thaw.advance(setup.won?5:night-1,0,true);
    if(!title&&!setup.won&&night<=5){
      if(night>=3&&setup.found)this.gloam.beaten=true;
      if(setup.valley){
        this.pumpkins.grow([]);
        this.valley=setup.screeningIndex===undefined?new ValleyQuest(this):
          new ValleyQuest(this,{i:setup.screeningIndex,bits:0,d:0},true);
      }else this.route.begin(this);
    }
    this.keeperFieldAge = Infinity;
  }

  /** One fixed step. `playing` false freezes the clock, the wind and the Gloam (title, cards, pause). */
  step(dt: number, playing: boolean): void {
    this.time += dt;
    this.map.thaw.advance(waterStage(this),dt);
    if((this.route.scene||this.valley)&&!playing)return;
    this.pumpkins.stale();
    // Aboard the teacup the Keeper is carried (placed after it moves, below).
    if (!this.teacup.keeperAboard) {
      const rolling = this.keeper.rolling;
      this.keeper.step(dt, this.intent, this.map);
      // Round the pumpkins, not through them (and never pushed by one into a trunk or a wall).
      if (this.pumpkins.pushOut(this.keeper, KEEPER.radius)) this.map.resolveCircle(this.keeper, KEEPER.radius);
      if (rolling === 0 && this.keeper.rolling > 0) this.feedback.keeperRolled(this.keeper.x, this.keeper.z, this.keeper.rollX, this.keeper.rollZ);
    } else this.intent.dodge = false;
    this.checkWading();
    this.refreshKeeperField(dt);
    // (The rally is home outside the hour's own time, the prologue's too, and once the warning bell has tolled.)
    this.rally.update(dt, this.keeper, !this.clock.running || this.clock.progress >= NIGHT.warningAt);
    if(playing && this.clock.running)this.crew.care(dt);
    this.crew.step(dt);
    if(this.valley){
      if(playing&&this.clock.running){
        this.squad.step(this,dt);
        this.teacup.step(dt);
        if(this.teacup.keeperPose(this.ridePose)) this.keeper.ride(this.ridePose.x,this.ridePose.z,this.ridePose.lift,this.ridePose.heading);
        this.valley.step(dt,this.keeper.ringing);
        this.keepsakes.step(dt,false);
      }
      return;
    }
    if(playing&&this.clock.running){this.route.step(this,dt);this.route.defend(this,dt);}
    if(playing && this.clock.running)this.squad.step(this,dt);
    const beforeDelivery=this.pumpkins.delivered;
    this.pumpkins.step(dt, this.toHearth, this.receive);
    if(this.pumpkins.delivered>beforeDelivery){
      this.route.cheer=1.4;
      if(this.clock.night===4)this.route.say('Gunnar’s scarf is on the sleigh!');
    }
    this.teacup.step(dt);
    if (this.teacup.keeperPose(this.ridePose)) this.keeper.ride(this.ridePose.x, this.ridePose.z, this.ridePose.lift, this.ridePose.heading);
    else this.teacup.shoulder(this.keeper);
    this.stepLanterns(dt);
    this.brambles.step(dt, this.cleared);
    this.hearth.step(dt, this.crew.size, this.hatch);
    if(playing && this.clock.running) this.melody.step(dt,this.keeper.ringing,this.melody.nearTree(this.keeper,this.hearth));
    // Outside play (the bell, a cutscene) only a Gloam already walking off keeps walking. A Wick held by a taker waits
    // with it: its time held (its `stateTime`, which the crew's step just counted on) must not run out while the night
    // stands still.
    if (!playing) {
      for (const wick of this.crew.wicks) if (wick.held) wick.stateTime -= dt;
      if (this.gloam.leaving) this.gloam.step(dt);
      return;
    }
    this.gloam.defend(this.defending());
    this.gloam.step(dt);
    // (Its brood scouts for it until it comes: then only its nests hatch. Beaten, it and its brood are gone.)
    if (!this.brood.gone && !this.inArena) this.brood.step(dt, this.gloam.state === 'dormant' && !this.gloam.banished);
    // (The crows leave the ferry be: no raid while the crew boards the teacup or rides it across.)
    const ferrying = this.teacup.keeperAboard || this.teacup.riders > 0 || this.teacup.stage === 'ferry';
    this.crows.step(dt, !this.inArena && !this.snuffer.present, !ferrying);
    this.keepsakes.step(dt, this.inArena);
    if (!this.inArena) { this.puzzles.step(dt); this.letGoForPuzzles(); }
    this.snuffer.step(dt);
    // (The wind holds its breath through a boss battle: nothing puts out the flames the crew fights with.)
    if (!this.snuffer.present && !this.inArena) this.weather.step(dt, this.clock.progress, this.windRises, this.gustBlows);
    if(!this.route.active)this.clock.step(dt);
  }

  private readonly ridePose = { x: 0, z: 0, lift: 0, heading: 0 };
  // What the steps report back, made once (not a closure per step).
  private readonly receive = (pumpkin: { value:number; x:number; z:number }):void=>{
    this.hearth.receive(pumpkin.value);
    this.route.burst(pumpkin,0xffda78,1.55,.5,'blast');
    this.route.say('Gift under the tree · Kottar on their way back');
  };
  private readonly cleared = (barrier: Parameters<Feedback['brambleCleared']>[0]): void => { this.refreshRoutes(); this.feedback.brambleCleared(barrier); };
  private readonly hatch = (follow: boolean): void => { this.crew.enterFromGifts(this.map.hearth.x, this.map.hearth.z, follow); };
  private readonly lit = (lantern: Lantern): void => {
    if (lantern.beacon) { this.beaconLit = true; this.gloam.banish(); } else this.lanternsTonight++;
    this.refreshFinaleLocks();
    const woke = this.refreshHomes();
    this.light.setStatic(this.staticLights());
    // (The homes first: their line is the moment's, and the lantern's hint keeps for the next one.)
    if (woke.length) this.feedback.homesWoke(woke, lantern);
    this.feedback.lanternLit(lantern);
  };

  /**
   * The last hour's crossing waits for every lantern on Old Jack's side (Oct 14 2026, Ricardo: "we should be 'forced' to
   * light all lanterns before we should be allowed to get to the other side with the teacup"; across the river there is
   * only the Hallow-fire, so it cannot be lit, nor the Snuffer woken, before they all burn). The teacup can still be
   * pushed down to the water and float; it only will not take the Keeper aboard (`HourGoals` leads to the lanterns then,
   * the step's label shows a padlock and the prompt says why). A boss fight's arena locks it too.
   */
  get crossingShut(): boolean { return this.finaleNight && !this.lanterns.allLit; }

  /** Lanterns on Old Jack's side still dark (what the last hour's crossing waits for). */
  get lanternsLeft(): number { return this.lanterns.total - this.lanterns.litCount; }

  private refreshFinaleLocks(): void {
    this.teacup.locked = this.brambles.arenaUp || this.crossingShut;
  }

  /** Which homes are lit now (their lantern burns, and the thief has not taken their light); the ones that just lit. */
  private refreshHomes(): number[] {
    const woke: number[] = [];
    for (const [i, home] of this.homes.entries()) {
      const lit = !home.stolen && !!this.lanterns.list[home.waker]?.lit;
      if (lit && !home.lit) woke.push(i);
      home.lit = lit;
    }
    return woke;
  }

  /** The thief takes a home's light (the opening): its windows and porch go dark until the night begins again. */
  stealHome(index: number): void {
    const home = this.homes[index];
    if (!home || home.stolen) return;
    home.stolen = true;
    this.refreshHomes();
    this.light.setStatic(this.staticLights());
  }

  private refreshRoutes(): void {
    // (Thorns hold back the crew; the Gloam walks through the brambles of its own Hollow.)
    for (const grid of [this.grid, this.carryGrid]) grid.setBarriers(this.map.barriers);
    this.toHearth.buildFromArea(this.map.hearth.x, this.map.hearth.z + HEARTH.intake.forward, HEARTH.intake.radius);
    this.teacup.refreshRoute();
    this.puzzles.refreshRoutes();
    this.rally.refresh();
    this.keeperFieldAge = Infinity;
    // A pumpkin is out of reach inside closed thorns, or behind the Thornwood's walls (no way home from it).
    for (const pumpkin of this.pumpkins.list) pumpkin.locked = this.brambles.blocks(pumpkin.patch) || !this.reachesHome(pumpkin.x, pumpkin.z);
  }

  /** Can something pushed from (x, z) get home to Old Jack (the carriers' field reaches it)? */
  reachesHome(x: number, z: number): boolean {
    const cell = this.carryGrid.nearestOpen(x, z, 4);
    return cell >= 0 && Number.isFinite(this.toHearth.settle(cell));
  }

  /** Open a lane's Thornwood gate outright (a story moment carries the Keeper past it): routes and locks follow. */
  openGate(lane: Ward): void { if (this.brambles.burnGate(lane)) this.refreshRoutes(); }

  /** Throw toward a ground point (not while the Keeper rolls or lies knocked flat). */
  throwAt(x: number, z: number, snow=0): boolean { return !this.keeper.busy && this.crew.throwToward(x,z,snow,false,
    this.crew.selected<0 ? this.route.throwOrder(x,z) : ''); }

  /** Roll on the next step (the way the stick points, else the way the Keeper faces). */
  dodge(): void { this.intent.dodge = true; }

  /**
   * Wind the music box: the ring grows while held (`held` seconds) and calls every Wick inside it. The ring sits at the
   * aim point, but never further from the Keeper than the tune carries.
   */
  ring(x: number, z: number, held: number): void {
    const keeper = this.keeper;
    let dx = x - keeper.x, dz = z - keeper.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance > CALL.reach) { dx *= CALL.reach / distance; dz *= CALL.reach / distance; }
    const radius = CALL.minRadius + (CALL.maxRadius - CALL.minRadius) * Math.min(1, held / CALL.growTime);
    keeper.ringing = true; keeper.ringRadius = this.squad.activeRadius||radius; keeper.ringX = keeper.x + dx; keeper.ringZ = keeper.z + dz;
    if(this.squad.tune===0 || this.melody.listening || (this.valley && held>=.9)) this.crew.ring(keeper.ringX, keeper.ringZ, radius);
  }

  stopRinging(): void { this.keeper.ringing = false; this.keeper.ringRadius = 0; }

  /**
   * The final battle begins: the Snuffer stands at (x, z) by the Hallow-fire, and thrown Wicks cling to it (not the Gloam,
   * which the fire has driven off). `phase`: a fight tried again starts at the third of its straw it had burned down to.
   */
  beginBattle(x: number, z: number, phase = 0): void {
    const fire = this.lanterns.beacon, ring = this.snufferArena;
    if (!fire || !ring) return;
    this.snuffer.begin(x, z, fire.x, fire.z, phase);
    this.crew.useClingTarget(this.snuffer);
    // Its thorns close round the Hollow: no way out, and no other work, until it is beaten.
    this.holdArena(ring);
    // No foe takes a Wick in the battle: any spiderling or crow about slips away (a crow's catch dropped, lit).
    this.brood.withdraw();
    this.crows.withdraw();
  }

  /** The ring of thorns the final battle closes round the Hallow-fire. */
  get snufferArena(): Arena | null {
    const fire = this.lanterns.beacon;
    return fire ? { x: fire.x, z: fire.z, radius: SNUFFER.arena + 2.5 } : null;
  }

  /** A boss is waking (its scene starts): the view may build its ring of thorns now (`Brambles.expected`). */
  expectArena(ring: Arena | null): void { this.brambles.expected = ring; }

  /** The battle is over (or never was): the Snuffer is gone and the Gloam is the crew's foe again. */
  endBattle(): void {
    this.snuffer.end();
    this.crew.useClingTarget(this.gloam);
    this.holdArena(null);
  }

  /**
   * A boss battle holds the Keeper in its arena (`ring`): thorns close round it, the crew takes up no other work (those
   * at work inside it come running) and the teacup takes no one aboard. Null: the thorns wither and all that comes back.
   */
  holdArena(ring: Arena | null): void {
    const was = this.brambles.arenaUp;
    this.brambles.setArena(ring);
    if (was !== !!ring || ring) this.refreshRoutes();
    this.crew.holdJobs(!!ring, ring?.x, ring?.z, ring ? ring.radius + 1 : 0);
    this.refreshFinaleLocks();
  }

  /** The Gloam's fight at the Old Well begins in `ring` (`GloamBattle`): it is the crew's foe, in its ring of thorns. */
  beginGloamFight(ring: Arena, phase = 0): void {
    this.brood.withdraw();
    this.crew.useClingTarget(this.gloam);
    this.gloam.beginFight(ring, phase);
    this.holdArena(ring);
  }

  /** Its fight is over: `won`, it and its brood are gone for good; else it goes back to hunting. The thorns wither. */
  endGloamFight(won: boolean): void {
    if (won) { this.gloam.beaten = true; this.brood.gone = true; this.brood.withdraw(); }
    this.gloam.endFight();
    this.holdArena(null);
  }

  /** In a boss battle's arena (its thorns standing)? */
  get inArena(): boolean { return this.brambles.arenaUp; }

  /** Midnight: every Wick outside the Hearth's glow is lost, and the Gloam withdraws. */
  midnight(): number {
    this.route.release(this);
    this.gloam.withdraw();
    this.brood.withdraw();
    this.crows.withdraw();
    return this.crew.loseOutside(wick => this.safeAtBell(wick));
  }

  /**
   * What each unsolved lane puzzle holds shut stays shut (`PuzzlePlan.opens`): the Moon garden's thorns until the
   * sexton's bells are rung, the orchard's ward until its millstone is home. A puzzle already solved (its keepsake in the
   * book) holds nothing.
   */
  private holdForPuzzles(): void {
    for (const puzzle of this.puzzles.list) {
      const opens = puzzle.plan.opens;
      if (!opens || puzzle.open) continue;
      const ring = opens.bramble !== undefined ? this.brambles.byId(opens.bramble) : undefined;
      if (ring && !ring.cleared) ring.held = true;
      const lantern = opens.lantern !== undefined ? this.lanterns.byId(opens.lantern) : undefined;
      if (lantern && !lantern.lit) lantern.held = true;
    }
  }

  /** A puzzle just solved lets go of what it held: thorns burn away by themselves, a ward can be kindled. */
  private letGoForPuzzles(): void {
    for (const puzzle of this.puzzles.list) {
      const opens = puzzle.plan.opens;
      if (!opens || !puzzle.open) continue;
      const ring = opens.bramble !== undefined ? this.brambles.byId(opens.bramble) : undefined;
      if (ring?.held) { ring.held = false; ring.forced = true; }
      const lantern = opens.lantern !== undefined ? this.lanterns.byId(opens.lantern) : undefined;
      if (lantern?.held) lantern.held = false;
    }
  }

  /** This Wick is safe at the bell: where it stands is (`safeAtTheBell`), or it is answering the rally and the rally is home. */
  safeAtBell(wick: Wick): boolean { return (wick.rallying && this.rally.target === HOME) || this.safeAtTheBell(wick.x, wick.z); }

  /** Safe when the bell strikes: in Old Jack's glow, or by a lit ward (`LANTERNS.haven`). */
  safeAtTheBell(x: number, z: number): boolean {
    if (inHearthGlow(this.map, x, z)) return true;
    for (const lantern of this.lanterns.list) {
      if (lantern.ward && lantern.lit && (x - lantern.x) ** 2 + (z - lantern.z) ** 2 < LANTERNS.haven * LANTERNS.haven) return true;
    }
    return false;
  }

  /** Wicks that will be at the Hearth for tomorrow night. */
  get survivors(): number { return this.crew.size + this.hearth.waiting; }

  /** Is some snuffed Wick standing where a lit lantern will relight it? */
  get relightable(): boolean {
    for (const wick of this.crew.wicks) if (wick.state === 'snuffed' && this.lanterns.litNear(wick.x, wick.z, LANTERNS.relightRadius)) return true;
    return false;
  }

  /** Ward lanterns burning (the lanes awake). */
  get wardsLit(): number { let count = 0; for (const lantern of this.lanterns.list) if (lantern.ward && lantern.lit) count++; return count; }

  /** Add every moving light (the crew, lanterns being kindled) to the light window centred on (x, z). */
  shine(centerX: number, centerZ: number, time: number): void {
    const light = this.light;
    light.begin(centerX, centerZ);
    const gloamNear = this.gloam.present ? this.gloam : null;
    for (const wick of this.crew.wicks) {
      if (wick.flame < 0.02) continue;
      let flicker = wickFlicker(wick.seed, time);
      if (gloamNear) {
        // Flames gutter as the Gloam comes near.
        const dx = wick.x - gloamNear.x, dz = wick.z - gloamNear.z, near = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz) / 12);
        flicker *= 1 - near * (0.35 + 0.3 * Math.sin(time * 31 + wick.seed * 7));
      }
      // The wind flattens every flame in the open.
      flicker *= 1 - this.weather.strength * 0.3;
      let intensity = LIGHT.wick.intensity * wick.flame * flicker;
      if (wick.state === 'taken' && wick.held) {
        // Held in the Gloam's fangs or the Snuffer's ribs: a faint glow, drawn only (gameplay's light never sees it).
        this.splat.x = wick.x; this.splat.z = wick.z; this.splat.y = LIGHT.wick.height + wick.lift;
        this.splat.radius = LIGHT.wick.radius * 0.7; this.splat.intensity = LIGHT.wick.intensity * 0.4 * flicker;
        light.addDrawn(this.splat);
        continue;
      }
      if (wick.state === 'taken') intensity *= Math.max(0, 1 - wick.stateTime / 1.35);
      if (wick.state === 'cling') intensity *= 1.25;
      this.splat.x = wick.x; this.splat.z = wick.z;
      this.splat.y = LIGHT.wick.height + wick.lift;
      this.splat.radius = LIGHT.wick.radius; this.splat.intensity = intensity;
      light.addMoving(this.splat, wick.id);
    }
    // A cold Hearth coming back to life: its light grows here until it burns steady (then it is a static light).
    const kindle = this.hearth.kindle;
    if (kindle > 0.01 && kindle < 1) {
      const hearth = this.map.hearth;
      this.splat.x = hearth.x; this.splat.z = hearth.z + 1.2; this.splat.y = LIGHT.hearth.height;
      this.splat.radius = LIGHT.hearth.radius * (0.35 + 0.65 * kindle);
      this.splat.intensity = LIGHT.hearth.intensity * kindle * (0.85 + Math.sin(time * 17) * 0.1 + Math.sin(time * 5.3) * 0.05);
      light.addMoving(this.splat);
    }
    for (let i = 0; i < this.glowCount; i++) light.addMoving(this.glows[i]);
    // Burning thorns light what is drawn only (gameplay's light stays the crew's and the lanterns').
    for (let i = 0; i < this.fireCount; i++) light.addDrawn(this.fires[i]);
    // The mimic's lure (`MimicScare`) lights what is drawn only: no foe or Wick ever sees it.
    crossingLight(light,waterStage(this));
    if (this.lure.intensity > 0.001) light.addDrawn(this.lure);
    // The open music box glows gold while its tune plays.
    if (this.musicBox > 0.01) {
      const keeper = this.keeper;
      this.splat.x = keeper.x + Math.sin(keeper.heading) * 0.25; this.splat.z = keeper.z + Math.cos(keeper.heading) * 0.25;
      this.splat.y = LIGHT.musicBox.height; this.splat.radius = LIGHT.musicBox.radius;
      this.splat.intensity = LIGHT.musicBox.intensity * this.musicBox * (0.92 + Math.sin(time * 6.1) * 0.08);
      light.addMoving(this.splat);
    }
    // A lantern being kindled warms up as its flame grows.
    for (const lantern of this.lanterns.list) {
      if (lantern.lit || lantern.progress <= 0.01) continue;
      const source = lantern.beacon ? LANTERNS.beaconLight : LANTERNS.light;
      this.splat.x = lantern.x; this.splat.z = lantern.z; this.splat.y = source.height;
      this.splat.radius = source.radius * (0.4 + lantern.progress * 0.5);
      this.splat.intensity = source.intensity * lantern.progress * (0.8 + Math.sin(time * 9 + lantern.id) * 0.2);
      light.addMoving(this.splat);
    }
    light.end();
  }
  private readonly splat: LightSplat = { x: 0, y: 0, z: 0, radius: 0, intensity: 0 };
  /**
   * Story lights set by the cutscene actors each frame (Granny's hand lantern, the Heart Lantern, the Snuffer's chest):
   * the first `glowCount` entries shine with the crew's.
   */
  readonly glows: LightSplat[] = [];
  glowCount = 0;
  /** The light the voice that only sounds like Granny calls from (render only; intensity 0 when there is none). */
  readonly lure: LightSplat = { x: 0, y: 0, z: 0, radius: 0, intensity: 0 };
  /** Burning thorns (render only, set by the view each frame): the first `fireCount` light only what is drawn. */
  readonly fires: LightSplat[] = [];
  fireCount = 0;
  /** 0..1, how open and bright the music box is (the presentation eases it while the tune plays). */
  musicBox = 0;
  /** How far the frame being drawn sits between the last two steps (presentation sets it; cutscenes ride on it). */
  alpha = 1;
  /**
   * How far the Thornwood has grown (render only: the walls are solid either way): the opening hides it until Granny
   * has gone up the lane, then it grows in behind her (`Stage.thornwood`). The view eases `rise` toward `target`.
   */
  readonly thornwood = { rise: 1, target: 1 };
  /** The Well House's candles burn (Granny found, or before the theft): its porch light is in the static light, its windows glow. */
  wellHouseLit = true;

  /** Light or put out a lantern outright (cutscenes); its light joins or leaves the static layer. */
  setLanternLit(id: number, lit: boolean): void {
    const lantern = this.lanterns.list[id];
    if (!lantern || lantern.lit === lit) return;
    lantern.lit = lit; lantern.progress = lit ? 1 : 0;
    this.refreshFinaleLocks();
    this.refreshHomes();
    this.light.setStatic(this.staticLights());
  }

  /** Light the Well House (Granny found): its porch light joins the static layer. */
  lightWellHouse(lit: boolean): void {
    if (this.wellHouseLit === lit) return;
    this.wellHouseLit = lit;
    this.light.setStatic(this.staticLights());
  }

  /** Cool or rekindle the Hearth (0 cold … 1 burning). Its light moves between the static and moving layers. */
  setHearthKindle(amount: number): void {
    const before = this.hearth.kindle >= 1;
    this.hearth.kindle = Math.max(0, Math.min(1, amount));
    if (before !== this.hearth.kindle >= 1) this.light.setStatic(this.staticLights());
  }

  /** Is (x, z) out of the wind: by the Keeper's cloak, in the Hearth's glow, or by a lit lantern? */
  sheltered = (x: number, z: number): boolean => {
    const dx = x - this.keeper.x, dz = z - this.keeper.z;
    if (dx * dx + dz * dz < WIND.keeperShelter * WIND.keeperShelter) return true;
    return inHearthGlow(this.map, x, z) || !!this.lanterns.litNear(x, z, LANTERNS.relightRadius + 0.6);
  };

  private windRises = (): void => { this.feedback.windRising(this.weather.dirX, this.weather.dirZ); };

  private gustBlows = (): void => {
    const blown = this.crew.blowOut(this.sheltered, WIND.snuffChance, this.weather.roll, WIND.huddleLight);
    this.blownTonight += blown;
    this.feedback.gust(this.weather.dirX, this.weather.dirZ, blown);
  };

  /** The Gloam guards its Hollow: while the beacon is being kindled it goes for the Wicks around it. */
  private defending(): Lantern | null {
    const beacon = this.lanterns.beacon;
    return beacon && beacon.open && (beacon.workers > 0 || beacon.progress > 0.02) ? beacon : null;
  }

  private stepLanterns(dt: number): void {
    for (const lantern of this.lanterns.list) {
      if (lantern.workers > 0 && !this.kindled.has(lantern.id) && lantern.open) { this.kindled.add(lantern.id); this.feedback.kindling(lantern); }
    }
    this.lanterns.step(dt, this.lit);
  }

  private checkWading(): void {
    // (Aboard the teacup the Keeper is over the water, not in it.)
    const wading = !this.teacup.keeperAboard && !!this.map.surfaceWaterAt(this.keeper.x, this.keeper.z);
    if (wading && !this.wading) this.feedback.splash(this.keeper.x, this.keeper.z);
    this.wading = wading;
  }

  private staticLights(): LightSplat[] {
    const map = this.map, hearth = map.hearth;
    // A Hearth still being rekindled shines from the moving layer instead (see shine).
    const burning = this.hearth.kindle >= 1;
    const lights: LightSplat[] = [
      ...(burning ? [{ x: hearth.x, z: hearth.z + 1.2, y: LIGHT.hearth.height, radius: LIGHT.hearth.radius, intensity: LIGHT.hearth.intensity }] : []),
      // (A mushroom's glow is not fire: it does not flicker.)
      ...map.mushrooms.map(spot => ({ x: spot.x, z: spot.z, y: LIGHT.mushroom.height, radius: LIGHT.mushroom.radius, intensity: LIGHT.mushroom.intensity * spot.scale, steady: true })),
      // Cottage windows and porch lanterns warm the ground before them (a village home's only while its light is back).
      ...map.props.lights.filter(light => {
        if(light.cottage===3)return this.wellHouseLit;
        if(light.cottage!==undefined)return this.lanterns.list[this.cottagePosts[light.cottage]]?.lit;
        return light.home===undefined || this.homes[light.home]?.lit;
      })
        .map(light => ({ x: light.x, z: light.z, y: light.height, radius: light.radius, intensity: light.intensity })),
    ];
    for (const lantern of this.lanterns.list) {
      if (!lantern.lit) continue;
      const source = lantern.beacon ? LANTERNS.beaconLight : LANTERNS.light;
      lights.push({ x: lantern.x, z: lantern.z, y: source.height, radius: source.radius, intensity: source.intensity });
    }
    return lights;
  }

  /** Followers path around trunks toward the Keeper with a field rebuilt as the Keeper moves. */
  private refreshKeeperField(dt: number): void {
    this.keeperFieldAge += dt;
    const keeper = this.keeper;
    const moved = Math.abs(keeper.x - this.keeperFieldX) + Math.abs(keeper.z - this.keeperFieldZ);
    // An infinite age is a forced rebuild (the thorns changed): it goes ahead even if the Keeper stands still.
    if (Number.isFinite(this.keeperFieldAge) && (this.keeperFieldAge < 0.25 || moved < 0.5)) return;
    this.toKeeper.buildFrom(keeper.x, keeper.z, 45);
    this.keeperFieldX = keeper.x; this.keeperFieldZ = keeper.z; this.keeperFieldAge = 0;
  }
}
