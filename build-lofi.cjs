const {buildSync}=require('esbuild')
buildSync({alias:{'three/addons/utils/BufferGeometryUtils.js':'./node_modules/three/examples/jsm/utils/BufferGeometryUtils.js','three/addons/tsl/display/TRAANode.js':'./node_modules/three/examples/jsm/tsl/display/TRAANode.js','@gnsx/three':'three'},entryPoints:['src/.virtual-entry.ts'],format:'cjs',bundle:true,external:['three','@gnsx/genesys.js'],keepNames:true,tsconfigRaw:{compilerOptions:{experimentalDecorators:true,useDefineForClassFields:false}},outfile:'.dist/game.js',sourcemap:true,target:'es2022'})
buildSync({entryPoints:['scripts/genesys/dev/launcher.ts'],format:'esm',bundle:true,external:['@gnsx/genesys.js'],outfile:'launcher.js'})

// The local launcher resolves @project files below .dist, including GPU recovery assets.
buildSync({entryPoints:['src/render/valley-face.ts'],format:'esm',outfile:'face-preview.js'})
const fs=require('node:fs')
require('node:child_process').execFileSync(process.execPath,['spring-light.mjs'])
fs.cpSync('assets/models/thaw','.dist/assets/models/thaw',{recursive:true,filter:src=>!/(?:^|[\\/])(?:ocarina|flask|cap)\.glb$/.test(src)})
for(const sub of ['assets/models/keepsakes','assets/scenes','assets/lighting','assets/ui/fonts','assets/ui/candle','.genesys','assets/ui/valley','assets/audio'])fs.cpSync(sub,'.dist/'+sub,{recursive:true})
fs.copyFileSync('Candle-Crew.genesys-project','.dist/Candle-Crew.genesys-project')
require('node:child_process').execFileSync(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/genesys/dev/generate-manifest.ts'],{stdio:'inherit'})
