/**
 * pulseviz-w referans canvas hattının bire bir TS portu:
 * WMV.drawScene / drawClipLayer / motionMods / rxMods / computeTrMods +
 * VIS/OVERLAYS/ELEMENT_TYPES çizicileri. Modelimizdeki Item'lar her karede
 * referans clip nesnesine çevrilir (frame + params). Çizim alanı W x H px;
 * önizleme kutu boyutunda x DPR, export çıktı çözünürlüğünde çalışır.
 */
import type { AudioFeatures } from "./render";
import { applyCurve, applyEffects, evalReactor, splineEaseY, splineSamples } from "./render";
import type { ReactorBinding } from "./types";
import { drawExtraVisualizer, drawOverlayFx } from "./visualizers";
import { itemBoxPx, seededRandom } from "./render";
import type { BellItem, ConfettiItem, Item, LikeItem, LogoItem, Scene, SceneEffect, SubscribeItem, YoutubeItem } from "./types";

export interface WmvFrame {
  bass: number; mid: number; high: number; loud: number; hit: number; kick: number;
  snare: number; hat: number; beat: number; bpm: number;
  bins: number[]; scope: number[]; peaks: number[]; progress: number;
}

export function toWmvFrame(f: AudioFeatures, bpm: number): WmvFrame {
  return {
    bass: f.bass, mid: f.mid, high: f.high, loud: (f.rms + f.level) / 2,
    hit: f.hits, kick: f.kick, snare: f.snare, hat: f.hat, beat: f.beat, bpm: bpm || 124,
    bins: f.levels, scope: f.waveform,
    peaks: f.songPeaks && f.songPeaks.length ? f.songPeaks : f.levels,
    progress: f.progress,
  };
}

export function fakeFrame(t: number, bpm = 124): WmvFrame {
  const beatPh = (t * bpm / 60) % 1;
  const kick = Math.exp(-beatPh * 7);
  const bins = Array.from({ length: 48 }, (_, i) => {
    const fr = i / 48;
    return clamp(0.28 + 0.5 * Math.abs(Math.sin(t * 1.7 + i * 0.55)) * (1 - fr * 0.55) + kick * 0.35 * Math.max(0, 1 - fr * 2.4) + 0.12 * Math.sin(t * 3.1 + i * 1.3), 0, 1);
  });
  const peaks = Array.from({ length: 240 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.09 + t)) * (0.5 + 0.5 * Math.abs(Math.sin(i * 0.013))));
  const scope = fakeScope(t);
  const beatNum = Math.floor(t * bpm / 60);
  const ph = ((t * bpm / 60) % 1 + 1) % 1;
  const snare = beatNum % 4 === 1 || beatNum % 4 === 3 ? Math.exp(-ph * 7) : 0;
  const hat = Math.exp(-(((ph + 0.5) % 1)) * 11) * 0.85;
  return {
    bass: clamp(bins[0] * 0.5 + bins[5] * 0.5 + kick * 0.25, 0, 1.2),
    mid: clamp(0.4 + 0.25 * Math.sin(t * 0.9), 0, 1),
    high: clamp(0.35 + 0.3 * Math.sin(t * 2.3 + 1), 0, 1),
    loud: clamp(0.5 + 0.25 * Math.sin(t * 1.3) + kick * 0.2, 0, 1.2),
    hit: kick, kick, snare, hat, beat: Math.exp(-ph * 6) * (beatNum % 4 === 0 ? 1 : 0.72),
    bpm, bins, scope, peaks, progress: 0,
  };
}
export function fakeScope(t: number): number[] {
  return Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.11 + t * 7) * 0.6 * Math.sin(i * 0.013 + t * 2) + Math.sin(i * 0.031 - t * 4) * 0.25);
}

/* ---------------- yardımcılar (referansla aynı) ---------------- */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function hexRgb(hex: string): [number, number, number] {
  let h = (hex || "#ffffff").replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(hex: string, a: number): string {
  const c = hexRgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
export function mixHex(h1: string, h2: string, t: number): string {
  const a = hexRgb(h1), b = hexRgb(h2);
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(",")})`;
}
function seededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
export function binsAt(frame: WmvFrame, count: number, range?: string): Float32Array {
  const bins = frame.bins || [];
  const out = new Float32Array(count);
  let lo = 0, hi = bins.length;
  if (range === "low") hi = Math.max(4, Math.round(bins.length * 0.3));
  else if (range === "mids") { lo = Math.round(bins.length * 0.25); hi = Math.round(bins.length * 0.7); }
  else if (range === "highs") lo = Math.round(bins.length * 0.65);
  else if (range === "bass") hi = Math.max(4, Math.round(bins.length * 0.22));
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < count; i++) {
    const pos = lo + (i / (count - 1 || 1)) * span;
    const i0 = Math.floor(pos), i1 = Math.min(bins.length - 1, i0 + 1), f = pos - i0;
    const v = lerp(bins[i0] || 0, bins[i1] || 0, f);
    out[i] = clamp(Math.pow(Math.max(0, v), 0.85) * 1.08, 0, 1.15);
  }
  return out;
}
function validColor(c: unknown): boolean {
  return typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c) && isFinite(parseInt(c.replace("#", ""), 16));
}
export function makeGrad(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, colors?: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const cs = (colors && colors.length ? colors : ["#22d3ee", "#a855f7"]).map((c) => (validColor(c) ? c : "#888888"));
  cs.forEach((c, i) => g.addColorStop(cs.length === 1 ? 0 : i / (cs.length - 1), c));
  return g;
}
export function hueShiftHex(hex: string, deg: number): string {
  if (!hex || hex[0] !== "#" || (hex.length !== 7 && hex.length !== 4)) return hex;
  let r: number, g: number, b: number;
  if (hex.length === 4) { r = parseInt(hex[1] + hex[1], 16); g = parseInt(hex[2] + hex[2], 16); b = parseInt(hex[3] + hex[3], 16); }
  else { r = parseInt(hex.slice(1, 3), 16); g = parseInt(hex.slice(3, 5), 16); b = parseInt(hex.slice(5, 7), 16); }
  const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), dl = mx - mn;
  let h = 0;
  if (dl > 0) { if (mx === R) h = ((G - B) / dl) % 6; else if (mx === G) h = (B - R) / dl + 2; else h = (R - G) / dl + 4; h *= 60; if (h < 0) h += 360; }
  const s = dl === 0 ? 0 : mx === 0 ? 0 : dl / mx, l = (mx + mn) / 2;
  h = ((h + deg) % 360 + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  let R2 = 0, G2 = 0, B2 = 0;
  if (h < 60) { R2 = c; G2 = x; } else if (h < 120) { R2 = x; G2 = c; } else if (h < 180) { G2 = c; B2 = x; } else if (h < 240) { G2 = x; B2 = c; } else if (h < 300) { R2 = x; B2 = c; } else { R2 = c; B2 = x; }
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return "#" + to(R2) + to(G2) + to(B2);
}
export interface WmvBox { x: number; y: number; w: number; h: number; cx: number; cy: number }
export function clipBox(frame: { x: number; y: number; w: number; h: number }, W: number, H: number): WmvBox {
  const x = frame.x * W, y = frame.y * H, w = frame.w * W, h = frame.h * H;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}
export function drawBackgroundW(ctx: CanvasRenderingContext2D, W: number, H: number, bg?: { colors: string[]; direction?: string } | null): void {
  if (!bg || !bg.colors || !bg.colors.length) { ctx.fillStyle = "#05060a"; ctx.fillRect(0, 0, W, H); return; }
  let g: CanvasGradient;
  if (bg.direction === "radial") g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.75);
  else if (bg.direction === "to-right") g = ctx.createLinearGradient(0, 0, W, 0);
  else if (bg.direction === "diagonal") g = ctx.createLinearGradient(0, 0, W, H);
  else g = ctx.createLinearGradient(0, 0, 0, H);
  bg.colors.forEach((c, i) => g.addColorStop(bg.colors.length === 1 ? 0 : i / (bg.colors.length - 1), validColor(c) ? c : "#111827"));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/* ---------------- VISUALIZERS (bire bir port) ---------------- */
export type WmvParams = Record<string, number | string | boolean | string[]>;
function pn(p: WmvParams, k: string, def: number): number {
  const v = p[k];
  return typeof v === "number" ? v : def;
}
function pc(p: WmvParams): string[] {
  const v = p.colors;
  return Array.isArray(v) && v.length ? v : ["#22d3ee", "#a855f7", "#f472b6"];
}
function pr(p: WmvParams): string | undefined {
  const v = p.range;
  return typeof v === "string" ? v : undefined;
}

function drawBars(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const n = Math.round(pn(p, "count", 56)), vals = binsAt(f, n, pr(p));
  const mLen = p.mirrorLen != null ? clamp(Number(p.mirrorLen), 0, 1) : 0;
  const base = b.y + b.h * (1 - 0.38 * mLen), step = b.w / n, bw = Math.min(step * 0.96, Math.max(1.2, step * 0.8 * pn(p, "thickness", 1)));
  const grad = makeGrad(ctx, 0, base, 0, b.y, colors);
  ctx.save(); ctx.shadowColor = colors[0]; ctx.shadowBlur = 18 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16);
  ctx.fillStyle = grad;
  const bars: { x: number; h: number }[] = [], hFac = 0.86 - 0.31 * mLen;
  const minHPx = pn(p, "minHeight", 0) * b.h;
  const outlineV = pn(p, "outline", 0);
  const capV = String(p.cap ?? "none");
  const roundV = pn(p, "roundness", 0);
  const songMode = String(p.dataMode ?? "spectrum") === "song";
  for (let i = 0; i < n; i++) {
    const v = clamp(vals[i] * pn(p, "reactivity", 1), 0, 1.3);
    const h = Math.max(2, Math.min(Math.max(v * b.h * hFac * pn(p, "amplitude", 0.75), minHPx), Math.max(2, base - b.y)));
    const x = b.x + i * step + (step - bw) / 2;
    bars.push({ x, h });
    const rr = roundV > 0 ? roundV * (bw / 2) : Math.min(6, bw / 2);
    ctx.globalAlpha = songMode && n > 1 && i / (n - 1) > (f.progress || 0) ? 0.35 : 1;
    ctx.beginPath(); ctx.roundRect(x, base - h, bw, h, [rr, rr, 0, 0]); ctx.fill();
    if (outlineV > 0) { ctx.strokeStyle = `rgba(255,255,255,${(outlineV * 0.85).toFixed(2)})`; ctx.lineWidth = Math.max(1, outlineV * 3); ctx.stroke(); }
    if (capV === "dot") { ctx.beginPath(); ctx.arc(x + bw / 2, base - h - Math.max(2, bw * 0.18), Math.max(1.5, bw * 0.3), 0, 7); ctx.fill(); }
    else if (capV === "segment") { ctx.fillRect(x, base - h - Math.max(3, h * 0.07), bw, Math.max(2, h * 0.055)); }
    ctx.globalAlpha = 1;
  }
  if (mLen > 0) {
    const rg = ctx.createLinearGradient(0, base, 0, b.y + b.h);
    rg.addColorStop(0, rgba(colors[0], 0.4 * mLen)); rg.addColorStop(1, rgba(colors[0], 0));
    ctx.fillStyle = rg; ctx.shadowBlur = 0;
    for (const bar of bars) { const rh = Math.min(bar.h * 0.65, b.h * 0.36 * mLen); ctx.fillRect(bar.x, base, bw, rh); }
  }
  ctx.restore();
}
function drawMirrorBars(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const n = Math.round(pn(p, "count", 48)), vals = binsAt(f, n, pr(p)), mid = b.cy, step = b.w / n, bw = Math.min(step * 0.96, Math.max(1.2, step * 0.8 * pn(p, "thickness", 1)));
  const grad = makeGrad(ctx, b.x, b.y, b.x + b.w, b.y, colors);
  const minHPx = pn(p, "minHeight", 0) * b.h;
  const outlineV = pn(p, "outline", 0);
  const capV = String(p.cap ?? "none");
  const roundV = pn(p, "roundness", 0);
  const songMode = String(p.dataMode ?? "spectrum") === "song";
  ctx.save(); ctx.shadowColor = colors[1] || colors[0]; ctx.shadowBlur = 16 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.fillStyle = grad;
  for (let i = 0; i < n; i++) {
    const v = clamp(vals[i] * pn(p, "reactivity", 1), 0, 1.3);
    const h = Math.min(Math.max(v * b.h * 0.44 * pn(p, "amplitude", 0.75), minHPx), b.h / 2);
    const x = b.x + i * step + (step - bw) / 2;
    const rr = roundV > 0 ? roundV * (bw / 2) : 0;
    ctx.globalAlpha = songMode && n > 1 && i / (n - 1) > (f.progress || 0) ? 0.35 : 1;
    for (const yy of [mid - h, mid]) {
      ctx.beginPath(); ctx.roundRect(x, yy, bw, h, rr); ctx.fill();
      if (outlineV > 0) { ctx.strokeStyle = `rgba(255,255,255,${(outlineV * 0.85).toFixed(2)})`; ctx.lineWidth = Math.max(1, outlineV * 3); ctx.stroke(); }
    }
    if (capV === "dot") {
      ctx.beginPath(); ctx.arc(x + bw / 2, mid - h - Math.max(2, bw * 0.18), Math.max(1.5, bw * 0.3), 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + bw / 2, mid + h + Math.max(2, bw * 0.18), Math.max(1.5, bw * 0.3), 0, 7); ctx.fill();
    } else if (capV === "segment") {
      ctx.fillRect(x, mid - h - Math.max(3, h * 0.07), bw, Math.max(2, h * 0.055));
      ctx.fillRect(x, mid + h + 2, bw, Math.max(2, h * 0.055));
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
function drawDots(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const n = Math.round(pn(p, "count", 36)), vals = binsAt(f, n, pr(p)), base = b.y + b.h, cw = b.w / n;
  const gap = pn(p, "gap", 4);
  const szF = Math.min(2, Math.max(0.05, pn(p, "size", 0.5)));
  const r = Math.min(cw * 0.48, Math.max(1.2, cw * 0.16 * szF * 2 - gap * 0.5));
  const grad = makeGrad(ctx, b.x, base, b.x + b.w, b.y, colors);
  ctx.save(); ctx.shadowColor = colors[0]; ctx.shadowBlur = 10 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.fillStyle = grad;
  for (let i = 0; i < n; i++) {
    const v = clamp(vals[i] * pn(p, "reactivity", 1), 0, 1.3), dots = Math.max(1, Math.min(Math.round(v * 14 * pn(p, "amplitude", 0.75)), Math.max(1, Math.floor(b.h / Math.max(1, r * 2.5 + gap))))), x = b.x + i * cw + cw / 2;
    for (let d = 0; d < dots; d++) { ctx.beginPath(); ctx.arc(x, base - d * (r * 2.5 + gap) - r, r, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}
function circleCenter(b: WmvBox, p: WmvParams) {
  return { cx: b.cx, cy: b.cy, r: Math.min(b.w, b.h) * pn(p, "radius", 0.3) };
}
function drawCircleBars(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const { cx, cy, r } = circleCenter(b, p), n = Math.round(pn(p, "count", 84)), vals = binsAt(f, n, pr(p)), arcDeg = pn(p, "arc", 360), arc = arcDeg * Math.PI / 180, start = -Math.PI / 2 - arc / 2;
  const grad = makeGrad(ctx, cx - r, cy - r, cx + r, cy + r, colors);
  ctx.save(); ctx.strokeStyle = grad; ctx.shadowColor = colors[0]; ctx.shadowBlur = 14 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const a = start + arc * (n === 1 ? 0 : i / (n - 1));
    const v = clamp(vals[i] * pn(p, "reactivity", 1), 0, 1.4);
    const len = Math.min(4 + v * b.h * 0.26 * pn(p, "amplitude", 0.75), Math.max(0, Math.min(b.w, b.h) / 2 - r));
    ctx.lineWidth = Math.max(1.5, (arc * r / Math.max(1, n)) * (pn(p, "thickness", 1) * 0.62));
    ctx.globalAlpha = 0.25 + 0.75 * v;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.lineTo(cx + Math.cos(a) * (r + len), cy + Math.sin(a) * (r + len)); ctx.stroke();
  }
  ctx.restore();
}
function drawLine(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const n = clamp(Math.round(b.w / Math.max(2, pn(p, "gap", 6))), 8, 400);
  const grad = makeGrad(ctx, b.x, 0, b.x + b.w, 0, colors);
  const vals48 = binsAt(f, 48, pr(p));
  ctx.save(); ctx.lineJoin = "round"; ctx.lineCap = "round";
  const path = () => {
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const x = b.x + (i / n) * b.w;
      const ph = (i / n) * pn(p, "frequency", 1) * 6 + t * pn(p, "speed", 1) * 2;
      const vi = vals48[Math.floor((i / n) * 47)] || 0.3;
      const y = b.cy + Math.sin(ph) * b.h * 0.3 * pn(p, "amplitude", 0.75) * vi * (0.4 + f.bass * 0.8 * pn(p, "reactivity", 1)) + Math.sin(ph * 2.7 + 1.3) * b.h * 0.06 * (0.3 + f.high);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
  };
  if (p.fill) {
    path(); ctx.lineTo(b.x + b.w, b.y + b.h); ctx.lineTo(b.x, b.y + b.h); ctx.closePath();
    const g2 = makeGrad(ctx, 0, b.cy, 0, b.y + b.h, colors);
    ctx.globalAlpha = 0.32; ctx.fillStyle = g2; ctx.fill(); ctx.globalAlpha = 1;
  }
  ctx.shadowColor = colors[0]; ctx.shadowBlur = 16 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.strokeStyle = grad; ctx.lineWidth = 2.6 * pn(p, "thickness", 1);
  path(); ctx.stroke();
  const echo = pn(p, "echo", 0);
  if (echo) { ctx.globalAlpha = 0.35; ctx.lineWidth = 1.6 * pn(p, "thickness", 1); ctx.save(); ctx.translate(0, 10 * echo); path(); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1; }
  ctx.restore();
}
function drawCircleLine(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const { cx, cy, r } = circleCenter(b, p), n = 160, vals = binsAt(f, 48, pr(p));
  const grad = makeGrad(ctx, cx - r * 1.4, cy, cx + r * 1.4, cy, colors);
  ctx.save(); ctx.strokeStyle = grad; ctx.shadowColor = colors[0]; ctx.shadowBlur = 18 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineWidth = 2.4 * pn(p, "thickness", 1); ctx.lineJoin = "round";
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const vi = vals[Math.floor((i / n) * 47)] || 0.3;
    const rr = r + (vi - 0.25) * b.h * 0.3 * pn(p, "amplitude", 0.75) * (0.5 + f.bass * 0.7 * pn(p, "reactivity", 1)) + Math.sin(a * 3 + t * 2) * 2;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.stroke();
  const echoRings = Math.round(pn(p, "echoRings", 0));
  if (echoRings) {
    for (let k = 1; k <= echoRings; k++) {
      ctx.globalAlpha = 0.35 / k;
      ctx.beginPath(); ctx.arc(cx, cy, r + k * 14 * pn(p, "echoSpread", 1) + Math.sin(t * 2 + k) * 3, 0, 7); ctx.lineWidth = 1.4; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}


function drawOrbFire(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, p: WmvParams, f: WmvFrame, t: number, shape: string) {
  const fire = pn(p, "fire", 0);
  if (!fire || fire <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const rand = seededRand(777);
  const count = Math.floor(120 * fire);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, seed = rand();
    const cyc = ((seed + t * 0.45 * (0.6 + f.bass)) % 1 + 1) % 1;
    const ca = Math.cos(a), sa = Math.sin(a);
    let dx: number, dy: number;
    if (shape === "square") { const sc = R / Math.max(Math.abs(ca), Math.abs(sa), 0.0001); dx = ca * sc; dy = sa * sc; }
    else if (shape === "rounded") { dx = R * Math.sign(ca) * Math.pow(Math.abs(ca), 0.5); dy = R * Math.sign(sa) * Math.pow(Math.abs(sa), 0.5); }
    else { dx = ca * R; dy = sa * R; }
    const radial = 1.03 + cyc * 0.3;
    const x = cx + dx * radial + Math.sin(a * 3 + t * 2) * 2;
    const y = cy + dy * radial - cyc * R * 0.38;
    const s = (1 - cyc) * R * 0.13 * fire * (0.7 + f.bass * 0.6 + f.hit * 0.4);
    if (s <= 0.5) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, s * 2.2);
    g.addColorStop(0, `rgba(253,224,171,${(0.85 * (1 - cyc) * fire).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(249,115,22,${(0.55 * (1 - cyc) * fire).toFixed(3)})`);
    g.addColorStop(1, "rgba(220,38,38,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s * 2.2, 0, 7); ctx.fill();
  }
  ctx.restore();
}

let _orbSnap: HTMLCanvasElement | null = null;
let _orbScratch2: HTMLCanvasElement | null = null;

function drawOrb(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number, image: CanvasImageSource | null, rotation: number) {
  const colors = pc(p);
  const { cx, cy: cyC } = circleCenter(b, p);
  const mLenR0 = p.mirrorLen != null ? clamp(Number(p.mirrorLen), 0, 1) : 0.68;
  // Orb + ayna bandı çerçeveye doğal olarak sığsın (yarıçapı kutuya kelepçele, merkezi kaydır)
  const Rraw = Math.min(b.w, b.h) * pn(p, "radius", 0.5) * (1 + f.bass * 0.14 * pn(p, "reactivity", 1));
  const R = Math.max(2, Math.min(Rraw, b.w / 2, b.h / (2 + 0.62 * mLenR0)));
  const cy = mLenR0 > 0 ? b.y + (b.h - (2 * R + R * mLenR0 * 0.62)) / 2 + R : cyC;
  const cornerFrac = p.corner != null ? clamp(Number(p.corner), 0, 0.5) : 0.5;
  const orbShape = cornerFrac <= 0.001 ? "square" : cornerFrac >= 0.49 ? "circle" : "rounded";
  const orbPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.roundRect(cx - R, cy - R, 2 * R, 2 * R, Math.min(R, cornerFrac * 2 * R));
  };
  const plainGrad = () => {
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.25);
    g.addColorStop(0, colors[2] || "#ffffff"); g.addColorStop(0.45, colors[1] ?? colors[0]); g.addColorStop(1, colors[0]);
    ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  };
  ctx.save();
  orbPath(ctx); ctx.clip();
  if (image) {
    const iw = (image as HTMLImageElement).width || (image as HTMLVideoElement).videoWidth || 1;
    const ih = (image as HTMLImageElement).height || (image as HTMLVideoElement).videoHeight || 1;
    const s = Math.max((2 * R) / iw, (2 * R) / ih);
    ctx.drawImage(image, cx - iw * s / 2, cy - ih * s / 2, iw * s, ih * s);
  } else {
    plainGrad();
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.font = `700 ${R * 0.32}px Inter,sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("♪", cx, cy);
  }
  const sheen = ctx.createLinearGradient(cx - R, cy, cx + R, cy);
  sheen.addColorStop(0, "rgba(255,255,255,.20)"); sheen.addColorStop(0.5, "rgba(255,255,255,0)"); sheen.addColorStop(1, "rgba(0,0,0,.22)");
  ctx.fillStyle = sheen; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  ctx.restore();
  // Mirror (referans: snapshot + eğik/yansımalı/kırpılmış/blur'lu)
  const mLenR = mLenR0;
  if (mLenR > 0 && ctx.canvas.width > 0) {
    try {
      if (!_orbSnap) _orbSnap = document.createElement("canvas");
      if (!_orbScratch2) _orbScratch2 = document.createElement("canvas");
      const topY = cy + R, bandH = R * mLenR * 0.62;
      const scratchW = 3 * R, scratchOffX = cx - 1.5 * R;
      const scratchTopY = cy + R * 0.78, scratchH = (topY + bandH) - scratchTopY;
      _orbSnap.width = Math.max(2, Math.ceil(2 * R)); _orbSnap.height = Math.max(2, Math.ceil(2 * R));
      const snapCtx = _orbSnap.getContext("2d");
      if (snapCtx) {
        snapCtx.clearRect(0, 0, _orbSnap.width, _orbSnap.height);
        snapCtx.drawImage(ctx.canvas, cx - R, cy - R, 2 * R, 2 * R, 0, 0, 2 * R, 2 * R);
        _orbScratch2.width = Math.max(2, Math.ceil(scratchW)); _orbScratch2.height = Math.max(2, Math.ceil(scratchH));
        const sctx = _orbScratch2.getContext("2d");
        if (sctx) {
          sctx.clearRect(0, 0, _orbScratch2.width, _orbScratch2.height);
          sctx.save();
          sctx.translate(-scratchOffX, -scratchTopY);
          sctx.beginPath(); sctx.roundRect(cx - R, topY, 2 * R, 2 * R, Math.min(R, cornerFrac * 2 * R)); sctx.clip();
          sctx.beginPath(); sctx.ellipse(cx, topY, R, bandH, 0, 0, 7); sctx.clip();
          const comp = Math.max(0.06, mLenR * 0.31);
          sctx.translate(cx, topY); sctx.transform(1, 0, -0.18, -comp, 0, 0); sctx.translate(-cx, -topY);
          try { sctx.filter = `blur(${clamp(pn(p, "mirrorBlur", 6), 0, 20)}px)`; } catch { /* yok say */ }
          sctx.drawImage(_orbSnap, cx - R, cy - R, 2 * R, 2 * R);
          try { sctx.filter = "none"; } catch { /* yok say */ }
          sctx.fillStyle = "rgba(0,0,0,.08)"; sctx.fillRect(scratchOffX, scratchTopY, scratchW, scratchH);
          sctx.restore();
          sctx.globalCompositeOperation = "destination-in";
          const mOpR = clamp(pn(p, "mirrorOpacity", 0.85), 0, 1);
          const fg = sctx.createLinearGradient(0, topY - scratchTopY, 0, scratchH);
          fg.addColorStop(0, `rgba(0,0,0,${(0.85 * mOpR).toFixed(3)})`);
          fg.addColorStop(0.5, `rgba(0,0,0,${(0.42 * mOpR).toFixed(3)})`);
          fg.addColorStop(1, "rgba(0,0,0,0)");
          sctx.fillStyle = fg; sctx.fillRect(0, 0, _orbScratch2.width, _orbScratch2.height);
          sctx.globalCompositeOperation = "source-over";
          ctx.save();
          const rotRad = rotation * Math.PI / 180;
          if (rotRad) { ctx.translate(cx, cy); ctx.rotate(-rotRad); ctx.translate(-cx, -cy); }
          ctx.drawImage(_orbScratch2, scratchOffX, scratchTopY);
          ctx.restore();
        }
      }
    } catch { /* mirror opsiyonel */ }
  }
  const thickness = pn(p, "thickness", 1);
  if (thickness > 0) {
    ctx.save(); ctx.strokeStyle = colors[2] || "#fff"; ctx.shadowColor = colors[0]; ctx.shadowBlur = 22 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineWidth = 2.5 * thickness;
    ctx.beginPath(); ctx.roundRect(cx - R - f.bass * 6, cy - R - f.bass * 6, 2 * (R + f.bass * 6), 2 * (R + f.bass * 6), Math.min(R, cornerFrac * 2 * R));
    ctx.stroke(); ctx.restore();
  }
  drawOrbFire(ctx, cx, cy, R, p, f, t, orbShape);
}

function drawSkyline(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const rand = seededRand(42);
  const n = Math.round(pn(p, "count", 28)), vals = binsAt(f, n, pr(p)), base = b.y + b.h, bw = b.w / n;
  ctx.save();
  ctx.fillStyle = rgba(colors[2] || "#f8fafc", 0.9);
  ctx.beginPath(); ctx.arc(b.x + b.w * 0.82, b.y + b.h * 0.2, Math.min(b.w, b.h) * 0.045, 0, 7); ctx.fill();
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = layer ? "rgba(4,6,12,.92)" : rgba(colors[1] || "#1e293b", 0.75);
    ctx.beginPath(); ctx.moveTo(b.x, base);
    const hs: number[] = [];
    for (let i = 0; i < n; i++) {
      const bh = (0.12 + rand() * 0.35 + vals[i] * 0.5 * pn(p, "amplitude", 0.75) * pn(p, "reactivity", 1)) * b.h * (layer ? 0.8 : 0.62);
      hs.push(bh);
      const x = b.x + i * bw;
      ctx.lineTo(x, base - bh); ctx.lineTo(x + bw * 0.82, base - bh); ctx.lineTo(x + bw * 0.82, base);
    }
    ctx.lineTo(b.x + b.w, base); ctx.closePath(); ctx.fill();
    if (layer === 1) {
      const r2 = seededRand(7);
      ctx.fillStyle = rgba(colors[2] || "#fbbf24", 0.95);
      for (let i = 0; i < n; i++) {
        const bh = hs[i];
        for (let wy = 0; wy < 3; wy++) for (let wx = 0; wx < 2; wx++) {
          if (r2() < f.loud * 0.75 + 0.1) ctx.fillRect(b.x + i * bw + bw * (0.15 + wx * 0.32), base - bh + 6 + wy * bh * 0.28, Math.max(2, bw * 0.18), 3);
        }
      }
    }
  }
  ctx.restore();
}

