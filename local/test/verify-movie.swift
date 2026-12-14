import AVFoundation
import CoreImage

// Decode actual frames and PCM, rather than trusting the container's track list.
let movie=AVURLAsset(url:URL(fileURLWithPath:CommandLine.arguments[1]))
let duration=try await movie.load(.duration).seconds
let video=try await movie.loadTracks(withMediaType:.video)
let audio=try await movie.loadTracks(withMediaType:.audio)
let frames=AVAssetImageGenerator(asset:movie)
frames.requestedTimeToleranceBefore=CMTime(seconds:1,preferredTimescale:600)
frames.requestedTimeToleranceAfter=CMTime(seconds:1,preferredTimescale:600)
func color(_ seconds:Double) async throws -> [UInt8] {
    let source=try await frames.image(at:CMTime(seconds:seconds,preferredTimescale:600)).image
    var pixel=[UInt8](repeating:0,count:4)
    let image=CIImage(cgImage:source)
    let box=CGRect(x:image.extent.width*0.25,y:image.extent.height*0.25,width:1,height:1)
    CIContext().render(image,toBitmap:&pixel,rowBytes:4,bounds:box,format:.RGBA8,colorSpace:CGColorSpaceCreateDeviceRGB())
    return pixel
}
let start=try await color(0.5)
let end=try await color(max(0,duration-0.4))
var audible=false
if let track=audio.first {
    let reader=try AVAssetReader(asset:movie)
    let output=AVAssetReaderTrackOutput(track:track,outputSettings:[AVFormatIDKey:kAudioFormatLinearPCM,AVLinearPCMBitDepthKey:16,AVLinearPCMIsFloatKey:false,AVLinearPCMIsNonInterleaved:false])
    reader.add(output)
    reader.startReading()
    while let sample=output.copyNextSampleBuffer(),let buffer=sample.dataBuffer {
        let size=CMBlockBufferGetDataLength(buffer)
        var samples=[Int16](repeating:0,count:size/2)
        if CMBlockBufferCopyDataBytes(buffer,atOffset:0,dataLength:size,destination:&samples)==noErr,
           samples.contains(where:{abs(Int($0))>300}) {audible=true;break}
    }
    reader.cancelReading()
}
let info:[String:Any]=["video":video.count,"audio":audio.count,"duration":duration,"differentFrames":start[0]<start[2] && end[0]>end[2],"audible":audible]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:info))
