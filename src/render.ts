import type {
  AnimProp,
  AudioFeatureName,
  Item,
  ReactorBinding,
  Scene,
  SceneEffect,
} from "./types";
import { drawExtraVisualizer, drawOverlayFx } from "./visualizers";

/**
 * Kompozisyonu kareye çizer: sahne sahne, katman katman.
 * Katman efektleri katman izole uygulanır; sahne efektleri sahnenin üstüne.
 * Reaktörler ses özelliklerine göre özellik değerlerini sürer
 * (öncelik: baz değer < otomasyon < reaktör).
 * Display/efekt katalogları Astrofox'tan (MIT) beslenir. Bkz. docs/astrofox-adopted.md
 */

export interface AudioFeatures {
  /** 256 bin log-ölçekli seviye (0..1) */
  levels: number[];
  /** işaretli dalga formu (-1..1) */
  waveform: number[];
  bass: number;
  low: number;
  mid: number;
  high: number;
  rms: number;
  level: number;
  /** Beat darbesi (0..1, beat grid'den) */
  beat: number;
  /** Vuruş (onset) şiddeti (0..1) */
  hits: number;
  /** Kick tahmini (en düşük bantlar) */
  kick: number;
  /** Snare tahmini (orta bantlar) */
  snare: number;
  /** Hi-hat tahmini (en yüksek bantlar) */
  hat: number;
  /** Şarkıda ilerleme 0..1 */
  progress: number;
  songPeaks?: number[];
  waveformScroll?: number[];
}

export function computeFeatures(
  levels: number[],
  waveform: number[],
  extras?: { beat?: number; hits?: number; progress?: number; songPeaks?: number[]; waveformScroll?: number[] },
): AudioFeatures {
  const avg = (arr: number[], from: number, to: number) => {
    const slice = arr.slice(from, Math.max(from + 1, to));
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : 0;
  };
  const bass = avg(levels, 0, 12);
  const low = avg(levels, 0, 32);
  const mid = avg(levels, 32, 128);
  const high = avg(levels, 128, levels.length);
  const level = avg(levels, 0, levels.length);
  let rms = 0;
  if (waveform.length) {
    let sum = 0;
    for (const v of waveform) sum += v * v;
    rms = Math.sqrt(sum / waveform.length);
  }
  const kick = Math.min(1.2, avg(levels, 0, 6) * 1.35);
  const snare = Math.min(1.2, avg(levels, 36, 96) * (1.1 - bass * 0.5));
  const hat = Math.min(1.2, avg(levels, Math.max(160, levels.length - 48), levels.length) * 1.5);
  return {
    levels, waveform, bass, low, mid, high, rms, level,
    beat: extras?.beat ?? 0,
    hits: extras?.hits ?? 0,
    kick, snare, hat,
    progress: extras?.progress ?? 0,
    songPeaks: extras?.songPeaks,
    waveformScroll: extras?.waveformScroll,
  };
}

/** Tepki eğrisi uygular: linear / smooth (smoothstep) / pulse (eşik üstü darbe). */
export function applyCurve(v: number, curve?: string): number {
  const x = Math.max(0, Math.min(1, v));
  if (curve === "smooth") return x * x * (3 - 2 * x);
  if (curve === "pulse") return Math.max(0, Math.min(1, (x - 0.45) * 2.2));
  return x;
}

export function evalAnim(item: Item, prop: AnimProp, base: number, time: number): number {
  const track = item.automation?.[prop];
  if (!track || track.length === 0) return base;
  const keys = [...track].sort((a, b) => a.t - b.t);
  if (time <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (time >= last.t) return last.v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (time >= a.t && time <= b.t) {
      const span = Math.max(1e-6, b.t - a.t);
      let u = (time - a.t) / span;
      const easing = b.easing ?? a.easing ?? "linear";
      if (easing === "smooth") u = u * u * (3 - 2 * u);
      return a.v + (b.v - a.v) * u;
    }
  }
  return base;
}

/** Reaktör bağı: ses özelliği 0..1 → değer min..max aralığına eşlenir. */
export function evalReactor(
  binding: ReactorBinding | undefined,
  features: AudioFeatures,
): number | null {
  if (!binding || binding.enabled === false) return null;
  const v = applyCurve(features[binding.feature as AudioFeatureName] ?? 0, binding.curve);
  return binding.min + (binding.max - binding.min) * v;
}

/** Baz değeri otomasyon + reaktör sırasıyla işler. */
function effectiveValue(
  item: Item,
  prop: AnimProp,
  time: number,
  features: AudioFeatures,
): number {
  const base = (item[prop] as number | undefined) ?? 0;
  const auto = evalAnim(item, prop, base, time);
  const reacted = evalReactor(item.reactors?.[prop], features);
  return reacted !== null ? reacted : auto;
}

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  scenes: Scene[],
  w: number,
  h: number,
  features: AudioFeatures,
  images: Map<string, HTMLImageElement>,
  videos: Map<string, HTMLVideoElement>,
  time: number,
  bg?: { colors: string[]; direction: string } | null,
): void {
  ctx.save();
  if (bg && bg.colors && bg.colors.length) {
    let g: CanvasGradient;
    if (bg.direction === "radial") g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.75);
    else if (bg.direction === "to-right") g = ctx.createLinearGradient(0, 0, w, 0);
    else if (bg.direction === "diagonal") g = ctx.createLinearGradient(0, 0, w, h);
    else g = ctx.createLinearGradient(0, 0, 0, h);
    bg.colors.forEach((c, i) => g.addColorStop(bg.colors.length === 1 ? 0 : i / (bg.colors.length - 1), c));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = "#05060a";
  }
  ctx.fillRect(0, 0, w, h);

  // 1) Tüm katmanların baz etkin değerleri (otomasyon + reaktör)
  type EffVals = Record<AnimProp, number>;
  const effMap = new Map<string, EffVals>();
  const baseMap = new Map<string, EffVals>();
  for (const scene of scenes) {
    for (const rawItem of scene.items) {
      effMap.set(rawItem.id, {
        opacity: effectiveValue(rawItem, "opacity", time, features),
        x: effectiveValue(rawItem, "x", time, features),
        y: effectiveValue(rawItem, "y", time, features),
        scale: effectiveValue(rawItem, "scale", time, features),
        rotation: effectiveValue(rawItem, "rotation", time, features),
      });
      baseMap.set(rawItem.id, {
        opacity: rawItem.opacity,
        x: rawItem.x,
        y: rawItem.y,
        scale: rawItem.scale,
        rotation: rawItem.rotation ?? 0,
      });
    }
  }
  // 2) Katman bağlantıları: kaynak değişimi hedefe göreli taşınır.
  // Her tur baz değerlerden yeniden kurulur; zincirler (A→B→C) tur başına bir halka ilerler.
  const cloneEff = (m: Map<string, EffVals>) =>
    new Map([...m.entries()].map(([k, v]) => [k, { ...v }]));
  const baseEffMap = cloneEff(effMap);
  let prevEff = cloneEff(effMap);
  for (let pass = 0; pass < 2; pass++) {
    const nextEff = cloneEff(baseEffMap);
    for (const scene of scenes) {
      for (const rawItem of scene.items) {
        if (!rawItem.links?.length) continue;
        const srcPrev = prevEff.get(rawItem.id);
        const srcBase = baseMap.get(rawItem.id);
        if (!srcPrev || !srcBase) continue;
        for (const link of rawItem.links) {
          const tgtEff = nextEff.get(link.targetId);
          if (!tgtEff) continue;
          for (const prop of link.properties) {
            if (prop === "scale") {
              const ratio = srcBase.scale > 0 ? srcPrev.scale / srcBase.scale : 1;
              tgtEff.scale = Math.max(0.05, tgtEff.scale * ratio);
            } else {
              tgtEff[prop] += srcPrev[prop] - srcBase[prop];
            }
          }
          if (tgtEff.opacity < 0) tgtEff.opacity = 0;
        }
      }
    }
    effMap.clear();
    for (const [k, v] of nextEff) effMap.set(k, v);
    prevEff = nextEff;
  }

  for (const scene of scenes) {
    if (!scene.visible) continue;
    const sceneReacted = evalReactor(scene.reactors?.opacity, features);
    const sceneOpacity = sceneReacted !== null ? sceneReacted : scene.opacity;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, sceneOpacity));
    // Çıkış geçişi haritası: transitionIn'li klibin önceki komşusu bitişte dışarı sürülür
    const transOut = new Map<string, { type: string; dur: number; dir?: string }>();
    for (const it of scene.items) {
      if (!it.transitionIn || !(it.len ?? 0) || it.transitionIn.dur <= 0) continue;
      const inP = it.inPoint ?? 0;
      let best: Item | null = null;
      let bestEnd = -1;
      for (const cand of scene.items) {
        if (cand.id === it.id || !(cand.len ?? 0)) continue;
        const end = (cand.inPoint ?? 0) + (cand.len as number);
        if (Math.abs(end - inP) <= 0.6 && end > bestEnd) { best = cand; bestEnd = end; }
      }
      if (best) transOut.set(best.id, it.transitionIn);
    }
    for (const rawItem of scene.items) {
      if (!rawItem.visible) continue;
      const eff = effMap.get(rawItem.id)!;
      const item: Item = { ...rawItem, ...eff };
      // Zamanlama penceresi (In/Len) + fade-in
      let alphaF = 1;
      const inP = item.inPoint ?? 0;
      const lenV = item.len ?? 0;
      if (lenV > 0) {
        if (time < inP || time >= inP + lenV) continue;
        if (item.enterFade && time - inP < 0.5) alphaF = Math.max(0, (time - inP) / 0.5);
      }
      // Reaction kartları + motion'lar + geçişler
      const mods = computeItemMods(item, time, features, transOut.get(item.id));
      item.x += mods.dx;
      item.y += mods.dy;
      item.scale = Math.max(0.01, item.scale * mods.scale);
      item.rotation = (item.rotation ?? 0) + mods.rot;
      alphaF *= mods.alpha;
      (item as unknown as { _sx?: number; _sy?: number })._sx = mods.scaleX;
      (item as unknown as { _sy?: number })._sy = mods.scaleY;
      const itemEffects = (item.effects ?? []).filter((e) => e.visible).map((e) => (mods.fxScale !== 1 ? { ...e, intensity: Math.max(0, Math.min(2, e.intensity * mods.fxScale)) } : e));
      // Medya Look parametreleri (reaktörlü olabilir) sentetik efekt olarak uygulanır
      const lookVal = (key: "glow" | "liquid" | "rgb" | "blur", base: number): number => {
        if (item.type !== "image" && item.type !== "video") return base;
        const b = item.lookReacts?.[key];
        const v = b ? evalReactor(b, features) : null;
        return v ?? base;
      };
      const synth: SceneEffect[] = [];
      if (item.type === "image" || item.type === "video") {
        const g = Math.max(0, Math.min(1, lookVal("glow", item.glowFx ?? 0)));
        if (g > 0.01) synth.push({ id: "look-glow", type: "bloom", name: "Glow", visible: true, intensity: g });
        const r = Math.max(0, Math.min(1, lookVal("rgb", item.rgbSplit ?? 0)));
        if (r > 0.01) synth.push({ id: "look-rgb", type: "rgbshift", name: "RGB split", visible: true, intensity: r });
        const lq = Math.max(0, Math.min(1, lookVal("liquid", item.liquidWarp ?? 0)));
        if (lq > 0.01) synth.push({ id: "look-liquid", type: "distortion", name: "Liquid warp", visible: true, intensity: lq });
        const bl = Math.max(0, Math.min(1, lookVal("blur", item.blurFx ?? 0)));
        if (bl > 0.01) synth.push({ id: "look-blur", type: "blur", name: "Blur", visible: true, intensity: bl });
      }
      const blendOp = (item.blend ?? "normal") as GlobalCompositeOperation;
      if (itemEffects.length > 0 || synth.length > 0) {
        // Katmanı izole çiz, efektleri ona uygula, sonra bas
        const iso = ensureItemCanvas(w, h);
        const ictx = iso.getContext("2d");
        if (ictx) {
          ictx.clearRect(0, 0, w, h);
          drawItemContents(ictx, item, w, h, features, images, videos, time);
          applyEffects(ictx, itemEffects, w, h, time, features);
          if (synth.length) applyEffects(ictx, synth, w, h, time, features);
          ctx.save();
          if (mods.clip) applyClipPath(ctx, mods.clip, item, w, h);
          if (mods.blur > 0.1) ctx.filter = `blur(${mods.blur.toFixed(1)}px)`;
          ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity)) * alphaF;
          ctx.globalCompositeOperation = blendOp;
          ctx.drawImage(iso, 0, 0);
          ctx.filter = "none";
          ctx.restore();
        }
      } else {
        ctx.save();
        if (mods.clip) applyClipPath(ctx, mods.clip, item, w, h);
        if (mods.blur > 0.1) ctx.filter = `blur(${mods.blur.toFixed(1)}px)`;
        ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity)) * alphaF;
        ctx.globalCompositeOperation = blendOp;
        drawItemContents(ctx, item, w, h, features, images, videos, time);
        ctx.filter = "none";
        ctx.restore();
      }
      if (mods.flash && mods.flash.alpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = clamp01(mods.flash.alpha);
        ctx.fillStyle = mods.flash.color;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
    const fxWhole = (scene.effects ?? []).filter((e) => !(e.applyTo && e.applyTo.length));
    const fxLinked = (scene.effects ?? []).filter((e) => e.applyTo && e.applyTo.length);
    applyEffects(ctx, fxWhole, w, h, time, features);
    // "Apply to" işaretli efektler: yalnız işaretli katmanların piksellerine grup olarak
    for (const fx of fxLinked) {
      if (!fx.visible) continue;
      const iso = ensureItemCanvas(w, h);
      const ictx = iso.getContext("2d");
      if (!ictx) continue;
      ictx.clearRect(0, 0, w, h);
      for (const rawItem of scene.items) {
        if (!rawItem.visible || !(fx.applyTo as string[]).includes(rawItem.id)) continue;
        const iIn = rawItem.inPoint ?? 0;
        const iLen = rawItem.len ?? 0;
        if (iLen > 0 && (time < iIn || time >= iIn + iLen)) continue;
        const eff = effMap.get(rawItem.id);
        const it2: Item = { ...rawItem, ...(eff ?? {}) };
        drawItemContents(ictx, it2, w, h, features, images, videos, time);
      }
      applyEffects(ictx, [fx], w, h, time, features);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fx.opacity ?? 1));
      if (fx.blendMode && fx.blendMode !== "normal") ctx.globalCompositeOperation = fx.blendMode as GlobalCompositeOperation;
      ctx.drawImage(iso, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.restore();
}

