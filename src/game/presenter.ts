import { HEARTH } from '../config.js';
import type { CrowCall } from '../snuffer/crows.js';
import * as THREE from 'three';
import type { BroodCall, Feedback, KeepsakeCall, PuzzleCall, TeacupEvent } from './feedback.js';
import type { SnufferCall } from '../snuffer/snuffer-boss.js';
import type { Wick } from '../crew/wick.js';
import type { WickMoment } from '../crew/wick-life.js';
import type { KeeperReaction } from '../keeper/keeper-life.js';
import { TEACUP_ID, type Pumpkin } from '../items/pumpkin.js';
import type { Bramble } from '../items/brambles.js';
import type { Teacup } from '../items/teacup.js';
import type { Lantern } from '../items/lanterns.js';
import type { ForestMap } from '../world/forest-map.js';
import type { CombatAudio } from '../audio/combat-audio.js';
import type { Sfx } from '../audio/sfx.js';
import type { Effects } from '../fx/effects.js';
import type { FollowCamera } from '../camera/follow-camera.js';
import { buzz } from './haptics.js';
import { HOMES } from '../world/props.js';
import type { GloamCall } from '../gloam/gloam.js';

/** Things the director wants to hear about (a Wick taken, a pumpkin home, a lantern lit…), for Granny and the night's story. */
interface PresenterListener {
  onTaken?(wick: Wick): void;
  onFreed?(wick: Wick): void;
  /** A held Wick its taker kept too long: gone for good. */
  onLost?(wick: Wick): void;
  onSnuffer?(kind: SnufferCall, x: number, z: number): void;
  /** A keepsake found, freed or its silk struck; the brood's doings. */
  onKeepsake?(kind: KeepsakeCall, id: number): void;
  onBrood?(kind: BroodCall): void;
  onCrows?(kind: CrowCall): void;
  /** The Keeper was knocked flat (by the Snuffer or the Gloam), or rolled clear of a blow. */
  onKeeper?(event: 'struck' | 'dodged'): void;
  onSnuffed?(wick: Wick): void;
  onRelit?(wick: Wick): void;
  onPickedUp?(pumpkin: Pumpkin): void;
  onDelivered?(pumpkin: Pumpkin): void;
  onGloam?(kind: GloamCall): void;
  onLanternLit?(lantern: Lantern): void;
  onHomesWoke?(homes: readonly number[], lantern: Lantern): void;
  onBrambleCleared?(barrier: Bramble): void;
  onTeacup?(event: TeacupEvent): void;
  /** A lane puzzle solved (its shrine at x, z). */
  onPuzzleSolved?(x: number, z: number): void;
  onWindRising?(): void;
  onGust?(blown: number): void;
}

/** A chirp per moment: (pitch, volume, shared gap). Bigger moments chirp a little louder and can break the gap. */
const CHIRPS: Partial<Record<WickMoment, [number, number, number]>> = {
  wave: [1.08, 0.13, 1.4], hop: [1.12, 0.13, 1.4], stumble: [1.5, 0.14, 1.2], huff: [0.68, 0.13, 1.4], startle: [1.5, 0.16, 0.6],
  tada: [1.25, 0.2, 0.25], cheer: [1.3, 0.16, 0.5], dizzy: [0.82, 0.14, 0.8], shake: [1.18, 0.15, 0.6], yawn: [0.62, 0.12, 2],
  stretch: [0.9, 0.1, 2], giggle: [1.42, 0.13, 1], chat: [1.0, 0.1, 1.6], highfive: [1.35, 0.16, 0.8], point: [1.15, 0.12, 1.4],
};

/**
 * Turns everything the simulation reports into sound, particles, camera shake and buzzes. The simulation
 * never knows any of these exist.
 */
export class Presenter implements Feedback {
  listener: PresenterListener = {};
  /** The Keeper's own reaction to a moment (a cheer, a gasp): wired to the Keeper's view. */
  keeperReaction: (reaction: KeeperReaction) => void = () => undefined;
  /** The keepsake found, for the Keeper to hold up (its own model). */
  keepsakeHeld: (id: number) => void = () => undefined;
  private sfx: Sfx | null = null;
  private combat: CombatAudio | null = null;
  private effects: Effects | null = null;
  private camera: FollowCamera | null = null;
  private readonly point = new THREE.Vector3();
  private map!: ForestMap;

  /** Connect the outputs once they exist (the simulation is built first and reports into this from the start). */
  attach(map: ForestMap, sfx: Sfx | null, effects: Effects | null, camera: FollowCamera | null, combat: CombatAudio | null = null): void {
    this.map = map; this.sfx = sfx; this.effects = effects; this.camera = camera; this.combat = combat;
  }

  private flame(wick: Wick): THREE.Vector3 { return this.point.set(wick.x, this.map.ground(wick.x, wick.z) + wick.lift + 0.33, wick.z); }
  private pitch(wick: Wick): number { return 0.85 + wick.seed * 0.4; }

  thrown(wick: Wick): void {
    this.combat?.play('keeper-effort', wick.grabX, wick.grabZ);
    this.sfx?.winter('throw',wick,.38,.9+wick.seed*.3,.065);
    this.sfx?.playAt('chirp', wick.x, wick.z, { volume: 0.35, rate: this.pitch(wick) * 1.15, minGap: 0.05 });
    buzz(6, 40);
  }

