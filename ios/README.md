# iPhone app

The iPhone app runs the game locally, with host controls on the phone and a separate board on an external display. It includes saved games and a question library for the main game and Fast Money; it does not need the Node server.

1. Open `FamilyFeudPrototype.xcodeproj` in Xcode and select the `FamilyFeudPrototype` scheme. The simulator can run without code signing.
2. To install on an iPhone running iOS 16.4 or newer, select it as the run destination. Under Signing & Capabilities, select your Apple development team and, if necessary, change the bundle identifier to a unique one. Each Mac needs access to a suitable signing identity; signing on another Mac does not automatically configure this one.
3. Run the app and connect the phone to a TV using AirPlay or a compatible video adapter. Confirm the phone says **TV board connected** and the TV shows the board rather than the host controls.

Choose **Play** to start a game with named question sets or resume a saved game. Progress is saved on the phone. The Question Library includes the existing sets, lets you edit or add sets, and can import or export JSON sets for backup. Pasted lists use a question followed by answers with points, such as `- Hat - 30`; Fast Money rounds need five questions each. Deleting the app removes its local games and library, so export sets you want to keep.

Keep the app open during a game. Some connections may mirror the phone instead of providing a separate display; mirroring exposes the answers, so disconnect it before playing. Sound effects are bundled with the app.

The project is generated from `project.yml` with `xcodegen generate` when changing project configuration. Opening the existing Xcode project does not require XcodeGen. Run the iOS tests from the `FamilyFeudPrototype` scheme in Xcode.