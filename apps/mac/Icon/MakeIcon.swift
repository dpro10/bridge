// Draws the Bridge app icon: a white arch bridge on a blue rounded square.
// Usage: MakeIcon <output.iconset folder>
// The build script compiles this with swiftc and runs it, then turns the folder into AppIcon.icns with iconutil.

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: a)
}

// The arch is one cubic curve from bank to bank.
let deckY: CGFloat = 400
let archStart = CGPoint(x: 270, y: deckY)
let archEnd = CGPoint(x: 754, y: deckY)
let archC1 = CGPoint(x: 330, y: 700)
let archC2 = CGPoint(x: 694, y: 700)

func archPoint(_ t: CGFloat) -> CGPoint {
    let u = 1 - t
    let a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    return CGPoint(
        x: a * archStart.x + b * archC1.x + c * archC2.x + d * archEnd.x,
        y: a * archStart.y + b * archC1.y + c * archC2.y + d * archEnd.y)
}

// Height of the arch above a given x, found by sampling the curve.
func archY(at x: CGFloat) -> CGFloat {
    var best = archPoint(0)
    for i in 0...4000 {
        let p = archPoint(CGFloat(i) / 4000)
        if abs(p.x - x) < abs(best.x - x) { best = p }
    }
    return best.y
}

func drawIcon(pixels: Int) -> CGImage {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(
        data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0,
        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let k = CGFloat(pixels) / 1024
    ctx.scaleBy(x: k, y: k)
    ctx.setShouldAntialias(true)
    ctx.interpolationQuality = .high

    // The body follows the macOS icon grid: an 824 point square with round corners, centered.
    let body = CGRect(x: 100, y: 100, width: 824, height: 824)
    let shape = CGPath(roundedRect: body, cornerWidth: 186, cornerHeight: 186, transform: nil)

    // Soft shadow under the body. Shadow sizes ignore the transform, so they are scaled here.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10 * k), blur: 22 * k, color: color(0, 0, 0, 0.30))
    ctx.addPath(shape)
    ctx.setFillColor(color(40, 70, 210))
    ctx.fillPath()
    ctx.restoreGState()

    // Blue, lighter at the top.
    ctx.saveGState()
    ctx.addPath(shape)
    ctx.clip()
    let fill = CGGradient(
        colorsSpace: space,
        colors: [color(84, 136, 255), color(50, 90, 238), color(32, 56, 190)] as CFArray,
        locations: [0, 0.55, 1])!
    ctx.drawLinearGradient(
        fill, start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100),
        options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ctx.restoreGState()

    // The bridge: hangers, then the arch, then the deck, all white with a soft shadow.
    let white = color(255, 255, 255)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -6 * k), blur: 14 * k, color: color(10, 20, 90, 0.35))
    ctx.setStrokeColor(white)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)

    ctx.setLineWidth(30)
    for x: CGFloat in [392, 512, 632] {
        ctx.move(to: CGPoint(x: x, y: deckY))
        ctx.addLine(to: CGPoint(x: x, y: archY(at: x)))
    }
    ctx.strokePath()

    ctx.setLineWidth(56)
    ctx.move(to: archStart)
    ctx.addCurve(to: archEnd, control1: archC1, control2: archC2)
    ctx.strokePath()

    ctx.move(to: CGPoint(x: 200, y: deckY))
    ctx.addLine(to: CGPoint(x: 824, y: deckY))
    ctx.strokePath()
    ctx.restoreGState()

    return ctx.makeImage()!
}

func writePNG(_ image: CGImage, to url: URL) {
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        fatalError("Could not write \(url.path)")
    }
    CGImageDestinationAddImage(dest, image, nil)
    if !CGImageDestinationFinalize(dest) { fatalError("Could not write \(url.path)") }
}

let args = CommandLine.arguments
guard args.count == 2 else {
    FileHandle.standardError.write("Usage: MakeIcon <output.iconset>\n".data(using: .utf8)!)
    exit(64)
}
let out = URL(fileURLWithPath: args[1], isDirectory: true)
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

for size in [16, 32, 128, 256, 512] {
    writePNG(drawIcon(pixels: size), to: out.appendingPathComponent("icon_\(size)x\(size).png"))
    writePNG(drawIcon(pixels: size * 2), to: out.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
}
print("Wrote icons to \(out.path)")
