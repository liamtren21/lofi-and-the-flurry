import {connectMix} from './valley-mix.js';
import {soundDoor,HOMES} from '../world/props.js';
import {loadLean} from './lean-decode.js';
import type {NightWorld} from '../game/night-world.js';
import {well} from '../game/delivery.js';
import type {Sfx} from './sfx.js';
import type * as ENGINE from '@gnsx/genesys.js';
import { owlCall } from './woodland-calls.js';
import { hypot2 } from '../util/math.js';

const beds=['pump','well','orchard','raft','ice','dam'] as const;
type Bed=typeof beds[number];
const TAU = Math.PI * 2;
interface Voice { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; filter: BiquadFilterNode }

function noiseLoop(context: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const rate = context.sampleRate, length = Math.floor(seconds * rate), fade = Math.floor(rate * 0.05);
  const buffer = context.createBuffer(1, length, rate), data = buffer.getChannelData(0);
  // The noise runs on past the loop's end for the length of the seam, so the head can be blended into it.
  const tail = new Float32Array(fade);
  let state = seed >>> 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length + fade; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const white = state / 2147483648 - 1;
    // Paul Kellet's economy pink filter: softer than white, like air in leaves.
    b0 = 0.99765 * b0 + white * 0.099046; b1 = 0.963 * b1 + white * 0.2965164; b2 = 0.57 * b2 + white * 1.0526913;
    const value = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    if (i < length) data[i] = value; else tail[i - length] = value;
  }
  // The loop starts on the sample that follows its last one, then fades into its own noise, so the wrap never clicks.
  for (let i = 0; i < fade; i++) { const angle = i / fade * Math.PI / 2; data[i] = data[i] * Math.sin(angle) + tail[i] * Math.cos(angle); }
  return buffer;
}

export class Ambience {
  private readonly context: AudioContext;
  private readonly unmix:()=>void;
  private readonly output: GainNode;
  private readonly brook: GainNode;
  private readonly windGain: GainNode;
  private readonly currentPan: StereoPannerNode;
  private readonly sources: (AudioScheduledSourceNode)[] = [];
  private readonly nodes: AudioNode[] = [];
  private readonly voices = new Set<Voice>();
  private hootBuffer: AudioBuffer | null = null;

  private started = false;
  private tension = 0;
  private speaking = false;
  private level = 0;
  private owlTimer = 18;
  private callGap = 0;
  private listenerX = 0;
  private listenerZ = 0;
  private rightX = 1;
  private rightZ = 0;
  private readonly ovenDoor=soundDoor('bakery')??{x:-8.75,z:13.56};
  private readonly tower=soundDoor('clock');
  private readonly ovenGain:GainNode;
  private readonly ovenPan:StereoPannerNode;
  private sites=new Map<Bed,{gain:GainNode,pan:StereoPannerNode,slot:number}>();
  private ovenReady=false;
  private chapelRest=18;
  private sample=0;
  private fire=0;
  private drop=0;
  private needles=4;
  private tick=1;
  private hidden = false;
  private disposed = false;
  /** The gain targets last handed to the audio clock (output, brook, wind, stereo pan); NaN until the first update. */
  private readonly aimed = [NaN, NaN, NaN, NaN, NaN, NaN];

  constructor(world: ENGINE.World) {
    if (!world.audioListener) throw new Error('Ambience requires the world audio listener.');
    this.context = world.audioListener.context;
    const bus = world.globalAudioManager.getBus('Ambience')?.getInput() ?? world.globalAudioManager.getBus('SFX')?.getInput();
    if (!bus) throw new Error('Ambience could not connect to a bus.');
    this.output = this.context.createGain(); this.output.gain.value = 0;
    this.unmix=connectMix(this.output,bus,'Ambience');
    this.ovenGain=this.context.createGain();this.ovenGain.gain.value=0;
    this.ovenPan=this.context.createStereoPanner();
    this.ovenGain.connect(this.ovenPan).connect(this.output);
    this.brook = this.context.createGain(); this.brook.gain.value = 0;
    this.windGain = this.context.createGain(); this.windGain.gain.value = 0.095; this.windGain.connect(this.output);
    this.currentPan = this.context.createStereoPanner(); this.brook.connect(this.currentPan);this.currentPan.connect(this.output);
  }

