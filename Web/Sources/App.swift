// Nif Journal — SwiftUI → WebAssembly pre-release demo for MiniSwift v1
// Live demo: https://miniswift.run/nif-journal/
// MiniSwift: https://miniswift.run/

import SwiftUI

let pine = ink(0x143D37)
let paper = ink(0xFFFCF5)
let muted = ink(0x536963)
let poppy = ink(0xE95727)

@main struct JournalApp: App {
    var body: some Scene { WindowGroup { ContentView() } }
}

struct Entry {
    var title: String
    var bodyText: String
    var kind: Int
    var starred: Bool
    var label: String
}
func sampleEntries() -> [Entry] {
    return [
        Entry(
            title: "Morning on Mount Nif",
            bodyText:
                "The valley was still full of mist when we reached the first bend. A fox slipped between the pines, then stopped to look back at us.\n\nNext time, bring the little binoculars.",
            kind: 0, starred: true, label: "Today"),
        Entry(
            title: "A robin at the window",
            bodyText:
                "Three taps on the glass before breakfast. The same orange chest, the same inquisitive tilt of the head.",
            kind: 1, starred: false, label: "Yesterday"),
        Entry(
            title: "Under a crescent moon",
            bodyText:
                "We turned the lanterns off and waited for our eyes to adjust. The trees went black first. Then the stars came out.",
            kind: 2, starred: true, label: "2 days ago"),
        Entry(
            title: "Poppies by the trail",
            bodyText:
                "A splash of red beside the old stone wall. I counted eleven flowers where the path opens up.",
            kind: 3, starred: false, label: "3 days ago"),
        Entry(
            title: "Olive leaf studies",
            bodyText:
                "Dark green above and silver underneath. The wind turned the whole hillside over in a single wave.",
            kind: 4, starred: false, label: "4 days ago"),
        Entry(
            title: "The long way home",
            bodyText: "Follow the sound of water past the bend. Leave time to sit by the creek.", kind: 0,
            starred: false, label: "5 days ago"),
    ]
}

struct ContentView: View {
    @State var notes: [Entry] = sampleEntries()
    @State var onlyStars = false
    @State var search = false
    @State var query = ""
    @State var editing = false
    @State var selected = -1
    @State var title = ""
    @State var detail = ""
    @State var kind = 0
    @State var origTitle = ""
    @State var origDetail = ""
    @State var origKind = 0
    @State var remove = false
    @State var discardConfirm = false
    @FocusState var titleFocus: Bool

    func isBlank(_ s: String) -> Bool {
        for ch in s {
            if ch != " " && ch != "\t" && ch != "\n" && ch != "\r" { return false }
        }
        return true
    }
    var isDraftEmpty: Bool {
        isBlank(title) && isBlank(detail)
    }
    var hasUnsavedChanges: Bool {
        title != origTitle || detail != origDetail || kind != origKind
    }

