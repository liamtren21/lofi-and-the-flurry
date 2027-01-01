import type { KeeperReaction } from '../keeper/keeper-life.js';
import type { JackMood } from '../items/hearth.js';
import type { NightWorld } from '../game/night-world.js';
import type { Wick } from '../crew/wick.js';
import type { WickLife, WickMoment } from '../crew/wick-life.js';
import type { Effects } from '../fx/effects.js';
import type { Sfx } from '../audio/sfx.js';
import type { GloamState } from '../gloam/gloam.js';
import { angleDelta, clamp, smoothstep, turnToward } from '../util/math.js';
import { Actors } from './actors.js';

type Point = readonly [number, number];
/**
 * How a puppet Wick moves this frame: write its position (both ends), velocity, heading and hop. A motion that ends
 * somewhere (a walk, a hop down) says where with `land`, which a skipped scene calls to put the Wick there at once.
 */
type Motion = ((wick: Wick, dt: number, time: number) => void) & { land?: (wick: Wick) => void };

interface StageParts {
  world: NightWorld;
  life: () => WickLife | null;
  effects: Effects | null;
  sfx: Sfx | null;
}

/**
 * The cutscene stage manager. It moves the real actors for a scene, on the cutscene's clock: the Keeper walks a
 * path and plays the music box, puppet Wicks dance, gather, walk and carry, the Gloam steps out of the dark, lanterns
 * go out and the Hearth dies down or blazes up. Puppets are ordinary Wicks flagged `puppet`, so they draw, glow,
 * gutter and snuff like any other; the crew simply leaves their movement to the stage.
 */
export class Stage {
  /** The Keeper walks this path (ground points) at `pace` (0..1 of a full walk). */
  private path: Point[] = [];
  private pace = 0.5;
  private faceTo: number | null = null;
  /** The music box is open and playing in the Keeper's raised hands. */
  box = false;
  /** The Snuffer, Granny and the Heart Lantern, posed by scenes (drawn by ActorsView). */
  readonly actors = new Actors();
  /** The Keeper's acting on cue (set by the game: the Keeper's view): a reaction, and a point to keep watching. */
  keeperAct: (act: KeeperReaction) => void = () => undefined;
  keeperWatch: (point: { x: number; z: number; y?: number } | null) => void = () => undefined;
  /** Whether the Keeper has the music box in their hands (set by the game: the Keeper's view). */
  keeperBox: (shown: boolean) => void = () => undefined;
  private readonly motions = new Map<Wick, Motion>();
  private gloamPath: Point[] = [];
  private gloamSpeed = 0;
  private gloamRear = 0;
  private hearthFrom = 1;
  private hearthTo = 1;
  private hearthTime = 0;
  private hearthLength = 0;
  private hearthSputter = false;
  private time = 0;
  /** Granny's shuffle: the ground points she walks through, at `speed` m/s. */
  private readonly grannyRoute: { points: Point[]; speed: number } = { points: [], speed: 0 };

  constructor(private readonly parts: StageParts) {}

  get world(): NightWorld { return this.parts.world; }

  // ---- The Keeper ----

  /** Walk through these ground points; `pace` 0.3 is a stroll, 1 a full walk. */
  walk(points: readonly Point[], pace = 0.45): void { this.path = points.map(point => [point[0], point[1]] as const); this.pace = pace; this.faceTo = null; }
  /** Turn on the spot to face a heading (radians, 0 faces +Z). */
  face(heading: number): void { this.path = []; this.faceTo = heading; }
  /** Turn to look at a ground point. */
  faceToward(x: number, z: number): void { const keeper = this.world.keeper; this.face(Math.atan2(x - keeper.x, z - keeper.z)); }
  place(x: number, z: number, heading: number): void { this.path = []; this.faceTo = null; this.world.keeper.place(x, z, heading); }

  /** Called from the game's control step while the player is not in charge: walking intent and the open box. */
  steer(): void {
    const world = this.world, keeper = world.keeper, intent = world.intent;
    intent.moveX = intent.moveZ = 0;
    while (this.path.length) {
      const [x, z] = this.path[0];
      const dx = x - keeper.x, dz = z - keeper.z, distance = Math.sqrt(dx * dx + dz * dz);
      const last = this.path.length === 1;
      if (distance < (last ? 0.12 : 0.6)) { this.path.shift(); continue; }
      // Slow into the last point so the Keeper stops instead of skidding past it.
      const pace = last ? this.pace * clamp(distance / 1.2, 0.25, 1) : this.pace;
      intent.moveX = dx / distance * pace; intent.moveZ = dz / distance * pace;
      break;
    }
    if (this.box) { keeper.ringing = true; keeper.ringRadius = 0; keeper.ringX = keeper.x; keeper.ringZ = keeper.z; }
  }

