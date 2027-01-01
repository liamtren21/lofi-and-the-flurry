import {connectMix} from './valley-mix.js';
import * as ENGINE from '@gnsx/genesys.js';
import { lowMemory } from '../render/memory-budget.js';

export type Track = 'dusk' | 'watch' | 'ember' | 'stalk' | 'lane' | 'wheels';
const lane = '@project/assets/audio/music/valley.m4a';
const wheels = '@project/assets/audio/music/valley.m4a';
const TRACKS: Record<Track, string> = {lane, wheels, dusk:lane, watch:wheels, ember:wheels, stalk:lane};

/** The boss songs: they carry the fight themselves, so no dread dip, and only a lighter one under the music box. */
const BATTLE: ReadonlySet<Track> = new Set<Track>(['ember', 'stalk']);
export const HOUR_TRACKS: readonly Track[] = ['lane','wheels','lane','wheels','lane'];
const MIX = { level:.49, underBox:.13, underVoice:.31, battleUnderVoice:.34, underDread:.24, duck:.09, rise:.52, fade:1.8, battleUnderBox:.16 } as const;

interface Player { element: HTMLAudioElement; gain: GainNode; source: MediaElementAudioSourceNode; stopTimer: ReturnType<typeof setTimeout> | null }

/**
 * Background music on the Music bus, under the music box: one looping track at a time, crossfaded, streamed from an
 * audio element (never decoded whole: a three-minute track is 75 MB of samples). It dips under the box and Granny,
 * pauses with the page, and starts on the first touch where the browser insists (iOS).
 */
export class Bgm {
  private readonly context: AudioContext;
  private readonly unmix:()=>void;
  private readonly output: GainNode;
  private readonly players = new Map<Track, Player>();
  private readonly loading = new Map<Track, Promise<Player | null>>();
  private encounter=false;
  private readonly offsets=new Map<Track,number>();
  private paused=false;
  village(hour:number, danger:boolean, escort:boolean){
    const home=HOUR_TRACKS[hour-1]??'lane';
    const track=escort?'wheels':danger?(home==='lane'?'wheels':'lane'):home;
    this.encounter=danger&&!escort;
    if(this.current!==track)this.play(track);
    const el=this.players.get(track)?.element;
    const pace=this.encounter?1.025:1;
    if(el&&el.playbackRate!==pace)el.playbackRate=pace;
  }
  setPaused(value:boolean){
    if(this.paused===value)return;
    this.paused=value;this.level();
  }
  private current: Track | null = null;
  private calling = false;
  private speaking = false;
  private tension = 0;
  private hidden = false;
  private disposed = false;

  constructor(world: ENGINE.World) {
    if (!world.audioListener) throw new Error('Music requires the world audio listener.');
    this.context = world.audioListener.context;
    const bus = world.globalAudioManager.getBus('Music')?.getInput();
    if (!bus) throw new Error('Music could not connect to the Music bus.');
    this.output = this.context.createGain(); this.output.gain.value = MIX.level;
    this.unmix=connectMix(this.output,bus,'Music');
  }

  /** Is a boss song playing (or fading in)? */
  get battle(): boolean { return !!this.current && BATTLE.has(this.current); }

  /** Crossfade to `track` (null: fade to silence). */
  play(track: Track | null): void {
    if (this.disposed) return;
    if(track==='dusk'){track='lane';this.encounter=false;}
    if(track==='watch'){this.encounter=false;track='wheels';}
    if(track==='lane'||track==='wheels'){
      const el=this.players.get(track)?.element;
      if(el)el.playbackRate=this.encounter?1.025:1;
    }
    if (track === this.current) { this.level(); return; }
    const prevTrack = this.current;
    const now = this.context.currentTime, old = prevTrack ? this.players.get(prevTrack) : undefined;
    if (old && prevTrack) this.fadeOut(prevTrack, old, now);
    this.current = track;
    this.level();
    if (!track) return;
    // (A boss song starts from its top each fight; the night's tracks resume where they were.)
    const ready = BATTLE.has(track) ? this.players.get(track) : undefined;
    if (ready && ready.element.paused) ready.element.currentTime = 0;
    void this.load(track).then(player => {
      if (!player || this.disposed || this.current !== track) return;
      if (player.stopTimer) { clearTimeout(player.stopTimer); player.stopTimer = null; }
      const at = this.context.currentTime;
      player.gain.gain.cancelScheduledValues(at); player.gain.gain.setValueAtTime(player.gain.gain.value, at);
      player.gain.gain.setTargetAtTime(1, at, MIX.fade / 3);
      player.element.playbackRate=this.encounter?1.025:1;
      this.start(player);
    });
  }

