/**
 * Every one-shot sound, synthesized into buffers at load: nothing to download, identical on every run.
 * The Wicks only chirp: no words, no synthesized voices.
 */
export type Sound = 'chirp' | 'join' | 'throw' | 'land' | 'snuff' | 'relight' | 'pickup' | 'deliver' | 'hatch'
  | 'taken' | 'step' | 'hiss' | 'chitter' | 'shriek' | 'toll' | 'ui' | 'nothrow' | 'cling'
  | 'howl' | 'gust' | 'crackle' | 'kindled' | 'splash' | 'sizzle' | 'beacon' | 'click'
  | 'tread' | 'rustle' | 'swish' | 'plank' | 'wade' | 'patter'
  | 'pop' | 'zip' | 'swoop' | 'suck' | 'stinger' | 'boing' | 'fanfare' | 'chime' | 'triad' | 'caw' | 'flap' | 'thud'
  | 'inhale' | 'vortex' | 'puff' | 'squawk' | 'dive';

const TAU = Math.PI * 2;

class Noise {
  constructor(private state: number) {}
  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 2147483648 - 1;
  }
}

/** Resonant band-pass (RBJ biquad) whose centre can move every sample. */
class BandPass {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(private readonly rate: number, private readonly q: number) {}
  run(input: number, frequency: number): number {
    const w = TAU * Math.min(frequency, this.rate * 0.45) / this.rate, alpha = Math.sin(w) / (2 * this.q), cos = Math.cos(w);
    const a0 = 1 + alpha, b0 = alpha / a0, b2 = -alpha / a0, a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
    const output = b0 * input + b2 * this.x2 - a1 * this.y1 - a2 * this.y2;
    this.x2 = this.x1; this.x1 = input; this.y2 = this.y1; this.y1 = output;
    return output;
  }
}

/** One-pole low-pass. */
class LowPass {
  private y = 0;
  constructor(private readonly rate: number) {}
  run(input: number, frequency: number): number {
    const k = 1 - Math.exp(-TAU * frequency / this.rate);
    this.y += (input - this.y) * k;
    return this.y;
  }
}

function render(context: BaseAudioContext, seconds: number, peak: number, voice: (t: number, rate: number) => number): AudioBuffer {
  const rate = context.sampleRate, length = Math.ceil(seconds * rate);
  const buffer = context.createBuffer(1, length, rate), data = buffer.getChannelData(0);
  let max = 0;
  for (let i = 0; i < length; i++) { data[i] = voice(i / rate, rate); max = Math.max(max, Math.abs(data[i])); }
  const gain = max > 0 ? peak / max : 0;
  for (let i = 0; i < length; i++) {
    const edge = Math.min(1, i / 48, (length - 1 - i) / 256);
    data[i] *= gain * edge * edge * (3 - 2 * edge);
  }
  return buffer;
}

/** A bell partial set (hand bell / tower bell): inharmonic sines with their own decays. */
/** Four small bells rising a major triad to the octave (C, E, G, C), a step apart: a lane puzzle's shrine opening. */
function triad(context: BaseAudioContext): AudioBuffer {
  const notes = [523.25, 659.25, 783.99, 1046.5], ratios = [0.5, 1, 1.183, 1.506, 2, 2.514], levels = [0.3, 1, 0.5, 0.4, 0.4, 0.2];
  return render(context, 2.8, 0.55, t => {
    let value = 0;
    for (let n = 0; n < notes.length; n++) {
      const u = t - n * 0.14;
      if (u < 0) continue;
      for (let k = 0; k < ratios.length; k++) value += Math.sin(TAU * notes[n] * ratios[k] * u) * levels[k] * Math.exp(-u * 1.6 * (0.6 + k * 0.35));
    }
    return value;
  });
}

function bell(context: BaseAudioContext, base: number, seconds: number, decay: number, peak: number, seed: number): AudioBuffer {
  const ratios = [0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011, 4.166];
  const levels = [0.35, 1, 0.55, 0.42, 0.5, 0.25, 0.2, 0.18, 0.1];
  const noise = new Noise(seed);
  const phases = ratios.map(() => (noise.next() + 1) * Math.PI);
  return render(context, seconds, peak, t => {
    let value = 0;
    for (let k = 0; k < ratios.length; k++) {
      const f = base * ratios[k];
      value += Math.sin(TAU * f * t + phases[k]) * levels[k] * Math.exp(-t * decay * (0.6 + k * 0.35));
    }
    // A little clang at the strike.
    return value * Math.min(1, t / 0.002) + noise.next() * Math.exp(-t * 90) * 0.4;
  });
}

