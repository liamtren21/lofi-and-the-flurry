import {PropModelKit as Kit,SURFACE as S,type XYZ} from './prop-model-kit.js';
import {hash2} from '../util/random.js';
import * as T from 'three';
const cedar='#ae6237',fir='#78432c',oak='#573328',brass='#ecae54',slate='#23535b',snow='#d6edf9';
const {cos,sin,PI}=Math;
const zero:XYZ=[0,0,0];

// Ridge, cedar rafters, overhanging snow and a recessed gable.
export function roof(k:Kit,w:number,h:number,rise:number,z:number,depth:number){
  const slope=Math.atan2(rise,w),length=Math.hypot(w,rise);
  for(const sign of [-1,1]){
    const tilt:XYZ=[0,0,-sign*slope];
    k.box([length+.14,.16,depth],[sign*w*.5,h+rise*.5,z],slate,tilt);
    k.box([length+.21,.25,depth+.13],[sign*w*.5,h+rise*.5+.17,z],snow,tilt,S.glaze);
    for(const dz of [-1,1]){
      k.box([length+.19,.169,.127],[sign*w*.5,h+rise*.5,z+dz*depth*.5],cedar,tilt);
    }
    for(let j=0;j<9;j++){
      const f=(j+.5)/9;
      k.oval([length*.147,.115+.043*sin(13*f),.164],[sign*w*f,h+rise*(1-f)+.18,z+depth*.5],snow,S.glaze,tilt);
    }
    for(let j=0;j<6;j++){
      const d=z+depth*(j/6-.42);
      k.oval([.19,.112,.24],[sign*w,h+.18,d],snow,S.glaze);
      const drop=.082+.182*hash2(j,sign,42);
      k.add(new T.ConeGeometry(.035,drop,6),'#aadcee',[sign*w,h-.04-drop*.5,d],[PI,0,0],[1,1,1],S.glaze);
    }
  }
  k.box([w*1.76,.17,.23],[0,h-.065,z+depth*.45],oak);
  for(let i=0;i<5;i++)k.box([w*(1.61-.32*i),rise*.17,.126],[0,h+rise*(.084+.16*i),z+depth*.453],i%2?fir:cedar);
  k.stud([.117,.117,.072],[0,h+rise*.41,z+depth*.47+.08],brass);
}

export function lodge(k:Kit,well:boolean){
  const x=well?1.3:1.44,z=well?0:-.97,h=well?3.16:3.04;
  roof(k,well?1.78:1.97,h,well?1.18:.76,z,well?1.77:1.57);
  for(const sign of [-1,1]){
    k.box([.23,.62,.25],[x*sign,h-.29,z],cedar);
    k.beam([sign*x,h-.61,z+.06],[sign*(x-.57),h,z+.46],.083,fir);
    k.beam([sign*x,h-.62,z-.08],[sign*x,h,z-.68],.07,oak);
    k.box([.31,.072,.33],[x*sign,h-.38,z],brass,zero,S.metal);
  }
  if(well){
    for(let i=0;i<9;i++)k.ring(.156,.025,[.05*(i-4),2.54,0],'#daab66',[0,PI/2,0],S.cloth);
    for(let i=0;i<18;i++){
      const a=i*PI/9;
      k.box([.5,.16,.42],[1.43*sin(a),.92,1.43*cos(a)],i%3?fir:cedar,[0,a,0]);
    }
    for(const x of [-.72,0,.72]){
      for(const h of [1.16,1.81])k.ring(.152,.033,[x,h,h>1.5?.685:.919],brass,[1.02,0,0]);
    }
  }else{
    for(let j=-6;j<=6;j++)k.box([.211,2.92,.134],[j*.22,1.42,-1.94],j%2?cedar:fir);
    for(const sign of [-1,1]){
      k.beam([0,.21,-1.82],[sign*1.32,2.73,-1.82],.079,oak);
      k.curve([[sign*1.44,.45,.16],[sign*1.44,.61,-.45],[sign*1.44,1.3,-.66]],.093,slate,S.metal);
    }
  }
}

export function nursery(k:Kit){
  for(let i=1;i<15;i++){
    const a=.8+i*(PI*2-1.6)/15,x=1.85*sin(a),z=1.85*cos(a);
    const h=.41+.51*hash2(i,8),lean=.13*sin(5*i);
    k.beam([x,0,z],[x+lean,h,z],.032,fir);
    for(let j=0;j<4;j++){
      const angle=i*2.35+j*2.4,t=.42+j*.158;
      const tip:XYZ=[x+lean*t+.19*cos(angle),h*t+.09,z+.19*sin(angle)];
      k.beam([x+lean*t,h*t,z],tip,.017,cedar);
      for(const side of [-1,1]){
        const u=angle+side*.68;
        k.oval([.083,.044,.136],[tip[0]+.058*cos(u),tip[1]+.049,tip[2]+.058*sin(u)],
          ['#589340','#91b73f','#397343','#8eaf50'][(i+j)%4],S.cloth,[-.42,PI/2-u,.23]);
      }
      if((j+i)%4===0)k.stud([.072,.079,.07],tip,'#e56a32',zero);
    }
  }
}

