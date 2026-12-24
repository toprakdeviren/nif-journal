import Foundation

struct Note: Identifiable, Codable, Equatable {
    var id = UUID()
    var title = ""
    var body = ""
    var kind = 0
    var starred = false
    var date = Date()

    static let themes = ["Landscape", "Wildlife", "Night sky", "Flowers", "Plants"]

    var label: String {
        let day = Calendar.current
        if day.isDateInToday(date) { return "Today" }
        if day.isDateInYesterday(date) { return "Yesterday" }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }

    static func samples() -> [Note] {
        let examples = [
            Note(
                title: "Morning on Mount Nif",
                body:
                    "The valley was still full of mist when we reached the first bend. A fox slipped between the pines, then stopped to look back at us.\n\nNext time, bring the little binoculars.",
                kind: 0, starred: true),
            Note(
                title: "A robin at the window",
                body:
                    "Three taps on the glass before breakfast. The same orange chest, the same inquisitive tilt of the head.",
                kind: 1),
            Note(
                title: "Under a crescent moon",
                body:
                    "We turned the lanterns off and waited for our eyes to adjust. The trees went black first. Then the stars came out.",
                kind: 2, starred: true),
            Note(
                title: "Poppies by the trail",
                body:
                    "A splash of red beside the old stone wall. I counted eleven flowers where the path opens up.",
                kind: 3),
            Note(
                title: "Olive leaf studies",
                body:
                    "Dark green above and silver underneath. The wind turned the whole hillside over in a single wave.",
                kind: 4),
            Note(
                title: "The long way home",
                body: "Follow the sound of water past the bend. Leave time to sit by the creek.", kind: 0),
        ]
        return examples.enumerated().map { index, item in
            var note = item
            note.date = Calendar.current.date(byAdding: .day, value: -index, to: Date()) ?? Date()
            return note
        }
    }
}

struct Archive {
    let url: URL
    static var local: Archive {
        Archive(
            url: FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("journal.json"))
    }
    func load() throws -> [Note] {
        if !FileManager.default.fileExists(atPath: url.path) {
            let notes = Note.samples()
            try save(notes)
            return notes
        }
        return try JSONDecoder().decode([Note].self, from: Data(contentsOf: url))
    }
    func save(_ notes: [Note]) throws {
        try JSONEncoder().encode(notes).write(to: url, options: .atomic)
    }
}
