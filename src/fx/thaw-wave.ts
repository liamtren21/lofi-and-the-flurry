import * as T from 'three';
import type {NightWorld} from '../game/night-world.js';
import {legendSeconds} from '../game/valley-combat.js';

const pi=Math.PI,tau=2*pi,clamp=(x:number)=>Math.max(0,Math.min(1,x));
const ease=(x:number)=>clamp(x)**2*(3-2*clamp(x));
// Linear HDR accents survive the scene grade and the focus blur at ground level.
// Leave the floor translucent and reserve the brightest values for frost and gold.
const deep=new T.Color(0x268cf3),water=new T.Color(0x25cdff).multiplyScalar(1.55),
 jade=new T.Color(0x67ffef).multiplyScalar(1.85),
 ice=new T.Color(0xd9faff).multiplyScalar(3.6),sun=new T.Color(0xffce69).multiplyScalar(2.95);
const palette=[0xff7554,0x6cff9b,0x62bfff,0xffc142].map(c=>new T.Color(c));
const cap=8192;
type Flare=(x:number,y:number,z:number,size:number,color:number,angle:number,alpha:number)=>void;

// A single dynamic indexed mesh for translucent water, the painted edges and spray.
// Pairs are ordered from the shaded side towards the sunlit lip.
export class ThawWave {
 private pos=new T.BufferAttribute(new Float32Array(cap*3),3).setUsage(T.DynamicDrawUsage);
 private ink=new T.BufferAttribute(new Float32Array(cap*4),4).setUsage(T.DynamicDrawUsage);
 private faces=new T.BufferAttribute(new Uint16Array(cap*6),1).setUsage(T.DynamicDrawUsage);
 private geo=new T.BufferGeometry();
 private mat=new T.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,
   side:T.DoubleSide,toneMapped:false,fog:false,forceSinglePass:true});
 private mesh=new T.Mesh(this.geo,this.mat);
 private n=0;private count=0;
 private readonly reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 constructor(parent:T.Object3D,private flare:Flare){
  this.geo.setAttribute('position',this.pos);this.geo.setAttribute('color',this.ink);
  this.geo.setIndex(this.faces);this.geo.setDrawRange(0,0);
  this.mesh.name='Lofi · First frost';this.mesh.frustumCulled=false;this.mesh.visible=false;
  this.mesh.renderOrder=1;parent.add(this.mesh);
 }
 hide(){this.mesh.visible=false}
 dispose(){this.mesh.removeFromParent();this.geo.dispose();this.mat.dispose()}
 private vertex(x:number,y:number,z:number,c:T.Color,a:number){
  this.pos.setXYZ(this.n,x,y,z);this.ink.setXYZW(this.n++,c.r,c.g,c.b,a);
 }
 private join(stride:number){
  const n=this.n-1,p=n-stride,k=this.count,b=this.faces.array;
  b[k]=p-1;b[k+1]=p;b[k+2]=n;b[k+3]=p-1;b[k+4]=n;b[k+5]=n-1;
  this.count+=6;
 }
 update(w:NightWorld,eye:T.Vector3){
  this.hide();
  const m=w.valley?.mystic;
  if(!m||!m.legend&&!m.ready)return;
  this.n=this.count=0;
  const k=w.keeper,x=k.x,z=k.z,y=w.map.ground(x,z)+k.lift;
  const t=legendSeconds-m.legend,fade=ease(m.legend/.55);
  const yaw=Math.atan2(eye.x-x,eye.z-z),rx=Math.cos(yaw),rz=-Math.sin(yaw);
  const clock=this.reduced?0:t;
  for(const c of w.crew.wicks){
   if(!c.lit||Math.hypot(c.x-x,c.z-z)>18)continue;
   const a=c.role*1.57+clock*3+c.x*.32;
   this.flare(c.x+.24*Math.cos(a),w.map.ground(c.x,c.z)+c.lift+.22+.07*Math.sin(a*2),
    c.z+.24*Math.sin(a),.14,palette[c.role].getHex(),a,m.ready?.38:fade*.78);
  }
  if(m.ready)return;
  // Gather into the flask. The travelling tips leave broadening, curved washes.
  if(t<.72&&!this.reduced){
   for(let role=0;role<4;role++){
    const a=w.crew.wicks.find(c=>c.role===role&&c.lit),phi=role*pi/2+.6;
    const dx=a?a.x-x:2*Math.cos(phi),dz=a?a.z-z:2*Math.sin(phi);
    const r=Math.min(1,4/Math.max(.1,Math.hypot(dx,dz)));
    const h=w.map.ground(x+dx*r,z+dz*r)-y+.33+(a?.lift||0);
    const head=(t-.027*role)/.44;
    for(let j=0;j<=32;j++){
     const s=j/32,u=clamp(head-.42*(1-s)),v=ease(u),sw=Math.sin(pi*u);
     const nx=x+dx*r*(1-v)+Math.cos(phi+u*3.5)*sw*1.33;
     const nz=z+dz*r*(1-v)+Math.sin(phi+u*3.5)*sw*1.33;
     const ny=y+h*(1-v)+.65*v+sw*(.9+.16*role);
     const f=s*ease((1.42-head)*2.4)*ease(head*4);
     this.vertex(nx,ny-.17*f,nz,palette[role],0);
     this.vertex(nx,ny,nz,palette[role],f);if(j)this.join(3);
     this.vertex(nx,ny+.035*f,nz,ice,f);if(j)this.join(3);
     if(j===32&&head<1)this.flare(nx,ny,nz,.24,0xfffada,phi,f);
    }
   }
  }
  const pulse=ease((t-.35)/.19)*(1-ease((t-.56)/.52));
  if(!this.reduced&&pulse>0)this.flare(x,y+.72,z,1.1*pulse,0x79ecef,.6,.68*pulse);
  // Cryo: a single six-lobed frost print, a travelling pressure rim and delayed facets.
  // The stamp is world oriented. Each spoke samples the slope independently.
  if(!this.reduced&&t>.39&&t<2.32){
   const u=clamp((t-.39)/1.93),burst=1-(1-clamp(u*3.1))**4;
   const life=ease(u*13)*(1-ease((u-.62)/.38)),r=.24+2.44*burst+.24*u;
   const phase=.22+.28*burst+.11*u;
   const floor=(dx:number,dz:number)=>w.map.ground(x+dx,z+dz)+.09;
   for(let i=0;i<=144;i++){
    const a=i*tau/144+phase,c=Math.cos(a),s=Math.sin(a);
    const lobe=(.5+.5*Math.cos(6*(a-phase)))**.62;
    const d=r*(.87+.13*lobe),h=floor(c*d,s*d);
    const band=(k:number,color:T.Color,alpha:number)=>{
     this.vertex(x+c*d*k,k<.95?floor(c*d*k,s*d*k):h,z+s*d*k,color,life*alpha);
    };
    band(0,deep,.04);
    band(.27,deep,.23);if(i)this.join(10);
    band(.54,water,.34);if(i)this.join(10);
    band(.79,deep,.34);if(i)this.join(10);
    band(.914,water,.73);if(i)this.join(10);
    band(.974,jade,.9);if(i)this.join(10);
    band(.988,ice,1);if(i)this.join(10);
    band(1.009,ice,.98);if(i)this.join(10);
    band(1.035,water,.57);if(i)this.join(10);
    band(1.095,water,0);if(i)this.join(10);
   }
   for(let i=0;i<6;i++){
    const a=i*tau/6+phase,c=Math.cos(a),s=Math.sin(a);
    // Tapered frost veins with diffused borders. Local coordinates in units of radius.
    const vein=(b:number,l:number,e:number,m:number,width:number,color:T.Color)=>{
     const angle=Math.atan2(m-l,e-b)+a;
     for(let j=0;j<=6;j++){
      const q=j/6,p=r*(b+(e-b)*q),v=r*(l+(m-l)*q);
      const dx=c*p-s*v,dz=s*p+c*v,H=floor(dx,dz)+.016;
      const w0=r*width*(.19+.81*Math.sin(q*pi)**.53);
      for(let f=-2;f<=2;f++){
       const side=w0*(Math.abs(f)===2?f*1.95:f*.7);
       this.vertex(x+dx-Math.sin(angle)*side,H,z+dz+Math.cos(angle)*side,
        Math.abs(f)===2?water:color,Math.abs(f)===2?0:life*(f?.96:1));
       if(j&&f!==-2)this.join(5);
      }
     }
    };
    vein(.16,0,1,0,.024,ice);
    for(const sign of [-1,1]){
     vein(.58,0,.775,.154*sign,.017,ice);
     vein(.31,0,.45,.26*sign,.014,ice);
     vein(.45,.26*sign,.57,0,.012,sun);
    }
    const hx=x+r*c,hz=z+r*s;
    this.flare(hx,floor(r*c,r*s)+.045,hz,.32,0xffebac,a,life);
   }
   // Radial slabs push out of the print. Keep the front row low.
   for(let i=0;i<18;i++){
    const a=phase+tau*i/18,c=Math.cos(a),s=Math.sin(a),main=i%3===0;
    const p=clamp((t-.51-.14*Math.sin(i*13)**2)/1.66);
    const hot=ease(p*8)*(1-ease((p-.64)/.36));
    if(hot<.002)continue;
    const d=r*(main?.85:.77)+.18*p,H=floor(c*d,s*d)-.12;
    const away=clamp(.5+.5*(rz*c-rx*s));
    const height=(main?1.22:.48)*(.45+away*1.24)*hot;
    const width=(main?.185:.105)*hot;
    const corner=(l:number,b:number,f:number,color:T.Color,alpha:number)=>{
     const depth=d+width*b+.38*height*f;
     this.vertex(x+depth*c-width*s*l,H+height*f,z+depth*s+width*c*l,color,hot*alpha);
    };
    for(let j=0;j<=5;j++){
     const b=Math.sin(j*tau/5),l=Math.cos(j*tau/5);
     corner(l,b,0,water,.62);
     corner(l*.84,b*.84,.59+.09*l,b<-.3?jade:b>.3?water:ice,.88);if(j)this.join(3);
     corner(.18,0,1,ice,1);if(j)this.join(3);
    }
    if(main)this.flare(x+(d+.38*height)*c,H+height,z+(d+.38*height)*s,.23,0xceffff,a,hot);
   }
  }
  // Broad low wash on the snow. One advancing edge dissolves into the sustained current.
  for(let layer=0;layer<3;layer++){
   const wave=layer===0;
   if(wave&&(this.reduced||t<.48||t>1.29))continue;
   const u=clamp((t-.48)/.81),f=wave?Math.sin(u*pi)**.72:fade*(this.reduced?.58:ease((t-.16)*3));
   const radius=wave?.33+3.88*(1-(1-u)**3):.74+.08*Math.sin(clock*2);
   for(let j=0;j<=96;j++){
    const s=j/96,angle=wave?s*tau:layer*pi+clock*2.2+s*2.62;
    const noise=(wave?1:.16)*(Math.sin(angle*5-clock*3)+.6*Math.sin(angle*11+clock*4)+.31*Math.sin(angle*27));
    const d=radius+noise*(wave?.075:.024),cx=Math.cos(angle),cz=Math.sin(angle);
    const opacity=f*(wave?clamp(.34+.29*Math.sin(angle*3+clock*4)+.19*noise):Math.sin(pi*s)**.65);
    const ground=w.map.ground(x+d*cx,z+d*cz)+.085;
    const strip=(offset:number,c:T.Color,alpha:number)=>{
     const r=d+offset*(wave?1:.26);
     this.vertex(x+r*cx,ground+(wave?0:.075+.06*Math.sin(2*angle-clock)),z+r*cz,c,alpha*opacity);
    };
    strip(-Math.min(.67,d),deep,0);
    strip(-.27,water,.74);if(j)this.join(6);
    strip(-.08,jade,.96);if(j)this.join(6);
    strip(-.04,ice,.97);if(j)this.join(6);
    strip(.008+.015*noise,ice,.87);if(j)this.join(6);
    strip(.18,water,0);if(j)this.join(6);
   }
  }
  if(!this.reduced&&t>.45&&t<2.25){
   for(let i=0;i<56;i++){
    const a=i*2.39996,u=clamp((t-.45-.34*Math.sin(17*i)**2)/(1.04+.39*Math.cos(i*7)**2));
    const f=Math.sin(pi*u),d=.44+(1.8+1.2*Math.sin(i*34)**2)*u;
    const nx=x+d*Math.cos(a),nz=z+d*Math.sin(a),ny=y+.25+4*u*(1-u)*(.84+2.37*Math.cos(i*11)**2);
    if(i%6===0){this.flare(nx,ny,nz,.19*f,0xffdc88,a+t,f);continue}
    const size=(.018+.035*Math.sin(i*37)**2)*f;
    for(let j=0;j<=7;j++){
     const q=j/7,h=size*(q-.4)*2.7,r=size*Math.sin(pi*q)**.6*(1.24-q*.62);
     this.vertex(nx-rx*r,ny+h,nz-rz*r,j<3?water:jade,f);
     this.vertex(nx+rx*r,ny+h,nz+rz*r,ice,f);
     if(j)this.join(2);
    }
   }
  }
  this.geo.setDrawRange(0,this.count);this.mesh.visible=this.count>0;
  for(const attr of [this.pos,this.ink,this.faces]){
   attr.clearUpdateRanges();attr.addUpdateRange(0,attr===this.faces?this.count:this.n*attr.itemSize);attr.needsUpdate=true;
  }
 }
}
