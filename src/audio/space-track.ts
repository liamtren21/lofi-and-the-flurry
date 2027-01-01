import * as ENGINE from '@gnsx/genesys.js';
import {connectMix} from './valley-mix.js';


export type Contact={key:number,until:number,hit:boolean,beat:number,phase:number,length:number};
export class SpaceTrack {
 private ctx:AudioContext;
 private output:GainNode;
 private disconnect:()=>void;
 private data?:AudioBuffer;
 private notes:[number,number][]=[];
 private loading=false;
 private retryAfter=0;
 private player?:AudioBufferSourceNode;
 private envelope?:GainNode;
 private start=0;
 private loopStart=0;
 private loopEnd=0;
 private armed=false;
 private index=0;
 private disposed=false;
 constructor(world:ENGINE.World){
  this.ctx=world.audioListener!.context;
  this.output=this.ctx.createGain();
  this.disconnect=connectMix(this.output,world.globalAudioManager.getBus('Music')!.getInput(),'Music');
  void this.load();
 }
 private async load(){
  if(this.loading||this.disposed||this.data)return;
  this.loading=true;
  this.retryAfter=performance.now()+60000;
  try{
   const meta=await ENGINE.resolveAssetPathsInText('@project/assets/audio/music/lanterns.json');
   const responseMeta=await fetch(meta.trim(),{cache:'no-store'});
   if(!responseMeta.ok)return;
   const {notes,loopStart=0,loopEnd}=await responseMeta.json();
   if(!Array.isArray(notes)||!notes.length)return;
   const url=await ENGINE.resolveAssetPathsInText('@project/assets/audio/music/lanterns.mp3');
   const response=await fetch(url.trim());
   if(!response.ok)throw Error(String(response.status));
   const data=await this.ctx.decodeAudioData(await response.arrayBuffer());
   const end=loopEnd??data.duration;
   if(!this.disposed&&loopStart>=0&&end<=data.duration&&notes.every(([at,key],i)=>Number.isFinite(at)&&at>=0&&at<end-loopStart&&(!i||at>notes[i-1][0])&&Number.isInteger(key)&&key>=0&&key<7)){
    this.loopStart=loopStart;this.loopEnd=end;this.notes=notes;this.data=data;
   }
  }catch(e){console.warn('Kalimba recording unavailable',e)}finally{this.loading=false}
 }
 setHidden(hidden:boolean){if(hidden)this.stop()}
 stop(){
  this.armed=false;
  if(!this.player||!this.envelope)return;
  const t=this.ctx.currentTime,g=this.envelope.gain;
  g.cancelScheduledValues(t);g.setTargetAtTime(0,t,.065);
  this.player.stop(t+.36);this.player=undefined;this.envelope=undefined;
 }
 update(playing:boolean,speaking:boolean):Contact|undefined{
  if(!playing||this.ctx.state!=='running'){this.stop();return}
  const t=this.ctx.currentTime;
  if(!this.armed){
   this.armed=true;
   // Never switch timbres halfway through a call if decoding finishes late.
   if(!this.data){if(performance.now()>=this.retryAfter)void this.load();return}
   const source=this.ctx.createBufferSource(),gain=this.ctx.createGain();
   source.buffer=this.data;source.loop=true;source.loopStart=this.loopStart;source.loopEnd=this.loopEnd;
   source.connect(gain).connect(this.output);
   source.onended=()=>{source.disconnect();gain.disconnect()};
   this.index=0;this.start=t+.16;
   this.player=source;this.envelope=gain;source.start(this.start,this.loopStart);
  }
  if(!this.player||!this.data)return;
  this.output.gain.setTargetAtTime(speaking?.12:.39,t,.055);
  const elapsed=t-this.start,len=this.loopEnd-this.loopStart,notes=this.notes,n=notes.length;
  const at=(i:number)=>Math.floor(i/n)*len+notes[i%n][0];
  // Use the audio clock. Drop missed contacts on a long frame.
  const hit=at(this.index)<=elapsed;
  if(hit){
   this.index=Math.max(this.index,Math.floor(elapsed/len)*n);
   while(at(this.index+1)<=elapsed)this.index++;
  }
  const i=this.index,until=at(i)-elapsed;
  if(hit)this.index++;
  const beat=Math.max(0,this.index-1),length=at(beat+1)-at(beat);
  return {key:notes[i%n][1],until,hit,beat,length,phase:Math.max(0,Math.min(1,(elapsed-at(beat))/length))};
 }
 dispose(){this.disposed=true;this.stop();this.disconnect();this.output.disconnect();this.data=undefined}
}
