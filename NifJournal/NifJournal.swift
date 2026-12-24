import SwiftUI

@main
struct NifJournalApp: App {
    var body: some Scene {
        WindowGroup {
            JournalView().preferredColorScheme(.light).tint(.pine)
        }
    }
}

struct JournalView: View {
    @State private var notes: [Note] = []
    @State private var editor: Note?
    @State private var starred = false
    @State private var oldest = false
    @State private var kind: Int?
    @State private var search = false
    @State private var query = ""
    @State private var loaded = false
    @State private var failure = false
    @FocusState private var typing: Bool

    private var visible: [Note] {
        notes.filter { item in
            (!starred || item.starred) && (kind == nil || item.kind == kind)
                && (query.isEmpty || item.title.localizedCaseInsensitiveContains(query)
                    || item.body.localizedCaseInsensitiveContains(query))
        }.sorted { oldest ? $0.date < $1.date : $0.date > $1.date }
    }
    private func store(_ items: [Note]) -> Bool {
        do {
            try Archive.local.save(items)
            notes = items
            return true
        } catch { return false }
    }
    private func reset() {
        query = ""
        search = false
        starred = false
        kind = nil
    }
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = w * 0.98
            ScrollView {
                VStack(spacing: 0) {
                    if !search {
                        ZStack(alignment: .topLeading) {
                            Valley()
                            heading.padding(.top, geo.safeAreaInsets.top + 10)
                        }.frame(height: h)
                    }
                    VStack(spacing: 0) {
                        if search {
                            HStack {
                                Image(systemName: "magnifyingglass")
                                TextField("Search field notes", text: $query).focused($typing).onAppear {
                                    typing = true
                                }
                                Button("Done") {
                                    search = false
                                    query = ""
                                }.fontWeight(.semibold)
                            }.padding(18).padding(.top, geo.safeAreaInsets.top)
                        }
                        filters
                        if visible.isEmpty && loaded {
                            VStack(spacing: 14) {
                                Stamp(kind: kind ?? 4).frame(width: 68)
                                Text(starred ? "No starred notes here" : "No notes here yet").font(.headline)
                                Button("Show all notes") { reset() }
                            }.padding(.top, 38)
                        }
                        ForEach(visible) { note in
                            EntryRow(
                                note: note, open: { editor = note },
                                toggle: {
                                    var copy = notes
                                    if let i = copy.firstIndex(where: { $0.id == note.id }) {
                                        copy[i].starred.toggle()
                                        if !store(copy) { failure = true }
                                    }
                                })
                        }
                    }
                    .padding(.bottom, 120)
                    .frame(maxWidth: .infinity, minHeight: geo.size.height * 0.6, alignment: .top)
                    .background(Color.paper)
                    .clipShape(RoundedRectangle(cornerRadius: search ? 0 : 32, style: .continuous))
                    .padding(.top, search ? 0 : -w * 0.112)
                }
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(Color.paper)
            .overlay(alignment: .bottom) {
                if !typing {
                    ZStack(alignment: .bottom) {
                        LinearGradient(
                            colors: [Color.paper.opacity(0), .paper], startPoint: .top, endPoint: .bottom
                        )
                        .frame(height: 100).allowsHitTesting(false)
                        Button {
                            editor = Note(kind: kind ?? 0, starred: starred)
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "plus").font(.system(size: 17, weight: .bold))
                                Text("New note").font(.system(size: 17, weight: .semibold, design: .rounded))
                            }.foregroundStyle(.white).padding(.horizontal, 26).frame(height: 56)
                                .background(Color.pine, in: Capsule())
                                .shadow(color: .pine.opacity(0.24), radius: 12, y: 6)
                        }.disabled(!loaded).padding(.bottom, max(geo.safeAreaInsets.bottom, 24))
                    }
                }
            }
            .ignoresSafeArea(.container, edges: [.top, .bottom])
            .foregroundStyle(Color.pine)
        }
        .onAppear {
            guard !loaded else { return }
            do {
                notes = try Archive.local.load()
                loaded = true
            } catch { failure = true }
        }
        .sheet(item: $editor) { draft in
            Compose(note: draft, existing: notes.contains(where: { $0.id == draft.id })) { updated in
                var items = notes.filter { $0.id != draft.id }
                if let updated { items.append(updated) }
                guard store(items) else { return false }
                if updated != nil {
                    reset()
                    oldest = false
                }
                editor = nil
                return true
            }
        }
        .alert("Couldn’t access the journal", isPresented: $failure) { Button("OK") {} }
    }
    private var heading: some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Image(systemName: "sun.max.fill").foregroundStyle(Color(rgb: 0xBD491B))
                    Text(Date.now.formatted(.dateTime.weekday(.wide).month(.abbreviated).day()).uppercased())
                        .tracking(1.1)
                }.font(.system(size: 12, weight: .bold, design: .rounded))
                HStack(spacing: 0) {
                    Text("Field notes")
                    Text(".").foregroundStyle(Color.poppy)
                }.font(.system(size: 42, weight: .bold, design: .rounded)).tracking(-1.6).lineLimit(1)
                    .minimumScaleFactor(0.74)
            }
            Spacer()
            Button {
                search = true
            } label: {
                Image(systemName: "magnifyingglass").font(.system(size: 20, weight: .semibold))
                    .frame(width: 46, height: 46).background(.white.opacity(0.58), in: Circle())
                    .overlay(Circle().stroke(.white.opacity(0.65), lineWidth: 1))
            }.accessibilityLabel("Search")
        }.padding(.horizontal, 24)
    }
    private var filters: some View {
        HStack(spacing: 8) {
            tab("All notes", false)
            tab("Starred", true)
            Spacer()
            Menu {
                Picker("Order", selection: $oldest) {
                    Text("Newest first").tag(false)
                    Text("Oldest first").tag(true)
                }
                Picker("Subject", selection: $kind) {
                    Text("All subjects").tag(Int?.none)
                    ForEach(0..<Note.themes.count, id: \.self) { n in Text(Note.themes[n]).tag(Optional(n)) }
                }
            } label: {
                Image(systemName: "slider.horizontal.3").font(.system(size: 19, weight: .medium))
                    .frame(width: 42, height: 42).background(
                        kind != nil || oldest ? Color(rgb: 0xFFE0B2) : Color(rgb: 0xF3F0E7), in: Circle())
            }.accessibilityLabel("Sort and filter")
        }.padding(.horizontal, 21).padding(.top, 19).padding(.bottom, 7)
    }
    private func tab(_ name: String, _ favorite: Bool) -> some View {
        Button {
            withAnimation(.easeInOut(duration: 0.2)) {
                starred = favorite
                if !favorite { kind = nil }
            }
        } label: {
            HStack(spacing: 6) {
                if favorite {
                    Image(systemName: "star.fill").font(.system(size: 13)).foregroundStyle(
                        Color(rgb: 0xEFA128))
                }
                Text(name)
            }.font(.system(size: 15, weight: .semibold, design: .rounded))
                .padding(.horizontal, 15).frame(height: 40)
                .foregroundStyle(starred == favorite ? Color.white : .pine)
                .background(starred == favorite ? Color.pine : .clear, in: Capsule())
        }
    }
}

