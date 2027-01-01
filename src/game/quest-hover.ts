import type {NightWorld} from './night-world.js';
import type {FollowCamera} from '../camera/follow-camera.js';
import {dist,doorstep,well,ties,stamina,type Point} from './delivery.js';
import {BROOD,CREW,KEEPSAKE,PUZZLE} from '../config.js';

export interface QuestHint extends Point {
  id:string; key:string; text:string; height:number; radius:number;
  aim:boolean; lamp?:number;
}
const percent=(n:number)=>Math.floor(Math.max(0,Math.min(n,1))*100)+'%';

// Resolve the visible target once for the prompt and use the same test on release.
export function questAt(w:NightWorld,v:FollowCamera,x:number,y:number):QuestHint|undefined {
  const k=w.keeper,r=w.route,eye=v.camera.position;
  let best:QuestHint|undefined,depth=Infinity;
  function offer(p:Point,id:string,height:number,radius:number,key:string,text:string,aim=false,lamp?:number,low=0){
    const d=(p.x-eye.x)**2+(p.z-eye.z)**2;
    if(d>32*32||d>=depth)return;
    const floor=w.map.ground(p.x,p.z);
    if(!v.rayThroughUpright(x,y,p.x,p.z,radius,floor+low-.08,floor+height))return;
    if(aim&&dist(p,k)>CREW.throwRange+.1)key='Move closer';
    else if(aim&&key!=='Wait'&&!w.crew.nextThrow())key='Call Kottar';
    depth=d;
    best={x:p.x,z:p.z,id,key,text,height,radius,aim,lamp};
  }
  function work(p:Point,id:string,h:number,rad:number,action:string,n:number,count:number,progress=0,lamp?:number){
    const ready=n>=count;
    offer(p,id,h,rad,ready?'Wait':'Click',action+' · '+(ready&&progress>0?percent(progress):Math.min(n,count)+'/'+count),!ready,lamp);
  }
  if(r.active&&!r.scene){
    const guard=' · Guard '+Math.ceil(r.guard)+'/'+r.maxGuard;
    const b=r.boss,click=r.cooldown>0?'Wait':'Click';
    if(r.hour===2)offer(b,'queen',3.95,1.3,click,'Clappers '+r.progress+'/3'+guard,true,undefined,.48);
    if(r.hour===3){
      if(r.winding||r.progress>=4){
        const wind=r.winding,action=wind?'Circle well':'Lure across well';
        const n=wind?'Loops '+r.progress+'/4 · '+percent(Math.abs(r.turn)/2.4):'Last charge · 4/5';
        offer(well,'well',2.9,1.7,action,n);
        offer(b,'nystan',2.6,1.25,action,n);
      }else offer(b,'nystan',2.65,1.35,click,'Yarn '+r.progress+'/4'+guard,true);
    }
    if(r.hour===5){
      if(!r.escort){
        if(r.progress<2)offer(r.cart,'sled',2.03,1.6,click,'Runners '+r.progress+'/2'+guard,true);
        const knot=r.pull?.index??r.choice;
        if(r.progress<2&&!best)offer(b,'goat',2.8,1.15,'Aim at sleigh','Runners '+r.progress+'/2');
        else if(r.progress>=2)offer(b,'goat',2.8,1.35,r.pull?'Pulling':r.cooldown>0?'Wait':'V / Click',
          ties[knot]+' · '+r.knots.size+'/4'+(r.pull?'':guard),!r.pull);
      }else{
        const t=r.target,lit=r.lights;
        if(lit<3)offer(t,'light',2.35,1.6,dist(k,t)<2.6?'Space':'Move closer','Light path · '+lit+'/3');
        if(lit===3&&r.loaded){
          const near=dist(r.cart,doorstep)<3;
          offer(doorstep,'door',2.7,1.95,near&&dist(k,t)<3?'Hold Space':r.waitingForSleigh?'Wait':'Lead sleigh',
            near?'Last carol · '+percent(r.playing/1.5):'To the star · 9/10');
        }
        if(!best)offer(r.cart,'sled',2,1.5,lit<3?'Find lights':r.loaded?'Lead sleigh':dist(k,t)<3?'Space':'Move closer',
          lit<3?'Path · '+lit+'/3':r.loaded?'To the star · 9/10':'Load scarf · 0/1');
      }
    }
  }
  if(best)return best;
  if(!w.inArena){
    const g=w.pumpkins.pickGift(v,x,y);
    if(g){
      const carrying=g.state==='carried'||g.carriers>=g.required;
      const key=g.locked?'Locked':carrying?'Wait':dist(k,g)>CREW.throwRange+g.radius?'Move closer':'Click';
      const label=carrying?'To the tree':w.clock.night===4&&!w.melody.parcel?'Gunnar’s gift':'Carry';
      return {id:'gift',x:g.x,z:g.z,height:g.radius*1.76+g.lift,radius:g.radius,key,
        text:g.locked?'Open the gate':label+' · '+g.carriers+'/'+g.required,aim:!carrying&&!g.locked};
    }
  }
  if(!r.active)for(const [i,a] of r.locals.entries()){
    if(a.hp<=0||a.state==='rest')continue;
    const shield=a.kind==='Igelkott'&&a.state!=='stuck'&&a.frost<=0;
    offer(a,'local'+i,1.37+a.lift,.7,shield?'Red / Blue':'Click',a.kind+' · '+a.hp+'/'+stamina[a.kind],true,undefined,a.lift);
  }
  if(best||w.inArena)return best;
  for(const a of w.crew.wicks)if(!a.puppet&&a.state==='snuffed'&&a.hp===0)
    offer(a,'rescue',.54,.4,'Hold Space','Rescue · '+percent(a.relight/(k.ringing&&dist(a,{x:k.ringX,z:k.ringZ})<=k.ringRadius?.85:1.6)));
  if(w.melody.listening&&w.melody.winding<1)
    offer(w.hearth,'fir',9.2,2.9,w.melody.nearTree(k,w.hearth)?'Hold Space':'Move closer','Wind clock · '+percent(w.melody.winding));
  else if(r.endHint)offer(w.hearth,'fir',9.2,2.9,r.endHint.key,r.endHint.text);
  for(const b of w.brambles.list){
    if(b.cleared)continue;
    const h=b.gate?3:1.9,rad=b.gate?1.85:1;
    if(b.open)work(b,'gate',h,rad,'Clear path',b.workers,b.required,b.progress);
    else if(b.sealed||b.held)offer(b,'gate',h,rad,'Locked',b.sealed?'Hour '+b.plan.night:'Solve the puzzle');
  }
  for(const l of w.lanterns.list){
    const h=l.beacon?3:2.35;
    if(l.open)work(l,'lamp',h,l.beacon?1.24:.61,l.beacon?'Beacon':'Light',l.workers,l.required,l.progress,l.id);
    else if(l.active&&!l.lit&&l.held){
      const puzzle=w.puzzles.holding({lantern:l.id});
      offer(l,'lamp',h,.62,'Locked',puzzle?.plan.kind==='chimes'?'Ring bells · '+puzzle.rung+'/'+puzzle.plan.order.length:
        puzzle?.plan.kind==='stone'?'Roll the stone':'Clear the way',false,l.id);
    }
  }
  for(const q of w.puzzles.list){
    if(q.open)continue;
    const plan=q.plan;
    if(plan.kind==='chimes'){
      for(const [i,[x,z]] of plan.stones.entries()){
        const p={x,z},next=i===plan.order[q.rung];
        offer(p,'chime',1.18,.77,w.puzzles.bellsLocked?'Locked':!next?'Wait':dist(k,p)<PUZZLE.chimes.reach?'Hold Space':'Move closer',
          w.puzzles.bellsLocked?'Free the clappers':(next?'Ring next':'Bell '+(1+plan.order.indexOf(i)))+' · '+q.rung+'/'+plan.order.length);
      }
    }else if(plan.kind==='plate')work({x:plan.plate[0],z:plan.plate[1]},'plate',.52,PUZZLE.plate.radius,'Weigh down',q.weight,PUZZLE.plate.need);
    else if(q.load&&!q.load.locked)work(q.load,'stone',1.6,1,'Roll stone',q.load.carriers,q.load.required);
  }
  const cup=w.teacup;
  if(cup.stage==='land'&&!cup.load.locked)work(cup,'cross',2,1.4,'Launch',cup.load.carriers,cup.load.required);
  if(cup.stage==='moored'&&!cup.keeperAboard&&w.clock.night===5){
    const shut=cup.side===0&&w.crossingShut;
    for(const p of [cup,cup.steps[cup.side]])offer(p,'cross',1.45,1.37,shut?'Locked':'Walk to dock',shut?w.lanternsLeft+' lights left':'Cross river');
  }
  for(const nest of w.brood.nests)if(!nest.burned)
    offer(nest,'nest',1.38,.86,'Click','Free keepsake · '+nest.hits+'/'+BROOD.nest.hits,true);
  for(const a of w.keepsakes.list){
    if(a.state==='free')offer(a,'charm',1,.54,'Walk closer','Collect keepsake');
    if(a.state==='wrapped'&&a.spot.kind==='silk')offer(a,'charm',1,.64,'Click','Unwrap · '+a.hits+'/'+KEEPSAKE.silk,true);
    if(a.state==='buried')offer(a,'charm',.56,.5,'Hold Space','Reveal · '+percent(a.heard/KEEPSAKE.hum));
  }
  return best;
}
