# PulseViz studio by gurkanerol

PulseViz studio by gurkanerol is a local, dependency-free music visualizer studio
(`assets/pulseviz-icon.svg`). Everything runs in the browser on your own machine.

**Run it:** serve this folder with any static server and open it, e.g.

```powershell
node -e "require('http').createServer((q,r)=>{require('fs').readFile('index.html',(e,d)=>{r.end(d)})}).listen(8123)"
```

or simply double-click `index.html`. No build step, no accounts, nothing leaves your machine.

## Features

- **Layout** — top bar (logo, project name, undo/redo, Projects/Share/Export), left icon rail
  (Audio, Templates, Layers, Visualizers, Elements, Lyrics, Overlays, Effects, Transform, Brand),
  canvas preview with empty-state drop card, transport bar, right inspector, bottom timeline.
- **Audio** — drag & drop songs/stems (MP3/WAV/M4A/FLAC/OGG), stem roles (Full mix, Kick,
  Snare, Hi-hat, Drums, Bass, Vocals…), mute/solo, local FFT analysis (bass/mids/highs/loudness/hit
  envelope + waveform peaks) with **adaptive per-song level normalisation** (each band and each
  of the 48 log bins is scaled to its own 95th percentile, so quiet masters react just as strongly
  as loud ones; inspect via `PulseVizStudio.debug()` in the console), crude tempo estimate, and a built-in demo song
  (“Demo — Night Drive (124 BPM)”, synthesised locally with Web Audio).
- **Visualizers** — Bars, Mirror bars, Dotted bars, Radial bars, Wave line, Radial wave, Orb,
  City skyline, Neon wave, Song waveform, Oscilloscope, plus 3D Sphere/Terrain/Tunnel/Particles/Drive
  (2D-canvas interpretations).
- **Elements** — Text (the original’s font list), cover art/pictures, logo monograms, shapes,
  gradient backdrops. All support audio-reactive modulation (source stem + feature + amount).
- **Overlays** — Starfield, motes, bokeh, nebula, aurora, stage beams, flame ring, meteors,
  film dust, ripples, portal, smoke, light leak, night road.
- **Effects** — Bloom, RGB shift, Glitch, Film grain, Vignette, Kaleidoscope, Pixelate,
  Hue/saturation, Scanlines, VHS/CRT, Liquid warp, Colour grade, Light rays — as timeline clips.
- **Templates** — all 30 presets found in the original bundle (Cover Ring, Night Drive, Ember Ring,
  Album Cover Blur, Aurora, Halo Drop, Vinyl Record, Nebula Drive, City Skyline, Deep Space,
  Milky Way, Neon Radial, Cover Pulse, Liquid Bass, Kick Pump, Horizon Wave, Neon Tunnel,
  Particle Burst, Stage Lights, Synthwave Grid, Club Strobe, Storm Front, Ocean Drift, Dreamy,
  VHS / Lo-fi, Oscilloscope, Minimal Bars, Stem Stack, Classic Audiogram, Lyric Video), with
  live-rendered thumbnails. Applying one replaces visuals/effects; audio stays.
- **Lyrics** — paste lines or load an `.lrc`, timed karaoke-style on the preview; demo lyrics included.
- **Timeline** — a lane per clip (Visualizers / Elements / Overlays / Effects), and songs
  land as audio clips on their own lanes (more songs append after the previous one; stems
  start together). Audio clips support the same commands as every clip: drag/trim (left
  edge moves the source offset), cut/copy/paste (Ctrl+X/C/V), duplicate (Ctrl+D), split (S),
  delete (Del), plus a dedicated inspector (start/length/offset, role, mute/solo).
  Drag to move, trim handles, magnetic snap — pieces stick edge-to-edge when brought close
  and never overlap on the same lane (toggle next to cut/copy/paste: coloured when on,
  faded when off) — red playhead scrubbing, split at playhead (S), blade tool (B: razor
  cursor, click a clip/audio clip/effect strip to cut it there; the cut area and the whole
  object highlight separately), I/O export range, undo/redo, frame stepping, zoom.
- **Transform** — 30 video transitions (crossfade, slides, pushes, zooms, wipes, circle,
  diamond, barn door, blinds, checkerboard, pixel dissolve, clock, blur/glitch…). Drag one
  onto a cut between two clips in the timeline (cut markers + drop line appear) or click it
  with the playhead on a cut; both clips blend across the join. Drag the purple strip's
  edges to resize, Del removes it.
- **Inspector** — timing, opacity/frame, per-type parameters (colours, counts, radius, glow,
  frequency range…), audio-react source/feature/amount, text/image/shape editors.
- **Export** — aspect 16:9 / 9:16 / 1:1 / 4:5, up to 4K, 24/30/60 fps, whole song / I–O range /
  loudest-30 s, recorded in-browser via `captureStream` + `MediaRecorder` (MP4 where the browser
  supports it, WebM otherwise — the dialog says which).
- **Projects** — autosaved locally (IndexedDB: project JSON + audio blobs + images), Projects
  modal to reopen/delete, new project. Audio never uploads.

## Honest differences from the original

These features of the original run on its servers / behind accounts, so PulseViz studio by gurkanerol replaces them locally:

| Original | PulseViz studio by gurkanerol |
|---|---|
| Sign-in, cloud sync, multi-device projects | Local-only projects in IndexedDB |
| AI drum-hit detection (server), stem splitting (server), lyric transcription (server) | Local energy-flux hit estimate; paste/LRC lyrics; upload stems as separate files and label their roles |
| Pro gating (3D visualizers, brand kit, custom fonts…) | Everything included locally |
| Frame-by-frame offline render to MP4, background-tab safe | Real-time in-tab recording (same duration as the clip); keep the tab focused |
| Version history | Undo/redo stack (session) |

## Files

- `index.html` — studio shell
- `css/styles.css` — wm-panel dark theme (CSS custom properties matched to the original)
- `js/visualizers.js` — renderers for visualizers/overlays/effects/elements + the 30 templates
- `js/app.js` — audio engine, FFT analysis, panels, timeline, inspector, export, persistence

## Verification

Served locally and exercised in headless Chromium (Playwright): page loads with no console errors;
demo song generates + analyses; template applies clips; playback advances the playhead; export
produces a downloadable video blob. See the final report from the session that built this.

## Screenshots

Desktop editor with a visualizer over cover art:

![Desktop editor](screenshots/editor-visualizer.png)

Templates panel:

![Templates](screenshots/templates.png)

## Desktop app (Windows)

A native desktop build (Tauri) of PulseViz is available on the
[Releases page](https://github.com/gurkanerol/pulseviz/releases):
download **PulseViz-v0.1.0-win64.zip**, unzip, and run `pulseviz.exe` —
single-file portable build, no installation needed. It adds multi-track
audio mixing, local Whisper captions, frame-accurate MP4 export via the
bundled ffmpeg, and the full effects/reaction system.
