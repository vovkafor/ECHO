const {contextBridge,ipcRenderer} = require('electron')
const api = {}
for (const action of ['load','screenAccess','screenSettings','begin','end','video','save','store','codex','run','stop','capture','record','hide','quit','layout']) {
  api[action] = payload => ipcRenderer.invoke('local:'+action,payload)
}
api.subscribe = fn => {
  const handler = (_,event) => fn(event)
  ipcRenderer.on('local:event',handler)
  return () => ipcRenderer.off('local:event',handler)
}
contextBridge.exposeInMainWorld('assistant',api)
