import type { NightWorld } from './night-world.js';
import type { Lantern } from '../items/lanterns.js';
import type { Puzzle } from '../items/puzzles.js';
import { GRANNY_HOUR, HOURS, type Ward } from '../story/hours.js';
import {well as windingPost} from './delivery.js';
import { LAIR_CREW, WELL_DOOR } from '../world/landmarks.js';

type GoalKind = 'tune' | 'pumpkins' | 'ward' | 'lantern' | 'lanterns' | 'granny' | 'beacon' | 'gate' | 'grow' | 'teacup' | 'cross' | 'gloam' | 'bells' | 'stone';

/** What the minimap draws in a goal's pin. */
export type MapIcon = 'pumpkin' | 'lantern' | 'fire' | 'thorns' | 'teacup' | 'spider' | 'house' | 'crew' | 'bell' | 'stone';
export const GOAL_ICON: Readonly<Record<GoalKind, MapIcon>> = {
  tune:'bell', pumpkins: 'pumpkin', grow: 'pumpkin', ward: 'lantern', lantern: 'lantern', lanterns: 'lantern', beacon: 'fire', gate: 'thorns',
  teacup: 'teacup', cross: 'teacup', gloam: 'spider', granny: 'house', bells: 'bell', stone: 'stone',
};

/** Where the map marks it and the camera shows it. */
interface GoalMark { x: number; z: number }

/** The hour's one goal: what it says, how far along it is, whether it is done, and where it is. */
export interface HourGoal {
  /** Changes when the goal changes (a new hour, a ward lit and Granny next): the camera shows each new one. */
  id: string;
  kind: GoalKind;
  /** One clear line: "Light the Churchyard Lane ward". */
  text: string;
  /** Progress toward it (`need` 0: no counter). */
  have: number;
  need: number;
  done: boolean;
  /** Where it is (the nearest pumpkin still to fetch, for pumpkins); the map marks up to three. */
  marks: GoalMark[];
  /** The lantern it is about (a ward, the Hallow-fire), or -1. */
  lantern: number;
  /** The thorns it is about (a lane's gate, the ring round a ward: their bramble's id), or -1. */
  bramble: number;
  /**
   * Every goal of the hour, each its own row on the HUD (Oct 12 2026, Ricardo: "I want the optional goals to be actual real
   * goals. You need all goals to finish the hour… the 2 separated real goals"): the story's, and the lanterns where the
   * hour has them. `done` above is all of them; the fields above follow the first still open (the map, the outline and
   * the camera's flight lead there).
   */
  rows: GoalRow[];
  /** Where the hour's other goal still open is (its lanterns, while the story's goal leads), for the map's quieter pins. */
  also: GoalMark[];
}

/**
 * One of the hour's goals as the HUD shows it. `lead`: the map, the outline and the camera lead here although a row above
 * it is still open (the last hour's crossing waits for its lanterns); unset, the first still open leads.
 */
export interface GoalRow { text: string; have: number; need: number; done: boolean; lead?: boolean }

/** A stop of the hour's opening tour (see `HourGoals.stops`): where, and what kind of goal it is (for its framing). */
export interface TourStop { x: number; z: number; kind: GoalKind }

/** How many places a goal marks at most (the nearest pumpkins). */
const MARKS = 3;

/** The lane each hour wakes (the night.start lines): eight o'clock the churchyard, nine the well, ten the orchard. */
const HOUR_WARDS: Partial<Record<number, Ward>> = { 2: 'church', 3: 'well', 4: 'orchard' };

/**
 * Each lane's lanterns besides its ward (Oct 11 2026, Ricardo: "we don't need to light all lanterns in the hours? We
 * should be forced to complete those as well... 1-2 objectives per hour"): the hour that wakes a lane must also light
 * these before it can end. The first of each stands in Old Jack's garden where the lane leaves it. (The river landing's,
 * 9, belongs to the last hour, which asks for every lantern on Old Jack's side: see `RIVER`.)
 */
