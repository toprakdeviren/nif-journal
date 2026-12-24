# Nif Journal · MiniSwift Web

Run ./build.sh here to compile the SwiftUI sources under Sources with the local MiniSwift v1 browser compiler. The resulting site/ includes app.wasm, the standard library, the existing MiniSwift renderer and the event bridge. Serve it over HTTP with
     
    python3 -m http.server 34921 --bind 127.0.0.1 -d site

Open http://127.0.0.1:34921/ in a browser. The logical iPhone screen is 390 × 844.

The Xcode app stays in ../NifJournal. Its unmodified four-file build diagnostics are in original.log. The web adaptation uses SwiftUI Canvas with inout drawing contexts, Double coordinates and fewer distant trees. It uses Swift state for the journal, search, stars, editor and two-step deletion. Reloading restores the six sample entries. Relative dates are sample labels. File storage, date handling and subject/sort menus remain native only.

Desktop previews use the built-in iOS device frame. Narrow touch screens show the app alone. Append ?frame=1 to force the iPhone frame or ?frame=0 to hide it.