struct EntryRow: View {
    let note: Note
    let open: () -> Void
    let toggle: () -> Void
    var body: some View {
        HStack(spacing: 0) {
            Button(action: open) {
                HStack(spacing: 14) {
                    Stamp(kind: note.kind).frame(width: 64, height: 64)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(note.title).font(.system(size: 17, weight: .bold, design: .rounded))
                        Text(note.body.isEmpty ? Note.themes[note.kind] : note.body).font(.system(size: 14))
                            .foregroundStyle(Color(rgb: 0x536963))
                        Text(note.label).font(.system(size: 12, weight: .medium, design: .rounded))
                            .foregroundStyle(Color(rgb: 0x6C7D75))
                    }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                }.padding(.vertical, 16).contentShape(Rectangle())
            }.buttonStyle(.plain)
            Button(action: toggle) {
                Image(systemName: note.starred ? "star.fill" : "star")
                    .foregroundStyle(note.starred ? Color(rgb: 0xF5A323) : Color(rgb: 0x98A59C))
                    .font(.system(size: 18, weight: .medium)).frame(width: 44, height: 52)
            }.accessibilityLabel(note.starred ? "Unstar" : "Star")
        }.overlay(alignment: .bottom) {
            Divider().padding(.leading, 78).opacity(0.6)
        }.padding(.leading, 22).padding(.trailing, 11)
    }
}
