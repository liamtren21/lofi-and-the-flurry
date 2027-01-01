/**
 * The logo burning in (Oct 12 2026, Ricardo: animate the title "like how we fade out the scarecrow at the end and he burns
 * out. But then we make the logo appear with fire… and that fire then ends up in the little fire on the logo"). The
 * scarecrow's burn-away run backwards: a ragged fire front sweeps over the wordmark from its far corners toward the
 * candle on the L, the letters appearing out of its ember edge, embers rising off them and the heat cooling behind it,
 * and the last of it closes on the top of the L, where the logo's own little flame catches (`.cc-cinema-logo-flame`).
 * One WebGL2 quad on its own canvas, drawn only while it burns; `burn` runs 0..`BURN_END` (the front reaches the flame
 * by 1, the heat has gone by `BURN_END`, when the plain image takes over).
 *
 * Its texture is fetched with CORS (`load`), as the engine loads its own (Oct 13 2026, Ricardo: in Studio the logo
 * "did not work"): published assets come from another origin, and the template's own `<img>` is loaded without CORS,
 * so uploading it to WebGL threw and the logo came up without its fire.
 */
export const BURN_END = 1.3;
/** Where the front reaches the flame's foot (about), for the flame to catch. */
export const BURN_FLAME = 0.88;

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 vUv;
void main() { vUv = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5); gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D logo;
uniform float burn;
uniform float time;
uniform vec2 flame;
uniform float aspect;
in vec2 vUv;
out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
vec3 fire(float t) {
  vec3 c = mix(vec3(0.55, 0.06, 0.02), vec3(1.0, 0.42, 0.06), smoothstep(0.0, 0.45, t));
  return mix(c, vec3(1.0, 0.86, 0.52), smoothstep(0.45, 0.9, t));
}
// When the front reaches a point (0 first .. 1 last): the far corners first, the flame's foot last, ragged.
float reached(vec2 uv) {
  float d = length((uv - flame) * vec2(aspect, 1.0)) / 1.34;
  return clamp((1.0 - d) * 0.8 + fbm(uv * vec2(9.0, 6.0)) * 0.2, 0.0, 1.0);
}
void main() {
  const float EDGE = 0.09;
  vec2 uv = vUv;
  vec4 letter = texture(logo, uv);
  float near = textureLod(logo, uv, 4.5).a;
  float key = reached(uv);
  // Band units since the front passed here: below 0 not yet, 0..1 burning, past 1 cooling.
  float t = (burn * (1.0 + EDGE) - key) / EDGE;
  float flick = fbm(uv * vec2(14.0, 10.0) + vec2(0.0, time * 1.9));
  float band = clamp(1.0 - abs(t * 2.0 - 1.0), 0.0, 1.0);
  // The letters come up out of the fire (an ember edge, hotter behind it), then cool to their own colour.
  float shown = letter.a * smoothstep(0.25, 1.0, t);
  float heat = t < 1.0 ? 1.0 : exp(-(t - 1.0) * 0.9);
  vec3 rgb = mix(letter.rgb, fire(clamp(t, 0.0, 1.0)), (1.0 - smoothstep(0.55, 1.0, t)) * 0.9);
  rgb = mix(rgb, vec3(1.0, 0.56, 0.16), heat * 0.5 * step(1.0, t));
  // Flames licking at the leading edge on the letters, tongues of it rising off their tops, and a glow round them.
  float edge = letter.a * smoothstep(-0.6, 0.0, t) * (1.0 - smoothstep(0.0, 0.7, t)) * (0.45 + flick);
  float rise = 0.022 + 0.03 * fbm(uv * vec2(18.0, 7.0) + vec2(0.0, time * 2.6));
  float tongue = textureLod(logo, uv + vec2(0.0, rise), 1.5).a * (1.0 - letter.a) * smoothstep(-0.3, 0.2, t) * (1.0 - smoothstep(0.3, 1.1, t))
    * smoothstep(0.35, 0.75, fbm(uv * vec2(26.0, 9.0) + vec2(0.0, time * 3.4)));
  float glow = near * band * (0.6 + 0.8 * flick);
  // Embers rising off the letters the front has just passed.
  vec2 drift = uv * vec2(110.0, 74.0) + vec2(0.0, time * 9.0);
  vec2 cell = floor(drift), inCell = fract(drift) - 0.5;
  float spark = step(0.95, hash(cell)) * smoothstep(0.34, 0.0, length(inCell)) * max(near, 0.35);
  float sparkAge = (burn * (1.0 + EDGE) - reached((cell - vec2(0.0, time * 9.0) + 0.5) / vec2(110.0, 74.0))) / EDGE;
  spark *= smoothstep(-0.2, 0.4, sparkAge) * (1.0 - smoothstep(0.8, 3.0, sparkAge));
  vec3 lit = rgb * shown + fire(0.35) * edge * 1.4 + fire(0.6) * tongue * 1.5 + vec3(1.0, 0.45, 0.1) * glow * 1.1 + vec3(1.0, 0.72, 0.32) * spark * 1.8;
  color = vec4(lit, clamp(shown + edge * 0.7 + tongue * 0.8 + glow * 0.5 + spark * 0.85, 0.0, 1.0));
}`;

export class LogoBurn {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vertexShader: WebGLShader;
  private readonly fragmentShader: WebGLShader;
  private readonly buffer: WebGLBuffer | null;
  private readonly texture: WebGLTexture | null;
  private readonly uniforms: Record<'burn' | 'time' | 'flame' | 'aspect' | 'logo', WebGLUniformLocation | null>;

  /** The logo at `url` as a texture source (straight alpha), fetched with CORS; null if it cannot be had. */
  static async load(url: string): Promise<ImageBitmap | null> {
    try {
      const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) return null;
      return await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    } catch { return null; }
  }

  /** Null when the browser has no WebGL2 (the title then comes up through a soft blur instead). */
  static create(canvas: HTMLCanvasElement, image: ImageBitmap, flame: readonly [number, number]): LogoBurn | null {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) return null;
    try { return new LogoBurn(gl, image, flame); } catch { return null; }
  }

  private constructor(gl: WebGL2RenderingContext, image: ImageBitmap, flame: readonly [number, number]) {
    this.gl = gl;
    const shader = (type: number, source: string): WebGLShader => {
      const made = gl.createShader(type)!;
      gl.shaderSource(made, source); gl.compileShader(made);
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(made) ?? 'logo burn shader';
        gl.deleteShader(made);
        throw new Error(info);
      }
      return made;
    };
    const program = this.program = gl.createProgram()!;
    const vertexShader = this.vertexShader = shader(gl.VERTEX_SHADER, VERTEX);
    let fragmentShader: WebGLShader;
    try { fragmentShader = this.fragmentShader = shader(gl.FRAGMENT_SHADER, FRAGMENT); }
    catch (error) { gl.deleteShader(vertexShader); gl.deleteProgram(program); throw error; }
    gl.attachShader(program, vertexShader); gl.attachShader(program, fragmentShader);
    gl.bindAttribLocation(program, 0, 'corner');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program) ?? 'logo burn program';
      gl.deleteShader(vertexShader); gl.deleteShader(fragmentShader); gl.deleteProgram(program);
      throw new Error(info);
    }
    gl.useProgram(program);
    const buffer = this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const texture = this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.uniforms = { burn: gl.getUniformLocation(program, 'burn'), time: gl.getUniformLocation(program, 'time'), flame: gl.getUniformLocation(program, 'flame'),
      aspect: gl.getUniformLocation(program, 'aspect'), logo: gl.getUniformLocation(program, 'logo') };
    gl.uniform1i(this.uniforms.logo, 0);
    gl.uniform2f(this.uniforms.flame, flame[0], flame[1]);
    gl.uniform1f(this.uniforms.aspect, image.width / image.height);
  }

  /** Size the canvas to `width` × `height` CSS pixels (at up to 1.5 device pixels each). */
  resize(width: number, height: number): void {
    const scale = Math.min(1.5, globalThis.devicePixelRatio || 1), canvas = this.gl.canvas as HTMLCanvasElement;
    const w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  draw(burn: number, time: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniform1f(this.uniforms.burn, burn); gl.uniform1f(this.uniforms.time, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(loseContext = false): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.useProgram(null);
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    gl.deleteShader(this.vertexShader);
    gl.deleteShader(this.fragmentShader);
    if (loseContext) gl.getExtension('WEBGL_lose_context')?.loseContext();
    else {
      const canvas = gl.canvas as HTMLCanvasElement;
      canvas.width = canvas.height = 1;
    }
  }
}
