import * as ENGINE from '@gnsx/genesys.js';
import type { SnufferCall } from '../snuffer/snuffer-boss.js';
import { TAKE_RATE, type Sfx, type ClipOptions } from './sfx.js';
import {combatFoley} from './village-sounds.js';
import { COMBAT_CLIPS, type CombatClip } from './combat-clips.js';
import { treatAsVoice } from './voice.js';
import { loadLean } from './lean-decode.js';
import { lowMemory } from '../render/memory-budget.js';

/** Levels and pacing belong here, shared by every caller of a recorded cue. */
const MIX: Record<CombatClip, ClipOptions> = {
  'ekorre-throw': {volume:0.6,minGap:.08,weight:3},
  'ekorre-crack': {volume:0.48,minGap:.08,weight:3},
  'ekorre-sweep': {volume:0.57,minGap:.08,weight:3},
  'ekorre-leap': {volume:0.49,minGap:.08,weight:3},
  'ekorre-land': {volume:0.58,minGap:.08,weight:3},
  'ekorre-dodge': {volume:0.49,minGap:.08,weight:3},
  'winter-roll': {volume:0.57,minGap:.12,weight:3},
  'winter-quills': {volume:0.57,minGap:.12,weight:3},
  'winter-ram': {volume:0.57,minGap:.12,weight:3},
  'winter-stomp': {volume:0.57,minGap:.12,weight:3},
  'winter-jump': {volume:0.57,minGap:.12,weight:3},
  'winter-clap': {volume:0.57,minGap:.12,weight:3},
  'winter-dive': {volume:0.57,minGap:.12,weight:3},
  'winter-feathers': {volume:0.46,minGap:.12,weight:3},
  'winter-bell': {volume:0.46,minGap:.12,weight:3},
  'winter-choir': {volume:0.46,minGap:.12,weight:3},
  'winter-wind': {volume:0.57,minGap:.12,weight:3},
  'winter-stitch': {volume:0.46,minGap:.12,weight:3},
  'winter-spool': {volume:0.57,minGap:.12,weight:3},
  'winter-horns': {volume:0.57,minGap:.12,weight:3},
  'winter-hooves': {volume:0.57,minGap:.12,weight:3},
  'winter-sleigh': {volume:0.57,minGap:.12,weight:3},
  'winter-thud': {volume:.49,minGap:.1,weight:3},
  'winter-crash': {volume:.49,minGap:.1,weight:3},
  'winter-puff': {volume:.49,minGap:.1,weight:3},
  'winter-snatch': {volume:.49,minGap:.1,weight:3},
  'react-fox': {volume:0.15,minGap:3,group:'creatures'},
  'react-mus': {volume:0.1,minGap:3,group:'creatures'},
  'react-Igelkott': {volume:0.22,minGap:4,group:'creatures'},
  'react-Skata': {volume:0.16,minGap:4,group:'creatures'},
  'react-Vante': {volume:0.12,minGap:4,group:'creatures'},
  'react-Halmkalv': {volume:0.18,minGap:4,group:'creatures'},
  'react-pip': {volume:0.13,minGap:5,group:'creatures'},
  'react-cheer': {volume:0.18,minGap:3,group:'creatures'},
  'straw-hit': { volume: 0.48, minGap: 0.09 },
  'straw-sweep': { volume: 0.75, minGap: 0.18, weight: 3 },
  'straw-slam': { volume: 0.85, minGap: 0.35, weight: 4 },
  'smoke-repel': { volume: 0.45, minGap: 0.16 },
  'gloam-hurt': { volume: 0.48, minGap: 1.5, group: 'gloam', weight: 2 },
  'gloam-threat': { volume: 0.72, minGap: 2, group: 'gloam', weight: 3 },
  'brood-pop': { volume: 0.38, minGap: 0.12 },
  'keeper-hurt': { volume: 0.58, minGap: 1.2, group: 'keeper', weight: 3 },
  'keeper-effort': { volume: 0.27, minGap: 1.7, group: 'keeper', weight: 1 },
  'snuffer-hit': { volume: 0.5, minGap: 2.4, group: 'snuffer', weight: 2 },
  'snuffer-effort': { volume: 0.55, minGap: 1.4, group: 'snuffer', weight: 3 },
  'snuffer-windup': { volume: 0.48, minGap: 3, group: 'snuffer', weight: 2 },
  'snuffer-snag': { volume: 0.58, minGap: 6, group: 'snuffer', weight: 3 },
  'snuffer-topple': { volume: 0.65, minGap: 5, group: 'snuffer', weight: 4 },
  'snuffer-cackle': { volume: 0.45, minGap: 6, group: 'snuffer', weight: 2 },
  'snuffer-hush': { volume: 0.65, minGap: 4, group: 'snuffer', weight: 4 },
  'snuffer-defeat': { volume: 0.72, minGap: 10, group: 'snuffer', weight: 5 },
};

/** Short recorded reactions on the SFX bus. The Sfx owner handles spatial sound, priority, pause and live sources. */
export class CombatAudio {
  private readonly buffers = new Map<CombatClip, AudioBuffer[]>();
  private readonly variants = new Map<CombatClip, number>();
  private disposed = false;

  constructor(private readonly sfx: Sfx, private readonly speaking: () => boolean, private readonly snufferPresent: () => boolean) {}

