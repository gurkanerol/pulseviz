import {
  makeEffect,
  makeImage,
  makeLogo,
  makeOverlay,
  makeScene,
  makeSpectrum,
  makeText,
  type EffectType,
  type Item,
  type OverlayKind,
  type Project,
  type SceneEffect,
  type SpectrumItem,
} from "./types";

/**
 * pulseviz-w referans şablon kataloğu (28 şablon).
 * build() çıktıları bizim Item modeline çevrilir; frame'ler köşe-tabanlıdır.
 */

export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  needsImage?: boolean;
  swatch: [string, string];
  bg: { colors: string[]; direction?: "to-bottom" | "to-right" | "diagonal" | "radial" };
  build: () => { items: Item[]; effects: SceneEffect[] };
}

type P = Record<string, number | string | boolean | string[]>;

const STYLE_MAP: Record<string, SpectrumItem["style"]> = {
  bars: "bars", mirrorBars: "mirror", dots: "dotted", circleBars: "circular",
  line: "wave", circleLine: "radialwave", orb: "orb", timecode: "timecode",
  skyline: "skyline", neonWave: "neonwave", waveform: "waveform", scope: "scope",
  sphere: "sphere", terrain: "terrain", tunnel: "tunel", particles: "particles", drive: "drive",
};

function applyVizParams(it: SpectrumItem, params: P) {
  for (const [k, v] of Object.entries(params)) {
    switch (k) {
      case "colors": {
        const cols = v as string[];
        it.colors = cols;
        if (cols[0]) it.colorA = cols[0];
        if (cols[1]) it.colorB = cols[1];
        break;
      }
      case "count": it.bars = Number(v); break;
      case "amplitude": it.maxHeight = Number(v); break;
      case "glow": it.glow = Number(v); break;
      case "glowSize": it.glowSize = Number(v); break;
      case "reactivity": it.sensitivity = Number(v); break;
      case "radius": it.radius = Number(v); break;
      case "speed": it.speed = Number(v); break;
      case "thickness": it.thickness = Number(v); break;
      case "arc": it.arc = Number(v); break;
      case "twist": it.twist = Number(v); break;
      case "range": it.freqRange = v === "low" || v === "bass" ? "low" : "all"; it.viz = { ...it.viz, range: String(v) }; break;
      case "fill": it.fill = Boolean(v); break;
      case "horizon": it.horizon = Number(v) >= 0.99; break;
      case "echo": it.trails = Number(v); break;
      case "echoRings": it.echoCount = Number(v); break;
      case "echoSpread": it.echoSpread = Number(v); break;
      case "size": it.viz = { ...it.viz, size: Number(v) }; break;
      case "mode": it.viz = { ...it.viz, mode: String(v) }; break;
      case "format": it.viz = { ...it.viz, format: String(v) }; break;
      case "align": it.viz = { ...it.viz, align: String(v) }; break;
      case "frequency": it.viz = { ...it.viz, frequency: Number(v) }; break;
      case "gap": it.gap = Math.max(0, Math.min(0.9, Number(v) / 24)); break;
      case "corner": it.viz = { ...it.viz, corner: Number(v) }; break;
      case "fire": it.viz = { ...it.viz, fire: Number(v) }; break;
      case "mirrorLen": it.viz = { ...it.viz, mirrorLen: Number(v) }; break;
      case "mirrorBlur": it.viz = { ...it.viz, mirrorBlur: Number(v) }; break;
      case "mirrorOpacity": it.viz = { ...it.viz, mirrorOpacity: Number(v) }; break;
      case "shake": it.viz = { ...it.viz, shake: Number(v) }; break;
      default: it.viz = { ...it.viz, [k]: v as number | string | boolean };
    }
  }
}

function V(type: string, params: P = {}, opts?: { frame?: Item["frame"]; name?: string }): Item {
  const style = STYLE_MAP[type] ?? "bars";
  const it = makeSpectrum(style);
  it.name = opts?.name ?? type;
  applyVizParams(it, params);
  if (opts?.frame) it.frame = opts.frame;
  return it;
}

