import fs from 'node:fs'
import sharp from 'sharp'
import {NodeIO} from '@gltf-transform/core'
const io=new NodeIO(),root='assets/models/thaw/',to=root+'light/'
sharp.cache(false);sharp.concurrency(1)
fs.mkdirSync(to,{recursive:true})
const lookup={}
for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.glb')&&!['flask.glb','cap.glb','ocarina.glb'].includes(f))){
 lookup['@project/'+root+file]='@project/'+to+file
 if(fs.existsSync(to+file)&&fs.statSync(to+file).mtimeMs>fs.statSync(root+file).mtimeMs)continue
 const d=await io.read(root+file)
 for(const t of d.getRoot().listTextures()){
  const max=/^(lofi|legend|kalimba|school|workshop|awakening|falls)\./.test(file)?512:256
  t.setImage(await sharp(t.getImage()).resize(max,max,{fit:'inside',withoutEnlargement:true}).jpeg({quality:92}).toBuffer()).setMimeType('image/jpeg')
 }
 await io.write(to+file,d)
}
fs.writeFileSync('src/render/spring-light.ts','export const springLight:Record<string,string>='+JSON.stringify(lookup,null,1)+';\n')
console.log(Object.keys(lookup).length)