function chirp(context: BaseAudioContext, variant: number, rising: boolean): AudioBuffer {
  const base = 845 + variant * 86;
  let phase = 0;
  return render(context, 0.16, 0.27, (t, rate) => {
    const sweep = rising ? 0.88 + Math.min(1, t / 0.09) * 0.28 : 1.25 - Math.min(1, t / 0.1) * 0.35;
    const f = base * sweep * (1 + Math.sin(TAU * 19 * t) * 0.014);
    phase += TAU * f / rate;
    return (Math.sin(phase) + 0.25 * Math.sin(phase * 2)) * Math.min(1, t / 0.01) * Math.exp(-t * 18);
  });
}

function whoosh(context: BaseAudioContext, seconds: number, from: number, to: number, seed: number): AudioBuffer {
  const noise = new Noise(seed), band = new BandPass(context.sampleRate, 1.6);
  return render(context, seconds, 0.6, t => {
    const p = t / seconds, env = Math.sin(Math.PI * Math.min(1, p)) ** 1.5;
    return band.run(noise.next(), from + (to - from) * p) * env;
  });
}

function snuff(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(4242), low = new LowPass(context.sampleRate), band = new BandPass(context.sampleRate, 0.8);
  return render(context, 0.7, 0.6, t => {
    const puff = low.run(noise.next(), 900) * Math.exp(-t * 9) * 2.5;
    const hiss = band.run(noise.next(), 5200 - t * 3000) * Math.exp(-t * 4) * 0.5;
    return puff + hiss;
  });
}

function relight(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(99), band = new BandPass(context.sampleRate, 1.1);
  let phase = 0;
  return render(context, 0.6, 0.6, (t, rate) => {
    const whoomp = band.run(noise.next(), 300 + t * 2600) * Math.min(1, t / 0.04) * Math.exp(-t * 6);
    phase += TAU * (1568 + t * 300) / rate;
    const glint = Math.sin(phase) * Math.max(0, t - 0.08) * Math.exp(-(t - 0.08) * 9) * 3;
    return whoomp + glint;
  });
}

function thump(context: BaseAudioContext, low: number, seconds: number, seed: number, brightness: number): AudioBuffer {
  const noise = new Noise(seed), lp = new LowPass(context.sampleRate);
  let phase = 0;
  return render(context, seconds, 0.75, (t, rate) => {
    const f = low * (1 + Math.exp(-t * 30) * 1.4);
    phase += TAU * f / rate;
    return Math.sin(phase) * Math.exp(-t * 12) + lp.run(noise.next(), brightness) * Math.exp(-t * 35) * 1.5;
  });
}

function deliver(context: BaseAudioContext): AudioBuffer {
  // A hollow gulp, then a little rising arpeggio of glints.
  const notes = [784, 988, 1175, 1568];
  let gulp = 0;
  return render(context, 1.2, 0.7, (t, rate) => {
    gulp += TAU * (140 + 260 * Math.exp(-t * 14)) / rate;
    let value = Math.sin(gulp) * Math.exp(-t * 7) * 0.9;
    notes.forEach((f, i) => {
      const start = 0.18 + i * 0.09;
      if (t > start) value += Math.sin(TAU * f * (t - start)) * Math.exp(-(t - start) * 6) * 0.35;
    });
    return value;
  });
}

function hatch(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(77);
  let phase = 0;
  return render(context, 0.32, 0.6, (t, rate) => {
    phase += TAU * (520 + t * 2400) / rate;
    return Math.sin(phase) * Math.exp(-t * 11) + noise.next() * Math.exp(-t * 120) * 0.6;
  });
}

function taken(context: BaseAudioContext): AudioBuffer {
  // A tiny falling squeak swallowed by a dry crunch.
  let phase = 0;
  const noise = new Noise(666), band = new BandPass(context.sampleRate, 2.5);
  return render(context, 1.1, 0.7, (t, rate) => {
    const f = 2000 * Math.exp(-t * 2.4) + 300;
    phase += TAU * f / rate;
    const squeak = Math.sin(phase) * Math.exp(-t * 3) * (t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) * 6)) * 0.6;
    const crunch = t > 0.62 ? band.run(noise.next(), 1800) * Math.exp(-(t - 0.62) * 14) * 2 : 0;
    return squeak + crunch;
  });
}

/**
 * The Gloam's pointed foot pricking into the forest floor: no weight and no thud (its legs are thin as twigs), a sharp
 * dry puncture and a little sift of soil after it. It lies under the chitin `click` of the same footfall.
 */
function step(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(300 + variant * 17), tip = new BandPass(rate, 4), grit = new BandPass(rate, 1.5);
  const sift = 0.004 + variant * 0.002;
  let crumb = 0;
  return render(context, 0.09, 0.5, t => {
    const prick = Math.min(1, t / 0.0008) * Math.exp(-t * 260);
    if (t > sift && noise.next() * 0.5 + 0.5 < 0.02 * Math.exp(-(t - sift) * 40)) crumb = 0.4 + (noise.next() * 0.5 + 0.5) * 0.6;
    crumb *= 0.985;
    return tip.run(noise.next(), 2400 + variant * 500) * prick * 2.2 + grit.run(noise.next() * crumb, 4200 + variant * 400) * 0.7;
  });
}