    func ids() -> [Int] {
        var output: [Int] = []
        for i in 0..<notes.count {
            let n = notes[i]
            if !onlyStars || n.starred {
                if !search || query == "" || n.title.lowercased().contains(query.lowercased())
                    || n.bodyText.lowercased().contains(query.lowercased())
                {
                    output.append(i)
                }
            }
        }
        return output
    }
    func edit(_ i: Int) {
        selected = i
        let t = i < 0 ? "" : notes[i].title
        let d = i < 0 ? "" : notes[i].bodyText
        let k = i < 0 ? 0 : notes[i].kind
        title = t
        detail = d
        kind = k
        origTitle = t
        origDetail = d
        origKind = k
        remove = false
        discardConfirm = false
        editing = true
        titleFocus = (i < 0)
    }
    func requestCancel() {
        if hasUnsavedChanges {
            discardConfirm = true
        } else {
            titleFocus = false
            editing = false
        }
    }
    func save() {
        if title == "" && detail == "" { return }
        let star = selected < 0 ? onlyStars : notes[selected].starred
        let item = Entry(
            title: title == "" ? "Untitled" : title, bodyText: detail, kind: kind, starred: star, label: "Today"
        )
        var copy = [item]
        for i in 0..<notes.count {
            if selected != i { copy.append(notes[i]) }
        }
        notes = copy
        search = false
        query = ""
        titleFocus = false
        editing = false
    }
    var body: some View {
        // Resolve state in stable order before SwiftUI builds either screen.
        let _ = selected
        let _ = kind
        let _ = title
        let _ = detail
        let _ = origTitle
        let _ = origDetail
        let _ = origKind
        let _ = query
        let _ = notes
        let _ = remove
        let _ = discardConfirm
        let _ = onlyStars
        let _ = search
        let _ = titleFocus
        return ZStack {
            paper
            Journal(app: self)
        }
        .frame(width: 390, height: 844)
        .sheet(isPresented: $editing) {
            Compose(app: self)
                .interactiveDismissDisabled(hasUnsavedChanges)
        }
    }
}
struct Compose: View {
    let app: ContentView
    static let themes = ["Landscape", "Wildlife", "Night sky", "Flowers", "Plants"]
    var body: some View {
        VStack(spacing: 16) {
            Color.clear.frame(width: 390, height: 14)
            HStack {
                Button("Cancel") {
                    app.requestCancel()
                }
                .foregroundStyle(pine)
                .frame(width: 72, height: 44)
                Spacer()
                Button("Save") {
                    app.save()
                }
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(paper)
                .frame(width: 82, height: 42)
                .background(pine)
                .cornerRadius(21)
                .disabled(app.isDraftEmpty)
            }.frame(width: 342, height: 50)
            HStack(spacing: 6) {
                ForEach([0, 1, 2, 3, 4], id: \.self) { j in
                    Stamp(kind: j)
                        .frame(width: 64, height: 64)
                        .cornerRadius(16)
                        .opacity(app.kind == j ? 1.0 : 0.62)
                        .overlay(
                            RoundedRectangle(cornerRadius: 16)
                                .stroke(app.kind == j ? poppy : Color.clear, lineWidth: 2.5)
                        )
                        .onTapGesture {
                            withAnimation(.snappy) {
                                app.kind = j
                            }
                        }
                }
            }
            HStack {
                Text(Compose.themes[app.kind])
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(muted)
                Text("· Today")
                    .font(.system(size: 13))
                    .foregroundStyle(muted)
                Spacer()
            }.frame(width: 342, height: 20)
            TextField("Title", text: app.$title)
                .font(.system(size: 24, weight: .bold))
                .foregroundStyle(pine)
                .focused(app.$titleFocus)
                .frame(width: 342, height: 48)
            Rectangle().fill(ink(0xE3E3D8)).frame(width: 342, height: 1)
            TextEditor(text: app.$detail).foregroundStyle(pine).frame(width: 342, height: 340)
            if app.selected >= 0 {
                Text(app.remove ? "Confirm deletion" : "Delete note").foregroundStyle(poppy).frame(
                    width: 200, height: 50
                ).onTapGesture {
                    if app.remove {
                        var copy = app.notes
                        copy.remove(at: app.selected)
                        app.notes = copy
                        app.titleFocus = false
                        app.editing = false
                    } else {
                        app.remove = true
                    }
                }
            }
            Spacer()
        }
        .frame(width: 390, height: 780)
        .background(paper)
        .confirmationDialog("Discard changes?", isPresented: app.$discardConfirm) {
            Button("Discard Changes", role: .destructive) {
                app.discardConfirm = false
                app.titleFocus = false
                app.editing = false
            }
            Button("Keep Editing", role: .cancel) {
                app.discardConfirm = false
            }
        }
    }
}
struct Journal: View {
    let app: ContentView
    var body: some View {
        ZStack {
            Cover(app: app)
            VStack(spacing: 0) {
                Color.clear.frame(width: 390, height: 60)
                CoverTitle(app: app)
                Color.clear.frame(width: 390, height: 208)
                VStack(spacing: 0) {
                    Filters(app: app)
                    ScrollView {
                        VStack(spacing: 0) {
                            if app.ids().count == 0 {
                                Text("No app.notes here yet").foregroundStyle(muted).frame(height: 90)
                            }
                            ForEach(app.ids(), id: \.self) { i in
                                row(i)
                            }
                        }.frame(width: 390)
                    }.frame(width: 390, height: 354)
                    HStack {
                        Text("＋  New note").font(.system(size: 17, weight: .semibold)).foregroundStyle(paper)
                            .frame(width: 156, height: 54).background(pine).cornerRadius(27).onTapGesture {
                                app.edit(-1)
                            }
                    }.frame(height: 86)
                }.frame(width: 390, height: 506).background(paper).cornerRadius(32)
            }.frame(width: 390, height: 844)
        }
    }
    func row(_ i: Int) -> some View {
        let n = app.notes[i]
        return HStack(spacing: 0) {
            HStack(spacing: 10) {
                Stamp(kind: n.kind).frame(width: 64, height: 64).cornerRadius(17)
                VStack(alignment: .leading, spacing: 5) {
                    Text(String(n.title.prefix(21))).font(.system(size: 17, weight: .bold)).foregroundStyle(
                        pine)
                    Text(String(n.bodyText.prefix(25)) + (n.bodyText.count > 25 ? "…" : "")).font(
                        .system(size: 14)
                    ).foregroundStyle(muted)
                    Text(n.label).font(.system(size: 12)).foregroundStyle(muted)
                }
                Spacer()
            }.frame(width: 305, height: 88).onTapGesture { app.edit(i) }
            Text(n.starred ? "★" : "☆").font(.system(size: 24)).foregroundStyle(
                n.starred ? ink(0xF5A323) : muted
            ).frame(width: 44, height: 54).onTapGesture {
                var copy = app.notes
                copy[i].starred = !n.starred
                app.notes = copy
            }
        }.frame(width: 349, height: 88)
    }

}

