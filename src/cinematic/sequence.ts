import { copyPose, easeInOut, mixPose, pose, type Pose, type Shot } from './shot.js';

/** Something that happens at a time in a sequence: once, or over a span. */
interface Cue {
  /** Seconds from the start of the sequence. */
  at: number;
  /** Seconds it lasts; 0 for an instant. */
  length?: number;
  start?: () => void;
  /** Every frame while it runs: progress 0..1 and seconds into it. */
  tick?: (u: number, seconds: number) => void;
  /**
   * Once at its end. A skipped sequence still runs every start, final tick and end in order, so whatever state a cue
   * leaves behind (actors placed, lights lit) is always reached.
   */
  end?: () => void;
}

interface CameraCut { at: number; length: number; shot: Shot; blend: number }

/**
 * A scripted run of cues and camera shots on its own clock. It only moves when updated, so pausing the game pauses
 * it, and skipping lands every cue's end state.
 */
export class Sequence {
  time = 0;
  /** What it is (for reviews: `output/tools/shot-audit.js`). */
  name = '';
  /** True while `skip` lands every cue: cues leave out what only shows or sounds in the moment. */
  skipping = false;
  readonly camera: Pose = pose([0, 0, 0], [0, 0, -1]);
  private readonly cues: Cue[] = [];
  private readonly cuts: CameraCut[] = [];
  private readonly started = new Set<Cue>();
  private readonly ended = new Set<Cue>();
  private readonly broken = new Set<CameraCut>();
  private readonly from: Pose = pose([0, 0, 0], [0, 0, -1]);
  private readonly next: Pose = pose([0, 0, 0], [0, 0, -1]);
  private readonly hooks: ((dt: number) => void)[] = [];
  private lastCut: CameraCut | null = null;
  private hasCamera = false;
  private length = 0;

  /** Add a cue; returns the time it ends, for chaining. */
  cue(cue: Cue): number {
    this.cues.push(cue);
    const end = cue.at + (cue.length ?? 0);
    this.length = Math.max(this.length, end);
    return end;
  }

  /**
   * Camera shot from `at` for `length` seconds. `blend` > 0 eases from wherever the lens was into the shot over that
   * many seconds instead of cutting.
   */
  shot(at: number, length: number, shot: Shot, blend = 0): number {
    this.cuts.push({ at, length, shot, blend });
    this.cuts.sort((a, b) => a.at - b.at);
    this.length = Math.max(this.length, at + length);
    return at + length;
  }

  /** Run every frame the sequence plays (not when skipped): fades, grades, anything continuous. */
  each(hook: (dt: number) => void): void { this.hooks.push(hook); }

  get duration(): number { return this.length; }
  get done(): boolean { return this.time >= this.length && this.ended.size === this.cues.length; }
  /** True once any camera shot has produced a frame. */
  get framing(): boolean { return this.hasCamera; }

  /** Optional media barrier. Skip still visits all cue ends immediately. */
  limitTime?: (next:number,dt:number)=>number;
  update(dt: number, frameNow = true): void {
    this.time = this.limitTime?.(this.time+dt,dt) ?? this.time+dt;
    for (const cue of this.cues) this.run(cue, false);
    for (const hook of this.hooks) hook(dt);
    if (frameNow) this.frame();
  }

  /** Land at the end at once: every cue starts, finishes and ends in time order. */
  skip(): void {
    this.time = Math.max(this.time, this.length);
    this.skipping = true;
    try {
      // Always the earliest cue not yet ended (the first added on a tie), looked for again after each: a cue that makes
      // more cues as it starts has them land in time order, before the later cues (a scene's last reset among them).
      for (let guard = 0; guard < 100000 && this.ended.size < this.cues.length; guard++) {
        let next: Cue | null = null;
        for (const cue of this.cues) if (!this.ended.has(cue) && (!next || cue.at < next.at)) next = cue;
        if (!next) break;
        this.run(next, true);
        this.time = Math.max(this.time, this.length);
      }
    } finally { this.skipping = false; }
    this.frame();
  }

  /**
   * Run one cue. A cue that throws is reported and counted as finished, so one broken script line can neither wedge
   * the game loop nor stop a skip from landing every other cue.
   */
  private run(cue: Cue, force: boolean): void {
    if (this.ended.has(cue)) return;
    if (!force && this.time < cue.at) return;
    try {
      if (!this.started.has(cue)) { this.started.add(cue); cue.start?.(); }
      const length = cue.length ?? 0, into = this.time - cue.at;
      if (force || into >= length) {
        cue.tick?.(1, length);
        this.ended.add(cue);
        cue.end?.();
        return;
      }
      cue.tick?.(length > 0 ? into / length : 1, into);
    } catch (error) {
      console.error(`Kottar: the cutscene cue at ${cue.at.toFixed(2)} s failed.`, error);
      this.started.add(cue); this.ended.add(cue);
    }
  }

  frame(): void {
    let active: CameraCut | null = null;
    for (const cut of this.cuts) if (this.time >= cut.at) active = cut;
    if (!active) return;
    if (this.broken.has(active)) return;
    const into = Math.min(this.time - active.at, active.length);
    try { active.shot(this.next, active.length > 0 ? into / active.length : 1, into); } catch (error) {
      // A shot that throws leaves the lens where it was (reported once) instead of wedging every frame.
      this.broken.add(active);
      console.error(`Kottar: the camera shot at ${active.at.toFixed(2)} s failed.`, error);
      return;
    }
    // `from` holds the lens as it was when this shot began, so a blend eases across instead of cutting.
    if (this.lastCut !== active) copyPose(this.from, this.camera);
    if (active.blend > 0 && into < active.blend && this.hasCamera) mixPose(this.camera, this.from, this.next, easeInOut(into / active.blend));
    else copyPose(this.camera, this.next);
    this.lastCut = active;
    this.hasCamera = true;
  }
}