function drawNeonWave(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const horizon = b.y + b.h * pn(p, "horizon", 1);
  const ampP = pn(p, "amplitude", 0.75), react = pn(p, "reactivity", 1), thick = pn(p, "thickness", 1);
  ctx.save(); ctx.lineCap = "round";
  const cx = b.cx;
  const R = Math.min(b.w, b.h) * 0.2 * (1 + f.bass * 0.1 * react);
  const sg = ctx.createRadialGradient(cx, horizon, R * 0.2, cx, horizon, R * 2.4);
  sg.addColorStop(0, rgba(colors[0], 0.5 * Math.min(1, (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16))));
  sg.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sg; ctx.fillRect(cx - R * 2.4, horizon - R * 2.4, R * 4.8, R * 2.4);
  const binVals = binsAt(f, 48, pr(p) || "all");
  const drawW = (col: string, ampMul: number, phase: number, width: number, alpha: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const x = b.x + (i / 120) * b.w;
      const ph = (i / 120) * 9 + t * pn(p, "speed", 1) * 2.2 + phase;
      const y = horizon - Math.abs(Math.sin(ph)) * ampMul * ampP * b.h * 0.22 * (0.3 + f.bass * react) * (0.5 + (binVals[Math.floor((i / 120) * 47)] || 0.3) * react);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = col; ctx.globalAlpha = alpha; ctx.lineWidth = width; ctx.shadowColor = col; ctx.shadowBlur = 16 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.stroke(); ctx.globalAlpha = 1;
  };
  drawW(colors[1] || "#f472b6", 1, 2.2, 1.8 * thick, 0.8);
  drawW(colors[0], 1.25, 0, 3 * thick, 1);
  ctx.strokeStyle = rgba("#ffffff", 0.35); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(b.x, horizon); ctx.lineTo(b.x + b.w, horizon); ctx.stroke();
  ctx.restore();
}

function drawSphere(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const { cx, cy } = circleCenter(b, p);
  const R = Math.min(b.w, b.h) * pn(p, "radius", 0.3) * (1 + f.bass * 0.12 * pn(p, "reactivity", 1));
  ctx.save(); ctx.strokeStyle = colors[0]; ctx.shadowColor = colors[0]; ctx.shadowBlur = 12 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineWidth = 1.3;
  const vals = binsAt(f, 64, pr(p));
  for (let i = 0; i < 10; i++) {
    const a = t * pn(p, "speed", 1) * 0.6 + i * (Math.PI / 10);
    ctx.beginPath(); ctx.ellipse(cx, cy, Math.abs(Math.cos(a)) * R * (1 + vals[i % 64] * 0.18 * f.bass), R, 0, 0, 7); ctx.globalAlpha = 0.75; ctx.stroke();
  }
  for (let j = -3; j <= 3; j++) {
    const yy = cy + j * R / 3.4, w = R * Math.sqrt(Math.max(0, 1 - (j / 3.4) ** 2));
    ctx.beginPath(); ctx.ellipse(cx, yy + f.bass * 4 * (j % 2 ? 1 : -1), w * (1 + f.mid * 0.08), R * 0.16, 0, 0, 7); ctx.globalAlpha = 0.55; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.4, 2, cx, cy, R);
  g.addColorStop(0, rgba(colors[2] || "#fff", 0.28)); g.addColorStop(1, rgba(colors[0], 0.05));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
  ctx.restore();
}

function drawTerrain(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const horizon = b.y + b.h * 0.48, vals = binsAt(f, 64, pr(p));
  const amp = pn(p, "amplitude", 0.75), react = pn(p, "reactivity", 1), speed = pn(p, "speed", 1);
  ctx.save(); ctx.strokeStyle = colors[0]; ctx.shadowColor = colors[0]; ctx.shadowBlur = 8 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineWidth = 1.2;
  const yAt = (i: number) => horizon - (vals[i] * b.h * 0.3 * amp * (0.4 + f.bass * 0.8 * react) + Math.sin(i * 0.7 + t * 2) * 4);
  ctx.beginPath(); ctx.moveTo(b.x, horizon);
  for (let i = 0; i <= 64; i++) ctx.lineTo(b.x + (i / 64) * b.w, yAt(i));
  ctx.lineTo(b.x + b.w, horizon); ctx.closePath();
  const g = makeGrad(ctx, 0, horizon - b.h * 0.3, 0, horizon, colors);
  ctx.globalAlpha = 0.35; ctx.fillStyle = g; ctx.fill(); ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.moveTo(b.x, horizon);
  for (let i = 0; i <= 64; i++) { const x = b.x + (i / 64) * b.w; if (i) ctx.lineTo(x, yAt(i)); else ctx.moveTo(x, yAt(i)); }
  ctx.stroke();
  ctx.globalAlpha = 0.8;
  for (let i = -8; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(b.cx + i * b.w * 0.012, horizon); ctx.lineTo(b.cx + i * b.w * 0.16, b.y + b.h); ctx.stroke(); }
  for (let j = 0; j < 9; j++) {
    const z = (j / 9 + (t * speed * 0.25) % (1 / 9));
    const y = horizon + Math.pow(z, 2.2) * (b.h * 0.52);
    ctx.beginPath(); ctx.moveTo(b.x, y); ctx.lineTo(b.x + b.w, y); ctx.stroke();
  }
  ctx.restore();
}

function drawTunnel(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const { cx, cy } = circleCenter(b, p);
  const speed = pn(p, "speed", 1), twist = pn(p, "twist", 2.4);
  const maxR = Math.min(b.w, b.h) * pn(p, "radius", 0.3) * 2.7 * (1 + f.bass * 0.1 * pn(p, "reactivity", 1));
  const N = 24, nSeg = 72;
  const flow = ((t * speed * 0.3) % 1 + 1) % 1;
  const rings: { u: number; pts: [number, number][] }[] = [];
  for (let i = 0; i < N; i++) {
    const u = (i + flow) / N;
    const persp = Math.pow(u, 2.6);
    const r = maxR * (0.05 + 0.95 * persp);
    const rot = u * twist + t * speed * 0.18;
    const pts: [number, number][] = [];
    for (let k = 0; k < nSeg; k++) {
      const a = (k / nSeg) * Math.PI * 2 + rot;
      const wob = 1 + 0.055 * Math.sin(a * 5 - u * 7 - t * 2.2) + 0.03 * Math.sin(a * 11 + u * 11);
      const rr = r * wob * (1 + f.bass * 0.06 * persp);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    rings.push({ u, pts });
  }
  ctx.save(); ctx.lineJoin = "round";
  ctx.strokeStyle = colors[1] || colors[0]; ctx.globalAlpha = 0.2;
  ctx.lineWidth = Math.max(1, 1.3 * pn(p, "thickness", 1));
  for (let s = 0; s < nSeg; s += 3) {
    ctx.beginPath();
    rings.forEach((ring, ri) => { const pt = ring.pts[s]; if (ri) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
    ctx.stroke();
  }
  ctx.shadowColor = colors[0]; ctx.shadowBlur = 13 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16);
  for (const ring of rings) {
    const u = ring.u;
    ctx.strokeStyle = mixHex(colors[0], colors[1] || colors[0], u);
    ctx.lineWidth = (0.6 + u * 3.6) * pn(p, "thickness", 1);
    ctx.globalAlpha = 0.18 + 0.82 * u;
    ctx.beginPath();
    ring.pts.forEach((pt, i) => { if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
    ctx.closePath(); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 0.16);
  g.addColorStop(0, rgba(colors[2] || "#ffffff", 0.55 * (0.5 + f.loud) * Math.min(1, (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16) * 1.4)));
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, maxR * 0.16, 0, 7); ctx.fill();
  ctx.restore();
}

function drawParticles3d(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const rand = seededRand(99);
  const N = Math.round(pn(p, "count", 260));
  ctx.save();
  // Parçacıklar doğası gereği çerçeve dışına uçar: bu çizicide kutuya kırp
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  const grad = makeGrad(ctx, b.x, b.y, b.x + b.w, b.y + b.h, colors);
  ctx.fillStyle = grad;
  ctx.shadowColor = colors[0]; ctx.shadowBlur = 12 * pn(p, "glow", 0) * pn(p, "glowSize", 16) / 16;
  const speed = pn(p, "speed", 1) * (0.25 + (f.hit * 1.6 + f.bass * 0.4) * pn(p, "reactivity", 1));
  for (let i = 0; i < N; i++) {
    const sx = rand(), sy = rand(), sz = rand();
    let z = ((sz - t * speed * 0.12) % 1 + 1) % 1;
    z = 1 - z;
    const scale = 1 / (0.25 + z * 1.8);
    const x = b.cx + (sx - 0.5) * b.w * 0.9 * scale * 0.6, y = b.cy + (sy - 0.5) * b.h * 0.9 * scale * 0.6;
    const r = (0.6 + z * 3.2) * Math.min(2, Math.max(0.05, pn(p, "size", 0.5))) * 4 * (0.5 + f.hit);
    ctx.globalAlpha = clamp(1.1 - z, 0, 1) * 0.9;
    ctx.beginPath(); ctx.arc(x, y, Math.max(0.4, r), 0, 7); ctx.fill();
    if (f.hit > 0.45) {
      ctx.strokeStyle = rgba(colors[0], 0.35);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(b.cx + (x - b.cx) * 1.12, b.cy + (y - b.cy) * 1.12); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDrive(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  // Sunset Drive (sunset_drive_asphalt_visualizer_rs portu): retro güneş + EQ dağları + neon asfalt + spor araba
  const reactF = pn(p, "reactivity", 1);
  const bas = Math.min(1.3, (f.bass || 0) * reactF);
  const mid = Math.min(1, (f.mid || 0) * reactF);
  const tiz = Math.min(1, (f.high || 0) * reactF);
  const theme = String(p.theme ?? "synth");
  const TH = theme === "golden"
    ? { sky: "#1a0e12", hor: "#ff6e2d", sun: "#ffe16e", neon: "#ffb446" }
    : theme === "cyber"
      ? { sky: "#081022", hor: "#2da0ff", sun: "#96f0ff", neon: "#ff41a5" }
      : { sky: "#100a24", hor: "#ff5282", sun: "#ffc43c", neon: "#00f0ff" };
  const S = Math.min(b.w / 780, b.h / 420);
  const sw = 780 * S, sh = 420 * S;
  const ox = b.cx - sw / 2, oy = b.cy - sh / 2;
  const horizon = oy + sh * 0.54;
  const cxm = ox + sw / 2;
  const zaman = t;
  const offset = (((t * pn(p, "speed", 1) * 0.6) % 1) + 1) % 1;
  const eqF = pn(p, "eq", 75) / 100;
  const glowF = (pn(p, "glow", 0.7) * pn(p, "glowSize", 16)) / 16;
  const rgba = (hex: string, a: number) => { const n2 = parseInt(hex.slice(1), 16); return `rgba(${(n2 >> 16) & 255},${(n2 >> 8) & 255},${n2 & 255},${a})`; };
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();

  // 1) Gökyüzü + ufuk parlaması
  ctx.fillStyle = TH.sky;
  ctx.fillRect(ox, oy, sw, horizon - oy);
  const hg = ctx.createLinearGradient(0, horizon - 45 * S, 0, horizon);
  hg.addColorStop(0, rgba(TH.hor, 0));
  hg.addColorStop(1, rgba(TH.hor, 65 / 255));
  ctx.fillStyle = hg;
  ctx.fillRect(ox, horizon - 45 * S, sw, 45 * S);
  // 2) Retro güneş + kesikler
  const sunR = (55 + (pn(p, "sunSize", 60) / 100) * 65 + bas * 12) * S;
  const sunC = { x: cxm, y: horizon - sunR * 0.35 };
  ctx.fillStyle = rgba(TH.hor, 40 / 255);
  ctx.beginPath(); ctx.arc(sunC.x, sunC.y, sunR * 1.25, 0, 7); ctx.fill();
  ctx.fillStyle = TH.sun;
  ctx.beginPath(); ctx.arc(sunC.x, sunC.y, sunR, 0, 7); ctx.fill();
  ctx.strokeStyle = TH.sky;
  ctx.lineCap = "butt";
  for (let i = 1; i < 6; i++) {
    const oran = i / 6;
    const ky = sunC.y + sunR * (oran * 0.85 - 0.1);
    if (ky < horizon) {
      ctx.lineWidth = (2 + oran * 5) * S;
      ctx.beginPath(); ctx.moveTo(sunC.x - sunR, ky); ctx.lineTo(sunC.x + sunR, ky); ctx.stroke();
    }
  }
  // 3) EQ silüet dağları (yol ortası alçak)
  const barN = 48;
  const barW = sw / barN;
  ctx.fillStyle = rgba(TH.hor, 150 / 255);
  for (let i = 0; i < barN; i++) {
    const norm = (i / (barN - 1)) * 2 - 1;
    const yan = Math.pow(Math.abs(norm), 1.3) * 0.85 + 0.15;
    const dalga = (Math.sin(i * 0.45 + zaman * 5) * 0.5 + 0.5) * mid + (Math.cos(i * 0.9 - zaman * 8) * 0.5 + 0.5) * tiz;
    const barH = (12 + dalga * 85 * eqF) * yan * S;
    const bx = ox + i * barW;
    ctx.beginPath(); ctx.roundRect(bx + 1 * S, horizon - barH, Math.max(1, barW - 2 * S), barH, 2 * S); ctx.fill();
  }
  // 4) Zemin + neon ızgara + asfalt
  const groundH = oy + sh - horizon;
  ctx.fillStyle = "#0e0c18";
  ctx.fillRect(ox, horizon, sw, groundH);
  ctx.strokeStyle = rgba(TH.neon, 70 / 255);
  ctx.lineWidth = Math.max(1, 1.2 * S);
  for (let j = 1; j <= 10; j++) {
    const tt = Math.pow((j - 1 + offset) / 10, 2.2);
    const gy = horizon + tt * groundH;
    ctx.beginPath(); ctx.moveTo(ox, gy); ctx.lineTo(ox + sw, gy); ctx.stroke();
  }
  const topW = 34 * S, botW = 360 * S;
  ctx.fillStyle = "#14161e";
  ctx.beginPath();
  ctx.moveTo(cxm - topW / 2, horizon); ctx.lineTo(cxm + topW / 2, horizon);
  ctx.lineTo(cxm + botW / 2, oy + sh); ctx.lineTo(cxm - botW / 2, oy + sh);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = TH.neon;
  ctx.lineWidth = Math.max(1, 3 * S);
  ctx.shadowColor = TH.neon; ctx.shadowBlur = 8 * S * Math.max(0.2, glowF);
  ctx.beginPath(); ctx.moveTo(cxm - topW / 2, horizon); ctx.lineTo(cxm - botW / 2, oy + sh); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cxm + topW / 2, horizon); ctx.lineTo(cxm + botW / 2, oy + sh); ctx.stroke();
  ctx.shadowBlur = 0;
  // Akan orta şerit
  ctx.lineCap = "round";
  for (let s2 = 0; s2 < 8; s2++) {
    const t0 = Math.pow((s2 + offset) / 8, 2.1);
    const t1 = Math.pow(Math.min(1, (s2 + 0.45 + offset) / 8), 2.1);
    if (t1 <= t0) continue;
    ctx.strokeStyle = "rgba(255,220,120,0.82)";
    ctx.lineWidth = Math.max(1, (1.5 + t1 * 5) * S);
    ctx.beginPath(); ctx.moveTo(cxm, horizon + t0 * groundH); ctx.lineTo(cxm, horizon + t1 * groundH); ctx.stroke();
  }
  // Ufuk çizgisi
  ctx.strokeStyle = TH.hor;
  ctx.lineWidth = Math.max(1, 2.5 * S);
  ctx.beginPath(); ctx.moveTo(ox, horizon); ctx.lineTo(ox + sw, horizon); ctx.stroke();
  // 5) Spor araba (arkadan)
  const carC = { x: cxm, y: horizon + groundH * 0.62 };
  const oc = 1.15 * S;
  const swayF = pn(p, "shake", 0.6) / 0.6;
  const salY = Math.sin(zaman * 18) * 1.2 * oc * swayF - bas * 4.5 * oc;
  const egX = Math.sin(zaman * 1.8) * 6 * oc * swayF;
  const ccx = carC.x + egX, ccy = carC.y + salY;
  const rr2 = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, r); };
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  rr2(ccx, ccy + 28 * oc, 150 * oc, 16 * oc, 8 * oc); ctx.fill();
  ctx.fillStyle = "#0a0a0e";
  rr2(ccx - 56 * oc, ccy + 18 * oc, 24 * oc, 26 * oc, 4 * oc); ctx.fill();
  rr2(ccx + 56 * oc, ccy + 18 * oc, 24 * oc, 26 * oc, 4 * oc); ctx.fill();
  const poly = (pts: [number, number][], fill: string, stroke?: string) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, 1.5 * S); ctx.stroke(); }
  };
  poly([[ccx - 46 * oc, ccy - 8 * oc], [ccx - 34 * oc, ccy - 28 * oc], [ccx + 34 * oc, ccy - 28 * oc], [ccx + 46 * oc, ccy - 8 * oc]], "#161822", TH.neon);
  poly([[ccx - 38 * oc, ccy - 10 * oc], [ccx - 29 * oc, ccy - 24 * oc], [ccx + 29 * oc, ccy - 24 * oc], [ccx + 38 * oc, ccy - 10 * oc]], "#0c0e16");
  ctx.fillStyle = "#1c1e2a";
  rr2(ccx, ccy + 4 * oc, 132 * oc, 24 * oc, 6 * oc); ctx.fill();
  ctx.strokeStyle = TH.neon; ctx.lineWidth = Math.max(1, 1.5 * S);
  ctx.beginPath(); ctx.roundRect(ccx - 66 * oc, ccy + 4 * oc - 12 * oc, 132 * oc, 24 * oc, 6 * oc); ctx.stroke();
  ctx.fillStyle = "#12141c";
  rr2(ccx, ccy - 10 * oc, 126 * oc, 4 * oc, 2 * oc); ctx.fill();
  const stopA = Math.min(255, 190 + bas * 65) / 255;
  const glowA = Math.min(160, 70 + bas * 80) / 255;
  for (const sgn of [-1, 1]) {
    ctx.fillStyle = `rgba(255,20,50,${glowA.toFixed(3)})`;
    rr2(ccx + sgn * 42 * oc, ccy + 2 * oc, 38 * oc, 14 * oc, 4 * oc); ctx.fill();
    ctx.fillStyle = `rgba(255,30,60,${stopA.toFixed(3)})`;
    rr2(ccx + sgn * 42 * oc, ccy + 2 * oc, 30 * oc, 6 * oc, 2 * oc); ctx.fill();
    ctx.fillStyle = TH.neon;
    ctx.beginPath(); ctx.arc(ccx + sgn * 34 * oc, ccy + 13 * oc, (3.5 + bas * 2.5) * oc, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function drawWaveformViz(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const peaks = f.peaks || [];
  const n = 120, grad = makeGrad(ctx, b.x, 0, b.x + b.w, 0, colors), mid = b.cy;
  ctx.save(); ctx.fillStyle = grad; ctx.shadowColor = colors[0]; ctx.shadowBlur = 10 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16);
  const bw = b.w / n;
  for (let i = 0; i < n; i++) {
    let v = 0.18;
    if (peaks.length) { const idx = Math.floor((i / n) * (peaks.length - 1)); v = clamp(peaks[idx] * 1.15, 0, 1); }
    const h = Math.max(2, v * b.h * pn(p, "amplitude", 0.75));
    ctx.globalAlpha = (i / n) <= (f.progress || 0) ? 1 : 0.42;
    ctx.beginPath(); ctx.roundRect(b.x + i * bw + bw * 0.16, mid - h / 2, Math.max(1.5, bw * 0.68), h, 3); ctx.fill();
  }
  ctx.restore();
}

function drawScopeViz2(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const colors = pc(p);
  const s = f.scope && f.scope.length ? f.scope : fakeScope(t);
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = colors[0]; ctx.shadowColor = colors[0]; ctx.shadowBlur = 16 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); ctx.lineWidth = 2.4 * pn(p, "thickness", 1);
  ctx.beginPath();
  for (let i = 0; i < s.length; i++) {
    const x = b.x + (i / (s.length - 1)) * b.w;
    const y = b.cy - s[i] * b.h * 0.36 * pn(p, "amplitude", 0.75) * (0.5 + f.loud);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.3; ctx.strokeStyle = colors[1] || "#a855f7";
  ctx.beginPath();
  for (let i = 0; i < s.length; i++) {
    const x = b.x + (i / (s.length - 1)) * b.w;
    const y = b.cy - s[i] * b.h * 0.36 * pn(p, "amplitude", 0.75) * (0.5 + f.loud) + 7;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawTimecodeViz2(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, t: number, clipStart: number, clipDur: number, songDur: number) {
  const colors = pc(p);
  const mode = String(p.mode ?? "up");
  const fmt = String(p.format ?? "cs");
  const local = Math.max(0, t - clipStart);
  const val = mode === "down" ? Math.max(0, (songDur > 0 ? songDur : clipDur) - (clipStart + local)) : local;
  const pad = (n: number, l = 2) => String(Math.floor(Math.abs(n))).padStart(l, "0");
  let txt: string;
  if (fmt === "frames") txt = `${pad(val / 3600)}:${pad((val / 60) % 60)}:${pad(val % 60)}:${pad((val % 1) * 30)}`;
  else if (fmt === "sec") txt = `${pad(val / 60)}:${pad(val % 60)}`;
  else if (fmt === "raw") txt = `${val.toFixed(2)}s`;
  else txt = `${pad(val / 60)}:${pad(val % 60)}.${pad((val % 1) * 100)}`;
  let size = Math.max(1, b.h * pn(p, "size", 50) / 100);
  const align = String(p.align ?? "center");
  ctx.save();
  ctx.font = `700 ${size}px Inter,sans-serif`;
  // Çerçeveye sığdır: metin genişliği çerçereyi aşıyorsa yazıyı küçült
  {
    const tw = ctx.measureText(txt).width;
    const avail = b.w * 0.96;
    if (tw > avail && tw > 0) { size = Math.max(1, size * (avail / tw)); ctx.font = `700 ${size}px Inter,sans-serif`; }
  }
  ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = colors[0] || "#ffffff";
  if (pn(p, "glow", 0) > 0) { ctx.shadowColor = ctx.fillStyle as string; ctx.shadowBlur = 18 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16); }
  const lx = align === "left" ? b.x + b.w * 0.04 : align === "right" ? b.x + b.w * 0.96 : b.cx;
  const mm = ctx.measureText(txt);
  const asc = mm.actualBoundingBoxAscent || size * 0.8, desc = mm.actualBoundingBoxDescent || 0;
  ctx.fillText(txt, lx, b.cy + (asc - desc) / 2);
  ctx.restore();
}

/* ---------------- element çizicileri (bire bir port) ---------------- */
function sstep(a: number, b: number, x: number): number {
  const v = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
  return v * v * (3 - 2 * v);
}

const YT_LOGO_PATH = "M27.42 3.12C27.1 1.91 26.15 0.96 24.94 0.64C22.75 0.05 14 0.05 14 0.05C14 0.05 5.25 0.05 3.06 0.64C1.85 0.96 0.9 1.91 0.58 3.12C0 5.31 0 10 0 10C0 10 0 14.69 0.58 16.88C0.9 18.09 1.85 19.04 3.06 19.36C5.25 19.95 14 19.95 14 19.95C14 19.95 22.75 19.95 24.94 19.36C26.15 19.04 27.1 18.09 27.42 16.88C28 14.69 28 10 28 10C28 10 28 5.31 27.42 3.12Z";
const BELL_PATH = "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z";

function ytLogoGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, bg: string, tri: string) {
  ctx.save();
  ctx.translate(cx - w / 2, cy - h / 2);
  ctx.scale(w / 28, h / 20);
  ctx.fillStyle = bg;
  ctx.fill(new Path2D(YT_LOGO_PATH));
  ctx.fillStyle = tri;
  ctx.beginPath(); ctx.moveTo(11.2, 5.7); ctx.lineTo(18.5, 10); ctx.lineTo(11.2, 14.3); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function bellGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string, rot: number) {
  const pivotY = cy - size / 2 + (size * 3) / 24;
  ctx.save();
  ctx.translate(cx, pivotY);
  ctx.rotate(rot);
  ctx.translate(-cx, -pivotY);
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(BELL_PATH));
  ctx.restore();
}

function cursorArrow(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 22, s / 22);
  ctx.beginPath();
  ctx.moveTo(4, 2); ctx.lineTo(4, 19); ctx.lineTo(8.2, 15.2); ctx.lineTo(11.4, 21.5); ctx.lineTo(13.8, 20.3); ctx.lineTo(10.6, 14); ctx.lineTo(16, 14); ctx.closePath();
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#18181B";
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

function drawYoutubeEl(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number) {
  const it = clip._item as unknown as YoutubeItem | undefined;
  if (!it) return;
  const lt = Math.max(0, t - clip.start);
  const cycle = Math.max(0.5, it.cycleDur || 4.5);
  const ph = it.autoPlay ? (lt % cycle) / cycle : 1;
  const subscribed = it.autoPlay ? ph >= 0.32 : !!it.subscribed;
  const primary = it.primaryColor || "#FF0000";
  const subCol = it.subscribedColor || "#27272A";
  const H = b.h;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let btnRight = b.x + b.w;
  if (it.showInfo) {
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, H / 2); ctx.fillStyle = "#18181B"; ctx.fill();
    const avD = H * 0.62, avCx = b.x + H * 0.16 + avD / 2;
    ctx.beginPath(); ctx.arc(avCx, b.cy, avD / 2, 0, 7); ctx.fillStyle = primary; ctx.fill();
    ytLogoGlyph(ctx, avCx, b.cy, avD * 0.56, avD * 0.4, "#FFFFFF", primary);
    const tx = avCx + avD / 2 + H * 0.18;
    ctx.font = `700 ${H * 0.22}px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(it.channel || "Kanal Adı", tx, b.cy - H * 0.11);
    ctx.font = `${H * 0.17}px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = "#A1A1AA";
    ctx.fillText(it.subCount || "", tx, b.cy + H * 0.14);
    btnRight = b.x + b.w - H * 0.16;
  }
  const bh = it.showInfo ? H * 0.66 : H * 0.78;
  const fontPx = bh * 0.34;
  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
  const label = subscribed ? (it.subscribedText || "Abone Olundu") : (it.subText || "Abone Ol");
  const textW = ctx.measureText(label).width;
  const logoW = bh * 0.62, logoH = bh * 0.44;
  const bellD = bh * 0.64;
  const btnW = bh * 0.45 + logoW + bh * 0.22 + textW + (subscribed ? bellD + bh * 0.22 : 0) + bh * 0.45;
  const bx = it.showInfo ? btnRight - btnW : b.cx - btnW / 2;
  const by = b.cy - bh / 2;
  let press = 0;
  if (it.autoPlay) press = sstep(0.22, 0.27, ph) * (1 - sstep(0.53, 0.58, ph));
  const sc = 1 - 0.05 * press;
  ctx.save();
  ctx.translate(bx + btnW / 2, b.cy); ctx.scale(sc, sc); ctx.translate(-(bx + btnW / 2), -b.cy);
  ctx.beginPath(); ctx.roundRect(bx, by, btnW, bh, bh / 2);
  ctx.fillStyle = subscribed ? subCol : primary; ctx.fill();
  const logoCx = bx + bh * 0.45 + logoW / 2;
  ytLogoGlyph(ctx, logoCx, b.cy, logoW, logoH, "#FFFFFF", subscribed ? subCol : primary);
  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
  ctx.fillStyle = "#FFFFFF";
  const textX = bx + bh * 0.45 + logoW + bh * 0.22;
  ctx.fillText(label, textX, b.cy + fontPx * 0.04);
  let bellCx = 0;
  if (subscribed) {
    bellCx = textX + textW + bh * 0.12 + bellD / 2;
    ctx.beginPath(); ctx.arc(bellCx, b.cy, bellD / 2, 0, 7); ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.fill();
    let rot = 0;
    if (it.autoPlay && ph >= 0.66 && ph < 0.85) {
      const tp = (ph - 0.66) / 0.19;
      rot = Math.sin(tp * Math.PI * 3.5) * (1 - tp) * 0.32;
    }
    bellGlyph(ctx, bellCx, b.cy, bellD * 0.62, "#FFFFFF", rot);
  }
  ctx.restore();
  if (it.autoPlay && subscribed && ph >= 0.32 && ph < 0.48) {
    const rp = (ph - 0.32) / 0.16;
    ctx.save();
    ctx.globalAlpha = (1 - rp) * 0.7;
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = Math.max(1, bh * 0.045);
    ctx.beginPath(); ctx.arc(bx + btnW / 2, b.cy, bh * 0.4 * (0.4 + 2 * rp), 0, 7); ctx.stroke();
    ctx.restore();
  }
  if (it.autoPlay && ph >= 0.22 && ph < 0.85) {
    const idleX = bx + btnW / 2, idleY = by + bh + bh * 0.35;
    const subX = bx + btnW / 2, subY = b.cy;
    const bX = bellCx || bx + btnW - bh * 0.5, bY = b.cy;
    let cxp = subX, cyp = subY;
    if (ph < 0.32) { const k = sstep(0.22, 0.32, ph); cxp = idleX + (subX - idleX) * k; cyp = idleY + (subY - idleY) * k; }
    else if (ph >= 0.58 && ph < 0.66) { const k = sstep(0.58, 0.66, ph); cxp = subX + (bX - subX) * k; cyp = subY + (bY - subY) * k; }
    else if (ph >= 0.66) { cxp = bX; cyp = bY; }
    cursorArrow(ctx, cxp, cyp, bh * 0.5);
  }
  ctx.restore();
}

