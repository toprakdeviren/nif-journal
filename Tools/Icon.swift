import AppKit
import SwiftUI

@main struct Icon {
    @MainActor static func main() throws {
        let artwork = Canvas { ctx, size in
            let p = Pen(ctx: ctx, scale: size.width / 100)
            p.oval(0x164F46, 50, 50, 90, 90)
            p.oval(0x27705B, 50, 64, 52, 52)
            p.at(44, 115, 1.18).fox()
        }.frame(width: 1024, height: 1024)
        let renderer = ImageRenderer(content: artwork)
        renderer.isOpaque = true
        let bitmap = NSBitmapImageRep(cgImage: renderer.cgImage!)
        let url = URL(fileURLWithPath: "NifJournal/Assets.xcassets/AppIcon.appiconset/Icon.png")
        try bitmap.representation(using: .png, properties: [:])!.write(to: url)
    }
}
