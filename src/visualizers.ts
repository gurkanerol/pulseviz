/**
 * Rust egui visualizer portları (Downloads *_rs.txt dosyalarından):
 * LCG tohumlu partikül sistemleri, yaw/pitch kamera dönüşümü, bas/mid/tiz
 * ses modülasyonu ve orijinal parametre karşılıkları (hız/yoğunluk/ses tepkisi).
 * Her stil SpectrumItem olarak çalışır; renkler item gradient duraklarından gelir.
 */
import type { Item } from "./types";

export interface VizFeatures {
  levels: number[];
  bass: number;
  low: number;
  mid: number;
  high: number;
  level: number;
  beat: number;
  hits: number;
  progress: number;

  waveform?: number[];
}

type Spec = Extract<Item, { type: "spectrum" }>;

/** Rust wrapping_mul LCG ile aynı tohum akışı */
class Lcg {
  private seed: number;
  constructor(seed: number) {
    this.seed = seed >>> 0;
  }
  next(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
}

function parseColor(c: string): [number, number, number] {
  const hex = c.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const v = parseInt(hex[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  const nums = c.match(/[\d.]+/g);
  if (nums && nums.length >= 3) return [Number(nums[0]), Number(nums[1]), Number(nums[2])];
  return [255, 255, 255];
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgba(c: [number, number, number], a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function stopRgb(stops: string[], t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const pos = clamped * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const f = pos - i;
  return mixRgb(parseColor(stops[i]), parseColor(stops[i + 1]), f);
}

const TAU = Math.PI * 2;
const CORAL: [number, number, number] = [255, 122, 89];
const WHITE: [number, number, number] = [255, 255, 255];

interface P3 {
  x: number; y: number; z: number; size: number; layer: number; phase: number;
}

const pCache = new Map<string, P3[]>();

function spherePoints(key: string, seed: number, count: number, mode: "shell" | "core"): P3[] {
  const hit = pCache.get(key);
  if (hit) return hit;
  const rng = new Lcg(seed);
  const pts: P3[] = [];
  for (let i = 0; i < count; i++) {
    const theta = rng.next() * TAU;
    const u = rng.next() * 2 - 1;
    const phi = Math.acos(Math.max(-1, Math.min(1, u)));
    const dist = mode === "shell" ? 0.78 + rng.next() * 0.42 : Math.pow(rng.next(), 0.55) * 1.15;
    const r = rng.next();
    const layer = r > 0.85 ? 2 : dist > 0.85 ? 1 : 0;
    pts.push({
      x: dist * Math.sin(phi) * Math.cos(theta),
      y: dist * Math.cos(phi),
      z: dist * Math.sin(phi) * Math.sin(theta),
      size: layer === 2 ? 0.03 + rng.next() * 0.03 : 0.05 + rng.next() * 0.09,
      layer,
      phase: rng.next() * TAU,
    });
  }
  pCache.set(key, pts);
  return pts;
}

function filamentPoints(): P3[] {
  const key = "filament";
  const hit = pCache.get(key);
  if (hit) return hit;
  const rng = new Lcg(918273);
  const pts: P3[] = [];
  const strands: [number, number, number, number, number][] = [
    [-1.15, -0.78, -0.35, -0.25, 0.36],
    [-0.35, -0.25, 0.12, -0.05, 0.22],
    [0.12, -0.05, 1.25, -0.58, 0.42],
    [0.12, -0.05, 1.15, 0.55, 0.44],
    [-0.2, 0.08, -0.95, 0.72, 0.38],
  ];
  for (const [x1, y1, x2, y2, genislik] of strands) {
    for (let i = 0; i < 420; i++) {
      const t = i / 420;
      const dalgaX = Math.sin(t * Math.PI * 2.2 + x1 * 3) * 0.16;
      const dalgaY = Math.cos(t * Math.PI * 2.5 + y2 * 3) * 0.16;
      const mx = x1 + (x2 - x1) * t + dalgaX;
      const my = y1 + (y2 - y1) * t + dalgaY;
      const z = 0.25 + rng.next() * 4.2;
      const aci = rng.next() * TAU;
      const oran = Math.pow(rng.next(), 0.65);
      const r = oran * genislik;
      const layer = oran > 0.78 ? 2 : oran > 0.42 ? 1 : 0;
      pts.push({
        x: mx + Math.cos(aci) * r,
        y: my + Math.sin(aci) * r * 0.78,
        z,
        size: layer === 2 ? 0.14 + rng.next() * 0.16 : layer === 1 ? 0.22 + rng.next() * 0.24 : 0.34 + rng.next() * 0.34,
        layer,
        phase: rng.next() * TAU,
      });
    }
  }
  for (let i = 0; i < 650; i++) {
    pts.push({
      x: (rng.next() - 0.5) * 3.8,
      y: (rng.next() - 0.5) * 2.6,
      z: 0.2 + rng.next() * 4.4,
      size: 0.018 + rng.next() * 0.038,
      layer: 3,
      phase: rng.next() * TAU,
    });
  }
  pCache.set(key, pts);
  return pts;
}

function gazPoints(): P3[] {
  const key = "gazbulutu";
  const hit = pCache.get(key);
  if (hit) return hit;
  const rng = new Lcg(884127);
  const pts: P3[] = [];
  for (let kol = 0; kol < 5; kol++) {
    const temelAci = (kol / 5) * TAU;
    for (let i = 0; i < 280; i++) {
      const ilerleme = i / 280;
      const z = 0.2 + ilerleme * 4.8;
      const spiralAci = temelAci + ilerleme * 2.4 + Math.sin(ilerleme * 5) * 0.45;
      const yaricap = 0.35 + ilerleme * 1.45 + (rng.next() - 0.5) * 0.45;
      const dx = (rng.next() - 0.5) * 0.55;
      const dy = (rng.next() - 0.5) * 0.55;
      const kenar = Math.hypot(dx, dy);
      const layer = kenar > 0.26 ? 2 : kenar > 0.14 ? 1 : 0;
      pts.push({
        x: Math.cos(spiralAci) * yaricap + dx,
        y: Math.sin(spiralAci) * yaricap + dy,
        z,
        size: layer === 2 ? 0.22 + rng.next() * 0.26 : layer === 1 ? 0.28 + rng.next() * 0.34 : 0.38 + rng.next() * 0.42,
        layer,
        phase: rng.next() * TAU,
      });
    }
  }
  for (let i = 0; i < 400; i++) {
    pts.push({
      x: (rng.next() - 0.5) * 4.5,
      y: (rng.next() - 0.5) * 4.5,
      z: 0.2 + rng.next() * 4.8,
      size: 0.025 + rng.next() * 0.045,
      layer: 3,
      phase: rng.next() * TAU,
    });
  }
  pCache.set(key, pts);
  return pts;
}

interface GalaxyStar { r: number; arm: number; yayilma: number; z: number; size: number; bright: number; phase: number }
let galaxyCache: GalaxyStar[] | null = null;
function galaxyPoints(): GalaxyStar[] {
  if (galaxyCache) return galaxyCache;
  const rng = new Lcg(42197);
  const pts: GalaxyStar[] = [];
  for (let i = 0; i < 2200; i++) {
    pts.push({
      arm: i % 4,
      r: Math.pow(rng.next(), 1.35),
      yayilma: (rng.next() - 0.5) * 0.9,
      z: (rng.next() - 0.5) * 0.08,
      size: 0.8 + rng.next() * 2.1,
      bright: 0.35 + rng.next() * 0.65,
      phase: rng.next() * TAU,
    });
  }
  galaxyCache = pts;
  return pts;
}

let _vp: HTMLCanvasElement | null = null;
function vpCtx(w: number, h: number): CanvasRenderingContext2D | null {
  if (!_vp) _vp = document.createElement("canvas");
  if (_vp.width !== w || _vp.height !== h) {
    _vp.width = w;
    _vp.height = h;
  }
  return _vp.getContext("2d");
}

/** 3B partikül bulutu çizimi (kamera: yaw Y + pitch X dönüşümü, perspektif) */
function drawCloud(
  ctx: CanvasRenderingContext2D,
  item: Spec,
  w: number,
  h: number,
  features: VizFeatures,
  time: number,
  stops: string[],
  pts: P3[],
  cfg: { pitchBase: number; fly?: boolean; unit?: number; puff?: number },
): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const density = Math.max(0.1, Math.min(1, item.density ?? 1));
  const react = item.audioReact ?? 1;
  const speed = item.speed ?? 1;
  const fov = 2.2 * (item.fov ?? 1);
  const unit = Math.min(w, h) * 0.42 * item.scale * (cfg.unit ?? 1);
  const yaw = time * 0.05 * speed + ((item.spinRpm ?? 0) * time * TAU) / 60;
  const pitch = cfg.pitchBase + Math.sin(time * 0.07 * speed) * 0.1;
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const s0 = parseColor(stops[0]);
  const s1 = parseColor(stops[stops.length - 1]);
  const sMid = stopRgb(stops, 0.5);

  const pctx = vpCtx(w, h);
  if (!pctx) return;
  pctx.clearRect(0, 0, w, h);
  pctx.globalCompositeOperation = "lighter";

  // Merkez parlaması
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.55 * item.scale);
  bg.addColorStop(0, rgba(s0, 0.10 + features.bass * 0.08 * react));
  bg.addColorStop(1, rgba(s0, 0));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const n = Math.floor(pts.length * density);
  const flyLen = 5.0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let z = p.z;
    if (cfg.fly) {
      z = (((p.z - time * 0.22 * speed) % flyLen) + flyLen) % flyLen + 0.15;
    }
    let x = p.x, y = p.y;
    const tx = x * cyaw - z * syaw;
    let tz = x * syaw + z * cyaw;
    x = tx;
    const ty = y * cp - tz * sp;
    tz = y * sp + tz * cp;
    y = ty;
    z = tz;
    if (z < -fov + 0.25) continue;
    const persp = fov / (fov + z);
    const tw = 0.75 + 0.25 * Math.sin(time * 2 * speed + p.phase);
    const sz = Math.max(0.5, p.size * unit * 0.055 * (cfg.puff ?? 1) * persp * (1 + features.mid * 0.35 * react) * tw);
    const alpha = Math.max(0.05, Math.min(1, (1.25 - z / 4.5) * tw)) * (p.layer === 3 ? 0.9 : 0.5);
    let col: [number, number, number];
    if (p.layer === 3 || p.layer === 2) col = p.layer === 3 ? WHITE : mixRgb(s0, CORAL, 0.55);
    else if (p.layer === 1) col = s0;
    else col = s1;
    if (p.layer === 0) col = mixRgb(col, sMid, 0.4);
    pctx.globalAlpha = alpha;
    pctx.fillStyle = rgba(col, 1);
    pctx.beginPath();
    pctx.arc(cx + x * persp * unit, cy + y * persp * unit, sz, 0, TAU);
    pctx.fill();
  }
  pctx.globalAlpha = 1;
  pctx.globalCompositeOperation = "source-over";

  const glow = Math.min(48, item.glow);
  if (glow > 0.5) {
    ctx.save();
    ctx.filter = `blur(${Math.min(22, glow * 0.5).toFixed(1)}px)`;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(_vp!, 0, 0);
    ctx.restore();
  }
  ctx.drawImage(_vp!, 0, 0);
}

function drawGalaxy(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const react = item.audioReact ?? 1;
  const speed = item.speed ?? 1;
  const density = Math.max(0.1, Math.min(1, item.density ?? 1));
  const twist = ((item.twist ?? 65) / 100) * 5.2;
  const tilt = 1.08;
  const cosT = Math.cos(tilt);
  const R = Math.min(w, h) * 0.46 * item.scale * (item.fov ?? 1);
  const yaw = time * 0.03 * speed + ((item.spinRpm ?? 0) * time * TAU) / 60;
  const pts = galaxyPoints();
  const n = Math.floor(pts.length * density);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < n; i++) {
    const s = pts[i];
    const ang = (s.arm * TAU) / 4 + s.r * twist + s.yayilma * (0.4 + s.r) + yaw;
    const rad = s.r * R;
    let x = Math.cos(ang) * rad;
    let y = Math.sin(ang) * rad;
    let z = s.z * R;
    // Eğim: diski yatır (Y sıkışması)
    const y2 = y * cosT - z * Math.sin(tilt);
    y = y2;
    const zone = s.r < 0.35 ? features.bass * 1.1 : s.r < 0.7 ? features.mid : features.high;
    const boost = 1 + zone * react * 0.9;
    const sz = Math.max(0.6, s.size * 0.55 * boost * (item.thickness ?? 1));
    const col = stopRgb(stops, Math.max(0, Math.min(1, s.r)));
    ctx.globalAlpha = Math.max(0.1, Math.min(1, s.bright * (0.45 + zone * react * 0.6)));
    ctx.fillStyle = rgba(col, 1);
    ctx.beginPath();
    ctx.arc(cx + x, cy + y, sz, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // Çekirdek parlaması
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.35);
  g.addColorStop(0, rgba(parseColor(stops[stops.length - 1]), 0.35 + features.bass * 0.3 * react));
  g.addColorStop(1, rgba(parseColor(stops[stops.length - 1]), 0));
  ctx.fillStyle = g;
  ctx.fillRect(cx - R * 0.35, cy - R * 0.35, R * 0.7, R * 0.7);
}

/** Volumetrik nebula: trigonometrik domain-warp FBM (düşük çözünürlük + ölçek) */
let _nebLow: HTMLCanvasElement | null = null;
function drawVolumetric(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const LW = 192;
  const LH = 108;
  if (!_nebLow) _nebLow = document.createElement("canvas");
  _nebLow.width = LW;
  _nebLow.height = LH;
  const lctx = _nebLow.getContext("2d");
  if (!lctx) return;
  const img = lctx.createImageData(LW, LH);
  const react = item.audioReact ?? 1;
  const turb = 0.25 + (item.thickness ?? 1.4) * 0.75;
  const derinlikZoom = 0.65 + (item.radius ?? 0.5) * 0.85;
  const t = time * 0.45 * (item.speed ?? 1);
  const cBase = parseColor(stops[Math.min(1, stops.length - 1)]);
  const cMid = parseColor(stops[0]);
  const cEdge = mixRgb(cMid, CORAL, 0.55);
  const d = img.data;
  for (let py = 0; py < LH; py++) {
    const ny = (py / LH) * 2 - 1;
    for (let px = 0; px < LW; px++) {
      const nx = ((px / LW) * 2 - 1) * 1.45;
      const r = Math.max(0.04, Math.hypot(nx, ny));
      const aci = Math.atan2(ny, nx);
      const derinlik = Math.pow(1 / r, 0.55) * derinlikZoom - t * 0.65;
      let u = Math.cos(aci) * (1.2 + r * 1.4) + derinlik * 0.35;
      let v = Math.sin(aci) * (1.2 + r * 1.4) - derinlik * 0.35;
      const qx = Math.sin(u * 1.6 + t * 0.4) * Math.cos(v * 1.6 - t * 0.3);
      const qy = Math.sin(v * 1.8 + t * 0.35) * Math.cos(u * 1.4 + t * 0.25);
      u += qx * turb;
      v += qy * turb;
      const n1 = Math.sin(u * 2.2 + Math.sin(v * 2.5 + t)) * 0.5 + 0.5;
      const n2 = Math.cos(v * 3.4 - Math.cos(u * 3.1 - t * 0.8)) * 0.5 + 0.5;
      const n3 = Math.sin((u + v) * 5.2 + t * 1.2) * 0.5 + 0.5;
      const yogunluk = Math.max(0, Math.min(1, n1 * 0.52 + n2 * 0.33 + n3 * 0.15));
      const maske = Math.max(0, Math.min(1, (yogunluk - 0.32) * 2.4));
      const sok = Math.pow(1 - Math.max(0, Math.min(1, Math.abs(yogunluk - 0.56) * 9.5)), 1.8);
      const ic = Math.max(0, Math.min(1, (yogunluk - 0.68) * 3.2));
      const o = (py * LW + px) * 4;
      d[o] = Math.min(255, maske * cBase[0] * (1 + features.bass * 0.25 * react) + ic * cMid[0] * (0.3 + features.mid * react) + sok * cEdge[0] * (0.7 + features.high * react * 0.5));
      d[o + 1] = Math.min(255, maske * cBase[1] + ic * cMid[1] * (0.4 + features.mid * react) + sok * cEdge[1] * (0.7 + features.bass * react * 0.4));
      d[o + 2] = Math.min(255, maske * cBase[2] * (1 + features.bass * 0.2 * react) + ic * cMid[2] * (0.4 + features.mid * react * 0.7) + sok * cEdge[2] * 0.7);
      d[o + 3] = 255;
    }
  }
  lctx.putImageData(img, 0, 0);
  const cx = item.x * w;
  const cy = item.y * h;
  const size = Math.min(w, h) * 1.25 * item.scale * (item.fov ?? 1);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(_nebLow, cx - size * 0.89, cy - size * 0.5, size * 1.78, size);
  ctx.restore();
  // Yıldızlar
  const rng = new Lcg(777001);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 130; i++) {
    const sx = cx + (rng.next() - 0.5) * size * 1.7;
    const sy = cy + (rng.next() - 0.5) * size * 0.95;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * (item.speed ?? 1) * 2 + i));
    ctx.globalAlpha = tw * (0.4 + features.high * react);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(sx, sy, 1 + (i % 3) * 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawTunnel(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const react = item.audioReact ?? 1;
  const speed = item.speed ?? 1;
  const maxR = Math.max(w, h) * 0.62 * item.scale * (item.fov ?? 1);
  const wave = item.twist ?? 1;
  // Merkez parlaması
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
  bg.addColorStop(0, rgba(parseColor(stops[0]), 0.22 + features.mid * 0.25 * react));
  bg.addColorStop(1, rgba(parseColor(stops[0]), 0));
  ctx.fillStyle = bg;
  ctx.fillRect(cx - maxR, cy - maxR, maxR * 2, maxR * 2);

  const ringN = 42;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = ringN - 1; i >= 0; i--) {
    const depth = ((i / ringN + time * 0.035 * speed * (1 + features.bass * react * 0.4)) % 1 + 1) % 1;
    const R = maxR * (0.045 + 0.955 * Math.pow(depth, 1.55));
    const phase = i * 1.7;
    const col = stopRgb(stops, (i % 3) / 2);
    ctx.strokeStyle = rgba(col, 0.12 + depth * 0.75);
    ctx.lineWidth = Math.max(0.6, depth * 5);
    ctx.beginPath();
    const segs = 56;
    for (let sIdx = 0; sIdx <= segs; sIdx++) {
      const a = (sIdx / segs) * TAU;
      const rr = R * (1 + wave * 0.05 * Math.sin(3 * a + phase + time * 2 * speed) + features.bass * react * 0.05 * Math.sin(5 * a + phase));
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr * 0.82;
      if (sIdx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // Yıldız akışı (radyal çizgiler)
  const rng = new Lcg(5150);
  ctx.strokeStyle = rgba(WHITE, 0.75);
  for (let i = 0; i < 110; i++) {
    const a = rng.next() * TAU;
    const d0 = rng.next();
    const d = ((d0 + time * 0.05 * speed) % 1 + 1) % 1;
    const r1 = d * maxR;
    const r0 = Math.max(4, r1 * 0.9);
    ctx.globalAlpha = d * (0.3 + features.high * react * 0.7);
    ctx.lineWidth = 1 + d * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.82);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.82);
    ctx.stroke();
  }
  ctx.restore();
}

let _srcC: HTMLCanvasElement | null = null;
let _warpC: HTMLCanvasElement | null = null;
function drawFisheye(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const SW = 320;
  const SH = 180;
  if (!_srcC) _srcC = document.createElement("canvas");
  _srcC.width = SW;
  _srcC.height = SH;
  const sctx = _srcC.getContext("2d");
  if (!sctx) return;
  const grad = sctx.createLinearGradient(0, 0, 0, SH);
  const c0 = parseColor(stops[0]);
  const c1 = parseColor(stops[stops.length - 1]);
  grad.addColorStop(0, rgba(mixRgb(c0, [10, 12, 24], 0.55), 1));
  grad.addColorStop(1, "rgb(8,10,18)");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, SW, SH);
  const bars = Math.max(8, item.bars);
  const gap = item.gap * 0.4;
  const bw = SW / bars;
  for (let i = 0; i < bars; i++) {
    const idx = Math.min(features.levels.length - 1, Math.floor((i / bars) * features.levels.length));
    const lvl = Math.max(0, Math.min(1, (features.levels[idx] ?? 0) * (item.sensitivity ?? 1)));
    const bh = Math.max(3, lvl * SH * item.maxHeight);
    const col = stopRgb(stops, bars > 1 ? i / (bars - 1) : 0.5);
    sctx.fillStyle = rgba(col, 0.95);
    sctx.fillRect(i * bw + bw * gap * 0.5, SH - bh, Math.max(2, bw * (1 - gap)), bh);
  }
  const src = sctx.getImageData(0, 0, SW, SH).data;
  if (!_warpC) _warpC = document.createElement("canvas");
  _warpC.width = SW;
  _warpC.height = SH;
  const wctx = _warpC.getContext("2d");
  if (!wctx) return;
  const out = wctx.createImageData(SW, SH);
  const k = (item.thickness ?? 0.9) * 1.45;
  const fovZoom = 1 / (item.fov ?? 1);
  const rgbKayma = (item.audioReact ?? 0.4) * 0.045 * (1 + features.bass * (item.audioReact ?? 1));
  const tPulse = time * (item.speed ?? 1) * 0.4;
  for (let py = 0; py < SH; py++) {
    const ny = (py / SH) * 2 - 1;
    for (let px = 0; px < SW; px++) {
      const nx = ((px / SW) * 2 - 1) * 1.35;
      const r = Math.hypot(nx, ny);
      const o = (py * SW + px) * 4;
      for (let c = 0; c < 3; c++) {
        const rc = Math.max(0, r + (c - 1) * rgbKayma * r);
        const theta = rc * (1 + k * 1.35 + tPulse * 0.02);
        const br = (Math.atan(theta) / (1 + k * 0.85)) * fovZoom;
        const scale = r > 0.0001 ? br / r : 1;
        const su = (nx * scale) / 1.35;
        const sv = ny * scale;
        if (Math.abs(su) > 1.05 || Math.abs(sv) > 1.05) {
          out.data[o + c] = 8;
          continue;
        }
        const sxp = Math.max(0, Math.min(SW - 1, Math.round(((su + 1) / 2) * SW)));
        const syp = Math.max(0, Math.min(SH - 1, Math.round(((sv + 1) / 2) * SH)));
        const vig = Math.max(0.25, 1 - r * r * 0.35);
        out.data[o + c] = Math.round((src[(syp * SW + sxp) * 4 + c] ?? 0) * vig);
      }
      out.data[o + 3] = 255;
    }
  }
  wctx.putImageData(out, 0, 0);
  const size = Math.min(w, h) * 1.3 * item.scale;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(_warpC, item.x * w - size / 2, item.y * h - (size * SH) / SW / 2, size, (size * SH) / SW);
  ctx.restore();
}

interface BlockPt { x: number; y: number }
let blockCache: BlockPt[] | null = null;
let blockMaskW = 0;
let blockMaskH = 0;
function blockPoints(text: string): BlockPt[] {
  if (blockCache) return blockCache;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 160;
  const g = c.getContext("2d");
  if (!g) return [];
  g.fillStyle = "#000";
  g.fillRect(0, 0, 320, 160);
  g.fillStyle = "#fff";
  g.font = "900 92px Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 160, 84);
  const data = g.getImageData(0, 0, 320, 160).data;
  const pts: BlockPt[] = [];
  for (let y = 0; y < 160; y += 4) {
    for (let x = 0; x < 320; x += 4) {
      if ((data[(y * 320 + x) * 4] ?? 0) > 110) pts.push({ x: x / 320 - 0.5, y: y / 160 - 0.5 });
    }
  }
  blockMaskW = 320;
  blockMaskH = 160;
  blockCache = pts;
  return pts;
}

function drawBlockFont(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const unit = Math.min(w, h) * 0.62 * item.scale;
  const pts = blockPoints("PULSEVIZ");
  const yaw = time * 0.25 * (item.speed ?? 1) + ((item.spinRpm ?? 0) * time * TAU) / 60;
  const pitch = 0.45 + Math.sin(time * 0.3 * (item.speed ?? 1)) * 0.12;
  const depth = Math.max(2, (item.thickness ?? 1) * 8) * item.scale;
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const react = item.audioReact ?? 1;
  type Proj = { sx: number; sy: number; bx: number; by: number; z: number; lvl: number; u: number };
  const proj: Proj[] = [];
  for (const p of pts) {
    const u = p.x + 0.5;
    const li = Math.min(features.levels.length - 1, Math.floor(u * features.levels.length));
    const lvl = Math.max(0, Math.min(1, (features.levels[li] ?? 0) * (item.sensitivity ?? 1)));
    const x3 = p.x * 2 * unit;
    const y3 = p.y * unit * 1.4;
    const z3 = depth + lvl * depth * 1.6 * react;
    const rot = (x0: number, y0: number, z0: number) => {
      const tx = x0 * cyaw - z0 * syaw;
      let tz = x0 * syaw + z0 * cyaw;
      const ty = y0 * cp - tz * sp;
      tz = y0 * sp + tz * cp;
      return [tx, ty, tz] as const;
    };
    const [fx2, fy2, fz] = rot(x3, y3, z3);
    const [bx2, by2] = rot(x3, y3, 0);
    proj.push({ sx: cx + fx2, sy: cy + fy2, bx: cx + bx2, by: cy + by2, z: fz, lvl, u });
  }
  proj.sort((a, b) => a.z - b.z);
  const bs = Math.max(2.2, unit * 0.016);
  for (const q of proj) {
    const col = stopRgb(stops, q.u);
    const dark = mixRgb(col, [10, 10, 26], 0.55);
    ctx.fillStyle = rgba(dark, 0.95);
    ctx.beginPath();
    ctx.moveTo(q.sx - bs / 2, q.sy - bs / 2);
    ctx.lineTo(q.sx + bs / 2, q.sy - bs / 2);
    ctx.lineTo(q.bx + bs / 2, q.by - bs / 2);
    ctx.lineTo(q.bx - bs / 2, q.by - bs / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba(mixRgb(col, WHITE, 0.12), 0.97);
    ctx.fillRect(q.sx - bs / 2, q.sy - bs / 2, bs, bs);
  }
}

function drawCdDisc(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[], jewel: boolean): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const R = Math.min(w, h) * (item.radius ?? 0.24) * 1.7 * item.scale;
  const react = item.audioReact ?? 1;
  ctx.save();
  if (jewel) {
    const s = R * 2.02;
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = Math.max(1.5, R * 0.02);
    ctx.beginPath();
    ctx.roundRect(cx - s / 2, cy - s / 2, s, s, R * 0.12);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(cx - s / 2, cy + s * 0.18);
    ctx.lineTo(cx + s * 0.1, cy - s / 2);
    ctx.lineTo(cx + s * 0.34, cy - s / 2);
    ctx.lineTo(cx - s * 0.26, cy + s * 0.18);
    ctx.closePath();
    ctx.fill();
  }
  // Disk yüzeyi
  const disc = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.08, cx, cy, R);
  disc.addColorStop(0, rgba(mixRgb(parseColor(stops[stops.length - 1]), WHITE, 0.75), 1));
  disc.addColorStop(0.45, rgba(parseColor(stops[0]), 0.9));
  disc.addColorStop(1, rgba(mixRgb(parseColor(stops[0]), [8, 10, 18], 0.45), 1));
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fill();
  // Işık kırınımı (dönen conic parıltı)
  try {
    const conic = ctx.createConicGradient(time * 0.4 * (item.speed ?? 1), cx, cy);
    conic.addColorStop(0, "rgba(255,255,255,0.16)");
    conic.addColorStop(0.18, "rgba(255,255,255,0)");
    conic.addColorStop(0.5, "rgba(255,255,255,0.10)");
    conic.addColorStop(0.72, "rgba(255,255,255,0)");
    conic.addColorStop(1, "rgba(255,255,255,0.16)");
    ctx.fillStyle = conic;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.fill();
  } catch { /* conic destek yoksa atla */ }
  // Spektrum halkası
  const bars = Math.max(8, item.bars);
  for (let i = 0; i < bars; i++) {
    const idx = Math.min(features.levels.length - 1, Math.floor((i / bars) * features.levels.length));
    const lvl = Math.max(0, Math.min(1, (features.levels[idx] ?? 0) * (item.sensitivity ?? 1)));
    const a = (i / bars) * TAU - Math.PI / 2 + time * 0.1 * (item.speed ?? 1);
    const r0 = R * 0.99;
    const r1 = R * (1.0 + lvl * 0.30 * react + features.bass * 0.04 * react);
    const col = stopRgb(stops, bars > 1 ? i / (bars - 1) : 0.5);
    ctx.strokeStyle = rgba(col, 0.95);
    ctx.lineWidth = Math.max(1.5, (TAU * R) / bars * 0.45);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  // Merkez etiket + delik
  ctx.fillStyle = rgba(parseColor(stops[0]), 0.95);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.36, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(10,12,20,0.95)";
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.13, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = Math.max(1, R * 0.015);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.13, 0, TAU);
  ctx.stroke();

