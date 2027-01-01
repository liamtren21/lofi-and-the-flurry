import type { SnufferBoss, SnufferCall } from '../snuffer/snuffer-boss.js';
import type { Narrator } from './narrator.js';

const LINES = [
  'snuffer.challenge', 'snuffer.phase.1', 'snuffer.phase.2', 'snuffer.tune.1', 'snuffer.tune.2',
  'snuffer.threat.1', 'snuffer.threat.2', 'snuffer.swarmed.1', 'snuffer.swarmed.2',
  'snuffer.darkness', 'snuffer.fire', 'snuffer.hunt', 'snuffer.stuck', 'snuffer.knock', 'snuffer.preen',
  'snuffer.miss.1', 'snuffer.miss.2', 'snuffer.shake', 'snuffer.swoop', 'snuffer.draw.1', 'snuffer.draw.2', 'snuffer.choke',
] as const;

/** The boss owns the battle's dialogue. Short reactions leave room for attacks, music and quiet. */
export class SnufferDialogue {
  private clock = 0;
  private next = 5;
  private readonly repeated = new Map<string, number>();

  constructor(private readonly narrator: Narrator) {}

  /** Its takes decoded ahead and kept while the last hour lasts (barks repeat through the fight); `release` lets them go. */
  prepare(): void { void this.narrator.preload(LINES, true); }
  release(): void { this.narrator.unpin(LINES); }
  begin(): void { this.clock = 0; this.next = 5; this.repeated.clear(); }
  afterScene(): void { this.next = this.clock + 5; }

  update(dt: number, boss: SnufferBoss): void {
    if (!boss.present || boss.state === 'defeated') return;
    this.clock += dt;
    // A player circling in silence still has a foe who is watching them. Never queue a stale attack call.
    if (this.clock > this.next + 12 && (boss.state === 'listen' || boss.state === 'retreat')) this.say('snuffer.hunt');
  }

  event(kind: SnufferCall): void {
    switch (kind) {
      case 'hear': this.say('snuffer.tune'); break;
      case 'sweepWindup': case 'grabWindup': this.say('snuffer.threat'); break;
      // Its draw: calling the crew in as it rears back, savouring the Wicks it swallows, and choking on one thrown down its
      // throat (Oct 14 2026, recorded for them).
      case 'drawWindup': this.say('snuffer.draw.1', true); break;
      case 'swallow': this.say('snuffer.draw.2', true); break;
      case 'choke': this.say('snuffer.choke', true); break;
      case 'snag': this.say('snuffer.stuck'); break;
      case 'reel': this.say('snuffer.miss'); break;
      case 'topple': this.say('snuffer.swarmed'); break;
      case 'shake': this.say('snuffer.shake'); break;
      case 'hushWindup': this.say('snuffer.darkness'); break;
      case 'scorched': this.say('snuffer.fire'); break;
      case 'rise': this.say('snuffer.swoop'); break;
      case 'struck': this.say('snuffer.knock'); break;
      // Crowing over its blows, bare: it says so (the cackle plays as a clip).
      case 'gloat': this.say('snuffer.preen', true); break;
      // Phase changes have their own short scene; defeat leaves the howl and the fire audible.
      default: break;
    }
  }

  /**
   * `now`: a moment that only lasts a breath (its gloat) speaks past the gap kept after the last line, not over one.
   * Subtitle cues work with or without a recorded take.
   */
  private say(id: string, now = false): void {
    if (!this.narrator.has(id)) return;
    if ((!now && this.clock < this.next) || this.clock < (this.repeated.get(id) ?? 0) || this.narrator.speaking || this.narrator.quietFor < (now ? 0.8 : 3.25)) return;
    const spoken = this.narrator.say(id, { priority: 'alert', tone: 'cold' });
    if (!spoken) return;
    // Leave actual silence after long takes, and let other reactions speak before this family repeats.
    this.next = this.clock + Math.max(7.5, this.narrator.length(spoken) + 3.25);
    this.repeated.set(id, this.clock + 28);
  }
}