export function headworks(k:Kit){
  for(const side of [-1,1]){
    for(let row=0;row<9;row++){
      const y=.225+row*.47,split=.44+hash2(row,side)*.57;
      for(const [x,w] of [[split/2,split],[.77+split/2,1.54-split]]){
        k.box([w-.019,.45,.22+hash2(row,side,13)*.081],[side*(1.31+x),y,.706],
          ['#a78e74','#997963','#827568','#b3987e'][(row+(w>.7?1:0))%4],zero,S.stone);
      }
    }
    const x=side*2.76;
    k.box([.24,5.23,.3],[x,2.29,.84],fir);
    for(const y of [.39,1.7,3.74,4.39])k.box([.288,.113,.35],[x,y,.85],brass,zero,S.metal);
    k.beam([x,3.32,1],[side*2,4.28,1.45],.11,oak);
    for(const dx of [-.58,.58])k.box([.112,1.13,.116],[side*2.1+dx,4.98,1.43],cedar);
    k.box([1.39,.12,.16],[side*2.1,5.49,1.43],fir);
    k.box([1.39,.08,.17],[side*2.1,5.59,1.43],snow,zero,S.glaze);
    k.beam([side*2.1-.55,4.66,1.43],[side*2.1+.55,5.42,1.43],.046,cedar);
    k.beam([side*2.1+.55,4.66,1.43],[side*2.1-.55,5.42,1.43],.046,cedar);
  }
  k.box([6.04,.27,1.13],[0,4.39,1.061],fir);
  k.box([6.1,.112,1.16],[0,4.57,1.06],snow,zero,S.glaze);
  for(const x of [-1.19,1.19])k.box([.158,1.21,.15],[x,5.07,.72],oak);
  roof(k,1.63,5.69,.81,.66,1.83);
}

export function lantern(k:Kit,x:number,y:number,z:number){
  k.beam([x,y+.21,z],[x,y+.49,z],.021,brass,S.metal);
  k.add(new T.CylinderGeometry(.07,.178,.13,8),fir,[x,y+.195,z]);
  k.add(new T.CylinderGeometry(.144,.119,.066,8),brass,[x,y-.154,z],zero,[1,1,1],S.metal);
  for(const dx of [-.095,.095])for(const dz of [-.09,.09])
    k.beam([x+dx,y-.15,z+dz],[x+dx*1.16,y+.15,z+dz*1.16],.014,oak);
}

export function outlet(k:Kit){
  k.box([.42,1.84,.34],[0,.61,0],fir);
  k.box([.49,.14,.42],[0,1.51,0],cedar);
  k.oval([.29,.105,.23],[0,1.61,0],snow,S.glaze);
  k.box([.88,.098,.64],[0,.61,.36],cedar);
  for(const x of [-.26,.26])k.beam([x,.24,.12],[x,.56,.53],.056,fir);
  k.curve([[0,1.26,.13],[0,1.28,.43],[0,1.17,.47]],.055,brass,S.metal);
  k.ring(.13,.023,[0,1.396,.32],'#bb4330',zero);
  k.add(new T.CylinderGeometry(.145,.105,.212,24,1,true),'#e9dbbb',[0,.767,.47],zero,[1,1,1],S.glaze);
  k.ring(.146,.015,[0,.874,.47],slate);
  k.ring(.069,.016,[.144,.775,.47],slate,zero);
}

