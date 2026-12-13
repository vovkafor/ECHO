import AppKit
import Foundation
@preconcurrency import ScreenCaptureKit
import Speech
import Vision
import CoreImage
import AVFoundation

let outputLock = NSLock()
func emit(_ data: [String:Any]) {
    outputLock.lock()
    defer { outputLock.unlock() }
    if let bytes = try? JSONSerialization.data(withJSONObject:data) {
        FileHandle.standardOutput.write(bytes + Data([10]))
    }
}

// Apple Speech can interrupt one recognition task when another channel starts.
// Segment independently, then transcribe complete utterances in a single queue.
final class Channel: @unchecked Sendable {
    static let jobs = DispatchQueue(label:"echo.dictation",qos:.userInitiated)
    static let pending = DispatchGroup()
    let name:String
    let recognizer:SFSpeechRecognizer
    private let mono=AVAudioFormat(standardFormatWithSampleRate:16000,channels:1)!
    private var converter:AVAudioConverter?
    private var utterance:[Float]=[], silence=0
    private var lead:[Float]=[]
    private var started=false, heard=false
    init?(_ name:String,_ locale:String){
        guard let recognizer=SFSpeechRecognizer(locale:Locale(identifier:locale)),recognizer.supportsOnDeviceRecognition else {
            emit(["type":"warning","code":"locale","source":name]);return nil
        }
        self.name=name
        self.recognizer=recognizer
    }
    func append(_ buffer: CMSampleBuffer) {
        guard let desc = buffer.formatDescription,
              let audio = CMAudioFormatDescriptionGetStreamBasicDescription(desc), let format=AVAudioFormat(streamDescription:audio),
              let pcm = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(buffer.numSamples)) else {return}
        pcm.frameLength=pcm.frameCapacity
        guard CMSampleBufferCopyPCMDataIntoAudioBufferList(buffer,at:0,frameCount:Int32(buffer.numSamples),into:pcm.mutableAudioBufferList)==noErr else {return}
        if converter?.inputFormat != format {converter=AVAudioConverter(from:format,to:mono)}
        let capacity=AVAudioFrameCount(ceil(Double(buffer.numSamples)*mono.sampleRate/format.sampleRate))+32
        guard let converter, let normalized=AVAudioPCMBuffer(pcmFormat:mono,frameCapacity:capacity) else {return}
        var pending=true
        var error:NSError?
        converter.convert(to:normalized,error:&error){_,status in
            if pending { pending=false;status.pointee = .haveData;return pcm }
            status.pointee = .noDataNow;return nil
        }
        guard error == nil, normalized.frameLength > 0 else {return}
        feed(normalized)
    }
    func feed(_ normalized:AVAudioPCMBuffer) {
        guard let samples=normalized.floatChannelData?[0] else {return}
        let packet=UnsafeBufferPointer(start:samples,count:Int(normalized.frameLength))
        let signal=packet.contains(where:{abs($0)>0.009})
        if signal && !started {
            started=true
            utterance=lead
            lead.removeAll()
            #if ECHO_MOVIE
            if !heard { emit(["type":"nonSilent","source":name]);heard=true }
            #endif
        }
        if !started {
            lead.append(contentsOf:packet)
            if lead.count>3200 {lead.removeFirst(lead.count-3200)}
            return
        }
        utterance.append(contentsOf:packet)
        silence=signal ? 0:silence+packet.count
        if silence>=11000 || utterance.count>=16_000*15 {finish()}
    }
    func finish(){
        let audio=utterance
        let valid=audio.count-silence>3200
        utterance=[]
        started=false
        silence=0
        if valid {
            let at=ProcessInfo.processInfo.systemUptime
            Channel.jobs.async(group:Channel.pending){ self.transcribe(audio,at) }
        }
    }
    private func transcribe(_ audio:[Float],_ at:Double){
        let done=DispatchSemaphore(value:0)
        let req=SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition=true
        req.shouldReportPartialResults=true
        req.addsPunctuation=true
        let lock=NSLock()
        var previous="",complete=false
        let task=recognizer.recognitionTask(with:req){ result,error in
            lock.lock()
            defer{lock.unlock()}
            if complete {return}
            if let result {
                previous=result.bestTranscription.formattedString
                emit(["type":"partial","text":previous,"source":self.name])
            }
            if result?.isFinal==true || error != nil {done.signal()}
        }
        for offset in stride(from:0,to:audio.count,by:4096){
            let count=min(audio.count-offset,4096)
            guard let chunk=AVAudioPCMBuffer(pcmFormat:mono,frameCapacity:AVAudioFrameCount(count)) else {break}
            chunk.frameLength=chunk.frameCapacity
            audio.withUnsafeBufferPointer {buf in
                chunk.floatChannelData![0].update(from:buf.baseAddress!+offset,count:count)
            }
            req.append(chunk)
        }
        req.endAudio()
        let status=done.wait(timeout:.now()+6)
        lock.lock()
        complete=true
        let text=previous
        lock.unlock()
        task.cancel()
        if !text.isEmpty {
            emit(["type":"line","source":name,"text":text,"lag":ProcessInfo.processInfo.systemUptime-at])
        } else if status == .timedOut {emit(["type":"warning","code":"recognition","source":name])}
    }
    static func drain() async {
        await withCheckedContinuation { (continuation:CheckedContinuation<Void,Never>) in
            DispatchQueue.global().async {
                if pending.wait(timeout:.now()+9) == .timedOut {emit(["type":"warning","code":"recognition"])}
                continuation.resume()
            }
        }
    }
}

