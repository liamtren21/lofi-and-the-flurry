import type {ValleyQuest} from '../game/valley-quest.js';
import {actions,minis} from './valley-guide.js';
export const villagers={kid:'Schoolgirl',chief:'Village Elder',sage:'Water Sage',maker:'Wheelwright',scout:'Bridge Scout',diver:'Well Diver',grower:'Orchard Keeper',lofi:'Lofi'};
export type GuideId=keyof typeof villagers;
export function lesson(q:ValleyQuest,a:ReturnType<typeof actions>){
 const {id,bits,w}=q;
 const face:GuideId=id==='end'||id==='cup'?'kid':id==='knock'||id==='flask'?'chief':id==='pump'?'maker':id==='cross'?'scout':id==='sample'||q.chapter<2?'sage':q.chapter===2?'scout':q.chapter===3?'diver':q.chapter===4?'grower':q.chapter===5?'maker':'lofi';
 const p=q.target,d=Math.hypot(w.keeper.x-p.x,w.keeper.z-p.z);
 const say=(line:string,role=-1)=>({face,line,role});
 const call=a.ring;
 if(!q.saved&&q.ttl>0)return say('Save unavailable. Keep this tab open.');
 if(q.hazard?.warning&&q.hazard.contains(w.keeper))return say(q.hazard.spec.label+' · '+a.dodge+' out of the circle!');
 if(q.mystic?.ttl>0&&!q.warning&&id!=='joint'&&id!=='release')return say(q.mystic.ready?a.awaken+' to awaken the team for 15 seconds.':q.mystic.message);
 if(w.crew.wicks?.some(c=>c.state==='snuffed'&&Math.hypot(w.keeper.x-c.x,w.keeper.z-c.z)<3.2))return say(call+' to rescue a Mini');
 if(q.complete)return say('Clean water at last! You can explore the valley.');
 if(w.teacup.keeperAboard)return say('Stay aboard until the ferry docks.');
 if(id==='haul'&&p.z<=-40.85)return say('Wait on the bank while the wheel crosses.');
 if(id==='wrap'&&d<=5.4)return say(d<1.7?'Step back a little. Stay 2–5 m from the well.':'Keep circling in one direction · '+Math.round(q.progress*100)+'%');
 if(!q.close)return say(a.walk+' · Follow the marker · '+Math.ceil(d)+' m');
 if(q.snag>=0)return say(a.ring+' to clear snow or '+a.use.replace('Press','press').replace('Tap','tap')+' to send a Mini.');

 if(id==='knots'&&q.tug)return say('Wait for the rope to go slack.');
 if(q.ttl>0&&/^Call a Mini/.test(q.notice))return say(call+' to bring the Minis back.');
 if(id==='valves'&&bits===3)return say('Stay by the valves · '+Math.ceil(3-q.held)+' s');
 const jobs=id==='pump'?[1,0]:id==='power'?[2,3]:id==='valves'?[0,1]:id==='rope'||id==='brake'?[1]:id==='isolate'?[3]:[];
 const left=jobs.filter((_,j)=>!(bits&(1<<j)));
 if(left.length){
  const selected=w.crew.selected,r=left.includes(selected)?selected:left[0];
  const task=id==='pump'?(r?'hold the lever':'fit the pin'):id==='power'?(r===2?'freeze the inlet':'power the motor'):id==='valves'?(r?'open the orchard line':'open the filter line'):id==='rope'?'hold the net':id==='brake'?'hold the brake':'cut the power';
  return say(a.use+' · '+minis[r]+' will '+task,r);
 }
 switch(id){
  case 'knock':return say(a.ring+' until the ice answers · '+Math.round(q.progress*100)+'%');
  case 'knots':return say(a.use+' to untie a knot · '+q.count+' / 3');
  case 'push':case 'haul':return say(q.cartHelpers<2?call+' · Need two Minis':'Walk beside the cart · '+Math.round(q.progress*100)+'%');
  case 'cross':case 'return':return say(a.use+' to board or stand here for half a second.');
  case 'joint':case 'release':return say(q.open?'Green! '+a.use+' now':id==='joint'?a.dodge+' to dodge · Wait for green':'Wait for the green beat.');
  default:return say(a.use+' · '+q.label);
 }
}