function drawSubscribeEl(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number) {
  const it = clip._item as unknown as SubscribeItem | undefined;
  if (!it) return;
  const lt = Math.max(0, t - clip.start);
  const cycle = Math.max(0.5, it.cycleDur || 3.6);
  const ph = it.autoPlay ? (lt % cycle) / cycle : 1;
  const subscribed = it.autoPlay ? ph >= 0.35 : !!it.subscribed;
  const primary = it.primaryColor || "#FF0000";
  const subCol = it.subscribedColor || "#27272A";
  const bh = b.h * 0.8;
  const fontPx = bh * 0.33;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
  const label = subscribed ? (it.subscribedText || "Abone Olundu") : (it.subText || "Abone Ol");
  const textW = ctx.measureText(label).width;
  const logoW = bh * 0.52, logoH = bh * 0.37;
  const btnW = bh * 0.48 + logoW + bh * 0.22 + textW + bh * 0.48;
  const bx = b.cx - btnW / 2, by = b.cy - bh / 2;
  let press = 0;
  if (it.autoPlay) press = sstep(0.25, 0.29, ph) * (1 - sstep(0.33, 0.38, ph));
  const sc = 1 - 0.06 * press;
  ctx.save();
  ctx.translate(b.cx, b.cy); ctx.scale(sc, sc); ctx.translate(-b.cx, -b.cy);
  ctx.beginPath(); ctx.roundRect(bx, by, btnW, bh, bh / 2);
  ctx.fillStyle = subscribed ? subCol : primary; ctx.fill();
  ytLogoGlyph(ctx, bx + bh * 0.48 + logoW / 2, b.cy, logoW, logoH, it.textColor || "#FFFFFF", subscribed ? subCol : primary);
  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
  ctx.fillStyle = it.textColor || "#FFFFFF";
  ctx.textAlign = "left";
  ctx.fillText(label, bx + bh * 0.48 + logoW + bh * 0.22, b.cy + fontPx * 0.04);
  ctx.restore();
  ctx.restore();
}

function drawBellEl(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number) {
  const it = clip._item as unknown as BellItem | undefined;
  if (!it) return;
  const lt = Math.max(0, t - clip.start);
  const cycle = Math.max(0.5, it.cycleDur || 3.2);
  let active = false, ringing = false, ringTp = 0;
  if (it.autoPlay) {
    const ph = (lt % cycle) / cycle;
    active = ph >= 0.25;
    ringing = ph >= 0.25 && ph < 0.65;
    ringTp = ringing ? Math.min(1, ((ph - 0.25) * cycle) / 0.7) : 0;
  } else {
    active = !!it.bellOn;
    const age = it.bellAt != null ? t - it.bellAt : 99;
    ringing = age >= 0 && age < 0.75;
    ringTp = ringing ? Math.min(1, age / 0.7) : 0;
  }
  const d = Math.min(b.w, b.h);
  const cx = b.cx, cy = b.cy;
  const sc = ringing ? 1.06 : 1;
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
  ctx.beginPath(); ctx.arc(cx, cy, d / 2, 0, 7);
  ctx.fillStyle = active ? (it.activeColor || "#27272A") : (it.idleColor || "#18181B"); ctx.fill();
  const glyph = d * 0.52;
  let rot = 0;
  if (ringing) rot = Math.sin(ringTp * Math.PI * 4) * (1 - ringTp) * 0.35;
  bellGlyph(ctx, cx, cy, glyph, it.iconColor || "#FFFFFF", rot);
  if (active) {
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(glyph / 24, glyph / 24); ctx.translate(-12, -12);
    ctx.strokeStyle = it.iconColor || "#FFFFFF"; ctx.lineWidth = 1.8; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(3.5, 9.5); ctx.quadraticCurveTo(2.8, 12, 3.5, 14.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20.5, 9.5); ctx.quadraticCurveTo(21.2, 12, 20.5, 14.3); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawLikeEl(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number) {
  const it = clip._item as unknown as LikeItem | undefined;
  if (!it) return;
  const lt = Math.max(0, t - clip.start);
  const cycle = Math.max(0.5, it.cycleDur || 3.2);
  let liked = false, popK = 0;
  if (it.autoPlay) {
    const ph = (lt % cycle) / cycle;
    liked = ph >= 0.28;
    popK = sstep(0.28, 0.36, ph) * (1 - sstep(0.47, 0.55, ph));
  } else {
    liked = !!it.liked;
    const age = it.likedAt != null ? t - it.likedAt : 99;
    popK = age >= 0 && age < 0.5 ? sstep(0, 0.12, age) * (1 - sstep(0.3, 0.5, age)) : 0;
  }
  const bh = b.h * 0.8;
  const fontPx = bh * 0.33;
  const thumbS = bh * 0.44;
  const showText = it.showText !== false;
  const label = liked ? (it.likedText || "Beğenildi") : (it.likeText || "Beğen");
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
  const textW = showText ? ctx.measureText(label).width : 0;
  const btnW = bh * 0.43 + thumbS + (showText ? bh * 0.18 + textW : 0) + bh * 0.43;
  const bx = b.cx - btnW / 2, by = b.cy - bh / 2;
  const sc = 1 + 0.1 * popK;
  ctx.save();
  ctx.translate(b.cx, b.cy); ctx.scale(sc, sc); ctx.rotate(-0.105 * popK); ctx.translate(-b.cx, -b.cy);
  ctx.beginPath(); ctx.roundRect(bx, by, btnW, bh, bh / 2);
  ctx.fillStyle = liked ? (it.activeColor || "#3B82F6") : (it.idleColor || "#27272A"); ctx.fill();
  const tx0 = bx + bh * 0.43, tcy = b.cy;
  ctx.save();
  ctx.translate(tx0, tcy); ctx.scale(thumbS / 24, thumbS / 24); ctx.translate(-7, -12);
  const thumbPath = new Path2D("M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3");
  ctx.fillStyle = liked ? (it.textColor || "#FFFFFF") : "transparent";
  ctx.strokeStyle = it.textColor || "#FFFFFF";
  ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (liked) ctx.fill(thumbPath);
  ctx.stroke(thumbPath);
  ctx.restore();
  if (showText) {
    ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = it.textColor || "#FFFFFF";
    ctx.textAlign = "left";
    ctx.fillText(label, tx0 + thumbS + bh * 0.18, b.cy + fontPx * 0.04);
  }
  ctx.restore();
  ctx.restore();
}

function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface ConfettiP { x: number; y: number; w: number; h: number; vx: number; vy: number; c: string; a: number; va: number }

function drawConfettiEl(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number) {
  const it = clip._item as unknown as ConfettiItem | undefined;
  if (!it) return;
  const lt = Math.max(0, t - clip.start);
  const count = Math.max(1, Math.min(400, Math.round(it.count || 140)));
  let seed = 2166136261;
  for (let i = 0; i < it.id.length; i++) seed = Math.imul(seed ^ it.id.charCodeAt(i), 16777619);
  const palette = ["#FF0000", "#FFD700", "#00E5FF", "#FF4081", "#76FF03", "#FFFFFF"];
  const spawn = (rnd: () => number): ConfettiP[] => Array.from({ length: count }, () => {
    const fromLeft = rnd() < 0.5;
    return {
      x: fromLeft ? rnd() * 220 : 1920 - rnd() * 220, y: 1100,
      w: 12 + rnd() * 14, h: 6 + rnd() * 8,
      vx: fromLeft ? 4 + rnd() * 14 : -(4 + rnd() * 14),
      vy: -(16 + rnd() * 18),
      c: palette[Math.floor(rnd() * palette.length)],
      a: rnd() * Math.PI * 2, va: (rnd() - 0.5) * 0.25,
    };
  });
  const stepAll = (ps: ConfettiP[]) => {
    for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vy += 0.42; p.vx *= 0.99; p.a += p.va; }
  };
  const probe = spawn(rng32(seed));
  let cycleSteps = 1200;
  {
    const tmp = probe.map((p) => ({ ...p }));
    for (let s = 1; s <= 1200; s++) {
      stepAll(tmp);
      if (tmp.every((p) => p.y > 1140)) { cycleSteps = s; break; }
    }
  }
  const totalSteps = Math.floor(lt * 60);
  const effSteps = it.loop ? (cycleSteps > 0 ? totalSteps % cycleSteps : 0) : Math.min(totalSteps, cycleSteps);
  const ps = spawn(rng32(seed));
  for (let s = 0; s < effSteps; s++) stepAll(ps);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(b.w / 1920, b.h / 1080);
  for (const p of ps) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.restore();
  }
  ctx.restore();
}

