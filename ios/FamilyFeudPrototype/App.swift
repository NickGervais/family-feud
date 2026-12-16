import AVFoundation
import JavaScriptCore
import SwiftUI
import UIKit
import WebKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        application.isIdleTimerDisabled = true
        return true
    }
}

class PhoneSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let navigation = UINavigationController()
        let home = UIHostingController(rootView: HomeView { [weak navigation] in
            navigation?.pushViewController(GameViewController(isHost: true), animated: true)
        })
        navigation.setViewControllers([home], animated: false)
        navigation.setNavigationBarHidden(true, animated: false)
        window.rootViewController = navigation
        self.window = window
        window.makeKeyAndVisible()
    }
}

class TVSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = GameViewController(isHost: false)
        self.window = window
        window.isHidden = false
        GameRuntime.shared.displays.insert(session.persistentIdentifier)
        NotificationCenter.default.post(name: .displayChanged, object: nil)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        GameRuntime.shared.displays.remove(scene.session.persistentIdentifier)
        NotificationCenter.default.post(name: .displayChanged, object: nil)
    }
}

extension Notification.Name {
    static let displayChanged = Notification.Name("displayChanged")
    static let gameSaveFailed = Notification.Name("gameSaveFailed")
}

@MainActor
final class GameRuntime: NSObject, WKScriptMessageHandler, WKURLSchemeHandler {
    static let shared = GameRuntime(library: .shared)

    var displays: Set<String> = []
    private var visualDelay: Int {
        UserDefaults.standard.object(forKey: "visualDelay") as? Int ?? 200
    }
    private let context = JSContext()!
    private let library: QuestionLibrary
    private let hosts = NSHashTable<WKWebView>.weakObjects()
    private let boards = NSHashTable<WKWebView>.weakObjects()
    private var timers: [Int: DispatchWorkItem] = [:]
    private var nextTimer = 0
    private var activeGameID: UUID?

    init(library: QuestionLibrary) {
        self.library = library
        super.init()
        context.exceptionHandler = { context, exception in
            context?.exception = exception
            print("Game error: \(exception?.toString() ?? "unknown error")")
        }
        let schedule: @convention(block) (JSValue, Double) -> Int = { [weak self] callback, delay in
            guard let self else { return 0 }
            self.nextTimer += 1
            let id = self.nextTimer
            let task = DispatchWorkItem { [weak self] in
                self?.timers.removeValue(forKey: id)
                callback.call(withArguments: [])
            }
            self.timers[id] = task
            DispatchQueue.main.asyncAfter(deadline: .now() + max(0, delay) / 1000, execute: task)
            return id
        }
        let cancel: @convention(block) (Int) -> Void = { [weak self] id in
            self?.timers.removeValue(forKey: id)?.cancel()
        }
        let broadcast: @convention(block) () -> Void = { [weak self] in
            DispatchQueue.main.async {
                self?.persistCurrentGame()
                self?.sendStates()
            }
        }
        context.setObject(schedule, forKeyedSubscript: "setTimeout" as NSString)
        context.setObject(cancel, forKeyedSubscript: "clearTimeout" as NSString)
        context.setObject(broadcast, forKeyedSubscript: "iosBroadcast" as NSString)
        context.setObject(loadJSON("2026-12-12"), forKeyedSubscript: "mainQuestions" as NSString)
        context.setObject(loadJSON("fast-money"), forKeyedSubscript: "fastMoneyQuestions" as NSString)
        context.evaluateScript(loadText("fast-money", extension: "js"))
        context.evaluateScript(loadText("server", extension: "js"))
    }

