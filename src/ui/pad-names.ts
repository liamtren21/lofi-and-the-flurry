/** Whose controller it is, for its buttons' names (the standard mapping puts every pad's buttons in the same places). */
export type PadFamily = 'xbox' | 'playstation' | 'nintendo';

/** A controller's buttons by place: the four faces (bottom, right, left, top), shoulders, triggers, and the two small ones. */
export interface PadNames { south: string; east: string; west: string; north: string; lb: string; rb: string; lt: string; rt: string; view: string; menu: string }

/**
 * Each family's names for the same places (Oct 12 2026: the prompts only knew an Xbox pad, and on a PlayStation pad
 * "X" for the roll is its Square, while its Cross, where the player's thumb goes, throws). Nintendo's standard mapping
 * puts B at the bottom and A on the right.
 */
export const PAD_NAMES: Record<PadFamily, PadNames> = {
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'View', menu: 'Menu' },
  playstation: { south: '✕', east: '○', west: '□', north: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', view: 'Create', menu: 'Options' },
  nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', view: '−', menu: '+' },
};
