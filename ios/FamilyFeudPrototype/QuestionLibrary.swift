import Foundation

struct QuestionAnswer: Codable, Equatable {
    var text: String
    var points: Int
}

struct GameQuestion: Codable, Equatable {
    var question: String
    var answers: [QuestionAnswer]
}

struct FastRound: Codable, Equatable {
    var title: String?
    var questions: [GameQuestion]
}

enum QuestionKind: String, Codable, CaseIterable, Identifiable {
    case main, fast

    var id: String { rawValue }
    var title: String { self == .main ? "Main Game" : "Fast Money" }
}

struct QuestionSet: Codable, Identifiable {
    var id = UUID()
    var name: String
    var kind: QuestionKind
    var questions: [GameQuestion] = []
    var fastRounds: [FastRound] = []

    func validate() throws {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw LibraryError.message("Give this question set a name.")
        }
        let allQuestions: [GameQuestion]
        switch kind {
        case .main:
            guard (1...200).contains(questions.count) else { throw LibraryError.message("Add between 1 and 200 questions.") }
            allQuestions = questions
        case .fast:
            guard (1...200).contains(fastRounds.count), fastRounds.allSatisfy({ $0.questions.count == 5 }) else {
                throw LibraryError.message("Each Fast Money round must have exactly five questions.")
            }
            allQuestions = fastRounds.flatMap(\.questions)
        }
        for (index, question) in allQuestions.enumerated() {
            guard !question.question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                throw LibraryError.message("Question \(index + 1) needs text.")
            }
            let validCount = kind == .main ? (1...8).contains(question.answers.count) : !question.answers.isEmpty
            guard validCount else { throw LibraryError.message("Question \(index + 1) needs \(kind == .main ? "1 to 8 answers" : "at least one answer").") }
            guard question.answers.allSatisfy({
                !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
                $0.points >= 0 && $0.points <= (kind == .fast ? 100 : 9_007_199_254_740_991)
            }) else { throw LibraryError.message("Check the answer text and points for question \(index + 1).") }
        }
    }
}

struct SavedGame: Codable, Identifiable {
    var id = UUID()
    var name: String
    var mainSetName: String
    var fastSetName: String
    var updatedAt = Date()
    var state: Data
}

struct LibraryData: Codable {
    var version = 1
    var sets: [QuestionSet]
    var games: [SavedGame] = []
}

struct SetArchive: Codable {
    var version = 1
    var sets: [QuestionSet]
}

enum QuestionSetExchange {
    static func decode(_ data: Data, kind: QuestionKind, name: String) throws -> [QuestionSet] {
        let decoder = JSONDecoder()
        var imported: [QuestionSet]
        if let archive = try? decoder.decode(SetArchive.self, from: data) {
            guard archive.version == 1 else { throw LibraryError.message("Unsupported question-set file version.") }
            imported = archive.sets
        } else if kind == .main {
            imported = [QuestionSet(name: name, kind: .main, questions: try decoder.decode([GameQuestion].self, from: data))]
        } else if let rounds = try? decoder.decode([FastRound].self, from: data) {
            imported = [QuestionSet(name: name, kind: .fast, fastRounds: rounds)]
        } else if let rounds = try? decoder.decode([[GameQuestion]].self, from: data) {
            imported = [QuestionSet(name: name, kind: .fast, fastRounds: rounds.map { FastRound(title: nil, questions: $0) })]
        } else {
            let questions = try decoder.decode([GameQuestion].self, from: data)
            imported = [QuestionSet(name: name, kind: .fast, fastRounds: [FastRound(title: nil, questions: questions)])]
        }
        guard !imported.isEmpty else { throw LibraryError.message("The file contains no question sets.") }
        for index in imported.indices { imported[index].id = UUID(); try imported[index].validate() }
        return imported
    }
}

enum LibraryError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        if case .message(let message) = self { return message }
        return nil
    }
}

