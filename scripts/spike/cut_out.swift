// The people in a photo on a transparent background, with the tool built into macOS:
//   swift cut_out.swift photo.jpg person.png
import AppKit
import CoreImage
import CoreImage.CIFilterBuiltins
import Vision

let paths = CommandLine.arguments
let photo = VNImageRequestHandler(url: URL(fileURLWithPath: paths[1]))
let ask = VNGenerateForegroundInstanceMaskRequest()
try photo.perform([ask])
guard let found = ask.results?.first else { exit(1) }
let cut = try found.generateMaskedImage(ofInstances: found.allInstances, from: photo, croppedToInstancesExtent: false)
try CIContext().writePNGRepresentation(
    of: CIImage(cvPixelBuffer: cut), to: URL(fileURLWithPath: paths[2]), format: .RGBA8,
    colorSpace: CGColorSpaceCreateDeviceRGB())
