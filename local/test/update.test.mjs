import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {syncMain} from '../update.mjs'

test('only clean main fast-forwards and a failed build can retry the same commit',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'echo-git-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const origin=join(dir,'origin'),root=join(dir,'project')
  const git=(cwd,...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false',...args],{cwd,encoding:'utf8'}).trim()
  git(dir,'init','-q','-b','main',origin)
  function commit(text){
    writeFileSync(join(origin,'src'),text)
    git(origin,'add','src')
    git(origin,'commit','-qm',text)
    return git(origin,'rev-parse','HEAD')
  }
  const first=commit('one')
  git(dir,'clone','-q',origin,root)
  const check=()=>syncMain(root,first,origin)
  assert.equal(await check(),null)
  const next=commit('two')
  const file=join(root,'src')
  writeFileSync(file,'local')
  await assert.rejects(check,/dirty/)
  assert.equal(readFileSync(file,'utf8'),'local')
  writeFileSync(file,'one')
  assert.equal(await check(),next)
  assert.equal(readFileSync(file,'utf8'),'two')
  assert.equal(await check(),next)
  assert.equal(await syncMain(root,next,origin),null)
  git(root,'switch','-qc','other')
  await assert.rejects(check,/branch/)
})