/**
 * A claw tip on hard ground, or fangs clicking shut: a dry tick ringing a few small hard resonances, with a soft knock
 * of the leg's weight under it. Odd variants tick twice as the claws catch.
 */
function click(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(6100 + variant * 31);
  const high = new BandPass(rate, 9), mid = new BandPass(rate, 7), body = new BandPass(rate, 3);
  const f1 = 3300 + variant * 380, f2 = 1600 + variant * 150, f3 = 560 + variant * 50, again = variant % 2 === 1 ? 0.006 + variant * 0.0015 : -1;
  let phase = 0;
  return render(context, 0.12, 0.7, t => {
    const strike = Math.exp(-t * 900) + (again > 0 && t >= again ? Math.exp(-(t - again) * 900) * 0.6 : 0), excite = strike * noise.next();
    phase += TAU * 170 / rate;
    return high.run(excite, f1) * Math.exp(-t * 170) * 1.3 + mid.run(excite, f2) * Math.exp(-t * 95) + body.run(excite, f3) * Math.exp(-t * 60) * 0.6
      + Math.sin(phase) * Math.exp(-t * 55) * 0.05;
  });
}

/**
 * The Keeper's foot on the forest floor: a padded heel, the toe a moment after, a scuff of moss and earth and a few
 * crumbs of needles and grit under the sole. Soft on purpose, but the scuff and the crumbs sit where the night's music
 * is thin, so it carries without being loud.
 */
function tread(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(8100 + variant * 37);
  const soft = new LowPass(rate), softer = new LowPass(rate), rumble = new LowPass(rate), scuff = new BandPass(rate, 0.9), grit = new BandPass(rate, 2.5);
  const toe = 0.046 + variant * 0.009, cutoff = 760 + variant * 60;
  let crumb = 0;
  return render(context, 0.17, 0.6, t => {
    const heel = Math.min(1, t / 0.003) * Math.exp(-t * 48);
    const roll = t > toe ? Math.min(1, (t - toe) / 0.005) * Math.exp(-(t - toe) * 60) * 0.55 : 0;
    const n = noise.next(), padded = softer.run(soft.run(n, cutoff), cutoff);
    if (noise.next() * 0.5 + 0.5 < (heel + roll) * 0.004) crumb = 0.5 + (noise.next() * 0.5 + 0.5) * 0.5;
    crumb *= 0.99;
    // Less of the deep thump (lost on small speakers, and it would muddy a crowd), more of the scuff.
    return (padded - rumble.run(padded, 110)) * (heel + roll) * 4 + scuff.run(n, 2300 + variant * 200) * (heel * 0.6 + roll) * 1.3
      + grit.run(noise.next() * crumb, 3800 + variant * 300) * 0.8;
  });
}

/** Dry leaves crushed underfoot: a quick scatter of tiny crackles over a breath of hiss, done before the next step. */
function rustle(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(8500 + variant * 71), crackle = new BandPass(rate, 1.8), hiss = new BandPass(rate, 0.8);
  let pop = 0, centre = 2600;
  return render(context, 0.16, 0.5, t => {
    // New crackles come thick as the foot lands, then thin out.
    if (noise.next() * 0.5 + 0.5 < Math.exp(-t * 26) * 0.008 * Math.min(1, t / 0.005)) {
      pop = 0.4 + (noise.next() * 0.5 + 0.5) * 0.6; centre = 1600 + (noise.next() * 0.5 + 0.5) * 3000;
    }
    pop *= 0.993;
    const breath = Math.min(1, t / 0.008) * Math.exp(-t * 24);
    return crackle.run(noise.next() * pop, centre) * 2 + hiss.run(noise.next(), 3200) * breath * 0.3;
  });
}

/** Legs brushing through long grass: a short breathy sweep, quick to rise and slower to fall, with a blade flicking. */
function swish(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(8700 + variant * 89), sweep = new BandPass(rate, 1.1), flick = new BandPass(rate, 2.5);
  const soft = new LowPass(rate), seconds = 0.17 + variant * 0.02;
  let blade = 0;
  return render(context, seconds, 0.45, t => {
    const p = t / seconds, swell = p < 0.3 ? Math.sin(p / 0.3 * Math.PI / 2) ** 2 : Math.cos((p - 0.3) / 0.7 * Math.PI / 2) ** 2;
    if (noise.next() * 0.5 + 0.5 < 0.0008 * swell) blade = 1;
    blade *= 0.995;
    return soft.run(sweep.run(noise.next(), 1500 + swell * 1400 + variant * 200) * swell, 3800) + flick.run(noise.next() * blade, 4400) * 0.3;
  });
}

