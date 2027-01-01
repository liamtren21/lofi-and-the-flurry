const TIMEOUT_MS = 8000;
export const BOARDS = ['heroes','fastest','family','memories'] as const;
export type BoardSlug = typeof BOARDS[number];

export interface BoardEntry {
  id: string;
  /** The score service's public id for the player (a hash), or null. */
  player: string | null;
  name: string;
  /** Points, seconds, rescues or memories. */
  score: number;
  /** Equal scores share a rank. */
  rank: number;
  night: number;
  lanterns: number;
}

/** One board as read: its top rows, how many players it holds, and the player's own row (null when not on it). */
export interface BoardView { rows: BoardEntry[]; total: number; mine: BoardEntry | null }

/** One finished night, as sent to the score service. */
export interface NightSubmission {
  submissionId: string;
  playerName: string;
  night: number;
  crew: number;
  gifts: number;
  rescued: number;
  seconds: number;
  lanterns: number;
  victory: boolean;

  keepsakes: number;
}

/** Where the night landed on each board; `improved` when it beat the player's own best there. */
export interface Placement { rank: number; improved: boolean }
export interface SubmitResult { player: string; boards: Partial<Record<BoardSlug, Placement>> }

/** A failed call; `retryable` when trying again later could work (offline, busy, rate limited). */
export class BoardError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); this.name = 'BoardError'; }
}

/** A name as it will be stored, or the reason it cannot be (the score service's own check). */
export { cleanName } from './score-rules.js';

export function newSubmissionId(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const numberOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** A row as the board function writes it, or null when it is not one. */
function toEntry(value: unknown): BoardEntry | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return null;
  return { id: value.id, player: typeof value.player === 'string' ? value.player : null, name: value.name, score: numberOf(value.score),
    rank: Math.max(1, numberOf(value.rank)), night: numberOf(value.night), lanterns: numberOf(value.lanterns) };
}

function toBoard(value: unknown): BoardView {
  const board = isRecord(value) ? value : {};
  const rows = (Array.isArray(board.rows) ? board.rows : []).map(toEntry).filter((entry): entry is BoardEntry => !!entry);
  return { rows, total: numberOf(board.total), mine: toEntry(board.mine) };
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(`/api/kottar${path}`, { ...init, signal: controller.signal,
      headers: { Accept: 'application/json', ...init.headers } });
  } catch { throw new BoardError('The leaderboard is out of reach.', true); } finally { clearTimeout(timer); }
}

/** Reads the boards and saves nights to them. */
export class LeaderboardClient {
  /**
   * Boards as they stand now (all of them unless `only`): each one's top `limit` rows (one per player: the service
   * keeps only each player's best), its size, and `player`'s own row with its rank. 
   */
  async boards(player: string | null, limit: number, only?: readonly BoardSlug[]): Promise<Partial<Record<BoardSlug, BoardView>>> {
    const response = await call('/boards', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_player: player && /^[0-9a-f]{32}$/.test(player) ? player : null, p_limit: limit, p_boards: only ?? null }) });
    if (!response.ok) throw new BoardError('The leaderboard could not be read.', response.status >= 500 || response.status === 429);
    const data: unknown = await response.json().catch(() => null);
    const boards = isRecord(data) && isRecord(data.boards) ? data.boards : {};
    const views: Partial<Record<BoardSlug, BoardView>> = {};
    for (const slug of BOARDS) if (slug in boards) views[slug] = toBoard(boards[slug]);
    return views;
  }

  /** Save a night to every board; resending the same submission returns what was saved the first time. */
  submit(night: NightSubmission, playerKey: string): Promise<SubmitResult> { return this.post({ ...night, playerKey }); }

  /** Change this player's name on every Kottar board. */
  rename(playerName: string, playerKey: string): Promise<SubmitResult> { return this.post({ action: 'rename', playerName, playerKey }); }

  private async post(body: Record<string, unknown>): Promise<SubmitResult> {
    const response = await call('/scores', { method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' } });
    let data: unknown = null;
    try { data = await response.json(); } catch { /* An empty or broken answer is handled below. */ }
    if (!response.ok || !isRecord(data) || typeof data.player !== 'string') {
      const message = isRecord(data) && typeof data.error === 'string' ? data.error : 'The night could not be saved.';
      throw new BoardError(message, response.status >= 500 || response.status === 429);
    }
    const boards: SubmitResult['boards'] = {};
    if (isRecord(data.boards)) {
      for (const slug of BOARDS) {
        const value = data.boards[slug];
        if (isRecord(value)) boards[slug] = { rank: numberOf(value.rank), improved: value.improved === true };
      }
    }
    return { player: data.player, boards };
  }
}
