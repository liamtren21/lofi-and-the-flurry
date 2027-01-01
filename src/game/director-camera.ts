import { CAMERA } from '../config.js';
import type { NightWorld } from './night-world.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import type { CrewInput } from '../input/crew-input.js';
import type { Narrator } from '../story/narrator.js';
import { pose, type Pose } from '../cinematic/shot.js';
import { easeInOut } from '../util/math.js';
import { GoalFlight } from '../camera/goal-flight.js';
import { NightOpening } from '../camera/night-opening.js';
import { JACK_SIZE } from '../items/hearth-view.js';
import type { HourGoal, TourStop } from './hour-goal.js';
import * as THREE from 'three';

/** Seconds into an hour when the camera shows a new goal, and from when any action skips the flight. */
const REVEAL = { after: 3.6, skippableAfter: 0.7 } as const;
/**
 * A new goal this near the Keeper and on screen is not flown to (Oct 14 2026, Ricardo: in the last hour the camera kept
 * flying off to show what was already in front of them: the step of a teacup they had just pushed to the river, the
 * Hallow-fire over the landing they had just stepped onto). Metres, and how far inside the view's edges it must be.
 */
const SEEN = { near: 14, margin: 0.12 } as const;

interface CameraParts {
  world: NightWorld;
  view: FollowCamera;
  input: CrewInput;
  narrator: Narrator;
}

/**
 * How the goal flight frames each kind of goal: how high over the ground it looks (a pumpkin on the ground, a lantern's
 * cage, Granny's doorway) and how near its middle the lens may come (the Hallow-fire's iron, the Gloam's ring, a gate's
 * knot, Granny's doorway, a lantern's post).
 */
const GOAL_FRAMING: Partial<Record<HourGoal['kind'], { height: number; clear: number }>> & { lantern: { height: number; clear: number } } = {
  pumpkins: { height: 0.35, clear: 2 }, grow: { height: 0.35, clear: 2 }, granny: { height: 1.3, clear: 3.5 }, gate: { height: 1, clear: 4 },
  teacup: { height: 1, clear: 3.5 }, beacon: { height: 1.2, clear: 6.5 }, gloam: { height: 1.2, clear: 6 }, lantern: { height: 1.2, clear: 2.5 },
  // (The sexton's crypt with its bell stones round it; the millstone where it lies.)
  bells: { height: 0.9, clear: 4 }, stone: { height: 0.7, clear: 3 },
};

/**
 * Which rows of each hour's verse name its two goals (0-based): the tour reaches the first as she says the one and the
 * second as she says the other (Oct 13 2026, Ricardo: as the first hour started Granny spoke of lighting the lanterns
 * while the camera flew to a pumpkin; "if there are two goals we should show both and have the verses talk about both").
 */
const VERSE_STOPS: Readonly<Record<string, readonly [number, number]>> = {
  // (Eleven o'clock names the teacup 3.3 s in, before any flight can get there: it is reached as she says the lanterns
  // must burn first, and the Hallow-fire on "then sail on to the Hallow-fire's gold" (its verse since Oct 15 2026). The
  // eight and ten o'clock verses' older forms (`.solved`) name their goals on the same rows.)
  'night.start.2': [2, 4], 'night.start.3': [2, 4], 'night.start.4': [2, 4], 'night.start.5': [1, 3],
  'night.start.2.solved': [2, 4], 'night.start.4.solved': [2, 4], 'night.start.packed': [2,4],
  'night.start.3.clear': [2,4], 'night.start.3.found': [2,4], 'night.start.5.ready': [1,3],
};
/**
 * The tour's holds (seconds): at least this long on each stop, this long when no verse sets the pace, at most this
 * long past its arrival on the second; and how long a new goal's flight waits for a story line of Granny's to end.
 */
const TOUR = { least: 1.5, plain: 2.2, most: 9, afterVerse: 0.5, waitForLine: 12 } as const;
/**
 * Stops nearer each other than this (metres) are not flown between: the lens eases back and turns to the second
 * (`LookAcross`). The first hour's pumpkin and lantern stand 3 m apart, and a flight between them ended in the lantern's cage.
 */
