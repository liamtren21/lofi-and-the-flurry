import { releaseCanvas, requestFrame, shrinkToJpeg } from '../ui/capture.js';

/** The credits' frames of the night: one of play every `every` seconds with a crew of `crew` about, the last `plays` kept, `most` in all. */
const ALBUM = { every: 40, plays: 3, most: 10, crew: 6 } as const;
/** When the finale's moments are taken (seconds into it): the teacup crossing, the Heart home, the sills at dawn. */
const FINALE_SHOTS: readonly (readonly [string, number])[] = [['crossing', 13.4], ['home', 33.2], ['dawn', 39.5]];

/**
 * Frames of the player's night for the credits roll (`creditsScene`, Oct 14 2026): small JPEGs (object URLs), oldest
 * first; the last few of play and the battle's and the finale's moments, each taken a moment after it was asked for
 * (`owe`). A new run starts it empty (`clear`); a frame still encoding for an earlier run is dropped.
 */
export class NightAlbum {
  private readonly frames: { tag: string; url: string }[] = [];
  private readonly due: { tag: string; left: number }[] = [];
  private timer: number = ALBUM.every;
  private wasFighting = false;
  private readonly finaleTaken = new Set<string>();
  private run = 0;

  /** Its frames' URLs, oldest first (the credits show them). */
  get photos(): string[] { return this.frames.map(frame => frame.url); }

  /** Take a frame `seconds` from now (a moment of the fight). */
  owe(tag: string, seconds: number): void { this.due.push({ tag, left: seconds }); }

  /** Per frame of the night: now and then one of play with a crew about (`followers`), and the fight as it gets going. */
  night(dt: number, followers: number, fighting: boolean, quiet: boolean): void {
    this.timer -= dt;
    if (this.timer <= 0 && followers >= ALBUM.crew && quiet) { this.timer = ALBUM.every; this.remember('play'); }
    if (fighting && !this.wasFighting) this.owe('fight', 3.5);
    this.wasFighting = fighting;
  }

  /** Per frame: the frames owed, counted down on the game's own clock. */
  update(dt: number): void {
    for (let i = this.due.length - 1; i >= 0; i--) {
      const due = this.due[i];
      due.left -= dt;
      if (due.left > 0) continue;
      this.due.splice(i, 1);
      this.remember(due.tag);
    }
  }

  /** The finale `seconds` in: its moments (`FINALE_SHOTS`), each once a dawn (`dawn` starts one). */
  finale(seconds: number): void {
    for (const [tag, at] of FINALE_SHOTS) if (seconds > at && !this.finaleTaken.has(tag)) { this.finaleTaken.add(tag); this.remember(tag); }
  }

  dawn(): void { this.finaleTaken.clear(); }

  /** A new run: its album starts empty (the last run's credits had kept every frame of every run before). */
  clear(): void {
    while (this.frames.length) this.forget(0);
    this.due.length = 0; this.run++;
  }

  /** Keep the next drawn frame: small, as a JPEG; only the last few of play, `most` in all. */
  private remember(tag: string): void {
    const run = this.run;
    void requestFrame().then(frame => {
      if (!frame) return null;
      const url = shrinkToJpeg(frame);
      releaseCanvas(frame);
      return url;
    }).then(url => {
      if (!url) return;
      // (A new run began while it was encoding: it belongs to the old one.)
      if (run !== this.run) { URL.revokeObjectURL(url); return; }
      const frames = this.frames, plays = frames.filter(frame => frame.tag === 'play');
      if (tag === 'play' && plays.length >= ALBUM.plays) this.forget(frames.indexOf(plays[0]));
      frames.push({ tag, url });
      if (frames.length > ALBUM.most) this.forget(Math.max(0, frames.findIndex(frame => frame.tag === 'play')));
    });
  }

  /** Drop the `index`th frame (its blob goes with it). */
  private forget(index: number): void {
    const [frame] = this.frames.splice(index, 1);
    if (frame) URL.revokeObjectURL(frame.url);
  }
}
