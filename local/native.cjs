const audio = require('./audio.node')
if (!audio.MicrophoneCapture || !audio.SystemAudioCapture ||
    Object.keys(audio).some(key => /gumroad|dodo|license|hardwareId/i.test(key)))
  throw Error('Expected audio build without licensing')
exports.loadNativeModule = () => audio
