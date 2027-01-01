import type {NightWorld} from '../game/night-world.js';
import type {Delivery,Point} from '../game/delivery.js';
import type {Sfx} from './sfx.js';
import type {WinterSound} from './winter-foley.js';

const materials:Record<number,WinterSound>={
  0xff5034:'pine',0x58ed98:'briar',0x69cbff:'frost',0xffc02b:'star',
  0x91eeff:'star',0xd8f1ff:'snow',0xb4f5ff:'frost',0xff8453:'pine',0xadebff:'frost'
};
export class VillageMix{
  private route?:Delivery;
  private heard=new WeakSet<object>();

  private time=0;
  private progress=0;
  private warn=false;
  private winding=false;
  private rest=0;
  private rush=0;
  private selected=-1;
  private tune=0;
  private travel=0;
  private sx=0;
  private sz=0;
  private distance=0;
  private loaded=false;
  update(w:NightWorld,s:Sfx,live:boolean,voice:boolean){
    const r=w.route,k=w.keeper,b=r.boss,q=w.squad;
    if(this.route!==r){
      this.route=r;this.time=r.time;this.progress=r.progress;
      this.travel=r.travel;this.sx=r.cart.x;this.sz=r.cart.z;this.distance=0;
      this.rush=q.rushRest;this.rest=q.rest;this.selected=w.crew.selected;this.tune=q.tune;
      this.warn=this.winding=this.loaded=false;
    }
    const play=(key:WinterSound,p:Point,g=.32,rate=1,gap=.1)=>{
      if(Math.hypot(s.listenerX-p.x,s.listenerZ-p.z)<23)s.winter(key,p,g*(voice?.42:1),rate,gap);
    };
    const active=live&&r.enabled&&!r.scene;
    for(const fx of r.bursts){
      if(this.heard.has(fx))continue;
      this.heard.add(fx);
      if(!active||fx.move||fx.ekorre||fx.age>.18)continue;
      const key=fx.kind==='guard'?'block':fx.kind==='link'?'star':materials[fx.color]??
        (fx.kind==='ice'?'frost':fx.kind==='blast'?'pine':'briar');
      play(key,fx,fx.radius>1.5?.48:key==='snow'?.16:.31,fx.kind==='link'?1.36:fx.radius>1.5?.82:1,.115);
    }
    if(active){
      if(this.selected!==w.crew.selected||q.tune!==this.tune)play('click',k,.24,.8+.09*(this.tune!==q.tune?q.tune:w.crew.selected+1));
      if(q.rushRest>this.rush)play('wing',k,.55,1.22);
      if(!w.valley&&q.rest>this.rest)play((['star','clock','frost','spark','wing'] as const)[q.tune]??'star',k,.28);
      if(!w.valley&&this.rest>0&&q.rest===0)play('click',k,.21,1.48);
      if(r.progress>this.progress){
        const cue=r.hour===1?'wheel':r.hour===2?'chapel':r.hour===5&&r.progress>6?'spark':'loose';
        play(cue,r.hour===5&&r.progress>6?k:b,.47,.85+.085*r.progress);
      }
      if(r.active){
        const period=r.strikePeriod;
        const warning=r.hour===5?!r.escort&&r.warning>0&&r.warning<.88:
          (r.hour===2||r.hour===3&&r.progress<4)&&r.time%period>period-.72;
        if(warning&&!this.warn)play(r.hour===2?'wing':r.hour===3?'rope':'warn',b,.53,.92);
        this.warn=warning;
        if(r.winding&&(!this.winding||Math.floor(r.time*2)!==Math.floor(this.time*2)))play('rope',k,.32,.85+.15*Math.abs(r.turn));
        if(r.hour===1&&Math.abs(r.travel-this.travel)>.55){
          this.travel=r.travel;play('wheel',b,.28,.9+.12*Math.min(3,Math.abs(r.speed)),.15);
        }
        if(r.hour===5){
          if(!this.loaded&&r.loaded)play('parcel',r.cart,.52);
          const d=Math.hypot(r.cart.x-this.sx,r.cart.z-this.sz);
          if(d<3)this.distance+=d;
          if(this.distance>.88){this.distance=0;play('runner',r.cart,.32,1,.3);}
          
        }
      }
    }
    this.time=r.time;this.progress=r.progress;this.winding=r.winding;this.loaded=r.loaded;
    this.sx=r.cart.x;this.sz=r.cart.z;this.rush=q.rushRest;this.rest=q.rest;this.selected=w.crew.selected;this.tune=q.tune;
  }
}