const LANE_LANTERNS: Record<Ward, readonly number[]> = { well: [0, 3], church: [1, 5], orchard: [2, 6] };
/** The lane each lantern beyond the garden stands in (its gate opens the way to it): the lanes' own, their wards, the landing's. */
const LANTERN_LANE: Readonly<Record<number, Ward>> = { 3: 'well', 4: 'well', 9: 'well', 5: 'church', 7: 'church', 6: 'orchard', 8: 'orchard' };
/**
 * The last hour's lanterns row (Oct 14 2026, Ricardo: "we should be 'forced' to light all lanterns before we should be
 * allowed to get to the other side with the teacup"): every lantern on Old Jack's side of the river, the landing's among
 * them. The teacup will not take the Keeper across until they all burn (`NightWorld.crossingShut`).
 */
const RIVER = 'river';
/**
 * The garden's own lanterns, the first of each lane, all inside the thorns in the first hour (Oct 12 2026: Granny's first
 * verses say "go light the old lanterns" while the goal only asked for pumpkins): the first hour's second goal.
 */
const GARDEN_LANTERNS = [0, 1, 2] as const;
/** Pumpkins to feed Old Jack in an hour whose lanes are all awake (and in the first hour, which teaches the harvest). */
const PUMPKINS = { first: 3, base: 3, perHour: 1, most: 8 } as const;

/**
 * The goal of each hour, from the story: the first hour feeds Old Jack, the next three wake a lane each by lighting
 * its ward lantern, the last lights the Hallow-fire; from nine o'clock until she is found, Well Lane and then Granny
 * in the Well House come first. On retries, keep each chapter tied to its own lane and retain its solved tasks. Counted from the hour's start, so nothing done before counts again.
 * A lane's woods open through its Thornwood gate: burning it comes first (and before that, growing the crew to the
 * crowd it takes, when it is smaller); the Hallow-fire is over the river, so the last hour first pushes the teacup down
 * to the water (the crew big enough to push it) and crosses in it, and the crossing waits for every lantern on Old
 * Jack's side to burn (its own row, `RIVER`). Over the river there is only the Hallow-fire.
 */
export class HourGoals {
  private round = 1;
  private deliveredAtStart = 0;
  private pumpkinsNeeded: number = PUMPKINS.first;
  /** The chapter’s lane, or null for the tree and river chapters. */
  private ward: Ward | null = null;
  private readonly goal: HourGoal = { id: '', kind: 'pumpkins', text: '', have: 0, need: 0, done: false, marks: [], lantern: -1, bramble: -1, rows: [], also: [] };
  private readonly storyRow: GoalRow = { text: '', have: 0, need: 0, done: false };
  private readonly lanternRow: GoalRow = { text: 'Wake the village lights', have: 0, need: 0, done: false };
  /** The lanterns this hour has asked for (a key for its lane, the garden or the river): once asked, its row stays, ticked when done. */
  private lanternsAsked = '';
  /** Every lantern on the tree's side of the river (the last hour's row), found as the hour begins. */
  private riverside: number[] = [];

  /** A new hour: remember where it starts from, and pick its lane. */
  begin(world: NightWorld, round: number): void {
    this.round = round;
    this.deliveredAtStart = world.pumpkins.delivered;
    const available = world.pumpkins.list.filter(pumpkin => pumpkin.available && !pumpkin.locked).length;
    const wanted = round===4 ? 1 : round <= 1 ? PUMPKINS.first : Math.min(PUMPKINS.most, PUMPKINS.base + round * PUMPKINS.perHour);
    this.pumpkinsNeeded = Math.max(1, Math.min(wanted, available));
    // Solved lanes stay solved on retries.
    this.ward = HOUR_WARDS[round] ?? null;
    this.riverside = world.lanterns.list.filter(lantern => !lantern.beacon && !world.teacup.farSide(lantern.x, lantern.z)).map(lantern => lantern.id);
    this.goal.id = '';
    this.lanternsAsked = '';
  }