let _itemIso: HTMLCanvasElement | null = null;
function ensureItemCanvas(w: number, h: number): HTMLCanvasElement {
  if (!_itemIso) _itemIso = document.createElement("canvas");
  if (_itemIso.width !== w || _itemIso.height !== h) {
    _itemIso.width = w;
    _itemIso.height = h;
  }
  return _itemIso;
}

function drawItemContents(
  ctx: CanvasRenderingContext2D,
  item: Item,
  w: number,
  h: number,
  features: AudioFeatures,
  images: Map<string, HTMLImageElement>,
  videos: Map<string, HTMLVideoElement>,
  time: number,
): void {
  ctx.save();
  const rotDeg = item.type === "background" ? 0 : (item.rotation ?? 0) +
    (item.spinRpm != null ? item.spinRpm * 6 * time : item.spin ? time * 36 : 0);
  const _sx = (item as unknown as { _sx?: number })._sx ?? 1;
  const _sy = (item as unknown as { _sy?: number })._sy ?? 1;
  const _fx = item.flipX ? -1 : 1;
  const _fy = item.flipY ? -1 : 1;
  if (rotDeg !== 0 || _sx !== 1 || _sy !== 1 || _fx !== 1 || _fy !== 1) {
    const cx = item.x * w;
    const cy = item.y * h;
    ctx.translate(cx, cy);
    if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
    if (_sx !== 1 || _sy !== 1 || _fx !== 1 || _fy !== 1) ctx.scale(_sx * _fx, _sy * _fy);
    ctx.translate(-cx, -cy);
  }
  switch (item.type) {
    case "background": {
      const bgColors = (item as unknown as { colors?: string[] }).colors;
      if (bgColors && bgColors.length) {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        bgColors.forEach((c, i) => g.addColorStop(bgColors.length === 1 ? 0 : i / (bgColors.length - 1), c));
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = item.color;
      }
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case "image": {
      const img = images.get(item.id);
      if (img) drawMedia(ctx, img, frameCloneMedia(item, w, h), w, h);
      break;
    }
    case "video": {
      const vid = videos.get(item.id);
      if (vid && vid.readyState >= 2) {
        drawMedia(ctx, vid, frameCloneMedia(item, w, h), w, h);
      }
      break;
    }
    case "spectrum":
      drawSpectrumV2(ctx, frameCloneSpectrum(item, w, h) as Parameters<typeof drawSpectrumV2>[1], w, h, features, time);
      break;
    case "overlay": {
      const box = itemBoxPx(item, w, h);
      drawOverlayFx(
        ctx, item.ovType, box,
        item.colors && item.colors.length ? item.colors : ["#ffffff"],
        { count: item.ovCount, size: item.ovSize, speed: item.ovSpeed, mode: item.ovMode, radius: item.ovRadius, height: item.ovHeight, glow: item.glow },
        { bass: features.bass, mid: features.mid, high: features.high, loud: (features.rms + features.level) / 2, hit: features.hits, kick: features.kick },
        time,
      );
      break;
    }
    case "logo": {
      const box = itemBoxPx(item, w, h);
      const d = Math.min(box.w, box.h);
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(box.cx, box.cy, d / 2, 0, Math.PI * 2);
      ctx.fill();
      const fontStr = (px: number) => `${item.italic ? "italic " : ""}${item.weight ?? 800} ${px.toFixed(1)}px ${item.fontFamily}`;
      let px = Math.max(6, d * (item.fontSize ?? 0.5) * 1.1);
      ctx.font = fontStr(px);
      try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${item.letterSpacing ?? 0}px`; } catch { /* yok say */ }
      const tw = ctx.measureText(item.text).width;
      if (tw > d * 0.86 && tw > 0) { px = (px * d * 0.86) / tw; ctx.font = fontStr(px); }
      ctx.fillStyle = item.textColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.text, box.cx, box.cy + px * 0.04);
      if (item.underline) {
        const w2 = ctx.measureText(item.text).width;
        ctx.strokeStyle = item.textColor;
        ctx.lineWidth = Math.max(1.5, px * 0.055);
        ctx.beginPath();
        ctx.moveTo(box.cx - w2 / 2, box.cy + px * 0.42);
        ctx.lineTo(box.cx + w2 / 2, box.cy + px * 0.42);
        ctx.stroke();
      }
      try { (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px"; } catch { /* yok say */ }
      break;
    }
    case "text": {
      const bass = features.bass;
      const base = item.fontSize * h * item.scale;
      let size = item.reactive ? base * (1 + bass * 0.1) : base;
      const fontStr = (px: number) => `${item.italic ? "italic " : ""}${item.weight ?? 800} ${px.toFixed(1)}px ${item.fontFamily}`;
      ctx.font = fontStr(size);
      try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${item.letterSpacing ?? 0}px`; } catch { /* yok say */ }
      const align = item.align ?? "center";
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      ctx.shadowColor = item.color;
      ctx.shadowBlur = item.textGlow != null ? Math.min(48, item.textGlow * 40) : item.reactive ? 24 * (0.5 + bass) : 10;
      ctx.fillStyle = item.color;
      const box = item.frame ? itemBoxPx(item, w, h) : null;
      const maxW = box ? box.w : w * 0.92;
      const measured = ctx.measureText(item.text).width;
      if (measured > maxW && measured > 0) {
        size = (size * maxW) / measured;
        ctx.font = fontStr(size);
      }
      const tx = box ? (align === "left" ? box.x : align === "right" ? box.x + box.w : box.cx) : item.x * w;
      const ty = box ? box.cy : item.y * h;
      if (box) {
        // Çerçeve genişliğine göre kelime kaydırma
        const words = item.text.split(/\s+/).filter(Boolean);
        const lines: string[] = [];
        let line = "";
        for (const word of words) {
          const trial = line ? `${line} ${word}` : word;
          if (ctx.measureText(trial).width > box.w && line) { lines.push(line); line = word; }
          else line = trial;
        }
        if (line || !lines.length) lines.push(line);
        const lh = size * 1.15;
        const startY = ty - ((lines.length - 1) * lh) / 2;
        lines.forEach((ln, i) => {
          const lx = align === "left" ? box.x : align === "right" ? box.x + box.w : box.cx;
          ctx.fillText(ln, lx, startY + i * lh);
        });
      } else {
        ctx.fillText(item.text, tx, ty);
      }
      if (item.underline) {
        const wLine = Math.min(maxW, ctx.measureText(item.text).width);
        const lx = align === "left" ? tx : align === "right" ? tx - wLine : tx - wLine / 2;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = Math.max(1.5, size * 0.055);
        ctx.beginPath();
        ctx.moveTo(lx, ty + size * 0.62);
        ctx.lineTo(lx + wLine, ty + size * 0.62);
        ctx.stroke();
      }
      try { (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px"; } catch { /* yok say */ }
      break;
    }
    case "shape": {
      const box = itemBoxPx(item, w, h);
      const bw = box.w, bh = box.h;
      if (item.gradientFill && item.colors && item.colors.length) {
        const g = ctx.createLinearGradient(box.x, box.y, box.x, box.y + bh);
        item.colors.forEach((c, i) => g.addColorStop(item.colors!.length === 1 ? 0 : i / (item.colors!.length - 1), c));
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = item.color;
      }
      ctx.shadowColor = item.color;
      ctx.shadowBlur = Math.min(32, (item as unknown as { glow?: number }).glow ?? 0);
      const rad = (item.round ?? 0) / 100 * Math.min(bw, bh);
      if (item.shape === "circle") {
        ctx.beginPath();
        ctx.arc(box.cx, box.cy, Math.min(bw, bh) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.shape === "ellipse") {
        ctx.beginPath();
        ctx.ellipse(box.cx, box.cy, bw / 2, bh / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        roundRectPath(ctx, box.x, box.y, bw, bh, item.shape === "rounded" ? Math.max(rad, Math.min(bw, bh) * 0.18) : rad);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Spectrum v2 (WaveMotion tarzı genişletilmiş kontroller)
// ---------------------------------------------------------------------------

const _smoothMap = new Map<string, Float32Array>();
function smoothForItem(id: string, levels: number[], reactivity: number): number[] {
  let prev = _smoothMap.get(id);
  if (!prev || prev.length !== levels.length) {
    prev = new Float32Array(levels);
    _smoothMap.set(id, prev);
    return [...prev];
  }
  const decay = 1 - (Math.max(0, Math.min(100, reactivity)) / 100) * 0.92;
  const out = new Array(levels.length);
  for (let i = 0; i < levels.length; i++) {
    prev[i] = Math.max(levels[i], prev[i] * decay);
    out[i] = prev[i];
  }
  return out;
}

const _rgbCache = new Map<string, [number, number, number]>();
function rgbOf(ctx: CanvasRenderingContext2D, color: string): [number, number, number] {
  const hit = _rgbCache.get(color);
  if (hit) return hit;
  const prev = ctx.fillStyle;
  ctx.fillStyle = color;
  const n = String(ctx.fillStyle);
  ctx.fillStyle = prev;
  let rgb: [number, number, number] = [255, 255, 255];
  const hex = n.match(/^#([0-9a-f]{6})$/i);
  const nums = n.match(/[\d.]+/g);
  if (hex) {
    const v = parseInt(hex[1], 16);
    rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  } else if (nums && nums.length >= 3) {
    rgb = [Number(nums[0]), Number(nums[1]), Number(nums[2])];
  }
  _rgbCache.set(color, rgb);
  return rgb;
}

function lerpStops(
  ctx: CanvasRenderingContext2D,
  stops: string[],
  t: number,
): string {
  const clamped = Math.max(0, Math.min(1, t));
  const pos = clamped * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const f = pos - i;
  const a = rgbOf(ctx, stops[i]);
  const b = rgbOf(ctx, stops[i + 1]);
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return `rgb(${r},${g},${bl})`;
}

/** Tek rengi hue döndürme + parlaklık ile çevirir (ctx.filter yerine, ucuz). */
function shiftColor(
  ctx: CanvasRenderingContext2D,
  color: string,
  hueDeg: number,
  bright: number,
): string {
  let [r, g, b] = rgbOf(ctx, color);
  if (bright !== 1) {
    r = Math.max(0, Math.min(255, Math.round(r * bright)));
    g = Math.max(0, Math.min(255, Math.round(g * bright)));
    b = Math.max(0, Math.min(255, Math.round(b * bright)));
  }
  if (hueDeg) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const mx = Math.max(rn, gn, bn), mn = Math.min(rn, gn, bn);
    const l = (mx + mn) / 2;
    const d = mx - mn;
    let hDeg = 0;
    if (d > 1e-6) {
      if (mx === rn) hDeg = ((gn - bn) / d) % 6;
      else if (mx === gn) hDeg = (bn - rn) / d + 2;
      else hDeg = (rn - gn) / d + 4;
      hDeg *= 60;
      if (hDeg < 0) hDeg += 360;
    }
    const s = d < 1e-6 ? 0 : l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    hDeg = (hDeg + hueDeg + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hDeg / 60) % 2) - 1));
    const m = l - c / 2;
    let rr = 0, gg = 0, bb = 0;
    if (hDeg < 60) { rr = c; gg = x; }
    else if (hDeg < 120) { rr = x; gg = c; }
    else if (hDeg < 180) { gg = c; bb = x; }
    else if (hDeg < 240) { gg = x; bb = c; }
    else if (hDeg < 300) { rr = x; bb = c; }
    else { rr = c; bb = x; }
    r = Math.round((rr + m) * 255);
    g = Math.round((gg + m) * 255);
    b = Math.round((bb + m) * 255);
  }
  return `rgb(${r},${g},${b})`;
}

/**
 * Hue/intensity için durak renklerini çevirir. ctx.filter kullanmak
 * WebView2'de kareyi kilitler; renkleri JS'de çevirmek neredeyse bedava.
 * Değerler quantize edilir ki gradient cache anahtarları sürüklerken patlamasın.
 */
function transformedStops(
  ctx: CanvasRenderingContext2D,
  stops: string[],
  hue: number,
  inten: number,
): string[] {
  const hQ = Math.round(hue / 5) * 5;
  const iQ = Math.round(inten * 20) / 20;
  if (!hQ && iQ === 1) return stops;
  return stops.map((c) => shiftColor(ctx, c, hQ, iQ));
}

/** Path2D'ye yuvarlak köşeli dikdörtgen ekler (tek shadow geçişi için). */
function addRoundRectPath(
  p: Path2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + rr, y);
  p.lineTo(x + w - rr, y);
  p.quadraticCurveTo(x + w, y, x + w, y + rr);
  p.lineTo(x + w, y + h - rr);
  p.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  p.lineTo(x + rr, y + h);
  p.quadraticCurveTo(x, y + h, x, y + h - rr);
  p.lineTo(x, y + rr);
  p.quadraticCurveTo(x, y, x + rr, y);
  p.closePath();
}

function stopsGradient(
  ctx: CanvasRenderingContext2D,
  stops: string[],
  x0: number, y0: number, x1: number, y1: number,
  key: string,
): CanvasGradient {
  return cachedGradient(key, () => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c));
    return g;
  });
}

type SpectrumItemW2 = Extract<Item, { type: "spectrum" }>;

function drawSpectrumV2(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW2,
  w: number,
  h: number,
  features: AudioFeatures,
  time: number,
): void {
  const rawStops = item.colors && item.colors.length >= 2 ? item.colors : [item.colorA, item.colorB];
  const pr = (
    key: keyof NonNullable<SpectrumItemW2["paramReacts"]>,
    base: number,
    defMin: number,
    defMax: number,
  ): number => {
    const b = item.paramReacts?.[key];
    if (!b || b.enabled === false) return base;
    const v = applyCurve(features[b.feature] ?? 0, b.curve);
    const mn = b.min ?? defMin;
    const mx = b.max ?? defMax;
    return mn + (mx - mn) * v;
  };
  const gap = pr("gap", item.gap, 0, 0.9);
  const glowPx = Math.min(48, pr("glow", item.glow, 0, 40) * (pr("glowSize", item.glowSize ?? 1, 0.2, 3) || 1));
  const hue = pr("hue", item.hue ?? 0, -180, 180);
  const sens = pr("sensitivity", item.sensitivity ?? 1, 0.2, 3);
  const inten = pr("intensity", item.intensity ?? 1, 0, 2);
  // Hue/parlaklık ctx.filter yerine renklerde uygulanır (filter kareyi kilitler)
  const stops = transformedStops(ctx, rawStops, hue, inten);
  const roundness = pr("roundness", item.roundness ?? -1, 0, 1);
  const minHpx = pr("minHeight", item.minHeight ?? 0, 0, 0.4) * h * item.scale;
  const outline = pr("outline", item.outline ?? 0, 0, 1);
  const cap = item.cap ?? "none";
  const horizontal = item.gradientMode === "horizontal";

  let levels = features.levels;
  if (item.dataMode === "song" && features.songPeaks?.length) levels = features.songPeaks;
  if (item.reactivity !== undefined) levels = smoothForItem(item.id, levels, item.reactivity);
  let scaled = levels.map((v) => Math.max(0, Math.min(1, v * sens)));
  if (item.freqRange === "low" && item.dataMode !== "song") scaled = scaled.slice(0, 118);

  const areaW = w * 0.92 * item.scale;
  const x0 = item.x * w - areaW / 2;
  const baseline = item.y * h;
  const maxH = h * item.maxHeight * item.scale;
  const barGapPx = ((areaW / item.bars) * gap) / 2;
  const barW = Math.max(1, areaW / item.bars - barGapPx * 2);
  const radiusFor = (bw: number, bh: number) =>
    roundness < 0 ? Math.min(6, bw / 2, bh / 2) : Math.min(bw / 2, bh / 2) * roundness;
  const vertGrad = () =>
    stopsGradient(ctx, stops, 0, baseline - maxH, 0, baseline,
      `v2v:${item.id}:${w}x${h}:${Math.round(baseline / 4)}:${Math.round(maxH / 4)}:${stops.join(",")}`);
  const barColor = (i: number) => (horizontal ? lerpStops(ctx, stops, item.bars > 1 ? i / (item.bars - 1) : 0.5) : vertGrad());
  const applyFill = (i: number) => {
    ctx.fillStyle = horizontal ? barColor(i) : vertGrad();
    ctx.shadowBlur = 0;
  };
  const drawCap = (bx: number, top: number, bw: number, i: number) => {
    if (cap === "none") return;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = horizontal ? barColor(i) : stops[0];
    if (cap === "segment") {
      const ch = Math.max(2, bw * 0.3);
      ctx.fillRect(bx, top - ch - 3, bw, ch);
    } else {
      ctx.beginPath();
      ctx.arc(bx + bw / 2, top - 3 - bw * 0.22, Math.max(1.2, bw * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  ctx.save();
  // NOT: hue/intensity artık stops içinde JS ile uygulanıyor.
  // ctx.filter bu yolda kullanılmaz — her karede tüm katmanı filtrelemek
  // WebView2/GPU yolunda kareyi kilitliyordu.

  switch (item.style) {
    case "bars":
    case "mirror":
    case "skyline": {
      // Geometriyi önce hesapla; glow'u tek Path2D shadow geçişiyle çiz
      // (bar başına shadowBlur, kare süresini katlıyordu).
      const geoms: { bx: number; by: number; bh: number }[] = [];
      for (let i = 0; i < item.bars; i++) {
        const v = sampleLevel(scaled, i, item.bars);
        const bh = Math.max(minHpx, 3, v * maxH);
        const bx = x0 + (i * areaW) / item.bars + barGapPx;
        geoms.push({ bx, by: item.style === "mirror" ? baseline - bh / 2 : baseline - bh, bh });
      }
      if (glowPx > 0.5) {
        const glowPath = new Path2D();
        for (const g of geoms) addRoundRectPath(glowPath, g.bx, g.by, barW, g.bh, radiusFor(barW, g.bh));
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = stops[0];
        ctx.shadowColor = stops[0];
        ctx.shadowBlur = glowPx;
        ctx.fill(glowPath);
        ctx.restore();
      }
      for (let i = 0; i < item.bars; i++) {
        const v = sampleLevel(scaled, i, item.bars);
        const bh = Math.max(minHpx, 3, v * maxH);
        const bx = x0 + (i * areaW) / item.bars + barGapPx;
        ctx.globalAlpha = item.dataMode === "song" && item.bars > 1 && i / (item.bars - 1) > features.progress ? 0.35 : 1;
        applyFill(i);
        if (item.style === "mirror") {
          roundRectPath(ctx, bx, baseline - bh / 2, barW, bh, radiusFor(barW, bh));
        } else {
          roundRectPath(ctx, bx, baseline - bh, barW, bh, radiusFor(barW, bh));
        }
        ctx.fill();
        ctx.shadowBlur = 0;
        if (outline > 0) {
          ctx.strokeStyle = `rgba(255,255,255,${(outline * 0.85).toFixed(2)})`;
          ctx.lineWidth = outline * 3;
          roundRectPath(ctx, bx, item.style === "mirror" ? baseline - bh / 2 : baseline - bh, barW, bh, radiusFor(barW, bh));
          ctx.stroke();
        }
        if (item.style === "skyline" && bh > 24) {
          const rnd = seededRandom(i * 131 + 7);
          ctx.fillStyle = "rgba(255,233,168,0.85)";
          const cols = Math.max(1, Math.floor((barW - 4) / 7));
          const rows = Math.floor((bh - 10) / 9);
          for (let r2 = 0; r2 < rows; r2++) {
            for (let c2 = 0; c2 < cols; c2++) {
              if (rnd() > 1 - (item.windows ?? 0.55)) {
                ctx.fillRect(bx + 3 + c2 * 7, baseline - 8 - r2 * 9, 3, 4);
              }
            }
          }
        }
        drawCap(bx, item.style === "mirror" ? baseline - bh / 2 : baseline - bh, barW, i);
        ctx.globalAlpha = 1;
      }
      ctx.shadowBlur = 0;
      break;
    }
    case "dotted": {
      const dotR = item.dotSize != null
        ? Math.max(0.6, item.dotSize * Math.min(w, h))
        : Math.max(1.4, barW * 0.34);
      const step = dotR * 2.7;
      const maxDots = Math.max(1, Math.floor(maxH / step));
      // Tüm noktaları tek Path2D'de topla: glow tek shadow geçişi olur
      // (nokta başına shadow binlerce shadow demekti).
      const allDots = new Path2D();
      const perBar: { lit: number; bx: number }[] = [];
      for (let i = 0; i < item.bars; i++) {
        const v = sampleLevel(scaled, i, item.bars);
        const lit = Math.round(v * maxDots);
        const bx = x0 + (i * areaW) / item.bars + barGapPx + barW / 2;
        perBar.push({ lit, bx });
        for (let d = 0; d < lit; d++) allDots.arc(bx, baseline - dotR - d * step, dotR, 0, Math.PI * 2);
        if (item.dotMirror) {
          for (let d = 0; d < lit; d++) allDots.arc(bx, baseline + dotR + d * step, dotR, 0, Math.PI * 2);
        }
      }
      if (glowPx > 0.5) {
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = stops[0];
        ctx.shadowColor = stops[0];
        ctx.shadowBlur = glowPx;
        ctx.fill(allDots);
        ctx.restore();
      }
      if (horizontal) {
        perBar.forEach((b, i) => {
          if (b.lit === 0) return;
          const p = new Path2D();
          for (let d = 0; d < b.lit; d++) p.arc(b.bx, baseline - dotR - d * step, dotR, 0, Math.PI * 2);
          if (item.dotMirror) {
            for (let d = 0; d < b.lit; d++) p.arc(b.bx, baseline + dotR + d * step, dotR, 0, Math.PI * 2);
          }
          ctx.fillStyle = lerpStops(ctx, stops, item.bars > 1 ? i / (item.bars - 1) : 0.5);
          ctx.fill(p);
        });
      } else {
        ctx.fillStyle = vertGrad();
        ctx.fill(allDots);
      }
      ctx.shadowBlur = 0;
      break;
    }
    case "circular": {
      const cx = item.x * w;
      const cy = item.y * h;
      const radius = Math.min(w, h) * (item.radius ?? 0.22) * item.scale;
      const lineW = Math.max(1.5, (areaW / item.bars / 3) * (item.thickness ?? 1));
      const arcRad = ((item.arc ?? 360) * Math.PI) / 180;
      const spinRad = ((item.spinRpm ?? 0) * time * Math.PI * 2) / 60;
      const circAng = (i: number) => -Math.PI / 2 + (item.bars > 1 ? (i / (item.bars - 1)) * arcRad : arcRad / 2) + spinRad;
      ctx.lineCap = roundness >= 0.5 ? "round" : roundness > 0.05 ? "round" : "butt";
      // Glow: tüm çizgiler tek Path2D + tek shadow geçişi
      if (glowPx > 0.5) {
        const glowLines = new Path2D();
        for (let i = 0; i < item.bars; i++) {
          const ang = circAng(i);
          const len = 4 + sampleLevel(scaled, i, item.bars) * maxH * 0.6;
          glowLines.moveTo(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
          glowLines.lineTo(cx + Math.cos(ang) * (radius + len), cy + Math.sin(ang) * (radius + len));
        }
        ctx.save();
        ctx.strokeStyle = stops[0];
        ctx.lineWidth = lineW;
        ctx.shadowColor = stops[0];
        ctx.shadowBlur = glowPx;
        ctx.stroke(glowLines);
        ctx.restore();
      }
      for (let i = 0; i < item.bars; i++) {
        const ang = circAng(i);
        const v = sampleLevel(scaled, i, item.bars);
        const len = 4 + v * maxH * 0.6;
        ctx.strokeStyle = horizontal
          ? lerpStops(ctx, stops, i / Math.max(1, item.bars - 1))
          : stopsGradient(ctx, stops,
              cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius,
              cx + Math.cos(ang) * (radius + len), cy + Math.sin(ang) * (radius + len),
              `v2rad:${item.id}:${i}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(radius)}:${Math.round(len / 8) * 8}:${stops.join(",")}`);
        ctx.lineWidth = lineW;
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
        ctx.lineTo(cx + Math.cos(ang) * (radius + len), cy + Math.sin(ang) * (radius + len));
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      break;
    }
    case "radialwave": {
      const cx = item.x * w;
      const cy = item.y * h;
      const baseR = Math.min(w, h) * (item.radius ?? 0.24) * item.scale;
      const steps = Math.max(24, item.bars * 2);
      const arcRad = ((item.arc ?? 360) * Math.PI) / 180;
      const spinRad = ((item.spinRpm ?? 0) * time * Math.PI * 2) / 60;
      const rawR: number[] = [];
      for (let i = 0; i < steps; i++) {
        const v = sampleLevel(scaled, Math.min(item.bars - 1, Math.floor((i / steps) * item.bars)), item.bars);
        rawR.push(Math.max(4, baseR + v * maxH * 0.55));
      }
      const sm = Math.max(0, Math.min(1, item.smooth ?? 0));
      const pt = (i: number) => {
        const ang = -Math.PI / 2 + (steps > 1 ? (i / (steps - 1)) * arcRad : arcRad / 2) + spinRad;
        let r = rawR[i % steps];
        if (sm > 0) {
          const prev = rawR[(i - 1 + steps) % steps];
          const next = rawR[(i + 1) % steps];
          r = r + ((prev + next) / 2 - r) * sm;
        }
        return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r] as const;
      };
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const [x, y] = pt(i % steps);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if ((item.arc ?? 360) >= 359) ctx.closePath();
      if (item.fill !== false) {
        const [fr, fg, fb] = rgbOf(ctx, stops[stops.length - 1]);
        ctx.fillStyle = `rgba(${fr},${fg},${fb},${(item.fillOpacity ?? 0.2).toFixed(3)})`;
        ctx.fill();
      }
      ctx.strokeStyle = horizontal ? stops[0] : stopsGradient(ctx, stops, cx - baseR, cy, cx + baseR, cy,
        `v2rw:${item.id}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(baseR)}:${stops.join(",")}`);
      ctx.lineWidth = item.thickness != null ? Math.max(0.5, item.thickness * (h / 720)) : Math.max(2, maxH * 0.012);
      ctx.shadowColor = stops[0];
      ctx.shadowBlur = glowPx;
      ctx.stroke();
      ctx.shadowBlur = 0;
      break;
    }
    case "orb": {
      const cx = item.x * w;
      const cy = item.y * h;
      const R = Math.min(w, h) * (item.radius ?? 0.24) * item.scale * (1 + features.bass * 0.22);
      const grad = cachedGradient(
        `v2orb:${item.id}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(R / 4) * 4}:${stops.join(",")}`,
        () => {
          const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.1, cx, cy, R);
          stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c));
          return g;
        },
      );
      ctx.fillStyle = grad;
      ctx.shadowColor = stops[0];
      ctx.shadowBlur = Math.min(48, glowPx * 1.6);
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.beginPath();
      ctx.ellipse(cx - R * 0.35, cy - R * 0.38, R * 0.22, R * 0.13, -0.6, 0, Math.PI * 2);
      ctx.fill();
      if (item.echoRing) {
        const n = Math.max(0, Math.min(6, Math.round(item.echoCount ?? 2)));
        const spread = item.echoSpread ?? 0.12;
        ctx.strokeStyle = stops[0];
        for (let i = 1; i <= n; i++) {
          ctx.globalAlpha = Math.max(0.08, 0.5 / i);
          ctx.lineWidth = Math.max(1, R * 0.02);
          ctx.beginPath();
          ctx.arc(cx, cy, R * (1 + spread * i) * (1 + features.bass * 0.22), 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      break;
    }
    case "sphere": {
      const cx = item.x * w;
      const cy = item.y * h;
      const R = Math.min(w, h) * 0.26 * item.scale * (1 + features.bass * 0.06);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      const grad = cachedGradient(
        `v2sph:${item.id}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(R / 4) * 4}:${stops.join(",")}`,
        () => {
          const g = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R * 1.15);
          g.addColorStop(0, stops[0]);
          g.addColorStop(1, stops[stops.length - 1]);
          return g;
        },
      );
      ctx.fillStyle = grad;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      if (item.wireframe !== false) {
        const t2 = time * (item.speed ?? 1) + ((item.spinRpm ?? 0) * time) / 60;
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.lineWidth = 1.2;
        for (let k = 0; k < 5; k++) {
          const phase = (t2 * 0.22 + k * 0.2) % 1;
          const ry = Math.max(1.5, R * 0.95 * Math.abs(Math.sin(phase * Math.PI)));
          ctx.beginPath();
          ctx.ellipse(cx, cy + (phase - 0.5) * R * 0.5, R * 0.98, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (let k = 0; k < 3; k++) {
          const phase = (t2 * 0.3 + k / 3) % 1;
          const rx = Math.max(1.5, R * Math.abs(Math.cos(phase * Math.PI)));
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, R * 0.98, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.strokeStyle = stops[0];
      ctx.shadowColor = stops[0];
      ctx.shadowBlur = glowPx;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      break;
    }
    case "particles": {
      // Optimizasyon: nokta başına shadowBlur yerine ara tuvale çiz + tek blur geçişi
      const cx = item.x * w;
      const cy = item.y * h;
      const baseR = Math.min(w, h) * 0.16 * item.scale;
      const count = 150;
      if (!_particleCanvas) _particleCanvas = document.createElement("canvas");
      if (_particleCanvas.width !== w || _particleCanvas.height !== h) {
        _particleCanvas.width = w;
        _particleCanvas.height = h;
      }
      const pctx = _particleCanvas.getContext("2d");
      if (pctx) {
        pctx.clearRect(0, 0, w, h);
        const spinRad = ((item.spinRpm ?? 0) * time * Math.PI * 2) / 60;
        const sizeMul = item.thickness != null ? Math.max(0.3, item.thickness / 2.5) : 1;
        for (let i = 0; i < count; i++) {
          const hash = seededRandom(i * 97 + 3)();
          const ang = (i / count) * Math.PI * 2 + time * 0.05 * (item.speed ?? 1) + spinRad;
          const bin = Math.floor((i / count) * 256) % 256;
          const lvl = scaled[bin] ?? 0;
          const dist = baseR * (0.7 + hash * 0.5) + lvl * maxH * 0.8;
          const size = Math.max(0.7, (0.8 + lvl * 3.2) * (0.6 + hash) * sizeMul);
          pctx.fillStyle = horizontal ? lerpStops(pctx, stops, lvl) : stops[0];
          pctx.globalAlpha = 0.35 + lvl * 0.65;
          pctx.beginPath();
          pctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, size, 0, Math.PI * 2);
          pctx.fill();
        }
        pctx.globalAlpha = 1;
        if (glowPx > 0.5) {
          ctx.save();
          ctx.filter = `blur(${Math.min(24, glowPx * 0.5).toFixed(1)}px)`;
          ctx.globalAlpha = 0.55;
          ctx.drawImage(_particleCanvas, 0, 0);
          ctx.restore();
        }
        ctx.drawImage(_particleCanvas, 0, 0);
      }
      break;
    }
    case "neonwave":
    case "wave": {
      const pts: [number, number][] = [];
      const n = item.bars;
      for (let i = 0; i < n; i++) {
        const v = sampleLevel(scaled, i, n);
        pts.push([x0 + (i / (n - 1)) * areaW, baseline - Math.max(minHpx, 2, v * maxH)]);
      }
      if (pts.length >= 2) {
        const trace = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i][0] + pts[i + 1][0]) / 2;
            const yc = (pts[i][1] + pts[i + 1][1]) / 2;
            ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
          }
          ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        };
        if (item.style === "wave" && item.fill !== false) {
          ctx.save();
          trace();
          ctx.lineTo(x0 + areaW, baseline);
          ctx.lineTo(x0, baseline);
          ctx.closePath();
          const [fr, fg, fb] = rgbOf(ctx, stops[0]);
          const [lr, lg, lb] = rgbOf(ctx, stops[stops.length - 1]);
          const fillGrad = stopsGradient(ctx, stops, 0, baseline - maxH, 0, baseline,
            `v2wavefill:${item.id}:${Math.round(baseline / 4)}:${Math.round(maxH / 4)}:${stops.join(",")}`);
          ctx.fillStyle = fillGrad;
          ctx.globalAlpha = item.fillOpacity ?? 0.55;
          ctx.fill();
          ctx.globalAlpha = 1;
          void fr; void fg; void fb; void lr; void lg; void lb;
          ctx.restore();
        }
        const lineGrad = stopsGradient(ctx, stops, x0, 0, x0 + areaW, 0,
          `v2waveline:${item.id}:${Math.round(x0 / 4)}:${Math.round(areaW / 4)}:${stops.join(",")}`);
        const lw = item.thickness != null ? Math.max(0.5, item.thickness * (h / 720)) : Math.max(2, maxH * 0.012);
        if (item.style === "neonwave") {
          ctx.strokeStyle = stops[0];
          ctx.globalAlpha = 0.3;
          ctx.lineWidth = lw * 3.2;
          ctx.shadowColor = stops[0];
          ctx.shadowBlur = Math.min(48, glowPx * 2);
          trace();
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = lw;
        ctx.shadowColor = stops[0];
        ctx.shadowBlur = glowPx;
        trace();
        ctx.stroke();
        ctx.shadowBlur = 0;
        if (item.horizon) {
          ctx.save();
          ctx.globalAlpha = 0.5;
          ctx.strokeStyle = stops[0];
          ctx.lineWidth = Math.max(1, lw * 0.5);
          ctx.beginPath();
          ctx.moveTo(x0, baseline);
          ctx.lineTo(x0 + areaW, baseline);
          ctx.stroke();
          ctx.restore();
        }
        if (item.style === "neonwave" && (item.trails ?? 0) > 0) {
          const nTr = Math.min(8, Math.round(item.trails ?? 0));
          for (let gi = nTr; gi >= 1; gi--) {
            ctx.save();
            ctx.translate(0, gi * (item.trailSpread ?? 0.07) * h * 0.35);
            ctx.globalAlpha = Math.max(0.05, 0.3 / gi);
            ctx.strokeStyle = lineGrad;
            ctx.lineWidth = lw;
            trace();
            ctx.stroke();
            ctx.restore();
          }
        }
        if (item.mirrorWave) {
          ctx.save();
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = lineGrad;
          ctx.lineWidth = lw;
          ctx.beginPath();
          const mpts = pts.map(([px, py]) => [px, baseline + (baseline - py)] as [number, number]);
          ctx.moveTo(mpts[0][0], mpts[0][1]);
          for (let i = 1; i < mpts.length - 1; i++) {
            const xc = (mpts[i][0] + mpts[i + 1][0]) / 2;
            const yc = (mpts[i][1] + mpts[i + 1][1]) / 2;
            ctx.quadraticCurveTo(mpts[i][0], mpts[i][1], xc, yc);
          }
          ctx.lineTo(mpts[mpts.length - 1][0], mpts[mpts.length - 1][1]);
          ctx.stroke();
          ctx.restore();
        }
        if (item.style === "neonwave") {
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.lineWidth = Math.max(1, lw * 0.35);
          ctx.shadowBlur = 0;
          trace();
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
      }
      break;
    }
    case "nebula360":
    case "nebulakure":
    case "filament":
    case "gazbulutu":
    case "volumetrik":
    case "tunel":
    case "galaxy":
    case "blokfont":
    case "fisheye":
    case "cdjewel":
    case "applecd":
    case "timecode":
    case "terrain":
    case "drive":
    case "scope":
      drawExtraVisualizer(ctx, item, w, h, features, time, stops);
      break;
    case "waveform":
      drawWaveform(ctx, item, x0, baseline, areaW, maxH,
        item.dataMode === "scroll" && features.waveformScroll ? features.waveformScroll : features.waveform);
      break;
    case "ring":
      drawWaveRing(ctx, item, w, h, features.waveform);
      break;
  }
  ctx.restore();
}

/** Medya: daire kırpma + ayna yansıması destekli çizim. */
function drawMedia(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLVideoElement,
  item: Item,
  w: number,
  h: number,
): void {
  const iw = (img as HTMLVideoElement).videoWidth || (img as HTMLImageElement).naturalWidth;
  const ih = (img as HTMLVideoElement).videoHeight || (img as HTMLImageElement).naturalHeight;
  if (!iw || !ih) return;
  const cx = item.x * w;
  const cy = item.y * h;
  const fitSize = Math.min(w, h) * item.scale;
  const ratio = iw / ih;
  const fitMode = (item.type === "image" || item.type === "video") ? (item.fit ?? "fit") : "fit";
  const frameW = (item.type === "image" || item.type === "video") ? item.frameW : undefined;
  const frameH = (item.type === "image" || item.type === "video") ? item.frameH : undefined;
  const hasFrame = frameW != null || frameH != null;
  // Çerçeve boyutu (transform kutusu); içerik Fit moduna göre içine yerleşir
  let dw = frameW != null ? frameW * w : fitSize;
  let dh = frameH != null ? frameH * h : fitSize / ratio;
  if (!hasFrame) {
    if (fitMode === "stretch" || fitMode === "fill") {
      dw = fitSize;
      dh = fitSize;
    } else if (dh > h * 1.2) {
      dh = h * 1.2;
      dw = dh * ratio;
    }
  }
  const dx = cx - dw / 2;
  const dy = cy - dh / 2;
  // İçerik yerleşimi (çerçevenin içinde)
  let crop: { sx: number; sy: number; sw: number; sh: number } | null = null;
  let idx = dx;
  let idy = dy;
  let idw = dw;
  let idh = dh;
  if (fitMode === "fill") {
    const sc = Math.max(dw / iw, dh / ih);
    const sw = dw / sc;
    const sh = dh / sc;
    crop = { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
  } else if (fitMode === "fit") {
    const s = Math.min(dw / iw, dh / ih);
    idw = iw * s;
    idh = ih * s;
    idx = cx - idw / 2;
    idy = cy - idh / 2;
  }
  // stretch: içerik = çerçevenin tamamı (idx/idy/idw/idh zaten öyle)
  const shapeMode = (item.type === "image" || item.type === "video") ? item.shapeMode : undefined;
  const clipMedia = () => {
    const roundPct = shapeMode === "circle" || shapeMode === "record" ? 50
      : shapeMode === "rounded" ? (item.round ?? 6)
      : shapeMode === "rect" ? 0
      : item.circle ? 50 : (item.round ?? 0);
    if (roundPct >= 50) {
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(dw, dh) / 2, 0, Math.PI * 2);
      ctx.clip();
    } else if (roundPct > 0) {
      roundRectPath(ctx, dx, dy, dw, dh, (Math.min(dw, dh) * roundPct) / 100);
      ctx.clip();
    }
  };
  const hasClip = shapeMode === "circle" || shapeMode === "record" || shapeMode === "rounded" ||
    item.circle || (item.round ?? 0) > 0;
  const drawSourced = () => {
    if (crop) ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, idx, idy, idw, idh);
    else ctx.drawImage(img, idx, idy, idw, idh);
  };
  const drawOnce = () => {
    if (hasClip) {
      ctx.save();
      clipMedia();
      drawSourced();
      ctx.restore();
    } else {
      drawSourced();
    }
  };
  drawOnce();
  if (shapeMode === "record") {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = Math.max(1.5, dh * 0.03);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(dw, dh) / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(dw, dh) * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (item.mirror) {
    const bottom = cy + dh / 2;
    const reflH = dh * 0.62;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, bottom, dw, reflH);
    ctx.clip();
    ctx.translate(0, 2 * bottom);
    ctx.scale(1, -1);
    ctx.globalAlpha *= 0.32;
    // Kırpma (daire/round) yansıma için de geçerli — clip, CTM ile yansır
    if (hasClip) {
      ctx.save();
      clipMedia();
      drawSourced();
      ctx.restore();
    } else {
      drawSourced();
    }
    ctx.restore();
    const fade = ctx.createLinearGradient(0, bottom, 0, bottom + reflH);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(1, "rgba(0,0,0,0.92)");
    ctx.fillStyle = fade;
    ctx.fillRect(dx, bottom, dw, reflH);
  }
}

// ---------------------------------------------------------------------------
// Display stilleri
// ---------------------------------------------------------------------------

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/** Kare başına gradient üretmek pahalı; geometri anahtarıyla cache'le. */
const _gradCache = new Map<string, CanvasGradient>();
function cachedGradient(key: string, make: () => CanvasGradient): CanvasGradient {
  const hit = _gradCache.get(key);
  if (hit) return hit;
  if (_gradCache.size > 800) _gradCache.clear();
  const g = make();
  _gradCache.set(key, g);
  return g;
}

function sampleLevel(levels: number[], i: number, count: number): number {
  const n = levels.length;
  if (n === 0) return 0;
  const from = Math.floor((i / count) * n);
  const to = Math.max(from + 1, Math.floor(((i + 1) / count) * n));
  let m = 0;
  for (let k = from; k < to && k < n; k++) m = Math.max(m, levels[k]);
  return m;
}

type SpectrumItemW = Extract<Item, { type: "spectrum" }>;

function drawSpectrum(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW,
  w: number,
  h: number,
  levels: number[],
  waveform: number[],
): void {
  const areaW = w * 0.92 * item.scale;
  const x0 = item.x * w - areaW / 2;
  const baseline = item.y * h;
  const maxH = h * item.maxHeight * item.scale;

  if (item.style === "circular") {
    drawRadial(ctx, item, w, h, levels);
    return;
  }
  if (item.style === "wave") {
    drawWaveSpectrum(ctx, item, x0, baseline, areaW, maxH, levels);
    return;
  }
  if (item.style === "waveform") {
    drawWaveform(ctx, item, x0, baseline, areaW, maxH, waveform);
    return;
  }
  if (item.style === "ring") {
    drawWaveRing(ctx, item, w, h, waveform);
    return;
  }

  const gapPx = ((areaW / item.bars) * item.gap) / 2;
  const barW = areaW / item.bars - gapPx * 2;
  const grad = cachedGradient(
    `bars:${item.id}:${w}x${h}:${Math.round(baseline / 4)}:${Math.round(maxH / 4)}:${item.colorA}:${item.colorB}`,
    () => {
      const g = ctx.createLinearGradient(0, baseline - maxH, 0, baseline);
      g.addColorStop(0, item.colorA);
      g.addColorStop(1, item.colorB);
      return g;
    },
  );
  ctx.fillStyle = grad;
  ctx.shadowColor = item.colorA;
  ctx.shadowBlur = Math.min(32, item.glow);
  for (let i = 0; i < item.bars; i++) {
    const v = sampleLevel(levels, i, item.bars);
    const bh = Math.max(3, v * maxH);
    const bx = x0 + (i * areaW) / item.bars + gapPx;
    roundRectPath(ctx, bx, baseline - bh, barW, bh, Math.min(6, barW / 2));
    ctx.fill();
  }
}

function drawRadial(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW,
  w: number,
  h: number,
  levels: number[],
): void {
  const cx = item.x * w;
  const cy = item.y * h;
  const radius = Math.min(w, h) * 0.22 * item.scale;
  const maxH = h * item.maxHeight * item.scale;
  const lineW = Math.max(2, (w * 0.92 * item.scale) / item.bars / 3);
  ctx.lineCap = "round";
  for (let i = 0; i < item.bars; i++) {
    const frac = i / item.bars;
    const ang = frac * Math.PI * 2 - Math.PI / 2;
    const v = sampleLevel(levels, i, item.bars);
    const len = 4 + v * maxH * 0.6;
    const lenBucket = Math.round(len / 8) * 8;
    const grad = cachedGradient(
      `radial:${item.id}:${i}:${w}x${h}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(radius)}:${lenBucket}:${item.colorA}:${item.colorB}`,
      () => {
        const g = ctx.createLinearGradient(
          cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius,
          cx + Math.cos(ang) * (radius + lenBucket), cy + Math.sin(ang) * (radius + lenBucket),
        );
        g.addColorStop(0, item.colorB);
        g.addColorStop(1, item.colorA);
        return g;
      },
    );
    ctx.strokeStyle = grad;
    ctx.lineWidth = lineW;
    ctx.shadowColor = item.colorA;
    ctx.shadowBlur = Math.min(32, item.glow);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
    ctx.lineTo(cx + Math.cos(ang) * (radius + len), cy + Math.sin(ang) * (radius + len));
    ctx.stroke();
  }
}

function drawWaveSpectrum(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW,
  x0: number,
  baseline: number,
  areaW: number,
  maxH: number,
  levels: number[],
): void {
  const pts: [number, number][] = [];
  const n = item.bars;
  for (let i = 0; i < n; i++) {
    const v = sampleLevel(levels, i, n);
    pts.push([x0 + (i / (n - 1)) * areaW, baseline - Math.max(2, v * maxH)]);
  }
  if (pts.length < 2) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (pts[i][0] + pts[i + 1][0]) / 2;
      const yc = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  };
  ctx.save();
  trace();
  ctx.lineTo(x0 + areaW, baseline);
  ctx.lineTo(x0, baseline);
  ctx.closePath();
  const fillGrad = cachedGradient(
    `wavefill:${item.id}:${Math.round(baseline / 4)}:${Math.round(maxH / 4)}:${item.colorA}:${item.colorB}`,
    () => {
      const g = ctx.createLinearGradient(0, baseline - maxH, 0, baseline);
      g.addColorStop(0, item.colorA + "66");
      g.addColorStop(1, item.colorB + "22");
      return g;
    },
  );
  ctx.fillStyle = fillGrad;
  ctx.fill();
  ctx.restore();
  const lineGrad = cachedGradient(
    `waveline:${item.id}:${Math.round(x0 / 4)}:${Math.round(areaW / 4)}:${item.colorA}:${item.colorB}`,
    () => {
      const g = ctx.createLinearGradient(x0, 0, x0 + areaW, 0);
      g.addColorStop(0, item.colorB);
      g.addColorStop(1, item.colorA);
      return g;
    },
  );
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = Math.max(2, maxH * 0.012);
  ctx.shadowColor = item.colorA;
  ctx.shadowBlur = Math.min(32, item.glow);
  trace();
  ctx.stroke();
}

function drawWaveform(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW,
  x0: number,
  centerY: number,
  areaW: number,
  maxH: number,
  waveform: number[],
): void {
  const n = waveform.length;
  if (n < 2) return;
  const amp = maxH * 0.9;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = x0 + (i / (n - 1)) * areaW;
    const y = centerY - waveform[i] * amp;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const grad = cachedGradient(
    `waveform:${item.id}:${Math.round(x0 / 4)}:${Math.round(areaW / 4)}:${item.colorA}:${item.colorB}`,
    () => {
      const g = ctx.createLinearGradient(x0, 0, x0 + areaW, 0);
      g.addColorStop(0, item.colorB);
      g.addColorStop(1, item.colorA);
      return g;
    },
  );
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, maxH * 0.012);
  ctx.shadowColor = item.colorA;
  ctx.shadowBlur = Math.min(32, item.glow);
  ctx.stroke();
  ctx.restore();
}

function drawWaveRing(
  ctx: CanvasRenderingContext2D,
  item: SpectrumItemW,
  w: number,
  h: number,
  waveform: number[],
): void {
  const n = waveform.length;
  if (n < 2) return;
  const cx = item.x * w;
  const cy = item.y * h;
  const baseR = Math.min(w, h) * 0.24 * item.scale;
  const maxH = h * item.maxHeight * item.scale;
  ctx.save();
  ctx.beginPath();
  const steps = Math.min(360, n);
  for (let i = 0; i <= steps; i++) {
    const idx = Math.floor((i / steps) * (n - 1));
    const ang = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const r = baseR + waveform[idx] * maxH * 0.45;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = item.colorB + "2e";
  ctx.fill();
  ctx.strokeStyle = item.colorA;
  ctx.lineWidth = Math.max(2, maxH * 0.012);
  ctx.shadowColor = item.colorA;
  ctx.shadowBlur = Math.min(32, item.glow);
  ctx.stroke();
  ctx.restore();
}

function drawImageFitted(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLVideoElement,
  cx: number,
  cy: number,
  scale: number,
  w: number,
  h: number,
): void {
  const iw = (img as HTMLVideoElement).videoWidth || (img as HTMLImageElement).naturalWidth;
  const ih = (img as HTMLVideoElement).videoHeight || (img as HTMLImageElement).naturalHeight;
  if (!iw || !ih) return;
  const fit = Math.min(w, h) * scale;
  const ratio = iw / ih;
  let dw = fit;
  let dh = fit / ratio;
  if (dh > h * 1.2) {
    dh = h * 1.2;
    dw = dh * ratio;
  }
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
}

// ---------------------------------------------------------------------------
// Post efektler (Astrofox efekt kataloğu — 2B karşılıkları)
// ---------------------------------------------------------------------------

let _particleCanvas: HTMLCanvasElement | null = null;
let _snap: HTMLCanvasElement | null = null;
let _small: HTMLCanvasElement | null = null;
let _prev: HTMLCanvasElement | null = null;

function snapshot(ctx: CanvasRenderingContext2D, w: number, h: number): HTMLCanvasElement {
  if (!_snap) _snap = document.createElement("canvas");
  if (_snap.width !== w || _snap.height !== h) {
    _snap.width = w;
    _snap.height = h;
  }
  const sctx = _snap.getContext("2d");
  if (sctx) {
    sctx.clearRect(0, 0, w, h);
    sctx.drawImage(ctx.canvas, 0, 0);
  }
  return _snap;
}

let _grainTiles: HTMLCanvasElement[] | null = null;
function grainTiles(): HTMLCanvasElement[] {
  if (_grainTiles) return _grainTiles;
  _grainTiles = [];
  for (let t = 0; t < 4; t++) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      const img = g.createImageData(128, 128);
      const rnd = seededRandom(1234 + t * 999);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.floor(rnd() * 255);
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }
    _grainTiles.push(c);
  }
  return _grainTiles;
}

// --- Efekt kaplayıcı: opacity + blend + şekil maskesi (sahne/katman fark etmez) ---
let _before: HTMLCanvasElement | null = null;
let _after: HTMLCanvasElement | null = null;
let _comp: HTMLCanvasElement | null = null;
let _maskC: HTMLCanvasElement | null = null;

function ensureCanvas(c: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const cv = c ?? document.createElement("canvas");
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  return cv;
}

/** Efekt tipinden efektif maske şekli (blurBox gibi preset tipler dahil). */
function effectiveShape(fx: SceneEffect): "full" | "box" | "circle" | "triangle" {
  if (fx.shape) return fx.shape;
  if (fx.type === "blurBox") return "box";
  if (fx.type === "blurCircle") return "circle";
  if (fx.type === "blurTriangle") return "triangle";
  return "full";
}

function fxNeedsWrap(fx: SceneEffect): boolean {
  if (fx.opacity !== undefined && fx.opacity < 0.999) return true;
  if (fx.blendMode && fx.blendMode !== "normal") return true;
  if (effectiveShape(fx) !== "full" || fx.invertShape) return true;
  return false;
}

/** Merkezli (0,0) şekil yolu + merkez/dönüş bilgisi. */
function shapeLocalPath(fx: SceneEffect, w: number, h: number): { path: Path2D; cx: number; cy: number; rot: number } {
  const cx = (fx.shapeX ?? 0.5) * w;
  const cy = (fx.shapeY ?? 0.5) * h;
  const rot = ((fx.shapeRot ?? 0) * Math.PI) / 180;
  const size = fx.shapeSize ?? 0.45;
  const path = new Path2D();
  const shape = effectiveShape(fx);
  if (shape === "box") {
    const bw = Math.max(8, size * w);
    const bh = Math.max(8, size * h);
    addRoundRectPath(path, -bw / 2, -bh / 2, bw, bh, Math.min(bw, bh) * 0.12);
  } else if (shape === "circle") {
    const r = Math.max(4, (size * Math.max(w, h)) / 2);
    path.arc(0, 0, r, 0, Math.PI * 2);
  } else if (shape === "triangle") {
    const r = Math.max(4, (size * Math.max(w, h)) / 2);
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    }
    path.closePath();
  } else {
    path.rect(-w / 2, -h / 2, w, h);
  }
  return { path, cx, cy, rot };
}

/**
 * Efekti doğrudan uygular, sonucu önce/sonra kareleriyle yakalayıp
 * opacity + blendMode + (yumuşak kenarlı) şekil maskesiyle geri karıştırır.
 * Böylece maske/blend HER efekte (blur, zoom, snow…; sahne veya katman) çalışır.
 */
function applyWrappedEffect(
  ctx: CanvasRenderingContext2D,
  fx: SceneEffect,
  w: number,
  h: number,
  time: number,
  features?: AudioFeatures,
): void {
  _before = ensureCanvas(_before, w, h);
  _after = ensureCanvas(_after, w, h);
  _comp = ensureCanvas(_comp, w, h);
  _maskC = ensureCanvas(_maskC, w, h);

  const bctx = _before.getContext("2d");
  if (bctx) {
    bctx.clearRect(0, 0, w, h);
    bctx.drawImage(ctx.canvas, 0, 0);
  }
  applyEffect(ctx, fx, w, h, time, features);
  const actx = _after.getContext("2d");
  if (actx) {
    actx.clearRect(0, 0, w, h);
    actx.drawImage(ctx.canvas, 0, 0);
  }
  // Ana tuvali efekt öncesi hâline döndür (karışım bunun üstüne gelecek)
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(_before, 0, 0);
  ctx.restore();

  // Maske tuvali: şekil beyaz (veya tersinde dışı beyaz)
  const mctx = _maskC.getContext("2d");
  const cctx = _comp.getContext("2d");
  if (!mctx || !cctx) return;
  mctx.clearRect(0, 0, w, h);
  const { path, cx, cy, rot } = shapeLocalPath(fx, w, h);
  mctx.save();
  mctx.translate(cx, cy);
  mctx.rotate(rot);
  if (fx.invertShape) {
    mctx.fillStyle = "#fff";
    mctx.fillRect(-cx, -cy, w, h);
    mctx.globalCompositeOperation = "destination-out";
    mctx.fill(path);
    mctx.globalCompositeOperation = "source-over";
  } else {
    mctx.fillStyle = "#fff";
    mctx.fill(path);
  }
  mctx.restore();

  // Kompozit: efekt sonucu × maske (yumuşak kenar maskede blur ile)
  cctx.clearRect(0, 0, w, h);
  cctx.drawImage(_after, 0, 0);
  const featherPx = Math.min(48, Math.max(0, (fx.shapeSoft ?? 0) * Math.min(w, h) * 0.1));
  cctx.save();
  cctx.globalCompositeOperation = "destination-in";
  if (featherPx > 0.5) cctx.filter = `blur(${featherPx.toFixed(1)}px)`;
  cctx.drawImage(_maskC, 0, 0);
  cctx.filter = "none";
  cctx.restore();

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fx.opacity ?? 1));
  ctx.globalCompositeOperation = (fx.blendMode ?? "normal") as GlobalCompositeOperation;
  ctx.drawImage(_comp, 0, 0);
  ctx.restore();
}

