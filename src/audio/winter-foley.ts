// Short physical layers. Attack, noise bandwidth, grain density, resonant body and decay.
// No per-frame oscillators. Buffers are reused by the normal positional SFX voice pool.
const shapes = {
  ratchet: [.24,.009,.32,230,.68,9],
  water: [.51,.07,.66,320,1.14,24],
  puff: [.29,.047,.46,0,0,16],
  spring: [.31,.014,.15,410,1.52,7],
  clock: [.11,.003,.14,380,.82,3],
  chapel: [.89,.011,.18,430,.96,2],
  throw: [.25,.056,.25,0,0,17],
  plank: [.19,.002,.24,185,.82,5],
  snow: [.23, .024, .34, 115, .28, 54],
  cobble: [.13,.003,.22,245,.83,4],
  glide: [.51,.072,.44,0,0,47],
  parcel: [.29,.008,.57,163,.58,21],
  pine: [.24,.004,.25,134,.93,14],
  briar: [.35,.037,.47,194,.32,33],
  frost: [.38,.002,.72,1160,.54,6],
  star: [.45,.005,.21,782,.8,3],
  block: [.14,.002,.36,419,.85,4],
  rope: [.32,.1,.19,203,.42,35],
  loose: [.24,.012,.29,286,.78,12],
  wing: [.42,.11,.12,0,0,5],
  wheel: [.19,.006,.16,185,.9,7],
  runner: [.56,.084,.29,0,0,40],
  hoof: [.16,.004,.15,127,.94,6],
  drop: [.37,.004,.13,540,.97,1],
  spark: [.18,.002,.66,280,.3,10],
  brush: [.67,.12,.25,0,0,60],
  click: [.095,.003,.23,505,.88,2],
  warn: [.45,.035,.14,310,.86,2],
} as const;
export type WinterSound=keyof typeof shapes;
export function foley(context:BaseAudioContext,key:WinterSound,variant:number){
  const [seconds,attack,band,pitch,body,grains]=shapes[key];
  const rate=24000,buffer=context.createBuffer(1,Math.ceil(seconds*rate),rate),data=buffer.getChannelData(0);
  let seed=variant*7331+data.length;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const tone=pitch*(.96+.08*random()),bright=key==='star'||key==='frost'||key==='drop';
  let lo=0,slow=0,angle=0,grain=0,peak=.01;
  for(let i=0;i<data.length;i++){
    const t=i/rate,u=t/seconds;
    if(random()<grains/data.length)grain=random()*1.8;
    grain*=.987;
    lo+=(random()*2-1-lo)*band;
    slow+=(lo-slow)*.038;
    const noise=(lo-slow)*(.48+grain);
    const glide=key==='drop'?1+.68*Math.min(1,u*5):key==='warn'?1+.55*u:bright?1:1+.38*Math.exp(-t*45);
    angle+=6.2831853*tone*glide/rate;
    const ring=Math.sin(angle)+.28*Math.sin(angle*(bright?2.72:1.63))+.19*Math.sin(angle*3.12);
    const envelope=Math.min(1,t/attack)*Math.pow(1-u,bright?2.6:2)*Math.min(1,(seconds-t)*100);
    const tap=key==='snow'||key==='wheel'?1-.76*Math.exp(-((u-.33)**2)/.008):1;
    data[i]=envelope*tap*(noise*(1-body*.85)+body*ring*Math.exp(-u*(bright?1:5)));
    peak=Math.max(peak,Math.abs(data[i]));
  }
  for(let i=0;i<data.length;i++)data[i]*=.63/peak;
  return buffer;
}