  /**
   * The goal now (one object, refilled). `found`: Granny has been found; `beaten`: the Gloam has been. The story's goal
   * comes first, its lane's other lanterns (`LANE_LANTERNS`) shown under it; once it is met they become the goal, and the
   * hour is done only when both are. In the last hour the lanterns are every one on Old Jack's side, and they lead as
   * soon as the teacup floats: it will not cross until they burn.
   */
  update(world: NightWorld, found: boolean, beaten = true): HourGoal {
    const song=world.melody;
    if(this.round===4 && found && world.pumpkins.delivered>this.deliveredAtStart) song.parcel=true;
    const goal=this.tasks(world,found,beaten);
    const route=world.route;
    if(route.active || (route.enabled&&!route.done&&((this.round===1&&goal.done)||(this.round===2&&world.brambles.gate('church')?.cleared)||world.beaconLit))){
      goal.id='delivery-'+this.round;goal.kind='tune';goal.done=false;
      goal.text=route.active?route.task:'Find the delivery route';
      goal.have=route.progress;goal.need=route.needed;
      goal.rows.length=goal.also.length=goal.marks.length=0;
      if(this.round===1)for(const id of GARDEN_LANTERNS){
        const lamp=world.lanterns.list[id];if(!lamp.lit)goal.also.push(lamp);
      }
      if(route.escort&&route.loaded)goal.also.push(route.cart);
      if(route.active)goal.marks.push(this.mark(0,route.target.x,route.target.z));
      goal.lantern=goal.bramble=-1;return goal;
    }
    if(this.round===1 && goal.done && song.winding<1){
      song.listening=true;
      const hearth=world.hearth;
      const close=song.nearTree(world.keeper,hearth);
      goal.kind='tune';goal.id='clock-song';goal.done=false;
      goal.text=close?'Wind the clock with the globe':'Play the globe by the tree';
      goal.have=Math.floor(100*song.winding);goal.need=100;
      goal.marks.length=0;goal.marks.push(this.mark(0,hearth.x,hearth.z+4));
      goal.also.length=0;goal.rows.length=0;goal.lantern=goal.bramble=-1;
    }
    if(goal.done && this.round<=4) song.notes=this.round;
    return goal;
  }

  private tasks(world:NightWorld, found:boolean, beaten:boolean):HourGoal {
    // (A lane's lanterns asked for and then all lit keep their row, ticked: `laneOf` no longer names a lane with none cold.)
    const goal = this.story(world, found, beaten), lane = this.round <= 1 ? 'garden' : this.round === HOURS ? RIVER
      : this.laneOf(world, found) ?? ((this.lanternsAsked || null) as Ward | null);
    const story = this.storyRow;
    story.text = goal.text; story.have = goal.have; story.need = goal.need; story.done = goal.done;
    goal.rows.length = 0; goal.rows.push(story);
    goal.also.length = 0;
    const row = this.lanternRow;
    row.lead = false;
    const ids = lane === 'garden' ? GARDEN_LANTERNS : lane === RIVER ? this.riverside : lane ? LANE_LANTERNS[lane] : null;
    if (!lane || !ids?.length) return goal;
    const need = ids.length;
    let have = 0;
    for (const id of ids) if (world.lanterns.byId(id)?.lit) have++;
    // (Already all burning when the hour began, there is nothing to ask; asked for and done, the row stays, ticked.)
    if (have >= need && this.lanternsAsked !== lane) return goal;
    this.lanternsAsked = lane;
    row.text = lane === RIVER ? 'Light the river route' : lane==='garden'?'Light the three paths':lane==='well'?'Light Well Lane':lane==='orchard'?'Light Orchard Row':'Light the chapel path';
    row.have = have; row.need = need; row.done = have >= need;
    goal.rows.push(row);
    if (row.done) return goal;
    // The teacup afloat at the near landing waits for the lanterns: they lead now, the crossing's row still open above.
    const waiting = lane === RIVER && goal.kind === 'cross';
    if (!goal.done && !waiting) {
      // The story's goal leads; the lanterns are marked too, quieter.
      for (const id of ids) {
        const lantern = world.lanterns.byId(id);
        if (lantern && !lantern.lit) goal.also.push(this.alsoMark(goal.also.length, lantern.x, lantern.z));
      }
      return goal;
    }
    // The story's part is done (or waits on them): the map, outline and camera lead to the lanterns, nearest first.
    row.lead = waiting;
    return this.leadToLanterns(goal, world, ids, lane, have, need);
  }

