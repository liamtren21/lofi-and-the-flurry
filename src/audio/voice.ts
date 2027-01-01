import {connectMix} from './valley-mix.js';
import * as ENGINE from '@gnsx/genesys.js';
import type { Channel } from '../story/lines.js';
import { loadLean } from './lean-decode.js';
import { lowMemory } from '../render/memory-budget.js';

/**
 * How much each bus dips while Granny speaks (1 = untouched). Not the Music bus: the background music and the music box
 * each dip by their own measure (`Bgm`'s `underVoice`, `MusicBox.setSpeaking`); ducking the bus as well dipped the music
 * twice over.
 */
const DUCK: Record<'Ambience' | 'SFX', number> = { Ambience: 0.5, SFX: 0.78 };
/**
 * Decoded lines kept warm besides the pinned ones (`pin`: a fight's barks while it can come); older ones are dropped
 * from the engine's sound cache. (18 kept every line of the last hour about, some 29 MB of decoded voice, most of it
 * said once: Oct 14 2026 review. A line asked for again decodes again, off the main thread.)
 */
const KEEP = 8;
/** A take's rate on a phone or tablet (`loadLean`): speech wants no more, and a night keeps up to forty decoded. */
const VOICE_RATE = 24000;

interface Playing {
  source: AudioBufferSourceNode; gain: GainNode; buffer: AudioBuffer; startedAt: number; offset: number;
  channel: Channel; volume: number; rate: number; nodes: AudioNode[]; crackle: AudioBufferSourceNode | null;
}

/**
 * Echoes off the woods for a voice far off: each a delay fed back on itself through a low-pass (every repeat darker),
 * `delay` seconds and `feedback` (0..1); `wet` how loud the echoes are against the voice; `tail` how long they ring on
 * after the take ends (seconds); `pan` how far to one side a line may come from (0..1, picked anew each line).
 */
interface Echo { delays: readonly number[]; feedback: number; wet: number; damp: number; tail: number; pan: number }

/**
 * Keep the synthesized voices intelligible. Only Ingrid's globe and the
 * distant calls get a spatial treatment. All cue clocks run at recorded speed.
 */
const CHANNELS: Record<Channel, { rate: number; low: number; high: number; drive: number; crackle: number; volume: number; echo?: Echo }> = {
  live: { rate: 1, low: 0, high: 0, drive: 0, crackle: 0, volume: 1 },
  clear: { rate: 1, low: 0, high: 0, drive: 0, crackle: 0, volume: 1 },
  box: { rate: 1, low: 150, high: 7400, drive: 0.02, crackle: 0, volume: 0.98 },
  mimic: { rate: 1, low: 170, high: 3300, drive: 0.04, crackle: 0, volume: 0.95 },
  snuffer: { rate: 1, low: 0, high: 0, drive: 0, crackle: 0, volume: 1 },
  afar: { rate: 1, low: 160, high: 5600, drive: 0, crackle: 0, volume: 0.83,
    echo: { delays: [0.23, 0.37], feedback: 0.36, wet: 0.5, damp: 1700, tail: 1.8, pan: 0.55 } },
};

/** Two seconds of the box's crackle: a low hiss with sparse pops, looped under the voice (the same every time). */
function crackleBed(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate, length = Math.floor(rate * 2), buffer = context.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  let seed = 7, pop = 0;
  const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < length; i++) {
    if (random() < 0.0009) pop = (random() < 0.5 ? -1 : 1) * (0.4 + random() * 0.6);
    data[i] = (random() - 0.5) * 0.18 + pop;
    pop *= 0.82;
  }
  return buffer;
}

const CURVES = new Map<number, Float32Array<ArrayBuffer>>();
/** A soft-clipping curve: `drive` 0 is clean, 1 is a well-worn speaker. */
function driveCurve(drive: number): Float32Array<ArrayBuffer> {
  const cached = CURVES.get(drive);
  if (cached) return cached;
  const curve = new Float32Array(new ArrayBuffer(257 * 4)), k = 1 + drive * 9;
  for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * k) / Math.tanh(k); }
  CURVES.set(drive, curve);
  return curve;
}

/**
 * A channel's band and drive after `from` (a high pass at `low`, a low pass at `high`, a tanh drive), each node handed to
 * `added`; returns the last. A spoken line and a clip treated as one (`treatAsVoice`) go through this same chain.
 */
