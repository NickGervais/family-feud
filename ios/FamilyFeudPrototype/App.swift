import AVFoundation
import SwiftUI
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {}

@MainActor
final class GameState: ObservableObject {
    static let shared = GameState()

    let answers = ["Decorating the tree", "Opening presents", "Holiday dinner", "Seeing family"]
    @Published var revealed: Set<Int> = []
    @Published var connectedDisplays: Set<String> = []
    @Published var soundError: String?

    private var audioEngine: AVAudioEngine?
    private var audioPlayer: AVAudioPlayerNode?

    func playTestSound() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)

            let engine = AVAudioEngine()
            let player = AVAudioPlayerNode()
            let format = engine.mainMixerNode.outputFormat(forBus: 0)
            let frameCount = AVAudioFrameCount(format.sampleRate * 0.4)
            guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount),
                  let channels = buffer.floatChannelData else {
                soundError = "Could not create the test sound."
                return
            }
            buffer.frameLength = frameCount
            for channel in 0..<Int(format.channelCount) {
                for frame in 0..<Int(frameCount) {
                    let time = Double(frame) / format.sampleRate
                    channels[channel][frame] = Float(sin(2 * .pi * 660 * time) * (1 - time / 0.4) * 0.3)
                }
            }
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            try engine.start()
            player.scheduleBuffer(buffer)
            player.play()
            audioEngine = engine
            audioPlayer = player
            soundError = nil
        } catch {
            soundError = "Could not play sound: \(error.localizedDescription)"
        }
    }
}

class PhoneSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(rootView: HostView().environmentObject(GameState.shared))
        self.window = window
        window.makeKeyAndVisible()
    }
}

class TVSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(rootView: BoardView().environmentObject(GameState.shared))
        self.window = window
        window.isHidden = false
        GameState.shared.connectedDisplays.insert(session.persistentIdentifier)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        GameState.shared.connectedDisplays.remove(scene.session.persistentIdentifier)
    }
}

struct HostView: View {
    @EnvironmentObject private var game: GameState

    var body: some View {
        NavigationStack {
            List {
                Section("TV connection") {
                    Label(game.connectedDisplays.isEmpty ? "No separate display detected" : "TV board connected",
                          systemImage: game.connectedDisplays.isEmpty ? "tv.slash" : "tv")
                    Button("Play test sound", systemImage: "speaker.wave.2") {
                        game.playTestSound()
                    }
                    if let error = game.soundError {
                        Text(error).foregroundStyle(.red)
                    }
                }
                Section("What makes the holidays special?") {
                    ForEach(game.answers.indices, id: \.self) { index in
                        Button {
                            game.revealed.insert(index)
                        } label: {
                            HStack {
                                Text(game.answers[index])
                                Spacer()
                                Image(systemName: game.revealed.contains(index) ? "checkmark.circle.fill" : "eye")
                            }
                        }
                        .disabled(game.revealed.contains(index))
                    }
                    Button("Reset board", role: .destructive) {
                        game.revealed.removeAll()
                    }
                }
            }
            .navigationTitle("Display Test")
        }
    }
}

struct BoardView: View {
    @EnvironmentObject private var game: GameState

    var body: some View {
        ZStack {
            Color(red: 0.03, green: 0.20, blue: 0.18).ignoresSafeArea()
            VStack(spacing: 20) {
                Text("FAMILY FEUD")
                    .font(.system(size: 44, weight: .black, design: .rounded))
                    .foregroundStyle(.white)
                Text("What makes the holidays special?")
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.85))
                ForEach(game.answers.indices, id: \.self) { index in
                    HStack {
                        Text("\(index + 1)")
                        Spacer()
                        Text(game.revealed.contains(index) ? game.answers[index] : "?")
                        Spacer()
                    }
                    .font(.title2.bold())
                    .foregroundStyle(.white)
                    .padding(14)
                    .background(Color(red: 0.10, green: 0.37, blue: 0.32), in: RoundedRectangle(cornerRadius: 6))
                }
            }
            .padding(32)
            .frame(maxWidth: 760)
        }
    }
}