import {ThawWave} from './thaw-wave.js';
import {hues,primary,type Cast} from '../game/winter-attacks.js';
import {KEEPER} from '../config.js';
import * as S from 'three/tsl';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {quadInstanced} from '../render/instanced.js';
import * as T from 'three';
import {well,attacks,squirrelColor,foeTint,type Point} from '../game/delivery.js';
import type {NightWorld} from '../game/night-world.js';

const tau=Math.PI*2,white=0xfff6d6;
const capacity=3072, ribbon=1, glint=0;
const stream=()=>new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);

// One batch for soft glints and the short, tapered strokes joining them.
// Project strokes in view space so their width stays readable on sloping paths.
export class CombatFx{
  private readonly mesh=new T.Mesh(quadInstanced(2,2),new MeshBasicNodeMaterial({
    transparent:true,depthWrite:false,toneMapped:false,fog:false,blending:T.AdditiveBlending,side:T.DoubleSide
  }));
  private readonly start=stream();
  private readonly end=stream();
  private readonly ink=stream();
  private readonly clock=S.uniform(0);
  private readonly tint=new T.Color();
  private nuts:T.Group[]=[];
  private nut(index:number){
    if(this.nuts[index])return this.nuts[index];
    const nut=new T.Group();
    const part=(radius:number,y:number,scale:number,color:number)=>{
      const mesh=new T.Mesh(new T.SphereGeometry(radius,14,10),new MeshBasicNodeMaterial({color}));
      mesh.position.y=y;mesh.scale.y=scale;nut.add(mesh);
    };
    part(.125,0,1.2,0xe4822d);part(.142,.091,.57,0x80401b);part(.027,.18,1.9,0x603318);
    this.mesh.parent?.add(nut);this.nuts.push(nut);
    return nut;
  }
  private count=0;
  constructor(parent:T.Object3D){
    const {geometry:g,material:m}=this.mesh;
    this.mesh.name='Lofi · combat glints';
    this.mesh.frustumCulled=false;
    m.forceSinglePass=true;
    g.instanceCount=0;
    g.setAttribute('strikeStart',this.start);
    g.setAttribute('strikeEnd',this.end);
    g.setAttribute('strikeInk',this.ink);
    const a=S.attribute<'vec4'>('strikeStart','vec4'), b=S.attribute<'vec4'>('strikeEnd','vec4');
    const ink=S.attribute<'vec4'>('strikeInk','vec4');
    const p=S.positionGeometry.xy;
    const centre=S.cameraViewMatrix.mul(S.vec4(a.xyz,1));
    const tip=S.cameraViewMatrix.mul(S.vec4(b.xyz,1));
    const stroke=b.w;
    const delta=tip.xy.div(tip.z.negate().max(.01)).sub(centre.xy.div(centre.z.negate().max(.01)));
    const axis=delta.div(delta.length().max(.0001));
    const normal=S.vec2(axis.y.negate(),axis.x);
    const angle=ink.w, c=S.cos(angle),s=S.sin(angle);
    const turn=S.vec2(p.x.mul(c).sub(p.y.mul(s)),p.x.mul(s).add(p.y.mul(c)));
    const symbol=centre.add(S.vec4(turn.mul(a.w),.025,0));
    const strip=S.mix(centre,tip,p.x.mul(.5).add(.5)).add(S.vec4(normal.mul(p.y.mul(a.w)),.018,0));
    m.vertexNode=S.cameraProjectionMatrix.mul(S.mix(symbol,strip,stroke));
    const close=S.smoothstep(.8,2.1,S.varying(centre.z.negate()));
    // Like the globe's ribbons, each stroke has a luminous core and a softer falloff.
    // Modulate brightness in world space so no seam repeats along the path.
    const shine=S.sin(a.x.add(a.z).mul(3).sub(this.clock.mul(5))).mul(.1).add(.9);
    const d=p.dot(p);
    const rays=S.exp(p.x.mul(p.y).abs().mul(-54)).mul(S.smoothstep(.02,.94,d).oneMinus());
    const halo=S.exp(d.mul(-4.8)).mul(.38);
    const light=ink.rgb.mul(halo.add(rays.mul(1.22)).add(S.exp(d.mul(-32)).mul(2)));
    const cross=p.y.mul(p.y);
    const line=S.exp(cross.mul(-4)).mul(.36).add(S.exp(cross.mul(-36)).mul(1.2));
    m.colorNode=S.mix(light,ink.rgb.mul(line),stroke).mul(close).mul(shine);
    parent.add(this.mesh);
    this.mesh.renderOrder=2;
    this.wave=new ThawWave(parent,(x,y,z,r,c,a,f)=>this.mark(x,y,z,r,c,glint,a,f));
  }
  private mark(x:number,y:number,z:number,size:number,color:number,kind:number,angle:number,alpha:number,
               x1=x,y1=y,z1=z){
    if(this.count>=capacity||size<.002||alpha<.01)return;
    const i=this.count++,t=this.tint.setHex(color);
    this.start.setXYZW(i,x,y,z,size);
    this.end.setXYZW(i,x1,y1,z1,kind);
    this.ink.setXYZW(i,t.r*alpha,t.g*alpha,t.b*alpha,angle);
  }
  private spark(x:number,y:number,z:number,r:number,color:number,dx=0,dy=r,dz=0){
    const reach=Math.hypot(dx,dy,dz);
    if(reach>r*1.2)this.mark(x-dx,y-dy,z-dz,1.24*r,color,ribbon,0,.91,x+dx,y+dy,z+dz);
    else this.mark(x,y,z,r*2.1,color,glint,.13,.9);
  }
  private stroke(x:number,y:number,z:number,x1:number,y1:number,z1:number,width:number,color:number,alpha:number){
    this.mark(x,y,z,width,color,ribbon,0,alpha,x1,y1,z1);
  }
  // Store actual ground contacts, including turns around walls. Sample by distance,
  // not FPS, and let the last marks melt after the skating pose ends.
  private skate=Array.from({length:42},()=>({x:0,y:0,z:0,at:0}));
  private used=0;
  private rolling=0;
  private glide(w:NightWorld,t:number){
    const k=w.keeper,path=this.skate;
    if(k.rolling>0){
      if(!this.rolling||this.rolling>k.rolling)this.used=0;
      const last=path[this.used-1];
      if(last&&Math.hypot(last.x-k.x,last.z-k.z)>1.6)this.used=0;
      if(!this.used||Math.hypot(last.x-k.x,last.z-k.z)>.096){
        const p=path[Math.min(path.length-1,this.used)];
        p.x=k.x;p.z=k.z;p.y=w.map.ground(k.x,k.z);p.at=t;
        this.used=Math.min(path.length,this.used+1);
      }
    }
    this.rolling=k.rolling;
    if(!this.used)return;
    const head=path[this.used-1],age=t-head.at;
    if(age>.46||age<0||Math.hypot(head.x-k.x,head.z-k.z)>2.8){this.used=0;return;}
    for(const sign of [-1,1]){
      let px=0,py=0,pz=0;
      for(let j=0;j<this.used;j++){
        const p=path[j],u=(t-p.at)/.46;
        const side=sign*(.135+.28*u*u);
        const x=p.x-side*k.rollZ,z=p.z+side*k.rollX;
        const y=p.y+.065+.09*Math.sin(Math.PI*u);
        if(j&&u>=0&&u<1){
          const f=(1-u)**2*Math.min(1,j*.38);
          this.stroke(px,py,pz,x,y,z,.035+.067*f,sign>0?0xa3e6ff:0xffe6b1,.94*f);
          if(j%3===(sign>0?0:1)){
            const drift=sign*u*(.24+.14*Math.sin(j*17));
            this.mark(x-drift*k.rollZ,y+Math.sin(u*Math.PI)*(.13+.085*Math.cos(j)),z+drift*k.rollX,
              .085+.039*Math.sin(j),j%2?white:0x95dbff,glint,j+u,.96*Math.sin(u*Math.PI));
          }
        }
        px=x;py=y;pz=z;
      }
      const power=Math.sin(Math.PI*Math.min(1,k.rolling/KEEPER.roll.time));
      if(power>0)this.mark(px,py+.03,pz,.19,white,glint,t,.9*power);
    }
  }
  private readonly wave:ThawWave;
  private legend(w:NightWorld,eye:T.Vector3){this.wave.update(w,eye)}