@available(macOS 15.0, *)
final class Meeting: NSObject, SCStreamDelegate, SCStreamOutput, SCRecordingOutputDelegate, SCContentSharingPickerObserver, @unchecked Sendable {
    let done = DispatchSemaphore(value:0)
    // Bound retained image memory while Vision loads its first language model.
    let slots = DispatchSemaphore(value:2)
    let ci = CIContext()
    let ocr = DispatchQueue(label:"echo.vision",qos:.utility)
    var system:Channel?, mic:Channel?
    var last = 0.0, screenText = ""
    var seen = Set<String>()
    let frames = DispatchQueue(label:"echo.samples")
    var stream:SCStream?
    func stream(_ stream:SCStream, didStopWithError error:Error) {
        emit(["type":"warning","code":"interrupted","detail":error.localizedDescription])
        done.signal()
    }
    func recordingOutputDidStartRecording(_ output:SCRecordingOutput) {emit(["type":"ready"])}
    func recordingOutput(_ output:SCRecordingOutput,didFailWithError error:Error) {
        emit(["type":"warning","code":"recording","detail":error.localizedDescription])
        done.signal()
    }
    func recordingOutputDidFinishRecording(_ output:SCRecordingOutput) { done.signal() }
    func stream(_ stream:SCStream,didOutputSampleBuffer buffer:CMSampleBuffer,of type:SCStreamOutputType) {
        guard buffer.isValid, buffer.dataReadiness == .ready else {return}
        if type != .screen {
            let source = type == .audio ? "system":"mic"
            if seen.insert(source).inserted {emit(["type":"signal","source":source])}
            let channel = type == .audio ? system:mic
            channel?.append(buffer)
            return
        }
        #if ECHO_MOVIE
        if seen.insert("screen").inserted {emit(["type":"frame"])}
        #endif
        let now = ProcessInfo.processInfo.systemUptime
        guard now-last > 2.4, let pixels = buffer.imageBuffer else {return}
        if let info = CMSampleBufferGetSampleAttachmentsArray(buffer,createIfNecessary:false) as? [[SCStreamFrameInfo:Any]],
           let raw = info.first?[.status] as? Int, raw != SCFrameStatus.complete.rawValue { return }
        guard slots.wait(timeout:.now()) == .success else {return}
        last = now
        let frame = CIImage(cvPixelBuffer:pixels)
        guard let image = ci.createCGImage(frame,from:frame.extent) else {slots.signal();return}
        ocr.async {
            defer { self.slots.signal() }
            #if ECHO_MOVIE
            emit(["type":"ocr-start","width":image.width])
            #endif
            let request = VNRecognizeTextRequest()
            request.recognitionLanguages = ["en-US","ru-RU","uk-UA"]
            request.usesLanguageCorrection = false
            request.recognitionLevel = .accurate
            do {
                try VNImageRequestHandler(cgImage:image).perform([request])
                let text = (request.results ?? []).compactMap{$0.topCandidates(1).first?.string}.joined(separator:"\n")
                #if ECHO_MOVIE
                emit(["type":"ocr-end","count":text.count])
                #endif
                if text != self.screenText {
                    self.screenText = text
                    emit(["type":"screen","text":String(text.prefix(12000))])
                }
            } catch { emit(["type":"warning","code":"ocr"]) }
        }
    }
    // When macOS has not granted desktop access, ask for one window explicitly.
    // A canceled picker never falls back to recording the desktop.
    private var selection: CheckedContinuation<SCContentFilter,Error>?
    func contentSharingPicker(_ picker:SCContentSharingPicker, didCancelFor stream:SCStream?) {
        DispatchQueue.main.async { self.selection?.resume(throwing:CancellationError());self.selection=nil }
    }
    func contentSharingPickerStartDidFailWithError(_ error:Error) {
        DispatchQueue.main.async { self.selection?.resume(throwing:error);self.selection=nil }
    }
    func contentSharingPicker(_ picker:SCContentSharingPicker, didUpdateWith filter:SCContentFilter, for stream:SCStream?) {
        DispatchQueue.main.async { self.selection?.resume(returning:filter);self.selection=nil }
    }
    @MainActor func chooseWindow(_ fixture:String?) async throws -> SCContentFilter {
        let picker = SCContentSharingPicker.shared
        picker.add(self)
        var options = SCContentSharingPickerConfiguration()
        options.allowedPickerModes = [.singleWindow]
        options.allowsChangingSelectedContent = false
        if fixture == nil {options.excludedBundleIDs = ["local.echo.m4"]}
        picker.defaultConfiguration = options
        picker.isActive = true
        emit(["type":"picker"])
        let selected:SCContentFilter = try await withCheckedThrowingContinuation { continuation in
            selection=continuation
            picker.present(using:.window)
        }
        if let id=fixture {
            guard #available(macOS 15.2,*),selected.includedWindows.count==1,
                String(selected.includedWindows[0].windowID)==id else {throw CancellationError()}
        }
        return selected
    }
    @MainActor func select(_ args:[String]) async throws -> SCContentFilter {
        let fixture = args.count>5 ? args[5]:nil
        let filter:SCContentFilter
        if let content = try? await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true) {
            if let id=fixture {
                guard let window = content.windows.first(where:{String($0.windowID)==id}) else {throw NSError(domain:"Window",code:2)}
                filter = SCContentFilter(desktopIndependentWindow:window)
            } else {
                guard let display = content.displays.first(where:{String($0.displayID)==args[4]}) ?? content.displays.first else {throw NSError(domain:"Screen",code:1)}
                let own = content.applications.filter{$0.bundleIdentifier=="local.echo.m4" || $0.bundleIdentifier=="com.github.Electron"}
                filter = SCContentFilter(display:display,excludingApplications:own,exceptingWindows:[])
            }
        } else { filter = try await chooseWindow(fixture) }
        return filter
    }

    @MainActor func run(_ args:[String], testWindow:SCContentFilter? = nil) async throws {
        let filter:SCContentFilter
        if let testWindow {filter=testWindow}
        else {filter=try await select(args)}
        let config = SCStreamConfiguration()
        let rect = filter.contentRect
        let scale = min(1.5, 1600/max(1,max(rect.width,rect.height)))
        config.width = max(2,Int(rect.width*scale/2)*2)
        config.height = max(2,Int(rect.height*scale/2)*2)
        config.minimumFrameInterval = CMTime(value:1,timescale:12)
        config.capturesAudio = true
        config.excludesCurrentProcessAudio = testWindow == nil
        config.captureMicrophone = args[3]=="mic"
        config.sampleRate = 48000
        config.channelCount = 2
        let auth = testWindow != nil ? SFSpeechRecognizer.authorizationStatus() : await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization{continuation.resume(returning:$0)}
        }
        if auth == .authorized {
            system = Channel("system",args[2])
            if config.captureMicrophone {mic = Channel("mic",args[2])}
        } else {emit(["type":"warning","code":"speech"])}
        let stream = SCStream(filter:filter,configuration:config,delegate:self)
        self.stream = stream
        for type:SCStreamOutputType in [.screen,.audio,.microphone] {
            if type != .microphone || config.captureMicrophone {
                try stream.addStreamOutput(self,type:type,sampleHandlerQueue:frames)
            }
        }
        let file = SCRecordingOutputConfiguration()
        file.outputURL = URL(fileURLWithPath:args[1])
        file.outputFileType = .mp4
        file.videoCodecType = .h264
        let recording = SCRecordingOutput(configuration:file,delegate:self)
        try stream.addRecordingOutput(recording)
        try await stream.startCapture()
        DispatchQueue.global().async {
            if testWindow == nil {_ = readLine()} else {Thread.sleep(forTimeInterval:18)}
            Task {
                do {try await stream.stopCapture()} catch {self.done.signal()}
            }
        }
        await withCheckedContinuation { (continuation:CheckedContinuation<Void,Never>) in
            DispatchQueue.global().async { self.done.wait(); continuation.resume() }
        }
        frames.sync {system?.finish(); mic?.finish()}
        await Channel.drain()
        emit(["type":"finished"])
    }
}

#if !ECHO_SAMPLES && !ECHO_MOVIE
@main struct Recorder {
    static func main() async {
        guard #available(macOS 15.0,*), CommandLine.arguments.count >= 5 else {exit(2)}
        NSApplication.shared.setActivationPolicy(.accessory)
        do {try await Meeting().run(CommandLine.arguments)}
        catch {emit(["type":"warning","code":"capture","detail":error.localizedDescription]); exit(1)}
    }
}
#endif
