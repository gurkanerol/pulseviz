import type { AudioEngine } from "./audio";
import { computeFeatures } from "./render";
import { drawSceneWmv } from "./wmvRender";
import type { ExportSettings, Scene } from "./types";

/** Tauri içinde miyiz? (WebView2'de __TAURI_INTERNALS__ bulunur) */
export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface ExportResult {
  outputPath: string;
  frames: number;
  encoderNote: string;
}

/**
 * Kare kare deterministik render -> Rust/FFmpeg (NVENC/QSV/libx264) -> MP4.
 *
 * Kareler IPC ile gönderilir; Rust tarafı FFmpeg stdin pipe'ına yazar.
 * Bu MVP yoludur: çalışır ve diske stream eder, ancak paylaşılan bellek
 * kadar hızlı değildir (faz 2'de render'ın Rust/wgpu'ya taşınması hedeflenir).
 */
export async function renderExport(opts: {
  scenes: Scene[];
  projectWidth: number;
  projectHeight: number;
  videos: Map<string, HTMLVideoElement>;
  engine: AudioEngine;
  settings: ExportSettings;
  audioPath: string | null;
  audioStartOverride?: number;
  audioTracks?: { path: string; trimStart: number; delay: number; gain: number }[];
  featureTracks?: { engine: AudioEngine; start: number; duration: number }[];
  images: Map<string, HTMLImageElement>;
  outputPath: string;
  bg?: { colors: string[]; direction: string } | null;
  onProgress: (done: number, total: number) => void;
  onLog?: (msg: string) => void;
  isCancelled?: () => boolean;
}): Promise<ExportResult> {
  if (!isTauri) {
    throw new Error(
      "Export yalnızca masaüstü uygulamasında çalışır. Geliştirme için: npm run tauri dev",
    );
  }
  const { invoke } = await import("@tauri-apps/api/core");
  const { scenes, projectWidth, projectHeight, videos, engine, settings, audioPath, audioStartOverride, audioTracks, featureTracks, images, outputPath, onProgress, onLog, isCancelled, bg } = opts;
  const { width, height, fps } = settings;

  // Ses yoksa sessiz export: süre kliplerin en geç bitişinden (referans davranışı)
  const clipEnd = scenes.reduce((m, s) =>
    s.items.reduce((mm, it) => Math.max(mm, (it.inPoint ?? 0) + ((it.len ?? 0) > 0 ? (it.len as number) : 10)), m), 0);
  const duration = featureTracks && featureTracks.length > 1
    ? Math.max(engine.duration || 0, ...featureTracks.map((t) => t.start + t.duration), clipEnd, 1)
    : engine.loaded && engine.duration > 0 ? engine.duration : Math.max(1, clipEnd || 10);
  // Analiz cache'i yoksa BİR KEZ hesapla (yükleme anında genelde hazırdır);
  // render döngüsü boyunca FFT tekrar koşulmaz.
  if (!engine.analysisReady && engine.loaded) {
    onLog?.("Ses analizi hazırlanıyor (bir kez hesaplanıyor)…");
    let lastPct = -1;
    await engine.precomputeAnalysis((done, tot) => {
      const pct = Math.floor((done / tot) * 100);
      if (pct >= lastPct + 25) {
        lastPct = pct;
        onLog?.(`  analiz %${pct}`);
      }
    });
    onLog?.("Analiz hazır, render başlıyor.");
  }
  // Çoklu izlerde diğer motorların analizini de hazırla
  if (featureTracks) {
    for (const ft of featureTracks) {
      if (!ft.engine.analysisReady && ft.engine.loaded) {
        await ft.engine.precomputeAnalysis();
      }
    }
  }
  const rangeStart = Math.max(0, Math.min(duration, settings.rangeStart ?? 0));
  const rawEnd = settings.rangeEnd ?? duration;
  const rangeEnd = Math.max(rangeStart + 0.1, Math.min(duration, rawEnd > rangeStart ? rawEnd : duration));
  const rangeSeconds = rangeEnd - rangeStart;
  const seconds =
    settings.testSeconds > 0
      ? Math.min(settings.testSeconds, rangeSeconds)
      : rangeSeconds;
  const totalFrames = Math.max(1, Math.ceil(seconds * fps));
  if (totalFrames > 300000) {
    throw new Error(`Export çok uzun (${totalFrames} kare) — aralık/klip uzunluğunu kısaltın (güvenlik sınırı: 300000 kare).`);
  }

  const encoderNote: string = await invoke("export_start", {
    width,
    height,
    fps,
    encoder: settings.encoder,
    bitrateMbps: settings.bitrateMbps,
    qualityMode: settings.qualityMode,
    qualityValue: settings.qualityValue,
    speed: settings.speed,
    audioPath: audioPath ?? null,
    audioStart: audioStartOverride ?? rangeStart,
    audioTracks: audioTracks && audioTracks.length > 1 ? audioTracks : null,
    outputPath,
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let virtualCanvas: HTMLCanvasElement | null = null;
  if (!ctx) throw new Error("canvas 2d context alınamadı");

  const BINS = 256;
  let smoothed = new Array(BINS).fill(0);

  try {
    for (let frame = 0; frame < totalFrames; frame++) {
      if (isCancelled?.()) throw new Error("cancelled");
      const t = rangeStart + frame / fps;
      const isMultiFx = !!(featureTracks && featureTracks.length > 1);
      let raw: number[];
      let waveform: number[];
      let domTrack: { engine: AudioEngine; start: number; duration: number } | undefined;
      let domLt = 0;
      if (isMultiFx) {
        raw = new Array(BINS).fill(0);
        waveform = new Array(512).fill(0);
        for (const ft of featureTracks!) {
          const lt = t - ft.start;
          if (lt < 0 || lt > ft.duration) continue;
          if (!domTrack) { domTrack = ft; domLt = lt; }
          const lv = ft.engine.getLevelsAt(lt, BINS);
          for (let i = 0; i < BINS; i++) if (lv[i] > raw[i]) raw[i] = lv[i];
          const wv = ft.engine.getWaveformAt(lt, 512);
          for (let i = 0; i < 512; i++) if (Math.abs(wv[i]) > Math.abs(waveform[i])) waveform[i] = wv[i];
        }
      } else {
        raw = engine.getLevelsAt(t, BINS);
        waveform = engine.getWaveformAt(t, 512);
      }
      smoothed = raw.map((v, i) => Math.max(v, (smoothed[i] ?? 0) * 0.82));
      const bass =
        smoothed.slice(0, 12).reduce((a, b) => a + b, 0) / 12;
      // Video katmanlarını bu kareye seek et
      for (const scene of scenes) {
        for (const it of scene.items) {
          if (it.type !== "video") continue;
          const el = videos.get(it.id);
          if (el && el.duration > 0) {
            const rel = Math.max(0, t - (it.inPoint ?? 0));
            const srcOff = (it as unknown as { srcOffset?: number }).srcOffset ?? 0;
            const target = Math.min(srcOff + rel, Math.max(0, el.duration - 0.04));
            if (Math.abs(el.currentTime - target) > 0.02) {
              await seekVideo(el, target);
            }
            if (el.paused) {
              try { await el.play(); } catch { /* autoplay engellendi */ }
            }
          }
        }
      }
      const features = computeFeatures(smoothed, waveform, {
        beat: domTrack ? domTrack.engine.beatAt(domLt) : engine.beatAt(t),
        hits: domTrack ? domTrack.engine.hitsAt(domLt) : engine.hitsAt(t),
        progress: duration > 0 ? t / duration : 0,
        songPeaks: (domTrack ? domTrack.engine : engine).getPeaks(256),
        waveformScroll: domTrack ? domTrack.engine.getWaveformEndingAt(domLt, 512) : engine.getWaveformEndingAt(t, 512),
      });
      // Kompozisyonu çıktı karesine oturt:
      // cover = oranı koru, sahneyi ölçekleyip ortasından kırp (üretilen her şey
      // çıktı çözünürlüğünde net çizilir; snapshot efektleri de tutarlı kalır);
      // stretch = doğrudan esnet.
      if (settings.fit === "cover") {
        const scale = Math.max(width / projectWidth, height / projectHeight);
        const vw = Math.round(projectWidth * scale);
        const vh = Math.round(projectHeight * scale);
        if (!virtualCanvas) virtualCanvas = document.createElement("canvas");
        if (virtualCanvas.width !== vw || virtualCanvas.height !== vh) {
          virtualCanvas.width = vw;
          virtualCanvas.height = vh;
        }
        const vctx = virtualCanvas.getContext("2d");
        if (vctx) {
          drawSceneWmv(vctx, vw, vh, scenes, bg ?? null, features, t, duration, images, videos, engine.bpm || 124);
          ctx.fillStyle = "#000000";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(
            virtualCanvas,
            Math.round((vw - width) / 2), Math.round((vh - height) / 2), width, height,
            0, 0, width, height,
          );
        }
      } else {
        drawSceneWmv(ctx, width, height, scenes, bg ?? null, features, t, duration, images, videos, engine.bpm || 124);
      }

      const imageData = ctx.getImageData(0, 0, width, height);
      const bytes = new Uint8Array(
        imageData.data.buffer,
        imageData.data.byteOffset,
        imageData.data.byteLength,
      ).slice();
      // Ham binary body: Uint8Array ikinci argümanın kendisi olur.
      // JSON dizi serileştirmesinden kat kat hızlıdır.
      await invoke("export_frame", bytes);

      if (frame % 5 === 0 || frame === totalFrames - 1) {
        onProgress(frame + 1, totalFrames);
      }
      // UI nefes alsın: her 20 karede bir mikro-mola (her karede değil)
      if (frame % 20 === 19) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    const finishNote: string = await invoke("export_finish");
    return { outputPath, frames: totalFrames, encoderNote: `${encoderNote} | ${finishNote}` };
  } catch (e) {
    try {
      await invoke("export_abort");
    } catch {
      /* yok say */
    }
    throw e;
  }
}

function seekVideo(el: HTMLVideoElement, target: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener("seeked", finish);
      resolve();
    };
    el.addEventListener("seeked", finish);
    setTimeout(finish, 300);
    try {
      el.currentTime = target;
    } catch {
      finish();
    }
  });
}

export async function defaultOutputPath(
  settings: ExportSettings,
): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = `pulseviz-${settings.width}x${settings.height}-${stamp}.mp4`;
  if (isTauri) {
    const { downloadDir, join } = await import("@tauri-apps/api/path");
    const dir = await downloadDir();
    return join(dir, file);
  }
  return `Downloads/${file}`;
}