  landed(wick: Wick): void {
    this.sfx?.playAt('land', wick.x, wick.z, { volume: 0.3, rate: this.pitch(wick), minGap: 0.04 });
    this.effects?.patter(wick.x, this.map.ground(wick.x, wick.z), wick.z, 1);
  }

  joined(wick: Wick): void { this.sfx?.playAt('join', wick.x, wick.z, { volume: 0.22, rate: this.pitch(wick), minGap: 0.23 }); }

  /** Quiet character chirps. One shared gap keeps a crowd from becoming a chorus. */
  wickMoment(wick: Wick, moment: WickMoment): void {
    const voice = CHIRPS[moment];
    if (!voice) return;
    this.sfx?.playAt('chirp', wick.x, wick.z, { volume: voice[1], rate: voice[0] * this.pitch(wick), minGap: voice[2] });
  }

  coldBreath(wick: Wick): void {
    this.sfx?.playAt('puff',wick.x,wick.z,{volume:.23,rate:.82+.13*wick.seed,minGap:1.25});
  }

  kottarHit(wick: Wick): void {
    this.sfx?.playAt('thud',wick.x,wick.z,{volume:.48,rate:1.24,minGap:.16});
    this.sfx?.playAt('chirp',wick.x,wick.z,{volume:wick.hp ? .50:.86,rate:wick.hp?1.08:.77,minGap:.42});
  }

  snuffed(wick: Wick): void {
    const p = this.flame(wick);
    this.effects?.snuff(p.x, p.y, p.z);
    // Thrown into water: a hiss and a splash instead of a puff. A crowd going out at once (a gust) patters rather than
    // stacking one take a dozen times.
    const wet = !!this.map.surfaceWaterAt(wick.x, wick.z, 0.4);
    if (wet) { this.sfx?.playAt('sizzle', wick.x, wick.z, { volume: 0.7 }); this.effects?.splash(p.x, p.y - 0.3, p.z); }
    else this.sfx?.playAt('snuff', wick.x, wick.z, { volume: 0.7, rate: 0.9 + wick.seed * 0.2, minGap: 0.05 });
    this.listener.onSnuffed?.(wick);
  }

  relit(wick: Wick): void {
    const p = this.flame(wick);
    this.effects?.relight(p.x, p.y, p.z);
    if(wick.hurtGrace>2)this.sfx?.playAt('chime',wick.x,wick.z,{volume:.47,rate:1.18,minGap:.32});
    this.sfx?.playAt('relight', wick.x, wick.z, { volume: 0.6, rate: 0.95 + wick.seed * 0.15 });
    this.listener.onRelit?.(wick);
  }

  taken(wick: Wick): void {
    const p = this.flame(wick);
    this.effects?.taken(p.x, p.y, p.z);
    this.sfx?.playAt('taken', wick.x, wick.z, { volume: 0.9 });
    this.camera?.shake(0.35);
    buzz([30, 40, 60], 200);
    this.keeperReaction('gasp');
    this.listener.onTaken?.(wick);
  }

  /** A held Wick gone for good: a faint, far squeal from the dark it was carried into. */
  lost(wick: Wick): void {
    this.sfx?.playAt('taken', wick.x, wick.z, { volume: 0.45, rate: 0.75 });
    this.listener.onLost?.(wick);
  }

  freed(wick: Wick): void {
    const p = this.flame(wick);
    this.effects?.relight(p.x, p.y, p.z);
    if(wick.hurtGrace>2)this.sfx?.playAt('chime',wick.x,wick.z,{volume:.47,rate:1.18,minGap:.32});
    this.effects?.hatch(p.x, p.y, p.z);
    this.sfx?.playAt('relight', wick.x, wick.z, { volume: 0.8, rate: 1.15 });
    this.sfx?.playAt('chirp', wick.x, wick.z, { volume: 0.5, rate: 1.4, minGap: 0.1 });
    this.keeperReaction('cheer');
    this.listener.onFreed?.(wick);
  }


  /** The final battle's Snuffer: straw creaking to the tune, its sleeve's hiss, the fire taking its smoke, its swoop and its hush. */
  snufferCall(kind: SnufferCall, x: number, z: number): void {
    this.snufferFx[kind](x, z, this.map.ground(x, z));
    this.listener.onSnuffer?.(kind, x, z);
    this.combat?.snuffer(kind, x, z);
  }