  /** Start the loops (needs a running context: call after the first tap). */
  start(): void {
    if (this.started || this.disposed || this.context.state !== 'running') return;
    this.started = true;
    const context = this.context, now = context.currentTime;
    this.hootBuffer ??= owlCall(context);

    // Wind: pink noise through a low-pass that breathes slowly.
    const wind = context.createBufferSource(); wind.buffer = noiseLoop(context, 7, 1234); wind.loop = true;
    const filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 0.6;
    const lfo = context.createOscillator(); lfo.frequency.value = 0.07;
    const depth = context.createGain(); depth.gain.value = 260;
    lfo.connect(depth); depth.connect(filter.frequency);
    const high=context.createBiquadFilter();high.type='highpass';high.frequency.value=125;high.Q.value=.54;
    const windFade=context.createGain(),waterFade=context.createGain();
    wind.connect(high);high.connect(filter);filter.connect(windFade).connect(this.windGain);
    const water=context.createBufferSource();water.buffer=noiseLoop(context,4.73,4059);water.loop=true;
    const eq=context.createBiquadFilter();eq.type='bandpass';eq.frequency.value=1250;eq.Q.value=.68;
    water.connect(eq);eq.connect(waterFade).connect(this.brook);
    this.nodes.push(filter, depth,eq,high,windFade,waterFade);
    wind.start(now); water.start(now); lfo.start(now);
    this.sources.push(wind, water, lfo);
    void this.loop('wind',this.windGain,wind,windFade,lfo);
    void this.loop('brook',this.brook,water,waterFade);
    void this.loop('oven',this.ovenGain);
    for(const name of beds){
      const gain=context.createGain(),pan=context.createStereoPanner();
      gain.gain.value=0;
      gain.connect(pan).connect(this.output);
      this.nodes.push(gain,pan);
      this.sites.set(name,{gain,pan,slot:this.aimed.push(NaN,NaN)-2});
      void this.loop(name,gain);
    }
  }

  private async loop(name:Bed|'wind'|'brook'|'oven',bus:GainNode,fallback?:AudioBufferSourceNode,old?:GainNode,lfo?:OscillatorNode){
    try {
      const folder=this.sites.has(name as Bed)?'valley-fx':'varco';
      const clip=await loadLean(this.context,'@project/assets/audio/'+folder+'/'+name+'.wav',24000);
      if(!clip||this.disposed)return;
      const source=this.context.createBufferSource(),fade=this.context.createGain(),now=this.context.currentTime;
      source.buffer=clip;source.loop=true;fade.gain.value=0;
      source.connect(fade).connect(bus);
      source.start(now);fade.gain.linearRampToValueAtTime(1,now+.6);
      this.nodes.push(fade);this.sources.push(source);
      if(fallback&&old){
        old.gain.setValueAtTime(1,now);old.gain.linearRampToValueAtTime(0,now+.6);
        fallback.onended=()=>{fallback.disconnect();fallback.buffer=null;};
        fallback.stop(now+.62);lfo?.stop(now+.62);
      }else if(name==='oven')this.ovenReady=true;
    }catch{ /* Generated wind and water, or sparse fireplace pops remain available. */ }
  }

  /** 0 on the title, 1 during a night. */
  setLevel(level: number): void { this.level = level; }

  /** 0 calm … 1 the Gloam is about to strike. */
  setTension(tension: number): void { this.tension = Math.max(0, Math.min(1, tension)); }

  setSpeaking(speaking: boolean): void { this.speaking = speaking; }

  /** 0 calm … 1 full gust: the leaves roar louder and brighter. */
  setWind(strength: number): void { this.wind = Math.max(0, Math.min(1, strength)); }
  private wind = 0;

  setListener(x: number, z: number, rightX: number, rightZ: number): void {
    this.listenerX = x; this.listenerZ = z; this.rightX = rightX; this.rightZ = rightZ;
  }