  /** The hour's lanterns lead (`update`): the nearest still dark, its lane's gate, its ring of thorns or a bigger crew first. */
  private leadToLanterns(goal: HourGoal, world: NightWorld, ids: readonly number[], lane: string, have: number, need: number): HourGoal {
    const row = this.lanternRow;
    goal.marks.length = 0; goal.lantern = -1; goal.bramble = -1;
    const keeper = world.keeper;
    const unlit = ids.map(id => world.lanterns.byId(id)!).filter(lantern => !lantern.lit)
      .sort((a, b) => (a.x - keeper.x) ** 2 + (a.z - keeper.z) ** 2 - ((b.x - keeper.x) ** 2 + (b.z - keeper.z) ** 2));
    // (One still shut behind its lane's thorns, in its ring, or bigger than the crew: that comes first.)
    const first = unlit[0], shutIn = LANTERN_LANE[first.id];
    const blocked = (shutIn ? this.gate(goal, world, shutIn) : null) ?? this.shut(goal, world, first);
    if (blocked) return blocked;
    if (world.survivors < first.required) return this.grow(goal, world, first.required, `grow:lantern:${first.id}`);
    goal.id = `lanterns:${lane}`; goal.kind = 'lanterns'; goal.text = row.text;
    goal.have = have; goal.need = need; goal.done = false; goal.lantern = first.id;
    unlit.slice(0, MARKS).forEach((lantern, i) => goal.marks.push(this.mark(i, lantern.x, lantern.z)));
    return goal;
  }

  /**
   * Where the hour's opening tour stops, in the order its verse names them (Oct 13 2026, Ricardo: "if there are two goals
   * we should show both and have the verses talk about both"): the story's goal (for a crew still growing, what it grows
   * for: the gate or the teacup, the place the verse names), then the lanterns' nearest while they wait behind it, or in
   * the last hour the Hallow-fire the teacup's crossing leads to.
   */
  stops(world: NightWorld, goal: HourGoal): TourStop[] {
    const out: TourStop[] = [];
    if (goal.kind === 'grow') {
      const what = goal.id.slice('grow:'.length), cup = world.teacup;
      const gate = what === 'teacup' ? null : world.brambles.gate(what as Ward);
      if (what === 'teacup') out.push({ x: cup.x, z: cup.z, kind: 'teacup' });
      else if (gate) out.push({ x: gate.x, z: gate.z, kind: 'gate' });
    } else if (goal.marks.length) out.push({ x: goal.marks[0].x, z: goal.marks[0].z, kind: goal.kind });
    if (!out.length || goal.done) return out;
    const keeper = world.keeper, beacon = world.lanterns.beacon;
    // (The last hour's verse names the teacup, then the Hallow-fire: its lanterns are a row of their own, not a stop.)
    if (this.round >= HOURS && goal.kind !== 'beacon') {
      if (beacon && !beacon.lit) out.push({ x: beacon.x, z: beacon.z, kind: 'beacon' });
    } else if (goal.also.length) {
      const near = goal.also.reduce((best, mark) => ((mark.x - keeper.x) ** 2 + (mark.z - keeper.z) ** 2 < (best.x - keeper.x) ** 2 + (best.z - keeper.z) ** 2 ? mark : best));
      out.push({ x: near.x, z: near.z, kind: 'lantern' });
    }
    return out;
  }

  /**
   * The lane whose lanterns this hour lights besides its story goal: its own (`HOUR_WARDS`) while any is cold, else the
   * lane it wakes instead (a retried hour); none in the first hour, the finale or after it. (Until Granny is found from
   * nine o'clock, the hour's way runs up Well Lane.)
   */
  private laneOf(world: NightWorld, found: boolean): Ward | null {
    if (this.round >= HOURS) return null;
    const cold = (lane: Ward | null | undefined): lane is Ward => !!lane && LANE_LANTERNS[lane].some(id => !world.lanterns.byId(id)?.lit);
    const own = !found && this.round >= GRANNY_HOUR ? 'well' : HOUR_WARDS[this.round];
    return cold(own) ? own : cold(this.ward) ? this.ward : null;
  }

