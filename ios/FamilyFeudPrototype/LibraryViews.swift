import SwiftUI
import UniformTypeIdentifiers

private extension View {
    func libraryError(_ message: Binding<String?>) -> some View {
        alert("Unable to Continue", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) { message.wrappedValue = nil }
        } message: {
            Text(message.wrappedValue ?? "")
        }
    }
}

struct HomeView: View {
    @ObservedObject private var library = QuestionLibrary.shared
    let openGame: () -> Void

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                Text("FAMILY FEUD")
                    .font(.system(.caption, design: .rounded, weight: .bold))
                    .foregroundStyle(Color(red: 0.79, green: 0.67, blue: 0.39))
                Text("Game night")
                    .font(.system(.largeTitle, design: .serif, weight: .bold))
                    .foregroundStyle(.white)
                    .padding(.top, 8)
                Text("\(library.data.sets.count) question sets  •  \(library.data.games.count) saved games")
                    .font(.subheadline)
                    .foregroundStyle(.white.opacity(0.7))
                    .padding(.top, 8)
                VStack(spacing: 12) {
                    NavigationLink {
                        PlayView(openGame: openGame)
                    } label: {
                        homeLink("Play", detail: "Start or resume a game", icon: "play.fill")
                    }
                    NavigationLink {
                        QuestionLibraryView()
                    } label: {
                        homeLink("Question Library", detail: "Create and edit question sets", icon: "books.vertical.fill")
                    }
                }
                .padding(.top, 36)
                Spacer()
            }
            .padding(28)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Color(red: 0.04, green: 0.18, blue: 0.15))
            .navigationBarHidden(true)
            .libraryError($library.errorMessage)
        }
        .tint(Color(red: 0.07, green: 0.30, blue: 0.22))
    }

    private func homeLink(_ title: String, detail: String, icon: String) -> some View {
        HStack(spacing: 16) {
            Image(systemName: icon).font(.title2).frame(width: 32)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(.secondary)
        }
        .padding(20)
        .foregroundStyle(Color(red: 0.07, green: 0.25, blue: 0.19))
        .background(.white, in: RoundedRectangle(cornerRadius: 6))
    }
}

private struct PlayView: View {
    @ObservedObject private var library = QuestionLibrary.shared
    @State private var gameToDelete: SavedGame?
    @State private var error: String?
    let openGame: () -> Void

    var body: some View {
        List {
            Section {
                NavigationLink {
                    NewGameView(openGame: openGame)
                } label: {
                    Label("New Game", systemImage: "plus.circle.fill")
                }
            }
            Section("Saved Games") {
                if library.data.games.isEmpty {
                    Text("No saved games yet.").foregroundStyle(.secondary)
                }
                ForEach(library.data.games.sorted { $0.updatedAt > $1.updatedAt }) { game in
                    Button {
                        do { try GameRuntime.shared.resumeGame(game); openGame() }
                        catch { self.error = error.localizedDescription }
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(game.name).font(.headline)
                            Text("\(game.mainSetName)  ·  \(game.fastSetName)").font(.caption).foregroundStyle(.secondary)
                            Text(game.updatedAt, style: .relative).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    .swipeActions {
                        Button("Delete", role: .destructive) { gameToDelete = game }
                    }
                }
            }
        }
        .navigationTitle("Play")
        .confirmationDialog("Delete this saved game?", isPresented: Binding(get: { gameToDelete != nil }, set: { if !$0 { gameToDelete = nil } }), titleVisibility: .visible) {
            Button("Delete Game", role: .destructive) {
                guard let game = gameToDelete else { return }
                do { try library.deleteGame(game.id) } catch { self.error = error.localizedDescription }
                gameToDelete = nil
            }
        }
        .libraryError($error)
    }
}

private struct NewGameView: View {
    @ObservedObject private var library = QuestionLibrary.shared
    @State private var mainID: UUID?
    @State private var fastID: UUID?
    @State private var name = ""
    @State private var error: String?
    let openGame: () -> Void

    private var mainSets: [QuestionSet] { library.data.sets.filter { $0.kind == .main } }
    private var fastSets: [QuestionSet] { library.data.sets.filter { $0.kind == .fast } }

