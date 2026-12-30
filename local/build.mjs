import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import postcss from 'postcss'
import tailwind from 'tailwindcss'
import loadConfig from 'tailwindcss/loadConfig.js'

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Requires macOS arm64')
fs.mkdirSync('out',{recursive:true})
fs.rmSync('out/assets',{recursive:true,force:true})
fs.copyFileSync('../native-module/target/release/libecho_audio.dylib','out/audio.node')
const cache=path.join(os.tmpdir(),'echo-swift')
execFileSync('swiftc',['-O','-module-cache-path',cache,'helper.swift',
  ...['-sectcreate','__TEXT','__info_plist','helper-info.plist'].flatMap(flag=>['-Xlinker',flag]),
  '-o','out/helper'],{stdio:'inherit'})
// Use Node-API only. The recorder must live in the macOS application that owns
// the privacy grant and the AppKit event loop.
const include=process.env.NODE_INCLUDE || path.resolve(path.dirname(process.execPath),'../include/node')
if(!fs.existsSync(path.join(include,'node_api.h')))throw Error('Set NODE_INCLUDE to the directory containing node_api.h')
const object=path.join(cache,'echo-recording.o')
execFileSync('clang',['-O2','-I',include,'-c','recording.c','-o',object],{stdio:'inherit'})
execFileSync('swiftc',['-O','-D','ECHO_NODE','-emit-library','-module-cache-path',cache,
  'meeting.swift','recording.swift',object,'-Xlinker','-undefined','-Xlinker','dynamic_lookup',
  '-o','out/recording.node'],{stdio:'inherit'})
fs.rmSync('out/meeting',{force:true})
for (const file of ['index.html','preload.cjs','../LICENSE','../NOTICE.md']) fs.copyFileSync(file,path.join('out',path.basename(file)))
fs.mkdirSync('out/font',{recursive:true})
for (const font of fs.readdirSync('../src/font').filter(name=>name.endsWith('.otf')))
  fs.copyFileSync(path.join('../src/font',font),path.join('out/font',font))
const displayFont = 'node_modules/@fontsource-variable/unbounded'
fs.copyFileSync(displayFont+'/files/unbounded-latin-wght-normal.woff2','out/font/unbounded.woff2')
fs.copyFileSync(displayFont+'/LICENSE','out/font/Unbounded-LICENSE.txt')
const theme = loadConfig(path.resolve('../tailwind.config.js'))
theme.content = ['./*.jsx','../src/components/TopSearchPill.tsx','../src/components/ui/{TopPill,RollingTranscript}.tsx']
const styles = await postcss([tailwind(theme)]).process(fs.readFileSync('../src/index.css','utf8'),{from:'../src/index.css'})
fs.writeFileSync('out/style.css',styles.css + '\n' + fs.readFileSync('style.css','utf8'))
const revision=fs.existsSync('../.git')?execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim():'standalone'
fs.writeFileSync('out/revision',revision)
const {name,version,license} = JSON.parse(fs.readFileSync('package.json'))
fs.writeFileSync('out/package.json',JSON.stringify({name,productName:'ECHO',version,license,main:'main.cjs'}))
const main = await build({
  entryPoints:['main.mjs'], bundle:true, outfile:'out/main.cjs', platform:'node', format:'cjs',
  external:['electron','./audio.node','./recording.node'], metafile:true,
  plugins:[{name:'audio-only',setup(b){
    b.onResolve({filter:/^\.\/nativeModuleLoader$/},()=>({path:path.resolve('native.cjs')}))
  }}]
})
const ui = await build({entryPoints:['app.jsx'],bundle:true,minify:true,outfile:'out/app.js',metafile:true,
  nodePaths:[path.resolve('node_modules')],jsx:'automatic',loader:{'.png':'file'},assetNames:'assets/[name]-[hash]'})
for(const input of [...Object.keys(main.metafile.inputs),...Object.keys(ui.metafile.inputs)]) {
  if (/premium|trial|licens(e|ing)|billing|telemetry|quota|donation|updat(er|eModal)/i.test(input) && !input.includes('node_modules/'))
    throw Error('Unexpected dependency: ' + input)
}

const demo='../Practice/ECHO-Demo.mp4'
if(fs.existsSync(demo))fs.copyFileSync(demo,'out/demo.mp4')
else fs.rmSync('out/demo.mp4',{force:true})
