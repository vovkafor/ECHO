import Foundation

// A separate queue per recording prevents late OCR or speech from entering
// the next room. Only the main thread owns the session reference.
private final class EventQueue: @unchecked Sendable {
    private let lock=NSLock()
    private var buffer=[[String:Any]]()
    func append(_ event:[String:Any]) {
        lock.lock()
        defer {lock.unlock()}
        buffer.append(event)
    }
    func read() -> String {
        lock.lock()
        let events=buffer
        buffer=[]
        lock.unlock()
        guard !events.isEmpty, let data=try? JSONSerialization.data(withJSONObject:events) else {return "[]"}
        return String(decoding:data,as:UTF8.self)
    }
}

private struct RecordingRequest: Decodable {
    let args:[String]
    let vocabulary:[String]
}

@available(macOS 15.0,*)
@MainActor private enum Session {
    static var current:Meeting?
    static var events=EventQueue()
    static func command(_ input:String)->String {
        if input=="poll" {return events.read()}
        if input=="frame" {return current?.snapshot() ?? ""}
        if input=="stop" {current?.stop();return "ok"}
        guard current==nil, let request=try? JSONDecoder().decode(RecordingRequest.self,from:Data(input.utf8)),
              (5...6).contains(request.args.count) else {return "busy"}
        let queue=EventQueue()
        events=queue
        let meeting=Meeting(events:queue.append)
        meeting.vocabulary=request.vocabulary
        current=meeting
        Task {
            do {try await meeting.run(request.args)}
            catch is CancellationError {queue.append(["type":"cancelled"])}
            catch {
                queue.append(["type":"warning","code":"capture","detail":error.localizedDescription])
            }
            current=nil
            queue.append(["type":"closed"])
        }
        return "ok"
    }
}

@_cdecl("echo_recording")
public func echoRecording(_ raw:UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    guard #available(macOS 15.0,*),Thread.isMainThread else {return strdup("unsupported")}
    let input=String(cString:raw)
    return strdup(MainActor.assumeIsolated {Session.command(input)})
}
