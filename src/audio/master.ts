import type * as ENGINE from '@gnsx/genesys.js';

/**
 * One safety limiter on the Master bus output, so music, pops and a crowd pile-up can stack without
 * clipping. Web Audio's compressor adds automatic makeup gain; the trim after it takes that back.
 * Returns an undo that restores the engine's original wiring.
 */
export function installMasterLimiter(world: ENGINE.World): () => void {
  const master = world.globalAudioManager.getBus('Master'), listener = world.audioListener;
  if (!master || !listener) return () => undefined;
  const context = listener.context, output = listener.getInput();
  const limiter = context.createDynamicsCompressor(), trim = context.createGain();
  limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12;
  limiter.attack.value = 0.002; limiter.release.value = 0.15;
  trim.gain.value = 0.9;
  master.disconnect(output); master.connect(limiter); limiter.connect(trim); trim.connect(output);
  return () => {
    master.disconnect(limiter); trim.disconnect(); limiter.disconnect(); master.connect(output);
  };
}
