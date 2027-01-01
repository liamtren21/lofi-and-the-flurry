const TAU = Math.PI * 2;

/** A breathy three-note owl, with small pitch drift and a long, soft last note. */
export function owlCall(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate, buffer = context.createBuffer(1, Math.ceil(rate * 2.9), rate);
  const data = buffer.getChannelData(0);
  const notes = [[0.05, 0.43, 395], [0.91, 0.23, 414], [1.22, 0.72, 366]];
  let phase = 0, noise = 0, seed = 39;
  for (const [start, duration, pitch] of notes) {
    for (let i = 0; i < duration * rate; i++) {
      const u = i / (duration * rate), t = i / rate;
      phase += TAU * (pitch - u * 23 + Math.sin(t * 19) * 3) / rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise += ((seed / 2147483648 - 1) - noise) * 0.11;
      const envelope = Math.sin(Math.PI * u) ** 1.3;
      data[Math.floor(start * rate) + i] = (Math.sin(phase) * 0.72 + Math.sin(phase * 2) * 0.055 + noise * 0.12) * envelope * 0.43;
    }
  }
  forestEcho(data, rate);
  return buffer;
}

/** A rough two/three-caw phrase. Two baked variants avoid a clockwork repeated sample. */
export function crowCall(context: BaseAudioContext, variant: number): AudioBuffer {
  const rate = context.sampleRate, buffer = context.createBuffer(1, Math.ceil(rate * 3), rate);
  const data = buffer.getChannelData(0), count = variant ? 3 : 2;
  let seed = 551 + variant, phase = 0, noise = 0, filtered = 0;
  for (let call = 0; call < count; call++) {
    const start = 0.04 + call * (variant ? 0.56 : 0.77), duration = 0.32 + call * 0.025;
    for (let i = 0; i < duration * rate; i++) {
      const u = i / (duration * rate), t = i / rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1; noise += (white - noise) * 0.28;
      phase += TAU * (490 - u * 135 + variant * 24 + Math.sin(t * 49) * 14 + noise * 18) / rate;
      const voice = Math.sin(phase) * 0.33 + Math.sin(phase * 2) * 0.38 + Math.sin(phase * 3) * 0.18 + noise * 0.62;
      filtered += (voice - filtered) * 0.2;
      const throat = 0.8 + Math.sin(t * 103 + Math.sin(t * 37)) * 0.2;
      const envelope = Math.sin(Math.PI * u) ** 0.7 * (1 - u * 0.32);
      data[Math.floor(start * rate) + i] = filtered * throat * envelope * 0.66;
    }
  }
  forestEcho(data, rate);
  return buffer;
}

/** Baked, low-level reflections: no live delay network or extra voices for each distant call. */
function forestEcho(data: Float32Array, rate: number): void {
  const first = Math.floor(rate * 0.19), second = Math.floor(rate * 0.37);
  for (let i = data.length - 1; i >= first; i--) data[i] += data[i - first] * 0.1 + (i >= second ? data[i - second] * 0.045 : 0);
}
