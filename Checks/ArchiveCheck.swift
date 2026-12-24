import Foundation

@main struct ArchiveCheck {
    static func main() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let archive = Archive(url: dir.appendingPathComponent("notes.json"))
        var notes = try archive.load()
        precondition(notes.count == 6)
        notes.append(Note(title: "İzmir 🦊", body: "Nif", kind: 3))
        try archive.save(notes)
        var saved = try archive.load()
        precondition(saved == notes)
        saved[6].title = "Kemalpaşa"
        saved[6].starred = true
        try archive.save(saved)
        let edited = try archive.load()
        precondition(edited == saved)
        try archive.save([])
        let empty = try archive.load()
        precondition(empty.isEmpty)
        print("Archive OK")
    }
}
