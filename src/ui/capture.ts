import { PHOTO } from './share.js';

type Waiter = (frame: HTMLCanvasElement | null) => void;
const waiters: Waiter[] = [];
/** Widest copy kept: the card shows the photo 900 px wide, so a half more is plenty. */
const MAX_WIDTH = 1350;

/** Ask for a copy of the next rendered frame (the share card's photo); null if none arrives within a second. */
export function requestFrame(): Promise<HTMLCanvasElement | null> {
  return new Promise(resolve => {
    const waiter: Waiter = frame => { clearTimeout(timeout); resolve(frame); };
    const timeout = setTimeout(() => { waiters.splice(waiters.indexOf(waiter) >>> 0, 1); resolve(null); }, 1000);
    waiters.push(waiter);
  });
}

/**
 * A small JPEG of a captured frame (`width` pixels wide), as an object URL for an <img> (revoke it when done): the
 * credits' frames of the night (`Director`'s album), kept as compressed blobs, not canvases (iOS caps canvas memory).
 * Encoded off the render task (`toBlob`: `toDataURL` encoded on it, 3-8 ms every time). Null if the browser cannot.
 */
export function shrinkToJpeg(source: HTMLCanvasElement, width = 640, quality = 0.8): Promise<string | null> {
  if (source.width <= 0 || source.height <= 0) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(width, source.width); canvas.height = Math.max(1, Math.round(source.height * canvas.width / source.width));
  const context = canvas.getContext('2d');
  try { if (!context) throw new Error('no 2d context'); context.drawImage(source, 0, 0, canvas.width, canvas.height); } catch { releaseCanvas(canvas); return Promise.resolve(null); }
  return new Promise(resolve => canvas.toBlob(blob => { releaseCanvas(canvas); resolve(blob ? URL.createObjectURL(blob) : null); }, 'image/jpeg', quality));
}

/** Free a canvas's pixels now: iOS caps total canvas memory and does not always wait for garbage collection. */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (canvas) { canvas.width = 0; canvas.height = 0; }
}

/**
 * Called by the game loop straight after it renders, while the canvas still holds the frame:
 * WebGPU and WebGL both discard the drawing buffer once the task that rendered it ends.
 */
export function fulfilFrame(source: HTMLCanvasElement | null | undefined): void {
  if (!waiters.length) return;
  let copy: HTMLCanvasElement | null = null;
  if (source && source.width > 0 && source.height > 0) {
    // Only the middle of the screen, in the card's proportions, reaches the card: copying all of a high-density
    // screen every few seconds would hold tens of megabytes of canvas for nothing.
    const aspect = PHOTO.w / PHOTO.h;
    let sw = source.width, sh = sw / aspect;
    if (sh > source.height) { sh = source.height; sw = sh * aspect; }
    const scale = Math.min(1, MAX_WIDTH / sw);
    copy = document.createElement('canvas');
    copy.width = Math.max(1, Math.round(sw * scale)); copy.height = Math.max(1, Math.round(sh * scale));
    // A browser out of canvas memory hands back no context: that is a failed capture, not a blank photo.
    const context = copy.getContext('2d');
    try { if (context) context.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, copy.width, copy.height); else copy = null; } catch { copy = null; }
  }
  // Each waiter gets a canvas of its own (the share card's photo and the album's frame can ask in the same frame, and
  // the album lets its canvas go once it is encoded: shared, the photo went blank and the card lost it).
  const asked = waiters.splice(0), frames = asked.map((_, i) => i === 0 || !copy ? copy : another(copy));
  asked.forEach((resolve, i) => resolve(frames[i]));
}

/** A copy of a captured frame (null if the browser has no canvas memory left for it). */
function another(frame: HTMLCanvasElement): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width; canvas.height = frame.height;
  const context = canvas.getContext('2d');
  try { if (!context) throw new Error('no 2d context'); context.drawImage(frame, 0, 0); return canvas; } catch { releaseCanvas(canvas); return null; }
}
