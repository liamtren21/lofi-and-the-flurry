import * as T from 'three';
import * as TSL from 'three/tsl';
import {hash2} from '../util/random.js';
import {dataTexture} from './data-texture.js';

// One seamless material tile shared by the banks and forest. RGB channels
// carry mineral value, relief and quartz exposure, not display colours.
export function graniteTile(){
  const size=256, pixels=new Uint8Array(size*size*4);
  const fade=(t:number)=>t*t*(3-2*t);
  const byte=(x:number)=>Math.round(255*Math.min(1,Math.max(0,x)));
  const noise=(u:number,v:number,n:number)=>{
    const x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y);
    const a=fade(x-i),b=fade(y-j),mask=n-1;
    const l=hash2(i&mask,j&mask,n)*(1-a)+hash2((i+1)&mask,j&mask,n)*a;
    const h=hash2(i&mask,(j+1)&mask,n)*(1-a)+hash2((i+1)&mask,(j+1)&mask,n)*a;
    return l+(h-l)*b-.5;
  };
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,v=j/size,k=(j*size+i)*4;
    const fold=noise(u,v,4),p=noise(u,v,16), grit=noise(u,v,64), dust=hash2(i,j,72)-.5;
    const t=v+fold*.16+p*.038+grit*.009;
    const seam=Math.abs(noise(u,t,8)+.12*grit+.046*dust);
    const quartz=Math.max(0,1-seam*22)*(.63+fold);
    const pits=Math.max(0,-grit-dust*.43-.19);
    const band=Math.sin((u+5*t)*Math.PI*2);
    pixels[k]=byte(.52+fold*.48+p*.45+grit*.42+dust*.33+band*.055+quartz*.55-pits*.68);
    pixels[k+1]=byte(.5+p*.47+grit*.31+band*.09+quartz*.17-pits*.48+dust*.085);
    pixels[k+2]=byte(quartz+.26*p+.14);
    pixels[k+3]=byte(.81+.16*grit-.25*quartz);
  }
  return dataTexture(pixels,size,size,T.RGBAFormat,T.UnsignedByteType,{repeat:true,anisotropy:2,name:'Valley granite'});
}

export function graniteAt(tile:T.DataTexture){
  const tex=TSL.texture(tile),n=TSL.normalWorldGeometry.abs();
  const p=TSL.positionWorld;
  const uv=TSL.vec3(p.x.add(p.z.mul(.29)),p.y.add(p.x.mul(.19)).sub(p.z.mul(.14)),p.z.sub(p.x.mul(.21)));
  const sample=TSL.triplanarTexture(tex,tex,tex,TSL.float(.93),uv,n.mul(n).mul(n));
  const color=TSL.mix(TSL.vec3(.063,.055,.051),TSL.vec3(.42,.335,.257),sample.r.mul(1.54).sub(.29).clamp())
    .add(TSL.vec3(.17,.168,.15).mul(sample.b));
  return {color,height:sample.g,rough:sample.a};
}