    private func loadText(_ name: String, extension fileExtension: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: fileExtension),
              let text = try? String(contentsOf: url, encoding: .utf8) else {
            fatalError("Missing bundled resource: \(name).\(fileExtension)")
        }
        return text
    }

    private func loadJSON(_ name: String) -> Any {
        let data = Data(loadText(name, extension: "txt").utf8)
        guard let value = try? JSONSerialization.jsonObject(with: data) else {
            fatalError("Invalid bundled questions: \(name)")
        }
        return value
    }

    func startGame(main: QuestionSet, fast: QuestionSet, name: String) throws {
        try main.validate()
        try fast.validate()
        guard main.kind == .main, fast.kind == .fast else { throw LibraryError.message("Choose a main game and a Fast Money set.") }
        context.setObject(try jsonObject(main.questions), forKeyedSubscript: "newMainQuestions" as NSString)
        context.setObject(try jsonObject(fast.fastRounds), forKeyedSubscript: "newFastRounds" as NSString)
        context.setObject(main.name, forKeyedSubscript: "newSetName" as NSString)
        activeGameID = nil
        context.exception = nil
        context.evaluateScript("iosGame.startGame(newMainQuestions, newFastRounds, newSetName)")
        if let exception = context.exception { throw LibraryError.message(exception.toString()) }
        let game = SavedGame(name: name, mainSetName: main.name, fastSetName: fast.name, state: try gameState())
        try library.saveGame(game)
        activeGameID = game.id
    }

    func resumeGame(_ game: SavedGame) throws {
        let saved = try JSONSerialization.jsonObject(with: game.state)
        context.setObject(saved, forKeyedSubscript: "savedGame" as NSString)
        context.exception = nil
        context.evaluateScript("iosGame.restoreGame(savedGame)")
        if let exception = context.exception { throw LibraryError.message(exception.toString()) }
        activeGameID = game.id
    }

    private func jsonObject<T: Encodable>(_ value: T) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
    }

    private func gameState() throws -> Data {
        guard let json = context.evaluateScript("JSON.stringify(iosGame.exportGame())")?.toString(), let data = json.data(using: .utf8) else {
            throw LibraryError.message("Could not save this game.")
        }
        return data
    }

    func performAction(_ action: Any) throws {
        guard JSONSerialization.isValidJSONObject(action),
              let data = try? JSONSerialization.data(withJSONObject: action),
              let json = String(data: data, encoding: .utf8) else {
            throw LibraryError.message("Invalid game action.")
        }
        context.exception = nil
        context.evaluateScript("iosGame.applyAction(\(json)); iosGame.broadcast();")
        if let exception = context.exception { throw LibraryError.message(exception.toString()) }
        persistCurrentGame()
    }

    private func persistCurrentGame() {
        guard let activeGameID, var game = library.data.games.first(where: { $0.id == activeGameID }) else { return }
        do {
            let state = try gameState()
            guard state != game.state else { return }
            game.state = state
            game.updatedAt = Date()
            try library.saveGame(game)
            if library.errorMessage?.hasPrefix("Could not save game progress:") == true { library.errorMessage = nil }
        } catch {
            let message = "Could not save game progress: \(error.localizedDescription)"
            if library.errorMessage == nil { NotificationCenter.default.post(name: .gameSaveFailed, object: message) }
            library.errorMessage = message
        }
    }

    func makeWebView(isHost: Bool) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(self, forURLScheme: "feud")
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.allowsInlineMediaPlayback = true
        configuration.userContentController.add(self, name: "feud")
        configuration.userContentController.addUserScript(WKUserScript(source: loadText("bridge", extension: "js"), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let webView = WKWebView(frame: .zero, configuration: configuration)
        if !isHost { webView.scrollView.contentInsetAdjustmentBehavior = .never }
        if isHost { hosts.add(webView) } else { boards.add(webView) }
        let fastMoney = context.evaluateScript("iosGame.snapshot(true).view === 'fast-money'")?.toBool() == true
        let address = isHost ? (fastMoney ? "feud://game/fast-money/host" : "feud://game/host") : "feud://game/"
        webView.load(URLRequest(url: URL(string: address)!))
        return webView
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let webView = message.webView, let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        if type == "ready" {
            webView.evaluateJavaScript("window.__feudSetVisualDelay(\(visualDelay))")
            sendState(to: webView, isHost: hosts.contains(webView))
            return
        }
        if type == "visualDelay", hosts.contains(webView), let value = body["value"] as? Int, (0...1500).contains(value) {
            UserDefaults.standard.set(value, forKey: "visualDelay")
            (hosts.allObjects + boards.allObjects).forEach { $0.evaluateJavaScript("window.__feudSetVisualDelay(\(value))") }
            return
        }
        guard type == "action", let id = body["id"] as? Int else { return }
        var error: String?
        if !hosts.contains(webView) {
            error = "Only the host can control the game."
        } else if let action = body["action"] {
            do { try performAction(action) } catch let failure { error = failure.localizedDescription }
        } else {
            error = "Invalid game action."
        }
        let reply = jsonLiteral(error as Any? ?? NSNull())
        webView.evaluateJavaScript("window.__feudReply(\(id), \(reply))")
    }

    private func jsonLiteral(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return text
    }

    private func sendStates() {
        hosts.allObjects.forEach { sendState(to: $0, isHost: true) }
        boards.allObjects.forEach { sendState(to: $0, isHost: false) }
    }

    private func sendState(to webView: WKWebView, isHost: Bool) {
        guard let json = context.evaluateScript("JSON.stringify(iosGame.snapshot(\(isHost)))")?.toString() else { return }
        webView.evaluateJavaScript("window.__feudDeliver && window.__feudDeliver(\(json))")
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        let files: [String: (String, String)] = [
            "/": ("index.html", "text/html"), "/host": ("index.html", "text/html"),
            "/fast-money": ("fast-money.html", "text/html"), "/fast-money/host": ("fast-money.html", "text/html"),
            "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css"),
            "/fast-money.js": ("fast-money-client.js", "text/javascript"), "/fast-money.css": ("fast-money.css", "text/css"),
            "/audio/correct.mp3": ("correct.mp3", "audio/mpeg"), "/audio/wrong.mp3": ("wrong.mp3", "audio/mpeg"),
            "/audio/intro.mp3": ("intro.mp3", "audio/mpeg"), "/audio/review.mp3": ("review.mp3", "audio/mpeg"),
            "/audio/round-win.mp3": ("round-win.mp3", "audio/mpeg"),
            "/round-light.svg": ("round-light.svg", "image/svg+xml"), "/garland.svg": ("garland.svg", "image/svg+xml"),
            "/garland-vertical.svg": ("garland-vertical.svg", "image/svg+xml")
        ]
        guard url.host == "game", let (name, mimeType) = files[url.path],
              let resource = Bundle.main.url(forResource: name, withExtension: nil),
              let data = try? Data(contentsOf: resource) else {
            urlSchemeTask.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist))
            return
        }
        let response = URLResponse(url: url, mimeType: mimeType, expectedContentLength: data.count, textEncodingName: mimeType == "audio/mpeg" ? nil : "utf-8")
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

