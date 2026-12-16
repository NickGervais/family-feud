import XCTest
import WebKit
@testable import FamilyFeudPrototype

final class GameBridgeTests: XCTestCase {
    private var window: UIWindow!
    private var host: WKWebView!
    private var board: WKWebView!

    @MainActor
    func testQuestionLibraryParsesAndPersistsSets() async throws {
        let questions = try QuestionListParser.parse("1. Name something on a snowman.\n- Carrot (46 points)\n- Hat - 28%\n\n**Question:** Name a color.\n\u{2022} Red: 50 pts")
        XCTAssertEqual(questions.count, 2)
        XCTAssertEqual(questions[0].answers, [QuestionAnswer(text: "Carrot", points: 46), QuestionAnswer(text: "Hat", points: 28)])
        XCTAssertEqual(questions[1].answers[0].points, 50)
        XCTAssertThrowsError(try QuestionListParser.parse("Question?\n- Answer without points"))
        XCTAssertEqual(try QuestionListParser.parse("- Name a color?\n  - Red - 50").first?.question, "Name a color?")
        let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("library.json")
        defer { try? FileManager.default.removeItem(at: fileURL.deletingLastPathComponent()) }
        let library = QuestionLibrary(fileURL: fileURL, defaults: LibraryData(sets: []))
        let set = QuestionSet(name: "My Game", kind: .main, questions: questions)
        try library.saveSet(set)
        let reopened = QuestionLibrary(fileURL: fileURL, defaults: LibraryData(sets: []))
        XCTAssertEqual(reopened.data.sets.first?.questions, questions)
        XCTAssertEqual(reopened.data.sets.first?.name, "My Game")
        XCTAssertThrowsError(try QuestionSet(name: "Fast", kind: .fast, fastRounds: [FastRound(title: nil, questions: questions)]).validate())
        let archive = try JSONEncoder().encode(SetArchive(sets: [set]))
        let imported = try QuestionSetExchange.decode(archive, kind: .fast, name: "Imported")
        XCTAssertEqual(imported.first?.questions, questions)
        XCTAssertNotEqual(imported.first?.id, set.id)
        let mainData = try Data(contentsOf: XCTUnwrap(Bundle.main.url(forResource: "2026-12-12", withExtension: "txt")))
        XCTAssertEqual(try QuestionSetExchange.decode(mainData, kind: .main, name: "Main").first?.questions.count, 29)
        let fastData = try Data(contentsOf: XCTUnwrap(Bundle.main.url(forResource: "fast-money", withExtension: "txt")))
        XCTAssertEqual(try QuestionSetExchange.decode(fastData, kind: .fast, name: "Fast").first?.fastRounds.count, 3)
        let flatRound = Array(repeating: questions[0], count: 5)
        let nestedData = try JSONEncoder().encode([flatRound])
        XCTAssertEqual(try QuestionSetExchange.decode(nestedData, kind: .fast, name: "Fast").first?.fastRounds[0].questions, flatRound)
        XCTAssertThrowsError(try QuestionSetExchange.decode(Data("{}".utf8), kind: .main, name: "Invalid"))
        let corrupt = Data("invalid saved data".utf8)
        try corrupt.write(to: fileURL)
        let protected = QuestionLibrary(fileURL: fileURL, defaults: LibraryData(sets: []))
        XCTAssertNotNil(protected.errorMessage)
        XCTAssertThrowsError(try protected.saveSet(set))
        XCTAssertEqual(try Data(contentsOf: fileURL), corrupt)
    }

