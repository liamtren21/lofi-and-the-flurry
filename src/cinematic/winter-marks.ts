import { SCARECROW } from '../world/props.js';
import type { Point } from '../world/forest-map.js';

// Shared blocking for the models and their contact shadows.
export const finaleCrew=Array.from({length:12},(_,i)=>{
  const sign=i%2===0?-1:1,row=Math.floor(i/2);
  return {sign,row,x:sign*(1.81+row*.265),z:34.22-row*.308};
});
export const finaleGoat={x:2.63,z:35.68};
export function gunnarMark(h:Point,guest:boolean,visitor:Point|null,turn=0){
  const p=guest?{x:h.x+1.17,z:h.z+5.63}:visitor??SCARECROW;
  const yaw=(guest||visitor?-.58+turn*1.57:SCARECROW.yaw)-Math.PI/2;
  // Centre of the lowest 1.5 mm of Gunnar's mesh in bind space.
  const dx=-.0824*1.74,dz=.00225*1.74;
  return {x:p.x,z:p.z,yaw,footX:p.x+dx*Math.cos(yaw)+dz*Math.sin(yaw),
    footZ:p.z-dx*Math.sin(yaw)+dz*Math.cos(yaw)};
}

// Normalised cue positions are written only by the sequence clock.
export function winterAction(){
  return {parade:-1,call:-1,departure:0,arrival:0,nod:0,turn:0,bow:0,cheer:0};
}
export type WinterAction=ReturnType<typeof winterAction>;
export function goatMark(action:WinterAction){
  return {x:finaleGoat.x+2.75*(1-action.arrival)-.49*action.bow,
    z:finaleGoat.z+.64*(1-action.arrival)+.23*action.bow};
}
export function calledElf(i:number,a:WinterAction){
  const side=i%2?1:-1,row=i>>1;
  const t=Math.max(0,Math.min(1,a.call*1.72-i*.097));
  const follow=Math.max(0,Math.min(1,a.departure*1.45-i*.055));
  const x=-.75+side*(.42+row*.36)*t-2.9*follow;
  const z=33.6+t*(2.75-row*.39)+1.28*follow;
  return {x,z,visible:t>0,lift:Math.max(0,1-t*2)*.84+.46*Math.abs(Math.sin(t*Math.PI*2))*(1-t),
    yaw:follow>0?-1.15:t<.8?side*.42:Math.atan2(-1.08-x,35.72-z),
    clip:t<.45?'Flight':t<1||follow>0&&follow<1?'Walk':'Idle'};
}

export function bakeryPass(shop:Point & {yaw:number},progress:number){
  const yaw=shop.yaw+Math.PI/2;
  const lane=(d:number)=>({x:shop.x+Math.sin(shop.yaw)*3.25+d*Math.sin(yaw),
    z:shop.z+Math.cos(shop.yaw)*3.25+d*Math.cos(yaw)});
  const d=-3+8*progress;
  return {yaw,travel:d+3,goat:lane(d),sled:lane(d-2.14)};
}