  private readonly snufferFx: Record<SnufferCall, (x: number, z: number, y: number) => void> = {
    hear: (x, z) => { this.sfx?.playAt('crackle', x, z, { volume: 0.45, rate: 0.55, minGap: 1.5 }); },
    freeze: (x, z) => { this.sfx?.playAt('click', x, z, { volume: 0.5, rate: 0.6, minGap: 0.6 }); },
    sweepWindup: (x, z) => { this.sfx?.playAt('hiss', x, z, { volume: 0.8, rate: 1.4 }); buzz(15, 100); },
    sweep: (x, z, y) => { this.sfx?.playAt('swoop', x, z, { volume: 0.3, rate: 1.3 }); this.sfx?.playAt('gust', x, z, { volume: 0.5, rate: 1.2 }); this.effects?.dust(x, y, z, 1.2); this.camera?.shake(0.3); },
    // Its long arm: a creak of straw drawn far back, then the zip of it shooting out.
    grabWindup: (x, z) => { this.sfx?.playAt('crackle', x, z, { volume: 0.7, rate: 0.6 }); this.sfx?.playAt('hiss', x, z, { volume: 0.6, rate: 0.8 }); buzz(20, 100); },
    grab: (x, z, y) => { this.sfx?.playAt('zip', x, z, { volume: 1, rate: 1.2 }); this.sfx?.playAt('swoop', x, z, { volume: 0.3, rate: 1.6 }); this.effects?.dust(x, y, z, 1.6); this.camera?.shake(0.25); },
    snag: (x, z, y) => { this.sfx?.playAt('thud', x, z, { volume: 1, rate: 0.93 }); this.sfx?.playAt('boing', x, z, { volume: 0.5, rate: 0.7 }); for (let i = 0; i < 3; i++) this.effects?.dust(x, y, z, 1.8); this.camera?.shake(0.4); buzz([30, 20, 30], 120); },
    // Rolled through: it stumbles, overbalanced, its smoke thrown off.
    reel: (x, z, y) => { this.sfx?.playAt('boing', x, z, { volume: 0.6, rate: 0.55 }); this.sfx?.playAt('suck', x, z, { volume: 0.6, rate: 1.4 }); this.effects?.dust(x, y, z, 1.4); this.camera?.shake(0.25); this.keeperReaction('cheer'); },
    scorched: (x, z, y) => { this.sfx?.playAt('sizzle', x, z, { volume: 1 }); this.sfx?.playAt('shriek', x, z, { volume: 0.25, rate: 1.3 }); this.effects?.flare(x, y + 2, z, false); this.camera?.shake(0.5); buzz([40, 30, 40], 200); this.keeperReaction('cheer'); },
    exposed: (x, z) => { this.sfx?.playAt('crackle', x, z, { volume: 0.8, rate: 0.8 }); },
    // Crowing over its blow, its smoke forgotten (the cackle is a recorded clip: `CombatAudio`).
    gloat: (x, z) => { this.sfx?.playAt('crackle', x, z, { volume: 0.6, rate: 0.9 }); this.sfx?.playAt('boing', x, z, { volume: 0.35, rate: 1.3 }); },
    // Long without being bared, it has forgotten the fire (its smoke flickers toward the flames).
    forgot: (x, z) => { this.sfx?.playAt('suck', x, z, { volume: 0.35, rate: 1.2 }); },
    // Swarmed in mid-air: the smoke tears away as the crew weighs it down.
    topple: (x, z, y) => {
      this.sfx?.playAt('suck', x, z, { volume: 0.7, rate: 0.7 });
      this.effects?.strawBurst(x, y + 2.4, z, 0.55); this.effects?.fireSmoke(x, y + 1.8, z, 0.7, 0, 0);
      this.effects?.flare(x, y + 2.2, z, false); buzz(35, 100); this.keeperReaction('cheer');
    },
    // Down onto the ground on its back (`ToppleFall`): the whole weight of it, straw and dust bursting out from under it; then each bounce.
    thump: (x, z, y) => {
      this.sfx?.playAt('thud', x, z, { volume: 1, rate: 0.82 }); this.sfx?.playAt('crackle', x, z, { volume: 0.6, rate: 0.7 });
      this.effects?.strawBurst(x, y + 0.4, z, 1.1); for (let i = 0; i < 3; i++) this.effects?.dust(x, y, z, 2.4);
      this.camera?.shake(0.7); buzz([50, 30, 40], 140);
    },
    bounce: (x, z, y) => { this.sfx?.playAt('thud', x, z, { volume: 0.55, rate: 1.05, minGap: 0.15 }); this.effects?.dust(x, y, z, 1.4); this.camera?.shake(0.25); },
    getUp: (x, z, y) => { this.sfx?.playAt('gust', x, z, { volume: 0.7, rate: 0.9 }); this.sfx?.playAt('hiss', x, z, { volume: 0.6, rate: 0.6 }); this.effects?.dust(x, y, z, 2); this.camera?.shake(0.35); },
    // Clung to too long: it shudders, its fire flaring, a rising hiss... then slams them all off.
    shake: (x, z) => { this.sfx?.playAt('hiss', x, z, { volume: 0.8, rate: 0.75 }); this.sfx?.playAt('crackle', x, z, { volume: 0.7, rate: 1.25 }); this.camera?.shake(0.15); buzz(20, 100); },
    slam: (x, z, y) => {
      this.sfx?.playAt('swoop', x, z, { volume: 0.3, rate: 0.8 }); this.sfx?.playAt('thud', x, z, { volume: 0.35, rate: 0.97 });
      this.effects?.strawBurst(x, y, z, 1.2); this.effects?.flare(x, y + 1.6, z, false); this.effects?.dust(x, y, z, 2.2);
      this.camera?.shake(0.55); buzz([40, 20, 50], 160);
    },
    smoke: (x, z) => { this.sfx?.playAt('suck', x, z, { volume: 0.7, rate: 0.8 }); },
    rise: (x, z) => { this.sfx?.playAt('zip', x, z, { volume: 0.6, rate: 0.7 }); this.sfx?.playAt('hiss', x, z, { volume: 0.5, rate: 0.7 }); },
    dive: (x, z) => { this.sfx?.playAt('swoop', x, z, { volume: 1 }); },
    land: (x, z, y) => { this.sfx?.playAt('thud', x, z, { volume: 0.8, rate: 0.95 }); this.effects?.dust(x, y, z, 1.2); this.camera?.shake(0.35); },
    hushWindup: (x, z) => { this.sfx?.playAt('hiss', x, z, { volume: 0.6, rate: 0.55 }); },
    // Its draw (recorded, Oct 14 2026): a rasping breath in as it rears back, then the vortex of air rushing into its
    // maw, flames fluttering in it, gulped down. Both are cut short when it chokes.
    drawWindup: (x, z) => { this.sfx?.playAt('inhale', x, z, { volume: 0.8, rate: 0.9, group: 'drawBreath' }); buzz(25, 100); },
    draw: (x, z) => {
      this.sfx?.playAt('vortex', x, z, { volume: 1.3, rate: 0.85, group: 'draw' }); this.camera?.shake(0.3); buzz([30, 30, 30], 120);
    },
    // A Wick torn off its feet and sucked up into its maw: its squeak, the rush of it going (its gulp is the draw view's).
    swallow: (x, z, y) => {
      this.sfx?.playAt('chirp', x, z, { volume: 0.5, rate: 1.35, minGap: 0.08 }); this.sfx?.playAt('throw', x, z, { volume: 0.55, rate: 0.75, minGap: 0.08 });
      this.effects?.patter(x, y, z, 1); buzz(20, 80);
    },
    // A flame thrown down its throat as it drew: it chokes on its breath and coughs fire, its smoke torn away.
    choke: (x, z, y) => {
      this.sfx?.stopGroup('drawBreath'); this.sfx?.stopGroup('draw');
      this.sfx?.playAt('thud', x, z, { volume: 0.85, rate: 1.25 }); this.sfx?.playAt('puff', x, z, { volume: 1.5 });
      this.sfx?.playAt('crackle', x, z, { volume: 0.5, rate: 1.1 });
      this.effects?.flare(x, y + 5.4, z, false); this.effects?.fireSmoke(x, y + 5.2, z, 1.1, 0, 0); this.camera?.shake(0.45);
      buzz([40, 30, 40], 140); this.keeperReaction('cheer');
    },
    hush: () => { this.sfx?.play('gust', { volume: 0.9, rate: 0.8 }); this.sfx?.play('howl', { volume: 0.5, rate: 1.3 }); this.camera?.shake(0.2); },
    blaze: (x, z, y) => { this.sfx?.playAt('beacon', x, z, { volume: 0.8, rate: 1.25 }); this.sfx?.playAt('shriek', x, z, { volume: 0.3, rate: 1.1 }); this.effects?.flare(x, y + 2.2, z, true); this.camera?.shake(0.8); buzz([60, 40, 60, 40, 120], 200); this.keeperReaction('cheer'); },
    fizzle: (x, z, y) => { this.sfx?.playAt('sizzle', x, z, { volume: 0.45, rate: 1.5, minGap: 0.15 }); this.effects?.dust(x, y + 0.4, z, 0.6); },
    // It landed a blow on the Keeper: a cackle (the knock itself is `keeperStruck`).
    struck: (x, z) => { this.sfx?.playAt('chitter', x, z, { volume: 0.5, rate: 0.55, minGap: 1 }); },
    defeated: (x, z, y) => { this.sfx?.playAt('shriek', x, z, { volume: 0.3, rate: 0.7 }); this.sfx?.playAt('beacon', x, z, { volume: 0.9, rate: 0.8 }); this.effects?.flare(x, y + 2.2, z, true); this.camera?.shake(1); buzz([80, 40, 80, 40, 160], 300); },
  };

