# Nif Journal

**Live Web Demo (MiniSwift v1 → WebAssembly):** https://miniswift.run/nif-journal/  
**MiniSwift:** https://miniswift.run/

> **About this demo:** Nif Journal was independently developed by Codex as a real-world SwiftUI test app for **MiniSwift v1** — used to verify SwiftUI compilation to WebAssembly and compare layout, Canvas drawing, `.sheet`, `.confirmationDialog`, `@FocusState`, `.disabled`, and `withAnimation` behavior directly against Apple's iOS 27 simulator.

## Running on iOS (Xcode)

Open `NifJournal.xcodeproj` in Xcode 16 or newer. Select the `NifJournal` scheme and an iPhone running iOS 17 or newer, then press Run. Sample entries are seeded only when the journal file is missing.

- `NifJournal/NifJournal.swift` — app entry point, journal list, filters, and search.
- `NifJournal/Landscape.swift` — Mount Nif valley, fox, and five stamps drawn with SwiftUI `Canvas`.
- `NifJournal/Compose.swift` — note editor, stamp picker, discard confirmation, and deletion.
- `NifJournal/Journal.swift` — note model and local `Documents/journal.json` storage.

## Running on the Web (MiniSwift v1)

The web target lives under `Web/` (`Web/Sources/App.swift`, `Web/Sources/Landscape.swift`) and compiles to WebAssembly via MiniSwift v1. See `Web/README.md` for local build instructions, or try the pre-built live demo at https://miniswift.run/nif-journal/.

`Checks/` and `Tools/` are standalone macOS helpers with separate entry points and stay outside the app target.

## Check local storage

From the project directory on macOS:

```sh
swiftc NifJournal/Journal.swift Checks/ArchiveCheck.swift -o /tmp/nif-check && /tmp/nif-check
```

## Regenerate the icon

```sh
swiftc NifJournal/Landscape.swift Tools/Icon.swift -o /tmp/nif-icon && /tmp/nif-icon
```

## Simulator captures

[Journal](Preview/Journal.png) · [Editor](Preview/Note.png)