    @MainActor
    func testSavedGamesResumeIndependentlyAfterReload() async throws {
        let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("library.json")
        defer { try? FileManager.default.removeItem(at: fileURL.deletingLastPathComponent()) }
        let library = QuestionLibrary(fileURL: fileURL, defaults: LibraryData(sets: []))
        let question = GameQuestion(question: "Question?", answers: [QuestionAnswer(text: "Answer", points: 42)])
        var main = QuestionSet(name: "Main", kind: .main, questions: [question])
        let fast = QuestionSet(name: "Fast", kind: .fast, fastRounds: [FastRound(title: "Round", questions: Array(repeating: question, count: 5))])
        try library.saveSet(main)
        try library.saveSet(fast)
        let runtime = GameRuntime(library: library)
        try runtime.startGame(main: main, fast: fast, name: "First")
        try runtime.performAction(["type": "reveal", "index": 0])
        try runtime.performAction(["type": "award", "team": 0])
        try runtime.performAction(["type": "fastSetText", "player": 0, "index": 0, "text": "First answer"])
        try runtime.performAction(["type": "fastRevealAnswer", "player": 0, "index": 0])
        main.questions[0].answers[0].text = "Edited later"
        try library.saveSet(main)
        try runtime.startGame(main: main, fast: fast, name: "Second")
        try runtime.performAction(["type": "strike"])

        let reloaded = QuestionLibrary(fileURL: fileURL, defaults: LibraryData(sets: []))
        XCTAssertEqual(reloaded.data.games.count, 2)
        let first = try XCTUnwrap(reloaded.data.games.first { $0.name == "First" })
        let resumed = GameRuntime(library: reloaded)
        try resumed.resumeGame(first)
        try resumed.performAction(["type": "strike"])
        let restored = try XCTUnwrap(reloaded.data.games.first { $0.id == first.id })
        let saved = try XCTUnwrap(JSONSerialization.jsonObject(with: restored.state) as? [String: Any])
        let rounds = try XCTUnwrap(saved["rounds"] as? [[String: Any]])
        let answers = try XCTUnwrap(rounds[0]["answers"] as? [[String: Any]])
        XCTAssertEqual(answers[0]["text"] as? String, "Answer")
        XCTAssertEqual(saved["scores"] as? [Int], [42, 0])
        XCTAssertEqual(saved["revealed"] as? [Int], [0])
        XCTAssertEqual(saved["strikes"] as? Int, 1)
        let fastState = try XCTUnwrap(saved["fastMoney"] as? [String: Any])
        let players = try XCTUnwrap(fastState["roundPlayers"] as? [[[[String: Any]]]])
        XCTAssertEqual(players[0][0][0]["text"] as? String, "First answer")
        XCTAssertEqual(players[0][0][0]["answerRevealed"] as? Bool, true)
        let second = try XCTUnwrap(reloaded.data.games.first { $0.name == "Second" })
        let secondState = try XCTUnwrap(JSONSerialization.jsonObject(with: second.state) as? [String: Any])
        XCTAssertEqual(secondState["scores"] as? [Int], [0, 0])
        XCTAssertEqual(secondState["strikes"] as? Int, 1)
    }

