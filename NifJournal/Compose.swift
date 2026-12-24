import SwiftUI

struct Compose: View {
    @Environment(\.dismiss) private var dismiss
    @FocusState private var titleFocus: Bool
    @State private var note: Note
    @State private var discard = false
    @State private var remove = false
    @State private var failed = false
    let original: Note
    let existing: Bool
    let commit: (Note?) -> Bool

    init(note: Note, existing: Bool, commit: @escaping (Note?) -> Bool) {
        _note = State(initialValue: note)
        original = note
        self.existing = existing
        self.commit = commit
    }

    private var empty: Bool {
        (note.title + note.body).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func save() {
        var copy = note
        copy.title = copy.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if copy.title.isEmpty {
            copy.title = String(
                copy.body.trimmingCharacters(in: .whitespacesAndNewlines)
                    .prefix(while: { !$0.isNewline }).prefix(60))
        }
        if copy != original { copy.date = Date() }
        failed = !commit(copy)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Button("Cancel") {
                    if note == original { dismiss() } else { discard = true }
                }
                .confirmationDialog("Discard edits?", isPresented: $discard) {
                    Button("Discard changes", role: .destructive) { dismiss() }
                }
                Spacer()
                Button {
                    note.starred.toggle()
                } label: {
                    Image(systemName: note.starred ? "star.fill" : "star")
                        .foregroundStyle(note.starred ? Color.poppy : .pine)
                        .frame(width: 44, height: 44)
                }.accessibilityLabel(note.starred ? "Unstar" : "Star")
                Button(action: save) {
                    Text("Save").bold().foregroundStyle(.white)
                        .padding(.horizontal, 22).frame(height: 42).background(Color.pine, in: Capsule())
                }.disabled(empty).opacity(empty ? 0.4 : 1)
            }
            HStack(spacing: 10) {
                ForEach(Note.themes.indices, id: \.self) { index in
                    Button {
                        withAnimation(.snappy) { note.kind = index }
                    } label: {
                        Stamp(kind: index).frame(maxWidth: 64)
                            .opacity(note.kind == index ? 1 : 0.62)
                            .overlay {
                                if note.kind == index {
                                    RoundedRectangle(cornerRadius: 20).stroke(Color.pine, lineWidth: 2)
                                        .padding(-3)
                                }
                            }
                    }.accessibilityLabel(Note.themes[index])
                        .accessibilityAddTraits(note.kind == index ? .isSelected : [])
                }
            }.frame(maxWidth: .infinity)
            HStack {
                Text(Note.themes[note.kind]).bold()
                Text("·")
                Text(note.date.formatted(date: .abbreviated, time: .omitted))
                Spacer()
                if existing {
                    Button {
                        remove = true
                    } label: {
                        Image(systemName: "trash").frame(width: 44, height: 44)
                    }.accessibilityLabel("Delete note")
                        .confirmationDialog("Delete this note?", isPresented: $remove) {
                            Button("Delete note", role: .destructive) { failed = !commit(nil) }
                        }
                }
            }.font(.subheadline).foregroundStyle(Color.pine.opacity(0.7))
            TextField("Title", text: $note.title, axis: .vertical)
                .font(.system(size: 29, weight: .bold, design: .rounded))
                .lineLimit(1...3).focused($titleFocus)
            ZStack(alignment: .topLeading) {
                if note.body.isEmpty {
                    Text("What did you notice?").foregroundStyle(.secondary).padding(.top, 8)
                }
                TextEditor(text: $note.body).scrollContentBackground(.hidden)
                    .padding(.horizontal, -5).scrollDismissesKeyboard(.interactively)
            }.font(.body).lineSpacing(5)
        }
        .padding(22).foregroundStyle(Color.pine).tint(.poppy)
        .background(Color.paper).interactiveDismissDisabled(original != note)
        .onAppear { titleFocus = !existing }
        .alert("Couldn’t save changes", isPresented: $failed) { Button("OK") {} }
    }
}