  // ---- Wicks ----

  /** A puppet Wick standing at (x, z), facing `heading`. */
  spawn(x: number, z: number, heading = 0): Wick {
    const wick = this.world.crew.spawn(x, z, 'follow');
    wick.puppet = true; wick.heading = heading; wick.vx = wick.vz = 0;
    this.motions.set(wick, stand(heading));
    return wick;
  }

  /**
   * About `count` dancers in rings round (cx, cz) from `inner` to `outer` metres, each ring circling the other way
   * from its neighbour at one shared pace, so nobody walks through anybody.
   */
  crowd(cx: number, cz: number, count: number, inner: number, outer: number, speed = 0.9): Wick[] {
    const wicks: Wick[] = [], lanes = Math.max(1, Math.round((outer - inner) / 0.7) + 1);
    let total = 0;
    for (let lane = 0; lane < lanes; lane++) total += inner + (outer - inner) * (lanes > 1 ? lane / (lanes - 1) : 0);
    for (let lane = 0; lane < lanes; lane++) {
      const radius = inner + (outer - inner) * (lanes > 1 ? lane / (lanes - 1) : 0);
      const dancers = Math.max(3, Math.round(count * radius / total)), direction = lane % 2 ? 1 : -1;
      for (let i = 0; i < dancers; i++) {
        const angle = (i / dancers) * Math.PI * 2 + lane * 0.7;
        const wick = this.spawn(cx + Math.sin(angle) * radius, cz + Math.cos(angle) * radius);
        this.motions.set(wick, circle(cx, cz, radius, angle, direction * speed * (0.85 + lane * 0.05)));
        wicks.push(wick);
      }
    }
    return wicks;
  }

  move(wick: Wick, motion: Motion): void { this.motions.set(wick, motion); }

  /**
   * Puppets carrying something heavy together (the Heart Lantern): each keeps its place round `center()`, in two rings,
   * arms up under the load, walking with it.
   */
  carry(wicks: readonly Wick[], center: () => { x: number; z: number; heading: number }): void {
    const inner = Math.min(8, wicks.length);
    wicks.forEach((wick, i) => {
      const ring = i < inner ? 0.62 : 1.05, count = i < inner ? inner : Math.max(1, wicks.length - inner);
      const angle = ((i < inner ? i : i - inner) / count) * Math.PI * 2 + (i < inner ? 0 : 0.4);
      wick.setState('carry'); wick.attached = true;
      this.motions.set(wick, (w, dt) => {
        const c = center(), cos = Math.cos(c.heading), sin = Math.sin(c.heading);
        const ox = Math.sin(angle) * ring, oz = Math.cos(angle) * ring * 0.8;
        const x = c.x + ox * cos + oz * sin, z = c.z - ox * sin + oz * cos;
        const dx = x - w.x, dz = z - w.z, distance = Math.sqrt(dx * dx + dz * dz), step = Math.min(distance, 4 * dt);
        if (distance > 1e-4) { w.x += dx / distance * step; w.z += dz / distance * step; }
        w.vx = distance > 1e-4 ? dx / distance * step / Math.max(dt, 1e-3) : 0; w.vz = distance > 1e-4 ? dz / distance * step / Math.max(dt, 1e-3) : 0;
        w.px = w.x; w.pz = w.z;
        w.heading = turnToward(w.heading, c.heading, dt * 6);
        w.hop += Math.sqrt(w.vx * w.vx + w.vz * w.vz) * dt * 2.6;
      });
    });
  }

  /** Walk a puppet to (x, z) and stand there facing `heading` (default: the way it walked). */
  goTo(wick: Wick, x: number, z: number, speed = 2.4, heading?: number): void { this.motions.set(wick, walkTo(x, z, speed, heading)); }

  /** Stop a puppet where it stands. */
  halt(wick: Wick): void { this.motions.set(wick, stand(wick.heading)); }

  perform(wick: Wick, moment: WickMoment, delay = 0): void { this.parts.life()?.perform(wick, moment, delay); }

