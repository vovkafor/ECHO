// A native, self-contained test. Never enumerate or record the user's desktop.
import Speech
import AppKit
import AVFoundation
import ScreenCaptureKit

@main struct MovieTest {
    @MainActor static func main() async throws {
        guard #available(macOS 15.0,*) else {exit(2)}
        NSApplication.shared.setActivationPolicy(.accessory)
        let window = NSWindow(contentRect:NSRect(x:0,y:0,width:720,height:280),styleMask:[.titled],backing:.buffered,defer:false)
        window.title="ECHO · Synthetic video test"
        let label=NSTextField(labelWithString:"What is the capital of France?")
        label.frame=NSRect(x:22,y:110,width:680,height:60)
        label.font = .systemFont(ofSize:36)
        window.contentView?.addSubview(label)
        window.backgroundColor = .windowBackgroundColor
        window.center()
        window.makeKeyAndOrderFront(nil)
        try await Task.sleep(nanoseconds:750_000_000)
        stdoutEvent(["type":"window"])
        let available = try await SCShareableContent.currentProcess
        guard let own=available.windows.first(where:{Int($0.windowID)==window.windowNumber}) else {exit(3)}
        stdoutEvent(["type":"selected"])
        let filter = SCContentFilter(desktopIndependentWindow:own)
        let dir=CommandLine.arguments[1]
        let devices=CommandLine.arguments.contains("--devices")
        var mic=false
        if devices {
            mic = await AVCaptureDevice.requestAccess(for:.audio)
            _ = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization {continuation.resume(returning:$0)}
            }
        }
        let voice=try AVAudioPlayer(contentsOf:URL(fileURLWithPath:dir+"/en.aiff"))
        let meeting=Meeting()
        let capture=Task {try await meeting.run(["test",dir+"/test.mp4","en-US",mic ? "mic":"off","0"],testWindow:filter)}
        try await Task.sleep(nanoseconds:2_500_000_000)
        voice.numberOfLoops=1
        stdoutEvent(["type":"playing","state":voice.play()])
        try await Task.sleep(nanoseconds:3_000_000_000)
        label.stringValue="What is the capital of Italy?"
        try await capture.value
        voice.stop()
        let movie=AVURLAsset(url:URL(fileURLWithPath:dir+"/test.mp4"))
        let seconds=try await movie.load(.duration).seconds
        let video=try await movie.loadTracks(withMediaType:.video)
        let audio=try await movie.loadTracks(withMediaType:.audio)
        stdoutEvent(["type":"movie","duration":seconds,"video":video.count,"audio":audio.count])
    }
}
