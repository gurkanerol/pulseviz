//! PulseViz backend (Rust / Tauri 2)
//!
//! Sorumluluklar:
//! - FFmpeg encoder probu (NVENC / QSV / libx264 mevcudiyeti)
//! - Export: frontend karelerini (RGBA) FFmpeg stdin pipe'ına yazar,
//!   FFmpeg donanım kodlayıcısıyla MP4'e diske stream eder.
//!   Kareler RAM'de birikmez; çıktı dosyaya anlık yazılır.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::io::{Cursor, Write};
use std::path::Path;
use std::os::windows::process::CommandExt as _;
use std::process::{Child, ChildStdin, Command, Stdio};

/// ffmpeg konsol penceresini gizler (CREATE_NO_WINDOW)
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};

/// FFmpeg çözümlemesi: env override → sidecar (resource_dir/bin/ffmpeg.exe)
/// → gömülü kopya (temp'e çıkarılır, tek exe taşınabilirlik) → PATH.
/// Sidecar essentials build'dir (NVENC/QSV/libx264 içerir).
fn ffmpeg_bin(app: &AppHandle) -> String {
    if let Ok(env_bin) = std::env::var("PULSEVIZ_FFMPEG") {
        if !env_bin.trim().is_empty() {
            return env_bin;
        }
    }
    if let Ok(res) = app.path().resource_dir() {
        for cand in [res.join("bin").join("ffmpeg.exe"), res.join("ffmpeg.exe")] {
            if cand.exists() {
                return cand.to_string_lossy().to_string();
            }
        }
    }
    if let Some(p) = extract_embedded_ffmpeg() {
        return p;
    }
    "ffmpeg".to_string()
}

/// ffmpeg.exe derleme sırasında binary'ye gömülür; ilk kullanımda temp dizine
/// çıkarılıp oradan çalıştırılır (tek dosyalık taşınabilir exe).
fn extract_embedded_ffmpeg() -> Option<String> {
    static EMBEDDED: &[u8] = include_bytes!("../bin/ffmpeg.exe");
    if EMBEDDED.is_empty() {
        return None;
    }
    let dir = std::env::temp_dir().join("pulseviz-bin");
    std::fs::create_dir_all(&dir).ok()?;
    let out = dir.join("ffmpeg.exe");
    let need = !out.exists()
        || std::fs::metadata(&out)
            .map(|m| m.len() as usize != EMBEDDED.len())
            .unwrap_or(true);
    if need {
        let tmp = dir.join("ffmpeg.exe.tmp");
        std::fs::write(&tmp, EMBEDDED).ok()?;
        // Meşgulse rename başarısız olabilir; mevcut kopya yeterli.
        let _ = std::fs::rename(&tmp, &out);
        let _ = std::fs::remove_file(&tmp);
        if !out.exists() {
            return None;
        }
    }
    out.to_str().map(|s| s.to_string())
}