  /** Decode a small fixed bank, with at most two loads at once; a late load never revives a disposed game. */
  async load(): Promise<void> {
    await this.sfx.ready;
    const entries = (Object.entries(COMBAT_CLIPS) as [CombatClip, readonly string[]][])
      .filter(([cue])=>!this.sfx.usesVarco||!combatFoley[cue]);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (!this.disposed && next < entries.length) {
        const [cue, paths] = entries[next++], bank: AudioBuffer[] = [];
        for (const path of paths) {
          if (this.disposed) break;
          try {
            // (On a phone or tablet decoded here at the effects' lean rate, out of the engine's cache.)
            const lean = lowMemory();
            const buffer = lean ? await loadLean(this.sfx.context, path, TAKE_RATE) : await ENGINE.resourceManager.loadSound(ENGINE.AssetPath.fromString(path));
            if (this.disposed) { if (!lean) ENGINE.resourceManager.evictCachedSounds(path); }
            // The Snuffer's grunts and cackles through its speaking voice's own treatment: one character, one sound.
            // (Treated, the original leaves the engine's cache: it held both, some 4.5 MB. Oct 14 2026 review.)
            else if (buffer && cue.startsWith('snuffer-')) {
              const treated = await treatAsVoice(buffer, 'snuffer').catch(() => null);
              bank.push(treated ?? buffer);
              if (treated && !lean) ENGINE.resourceManager.evictCachedSounds(path);
            } else if (buffer) bank.push(buffer);
          } catch { /* Existing synthesized Foley remains available if a clip cannot load. */ }
        }
        if (!this.disposed && bank.length) this.buffers.set(cue, bank);
      }
    };
    await Promise.all([worker(), worker()]);
  }

  /** Suppress character chatter while a story line speaks; impacts and attack warnings remain audible. */
  update(paused: boolean): void {
    if (paused || this.speaking()) { this.sfx.stopGroup('snuffer'); this.sfx.stopGroup('keeper'); }
    if (paused) {this.sfx.stopGroup('gloam');this.sfx.stopGroup('creatures');}
  }

  play(cue: CombatClip, x: number, z: number): void {
    if(this.disposed||this.sfx.combat(cue,x,z,MIX[cue]))return;
    const bank = this.buffers.get(cue), mix = MIX[cue];
    if (this.disposed || !bank?.length || (this.speaking() && (mix.group === 'snuffer' || mix.group === 'keeper'))) return;
    const index = (this.variants.get(cue) ?? 0) % bank.length;
    if (this.sfx.playClip(cue, bank[index], x, z, mix)) this.variants.set(cue, index + 1);
  }

  private lastVisit='';
  private strikeCues=new WeakSet<import('../game/delivery.js').Burst>();
  private cheering=false;
  private greeting=false;
  private readonly warned=new WeakSet<import('../game/delivery.js').Local>();
  reactions(r:import('../game/delivery.js').Delivery,k:{x:number;z:number}):void{
    if(this.lastVisit!==r.scene){
      this.lastVisit=r.scene;
      const fox=r.villagers.get('fox');
      if(fox&&r.sceneActor==='fox')this.play('react-fox',fox.x,fox.z);
      if(r.scene==='safe')this.play('react-mus',r.boss.x,r.boss.z);
    }
    if(!this.greeting&&r.greeting>=0&&r.speaker==='Britta')this.play('react-pip',k.x,k.z);
    this.greeting=r.greeting>=0&&(this.greeting||r.speaker==='Britta');
    if(r.cheer>0&&!this.cheering)this.play('react-cheer',k.x,k.z);
    this.cheering=r.cheer>0;
    for(const fx of r.bursts){
      if((!fx.ekorre&&!fx.move)||this.strikeCues.has(fx))continue;
      this.strikeCues.add(fx);
      if(r.scene||fx.age>=.18)continue;
      if(fx.move)this.play(`winter-${fx.contact??fx.move}`,fx.x,fx.z);
      else if(!r.active&&fx.ekorre)this.play(`ekorre-${fx.ekorre}`,fx.x,fx.z);
    }
    for(const a of r.locals){
      if(a.kind==='Ekorre')continue;
      if(a.state!=='warn'){this.warned.delete(a);continue;}
      if(this.warned.has(a)||r.scene||this.speaking())continue;
      this.warned.add(a);
      this.play(`react-${a.kind}`,a.x,a.z);
    }
  }

  hit(x: number, z: number): void {
    if (this.snufferPresent()) { this.play('straw-hit', x, z); this.play('snuffer-hit', x, z); }
    else this.play('gloam-hurt', x, z);
  }

  gloam(kind: string, x: number, z: number): void {
    if (kind === 'charge' || kind === 'strike' || kind === 'arrive' || kind === 'pounce') this.play('gloam-threat', x, z);
    if (kind === 'burn' || kind === 'recoil' || kind === 'banished') this.play('gloam-hurt', x, z);
    if (kind === 'repel') this.play('smoke-repel', x, z);
  }

  snuffer(kind: SnufferCall, x: number, z: number): void {
    switch (kind) {
      case 'sweepWindup': case 'grabWindup': case 'shake': this.play('snuffer-windup', x, z); break;
      case 'sweep': case 'grab': case 'dive': this.play('straw-sweep', x, z); this.play('snuffer-effort', x, z); break;
      case 'slam': case 'land': this.play('straw-slam', x, z); this.play('snuffer-effort', x, z); break;
      case 'snag': this.play('straw-hit', x, z); this.play('snuffer-snag', x, z); break;
      case 'topple': case 'reel': this.play('snuffer-topple', x, z); break;
      case 'scorched': case 'blaze': this.play('snuffer-hit', x, z); break;
      case 'struck': case 'gloat': this.play('snuffer-cackle', x, z); break;
      case 'hush': this.play('snuffer-hush', x, z); break;
      case 'fizzle': this.play('smoke-repel', x, z); break;
      case 'defeated': this.play('snuffer-defeat', x, z); break;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.buffers.clear(); this.variants.clear();
    for (const paths of Object.values(COMBAT_CLIPS)) for (const path of paths) ENGINE.resourceManager.evictCachedSounds(path);
  }
}
