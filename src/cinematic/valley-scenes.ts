import {mouth} from './valley-mouth.js';
import {dialogue} from './valley-lines.js';
import type {Voice} from '../audio/voice.js';
import {readAloud} from '../ui/valley-guide.js';
import {Sequence} from './sequence.js';
import {track,type Vec} from './shot.js';
import {Cutscene} from './cutscene.js';
import type {NightWorld} from '../game/night-world.js';
import type {Subtitles} from '../ui/subtitles.js';

// Centre of the conversation, direction towards the audience, resident.
const marks={
 school:[-25.99,24.35,-1,'kid'], ice:[0,40.55,-1,'chief'],
 spring:[0,34,1,'sage'],filter:[-2.05,11.65,1,'scout'],
 well:[-7.55,-10.96,1,'diver'],orchard:[34.24,-38.47,1,'grower'],
 ferry:[3,-39.8,1,'scout'],dam:[-3.7,-72.64,1,'maker']
} as const;
type Site=keyof typeof marks;
export type ValleyShot={site:Site;id:string;index:number;resident:string;actor:string;
 x:number;z:number;sign:number;u:number;seconds:number;hero:string;gesture:string;team:boolean;jaw:number;round:number};
const actions:Record<string,[string,string]>={
 knock:['Inspect','Offer'],flask:['Inspect','Welcome'],pump:['Work','Hammer'],
 net:['Inspect','Inspect'],cable:['Work','Wave'],power:['Cheer','Wave'],push:['Work','Wave'],
 wrap:['Inspect','Signal'],rope:['Work','Signal'],knots:['Inspect','Signal'],
 valves:['Work','Turn'],wheel:['Cheer','Turn'],haul:['Work','Turn'],cross:['Cheer','Wave'],
 joint:['Inspect','Hammer'],brake:['Work','Hammer'],debris:['Work','Hammer'],
 isolate:['Inspect','Hammer'],axle:['Work','Hammer'],release:['Inspect','Hammer'],
 return:['Cheer','Inspect'],sample:['Inspect','Inspect'],cup:['Cheer','Inspect'],end:['Cheer','Offer']
};
const duties:Record<string,string>={kid:'Offer',chief:'Welcome',sage:'Inspect',maker:'Hammer',scout:'Wave',diver:'Signal',grower:'Turn'};
// Warm only the next scene during gameplay. Voice.load shares in-flight requests.
export function prepareDialogue(id:string,voice?:Voice|null){
 if(!voice||!readAloud())return;
 for(const line of dialogue[id as keyof typeof dialogue]??[])
  void voice.load('@project/assets/audio/valley-en/'+line[4]).catch(()=>null);
}