#[derive(Default)]
struct ExportSession {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    frames: u64,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
struct EncoderInfo {
    ffmpeg_found: bool,
    version_line: String,
    nvenc: bool,
    qsv: bool,
    libx264: bool,
}

#[derive(Serialize, Clone)]
struct Progress {
    frames: u64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AudioTrackIn {
    path: String,
    trim_start: f64,
    delay: f64,
    gain: f64,
}

fn run_ffmpeg_capture(app: &AppHandle, args: &[&str]) -> Option<String> {
    let out = Command::new(ffmpeg_bin(app))
        .creation_flags(CREATE_NO_WINDOW)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .ok()?;
    let mut s = String::from_utf8_lossy(&out.stdout).to_string();
    s.push_str(&String::from_utf8_lossy(&out.stderr));
    Some(s)
}

fn encoder_available(listing: &str, name: &str) -> bool {
    listing
        .lines()
        .any(|l| l.trim().split_whitespace().nth(1) == Some(name))
}

/// Kurulu FFmpeg'in hangi H.264 kodlayıcılarını sunduğunu döner.
#[tauri::command]
fn probe_encoders(app: AppHandle) -> EncoderInfo {
    match run_ffmpeg_capture(&app, &["-hide_banner", "-version"]) {
        None => EncoderInfo {
            ffmpeg_found: false,
            version_line: String::new(),
            nvenc: false,
            qsv: false,
            libx264: false,
        },
        Some(ver) => {
            let listing = run_ffmpeg_capture(&app, &["-hide_banner", "-encoders"])
                .unwrap_or_default();
            EncoderInfo {
                ffmpeg_found: true,
                version_line: ver.lines().next().unwrap_or("").to_string(),
                nvenc: encoder_available(&listing, "h264_nvenc"),
                qsv: encoder_available(&listing, "h264_qsv"),
                libx264: encoder_available(&listing, "libx264"),
            }
        }
    }
}

/// HandBrake tarzı codec seçimi: hız kademesi (fast…archive) + kalite modu
/// (Sabit Kalite RF/CQ veya sabit bit hızı). Kalite argümanları kodlayıcıya
/// göre eşlenir: NVENC constqp, QSV global_quality, x264/x265 CRF.
fn pick_encoder(
    requested: &str,
    listing: &str,
    quality_mode: &str,
    quality_value: u32,
    speed: &str,
) -> (String, Vec<String>) {
    let has = |n: &str| encoder_available(listing, n);
    let s = |v: &str| v.to_string();
    let q = quality_value.clamp(0, 51).to_string();

    let build = |kind: &str| -> (String, Vec<String>) {
        let mut args: Vec<String> = Vec::new();
        let codec = match kind {
            "nvenc_h264" => {
                let (preset, tune) = match speed {
                    "fast" => ("p2", "ll"),
                    "hq" => ("p6", "hq"),
                    "archive" => ("p7", "hq"),
                    _ => ("p4", "hq"),
                };
                args.extend([s("-preset"), s(preset), s("-tune"), s(tune), s("-profile:v"), s("high")]);
                if quality_mode == "crf" {
                    args.extend([s("-rc"), s("constqp"), s("-qp"), q.clone()]);
                }
                "h264_nvenc"
            }
            "nvenc_hevc" => {
                let (preset, tune) = match speed {
                    "fast" => ("p2", "ll"),
                    "hq" => ("p6", "hq"),
                    "archive" => ("p7", "hq"),
                    _ => ("p4", "hq"),
                };
                args.extend([s("-preset"), s(preset), s("-tune"), s(tune), s("-tag:v"), s("hvc1")]);
                if quality_mode == "crf" {
                    args.extend([s("-rc"), s("constqp"), s("-qp"), q.clone()]);
                }
                "hevc_nvenc"
            }
            "qsv" => {
                let preset = match speed {
                    "fast" => "veryfast",
                    "hq" => "slow",
                    "archive" => "veryslow",
                    _ => "medium",
                };
                args.extend([s("-preset"), s(preset)]);
                if quality_mode == "crf" {
                    args.extend([s("-global_quality"), q.clone()]);
                }
                "h264_qsv"
            }
            "x265" => {
                let preset = match speed {
                    "fast" => "fast",
                    "hq" => "slow",
                    "archive" => "slower",
                    _ => "medium",
                };
                args.extend([s("-preset"), s(preset), s("-tag:v"), s("hvc1")]);
                if quality_mode == "crf" {
                    args.extend([s("-crf"), q.clone()]);
                }
                "libx265"
            }
            _ => {
                // x264 (varsayılan CPU)
                let preset = match speed {
                    "fast" => "ultrafast",
                    "hq" => "slow",
                    "archive" => "slower",
                    _ => "veryfast",
                };
                args.extend([
                    s("-preset"), s(preset),
                    s("-profile:v"), s("high"),
                    s("-tune"), s("animation"),
                ]);
                if quality_mode == "crf" {
                    args.extend([s("-crf"), q.clone()]);
                }
                "libx264"
            }
        };
        (codec.to_string(), args)
    };

    let available = |kind: &str| match kind {
        "nvenc_h264" => has("h264_nvenc"),
        "nvenc_hevc" => has("hevc_nvenc"),
        "qsv" => has("h264_qsv"),
        "x265" => has("libx265"),
        _ => has("libx264"),
    };

    let wanted = match requested {
        "nvenc" => "nvenc_h264",
        "hevc_nvenc" => "nvenc_hevc",
        "qsv" => "qsv",
        "libx264" => "x264",
        "x265" => "x265",
        _ => "auto",
    };
    if wanted != "auto" && available(wanted) {
        return build(wanted);
    }
    // auto veya istenen yoksa: NVENC H.264 > QSV > libx264
    for kind in ["nvenc_h264", "qsv", "x264"] {
        if available(kind) {
            return build(kind);
        }
    }
    build("x264")
}

/// Export oturumunu başlatır: FFmpeg'i rawvideo stdin pipe ile ayağa kaldırır.
///
/// # Arguments
/// * `width`, `height`, `fps` — video boyutu
/// * `encoder` — "auto" | "nvenc" | "hevc_nvenc" | "qsv" | "libx264" | "x265"
/// * `bitrate_mbps` — bit hızı modunda hedef Mbps
/// * `quality_mode` — "crf" (sabit kalite RF) | "bitrate"
/// * `quality_value` — RF değeri (0..51)
/// * `speed` — fast | balanced | hq | archive
/// * `audio_path` — varsa mux'lanacak ses dosyası (gerçek yol)
/// * `output_path` — yazılacak MP4 yolu
#[tauri::command]
fn export_start(
    app: AppHandle,
    state: State<'_, Mutex<ExportSession>>,
    width: u32,
    height: u32,
    fps: u32,
    encoder: String,
    bitrate_mbps: u32,
    quality_mode: String,
    quality_value: u32,
    speed: String,
    audio_path: Option<String>,
    audio_start: Option<f64>,
    audio_tracks: Option<Vec<AudioTrackIn>>,
    output_path: String,
) -> Result<String, String> {
    let listing = run_ffmpeg_capture(&app, &["-hide_banner", "-encoders"])
        .ok_or_else(|| "ffmpeg bulunamadı (sidecar/PATH/PULSEVIZ_FFMPEG kontrol et)".to_string())?;
    let (codec, codec_args) =
        pick_encoder(&encoder, &listing, &quality_mode, quality_value, &speed);

    if let Some(parent) = Path::new(&output_path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("çıktı dizini açılamadı: {e}"))?;
    }