  /** The story's goal for the hour (Thornwood gate, ward, Ingrid, the crossing, the beacon, or pumpkins). */
  private story(world: NightWorld, found: boolean, beaten: boolean): HourGoal {
    const goal = this.goal, lanterns = world.lanterns.list;
    goal.marks.length = 0; goal.lantern = -1; goal.bramble = -1;
    // Until Granny is found (from nine o'clock), Well Lane comes first, then the Gloam nesting at the Old Well (it has
    // webbed up her door), then the Well House.
    if (!found && this.round >= GRANNY_HOUR && this.round <= HOURS) {
      const gate = this.gate(goal, world, 'well');
      if (gate) return gate;
      if (!beaten) return this.lair(goal, world);
      const well = lanterns.find(lantern => lantern.ward === 'well');
      if (well && !well.lit) return this.lantern(goal, well, 'ward', 'Light the ward', world);
      return this.granny(goal);
    }
    const beacon = world.lanterns.beacon;
    // The last hour (until it is won): Well Lane's gate (an old save), the teacup down to the river and across (its
    // crossing waits for every lantern on this side: see `update`), then the Hallow-fire, which stays the goal once it
    // catches (the Snuffer wakes then, and the battle takes the card: it must never fall through to feeding Old Jack).
    if (beacon && this.round === HOURS) {
      return this.gate(goal, world, 'well') ?? this.crossing(goal, world) ?? this.lantern(goal, beacon, 'beacon', 'Signal the lost sleigh', world);
    }
    if(this.round===4 && !world.melody.parcel){
      const present=this.pumpkins(goal,world);
      if(!present.done){
        present.id='gift-for-gunnar';
        present.text=world.pumpkins.delivering ? 'Wait for the gift at the tree' : 'Choose a gift for Gunnar';
        return present;
      }
      // With no accessible parcels reserve one from the pile under the tree.
      world.melody.parcel=true;
    }
    const ward = this.ward ? lanterns.find(lantern => lantern.ward === this.ward) : undefined;
    if (ward) return this.gate(goal, world, this.ward!) ?? this.lantern(goal, ward, 'ward',
      this.ward==='church'?'Wake the chapel lantern':this.ward==='well'?'Light the Well House':'Light the orchard lantern', world);
    return this.pumpkins(goal, world);
  }

  /** A lane's gate still standing: burn through it (with a crew too small, grow it first). Null once it has burned. */
  private gate(goal: HourGoal, world: NightWorld, lane: Ward): HourGoal | null {
    const gate = world.brambles.gate(lane);
    if (!gate || gate.cleared) return null;
    if (world.survivors < gate.required) return this.grow(goal, world, gate.required, `grow:${lane}`);
    goal.id = `gate:${lane}`; goal.kind = 'gate'; goal.text = 'Burn the thorns'; goal.bramble = gate.id;
    goal.need = gate.required; goal.have = Math.min(gate.workers, gate.required); goal.done = false;
    goal.marks.push(this.mark(0, gate.x, gate.z));
    return goal;
  }

  /** On the tree's side of the river in the last hour: push the teacup down to it, then cross. Null across it. */
  private crossing(goal: HourGoal, world: NightWorld): HourGoal | null {
    const cup = world.teacup, keeper = world.keeper;
    if (cup.keeperAboard || cup.farSide(keeper.x, keeper.z)) return null;
    goal.done = false;
    if (!cup.launched) {
      const load = cup.load;
      if (world.survivors < load.required) return this.grow(goal, world, load.required, 'grow:teacup');
      goal.id = 'teacup'; goal.kind = 'teacup'; goal.text = 'Launch the loaded sleigh';
      goal.need = load.required; goal.have = Math.min(load.carriers, load.required);
      goal.marks.push(this.mark(0, cup.x, cup.z));
      return goal;
    }
    const step = cup.steps[cup.side];
    goal.id = 'cross'; goal.kind = 'cross'; goal.text = 'Take the gift across';
    goal.need = 0; goal.have = 0;
    goal.marks.push(this.mark(0, step.x, step.z));
    return goal;
  }