/**
 * Efekt zinciri: ardışık filtre efektleri (sepia/blur/invert/hue) tek
 * snapshot geçişinde birleştirilir — her efekt için ayrı tam kare kopyası
 * yapılmaz, işlemciye ek yük binmez.
 */
export function applyEffects(
  ctx: CanvasRenderingContext2D,
  effects: SceneEffect[],
  w: number,
  h: number,
  time: number,
  features?: AudioFeatures,
): void {
  const parts: string[] = [];
  const flush = () => {
    if (!parts.length) return;
    const snap = snapshot(ctx, w, h);
    ctx.filter = parts.join(" ");
    ctx.drawImage(snap, 0, 0);
    ctx.filter = "none";
    parts.length = 0;
  };
  for (const rawFx of effects) {
    if (!rawFx.visible) continue;
    // Zamanlama penceresi (In/Len) + fade-in
    const inP = rawFx.inPoint ?? 0;
    const lenV = rawFx.len ?? 0;
    if (lenV > 0 && (time < inP || time >= inP + lenV)) continue;
    let kBase = rawFx.intensity;
    if (rawFx.intensityReact && features) {
      const v = evalReactor(rawFx.intensityReact, features);
      if (v !== null) kBase = v;
    }
    if (rawFx.autoSync && features) kBase = Math.max(0, Math.min(2, kBase * (0.35 + features.level * 1.3)));
    // Fx motion'ları (fade ailesi şiddeti etkiler)
    for (const mo of rawFx.motions ?? []) {
      if (!mo.on) continue;
      const fxIn = rawFx.inPoint ?? 0;
      const fxLen = rawFx.len ?? 0;
      const fxEnd = fxLen > 0 ? fxIn + fxLen : Number.POSITIVE_INFINITY;
      if (mo.when === "in") {
        const st = fxIn + (mo.delay ?? 0);
        if (time < st) kBase *= mo.type === "fade" ? 0 : 1;
        else if (time < st + mo.dur) kBase *= applyEasing(mo.easing, (time - st) / Math.max(0.05, mo.dur), mo.bezier, mo.points);
      } else if (Number.isFinite(fxEnd)) {
        const en = fxEnd - (mo.delay ?? 0);
        const st = en - Math.max(0.05, mo.dur);
        if (time >= st && time < en) kBase *= 1 - applyEasing(mo.easing, (time - st) / Math.max(0.05, mo.dur), mo.bezier, mo.points);
      }
    }
    let fade = 1;
    if (lenV > 0 && rawFx.enterFade && time - inP < 0.5) fade = Math.max(0, (time - inP) / 0.5);
    const fx: SceneEffect = { ...rawFx, intensity: Math.max(0, Math.min(1, kBase)) * fade };
    // Opacity/blend/maskeli efekt: zincirden ayır, kaplayıcıyla uygula
    if (fxNeedsWrap(fx)) {
      flush();
      applyWrappedEffect(ctx, fx, w, h, time, features);
      continue;
    }
    const k = Math.max(0, Math.min(1, fx.intensity));
    switch (fx.type) {
      case "sepia":
        parts.push(`sepia(${k.toFixed(3)})`);
        break;
      case "blur":
        parts.push(`blur(${(typeof fx.params?.radius === "number" ? fx.params.radius : 1 + k * 18).toFixed(1)}px)`);
        break;
      case "invert":
        parts.push(`invert(${k.toFixed(3)})`);
        break;
      case "hue":
        parts.push(`hue-rotate(${(typeof fx.params?.hue === "number" ? fx.params.hue : k * 180).toFixed(1)}deg) saturate(${(typeof fx.params?.saturation === "number" ? fx.params.saturation : 1 + k).toFixed(2)})`);
        break;
      default:
        flush();
        applyEffect(ctx, fx, w, h, time, features);
    }
  }
  flush();
}