    var body: some View {
        Form {
            Section("Game") {
                TextField("Game name (optional)", text: $name)
                Picker("Main Game", selection: $mainID) {
                    Text("Choose a set").tag(Optional<UUID>.none)
                    ForEach(mainSets) { set in Text(set.name).tag(Optional(set.id)) }
                }
                Picker("Fast Money", selection: $fastID) {
                    Text("Choose a set").tag(Optional<UUID>.none)
                    ForEach(fastSets) { set in Text(set.name).tag(Optional(set.id)) }
                }
            }
            Section {
                Button("Start Game") {
                    guard let main = mainSets.first(where: { $0.id == mainID }), let fast = fastSets.first(where: { $0.id == fastID }) else { return }
                    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
                    let gameName = trimmed.isEmpty ? "Game \(Date.now.formatted(date: .abbreviated, time: .shortened))" : trimmed
                    do { try GameRuntime.shared.startGame(main: main, fast: fast, name: gameName); openGame() }
                    catch { self.error = error.localizedDescription }
                }
                .disabled(mainID == nil || fastID == nil)
            }
        }
        .navigationTitle("New Game")
        .onAppear {
            if mainID == nil { mainID = mainSets.first?.id }
            if fastID == nil { fastID = fastSets.first?.id }
        }
        .libraryError($error)
    }
}

private struct SetDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var archive: SetArchive

    init(sets: [QuestionSet]) { archive = SetArchive(sets: sets) }
    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else { throw LibraryError.message("The file is empty.") }
        archive = try JSONDecoder().decode(SetArchive.self, from: data)
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return FileWrapper(regularFileWithContents: try encoder.encode(archive))
    }
}

private struct QuestionLibraryView: View {
    @ObservedObject private var library = QuestionLibrary.shared
    @State private var kind: QuestionKind = .main
    @State private var editing: QuestionSet?
    @State private var deleting: QuestionSet?
    @State private var importing = false
    @State private var exporting = false
    @State private var error: String?

    var body: some View {
        List {
            Picker("Question type", selection: $kind) {
                ForEach(QuestionKind.allCases) { type in Text(type.title).tag(type) }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            Section(kind.title) {
                let sets = library.data.sets.filter { $0.kind == kind }
                if sets.isEmpty { Text("No question sets yet.").foregroundStyle(.secondary) }
                ForEach(sets) { set in
                    Button { editing = set } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(set.name).font(.headline)
                            Text(set.kind == .main ? "\(set.questions.count) questions" : "\(set.fastRounds.count) rounds")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .swipeActions {
                        Button("Delete", role: .destructive) { deleting = set }
                    }
                }
            }
            Section {
                Button { editing = QuestionSet(name: "", kind: kind) } label: { Label("Add Question Set", systemImage: "plus.circle") }
                Button { importing = true } label: { Label("Import Sets", systemImage: "square.and.arrow.down") }
                Button { exporting = true } label: { Label("Export All Sets", systemImage: "square.and.arrow.up") }
                    .disabled(library.data.sets.isEmpty)
            }
        }
        .navigationTitle("Question Library")
        .sheet(item: $editing) { set in
            QuestionSetEditor(initialSet: set)
        }
        .confirmationDialog("Delete this question set?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete Set", role: .destructive) {
                guard let set = deleting else { return }
                do { try library.deleteSet(set.id) } catch { self.error = error.localizedDescription }
                deleting = nil
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json, .plainText]) { result in
            do {
                let url = try result.get()
                let accessed = url.startAccessingSecurityScopedResource()
                defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                let bytes = try Data(contentsOf: url)
                let imported = try QuestionSetExchange.decode(bytes, kind: kind, name: url.deletingPathExtension().lastPathComponent)
                var updated = library.data
                updated.sets.append(contentsOf: imported)
                try library.save(updated)
            } catch { self.error = error.localizedDescription }
        }
        .fileExporter(isPresented: $exporting, document: SetDocument(sets: library.data.sets), contentType: .json, defaultFilename: "Family Feud Question Sets") { result in
            if case .failure(let failure) = result { error = failure.localizedDescription }
        }
        .libraryError($error)
    }
}

