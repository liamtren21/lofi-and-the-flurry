const voiceKey='lofi.guide.readAloud';
let read=true;
try{read=localStorage.getItem(voiceKey)!=='no'}catch{}
export const readAloud=()=>read;
export function setReading(on:boolean){read=on;
 if(on&&!levels[3])levels[3]=1;
 taps.forEach((i,tap)=>{if(i===3)tap.gain.setTargetAtTime(on?levels[3]:0,tap.context.currentTime,.02)});
 try{localStorage.setItem(voiceKey,read?'yes':'no')}catch{}}

const groups=['Music','Ambience','SFX','Voice'] as const;
const names=['Music','Environment','Effects','Voices'];
type Group=typeof groups[number];
const key='lofi.mix.1';
const levels=[1,1,1,1];
try{
 const saved=JSON.parse(localStorage.getItem(key)||'[]');
 groups.forEach((_,i)=>{if(Number.isFinite(saved?.[i]))levels[i]=Math.min(1,Math.max(0,saved[i]))});
}catch{}
const taps=new Map<GainNode,number>();
// Keep the player's trim separate from fades, ducking and the master mute.
export function connectMix(output:GainNode,bus:AudioNode,group:Group){
 const tap=output.context.createGain(),i=groups.indexOf(group);
 tap.gain.value=i===3&&!read?0:levels[i];output.connect(tap).connect(bus);taps.set(tap,i);
 return ()=>{taps.delete(tap);tap.disconnect()};
}
export function bindMixer(root:HTMLElement){
 const refresh=()=>root.querySelectorAll<HTMLInputElement>('input').forEach((input,i)=>{
  input.value=String(i===3&&!readAloud()?0:Math.round(levels[i]*100));
  input.nextElementSibling!.textContent=input.value+'%';
 });
 root.classList.add('vf-mix');
 groups.forEach((group,i)=>{
  const label=document.createElement('label');
  label.innerHTML='<span>'+names[i]+'</span><input type="range" min="0" max="100" step="1"><output></output>';
  const input=label.querySelector('input')!;
  input.oninput=()=>{
   levels[i]=Number(input.value)/100;if(i===3)setReading(levels[i]>0);
   try{localStorage.setItem(key,JSON.stringify(levels.map((v,j)=>j===3&&!v?1:v)))}catch{}
   taps.forEach((index,tap)=>{if(i===index)tap.gain.setTargetAtTime(levels[i],tap.context.currentTime,.02)});
   refresh();
  };
  root.appendChild(label);
 });
 refresh();return refresh;
}
