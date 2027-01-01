// One footprint drives the warning, its sound and the actual hit.
export const attacks={
 tug:{radius:3.4,color:0x73ffe3,label:'Rope pull',push:2.3},
 claw:{radius:2.2,color:0xff7989,label:'Claw sweep',push:3.1},
 splash:{radius:1.62,color:0x6accff,label:'Splash',push:2.6},
 left:{radius:2.68,color:0xffae52,label:'Left rake',push:1.24},
 right:{radius:2.68,color:0xff7d46,label:'Right rake',push:1.24},
 jet:{radius:1.57,color:0x61dfff,label:'Pressure jet',push:1.6},
 spin:{radius:3.4,color:0xdf98ff,label:'Spinning wheel',push:1.4}
} as const;
export type Hazard=keyof typeof attacks;
export const valleyBossSites={crab:{x:-6.9,z:-12.49},skimmer:{x:-3.34,z:-74.28}} as const;
export class ValleyHazard {
 name:Hazard='tug'; x=0;z=0;
 warning=0;flash=0;
 private cycle=-1;
 private fired=false;
 struck=false;
 get spec(){return attacks[this.name]}
 contains(p:{x:number,z:number}){return Math.hypot(this.x-p.x,this.z-p.z)<=this.spec.radius}
 reset(){this.cycle=-1;this.fired=false;this.struck=false;this.warning=this.flash=0}
 step(id:string,time:number,frozen:boolean,bits:number,k:{x:number,z:number}){
  const well=id==='knots';
  if((!well&&id!=='joint')||frozen){this.reset();return false}
  const period=well?4.8:3.6,hit=well?3.5:1.36,lead=well?.8:.88;
  const cycle=Math.floor(time/period),age=time-cycle*period;
  if(cycle!==this.cycle){
   this.reset();this.cycle=cycle;
   this.name=well?(['tug','claw','splash'] as const)[cycle%3]:
    bits?(['right','jet','spin'] as const)[cycle%3]:
    (['left','right','jet','spin'] as const)[cycle%4];
   const center=well?valleyBossSites.crab:valleyBossSites.skimmer;
   this.x=this.name==='left'?-4.97:this.name==='right'?-1.4:center.x;
   this.z=this.name==='left'||this.name==='right'?-74:center.z;
  }
  if(age<hit-lead)return false;
  if(age>=hit&&!this.warning&&!this.fired){this.fired=true;return false}
  if(this.fired&&!this.flash)return false;
  if(!this.warning&&!this.fired&&(this.name==='jet'||this.name==='splash')){
   const reach=Math.min(1,3.2/Math.max(.01,Math.hypot(k.x-this.x,k.z-this.z)));
   this.x+=(k.x-this.x)*reach;this.z+=(k.z-this.z)*reach;
  }
  this.warning=age<hit?Math.max(.01,(age-hit+lead)/lead):0;
  this.flash=age>=hit?Math.max(0,1-(age-hit)/.39):0;
  if(age<hit||this.fired)return false;
  this.fired=true;this.struck=true;
  return true;
 }
}
