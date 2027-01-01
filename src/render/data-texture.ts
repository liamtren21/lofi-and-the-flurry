import * as THREE from 'three';
import { releaseSourceOnUpload } from './memory-budget.js';

interface DataTextureOptions {
  name?: string;
  /** It repeats across what reads it (else it clamps at its edges). */
  repeat?: boolean;
  /** Mipmapped, read with this many anisotropic taps (0 or left out: no mips). */
  anisotropy?: number;
  /** Colour in sRGB (else plain data). */
  srgb?: boolean;
  /** Drop the CPU typed-array reference from `source.data` right after GPU upload (for static textures). */
  onceUploaded?: boolean;
}

/** A texture of data baked in code, as the night's shaders read it: linear filtered, never flipped, uploaded on first use. */
export function dataTexture(data: ConstructorParameters<typeof THREE.DataTexture>[0], width: number, height: number, format: THREE.PixelFormat,
  type: THREE.TextureDataType, options: DataTextureOptions = {}): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, format, type), anisotropy = options.anisotropy ?? 0;
  if (options.name) texture.name = options.name;
  texture.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = options.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = anisotropy > 0 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = anisotropy > 0;
  if (anisotropy > 0) texture.anisotropy = anisotropy;
  texture.flipY = false;
  texture.needsUpdate = true;
  return options.onceUploaded ? releaseSourceOnUpload(texture) : texture;
}
