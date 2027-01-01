import {ValleyFoley} from './valley-foley.js';
import {connectMix} from './valley-mix.js';
import {villageSounds,combatFoley,type Take} from './village-sounds.js';
import type {CombatClip} from './combat-clips.js';
import {cuts} from './varco-cuts.js';
import {foley,type WinterSound} from './winter-foley.js';
import * as ENGINE from '@gnsx/genesys.js';
import { createSound, SOUNDS, type Sound } from './sounds.js';
import { SFX_CLIPS } from './sfx-clips.js';
import { loadLean } from './lean-decode.js';
import { lowMemory } from '../render/memory-budget.js';

/**
 * A recorded take's rate on a phone or tablet (`loadLean`; the combat clips' too): most takes hold nothing above its 16 kHz
 * (41 dB down at the median); the fire's pops keep a little sparkle there, 16-19 dB down, which a phone's speaker does not play.
 */
export const TAKE_RATE = 32000;

interface Voice { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; started: number; weight: number; group?: string }
/** `group`: a newer sound in it fades the older ones out, and `stopGroup` cuts them all short. */
/** `delay`: seconds from now before it starts (a flock's calls one after another). */
interface PlayOptions { volume?: number; rate?: number; pan?: number; minGap?: number; group?: string; delay?: number }
export interface ClipOptions extends PlayOptions { weight?: number }

const MAX_VOICES = 14;
/** When every voice is busy, a new sound may replace an older one that matters as much or less. */
const WEIGHT: Partial<Record<Sound, number>> = { click: 0.5, toll: 4, beacon: 4, fanfare: 5, shriek: 3, hiss: 3, taken: 3, deliver: 3, kindled: 3, howl: 3, gust: 3, snuff: 2, relight: 2,
  // Footsteps give way to everything else.
  tread: 0.3, plank: 0.3, wade: 0.3, rustle: 0.2, swish: 0.2, patter: 0.1, step: 0.2, thud: 3, inhale: 3, vortex: 3, puff: 3,
  // A crow knocked out of the air is the throw's reward.
  squawk: 3 };

/**
 * One-shot sounds on the SFX bus. `playAt` places a sound in the world: panned by its side of the screen and
 * quieter with distance from the listener (the camera's focus).
 */
export class Sfx {
  readonly context: AudioContext;
  readonly valley:ValleyFoley;
  private readonly unmix:()=>void;
  private readonly output: GainNode;
  /** Synthesized on first need or by the warm-up, whichever comes first. */
  private readonly buffers: Partial<Record<Sound, AudioBuffer[]>> = {};
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly voices = new Set<Voice>();
  private readonly fading = new Set<Voice>();
  private readonly variant = new Map<Sound, number>();
  private readonly lastPlayed = new Map<string, number>();
  /** A recorded take's own playback rate and gain (`SFX_CLIPS`), applied on playback so shared takes decode once without copying. */
  private readonly rates = new Map<Sound, number>();
  private readonly gains = new Map<Sound, number>();
  private hidden = false;
  private disposed = false;
  /** Listener position on the ground. */
  listenerX = 0;
  listenerZ = 0;
  listenerRightX = 1;
  listenerRightZ = 0;

  constructor(world: ENGINE.World) {
    if (!world.audioListener) throw new Error('Sound requires the world audio listener.');
    this.context = world.audioListener.context;
    const bus = world.globalAudioManager.getBus('SFX')?.getInput();
    if (!bus) throw new Error('Sound could not connect to the SFX bus.');
    this.output = this.context.createGain(); this.output.gain.value = 0.85;
    this.unmix=connectMix(this.output,bus,'SFX');
    this.valley=new ValleyFoley(this.context,this.output);
    this.ready=this.loadWinter();
    void this.ready.then(()=>{if(!this.disposed&&!this.winterReady)this.warmTimer=setTimeout(this.warm,0);});
  }

  /**
   * Make the pure-synth sounds one at a time between frames: synthesizing all of them at once froze the boot for a
   * quarter second. Sounds with recorded takes (`SFX_CLIPS`) skip this (if a take fails to load, `bank` still synthesizes
   * its fallback lazily on first play).
   */
  readonly ready:Promise<void>;
  private readonly warm = (): void => {
    this.warmTimer = null;
    if(this.winterReady)return;
    const next = SOUNDS.find(sound => !this.buffers[sound] && !(sound in SFX_CLIPS));
    if (this.disposed || !next) return;
    this.bank(next);
    this.warmTimer = setTimeout(this.warm, 0);
  };

  private bank(sound: Sound): AudioBuffer[] { return this.buffers[sound] ??= createSound(this.context, sound); }