    override func setUp() {
        super.setUp()
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.session.role == .windowApplication }) else {
            XCTFail("No simulator window scene")
            return
        }
        window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 960, height: 540)
        let controller = UIViewController()
        window.rootViewController = controller
        MainActor.assumeIsolated {
            host = GameRuntime.shared.makeWebView(isHost: true)
            board = GameRuntime.shared.makeWebView(isHost: false)
        }
        host.frame = controller.view.bounds
        board.frame = CGRect(x: 0, y: 0, width: 960, height: 540)
        controller.view.addSubview(host)
        controller.view.addSubview(board)
        window.makeKeyAndVisible()
    }

    override func tearDown() {
        window.isHidden = true
        host = nil
        board = nil
        window = nil
        super.tearDown()
    }

    private func waitFor(_ expression: String, in webView: WKWebView) {
        let ready = expectation(description: expression)
        var active = true
        func check() {
            webView.evaluateJavaScript(expression) { value, _ in
                guard active else { return }
                if value as? Bool == true {
                    ready.fulfill()
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1, execute: check)
                }
            }
        }
        check()
        wait(for: [ready], timeout: 10)
        active = false
    }

    private func execute(_ script: String, in webView: WKWebView) {
        let completed = expectation(description: "Execute JavaScript")
        webView.evaluateJavaScript("\(script); void 0") { _, error in
            XCTAssertNil(error)
            completed.fulfill()
        }
        wait(for: [completed], timeout: 5)
    }

    private func verifyStageFits() {
        waitFor("(() => { const rect = document.querySelector('.app, .fast-app').getBoundingClientRect(); return rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1 })()", in: board)
    }

    private func captureBoard(_ name: String) {
        waitFor("document.getAnimations().every(animation => animation.playState === 'finished')", in: board)
        execute("window.captureReady = false; requestAnimationFrame(() => requestAnimationFrame(() => { window.captureReady = true }))", in: board)
        waitFor("window.captureReady === true", in: board)
        let captured = expectation(description: "Capture TV board")
        let configuration = WKSnapshotConfiguration()
        configuration.snapshotWidth = 1280
        board.takeSnapshot(with: configuration) { image, error in
            XCTAssertNil(error)
            if let image {
                let attachment = XCTAttachment(image: image)
                attachment.name = name
                attachment.lifetime = .keepAlways
                self.add(attachment)
            }
            captured.fulfill()
        }
        wait(for: [captured], timeout: 5)
    }

    func testHostActionsUpdatePublicBoardAndFastMoney() {
        waitFor("document.querySelectorAll('#board .answer').length > 0", in: host)
        waitFor("document.querySelectorAll('#board .answer').length > 0", in: board)
        waitFor("innerWidth === 960 && innerHeight === 540 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.85", in: board)
        verifyStageFits()
        board.frame.size = CGSize(width: 640, height: 360)
        waitFor("innerWidth === 640 && innerHeight === 360 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.8", in: board)
        verifyStageFits()
        board.frame.size = CGSize(width: 1280, height: 720)
        waitFor("innerWidth === 1280 && innerHeight === 720 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.85", in: board)
        verifyStageFits()
        captureBoard("Main TV Board 720p")
        board.frame.size = CGSize(width: 1920, height: 1080)
        waitFor("innerWidth === 1920 && innerHeight === 1080 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.9", in: board)
        verifyStageFits()
        captureBoard("Main TV Board 1080p")
        board.frame.size = CGSize(width: 3840, height: 2160)
        waitFor("innerWidth === 3840 && innerHeight === 2160 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.9", in: board)
        verifyStageFits()
        captureBoard("Main TV Board 4K")
        board.frame.size = CGSize(width: 960, height: 540)
        waitFor("innerWidth === 960 && innerHeight === 540", in: board)
        waitFor("Object.values(audioBySound).every(track => track.readyState >= 2 && Number.isFinite(track.duration) && track.duration > 0)", in: board)
        execute("audioBySound.correct.play().then(() => { window.localAudioPlaying = true; audioBySound.correct.pause() }).catch(error => { window.localAudioError = error.message })", in: board)
        waitFor("window.localAudioPlaying === true", in: board)
        waitFor("document.querySelector('#tv-sync-delay') !== null", in: host)
        execute("document.querySelector('#tv-sync-delay').value = '400'; document.querySelector('#tv-sync-delay').dispatchEvent(new Event('input', {bubbles:true}))", in: host)
        waitFor("window.__feudVisualDelay === 400", in: board)
        execute("window.testAudioCount = 0; window.playTime = 0; window.visibleTime = 0; new MutationObserver(() => { if (document.querySelector('#board .answer-text').textContent === 'Carrot (nose)') window.visibleTime = performance.now() }).observe(document.querySelector('#board'), {subtree:true, childList:true, characterData:true}); audioBySound.correct.play = () => { window.testAudioCount++; window.playTime = performance.now(); return Promise.resolve() }", in: board)
        waitFor("Object.values(audioBySound).every(track => track.preload === 'auto')", in: board)
        waitFor("document.querySelector('#board .answer-text').textContent !== 'Carrot (nose)'", in: board)
        execute("document.querySelector('#board .answer').click()", in: host)
        waitFor("document.querySelector('#board .answer-text').textContent === 'Carrot (nose)'", in: board)
        waitFor("document.querySelector('#bank').textContent === '46'", in: host)
        waitFor("window.testAudioCount === 1 && audio === audioBySound.correct", in: board)
        waitFor("window.visibleTime - window.playTime >= 300", in: board)
        execute("document.querySelector('#team-one-name').value = 'MMMMMMMMMMMMMMMMMMMM'; document.querySelector('#team-one-name').dispatchEvent(new Event('change', {bubbles:true}))", in: host)
        waitFor("document.querySelector('#team-one-name').value === 'MMMMMMMMMMMMMMMMMMMM'", in: board)
        waitFor("(() => { const input = document.querySelector('#team-one-name'); const style = getComputedStyle(input); const context = document.createElement('canvas').getContext('2d'); context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`; return context.measureText(input.value).width <= input.clientWidth })()", in: board)
        execute("window.order = []; window.__feudScheduleVisual(() => window.order.push('first')); window.__feudSetVisualDelay(0); window.__feudScheduleVisual(() => window.order.push('second'))", in: board)
        waitFor("window.order.join(',') === 'first,second'", in: board)
        execute("document.querySelector('#tv-sync-delay').value = '200'; document.querySelector('#tv-sync-delay').dispatchEvent(new Event('input', {bubbles:true}))", in: host)
        waitFor("window.__feudVisualDelay === 200", in: board)
        captureBoard("Main TV Board")

        execute("fetch('/api/action', {method:'POST', body:JSON.stringify({type:'strike'})}).then(response => response.text()).then(text => window.denied = text)", in: board)
        waitFor("window.denied === 'Only the host can control the game.'", in: board)

        execute("document.querySelector('#fast-money-link').click()", in: host)
        waitFor("location.pathname === '/fast-money/host' && document.querySelectorAll('.player-panel').length === 2", in: host)
        waitFor("document.querySelector('.player-panel .answer-row:last-of-type').nextElementSibling.id === 'player-one-visibility'", in: host)
        waitFor("document.querySelectorAll('#player-one-visibility').length === 1", in: host)
        waitFor("document.querySelector('#tv-sync-delay').value === '200'", in: host)
        waitFor("location.pathname === '/fast-money' && document.querySelectorAll('.tv-row').length === 5", in: board)
        waitFor("document.querySelector('.board-frame').getBoundingClientRect().height >= innerHeight * 0.75", in: board)
        verifyStageFits()
        waitFor("Object.values(audioBySound).every(track => track.preload === 'auto')", in: board)
        waitFor("Object.values(audioBySound).every(track => track.readyState >= 2 && Number.isFinite(track.duration) && track.duration > 0)", in: board)
        captureBoard("Fast Money TV Board")
        execute("document.querySelector('.timer-controls button').click()", in: host)
        waitFor("!document.querySelector('#tv-timer').hidden && document.querySelector('#tv-timer-value').textContent === '20'", in: board)
        execute("window.timerSyncStart = performance.now(); window.__feudDeliver({view:'fast-money', fastMoney:{...state, timer:{...state.timer, running:true, started:true, remainingMs:1000}}})", in: board)
        waitFor("state.timer.running && timerReceivedAt - window.timerSyncStart >= 150", in: board)
        execute("document.querySelector('#answer-0-0').value = 'Christmas'; document.querySelector('#answer-0-0').dispatchEvent(new Event('change', {bubbles:true}))", in: host)
        waitFor("!document.querySelector('.reveal-actions button').disabled", in: host)
        execute("window.fastPlayAt = 0; window.fastVisibleAt = 0; new MutationObserver(() => { if (document.querySelector('.tv-answer').textContent === 'Christmas') window.fastVisibleAt = performance.now() }).observe(document.querySelector('#tv-rows'), {subtree:true, childList:true, characterData:true}); audioBySound.review.play = () => { window.fastPlayAt = performance.now(); return Promise.resolve() }", in: board)
        execute("document.querySelector('.reveal-actions button').click()", in: host)
        waitFor("document.querySelector('.tv-answer').textContent === 'Christmas'", in: board)
        waitFor("window.fastPlayAt > 0 && window.fastVisibleAt - window.fastPlayAt >= 100", in: board)
        execute("document.querySelector('#player-one-visibility').click()", in: host)
        waitFor("document.querySelector('#player-one-visibility').getAttribute('aria-pressed') === 'true'", in: host)
        waitFor("document.querySelector('.tv-answer').textContent === ''", in: board)
        execute("document.querySelector('#player-one-visibility').click()", in: host)
        waitFor("document.querySelector('#player-one-visibility').getAttribute('aria-pressed') === 'false'", in: host)
        waitFor("document.querySelector('.tv-answer').textContent === 'Christmas'", in: board)
        for (width, height) in [(1280, 720), (1920, 1080), (3840, 2160)] {
            board.frame.size = CGSize(width: width, height: height)
            waitFor("innerWidth === \(width) && innerHeight === \(height)", in: board)
            verifyStageFits()
            captureBoard("Fast Money \(width)x\(height)")
        }
        board.frame.size = CGSize(width: 960, height: 540)
        waitFor("innerWidth === 960 && innerHeight === 540", in: board)
        execute("document.querySelector('#main-link').click()", in: host)
        waitFor("location.pathname === '/host' && document.querySelector('#bank').textContent === '46'", in: host)
        waitFor("location.pathname === '/' && document.querySelector('#board .answer-text').textContent === 'Carrot (nose)'", in: board)
        execute("fetch('/api/action', {method:'POST', body:JSON.stringify({type:'round', index:-1})}).then(response => response.text()).then(text => window.invalidAction = text)", in: host)
        waitFor("window.invalidAction && window.invalidAction.includes('Invalid round')", in: host)
        execute("document.querySelector('#strike').click()", in: host)
        waitFor("document.querySelector('#strike-indicators').textContent.startsWith('×')", in: board)
        execute("const input = document.querySelector('#file-input'); Object.defineProperty(input, 'files', {configurable:true, value:[new File([JSON.stringify([{question:'Custom question', answers:[{text:'Custom answer', points:42}]}])], 'custom.json')]}); input.dispatchEvent(new Event('change', {bubbles:true}))", in: host)
        waitFor("document.querySelector('#question').textContent === 'Custom question'", in: host)
        waitFor("document.querySelectorAll('#board .answer').length === 1 && document.querySelector('#bank').textContent === '0'", in: board)
    }
}