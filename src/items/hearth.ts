import { CREW, HEARTH } from '../config.js';

/** Old Jack's face in a cutscene ('auto' lets the night decide from how awake he is and what just happened). */
export type JackMood = 'auto' | 'asleep' | 'drowsy' | 'content' | 'happy' | 'surprised' | 'sad' | 'worried' | 'peek';

/**
 * Old Jack, the home base: takes in delivered pumpkins and hatches new Wicks from them, one at a time, out of his grin.
 * Wicks beyond the field limit wait inside until there is room. Without his Heart Lantern he is only half awake: each
 * ward lantern lit opens his eyes a little more, and only the Heart Lantern brought home wakes him fully.
 *
 * (Names: the code still calls him the Hearth, as saves, probes and the score service do; the story calls him Old Jack.
 * Likewise the beacon is the Hallow-fire, and a night is one of the night's five hours.)
 */
export class Hearth {
  /** Wicks still to hatch from delivered pumpkins. */
  pending = 0;
  /** Wicks resting inside (beyond the field limit, or kept safe overnight). */
  stored = 0;
  /** At dusk the night's crew pours out of the mouth and runs to the Keeper. */
  pouring = 0;
  /** Seconds until the next Wick hops out. */
  private timer = 0;
  /** 0..1, kicked up by each delivery and each hatch; the view makes the face blaze with it. */
  glow = 0;
  /**
   * How alight the Hearth is: 1 burning (every night), 0 cold, with only embers deep inside. The prologue opens on a
   * cold Hearth and the first pumpkin brought home rekindles it.
   */
  kindle = 1;
  /**
   * How awake Old Jack is (his eyelids and cheeks; presentation only, unlike `kindle`, which moves his light): about
   * 0.15 asleep after the theft, 0.4 once fed, a step more per ward lantern, 1 with the Heart Lantern home.
   */
  awake = 0.4;
  /** Seconds since he last swallowed a pumpkin (the gulp), and since he last spat out a new Wick. */
  gulp = 9;
  spat = 9;
  /** A cutscene's mood for his face, and a point for his eyes to follow (null: his own choice). Presentation only. */
  mood: JackMood = 'auto';
  look: { x: number; z: number } | null = null;

  constructor(readonly x: number, readonly z: number) {}

  /** A pumpkin went in: queue its Wicks, to come out once he has chewed it (`HEARTH.chew`). */
  receive(value: number): void {
    this.pending += value;
    this.gulp = 0;
    this.timer = Math.max(this.timer, HEARTH.chew.seconds);
    this.glow = 1;
  }

  /**
   * Advance; calls `hatch` for each Wick that should appear now (`follow`: run straight to the Keeper).
   * `fieldCount` is how many are already out.
   */
  step(dt: number, fieldCount: number, hatch: (follow: boolean) => void): void {
    this.gulp += dt; this.spat += dt;
    this.glow = Math.max(0, this.glow - dt * 0.8);
    this.timer -= dt;
    if (this.timer > 0) return;
    if (this.pouring > 0 && fieldCount < CREW.fieldLimit) {
      this.pouring--;
      hatch(true); this.glow = Math.max(this.glow, 0.5); this.spat = 0;
      this.timer = 0.16;
    } else if (this.pending > 0) {
      this.pending--;
      if (fieldCount < CREW.fieldLimit) { hatch(false); this.glow = Math.max(this.glow, 0.6); this.spat = 0; } else this.stored++;
      this.timer = 0.22;
    } else if (this.stored > 0 && fieldCount < CREW.fieldLimit) {
      this.stored--;
      hatch(false); this.spat = 0;
      this.timer = 0.3;
    }
  }

  /** Half awake, and a step more for each ward lantern burning; the Heart Lantern home wakes him fully. */
  wake(wards: number, heart = false): void { this.awake = heart ? 1 : Math.min(0.9, 0.4 + wards * 0.15); }

  /** Everything the Hearth still owes the field: queued hatches and Wicks resting inside. */
  get waiting(): number { return this.pending + this.stored + this.pouring; }
}