  update(dt:number,w:NightWorld,sfx:Sfx|null,paused:boolean,village:boolean):void{
    if(!this.started||this.disposed||this.hidden||this.context.state!=='running')return;
    const now=this.context.currentTime;
    this.aim(0,this.output.gain,this.level*(paused ? .2 : this.speaking ? .36 : w.keeper.ringing ? .49 : .93),now,.23);
    this.aim(2,this.windGain.gain,.095+this.wind*.16+this.tension*.046,now,.4);
    if(paused)return;
    if(!this.speaking){
      this.hootBuffer=sfx?.sample('owl')??this.hootBuffer;
      this.updateBirds(dt);
    }
    this.sample-=dt;
    if(this.sample>0)return;
    const step=.14-this.sample;this.sample=.14;
    const x=this.listenerX,z=this.listenerZ,river=village?w.map.streamInEarshot(x,z):null;
    this.aim(1,this.brook.gain,river ? .23*(1-river.distance/11)**2*(w.valley?.water===undefined?1:.09+.182*w.valley.water):0,now,.42);
    this.aim(3,this.currentPan.pan,river?Math.max(-.8,Math.min(.8,((river.x-x)*this.rightX+(river.z-z)*this.rightZ)/9)):0,now,.32);

    const near=(a:{x:number;z:number},radius:number)=>Math.max(0,1-Math.hypot(x-a.x,z-a.z)/radius);
    const q=village?w.valley:undefined,water=q?.water??0;
    const site=(name:Bed,sx:number,sz:number,radius:number,volume:number)=>{
      const layer=this.sites.get(name);
      if(!layer)return;
      const dx=sx-x,dz=sz-z;
      const f=Math.max(0,1-Math.hypot(dx,dz)/radius);
      this.aim(layer.slot,layer.gain.gain,q?volume*f*f*(3-2*f):0,now,.38);
      this.aim(layer.slot+1,layer.pan.pan,Math.max(-.76,Math.min(.76,(dx*this.rightX+dz*this.rightZ)/7)),now,.23);
    };
    site('pump',0,33,12,water?.15:0);
    site('well',-6.9,-14.25,11,water>=3?.22:.085);
    site('orchard',34,-41,23,water>=4?.17:.095);
    const boat=w.teacup;
    site('raft',boat.x,boat.z,13,boat.ferrying?.23:boat.launched?.105:0);
    site('ice',-2,-74,21,water===5?.015:.18);
    site('dam',-2,-75,24,water===5?.17:0);
    const oven=this.ovenDoor;
    this.aim(4,this.ovenGain.gain,village&&!w.valley ? .62*near(oven,12)**1.6 : 0,now,.42);
    this.aim(5,this.ovenPan.pan,Math.max(-.8,Math.min(.8,((oven.x-x)*this.rightX+(oven.z-z)*this.rightZ)/8)),now,.22);
    if(q&&sfx&&!this.speaking&&!w.keeper.ringing){
      const crossing={x:-2,z:10},school={x:-26.99,z:25.45};
      if((this.drop-=step)<=0){
        this.drop=water>=2?1.8+Math.random()*2.4:4+Math.random()*3;
        const sample=sfx.sample(water>=2?'water':'drop');
        const strength=near(crossing,12);
        if(sample&&strength>0)this.distant(sample,crossing.x,crossing.z,.22*strength,.79+Math.random()*.28);
      }
      if((this.fire-=step)<=0){
        this.fire=1.9+Math.random()*3.8;
        const sample=sfx.sample('crackle'),strength=near(school,10);
        if(sample&&strength>0)this.distant(sample,school.x,school.z,.18*strength,.84+Math.random()*.24);
      }
      if((this.needles-=step)<=0){
        this.needles=6+Math.random()*10;
        const sample=sfx.sample('brush'),angle=Math.random()*TAU;
        if(sample&&w.map.trailDistance(x,z)>0)this.distant(sample,x+6*Math.cos(angle),z+6*Math.sin(angle),.095+this.wind*.08,.76+Math.random()*.2);
      }
    }
    if(w.valley||!village||!sfx||this.speaking||w.route.active||w.route.scene)return;
    const chapel=HOMES[HOMES.length-1];
    if(near(chapel,22)>.1&&(this.chapelRest-=step)<=0&&w.route.seen.has('chapel')){
      sfx.winter('chapel',chapel,.15*near(chapel,22),.92,12);
      this.chapelRest=48+Math.random()*28;
    }
    if((this.fire-=step)<=0){
      this.fire=.36+Math.random()*1.56;
      if(!this.ovenReady&&near(oven,11)>.12)sfx.playAt('crackle',oven.x,oven.z,{volume:.4*near(oven,11),rate:.82+Math.random()*.32});
    }
    if((this.tick-=step)<=0){
      this.tick=1+this.tick%1;
      const clock=this.tower&&near(this.tower,9)>near(w.hearth,9)?this.tower:w.hearth;
      if(near(clock,9)>.16)sfx.winter('clock',clock,.135*near(clock,9));
    }
    if((this.drop-=step)<=0){
      this.drop=1.6+Math.random()*3.8;
      const at=near(well,9)>.1?well:river;
      if(at)sfx.winter('drop',at,.106*near(at,11),.65+Math.random()*.35);
    }
    if((this.needles-=step)<=0){
      this.needles=5+Math.random()*9;
      const theta=Math.random()*TAU;
      sfx.winter('brush',{x:x+9*Math.cos(theta),z:z+9*Math.sin(theta)},.13+this.wind*.12,.55+Math.random()*.24);
    }
  }

