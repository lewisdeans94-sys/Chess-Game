# Finger pong

Pong in its 1972 look, played with one finger. Hold your index finger up to the camera and move it left and
right: that slides your bat along the bottom of the court. The computer has the top. First to 11 wins.

The camera picture is never shown, saved or sent. Each frame goes to a tracker running in the page, which
returns 21 points on the hand, and the frame is dropped. The game uses only those points.

This folder is a small, separate project. It has no build step and is not part of Pawn Again.

## Run it

```bash
node get-tracker.mjs                  # once: downloads the hand tracker into vendor/ (22 MB, checksums verified)
python3 -m http.server 8000           # any static server will do
```

Open http://localhost:8000. Browsers only allow the camera on `localhost` or over `https`.

```bash
node --test test/*.test.mjs           # the rules, the finger logic and the tracker's files
```

## How to play

1. Turn on the camera, hold up your index finger and keep it still for a moment. That spot becomes the middle.
2. Lower your finger and the game waits. Raise it and it carries on.
3. After a game, lower and raise it for another.

A mouse, touch or the arrow keys work too. Space pauses, M turns the sound off, F fills the screen.

The court is turned a quarter from the original, whose bats moved up and down, because the finger moves sideways.

## What is where

| File | What it does |
| --- | --- |
| `js/sim.js` | The rules: ball, bats, score, the computer's play and the three levels. No drawing. |
| `js/motion.js` | From hand points to a bat position: pointing or not, reach, smoothing, and the hold that starts a game. |
| `js/finger.js`, `js/finger-worker.js` | The camera, and the worker that runs the tracker so the game never stutters. |
| `js/screen.js` | Everything you see on the glass, including the hand, which is drawn from the tracking points. |
| `js/sound.js` | The original's three tones. |
| `js/main.js` | The stages from opening screen to game over, and the controls. |

## The tracker

It is MediaPipe's hand landmarker, version 0.10.35. **Don't upgrade it without checking:** releases from 1.0.0 on
report usage to Google, and this one does not. The two models are kept as JSON because some hosts refuse
MediaPipe's own `.task` file; `js/model-bundle.js` puts them back together, and a test checks the result byte for
byte.

Licences: MediaPipe is Apache 2.0 and the Archivo typeface is under the SIL Open Font Licence. Both are in
`licences/`.