  /** A keepsake: found (a chime and a shower of gold), freed from its silk or nest, risen from the leaves to the tune, its silk struck. */
  keepsake(kind: KeepsakeCall, id: number, x: number, z: number): void {
    const y = this.map.ground(x, z);
    if (kind === 'found') {
      // Held up high, with its fanfare (the sparkles burst from the Keeper's hands as they raise it: `KeeperView.present`).
      this.sfx?.play('fanfare', { volume: 0.95 }); this.sfx?.playAt('pickup', x, z, { volume: 0.5, rate: 1.6 });
      this.effects?.hatch(x, y + 0.9, z);
      buzz([30, 30, 30, 30, 120], 150); this.keepsakeHeld(id); this.keeperReaction('present');
    } else if (kind === 'revealed') {
      // Up out of the leaves on the tune: a puff of leaves, a rising sparkle and a bright little chime.
      this.sfx?.playAt('kindled', x, z, { volume: 0.7, rate: 1.5 }); this.sfx?.playAt('chirp', x, z, { volume: 0.4, rate: 1.7 });
      this.effects?.leaves(x, y + 0.2, z, 0, 1); this.effects?.hatch(x, y + 0.6, z); this.effects?.flare(x, y + 0.9, z, false);
    } else if (kind === 'freed') {
      this.sfx?.playAt('pop', x, z, { volume: 0.8, rate: 1.1 }); this.sfx?.playAt('kindled', x, z, { volume: 0.6, rate: 1.2 });
      this.effects?.flare(x, y + 0.7, z, false);
    } else { this.sfx?.playAt('sizzle', x, z, { volume: 0.6, rate: 1.4, minGap: 0.1 }); this.effects?.burn(x, y + 0.5, z); }
    this.listener.onKeepsake?.(kind, id);
  }

