import type { NightWorld } from './night-world.js';


export const tunes = ['Call','Haul','Frost','Recovery','Together'];
export const tuneHelp=['Call Mini Yetis','Speed up carts for 7s','Freeze foes for 4s','Revive nearby Minis','Bonus Rush · 3 nearby'];
export const spellRadius=5.5;
export class WinterSquad {
  tune=0;
  charge=0;
  rushRest=0;
  rest=0;
  march=0;
  private cast=false;
  private played=0;
  get winding(){return this.cast||this.rest>0||!this.tune?0:Math.min(1,this.played/.45);}
  get activeRadius(){return this.tune===2||this.tune===3?spellRadius:0;}
  reset(){
    this.tune=this.charge=this.rushRest=this.rest=this.march=this.played=0;this.cast=false;
  }
  switchTune(w:NightWorld){
    this.tune=(this.tune+1)%(1+Math.min(4,w.melody.notes));
  }
  rush(w:NightWorld,x:number,z:number){
    if(this.rushRest>0 || !w.crew.rush(x,z))return false;
    this.rushRest=7;return true;
  }
  private music(w:NightWorld,dt:number){
    const k=w.keeper;
    if(!k.ringing){this.played=0;this.cast=false;return;}
    this.played+=dt;
    if(this.cast || this.played<.45 || this.rest>0 || !this.tune || this.tune>w.melody.notes)return;
    this.cast=true;
    let affected=0;
    const near=(p:{x:number,z:number})=>Math.hypot(p.x-k.ringX,p.z-k.ringZ)<spellRadius;
    switch(this.tune){
      case 1:this.march=7;break;
      case 2:
        if(w.valley&&(w.valley.id==='joint'||w.valley.id==='knots')&&w.valley.close){w.valley.freeze=4;w.valley.elapsed=2;affected++;}
        for(const a of w.route.locals)if(!w.route.active&&a.state!=='rest'&&near(a)){a.frost=4;affected++;}
        for(const s of w.brood.spiders)if(near(s)&&['prowl','creep','rear'].includes(s.state)){s.frost=4;affected++;}
        if(!affected){w.route.say('No foes in reach');return;}
        break;
      case 3:
        if(!w.crew.wicks.some(a=>a.state==='snuffed'&&!a.puppet&&near(a))){w.route.say('No Minis need help here');return;}
        w.crew.warm(k.ringX,k.ringZ,spellRadius);break;
      case 4:
        if(!w.crew.rush(w.intent.aimX,w.intent.aimZ)){w.route.say('Bonus Rush needs 3 nearby Minis');return;}
        break;
    }
    this.rest=10;
    const center=this.activeRadius?{x:k.ringX,z:k.ringZ}:k;
    w.route.burst(center,[0,0xffca54,0x82dcff,0xff9886,0xffdd88][this.tune],this.activeRadius||2,.22,'blast');
    w.route.say(tunes[this.tune]+' · '+tuneHelp[this.tune]);
  }
  step(w:NightWorld,dt:number){
    this.rest=Math.max(0,this.rest-dt);this.march=Math.max(0,this.march-dt);this.rushRest=Math.max(0,this.rushRest-dt);
    this.music(w,dt);
    for(const p of w.pumpkins.list)p.paceFactor=(this.march>0?1.45:1)*(w.route.enabled&&(w.route.hour>1||w.route.done)?1.12:1);
  }
}
