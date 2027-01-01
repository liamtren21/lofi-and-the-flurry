import {dialogueRows,type SpeakerId} from './speakers.js';
import type { Voice } from '../audio/voice.js';
import type { Subtitles } from '../ui/subtitles.js';
import { LINES, type Channel } from './lines.js';
import { TAKES, type Take } from './takes.js';
/**
 * How much a line matters. A line being spoken is never cut off (Oct 10 2026, Ricardo: lines "often overlap, which is
 * annoying"), except by a cutscene's own words (`cut`): story lines (a night's opening, a ward waking) and alerts (the
 * Gloam, the bell) wait their turn instead (`QUEUE`); hints wait for silence; chatter (idle jokes, places) only
 * speaks into a long silence. Nor does the narration fall behind the play (Oct 14 2026, Ricardo: "the speed of granny
 * narration when we would run faster through the game… prevent longer narration than actual gameplay"): a story line
 * or alert asked for during a hint or joke, or a line that says the moment has moved on (`handover`: a lesson done,
 * the hour over), lets the line being spoken finish the row it is in (a whole sentence, a few seconds at most) and
 * follows it straight away; a reaction that cannot be said while it is still fresh (`fresh`) is not said late.
 */
export type Priority = 'chatter' | 'hint' | 'alert' | 'story';
const RANK: Record<Priority, number> = { chatter: 0, hint: 1, alert: 2, story: 3 };
/** Quiet kept after a line before a hint or joke may follow it. */
const GAP: Record<Priority, number> = { chatter: 24, hint: 10, alert: 3, story: 2.5 };
/**
 * A story line or alert asked for while another line is spoken waits for it (at most two wait), then follows after
 * `breath` seconds (`handover` after a line ended at a row for it); an alert that has waited `alert` seconds is stale
 * and dropped, a story line keeps `story`.
 */
const QUEUE = { breath: 0.9, handover: 0.35, alert: 5, story: 30, most: 2 } as const;
/** How long to wait for a take to load before speaking it as subtitles only. */
const LOAD_WAIT = 1.4;
/** Loudness readings per second of a take, for a mouth to follow. */
const MOUTH_RATE = 60;

interface SayOptions {
  priority?: Priority;
  /** Cold rhymes for dread (the Gloam, midnight). */
  tone?: 'warm' | 'cold';
  /** A cutscene's own line: it takes the floor at once, cutting off whatever is being said. */
  cut?: boolean;
  /**
   * The moment has moved on (a lesson done, the hour over): the line being spoken ends with the row it is in, this one
   * follows straight after (`QUEUE.handover`), and whatever else was waiting (about the old moment) is dropped.
   */
  handover?: boolean;
  /** Seconds it stays worth saying while it waits its turn (a reaction: `REACTION`; else `QUEUE.story` or `.alert`). */
  fresh?: number;
}

/** How long a reaction to what just happened (a ward lit, a gate burned) may wait its turn before it would come too late. */
export const REACTION = 10;

interface Waiting { key: string; priority: Priority; options: SayOptions; left: number }

interface Speaking {
  speakers: SpeakerId[];
  id: string;
  priority: Priority;
  rows: string[];
  starts: number[];
  ends: number[];
  length: number;
  time: number;
  take: Take | null;
  /** Seconds left to wait for the take to decode; -1 once it is playing or given up. */
  waiting: number;
  audio: boolean;
  tone: 'warm' | 'cold';
  channel: Channel;
  /** Seconds into it where it stops, at the end of a row, to let what is waiting follow (Infinity: it plays out). */
  until: number;
}

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Row start times: recorded marks when there are any, otherwise shared out by how many words each row has. */
function rowStarts(rows: readonly string[], total: number, marks?: readonly number[]): number[] {
  const counts = rows.map(row => words(row) + 0.8), sum = counts.reduce((a, b) => a + b, 0) || 1;
  const starts: number[] = [];
  let at = 0.15;
  for (let i = 0; i < rows.length; i++) { starts[i] = marks?.[i] ?? at; at += (total - 0.4) * (counts[i] / sum); }
  return starts;
}

/**
 * How loud a take is through time, `MOUTH_RATE` readings a second, 0..1: the level over each reading (a mouth opens on
 * vowels, not on single samples) against the take's own loud parts, quiet breaths and the room's hiss read as shut.
 */
function loudness(buffer: AudioBuffer): Float32Array {
  const data = buffer.getChannelData(0), step = Math.max(1, Math.round(buffer.sampleRate / MOUTH_RATE));
  const levels = new Float32Array(Math.ceil(data.length / step));
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    const from = i * step, to = Math.min(data.length, from + step);
    for (let k = from; k < to; k++) sum += data[k] * data[k];
    levels[i] = Math.sqrt(sum / Math.max(1, to - from));
  }
  // Against the loud end of the take (its 95th percentile), so a whisper and a shout both use the whole mouth.
  const sorted = Float32Array.from(levels).sort(), loud = Math.max(1e-4, sorted[Math.floor(sorted.length * 0.95)]);
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i] / loud;
    levels[i] = level < 0.08 ? 0 : Math.min(1, Math.sqrt((level - 0.08) / 0.92));
  }
  return levels;
}

