import type { Doll } from '../render/kottar-rig.js';
import { smoothstep } from '../util/math.js';

// The source walk plants at quarter and three-quarter phase. Anchor it to distance
// so the boot contacts, tracks and sounds keep the same rhythm at any speed.
export function stridePose(b:Doll,dt:number,step:number,amount:number){
  const phase=(step*.5)%1, sweep=Math.sin(phase*2*Math.PI)*amount;
  b.pose('Walk',dt,phase,1,.095);
  b.accent('ThighL',-.29*sweep);
  b.accent('ThighR', .29*sweep);
  b.accent('FootL', .255*sweep);
  b.accent('FootR',-.255*sweep);
  b.accent('Hips',0,-.076*sweep);
  b.accent('Chest',0,.105*sweep);
  b.accent('Head',0,-.029*sweep);
  // Sole clearance for the extended walk, twice per cycle.
  b.model.position.y=.002+.018*Math.cos(phase*4*Math.PI+.30)-.009*sweep*sweep;
}

// Vertical clearance sampled from the skinned boots and coat of Britta V10
// every 5% of the fall. Interpolate instead of skinning the mesh on the CPU.
const clearanceMM=[0,15,31,32,43,36,36,37,30,23,22,29,34,36,39,40,30,17,2,0,0];
function clearance(t:number){
  const frame=Math.min(1,Math.max(0,t))*(clearanceMM.length-1);
  const i=Math.min(Math.floor(frame),clearanceMM.length-2);
  return (clearanceMM[i]+(frame-i)*(clearanceMM[i+1]-clearanceMM[i]))*.001;
}

// Times are fractions of the existing knockdown window. The first boot slips,
// hips hit the snow, then the chest recoils and the tucked leg pushes up.
export function fallPose(b:Doll,dt:number,t:number,side:number){
  b.pose('Idle',dt,0,1,.055);
  const recoil=smoothstep(0,.095,t)*(1-smoothstep(.095,.29,t));
  const seat=smoothstep(.048,.313,t)*(1-smoothstep(.63,.96,t));
  const impact=smoothstep(.255,.325,t)*(1-smoothstep(.325,.46,t));
  const lean=smoothstep(.08,.365,t)*(1-smoothstep(.46,.77,t));
  const push=smoothstep(.48,.718,t)*(1-smoothstep(.718,.97,t));
  const gather=smoothstep(.47,.69,t)*(1-smoothstep(.69,.905,t));
  const swing=smoothstep(.015,.235,t)*(1-smoothstep(.34,.61,t));
  const lag=smoothstep(.145,.375,t)*(1-smoothstep(.38,.57,t));
  const hip=-.27*seat+.06*push;
  b.model.position.set(.043*side*seat,-.112*seat-.012*impact-.011*recoil+clearance(t),-.062*seat);
  b.accent('Hips',hip,.13*side*seat,-.055*side*lean);
  b.accent('Spine',-.32*lean-.21*recoil+.34*push,0,-.085*side*lean);
  b.accent('Chest',-.18*lean+.14*push,.075*side*push);
  b.accent('Neck',.17*lean-.09*recoil);
  b.accent('Head',.29*lag+.13*impact-.17*push,0,.095*side*lag);
  b.accent('Pom',.27*lag-.23*push);
  b.accent('BraidL',.32*lag-.25*push);
  b.accent('BraidR',.34*lag-.23*push);
  for(const sign of [1,-1]){
    const suffix=sign===1?'L':'R', lead=sign===side;
    const thigh=-1.37*seat-(lead ? .46:-.08)*swing-.28*gather;
    const shin=1.02*gather+(lead ? .09:.30)*seat+.31*recoil;
    b.accent('Thigh'+suffix,thigh-hip,0,sign*(.11*seat+.07*swing));
    b.accent('Shin'+suffix,shin);
    b.accent('Foot'+suffix,.28*seat-.12*recoil);
    // Local shoulder axes mirror across Britta's coat. Keep one mitten on the globe.
    if(lead)b.accent('Clavicle'+suffix,0,sign*(.45*swing+.18*seat),sign*(1.48*lean+.53*push));
  }
  b.expression(t,0,0,0,recoil,.98*smoothstep(.2,.29,t)*(1-smoothstep(.41,.61,t)));
}
