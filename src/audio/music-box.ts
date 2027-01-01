import * as ENGINE from '@gnsx/genesys.js';
import { BOX_BEATS, BOX_BEATS_PER_BAR, BOX_LOOP, BOX_NOTES, makeChimes } from './globe-chimes.js';


/** A note of the box's tune as it sounds: when (audio seconds), its pitch (MIDI), how strong, and whether it falls on a beat and on the bar's first. */
export interface MelodyNote { time: number; midi: number; strength: number; onBeat: boolean; accent: boolean }
/** Where the tune is: the beat sounding (counted so `beat % 3` is its place in the bar), how far into it (0..1) and its length in seconds. */
export interface Rhythm { beat: number; phase: number; length: number }

/**
 * How loud the box plays (over the background music, which dips under it), how quickly it opens up when wound and
 * dies away when let go (seconds), and how far its pitch sags as it winds down.
 */
const BOX = { level: 0.58, attack: 0.021, release: 0.58, windDown: 0.986, underVoice: 0.38 } as const;

/** Each beat's time, and its running count: its bar times three plus its place in the bar, so `count % 3` is the place. */
const BEAT_TIMES: number[] = [], BEAT_COUNTS: number[] = [];
for (let i = 0, bar = 0; i < BOX_BEATS.length; i += 2) {
  if (i > 0 && BOX_BEATS[i + 1] <= BOX_BEATS[i - 1]) bar++;
  BEAT_TIMES.push(BOX_BEATS[i]); BEAT_COUNTS.push(bar * BOX_BEATS_PER_BAR + BOX_BEATS[i + 1]);
}
const NOTE_COUNT = BOX_NOTES.length / 4;
const [LOOP_START, LOOP_END] = BOX_LOOP;

/** The last index in `times` at or before `t` (-1 before the first). */
function lastAtOrBefore(times: (index: number) => number, count: number, t: number): number {
  let lo = 0, hi = count - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (times(mid) <= t) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  return found;
}
const noteTime = (index: number): number => BOX_NOTES[index * 4];
const beatTime = (index: number): number => BEAT_TIMES[index];

export class MusicBox {
  private readonly context: AudioContext;
  private readonly output: GainNode;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private voice: GainNode | null = null;
  /** The box is wound (held), the tab is hidden, a play is sounding (not yet let go). */
  private wanted = false;
  private hidden = false;
  private speaking = false;
  private sounding = false;
  private disposed = false;
  /** The audio clock when the sounding play started, and where in the recording it started. */
  private startedAt = 0;
  private startOffset = 0;
  /** Where the next play starts (seconds into the recording). */
  private resumeAt = 0;
  /** How far into the recording the notes have been handed out. */
  private heard = 0;

  constructor(world: ENGINE.World) {
    if (!world.audioListener) throw new Error('The music box requires the world audio listener.');
    this.context = world.audioListener.context;
    const bus = world.globalAudioManager.getBus('Music')?.getInput();
    if (!bus) throw new Error('The music box could not connect to the Music bus.');
    this.output = this.context.createGain(); this.output.gain.value = 1;
    this.output.connect(bus);
  }

  async load(): Promise<void> {
    if (this.disposed || this.buffer) return;
    this.buffer = makeChimes(this.context);
    if (this.wanted && !this.hidden) this.start();
  }

  /**
   * Ingrid is speaking: the box steps back under her (the Voice bus leaves the Music bus alone, so the background music
   * dips by its own measure, `Bgm`'s `underVoice`).
   */
  setSpeaking(speaking: boolean): void {
    if (speaking === this.speaking || this.disposed) return;
    this.speaking = speaking;
    const now = this.context.currentTime, gain = this.output.gain;
    gain.cancelScheduledValues(now); gain.setValueAtTime(gain.value, now);
    gain.setTargetAtTime(speaking ? BOX.underVoice : 1, now, speaking ? 0.08 : 0.45);
  }

