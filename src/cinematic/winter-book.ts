import {winterAction} from './winter-marks.js';
import { LOOKS } from './grade.js';
import { noteRates } from '../story/melody.js';
import { Sequence } from './sequence.js';
import { track, easeInOut } from './shot.js';
import { say, fader, graded, type SceneKit } from './cutscene.js';

export function winterBook(kit: SceneKit, finale: boolean): Sequence {
  const seq=Object.assign(new Sequence(),{name:finale?'finale':'intro'});
  const {world,stage,sfx}=kit;
  const y=world.map.ground(0,30), winter=world.winter;
  const gold={...LOOKS.play,exposure:1.2,saturation:1.19,glow:.76,candles:1.11,fog:.032};
  const wide=()=>track([[5.8,y+8.6,54],[3.9,y+7.2,51],[1.8,y+6.4,49]],
    [[0,y+5.25,30],[0,y+5.55,30]],[.98,.95],easeInOut,{blur:.35});
  const action=winter.action=winterAction();
  graded(seq,kit);
  const fade=fader(seq,kit,1,0,.65);
  seq.cue({at:0,start:()=>{
    stage.reset();
    kit.grade.cut(finale?LOOKS.play:gold);
    if(finale)stage.keeperBox(false);
    stage.place(finale?-3.7:-3.45,finale?36.43:34.84,1.24);
    if(!finale){action.call=0;action.parade=0;}
    winter.rise=0;winter.gift=finale?0:-1;
    winter.crown=!finale;
  }});
  if(!finale){
    const bell=say(seq,kit,.7,'winter.bell')+.15;
    // Leave the crown in frame for a beat after the bell.
    const close=bell*.57, empty=bell+1.1;
    seq.shot(0,close,wide());
    seq.shot(close,empty-close,track([[1.8,y+9.85,40],[.45,y+10.12,38.5]],
      [[0,y+10.27,30],[0,y+10.48,30]],[.73,.64],easeInOut,{blur:1.12}));
    seq.cue({at:bell,start:()=>{
      winter.crown=false;stage.keeperAct("worry");kit.grade.to(LOOKS.cold,1.35);
      if(!seq.skipping)sfx?.play('toll',{volume:.6});
    }});
    const answer=Math.max(empty+5.5,say(seq,kit,bell+.4,'winter.silence','cold')+.4);
    seq.cue({at:bell,start:()=>stage.walk([[-1.05,35.72]],.31)});
    seq.cue({at:empty+1.3,start:()=>stage.face(.44)});
    const clue=bell+.4+kit.narrator.rows('winter.silence')[1];
    seq.shot(empty,clue-empty,track([[2.2,y+1.04,39.7],[1.37,y+1.28,39.2]],
      [[-.83,y+.96,35.72]],[.78,.71],easeInOut,{blur:1.15}));
    seq.cue({at:clue,length:answer-clue,tick:u=>{action.parade=u;},end:()=>{action.parade=-1;}});
    const shop=world.map.props.houses.find(h=>h.seed===2)!;
    const floor=world.map.ground(shop.x,shop.z);
    const front=(d:number,u:number,h:number):[number,number,number]=>[
      shop.x+Math.sin(shop.yaw)*d+Math.cos(shop.yaw)*u,floor+h,
      shop.z+Math.cos(shop.yaw)*d-Math.sin(shop.yaw)*u];
    seq.shot(clue,answer-clue,track([front(7.56,-1.2,2.65),front(6.72,-.32,1.56)],
      [front(2.7,-1.48,1.11),front(2.75,1.4,1)],[1.11,1.12]));
    const stop=say(seq,kit,answer,'winter.tune')+1;
    const call=answer+kit.narrator.rows('winter.tune')[1];
    seq.cue({at:answer,start:()=>{stage.box=true;kit.grade.to(gold,2);stage.keeperWatch({x:-.88,y:y+.59,z:36.16});}});
    seq.shot(answer,call-answer,track([[.41,y+.82,38.55],[.03,y+.97,38.29]],
      [[-.94,y+.69,35.95],[-1,y+.94,35.76]],[.69,.76],easeInOut,{blur:1.25,focus:[2.63,2.78]}));
    seq.cue({at:call,start:()=>{stage.keeperAct("resolve");stage.keeperWatch(null);stage.face(2.93);}});
    seq.cue({at:call,length:1.95,tick:u=>{action.call=u;},end:()=>{stage.box=false;}});
    seq.cue({at:call+2.02,length:Math.max(.5,stop-call-2.02),start:()=>{
      stage.walk([[-2.14,36.28],[-4.1,37.05]],.41);
    },tick:u=>{action.departure=u;}});
    seq.shot(call,stop-call,track([[-3.7,y+1.33,39.3],[-3.12,y+2.18,41],[-2.65,y+2.37,42.2]],
      [[-.65,y+1,34.7],[-1.25,y+.83,35.5],[-3.45,y+.82,36.6]],[.89,.99],easeInOut,{blur:.52}));
    seq.cue({at:stop-.72,start:()=>fade.to(1,.65)});
  }else{
    const give=say(seq,kit,.65,'winter.gunnar')+.3;
    const back=say(seq,kit,give,'winter.present')+.45;
    // Keep Gunnar screen right, Britta screen left through the exchange.
    const pair=.65+kit.narrator.rows('winter.gunnar')[1];
    seq.cue({at:.65,length:pair-.65,tick:u=>{action.nod=Math.sin(Math.PI*Math.min(1,u*2.6))**2;}});
    seq.cue({at:pair-.35,length:2.35,start:()=>stage.walk([[-1.04,35.94]],.29),
      tick:u=>{action.arrival=easeInOut(u);},end:()=>stage.face(1.5)});
    seq.cue({at:give,start:()=>{stage.keeperWatch({x:.3,y:y+1.21,z:35.83});stage.keeperAct('resolve');}});
    seq.shot(0,pair,track([[.12,y+1.42,40.18],[.62,y+1.26,39.82]],
      [[1.04,y+.94,35.63]],[.72,.68],easeInOut,{blur:1.15}));
    seq.shot(pair,give-pair,track([[.75,y+1.46,41.63],[.17,y+1.2,40.52]],
      [[.56,y+.91,35.78]],[.83,.86]));
    const thanks=give+kit.narrator.rows('winter.present')[1];
    seq.shot(give,thanks-give,track([[-.45,y+1.38,42.8],[-.6,y+1.22,42.1]],
      [[-.88,y+.95,35.9]],[.94,.92]));
    seq.shot(thanks,back-thanks,track([[.03,y+1.32,39.97],[.18,y+1.47,40.61]],
      [[.74,y+1.14,35.83],[.62,y+1.17,35.79]],[.83,.79]));
    seq.cue({at:give,length:1.7,tick:u=>{winter.gift=easeInOut(u);}});
    for(let i=0;i<4;i++)seq.cue({at:back+i*.48,start:()=>{
      if(!seq.skipping)sfx?.play('chime',{rate:noteRates[i],volume:.36});
    }});
    const light=back+2.5;
    seq.cue({at:back,length:2.5,tick:u=>{winter.rise=easeInOut(u);}});
    // Match the actual curved flight of the star, including its outward arc.
    seq.cue({at:back,length:2.5,tick:u=>stage.keeperWatch({x:0,y:y+1.27+9.25*easeInOut(u),z:30.3})});
    seq.shot(back,2.5,(out,u)=>{
      const t=easeInOut(u),arc=Math.sin(Math.PI*t);
      out.tx=.27*(1-t)-.42*arc;out.ty=y+1.27+9.252*t;out.tz=35.83-5.556*t+2.12*arc;
      out.x=.18+2.2*arc+.42*t;out.y=out.ty+.2-.62*t;out.z=out.tz+4.78+3.22*t;
      out.fov=.77-.07*t;out.blur=.83;out.focus=null;out.roll=0;
    });
    seq.cue({at:light,start:()=>{
      winter.crown=true;stage.keeperAct("cheer");kit.grade.to(gold,1.4);
      world.hearth.wake(3,true);world.setHearthKindle(1);
      if(!seq.skipping){sfx?.play('kindled',{volume:.7});sfx?.play('toll',{volume:.45});}
    }});
    const reply=say(seq,kit,light+.35,'winter.star')+.35;
    const stop=say(seq,kit,reply,'winter.next')+1.4;
    seq.shot(light,reply-light,track([[.6,y+10.102,38.274],[1.13,y+9.76,40.6],[2.3,y+8.1,44.2]],
      [[0,y+10.522,30.274],[0,y+9.85,30],[0,y+8,30]],[.7,.88]));
    const end=reply+kit.narrator.rows('winter.next')[1];
    seq.cue({at:reply-.5,length:1.35,tick:u=>{action.turn=easeInOut(u);},end:()=>stage.keeperWatch(null)});
    seq.cue({at:reply,length:end-reply,tick:u=>{action.bow=easeInOut(Math.min(1,u*2.6));}});
    seq.cue({at:light,length:stop-light,tick:u=>{action.cheer=u;}});
    seq.shot(reply,end-reply,track([[-.36,y+1.2,40.2],[.77,y+1.18,39.85]],
      [[1.86,y+.94,35.56]],[.79,.73]));
    const pull=wide(), wideAt=stop-1.65;
    seq.shot(end,wideAt-end,(out,u)=>{
      const k=world.keeper;
      out.x=k.x+2.35-.35*u;out.y=y+1.25;out.z=k.z+3.2;
      out.tx=k.x;out.ty=y+.82;out.tz=k.z;
      out.fov=.85;out.blur=.3;out.roll=0;out.focus=null;
    });
    seq.shot(wideAt,stop-wideAt,(out,u,seconds)=>pull(out,1-u,seconds));
    seq.cue({at:stop-1,start:()=>fade.to(1,.95)});
  }
  return seq;
}