  /**
   * Send a gain toward a new target, but only once it has moved: every call is an automation event on the audio
   * thread. A target of zero always lands, so a fading part ends in silence.
   */
  private aim(slot: number, param: AudioParam, target: number, now: number, timeConstant: number): void {
    const moved = Math.abs(target - this.aimed[slot]);
    if (moved < 0.004 && (target > 0 || moved === 0)) return;
    this.aimed[slot] = target;
    param.setTargetAtTime(target, now, timeConstant);
  }

  private updateBirds(dt: number): void {
    this.owlTimer -= dt; this.callGap -= dt;
    if (this.callGap > 0 || this.tension > 0.4) return;
    if (this.owlTimer <= 0 && this.hootBuffer) {
      this.owlTimer = 38 + Math.random() * 28; this.callGap = 7;
      const angle = Math.random() * TAU, reach = 22 + Math.random() * 14;
      this.distant(this.hootBuffer, this.listenerX + Math.cos(angle) * reach, this.listenerZ + Math.sin(angle) * reach, 0.4, 0.95 + Math.random() * 0.08);
    }
  }

  private distant(buffer: AudioBuffer, x: number, z: number, volume: number, rate: number): void {
    const dx = x - this.listenerX, dz = z - this.listenerZ, distance = hypot2(dx, dz);
    const pan = Math.max(-0.75, Math.min(0.75, (dx * this.rightX + dz * this.rightZ) / Math.max(18, distance)));
    this.oneShot(buffer, volume / (1 + distance * 0.035), pan, rate, Math.max(850, 2300 - distance * 27));
  }

  private oneShot(buffer: AudioBuffer, volume: number, pan: number, rate = 1, cutoff = 2000): void {
    if (this.disposed || this.hidden || this.context.state !== 'running' || this.voices.size >= 4) return;
    const source = this.context.createBufferSource(), gain = this.context.createGain(), panner = this.context.createStereoPanner(), filter = this.context.createBiquadFilter();
    source.buffer = buffer; source.playbackRate.value = rate; gain.gain.value = volume; panner.pan.value = pan;
    filter.type = 'lowpass'; filter.frequency.value = cutoff; filter.Q.value = 0.4;
    source.connect(filter); filter.connect(gain); gain.connect(panner); panner.connect(this.output);
    const voice: Voice = { source, gain, pan: panner, filter }; this.voices.add(voice);
    source.onended = () => this.releaseVoice(voice);
    source.start();
  }

  private releaseVoice(voice: Voice): void {
    voice.source.onended = null; voice.source.disconnect(); voice.gain.disconnect(); voice.pan.disconnect(); voice.filter.disconnect();
    this.voices.delete(voice);
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!hidden || this.disposed) return;
    for (const voice of this.voices) { voice.source.stop(); this.releaseVoice(voice); }
    // The loops keep sounding in a hidden tab and update() cannot run there, so hush the whole bed here; the first
    // update after the tab returns brings it back.
    const now = this.context.currentTime;
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(0, now, 0.05);
    this.aimed[0] = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const voice of this.voices) { voice.source.stop(); this.releaseVoice(voice); }
    for (const source of this.sources) { try { source.stop(); } catch { /* Never started. */ } source.disconnect(); }
    for (const node of this.nodes) node.disconnect();
    this.ovenGain.disconnect();this.ovenPan.disconnect();
    this.brook.disconnect(); this.windGain.disconnect(); this.currentPan.disconnect();
    this.unmix();this.output.disconnect();
  }
}
