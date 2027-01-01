import { PAD_NAMES, type PadFamily } from './pad-names.js';
import type { ControlKind } from './hud.js';

/*
 * The game's controls as the player is shown them: one table (the bindings themselves are `crew-input.ts`'s), which
 * the pause's and the how-to's CONTROLS pages list (`controlRows`; Oct 14 2026 review: they were written out twice and
 * had drifted; a controller's how-to had no way to end the hour).
 */
/** One way to do an action: keys to press (as key tags, together), `hold` when they are held, and words around them. */
export interface Way { keys?: readonly string[]; hold?: boolean; words?: string }
/** The way the player plays: keyboard and mouse, a gamepad (its right stick aims the throw), or touch. */
export type Scheme = 'desktop' | 'pad' | 'touch';
/** The scheme for the way the player last played (the HUD's control kind: keys and mouse alike are the desktop's). */
export const schemeOf = (kind: ControlKind): Scheme => kind === 'touch' ? 'touch' : kind === 'pad' ? 'pad' : 'desktop';

/** An action and its ways, the first the one to learn. */
export type ControlRow = readonly [string, readonly Way[]];

/**
 * The controls, for the way the player is playing (the bindings in `crew-input.ts`): each action and its ways, the
 * first the one to learn. Keyboard and mouse, or touch; a gamepad's are named for its family (`padControls`).
 */
const CONTROLS: Record<Exclude<Scheme, 'pad'>, readonly ControlRow[]> = {
  desktop: [
    ['Walk', [{ keys: ['W', 'A', 'S', 'D'] }, { keys: ['↑', '←', '↓', '→'] }]],
    ['Use marker / untie', [{ keys: ['E'], words: 'near the marker' }]],
    ['Send a Mini', [{ keys: ['Click'], words: 'hold for a snowball' }, { keys: ['J'] }, { keys: ['Enter'] }]],
    ['Call · hold any tune', [{ keys: ['Space'], hold: true }, { keys: ['K'], hold: true }]],
    ['Glide out of the way', [{ keys: ['Shift'] }, { keys: ['L'] }]],
    // (Alt and a drag is the trackpad's way: it has no right button to hold.)
    ['Turn the view', [{ keys: ['Right mouse'], hold: true, words: 'and drag' }, { keys: ['Alt'], hold: true, words: 'and drag' }, { keys: ['[', ']'] }]],
    ['Rush · 3 Minis nearby', [{ keys: ['R'] }]],
    ['Reset to call', [{ keys: ['H'] }]],
    ['Next tune', [{ keys: ['T'] }]],
    ['Ember · pin and filter', [{ keys: ['1'] }]],
    ['Moss · lever, net and brake', [{ keys: ['2'] }]],
    ['Frost · freeze the inlet', [{ keys: ['3'] }]],
    ['Spark · power and isolation', [{ keys: ['4'] }]],
    ['Awaken team · 100%', [{keys:['Q']}]],
    ['All Minis', [{ keys: ['0'] }]],
    ['Recenter', [{ keys: ['C'] }]],
    ['Zoom', [{ keys: ['Scroll'] }, { keys: ['Z', 'X'] }, { keys: ['-', '='] }]],
    ['Pause', [{ keys: ['Esc'] }, { keys: ['P'] }]],
  ],
  touch: [
    ['Awaken', [{words:'Tap the full team gauge'}]],
    ['Choose role / all', [{words:'Tap a Mini / tap again'}]],
    ['Change tune / call', [{words:'Tap the song / Home'}]],
    ['Rush', [{words:'Tap Rush'}]],
    ['Walk', [{ words: 'Drag on the left of the screen' }]],
    ['Turn the view', [{ words: 'Swipe on the right' }]],
    ['Use marker / untie', [{ words: 'Tap the marked spot nearby' }]],
    ['Send a Mini', [{ words: 'Tap where it should land' }]],
    ['Call · hold any tune', [{ words: 'Hold the kalimba' }]],
    ['Glide out of the way', [{ words: 'Tap the glide button' }]],
    ['Zoom', [{ words: 'Pinch with two fingers' }]],
  ],
};

/** A controller's list, by its family's names (`pad-names.ts`); its right stick aims, and with it centred throws find a target. */
function padControls(family: PadFamily): readonly ControlRow[] {
  const n = PAD_NAMES[family];
  return [
    ['Walk', [{ keys: ['Left stick'] }]],
    ['Aim (or let it find a target)', [{ keys: ['Right stick'] }]],
    ['Use marker / untie', [{ keys: ['L3'] }]],
    ['Send a Mini', [{ keys: [n.south] }, { keys: [n.rt] }]],
    ['Call · hold any tune', [{ keys: [n.lt], hold: true }, { keys: [n.east], hold: true }]],
    ['Glide out of the way', [{ keys: [n.west] }]],
    ['Turn the view', [{ keys: [n.lb, n.rb] }, { keys: ['D-pad ←', 'D-pad →'] }]],
    ['Awaken team · 100%', [{keys:[n.north]}]],
    ['Cycle Minis / tunes', [{keys:[n.north,'D-pad ← / →']}]],
    ['Rush', [{keys:[n.north,'D-pad ↓']}]],
    ['Reset to call', [{keys:[n.north,'R3']}]],
    ['Recenter', [{ keys: ['R3'] }]],
    ['Zoom', [{ keys: ['D-pad ↑', 'D-pad ↓'] }]],
    ['Pause', [{ keys: [n.menu] }]],
  ];
}

/** The controls for `scheme` (a controller's named for its family). */
export function controlsFor(scheme: Scheme, family: PadFamily): readonly ControlRow[] {
  return scheme === 'pad' ? padControls(family) : CONTROLS[scheme];
}

/**
 * The controls as a list (the pause's CONTROLS page and the how-to's), a row each: what it does on one side, its ways
 * on the other ("hold Space or hold K"), keys as engraved tags (`.cc-controls` in `theme.css`).
 */
export function controlRows(scheme: Scheme, family: PadFamily): HTMLElement[] {
  const word = (text: string, className = 'cc-controls-word'): HTMLElement => {
    const element = document.createElement('span'); element.className = className; element.textContent = text; return element;
  };
  return controlsFor(scheme, family).map(([action, ways]) => {
    const row = document.createElement('li'), what = document.createElement('span'), how = document.createElement('span');
    what.className = 'cc-controls-what'; what.textContent = action;
    how.className = 'cc-controls-how';
    ways.forEach((way, index) => {
      if (index) how.appendChild(word('or', 'cc-controls-or'));
      if (way.hold) how.appendChild(word('hold'));
      for (const key of way.keys ?? []) { const tag = document.createElement('kbd'); tag.textContent = key; how.appendChild(tag); }
      if (way.words) how.appendChild(word(way.words));
    });
    row.append(what, how);
    return row;
  });
}