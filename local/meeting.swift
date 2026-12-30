import AppKit
import Foundation
@preconcurrency import ScreenCaptureKit
import Speech
import Vision
import VideoToolbox
import AVFoundation

typealias Events = ([String:Any]) -> Void
let outputLock = NSLock()
func stdoutEvent(_ data: [String:Any]) {
    outputLock.lock()
    defer { outputLock.unlock() }
    if let bytes = try? JSONSerialization.data(withJSONObject:data) {
        FileHandle.standardOutput.write(bytes + Data([10]))
    }
}

// The system stream can be much quieter than the microphone. Estimate steady
// background levels over 200 ms, ignoring individual clicks and speech peaks.
struct SpeechGate {
    private var floor:Float = 0
    private var low = Float.infinity, high:Float = 0
    private var samples = 0
    mutating func active(_ packet:UnsafeBufferPointer<Float>) -> Bool {
        guard packet.count > 1 else {return false}
        var power:Float = 0, peak:Float = 0
        for x in packet { power += x*x; peak = max(peak,abs(x)) }
        let rms = sqrt(max(0,power-peak*peak)/Float(packet.count-1))
        low = min(low,rms); high = max(high,rms)
        samples += packet.count
        if samples >= 3200 {
            if high < low*1.35 {floor = min(low,0.02)}
            else {floor = min(floor,low)}
            samples = 0; low = .infinity; high = 0
        }
        return rms > max(0.00025,floor*1.7)
    }
    // Apply one bounded gain per utterance, only to the recognizer's copy.
    static func level(_ audio:[Float]) -> [Float] {
        let peak = audio.reduce(Float(0)){max($0,abs($1))}
        guard peak > 0 && peak < 0.15 else {return audio}
        let gain = min(32,0.15/peak)
        return audio.map{$0*gain}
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
    private var gate = SpeechGate()
    private var previewAt=0
    private let previewSlot=DispatchSemaphore(value:1)
    private var lead:[Float]=[]
    private var started=false, heard=false
    let emit:Events
    var vocabulary=[String]()
    init?(_ name:String,_ locale:String,events:@escaping Events=stdoutEvent){
        self.emit=events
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
        if name=="system" {
            for i in stride(from:0,to:packet.count,by:320){
                let frame=UnsafeBufferPointer(rebasing:packet[i..<min(i+320,packet.count)])
                consume(frame,signal:gate.active(frame))
            }
        } else {consume(packet,signal:packet.contains(where:{abs($0)>0.009}))}
    }
    private func consume(_ packet:UnsafeBufferPointer<Float>,signal:Bool){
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
        if silence>=11000 || utterance.count>=16_000*15 {finish();return}
        // Keep partial captions separate from final questions and microphone reading.
        let interval = name=="system" ? 14400 : 19200
        if signal && utterance.count-previewAt>=interval && previewSlot.wait(timeout:.now()) == .success {
            previewAt=utterance.count
            let sample=name=="system" ? SpeechGate.level(utterance) : Array(utterance.suffix(64000)), at=ProcessInfo.processInfo.systemUptime
            Channel.jobs.async(group:Channel.pending){
                defer {self.previewSlot.signal()}
                if ProcessInfo.processInfo.systemUptime-at<0.4 {self.transcribe(sample,at,preview:true)}
            }
        }
    }
    func finish(){
        let audio=utterance
        let valid=audio.count-silence>3200
        previewAt=0
        utterance=[]
        started=false
        silence=0
        if valid {
            let at=ProcessInfo.processInfo.systemUptime
            Channel.jobs.async(group:Channel.pending){ self.transcribe(self.name=="system" ? SpeechGate.level(audio) : audio,at) }
        }
    }
    private func transcribe(_ audio:[Float],_ at:Double,preview:Bool=false){
        let done=DispatchSemaphore(value:0)
        let req=SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition=true
        req.contextualStrings=vocabulary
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
                if self.name != "system" {
                    self.emit(["type":preview ? "reading":"partial","text":previous,"source":self.name])
                }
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
        let status=done.wait(timeout:.now()+(preview ? 0.9:6))
        lock.lock()
        complete=true
        let text=previous
        lock.unlock()
        task.cancel()
        if preview {
            if name=="system" && !text.isEmpty {emit(["type":"caption","source":name,"text":text])}
            return
        }
        if !text.isEmpty {
            emit(["type":"line","source":name,"text":text,"lag":ProcessInfo.processInfo.systemUptime-at])
        } else if status == .timedOut {emit(["type":"warning","code":"recognition","source":name])}
    }
    static func drain(_ emit:@escaping Events=stdoutEvent) async {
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
    let emit:Events
    init(events:@escaping Events=stdoutEvent) { self.emit=events }
    let done = DispatchSemaphore(value:0)
    // Bound retained image memory while Vision loads its first language model.
    let slots = DispatchSemaphore(value:2)
    private func render(_ pixels:CVPixelBuffer)->CGImage? {
        var image:CGImage?
        guard VTCreateCGImageFromCVPixelBuffer(pixels,options:nil,imageOut:&image)==noErr else {return nil}
        return image
    }
    let ocr = DispatchQueue(label:"echo.vision",qos:.utility)
    var system:Channel?, mic:Channel?
    var vocabulary=[String]()
    var last = 0.0, screenText = ""
    // Confine the retained source to the serial ScreenCaptureKit callback queue.
    private var latest:CVPixelBuffer?
    private var scheduled=false
    func snapshot()->String {
        guard let pixels=frames.sync(execute:{latest}), let image=render(pixels) else {return ""}
        let scale=min(1,1280/Double(max(image.width,image.height)))
        let w=Int(Double(image.width)*scale), h=Int(Double(image.height)*scale)
        guard let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,
              space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else {return ""}
        ctx.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
        guard let cg=ctx.makeImage() else {return ""}
        return NSBitmapImageRep(cgImage:cg).representation(using:.jpeg,properties:[.compressionFactor:0.85])?.base64EncodedString() ?? ""
    }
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
        guard let pixels = buffer.imageBuffer else {return}
        if let info = CMSampleBufferGetSampleAttachmentsArray(buffer,createIfNecessary:false) as? [[SCStreamFrameInfo:Any]],
           let raw = info.first?[.status] as? Int, raw != SCFrameStatus.complete.rawValue { return }
        acceptFrame(pixels)
    }
    func acceptFrame(_ pixels:CVPixelBuffer){
        let now = ProcessInfo.processInfo.systemUptime
        latest=pixels
        if scheduled {return}
        scheduled=true
        frames.asyncAfter(deadline:.now()+max(0,last+2.4-now)){self.scanLatest()}
    }
    private func scanLatest(){
        scheduled=false
        guard let pixels=latest else {return}
        guard slots.wait(timeout:.now()) == .success else {
            scheduled=true
            frames.asyncAfter(deadline:.now()+0.4){self.scanLatest()}
            return
        }
        last = ProcessInfo.processInfo.systemUptime
        guard let image=render(pixels) else {slots.signal();emit(["type":"warning","code":"ocr"]);return}
        ocr.async {
            defer { self.slots.signal() }
            #if ECHO_MOVIE
            self.emit(["type":"ocr-start","width":image.width])
            #endif
            var request = VNRecognizeTextRequest()
            request.recognitionLanguages = ["en-US","ru-RU","uk-UA"]
            request.usesLanguageCorrection = false
            request.recognitionLevel = .accurate
            do {
                do {
                    try VNImageRequestHandler(cgImage:image).perform([request])
                } catch {
                    // Accurate recognition can fail when its on-device model is unavailable.
                    request = VNRecognizeTextRequest()
                    request.recognitionLevel = .fast
                    request.usesLanguageCorrection = false
                    request.recognitionLanguages = ["en-US","ru-RU","uk-UA"]
                    try VNImageRequestHandler(cgImage:image).perform([request])
                }
                let text = (request.results ?? []).compactMap{$0.topCandidates(1).first?.string}.joined(separator:"\n")
                #if ECHO_MOVIE
                self.emit(["type":"ocr-end","count":text.count])
                #endif
                if text != self.screenText {
                    self.screenText = text
                    self.emit(["type":"screen","text":String(text.prefix(12000))])
                }
            } catch {
                self.emit(["type":"warning","code":"ocr"])
            }
        }
    }
    // Without desktop access, ask the user for a source through the OS picker.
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
    @MainActor private var stopped=false
    @MainActor private var capturing=false
    @MainActor func stop() {
        guard !stopped else {return}
        stopped=true
        if selection != nil {
            selection?.resume(throwing:CancellationError())
            selection=nil
        }
        if capturing {stopStream()}
    }
    @MainActor private func stopStream(){
        guard let stream else {return}
        Task {
            do {try await stream.stopCapture()}
            catch {
                emit(["type":"warning","code":"recording","detail":error.localizedDescription])
                done.signal()
            }
        }
    }
    @MainActor private func checkStopped() throws {
        if stopped {throw CancellationError()}
    }
    @MainActor func chooseSource(windowOnly:Bool=false) async throws -> SCContentFilter {
        try checkStopped()
        let picker=SCContentSharingPicker.shared
        picker.add(self)
        var options=SCContentSharingPickerConfiguration()
        options.allowedPickerModes=windowOnly ? [.singleWindow]:[.singleDisplay,.singleWindow]
        options.allowsChangingSelectedContent=false
        options.excludedBundleIDs=[Bundle.main.bundleIdentifier ?? "local.echo.m4"]
        picker.defaultConfiguration=options
        picker.isActive=true
        defer {picker.remove(self)}
        emit(["type":"picker"])
        return try await withCheckedThrowingContinuation { continuation in
            selection=continuation
            NSApp.activate()
            if windowOnly {picker.present(using:.window)} else {picker.present()}
        }
    }
    @MainActor func select(_ args:[String]) async throws -> SCContentFilter {
        if args.count==6 && args[5].hasPrefix("picker-") {
            let filter=try await chooseSource(windowOnly:true)
            guard #available(macOS 15.2,*), filter.includedWindows.count==1,
                  String(filter.includedWindows[0].windowID)==String(args[5].dropFirst(7)) else {
                throw NSError(domain:"EchoRecording",code:3,userInfo:[NSLocalizedDescriptionKey:"Wrong test window. No recording made."])
            }
            return filter
        }
        // The integration test may capture only its dedicated ECHO-owned window.
        // If it is missing, fail closed. Never substitute the desktop.
        if args.count>5 {
            let own:SCShareableContent
            if CGPreflightScreenCaptureAccess() {
                own=try await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true)
                emit(["type":"authorized"])
            } else {
                own=try await SCShareableContent.currentProcess
                emit(["type":"ownWindow"])
            }
            guard let window=own.windows.first(where:{
                String($0.windowID)==args[5] && $0.owningApplication?.processID==getpid()
            }) else {throw NSError(domain:"EchoRecording",code:2,userInfo:[NSLocalizedDescriptionKey:"Test window unavailable"])}
            return SCContentFilter(desktopIndependentWindow:window)
        }
        if CGPreflightScreenCaptureAccess(),
           let content=try? await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true),
           let display=content.displays.first(where:{String($0.displayID)==args[4]}) {
            let own=content.applications.filter{$0.processID==getpid()}
            emit(["type":"display"])
            return SCContentFilter(display:display,excludingApplications:own,exceptingWindows:[])
        }
        return try await chooseSource()
    }

    @MainActor func run(_ args:[String], testWindow:SCContentFilter? = nil) async throws {
        defer {
            if SCContentSharingPicker.shared.isActive {SCContentSharingPicker.shared.isActive=false}
            self.stream=nil
        }
        let filter:SCContentFilter
        if let testWindow {filter=testWindow}
        else {filter=try await select(args)}
        try checkStopped()
        let config = SCStreamConfiguration()
        let rect = filter.contentRect
        let scale = min(1.5, 1600/max(1,max(rect.width,rect.height)))
        config.width = max(2,Int(rect.width*scale/2)*2)
        config.height = max(2,Int(rect.height*scale/2)*2)
        config.minimumFrameInterval = CMTime(value:1,timescale:12)
        config.capturesAudio = true
        let selfTest=args.count==6 && !args[5].hasPrefix("picker-")
        config.excludesCurrentProcessAudio = testWindow == nil && !selfTest
        config.captureMicrophone = args[3]=="mic"
        config.sampleRate = 48000
        config.channelCount = 2
        let auth = testWindow != nil ? SFSpeechRecognizer.authorizationStatus() : await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization{continuation.resume(returning:$0)}
        }
        try checkStopped()
        if auth == .authorized {
            system = Channel("system",args[2],events:emit)
            if config.captureMicrophone {mic = Channel("mic",args[2],events:emit)}
            system?.vocabulary=vocabulary
            mic?.vocabulary=vocabulary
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
        // Web Audio runs in a separate Chromium process. For an own-window
        // integration test the audio must come from the window owner itself.
        let testSound:AVAudioPlayer?
        if selfTest {
            let sample=file.outputURL.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("test.wav")
            testSound=try AVAudioPlayer(contentsOf:sample)
        } else {testSound=nil}
        defer {testSound?.stop()}
        try await stream.startCapture()
        if let testSound {testSound.play(atTime:testSound.deviceCurrentTime+1.2)}
        capturing=true
        if stopped {stopStream()}
        #if ECHO_MOVIE
        Task {try? await Task.sleep(nanoseconds:18_000_000_000);self.stop()}
        #endif
        await withCheckedContinuation { (continuation:CheckedContinuation<Void,Never>) in
            DispatchQueue.global().async { self.done.wait(); continuation.resume() }
        }
        capturing=false
        frames.sync {latest=nil; system?.finish(); mic?.finish()}
        await Channel.drain(emit)
        emit(["type":"finished"])
    }
}
