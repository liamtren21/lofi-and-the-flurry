import type { NightOutcome } from '../game/director.js';
import { tollTitle, tollWord } from '../story/hours.js';

const WIDTH = 1080, HEIGHT = 1350;
/** Where the run's frame sits on the card; capture.ts keeps only that much of the screen. */
export const PHOTO = { x: 90, y: 190, w: 900, h: 760 };
const GOLD = '#ffd58a', WAX = '#f6e7c8', DEEP = '#5a2810';
const FONT = '"KottarBaloo", ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif';

const GAME_URL = '';


/** `hold`: nothing could be shared or saved from here, so the player is told to press and hold (or right-click) the card. */
type ShareResult = 'shared' | 'downloaded' | 'hold' | 'cancelled' | 'failed';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Warm glowing lettering, shrunk until it fits. */
function glowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, maxWidth = WIDTH - 120): void {
  let font = size;
  ctx.font = `700 ${font}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && font > 24) { font -= 4; ctx.font = `700 ${font}px ${FONT}`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.save();
  ctx.shadowColor = 'rgba(255, 140, 50, 0.65)'; ctx.shadowBlur = font * 0.45;
  ctx.fillStyle = DEEP; ctx.fillText(text, x, y + font * 0.06);
  ctx.fillStyle = fill; ctx.fillText(text, x, y);
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y - size * .42);
  ctx.shadowColor = '#ffc652'; ctx.shadowBlur = 14;
  ctx.fillStyle = GOLD; ctx.beginPath();
  for (let i=0; i<10; i++) {
    const radius = size * (i%2 ? .48 : 1), a = i*Math.PI/5;
    ctx.lineTo(Math.sin(a)*radius, -Math.cos(a)*radius);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

const cameHome = (count: number): string => `${count} KOTTAR CAME HOME`;

function headline(outcome: NightOutcome): string {
  if (outcome.gameOver) return 'THE KOTTAR LOST THEIR GLOW';
  if (outcome.victory) return `DAWN · ${cameHome(outcome.survivors)}`;
  return `${tollTitle(outcome.night)} · ${cameHome(outcome.survivors)}`;
}

function storyLine(outcome: NightOutcome): string {
  const parts = [`${outcome.pumpkins} gift${outcome.pumpkins === 1 ? '' : 's'} home`, `${outcome.lanterns} of ${outcome.totalLanterns} lanterns lit`];
  if (outcome.taken > 0) parts.push(`${outcome.taken} Kottar carried off`);
  return parts.join('  ·  ');
}

/**
 * The night's card: a frame from the run under the logo, the headline and the night's story. It is what SHARE
 * sends. Null when the browser cannot give us a canvas; the caller owns the canvas.
 */
export function composeCard(outcome: NightOutcome, photo: HTMLCanvasElement | null): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    drawCard(ctx, outcome, photo);
    return canvas;
  } catch { return null; }
}

function drawCard(ctx: CanvasRenderingContext2D, outcome: NightOutcome, frame: HTMLCanvasElement | null): void {
  const background = ctx.createRadialGradient(WIDTH / 2, HEIGHT * 0.95, 40, WIDTH / 2, HEIGHT * 0.6, HEIGHT * 0.9);
  background.addColorStop(0, outcome.victory ? '#5a3a46' : '#3a1d0e'); background.addColorStop(0.45, '#12101a'); background.addColorStop(1, '#05060a');
  ctx.fillStyle = background; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  glowText(ctx, 'KOTTAR', WIDTH / 2, 138, 112, GOLD);

  // A frame from the run, cropped around the middle of the screen.
  const photo = PHOTO;
  ctx.save(); roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 36); ctx.clip();
  ctx.fillStyle = '#0b0a10'; ctx.fillRect(photo.x, photo.y, photo.w, photo.h);
  if (frame) {
    const aspect = photo.w / photo.h;
    let sw = frame.width, sh = frame.width / aspect;
    if (sh > frame.height) { sh = frame.height; sw = sh * aspect; }
    ctx.drawImage(frame, (frame.width - sw) / 2, (frame.height - sh) / 2, sw, sh, photo.x, photo.y, photo.w, photo.h);
  }
  ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(255, 150, 60, 0.6)'; ctx.shadowBlur = 30;
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255, 210, 140, 0.75)'; roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 36); ctx.stroke();
  ctx.restore();

  glowText(ctx, headline(outcome), WIDTH / 2, 1060, 70, outcome.gameOver ? '#ff9a7a' : GOLD);
  star(ctx, 74, 1048, 26); star(ctx, WIDTH - 74, 1048, 26);
  ctx.textAlign = 'center'; ctx.fillStyle = WAX;
  ctx.font = `600 36px ${FONT}`;
  const story = storyLine(outcome);
  let size = 36;
  while (ctx.measureText(story).width > WIDTH - 120 && size > 22) { size -= 2; ctx.font = `600 ${size}px ${FONT}`; }
  ctx.fillText(story, WIDTH / 2, 1136);
  ctx.font = `600 30px ${FONT}`; ctx.globalAlpha = 0.6;
  ctx.fillText(outcome.victory ? 'The star is home. Can you bring it home too?' : 'Can you find the star before midnight?', WIDTH / 2, 1218);
  ctx.font = `600 26px ${FONT}`; ctx.globalAlpha = 0.45;
  ctx.fillText('#Kottar  ·  Until Midnight', WIDTH / 2, 1290);
  ctx.globalAlpha = 1;
}

function shareText(outcome: NightOutcome): string {
  if (outcome.gameOver) return `We lost the whole crew before ${tollWord(outcome.night)} in KOTTAR. The dark got us. ❄️ #Kottar`;
  if (outcome.victory) return `${outcome.survivors} Kottar brought the star home by midnight in KOTTAR! 🎄⭐ #Kottar`;
  return `The bell tolled ${tollWord(outcome.night)}. ${cameHome(outcome.survivors).toLowerCase()} in KOTTAR. ❄️ Can you find the star before midnight? #Kottar`;
}

export async function encodeCard(card: HTMLCanvasElement | null): Promise<Blob | null> {
  if (!card || !card.width) return null;
  try { return await new Promise<Blob | null>(resolve => card.toBlob(resolve, 'image/png')); } catch { return null; }
}

interface ShareReport { result: ShareResult; copied: boolean }

/**
 * The share sheet with the card image where the browser (and the frame around the game) allows it, then the text
 * alone. Failing that: a download on a page of our own, or, in a frame, an honest "hold the card to save it".
 */
export async function shareCard(outcome: NightOutcome, blob: Blob | null): Promise<ShareReport> {
  const text = shareText(outcome), message = GAME_URL ? `${text} ${GAME_URL}` : text;
  const file = blob ? new File([blob], `kottar-hour-${outcome.night}.png`, { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: message, title: 'KOTTAR' });
      return { result: 'shared', copied: false };
    }
    if (navigator.share) {
      await navigator.share(GAME_URL ? { text, url: GAME_URL, title: 'KOTTAR' } : { text, title: 'KOTTAR' });
      return { result: 'shared', copied: false };
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return { result: 'cancelled', copied: false };
    // NotAllowedError and the like: the frame around the game has no share permission. Carry on below.
  }
  let copied = false;
  try { await navigator.clipboard.writeText(message); copied = true; } catch { /* Not allowed here either. */ }
  if (!blob) return { result: 'failed', copied };
  if (window.self !== window.top) return { result: 'hold', copied };
  try {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = file?.name ?? 'kottar.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    return { result: 'downloaded', copied };
  } catch { return { result: 'hold', copied }; }
}
