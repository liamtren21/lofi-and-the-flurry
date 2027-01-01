import { NIGHT, WIND } from '../config.js';
import { Random } from '../util/random.js';

type WeatherState = 'calm' | 'rising' | 'blowing';

/**
 * Gusts of wind on the later nights. Each one howls for a few seconds first (time to ring the crew in close),
 * then blows: lit Wicks left out in the open are blown out.
 */
export class Weather {
  state: WeatherState = 'calm';
  stateTime = 0;
  /** Direction the wind blows toward. */
  dirX = 1;
  dirZ = 0;
  /** 0 calm … 1 full gust (presentation: sway, leaves, howl). */
  strength = 0;
  private readonly starts: number[] = [];
  private nextGust = 0;
  private random = new Random(1);

  /** Plan tonight's gusts as fractions of the night. */
  plan(night: number): void {
    this.state = 'calm'; this.stateTime = 0; this.strength = 0; this.nextGust = 0;
    this.starts.length = 0;
    this.random = new Random(4801 + night * 131);
    const count = WIND.gusts[Math.min(night - 1, WIND.gusts.length - 1)];
    for (let i = 0; i < count; i++) {
      // Spread across the middle of the night, clear of the opening and of the midnight bell.
      const span = (NIGHT.warningAt - 0.2) / count;
      this.starts.push(0.18 + span * i + this.random.range(0.15, 0.75) * span);
    }
  }

  get count(): number { return this.starts.length; }

  /** Advance; `progress` is the night's 0..1. Calls `rise` when a howl begins and `blow` when it hits. */
  step(dt: number, progress: number, rise: () => void, blow: () => void): void {
    this.stateTime += dt;
    if (this.state === 'calm') {
      this.strength = Math.max(0, this.strength - dt * 0.5);
      if (this.nextGust < this.starts.length && progress >= this.starts[this.nextGust]) {
        this.nextGust++;
        const angle = this.random.range(0, Math.PI * 2);
        this.dirX = Math.cos(angle); this.dirZ = Math.sin(angle);
        this.state = 'rising'; this.stateTime = 0;
        rise();
      }
    } else if (this.state === 'rising') {
      this.strength = Math.min(0.55, this.stateTime / WIND.warning * 0.55);
      if (this.stateTime >= WIND.warning) { this.state = 'blowing'; this.stateTime = 0; blow(); }
    } else {
      this.strength = 1 - Math.max(0, this.stateTime - WIND.blow * 0.6) / (WIND.blow * 0.4) * 0.6;
      if (this.stateTime >= WIND.blow) { this.state = 'calm'; this.stateTime = 0; }
    }
  }

  /** A fresh roll for who gets blown out. */
  roll = (): number => this.random.next();
}