  /** The Gloam's brood: a hiss as one hatches or a pack scouts in, a squeal as one takes a straggler, a pop as one burns. */
  brood(kind: BroodCall, x: number, z: number): void {
    const y = this.map.ground(x, z);
    switch (kind) {
      case 'hatch': this.sfx?.playAt('chitter', x, z, { volume: 0.4, rate: 1.6, minGap: 0.4 }); this.effects?.dust(x, y, z, 0.5); break;
      case 'scout': this.sfx?.playAt('chitter', x, z, { volume: 0.5, rate: 1.4, minGap: 1 }); break;
      // (The seizure itself sounds and shakes in `taken`: only the spiderling's own chitter here.)
      case 'grab': this.sfx?.playAt('chitter', x, z, { volume: 0.5, rate: 1.7 }); break;
      // (A squeak of the Wick let go: not a pop, which shares its minimum gap with the pop of the spiderling struck as it drops it.)
      case 'drop': this.sfx?.playAt('chirp', x, z, { volume: 0.45, rate: 1.25 }); break;
      case 'hiss': case 'pounce': case 'bite': this.broodAttack(kind, x, z); break;
      case 'pop':
        this.broodPop(x, y, z);
        break;
      case 'nest': this.sfx?.playAt('sizzle', x, z, { volume: 0.7, rate: 1.1, minGap: 0.1 }); this.effects?.burn(x, y + 0.6, z); break;
      case 'nestBurned':
        this.sfx?.playAt('crackle', x, z, { volume: 0.9, rate: 0.8 }); this.sfx?.playAt('shriek', x, z, { volume: 0.4, rate: 2.2 });
        this.effects?.flare(x, y + 0.6, z, true); this.camera?.shake(0.25);
        break;
    }
    this.listener.onBrood?.(kind);
  }

  /**
   * The Snuffer's crows: their calls, a raider's harsh call as it hangs over its Wick, the rush of its dive, wingbeats
   * and feathers when one takes or lets go of a Wick, a squawk and a burst of feathers when a thrown Wick knocks one out
   * of the air, and the whole flock calling as it scatters.
   */
  crows(kind: CrowCall, x: number, z: number, at?: number): void {
    const y = at ?? this.map.ground(x, z) + 2.5;
    switch (kind) {
      case 'arrive': this.sfx?.playAt('caw', x, z, { volume: 0.55, rate: 0.95 }); this.sfx?.playAt('flap', x, z, { volume: 0.4 }); break;
      case 'caw': this.sfx?.playAt('caw', x, z, { volume: 0.4, rate: 0.9 + Math.random() * 0.25, minGap: 1.2 }); break;
      case 'mark': this.sfx?.playAt('caw', x, z, { volume: 0.85, rate: 1.05 }); this.sfx?.playAt('flap', x, z, { volume: 0.55, rate: 1.15 }); break;
      case 'dive': this.sfx?.playAt('dive', x, z, { volume: 0.45, rate: 0.95 + Math.random() * 0.15 }); break;
      case 'grab': this.sfx?.playAt('caw', x, z, { volume: 0.7, rate: 0.85 }); this.sfx?.playAt('flap', x, z, { volume: 0.6, rate: 1.1 }); this.effects?.feathers(x, y, z, 4); break;
      case 'drop': this.sfx?.playAt('flap', x, z, { volume: 0.6, rate: 1.3 }); this.effects?.feathers(x, y, z, 6); break;
      case 'struck': this.crowStruck(x, y, z); break;
      case 'scatter': this.crowsScatter(x, z); break;
      case 'leave': this.sfx?.playAt('caw', x, z, { volume: 0.45, rate: 0.85 }); break;
    }
    this.listener.onCrows?.(kind);
  }

  /** A thrown Wick knocks a crow out of the air: its squawk, a thump and a scramble of wings, a burst of feathers. */
  private crowStruck(x: number, y: number, z: number): void {
    this.sfx?.playAt('squawk', x, z, { volume: 0.95 }); this.sfx?.playAt('flap', x, z, { volume: 0.7, rate: 1.4 }); this.sfx?.playAt('land', x, z, { volume: 0.35, rate: 1.3 });
    this.effects?.feathers(x, y, z, 16);
  }

  /** The last of the flock knocked down: the rest call to each other one after another as they make off. */
  private crowsScatter(x: number, z: number): void {
    for (let i = 0; i < 4; i++) this.sfx?.playAt('caw', x + (i - 1.5) * 3, z, { volume: 0.5 - i * 0.08, rate: 0.95 + i * 0.07, delay: i * 0.22 });
  }

  /** A spiderling's attack on the Keeper: a hiss as it rears (the warning), a chitter as it leaps, and its bite. */
  private broodAttack(kind: 'hiss' | 'pounce' | 'bite', x: number, z: number): void {
    if (kind === 'hiss') { this.sfx?.playAt('hiss', x, z, { volume: 0.6, rate: 1.9 }); this.sfx?.playAt('chitter', x, z, { volume: 0.45, rate: 1.8 }); }
    else this.sfx?.playAt('chitter', x, z, kind === 'pounce' ? { volume: 0.6, rate: 2.2 } : { volume: 0.7, rate: 1.4 });
  }