function OV(type: OverlayKind, params: P = {}, opts?: { frame?: Item["frame"]; name?: string }): Item {
  const it = makeOverlay(type, Array.isArray(params.colors) ? (params.colors as string[]) : undefined);
  it.name = opts?.name ?? it.name;
  if (typeof params.count === "number") it.ovCount = params.count;
  if (typeof params.size === "number") it.ovSize = params.size;
  if (typeof params.speed === "number") it.ovSpeed = params.speed;
  if (typeof params.mode === "string") it.ovMode = params.mode;
  if (typeof params.radius === "number") it.ovRadius = params.radius;
  if (typeof params.height === "number") it.ovHeight = params.height;
  if (typeof params.glow === "number") it.glow = params.glow;
  if (opts?.frame) it.frame = opts.frame;
  return it;
}

function FX(type: EffectType, params: P = {}): SceneEffect {
  const fx = makeEffect(type);
  const rec: Record<string, number | string> = {};
  for (const [k, v] of Object.entries(params)) if (typeof v === "number" || typeof v === "string") rec[k] = v;
  fx.params = rec;
  if (typeof params.strength === "number") fx.intensity = Math.max(0, Math.min(1, params.strength));
  if (typeof params.amount === "number") fx.intensity = Math.max(0, Math.min(1, params.amount));
  return fx;
}

function cover(frame: Item["frame"]): Item {
  const it = makeImage("kapak");
  it.name = "Cover art";
  it.fit = "fill";
  it.round = 3;
  it.frame = frame ?? { x: 0.31, y: 0.16, w: 0.38, h: 0.68 };
  return it;
}

function titleEl(text: string, y: number, size: number): Item {
  const it = makeText(text || "Your Title", "Title");
  it.fontFamily = "Bebas Neue";
  it.fontSize = size || 0.09;
  it.color = "#ffffff";
  it.align = "center";
  it.weight = 700;
  it.letterSpacing = 2;
  it.textGlow = 0.35;
  it.frame = { x: 0.06, y: y || 0.8, w: 0.88, h: 0.14 };
  return it;
}

function artistEl(text: string, y: number): Item {
  const it = makeText(text || "Your Artist — Your Track", "Artist");
  it.fontFamily = "Inter";
  it.fontSize = 0.035;
  it.color = "rgba(255,255,255,.85)";
  it.align = "center";
  it.weight = 500;
  it.frame = { x: 0.06, y: y || 0.915, w: 0.88, h: 0.06 };
  return it;
}