/** One knock of a board: its first three modes, each dying away faster than the one below it. */
function board(f: number, u: number): number {
  if (u < 0) return 0;
  return Math.sin(TAU * f * u) * Math.exp(-u * 26) + Math.sin(TAU * f * 2.71 * u) * Math.exp(-u * 42) * 0.8
    + Math.sin(TAU * f * 5.15 * u) * Math.exp(-u * 70) * 0.5;
}

/** A foot on the footbridge: a hollow knock of the planks, heel then toe, and a short dull ring of the boards. */
function plank(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(8900 + variant * 97), soft = new LowPass(rate), knock = new BandPass(rate, 1.5);
  const f = 205 + variant * 22, toe = 0.05 + variant * 0.01;
  return render(context, 0.24, 0.6, t => {
    const strike = Math.exp(-t * 500) + (t >= toe ? Math.exp(-(t - toe) * 500) * 0.5 : 0);
    return board(f, t) * 0.6 + board(f * 1.04, t - toe) * 0.3 + knock.run(soft.run(noise.next(), 3000), 1200 + variant * 100) * strike * 3;
  });
}

/** A foot through shallow water: a soft slosh that swells and drains away before the next, and a drip or two. */
function wade(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(9100 + variant * 101), body = new LowPass(rate), wash = new BandPass(rate, 1.1);
  const drips = [0.08 + variant * 0.02, 0.15 + variant * 0.025], pitch = [950 + variant * 120, 1250 + variant * 90];
  return render(context, 0.32, 0.55, t => {
    const swell = Math.min(1, t / 0.03) ** 2 * Math.exp(-Math.max(0, t - 0.03) * 12);
    const churn = 0.65 + 0.35 * Math.sin(TAU * (17 + variant * 4) * t + Math.sin(TAU * 6 * t) * 2);
    let value = body.run(noise.next(), 500 + 900 * swell) * swell * 2.2 + wash.run(noise.next(), 1300 + 700 * swell) * swell * churn * 0.6;
    for (let i = 0; i < drips.length; i++) {
      const u = t - drips[i];
      if (u > 0) value += Math.sin(TAU * (pitch[i] + u * 12000) * u) * Math.exp(-u * 60) * 0.12;
    }
    return value;
  });
}

/** A Wick's foot: a tiny soft pat of wax on moss, with a tick of its edge. Many of them, thinned out, are the crew's pitter-patter. */
function patter(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, noise = new Noise(8300 + variant * 53), soft = new LowPass(rate), softer = new LowPass(rate), tick = new BandPass(rate, 2);
  const cutoff = 2600 + variant * 300, f0 = 300 + variant * 45;
  let phase = 0;
  return render(context, 0.06, 0.5, (t, r) => {
    phase += TAU * f0 / r;
    const press = Math.min(1, t / 0.0012) * Math.exp(-t * 95), n = noise.next();
    return softer.run(soft.run(n, cutoff), cutoff) * press * 3 + tick.run(n, 4800 + variant * 300) * Math.exp(-t * 260) * 1.6
      + Math.sin(phase) * Math.exp(-t * 80) * 0.1;
  });
}

function hiss(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(1717), band = new BandPass(context.sampleRate, 0.9), low = new LowPass(context.sampleRate);
  return render(context, 1.4, 0.75, t => {
    const env = Math.min(1, t / 0.15) * Math.exp(-Math.max(0, t - 0.5) * 3);
    const rasp = 1 + Math.sin(TAU * 31 * t) * 0.5;
    return (band.run(noise.next(), 3200 + Math.sin(t * 9) * 600) * 0.8 + low.run(noise.next(), 220) * 1.6) * env * rasp;
  });
}

function chitter(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(2020), band = new BandPass(context.sampleRate, 5);
  return render(context, 1.0, 0.6, t => {
    // Bursts of clicks, faster then slower.
    const rate = 22 - t * 10, gate = Math.max(0, Math.sin(TAU * rate * t)) ** 18;
    return band.run(noise.next(), 2600 + Math.sin(t * 40) * 500) * gate * 4 * Math.exp(-t * 1.5);
  });
}

function shriek(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(5150), band = new BandPass(context.sampleRate, 3);
  let phase = 0;
  return render(context, 1.6, 0.8, (t, rate) => {
    const f = 900 + Math.sin(t * 14) * 120 - t * 300;
    phase += TAU * f / rate;
    const scream = (Math.sin(phase) + 0.5 * Math.sin(phase * 1.51) + 0.3 * Math.sin(phase * 2.03)) * 0.4;
    const tear = band.run(noise.next(), 2400 - t * 800) * 1.2;
    return (scream + tear) * Math.min(1, t / 0.05) * Math.exp(-t * 2);
  });
}

/**
 * A crow's harsh "kraa" (the Snuffer's crows, Oct 12 2026): a buzzing, slightly rough tone falling as it goes, through a
 * nasal pair of formants, with a breath of noise. Three voices, each a little lower and longer.
 */