enum QuestionListParser {
    static func parse(_ text: String) throws -> [GameQuestion] {
        let answerPattern = try NSRegularExpression(pattern: #"^(.+?)\s*(?:\((\d+)\s*(?:points?|pts?|%)?\)|(?:\s*:\s*|\s+[-\u2013\u2014]\s*)(\d+)\s*(?:points?|pts?|%)?)\s*$"#, options: .caseInsensitive)
        let prefixPattern = try NSRegularExpression(pattern: #"^(?:[-*\u2022]\s+|\d+[.)]\s+|#{1,6}\s+|[Qq](?:uestion)?\s*:\s*)"#, options: .caseInsensitive)
        var questions: [GameQuestion] = []
        for (lineIndex, rawLine) in text.components(separatedBy: .newlines).enumerated() {
            let line = rawLine.replacingOccurrences(of: "**", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            let range = NSRange(line.startIndex..., in: line)
            let stripped = prefixPattern.stringByReplacingMatches(in: line, range: range, withTemplate: "")
            let strippedRange = NSRange(stripped.startIndex..., in: stripped)
            if let match = answerPattern.firstMatch(in: stripped, range: strippedRange),
               let textRange = Range(match.range(at: 1), in: stripped),
               let pointsRange = Range(match.range(at: 2), in: stripped) ?? Range(match.range(at: 3), in: stripped),
               let points = Int(stripped[pointsRange]) {
                guard !questions.isEmpty else { throw LibraryError.message("Line \(lineIndex + 1): add a question before its answers.") }
                questions[questions.count - 1].answers.append(QuestionAnswer(text: String(stripped[textRange]).trimmingCharacters(in: .whitespaces), points: points))
            } else {
                if (line.hasPrefix("- ") || line.hasPrefix("* ") || line.hasPrefix("\u{2022} ")) && !stripped.hasSuffix("?") {
                    throw LibraryError.message("Line \(lineIndex + 1): answer needs points, such as '- Hat - 30'.")
                }
                if let previous = questions.last, previous.answers.isEmpty {
                    throw LibraryError.message("Line \(lineIndex + 1): the previous question has no answers.")
                }
                questions.append(GameQuestion(question: stripped, answers: []))
            }
        }
        guard !questions.isEmpty, questions.allSatisfy({ !$0.answers.isEmpty }) else {
            throw LibraryError.message("Add a question and at least one answer with points.")
        }
        return questions
    }
}

@MainActor
final class QuestionLibrary: ObservableObject {
    static let shared = QuestionLibrary()
    @Published private(set) var data: LibraryData
    @Published var errorMessage: String?
    private let fileURL: URL
    private var loadFailed = false

    init(fileURL: URL? = nil, defaults: LibraryData? = nil) {
        self.fileURL = fileURL ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("FamilyFeud/library.json")
        if FileManager.default.fileExists(atPath: self.fileURL.path) {
            do {
                let loaded = try JSONDecoder().decode(LibraryData.self, from: Data(contentsOf: self.fileURL))
                guard loaded.version == 1 else { throw LibraryError.message("This library was created by a newer version of the app.") }
                data = loaded
            } catch {
                data = LibraryData(sets: [])
                loadFailed = true
                errorMessage = "Could not open your saved library: \(error.localizedDescription)"
            }
        } else {
            data = defaults ?? Self.bundledDefaults()
        }
    }

    private static func bundledDefaults() -> LibraryData {
        let decoder = JSONDecoder()
        func read<T: Decodable>(_ name: String, as type: T.Type) -> T? {
            guard let url = Bundle.main.url(forResource: name, withExtension: "txt"), let bytes = try? Data(contentsOf: url) else { return nil }
            return try? decoder.decode(type, from: bytes)
        }
        var sets: [QuestionSet] = []
        if let questions = read("2026-12-12", as: [GameQuestion].self) { sets.append(QuestionSet(name: "Christmas 2026", kind: .main, questions: questions)) }
        if let questions = read("questions", as: [GameQuestion].self) { sets.append(QuestionSet(name: "Christmas Questions", kind: .main, questions: questions)) }
        if let rounds = read("fast-money", as: [FastRound].self) { sets.append(QuestionSet(name: "Christmas Fast Money", kind: .fast, fastRounds: rounds)) }
        return LibraryData(sets: sets)
    }

    func save(_ newData: LibraryData) throws {
        guard !loadFailed else { throw LibraryError.message("The original library could not be opened; it has not been overwritten.") }
        let bytes = try JSONEncoder().encode(newData)
        try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try bytes.write(to: fileURL, options: .atomic)
        data = newData
    }

    func saveSet(_ set: QuestionSet) throws {
        try set.validate()
        var updated = data
        if let index = updated.sets.firstIndex(where: { $0.id == set.id }) { updated.sets[index] = set }
        else { updated.sets.append(set) }
        try save(updated)
    }

    func deleteSet(_ id: UUID) throws {
        var updated = data
        updated.sets.removeAll { $0.id == id }
        try save(updated)
    }

    func saveGame(_ game: SavedGame) throws {
        var updated = data
        if let index = updated.games.firstIndex(where: { $0.id == game.id }) { updated.games[index] = game }
        else { updated.games.append(game) }
        try save(updated)
    }

    func deleteGame(_ id: UUID) throws {
        var updated = data
        updated.games.removeAll { $0.id == id }
        try save(updated)
    }
}