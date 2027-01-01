// Each patch of ground is both a warning and a hit test. Locked at the start of the gesture.
export const hues={
  roll:0xff9435, quills:0x92ee39, ram:0xf44a20, stomp:0xffce28,
  jump:0xff4994, clap:0x27f2b6, dive:0x428cff, feathers:0x9c57ff,
  bell:0xffbc31, choir:0x36eaff, wind:0xff326b, stitch:0xc16aff,
  spool:0xff734b, horns:0xff3c36, hooves:0x6ff5b1, sleigh:0x48afff
} as const;
export type Move=keyof typeof hues;
export const primary={Igelkott:'roll',Halmkalv:'ram',Vante:'jump',Skata:'dive'} as const;
export const alternate={Igelkott:'quills',Halmkalv:'stomp',Vante:'clap',Skata:'feathers'} as const;
export type Spot={x:number;z:number;radius:number};
export type Cast={move:Move;spots:Spot[];elapsed:number;duration:number;hit:boolean};
export function prepare(move:Move,p:{x:number;z:number},target:{x:number;z:number}):Cast{
  const spots:Spot[]=[];
  const angle=Math.atan2(target.x-p.x,target.z-p.z);
  function put(d:number,side:number,radius:number,turn=0){
    const s=Math.sin(angle+turn),c=Math.cos(angle+turn);
    spots.push({x:p.x+d*s+side*c,z:p.z+d*c-side*s,radius});
  }
  const gap=Math.min(5.5,Math.hypot(p.x-target.x,p.z-target.z));
  switch(move){
    case 'quills':put(0,0,2.12);break;
    case 'stomp':for(let i=1;i<=4;i++)put(i*1.18,0,.87);break;
    case 'clap':put(Math.min(2.6,gap),0,1.58);break;
    case 'feathers':for(let i=-1;i<=1;i++)put(gap,0,.83,i*.48);break;
    case 'choir':for(let i=-1;i<=1;i++)put(gap,2.48*i,1.08);break;
    case 'stitch':for(let i=0;i<4;i++)put(1.74,0,1.04,i*Math.PI/2);break;
    case 'hooves':put(0,0,2.56);break;
    default:throw Error('No ground pattern for '+move);
  }
  return {move,spots,elapsed:0,duration:(move==='choir'||move==='stitch'||move==='hooves') ? .94 : .72,hit:false};
}