  if (!jewel) {
    // Apple player alt paneli: ilerleme çubuğu
    const pw = R * 2.3;
    const ph = R * 0.3;
    const px = cx - pw / 2;
    const py = cy + R * 1.28;
    ctx.fillStyle = "rgba(16,20,30,0.92)";
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, ph * 0.35);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1;
    ctx.stroke();
    const bw2 = pw * 0.52;
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.roundRect(px + pw * 0.14, py + ph * 0.58, bw2, ph * 0.18, 4);
    ctx.fill();
    ctx.fillStyle = rgba(parseColor(stops[0]), 1);
    ctx.beginPath();
    ctx.roundRect(px + pw * 0.14, py + ph * 0.58, Math.max(4, bw2 * features.progress), ph * 0.18, 4);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.moveTo(px + pw * 0.78, py + ph * 0.3);
    ctx.lineTo(px + pw * 0.78, py + ph * 0.7);
    ctx.lineTo(px + pw * 0.84, py + ph * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawExtraVisualizer(
  ctx: CanvasRenderingContext2D,
  item: Spec,
  w: number,
  h: number,
  features: VizFeatures,
  time: number,
  stops: string[],
): void {
  switch (item.style) {
    case "nebula360":
      drawCloud(ctx, item, w, h, features, time, stops, spherePoints("nebula360", 918273, 1600, "shell"), { pitchBase: 0.35, puff: 2.3 });
      break;
    case "nebulakure":
      drawCloud(ctx, item, w, h, features, time, stops, spherePoints("nebulakure", 884127, 1800, "core"), { pitchBase: 0.3, unit: 1.15, puff: 2.0 });
      break;
    case "filament":
      drawCloud(ctx, item, w, h, features, time, stops, filamentPoints(), { pitchBase: 0.32, fly: true });
      break;
    case "gazbulutu":
      drawCloud(ctx, item, w, h, features, time, stops, gazPoints(), { pitchBase: 0.4, fly: true });
      break;
    case "volumetrik":
      drawVolumetric(ctx, item, w, h, features, time, stops);
      break;
    case "tunel":
      drawTunnel(ctx, item, w, h, features, time, stops);
      break;
    case "galaxy":
      drawGalaxy(ctx, item, w, h, features, time, stops);
      break;
    case "blokfont":
      drawBlockFont(ctx, item, w, h, features, time, stops);
      break;
    case "fisheye":
      drawFisheye(ctx, item, w, h, features, time, stops);
      break;
    case "cdjewel":
      drawCdDisc(ctx, item, w, h, features, time, stops, true);
      break;
    case "applecd":
      drawCdDisc(ctx, item, w, h, features, time, stops, false);
      break;
    case "timecode":
      drawTimecodeViz(ctx, item, w, h, features, time, stops);
      break;
    case "terrain":
      drawTerrainViz(ctx, item, w, h, features, time, stops);
      break;
    case "drive":
      drawDriveViz(ctx, item, w, h, features, time, stops);
      break;
    case "scope":
      drawScopeViz(ctx, item, w, h, features, time, stops);
      break;
    default:
      break;
  }
}

/* ---- pulseviz-w stilleri: timecode / terrain / drive / scope ---- */
function vizBox(item: Spec, w: number, h: number) {
  const bw = w * 0.92 * item.scale;
  const bh = h * item.scale;
  return { x: item.x * w - bw / 2, y: item.y * h - bh / 2, w: bw, h: bh, cx: item.x * w, cy: item.y * h };
}
function linGrad(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: string[]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), c));
  return g;
}
function drawTimecodeViz(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const b = vizBox(item, w, h);
  const viz = item.viz ?? {};
  const mode = String(viz.mode ?? "up");
  const fmt = String(viz.format ?? "cs");
  const sizePct = Number(viz.size ?? 50);
  const align = String(viz.align ?? "center");
  const start = item.inPoint ?? 0;
  const local = Math.max(0, time - start);
  const dur = (item.len ?? 0) > 0 ? (item.len as number) : local;
  const val = mode === "down" ? Math.max(0, dur - local) : local;
  const pad = (n: number, l = 2) => String(Math.floor(Math.abs(n))).padStart(l, "0");
  let txt: string;
  if (fmt === "frames") txt = `${pad(val / 3600)}:${pad((val / 60) % 60)}:${pad(val % 60)}:${pad((val % 1) * 30)}`;
  else if (fmt === "sec") txt = `${pad(val / 60)}:${pad(val % 60)}`;
  else if (fmt === "raw") txt = `${val.toFixed(2)}s`;
  else txt = `${pad(val / 60)}:${pad(val % 60)}.${pad((val % 1) * 100)}`;
  let px = Math.max(8, Math.min(b.h * 0.9, (b.h * sizePct) / 100));
  ctx.save();
  ctx.font = `700 ${px}px Inter, sans-serif`;
  // Çerçeveye sığdır: metin genişliği kutuyu aşıyorsa küçült
  const twTc = ctx.measureText(txt).width;
  const availTc = b.w * 0.96;
  if (twTc > availTc && twTc > 0) { px = Math.max(6, px * (availTc / twTc)); ctx.font = `700 ${px}px Inter, sans-serif`; }
  ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = stops[0] ?? "#ffffff";
  if (item.glow > 0) { ctx.shadowColor = ctx.fillStyle as string; ctx.shadowBlur = Math.min(48, 18 * item.glow); }
  const lx = align === "left" ? b.x + b.w * 0.04 : align === "right" ? b.x + b.w * 0.96 : b.cx;
  ctx.fillText(txt, lx, b.cy);
  ctx.restore();
}
function drawTerrainViz(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const b = vizBox(item, w, h);
  const speed = item.speed ?? 1;
  const amp = (item.maxHeight ?? 0.55) * 1.6;
  const horizon = b.y + b.h * 0.42;
  ctx.save();
  ctx.lineWidth = Math.max(1, (item.thickness ?? 1));
  const grad = linGrad(ctx, 0, horizon, 0, b.y + b.h, stops);
  ctx.strokeStyle = grad;
  if (item.glow > 0) { ctx.shadowColor = stops[0]; ctx.shadowBlur = Math.min(48, 12 * item.glow); }
  const rows = 14, cols = 28;
  const lvl = (i: number, j: number, t: number) => {
    const v = features.levels[Math.floor(((i + j * cols) % Math.max(1, features.levels.length)))] ?? 0.3;
    return (0.25 + v * 0.75) * (0.6 + 0.4 * Math.sin(t * 1.7 + i * 0.45 + j * 0.8)) * amp * (0.55 + features.bass * 0.7);
  };
  for (let rI = 0; rI < rows; rI++) {
    const u = rI / (rows - 1);
    const yBase = horizon + Math.pow(u, 1.6) * (b.y + b.h - horizon);
    ctx.globalAlpha = 0.25 + u * 0.75;
    ctx.beginPath();
    for (let cI = 0; cI <= cols; cI++) {
      const x = b.x + (cI / cols) * b.w;
      const y = yBase - lvl(cI, rI, time * speed) * b.h * 0.16 * u - Math.sin(time * speed * 2 + cI * 0.5 + rI) * 2;
      if (cI === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 0.35;
  for (let cI = 0; cI <= cols; cI += 2) {
    const x = b.x + (cI / cols) * b.w;
    ctx.beginPath();
    ctx.moveTo(x, horizon);
    ctx.lineTo(b.cx + (x - b.cx) * 0.18, b.y + b.h);
    ctx.stroke();
  }
  ctx.restore();
}
function drawDriveViz(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const b = vizBox(item, w, h);
  const speed = (item.speed ?? 1) * (0.6 + features.bass * 1.4 + features.hits * 0.6);
  const shake = Number(item.viz?.shake ?? 0.6);
  const rng = new Lcg(4242);
  const stars: [number, number, number][] = [];
  for (let i = 0; i < 220; i++) stars.push([rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next()]);
  ctx.save();
  const shX = Math.sin(time * 23) * shake * 2 * features.bass;
  const shY = Math.cos(time * 19) * shake * 2 * features.bass;
  ctx.lineCap = "round";
  if (item.glow > 0) { ctx.shadowColor = stops[0]; ctx.shadowBlur = Math.min(32, 10 * item.glow); }
  stars.forEach(([sx, sy, sz], i) => {
    const cycle = ((sz + time * 0.22 * speed) % 1 + 1) % 1;
    const z = 0.06 + cycle * 0.94;
    const px = b.cx + (sx * z * b.w * 0.62 + shX * z) * (0.4 + z);
    const py = b.cy + (sy * z * b.h * 0.62 + shY * z) * (0.4 + z);
    const len = 2 + z * z * (10 + speed * 14);
    const dx = (px - b.cx) / Math.max(1, Math.hypot(px - b.cx, py - b.cy));
    const dy = (py - b.cy) / Math.max(1, Math.hypot(px - b.cx, py - b.cy));
    ctx.globalAlpha = 0.25 + z * 0.75;
    ctx.strokeStyle = stops[i % stops.length];
    ctx.lineWidth = Math.max(0.6, z * 2.2);
    ctx.beginPath();
    ctx.moveTo(px - dx * len, py - dy * len);
    ctx.lineTo(px, py);
    ctx.stroke();
  });
  ctx.restore();
}
function drawScopeViz(ctx: CanvasRenderingContext2D, item: Spec, w: number, h: number, features: VizFeatures, time: number, stops: string[]): void {
  const b = vizBox(item, w, h);
  const vals = features.waveform && features.waveform.length ? features.waveform : features.levels;
  ctx.save();
  const grad = linGrad(ctx, b.x, 0, b.x + b.w, 0, stops);
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(1, (item.thickness ?? 1) * 1.6);
  if (item.glow > 0) { ctx.shadowColor = stops[0]; ctx.shadowBlur = Math.min(48, 14 * item.glow); }
  ctx.beginPath();
  const n = vals.length;
  for (let i = 0; i < n; i++) {
    const x = b.x + (i / Math.max(1, n - 1)) * b.w;
    const v = vals[i] ?? 0;
    const y = b.cy + v * b.h * 0.42 * (item.maxHeight ? item.maxHeight * 1.8 : 1);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/* ---- pulseviz-w overlay'leri ---- */
export interface OvBox { x: number; y: number; w: number; h: number; cx: number; cy: number }
export interface OvParams { count?: number; size?: number; speed?: number; mode?: string; radius?: number; height?: number; glow?: number; glowSize?: number }
export interface OvFeat { bass: number; mid: number; high: number; loud: number; hit: number; kick: number }
export function drawOverlayFx(
  ctx: CanvasRenderingContext2D,
  ovType: string,
  b: OvBox,
  colors: string[],
  p: OvParams,
  f: OvFeat,
  t: number,
): void {
  const C = (i: number) => colors[i % Math.max(1, colors.length)] ?? "#ffffff";
  const size = p.size ?? 0.5;
  const speed = p.speed ?? 1;
  const count = Math.round(p.count ?? 100);
  ctx.save();
  switch (ovType) {
    case "starfield": {
      const rand = new Lcg(1234);
      for (let i = 0; i < count; i++) {
        const x = b.x + rand.next() * b.w, y = b.y + rand.next() * b.h * 0.75, r = 0.6 + rand.next() * 1.7 * (1 + f.high);
        ctx.globalAlpha = 0.35 + rand.next() * 0.6 * (0.6 + f.loud);
        ctx.fillStyle = C(i);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
        if (f.hit > 0.5 && rand.next() < 0.2) {
          ctx.strokeStyle = rgba(parseColor(C(0)), 0.6);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x - b.cx) * 0.18, y + (y - b.cy) * 0.18); ctx.stroke();
        }
      }
      break;
    }
    case "motes": {
      const rand = new Lcg(77);
      if (p.mode === "snow") {
        for (let i = 0; i < count; i++) {
          const sx = rand.next(), sy = rand.next(), ph = rand.next() * 9, fall = 0.55 + rand.next() * 0.9, swayR = 0.5 + rand.next() * 1.6, fr = 1.2 + rand.next() * 2.4;
          const y = b.y + ((((sy + t * 0.055 * speed * fall * (0.7 + f.bass * 0.4)) % 1) + 1) % 1) * b.h;
          const x = b.x + ((((sx + 0.028 * swayR * Math.sin(t * 1.3 + ph) + t * 0.004 * speed) % 1) + 1) % 1) * b.w;
          ctx.globalAlpha = 0.45 + 0.5 * f.loud;
          ctx.fillStyle = "#ffffff";
          ctx.shadowColor = "#e0f2fe"; ctx.shadowBlur = 5;
          ctx.beginPath(); ctx.arc(x, y, fr * size * 1.9, 0, TAU); ctx.fill();
        }
        break;
      }
      for (let i = 0; i < count; i++) {
        const sx = rand.next(), sy = rand.next(), ph = rand.next() * 9;
        const x = b.x + (((sx + t * 0.008 * speed * (0.5 + f.bass)) % 1) + 1) % 1 * b.w;
        const y = b.y + (((sy + 0.02 * Math.sin(t + ph)) % 1) + 1) % 1 * b.h;
        ctx.globalAlpha = 0.25 + 0.55 * f.loud;
        ctx.fillStyle = C(i);
        ctx.shadowColor = C(0); ctx.shadowBlur = 6;
        ctx.beginPath(); ctx.arc(x, y, (1 + rand.next() * 2) * size * 3, 0, TAU); ctx.fill();
      }
      break;
    }
    case "bokeh": {
      const rand = new Lcg(31);
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < count; i++) {
        const x = b.x + (rand.next() + Math.sin(t * 0.1 + i) * 0.02) * b.w, y = b.y + rand.next() * b.h;
        const R = (20 + rand.next() * 70) * size * (0.8 + f.high * 0.5);
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        const rgb = parseColor(C(i));
        g.addColorStop(0, rgba(rgb, 0.2 + f.loud * 0.18)); g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      }
      break;
    }
    case "nebula": {
      const rand = new Lcg(8);
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < 7; i++) {
        const x = b.cx + Math.sin(t * 0.07 + i * 1.7) * b.w * 0.3, y = b.cy + Math.cos(t * 0.05 + i) * b.h * 0.22;
        const R = b.w * (0.16 + rand.next() * 0.2) * size * (0.85 + f.bass * 0.35);
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        const rgb = parseColor(C(i));
        g.addColorStop(0, rgba(rgb, 0.3)); g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      }
      break;
    }
    case "aurora": {
      ctx.globalCompositeOperation = "screen";
      const hf = Math.max(0.2, Math.min(2, (p.height ?? 0.6) / 0.6));
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        const baseY = b.y + b.h * (0.18 + k * 0.09);
        for (let i = 0; i <= 90; i++) {
          const x = b.x + (i / 90) * b.w;
          const y = baseY + Math.sin(i * 0.07 + t * 0.7 * speed + k * 1.4) * b.h * 0.07 * (0.5 + f.mid + f.high);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        for (let i = 90; i >= 0; i--) {
          const x = b.x + (i / 90) * b.w;
          const y = baseY + Math.sin(i * 0.07 + t * 0.7 * speed + k * 1.4) * b.h * 0.07 * (0.5 + f.mid) + b.h * (0.1 + k * 0.02) * hf;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        const rgb = parseColor(C(k));
        const g = ctx.createLinearGradient(0, baseY, 0, baseY + b.h * 0.22 * hf);
        g.addColorStop(0, rgba(rgb, 0.35 * (0.5 + f.high))); g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g; ctx.fill();
      }
      break;
    }
    case "beams": {
      ctx.globalCompositeOperation = "screen";
      const origins: [number, number][] = [[b.x + b.w * 0.08, b.y], [b.x + b.w * 0.92, b.y], [b.cx, b.y]];
      origins.forEach((o, oi) => {
        const ang = Math.PI / 2 + Math.sin(t * 0.6 * speed + oi * 2.1) * (0.5 + f.bass * 0.4) * (oi === 2 ? 1 : -1) + (oi === 1 ? -0.35 : oi === 0 ? 0.35 : 0);
        const len = b.h * 1.15, wdt = b.w * 0.05 * (1 + f.bass);
        const rgb = parseColor(C(oi));
        const g = ctx.createLinearGradient(o[0], o[1], o[0] + Math.cos(ang) * len, o[1] + Math.sin(ang) * len);
        g.addColorStop(0, rgba(rgb, 0.4)); g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(o[0], o[1]);
        ctx.lineTo(o[0] + Math.cos(ang - 0.09) * len, o[1] + Math.sin(ang - 0.09) * len);
        ctx.lineTo(o[0] + Math.cos(ang + 0.09) * len * (1 + wdt * 0.4), o[1] + Math.sin(ang + 0.09) * len);
        ctx.closePath(); ctx.fill();
      });
      break;
    }
    case "flame": {
      const R = Math.min(b.w, b.h) * ((p.radius ?? 0.3) * 2) * 0.5 + Math.min(b.w, b.h) * 0.18;
      const rand = new Lcg(17);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rand.next() * 0.2;
        const rise = (t * speed * 0.5 + rand.next()) % 1;
        const rr = R + rise * b.h * 0.16 * f.bass * 2;
        const x = b.cx + Math.cos(a) * rr, y = b.cy + Math.sin(a) * rr - rise * b.h * 0.14;
        const s = (1 - rise) * 7 * size * (0.6 + f.bass + f.hit * 0.5);
        const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(0.1, s * 2.4));
        g.addColorStop(0, rgba(parseColor(C(2)), 0.85));
        g.addColorStop(0.5, rgba(parseColor(C(0)), 0.55));
        g.addColorStop(1, rgba(parseColor(C(0)), 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, s * 2.4), 0, TAU); ctx.fill();
      }
      break;
    }
    case "meteor": {
      // Sayı ayarı p.count'tan (100 → 10 meteor); şiddet/boyut p.size'dan (parlaklık + iz uzunluğu)
      const rand = new Lcg(55);
      ctx.lineCap = "round";
      const nTotal = Math.max(3, Math.min(30, Math.round(count / 10)));
      for (let i = 0; i < nTotal; i++) {
        const seed = rand.next();
        const seed2 = rand.next();
        const seed3 = rand.next();
        const cyc = 1 / (0.5 + seed3);
        const ph = (((t * 0.11 * speed * cyc + seed) % 1) + 1) % 1;
        if (ph > 0.35) continue;
        const life = ph / 0.35;
        const dirSign = i % 2 === 0 ? 1 : -1;
        const sx = 0.08 + seed2 * 0.8;
        const x = b.x + b.w * (sx + dirSign * life * (0.18 + seed * 0.22));
        const y = b.y + b.h * (0.04 + seed * 0.3 + life * (0.25 + seed2 * 0.2));
        const trail = (60 + size * 160) * (0.7 + life * 0.5);
        const tx = x - dirSign * trail * 0.7;
        const ty = y - trail * 0.45;
        const alpha = (1 - life) * (0.35 + Math.min(1, size) * 0.65) * (0.5 + f.loud * 0.6);
        const rgb = parseColor(C(0));
        const g = ctx.createLinearGradient(x, y, tx, ty);
        g.addColorStop(0, rgba(rgb, Math.min(1, alpha + 0.25)));
        g.addColorStop(1, rgba(rgb, 0));
        ctx.strokeStyle = g;
        ctx.lineWidth = Math.max(1, 2.2 * size * (i % 3 === 0 ? 1.4 : 1));
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.fillStyle = rgba(rgb, Math.min(1, alpha + 0.3));
        ctx.beginPath(); ctx.arc(x, y, Math.max(1, 2 * size), 0, TAU); ctx.fill();
      }
      break;
    }
    case "dust": {
      const rand = new Lcg(2024);
      ctx.fillStyle = rgba(parseColor(C(0)), 0.5);
      for (let i = 0; i < count; i++) {
        const x = b.x + (((rand.next() + t * 0.002 * speed) % 1) + 1) % 1 * b.w;
        const y = b.y + (((rand.next() + Math.sin(t * 0.3 + i) * 0.004) % 1) + 1) % 1 * b.h;
        ctx.globalAlpha = 0.15 + rand.next() * 0.4;
        ctx.fillRect(x, y, 1.1, 1.1);
      }
      break;
    }
    case "ripple": {
      const rad = p.radius ?? 0.3;
      for (let i = 0; i < 4; i++) {
        const u = ((t * 0.45 * speed + i * 0.25) % 1 + 1) % 1;
        ctx.globalAlpha = (1 - u) * (0.25 + f.hit * 0.7);
        ctx.strokeStyle = C(i); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.cx, b.cy, 10 + u * Math.min(b.w, b.h) * rad * 1.7 * (0.7 + f.bass * 0.5), 0, TAU); ctx.stroke();
      }
      break;
    }
    case "portal": {
      const rad = p.radius ?? 0.3;
      const R = Math.min(b.w, b.h) * rad;
      ctx.shadowColor = C(0); ctx.shadowBlur = 18 * (p.glow ?? 1) * ((p.glowSize ?? 16) / 16);
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = C(k + (Math.floor(t * 2) % 3));
        ctx.lineWidth = 2.5;
        ctx.setLineDash([26, 14]);
        ctx.lineDashOffset = t * 60 * (k % 2 ? -1 : 1) * speed;
        ctx.beginPath(); ctx.arc(b.cx, b.cy, R * (0.55 + k * 0.3) * (1 + f.bass * 0.08), t * 0.3 * k, t * 0.3 * k + 4.4); ctx.stroke();
      }
      ctx.setLineDash([]);
      break;
    }
    case "smoke": {
      const rand = new Lcg(64);
      for (let i = 0; i < count; i++) {
        const x = b.x + (((rand.next() + t * 0.01 * speed) % 1) + 1) % 1 * b.w;
        const y = b.y + b.h * (0.3 + rand.next() * 0.6) + Math.sin(t * 0.4 + i) * 8;
        const R = (40 + rand.next() * 90) * size;
        const rgb = parseColor(C(0));
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, rgba(rgb, 0.1 + f.loud * 0.08)); g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      }
      break;
    }
    case "lightLeak": {
      ctx.globalCompositeOperation = "screen";
      const x = b.x + b.w * (0.5 + 0.35 * Math.sin(t * 0.23)), y = b.y + b.h * 0.1;
      const R = b.w * 0.55 * size * (0.8 + f.high * 0.4);
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, rgba(parseColor(C(0)), 0.4));
      g.addColorStop(0.5, rgba(parseColor(C(1)), 0.16));
      g.addColorStop(1, rgba(parseColor(C(0)), 0));
      ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
      break;
    }
    case "road": {
      const hor = b.y + b.h * 0.6;
      const R = Math.min(b.w, b.h) * 0.21;
      const g = linGrad(ctx, 0, hor - R, 0, hor + R, [C(0), C(1)]);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.cx, hor - R * 0.12, R, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(5,1,15,.92)";
      for (let i = 0; i < 4; i++) ctx.fillRect(b.cx - R, hor + i * R * 0.13, R * 2, R * (0.028 + i * 0.014));
      ctx.fillStyle = "#070612";
      ctx.beginPath();
      ctx.moveTo(b.cx - b.w * 0.03, hor); ctx.lineTo(b.cx + b.w * 0.03, hor);
      ctx.lineTo(b.cx + b.w * 0.32, b.y + b.h); ctx.lineTo(b.cx - b.w * 0.32, b.y + b.h);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = C(0); ctx.shadowColor = C(0); ctx.shadowBlur = 10; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(b.cx - b.w * 0.03, hor); ctx.lineTo(b.cx - b.w * 0.32, b.y + b.h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.cx + b.w * 0.03, hor); ctx.lineTo(b.cx + b.w * 0.32, b.y + b.h); ctx.stroke();
      ctx.setLineDash([18, 22]); ctx.lineDashOffset = -t * 170 * speed;
      ctx.beginPath(); ctx.moveTo(b.cx, hor); ctx.lineTo(b.cx, b.y + b.h); ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case "timecode": {
      const fake: Spec = { id: "ov-tc", type: "spectrum", name: "tc", visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 1, colorA: C(0), colorB: C(0), bars: 1, maxHeight: 0.5, gap: 0, glow: p.glow ?? 0.7, style: "timecode", viz: { mode: p.mode ?? "up", format: "cs", size: (p.size ?? 0.5) * 10, align: "center" } } as Spec;
      drawTimecodeViz(ctx, fake, b.w, b.h, { levels: [], bass: f.bass, low: f.bass, mid: f.mid, high: f.high, level: f.loud, beat: 0, hits: f.hit, progress: 0 }, t, colors);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}
