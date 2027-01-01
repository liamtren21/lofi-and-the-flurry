import { CREW } from '../config.js';
import { HOURS } from '../story/hours.js';
import { Durable } from '../util/store.js';

/**
 * The campaign: five rounds, the five hours of Halloween night (7 PM to midnight; src/story/hours.ts). Bringing the Heart
 * Lantern home in the last one is the win; play then goes on for a bigger procession. The score service counts rounds as
 * "nights" (night 1 starts with 8 Wicks, victory only from round 5): keep both in step.
 */

export interface Progress {
  /** The night to play next (1-based). */
  night: number;
  /** Wicks waiting at the Hearth for that night. */
  crew: number;
  /** Best ever: most nights survived and the biggest crew. */
  bestNights: number;
  bestCrew: number;
  /** Best ever: the Heart Lantern has come home at least once (the title says so). */
  won: boolean;
  /** This run has brought the Heart Lantern home: the Hallow-fire burns and Old Jack is wide awake from the first hour on. */
  runWon: boolean;
  /** Lanterns lit so far this run (they burn every night after). */
  lanterns: number[];
  /** Thorns burned during completed nights (the harvest rings, and the Thornwood's gates that open the lanes). */
  brambles: number[];
  /** The teacup has been pushed down to the river and launched: it is the ferry to the Hollow from then on. */
  teacup: boolean;
  parcel: boolean;
  /** Granny has been found in the Well House: her voice is close now, not crackling out of the box. */
  found: boolean;
  /** The Gloam has stepped out of the dark to meet the Keeper this run (its first-meeting cutscene plays once a run). */
  metGloam: boolean;
  /** The Gloam was beaten at the Old Well this run: it and its brood are gone for good (`GloamBattle`). */
  gloamBeaten: boolean;
  /** The voice that only sounds like Granny has called this run (`MimicScare`: once a run). */
  mimicked: boolean;
  /** A spiderling has walked across the lens this run (`LensSpider`: once a run, as the brood first comes near). */
  lensSpider: boolean;
  /** This run in numbers, for the recap at dawn. */
  run: RunTally;
}

/** Every hour played this run counts, those played again too (Oct 12 2026: the ending's recap). */
export interface RunTally {
  rescued: number;
  /** Hours played again: missed by the bell, or every flame out. */
  tries: number;
  hatched: number;
  pumpkins: number;
  /** Wicks the dark or a foe took for good (a blow's too: the crew is the Keeper's life). */
  lost: number;
  /** Time spent in the hours themselves (cutscenes in them too; not the title or the reports). */
  seconds: number;
}

const freshTally = (): RunTally => ({ rescued: 0, tries: 0, hatched: 0, pumpkins: 0, lost: 0, seconds: 0 });

/** The run as last saved (kept in memory too: with no usable storage the title would start it over). */
const store = new Durable<Progress>('lofi-valley-progress-v1');

const fresh = (best?: Pick<Progress, 'bestNights' | 'bestCrew' | 'won'>): Progress => ({
  night: 1, crew: CREW.startingCount,
  bestNights: best?.bestNights ?? 0, bestCrew: best?.bestCrew ?? 0, won: best?.won ?? false, runWon: false, lanterns: [], brambles: [], teacup: false, parcel:false, found: false, metGloam: false, gloamBeaten: false,
  mimicked: false, lensSpider: false, run: freshTally(),
});

const copy = (progress: Progress): Progress => ({ ...progress, lanterns: [...progress.lanterns], brambles: [...progress.brambles], run: { ...progress.run } });

/** Saved between visits in this browser; storage that throws (private mode) means the run lives for this visit only. */
export function loadProgress(): Progress {
  const kept = store.load(parseProgress);
  return kept ? copy(kept) : fresh();
}

/** A stored run, every field checked (saves from before a field start it at its default). */
function parseProgress(value: unknown): Progress {
  // (Not an object, e.g. `null`: reading it throws, and the store falls back to this visit's run.)
  const data = value as Partial<Progress>;
  const number = (value: unknown, fallback: number, min = 0, max = 100000): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
  const night = number(data.night, 1, 1, 999);
  return {
    night, crew: number(data.crew, CREW.startingCount, 0, 9999),
    bestNights: number(data.bestNights, 0), bestCrew: number(data.bestCrew, 0), won: data.won === true,
    // Saves from before the split: a win with play carrying on past the last hour belongs to the run that won.
    runWon: data.runWon === true || (data.won === true && night > HOURS),
    brambles: Array.isArray(data.brambles) ? [...new Set(data.brambles.filter((id): id is number => Number.isInteger(id) && id >= 0 && id < 16))] : [],
    lanterns: Array.isArray(data.lanterns) ? [...new Set(data.lanterns.filter((id): id is number => Number.isInteger(id) && id >= 0 && id < 64))] : [],
    teacup: data.teacup === true,
    parcel: night>=5 || (night===4 && data.parcel===true),
    found: data.found === true,
    // Saves from before the meeting: a run already past the second hour has met it.
    metGloam: data.metGloam === true || night > 2,
    // (Saves from before its fight: a run where Granny was already found beat it on the way.)
    gloamBeaten: data.gloamBeaten === true || (data.found === true && night > 3),
    // (Saves from before the mimic: a run past its hours has missed it.)
    mimicked: data.mimicked === true || night > 3,
    // (Not taken as seen for a save past its first hours any more: it comes once later on, out in the woods. Oct 14 2026.)
    lensSpider: data.lensSpider === true,
    run: tally(data.run, number),
  };
}

/** A saved tally, each count checked (saves from before it start at zero). */
function tally(value: unknown, number: (value: unknown, fallback: number) => number): RunTally {
  const data = (value && typeof value === 'object' ? value : {}) as Partial<RunTally>;
  return { rescued: number(data.rescued, 0), tries: number(data.tries, 0), hatched: number(data.hatched, 0), pumpkins: number(data.pumpkins, 0), lost: number(data.lost, 0),
    seconds: number(data.seconds, 0) };
}

export function saveProgress(progress: Progress): void { store.save(copy(progress)); }

/** A new run that keeps the records. */
export function restartProgress(previous: Progress): Progress { return fresh(previous); }

/** True when a saved run is worth offering to continue. */
export function canContinue(progress: Progress): boolean {
  return progress.crew > 0 && (progress.night > 1 || progress.lanterns.length > 0 || progress.brambles.length > 0);
}

/** v2: The Stolen Light. Players who saw the first story see the new opening once. */
const STORY_KEY = 'lofi-valley-story-v1';
export function hasSeenStory(): boolean {
  try { return globalThis.localStorage?.getItem(STORY_KEY) === 'complete'; } catch { return false; }
}
export function rememberStory(): void {
  try { globalThis.localStorage?.setItem(STORY_KEY, 'complete'); } catch { /* The current visit still remembers. */ }
}
