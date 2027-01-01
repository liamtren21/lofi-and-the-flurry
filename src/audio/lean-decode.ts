import * as ENGINE from '@gnsx/genesys.js';
import { lowMemory } from '../render/memory-budget.js';

/**
 * Decode audio for keeping: on a phone or tablet (`lowMemory`) at `rate` samples a second instead of the context's
 * (48 kHz on iOS), the buffer resampled once by an offline context and played back resampled again, unheard on a
 * phone's speaker (Oct 16 2026 memory review: decoded audio was 89 MB in the last hour, and on iOS it counts against the
 * tab like everything else: Granny's and the thief's lines at 24 kHz, the music box and the recorded effects at 32 kHz).
 * Elsewhere, or where a browser will not make an offline context at that rate, the context's own decode.
 */
export async function decodeLean(context: BaseAudioContext, data: ArrayBuffer, rate: number): Promise<AudioBuffer> {
  const offline = lowMemory() && rate < context.sampleRate ? decoder(rate) : null;
  // (A failed decode has consumed the data on some browsers: decode a copy, keep the original for the fallback.)
  if (offline) { try { return await offline.decodeAudioData(data.slice(0)); } catch { /* the context's own below */ } }
  return context.decodeAudioData(data);
}

/** One offline context a rate, never rendered: it only decodes (null where it cannot be made at that rate). */
const DECODERS = new Map<number, OfflineAudioContext | null>();
function decoder(rate: number): OfflineAudioContext | null {
  if (!DECODERS.has(rate)) {
    let offline: OfflineAudioContext | null = null;
    try { offline = typeof OfflineAudioContext === 'undefined' ? null : new OfflineAudioContext(1, 1, rate); } catch { offline = null; }
    DECODERS.set(rate, offline);
  }
  return DECODERS.get(rate) ?? null;
}

/**
 * Fetch and decode a project sound here (`decodeLean` at `rate`), not through the engine's sound loader, which decodes at
 * the context's rate and keeps its own copy in its cache. Resolved as the engine resolves its own. Null when the fetch fails.
 */
export async function loadLean(context: BaseAudioContext, path: string, rate: number): Promise<AudioBuffer | null> {
  const url = (await ENGINE.resolvePath(ENGINE.AssetPath.fromString(path))).getResolvedPath();
  const response = await fetch(url);
  if (!response.ok) return null;
  return decodeLean(context, await response.arrayBuffer(), rate);
}