  private broodPop(x: number, y: number, z: number): void {
    this.combat?.play('brood-pop', x, z);
    this.sfx?.playAt('pop', x, z, { volume: 0.5, rate: 0.9, minGap: 0.05 }); this.sfx?.playAt('sizzle', x, z, { volume: 0.3, rate: 1.5, minGap: 0.05 });
    this.effects?.flare(x, y + 0.25, z, false); this.effects?.snuff(x, y + 0.3, z); buzz(25, 90);
  }

  /** A dodge roll: a scuff of the boots and a swish of the cloak. */
  keeperRolled(x: number, z: number, _dirX: number, _dirZ: number): void {
    this.combat?.play('keeper-effort', x, z);
    this.sfx?.winter('glide',{x,z},.56);
    this.sfx?.winter('snow',{x:x+_dirX*2,z:z+_dirZ*2},.28,.78,.1,.24);
    // CombatFx traces the actual skate path, including the release.
    buzz(12, 80);
  }

  /** Knocked flat: a thump, dust, the crew's alarm as they tumble, a shake and a buzz; `lost` Wicks puffing out. */
  keeperStruck(x: number, z: number, fromX: number, fromZ: number, lost: number): void {
    this.combat?.play('keeper-hurt', x, z);
    if (lost > 0) this.sfx?.playAt('snuff', x, z, { volume: Math.min(1, 0.55 + lost * 0.12), rate: 0.9 });
    const y = this.map.ground(x, z), length = Math.hypot(x - fromX, z - fromZ) || 1;
    this.sfx?.playAt('thud', x, z, { volume: 1, rate: 1.03 });
    this.sfx?.playAt('boing', x, z, { volume: 0.4, rate: 0.6 });
    this.effects?.dust(x, y, z, 1.6);
    this.effects?.skid(x, y, z, (x - fromX) / length, (z - fromZ) / length);
    this.camera?.shake(0.55);
    buzz([50, 30, 70], 200);
    this.keeperReaction('jolt');
    this.listener.onKeeper?.('struck');
  }

  /** A blow passed through a roll: a bright little glint round the Keeper. */
  keeperDodged(x: number, z: number): void {
    const y = this.map.ground(x, z);
    this.effects?.hatch(x, y + 0.6, z);
    this.sfx?.playAt('chirp', x, z, { volume: 0.35, rate: 1.6, minGap: 0.3 });
    this.listener.onKeeper?.('dodged');
  }

  hatched(wick: Wick): void {
    this.effects?.hatch(wick.fromX, this.map.ground(wick.fromX, wick.fromZ) + wick.fromLift + .24, wick.fromZ);
    this.sfx?.playAt('hatch', wick.fromX, wick.fromZ, { volume: 0.55, rate: this.pitch(wick), minGap: 0.05 });
  }

  clung(wick: Wick): void {
    this.combat?.hit(wick.x, wick.z);
    const p = this.flame(wick);
    this.effects?.burn(p.x, p.y, p.z);
    this.sfx?.playAt('cling', wick.x, wick.z, { volume: 0.25, minGap: 0.06 });
  }

  brambleCleared(barrier: Bramble): void {
    this.sfx?.playAt('pickup', barrier.x, barrier.z, { volume: 0.48, rate: 1.08 });
    this.listener.onBrambleCleared?.(barrier);
  }

  pickedUp(pumpkin: Pumpkin): void {
    const gift=pumpkin.id<TEACUP_ID;
    this.sfx?.playAt('pickup', pumpkin.x, pumpkin.z, { volume: gift ? .42 : .6, rate: 1.2-pumpkin.size*.15 });
    if(gift) {
      this.sfx?.winter('parcel',pumpkin,.24,1.2);
      this.sfx?.playAt('join',pumpkin.x,pumpkin.z,{volume:.27,rate:1.34-pumpkin.size*.12,minGap:.12});
    }
    else this.sfx?.playAt('chirp',pumpkin.x,pumpkin.z,{volume:.4,rate:1.3});
    this.listener.onPickedUp?.(pumpkin);
  }

  delivered(pumpkin: Pumpkin): void {
    const hearth = this.map.hearth;
    this.effects?.deliver(hearth.x, this.map.ground(hearth.x, hearth.z) + .54, hearth.z + HEARTH.mouth.forward);
    this.sfx?.winter('parcel',hearth,.58);
    this.sfx?.playAt('join',hearth.x,hearth.z,{volume:.52,rate:1.5});
    this.camera?.shake(.055 + pumpkin.size * .03);
    buzz(20, 120);
    this.keeperReaction('cheer');
    this.listener.onDelivered?.(pumpkin);
  }

  noThrow(): void { this.sfx?.play('nothrow', { volume: 0.4, minGap: 0.3 }); }

  gloamStep(x: number, z: number, strength: number): void {
    // Running and stalking bursts throw up visible puffs of dust and soil under the Gloam.
    this.effects?.dust(x, this.map.ground(x, z), z, 0.45 + strength * 0.75);
  }

  gloamCall(kind: GloamCall, x: number, z: number): void {
    if (kind === 'burn' || kind === 'banished') this.gloamBurn(kind === 'banished', x, z);
    else if (!this.gloamHunt(kind, x, z)) this.gloamFight(kind, x, z);
    this.combat?.gloam(kind, x, z);
    this.listener.onGloam?.(kind);
  }