  /** Snuff a puppet: its flame dies with smoke and a hiss, and it topples. */
  snuff(wick: Wick): void {
    if (!wick.lit) return;
    this.motions.set(wick, stand(wick.heading));
    wick.vx = wick.vz = 0;
    this.world.crew.snuff(wick);
  }

  /** Remove just these puppets from the woods (others on stage stay). */
  dismiss(wicks: readonly Wick[]): void {
    const crew = this.world.crew, gone = new Set(wicks);
    for (let i = crew.wicks.length - 1; i >= 0; i--) if (gone.has(crew.wicks[i])) crew.wicks.splice(i, 1);
    for (const wick of wicks) this.motions.delete(wick);
  }

  /** Remove every puppet (and any Wick passed in) from the woods. */
  clear(extra: readonly Wick[] = []): void {
    const crew = this.world.crew, gone = new Set(extra);
    for (let i = crew.wicks.length - 1; i >= 0; i--) {
      const wick = crew.wicks[i];
      if (wick.puppet || gone.has(wick)) crew.wicks.splice(i, 1);
    }
    this.motions.clear();
  }

  // ---- The Gloam ----

  /** Put the Gloam on stage at (x, z), facing `heading`, in a state that sets how its eyes burn. */
  gloam(x: number, z: number, heading: number, state: GloamState = 'watch'): void {
    const gloam = this.world.gloam;
    gloam.x = gloam.px = x; gloam.z = gloam.pz = z; gloam.heading = gloam.pheading = heading;
    gloam.state = state; gloam.speed = 0; gloam.rear = 0; gloam.shake = 0; gloam.burning = 0; gloam.fear = 0; gloam.wary = 0;
    this.gloamPath = []; this.gloamRear = 0;
  }
  /** Stalk along these points at `speed`. */
  gloamWalk(points: readonly Point[], speed = 1.6): void { this.gloamPath = points.map(point => [point[0], point[1]] as const); this.gloamSpeed = speed; }
  /** Rear up (0..1) to hiss. */
  gloamRears(amount: number): void { this.gloamRear = amount; }
  gloamEyes(state: GloamState): void { if (this.world.gloam.present) this.world.gloam.state = state; }
  hideGloam(): void { this.world.gloam.state = 'dormant'; this.gloamPath = []; }

  // ---- Light ----

  /** Bring the Hearth's fire to `to` (0 cold … 1 burning) over `seconds`; `sputter` makes it gutter on the way. */
  hearth(to: number, seconds: number, sputter = false): void {
    this.hearthFrom = this.world.hearth.kindle; this.hearthTo = to; this.hearthTime = 0; this.hearthLength = Math.max(0.001, seconds);
    this.hearthSputter = sputter;
    if (seconds <= 0.001) this.world.setHearthKindle(to);
  }

  /** Granny walks (shuffles) through these ground points at `speed` m/s, turning to face her way. */
  grannyWalk(points: readonly Point[], speed = 0.9): void { this.grannyRoute.points = points.map(p => [p[0], p[1]] as const); this.grannyRoute.speed = speed; }

  /** How awake Old Jack looks (his lids): 0 asleep, 1 open, above 1 wide with alarm. */
  jack(awake: number): void { this.world.hearth.awake = awake; }
  /** Show or hide the Thornwood (render only): it grows in or sinks away over a few seconds, or at once with `now`. */
  thornwood(shown: boolean, now = false): void { const wood = this.world.thornwood; wood.target = shown ? 1 : 0; if (now) wood.rise = wood.target; }
  /** Old Jack's face for a cutscene: a mood ('auto' hands it back to the night) and, if given, where his eyes go. */
  jackMood(mood: JackMood, look: { x: number; z: number } | null = null): void { const hearth = this.world.hearth; hearth.mood = mood; hearth.look = look; }

  /** A puppet Wick asleep on a windowsill or a step, `height` metres up, eyes shut, its flame low. */
  sleeper(x: number, z: number, height: number, heading: number): Wick {
    const wick = this.spawn(x, z, heading);
    wick.lift = wick.plift = height;
    this.perform(wick, 'doze');
    return wick;
  }

