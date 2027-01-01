import * as ENGINE from '@gnsx/genesys.js';
import { cinema, handheld, lightMode, safeGraphics } from '../render/device-tier.js';
import { ensureObservedRendererSize } from '../render/engine-guards.js';

export const MAX_DRAWING_PIXELS = 2560 * 1440;
export const DESKTOP_MAX_DPR = 1.5;
export const HANDHELD_MAX_DPR = 1;

const STEPS = [1.5, 1.25, 1, 0.85, 0.7];
const WINDOW = 90;
/**
 * A frame that missed 60 Hz (seconds, past a 60 Hz frame's 16.7 ms with room for timer jitter), and how many of a
 * window's frames may miss before the resolution steps down (Oct 13 2026: on a Retina Mac at 1.5 the garden's GPU
 * frame was 17.8 ms, so frames alternated 16.7 and 33.3 ms; the median stayed at 16.7 ms and the game stuttered at
 * about 50 fps without the old rule, "below 45 fps on the median frame", ever stepping in).
 */
const MISSED = 0.0205;
const MISSES = 0.2;
/** Frame times a system refresh cap produces (low-power modes run the page at 30 Hz): even, and no GPU load explains them. */
const CAPS = [1 / 30, 1 / 20];
/**
 * Seconds before another step is tried after one that made nothing faster: those frames were not the GPU's (a busy
 * CPU, as on a slow phone with a big crew: Oct 13 2026, stepping on regardless took a throttled phone down to 0.7 and
 * its reallocations stuttered on top). After `GIVE_UP` such steps it stops trying.
 */
const RESTRAIN = 90;
const GIVE_UP = 2;

interface QueueBackend {
  device?: { queue?: { onSubmittedWorkDone?: () => Promise<void> } };
}

/** Computes a capped pixel ratio bounded by device class and the 1440p total drawing-buffer pixel budget. */
export function computeCappedPixelRatio(
  cssWidth: number,
  cssHeight: number,
  deviceRatio: number,
  isHandheld: boolean,
): number {
  const maxDpr = cinema ? 1.5 : safeGraphics ? .65 : lightMode ? .85 : isHandheld ? HANDHELD_MAX_DPR : DESKTOP_MAX_DPR;
  const baseRatio = Math.min(Math.max(0.5, deviceRatio || 1), maxDpr);
  const cssPixels = Math.max(1, cssWidth) * Math.max(1, cssHeight);
  const pixels=cinema ? 1920*1080 : safeGraphics ? 960*540 : lightMode ? 1280*720 : MAX_DRAWING_PIXELS;
  const budgetRatio = Math.sqrt(pixels / cssPixels);
  return Math.max(lightMode ? .125 : .5, Math.min(baseRatio, budgetRatio));
}

/**
 * Keeps play smooth: if too many frames miss 60 Hz over a sustained stretch of play (`MISSES` of them), or the median
 * frame is slow, render at a lower resolution. Every step is a trial: if the next stretch is no faster (as many frames
 * missing, no quicker median), fewer pixels were not the answer and the step is undone; on frames sitting exactly on a
 * refresh cap for good (the display is capped), otherwise for a while (`RESTRAIN`: the CPU is the busy one), and for
 * good after `GIVE_UP` of those. It never steps back up on its own, so it never oscillates.
 *
 * Mid-session resolution changes are fenced behind `device.queue.onSubmittedWorkDone()` so render targets never resize
 * while a frame's GPU commands are in flight, and desktop Retina viewports stay capped within `MAX_DRAWING_PIXELS`.
 */
export class QualityGovernor {
  private readonly samples = new Float64Array(WINDOW);
  private readonly sorted = new Float64Array(WINDOW);
  private readonly isHandheld: boolean;
  private sampleCount = 0;
  private level: number;
  private cooldown = 2;
  private readonly initialLevel: number;
  private stableSeconds = 0;
  private recoveryDelay = 0;
  /** The step being tried: the level, missed frames and median from before it, and whether those frames sat on a cap. */
  private trial: { level: number; misses: number; median: number; capLike: boolean } | null = null;
  /** Fewer pixels did not help (a refresh cap, or a busy CPU twice over): the resolution stays where it is. */
  private capped = false;
  /** Seconds until a step may be tried again after one that made nothing faster, and how many have not. */
  private restrained = 0;
  private failed = 0;
  private cssWidth = 1280;
  private cssHeight = 720;
  private appliedRatio = 0;
  private applyInFlight = false;
  private pendingApply = false;
  private disposed = false;
  private observer: ResizeObserver | null = null;

  constructor(private readonly world: ENGINE.World) {
    this.isHandheld = appleHandheld() || handheld();
    ensureObservedRendererSize(world);

    const host = world.gameContainer;
    if (host) {
      this.cssWidth = Math.max(1, Math.floor(host.clientWidth || 1280));
      this.cssHeight = Math.max(1, Math.floor(host.clientHeight || 720));
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(entries => {
          const rect = entries[entries.length - 1]?.contentRect;
          if (!rect) return;
          const nextW = Math.floor(rect.width);
          const nextH = Math.floor(rect.height);
          if (nextW > 0 && nextH > 0 && (nextW !== this.cssWidth || nextH !== this.cssHeight)) {
            this.cssWidth = nextW;
            this.cssHeight = nextH;
            if (Math.abs(this.targetRatio() - this.appliedRatio) > 0.005) this.scheduleApply();
          }
        });
        this.observer.observe(host);
      }
    }

