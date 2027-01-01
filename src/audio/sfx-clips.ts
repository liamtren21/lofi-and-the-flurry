import type { Sound } from './sounds.js';

/**
 * Recorded takes standing in for synthesized sounds (Oct 14 2026, Ricardo: "enhance some SFX which now sound cartoony
 * into more 'realistic' SFX"): ElevenLabs sound effects (`eleven_text_to_sound_v2`; prompts, generations and trims in
 * assets/audio/sfx/takes.json), trimmed, the footsteps and the fire sliced into single hits out of longer takes, each
 * peaking at -3.4 dBFS. `gain` brings each to the heard level of the sound it replaces, so every call site's volume
 * still holds; `rate` scales every playback of it (a Wick's patter is the Keeper's moss step, quicker and lighter).
 * The synthesized sound plays until its take has loaded, and if it cannot. Literal paths let Studio ship only these.
 */
export const SFX_CLIPS: Partial<Record<Sound, { gain: number; rate?: number; paths: readonly string[] }>> = {
  land: { gain: 1.13, paths: ['@project/assets/audio/sfx/thump-soft-1.mp3', '@project/assets/audio/sfx/thump-soft-2.mp3'] },
  pickup: { gain: 0.998, paths: ['@project/assets/audio/sfx/thump-soft-1.mp3', '@project/assets/audio/sfx/thump-soft-2.mp3'] },
  thud: { gain: 1.16, paths: ['@project/assets/audio/sfx/thud-heavy-1.mp3', '@project/assets/audio/sfx/thud-heavy-2.mp3'] },
  boing: { gain: 1.45, paths: ['@project/assets/audio/sfx/creak-straw-1.mp3', '@project/assets/audio/sfx/creak-straw-2.mp3'] },
  zip: { gain: 1.011, paths: ['@project/assets/audio/sfx/sleeve-snap-1.mp3', '@project/assets/audio/sfx/sleeve-snap-2.mp3'] },
  suck: { gain: 0.561, paths: ['@project/assets/audio/sfx/smoke-draw-1.mp3', '@project/assets/audio/sfx/smoke-draw-2.mp3'] },
  pop: { gain: 1.441, paths: ['@project/assets/audio/sfx/flare-puff-1.mp3', '@project/assets/audio/sfx/flare-puff-2.mp3'] },
  kindled: { gain: 1.45, paths: ['@project/assets/audio/sfx/lantern-catch-1.mp3', '@project/assets/audio/sfx/lantern-catch-2.mp3'] },
  relight: { gain: 1.45, paths: ['@project/assets/audio/sfx/lantern-catch-1.mp3', '@project/assets/audio/sfx/lantern-catch-2.mp3'] },
  snuff: { gain: 0.667, paths: ['@project/assets/audio/sfx/candle-snuff-1.mp3'] },
  beacon: { gain: 0.766, paths: ['@project/assets/audio/sfx/bonfire-ignite-1.mp3', '@project/assets/audio/sfx/bonfire-ignite-2.mp3'] },
  deliver: { gain: 1.45, paths: ['@project/assets/audio/sfx/pumpkin-drop-1.mp3', '@project/assets/audio/sfx/pumpkin-drop-2.mp3'] },
  taken: { gain: 1.45, paths: ['@project/assets/audio/sfx/wax-snap-1.mp3', '@project/assets/audio/sfx/wax-snap-2.mp3'] },
  chitter: { gain: 1.45, paths: ['@project/assets/audio/sfx/spider-mandibles-1.mp3', '@project/assets/audio/sfx/spider-mandibles-2.mp3'] },
  hiss: { gain: 0.804, paths: ['@project/assets/audio/sfx/spider-hiss-1.mp3', '@project/assets/audio/sfx/spider-hiss-2.mp3'] },
  shriek: { gain: 0.83, paths: ['@project/assets/audio/sfx/creature-screech-1.mp3', '@project/assets/audio/sfx/creature-screech-2.mp3'] },
  crackle: { gain: 1.252, paths: ['@project/assets/audio/sfx/fire-pops-1.mp3', '@project/assets/audio/sfx/fire-pops-2.mp3', '@project/assets/audio/sfx/fire-pops-3.mp3', '@project/assets/audio/sfx/fire-pops-4.mp3', '@project/assets/audio/sfx/fire-pops-5.mp3', '@project/assets/audio/sfx/fire-pops-6.mp3', '@project/assets/audio/sfx/fire-pops-7.mp3', '@project/assets/audio/sfx/fire-pops-8.mp3'] },
  tread: { gain: 1.45, paths: ['@project/assets/audio/sfx/step-moss-1.mp3', '@project/assets/audio/sfx/step-moss-2.mp3', '@project/assets/audio/sfx/step-moss-3.mp3', '@project/assets/audio/sfx/step-moss-4.mp3', '@project/assets/audio/sfx/step-moss-5.mp3', '@project/assets/audio/sfx/step-moss-6.mp3'] },
  patter: { gain: 1.255, rate: 1.8, paths: ['@project/assets/audio/sfx/step-moss-1.mp3', '@project/assets/audio/sfx/step-moss-2.mp3', '@project/assets/audio/sfx/step-moss-3.mp3', '@project/assets/audio/sfx/step-moss-4.mp3', '@project/assets/audio/sfx/step-moss-5.mp3', '@project/assets/audio/sfx/step-moss-6.mp3'] },
  rustle: { gain: 1.199, paths: ['@project/assets/audio/sfx/step-leaves-1.mp3', '@project/assets/audio/sfx/step-leaves-2.mp3', '@project/assets/audio/sfx/step-leaves-3.mp3', '@project/assets/audio/sfx/step-leaves-4.mp3', '@project/assets/audio/sfx/step-leaves-5.mp3', '@project/assets/audio/sfx/step-leaves-6.mp3'] },
  swish: { gain: 1.126, paths: ['@project/assets/audio/sfx/step-grass-1.mp3', '@project/assets/audio/sfx/step-grass-2.mp3', '@project/assets/audio/sfx/step-grass-3.mp3', '@project/assets/audio/sfx/step-grass-4.mp3', '@project/assets/audio/sfx/step-grass-5.mp3', '@project/assets/audio/sfx/step-grass-6.mp3'] },
  plank: { gain: 1.294, paths: ['@project/assets/audio/sfx/step-plank-1.mp3', '@project/assets/audio/sfx/step-plank-2.mp3', '@project/assets/audio/sfx/step-plank-3.mp3', '@project/assets/audio/sfx/step-plank-4.mp3', '@project/assets/audio/sfx/step-plank-5.mp3', '@project/assets/audio/sfx/step-plank-6.mp3'] },
  wade: { gain: 1.202, paths: ['@project/assets/audio/sfx/step-water-1.mp3', '@project/assets/audio/sfx/step-water-2.mp3', '@project/assets/audio/sfx/step-water-3.mp3', '@project/assets/audio/sfx/step-water-4.mp3', '@project/assets/audio/sfx/step-water-5.mp3', '@project/assets/audio/sfx/step-water-6.mp3'] },
  // The Snuffer's draw (Oct 14 2026, Ricardo: "do we have proper suck/wind SFX?"): its rasping breath in, the vortex
  // of air into its maw, and the fire it coughs up when a Wick goes down its throat.
  inhale: { gain: 0.852, paths: ['@project/assets/audio/sfx/gasp-inhale-1.mp3', '@project/assets/audio/sfx/gasp-inhale-2.mp3'] },
  vortex: { gain: 0.541, paths: ['@project/assets/audio/sfx/vortex-draw-1.mp3'] },
  puff: { gain: 0.362, paths: ['@project/assets/audio/sfx/fire-belch-1.mp3', '@project/assets/audio/sfx/fire-belch-2.mp3'] },
  // The Snuffer's crows (Oct 15 2026, Ricardo: "And what about their SFX?"): single hoarse caws cut from a crow calling
  // in pairs (asked for one caw, the model gave a scream a second long), the crisp flutter of wings taking off (asked for
  // a crow's wingbeats it gave calls, then bass thumps that vanish under the music), a squawk as one is knocked out of the
  // air, and the thin swish of its dive. Low-passed steeply from 11 kHz: the takes whined at 14-22 kHz.
  caw: { gain: 1.097, paths: ['@project/assets/audio/sfx/crow-caw-1.mp3', '@project/assets/audio/sfx/crow-caw-2.mp3', '@project/assets/audio/sfx/crow-caw-3.mp3', '@project/assets/audio/sfx/crow-caw-4.mp3'] },
  flap: { gain: 1.154, paths: ['@project/assets/audio/sfx/crow-wings-1.mp3', '@project/assets/audio/sfx/crow-wings-2.mp3', '@project/assets/audio/sfx/crow-wings-3.mp3'] },
  squawk: { gain: 1.008, paths: ['@project/assets/audio/sfx/crow-squawk-1.mp3', '@project/assets/audio/sfx/crow-squawk-2.mp3', '@project/assets/audio/sfx/crow-squawk-3.mp3'] },
  dive: { gain: 0.595, paths: ['@project/assets/audio/sfx/crow-dive-1.mp3', '@project/assets/audio/sfx/crow-dive-2.mp3'] },
};