function caw(context: BaseAudioContext, variant: number): AudioBuffer {
  const noise = new Noise(4100 + variant * 17), low = new BandPass(context.sampleRate, 4), high = new BandPass(context.sampleRate, 5), breath = new BandPass(context.sampleRate, 1.2);
  const seconds = 0.3 + variant * 0.05, base = 560 - variant * 55;
  let phase = 0;
  return render(context, seconds + 0.05, 0.8, (t, rate) => {
    const u = Math.min(1, t / seconds), f = base * (1.08 - 0.3 * u) * (1 + noise.next() * 0.02);
    phase += f / rate; phase -= Math.floor(phase);
    const saw = phase * 2 - 1, rasp = 1 + Math.sin(TAU * 38 * t) * 0.35;
    const buzz = low.run(saw, 1250 + 150 * Math.sin(u * 3)) * 1.4 + high.run(saw, 2700) * 0.7;
    const env = Math.min(1, t / 0.02) * (u < 0.7 ? 1 : Math.max(0, 1 - (u - 0.7) / 0.3));
    return (buzz * rasp + breath.run(noise.next(), 2200) * 0.35) * env;
  });
}

/** Wingbeats: soft thumps of air, a few a second, dying away. */
function flap(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(6061), band = new BandPass(context.sampleRate, 0.8);
  return render(context, 0.8, 0.5, t => {
    const beat = Math.max(0, Math.sin(TAU * 6.2 * t)) ** 6;
    return band.run(noise.next(), 600 + beat * 500) * beat * Math.exp(-t * 2.2);
  });
}

function ui(context: BaseAudioContext): AudioBuffer {
  let phase = 0;
  return render(context, 0.12, 0.45, (t, rate) => {
    phase += TAU * 880 / rate;
    return Math.sin(phase) * Math.exp(-t * 40) + Math.sin(phase * 1.5) * Math.exp(-t * 60) * 0.4;
  });
}

function nothrow(context: BaseAudioContext): AudioBuffer {
  let phase = 0;
  return render(context, 0.14, 0.35, (t, rate) => {
    phase += TAU * (330 - t * 600) / rate;
    return Math.sin(phase) * Math.exp(-t * 26);
  });
}

/** Wind building through the trees: a breathy howl that rises and swells. */
function howl(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(808), band = new BandPass(context.sampleRate, 4), body = new BandPass(context.sampleRate, 0.7);
  return render(context, 2.8, 0.7, t => {
    const p = t / 2.8, swell = Math.min(1, p * 1.6) * (1 - Math.max(0, p - 0.85) / 0.15);
    const pitch = 380 + p * 520 + Math.sin(t * 5.3) * 60;
    return (band.run(noise.next(), pitch) * 1.6 + body.run(noise.next(), 260 + p * 300) * 0.7) * swell;
  });
}

/** The gust itself: a roaring rush of air and leaves. */
function gust(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(909), low = new LowPass(context.sampleRate), rustle = new BandPass(context.sampleRate, 0.9);
  return render(context, 2.0, 0.8, t => {
    const env = Math.min(1, t / 0.12) * Math.exp(-Math.max(0, t - 0.4) * 1.8);
    const leaves = rustle.run(noise.next(), 3200 + Math.sin(t * 23) * 900) * (0.5 + 0.5 * Math.sin(t * 41) ** 2);
    return (low.run(noise.next(), 700) * 2.4 + leaves * 0.6) * env;
  });
}

/** A small fire catching: dry clicks over a soft breath of flame. */
function crackle(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(4141), low = new LowPass(context.sampleRate), click = new BandPass(context.sampleRate, 3);
  let pop = 0;
  return render(context, 1.1, 0.5, t => {
    const breath = low.run(noise.next(), 500) * 1.8 * Math.min(1, t / 0.3) * (1 - t / 1.1);
    if (noise.next() > 0.9965) pop = 1;
    pop *= 0.985;
    return breath + click.run(noise.next(), 2600) * pop * 3;
  });
}

/** A lantern catching: a whoomp of flame and a warm rising chime. */
function kindled(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(2323), band = new BandPass(context.sampleRate, 1.2);
  const chord = [587, 740, 880, 1175];
  return render(context, 1.8, 0.75, t => {
    let value = band.run(noise.next(), 220 + t * 1800) * Math.min(1, t / 0.05) * Math.exp(-t * 5) * 1.5;
    chord.forEach((f, i) => {
      const start = 0.12 + i * 0.07;
      if (t > start) value += (Math.sin(TAU * f * (t - start)) + 0.3 * Math.sin(TAU * f * 2.01 * (t - start))) * Math.exp(-(t - start) * 2.6) * 0.32;
    });
    return value;
  });
}

/**
 * A treasure found (a keepsake held up high): a quick rising arpeggio on music-box tines (the night's own instrument),
 * then the chord held, swelling and ringing away, with a few high twinkles over it. Our own little phrase.
 */
