// Dimensions in bind-space metres. One cycle is two steps.
const tau=Math.PI*2, limit=(x,a,b)=>Math.max(a,Math.min(b,x))
export function gaitSpec(leg,mode,pace=0){
 const run=limit(pace,0,1),carry=mode==='carry',mini=mode==='mini'
 const stance=.58-run*(mini?.39:.34)
 const reach=leg*(carry?.34:.4)
 return {stance,stride:2*reach/stance,lean:(carry?.105:.048)+.105*run,
  elbowDelay:.048,wristDelay:.088,arm:carry?.14:(mini?.30:.235)+.17*run,run}
}
// Hip yaw shifts the socket fore/aft. Remove that shift from the ankle target
// before solving the two-link chain. Knee flexion stays on the forward branch.
export function gaitFrame(u,g,thigh,shin,width,rot){
 const leg=thigh+shin,v=u*tau,wave=Math.sin(v),sway=Math.cos(v)
 const yaw=-.082*wave,tilt=.022*sway,twist=.154*wave
 const h=leg*(.802+.049*wave*wave+.055*g.run)
 rot.Hips=[0,yaw,0]
 rot.Chest=[g.lean,twist,tilt]
 rot.Head=[-g.lean*.86,-(yaw+twist)*.94,-tilt*.86]
 for(const side of [1,-1]){
  const key=side===1?'L':'R',t=(u+(side===1?.25:.75))%1-.5
  const half=g.stance*.5,support=Math.abs(t)<=half
  const f=support?0:(t+(t<0?1:0)-half)/(1-g.stance)
  const lift=Math.sin(Math.PI*f)**2
  const reach=g.stride*half
  // Ease out of contact with the exact ground velocity, then recover from the hip.
  const d=Math.min(f,1-f), ease=Math.min(.085,g.stance*.12)
  const drift=g.stride*(1-g.stance)*d*Math.max(0,1-d/ease)**2
  const z=support?-g.stride*t:-(reach+.23*leg*g.run*lift)*Math.cos(Math.PI*f)+Math.sign(f-.5)*drift
  const y=h-leg*(.16+.095*g.run)*lift
  const dz=z+side*width*Math.sin(yaw)
  const knee=Math.acos(limit((y*y+dz*dz-thigh*thigh-shin*shin)/(2*thigh*shin),-.72,.998))
  const a=-Math.atan2(dz,y)-Math.atan2(shin*Math.sin(knee),thigh+shin*Math.cos(knee))
  const recover=lift*lift
  const hip=limit(a+recover*(-.09-.10*g.run),-1.4,.71)
  const bend=limit(knee+.14*recover,.03,2.12)
  rot['Thigh'+key]=[hip,-yaw,0]
  rot['Shin'+key]=[bend,0,0]
  rot['Foot'+key]=[limit(-hip-bend+.09*lift,-1.13,.65),0,0]
  rot['Arm'+key]=[side*g.arm*sway,0,side*.055]
  rot['Fore'+key]=[limit(-.23-.32*g.run+.15*side*Math.cos(v-tau*g.elbowDelay),-1.42,-.035),0,0]
  rot['Hand'+key]=[side*.098*Math.cos(v-tau*g.wristDelay),0,.042*Math.sin(v-tau*g.wristDelay)]
 }
 return h-leg
}

// Fix cadence separately from velocity. For fast small characters, shorten
// contact and add a flight phase instead of overstretching either segment.
export function movingGait(leg,mode,speed,rate=1){
 const mini=mode==='mini',carry=mode==='carry'
 const run=limit((speed/leg-2)/14,0,1)
 const g=gaitSpec(leg,mode,run)
 const hz=(mini?1.9+1.39*run:carry?1.18+.98*run:1.15+1.29*run)*rate
 const span=g.stride*g.stance/(1+.93*run)
 g.stride=Math.max(g.stride,speed/hz)
 g.stance=span/g.stride
 g.hz=speed/g.stride
 return g
}
