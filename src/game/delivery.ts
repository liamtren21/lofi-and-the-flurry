import {alternate,primary,prepare,hues,type Cast,type Move} from './winter-attacks.js';
import {GUNNAR_HOUSE} from '../world/props.js';
import {sites} from '../world/village-sites.js';
import type {NightWorld} from './night-world.js';
import type {Wick} from '../crew/wick.js';
import {HALLOW,LAIR_CREW} from '../world/landmarks.js';
import {AUTHORED_PLACES} from '../world/authored-places.js';

export type Point={x:number,z:number};
export const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const angle=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z);
const pt=(x:number,z:number)=>({x,z});
export const well=AUTHORED_PLACES.find(place=>place.kind==='well')!;
export const routeLights=[pt(HALLOW.x-3,HALLOW.z+3),pt(HALLOW.x+3,HALLOW.z+1),pt(HALLOW.x+2,HALLOW.z-3)];
export const knotAnchors=[[-.47,2.21,.5],[.47,2.21,.5],[.38,.32,-.54],[0,.91,1.3]] as const;
export function scarfStop(tree:Point){return {x:tree.x+4.2,z:tree.z-6.2};}
export const doorstep=pt(HALLOW.x,HALLOW.z-6);
const cabin=sites[0]!;
const gunnarPorch=pt(GUNNAR_HOUSE.x+cabin.door+.86,GUNNAR_HOUSE.z+Math.max(cabin.front,cabin.depth/2)+.62);
export type Species='Skata'|'Ekorre'|'Igelkott'|'Vante'|'Halmkalv';
export const attacks=[
  {name:'Ember Smash',damage:32,color:0xff5034},
  {name:'Moss Burst',damage:20,color:0x58ed98},
  {name:'Frost Pin',damage:16,color:0x69cbff},
  {name:'Spark Chain',damage:24,color:0xffc02b}
] as const;
const valleySpecies={Ekorre:'Squirrel',Igelkott:'Ice Hedgehog',Halmkalv:'Yak Calf',Skata:'Mountain Bird',Vante:'Stream Frog'} as const;
export const stamina={Ekorre:104,Igelkott:144,Halmkalv:176,Vante:120,Skata:96};
export const foeTint={Ekorre:0xffac56,Igelkott:0xcf7648,Halmkalv:0xff5a32,Vante:0xff638c,Skata:0x9986ff};
export const squirrelColor={throw:0xff7824,crack:0xff7824,sweep:0xff3989,leap:0xb75aff,land:0xb75aff,dodge:0x13edee};
export interface Burst extends Point {move?:Move;contact?:'thud'|'crash'|'puff'|'snatch';ekorre?:keyof typeof squirrelColor;age:number; height:number; color:number; radius:number; kind:'hit'|'ice'|'blast'|'link'|'guard'; end?:Point}
export class Local {
  trick:'throw'|'sweep'|'pounce'|'dodge'='sweep';
  aim=pt(0,0);
  evadeAt=0; nextGrab=0; nextSweep=0;
  special?:Cast; followUp=false;
  impulse=0; pushYaw=0; brace=0;
  get windup(){return this.kind==='Halmkalv'?.68:this.kind==='Skata'?.48:.54;}
  get rushSpeed(){return this.kind==='Halmkalv'?10.5:this.kind==='Skata'?8.6:7.6;}
  chillUntil=0;hp:number;snare=0;recoil=0;lock=0;moving=false;
  home:Point;
  quarry:Wick|null=null;
  heading=0; time=0; frost=0; delay=0; lift=0;
  state:'watch'|'warn'|'dash'|'return'|'stuck'|'rest'='watch';
  bag:Wick[]=[];
  constructor(readonly kind:Species,public x:number,public z:number){
    this.hp=stamina[kind];this.home=pt(x,z);this.lift=kind==='Skata'?1.35:0;
  }
  enter(state:Local['state'],duration:number){this.state=state;this.time=duration;this.special=undefined;
    if(this.kind==='Ekorre'&&state!=='watch'){this.lock=this.lift=0;this.quarry=null;}}
}

