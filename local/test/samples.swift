// Run the production recognition channel with a synthetic audio file, no live audio.
import Foundation
import AVFoundation
import Speech

@main struct Samples {
    static func main() async throws {
        let permission = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization {continuation.resume(returning:$0)}
        }
        guard permission == .authorized else {stdoutEvent(["type":"warning","code":"speech"]);exit(2)}
        for (index,locale) in ["en-US","ru-RU"].enumerated() {
            guard let channel = Channel("system",locale) else {continue}
            let file = try AVAudioFile(forReading:URL(fileURLWithPath:CommandLine.arguments[index+1]))
            let buffer = AVAudioPCMBuffer(pcmFormat:file.processingFormat,frameCapacity:4096)!
            while file.framePosition<file.length {
                try file.read(into:buffer)
                channel.feed(buffer)
                try await Task.sleep(nanoseconds:100_000_000)
            }
            channel.finish()
            await Channel.drain()
        }
    }
}
