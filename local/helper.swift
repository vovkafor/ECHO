import Foundation
import PDFKit
import Vision
import Speech
import AVFoundation

func fail(_ text: String) -> Never {
    FileHandle.standardError.write(Data(text.utf8))
    exit(1)
}

func send(_ value: String) {
    FileHandle.standardOutput.write(Data(value.utf8))
}

func listen(_ locale: String) {
    SFSpeechRecognizer.requestAuthorization { status in
        guard status == .authorized else { fail("Нет разрешения на распознавание речи") }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)),
              recognizer.supportsOnDeviceRecognition else {
            fail("Недоступно локальное распознавание для " + locale + ". Загрузите язык диктовки macOS.")
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        let task = recognizer.recognitionTask(with: request) { result, error in
            if let result = result {
                send(result.bestTranscription.formattedString.replacingOccurrences(of: "\n", with: " ") + "\n")
                if result.isFinal { exit(0) }
            }
            if let error = error { fail(error.localizedDescription) }
        }
        DispatchQueue.global().async {
            let format = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
            var bytes = Data()
            while true {
                let data = FileHandle.standardInput.availableData
                if data.isEmpty { break }
                bytes.append(data)
                let frames = bytes.count / 2
                if frames == 0 { continue }
                let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames))!
                buffer.frameLength = buffer.frameCapacity
                bytes.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
                    for i in 0..<frames {
                        buffer.floatChannelData![0][i] = Float(p.loadUnaligned(fromByteOffset: i*2, as: Int16.self)) / 32768
                    }
                }
                bytes.removeFirst(frames*2)
                request.append(buffer)
            }
            request.endAudio()
            withExtendedLifetime((task,recognizer)) {}
            DispatchQueue.main.asyncAfter(deadline: .now()+5) { exit(0) }
        }
    }
    RunLoop.main.run()
}

let args = CommandLine.arguments
switch args[1] {
case "speech":
    listen(args[2])
case "pdf":
    guard let text = PDFDocument(url: URL(fileURLWithPath: args[2]))?.string else {
        fail("PDF без текстового слоя. Используйте распознавание экрана.")
    }
    send(text)
case "ocr":
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ru-RU","en-US","it-IT","uk-UA"]
    request.automaticallyDetectsLanguage = true
    do {
        try VNImageRequestHandler(data: FileHandle.standardInput.readDataToEndOfFile()).perform([request])
        send((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator:"\n"))
    } catch { fail(error.localizedDescription) }
default: fail("Unknown operation")
}
