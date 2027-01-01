import {handheld} from './device-tier.js';
import * as T from 'three';
import * as S from 'three/tsl';
import type {Node} from 'three/webgpu';

// scripts/bake-dusk.py packs 5 GGX lobes and one cosine lobe in a linear HDR atlas.
const data=new Uint16Array(128*384*4).fill(0x3800);
const probe=new T.DataTexture(data,128,384,T.RGBAFormat,T.HalfFloatType);
probe.minFilter=probe.magFilter=T.LinearFilter;probe.wrapS=T.RepeatWrapping;
probe.needsUpdate=true;
export async function loadDusk(){
  try{
    const res=await fetch('./assets/lighting/dusk.bin');
    const bytes=await res.arrayBuffer();
    if(!res.ok||bytes.byteLength!==data.byteLength)throw Error('Invalid dusk atlas');
    data.set(new Uint16Array(bytes));probe.needsUpdate=true;
  }catch(e){console.warn('Neutral environment in use',e);}
}
type RGB=Node<'vec3'>;
type Scalar=Node<'float'>;
// First-order fit to the cosine lobe from bake-dusk.py for thin or distant surfaces.
export function diffuseSky(n:RGB){
  return S.vec3(1.042,.837,1.149).add(S.vec3(.721,.400,.397).mul(n.x))
    .add(S.vec3(.322,.307,.472).mul(n.y)).add(S.vec3(.578,.323,.312).mul(n.z)).max(.05);
}
function sample(uv:Node<'vec2'>,level:Scalar){
  return S.texture(probe,S.vec2(uv.x,uv.y.mul(63).add(.5).add(level.mul(64)).div(384))).level(S.float(0)).rgb;
}
export function environment(dir:RGB,rough:Scalar){
  const uv=S.equirectUV(dir).toVar(),lod=rough.sub(.08).mul(4.35).clamp(0,4).toVar();
  const low=lod.floor();
  return S.mix(sample(uv,low),sample(uv,low.add(1).min(4)),lod.fract());
}
// Split sum GGX BRDF fit, with dielectric F0 and energy-conserving diffuse.
export function winterIBL(base:RGB,n:RGB,r:Scalar,metal:Scalar=S.float(0)){
  const v=S.cameraPosition.sub(S.positionWorld).normalize().toVar();
  const nv=n.dot(v).abs().clamp(.001,1).toVar();
  const f0=S.mix(S.vec3(.04),base,metal);
  const c=S.vec4(-1,-.0275,-.572,.022).mul(r).add(S.vec4(1,.0425,1.04,-.04));
  const a=c.x.mul(c.x).min(S.exp2(nv.mul(-9.28))).mul(c.x).add(c.y);
  const brdf=S.vec2(-1.04,1.04).mul(a).add(c.zw);
  const spec=environment(S.reflect(v.negate(),n),r).mul(f0.mul(brdf.x).add(brdf.y).max(0));
  const ambient=handheld()?diffuseSky(n):sample(S.equirectUV(n),S.float(5));
  return base.mul(ambient).mul(f0.oneMinus()).mul(metal.oneMinus()).add(spec);
}

// Tileable micro normal and roughness for wool and timber that only ship with base color.
const pixels=new Uint8Array(128*128*4);
for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const i=(y*128+x)*4, u=x*Math.PI/4,v=y*Math.PI/4;
  const weave=Math.sin(u+Math.cos(v)*1.3),nap=Math.sin(v+Math.cos(u));
  pixels.set([128+weave*32,128+nap*27,250,177+weave*25+nap*19],i);
}
const micro=new T.DataTexture(pixels,128,128);
micro.wrapS=micro.wrapT=T.RepeatWrapping;micro.generateMipmaps=true;
micro.minFilter=T.LinearMipmapLinearFilter;micro.magFilter=T.LinearFilter;micro.needsUpdate=true;

export function dollSurface(base:RGB,src:T.MeshStandardMaterial,hasUV:boolean,night?:import("./night-material.js").NightRender){
  const detail=S.texture(micro,S.uv().mul(6));
  const tangent=src.normalMap?S.texture(src.normalMap):detail;
  const normal=hasUV?S.transformNormalByInverseViewMatrix(S.normalMap(tangent) as unknown as RGB,S.cameraViewMatrix):S.normalWorld;
  const n=normal.normalize().toVar();
  const r=(hasUV?(src.roughnessMap?S.texture(src.roughnessMap).g:detail.a):S.float(.73)).clamp(.18,.96).toVar();
  const m=src.metalnessMap&&hasUV?S.texture(src.metalnessMap).b:S.float(src.metalness??0);
  const key=n.dot(S.vec3(-.61,.72,.33)).mul(.69).add(.31).max(0);
  const edge=n.dot(S.cameraPosition.sub(S.positionWorld).normalize()).abs().oneMinus().max(0).pow(3);
  const p=S.positionWorld;
  const level=night?night.candles(p,n,p.y.sub(night.groundAt(p)).max(0)).min(1.35):S.float(0);
  const lamp=S.vec3(.48,.216,.085).mul(level);
  return base.mul(lamp.add(S.vec3(1.25,.91,.68).mul(key).add(S.vec3(.105,.13,.18)))).mul(m.oneMinus())
    .add(winterIBL(base,n,r,m).mul(S.vec3(.27,.34,.47)))
    .add(S.vec3(.35,.49,.79).mul(edge).mul(n.y.mul(.5).add(.5)).mul(.52));
}