  /**
   * What stands between a dark lantern and its kindlers: a lane puzzle holding it (the orchard's ward behind the
   * millstone), or a ring of thorns round it (the churchyard's ward in the Moon garden, itself held by the sexton's bells).
   * Null when nothing does.
   */
  private shut(goal: HourGoal, world: NightWorld, lantern: Lantern): HourGoal | null {
    if (lantern.lit) return null;
    const puzzle = lantern.held ? world.puzzles.holding({ lantern: lantern.id }) : null;
    return puzzle ? this.puzzle(goal, world, puzzle) : this.ring(goal, world, lantern);
  }

  /**
   * A lantern inside a ring of thorns (the Churchyard Lane's ward, in the Moon garden): burn the ring first, or ring the
   * bells that hold it shut. Burning by itself (its bells rung), it asks nothing: the ward leads while it goes. Null otherwise.
   */
  private ring(goal: HourGoal, world: NightWorld, lantern: Lantern): HourGoal | null {
    const ring = world.brambles.list.find(b => !b.gate && b.standing && (b.plan.x - lantern.x) ** 2 + (b.plan.z - lantern.z) ** 2 < b.plan.r * b.plan.r);
    if (!ring || ring.forced) return null;
    const puzzle = ring.held ? world.puzzles.holding({ bramble: ring.id }) : null;
    if (puzzle) return this.puzzle(goal, world, puzzle);
    goal.id = `ring:${ring.id}`; goal.kind = 'gate'; goal.text = 'Burn the thorns'; goal.bramble = ring.id;
    goal.need = ring.required; goal.have = Math.min(ring.workers, ring.required); goal.done = false;
    goal.marks.push(this.mark(0, ring.x, ring.z));
    return goal;
  }

  /**
   * A lane puzzle holding the hour's way shut (Oct 14 2026 design review: the lane hours played alike): ring the sexton's
   * bell stones in turn (each lit counts), or roll the cellar's millstone home with its crowd (grown first if too small).
   */
  private puzzle(goal: HourGoal, world: NightWorld, puzzle: Puzzle): HourGoal {
    const plan = puzzle.plan, load = puzzle.load;
    goal.done = false;
    if (plan.kind === 'stone' && load) {
      if (world.survivors < load.required) return this.grow(goal, world, load.required, 'grow:stone');
      goal.id = `stone:${plan.id}`; goal.kind = 'stone'; goal.text = 'Roll the stone onto its plate';
      goal.need = load.required; goal.have = Math.min(load.carriers, load.required);
      goal.marks.push(this.mark(0, load.x, load.z));
      return goal;
    }
    goal.id = `bells:${plan.id}`; goal.kind = 'bells'; goal.text = 'Ring the bells in order';
    goal.need = plan.kind === 'chimes' ? plan.stones.length : 0; goal.have = puzzle.rung;
    goal.marks.push(this.mark(0, plan.x, plan.z));
    return goal;
  }

  /** Too few Kottar for what comes next: feed the tree until the crew is `need` strong (the nearest pumpkins marked). */
  private grow(goal: HourGoal, world: NightWorld, need: number, id: string): HourGoal {
    this.nearestPumpkins(goal, world);
    goal.id = id; goal.kind = 'grow'; goal.text = `Gather ${need} Kottar`;
    goal.have = Math.min(world.survivors, need); goal.need = need; goal.done = false;
    return goal;
  }

  private lantern(goal: HourGoal, lantern: Lantern, kind: 'ward' | 'beacon', text: string, world: NightWorld): HourGoal {
    // A ward inside a ring of thorns, or held by its lane's puzzle: that first.
    const shut = this.shut(goal, world, lantern);
    if (shut) return shut;
    if (!lantern.lit && world.survivors < lantern.required) {
      return this.grow(goal, world, lantern.required, `grow:${kind}`);
    }
    goal.id = kind === 'beacon' ? 'beacon' : `ward:${lantern.ward}`; goal.kind = kind; goal.text = text;
    goal.need = lantern.required; goal.have = lantern.lit ? lantern.required : Math.min(lantern.workers, lantern.required);
    goal.done = lantern.lit; goal.lantern = lantern.id;
    goal.marks.push(this.mark(0, lantern.x, lantern.z));
    return goal;
  }

