import { coarsePointer } from '../input/coarse-pointer.js';

function appleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent ?? '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/**
 * Phones and tablets (a coarse pointer, or iPadOS with a trackpad attached) take the lighter paths: a share of a
 * desktop's memory before iOS ends the tab (see memory-budget.ts), and a GPU a fraction of a desktop's that the woods'
 * triangles keep busy more than its pixels (Oct 13 2026: at a phone's size the frame took 10–11 ms on this Mac at pixel
 * ratio 1.5 and still 8 ms at 1.0).
 */
const query=new URLSearchParams(typeof location==='undefined'?'':location.search);
// The projection room keeps the lean WebGL pipeline, with a separate resolution budget.
export const cinema=query.get('screening')==='1' && query.get('safe')!=='1';
export const safeGraphics=cinema || query.get('safe')==='1';
export const lightMode=safeGraphics || query.get('lite')==='1';
export function handheld(): boolean { return lightMode || coarsePointer() || appleMobile(); }

// Each retry lowers the budget once. Never navigate automatically during a run.
export function retryGraphics(){
  const url=new URL(location.href);
  url.searchParams.set('lite','1');
  if(lightMode)url.searchParams.set('safe','1');
  if(url.href===location.href)location.reload();
  else location.replace(url.href);
}