private struct QuestionSetEditor: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var library = QuestionLibrary.shared
    @State private var set: QuestionSet
    @State private var showingPaste = false
    @State private var error: String?

    init(initialSet: QuestionSet) { _set = State(initialValue: initialSet) }

    var body: some View {
        NavigationStack {
            List {
                Section("Set Name") { TextField("Name", text: $set.name) }
                if set.kind == .main {
                    Section("Questions") {
                        ForEach(set.questions.indices, id: \.self) { index in
                            NavigationLink { QuestionEditor(question: $set.questions[index]) } label: { questionLabel(set.questions[index], number: index + 1) }
                        }
                        .onDelete { set.questions.remove(atOffsets: $0) }
                        .onMove { set.questions.move(fromOffsets: $0, toOffset: $1) }
                        Button { set.questions.append(emptyQuestion()) } label: { Label("Add Question", systemImage: "plus") }
                    }
                } else {
                    ForEach(set.fastRounds.indices, id: \.self) { roundIndex in
                        Section {
                            TextField("Round title (optional)", text: Binding(get: { set.fastRounds[roundIndex].title ?? "" }, set: { set.fastRounds[roundIndex].title = $0 }))
                            ForEach(set.fastRounds[roundIndex].questions.indices, id: \.self) { index in
                                NavigationLink { QuestionEditor(question: $set.fastRounds[roundIndex].questions[index]) } label: { questionLabel(set.fastRounds[roundIndex].questions[index], number: index + 1) }
                            }
                            .onMove { set.fastRounds[roundIndex].questions.move(fromOffsets: $0, toOffset: $1) }
                            Button("Remove Round", role: .destructive) { set.fastRounds.remove(at: roundIndex) }
                        } header: { Text("Round \(roundIndex + 1)") }
                    }
                    Section {
                        Button { set.fastRounds.append(FastRound(title: nil, questions: (0..<5).map { _ in emptyQuestion() })) } label: { Label("Add Round", systemImage: "plus") }
                    }
                }
                Section {
                    Button { showingPaste = true } label: { Label("Paste Questions", systemImage: "doc.on.clipboard") }
                }
            }
            .navigationTitle(set.kind.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("Save") {
                        do { try library.saveSet(set); dismiss() } catch { self.error = error.localizedDescription }
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) { EditButton() }
            }
            .sheet(isPresented: $showingPaste) {
                PasteQuestionsView(kind: set.kind) { questions in
                    if set.kind == .main { set.questions.append(contentsOf: questions) }
                    else {
                        for start in stride(from: 0, to: questions.count, by: 5) {
                            set.fastRounds.append(FastRound(title: nil, questions: Array(questions[start..<(start + 5)])))
                        }
                    }
                }
            }
            .libraryError($error)
        }
    }

    private func emptyQuestion() -> GameQuestion { GameQuestion(question: "", answers: [QuestionAnswer(text: "", points: 0)]) }

    private func questionLabel(_ question: GameQuestion, number: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(question.question.isEmpty ? "Question \(number)" : question.question).foregroundStyle(question.question.isEmpty ? .secondary : .primary)
            Text("\(question.answers.count) answers").font(.caption).foregroundStyle(.secondary)
        }
    }
}

private struct QuestionEditor: View {
    @Binding var question: GameQuestion

    var body: some View {
        Form {
            Section("Question") { TextField("Question", text: $question.question, axis: .vertical) }
            Section("Answers") {
                ForEach(question.answers.indices, id: \.self) { index in
                    HStack {
                        TextField("Answer", text: $question.answers[index].text)
                        TextField("Points", value: $question.answers[index].points, format: .number)
                            .keyboardType(.numberPad).multilineTextAlignment(.trailing).frame(width: 68)
                    }
                }
                .onDelete { question.answers.remove(atOffsets: $0) }
                .onMove { question.answers.move(fromOffsets: $0, toOffset: $1) }
                Button { question.answers.append(QuestionAnswer(text: "", points: 0)) } label: { Label("Add Answer", systemImage: "plus") }
            }
        }
        .navigationTitle("Edit Question")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { EditButton() }
    }
}

private struct PasteQuestionsView: View {
    @Environment(\.dismiss) private var dismiss
    let kind: QuestionKind
    let addQuestions: ([GameQuestion]) -> Void
    @State private var text = ""
    @State private var preview: [GameQuestion]?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                if let preview {
                    ForEach(preview.indices, id: \.self) { index in
                        Section(preview[index].question) {
                            ForEach(preview[index].answers.indices, id: \.self) { answerIndex in
                                let answer = preview[index].answers[answerIndex]
                                HStack { Text(answer.text); Spacer(); Text("\(answer.points)").foregroundStyle(.secondary) }
                            }
                        }
                    }
                } else {
                    Section {
                        TextEditor(text: $text).frame(minHeight: 240)
                            .accessibilityLabel("Questions and answers")
                    } header: { Text("Questions and answers") } footer: { Text("Question?\n- Answer - 30\n- Another answer - 20") }
                }
            }
            .navigationTitle(preview == nil ? "Paste Questions" : "Review Questions")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(preview == nil ? "Cancel" : "Back") { if preview == nil { dismiss() } else { preview = nil } }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button(preview == nil ? "Preview" : "Add") {
                        if let preview { addQuestions(preview); dismiss(); return }
                        do {
                            let parsed = try QuestionListParser.parse(text)
                            if kind == .fast && parsed.count % 5 != 0 { throw LibraryError.message("Fast Money needs five questions per round.") }
                            preview = parsed
                        } catch { self.error = error.localizedDescription }
                    }
                }
            }
            .libraryError($error)
        }
    }
}