  /** Light or put out a trail lantern; going out, it smokes. */
  lantern(id: number, lit: boolean): void {
    const lantern = this.world.lanterns.list[id];
    if (!lantern || lantern.lit === lit) return;
    this.world.setLanternLit(id, lit);
    const y = this.world.map.ground(lantern.x, lantern.z) + 1.75;
    if (!lit) { this.parts.effects?.snuff(lantern.x, y, lantern.z); this.parts.sfx?.playAt('snuff', lantern.x, lantern.z, { volume: 0.6 }); }
    else this.parts.effects?.relight(lantern.x, y, lantern.z);
  }

  // ---- Per frame ----

  /** Move everything on stage; runs after the simulation step, before drawing. */
  update(dt: number): void {
    this.time += dt;
    const world = this.world, keeper = world.keeper;
    if (this.faceTo !== null && keeper.speed < 0.3) {
      keeper.heading = turnToward(keeper.heading, this.faceTo, dt * 5);
      if (Math.abs(angleDelta(keeper.heading, this.faceTo)) < 0.01) this.faceTo = null;
    }
    for (const [wick, motion] of this.motions) {
      if (!wick.puppet) { this.motions.delete(wick); continue; }
      if (wick.state === 'snuffed') { wick.px = wick.x; wick.pz = wick.z; continue; }
      motion(wick, dt, this.time);
    }
    this.stepGloam(dt);
    this.stepGranny(dt);
    if (this.hearthTime < this.hearthLength) {
      this.hearthTime = Math.min(this.hearthLength, this.hearthTime + dt);
      const t = this.hearthTime / this.hearthLength, eased = smoothstep(0, 1, t);
      let kindle = this.hearthFrom + (this.hearthTo - this.hearthFrom) * eased;
      if (this.hearthSputter && t < 1) kindle *= 0.72 + 0.28 * Math.abs(Math.sin(this.time * 23 + Math.sin(this.time * 7) * 3));
      world.setHearthKindle(t >= 1 ? this.hearthTo : Math.min(0.999, kindle));
    }
  }

  private stepGloam(dt: number): void {
    const gloam = this.world.gloam;
    if (!gloam.present) return;
    gloam.px = gloam.x; gloam.pz = gloam.z; gloam.pheading = gloam.heading;
    gloam.rear += (this.gloamRear - gloam.rear) * Math.min(1, dt * 3);
    let speed = 0;
    while (this.gloamPath.length) {
      const [x, z] = this.gloamPath[0];
      const dx = x - gloam.x, dz = z - gloam.z, distance = Math.sqrt(dx * dx + dz * dz);
      if (distance < 0.25) { this.gloamPath.shift(); continue; }
      const step = Math.min(distance, this.gloamSpeed * dt);
      gloam.x += dx / distance * step; gloam.z += dz / distance * step;
      gloam.heading = turnToward(gloam.heading, Math.atan2(dx, dz), dt * 2.5);
      speed = this.gloamSpeed;
      break;
    }
    gloam.speed += (speed - gloam.speed) * Math.min(1, dt * 4);
  }

  /** Granny shuffles along her way, turning to face it. */
  private stepGranny(dt: number): void {
    const granny = this.actors.granny, route = this.grannyRoute;
    while (route.points.length) {
      const [x, z] = route.points[0], dx = x - granny.x, dz = z - granny.z, distance = Math.sqrt(dx * dx + dz * dz);
      if (distance < 0.08) { route.points.shift(); continue; }
      const step = Math.min(distance, route.speed * dt);
      granny.x += dx / distance * step; granny.z += dz / distance * step;
      granny.heading = turnToward(granny.heading, Math.atan2(dx, dz), dt * 4);
      return;
    }
  }

  /** Where Granny's walk ends (a skipped scene lands her there). */
  private landGranny(): void {
    const granny = this.actors.granny, points = this.grannyRoute.points, last = points[points.length - 1];
    if (last) { granny.x = last[0]; granny.z = last[1]; }
    points.length = 0;
  }

