import { prefs } from '../game/prefs.js';
import { BoardError, LeaderboardClient, cleanName, newSubmissionId, type NightSubmission, type SubmitResult } from './client.js';

const ADJECTIVES = ['Merry', 'Little', 'Sleepy', 'Snowy', 'Cozy', 'Warm', 'Tiny', 'Quiet'];
const FRIENDS = ['Fir', 'Robin', 'Acorn', 'Star', 'Pine', 'Fox', 'Holly', 'Elf'];
/** Unsent nights kept for later; the service only keeps each player's best anyway. */
const OUTBOX = 5;

const isSubmission = (value: unknown): value is NightSubmission => typeof value === 'object' && value !== null
  && typeof (value as NightSubmission).submissionId === 'string' && typeof (value as NightSubmission).crew === 'number';

/**
 * The player's side of the leaderboards: their name, their nights on the way to the score service, and a small
 * outbox so a night played offline (or while the service was busy) is saved on a later visit.
 */
export class ScoreKeeper {
  readonly client = new LeaderboardClient();
  private sending: Promise<unknown> = Promise.resolve();
  private waitingOnline = false;
  private readonly onOnline = (): void => { this.waitingOnline = false; this.flush(); };
  /** The name, choice and id held in memory too, so a window without storage still keeps one identity all session. */
  private sessionName: string | null = null;
  private sessionChosen = false;
  private sessionPlayer: string | null = null;

  /** The name on the boards; a cosy default until the player sets one. */
  get name(): string {
    const saved = prefs.playerName();
    if (saved && !cleanName(saved).error) return saved;
    if (this.sessionName) return this.sessionName;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
    const name = this.sessionName = `${pick(ADJECTIVES)} ${pick(FRIENDS)}`;
    prefs.setPlayerName(name);
    return name;
  }

  /** Whether the player has chosen their own name (rather than wearing the default). */
  get named(): boolean { return this.sessionChosen || prefs.nameChosen(); }

  get player(): string | null { return prefs.playerId() ?? this.sessionPlayer; }

  /**
   * Save a night; resolves with where it landed, `refused` if the service turned it away for good (it is not kept), or
   * null if it is waiting in the outbox for the connection.
   */
  send(night: Omit<NightSubmission, 'submissionId' | 'playerName'>): Promise<SubmitResult | 'refused' | null> {
    const submission: NightSubmission = { ...night, submissionId: newSubmissionId(), playerName: this.name };
    prefs.setOutbox([...prefs.outbox().filter(isSubmission), submission].slice(-OUTBOX));
    const result = this.sending.then(() => this.deliver(submission));
    // The service answered: whatever an earlier hour left behind can go too. It did not: try again once the connection is back.
    this.sending = result.then(saved => { if (saved) this.flush(); else this.retryOnline(); }).catch(() => undefined);
    return result;
  }

  /** Resend whatever an earlier visit could not save. */
  flush(): void {
    for (const submission of prefs.outbox().filter(isSubmission)) this.sending = this.sending.then(() => this.deliver(submission)).catch(() => undefined);
  }

  /** Once the browser is back online, resend what is waiting. */
  private retryOnline(): void {
    if (this.waitingOnline || typeof window === 'undefined') return;
    this.waitingOnline = true;
    window.addEventListener('online', this.onOnline, { once: true });
  }

  dispose(): void {
    if (this.waitingOnline && typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
    this.waitingOnline = false;
  }

  /** A new name, on every board this player is on. */
  async rename(value: string): Promise<string | null> {
    const { value: name, error } = cleanName(value);
    if (error) return error;
    this.sessionName = name; this.sessionChosen = true;
    prefs.setPlayerName(name, true);
    if (!this.player) return null;
    try { await this.client.rename(name, prefs.playerKey()); return null; } catch (error) {
      return error instanceof BoardError ? error.message : 'Could not rename right now.';
    }
  }

  private async deliver(submission: NightSubmission): Promise<SubmitResult | 'refused' | null> {
    try {
      // The current name, in case it changed while this night waited.
      const result = await this.client.submit({ ...submission, playerName: this.name }, prefs.playerKey());
      this.sessionPlayer = result.player;
      prefs.setPlayerId(result.player);
      this.drop(submission.submissionId);
      return result;
    } catch (error) {
      // Refused for good (a bad night, say): no point keeping it, but say so: a real night refused means the game's rules
      // and the score service's (`score-rules.ts`) have drifted apart.
      if (error instanceof BoardError && !error.retryable) {
        console.warn('[scores] the score service refused a night:', error.message, submission);
        this.drop(submission.submissionId);
        return 'refused';
      }
      return null;
    }
  }

  private drop(id: string): void { prefs.setOutbox(prefs.outbox().filter(item => !isSubmission(item) || item.submissionId !== id)); }
}
