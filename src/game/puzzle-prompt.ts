import { PUZZLE } from '../config.js';
import type { Puzzle } from '../items/puzzles.js';
import type { Prompt } from '../ui/prompts.js';

/**
 * What a sealed lane puzzle near the Keeper wants, as the quietest middle prompt (`puzzle`): ring the bell stones with
 * the tune, fewest notches first; throw Wicks onto the plate; throw Wicks at the millstone to roll it. Short, the count
 * under it (Oct 11 2026, Ricardo: "Less is more"). Built again only when what it says changes.
 */
export class PuzzlePrompt {
  private key = '';
  private prompt: Prompt | null = null;

  for(puzzle: Puzzle | null): Prompt | null {
    if (!puzzle) { this.key = ''; return this.prompt = null; }
    const plan = puzzle.plan, load = puzzle.load;
    const count = plan.kind === 'chimes' ? puzzle.rung : plan.kind === 'plate' ? puzzle.weight : load?.carriers ?? 0;
    const key = `${plan.id}:${count}:${load?.locked ? 1 : 0}`;
    if (key === this.key) return this.prompt;
    this.key = key;
    if (plan.kind === 'chimes') this.prompt = { main: { action: 'call', hold: true, text: 'at each bell stone' }, extra: { text: `Fewest notches first · ${count}/${plan.order.length}` } };
    else if (plan.kind === 'plate') this.prompt = { main: { action: 'throw', text: 'Kottar onto the plate' }, extra: { text: `${count}/${PUZZLE.plate.need}` } };
    else this.prompt = load?.locked ? null : { main: { action: 'throw', text: 'Kottar at the millstone' }, extra: { text: `${count}/${PUZZLE.stone.required} pushing` } };
    return this.prompt;
  }
}
