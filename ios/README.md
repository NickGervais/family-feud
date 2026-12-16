# iPhone app

The iPhone app runs the game locally, with host controls on the phone and a separate board on an external display. It includes the main game, Fast Money, and question-file import; it does not need the Node server.

1. Open `FamilyFeudPrototype.xcodeproj` in Xcode and select the `FamilyFeudPrototype` scheme. The simulator can run without code signing.
2. To install on an iPhone running iOS 16.4 or newer, select it as the run destination. Under Signing & Capabilities, select your Apple development team and, if necessary, change the bundle identifier to a unique one. Each Mac needs access to a suitable signing identity; signing on another Mac does not automatically configure this one.
3. Run the app and connect the phone to a TV using AirPlay or a compatible video adapter. Confirm the phone says **TV board connected** and the TV shows the board rather than the host controls.

Keep the app open during a game. Some connections may mirror the phone instead of providing a separate display; mirroring exposes the answers, so disconnect it before playing. Sound effects stream from the same external soundboard as the web game and need an internet connection. Game state is in memory and resets when the app is restarted.

The project is generated from `project.yml` with `xcodegen generate` when changing project configuration. Opening the existing Xcode project does not require XcodeGen. Run the iOS tests from the `FamilyFeudPrototype` scheme in Xcode.