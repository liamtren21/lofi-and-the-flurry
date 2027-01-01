import type { Narrator } from './narrator.js';

/** What the thief answers from the woods: each a line or a pool of them (`snuffer.far.*` in lines.ts). */
export type FarBeat = 'ward' | 'gate' | 'fed' | 'found';
const LINE: Record<FarBeat | 'idle' | 'bell', string> = {
  ward: 'snuffer.far.ward', gate: 'snuffer.far.gate', fed: 'snuffer.far.fed', found: 'snuffer.far.found',
  idle: 'snuffer.far.idle', bell: 'snuffer.far.bell',
};

export const FAR = {
  /** Calls an hour at most, hours 1 to 5 (the bell's verse is not counted: it is said in Granny's place). */
  perHour: [1, 2, 2, 2, 1],
  /**
   * Seconds of free play after a beat before it answers (`delay`, a breath after Granny's own word on it: a retort),
   * after the reunion (`found`, left to ring), and how long it then waits for a quiet moment before letting it go.
   */
  delay: [7, 12], found: 18, window: 30,
  /** Quiet kept (seconds) before it answers a beat, and before it takes an idle joke's place. */
  quiet: 4, idleQuiet: 30,
  /** From this hour on it takes Granny's idle joke this share of the time, and the bell's verse once a run. */
  idleFrom: 2, idleShare: 0.5, bellFrom: 3,
} as const;

/**
 * The Snuffer calling out of the woods while the hours go on (Oct 13 2026, Ricardo: "creepy/witty voices from the
 * snuffer during other hours while we're making progress? so it's not just granny until we get to the snuffer… so they
 * sound as if they come from a distance"): after a ward lantern catches, a gate burns, a pumpkin goes home or Granny is
 * found, a retort a little after her own word (`owe`); now and then the idle joke instead of hers (`idle`); and once a
 * run, from nine o'clock, the bell's verse (`bell`). Each line once a session, a few an hour, never over another line,
 * only in free play (the Director decides that), never once it is in the Hollow or beaten, and only with a recording:
 * the voiced villain never speaks in subtitles alone. Its voice is the `afar` channel (`src/audio/voice.ts`).
 */
export class FarTaunts {
  private readonly said = new Set<string>();
  private owed: { beat: FarBeat; wait: number; left: number } | null = null;
  private night = 1;
  private spent = 0;

  constructor(private readonly narrator: Narrator) {}

  /** A new hour: what was owed is let go. */
  begin(night: number): void { this.night = night; this.spent = 0; this.owed = null; }

  /** Something it would answer happened; it speaks once the moment comes (the reunion's answer is never displaced). */
  owe(beat: FarBeat): void {
    if (this.owed?.beat === 'found' || !this.line(LINE[beat])) return;
    const [least, most] = FAR.delay;
    this.owed = { beat, wait: beat === 'found' ? FAR.found : least + Math.random() * (most - least), left: FAR.window };
  }

  /** Free play's time passing (`free` false holds what is owed: flights, scenes, fights, the mimic). */
  update(dt: number, free: boolean): void {
    const owed = this.owed;
    if (!owed || !free) return;
    if ((owed.wait -= dt) > 0) return;
    if ((owed.left -= dt) < 0) { this.owed = null; return; }
    if (this.narrator.speaking || this.narrator.quietFor < FAR.quiet || !this.allowed) return;
    const id = this.line(LINE[owed.beat]);
    if (!id) { this.owed = null; return; }
    if (this.speak(id, 'story')) this.owed = null;
  }

  /** In Granny's idle joke's place (from `idleFrom`, a share of the time): true when it spoke. */
  idle(): boolean {
    if (this.night < FAR.idleFrom || Math.random() >= FAR.idleShare || !this.allowed || this.narrator.quietFor < FAR.idleQuiet) return false;
    const id = this.line(LINE.idle);
    return !!id && this.speak(id, 'chatter');
  }

  /** The bell's verse in its own voice, once a run from `bellFrom`: the line to say instead of Granny's, or null. */
  bell(): string | null {
    return this.night >= FAR.bellFrom ? this.line(LINE.bell) : null;
  }

  /** The bell's verse was said in its voice. */
  saidBell(id: string): void { this.said.add(id); }

  private get allowed(): boolean { return this.spent < FAR.perHour[Math.min(this.night, FAR.perHour.length) - 1]; }

  private speak(id: string, priority: 'story' | 'chatter'): boolean {
    if (!this.narrator.say(id, { priority, tone: 'cold' })) return false;
    this.said.add(id); this.spent++;
    return true;
  }

  /** A line of `key` (an id or a pool) not said yet this session, or null. */
  private line(key: string): string | null {
    const ids = this.narrator.variants(key);
    const fresh = ids.filter(id => !this.said.has(id));
    return fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : null;
  }
}