function fanfare(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(4141), band = new BandPass(context.sampleRate, 6);
  // D5 G5 B5 D6 up, then G5 B5 D6 G6 together.
  const run = [587.3, 784, 987.8, 1174.7], chord = [784, 987.8, 1174.7, 1568];
  const tine = (f: number, t: number, decay: number): number =>
    t < 0 ? 0 : (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.003 * t) * Math.exp(-t * 6) + 0.12 * Math.sin(TAU * f * 3.01 * t) * Math.exp(-t * 10))
      * Math.min(1, t / 0.004) * Math.exp(-t * decay);
  return render(context, 2.8, 0.8, t => {
    let value = 0;
    run.forEach((f, i) => { value += tine(f, t - i * 0.11, 5.5) * 0.55; });
    chord.forEach((f, i) => {
      const at = t - 0.5 - i * 0.012, swell = Math.min(1, Math.max(0, at) / 0.18);
      value += (tine(f, at, 1.5) * 0.6 + tine(f * 1.002, at, 1.6) * 0.3) * (0.6 + 0.4 * swell);
    });
    // Twinkles: short bright pings high up, a beat apart, over the held chord.
    for (const [at, f] of [[0.62, 3136], [0.86, 2637], [1.08, 3520], [1.34, 3136]] as const) value += tine(f, t - at, 9) * 0.18;
    value += band.run(noise.next(), 7000) * Math.max(0, Math.min(1, (t - 0.5) / 0.1)) * Math.exp(-(t - 0.5) * 3) * 0.25;
    return value;
  });
}

function splash(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(5005), band = new BandPass(context.sampleRate, 1.4);
  return render(context, 0.6, 0.6, t => band.run(noise.next(), 2400 * Math.exp(-t * 4) + 500) * Math.min(1, t / 0.01) * Math.exp(-t * 7) * 2);
}

function sizzle(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(6006), band = new BandPass(context.sampleRate, 0.6);
  return render(context, 0.8, 0.5, t => band.run(noise.next(), 6500) * Math.min(1, t / 0.02) * Math.exp(-t * 4.5) * (1 + Math.sin(t * 90) * 0.4));
}

/** The beacon catching: a great roar of fire under a bright bell chord. */
function beacon(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(7117), low = new LowPass(context.sampleRate), band = new BandPass(context.sampleRate, 0.8);
  const chord = [294, 440, 587, 740, 880];
  return render(context, 4.5, 0.9, t => {
    const roar = (low.run(noise.next(), 380) * 3 + band.run(noise.next(), 900 + Math.sin(t * 3) * 200) * 0.8) * Math.min(1, t / 0.2) * Math.exp(-t * 0.7);
    let bells = 0;
    chord.forEach((f, i) => {
      const start = 0.3 + i * 0.12;
      if (t > start) bells += (Math.sin(TAU * f * (t - start)) + 0.4 * Math.sin(TAU * f * 2.76 * (t - start))) * Math.exp(-(t - start) * 0.9) * 0.28;
    });
    return roar + bells;
  });
}

// ---- The cartoon opening (Oct 6 2026): the thief's pops, zips and swoops, and its sting ----

/** A cork pop: a quick bloop sliding up, a click on top (it pops up off its post). */
function pop(context: BaseAudioContext, variant: number): AudioBuffer {
  const noise = new Noise(3131 + variant), band = new BandPass(context.sampleRate, 2);
  let phase = 0;
  return render(context, 0.22, 0.7, (t, rate) => {
    phase += TAU * (240 + variant * 60 + 900 * Math.min(1, t / 0.05)) / rate;
    return Math.sin(phase) * Math.exp(-t * 26) + band.run(noise.next(), 3000) * Math.exp(-t * 160) * 0.8;
  });
}

/** A getaway: a slide whistle shooting up over a rush of air. */
function zip(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(5151), band = new BandPass(context.sampleRate, 1.4);
  let phase = 0;
  return render(context, 0.55, 0.65, (t, rate) => {
    const p = t / 0.55, f = 420 * Math.pow(6, Math.min(1, p / 0.8));
    phase += TAU * f / rate;
    const env = Math.min(1, t / 0.02) * (1 - p) ** 1.2;
    return (Math.sin(phase) * 0.55 + Math.sin(phase * 2) * 0.12) * env + band.run(noise.next(), 800 + p * 3600) * env * 0.7;
  });
}

/** A light sucked away: a breath drawn in, rising, cut off with a little pluck as it vanishes into the thief. */
function suck(context: BaseAudioContext, variant: number): AudioBuffer {
  const noise = new Noise(7272 + variant), band = new BandPass(context.sampleRate, 2.2);
  let phase = 0;
  return render(context, 0.6, 0.6, (t, rate) => {
    const p = t / 0.6, env = Math.min(1, p / 0.85) ** 2 * (p < 0.85 ? 1 : Math.exp(-(p - 0.85) * 30));
    phase += TAU * (300 + variant * 80 + 1500 * p * p) / rate;
    const pluck = p > 0.85 ? Math.sin(TAU * 1760 * (t - 0.51)) * Math.exp(-(t - 0.51) * 40) * 0.6 : 0;
    return band.run(noise.next(), 500 + 3500 * p * p) * env * 1.4 + Math.sin(phase) * env * 0.25 + pluck;
  });
}