  /** The music box is playing loud: dip under it. */
  setCalling(calling: boolean): void { if (calling !== this.calling) { this.calling = calling; this.level(); } }
  /** A fanfare plays (a keepsake held up): dip well under it, as under the music box. */
  setFanfare(on: boolean): void { if (on !== this.fanfare) { this.fanfare = on; this.level(); } }
  private fanfare = false;
  /** Granny is speaking: dip a little under her. */
  setSpeaking(speaking: boolean): void { if (speaking !== this.speaking) { this.speaking = speaking; this.level(); } }
  /** 0 … 1 as the Gloam hunts: the music draws back for the dread drone. */
  setTension(tension: number): void {
    const value = Math.max(0, Math.min(1, tension));
    if (Math.abs(value - this.tension) < 0.03 && (value > 0 || this.tension === 0)) return;
    this.tension = value; this.level();
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    const player = this.current ? this.players.get(this.current) : undefined;
    if (player) { if (hidden) player.element.pause(); else this.start(player); }
    this.level();
  }

  /** On a touch or click: start a track the browser would not start on its own. */
  unlock(): void {
    const player = this.current ? this.players.get(this.current) : undefined;
    if (player && player.element.paused && !this.hidden) this.start(player);
  }

  private level(): void {
    if (this.disposed) return;
    const battle = this.battle, under = this.calling || this.fanfare ? (battle ? MIX.battleUnderBox : MIX.underBox) : 1;
    const target = this.hidden ? 0 : MIX.level * (this.paused ? .22 : 1) * under * (this.speaking ? (battle ? MIX.battleUnderVoice : MIX.underVoice) : 1) * (1 - (battle ? 0 : this.tension) * MIX.underDread);
    const now = this.context.currentTime;
    this.output.gain.cancelScheduledValues(now); this.output.gain.setValueAtTime(this.output.gain.value, now);
    this.output.gain.setTargetAtTime(target, now, this.calling || this.fanfare || this.speaking ? MIX.duck : MIX.rise);
  }

  private start(player: Player): void {
    if (this.hidden || this.disposed) return;
    void player.element.play().catch(() => { /* Not allowed yet: the next touch retries (unlock). */ });
  }

  private fadeOut(track: Track, player: Player, now: number): void {
    player.gain.gain.cancelScheduledValues(now); player.gain.gain.setValueAtTime(player.gain.gain.value, now);
    player.gain.gain.setTargetAtTime(0, now, MIX.fade / 4);
    if (player.stopTimer) clearTimeout(player.stopTimer);
    player.stopTimer = setTimeout(() => {
      player.stopTimer = null;
      player.element.pause();
      if (lowMemory() && !this.disposed && this.current !== track && this.players.get(track) === player) {
        this.offsets.set(track,player.element.currentTime);
        player.element.removeAttribute('src'); player.element.load();
        player.source.disconnect(); player.gain.disconnect();
        this.players.delete(track); this.loading.delete(track);
      }
    }, MIX.fade * 1000 + 400);
  }

  private load(track: Track): Promise<Player | null> {
    const ready = this.players.get(track);
    if (ready) return Promise.resolve(ready);
    let pending = this.loading.get(track);
    if (!pending) {
      pending = ENGINE.resolveAssetPathsInText(TRACKS[track]).then(url => {
        if (this.disposed) return null;
        const element = new Audio();
        element.crossOrigin='anonymous';element.loop=true;element.preload='auto';element.src=url.trim();
        const resume=this.offsets.get(track);
        if(resume&&!BATTLE.has(track))element.currentTime=resume;
        const source = this.context.createMediaElementSource(element), gain = this.context.createGain();
        gain.gain.value = 0;
        source.connect(gain); gain.connect(this.output);
        const player: Player = { element, gain, source, stopTimer: null };
        this.players.set(track, player);
        return player;
      }).catch((error: unknown) => {
        // Forgotten, so the next time the track is wanted it is fetched again (a dropped connection is not for good).
        this.loading.delete(track);
        console.warn(`Kottar: the ${track} music did not load.`, error);
        return null;
      });
      this.loading.set(track, pending);
    }
    return pending;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const player of this.players.values()) {
      if (player.stopTimer) clearTimeout(player.stopTimer);
      player.element.pause(); player.element.removeAttribute('src'); player.element.load();
      player.source.disconnect(); player.gain.disconnect();
    }
    this.players.clear();
    this.unmix();this.output.disconnect();
  }
}