function drawTextEl(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const text = String(p.text ?? "Your Title");
  const lines = text.split("\n");
  const szPct = (() => { const s = pn(p, "size", 50); return s < 5 ? s * 100 : s; })();
  let size = Math.max(1, b.h * szPct / 100 * (1 + (f.bass || 0) * 0.06 * pn(p, "reactivity", 0)));
  const align = String(p.align ?? "center");
  ctx.save();
  ctx.textAlign = align as CanvasTextAlign;
  ctx.textBaseline = "alphabetic";
  ctx.font = `${p.italic ? "italic " : ""}${pn(p, "weight", 700)} ${size}px "${String(p.fontFamily ?? "Inter")}",sans-serif`;
  // Çerçeveye sığdır: en uzun satır çerçeveyi aşıyorsa yazıyı küçült
  {
    let maxW = 0;
    for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
    const avail = b.w * 0.96;
    if (maxW > avail && maxW > 0) { size = Math.max(1, size * (avail / maxW)); ctx.font = `${p.italic ? "italic " : ""}${pn(p, "weight", 700)} ${size}px "${String(p.fontFamily ?? "Inter")}",sans-serif`; }
  }
  const color = String(p.color ?? "#ffffff");
  ctx.fillStyle = color;
  const glowV = pn(p, "glow", 0);
  if (glowV) { ctx.shadowColor = color; ctx.shadowBlur = 22 * glowV; }
  const lh = size * 1.22, total = lh * lines.length, y0 = b.cy - total / 2 + lh / 2;
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${pn(p, "letterSpacing", 0)}px`; } catch { /* yok say */ }
  lines.forEach((ln, i) => {
    const lx = align === "left" ? b.x + b.w * 0.04 : align === "right" ? b.x + b.w * 0.96 : b.cx;
    const m = ctx.measureText(ln);
    const asc = m.actualBoundingBoxAscent || size * 0.8, desc = m.actualBoundingBoxDescent || 0;
    const by = (y0 + i * lh) + (asc - desc) / 2;
    ctx.fillText(ln, lx, by);
    if (p.underline) {
      const tw = m.width;
      const ux = align === "left" ? lx : align === "right" ? lx - tw : b.cx - tw / 2;
      const uy = by + Math.max(desc, size * 0.06) + size * 0.05;
      ctx.save(); ctx.strokeStyle = ctx.fillStyle as string; ctx.lineWidth = Math.max(1.5, size * 0.055);
      ctx.beginPath(); ctx.moveTo(ux, uy); ctx.lineTo(ux + tw, uy); ctx.stroke(); ctx.restore();
    }
  });
  ctx.restore();
}

function drawShapeEl(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const s = 1 + f.bass * 0.12 * pn(p, "reactivity", 1) * (p.reactScale ? 1 : 0);
  const w = b.w * s, h = b.h * s, x = b.cx - w / 2, y = b.cy - h / 2;
  ctx.save();
  const colors = pc(p);
  if (p.gradient) ctx.fillStyle = makeGrad(ctx, x, y, x + w, y + h, colors);
  else ctx.fillStyle = String(p.color ?? "#38bdf8");
  ctx.globalAlpha = p.opacity != null ? Number(p.opacity) : 1;
  const glowV = pn(p, "glow", 0);
  if (glowV) { ctx.shadowColor = String(p.color ?? colors[0]); ctx.shadowBlur = 24 * glowV; }
  ctx.beginPath();
  const r = pn(p, "corner", 0) * Math.min(w, h);
  const shape = String(p.shape ?? "rectangle");
  if (shape === "circle") ctx.arc(b.cx, b.cy, Math.min(w, h) / 2, 0, 7);
  else if (shape === "ellipse") ctx.ellipse(b.cx, b.cy, w / 2, h / 2, 0, 0, 7);
  else ctx.roundRect(x, y, w, h, [r, r, r, r]);
  ctx.fill();
  ctx.restore();
}

let _imgScratch: HTMLCanvasElement | null = null;
/** Video elemanının son çözülmüş karesi — scrub/seek sırasında kare hazır değilse bu çizilir (Cover art yerine) */
const _videoSnap = new WeakMap<HTMLVideoElement, { c: HTMLCanvasElement; t: number }>();
function drawImageEl(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, image: CanvasImageSource | null, isImageClip: boolean, rotation: number) {
  ctx.save();
  ctx.globalAlpha = p.opacity != null ? Number(p.opacity) : 1;
  const scale = 1 + f.bass * 0.09 * pn(p, "reactivity", 0);
  const w = b.w * scale, h = b.h * scale, x = b.cx - w / 2, y = b.cy - h / 2;
  let drawnRect: { x: number; y: number; w: number; h: number } | null = null;
  ctx.beginPath();
  const r = pn(p, "corner", 0) * Math.min(w, h);
  ctx.roundRect(x, y, w, h, [r, r, r, r]); ctx.clip();
  // Video: kare çözülmüşse canlı beslemeyi önbelleğe al; scrub/seek anında hazır değilse son kareyi çiz
  let src: CanvasImageSource | null = image;
  if (image instanceof HTMLVideoElement) {
    const snap = _videoSnap.get(image);
    if (image.readyState >= 2 && image.videoWidth > 0) {
      if (!snap || Math.abs(image.currentTime - snap.t) > 0.2 || snap.c.width !== image.videoWidth) {
        const c = snap?.c ?? document.createElement("canvas");
        c.width = image.videoWidth; c.height = image.videoHeight;
        const sc = c.getContext("2d");
        if (sc) { try { sc.drawImage(image, 0, 0); _videoSnap.set(image, { c, t: image.currentTime }); } catch { /* yok say */ } }
      }
    } else if (snap) {
      src = snap.c;
    }
  }
  const iw = src ? ((src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).width || 0) : 0;
  const ih = src ? ((src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).height || 0) : 0;
  if (src && iw > 0 && ih > 0) {
    let dw = w, dh = h, dx = x, dy = y;
    const ir = iw / ih, br = w / h;
    const fit = String(p.fit ?? "contain");
    if (fit === "cover") { if (ir > br) { dh = h; dw = h * ir; } else { dw = w; dh = w / ir; } dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; }
    else if (fit === "contain") { if (ir > br) { dw = w; dh = w / ir; } else { dh = h; dw = h * ir; } dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; }
    ctx.drawImage(src, dx, dy, dw, dh);
    drawnRect = { x: dx, y: dy, w: dw, h: dh };
  } else {
    const cols = pc(p).length && p.colors ? pc(p) : ["#27272a", "#e9d5ff"];
    const g = makeGrad(ctx, x, y, x + w, y + h, cols);
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.font = `600 ${Math.min(w, h) * 0.09}px Inter`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("Cover art", b.cx, b.cy);
  }
  ctx.restore();
  // Mirror (referans: şekil ∩ elips kırpılmış, eğik+blur'lu yansıma)
  const mLenP = clamp(p.mirrorLen != null ? Number(p.mirrorLen) : 0, 0, 1);
  if (src && drawnRect && isImageClip && mLenP > 0) {
    try {
      if (!_imgScratch) _imgScratch = document.createElement("canvas");
      const topY = y + h, bandH = h * mLenP, bandW = w;
      const scratchW = bandW * 1.5, scratchOffX = b.cx - scratchW / 2;
      _imgScratch.width = Math.max(2, Math.ceil(scratchW));
      _imgScratch.height = Math.max(2, Math.ceil(bandH));
      const sctx = _imgScratch.getContext("2d");
      if (sctx) {
        sctx.clearRect(0, 0, _imgScratch.width, _imgScratch.height);
        sctx.save();
        sctx.translate(-scratchOffX, -topY);
        sctx.beginPath(); sctx.roundRect(x, topY, w, 2 * h, r); sctx.clip();
        sctx.beginPath(); sctx.ellipse(b.cx, topY, bandW / 2, bandH, 0, 0, 7); sctx.clip();
        const comp = Math.max(0.12, mLenP / 2);
        sctx.translate(b.cx, topY); sctx.transform(1, 0, -0.18, -comp, 0, 0); sctx.translate(-b.cx, -topY);
        try { sctx.filter = `blur(${clamp(pn(p, "mirrorBlur", 5), 0, 20)}px)`; } catch { /* yok say */ }
        sctx.drawImage(src, drawnRect.x, drawnRect.y, drawnRect.w, drawnRect.h);
        try { sctx.filter = "none"; } catch { /* yok say */ }
        sctx.fillStyle = "rgba(0,0,0,.08)"; sctx.fillRect(scratchOffX, topY, scratchW, bandH);
        sctx.restore();
        sctx.globalCompositeOperation = "destination-in";
        const mOpP = clamp(pn(p, "mirrorOpacity", 0.8), 0, 1);
        const fg = sctx.createLinearGradient(0, 0, 0, bandH);
        fg.addColorStop(0, `rgba(0,0,0,${(0.78 * mOpP).toFixed(3)})`);
        fg.addColorStop(0.55, `rgba(0,0,0,${(0.38 * mOpP).toFixed(3)})`);
        fg.addColorStop(1, "rgba(0,0,0,0)");
        sctx.fillStyle = fg; sctx.fillRect(0, 0, _imgScratch.width, _imgScratch.height);
        sctx.globalCompositeOperation = "source-over";
        ctx.save();
        const rotRad = rotation * Math.PI / 180;
        if (rotRad) { ctx.translate(b.cx, b.cy); ctx.rotate(-rotRad); ctx.translate(-b.cx, -b.cy); }
        ctx.drawImage(_imgScratch, scratchOffX, topY);
        ctx.restore();
      }
    } catch { /* mirror opsiyonel */ }
  }
}

function drawWaveLogo(ctx: CanvasRenderingContext2D, b: WmvBox) {
  const wave = new Path2D("M48 548L238 548C276 548 292 516 306 456L344 296C358 236 392 236 410 296L498 684C514 748 552 748 574 686L682 366C700 312 732 312 752 366L794 480C810 524 832 548 872 548L976 548");
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(b.w / 1024, b.h / 1024);
  ctx.beginPath(); ctx.roundRect(64, 64, 896, 896, 210); ctx.clip();
  const bg = ctx.createLinearGradient(64, 64, 960, 960);
  bg.addColorStop(0, "#1E2B3E"); bg.addColorStop(0.5, "#141C2B"); bg.addColorStop(1, "#0E1420");
  ctx.fillStyle = bg; ctx.fillRect(64, 64, 896, 896);
  const amb = ctx.createRadialGradient(512, 532, 0, 512, 532, 491);
  amb.addColorStop(0, "rgba(76,201,240,0.16)"); amb.addColorStop(0.55, "rgba(123,97,255,0.08)"); amb.addColorStop(1, "rgba(14,20,32,0)");
  ctx.fillStyle = amb; ctx.fillRect(64, 64, 896, 896);
  const waveGrad = ctx.createLinearGradient(48, 0, 976, 0);
  waveGrad.addColorStop(0, "#3FE0D0"); waveGrad.addColorStop(0.28, "#69B7FF"); waveGrad.addColorStop(0.54, "#9B7BFF"); waveGrad.addColorStop(0.78, "#D77BF2"); waveGrad.addColorStop(1, "#FF869A");
  const depthGrad = ctx.createLinearGradient(48, 0, 976, 0);
  depthGrad.addColorStop(0, "#1B7F8E"); depthGrad.addColorStop(0.5, "#4E3BA8"); depthGrad.addColorStop(1, "#A83E64");
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.save(); ctx.globalAlpha = 0.28; ctx.strokeStyle = waveGrad; ctx.lineWidth = 64;
  ctx.shadowColor = "rgba(105,183,255,0.8)"; ctx.shadowBlur = 16; ctx.stroke(wave); ctx.restore();
  ctx.save(); ctx.translate(0, 18); ctx.strokeStyle = depthGrad; ctx.lineWidth = 58;
  ctx.shadowColor = "rgba(5,8,15,0.65)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 26; ctx.stroke(wave); ctx.restore();
  ctx.strokeStyle = waveGrad; ctx.lineWidth = 58; ctx.stroke(wave);
  ctx.save(); ctx.translate(0, -14); ctx.globalAlpha = 0.38; ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 10; ctx.stroke(wave); ctx.restore();
  ctx.restore();
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(b.w / 1024, b.h / 1024);
  const rim = ctx.createLinearGradient(64, 64, 960, 960);
  rim.addColorStop(0, "rgba(111,168,220,0.40)"); rim.addColorStop(0.5, "rgba(255,255,255,0.07)"); rim.addColorStop(1, "rgba(255,122,158,0.28)");
  ctx.beginPath(); ctx.roundRect(66, 66, 892, 892, 208); ctx.strokeStyle = rim; ctx.lineWidth = 4; ctx.stroke();
  ctx.restore();
}

function drawLogoEl(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  if (p.wave) { drawWaveLogo(ctx, b); return; }
  drawShapeEl(ctx, b, { ...p, shape: "circle", color: String(p.color ?? "#0ea5e9"), gradient: false, corner: 0 }, f);
  ctx.save();
  const lsz = pn(p, "size", 50) < 5 ? pn(p, "size", 50) * 100 : pn(p, "size", 50);
  const lszPx = b.h * lsz / 100 * 1.1;
  ctx.font = `${p.italic ? "italic " : ""}${pn(p, "weight", 800)} ${lszPx}px "${String(p.fontFamily ?? "Inter")}"`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = String(p.textColor ?? "#fff");
  const txt = String(p.text ?? "WM");
  const lm = ctx.measureText(txt);
  const asc = lm.actualBoundingBoxAscent || lszPx * 0.8, desc = lm.actualBoundingBoxDescent || 0;
  const by = b.cy + b.h * 0.02 + (asc - desc) / 2;
  ctx.fillText(txt, b.cx, by);
  if (p.underline) {
    const tw = lm.width;
    const uyy = by + Math.max(desc, lszPx * 0.06) + lszPx * 0.05;
    ctx.strokeStyle = ctx.fillStyle as string;
    ctx.lineWidth = Math.max(1.5, lszPx * 0.055);
    ctx.beginPath(); ctx.moveTo(b.cx - tw / 2, uyy); ctx.lineTo(b.cx + tw / 2, uyy); ctx.stroke();
  }
  ctx.restore();
}


/* ---------------- reactions (rxMods) ---------------- */
interface RefRx {
  id: string; enabled: boolean;
  feature: string; amount: number;
  target?: string; scope?: string;
  threshold?: number; curve?: string; invert?: boolean;
  attackMs?: number; decayMs?: number; repeat?: number;
  fxDrive?: boolean; blendDrive?: boolean;
}
const _rxState = new Map<string, { env: number; lastT: number | null; prevRaw: number; triggers: number[]; meter: number; signal?: number }>();
const RX_PULSE_FEATURES = ["beat", "hit", "kick", "snare", "hat"];
function rxRawValue(fr: WmvFrame, rx: RefRx, t: number): number {
  switch (rx.feature) {
    case "beat": { const bpm = fr.bpm || 124, ph = ((t * bpm / 60) % 1 + 1) % 1, bn = Math.floor(t * bpm / 60); return Math.exp(-ph * 6) * (bn % 4 === 0 ? 1 : 0.72); }
    case "hit": return fr.hit || 0;
    case "kick": return fr.kick || 0;
    case "snare": return fr.snare || 0;
    case "hat": return fr.hat || 0;
    case "bass": return fr.bass || 0;
    case "mids": case "mid": return fr.mid || 0;
    case "highs": case "high": return fr.high || 0;
    default: return fr.loud || 0;
  }
}
function rxShape(v: number, rx: RefRx): number {
  const thr = rx.threshold || 0;
  v = clamp((v - thr) / Math.max(0.001, 1 - thr), 0, 1);
  switch (rx.curve) {
    case "easeIn": v = v * v; break;
    case "easeOut": v = 1 - (1 - v) * (1 - v); break;
    case "easeInOut": v = v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2; break;
    case "exp": v = Math.pow(v, 2.2); break;
  }
  if (rx.invert) v = 1 - v;
  return v;
}
function rxValue(rx: RefRx, raw: number, t: number): number {
  let st = _rxState.get(rx.id);
  if (!st) { st = { env: 0, lastT: null, prevRaw: 0, triggers: [], meter: 0 }; _rxState.set(rx.id, st); if (_rxState.size > 2000) _rxState.clear(); }
  const dt = st.lastT == null ? 999 : t - st.lastT;
  if (dt < 0 || dt > 0.5) { st.env = raw; st.lastT = t; st.prevRaw = raw; st.triggers.length = 0; }
  else {
    const aMs = rx.attackMs || 0, dMs = rx.decayMs != null ? rx.decayMs : 180;
    const coeff = raw > st.env ? (aMs <= 0 ? 1 : 1 - Math.exp(-dt * 1000 / aMs)) : (dMs <= 0 ? 1 : 1 - Math.exp(-dt * 1000 / Math.max(1, dMs)));
    st.env += (raw - st.env) * coeff;
    st.lastT = t;
    if (RX_PULSE_FEATURES.includes(rx.feature)) {
      if (st.prevRaw < 0.55 && raw >= 0.55) st.triggers.push(t);
      while (st.triggers.length && t - st.triggers[0] > 3) st.triggers.shift();
    }
    st.prevRaw = raw;
  }
  let v = st.env;
  if (rx.repeat && rx.repeat > 0 && RX_PULSE_FEATURES.includes(rx.feature) && st.triggers.length) {
    const aS = (rx.attackMs || 0) / 1000, dS = Math.max(0.02, (rx.decayMs != null ? rx.decayMs : 180) / 1000);
    for (const tau of st.triggers) for (let k = 1; k <= rx.repeat; k++) {
      const d2 = t - (tau + k * (aS + dS));
      if (d2 < 0) continue;
      const shape = d2 < aS ? (aS > 0 ? d2 / aS : 1) : Math.exp(-(d2 - aS) / Math.max(0.02, dS / 3));
      v = Math.max(v, shape * Math.pow(0.65, k) * Math.min(1, raw + 0.3));
    }
  }
  v = rxShape(v, rx);
  st.meter = v; st.signal = v;
  return v;
}
const FX_PRIMARY: Record<string, string> = {
  vignette: "amount", filmgrain: "amount", scanline: "amount", vhs: "amount", distortion: "amount",
  motionBlur: "amount", zoom: "amount", bloom: "strength", rgbshift: "amount", pixelate: "pixelSize",
  blur: "radius", blurBox: "radius", blurCircle: "radius", blurTriangle: "radius", bokehBlur: "radius", hue: "saturation", kaleidoscope: "amount",
  colorGrade: "strength", lightRays: "strength", glitch: "strength", mirror: "amount",
};
const _fxAudioClock = new Map<string, { phase: number; lastT: number }>();
function fxAudioSignal(frame: WmvFrame): number {
  return clamp(Math.max(frame.hit || 0, frame.kick || 0) * 0.9 + (frame.loud || 0) * 0.35, 0, 1.3);
}
function fxAudioTime(id: string, t: number, frame: WmvFrame): number {
  const key = id || "fx";
  let st = _fxAudioClock.get(key);
  if (!st) { st = { phase: t, lastT: t }; _fxAudioClock.set(key, st); if (_fxAudioClock.size > 2000) _fxAudioClock.clear(); return st.phase; }
  const dt = t - st.lastT;
  if (dt < 0 || dt > 0.5) { st.phase = t; st.lastT = t; return st.phase; }
  if (dt > 0) st.phase += dt * fxAudioSignal(frame) * 1.35;
  st.lastT = t;
  return st.phase;
}
function fxAudioGate(frame: WmvFrame): number { return 0.3 + 0.7 * clamp(fxAudioSignal(frame), 0, 1); }

interface RxMods { scale: number; opacity: number; rot: number; dx: number; dy: number; fxScale: number | null; blendV: number | null; internalAmount: number | null }
function rxModsOf(reactions: RefRx[], frame: WmvFrame, t: number): RxMods {
  const mods: RxMods = { scale: 1, opacity: 1, rot: 0, dx: 0, dy: 0, fxScale: null, blendV: null, internalAmount: null };
  for (const rx of reactions.filter((r) => r.enabled)) {
    const v = rxValue(rx, rxRawValue(frame, rx, t), t);
    const a = rx.amount != null ? rx.amount : 1;
    const effTarget = rx.scope === "effect" ? "fxAmount" : rx.scope === "blend" ? "blend" : rx.target;
    switch (effTarget) {
      case "scale": mods.scale *= Math.max(0.05, 1 + (v - 0.2) * a * 0.6); break;
      case "opacity": mods.opacity *= clamp(1 - (1 - v) * a * 0.85, 0.03, 1); break;
      case "rotation": mods.rot += v * a * 45; break;
      case "offsetX": mods.dx += v * a * 0.07; break;
      case "offsetY": mods.dy += v * a * 0.07; break;
      case "fxAmount": mods.fxScale = (mods.fxScale == null ? 1 : mods.fxScale) * (1 + (v - 0.3) * a); break;
      case "blend": mods.blendV = Math.max(mods.blendV || 0, clamp(v * a, 0, 1)); break;
      case "internal":
        if (mods.internalAmount == null) mods.internalAmount = a * (0.15 + 0.85 * v);
        break;
    }
    if (rx.fxDrive) mods.fxScale = (mods.fxScale == null ? 1 : mods.fxScale) * (1 + (v - 0.3) * a);
    if (rx.blendDrive) mods.blendV = Math.max(mods.blendV || 0, clamp(v * a, 0, 1));
    const st = _rxState.get(rx.id); if (st) st.meter = clamp(v * a, 0, 1);
  }
  return mods;
}
export function rxMeterOf(id: string): number {
  return _rxState.get(id)?.meter ?? 0;
}
function applyReact(frame: WmvFrame, react?: { amount?: number } | null): WmvFrame {
  if (!frame) return frame;
  const amt = react && react.amount != null ? react.amount : 1;
  if (amt === 1) return frame;
  const blend = (v: number) => clamp(0.22 + (v - 0.22) * amt, 0, 1.4);
  const bins = frame.bins ? frame.bins.map((b) => blend(b)) : frame.bins;
  return { ...frame, bass: blend(frame.bass), mid: blend(frame.mid), high: blend(frame.high), loud: blend(frame.loud), hit: clamp(frame.hit * amt, 0, 1.4), kick: clamp(frame.kick * amt, 0, 1.4), bins };
}

/* ---------------- motions (bire bir port) ---------------- */
export interface RefMotion {
  type: string; dur?: number; delay?: number; ease?: string;
  dist?: number; dir?: string; ant?: number; over?: number; orient?: boolean; curve?: number;
  bx1?: number; by1?: number; bx2?: number; by2?: number;
  points?: [number, number][];
  path?: [number, number][];
  pathStart?: [number, number];
  pathEnd?: [number, number];
  enabled?: boolean; slot?: string;
}
const _easeOutCubic = (p: number) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
const _easeInCubic = (p: number) => { p = clamp(p, 0, 1); return p * p * p; };
const _easeInOut = (p: number) => { p = clamp(p, 0, 1); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; };
const _easeOutBack = (p: number, s = 1.70158) => { p = clamp(p, 0, 1); const u = p - 1; return 1 + (s + 1) * u * u * u + s * u * u; };
const _easeInBack = (p: number, s = 1.70158) => { p = clamp(p, 0, 1); return (s + 1) * p * p * p - s * p * p; };
const _easeOutBounce = (x: number) => { x = clamp(x, 0, 1); const n1 = 7.5625, d1 = 2.75; if (x < 1 / d1) return n1 * x * x; if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75; if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375; return n1 * (x -= 2.625 / d1) * x + 0.984375; };
const _easeOutElastic = (x: number) => { x = clamp(x, 0, 1); if (x === 0 || x === 1) return x; const c4 = (2 * Math.PI) / 3; return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1; };
function _bezierEase(p: number, x1: number, y1: number, x2: number, y2: number): number {
  if (p <= 0) return 0; if (p >= 1) return 1;
  let t = p;
  for (let i = 0; i < 10; i++) {
    const mt = 1 - t;
    const x = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
    const dx = 3 * mt * mt * x1 + 6 * mt * t * (x2 - x1) + 3 * t * t * (1 - x2);
    const err = x - p; if (Math.abs(err) < 1e-4) break;
    t = clamp(t - err / (dx || 1e-6), 0, 1);
  }
  const mt = 1 - t;
  return 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t;
}
export function motionEase(p: number, name?: string, m?: RefMotion): number {
  p = clamp(p, 0, 1);
  switch (name) {
    case "linear": return p;
    case "hold": return p >= 1 ? 1 : 0;
    case "easeIn": return _easeInCubic(p);
    case "easeInOut": return _easeInOut(p);
    case "custom": return m && m.points && m.points.length >= 2 ? splineEaseY(m.points, p) : _bezierEase(p, m && m.bx1 != null ? m.bx1 : 0.25, m && m.by1 != null ? m.by1 : 0.35, m && m.bx2 != null ? m.bx2 : 0.75, m && m.by2 != null ? m.by2 : 0.65);
    default: return _easeOutCubic(p);
  }
}
const MOTION_DV: Record<string, [number, number]> = {
  left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1],
  "top-left": [-0.7071, -0.7071], "top-right": [0.7071, -0.7071], "bottom-left": [-0.7071, 0.7071], "bottom-right": [0.7071, 0.7071],
};
export function motionOffsetAt(m: RefMotion, isIn: boolean, pp: number): [number, number] {
  if (!m || !m.type) return [0, 0];
  const dist = m.dist != null ? m.dist : 0.35;
  const dir = m.dir || "left";
  const dv = MOTION_DV[dir] || [-1, 0];
  const vx = dv[0], vy = dv[1];
  const startVec: [number, number] = [vx * dist, vy * dist];
  const endVec: [number, number] = [vx * dist, vy * dist];
  const bow = m.curve != null ? m.curve : 0.5;
  const ctrlVec: [number, number] = [-vy * bow * dist, vx * bow * dist];
  const easeName = m.ease || (isIn ? "easeOut" : "easeIn");
  const qq = motionEase(pp, easeName, m);
  // Kullanıcı yolu (spline): başlangıç→ara noktalar→bitiş arası Catmull-Rom
  const pathPts = m.path;
  if ((pathPts && pathPts.length >= 1) || m.pathStart || m.pathEnd) {
    const startOff: [number, number] = isIn ? (m.pathStart ?? startVec) : [0, 0];
    const endOff: [number, number] = isIn ? [0, 0] : (m.pathEnd ?? endVec);
    const samples = splineSamples([startOff, ...(pathPts ?? []), endOff], 90);
    const fi = clamp(qq, 0, 1) * (samples.length - 1);
    const i0 = Math.floor(fi), i1 = Math.min(samples.length - 1, i0 + 1), fr = fi - i0;
    return [samples[i0][0] + (samples[i1][0] - samples[i0][0]) * fr, samples[i0][1] + (samples[i1][1] - samples[i0][1]) * fr];
  }
  const ant = m.ant || 0;
  const ak = ant > 0 && pp > 0 && pp < 1 ? Math.sin(clamp(pp / 0.3, 0, 1) * Math.PI) * ant : 0;
  const antSign = isIn ? 1 : -1;
  const V = isIn ? startVec : endVec;
  switch (m.type) {
    case "slide": { const k = (isIn ? 1 - qq : qq) + antSign * ak; return [V[0] * k, V[1] * k]; }
    case "bump": {
      const sBack = m.over != null ? m.over : 1.7;
      const b = isIn ? _easeOutBack(qq, sBack) : _easeInBack(qq, sBack);
      const k = (isIn ? 1 - b : b) + antSign * ak; return [V[0] * k, V[1] * k];
    }
    case "zigzag": {
      const along = (isIn ? 1 - qq : qq) + antSign * ak;
      const len = Math.hypot(V[0], V[1]) || dist || 1;
      const sway = Math.sin(pp * Math.PI) * Math.sin(pp * Math.PI * 3) * len * 0.32;
      const perp: [number, number] = Math.abs(V[0]) >= Math.abs(V[1]) ? [0, 1] : [1, 0];
      return [V[0] * along + perp[0] * sway, V[1] * along + perp[1] * sway];
    }
    case "arc": {
      const P0: [number, number] = isIn ? startVec : [0, 0];
      const P2: [number, number] = isIn ? [0, 0] : endVec;
      const P1 = ctrlVec;
      const u = 1 - qq;
      return [u * u * P0[0] + 2 * u * qq * P1[0] + qq * qq * P2[0] + V[0] * antSign * ak,
              u * u * P0[1] + 2 * u * qq * P1[1] + qq * qq * P2[1] + V[1] * antSign * ak];
    }
    case "bounce": { const b = _easeOutBounce(pp); const k = (isIn ? 1 - b : b) + antSign * ak; return [V[0] * k, V[1] * k]; }
    case "elastic": { const e2 = _easeOutElastic(pp); const k = (isIn ? 1 - e2 : e2) + antSign * ak; return [V[0] * k, V[1] * k]; }
    case "roll": { const k = (isIn ? 1 - qq : qq) + antSign * ak; return [V[0] * k, V[1] * k]; }
    case "drop": { const g = pp * pp; const k = (isIn ? 1 - g : g) + antSign * ak; return [V[0] * k, V[1] * k]; }
    case "float": {
      const e2 = _easeInOut(pp); const k = (isIn ? 1 - e2 : e2) + antSign * ak;
      const len = Math.hypot(V[0], V[1]) || dist;
      const bob = Math.sin(pp * Math.PI * 2) * len * 0.08 * (isIn ? 1 - pp : pp);
      const perp: [number, number] = Math.abs(V[0]) >= Math.abs(V[1]) ? [0, 1] : [1, 0];
      return [V[0] * k + perp[0] * bob, V[1] * k + perp[1] * bob];
    }
    case "spiral": {
      const a0 = Math.atan2(V[1], V[0]);
      const rF = (isIn ? 1 - qq : qq) + antSign * ak;
      const ang = a0 + (isIn ? 1 : -1) * pp * Math.PI * 3;
      const r = Math.hypot(V[0], V[1]) * rF;
      return [Math.cos(ang) * r, Math.sin(ang) * r];
    }
    case "shake": { const amp = isIn ? 1 - pp : pp; return [Math.sin(pp * 42) * 0.02 * amp, Math.cos(pp * 37) * 0.015 * amp]; }
    default: return [0, 0];
  }
}

export interface MotionMods { dx: number; dy: number; drot: number; scale: number; scaleX: number; scaleY: number; alpha: number; reveal: [number, number, number, number] | null; revealCircle: number | null; morph: number | null }
function motionModsOf(clip: WmvClip, t: number): MotionMods {
  const out: MotionMods = { dx: 0, dy: 0, drot: 0, scale: 1, scaleX: 1, scaleY: 1, alpha: 1, reveal: null, revealCircle: null, morph: null };
  const lt = t - clip.start;
  const apply = (m: RefMotion | undefined | null, isIn: boolean, isExtra: boolean) => {
    if (!m || !m.type || m.type === "none" || m.enabled === false) return;
    const delay = m.delay || 0, dur = Math.max(0.01, m.dur != null ? m.dur : 0.6);
    let p: number;
    if (isIn) {
      if (lt < delay) { if (!isExtra) out.alpha = 0; return; }
      p = clamp((lt - delay) / dur, 0, 1); if (p >= 1) return;
    } else {
      if (!(clip.duration > 0)) return;
      const effDur = dur + delay;
      const startOut = clip.duration - effDur;
      if (lt < startOut) return;
      p = clamp((lt - startOut) / effDur, 0, 1);
    }
    const dir = m.dir || "left";
    const dv = MOTION_DV[dir] || [-1, 0];
    const vx = dv[0], vy = dv[1];
    const easeName = m.ease || (isIn ? "easeOut" : "easeIn");
    const q = motionEase(p, easeName, m);
    const offsetAt = (pp: number) => motionOffsetAt(m, isIn, pp);
    switch (m.type) {
      case "slide": case "bump": case "bounce": case "elastic": case "roll": case "drop": case "float": case "spiral": case "shake": case "zigzag": case "arc": {
        const o = offsetAt(p); out.dx += o[0]; out.dy += o[1];
        if (m.type === "zigzag" || m.type === "shake") {
          const ss = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
          out.alpha *= isIn ? ss(p / 0.3) : 1 - ss((p - 0.7) / 0.3);
        }
        if (m.type === "roll" && vx !== 0) out.drot += (isIn ? (1 - q) * vx * 180 : q * vx * 180);
        break;
      }
      case "flip": {
        const ang = (isIn ? 1 - q : q) * Math.PI;
        const c = Math.cos(ang);
        if (vx !== 0) out.scaleX *= c; else out.scaleY *= c;
        break;
      }
      case "swing": out.drot += Math.sin(p * Math.PI * 2.2) * 30 * (isIn ? 1 - p : p); break;
      case "spin": out.drot += isIn ? -(1 - q) * 360 : q * 360; break;
      case "sway": {
        out.drot += Math.sin(p * Math.PI * 2) * (isIn ? 1 - p : p) * 14;
        out.alpha *= isIn ? clamp(p * 2.5, 0, 1) : 1 - clamp((p - 0.6) / 0.4, 0, 1);
        break;
      }
      case "tada": {
        const env = isIn ? 1 - p : p;
        out.scale *= 1 + Math.sin(p * Math.PI * 3) * 0.12 * env;
        out.drot += Math.sin(p * Math.PI * 3) * 3 * env;
        out.alpha *= isIn ? clamp(p * 3, 0, 1) : 1 - clamp((p - 0.7) / 0.3, 0, 1);
        break;
      }
      case "jello": {
        const env = isIn ? 1 - p : p;
        const a = Math.sin(p * Math.PI * 3) * 0.22 * env;
        out.scaleX *= 1 + a; out.scaleY *= 1 - a * 0.65;
        out.alpha *= isIn ? clamp(p * 3, 0, 1) : 1 - clamp((p - 0.7) / 0.3, 0, 1);
        break;
      }
      case "heartbeat": {
        const pulse = Math.max(0, Math.sin(p * Math.PI * 2));
        const env = isIn ? 1 - p : p;
        out.scale *= 1 + 0.14 * pulse * env;
        out.alpha *= isIn ? clamp(p * 3, 0, 1) : 1 - clamp((p - 0.7) / 0.3, 0, 1);
        break;
      }
      case "zoom": {
        out.scale *= isIn ? 0.35 + 0.65 * q : 1 - 0.65 * q;
        out.alpha *= clamp(isIn ? q : 1 - q, 0, 1);
        break;
      }
      case "center": {
        const f = isIn ? q : 1 - q;
        out.reveal = vx !== 0 ? [0.5 - f / 2, 0, 0.5 + f / 2, 1] : [0, 0.5 - f / 2, 1, 0.5 + f / 2];
        break;
      }
      case "fade": out.alpha *= clamp(isIn ? q : 1 - q, 0, 1); break;
      case "pop": {
        const sBack = m.over != null ? m.over : 2.4;
        if (isIn) { out.scale *= Math.max(0, _easeOutBack(q, sBack)); out.alpha *= clamp(q * 2.5, 0, 1); }
        else { out.scale *= Math.max(0, 1 - _easeInCubic(q)); out.alpha *= 1 - clamp(q * 1.5, 0, 1); }
        break;
      }
      case "wipe": {
        const f = isIn ? q : 1 - q;
        if (dir === "right") out.reveal = [1 - f, 0, 1, 1];
        else if (dir === "top") out.reveal = [0, 0, 1, f];
        else if (dir === "bottom") out.reveal = isIn ? [0, 1 - f, 1, 1] : [0, q, 1, 1];
        else out.reveal = [0, 0, f, 1];
        break;
      }
      case "circle": out.revealCircle = clamp(isIn ? q : 1 - q, 0, 1); break;
      case "morph": out.morph = clamp(isIn ? q : 1 - q, 0, 1); break;
    }
  };
  apply(clip.motionIn, true, false);
  apply(clip.motionOut, false, false);
  for (const xm of clip.extraMotions) {
    if (xm.enabled === false) continue;
    apply(xm, xm.slot !== "out", true);
  }
  out.alpha = clamp(out.alpha, 0, 1);
  if (out.scale < 0) out.scale = 0;
  return out;
}

/* ---------------- transitions (bire bir port) ---------------- */
const TR_DV: Record<string, [number, number]> = {
  left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1],
  "top-left": [-0.7071, -0.7071], "top-right": [0.7071, -0.7071], "bottom-left": [-0.7071, 0.7071], "bottom-right": [0.7071, 0.7071],
};
const _TR_LEGACY_DIR: Record<string, [string, string]> = {
  slideLeft: ["slide", "left"], slideRight: ["slide", "right"], slideUp: ["slide", "up"], slideDown: ["slide", "down"],
  pushLeft: ["push", "left"], pushRight: ["push", "right"], pushUp: ["push", "up"], pushDown: ["push", "down"],
  wipeLeft: ["wipe", "left"], wipeRight: ["wipe", "right"], wipeUp: ["wipe", "up"], wipeDown: ["wipe", "down"],
  rollLeft: ["roll", "left"], rollRight: ["roll", "right"], rollUp: ["roll", "up"], rollDown: ["roll", "down"],
  flipH: ["stretch", "right"], flipV: ["stretch", "down"], zoomIn: ["zoom", "left"], zoomOut: ["zoom", "left"],
};
function _trNorm(type: string, dir?: string): { core: string; dir: string } {
  const m = _TR_LEGACY_DIR[type];
  if (m) return { core: m[0], dir: dir || m[1] };
  return { core: type, dir: dir || (type === "clock" ? "right" : "left") };
}
const _TR_SIMULTANEOUS = ["crossfade", "fadeBlack", "fadeWhite", "flash", "blurFade", "flashBlur", "zoomCut", "glitch"];
const _trEase = (q: number) => { q = clamp(q, 0, 1); return q * q * (3 - 2 * q); };
interface TrMod { dx: number; dy: number; drot: number; scale: number; scaleX: number; scaleY: number; alpha: number; reveal?: [number, number, number, number]; revealCircle?: number; trMask?: { kind: string; prog: number; ux?: number; uy?: number; sign?: number; mode?: string }; blur?: number; flash?: { color: string; alpha: number }; glow?: { edge: string; strength: number }; scan?: { ux: number; uy: number; prog: number } }
function transitionMod(type: string, side: "in" | "out", q: number, amt: number | undefined, dir: string | undefined, opts?: { ant?: number; flashColor?: string; gridMode?: string; zoomDir?: string }): Partial<TrMod> {
  const isIn = side === "in";
  const o: Partial<TrMod> = { dx: 0, dy: 0, drot: 0, scale: 1, scaleX: 1, scaleY: 1, alpha: 1 };
  const fadeTail = isIn ? clamp(q * 2.5, 0, 1) : 1 - clamp((q - 0.75) / 0.25, 0, 1);
  const nz = _trNorm(type, dir), core = nz.core, d = nz.dir;
  const dv = TR_DV[d] || [-1, 0];
  const vx = dv[0], vy = dv[1];
  const travel = (f: number) => {
    const ak = opts && opts.ant ? Math.sin(clamp(q / 0.3, 0, 1) * Math.PI) * opts.ant : 0;
    const k = isIn ? (1 - q) + ak : (q - ak);
    o.dx = vx * (isIn ? -k * f : k * f);
    o.dy = vy * (isIn ? -k * f : k * f);
  };
  switch (core) {
    case "crossfade": o.alpha = isIn ? q : 1 - q; break;
    case "fadeBlack": o.alpha = isIn ? q : 1 - q; o.flash = { color: "#000000", alpha: Math.sin(Math.PI * q) * 0.88 }; break;
    case "fadeWhite": o.alpha = isIn ? q : 1 - q; o.flash = { color: "#ffffff", alpha: Math.sin(Math.PI * q) * 0.88 }; break;
    case "flash": o.alpha = isIn ? clamp(q * 1.5, 0, 1) : 1 - clamp((q - 0.35) * 1.5, 0, 1); o.flash = { color: opts && opts.flashColor === "black" ? "#000000" : "#ffffff", alpha: Math.sin(Math.PI * q) * 0.95 }; break;
    case "zoomCut": {
      const zOut = opts && opts.zoomDir === "out";
      const op = clamp(q * 2, 0, 1), ip = clamp(q * 2 - 1, 0, 1);
      const xf = clamp((q - 0.4) / 0.2, 0, 1);
      if (!isIn) { o.scale = zOut ? 1 - op * 0.96 : 1 + op * 1.8; o.alpha = 1 - xf; }
      else { o.scale = zOut ? 0.04 + ip * 0.96 : 2.8 - ip * 1.8; o.alpha = xf; }
      break;
    }
    case "zoomBlur":
      if (isIn) { o.scale = 1 + 0.6 * (1 - q); o.blur = 16 * (1 - q); o.alpha = q; }
      else { o.scale = 1 + 0.6 * q; o.blur = 16 * q; o.alpha = 1 - q; }
      break;
    case "slide": travel(1.15); o.alpha = fadeTail; break;
    case "push": travel(1); break;
    case "zoom": {
      const zOut = (opts && opts.zoomDir === "out") || type === "zoomOut";
      if (zOut) {
        if (isIn) { o.scale = 0.45 + 0.55 * q; o.alpha = q; }
        else { o.scale = 1 - 0.55 * q; o.alpha = 1 - q; }
      } else {
        if (isIn) { o.scale = 0.25 + 0.75 * q; o.alpha = q; }
        else { o.scale = 1 + 0.5 * q; o.alpha = 1 - q; }
      }
      break;
    }
    case "spin": if (isIn) { o.drot = -(1 - q) * 360; o.scale = 0.4 + 0.6 * q; o.alpha = q; } else { o.drot = q * 360; o.scale = 1 - 0.35 * q; o.alpha = 1 - q; } break;
    case "roll": travel(1.1); o.drot = (vx !== 0 ? vx : -vy) * (isIn ? (1 - q) * 180 : q * 180); break;
    case "wipe": o.trMask = { kind: "sweep", ux: vx, uy: vy, prog: isIn ? q : 1 - q }; break;
    case "diag": o.trMask = { kind: "sweep", ux: vx, uy: vy, prog: isIn ? q : 1 - q }; if (isIn) o.scan = { ux: vx, uy: vy, prog: q }; break;
    case "glowSlide": travel(1.15); o.alpha = fadeTail; if (isIn) o.glow = { edge: Math.abs(vx) >= Math.abs(vy) ? (vx < 0 ? "left" : "right") : (vy < 0 ? "top" : "bottom"), strength: Math.sin(Math.PI * q) }; break;
    case "stretch": {
      const useX2 = Math.abs(vx) >= Math.abs(vy);
      if (isIn) { const s = Math.max(0.001, 0.02 + 0.98 * q); if (useX2) o.scaleX = s; else o.scaleY = s; o.alpha = clamp(q / 0.15, 0, 1); }
      else { const s = Math.max(0.001, 1 - 0.98 * q); if (useX2) o.scaleX = s; else o.scaleY = s; o.alpha = 1 - clamp((q - 0.85) / 0.15, 0, 1); }
      break;
    }
    case "circle": o.revealCircle = isIn ? q : 1 - q; break;
    case "diamond": o.trMask = { kind: "diamond", prog: isIn ? q : 1 - q }; break;
    case "barnDoor": o.trMask = { kind: "barndoor", prog: isIn ? q : 1 - q }; break;
    case "blinds": o.trMask = { kind: "blinds", prog: isIn ? q : 1 - q }; break;
    case "checker": o.trMask = { kind: "checker", prog: isIn ? q : 1 - q }; break;
    case "pixelate": o.trMask = { kind: "pixelate", prog: isIn ? q : 1 - q }; break;
    case "clock": o.trMask = { kind: "clock", prog: isIn ? q : 1 - q, sign: d === "left" || d === "top-left" || d === "bottom-left" ? -1 : 1 }; break;
    case "ice": o.trMask = { kind: "ice", prog: isIn ? q : 1 - q }; break;
    case "grid": o.trMask = { kind: "grid", prog: isIn ? q : 1 - q, mode: (opts && opts.gridMode) || "random" }; break;
    case "blurFade": o.alpha = isIn ? q : 1 - q; o.blur = Math.sin(Math.PI * q) * 13; break;
    case "flashBlur": o.alpha = isIn ? q : 1 - q; o.blur = Math.sin(Math.PI * q) * 13; o.flash = { color: (opts && opts.flashColor === "black") ? "#000000" : "#ffffff", alpha: Math.sin(Math.PI * q) * 0.75 }; break;
    case "glitch": {
      o.alpha = isIn ? q : 1 - q;
      const j = Math.sin(Math.PI * q);
      o.dx = (isIn ? 1 : -1) * Math.sin(q * 43) * 0.028 * j;
      o.dy = Math.cos(q * 37) * 0.012 * j;
      break;
    }
    default: o.alpha = isIn ? q : 1 - q; break;
  }
  const A = amt != null ? amt : 1;
  if (A !== 1) {
    o.dx = (o.dx ?? 0) * A; o.dy = (o.dy ?? 0) * A; o.drot = (o.drot ?? 0) * A;
    o.scale = Math.max(0.01, 1 + ((o.scale ?? 1) - 1) * A);
    o.scaleX = Math.max(0, 1 + ((o.scaleX ?? 1) - 1) * A);
    o.scaleY = Math.max(0, 1 + ((o.scaleY ?? 1) - 1) * A);
    if (o.blur) o.blur *= A;
    if (o.flash) o.flash = { color: o.flash.color, alpha: clamp(o.flash.alpha * A, 0, 1) };
  }
  return o;
}
interface TrSpec { type: string; dur: number; dir?: string; amount?: number; ease?: string; flashColor?: string; gridMode?: string; zoomDir?: string; ant?: number; delay?: number; pos?: string }
interface TrWindow { tr: TrSpec; fromId: string; toId: string; B: number; dur: number; w0: number; w1: number; solo?: boolean }
function computeTrMods(trs: TrWindow[], t: number): Map<string, TrMod> {
  const map = new Map<string, TrMod>();
  const add = (id: string, mod: Partial<TrMod>) => {
    if (!map.has(id)) map.set(id, { dx: 0, dy: 0, drot: 0, scale: 1, scaleX: 1, scaleY: 1, alpha: 1 });
    const m = map.get(id)!;
    m.dx += mod.dx || 0; m.dy += mod.dy || 0; m.drot += mod.drot || 0;
    m.scale *= mod.scale || 1; m.scaleX *= mod.scaleX || 1; m.scaleY *= mod.scaleY || 1;
    m.alpha *= mod.alpha != null ? mod.alpha : 1;
    if (mod.reveal) m.reveal = mod.reveal;
    if (mod.revealCircle != null) m.revealCircle = mod.revealCircle;
    if (mod.trMask) m.trMask = mod.trMask;
    if (mod.blur) m.blur = mod.blur;
    if (mod.flash) m.flash = mod.flash;
    if (mod.glow) m.glow = mod.glow;
    if (mod.scan) m.scan = mod.scan;
  };
  const easeOf = (x: TrWindow, v: number) => {
    switch (x.tr.ease) {
      case "linear": return v;
      case "easeIn": return v * v;
      case "easeOut": return 1 - (1 - v) * (1 - v);
      default: return _trEase(v);
    }
  };
  for (const x of trs) {
    if (t < x.w0 || t > x.w1) continue;
    const qr = clamp((t - x.w0) / x.dur, 0, 1);
    const core = _trNorm(x.tr.type, x.tr.dir).core;
    const opts = { flashColor: x.tr.flashColor, gridMode: x.tr.gridMode, zoomDir: x.tr.zoomDir, ant: x.tr.ant };
    if (x.solo) { add(x.toId, transitionMod(x.tr.type, "in", easeOf(x, qr), x.tr.amount, x.tr.dir, opts)); continue; }
    if (!_TR_SIMULTANEOUS.includes(core)) {
      const qo = easeOf(x, clamp(qr * 2, 0, 1)), qi = easeOf(x, clamp(qr * 2 - 1, 0, 1));
      add(x.fromId, transitionMod(x.tr.type, "out", qo, x.tr.amount, x.tr.dir, opts));
      add(x.toId, transitionMod(x.tr.type, "in", qi, x.tr.amount, x.tr.dir, opts));
    } else {
      const q = easeOf(x, qr);
      add(x.fromId, transitionMod(x.tr.type, "out", q, x.tr.amount, x.tr.dir, opts));
      add(x.toId, transitionMod(x.tr.type, "in", q, x.tr.amount, x.tr.dir, opts));
    }
  }
  return map;
}


/* ---------------- model eşleme + çizim hattı ---------------- */
export interface WmvFx { id: string; type: string; params: Record<string, number | string>; audioDriven?: boolean; paramRx?: Partial<Record<string, ReactorBinding>>; motions?: import("./types").MotionItem[]; inPoint?: number; len?: number; intensity?: number; opacity?: number; blendMode?: string }

/* Ayar slug -> wmv parametre adı (UI ve render aynı tabloyu kullanır) */
const SLUG_MAP: Record<string, string> = {
  "bar-count": "count", "columns": "count", "density": "count", "count": "count",
  "amplitude": "amplitude", "thickness": "thickness", "glow": "glow", "glow-size": "glowSize",
  "reactivity": "reactivity", "speed": "speed", "ring-radius": "radius", "radius": "radius",
  "size": "size", "text-size": "size", "letter-spacing": "letterSpacing",
  "arc": "arc", "twist": "twist", "camera-shake": "shake", "mirror-length": "mirrorLen",
  "mirror-blur": "mirrorBlur", "mirror-opacity": "mirrorOpacity", "corners": "corner",
  "dot-gap": "gap", "line-gap": "gap", "frequency-detail": "frequency", "echo-trails": "echo",
  "echo-rings": "echoRings", "echo-spread": "echoSpread", "horizon-line": "horizon",
  "height": "height", "strength": "strength", "threshold": "threshold", "amount": "amount",
  "pixel-size": "pixelSize", "hue": "hue", "hue-shift": "hue", "saturation": "saturation",
  "angle": "angle", "segments": "segments", "rotation-speed": "speed", "ray-length": "length",
  "opacity": "opacity",
  "extrusion-depth": "depth", "extrude-angle": "angle", "rotation": "rotZ", "spin-speed": "spin",
  "audio-reaction": "react", "neon-glow": "parlama", "wave-glow": "parlama", "sun-size": "sunSize",
  "tilt": "p3", "tilt-x": "rotX", "angle-y": "rotY", "morph": "p1", "fov": "p2", "particle-density": "p3",
  "min-height": "minHeight", "outline": "outline",
  "gap": "gap", "roundness": "roundness", "intensity": "intensity", "car-sway": "shake",
  "equalizer": "eq", "font-size": "size", "sensitivity": "reactivity",
};
export function slugToParamKey(slug: string, kind: string): string | null {
  if ((kind === "image" || kind === "video") && (slug === "glow" || slug === "liquid-warp" || slug === "rgb-split" || slug === "blur")) return null;
  if (kind === "visualizer" && slug === "text-size") return "textSize";
  return SLUG_MAP[slug] ?? null;
}
function bindingFeatureValue(b: ReactorBinding, f: WmvFrame): number {
  switch (b.feature) {
    case "bass": case "low": return f.bass;
    case "mid": return f.mid;
    case "high": return f.high;
    case "rms": case "level": return f.loud;
    case "beat": return f.beat;
    case "hits": return f.hit;
    default: return f.loud;
  }
}
export function evalBindingWmv(b: ReactorBinding, f: WmvFrame, base: number): number {
  const v = applyCurve(bindingFeatureValue(b, f), b.curve);
  const mn = b.min ?? base, mx = b.max ?? base;
  const mapped = mn + (mx - mn) * v;
  const amt = b.amount != null ? b.amount : 1;
  return base + (mapped - base) * amt;
}
function evalBindingAbs(b: ReactorBinding, f: WmvFrame): number {
  const v = applyCurve(bindingFeatureValue(b, f), b.curve);
  const mn = b.min ?? 0, mx = b.max ?? 1;
  return mn + (mx - mn) * v;
}
function evalBindingAudio(b: ReactorBinding, feats: AudioFeatures, base: number): number {
  const mapped = evalReactor(b, feats);
  if (mapped === null) return base;
  const amt = b.amount != null ? b.amount : 1;
  return base + (mapped - base) * amt;
}
export interface WmvClip {
  id: string;
  kind: "visualizer" | "overlay" | "element" | "effect";
  type: string;
  frame: { x: number; y: number; w: number; h: number };
  params: WmvParams;
  opacity: number;
  rotation: number;
  flipX?: boolean; flipY?: boolean;
  speed: number;
  start: number; duration: number;
  visible: boolean; enabled: boolean;
  blendMode?: string;
  paramRx?: Partial<Record<string, ReactorBinding>>;
  react?: { amount: number };
  fx: WmvFx[];
  reactions: RefRx[];
  motionIn?: RefMotion; motionOut?: RefMotion; extraMotions: RefMotion[];
  targetIds?: string[];
  _item?: Item; _sceneId?: string;
}

const REF_TYPE_OF_STYLE: Record<string, string> = {
  bars: "bars", mirror: "mirrorBars", dotted: "dots", circular: "circleBars", wave: "line",
  radialwave: "circleLine", orb: "orb", timecode: "timecode", skyline: "skyline", neonwave: "neonWave",
  waveform: "waveform", scope: "scope", sphere: "sphere", terrain: "terrain", tunel: "tunnel",
  particles: "particles", drive: "drive",
};
const REF_FX_TO_OURS: Record<string, string> = {
  filmGrain: "filmgrain", scanlines: "scanline", rgbShift: "rgbshift", gaussianBlur: "blur",
  boxBlur: "blurBox", motionBlur: "motionBlur", zoomBlur: "zoom", bokehBlur: "bokehBlur",
  hueShift: "hue", vhs: "vhs", liquidWarp: "distortion", colorGrade: "colorGrade", lightRays: "lightRays",
};
const OURS_FX_TO_REF: Record<string, string> = {
  filmgrain: "filmGrain", scanline: "scanlines", rgbshift: "rgbShift", blur: "gaussianBlur",
  blurBox: "boxBlur", motionBlur: "motionBlur", zoom: "zoomBlur", bokehBlur: "bokehBlur",
  hue: "hueShift", vhs: "vhs", distortion: "liquidWarp", colorGrade: "colorGrade", lightRays: "lightRays",
};

function toRefMotion(m: import("./types").MotionItem): RefMotion {
  return {
    type: m.type, dur: m.dur, delay: m.delay, ease: m.easing, enabled: m.on,
    dir: m.dir || "left", dist: m.dist != null ? m.dist : 0.35,
    bx1: m.bezier?.[0], by1: m.bezier?.[1], bx2: m.bezier?.[2], by2: m.bezier?.[3],
    points: m.points,
    path: m.path,
    pathStart: m.pathStart,
    pathEnd: m.pathEnd,
  };
}

/** Efekt giriş/çıkış zarfı: 0 = efekt gizli, 1 = tam güçlü. Katman hareketiyle aynı zamanlama. */
export function fxMotionEnvelope(motions: import("./types").MotionItem[] | undefined, t: number, start: number, len: number): number {
  let env = 1;
  const fadeInTypes = new Set(["fade", "zoom", "pop", "wipe", "circle", "center", "morph", "flip"]);
  for (const m of motions ?? []) {
    if (!m.on || !m.type || m.type === "none") continue;
    const delay = m.delay || 0, dur = Math.max(0.01, m.dur != null ? m.dur : 0.6);
    const lt = t - start;
    if (m.when === "out") {
      if (!(len > 0)) continue;
      const effDur = dur + delay;
      const p = clamp((lt - (len - effDur)) / effDur, 0, 1);
      if (lt < len - effDur) continue;
      const q = motionEase(p, m.easing || "easeIn", m as unknown as RefMotion);
      env *= fadeInTypes.has(m.type) ? clamp(1 - q, 0, 1) : 1 - clamp((p - 0.7) / 0.3, 0, 1);
    } else {
      if (lt < delay) { env = 0; break; }
      const p = clamp((lt - delay) / dur, 0, 1);
      if (p >= 1) continue;
      const q = motionEase(p, m.easing || "easeOut", m as unknown as RefMotion);
      env *= fadeInTypes.has(m.type) ? clamp(q, 0, 1) : clamp(p * 3, 0, 1);
    }
  }
  return clamp(env, 0, 1);
}
function toRefRx(rx: import("./types").RxEntry): RefRx {
  const curveMap: Record<string, string | undefined> = { linear: undefined, pulse: "exp", smooth: "easeInOut" };
  return {
    id: rx.id, enabled: rx.on,
    feature: rx.follows === "mid" ? "mids" : rx.follows === "high" ? "highs" : rx.follows,
    amount: rx.amount,
    scope: rx.appliesTo === "fx" ? "effect" : rx.appliesTo === "blend" ? "blend" : undefined,
    target: rx.modulates === "vizMotion" ? "internal" : rx.modulates,
    threshold: rx.threshold, invert: rx.invert,
    curve: curveMap[rx.curve ?? ""] ?? rx.curve,
    attackMs: 0, decayMs: 180, repeat: 0,
  };
}
function fxToRef(fx: SceneEffect): WmvFx {
  return { id: fx.id, type: OURS_FX_TO_REF[fx.type] ?? fx.type, params: { ...(fx.params ?? {}) }, audioDriven: !!fx.autoSync, paramRx: fx.paramRx ? { ...fx.paramRx } : undefined, motions: fx.motions ? fx.motions.map((m) => ({ ...m })) : undefined, inPoint: fx.inPoint, len: fx.len, intensity: fx.intensity, opacity: fx.opacity, blendMode: fx.blendMode };
}
function refFxToLegacy(fx: WmvFx): SceneEffect {
  const ours = (REF_FX_TO_OURS[fx.type] ?? fx.type) as SceneEffect["type"];
  const pk = FX_PRIMARY[ours];
  let intensity = 0.6;
  const primaryVal = pk ? fx.params[pk] : undefined;
  if (typeof primaryVal === "number") intensity = fx.type === "pixelate" ? clamp(primaryVal / 28, 0, 1) : clamp(primaryVal, 0, 1);
  else if (typeof fx.intensity === "number") intensity = clamp(fx.intensity, 0, 1);
  return {
    id: fx.id, type: ours, name: fx.type, visible: true, intensity,
    opacity: fx.opacity,
    blendMode: fx.blendMode as SceneEffect["blendMode"],
    params: { ...fx.params },
  } as SceneEffect;
}

function itemFrame(it: Item, W: number, H: number): { x: number; y: number; w: number; h: number } {
  if (it.frame) return { ...it.frame };
  const b = itemBoxPx(it, W, H);
  return { x: b.x / W, y: b.y / H, w: Math.max(0.01, b.w / W), h: Math.max(0.01, b.h / H) };
}

function toWmvClip(it: Item, sceneId: string, songDur: number, W: number, H: number): WmvClip {
  const start = it.inPoint ?? 0;
  const duration = (it.len ?? 0) > 0 ? (it.len as number) : (songDur > 0 ? Math.max(0.2, songDur - start) : 1e6);
  const motions = (it.motions ?? []).filter((m) => m.on);
  const motionIn = motions.find((m) => m.when === "in");
  const motionOut = motions.find((m) => m.when === "out");
  const extraMotions: RefMotion[] = [];
  let seenIn = false, seenOut = false;
  for (const m of motions) {
    if (m.when === "in" && !seenIn) { seenIn = true; continue; }
    if (m.when === "out" && !seenOut) { seenOut = true; continue; }
    const rm = toRefMotion(m);
    rm.slot = m.when === "out" ? "out" : "in";
    extraMotions.push(rm);
  }
  const base: WmvClip = {
    id: it.id, kind: "element", type: it.type,
    frame: itemFrame(it, W, H),
    params: {}, opacity: it.opacity, rotation: it.rotation ?? 0,
    flipX: it.flipX, flipY: it.flipY,
    speed: (it as unknown as { speed?: number }).speed ?? 1,
    start, duration, visible: it.visible, enabled: true,
    blendMode: it.blend && it.blend !== "normal" ? it.blend : undefined,
    paramRx: (() => {
      const out: Partial<Record<string, ReactorBinding>> = { ...(it.paramRx ?? {}) };
      if (it.type === "spectrum" && it.paramReacts) {
        const slugOf: Record<string, string> = { gap: "gap", glow: "glow", glowSize: "glow-size", hue: "hue-shift", minHeight: "min-height", outline: "outline", sensitivity: "reactivity", roundness: "roundness", intensity: "intensity" };
        for (const [k, b] of Object.entries(it.paramReacts)) {
          const slug = slugOf[k];
          if (slug && b && b.enabled !== false && !out[slug]) out[slug] = { ...b, min: b.min ?? 0, max: b.max ?? 1 } as ReactorBinding;
        }
      }
      return out;
    })(),
    fx: (it.effects ?? []).filter((e) => e.visible).map(fxToRef),
    reactions: (it.rx ?? []).map(toRefRx),
    motionIn: motionIn ? toRefMotion(motionIn) : undefined,
    motionOut: motionOut ? toRefMotion(motionOut) : undefined,
    extraMotions,
    _item: it, _sceneId: sceneId,
  };
  switch (it.type) {
    case "spectrum": {
      base.kind = "visualizer";
      base.type = REF_TYPE_OF_STYLE[it.style] ?? it.style;
      if (it.sensitivity != null && it.sensitivity !== 1) base.react = { amount: it.sensitivity };
      const glowRef = it.glow > 2 ? it.glow / 18 : it.glow;
      base.params = {
        count: it.viz?.count !== undefined ? Number(it.viz.count) : it.bars, amplitude: it.maxHeight, thickness: it.thickness ?? 1,
        glow: glowRef, glowSize: it.viz?.glowSize !== undefined ? Number(it.viz.glowSize) : (it.glowSize ?? 16), reactivity: it.viz?.reactivity !== undefined ? Number(it.viz.reactivity) : (it.sensitivity ?? 1), intensity: it.intensity ?? 1,
        minHeight: it.minHeight ?? 0, outline: it.outline ?? 0, cap: String(it.cap ?? "none"), roundness: it.roundness ?? 0, dataMode: String(it.dataMode ?? "spectrum"),
        range: String(it.viz?.range ?? (it.freqRange === "low" ? "low" : "all")),
        radius: it.radius ?? 0.3, speed: it.speed ?? 1, arc: it.arc ?? 360,
        size: it.viz?.size !== undefined ? Number(it.viz.size) : it.style === "timecode" ? 50 : 0.5,
        mirrorLen: Number(it.viz?.mirrorLen ?? 0),
        mirrorBlur: Number(it.viz?.mirrorBlur ?? 6),
        mirrorOpacity: Number(it.viz?.mirrorOpacity ?? 0.85),
        corner: Number(it.viz?.corner ?? 0.5),
        fire: Number(it.viz?.fire ?? 0),
        gap: Number(it.viz?.gap ?? it.gap * 24),
        frequency: Number(it.viz?.frequency ?? 1),
        fill: !!it.fill,
        echo: it.trails ?? 0,
        echoRings: it.echoCount ?? (it.echoRing ? 2 : 0),
        echoSpread: it.echoSpread ?? 1,
        horizon: Number(it.viz?.horizon ?? (it.horizon ? 1 : 0.62)),
        twist: it.twist ?? 2.4,
        shake: Number(it.viz?.shake ?? 0.6),
        mode: String(it.viz?.mode ?? "up"),
        format: String(it.viz?.format ?? "cs"),
        align: String(it.viz?.align ?? "center"),
        colors: it.colors && it.colors.length >= 2 ? [...it.colors] : [it.colorA, it.colorB],
        hue: it.hue ?? 0,
        p1: Number(it.viz?.p1 ?? 85), p2: Number(it.viz?.p2 ?? 75), p3: Number(it.viz?.p3 ?? 65),
        depth: Number(it.viz?.depth ?? (it.style === "block3d" ? (it.viz?.p1 ?? 85) : it.style === "text3d" ? 28 : 26)), letterSpacing: Number(it.viz?.letterSpacing ?? it.viz?.spacing ?? 1), parlama: Number(it.viz?.parlama ?? 75),
        react: Number(it.viz?.react ?? (it.style === "yt3d" ? 80 : it.style === "wave5" ? 88 : it.style === "text3d" || it.style === "squircle" || it.style === "logoWave" ? 85 : 75)),
        spin: Number(it.viz?.spin ?? (it.style === "block3d" ? 0 : 1)), flow: Number(it.viz?.flow ?? (it.style === "squircle" || it.style === "logoWave" ? 55 : it.style === "wave5" ? 60 : 4)),
        thick: Number(it.viz?.thick ?? 22), sunSize: Number(it.viz?.sunSize ?? (it.style === "drive" ? 60 : 75)), eq: Number(it.viz?.eq ?? 75), theme: String(it.viz?.theme ?? "synth"),
        text: String(it.viz?.text ?? it.name ?? ""), rotX: Number(it.viz?.rotX ?? 0), rotY: Number(it.viz?.rotY ?? 0), rotZ: Number(it.viz?.rotZ ?? 0),
        angle: Number(it.viz?.angle ?? 135), textSize: Number(it.viz?.textSize ?? 100), spacing: Number(it.viz?.spacing ?? 1),
      };
      break;
    }
    case "overlay": {
      base.kind = "overlay";
      base.type = it.ovType;
      base.params = {
        count: it.ovCount ?? 100, size: it.ovSize ?? 0.5, speed: it.ovSpeed ?? 1,
        mode: it.ovMode ?? "motes", radius: it.ovRadius ?? 0.3, height: it.ovHeight ?? 0.6,
        glow: it.glow ?? 0.7, glowSize: it.glowSize ?? 16, reactivity: 1,
        colors: [...(it.colors.length ? it.colors : ["#ffffff"])],
      };
      break;
    }
    case "text":
      base.type = "text";
      base.params = {
        text: it.text, size: it.frame ? (it.fontSize / Math.max(0.01, it.frame.h)) * 100 : it.fontSize * 700,
        color: it.color, fontFamily: it.fontFamily, weight: it.weight ?? 800,
        italic: !!it.italic, underline: !!it.underline, align: it.align ?? "center",
        letterSpacing: it.letterSpacing ?? 0, glow: it.textGlow ?? 0, reactivity: it.reactive ? 1 : 0,
      };
      break;
    case "logo":
      base.type = "logo";
      base.params = {
        text: it.text, color: it.color, textColor: it.textColor,
        size: it.fontSize * 100, fontFamily: it.fontFamily, weight: it.weight ?? 800,
        italic: !!it.italic, underline: !!it.underline, align: it.align ?? "center", letterSpacing: it.letterSpacing ?? 0,
        wave: !!(it as LogoItem).wave,
      };
      break;
    case "shape":
      base.type = "shape";
      base.params = {
        shape: it.shape, color: it.color, gradient: !!it.gradientFill,
        colors: it.colors && it.colors.length ? [...it.colors] : [it.color, "#a855f7"],
        corner: (it.round ?? 0) / 100, opacity: 1, glow: 0, reactivity: 1,
      };
      break;
    case "image":
    case "video":
      base.type = it.type;
      base.params = {
        fit: (it.fit ?? "fit") === "fill" ? "cover" : (it.fit ?? "fit"),
        corner: (it.round ?? 0) / 100, opacity: 1, reactivity: 0,
        mirrorLen: Number((it as unknown as { mirrorLen?: number }).mirrorLen ?? (it.mirror ? 0.85 : 0)),
        mirrorBlur: 5, mirrorOpacity: 0.8,
        colors: ["#27272a", "#e9d5ff"],
      };
      break;
    case "youtube":
    case "subscribe":
    case "bell":
    case "like":
    case "confetti":
      base.type = it.type;
      base.params = {};
      break;
    case "background":
      base.type = "shape";
      base.params = {
        shape: "rectangle", color: it.color, gradient: !!((it as unknown as { colors?: string[] }).colors?.length),
        colors: (it as unknown as { colors?: string[] }).colors ?? [it.color, "#111827"],
        corner: 0, opacity: 1, glow: 0, reactivity: 1,
      };
      base.frame = { x: 0, y: 0, w: 1, h: 1 };
      break;
  }
  return base;
}

let _layerScratch: HTMLCanvasElement | null = null;
let _maskScratch: HTMLCanvasElement | null = null;
let _fxScratch: HTMLCanvasElement | null = null;
function ensureScratch(which: "layer" | "mask" | "fx", W: number, H: number): HTMLCanvasElement {
  let c: HTMLCanvasElement | null = which === "layer" ? _layerScratch : which === "mask" ? _maskScratch : _fxScratch;
  if (!c) c = document.createElement("canvas");
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  if (which === "layer") _layerScratch = c; else if (which === "mask") _maskScratch = c; else _fxScratch = c;
  return c;
}

interface DrawCtxState {
  mmAlpha: Map<string, number>;
  trMods: Map<string, TrMod>;
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
  songDur: number;
}

function drawClipLayer(ctx: CanvasRenderingContext2D, clip: WmvClip, W: number, H: number, frame: WmvFrame, t: number, st: DrawCtxState) {
  const mods = rxModsOf(clip.reactions, frame, t);
  const eff = applyReact(frame, mods.internalAmount != null ? { amount: mods.internalAmount } : clip.react);
  const p: WmvParams = { ...clip.params };
  if (p.opacity == null) p.opacity = 1;
  const hueVal = typeof p.hue === "number" ? p.hue : 0;
  if (hueVal && Array.isArray(p.colors)) p.colors = (p.colors as string[]).map((c) => hueShiftHex(c, hueVal));
  // Ayar bazlı reaksiyonlar (⚡): slug -> parametre değeri sesle sürülür
  if (clip.paramRx) {
    for (const [slug, b] of Object.entries(clip.paramRx)) {
      if (!b || b.enabled === false) continue;
      const key = slugToParamKey(slug, clip.kind === "element" && clip._item ? clip._item.type : clip.kind);
      if (!key) continue;
      const base = typeof p[key] === "number" ? (p[key] as number) : 0;
      p[key] = evalBindingWmv(b, eff, base);
    }
  }
  const mm = motionModsOf(clip, t);
  const trm = st.trMods.get(clip.id);
  if (trm) {
    if (mm.alpha <= 0) mm.alpha = 1;
    mm.dx += trm.dx || 0; mm.dy += trm.dy || 0; mm.drot += trm.drot || 0;
    mm.scale *= trm.scale || 1; mm.scaleX *= trm.scaleX || 1; mm.scaleY *= trm.scaleY || 1;
  }
  // Eski tip reactors haritası (mutlak değer semantigi): transform farkları
  const lr = clip._item?.reactors;
  if (lr) {
    const centerX = clip.frame.x + clip.frame.w / 2;
    const centerY = clip.frame.y + clip.frame.h / 2;
    if (lr.x) mm.dx += evalBindingAbs(lr.x, eff) - centerX;
    if (lr.y) mm.dy += evalBindingAbs(lr.y, eff) - centerY;
    if (lr.scale) mm.scale *= clamp(evalBindingAbs(lr.scale, eff) / Math.max(0.05, clip._item!.scale || 1), 0.05, 5);
    if (lr.rotation) mm.drot += evalBindingAbs(lr.rotation, eff) - (clip._item!.rotation ?? 0);
  }
  st.mmAlpha.set(clip.id, mm.alpha);
  if (mm.alpha <= 0) return;
  if (mm.morph != null && clip.type === "shape") {
    const oc = pn(p, "corner", 0);
    p.corner = 0.5 + (oc - 0.5) * mm.morph;
    if (mm.morph < 0.5) p.shape = "rectangle";
  }
  ctx.save();
  ctx.globalAlpha = clip.opacity * (p.opacity != null ? Number(p.opacity) : 1) * (typeof p.intensity === "number" ? clamp(p.intensity, 0, 2) : 1);
  const trBlur = trm?.blur || 0;
  if (trBlur) ctx.filter = `blur(${trBlur}px)`;
  const box = clipBox(clip.frame, W, H);
  const ax = box.cx, ay = box.cy;
  ctx.translate(ax + (mods.dx + mm.dx) * W, ay + (mods.dy + mm.dy) * H);
  ctx.rotate(((clip.rotation || 0) + mods.rot + (mm.drot || 0)) * Math.PI / 180);
  ctx.scale(mods.scale * mm.scale * (mm.scaleX || 1) * (clip.flipX ? -1 : 1), mods.scale * mm.scale * (mm.scaleY || 1) * (clip.flipY ? -1 : 1));
  ctx.translate(-ax, -ay);
  ctx.save();
  const rbox = box;
  // Not: kör kırpma YOK — içerik doğal olarak çerçeve içinde üretilir;
  // çerçeve dışından üretilen efektlere (legacy stiller, parçacıklar) kendi çizicilerinde kırpma uygulanır.
  if (mm.reveal) {
    ctx.beginPath();
    ctx.rect(rbox.x + mm.reveal[0] * rbox.w, rbox.y + mm.reveal[1] * rbox.h, (mm.reveal[2] - mm.reveal[0]) * rbox.w, (mm.reveal[3] - mm.reveal[1]) * rbox.h);
    ctx.clip();
  }
  if (mm.revealCircle != null) {
    ctx.beginPath(); ctx.arc(rbox.cx, rbox.cy, mm.revealCircle * Math.hypot(rbox.w, rbox.h) / 2, 0, 7); ctx.clip();
  }
  if (mm.morph != null) {
    const mn = 2 + 6 * clamp(mm.morph, 0, 1);
    const mRad = 0.45 + 0.55 * clamp(mm.morph, 0, 1);
    const mrx = rbox.w / 2 * mRad, mry = rbox.h / 2 * mRad;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const th = i / 40 * Math.PI * 2, co = Math.cos(th), si = Math.sin(th);
      const px = rbox.cx + mrx * Math.sign(co) * Math.pow(Math.abs(co), 2 / mn);
      const py = rbox.cy + mry * Math.sign(si) * Math.pow(Math.abs(si), 2 / mn);
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.clip();
  }
  const mask = trm?.trMask;
  if (mask) {
    const mk = mask, bx = rbox.x, by = rbox.y, bw = rbox.w, bh = rbox.h, pr = clamp(mk.prog, 0, 1);
    ctx.beginPath();
    if (mk.kind === "diamond") { ctx.moveTo(rbox.cx, rbox.cy - pr * bh); ctx.lineTo(rbox.cx + pr * bw, rbox.cy); ctx.lineTo(rbox.cx, rbox.cy + pr * bh); ctx.lineTo(rbox.cx - pr * bw, rbox.cy); ctx.closePath(); }
    else if (mk.kind === "barndoor") { ctx.rect(bx + bw * (0.5 - pr / 2), by, Math.max(0, bw * pr), bh); }
    else if (mk.kind === "blinds") { const n = 8; for (let i = 0; i < n; i++) ctx.rect(bx, by + i * bh / n, bw, bh / n * pr); }
    else if (mk.kind === "checker") { const nx = 8, ny = 6; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { if (((i * 7 + j * 13) % 17) / 17 < pr) ctx.rect(bx + i * bw / nx, by + j * bh / ny, bw / nx, bh / ny); } }
    else if (mk.kind === "pixelate") { const nx = 14, ny = 10; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { if (((i * 31 + j * 17 + ((i * j) % 7) * 5) % 23) / 23 < pr) ctx.rect(bx + i * bw / nx, by + j * bh / ny, bw / nx, bh / ny); } }
    else if (mk.kind === "clock") {
      const sg = mk.sign != null && mk.sign < 0 ? -1 : 1;
      ctx.moveTo(rbox.cx, rbox.cy);
      ctx.arc(rbox.cx, rbox.cy, Math.hypot(bw, bh) / 2, -Math.PI / 2, -Math.PI / 2 + sg * Math.PI * 2 * pr, sg < 0);
      ctx.closePath();
    }
    else if (mk.kind === "ice") {
      const nx = 9, ny = 6, cw2 = bw / nx, ch2 = bh / ny;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const h = ((i * 37 + j * 17) % 101) / 101;
        const lp = clamp(pr * 1.7 - h * 0.7, 0, 1); if (lp <= 0) continue;
        const s = Math.min(cw2, ch2) * 1.05 * lp;
        ctx.save(); ctx.translate(bx + cw2 * (i + 0.5), by + ch2 * (j + 0.5)); ctx.rotate(h * 1.5 - 0.75); ctx.rect(-s / 2, -s / 2, s, s); ctx.restore();
      }
    }
    else if (mk.kind === "grid") {
      const nx = 6, ny = 4, cw2 = bw / nx, ch2 = bh / ny;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        let lp: number;
        if (mk.mode === "rows") lp = clamp(pr * (ny + 1) - j - (i / nx) * 0.35, 0, 1);
        else { const h = ((i * 31 + j * 17) % 97) / 97; lp = clamp(pr * 1.7 - h * 0.7, 0, 1); }
        if (lp <= 0) continue;
        const ix = cw2 * (1 - lp) / 2, iy = ch2 * (1 - lp) / 2;
        ctx.rect(bx + i * cw2 + ix, by + j * ch2 + iy, Math.max(0, cw2 - 2 * ix), Math.max(0, ch2 - 2 * iy));
      }
    }
    else if (mk.kind === "sweep") {
      const uxu = mk.ux ?? 1, uyu = mk.uy ?? 0;
      const len = Math.hypot(uxu * bw, uyu * bh) || 1, pxu = uxu * bw / len, pyu = uyu * bh / len;
      const R = (Math.abs(pxu) * bw + Math.abs(pyu) * bh) / 2, thr = -R + 2 * R * pr;
      const S2 = (x: number, y: number) => (x - rbox.cx) * pxu + (y - rbox.cy) * pyu;
      let poly: [number, number][] = [[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]];
      const clipped: [number, number][] = [];
      for (let i = 0; i < poly.length; i++) {
        const cur = poly[i], nxt = poly[(i + 1) % poly.length];
        const dc = S2(cur[0], cur[1]) - thr, dn = S2(nxt[0], nxt[1]) - thr;
        if (dc <= 0) clipped.push(cur);
        if ((dc < 0 && dn > 0) || (dc > 0 && dn < 0)) { const f = dc / (dc - dn); clipped.push([cur[0] + (nxt[0] - cur[0]) * f, cur[1] + (nxt[1] - cur[1]) * f]); }
      }
      clipped.forEach((pt, i) => { if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
      if (clipped.length) ctx.closePath();
    }
    ctx.clip();
  }
  const rt = clip.speed ? clip.start + (t - clip.start) * clip.speed : t;
  try {
    if (clip.kind === "visualizer") {
      drawVisualizer(ctx, box, clip, eff, rt, st, W, H);
    } else if (clip.kind === "overlay") {
      const colors = pc(clip.params);
      drawOverlayFx(ctx, clip.type, box, colors,
        { count: pn(clip.params, "count", 100), size: pn(clip.params, "size", 0.5), speed: pn(clip.params, "speed", 1), mode: String(clip.params.mode ?? "motes"), radius: pn(clip.params, "radius", 0.3), height: pn(clip.params, "height", 0.6), glow: pn(clip.params, "glow", 0.7) },
        { bass: eff.bass, mid: eff.mid, high: eff.high, loud: eff.loud, hit: eff.hit, kick: eff.kick }, rt);
    } else if (clip.kind === "element") {
      drawElement(ctx, box, clip, eff, rt, st);
    }
  } catch (e) { console.warn("[pulseviz] clip draw failed:", clip.type, e); }
  ctx.restore();
  if (trm?.flash) {
    ctx.save(); ctx.globalAlpha = clamp(trm.flash.alpha, 0, 1); ctx.fillStyle = trm.flash.color; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.restore();
  }
  if (trm?.glow) {
    const gl = trm.glow, a = clamp(gl.strength, 0, 1) * 0.9;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    let gr: CanvasGradient;
    if (gl.edge === "left") { gr = ctx.createLinearGradient(box.x, 0, box.x + box.w * 0.22, 0); gr.addColorStop(0, `rgba(125,211,252,${a})`); gr.addColorStop(1, "rgba(125,211,252,0)"); }
    else if (gl.edge === "right") { gr = ctx.createLinearGradient(box.x + box.w, 0, box.x + box.w * 0.78, 0); gr.addColorStop(0, `rgba(125,211,252,${a})`); gr.addColorStop(1, "rgba(125,211,252,0)"); }
    else if (gl.edge === "top") { gr = ctx.createLinearGradient(0, box.y, 0, box.y + box.h * 0.22); gr.addColorStop(0, `rgba(125,211,252,${a})`); gr.addColorStop(1, "rgba(125,211,252,0)"); }
    else { gr = ctx.createLinearGradient(0, box.y + box.h, 0, box.y + box.h * 0.78); gr.addColorStop(0, `rgba(125,211,252,${a})`); gr.addColorStop(1, "rgba(125,211,252,0)"); }
    ctx.fillStyle = gr; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.restore();
  }
  if (trm?.scan) {
    const sc = trm.scan, pr2 = clamp(sc.prog, 0, 1);
    const len = Math.hypot(sc.ux * box.w, sc.uy * box.h) || 1, pxu = sc.ux * box.w / len, pyu = sc.uy * box.h / len;
    const R = (Math.abs(pxu) * box.w + Math.abs(pyu) * box.h) / 2, thr = -R + 2 * R * pr2;
    const gr = ctx.createLinearGradient(rbox.cx + pxu * (thr - R * 0.3), rbox.cy + pyu * (thr - R * 0.3), rbox.cx + pxu * (thr + R * 0.3), rbox.cy + pyu * (thr + R * 0.3));
    const peak = 0.9 * Math.sin(Math.PI * pr2);
    gr.addColorStop(0, "rgba(125,211,252,0)"); gr.addColorStop(0.5, `rgba(165,243,252,${peak})`); gr.addColorStop(1, "rgba(125,211,252,0)");
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = gr; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.restore();
  }
  ctx.restore();
}

function drawCdMorph(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const size = Math.min(b.w, b.h) * 0.46;
  const k = size / 180;
  const p1 = pn(p, "p1", 85);
  const cornerRatio = Math.min(1, Math.max(0.1, p1 / 100));
  const radius = (size / 2) * cornerRatio;
  const angle = (t * 1.5 * Math.max(0, (p1 - 60) / 40) * pn(p, "spin", 1)) % (Math.PI * 2);
  const drawDisc = (centerY: number, isReflection: boolean) => {
    ctx.save();
    ctx.translate(b.cx, centerY);
    if (isReflection) { ctx.scale(1, -1); ctx.globalAlpha = 0.35; }
    ctx.rotate(angle);
    ctx.beginPath(); ctx.roundRect(-size / 2, -size / 2, size, size, radius); ctx.clip();
    const g = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    g.addColorStop(0, "#ff5e7e"); g.addColorStop(0.5, "#6c5ce7"); g.addColorStop(1, "#00cec9");
    ctx.fillStyle = g; ctx.fillRect(-size / 2, -size / 2, size, size);
    if (cornerRatio > 0.55) { ctx.fillStyle = `rgba(255,255,255,${0.12 * cornerRatio})`; ctx.fillRect(-size / 2, -size / 2, size, size); }
    ctx.restore();
    if (cornerRatio > 0.6) {
      ctx.save();
      ctx.beginPath(); ctx.arc(b.cx, centerY, 20 * cornerRatio * k, 0, 7);
      ctx.globalCompositeOperation = "destination-out"; ctx.fill();
      ctx.restore();
    }
  };
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  ctx.lineWidth = 2.5 * k; ctx.lineCap = "round";
  const barCountC = Math.max(4, Math.round(pn(p, "count", 64)));
  for (let i = 0; i < barCountC; i++) {
    const ang = (i / barCountC) * Math.PI * 2 + t * 0.4;
    const bn = f.bins.length ? (f.bins[i % f.bins.length] ?? 0) : 0;
    const amp = (0.15 + bn) * (6 + 42 * bass) * k;
    const r1 = size * 0.56, r2 = r1 + 6 * k + amp;
    ctx.strokeStyle = `hsla(${200 + i * 2},90%,65%,0.75)`;
    ctx.beginPath();
    ctx.moveTo(b.cx + Math.cos(ang) * r1, b.cy - 45 * k + Math.sin(ang) * r1);
    ctx.lineTo(b.cx + Math.cos(ang) * r2, b.cy - 45 * k + Math.sin(ang) * r2);
    ctx.stroke();
  }
  drawDisc(b.cy - 45 * k, false);
  drawDisc(b.cy + 145 * k, true);
  const fade = ctx.createLinearGradient(0, b.cy + 55 * k, 0, b.cy + 235 * k);
  fade.addColorStop(0, "rgba(0,0,0,0.2)");
  fade.addColorStop(1, "rgba(0,0,0,1)");
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = fade;
  ctx.fillRect(b.cx - 120 * k, b.cy + 55 * k, 240 * k, 180 * k);
  ctx.restore();
}

function drawJewelCase(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const boxW = Math.min(b.w * 0.68, b.h * 0.8);
  const boxH = boxW * (200 / 230);
  const k = boxH / 200;
  const bx = b.cx - boxW / 2, by = b.cy - boxH * 0.66;
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  ctx.lineCap = "round";
  const barCountJ = Math.max(4, Math.round(pn(p, "count", 72)));
  for (let i = 0; i < barCountJ; i++) {
    const ang = (i / barCountJ) * Math.PI * 2;
    const bn = f.bins.length ? (f.bins[i % f.bins.length] ?? 0) : 0;
    const amp = (0.15 + bn) * (6 + 38 * bass) * k;
    ctx.strokeStyle = "rgba(130,220,255,0.75)";
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(b.cx + Math.cos(ang) * 128 * k, by + boxH / 2 + Math.sin(ang) * 115 * k);
    ctx.lineTo(b.cx + Math.cos(ang) * (134 * k + amp), by + boxH / 2 + Math.sin(ang) * (121 * k + amp));
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 1.5 * k;
  ctx.strokeRect(bx, by, boxW, boxH);
  const discX = bx + 24 * k + (boxW - 24 * k) / 2;
  const discY = by + boxH / 2;
  const discR = 86 * k;
  ctx.save();
  ctx.translate(discX, discY);
  ctx.rotate(t * 1.2 * pn(p, "spin", 1));
  ctx.beginPath(); ctx.arc(0, 0, discR, 0, 7); ctx.clip();
  const cg = ctx.createLinearGradient(-discR, -discR, discR, discR);
  cg.addColorStop(0, "#dfe6e9"); cg.addColorStop(0.5, "#74b9ff"); cg.addColorStop(1, "#a29bfe");
  ctx.fillStyle = cg;
  ctx.fillRect(-discR, -discR, discR * 2, discR * 2);
  ctx.restore();
  ctx.beginPath(); ctx.arc(discX, discY, 18 * k, 0, 7);
  ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.fill(); ctx.restore();
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.font = `600 ${10 * k}px monospace`;
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText("BLANK ARCHIVE // STEREO", bx + 32 * k, by + boxH - 12 * k);
}

function drawBarber(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const poleH = b.h * 0.66;
  const poleW = poleH * (64 / 190);
  const k = poleH / 190;
  const px = b.cx - poleW / 2, py = b.cy - poleH * 0.58;
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  for (const side of [-1, 1]) {
    const barCountB = Math.max(4, Math.round(pn(p, "count", 22)));
  for (let i = 0; i < barCountB; i++) {
      const bn = f.bins.length ? (f.bins[i % f.bins.length] ?? 0) : 0;
      const amp = (0.12 + bn) * (bass * 65 + 8) * k;
      const bx2 = b.cx + side * (poleW * 0.82 + i * poleW * 0.11);
      const grad = ctx.createLinearGradient(0, py + poleH / 2 - amp, 0, py + poleH / 2 + amp);
      grad.addColorStop(0, "#ff4757"); grad.addColorStop(0.5, "#ffffff"); grad.addColorStop(1, "#1e90ff");
      ctx.fillStyle = grad;
      ctx.fillRect(bx2, py + poleH / 2 - amp, 4 * k, amp * 2);
    }
  }
  ctx.save();
  ctx.beginPath(); ctx.roundRect(px, py, poleW, poleH, 8 * k); ctx.clip();
  const offset = ((t * 45 * pn(p, "flow", 1)) % 48) * k;
  ctx.lineWidth = 14 * k; ctx.lineCap = "butt";
  for (let y = -60 * k; y < poleH + 80 * k; y += 48 * k) {
    ctx.strokeStyle = "#ff3838";
    ctx.beginPath(); ctx.moveTo(px - 10 * k, py + y + offset); ctx.lineTo(px + poleW + 10 * k, py + y + 28 * k + offset); ctx.stroke();
    ctx.strokeStyle = "#18dcff";
    ctx.beginPath(); ctx.moveTo(px - 10 * k, py + y + 24 * k + offset); ctx.lineTo(px + poleW + 10 * k, py + y + 52 * k + offset); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = "#ced6e0";
  ctx.beginPath();
  ctx.arc(b.cx, py, poleW / 2 + 4 * k, Math.PI, 0);
  ctx.arc(b.cx, py + poleH, poleW / 2 + 4 * k, 0, Math.PI);
  ctx.fill();
}

function drawBlock3d(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  const p1 = pn(p, "depth", 85);
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  const depth = Math.round(14 + (p1 / 100) * 35 + bass * 28);
  const expand = 1 + bass * 0.16;
  const txt = (String(p.text ?? "").trim() || "3D");
  const angRad = (pn(p, "angle", 135) * Math.PI) / 180;
  const rotRad = ((pn(p, "rotZ", 0) + t * pn(p, "spin", 0) * 20) * Math.PI) / 180;
  let fontPx = Math.max(6, b.h * 0.36 * (pn(p, "textSize", 100) / 100));
  const ox = Math.cos(angRad) * fontPx * 0.016;
  const oy = Math.sin(angRad) * fontPx * 0.016;
  ctx.font = `900 ${fontPx}px sans-serif`;
  const twB = ctx.measureText(txt).width;
  const availB = b.w * 0.92;
  if (twB > availB && twB > 0) { fontPx = Math.max(6, fontPx * (availB / twB)); ctx.font = `900 ${fontPx}px sans-serif`; }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.translate(b.cx, b.cy);
  ctx.rotate(rotRad);
  for (let d = depth; d >= 0; d--) {
    const ratio = d / Math.max(1, depth);
    const scale = 1 + (1 - ratio) * (expand - 1);
    ctx.save();
    ctx.translate(-d * ox, d * oy);
    ctx.scale(scale, scale);
    if (d === 0) {
      ctx.fillStyle = "#ffffff";
    } else {
      const r = Math.round(255 - ratio * 45);
      const g = Math.round(120 - ratio * 95);
      const bb = Math.round(50 + ratio * 110);
      ctx.fillStyle = `rgb(${r},${g},${bb})`;
    }
    ctx.fillText(txt, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function drawGalaxy2(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number, seed: string) {
  const k = Math.min(b.w / 1280, b.h / 720);
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  const tilt = 0.35 + (pn(p, "p3", 65) / 100) * 0.55;
  const rnd = rng32(seedFromId(seed));
  const count = Math.max(50, Math.min(2000, Math.round(pn(p, "count", 700))));
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  for (let i = 0; i < count; i++) {
    const theta = rnd() * Math.PI * 2;
    const r = 0.2 + rnd() * 2.5;
    const size = 1 + rnd() * 3.5;
    rnd(); rnd(); // phi/z tüket (aynı üretim sırası)
    const ang = theta + t * 0.35 * pn(p, "spin", 1) + r * 1.4;
    const rad = r * (75 + bass * 18) * k;
    const gx = b.cx + Math.cos(ang) * rad;
    const gy = b.cy + Math.sin(ang) * rad * tilt;
    ctx.fillStyle = i % 3 === 0 ? "rgba(130,200,255,0.85)" : "rgba(210,150,255,0.75)";
    ctx.beginPath(); ctx.arc(gx, gy, size * 0.65 * k, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function drawSunCore(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const k = Math.min(b.w, b.h) / 720;
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  const rBase = (pn(p, "sunSize", 75) + bass * 22) * Math.min(b.w, b.h) * 0.0035;
  const glow = ctx.createRadialGradient(b.cx, b.cy, rBase * 0.4, b.cx, b.cy, rBase * 2.1);
  glow.addColorStop(0, "#fff7d6");
  glow.addColorStop(0.45, "#ff9f1a");
  glow.addColorStop(0.8, "rgba(255,56,56,0.25)");
  glow.addColorStop(1, "rgba(255,56,56,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(b.cx, b.cy, rBase * 2.1, 0, 7); ctx.fill();
  ctx.lineCap = "round";
  const rayCount = Math.max(4, Math.round(pn(p, "count", 64)));
  for (let i = 0; i < rayCount; i++) {
    const a = (i / rayCount) * Math.PI * 2 + t * 0.5 * pn(p, "spin", 1);
    const bn = f.bins.length ? (f.bins[i % f.bins.length] ?? 0) : 0;
    const flare = (0.15 + bn) * (15 + bass * 48) * k;
    ctx.strokeStyle = "rgba(255,190,60,0.8)";
    ctx.lineWidth = 3 * k;
    ctx.beginPath();
    ctx.moveTo(b.cx + Math.cos(a) * rBase, b.cy + Math.sin(a) * rBase);
    ctx.lineTo(b.cx + Math.cos(a) * (rBase + flare), b.cy + Math.sin(a) * (rBase + flare));
    ctx.stroke();
  }
}

function drawTunnel2(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const k = Math.min(b.w / 1280, b.h / 720);
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  for (let ring = 18; ring >= 1; ring--) {
    const z = (ring - ((t * pn(p, "flow", 4)) % 1)) / 18;
    const rad = (1 / (z + 0.12)) * 34 * (1 + bass * 0.18) * k;
    const twist = z * 3.5 + t * pn(p, "spin", 1);
    ctx.strokeStyle = ring % 2 === 0 ? `rgba(56,165,255,${(1 - z) * 0.55})` : `rgba(155,89,255,${(1 - z) * 0.55})`;
    ctx.lineWidth = 14 * (1 - z) * k;
    ctx.beginPath();
    ctx.arc(b.cx + Math.cos(twist) * 14 * z * k, b.cy + Math.sin(twist) * 14 * z * k, rad, 0, 7);
    ctx.stroke();
  }
  const core = ctx.createRadialGradient(b.cx, b.cy, 4 * k, b.cx, b.cy, 95 * k);
  core.addColorStop(0, "rgba(220,245,255,0.95)");
  core.addColorStop(1, "rgba(56,165,255,0)");
  ctx.fillStyle = core;
  ctx.beginPath(); ctx.arc(b.cx, b.cy, 95 * k, 0, 7); ctx.fill();
  const floatY = b.cy + Math.sin(t * 2.5) * 8 * k;
  ctx.fillStyle = "#0b1021";
  ctx.beginPath(); ctx.arc(b.cx, floatY - 14 * k, 9 * k, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.roundRect(b.cx - 11 * k, floatY - 4 * k, 22 * k, 26 * k, 6 * k); ctx.fill();
}

function drawNebula2(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number, seed: string) {
  const bass = (f.bass || 0) * (pn(p, "react", 75) / 75);
  const mid = (f.mid || 0) * (pn(p, "react", 75) / 75);
  const yaw = t * 0.05;
  const pitch = 0.3 + Math.sin(t * 0.11) * 0.15;
  const fov = 50 + (pn(p, "p2", 75) / 100) * 75;
  const focal = (b.h * 0.55) / Math.tan((fov * Math.PI) / 360);
  const count = Math.floor(200 + (pn(p, "p3", 65) / 100) * 400);
  interface NP { theta: number; phi: number; r: number; size: number; phase: number; layer: number }
  const rnd = rng32(seedFromId(seed));
  const parts: NP[] = [];
  for (let i = 0; i < count; i++) {
    parts.push({
      theta: rnd() * Math.PI * 2,
      phi: Math.asin(rnd() * 2 - 1),
      r: 0.2 + rnd() * 2.5,
      size: 1 + rnd() * 3.5,
      phase: rnd() * Math.PI * 2,
      layer: i % 3,
    });
    rnd(); // z tüket
  }
  interface PP { wz: number; sx: number; sy: number; size: number; layer: number }
  const projected: PP[] = [];
  for (const pt of parts) {
    const theta = pt.theta + t * 0.25 * pn(p, "spin", 1) * (pt.layer % 2 === 0 ? 1 : -0.7);
    const dist = 1.6 + pt.r * 0.9 + Math.sin(t + pt.phase) * 0.08 * (1 + bass);
    const cp = Math.cos(pt.phi);
    let wx = dist * cp * Math.cos(theta);
    let wy = dist * Math.sin(pt.phi);
    let wz = dist * cp * Math.sin(theta);
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const tx = wx * cyw - wz * syw;
    const tz = wx * syw + wz * cyw;
    wx = tx; wz = tz;
    const cph = Math.cos(pitch), sph = Math.sin(pitch);
    const ty = wy * cph - wz * sph;
    const tz2 = wy * sph + wz * cph;
    wy = ty; wz = tz2;
    if (wz <= 0.2) continue;
    const sx = b.cx + (wx / wz) * focal;
    const sy = b.cy + (wy / wz) * focal;
    const size = (pt.size / wz) * focal * 0.14 * (1 + bass * 0.25);
    if (sx + size < b.x || sx - size > b.x + b.w || sy + size < b.y || sy - size > b.y + b.h) continue;
    projected.push({ wz, sx, sy, size, layer: pt.layer });
  }
  projected.sort((a, b2) => b2.wz - a.wz);
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  for (const pt of projected) {
    const grad = ctx.createRadialGradient(pt.sx, pt.sy, 0, pt.sx, pt.sy, pt.size);
    if (pt.layer === 0) {
      grad.addColorStop(0, `rgba(115,45,210,${0.22 + bass * 0.12})`);
      grad.addColorStop(1, "rgba(115,45,210,0)");
    } else if (pt.layer === 1) {
      grad.addColorStop(0, `rgba(40,145,255,${0.24 + mid * 0.14})`);
      grad.addColorStop(1, "rgba(40,145,255,0)");
    } else {
      grad.addColorStop(0, "rgba(240,248,255,0.9)");
      grad.addColorStop(1, "rgba(240,248,255,0)");
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pt.sx, pt.sy, pt.layer === 2 ? Math.min(2.5, pt.size * 0.12) : pt.size, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

function drawYt3d(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const s = b.h / 410;
  const bass = Math.min(1.3, (f.bass || 0) * (pn(p, "react", 80) / 100));
  const derinlik = pn(p, "depth", 26);
  const parlama = pn(p, "parlama", 75) / 100;
  const yaw = -0.22 + Math.sin(t * 0.35 * pn(p, "spin", 1)) * 0.45;
  const pitch = 0.14 + Math.sin(t * 0.23 * pn(p, "spin", 1)) * 0.18;
  const olcek = 1 + bass * 0.16;
  const w = 115 * olcek, h = 80 * olcek;
  const rk = 24 * olcek;
  const proj = (x0: number, y0: number, z0: number): [number, number] => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    let x = x0 * cy + z0 * sy;
    let z = -x0 * sy + z0 * cy;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const y = y0 * cp - z * sp;
    const z2 = y0 * sp + z * cp;
    z = z2;
    const persp = 520 / (520 + z);
    return [b.cx + x * persp * s, b.cy + y * persp * s];
  };
  // 1) Arka planda genişleyen kırmızı neon halkalar
  for (let i = 0; i < 4; i++) {
    const faz = (t * 0.8 + i / 4) % 1;
    const gen = 1 + faz * (0.65 + bass * 0.45);
    const alfa = Math.pow(1 - faz, 1.6) * 140 * parlama / 255;
    ctx.strokeStyle = `rgba(255,25,35,${alfa.toFixed(3)})`;
    ctx.lineWidth = 2.5 * s;
    ctx.beginPath();
    ctx.roundRect(b.cx - w * gen * s, b.cy - h * gen * s, w * 2 * gen * s, h * 2 * gen * s, rk * gen * s);
    ctx.stroke();
  }
  // Yuvarlatılmış dikdörtgen köşe noktaları
  const noktalar: [number, number][] = [];
  const adim = 8;
  const koseler: [number, number, number][] = [
    [w - rk, h - rk, 0],
    [-w + rk, h - rk, Math.PI * 0.5],
    [-w + rk, -h + rk, Math.PI],
    [w - rk, -h + rk, Math.PI * 1.5],
  ];
  for (const [kx, ky, basAci] of koseler) {
    for (let si = 0; si <= adim; si++) {
      const a = basAci + (si / adim) * (Math.PI * 0.5);
      noktalar.push([kx + Math.cos(a) * rk, ky + Math.sin(a) * rk]);
    }
  }
  // 2) 3D ekstrüzyon katmanları
  const katman = Math.max(4, Math.round(derinlik));
  for (let kk = katman; kk >= 0; kk--) {
    const oran = kk / katman;
    const z = (oran - 0.5) * (derinlik * 1.6);
    ctx.beginPath();
    noktalar.forEach(([nx, ny], idx) => {
      const [sx, sy] = proj(nx, ny, z);
      if (idx === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    if (kk === 0) ctx.fillStyle = "#FF0012";
    else {
      const koyuluk = Math.round(195 - oran * 105);
      ctx.fillStyle = `rgb(${koyuluk},0,12)`;
    }
    ctx.fill();
  }
  // 3) Ön yüzde ekstrüde beyaz play üçgeni
  const playZArka = -(derinlik * 0.8) - 2;
  const playZOn = playZArka - (8 + bass * 10);
  const ucgen: [number, number][] = [[-22 * olcek, -28 * olcek], [-22 * olcek, 28 * olcek], [32 * olcek, 0]];
  const drawTri = (zz: number, color: string) => {
    ctx.beginPath();
    ucgen.forEach(([ux, uy], idx) => {
      const [sx, sy] = proj(ux, uy, zz);
      if (idx === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  drawTri(playZArka, "#C3C8D2");
  drawTri(playZOn, "#FFFFFF");
}

function drawText3d(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number, rawText?: string) {
  const k = Math.min(b.w / 1280, b.h / 720);
  const react = pn(p, "react", 85) / 100;
  const bass = Math.min(1.35, (f.bass || 0) * react);
  const tiz = Math.min(1, (f.high || 0) * react);
  const depth = pn(p, "depth", 28);
  const parlama = pn(p, "parlama", 80) / 100;
  const yaw = -0.2 + Math.sin(t * 0.3 * pn(p, "spin", 1)) * 0.4 + (pn(p, "rotY", 0) * Math.PI) / 180;
  const pitch = 0.12 + Math.sin(t * 0.21 * pn(p, "spin", 1)) * 0.16 + (pn(p, "rotX", 0) * Math.PI) / 180;
  const proj = (x0: number, y0: number, z0: number): [number, number, number] => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    let x = x0 * cy + z0 * sy;
    let z = -x0 * sy + z0 * cy;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const y = y0 * cp - z * sp;
    const z2 = y0 * sp + z * cp;
    z = z2;
    const persp = 560 / (560 + z);
    return [b.cx + x * persp * k, b.cy + y * persp * k, persp];
  };
  const text = (String(p.text ?? "").trim() || (rawText && rawText.trim() ? rawText : "PULSE VIZ")).toUpperCase();
  const chars = [...text];
  const adet = Math.max(1, chars.length);
  const olcek = (1 + bass * 0.14) * (pn(p, "textSize", 100) / 100);
  const spacingF = pn(p, "letterSpacing", 1);
  const blokW = Math.min(44 + adet * 22, 290 * (0.65 + 0.35 * spacingF)) * olcek * spacingF;
  const blokH = 74 * olcek;
  const rk = 22 * olcek;
  // 1) Yayılan kırmızı neon halkalar
  for (let i = 0; i < 4; i++) {
    const faz = (t * 0.85 + i / 4) % 1;
    const gen = 1 + faz * (0.55 + bass * 0.45);
    const alfa = Math.pow(1 - faz, 1.6) * 145 * parlama / 255;
    ctx.strokeStyle = `rgba(255,25,38,${alfa.toFixed(3)})`;
    ctx.lineWidth = 2.5 * k;
    ctx.beginPath();
    ctx.roundRect(b.cx - blokW * gen * k, b.cy - blokH * gen * k, blokW * 2 * gen * k, blokH * 2 * gen * k, rk * gen * k);
    ctx.stroke();
  }
  // 2) Ekstrüde kırmızı plaka
  const noktalar: [number, number][] = [];
  const adim = 8;
  const koseler: [number, number, number][] = [
    [blokW - rk, blokH - rk, 0],
    [-blokW + rk, blokH - rk, Math.PI * 0.5],
    [-blokW + rk, -blokH + rk, Math.PI],
    [blokW - rk, -blokH + rk, Math.PI * 1.5],
  ];
  for (const [kx, ky, basAci] of koseler) {
    for (let si = 0; si <= adim; si++) {
      const a = basAci + (si / adim) * (Math.PI * 0.5);
      noktalar.push([kx + Math.cos(a) * rk, ky + Math.sin(a) * rk]);
    }
  }
  const katman = Math.max(4, Math.round(depth));
  for (let kk = katman; kk >= 0; kk--) {
    const oran = kk / katman;
    const z = (oran - 0.5) * (depth * 1.5);
    ctx.beginPath();
    noktalar.forEach(([nx, ny], idx) => {
      const [sx, sy] = proj(nx, ny, z);
      if (idx === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    if (kk === 0) ctx.fillStyle = "#FF0014";
    else {
      const koyuluk = Math.round(190 - oran * 105);
      ctx.fillStyle = `rgb(${koyuluk},0,14)`;
    }
    ctx.fill();
  }
  // 3) Kabaran beyaz harfler
  const harfAraligi = Math.min((blokW * 1.72) / adet, 48 * olcek) * spacingF;
  const baslangicX = -((adet - 1) * harfAraligi) * 0.5;
  const tabanZ = -(depth * 0.75) - 3;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  chars.forEach((ch, idx) => {
    if (ch === " ") return;
    const hx = baslangicX + idx * harfAraligi;
    const dalga = Math.sin(t * 6.5 + idx * 0.7) * 0.5 + 0.5;
    const kabarma = 6 + (bass * 0.65 + dalga * tiz * 0.55) * 18;
    const ekstr = 8;
    for (let e = ekstr; e >= 0; e--) {
      const eo = e / ekstr;
      const z = tabanZ - (1 - eo) * kabarma;
      const [posx, posy, persp] = proj(hx, 0, z);
      const fontBoyut = Math.max(16, Math.min(96, 46 * olcek * persp * (1 + (1 - eo) * 0.06))) * k;
      if (e === 0) ctx.fillStyle = "#FFFFFF";
      else {
        const gri = Math.round(210 - eo * 80);
        ctx.fillStyle = `rgb(${gri},${gri},${gri + 12})`;
      }
      ctx.font = `${fontBoyut}px sans-serif`;
      ctx.fillText(ch, posx, posy);
    }
  });
}

function drawSquircle(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const react = pn(p, "react", 85) / 100;
  const bass = Math.min(1.3, (f.bass || 0) * react);
  const mid = Math.min(1, (f.mid || 0) * react);
  const tiz = Math.min(1, (f.high || 0) * react);
  const zaman = t * (0.4 + (pn(p, "flow", 55) / 100) * 1.4);
  const kalinlik0 = pn(p, "thick", 22);
  const parlama = pn(p, "parlama", 80) / 100;
  const S = Math.min(b.w, b.h) / 360;
  const size = 360 * S;
  const x0 = b.cx - size / 2, y0 = b.cy - size / 2;
  const merkezY = b.cy + 12 * S;
  const dikeyOlcek = 108 * S;
  const waveH = (u: number): number => {
    const g1 = Math.exp(-Math.pow((u - 0.31) / 0.075, 2));
    const gv = -Math.exp(-Math.pow((u - 0.5) / 0.078, 2));
    const g2 = Math.exp(-Math.pow((u - 0.7) / 0.082, 2));
    const trem = Math.sin(u * 14 - zaman * 5) * 0.08 * tiz;
    const pencere = Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.45);
    return g1 * (1 + bass * 0.42) + gv * (1.05 + bass * 0.38) + g2 * (0.72 + mid * 0.45) + trem * pencere;
  };
  const waveColor = (u: number, alpha: number): string => {
    let r = 0, g = 0, bl = 0;
    if (u < 0.33) { const kk = u / 0.33; r = 42 + (88 - 42) * kk; g = 225 + (145 - 225) * kk; bl = 205 + (255 - 205) * kk; }
    else if (u < 0.68) { const kk = (u - 0.33) / 0.35; r = 88 + (178 - 88) * kk; g = 145 + (102 - 145) * kk; bl = 255 + (250 - 255) * kk; }
    else { const kk = Math.min(1, (u - 0.68) / 0.32); r = 178 + (252 - 178) * kk; g = 102 + (118 - 102) * kk; bl = 250 + (155 - 250) * kk; }
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(bl)},${alpha})`;
  };
  const N = 140;
  const ana: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    ana.push([x0 + u * size, merkezY - waveH(u) * dikeyOlcek]);
  }
  const kal = kalinlik0 * S;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 82 * S); ctx.clip();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  // alt gölge
  ctx.strokeStyle = "rgba(6,9,16,0.61)";
  ctx.lineWidth = kal * 1.15;
  ctx.beginPath();
  ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py + 14 * S); else ctx.lineTo(px, py + 14 * S); });
  ctx.stroke();
  // glow
  const glowGuc = parlama * (0.7 + bass * 0.45);
  ctx.lineWidth = kal * 2.1;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    ctx.strokeStyle = waveColor(u, Math.min(130, 55 * glowGuc) / 255);
    ctx.beginPath();
    ctx.moveTo(ana[i][0], ana[i][1]);
    ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
    ctx.stroke();
  }
  // ana tüp
  ctx.lineWidth = kal;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    ctx.strokeStyle = waveColor(u, 1);
    ctx.beginPath();
    ctx.moveTo(ana[i][0], ana[i][1]);
    ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
    ctx.stroke();
  }
  // üst parlama şeridi
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = Math.max(2, kal * 0.24);
  ctx.beginPath();
  ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py - kal * 0.22); else ctx.lineTo(px, py - kal * 0.22); });
  ctx.stroke();
  // kayan enerji nabzı
  const nabizU = (zaman * 0.55) % 1;
  ctx.beginPath();
  ctx.arc(x0 + nabizU * size, merkezY - waveH(nabizU) * dikeyOlcek, kal * 0.55, 0, 7);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 82 * S);
  ctx.strokeStyle = "rgba(255,255,255,0.11)";
  ctx.lineWidth = 2 * S;
  ctx.stroke();
}

