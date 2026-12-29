// swiftc -parse-as-library meeting.swift test/speech-gate.swift -o <test binary>
import Foundation
import AVFoundation

@main struct GateCheck {
    static func main() throws {
        var gate = SpeechGate()
        let silence = [Float](repeating:0,count:320)
        var click = silence
        click[50] = 0.9
        precondition(!click.withUnsafeBufferPointer { gate.active($0) })
        let quiet = (0..<320).map { Float(sin(Double($0)*0.11))*0.002 }
        precondition(quiet.withUnsafeBufferPointer { gate.active($0) })
        precondition(SpeechGate.level(quiet).max()! > 0.02)
        precondition(SpeechGate.level(click) == click)
        let noise = (0..<320).map { Float(($0*529)%101-50)/4000 }
        for _ in 0..<20 { _ = noise.withUnsafeBufferPointer { gate.active($0) } }
        precondition(!noise.withUnsafeBufferPointer { gate.active($0) })
        precondition(quiet.map{$0*30}.withUnsafeBufferPointer { gate.active($0) })
        precondition(!silence.withUnsafeBufferPointer { gate.active($0) })
        print("Speech gate OK")
        // Optional offline diagnostic for 16 kHz mono files. No live devices.
        for file in CommandLine.arguments.dropFirst() {
            let url = URL(fileURLWithPath:file)
            let input = try AVAudioFile(forReading:url)
            let format = input.processingFormat
            precondition(format.sampleRate == 16000 && format.channelCount == 1)
            let destination = URL(fileURLWithPath:url.lastPathComponent)
            guard !FileManager.default.fileExists(atPath:destination.path) else { throw CocoaError(.fileWriteFileExists) }
            let output = try AVAudioFile(forWriting:destination,settings:input.fileFormat.settings)
            var gate = SpeechGate(), audio = [Float](), lead = [Float](), pause = 0, count = 0
            let buffer = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:320)!
            func flush() throws {
                guard audio.count-pause > 3200 else {return}
                let samples = SpeechGate.level(audio) + [Float](repeating:0,count:16000)
                let data = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:UInt32(samples.count))!
                data.frameLength = data.frameCapacity
                data.floatChannelData![0].update(from:samples,count:samples.count)
                try output.write(from:data)
                count += 1
            }
            while input.framePosition < input.length {
                try input.read(into:buffer)
                let samples = UnsafeBufferPointer(start:buffer.floatChannelData![0],count:Int(buffer.frameLength))
                let active = gate.active(samples)
                if audio.isEmpty && !active {
                    lead = Array((lead + samples).suffix(3200))
                    continue
                }
                if audio.isEmpty {audio = lead; lead = []}
                audio.append(contentsOf:samples)
                pause = active ? 0 : pause+samples.count
                if pause >= 11000 || audio.count >= 240000 {try flush();audio=[];pause=0}
            }
            try flush()
            print(url.lastPathComponent,count)
        }
    }
}