  /**
   * Its hunt's calls (true when it was one): its chitter low and slow, so the big one never sounds like its brood, whose
   * is quick and high; a low sting as it arrives; the hiss of its strike and a rush of air as it springs; starting back
   * from a flame, a short sharp hiss and a skitter of feet; its charge and its bite; a falling hiss as it is driven off.
   */
  private gloamHunt(kind: GloamCall, x: number, z: number): boolean {
    const fn = this.gloamHuntFx[kind];
    if (!fn) return false;
    fn(x, z, this.map.ground(x, z));
    return true;
  }

  private readonly gloamHuntFx: Partial<Record<GloamCall, (x: number, z: number, y: number) => void>> = {
    watch: (x, z) => { this.sfx?.playAt('chitter', x, z, { volume: 0.6, rate: 0.68, minGap: 2 }); },
    arrive: (x, z) => { this.sfx?.playAt('chitter', x, z, { volume: 0.9, rate: 0.6, minGap: 2 }); this.sfx?.playAt('stinger', x, z, { volume: 0.25, rate: 0.55 }); },
    strike: (x, z, y) => { this.sfx?.playAt('hiss', x, z, { volume: 1 }); this.effects?.dust(x, y + 0.08, z, 0.9); buzz(15, 100); },
    lunge: (x, z, y) => { this.sfx?.playAt('swoop', x, z, { volume: 0.7, rate: 0.62 }); this.effects?.dust(x, y + 0.1, z, 1.45); },
    recoil: (x, z, y) => { this.sfx?.playAt('hiss', x, z, { volume: 0.6, rate: 1.35, minGap: 0.8 }); this.sfx?.playAt('chitter', x, z, { volume: 0.5, rate: 1.2, minGap: 0.8 }); this.effects?.dust(x, y + 0.08, z, 1.0); },
    charge: (x, z, y) => { this.sfx?.playAt('hiss', x, z, { volume: 1, rate: 0.85 }); this.sfx?.playAt('chitter', x, z, { volume: 0.9, rate: 0.72, minGap: 0.5 }); this.effects?.dust(x, y + 0.1, z, 1.6); this.camera?.shake(0.25); buzz([25, 40, 25], 150); },
    bite: (x, z, y) => { this.sfx?.playAt('hiss', x, z, { volume: 0.9, rate: 1.2 }); this.effects?.gloamSmash(x, y + 0.08, z, 0.95); this.camera?.shake(0.7); buzz([60, 30, 60], 220); },
    flee: (x, z, y) => { this.sfx?.playAt('chitter', x, z, { volume: 0.6, rate: 0.8, minGap: 1 }); this.sfx?.playAt('hiss', x, z, { volume: 0.4, rate: 0.7, minGap: 1 }); this.effects?.dust(x, y + 0.1, z, 1.3); },
  };

  /** Its fight: crashing into the thorns at its charge's end, springing up, landing, raging at a burned third, beaten, or deflecting a throw off its hide. */
  private gloamFight(kind: GloamCall, x: number, z: number): void {
    this.gloamFightFx[kind]?.(x, z, this.map.ground(x, z));
  }

  private readonly gloamFightFx: Partial<Record<GloamCall, (x: number, z: number, y: number) => void>> = {
    crash: (x, z, y) => {
      this.sfx?.playAt('thud', x, z, { volume: 1, rate: 0.95 });
      this.sfx?.playAt('crackle', x, z, { volume: 0.6, rate: 0.8 });
      this.effects?.gloamSmash(x, y + 0.12, z, 1.35);
      this.camera?.shake(0.55); buzz([50, 30, 50], 200);
    },
    pounce: (x, z, y) => {
      this.sfx?.playAt('swoop', x, z, { volume: 0.9, rate: 0.7 });
      this.sfx?.playAt('hiss', x, z, { volume: 0.8, rate: 0.9 });
      this.effects?.gloamSmash(x, y + 0.08, z, 0.85);
    },
    land: (x, z, y) => {
      this.sfx?.playAt('thud', x, z, { volume: 1, rate: 0.92 });
      this.effects?.gloamSmash(x, y + 0.1, z, 1.65);
      this.camera?.shake(0.65); buzz([60, 30, 40], 220);
    },
    rage: (x, z, y) => {
      this.sfx?.playAt('shriek', x, z, { volume: 0.6, rate: 0.75 });
      this.sfx?.playAt('chitter', x, z, { volume: 1, rate: 0.8 });
      this.sfx?.playAt('gust', x, z, { volume: 0.65, rate: 0.75 });
      this.effects?.flare(x, y + 1.4, z, false);
      this.effects?.gloamSmash(x, y + 0.12, z, 1.5);
      this.effects?.ash(x, y + 1.2, z, 1.8);
      this.camera?.shake(0.65); buzz([40, 40, 40, 40, 80], 300);
    },
    beaten: (x, z, y) => {
      this.sfx?.playAt('shriek', x, z, { volume: 0.75, rate: 0.6 });
      this.sfx?.playAt('beacon', x, z, { volume: 0.8, rate: 0.7 });
      this.effects?.flare(x, y + 1.6, z, true);
      this.effects?.gloamSmash(x, y + 0.12, z, 1.8);
      this.camera?.shake(0.9); buzz([80, 40, 80, 40, 160], 300);
    },
    repel: (x, z, y) => {
      this.sfx?.playAt('click', x, z, { volume: 0.55, rate: 0.65, minGap: 0.12 });
      this.sfx?.playAt('sizzle', x, z, { volume: 0.35, rate: 1.5, minGap: 0.12 });
      this.effects?.dust(x, y + 0.5, z, 0.7);
      this.effects?.ash(x, y + 0.5, z, 0.6);
    },
  };

