import { kottarKey } from '../util/kottar-key.js';
/** Per-device conveniences. Storage can be missing or throw (private windows, sandboxed frames): never required. */


function read(key: string): string | null {
  try { return globalThis.localStorage?.getItem(kottarKey(key)) ?? null; } catch { return null; }
}

function write(key: string, value: string): void {
  try { globalThis.localStorage?.setItem(kottarKey(key), value); } catch { /* Not persisted; the session still works. */ }
}

let sessionKey: string | null = null;

export const prefs = {
  muted(): boolean { return read('muted') === '1'; },
  setMuted(muted: boolean): void { write('muted', muted ? '1' : '0'); },
  /** Granny's narration in the night: 'full' (hints, lore and jokes) or 'story' (the story and the night's turns only). */
  narration(): 'full' | 'story' { return read('narration') === 'story' ? 'story' : 'full'; },
  setNarration(mode: 'full' | 'story'): void { write('narration', mode); },

  playerName(): string | null { const value = read('kottar-v1-playerName'); return value && Array.from(value).length <= 16 ? value : null; },
  setPlayerName(name: string, chosen = false): void { write('kottar-v1-playerName', name); if (chosen) write('kottar-v1-nameChosen', '1'); },
  nameChosen(): boolean { return read('kottar-v1-nameChosen') === '1'; },
  /** The score service's public id for this player (a hash), once a night has been saved. */
  playerId(): string | null { const value = read('kottar-v1-playerId'); return value && /^[0-9a-f]{32}$/.test(value) ? value : null; },
  setPlayerId(id: string): void { write('kottar-v1-playerId', id); },
  outbox(): unknown[] {
    try { const value: unknown = JSON.parse(read('kottar-v1-outbox') ?? '[]'); return Array.isArray(value) ? value : []; } catch { return []; }
  },
  setOutbox(items: readonly unknown[]): void { write('kottar-v1-outbox', JSON.stringify(items)); },

  /**
   * A random secret that makes this device one player on the boards; the score service only ever stores a hash of it.
   * Without storage it lasts the session.
   */
  playerKey(): string {
    const saved = read('kottar-v1-playerKey');
    if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
    if (!sessionKey) {
      const bytes = new Uint8Array(16); globalThis.crypto.getRandomValues(bytes);
      sessionKey = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      write('kottar-v1-playerKey', sessionKey);
    }
    return sessionKey;
  },
};