const NEAR_STOPS = 10;

/** A leg of the hour's tour: out, held, back (as `GoalFlight`). */
interface TourLeg { readonly out: number; readonly turnBack: number; readonly back: number; pose(t: number, out: Pose): Pose }

/** The hour's opening tour: a flight to its first goal, on to its second, and directly home (see `DirectorCamera.revealGoal`). */
interface Tour { first: GoalFlight; second: TourLeg; home: GoalFlight; depart: number; leave: number }

/**
 * The second leg between two stops close together: from where the lens holds on the first it eases a little back and
 * up, and turns to look at the second (both in view), then turns back.
 */
class LookAcross implements TourLeg {
  readonly out = 1.8;
  readonly turnBack = this.out + 1.5;
  readonly back = 1.4;
  private readonly fromEye = new THREE.Vector3();
  private readonly fromLook = new THREE.Vector3();
  private readonly toEye = new THREE.Vector3();
  private readonly toLook = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(held: Pose, to: THREE.Vector3) {
    this.fromEye.set(held.x, held.y, held.z); this.fromLook.set(held.tx, held.ty, held.tz); this.toLook.copy(to);
    // Back from the middle of the two, and up a little.
    const middle = this.eye.copy(this.fromLook).add(to).multiplyScalar(0.5), away = this.look.copy(this.fromEye).sub(middle).setY(0);
    this.toEye.copy(this.fromEye).addScaledVector(away.normalize(), 1.8); this.toEye.y += 0.6;
  }

  pose(t: number, out: Pose): Pose {
    const u = t < this.turnBack ? easeInOut(Math.min(1, t / this.out)) : 1 - easeInOut(Math.min(1, (t - this.turnBack) / this.back));
    this.eye.lerpVectors(this.fromEye, this.toEye, u); this.look.lerpVectors(this.fromLook, this.toLook, u);
    out.x = this.eye.x; out.y = this.eye.y; out.z = this.eye.z; out.tx = this.look.x; out.ty = this.look.y; out.tz = this.look.z;
    out.fov = 1; out.focus = this.eye.distanceTo(this.look); out.blur = 1; out.roll = 0;
    return out;
  }
}

/**
 * The Director's two camera moves in the night: the lens coming to rest behind the Keeper as an hour starts (see
 * NightOpening) and the flight that shows where a new goal is (see GoalFlight).
 */
export class DirectorCamera {
  private readonly movement = { x: 0, z: 0 };
  private shownGoal = '';
  /** Seconds into the camera's look at a new goal (negative: not looking). */
  reveal = -1;
  /** Seconds before a new goal may be shown: a gate just burned, its walls wither first. */
  private revealHold = 0;
  /** The flight showing the goal (or the tour's two), and its lens. */
  private flight: GoalFlight | null = null;
  private tour: Tour | null = null;
  /** The hour's first reveal is still to come: it tours both of the hour's goals with the verse. */
  private tourDue = true;
  /** How long a reveal has waited for Granny's story line to end. */
  private waited = 0;
  private readonly homePose = pose([0, 0, 0], [0, 0, -1]);
  private readonly seenPoint = new THREE.Vector3();
  private readonly seenScreen = new THREE.Vector2();
  private readonly heldPose = pose([0, 0, 0], [0, 0, -1]);
  private readonly flightPose = pose([0, 0, 0], [0, 0, -1]);
  /** The lens coming to rest behind the Keeper as an hour starts, and the focus it lands on. */
  private opening: NightOpening | null = null;
  private readonly openingPose = pose([0, 0, 0], [0, 0, -1]);
  private readonly openingFocus = new THREE.Vector3();

  constructor(private readonly parts: CameraParts) {}

