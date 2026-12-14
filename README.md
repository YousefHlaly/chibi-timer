# Chibi Timer

A pixel chibi with a small cafe nook on your desktop. He types while you focus, drinks coffee on
short breaks and naps with the cat on long ones.

![The widget in its three rooms, and as a mini and a box, with Sukar the cat sitting on it, running and napping](docs/preview.png)

## Get it

Download `ChibiTimer-Setup` from the [latest release](https://github.com/YousefHlaly/chibi-timer/releases/latest)
and run it (Windows 10 or 11, 64-bit). It isn't code-signed, so Windows may warn about an unknown
publisher: choose **More info**, then **Run anyway**.

## What it does

- **Focus**: pomodoro sessions with short and long breaks. Lengths and rounds are in settings.
- **Timer**: pick a preset, scroll over the numbers, or type a time (`1` `3` `0` is 1:30).
- **Stopwatch** with laps, and a **clock**. They all keep running side by side.
- **Sukar the cat**: strolls along the bottom of your screen, jumps up on your open windows and rides them.
  Stroke her, click her, put her on a window yourself, or right-click for a fish. She naps while you focus, and can be put away.
- **Background noise**: rain, storm, wind, ocean, stream, fire, crickets, train, cat purr, and
  white, pink and brown noise. Mix any of them: click one to choose it and set its own volume,
  and use *All* for the lot.
- **Music**: lofi radio to start with. Paste a link to a YouTube video, live stream, playlist or
  channel, or to an audio stream, or add your own files.
- **Three sizes of company**: the full nook, *mini* (him and the time), and *box* (just the time).

The nook keeps up with you: the window follows the hour, it rains outside when the rain is on, his
coffee goes down as the session does, and the plant grows with every focus session you finish today.

**Him:** click to poke, stroke his hair to pet, drag to carry. Right-click for the menu.

**Looks:** three rooms (cafe, garden, night), two outfits and three sizes, at the top of the settings
and in the right-click menu.

**Keys**, while the widget is focused: `Space` start/pause, `R` reset (twice for round one),
`Esc` close the drawer, `Ctrl+V` play a copied link.

## Run it

```
npm install
npm start
npm test
npm run dist      # the installer, in dist/
```

If `npm start` says Electron is missing, npm skipped its download: run `node node_modules/electron/install.js`.

## How it's put together

| | |
|---|---|
| `src/main.js` | the see-through window, tray and the few desktop jobs |
| `src/ui/app.js` | ties the page together |
| `src/ui/timer.js` | all timekeeping, as pure functions on timestamps |
| `src/ui/chibi.js`, `room.js` | the two canvases: him, and the nook behind him |
| `src/ui/sounds/` | the recorded sounds, cut into loops by `tools/build_sounds.py` |
| `src/ui/noise.js` | makes the white, pink and brown noise |
| `src/ui/cat.js`, `cat-poses.js`, `cat-voice.js` | Sukar: what she does, how she looks, what she sounds like |
| `src/cat-window.js`, `windows.js` | her little window, and where the other windows are |
| `src/ui/mixer.js`, `music.js` | playing the noise, and the music |
| `tools/build_sprites.py` | the chibi's sheets, from `art/` (needs Pillow and ffmpeg) |
| `tools/build_room.py` | the rooms, plant and ivy (needs Pillow) |

It stays light by having no frame rate: each pose says when it next changes, and nothing is drawn in
between. Each sound is loaded once and looped, and the YouTube player only exists while it's in use.

Sounds: real recordings shared by their makers, [credited here](src/ui/sounds/CREDITS.md).

Sukar the cat follows [K the pixel cat](https://github.com/Tways-study/k-the-pixel-cat) by Theodore Samuel M. Navarro ([MIT](src/ui/pixel-cat.LICENSE.txt)).

Fonts: [Tiny5](src/ui/fonts/OFL-Tiny5.txt) and [Silkscreen](src/ui/fonts/OFL-Silkscreen.txt), both under the SIL Open Font License.