  /**
   * Decode the recorded takes (`SFX_CLIPS`), two at a time, and play them from then on in place of the synthesized sound
   * (which stays if a take cannot load). Shared paths decode once, each clip's `gain` is applied on its `GainNode` instead
   * of copying PCM buffers, and the engine's cached copy is evicted without bumping reload URLs; on a phone or tablet they
   * are decoded at `TAKE_RATE` directly.
   */
  async loadRecorded(): Promise<void> {
    await this.ready;
    if(this.disposed||this.winterReady)return;
    const entries = Object.entries(SFX_CLIPS) as [Sound, { gain: number; rate?: number; paths: readonly string[] }][];
    const lean = lowMemory(), decoded = new Map<string, Promise<AudioBuffer | null>>();
    const decodePath = (path: string): Promise<AudioBuffer | null> => {
      let pending = decoded.get(path);
      if (!pending) {
        pending = (lean ? loadLean(this.context, path, TAKE_RATE) : ENGINE.resourceManager.loadSound(ENGINE.AssetPath.fromString(path)))
          .then(source => {
            if (!lean) ENGINE.resourceManager.evictCachedSounds(path);
            return source ?? null;
          })
          .catch(() => null);
        decoded.set(path, pending);
      }
      return pending;
    };
    let next = 0;
    const worker = async (): Promise<void> => {
      while (!this.disposed && next < entries.length) {
        const [sound, clip] = entries[next++], bank: AudioBuffer[] = [];
        for (const path of clip.paths) {
          if (this.disposed) break;
          const source = await decodePath(path);
          if (!this.disposed && source) bank.push(source);
        }
        if (this.disposed || !bank.length) continue;
        this.buffers[sound] = bank; this.variant.delete(sound);
        this.gains.set(sound, clip.gain);
        if (clip.rate) this.rates.set(sound, clip.rate);
      }
    };
    await Promise.all([worker(), worker()]);
  }

  unlock(): void {
    if (this.context.state !== 'running') void this.context.resume().catch(() => { /* A later tap retries. */ });
  }

  /** Play at a world position: pan and fall-off from the listener. */
  private async loadWinter(){
    try{
      const bank=await loadLean(this.context,'@project/assets/audio/varco/effects.wav',24000);
      if(!bank||this.disposed)return;
      const pcm=bank.getChannelData(0), ratio=bank.sampleRate/24000;
      for(const key of Object.keys(cuts) as Take[]){
        const slices=cuts[key];
        for(let i=0;i<slices.length;i++){
          const [start,n]=slices[i];
          const sample=this.context.createBuffer(1,Math.round(n*ratio),bank.sampleRate);
          sample.getChannelData(0).set(pcm.subarray(Math.round(start*ratio),Math.round(start*ratio)+sample.length));
          this.winterBank.set(key+i,sample);
        }
        this.winterIndex.set(key,0);
      }
      this.winterReady=true;
    }catch{ /* A disconnected client can still play the synthesized variations. */ }
  }
  private winterReady=false;
  private winterBank = new Map<string,AudioBuffer>();
  private winterIndex = new Map<Take,number>();
  get usesVarco(){return this.winterReady;}
  sample(key:Take){return this.winterReady?this.winterBank.get(key+'0'):undefined;}

  private take(key:Take,channel:string,options:PlayOptions,weight:number){
    const i=this.winterIndex.get(key)??0;
    const buffer=this.winterBank.get(key+i);
    if(buffer&&this.oneShot(channel,buffer,options,weight,options.group))
      this.winterIndex.set(key,(i+1)%cuts[key].length);
  }
  combat(cue:CombatClip,x:number,z:number,options:ClipOptions){
    const mix=combatFoley[cue];
    if(!this.winterReady||!mix)return false;
    const [key,gain,rate,gap]=mix;
    this.take(key,'combat:'+cue,this.at(x,z,{...options,volume:(options.volume??1)*gain,rate,minGap:gap}),options.weight??2);
    return true;
  }
  menu(key:'page'|'ratchet',volume:number,rate=1){
    if(!this.winterReady){this.play('ui',{volume,rate});return;}
    this.take(key,key,{volume,rate,minGap:key==='ratchet' ? .45 : .14},2);
  }
  detail(key:WinterSound,volume=.24,rate=1,pan=0){
    this.winter(key,{x:this.listenerX+this.listenerRightX*pan*14,z:this.listenerZ+this.listenerRightZ*pan*14},volume,rate);
  }
  winter(key:WinterSound, p:{x:number;z:number},volume:number,rate=1,minGap=.09,delay=0,crew=false){
    if(this.disposed||this.hidden||this.context.state!=='running')return;
    const i=this.winterIndex.get(key)??0,id=key+i;
    let buffer=this.winterBank.get(id);
    if(!buffer){buffer=foley(this.context,key,i);this.winterBank.set(id,buffer);}
    const count=this.winterReady?cuts[key].length:3;
    const scale=key==='star' ? .48 : key==='chapel' ? .63 : key==='click' ? .72 : 1;
    const speed=key==='star' ? .75 : key==='chapel' ? .82 : 1;
    const varied=key!=='clock'&&key!=='chapel'&&key!=='click'&&key!=='star';
    if(this.playClip(crew?'winter-patter':'winter-'+key,buffer,p.x,p.z,{volume:volume*scale,rate:rate*speed*(varied ? .965+Math.random()*.07 : 1),minGap,delay,weight:crew ? .1 : key==='warn'?4:key==='snow'||key==='cobble'?0.6:2}))
      this.winterIndex.set(key,(i+1)%count);
  }

