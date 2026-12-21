// Render one vector page per symbol. SwiftUI preserves the curves and knockout
// masks that AppKit's bitmap representation flattens.
import AppKit
import SwiftUI

let output = URL(fileURLWithPath: CommandLine.arguments[1])
guard let pdf = CGContext(output as CFURL, mediaBox: nil, nil) else {
    throw CocoaError(.fileWriteUnknown)
}
for name in CommandLine.arguments.dropFirst(2) {
    guard NSImage(systemSymbolName: name, accessibilityDescription: nil) != nil else {
        print("Unknown SF Symbol on this Mac: \(name)")
        exit(1)
    }
    let image = Image(systemName: name)
        .font(.system(size: 48, weight: .medium))
        .symbolRenderingMode(.monochrome)
        .foregroundStyle(.black)
    ImageRenderer(content: image).render { size, draw in
        var box = CGRect(origin: .zero, size: size)
        let bounds = Data(bytes: &box, count: MemoryLayout<CGRect>.size)
        pdf.beginPDFPage([kCGPDFContextMediaBox: bounds] as CFDictionary)
        draw(pdf)
        pdf.endPDFPage()
    }
}
pdf.closePDF()
