import type { NightOutcome } from '../game/director.js';
import { loadKeepsakes } from '../game/keepsake-book.js';
import type { ScoreKeeper } from '../leaderboard/scores.js';
import { releaseCanvas } from './capture.js';
import type { LeaderboardSheet } from './leaderboard.js';
import type { Report } from './report.js';
import { composeCard, encodeCard, shareCard } from './share.js';
import { coarsePointer } from '../input/coarse-pointer.js';

/** What the sharing needs of the game: its report, its boards and the night on show. */
export interface NightSharingHost {
  report(): Report | null;
  board(): LeaderboardSheet | null;
  /** The outcome the report shows now (a later one makes an earlier answer stale). */
  shown(): NightOutcome | null;
}

/**
 * An hour's end going out (out of `candle-crew.ts`, Oct 14 2026): its card composed while the photo is fresh, the
 * night saved to the boards and its placement put on the report, and SHARE handing the card to the device.
 */
export class NightSharing {
  private cardBlob: Blob | null = null;
  private sharing = false;

  constructor(private readonly host: NightSharingHost, private readonly scores: ScoreKeeper) {}

  /** A night ended: compose its card now (the photo is fresh) and save it to the boards. */
  ended(outcome: NightOutcome): void {
    this.cardBlob = null;
    const card = composeCard(outcome, outcome.photo);
    void encodeCard(card).then(blob => { if (this.host.shown() === outcome) this.cardBlob = blob; releaseCanvas(card); });
    // (Nothing is posted for a lost hour: every flame out, or the bell before its goal (TIME'S UP, Oct 15 2026, Ricardo:
    // "don't"); it is played again and posted then.)
    if (outcome.gameOver || outcome.retry) return;
    void this.scores.send({ night: outcome.night, crew: outcome.survivors, gifts: outcome.run?.pumpkins ?? 0,
      seconds: outcome.run?.seconds ?? 0, rescued: outcome.rescued, lanterns: outcome.lanterns, victory: outcome.victory,
      keepsakes: loadKeepsakes().size })
      .then(result => {
        this.host.board()?.invalidate();
        const report = this.host.report();
        if (this.host.shown() !== outcome || !report) return;
        if (!result) { report.notice('Saved for later. It will go up when the connection is back.', 5); return; }
        // (Turned away for good: it will not go up later, so the report promises nothing.)
        if (result === 'refused') { report.notice('The leaderboard could not accept this result.', 5); return; }
        const { heroes, fastest, family, memories } = result.boards;
        const parts = [heroes ? `#${heroes.rank} HEROES` : '', fastest ? `#${fastest.rank} FASTEST` : '',
          family ? `#${family.rank} FAMILY` : '', memories ? `#${memories.rank} MEMORIES` : ''].filter(Boolean);
        if (parts.length) report.setPlacement(parts.join(' · '), Object.values(result.boards).some(x=>x?.improved));
      });
  }

  /** SHARE pressed: the card out by whatever the device allows. False while one is still going (or nothing to share). */
  share(): boolean {
    const outcome = this.host.shown();
    if (!outcome || this.sharing) return false;
    const report = (): Report | null => this.host.report();
    this.sharing = true; report()?.setSharing(true);
    const blob = this.cardBlob;
    void shareCard(outcome, blob).then(({ result, copied }) => {
      if (result === 'downloaded') report()?.notice(copied ? 'Card saved · text copied' : 'Card saved!');
      else if (result === 'hold') {
        // Nothing could leave from here, but the card on screen is an image the device itself can save.
        report()?.showCard(blob);
        const touch = coarsePointer();
        report()?.notice(touch ? 'Hold the card to save it, then post it!' : 'Right-click the card to save it, then post it!', 7);
      } else if (result === 'failed') report()?.notice(copied ? 'Text copied · take a screenshot!' : 'Take a screenshot instead!');
    }).catch(() => report()?.notice('Take a screenshot instead!'))
      .finally(() => { this.sharing = false; report()?.setSharing(false); });
    return true;
  }
}
