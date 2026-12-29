import fs from 'node:fs'
import path from 'node:path'
import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import {homedir} from 'node:os'

const origin='https://github.com/vovkafor/ECHO.git'
const execute=promisify(execFile)
const run=async(cwd,file,...args)=>{
  const env={...process.env,PATH:'/opt/homebrew/bin:/usr/local/bin:'+homedir()+'/.cargo/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    GIT_TERMINAL_PROMPT:'0',npm_config_audit:'false',npm_config_fund:'false'}
  delete env.ELECTRON_RUN_AS_NODE
  return (await execute(file,args,{cwd,env,timeout:file==='git'?60000:900000,maxBuffer:8*1024*1024})).stdout.trim()
}

export async function syncMain(root,installed,remote=origin){
  const git=(...args)=>run(root,'git','-c','core.hooksPath=/dev/null',...args)
  if(await git('branch','--show-current')!=='main')throw Error('branch')
  if(await git('remote','get-url','origin')!==remote)throw Error('origin')
  if(await git('status','--porcelain'))throw Error('dirty')
  await git('fetch','--no-tags','origin','refs/heads/main:refs/remotes/origin/main')
  const target=await git('rev-parse','refs/remotes/origin/main')
  if(target===installed)return null
  await git('merge-base','--is-ancestor',installed,target)
  await git('merge-base','--is-ancestor','HEAD',target)
  await git('merge','--ff-only',target)
  return target
}

const resources='Contents/Resources/app'
const revision=app=>fs.readFileSync(path.join(app,resources,'revision'),'utf8').trim()
const verify=app=>execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app])
export async function stage(root,installed,target){
  const app=path.join(root,'ECHO.app'), local=path.join(root,'local')
  const output=path.join(root,'.echo/build'), next=path.join(output,'ECHO-darwin-arm64/ECHO.app')
  const changes=(await run(root,'git','diff','--name-only',installed,target)).split('\n')
  const changed=pattern=>changes.some(name=>pattern.test(name))
  const npm=(...args)=>run(local,'npm',...args)
  if(changed(/^local\/package(-lock)?\.json$/)||!fs.existsSync(path.join(local,'node_modules/.package-lock.json')))await npm('ci')
  await npm('test')
  if(changed(/^native-module\//))await npm('run','native')
  else {
    const dir=path.join(root,'native-module/target/release')
    fs.mkdirSync(dir,{recursive:true})
    fs.copyFileSync(path.join(app,resources,'audio.node'),path.join(dir,'libecho_audio.dylib'))
  }
  fs.rmSync(output,{recursive:true,force:true})
  fs.rmSync(path.join(local,'out'),{recursive:true,force:true})
  await run(local,'node','build.mjs')
  if(changed(/^local\/(package.*|cube.png)$/)){
    await run(local,'/usr/bin/env','ECHO_OUTPUT='+output,'node','package.mjs')
  }else{
    fs.mkdirSync(path.dirname(next),{recursive:true})
    await run(root,'/bin/cp','-R',app,next)
    fs.rmSync(path.join(next,resources),{recursive:true})
    await run(local,'/bin/cp','-R','out',path.join(next,resources))
    await run(root,'/usr/bin/codesign','--force','--deep','--sign','-',next)
  }
  if(revision(next)!==target||await run(root,'git','status','--porcelain'))throw Error('changed')
  verify(next)
  return next
}

export function startUpdates(app,active){
  const bundle=path.resolve(process.execPath,'../../..')
  const root=path.dirname(bundle)
  const enabled=()=>fs.existsSync(path.join(root,'.echo/auto'))&&fs.existsSync(path.join(root,'.git'))
  if(!app.isPackaged||path.basename(bundle)!=='ECHO.app'||!enabled())return
  const installed=revision(bundle)
  if(!/^[a-f0-9]{40}$/.test(installed))return
  if(!app.requestSingleInstanceLock()){app.quit();return}
  let busy=false,ready
  const status=value=>{
    try{fs.writeFileSync(path.join(root,'.echo/status'),new Date().toISOString()+' '+value+'\n')}catch{}
  }
  async function check(){
    if(!enabled()||busy||ready||active())return
    busy=true
    try{
      const target=await syncMain(root,installed)
      if(!target){status('current '+installed);return}
      status('building '+target)
      const next=await stage(root,installed,target)
      ready={next,target}
      status('ready '+target)
    }catch(e){status('deferred '+(e.code||e.message.split('\n')[0].slice(0,40)))}
    finally{busy=false}
  }
  void check()
  const timer=setInterval(check,15*60*1000)
  app.on('will-quit',()=>{
    clearInterval(timer)
    if(!ready||!enabled()||active())return
    try{
      verify(ready.next)
      if(revision(ready.next)!==ready.target)throw Error('revision')
      execFileSync(path.join(bundle,resources,'helper'),['swap',bundle,ready.next])
      status('installed '+ready.target)
    }catch{status('install failed')}
  })
}