struct CoverTitle: View {
    let app: ContentView
    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 5) {
                Text("☀  MOUNT NIF  ·  İZMİR").font(.system(size: 12, weight: .bold)).foregroundStyle(pine)
                HStack(spacing: 0) {
                    Text("Field notes").font(.system(size: 40, weight: .bold)).foregroundStyle(pine)
                    Text(".").font(.system(size: 40, weight: .bold)).foregroundStyle(poppy)
                }
            }
            Spacer()
            Image(systemName: "magnifyingglass").foregroundStyle(pine).frame(width: 46, height: 46).background(
                paper
            ).cornerRadius(23).onTapGesture {
                app.search = !app.search
                app.query = ""
            }
        }.frame(width: 344, height: 70)
    }
}

struct Filters: View {
    let app: ContentView
    var body: some View {
        HStack(spacing: 10) {
            if app.search {
                TextField("Search field notes", text: app.$query).frame(width: 256, height: 44)
                Button("Done") {
                    app.search = false
                    app.query = ""
                }
            } else {
                Text("All notes").font(.system(size: 15, weight: .semibold)).foregroundStyle(
                    app.onlyStars ? pine : paper
                ).frame(width: 94, height: 40).background(app.onlyStars ? paper : pine).cornerRadius(20)
                    .onTapGesture { withAnimation(.easeInOut(duration: 0.2)) { app.onlyStars = false } }
                Text("★  Starred").font(.system(size: 15, weight: .semibold)).foregroundStyle(
                    app.onlyStars ? paper : pine
                ).frame(width: 108, height: 40).background(app.onlyStars ? pine : paper).cornerRadius(20)
                    .onTapGesture { withAnimation(.easeInOut(duration: 0.2)) { app.onlyStars = true } }
                Spacer()
                Text("\(app.ids().count) notes").font(.system(size: 13)).foregroundStyle(muted)
            }
        }.frame(width: 346, height: 66)
    }
}

struct Cover: View {
    let app: ContentView
    var body: some View {
        VStack(spacing: 0) {
            Valley().frame(width: 390, height: 380)
            Spacer()
        }.frame(width: 390, height: 844)
    }
}
