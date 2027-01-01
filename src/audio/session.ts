/**
 * iOS Safari starts every page in the "ambient" audio session, and the phone's ring/silent switch mutes
 * ambient audio. Nothing looks wrong when it does: the AudioContext reports "running" and every sound
 * schedules and ends, but no sound comes out. That is "silent on my iPhone, fine everywhere else".
 *
 * Claiming the "playback" session lifts the page out of ambient: directly where Safari offers
 * navigator.audioSession, otherwise by keeping a silent (but unmuted) <audio> element playing, because iOS
 * picks the session from the media that is actually playing. Both must happen inside a user gesture.
 */
interface AudioSessionLike { type: string }

let keeper: HTMLAudioElement | null = null;
let keeperUrl: string | null = null;

export function holdPlaybackSession(): void {
  if (claimSessionType()) return;
  try {
    if (!keeper) {
      keeperUrl = silentLoopUrl();
      keeper = document.createElement('audio');
      keeper.src = keeperUrl; keeper.loop = true; keeper.preload = 'auto';
      keeper.setAttribute('playsinline', '');
    }
    if (keeper.paused) void keeper.play().catch(() => { /* Outside a gesture: the next tap tries again. */ });
  } catch { /* No media elements in this browser; nothing more to try. */ }
}

/** True once the page no longer needs a gesture to hold its session. */
export function holdingPlaybackSession(): boolean {
  return sessionType() === 'playback' || (!!keeper && !keeper.paused);
}

/** Let go while the page is hidden, so a silent loop never keeps a backgrounded game "playing". */
export function pausePlaybackSession(): void { keeper?.pause(); }

export function releasePlaybackSession(): void {
  keeper?.pause(); keeper?.removeAttribute('src'); keeper?.load(); keeper = null;
  if (keeperUrl) URL.revokeObjectURL(keeperUrl);
  keeperUrl = null;
}

function session(): AudioSessionLike | undefined {
  return (globalThis.navigator as (Navigator & { audioSession?: AudioSessionLike }) | undefined)?.audioSession;
}

function sessionType(): string | undefined {
  try { return session()?.type; } catch { return undefined; }
}

function claimSessionType(): boolean {
  const current = session();
  if (!current) return false;
  try {
    if (current.type !== 'playback') current.type = 'playback';
    return current.type === 'playback';
  } catch { return false; }
}

/** One second of 8-bit mono silence as a WAV file, for the keeper to loop. */
function silentLoopUrl(): string {
  const rate = 8000, length = rate, bytes = new ArrayBuffer(44 + length), view = new DataView(bytes);
  const ascii = (offset: number, text: string): void => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + length, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  ascii(36, 'data'); view.setUint32(40, length, true);
  new Uint8Array(bytes, 44).fill(128); // Unsigned 8-bit PCM: 128 is silence.
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
