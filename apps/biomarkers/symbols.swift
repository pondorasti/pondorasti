// Render the Mac's system symbols for the local dashboard. No symbol files are written.
import AppKit

let side = 96
for name in CommandLine.arguments.dropFirst() {
    let config = NSImage.SymbolConfiguration(pointSize: 48, weight: .medium)
    guard let image = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
            .withSymbolConfiguration(config),
          let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
                bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
          let context = NSGraphicsContext(bitmapImageRep: bitmap) else { continue }
    let scale = CGFloat(side) / max(image.size.width, image.size.height)
    let w = image.size.width * scale, h = image.size.height * scale
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    image.draw(in: NSRect(x: (CGFloat(side)-w)/2, y: (CGFloat(side)-h)/2, width: w, height: h))
    NSGraphicsContext.restoreGraphicsState()
    guard let png = bitmap.representation(using: .png, properties: [:]) else {continue}
    print("""
    [data-symbol="\(name)"] { background-color:currentColor; mask: url(data:image/png;base64,\(png.base64EncodedString())) center/contain no-repeat }
    [data-symbol="\(name)"] > svg {display:none}
    """)
}