/** The villain's sting: three low stabs falling a semitone each, the last held and sinking (dun, dun, dunnn). */
function stinger(context: BaseAudioContext): AudioBuffer {
  const low = new LowPass(context.sampleRate), notes: [number, number, number][] = [[0, 0.17, 110], [0.24, 0.17, 103.83], [0.5, 1.9, 98]];
  const phases = [0, 0, 0];
  return render(context, 2.6, 0.85, (t, rate) => {
    let value = 0;
    for (const [start, length, f] of notes) {
      if (t < start) continue;
      const u = t - start, env = Math.min(1, u / 0.012) * (u < length ? 1 : Math.exp(-(u - length) * 7)) * Math.exp(-u * 0.6);
      const sink = u > 0.4 ? 1 - Math.min(0.04, (u - 0.4) * 0.02) : 1;
      // Brass-ish: a sawtooth on the note, its fifth and the octave below, through a closing filter.
      for (const [k, ratio, level] of [[0, 1, 1], [1, 1.5, 0.45], [2, 0.5, 0.7]] as const) {
        phases[k] = (phases[k] + f * ratio * sink / rate) % 1;
        value += (phases[k] * 2 - 1) * level * env;
      }
    }
    return low.run(value, 900 + 1400 * Math.exp(-((t % 0.5) * 6)));
  });
}

/** A spring: a twang wobbling down (a cartoon squash bouncing back). */
function boing(context: BaseAudioContext): AudioBuffer {
  let phase = 0;
  return render(context, 0.7, 0.6, (t, rate) => {
    const f = 170 * (1 + 0.32 * Math.sin(t * 34) * Math.exp(-t * 5)) * (1 + Math.exp(-t * 18) * 0.6);
    phase += TAU * f / rate;
    return (Math.sin(phase) + 0.35 * Math.sin(phase * 2.02)) * Math.exp(-t * 5.5);
  });
}

// ---- The Snuffer's draw (Oct 14 2026): recorded takes play these (`SFX_CLIPS`); until they load, the sounds below ----

/** A rasping breath drawn in through sacking: air rising in pitch over the catch of its throat, swelling, then held. */
function inhale(context: BaseAudioContext, variant: number): AudioBuffer {
  const noise = new Noise(8383 + variant), air = new BandPass(context.sampleRate, 1.3), throat = new BandPass(context.sampleRate, 3);
  return render(context, 1.5, 0.6, t => {
    const p = t / 1.5, env = Math.min(1, p / 0.7) ** 1.5 * (p < 0.85 ? 1 : Math.exp(-(p - 0.85) * 25));
    // The rasp: the breath catching in its throat some thirty-odd times a second.
    const rasp = 0.55 + 0.45 * Math.max(0, Math.sin(TAU * (34 + variant * 6) * t)) ** 3;
    return (air.run(noise.next(), 700 + 2600 * p * p) * 1.2 + throat.run(noise.next(), 420 + 260 * p) * rasp * 0.9) * env;
  });
}

/** Its draw: air rushing in toward its maw from all round, building and swirling with flames fluttering in it, gulped down. */
function vortex(context: BaseAudioContext): AudioBuffer {
  const noise = new Noise(9494), low = new LowPass(context.sampleRate), swirl = new BandPass(context.sampleRate, 1.8);
  const flutter = new BandPass(context.sampleRate, 1.2), gulp = 1.2;
  let phase = 0;
  return render(context, 2.2, 0.75, (t, rate) => {
    const build = Math.min(1, t / gulp), env = t < gulp ? build ** 1.6 : Math.exp(-(t - gulp) * 3.2);
    const rush = low.run(noise.next(), 300 + 1100 * build) * 2.2;
    const whirl = swirl.run(noise.next(), 900 + 1400 * build + Math.sin(t * 9) * 350) * (0.6 + 0.4 * Math.sin(t * 13) ** 2);
    const flames = flutter.run(noise.next(), 2400) * (0.5 + 0.5 * Math.sin(t * 110)) * 0.35;
    phase += TAU * 70 / rate;
    const swallow = t > gulp ? Math.sin(phase) * Math.exp(-(t - gulp) * 14) * 1.4 : 0;
    return (rush + whirl + flames) * env + swallow;
  });
}

