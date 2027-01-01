import {winterBook} from './winter-book.js';
import {creditsScene} from './credits-scene.js';
import {reunionScene,grannyAtWellHouse} from './story-scenes.js';
import {HourGoals} from '../game/hour-goal.js';
import {firPass,gateScene,villageScene} from './village-scenes.js';
import {doorstep,scarfStop} from '../game/delivery.js';
import {gunnarMark} from './winter-marks.js';
import type {SceneKit} from './cutscene.js';

// Each screening starts from a fresh world. Never invoke campaign completion callbacks.
export function screening(kit:SceneKit,id:string,n:number){
  const {world:w,stage}=kit;
  w.begin({night:n,crew:8,lanterns:[],found:n>=4,finale:n===5,won:false,gloamBeaten:n>=4});
  const r=w.route;
  if(id==='passChurch'||id==='passWell'||id==='passOrchard'){
    r.locals.length=0;
    if(n>=3)w.openGate('church');
    if(n>=4)w.openGate('well');
    const gate=w.brambles.gate(id==='passChurch'?'church':id==='passWell'?'well':'orchard')!;
    return firPass(kit,gate,true).sequence;
  }
  if(id==='gateGreeting'){
    const goals=new HourGoals();
    goals.begin(w,1);
    const [gift,lamp]=goals.stops(w,goals.update(w,false));
    const squirrel=r.locals.find(a=>a.kind==='Ekorre')!;
    squirrel.x=2.9;squirrel.z=20.15;
    return gateScene(kit,squirrel,gift,lamp).sequence;
  }
  r.locals.length=0;
  w.melody.begin(n,id==='bundle'||id==='scarf'||id==='packed');
  kit.narrator.channel='clear';
  if(id==='intro'||id==='finale'||id==='credits'){
    r.enabled=false;
    if(id==='credits'){
      w.hearth.wake(3,true);w.setHearthKindle(1);
      for(const l of w.lanterns.list)if(!l.beacon&&!l.lit)w.setLanternLit(l.id,true);
      return creditsScene(kit,[]);
    }
    return winterBook(kit,id==='finale');
  }
  if(id==='reunion')return reunionScene(kit,()=>{});
  let key='';
  const h=w.hearth;
  const focus=(name:string,x:number,z:number,yaw:number,height:number)=>{
    key=name;
    r.villagers.set(name,{x,z,yaw,h:height,r:.65});
    stage.place(x+Math.sin(yaw)*2.65,z+Math.cos(yaw)*2.65,yaw+Math.PI);
  };
  if(['cart','safe','bird','chapel','wool','lure','loose','goat','knots','escort','home','arrival'].includes(id)){
    r.start(n);
    if(['safe','chapel','loose'].includes(id)){r.active=false;r.done=true;r.progress=3;}
    if(id==='loose'||id==='lure')r.progress=4;
    if(id==='knots')r.progress=2;
    if(id==='escort')r.progress=6;
    if(id==='home'||id==='arrival'){r.progress=9;r.loaded=true;r.lights=3;}
    if(id==='arrival'){
      r.cart={x:doorstep.x,z:doorstep.z+2.65};r.sledYaw=Math.PI;
      r.boss={x:doorstep.x,z:doorstep.z+.1};r.heading=Math.PI;r.convoy=true;
    }
    if(id==='arrival')stage.place(doorstep.x-1.55,doorstep.z+1.15,2.36);
    else stage.place(r.boss.x+3,r.boss.z+3,-2.35);
  }else if(['ingrid','scarf','last'].includes(id)){
    grannyAtWellHouse(stage);
    const g=stage.actors.granny;
    focus('ingrid',g.x,g.z,g.heading,1.77);
  }else if(['mouse','packed','buns'].includes(id)){
    const park=scarfStop(h);
    r.done=true;
    focus('host',id==='packed'?park.x+1.5:-8.75,id==='packed'?park.z-.5:15.5,.45,1.79);
  }else if(['fox','foxLate','trail'].includes(id)){
    focus('fox',h.x-3.8,h.z-3.64,-1.14,1.04);
  }else if(['door','snow','secret'].includes(id)){
    const p=gunnarMark(h,false,r.gunnar);
    focus('snow',p.x,p.z,p.yaw+Math.PI/2,1.74);
  }else if(id==='bundle')stage.place(h.x+2,h.z-6,1.45);
  else focus('fir',h.x,h.z+1.65,0,2.75);
  return villageScene(kit,id==='stones'?'chapel':id,key).sequence;
}
