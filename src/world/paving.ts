import * as THREE from 'three';
import { dataTexture } from '../render/data-texture.js';
import { hash2 } from '../util/random.js';
import { smoothstep } from '../util/math.js';

// Seamless 4.8 m patch of hand-set cobbles. Bake colour and rounded profiles
// together so distant mortar lines filter with their stones in the mip chain.
export function pavingTexture() {
  const size = 512, nx = 14, nz = 17;
  const pixels = new Uint8Array(size * size * 4);
  const seeds = Array.from({ length: nx * nz }, (_, i) => {
    const h = (s: number) => hash2(i % nx, Math.floor(i / nx), s);
    const tone = new THREE.Color([0xbd856b, 0xc49380, 0xbc8d7f, 0xb58573, 0xcf9e7c, 0xaf8377][Math.floor(h(52)*6)]);
    return { x: .16 + h(50)*.68, z: .16 + h(51)*.68, tone, height: .76 + h(53)*.18 };
  });
  for (let j=0; j<size; j++) for (let i=0; i<size; i++) {
    const x=(i+.5)*nx/size, z=(j+.5)*nz/size;
    const u=x+.039*Math.sin(z*6.2831853)+.012*Math.sin((x+z)*12.5663706);
    const v=z+.046*Math.sin(x*6.2831853)+.015*Math.cos((x-z)*12.5663706);
    const col=Math.floor(u), row=Math.floor(v);
    let first=10, second=10, stone=seeds[0];
    for (let b=row-1; b<=row+1; b++) for (let a=col-1; a<=col+1; a++) {
      const seed=seeds[((b+nz)%nz)*nx+(a+nx)%nx];
      const dx=u-a-seed.x, dz=v-b-seed.z, d=dx*dx+dz*dz;
      if (d<first) { second=first; first=d; stone=seed; }
      else if (d<second) second=d;
    }
    const edge=Math.sqrt(second)-Math.sqrt(first);
    const bevel=smoothstep(.005,.19,edge), face=smoothstep(.005,.078,edge);
    const light=(.82+.18*bevel-.09*first)*(1+.14*(hash2(i,j,901)-.5));
    const k=(j*size+i)*4;
    pixels[k]=255*light*(.21+(stone.tone.r-.21)*face);
    pixels[k+1]=255*light*(.125+(stone.tone.g-.125)*face);
    pixels[k+2]=255*light*(.108+(stone.tone.b-.108)*face);
    pixels[k+3]=255*stone.height*bevel*(1-.25*first);
  }
  return dataTexture(pixels,size,size,THREE.RGBAFormat,THREE.UnsignedByteType,
    {name:'Village cobbles',repeat:true,anisotropy:4,onceUploaded:true});
}
