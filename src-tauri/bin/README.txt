Place ffmpeg.exe here before building (the Rust binary embeds it via include_bytes!).

Download a Windows static build (e.g. gyan.dev essentials, must include
libx264 and NVENC/QSV encoders) and put ffmpeg.exe in this folder:

    src-tauri/bin/ffmpeg.exe

At runtime the app extracts the embedded copy to %TEMP%\pulseviz-bin\ffmpeg.exe
on first use, so end users only need the single PulseViz.exe file.