  /** The hour's start: forget the goal shown and any flight (an opening in flight is replaced by `beginOpening`). */
  reset(): void { this.shownGoal = ''; this.reveal = -1; this.revealHold = 0; this.flight = null; this.tour = null; this.tourDue = true; this.waited = 0; }

  /** Hold the next goal's reveal for this many seconds. */
  coveredByScene(id:string):void {
    this.shownGoal=id;
    this.tourDue=false;
  }

  hold(seconds: number): void { this.revealHold = seconds; }

  /** Stop both moves and hand the lens back (leaving for the title). */
  abort(): void {
    if (this.flight || this.tour) { this.flight = null; this.tour = null; this.reveal = -1; this.parts.view.undirect(0); }
    if (this.opening) { this.opening = null; this.parts.view.undirect(0); }
  }

  /** Forget the opening without handing the lens back (a story moment took it). */
  dropOpening(): void { this.opening = null; }

  /** Set the hour's opening flight off from wherever the lens is now. */
  beginOpening(): void {
    const { world, view } = this.parts, keeper = world.keeper, camera = view.camera, hearth = world.map.hearth;
    const focus = this.keeperFocus(this.openingFocus);
    // Where the follow camera rests: behind the Keeper's left shoulder at its zoom (as `FollowCamera.recentre` swings it).
    // Clear the wide Christmas tree at the square, even at the widest zoom.
    const northOfFir=Math.abs(focus.x-hearth.x)<3 && Math.abs(focus.z-hearth.z+9)<3;
    const yaw=northOfFir ? Math.PI : keeper.heading + Math.PI + CAMERA.side;
    const home = view.restPose(focus.x, focus.y, focus.z, this.openingPose, yaw);
    const rest = new THREE.Vector3(home.x - focus.x, home.y - focus.y, home.z - focus.z);
    const restLook = new THREE.Vector3(home.tx - focus.x, home.ty - focus.y, home.tz - focus.z);
    // It sets out looking where the lens looks now (on the title, Old Jack's face).
    const reach = Math.min(20, Math.max(4, Math.hypot(camera.position.x - hearth.x, camera.position.z - hearth.z)));
    const look = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(reach).add(camera.position);
    const ground = world.map.ground(hearth.x, hearth.z);
    this.opening = new NightOpening(camera.position, look, rest, restLook, focus, { x: hearth.x, z: hearth.z, top: ground + JACK_SIZE.top, radius: JACK_SIZE.radius });
  }

  /** The point the follow camera looks at on the Keeper (as `CandleCrewGame.present` gives it, at rest: not interpolated). */
  private keeperFocus(out: THREE.Vector3): THREE.Vector3 {
    const { world } = this.parts, keeper = world.keeper;
    return out.set(keeper.x, world.map.ground(keeper.x, keeper.z) + 0.45 + keeper.lift, keeper.z);
  }

  /** The hour's opening flight, frame by frame; once it lands, the follow camera carries on from exactly there. */
  flyOpening(dt: number): void {
    const opening = this.opening;
    if (!opening) return;
    const view = this.parts.view;
    view.direct(opening.step(dt, this.keeperFocus(this.openingFocus), this.openingPose));
    if (!opening.done) return;
    this.opening = null;
    view.undirect(0.5);
  }

  private keeperSettled(): boolean {
    const keeper = this.parts.world.keeper;
    return !keeper.busy && keeper.dazed <= 0 && !keeper.aboard;
  }