function drawLogoWave(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number, rawText?: string) {
  const react = pn(p, "react", 85) / 100;
  const bass = Math.min(1.3, (f.bass || 0) * react);
  const mid = Math.min(1, (f.mid || 0) * react);
  const tiz = Math.min(1, (f.high || 0) * react);
  const zaman = t * (0.4 + (pn(p, "flow", 55) / 100) * 1.4);
  const kalinlik0 = pn(p, "thick", 22);
  const parlama = pn(p, "parlama", 80) / 100;
  const S = Math.min(b.w, b.h) / 360;
  const size = 330 * S;
  const x0 = b.cx - size / 2;
  const tileCy = b.cy - size * 0.14;
  const y0 = tileCy - size / 2;
  const merkezY = tileCy + 10 * S;
  const dikeyOlcek = 98 * S;
  const waveH = (u: number): number => {
    const g1 = Math.exp(-Math.pow((u - 0.31) / 0.075, 2));
    const gv = -Math.exp(-Math.pow((u - 0.5) / 0.078, 2));
    const g2 = Math.exp(-Math.pow((u - 0.7) / 0.082, 2));
    const trem = Math.sin(u * 14 - zaman * 5) * 0.08 * tiz;
    const pencere = Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.45);
    return g1 * (1 + bass * 0.42) + gv * (1.05 + bass * 0.38) + g2 * (0.72 + mid * 0.45) + trem * pencere;
  };
  const waveColor = (u: number, alpha: number): string => {
    let r = 0, g = 0, bl = 0;
    if (u < 0.33) { const kk = u / 0.33; r = 42 + (88 - 42) * kk; g = 225 + (145 - 225) * kk; bl = 205 + (255 - 205) * kk; }
    else if (u < 0.68) { const kk = (u - 0.33) / 0.35; r = 88 + (178 - 88) * kk; g = 145 + (102 - 145) * kk; bl = 255 + (250 - 255) * kk; }
    else { const kk = Math.min(1, (u - 0.68) / 0.32); r = 178 + (252 - 178) * kk; g = 102 + (118 - 102) * kk; bl = 250 + (155 - 250) * kk; }
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(bl)},${alpha})`;
  };
  const N = 140;
  const ana: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    ana.push([x0 + u * size, merkezY - waveH(u) * dikeyOlcek]);
  }
  const kal = kalinlik0 * S;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 76 * S); ctx.clip();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(6,9,16,0.61)";
  ctx.lineWidth = kal * 1.15;
  ctx.beginPath();
  ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py + 13 * S); else ctx.lineTo(px, py + 13 * S); });
  ctx.stroke();
  const glowGuc = parlama * (0.7 + bass * 0.45);
  ctx.lineWidth = kal * 2.1;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    ctx.strokeStyle = waveColor(u, Math.min(130, 55 * glowGuc) / 255);
    ctx.beginPath();
    ctx.moveTo(ana[i][0], ana[i][1]);
    ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
    ctx.stroke();
  }
  ctx.lineWidth = kal;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    ctx.strokeStyle = waveColor(u, 1);
    ctx.beginPath();
    ctx.moveTo(ana[i][0], ana[i][1]);
    ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = Math.max(2, kal * 0.24);
  ctx.beginPath();
  ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py - kal * 0.22); else ctx.lineTo(px, py - kal * 0.22); });
  ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 76 * S);
  ctx.strokeStyle = "rgba(255,255,255,0.11)";
  ctx.lineWidth = 2 * S;
  ctx.stroke();
  // Marka tipografisi (katman adı)
  const yazi = rawText && rawText.trim() ? rawText.trim() : "PulseViz";
  const fontPx = (44 + bass * 2.5) * S;
  const ty = y0 + size + 18 * S + 28 * S;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${fontPx}px Arial, Helvetica, sans-serif`;
  ctx.fillStyle = `rgba(130,120,255,${Math.min(1, (75 * glowGuc) / 255)})`;
  ctx.fillText(yazi, b.cx, ty);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(yazi, b.cx, ty);
  ctx.restore();
}