  /**
   * A skipped scene lands where it would have ended: the Keeper at the end of their walk (or turned as they were
   * turning), the Gloam at the end of its path, puppets at the end of their walks, Granny at the end of hers and the
   * Hearth's fire at its mark, at once.
   */
  settle(): void {
    this.landGranny();
    const world = this.world, keeper = world.keeper;
    const last = this.path[this.path.length - 1];
    if (last) {
      const before = this.path.length > 1 ? this.path[this.path.length - 2] : [keeper.x, keeper.z] as const;
      const dx = last[0] - before[0], dz = last[1] - before[1];
      keeper.place(last[0], last[1], dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : keeper.heading);
      this.path = [];
    }
    if (this.faceTo !== null) { keeper.heading = this.faceTo; this.faceTo = null; }
    const end = this.gloamPath[this.gloamPath.length - 1], gloam = world.gloam;
    if (end && gloam.present) {
      const before = this.gloamPath.length > 1 ? this.gloamPath[this.gloamPath.length - 2] : [gloam.x, gloam.z] as const;
      const dx = end[0] - before[0], dz = end[1] - before[1];
      gloam.x = gloam.px = end[0]; gloam.z = gloam.pz = end[1];
      if (dx * dx + dz * dz > 1e-6) gloam.heading = gloam.pheading = Math.atan2(dx, dz);
      gloam.speed = 0;
    }
    this.gloamPath = [];
    for (const [wick, motion] of this.motions) if (wick.puppet && wick.state !== 'snuffed') motion.land?.(wick);
    this.world.thornwood.rise = this.world.thornwood.target;
    if (this.hearthTime >= this.hearthLength) return;
    this.hearthTime = this.hearthLength;
    this.world.setHearthKindle(this.hearthTo);
  }

  /** Where the Keeper is drawn this frame (between simulation steps), for shots that ride along. */
  keeperAt(out: { x: number; z: number }): { x: number; z: number } {
    const keeper = this.world.keeper, alpha = this.world.alpha;
    out.x = keeper.px + (keeper.x - keeper.px) * alpha; out.z = keeper.pz + (keeper.z - keeper.pz) * alpha;
    return out;
  }

  /** Leave the stage clean: no puppets, no Gloam, the Keeper's hands free. */
  reset(): void {
    this.clear();
    this.keeperWatch(null);
    this.keeperBox(true);
    this.jackMood('auto');
    this.path = []; this.faceTo = null; this.box = false;
    this.hideGloam();
    this.actors.reset();
    this.grannyRoute.points = [];
    this.hearthTime = this.hearthLength = 0;
    this.world.thornwood.target = 1; this.world.thornwood.rise = 1;
  }
}

/** Stand still, facing `heading`. */
function stand(heading: number): Motion {
  return (wick, dt) => {
    wick.vx = wick.vz = 0; wick.px = wick.x; wick.pz = wick.z;
    wick.heading = turnToward(wick.heading, heading, dt * 4);
  };
}

/** Circle (cx, cz) at `radius`, from `angle`, at `speed` m/s (negative: the other way round), with a dancing bob. */
function circle(cx: number, cz: number, radius: number, angle: number, speed: number): Motion {
  let a = angle;
  return (wick, dt, time) => {
    a += speed / radius * dt;
    const sway = Math.sin(time * 2.1 + wick.seed * 20) * 0.12;
    const x = cx + Math.sin(a) * (radius + sway), z = cz + Math.cos(a) * (radius + sway);
    wick.vx = (x - wick.x) / Math.max(dt, 1e-3); wick.vz = (z - wick.z) / Math.max(dt, 1e-3);
    wick.x = wick.px = x; wick.z = wick.pz = z;
    wick.heading = Math.atan2(wick.vx, wick.vz);
    wick.hop += Math.abs(speed) * dt * 2.6;
  };
}

/** Walk to (x, z) and then stand. */
function walkTo(x: number, z: number, speed: number, heading?: number): Motion {
  const motion: Motion = (wick, dt) => {
    const dx = x - wick.x, dz = z - wick.z, distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < 0.05) {
      wick.vx = wick.vz = 0; wick.px = wick.x; wick.pz = wick.z;
      if (heading !== undefined) wick.heading = turnToward(wick.heading, heading, dt * 4);
      return;
    }
    const step = Math.min(distance, speed * Math.min(1, distance * 1.5) * dt);
    wick.vx = dx / distance * step / Math.max(dt, 1e-3); wick.vz = dz / distance * step / Math.max(dt, 1e-3);
    wick.x = wick.px = wick.x + dx / distance * step; wick.z = wick.pz = wick.z + dz / distance * step;
    wick.heading = turnToward(wick.heading, Math.atan2(dx, dz), dt * 10);
    wick.hop += speed * dt * 2.6;
  };
  motion.land = wick => {
    const dx = x - wick.x, dz = z - wick.z;
    wick.heading = heading ?? (dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : wick.heading);
    wick.x = wick.px = x; wick.z = wick.pz = z; wick.vx = wick.vz = 0;
  };
  return motion;
}