export const TEMPLATE_DEFS: TemplateDef[] = [
  { id: "cover-ring", name: "Cover Ring", description: "Your cover inside a white orb that bulges with the bass, with a red echo behind it and motes flying out on the drums", swatch: ["#e24b4b", "#f8fafc"], needsImage: true, bg: { colors: ["#0b0a10", "#17101a"] }, build: () => ({ items: [cover({ x: 0.3, y: 0.14, w: 0.4, h: 0.71 }), V("orb", { radius: 0.34, colors: ["#e24b4b", "#f8fafc", "#ffffff"], glow: 1.1 }), OV("motes", { count: 80, size: 0.5, colors: ["#ffffff", "#ffe4dc", "#fff3d6"] })], effects: [FX("vignette", { amount: 0.5 })] }) },
  { id: "night-drive", name: "Night Drive", description: "A road to a striped sun: light runs down the road on every kick, the city skyline follows the bass", swatch: ["#7e1d6b", "#22d3ee"], bg: { colors: ["#05010f", "#1e0b3c", "#7e1d6b", "#0a0418", "#05010f"] }, build: () => ({ items: [OV("starfield", { count: 150, colors: ["#ffffff", "#f9a8d4", "#7dd3fc"] }), OV("road", { speed: 1.2, colors: ["#f0abfc", "#f43f5e"] }), V("skyline", { count: 26, colors: ["#0f1b4d", "#312e81", "#fbbf24"] }), titleEl("NIGHT DRIVE", 0.06, 0.075)], effects: [FX("bloom", { strength: 0.55, threshold: 0.6 }), FX("vignette", { amount: 0.45 })] }) },
  { id: "ember-ring", name: "Ember Ring", description: "Flames round your logo or cover over real fire, with the artist and track under it. The flames burst up on the kick", swatch: ["#1a0a0a", "#ff8a00"], needsImage: true, bg: { colors: ["#1a0a0a", "#070202"] }, build: () => ({ items: [cover({ x: 0.33, y: 0.18, w: 0.34, h: 0.6 }), OV("flame", { radius: 0.3, count: 150, colors: ["#ff8a00", "#f43f5e", "#fde68a"] }), artistEl("Your Artist — Your Track", 0.86)], effects: [FX("bloom", { strength: 0.7, threshold: 0.5 }), FX("vignette", { amount: 0.65 })] }) },
  { id: "album-cover-blur", name: "Album Cover Blur", description: "Your cover, sharp in the middle over a blurred copy of itself, with a spectrum on each side", swatch: ["#27272a", "#e9d5ff"], needsImage: true, bg: { colors: ["#27272a", "#111113"] }, build: () => { const back = cover({ x: 0, y: 0, w: 1, h: 1 }); back.name = "Cover backdrop (blurred)"; back.opacity = 0.55; back.round = 0; return { items: [back, cover({ x: 0.34, y: 0.13, w: 0.32, h: 0.57 }), V("bars", { count: 28, colors: ["#e9d5ff", "#a855f7", "#f472b6"] }, { frame: { x: 0.02, y: 0.3, w: 0.26, h: 0.4 } }), V("bars", { count: 28, colors: ["#e9d5ff", "#a855f7", "#f472b6"] }, { frame: { x: 0.72, y: 0.3, w: 0.26, h: 0.4 } })], effects: [FX("pixelate", { pixelSize: 44 }), FX("vignette", { amount: 0.5 })] }; } },
  { id: "aurora", name: "Aurora", description: "Northern lights that brighten with the vocals over a starry sky and a terrain on the bass", swatch: ["#031a26", "#22c55e"], bg: { colors: ["#031a26", "#02141f"] }, build: () => ({ items: [OV("starfield", { count: 180, colors: ["#ffffff", "#a7f3d0", "#7dd3fc"] }), OV("aurora", { colors: ["#22c55e", "#22d3ee", "#a855f7"] }), V("terrain", { colors: ["#22c55e", "#0ea5e9", "#031a26"], amplitude: 0.8 })], effects: [] }) },
  { id: "halo-drop", name: "Halo Drop", description: "Your logo over a city skyline inside a white orb with a cyan rim that bursts up with the bass, with drifting snow", swatch: ["#1e414d", "#2fd3e0"], bg: { colors: ["#1e414d", "#0a1a24"] }, build: () => { const logo = makeLogo("PV"); logo.color = "#164e63"; logo.textColor = "#ffffff"; logo.fontSize = 0.16; logo.frame = { x: 0.41, y: 0.22, w: 0.18, h: 0.32 }; return { items: [logo, V("orb", { radius: 0.3, colors: ["#2fd3e0", "#f8fafc", "#ffffff"] }), OV("dust", { count: 260, colors: ["#ffffff"] }), V("skyline", { count: 30, colors: ["#0a1a24", "#1e414d", "#2fd3e0"] }, { frame: { x: 0, y: 0.55, w: 1, h: 0.45 } })], effects: [] }; } },
  { id: "vinyl-record", name: "Vinyl Record", description: "A spinning record with your cover as the label, ringed by outlined bars that hit with the kick", swatch: ["#0a0a0a", "#ef4444"], needsImage: true, bg: { colors: ["#0a0a0a", "#0d0d10"] }, build: () => ({ items: [V("circleBars", { count: 72, radius: 0.36, colors: ["#ef4444", "#f8fafc", "#ef4444"] }), cover({ x: 0.385, y: 0.245, w: 0.23, h: 0.41 }), titleEl("Your Title", 0.84, 0.06)], effects: [] }) },
  { id: "nebula-drive", name: "Nebula Drive", description: "A living nebula and hyperspace stars around a ring of bars", swatch: ["#7c3aed", "#22d3ee"], bg: { colors: ["#12061f", "#1e0b3c"] }, build: () => ({ items: [OV("nebula", { size: 1.15, colors: ["#7c3aed", "#22d3ee", "#f472b6"] }), OV("starfield", { count: 160, colors: ["#ffffff", "#c4b5fd", "#22d3ee"] }), V("circleBars", { count: 84, radius: 0.3, colors: ["#22d3ee", "#a855f7", "#f472b6"] }), V("particles", { count: 220, colors: ["#ffffff", "#7dd3fc", "#c4b5fd"] })], effects: [] }) },
  { id: "city-skyline", name: "City Skyline", description: "Two skylines whose towers rise with the music and whose windows light up on loud parts", swatch: ["#0f1b4d", "#fbbf24"], bg: { colors: ["#0f1b4d", "#1e2a5a", "#0a1029"] }, build: () => ({ items: [V("skyline", { count: 32, colors: ["#0f1b4d", "#fbbf24", "#fcd34d"] }), titleEl("CITY LIGHTS", 0.05, 0.07)], effects: [FX("bloom", { strength: 0.4, threshold: 0.7 })] }) },
  { id: "deep-space", name: "Deep Space", description: "Particles burst on drums, bass sphere, feedback trails", swatch: ["#3b82f6", "#f43f5e"], bg: { colors: ["#020617", "#0b1026"] }, build: () => ({ items: [V("particles", { count: 340, colors: ["#93c5fd", "#f43f5e", "#ffffff"] }), V("sphere", { radius: 0.3, colors: ["#3b82f6", "#f43f5e", "#ffffff"] })], effects: [FX("bloom", { strength: 0.6, threshold: 0.5 })] }) },
  { id: "milky-way", name: "Milky Way", description: "Night-sky photo, stars that streak on the kick, a warm light leak on the lead", swatch: ["#312e81", "#f59e0b"], bg: { colors: ["#312e81", "#0f0c29", "#050510"] }, build: () => ({ items: [OV("starfield", { count: 260, colors: ["#ffffff", "#e0e7ff", "#fde68a"] }), OV("lightLeak", { colors: ["#f59e0b", "#f97316", "#312e81"] }), V("circleLine", { radius: 0.3, colors: ["#e0e7ff", "#818cf8", "#f59e0b"] })], effects: [] }) },
  { id: "neon-pulse", name: "Neon Radial", description: "Radial bars on the mix, a bass ring inside, kick-driven bloom and RGB split", swatch: ["#22d3ee", "#a855f7"], bg: { colors: ["#030014", "#0b0620"] }, build: () => ({ items: [V("circleBars", { count: 96, radius: 0.33, amplitude: 0.7, colors: ["#22d3ee", "#a855f7", "#f472b6"] }), V("circleLine", { radius: 0.2, colors: ["#22d3ee", "#22d3ee", "#a855f7"], amplitude: 0.8 })], effects: [FX("bloom", { strength: 0.5, threshold: 0.55 }), FX("rgbshift", { amount: 3 })] }) },
  { id: "cover-pulse", name: "Cover Pulse", description: "Your cover art pulses on the kick inside a ring of bars, with a shockwave on every hit", swatch: ["#a855f7", "#f59e0b"], needsImage: true, bg: { colors: ["#1b1035", "#0a0618"] }, build: () => ({ items: [cover({ x: 0.35, y: 0.2, w: 0.3, h: 0.53 }), V("circleBars", { count: 80, radius: 0.36, colors: ["#f59e0b", "#a855f7", "#f472b6"] }), OV("ripple", { radius: 0.32, colors: ["#f59e0b", "#a855f7", "#f472b6"] })], effects: [] }) },
  { id: "liquid-bass", name: "Liquid Bass", description: "A glowing radial wave on the bass in a flowing colour field, ripples on the drums", swatch: ["#7e22ce", "#06b6d4"], bg: { colors: ["#1e0533", "#3b0764"] }, build: () => ({ items: [OV("nebula", { colors: ["#7e22ce", "#06b6d4", "#f472b6"] }), V("circleLine", { radius: 0.31, colors: ["#06b6d4", "#a855f7", "#f0abfc"], amplitude: 1.1, range: "bass" }), OV("ripple", { radius: 0.3, colors: ["#06b6d4", "#a855f7"] })], effects: [FX("distortion", { amount: 0.4 })] }) },
  { id: "kick-pump", name: "Kick Pump", description: "The frame pumps on the kick: bass orb, vocal wave, snare glow and hi-hat motes each move on their own stem", swatch: ["#4c1d95", "#22d3ee"], bg: { colors: ["#2e1065", "#0f0524"] }, build: () => ({ items: [V("orb", { radius: 0.27, colors: ["#22d3ee", "#a855f7", "#ffffff"] }), V("line", { colors: ["#f472b6", "#a855f7", "#22d3ee"] }, { frame: { x: 0.08, y: 0.62, w: 0.84, h: 0.3 } }), OV("motes", { count: 60, colors: ["#f9a8d4", "#22d3ee"] })], effects: [FX("vignette", { amount: 0.6 })] }) },
  { id: "horizon-wave", name: "Horizon Wave", description: "A neon wave on a horizon line across your cover that swells and glows with the bass, and the artist and track beside it", swatch: ["#3f3f46", "#f4f4f4"], needsImage: true, bg: { colors: ["#18181b", "#27272a"] }, build: () => ({ items: [cover({ x: 0, y: 0, w: 0.52, h: 1 }), V("neonWave", { horizon: 0.62, colors: ["#f8fafc", "#f472b6", "#22d3ee"] }), artistEl("Your Artist — Your Track", 0.9)], effects: [FX("vignette", { amount: 0.45 })] }) },
  { id: "neon-tunnel", name: "Neon Tunnel", description: "A 3D tunnel that bulges with the bass, a spinning portal gate and RGB split on hits", swatch: ["#f0abfc", "#22d3ee"], bg: { colors: ["#0a0014", "#12002b"] }, build: () => ({ items: [V("tunnel", { colors: ["#f0abfc", "#22d3ee", "#a855f7"] }), OV("portal", { radius: 0.26, colors: ["#f0abfc", "#22d3ee", "#a855f7"] })], effects: [FX("rgbshift", { amount: 4 })] }) },
  { id: "particle-burst", name: "Particle Burst", description: "Particles burst on every drum hit over a dotted equalizer and streaking stars", swatch: ["#140a2e", "#c4b5fd"], bg: { colors: ["#140a2e", "#07030f"] }, build: () => ({ items: [OV("starfield", { count: 140, colors: ["#ffffff", "#c4b5fd"] }), V("dots", { count: 36, colors: ["#c4b5fd", "#7c3aed", "#f472b6"] }), V("particles", { count: 260, colors: ["#e9d5ff", "#a78bfa", "#f472b6"] })], effects: [] }) },
  { id: "stage-lights", name: "Stage Lights", description: "Light beams that spread with the bass over a half-circle of bars, haze and a strobe on the big hits", swatch: ["#120318", "#f472b6"], bg: { colors: ["#120318", "#1e0525"] }, build: () => ({ items: [OV("beams", { colors: ["#f472b6", "#22d3ee", "#facc15"] }), V("circleBars", { count: 64, arc: 180, radius: 0.42, colors: ["#f472b6", "#e879f9", "#22d3ee"] }), OV("smoke", { count: 10, colors: ["#c4b5fd"] })], effects: [FX("bloom", { strength: 0.6, threshold: 0.5 })] }) },
  { id: "retro-grid", name: "Synthwave Grid", description: "Neon terrain that rolls with the bass, scanlines and a glitch on hits", swatch: ["#f43f5e", "#facc15"], bg: { colors: ["#1a0533", "#3b0764"] }, build: () => ({ items: [V("terrain", { colors: ["#f43f5e", "#facc15", "#22d3ee"] }), OV("road", { colors: ["#f43f5e", "#facc15"] })], effects: [FX("scanline", { amount: 0.6 }), FX("glitch", { strength: 0.35 })] }) },
  { id: "club-strobe", name: "Club Strobe", description: "Mirrored bars, strobe and shockwave on the kick, liquid warp on the bass", swatch: ["#f0abfc", "#22d3ee"], bg: { colors: ["#050510", "#0d0221"] }, build: () => ({ items: [V("mirrorBars", { count: 56, colors: ["#f0abfc", "#22d3ee", "#a855f7"] }), OV("ripple", { radius: 0.35, colors: ["#22d3ee", "#f0abfc"] })], effects: [FX("distortion", { amount: 0.55 }), FX("bloom", { strength: 0.7, threshold: 0.45 })] }) },
  { id: "storm-front", name: "Storm Front", description: "Storm clouds and drifting smoke, blue lightning flashes on every hit", swatch: ["#1e293b", "#7dd3fc"], bg: { colors: ["#1e293b", "#0b1220"] }, build: () => ({ items: [OV("smoke", { count: 22, size: 1.4, colors: ["#94a3b8"] }), V("bars", { count: 48, colors: ["#7dd3fc", "#3b82f6", "#e2e8f0"] }), OV("meteor", { colors: ["#bae6fd", "#7dd3fc"] })], effects: [FX("vignette", { amount: 0.6 })] }) },
  { id: "ocean-drift", name: "Ocean Drift", description: "Waves on rocks that ripple with the bass, floating bokeh lights", swatch: ["#0e7490", "#f8fafc"], bg: { colors: ["#0e7490", "#083344"] }, build: () => ({ items: [OV("bokeh", { count: 12, colors: ["#a5f3fc", "#f0abfc", "#fde68a"] }), V("line", { colors: ["#a5f3fc", "#22d3ee", "#f8fafc"], fill: true }, { frame: { x: 0, y: 0.42, w: 1, h: 0.55 } }), V("circleLine", { radius: 0.24, colors: ["#a5f3fc", "#67e8f9", "#f8fafc"] })], effects: [] }) },
  { id: "dreamy", name: "Dreamy", description: "Soft sunset gradient, big bokeh, film dust and a faded grade", swatch: ["#f9a8d4", "#c4b5fd"], bg: { colors: ["#f9a8d4", "#c4b5fd", "#fbcfe8"] }, build: () => ({ items: [OV("bokeh", { count: 16, size: 1.4, colors: ["#fda4af", "#fbcfe8", "#fef3c7"] }), OV("dust", { count: 160, colors: ["#ffffff"] }), titleEl("dreamy", 0.82, 0.08)], effects: [FX("colorGrade", { look: "faded", strength: 0.7 })] }) },
  { id: "vhs-tape", name: "VHS / Lo-fi", description: "Warm wave line on worn tape: VHS wobble, film grade, a soft flash on hits", swatch: ["#f97316", "#fde68a"], bg: { colors: ["#2b1608", "#120a04"] }, build: () => ({ items: [V("line", { colors: ["#f97316", "#fde68a", "#f43f5e"], fill: false })], effects: [FX("vhs", { amount: 0.9 }), FX("filmgrain", { amount: 0.16 }), FX("colorGrade", { look: "warm", strength: 0.6 })] }) },
  { id: "oscilloscope", name: "Oscilloscope", description: "A green phosphor trace that scrolls with the song on a curved CRT screen", swatch: ["#03140a", "#4ade80"], bg: { colors: ["#03140a", "#010805"] }, build: () => ({ items: [V("scope", { colors: ["#4ade80", "#22c55e", "#a7f3d0"] })], effects: [FX("vignette", { amount: 0.75 }), FX("scanline", { amount: 0.35 })] }) },
  { id: "minimal-bars", name: "Minimal Bars", description: "Clean white bars with a faint delayed echo and a type-only title", swatch: ["#0a0a0a", "#f5f5f5"], bg: { colors: ["#0a0a0a", "#050505"] }, build: () => ({ items: [V("bars", { count: 44, colors: ["#f5f5f5", "#d4d4d8", "#a1a1aa"], glow: 0.12 }), titleEl("Your Title", 0.82, 0.08)], effects: [FX("vignette", { amount: 0.35 })] }) },
  { id: "stem-stack", name: "Stem Stack", description: "One mirrored bar row per stem, each in its stem colour", swatch: ["#f97316", "#22d3ee"], bg: { colors: ["#0b0d12", "#11141c"] }, build: () => ({ items: [V("mirrorBars", { count: 48, colors: ["#f97316", "#fb923c", "#fdba74"] }, { frame: { x: 0.05, y: 0.02, w: 0.9, h: 0.3 } }), V("mirrorBars", { count: 48, colors: ["#22d3ee", "#38bdf8", "#7dd3fc"] }, { frame: { x: 0.05, y: 0.35, w: 0.9, h: 0.3 } }), V("mirrorBars", { count: 48, colors: ["#a3e635", "#84cc16", "#bef264"] }, { frame: { x: 0.05, y: 0.68, w: 0.9, h: 0.3 } })], effects: [] }) },
  { id: "audiogram", name: "Classic Audiogram", description: "Clean bars and a title, like the WaveVisual editor", swatch: ["#ffffff", "#0ea5e9"], bg: { colors: ["#ffffff", "#eef2f7"] }, build: () => { const t1 = makeText("Your Title", "Title"); t1.fontFamily = "Inter"; t1.fontSize = 0.084; t1.color = "#0f172a"; t1.align = "center"; t1.weight = 800; t1.frame = { x: 0.1, y: 0.14, w: 0.8, h: 0.12 }; const t2 = makeText("Your Artist — Your Track", "Artist"); t2.fontFamily = "Inter"; t2.fontSize = 0.03; t2.color = "#64748b"; t2.align = "center"; t2.weight = 500; t2.frame = { x: 0.1, y: 0.9, w: 0.8, h: 0.06 }; return { items: [t1, V("waveform", { colors: ["#0ea5e9", "#0284c7", "#38bdf8"] }, { frame: { x: 0.06, y: 0.62, w: 0.88, h: 0.3 } }), t2], effects: [] }; } },
  { id: "lyric-video", name: "Lyric Video", description: "Big animated words that follow the singing, over a simple background. Paste lyrics or an LRC file in the Lyrics panel.", swatch: ["#0ea5e9", "#a855f7"], bg: { colors: ["#05060a", "#111827"] }, build: () => { const it = makeText("♪", "Lyrics"); it.fontSize = 0.075; it.color = "#ffffff"; it.fontFamily = "Inter"; it.weight = 800; it.textGlow = 0.5; it.frame = { x: 0.05, y: 0.72, w: 0.9, h: 0.22 }; return { items: [it], effects: [] }; } },
];

