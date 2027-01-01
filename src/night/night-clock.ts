import { NIGHT } from '../config.js';
import { hourOf } from '../story/hours.js';

/** One hour of Halloween night (a round of the game), in real seconds that depend on which hour it is. */
export class NightClock {
  night = 1;
  elapsed = 0;
  duration: number = NIGHT.durations[0];
  running = false;

  start(night: number): void {
    this.night = night;
    this.elapsed = 0;
    this.duration = NIGHT.durations[Math.min(night - 1, NIGHT.durations.length - 1)];
    this.running = true;
  }

  step(dt: number): void { if (this.running) this.elapsed = Math.min(this.duration, this.elapsed + dt); }

  /** 0 as the hour starts, 1 when the bell strikes the next. */
  get progress(): number { return this.elapsed / this.duration; }
  get finished(): boolean { return this.elapsed >= this.duration; }

  /** Clock minutes into the hour, for the HUD (snapped to five minutes, like an old clock face). */
  get minutes(): number { return Math.min(55, Math.floor(this.progress * 60 / 5) * 5); }

  /** "7:05 PM" … "11:55 PM" (made again only when it changes: twelve times an hour). */
  get label(): string {
    const minutes = this.minutes;
    if (minutes !== this.labelMinutes || this.night !== this.labelNight) {
      this.labelMinutes = minutes; this.labelNight = this.night;
      const total = hourOf(this.night) * 60 + minutes, hour = Math.floor(total / 60) % 24, minute = total % 60;
      const display = hour % 12 === 0 ? 12 : hour % 12;
      this.labelText = `${display}:${String(minute).padStart(2, '0')} ${hour >= 12 && hour < 24 ? 'PM' : 'AM'}`;
    }
    return this.labelText;
  }
  private labelMinutes = -1;
  private labelNight = -1;
  private labelText = '';
}