  /** Wound (true) or let go: the tune plays from where it stopped, and dies away when let go. */
  // A short identifying phrase through the same gain and mute bus as the existing recording.
  private phrase(index:number){
    const notes=[[0,4,7],[0,4,7,12],[12,7,4,7],[7,4,2,0],[0,2,4,7,12]][index];
    if(!notes || this.hidden || this.disposed)return;
    notes.forEach((semitone,i)=>{
      const t=this.context.currentTime+i*.125, o=this.context.createOscillator(), gain=this.context.createGain();
      o.frequency.value=293.665*Math.pow(2,semitone/12);
      gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.021,t+.018);gain.gain.exponentialRampToValueAtTime(.0001,t+.35);
      o.connect(gain);gain.connect(this.output);o.onended=()=>{o.disconnect();gain.disconnect();};
      o.start(t);o.stop(t+.36);
    });
  }
  setPlaying(playing: boolean,tune=0): void {
    if(playing&&!this.wanted&&tune>0)this.phrase(tune);
    if (this.disposed || playing === this.wanted) return;
    this.wanted = playing;
    if (playing) { if (!this.hidden) this.start(); } else this.release();
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    // Hidden, it stops at once: a dying-away scheduled on a context about to be suspended would play out on return.
    if (hidden) { this.release(); this.stopSource(0.005); } else if (this.wanted) this.start();
  }

  /** Where the tune is now; false while the box is not playing. */
  rhythm(out: Rhythm): boolean {
    if (!this.sounding) return false;
    const at = this.position(this.context.currentTime), i = lastAtOrBefore(beatTime, BEAT_TIMES.length, at);
    if (i < 0) return false;
    const next = i + 1 < BEAT_TIMES.length ? BEAT_TIMES[i + 1] : BEAT_TIMES[i] + (BEAT_TIMES[i] - BEAT_TIMES[i - 1]);
    out.beat = BEAT_COUNTS[i]; out.length = next - BEAT_TIMES[i]; out.phase = Math.min(1, Math.max(0, (at - BEAT_TIMES[i]) / out.length));
    return true;
  }

  /** The notes that have sounded since the last call, oldest first, into `out` (none while the box is not playing). */
  takeNotes(out: MelodyNote[]): void {
    out.length = 0;
    if (!this.sounding) return;
    const now = this.context.currentTime, at = this.position(now);
    // Past the loop's end it went round: first the end of the tune, then its start again.
    if (at < this.heard) { this.collect(this.heard, LOOP_END, now, at, out); this.heard = LOOP_START - 1e-6; }
    // (A long gap, a hidden tab, starts afresh rather than in a burst.)
    if (at - this.heard > 1) this.heard = at - 0.05;
    this.collect(this.heard, at, now, at, out);
    this.heard = at;
  }

  /** How strongly the last note still rings (0..1): the box's glow and the Keeper's crank pulse with it. */
  get pulse(): number {
    if (!this.sounding) return 0;
    const at = this.position(this.context.currentTime), i = lastAtOrBefore(noteTime, NOTE_COUNT, at);
    if (i < 0) return 0;
    return Math.exp(-(at - noteTime(i)) * 8) * Math.min(1, 0.35 + BOX_NOTES[i * 4 + 2] * 0.6);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSource(0);
    this.output.disconnect();
    this.buffer = null;
  }

  /** The notes with recording times in (from, to], timed on the audio clock (now is recording time `at`). */
  private collect(from: number, to: number, now: number, at: number, out: MelodyNote[]): void {
    for (let i = lastAtOrBefore(noteTime, NOTE_COUNT, from) + 1; i < NOTE_COUNT && noteTime(i) <= to; i++) {
      const time = noteTime(i), beat = BOX_NOTES[i * 4 + 3];
      out.push({ time: now - Math.max(0, (at >= time ? at - time : at - LOOP_START + LOOP_END - time)), midi: BOX_NOTES[i * 4 + 1], strength: BOX_NOTES[i * 4 + 2],
        onBeat: beat >= 0, accent: beat >= 0 && BEAT_COUNTS[beat] % BOX_BEATS_PER_BAR === 0 });
    }
  }

  /** Where in the recording the sounding play is at audio time `now` (round the loop). */
  private position(now: number): number {
    if (!this.sounding) return this.resumeAt;
    const raw = this.startOffset + Math.max(0, now - this.startedAt);
    return raw < LOOP_END ? raw : LOOP_START + (raw - LOOP_END) % (LOOP_END - LOOP_START);
  }

  private start(): void {
    if (this.sounding || !this.buffer || this.disposed) return;
    this.stopSource(0.012);
    const now = this.context.currentTime, offset = this.resumeAt > LOOP_END - 0.5 ? LOOP_START : this.resumeAt;
    const source = this.context.createBufferSource(), voice = this.context.createGain();
    source.buffer = this.buffer; source.loop = true; source.loopStart = LOOP_START; source.loopEnd = LOOP_END;
    voice.gain.setValueAtTime(0, now); voice.gain.linearRampToValueAtTime(BOX.level, now + BOX.attack);
    source.connect(voice); voice.connect(this.output);
    source.start(now, offset);
    this.source = source; this.voice = voice;
    this.startedAt = now; this.startOffset = offset; this.heard = offset - 1e-6;
    this.sounding = true;
  }

  /** Let go: it dies away, its pitch sagging a little as the spring runs down; the next play picks up where it stopped. */
  private release(): void {
    if (!this.sounding) return;
    const now = this.context.currentTime;
    this.resumeAt = this.position(now);
    this.sounding = false;
    const source = this.source, voice = this.voice;
    if (!source || !voice) return;
    voice.gain.cancelScheduledValues(now); voice.gain.setValueAtTime(voice.gain.value, now); voice.gain.setTargetAtTime(0, now, BOX.release / 4);
    source.playbackRate.setValueAtTime(1, now); source.playbackRate.linearRampToValueAtTime(BOX.windDown, now + BOX.release);
    source.stop(now + BOX.release + 0.08);
    source.onended = () => { source.disconnect(); voice.disconnect(); if (this.source === source) { this.source = null; this.voice = null; } };
  }

  /** Stop whatever is still sounding (a play dying away) within `seconds`. */
  private stopSource(seconds: number): void {
    const source = this.source, voice = this.voice;
    if (!source || !voice) return;
    this.source = null; this.voice = null;
    const now = this.context.currentTime;
    voice.gain.cancelScheduledValues(now); voice.gain.setValueAtTime(voice.gain.value, now); voice.gain.linearRampToValueAtTime(0, now + seconds);
    try { source.stop(now + seconds + 0.01); } catch { /* Already stopped. */ }
    source.onended = () => { source.disconnect(); voice.disconnect(); };
  }
}
