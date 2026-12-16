# iPhone display prototype

This experiment tests a separate TV board, phone controls, and audio without the Node server. It uses sample answers and does not include the full game.

1. Open `FamilyFeudPrototype.xcodeproj` in Xcode and select the `FamilyFeudPrototype` scheme.
2. Connect an iPhone running iOS 16.4 or newer and select it as the run destination. Under Signing & Capabilities, select your Apple development team and, if necessary, change the bundle identifier to a unique one.
3. Run the app on the phone. Connect the phone to a TV using a compatible video adapter or try an AirPlay receiver.
4. Confirm the phone says **TV board connected** and the TV shows the board rather than the phone controls. Tap answers to reveal them, reset the board, and play the test sound to check where audio comes out.

Keep the app open during the test. Some connections may mirror the phone instead of providing a separate display; mirroring exposes the answers, so disconnect it before playing. AirPlay and audio routing depend on the receiver and need to be tested with your equipment.

The project is generated from `project.yml` with `xcodegen generate` when changing project configuration. Opening the existing Xcode project does not require XcodeGen.