  private readonly calm=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  update(w:NightWorld,t:number,eye:T.Vector3){
    const r=w.route,m=this.mesh;
    for(const nut of this.nuts)nut.visible=false;
    this.count=0;m.geometry.instanceCount=0;m.visible=false;
    if(r.scene){this.wave.hide();this.used=this.rolling=0;return;}
    this.clock.value=t;
    const floor=(p:Point)=>w.map.ground(p.x,p.z);
    const arc=(p:Point,radius:number,color:number,phase:number,count=24,y=.1)=>{
      let px=0,py=0,pz=0;
      for(let i=0;i<=count;i++){
        const a=tau*i/count+phase,x=p.x+radius*Math.cos(a),z=p.z+radius*Math.sin(a);
        const h=w.map.ground(x,z)+y,shine=.5+.5*Math.sin(3*a-5*phase);
        if(i)this.stroke(px,py,pz,x,h,z,.042+shine*.03,color,.41+.44*shine);
        if(i<count&&i%Math.ceil(count/3)===0)this.mark(x,h,z,.15,color,glint,a,.78);
        px=x;py=h;pz=z;
      }
    };
    const hazard=w.valley?.hazard;
    if(hazard&&(hazard.warning||hazard.flash)){
      const {radius,color}=hazard.spec;
      arc(hazard,radius,color,this.calm?0:t*1.6,42,.13);
      if(!this.calm)arc(hazard,radius*(hazard.warning||1-hazard.flash*.8),color,-t*2,32,.14);
    }
    // Broken arcs converge on the landing point. A claw print distinguishes the grab.
    const aimMark=(p:Point,grab:boolean,progress:number)=>{
      const color=grab?squirrelColor.leap:squirrelColor.throw,R=grab?1.1:.92;
      const y=floor(p)+.18;
      for(let i=0;i<4;i++){
        const phase=i*tau/4+t*.65;
        let x=0,z=0;
        for(let j=0;j<=10;j++){
          const u=j/10,b=phase+1.23*u;
          const nx=p.x+R*Math.cos(b),nz=p.z+R*Math.sin(b);
          if(j)this.stroke(x,y,z,nx,y,nz,.085+.092*Math.sin(u*Math.PI),color,1.04+.47*progress);
          x=nx;z=nz;
        }
        this.mark(x,y,z,.18,color,glint,phase,1);
      }
      if(grab){
        for(let i=-1;i<=1;i++){
          const x=p.x+i*.26,z=p.z-.24+.08*i*i;
          this.stroke(x,y,z,x+.1,y,z+.49,.18,color,1.55);
          this.mark(x,y,z,.18,white,glint,t,.69);
        }
      }else arc(p,.19+.58*(1-progress),color,-t*3,16,.13);
    };
    const pattern=(p:Point,cast:Cast)=>{
      if(cast.hit)return;
      const {move,spots}=cast,col=hues[move],u=cast.elapsed/cast.duration;
      for(const [index,spot] of spots.entries()){
        const h=floor(spot)+.15;
        arc(spot,spot.radius,col,t*.8,24,.14);
        const count=move==='quills'?12:move==='hooves'?6:move==='clap'?2:move==='choir'?3:1;
        for(let j=0;j<count;j++){
          const b=tau*j/count+(move==='choir'?t*3:move==='hooves'?Math.PI/6:0);
          const dx=Math.cos(b),dz=Math.sin(b);
          if(move==='quills'||move==='hooves'){
            const d=spot.radius*(.36+.45*u);
            this.stroke(spot.x+d*dx,h,spot.z+d*dz,spot.x+(d+.38)*dx,h+.38*u,spot.z+(d+.38)*dz,.11,col,.97);
            this.mark(spot.x+d*dx,h+.25*u,spot.z+d*dz,.18,col,glint,b,.93);
          }else if(move==='choir'){
            const x=spot.x+.46*dx,z=spot.z+.46*dz;
            this.stroke(x,h,z,x,h+2.6*(1-u),z,.096,col,.72);
            this.mark(x,h+2.6*(1-u),z,.31,col,glint,t,1);
          }else if(move==='clap'){
            const x=spot.x+dx*spot.radius*(1-u);
            this.stroke(x,h,spot.z-.57,x,h+.45,spot.z+.57,.14,col,1);
          }else{
            let x=p.x,y=floor(p)+(move==='feathers'?1.86:.42),z=p.z;
            for(let i=1;i<=16;i++){
              const q=i*u/16,curve=Math.sin(q*Math.PI);
              const nx=p.x+(spot.x-p.x)*q,nz=p.z+(spot.z-p.z)*q;
              const ny=h+(1-q)*(move==='feathers'?1.7:.2)+curve*(move==='stitch'?.45+.24*Math.cos(q*14):move==='stomp'?.07:.57);
              this.stroke(x,y,z,nx,ny,nz,.04+.074*q,col,.72);
              x=nx;y=ny;z=nz;
            }
            this.mark(x,y,z,.26,col,glint,index+t,1);
          }
        }
      }
    };
    const track=(p:Point,yaw:number,length:number,color:number,moving:boolean,width=.31)=>{
      const c=Math.cos(yaw),s=Math.sin(yaw);
      for(const sign of [-1,1]){
        let px=0,py=0,pz=0;
        for(let i=0;i<=16;i++){
          const q=i/16,d=length*q;
          const spread=sign*(moving?width*(.65+q*.6):width*(1-q**6)+.015);
          const x=p.x+s*d+c*spread,z=p.z+c*d-s*spread;
          const h=w.map.ground(x,z)+.09+(moving?q*q*.19:0);
          const pulse=.5+.5*Math.cos(9*q-t*6);
          if(i)this.stroke(px,py,pz,x,h,z,.045+.04*pulse,color,moving?(1-q)*.85:.54+.48*pulse);
          px=x;py=h;pz=z;
        }
      }
      if(!moving){
        const d=length*(.12+.85*(t*1.35%1)),x=p.x+s*d,z=p.z+c*d;
        this.mark(x,w.map.ground(x,z)+.13,z,.19,white,glint,t,.95);
      }
    };
    const keeper=w.keeper;
    this.glide(w,t);
    if(r.enabled&&w.clock.running){
      for(const a of w.map.props.houses){
        if(Math.hypot(keeper.x-a.x,keeper.z-a.z)>16)continue;
        const x=a.x+Math.sin(a.yaw)*2.55,z=a.z+Math.cos(a.yaw)*2.55;
        for(let j=0;j<w.melody.notes*2;j++){
          const u=(t*.4+j*.618)%1;
          this.spark(x+Math.sin(j*7+t)*1.4,w.map.ground(x,z)+.48+u*2,z+.65*Math.cos(j*5+t),.038*Math.sin(u*Math.PI),0xffd288);
        }
      }
    }
    if(r.active&&!r.escort){
      const p=r.boss;
      if(r.hour===3&&r.winding){
        const radius=Math.min(6,Math.max(2.35,Math.hypot(keeper.x-well.x,keeper.z-well.z)));
        for(const sign of [-1,1]){
          if(Math.abs(r.turn)>.08&&sign*r.turn<0)continue;
          for(let j=0;j<22;j++){
            const q=(j+t*3%1)/22,angle=r.last+sign*(2.4-Math.abs(r.turn))*q;
            const x=well.x+radius*Math.sin(angle),z=well.z+radius*Math.cos(angle);
            this.spark(x,w.map.ground(x,z)+.135,z,.065,j%4?0xf95864:white,.13*Math.cos(angle),0,-.13*Math.sin(angle));
          }
        }
      }
      if(r.hour===3&&r.progress>=4){
        const a=Math.atan2(well.x-p.x,well.z-p.z);
        arc({x:well.x+3.1*Math.sin(a),z:well.z+3.1*Math.cos(a)},.52,0xffda64,t*2,16);
      }
      if(r.pattern)pattern(p,r.pattern);
      else if(r.hour===2||r.hour===3&&r.progress<4){
        const period=r.strikePeriod,remain=period-r.time%period;
        if(remain<1){
          const bell=r.hour===2,radius=bell?2.6:2.3,color=bell?hues.bell:hues.wind;
          arc(p,radius,color,t*.6,48);
          // Bell light drops towards the strike, wool winds around the well.
          for(let j=0;j<3;j++){
            let px=0,py=0,pz=0;
            for(let i=0;i<=12;i++){
              const u=i/12,v=Math.max(0,1-remain-.32*u);
              const angle=j*tau/3+(bell?.6:2.8)*v;
              const d=radius*(bell?v:.28+.72*v);
              const x=p.x+d*Math.cos(angle),z=p.z+d*Math.sin(angle);
              const y=w.map.ground(x,z)+.13+(1-v)*(bell?2.1:.35+.2*Math.sin(v*11));
              if(i)this.stroke(px,py,pz,x,y,z,.062,color,(1-u)*.86*v);
              else this.mark(x,y,z,.18,white,glint,t,v);
              px=x;py=y;pz=z;
            }
          }
        }
      }else if(r.hour===1){
        if(!r.scene)for(const side of [-1,1]){
          const x=p.x+.48*side*Math.cos(r.heading)+.39*Math.sin(r.heading);
          const z=p.z-.48*side*Math.sin(r.heading)+.39*Math.cos(r.heading);
          this.spark(x,w.map.ground(x,z)+.23,z,.09+.03*Math.sin(t*5),0xffd264);
        }
      }else if(r.hour===5||r.hour===3){
        const moving=r.charge>0;
        const wool=r.hour===3,color=wool?hues.spool:r.progress<2?hues.sleigh:hues.horns;
        const width=wool||r.knots.has(0)?1:1.65;
        const dx=p.x-r.center.x,dz=p.z-r.center.z;
        const along=dx*Math.sin(r.heading)+dz*Math.cos(r.heading);
        const edge=Math.sqrt(Math.max(0,6.8**2-dx*dx-dz*dz+along*along))-along;
        const speed=wool?9:r.knots.has(2)?4.8:7.5-r.progress*.35;
        const reach=Math.min(speed*(moving?r.charge:1.35),edge);
        if(reach>.15)track(p,r.heading,reach,color,false,width);
        if(moving)track(p,r.heading,-1.7,color,true,width*.5);
      }
    }else if(r.enabled&&!r.active){
      for(const [i,n] of r.acorns.entries()){
        const u=n.age/n.duration,body=this.nut(i);
        const y0=floor(n.from)+.91,y1=floor(n.to)+.13;
        body.visible=true;body.rotation.set(u*7,u*4,.45);
        let x=0,y=0,z=0;
        for(let j=0;j<=9;j++){
          const f=Math.max(0,u-(9-j)*.028),q=j/9;
          const nx=n.from.x+(n.to.x-n.from.x)*f,nz=n.from.z+(n.to.z-n.from.z)*f;
          const ny=y0+(y1-y0)*f+4*f*(1-f)*(.42+n.duration);
          if(j&&f>0){
            this.stroke(x,y,z,nx,ny,nz,.155*q,squirrelColor.throw,1.12*q);
            if(j%2)this.mark(nx+.12*Math.sin(f*31),ny+.12*Math.cos(f*31),nz,.14*q,0xffda5a,glint,f*7,q);
          }
          x=nx;y=ny;z=nz;
        }
        body.position.set(x,y,z);
        aimMark(n.to,false,.5+.5*u);
      }
      for(const a of r.locals){
        if(a.state==='rest')continue;
        if(a.special)pattern(a,a.special);
        const col=a.kind==='Ekorre'?foeTint.Ekorre:hues[primary[a.kind]],c=Math.cos(a.heading),s=Math.sin(a.heading),base=floor(a);
        const bird=a.kind==='Skata',glove=a.kind==='Vante',goat=a.kind==='Halmkalv';
        if(a.frost>0){
          const phase=t*1.4;
          for(let j=0;j<6;j++){
            const angle=phase+j*tau/6;
            this.mark(a.x+.46*Math.cos(angle),base+a.lift+.23+.12*Math.sin(angle*2),a.z+.46*Math.sin(angle),
              .143,0x9deaff,glint,angle,Math.min(1,a.frost*4));
          }
        }
        if(a.kind==='Ekorre'&&a.lock>0&&a.state==='watch'){
          const color=squirrelColor[a.trick==='pounce'?'leap':a.trick];
          if(a.trick==='sweep'){
            if(a.lock>.5)arc(a,1.85,color,t*4,36);
            const spin=(.8-a.lock)/.59;
            if(spin>0&&spin<1){
              for(const side of [-1,1]){
                let x=0,y=0,z=0;
                for(let j=0;j<=32;j++){
                  const q=j/32,b=a.heading+tau*spin*spin*(3-2*spin)-q*3.9;
                  const rad=1.68+side*.13-.63*q*q;
                  const nx=a.x+rad*Math.sin(b),nz=a.z+rad*Math.cos(b);
                  const ny=base+.41+side*.12+.18*Math.sin(b+spin*4);
                  const fade=(1-q)*Math.sin(spin*Math.PI);
                  if(j)this.stroke(x,y,z,nx,ny,nz,.065+.29*fade,color,1.62*fade);
                  if(j%5===0)this.mark(nx,ny,nz,.29*fade,0xffafd2,glint,b,.92*fade);
                  x=nx;y=ny;z=nz;
                }
              }
            }
          }else if(a.trick==='dodge'){
            const u=1-a.lock/.34;
            for(let i=-1;i<=1;i++){
              let x=0,y=0,z=0;
              for(let j=0;j<=12;j++){
                const q=j/12,v=u*(1-q),d=1.55*u*q;
                const nx=a.x-s*d+c*i*.19,nz=a.z-c*d-s*i*.19;
                const ny=base+.28+i*.1+.38*Math.sin(v*Math.PI);
                if(j)this.stroke(x,y,z,nx,ny,nz,.19*(1-q),color,1.55*(1-q));
                if(j===8)this.mark(nx,ny,nz,.34,color,glint,t,1.2);
                x=nx;y=ny;z=nz;
              }
            }
          }else if(a.lock>.5){
            const grab=a.trick==='pounce';
            aimMark(a.aim,grab,(1.18-a.lock)/.68*(grab?1:.5));
            if(grab){
              for(const side of [-1,1]){
                const x=a.x+c*side*.32,z=a.z-s*side*.32;
                this.stroke(x,base+a.lift+.53,z,x-.49*s,base+a.lift+.82,z-.49*c,.14,color,.97);
              }
            }else this.mark(a.x-.26*c,base+.88,a.z+.26*s,.35,color,glint,t*3,1);
          }
        }
        if(a.state==='warn'||a.state==='dash'){
          const dash=a.state==='dash',air=bird||glove;
          const total=air?Math.max(0,dash?a.time:a.delay)*a.rushSpeed:a.rushSpeed*(dash?Math.max(0,a.time):.94);
          let reach=total*w.map.throwReach(a.x,a.z,a.x+total*s,a.z+total*c,.28);
          for(let d=.18;d<reach;d+=.18){
            if(w.map.surfaceWaterAt(a.x+s*d,a.z+c*d)){reach=d-.18;break;}
          }
          if(air){
            const landing={x:a.x+reach*s,z:a.z+reach*c};
            arc(landing,1.55,col,t*.85,32);
            // A folded arc above the lane previews the mitten's hop or the dive.
            const span=dash?Math.min(1.55,Math.max(0,a.delay-a.time)*a.rushSpeed):reach;
            for(const sign of [-1,1]){
              let px=0,py=0,pz=0;
              for(let j=0;j<=16;j++){
                const q=j/16,d=(dash?-1:1)*span*q;
                const side=sign*(bird?.52+.34*q:.24+.14*Math.sin(q*Math.PI))*(dash?1:1-q);
                const x=a.x+d*s+side*c,z=a.z+d*c-side*s;
                const v=dash?Math.min(1,(a.time-d/a.rushSpeed)/Math.max(.01,a.delay)):1-q;
                const h=w.map.ground(x,z)+(bird?Math.max(.55,v*1.35)+.48:1.1*Math.sin(v*Math.PI)+.34);
                const alpha=dash?1-q:.18+.36*Math.sin(Math.PI*q);
                if(j&&span>.02)this.stroke(px,py,pz,x,h,z,dash?.096:.046,col,alpha);
                if(j%4===1)this.mark(x,h,z,.115,white,glint,q+t,alpha);
                px=x;py=h;pz=z;
              }
            }
          }else if(!dash){
            track(a,a.heading,reach,col,false,1.05);
            const pulse=goat?Math.sin(a.time*Math.PI*2)**2:1-Math.min(1,a.time/a.windup);
            arc(a,.43+.44*pulse,col,t*2,18);
          }else{
            track(a,a.heading,goat?-1.9:-1.35,col,true,goat?.52:.34);
            for(let j=0;j<14;j++){
              const q=(t*2.55+j*.618)%1,d=q*(goat?1.9:1.25);
              const side=goat?(j%2?1:-1)*(.25+.36*q):Math.sin(q*8+t*9)*.46;
              const x=a.x-s*d+c*side,z=a.z-c*d-s*side;
              const y=w.map.ground(x,z)+.09+(goat?.24*Math.sin(q*Math.PI):.42+.39*Math.cos(q*8+t*9));
              this.mark(x,y,z,.13,j%3?col:white,glint,q*3,.9*(1-q));
            }
          }
        }
        if(a.bag.length){
          const y=base+(bird?a.lift-.35:.38);
          for(let j=0;j<3;j++){
            const angle=t*3+j*tau/3;
            this.mark(a.x+.48*Math.cos(angle),y+.12*Math.sin(2*angle),a.z+.48*Math.sin(angle),.14,white,glint,angle,.84);
          }
        }
        if(a.state==='stuck'){
          for(let j=0;j<3;j++){
            const theta=t*6+tau*j/3;
            this.mark(a.x+.32*Math.cos(theta),floor(a)+a.lift+1.57,a.z+.32*Math.sin(theta),.155,0xffcc42,glint,theta,.98);
          }
        }
        if(a.snare>0)arc(a,.58,attacks[1].color,t*1.7,12,.17);
      }
    }
    for(const shot of r.shots){
      const {from,target,role,h}=shot,color=attacks[role].color;
      const u=Math.max(0,(shot.age-.07)/.35),y0=floor(from)+.63,y1=floor(target)+h;
      const yaw=Math.atan2(target.x-from.x,target.z-from.z),c=Math.cos(yaw),s=Math.sin(yaw);
      // Animate along the actual hit clock. Green twines, blue leaves a fine
      // icy wake, red is a single heavy stroke, gold forks toward its target.
      const x=from.x+(target.x-from.x)*u,z=from.z+(target.z-from.z)*u;
      const y=y0+(y1-y0)*u+3.6*u*(1-u);
      const size=role===0?.34:role===2?.245:.28;
      this.mark(x,y,z,size,color,glint,t*2.5,1.15);
      this.mark(x,y,z,size*.51,white,glint,-t*2,.8);
      const strands=role===1||role===3?2:1;
      for(let j=0;j<strands;j++){
        let px=x,py=y,pz=z;
        for(let i=1;i<=16;i++){
          const v=i/16,q=Math.max(0,u-v*.76),fade=1-v;
          if(q===0&&i>1&&u<=(i-1)/16*.76)break;
          const bow=(j?1:-1)*Math.sin(v*Math.PI)*Math.min(1,q*6);
          const side=role===1?.17*bow*Math.cos(q*9):role===3?.13*bow:0;
          const nx=from.x+(target.x-from.x)*q+c*side,nz=from.z+(target.z-from.z)*q-s*side;
          const ny=y0+(y1-y0)*q+3.6*q*(1-q)+(role===1?.17*bow*Math.sin(q*9):0);
          this.stroke(px,py,pz,nx,ny,nz,(role===0?.135:.083)*(.2+.8*fade),color,fade*.95);
          if(!j&&i%4===0)this.mark(nx,ny+.045*Math.sin(i*4+t*4),nz,.09*fade,white,glint,t+i,fade);
          px=nx;py=ny;pz=nz;
        }
      }
      if(u<.55)this.mark(from.x,y0,from.z,.25+.16*u,color,glint,t,1-u/.55);
    }
    const charging=w.squad.charge>.12?w.crew.nextThrow():null;
    for(const k of w.crew.wicks){
      const col=attacks[k.role].color;
      if(k===charging)arc(k,.31+w.squad.charge*.2,col,t*4,12,.23);
      if(k.state!=='flight'||k.flung||k.stateTime<0||k.giftTarget>=0)continue;
      const u=k.stateTime/k.flightDuration,steps=k.snow?13:8;
      let px=k.x,py=w.map.ground(k.x,k.z)+k.lift+.29,pz=k.z;
      for(let j=0;j<steps;j++){
        const q=u-(j+1)*.013/k.flightDuration;
        if(q<0)break;
        const x=k.fromX+(k.toX-k.fromX)*q,z=k.fromZ+(k.toZ-k.fromZ)*q;
        const lift=k.snow&&!k.toLift?k.fromLift*Math.max(0,1-q*4)+.15*Math.sin(q*Math.PI):
          k.fromLift*(1-q)+k.toLift*q+4*k.apex*q*(1-q);
        const a=t*18-j*.92,spread=.09+.05*k.snow,b=.082*(1-j/steps);
        const y=w.map.ground(x,z)+lift+.29;
        this.stroke(px,py,pz,x,y,z,b*1.44,col,.84*(1-j/steps));
        if(j%3===1)this.mark(x+spread*Math.cos(a),y+spread*Math.sin(a),z,b*1.66,white,glint,a,.78);
        px=x;py=y;pz=z;
      }
    }
    for(const e of r.bursts){
      const u=e.age/.52,f=1-u,h=floor(e)+e.height;
      if(e.end){
        const end=e.end;
        for(const side of [-1,1]){
          let px=e.x,py=h,pz=e.z;
          for(let j=1;j<=20;j++){
            const q=j/20,lift=Math.sin(q*Math.PI);
            const x=e.x+(end.x-e.x)*q,z=e.z+(end.z-e.z)*q;
            const y=h+(floor(end)+e.height-h)*q+lift*(.36+side*.13*Math.sin(q*7+u*4));
            this.stroke(px,py,pz,x,y,z,.056,e.color,f*(.4+.6*lift));
            if(side>0&&Math.abs(q-u)<.025)this.mark(x,y,z,.23,white,glint,u*4,f);
            px=x;py=y;pz=z;
          }
        }
        continue;
      }
      if(e.move){
        const ring=e.move==='bell'||e.move==='choir'||e.move==='hooves';
        const thread=e.move==='wind'||e.move==='stitch'||e.move==='spool';
        const blades=e.move==='quills'||e.move==='feathers';
        const n=ring?32:blades?11:thread?24:8;
        for(let i=0;i<n;i++){
          const a=i*tau/n+(thread?u*3:0),b=a+tau/n;
          const radius=e.radius*(1-f*f);
          const x=e.x+radius*Math.cos(a),z=e.z+radius*Math.sin(a);
          const y=h+Math.sin(u*Math.PI)*(thread?.35+.23*Math.sin(a*4):blades?.62:.21);
          if(ring||thread){
            const ny=y+(thread?.23*Math.sin(u*Math.PI)*(Math.sin(b*4)-Math.sin(a*4)):0);
            this.stroke(x,y,z,e.x+radius*Math.cos(b),ny,e.z+radius*Math.sin(b),.135*f,e.color,f);
            if(i%4===0)this.mark(x,y,z,.23*f,white,glint,a,f);
          }else{
            this.stroke(x,y,z,x-.38*f*Math.cos(a),y+(blades?.36:-.15)*f,z-.38*f*Math.sin(a),.13*f,e.color,1.4*f);
            this.mark(x,y,z,.22*f,e.color,glint,a,1.15*f);
          }
        }
        continue;
      }
      if(e.ekorre){
        // Let the sweep ribbon carry the rotation. Toss brief embers at impact.
        const petals=e.ekorre==='land'?6:e.ekorre==='crack'?9:5;
        const span=e.radius*(1-f*f);
        for(let i=0;i<petals;i++){
          const theta=tau*i/petals+.46,dx=Math.sin(theta),dz=Math.cos(theta);
          const lift=Math.sin(Math.PI*u)*(e.ekorre==='land'?.82:.22+.2*(i%2));
          const x=e.x+dx*span,z=e.z+dz*span,y=h+lift;
          this.stroke(x,y,z,x-dx*.25*f,y-.27*lift,z-dz*.25*f,.13*f,e.color,1.24*f);
          this.mark(x,y,z,.24*f,e.color,glint,theta+u*2,1.2*f);
        }
        continue;
      }
      const ice=e.kind==='ice',blast=e.kind==='blast',count=ice?6:blast?11:7;
      const radius=e.radius*(1-f**3);
      // A short flash opens into curved, independently fading sparks.
      this.mark(e.x,h,e.z,.58*(.6+.4*f),e.color,glint,.48+u,1.25*f**3);
      this.mark(e.x,h,e.z,.31,white,glint,-u,.94*f**4);
      for(let i=0;i<count;i++){
        const a=tau*i/count+e.x*.73,seed=.5+.5*Math.sin(i*41+e.z);
        const reach=radius*(blast?1:ice?.82:.45+.46*seed);
        const theta=a+(ice?0:u*.75);
        const x=e.x+reach*Math.cos(theta),z=e.z+reach*Math.sin(theta);
        const y=h+(blast?.09:Math.sin(Math.PI*u)*(.24+.37*seed))+.14*u*seed;
        const power=f*(.54+.46*seed);
        this.mark(x,y,z,(ice?.24:.17)*(.5+.5*f),i%3?e.color:white,glint,theta+u,power);
        if(blast){
          let px=x,py=y,pz=z;
          for(let j=1;j<=4;j++){
            const q=j/4,b=theta-q*tau/count*.97;
            const nx=e.x+reach*Math.cos(b),nz=e.z+reach*Math.sin(b);
            const ny=y+.08*Math.sin(q*Math.PI)*u;
            this.stroke(px,py,pz,nx,ny,nz,.069*(1-.64*q),e.color,f*(1-.78*q));
            px=nx;py=ny;pz=nz;
          }
        }else{
          const d=reach*(.43+.52*u),b=theta-(ice?0:.18);
          this.stroke(x,y,z,e.x+d*Math.cos(b),y-.12*f,e.z+d*Math.sin(b),.066*f,e.color,power);
        }
      }
    }
    this.legend(w,eye);
    m.visible=this.count>0;
    m.geometry.instanceCount=this.count;
    if(m.visible)for(const buffer of [this.start,this.end,this.ink]){
      buffer.clearUpdateRanges();buffer.addUpdateRange(0,this.count*4);buffer.needsUpdate=true;
    }
  }
  dispose(){
    this.wave.dispose();
    for(const nut of this.nuts){
      nut.removeFromParent();
      for(const child of nut.children)if(child instanceof T.Mesh){child.geometry.dispose();child.material.dispose();}
    }
    this.nuts.length=0;
    this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();}
}