    let mut cmd = Command::new(ffmpeg_bin(&app));
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.args([
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        &format!("{width}x{height}"),
        "-r",
        &fps.to_string(),
        "-i",
        "pipe:0",
    ]);

    let has_audio = audio_path
        .as_deref()
        .map(|p| !p.is_empty() && Path::new(p).exists())
        .unwrap_or(false);
    let tracks: Vec<AudioTrackIn> = audio_tracks
        .unwrap_or_default()
        .into_iter()
        .filter(|t| Path::new(&t.path).exists())
        .collect();
    let multi = tracks.len() > 1;
    if multi {
        for t in &tracks {
            cmd.args(["-i", &t.path]);
        }
        let mut fc = String::new();
        for (i, t) in tracks.iter().enumerate() {
            fc.push_str(&format!(
                "[{}:a]atrim=start={:.3},asetpts=PTS-STARTPTS,volume={:.3},adelay={}:all=1[a{}];",
                i + 1,
                t.trim_start.max(0.0),
                t.gain.max(0.0),
                (t.delay.max(0.0) * 1000.0).round() as i64,
                i
            ));
        }
        for i in 0..tracks.len() {
            fc.push_str(&format!("[a{}]", i));
        }
        fc.push_str(&format!(
            "amix=inputs={}:duration=longest:normalize=0,alimiter=limit=0.95[aout]",
            tracks.len()
        ));
        cmd.args(["-filter_complex", &fc]);
    } else if has_audio {
        let start = audio_start.unwrap_or(0.0);
        if start > 0.05 {
            cmd.args(["-ss", &format!("{start:.3}")]);
        }
        cmd.args(["-i", audio_path.as_deref().unwrap()]);
    }

    cmd.args(["-map", "0:v:0"]);
    if multi {
        cmd.args(["-map", "[aout]", "-shortest"]);
    } else if has_audio {
        cmd.args(["-map", "1:a:0", "-shortest"]);
    }

    let mut args: Vec<String> = vec![
        "-c:v".into(),
        codec.clone(),
    ];
    args.extend(codec_args);
    if quality_mode != "crf" {
        args.extend(["-b:v".into(), format!("{}M", bitrate_mbps.max(1))]);
    }
    args.extend([
        "-pix_fmt".into(),
        "yuv420p".into(),
        // moov atomunu başa al: dosya daha oynatılabilir durumda olur
        "-movflags".into(),
        "+faststart".into(),
    ]);
    if has_audio || multi {
        args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "192k".into()]);
    }
    args.push(output_path.clone());
    cmd.args(&args);

    cmd.stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("ffmpeg başlatılamadı ({codec}): {e}"))?;
    let stdin = child.stdin.take();

    let mut session = state.lock().map_err(|_| "state kilidi zehirlendi".to_string())?;
    session.child = Some(child);
    session.stdin = stdin;
    session.frames = 0;
    session.width = width;
    session.height = height;

    Ok(format!("export başladı: {codec} -> {output_path}"))
}

