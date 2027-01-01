import type { Prompt } from '../ui/prompts.js';

/**
 * Teaching the roll (Oct 11 2026, Ricardo: "we still need a tutorial for when we should roll/dodge with a tutorial like
 * controls overlay"). While a blow is coming at the little Keeper (`menace`: the Gloam's charge and pounce, the
 * Snuffer's sleeve, arm, slam, swoop and hush, a spiderling's pounce), the middle of the view shows the roll's keys:
 * from `warn` seconds before it lands, and urgent from `now`. The very first time, time slows at `slow` until they
 * roll (or the blow lands). Rolled clear of `learn` blows, it is learned (`NightGuide.knows('roll')`) and stops.
 */
export const COACH = { warn: 1.5, now: 0.55, slow: 0.3, learn: 2 } as const;

const WARN: Prompt = { main: { action: 'roll', text: 'Roll out of its way' } };
const NOW: Prompt = { main: { action: 'roll', text: 'Roll now!' }, urgent: true };

export class DodgeCoach {
  /** Slowed time for this blow already (once ever, then never again this run). */
  private slowed = false;
  private slowing = false;

  /** The prompt for a blow `menace` seconds away (null: none), and whether to hold time slow this frame. */
  update(menace: number, rolling: boolean, learned: boolean): { prompt: Prompt | null; slow: boolean } {
    // (Rolled, or the blow has passed: the slow moment is spent for good.)
    if (learned || rolling || !(menace < COACH.warn)) { if (this.slowing) { this.slowing = false; this.slowed = true; } return QUIET; }
    const now = menace < COACH.now;
    if (now && !this.slowed) this.slowing = true;
    return now ? (this.slowing ? NOW_SLOW : NOW_LESSON) : WARN_LESSON;
  }
}

const QUIET = { prompt: null, slow: false } as const;
const WARN_LESSON = { prompt: WARN, slow: false } as const;
const NOW_LESSON = { prompt: NOW, slow: false } as const;
const NOW_SLOW = { prompt: NOW, slow: true } as const;
