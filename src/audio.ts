/**
 * Ses motoru: decode + canlı çalma (WebAudio) + export için deterministik FFT.
 *
 * Önizleme, AnalyserNode üzerinden anlık spektrum alır.
 * Export, aynı kompozisyonu zaman adımında değil, örneklem üzerinden
 * hesapladığı için render ile birebir eşleşir (arama/seek farkı yok).
 */

const FFT_SIZE = 2048;

/** Yinelemeli radix-2 FFT (yerinde). re/im uzunlukları 2'nin kuvveti olmalı. */
function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // bit-reversal
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1;
      let cwi = 0;
      const half = len / 2;
      for (let k = 0; k < half; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + half] * cwr - im[i + k + half] * cwi;
        const vi = re[i + k + half] * cwi + im[i + k + half] * cwr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr;
        cwr = nwr;
      }
    }
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gain: GainNode | null = null;
  private gainVal = 1;

  /** Stem (tek kaynak=song) dinleme sesi 0..1.5 — analizi etkilemez */
  setGain(v: number): void {
    this.gainVal = Math.max(0, Math.min(1.5, v));
    if (this.gain && this.ctx) {
      try { this.gain.gain.setValueAtTime(this.gainVal, this.ctx.currentTime); } catch { /* yok say */ }
    }
  }
  private startedAt = 0;
  private offset = 0;
  playing = false;
  duration = 0;
  sampleRate = 48000;
  private mono: Float32Array | null = null;

  /** Önceden hesaplanmış spektrum cache'i (hop başına 256 bin, uint8). */
  private levelCache: Uint8Array | null = null;
  private hitsCache: Float32Array | null = null;
  private beatCache: Float32Array | null = null;
  private analysisFrames = 0;
  readonly analysisHop = 512;
  analysisReady = false;

  /** Beat darbesi (0..1): beat grid'de 1, sonra ~250ms sönüm. */
  beatAt(t: number): number {
    if (!this.beatCache) return 0;
    const idx = Math.max(0, Math.min(this.beatCache.length - 1, Math.round((t * this.sampleRate) / this.analysisHop)));
    return this.beatCache[idx] ?? 0;
  }

  /** Hits (geçici vuruşlar, 0..1). */
  hitsAt(t: number): number {
    if (!this.hitsCache) return 0;
    const idx = Math.max(0, Math.min(this.hitsCache.length - 1, Math.round((t * this.sampleRate) / this.analysisHop)));
    return this.hitsCache[idx] ?? 0;
  }

  /** Zamanı `t`'de BİTEN pencereden dalga formu (Scroll modu). */
  getWaveformEndingAt(t: number, bins: number): number[] {
    const out = new Array(bins).fill(0);
    if (!this.mono) return out;
    const end = Math.floor(t * this.sampleRate);
    const start = end - FFT_SIZE;
    for (let b = 0; b < bins; b++) {
      const mid = start + Math.floor(((b + 0.5) / bins) * FFT_SIZE);
      out[b] = mid >= 0 && mid < this.mono.length ? this.mono[mid] : 0;
    }
    return out;
  }

  async load(src: string): Promise<number> {
    this.stopSource();
    if (!this.ctx) this.ctx = new AudioContext();
    await this.ctx.resume();
    const resp = await fetch(src);
    const data = await resp.arrayBuffer();
    this.buffer = await this.ctx.decodeAudioData(data);
    this.duration = this.buffer.duration;
    this.sampleRate = this.buffer.sampleRate;
    this.offset = 0;
    this.playing = false;
    // export FFT'si için mono karışım
    const ch0 = this.buffer.getChannelData(0);
    if (this.buffer.numberOfChannels > 1) {
      const ch1 = this.buffer.getChannelData(1);
      this.mono = new Float32Array(ch0.length);
      for (let i = 0; i < ch0.length; i++) this.mono[i] = (ch0[i] + ch1[i]) / 2;
    } else {
      this.mono = ch0;
    }
    this.peaksCache = null;
    this.levelCache = null;
    this.hitsCache = null;
    this.beatCache = null;
    this.analysisFrames = 0;
    this.analysisReady = false;
    return this.duration;
  }

  /**
   * Tüm şarkının spektrumunu BİR KEZ hesaplar ve cache'ler.
   * Hop = 512 örnek (~86 Hz @44.1k). Sonrasında önizleme/export/seek
   * FFT koşmadan cache'ten okur. Şarkı verisi sabit olduğu için
   * tekrar analiz etmek hem yavaş hem gereksiz.
   */
  async precomputeAnalysis(
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    if (!this.mono || this.analysisReady) return;
    const total = Math.max(1, Math.ceil(this.mono.length / this.analysisHop));
    const cache = new Uint8Array(total * 256);
    for (let f = 0; f < total; f++) {
      const levels = this.computeFftLevels(f * this.analysisHop, 256);
      const base = f * 256;
      for (let b = 0; b < 256; b++) {
        cache[base + b] = Math.round(Math.max(0, Math.min(1, levels[b])) * 255);
      }
      if (f % 256 === 255 || f === total - 1) {
        onProgress?.(f + 1, total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    // Hits (onset flux) + Beat grid — reaktörler için bir kez hesaplanır
    const mono = this.mono;
    const rms = new Float32Array(total);
    for (let f = 0; f < total; f++) {
      const from = f * this.analysisHop;
      let sum = 0;
      const to = Math.min(mono.length, from + this.analysisHop);
      for (let i = from; i < to; i++) sum += mono[i] * mono[i];
      rms[f] = to > from ? Math.sqrt(sum / (to - from)) : 0;
    }
    const flux = new Float32Array(total);
    for (let f = 1; f < total; f++) flux[f] = Math.max(0, rms[f] - rms[f - 1]);
    const hits = new Float32Array(total);
    for (let f = 0; f < total; f++) {
      const raw = Math.max(0, Math.min(1, flux[f] * 6));
      hits[f] = Math.max(raw, (hits[f - 1] ?? 0) * 0.82);
    }
    // Beat periyodu: onset otokorelasyon (60–180 BPM)
    const hopSec = this.analysisHop / this.sampleRate;
    const pMin = Math.max(8, Math.round(60 / (180 * hopSec)));
    const pMax = Math.min(total - 1, Math.round(60 / (60 * hopSec)));
    let bestP = pMin;
    let bestScore = -Infinity;
    for (let p = pMin; p <= pMax; p++) {
      let score = 0;
      for (let f = 0; f + p < total; f++) score += flux[f] * flux[f + p];
      if (score > bestScore) {
        bestScore = score;
        bestP = p;
      }
    }
    // Faz: ilk periyottaki en güçlü onset
    let phase = 0;
    let phaseVal = -Infinity;
    for (let f = 0; f < Math.min(bestP, total); f++) {
      if (flux[f] > phaseVal) {
        phaseVal = flux[f];
        phase = f;
      }
    }
    const beat = new Float32Array(total);
    let cur = 0;
    for (let f = 0; f < total; f++) {
      if (f >= phase && (f - phase) % bestP === 0) cur = 1;
      else cur *= 0.955;
      beat[f] = cur;
    }
    this.hitsCache = hits;
    this.beatCache = beat;
    const detected = 60 / (bestP * hopSec);
    this.bpm = Math.round(Math.max(60, Math.min(180, detected < 80 ? detected * 2 : detected)));

    this.levelCache = cache;
    this.analysisFrames = total;
    this.analysisReady = true;
  }

  /** Tek merkez örneklem için FFT seviyeleri (cache yoksa/bins!=256 kullanılır). */
  private computeFftLevels(center: number, bins: number): number[] {
    const out = new Array(bins).fill(0);
    if (!this.mono) return out;
    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    const start = center - FFT_SIZE / 2;
    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = start + i;
      const s = idx >= 0 && idx < this.mono.length ? this.mono[idx] : 0;
      const x = (2 * Math.PI * i) / (FFT_SIZE - 1);
      const w = 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x); // Blackman
      re[i] = s * w;
    }
    fft(re, im);
    const nyquistBins = FFT_SIZE / 2;
    for (let b = 0; b < bins; b++) {
      const from = logBin(b, bins, nyquistBins);
      const to = logBin(b + 1, bins, nyquistBins);
      let sum = 0;
      let count = 0;
      for (let k = Math.max(1, from); k < Math.max(to, from + 1) && k < nyquistBins; k++) {
        sum += Math.sqrt(re[k] * re[k] + im[k] * im[k]);
        count++;
      }
      const mag = count > 0 ? sum / count : 0;
      out[b] = Math.min(1, Math.sqrt(mag) * 1.6);
    }
    return out;
  }

  get loaded(): boolean {
    return !!this.buffer;
  }

  /** Whisper için 16 kHz mono örnekler (doğrusal yeniden örnekleme) */
  getMono16k(): Float32Array | null {
    if (!this.mono) return null;
    const srcRate = this.sampleRate;
    const dstRate = 16000;
    if (srcRate === dstRate) return this.mono.slice();
    const out = new Float32Array(Math.floor((this.mono.length * dstRate) / srcRate));
    for (let i = 0; i < out.length; i++) {
      const pos = (i * srcRate) / dstRate;
      const i0 = Math.floor(pos);
      const fr = pos - i0;
      const a = this.mono[i0] ?? 0;
      const b = this.mono[i0 + 1] ?? a;
      out[i] = a + (b - a) * fr;
    }
    return out;
  }

  /** Tahmini tempo (BPM); analiz sonrası beat gridinden hesaplanır. */
  bpm = 124;

  /** Dosyasız demo şarkı: 124 BPM, ~31 sn synthwave döngüsü (kick/bass/hat/snare/arp/pad). */
  loadDemo(): number {
    this.stopSource();
    if (!this.ctx) this.ctx = new AudioContext();
    void this.ctx.resume();
    const sr = this.ctx.sampleRate;
    this.sampleRate = sr;
    const dur = 31;
    this.bpm = 124;
    this.buffer = this.ctx.createBuffer(1, Math.floor(sr * dur), sr);
    const data = this.buffer.getChannelData(0);
    const bpm = 124;
    const beat = 60 / bpm;
    // Am – F – C – G kökleri (Hz)
    const roots = [55, 43.65, 65.41, 49];
    const chords: [number, number, number][] = [
      [220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66],
    ];
    let noiseSeed = 22222;
    const noise = () => { noiseSeed = (Math.imul(noiseSeed, 1664525) + 1013904223) >>> 0; return noiseSeed / 4294967296 - 0.5; };
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      const bar = Math.floor(t / (beat * 4)) % 4;
      const inBar = t % (beat * 4);
      const beatPhase = t % beat;
      const kick = Math.exp(-beatPhase * 13) * Math.sin(2 * Math.PI * 52 * t);
      const root = roots[bar];
      const bassNote = Math.floor(inBar / (beat / 2)) % 2 === 0 ? root : root * 1.5;
      const bassEnv = Math.exp(-((inBar % (beat / 2)) * 7));
      const bass = (Math.sin(2 * Math.PI * bassNote * t) * 0.7 + Math.sin(2 * Math.PI * bassNote * 2 * t) * 0.25) * bassEnv;
      const snareAt = inBar % (beat * 2);
      const snare = snareAt > beat * 0.95 && snareAt < beat * 1.45 ? noise() * Math.exp(-(snareAt - beat) * 18) * 0.7 : 0;
      const hatPhase = t % (beat / 2);
      const hat = (inBar % beat) > beat / 2 ? noise() * Math.exp(-hatPhase * 30) * 0.18 : 0;
      const arpIdx = Math.floor(t / (beat / 2)) % 6;
      const arpNotes = [0, 1, 2, 1, 2, 0];
      const arpFreq = chords[bar][arpNotes[arpIdx]] * 2;
      const arpEnv = Math.exp(-((t % (beat / 2)) * 9));
      const arp = Math.sin(2 * Math.PI * arpFreq * t) * 0.16 * arpEnv;
      const pad = chords[bar].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) * 0.045;
      const fade = Math.min(1, t / 0.4, Math.max(0, (dur - t) / 0.6));
      data[i] = Math.tanh((kick * 0.85 + bass * 0.8 + snare + hat + arp + pad) * 0.9) * fade;
    }
    this.mono = data;
    this.peaksCache = null;
    this.levelCache = null;
    this.hitsCache = null;
    this.beatCache = null;
    this.analysisFrames = 0;
    this.analysisReady = false;
    this.duration = dur;
    this.offset = 0;
    this.playing = false;
    return dur;
  }

  private stopSource(): void {
    if (this.source) {
      // ÖNEMLİ: onended'ı önce temizle — stop() eski kaynağın onended'ını
      // asenkron tetikler; temizlenmezse yeni kaynağın playing/offset
      // durumunu sıfırlar (seek sonrası kaldığı yerden devam etmeme bug'ı).
      this.source.onended = null;
      try { this.source.stop(); } catch { /* zaten durdu */ }
      this.source.disconnect();
      this.source = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.gain) {
      this.gain.disconnect();
      this.gain = null;
    }
    this.playing = false;
  }

  play(): void {
    if (!this.buffer || !this.ctx) return;
    this.stopSource();
    const ctx = this.ctx;
    void ctx.resume();
    this.source = ctx.createBufferSource();
    this.source.buffer = this.buffer;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = FFT_SIZE;
    this.analyser.smoothingTimeConstant = 0.75;
    this.gain = ctx.createGain();
    this.gain.gain.value = this.gainVal;
    this.source.connect(this.gain);
    this.gain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    const startPos = this.offset % this.duration;
    this.source.start(0, startPos);
    this.startedAt = ctx.currentTime;
    this.offset = startPos0(this.offset, this.duration);
    this.playing = true;
    const src = this.source;
    src.onended = () => {
      // Yalnızca hâlâ geçerli kaynak doğal bittiyse sıfırla (seek yarışı yok)
      if (this.source === src && this.playing) {
        this.playing = false;
        this.offset = 0;
      }
    };
  }

  pause(): void {
    if (!this.ctx) return;
    this.offset = this.getTime();
    this.stopSource();
  }

  seek(t: number): void {
    this.offset = Math.max(0, Math.min(t, Math.max(0, this.duration - 0.01)));
    if (this.playing) this.play();
  }

  getTime(): number {
    if (!this.ctx || !this.buffer) return this.offset;
    if (!this.playing) return this.offset;
    const t = this.offset + (this.ctx.currentTime - this.startedAt);
    return Math.min(t, this.duration);
  }

  private peaksCache: { count: number; peaks: number[] } | null = null;

  /** Timeline genel görünümü için tüm sesin tepe zarfı (0..1). */
  getPeaks(count = 220): number[] {
    if (!this.mono) return new Array(count).fill(0);
    if (this.peaksCache && this.peaksCache.count === count) return this.peaksCache.peaks;
    const peaks = new Array(count).fill(0);
    const per = this.mono.length / count;
    for (let b = 0; b < count; b++) {
      let m = 0;
      const from = Math.floor(b * per);
      const to = Math.min(this.mono.length, Math.floor((b + 1) * per));
      for (let i = from; i < to; i++) {
        const a = Math.abs(this.mono[i]);
        if (a > m) m = a;
      }
      peaks[b] = m;
    }
    this.peaksCache = { count, peaks };
    return peaks;
  }

  /** Önizleme dalga formu: AnalyserNode zaman verisinden `bins` örnek (-1..1). */
  getWaveformBins(bins: number): number[] {
    const out = new Array(bins).fill(0);
    if (!this.analyser || !this.playing) return out;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    for (let i = 0; i < bins; i++) {
      const idx = Math.floor((i / bins) * data.length);
      out[i] = data[idx] ?? 0;
    }
    return out;
  }

  /** Export dalga formu: `t` merkezli pencereden işaretli `bins` örnek (-1..1). */
  getWaveformAt(t: number, bins: number): number[] {
    const out = new Array(bins).fill(0);
    if (!this.mono) return out;
    const center = Math.floor(t * this.sampleRate);
    const start = center - FFT_SIZE / 2;
    for (let b = 0; b < bins; b++) {
      const mid = start + Math.floor(((b + 0.5) / bins) * FFT_SIZE);
      out[b] = mid >= 0 && mid < this.mono.length ? this.mono[mid] : 0;
    }
    return out;
  }

  /** Önizleme: AnalyserNode'dan log-ölçekli `bins` adet seviye (0..1). */
  getLevels(bins: number): number[] {
    const out = new Array(bins).fill(0);
    if (!this.analyser || !this.playing) return out;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    for (let i = 0; i < bins; i++) {
      const idx = logBin(i, bins, data.length);
      out[i] = (data[idx] ?? 0) / 255;
    }
    return out;
  }

  /**
   * Export: `t` anındaki spektrum (deterministik).
   * `bins` adet log-ölçekli seviye döner.
   */
  getLevelsAt(t: number, bins: number): number[] {
    if (!this.mono) return new Array(bins).fill(0);
    // Cache varsa FFT koşmadan oku (asıl yol bu)
    if (this.levelCache && bins === 256 && this.analysisFrames > 0) {
      const idx = Math.max(
        0,
        Math.min(this.analysisFrames - 1, Math.round((t * this.sampleRate) / this.analysisHop)),
      );
      const base = idx * 256;
      const out = new Array(256);
      for (let b = 0; b < 256; b++) out[b] = (this.levelCache[base + b] ?? 0) / 255;
      return out;
    }
    return this.computeFftLevels(Math.floor(t * this.sampleRate), bins);
  }
}

function startPos0(v: number, d: number): number {
  return d > 0 ? v % d : 0;
}

function logBin(i: number, bins: number, total: number): number {
  const minF = 1;
  const ratio = i / Math.max(1, bins);
  const idx = Math.floor(minF * Math.pow(total / minF, ratio));
  return Math.max(0, Math.min(total - 1, idx));
}
