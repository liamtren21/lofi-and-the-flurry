import type { ControlKind } from './hud.js';
import { PAD_NAMES, type PadFamily } from './pad-names.js';

/**
 * What to press, in the middle of the view (Oct 11 2026, Ricardo: show "the proper relevant control to click/press to do
 * what's needed ... more centered in the view", and the end of the hour "should be centered ... we can miss that button
 * press guidance"). One prompt shows at a time, the most urgent (`PROMPT_ORDER`); each names its action, and the HUD
 * spells it for the way the player plays (`BINDINGS`).
 */
export type PromptAction = 'walk' | 'look' | 'call' | 'throw' | 'roll' | 'endHour';

/** One line: the action's keys (optional), held or pressed, and the words after them; `arrow` points the way (degrees, 0 up). */
export interface PromptLine { action?: PromptAction; hold?: boolean; text: string; arrow?: number }

/**
 * A prompt: its main line, an optional smaller line under it, whether tapping it does the action (End hour on touch),
 * and whether it is urgent (a blow about to land: it pulses).
 */
export interface Prompt { main: PromptLine; extra?: PromptLine | null; tap?: boolean; urgent?: boolean }

/** Who asks, most urgent first: a lesson, a blow to dodge (`DodgeCoach`), a Wick to win back, the hour's end, a puzzle. */
export const PROMPT_ORDER = ['lesson', 'danger', 'rescue', 'end', 'puzzle'] as const;
export type PromptSlot = typeof PROMPT_ORDER[number];

/** A key, a mouse button, a pad button or stick, or something on the touch screen. */
export interface Glyph { label: string; kind: 'key' | 'mouse' | 'pad' | 'stick' | 'touch' }

const key = (...labels: string[]): Glyph[] => labels.map(label => ({ label, kind: 'key' }));
const BINDINGS: Record<Exclude<ControlKind, 'pad'>, Record<PromptAction, Glyph[]>> = {
  mouse: { walk: key('W', 'A', 'S', 'D'), look: [{ label: 'Right mouse', kind: 'mouse' }], call: key('Space'), throw: [{ label: 'Click', kind: 'mouse' }], roll: key('Shift'), endHour: key('F') },
  keys: { walk: key('W', 'A', 'S', 'D'), look: key('Q', 'E'), call: key('Space'), throw: key('J'), roll: key('Shift'), endHour: key('F') },
  touch: { walk: [{ label: 'Drag left side', kind: 'touch' }], look: [{ label: 'Swipe right side', kind: 'touch' }], call: [{ label: 'Kalimba', kind: 'touch' }],
    throw: [{ label: 'Tap', kind: 'touch' }], roll: [{ label: 'Roll', kind: 'touch' }], endHour: [{ label: 'Tap here', kind: 'touch' }] },
};
/** A controller's, by its family's names (the throw on the bottom face, where the thumb rests; the call on a trigger). */
const PAD_BINDINGS: Record<PadFamily, Record<PromptAction, Glyph[]>> = Object.fromEntries(Object.entries(PAD_NAMES).map(([family, n]) => {
  const pad = (...labels: string[]): Glyph[] => labels.map(label => ({ label, kind: 'pad' }));
  return [family, { walk: [{ label: 'L', kind: 'stick' }], look: pad(n.lb, n.rb), call: pad(n.lt), throw: pad(n.south), roll: pad(n.west), endHour: pad(n.view) }];
})) as Record<PadFamily, Record<PromptAction, Glyph[]>>;

/** The glyphs for `action` the way the player plays (a controller by its family). */
export function glyphs(action: PromptAction, kind: ControlKind, family: PadFamily = 'xbox'): readonly Glyph[] {
  return kind === 'pad' ? PAD_BINDINGS[family][action] : BINDINGS[kind][action];
}

/** A short key for a prompt as shown (the HUD redraws it only when this changes). */
export function promptKey(prompt: Prompt | null, kind: ControlKind, family: PadFamily = 'xbox'): string {
  if (!prompt) return '';
  const line = (l: PromptLine | null | undefined): string => l ? `${l.action ?? ''}|${l.hold ? 1 : 0}|${l.text}|${Math.round((l.arrow ?? 999) / 5)}` : '';
  return `${kind}${kind === 'pad' ? family : ''}#${line(prompt.main)}#${line(prompt.extra)}#${prompt.tap ? 1 : 0}${prompt.urgent ? 1 : 0}`;
}