function voiceChain(context: BaseAudioContext, from: AudioNode, sound: { low: number; high: number; drive: number }, added?: (node: AudioNode) => void): AudioNode {
  let tail = from;
  const link = (node: AudioNode): void => { tail.connect(node); tail = node; added?.(node); };
  if (sound.low > 0) { const filter = context.createBiquadFilter(); filter.type = 'highpass'; filter.frequency.value = sound.low; filter.Q.value = 0.8; link(filter); }
  if (sound.high > 0) { const filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = sound.high; filter.Q.value = 1.1; link(filter); }
  if (sound.drive > 0) { const shaper = context.createWaveShaper(); shaper.curve = driveCurve(sound.drive); link(shaper); }
  return tail;
}

/**
 * A clip treated exactly as a line on `channel` sounds (its band, drive and crackle), rendered once: the Snuffer's
 * recorded grunts and cackles play as effects (`CombatAudio`) but must sound like the voice that speaks its lines.
 */
export async function treatAsVoice(buffer: AudioBuffer, channel: Channel): Promise<AudioBuffer> {
  const sound = CHANNELS[channel];
  if (!sound.low && !sound.high && !sound.drive && !sound.crackle) return buffer;
  const context = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  const source = context.createBufferSource(), gain = context.createGain();
  source.buffer = buffer; gain.gain.value = sound.volume;
  voiceChain(context, source, sound).connect(gain); gain.connect(context.destination);
  if (sound.crackle > 0) {
    const crackle = context.createBufferSource(), bed = context.createGain();
    crackle.buffer = crackleBed(context); crackle.loop = true; bed.gain.value = sound.crackle;
    crackle.connect(bed); bed.connect(context.destination); crackle.start(0);
  }
  source.start(0);
  return context.startRendering();
}

/**
 * The narrator's recorded takes on the Voice bus. Lines are decoded on demand through the engine's resource manager
 * (only paths the recording script registered, so a missing file never spams), and the music, ambience and effects
 * dip while a line plays. A line can be paused and resumed (pause menu, hidden tab): an AudioBufferSourceNode cannot,
 * so it restarts from where it stopped.
 */
export class Voice {
  private readonly context: AudioContext;
  private readonly unmix:()=>void;
  private readonly output: GainNode;
  private readonly ducked: { gain: AudioParam; amount: number }[] = [];
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private readonly tails = new Set<Playing>();
  private readonly tailTimers = new Map<Playing, ReturnType<typeof setTimeout>>();
  private playing: Playing | null = null;
  /** Seconds into the paused line, or -1. */
  private pausedAt = -1;
  private pausedBuffer: AudioBuffer | null = null;
  private hidden = false;
  private held = false;
  private disposed = false;
  private duckOn = false;
  private pausedChannel: Channel = 'live';
  private pausedVolume = 1;
  private crackleBuffer: AudioBuffer | null = null;

  constructor(world: ENGINE.World) {
    if (!world.audioListener) throw new Error('Voice requires the world audio listener.');
    this.context = world.audioListener.context;
    const audio = world.globalAudioManager;
    const bus = audio.getBus('Voice')?.getInput() ?? audio.getBus('Master')?.getInput();
    if (!bus) throw new Error('Voice could not connect to an audio bus.');
    this.output = this.context.createGain(); this.output.gain.value = 1.15;
    this.unmix=connectMix(this.output,bus,'Voice');
    for (const [name, amount] of Object.entries(DUCK)) {
      const input = audio.getBus(name)?.getInput();
      if (input instanceof GainNode) this.ducked.push({ gain: input.gain, amount });
    }
  }

  get playable(): boolean {
    return !this.disposed && !this.hidden && this.context.state==='running';
  }
  wakeDialogue(): void {
    if (!this.disposed && !this.hidden && this.context.state==='suspended')
      void this.context.resume().catch(()=>{});
  }

  /** True while a recorded line is audible (or paused mid-line). */
  get speaking(): boolean { return !!this.playing || this.pausedAt >= 0; }
  /** Seconds into the current recorded line. */
  get position(): number {
    if (this.pausedAt >= 0) return this.pausedAt;
    const playing = this.playing;
    return playing ? Math.max(0, (this.context.currentTime - playing.startedAt) * playing.rate + playing.offset) : 0;
  }