    // iPhone and iPad draw at 1 device pixel per CSS pixel, Retina or not (Ricardo, 11 Nov 2026);
    // desktop 4K/5K viewports stay within the 1440p drawing-buffer pixel budget.
    const ideal = cinema ? 1.5 : computeCappedPixelRatio(this.cssWidth, this.cssHeight, globalThis.devicePixelRatio || 1, this.isHandheld);
    this.level = STEPS.findIndex(step => step <= ideal + 0.001);
    if (this.level < 0) this.level = STEPS.length - 1;
    this.initialLevel = this.level;
    this.commitApply();
  }

  /** Current effective pixel ratio applied to the renderer. */
  get pixelRatio(): number { return this.appliedRatio; }

  /** One frame (raw wall-clock seconds, unclamped). Only frames of play count (`playing`). */
  sample(frameSeconds: number, playing: boolean): void {
    if (cinema || !playing || this.disposed) return;
    const clamped = Math.min(frameSeconds, 0.25);
    if (clamped > 0) { this.cooldown -= clamped; this.restrained -= clamped; this.recoveryDelay -= clamped; }
    if (this.cooldown > 0 || frameSeconds <= 0 || frameSeconds > 0.25) return;
    this.samples[this.sampleCount++] = frameSeconds;
    if (this.sampleCount < WINDOW) return;
    this.sampleCount = 0;
    const sorted = this.sorted;
    sorted.set(this.samples);
    sorted.sort();
    const median = sorted[WINDOW >> 1];
    const misses = sorted.length - lowerBound(sorted, MISSED);
    const trial = this.trial;
    this.trial = null;
    if (trial && misses > trial.misses * 0.75 && median > trial.median * 0.92) {
      this.level = trial.level; this.scheduleApply(); this.cooldown = 2.5;
      if (trial.capLike || ++this.failed >= GIVE_UP) this.capped = true; else this.restrained = RESTRAIN;
      return;
    }
    // Below ~45 fps on the median frame, or more than one frame in five missing 60 Hz (a stutter the median hides):
    // try a step down and give the new resolution time to settle.
    const slow = median > 1 / 45 || misses > WINDOW * MISSES;
    // Restore detail after sustained headroom. A failed recovery must not
    // repeatedly reallocate the backbuffer at the edge of the GPU budget.
    this.stableSeconds = median <= .0175 && misses <= 2
      ? this.stableSeconds + median * WINDOW : 0;
    if (this.stableSeconds >= 16 && !trial) {
      this.capped = false; this.failed = 0; this.restrained = 0;
      if (this.level > this.initialLevel && this.recoveryDelay <= 0) {
        this.level--; this.stableSeconds = 0; this.recoveryDelay = 60;
        this.scheduleApply(); this.cooldown = 2.5;
        return;
      }
    }
    if (!slow || this.level >= STEPS.length - 1 || this.restrained > 0) return;
    const capLike = sorted[Math.floor(WINDOW * 0.9)] - sorted[Math.floor(WINDOW * 0.1)] < 0.003 && CAPS.some(cap => Math.abs(median - cap) < 0.0025);
    if (this.capped) return;
    this.trial = { level: this.level, misses, median, capLike };
    this.level++; this.scheduleApply(); this.cooldown = 2.5;
  }

  dispose(): void {
    this.disposed = true;
    this.pendingApply = false;
    this.observer?.disconnect();
    this.observer = null;
  }

  private targetRatio(): number {
    const budgetCap = computeCappedPixelRatio(this.cssWidth, this.cssHeight, STEPS[0], this.isHandheld);
    return Math.min(STEPS[this.level], budgetCap);
  }

  private scheduleApply(): void {
    if (this.disposed) return;
    this.pendingApply = true;
    if (this.applyInFlight) return;
    this.applyInFlight = true;

    const renderer = this.world.getRenderer?.();
    const webgpu = renderer?.asWebGPU?.() as { backend?: QueueBackend } | null | undefined;
    const fence = webgpu?.backend?.device?.queue?.onSubmittedWorkDone?.();
    const finish = (): void => {
      this.applyInFlight = false;
      if (this.disposed || !this.pendingApply) return;
      this.pendingApply = false;
      this.commitApply();
    };
    if (fence) {
      void fence.then(finish, finish);
    } else {
      finish();
    }
  }

  private commitApply(): void {
    const ratio = this.targetRatio();
    this.appliedRatio = ratio;
    ENGINE.CVarManager.setValue('r.ScreenPercentage', Math.round(ratio * 100));
    const renderer = this.world.getRenderer?.();
    renderer?.setPixelRatio(ratio);
  }
}

/** The index of the first value in sorted `values` at or above `value`. */
function lowerBound(values: ArrayLike<number>, value: number): number {
  let low = 0, high = values.length;
  while (low < high) { const mid = (low + high) >> 1; if (values[mid] < value) low = mid + 1; else high = mid; }
  return low;
}

/** iPhone, iPod touch and iPad (iPadOS reports a Mac user agent, with touch points). */
export function appleHandheld(): boolean {
  if (typeof navigator === 'undefined') return false;
  const agent = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}
