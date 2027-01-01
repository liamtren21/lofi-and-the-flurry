import type { Life, WickScene } from './wick-life.js';
import type { Wick } from './wick.js';
import type { Target } from './wick-moments.js';
import { angleDelta, clamp } from '../util/math.js';

/** Quiet village behaviour, beneath authored reactions: warm their mittens and look up at their enormous host. */
export function villageWick(life: Life, wick: Wick, scene: WickScene | null, time: number, out: Target): void {
  const home = scene?.home;
  if (!home || wick.puppet || !wick.lit || life.speed > 0.25 || life.moment !== 'quiet' || life.alarm || life.called) return;
  if (wick.state !== 'idle' && wick.state !== 'follow') return;
  const dx = home.x - wick.x, dz = home.z - wick.z;
  if (dx * dx + dz * dz > 11 * 11) return;
  const turn = angleDelta(wick.heading, Math.atan2(dx, dz));
  const glance = Math.max(0, Math.sin(time * 0.55 + wick.seed * 17));
  out.yaw += clamp(turn, -0.65, 0.65) * glance * 0.45;
  out.eyeX = Math.sin(turn) * 0.012 * glance; out.eyeY = 0.012 * glance; out.eyeWeight = glance * 0.65;
  // A soft cup of the hands, then back to rest. Each candle has its own timing.
  const warm = Math.max(0, Math.sin(time * 0.7 + wick.seed * 23)) ** 3;
  out.armL += warm * 0.85; out.armR += warm * 0.75;
  out.spreadL -= warm * 0.22; out.spreadR -= warm * 0.22;
  out.pitch -= warm * 0.045;
  if (warm > 0.6) life.mood = 'happy';
}