  /**
   * Show where a new goal is, time held still: the camera flies through the woods along the way there, looks at the
   * goal a moment and rewinds back to the Keeper (see GoalFlight). Any action skips it. True while it holds the night
   * still. `phaseTime` is seconds into the hour, `framing` whether the scare camera has the lens. An hour's first goal
   * is a tour of both its goals (`stops`), each reached as Granny's verse names it (`VERSE_STOPS`); a later one waits
   * for a story line of hers to end, so the lens never shows one thing while she speaks of another.
   */
  revealGoal(dt: number, goal: HourGoal, phaseTime: number, framing: boolean, stops: () => TourStop[]): boolean {
    const { input } = this.parts;
    if (this.reveal < 0 && !this.depart(dt, goal, phaseTime, framing, stops)) return false;
    if (!this.flight && !this.tour) { this.reveal = -1; return false; }
    this.reveal += dt;
    input.move(this.movement);
    const walking = this.movement.x * this.movement.x + this.movement.z * this.movement.z > 0.15 * 0.15;
    const skipped = this.reveal > REVEAL.skippableAfter && (walking || input.rollPressed || input.throwHeld || input.ringHeld || input.advancePressed);
    const lens = skipped ? null : this.tour ? this.tourPose(this.tour, this.reveal) : this.reveal < this.flight!.duration ? this.flight!.pose(this.reveal, this.flightPose) : null;
    if (lens) { this.parts.view.direct(lens); return true; }
    // Home: the rewind ends where it set out, so the follow camera carries on without a cut (skipped, it eases back).
    // Granny leaves the new goal a moment before a hint of hers follows it.
    this.reveal = -1; this.flight = null; this.tour = null;
    if (skipped) input.release();
    this.parts.view.undirect(skipped ? 0.9 : 0.35);
    this.parts.narrator.hush(5);
    return false;
  }

  /** Whether a new goal's flight (or the hour's tour) sets out now; if so, it is built. */
  private depart(dt: number, goal: HourGoal, phaseTime: number, framing: boolean, stops: () => TourStop[]): boolean {
    const { world, view, narrator } = this.parts;
    this.revealHold = Math.max(0, this.revealHold - dt);
    if (goal.id === this.shownGoal || goal.done || !goal.marks.length || phaseTime < REVEAL.after || framing || this.revealHold > 0 || this.opening || !this.keeperSettled()) return false;
    // (Already in plain sight: shown, no flight. Never the hour's own opening tour.)
    if (!this.tourDue && this.inSight(goal)) { this.shownGoal = goal.id; return false; }
    const plan = this.tourDue ? stops() : [];
    const verse = narrator.line, rows = verse ? VERSE_STOPS[verse] : undefined;
    if (plan.length > 1 && rows) {
      // Set out so as to reach the first stop as her verse comes to it (a flight's way out is about 1.25 times as long as
      // the straight line).
      const keeper = world.keeper, out = GoalFlight.outFor(Math.hypot(plan[0].x - keeper.x, plan[0].z - keeper.z) * 1.25);
      if (narrator.at < narrator.rows(verse!)[rows[0]] - out) return false;
    } else if (narrator.speakingPriority === 'story' && this.waited < TOUR.waitForLine) {
      this.waited += dt;
      return false;
    }
    this.waited = 0; this.tourDue = false;
    this.shownGoal = goal.id; this.reveal = 0;
    const camera = view.camera, keeper = world.keeper;
    const focus = this.keeperFocus(this.openingFocus);
    const home = view.restPose(focus.x, focus.y, focus.z, this.homePose);
    // It sets out from exactly what the play camera shows, and lands on the settled play lens behind the Keeper.
    const toKeeper = Math.max(1, home.focus ?? camera.position.distanceTo(focus));
    const look = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(toKeeper).add(camera.position);
    const [first, second] = plan.length > 1 ? plan : [{ x: goal.marks[0].x, z: goal.marks[0].z, kind: goal.kind }];
    const flight = this.leg(camera.position, look, first, undefined, home);
    if (second) this.tour = this.planTour(flight, first, second, home, rows && verse ? { verse, rows } : null);
    else this.flight = flight;
    this.parts.input.release();
    keeper.vx = keeper.vz = 0;
    world.intent.moveX = world.intent.moveZ = 0; world.intent.dodge = false;
    return true;
  }