/** Fire coughed up out of a sack: a muffled whoomph, then a sputter of sparks. */
function puff(context: BaseAudioContext, variant: number): AudioBuffer {
  const noise = new Noise(5757 + variant), low = new LowPass(context.sampleRate), body = new BandPass(context.sampleRate, 0.9);
  const click = new BandPass(context.sampleRate, 3);
  let spark = 0;
  return render(context, 1.2, 0.7, t => {
    const whoomph = low.run(noise.next(), 260) * 4 * Math.min(1, t / 0.012) * Math.exp(-t * 7);
    const flame = body.run(noise.next(), 700 + 900 * Math.exp(-t * 6)) * Math.min(1, t / 0.02) * Math.exp(-t * 5) * 0.9;
    if (t > 0.08 && noise.next() > 0.996) spark = 0.6 + (noise.next() * 0.5 + 0.5) * 0.4;
    spark *= 0.982;
    return whoomph + flame + click.run(noise.next(), 2900) * spark * 2.5 * Math.exp(-t * 2.2);
  });
}

/** How each sound is made: its variants, rendered on demand and identical on every run. */
const BUILDERS: Record<Sound, (context: BaseAudioContext) => AudioBuffer[]> = {
  chirp: context => [0, 1, 2, 3].map(v => chirp(context, v, true)),
  join: context => [0, 2].map(v => chirp(context, v + 2, true)),
  throw: context => [0, 1].map(v => whoosh(context, 0.32, 700 + v * 200, 2400 + v * 300, 50 + v)),
  land: context => [0, 1, 2].map(v => thump(context, 220 + v * 40, 0.18, 10 + v, 1800)),
  snuff: context => [snuff(context)],
  relight: context => [relight(context)],
  pickup: context => [0, 1].map(v => thump(context, 160 + v * 25, 0.3, 30 + v, 900)),
  deliver: context => [deliver(context)],
  hatch: context => [hatch(context)],
  taken: context => [taken(context)],
  step: context => [0, 1, 2].map(v => step(context, v)),
  hiss: context => [hiss(context)],
  chitter: context => [chitter(context)],
  shriek: context => [shriek(context)],
  toll: context => [bell(context, 196, 6, 0.55, 0.85, 909)],
  ui: context => [ui(context)],
  nothrow: context => [nothrow(context)],
  cling: context => [whoosh(context, 0.4, 2600, 900, 71)],
  howl: context => [howl(context)],
  gust: context => [gust(context)],
  crackle: context => [crackle(context)],
  kindled: context => [kindled(context)],
  splash: context => [splash(context)],
  sizzle: context => [sizzle(context)],
  beacon: context => [beacon(context)],
  click: context => [0, 1, 2, 3, 4, 5].map(v => click(context, v)),
  tread: context => [0, 1, 2, 3].map(v => tread(context, v)),
  rustle: context => [0, 1, 2].map(v => rustle(context, v)),
  swish: context => [0, 1, 2].map(v => swish(context, v)),
  plank: context => [0, 1, 2].map(v => plank(context, v)),
  wade: context => [0, 1, 2].map(v => wade(context, v)),
  patter: context => [0, 1, 2, 3].map(v => patter(context, v)),
  pop: context => [0, 1, 2].map(v => pop(context, v)),
  zip: context => [zip(context)],
  // A big shape sweeping past close: air swelling and falling away.
  swoop: context => [0, 1].map(v => whoosh(context, 1.1, 1900 + v * 300, 380, 81 + v)),
  suck: context => [0, 1, 2].map(v => suck(context, v)),
  stinger: context => [stinger(context)],
  boing: context => [boing(context)],
  fanfare: context => [fanfare(context)],
  // A lane puzzle (Oct 11 2026): a small bell stone (pitched up a triad by `rate`), and the triad rising as a shrine opens.
  chime: context => [bell(context, 523.25, 2.4, 1.5, 0.5, 917)],
  triad: context => [triad(context)],
  caw: context => [0, 1, 2].map(v => caw(context, v)),
  flap: context => [flap(context)],
  // (A crow knocked out of the air: its caw, higher, shorter and ragged; the recorded take replaces it.)
  squawk: context => [3, 4].map(v => caw(context, v)),
  // (A crow's dive: a quick high rush of air through stiff feathers; the recorded take replaces it.)
  dive: context => [0, 1].map(v => whoosh(context, 0.55, 3200 + v * 400, 1500, 93 + v)),
  // Something heavy coming down (the Snuffer's slams, a fall): a recorded take (`SFX_CLIPS`); until it loads, a deep thump.
  thud: context => [0, 1].map(v => thump(context, 110 + v * 18, 0.42, 60 + v, 700)),
  // The Snuffer's draw: its breath in as it rears back, the vortex of it, and a Wick coughed back out in fire.
  inhale: context => [0, 1].map(v => inhale(context, v)),
  vortex: context => [vortex(context)],
  puff: context => [0, 1].map(v => puff(context, v)),
};

/** Every sound, in the order they are made while the game boots. */
export const SOUNDS = Object.keys(BUILDERS) as Sound[];

/** Synthesize one sound's variants now. */
export function createSound(context: BaseAudioContext, sound: Sound): AudioBuffer[] { return BUILDERS[sound](context); }
