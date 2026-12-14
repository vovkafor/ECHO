// Display only the two synthetic slides for the interactive macOS picker check.
import AppKit
import AVFoundation
let app=NSApplication.shared
app.setActivationPolicy(.regular)
let window=NSWindow(contentRect:NSRect(x:0,y:0,width:740,height:390),styleMask:[.titled,.closable],backing:.buffered,defer:false)
window.title="ECHO Test"
let label=NSTextField(labelWithString:"What is the capital of France?")
label.font = .systemFont(ofSize:38)
label.textColor = .white
label.frame=NSRect(x:40,y:145,width:680,height:74)
window.contentView?.addSubview(label)
window.backgroundColor=NSColor(srgbRed:0.08,green:0.2,blue:0.42,alpha:1)
window.center()
window.level = .floating
window.collectionBehavior = [.canJoinAllSpaces]
window.isReleasedWhenClosed=false
window.makeKeyAndOrderFront(nil)
print(window.windowNumber)
fflush(stdout)
let voice=try AVAudioPlayer(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
DispatchQueue.global().async {
    while let command=readLine() {
        DispatchQueue.main.async {
            if command=="play" {voice.play()}
            if command=="change" {
                label.stringValue="What is the capital of Italy?"
                window.backgroundColor=NSColor(srgbRed:0.6,green:0.18,blue:0.1,alpha:1)
            }
        }
    }
    DispatchQueue.main.async {app.terminate(nil)}
}
app.run()