/// Tek kareyi (RGBA8, width*height*4 bayt) FFmpeg pipe'ına yazar.
///
/// Kare, invoke argümanı olarak DEĞİL ham IPC body olarak gelir
/// (`invoke(cmd, {}, { body: Uint8Array })`). JSON üzerinden sayı dizisi
/// olarak göndermek 720p karede bile dakikalar sürüyordu; raw body anında.
#[tauri::command]
fn export_frame(
    app: AppHandle,
    state: State<'_, Mutex<ExportSession>>,
    request: Request<'_>,
) -> Result<u64, String> {
    let data: &[u8] = match request.body() {
        InvokeBody::Raw(bytes) => bytes.as_slice(),
        InvokeBody::Json(_) => {
            return Err("kare raw body olarak gelmeli (Uint8Array)".to_string());
        }
    };
    let mut session = state.lock().map_err(|_| "state kilidi zehirlendi".to_string())?;
    let expected = (session.width as usize) * (session.height as usize) * 4;
    if expected > 0 && data.len() != expected {
        return Err(format!(
            "kare boyutu uyumsuz: gelen {} bayt, beklenen {} bayt",
            data.len(),
            expected
        ));
    }
    let stdin = session
        .stdin
        .as_mut()
        .ok_or_else(|| "export oturumu yok (önce export_start çağır)".to_string())?;
    stdin
        .write_all(data)
        .map_err(|e| format!("kare yazılamadı: {e}"))?;
    session.frames += 1;
    let frames = session.frames;
    if frames % 30 == 0 {
        let _ = app.emit("export-progress", Progress { frames });
    }
    Ok(frames)
}

/// Herhangi bir raster görseli (png/jpg/gif/webp/bmp/ico/tiff/avif) decode
/// edip PNG data URL döner. Tarayıcının açamadığı formatlar da böylece
/// katman olarak kullanılabilir. HEIC/HEIF desteklenmez (hata döner).
#[tauri::command]
fn decode_image_to_data_url(path: String) -> Result<String, String> {
    let img = image::open(&path).map_err(|e| format!("görsel açılamadı: {e}"))?;
    let (w, h) = (img.width(), img.height());
    if w > 8192 || h > 8192 || (w as u64) * (h as u64) > 40_000_000 {
        return Err(format!("görsel çok büyük: {w}x{h} (en fazla 8192px / 40MP)"));
    }
    let dynimg = image::DynamicImage::ImageRgba8(img.to_rgba8());
    let mut buf: Vec<u8> = Vec::new();
    dynimg
        .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
        .map_err(|e| format!("PNG'ye çevrilemedi: {e}"))?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(buf)))
}

/// Export'u bitirir: pipe kapanır, FFmpeg bekler, durum kontrol edilir.
#[tauri::command]
fn export_finish(state: State<'_, Mutex<ExportSession>>) -> Result<String, String> {
    let (child, frames) = {
        let mut session = state.lock().map_err(|_| "state kilidi zehirlendi".to_string())?;
        drop(session.stdin.take()); // pipe kapanır -> ffmpeg EOF görür
        (session.child.take(), session.frames)
    };
    let mut child = child.ok_or_else(|| "export oturumu yok".to_string())?;
    let status = child
        .wait()
        .map_err(|e| format!("ffmpeg beklenemedi: {e}"))?;
    if !status.success() {
        return Err(format!(
            "ffmpeg hata ile bitti (kod: {:?}), kare: {frames}",
            status.code()
        ));
    }
    Ok(format!("tamamlandı: {frames} kare"))
}

/// Export'u iptal eder.
#[tauri::command]
fn export_abort(state: State<'_, Mutex<ExportSession>>) -> Result<(), String> {
    let mut session = state.lock().map_err(|_| "state kilidi zehirlendi".to_string())?;
    drop(session.stdin.take());
    if let Some(mut child) = session.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    session.frames = 0;
    Ok(())
}

/// Videonun ses izini MP3'e çıkarır (temp dosyaya) ve yolunu döner.
#[tauri::command]
fn extract_video_audio(app: AppHandle, path: String) -> Result<String, String> {
    let dir = std::env::temp_dir().join("pulseviz-audio");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem: String = std::path::Path::new(&path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("video")
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let out = dir.join(format!("{}.mp3", stem));
    let out_s = out
        .to_str()
        .ok_or_else(|| "geçersiz çıktı yolu".to_string())?
        .to_string();
    let status = Command::new(ffmpeg_bin(&app))
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "-hide_banner", "-loglevel", "error", "-y", "-i", &path, "-vn", "-codec:a",
            "libmp3lame", "-q:a", "2", &out_s,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .map_err(|e| format!("ffmpeg başlatılamadı: {e}"))?;
    if !status.success() {
        return Err("Videodan ses çıkarılamadı (ses izi yok veya desteklenmiyor olabilir)".to_string());
    }
    Ok(out_s)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(ExportSession::default()))
        .invoke_handler(tauri::generate_handler![
            probe_encoders,
            export_start,
            export_frame,
            export_finish,
            export_abort,
            decode_image_to_data_url,
            extract_video_audio
        ])
        .run(tauri::generate_context!())
        .expect("PulseViz başlatılamadı");
}
