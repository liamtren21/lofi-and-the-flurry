const assert=require('node:assert/strict')
require('esbuild').build({entryPoints:['src/audio/space-track.ts'],bundle:true,platform:'node',write:false,plugins:[{name:'test',setup(b){
 b.onResolve({filter:/^@gnsx/},()=>({path:'test',namespace:'local'}))
 b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const resolveAssetPathsInText=async p=>p'}))
}}]}).then(async res=>{
 const lib={exports:{}}
 new Function('module',res.outputFiles[0].text)(lib)
 const notes=[[.04,0],[.38,4],[.79,2]]
 global.fetch=async()=>({ok:true,json:async()=>({notes,loopStart:.57,loopEnd:1.67}),arrayBuffer:async()=>new ArrayBuffer(0)})
 let started=0,stopped=0
 const ctx={currentTime:0,state:'running',decodeAudioData:async()=>({duration:2}),
 createGain:()=>({context:ctx,gain:{setTargetAtTime(){},cancelScheduledValues(){}},connect:n=>n,disconnect(){}}),
 createBufferSource:()=>({connect:n=>n,start(t,offset){assert.equal(offset,.57);assert.equal(this.loopEnd,1.67);assert.equal(this.loopStart,.57);started++},stop(){stopped++}})}
 const track=new lib.exports.SpaceTrack({audioListener:{context:ctx},globalAudioManager:{getBus:()=>({getInput:()=>ctx.createGain()})}})
 await new Promise(r=>setImmediate(r))
 for(const fps of [24,60,120]){
  const hits=[]
  for(let i=0;i<fps*3.4;i++){
   ctx.currentTime=i/fps
   const c=track.update(true,false)
   if(c.hit)hits.push(c.key)
  }
  assert.deepEqual(hits,[0,4,2,0,4,2,0,4,2])
  track.update(false,false)
 }
 assert.equal(started,3);assert.equal(stopped,3)
 track.dispose()
 console.log('Space track mock timing, loop and stop passed')
})