  /** Whether the goal's first mark is near the Keeper and well inside the play camera's view. */
  private inSight(goal: HourGoal): boolean {
    const { world, view } = this.parts, keeper = world.keeper, mark = goal.marks[0];
    if ((mark.x - keeper.x) ** 2 + (mark.z - keeper.z) ** 2 > SEEN.near * SEEN.near) return false;
    const height = (GOAL_FRAMING[goal.kind] ?? GOAL_FRAMING.lantern).height;
    this.seenPoint.set(mark.x, world.map.ground(mark.x, mark.z) + height, mark.z);
    if (!view.toScreen(this.seenPoint, this.seenScreen)) return false;
    const w = view.viewportWidth, h = view.viewportHeight, mx = w * SEEN.margin, my = h * SEEN.margin;
    return this.seenScreen.x > mx && this.seenScreen.x < w - mx && this.seenScreen.y > my && this.seenScreen.y < h - my;
  }

  /** A flight to `stop` from the lens at `eye` looking at `look` (from `from`, a stop before it, along the way). */
  private leg(eye: THREE.Vector3, look: THREE.Vector3, stop: TourStop, from?: TourStop, home?: Pose, returnFrom?: Pose): GoalFlight {
    const { world } = this.parts, { height, clear } = GOAL_FRAMING[stop.kind] ?? GOAL_FRAMING.lantern;
    // (Across the river there is no walkable way: it flies from landing to landing over the water.)
    const start = from ?? world.keeper, cup = world.teacup;
    const via = cup.farSide(start.x, start.z) !== cup.farSide(stop.x, stop.z)
      ? (cup.farSide(start.x, start.z) ? [cup.steps[1], cup.steps[0]] : [cup.steps[0], cup.steps[1]]) : [];
    return new GoalFlight(world, eye, look, stop.x, stop.z, height, clear, { from, via, home, returnFrom });
  }

  /**
   * The tour's timing: out to the first stop, held there until the second leg must set out to reach the second stop as
   * the verse names it, held there until the verse ends, then directly home from the second stop to the Keeper.
   */
  private planTour(first: GoalFlight, a: TourStop, b: TourStop, homePose: Pose, verse: { verse: string; rows: readonly [number, number] } | null): Tour {
    const held = first.pose(first.turnBack - 0.001, this.heldPose), world = this.parts.world;
    const second: TourLeg = Math.hypot(b.x - a.x, b.z - a.z) < NEAR_STOPS
      ? new LookAcross(held, new THREE.Vector3(b.x, world.map.ground(b.x, b.z) + (GOAL_FRAMING[b.kind] ?? GOAL_FRAMING.lantern).height, b.z))
      : this.leg(new THREE.Vector3(held.x, held.y, held.z), new THREE.Vector3(held.tx, held.ty, held.tz), b, a);
    const heldSecond = second.pose(second.turnBack - 0.001, this.flightPose);
    const home = this.leg(
      new THREE.Vector3(homePose.x, homePose.y, homePose.z),
      new THREE.Vector3(homePose.tx, homePose.ty, homePose.tz),
      b, undefined, homePose, heldSecond,
    );
    const narrator = this.parts.narrator, now = narrator.at;
    let depart = first.out + TOUR.plain, leave = depart + second.out + TOUR.plain;
    if (verse) {
      const starts = narrator.rows(verse.verse), end = narrator.length(verse.verse);
      depart = Math.max(first.out + TOUR.least, starts[verse.rows[1]] - now - second.out);
      leave = Math.min(depart + second.out + TOUR.most, Math.max(depart + second.out + TOUR.least, end - now + TOUR.afterVerse));
    }
    return { first, second, home, depart, leave };
  }

  /** The tour's lens `t` seconds in, or null once it is home. */
  private tourPose(tour: Tour, t: number): Pose | null {
    const { first, second, home, depart, leave } = tour;
    if (t < depart) return first.pose(Math.min(t, first.turnBack - 0.001), this.flightPose);
    if (t < leave) return second.pose(Math.min(t - depart, second.turnBack - 0.001), this.flightPose);
    const back = t - leave;
    return back < home.back ? home.pose(home.turnBack + back, this.flightPose) : null;
  }
}