  playAt(sound: Sound, x: number, z: number, options: PlayOptions = {}): void {
    this.play(sound, this.at(x, z, options));
  }

  private at(x: number, z: number, options: PlayOptions): PlayOptions {
    const dx = x - this.listenerX, dz = z - this.listenerZ, distance = Math.sqrt(dx * dx + dz * dz);
    const falloff = 1 / (1 + Math.max(0, distance - 6) * 0.12);
    const across = dx * this.listenerRightX + dz * this.listenerRightZ;
    return { ...options, volume: (options.volume ?? 1) * falloff, pan: Math.max(-0.85, Math.min(0.85, across / 14)) };
  }

  /** Recorded combat Foley and wordless barks share the same distance falloff, voice budget and pause teardown. */
  playClip(key: string, buffer: AudioBuffer, x: number, z: number, options: ClipOptions = {}): boolean {
    return this.oneShot(`clip:${key}`, buffer, this.at(x, z, options), options.weight ?? 2, options.group);
  }

  play(sound: Sound, options: PlayOptions = {}): void {
    if (this.disposed || this.hidden || this.context.state !== 'running') return;
    if(this.winterReady){
      const [key,gain,rate,gap]=villageSounds[sound];
      this.take(key,sound,{...options,volume:(options.volume??1)*gain,rate:(options.rate??1)*rate,
        minGap:Math.max(options.minGap??0,gap)},WEIGHT[sound]??1);
      return;
    }
    const bank = this.bank(sound), index = (this.variant.get(sound) ?? 0) % bank.length;
    const rate = this.rates.get(sound), clipGain = this.gains.get(sound) ?? 1;
    if (this.oneShot(sound, bank[index], rate ? { ...options, rate: (options.rate ?? 1) * rate } : options, WEIGHT[sound] ?? 1, options.group, clipGain)) this.variant.set(sound, index + 1);
  }

  private oneShot(key: string, buffer: AudioBuffer, { volume = 1, rate = 1, pan = 0, minGap = 0, delay = 0 }: PlayOptions, weight: number, group?: string, clipGain = 1): boolean {
    if (this.disposed || this.hidden || this.context.state !== 'running' || volume < 0.02) return false;
    const now = this.context.currentTime;
    if (now - (this.lastPlayed.get(key) ?? -Infinity) < minGap) return false;
    if (group) {
      for (const voice of this.voices) if (voice.group === group && voice.weight >= weight) return false;
      for (const voice of this.voices) if (voice.group === group) this.fade(voice, now);
    }
    if (this.voices.size >= MAX_VOICES && !this.makeRoom(weight, now)) return false;
    this.lastPlayed.set(key, now);
    const source = this.context.createBufferSource(), gain = this.context.createGain(), panner = this.context.createStereoPanner();
    source.buffer = buffer; source.playbackRate.value = rate;
    gain.gain.value = volume * clipGain; panner.pan.value = pan;
    source.connect(gain); gain.connect(panner); panner.connect(this.output);
    const voice: Voice = { source, gain, pan: panner, started: now, weight, group };
    this.voices.add(voice);
    source.onended = () => this.release(voice);
    source.start(delay > 0 ? now + delay : 0);
    return true;
  }

  private makeRoom(weight: number, now: number): boolean {
    let oldest: Voice | null = null;
    for (const voice of this.voices) if (voice.weight <= weight && (!oldest || voice.started < oldest.started)) oldest = voice;
    if (!oldest) return false;
    this.fade(oldest, now);
    return true;
  }

  private fade(voice: Voice, now: number): void {
    this.voices.delete(voice);
    this.fading.add(voice);
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.setTargetAtTime(0, now, 0.008);
    voice.source.stop(now + 0.04);
  }

  setHidden(hidden: boolean): void {
    if(hidden)this.valley.stop();
    this.hidden = hidden;
    if (hidden) for (const voice of [...this.voices, ...this.fading]) { voice.source.stop(); this.release(voice); }
  }

  /** Cut a group short, leaving every other sound playing (the Snuffer's draw choked off). */
  stopGroup(group: string): void {
    for (const voice of this.voices) if (voice.group === group) this.fade(voice, this.context.currentTime);
  }

  private release(voice: Voice): void {
    voice.source.onended = null; voice.source.disconnect(); voice.gain.disconnect(); voice.pan.disconnect();
    this.voices.delete(voice);
    this.fading.delete(voice);
  }

  dispose(): void {
    this.valley.stop();
    if (this.disposed) return;
    this.disposed = true; this.winterBank.clear(); this.winterIndex.clear();
    if (this.warmTimer) clearTimeout(this.warmTimer);
    this.warmTimer = null;
    for (const voice of [...this.voices, ...this.fading]) { voice.source.stop(); this.release(voice); }
    this.unmix();this.output.disconnect();
  }
}