function drawWave5(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame, t: number) {
  const reactF = pn(p, "react", 88) / 100;
  const bass = Math.min(1.3, (f.bass || 0) * reactF);
  const mid = Math.min(1, (f.mid || 0) * reactF);
  const tiz = Math.min(1, (f.high || 0) * reactF);
  const zaman = t * (0.4 + (pn(p, "flow", 60) / 100) * 1.5);
  const kal0 = pn(p, "thick", 20);
  const parlama = pn(p, "parlama", 85) / 100;
  const waveH = (u: number): number => {
    const p1 = 0.24 * Math.exp(-Math.pow((u - 0.18) / 0.055, 2)) * (1 + tiz * 0.55);
    const v1 = -0.26 * Math.exp(-Math.pow((u - 0.29) / 0.052, 2)) * (1 + mid * 0.45);
    const p2 = 0.88 * Math.exp(-Math.pow((u - 0.43) / 0.062, 2)) * (1 + bass * 0.45);
    const v2 = -0.94 * Math.exp(-Math.pow((u - 0.57) / 0.062, 2)) * (1 + bass * 0.42);
    const p3 = 0.56 * Math.exp(-Math.pow((u - 0.71) / 0.058, 2)) * (1 + mid * 0.5);
    const v3 = -0.22 * Math.exp(-Math.pow((u - 0.83) / 0.055, 2)) * (1 + tiz * 0.5);
    const trem = Math.sin(u * 18 - zaman * 6.5) * 0.055 * tiz;
    const pencere = Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.35);
    return p1 + v1 + p2 + v2 + p3 + v3 + trem * pencere;
  };
  const waveColor = (u: number, alpha: number): string => {
    let r = 0, g = 0, bl = 0;
    if (u < 0.3) { const kk = u / 0.3; r = 36 + (74 - 36) * kk; g = 230 + (155 - 230) * kk; bl = 212 + (255 - 212) * kk; }
    else if (u < 0.65) { const kk = (u - 0.3) / 0.35; r = 74 + (172 - 74) * kk; g = 155 + (96 - 155) * kk; bl = 255 + (252 - 255) * kk; }
    else { const kk = Math.min(1, (u - 0.65) / 0.35); r = 172 + (255 - 172) * kk; g = 96 + (108 - 96) * kk; bl = 252 + (148 - 252) * kk; }
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(bl)},${alpha})`;
  };
  const camDalga = (rx: number, rw: number, merkezY: number, dikey: number, yon: number, opak: number, shadow: boolean, S: number) => {
    const N = 160;
    const ana: [number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      ana.push([rx + u * rw, merkezY - waveH(u) * dikey * yon]);
    }
    const kal = kal0 * S;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (shadow) {
      ctx.strokeStyle = `rgba(5,8,15,${(150 * opak) / 255})`;
      ctx.lineWidth = kal * 1.15;
      ctx.beginPath();
      ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py + 12 * S * yon); else ctx.lineTo(px, py + 12 * S * yon); });
      ctx.stroke();
    }
    const glow = parlama * (0.75 + bass * 0.45) * opak;
    ctx.lineWidth = kal * 2.1;
    for (let i = 0; i < N; i++) {
      ctx.strokeStyle = waveColor(i / N, Math.min(135, 55 * glow) / 255);
      ctx.beginPath();
      ctx.moveTo(ana[i][0], ana[i][1]);
      ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
      ctx.stroke();
    }
    ctx.lineWidth = kal;
    for (let i = 0; i < N; i++) {
      ctx.strokeStyle = waveColor(i / N, opak);
      ctx.beginPath();
      ctx.moveTo(ana[i][0], ana[i][1]);
      ctx.lineTo(ana[i + 1][0], ana[i + 1][1]);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(255,255,255,${(175 * opak) / 255})`;
    ctx.lineWidth = Math.max(2 * S, kal * 0.24);
    ctx.beginPath();
    ana.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py - kal * 0.22 * yon); else ctx.lineTo(px, py - kal * 0.22 * yon); });
    ctx.stroke();
  };
  const mode = String(p.mode ?? "icon");
  ctx.save();
  if (mode === "icon") {
    const size = Math.min(b.w, b.h);
    const S = size / 370;
    const x0 = b.cx - size / 2;
    camDalga(x0, size, b.cy, 118 * S, 1, 1, true, S);
    ctx.restore();
    return;
  }
  const S2 = Math.min(b.w / 660, b.h / 390);
  const rw = 660 * S2;
  const x0 = b.cx - rw / 2;
  if (mode === "mirror") {
    camDalga(x0, rw, b.cy - 36 * S2, 108 * S2, 1, 1, true, S2);
    camDalga(x0, rw, b.cy + 52 * S2, 108 * S2, -0.55, 0.34, false, S2);
  } else {
    camDalga(x0, rw, b.cy, 130 * S2, 1, 1, true, S2);
  }
  ctx.restore();
}