/** A line's length when nobody has recorded it yet: an unhurried storyteller's pace. */
export function estimate(text: string): number {
  const rows = text.split('\n');
  return 0.5 + rows.reduce((sum, row) => sum + words(row) / 2.55 + 0.32, 0);
}

/**
 * Granny, the storyteller. Every line is an id in the script (src/story/lines.ts); a recorded take plays when one
 * exists (src/story/takes.ts) and the subtitles follow its timing, otherwise the subtitles alone carry the line at a
 * spoken pace. Variants (ids ending in .1, .2, ...) rotate so the same joke is rarely heard twice in a row. The
 * narrator runs on the game's clock: it pauses with the game.
 */
export class Narrator {
  /** 'full' speaks hints and jokes in the night; 'story' keeps only the story, the tutorial and the night's turns. */
  mode: 'full' | 'story' = 'full';
  /** Where Granny's voice comes from now, for lines that do not name their own (the story moves it on). */
  channel: Channel = 'live';
  private current: Speaking | null = null;
  private quiet = 0;
  private lastPriority: Priority = 'chatter';
  private readonly heard = new Map<string, number>();
  private readonly pools = new Map<string, string[]>();
  private readonly mouths = new Map<string, Float32Array>();
  /** Story lines and alerts waiting for the line being spoken to end (see `QUEUE`). */
  private readonly queue: Waiting[] = [];
  private clock = 0;

  constructor(private readonly voice: Voice | null, private readonly subtitles: Subtitles) {
    for (const id of Object.keys(LINES)) {
      const match = /^(.*)\.(\d+)$/.exec(id);
      if (!match) continue;
      const pool = this.pools.get(match[1]) ?? [];
      pool.push(id); this.pools.set(match[1], pool);
    }
  }

  /** True while a line is being spoken (or waiting a moment for its take). */
  get dialogueVoice(){return this.voice}
  get speaking(): boolean { return !!this.current || !!this.voice?.speaking; }
  /** Seconds since the last line ended (0 while one is spoken or a hush holds). */
  get quietFor(): number { return this.current ? 0 : Math.max(0, this.quiet); }
  /** How much the last line spoken mattered. */
  get lastSpoken(): Priority { return this.lastPriority; }
  /** The id being spoken. */
  get line(): string | null { return this.current?.id ?? null; }
  /** Seconds into the line being spoken (0 while its take is still decoding, or none is). */
  get at(): number { const line = this.current; return line && line.waiting < 0 ? line.time : 0; }
  /** How much the line being spoken matters, or null between lines. */
  get speakingPriority(): Priority | null { return this.current?.priority ?? null; }
  /** Battle dialogue uses the same recorded mouth timing as the cinematic actor. */
  get snufferMouth(): number {
    const line = this.current;
    return line && this.speaker === 'Gunnar' && line.waiting < 0 ? this.mouth(line.id, line.time) : 0;
  }
  /**
   * Granny's own voice as she speaks a line (not the Snuffer's, nor its mimicry): how loud the take is now (0..1), for
   * her head's nods while she talks (`GrannyPose.talk`). Through the box she is not on screen, so it does no harm there.
   */
  get speaker():SpeakerId|null {
    const line=this.current;
    if(!line || line.waiting>=0 || line.time>=line.length)return null;
    let i=0;
    while(i+1<line.starts.length && line.time>=line.starts[i+1])i++;
    return line.speakers[i]??null;
  }
  get grannyVoice(): number {
    const line = this.current;
    return line && this.speaker==='Ingrid' && line.channel !== 'snuffer' && line.channel !== 'afar' && line.channel !== 'mimic' && line.waiting < 0 ? this.mouth(line.id, line.time) : 0;
  }
  /** Does this id (or pool) exist in the script? */
  has(key: string): boolean { return key in LINES || this.pools.has(key); }
  /** The ids a key may speak: itself, or its pool's variants. */
  variants(key: string): readonly string[] { return key in LINES ? [key] : this.pools.get(key) ?? []; }
  /** Is this id (or every line of this pool) recorded? A line written but not yet recorded can give way to one that is. */
  recorded(key: string): boolean { return key in LINES ? !!TAKES[key] : !!this.pools.get(key)?.every(id => TAKES[id]); }