// Two pitched troughs follow the existing semicircular pot stands.
// The final lip overhangs a catch barrel. The other plants draw through short spiles.
export function flumes(k:Kit,wet:boolean){
  for(const sign of [-1,1]){
    const point=(t:number,r:number,y:number):XYZ=>{
      const a=2.13-1.21*t;
      return [sign*r*sin(a),.99-.29*t+y,r*cos(a)];
    };
    for(let i=0;i<14;i++){
      const t=(i+.5)/14,angle=2.13-1.21*t;
      const rot:XYZ=[.152,sign*(angle-PI/2),0];
      if(wet){
        k.box([.26,.036,.158],point(t,1.52,.069),'#53c4ca',rot,S.glaze);
      }else{
        k.box([.394,.072,.16],point(t,1.52,-.026),cedar,rot);
        for(const r of [1.356,1.684])k.box([.063,.172,.163],point(t,r,.056),fir,rot);
        if(i%3===0){
          k.box([.5,.056,.079],point(t,1.52,-.089),brass,rot,S.metal);
          k.beam(point(t,1.52,-.1),point(t,1.81,-.47),.041,cedar);
        }
      }
    }
    // Continue past the last curved plank to the centre of the open barrel.
    const lip:XYZ=[.178,sign*.354,0];
    if(wet)k.box([.226,.032,.415],[sign*1.269,.722,1.11],'#53c4ca',lip,S.glaze);
    else{
      k.box([.324,.065,.42],[sign*1.269,.634,1.11],cedar,lip);
      for(const edge of [-1,1])k.box([.05,.15,.42],[sign*(1.269+edge*.136),.705,1.11-edge*.05],fir,lip);
      const end=point(0,1.52,.35);
      k.curve([[sign*1.44,1.32,-.96],[sign*1.44,1.36,-.43],[sign*1.314,1.34,-.52],[end[0],1.23,-.695]],.086,slate,S.metal);
      k.ring(.094,.017,[end[0],1.23,-.695],brass);
      for(let j=1;j<=3;j++){
        const a=.8+j*(PI*2-1.6)/15,t=(2.13-a)/1.21;
        k.beam(point(t,1.67,.045),point(t,1.86,-.044),.03,brass,S.metal);
      }
    }
  }
}

// A shared family of brass pressure dials ties the five stations together.
export function stationDetails(k:Kit,id:string){
  if(id==='gate'){
    for(const sign of [-1,1]){
      const x=2.65*sign;
      for(const side of [-1,1]){
        const z=.303*side;
        for(let i=0;i<3;i++){
          const y=2.13+i*.39;
          k.box([.19,.19,.033],[x,y,z],i===1?brass:cedar,[0,0,PI/4],S.metal);
          k.stud([.046,.046,.035],[x,y,z+.021*side],'#f6dfae');
        }
        k.beam([x-.19,1.41,z],[x-.19,3.39,z],.017,brass,S.metal);
        k.beam([x+.19,1.41,z],[x+.19,3.39,z],.017,brass,S.metal);
      }
      for(let i=0;i<6;i++)k.box([.23,.093,.89],[sign*(.53+i*.46),4.75-i*.102,0],oak,[0,0,-sign*.215]);
    }
    return;
  }
  if(id==='spring'){
    for(let i=0;i<12;i++){
      const a=(i+.5)*PI/6;
      k.box([.168,.185,.05],[2.62*sin(a),.325,2.62*cos(a)],slate,[0,a,0],S.metal);
      k.stud([.054,.054,.054],[2.66*sin(a),.325,2.66*cos(a)],brass);
    }
    for(const y of [1.17,1.33,2.12,2.23,3.61])k.ring(.545,.026,[0,y,0],brass);
    for(let i=0;i<12;i++){
      const a=i*PI/6;
      k.box([.069,.54,.034],[.553*sin(a),1.78,.553*cos(a)],slate,[0,a,0],S.metal);
    }
  }
  if(id==='well'){
    for(const side of [-1,1]){
      for(let i=0;i<5;i++)k.ring(.166,.026,[side*1.3,1.73+i*.051,0],brass);
      k.beam([side*.87,.81,1.29],[side*.87,2.57,1.29],.048,oak);
      k.oval([.097,.082,.097],[side*.87,2.56,1.29],brass,S.metal);
    }
    for(let i=0;i<16;i++){
      const a=i*PI/8;
      k.box([.47,.16,.12],[1.48*sin(a),.23,1.48*cos(a)],fir,[0,a,0]);
    }
  }
  if(id==='dam'||id==='orchard'){
    const dam=id==='dam';
    for(const sign of [-1,1]){
      const x=sign*(dam?1.94:1.04),y=dam?3.31:2.1,z=dam?.9:-.64;
      k.beam([x,y,z-.84],[x,y,z],.08,fir);
      k.oval([.265,.265,.097],[x,y,z],'#f6dfae',S.glaze);
      k.ring(.246,.032,[x,y,z+.041],brass,zero);
      for(let i=-3;i<=3;i++){
        const a=i*.63;
        k.beam([x+.151*sin(a),y+.151*cos(a),z+.092],[x+.194*sin(a),y+.194*cos(a),z+.092],.011,i===0?slate:oak);
      }
      k.beam([x,y,z+.104],[x+sign*.073,y+.13,z+.104],.017,'#b13c28');
      k.stud([.039,.039,.026],[x,y,z+.123],brass);
    }
  }
}
