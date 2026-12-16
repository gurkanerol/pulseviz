import {
  makeBackground,
  makeEffect,
  makeImage,
  makeSpectrum,
  makeText,
  makeVideo,
  uid,
  type EffectType,
  type Item,
  type Project,
  type ReactorMap,
  type Scene,
  type SceneEffect,
} from "./types";

/**
 * Astrofox `.afx` (JSON) projesi -> PulseViz projesi dönüştürücü.
 * Beslenme kaynağı: astrofox-io/astrofox (MIT) — şema: DocumentSnapshot
 * (canvas + scenes[displays,effects] + reactors + timeline).
 * Sahne yapısı korunur: her Astrofox sahnesi bir PulseViz sahnesi olur.
 * Bkz. docs/astrofox-adopted.md
 */

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj {
  return v && typeof v === "object" ? (v as Obj) : {};
}
function arr(v: unknown): Obj[] {
  return Array.isArray(v) ? v.map(obj) : [];
}
function num(props: Obj, key: string, def: number): number {
  const v = props[key];
  return typeof v === "number" && Number.isFinite(v) ? v : def;
}
function str(v: unknown, def = ""): string {
  return typeof v === "string" ? v : def;
}
function colorOf(v: unknown, def: string): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    for (const c of v) if (typeof c === "string") return c;
  }
  return def;
}
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function pickIntensity(props: Obj, keys: string[], def = 0.5): number {
  for (const k of keys) {
    const v = props[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return def;
}

/** Astrofox reactor bağlarını PulseViz reaktörlerine yaklaşık çevirir (özellik: bass). */
function reactorMapFrom(layer: Obj, notes: string[], noted: { flag: boolean }): ReactorMap | undefined {
  const raw = obj(layer.reactors);
  const out: ReactorMap = {};
  const propMap: Record<string, "opacity" | "x" | "y" | "scale"> = {
    opacity: "opacity",
    x: "x",
    y: "y",
    scale: "scale",
    zoom: "scale",
  };
  for (const [key, val] of Object.entries(raw)) {
    const target = propMap[key];
    if (!target) continue;
    const b = obj(val);
    out[target] = {
      feature: "bass",
      min: num(b, "min", 0),
      max: num(b, "max", 1),
    };
    if (!noted.flag) {
      notes.push("Astrofox reactor bağları ses özelliği olarak 'bass'e yaklaştırıldı (kaynak reactor tanımı ayrıştırılmadı).");
      noted.flag = true;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export interface AfxConvertResult {
  project: Project;
  notes: string[];
}

const EFFECT_MAP: Record<string, { type: EffectType; keys: string[]; def?: number; norm?: (v: number) => number }> = {
  VignetteEffect: { type: "vignette", keys: ["darkness", "offset", "strength"] },
  KaleidoscopeEffect: { type: "kaleidoscope", keys: ["sides"], def: 0.5, norm: (v) => clamp(v / 12, 0.15, 1) },
  GlitchEffect: { type: "glitch", keys: ["strength", "amount"] },
  PixelateEffect: { type: "pixelate", keys: ["strength", "pixelSize", "amount"], norm: (v) => (v > 1 ? clamp(v / 40, 0.1, 1) : v) },
  MirrorEffect: { type: "mirror", keys: ["strength", "amount"], def: 0.85 },
  ScanlineEffect: { type: "scanline", keys: ["strength", "amount", "density"], def: 0.4 },
  FilmGrainEffect: { type: "filmgrain", keys: ["strength", "amount", "intensity"] },
  SepiaEffect: { type: "sepia", keys: ["strength", "amount"], def: 0.6 },
  RGBShiftEffect: { type: "rgbshift", keys: ["offset", "amount", "strength"], norm: (v) => (v > 1 ? clamp(v / 16, 0.05, 1) : v) },
  BloomEffect: { type: "bloom", keys: ["strength", "amount"] },
  BlurEffect: { type: "blur", keys: ["amount", "strength"], def: 0.3, norm: (v) => (v > 1 ? clamp(v / 20, 0.05, 1) : v) },
  HueSaturationEffect: { type: "hue", keys: ["hue", "hueOffset", "strength"], def: 0.5, norm: (v) => (Math.abs(v) > 1 ? clamp(Math.abs(v) / 180, 0.05, 1) : v) },
  FeedbackEffect: { type: "feedback", keys: ["strength", "amount"] },
  DistortionEffect: { type: "distortion", keys: ["strength", "amount"] },
};

export function convertAfxProject(raw: unknown): AfxConvertResult {
  const data = obj(raw);
  const notes: string[] = [];
  const noted = { flag: false };
  const canvas = obj(data.canvas);
  const W = clamp(num(canvas, "width", 854), 160, 7680);
  const H = clamp(num(canvas, "height", 480), 160, 4320);
  const bgColor = colorOf(canvas.backgroundColor, "#0b0f1c");

  const outScenes: Scene[] = [];
  const rawScenes = arr(data.scenes);

  const buildScene = (scene: Obj, idx: number): Scene => {
    const sprops = obj(scene.properties);
    const items: Item[] = [];
    if (idx === 0) {
      const bg = makeBackground();
      bg.color = bgColor;
      items.push(bg);
    }
    const cx = (props: Obj, wpx: number) => clamp01((num(props, "x", 0) + wpx / 2) / W);

    for (const disp of arr(scene.displays)) {
      const props = obj(disp.properties);
      const type = str(disp.type, "");
      const name = str(disp.displayName, str(disp.name, type));
      const visible = disp.enabled !== false;
      const opacity = clamp01(num(props, "opacity", 1));
      let created: Item | null = null;

      switch (type) {
        case "BarSpectrumDisplay": {
          const width = num(props, "width", 770);
          const height = num(props, "height", 240);
          const bw = num(props, "barWidth", -1);
          const bs = Math.max(0, num(props, "barSpacing", -1));
          const it = makeSpectrum("bars");
          it.name = name || "Spectrum";
          it.visible = visible;
          it.opacity = opacity;
          it.x = cx(props, width);
          it.y = clamp01((num(props, "y", 0) + height) / H);
          it.scale = clamp(width / (W * 0.92), 0.1, 3);
          it.bars = bw > 0 ? clamp(Math.round(width / Math.max(4, bw + bs)), 8, 160) : 64;
          it.maxHeight = clamp01(height / H);
          it.colorA = colorOf(props.color, "#ffffff");
          const shadow = props.shadowColor;
          it.colorB = Array.isArray(shadow) ? colorOf(shadow[1], "#333333") : it.colorA;
          it.glow = num(props, "shadowHeight", 0) > 0 ? 18 : 0;
          created = it;
          break;
        }
        case "RadialSpectrumDisplay": {
          const it = makeSpectrum("circular");
          it.name = name || "Radial";
          it.visible = visible;
          it.opacity = opacity;
          it.x = num(props, "x", 0) > 0 ? clamp01(num(props, "x", 0) / W) : 0.5;
          it.y = num(props, "y", 0) > 0 ? clamp01(num(props, "y", 0) / H) : 0.5;
          it.scale = clamp(num(props, "radius", 150) / (Math.min(W, H) * 0.22), 0.1, 3);
          it.bars = clamp(Math.round(num(props, "barCount", 64)), 8, 160);
          it.maxHeight = 0.45;
          it.colorA = colorOf(props.color, "#ffffff");
          it.glow = 14;
          created = it;
          break;
        }
        case "WaveSpectrumDisplay": {
          const width = num(props, "width", 770);
          const height = num(props, "height", 240);
          const it = makeSpectrum("wave");
          it.name = name || "Wave Spectrum";
          it.visible = visible;
          it.opacity = opacity;
          it.x = cx(props, width);
          it.y = clamp01((num(props, "y", 0) + height) / H);
          it.scale = clamp(width / (W * 0.92), 0.1, 3);
          it.bars = 96;
          it.maxHeight = clamp01(height / H);
          const fill = props.fillColor;
          it.colorB = colorOf(fill, "#c0c0c0");
          it.colorA = Array.isArray(fill) ? colorOf(fill[1], "#ffffff") : it.colorB;
          it.glow = 10;
          created = it;
          break;
        }
        case "SoundWaveDisplay": {
          const width = num(props, "width", W);
          const height = num(props, "height", H / 2);
          const mid = num(props, "midpoint", height / 2);
          const it = makeSpectrum("waveform");
          it.name = name || "Sound Wave";
          it.visible = visible;
          it.opacity = opacity;
          it.x = cx(props, width);
          it.y = clamp01((num(props, "y", 0) + mid) / H);
          it.scale = clamp(width / (W * 0.92), 0.1, 3);
          it.bars = 96;
          it.maxHeight = clamp01(height / H);
          it.colorA = colorOf(props.strokeColor, "#ffffff");
          it.colorB = it.colorA;
          it.glow = 8;
          created = it;
          break;
        }
        case "WaveformRingDisplay": {
          const it = makeSpectrum("ring");
          it.name = name || "Waveform Ring";
          it.visible = visible;
          it.opacity = opacity;
          it.x = num(props, "x", 0) > 0 ? clamp01(num(props, "x", 0) / W) : 0.5;
          it.y = num(props, "y", 0) > 0 ? clamp01(num(props, "y", 0) / H) : 0.5;
          it.scale = clamp(num(props, "radius", 160) / (Math.min(W, H) * 0.24), 0.1, 3);
          it.maxHeight = clamp(num(props, "amplitude", 80) / H / 0.45, 0.1, 0.95);
          it.colorA = colorOf(props.strokeColor, "#ffffff");
          const fill = props.fillColor;
          it.colorB = Array.isArray(fill) ? colorOf(fill[1], "#333333") : it.colorA;
          it.glow = 10;
          created = it;
          break;
        }
        case "TextDisplay": {
          const it = makeText(str(props.text, "Metin"), name || "Metin");
          it.visible = visible;
          it.opacity = opacity;
          it.fontSize = clamp(num(props, "size", 40) / H, 0.02, 0.6);
          it.color = colorOf(props.color, "#ffffff");
          const font = str(props.font, "");
          if (font) it.fontFamily = `${font}, sans-serif`;
          const px = num(props, "x", 0);
          const py = num(props, "y", 0);
          it.x = px > 0 ? clamp01(px / W) : 0.5;
          it.y = py > 0 ? clamp01(py / H) : 0.35;
          created = it;
          break;
        }
        case "ImageDisplay": {
          const src = str(props.src, "");
          const isBlank = !src || src.includes("blank") || src.startsWith("data:image/gif");
          const it = makeImage(src ? src.split(/[\\/]/).pop() ?? "Görsel" : "Görsel");
          it.name = name || it.name;
          it.visible = visible && !isBlank;
          it.opacity = opacity;
          const px = num(props, "x", 0);
          const py = num(props, "y", 0);
          it.x = px > 0 ? clamp01(px / W) : 0.5;
          it.y = py > 0 ? clamp01(py / H) : 0.5;
          it.scale = clamp01(num(props, "zoom", 1) * 0.6) || 0.6;
          if (src && !isBlank) it.sourcePath = src;
          created = it;
          if (isBlank) notes.push(`ImageDisplay "${name}" boş kaynakla geldi, gizli bırakıldı.`);
          break;
        }
        case "VideoDisplay": {
          const srcPath = str(props.sourcePath, "") || str(props.src, "");
          const isBlank = !srcPath || srcPath.includes("blank");
          const it = makeVideo(
            srcPath ? srcPath.split(/[\\/]/).pop() ?? "Video" : "Video",
            srcPath && !isBlank ? srcPath : undefined,
          );
          it.name = name || it.name;
          it.visible = visible && !isBlank;
          it.opacity = opacity;
          const px = num(props, "x", 0);
          const py = num(props, "y", 0);
          it.x = px > 0 ? clamp01(px / W) : 0.5;
          it.y = py > 0 ? clamp01(py / H) : 0.5;
          created = it;
          if (isBlank) notes.push(`VideoDisplay "${name}" boş kaynakla geldi, gizli bırakıldı.`);
          break;
        }
        case "ShapeDisplay":
        case "TunnelDisplay":
        case "MeshGridDisplay":
        case "GeometryDisplay":
          notes.push(`"${type}" desteklenmiyor, atlandı (PulseViz'de karşılığı yok).`);
          break;
        default:
          if (type) notes.push(`Bilinmeyen display "${type}" atlandı.`);
          break;
      }

      if (created) {
        const reactors = reactorMapFrom(disp, notes, noted);
        if (reactors) created.reactors = reactors;
        items.push(created);
      }
    }

    const effects: SceneEffect[] = [];
    for (const fx of arr(scene.effects)) {
      const props = obj(fx.properties);
      const type = str(fx.type, "");
      const mapped = EFFECT_MAP[type];
      if (!mapped) {
        if (type) notes.push(`Bilinmeyen efekt "${type}" atlandı.`);
        continue;
      }
      let intensity = pickIntensity(props, mapped.keys, mapped.def ?? 0.5);
      if (mapped.norm) intensity = mapped.norm(intensity);
      const e = makeEffect(mapped.type);
      e.name = str(fx.displayName, str(fx.name, e.name));
      e.visible = fx.enabled !== false;
      e.intensity = clamp01(intensity);
      effects.push(e);
    }

    return {
      id: str(scene.id, "") || uid(),
      name: str(scene.displayName, str(scene.name, `Sahne ${idx + 1}`)) || `Sahne ${idx + 1}`,
      visible: scene.enabled !== false,
      opacity: clamp01(num(sprops, "opacity", 1)),
      items,
      effects,
      reactors: reactorMapFrom(scene, notes, noted),
    };
  };

  if (rawScenes.length === 0) {
    const s = buildScene({}, 0);
    outScenes.push(s);
    notes.push("Projede sahne bulunamadı; boş bir sahne oluşturuldu.");
  } else {
    rawScenes.forEach((scene, idx) => outScenes.push(buildScene(scene, idx)));
  }

  const project: Project = {
    name: str(data.name, "Astrofox Projesi") || "Astrofox Projesi",
    width: Math.round(W),
    height: Math.round(H),
    scenes: outScenes,
  };
  return { project, notes };
}