  /** Seconds this line takes: the recorded take's length, or the spoken-pace estimate. */
  length(id: string): number {
    const take = TAKES[id];
    if (take) return take.seconds;
    const line = LINES[id];
    return line ? estimate(line.text) : 0;
  }

  /**
   * When each subtitle row of a line starts (seconds): the take's own marks when recorded, otherwise shared out by
   * words over the line's length. Scenes cut on these (a verse's second couplet gets its own shot).
   */
  rows(id: string): number[] {
    const take = TAKES[id], text = LINES[id]?.text ?? '';
    const rows = text.split('\n').map(row => row.trim()).filter(Boolean);
    return rowStarts(rows, this.length(id), take?.lines);
  }

  /**
   * How far a mouth speaking this line is open `t` seconds into it (0..1), from the recorded take's loudness: read from
   * the decoded take on the scene's clock, so it keeps time wherever the scene runs (even where sound cannot play). A
   * line with no take ready flaps at a spoken pace.
   */
  mouth(id: string, t: number): number {
    const length = this.length(id);
    if (t < 0 || t > length) return 0;
    const take = TAKES[id];
    let levels = this.mouths.get(id);
    if (!levels && take) {
      const buffer = this.voice?.ready(take.path);
      if (buffer) { levels = loudness(buffer); this.mouths.set(id, levels); }
    }
    if (!levels) return 0.55 * Math.abs(Math.sin(t * 9.5)) * (0.6 + 0.4 * Math.sin(t * 2.3));
    const at = t * MOUTH_RATE, i = Math.floor(at);
    if (i >= levels.length - 1) return 0;
    return levels[i] + (levels[i + 1] - levels[i]) * (at - i);
  }

  /** Start decoding takes ahead of a scene so its lines start on time; `pin`ned, they stay decoded until `unpin`. */
  preload(ids: readonly string[], pin = false): Promise<void> {
    const voice = this.voice;
    if (!voice) return Promise.resolve();
    if (pin) voice.pin(this.paths(ids), true);
    return Promise.all(ids.map(id => TAKES[id] ? voice.load(TAKES[id].path) : null)).then(() => undefined);
  }
  /** Let pinned takes go like any other. */
  unpin(ids: readonly string[]): void { this.voice?.pin(this.paths(ids), false); }
  private paths(ids: readonly string[]): string[] { return ids.flatMap(id => TAKES[id] ? [TAKES[id].path] : []); }

  /**
   * Speak a line or a pool of variants. Returns the id spoken, or null when it was not the moment: something more
   * important is being said, the gap after the last line has not passed, or hints are switched off.
   */
  say(key: string, options: SayOptions = {}): string | null {
    const priority = options.priority ?? 'hint', rank = RANK[priority];
    if (this.mode === 'story' && rank < RANK.alert) return null;
    const current = this.current;
    if (current && !options.cut) {
      // Nothing cuts a line off: a story line or an alert waits for it (and is as good as said), the rest give way.
      if (rank < RANK.alert || !(key in LINES || this.pools.has(key))) return null;
      if (options.handover) this.queue.length = 0;
      // (It need not wait for the whole line: a hint or joke, or the old moment's line, ends with the row it is in.)
      if (options.handover || RANK[current.priority] < RANK.alert) this.endRow(current);
      if (this.queue.some(waiting => waiting.key === key)) return key;
      if (this.queue.length >= QUEUE.most) {
        // (A story line pushes out a waiting alert; otherwise the newest waits no more.)
        const alert = this.queue.findIndex(waiting => waiting.priority !== 'story');
        if (priority !== 'story' || alert < 0) return null;
        this.queue.splice(alert, 1);
      }
      this.queue.push({ key, priority, options, left: options.fresh ?? (priority === 'story' ? QUEUE.story : QUEUE.alert) });
      return key;
    }
    if (!current && rank < RANK.alert && (this.quiet < Math.max(GAP[priority], GAP[this.lastPriority]) || this.queue.length)) return null;
    // (Picked only once it is the moment: the bell's verse is offered every frame until it is.)
    const id = this.pick(key);
    if (!id) return null;
    if (current) this.finish(true);
    this.start(id, priority, options);
    return id;
  }

  /** End the line being spoken at the end of the row it is in (at once while its take has not started). */
  private endRow(line: Speaking): void {
    if (line.waiting >= 0) { this.finish(true); return; }
    let row = 0;
    while (row + 1 < line.starts.length && line.starts[row + 1] <= line.time) row++;
    line.until = Math.min(line.until, line.starts[row + 1] ?? Infinity);
  }

  /** Stop speaking at once (skips, scene changes); what was waiting to be said is dropped too. */
  stop(): void { this.queue.length = 0; if (this.current) this.finish(true); else this.voice?.stop(.04); this.subtitles.clear(); }

