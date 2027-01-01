import {controlRows,schemeOf} from './controls.js';
import type {ControlKind} from './hud.js';
import {forms} from '../game/valley-combat.js';
import {PAD_NAMES,type PadFamily} from './pad-names.js';

export const minis=['Ember','Moss','Frost','Spark'];
export function actions(kind:ControlKind,family:PadFamily){
 const p=PAD_NAMES[family], pad=kind==='pad',touch=kind==='touch';
 return {
  awaken:touch?'Tap the gauge':'Press '+(pad?p.north:'Q'),
  walk:pad?'Left stick':touch?'Drag on the left':'WASD or arrows',
  use:pad?'Press L3':touch?'Tap the marker':'Press E',
  ring:'Hold '+(pad?p.lt:touch?'the kalimba':'Space'),
  dodge:pad?p.west:touch?'Glide':'Shift',
  pick:(i:number)=>pad?p.north+' + D-pad ← to '+minis[i]:touch?'Tap '+minis[i]:(i+1)+' · '+minis[i]
 }
}
export function pages(a:ReturnType<typeof actions>){
 return [
 ['falls','The tapping ice',a.ring+' until the ice answers. The children need clean water.',a.walk+' to follow the marker. '+a.use+' to pick up the kalimba. '+a.ring+' to call the Minis.'],
 ['spring','Spring Square','Jobs, rescues and hits fill one team gauge. '+a.awaken+' at 100% for 15 seconds of Sui Legend.','At the pump · '+a.use+' once per job. Moss holds the lever. Ember fits the pin.'],
 ['filter','Filter Crossing',a.use+' twice to free the wheel and the scout. Send Frost to the inlet and Spark to the motor.','Walk beside the trolley. Hold any tune to call Minis. '+a.ring+' to melt snow blocking the track.'],
 ['well','The old well','Walk a full circle around the well. Stay 2–5 m from its centre.','Send Moss to hold the net. '+a.use+' at each of three knots. Wait out the crab’s tug.'],
 ['orchard','Orchard Terrace','Send Ember to the filter and Moss to the orchard. Stay close for three seconds.','Load the wheel, then walk with the cart. Let the raft take it across the river.'],
 ['ferry','The ferry',a.use+' at the landing or stand there for half a second. Stay aboard until you reach the far bank.','Follow the marker to the dam. Use '+a.dodge+' to dodge a sweep.'],
 ['dam','The sluice gates',a.use+' on green at each of the two joints. Send Moss to hold the brake.','Clear the branches. Send Spark to cut power. Fit the wheel, then release on green.'],
 ['school','The first cup','Ride the ferry back to Spring Square. '+a.use+' at the pump to test the water.','Go to Valley School and fill the waiting cup.']
 ];
}
import {readAloud,setReading} from '../audio/valley-mix.js';
export {readAloud};
export function bindGuide(root:HTMLElement,turn:()=>void,close:()=>void){
 const el=(s:string)=>root.querySelector<HTMLElement>(s)!;
 const reader=el('[data-read]');
 let refresh=()=>{};
 if(reader){
  reader.hidden=false;
  refresh=()=>{reader.textContent='Character voices · '+(readAloud()?'On':'Off');reader.setAttribute('aria-pressed',String(readAloud()))};
  reader.onclick=()=>{setReading(!readAloud());refresh();turn()};
  refresh();
 }
 let data:string[][]=[],i=0,keys=false,mini=-1;
 function draw(){
  const [photo,title,...steps]=data[i];
  el('.vf-team').querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===mini)));
  el('.vf-pages').hidden=keys;el('.vf-controls').hidden=!keys;
  el('[data-keys]').textContent=keys?'Field guide':'Controls';
  el('figure').dataset.photo=mini<0?photo:minis[mini].toLowerCase();
  el('small').textContent=mini>=0?'MINI   /   '+(mini+1):'STOP '+String(i+1).padStart(2,'0')+'   /   08';
  el('h2').textContent=mini<0?title:minis[mini];
  if(mini>=0)steps.splice(0,2,...profiles[mini]);
  el('ol').replaceChildren(...steps.map(s=>{const l=document.createElement('li');l.textContent=s;return l}));
  el('footer span').textContent=data.map((_,j)=>j===i?'●':'○').join(' ');
  (el('[data-prev]') as HTMLButtonElement).disabled=i===0&&mini<0;
  el('[data-next]').textContent=mini>=0?'Route ›':i===data.length-1?'Got it':'Next ›';
  el('.vf-book').scrollTop=0;
 }
 function go(n:number,show=false){turn();i=n;keys=show;draw()}
 let profiles:string[][]=[];
 function route(n:number){mini=-1;go(n)}
 el('[data-prev]').onclick=()=>route(mini>=0?i:Math.max(0,i-1));
 el('[data-next]').onclick=()=>mini>=0?route(i):i===data.length-1?close():go(i+1);
 el('[data-exit]').onclick=close;
 el('[data-keys]').onclick=()=>go(i,!keys);
 return {
  open(kind:ControlKind,family:PadFamily){
   refresh();const a=actions(kind,family);
   data=pages(a);i=0;keys=false;mini=-1;
   profiles=[
    ['Fit the pin at Spring Square. Later, open the filter line at the orchard.'],
    ['Hold the lever, the crab’s net or the dam brake. At the orchard, open the line to the trees.'],
    ['Freeze the inlet at Filter Crossing so the water stops pushing against the trolley.'],
    ['Start the trolley motor. At the dam, cut the power before fitting the wheel.']
   ].map(([text],j)=>[text,forms[j]+' · '+['Blast nearby foes.','Help fallen friends.','Freeze foes.','Chain lightning.'][j]+' Hits, rescues and jobs charge one team gauge. At 100%, '+(kind==='touch'?'tap the gauge':'press '+(kind==='pad'?PAD_NAMES[family].north:'Q'))+' to awaken everyone for 15 seconds.']);
   el('ul').replaceChildren(...controlRows(schemeOf(kind),family));
   el('.vf-team').replaceChildren(...minis.map((name,j)=>{
    const b=document.createElement('button');b.dataset.face=name.toLowerCase();
    b.textContent=a.pick(j);b.onclick=()=>{mini=mini===j?-1:j;go(i)};return b
   }));
   draw();
  },
  back(){if(keys)go(i);else if(mini>=0)route(i);else return false;return true}
 }
}