function drawRing(ctx: CanvasRenderingContext2D, b: WmvBox, p: WmvParams, f: WmvFrame) {
  const colors = pc(p);
  const wave = f.scope && f.scope.length ? f.scope : [];
  const maxR = Math.min(b.w, b.h) / 2;
  const baseR = Math.min(maxR * 0.78, Math.min(b.w, b.h) * pn(p, "radius", 0.3));
  const ampMax = Math.max(0, maxR - baseR);
  const amp = Math.min(ampMax, Math.min(b.w, b.h) * 0.16 * pn(p, "amplitude", 0.75) * 2);
  ctx.save();
  ctx.shadowColor = colors[0];
  ctx.shadowBlur = Math.min(32, 22 * (pn(p, "glow", 0.7) * pn(p, "glowSize", 16) / 16));
  ctx.lineWidth = Math.max(1.5, 2.6 * pn(p, "thickness", 1));
  ctx.strokeStyle = colors[0];
  ctx.beginPath();
  const steps = 360;
  for (let i = 0; i <= steps; i++) {
    const idx = wave.length ? Math.floor((i / steps) * (wave.length - 1)) : 0;
    const v = wave.length ? Math.abs(wave[idx]) : 0.3;
    const a = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const r = baseR + v * amp;
    const x = b.cx + Math.cos(a) * r, y = b.cy + Math.sin(a) * r;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawVisualizer(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number, st: DrawCtxState, W: number, H: number) {
  const p = clip.params;
  switch (clip.type) {
    case "bars": drawBars(ctx, b, p, f); return;
    case "mirrorBars": drawMirrorBars(ctx, b, p, f); return;
    case "dots": drawDots(ctx, b, p, f); return;
    case "circleBars": drawCircleBars(ctx, b, p, f); return;
    case "line": drawLine(ctx, b, p, f, t); return;
    case "circleLine": drawCircleLine(ctx, b, p, f, t); return;
    case "orb": {
      const it = clip._item;
      const img = it ? st.images.get(it.id) ?? null : null;
      const rot = (clip.rotation || 0);
      drawOrb(ctx, b, p, f, t, img as CanvasImageSource | null, rot);
      return;
    }
    case "skyline": drawSkyline(ctx, b, p, f); return;
    case "neonWave": drawNeonWave(ctx, b, p, f, t); return;
    case "waveform": drawWaveformViz(ctx, b, p, f); return;
    case "scope": drawScopeViz2(ctx, b, p, f, t); return;
    case "sphere": drawSphere(ctx, b, p, f, t); return;
    case "terrain": drawTerrain(ctx, b, p, f, t); return;
    case "tunnel": drawTunnel(ctx, b, p, f, t); return;
    case "particles": drawParticles3d(ctx, b, p, f, t); return;
    case "drive": drawDrive(ctx, b, p, f, t); return;
    case "timecode": drawTimecodeViz2(ctx, b, p, t, clip.start, clip.duration, st.songDur); return;
    case "cdMorph": drawCdMorph(ctx, b, p, f, t); return;
    case "jewelCase": drawJewelCase(ctx, b, p, f, t); return;
    case "barber": drawBarber(ctx, b, p, f, t); return;
    case "block3d": drawBlock3d(ctx, b, p, f, t); return;
    case "galaxy2": drawGalaxy2(ctx, b, p, f, t, clip.id); return;
    case "sunCore": drawSunCore(ctx, b, p, f, t); return;
    case "tunnel2": drawTunnel2(ctx, b, p, f, t); return;
    case "nebula2": drawNebula2(ctx, b, p, f, t, clip.id); return;
    case "yt3d": drawYt3d(ctx, b, p, f, t); return;
    case "logoWave": drawLogoWave(ctx, b, p, f, t, clip._item?.name); return;
    case "wave5": drawWave5(ctx, b, p, f, t); return;
    case "text3d": drawText3d(ctx, b, p, f, t, clip._item?.name); return;
    case "squircle": drawSquircle(ctx, b, p, f, t); return;
    case "ring": drawRing(ctx, b, p, f); return;
    default: {
      // Eski Rust-portu stiller (nebula360/galaxy/tunel vb.) tam canvas üretir:
      // deseni kutu boyutuna oturt (canvas ölçeğinde üretip kırpmak deseni dev gösterir)
      const srcItem = clip._item;
      if (srcItem && srcItem.type === "spectrum") {
        const feats = { levels: f.bins, bass: f.bass, low: f.bass, mid: f.mid, high: f.high, level: f.loud, beat: f.beat, hits: f.hit, progress: f.progress, waveform: f.scope };
        ctx.save();
        ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
        ctx.translate(b.x, b.y);
        const fitted = { ...srcItem, x: 0.5, y: 0.5, scale: 1 } as unknown as import("./types").SpectrumItem;
        drawExtraVisualizer(ctx, fitted, Math.max(2, b.w), Math.max(2, b.h), feats, t, pc(p));
        ctx.restore();
        return;
      }
      drawBars(ctx, b, p, f); return;
    }
  }
}

function drawElement(ctx: CanvasRenderingContext2D, b: WmvBox, clip: WmvClip, f: WmvFrame, t: number, st: DrawCtxState) {
  const it = clip._item;
  switch (clip.type) {
    case "text": drawTextEl(ctx, b, clip.params, f); return;
    case "shape": drawShapeEl(ctx, b, clip.params, f); return;
    case "logo": drawLogoEl(ctx, b, clip.params, f); return;
    case "youtube": drawYoutubeEl(ctx, b, clip, f, t); return;
    case "subscribe": drawSubscribeEl(ctx, b, clip, f, t); return;
    case "bell": drawBellEl(ctx, b, clip, f, t); return;
    case "like": drawLikeEl(ctx, b, clip, f, t); return;
    case "confetti": drawConfettiEl(ctx, b, clip, f, t); return;
    case "image": {
      const img = it ? st.images.get(it.id) ?? null : null;
      drawImageEl(ctx, b, clip.params, f, img as CanvasImageSource | null, true, clip.rotation || 0);
      return;
    }
    case "video": {
      const vid = it ? st.videos.get(it.id) ?? null : null;
      const ready = vid && vid.readyState >= 2 ? vid : null;
      drawImageEl(ctx, b, clip.params, f, ready as unknown as CanvasImageSource | null, false, clip.rotation || 0);
      return;
    }
    default: drawTextEl(ctx, b, clip.params, f); return;
  }
}

function fxMaskBlur(type: string, params: Record<string, number | string>): number {
  switch (type) {
    case "gaussianBlur": case "bokehBlur": return Number(params.radius ?? 0) || 0;
    case "bloom": return 12;
    case "pixelate": return Number(params.pixelSize ?? 4) || 4;
    case "boxBlur": return Number(params.radius ?? 6) || 6;
    case "motionBlur": case "zoomBlur": return Number(params.amount ?? 6) || 6;
    default: return 2.5;
  }
}

export function drawSceneWmv(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  scenes: Scene[],
  bg: { colors: string[]; direction?: string } | null,
  features: AudioFeatures,
  time: number,
  songDur: number,
  images: Map<string, HTMLImageElement>,
  videos: Map<string, HTMLVideoElement>,
  bpm: number,
): void {
  const frame = toWmvFrame(features, bpm);
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  drawBackgroundW(ctx, W, H, bg);
  const dur = songDur > 0 ? songDur : Math.max(time, 30);
  // Geçişler sahne bağımsız kurulur: çıkış klibinden giriş klibine teslim.
  // Partner = bitişi girişe en yakın (≤0.6sn taşma / süre kadar boşluk) kliplerden biri;
  // partner yoksa yalnız giriş animasyonu (solo) uygulanır.
  const _trsAll: TrWindow[] = [];
  {
    const allItems = scenes.flatMap((s) => s.items);
    for (const it of allItems) {
      const tr = (it as Item).transitionIn;
      if (!tr || !(it.len ?? 0)) continue;
      const inP = it.inPoint ?? 0;
      const trDur = clamp(tr.dur || 0.8, 0.1, 5);
      let best: Item | null = null;
      let bestEnd = -Infinity;
      for (const cand of allItems) {
        if (cand.id === it.id || !(cand.len ?? 0)) continue;
        const end = (cand.inPoint ?? 0) + (cand.len as number);
        if (end <= inP + 0.6 && end >= inP - Math.max(2, trDur) && end > bestEnd) { best = cand; bestEnd = end; }
      }
      if (best) {
        const B = bestEnd >= inP - 0.6 ? (bestEnd + inP) / 2 : inP;
        const w0 = B - trDur / 2;
        _trsAll.push({ tr: { type: tr.type, dur: tr.dur, dir: tr.dir }, fromId: best.id, toId: it.id, B, dur: trDur, w0, w1: w0 + trDur });
      } else {
        _trsAll.push({ tr: { type: tr.type, dur: tr.dur, dir: tr.dir }, fromId: it.id, toId: it.id, B: inP, dur: trDur, w0: inP, w1: inP + trDur, solo: true });
      }
    }
  }
  const trModsAll = computeTrMods(_trsAll, time);
  for (const scene of scenes) {
    if (!scene.visible) continue;
    const clips: WmvClip[] = scene.items.map((it) => toWmvClip(it, scene.id, dur, W, H));
    const byId = new Map(clips.map((c) => [c.id, c]));
    const _trs = _trsAll;
    const trModsMap = trModsAll;
    const _inTr = (c: WmvClip) => _trs.some((x) => (x.fromId === c.id || x.toId === c.id) && time >= x.w0 && time <= x.w1);
    const active = clips.filter((c) => c.visible !== false && ((time >= c.start && time < c.start + c.duration) || _inTr(c)));
    const activeIds = new Set(active.map((c) => c.id));
    const _rel = new Map<string, { pid: string; role: "from" | "to" }>();
    for (const x of _trs) {
      if (time >= x.w0 && time <= x.w1) { _rel.set(x.fromId, { pid: x.toId, role: "from" }); _rel.set(x.toId, { pid: x.fromId, role: "to" }); }
    }
    const ordered: WmvClip[] = [];
    const emitted = new Set<string>();
    for (const c of active) {
      if (emitted.has(c.id)) continue;
      const rel = _rel.get(c.id);
      if (rel) {
        const other = byId.get(rel.pid);
        const pair = rel.role === "from" ? [c, other] : [other, c];
        for (const pc2 of pair) {
          if (pc2 && activeIds.has(pc2.id) && !emitted.has(pc2.id)) { ordered.push(pc2); emitted.add(pc2.id); }
        }
      } else { ordered.push(c); emitted.add(c.id); }
    }
    // Hedefli + tam kare efektler
    const targeted = new Map<string, WmvFx[]>();
    const fullFrame: SceneEffect[] = [];
    for (const fx of scene.effects ?? []) {
      if (!fx.visible) continue;
      const tgtIds = fx.applyTo && fx.applyTo.length ? fx.applyTo : [];
      if (tgtIds.length) {
        for (const tid of tgtIds) {
          const tgt = byId.get(tid);
          if (tgt && tgt.visible !== false && ((time >= tgt.start && time < tgt.start + tgt.duration) || _inTr(tgt))) {
            if (!targeted.has(tgt.id)) targeted.set(tgt.id, []);
            targeted.get(tgt.id)!.push(fxToRef(fx));
          }
        }
      } else fullFrame.push(fx);
    }
    const st: DrawCtxState = { mmAlpha: new Map(), trMods: trModsMap, images, videos, songDur: dur };
    const sceneOpacity = scene.opacity;
    ctx.save();
    ctx.globalAlpha = clamp(sceneOpacity, 0, 1);
    for (const clip of ordered) {
      // Medya Look sentetik efektleri (Glow/Liquid/RGB/Blur) — eski hatla aynı
      const synthFx: WmvFx[] = [];
      const itAny = clip._item;
      if (itAny && (itAny.type === "image" || itAny.type === "video")) {
        const lookVal = (slug: string, field: number, binding?: ReactorBinding) => {
          const prx = itAny.paramRx?.[slug];
          if (prx && prx.enabled !== false) return clamp(evalBindingAudio(prx, features, field), 0, 2);
          const v = binding ? evalReactor(binding, features) : null;
          return clamp(v !== null ? v : field, 0, 2);
        };
        const g = lookVal("glow", itAny.glowFx ?? 0, itAny.lookReacts?.glow);
        if (g > 0.01) synthFx.push({ id: "look-glow", type: "bloom", params: { strength: g } });
        const lq = lookVal("liquid-warp", itAny.liquidWarp ?? 0, itAny.lookReacts?.liquid);
        if (lq > 0.01) synthFx.push({ id: "look-liquid", type: "liquidWarp", params: { amount: lq } });
        const rgb = lookVal("rgb-split", itAny.rgbSplit ?? 0, itAny.lookReacts?.rgb);
        if (rgb > 0.01) synthFx.push({ id: "look-rgb", type: "rgbShift", params: { amount: rgb * 16 } });
        const bl = lookVal("blur", itAny.blurFx ?? 0, itAny.lookReacts?.blur);
        if (bl > 0.01) synthFx.push({ id: "look-blur", type: "gaussianBlur", params: { radius: bl * 18 } });
      }
      const effs: WmvFx[] = [...clip.fx, ...synthFx, ...(targeted.get(clip.id) ?? [])];
      const clipMods = rxModsOf(clip.reactions, frame, time);
      // Eski tip opacity reaktörü (mutlak): composite çarpanına çevir
      const lrOp = clip._item?.reactors?.opacity;
      if (lrOp) {
        const vAbs = evalBindingAbs(lrOp, frame);
        clipMods.opacity *= clamp(vAbs / Math.max(0.01, clip._item!.opacity || 1), 0, 3);
      }
      const _trm = trModsMap.get(clip.id);
      const trA = _trm && _trm.alpha != null ? _trm.alpha : 1;
      const scratch = ensureScratch("layer", W, H);
      const lctx = scratch.getContext("2d");
      if (!lctx) continue;
      lctx.clearRect(0, 0, W, H);
      drawClipLayer(lctx, clip, W, H, frame, time, st);
      const mA = st.mmAlpha.get(clip.id) ?? 1;
      if (effs.length) {
        const maskC = ensureScratch("mask", W, H);
        const mctx = maskC.getContext("2d");
        if (mctx) { mctx.clearRect(0, 0, W, H); mctx.drawImage(scratch, 0, 0); }
        const tbox = clipBox(clip.frame, W, H);
        lctx.save(); lctx.beginPath(); lctx.rect(tbox.x, tbox.y, tbox.w, tbox.h); lctx.clip();
        for (const fx of effs) {
          let fp: Record<string, number | string> = { ...fx.params };
          // Efekt ayar bazlı reaksiyonlar (⚡)
          if (fx.paramRx) {
            for (const [slug, b] of Object.entries(fx.paramRx)) {
              if (!b || b.enabled === false) continue;
              const key = slugToParamKey(slug, "fx");
              if (!key) continue;
              const base = typeof fp[key] === "number" ? (fp[key] as number) : 0.6;
              fp[key] = evalBindingWmv(b, frame, base);
            }
          }
          let tFx = time;
          let scale = 1;
          if (clipMods.fxScale != null) scale *= clipMods.fxScale;
          if (fx.audioDriven) {
            tFx = fxAudioTime(fx.id || fx.type, time, frame);
            scale *= fxAudioGate(frame);
          }
          if (scale !== 1) {
            const ours = REF_FX_TO_OURS[fx.type] ?? fx.type;
            const pk = FX_PRIMARY[ours];
            if (pk) {
              const base = typeof fp[pk] === "number" ? (fp[pk] as number) : 0.6;
              fp = { ...fp, [pk]: clamp(base * scale, 0, 10) };
            }
          }
          const legacy: SceneEffect = { ...refFxToLegacy({ ...fx, params: fp }), visible: true };
          if (scale !== 1 && !FX_PRIMARY[REF_FX_TO_OURS[fx.type] ?? fx.type]) legacy.intensity = clamp(legacy.intensity * scale, 0, 1);
          if (typeof fp.opacity === "number") legacy.opacity = clamp(fp.opacity, 0, 1);
          // Giriş/çıkış animasyonu (Anim sekmesi): efekt zarfı
          {
            const fxStart = fx.inPoint != null ? fx.inPoint : clip.start;
            const fxLen = (fx.len != null && fx.len > 0) ? fx.len : Math.max(0.2, clip.start + clip.duration - fxStart);
            const env = fxMotionEnvelope(fx.motions, time, fxStart, fxLen);
            if (env <= 0) continue;
            if (env < 1) {
              legacy.opacity = (legacy.opacity ?? 1) * env;
              const pk2 = FX_PRIMARY[legacy.type];
              const curParams = { ...(legacy.params ?? {}) };
              if (pk2 && typeof curParams[pk2] === "number") curParams[pk2] = (curParams[pk2] as number) * env;
              legacy.params = curParams;
              legacy.intensity = clamp(legacy.intensity * env, 0, 1);
            }
          }
          try { applyEffects(lctx, [legacy], W, H, tFx, features); } catch { /* tek efekt hatası atla */ }
        }
        lctx.restore();
        const mb = Math.max(2, ...effs.map((fx) => fxMaskBlur(REF_FX_TO_OURS[fx.type] ?? fx.type === "blur" ? "gaussianBlur" : fx.type, fx.params)));
        if (mctx) {
          lctx.save(); lctx.globalCompositeOperation = "destination-in";
          try { lctx.filter = `blur(${mb}px)`; } catch { /* yok say */ }
          lctx.drawImage(maskC, 0, 0);
          lctx.filter = "none";
          lctx.restore();
        }
      }
      const hasBlendRx = clipMods.blendV != null && clip.blendMode && clip.blendMode !== "source-over";
      const gsz = typeof clip.params.glowSize === "number" ? clip.params.glowSize : 0;
      if (gsz > 0) {
        ctx.save();
        ctx.globalAlpha = clamp((typeof clip.params.glow === "number" ? clip.params.glow : 1), 0, 2) * 0.45 * trA * mA;
        ctx.filter = `blur(${gsz}px)`;
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(scratch, 0, 0);
        ctx.filter = "none";
        ctx.restore();
      }
      ctx.save();
      if (hasBlendRx) ctx.globalAlpha = (1 - clamp(clipMods.blendV!, 0, 1)) * clipMods.opacity * trA * mA;
      else {
        if (clip.blendMode && clip.blendMode !== "source-over") ctx.globalCompositeOperation = clip.blendMode as GlobalCompositeOperation;
        ctx.globalAlpha = clipMods.opacity * trA * mA;
      }
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();
      if (hasBlendRx) {
        ctx.save();
        ctx.globalCompositeOperation = clip.blendMode as GlobalCompositeOperation;
        ctx.globalAlpha = clamp(clipMods.blendV!, 0, 1) * clipMods.opacity * trA * mA;
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
      }
    }
    // Tam kare efektler
    for (const fx of fullFrame) {
      const refFx = fxToRef(fx);
      let tFx = time;
      if (fx.autoSync) tFx = fxAudioTime(fx.id || fx.type, time, frame);
      let legacy = refFxToLegacy(refFx);
      let boltOpacity: number | undefined;
      if (refFx.paramRx) {
        const fp2: Record<string, number | string> = { ...(legacy.params ?? {}) };
        for (const [slug, b] of Object.entries(refFx.paramRx)) {
          if (!b || b.enabled === false) continue;
          const key = slugToParamKey(slug, "fx");
          if (!key) continue;
          const base = typeof fp2[key] === "number" ? (fp2[key] as number) : 0.6;
          fp2[key] = evalBindingWmv(b, frame, base);
          if (key === "opacity" && typeof fp2.opacity === "number") boltOpacity = fp2.opacity;
        }
        legacy = { ...legacy, params: fp2 };
      }
      if (fx.autoSync) {
        const pk = FX_PRIMARY[legacy.type];
        if (pk) {
          const cur = typeof legacy.params?.[pk] === "number" ? (legacy.params[pk] as number) : legacy.intensity;
          legacy = { ...legacy, params: { ...(legacy.params ?? {}), [pk]: clamp(cur * fxAudioGate(frame), 0, 10) }, intensity: clamp(cur * fxAudioGate(frame), 0, 1) };
        } else {
          legacy = { ...legacy, intensity: clamp(legacy.intensity * fxAudioGate(frame), 0, 1) };
        }
      }
      const _fxStart = fx.inPoint ?? 0;
      const _fxLen = (fx.len != null && fx.len > 0) ? fx.len : Math.max(0.2, dur - _fxStart);
      const _fxEnv = fxMotionEnvelope(fx.motions, time, _fxStart, _fxLen);
      if (_fxEnv <= 0) continue;
      try { applyEffects(ctx, [{ ...legacy, opacity: (boltOpacity ?? fx.opacity ?? 1) * _fxEnv, blendMode: fx.blendMode, inPoint: fx.inPoint, len: fx.len, enterFade: fx.enterFade }], W, H, tFx, features); } catch { /* atla */ }
    }
    ctx.restore();
  }
  ctx.restore();
}