/** Şablonu aktif sahneye uygular (audio kalır, görseller+efektler değişir, bg şablonunki olur). */
export function applyTemplateToProject(
  project: Project,
  def: TemplateDef,
  sceneId?: string,
  prebuilt?: { items: Item[]; effects: SceneEffect[] },
): Project {
  const built = prebuilt ?? def.build();
  // Şablon timeline'a 30 sn olarak gelir (ses süresi ne olursa olsun)
  for (const it of built.items) {
    if (!((it.len ?? 0) > 0)) it.len = 30;
    if (it.inPoint == null) it.inPoint = 0;
  }
  for (const fx of built.effects) {
    if (!((fx.len ?? 0) > 0)) fx.len = 30;
    if (fx.inPoint == null) fx.inPoint = 0;
  }
  const scenes = project.scenes.map((s, i) => {
    const isTarget = sceneId ? s.id === sceneId : i === 0;
    if (!isTarget) return s;
    return { ...s, items: built.items, effects: built.effects };
  });
  return {
    ...project,
    scenes: scenes.length ? scenes : [{ ...makeScene("Scene 1"), items: built.items, effects: built.effects }],
    bg: { colors: def.bg.colors, direction: def.bg.direction ?? "to-bottom" },
  };
}

/* ---- Uyumluluk: eski API ---- */
export type TemplateKind = string;
export const TEMPLATE_LIST: { kind: TemplateKind; label: string }[] = TEMPLATE_DEFS.map((d) => ({ kind: d.id, label: d.name }));

export function makeTemplate(kind: TemplateKind): Project {
  const def = TEMPLATE_DEFS.find((d) => d.id === kind) ?? TEMPLATE_DEFS[1];
  const built = def.build();
  for (const it of built.items) {
    if (!((it.len ?? 0) > 0)) it.len = 30;
    if (it.inPoint == null) it.inPoint = 0;
  }
  for (const fx of built.effects) {
    if (!((fx.len ?? 0) > 0)) fx.len = 30;
    if (fx.inPoint == null) fx.inPoint = 0;
  }
  const scene = makeScene("Scene 1");
  scene.items = built.items;
  scene.effects = built.effects;
  return { name: def.name, width: 1280, height: 720, scenes: [scene], bg: { colors: def.bg.colors, direction: def.bg.direction ?? "to-bottom" } };
}
