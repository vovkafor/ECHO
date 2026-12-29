import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {desktopCapturer, nativeImage, screen, clipboard, dialog, systemPreferences} from 'electron'
import {MicrophoneCapture} from '../electron/audio/MicrophoneCapture'
import {SystemAudioCapture} from '../electron/audio/SystemAudioCapture'

const helper = path.join(__dirname,'helper')
const exec = promisify(execFile)

export async function capture(source, win) {
  let text
  if (source === 'photo') {
    const {filePaths:[file]} = await dialog.showOpenDialog(win, {
      properties:['openFile'],filters:[{name:'Изображение',extensions:['jpg','jpeg','png','webp']}]
    })
    if (!file) return ''
    return encode(nativeImage.createFromPath(file))
  }
  if (source?.pdf instanceof Uint8Array) {
    const bytes=Buffer.from(source.pdf.buffer,source.pdf.byteOffset,source.pdf.byteLength)
    if(bytes.length>20*1024*1024||bytes.toString('latin1',0,5)!=='%PDF-')throw Error('Invalid PDF')
    const request=exec(helper,['pdf'],{timeout:30000})
    request.child.stdin.on('error',()=>{})
    request.child.stdin.end(bytes)
    text=(await request).stdout
  } else if (source === 'clipboard') text = clipboard.readText()
  else if (source === 'file') {
    const {filePaths:[file]} = await dialog.showOpenDialog(win, {
      properties:['openFile'], filters:[{name:'Документ', extensions:['pdf','docx','txt','md','rtf']}]
    })
    if (!file) return ''
    const ext = path.extname(file).toLowerCase()
    if (ext === '.pdf') text = (await exec(helper,['pdf',file])).stdout
    else if (['.docx','.rtf'].includes(ext)) text = (await exec('/usr/bin/textutil',['-convert','txt','-stdout',file])).stdout
    else text = await readFile(file,'utf8')
  } else if (source === 'screen' || source === 'snapshot') {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const {width,height} = display.size
    const factor = Math.min(display.scaleFactor, 3840 / width)
    win.hide()
    try {
      await new Promise(resolve => setTimeout(resolve,300))
      const sources = await desktopCapturer.getSources({types:['screen'],thumbnailSize:{
        width:Math.round(width*factor),height:Math.round(height*factor)
      }})
      const image = sources.find(s=>s.display_id === String(display.id))?.thumbnail
      if (!image || image.isEmpty()) throw Error('Проверьте разрешение на запись экрана')
      if (source === 'snapshot') return encode(image)
      const request = exec(helper,['ocr'],{timeout:90000})
      request.child.stdin.on('error',()=>{})
      request.child.stdin.end(image.toPNG())
      text = (await request).stdout
    } finally { if (!win.isDestroyed()) win.show() }
  }
  if (!text?.trim()) throw Error('Текст не найден. Проверьте источник и разрешения macOS.')
  return text.trim()
}

// Re-encode in memory. Keep original files and EXIF outside the model request.
function encode(image) {
  if(image.isEmpty()) throw Error('Не удалось прочитать изображение')
  const {width,height}=image.getSize()
  const max=Math.max(width,height)
  const resized=max>1080 ? image.resize(width>height?{width:1080}:{height:1080}) : image
  return resized.toJPEG(88).toString('base64')
}

let current
export async function stopAudio() {
  if (!current) return
  const {input,child} = current
  current = undefined
  child.stdin.end()
  await input.destroy()
}

export async function record(source, locale, send) {
  if (!source) return stopAudio()
  if (current) throw Error('Остановите текущую запись')
  if (source === 'mic' && !await systemPreferences.askForMediaAccess('microphone'))
    throw Error('Разрешите использование микрофона в настройках macOS')
  const input = source === 'mic' ? new MicrophoneCapture() : new SystemAudioCapture()
  const child = spawn(helper,['speech',locale])
  current = {input,child}
  const id = child.pid
  let buffer = '', error = '', received = false
  const failed = e => {
    if (current?.child === child) {
      send({audioError:e.message})
      void stopAudio()
    }
  }
  child.stderr.on('data',data=>error += data)
  child.stdout.setEncoding('utf8')
  child.stdout.on('data',chunk=>{
    const lines = (buffer+chunk).split('\n')
    buffer = lines.pop()
    if (lines.length) send({speech:lines.at(-1),id,source})
  })
  child.on('error',failed)
  child.stdin.on('error',()=>{})
  child.on('close',(code,signal)=>{
    if (signal) error = 'Распознавание остановлено macOS (' + signal + '). Проверьте доступ к распознаванию речи.'
    if (current?.child !== child) {
      if ((code || signal) && error) send({notice:error})
      return
    }
    if (code || signal) failed(Error(error || 'Проверьте разрешение на распознавание речи'))
    else {
      send({audioEnded:true})
      void stopAudio()
    }
  })
  input.on('error',failed)
  input.on('data',chunk=>{
    received = true
    if (child.stdin.writable) child.stdin.write(chunk)
  })
  input.start()
  setTimeout(()=>{
    if (!received && current?.child === child)
      send({notice:'Аудиоданные не поступают. Проверьте источник и разрешения macOS.'})
  },12000).unref()
}