  /** Decode a take ahead of time; resolves to null when it cannot be loaded. */
  load(path: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(path);
    if (cached) return Promise.resolve(cached);
    let pending = this.loading.get(path);
    if (!pending) {
      const lean = lowMemory();
      pending = (lean ? loadLean(this.context, path, VOICE_RATE) : ENGINE.resourceManager.loadSound(ENGINE.AssetPath.fromString(path))).then(buffer => {
        this.loading.delete(path);
        if (buffer) {
          if (!this.disposed) this.keep(path, buffer);
          else if (!lean) ENGINE.resourceManager.evictCachedSounds(path);
        }
        return buffer;
      }).catch(() => { this.loading.delete(path); return null; });
      this.loading.set(path, pending);
    }
    return pending;
  }

  /** The decoded take if it is ready now. */
  ready(path: string): AudioBuffer | null { return this.buffers.get(path) ?? null; }

  /** Keep these takes decoded however many others come (`on`), or let them go again like any other. */
  pin(paths: readonly string[], on: boolean): void {
    for (const path of paths) { if (on) this.pinned.add(path); else this.pinned.delete(path); }
    if (!on) this.trim();
  }
  private readonly pinned = new Set<string>();

  private keep(path: string, buffer: AudioBuffer): void {
    this.buffers.delete(path); this.buffers.set(path, buffer);
    this.trim();
  }

  /** Oldest first, past the pinned and the take that is playing (it stays until it is done), down to `KEEP`. */
  private trim(): void {
    let loose = 0;
    for (const path of this.buffers.keys()) if (!this.pinned.has(path)) loose++;
    for (const oldest of [...this.buffers.keys()]) {
      if (loose <= KEEP) break;
      const buffer = this.buffers.get(oldest);
      if (this.pinned.has(oldest) || this.playing?.buffer === buffer || this.pausedBuffer === buffer) continue;
      this.buffers.delete(oldest); loose--;
      ENGINE.resourceManager.evictCachedSounds(oldest);
    }
  }

  /** Play a decoded take from the start; false when sound cannot play right now (locked, hidden, disposed). */
  play(buffer: AudioBuffer, volume = 1, channel: Channel = 'live'): boolean {
    this.stop(0.05);
    if (this.disposed || this.hidden || this.context.state !== 'running') return false;
    this.start(buffer, 0, volume, channel);
    return true;
  }

  private start(buffer: AudioBuffer, offset: number, volume = 1, channel: Channel = 'live'): void {
    const context = this.context, sound = CHANNELS[channel], now = context.currentTime;
    const source = context.createBufferSource(), gain = context.createGain(), nodes: AudioNode[] = [];
    source.buffer = buffer; source.playbackRate.value = sound.rate;
    const level = volume * sound.volume;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(level, now + 0.02);
    // source -> (band) -> (drive) -> gain -> the Voice bus.
    const tail = voiceChain(context, source, sound, node => nodes.push(node));
    tail.connect(gain);
    if (sound.echo) this.echo(tail, gain, sound.echo, nodes);
    if (sound.echo?.pan) {
      const pan = context.createStereoPanner(); pan.pan.value = (Math.random() < 0.5 ? -1 : 1) * sound.echo.pan * (0.5 + Math.random() * 0.5);
      gain.connect(pan); pan.connect(this.output); nodes.push(pan);
    } else gain.connect(this.output);
    let crackle: AudioBufferSourceNode | null = null;
    if (sound.crackle > 0) {
      crackle = context.createBufferSource(); crackle.buffer = this.crackles(); crackle.loop = true;
      const bed = context.createGain(); bed.gain.value = sound.crackle / Math.max(0.01, level);
      crackle.connect(bed); bed.connect(gain); nodes.push(bed);
      crackle.start(now, Math.random() * 1.5);
    }
    const playing: Playing = { source, gain, buffer, startedAt: now, offset, channel, volume, rate: sound.rate, nodes, crackle };
    source.onended = () => {
      if (this.playing !== playing) return;
      this.playing = null; this.duck(false);
      // (Its echoes ring on a moment after the line is done.)
      if (sound.echo) this.releaseAfter(playing, sound.echo.tail); else this.release(playing);
    };
    source.start(now, offset);
    this.playing = playing; this.pausedAt = -1; this.pausedBuffer = null;
    this.duck(true);
  }

