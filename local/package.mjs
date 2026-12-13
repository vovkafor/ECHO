import {packager} from '@electron/packager'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// Compile the supplied artwork into macOS icon resources.
const icons = 'artifacts/ECHO.iconset'
fs.mkdirSync(icons,{recursive:true})
for (const size of [16,32,128,256,512]) for (const scale of [1,2]) {
  const file = icons+'/icon_'+size+'x'+size+(scale===2?'@2x':'')+'.png'
  const pixels=String(size*scale)
  execFileSync('/usr/bin/sips',['-z',pixels,pixels,'cube.png','--out',file])
}
execFileSync('/usr/bin/iconutil',['-c','icns',icons,'-o','artifacts/ECHO.icns'])
const electronVersion = JSON.parse(fs.readFileSync('node_modules/electron/package.json')).version
const [folder] = await packager({
  name:'ECHO', appBundleId:'local.echo.m4', platform:'darwin', arch:'arm64',
  dir:'out', out:process.env.ECHO_OUTPUT || 'artifacts', overwrite:true, electronVersion, asar:false, prune:false,
  icon:'./artifacts/ECHO.icns',
  extendInfo:{
    NSMicrophoneUsageDescription:'Транскрипция микрофона на этом Mac.',
    NSAudioCaptureUsageDescription:'Распознавание звука приложений на этом Mac.',
    NSScreenCaptureUsageDescription:'Извлечение текста с экрана и системного звука.',
    NSSpeechRecognitionUsageDescription:'Преобразование речи в текст на этом Mac.'
  }
})
const app = path.join(folder,'ECHO.app')
execFileSync('codesign',['--force','--deep','--sign','-',app],{stdio:'inherit'})
execFileSync('codesign',['--verify','--deep','--strict',app],{stdio:'inherit'})
console.log(path.resolve(app))