final class GameViewController: UIViewController, WKUIDelegate {
    private let isHost: Bool
    private let statusLabel = UILabel()
    private var webView: WKWebView!

    init(isHost: Bool) {
        self.isHost = isHost
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.06, green: 0.18, blue: 0.16, alpha: 1)
        webView = GameRuntime.shared.makeWebView(isHost: isHost)
        webView.uiDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        if isHost {
            statusLabel.translatesAutoresizingMaskIntoConstraints = false
            statusLabel.font = .preferredFont(forTextStyle: .caption1)
            statusLabel.textAlignment = .center
            statusLabel.textColor = .white
            view.addSubview(statusLabel)
            NSLayoutConstraint.activate([
                statusLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
                statusLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                statusLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                statusLabel.heightAnchor.constraint(equalToConstant: 28),
                webView.topAnchor.constraint(equalTo: statusLabel.bottomAnchor)
            ])
            NotificationCenter.default.addObserver(self, selector: #selector(updateStatus), name: .displayChanged, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(showSaveError(_:)), name: .gameSaveFailed, object: nil)
            updateStatus()
        } else {
            webView.topAnchor.constraint(equalTo: view.topAnchor).isActive = true
        }
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        if isHost {
            title = "Host"
            let appearance = UINavigationBarAppearance()
            appearance.configureWithOpaqueBackground()
            appearance.backgroundColor = UIColor(red: 0.06, green: 0.18, blue: 0.16, alpha: 1)
            appearance.titleTextAttributes = [.foregroundColor: UIColor.white]
            navigationController?.navigationBar.standardAppearance = appearance
            navigationController?.navigationBar.scrollEdgeAppearance = appearance
            navigationController?.navigationBar.tintColor = .white
            navigationController?.navigationBar.barStyle = .black
            navigationController?.setNavigationBarHidden(false, animated: animated)
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if isHost { navigationController?.setNavigationBarHidden(true, animated: animated) }
    }

    @objc private func updateStatus() {
        statusLabel.text = GameRuntime.shared.displays.isEmpty ? "No TV connected" : "TV board connected"
    }

    @objc private func showSaveError(_ notification: Notification) {
        guard isViewLoaded, view.window != nil, presentedViewController == nil,
              let message = notification.object as? String else { return }
        let alert = UIAlertController(title: "Game Not Saved", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Confirm", style: .destructive) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}