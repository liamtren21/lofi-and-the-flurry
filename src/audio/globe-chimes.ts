// A little winter waltz. Keep the pin positions shared by the sound and the staff.
export const BOX_BEAT = 60 / 81.8;
export const BOX_BEATS_PER_BAR = 3;
export const BOX_BEATS: number[] = [];
export const BOX_NOTES: number[] = [];
// Bass, inner voice, then six melody slots per bar. The quieter pins answer in the rests.
const bars = [
  [50,69,78,0,76,78,81,0], [54,69,74,0,0,73,74,0],
  [55,71,76,0,79,0,78,76], [57,69,73,0,0,0,69,0],
  [59,66,74,0,78,0,81,83], [54,69,81,0,0,78,76,0],
  [55,71,74,0,71,74,76,0], [57,69,73,0,0,0,0,76],
  [50,69,78,0,76,78,81,0], [52,67,83,0,0,81,79,0],
  [54,69,78,0,74,0,73,74], [59,66,76,0,0,0,78,0],
  [55,71,79,0,83,0,81,79], [50,69,78,0,0,74,76,78],
  [57,67,76,0,73,0,69,0], [50,66,74,0,0,0,0,0],
];
export const BOX_LOOP = [0, bars.length * BOX_BEATS_PER_BAR * BOX_BEAT];
const pins: number[][] = [];
bars.forEach(([root, inner, ...melody], bar) => {
  melody.forEach((pitch,slot)=>{
    const time=(bar*3+slot/2)*BOX_BEAT;
    const beat=BOX_BEATS.length/2;
    if (!(slot%2)) BOX_BEATS.push(time,slot/2);
    const backing=[root,root+12,inner,root+12,inner,0][slot];
    if(backing) pins.push([time+.021,backing,slot === 0 ? .44 : pitch ? .13 : .31]);
    const note=pitch||backing;
    if(note) BOX_NOTES.push(time,note,pitch?1:.38,slot%2?-1:beat);
    if(pitch) pins.push([time,pitch,slot === 0 ? .96 : slot % 2 ? .63 : .83]);
  });
});

// Render each tuned tine only once. Wrap its decay and wooden case reflections over the seam.
export function makeChimes(context:AudioContext):AudioBuffer {
  const rate=24000, n=Math.round(rate*BOX_LOOP[1]);
  const buffer=context.createBuffer(2,n,rate);
  const cache=new Map<number,Float32Array>();
  for(const [start,pitch,gain] of pins){
    let sample=cache.get(pitch);
    if(!sample){
      sample=new Float32Array(rate*3);
      const omega=2*Math.PI*440*2**((pitch-69)/12)/rate;
      const decay=pitch<68?2.5:2.02;
      for(let j=0;j<sample.length;j++){
        const t=j/rate, phase=j*omega;
        const body=.76*Math.sin(phase)+.24*Math.sin(phase*1.0018);
        const edge=.18*Math.sin(phase*2.01)+.075*Math.sin(phase*4.12)*Math.exp(-13*t);
        sample[j]=.285*Math.min(1,t*140,(3-t)*6)*Math.exp(-decay*t)*(body+edge*Math.exp(-4*t));
      }
      cache.set(pitch,sample);
    }
    const pan=Math.max(-.2,Math.min(.2,(pitch-69)*.012));
    for(let c=0;c<2;c++){
      const out=buffer.getChannelData(c), volume=gain*(1+(c?pan:-pan));
      let offset=Math.round(start*rate);
      for(let j=0;j<sample.length;j++){
        if(offset>=n)offset-=n;
        out[offset++]+=volume*sample[j];
      }
    }
  }
  for(let c=0;c<2;c++){
    const out=buffer.getChannelData(c),dry=out.slice();
    for(const [delay,level] of [[.049+c*.013,.11],[.112-c*.017,.075],[.236+c*.021,.045],[.358-c*.043,.025]]){
      const lag=Math.round(delay*rate);
      for(let j=0;j<n;j++)out[j]+=level*dry[(j+n-lag)%n];
    }
  }
  return buffer;
}