export function applyEffect(
  ctx: CanvasRenderingContext2D,
  fx: SceneEffect,
  w: number,
  h: number,
  time: number,
  features?: AudioFeatures,
): void {
  const k = Math.max(0, Math.min(1, fx.intensity));
  const P = fx.params ?? {};
  const pv = (key: string, def: number) => (typeof P[key] === "number" ? (P[key] as number) : def);
  ctx.save();
  switch (fx.type) {
    case "captions": {
      const cues = fx.captions ?? [];
      const cue = cues.find((c) => time >= c.start && time < c.end);
      if (cue && k > 0.01) {
        const fontPx = Math.max(10, pv("size", 0.045) * h);
        const karaoke = pv("karaoke", 1) >= 0.5 && (cue.words?.length ?? 0) > 0;
        const tokens = karaoke
          ? cue.words!.map((x) => ({ t: x.w, s: x.s, e: x.e }))
          : cue.text.split(/\s+/).filter(Boolean).map((t) => ({ t, s: cue.start, e: cue.end }));
        ctx.save();
        ctx.font = `600 ${fontPx.toFixed(1)}px Inter, Arial, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const maxW = w * 0.86;
        const lines: typeof tokens[] = [];
        let line: typeof tokens = [];
        let lineW = 0;
        const spaceW = Math.max(4, fontPx * 0.3);
        for (const tok of tokens) {
          const tw = ctx.measureText(tok.t).width;
          if (line.length && lineW + spaceW + tw > maxW) {
            lines.push(line);
            line = [tok];
            lineW = tw;
          } else {
            lineW += (line.length ? spaceW : 0) + tw;
            line.push(tok);
          }
        }
        if (line.length) lines.push(line);
        const lineH = fontPx * 1.3;
        const padX = fontPx * 0.55;
        const padY = fontPx * 0.32;
        const blockH = lines.length * lineH + padY * 2;
        const blockW = Math.max(...lines.map((ln) => ln.reduce((acc, tk, i) => acc + (i ? spaceW : 0) + ctx.measureText(tk.t).width, 0)), 0) + padX * 2;
        const pos = String(P.position ?? "bottom");
        const by = pos === "top" ? h * 0.05 : pos === "center" ? (h - blockH) / 2 : h * 0.95 - blockH;
        const bx = (w - blockW) / 2;
        ctx.globalAlpha = k;
        const bgO = Math.max(0, Math.min(1, pv("bg", 0.55)));
        if (bgO > 0.01) {
          ctx.fillStyle = `rgba(8,10,16,${bgO.toFixed(3)})`;
          ctx.beginPath();
          ctx.roundRect(bx, by, blockW, blockH, Math.min(14, fontPx * 0.4));
          ctx.fill();
        }
        ctx.fillStyle = "#ffffff";
        lines.forEach((ln, li) => {
          let x = bx + padX;
          const yy = by + padY + lineH * li + lineH / 2;
          for (const tk of ln) {
            const active = karaoke && time >= tk.s && time < tk.e;
            ctx.fillStyle = active ? "#fbbf24" : "#ffffff";
            ctx.fillText(tk.t, x, yy);
            x += ctx.measureText(tk.t).width + spaceW;
          }
        });
        ctx.restore();
      }
      break;
    }
    case "vignette": {
      const r = Math.max(w, h) * 0.72;
      const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.35, w / 2, h / 2, r);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(0.9 * k).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case "scanline": {
      const tile = document.createElement("canvas");
      tile.width = 1;
      tile.height = 4;
      const tctx = tile.getContext("2d");
      if (tctx) {
        tctx.fillStyle = "rgba(0,0,0,0.85)";
        tctx.fillRect(0, 3, 1, 1);
      }
      const pat = ctx.createPattern(tile, "repeat");
      if (pat) {
        ctx.globalAlpha = 0.55 * k;
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case "sepia": {
      const snap = snapshot(ctx, w, h);
      ctx.filter = `sepia(${k.toFixed(3)})`;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      break;
    }
    case "pixelate": {
      const snap = snapshot(ctx, w, h);
      const cell = Math.max(2, pv("pixelSize", 4 + k * 36));
      const sw = Math.max(2, Math.round(w / cell));
      const sh = Math.max(2, Math.round(h / cell));
      if (!_small) _small = document.createElement("canvas");
      _small.width = sw;
      _small.height = sh;
      const sctx = _small.getContext("2d");
      if (sctx) {
        sctx.imageSmoothingEnabled = true;
        sctx.drawImage(snap, 0, 0, sw, sh);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(_small, 0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
      }
      break;
    }
    case "mirror": {
      const snap = snapshot(ctx, w, h);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pv("amount", 1)));
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(snap, 0, 0, w / 2, h, 0, 0, w / 2, h);
      ctx.restore();
      break;
    }
    case "kaleidoscope": {
      const snap = snapshot(ctx, w, h);
      const segments = Math.max(2, Math.round(pv("segments", 4 + k * 12)));
      const wedge = (Math.PI * 2) / segments;
      const radius = Math.max(w, h);
      const cx = w / 2;
      const cy = h / 2;
      for (let i = 0; i < segments; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(i * wedge + time * pv("speed", 0) * 1.5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, 0, wedge);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(snap, -cx, -cy);
        ctx.restore();
      }
      break;
    }
    case "glitch": {
      const snap = snapshot(ctx, w, h);
      const rnd = seededRandom(Math.floor(time * 18) * 7919 + 13);
      const slices = Math.round(3 + k * 26);
      const maxDx = 6 + k * 56;
      for (let i = 0; i < slices; i++) {
        const y = Math.floor(rnd() * h);
        const sh = Math.max(2, Math.floor(rnd() * (4 + k * 26)));
        const dx = Math.floor((rnd() - 0.5) * 2 * maxDx);
        ctx.drawImage(snap, 0, y, w, sh, dx, y, w, sh);
      }
      if (rnd() < k * 0.7) {
        ctx.fillStyle = `rgba(255,255,255,${(0.12 * k).toFixed(3)})`;
        ctx.fillRect(0, Math.floor(rnd() * h), w, Math.max(1, Math.floor(rnd() * 3)));
      }
      break;
    }
    case "rgbshift": {
      const snap = snapshot(ctx, w, h);
      const off = Math.max(0, pv("amount", 1 + k * 16));
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.5;
      ctx.filter = "saturate(4) hue-rotate(-55deg)";
      ctx.drawImage(snap, -off, 0);
      ctx.filter = "saturate(4) hue-rotate(55deg)";
      ctx.drawImage(snap, off, 0);
      ctx.filter = "none";
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      break;
    }
    case "bloom": {
      const snap = snapshot(ctx, w, h);
      const strength = pv("strength", 0.25 + k * 1.4);
      const threshold = pv("threshold", 0.35);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = Math.min(1, strength * 0.6);
      ctx.filter = `blur(${(4 + strength * 14).toFixed(1)}px) brightness(${(1.45 - threshold * 0.55).toFixed(2)})`;
      ctx.drawImage(snap, 0, 0);
      ctx.restore();
      break;
    }
    case "blur":
    case "blurBox":
    case "blurCircle":
    case "blurTriangle": {
      const snap = snapshot(ctx, w, h);
      ctx.filter = `blur(${Math.max(0, pv("radius", 1 + k * 18)).toFixed(1)}px)`;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      break;
    }
    case "invert": {
      const snap = snapshot(ctx, w, h);
      ctx.filter = `invert(${k.toFixed(3)})`;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      break;
    }
    case "hue": {
      const snap = snapshot(ctx, w, h);
      ctx.filter = `hue-rotate(${pv("hue", k * 180).toFixed(1)}deg) saturate(${pv("saturation", 1 + k).toFixed(2)})`;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      break;
    }
    case "feedback": {
      const snap = snapshot(ctx, w, h);
      if (!_prev) _prev = document.createElement("canvas");
      if (_prev.width !== w || _prev.height !== h) {
        _prev.width = w;
        _prev.height = h;
      }
      const pctx = _prev.getContext("2d");
      if (pctx) {
        ctx.save();
        ctx.globalAlpha = 0.85 * k;
        const dx = Math.sin(time * 2.1) * k * 14;
        const dy = Math.cos(time * 1.7) * k * 8;
        ctx.drawImage(_prev, dx, dy);
        ctx.globalAlpha = 1 - k * 0.45;
        ctx.drawImage(snap, 0, 0);
        ctx.restore();
        pctx.clearRect(0, 0, w, h);
        pctx.drawImage(ctx.canvas, 0, 0);
      }
      break;
    }
    case "distortion": {
      const snap = snapshot(ctx, w, h);
      const slice = 8;
      for (let y = 0; y < h; y += slice) {
        const dx = Math.sin(y * 0.018 + time * 3.2) * (2 + pv("amount", k) * 22);
        ctx.drawImage(snap, 0, y, w, slice, dx, y, w, slice);
      }
      break;
    }
    case "motionBlur": {
      const snap = snapshot(ctx, w, h);
      const amt = pv("amount", k * 40);
      const ang = (pv("angle", 0) * Math.PI) / 180;
      ctx.save();
      ctx.globalAlpha = 1 / 9;
      for (let i = 0; i < 9; i++) {
        const o = -amt / 2 + (amt * i) / 8;
        ctx.drawImage(snap, Math.cos(ang) * o, Math.sin(ang) * o);
      }
      ctx.restore();
      break;
    }
    case "bokehBlur": {
      const snap = snapshot(ctx, w, h);
      ctx.filter = `blur(${pv("radius", 2 + k * 30).toFixed(1)}px) brightness(1.18)`;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      break;
    }
    case "vhs": {
      const snap = snapshot(ctx, w, h);
      const amt = pv("amount", 0.3 + k * 1.4);
      for (let y = 0; y < h; y += 14) {
        const dx = Math.sin(y * 0.09 + time * 6) * 3 * amt;
        ctx.drawImage(snap, 0, y, w, 14, dx, y, w, 14);
      }
      ctx.filter = "saturate(1.25) contrast(1.08)";
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      const ty = (time * 70) % (h + 120);
      ctx.fillStyle = "rgba(255,255,255,.10)";
      ctx.fillRect(0, ty, w, 26);
      break;
    }
    case "colorGrade": {
      const snap = snapshot(ctx, w, h);
      const looks: Record<string, [string, string, string]> = {
        tealOrange: ["rgba(13,148,136,", "rgba(249,115,22,.18)", "contrast(1.08) saturate(1.15)"],
        faded: ["rgba(180,170,150,", "rgba(120,110,90,.10)", "contrast(.92) brightness(1.08) saturate(.8)"],
        noir: ["rgba(0,0,0,", "rgba(60,60,70,.12)", "grayscale(1) contrast(1.3)"],
        warm: ["rgba(251,191,36,", "rgba(153,27,27,.12)", "sepia(.35) saturate(1.2)"],
        cool: ["rgba(56,189,248,", "rgba(30,41,59,.15)", "saturate(.85) brightness(1.03)"],
      };
      const L = looks[String(P.look ?? "tealOrange")] ?? looks.tealOrange;
      const str = pv("strength", k);
      ctx.save();
      ctx.filter = L[2];
      ctx.globalAlpha = str;
      ctx.drawImage(snap, 0, 0);
      ctx.filter = "none";
      ctx.globalAlpha = str;
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, `${L[0]}0.20)`);
      g.addColorStop(1, L[1]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }
    case "lightRays": {
      const snap = snapshot(ctx, w, h);
      const str = pv("strength", 0.3 + k * 1.2);
      const len = pv("length", 1);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const cx = w / 2, cy = h * 0.45;
      for (let i = 0; i < 12; i++) {
        const u = i / 11;
        const scale = 1 + u * 0.38 * len;
        ctx.globalAlpha = Math.max(0, 0.12 * str * (1 - u * 0.55));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);
        ctx.drawImage(snap, 0, 0);
        ctx.restore();
      }
      ctx.restore();
      break;
    }
    case "snow": {
      const rnd = seededRandom(4242);
      const count = Math.round(40 + k * 360);
      const sizeBase = 1.5 + k * 4;
      const fall = 26 + k * 95;
      const sizeMul = fx.reactiveSize ? 1 + (features?.bass ?? 0) * 0.9 : 1;
      const hue = fx.reactiveColor ? (features!.level * 260 + time * 35) % 360 : 0;
      for (let i = 0; i < count; i++) {
        const x0 = rnd() * w;
        const y0 = rnd() * (h + 40);
        const phase = rnd() * Math.PI * 2;
        const speedMul = 0.5 + rnd();
        const size = sizeBase * (0.5 + rnd()) * sizeMul;
        const drift = 6 + rnd() * 18;
        const alpha = 0.45 + rnd() * 0.55;
        const y = ((y0 + time * fall * speedMul) % (h + 40)) - 20;
        const x = x0 + Math.sin(time * (0.6 + phase * 0.08) + phase) * drift;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fx.reactiveColor
          ? `hsla(${hue.toFixed(0)},95%,72%,1)`
          : (fx.color ?? "#ffffff");
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.6, size), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "rain": {
      const rnd = seededRandom(777);
      const count = Math.round(30 + k * 320);
      const lenBase = 10 + k * 30;
      const speed = h * 0.75 * (0.7 + k * 0.9);
      const lenMul = fx.reactiveSize ? 1 + (features?.bass ?? 0) * 0.7 : 1;
      const hue = fx.reactiveColor ? (features!.level * 260 + time * 35) % 360 : 0;
      ctx.strokeStyle = fx.reactiveColor
        ? `hsla(${hue.toFixed(0)},90%,70%,0.65)`
        : (fx.color ?? "#9db8ff");
      ctx.lineWidth = 1 + k * 1.2;
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x0 = rnd() * (w + 80) - 40;
        const y0 = rnd() * (h + lenBase * 2);
        const speedMul = 0.6 + rnd() * 0.8;
        const len = lenBase * (0.6 + rnd() * 0.8) * lenMul;
        const y = ((y0 + time * speed * speedMul) % (h + lenBase * 2)) - lenBase;
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 - len * 0.18, y + len);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case "zoom": {
      const snap = snapshot(ctx, w, h);
      const s = 1 + pv("amount", k * 22) / 100 + (fx.reactiveSize ? (features?.bass ?? 0) * 0.07 : 0);
      const sw = w / s;
      const sh = h / s;
      ctx.filter = `blur(${Math.max(0, (s - 1) * 7).toFixed(1)}px)`;
      ctx.drawImage(snap, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, w, h);
      ctx.filter = "none";
      break;
    }
    case "filmgrain": {
      const tiles = grainTiles();
      const tile = tiles[Math.floor(time * 12) % tiles.length];
      const pat = ctx.createPattern(tile, "repeat");
      if (pat) {
        ctx.save();
        ctx.globalCompositeOperation = "overlay";
        ctx.globalAlpha = 0.55 * k;
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      break;
    }
  }
  ctx.restore();
}

/* ---- pulseviz-w: frame kutusu, motion'lar, geÃ§iÅŸler, reaction'lar ---- */

export function itemBoxPx(item: Item, w: number, h: number): { x: number; y: number; w: number; h: number; cx: number; cy: number } {
  if (item.frame) {
    const x = item.frame.x * w, y = item.frame.y * h, bw = item.frame.w * w, bh = item.frame.h * h;
    return { x, y, w: bw, h: bh, cx: x + bw / 2, cy: y + bh / 2 };
  }
  if (item.type === "image" || item.type === "video") {
    const fitPx = Math.min(w, h) * item.scale;
    const fw = item.frameW != null ? item.frameW * w : fitPx;
    const fh = item.frameH != null ? item.frameH * h : fitPx;
    return { x: item.x * w - fw / 2, y: item.y * h - fh / 2, w: fw, h: fh, cx: item.x * w, cy: item.y * h };
  }
  const s = Math.min(w, h) * item.scale;
  if (item.type === "spectrum") {
    const bw = w * 0.92 * item.scale;
    const centeredStyles = ["circular", "radialwave", "orb", "sphere", "particles", "ring", "timecode", "terrain", "drive", "scope", "nebula360", "nebulakure", "filament", "gazbulutu", "volumetrik", "tunel", "galaxy", "blokfont", "fisheye", "cdjewel", "applecd"];
    // Legacy türetilmiş kutu: artboard mantığı — canvas dışına taşabilir, yalnız uçsuz sınırlı
    const clampToCanvas = (x: number, y: number, bw2: number, bh2: number) => {
      const x0 = Math.max(x, -1 * w);
      const y0 = Math.max(y, -1 * h);
      const x1 = Math.min(x + bw2, 2 * w);
      const y1 = Math.min(y + bh2, 2 * h);
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), cx: x0 + Math.max(1, x1 - x0) / 2, cy: y0 + Math.max(1, y1 - y0) / 2 };
    };
    if (centeredStyles.includes(item.style)) {
      return clampToCanvas(item.x * w - bw / 2, item.y * h - s / 2, bw, s);
    }
    return clampToCanvas(item.x * w - bw / 2, item.y * h - s, bw, s);
  }
  if (item.type === "text") {
    const charW = item.fontSize * h * 0.58 * item.scale;
    const twPx = Math.min(w * 0.96, Math.max(1, (item.text || "").length) * charW);
    const thPx = item.fontSize * h * item.scale * 1.4;
    return { x: item.x * w - twPx / 2, y: item.y * h - thPx / 2, w: twPx, h: thPx, cx: item.x * w, cy: item.y * h };
  }
  return { x: item.x * w - s / 2, y: item.y * h - s / 2, w: s, h: s, cx: item.x * w, cy: item.y * h };
}

const _BOTTOM_STYLES = new Set(["bars", "mirror", "dotted", "wave", "skyline", "neonwave", "waveform", "scope", "terrain"]);
function frameCloneSpectrum(item: Item, w: number, h: number): Item {
  if (item.type !== "spectrum" || !item.frame) return item;
  const f = item.frame;
  const clone: Item = { ...item };
  if (clone.type === "spectrum") {
    clone.x = f.x + f.w / 2;
    if (_BOTTOM_STYLES.has(clone.style)) {
      clone.y = f.y + f.h;
      clone.scale = Math.max(0.01, f.w / 0.92);
      clone.maxHeight = (f.h * clone.maxHeight) / clone.scale;
    } else {
      clone.y = f.y + f.h / 2;
      clone.scale = Math.max(f.w * (w / Math.max(1, h)) * 0.62, f.h * 1.15, 0.05);
    }
  }
  return clone;
}
function frameCloneMedia(item: Item, w: number, h: number): Item {
  if ((item.type !== "image" && item.type !== "video") || !item.frame) return item;
  const f = item.frame;
  return { ...item, x: f.x + f.w / 2, y: f.y + f.h / 2, frameW: f.w, frameH: f.h };
}

export function rxSignal(follows: string, f: AudioFeatures): number {
  switch (follows) {
    case "beat": return f.beat;
    case "hit": return f.hits;
    case "kick": return f.kick;
    case "snare": return f.snare;
    case "hat": return f.hat;
    case "bass": return f.bass;
    case "mid": return f.mid;
    case "high": return f.high;
    case "loudness": return (f.rms + f.level) / 2;
    default: return f.level;
  }
}

function clamp01(v: number): number { return Math.max(0, Math.min(1, v)); }
function easeOutBack(q: number): number { const c = 1.70158; const u = q - 1; return 1 + (c + 1) * u * u * u + c * u * u; }
function easeOutElastic(q: number): number {
  if (q <= 0) return 0; if (q >= 1) return 1;
  return Math.pow(2, -10 * q) * Math.sin((q * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}
function bezierY(q: number, b: [number, number, number, number]): number {
  const [x1, y1, x2, y2] = b;
  const bx = (u: number) => { const v = 1 - u; return 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u; };
  const by = (u: number) => { const v = 1 - u; return 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u; };
  let lo = 0, hi = 1, u = q;
  for (let i = 0; i < 16; i++) { u = (lo + hi) / 2; if (bx(u) < q) lo = u; else hi = u; }
  return by(u);
}
const _splineCache = new WeakMap<[number, number][], [number, number][]>();

/** Catmull-Rom spline'ını örnekler (easing eğrisi çizimi + değerlendirmesi için) — aynı dizi için önbellekli */
export function splineSamples(points: [number, number][], n = 90): [number, number][] {
  if (n === 90) {
    const hit = _splineCache.get(points);
    if (hit) return hit;
  }
  const pts = points.length >= 2 ? points : [[0, 0], [1, 1]] as [number, number][];
  const ext: [number, number][] = [pts[0], ...pts, pts[pts.length - 1]];
  const segs = Math.max(1, pts.length - 1);
  const cr = (a: number, b: number, c: number, d: number, f: number) =>
    0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * segs;
    const s = Math.min(segs - 1, Math.floor(u));
    const f = u - s;
    const p0 = ext[s], p1 = ext[s + 1], p2 = ext[s + 2], p3 = ext[s + 3];
    out.push([cr(p0[0], p1[0], p2[0], p3[0], f), cr(p0[1], p1[1], p2[1], p3[1], f)]);
  }
  if (n === 90) _splineCache.set(points, out);
  return out;
}

/** Spline easing: q (0..1) için y değeri (örneklenmiş eğride arama) */
export function splineEaseY(points: [number, number][], q: number): number {
  const s = splineSamples(points, 90);
  if (q <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    if (s[i][0] >= q) {
      const [x0, y0] = s[i - 1];
      const [x1, y1] = s[i];
      const d = x1 - x0;
      return d > 1e-6 ? y0 + (y1 - y0) * ((q - x0) / d) : y1;
    }
  }
  return s[s.length - 1][1];
}

export function applyEasing(name: string, q: number, bezier?: [number, number, number, number], points?: [number, number][]): number {
  const x = clamp01(q);
  switch (name) {
    case "easeIn": return x * x * x;
    case "easeInOut": return x * x * (3 - 2 * x);
    case "linear": return x;
    case "hold": return x < 0.5 ? 0 : 1;
    case "custom": return points && points.length >= 2 ? splineEaseY(points, x) : bezier ? bezierY(x, bezier) : x * x * (3 - 2 * x);
    case "easeOut":
    default: return 1 - Math.pow(1 - x, 3);
  }
}

export interface ItemMods {
  dx: number; dy: number; scale: number; scaleX: number; scaleY: number;
  rot: number; alpha: number; blur: number; fxScale: number;
  flash?: { color: string; alpha: number };
  clip?: { kind: string; prog: number; ux?: number; uy?: number };
}

function motionState(type: string, q: number): Partial<ItemMods> {
  const one = 1 - q;
  switch (type) {
    case "fade": return { alpha: q };
    case "slide": return { dx: -one * 1.2, alpha: clamp01(q * 1.6) };
    case "bump": return { scale: 0.55 + 0.45 * easeOutBack(q), alpha: clamp01(q * 2) };
    case "bounce": return { dy: -Math.abs(Math.sin(q * Math.PI * 2.2)) * one * 0.35, alpha: clamp01(q * 3) };
    case "elastic": return { scale: 0.4 + 0.6 * easeOutElastic(q), alpha: clamp01(q * 2.5) };
    case "pop": return { scale: 0.2 + 0.8 * easeOutBack(q), alpha: clamp01(q / 0.25) };
    case "zoom": return { scale: 0.3 + 0.7 * q, alpha: q };
    case "flip": return { scaleX: Math.cos(q * Math.PI), alpha: clamp01(q * 2) };
    case "spin": return { rot: -one * 360, scale: 0.4 + 0.6 * q, alpha: q };
    case "roll": return { dx: -one * 1.1, rot: -one * 180, alpha: clamp01(q * 1.5) };
    case "swing": return { rot: Math.sin(q * Math.PI * 2) * one * 22, alpha: clamp01(q * 2) };
    case "sway": return { rot: Math.sin(q * Math.PI) * one * 16, dy: one * 0.05, alpha: clamp01(q * 2) };
    case "tada": return { scale: 1 + Math.sin(q * Math.PI * 3) * one * 0.18, rot: Math.sin(q * Math.PI * 3) * one * 8, alpha: clamp01(q * 2) };
    case "jello": { const s = Math.sin(q * Math.PI * 4) * one; return { scaleX: 1 + s * 0.25, scaleY: 1 - s * 0.2, alpha: clamp01(q * 2) }; }
    case "heartbeat": return { scale: 1 + 0.14 * Math.sin(q * Math.PI * 4) * one, alpha: clamp01(q * 2) };
    case "zigzag": return { dx: Math.sin(q * Math.PI * 6) * one * 0.25, alpha: q };
    case "arc": return { dx: -one * 0.9, dy: -Math.sin(q * Math.PI) * 0.45 - one * 0.1, alpha: clamp01(q * 1.8) };
    case "spiral": { const a = one * Math.PI * 2; return { dx: Math.cos(a) * one * 0.55, dy: Math.sin(a) * one * 0.4, rot: -one * 180, alpha: q }; }
    case "drop": return { dy: -one * one * 1.3, alpha: clamp01(q * 1.5) };
    case "float": return { dy: one * 0.18 - Math.sin(q * Math.PI * 2) * 0.02, alpha: q };
    case "shake": return { dx: Math.sin(q * 36) * one * 0.06, alpha: clamp01(q * 1.6) };
    case "wipe": return { clip: { kind: "wipe", prog: q, ux: 1, uy: 0 } };
    case "circle": return { clip: { kind: "circle", prog: q } };
    case "center": return { clip: { kind: "center", prog: q } };
    case "morph": return { scale: 0.5 + 0.5 * q, rot: -one * 35, alpha: q };
    default: return {};
  }
}

const TR_DIR: Record<string, [number, number]> = {
  left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1],
  "top-left": [-0.7071, -0.7071], "top-right": [0.7071, -0.7071],
  "bottom-left": [-0.7071, 0.7071], "bottom-right": [0.7071, 0.7071],
};

export function transitionMod(type: string, side: "in" | "out", q: number, dir?: string): Partial<ItemMods> {
  const isIn = side === "in";
  const [vx, vy] = TR_DIR[dir ?? "left"] ?? [-1, 0];
  const fadeTail = isIn ? clamp01(q * 2.5) : 1 - clamp01((q - 0.75) / 0.25);
  const travel = (f: number) => {
    const k = isIn ? 1 - q : q;
    return { dx: vx * (isIn ? -k * f : k * f), dy: vy * (isIn ? -k * f : k * f) };
  };
  switch (type) {
    case "crossfade": return { alpha: isIn ? q : 1 - q };
    case "fadeBlack": return { alpha: isIn ? q : 1 - q, flash: { color: "#000000", alpha: Math.sin(Math.PI * q) * 0.88 } };
    case "fadeWhite": return { alpha: isIn ? q : 1 - q, flash: { color: "#ffffff", alpha: Math.sin(Math.PI * q) * 0.88 } };
    case "flash": return { alpha: isIn ? clamp01(q * 1.5) : 1 - clamp01((q - 0.35) * 1.5), flash: { color: "#ffffff", alpha: Math.sin(Math.PI * q) * 0.95 } };
    case "slide": return { ...travel(1.15), alpha: fadeTail };
    case "push": return { ...travel(1) };
    case "zoom": {
      const zOut = dir === "right";
      if (zOut) return isIn ? { scale: 0.45 + 0.55 * q, alpha: q } : { scale: 1 - 0.55 * q, alpha: 1 - q };
      return isIn ? { scale: 0.25 + 0.75 * q, alpha: q } : { scale: 1 + 0.5 * q, alpha: 1 - q };
    }
    case "spin": return isIn ? { rot: -(1 - q) * 360, scale: 0.4 + 0.6 * q, alpha: q } : { rot: q * 360, scale: 1 - 0.35 * q, alpha: 1 - q };
    case "roll": { const t = travel(1.1); return { ...t, rot: (vx !== 0 ? vx : -vy) * (isIn ? (1 - q) * 180 : q * 180) }; }
    case "wipe": return { clip: { kind: "wipe", prog: isIn ? q : 1 - q, ux: -vx, uy: -vy } };
    case "diag": return { clip: { kind: "wipe", prog: isIn ? q : 1 - q, ux: -0.7071, uy: -0.7071 } };
    case "glowSlide": return { ...travel(1.15), alpha: fadeTail };
    case "stretch": {
      const useX = Math.abs(vx) >= Math.abs(vy);
      if (isIn) { const s = Math.max(0.001, 0.02 + 0.98 * q); return useX ? { scaleX: s, alpha: clamp01(q / 0.15) } : { scaleY: s, alpha: clamp01(q / 0.15) }; }
      const s = Math.max(0.001, 1 - 0.98 * q);
      return useX ? { scaleX: s, alpha: 1 - clamp01((q - 0.85) / 0.15) } : { scaleY: s, alpha: 1 - clamp01((q - 0.85) / 0.15) };
    }
    case "circle": return { clip: { kind: "circle", prog: isIn ? q : 1 - q } };
    case "diamond": return { clip: { kind: "diamond", prog: isIn ? q : 1 - q } };
    case "barnDoor": return { clip: { kind: "barndoor", prog: isIn ? q : 1 - q } };
    case "blinds": return { clip: { kind: "blinds", prog: isIn ? q : 1 - q } };
    case "checker": return { clip: { kind: "checker", prog: isIn ? q : 1 - q } };
    case "grid": return { clip: { kind: "checker", prog: isIn ? q : 1 - q } };
    case "pixelate": { const steps = Math.floor(q * 8) / 8; return { alpha: isIn ? steps : 1 - steps }; }
    case "clock": return { clip: { kind: "clock", prog: isIn ? q : 1 - q } };
    case "ice": return { clip: { kind: "wipe", prog: isIn ? q : 1 - q, ux: -0.7071, uy: 0.7071 } };
    case "blurFade": return { alpha: isIn ? q : 1 - q, blur: Math.sin(Math.PI * q) * 13 };
    case "flashBlur": return { alpha: isIn ? q : 1 - q, blur: Math.sin(Math.PI * q) * 13, flash: { color: "#ffffff", alpha: Math.sin(Math.PI * q) * 0.75 } };
    case "glitch": { const j = Math.sin(Math.PI * q); return { alpha: isIn ? q : 1 - q, dx: (isIn ? 1 : -1) * Math.sin(q * 43) * 0.028 * j, dy: Math.cos(q * 37) * 0.012 * j }; }
    case "zoomCut": {
      const op = clamp01(q * 2), ip = clamp01(q * 2 - 1), xf = clamp01((q - 0.4) / 0.2);
      return isIn ? { scale: 2.8 - ip * 1.8, alpha: xf } : { scale: 1 + op * 1.8, alpha: 1 - xf };
    }
    case "zoomBlur": return isIn ? { scale: 1 + 0.6 * (1 - q), blur: 16 * (1 - q), alpha: q } : { scale: 1 + 0.6 * q, blur: 16 * q, alpha: 1 - q };
    default: return { alpha: isIn ? q : 1 - q };
  }
}

function mergeMods(acc: ItemMods, m: Partial<ItemMods>): void {
  if (m.dx) acc.dx += m.dx;
  if (m.dy) acc.dy += m.dy;
  if (m.scale != null) acc.scale *= m.scale;
  if (m.scaleX != null) acc.scaleX *= m.scaleX;
  if (m.scaleY != null) acc.scaleY *= m.scaleY;
  if (m.rot) acc.rot += m.rot;
  if (m.alpha != null) acc.alpha *= m.alpha;
  if (m.blur) acc.blur = Math.max(acc.blur, m.blur);
  if (m.flash) acc.flash = m.flash;
  if (m.clip) acc.clip = m.clip;
}

export function computeItemMods(
  item: Item,
  time: number,
  features: AudioFeatures,
  outTrans?: { type: string; dur: number; dir?: string },
): ItemMods {
  const acc: ItemMods = { dx: 0, dy: 0, scale: 1, scaleX: 1, scaleY: 1, rot: 0, alpha: 1, blur: 0, fxScale: 1 };
  // Reaction kartlarÄ± (yalnÄ±z "Layer itself")
  for (const rx of item.rx ?? []) {
    if (!rx.on) continue;
    let v = clamp01(rxSignal(rx.follows, features));
    if (rx.threshold != null && rx.threshold > 0) v = clamp01((v - rx.threshold) / Math.max(0.05, 1 - rx.threshold));
    if (rx.curve) v = applyCurve(v, rx.curve);
    if (rx.invert) v = 1 - v;
    const amt = rx.amount * v;
    if (rx.appliesTo === "fx") { acc.fxScale *= Math.max(0.05, 1 + amt * 0.9); continue; }
    if (rx.appliesTo === "blend") { acc.alpha *= clamp01(1 + amt * 0.6); continue; }
    switch (rx.modulates) {
      case "scale": acc.scale *= 1 + amt * 0.45; break;
      case "vizMotion": acc.scale *= 1 + amt * 0.3; break;
      case "opacity": acc.alpha *= clamp01(1 + amt * 0.6); break;
      case "rotation": acc.rot += amt * 24; break;
      case "offsetX": acc.dx += amt * 0.07; break;
      case "offsetY": acc.dy += amt * 0.07; break;
    }
  }
  const inP = item.inPoint ?? 0;
  const lenV = item.len ?? 0;
  const endT = lenV > 0 ? inP + lenV : Number.POSITIVE_INFINITY;
  // Motion'lar
  for (const mo of item.motions ?? []) {
    if (!mo.on || mo.type === "none") continue;
    if (mo.when === "in") {
      const start = inP + (mo.delay ?? 0);
      const end = start + Math.max(0.05, mo.dur);
      if (time < start) mergeMods(acc, motionState(mo.type, 0));
      else if (time < end) mergeMods(acc, motionState(mo.type, applyEasing(mo.easing, (time - start) / Math.max(0.05, mo.dur), mo.bezier, mo.points)));
    } else if (Number.isFinite(endT)) {
      const end = endT - (mo.delay ?? 0);
      const start = end - Math.max(0.05, mo.dur);
      if (time >= start && time < end) {
        const q = applyEasing(mo.easing, (time - start) / Math.max(0.05, mo.dur), mo.bezier, mo.points);
        mergeMods(acc, motionState(mo.type, 1 - q));
      }
    }
  }
  // GiriÅŸ geÃ§iÅŸi
  if (item.transitionIn && item.transitionIn.dur > 0 && time >= inP && time < inP + item.transitionIn.dur) {
    const q0 = (time - inP) / item.transitionIn.dur;
    const q = q0 * q0 * (3 - 2 * q0);
    mergeMods(acc, transitionMod(item.transitionIn.type, "in", q, item.transitionIn.dir));
  }
  // Ã‡Ä±kÄ±ÅŸ geÃ§iÅŸi (bir sonraki klibin transitionIn'i bu klibi bitiÅŸe sÃ¼rÃ¼kler)
  if (outTrans && outTrans.dur > 0 && Number.isFinite(endT)) {
    const start = endT - outTrans.dur;
    if (time >= start && time < endT) {
      const q0 = (time - start) / outTrans.dur;
      const q = q0 * q0 * (3 - 2 * q0);
      mergeMods(acc, transitionMod(outTrans.type, "out", q, outTrans.dir));
    }
  }
  return acc;
}

export function applyClipPath(
  ctx: CanvasRenderingContext2D,
  clip: { kind: string; prog: number; ux?: number; uy?: number },
  item: Item,
  w: number,
  h: number,
): void {
  const b = itemBoxPx(item, w, h);
  const prog = clamp01(clip.prog);
  ctx.beginPath();
  switch (clip.kind) {
    case "circle": {
      const R = Math.hypot(b.w, b.h) * 0.55 * prog + 0.001;
      ctx.arc(b.cx, b.cy, R, 0, Math.PI * 2);
      break;
    }
    case "diamond": {
      const rx = (b.w / 2 + 2) * prog + 0.001, ry = (b.h / 2 + 2) * prog + 0.001;
      ctx.moveTo(b.cx, b.cy - ry);
      ctx.lineTo(b.cx + rx, b.cy);
      ctx.lineTo(b.cx, b.cy + ry);
      ctx.lineTo(b.cx - rx, b.cy);
      ctx.closePath();
      break;
    }
    case "barndoor": {
      const hw = (b.w / 2) * prog;
      ctx.rect(b.cx - hw, b.y - 2, hw * 2, b.h + 4);
      break;
    }
    case "blinds": {
      const slats = 6, sh = b.h / slats;
      for (let i = 0; i < slats; i++) ctx.rect(b.x, b.y + i * sh, b.w * prog, sh);
      break;
    }
    case "checker": {
      const cols = 6, rows = 4, cw = b.w / cols, ch = b.h / rows;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        if ((i + j) / Math.max(1, cols + rows - 2) <= prog) ctx.rect(b.x + i * cw, b.y + j * ch, cw + 0.5, ch + 0.5);
      }
      break;
    }
    case "clock": {
      const R = Math.hypot(b.w, b.h);
      ctx.moveTo(b.cx, b.cy);
      ctx.arc(b.cx, b.cy, R, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.closePath();
      break;
    }
    case "center": {
      const mx = (b.w / 2) * (1 - prog), my = (b.h / 2) * (1 - prog);
      ctx.rect(b.x + mx, b.y + my, Math.max(0.1, b.w - mx * 2), Math.max(0.1, b.h - my * 2));
      break;
    }
    default: {
      // wipe: yarÄ±-dÃ¼zlem (box kÃ¶ÅŸeleri Ã¼zerinden prog)
      const ux = clip.ux ?? 1, uy = clip.uy ?? 0;
      const corners: [number, number][] = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
      const projs = corners.map(([x, y]) => (x - b.cx) * ux + (y - b.cy) * uy);
      const mn = Math.min(...projs), mx = Math.max(...projs);
      const thr = mn + (mx - mn) * prog;
      let poly = corners;
      for (let e = 0; e < 4 && poly.length > 2; e++) {
        const out: [number, number][] = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], nxt = poly[(i + 1) % poly.length];
          const pc = (cur[0] - b.cx) * ux + (cur[1] - b.cy) * uy;
          const pn = (nxt[0] - b.cx) * ux + (nxt[1] - b.cy) * uy;
          if (pc <= thr) out.push(cur);
          if ((pc <= thr) !== (pn <= thr)) {
            const u = (thr - pc) / Math.max(1e-9, pn - pc);
            out.push([cur[0] + (nxt[0] - cur[0]) * u, cur[1] + (nxt[1] - cur[1]) * u]);
          }
        }
        poly = out;
      }
      poly.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.closePath();
    }
  }
  ctx.clip();
}