export const bosses=['','Mor Mus','Kyrkskatan','Nystan','','Julbocken'];
export const ties=['Left horn','Right horn','Hind leg','Bell'];
export class Delivery{
  enabled=false;
  readonly villagers=new Map<string,{x:number;z:number;yaw:number;h:number;r:number}>();
  hover='';
  endHint?:{key:string;text:string};
  hint?:import('./quest-hover.js').QuestHint;
  talkTarget='';
  talkKey='E';
  get cartStopped(){return this.hour===1&&this.rescued===1&&this.done&&!this.scene;}
  scene='';
  sceneActor='';
  speaker:import('../story/speakers.js').SpeakerId|null=null;
  sceneU=0;
  sceneBeat=0;
  sceneTime=0;
  greeting=-1;
  greeter?:Local;
  mouseSpeech=0;
  bossSpeech=0;
  seen=new Set<string>();
  encounter=0;
  rescued=0;
  readonly bursts:Burst[]=[];
  guard=52;perfect=false;cheer=0;
  private dodgedCharge=false;
  private rewardedGlide=false;
  private rewardGlide(w:NightWorld){
    if(this.rewardedGlide)return;
    this.rewardedGlide=this.perfect=true;
    this.burst(w.keeper,0x91eeff,1.4,.2,'blast');
    const before=w.squad.rest;
    w.squad.rest=Math.max(0,before-3);
    this.say(before>0?'Perfect glide · music recovers':'Perfect glide!');
  }
  get maxGuard(){return this.hour===1?3:this.hour===5?64:52;}
  get strikePeriod(){return this.hour===2?3.6:2.55;}
  burst(p:Point,color:number,radius:number,height=.45,kind:Burst['kind']='hit',end?:Point){
    if(this.bursts.length>=40)this.bursts.shift();
    this.bursts.push({x:p.x,z:p.z,color,radius,height,kind,age:0,end:end&&pt(end.x,end.z)});
  }
  locals:Local[]=[];
  hour=0; active=false; done=false; progress=0; time=0; cooldown=0;
  center=pt(0,0); boss=pt(0,0); cart=pt(0,0); heading=0; speed=0;
  travel=0; sledYaw=0; walking=false;
  private resume?:Point;
  private intercept=pt(0,0);
  orbit(t:number,out:Point){
    const bird=this.hour===2,a=t*(bird?1.03:.73);
    const period=this.strikePeriod,remaining=period-t%period;
    // Leave the patrol to close on Britta. Lock the strike point before impact.
    const weight=Math.min(1,Math.max(0,(1.65-remaining)/1.3,(.95-t%period)/.95));
    const blend=t<1?0:weight;
    out.x=this.center.x+Math.cos(a)*(bird?3.5:3.7)*(1-blend)+this.intercept.x*blend;
    out.z=this.center.z+Math.sin(a)*(bird?2:3.7)*(1-blend)+this.intercept.z*blend;
    if(this.resume){
      const fade=Math.max(0,1-(t%period-.29)/.55);
      out.x+=(this.resume.x-out.x)*fade;
      out.z+=(this.resume.z-out.z)*fade;
      if(!fade)this.resume=undefined;
    }
  }
  // A frozen brake on a shallow slope. The cart rolls back when Mor Mus
  // loses her footing, always along the same stretch of paving.
  private rollPhase=-Math.PI/2;
  private bakery(w:NightWorld,dt:number){
    const b=this.boss, s=Math.sin(this.heading), c=Math.cos(this.heading);
    const remaining=3-this.progress;
    const accel=remaining*.48;
    const length=3.45;
    const goal=accel*Math.cos(this.rollPhase);
    this.speed+=(goal-this.speed)*(1-Math.exp(-dt*3.8));
    this.rollPhase+=dt*accel*2/length;
    const step=Math.min(length-this.travel,Math.max(-this.travel,dt*this.speed));
    const next=pt(b.x+step*s,b.z+step*c);
    const behind=pt(next.x-1.23*s,next.z-1.23*c);
    const prior=pt(b.x-1.23*s,b.z-1.23*c);
    const k=w.keeper;
    if(!k.aboard&&((dist(next,k)<1.12&&dist(next,k)<dist(b,k))||
      (dist(behind,k)<.86&&dist(behind,k)<dist(prior,k)))){
      this.speed=0;return;
    }
    this.travel+=step;
    Object.assign(b,next);
  }
  winding=false; turn=0; last=0; charge=0; warning=0; chase=0;
  lights=0; knots=new Set<number>(); choice=0; loaded=false; playing=0;
  tip=''; hintTime=0;waitingForSleigh=false;
  pull:{k:Wick,index:number,left:number}|null=null; convoy=false;
  begin(w:NightWorld){
    this.enabled=true;this.hour=w.clock.night;
    const add=(kind:Species,x:number,z:number)=>{
      const a=new Local(kind,x,z);w.map.resolveCircle(a,.35);a.home=pt(a.x,a.z);this.locals.push(a);
    };
    switch(this.hour){
      case 1:add('Ekorre',5,16);add('Igelkott',-12,12);break;
      case 2:add('Skata',-22,8);add('Ekorre',-28,-10);break;
      case 3:add('Vante',-2,7);add('Skata',-5,-4);break;
      case 4:add('Halmkalv',18,10);add('Vante',26,-14);add('Ekorre',24,-23);break;
      case 5:add('Igelkott',-2,-26);add('Halmkalv',4,-33);add('Halmkalv',1,HALLOW.z+8);break;
    }
    // A saved chapel keepsake means the flock and bells were already cleared.
    if(this.hour===2&&w.puzzles.list.some(p=>p.plan.kind==='chimes'&&p.open)){
      this.done=true;this.progress=3;
    }
    w.puzzles.bellsLocked=this.hour===2&&!this.done;
  }
  say(text:string){this.tip=text;this.hintTime=2.4;}
  free(w:NightWorld,a:Local){
    for(const k of a.bag)w.crew.free(k,a.x,a.z);
    a.bag.length=0;
  }
  release(w:NightWorld){
    for(const a of this.locals)this.free(w,a);
    if(this.pull)w.crew.free(this.pull.k,this.boss.x,this.boss.z);
    this.pull=null;
  }
  private catch(w:NightWorld,a:Local,k:Wick){
    if(w.crew.litCrew<=1||k.puppet||!k.lit)return false;
    w.crew.take(k,a.x,a.z,w.map.ground(a.x,a.z)+a.lift+.4,true);
    a.bag.push(k);a.enter('return',6);
    
    this.say(a.kind==='Ekorre'?'Play near the pouch to free your crew':'Throw at '+valleySpecies[a.kind]+' to free your crew');
    return true;
  }
  private move(w:NightWorld,a:Local,d:number){
    const x=a.x+Math.sin(a.heading)*d,z=a.z+Math.cos(a.heading)*d;
    if(w.map.waterAt(x,z)||w.map.throwReach(a.x,a.z,x,z,.28)<1)return false;
    const p=pt(x,z);w.map.resolveCircle(p,.28);
    if(dist(p,pt(x,z))>d*.55)return false;
    Object.assign(a,p);a.moving=true;return true;
  }
  private hitCrew(w:NightWorld,at:Point,radius:number,limit=3){
    let hits=0;
    for(const c of w.crew.wicks){
      if(c.giftTarget>=0||c.returningGift||c.state==='carry'||!c.lit || !c.onFoot || c.puppet || c.hurtGrace>0 || dist(c,at)>radius)continue;
      if(w.map.throwReach(at.x,at.z,c.x,c.z,.06)<1)continue;
      if(w.crew.hurt(c)){
        this.burst(c,0xff9072,.52,.32,'hit');
        if(++hits>=limit)break;
      }
    }
    return hits;
  }
  pattern?:Cast;
  private stampNext=false;
  private effect(move:Move,p:Point,radius:number,h=.18,contact?:Burst["contact"]){
    this.burst(p,hues[move],radius,h,'blast');
    Object.assign(this.bursts[this.bursts.length-1],{move,contact});
  }
  private castTick(w:NightWorld,origin:Point,cast:Cast,dt:number){
    cast.elapsed+=dt;
    if(!cast.hit&&cast.elapsed>=cast.duration){
      cast.hit=true;
      const k=w.keeper;
      let struck=false;
      for(const spot of cast.spots){
        if(w.map.throwReach(origin.x,origin.z,spot.x,spot.z,.06)<1)continue;
        this.effect(cast.move,spot,spot.radius);
        this.hitCrew(w,spot,spot.radius,2);
        if(!struck&&!k.aboard&&dist(spot,k)<=spot.radius&&w.map.throwReach(spot.x,spot.z,k.x,k.z,.06)>=1){
          struck=true;
          if(k.dodging)this.rewardGlide(w);
          else if(!k.down&&!k.untouchable)w.crew.strikeKeeper(origin.x,origin.z,0);
        }
      }
    }
    return cast.elapsed>=cast.duration+.29;
  }
  private squirrelFx(p:Point,ekorre:keyof typeof squirrelColor,radius:number,height:number){
    this.burst(p,squirrelColor[ekorre],radius,height,'blast');
    this.bursts[this.bursts.length-1].ekorre=ekorre;
  }
  acorns:{from:Point;to:Point;age:number;duration:number}[]=[];
  private flyNuts(w:NightWorld,dt:number){
    if(this.active){this.acorns.length=0;return;}
    for(let i=this.acorns.length-1;i>=0;i--){
      const nut=this.acorns[i];
      if((nut.age+=dt)<nut.duration)continue;
      this.acorns.splice(i,1);
      this.squirrelFx(nut.to,'crack',.92,.19);
      const k=w.keeper;
      if(!k.aboard&&dist(k,nut.to)<.92){
        if(k.dodging)this.rewardGlide(w);
        else if(!k.down&&!k.untouchable)w.crew.strikeKeeper(nut.from.x,nut.from.z,0);
      }
    }
  }
  private squirrel(w:NightWorld,a:Local,dt:number){
    const k=w.keeper;
    const ready=(c:Wick)=>!c.puppet&&c.lit&&c.onFoot&&!c.working&&!c.returningGift&&c.giftTarget<0&&c.hurtGrace<=0;
    const clear=(p:Point)=>w.map.throwReach(a.x,a.z,p.x,p.z,.1)>=1;
    if(a.lock<=0||a.lock>.94){
      const incoming=this.time>=a.evadeAt&&a.snare<=0&&w.crew.wicks.some(c=>
        c.state==='flight'&&!c.flung&&c.giftTarget<0&&c.role!==2&&c.flightDuration-c.stateTime>.18&&Math.hypot(c.toX-a.x,c.toZ-a.z)<1);
      if(incoming){
        for(const side of [1,-1]){
          const yaw=angle(a,k)+side*Math.PI/2;
          const p=pt(a.x+1.55*Math.sin(yaw),a.z+1.55*Math.cos(yaw));
          const landing=pt(p.x,p.z);
          w.map.resolveCircle(landing,.28);
          if(dist(landing,p)>.01||dist(p,a.home)>9||w.map.throwReach(a.x,a.z,p.x,p.z,.28)<1||w.map.waterAt(p.x,p.z))continue;
          a.trick='dodge';a.heading=yaw;a.lock=.34;a.evadeAt=this.time+4.5;
          this.squirrelFx(a,'dodge',.62,.1);return;
        }
      }
    }
    if(a.lock<=0){
      let target:Wick|null=null,near=4.3;
      for(const c of w.crew.wicks)if(ready(c)&&dist(a,c)<near&&clear(c)){target=c;near=dist(a,c);}
      if(near<1.78&&this.time>=a.nextSweep){
        a.trick='sweep';a.nextSweep=this.time+2.6;
      }else if(target&&target.hp>1&&w.crew.litCrew>1&&this.time>=a.nextGrab){
        a.trick='pounce';a.nextGrab=this.time+5;a.quarry=target;
      }else{
        if(k.down||!clear(k)){
          a.heading=angle(a,k)+1.34;this.move(w,a,2*dt);return;
        }
        a.trick='throw';
      }
      const goal=a.trick==='throw'?k:target!;
      a.aim=pt(goal.x,goal.z);a.heading=angle(a,goal);a.lock=1.18;
      return;
    }
    const before=a.lock;
    a.lock=Math.max(0,before-dt);
    if(a.trick==='dodge'){
      a.lift=.38*Math.sin(Math.PI*a.lock/.34);
      this.move(w,a,Math.min(before,dt)*1.55/.34);return;
    }
    if(a.trick==='pounce'&&before>.5&&a.lock<.9){
      if(before>=.9)this.squirrelFx(a,'leap',.45,.14);
      const gap=dist(a,a.aim);
      a.lift=.59*Math.sin(Math.PI*Math.max(0,a.lock-.5)/.4);
      if(gap>.05)this.move(w,a,gap*(Math.min(.9,before)-Math.max(.5,a.lock))/(Math.min(.9,before)-.5));
    }
    if(before<=.5||a.lock>.5)return;
    a.lift=0;
    if(a.trick==='throw'){
      if(!clear(a.aim))return;
      this.squirrelFx(a,'throw',.34,.88);
      this.acorns.push({from:pt(a.x,a.z),to:a.aim,age:0,duration:.36+dist(a,a.aim)*.065});
    }else if(a.trick==='sweep'){
      this.squirrelFx(a,'sweep',1.85,.35);
      let hits=0;
      for(const c of w.crew.wicks){
        if(!ready(c)||dist(a,c)>1.85||!clear(c)||!w.crew.hurt(c))continue;
        if(c.hp>1){
          const yaw=angle(a,c),x=c.x+Math.sin(yaw)*1.25,z=c.z+Math.cos(yaw)*1.25;
          if(!w.map.waterAt(x,z)&&w.map.throwReach(c.x,c.z,x,z,.16)>=1)c.hopTo(x,z,.35,.38,true);
        }
        if(++hits===3)break;
      }
    }else{
      const c=a.quarry;a.quarry=null;
      this.squirrelFx(a,'land',1.1,.12);
      if(c&&ready(c)&&dist(a,c)<1.1&&clear(c)&&w.crew.hurt(c)&&c.hp>1)this.catch(w,a,c);
    }
  }
  private local(w:NightWorld,a:Local,dt:number){
    const k=w.keeper, bird=a.kind==='Skata', goat=a.kind==='Halmkalv', hog=a.kind==='Igelkott', glove=a.kind==='Vante';
    a.moving=false;
    a.brace=Math.max(0,a.brace-dt);
    // Integrate drag independently of animation and slow effects. Stop at walls and water.
    if(a.impulse>.03&&a.hp>0){
      const original=a.heading,decay=Math.exp(-10*dt);
      a.heading=a.pushYaw;
      a.impulse=this.move(w,a,a.impulse*(1-decay)/10)?a.impulse*decay:0;
      a.heading=original;
    }
    a.recoil=Math.max(0,a.recoil-dt);
    for(const c of a.bag){
      c.liftToX=a.x;c.liftToZ=a.z;c.liftToHeight=w.map.ground(a.x,a.z)+(bird?a.lift-.35:.38);
    }
    if(a.bag.length && k.ringing && Math.min(dist(k,a),Math.hypot(k.ringX-a.x,k.ringZ-a.z))<5){
      this.free(w,a);a.enter('rest',1.5);this.say('Back together!');
    }
    if(a.frost>0){a.frost-=dt;return;}
    if(a.snare>0){a.snare=Math.max(0,a.snare-dt);dt*=.68;}
    a.time-=dt;
    if(a.state==='return'){
      a.heading=angle(a,a.home);
      if(bird)a.lift=Math.min(1.65,a.lift+dt*2);
      if(dist(a,a.home)>.4)this.move(w,a,dt*(bird?3:1.6)/(1+.25*a.bag.length));
      if(a.time<=0||dist(a,a.home)<=.4&&a.time<4.8){this.free(w,a);a.enter('rest',1.1);}
      return;
    }
    if(a.state==='rest'||a.state==='stuck'){
      if(a.hp===0){
        // Re-enter at home only once Britta has left the clearing.
        if(!w.valley&&a.time<=0&&dist(k,a.home)>11){
          a.followUp=false;a.x=a.home.x;a.z=a.home.z;a.hp=stamina[a.kind];a.enter('watch',.22);
        }
        return;
      }
      if(a.time<=0)a.enter('watch',.22);
      return;
    }
    if(a.special){
      if(this.castTick(w,a,a.special,dt))a.enter('watch',.24);
      return;
    }
    if(a.state==='watch'){
      if(bird)a.lift=1.35+.16*Math.sin(this.time*4);
      const range=dist(k,a);
      // Leave the opening square safe until Britta approaches or starts a fight.
      const leash=a.kind==='Ekorre'&&a.hp===stamina.Ekorre?6.3:9.5;
      const beyond=dist(k,a.home)>leash;
      if(a.kind==='Ekorre'&&a.lock>0){this.squirrel(w,a,dt);return;}
      if(beyond||range>9||k.aboard||a.time>0&&a.time<=.8){
        const phase=this.time*.85+a.home.x;
        const goal=!beyond&&range<12&&!k.aboard?k:pt(a.home.x+1.8*Math.cos(phase),a.home.z+1.5*Math.sin(phase));
        a.heading=angle(a,goal)+(goal===k&&range<3?2.12:0);
        if(!this.move(w,a,dt*(goal===k?3.45:1.28))){
          a.heading+=Math.PI*.55;this.move(w,a,dt*1.2);
        }
        return;
      }
      if(a.kind==='Ekorre'){this.squirrel(w,a,dt);return;}
      a.heading=angle(a,k);
      if(a.followUp&&a.time<=0&&range<(hog?2.6:glove?4:6)){
        a.followUp=false;
        a.special=prepare(alternate[a.kind],a,k);
        return;
      }
      if(a.time>0||dist(k,a)>9||k.aboard||this.active)return;
      let target:Point=k;
      a.quarry=null;
      if(goat||hog){
        let nearest=Math.min(6,dist(a,k)+.35);
        for(const c of w.crew.wicks){
          if(c.giftTarget>=0||c.returningGift||c.state==='carry'||!c.lit||!c.onFoot||c.puppet||c.hurtGrace>0)continue;
          const gap=dist(c,a);
          if(gap<nearest && w.map.throwReach(a.x,a.z,c.x,c.z,.08)>=1){
            nearest=gap;a.quarry=c;target=c;
          }
        }
      }
      if(glove||bird){
        const near=w.crew.wicks.filter(c=>c.giftTarget<0&&!c.returningGift&&!c.puppet&&(c.state==='follow'||c.state==='idle'||c.state==='fight')&&c.hurtGrace<=0&&dist(c,a)<8);
        if(!near.length){this.move(w,a,dt*1.5);a.enter('watch',.5);return;}
        target=near.sort((l,r)=>bird?dist(r,k)-dist(l,k):dist(l,a)-dist(r,a))[0];
      }
      a.heading=angle(a,target);a.delay=Math.max(.01,dist(a,target)/a.rushSpeed);
      a.enter('warn',a.windup);this.say(goat?'Two stamps · glide aside':hog?'Lure the roll into a tree':bird?'Mountain Bird dives · aim ahead':'Stream Frog is about to jump');
    }else if(a.state==='warn'){
      if ((bird||glove) && a.time<=.27 && a.time+dt>.27) {
        const reach=a.rushSpeed*a.delay;
        w.crew.evadeLanding(a.x+Math.sin(a.heading)*reach,a.z+Math.cos(a.heading)*reach,
          a.heading,a.delay+.36);
      }
      if(a.time>.27){
        if(goat||hog)a.heading=angle(a,a.quarry?.onFoot && a.quarry.lit ? a.quarry : k);
        if(bird||glove)return;
        const yaw=a.heading;a.heading+=Math.PI;
        this.move(w,a,dt*.85);a.heading=yaw;
      }
      if(a.time<=0){a.enter('dash',(goat||hog) ? .94 : a.delay);a.followUp=true;if(a.kind!=='Ekorre')this.effect(primary[a.kind],a,.85,a.lift+.26);}
    }else{
      if(glove)a.lift=Math.max(0,Math.sin(Math.PI*a.time/a.delay)*1.1);
      if(bird)a.lift=Math.max(.55,a.time/a.delay*1.35);
      const clear=this.move(w,a,Math.min(dt,Math.max(0,a.time+dt))*a.rushSpeed);
      if(goat||hog){
        this.hitCrew(w,a,.88,2);
        for(const other of this.locals)if(other.hp&&other.kind==='Vante'&&dist(a,other)<1){this.free(w,other);other.enter('rest',6);}
        if(dist(k,a)<1.05&&!k.aboard){
          if(k.dodging)this.rewardGlide(w);
          else if(!k.untouchable&&!k.down)w.crew.strikeKeeper(a.x,a.z,0);
          this.effect(goat?'ram':'roll',a,1.1,.25,goat?'crash':'thud');a.enter('stuck',.48);return;
        }
        if(!clear||a.time<=0){if(!clear)this.effect(goat?'ram':'roll',a,.74,.25,goat?'crash':'thud');a.enter('stuck',clear?.42:.95);this.say('Exposed · throw now');}
      }else if(!clear||a.time<=0){
        a.lift=bird?.65:0;this.effect(bird?'dive':'jump',a,1.55,.18,bird?'snatch':'puff');
        for(const c of w.crew.wicks)if(c.giftTarget<0&&!c.returningGift&&(c.state==='follow'||c.state==='idle'||c.state==='fight')&&dist(a,c)<1.55){
          if(!w.crew.hurt(c))continue;
          if(c.hp>1)this.catch(w,a,c);
          if(a.bag.length>=(bird?1:3))break;
        }
        if(!a.bag.length)a.enter('stuck',.38);
      }
    }
  }
  start(hour:number){
    this.resume=undefined;this.pattern=undefined;this.stampNext=false;
    this.encounter=hour;this.waitingForSleigh=false;this.active=true;this.hour=hour;this.guard=this.maxGuard;this.time=0;
    this.center=hour===1?pt(-8.75,13.56):hour===2?pt(-29,-21):hour===3?well:HALLOW;
    this.boss=pt(this.center.x+3,this.center.z);
    if(hour===1){this.heading=1.36;
      this.boss=pt(this.center.x-1.65,this.center.z-.35);
      this.rollPhase=-Math.PI/2;this.speed=this.charge=this.progress=this.cooldown=0;}
    else if(hour<=3)this.orbit(0,this.boss);
    this.travel=0;this.walking=false;this.sledYaw=0;
    this.cart=pt(this.boss.x,this.boss.z-2.55);
    this.warning=1.2;
  }
  // Where Gunnar stands is independent of whether the delivery can be completed.
  get gunnar(){
    if(this.hour!==5)return null;
    const receive=this.loaded&&dist(this.cart,doorstep)<=3?Math.min(1,this.playing):0;
    return {x:gunnarPorch.x,z:gunnarPorch.z+receive*.38,receive};
  }
  get visitor(){
    return this.loaded&&dist(this.cart,doorstep)<=3?this.gunnar:null;
  }
  get title(){return bosses[this.hour]||'';}
  get needed(){return this.hour===3?5:this.hour===5?10:3;}
  get escort(){return this.hour===5&&this.progress>=6;}
  get target(){
    if(this.hour===5&&this.progress<2)return this.cart;
    if(this.escort)return routeLights[this.lights]??(this.loaded?doorstep:this.cart);
    return this.boss;
  }
  get task(){
    if(this.pattern&&!this.pattern.hit){
      if(this.pattern.move==='choir')return 'Slip between the three chimes';
      if(this.pattern.move==='stitch')return 'Step between the yarn knots';
      return 'Hoof stomp · leave the green ring';
    }
    if(this.hour===1)return 'Throw 3 Kottar at the cart';
    if(this.hour===2)return this.time%this.strikePeriod>this.strikePeriod-1?'Bell strike · glide away':this.time%this.strikePeriod<1.25&&this.time>1?'Throw now · free a clapper':'Throw at the bird for three clappers';
    if(this.hour===3)return this.progress>=4?'Lure Nystan across the well':this.winding?'Walk around the well • '+Math.floor(100*Math.abs(this.turn)/2.4)+'%':'Throw at the loose yarn';
    if(this.progress<2)return 'Hit the two sleigh runners';
    if(this.pull)return "Pulling "+ties[this.pull.index]+"…";
    if(!this.escort)return 'Throw at '+ties[this.choice]+' • switch knot';
    if(this.lights<3)return "Play by the lamps · "+this.lights+"/3";
    if(!this.loaded)return "Play by the sleigh · load the scarf";
    if(this.waitingForSleigh)return 'Wait for the sleigh inside the star';
    return dist(this.cart,doorstep)>3?'Lead the sleigh to the gold star':this.playing>0?'Last carol · '+Math.floor(this.playing/1.5*100)+'%':'Hold Space • play the last carol';
  }
  select(){
    if(this.active&&this.hour===5&&this.progress>=2&&!this.escort&&!this.pull){
      do{this.choice=(this.choice+1)%4;}while(this.knots.has(this.choice)||(this.choice===3&&this.knots.size<3));
    }
  }
  finish(w:NightWorld){
    this.rescued=this.hour;this.active=false;this.done=true;this.cheer=1.4;this.release(w);
    if(this.hour===2)w.puzzles.bellsLocked=false;
    if(this.hour===3)w.gloam.beaten=true;
    if(this.hour===3&&w.clock.night>3){this.done=false;this.hour=w.clock.night;this.progress=0;this.charge=0;this.winding=false;this.say('Ingrid is free!');return;}
    if(this.hour===5&&this.done){this.enabled=false;this.locals.length=0;}
    this.say(['',w.lanterns.list.slice(0,3).some(l=>!l.lit)?'Cart safe! Light the remaining paths':'Play the globe by the tree','The chapel can sing again','Ingrid is free!','','Gunnar’s first delivery'][this.hour]);
  }
  private damage(w:NightWorld,a:Local,c:Pick<Wick,"role">&Partial<Pick<Wick,"fromX"|"fromZ"|"state">>,amount:number,secondary=false,assist=false,primaryShot=false){
    const role=c.role,skill=attacks[role];
    a.recoil=assist ? .1 : .18;
    if(!assist&&a.state!=='dash'){
      const origin=c.state==='flight'&&c.fromX!==undefined&&c.fromZ!==undefined
        ? pt(c.fromX,c.fromZ) : w.keeper;
      a.pushYaw=angle(origin,a);
      const mass=stamina[a.kind]/104;
      a.impulse=Math.min(5.2,(role===0?4:1.7)*amount/skill.damage/mass);
    }
    const mystic=w.valley?.mystic;
    if(mystic&&(!secondary||primaryShot)&&a.hp>0){
      mystic.gain(5);
      if(mystic.legend>0){
        amount=Math.round(amount*1.5);
        if(role===0){
          a.brace=0;this.burst(a,0xff7824,2,.17,'blast');
          for(const b of this.locals)if(b!==a&&b.hp>0&&dist(a,b)<2&&w.map.throwReach(a.x,a.z,b.x,b.z,.08)>=1)
            this.damage(w,b,c,Math.round(amount*.4),true,true);
        }
        if(role===1){a.snare=3;w.crew.warm(a.x,a.z,2.4)}
        if(role===2){a.frost=2.5;this.burst(a,0xc8f5ff,2,.3,'ice')}
        if(role===3){
          let hits=0;
          for(const b of this.locals)if(b!==a&&b.hp>0&&dist(a,b)<4&&w.map.throwReach(a.x,a.z,b.x,b.z,.08)>=1){
            this.burst(a,0xffda46,1,.6,'link',b);this.damage(w,b,c,12,true,true);
            if(++hits===3)break;
          }
        }
      }
    }
    a.hp=Math.max(0,a.hp-amount);
    this.burst(a,skill.color,role===1&&!secondary?1.9:1.25,a.lift+.68,role===2?'ice':role===1?'blast':'hit');
    if(a.bag.length&&(!assist||!a.hp)){this.free(w,a);a.enter('stuck',1);}
    if(!a.hp){
      a.frost=a.snare=a.lift=0;
      a.enter('rest',9);
    }else if(assist){
      if(role===2&&this.time>=a.chillUntil){a.frost=Math.max(a.frost,.42);a.chillUntil=this.time+2.6;}
      if(role===1)a.snare=Math.max(a.snare,.72);
    }else if(role===2&&this.time>=a.chillUntil){a.frost=Math.max(a.frost,1.8);a.chillUntil=this.time+3.6;}
    else if(role===1)a.snare=3;
    else if(role===0&&a.brace<=0&&a.state!=='dash'){a.enter('stuck',.48);a.brace=2.3;}
    if(!secondary)this.say(skill.name+' · '+valleySpecies[a.kind]+' '+a.hp+'/'+stamina[a.kind]);
  }
  hit(w:NightWorld,x:number,z:number,c:Wick,inFlight=false){
    if(!this.enabled)return false;
    const p=pt(x,z),skill=attacks[c.role],damage=Math.round(skill.damage*(1+.75*c.snow));
    if(this.active&&this.hour===1){
      // One successful throw, one brake. Crew.contact bounces the helper home.
      if(this.scene||c.flung||c.held||c.giftTarget>=0||dist(p,this.boss)>1.15||inFlight&&c.lift>1.24)return false;
      this.progress++;
      this.guard=this.needed-this.progress;
      this.speed*=.35;
      this.burst(this.boss,0xffda72,.9,.31,'guard');
      if(this.progress===3){this.speed=0;this.finish(w);}
      else this.say(this.progress===1?'Wheels slowing · 1/3':'One more throw! · 2/3');
      return true;
    }
    if(this.active && !this.escort && dist(p,this.target)<(inFlight?1:this.hour===5?1.55:1.28)){
      const h=this.hour===2?2.1:this.hour===3?1:.63;
      if(inFlight&&c.lift>h+.55)return false;
      if(this.cooldown>0||this.pull||this.hour===3&&(this.winding||this.progress>=4)){
        this.burst(p,0xffedce,.46,h,'guard');return true;
      }
      this.burst(this.target,skill.color,.9,h,c.role===2?'ice':'hit');
      if(c.role===3)w.squad.rest=Math.max(0,w.squad.rest-2);
      this.guard=Math.max(0,this.guard-damage);
      if(this.guard>0){
        this.engage(c,this.target);
        this.say(skill.name+' · '+this.title+' · '+this.guard+'/'+this.maxGuard);
        return true;
      }
      this.guard=this.maxGuard;this.say('Guard broken!');
      this.burst(this.target,0xffcd54,1.35,h,'blast');
      if(this.hour===3){
        if(!this.winding&&this.progress<4){
          this.winding=true;this.turn=0;this.last=angle(well,w.keeper);
        }
      }else if(this.hour===5){
        if(this.progress>=2){
          if(!this.pull){
            this.pattern=undefined;this.pull={k:c,index:this.choice,left:c.role===0?.32:.6};
            w.crew.take(c,this.boss.x,this.boss.z,w.map.ground(this.boss.x,this.boss.z)+1.4,true);
            this.syncKnot(w);
          }
          return true;
        }else this.progress++;
        if(this.progress===2){this.say("Rope snapped · V picks a knot");}
        
      }else if(++this.progress>=3)this.finish(w);
      this.cooldown=c.role===0?.32:.72;
      return true;
    }
    if(this.active)return false;
    let target:Local|undefined,range=inFlight?.65+.25*c.snow:1.05;
    for(const a of this.locals){
      if(a.state==='rest'||inFlight&&Math.abs(c.lift-a.lift)>.86)continue;
      const d=dist(a,p);
      if(d<=range){target=a;range=d;}
    }
    if(!target)return false;
    const a=target;
    if(a.kind==='Ekorre'&&a.lock===0&&c.role!==2&&!a.bag.length&&a.frost<=0&&a.state==='watch'&&
       Math.cos(angle(a,w.keeper)-a.heading)>.25&&this.catch(w,a,c))return true;
    this.engage(c,a);
    if(a.kind==='Igelkott'&&a.state!=='stuck'&&a.frost<=0&&c.role!==0&&c.role!==2){
      this.burst(a,0xffe0ab,.63,.5,'guard');
      this.say('Reflected · use red or blue');return true;
    }
    const shatter=c.role===0&&a.frost>0,burst=c.role===0&&a.snare>0;
    const chainIce=c.role===3&&a.frost>0,chainBriar=c.role===3&&a.snare>0;
    this.damage(w,a,c,shatter?Math.round(damage*1.5):damage);
    if(shatter){a.frost=0;this.burst(a,0xb4f5ff,1.4,.6,'ice');this.say('Ice shatter · +50%');}
    if(burst){
      a.snare=0;this.burst(a,0xff8453,2.2,.42,'blast');
      for(const b of this.locals)if(b!==a&&b.state!=='rest'&&dist(a,b)<2.2)this.damage(w,b,c,Math.round(damage*.5),true);
      this.say('Briar blast!');
    }
    if(c.role===1){
      for(const other of this.locals)if(other!==a&&other.state!=='rest'&&dist(a,other)<1.9)
        this.damage(w,other,c,Math.round(damage*.6),true);
    }
    if(c.role===3){
      w.squad.rest=Math.max(0,w.squad.rest-2);
      let next:Local|undefined,nearest=3.4;
      for(const other of this.locals)if(other!==a&&other.state!=='rest'&&dist(a,other)<nearest){
        next=other;nearest=dist(a,other);
      }
      if(next){
        this.burst(a,skill.color,1,.55,'link',next);
        this.damage(w,next,c,Math.round(damage*.65),true);
        if(chainBriar&&next.hp){next.snare=3;this.say('Briars spread!');}
        if(chainIce){
          if(next.hp)next.frost=Math.max(next.frost,1.5);
          for(const b of this.locals)if(b!==a&&b!==next&&b.state!=='rest'&&b.frost>0&&dist(next,b)<3.4){
            this.burst(next,0xadebff,1,.6,'link',b);
            this.damage(w,b,c,Math.round(damage*.5),true);
          }
          this.say('Frost chain!');
        }
      }
    }
    return true;
  }
  readonly shots:{caster:Wick;from:Point;target:Point;role:number;age:number;h:number}[]=[];
  assistLabel='';
  /** Suggest an available role only for a deliberate throw at a live opponent. */
  throwOrder(x:number,z:number):string {
    if (!this.enabled || this.scene) return '';
    if (this.active) {
      if (this.hour===1 || this.escort || this.pull || this.winding) return '';
      const b=this.target;
      return Math.hypot(x-b.x,z-b.z)<1.1 ? '0321' : '';
    }
    let closest=1.05, foe:Local|undefined;
    for (const a of this.locals) {
      if (!a.hp || a.state==='rest') continue;
      const d=Math.hypot(a.x-x,a.z-z);
      if (d<=closest) { closest=d; foe=a; }
    }
    if (!foe) return '';
    const pack=this.locals.some(b=>b!==foe && b.state!=='rest' && b.hp>0 && dist(foe!,b)<3.35);
    if (foe.frost>0 || foe.snare>0) return pack && foe.hp<=24 ? '3021' : '0321';
    if ((foe.kind==='Ekorre' && !foe.bag.length) || (foe.kind==='Igelkott' && foe.state!=='stuck')) return '2031';
    if (pack) return '1302';
    if (foe.hp<=32 || foe.bag.length) return '0321';
    return '2013';
  }