  /** Fade the current line out. */
  stop(fade = 0.25): void {
    this.pausedAt = -1; this.pausedBuffer = null;
    const playing = this.playing;
    if (!playing) { this.duck(false); return; }
    this.playing = null;
    this.tails.add(playing);
    const now = this.context.currentTime;
    playing.gain.gain.cancelScheduledValues(now);
    playing.gain.gain.setValueAtTime(playing.gain.gain.value, now);
    playing.gain.gain.setTargetAtTime(0, now, Math.max(0.005, fade / 4));
    playing.source.onended = () => this.release(playing);
    try { playing.source.stop(now + fade + 0.02); } catch { this.release(playing); }
    this.duck(false);
  }

  /** Hold the line where it is (pause menu). */
  pause(): void {
    this.held = true;
    this.suspend();
  }

  resume(): void {
    this.held = false;
    this.restart();
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) {
      this.suspend();
      for (const tail of [...this.tails]) { try { tail.source.stop(); } catch { /* Already stopped. */ } this.release(tail); }
    } else this.restart();
  }

  private suspend(): void {
    const playing = this.playing;
    if (!playing) return;
    const at = this.position;
    this.playing = null;
    playing.source.onended = null;
    try { playing.source.stop(); } catch { /* Already stopped. */ }
    this.release(playing);
    this.pausedAt = at; this.pausedBuffer = playing.buffer; this.pausedChannel = playing.channel; this.pausedVolume = playing.volume;
    this.duck(false);
  }

  private restart(): void {
    // A source started on a suspended context simply begins when it resumes, and the clock waits with it.
    if (this.held || this.hidden || this.pausedAt < 0 || !this.pausedBuffer || this.disposed) return;
    const buffer = this.pausedBuffer, at = this.pausedAt;
    if (at >= buffer.duration - 0.05) { this.pausedAt = -1; this.pausedBuffer = null; return; }
    this.start(buffer, Math.max(0, at - 0.15), this.pausedVolume, this.pausedChannel);
  }

  /** Echoes of `input` into `output`, each a delay fed back on itself through a low-pass. */
  private echo(input: AudioNode, output: AudioNode, echo: Echo, nodes: AudioNode[]): void {
    const context = this.context, wet = context.createGain();
    wet.gain.value = echo.wet; wet.connect(output); nodes.push(wet);
    for (const seconds of echo.delays) {
      const delay = context.createDelay(1), damp = context.createBiquadFilter(), back = context.createGain();
      delay.delayTime.value = seconds; damp.type = 'lowpass'; damp.frequency.value = echo.damp; back.gain.value = echo.feedback;
      input.connect(delay); delay.connect(damp); damp.connect(back); back.connect(delay); damp.connect(wet);
      nodes.push(delay, damp, back);
    }
  }

  /** Let a finished line's echoes die away, then free its nodes (unless the context has gone). */
  private releaseAfter(playing: Playing, seconds: number): void {
    playing.source.onended = null;
    if (playing.crackle) { try { playing.crackle.stop(); } catch { /* Already stopped. */ } }
    this.tails.add(playing);
    const timer = setTimeout(() => { this.tailTimers.delete(playing); this.release(playing); }, seconds * 1000);
    this.tailTimers.set(playing, timer);
  }

  /** Music, ambience and effects step back while a line plays and return gently after it. */
  private duck(on: boolean): void {
    if (on === this.duckOn) return;
    this.duckOn = on;
    const now = this.context.currentTime;
    for (const { gain, amount } of this.ducked) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.setTargetAtTime(on ? amount : 1, now, on ? 0.08 : 0.45);
    }
  }

  private release(playing: Playing): void {
    const timer = this.tailTimers.get(playing);
    if (timer !== undefined) { clearTimeout(timer); this.tailTimers.delete(playing); }
    this.tails.delete(playing);
    playing.source.onended = null; playing.source.disconnect(); playing.gain.disconnect();
    if (playing.crackle) { try { playing.crackle.stop(); } catch { /* Already stopped. */ } playing.crackle.disconnect(); playing.crackle = null; }
    for (const node of playing.nodes) node.disconnect();
  }

  /** The crackle bed, made once. */
  private crackles(): AudioBuffer { return this.crackleBuffer ??= crackleBed(this.context); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.playing) { try { this.playing.source.stop(); } catch { /* Already stopped. */ } this.release(this.playing); this.playing = null; }
    for (const tail of [...this.tails]) { try { tail.source.stop(); } catch { /* Already stopped. */ } this.release(tail); }
    this.pausedBuffer = null; this.pausedAt = -1;
    this.duck(false);
    for (const path of this.buffers.keys()) ENGINE.resourceManager.evictCachedSounds(path);
    this.buffers.clear();
    this.unmix();this.output.disconnect();
  }
}
