import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {KalimbaRig,holdKalimba} from './src/keeper/kalimba-rig.ts'
import {ValleyFoley} from './src/audio/valley-foley.ts'
import {keys} from './src/audio/kalimba-keys.ts'
import fs from 'node:fs'
import assert from 'node:assert/strict'
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:32,height:32,close(){}})
const loader=new GLTFLoader()
async function load(n){const b=fs.readFileSync('assets/models/thaw/'+n+'.glb');return loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')}
const rig=new KalimbaRig()
const events=[]
const ctx={state:'running',currentTime:0,createBuffer:(n,len)=>({getChannelData:()=>new Float32Array(len)}),createGain:()=>({gain:{},connect(){},disconnect(){}}),createBufferSource:()=>({playbackRate:{},connect:g=>g,disconnect(){},start(at){events.push([at,this.playbackRate.value]);this.onended()}})}
const sound=new ValleyFoley(ctx,{})
const board=(await load('kalimba')).scene
let count=0
for(const name of ['lofi','legend']){
 const g=await load(name),model=g.scene,mix=new T.AnimationMixer(model)
 mix.clipAction(g.animations.find(a=>a.name==='Call')).play()
 model.getObjectByName('Chest').add(board);board.scale.setScalar(.279)
 holdKalimba(board,1)
 assert(board.localToWorld(new T.Vector3(0,0,1)).sub(board.getWorldPosition(new T.Vector3())).normalize().dot(new T.Vector3(0,.85,-.53))>.94)
 for(const fps of [24,60,120])for(let tune=0;tune<5;tune++){
  const seen=new Set(),dt=1/fps
  for(let f=0;f<fps*3;f++){
   ctx.currentTime+=dt;mix.update(dt)
   const i=rig.update(true,dt,tune)
   if(i<0)continue
   sound.pluck(i,false);seen.add(i);count++
   const hz=keys[i][3]
   assert.equal(rig.active,undefined)
   assert.equal(rig.lit,undefined)
   const [when,rate]=events.at(-1);assert.equal(when,ctx.currentTime)
   assert(Math.abs(rate*523.25-hz)<.001)
  }
  assert.equal(rig.update(false,dt,tune),-1)
  if(tune===0)assert.equal(seen.size,7)
 }
}
assert.equal(events.length,count)
console.log({count,sounds:events.length})