  /** The Gloam at the Old Well: step into its clearing (the fight begins there). */
  private lair(goal: HourGoal, world: NightWorld): HourGoal {
    // (Too small a crew for its fight: grow it first.)
    if (world.survivors < LAIR_CREW) return this.grow(goal, world, LAIR_CREW, 'grow:gloam');
    goal.id = 'gloam'; goal.kind = 'gloam'; goal.text = 'Find Nystan at the well';
    goal.have = 0; goal.need = 0; goal.done = false;
    goal.marks.push(this.mark(0, windingPost.x, windingPost.z));
    return goal;
  }

  private granny(goal: HourGoal): HourGoal {
    goal.id = 'granny'; goal.kind = 'granny'; goal.text = 'Find Ingrid';
    goal.have = 0; goal.need = 0; goal.done = false;
    goal.marks.push(this.mark(0, WELL_DOOR[0], WELL_DOOR[1]));
    return goal;
  }

  /** Feed Old Jack: the nearest pumpkins still lying in the woods are where to go. */
  private pumpkins(goal: HourGoal, world: NightWorld): HourGoal {
    const delivered = world.pumpkins.delivered - this.deliveredAtStart;
    // Never more than can still come home (lying, pushed or being swallowed, and not shut behind thorns): with none left
    // to bring, the goal is met instead of waiting for the bell and a retry that would find the same empty woods.
    let left = 0;
    for (const pumpkin of world.pumpkins.list) if (pumpkin.state !== 'gone' && !pumpkin.locked) left++;
    const need = Math.min(this.pumpkinsNeeded, delivered + left);
    goal.id = 'pumpkins'; goal.kind = 'pumpkins';
    if (need === 0) {
      goal.text = 'Every gift delivered'; goal.have = 0; goal.need = 0; goal.done = true;
      return goal;
    }
    goal.text = need === 1 ? 'Bring a gift to the tree' : 'Bring gifts to the tree';
    goal.have = Math.min(delivered, need); goal.need = need; goal.done = delivered >= need;
    if (goal.done) return goal;
    this.nearestPumpkins(goal, world);
    return goal;
  }

  /** Mark the three pumpkins still lying in the woods nearest the Keeper. */
  private nearestPumpkins(goal: HourGoal, world: NightWorld): void {
    // The three nearest, kept nearest first in one pass (the first found stays ahead on a tie).
    const keeper = world.keeper, distances = this.distances;
    let found = 0;
    for (const pumpkin of world.pumpkins.list) {
      if (pumpkin.state !== 'rest' || pumpkin.locked) continue;
      const d = (pumpkin.x - keeper.x) ** 2 + (pumpkin.z - keeper.z) ** 2;
      if (found === MARKS && d >= distances[MARKS - 1]) continue;
      let i = found < MARKS ? found++ : MARKS - 1;
      for (; i > 0 && distances[i - 1] > d; i--) { distances[i] = distances[i - 1]; this.mark(i, this.slots[i - 1].x, this.slots[i - 1].z); }
      distances[i] = d; this.mark(i, pumpkin.x, pumpkin.z);
    }
    for (let i = 0; i < found; i++) goal.marks.push(this.slots[i]);
  }

  /** Mark slot `i`, refilled in place (the marks are read again every frame, never kept). */
  private mark(i: number, x: number, z: number): GoalMark { const mark = this.slots[i]; mark.x = x; mark.z = z; return mark; }
  private readonly slots: GoalMark[] = Array.from({ length: MARKS }, () => ({ x: 0, z: 0 }));
  private alsoMark(i: number, x: number, z: number): GoalMark { const mark = this.alsoSlots[i] ??= { x: 0, z: 0 }; mark.x = x; mark.z = z; return mark; }
  private readonly alsoSlots: GoalMark[] = [];
  private readonly distances: number[] = [];
}
