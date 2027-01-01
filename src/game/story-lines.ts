import type { ControlKind } from '../ui/hud.js';
import type { Prompt } from '../ui/prompts.js';

/**
 * The prologue after the opening cinematic: playable lessons, each with an objective, and three short cutscenes
 * (meeting Pip, the Hearth rekindled, the promise before the first night). Granny's lines are ids in the script
 * (src/story/lines.ts); the objective and the control hint are on screen.
 */
export type StoryBeat = 'find' | 'tune' | 'friend' | 'lead' | 'throw' | 'home' | 'kindle' | 'gather' | 'promise';

interface StoryStep {
  /** Granny's line when the beat starts. */
  voice: string;
  /** What to do, on screen (playable beats only). */
  objective?: string;
  /** A nudge spoken when the lesson stalls. */
  nudge?: string;
  /** Plays as a cutscene instead of being played. */
  cutscene?: boolean;
}

export const STORY: Record<StoryBeat, StoryStep> = {
  find: { voice: 'tut.find', objective: 'Find Pip', nudge: 'tut.find.nudge' },
  tune: { voice: 'tut.tune', objective: 'Play the globe until Pip joins you', nudge: 'tut.tune.nudge' },
  friend: { voice: 'tut.friend', cutscene: true },
  lead: { voice: 'tut.lead', objective: 'Lead Pip to the small gift' },
  throw: { voice: 'tut.throw', objective: 'Throw Pip at the gift', nudge: 'tut.throw.miss' },
  home: { voice: 'tut.home', objective: 'Follow Pip and the gift back to the tree' },
  kindle: { voice: 'tut.kindle', cutscene: true },
  gather: { voice: 'tut.gather', objective: 'Play the tune to gather all three Kottar' },
  promise: { voice: 'tut.promise', cutscene: true },
};

/** The playable lessons, in order, for the step counter. */
export const LESSONS: readonly StoryBeat[] = ['find', 'tune', 'lead', 'throw', 'home', 'gather'];

/**
 * A lesson's word of help under its objective. The keys themselves are in the prompt in the middle of the view
 * (`storyPrompt`), so this only says what the keys cannot: on touch, where things are on the screen, and for the
 * mouse's throw, that it lands where it points (keys and pads aim by themselves).
 */
export function storyHint(beat: StoryBeat, kind: ControlKind): string {
  if (beat === 'throw' && kind === 'mouse') return 'Point at the gift itself.';
  if (kind !== 'touch') return '';
  if (beat === 'tune' || beat === 'gather') return 'The snow globe button is at the bottom right.';
  if (beat === 'throw') return 'Tap on the gift itself.';
  return 'Drag on the left of the screen to walk.';
}

/**
 * Each lesson's press, for the prompt in the middle of the view (the keys spelled for the way the player plays): what
 * to press and why, and under it a second press or a word of help.
 */
export function storyPrompt(beat: StoryBeat): Prompt | null {
  switch (beat) {
    case 'find': return { main: { action: 'walk', text: 'to walk' }, extra: { action: 'look', text: 'to look around' } };
    case 'tune': return { main: { action: 'call', hold: true, text: 'to play the snow globe' }, extra: { text: 'Keep holding until Pip joins you' } };
    case 'lead': return { main: { action: 'walk', text: 'to lead Pip to the gift' }, extra: { text: 'Kottar that hear the tune follow you' } };
    // (Keys and pads aim by themselves, so the press is the throw; the mouse's and a finger's "where" is the hint.)
    case 'throw': return { main: { action: 'throw', text: 'to throw Pip at the gift' }, extra: { action: 'call', hold: true, text: 'to call Pip back if you miss' } };
    case 'home': return { main: { action: 'walk', text: 'to follow Pip and the gift to the tree' } };
    case 'gather': return { main: { action: 'call', hold: true, text: 'to gather all three Kottar' }, extra: { text: 'Keep holding until they all join you' } };
    default: return null;
  }
}