  /**
   * Seconds of enforced quiet before any hint or joke (after a story beat, during a scare); asked while a line is
   * spoken, they count from its end.
   */
  hush(seconds: number): void { this.quiet = Math.min(this.quiet, -seconds); }

  pause(): void { this.voice?.pause(); }
  resume(): void { this.voice?.resume(); }
  /** Silence the voice (a cutscene being skipped lands its lines without saying them). */
  setHidden(hidden: boolean): void { this.voice?.setHidden(hidden); }

  update(dt: number): void {
    this.clock += dt;
    // (What waits grows stale while it waits, spoken over or not: until Oct 14 2026 only silence counted, so a line
    // behind a 25 s verse was said whenever it ended, its moment long gone.)
    const queue = this.queue;
    for (let i = queue.length - 1; i >= 0; i--) if ((queue[i].left -= dt) <= 0) queue.splice(i, 1);
    const line = this.current;
    if (!line) { this.quiet += dt; this.sayWaiting(); return; }
    if (line.waiting >= 0) {
      line.waiting -= dt;
      const buffer = line.take ? this.voice?.ready(line.take.path) ?? null : null;
      if (buffer) this.begin(line, buffer);
      else if (line.waiting < 0) this.begin(line, null);
      return;
    }
    line.time = line.audio && this.voice?.speaking ? this.voice.position : line.time + dt;
    this.subtitles.setTime(line.time);
    if (line.time >= line.until) this.finish(true);
    else if (line.time >= line.length + 0.35 || (line.audio && !this.voice?.speaking && line.time > 0.3)) this.finish(false);
  }

  /** Silence after a line: what waited for it (and is still fresh: `update`) is said once the breath after it has passed. */
  private sayWaiting(): void {
    const queue = this.queue;
    if (!queue.length) return;
    // The story first, then in the order asked.
    let next = 0;
    for (let i = 1; i < queue.length; i++) if (RANK[queue[i].priority] > RANK[queue[next].priority]) next = i;
    if (this.quiet < (queue[next].options.handover ? QUEUE.handover : QUEUE.breath)) return;
    const [waiting] = queue.splice(next, 1), id = this.pick(waiting.key);
    if (id) this.start(id, waiting.priority, waiting.options);
  }

  private pick(key: string): string | null {
    if (key in LINES) return key;
    const pool = this.pools.get(key);
    if (!pool?.length) return null;
    // A variant not heard yet, else the one heard longest ago: a pool plays through before it repeats.
    const fresh = pool.filter(id => !this.heard.has(id));
    if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)];
    return pool.reduce((a, b) => ((this.heard.get(a) ?? 0) <= (this.heard.get(b) ?? 0) ? a : b));
  }

  private start(id: string, priority: Priority, options: SayOptions): void {
    const text = LINES[id]?.text ?? '';
    const take = TAKES[id] ?? null;
    const rows = text.split('\n').map(row => row.trim()).filter(Boolean);
    const line: Speaking = { id, priority, speakers:dialogueRows(id,rows,LINES[id]?.channel??this.channel).map(row=>row.speaker), rows, starts: [], ends: [], length: 0, time: 0, take, waiting: -1, audio: false,
      tone: options.tone ?? 'warm', channel: LINES[id]?.channel ?? this.channel, until: Infinity };
    // Only Ingrid narrates through the globe. Britta's chapter cues are on location.
    if (line.channel === 'box' && line.speakers[0] !== 'Ingrid') line.channel = 'live';
    this.current = line;
    this.heard.set(id, this.clock);
    const voice = this.voice;
    if (take && voice) {
      const buffer = voice.ready(take.path);
      if (buffer) { this.begin(line, buffer); return; }
      line.waiting = LOAD_WAIT;
      void voice.load(take.path);
      return;
    }
    this.begin(line, null);
  }

  /** The take is ready (or will not come): start the clock, the audio and the subtitles together. */
  private begin(line: Speaking, buffer: AudioBuffer | null): void {
    line.waiting = -1;
    line.audio = !!buffer && !!this.voice?.play(buffer, 1, line.channel);
    const total = line.audio && buffer ? buffer.duration : line.take?.seconds ?? estimate(line.rows.join('\n'));
    line.length = total;
    line.starts = rowStarts(line.rows, total, line.take?.lines);
    for (let i = 0; i < line.rows.length; i++) line.ends[i] = (line.starts[i + 1] ?? total) - 0.12;
    this.subtitles.present(line.rows, line.starts, line.ends, line.tone, line.channel,line.id);
  }

  private finish(cut: boolean): void {
    const line = this.current;
    if (!line) return;
    this.current = null;
    if (cut && line.audio) this.voice?.stop(0.18);
    this.subtitles.clear();
    // (A hush asked while it was spoken holds on past its end.)
    this.quiet = Math.min(this.quiet, 0); this.lastPriority = line.priority;
  }
}