export function valleyScene(w:NightWorld,id:string,subs:Subtitles,finish:()=>void,voice?:Voice|null,part:'all'|'depart'|'arrive'='all'){
 const script=dialogue[id as keyof typeof dialogue];if(!script)return;
 const list=script.filter(line=>part==='all'||(line[0]===script[0][0])===(part==='depart'));
 const seq=new Sequence();seq.name='valley.'+id;
 const q=w.valley;
 const takes:Array<AudioBuffer|null|undefined>=[];
 const gates:{at:number;wait:number;retried?:boolean}[]=[];
 const paths=list.map(line=>'@project/assets/audio/valley-en/'+line[4]);
 let closed=false;
 function request(i:number){
  if(!voice||closed||seq.skipping||!readAloud())return;
  takes[i]=undefined;
  void voice.load(paths[i]).then(b=>{takes[i]=b},()=>{takes[i]=null});
 }
 if(voice&&readAloud()){
  voice.wakeDialogue?.();
  list.forEach((_,i)=>request(i));
 }
 // Keep the shot before its cue while the audio bus wakes or a take retries.
 let gate=0;
 seq.limitTime=(next,dt)=>{
  while(gate<gates.length&&next>=gates[gate].at){
   const g=gates[gate];
   if(voice&&readAloud()){
    if(!(gate in takes)&&!g.wait)request(gate);
    if(takes[gate]===null&&!g.retried){
     g.retried=true;
     request(gate);
    }
    if(voice.playable===false&&!g.wait)voice.wakeDialogue?.();
    if((takes[gate]===undefined||voice.playable===false)&&(g.wait+=dt)<5)return g.at-.00001;
   }
   gate++;
  }
  return next;
 };
 let at=0;
 for(const [index,[site,speaker,text,seconds]] of list.entries()){
  const [x,z,sign,local]=marks[site];
  const resident=speaker!=='lofi'?speaker:id==='flask'?'chief':local;
  const [hero,gesture]=actions[id];
  const team=['pump','power','rope','brake','isolate','end'].includes(id);
  const shot:ValleyShot={site,id,index,x,z,sign,resident,actor:speaker,u:0,seconds:0,hero,
   gesture:duties[resident]||gesture,team,jaw:0,round:0};
  const first=index===0,cut=first||site!==list[index-1][0];
  const lead=first?.63:cut?.31:.19,hold=Math.max(seconds+.58,1.98,text.length/16);
  const length=lead+hold;
  const finale=id==='end'&&index===list.length-1;
  const wide=finale||team||id==='knock'&&first||id==='flask'&&first;
  const side=speaker==='lofi'?-1:1;
  const tx=x+sign*side*(wide?.025:.44);
  const y=w.map.ground(tx,z);
  const range=wide?3.85:3.05;
  const aim:Vec=[tx,y+(team?.53:.62),z];
  const eye=(dx:number,h:number,d:number):Vec=>[x+sign*dx,Math.max(y+h,w.map.ground(x+sign*dx,z+sign*d)+.48),z+sign*d];
  const offset=side*(wide?.38:.8);
  // Stay on one side of the eyeline. Establish the landmark then settle on
  // the speaker. The final school shot opens out to include all four cups.
  const start=eye(-offset,cut?1.67:1.22,range+(cut?.76:.21));
  const end=finale?eye(.35,2.85,6.2):eye(-offset*.42,team?1.48:1.07,range-.22);
  seq.shot(at,length,track([start,end],[aim],[.94,finale?1:.88],undefined,{blur:.055}),cut?0:.14);
  seq.cue({at,length,start:()=>{if(q&&!seq.skipping)q.shot=shot},tick:(u,t)=>{shot.u=u;shot.seconds=t}});
  const curve=mouth[list[index][4]];
  gates.push({at:at+lead,wait:0});
  let open=false,voiced=false;
  seq.cue({at:at+lead,length:hold,start:()=>{
   if(seq.skipping)return;
   open=true;if(q)q.speaker=speaker;
   const buffer=takes[index];
   if(buffer&&voice&&readAloud())voiced=voice.play(buffer);
   // Only suppress the subtitle reader if the recorded source actually started.
   subs.present([text],[0],[seconds],'warm','valley','valley.'+speaker,voiced);
  },tick:(_,t)=>{
    if(seq.skipping)return;
    const playhead=voiced&&voice?(voice.speaking?voice.position:seconds):t;
    const frame=playhead*25,base=Math.floor(frame),fraction=frame-base;
    const a=parseInt(curve.slice(base*2,base*2+2),16)||0;
    const b=parseInt(curve.slice(base*2+2,base*2+4),16)||0;
    shot.jaw=((a>>4)*(1-fraction)+(b>>4)*fraction)/15;
    shot.round=((a&15)*(1-fraction)+(b&15)*fraction)/15;
    subs.setTime(t)},end:()=>{
   shot.jaw=shot.round=0;if(open){open=false;if(q)q.speaker='';voice?.stop(.035);subs.clear()}
  }});
  at+=length;
  // Give the player a clear view of the next objective after the line.
  if(index===list.length-1&&part!=='depart'){
   const details:Record<string,[number,number,number,number]>={
    pump:[-.67,32.37,.87,2.35],net:[-2,10,.78,3.35],
    wrap:[-6.9,-14.25,1,4],knots:[-6.9,-14.25,.66,3.55],
    valves:[32.83,-41.69,.74,2.8],joint:[-3.9,-75.8,1.65,5],
    cross:[3,-42.16,.28,4.8],sample:[0,30,1.02,4.15]
   };
   const detail=details[id];
   if(detail){
    const [cx,cz,cy,d]=detail,level=w.map.ground(cx,cz)+cy;
    at=seq.shot(at,1.47,track([[cx+.46,level+d*.48,cz+d],[cx+.08,level+d*.36,cz+d*.87]],
      [[cx,level,cz]],[.87,.83],undefined,{blur:.03}));
   }
  }
 }
 return new Cutscene(seq,{letterbox:true,skippable:true,handBack:.57,onEnd:()=>{
  closed=true;
  if(q){q.speaker='';if(!q.preview)q.shot=undefined}subs.clear();finish()
 }});
}
