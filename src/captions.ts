import type { CaptionCue } from "./types";

/** Whisper medium (çok dilli) — transformers.js ONNX sürümü */
export const WHISPER_MODEL_ID = "Xenova/whisper-medium";

export interface WhisperProgress {
  /** 0..100 genel indirme yüzdesi */
  pct: number;
  file: string;
}

type Transcriber = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number] }[] }>;

let transcriberPromise: Promise<Transcriber> | null = null;

/** Model tarayıcı önbelleğinde mi? (transformers.js cache'i) */
export async function isWhisperModelCached(): Promise<boolean> {
  try {
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((r) => r.url.includes(WHISPER_MODEL_ID));
  } catch {
    return false;
  }
}

async function importTransformers() {
  const mod = (await import("@huggingface/transformers")) as unknown as {
    pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<unknown>;
    env: Record<string, unknown>;
  };
  mod.env.allowLocalModels = false;
  mod.env.useBrowserCache = true;
  return mod;
}

/** Whisper medium pipeline'ını yükler (gerekirse indirir); ilerlemeyi bildirir. */
export function loadWhisperModel(onProgress?: (p: WhisperProgress) => void): Promise<Transcriber> {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      const { pipeline } = await importTransformers();
      const files = new Map<string, { loaded: number; total: number; progress: number }>();
      const report = () => {
        let loaded = 0;
        let total = 0;
        let lastPct = 0;
        let lastFile = "";
        for (const [file, f] of files) {
          loaded += f.loaded;
          total += f.total;
          lastPct = f.progress;
          lastFile = file;
        }
        const pct = total > 0 ? Math.min(100, (loaded / total) * 100) : lastPct;
        onProgress?.({ pct, file: lastFile });
      };
      const progress_callback = (p: { status?: string; file?: string; progress?: number; loaded?: number; total?: number }) => {
        if (p.status === "progress" && p.file) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0, progress: p.progress ?? 0 });
          report();
        } else if (p.status === "done" && p.file) {
          const f = files.get(p.file);
          if (f) files.set(p.file, { ...f, loaded: f.total, progress: 100 });
          report();
        }
      };
      try {
        const pipe = await pipeline("automatic-speech-recognition", WHISPER_MODEL_ID, { dtype: "q8", progress_callback });
        return pipe as Transcriber;
      } catch {
        // q8 varyantı yoksa varsayılan hassasiyetle tekrar dene
        const pipe = await pipeline("automatic-speech-recognition", WHISPER_MODEL_ID, { progress_callback });
        return pipe as Transcriber;
      }
    })();
    transcriberPromise.catch(() => { transcriberPromise = null; });
  }
  return transcriberPromise;
}

const LANG_NAME: Record<string, string> = { en: "english", tr: "turkish" };

/** Şarkı sesini Whisper medium ile çözer; kelime zaman damgalarını satırlara gruplar. */
export async function transcribeCaptions(audio16k: Float32Array, lang: string): Promise<CaptionCue[]> {
  const transcriber = await loadWhisperModel();
  const opts: Record<string, unknown> = {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: "word",
    task: "transcribe",
  };
  const ln = LANG_NAME[lang];
  if (ln) opts.language = ln;
  const out = await transcriber(audio16k, opts);
  const chunks = out.chunks ?? [];
  const cues: CaptionCue[] = [];
  let cur: CaptionCue | null = null;
  const flush = () => {
    if (cur) {
      cur.text = cur.text.trim();
      if (cur.text) cues.push(cur);
    }
    cur = null;
  };
  for (const ch of chunks) {
    const w = ch.text.trim();
    if (!w) continue;
    const s = ch.timestamp[0];
    const e = ch.timestamp[1] ?? s;
    const newLine = !cur || (s - cur.start > 4.5) || (cur.words?.length ?? 0) >= 8 || s - cur.end > 0.8;
    if (newLine) {
      flush();
      cur = { start: s, end: e, text: w, words: [{ w, s, e }] };
    } else if (cur) {
      cur.end = e;
      cur.text += " " + w;
      cur.words?.push({ w, s, e });
    }
  }
  flush();
  if (cues.length === 0 && out.text.trim()) {
    cues.push({ start: 0, end: Math.max(1, audio16k.length / 16000), text: out.text.trim() });
  }
  return cues;
}