  private gloamBurn(banished: boolean, x: number, z: number): void {
    this.sfx?.playAt('shriek', x, z, { volume: 0.45, rate: banished ? 0.8 : 1 });
    this.camera?.shake(banished ? 0.8 : 0.4); buzz([40, 30, 40], 200);
  }

  kindling(lantern: Lantern): void { this.sfx?.playAt('crackle', lantern.x, lantern.z, { volume: 0.6 }); }

  lanternLit(lantern: Lantern): void {
    const y = this.map.ground(lantern.x, lantern.z) + (lantern.beacon ? 2.4 : 2.0);
    this.effects?.flare(lantern.x, y, lantern.z, lantern.beacon);
    this.sfx?.winter('spark',lantern,.34,.84);
    this.sfx?.playAt(lantern.beacon ? 'beacon' : 'kindled', lantern.x, lantern.z, { volume: .68 });
    this.camera?.shake(lantern.beacon ? 0.6 : 0.15);
    buzz(lantern.beacon ? [60, 40, 60, 40, 120] : 25, 150);
    this.listener.onLanternLit?.(lantern);
  }

  /** Homes got their light back: a soft chime from each, and the night guide may remark on it. */
  homesWoke(homes: readonly number[], lantern: Lantern): void {
    for (const [i, index] of homes.entries()) {
      const home = HOMES[index];
      if(home&&i<3)this.sfx?.winter('star',home,.29/(1+i*.4),.88+i*.085,0,.18+i*.19);
    }
    this.listener.onHomesWoke?.(homes, lantern);
  }

  /**
   * A lane puzzle: each bell stone in turn rings a step up a major triad (C, E, G); a wrong one clunks and fizzles out;
   * each Wick onto a plate clicks a stone latch; the millstone thuds into its socket; a shrine opens with the triad and a
   * flare at its door.
   */
  puzzle(kind: PuzzleCall, x: number, z: number, note = 0): void {
    const y = this.map.ground(x, z);
    switch (kind) {
      case 'chime': this.sfx?.playAt('chime', x, z, { volume: 0.75, rate: [1, 1.26, 1.5, 2][note] ?? 1 }); this.effects?.flare(x, y + 1.1, z, false); break;
      case 'wrong': this.sfx?.playAt('nothrow', x, z, { volume: 0.7, rate: 0.7 }); this.sfx?.playAt('snuff', x, z, { volume: 0.5, rate: 0.8 }); break;
      case 'plate': this.sfx?.playAt('click', x, z, { volume: 0.6, rate: 0.7 + note * 0.06 }); break;
      case 'rolled': this.sfx?.playAt('thud', x, z, { volume: 1, rate: 0.95 }); this.effects?.dust(x, y + 0.1, z, 1.4); this.camera?.shake(0.15); break;
      case 'solved':
        this.sfx?.playAt('triad', x, z, { volume: 0.75 });
        this.sfx?.playAt('kindled', x, z, { volume: 0.7, rate: 0.9 }); this.effects?.flare(x, y + 0.8, z, true);
        this.listener.onPuzzleSolved?.(x, z);
        break;
    }
  }

  teacupLaunched(cup: Teacup): void {
    const moor = cup.moorings[0];
    this.effects?.splash(moor.x, cup.afloatY + 0.3, moor.z);
    this.sfx?.playAt('splash', moor.x, moor.z, { volume: 0.8, rate: 0.7 });
    this.sfx?.winter('parcel',moor,.46,1.13);
    this.listener.onTeacup?.('launched');
  }

  teacupBoarded(cup: Teacup): void {
    this.sfx?.playAt('wade', cup.x, cup.z, { volume: 0.5, rate: 0.85 });
    this.listener.onTeacup?.('boarded');
  }

  teacupLanded(cup: Teacup): void {
    this.sfx?.playAt('land', cup.x, cup.z, { volume: 0.45, rate: 0.9 });
    this.listener.onTeacup?.('landed');
  }

  splash(x: number, z: number): void {
    this.effects?.splash(x, this.map.ground(x, z), z);
    this.sfx?.playAt('splash', x, z, { volume: 0.55, minGap: 0.3 });
  }

  windRising(dirX: number, _dirZ: number): void {
    this.sfx?.play('howl', { volume: 0.85, pan: -dirX * 0.6 });
    this.listener.onWindRising?.();
  }

  gust(dirX: number, dirZ: number, blown: number): void {
    this.sfx?.play('gust', { volume: 0.95, pan: dirX * 0.5 });
    if (this.camera) this.effects?.leaves(this.camera.focus.x, this.camera.focus.y, this.camera.focus.z, dirX, dirZ);
    this.camera?.shake(0.12);
    this.listener.onGust?.(blown);
  }
}
