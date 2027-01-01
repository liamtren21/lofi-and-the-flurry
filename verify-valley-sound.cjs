const assert=require('node:assert/strict')
const {build}=require('esbuild')
async function run(){
const result=await build({stdin:{contents:"export {Ambience} from './src/audio/ambience.ts';export {ValleyFoley} from './src/audio/valley-foley.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',write:false,plugins:[{name:'stubs',setup(b){
 b.onResolve({filter:/props\.js|delivery\.js|lean-decode\.js|woodland-calls\.js/},a=>({path:a.path,namespace:'mock'}))
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const soundDoor=()=>null,HOMES=[],well={},loadLean=async()=>null,owlCall=()=>null;'}))
}}]})
const lib={exports:{}}
new Function('module',result.outputFiles[0].text)(lib)
const param=()=>({value:0,setTargetAtTime(v){assert(Number.isFinite(v));this.value=v},cancelScheduledValues(){}})
const node=()=>({context:ctx,connect:t=>t,disconnect(){},stop(){},start(){},gain:param(),pan:param(),frequency:param(),Q:param()})
const ctx={state:'running',currentTime:1,sampleRate:24000,createBuffer:(n,l)=>({getChannelData:()=>new Float32Array(l)}),createBufferSource:node,createGain:node,createStereoPanner:node,createBiquadFilter:node,createOscillator:node}
const a=new lib.exports.Ambience({audioListener:{context:ctx},globalAudioManager:{getBus:()=>({getInput:node})}})
a.start();a.setLevel(1)
const q={id:'pump',water:0,target:{x:0,z:33},bits:0,count:0,progress:0,cargo:-1,mystic:{legend:0},hazard:{contains:()=>false}}
const w={valley:q,keeper:{},teacup:{x:0,z:-43,launched:true},map:{streamInEarshot:()=>null},crew:{wicks:[]},squad:{rest:0}}
const check=(x,z,n)=>{a.setListener(x,z,1,0);a.update(.2,w,null,false,true);return a.sites.get(n).gain.gain.value}
assert.equal(check(0,33,'pump'),0);q.water=1
for(const [n,x,z] of [['pump',0,33],['well',-7,-14],['orchard',34,-41],['raft',0,-43],['ice',-2,-74]]){
 assert(check(x,z,n)>0);assert.equal(check(70,70,n),0)
}
assert.equal(check(-2,-74,'dam'),0);q.water=5;assert(check(-2,-74,'dam')>0)
check(-6,-74,'dam');assert(a.sites.get('dam').pan.pan.value>0)
check(2,-74,'dam');assert(a.sites.get('dam').pan.pan.value<0)
w.keeper.ringing=true;check(2,-74,'dam');assert.equal(a.output.gain.value,.49)
a.setSpeaking(true);check(2,-74,'dam');assert.equal(a.output.gain.value,.36)
a.dispose()
const f=new lib.exports.ValleyFoley(ctx,node()),log=[]
f.play=()=>{}
const update=()=>f.update(w,true,false,{winter:key=>log.push(key)})
q.water=0;update();q.water=1;q.id='net';update();update()
assert.deepEqual(log,['ratchet','water'])
const mini={state:'snuffed',lit:false}
w.crew.wicks.push(mini);update();update();mini.state='follow';mini.lit=true;update();update()
assert.deepEqual(log.slice(2),['puff','spring'])
q.id='wrap';update();q.progress=.4;update();assert.equal(log.at(-1),'rope')
console.log('6 zones, distance, stereo, restoration, ducking, pump, Mini rescue and rope passed')
}
run()

