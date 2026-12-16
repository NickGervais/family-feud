# Christmas Family Feud

Start the game on your laptop with Node.js 20 or newer:

```sh
npm install
node server.js
```

Open the printed **TV board** address on the laptop, then display that window on your TV using HDMI or AirPlay. Use the fullscreen icon on the board to enter presentation mode; press Escape to exit.

Click the music-note button on the TV board once to enable sound. Sounds stream from the [Family Feud soundboard](https://www.realmofdarkness.net/sb/familyfeud/) and require internet access; the laptop's audio output should be set to the TV.

Click the small QR icon at the top right of the TV board and scan it with your phone. Alternatively, open the printed **phone host** address on your phone, or open the laptop host address and expand **Phone host link**. The phone and laptop must be on the same local network. If more than one address is listed, use the laptop's Wi-Fi address. Keep the QR and host link private: anyone with either can control the game and see the answers.

The host can load a question file in the format shown in `questions.txt`. The game stays in memory while the server is running; restarting it resets the game and creates a new host link. Press Ctrl-C in the terminal to stop it.

Run the server checks with `node --test test-server.js`.

## iPhone display prototype

The separate-display experiment is in [ios/README.md](ios/README.md). It is a small prototype, not yet the full game.