  private engage(c:Wick,target:Point){
    if(c.state!=='flight'||c.flung||c.giftTarget>=0||c.held)return;
    c.setState('fight');c.opponent=target;c.strikeDelay=.5;c.vx=c.vz=0;
  }
  defend(w:NightWorld,dt:number){
    const clear=(p:Point,q:Point)=>w.map.throwReach(p.x,p.z,q.x,q.z,.08)>=1;
    const bossOpen=this.active&&this.hour!==1&&!this.escort&&!this.pull&&this.guard>1&&
      !(this.hour===3&&(this.winding||this.progress>=4));
    let count=0;
    for(const c of w.crew.wicks){
      if(c.state!=='fight')continue;
      const target=c.opponent;
      const valid=target instanceof Local?!this.active&&target.hp>0&&target.state!=='rest':
        bossOpen&&target===this.target;
      if(!this.enabled||!target||!valid||dist(target,w.keeper)>22){
        c.setState('follow');continue;
      }
      c.avoidYaw = target instanceof Local
        ? (target.state==='warn'||target.state==='dash'?target.heading:NaN)
        : (this.hour===5 && (this.charge>0||this.warning<.6)?this.heading:NaN);
      count++;
      if((c.strikeDelay-=dt)>0||dist(c,target)>1.85||!clear(c,target)||this.active&&this.cooldown>0)continue;
      c.castFor=.48;c.castYaw=angle(c,target);c.strikeDelay=.7;
      this.shots.push({caster:c,role:c.role,target,from:pt(c.x,c.z),age:0,
        h:target instanceof Local?target.lift+.65:this.hour===2?2.1:this.hour===3?1:.65});
    }
    this.assistLabel=count?'Fighting · '+count+'  ♪ Recall':'';
    for(let i=this.shots.length-1;i>=0;i--){
      const s=this.shots[i],a=s.target;
      if(s.caster.opponent!==a){this.shots.splice(i,1);continue;}
      if((s.age+=dt)<.42)continue;
      this.shots.splice(i,1);
      if(dist(s.caster,a)>2.2||!clear(s.caster,a))continue;
      const role=s.role,skill=attacks[role],power=[10,6,5,8][role];
      if(!(a instanceof Local)){
        if(this.guard<=1)continue;
        this.guard=Math.max(1,this.guard-power);
        this.burst(a,skill.color,1.25,s.h,'blast');
        if(this.guard===1)this.say('Guard open · throw now!');
        continue;
      }
      if(!a.hp)continue;
      this.damage(w,a,s,power,true,true,true);
      if(role===3)w.squad.rest=Math.max(0,w.squad.rest-.5);
      if(role===1||role===3){
        const radius=role===1?2:3.5;
        for(const b of this.locals){
          if(a===b||!b.hp||b.state==='rest'||dist(a,b)>radius||!clear(a,b))continue;
          this.damage(w,b,s,4,true,true);
          if(role===3){this.burst(a,skill.color,1,.6,'link',b);break;}
        }
      }
    }
  }
  step(w:NightWorld,dt:number){
    for(let i=this.bursts.length-1;i>=0;i--)if((this.bursts[i].age+=dt)>.52)this.bursts.splice(i,1);
    if(!w.keeper.dodging)this.rewardedGlide=false;
    this.cheer=Math.max(0,this.cheer-dt);
    if(!this.enabled)return;
    this.time+=dt;this.cooldown-=dt;this.hintTime-=dt;
    const k=w.keeper, n=w.clock.night;
    if(!w.valley&&!this.done&&!this.active){
      if(n===1){
        const remaining=w.pumpkins.list.some(p=>p.state!=='gone'&&!p.locked);
        if(w.pumpkins.delivered>=3||!remaining)this.start(1);
      }
      if(n===2&&w.brambles.gate('church')?.cleared)this.start(2);
      if(n>=3&&w.survivors>=LAIR_CREW&&!w.gloam.beaten&&w.brambles.gate('well')?.cleared&&dist(well,k)<13)this.start(3);
      if(n===5&&w.beaconLit&&!this.active)this.start(5);
    }
    this.flyNuts(w,dt);
    for(const a of this.locals)if(this.active)this.free(w,a);else this.local(w,a,dt);
    if(!this.active)return;
    const b=this.boss,o=this.center,t=this.time;
    if(this.hour===1){if(!this.scene)this.bakery(w,dt);return;}
    if(this.pattern){
      if(this.escort||this.hour===3&&this.progress>=4)this.pattern=undefined;
      else{
        if(this.castTick(w,b,this.pattern,dt)){
          if(this.hour!==5)this.resume=pt(b.x,b.z);
          this.pattern=undefined;
        }
        return;
      }
    }
    if(this.hour===2||this.hour===3&&this.progress<4){
      const until=this.strikePeriod-t%this.strikePeriod;
      if(Math.floor(t/this.strikePeriod)%2===1&&until<=.94&&until+dt>=.94-1e-8&&!this.winding){
        this.heading=angle(b,k);
        this.pattern=prepare(this.hour===2?'choir':'stitch',b,k);
        this.pattern.elapsed=this.pattern.duration-until;
        return;
      }
      const period=this.strikePeriod;
      if(t%period<period-.38&&t%period>.95){
        const d=dist(k,o),radius=Math.min(6,Math.max(this.hour===3?2:0,d));
        const yaw=angle(o,k);
        this.intercept.x=Math.sin(yaw)*radius;this.intercept.z=Math.cos(yaw)*radius;
      }
    }
    if(this.hour===2){
      const old=pt(b.x,b.z);
      this.orbit(t,b);this.heading=angle(old,b);
      if(t%this.strikePeriod<dt){this.effect('bell',b,2.6);this.hitCrew(w,b,2.6,5);}
      if(this.hour===2&&t%this.strikePeriod<dt&&dist(k,b)<2.6&&!k.aboard){
        if(k.dodging)this.rewardGlide(w);
        else if(!k.untouchable)k.knockDown(b.x,b.z);
      }
      return;
    }
    if(this.hour===3&&this.progress<4){
      this.orbit(t,b);
      w.map.resolveCircle(b,.53);
      if(this.winding){
        const now=angle(o,k),delta=now-this.last;
        if(dist(k,o)>1.45&&dist(k,o)<10)this.turn+=Math.atan2(Math.sin(delta),Math.cos(delta));
        this.last=now;
        if(Math.abs(this.turn)>=2.4){this.winding=false;this.progress++;this.say('A loop came loose!');}
      }
      if(t%this.strikePeriod<dt){this.effect('wind',b,2.3);this.hitCrew(w,b,2.3,4);}
      if(t%this.strikePeriod<dt&&dist(b,k)<2.3&&!k.aboard){
        if(k.dodging)this.rewardGlide(w);
        else if(!k.untouchable)k.knockDown(b.x,b.z);
      }
      return;
    }
    if(this.escort){
      this.walking=false;
      const at=this.target;
      if(this.lights<3){
        if(k.ringing&&dist(k,at)<2.6){this.lights++;this.progress++;}
        return;
      }
      if(!this.loaded){
        if(k.ringing&&dist(k,this.cart)<3&&w.melody.parcel){this.loaded=true;this.playing=0;}
        return;
      }
      this.waitingForSleigh=dist(k,doorstep)<2.2&&dist(this.cart,doorstep)>=3;
      // Rejoin the front of the parked sleigh before taking up the traces.
      if(!this.convoy){
        const hitch=pt(this.cart.x+2.55*Math.sin(this.sledYaw),this.cart.z+2.55*Math.cos(this.sledYaw));
        if(dist(b,hitch)>.08){this.walkTo(hitch,0,dt);return;}
        this.convoy=true;
      }
      if(dist(k,doorstep)<=2.2)this.walkTo(doorstep,.22,dt);
      else this.walkTo(k,1.4,dt);
      this.tow(dt);
      this.playing=k.ringing&&dist(k,doorstep)<3&&dist(this.cart,doorstep)<3?this.playing+dt:0;
      if(this.playing>=1.5){this.progress=10;this.finish(w);}
      return;
    }
    if(this.pull){
      const p=this.pull;
      if((p.left-=dt)<=0){
        this.pull=null;w.crew.free(p.k,b.x,b.z);this.knots.add(p.index);this.progress++;this.select();
        this.say(['A narrower charge','Longer to dodge','The goat slows','Bell free · follow the lights'][p.index]);
        if(this.progress===6){this.charge=0;this.speed=0;this.heading=angle(this.cart,b);return;}
      }
    }
    const core=this.hour===3;
    if(this.charge<=0){
      this.warning-=dt;
      if(this.warning>.38){
        this.heading=angle(b,k);
        const side=Math.sin(t*2.1)>0?1:-1;
        const next=pt(b.x+side*Math.cos(this.heading)*dt*1.5,b.z-side*Math.sin(this.heading)*dt*1.5);
        if(dist(next,o)<6.72&&(!core||dist(next,o)>1.8)){
          b.x=next.x;b.z=next.z;
        }
      }
      if(this.warning<=0){this.dodgedCharge=false;this.effect(core?'spool':this.progress<2?'sleigh':'horns',b,1.25,.32);this.charge=1.35;this.speed=core?9:this.knots.has(2)?4.8:7.5-this.progress*.35;}
    }else{
      this.charge-=dt;
      b.x+=Math.sin(this.heading)*dt*this.speed;b.z+=Math.cos(this.heading)*dt*this.speed;
      if(core&&dist(b,o)<1.75){this.finish(w);return;}
      this.hitCrew(w,b,core||this.knots.has(0)?1:1.38);
      if(!this.dodgedCharge&&dist(b,k)<(core||this.knots.has(0)?1:1.65)&&!k.aboard&&!k.down){
        if(k.dodging){this.dodgedCharge=true;this.rewardGlide(w);}
        else if(!k.untouchable)w.crew.strikeKeeper(b.x,b.z,0);
      }
      if(dist(b,o)>6.8){const a=angle(o,b);b.x=o.x+6.7*Math.sin(a);b.z=o.z+6.7*Math.cos(a);this.charge=0;}
      if(this.charge<=0){
        this.warning=this.knots.has(1)?1.65:.92;
        if(!core&&!this.pull){
          this.stampNext=!this.stampNext;
          if(this.stampNext)this.pattern=prepare('hooves',b,k);
        }
      }
    }
    if(!core&&this.progress<2)this.tow(dt);
    this.syncKnot(w);
  }
  private syncKnot(w:NightWorld){
    if(!this.pull)return;
    const {k,index}=this.pull,b=this.boss;
    const [x,y,z]=knotAnchors[index],sin=Math.sin(this.heading),cos=Math.cos(this.heading);
    k.liftToX=b.x+x*cos+z*sin;
    k.liftToZ=b.z-x*sin+z*cos;
    k.liftToHeight=w.map.ground(b.x,b.z)+y;
  }
  private walkTo(target:Point,stop:number,dt:number){
    const remaining=dist(this.boss,target)-stop;
    if(remaining<.01)return;
    const turn=angle(this.boss,target)-this.heading;
    const delta=Math.atan2(Math.sin(turn),Math.cos(turn));
    this.heading+=Math.max(-5*dt,Math.min(5*dt,delta));
    const stride=Math.min(remaining,dt*2.45*Math.max(0,Math.cos(delta)));
    this.boss.x+=Math.sin(this.heading)*stride;
    this.boss.z+=Math.cos(this.heading)*stride;
    this.walking=stride>0;
    this.travel+=stride;
  }
  private tow(dt:number){
    const a=angle(this.cart,this.boss),d=dist(this.cart,this.boss);
    if(d>.01)this.sledYaw=a;
    const drag=Math.min(1,dt*(this.escort?10:4-this.progress*.24));
    this.cart.x+=Math.sin(a)*(d-2.55)*drag;this.cart.z+=Math.cos(a)*(d-2.55)*drag;
  }
}

// Keep the defeated puppet outside the stone rim without moving the simulation.
export function looseMark(r:Delivery){
  const a=Math.atan2(r.boss.x-well.x,r.boss.z-well.z);
  return {x:well.x+2.65*Math.sin(a),z:well.z+2.65*Math.cos(a)};
}
