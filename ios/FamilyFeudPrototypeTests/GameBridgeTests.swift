import XCTest
import WebKit
@testable import FamilyFeudPrototype

final class GameBridgeTests: XCTestCase {
    private var window: UIWindow!
    private var host: WKWebView!
    private var board: WKWebView!

    override func setUp() {
        super.setUp()
        window = UIWindow(frame: UIScreen.main.bounds)
        let controller = UIViewController()
        window.rootViewController = controller
        host = GameRuntime.shared.makeWebView(isHost: true)
        board = GameRuntime.shared.makeWebView(isHost: false)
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

    func testHostActionsUpdatePublicBoardAndFastMoney() {
        waitFor("document.querySelectorAll('#board .answer').length > 0", in: host)
        waitFor("document.querySelectorAll('#board .answer').length > 0", in: board)
        waitFor("innerWidth === 960 && innerHeight === 540 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.85", in: board)
        waitFor("document.documentElement.scrollHeight <= innerHeight + 2 && document.documentElement.scrollWidth <= innerWidth + 2", in: board)
        board.frame.size = CGSize(width: 640, height: 360)
        waitFor("innerWidth === 640 && innerHeight === 360 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.8", in: board)
        waitFor("document.documentElement.scrollHeight <= innerHeight + 2 && document.documentElement.scrollWidth <= innerWidth + 2", in: board)
        board.frame.size = CGSize(width: 1920, height: 1080)
        waitFor("innerWidth === 1920 && innerHeight === 1080 && document.querySelector('.board-wrap').getBoundingClientRect().height >= innerHeight * 0.9", in: board)
        waitFor("document.documentElement.scrollHeight <= innerHeight + 2 && document.documentElement.scrollWidth <= innerWidth + 2", in: board)
        board.frame.size = CGSize(width: 960, height: 540)
        waitFor("innerWidth === 960 && innerHeight === 540", in: board)
        waitFor("Object.values(audioBySound).every(track => track.readyState >= 2 && Number.isFinite(track.duration) && track.duration > 0)", in: board)
        execute("audioBySound.correct.play().then(() => { window.localAudioPlaying = true; audioBySound.correct.pause() }).catch(error => { window.localAudioError = error.message })", in: board)
        waitFor("window.localAudioPlaying === true", in: board)
        execute("window.testAudioCount = 0; audioBySound.correct.play = () => { window.testAudioCount++; return Promise.resolve() }", in: board)
        waitFor("Object.values(audioBySound).every(track => track.preload === 'auto')", in: board)
        waitFor("document.querySelector('#board .answer-text').textContent !== 'Carrot (nose)'", in: board)
        execute("document.querySelector('#board .answer').click()", in: host)
        waitFor("document.querySelector('#board .answer-text').textContent === 'Carrot (nose)'", in: board)
        waitFor("document.querySelector('#bank').textContent === '46'", in: host)
        waitFor("window.testAudioCount === 1 && audio === audioBySound.correct", in: board)

        execute("fetch('/api/action', {method:'POST', body:JSON.stringify({type:'strike'})}).then(response => response.text()).then(text => window.denied = text)", in: board)
        waitFor("window.denied === 'Only the host can control the game.'", in: board)

        execute("document.querySelector('#fast-money-link').click()", in: host)
        waitFor("location.pathname === '/fast-money/host' && document.querySelectorAll('.player-panel').length === 2", in: host)
        waitFor("location.pathname === '/fast-money' && document.querySelectorAll('.tv-row').length === 5", in: board)
        waitFor("document.querySelector('.board-frame').getBoundingClientRect().height >= innerHeight * 0.75 && document.documentElement.scrollHeight <= innerHeight + 2", in: board)
        waitFor("Object.values(audioBySound).every(track => track.preload === 'auto')", in: board)
        waitFor("Object.values(audioBySound).every(track => track.readyState >= 2 && Number.isFinite(track.duration) && track.duration > 0)", in: board)
        execute("document.querySelector('.timer-controls button').click()", in: host)
        waitFor("!document.querySelector('#tv-timer').hidden && document.querySelector('#tv-timer-value').textContent === '20'", in: board)
        execute("document.querySelector('#answer-0-0').value = 'Christmas'; document.querySelector('#answer-0-0').dispatchEvent(new Event('change', {bubbles:true}))", in: host)
        waitFor("!document.querySelector('.reveal-actions button').disabled", in: host)
        execute("document.querySelector('.reveal-actions button').click()", in: host)
        waitFor("document.querySelector('.tv-answer').textContent === 'Christmas'", in: board)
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