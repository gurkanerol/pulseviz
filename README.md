# PulseViz

**A desktop studio for audio-reactive visuals.** Drop in a song, layer
visualizers, titles, pictures and videos on a timeline, make everything react
to the sound, and export MP4 — right on your device.

![PulseViz — Night Drive template](screenshots/hero-night-drive.png)

## Download

Grab the latest build from [Releases](https://github.com/gurkanerol/pulseviz/releases):

- **`PulseViz.exe`** — single-file portable build (~124 MB). No installation:
  copy it anywhere and run. On first launch it extracts its bundled ffmpeg to
  `%TEMP%\pulseviz-bin\`. Requires Microsoft Edge WebView2 Runtime
  (preinstalled on Windows 11).
- **`PulseViz_0.1.0_x64-setup.exe`** — standard NSIS installer.

## Screenshots

| Editor | Visualizer on canvas |
|---|---|
| ![Editor](screenshots/editor.png) | ![Visualizer](screenshots/visualizer.png) |

| Templates panel |
|---|
| ![Templates](screenshots/templates.png) |

## Features

- **30+ visualizers** — bars, dots, circular, orb (with cover art inside),
  wave lines, terrain, tunnel, particles, drive scenes, plus 3D neon text,
  spinning CD morphs, jewel cases, barber poles, YouTube 3D logo, squircle
  wave and the 5-bend signature wave.
- **Overlays & effects** — starfield, meteors, aurora, beams, light leaks and
  more; per-layer and whole-frame effects (bloom, glitch, VHS, kaleidoscope,
  colour grade, light rays, masked blurs…) with blend modes, opacity, shape
  masks and hover preview.
- **Auto captions** — generate timed captions from your song with a local
  **Whisper medium** model (one-time ~800 MB download, then fully offline),
  with karaoke word highlighting.
- **Multi-track audio** — load several songs as timeline tracks, position,
  overlap and mix them; the visualizer reacts to the mix. Export mixes all
  tracks with ffmpeg.
- **Timeline** — scenes/layers/clips, blade cuts (B), split (S), magnet snap
  (M), transitions dragged onto cuts (the purple **fx** square), clip
  trimming, keyframes, and spline motion paths you bend directly on the canvas.
- **Reactions everywhere** — bind any slider to the music with the ⚡ button
  (per-parameter bindings with a live waveform preview), Reaction-tab cards
  (scale/opacity/rotation/offsets/blend/fx), and layer links.
- **Templates** — 28 built-in looks; save your own scenes as templates and
  delete them later. Your audio always stays loaded.
- **Widgets** — YouTube subscribe / bell / like buttons and confetti as real
  canvas elements (export-identical).
- **Export** — frame-accurate MP4 via bundled ffmpeg (NVENC / QSV / libx264 /
  x265), any resolution/fps, range export, and video-clip audio that follows
  cuts, trims and moves.

## Shortcuts

`Space` play/pause · `S` split · `B` blade · `M` timeline snap ·
`Q`/`W` trim to playhead · `I`/`O` export range ·
`Ctrl+S` save · `Ctrl+Z` undo · `Del` delete ·
`←`/`→` step frame · `Esc` deselect

## Building from source

Requirements: Node.js, Rust (MSVC target), and an `ffmpeg.exe`
(static build with libx264 + NVENC/QSV) placed at `src-tauri/bin/ffmpeg.exe`
— it is embedded into the app binary at compile time (`include_bytes!`), so
end users get a single portable exe.

```powershell
npm install
# put ffmpeg.exe into src-tauri\bin\
npm run build
cd src-tauri
npx tauri build
```

The resulting `target\release\pulseviz.exe` is fully self-contained.

See [DEVELOPMENT.md](DEVELOPMENT.md) for architecture notes, design decisions
and the development roadmap.

## License

MIT — see [LICENSE](LICENSE). Made by [gurkanerol](mailto:gurkanerol@fmail.com).
