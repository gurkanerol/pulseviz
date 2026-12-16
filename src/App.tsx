import { useEffect, useMemo, useRef, useState } from "react";
import logoUrl from "./assets/pulseviz-icon.svg";
import brandUrl from "./assets/pulseviz-brand.svg";
import { parseSvgColors, svgToBlobUrl, toHexColor } from "./svg";
import { convertAfxProject } from "./afxImport";
import { AudioEngine } from "./audio";
import { isWhisperModelCached, loadWhisperModel, transcribeCaptions } from "./captions";
import { defaultOutputPath, isTauri, renderExport } from "./export";
import { applyCurve, applyEasing, computeFeatures, drawScene, evalAnim, itemBoxPx, rxSignal, splineSamples } from "./render";
import { drawSceneWmv, motionOffsetAt, slugToParamKey } from "./wmvRender";
import { TEMPLATE_DEFS, applyTemplateToProject, type TemplateDef } from "./templates";
import {
  AUDIO_FEATURE_LABELS,
  BLEND_MODES,
  EFFECT_CATALOG,
  defaultProject,
  makeBackground,
  makeEffect,
  makeImage,
  makeLogo,
  makeOverlay,
  makeScene,
  makeShape,
  makeSpectrum,
  makeText,
  makeVideo,
  makeYoutube,
  makeSubscribe,
  makeBell,
  makeLike,
  makeConfetti,
  normalizeProject,
  uid,
  flattenItems,
  type AnimProp,
  type BlendMode,
  type EffectShape,
  type ReactionCurve,
  type AudioFeatureName,
  type EffectType,
  type ExportSettings,
  type Item,
  type LookKey,
  type MediaFit,
  type MediaShapeMode,
  type Project,
  type ProjectAudioTrack,
  type ReactorBinding,
  type Scene,
  type SceneEffect,
  type SpectrumParam,
  type SpectrumItem,
} from "./types";

const BINS = 256;

/** Kompozisyon oranları — önizleme boyutu; export çözünürlüğü bundan bağımsızdır. */
const ASPECTS = [
  { key: "16:9", label: "16:9 Yatay", w: 1280, h: 720 },
  { key: "9:16", label: "9:16 Dikey", w: 720, h: 1280 },
  { key: "1:1", label: "1:1 Kare", w: 960, h: 960 },
  { key: "4:3", label: "4:3", w: 960, h: 720 },
  { key: "21:9", label: "21:9", w: 1680, h: 720 },
];

/** HandBrake tarzı export presetleri: sabit kalite (RF) + hız kademesi dengesi. */
const EXPORT_PRESETS: { name: string; desc: string; patch: Partial<ExportSettings> }[] = [
  {
    name: "Hızlı 720p", desc: "RF24 · ultrafast · anında paylaşım",
    patch: { encoder: "nvenc", speed: "fast", qualityMode: "crf", qualityValue: 24, bitrateMbps: 8, width: 1280, height: 720, fps: 30 },
  },
  {
    name: "HQ 1080p", desc: "RF19 · dengeli, HandBrake HQ muadili",
    patch: { encoder: "auto", speed: "balanced", qualityMode: "crf", qualityValue: 19, bitrateMbps: 14, width: 1920, height: 1080, fps: 30 },
  },
  {
    name: "VHQ 4K", desc: "RF17 · yavaş, yüksek detay",
    patch: { encoder: "auto", speed: "hq", qualityMode: "crf", qualityValue: 17, bitrateMbps: 28, width: 3840, height: 2160, fps: 30 },
  },
  {
    name: "YouTube 1080p", desc: "12 Mbps VBR · platform dostu sabit bit hızı",
    patch: { encoder: "auto", speed: "balanced", qualityMode: "bitrate", qualityValue: 20, bitrateMbps: 12, width: 1920, height: 1080, fps: 30 },
  },
  {
    name: "Arşiv", desc: "RF14 · en yavaş/en kaliteli (CPU x264)",
    patch: { encoder: "libx264", speed: "archive", qualityMode: "crf", qualityValue: 14, bitrateMbps: 20, width: 1920, height: 1080, fps: 30 },
  },
];

/** Spectrum gradient palet hazırları (WaveMotion paletleri tarzı). */
const SPECTRUM_PALETTES: { name: string; colors: string[] }[] = [
  { name: "Neon", colors: ["#22d3ee", "#a855f7", "#ff8800"] },
  { name: "Synthwave", colors: ["#ff71ce", "#b967ff", "#01cdfe"] },
  { name: "Sunset", colors: ["#f59e0b", "#ef4444", "#ec4899"] },
  { name: "Ocean", colors: ["#0ea5e9", "#2dd4bf", "#22d3ee"] },
  { name: "Toxic", colors: ["#84cc16", "#22c55e", "#14b8a6"] },
  { name: "Berry", colors: ["#ec4899", "#8b5cf6", "#6366f1"] },
  { name: "Ice", colors: ["#bae6fd", "#38bdf8", "#818cf8"] },
  { name: "Mono", colors: ["#f8fafc", "#94a3b8", "#334155"] },
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function fmt(t: number): string {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t % 1) * 100);
  return `${m}:${s.toString().padStart(2, "0")}.${cs.toString().padStart(2, "0")}`;
}

function fmtTC(sec: number, format: "ms" | "cs" | "frames"): string {
  const t = Math.max(0, sec || 0);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t % 1) * 100);
  if (format === "frames") {
    const h = Math.floor(t / 3600);
    const f = Math.floor((t % 1) * 30);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
  }
  if (format === "cs") return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function parseTC(str: string): number | null {
  const t = str.trim();
  if (!t) return null;
  const parts = t.split(":").map((p) => parseFloat(p));
  if (parts.some((p) => Number.isNaN(p))) return null;
  if (parts.length === 1) return Math.max(0, parts[0]);
  if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.max(0, parts[0] * 60 + parts[1] + parts[2] / 100);
  if (parts.length === 4) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / 30);
  return null;
}

/** Panel kartları için statik önizleme karoları (bir kez çizilir) */
function PreviewThumb(props: { items: Item[]; effects?: SceneEffect[]; bg?: Project["bg"] }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const levels = Array.from({ length: 256 }, (_, i) => {
      const f = i / 256;
      const beatPulse = Math.exp(-8 * ((1.2 * 2) % 1));
      return Math.max(0, Math.min(1, 0.28 + 0.5 * Math.abs(Math.sin(1.2 * 1.7 + i * 0.21)) * (1 - f * 0.55) + beatPulse * 0.3 * Math.max(0, 1 - f * 2.4)));
    });
    const waveform = Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.11 + 8) * 0.6 * Math.sin(i * 0.013 + 2));
    const features = computeFeatures(levels, waveform, { beat: 0.85, hits: 0.65, progress: 0.35 });
    const scene: Scene = { id: "thumb", name: "", visible: true, opacity: 1, items: props.items, effects: props.effects ?? [] };
    drawSceneWmv(ctx, c.width, c.height, [scene], props.bg ?? null, features, 1.2, 31, new Map(), new Map(), 124);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} width={260} height={146} className="thumb" />;
}

function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((props.value - props.min) / (props.max - props.min)) * 100));
  return (
    <div className="range-row slider-bar" style={{ "--p": `${pct}%` } as React.CSSProperties}>
      <span className="field-label">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(parseFloat(e.target.value))}
      />
      <output className="num-out">{props.display}</output>
    </div>
  );
}

type Clipboard =
  | { kind: "item"; item: Item }
  | { kind: "scene"; scene: Scene }
  | { kind: "effect"; effect: SceneEffect; source: "scene" | "item" };

function cloneWithNewIds<T extends { id: string; effects?: SceneEffect[] }>(value: T): T {
  const clone = JSON.parse(JSON.stringify(value)) as T;
  clone.id = uid();
  clone.effects?.forEach((e) => (e.id = uid()));
  return clone;
}

type FeatureHist = Record<AudioFeatureName, number>;

/** Reaksiyon başlığındaki canlı önizleme metresi (son ~1 sn sparkline). */
function ReactionMeter(props: {
  historyRef: React.RefObject<FeatureHist[]>;
  feature: AudioFeatureName;
  enabled: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = ref.current;
      const g = c?.getContext("2d");
      const hist = props.historyRef.current;
      if (c && g) {
        const W = c.width;
        const H = c.height;
        g.clearRect(0, 0, W, H);
        if (hist && hist.length > 1) {
          g.strokeStyle = props.enabled ? "#22d3ee" : "#556070";
          g.lineWidth = 1.5;
          g.beginPath();
          hist.forEach((h, i) => {
            const v = Math.max(0, Math.min(1, h[props.feature] ?? 0));
            const x = (i / (hist.length - 1)) * W;
            const y = H - 2 - v * (H - 4);
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          });
          g.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [props.historyRef, props.feature, props.enabled]);
  return <canvas ref={ref} width={72} height={20} className="reaction-meter" />;
}

/** WaveMotion tarzı hap (pill) slider: etiket + değer dolgu üzerinde. */
function PillSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((props.value - props.min) / (props.max - props.min)) * 100));
  return (
    <div className="range-row slider-bar" style={{ "--p": `${pct}%` } as React.CSSProperties}>
      <span className="field-label">{props.label}</span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value}
        onChange={(e) => props.onChange(parseFloat(e.target.value))} />
      <output className="num-out">{props.display}</output>
    </div>
  );
}

/** Spectrum parametre satırı (pill slider) + opsiyonel ses reaktörü (⚡). */
function ParamRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
  binding?: { feature: AudioFeatureName; min?: number; max?: number };
  onToggleReact?: () => void;
  onFeature?: (f: AudioFeatureName) => void;
}) {
  return (
    <div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <PillSlider label={props.label} value={props.value} min={props.min} max={props.max}
            step={props.step} display={props.display} onChange={props.onChange} />
        </div>
        {props.onToggleReact && (
          <button
            className={`fx-chip ${props.binding ? "active" : ""}`}
            title="Ses reaktörü: bu parametreyi ses ölçüsüne bağla"
            onClick={props.onToggleReact}
          >
            ⚡
          </button>
        )}
      </div>
      {props.binding && props.onFeature && (
        <div className="ctl-row">
          <span className="ctl-label">Ölçü</span>
          <select className="text-input" value={props.binding.feature}
            onChange={(e) => props.onFeature?.(e.target.value as AudioFeatureName)}>
            {(Object.keys(AUDIO_FEATURE_LABELS) as AudioFeatureName[]).map((f) => (
              <option key={f} value={f}>{AUDIO_FEATURE_LABELS[f]}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/** Tek boy (16px), renksiz/flat çizgi ikonlar — topbar + timeline ortak set */
function Svg16(children: React.ReactNode) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", display: "block" }}>{children}</svg>
  );
}
const IC = {
  undo: Svg16(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  redo: Svg16(<><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>),
  magnet: Svg16(<><path d="M5.5 7.5v5.5a6.5 6.5 0 0 0 13 0V7.5h-3.5v5.5a3 3 0 0 1-6 0V7.5H5.5z" /><line x1="5.5" y1="10.5" x2="9" y2="10.5" /><path d="M15 7.5h3.5v3H15z" fill="currentColor" stroke="none" /><line x1="6.2" y1="4.5" x2="5.5" y2="3.2" /><line x1="8.5" y1="4.5" x2="9.2" y2="3.2" /><line x1="4.2" y1="5.8" x2="3" y2="5.1" /><line x1="15.5" y1="4.5" x2="14.8" y2="3.2" /><line x1="17.8" y1="4.5" x2="18.5" y2="3.2" /><line x1="19.8" y1="5.8" x2="21" y2="5.1" /></>),
  magnetTl: Svg16(<><rect x="2" y="7" width="7.5" height="10" rx="1.8" fill="currentColor" stroke="none" /><rect x="14.5" y="7" width="7.5" height="10" rx="1.8" /><line x1="12" y1="5" x2="12" y2="19" /><line x1="12" y1="2" x2="12" y2="3" /><line x1="9.2" y1="2.8" x2="10" y2="3.6" /><line x1="14.8" y1="2.8" x2="14" y2="3.6" /><line x1="12" y1="21" x2="12" y2="22" /><line x1="9.2" y1="21.2" x2="10" y2="20.4" /><line x1="14.8" y1="21.2" x2="14" y2="20.4" /></>),
  tlHead: Svg16(<><rect x="2.5" y="6" width="8.5" height="4.5" rx="1.2" fill="currentColor" stroke="none" /><rect x="13.5" y="6" width="8" height="4.5" rx="1.2" /><rect x="5.5" y="13.5" width="12.5" height="4.5" rx="1.2" /><line x1="11.5" y1="3" x2="11.5" y2="21" /><polygon points="10,2.5 13,2.5 11.5,4.5" fill="currentColor" stroke="none" /></>),
  exportUp: Svg16(<><path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" /><line x1="12" y1="14" x2="12" y2="4" /><polyline points="8,8 12,4 16,8" /></>),
  inspSliders: Svg16(<><line x1="4" y1="6" x2="20" y2="6" /><circle cx="9" cy="6" r="2.2" fill="currentColor" stroke="none" /><line x1="4" y1="12" x2="20" y2="12" /><circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" /><line x1="4" y1="18" x2="20" y2="18" /><circle cx="10.5" cy="18" r="2.2" fill="currentColor" stroke="none" /></>),
  gear: Svg16(<><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>),
  audioSpk: Svg16(<><path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 6a8.5 8.5 0 0 1 0 12" /></>),
  fileSave: Svg16(<><path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><rect x="7" y="13" width="10" height="8" rx="1" fill="currentColor" stroke="none" /><path d="M8 3v5h7V3" /></>),
  fileSaveAs: Svg16(<><path d="M4 3h10l3.5 3.5V11" /><path d="M12 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2" /><path d="M7 3v4.5h6V3" /><rect x="6" y="13.5" width="6" height="6.5" rx="0.8" /><path d="M14.5 19.5l5.2-5.2a1.4 1.4 0 0 1 2 2l-5.2 5.2-2.8.8.8-2.8z" fill="currentColor" stroke="none" /></>),
  fileProjects: Svg16(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><line x1="3" y1="8.5" x2="21" y2="8.5" /><line x1="7" y1="4" x2="8.5" y2="8.5" /><line x1="12" y1="4" x2="13.5" y2="8.5" /><line x1="17" y1="4" x2="18.5" y2="8.5" /><polygon points="10,11.5 16,14.5 10,17.5" fill="currentColor" stroke="none" /></>),
  fileShare: Svg16(<><circle cx="18" cy="5.5" r="2.8" fill="currentColor" stroke="none" /><circle cx="6" cy="12" r="2.8" /><circle cx="18" cy="18.5" r="2.8" fill="currentColor" stroke="none" /><line x1="8.5" y1="10.6" x2="15.5" y2="6.9" /><line x1="8.5" y1="13.4" x2="15.5" y2="17.1" /></>),
  fileOpen: Svg16(<><path d="M3 6.5a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V11" /><path d="M3 6.5V18a2 2 0 0 0 2 2h13.5a2 2 0 0 0 1.9-1.4l1.6-5.2A1.5 1.5 0 0 0 20.6 11.5H6.5a2 2 0 0 0-1.9 1.4L3 18" fill="currentColor" /></>),
  splitTl: Svg16(<><rect x="2" y="8" width="7.5" height="10" rx="1.8" fill="currentColor" stroke="none" /><rect x="14.5" y="8" width="7.5" height="10" rx="1.8" /><line x1="12" y1="7" x2="12" y2="20" /><circle cx="10.2" cy="2.6" r="1.2" /><circle cx="13.8" cy="2.6" r="1.2" /><line x1="11.1" y1="3.5" x2="13.5" y2="6" /><line x1="12.9" y1="3.5" x2="10.5" y2="6" /></>),
  loop: Svg16(<><polyline points="17,2.5 20.5,6 17,9.5" /><path d="M3.5 11.5V9a3 3 0 0 1 3-3h14" /><polyline points="7,21.5 3.5,18 7,14.5" /><path d="M20.5 12.5V15a3 3 0 0 1-3 3h-14" /></>),
  canvas: Svg16(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></>),
  audioBars: Svg16(<><defs><linearGradient id="g-spec" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#34d399" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs><line x1="3" y1="13" x2="3" y2="16" stroke="url(#g-spec)" /><line x1="6.6" y1="9" x2="6.6" y2="19" stroke="url(#g-spec)" /><line x1="10.2" y1="4.5" x2="10.2" y2="20.5" stroke="url(#g-spec)" /><line x1="13.8" y1="7.5" x2="13.8" y2="18" stroke="url(#g-spec)" /><line x1="17.4" y1="10.5" x2="17.4" y2="19.5" stroke="url(#g-spec)" /><line x1="21" y1="12.5" x2="21" y2="17" stroke="url(#g-spec)" /></>),
  tabStyle: Svg16(<><defs><linearGradient id="g-style" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a78bfa" /><stop offset="1" stopColor="#f472b6" /></linearGradient></defs><path d="M18.5 3.5a2.1 2.1 0 0 1 3 3L11 17l-4 1 1-4L18.5 3.5z" fill="url(#g-style)" stroke="none" /><path d="M4 20c1.5 0 2.5-1 2.5-2.2 0-1-.8-1.8-1.8-1.8-1.2 0-2.2 1-2.2 2.5 0 .8.6 1.5 1.5 1.5z" fill="url(#g-style)" stroke="none" /></>),
  tabReaction: Svg16(<><defs><linearGradient id="g-react" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbbf24" /><stop offset="1" stopColor="#f97316" /></linearGradient></defs><path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" fill="url(#g-react)" stroke="none" /></>),
  tabLayout: Svg16(<><defs><linearGradient id="g-layout" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#3b82f6" /></linearGradient></defs><rect x="3" y="3" width="18" height="18" rx="2.2" stroke="url(#g-layout)" /><line x1="3" y1="9" x2="21" y2="9" stroke="url(#g-layout)" /><line x1="9.5" y1="9" x2="9.5" y2="21" stroke="url(#g-layout)" /><rect x="12" y="11.5" width="6.5" height="7" rx="1" fill="url(#g-layout)" stroke="none" /></>),
  tabAnim: Svg16(<><defs><linearGradient id="g-anim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f472b6" /><stop offset="1" stopColor="#a855f7" /></linearGradient></defs><circle cx="5.5" cy="17.5" r="2.2" stroke="url(#g-anim)" /><circle cx="11.5" cy="12.5" r="2.5" fill="url(#g-anim)" fillOpacity={0.35} stroke="none" /><circle cx="18" cy="6.5" r="3" fill="url(#g-anim)" stroke="none" /><path d="M7.2 15.8L10 13.8" stroke="url(#g-anim)" /></>),
  colorDrop: Svg16(<><defs><linearGradient id="g-color" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fb7185" /><stop offset="1" stopColor="#fbbf24" /></linearGradient></defs><path d="M12 2.8C12 2.8 5.5 9.8 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 9.8 12 2.8 12 2.8z" stroke="url(#g-color)" /><path d="M12 14.8h6.5a6.5 6.5 0 0 1-13 0H12z" fill="url(#g-color)" stroke="none" /></>),
  timecode: Svg16(<><rect x="2.5" y="6" width="19" height="12" rx="2.2" /><circle cx="9.2" cy="10.2" r="0.9" fill="currentColor" stroke="none" /><circle cx="9.2" cy="13.8" r="0.9" fill="currentColor" stroke="none" /><circle cx="14.8" cy="10.2" r="0.9" fill="currentColor" stroke="none" /><circle cx="14.8" cy="13.8" r="0.9" fill="currentColor" stroke="none" /><line x1="5.5" y1="9.5" x2="5.5" y2="14.5" /><line x1="12" y1="9.5" x2="12" y2="14.5" /><line x1="18.5" y1="9.5" x2="18.5" y2="14.5" /></>),
  rewind5: Svg16(<><path d="M5.5 9.5A7.5 7.5 0 1 1 6 16.5" /><polyline points="5.5,5.5 5.5,9.5 9.5,9.5" /><path d="M13.5 10.2h-2.4v2h1.6a1.4 1.4 0 0 1 0 2.8h-1.8" /></>),
  fwd5: Svg16(<><path d="M18.5 9.5A7.5 7.5 0 1 0 18 16.5" /><polyline points="18.5,5.5 18.5,9.5 14.5,9.5" /><path d="M13.2 10.2h-2.4v2h1.6a1.4 1.4 0 0 1 0 2.8h-1.8" /></>),
  backStart: Svg16(<><line x1="5.5" y1="5" x2="5.5" y2="19" /><polygon points="18.5,5.5 9.5,12 18.5,18.5" fill="currentColor" stroke="none" /></>),
  addPlus: Svg16(<><rect x="3" y="3" width="18" height="18" rx="4" fill="#18181B" stroke="none" /><line x1="12" y1="8" x2="12" y2="16" stroke="#ffffff" strokeWidth="2" /><line x1="8" y1="12" x2="16" y2="12" stroke="#ffffff" strokeWidth="2" /></>),
  console: Svg16(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3" /><path d="M12 15h5" /></>),
  download: Svg16(<><path d="M12 3v11m0 0 4-4m-4 4-4-4" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></>),
  info: Svg16(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 7.5h.01" strokeWidth="3" /></>),
  search: Svg16(<><circle cx="10.8" cy="10.8" r="6.8" /><line x1="15.8" y1="15.8" x2="21" y2="21" /><line x1="10.8" y1="8" x2="10.8" y2="13.6" /><line x1="8" y1="10.8" x2="13.6" y2="10.8" /></>),
  scissors: Svg16(<><circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 12 12" /><path d="M20 4 8.12 15.88" /><circle cx="6" cy="18" r="3" /><path d="M14.8 14.8 20 20" /></>),
  knife: Svg16(<><path d="m8 14-6 6h9v-3" /><path d="M18.37 3.63 8 14l3 3L21.37 6.63a2.12 2.12 0 1 0-3-3Z" /></>),
  trash: Svg16(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></>),
  copy: Svg16(<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>),
  paste: Svg16(<><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4a3 3 0 0 1 6 0" /><path d="M9.5 13h5M9.5 17h5" /></>),
  fast: Svg16(<><path d="m4 5 6 7-6 7" /><path d="m12 5 6 7-6 7" /></>),
  trimStart: Svg16(<><rect x="2" y="8" width="7.5" height="10" rx="1.8" strokeDasharray="2.2 2.2" /><rect x="14.5" y="8" width="7.5" height="10" rx="1.8" fill="currentColor" stroke="none" /><line x1="12" y1="6.5" x2="12" y2="20" /><polygon points="10.2,3.2 13.8,3.2 12,5.6" fill="currentColor" stroke="none" /><line x1="7.5" y1="11.2" x2="4" y2="14.8" /><line x1="4" y1="11.2" x2="7.5" y2="14.8" /></>),
  trimEnd: Svg16(<><rect x="2" y="8" width="7.5" height="10" rx="1.8" fill="currentColor" stroke="none" /><rect x="14.5" y="8" width="7.5" height="10" rx="1.8" strokeDasharray="2.2 2.2" /><line x1="12" y1="6.5" x2="12" y2="20" /><polygon points="10.2,3.2 13.8,3.2 12,5.6" fill="currentColor" stroke="none" /><line x1="16.5" y1="11.2" x2="20" y2="14.8" /><line x1="20" y1="11.2" x2="16.5" y2="14.8" /></>),
  fit: Svg16(<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></>),
};

/** Element ikonları (kullanıcı SVG seti) */
function ImageElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <rect x="34" y="24" width="70" height="62" rx="8" fill="#9B7BFF" />
      <rect x="24" y="38" width="72" height="64" rx="8" fill="#1F2B3E" />
      <circle cx="44" cy="56" r="7" fill="#FF869A" />
      <polygon points="30,96 52,68 68,84 80,72 90,96" fill="#3FE0D0" />
    </svg>
  );
}
function VideoElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <rect x="20" y="34" width="60" height="60" rx="10" fill="#3FE0D0" />
      <polygon points="86,52 108,38 108,90 86,76" fill="#9B7BFF" />
      <polygon points="44,49 44,79 65,64" fill="#141C2B" />
    </svg>
  );
}
function TextElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <rect x="26" y="28" width="76" height="14" rx="5" fill="#3FE0D0" />
      <rect x="57" y="42" width="14" height="58" rx="5" fill="#9B7BFF" />
      <rect x="78" y="64" width="24" height="10" rx="4" fill="#FF869A" />
      <rect x="78" y="80" width="18" height="10" rx="4" fill="#FF869A" />
    </svg>
  );
}
function RectElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <rect x="24" y="34" width="80" height="60" rx="8" fill="none" stroke="#9B7BFF" strokeWidth="8" strokeDasharray="14 10" />
      <rect x="38" y="46" width="52" height="36" rx="5" fill="#FF869A" />
    </svg>
  );
}
function CircleElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <circle cx="64" cy="64" r="34" fill="none" stroke="#9B7BFF" strokeWidth="8" strokeDasharray="14 10" />
      <circle cx="64" cy="64" r="20" fill="#3FE0D0" />
    </svg>
  );
}
function SolidElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <polygon points="64,22 102,44 102,84 64,106 26,84 26,44" fill="#3FE0D0" />
      <polygon points="64,22 102,44 64,66 26,44" fill="#9B7BFF" />
      <polygon points="64,66 102,44 102,84 64,106" fill="#FF869A" />
    </svg>
  );
}

function MusicElIcon() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <rect x="8" y="8" width="112" height="112" rx="24" fill="#141C2B" />
      <rect x="44" y="34" width="46" height="12" rx="5" fill="#9B7BFF" />
      <rect x="44" y="34" width="10" height="52" rx="4" fill="#3FE0D0" />
      <rect x="80" y="34" width="10" height="44" rx="4" fill="#3FE0D0" />
      <ellipse cx="42" cy="86" rx="14" ry="10" fill="#3FE0D0" />
      <ellipse cx="78" cy="78" rx="14" ry="10" fill="#FF869A" />
    </svg>
  );
}

/** Spectrum tipi simgeleri (WaveMotion'daki minik ikon ızgarası tarzı). */
function SpectrumIcon({ style }: { style: SpectrumItem["style"] }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
  };
  switch (style) {
    case "bars":
      return (<svg {...common}><path d="M5 20v-5M10 20V8M15 20v-9M20 20V5" /></svg>);
    case "mirror":
      return (<svg {...common}><path d="M5 7v10M10 5v14M15 8v8M20 6v12" /></svg>);
    case "wave":
      return (<svg {...common}><path d="M3 12c3-6 6-6 9 0s6 6 9 0" /></svg>);
    case "dotted":
      return (
        <svg {...common} stroke="none" fill="currentColor">
          <circle cx="5" cy="16" r="1.6" /><circle cx="5" cy="10" r="1.6" />
          <circle cx="10" cy="17" r="1.6" /><circle cx="10" cy="11" r="1.6" /><circle cx="10" cy="5" r="1.6" />
          <circle cx="15" cy="17" r="1.6" /><circle cx="15" cy="12" r="1.6" />
          <circle cx="20" cy="18" r="1.6" /><circle cx="20" cy="12" r="1.6" /><circle cx="20" cy="6" r="1.6" />
        </svg>
      );
    case "circular":
      return (<svg {...common}><circle cx="12" cy="12" r="4.5" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></svg>);
    case "radialwave":
      return (<svg {...common}><path d="M12 4c3 0 5 1 6 3 2 1 3 3 3 5-1 1-1 3-3 4-1 2-3 4-6 4s-5-1-6-3c-2-1-3-3-3-5 1-1 1-3 3-4 1-2 3-4 6-4z" /></svg>);
    case "orb":
      return (<svg {...common}><circle cx="12" cy="12" r="5" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="9" strokeDasharray="3 3" /></svg>);
    case "neonwave":
      return (<svg {...common}><path d="M3 12c3-6 6-6 9 0s6 6 9 0" strokeWidth={3.4} opacity={0.35} /><path d="M3 12c3-6 6-6 9 0s6 6 9 0" strokeWidth={1.1} /></svg>);
    case "skyline":
      return (<svg {...common}><path d="M4 20V10h4v10M8 20V6h5v14M13 20v-8h4v8M17 20V9h3v11M3 20h18" /></svg>);
    case "sphere":
      return (<svg {...common}><circle cx="12" cy="12" r="7" /><ellipse cx="12" cy="12" rx="7" ry="2.6" /><ellipse cx="12" cy="12" rx="2.6" ry="7" /></svg>);
    case "particles":
      return (
        <svg {...common} stroke="none" fill="currentColor">
          <circle cx="5" cy="6" r="1.3" /><circle cx="12" cy="4" r="1.3" /><circle cx="19" cy="7" r="1.3" />
          <circle cx="7" cy="12" r="1.3" /><circle cx="16" cy="13" r="1.3" /><circle cx="9" cy="19" r="1.3" />
          <circle cx="18" cy="19" r="1.3" /><circle cx="12" cy="9" r="1.3" />
        </svg>
      );
    case "waveform":
      return (<svg {...common}><path d="M3 12l3-5 3 10 3-14 3 11 3-2h3" /></svg>);
    case "ring":
      return (<svg {...common}><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" /></svg>);
    case "nebula360":
      return (<svg {...common}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" opacity={0.7} /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2" /></svg>);
    case "nebulakure":
      return (<svg {...common}><circle cx="12" cy="12" r="8" fill="currentColor" opacity={0.45} stroke="none" /><circle cx="12" cy="12" r="4.5" strokeDasharray="2.5 2.5" /></svg>);
    case "filament":
      return (<svg {...common}><path d="M3 16c5-9 10 3 18-3" /><path d="M3 10c6-5 11 4 18-1" opacity={0.6} /><path d="M4 20c6-4 10 2 16-2" opacity={0.35} /></svg>);
    case "gazbulutu":
      return (<svg {...common}><path d="M7 18a4 4 0 1 1 .6-7.9A5.5 5.5 0 0 1 18 12a3.5 3.5 0 0 1-1 6.5z" /></svg>);
    case "volumetrik":
      return (<svg {...common}><circle cx="12" cy="12" r="8" /><path d="M6 15c2-4 4 2 6-2s4 1 6-2" /><circle cx="9" cy="9" r="0.8" fill="currentColor" stroke="none" /><circle cx="16" cy="8" r="0.8" fill="currentColor" stroke="none" /></svg>);
    case "tunel":
      return (<svg {...common}><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none" /></svg>);
    case "galaxy":
      return (<svg {...common}><path d="M12 12c0-3 2-5 5-5M12 12c0 3-2 5-5 5M12 12c-3 0-5-2-5-5M12 12c3 0 5 2 5 5" /><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" /></svg>);
    case "blokfont":
      return (<svg {...common}><path d="M4 20l4-12h4l-4 12zM10 20l4-12h4l-4 12z" /><path d="M4 8h14" strokeWidth={1.2} /></svg>);
    case "fisheye":
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg>);
    case "cdjewel":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="2" /><circle cx="12" cy="12" r="5.5" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>);
    case "applecd":
      return (<svg {...common}><circle cx="12" cy="11" r="7" /><circle cx="12" cy="11" r="2" fill="currentColor" stroke="none" /><path d="M7 21h10" strokeWidth={2.6} /></svg>);
    case "cdMorph":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg>);
    case "jewelCase":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="1.5" /><circle cx="13" cy="12" r="5" /></svg>);
    case "barber":
      return (<svg {...common}><rect x="9" y="3" width="6" height="18" rx="2" /><path d="M9 9l6 3M9 15l6 3" /></svg>);
    case "block3d":
      return (<svg {...common}><path d="M5 19V8l7-3 7 3v11" /><path d="M5 8l7 3 7-3" opacity=".6" /></svg>);
    case "galaxy2":
      return (<svg {...common}><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" /><path d="M12 10.2a1.8 1.8 0 0 1 1.8 1.8c0 3-3 6-3 6s-4-3-4-6c0-2 1.5-3.6 3.6-3.8" /></svg>);
    case "sunCore":
      return (<svg {...common}><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5" /></svg>);
    case "tunnel2":
      return (<svg {...common}><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="10" /></svg>);
    case "nebula2":
      return (<svg {...common}><circle cx="10" cy="10" r="3.5" /><circle cx="15" cy="14" r="4.5" /><circle cx="8" cy="16" r="2" /></svg>);
    case "yt3d":
      return (<svg {...common}><rect x="3" y="6" width="18" height="12" rx="3" /><polygon points="10.5,9.5 15.5,12 10.5,14.5" fill="currentColor" stroke="none" /></svg>);
    case "wave5":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="5" /><path d="M5 13c2-4 4-4 6 0s4 4 8 0" /></svg>);
    case "text3d":
      return (<svg {...common}><path d="M5 19V8l7-3 7 3v11" /><path d="M5 8l7 3 7-3" opacity=".6" /></svg>);
    case "squircle":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="5" /><path d="M5 13c2-4 4-4 6 0s4 4 8 0" /></svg>);
    default:
      return (<svg {...common}><path d="M5 20v-6M12 20V6M19 20v-9" /></svg>);
  }
}

/** Açılır menü (üst menü: Katman / Efekt / Şablon). */
function MenuDropdown(props: {
  label: string;
  header?: string;
  align?: "left" | "right";
  noArrow?: boolean;
  items: ({ label: string; hint?: string; disabled?: boolean; icon?: React.ReactNode; onClick: () => void } | { header: string })[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-wrap">
      <button className="menu-btn" onClick={() => setOpen((v) => !v)}>
        {props.label}{props.noArrow ? "" : " ▾"}
      </button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={() => setOpen(false)} />
          <div className="menu-popup" style={props.align === "right" ? { right: 0 } : undefined}>
            {props.header && <div className="menu-head">{props.header}</div>}
            {props.items.map((it, i) =>
              "header" in it ? (
                <div key={i} className="menu-head">{it.header}</div>
              ) : (
                <button
                  key={i}
                  className="menu-item"
                  disabled={it.disabled}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center" }}>{it.icon && <span className="menu-item-ic">{it.icon}</span>}<span>{it.label}</span></span>
                  {it.hint && <span className="muted small">{it.hint}</span>}
                </button>
              ),
            )}
          </div>
        </>
      )}
    </div>
  );
}

const SHAPE_OPTIONS: { value: EffectShape; label: string }[] = [
  { value: "full", label: "Tam Ekran" },
  { value: "box", label: "□ Box" },
  { value: "circle", label: "◯ Daire" },
  { value: "triangle", label: "△ Üçgen" },
];

/** Efekt sahne kontrolleri: opacity + blend + şekil maskesi (sahne + katman efektlerinde ortak). */
function FxStageControls(props: {
  fx: SceneEffect;
  onPatch: (p: Partial<SceneEffect>) => void;
  compact?: boolean;
}) {
  const { fx, onPatch } = props;
  const compact = props.compact ?? false;
  const shape: EffectShape =
    fx.shape ?? (fx.type === "blurBox" ? "box" : fx.type === "blurCircle" ? "circle" : fx.type === "blurTriangle" ? "triangle" : "full");
  const setShape = (s: EffectShape) =>
    onPatch({
      shape: s,
      shapeX: fx.shapeX ?? 0.5,
      shapeY: fx.shapeY ?? 0.5,
      shapeSize: fx.shapeSize ?? 0.45,
      shapeSoft: fx.shapeSoft ?? 0.35,
      shapeRot: fx.shapeRot ?? 0,
    });
  const masked = shape !== "full";
  const [blendOpen, setBlendOpen] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className="fx-stage">
      <div className="fx-stage-row">
        <span className="fx-stage-lab">Opasite</span>
        <input
          type="range" min={0} max={1} step={0.01}
          value={fx.opacity ?? 1}
          onChange={(e) => onPatch({ opacity: parseFloat(e.target.value) })}
          title="Efekt sonucunun opaklığı"
        />
        <span className="ctl-val">{(fx.opacity ?? 1).toFixed(2)}</span>
        <button
          type="button"
          className="fx-stage-blend btn"
          style={{ display: "flex", alignItems: "center", gap: 6 }}
          title="Karışım modu (blending)"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setBlendOpen({ x: r.left, y: r.bottom + 4 }); }}
        >
          <span>{BLEND_MODES.find((b) => b.value === (fx.blendMode ?? "normal"))?.label.split(" (")[0] ?? "Normal"}</span><span>▾</span>
        </button>
        {blendOpen && (
          <>
            <div style={{ position: "fixed", inset: 0, zIndex: 60 }} onClick={() => setBlendOpen(null)} />
            <div className="row-menu" style={{ left: Math.max(8, Math.min(blendOpen.x, window.innerWidth - 230)), top: Math.max(8, Math.min(blendOpen.y, window.innerHeight - 420)), width: 220, maxHeight: 400, overflowY: "auto", zIndex: 61 }} onClick={(e) => e.stopPropagation()} onMouseLeave={() => setBlendOpen(null)}>
              {BLEND_MODES.map((b) => (
                <button key={b.value} style={(fx.blendMode ?? "normal") === b.value ? { color: "#e9d5ff", fontWeight: 700 } : undefined} onClick={() => { onPatch({ blendMode: b.value as BlendMode }); setBlendOpen(null); }}>{(fx.blendMode ?? "normal") === b.value ? "✓ " : ""}{b.label.split(" (")[0]}</button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="fx-stage-row">
        <span className="fx-stage-lab">Maske</span>
        {SHAPE_OPTIONS.map((o) => (
          <button
            key={o.value}
            className={`fx-chip ${shape === o.value ? "active" : ""}`}
            onClick={() => setShape(o.value)}
            title={o.value === "full" ? "Maskesiz (tam ekran)" : `Yalnızca ${o.label} içinde uygula`}
          >
            {compact
              ? o.value === "full" ? "Tam" : o.value === "box" ? "Box" : o.value === "circle" ? "Daire" : "Üçgen"
              : o.label}
          </button>
        ))}
        {masked && (
          <button
            className={`fx-chip ${fx.invertShape ? "active" : ""}`}
            onClick={() => onPatch({ invertShape: !fx.invertShape })}
            title="Ters: şeklin dışı etkilenir, içi net kalır"
          >
            Ters
          </button>
        )}
      </div>
      {masked && compact && (
        <div className="fx-stage-row">
          <span className="fx-stage-lab" style={{ width: "auto" }}>X</span>
          <input type="range" min={0} max={1} step={0.01} value={fx.shapeX ?? 0.5}
            onChange={(e) => onPatch({ shapeX: parseFloat(e.target.value) })} />
          <span className="ctl-val">{((fx.shapeX ?? 0.5) * 100).toFixed(0)}%</span>
          <span className="fx-stage-lab" style={{ width: "auto" }}>Y</span>
          <input type="range" min={0} max={1} step={0.01} value={fx.shapeY ?? 0.5}
            onChange={(e) => onPatch({ shapeY: parseFloat(e.target.value) })} />
          <span className="ctl-val">{((fx.shapeY ?? 0.5) * 100).toFixed(0)}%</span>
        </div>
      )}
      {masked && !compact && (
        <>
          <div className="fx-stage-row">
            <span className="fx-stage-lab">Konum X</span>
            <input type="range" min={0} max={1} step={0.01} value={fx.shapeX ?? 0.5}
              onChange={(e) => onPatch({ shapeX: parseFloat(e.target.value) })} />
            <span className="ctl-val">{((fx.shapeX ?? 0.5) * 100).toFixed(0)}%</span>
          </div>
          <div className="fx-stage-row">
            <span className="fx-stage-lab">Konum Y</span>
            <input type="range" min={0} max={1} step={0.01} value={fx.shapeY ?? 0.5}
              onChange={(e) => onPatch({ shapeY: parseFloat(e.target.value) })} />
            <span className="ctl-val">{((fx.shapeY ?? 0.5) * 100).toFixed(0)}%</span>
          </div>
        </>
      )}
      {masked && (
        <>
          <div className="fx-stage-row">
            <span className="fx-stage-lab" style={compact ? { width: 26 } : undefined}>{compact ? "Boy" : "Boyut"}</span>
            <input type="range" min={0.1} max={1} step={0.01} value={fx.shapeSize ?? 0.45}
              onChange={(e) => onPatch({ shapeSize: parseFloat(e.target.value) })} />
            <span className="ctl-val">{((fx.shapeSize ?? 0.45) * 100).toFixed(0)}%</span>
            <span className="fx-stage-lab" style={{ width: compact ? 30 : 72 }}>{compact ? "Yum" : "Yumuşak"}</span>
            <input type="range" min={0} max={1} step={0.01} value={fx.shapeSoft ?? 0.35}
              onChange={(e) => onPatch({ shapeSoft: parseFloat(e.target.value) })} title="Kenar yumuşaklığı" />
            <span className="ctl-val">{((fx.shapeSoft ?? 0.35) * 100).toFixed(0)}%</span>
          </div>
          {shape !== "circle" && (
            <div className="fx-stage-row">
              <span className="fx-stage-lab">{compact ? "Dön" : "Döndürme"}</span>
              <input type="range" min={-180} max={180} step={1} value={fx.shapeRot ?? 0}
                onChange={(e) => onPatch({ shapeRot: parseFloat(e.target.value) })} />
              <span className="ctl-val">{Math.round(fx.shapeRot ?? 0)}°</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Efekt zinciri editörü (sahne efektleri için). */
function EffectsEditor(props: {
  effects: SceneEffect[];
  onChange: (effects: SceneEffect[]) => void;
  onCopyEffect?: (fx: SceneEffect) => void;
  pasteLabel?: string | null;
  onPasteEffect?: () => void;
}) {
  const [newType, setNewType] = useState<EffectType>("vignette");
  const [openFxId, setOpenFxId] = useState<string | null>(null);
  const patch = (id: string, p: Partial<SceneEffect>) =>
    props.onChange(props.effects.map((e) => (e.id === id ? { ...e, ...p } : e)));
  return (
    <div>
      <div className="ctl-row">
        <select value={newType} onChange={(e) => setNewType(e.target.value as EffectType)}>
          {EFFECT_CATALOG.map((c) => (
            <option key={c.type} value={c.type}>{c.label}</option>
          ))}
        </select>
        <button onClick={() => {
          const nf = makeEffect(newType);
          props.onChange([...props.effects, nf]);
          setOpenFxId(nf.id);
        }}>+ Ekle</button>
        {props.pasteLabel && props.onPasteEffect && (
          <button onClick={props.onPasteEffect} title="Panodaki efekti buraya yapıştır">
            📋 {props.pasteLabel}
          </button>
        )}
      </div>
      {props.effects.map((fx) => (
        <div key={fx.id}>
          <div className="fx-row">
            <button className="icon-btn" title={fx.visible ? "Kapat" : "Aç"}
              onClick={() => patch(fx.id, { visible: !fx.visible })}>
              {fx.visible ? "👁" : "—"}
            </button>
            <span
              className="fx-name"
              style={{ cursor: "pointer" }}
              title="Ayarları altında aç/kapat"
              onClick={() => setOpenFxId((cur) => (cur === fx.id ? null : fx.id))}
            >
              {openFxId === fx.id ? "▾" : "▸"} {fx.name}
            </span>
            <input type="range" min={0} max={1} step={0.01} value={fx.intensity}
              onChange={(e) => patch(fx.id, { intensity: parseFloat(e.target.value) })} />
            <span className="ctl-val">{fx.intensity.toFixed(2)}</span>
            {props.onCopyEffect && (
              <button className="icon-btn" title="Efekti panoya kopyala (başka sahnede/katmanda yapıştırılabilir)"
                onClick={() => props.onCopyEffect?.(fx)}>⧉</button>
            )}
            <button className="icon-btn" title="Sil"
              onClick={() => { props.onChange(props.effects.filter((e) => e.id !== fx.id)); setOpenFxId(null); }}>✕</button>
          </div>
          {openFxId === fx.id && (
            <>
          {(fx.type === "snow" || fx.type === "rain" || fx.type === "zoom") && (
            <div className="fx-extra">
              {(fx.type === "snow" || fx.type === "rain") && (
                <>
                  <input type="color" className="fx-color" title="Renk"
                    value={fx.color ?? (fx.type === "snow" ? "#ffffff" : "#9db8ff")}
                    onChange={(e) => patch(fx.id, { color: e.target.value })} />
                  <button
                    className={`fx-chip ${fx.reactiveColor ? "active" : ""}`}
                    title="Renk müziğe göre değişsin (bas/seviye ile hue)"
                    onClick={() => patch(fx.id, { reactiveColor: !fx.reactiveColor })}
                  >
                    ⚡ Renk
                  </button>
                </>
              )}
              <button
                className={`fx-chip ${fx.reactiveSize ? "active" : ""}`}
                title="Boyut müzikle büyüyüp küçülsün (bas ile nabız)"
                onClick={() => patch(fx.id, { reactiveSize: !fx.reactiveSize })}
              >
                ⚡ Boyut
              </button>
            </div>
          )}
          <FxStageControls fx={fx} onPatch={(p) => patch(fx.id, p)} />
            </>
          )}
        </div>
      ))}
      {props.effects.length === 0 && <div className="muted small">Efekt yok.</div>}
    </div>
  );
}

/** Tek reaktör bağı editörü: özellik seçimi + min/max aralığı. */
function ReactorEditor(props: {
  binding: ReactorBinding;
  onChange: (b: ReactorBinding | undefined) => void;
}) {
  const b = props.binding;
  const set = (p: Partial<ReactorBinding>) => props.onChange({ ...b, ...p });
  return (
    <span className="reactor-edit">
      <select value={b.feature} onChange={(e) => set({ feature: e.target.value as AudioFeatureName })}>
        {(Object.keys(AUDIO_FEATURE_LABELS) as AudioFeatureName[]).map((f) => (
          <option key={f} value={f}>{AUDIO_FEATURE_LABELS[f]}</option>
        ))}
      </select>
      <input className="num-input" type="number" step={0.05} value={b.min}
        onChange={(e) => set({ min: parseFloat(e.target.value) || 0 })} title="Min" />
      <span className="muted">→</span>
      <input className="num-input" type="number" step={0.05} value={b.max}
        onChange={(e) => set({ max: parseFloat(e.target.value) || 0 })} title="Max" />
      <button className="icon-btn" title="Reaktörü kaldır" onClick={() => props.onChange(undefined)}>✕</button>
    </span>
  );
}

const TYPE_LABEL: Record<Item["type"], string> = {
  background: "Arka Plan",
  spectrum: "Spectrum",
  text: "Metin",
  image: "Görsel",
  video: "Video",
  shape: "Şekil",
  logo: "Logo",
  overlay: "Overlay",
  youtube: "YouTube Abone",
  subscribe: "Abone Ol",
  bell: "Bildirim Zili",
  like: "Beğen",
  confetti: "Konfeti",
};

const TYPE_COLOR: Record<Item["type"], string> = {
  background: "#334155",
  spectrum: "#7c3aed",
  text: "#0ea5e9",
  image: "#059669",
  video: "#db2777",
  shape: "#f59e0b",
  logo: "#38bdf8",
  overlay: "#a855f7",
  youtube: "#FF0000",
  subscribe: "#FF0000",
  bell: "#F59E0B",
  like: "#3B82F6",
  confetti: "#FF4081",
};

const PARAM_LABELS: Record<SpectrumParam, string> = {
  gap: "Boşluk",
  roundness: "Yuvarlaklık",
  glow: "Glow",
  glowSize: "Glow boyutu",
  hue: "Hue",
  minHeight: "Min yükseklik",
  outline: "Kontur",
  sensitivity: "Hassasiyet",
  intensity: "Şiddet",
};

const PROP_SETTINGS: AnimProp[] = ["opacity", "scale", "x", "y", "rotation"];
const PARAM_SETTINGS: SpectrumParam[] = [
  "gap", "roundness", "glow", "glowSize", "hue", "minHeight", "outline", "sensitivity", "intensity",
];

/** Amount %'in gerçek aralığa çevrildiği tam genişlikler. */
const REACTION_SCALES: Record<string, number> = {
  opacity: 0.5, scale: 0.5, x: 0.2, y: 0.2, rotation: 45,
  gap: 0.45, roundness: 0.5, glow: 20, glowSize: 1.5, hue: 90,
  minHeight: 0.2, outline: 0.5, sensitivity: 1, intensity: 0.7,
};

interface ReactionPreset {
  name: string;
  setting: string;
  feature: AudioFeatureName;
  curve: "linear" | "smooth" | "pulse";
  amount: number;
}

const REACTION_PRESETS: ReactionPreset[] = [
  { name: "Pulse on the beat", setting: "scale", feature: "beat", curve: "pulse", amount: 0.18 },
  { name: "Pulse on hits", setting: "scale", feature: "hits", curve: "pulse", amount: 0.15 },
  { name: "Glow on hits", setting: "glow", feature: "hits", curve: "pulse", amount: 0.5 },
  { name: "Bounce on bass", setting: "y", feature: "bass", curve: "smooth", amount: 0.3 },
  { name: "Wobble on bass", setting: "rotation", feature: "bass", curve: "smooth", amount: 0.7 },
];

const PANEL_META: Record<string, [string, string]> = {
  audio: ["Audio", "A full song, or separate stems. Each one can move any part of the picture."],
  templates: ["Templates", "Replaces visuals and effects. Your audio stays."],
  layers: ["Layers", "Titles, artwork, footage, shapes and backdrop pictures. All of them can react to audio."],
  visualizers: ["Visualizers", "GPU visualizers. Pick which stem feeds them in the inspector."],
  elements: ["Elements", "Titles, artwork, footage, shapes and backdrop pictures. All of them can react to audio."],
  lyrics: ["Lyrics", "Paste lyrics or an LRC file and the words light up as they are sung."],
  overlays: ["Overlays", "Generated light and atmosphere that go on top and react to a stem."],
  effects: ["Effects", "Full-frame GPU effects. Drag their clips on the timeline to time them."],
  transform: ["Transform", "Video transitions. Drag one onto a cut between two clips in the timeline."],
  brand: ["Brand", "Your palettes, logo and fonts, in every project on this device."],
};

const SPECTRUM_STYLES: { style: SpectrumItem["style"]; label: string }[] = [
  { style: "bars", label: "Bars" },
  { style: "mirror", label: "Mirror bars" },
  { style: "wave", label: "Wave line" },
  { style: "dotted", label: "Dotted bars" },
  { style: "circular", label: "Radial bars" },
  { style: "radialwave", label: "Radial wave" },
  { style: "orb", label: "Orb" },
  { style: "neonwave", label: "Neon wave" },
  { style: "skyline", label: "City skyline" },
  { style: "sphere", label: "3D Sphere" },
  { style: "particles", label: "3D Particles" },
  { style: "waveform", label: "Ses Dalgası" },
  { style: "ring", label: "Halka" },
  { style: "nebula360", label: "Nebula 360" },
  { style: "nebulakure", label: "Nebula Küre" },
  { style: "filament", label: "Filament Nebula" },
  { style: "gazbulutu", label: "Gaz Bulutu" },
  { style: "volumetrik", label: "Volumetrik Nebula" },
  { style: "tunel", label: "Plazma Tüneli" },
  { style: "galaxy", label: "Samanyolu" },
  { style: "blokfont", label: "3D Blok Font" },
  { style: "fisheye", label: "Fisheye" },
  { style: "cdjewel", label: "CD Jewel Case" },
  { style: "applecd", label: "Apple CD" },
];

/* ---- pulseviz-w referans katalogları ---- */
export interface RefVizDef { id: string; label: string; style: SpectrumItem["style"]; group: "2D" | "3D" }
export const REF_VIZ: RefVizDef[] = [
  { id: "bars", label: "Bars", style: "bars", group: "2D" },
  { id: "mirrorBars", label: "Mirror bars", style: "mirror", group: "2D" },
  { id: "dots", label: "Dotted bars", style: "dotted", group: "2D" },
  { id: "circleBars", label: "Radial bars", style: "circular", group: "2D" },
  { id: "line", label: "Wave line", style: "wave", group: "2D" },
  { id: "circleLine", label: "Radial wave", style: "radialwave", group: "2D" },
  { id: "orb", label: "Orb", style: "orb", group: "2D" },
  { id: "timecode", label: "Timecode", style: "timecode", group: "2D" },
  { id: "skyline", label: "City skyline", style: "skyline", group: "2D" },
  { id: "neonWave", label: "Neon wave", style: "neonwave", group: "2D" },
  { id: "waveform", label: "Song waveform", style: "waveform", group: "2D" },
  { id: "scope", label: "Oscilloscope", style: "scope", group: "2D" },
  { id: "sphere", label: "3D Sphere", style: "sphere", group: "3D" },
  { id: "terrain", label: "3D Terrain", style: "terrain", group: "3D" },
  { id: "tunnel", label: "3D Tunnel", style: "tunel", group: "3D" },
  { id: "particles", label: "3D Particles", style: "particles", group: "3D" },
  { id: "drive", label: "Sunset Drive", style: "drive", group: "3D" },
  { id: "cdMorph", label: "Dönen CD", style: "cdMorph", group: "2D" },
  { id: "jewelCase", label: "CD Kutusu", style: "jewelCase", group: "2D" },
  { id: "barber", label: "Berber Direği", style: "barber", group: "2D" },
  { id: "block3d", label: "3D Blok Yazı", style: "block3d", group: "3D" },
  { id: "galaxy2", label: "Samanyolu V2", style: "galaxy2", group: "3D" },
  { id: "sunCore", label: "Güneş & Korona", style: "sunCore", group: "3D" },
  { id: "tunnel2", label: "Astronot Tüneli", style: "tunnel2", group: "3D" },
  { id: "nebula2", label: "360° Nebula V2", style: "nebula2", group: "3D" },
  { id: "yt3d", label: "3D YouTube Logo", style: "yt3d", group: "3D" },
  { id: "text3d", label: "3D Neon Yazı", style: "text3d", group: "3D" },
  { id: "squircle", label: "Apple Squircle", style: "squircle", group: "3D" },
  { id: "wave5", label: "5 Kıvrım Dalga", style: "wave5", group: "2D" },
];
export function refVizIdOf(style: SpectrumItem["style"]): string {
  return REF_VIZ.find((v) => v.style === style)?.id ?? style;
}

export interface RefOverlayDef { id: import("./types").OverlayKind; label: string; icon: string }
export const REF_OVERLAYS: RefOverlayDef[] = [
  { id: "starfield", label: "Starfield", icon: "✦" },
  { id: "motes", label: "Drifting motes", icon: "⁂" },
  { id: "bokeh", label: "Bokeh lights", icon: "○" },
  { id: "nebula", label: "Nebula", icon: "☁" },
  { id: "aurora", label: "Aurora", icon: "≈" },
  { id: "beams", label: "Stage beams", icon: "☀" },
  { id: "flame", label: "Flame ring", icon: "◍" },
  { id: "meteor", label: "Meteors", icon: "╲" },
  { id: "dust", label: "Film dust", icon: "·" },
  { id: "ripple", label: "Ripples", icon: "◎" },
  { id: "portal", label: "Portal", icon: "◉" },
  { id: "smoke", label: "Smoke", icon: "≋" },
  { id: "lightLeak", label: "Light leak", icon: "⌒" },
  { id: "road", label: "Night road", icon: "△" },
  { id: "timecode", label: "Timecode", icon: "◔" },
];

export const EFFECT_PANEL_CATALOG: { type: import("./types").EffectType; label: string }[] = [
  { type: "bloom", label: "Bloom" },
  { type: "vignette", label: "Vignette" },
  { type: "filmgrain", label: "Film grain" },
  { type: "scanline", label: "Scanlines" },
  { type: "glitch", label: "Glitch" },
  { type: "rgbshift", label: "RGB shift" },
  { type: "pixelate", label: "Pixelate" },
  { type: "blur", label: "Gaussian blur" },
  { type: "blurBox", label: "Box blur" },
  { type: "motionBlur", label: "Motion blur" },
  { type: "zoom", label: "Zoom blur" },
  { type: "bokehBlur", label: "Bokeh blur" },
  { type: "hue", label: "Hue / saturation" },
  { type: "vhs", label: "VHS / CRT" },
  { type: "distortion", label: "Liquid warp" },
  { type: "kaleidoscope", label: "Kaleidoscope" },
  { type: "colorGrade", label: "Colour grade" },
  { type: "lightRays", label: "Light rays" },
  { type: "captions", label: "Captions" },
];

export interface ParamDef { k: string; label: string; min: number; max: number; step: number; def: number }
const P_AMP: ParamDef = { k: "amplitude", label: "Amplitude", min: 0.05, max: 1.5, step: 0.01, def: 0.75 };
const P_THICK: ParamDef = { k: "thickness", label: "Thickness", min: 0.2, max: 4, step: 0.05, def: 1 };
const P_GLOW: ParamDef = { k: "glow", label: "Glow", min: 0, max: 2, step: 0.05, def: 0.7 };
const P_GLOWSIZE: ParamDef = { k: "glowSize", label: "Glow size", min: 0, max: 80, step: 1, def: 16 };
const P_REACT: ParamDef = { k: "reactivity", label: "Reactivity", min: 0, max: 2.5, step: 0.05, def: 1 };
const P_SPEED: ParamDef = { k: "speed", label: "Speed", min: 0, max: 3, step: 0.05, def: 1 };
const P_RADIUS: ParamDef = { k: "radius", label: "Ring radius", min: 0.08, max: 0.6, step: 0.01, def: 0.3 };
const P_SIZE: ParamDef = { k: "size", label: "Size", min: 0.05, max: 1.4, step: 0.01, def: 0.5 };

export const VIZ_PARAMS: Record<string, ParamDef[]> = {
  bars: [{ k: "count", label: "Columns", min: 8, max: 128, step: 1, def: 56 }, P_AMP, P_THICK, P_GLOW, P_GLOWSIZE, P_REACT, { k: "mirrorLen", label: "Mirror length", min: 0, max: 1, step: 0.01, def: 0 }],
  mirrorBars: [{ k: "count", label: "Columns", min: 8, max: 128, step: 1, def: 48 }, P_AMP, P_THICK, P_GLOW, P_GLOWSIZE, P_REACT],
  dots: [{ k: "count", label: "Columns", min: 8, max: 96, step: 1, def: 36 }, P_AMP, P_SIZE, { k: "gap", label: "Dot gap", min: 0, max: 30, step: 1, def: 4 }, P_GLOW, P_GLOWSIZE, P_REACT],
  circleBars: [{ k: "count", label: "Bar count", min: 24, max: 180, step: 1, def: 84 }, P_RADIUS, P_AMP, P_THICK, P_GLOW, P_GLOWSIZE, P_REACT, { k: "arc", label: "Arc (°)", min: 90, max: 360, step: 5, def: 360 }],
  line: [P_AMP, { k: "frequency", label: "Frequency detail", min: 0.3, max: 3, step: 0.05, def: 1 }, P_SPEED, P_THICK, P_GLOW, P_GLOWSIZE, { k: "gap", label: "Line gap", min: 2, max: 24, step: 1, def: 6 }, { k: "echo", label: "Echo trails", min: 0, max: 2, step: 0.1, def: 0.4 }, P_REACT],
  circleLine: [P_RADIUS, P_AMP, P_THICK, P_GLOW, P_GLOWSIZE, P_REACT, { k: "echoRings", label: "Echo rings", min: 0, max: 5, step: 1, def: 2 }, { k: "echoSpread", label: "Echo spread", min: 0.4, max: 3, step: 0.1, def: 1 }],
  orb: [{ k: "corner", label: "Corners", min: 0, max: 0.5, step: 0.01, def: 0.5 }, P_RADIUS, P_GLOW, P_GLOWSIZE, { k: "fire", label: "Fire", min: 0, max: 1, step: 0.05, def: 0 }, P_REACT, P_THICK, { k: "mirrorLen", label: "Mirror length", min: 0, max: 1, step: 0.01, def: 0.68 }, { k: "mirrorBlur", label: "Mirror blur", min: 0, max: 12, step: 0.5, def: 6 }, { k: "mirrorOpacity", label: "Mirror opacity", min: 0, max: 1, step: 0.01, def: 0.85 }],
  timecode: [{ k: "size", label: "Text size", min: 5, max: 200, step: 1, def: 50 }, P_GLOW, P_GLOWSIZE],
  skyline: [{ k: "count", label: "Bar count", min: 10, max: 64, step: 1, def: 28 }, P_AMP, P_REACT],
  neonWave: [P_AMP, P_THICK, P_GLOW, P_GLOWSIZE, P_SPEED, { k: "horizon", label: "Horizon line", min: 0.3, max: 1, step: 0.01, def: 1 }, P_REACT],
  waveform: [P_AMP, P_GLOW, P_GLOWSIZE],
  scope: [P_AMP, P_THICK, P_GLOW, P_GLOWSIZE],
  sphere: [P_RADIUS, P_SPEED, P_GLOW, P_GLOWSIZE, P_REACT],
  terrain: [P_AMP, P_SPEED, P_GLOW, P_GLOWSIZE, P_REACT],
  tunnel: [P_RADIUS, P_SPEED, { k: "twist", label: "Twist", min: 0, max: 6, step: 0.1, def: 2.4 }, P_THICK, P_GLOW, P_GLOWSIZE, P_REACT],
  particles: [{ k: "count", label: "Bar count", min: 60, max: 700, step: 1, def: 260 }, P_SIZE, P_SPEED, P_GLOW, P_GLOWSIZE, P_REACT],
  drive: [P_SPEED, { k: "sunSize", label: "Sun size", min: 10, max: 100, step: 1, def: 60 }, { k: "eq", label: "Equalizer", min: 0, max: 100, step: 1, def: 75 }, P_GLOW, P_GLOWSIZE, P_REACT, { k: "shake", label: "Car sway", min: 0, max: 2, step: 0.05, def: 0.6 }],
  cdMorph: [{ k: "p1", label: "Morph", min: 0, max: 100, step: 1, def: 85 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "count", label: "Bar count", min: 16, max: 128, step: 1, def: 64 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  jewelCase: [{ k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "count", label: "Bar count", min: 16, max: 128, step: 1, def: 72 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  barber: [{ k: "flow", label: "Flow speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "count", label: "Bar count", min: 6, max: 40, step: 1, def: 22 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  block3d: [{ k: "depth", label: "Extrusion depth", min: 0, max: 100, step: 1, def: 85 }, { k: "angle", label: "Extrude angle", min: 0, max: 360, step: 1, def: 135 }, { k: "rotZ", label: "Rotation", min: -180, max: 180, step: 1, def: 0 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 0 }, { k: "textSize", label: "Text size", min: 40, max: 220, step: 1, def: 100 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  galaxy2: [{ k: "count", label: "Particles", min: 100, max: 1500, step: 10, def: 700 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "p3", label: "Tilt", min: 0, max: 100, step: 1, def: 65 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  sunCore: [{ k: "sunSize", label: "Sun size", min: 30, max: 150, step: 1, def: 75 }, { k: "count", label: "Ray count", min: 16, max: 128, step: 1, def: 64 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  tunnel2: [{ k: "flow", label: "Flow speed", min: 0, max: 10, step: 0.1, def: 4 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  nebula2: [{ k: "p3", label: "Particle density", min: 0, max: 100, step: 1, def: 65 }, { k: "p2", label: "FOV", min: 0, max: 100, step: 1, def: 75 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 75 }],
  yt3d: [{ k: "depth", label: "3D Depth", min: 4, max: 55, step: 0.5, def: 26 }, { k: "parlama", label: "Wave glow", min: 0, max: 100, step: 1, def: 75 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 80 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }],
  text3d: [{ k: "depth", label: "Extrusion depth", min: 4, max: 55, step: 0.5, def: 28 }, { k: "parlama", label: "Neon glow", min: 0, max: 100, step: 1, def: 80 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 85 }, { k: "spin", label: "Spin speed", min: 0, max: 3, step: 0.05, def: 1 }, { k: "rotY", label: "Angle (Y)", min: -180, max: 180, step: 1, def: 0 }, { k: "rotX", label: "Tilt (X)", min: -70, max: 70, step: 1, def: 0 }, { k: "textSize", label: "Text size", min: 40, max: 200, step: 1, def: 100 }, { k: "letterSpacing", label: "Letter spacing", min: 0.6, max: 1.6, step: 0.05, def: 1 }],
  squircle: [{ k: "thick", label: "Wave thickness", min: 10, max: 36, step: 0.5, def: 22 }, { k: "parlama", label: "Neon glow", min: 0, max: 100, step: 1, def: 80 }, { k: "flow", label: "Flow speed", min: 0, max: 100, step: 1, def: 55 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 85 }],
  wave5: [{ k: "thick", label: "Wave thickness", min: 10, max: 34, step: 0.5, def: 20 }, { k: "parlama", label: "Neon glow", min: 0, max: 100, step: 1, def: 85 }, { k: "flow", label: "Flow speed", min: 0, max: 100, step: 1, def: 60 }, { k: "react", label: "Audio reaction", min: 0, max: 150, step: 1, def: 88 }],
};

export const OVERLAY_PARAMS: Record<string, ParamDef[]> = {
  starfield: [{ k: "count", label: "Density", min: 20, max: 400, step: 5, def: 160 }],
  motes: [{ k: "count", label: "Count", min: 10, max: 220, step: 5, def: 70 }, P_SIZE, P_SPEED],
  bokeh: [{ k: "count", label: "Count", min: 4, max: 40, step: 1, def: 14 }, P_SIZE],
  nebula: [P_SIZE],
  aurora: [P_SPEED, { k: "height", label: "Height", min: 0.2, max: 1, step: 0.05, def: 0.6 }],
  beams: [P_SPEED],
  flame: [{ k: "count", label: "Count", min: 20, max: 240, step: 5, def: 110 }, P_RADIUS, P_SIZE, P_SPEED],
  meteor: [{ k: "count", label: "Meteor count", min: 10, max: 300, step: 5, def: 100 }, P_SIZE, P_SPEED],
  dust: [{ k: "count", label: "Count", min: 20, max: 500, step: 10, def: 220 }, P_SPEED],
  ripple: [P_RADIUS, P_SPEED],
  portal: [P_RADIUS, P_SPEED, P_GLOW, P_GLOWSIZE],
  smoke: [{ k: "count", label: "Count", min: 4, max: 40, step: 1, def: 14 }, P_SIZE, P_SPEED],
  lightLeak: [P_SIZE],
  road: [P_SPEED],
  timecode: [P_SIZE, P_GLOW],
};

export const EFFECT_PARAMS: Record<string, ParamDef[]> = {
  bloom: [{ k: "strength", label: "Strength", min: 0, max: 2, step: 0.05, def: 0.6 }, { k: "threshold", label: "Threshold", min: 0, max: 1, step: 0.05, def: 0.55 }],
  vignette: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.55 }],
  filmgrain: [{ k: "amount", label: "Amount", min: 0, max: 0.4, step: 0.01, def: 0.1 }],
  scanline: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.05, def: 0.65 }],
  glitch: [{ k: "strength", label: "Strength", min: 0, max: 2, step: 0.05, def: 0.7 }],
  rgbshift: [{ k: "amount", label: "Amount", min: 0, max: 30, step: 1, def: 8 }],
  pixelate: [{ k: "pixelSize", label: "Pixel size", min: 2, max: 28, step: 1, def: 10 }],
  blur: [{ k: "radius", label: "Radius", min: 0, max: 30, step: 0.5, def: 6 }],
  blurBox: [{ k: "radius", label: "Radius", min: 1, max: 30, step: 1, def: 8 }],
  motionBlur: [{ k: "amount", label: "Amount", min: 0, max: 40, step: 1, def: 14 }, { k: "angle", label: "Angle", min: 0, max: 180, step: 5, def: 0 }],
  zoom: [{ k: "amount", label: "Amount", min: 0, max: 30, step: 1, def: 12 }],
  bokehBlur: [{ k: "radius", label: "Radius", min: 2, max: 40, step: 1, def: 12 }],
  hue: [{ k: "hue", label: "Hue", min: -180, max: 180, step: 1, def: 40 }, { k: "saturation", label: "Saturation", min: 0, max: 2.4, step: 0.05, def: 1.25 }],
  vhs: [{ k: "amount", label: "Amount", min: 0, max: 2, step: 0.05, def: 0.8 }],
  distortion: [{ k: "amount", label: "Amount", min: 0, max: 2, step: 0.05, def: 0.7 }],
  kaleidoscope: [{ k: "segments", label: "Segments", min: 4, max: 24, step: 2, def: 8 }, { k: "amount", label: "Amount", min: 0, max: 1, step: 0.05, def: 1 }, { k: "speed", label: "Rotation speed", min: -1, max: 1, step: 0.01, def: 0.12 }],
  colorGrade: [{ k: "strength", label: "Strength", min: 0, max: 1.5, step: 0.05, def: 0.6 }],
  lightRays: [{ k: "strength", label: "Strength", min: 0, max: 2, step: 0.05, def: 0.8 }, { k: "length", label: "Ray length", min: 0.2, max: 2.2, step: 0.05, def: 1 }, { k: "threshold", label: "Threshold", min: 0, max: 0.95, step: 0.01, def: 0.62 }],
  captions: [{ k: "size", label: "Text size", min: 0.02, max: 0.1, step: 0.002, def: 0.045 }, { k: "bg", label: "Background", min: 0, max: 1, step: 0.05, def: 0.55 }, { k: "karaoke", label: "Karaoke highlight", min: 0, max: 1, step: 1, def: 1 }],
  sepia: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.5 }],
  invert: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.5 }],
  mirror: [{ k: "amount", label: "Mirror strength", min: 0, max: 1, step: 0.01, def: 1 }],
  feedback: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.5 }],
  snow: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.5 }],
  rain: [{ k: "amount", label: "Amount", min: 0, max: 1, step: 0.01, def: 0.5 }],
  blurCircle: [{ k: "radius", label: "Radius", min: 1, max: 30, step: 1, def: 8 }],
  blurTriangle: [{ k: "radius", label: "Radius", min: 1, max: 30, step: 1, def: 8 }],
};

export const TRANSITION_DEFS: { id: string; label: string }[] = [
  { id: "crossfade", label: "Dissolve" }, { id: "fadeBlack", label: "Fade to Black" },
  { id: "fadeWhite", label: "Fade to White" }, { id: "flash", label: "Flash" },
  { id: "slide", label: "Slide" }, { id: "push", label: "Push" }, { id: "zoom", label: "Zoom" },
  { id: "spin", label: "Spin" }, { id: "roll", label: "Roll" }, { id: "wipe", label: "Wipe" },
  { id: "circle", label: "Circle Iris" }, { id: "diamond", label: "Diamond" },
  { id: "barnDoor", label: "Barn Door" }, { id: "blinds", label: "Blinds" },
  { id: "checker", label: "Checkerboard" }, { id: "pixelate", label: "Pixel Dissolve" },
  { id: "clock", label: "Clock Wipe" }, { id: "blurFade", label: "Blur Crossfade" },
  { id: "glitch", label: "Glitch Cut" }, { id: "ice", label: "Ice Crystals" },
  { id: "diag", label: "Diagonal Scan" }, { id: "flashBlur", label: "Flash Blur" },
  { id: "glowSlide", label: "Glow Slide" }, { id: "stretch", label: "Stretch" },
  { id: "grid", label: "Grid" }, { id: "zoomCut", label: "Zoom Cut" }, { id: "zoomBlur", label: "Zoom Blur" },
];

export const MOTION_TYPES: [string, string][] = [
  ["none", "None"], ["slide", "Slide"], ["fade", "Fade"], ["bump", "Bump"], ["bounce", "Bounce"],
  ["elastic", "Elastic"], ["pop", "Pop"], ["zoom", "Zoom"], ["flip", "Flip"], ["spin", "Spin"],
  ["roll", "Roll"], ["swing", "Swing"], ["sway", "Sway"], ["tada", "Tada"], ["jello", "Jello"],
  ["heartbeat", "Heartbeat"], ["zigzag", "Zigzag"], ["arc", "Arc (curved path)"], ["spiral", "Spiral"],
  ["drop", "Drop"], ["float", "Float"], ["shake", "Shake"], ["wipe", "Wipe / Reveal"],
  ["circle", "Circle reveal"], ["center", "Center reveal"], ["morph", "Morph"],
];
export const MOTION_EASES: [string, string][] = [
  ["easeOut", "Ease Out"], ["easeIn", "Ease In"], ["easeInOut", "Ease In & Out"],
  ["linear", "Linear"], ["hold", "Hold (step)"], ["custom", "Custom Bezier"],
];

export const FONT_CHOICES = [
  "Inter", "Space Grotesk", "Bebas Neue", "Anton", "Archivo Black", "Poppins", "Montserrat",
  "Barlow", "Roboto", "Lato", "Open Sans", "Oswald", "Playfair Display", "Merriweather",
  "Lobster", "Pacifico", "Dancing Script", "Caveat", "Indie Flower", "Permanent Marker",
  "Yellowtail", "Bangers", "Orbitron", "Syne", "Monoton", "Silkscreen", "Krona One",
  "Barrio", "Shadows Into Light", "Abril Fatface", "Fredoka", "Big Shoulders Display",
];

export const PALETTES_REF: { name: string; colors: [string, string, string] }[] = [
  { name: "Sunset drive", colors: ["#7e1d6b", "#f43f5e", "#facc15"] },
  { name: "Deep ocean", colors: ["#0c3547", "#0e7490", "#22d3ee"] },
  { name: "Neon nights", colors: ["#22d3ee", "#a855f7", "#f472b6"] },
  { name: "Warm film", colors: ["#b45309", "#f59e0b", "#fde68a"] },
  { name: "Mono", colors: ["#09090b", "#52525b", "#fafafa"] },
  { name: "Forest", colors: ["#052e16", "#16a34a", "#a3e635"] },
];

const ANIM_LABELS: Record<AnimProp, string> = {
  opacity: "Opaklık",
  scale: "Ölçek",
  x: "X",
  y: "Y",
  rotation: "Dönüş°",
};

const PROP_RANGES: Record<AnimProp, { min: number; max: number; step: number }> = {
  opacity: { min: 0, max: 1, step: 0.01 },
  scale: { min: 0.1, max: 3, step: 0.05 },
  x: { min: 0, max: 1, step: 0.01 },
  y: { min: 0, max: 1, step: 0.01 },
  rotation: { min: -180, max: 180, step: 1 },
};

export default function App() {
  const [project, setProject] = useState<Project>(() => defaultProject());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [stemSelected, setStemSelected] = useState(false);
  // Tekil seçim değişince grup sıfırlanır; gruptaki birincil değişince grup korunur
  useEffect(() => {
    setSelectedIds((prev) => {
      if (!selectedId) return prev.length ? [] : prev;
      return prev.includes(selectedId) ? prev : [selectedId];
    });
  }, [selectedId]);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioPath, setAudioPath] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  type AudioTrackMeta = { id: string; name: string; path: string | null; start: number; gain: number; muted: boolean; duration: number };
  const [tracks, setTracks] = useState<AudioTrackMeta[]>([]);
  const tracksRef = useRef<Map<string, AudioTrackMeta & { engine: AudioEngine }>>(new Map());
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  // Timeline süresi: şarkı süresi VEYA kliplerin en uzak bitişi (klipler şarkı dışına taşabilir)
  const tlDur = Math.max(duration, ...tracks.map((t) => t.start + t.duration), ...project.scenes.flatMap((s) => [
    ...s.items.map((it) => (it.inPoint ?? 0) + ((it.len ?? 0) > 0 ? (it.len as number) : 0)),
    ...(s.effects ?? []).map((fx) => (fx.inPoint ?? 0) + ((fx.len ?? 0) > 0 ? (fx.len as number) : 0)),
  ]), 30);
  const playheadNow = () => (tracksRef.current.size > 1 ? currentTimeRef.current : (engineRef.current.loaded ? engineRef.current.getTime() : currentTimeRef.current));
  // Sessiz oynatma: ses yüklenmeden de playhead akar (ses yüklenince analiz/ölçüm ayrıca yapılır)
  const silentPlayingRef = useRef(false);
  const silentLastRef = useRef(0);
  const tlDurRef = useRef(30);
  useEffect(() => { tlDurRef.current = tlDur; }, [tlDur]);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  // Playhead'in ref kopyası: ses yüklenmediğinde sahne zamanı buradan gelir
  // (duvar saati DEĞİL — giriş/çıkış animasyonları clip zamanlamasına göre oynar)
  const currentTimeRef = useRef(0);
  useEffect(() => { currentTimeRef.current = currentTime; }, [currentTime]);
  const [tcMode, setTcMode] = useState<"elapsed" | "remaining">("elapsed");

  const [exp, setExp] = useState<ExportSettings>({
    width: 1280, height: 720, fps: 30,
    encoder: "auto", bitrateMbps: 12, testSeconds: 0, fit: "cover",
    qualityMode: "crf", qualityValue: 20, speed: "balanced",
  });
  const [expPreset, setExpPreset] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [encoderInfo, setEncoderInfo] = useState<string>("");

  const [expandedSceneId, setExpandedSceneId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  // Timeline snap'i canvas snap'inden AYRI (M tuşu yalnızca bunu aç/kapa yapar)
  const [tlSnap, setTlSnap] = useState(true);
  const [snapGuides, setSnapGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;
  const spaceRef = useRef(false);
  type CanvasDrag =
    | { mode: "item"; sceneId: string; itemId: string; offX: number; offY: number; snapLockX?: { guide: number; value: number } | null; snapLockY?: { guide: number; value: number } | null; prevSnapX?: number; prevSnapY?: number; startFrame?: { x: number; y: number; w: number; h: number }; startCx?: number; startCy?: number; hasFrame?: boolean; dissolveOnClick?: string; startClientX?: number; startClientY?: number; group?: { itemId: string; startFrame: { x: number; y: number; w: number; h: number }; startCx: number; startCy: number; hasFrame: boolean; startX: number; startY: number }[] }
    | { mode: "pan"; startX: number; startY: number; panStartX: number; panStartY: number; emptyClick?: boolean; panEnabled?: boolean };
  const canvasDragRef = useRef<CanvasDrag | null>(null);
  // Sürükleme override'ı: bırakana kadar state'e yazılmaz, çizim + seçim kutusu bunu kullanır (anında takip)
  const dragOverrideRef = useRef<{ sceneId: string; itemId: string; patches: { itemId: string; patch: Record<string, unknown> }[]; syncFrame?: { x: number; y: number; w: number; h: number } } | null>(null);

  // ---------- Debug ----------
  type DebugLevel = "info" | "ok" | "warn" | "error";
  interface DebugEntry { id: string; time: string; level: DebugLevel; source: string; message: string }
  const [debugEntries, setDebugEntries] = useState<DebugEntry[]>([]);
  const featureHistoryRef = useRef<FeatureHist[]>([]);
  const [openReactions, setOpenReactions] = useState<Record<string, boolean>>({});
  const [showDebug, setShowDebug] = useState(false);
  const [debugOnlyProblems, setDebugOnlyProblems] = useState(false);
  const debugListRef = useRef<HTMLDivElement | null>(null);
  const addDebug = (level: DebugLevel, source: string, message: string) => {
    setDebugEntries((prev) => [
      ...prev.slice(-299),
      { id: uid(), time: new Date().toLocaleTimeString(), level, source, message },
    ]);
  };
  const [selectedFx, setSelectedFx] = useState<{ itemId: string; fxId: string } | null>(null);
  const [selectedSceneFx, setSelectedSceneFx] = useState<{ sceneId: string; fxId: string } | null>(null);
  const [rxOpenKey, setRxOpenKey] = useState<string | null>(null);
  const rxCtxRef = useRef<{ kind: string; get: (slug: string) => ReactorBinding | undefined; set: (slug: string, b: ReactorBinding | undefined) => void } | null>(null);
  const [showFxMenu, setShowFxMenu] = useState(false);
  // Döndürürken açı göstergesi (preview-wrap koordinatları)
  const [rotHud, setRotHud] = useState<{ x: number; y: number; deg: number; snapped: boolean } | null>(null);
  // Panel genişlikleri (sürüklenebilir, localStorage'da hatırlanır)
  const loadWidths = () => {
    try {
      const raw = localStorage.getItem("pulseviz-panel-widths");
      if (raw) {
        const p = JSON.parse(raw) as { left?: number; right?: number };
        return {
          left: Math.max(260, Math.min(460, p.left ?? 302)),
          right: Math.max(220, Math.min(500, p.right ?? 290)),
        };
      }
    } catch { /* yok say */ }
    return { left: 302, right: 290 };
  };
  const [leftW, setLeftW] = useState<number>(() => loadWidths().left);
  const [rightW, setRightW] = useState<number>(() => loadWidths().right);
  const resizeRef = useRef<{ side: "left" | "right"; startX: number; startW: number } | null>(null);

  function onResizeDown(e: React.PointerEvent<HTMLDivElement>, side: "left" | "right") {
    resizeRef.current = { side, startX: e.clientX, startW: side === "left" ? leftW : rightW };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }
  function onResizeMove(e: React.PointerEvent<HTMLDivElement>) {
    const r = resizeRef.current;
    if (!r) return;
    const delta = e.clientX - r.startX;
    if (r.side === "left") setLeftW(clampNum(r.startW + delta, 230, 460));
    else setRightW(clampNum(r.startW - delta, 210, 500));
  }
  function onResizeUp() {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    try {
      localStorage.setItem("pulseviz-panel-widths", JSON.stringify({ left: leftW, right: rightW }));
    } catch { /* yok say */ }
  }
  function resetWidths() {
    setLeftW(302);
    setRightW(290);
    try { localStorage.setItem("pulseviz-panel-widths", JSON.stringify({ left: 302, right: 290 })); } catch { /* yok say */ }
  }
  const [fxApplyTargetId, setFxApplyTargetId] = useState<string>("");
  const [shapeMore, setShapeMore] = useState(false);
  const [glowMore, setGlowMore] = useState(false);
  const [spectrumTab, setSpectrumTab] = useState<"style" | "audio" | "layout">("style");
  const [leftRail, setLeftRail] = useState<"templates" | "layers" | "visualizers" | "overlays" | "effects" | "transform" | null>("layers");
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState({ x: 8, y: 92 });
  const [inspTab, setInspTab] = useState<"style" | "reaction" | "layout" | "anim">("style");
  const [tplTab, setTplTab] = useState<"templates" | "colours">("templates");
  const [pendingTransition, setPendingTransition] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<{ itemId: string; x: number; y: number } | null>(null);
  const [fxRowMenu, setFxRowMenu] = useState<{ sceneId: string; fxId: string; x: number; y: number } | null>(null);
  const [fxPickerFor, setFxPickerFor] = useState<{ itemId: string; x: number; y: number } | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const rowDragRef = useRef<{ from: { list: "items" | "fx"; sceneId: string; id: string } | null }>({ from: null });
  const [loopOn, setLoopOn] = useState(false);
  const [canvasSel, setCanvasSel] = useState(true);
  const [showAbout, setShowAbout] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showOverwrite, setShowOverwrite] = useState(false);
  const [pendingSaveName, setPendingSaveName] = useState<string | null>(null);
  const pendingOverwriteRef = useRef<null | (() => void)>(null);
  const [showStartup, setShowStartup] = useState(false);
  const [expRangeMode, setExpRangeMode] = useState<"all" | "range" | "loudest">("all");
  const [expFast, setExpFast] = useState(true);
  const [exportDone, setExportDone] = useState<{ path: string; meta: string; encoderNote: string } | null>(null);
  const [exportDoneUrl, setExportDoneUrl] = useState<string | null>(null);
  const exportCancelRef = useRef(false);
  const [saveAsName, setSaveAsName] = useState("");
  interface SavedProjectEntry { name: string; savedAt: number; data: Project }
  const loadSavedProjects = (): SavedProjectEntry[] => {
    try {
      const raw = localStorage.getItem("pulseviz-projects-v1");
      if (!raw) return [];
      const arr = JSON.parse(raw) as SavedProjectEntry[];
      return Array.isArray(arr) ? arr.filter((e) => e && typeof e.name === "string" && e.data) : [];
    } catch { return []; }
  };
  const [savedProjects, setSavedProjects] = useState<SavedProjectEntry[]>(() => loadSavedProjects());
  const persistSavedProjects = (list: SavedProjectEntry[]) => {
    setSavedProjects(list);
    try { localStorage.setItem("pulseviz-projects-v1", JSON.stringify(list)); } catch { /* yok say */ }
  };
  interface CustomTemplate { id: string; name: string; savedAt: number; width: number; height: number; bg?: Project["bg"]; scenes: Scene[]; audioTracks?: ProjectAudioTrack[] }
  const loadCustomTemplates = (): CustomTemplate[] => {
    try {
      const raw = localStorage.getItem("pulseviz-templates-v1");
      if (!raw) return [];
      const arr = JSON.parse(raw) as CustomTemplate[];
      return Array.isArray(arr) ? arr.filter((e) => e && typeof e.name === "string" && Array.isArray(e.scenes)) : [];
    } catch { return []; }
  };
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>(() => loadCustomTemplates());
  const [tplSaveName, setTplSaveName] = useState("");
  const persistCustomTemplates = (list: CustomTemplate[]) => {
    setCustomTemplates(list);
    try { localStorage.setItem("pulseviz-templates-v1", JSON.stringify(list)); } catch { pushToast("Template could not be saved (storage full?)"); }
  };
  interface ToastItem { id: number; msg: string; actionLabel?: string; onAction?: () => void }
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  function pushToast(msg: string, actionLabel?: string, onAction?: () => void) {
    const id = toastIdRef.current++;
    setToasts((t) => [...t.slice(-2), { id, msg, actionLabel, onAction }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }
  const [capModelReady, setCapModelReady] = useState<boolean | null>(null);
  const [capBusy, setCapBusy] = useState<"" | "downloading" | "transcribing">("");
  const [capModal, setCapModal] = useState<null | { stage: "warn" | "download" | "error"; pct: number; file: string; msg: string }>(null);
  const capPendingRef = useRef<null | { patch: (p: Partial<SceneEffect>) => void; lang: string }>(null);
  useEffect(() => { void isWhisperModelCached().then(setCapModelReady).catch(() => setCapModelReady(false)); }, []);
  const [tlZoomPx, setTlZoomPx] = useState(34);
  // Timeline zoom slider'ı fit konumuna göre ölçeklenir: sağ uç (tam mavi) = fit
  const [tlFitPx, setTlFitPx] = useState(0);
  const [bladeMode, setBladeMode] = useState(false);
  const [bladeHover, setBladeHover] = useState<{ cx: number; cy: number; cutX: number; top: number; height: number; left: number; width: number; clip: boolean } | null>(null);
  const [hoverFx, setHoverFx] = useState<{ kind: "layer" | "scene"; itemId?: string; sceneId: string; type: string } | null>(null);
  const hoverFxRef = useRef(hoverFx);
  useEffect(() => { hoverFxRef.current = hoverFx; }, [hoverFx]);
  const [blendMenu, setBlendMenu] = useState<{ itemId: string; sceneId: string; x: number; y: number } | null>(null);
  const [hoverBlend, setHoverBlend] = useState<{ itemId: string; sceneId: string; blend: string } | null>(null);
  const hoverBlendRef = useRef(hoverBlend);
  useEffect(() => { hoverBlendRef.current = hoverBlend; }, [hoverBlend]);
  const [hoverFxBlend, setHoverFxBlend] = useState<{ kind: "layerFx" | "sceneFx"; sceneId?: string; itemId?: string; fxId: string; blend: string } | null>(null);
  const hoverFxBlendRef = useRef(hoverFxBlend);
  useEffect(() => { hoverFxBlendRef.current = hoverFxBlend; }, [hoverFxBlend]);
  const [fxBlendMenu, setFxBlendMenu] = useState<{ x: number; y: number } | null>(null);
  const [trDrag, setTrDrag] = useState<{ defId: string; x: number; y: number; snapT: number | null } | null>(null);
  const [rangeIn, setRangeIn] = useState<number | null>(null);
  const [rangeOut, setRangeOut] = useState<number | null>(null);
  const [tcEdit, setTcEdit] = useState<string | null>(null);
  const [tcFormat, setTcFormat] = useState<"ms" | "cs" | "frames">("cs");
  const [analysing, setAnalysing] = useState<{ done: number; total: number } | null>(null);
  const [wrapSize, setWrapSize] = useState({ w: 900, h: 500 });
  const [histTick, setHistTick] = useState(0);
  const histRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const histRestoreRef = useRef(false);
  const loopRef = useRef(false);
  loopRef.current = loopOn;
  const canvasSelRef = useRef(true);
  canvasSelRef.current = canvasSel;
  const [showPalettes, setShowPalettes] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState<string>("");
  const [kfProp, setKfProp] = useState<AnimProp>("opacity");
  const [kfClipboard, setKfClipboard] = useState<{ itemId: string; prop: AnimProp; key: { t: number; v: number; easing?: "linear" | "smooth" } } | null>(null);
  const [tlHeight, setTlHeight] = useState<number>(() => {
    try {
      const v = parseInt(localStorage.getItem("pulseviz-tl-height") ?? "260", 10);
      return isNaN(v) ? 260 : Math.max(140, Math.min(440, v));
    } catch {
      return 260;
    }
  });
  const tlResizeRef = useRef<{ move: (e: PointerEvent) => void; up: () => void } | null>(null);

  // Timeline yükseklik sürükleme: window dinleyicileriyle (capture'a güvenmeden)
  function onTlResizeDown(e: React.PointerEvent<HTMLDivElement>) {
    if (tlResizeRef.current) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = tlHeight;
    let curH = startH;
    const move = (ev: PointerEvent) => {
      curH = clampNum(startH + (startY - ev.clientY), 120, 440);
      setTlHeight(curH);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      tlResizeRef.current = null;
      try { localStorage.setItem("pulseviz-tl-height", String(Math.round(curH))); } catch { /* yok say */ }
    };
    tlResizeRef.current = { move, up };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }
  function resetTlHeight() {
    setTlHeight(260);
    try { localStorage.setItem("pulseviz-tl-height", "260"); } catch { /* yok say */ }
  }
  const [selectedKey, setSelectedKey] = useState<{ itemId: string; prop: AnimProp; index: number } | null>(null);
  const [linkProps, setLinkProps] = useState<AnimProp[]>(["opacity"]);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draggingSceneId, setDraggingSceneId] = useState<string | null>(null);
  const layerDragRef = useRef<{ itemId: string; sceneId: string; startX: number; startY: number; active: boolean } | null>(null);
  const sceneDragRef = useRef<{ sceneId: string; startX: number; startY: number; active: boolean } | null>(null);
  const sceneDragEndedAt = useRef(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  // Player sığdırma: sabit ölçü yok — ikonların gerçek toplamına göre
  // pencere daralınca düşük öncelikli ikonlar gizlenir (compact), pencere minimumu da buna göre hesaplanır
  const transportRef = useRef<HTMLDivElement | null>(null);
  const [trCompact, setTrCompact] = useState(false);
  const [aspectOpen, setAspectOpen] = useState(false);
  const [aspectPos, setAspectPos] = useState<{ right: number; bottom: number } | null>(null);
  const trCompactRef = useRef(false);
  useEffect(() => {
    const el = transportRef.current;
    if (!el) return;
    let raf = 0;
    const upd = () => {
      const cw = el.clientWidth, sw = el.scrollWidth;
      const want = trCompactRef.current ? sw > cw - 180 : sw > cw + 4;
      if (want !== trCompactRef.current) {
        trCompactRef.current = want;
        setTrCompact(want);
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => upd());
      }
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    window.addEventListener("resize", upd);
    return () => { ro.disconnect(); window.removeEventListener("resize", upd); cancelAnimationFrame(raf); };
  }, []);
  const waveRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AudioEngine>(new AudioEngine());
  // Ses yüklenmediyse timeline süresi kliplerin en uzak bitişinden gelir
  // (playhead/animasyon/scrub ses olmadan da çalışsın diye)
  useEffect(() => {
    if (engineRef.current.loaded) return;
    let maxEnd = 0;
    for (const sc of project.scenes) {
      for (const it of sc.items) { const e2 = (it.inPoint ?? 0) + ((it.len ?? 0) > 0 ? (it.len as number) : 0); if (e2 > maxEnd) maxEnd = e2; }
      for (const fx of sc.effects ?? []) { const e2 = (fx.inPoint ?? 0) + ((fx.len ?? 0) > 0 ? (fx.len as number) : 0); if (e2 > maxEnd) maxEnd = e2; }
    }
    if (maxEnd > 0) setDuration((d) => (Math.abs(d - maxEnd) > 0.01 ? maxEnd : d));
  }, [project]);
  const imagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const videosRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const videoPendingRef = useRef<Set<string>>(new Set());
  const convertFileSrcRef = useRef<((p: string) => string) | null>(null);
  const extractedCacheRef = useRef<Map<string, string>>(new Map());
  /** Bölünen/çoğaltılan video parçaları için kendi oynatma elemanını açar (aynı kaynak, kendi konumu) */
  function ensureVideoElement(it: Item) {
    if (it.type !== "video" || videosRef.current.has(it.id) || videoPendingRef.current.has(it.id)) return;
    const vi = it as unknown as { sourcePath?: string; srcUrl?: string };
    if (!vi.sourcePath && !vi.srcUrl) return;
    videoPendingRef.current.add(it.id);
    void (async () => {
      try {
        let url = vi.srcUrl;
        if (!url && vi.sourcePath) {
          if (!convertFileSrcRef.current) {
            const m = await import("@tauri-apps/api/core");
            convertFileSrcRef.current = m.convertFileSrc;
          }
          url = convertFileSrcRef.current(vi.sourcePath);
        }
        if (!url) return;
        const vid = document.createElement("video");
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        vid.src = url;
        videosRef.current.set(it.id, vid);
      } catch { /* kaynak açılamazsa sessiz kal */ } finally {
        videoPendingRef.current.delete(it.id);
      }
    })();
  }
  const rawSvgRef = useRef<Map<string, string>>(new Map());
  const projectRef = useRef(project);
  const smoothedRef = useRef<number[]>(new Array(BINS).fill(0));
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const afxInputRef = useRef<HTMLInputElement | null>(null);
  const lastUiTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const exportingRef = useRef(false);
  const lastDrawRef = useRef<{ proj: unknown; q: number; z: number; px: number; py: number } | null>(null);

  useEffect(() => { projectRef.current = project; }, [project]);

  useEffect(() => {
    const p = projectRef.current;
    const firstScene = p.scenes[0];
    const first =
      firstScene?.items.find((i) => i.type === "spectrum") ?? firstScene?.items[0];
    if (firstScene) {
      setSelectedSceneId(firstScene.id);
      setExpandedSceneId(firstScene.id);
    }
    if (first) setSelectedId(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { localStorage.setItem("pulseviz-project", JSON.stringify({ ...project, audioTracks: currentAudioTracks() })); } catch { /* yok say */ }
  }, [project]);

  // Açılışta proje seçici her zaman gösterilir (referans davranışı)
  useEffect(() => {
    setShowStartup(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Timeline ruler'ı: zaman çizgileri + etiketler (referans düzeni)
  useEffect(() => {
    const c = waveRef.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const contentW = tlDur > 0 ? Math.max(600, Math.round(tlDur * tlZoomPx)) : 1200;
    if (c.width !== contentW) c.width = contentW;
    const W = c.width;
    const H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = "#8b95a7";
    g.font = "9px Inter, sans-serif";
    g.textBaseline = "top";
    const dur = tlDur > 0 ? tlDur : 30;
    const labelStep = tlZoomPx < 18 ? 5 : tlZoomPx < 55 ? 2 : 1;
    for (let t = 0; t <= dur + 0.01; t += 1) {
      const x = (t / dur) * W;
      const major = Math.abs(t / labelStep - Math.round(t / labelStep)) < 0.01 || t % labelStep === 0;
      g.fillRect(x, H - (major ? 8 : 5), 1, major ? 8 : 5);
      if (t % labelStep === 0) {
        const m = Math.floor(t / 60);
        const s = Math.floor(t % 60);
        g.fillText(`${m}:${String(s).padStart(2, "0")}`, x + 3, 3);
      }
    }
    // Dalga formu ipucu: alt şeritte ince peaks (ruler altında, referanstaki gibi hafif)
    if (engineRef.current.loaded) {
      const peaks = engineRef.current.getPeaks(220);
      g.fillStyle = "rgba(91,122,165,0.35)";
      const bw = W / peaks.length;
      peaks.forEach((p, i) => {
        const bh = Math.max(1, p * 6);
        g.fillRect(i * bw, H - 2 - bh, Math.max(1, bw - 0.5), bh);
      });
    }
  }, [audioName, duration, tlDur, tlZoomPx]);

  // FFmpeg probu (Tauri)
  useEffect(() => {
    if (!isTauri) {
      setEncoderInfo("Tarayıcı modu — export için masaüstü uygulaması: npm run tauri dev");
      return;
    }
    (async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const info = await invoke<{
          ffmpeg_found: boolean; version_line: string;
          nvenc: boolean; qsv: boolean; libx264: boolean;
        }>("probe_encoders");
        if (!info.ffmpeg_found) {
          setEncoderInfo("FFmpeg bulunamadı — PATH'e ekle veya PULSEVIZ_FFMPEG ayarla.");
        } else {
          const encs = [info.nvenc && "NVENC", info.qsv && "QSV", info.libx264 && "libx264"]
            .filter(Boolean).join(" / ");
          setEncoderInfo(`${info.version_line} · ${encs}`);
        }
      } catch (e) {
        setEncoderInfo(`Encoder probu hatası: ${String(e)}`);
        pushLog(`Encoder probu hatası: ${String(e)}`, "error", "ffmpeg");
      }
    })();
  }, []);

  // Fontlar geç yüklenirse duraklı kareyi bir kez yeniden çiz
  useEffect(() => {
    document.fonts?.ready.then(() => { lastDrawRef.current = null; }).catch(() => { /* yok say */ });
  }, []);

  // Önizleme döngüsü
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      try {
      const canvas = canvasRef.current;
      const engine = engineRef.current;
      // Sessiz oynatma: ses yokken zaman akışı (ses yüklenince engine devreye girer, sessiz mod kapanır)
      if (silentPlayingRef.current) {
        if (engine.loaded && tracksRef.current.size <= 1) {
          silentPlayingRef.current = false;
        } else {
          const nowTs = performance.now();
          const dt = Math.min(0.1, Math.max(0, (nowTs - silentLastRef.current) / 1000));
          silentLastRef.current = nowTs;
          let nt = currentTimeRef.current + dt;
          const endT = tlDurRef.current;
          if (endT > 0 && nt >= endT) {
            if (loopRef.current) {
              nt = nt % endT;
            } else {
              nt = endT;
              silentPlayingRef.current = false;
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          }
          currentTimeRef.current = nt;
        }
      }
      // Export sürerken önizlemeyi çizme: CPU tamamen render'a kalsın.
      // Duraklıyken ve hiçbir şey değişmediyse kareyi tekrar çizme (boşuna CPU).
      const qTime = engine.loaded && tracksRef.current.size <= 1 ? Math.round(engine.getTime() * 30) : Math.round(currentTimeRef.current * 30);
      const ld = lastDrawRef.current;
      const skipDraw = !engine.playing && engine.loaded && ld !== null &&
        ld.proj === projectRef.current && ld.q === qTime &&
        ld.z === zoomRef.current && ld.px === panRef.current.x && ld.py === panRef.current.y && !hoverFxRef.current && !hoverBlendRef.current && !hoverFxBlendRef.current;
      // Senkron (video elemanları + çoklu ses izleri) HER kare koşar: kare atlama, duraklatmada
      // video/sesi arkada çalmaya devam ettiremez (görüntü donar ama ses sürerdi).
      {
        const syncTime = tracksRef.current.size > 1 ? currentTimeRef.current : (engine.loaded ? engine.getTime() : currentTimeRef.current);
        const projSync = projectRef.current;
        if (tracksRef.current.size > 1) {
          for (const tr of tracksRef.current.values()) {
            const lt = syncTime - tr.start;
            const want = silentPlayingRef.current && lt >= 0 && lt < tr.duration;
            const eng = tr.engine;
            if (want) {
              if (!eng.playing) { eng.seek(Math.max(0, lt)); eng.play(); }
              else if (Math.abs(eng.getTime() - lt) > 0.6) eng.seek(lt);
            } else if (eng.playing) eng.pause();
          }
        }
        for (const scene of projSync.scenes) {
          for (const it of scene.items) {
            if (it.type !== "video") continue;
            const el = videosRef.current.get(it.id);
            if (!el) { ensureVideoElement(it); continue; }
            if (!(el.duration > 0)) continue;
            const clipStart = it.inPoint ?? 0;
            const clipEnd = clipStart + ((it.len ?? 0) > 0 ? (it.len as number) : Number.POSITIVE_INFINITY);
            const inWindow = syncTime >= clipStart && syncTime < clipEnd;
            const srcOff = (it as unknown as { srcOffset?: number }).srcOffset ?? 0;
            const srcPos = srcOff + Math.max(0, syncTime - clipStart);
            const target = Math.min(srcPos, Math.max(0, el.duration - 0.04));
            const shouldPlay = inWindow && srcPos < el.duration && (engine.playing || silentPlayingRef.current);
            if (shouldPlay) {
              el.muted = false;
              if (el.paused) void el.play().catch(() => {});
              if (Math.abs(el.currentTime - target) > 0.6) { try { el.currentTime = target; } catch { /* seek reddedildi */ } }
            } else {
              if (!el.paused) el.pause();
              if (Math.abs(el.currentTime - target) > 0.05) { try { el.currentTime = target; } catch { /* seek reddedildi */ } }
            }
          }
        }
      }
      if (!exportingRef.current && canvas && !skipDraw) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          let raw: number[];
          const multiTracks = [...tracksRef.current.values()];
          const isMulti = multiTracks.length > 1;
          if (isMulti) {
            raw = new Array(BINS).fill(0);
            for (const tr of multiTracks) {
              const lt = currentTimeRef.current - tr.start;
              if (lt < 0 || lt > tr.duration) continue;
              const lv = tr.engine.getLevelsAt(lt, BINS);
              for (let i = 0; i < BINS; i++) if (lv[i] > raw[i]) raw[i] = lv[i];
            }
          } else if (engine.playing) {
            raw = engine.getLevels(BINS);
          } else if (engine.loaded) {
            raw = engine.getLevelsAt(engine.getTime(), BINS);
          } else {
            const t = performance.now() / 1000;
            raw = Array.from({ length: BINS }, (_, i) =>
              Math.max(0, Math.sin(t * 2 + i * 0.22)) * Math.max(0, Math.sin(t * 1.3 + i * 0.05)) * (i < 60 ? 1 : 0.45),
            );
          }
          const prev = smoothedRef.current;
          const smoothed = raw.map((v, i) => Math.max(v, (prev[i] ?? 0) * 0.82));
          smoothedRef.current = smoothed;
          let waveform: number[];
          if (isMulti) {
            waveform = new Array(512).fill(0);
            for (const tr of multiTracks) {
              const lt = currentTimeRef.current - tr.start;
              if (lt < 0 || lt > tr.duration) continue;
              const wv = tr.engine.getWaveformAt(lt, 512);
              for (let i = 0; i < 512; i++) if (Math.abs(wv[i]) > Math.abs(waveform[i])) waveform[i] = wv[i];
            }
          } else if (engine.playing) {
            waveform = engine.getWaveformBins(512);
          } else if (engine.loaded) {
            waveform = engine.getWaveformAt(engine.getTime(), 512);
          } else {
            const tt = performance.now() / 1000;
            waveform = Array.from({ length: 512 }, (_, i) =>
              Math.sin(tt * 3 + i * 0.09) * 0.55 * Math.max(0, Math.sin(tt * 1.4 + i * 0.01)),
            );
          }
          const extras = isMulti ? (() => {
            const act = multiTracks.find((tr) => { const lt = currentTimeRef.current - tr.start; return lt >= 0 && lt <= tr.duration; });
            if (!act) return undefined;
            const lt = currentTimeRef.current - act.start;
            return { beat: act.engine.beatAt(lt), hits: act.engine.hitsAt(lt), progress: tlDurRef.current > 0 ? currentTimeRef.current / tlDurRef.current : 0, songPeaks: act.engine.getPeaks(256), waveformScroll: act.engine.getWaveformEndingAt(lt, 512) };
          })() : engine.loaded
            ? {
                beat: engine.beatAt(engine.getTime()),
                hits: engine.hitsAt(engine.getTime()),
                progress: engine.duration > 0 ? engine.getTime() / engine.duration : 0,
                songPeaks: engine.getPeaks(256),
                waveformScroll: engine.getWaveformEndingAt(engine.getTime(), 512),
              }
            : undefined;
          const features = computeFeatures(smoothed, waveform, extras);
          featureHistoryRef.current.push({
            bass: features.bass, low: features.low, mid: features.mid, high: features.high,
            rms: features.rms, level: features.level, beat: features.beat, hits: features.hits,
          });
          if (featureHistoryRef.current.length > 120) {
            featureHistoryRef.current.splice(0, featureHistoryRef.current.length - 120);
          }
          const p = projectRef.current;
          // Ses yoksa sahne zamanı playhead'dir (clip/animasyon zamanlaması buna göre)
          const sceneTime = isMulti ? currentTimeRef.current : engine.loaded ? engine.getTime() : currentTimeRef.current;
          // Video katmanlarını ana sese senkronla
          for (const scene of p.scenes) {
            for (const it of scene.items) {
              if (it.type !== "video") continue;
              const el = videosRef.current.get(it.id);
              if (!el) ensureVideoElement(it);
              if (el && el.duration > 0) {
                // Sesli video: ses izi klibi takip eder; video tekrar etmez (kaynak süresi kadar, son karede tutar)
                // Bölünen parça srcOffset kadar ileriden başlar (kesilen parça kaldığı yerden oynar)
                const clipStart = it.inPoint ?? 0;
                const clipEnd = clipStart + ((it.len ?? 0) > 0 ? (it.len as number) : Number.POSITIVE_INFINITY);
                const inWindow = sceneTime >= clipStart && sceneTime < clipEnd;
                const srcOff = (it as unknown as { srcOffset?: number }).srcOffset ?? 0;
                const srcPos = srcOff + Math.max(0, sceneTime - clipStart);
                const target = Math.min(srcPos, Math.max(0, el.duration - 0.04));
                const shouldPlay = inWindow && srcPos < el.duration && (engine.playing || silentPlayingRef.current);
                if (shouldPlay) {
                  el.muted = false;
                  if (el.paused) void el.play().catch(() => {});
                  if (Math.abs(el.currentTime - target) > 0.6) {
                    try { el.currentTime = target; } catch { /* seek reddedildi */ }
                  }
                } else {
                  if (!el.paused) el.pause();
                  if (Math.abs(el.currentTime - target) > 0.05) {
                    try { el.currentTime = target; } catch { /* seek reddedildi */ }
                  }
                }
              }
            }
          }
          let drawDur = isMulti ? tlDurRef.current : engine.duration;
          if (!(drawDur > 0)) {
            let maxEnd = 0;
            for (const sc of p.scenes) {
              for (const it of sc.items) { const e2 = (it.inPoint ?? 0) + ((it.len ?? 0) > 0 ? (it.len as number) : 0); if (e2 > maxEnd) maxEnd = e2; }
              for (const fx of sc.effects ?? []) { const e2 = (fx.inPoint ?? 0) + ((fx.len ?? 0) > 0 ? (fx.len as number) : 0); if (e2 > maxEnd) maxEnd = e2; }
            }
            drawDur = Math.max(maxEnd, sceneTime, 1);
          }
          let scenesDraw = p.scenes;
          const ov = dragOverrideRef.current;
          let ovFrame: { x: number; y: number; w: number; h: number } | undefined;
          if (ov) {
            const byId = new Map(ov.patches.map((pp) => [pp.itemId, pp.patch]));
            scenesDraw = p.scenes.map((s) => (s.id !== ov.sceneId ? s : { ...s, items: s.items.map((it) => (byId.has(it.id) ? ({ ...it, ...byId.get(it.id) } as Item) : it)) }));
            ovFrame = ov.patches.find((pp) => pp.itemId === ov.itemId)?.patch.frame as { x: number; y: number; w: number; h: number } | undefined;
          }
          const hf = hoverFxRef.current;
          if (hf) {
            const tType = hf.type as import("./types").EffectType;
            const tmpFx = makeEffect(tType);
            const defsP = EFFECT_PARAMS[tType] ?? [];
            const recP: Record<string, number | string> = {};
            for (const d of defsP) recP[d.k] = d.def;
            tmpFx.params = recP;
            tmpFx.inPoint = 0;
            tmpFx.len = tlDurRef.current;
            scenesDraw = scenesDraw.map((s) => {
              if (s.id !== hf.sceneId) return s;
              if (hf.kind === "scene") return { ...s, effects: [...(s.effects ?? []), tmpFx] };
              return { ...s, items: s.items.map((it) => (it.id === hf.itemId ? ({ ...it, effects: [...(it.effects ?? []), tmpFx] } as Item) : it)) };
            });
          }
          const hb = hoverBlendRef.current;
          if (hb) {
            scenesDraw = scenesDraw.map((s) => (s.id !== hb.sceneId ? s : { ...s, items: s.items.map((it) => (it.id === hb.itemId ? ({ ...it, blend: hb.blend } as Item) : it)) }));
          }
          const hfb = hoverFxBlendRef.current;
          if (hfb) {
            scenesDraw = scenesDraw.map((s) => {
              if (hfb.kind === "sceneFx") {
                if (s.id !== hfb.sceneId) return s;
                return { ...s, effects: (s.effects ?? []).map((fx) => (fx.id === hfb.fxId ? { ...fx, blendMode: hfb.blend as BlendMode } : fx)) };
              }
              if (s.id !== hfb.sceneId) return s;
              return { ...s, items: s.items.map((it) => (it.id === hfb.itemId ? ({ ...it, effects: (it.effects ?? []).map((fx) => (fx.id === hfb.fxId ? { ...fx, blendMode: hfb.blend as BlendMode } : fx)) } as Item) : it)) };
            });
          }
          drawSceneWmv(ctx, canvas.width, canvas.height, scenesDraw, projectRef.current.bg ?? null, features, sceneTime, drawDur, imagesRef.current, videosRef.current, engine.bpm || 124);
          if (ov) syncSelBoxDom(ov.syncFrame ?? ovFrame);
          lastDrawRef.current = { proj: p, q: qTime, z: zoomRef.current, px: panRef.current.x, py: panRef.current.y };
        }
      }
      const t = engine.loaded && tracksRef.current.size <= 1 ? engine.getTime() : currentTimeRef.current;
      // Playhead çizgisini her karede DOM'dan sür (state 120ms'lik olsa bile çizgi akıcı takip eder)
      const phEl = playheadRef.current;
      if (phEl && tlDurRef.current > 0) {
        phEl.style.left = `${(Math.min(Math.max(t, 0), tlDurRef.current) / tlDurRef.current) * 100}%`;
      }
      const now = performance.now();
      if (now - lastUiTimeRef.current > 120) {
        lastUiTimeRef.current = now;
        if (engine.loaded && tracksRef.current.size <= 1) { currentTimeRef.current = t; setCurrentTime(t); }
        else if (silentPlayingRef.current) setCurrentTime(currentTimeRef.current);
        if (loopRef.current && tracksRef.current.size <= 1 && engine.loaded && !engine.playing && engine.duration > 0 && engine.getTime() >= engine.duration - 0.05) {
          engine.seek(0);
          engine.play();
        }
        if (tracksRef.current.size <= 1 && engine.loaded && engine.playing !== isPlayingRef.current) {
          isPlayingRef.current = engine.playing;
          setIsPlaying(engine.playing);
        }
      }
      } catch (err) {
        console.error("[PulseViz] kare döngüsü hatası", err);
      } finally {
        raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---------- Yardımcılar ----------
  const pushLog = (msg: string, level: DebugLevel = "info", source = "app") => {
    setLog((l) => [`${new Date().toLocaleTimeString()}  ${msg}`, ...l].slice(0, 30));
    addDebug(level, source, msg);
    pushToast(msg);
  };

  // Undo/redo: proje JSON anlık görüntüleri (debounce ile)
  useEffect(() => {
    if (histRestoreRef.current) {
      histRestoreRef.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      const h = histRef.current;
      const snap = JSON.stringify(projectRef.current);
      if (h.past[h.past.length - 1] !== snap) {
        h.past.push(snap);
        if (h.past.length > 60) h.past.shift();
        h.future = [];
        setHistTick((x) => x + 1);
      }
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const canUndo = histRef.current.past.length > 1;
  const canRedo = histRef.current.future.length > 0;

  function undoProject() {
    const h = histRef.current;
    if (h.past.length < 2) return;
    const cur = h.past.pop() as string;
    h.future.push(cur);
    histRestoreRef.current = true;
    setProject(normalizeProject(JSON.parse(h.past[h.past.length - 1]) as unknown));
    setHistTick((x) => x + 1);
  }

  function redoProject() {
    const h = histRef.current;
    const nxt = h.future.pop();
    if (!nxt) return;
    h.past.push(nxt);
    histRestoreRef.current = true;
    setProject(normalizeProject(JSON.parse(nxt) as unknown));
    setHistTick((x) => x + 1);
  }

  // Runtime hatalarını yakala → debug konsolu
  useEffect(() => {
    const onErr = (e: ErrorEvent) => {
      addDebug("error", "runtime", `${e.message} @ ${e.filename || "?"}:${e.lineno}`);
    };
    const onRej = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string } | undefined;
      addDebug("error", "promise", r?.message ?? String(e.reason));
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    const onSpaceDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      spaceRef.current = true;
    };
    const onSpaceUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceRef.current = false;
        // Odaktaki düğmenin Space ile tıklanmasını engelle (Space = play/pause)
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === "BUTTON") e.preventDefault();
      }
    };
    window.addEventListener("keydown", onSpaceDown);
    window.addEventListener("keyup", onSpaceUp);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
      window.removeEventListener("keydown", onSpaceDown);
      window.removeEventListener("keyup", onSpaceUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debug listesi otomatik kaydır
  useEffect(() => {
    const el = debugListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [debugEntries, showDebug]);

  function findItem(id: string | null): { scene: Scene; item: Item; index: number } | null {
    if (!id) return null;
    for (const scene of project.scenes) {
      const index = scene.items.findIndex((i) => i.id === id);
      if (index >= 0) return { scene, item: scene.items[index], index };
    }
    return null;
  }

  const selectedInfo = findItem(selectedId);
  const selected = selectedInfo?.item ?? null;
  const activeScene =
    project.scenes.find((s) => s.id === selectedSceneId) ??
    selectedInfo?.scene ??
    project.scenes[0] ??
    null;

  function patchScene(sceneId: string, patch: Partial<Scene>) {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
    }));
  }

  function patchItem(sceneId: string, itemId: string, patch: Partial<Item>) {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) =>
        s.id !== sceneId
          ? s
          : { ...s, items: s.items.map((it) => (it.id === itemId ? ({ ...it, ...patch } as Item) : it)) },
      ),
    }));
  }

  function updateExp(patch: Partial<ExportSettings>) {
    setExp((s) => ({ ...s, ...patch }));
    setExpPreset(null);
  }

  function applyExportPreset(p: (typeof EXPORT_PRESETS)[number]) {
    setExp((s) => ({ ...s, ...p.patch }));
    setExpPreset(p.name);
    pushLog(`Export preset uygulandı: ${p.name} — ${p.desc}`);
  }

  function patchSelected(patch: Record<string, unknown>) {
    if (!selectedInfo) return;
    patchItem(selectedInfo.scene.id, selectedInfo.item.id, patch as Partial<Item>);
  }

  function toggleItemSelection(id: string) {
    const f = findItem(id);
    setSelectedFx(null);
    setSelectedSceneFx(null);
    setStemSelected(false);
    setShowFxMenu(false);
    const was = selectedIds.includes(id);
    const next = was ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    setSelectedIds(next);
    setSelectedId(was ? (next[next.length - 1] ?? null) : id);
    if (f && !was) {
      setSelectedSceneId(null);
      setExpandedSceneId(f.scene.id);
    }
  }

  function selectItem(id: string) {
    const f = findItem(id);
    setSelectedFx(null);
    setSelectedSceneFx(null);
    setStemSelected(false);
    setShowFxMenu(false);
    setSelectedId(id);
    if (f) {
      // TEKİL seçim: katman seçiliyken sahne seçili sayılmaz (akordiyon açık kalır)
      setSelectedSceneId(null);
      setExpandedSceneId(f.scene.id);
    }
  }

  /** Çerçeve hizalama: tek seçimde canvas'a, çoklu seçimde grup kutusuna göre hizalar/dağıtır. */
  function alignFrames(mode: "left" | "centerH" | "right" | "top" | "centerV" | "bottom" | "distH" | "distV") {
    const ids = selectedIds.length ? selectedIds : selectedId ? [selectedId] : [];
    const members: { sceneId: string; itemId: string; fr: { x: number; y: number; w: number; h: number } }[] = [];
    for (const id of ids) {
      const f = findItem(id);
      if (!f) continue;
      const fr = f.item.frame ? { ...f.item.frame } : (() => { const bb = itemBBox(f.item); return { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 }; })();
      members.push({ sceneId: f.scene.id, itemId: id, fr });
    }
    if (!members.length) return;
    const ux0 = Math.min(...members.map((m) => m.fr.x)), ux1 = Math.max(...members.map((m) => m.fr.x + m.fr.w));
    const uy0 = Math.min(...members.map((m) => m.fr.y)), uy1 = Math.max(...members.map((m) => m.fr.y + m.fr.h));
    const tx0 = members.length > 1 ? ux0 : 0, tx1 = members.length > 1 ? ux1 : 1;
    const ty0 = members.length > 1 ? uy0 : 0, ty1 = members.length > 1 ? uy1 : 1;
    const apply = (m: typeof members[number], nx: number, ny: number) => {
      const nf = clampFrameToCanvas({ ...m.fr, x: nx, y: ny });
      patchItem(m.sceneId, m.itemId, { frame: nf, x: nf.x + nf.w / 2, y: nf.y + nf.h / 2, scale: Math.max(0.05, nf.w) } as Partial<Item>);
    };
    if (mode === "distH" || mode === "distV") {
      if (members.length < 3) return;
      const horiz = mode === "distH";
      const sorted = [...members].sort((a, b) => horiz ? (a.fr.x + a.fr.w / 2) - (b.fr.x + b.fr.w / 2) : (a.fr.y + a.fr.h / 2) - (b.fr.y + b.fr.h / 2));
      const c0 = horiz ? sorted[0].fr.x + sorted[0].fr.w / 2 : sorted[0].fr.y + sorted[0].fr.h / 2;
      const c1 = horiz ? sorted[sorted.length - 1].fr.x + sorted[sorted.length - 1].fr.w / 2 : sorted[sorted.length - 1].fr.y + sorted[sorted.length - 1].fr.h / 2;
      sorted.forEach((m, i) => {
        if (i === 0 || i === sorted.length - 1) return;
        const c = c0 + ((c1 - c0) * i) / (sorted.length - 1);
        if (horiz) apply(m, c - m.fr.w / 2, m.fr.y); else apply(m, m.fr.x, c - m.fr.h / 2);
      });
      return;
    }
    for (const m of members) {
      let nx = m.fr.x, ny = m.fr.y;
      if (mode === "left") nx = tx0;
      else if (mode === "right") nx = tx1 - m.fr.w;
      else if (mode === "centerH") nx = (tx0 + tx1) / 2 - m.fr.w / 2;
      else if (mode === "top") ny = ty0;
      else if (mode === "bottom") ny = ty1 - m.fr.h;
      else if (mode === "centerV") ny = (ty0 + ty1) / 2 - m.fr.h / 2;
      apply(m, nx, ny);
    }
  }

  /** Akordiyon: tek sahne açık; başlığa tıklamak açar/kapar ve sahne paneline geçer. */
  function toggleScene(scene: Scene) {
    if (Date.now() - sceneDragEndedAt.current < 300) return; // sürükleme sonrası tıklamayı yoksay
    setSelectedSceneId(scene.id);
    const isOpen = expandedSceneId === scene.id;
    setExpandedSceneId(isOpen ? null : scene.id);
    setSelectedId(null);
    setSelectedFx(null);
    setStemSelected(false);
  }

  function addItemToScene(item: Item, sceneId?: string) {
    const target = sceneId ?? activeScene?.id ?? project.scenes[0]?.id;
    if (!target) return;
    // Yeni eklenen öğe varsayılan 5 sn görünür (kullanıcı timeline'da uzatır)
    if (!((item.len ?? 0) > 0)) item.len = 5;
    if (item.inPoint == null) item.inPoint = 0;
    setProject((p) => {
      if (p.scenes.some((s) => s.items.some((i) => i.id === item.id))) return p;
      return {
        ...p,
        scenes: p.scenes.map((s) => (s.id === target ? { ...s, items: [...s.items, item] } : s)),
      };
    });
    setSelectedId(item.id);
    setSelectedSceneId(target);
    setExpandedSceneId(target);
  }

  /* ---- pulseviz-w ekleme yardımcıları ---- */
  function kindOfItem(it: Item): "visualizer" | "overlay" | "element" {
    if (it.type === "spectrum") return "visualizer";
    if (it.type === "overlay") return "overlay";
    return "element";
  }
  function kindLabelOf(it: Item): string {
    return kindOfItem(it);
  }
  function addRefVisualizer(refId: string) {
    const def = REF_VIZ.find((v) => v.id === refId);
    if (!def) return;
    const it = makeSpectrum(def.style);
    it.name = def.label;
    // Panel varsayılanlarını damgala (count/thick vb. slider-def uyumu)
    {
      const viz: Record<string, number | string | boolean> = { ...(it.viz ?? {}) };
      for (const d of VIZ_PARAMS[refId] ?? []) {
        if (d.k === "count") { it.bars = Math.round(d.def); viz.count = d.def; }
        else if (!["amplitude", "thickness", "glow", "glowSize", "reactivity", "speed", "radius", "arc", "twist", "echo", "echoRings", "echoSpread", "horizon"].includes(d.k)) viz[d.k] = d.def;
      }
      it.viz = viz;
    }
    // Doğal ölçüde ekle (tam canvas değil): kullanıcı isterse çekiştirip büyütür
    const FRAMES: Record<string, { x: number; y: number; w: number; h: number }> = {
      bars: { x: 0.06, y: 0.52, w: 0.88, h: 0.42 },
      mirrorBars: { x: 0.06, y: 0.42, w: 0.88, h: 0.42 },
      dots: { x: 0.06, y: 0.52, w: 0.88, h: 0.42 },
      circleBars: { x: 0.3, y: 0.22, w: 0.4, h: 0.52 },
      circleLine: { x: 0.3, y: 0.22, w: 0.4, h: 0.52 },
      orb: { x: 0.32, y: 0.2, w: 0.36, h: 0.55 },
      sphere: { x: 0.3, y: 0.22, w: 0.4, h: 0.52 },
      particles: { x: 0.15, y: 0.15, w: 0.7, h: 0.6 },
      line: { x: 0.05, y: 0.42, w: 0.9, h: 0.3 },
      neonWave: { x: 0.04, y: 0.55, w: 0.92, h: 0.4 },
      terrain: { x: 0.08, y: 0.35, w: 0.84, h: 0.55 },
      tunnel: { x: 0.25, y: 0.15, w: 0.5, h: 0.65 },
      drive: { x: 0.25, y: 0.15, w: 0.5, h: 0.65 },
      timecode: { x: 0.36, y: 0.84, w: 0.28, h: 0.1 },
      cdMorph: { x: 0.3, y: 0.14, w: 0.4, h: 0.72 },
      jewelCase: { x: 0.29, y: 0.16, w: 0.42, h: 0.68 },
      barber: { x: 0.42, y: 0.16, w: 0.16, h: 0.68 },
      block3d: { x: 0.08, y: 0.3, w: 0.84, h: 0.4 },
      galaxy2: { x: 0, y: 0, w: 1, h: 1 },
      sunCore: { x: 0.22, y: 0.08, w: 0.56, h: 0.84 },
      tunnel2: { x: 0, y: 0, w: 1, h: 1 },
      nebula2: { x: 0, y: 0, w: 1, h: 1 },
      yt3d: { x: 0.18, y: 0.18, w: 0.64, h: 0.64 },
      text3d: { x: 0.1, y: 0.22, w: 0.8, h: 0.56 },
      squircle: { x: 0.3, y: 0.12, w: 0.4, h: 0.76 },
      wave5: { x: 0.28, y: 0.16, w: 0.44, h: 0.68 },
    };
    if (def.style === "skyline") it.frame = { x: 0, y: 0.45, w: 1, h: 0.55 };
    else if (def.style === "waveform" || def.style === "scope") it.frame = { x: 0.04, y: 0.55, w: 0.92, h: 0.4 };
    else it.frame = FRAMES[def.id] ?? { x: 0.15, y: 0.2, w: 0.7, h: 0.55 };
    addItemToScene(it);
    pushToast(`${def.label} added`);
  }
  function addRefText() {
    const it = makeText("Your Title", "Title");
    it.fontFamily = "Bebas Neue";
    it.fontSize = 0.12;
    it.weight = 700;
    it.align = "center";
    it.letterSpacing = 2;
    it.textGlow = 0.35;
    it.frame = { x: 0.06, y: 0.36, w: 0.88, h: 0.14 };
    addItemToScene(it);
    pushToast("Element added");
    pushToast("Title added — edit in the inspector");
  }
  function addRefLogo() {
    const it = makeLogo("PV");
    it.wave = true;
    addItemToScene(it);
    pushToast("Element added");
    pushToast("Logo added — edit in the inspector");
  }
  function addRefShape() {
    const it = makeShape("rectangle");
    it.name = "Shape";
    it.color = "#38bdf8";
    it.colors = ["#38bdf8", "#a855f7"];
    it.round = 8;
    it.frame = { x: 0.32, y: 0.28, w: 0.36, h: 0.44 };
    addItemToScene(it);
    pushToast("Element added");
    pushToast("Shape added — edit in the inspector");
  }
  function addYoutube() { const it = makeYoutube(); addItemToScene(it); pushToast("YouTube Abone Ol added"); }
  function addSubscribe() { const it = makeSubscribe(); addItemToScene(it); pushToast("Abone Ol added"); }
  function addBell() { const it = makeBell(); addItemToScene(it); pushToast("Bildirim zili added"); }
  function addLike() { const it = makeLike(); addItemToScene(it); pushToast("Beğen added"); }
  function addConfetti() { const it = makeConfetti(); addItemToScene(it); pushToast("Konfeti added"); }
  function addRefBackdrop() {
    const it = makeShape("rectangle");
    it.name = "Gradient backdrop";
    it.gradientFill = true;
    it.colors = [...(projectRef.current.bg?.colors ?? ["#05060a", "#111827"])];
    it.color = it.colors[0] ?? "#111827";
    it.round = 0;
    it.frame = { x: 0, y: 0, w: 1, h: 1 };
    it.len = 5;
    it.inPoint = 0;
    const target = activeScene?.id ?? project.scenes[0]?.id;
    if (!target) return;
    setProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === target ? { ...s, items: [it, ...s.items] } : s)) }));
    setSelectedId(it.id);
    setSelectedSceneId(target);
    pushToast("Element added");
    pushToast("Gradient backdrop added — edit in the inspector");
  }
  function addRefOverlay(id: import("./types").OverlayKind) {
    const def = REF_OVERLAYS.find((o) => o.id === id);
    const it = makeOverlay(id);
    const params = OVERLAY_PARAMS[id] ?? [];
    for (const p of params) {
      if (p.k === "count") it.ovCount = p.def;
      if (p.k === "size") it.ovSize = p.def;
      if (p.k === "speed") it.ovSpeed = p.def;
      if (p.k === "radius") it.ovRadius = p.def;
      if (p.k === "height") it.ovHeight = p.def;
      if (p.k === "glow") it.glow = p.def;
    }
    addItemToScene(it);
    pushToast(`${def?.label ?? id} added`);
  }
  function addWholeFrameEffect(type: import("./types").EffectType) {
    const scene = activeScene;
    if (!scene) return;
    setHoverFx(null);
    const fx = makeEffect(type);
    if (!((fx.len ?? 0) > 0)) fx.len = 5;
    if (fx.inPoint == null) fx.inPoint = 0;
    const defs = EFFECT_PARAMS[type] ?? [];
    const rec: Record<string, number | string> = {};
    for (const d of defs) rec[d.k] = d.def;
    fx.params = rec;
    const label = EFFECT_PANEL_CATALOG.find((c) => c.type === type)?.label ?? type;
    fx.name = label;
    patchScene(scene.id, { effects: [...(scene.effects ?? []), fx] });
    setSelectedSceneFx({ sceneId: scene.id, fxId: fx.id });
    setSelectedId(null);
    setStemSelected(false);
    setSelectedFx(null);
    setInspTab("style");
    pushToast(`${label} added`);
  }
  function patchSceneFx(sceneId: string, fxId: string, patch: Partial<import("./types").SceneEffect>) {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) =>
        s.id !== sceneId ? s : { ...s, effects: (s.effects ?? []).map((e) => (e.id === fxId ? { ...e, ...patch } : e)) },
      ),
    }));
  }

  function addScene() {
    const s = makeScene(`Sahne ${project.scenes.length + 1}`);
    setProject((p) => ({ ...p, scenes: [...p.scenes, s] }));
    setSelectedSceneId(s.id);
    setExpandedSceneId(s.id);
    setSelectedId(null);
  }

  function deleteScene(sceneId: string) {
    if (project.scenes.length <= 1) { pushLog("Son sahne silinemez."); return; }
    const scene = project.scenes.find((s) => s.id === sceneId);
    scene?.items.forEach((it) => {
      imagesRef.current.delete(it.id);
      videosRef.current.delete(it.id);
    });
    setProject((p) => ({ ...p, scenes: p.scenes.filter((s) => s.id !== sceneId) }));
    if (selectedSceneId === sceneId) setSelectedSceneId(null);
    if (expandedSceneId === sceneId) setExpandedSceneId(null);
    if (selectedId && scene?.items.some((i) => i.id === selectedId)) setSelectedId(null);
  }

  function duplicateScene(sceneId: string) {
    const src = project.scenes.find((s) => s.id === sceneId);
    if (!src) return;
    const clone = JSON.parse(JSON.stringify(src)) as Scene;
    clone.id = uid();
    clone.name = `${src.name} Kopya`;
    clone.items.forEach((it) => {
      it.id = uid();
      it.effects?.forEach((e) => (e.id = uid()));
    });
    clone.effects.forEach((e) => (e.id = uid()));
    const idx = project.scenes.findIndex((s) => s.id === sceneId);
    setProject((p) => {
      const scenes = [...p.scenes];
      scenes.splice(idx + 1, 0, clone);
      return { ...p, scenes };
    });
    setSelectedSceneId(clone.id);
    setExpandedSceneId(clone.id);
    setSelectedId(null);
    pushLog(`Sahne çoğaltıldı: ${clone.name} (medya referansları yeni katmanlarda yeniden bağlanmalı)`);
  }

  /** Sahneyi hedef sahnenin önüne/ardına taşır (sürükle-bırak). */
  function moveSceneTo(sceneId: string, targetSceneId: string, before: boolean) {
    if (sceneId === targetSceneId) return;
    setProject((p) => {
      const scenes = [...p.scenes];
      const from = scenes.findIndex((s) => s.id === sceneId);
      if (from < 0) return p;
      const [moved] = scenes.splice(from, 1);
      let to = scenes.findIndex((s) => s.id === targetSceneId);
      if (to < 0) to = scenes.length;
      scenes.splice(before ? to : to + 1, 0, moved);
      return { ...p, scenes };
    });
    setSelectedSceneId(sceneId);
  }

  function deleteItemById(sceneId: string, itemId: string) {
    imagesRef.current.delete(itemId);
    videosRef.current.delete(itemId);
    rawSvgRef.current.delete(itemId);
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) =>
        s.id !== sceneId ? s : { ...s, items: s.items.filter((i) => i.id !== itemId) },
      ),
    }));
    if (selectedId === itemId) {
      setSelectedId(null);
      setSelectedFx(null);
      setSelectedKey(null);
      setSelectedSceneId(sceneId);
    }
  }

  function deleteSelected() {
    if (stemSelected) {
      const st = selectedTrack();
      if (st) removeTrack(st.id);
      if (tracksRef.current.size === 0) setStemSelected(false);
      return;
    }
    if (selectedIds.length > 1) {
      const ids = [...selectedIds];
      for (const id of ids) {
        const f = findItem(id);
        if (f) deleteItemById(f.scene.id, id);
      }
      setSelectedId(null);
      setSelectedIds([]);
      return;
    }
    if (!selectedInfo) return;
    deleteItemById(selectedInfo.scene.id, selectedInfo.item.id);
  }

  function duplicateItemById(sceneId: string, itemId: string) {
    const info = findItem(itemId);
    if (!info) return;
    const cl = cloneWithNewIds(info.item);
    cl.name = `${info.item.name} kopya`;
    cl.x = clamp01(cl.x + 0.04);
    cl.y = clamp01(cl.y + 0.04);
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        const items = [...s.items];
        const idx = items.findIndex((i) => i.id === itemId);
        items.splice(idx + 1, 0, cl);
        return { ...s, items };
      }),
    }));
    setSelectedId(cl.id);
    setSelectedFx(null);
  }

  // ---------- Pano (kopyala/yapıştır) ----------
  function copyItemToClipboard(item: Item) {
    setClipboard({ kind: "item", item: JSON.parse(JSON.stringify(item)) as Item });
    pushLog(`Katman panoya kopyalandı: ${item.name} (Ctrl+V ile aktif sahneye yapıştır)`);
  }

  function copySceneToClipboard(scene: Scene) {
    setClipboard({ kind: "scene", scene: JSON.parse(JSON.stringify(scene)) as Scene });
    pushLog(`Sahne panoya kopyalandı: ${scene.name} (Ctrl+V ile yapıştır)`);
  }

  function copyEffectToClipboard(fx: SceneEffect, source: "scene" | "item") {
    setClipboard({ kind: "effect", effect: JSON.parse(JSON.stringify(fx)) as SceneEffect, source });
    pushLog(`Efekt panoya kopyalandı: ${fx.name} (${source === "scene" ? "sahne efekti" : "katman efekti"})`);
  }

  function pasteEffectToScene() {
    if (clipboard?.kind !== "effect" || !activeScene) return;
    const cl = cloneWithNewIds(clipboard.effect);
    patchScene(activeScene.id, { effects: [...(activeScene.effects ?? []), cl] });
    pushLog(`Efekt yapıştırıldı → ${activeScene.name}: ${cl.name}`);
  }

  function pasteEffectToItem() {
    if (clipboard?.kind !== "effect") return;
    if (!selectedInfo) {
      pushLog("Katman efekti yapıştırmak için önce bir katman seç.");
      return;
    }
    const cl = cloneWithNewIds(clipboard.effect);
    patchItem(selectedInfo.scene.id, selectedInfo.item.id, {
      effects: [...(selectedInfo.item.effects ?? []), cl],
    });
    pushLog(`Efekt yapıştırıldı → ${selectedInfo.item.name}: ${cl.name}`);
  }

  function pasteClipboard() {
    if (!clipboard) return;
    if (clipboard.kind === "effect") {
      if (clipboard.source === "scene") pasteEffectToScene();
      else pasteEffectToItem();
      return;
    }
    if (clipboard.kind === "item") {
      const cl = cloneWithNewIds(clipboard.item);
      if (!cl.name.endsWith("kopya")) cl.name = `${cl.name} kopya`;
      const target = activeScene?.id ?? project.scenes[0]?.id;
      if (!target) return;
      addItemToScene(cl, target);
      pushLog(`Katman yapıştırıldı → ${activeScene?.name ?? "sahne"}: ${cl.name}`);
      return;
    }
    // scene
    const cl = JSON.parse(JSON.stringify(clipboard.scene)) as Scene;
    cl.id = uid();
    cl.name = `${cl.name} kopya`;
    cl.items.forEach((it) => {
      it.id = uid();
      it.effects?.forEach((e) => (e.id = uid()));
    });
    cl.effects.forEach((e) => (e.id = uid()));
    setProject((p) => ({ ...p, scenes: [...p.scenes, cl] }));
    setSelectedSceneId(cl.id);
    setExpandedSceneId(cl.id);
    setSelectedId(null);
    pushLog(`Sahne yapıştırıldı: ${cl.name}`);
  }

  function duplicateSelectedItem() {
    if (stemSelected) {
      const st = selectedTrack();
      if (st?.path && isTauri) {
        void (async () => { const { convertFileSrc } = await import("@tauri-apps/api/core"); await loadAudioUrl(convertFileSrc(st.path as string), st.name, st.path); })();
      } else pushToast("Duplicate needs a file-based track");
      return;
    }
    if (!selectedInfo) return;
    const cl = cloneWithNewIds(selectedInfo.item);
    cl.name = `${selectedInfo.item.name} kopya`;
    cl.x = clamp01(cl.x + 0.04);
    cl.y = clamp01(cl.y + 0.04);
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (s.id !== selectedInfo.scene.id) return s;
        const items = [...s.items];
        items.splice(selectedInfo.index + 1, 0, cl);
        return { ...s, items };
      }),
    }));
    const civ = imagesRef.current.get(selectedInfo.item.id);
    if (civ) imagesRef.current.set(cl.id, civ);
    setSelectedId(cl.id);
  }

  // Boş alana tıklama (canvas dışı dahil programın herhangi bir boş yeri) seçimi bırakır.
  // Etkileşimli öğeler (düğme/girdi/satır/klip/seçim kutusu/modal/menü) seçimi korur; canvas kendi mantığıyla çalışır.
  useEffect(() => {
    const h = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t === canvasRef.current) return;
      if (t.closest('button, a, input, textarea, select, [contenteditable], [role="button"], .sel-box, .row-item, .clip, .kf-dot, .insp-sec-head, .tl-head, .inspector')) return;
      if (t.closest('[class*="modal"], [class*="menu"], [class*="popover"], [class*="picker"], [class*="drawer"], [class*="toast"]')) return;
      setSelectedId(null);
      setSelectedFx(null);
      setSelectedSceneFx(null);
      setStemSelected(false);
    };
    window.addEventListener("pointerdown", h, true);
    return () => window.removeEventListener("pointerdown", h, true);
  }, []);

  // Klavye kısayolları: Ctrl+C/V/D, Delete (yazma alanlarındayken pasif)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const anyModal = showExport || showAbout || showProjects || showOverwrite || showStartup || showFxMenu;
        if (!exporting) setShowExport(false);
        setShowAbout(false);
        setShowProjects(false);
        setShowOverwrite(false);
        setShowStartup(false);
        setShowFxMenu(false);
        // Açık modal/menü yokken Esc seçimi bırakır (yazma alanındayken değil)
        const et = e.target as HTMLElement | null;
        const typing = !!et && (et.tagName === "INPUT" || et.tagName === "TEXTAREA" || et.tagName === "SELECT" || et.isContentEditable);
        if (!anyModal && !typing) {
          setSelectedId(null);
          setSelectedFx(null);
          setSelectedSceneFx(null);
          setStemSelected(false);
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      // Space: play/pause (ses yüklü olmasa da sessiz oynatma)
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat && !showExport && !showAbout && !showProjects && !showOverwrite && !showStartup) togglePlay();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) {
        const k = e.key.toLowerCase();
        if (k === "q") { trimStartItem(); return; }
        if (k === "w") { trimEndItem(); return; }
        if (k === "s") { splitAtPlayheadItem(); return; }
        if (k === "m") { setTlSnap((v) => !v); pushToast("Snap in Timeline"); return; }
        if (k === "b") { setBladeMode((v) => !v); return; }
        if (k === "i") { setRangeIn(engineRef.current.getTime()); return; }
        if (k === "o") { setRangeOut(engineRef.current.getTime()); return; }
      }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveProject(); return; }
      if (mod && e.key.toLowerCase() === "z" && e.shiftKey) { e.preventDefault(); redoProject(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redoProject(); return; }
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); undoProject(); return; }
      // Keyframe komutları katman kopyalamadan önce gelir
      if (mod && selectedKey && e.key.toLowerCase() === "c") { e.preventDefault(); copyKeyframe(); return; }
      if (mod && selectedKey && e.key.toLowerCase() === "x") { e.preventDefault(); cutKeyframe(); return; }
      if (mod && kfClipboard && e.key.toLowerCase() === "v") { e.preventDefault(); pasteKeyframe(); return; }
      if (mod && selectedKey && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateKeyframe(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedKey) { e.preventDefault(); deleteSelectedKey(); return; }
      if (mod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (selected) copyItemToClipboard(selected);
        else if (activeScene) copySceneToClipboard(activeScene);
      } else if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        pasteClipboard();
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelectedItem();
      } else if ((e.key === "Delete" || e.key === "Backspace") && (selected || stemSelected)) {
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedSceneId, clipboard, project, selectedKey, kfClipboard, stemSelected]);

  // ---------- Preview üzerinde fareyle konumlama ----------
  function canvasPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0.5, y: 0.5 };
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  }

  /**
   * CANVAS zoom'u (objeye değil): preview kutusunun boyutunu değiştirir.
   * İmlecin altındaki kompozisyon noktası sabit kalacak şekilde wrap
   * kaydırma konumunu telafi eder (pan varken de kaymaz).
   */
  function zoomAtCursor(clientX: number, clientY: number, factor: number) {
    const canvas = canvasRef.current;
    const wrap = previewWrapRef.current;
    if (!canvas || !wrap) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    const nz = clampNum(zoomRef.current * factor, 0.12, 8);
    zoomRef.current = nz;
    setZoom(nz);
    requestAnimationFrame(() => {
      const nr = canvas.getBoundingClientRect();
      if (nr.width <= 0) return;
      wrap.scrollLeft += nr.left + u * nr.width - clientX;
      wrap.scrollTop += nr.top + v * nr.height - clientY;
    });
  }

  function resetViewport() {
    zoomRef.current = 1;
    setZoom(1);
    requestAnimationFrame(() => {
      const wrap = previewWrapRef.current;
      if (!wrap) return;
      wrap.scrollLeft = Math.max(0, (wrap.scrollWidth - wrap.clientWidth) / 2);
      wrap.scrollTop = Math.max(0, (wrap.scrollHeight - wrap.clientHeight) / 2);
    });
  }

  // Preview-wrap boyutunu izle (kutu uyum hesabı için)
  useEffect(() => {
    const wrap = previewWrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => {
      setWrapSize({ w: wrap.clientWidth, h: wrap.clientHeight });
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // Tekerlek ile canvas büyütme YOK (kullanıcı isteği): zoom yalnızca
  // transport'taki büyüteçten yapılır; büyüyünce kenar kaydırıcılarıyla gezinilir.
  // Alt+tekerlek de büyütmez. Ctrl+tekerlek: tarayıcı zoom'unu engelle.

  // Tekerlek koruması: zoom yalnızca canvas'a etki eder, objeye asla.
  // - Ctrl+tekerlek (pinch dahil) her yerde engelli (WebView sayfa zoom'u yok)
  // - Kaydırıcı (range) üstünde tekerlek değeri DEĞİŞTİRMEZ (ölçek/şiddet kazara oynamaz)
  useEffect(() => {
    const guard = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && t.tagName === "INPUT" && (t as HTMLInputElement).type === "range") {
        e.preventDefault();
      }
    };
    window.addEventListener("wheel", guard, { passive: false });
    return () => window.removeEventListener("wheel", guard);
  }, []);

  function startPanDrag(e: React.PointerEvent<HTMLCanvasElement>) {
    const wrap = previewWrapRef.current;
    canvasDragRef.current = {
      mode: "pan",
      startX: e.clientX,
      startY: e.clientY,
      panStartX: wrap?.scrollLeft ?? 0,
      panStartY: wrap?.scrollTop ?? 0,
    };
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }

  /** Katmanın yaklaşık seçim kutusu (normalize merkez + yarı boyutlar). */
  function clampFrameToCanvas(f: { x: number; y: number; w: number; h: number }) {
    // Artboard mantığı: çerçeve canvas DIŞINA taşabilir (sınır yalnız snap için);
    // burada yalnızca boyut/konum saçmalığı sınırlanır, kenara kırpma yapılmaz.
    return {
      x: clampNum(f.x, -2, 3),
      y: clampNum(f.y, -2, 3),
      w: clampNum(f.w, 0.02, 3),
      h: clampNum(f.h, 0.02, 3),
    };
  }

  function itemBBox(item: Item) {
    // Tek doğruluk kaynağı: render'ın kullandığı kutu (itemBoxPx)
    const W = project.width;
    const H = project.height;
    if (item.type === "background") return { cx: 0.5, cy: 0.5, hw: 0.5, hh: 0.5 };
    const b = itemBoxPx(item, W, H);
    return { cx: (b.x + b.w / 2) / W, cy: (b.y + b.h / 2) / H, hw: b.w / 2 / W, hh: b.h / 2 / H };
  }

  function pointInItem(p: { x: number; y: number }, item: Item): boolean {
    const bb = itemBBox(item);
    const aspect = project.width / Math.max(1, project.height);
    const dx = (p.x - bb.cx) * aspect;
    const dy = p.y - bb.cy;
    const a = ((item.rotation ?? 0) * Math.PI) / 180;
    const lx = dx * Math.cos(a) + dy * Math.sin(a);
    const ly = -dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= bb.hw * aspect && Math.abs(ly) <= bb.hh;
  }

  // Seçim çerçevesi tutamaçları: boyutlandır + döndür
  const selDragRef = useRef<{
    mode: "resize" | "rotate"; handle: string; sceneId: string; itemId: string;
    startCX: number; startCY: number; startScale: number; startHW: number; startHH: number; startAng: number;
    startLX: number; startLY: number; startItemX: number; startItemY: number;
    snapLockXr?: { guide: number; factor: number } | null;
    snapLockYr?: { guide: number; factor: number } | null;
    prevEdgeX?: number; prevEdgeY?: number;
    groupSnapLockX?: { guide: number } | null;
    groupSnapLockY?: { guide: number } | null;
    startFrame?: { x: number; y: number; w: number; h: number } | null;
    group?: { sceneId: string; union: { x: number; y: number; w: number; h: number }; members: { itemId: string; frame: { x: number; y: number; w: number; h: number }; hasFrame: boolean; rot: number }[]; startPointerAng: number };
  } | null>(null);
  const selWinHandlersRef = useRef<{ move: (e: PointerEvent) => void; up: () => void } | null>(null);
  const selBoxRef = useRef<HTMLDivElement | null>(null);
  // Sürükleme sırasında seçim kutusunu DOM'dan anında mouse'a yapıştır (React render gecikmesi tutamacı geride bırakmasın)
  function memberFrameOf(item: Item) {
    return item.frame ? { ...item.frame } : (() => { const bb = itemBBox(item); return { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 }; })();
  }

  /** Çoklu seçimde tüm üyeleri kapsayan tek çerçeve (override patch'leri canlı uygulanır). */
  function groupUnionFrame(ids: string[], ov?: { patches: { itemId: string; patch: Record<string, unknown> }[] } | null, sceneId?: string) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (const id of ids) {
      const m = findItem(id);
      if (!m || (sceneId && m.scene.id !== sceneId)) continue;
      const fr0 = memberFrameOf(m.item);
      let fr = fr0;
      const mp = ov?.patches.find((pp) => pp.itemId === id)?.patch;
      if (mp?.frame) fr = mp.frame as { x: number; y: number; w: number; h: number };
      else if (mp && (typeof mp.x === "number" || typeof mp.y === "number")) {
        const ncx = typeof mp.x === "number" ? mp.x : fr0.x + fr0.w / 2;
        const ncy = typeof mp.y === "number" ? mp.y : fr0.y + fr0.h / 2;
        fr = { ...fr0, x: ncx - fr0.w / 2, y: ncy - fr0.h / 2 };
      }
      x0 = Math.min(x0, fr.x); y0 = Math.min(y0, fr.y);
      x1 = Math.max(x1, fr.x + fr.w); y1 = Math.max(y1, fr.y + fr.h);
      n++;
    }
    return n ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  function syncSelBoxDom(f?: { x: number; y: number; w: number; h: number }) {
    const el = selBoxRef.current;
    const canvas = canvasRef.current;
    const wrap = previewWrapRef.current;
    if (!el || !canvas || !wrap) return;
    let fr = f;
    if (selectedIds.length > 1) {
      fr = f ?? groupUnionFrame(selectedIds, dragOverrideRef.current, selectedInfo?.scene.id) ?? undefined;
      if (!fr) return;
    } else if (!fr) {
      if (!selected) return;
      const bb = itemBBox(selected);
      fr = { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 };
    }
    const crect = canvas.getBoundingClientRect();
    const wrect = wrap.getBoundingClientRect();
    el.style.left = `${crect.left - wrect.left + wrap.scrollLeft + fr.x * crect.width}px`;
    el.style.top = `${crect.top - wrect.top + wrap.scrollTop + fr.y * crect.height}px`;
    el.style.width = `${fr.w * crect.width}px`;
    el.style.height = `${fr.h * crect.height}px`;
  }

  function onSelHandleDown(e: React.PointerEvent<HTMLElement>, handle: string) {
    e.stopPropagation();
    if (!selectedInfo) return;
    const bb = itemBBox(selectedInfo.item);
    // Frame'siz öğede önce mevcut kutuyu frame'e çevir (aspect lock her öğede aynı çalışsın)
    let createdFrame: { x: number; y: number; w: number; h: number } | null = null;
    if (handle !== "rot" && !selectedInfo.item.frame && selectedInfo.item.type !== "background") {
      const b = itemBoxPx(selectedInfo.item, project.width, project.height);
      const fr = clampFrameToCanvas({ x: b.x / project.width, y: b.y / project.height, w: b.w / project.width, h: b.h / project.height });
      createdFrame = fr;
      patchItem(selectedInfo.scene.id, selectedInfo.item.id, { frame: fr });
    }
    const startFrame = selectedInfo.item.frame ? { ...selectedInfo.item.frame } : createdFrame;
    // Tutma noktasının yerel koordinatları (delta hesabı — ilk harekette sıçrama olmasın)
    let startLX = 0;
    let startLY = 0;
    const canvas = canvasRef.current;
    if (canvas && handle !== "rot") {
      const rect = canvas.getBoundingClientRect();
      const aspect = project.width / Math.max(1, project.height);
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      // Referans nokta: mouse'un tam konumu değil, TUTAMACIN MERKEZİ (tutamaç mouse'un altında kalır, kayma yok)
      const hfX = handle.includes("e") ? bb.cx + bb.hw : handle.includes("w") ? bb.cx - bb.hw : px;
      const hfY = handle.includes("s") ? bb.cy + bb.hh : handle.includes("n") ? bb.cy - bb.hh : py;
      const dx = (hfX - bb.cx) * aspect;
      const dy = hfY - bb.cy;
      const a = (((selectedInfo.item.rotation ?? 0) * Math.PI) / 180);
      startLX = dx * Math.cos(a) + dy * Math.sin(a);
      startLY = -dx * Math.sin(a) + dy * Math.cos(a);
    }
    // Çoklu seçim: grup çerçevesi üzerinden ölçekle/döndür (tasarım programlarındaki gibi tek dikdörtgen)
    let groupInfo: { sceneId: string; union: { x: number; y: number; w: number; h: number }; members: { itemId: string; frame: { x: number; y: number; w: number; h: number }; hasFrame: boolean; rot: number }[]; startPointerAng: number } | undefined;
    if (selectedIds.length > 1) {
      const members: { itemId: string; frame: { x: number; y: number; w: number; h: number }; hasFrame: boolean; rot: number }[] = [];
      for (const gid of selectedIds) {
        const mm = findItem(gid);
        if (!mm || mm.scene.id !== selectedInfo.scene.id) continue;
        const fr2 = gid === selectedInfo.item.id && createdFrame ? { ...createdFrame } : memberFrameOf(mm.item);
        members.push({ itemId: gid, frame: fr2, hasFrame: !!mm.item.frame || !!createdFrame, rot: mm.item.rotation ?? 0 });
      }
      if (members.length > 1) {
        const ux0 = Math.min(...members.map((m) => m.frame.x)), uy0 = Math.min(...members.map((m) => m.frame.y));
        const ux1 = Math.max(...members.map((m) => m.frame.x + m.frame.w)), uy1 = Math.max(...members.map((m) => m.frame.y + m.frame.h));
        const union = { x: ux0, y: uy0, w: ux1 - ux0, h: uy1 - uy0 };
        let spa = 0;
        if (canvas) {
          const r2 = canvas.getBoundingClientRect();
          spa = Math.atan2(e.clientY - (r2.top + (union.y + union.h / 2) * r2.height), e.clientX - (r2.left + (union.x + union.w / 2) * r2.width));
        }
        groupInfo = { sceneId: selectedInfo.scene.id, union, members, startPointerAng: spa };
      }
    }
    selDragRef.current = {
      mode: handle === "rot" ? "rotate" : "resize",
      handle,
      sceneId: selectedInfo.scene.id,
      itemId: selectedInfo.item.id,
      group: groupInfo,
      startCX: bb.cx,
      startCY: bb.cy,
      startScale: selectedInfo.item.scale,
      startHW: bb.hw,
      startHH: bb.hh,
      startAng: selectedInfo.item.rotation ?? 0,
      startLX,
      startLY,
      startItemX: selectedInfo.item.x,
      startItemY: selectedInfo.item.y,
      startFrame,
    };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
    // Pencere seviyesinde de izle: tutamaç hızlı harekette mouse'u kaçırmasın (capture kaybına dayanıklı)
    const mv = (ev: PointerEvent) => { if (selDragRef.current) onSelHandleMove(ev as unknown as React.PointerEvent<HTMLElement>); };
    const up = () => { onSelHandleUp(); };
    selWinHandlersRef.current = { move: mv, up };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  }

  function onSelHandleMove(e: React.PointerEvent<HTMLElement>) {
    const d = selDragRef.current;
    const canvas = canvasRef.current;
    if (!d || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (d.mode === "rotate") {
      if (d.group) {
        // Grup döndürme: üyeler grup merkezine göre yörüngelenir + kendi dönüşleri delta kadar artar
        const g = d.group;
        const ucx = g.union.x + g.union.w / 2, ucy = g.union.y + g.union.h / 2;
        const cxS2 = rect.left + ucx * rect.width, cyS2 = rect.top + ucy * rect.height;
        const curAng = Math.atan2(e.clientY - cyS2, e.clientX - cxS2);
        let delta = ((curAng - g.startPointerAng) * 180 / Math.PI + 540) % 360 - 180;
        const prot0 = g.members.find((m) => m.itemId === d.itemId)?.rot ?? 0;
        const snapR = Math.round((prot0 + delta) / 90) * 90;
        if (Math.abs(prot0 + delta - snapR) <= 5) delta += snapR - (prot0 + delta);
        const a3 = (delta * Math.PI) / 180, cos3 = Math.cos(a3), sin3 = Math.sin(a3);
        const asp3 = project.width / Math.max(1, project.height);
        const patches = g.members.map((m) => {
          const mcx = m.frame.x + m.frame.w / 2, mcy = m.frame.y + m.frame.h / 2;
          const dx3 = (mcx - ucx) * asp3, dy3 = mcy - ucy;
          const ncx = ucx + (dx3 * cos3 - dy3 * sin3) / asp3, ncy = ucy + (dx3 * sin3 + dy3 * cos3);
          const patch: Record<string, unknown> = { x: ncx, y: ncy, rotation: Math.round(m.rot + delta) };
          if (m.hasFrame) patch.frame = clampFrameToCanvas({ ...m.frame, x: ncx - m.frame.w / 2, y: ncy - m.frame.h / 2 });
          return { itemId: m.itemId, patch };
        });
        dragOverrideRef.current = { sceneId: g.sceneId, itemId: d.itemId, patches, syncFrame: groupUnionFrame(selectedIds, { patches }, g.sceneId) ?? undefined };
        const wrapRect2 = previewWrapRef.current?.getBoundingClientRect();
        if (wrapRect2) setRotHud({ x: e.clientX - wrapRect2.left, y: e.clientY - wrapRect2.top, deg: ((Math.round(prot0 + delta) % 360) + 360) % 360, snapped: Math.abs(prot0 + delta - snapR) <= 5 });
        return;
      }
      const cxS = rect.left + d.startCX * rect.width;
      const cyS = rect.top + d.startCY * rect.height;
      const ang = (Math.atan2(e.clientY - cyS, e.clientX - cxS) * 180) / Math.PI + 90;
      let norm = ((ang + 180) % 360 + 360) % 360 - 180;
      // 0/90/180/270'e her zaman snap (5°)
      let snapped = false;
      for (const target of [0, 90, -90, 180]) {
        if (Math.abs(norm - target) <= 5) { norm = target; snapped = true; break; }
      }
      dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches: [{ itemId: d.itemId, patch: { rotation: Math.round(norm) } }] };
      if (selBoxRef.current) selBoxRef.current.style.transform = `rotate(${Math.round(norm)}deg)`;
      const wrapRect = previewWrapRef.current?.getBoundingClientRect();
      if (wrapRect) {
        const deg = ((Math.round(norm) % 360) + 360) % 360;
        setRotHud({ x: e.clientX - wrapRect.left, y: e.clientY - wrapRect.top, deg, snapped });
      }
      return;
    }
    const p = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    if (d.group) {
      // Grup ölçekleme: grup çerçevesi karşı köşe/kenara (Alt: merkeze) göre büyür, üyeler orantılı taşınır/boyutlanır
      const g = d.group;
      const u0 = g.union;
      const hasX2 = d.handle.includes("e") || d.handle.includes("w");
      const hasY2 = d.handle.includes("n") || d.handle.includes("s");
      const ax = e.altKey ? u0.x + u0.w / 2 : d.handle.includes("e") ? u0.x : d.handle.includes("w") ? u0.x + u0.w : u0.x + u0.w / 2;
      const ay = e.altKey ? u0.y + u0.h / 2 : d.handle.includes("s") ? u0.y : d.handle.includes("n") ? u0.y + u0.h : u0.y + u0.h / 2;
      const hx0 = d.handle.includes("e") ? u0.x + u0.w : d.handle.includes("w") ? u0.x : ax;
      const hy0 = d.handle.includes("s") ? u0.y + u0.h : d.handle.includes("n") ? u0.y : ay;
      let fxg = 1, fyg = 1;
      if (hasX2 && hx0 !== ax) fxg = Math.max(0.02, (p.x - ax) / (hx0 - ax));
      if (hasY2 && hy0 !== ay) fyg = Math.max(0.02, (p.y - ay) / (hy0 - ay));
      if (selected?.aspectLock) {
        const f2 = hasX2 && hasY2 ? (Math.abs(fxg - 1) >= Math.abs(fyg - 1) ? fxg : fyg) : hasX2 ? fxg : fyg;
        fxg = f2; fyg = f2;
      }
      let nw2 = Math.max(0.02, u0.w * fxg), nh2 = Math.max(0.02, u0.h * fyg);
      let nux = e.altKey ? ax - nw2 / 2 : d.handle.includes("w") ? u0.x + u0.w - nw2 : u0.x;
      let nuy = e.altKey ? ay - nh2 / 2 : d.handle.includes("n") ? u0.y + u0.h - nh2 : u0.y;
      // Grup çerçevesi kenar snap'i: süpürmeli yakalama + yapışkan kilit (giriş segment/3px, bırakma 5px)
      if (snapEnabled) {
        const memberSet2 = new Set(g.members.map((m) => m.itemId));
        const { xs: xs2, ys: ys2 } = snapLinesFor(d.itemId, memberSet2);
        const gv2: number[] = [], gh2: number[] = [];
        const edgeNowX = d.handle.includes("e") ? nux + nw2 : nux;
        const edgeNowY = d.handle.includes("s") ? nuy + nh2 : nuy;
        const factorForGuideX = (guide: number) => {
          const newW = e.altKey ? 2 * Math.abs(guide - ax) : d.handle.includes("e") ? guide - u0.x : (u0.x + u0.w) - guide;
          return newW > 0.001 ? newW / u0.w : 1;
        };
        const factorForGuideY = (guide: number) => {
          const newH = e.altKey ? 2 * Math.abs(guide - ay) : d.handle.includes("s") ? guide - u0.y : (u0.y + u0.h) - guide;
          return newH > 0.001 ? newH / u0.h : 1;
        };
        // Eksen başına bağımsız kilit (köşede iki kenar da ayrı yapışır); giriş segment/3px, bırakma 5px
        let glockX = d.groupSnapLockX ?? null;
        let glockY = d.groupSnapLockY ?? null;
        if (glockX) {
          if (hasX2 && Math.abs(edgeNowX - glockX.guide) * rect.width <= 5) { fxg = factorForGuideX(glockX.guide); gv2.push(glockX.guide); }
          else glockX = null;
        }
        if (glockY) {
          if (hasY2 && Math.abs(edgeNowY - glockY.guide) * rect.height <= 5) { fyg = factorForGuideY(glockY.guide); gh2.push(glockY.guide); }
          else glockY = null;
        }
        if (!glockX && hasX2) {
          let bx: { guide: number; f: number; dist: number } | null = null;
          for (const g0 of xs2) {
            const f3 = factorForGuideX(g0); if (f3 <= 0) continue;
            const dist3 = segDist(edgeNowX, d.prevEdgeX, g0) * rect.width;
            if (dist3 < 3 && (!bx || dist3 < bx.dist || (Math.abs(dist3 - bx.dist) <= 0.01 && Math.abs(f3 - fxg) < Math.abs(bx.f - fxg)))) bx = { guide: g0, f: f3, dist: dist3 };
          }
          if (bx) { glockX = { guide: bx.guide }; fxg = bx.f; gv2.push(bx.guide); }
        }
        if (!glockY && hasY2) {
          let by: { guide: number; f: number; dist: number } | null = null;
          for (const g0 of ys2) {
            const f3 = factorForGuideY(g0); if (f3 <= 0) continue;
            const dist3 = segDist(edgeNowY, d.prevEdgeY, g0) * rect.height;
            if (dist3 < 3 && (!by || dist3 < by.dist || (Math.abs(dist3 - by.dist) <= 0.01 && Math.abs(f3 - fyg) < Math.abs(by.f - fyg)))) by = { guide: g0, f: f3, dist: dist3 };
          }
          if (by) { glockY = { guide: by.guide }; fyg = by.f; gh2.push(by.guide); }
        }
        if (selected?.aspectLock && (glockX || glockY)) {
          const f4 = glockX ? fxg : fyg;
          fxg = f4; fyg = f4;
        }
        d.prevEdgeX = edgeNowX;
        d.prevEdgeY = edgeNowY;
        d.groupSnapLockX = glockX;
        d.groupSnapLockY = glockY;
        setGuides(gv2, gh2);
        nw2 = Math.max(0.02, u0.w * fxg); nh2 = Math.max(0.02, u0.h * fyg);
        nux = e.altKey ? ax - nw2 / 2 : d.handle.includes("w") ? u0.x + u0.w - nw2 : u0.x;
        nuy = e.altKey ? ay - nh2 / 2 : d.handle.includes("n") ? u0.y + u0.h - nh2 : u0.y;
      }
      const patches = g.members.map((m) => {
        const cf = clampFrameToCanvas({ x: nux + (m.frame.x - u0.x) * fxg, y: nuy + (m.frame.y - u0.y) * fyg, w: m.frame.w * fxg, h: m.frame.h * fyg });
        return { itemId: m.itemId, patch: { frame: cf, x: cf.x + cf.w / 2, y: cf.y + cf.h / 2, scale: Math.max(0.05, cf.w) } as Record<string, unknown> };
      });
      dragOverrideRef.current = { sceneId: g.sceneId, itemId: d.itemId, patches, syncFrame: { x: nux, y: nuy, w: nw2, h: nh2 } };
      syncSelBoxDom({ x: nux, y: nuy, w: nw2, h: nh2 });
      return;
    }
    const aspect = project.width / Math.max(1, project.height);
    const dx = (p.x - d.startCX) * aspect;
    const dy = p.y - d.startCY;
    const a = (d.startAng * Math.PI) / 180;
    const lx = dx * Math.cos(a) + dy * Math.sin(a);
    const ly = -dx * Math.sin(a) + dy * Math.cos(a);
    // Delta yöntemi: tutma noktası kenardan birkaç px içteyse bile sıçrama olmaz
    const hasX = d.handle.includes("e") || d.handle.includes("w");
    const hasY = d.handle.includes("n") || d.handle.includes("s");
    let newHW = Math.abs(lx) / aspect;
    let newHH = Math.abs(ly);
    // Karşı kenar sabitken yarım genişlik mouse deltasının yarısı büyür (aksi halde çerçeve 2 kat hızla kaçar);
    // Alt basılıysa merkez sabit, tam delta uygulanır
    const halfDiv = e.altKey ? 1 : 2;
    if (hasX) {
      const sign = d.handle.includes("e") ? 1 : -1;
      newHW = Math.max(0.001, d.startHW + (sign * (lx - d.startLX)) / aspect / halfDiv);
    }
    if (hasY) {
      const sign = d.handle.includes("s") ? 1 : -1;
      newHH = Math.max(0.001, d.startHH + sign * (ly - d.startLY) / halfDiv);
    }
    const fx = d.startHW > 0 ? newHW / d.startHW : 1;
    const fy = d.startHH > 0 ? newHH / d.startHH : 1;
    let factor = 1;
    if (d.handle === "n" || d.handle === "s") factor = fy;
    else if (d.handle === "e" || d.handle === "w") factor = fx;
    else {
      // Köşe: EKRANDA baskın eksenin faktörü (tutamaç mouse'un altında kalır;
      // radyal oran yatay sürüklemede geride, dikeyde önde bırakıp mouse'u kaçırıyordu)
      const sdx = Math.abs(lx - d.startLX) / Math.max(0.1, aspect);
      const sdy = Math.abs(ly - d.startLY);
      factor = sdx >= sdy ? fx : fy;
    }
    let fxFinal = fx;
    let fyFinal = fy;
    if (snapEnabled) {
      const handlesX = d.handle.includes("e") || d.handle.includes("w");
      const handlesY = d.handle.includes("n") || d.handle.includes("s");
      const { xs, ys } = snapLinesFor(d.itemId);
      const gv: number[] = [];
      const gh: number[] = [];
      let fxSnap = fx;
      let fySnap = fy;
      // Gerçek kenar konumu: karşı kenar ÇAPALI (Alt: merkez çapalı) + dönüş hesaba katılır.
      // (Eski merkez-çapalı formül hayalet konumla karşılaştırıp snap'i sistematik kaçırıyordu.)
      const altC = e.altKey;
      const caR = Math.cos(a), saR = Math.sin(a);
      const signX = d.handle.includes("e") ? 1 : d.handle.includes("w") ? -1 : 0;
      const signY = d.handle.includes("s") ? 1 : d.handle.includes("n") ? -1 : 0;
      const ncxNow = altC || !signX ? d.startCX : signX === 1 ? d.startCX - d.startHW + d.startHW * fx : d.startCX + d.startHW - d.startHW * fx;
      const ncyNow = altC || !signY ? d.startCY : signY === 1 ? d.startCY - d.startHH + d.startHH * fy : d.startCY + d.startHH - d.startHH * fy;
      const exNow = signX * d.startHW * fx;
      const eyNow = signY * d.startHH * fy;
      const edgeNowX = ncxNow + exNow * caR - (eyNow * saR) / aspect;
      const edgeNowY = ncyNow + exNow * aspect * saR + eyNow * caR;
      const dEdgeX = signX * d.startHW * (caR + (altC ? 0 : 1));
      const dEdgeY = signY * d.startHH * (caR + (altC ? 0 : 1));
      const factorForGuideX = (g: number) => Math.abs(dEdgeX) < 1e-6 ? -1 : fx + (g - edgeNowX) / dEdgeX;
      const factorForGuideY = (g: number) => Math.abs(dEdgeY) < 1e-6 ? -1 : fy + (g - edgeNowY) / dEdgeY;
      // Eksen başına bağımsız kilit: köşede iki eksen de ayrı ayrı yapışabilir. Giriş: segment/3px, bırakma: 5px
      let lockX = d.snapLockXr ?? null;
      let lockY = d.snapLockYr ?? null;
      if (lockX) {
        if (handlesX && Math.abs(edgeNowX - lockX.guide) * rect.width <= 5) { fxSnap = lockX.factor; gv.push(lockX.guide); }
        else lockX = null;
      }
      if (lockY) {
        if (handlesY && Math.abs(edgeNowY - lockY.guide) * rect.height <= 5) { fySnap = lockY.factor; gh.push(lockY.guide); }
        else lockY = null;
      }
      if (!lockX && handlesX && d.startHW > 0) {
        let bestX: { guide: number; factor: number; dist: number } | null = null;
        for (const g of xs) {
          const f = factorForGuideX(g);
          if (f <= 0) continue;
          const distPx = segDist(edgeNowX, d.prevEdgeX, g) * rect.width;
          if (distPx < 3 && (!bestX || distPx < bestX.dist || (Math.abs(distPx - bestX.dist) <= 0.01 && Math.abs(f - fx) < Math.abs(bestX.factor - fx)))) bestX = { guide: g, factor: f, dist: distPx };
        }
        if (bestX) { lockX = { guide: bestX.guide, factor: bestX.factor }; fxSnap = bestX.factor; gv.push(bestX.guide); }
      }
      if (!lockY && handlesY && d.startHH > 0) {
        let bestY: { guide: number; factor: number; dist: number } | null = null;
        for (const g of ys) {
          const f = factorForGuideY(g);
          if (f <= 0) continue;
          const distPx = segDist(edgeNowY, d.prevEdgeY, g) * rect.height;
          if (distPx < 3 && (!bestY || distPx < bestY.dist || (Math.abs(distPx - bestY.dist) <= 0.01 && Math.abs(f - fy) < Math.abs(bestY.factor - fy)))) bestY = { guide: g, factor: f, dist: distPx };
        }
        if (bestY) { lockY = { guide: bestY.guide, factor: bestY.factor }; fySnap = bestY.factor; gh.push(bestY.guide); }
      }
      d.prevEdgeX = edgeNowX;
      d.prevEdgeY = edgeNowY;
      d.snapLockXr = lockX;
      d.snapLockYr = lockY;
      // Tekil ölçek faktörü (framesiz öğe/scale yolu): kenar tutamacında o eksen, köşede baskın eksen
      if (handlesX && handlesY) {
        const sdxR = Math.abs(lx - d.startLX) / Math.max(0.1, aspect);
        const sdyR = Math.abs(ly - d.startLY);
        factor = sdxR >= sdyR ? fxSnap : fySnap;
      } else if (handlesX) factor = fxSnap;
      else if (handlesY) factor = fySnap;
      fxFinal = fxSnap;
      fyFinal = fySnap;
      setGuides(gv, gh);
    }
    // Medya öğesi: transform ÇERÇEVE boyutu bağımsız değişir, içerik Fit moduna göre yerleşir.
    // (Karşı köşe/kenar sabit; Alt basılıysa merkezden orantılı.)
    const itMedia = findItem(d.itemId)?.item;
    const isMediaItem = itMedia?.type === "image" || itMedia?.type === "video";
    if (isMediaItem && itMedia && !e.altKey) {
      const hasX = d.handle.includes("e") || d.handle.includes("w");
      const hasY = d.handle.includes("n") || d.handle.includes("s");
      let nHW = hasX ? Math.max(0.01, d.startHW * fxFinal) : d.startHW;
      let nHH = hasY ? Math.max(0.01, d.startHH * fyFinal) : d.startHH;
      if (itMedia.aspectLock) {
        // Aspect lock: her eksen sürüklemesi iki boyutu da orantılı ölçekler (karşı kenar sabit)
        const fLock = hasX && hasY
          ? (Math.abs(fxFinal - 1) >= Math.abs(fyFinal - 1) ? fxFinal : fyFinal)
          : hasX ? fxFinal : fyFinal;
        nHW = Math.max(0.01, d.startHW * fLock);
        nHH = Math.max(0.01, d.startHH * fLock);
      }
      let ncx = d.startCX;
      let ncy = d.startCY;
      if (d.handle.includes("e")) ncx = d.startCX - d.startHW + nHW;
      else if (d.handle.includes("w")) ncx = d.startCX + d.startHW - nHW;
      if (d.handle.includes("s")) ncy = d.startCY - d.startHH + nHH;
      else if (d.handle.includes("n")) ncy = d.startCY + d.startHH - nHH;
      const patch: Record<string, unknown> = {
        x: clampNum(d.startItemX + (ncx - d.startCX), -0.6, 1.6),
        y: clampNum(d.startItemY + (ncy - d.startCY), -0.6, 1.6),
      };
      if (hasX) patch.frameW = clampNum(nHW * 2, 0.02, 3);
      if (hasY) patch.frameH = clampNum(nHH * 2, 0.02, 3);
      {
        const fw2 = (patch.frameW as number) ?? itMedia.frame?.w ?? (Math.min(project.width, project.height) * itMedia.scale) / project.width;
        const fh2 = (patch.frameH as number) ?? itMedia.frame?.h ?? (Math.min(project.width, project.height) * itMedia.scale) / project.height;
        patch.x = clampNum(patch.x as number, -1, 2);
        patch.y = clampNum(patch.y as number, -1, 2);
        if (itMedia.frame) {
          patch.frame = clampFrameToCanvas({ x: (patch.x as number) - fw2 / 2, y: (patch.y as number) - fh2 / 2, w: fw2, h: fh2 });
        }
      }
      syncSelBoxDom(patch.frame as { x: number; y: number; w: number; h: number } | undefined);
      dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches: [{ itemId: d.itemId, patch }] };
      return;
    }
    const newScale = clampNum(d.startScale * factor, 0.1, 3);
    if (e.altKey) {
      // Alt basılı: merkezden ölçekle (aksi belirtilen durum)
      const itAlt = findItem(d.itemId)?.item;
      if ((itAlt?.type === "image" || itAlt?.type === "video") && (itAlt.frameW != null || itAlt.frameH != null)) {
        const effA = d.startScale > 0 ? newScale / d.startScale : 1;
        const pA: Record<string, unknown> = {};
        if (itAlt.frameW != null) pA.frameW = clampNum(itAlt.frameW * effA, 0.02, 3);
        if (itAlt.frameH != null) pA.frameH = clampNum(itAlt.frameH * effA, 0.02, 3);
        dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches: [{ itemId: d.itemId, patch: pA }] };
      } else {
        const altPatch: Record<string, unknown> = { scale: newScale };
        if (itAlt?.frame) {
          const effA2 = d.startScale > 0 ? newScale / d.startScale : 1;
          const baseF = d.startFrame ?? itAlt.frame;
          const nf = { ...baseF };
          nf.w = clampNum(baseF.w * effA2, 0.02, 3);
          nf.h = clampNum(baseF.h * effA2, 0.02, 3);
          nf.x = baseF.x + baseF.w / 2 - nf.w / 2;
          nf.y = baseF.y + baseF.h / 2 - nf.h / 2;
          altPatch.frame = clampFrameToCanvas(nf);
          syncSelBoxDom(altPatch.frame as { x: number; y: number; w: number; h: number });
        }
        dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches: [{ itemId: d.itemId, patch: altPatch }] };
      }
    } else {
      // Varsayılan: karşı köşe/kenar SABİT kalır, obje transformun içinden büyür.
      // Tutamaç tarafındaki kenar hareket eder, merkez buna göre kayar.
      const eff = d.startScale > 0 ? newScale / d.startScale : 1;
      const newHW = d.startHW * eff;
      const newHH = d.startHH * eff;
      let ncx = d.startCX;
      let ncy = d.startCY;
      if (d.handle.includes("e")) ncx = d.startCX - d.startHW + newHW;
      else if (d.handle.includes("w")) ncx = d.startCX + d.startHW - newHW;
      if (d.handle.includes("s")) ncy = d.startCY - d.startHH + newHH;
      else if (d.handle.includes("n")) ncy = d.startCY + d.startHH - newHH;
      const it = findItem(d.itemId)?.item;
      const barsAnchor = it?.type === "spectrum" &&
        !["circular", "radialwave", "orb", "sphere", "particles", "ring", "mirror", "waveform"].includes(it.style);
      const yAdj = barsAnchor ? newHH - d.startHH : 0;
      const resizePatch: Record<string, unknown> = {
        scale: newScale,
        x: clampNum(d.startItemX + (ncx - d.startCX), -0.6, 1.6),
        y: clampNum(d.startItemY + (ncy - d.startCY) + yAdj, -0.6, 1.6),
      };
      if (it?.frame) {
        // Frame hesabı BAŞLANGIÇ frame'inden (güncel frame'i tekrar çarpmak bileşik büyümeye yol açıyordu)
        const baseF = d.startFrame ?? it.frame;
        const nf = { ...baseF };
        if (it.aspectLock) {
          const cxF = baseF.x + baseF.w / 2, cyF = baseF.y + baseF.h / 2;
          nf.w = clampNum(baseF.w * eff, 0.02, 3);
          nf.h = clampNum(baseF.h * eff, 0.02, 3);
          nf.x = cxF - nf.w / 2;
          nf.y = cyF - nf.h / 2;
          if (d.handle.includes("e")) nf.x = baseF.x;
          else if (d.handle.includes("w")) nf.x = baseF.x + baseF.w - nf.w;
          if (d.handle.includes("s")) nf.y = baseF.y;
          else if (d.handle.includes("n")) nf.y = baseF.y + baseF.h - nf.h;
        } else {
          if (d.handle.includes("e")) nf.w = clampNum(baseF.w * fxFinal, 0.02, 3);
          else if (d.handle.includes("w")) { nf.w = clampNum(baseF.w * fxFinal, 0.02, 3); nf.x = baseF.x + baseF.w - nf.w; }
          if (d.handle.includes("s")) nf.h = clampNum(baseF.h * fyFinal, 0.02, 3);
          else if (d.handle.includes("n")) { nf.h = clampNum(baseF.h * fyFinal, 0.02, 3); nf.y = baseF.y + baseF.h - nf.h; }
          if (!d.handle.includes("e") && !d.handle.includes("w") && !d.handle.includes("n") && !d.handle.includes("s")) { nf.w = clampNum(nf.w * eff, 0.02, 3); nf.h = clampNum(nf.h * eff, 0.02, 3); }
        }
        resizePatch.frame = clampFrameToCanvas(nf);
        syncSelBoxDom(resizePatch.frame as { x: number; y: number; w: number; h: number });
      }
      // Frame'siz öğede de merkez canvas dışına taşabilir (patch.x/y zaten -0.6..1.6 sınırlı)
      dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches: [{ itemId: d.itemId, patch: resizePatch }] };
    }
  }

  // Çift tık referans snap'i: tutamaç noktası canvas kenarına/köşesine/merkezine yapışır
  function onSelHandleDoubleClick(e: React.MouseEvent, handle: string) {
    e.stopPropagation();
    const it = selected;
    if (!it || it.type === "background" || !selectedInfo) return;
    // Çoklu seçim: grup çerçevesinin tıklanan noktası canvas kenarına/merkezine taşınır (tüm üyeler birlikte)
    if (selectedIds.length > 1) {
      const u = groupUnionFrame(selectedIds, null, selectedInfo.scene.id);
      if (!u) return;
      let dx2 = 0, dy2 = 0;
      if (handle === "center") { dx2 = 0.5 - (u.x + u.w / 2); dy2 = 0.5 - (u.y + u.h / 2); }
      else {
        if (handle.includes("w")) dx2 = 0 - u.x;
        else if (handle.includes("e")) dx2 = 1 - (u.x + u.w);
        if (handle.includes("n")) dy2 = 0 - u.y;
        else if (handle.includes("s")) dy2 = 1 - (u.y + u.h);
      }
      if (!dx2 && !dy2) return;
      for (const gid of selectedIds) {
        const f2 = findItem(gid);
        if (!f2 || f2.scene.id !== selectedInfo.scene.id) continue;
        const mf = memberFrameOf(f2.item);
        const nf2 = clampFrameToCanvas({ ...mf, x: mf.x + dx2, y: mf.y + dy2 });
        patchItem(f2.scene.id, gid, { frame: nf2, x: mf.x + mf.w / 2 + dx2, y: mf.y + mf.h / 2 + dy2 } as Partial<Item>);
      }
      return;
    }
    const fr = it.frame ?? (() => { const bb = itemBBox(it); return { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 }; })();
    const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2, hw = fr.w / 2, hh = fr.h / 2;
    const off: Record<string, [number, number]> = {
      nw: [-hw, -hh], n: [0, -hh], ne: [hw, -hh], e: [hw, 0],
      se: [hw, hh], s: [0, hh], sw: [-hw, hh], w: [-hw, 0], center: [0, 0],
    };
    const o = off[handle];
    if (!o) return;
    // Aspect KAPALI: çift tıklanan kenar/köşe canvas kenarına UZATILIR (karşı çapa sabit);
    // Aspect AÇIK (veya merkez/dönük): tüm çerçeve taşınır, ölçü korunur
    if (!it.aspectLock && handle !== "center" && !it.rotation) {
      const nf = { ...fr };
      if (handle.includes("w")) { nf.w = fr.x + fr.w; nf.x = 0; }
      if (handle.includes("e")) { nf.w = 1 - fr.x; }
      if (handle.includes("n")) { nf.h = fr.y + fr.h; nf.y = 0; }
      if (handle.includes("s")) { nf.h = 1 - fr.y; }
      const cf = clampFrameToCanvas(nf);
      patchItem(selectedInfo.scene.id, it.id, { frame: cf, x: cf.x + cf.w / 2, y: cf.y + cf.h / 2 } as Partial<Item>);
      return;
    }
    const ang = (((it.rotation ?? 0) * Math.PI) / 180);
    const W = project.width, H = project.height;
    const px = o[0] * W, py = o[1] * H;
    const rx = px * Math.cos(ang) - py * Math.sin(ang);
    const ry = px * Math.sin(ang) + py * Math.cos(ang);
    const ptx = cx + rx / W, pty = cy + ry / H;
    let dx = 0, dy = 0;
    if (handle === "center") { dx = 0.5 - cx; dy = 0.5 - cy; }
    else {
      if (handle.includes("w")) dx = 0 - ptx;
      else if (handle.includes("e")) dx = 1 - ptx;
      if (handle.includes("n")) dy = 0 - pty;
      else if (handle.includes("s")) dy = 1 - pty;
    }
    if (!dx && !dy) return;
    patchItem(selectedInfo.scene.id, it.id, {
      frame: clampFrameToCanvas({ ...fr, x: fr.x + dx, y: fr.y + dy }),
      x: cx + dx, y: cy + dy,
    } as Partial<Item>);
  }

  function commitDragOverride() {
    const ov = dragOverrideRef.current;
    if (!ov) return;
    dragOverrideRef.current = null;
    for (const pp of ov.patches) patchItem(ov.sceneId, pp.itemId, pp.patch as Partial<Item>);
  }

  function onSelHandleUp() {
    commitDragOverride();
    selDragRef.current = null;
    setSnapGuides({ v: [], h: [] });
    setRotHud(null);
    const h = selWinHandlersRef.current;
    if (h) {
      window.removeEventListener("pointermove", h.move);
      window.removeEventListener("pointerup", h.up);
      selWinHandlersRef.current = null;
    }
  }

  function onCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    // Canvas hareketi (pan) yalnızca ALT basılıyken — Alt olmadan mouse canvas'ı kıpırdatmaz
    if (e.altKey && e.button === 0) {
      e.preventDefault();
      startPanDrag(e);
      if (canvasDragRef.current?.mode === "pan") canvasDragRef.current.panEnabled = true;
      return;
    }
    if (!canvasSelRef.current) return;
    setShowFxMenu(false);
    const p = canvasPos(e);
    const aspect = project.width / Math.max(1, project.height);
    // Yalnızca AKORDİYONDA AÇIK sahnenin katmanları seçilebilir/tarılabilir.
    // Kapalı sahnenin objeleri preview'da görünse de mouse ile oynatılamaz.
    const openScene = project.scenes.find((s) => s.id === expandedSceneId) ?? null;
    let target: { scene: Scene; item: Item } | null = null;
    if (openScene?.visible) {
      for (let ii = openScene.items.length - 1; ii >= 0; ii--) {
        const it = openScene.items[ii];
        if (!it.visible || it.type === "background") continue;
        if (pointInItem(p, it)) {
          target = { scene: openScene, item: it };
          break;
        }
        if (pointInItem(p, it)) {
          target = { scene: openScene, item: it };
          break;
        }
        const dx = (p.x - it.x) * aspect;
        const dy = p.y - it.y;
        if (Math.hypot(dx, dy) < 0.22) {
          target = { scene: openScene, item: it };
          break;
        }
      }
    }
    if (!target) {
      // Boş alan: ALT basılıysa canvas kayar; değilse canvas kıpırdamaz, tıklama seçimden çıkarır
      canvasDragRef.current = {
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        panStartX: previewWrapRef.current?.scrollLeft ?? 0,
        panStartY: previewWrapRef.current?.scrollTop ?? 0,
        emptyClick: true,
        panEnabled: e.altKey,
      };
      try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* yok say */ }
      return;
    }
    // Shift ile toplu seçim: öğeyi seçime ekle/çıkar. Gruptaki öğeye düz tıklama (sürüklemeden) seçimi tek objeye düşürür;
    // sürükleme ise grubu taşır (serbest bırakmada çözülmez)
    let groupIds = selectedIds;
    let dissolveId: string | undefined;
    if (e.shiftKey) {
      const was = selectedIds.includes(target.item.id);
      groupIds = was ? selectedIds.filter((x) => x !== target.item.id) : [...selectedIds, target.item.id];
      setSelectedIds(groupIds);
      setSelectedId(was ? (groupIds[groupIds.length - 1] ?? null) : target.item.id);
      setSelectedFx(null);
      setSelectedSceneFx(null);
      setStemSelected(false);
      if (was) return;
    } else if (selectedIds.includes(target.item.id) && selectedIds.length > 1) {
      setSelectedId(target.item.id);
      dissolveId = target.item.id;
    } else {
      selectItem(target.item.id);
      groupIds = [target.item.id];
    }
    // Tutma ofseti FRAME merkezine göre (item.x/y legacy alanı frame'den sapmış olabilir;
    // aksi halde snap/clamp yanlış uzayda çalışır ve kutu bir kenara ulaşamadan takılır)
    const gc = target.item.frame
      ? { x: target.item.frame.x + target.item.frame.w / 2, y: target.item.frame.y + target.item.frame.h / 2 }
      : { x: target.item.x, y: target.item.y };
    const startFrame = target.item.frame
      ? { ...target.item.frame }
      : (() => { const bb = itemBBox(target.item); return { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 }; })();
    const group = groupIds.length > 1 ? groupIds.map((gid) => {
      const m = findItem(gid);
      if (!m || m.scene.id !== target.scene.id) return null;
      const mf = m.item.frame ? { ...m.item.frame } : (() => { const bb = itemBBox(m.item); return { x: bb.cx - bb.hw, y: bb.cy - bb.hh, w: bb.hw * 2, h: bb.hh * 2 }; })();
      return { itemId: gid, startFrame: mf, startCx: mf.x + mf.w / 2, startCy: mf.y + mf.h / 2, hasFrame: !!m.item.frame, startX: m.item.x, startY: m.item.y };
    }).filter((g): g is NonNullable<typeof g> => !!g) : undefined;
    canvasDragRef.current = {
      mode: "item",
      sceneId: target.scene.id,
      itemId: target.item.id,
      offX: gc.x - p.x,
      offY: gc.y - p.y,
      startFrame,
      startCx: gc.x,
      startCy: gc.y,
      hasFrame: !!target.item.frame,
      dissolveOnClick: dissolveId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      group,
    };
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }

  /** Snap kılavuz çizgileri: kompozisyon kenar/merkez + diğer katmanların kenar/merkezleri. */
  function snapLinesFor(excludeId: string, alsoExclude?: Set<string>) {
    const xs = [0, 0.5, 1];
    const ys = [0, 0.5, 1];
    for (const s of project.scenes) {
      if (!s.visible) continue;
      for (const it of s.items) {
        if (it.id === excludeId || alsoExclude?.has(it.id) || !it.visible) continue;
        const bb = itemBBox(it);
        // Dönük objede ekrana yansıyan sınırlayıcı kutu kenarları (dönüşsüz hw/hh kılavuzları kaydırırdı)
        const ra2 = ((it.rotation ?? 0) * Math.PI) / 180;
        const aspL = project.width / Math.max(1, project.height);
        const hwS2 = bb.hw * Math.abs(Math.cos(ra2)) + (bb.hh * Math.abs(Math.sin(ra2))) / aspL;
        const hhS2 = bb.hw * aspL * Math.abs(Math.sin(ra2)) + bb.hh * Math.abs(Math.cos(ra2));
        xs.push(bb.cx - hwS2, bb.cx, bb.cx + hwS2);
        ys.push(bb.cy - hhS2, bb.cy, bb.cy + hhS2);
      }
    }
    return { xs, ys };
  }

  /** Süpürmeli snap: önceki konum → şimdiki konum segmenti kılavuzu içeriyorsa yakalar.
   *  Hızlı mouse hareketi 3px'lik bölgeyi üzerinden atlasa bile segment kılavuzu keser ve snap tutar. */
  function snapAxisSwept(
    value: number,
    prev: number | undefined,
    offsets: number[],
    lines: number[],
    thresh: number,
  ): { value: number; guide: number | null } {
    const lo = prev == null ? value : Math.min(prev, value);
    const hi = prev == null ? value : Math.max(prev, value);
    let best: number | null = null;
    let bestGuide: number | null = null;
    let bestDist = Infinity;
    let bestEndDist = Infinity;
    for (const g of lines) {
      for (const o of offsets) {
        const cand = g - o;
        const dist = cand < lo ? lo - cand : cand > hi ? cand - hi : 0;
        const endDist = Math.abs(cand - value);
        if (dist < thresh && (dist < bestDist || (dist === bestDist && endDist < bestEndDist))) {
          bestDist = dist;
          bestEndDist = endDist;
          best = cand;
          bestGuide = g;
        }
      }
    }
    return best === null ? { value, guide: null } : { value: best, guide: bestGuide };
  }

  /** Segmentin bir noktaya uzaklığı (0 = segment noktayı içeriyor). */
  function segDist(a: number, b: number | undefined, pt: number) {
    const lo = b == null ? a : Math.min(a, b);
    const hi = b == null ? a : Math.max(a, b);
    return pt < lo ? lo - pt : pt > hi ? pt - hi : 0;
  }

  function setGuides(v: number[], h: number[]) {
    setSnapGuides((prev) =>
      prev.v.length === v.length && prev.h.length === h.length &&
      prev.v.every((x, i) => x === v[i]) && prev.h.every((y, i) => y === h[i])
        ? prev
        : { v, h },
    );
  }

  function onCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = canvasDragRef.current;
    if (!d) return;
    if (d.mode === "pan") {
      if (d.panEnabled === false) return;
      const wrap = previewWrapRef.current;
      if (wrap) {
        wrap.scrollLeft = d.panStartX - (e.clientX - d.startX);
        wrap.scrollTop = d.panStartY - (e.clientY - d.startY);
      }
      return;
    }
    const p = canvasPos(e);
    let nx = p.x + d.offX;
    let ny = p.y + d.offY;
    const gv: number[] = [];
    const gh: number[] = [];
    if (snapEnabled) {
      const item = findItem(d.itemId)?.item;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (item && rect) {
        const bb = itemBBox(item);
        // Grup taşımada snap referansı birincil obje değil, GRUP çerçevesidir (kendi üyelerine snap yok)
        const memberSet = d.group ? new Set<string>([d.itemId, ...d.group.map((m) => m.itemId)]) : undefined;
        const { xs, ys } = snapLinesFor(d.itemId, memberSet);
        let rx = nx, ry = ny;
        // Dönük objede snap ofsetleri ekrana yansıyan kutuya göre (yoksa kenarlar ıskalar)
        const aspM = project.width / Math.max(1, project.height);
        const raM = ((item.rotation ?? 0) * Math.PI) / 180;
        const hwSM = bb.hw * Math.abs(Math.cos(raM)) + (bb.hh * Math.abs(Math.sin(raM))) / aspM;
        const hhSM = bb.hw * aspM * Math.abs(Math.sin(raM)) + bb.hh * Math.abs(Math.cos(raM));
        let offX: number[] = [-hwSM, 0, hwSM];
        let offY: number[] = [-hhSM, 0, hhSM];
        if (d.group && d.group.length) {
          const ux0 = Math.min(...d.group.map((m) => m.startFrame.x));
          const uy0 = Math.min(...d.group.map((m) => m.startFrame.y));
          const ux1 = Math.max(...d.group.map((m) => m.startFrame.x + m.startFrame.w));
          const uy1 = Math.max(...d.group.map((m) => m.startFrame.y + m.startFrame.h));
          rx = (ux0 + ux1) / 2 + (nx - (d.startCx ?? nx));
          ry = (uy0 + uy1) / 2 + (ny - (d.startCy ?? ny));
          offX = [-(ux1 - ux0) / 2, 0, (ux1 - ux0) / 2];
          offY = [-(uy1 - uy0) / 2, 0, (uy1 - uy0) / 2];
        }
        const rawRx = rx, rawRy = ry;
        // Yapışkan + SÜPÜRMELİ snap: giriş 3px (segment kılavuzu keserse de yakalar), bırakma 5px
        if (d.snapLockX) {
          if (Math.abs(rx - d.snapLockX.value) * rect.width <= 5) { nx += d.snapLockX.value - rx; gv.push(d.snapLockX.guide); }
          else d.snapLockX = null;
        }
        if (!d.snapLockX) {
          const sx = snapAxisSwept(rx, d.prevSnapX, offX, xs, 3 / rect.width);
          if (sx.guide !== null) { nx += sx.value - rx; gv.push(sx.guide); d.snapLockX = { guide: sx.guide, value: sx.value }; }
        }
        if (d.snapLockY) {
          if (Math.abs(ry - d.snapLockY.value) * rect.height <= 5) { ny += d.snapLockY.value - ry; gh.push(d.snapLockY.guide); }
          else d.snapLockY = null;
        }
        if (!d.snapLockY) {
          const sy = snapAxisSwept(ry, d.prevSnapY, offY, ys, 3 / rect.height);
          if (sy.guide !== null) { ny += sy.value - ry; gh.push(sy.guide); d.snapLockY = { guide: sy.guide, value: sy.value }; }
        }
        d.prevSnapX = rawRx;
        d.prevSnapY = rawRy;
      }
    }
    // Artboard: obje canvas dışına taşabilir (snap yalnız çeker, zorla içeride tutmaz);
    // merkez yalnızca makul aralıkta sınırlı (giriş animasyonu dışarıdan gelebilsin diye)
    nx = clampNum(nx, -1, 2);
    ny = clampNum(ny, -1, 2);
    setGuides(gv, gh);
    // Mutlak hesap (başlangıç frame'inden): state'e yazmadan override + DOM senkron ile anında takip
    const sf = d.startFrame;
    const syncFr = sf ? clampFrameToCanvas({ ...sf, x: sf.x + (nx - (d.startCx ?? nx)), y: sf.y + (ny - (d.startCy ?? ny)) }) : undefined;
    const movePatch: Record<string, unknown> = { x: nx, y: ny };
    if (d.hasFrame && syncFr) movePatch.frame = syncFr;
    const patches: { itemId: string; patch: Record<string, unknown> }[] = [{ itemId: d.itemId, patch: movePatch }];
    if (d.group) {
      const ddx = nx - (d.startCx ?? nx), ddy = ny - (d.startCy ?? ny);
      for (const m of d.group) {
        if (m.itemId === d.itemId) continue;
        if (m.hasFrame) {
          const mf = clampFrameToCanvas({ ...m.startFrame, x: m.startFrame.x + ddx, y: m.startFrame.y + ddy });
          patches.push({ itemId: m.itemId, patch: { x: m.startCx + ddx, y: m.startCy + ddy, frame: mf } });
        } else {
          patches.push({ itemId: m.itemId, patch: { x: m.startX + ddx, y: m.startY + ddy } });
        }
      }
    }
    const uSync = patches.length > 1 ? groupUnionFrame(patches.map((pp) => pp.itemId), { patches }, d.sceneId) ?? undefined : syncFr;
    dragOverrideRef.current = { sceneId: d.sceneId, itemId: d.itemId, patches, syncFrame: patches.length > 1 ? uSync : syncFr };
    syncSelBoxDom(uSync);
  }

  function onCanvasPointerUp(e?: React.PointerEvent<HTMLCanvasElement>) {
    const d = canvasDragRef.current;
    // Boş yere tıklama (sürüklemeden) → transform seçiminden çık (sahne seçimine dön)
    if (
      d?.mode === "pan" && d.emptyClick && e && e.type === "pointerup" &&
      Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5
    ) {
      if (selectedInfo) setSelectedSceneId(selectedInfo.scene.id);
      setSelectedId(null);
      setSelectedFx(null);
      setStemSelected(false);
      setShowFxMenu(false);
    }
    // Grup üyesine sürüklemeden tıklama → seçim tek objeye düşer
    if (
      d?.mode === "item" && d.dissolveOnClick && e && e.type === "pointerup" &&
      d.startClientX != null && Math.hypot(e.clientX - d.startClientX, e.clientY - (d.startClientY ?? e.clientY)) < 5
    ) {
      const did = d.dissolveOnClick;
      canvasDragRef.current = null;
      commitDragOverride();
      setSnapGuides({ v: [], h: [] });
      selectItem(did);
      return;
    }
    if (d?.mode === "item" && e && e.type === "pointerup" && d.startClientX != null && Math.hypot(e.clientX - d.startClientX, e.clientY - (d.startClientY ?? e.clientY)) < 5) {
      const hit = findItem(d.itemId);
      const hitIt = hit?.item as unknown as { type: string; autoPlay?: boolean; subscribed?: boolean; bellOn?: boolean; bellAt?: number; liked?: boolean; likedAt?: number } | undefined;
      if (hit && hitIt && !hitIt.autoPlay) {
        if (hitIt.type === "youtube" || hitIt.type === "subscribe") patchItem(hit.scene.id, hit.item.id, { subscribed: !hitIt.subscribed } as Partial<Item>);
        else if (hitIt.type === "bell") patchItem(hit.scene.id, hit.item.id, { bellOn: !hitIt.bellOn, bellAt: playheadNow() } as Partial<Item>);
        else if (hitIt.type === "like") patchItem(hit.scene.id, hit.item.id, { liked: !hitIt.liked, likedAt: playheadNow() } as Partial<Item>);
      }
    }
    canvasDragRef.current = null;
    commitDragOverride();
    setSnapGuides({ v: [], h: [] });
  }

  // ---------- Pointer tabanlı sürükleme (WebView2'de güvenilir) ----------
  function handleDropItem(fromSceneId: string, itemId: string, toSceneId: string, targetItemId: string | null) {
    setProject((p) => {
      const scenes = p.scenes.map((s) => ({ ...s, items: [...s.items] }));
      const fromScene = scenes.find((s) => s.id === fromSceneId);
      const toScene = scenes.find((s) => s.id === toSceneId);
      if (!fromScene || !toScene) return p;
      const fromIdx = fromScene.items.findIndex((i) => i.id === itemId);
      if (fromIdx < 0) return p;
      const [moved] = fromScene.items.splice(fromIdx, 1);
      if (!targetItemId) {
        toScene.items.push(moved);
      } else {
        const toIdx = toScene.items.findIndex((i) => i.id === targetItemId);
        toScene.items.splice(toIdx < 0 ? toScene.items.length : toIdx, 0, moved);
      }
      return { ...p, scenes };
    });
    setSelectedId(itemId);
    setSelectedSceneId(toSceneId);
    setExpandedSceneId(toSceneId);
  }

  function dropTargetAt(clientX: number, clientY: number) {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    if (!el) return null;
    const row = el.closest<HTMLElement>("[data-layer-row]");
    if (row) return { sceneId: row.dataset.sceneId ?? "", itemId: row.dataset.itemId ?? null };
    const block = el.closest<HTMLElement>("[data-scene-block]");
    if (block) return { sceneId: block.dataset.sceneBlock ?? "", itemId: null };
    return null;
  }

  function onLayerPointerDown(e: React.PointerEvent<HTMLDivElement>, sceneId: string, itemId: string) {
    if ((e.target as HTMLElement).closest("button")) return;
    layerDragRef.current = { itemId, sceneId, startX: e.clientX, startY: e.clientY, active: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }

  function onLayerPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = layerDragRef.current;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      d.active = true;
      setDraggingId(d.itemId);
    }
    const t = dropTargetAt(e.clientX, e.clientY);
    setDragOverKey(t ? `${t.sceneId}:${t.itemId ?? "end"}` : null);
    // Sürüklerken liste kenarlarında otomatik kaydır
    const cont = e.currentTarget.closest<HTMLElement>(".scene-layers");
    if (cont) {
      const r = cont.getBoundingClientRect();
      if (e.clientY < r.top + 28) cont.scrollTop -= 10;
      else if (e.clientY > r.bottom - 28) cont.scrollTop += 10;
    }
  }

  function onLayerPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = layerDragRef.current;
    layerDragRef.current = null;
    setDraggingId(null);
    setDragOverKey(null);
    if (!d?.active) return;
    const t = dropTargetAt(e.clientX, e.clientY);
    if (t && (t.sceneId !== d.sceneId || t.itemId !== d.itemId)) {
      handleDropItem(d.sceneId, d.itemId, t.sceneId, t.itemId);
    }
  }

  function onSceneHandlePointerDown(e: React.PointerEvent<HTMLElement>, sceneId: string) {
    sceneDragRef.current = { sceneId, startX: e.clientX, startY: e.clientY, active: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }

  function onSceneHandlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const d = sceneDragRef.current;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      d.active = true;
      setDraggingSceneId(d.sceneId);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const block = el?.closest<HTMLElement>("[data-scene-block]");
    setDragOverKey(block ? `${block.dataset.sceneBlock}:end` : null);
  }

  function onSceneHandlePointerUp(e: React.PointerEvent<HTMLElement>) {
    const d = sceneDragRef.current;
    sceneDragRef.current = null;
    setDraggingSceneId(null);
    setDragOverKey(null);
    if (!d?.active) return;
    sceneDragEndedAt.current = Date.now();
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const block = el?.closest<HTMLElement>("[data-scene-block]");
    const targetId = block?.dataset.sceneBlock;
    if (targetId && targetId !== d.sceneId) {
      const r = block!.getBoundingClientRect();
      moveSceneTo(d.sceneId, targetId, e.clientY < r.top + r.height / 2);
    }
  }

  // ---------- Ses ----------
  function syncTracksState() {
    setTracks([...tracksRef.current.values()].map((t) => ({ id: t.id, name: t.name, path: t.path, start: t.start, gain: t.gain, muted: t.muted, duration: t.duration })));
  }
  function registerTrack(engine: AudioEngine, name: string, path: string | null, dur: number, start: number): string {
    const id = uid();
    tracksRef.current.set(id, { id, engine, name, path, start, gain: 1, muted: false, duration: dur });
    syncTracksState();
    setSelectedTrackId(id);
    return id;
  }
  function updateTrack(id: string, patch: Partial<{ start: number; gain: number; muted: boolean }>) {
    const t = tracksRef.current.get(id);
    if (!t) return;
    Object.assign(t, patch);
    t.engine.setGain(t.muted ? 0 : t.gain);
    syncTracksState();
    if (id === tracksRef.current.keys().next().value) setStemStart(t.start);
  }
  function removeTrack(id: string) {
    const t = tracksRef.current.get(id);
    if (!t) return;
    const wasPrimary = tracksRef.current.keys().next().value === id;
    try { t.engine.pause(); } catch { /* yok say */ }
    tracksRef.current.delete(id);
    syncTracksState();
    if (selectedTrackId === id) setSelectedTrackId(tracksRef.current.keys().next().value ?? null);
    if (wasPrimary) {
      const next = tracksRef.current.values().next().value;
      engineRef.current = next?.engine ?? new AudioEngine();
      setAudioName(next?.name ?? null);
      setAudioPath(next?.path ?? null);
      setDuration(next?.duration ?? 0);
      setStemStart(next?.start ?? 0);
      // Çoklu→tek geçişte zaman sürekliliği: kalan izi ana saate seek et
      if (next && tracksRef.current.size === 1) {
        next.engine.seek(Math.max(0, Math.min(currentTimeRef.current - next.start, Math.max(0, next.duration - 0.01))));
      }
    }
    pushToast("Audio track removed");
  }
  function selectedTrack() {
    return (selectedTrackId ? tracksRef.current.get(selectedTrackId) : undefined) ?? tracksRef.current.values().next().value;
  }
  function tracksMaxEnd(): number {
    return Math.max(0, ...[...tracksRef.current.values()].map((t) => t.start + t.duration));
  }

  async function loadAudioUrl(url: string, name: string, nativePath: string | null) {
    const isFirst = tracksRef.current.size === 0;
    const engine = isFirst ? engineRef.current : new AudioEngine();
    let dur: number;
    try {
      dur = await engine.load(url);
    } catch (err) {
      pushLog(`Ses yüklenemedi (${name}): ${err instanceof Error ? err.message : String(err)}`, "error", "audio");
      return;
    }
    // Analizi BİR KEZ hesapla ve cache'le; önizleme/export hep cache okur.
    pushLog("Ses analizi hazırlanıyor (spektrum + waveform, bir kez)…");
    setAnalysing({ done: 0, total: 1 });
    let lastPct = -1;
    await engine.precomputeAnalysis((done, total) => {
      setAnalysing({ done, total });
      const pct = Math.floor((done / total) * 100);
      if (pct >= lastPct + 25) {
        lastPct = pct;
        pushLog(`  analiz %${pct}`);
      }
    });
    setAnalysing(null);
    pushLog("Analiz hazır.");
    if (isFirst) {
      setDuration(dur);
      setAudioName(name);
      setAudioPath(nativePath);
      registerTrack(engine, name, nativePath, dur, stemStart);
      stripStaleCaptions(`${nativePath ?? name}|${dur.toFixed(2)}`);
      setCurrentTime(0);
      pushLog(`Ses yüklendi: ${name} (${fmt(dur)})${nativePath ? "" : " — export'ta ses yolu yok, video sessiz yazılır"}`);
    } else {
      const startAt = tracksMaxEnd();
      registerTrack(engine, name, nativePath, dur, startAt);
      pushToast(`"${name}" added as a new audio track at ${fmt(startAt)} — drag it in the timeline to reposition`);
      pushLog(`Ses izi eklendi: ${name} (${fmt(dur)}) @ ${fmt(startAt)}`);
    }
  }

  async function loadDemoSong() {
    const isFirst = tracksRef.current.size === 0;
    const eng = isFirst ? engineRef.current : new AudioEngine();
    const d = eng.loadDemo();
    setAnalysing({ done: 0, total: 1 });
    await eng.precomputeAnalysis((done, total) => setAnalysing({ done, total }));
    setAnalysing(null);
    if (isFirst) {
      setDuration(d);
      setAudioName("Demo — Night Drive (124 BPM)");
      setAudioPath(null);
      registerTrack(eng, "Demo — Night Drive (124 BPM)", null, d, 0);
      stripStaleCaptions(`Demo — Night Drive (124 BPM)|${d.toFixed(2)}`);
      setCurrentTime(0);
      const def = TEMPLATE_DEFS.find((t) => t.id === "night-drive");
      if (def) applyTemplateDef(def);
      pushToast("Demo song loaded");
      pushToast("Demo — Night Drive (124 BPM) loaded. Press play.");
    } else {
      registerTrack(eng, "Demo — Night Drive (124 BPM)", null, d, tracksMaxEnd());
      pushToast("Demo song added as a new audio track");
    }
  }

  async function pickAudio() {
    if (isTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { convertFileSrc } = await import("@tauri-apps/api/core");
      const sel = await open({
        multiple: false,
        filters: [{ name: "Ses", extensions: ["mp3", "wav", "ogg", "m4a", "flac", "aac"] }],
      });
      if (typeof sel !== "string") return;
      await loadAudioUrl(convertFileSrc(sel), sel.split(/[\\/]/).pop() ?? sel, sel);
    } else {
      audioInputRef.current?.click();
    }
  }

  async function onAudioFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    await loadAudioUrl(URL.createObjectURL(f), f.name, null);
  }

  function togglePlay() {
    if (tracksRef.current.size > 1) {
      // Çoklu iz: ana saat sessiz saat; her iz motoru döngüde senkronlanır
      if (silentPlayingRef.current) {
        silentPlayingRef.current = false;
        for (const t of tracksRef.current.values()) { try { t.engine.pause(); } catch { /* yok say */ } }
        isPlayingRef.current = false;
        setIsPlaying(false);
      } else {
        if (currentTimeRef.current >= tlDurRef.current - 0.05) seekTo(0);
        silentPlayingRef.current = true;
        silentLastRef.current = performance.now();
        isPlayingRef.current = true;
        setIsPlaying(true);
      }
      return;
    }
    const engine = engineRef.current;
    if (engine.loaded) {
      silentPlayingRef.current = false;
      if (engine.playing) engine.pause(); else engine.play();
      isPlayingRef.current = engine.playing;
      setIsPlaying(engine.playing);
      return;
    }
    // Ses yok: sessiz oynatma (boş zaman akışı). Ses sonra yüklenirse analiz/ölçüm o zaman yapılır.
    if (silentPlayingRef.current) {
      silentPlayingRef.current = false;
      isPlayingRef.current = false;
      setIsPlaying(false);
      return;
    }
    if (currentTimeRef.current >= tlDurRef.current - 0.05) seekTo(0);
    silentPlayingRef.current = true;
    silentLastRef.current = performance.now();
    isPlayingRef.current = true;
    setIsPlaying(true);
  }

  function seekTo(t: number) {
    const nt = Math.max(0, t);
    if (tracksRef.current.size > 1) {
      currentTimeRef.current = nt;
      setCurrentTime(nt);
      for (const tr of tracksRef.current.values()) {
        tr.engine.seek(Math.max(0, Math.min(nt - tr.start, Math.max(0, tr.duration - 0.01))));
      }
      return;
    }
    const eng = engineRef.current;
    // Ses yokken engine.seek offset'i 0'a kelepçeler; playhead'i doğrudan tut
    if (eng.loaded) eng.seek(nt);
    currentTimeRef.current = nt;
    setCurrentTime(nt);
  }

  // ---------- Görsel / Video ----------
  async function registerImageItem(url: string, name: string, sourcePath?: string) {
    const item = makeImage(name, sourcePath);
    let finalUrl = url;
    const isSvg = /\.svg(\?|$)/i.test(name) || /\.svg(\?|$)/i.test(url);
    if (isSvg) {
      try {
        const text = await (await fetch(url)).text();
        rawSvgRef.current.set(item.id, text);
        finalUrl = svgToBlobUrl(text);
      } catch {
        pushLog("SVG okunamadı, olduğu gibi deneniyor.");
      }
    }
    const img = new Image();
    img.onload = () => {
      imagesRef.current.set(item.id, img);
      pushLog(`Görsel yüklendi: ${name} (${img.naturalWidth}×${img.naturalHeight})${isSvg ? " — SVG vektör, her çözünürlükte net" : ""}`);
      addItemToScene(item);
    };
    img.onerror = () => pushLog(`Görsel yüklenemedi: ${name}`);
    img.src = finalUrl;
    setTimeout(() => {
      const exists = projectRef.current.scenes.some((s) => s.items.some((i) => i.id === item.id));
      if (!exists) addItemToScene(item);
    }, 800);
  }

  /** SVG rengini değiştirip yeniden rasterize eder (fill/stroke hedef renkle). */
  function applySvgColor(itemId: string, color: string) {
    const raw = rawSvgRef.current.get(itemId);
    if (!raw) return;
    const it = findItem(itemId)?.item;
    const pal = it && it.type === "image" ? it.svgPaletteOverrides : undefined;
    const img = new Image();
    img.onload = () => imagesRef.current.set(itemId, img);
    img.src = svgToBlobUrl(raw, color, pal);
  }

  /** Palet eşlemesini uygular (boş harita = orijinal renkler). */
  function applySvgPalette(itemId: string, palette: Record<string, string>) {
    const raw = rawSvgRef.current.get(itemId);
    if (!raw) return;
    const img = new Image();
    img.onload = () => imagesRef.current.set(itemId, img);
    img.src = svgToBlobUrl(raw, undefined, palette);
  }

  async function pickImage() {
    if (isTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { convertFileSrc } = await import("@tauri-apps/api/core");
      const sel = await open({
        multiple: false,
        filters: [{
          name: "Görsel",
          extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "ico", "tif", "tiff", "svg"],
        }],
      });
      if (typeof sel !== "string") return;
      const name = sel.split(/[\\/]/).pop() ?? sel;
      if (name.toLowerCase().endsWith(".svg")) {
        registerImageItem(convertFileSrc(sel), name, sel);
        return;
      }
      // Tüm raster formatlar Rust decode ile (tarayıcının açamadığı tiff/avif dahil)
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const dataUrl = await invoke<string>("decode_image_to_data_url", { path: sel });
        registerImageItem(dataUrl, name, sel);
      } catch (err) {
        pushLog(`Görsel decode edilemedi, doğrudan deneniyor (${name}): ${String(err)}`, "warn", "image");
        registerImageItem(convertFileSrc(sel), name, sel);
      }
    } else {
      imageInputRef.current?.click();
    }
  }

  function onImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    registerImageItem(URL.createObjectURL(f), f.name);
  }

  function registerVideo(url: string, name: string, sourcePath?: string) {
    const item = makeVideo(name, sourcePath);
    item.srcUrl = url;
    const vid = document.createElement("video");
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.onloadedmetadata = () => {
      videosRef.current.set(item.id, vid);
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        item.len = vid.duration;
        item.srcDur = vid.duration;
        const found = findItem(item.id);
        if (found) patchItem(found.scene.id, item.id, { len: vid.duration, srcDur: vid.duration } as Partial<Item>);
      }
      if (!findItem(item.id)) addItemToScene(item);
    };
    vid.onerror = () => pushLog(`Video yüklenemedi: ${name} (kodek desteklenmiyor olabilir)`);
    vid.src = url;
    // Ses: video öğesinin kendi sesi klibe bağlı oynar (önizleme senkronu loop'ta; export'ta ayrıca çıkarılır)
    setTimeout(() => {
      videosRef.current.set(item.id, vid);
      if (!findItem(item.id)) addItemToScene(item);
    }, 1500);
  }

  async function pickVideo() {
    if (isTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { convertFileSrc } = await import("@tauri-apps/api/core");
      const sel = await open({
        multiple: false,
        filters: [{ name: "Video", extensions: ["mp4", "webm", "mov", "m4v"] }],
      });
      if (typeof sel !== "string") return;
      registerVideo(convertFileSrc(sel), sel.split(/[\\/]/).pop() ?? sel, sel);
    } else {
      videoInputRef.current?.click();
    }
  }

  function onVideoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    registerVideo(URL.createObjectURL(f), f.name);
  }

  // ---------- Proje ----------
  function currentAudioTracks(): ProjectAudioTrack[] {
    return [...tracksRef.current.values()].map((t) => ({ name: t.name, path: t.path, start: t.start, gain: t.gain, muted: t.muted }));
  }
  function snapshotProjectData(): Project {
    return { ...projectRef.current, audioTracks: currentAudioTracks() };
  }
  async function restoreAudioTracks(list?: ProjectAudioTrack[]) {
    for (const t of tracksRef.current.values()) { try { t.engine.pause(); } catch { /* yok say */ } }
    tracksRef.current.clear();
    syncTracksState();
    setSelectedTrackId(null);
    engineRef.current = new AudioEngine();
    setAudioName(null);
    setAudioPath(null);
    setDuration(0);
    setStemStart(0);
    if (!list || list.length === 0) return;
    if (!isTauri) {
      pushLog("Ses izleri yalnızca masaüstü uygulamasında geri yüklenir", "warn", "audio");
      return;
    }
    const { convertFileSrc } = await import("@tauri-apps/api/core");
    for (const at of list) {
      if (!at.path) { pushLog(`Ses izi atlandı (dosya yolu yok): ${at.name}`, "warn", "audio"); continue; }
      const eng = tracksRef.current.size === 0 ? engineRef.current : new AudioEngine();
      try {
        const dur = await eng.load(convertFileSrc(at.path));
        await eng.precomputeAnalysis();
        const id = registerTrack(eng, at.name, at.path, dur, at.start ?? 0);
        const tr = tracksRef.current.get(id);
        if (tr) { tr.gain = at.gain ?? 1; tr.muted = !!at.muted; eng.setGain(tr.muted ? 0 : tr.gain); }
        if (tracksRef.current.size === 1) {
          setAudioName(at.name);
          setAudioPath(at.path);
          setDuration(dur);
          setStemStart(at.start ?? 0);
          stripStaleCaptions(`${at.path ?? at.name}|${dur.toFixed(2)}`);
        }
        pushLog(`Ses izi geri yüklendi: ${at.name}`, "ok", "audio");
      } catch (err) {
        pushLog(`Ses yüklenemedi (${at.name}): ${String(err)}`, "error", "audio");
      }
    }
    syncTracksState();
  }

  function storeProjectEntry(name: string): boolean {
    const current = loadSavedProjects();
    const existed = current.some((e) => e.name === name);
    const cleanName = name.trim() || "Untitled";
    const data = { ...snapshotProjectData(), name: cleanName };
    const entry: SavedProjectEntry = { name: cleanName, savedAt: Date.now(), data };
    persistSavedProjects([entry, ...current.filter((e) => e.name !== cleanName)]);
    return existed;
  }

  function downloadProjectFile(name: string) {
    const clean = name.replace(/[^\w-]+/g, "_") || "proje";
    const blob = new Blob([JSON.stringify({ ...snapshotProjectData(), name: name.trim() || projectRef.current.name }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${clean}.pulseviz`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function saveProject() {
    storeProjectEntry(project.name);
    downloadProjectFile(project.name);
    pushLog("Proje kaydedildi (.pulseviz). Not: görsel/video dosyaları gömülmez, yola bağlıdır.");
  }

  function saveProjectAs() {
    setSaveAsName(project.name);
    setShowProjects(true);
  }

  function doSaveAs(name: string) {
    const cleanName = name.trim() || "Untitled";
    storeProjectEntry(cleanName);
    setProject((p) => ({ ...p, name: cleanName }));
    downloadProjectFile(cleanName);
    setShowProjects(false);
    pushLog(`Farklı kaydedildi: ${cleanName}.pulseviz`);
  }

  function requestSaveAs(name: string) {
    const cleanName = name.trim() || "Untitled";
    if (savedProjects.some((e) => e.name === cleanName)) {
      setPendingSaveName(cleanName);
      pendingOverwriteRef.current = () => doSaveAs(cleanName);
      setShowOverwrite(true);
      return;
    }
    doSaveAs(cleanName);
  }

  function openSavedProject(entry: SavedProjectEntry) {
    const data = normalizeProject(entry.data);
    applyLoadedProject(data);
    setShowProjects(false);
    setShowStartup(false);
    pushLog(`Proje açıldı: ${data.name}`);
  }

  function applyLoadedProject(data: Project) {
    imagesRef.current.clear();
    videosRef.current.clear();
    rawSvgRef.current.clear();
    setProject(data);
    void registerTemplateMedia(data.scenes);
    void restoreAudioTracks(data.audioTracks);
    const firstScene = data.scenes[0];
    setSelectedSceneId(firstScene?.id ?? null);
    setExpandedSceneId(firstScene?.id ?? null);
    setSelectedId(firstScene?.items.find((i) => i.type === "spectrum")?.id ?? firstScene?.items[0]?.id ?? null);
    setSelectedFx(null);
    setStemSelected(false);
    // Orb kapak görsellerini yeniden yükle
    void (async () => {
      for (const scene of data.scenes) {
        for (const it of scene.items) {
          if (it.type !== "spectrum") continue;
          const cp = (it as unknown as { coverPath?: string }).coverPath;
          if (!cp || !isTauri) continue;
          try {
            const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
            const img = new Image();
            img.onload = () => imagesRef.current.set(it.id, img);
            if (cp.toLowerCase().endsWith(".svg")) {
              const text = await (await fetch(convertFileSrc(cp))).text();
              rawSvgRef.current.set(it.id, text);
              img.src = svgToBlobUrl(text);
            } else {
              try { img.src = await invoke<string>("decode_image_to_data_url", { path: cp }); }
              catch { img.src = convertFileSrc(cp); }
            }
          } catch { /* yok say */ }
        }
      }
    })();
  }

  function deleteSavedProject(name: string) {
    persistSavedProjects(loadSavedProjects().filter((e) => e.name !== name));
    pushToast(`"${name}" removed from the list — the .pulseviz file on disk is unchanged`);
    pushLog(`Listeden kaldırıldı: ${name}`);
  }

  function newProject() {
    const blank = defaultProject();
    // normalizeProject ile alanlar tamamlansın (boş sahne)
    applyLoadedProject(normalizeProject(blank));
    setShowProjects(false);
    setShowStartup(false);
    pushLog("Yeni boş proje oluşturuldu.");
  }

  async function onProjectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = normalizeProject(JSON.parse(await f.text()));
      applyLoadedProject(data);
      persistSavedProjects([{ name: data.name, savedAt: Date.now(), data }, ...loadSavedProjects().filter((x) => x.name !== data.name)]);
      persistSavedProjects([{ name: data.name, savedAt: Date.now(), data }, ...loadSavedProjects().filter((x) => x.name !== data.name)]);
      setShowProjects(false);
      setShowStartup(false);
      pushLog(`Proje açıldı: ${data.name} (${data.scenes.length} sahne)`);
    } catch (err) {
      pushLog(`Proje açılamadı: ${String(err)}`);
    }
  }

  async function onAfxFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const { project: converted, notes } = convertAfxProject(raw);
      setProject(converted);
      const firstScene = converted.scenes[0];
      setSelectedSceneId(firstScene?.id ?? null);
      setSelectedId(firstScene?.items.find((i) => i.type === "spectrum")?.id ?? firstScene?.items[0]?.id ?? null);
      const totalItems = converted.scenes.reduce((a, s) => a + s.items.length, 0);
      pushLog(`Astrofox projesi açıldı: ${converted.name} (${converted.scenes.length} sahne, ${totalItems} katman)`);
      for (const n of notes.slice(0, 8)) pushLog(`  · ${n}`);
      for (const scene of converted.scenes) {
        for (const it of scene.items) {
          if (it.type === "image" && it.sourcePath) {
            if (isTauri) {
              const { convertFileSrc } = await import("@tauri-apps/api/core");
              const img = new Image();
              img.onload = () => imagesRef.current.set(it.id, img);
              if (it.sourcePath.toLowerCase().endsWith(".svg")) {
                try {
                  const text = await (await fetch(convertFileSrc(it.sourcePath))).text();
                  rawSvgRef.current.set(it.id, text);
                  img.src = svgToBlobUrl(text, it.svgColor);
                } catch {
                  img.src = convertFileSrc(it.sourcePath);
                }
              } else {
                try {
                  const { invoke } = await import("@tauri-apps/api/core");
                  img.src = await invoke<string>("decode_image_to_data_url", { path: it.sourcePath });
                } catch {
                  img.src = convertFileSrc(it.sourcePath);
                }
              }
            } else {
              pushLog(`  · Görsel bulunamadı (tarayıcıda yol açılamaz): ${it.sourcePath}`);
            }
          }
          if (it.type === "video" && it.sourcePath) {
            if (isTauri) {
              const { convertFileSrc } = await import("@tauri-apps/api/core");
              const vid = document.createElement("video");
              vid.muted = true;
              vid.playsInline = true;
              vid.preload = "auto";
              vid.onloadedmetadata = () => videosRef.current.set(it.id, vid);
              vid.src = convertFileSrc(it.sourcePath);
            } else {
              pushLog(`  · Video bulunamadı (tarayıcıda yol açılamaz): ${it.sourcePath}`);
            }
          }
        }
      }
    } catch (err) {
      pushLog(`Astrofox projesi açılamadı: ${err instanceof Error ? err.message : String(err)} (gzip'li eski .afx desteklenmez)`, "error", "afx");
    }
  }

  function saveCurrentAsTemplate() {
    const name = tplSaveName.trim() || `${project.name} — ${new Date().toLocaleDateString()}`;
    const doSave = () => {
      const entry: CustomTemplate = {
        id: uid(), name, savedAt: Date.now(),
        width: project.width, height: project.height,
        bg: project.bg ? JSON.parse(JSON.stringify(project.bg)) : undefined,
        scenes: JSON.parse(JSON.stringify(project.scenes)) as Scene[],
        audioTracks: currentAudioTracks(),
      };
      persistCustomTemplates([entry, ...customTemplates.filter((t) => t.name !== name)]);
      setTplSaveName("");
      pushToast(`Template "${name}" saved`);
      pushLog(`Şablon kaydedildi: ${name}`);
    };
    if (customTemplates.some((t) => t.name === name)) {
      setPendingSaveName(name);
      pendingOverwriteRef.current = doSave;
      setShowOverwrite(true);
      return;
    }
    doSave();
  }

  async function registerTemplateMedia(scenes: Scene[]) {
    for (const scene of scenes) {
      for (const it of scene.items) {
        const isImg = it.type === "image" && it.sourcePath;
        const isCover = it.type === "spectrum" && it.coverPath;
        if ((!isImg && !isCover) || !isTauri) continue;
        const pth = isImg ? (it.sourcePath as string) : ((it as unknown as { coverPath?: string }).coverPath as string);
        try {
          const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
          const img = new Image();
          img.onload = () => imagesRef.current.set(it.id, img);
          if (pth.toLowerCase().endsWith(".svg")) {
            const text = await (await fetch(convertFileSrc(pth))).text();
            rawSvgRef.current.set(it.id, text);
            img.src = svgToBlobUrl(text, it.type === "image" ? it.svgColor : undefined);
          } else {
            try { img.src = await invoke<string>("decode_image_to_data_url", { path: pth }); }
            catch { img.src = convertFileSrc(pth); }
          }
        } catch { /* yok say */ }
      }
    }
    // Video öğeleri sourcePath ile döngüde kendiliğinden açılır (ensureVideoElement)
  }

  function applyCustomTemplate(tpl: CustomTemplate) {
    imagesRef.current.clear();
    videosRef.current.clear();
    rawSvgRef.current.clear();
    const scenes = JSON.parse(JSON.stringify(tpl.scenes)) as Scene[];
    setProject((p) => ({ ...p, width: tpl.width || p.width, height: tpl.height || p.height, bg: tpl.bg ?? p.bg, scenes }));
    setSelectedSceneId(scenes[0]?.id ?? null);
    setExpandedSceneId(scenes[0]?.id ?? null);
    setSelectedId(scenes[0]?.items[0]?.id ?? null);
    setSelectedFx(null);
    setStemSelected(false);
    void registerTemplateMedia(scenes);
    if (tpl.audioTracks !== undefined) void restoreAudioTracks(tpl.audioTracks);
    pushToast(`Template "${tpl.name}" applied — your audio stays`, "Undo", undoProject);
    pushLog(`Şablon uygulandı: ${tpl.name} (ses korundu)`);
  }

  function deleteCustomTemplate(id: string) {
    persistCustomTemplates(customTemplates.filter((t) => t.id !== id));
    pushToast("Template deleted");
  }

  function applyTemplateDef(def: TemplateDef) {
    const built = def.build();
    const targetSceneId = activeScene?.id ?? project.scenes[0]?.id;
    setProject((p) => applyTemplateToProject(p, def, targetSceneId, built));
    const firstOverlay = built.items.find((i) => i.type === "overlay");
    const firstItem = firstOverlay ?? built.items[0];
    if (firstItem) {
      setSelectedId(firstItem.id);
      setSelectedSceneId(targetSceneId ?? null);
      if (targetSceneId) setExpandedSceneId(targetSceneId);
      setSelectedFx(null);
      setStemSelected(false);
    }
    pushToast(`Template "${def.name}" applied — your audio stays`, "Undo", undoProject);
    pushLog(`Şablon uygulandı: ${def.name} (ses korundu)`);
  }

  function applyPalette(colors: [string, string, string]) {
    setProject((p) => ({
      ...p,
      bg: { colors: [colors[0], colors[1], colors[2]], direction: p.bg?.direction ?? "to-bottom" },
      scenes: p.scenes.map((s) => ({
        ...s,
        items: s.items.map((it) => {
          if (it.type === "spectrum") return { ...it, colors: [...colors], colorA: colors[0], colorB: colors[2] };
          if (it.type === "overlay") return { ...it, colors: [...colors] };
          return it;
        }),
      })),
    }));
    pushToast("Palette applied");
  }

  function addKeyframeFor(itemId: string, prop: AnimProp) {
    const info = findItem(itemId);
    if (!info) return;
    const v = (info.item as unknown as Record<string, unknown>)[prop];
    if (typeof v !== "number") return;
    const key = { t: currentTime, v };
    const list = [...(info.item.automation?.[prop] ?? []), key].sort((a, b) => a.t - b.t);
    patchItem(info.scene.id, itemId, {
      automation: { ...info.item.automation, [prop]: list },
    });
    setSelectedKey({ itemId, prop, index: list.indexOf(key) });
    pushLog(`Keyframe eklendi: ${info.item.name} · ${ANIM_LABELS[prop]} @ ${fmt(currentTime)}`, "ok", "keyframe");
  }

  function deleteKeyframeAt(itemId: string, prop: AnimProp, index: number) {
    const info = findItem(itemId);
    if (!info) return;
    const tracks = { ...info.item.automation };
    const list = [...(tracks[prop] ?? [])].sort((a, b) => a.t - b.t);
    list.splice(index, 1);
    if (list.length === 0) delete tracks[prop];
    else tracks[prop] = list;
    patchItem(info.scene.id, itemId, { automation: tracks });
    setSelectedKey(null);
  }

  function copyKeyframe() {
    if (!selectedKey) return;
    const info = findItem(selectedKey.itemId);
    const k = info?.item.automation?.[selectedKey.prop]?.[selectedKey.index];
    if (!info || !k) return;
    setKfClipboard({ itemId: info.item.id, prop: selectedKey.prop, key: { ...k } });
    pushLog(`Keyframe kopyalandı: ${info.item.name} · ${ANIM_LABELS[selectedKey.prop]} @ ${fmt(k.t)}`, "info", "keyframe");
  }

  function cutKeyframe() {
    if (!selectedKey) return;
    copyKeyframe();
    deleteKeyframeAt(selectedKey.itemId, selectedKey.prop, selectedKey.index);
  }

  function pasteKeyframe() {
    if (!kfClipboard) return;
    const targetId = selected?.id ?? kfClipboard.itemId;
    const info = findItem(targetId);
    if (!info) return;
    const key = { t: currentTime, v: kfClipboard.key.v, ...(kfClipboard.key.easing ? { easing: kfClipboard.key.easing } : {}) };
    const list = [...(info.item.automation?.[kfClipboard.prop] ?? []), key].sort((a, b) => a.t - b.t);
    patchItem(info.scene.id, targetId, {
      automation: { ...info.item.automation, [kfClipboard.prop]: list },
    });
    setSelectedKey({ itemId: targetId, prop: kfClipboard.prop, index: list.indexOf(key) });
    pushLog(`Keyframe yapıştırıldı: ${info.item.name} · ${ANIM_LABELS[kfClipboard.prop]} @ ${fmt(currentTime)}`, "ok", "keyframe");
  }

  function duplicateKeyframe() {
    if (!selectedKey) return;
    const info = findItem(selectedKey.itemId);
    const src = info?.item.automation?.[selectedKey.prop]?.[selectedKey.index];
    if (!info || !src) return;
    const key = { t: Math.min(duration || src.t + 0.25, src.t + 0.25), v: src.v, ...(src.easing ? { easing: src.easing } : {}) };
    const list = [...(info.item.automation?.[selectedKey.prop] ?? []), key].sort((a, b) => a.t - b.t);
    patchItem(info.scene.id, info.item.id, {
      automation: { ...info.item.automation, [selectedKey.prop]: list },
    });
    setSelectedKey({ itemId: info.item.id, prop: selectedKey.prop, index: list.indexOf(key) });
  }

  function splitAtPlayhead() {
    if (!selected || !selectedInfo) return;
    const base = (selected as unknown as Record<string, unknown>)[kfProp];
    const baseNum = typeof base === "number" ? base : 0;
    const v = evalAnim(selected, kfProp, baseNum, currentTime);
    const key = { t: currentTime, v };
    const list = [...(selected.automation?.[kfProp] ?? []), key].sort((a, b) => a.t - b.t);
    patchItem(selectedInfo.scene.id, selected.id, {
      automation: { ...selected.automation, [kfProp]: list },
    });
    setSelectedKey({ itemId: selected.id, prop: kfProp, index: list.indexOf(key) });
    pushLog(`Bölündü: ${selected.name} · ${ANIM_LABELS[kfProp]} @ ${fmt(currentTime)} = ${v.toFixed(2)}`, "ok", "keyframe");
  }

  function deleteSelectedKey() {
    if (!selectedKey) return;
    deleteKeyframeAt(selectedKey.itemId, selectedKey.prop, selectedKey.index);
  }

  // Seçili katman değişince bağlantı hedefini ilk uygun katmana ayarla
  useEffect(() => {
    if (!selected) return;
    const flat = flattenItems(project);
    const firstOther =
      flat.find((f) => f.item.id !== selected.id && f.item.type !== "background") ??
      flat.find((f) => f.item.id !== selected.id);
    setLinkTargetId((cur) =>
      cur && cur !== selected.id && flattenItems(project).some((f) => f.item.id === cur)
        ? cur
        : firstOther?.item.id ?? "",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  function addLink() {
    if (!selected || !linkTargetId || linkTargetId === selected.id || linkProps.length === 0) return;
    const tgt = findItem(linkTargetId);
    if (!tgt) return;
    patchSelected({
      links: [...(selected.links ?? []), { targetId: linkTargetId, properties: [...linkProps] }],
    });
    pushLog(`Bağlantı kuruldu: ${selected.name} → ${tgt.item.name} (${linkProps.map((p) => ANIM_LABELS[p]).join(", ")})`);
  }

  function removeLink(index: number) {
    if (!selected) return;
    patchSelected({ links: (selected.links ?? []).filter((_, i) => i !== index) });
  }

  /** Efekt menüsünden seçim: katman seçiliyse ona, değilse aktif sahneye ekler. */
  function addEffectFromMenu(type: EffectType) {
    const fx = makeEffect(type);
    if (selectedInfo) {
      patchItem(selectedInfo.scene.id, selectedInfo.item.id, {
        effects: [...(selectedInfo.item.effects ?? []), fx],
      });
      setSelectedFx({ itemId: selectedInfo.item.id, fxId: fx.id });
      pushLog(`Efekt eklendi → ${selectedInfo.item.name}: ${fx.name}`);
    } else if (activeScene) {
      patchScene(activeScene.id, { effects: [...(activeScene.effects ?? []), fx] });
      pushLog(`Efekt eklendi → ${activeScene.name} (sahne): ${fx.name}`);
    }
    if (type === "captions") pushToast("Captions added — generate them from the song audio in the inspector");
  }

  /** Seçili efekti başka katmana kopyalar (yeni örnek; ayarlar bağımsız). */
  function applyFxToTarget(fromItemId: string, fx: SceneEffect, targetId: string) {
    const tgt = findItem(targetId);
    if (!tgt) return;
    const cl = cloneWithNewIds(fx);
    patchItem(tgt.scene.id, tgt.item.id, { effects: [...(tgt.item.effects ?? []), cl] });
    selectItem(tgt.item.id);
    setSelectedFx({ itemId: tgt.item.id, fxId: cl.id });
    pushLog(`Efekt uygulandı → ${tgt.item.name}: ${cl.name}`, "ok", "effect");
    void fromItemId;
  }

  const fxDragRef = useRef<{ sceneId: string; itemId: string; fxId: string; startX: number; startY: number; active: boolean } | null>(null);

  function onFxPointerDown(e: React.PointerEvent<HTMLButtonElement>, sceneId: string, itemId: string, fxId: string) {
    fxDragRef.current = { sceneId, itemId, fxId, startX: e.clientX, startY: e.clientY, active: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
  }

  function onFxPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = fxDragRef.current;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
      d.active = true;
      setDraggingId(d.fxId);
    }
    const t = dropTargetAt(e.clientX, e.clientY);
    setDragOverKey(t ? `${t.sceneId}:${t.itemId ?? "end"}` : null);
  }

  function onFxPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    const d = fxDragRef.current;
    fxDragRef.current = null;
    setDraggingId(null);
    setDragOverKey(null);
    if (!d?.active) return; // tıklama → onClick seçimi yapar
    const srcItem = findItem(d.itemId)?.item;
    const fx = srcItem?.effects?.find((x) => x.id === d.fxId);
    if (!fx) return;
    // Önce DOM hedefi (panel üstündeyse), yoksa canvas noktası hangi katmana düşüyor?
    const t = dropTargetAt(e.clientX, e.clientY);
    if (t?.itemId && t.itemId !== d.itemId) {
      applyFxToTarget(d.itemId, fx, t.itemId);
      return;
    }
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const p = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    const openScene = project.scenes.find((s) => s.id === expandedSceneId);
    if (!openScene) return;
    for (let i = openScene.items.length - 1; i >= 0; i--) {
      const it = openScene.items[i];
      if (it.id === d.itemId || it.type === "background" || !it.visible) continue;
      if (pointInItem(p, it)) {
        applyFxToTarget(d.itemId, fx, it.id);
        return;
      }
    }
  }

  const [mediaTab, setMediaTab] = useState<"style" | "audio" | "layout">("style");
  const [itemTab, setItemTab] = useState<"style" | "audio" | "layout">("style");
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<string | null>(null);

  function registerReplaceImage(url: string, name: string, itemId: string, path?: string) {
    const info = findItem(itemId);
    if (!info) return;
    const sceneId = info.scene.id;
    const apply = () => {
      patchItem(sceneId, itemId, { srcName: name, sourcePath: path } as Partial<Item>);
      pushLog(`Görsel değiştirildi: ${name}`, "ok", "image");
    };
    if (name.toLowerCase().endsWith(".svg")) {
      void fetch(url).then((r) => r.text()).then((t) => {
        rawSvgRef.current.set(itemId, t);
        const img = new Image();
        img.onload = () => { imagesRef.current.set(itemId, img); apply(); };
        img.src = svgToBlobUrl(t);
      }).catch(() => apply());
    } else {
      const img = new Image();
      img.onload = () => { imagesRef.current.set(itemId, img); apply(); };
      img.onerror = () => pushLog(`Görsel yüklenemedi: ${name}`, "error", "image");
      img.src = url;
    }
  }

  function registerOrbCover(url: string, name: string, itemId: string, path?: string) {
    const info = findItem(itemId);
    if (!info) return;
    const sceneId = info.scene.id;
    const apply = () => {
      patchItem(sceneId, itemId, { coverPath: path, coverName: name } as unknown as Partial<Item>);
      pushLog(`Orb kapağı: ${name}`, "ok", "image");
    };
    if (name.toLowerCase().endsWith(".svg")) {
      void fetch(url).then((r) => r.text()).then((t) => {
        rawSvgRef.current.set(itemId, t);
        const img = new Image();
        img.onload = () => { imagesRef.current.set(itemId, img); apply(); };
        img.src = svgToBlobUrl(t);
      }).catch(() => apply());
    } else {
      const img = new Image();
      img.onload = () => { imagesRef.current.set(itemId, img); apply(); };
      img.onerror = () => pushLog(`Görsel yüklenemedi: ${name}`, "error", "image");
      img.src = url;
    }
  }

  async function pickOrbCover(itemId: string) {
    if (isTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
      const sel = await open({
        multiple: false,
        filters: [{ name: "Görsel", extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "ico", "svg"] }],
      });
      if (typeof sel !== "string") return;
      const name = sel.split(/[\\/]/).pop() ?? sel;
      if (name.toLowerCase().endsWith(".svg")) { registerOrbCover(convertFileSrc(sel), name, itemId, sel); return; }
      try {
        const dataUrl = await invoke<string>("decode_image_to_data_url", { path: sel });
        registerOrbCover(dataUrl, name, itemId, sel);
      } catch {
        registerOrbCover(convertFileSrc(sel), name, itemId, sel);
      }
    } else {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "image/*";
      inp.onchange = () => { const f = inp.files?.[0]; if (f) registerOrbCover(URL.createObjectURL(f), f.name, itemId, undefined); };
      inp.click();
    }
  }

  async function replaceImageFor(itemId: string) {
    replaceTargetRef.current = itemId;
    if (isTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
      const sel = await open({
        multiple: false,
        filters: [{ name: "Görsel", extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "ico", "tif", "tiff", "svg"] }],
      });
      if (typeof sel !== "string") return;
      const name = sel.split(/[\\/]/).pop() ?? sel;
      if (name.toLowerCase().endsWith(".svg")) {
        registerReplaceImage(convertFileSrc(sel), name, itemId, sel);
        return;
      }
      try {
        const dataUrl = await invoke<string>("decode_image_to_data_url", { path: sel });
        registerReplaceImage(dataUrl, name, itemId, sel);
      } catch {
        registerReplaceImage(convertFileSrc(sel), name, itemId, sel);
      }
    } else {
      replaceInputRef.current?.click();
    }
  }

  function onReplaceImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    const id = replaceTargetRef.current;
    if (!f || !id) return;
    registerReplaceImage(URL.createObjectURL(f), f.name, id);
  }

  function toggleLookReact(key: LookKey) {
    if (!selected || (selected.type !== "image" && selected.type !== "video")) return;
    const cur = { ...(selected.lookReacts ?? {}) };
    if (cur[key]) delete cur[key];
    else cur[key] = { feature: key === "liquid" ? "bass" : "hits", curve: "pulse", amount: 0.4, base: 0, enabled: true, min: 0, max: 1 };
    patchSelected({ lookReacts: cur });
  }

  function setLookBinding(key: LookKey, b: ReactorBinding | undefined) {
    if (!selected || (selected.type !== "image" && selected.type !== "video")) return;
    const cur = { ...(selected.lookReacts ?? {}) };
    if (b) cur[key] = b;
    else delete cur[key];
    patchSelected({ lookReacts: cur });
  }

  function toggleScaleReact() {
    if (!selected) return;
    const cur = selected.reactors?.scale;
    if (cur) {
      const reactors = { ...selected.reactors };
      delete reactors.scale;
      patchSelected({ reactors });
    } else {
      patchSelected({ reactors: { ...selected.reactors, scale: { feature: "hits", curve: "pulse", amount: 0.2, base: selected.scale, enabled: true, min: 0.85, max: 1.2 } } });
    }
  }

  const tlHeadsRef = useRef<HTMLDivElement | null>(null);
  const tlScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = tlScrollRef.current;
    if (!el) return;
    const upd = () => {
      const w = el.clientWidth;
      if (w > 0 && tlDur > 0) setTlFitPx(w / tlDur);
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    window.addEventListener("resize", upd);
    return () => { ro.disconnect(); window.removeEventListener("resize", upd); };
  }, [tlDur]);

  function splitItemAtTime(sceneId: string, item: Item, t: number) {
    const inP = item.inPoint ?? 0;
    const end = inP + ((item.len ?? 0) > 0 ? (item.len as number) : Math.max(0.2, tlDur - inP));
    if (t <= inP + 0.05 || t >= end - 0.05) return;
    const second = cloneWithNewIds(item);
    second.inPoint = t;
    second.len = end - t;
    if (second.type === "video") second.srcOffset = ((item as unknown as { srcOffset?: number }).srcOffset ?? 0) + (t - inP);
    patchItem(sceneId, item.id, { len: t - inP } as Partial<Item>);
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        const items = [...s.items];
        const idx = items.findIndex((i) => i.id === item.id);
        if (idx >= 0) items.splice(idx + 1, 0, second as Item);
        return { ...s, items };
      }),
    }));
    pushLog(`Klip bölündü: ${item.name} @ ${fmt(t)}`, "ok", "timeline");
  }

  function splitAtPlayheadItem() {
    if (!selected || !selectedInfo) return;
    splitItemAtTime(selectedInfo.scene.id, selected, playheadNow());
  }

  function trimStartItem() {
    if (!selected || !selectedInfo) return;
    const t = playheadNow();
    const inP = selected.inPoint ?? 0;
    const end = inP + ((selected.len ?? 0) > 0 ? (selected.len as number) : Math.max(0.2, tlDur - inP));
    if (t <= inP || t >= end - 0.05) return;
    patchItem(selectedInfo.scene.id, selected.id, { inPoint: t, len: end - t } as Partial<Item>);
  }

  function trimEndItem() {
    if (!selected || !selectedInfo) return;
    const t = playheadNow();
    const inP = selected.inPoint ?? 0;
    if (t <= inP + 0.05) return;
    const vMaxT = videoMaxLenOf(selected);
    patchItem(selectedInfo.scene.id, selected.id, { len: Math.min(t - inP, vMaxT ?? Number.POSITIVE_INFINITY) } as Partial<Item>);
  }

  function cycleClipSpeed() {
    if (!selected || selected.type !== "spectrum") {
      pushLog("Hız yalnızca spectrum öğelerinde geçerli.");
      return;
    }
    const cur = selected.speed ?? 1;
    const opts = [0.5, 1, 1.5, 2];
    const next = opts[(opts.findIndex((o) => Math.abs(o - cur) < 0.01) + 1) % opts.length] ?? 1;
    patchSelected({ speed: next });
  }

  function fitTimeline() {
    const sc = tlScrollRef.current;
    if (!sc || tlDur <= 0) return;
    const fitPx = Math.max(0.02, sc.clientWidth / Math.max(0.01, tlDur));
    setTlFitPx(fitPx);
    setTlZoomPx(fitPx);
    requestAnimationFrame(() => { sc.scrollLeft = 0; });
  }

  // Açılışta timeline daima fit konumda gelsin (ilk geçerli sürede bir kez)
  const tlFittedRef = useRef(false);
  useEffect(() => {
    if (tlFittedRef.current || tlDur <= 0) return;
    tlFittedRef.current = true;
    const raf = requestAnimationFrame(() => fitTimeline());
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tlDur]);

  /** Video klibinin maksimum uzunluğu: kaynağın kalan süresi (kısaltılabilir, uzatılamaz) */
  function videoMaxLenOf(item: Item): number | null {
    if (item.type !== "video") return null;
    const vi = item as unknown as { srcDur?: number; srcOffset?: number };
    const el = videosRef.current.get(item.id);
    const d = vi.srcDur ?? (el && Number.isFinite(el.duration) ? el.duration : undefined);
    if (d && d > 0) return Math.max(0.05, d - (vi.srcOffset ?? 0));
    return (item.len ?? 0) > 0 ? (item.len as number) : null;
  }

  function onItemClipDown(e: React.PointerEvent<HTMLElement>, sceneId: string, item: Item, edge?: "l" | "r") {
    e.stopPropagation();
    if (tlDur <= 0) return;
    const track = e.currentTarget.closest(".tl-track");
    const rect = track?.getBoundingClientRect();
    if (!track || !rect || rect.width <= 0) return;
    e.preventDefault();
    const part: "l" | "r" | "body" = edge ?? "body";
    if (pendingTransition && part === "body") {
      const dur = 1.2;
      patchItem(sceneId, item.id, { transitionIn: { type: pendingTransition, dur } } as Partial<Item>);
      const lbl = TRANSITION_DEFS.find((t) => t.id === pendingTransition)?.label ?? pendingTransition;
      pushToast(`${lbl} transition applied at ${item.name}'s start`);
      setPendingTransition(null);
      selectItem(item.id);
      return;
    }
    if (bladeMode) {
      // Blade modunda klipe her yerden tıklamak keser (trim bölgeleri dahil)
      const t = clampNum(((e.clientX - rect.left) / rect.width) * tlDur, 0, tlDur);
      splitItemAtTime(sceneId, item, t);
      return;
    }
    const startX = e.clientX;
    const startIn = item.inPoint ?? 0;
    const startLen = (item.len ?? 0) > 0 ? (item.len as number) : Math.max(0.2, tlDur - startIn);
    const end = startIn + startLen;
    const vMax = videoMaxLenOf(item);
    const cands = tlSnap ? tlSnapCandidates(`i:${item.id}`) : [];
    const snapThresh = rect.width > 0 ? (10 / rect.width) * tlDur : 0;
    let prevIn = startIn;
    let prevEnd = end;
    const move = (ev: PointerEvent) => {
      const dt = ((ev.clientX - startX) / rect.width) * tlDur;
      if (part === "l") {
        const rawIn = startIn + dt;
        const minIn = vMax !== null ? Math.max(0, end - vMax) : 0;
        let ni = clampNum(rawIn, minIn, end - 0.05);
        if (tlSnap) {
          const s = tlSnapAdjust(rawIn, prevIn, cands, snapThresh);
          if (s !== null) ni = clampNum(s, minIn, end - 0.05);
        }
        prevIn = rawIn;
        patchItem(sceneId, item.id, { inPoint: ni, len: Math.max(0.05, end - ni) } as Partial<Item>);
      } else if (part === "r") {
        const rawEnd = end + dt;
        const maxEnd = vMax !== null ? startIn + vMax : 7200;
        let ne = clampNum(rawEnd, startIn + 0.05, maxEnd);
        if (tlSnap) {
          const s = tlSnapAdjust(rawEnd, prevEnd, cands, snapThresh);
          if (s !== null) ne = clampNum(s, startIn + 0.05, maxEnd);
        }
        prevEnd = rawEnd;
        patchItem(sceneId, item.id, { len: Math.max(0.05, ne - startIn) } as Partial<Item>);
      } else {
        const rawIn = startIn + dt;
        let ni = clampNum(rawIn, 0, 7200);
        if (tlSnap) {
          const rawEnd = rawIn + startLen;
          const s1 = tlSnapAdjust(rawIn, prevIn, cands, snapThresh);
          const s2 = tlSnapAdjust(rawEnd, prevEnd, cands, snapThresh);
          if (s1 !== null && s2 !== null) ni = clampNum(rawIn + (Math.abs(s1 - rawIn) <= Math.abs(s2 - rawEnd) ? s1 - rawIn : s2 - rawEnd), 0, 7200);
          else if (s1 !== null) ni = clampNum(s1, 0, 7200);
          else if (s2 !== null) ni = clampNum(rawIn + (s2 - rawEnd), 0, 7200);
        }
        prevIn = rawIn;
        prevEnd = rawIn + startLen;
        patchItem(sceneId, item.id, { inPoint: ni } as Partial<Item>);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function splitTiming() {
    if (!selected || !selectedInfo) return;
    const inP = selected.inPoint ?? 0;
    const total = (selected.len ?? 0) > 0 ? (selected.len as number) : Math.max(1, duration - inP);
    const half = total / 2;
    const second = cloneWithNewIds(selected);
    second.inPoint = inP + half;
    second.len = half;
    if (second.type === "video") second.srcOffset = (((selected as unknown as { srcOffset?: number }).srcOffset ?? 0) + half);
    patchSelected({ len: half });
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (s.id !== selectedInfo.scene.id) return s;
        const items = [...s.items];
        const idx = items.findIndex((i) => i.id === selected.id);
        items.splice(idx + 1, 0, second as Item);
        return { ...s, items };
      }),
    }));
    pushLog("Klip ikiye bölündü (zamanlama pencereleri yarılandı).", "ok", "timing");
  }

  function patchSelectedFx(patch: Partial<SceneEffect>) {
    if (!selected || !selectedFx) return;
    patchSelected({
      effects: (selected.effects ?? []).map((e) => (e.id === selectedFx.fxId ? { ...e, ...patch } : e)),
    });
  }

  function captionAudioKey(): string {
    return `${audioPath ?? audioName ?? "audio"}|${engineRef.current.duration.toFixed(2)}`;
  }
  function stripStaleCaptions(key: string) {
    const strip = (f: SceneEffect) => (f.type === "captions" && f.captionAudioKey && f.captionAudioKey !== key ? { ...f, captions: undefined, captionAudioKey: undefined } : f);
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => ({
        ...s,
        effects: (s.effects ?? []).map(strip),
        items: s.items.map((it) => ({ ...it, effects: (it.effects ?? []).map(strip) })),
      })),
    }));
  }
  async function runCaptionsTranscribe(patch: (p: Partial<SceneEffect>) => void, lang: string) {
    const eng = engineRef.current;
    if (!eng.loaded) { pushToast("Load a song first — captions are generated from the song audio."); return; }
    const audio = eng.getMono16k();
    if (!audio) { pushToast("No audio to transcribe yet."); return; }
    setCapBusy("transcribing");
    pushLog("Captions: transcribing with Whisper medium…");
    try {
      const cues = await transcribeCaptions(audio, lang);
      patch({ captions: cues, captionAudioKey: captionAudioKey() });
      pushToast(`Captions ready — ${cues.length} lines`);
      pushLog(`Captions hazır: ${cues.length} satır`, "ok", "effect");
    } catch (err) {
      pushLog(`Captions başarısız: ${String(err)}`, "error", "effect");
      pushToast("Caption transcription failed — details in the Debug log");
    } finally { setCapBusy(""); }
  }
  async function downloadWhisperModel() {
    setCapBusy("downloading");
    setCapModal({ stage: "download", pct: 0, file: "", msg: "" });
    try {
      await loadWhisperModel((p) => setCapModal((m) => (m ? { ...m, stage: "download", pct: Math.round(p.pct), file: p.file } : m)));
      setCapModelReady(true);
      pushToast("Whisper medium model downloaded");
      const pend = capPendingRef.current;
      capPendingRef.current = null;
      setCapModal(null);
      setCapBusy("");
      if (pend) void runCaptionsTranscribe(pend.patch, pend.lang);
    } catch (err) {
      setCapBusy("");
      setCapModal({ stage: "error", pct: 0, file: "", msg: String(err) });
      pushLog(`Whisper model indirilemedi: ${String(err)}`, "error", "effect");
    }
  }
  async function ensureCaptions(patch: (p: Partial<SceneEffect>) => void, lang: string) {
    if (capBusy) return;
    if (!engineRef.current.loaded) { pushToast("Load a song first — captions are generated from the song audio."); return; }
    const cached = await isWhisperModelCached().catch(() => false);
    setCapModelReady(cached);
    if (!cached) {
      capPendingRef.current = { patch, lang };
      setCapModal({ stage: "warn", pct: 0, file: "", msg: "" });
      return;
    }
    void runCaptionsTranscribe(patch, lang);
  }

  // Efekt listesinde mouse ile sırala (ok düğmesi yok — satırı yukarı/aşağı sürükle)
  const [fxReorder, setFxReorder] = useState<{ id: string; dy: number } | null>(null);
  const [fxCardTab, setFxCardTab] = useState<"effect" | "audio" | "timing">("effect");
  const [stemGain, setStemGain] = useState(1);
  const [stemMuted, setStemMuted] = useState(false);
  const [stemStart, setStemStart] = useState(0);
  const [stemSolo, setStemSolo] = useState(false);
  const [collapsedSecs, setCollapsedSecs] = useState<Record<string, boolean>>({});
  const [openMotionId, setOpenMotionId] = useState<string | null>(null);
  const [splineTarget, setSplineTarget] = useState<null | { kind: "item" | "layerFx" | "sceneFx"; sceneId?: string; itemId?: string; fxId?: string; motionId: string }>(null);
  const [motionMenuFor, setMotionMenuFor] = useState<{ target: "item" | "fx"; x: number; y: number } | null>(null);

  function patchFxById(itemId: string, fxId: string, patch: Partial<SceneEffect>) {
    const info = findItem(itemId);
    if (!info) return;
    patchItem(info.scene.id, itemId, {
      effects: (info.item.effects ?? []).map((e) => (e.id === fxId ? { ...e, ...patch } : e)),
    } as Partial<Item>);
  }

  function onFxClipDown(e: React.PointerEvent<HTMLDivElement>, fx: SceneEffect, edge: boolean, sceneId?: string) {
    e.stopPropagation();
    if ((!sceneId && !selected) || tlDur <= 0) return;
    const track = e.currentTarget.closest(".tl-track");
    const rect = track?.getBoundingClientRect();
    if (!track || !rect || rect.width <= 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startIn = fx.inPoint ?? 0;
    const startLen = (fx.len ?? 0) > 0 ? (fx.len as number) : Math.max(0.2, tlDur - startIn);
    const patchFx = (p: Partial<SceneEffect>) => {
      if (sceneId) patchSceneFx(sceneId, fx.id, p);
      else if (selected) patchFxById(selected.id, fx.id, p);
    };
    if (bladeMode) {
      const t = clampNum(((e.clientX - rect.left) / rect.width) * tlDur, 0, tlDur);
      const end = startIn + startLen;
      if (t > startIn + 0.05 && t < end - 0.05) {
        const second = cloneWithNewIds(fx);
        second.inPoint = t;
        second.len = end - t;
        patchFx({ len: t - startIn });
        if (sceneId) {
          setProject((pr) => ({ ...pr, scenes: pr.scenes.map((s) => (s.id !== sceneId ? s : { ...s, effects: [...(s.effects ?? []), second] })) }));
        } else if (selected) {
          patchSelected({ effects: [...(selected.effects ?? []), second] });
        }
        pushLog(`Efekt bölündü: ${fx.name} @ ${fmt(t)}`, "ok", "timeline");
      }
      return;
    }
    const candsFx = tlSnap ? tlSnapCandidates(`f:${fx.id}`) : [];
    const snapThreshFx = rect.width > 0 ? (10 / rect.width) * tlDur : 0;
    const endFx2 = startIn + startLen;
    let prevInFx = startIn;
    let prevEndFx = endFx2;
    const move = (ev: PointerEvent) => {
      const dt = ((ev.clientX - startX) / rect.width) * tlDur;
      if (edge) {
        const rawEnd = endFx2 + dt;
        let ne = clampNum(rawEnd, startIn + 0.05, 7200);
        if (tlSnap) {
          const s = tlSnapAdjust(rawEnd, prevEndFx, candsFx, snapThreshFx);
          if (s !== null) ne = clampNum(s, startIn + 0.05, 7200);
        }
        prevEndFx = rawEnd;
        patchFx({ len: Math.max(0.05, ne - startIn) });
      } else {
        const rawIn = startIn + dt;
        let ni = clampNum(rawIn, 0, 7200);
        if (tlSnap) {
          const rawEnd = rawIn + startLen;
          const s1 = tlSnapAdjust(rawIn, prevInFx, candsFx, snapThreshFx);
          const s2 = tlSnapAdjust(rawEnd, prevEndFx, candsFx, snapThreshFx);
          if (s1 !== null && s2 !== null) ni = clampNum(rawIn + (Math.abs(s1 - rawIn) <= Math.abs(s2 - rawEnd) ? s1 - rawIn : s2 - rawEnd), 0, 7200);
          else if (s1 !== null) ni = clampNum(s1, 0, 7200);
          else if (s2 !== null) ni = clampNum(rawIn + (s2 - rawEnd), 0, 7200);
        }
        prevInFx = rawIn;
        prevEndFx = rawIn + startLen;
        patchFx({ inPoint: ni });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function onFxRowDragDown(e: React.PointerEvent<HTMLDivElement>, fxId: string) {
    if ((e.target as HTMLElement).closest("button.icon-btn")) return;
    if (!selected) return;
    let order = [...(selected.effects ?? [])];
    const startY = e.clientY;
    const startIndex = order.findIndex((f) => f.id === fxId);
    if (startIndex < 0) return;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 4) return;
      moved = true;
      setFxReorder({ id: fxId, dy });
      const target = Math.max(0, Math.min(order.length - 1, startIndex + Math.round(dy / 30)));
      const curIndex = order.findIndex((f) => f.id === fxId);
      if (target !== curIndex) {
        const next = [...order];
        const [it] = next.splice(curIndex, 1);
        next.splice(target, 0, it);
        order = next;
        patchSelected({ effects: next });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setFxReorder(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function setParamReact(
    key: SpectrumParam,
    binding: { feature: AudioFeatureName; min?: number; max?: number } | undefined,
  ) {
    if (!selected || selected.type !== "spectrum") return;
    const next = { ...(selected.paramReacts ?? {}) };
    if (binding) next[key] = binding;
    else delete next[key];
    patchSelected({ paramReacts: next });
  }

  function toggleParamReact(key: SpectrumParam, defMin: number, defMax: number) {
    if (!selected || selected.type !== "spectrum") return;
    if (selected.paramReacts?.[key]) setParamReact(key, undefined);
    else setParamReact(key, { feature: "bass", min: defMin, max: defMax });
  }

  function baseValueForSetting(setting: string): number {
    if (selected) {
      const v = (selected as unknown as Record<string, unknown>)[setting];
      if (typeof v === "number") return v;
    }
    const defaults: Record<string, number> = {
      opacity: 1, scale: 1, glowSize: 1, sensitivity: 1, intensity: 1, roundness: 0.35, glow: 18, hue: 0,
    };
    return defaults[setting] ?? 0;
  }

  function boundsFor(setting: string, base: number, amount: number): { min: number; max: number } {
    const scaleAmt = REACTION_SCALES[setting] ?? 0.5;
    let mn = base - amount * scaleAmt;
    let mx = base + amount * scaleAmt;
    if (setting === "opacity") { mn = clamp01(mn); mx = clamp01(mx); }
    if (setting === "scale" || setting === "glowSize" || setting === "sensitivity") mn = Math.max(0.05, mn);
    if (setting === "intensity") mn = Math.max(0, mn);
    return { min: mn, max: mx };
  }

  function setItemReaction(setting: string, binding: ReactorBinding | undefined) {
    if (!selected) return;
    if (PARAM_SETTINGS.includes(setting as SpectrumParam)) {
      setParamReact(setting as SpectrumParam, binding);
    } else {
      setReactor(setting as AnimProp, binding);
    }
  }

  function addReactionPreset(p: ReactionPreset) {
    if (!selected) return;
    const setting = p.setting === "glow" && selected.type !== "spectrum" ? "opacity" : p.setting;
    const base = baseValueForSetting(setting);
    const { min, max } = boundsFor(setting, base, p.amount);
    setItemReaction(setting, { feature: p.feature, curve: p.curve, amount: p.amount, base, enabled: true, min, max });
    const id = `${PARAM_SETTINGS.includes(setting as SpectrumParam) ? "param" : "prop"}:${setting}`;
    setOpenReactions((o) => ({ ...o, [id]: true }));
    pushLog(`Reaksiyon eklendi: ${p.name} → ${PARAM_LABELS[setting as SpectrumParam] ?? ANIM_LABELS[setting as AnimProp] ?? setting}`, "ok", "reactor");
  }

  function changeReactionSetting(entry: { setting: string; binding: ReactorBinding }, newSetting: string) {
    const b = entry.binding;
    const amt = b.amount ?? 0.3;
    const base = baseValueForSetting(newSetting);
    const { min, max } = boundsFor(newSetting, base, amt);
    setItemReaction(entry.setting, undefined);
    setItemReaction(newSetting, { ...b, base, min, max });
    const id = `${PARAM_SETTINGS.includes(newSetting as SpectrumParam) ? "param" : "prop"}:${newSetting}`;
    setOpenReactions((o) => ({ ...o, [id]: true }));
  }

  function renderReactionCard(
    entry: { id: string; setting: string; label: string; binding: ReactorBinding },
    opts: {
      settingsOptions: { value: string; label: string }[];
      onSetting: (s: string) => void;
      onBinding: (b: ReactorBinding) => void;
      onRemove: () => void;
    },
  ) {
    const b = entry.binding;
    const enabled = b.enabled !== false;
    const open = !!openReactions[entry.id];
    const sourceLabel =
      b.feature === "beat" ? "Song · Beat"
      : b.feature === "hits" ? "Hits"
      : b.feature === "level" ? "Whole mix"
      : AUDIO_FEATURE_LABELS[b.feature];
    return (
      <div key={entry.id} className="reaction-card">
        <div className="reaction-head">
          <button className="icon-btn" onClick={() => setOpenReactions((o) => ({ ...o, [entry.id]: !open }))}>
            {open ? "▾" : "▸"}
          </button>
          <span className="reaction-title">{entry.label}</span>
          <span className="muted small">• {sourceLabel}</span>
          <span style={{ flex: 1 }} />
          <ReactionMeter historyRef={featureHistoryRef} feature={b.feature} enabled={enabled} />
          <button
            className={`switch-btn ${enabled ? "on" : ""}`}
            role="switch"
            aria-checked={enabled}
            title={enabled ? "Reaksiyon açık" : "Reaksiyon kapalı"}
            onClick={() => opts.onBinding({ ...b, enabled: !enabled })}
          >
            <span className="switch-knob" />
          </button>
        </div>
        {open && (
          <div>
            <label className="ctl-row">
              <span className="ctl-label">Setting</span>
              <select className="text-input" value={entry.setting} onChange={(e) => opts.onSetting(e.target.value)}>
                {opts.settingsOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="ctl-row">
              <span className="ctl-label">Listens to</span>
              <select className="text-input" value={b.feature}
                onChange={(e) => opts.onBinding({ ...b, feature: e.target.value as AudioFeatureName })}>
                <option value="level">Whole mix</option>
                <option value="beat">Song beat grid</option>
                <option value="hits">Hits</option>
                <option value="bass">Bass</option>
                <option value="low">Low (30–500 Hz)</option>
                <option value="mid">Mid</option>
                <option value="high">High</option>
                <option value="rms">RMS</option>
              </select>
            </label>
            <label className="ctl-row">
              <span className="ctl-label">Follows</span>
              <select className="text-input" value={b.curve ?? "linear"}
                onChange={(e) => opts.onBinding({ ...b, curve: e.target.value as ReactorBinding["curve"] })}>
                <option value="linear">Envelope (doğrudan)</option>
                <option value="pulse">Pulse (darbe)</option>
                <option value="smooth">Smooth (yumuşak)</option>
              </select>
            </label>
            <PillSlider label="Amount" value={Math.round((b.amount ?? 0.3) * 100)} min={0} max={100} step={1}
              display={`${Math.round((b.amount ?? 0.3) * 100)}%`}
              onChange={(v) => {
                const amt = v / 100;
                const base = b.base ?? baseValueForSetting(entry.setting);
                const { min, max } = boundsFor(entry.setting, base, amt);
                opts.onBinding({ ...b, amount: amt, base, min, max });
              }} />
            <div style={{ textAlign: "right" }}>
              <button className="icon-btn" onClick={opts.onRemove}>🗑 Remove</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function setReactor(prop: AnimProp, binding: ReactorBinding | undefined) {
    if (!selected) return;
    const reactors = { ...(selected.reactors ?? {}) };
    if (binding) reactors[prop] = binding;
    else delete reactors[prop];
    patchSelected({ reactors });
  }

  function defaultBinding(prop: AnimProp): ReactorBinding {
    if (!selected) return { feature: "bass", min: 0, max: 1 };
    if (prop === "opacity") return { feature: "bass", min: 0.25, max: 1 };
    if (prop === "scale") return { feature: "bass", min: 0.85, max: 1.3 };
    if (prop === "rotation") return { feature: "bass", min: -18, max: 18 };
    const base = (selected as unknown as Record<string, number>)[prop] ?? 0.5;
    return { feature: "bass", min: base - 0.08, max: base + 0.08 };
  }

  // ---------- Export ----------
  function loudestRange(): { start: number; end: number } {
    const dur = duration;
    if (dur <= 0) return { start: 0, end: 0 };
    if (dur <= 30) return { start: 0, end: dur };
    const peaks = engineRef.current.getPeaks(600);
    const win = Math.max(1, Math.round((30 / dur) * peaks.length));
    let bestI = 0;
    let bestSum = -1;
    for (let i = 0; i + win <= peaks.length; i++) {
      let s = 0;
      for (let j = i; j < i + win; j++) s += peaks[j] ?? 0;
      if (s > bestSum) { bestSum = s; bestI = i; }
    }
    return { start: (bestI / peaks.length) * dur, end: Math.min(dur, ((bestI + win) / peaks.length) * dur) };
  }

  function exportRangeFor(mode: "all" | "range" | "loudest"): { start: number; end: number } {
    if (mode === "range") {
      const start = Math.max(0, rangeIn ?? 0);
      const end = Math.min(duration || start + 0.1, rangeOut ?? duration);
      return end > start ? { start, end } : { start: 0, end: duration };
    }
    if (mode === "loudest") return loudestRange();
    return { start: 0, end: duration };
  }

  async function startExport() {
    const engine = engineRef.current;
    if (exporting) return;
    if (engine.playing) { engine.pause(); setIsPlaying(false); isPlayingRef.current = false; }
    setExporting(true);
    exportingRef.current = true;
    setProgress(null);
    setExportDone(null);
    setExportDoneUrl(null);
    exportCancelRef.current = false;
    pushLog("Export başlıyor…");
    try {
      const range = exportRangeFor(expRangeMode);
      const settings: ExportSettings = { ...exp, rangeStart: range.start, rangeEnd: range.end };
      const outputPath = await defaultOutputPath(settings);
      // Şarkı yoksa ilk sesli video klibinin sesini export'a bağla (ses, klip başlangıcına göre kaydırılır)
      let effAudioPath = audioPath;
      let effAudioStart: number | undefined;
      if (!effAudioPath && isTauri) {
        const vit = project.scenes.flatMap((s) => s.items).find((i) => i.type === "video" && (i as unknown as { sourcePath?: string }).sourcePath);
        const vsp = vit ? (vit as unknown as { sourcePath?: string }).sourcePath : undefined;
        if (vit && vsp) {
          try {
            const { invoke } = await import("@tauri-apps/api/core");
            let mp3 = extractedCacheRef.current.get(vsp);
            if (!mp3) {
              mp3 = await invoke<string>("extract_video_audio", { path: vsp });
              extractedCacheRef.current.set(vsp, mp3);
            }
            effAudioPath = mp3;
            effAudioStart = Math.max(0, range.start - (vit.inPoint ?? 0));
            pushLog("Video sesi export'a eklendi");
          } catch (err) {
            pushLog(`Video sesi export'a eklenemedi: ${String(err)}`);
          }
        }
      }
      // Çoklu iz: özellik karışımı + Rust tarafında amix
      const trkList = [...tracksRef.current.values()];
      const useMulti = trkList.length > 1;
      const featureTracks = useMulti ? trkList.map((t) => ({ engine: t.engine, start: t.start, duration: t.duration })) : undefined;
      const muxTracks = useMulti
        ? trkList.filter((t) => t.path).map((t) => ({
            path: t.path as string,
            trimStart: Math.max(0, range.start - t.start),
            delay: Math.max(0, t.start - range.start),
            gain: t.muted ? 0 : t.gain,
          }))
        : undefined;
      if (useMulti) pushLog(`Çoklu ses export: ${muxTracks!.length} iz karıştırılacak${trkList.some((t) => !t.path) ? " (dosyasız izler atlandı)" : ""}`);
      const result = await renderExport({
        scenes: project.scenes,
        projectWidth: project.width,
        projectHeight: project.height,
        videos: videosRef.current,
        engine,
        settings,
        audioPath: useMulti ? null : effAudioPath,
        audioStartOverride: effAudioStart,
        audioTracks: muxTracks,
        featureTracks,
        images: imagesRef.current,
        outputPath,
        bg: project.bg ?? null,
        onProgress: (done, total) => setProgress({ done, total }),
        onLog: (m) => pushLog(m),
        isCancelled: () => exportCancelRef.current,
      });
      pushLog(`Bitti (${result.encoderNote})`, "ok", "export");
      pushLog(`Dosya: ${result.outputPath}`, "ok", "export");
      setExportDone({
        path: result.outputPath,
        meta: `${result.frames} kare · ${exp.width}×${exp.height} · ${exp.fps} fps · ${fmt(range.end - range.start)}`,
        encoderNote: result.encoderNote,
      });
      try {
        const { convertFileSrc } = await import("@tauri-apps/api/core");
        setExportDoneUrl(convertFileSrc(result.outputPath));
      } catch { setExportDoneUrl(null); }
    } catch (err) {
      if (err instanceof Error && err.message === "cancelled") pushLog("Export iptal edildi.", "warn", "export");
      else pushLog(`Export hatası: ${err instanceof Error ? err.message : String(err)}`, "error", "export");
    } finally {
      setExporting(false);
      exportingRef.current = false;
      setProgress(null);
    }
  }

  // Timeline scrub: bas + sürükle = zaman kaydır, bırak = kaldığın yerden çal.
  // Zaman alanı dalga formu canvas'ının rect'i (118px etiket kayması yok).
  const scrubRef = useRef<{ active: boolean; wasPlaying: boolean } | null>(null);

  function tlTimeRatio(clientX: number): number | null {
    const el = waveRef.current;
    if (!el || tlDur <= 0) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0) return null;
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  }

  /** Timeline snap adayları: diğer kliplerin baş/son kenarları + zaman 0 + playhead. */
  function tlSnapCandidates(excludeKey: string): number[] {
    const out: number[] = [0, playheadNow()];
    for (const lane of tlLanes) {
      for (const c of lane.clips) {
        const key = c.item ? `i:${c.item.id}` : c.fx ? `f:${c.fx.id}` : "stem";
        if (key === excludeKey) continue;
        out.push(c.start, c.end);
      }
    }
    return out;
  }

  /** Süpürmeli kenar snap'i: segment [prev,raw] adayı içeriyorsa aday döner, yoksa null. */
  function tlSnapAdjust(raw: number, prev: number | undefined, cands: number[], thresh: number): number | null {
    if (!cands.length || thresh <= 0) return null;
    const lo = prev == null ? raw : Math.min(prev, raw);
    const hi = prev == null ? raw : Math.max(prev, raw);
    let best: number | null = null;
    let bd = Infinity;
    for (const c of cands) {
      const d = c < lo ? lo - c : c > hi ? c - hi : 0;
      if (d < thresh && d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /** Transform sürükleme hedefi: mouse'un altındaki lane'de kesim/kenar/orta noktasını snap'li bulur. */
  function trDropTarget(clientX: number, clientY: number) {
    const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const trackEl = hit?.closest?.(".tl-track") as HTMLElement | null;
    if (!trackEl || tlDur <= 0) return null;
    const lane = tlLanes.find((l) => l.id === trackEl.dataset.track);
    if (!lane) return null;
    const tr = trackEl.getBoundingClientRect();
    if (tr.width <= 0) return null;
    const rawT = clampNum(((clientX - tr.left) / tr.width) * tlDur, 0, tlDur);
    const cands: number[] = [0, playheadNow()];
    for (const c of lane.clips) cands.push(c.start, c.end);
    const thresh = tlSnap ? (12 / tr.width) * tlDur : 0;
    let snapT = rawT;
    let bestD = Infinity;
    for (const c of cands) {
      const d = Math.abs(c - rawT);
      if (d < thresh && d < bestD) { bestD = d; snapT = c; }
    }
    const snapped = bestD < thresh;
    let clip = lane.clips.find((c) => Math.abs(c.start - snapT) < 1e-6 && snapped)
      ?? lane.clips.find((c) => Math.abs(c.end - snapT) < 1e-6 && snapped)
      ?? lane.clips.find((c) => rawT >= c.start && rawT <= c.end)
      ?? null;
    let kind: "start" | "end" | "mid" = "mid";
    if (clip && snapped && Math.abs(clip.start - snapT) < 1e-6) kind = "start";
    else if (clip && snapped && Math.abs(clip.end - snapT) < 1e-6) kind = "end";
    return { lane, clip, rawT, t: snapT, snapped, kind };
  }

  function applyTransitionDrop(defId: string, tgt: NonNullable<ReturnType<typeof trDropTarget>>) {
    const lbl = TRANSITION_DEFS.find((d) => d.id === defId)?.label ?? defId;
    const dur = 1.2;
    const trType = defId as NonNullable<Item["transitionIn"]>["type"];
    const c = tgt.clip;
    if (!c) { pushToast("Transition: drop onto a clip or a cut"); return; }
    if (!c.item) { pushToast("Transitions apply to visual clips, not effect clips"); return; }
    if (tgt.kind === "start") {
      patchItem(c.sceneId, c.item.id, { transitionIn: { type: trType, dur } } as Partial<Item>);
      pushToast(`${lbl} transition applied at ${c.item.name}'s start`);
    } else if (tgt.kind === "end") {
      const next = tgt.lane.clips.find((x) => x.item && x.item.id !== c.item!.id && Math.abs(x.start - c.end) < 1e-6);
      if (next?.item) {
        patchItem(next.sceneId, next.item.id, { transitionIn: { type: trType, dur } } as Partial<Item>);
        pushToast(`${lbl} transition applied at the cut`);
      } else {
        pushToast("Transition: no clip after that cut");
      }
    } else {
      // Ortaya bırakma: klibi kes, transition yeni parçanın başına uygulanır
      splitItemAtTime(c.sceneId, c.item, tgt.rawT);
      const srcId = c.item.id;
      const srcName = c.item.name;
      setProject((p) => ({
        ...p,
        scenes: p.scenes.map((s) => (s.id !== c.sceneId ? s : {
          ...s,
          items: s.items.map((i) => (Math.abs((i.inPoint ?? 0) - tgt.rawT) < 0.01 && i.name === srcName && i.id !== srcId ? { ...i, transitionIn: { type: trType, dur } } : i)),
        })),
      }));
      pushToast(`${lbl} transition applied mid-clip`);
    }
  }

  /** Blade hedefi: mouse'un altındaki lane'in (klip gövdesi fark etmez) o anda denk geldiği klibi bulur.
   *  Böylece lane'in üst/alt boşluklarında da önizleme + kesim çalışır (yalnızca klip gövdesi değil). */
  function bladeTargetAt(clientX: number, clientY: number) {
    const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const trackEl = hit?.closest?.(".tl-track") as HTMLElement | null;
    if (!trackEl || tlDur <= 0) return null;
    const lane = tlLanes.find((l) => l.id === trackEl.dataset.track);
    if (!lane) return null;
    const tr = trackEl.getBoundingClientRect();
    if (tr.width <= 0) return null;
    const t = ((clientX - tr.left) / tr.width) * tlDur;
    const idx = lane.clips.findIndex((c) => t >= c.start && t <= c.end);
    if (idx < 0) return null;
    const clipEl = trackEl.querySelectorAll(".clip")[idx] as HTMLElement | undefined;
    const contentEl = tlScrollRef.current?.firstElementChild as HTMLElement | null;
    if (!clipEl || !contentEl) return null;
    const r = clipEl.getBoundingClientRect();
    const crect = contentEl.getBoundingClientRect();
    return { clip: lane.clips[idx], t, cutX: clientX - crect.left, top: r.top - crect.top, height: r.height, left: r.left - crect.left, width: r.width };
  }

  const onTlPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tlDur <= 0) return;
    const tgt = e.target as HTMLElement;
    // Düğme/editör/keyframe üstünde scrub yapma (onlar kendi işini yapsın)
    if (tgt.closest("button, input, select, textarea, .kf-bar, .kf-editor, .fx-clip, .stem-clip")) return;
    // Blade modu: lane'in herhangi bir yerinde (klip üstü dahil) tıklanan klibi kes
    if (bladeMode) {
      const bt = bladeTargetAt(e.clientX, e.clientY);
      if (bt && (bt.clip.item || bt.clip.fx)) {
        e.preventDefault();
        const c = bt.clip;
        if (c.item) {
          splitItemAtTime(c.sceneId, c.item, bt.t);
        } else if (c.fx) {
          const fx = c.fx;
          const startIn = fx.inPoint ?? 0;
          const endFx = startIn + ((fx.len ?? 0) > 0 ? (fx.len as number) : Math.max(0.2, tlDur - startIn));
          if (bt.t > startIn + 0.05 && bt.t < endFx - 0.05) {
            const second = cloneWithNewIds(fx);
            second.inPoint = bt.t;
            second.len = endFx - bt.t;
            const scFx = project.scenes.find((s) => (s.effects ?? []).some((f) => f.id === fx.id));
            if (scFx) {
              patchSceneFx(scFx.id, fx.id, { len: bt.t - startIn });
              setProject((pr) => ({ ...pr, scenes: pr.scenes.map((s) => (s.id !== scFx.id ? s : { ...s, effects: [...(s.effects ?? []), second] })) }));
            } else {
              for (const s of project.scenes) {
                const owner = s.items.find((it) => (it.effects ?? []).some((f) => f.id === fx.id));
                if (owner) {
                  patchItem(s.id, owner.id, { effects: [...(owner.effects ?? []).map((f) => (f.id === fx.id ? { ...f, len: bt.t - startIn } : f)), second] } as Partial<Item>);
                  break;
                }
              }
            }
            pushLog(`Efekt bölündü: ${fx.name} @ ${fmt(bt.t)}`, "ok", "timeline");
          }
        }
        return;
      }
    }
    const ratio = tlTimeRatio(e.clientX);
    if (ratio === null) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yok say */ }
    const wasPlaying = engineRef.current.playing;
    if (wasPlaying) engineRef.current.pause();
    scrubRef.current = { active: true, wasPlaying };
    seekTo(ratio * tlDur);
  };

  const updateBladeHover = (clientX: number, clientY: number) => {
    if (!bladeMode) return;
    const scrollEl = tlScrollRef.current;
    const contentEl = scrollEl?.firstElementChild as HTMLElement | null;
    if (!contentEl) return;
    const crect = contentEl.getBoundingClientRect();
    const bt = bladeTargetAt(clientX, clientY);
    if (bt) {
      setBladeHover({ cx: clientX, cy: clientY, cutX: bt.cutX, top: bt.top, height: bt.height, left: bt.left, width: bt.width, clip: true });
    } else {
      setBladeHover((h) => ({ cx: clientX, cy: clientY, cutX: clientX - crect.left, top: h?.top ?? 0, height: h?.height ?? 0, left: h?.left ?? 0, width: h?.width ?? 0, clip: false }));
    }
  };

  const onTlPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (bladeMode) updateBladeHover(e.clientX, e.clientY);
    if (!scrubRef.current?.active) return;
    const ratio = tlTimeRatio(e.clientX);
    if (ratio === null) return;
    seekTo(ratio * tlDur);
  };

  const onTlPointerUp = () => {
    const s = scrubRef.current;
    scrubRef.current = null;
    if (s?.wasPlaying && engineRef.current.loaded) {
      engineRef.current.play();
      isPlayingRef.current = engineRef.current.playing;
      setIsPlaying(engineRef.current.playing);
    }
  };

  const progressPct = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  const expAspectKey: "16:9" | "9:16" | "1:1" | "4:5" = (() => {
    const r = exp.width / Math.max(1, exp.height);
    if (Math.abs(r - 1) < 0.03) return "1:1";
    if (Math.abs(r - 0.8) < 0.03) return "4:5";
    if (r < 0.9) return "9:16";
    return "16:9";
  })();
  const expTier = (() => {
    const short = Math.min(exp.width, exp.height);
    const tiers = [720, 1080, 1440, 2160];
    return tiers.reduce((a, b) => (Math.abs(b - short) < Math.abs(a - short) ? b : a), 720);
  })();
  function expDimsFor(aspect: "16:9" | "9:16" | "1:1" | "4:5", tier: number): { width: number; height: number } {
    const even = (v: number) => Math.round(v / 2) * 2;
    if (aspect === "9:16") return { width: tier, height: even((tier * 16) / 9) };
    if (aspect === "1:1") return { width: tier, height: tier };
    if (aspect === "4:5") return { width: tier, height: even(tier * 1.25) };
    return { width: even((tier * 16) / 9), height: tier };
  }
  const expRangeNow = exportRangeFor(expRangeMode);
  const spectrumStops: string[] =
    selected?.type === "spectrum"
      ? selected.colors && selected.colors.length >= 2
        ? selected.colors
        : [selected.colorA, selected.colorB]
      : [];
  const itemReactionEntries: { id: string; setting: string; label: string; binding: ReactorBinding }[] = selected
    ? [
        ...Object.entries(selected.reactors ?? {}).filter(([, b]) => b).map(([k, b]) => ({
          id: `prop:${k}`, setting: k, label: ANIM_LABELS[k as AnimProp] ?? k, binding: b as ReactorBinding,
        })),
        ...(selected.type === "spectrum"
          ? Object.entries(selected.paramReacts ?? {}).filter(([, b]) => b).map(([k, b]) => ({
              id: `param:${k}`, setting: k, label: PARAM_LABELS[k as SpectrumParam] ?? k, binding: b as ReactorBinding,
            }))
          : []),
      ]
    : [];
  const sceneReactionEntries: { id: string; setting: string; label: string; binding: ReactorBinding }[] =
    activeScene?.reactors?.opacity
      ? [{ id: "scene:opacity", setting: "opacity", label: "Opaklık", binding: activeScene.reactors.opacity }]
      : [];
  
  const selectedFxObj =
    selected && selectedFx?.itemId === selected.id
      ? selected.effects?.find((e) => e.id === selectedFx.fxId)
      : undefined;
  const selectedSceneFxObj = selectedSceneFx
    ? project.scenes.find((s) => s.id === selectedSceneFx.sceneId)?.effects?.find((e) => e.id === selectedSceneFx.fxId)
    : undefined;
  function patchSelectedSceneFx(patch: Partial<import("./types").SceneEffect>) {
    if (!selectedSceneFx) return;
    patchSceneFx(selectedSceneFx.sceneId, selectedSceneFx.fxId, patch);
  }
  // Düz katman listesi (referans: çizim sırasının tersi, üstte en öndeki)
  interface LayerRow { list: "items" | "fx" | "layerfx"; sceneId: string; item?: Item; fx?: SceneEffect; itemId?: string }
  const layerRows: LayerRow[] = (() => {
    const rows: LayerRow[] = [];
    for (const scene of project.scenes) {
      for (const item of scene.items) {
        // Katman efektleri katmanın ALTINDA listelenir (sonradan eklenen en altta görünür)
        const fxList = item.effects ?? [];
        for (let fi = fxList.length - 1; fi >= 0; fi--) rows.push({ list: "layerfx", sceneId: scene.id, item, itemId: item.id, fx: fxList[fi] });
        rows.push({ list: "items", sceneId: scene.id, item });
      }
      for (const fx of scene.effects ?? []) rows.push({ list: "fx", sceneId: scene.id, fx });
    }
    return rows.reverse();
  })();
  function rowTimeText(it: Item): string {
    const inP = it.inPoint ?? 0;
    const end = (it.len ?? 0) > 0 ? inP + (it.len as number) : duration;
    return `${fmt(inP)}–${fmt(end)}`;
  }
  function fxTimeText(fx: SceneEffect): string {
    const inP = fx.inPoint ?? 0;
    const end = (fx.len ?? 0) > 0 ? inP + (fx.len as number) : duration;
    return `${fmt(inP)}–${fmt(end)}`;
  }
  const eyeSvg = (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>);
  const eyeOffSvg = (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3l18 18" /><path d="M10.6 5.2C11 5.1 11.5 5 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.9C3.8 9.1 2 12 2 12s3.5 7 10 7c1.5 0 2.9-.4 4.1-1" /></svg>);
  const lockSvg = (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>);
  const unlockSvg = (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.7-1.5" /></svg>);
  const trashSvg = (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>);
  const fxIco = (ch: React.ReactNode) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", display: "block" }}>{ch}</svg>
  );
  const FX_ICONS: Record<string, React.ReactNode> = {
    bloom: fxIco(<><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" /><line x1="12" y1="3" x2="12" y2="6.8" /><line x1="12" y1="17.2" x2="12" y2="21" /><line x1="3" y1="12" x2="6.8" y2="12" /><line x1="17.2" y1="12" x2="21" y2="12" /><line x1="5.6" y1="5.6" x2="8.3" y2="8.3" /><line x1="15.7" y1="15.7" x2="18.4" y2="18.4" /><line x1="18.4" y1="5.6" x2="15.7" y2="8.3" /><line x1="8.3" y1="15.7" x2="5.6" y2="18.4" /></>),
    vignette: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.5" /><ellipse cx="12" cy="12" rx="6" ry="5" /><path d="M3 8a5 5 0 0 0 5-4H5.5A2.5 2.5 0 0 0 3 6.5V8z" fill="currentColor" stroke="none" /><path d="M21 8a5 5 0 0 1-5-4h2.5A2.5 2.5 0 0 1 21 6.5V8z" fill="currentColor" stroke="none" /><path d="M3 16a5 5 0 0 1 5 4H5.5A2.5 2.5 0 0 1 3 17.5V16z" fill="currentColor" stroke="none" /><path d="M21 16a5 5 0 0 0-5 4h2.5A2.5 2.5 0 0 0 21 17.5V16z" fill="currentColor" stroke="none" /></>),
    filmgrain: fxIco(<><rect x="3" y="3" width="18" height="18" rx="2.5" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="7" r="0.8" fill="currentColor" stroke="none" /><circle cx="16.5" cy="8" r="1.1" fill="currentColor" stroke="none" /><circle cx="9.5" cy="11.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="14.5" cy="12" r="0.9" fill="currentColor" stroke="none" /><circle cx="7" cy="15.5" r="0.9" fill="currentColor" stroke="none" /><circle cx="11.5" cy="16.5" r="1" fill="currentColor" stroke="none" /><circle cx="16.5" cy="16" r="1" fill="currentColor" stroke="none" /></>),
    scanline: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><line x1="6" y1="8" x2="18" y2="8" /><line x1="6" y1="12" x2="18" y2="12" /><line x1="6" y1="16" x2="18" y2="16" /></>),
    glitch: fxIco(<><rect x="5" y="4" width="12" height="4.5" rx="1" /><rect x="8" y="9.8" width="13" height="4.5" rx="1" fill="currentColor" stroke="none" /><rect x="3" y="15.5" width="12" height="4.5" rx="1" /><line x1="2.5" y1="7" x2="4" y2="7" /><line x1="18" y1="17.8" x2="21.5" y2="17.8" /></>),
    rgbshift: fxIco(<><rect x="3.5" y="6.5" width="11" height="11" rx="2" /><rect x="6.5" y="5" width="11" height="11" rx="2" fill="currentColor" fillOpacity={0.25} stroke="none" /><rect x="9.5" y="6.5" width="11" height="11" rx="2" /></>),
    pixelate: fxIco(<><rect x="3" y="3" width="18" height="18" rx="2.2" /><rect x="6" y="6" width="4" height="4" fill="currentColor" stroke="none" /><rect x="14" y="6" width="4" height="4" fill="currentColor" stroke="none" /><rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none" /><rect x="6" y="14" width="4" height="4" fill="currentColor" stroke="none" /><rect x="14" y="14" width="4" height="4" fill="currentColor" stroke="none" /></>),
    blur: fxIco(<><circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="6" strokeDasharray="2.5 2" /><circle cx="12" cy="12" r="9.2" strokeDasharray="1.5 2.8" /></>),
    blurBox: fxIco(<><rect x="8.5" y="8.5" width="7" height="7" rx="1.2" fill="currentColor" stroke="none" /><rect x="5.5" y="5.5" width="13" height="13" rx="2" strokeDasharray="2.5 2" /><rect x="2.8" y="2.8" width="18.4" height="18.4" rx="2.5" strokeDasharray="1.5 2.8" /></>),
    motionBlur: fxIco(<><circle cx="12" cy="8.5" r="4.5" fill="currentColor" stroke="none" /><circle cx="8.8" cy="14.5" r="4.5" /><circle cx="15.2" cy="14.5" r="4.5" /></>),
    zoom: fxIco(<><circle cx="6.5" cy="6.5" r="2.5" fill="currentColor" stroke="none" /><line x1="11" y1="6.5" x2="21" y2="6.5" /><line x1="10.5" y1="9.5" x2="20.5" y2="14.5" /><line x1="9.5" y1="10.5" x2="14.5" y2="20.5" /><line x1="6.5" y1="11" x2="6.5" y2="21" /></>),
    bokehBlur: fxIco(<><circle cx="9" cy="9.5" r="4.2" fill="currentColor" stroke="none" /><circle cx="16.5" cy="8" r="2.6" /><circle cx="15" cy="15.5" r="3.6" /><circle cx="7" cy="17" r="2" /></>),
    hue: fxIco(<><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="6.8" strokeDasharray="2.4 2.4" /><line x1="12" y1="2" x2="12" y2="3.5" /><line x1="12" y1="20.5" x2="12" y2="22" /><line x1="2" y1="12" x2="3.5" y2="12" /><line x1="20.5" y1="12" x2="22" y2="12" /><line x1="4.9" y1="4.9" x2="6" y2="6" /><line x1="18" y1="18" x2="19.1" y2="19.1" /><line x1="19.1" y1="4.9" x2="18" y2="6" /><line x1="6" y1="18" x2="4.9" y2="19.1" /></>),
    vhs: fxIco(<><rect x="2.5" y="4.5" width="19" height="14" rx="2.8" /><path d="M5.5 7.5h13v8h-13z" /><line x1="7.5" y1="10.2" x2="16.5" y2="10.2" /><line x1="7.5" y1="12.8" x2="14" y2="12.8" /><line x1="7" y1="20.5" x2="17" y2="20.5" /></>),
    distortion: fxIco(<><path d="M3 7c3-2.5 6 2.5 9 0s6 2.5 9 0" /><path d="M3 12c3-2.5 6 2.5 9 0s6 2.5 9 0" /><path d="M3 17c3-2.5 6 2.5 9 0s6 2.5 9 0" /></>),
    kaleidoscope: fxIco(<><polygon points="12,2.5 19.5,7 19.5,17 12,21.5 4.5,17 4.5,7" /><line x1="12" y1="2.5" x2="12" y2="21.5" /><line x1="4.5" y1="7" x2="19.5" y2="17" /><line x1="19.5" y1="7" x2="4.5" y2="17" /><polygon points="12,8.5 15,12 12,15.5 9,12" fill="currentColor" stroke="none" /></>),
    colorGrade: fxIco(<><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18V3z" fill="currentColor" stroke="none" /></>),
    lightRays: fxIco(<><circle cx="16.5" cy="12" r="4" fill="currentColor" stroke="none" /><line x1="3" y1="8.5" x2="11" y2="8.5" /><line x1="5" y1="12" x2="10" y2="12" /><line x1="3" y1="15.5" x2="11" y2="15.5" /></>),
  };
  const TR_ICONS: Record<string, React.ReactNode> = {
    zoomCut: fxIco(<><polyline points="3,8 3,3 8,3" /><polyline points="21,8 21,3 16,3" /><polyline points="3,16 3,21 8,21" /><polyline points="21,16 21,21 16,21" /><polygon points="10,8.5 16,12 10,15.5" fill="currentColor" stroke="none" /></>),
    zoomBlur: fxIco(<><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="6.5" strokeDasharray="2 2.2" /><line x1="12" y1="2" x2="12" y2="4.5" /><line x1="12" y1="19.5" x2="12" y2="22" /><line x1="2" y1="12" x2="4.5" y2="12" /><line x1="19.5" y1="12" x2="22" y2="12" /><line x1="5" y1="5" x2="6.8" y2="6.8" /><line x1="17.2" y1="17.2" x2="19" y2="19" /></>),
    zoom: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><rect x="8.5" y="9" width="7" height="6" rx="1" fill="currentColor" stroke="none" /><polyline points="5.5,8.5 5.5,6.5 7.5,6.5" /><polyline points="18.5,8.5 18.5,6.5 16.5,6.5" /><polyline points="5.5,15.5 5.5,17.5 7.5,17.5" /><polyline points="18.5,15.5 18.5,17.5 16.5,17.5" /></>),
    wipe: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><path d="M5.2 4H13v16H5.2A2.2 2.2 0 0 1 3 17.8V6.2A2.2 2.2 0 0 1 5.2 4z" fill="currentColor" stroke="none" /><line x1="13" y1="2.5" x2="13" y2="21.5" /><polyline points="15.5,10 17.5,12 15.5,14" /></>),
    stretch: fxIco(<><rect x="8.5" y="4.5" width="7" height="15" rx="1.5" fill="currentColor" stroke="none" /><line x1="6" y1="12" x2="2.5" y2="12" /><polyline points="4.5,9.8 2.5,12 4.5,14.2" /><line x1="18" y1="12" x2="21.5" y2="12" /><polyline points="19.5,9.8 21.5,12 19.5,14.2" /></>),
    spin: fxIco(<><path d="M20 12a8 8 0 1 1-2.3-5.6" /><polyline points="20,4 20,8 16,8" /><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /></>),
    crossfade: fxIco(<><rect x="3" y="5" width="11" height="14" rx="2" fill="currentColor" fillOpacity={0.3} stroke="none" /><rect x="10" y="5" width="11" height="14" rx="2" /><circle cx="12" cy="9" r="0.8" fill="currentColor" stroke="none" /><circle cx="12" cy="15" r="0.8" fill="currentColor" stroke="none" /></>),
    roll: fxIco(<><rect x="4" y="3" width="16" height="8" rx="1.5" fill="currentColor" stroke="none" /><rect x="4" y="13" width="16" height="8" rx="1.5" /><polyline points="9.5,16.5 12,14.5 14.5,16.5" /></>),
    slide: fxIco(<><rect x="2.5" y="5.5" width="7.5" height="13" rx="1.5" /><rect x="13" y="5.5" width="8.5" height="13" rx="1.5" fill="currentColor" stroke="none" /><line x1="12" y1="12" x2="8" y2="12" /><polyline points="9.8,10 8,12 9.8,14" /></>),
    pixelate: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><path d="M5.2 4H10v16H5.2A2.2 2.2 0 0 1 3 17.8V6.2A2.2 2.2 0 0 1 5.2 4z" fill="currentColor" stroke="none" /><rect x="11" y="6" width="2.5" height="2.5" fill="currentColor" stroke="none" /><rect x="14.5" y="8.5" width="2.5" height="2.5" fill="currentColor" stroke="none" /><rect x="11" y="11" width="2.5" height="2.5" fill="currentColor" stroke="none" /><rect x="14.5" y="14" width="2.5" height="2.5" fill="currentColor" stroke="none" /><rect x="11" y="16" width="2.5" height="2.5" fill="currentColor" stroke="none" /></>),
    ice: fxIco(<><line x1="12" y1="2.5" x2="12" y2="21.5" /><line x1="3.8" y1="7.2" x2="20.2" y2="16.8" /><line x1="20.2" y1="7.2" x2="3.8" y2="16.8" /><polyline points="9.5,5 12,7.5 14.5,5" /><polyline points="9.5,19 12,16.5 14.5,19" /><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /></>),
    grid: fxIco(<><rect x="3" y="3" width="18" height="18" rx="2.2" /><line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="3" y1="15" x2="21" y2="15" /><rect x="9" y="9" width="6" height="6" fill="currentColor" stroke="none" /></>),
    flashBlur: fxIco(<><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" /><line x1="12" y1="3" x2="12" y2="6.8" /><line x1="12" y1="17.2" x2="12" y2="21" /><line x1="3" y1="12" x2="6.8" y2="12" /><line x1="17.2" y1="12" x2="21" y2="12" /><line x1="5.6" y1="5.6" x2="8.3" y2="8.3" /><line x1="15.7" y1="15.7" x2="18.4" y2="18.4" /><line x1="18.4" y1="5.6" x2="15.7" y2="8.3" /><line x1="8.3" y1="15.7" x2="5.6" y2="18.4" /></>),
    glowSlide: fxIco(<><rect x="11" y="5" width="10" height="14" rx="1.8" fill="currentColor" stroke="none" /><line x1="3" y1="7.5" x2="8" y2="7.5" /><line x1="5" y1="12" x2="8" y2="12" /><line x1="3" y1="16.5" x2="8" y2="16.5" /><circle cx="5.5" cy="4" r="1" fill="currentColor" stroke="none" /></>),
    glitch: fxIco(<><line x1="12" y1="3" x2="12" y2="8" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="9" y1="8" x2="9" y2="14" /><line x1="9" y1="14" x2="15" y2="14" /><line x1="15" y1="14" x2="15" y2="21" /><rect x="4" y="6" width="4" height="3" fill="currentColor" stroke="none" /><rect x="16" y="15" width="4" height="3" fill="currentColor" stroke="none" /></>),
    /* fadeBlack: ikon bekliyor (yer tutucu ◆) */
    flash: fxIco(<><polygon points="13.5,2.5 5.5,13 11.5,13 10.5,21.5 18.5,11 12.5,11" fill="currentColor" stroke="none" /></>),
    fadeWhite: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><path d="M5.2 4H12v16H5.2A2.2 2.2 0 0 1 3 17.8V6.2A2.2 2.2 0 0 1 5.2 4z" fill="currentColor" stroke="none" /><line x1="16" y1="8" x2="16" y2="16" strokeDasharray="1.5 2.2" /></>),
    push: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><path d="M12 4h6.8A2.2 2.2 0 0 1 21 6.2v11.6a2.2 2.2 0 0 1-2.2 2.2H12V4z" fill="currentColor" stroke="none" /><line x1="8" y1="8" x2="8" y2="16" strokeDasharray="1.5 2.2" /></>),
    diamond: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><polygon points="12,6.5 17.5,12 12,17.5 6.5,12" fill="currentColor" stroke="none" /></>),
    diag: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><line x1="4" y1="18" x2="16" y2="4.5" /><line x1="8" y1="19.5" x2="20" y2="6" /><line x1="13" y1="19.5" x2="20.5" y2="11" /></>),
    clock: fxIco(<><circle cx="12" cy="12" r="9" /><path d="M12 12V3a9 9 0 0 1 8.6 11.7L12 12z" fill="currentColor" stroke="none" /></>),
    circle: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><circle cx="12" cy="12" r="5" fill="currentColor" stroke="none" /></>),
    checker: fxIco(<><rect x="3" y="3" width="18" height="18" rx="2" /><rect x="3" y="3" width="6" height="6" fill="currentColor" stroke="none" /><rect x="15" y="3" width="6" height="6" fill="currentColor" stroke="none" /><rect x="9" y="9" width="6" height="6" fill="currentColor" stroke="none" /><rect x="3" y="15" width="6" height="6" fill="currentColor" stroke="none" /><rect x="15" y="15" width="6" height="6" fill="currentColor" stroke="none" /></>),
    blurFade: fxIco(<><circle cx="9.5" cy="12" r="5.5" fill="currentColor" fillOpacity={0.35} stroke="none" /><circle cx="14.5" cy="12" r="5.5" strokeDasharray="2.2 2" /></>),
    blinds: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><rect x="3" y="4" width="18" height="3.2" fill="currentColor" stroke="none" /><rect x="3" y="10.4" width="18" height="3.2" fill="currentColor" stroke="none" /><rect x="3" y="16.8" width="18" height="3.2" fill="currentColor" stroke="none" /></>),
    barnDoor: fxIco(<><rect x="3" y="4" width="18" height="16" rx="2.2" /><path d="M5.2 4H8.5v16H5.2A2.2 2.2 0 0 1 3 17.8V6.2A2.2 2.2 0 0 1 5.2 4z" fill="currentColor" stroke="none" /><path d="M15.5 4h3.3A2.2 2.2 0 0 1 21 6.2v11.6a2.2 2.2 0 0 1-2.2 2.2h-3.3V4z" fill="currentColor" stroke="none" /><line x1="12" y1="7" x2="12" y2="17" strokeDasharray="1.8 2" /></>),
  };
  const threeStarSvg = (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M10 4c.3 3.2 1.8 4.7 5 5-3.2.3-4.7 1.8-5 5-.3-3.2-1.8-4.7-5-5 3.2-.3 4.7-1.8 5-5Z" /><path d="M17.5 3l.9 2.1L20.5 6l-2.1.9L17.5 9l-.9-2.1L14.5 6l2.1-.9Z" /><path d="M18.5 13l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8Z" /></svg>);
  function rowIcon(it: Item) {
    switch (it.type) {
      case "spectrum": return IC.audioBars;
      case "text": return <TextElIcon />;
      case "image": return <ImageElIcon />;
      case "video": return <VideoElIcon />;
      case "shape": return <RectElIcon />;
      case "logo": return <span style={{ fontWeight: 800, fontSize: 12 }}>◎</span>;
      case "overlay": return <span style={{ fontSize: 13 }}>{REF_OVERLAYS.find((o) => o.id === it.ovType)?.icon ?? "✦"}</span>;
      case "background": return <SolidElIcon />;
      case "youtube":
      case "subscribe":
        return (<svg width="17" height="17" viewBox="0 0 28 20"><path d="M27.42 3.12C27.1 1.91 26.15 0.96 24.94 0.64C22.75 0.05 14 0.05 14 0.05C14 0.05 5.25 0.05 3.06 0.64C1.85 0.96 0.9 1.91 0.58 3.12C0 5.31 0 10 0 10C0 10 0 14.69 0.58 16.88C0.9 18.09 1.85 19.04 3.06 19.36C5.25 19.95 14 19.95 14 19.95C14 19.95 22.75 19.95 24.94 19.36C26.15 19.04 27.1 18.09 27.42 16.88C28 14.69 28 10 28 10C28 10 28 5.31 27.42 3.12Z" fill="currentColor" /><polygon points="11.2,5.7 18.5,10 11.2,14.3" fill="#0b0e14" /></svg>);
      case "bell":
        return (<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" /></svg>);
      case "like":
        return (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" /></svg>);
      case "confetti":
        return (<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="8" r="1.8" /><circle cx="12" cy="5" r="1.8" /><circle cx="18" cy="10" r="1.8" /><circle cx="9" cy="14" r="1.8" /><circle cx="16" cy="17" r="1.8" /><circle cx="6" cy="19" r="1.8" /></svg>);
      default: return <span>•</span>;
    }
  }
  function deleteItemRow(sceneId: string, itemId: string) {
    const info = findItem(itemId);
    if (info) {
      imagesRef.current.delete(itemId);
      videosRef.current.delete(itemId);
    }
    setProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id !== sceneId ? s : { ...s, items: s.items.filter((i) => i.id !== itemId) })) }));
    if (selectedId === itemId) setSelectedId(null);
    pushLog("Katman silindi");
  }
  function deleteFxRow(sceneId: string, fxId: string) {
    setProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id !== sceneId ? s : { ...s, effects: (s.effects ?? []).filter((e) => e.id !== fxId) })) }));
    if (selectedSceneFx?.fxId === fxId) setSelectedSceneFx(null);
    pushLog("Efekt silindi");
  }
  function moveRowInScene(from: LayerRow, to: LayerRow) {
    if (from.list !== to.list) return;
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (from.list === "items") {
          const fromItem = from.item!;
          const toIdxScene = s.id === to.sceneId ? s.items.findIndex((i) => i.id === to.item!.id) : -1;
          let items = s.items.filter((i) => i.id !== fromItem.id);
          if (s.id === from.sceneId && s.id !== to.sceneId) return { ...s, items };
          if (s.id === to.sceneId) {
            const insertAt = toIdxScene >= 0 ? toIdxScene : items.length;
            items = [...items.slice(0, insertAt), fromItem, ...items.slice(insertAt)];
            return { ...s, items };
          }
          return s;
        }
        if (s.id !== from.sceneId || s.id !== to.sceneId) return s;
        const arr = [...(s.effects ?? [])];
        const fi = arr.findIndex((e) => e.id === from.fx!.id);
        const ti = arr.findIndex((e) => e.id === to.fx!.id);
        if (fi < 0 || ti < 0) return s;
        const [moved] = arr.splice(fi, 1);
        arr.splice(ti, 0, moved);
        return { ...s, effects: arr };
      }),
    }));
  }
  function onRowGripDown(e: React.PointerEvent, row: LayerRow) {
    e.stopPropagation();
    e.preventDefault();
    const from = row.list === "items" ? { list: "items" as const, sceneId: row.sceneId, id: row.item!.id } : { list: "fx" as const, sceneId: row.sceneId, id: row.fx!.id };
    rowDragRef.current = { from };
    const move = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const rowEl = el?.closest("[data-layer]") as HTMLElement | null;
      setDragOverId(rowEl?.dataset.layer ?? null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const rowEl = el?.closest("[data-layer]") as HTMLElement | null;
      const targetId = rowEl?.dataset.layer;
      setDragOverId(null);
      const fr = rowDragRef.current.from;
      rowDragRef.current = { from: null };
      if (!fr || !targetId || targetId === fr.id) return;
      const toRow = layerRows.find((r) => (r.list === "items" ? r.item!.id : r.fx!.id) === targetId);
      if (!toRow) return;
      const fromRow = layerRows.find((r) => (r.list === "items" ? r.item!.id : r.fx!.id) === fr.id);
      if (fromRow) moveRowInScene(fromRow, toRow);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
  function moveItemDir(itemId: string, dir: 1 | -1) {
    const info = findItem(itemId);
    if (!info) return;
    const ni = info.index + dir;
    if (ni < 0 || ni >= info.scene.items.length) return;
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (s.id !== info.scene.id) return s;
        const items = [...s.items];
        const [moved] = items.splice(info.index, 1);
        items.splice(ni, 0, moved);
        return { ...s, items };
      }),
    }));
  }
  function addLayerEffect(itemId: string, type: import("./types").EffectType) {
    const info = findItem(itemId);
    if (!info) return;
    const fx = makeEffect(type);
    const defs = EFFECT_PARAMS[type] ?? [];
    const rec: Record<string, number | string> = {};
    for (const d of defs) rec[d.k] = d.def;
    fx.params = rec;
    fx.name = EFFECT_PANEL_CATALOG.find((c) => c.type === type)?.label ?? fx.name;
    patchItem(info.scene.id, itemId, { effects: [...(info.item.effects ?? []), fx] });
    setSelectedFx({ itemId, fxId: fx.id });
    setSelectedSceneFx(null);
    setInspTab("style");
    pushToast(`${fx.name} added — this layer only`);
    if (type === "captions") pushToast("Captions added — generate them from the song audio in the inspector");
  }
  function renderLayerRow(row: LayerRow) {
    if (row.list === "layerfx" && row.fx && row.item) {
      const fx = row.fx;
      const it = row.item;
      const isSel = selectedFx?.fxId === fx.id && selectedFx.itemId === it.id;
      return (
        <div key={fx.id} className={`row-item ${isSel ? "sel" : ""}`} data-layer={fx.id} style={{ cursor: "pointer", marginLeft: 18 }}
          onClick={() => { setSelectedFx({ itemId: it.id, fxId: fx.id }); setSelectedSceneFx(null); setSelectedId(it.id); setInspTab("style"); }}>
          <span className="kind-ic">{FX_ICONS[fx.type] ?? threeStarSvg}</span>
          <div className="grow">
            <div className="rname" onDoubleClick={(e) => { e.stopPropagation(); const nm = window.prompt("Rename effect", fx.name); if (nm?.trim()) patchItem(row.sceneId, it.id, { effects: (it.effects ?? []).map((x) => (x.id === fx.id ? { ...x, name: nm.trim() } : x)) }); }}>{fx.name}</div>
          </div>
          <button className="icon-btn small" title={fx.visible ? "Hide" : "Show"} onClick={(e) => { e.stopPropagation(); patchItem(row.sceneId, it.id, { effects: (it.effects ?? []).map((x) => (x.id === fx.id ? { ...x, visible: !x.visible } : x)) }); }}>{fx.visible ? eyeSvg : eyeOffSvg}</button>
          <button className="icon-btn small" title="Delete" onClick={(e) => { e.stopPropagation(); patchItem(row.sceneId, it.id, { effects: (it.effects ?? []).filter((x) => x.id !== fx.id) }); if (selectedFx?.fxId === fx.id) setSelectedFx(null); }}>{trashSvg}</button>
        </div>
      );
    }
    if (row.list === "fx" && row.fx) {
      const fx = row.fx;
      const isSel = selectedSceneFx?.fxId === fx.id && selectedSceneFx.sceneId === row.sceneId;
      return (
        <div key={fx.id} className={`row-item ${isSel ? "sel" : ""}`} data-layer={fx.id} style={{ cursor: "pointer" }}
          onClick={() => { setSelectedSceneFx({ sceneId: row.sceneId, fxId: fx.id }); setSelectedId(null); setSelectedFx(null); setStemSelected(false); setInspTab("style"); }}>
          <span className="drag-handle" title="Drag to reorder layers" onPointerDown={(e) => onRowGripDown(e, row)} onClick={(e) => e.stopPropagation()}>⠿</span>
          <span className="kind-ic">{FX_ICONS[fx.type] ?? threeStarSvg}</span>
          <div className="grow">
            <div className="rname" onDoubleClick={(e) => { e.stopPropagation(); const nm = window.prompt("Rename effect", fx.name); if (nm?.trim()) patchSceneFx(row.sceneId, fx.id, { name: nm.trim() }); }}>{fx.name}</div>
          </div>
          <button className="icon-btn small" title="Lock position on canvas" onClick={(e) => { e.stopPropagation(); pushToast("Effects can't be locked"); }}>{unlockSvg}</button>
          <button className="icon-btn small" title={fx.visible ? "Hide" : "Show"} onClick={(e) => { e.stopPropagation(); patchSceneFx(row.sceneId, fx.id, { visible: !fx.visible }); }}>{fx.visible ? eyeSvg : eyeOffSvg}</button>
          <button className="icon-btn small" title="Layer menu — blend mode & more"
            onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setFxRowMenu({ sceneId: row.sceneId, fxId: fx.id, x: Math.max(8, r.left - 160), y: r.bottom + 4 }); }}>⋮</button>
          <button className="icon-btn small" title="Delete" onClick={(e) => { e.stopPropagation(); deleteFxRow(row.sceneId, fx.id); }}>{trashSvg}</button>
        </div>
      );
    }
    const it = row.item!;
    const isSel = selectedId === it.id || selectedIds.includes(it.id);
    return (
      <div key={it.id} className={`row-item ${isSel ? "sel" : ""} ${dragOverId === it.id ? "drop-group" : ""}`} data-layer={it.id} style={{ cursor: "pointer", flexDirection: "column", alignItems: "stretch" }}
        onClick={(e) => { if (e.shiftKey) toggleItemSelection(it.id); else selectItem(it.id); }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
          <span className="drag-handle" title="Drag to reorder layers" onPointerDown={(e) => onRowGripDown(e, row)} onClick={(e) => e.stopPropagation()}>⠿</span>
          <span className="kind-ic">{rowIcon(it)}</span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="rname" onDoubleClick={(e) => { e.stopPropagation(); const nm = window.prompt("Rename layer", it.name); if (nm?.trim()) patchItem(row.sceneId, it.id, { name: nm.trim() }); }}>{it.name}</div>
          </div>
          <button className="icon-btn small" title={it.locked ? "Unlock position on canvas" : "Lock position on canvas"}
            onClick={(e) => { e.stopPropagation(); patchItem(row.sceneId, it.id, { locked: !it.locked }); }}>{it.locked ? lockSvg : unlockSvg}</button>
          <button className="icon-btn small" title={it.visible ? "Hide" : "Show"}
            onClick={(e) => { e.stopPropagation(); patchItem(row.sceneId, it.id, { visible: !it.visible }); }}>{it.visible ? eyeSvg : eyeOffSvg}</button>
          <button className="icon-btn small" title="Layer menu — blend mode & more"
            onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setRowMenu({ itemId: it.id, x: Math.max(8, r.left - 160), y: r.bottom + 4 }); }}>⋮</button>
          <button className="icon-btn small" title="Delete" onClick={(e) => { e.stopPropagation(); deleteItemRow(row.sceneId, it.id); }}>{trashSvg}</button>
        </div>
        <div className="blend-fx-line" style={{ width: "100%" }}>
          <button type="button" className="blend-btn" title="Blend mode — hover to preview, click to apply"
            onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setBlendMenu({ itemId: it.id, sceneId: row.sceneId, x: r.left, y: r.bottom + 4 }); }}>
            <span>{BLEND_MODES.find((b) => b.value === (it.blend ?? "normal"))?.label.split(" (")[0] ?? "Normal"}</span><span>▾</span>
          </button>
          <button className="fx-add" title="Add an effect linked to this layer only"
            onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setFxPickerFor({ itemId: it.id, x: Math.max(8, r.left - 60), y: r.bottom + 4 }); }}>
            + Effect
          </button>
        </div>
      </div>
    );
  }
  /* ---- Inspector yardımcıları (pulseviz-w düzeni) ---- */
  function secOpen(key: string): boolean { return !collapsedSecs[key]; }
  function toggleSec(key: string) { setCollapsedSecs((s) => ({ ...s, [key]: !s[key] })); }
  function liveRxValue(follows: string): number {
    try {
      const feats = computeFeatures(smoothedRef.current, [], { beat: engineRef.current.beatAt(currentTime), hits: engineRef.current.hitsAt(currentTime), progress: duration > 0 ? currentTime / duration : 0 });
      return rxSignal(follows, feats);
    } catch { return 0; }
  }
  function inspSec(key: string, title: string, children: React.ReactNode, icon?: React.ReactNode) {
    return (
      <div className="insp-sec">
        <div className="insp-sec-head" onClick={() => toggleSec(key)}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{icon}{title}</span>
          <span className="chev">{secOpen(key) ? "⌄" : "›"}</span>
        </div>
        {secOpen(key) && children}
      </div>
    );
  }
  function inspColorsSec(key: string, children: React.ReactNode) {
    return inspSec(key, "Colors", children, IC.colorDrop);
  }
  function inspSwitch(on: boolean, onToggle: () => void, title?: string) {
    return (
      <button type="button" className={`switch ${on ? "on" : ""}`} role="switch" aria-checked={on} title={title} onClick={onToggle}>
        <span className="switch-knob" />
      </button>
    );
  }
  function inspField(label: string, children: React.ReactNode) {
    return (
      <label className="field">
        <span>{label}</span>
        {children}
      </label>
    );
  }
  /** ⚡ reaksiyon önizlemesi: bağlı özelliğin şarkı genelindeki waveform'u (parametre aralığına eşlenmiş) */
  function RxWavePreview({ binding, paramMin, paramMax }: { binding: ReactorBinding; paramMin: number; paramMax: number }) {
    const eng = engineRef.current;
    const samples = useMemo(() => {
      const N = 160;
      if (!eng.loaded || eng.duration <= 0) return null;
      const out = new Array<number>(N).fill(0);
      const bn = binding.min ?? paramMin, bx = binding.max ?? paramMax;
      const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
      for (let i = 0; i < N; i++) {
        const t = (i / (N - 1)) * eng.duration;
        let fv = 0;
        if (binding.feature === "beat") fv = eng.beatAt(t);
        else if (binding.feature === "hits") fv = eng.hitsAt(t);
        else {
          const lv = eng.getLevelsAt(t, 256);
          if (binding.feature === "bass" || binding.feature === "low") fv = avg(lv.slice(0, 16));
          else if (binding.feature === "mid") fv = avg(lv.slice(48, 128));
          else if (binding.feature === "high") fv = avg(lv.slice(160, 256));
          else fv = avg(lv);
        }
        const v = applyCurve(fv, binding.curve);
        const mapped = bn + (bx - bn) * v;
        out[i] = Math.max(0, Math.min(1, (mapped - paramMin) / Math.max(1e-9, paramMax - paramMin)));
      }
      return out;
    }, [binding.feature, binding.curve, binding.min, binding.max, paramMin, paramMax, eng.loaded, eng.duration, audioPath, audioName]);
    if (!samples) return (<div className="field-hint" style={{ marginBottom: 6 }}>Load a song to preview the reaction waveform</div>);
    const W = 260, H = 46;
    const d = samples.map((v, i) => `${i === 0 ? "M" : "L"}${((i / (samples.length - 1)) * W).toFixed(1)} ${(H - v * H).toFixed(1)}`).join(" ");
    return (
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: 46, display: "block", marginBottom: 6, background: "rgba(255,255,255,.03)", borderRadius: 6 }}>
        <path d={`${d} L${W} ${H} L0 ${H} Z`} fill="rgba(168,85,247,.28)" stroke="none" />
        <path d={d} fill="none" stroke="#c084fc" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }

  function inspParam(label: string, value: number, min: number, max: number, step: number, display: string, onChange: (v: number) => void) {
    const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1e-9, max - min)) * 100));
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const ctx = rxCtxRef.current;
    const showBolt = !!ctx && (ctx.kind === "layout" || slugToParamKey(slug, ctx.kind) !== null);
    const binding = ctx && showBolt ? ctx.get(slug) : undefined;
    const editorOpen = !!binding && rxOpenKey === slug;
    // ⚡ bağlıysa slider, son karedeki ses ölçüsüne göre canlı hareket eder
    let liveValue = value;
    let liveDisplay = display;
    if (binding && binding.enabled !== false) {
      const hist = featureHistoryRef.current;
      const last = hist.length ? hist[hist.length - 1] : null;
      if (last) {
        const fv = binding.feature === "low" ? last.bass : binding.feature === "hits" ? last.hits : binding.feature === "mid" ? last.mid : binding.feature === "high" ? last.high : binding.feature === "rms" || binding.feature === "level" ? last.level : binding.feature === "beat" ? last.beat : last.bass;
        const v = applyCurve(fv ?? 0, binding.curve);
        const mn = binding.min ?? min, mx = binding.max ?? max;
        const mapped = mn + (mx - mn) * v;
        const amt = binding.amount != null ? binding.amount : 1;
        liveValue = Math.max(min, Math.min(max, value + (mapped - value) * amt));
        const dec = step >= 1 ? 0 : 2;
        liveDisplay = display.endsWith("°") ? `${Math.round(liveValue)}°` : liveValue.toFixed(dec);
      }
    }

    return (
      <>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <div className="range-row slider-bar" style={{ "--p": `${pct}%`, flex: 1, minWidth: 0 } as React.CSSProperties}>
            <span className="field-label">{label}</span>
            <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
            <output>{binding ? liveDisplay : display}</output>
          </div>
          {ctx && showBolt && (
            <button
              type="button"
              className={`rx-bolt ${binding ? "on" : ""}`}
              title={binding ? "Reaction bağlı — düzenlemek için tıkla (× kapatır)" : "Bu ayarı sese bağla (reaksiyon)"}
              onClick={() => {
                if (!binding) {
                  ctx.set(slug, { feature: "bass", curve: "smooth", amount: 1, min, max, enabled: true });
                  setRxOpenKey(slug);
                } else {
                  setRxOpenKey(rxOpenKey === slug ? null : slug);
                }
              }}
            >
              ⚡
              {binding && (
                <span
                  className="rx-bolt-x"
                  title="Bağlantıyı kapat"
                  onClick={(e) => { e.stopPropagation(); ctx.set(slug, undefined); setRxOpenKey(null); }}
                >×</span>
              )}
            </button>
          )}
        </div>
        {ctx && showBolt && binding && editorOpen && (
          <div className="rx-param-editor">
            <RxWavePreview binding={binding} paramMin={min} paramMax={max} />
            <select className="inp" value={binding.feature} onChange={(e) => ctx.set(slug, { ...binding, feature: e.target.value as AudioFeatureName })}>
              {Object.entries(AUDIO_FEATURE_LABELS).map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
            <select className="inp" value={binding.curve ?? "smooth"} onChange={(e) => ctx.set(slug, { ...binding, curve: e.target.value as ReactionCurve })}>
              <option value="linear">Envelope</option>
              <option value="smooth">Smooth</option>
              <option value="pulse">Pulse</option>
            </select>
            <label>Min <input className="inp" type="number" step={step} value={binding.min ?? min} onChange={(e) => ctx.set(slug, { ...binding, min: parseFloat(e.target.value) || 0 })} /></label>
            <label>Max <input className="inp" type="number" step={step} value={binding.max ?? max} onChange={(e) => ctx.set(slug, { ...binding, max: parseFloat(e.target.value) || 0 })} /></label>
            <label>Amount <input className="inp" type="number" step={0.05} min={0} max={2} value={binding.amount ?? 1} onChange={(e) => ctx.set(slug, { ...binding, amount: parseFloat(e.target.value) || 0 })} /></label>
            <button type="button" className="btn small" title="Bağlantıyı kapat" onClick={() => { ctx.set(slug, undefined); setRxOpenKey(null); }}>✕ Kapat</button>
          </div>
        )}
      </>
    );
  }
  function getVizParam(it: SpectrumItem, k: string, def: number): number {
    switch (k) {
      case "count": return it.bars;
      case "amplitude": return it.maxHeight;
      case "thickness": return it.thickness ?? 1;
      case "glow": return it.glow > 2 ? it.glow / 18 : it.glow;
      case "glowSize": return it.glowSize ?? 16;
      case "reactivity": return it.sensitivity ?? 1;
      case "speed": return it.speed ?? 1;
      case "radius": return it.radius ?? 0.3;
      case "arc": return it.arc ?? 360;
      case "twist": return it.twist ?? 0;
      case "echo": return it.trails ?? 0;
      case "echoRings": return it.echoCount ?? 2;
      case "echoSpread": return it.echoSpread ?? 1;
      case "horizon": return Number(it.viz?.horizon ?? (it.horizon ? 1 : 0.62));
      default: return Number(it.viz?.[k] ?? def);
    }
  }
  function setVizParamPatch(it: SpectrumItem, k: string, v: number): Partial<Item> {
    switch (k) {
      case "count": return { bars: Math.round(v) } as Partial<Item>;
      case "amplitude": return { maxHeight: v } as Partial<Item>;
      case "thickness": return { thickness: v } as Partial<Item>;
      case "glow": return { glow: v } as Partial<Item>;
      case "glowSize": return { glowSize: v } as Partial<Item>;
      case "reactivity": return { sensitivity: v } as Partial<Item>;
      case "speed": return { speed: v } as Partial<Item>;
      case "radius": return { radius: v } as Partial<Item>;
      case "arc": return { arc: v } as Partial<Item>;
      case "twist": return { twist: v } as Partial<Item>;
      case "echo": return { trails: v } as Partial<Item>;
      case "echoRings": return { echoCount: Math.round(v) } as Partial<Item>;
      case "echoSpread": return { echoSpread: v } as Partial<Item>;
      case "horizon": return { horizon: v >= 0.99, viz: { ...it.viz, horizon: v } } as Partial<Item>;
      default: return { viz: { ...it.viz, [k]: v } } as Partial<Item>;
    }
  }
  function inspColorsSection(key: string, colors: string[], onChange: (cols: string[]) => void, hue?: number, onHue?: (v: number) => void) {
    return inspSec(key, "Colors", (
      <>
        <div className="field-label">Colours</div>
        <div style={{ height: 12, borderRadius: 99, background: `linear-gradient(90deg,${colors.join(",")})`, marginBottom: 8 }} />
        <div className="muted small">{colors.length} of 6 colors</div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", margin: "10px 0" }}>
          {colors.map((c, i) => (
            <span key={i} className="colour-swatch" style={{ background: c }}>
              <button title="Remove colour" onClick={() => onChange(colors.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
          {colors.length < 6 && (
            <button className="colour-add" title="Add colour" onClick={() => onChange([...colors, "#a855f7"])}>+</button>
          )}
        </div>
        {colors.map((c, i) => (
          <div key={i} className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px", marginTop: 0 }}>
            <input type="color" value={toHexColor(c)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }}
              onChange={(e) => onChange(colors.map((cc, j) => (j === i ? e.target.value : cc)))} />
            <input className="inp" value={c} style={{ flex: 1 }} onChange={(e) => onChange(colors.map((cc, j) => (j === i ? e.target.value : cc)))} />
          </div>
        ))}
        {hue !== undefined && onHue && (
          <div style={{ marginTop: 6 }}>
            {inspParam("Hue shift", hue, -180, 180, 1, `${Math.round(hue)}`, onHue)}
          </div>
        )}
      </>
    ), IC.colorDrop);
  }
  function inspLayerEffectsSection(it: Item) {
    return inspSec("effects-" + it.id, "Effects", (
      <>
        <p className="field-hint">Blend mode is on the layer row. Effects here run only on this layer. Click an effect to open its settings.</p>
        {(it.effects ?? []).length === 0 ? (
          <p className="field-hint">No effects yet.</p>
        ) : (
          <div className="fx-chips">
            {(it.effects ?? []).map((fx) => (
              <span key={fx.id} className={`fx-chip ${fx.visible ? "" : "off"}`}>
                <button title={fx.visible ? "Hide" : "Show"} onClick={() => patchItem(selectedInfo!.scene.id, it.id, { effects: (it.effects ?? []).map((e) => (e.id === fx.id ? { ...e, visible: !e.visible } : e)) })}>{fx.visible ? "●" : "○"}</button>
                <span style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }} onClick={() => { setSelectedFx({ itemId: it.id, fxId: fx.id }); setSelectedSceneFx(null); setInspTab("style"); }}><span style={{ display: "inline-flex", transform: "scale(0.62)", transformOrigin: "left center", marginRight: -8 }}>{FX_ICONS[fx.type]}</span>{fx.name}</span>
                <button title="Remove effect" onClick={() => { patchItem(selectedInfo!.scene.id, it.id, { effects: (it.effects ?? []).filter((e) => e.id !== fx.id) }); if (selectedFx?.fxId === fx.id) setSelectedFx(null); }}>×</button>
              </span>
            ))}
          </div>
        )}
        <button
          className="fx-add"
          style={{ marginTop: 8, width: "100%", justifyContent: "center" }}
          onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setFxPickerFor({ itemId: it.id, x: Math.max(8, r.left), y: r.bottom + 4 }); }}
        >
          + Add effect
        </button>
      </>
    ), threeStarSvg);
  }
  function inspSettingsSection(title: string, children: React.ReactNode) {
    return inspSec("settings-" + title, title, <>{children}</>);
  }
  function inspOpacityRow(value: number, onChange: (v: number) => void) {
    return inspParam("Opacity", value, 0, 1, 0.01, value.toFixed(2), onChange);
  }
  function inspHeaderTabs() {
    return (
      <div className="seg" style={{ marginBottom: 12 }}>
        {(["style", "reaction", "layout", "anim"] as const).map((t) => (
          <button key={t} type="button" className={inspTab === t ? "active" : ""} onClick={() => setInspTab(t)}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 20, height: 20, borderRadius: 6, background: "#18181b", color: "#fff", flex: "none" }}>{t === "style" ? IC.tabStyle : t === "reaction" ? IC.tabReaction : t === "layout" ? IC.tabLayout : IC.tabAnim}</span>{t === "style" ? "Style" : t === "reaction" ? "Reaction" : t === "layout" ? "Layout" : "Anim"}</span>
          </button>
        ))}
      </div>
    );
  }
  function inspNameRow(name: string, onName: (v: string) => void, visible: boolean, onVisible: () => void, locked: boolean, onLocked: () => void) {
    return (
      <div className="insp-name-row">
        <input className="inp grow" value={name} maxLength={80} onChange={(e) => onName(e.target.value)} />
        <span className="clip-on">Clip on {inspSwitch(visible, onVisible, visible ? "Clip on" : "Clip off")}</span>
        <button className="icon-btn small" title={locked ? "Unlock position" : "Lock position on canvas"} onClick={onLocked}>{locked ? lockSvg : unlockSvg}</button>
      </div>
    );
  }
  function inspActionsRow(onDuplicate: () => void, onForward: () => void, onBackward: () => void, onDelete: () => void) {
    return (
      <div className="insp-actions">
        <button className="icon-btn" title="Duplicate (Ctrl+D)" onClick={onDuplicate}>⧉</button>
        <button className="icon-btn" title="Bring forward" onClick={onForward}>↑</button>
        <button className="icon-btn" title="Send backward" onClick={onBackward}>↓</button>
        <span style={{ flex: 1 }} />
        <button className="icon-btn" title="Delete (Del)" style={{ color: "#f87171" }} onClick={onDelete}>{trashSvg}</button>
      </div>
    );
  }
  function inspRxList(
    entries: import("./types").RxEntry[],
    onPatch: (id: string, patch: Partial<import("./types").RxEntry>) => void,
    onDelete: (id: string) => void,
    onAdd: () => void,
  ) {
    const followsOpts = [["beat", "Beat"], ["hit", "Hit"], ["kick", "Kick"], ["snare", "Snare"], ["hat", "Hi-hat"], ["bass", "Bass"], ["mid", "Mid"], ["high", "High"], ["loudness", "Loudness"]];
    return (
      <>
        <div className="sec-title" style={{ marginTop: 2 }}>Reactions</div>
        <p className="field-hint">Each reaction modulates one property by following a signal. The bar next to its switch shows that signal live.</p>
        {entries.map((rx) => {
          const live = liveRxValue(rx.follows);
          const open = openMotionId === rx.id;
          return (
            <div key={rx.id} className="rx-entry">
              <div className="rx-head">
                {inspSwitch(rx.on, () => onPatch(rx.id, { on: !rx.on }))}
                <button type="button" className="rx-title" onClick={() => setOpenMotionId(open ? null : rx.id)}>
                  {rx.modulates === "offsetX" ? "Offset X" : rx.modulates === "offsetY" ? "Offset Y" : rx.modulates === "vizMotion" ? "Visualizer motion" : rx.modulates[0].toUpperCase() + rx.modulates.slice(1)} · {followsOpts.find((o) => o[0] === rx.follows)?.[1] ?? rx.follows}
                </button>
                <span className="rx-meter"><span style={{ display: "block", height: "100%", width: `${Math.round(Math.min(1, Math.max(0, live)) * 100)}%`, background: "#38bdf8", borderRadius: 99 }} /></span>
                <button type="button" className="icon-btn small" onClick={() => setOpenMotionId(open ? null : rx.id)}>{open ? "⌄" : "›"}</button>
                <button type="button" className="icon-btn small" title="Delete reaction" onClick={() => onDelete(rx.id)}>{trashSvg}</button>
              </div>
              {open && (
                <div className="rx-body">
                  {inspField("Applies to", (
                    <select className="inp" value={rx.appliesTo} onChange={(e) => onPatch(rx.id, { appliesTo: e.target.value as import("./types").RxEntry["appliesTo"] })}>
                      <option value="self">Layer itself</option>
                      <option value="fx">Linked effects</option>
                      <option value="blend">Blend mode</option>
                    </select>
                  ))}
                  {inspField("Modulates", (
                    <select className="inp" value={rx.modulates} onChange={(e) => onPatch(rx.id, { modulates: e.target.value as import("./types").RxEntry["modulates"] })}>
                      <option value="scale">Scale</option>
                      <option value="opacity">Opacity</option>
                      <option value="rotation">Rotation</option>
                      <option value="offsetX">Offset X</option>
                      <option value="offsetY">Offset Y</option>
                      <option value="vizMotion">Visualizer motion</option>
                    </select>
                  ))}
                  {inspField("Source", (
                    <select className="inp" value={rx.source} onChange={(e) => onPatch(rx.id, { source: e.target.value })}>
                      <option value="mix">Whole mix</option>
                      {audioName && <option value="stem">{audioName}</option>}
                    </select>
                  ))}
                  {inspField("Follows", (
                    <select className="inp" value={rx.follows} onChange={(e) => onPatch(rx.id, { follows: e.target.value })}>
                      {followsOpts.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
                    </select>
                  ))}
                  {inspParam("Amount", rx.amount, 0, 2, 0.05, rx.amount.toFixed(2), (v) => onPatch(rx.id, { amount: v }))}
                  <button type="button" className="rx-adv-toggle" onClick={() => onPatch(rx.id, { curve: rx.curve ? undefined : "smooth" })}>
                    {rx.curve ? "⌄ Advanced" : "› Advanced"}
                  </button>
                  {rx.curve && (
                    <div className="rx-adv">
                      {inspField("Curve", (
                        <select className="inp" value={rx.curve} onChange={(e) => onPatch(rx.id, { curve: e.target.value })}>
                          <option value="linear">Envelope</option>
                          <option value="pulse">Pulse</option>
                          <option value="smooth">Smooth</option>
                        </select>
                      ))}
                      {inspParam("Threshold", rx.threshold ?? 0, 0, 0.9, 0.01, (rx.threshold ?? 0).toFixed(2), (v) => onPatch(rx.id, { threshold: v }))}
                      {inspParam("Min", rx.min ?? 0, -2, 2, 0.05, (rx.min ?? 0).toFixed(2), (v) => onPatch(rx.id, { min: v }))}
                      {inspParam("Max", rx.max ?? 1, -2, 3, 0.05, (rx.max ?? 1).toFixed(2), (v) => onPatch(rx.id, { max: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: "0 0 76px", margin: 0 }}>Invert</span>
                        {inspSwitch(!!rx.invert, () => onPatch(rx.id, { invert: !rx.invert }))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <button className="fx-add" style={{ width: "100%", justifyContent: "center", marginTop: 4 }} onClick={onAdd}>+ Add reaction</button>
      </>
    );
  }
  function inspLayoutTab(it: Item, patch: (p: Record<string, unknown>) => void) {
    const box = itemBoxPx(it, project.width, project.height);
    const fr = it.frame ?? { x: box.x / project.width, y: box.y / project.height, w: box.w / project.width, h: box.h / project.height };
    const setFrame = (partial: Partial<typeof fr>) => {
      const nf = clampFrameToCanvas({ ...fr, ...partial });
      patch({ frame: nf, x: nf.x + nf.w / 2, y: nf.y + nf.h / 2, scale: Math.max(0.05, nf.w) });
    };
    const alignBtn = (key: string, title: string, content: React.ReactNode, act: () => void) => (
      <button key={key} type="button" className="icon-btn" title={title} style={{ width: 24, height: 24, flex: "none", display: "grid", placeItems: "center", padding: 0, borderRadius: 6 }} onClick={act}>{content}</button>
    );
    const ic = (paths: React.ReactNode) => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths}</svg>
    );
    return (
      <>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <div>
            <div className="sec-title" style={{ marginTop: 2 }}>Align</div>
            <div style={{ display: "flex", gap: 5, marginBottom: 6, width: 124, justifyContent: "center" }}>
              {alignBtn("rl", "Rotate -90°", ic(<><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></>), () => patch({ rotation: (((it.rotation ?? 0) - 90) % 360 + 360) % 360 }))}
              {alignBtn("fh", "Flip horizontal", ic(<><path d="M12 3v18" /><path d="M8.5 8.5 4 12l4.5 3.5" /><path d="M15.5 8.5 20 12l-4.5 3.5" /></>), () => patch({ flipX: !it.flipX }))}
              {alignBtn("fv", "Flip vertical", ic(<><path d="M3 12h18" /><path d="M8.5 8.5 12 4l3.5 4.5" /><path d="M8.5 15.5 12 20l3.5-4.5" /></>), () => patch({ flipY: !it.flipY }))}
              {alignBtn("rr", "Rotate +90°", ic(<><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>), () => patch({ rotation: (((it.rotation ?? 0) + 90) % 360 + 360) % 360 }))}
            </div>
            <svg viewBox="0 0 120 120" style={{ width: 124, height: 124, display: "block" }} aria-label="Align pad">
              <path d="M45 10h30v35h35v30h-35v35H45V75H10V45h35z" fill="#232838" stroke="#232838" strokeWidth={11} strokeLinejoin="round" />
              <g stroke="#9aa3b8" strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path d="M24 24 L18 18 M18 21.5 L18 18 L21.5 18" />
                <path d="M96 24 L102 18 M102 21.5 L102 18 L98.5 18" />
                <path d="M24 96 L18 102 M18 98.5 L18 102 L21.5 102" />
                <path d="M96 96 L102 102 M102 98.5 L102 102 L98.5 102" />
              </g>
              <polygon points="60,18 52,30 68,30" fill="#f4f6fb" />
              <polygon points="60,102 52,90 68,90" fill="#f4f6fb" />
              <polygon points="18,60 30,52 30,68" fill="#f4f6fb" />
              <polygon points="102,60 90,52 90,68" fill="#f4f6fb" />
              <circle cx={60} cy={60} r={12} fill="#f4f6fb" />
              <rect className="dpad-zone" x={45} y={6} width={30} height={38} rx={8} onClick={() => setFrame({ x: (1 - fr.w) / 2, y: 0 })}><title>Align top-center</title></rect>
              <rect className="dpad-zone" x={45} y={76} width={30} height={38} rx={8} onClick={() => setFrame({ x: (1 - fr.w) / 2, y: 1 - fr.h })}><title>Align bottom-center</title></rect>
              <rect className="dpad-zone" x={6} y={45} width={38} height={30} rx={8} onClick={() => setFrame({ x: 0, y: (1 - fr.h) / 2 })}><title>Align middle-left</title></rect>
              <rect className="dpad-zone" x={76} y={45} width={38} height={30} rx={8} onClick={() => setFrame({ x: 1 - fr.w, y: (1 - fr.h) / 2 })}><title>Align middle-right</title></rect>
              <circle className="dpad-zone" cx={60} cy={60} r={15} onClick={() => setFrame({ x: (1 - fr.w) / 2, y: (1 - fr.h) / 2 })}><title>Center</title></circle>
              <rect className="dpad-zone corner" x={4} y={4} width={26} height={26} rx={5} onClick={() => setFrame({ x: 0, y: 0 })}><title>Align top-left</title></rect>
              <rect className="dpad-zone corner" x={90} y={4} width={26} height={26} rx={5} onClick={() => setFrame({ x: 1 - fr.w, y: 0 })}><title>Align top-right</title></rect>
              <rect className="dpad-zone corner" x={4} y={90} width={26} height={26} rx={5} onClick={() => setFrame({ x: 0, y: 1 - fr.h })}><title>Align bottom-left</title></rect>
              <rect className="dpad-zone corner" x={90} y={90} width={26} height={26} rx={5} onClick={() => setFrame({ x: 1 - fr.w, y: 1 - fr.h })}><title>Align bottom-right</title></rect>
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="sec-title" style={{ marginTop: 2 }}>Timing</div>
            <div style={{ marginBottom: 14 }}>
              {inspField("Start (s)", (
                <input className="inp" type="number" step={0.1} min={0} value={it.inPoint ?? 0} onChange={(e) => patch({ inPoint: Math.max(0, parseFloat(e.target.value) || 0) })} />
              ))}
            </div>
            <div style={{ marginBottom: 14 }}>
              {inspField("Length (s)", (
                <input className="inp" type="number" step={0.1} min={0} value={(it.len ?? 0) > 0 ? it.len : Math.max(0.1, duration - (it.inPoint ?? 0))} onChange={(e) => { const vMaxL = videoMaxLenOf(it); patch({ len: Math.min(Math.max(0, parseFloat(e.target.value) || 0), vMaxL ?? Number.POSITIVE_INFINITY) }); }} />
              ))}
            </div>
          </div>
        </div>
        <div className="sec-title">Transform</div>
        <p className="field-hint" style={{ margin: "-4px 0 10px" }}>Drag on the canvas to move, resize or rotate. Shift locks the ratio while resizing.</p>
        {inspParam("Position X", fr.x, -0.5, 1.5, 0.01, fr.x.toFixed(2), (v) => setFrame({ x: v }))}
        {inspParam("Position Y", fr.y, -0.5, 1.5, 0.01, fr.y.toFixed(2), (v) => setFrame({ y: v }))}
        {inspParam("Width", fr.w, 0.02, 2, 0.01, fr.w.toFixed(2), (v) => setFrame({ w: v, ...(it.aspectLock ? { h: v * (fr.h / Math.max(0.01, fr.w)) } : {}) }))}
        {inspParam("Height", fr.h, 0.02, 2, 0.01, fr.h.toFixed(2), (v) => setFrame({ h: v, ...(it.aspectLock ? { w: v * (fr.w / Math.max(0.01, fr.h)) } : {}) }))}
        {inspParam("Rotation", (it.rotation ?? 0) % 360, -180, 180, 1, `${Math.round(it.rotation ?? 0)}°`, (v) => patch({ rotation: v }))}
        <div className="sec-title">Keyframe</div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <select className="inp" style={{ flex: 1 }} value={kfProp} onChange={(e) => setKfProp(e.target.value as AnimProp)}>
            {(["opacity", "scale", "x", "y", "rotation"] as AnimProp[]).filter((pr) => it.type !== "background" || pr === "opacity").map((pr) => (<option key={pr} value={pr}>{ANIM_LABELS[pr]}</option>))}
          </select>
          <button className="btn" onClick={() => addKeyframeFor(it.id, kfProp)}>◆ Add at playhead</button>
        </div>
        <p className="field-hint">Diamonds on the clip are automation keys — click one to edit or delete it.</p>
      </>
    );
  }
  function splineMotionOf(tgt: NonNullable<typeof splineTarget>): import("./types").MotionItem | undefined {
    for (const s of project.scenes) {
      if (tgt.kind === "sceneFx") {
        if (s.id !== tgt.sceneId) continue;
        return s.effects?.find((e) => e.id === tgt.fxId)?.motions?.find((m) => m.id === tgt.motionId);
      }
      const it = s.items.find((i) => i.id === tgt.itemId);
      if (!it) continue;
      if (tgt.kind === "item") return it.motions?.find((m) => m.id === tgt.motionId);
      return it.effects?.find((e) => e.id === tgt.fxId)?.motions?.find((m) => m.id === tgt.motionId);
    }
    return undefined;
  }
  function patchSplineMotion(patch: Partial<import("./types").MotionItem>) {
    if (!splineTarget) return;
    const tgt = splineTarget;
    const patchList = (list: import("./types").MotionItem[]) => list.map((m) => (m.id === tgt.motionId ? { ...m, ...patch } : m));
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) => {
        if (tgt.kind === "sceneFx") {
          if (s.id !== tgt.sceneId) return s;
          return { ...s, effects: (s.effects ?? []).map((e) => (e.id === tgt.fxId ? { ...e, motions: patchList(e.motions ?? []) } : e)) };
        }
        if (tgt.sceneId && s.id !== tgt.sceneId) return s;
        return {
          ...s,
          items: s.items.map((it) => {
            if (it.id !== tgt.itemId) return it;
            if (tgt.kind === "item") return { ...it, motions: patchList(it.motions ?? []) } as Item;
            return { ...it, effects: (it.effects ?? []).map((e) => (e.id === tgt.fxId ? { ...e, motions: patchList(e.motions ?? []) } : e)) } as Item;
          }),
        };
      }),
    }));
  }
  useEffect(() => {
    if (splineTarget && !splineMotionOf(splineTarget)) setSplineTarget(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, splineTarget]);

  function inspAnimTab(
    motions: import("./types").MotionItem[],
    onPatchList: (list: import("./types").MotionItem[]) => void,
    onCopyAll?: (mo: import("./types").MotionItem) => void,
    menuTarget: "item" | "fx" = "item",
    target?: { kind: "item" | "layerFx" | "sceneFx"; sceneId?: string; itemId?: string; fxId?: string },
  ) {
    const patchOne = (id: string, patch: Partial<import("./types").MotionItem>) =>
      onPatchList(motions.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    const toggleOpen = (id: string) => {
      const willOpen = openMotionId !== id;
      setOpenMotionId(willOpen ? id : null);
      if (target) setSplineTarget(willOpen ? { ...target, motionId: id } : null);
    };
    return (
      <>
        <div className="sec-title" style={{ marginTop: 2 }}>Motions</div>
        <p className="field-hint">Entrance/exit animations for this layer — add as many as you like from the dropdown, toggle or delete each one. Canvas motion-path handles edit the first motion of each kind.</p>
        {motions.map((mo) => {
          const open = openMotionId === mo.id;
          const label = MOTION_TYPES.find((t) => t[0] === mo.type)?.[1] ?? mo.type;
          return (
            <div key={mo.id} className="motion-card">
              <div className="motion-head">
                {inspSwitch(mo.on, () => patchOne(mo.id, { on: !mo.on }))}
                <button type="button" className="rx-title" onClick={() => toggleOpen(mo.id)}>{mo.when === "in" ? "Entrance" : "Exit"} · {label}</button>
                <button type="button" className="icon-btn small" onClick={() => toggleOpen(mo.id)}>{open ? "⌄" : "›"}</button>
                <button type="button" className="icon-btn small" title="Delete motion" onClick={() => { onPatchList(motions.filter((m) => m.id !== mo.id)); if (splineTarget?.motionId === mo.id) setSplineTarget(null); }}>{trashSvg}</button>
              </div>
              {open && (
                <>
                  {inspField("When", (
                    <select className="inp" value={mo.when} onChange={(e) => patchOne(mo.id, { when: e.target.value as "in" | "out" })}>
                      <option value="in">Entrance</option>
                      <option value="out">Exit</option>
                    </select>
                  ))}
                  {inspField("Type", (
                    <select className="inp" value={mo.type} onChange={(e) => patchOne(mo.id, { type: e.target.value })}>
                      {MOTION_TYPES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
                    </select>
                  ))}
                  {["slide", "bump", "bounce", "elastic", "roll", "drop", "float", "spiral", "zigzag", "arc", "flip", "wipe", "center"].includes(mo.type) && (
                    <>
                      {inspField("Direction", (
                        <select className="inp" value={mo.dir ?? "left"} onChange={(e) => patchOne(mo.id, { dir: e.target.value })}>
                          <option value="left">From left</option><option value="right">From right</option>
                          <option value="top">From top</option><option value="bottom">From bottom</option>
                          <option value="top-left">Top-left</option><option value="top-right">Top-right</option>
                          <option value="bottom-left">Bottom-left</option><option value="bottom-right">Bottom-right</option>
                        </select>
                      ))}
                      {inspParam("Distance", mo.dist ?? 0.35, 0.05, 1, 0.01, (mo.dist ?? 0.35).toFixed(2), (v) => patchOne(mo.id, { dist: v }))}
                    </>
                  )}
                  {inspField("Easing", (
                    <select className="inp" value={mo.easing} onChange={(e) => patchOne(mo.id, { easing: e.target.value })}>
                      {MOTION_EASES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
                    </select>
                  ))}
                  {mo.easing === "custom" && (
                    <>
                      {([0, 1, 2, 3] as const).map((i) => {
                        const b = mo.bezier ?? [0.25, 0.8, 0.35, 1];
                        return inspParam(`Bezier ${i + 1}`, b[i], 0, 1, 0.01, b[i].toFixed(2), (v) => { const nb: [number, number, number, number] = [...b] as [number, number, number, number]; nb[i] = v; patchOne(mo.id, { bezier: nb, points: undefined }); });
                      })}
                      <p className="field-hint">Bend the movement path itself on the canvas while this motion is open.</p>
                    </>
                  )}
                  {inspParam("Delay (s)", mo.delay, 0, 5, 0.05, mo.delay.toFixed(2), (v) => patchOne(mo.id, { delay: v }))}
                  {inspParam("Duration (s)", mo.dur, 0.1, 5, 0.05, mo.dur.toFixed(2), (v) => patchOne(mo.id, { dur: v }))}
                  {onCopyAll && (
                    <button className="fx-add" style={{ width: "100%", justifyContent: "center", marginTop: 6 }} onClick={() => onCopyAll(mo)}>
                      + Copy to all layers (stagger +0.15s)
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
        <button
          className="fx-add"
          style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
          onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMotionMenuFor({ target: menuTarget, x: r.left, y: r.bottom + 4 }); }}
        >
          + Add motion
        </button>
        {motionMenuFor?.target === menuTarget && (
          <div className="row-menu" style={{ left: Math.max(8, Math.min(motionMenuFor.x, window.innerWidth - 230)), top: Math.max(8, Math.min(motionMenuFor.y, window.innerHeight - 390)), maxHeight: 380, overflowY: "auto" }}>
            {MOTION_TYPES.filter(([v]) => v !== "none").map(([v, l]) => (
              <button key={v} onClick={() => {
                onPatchList([...motions, { id: uid(), on: true, when: "in", type: v, easing: "easeOut", delay: 0, dur: 0.6, dir: "left", dist: 0.35 }]);
                setMotionMenuFor(null);
                pushToast("Motion added");
              }}>{l}</button>
            ))}
          </div>
        )}
      </>
    );
  }

  const errCount = debugEntries.filter((e) => e.level === "error").length;
  const warnCount = debugEntries.filter((e) => e.level === "warn").length;
  const filteredDebug = debugOnlyProblems
    ? debugEntries.filter((e) => e.level === "error" || e.level === "warn")
    : debugEntries;

  function downloadDebugLog() {
    const text = debugEntries
      .map((e) => `[${e.time}] ${e.level.toUpperCase()} ${e.source}: ${e.message}`)
      .join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pulseviz-debug.log";
    a.click();
    URL.revokeObjectURL(url);
  }

  const reactionsSection = (<>
<div className="automation">
                  <div className="ctl-label">Reactions</div>
                  <div className="muted small" style={{ marginBottom: 4 }}>
                    Ayarı müziğe bağla: preset seç veya parametrenin yanındaki ⚡ düğmesini aç.
                    Başlıktaki mini grafik reaksiyonun canlı çalıştığını gösterir.
                  </div>
                  <div className="fx-extra" style={{ paddingLeft: 0 }}>
                    {REACTION_PRESETS.map((p) => (
                      <button key={p.name} className="fx-chip" onClick={() => addReactionPreset(p)}>
                        ⚡ {p.name}
                      </button>
                    ))}
                  </div>
                  {itemReactionEntries.map((entry) =>
                    renderReactionCard(entry, {
                      settingsOptions: [
                        ...PROP_SETTINGS.filter((s) => selected?.type !== "background" || s === "opacity").map((s) => ({ value: s, label: ANIM_LABELS[s] })),
                        ...(selected?.type === "spectrum" ? PARAM_SETTINGS.map((s) => ({ value: s, label: PARAM_LABELS[s] })) : []),
                      ],
                      onSetting: (ns) => changeReactionSetting(entry, ns),
                      onBinding: (b) => setItemReaction(entry.setting, b),
                      onRemove: () => setItemReaction(entry.setting, undefined),
                    }),
                  )}
                  {itemReactionEntries.length === 0 && (
                    <div className="muted small">Reaksiyon yok — yukarıdan preset seç veya ⚡ düğmesiyle parametre bağla.</div>
                  )}
                </div>

                  </>);

  // Timeline şeritleri (referans lane modeli: tür grupları + çakışmasız atama)
  interface TlClip { laneKind: "element" | "visualizer" | "overlay" | "effect" | "audio"; sceneId: string; item?: Item; fx?: SceneEffect; start: number; end: number }
  interface TlLane { id: string; kind: string; label: string; color: string; clips: TlClip[] }
  const tlLanes: TlLane[] = (() => {
    const clips: TlClip[] = [];
    for (const scene of project.scenes) {
      for (const it of scene.items) {
        const kind = it.type === "spectrum" ? "visualizer" : it.type === "overlay" ? "overlay" : "element";
        const start = it.inPoint ?? 0;
        const end = (it.len ?? 0) > 0 ? start + (it.len as number) : Math.max(start + 0.2, duration || start + 0.2);
        clips.push({ laneKind: kind as TlClip["laneKind"], sceneId: scene.id, item: it, start, end });
      }
      for (const fx of scene.effects ?? []) {
        if (fx.applyTo && fx.applyTo.length) continue;
        const start = fx.inPoint ?? 0;
        const end = (fx.len ?? 0) > 0 ? start + (fx.len as number) : Math.max(start + 0.2, duration || start + 0.2);
        clips.push({ laneKind: "effect", sceneId: scene.id, fx, start, end });
      }
    }
    clips.reverse();
    const labels: Record<string, string> = { element: "Elements", visualizer: "Visualizers", overlay: "Overlays", effect: "Effects" };
    const colors: Record<string, string> = { element: "#10b981", visualizer: "#8b5cf6", overlay: "#f59e0b", effect: "#ec4899" };
    const lanes: TlLane[] = [];
    for (const clip of clips) {
      let lane = lanes.find((l) => l.kind === clip.laneKind && !l.clips.some((c) => !(clip.end <= c.start || clip.start >= c.end)));
      if (!lane) {
        const n = lanes.filter((l) => l.kind === clip.laneKind).length;
        lane = { id: `${clip.laneKind}-${n}`, kind: clip.laneKind, label: labels[clip.laneKind] + (n > 0 ? ` ${n + 1}` : ""), color: colors[clip.laneKind], clips: [] };
        lanes.push(lane);
      }
      lane.clips.push(clip);
    }
    lanes.push({
      id: "audio",
      kind: "audio",
      label: "Audio",
      color: "#38bdf8",
      clips: tracks.map((t) => ({ laneKind: "audio", sceneId: "", start: t.start, end: t.start + t.duration, trackId: t.id })),
    });
    return lanes;
  })();
  function tlTimeStr(t: number): string {
    const m = Math.floor(t / 60);
    const s = t % 60;
    return `${m}:${s.toFixed(1).padStart(4, "0")}`;
  }

  // ⚡ slider bağlantı bağlamı (Style sekmesinde ayarlar, Layout'ta transform)
  {
    const withSlug = (cur: Partial<Record<string, ReactorBinding>> | undefined, slug: string, b: ReactorBinding | undefined) => {
      const next = { ...(cur ?? {}) };
      if (b) next[slug] = b; else delete next[slug];
      return next;
    };
    if (inspTab === "style" && !stemSelected && selectedSceneFxObj && selectedSceneFx) {
      rxCtxRef.current = {
        kind: "fx",
        get: (s) => selectedSceneFxObj.paramRx?.[s],
        set: (s, b) => patchSelectedSceneFx({ paramRx: withSlug(selectedSceneFxObj.paramRx, s, b) }),
      };
    } else if (inspTab === "style" && selectedFxObj && selected) {
      rxCtxRef.current = {
        kind: "fx",
        get: (s) => selectedFxObj.paramRx?.[s],
        set: (s, b) => patchSelectedFx({ paramRx: withSlug(selectedFxObj.paramRx, s, b) }),
      };
    } else if (inspTab === "style" && selected && !stemSelected) {
      rxCtxRef.current = {
        kind: kindOfItem(selected),
        get: (s) => selected.paramRx?.[s],
        set: (s, b) => patchSelected({ paramRx: withSlug(selected.paramRx, s, b) }),
      };
    } else if (inspTab === "layout" && selected && !stemSelected) {
      const propOf: Record<string, AnimProp> = { "position-x": "x", "position-y": "y", width: "scale", height: "scale", rotation: "rotation", opacity: "opacity" };
      rxCtxRef.current = {
        kind: "layout",
        get: (s) => { const pr = propOf[s]; return pr ? selected.reactors?.[pr] : undefined; },
        set: (s, b) => {
          const pr = propOf[s];
          if (!pr) return;
          const nr = { ...(selected.reactors ?? {}) };
          if (b) nr[pr] = b; else delete nr[pr];
          patchSelected({ reactors: nr });
        },
      };
    } else {
      rxCtxRef.current = null;
    }
  }

  const panelClosed = leftRail === null;

  // Pencere minimumu: ikonların o anki toplam ölçüsünden hesaplanır (sabit sayı yok)
  useEffect(() => {
    if (!isTauri) return;
    let alive = true;
    (async () => {
      try {
        const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
        if (!alive) return;
        const el = transportRef.current;
        if (!el) return;
        // Doğal genişlik: ikonların toplamı (esnek spacer hariç) + aralıklar + padding
        const gap = parseFloat(getComputedStyle(el).columnGap || "0") || 8;
        let tw = 0;
        let n = 0;
        for (const child of Array.from(el.children)) {
          if (child instanceof HTMLElement && !child.classList.contains("flex-1")) { tw += child.offsetWidth; n++; }
        }
        tw += gap * Math.max(0, n - 1) + 24;
        if (tw <= 0) return;
        // ray 60 + sol panel min 230 (kapalıysa 0) + ayırıcılar 16 + player doğal genişliği + sağ panel min 210 + pay 24
        const minW = Math.round(60 + (panelClosed ? 0 : 230) + 16 + tw + 210 + 24);
        await getCurrentWindow().setMinSize(new LogicalSize(minW, 700));
        pushLog(`Pencere minimumu: ${minW}px (player ${Math.round(tw)}px)`, "info", "window");
      } catch (err) {
        pushLog(`Pencere minimumu ayarlanamadı: ${String(err)}`, "warn", "window");
      }
    })();
    return () => { alive = false; };
  }, [panelClosed, trCompact]);
  const previewAspect = project.width / Math.max(1, project.height);
  const fitW = Math.max(80, Math.min(wrapSize.w - 20, (wrapSize.h - 20) * previewAspect));
  const boxW = fitW * zoom;
  const boxH = boxW / previewAspect;

  // Referans fitPreview: canvas backing boyutu = kutu x DPR (en fazla 2)
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(2, Math.round(boxW * dpr));
    const ch = Math.max(2, Math.round(boxH * dpr));
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
      lastDrawRef.current = null;
    }
  }, [boxW, boxH]);

  return (
    <div className="app">
      <input ref={audioInputRef} type="file" accept="audio/*" hidden onChange={onAudioFile} />
      <input ref={imageInputRef} type="file" accept="image/*,.avif,.bmp,.ico,.tif,.tiff,.svg" hidden onChange={onImageFile} />
      <input ref={replaceInputRef} type="file" accept="image/*,.avif,.bmp,.ico,.tif,.tiff,.svg" hidden onChange={onReplaceImageFile} />
      <input ref={videoInputRef} type="file" accept="video/*" hidden onChange={onVideoFile} />
      <input ref={projectInputRef} type="file" accept=".pulseviz,.viz,.pulse,.json,application/json" hidden onChange={onProjectFile} />
      <input ref={afxInputRef} type="file" accept=".json,.afx,application/json" hidden onChange={onAfxFile} />

            <header className="topbar">
        <div className="topbar-left">
          <a
            className="logo"
            href="#"
            title="PulseViz studio by gurkanerol"
            onClick={(e) => {
              e.preventDefault();
              setShowProjects(true);
            }}
          >
            <img src={brandUrl} alt="PulseViz" style={{ height: 30, width: "auto", display: "block" }} />
          </a>
          <input
            className="project-name"
            value={project.name}
            title="Rename the project"
            maxLength={80}
            onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))}
          />
          <span className="saved-note">Saved on this device</span>
        </div>
        <div className="topbar-center">
          <button className="icon-btn" disabled={!canUndo} onClick={undoProject} title="Undo (Ctrl+Z)">{IC.undo}</button>
          <button className="icon-btn" disabled={!canRedo} onClick={redoProject} title="Redo (Ctrl+Shift+Z)">{IC.redo}</button>
          <span className="vdiv" />
          <button
            className={`icon-btn ${snapEnabled ? "active" : ""}`}
            title="Snap to other clips' edges (alignment guides)"
            onClick={() => setSnapEnabled((v) => !v)}
          >
            {IC.magnet}
          </button>
          <button
            className={`icon-btn ${loopOn ? "active" : ""}`}
            title="Loop playback"
            onClick={() => setLoopOn((v) => !v)}
          >
            {IC.loop}
          </button>
          <button
            className={`icon-btn ${canvasSel ? "active" : ""}`}
            title="Canvas selection — when on, clicking a layer on the canvas selects it and lets you move it directly"
            onClick={() => setCanvasSel((v) => !v)}
          >
            {IC.canvas}
          </button>
        </div>
        <div className="topbar-right">
          <button
            className="icon-btn"
            title="Debug console"
            onClick={() => setShowDebug((v) => !v)}
          >
            {IC.console}
            {(errCount + warnCount) > 0 && (
              <span className={`debug-count ${errCount > 0 ? "" : "warn"}`}>{errCount + warnCount}</span>
            )}
          </button>
          <div style={{ flex: "none" }}>
            <MenuDropdown
              label="File"
              align="right"
              header="FILE"
              items={[
                { label: "Save", icon: IC.fileSave, onClick: () => saveProject() },
                { label: "Save As", icon: IC.fileSaveAs, onClick: () => saveProjectAs() },
                { label: "Projects", icon: IC.fileProjects, onClick: () => setShowProjects(true) },
                { label: "Share", icon: IC.fileShare, onClick: () => saveProjectAs() },
                { header: "Other" },
                { label: "Open Project (.pulseviz)", icon: IC.fileOpen, onClick: () => projectInputRef.current?.click() },
                { header: encoderInfo || "No encoder info" },
              ]}
            />
          </div>
          <button className="btn primary" onClick={() => { setExportDone(null); setExportDoneUrl(null); setShowExport(true); }}>
            {IC.exportUp}<span>Export</span>
          </button>
          <button className="icon-btn" title="About PulseViz studio" onClick={() => setShowAbout(true)}>
            {IC.info}
          </button>
        </div>
      </header>

      <div className="main" style={{ gridTemplateColumns: panelClosed ? `60px 8px minmax(0, 1fr) 8px minmax(210px, ${rightW}px)` : `60px minmax(230px, ${leftW}px) 8px minmax(0, 1fr) 8px minmax(210px, ${rightW}px)` }}>
        {/* SOL: ikon rayı + bölüm paneli */}
        <nav className="rail" aria-label="Studio panels">
            {(
              [
                ["layers", "Layers", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polygon points="12,3 21,8 12,13 3,8" fill="currentColor" /><polyline points="3,12.5 12,17.5 21,12.5" /><polyline points="3,16.5 12,21.5 21,16.5" /></svg>],
                ["visualizers", "Visualizers", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="10" x2="3" y2="14" /><line x1="6.6" y1="6.5" x2="6.6" y2="17.5" /><line x1="10.2" y1="3.5" x2="10.2" y2="20.5" /><line x1="13.8" y1="7.5" x2="13.8" y2="16.5" /><line x1="17.4" y1="5" x2="17.4" y2="19" /><line x1="21" y1="9.5" x2="21" y2="14.5" /></svg>],
                ["overlays", "Overlays", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="12" height="12" rx="2" fill="currentColor" stroke="none" /><rect x="9" y="4" width="12" height="12" rx="2" /></svg>],
                ["effects", "Effects", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3.5l1.4 3.6 3.6 1.4-3.6 1.4L10 13.5l-1.4-3.6L5 8.5l3.6-1.4L10 3.5z" fill="currentColor" /><path d="M18 12l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" fill="currentColor" /><path d="M6.5 15.5l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5z" /></svg>],
                ["transform", "Transform", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="12" height="12" rx="2" /><rect x="9" y="4" width="12" height="12" rx="2" fill="currentColor" stroke="none" /></svg>],
                ["templates", "Templates", <svg key="i" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" /><rect x="3" y="3" width="3" height="3" rx="0.6" fill="currentColor" stroke="none" /><rect x="18" y="3" width="3" height="3" rx="0.6" fill="currentColor" stroke="none" /><rect x="3" y="18" width="3" height="3" rx="0.6" fill="currentColor" stroke="none" /><rect x="18" y="18" width="3" height="3" rx="0.6" fill="currentColor" stroke="none" /></svg>],
              ] as const
            ).map(([id, label, icon]) => (
              <button
                key={id}
                className={`rail-btn ${leftRail === id ? "active" : ""}`}
                title={label}
                onClick={() => setLeftRail(leftRail === id ? null : id)}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </nav>
        {!panelClosed && (
        <aside className="panel">
          <div className="left-stack">
          <div className="panel-head">
            <div className="min-w-0">
              <h2>{PANEL_META[leftRail ?? "layers"][0]}</h2>
              {leftRail !== "layers" && <p>{PANEL_META[leftRail ?? "layers"][1]}</p>}
            </div>
            {leftRail === "layers" && (
              <button className="icon-btn small" id="panelAddBtn" style={{ paddingLeft: 12, paddingRight: 14 }} title="Add element / visualizer / overlay / effect" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAddMenuPos({ x: Math.max(8, Math.min(r.left + r.width / 2 - 119, window.innerWidth - 246)), y: r.bottom + 6 }); setShowAddMenu((v) => !v); }}>
                {IC.addPlus}
                <span>Add</span>
              </button>
            )}
            <button className="icon-btn small" title="Close panel" onClick={() => setLeftRail(null)}><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="16,5 6,12 16,19" /></svg></button>
          </div>
          <div className="panel-body">
          {showAddMenu && leftRail === "layers" && (
            <div className="add-menu" style={{ position: "fixed", left: addMenuPos.x, top: addMenuPos.y }} onClick={(e) => e.stopPropagation()}>
              <div className="add-menu-title">ADD TO PROJECT</div>
              <div className="add-menu-group">VISUALIZERS</div>
              {REF_VIZ.map((v) => (
                <button key={v.id} className="add-menu-item" onClick={() => { addRefVisualizer(v.id); setShowAddMenu(false); }}>
                  <span className="add-menu-ic"><SpectrumIcon style={v.style} /></span>{v.label}
                </button>
              ))}
              <div className="add-menu-group">ELEMENTS</div>
              <button className="add-menu-item" onClick={() => { void pickAudio(); setShowAddMenu(false); }}><span className="add-menu-ic">♫</span>Music (audio file)</button>
              <button className="add-menu-item" onClick={() => { void pickVideo(); setShowAddMenu(false); }}><span className="add-menu-ic">▦</span>Video (video file)</button>
              <button className="add-menu-item" onClick={() => { addRefText(); setShowAddMenu(false); }}><span className="add-menu-ic">T</span>Text</button>
              <button className="add-menu-item" onClick={() => { void pickImage(); setShowAddMenu(false); }}><span className="add-menu-ic">▣</span>Cover art</button>
              <button className="add-menu-item" onClick={() => { addRefLogo(); setShowAddMenu(false); }}><span className="add-menu-ic">◎</span>Logo</button>
              <button className="add-menu-item" onClick={() => { addRefShape(); setShowAddMenu(false); }}><span className="add-menu-ic">⬢</span>Shape</button>
              <button className="add-menu-item" onClick={() => { addRefBackdrop(); setShowAddMenu(false); }}><span className="add-menu-ic">▤</span>Gradient backdrop</button>
              <button className="add-menu-item" onClick={() => { addYoutube(); setShowAddMenu(false); }}><span className="add-menu-ic">▶</span>YouTube Subscribe</button>
              <button className="add-menu-item" onClick={() => { addSubscribe(); setShowAddMenu(false); }}><span className="add-menu-ic">♥</span>Subscribe Button</button>
              <button className="add-menu-item" onClick={() => { addBell(); setShowAddMenu(false); }}><span className="add-menu-ic">🔔</span>Notification Bell</button>
              <button className="add-menu-item" onClick={() => { addLike(); setShowAddMenu(false); }}><span className="add-menu-ic">👍</span>Like Button</button>
              <button className="add-menu-item" onClick={() => { addConfetti(); setShowAddMenu(false); }}><span className="add-menu-ic">🎉</span>Confetti</button>
              <div className="add-menu-group">OVERLAYS</div>
              {REF_OVERLAYS.map((o) => (
                <button key={o.id} className="add-menu-item" onClick={() => { addRefOverlay(o.id); setShowAddMenu(false); }}>
                  <span className="add-menu-ic">{o.icon}</span>{o.label}
                </button>
              ))}
              <div className="add-menu-group">EFFECTS</div>
              {EFFECT_PANEL_CATALOG.map((c) => (
                <button key={c.type} className="add-menu-item"
                  onMouseEnter={() => setHoverFx({ kind: "scene", sceneId: activeScene?.id ?? project.scenes[0]?.id ?? "", type: c.type })}
                  onMouseLeave={() => setHoverFx(null)}
                  onClick={() => { addWholeFrameEffect(c.type); setShowAddMenu(false); }}>
                  {c.label}
                </button>
              ))}
              <div className="add-menu-foot">Effects link to the selected layer.</div>
              <button className="add-menu-item" onClick={() => { addScene(); setShowAddMenu(false); }}><span className="add-menu-ic">+</span>New scene</button>
            </div>
          )}
          
          {leftRail === "layers" && (
            <div>
              {layerRows.length === 0 && (
                <div className="dropzone" title="Click to add an element" onClick={() => setShowAddMenu(true)}>
                  <div className="dz-title">No layers yet.</div>
                  <p className="dz-sub">Click here to add a visualizer, text, picture or effect.</p>
                </div>
              )}
              {layerRows.map((row) => renderLayerRow(row))}
            </div>
          )}

          {leftRail === "visualizers" && (
            <div>
              <div className="card-grid">
                {REF_VIZ.map((v) => (
                  <button key={v.id} className="card" title={`${v.label} ekle`} onClick={() => addRefVisualizer(v.id)}>
                    <PreviewThumb items={(() => { const it = makeSpectrum(v.style); it.name = v.label; it.colors = ["#22d3ee", "#a855f7", "#f472b6"]; it.colorA = "#22d3ee"; it.colorB = "#a855f7"; it.glow = 14; it.frame = { x: 0, y: 0, w: 1, h: 1 }; return [it]; })()} />
                    <span className="card-name">{v.label}{v.group === "3D" ? " · 3D" : ""}</span>
                  </button>
                ))}
              </div>
              <p className="field-hint" style={{ marginTop: 10 }}>3D visualizers are included locally — every type above is available.</p>
            </div>
          )}

          {leftRail === "overlays" && (
            <div>
              <div className="card-grid">
                {REF_OVERLAYS.map((o) => (
                  <button key={o.id} className="card" title={`${o.label} ekle`} onClick={() => addRefOverlay(o.id)}>
                    <PreviewThumb items={[makeOverlay(o.id)]} />
                    <span className="card-name">{o.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {leftRail === "effects" && (
            <div>
              <div className="card-grid">
                {EFFECT_PANEL_CATALOG.map((c) => (
                  <button key={c.type} className="card fx-card" title={`${c.label} ekle`} onMouseEnter={() => setHoverFx({ kind: "scene", sceneId: activeScene?.id ?? project.scenes[0]?.id ?? "", type: c.type })} onMouseLeave={() => setHoverFx(null)} onClick={() => addWholeFrameEffect(c.type)}>
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>{FX_ICONS[c.type] ?? threeStarSvg}</span>
                    <span className="card-name">{c.label}</span>
                  </button>
                ))}
              </div>
              <p className="field-hint" style={{ marginTop: 10 }}>Full-frame GPU effects. Drag their clips on the timeline to time them.</p>
            </div>
          )}

          {leftRail === "transform" && (
            <div>
              <p className="field-hint" style={{ margin: "0 0 6px" }}>
                Drag a transition onto a timeline cut or clip — it snaps to clip edges and cuts; dropping mid-clip applies it there. Or click one, then click a clip on the timeline to apply it at that clip's start.
              </p>
              <div className="sec-title">Video transitions · {TRANSITION_DEFS.length}</div>
              <div className="card-grid">
                {TRANSITION_DEFS.map((t) => (
                  <button
                    key={t.id}
                    className="tr-card"
                    title={`${t.label} — drag onto a timeline cut or clip (or click, then click a clip)`}
                    style={{ cursor: "grab", ...(pendingTransition === t.id ? { borderColor: "#38bdf8" } : {}) }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      const startX = e.clientX, startY = e.clientY;
                      let moved = false;
                      setTrDrag({ defId: t.id, x: e.clientX, y: e.clientY, snapT: null });
                      const mv = (ev: PointerEvent) => {
                        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
                        if (!moved) return;
                        const tgt = trDropTarget(ev.clientX, ev.clientY);
                        setTrDrag({ defId: t.id, x: ev.clientX, y: ev.clientY, snapT: tgt?.t ?? null });
                      };
                      const up = (ev: PointerEvent) => {
                        window.removeEventListener("pointermove", mv);
                        window.removeEventListener("pointerup", up);
                        setTrDrag(null);
                        if (!moved) {
                          setPendingTransition(pendingTransition === t.id ? null : t.id);
                          pushToast(pendingTransition === t.id ? "Transition cancelled" : `${t.label} — now click a clip in the timeline`);
                          return;
                        }
                        const tgt = trDropTarget(ev.clientX, ev.clientY);
                        if (tgt) applyTransitionDrop(t.id, tgt);
                        else pushToast("Transition: drop onto a clip or a cut in the timeline");
                      };
                      window.addEventListener("pointermove", mv);
                      window.addEventListener("pointerup", up);
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>{TR_ICONS[t.id] ?? <span style={{ fontSize: 14 }}>◆</span>}</span>
                    <span className="card-name" style={{ display: "block" }}>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {leftRail === "templates" && (
            <div>
              <div className="seg" style={{ marginBottom: 12 }}>
                <button type="button" className={tplTab === "templates" ? "active" : ""} onClick={() => setTplTab("templates")}>Templates</button>
                <button type="button" className={tplTab === "colours" ? "active" : ""} onClick={() => setTplTab("colours")}>Colours &amp; format</button>
              </div>
              {tplTab === "templates" ? (
                <>
                <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                  <input className="inp" placeholder="Template name (optional)" value={tplSaveName} onChange={(e) => setTplSaveName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveCurrentAsTemplate(); }} />
                  <button type="button" className="btn primary" style={{ flex: "none" }} onClick={saveCurrentAsTemplate}>Save scene as template</button>
                </div>
                {customTemplates.length > 0 && (
                  <div className="card-grid" style={{ marginBottom: 14 }}>
                    {customTemplates.map((t) => (
                      <div key={t.id} className="card" title={t.name} role="button" style={{ cursor: "pointer", position: "relative" }} onClick={() => applyCustomTemplate(t)}>
                        <PreviewThumb items={t.scenes[0]?.items ?? []} effects={t.scenes[0]?.effects ?? []} bg={t.bg} />
                        <span className="badge">CUSTOM</span>
                        <span className="card-name">{t.name}</span>
                        <span className="card-desc">{t.scenes.length} scene{t.scenes.length > 1 ? "s" : ""} · {new Date(t.savedAt).toLocaleDateString()}</span>
                        <button type="button" className="icon-btn small" title="Delete template" style={{ position: "absolute", top: 6, right: 6, color: "#f87171" }} onClick={(e) => { e.stopPropagation(); deleteCustomTemplate(t.id); }}>{trashSvg}</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="card-grid">
                  {TEMPLATE_DEFS.map((t) => {
                    const built = t.build();
                    return (
                      <button key={t.id} className="card" title={t.name} onClick={() => applyTemplateDef(t)}>
                        <PreviewThumb items={built.items} effects={built.effects} bg={{ colors: t.bg.colors, direction: t.bg.direction ?? "to-bottom" }} />
                        <span className={`badge ${t.needsImage ? "" : "free"}`}>{t.needsImage ? "COVER" : "NO COVER NEEDED"}</span>
                        <span className="card-name">{t.name}</span>
                        <span className="card-desc">{t.description}</span>
                      </button>
                    );
                  })}
                </div>
                </>
              ) : (
                <div>
                  <div className="sec-title">Canvas format</div>
                  <div className="seg">
                    {(([[16, 9], [9, 16], [1, 1], [4, 5]] as const).map(([aw, ah]) => {
                      const cur = project.width / project.height;
                      const on = Math.abs(cur - aw / ah) < 0.02;
                      return (
                        <button key={`${aw}:${ah}`} type="button" className={on ? "active" : ""} onClick={() => { const dims = aw === 16 ? [1280, 720] : ah === 16 ? [720, 1280] : aw === 1 ? [1080, 1080] : [1080, 1350]; setProject((p) => ({ ...p, width: dims[0], height: dims[1] })); resetViewport(); }}>
                          {aw}:{ah}
                        </button>
                      );
                    }))}
                  </div>
                  <div className="sec-title">Background</div>
                  {(project.bg?.colors ?? ["#05060a", "#111827"]).map((c, i, arr) => (
                    <div key={i} className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px" }}>
                      <input type="color" value={toHexColor(c)} style={{ width: 30, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }}
                        onChange={(e) => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).map((cc, j) => (j === i ? e.target.value : cc)), direction: p.bg?.direction ?? "to-bottom" } }))} />
                      <input className="inp" value={c} style={{ flex: 1 }}
                        onChange={(e) => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).map((cc, j) => (j === i ? e.target.value : cc)), direction: p.bg?.direction ?? "to-bottom" } }))} />
                      {arr.length > 2 && (
                        <button className="icon-btn small" title="Remove colour" onClick={() => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).filter((_, j) => j !== i), direction: p.bg?.direction ?? "to-bottom" } }))}>🗑</button>
                      )}
                    </div>
                  ))}
                  {(project.bg?.colors?.length ?? 2) < 6 && (
                    <button className="fx-add" style={{ marginBottom: 8 }} onClick={() => setProject((p) => ({ ...p, bg: { colors: [...(p.bg?.colors ?? ["#05060a", "#111827"]), "#312e81"], direction: p.bg?.direction ?? "to-bottom" } }))}>+ Add colour</button>
                  )}
                  <label className="field">
                    <span>Gradient direction</span>
                    <select className="inp" value={project.bg?.direction ?? "to-bottom"}
                      onChange={(e) => setProject((p) => ({ ...p, bg: { colors: p.bg?.colors ?? ["#05060a", "#111827"], direction: e.target.value as NonNullable<Project["bg"]>["direction"] } }))}>
                      <option value="to-bottom">to-bottom</option>
                      <option value="to-right">to-right</option>
                      <option value="diagonal">diagonal</option>
                      <option value="radial">radial</option>
                    </select>
                  </label>
                  <div className="sec-title">Palettes</div>
                  <div className="card-grid">
                    {PALETTES_REF.map((pal) => (
                      <button key={pal.name} className="card" title={pal.name} onClick={() => applyPalette(pal.colors)}>
                        <span style={{ display: "flex", gap: 4 }}>
                          {pal.colors.map((c) => (<span key={c} style={{ flex: 1, height: 16, borderRadius: 4, background: c }} />))}
                        </span>
                        <span className="card-name">{pal.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          </div>{/* panel-body (kaydırılabilir) */}


          </div>
        </aside>
        )}

        <div
          className="resize-handle"
          title="Sol panel genişliği (çift tık: sıfırla)"
          onPointerDown={(e) => onResizeDown(e, "left")}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
          onDoubleClick={resetWidths}
        />

        {/* ORTA: ÖNİZLEME + TIMELINE */}
        <section className="stage" style={{ position: "relative" }}>
          <div
            className="preview-wrap"
            ref={previewWrapRef}
            onScroll={(e) => { panRef.current = { x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop }; }}
            onPointerDown={(e) => {
              // Canvas dışı boş alana tıklama → seçimden çık (sahne seçimine dön)
              if (e.target === e.currentTarget) {
                if (selectedInfo) setSelectedSceneId(selectedInfo.scene.id);
                setSelectedId(null);
                setSelectedFx(null);
                setStemSelected(false);
                setShowFxMenu(false);
              }
            }}
          >
            <div className="preview-box" style={{ width: boxW, height: boxH }}>
            <canvas
              ref={canvasRef}
              style={{ width: "100%", height: "100%", display: "block" }}
                            title="Sürükle: katmanı taşı / Alt+boş alan: canvas'ı kaydır · Çift tık: sıfırla · Snap açıkken kenarlar hizalanır"
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onPointerCancel={onCanvasPointerUp}
              onDoubleClick={resetViewport}
            />
            {duration === 0 && layerRows.length === 0 && (
              <div className="empty-state">
                <div className="drop-card">
                  <div className="drop-icon"><img src={brandUrl} alt="PulseViz" style={{ display: "block", width: 190, maxWidth: "100%", height: "auto" }} /></div>
                  <div className="drop-actions">
                    <button className="btn primary" onClick={() => void pickAudio()}>Choose a song</button>
                    <button className="btn" onClick={() => void pickVideo()}>Add video</button>
                    <button className="btn" onClick={() => addRefShape()}>Shape</button>
                    <button className="btn" onClick={() => addRefOverlay((REF_OVERLAYS[0]?.id ?? "starfield") as import("./types").OverlayKind)}>Overlay</button>
                    <button className="btn" onClick={() => addRefVisualizer("bars")}>Visualizer</button>
                    <button className="btn" onClick={() => addYoutube()}>YouTube</button>
                    <button className="btn" onClick={() => addBell()}>Bell</button>
                    <button className="btn" onClick={() => addLike()}>Like</button>
                    <button className="btn" onClick={() => addConfetti()}>Confetti</button>
                  </div>
                </div>
              </div>
            )}
            {analysing && (
              <div className="analysing">
                <span className="spinner" /><span>Analysing… {analysing.total > 0 ? `${Math.round((analysing.done / analysing.total) * 100)}%` : ""}</span>
              </div>
            )}
            </div>
            {selected && selected.type !== "background" && canvasRef.current && previewWrapRef.current && (() => {
              const bb = itemBBox(selected);
              const crect = canvasRef.current.getBoundingClientRect();
              const wrect = previewWrapRef.current.getBoundingClientRect();
              const left = crect.left - wrect.left + (previewWrapRef.current?.scrollLeft ?? 0) + (bb.cx - bb.hw) * crect.width;
              const top = crect.top - wrect.top + (previewWrapRef.current?.scrollTop ?? 0) + (bb.cy - bb.hh) * crect.height;
              const bw = bb.hw * 2 * crect.width;
              const bh = bb.hh * 2 * crect.height;
              // Çoklu seçimde TEK kutu: tüm üyeleri kuşatan grup çerçevesi (aktif kutu çizilmez)
              const isMulti = selectedIds.length > 1;
              const ufr = isMulti ? groupUnionFrame(selectedIds, dragOverrideRef.current, selectedInfo?.scene.id) : null;
              const boxLeft = ufr ? crect.left - wrect.left + (previewWrapRef.current?.scrollLeft ?? 0) + ufr.x * crect.width : left;
              const boxTop = ufr ? crect.top - wrect.top + (previewWrapRef.current?.scrollTop ?? 0) + ufr.y * crect.height : top;
              const boxW = ufr ? ufr.w * crect.width : bw;
              const boxH = ufr ? ufr.h * crect.height : bh;
              const boxAng = isMulti ? 0 : (selected?.rotation ?? 0);
              if (!selectedInfo) return null;
              const angRad = isMulti ? 0 : ((selected.rotation ?? 0) * Math.PI) / 180;
              const cxPx = boxLeft + boxW / 2;
              const cyPx = boxTop + boxH / 2;
              const blX = cxPx + (-boxW / 2) * Math.cos(angRad) - (boxH / 2) * Math.sin(angRad);
              const blY = cyPx + (-boxW / 2) * Math.sin(angRad) + (boxH / 2) * Math.cos(angRad);
              // +Efekt düğmesi sağ-üst köşede (top:-32px); menü onun altına sağa hizalı açılır
              const trX = cxPx + (boxW / 2) * Math.cos(angRad) + (boxH / 2) * Math.sin(angRad);
              const trY = cyPx + (boxW / 2) * Math.sin(angRad) - (boxH / 2) * Math.cos(angRad);
              const wrapRect = previewWrapRef.current?.getBoundingClientRect();
              const wrapW = wrapRect?.width ?? 900;
              const wrapH = wrapRect?.height ?? 600;
              const fxMenuW = 204;
              const fxMenuLeft = Math.max(8, Math.min(trX - fxMenuW, Math.max(8, wrapW - fxMenuW - 8)));
              const fxBelowTop = trY - 4;
              const belowSpace = Math.max(120, wrapH - fxBelowTop - 8);
              const aboveSpace = Math.max(120, trY - 40 - 8);
              const fxMenuFlip = belowSpace < 240 && aboveSpace > belowSpace;
              const fxMenuMaxH = Math.min(440, Math.max(140, fxMenuFlip ? aboveSpace : belowSpace));
              return (
                <>
                  {/* Çerçeve hizalama çubuğu: tek seçimde canvas'a, çokluda gruba hizalar */}
                  <div className="align-bar">
                    <button type="button" title="Sola hizala" onClick={() => alignFrames("left")}>⇤</button>
                    <button type="button" title="Yatay ortala" onClick={() => alignFrames("centerH")}>⇔</button>
                    <button type="button" title="Sağa hizala" onClick={() => alignFrames("right")}>⇥</button>
                    <button type="button" title="Üste hizala" onClick={() => alignFrames("top")}>⇑</button>
                    <button type="button" title="Dikey ortala" onClick={() => alignFrames("centerV")}>⇕</button>
                    <button type="button" title="Alta hizala" onClick={() => alignFrames("bottom")}>⇓</button>
                    {selectedIds.length > 2 && (<>
                      <span className="align-sep" />
                      <button type="button" title="Yatay dağıt" onClick={() => alignFrames("distH")}>⋯</button>
                      <button type="button" title="Dikey dağıt" onClick={() => alignFrames("distV")}>⋮</button>
                    </>)}
                  </div>
                  <div
                    ref={selBoxRef}
                    className="sel-box"
                    style={{
                      left: boxLeft, top: boxTop, width: boxW, height: boxH,
                      transform: `rotate(${boxAng}deg)`,
                    }}
                  >
                    <div className="sel-rot-stem" />
                    <button
                      className="sel-rot"
                      title="Döndür"
                      onPointerDown={(e) => onSelHandleDown(e, "rot")}
                      onPointerMove={onSelHandleMove}
                      onPointerUp={onSelHandleUp}
                      onPointerCancel={onSelHandleUp}
                    >
                      ↻
                    </button>
                    {["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((h) => (
                      <div
                        key={h}
                        className={`sel-handle h-${h}`}
                        onPointerDown={(e) => onSelHandleDown(e, h)}
                        onPointerMove={onSelHandleMove}
                        onPointerUp={onSelHandleUp}
                        onPointerCancel={onSelHandleUp}
                        onDoubleClick={(e) => onSelHandleDoubleClick(e, h)}
                      />
                    ))}
                    <div
                      className="sel-center"
                      title="Merkeze yapıştır (çift tık)"
                      onDoubleClick={(e) => onSelHandleDoubleClick(e, "center")}
                    />
                  </div>
                </>
              );
            })()}
            {(snapGuides.v.length > 0 || snapGuides.h.length > 0) && canvasRef.current && previewWrapRef.current && (() => {
              const crect = canvasRef.current.getBoundingClientRect();
              const wrect = previewWrapRef.current.getBoundingClientRect();
              const ox = crect.left - wrect.left + (previewWrapRef.current?.scrollLeft ?? 0);
              const oy = crect.top - wrect.top + (previewWrapRef.current?.scrollTop ?? 0);
              return (
                <>
                  {snapGuides.v.map((x, i) => (
                    <div key={`sv${i}`} className="snap-line snap-v" style={{ left: ox + x * crect.width, top: oy, height: crect.height }} />
                  ))}
                  {snapGuides.h.map((y, i) => (
                    <div key={`sh${i}`} className="snap-line snap-h" style={{ top: oy + y * crect.height, left: ox, width: crect.width }} />
                  ))}
                </>
              );
            })()}
            {splineTarget && canvasRef.current && previewWrapRef.current && (() => {
              const mo = splineMotionOf(splineTarget);
              if (!mo || !["slide", "bump", "bounce", "elastic", "roll", "drop", "float", "spiral", "zigzag", "arc", "shake"].includes(mo.type)) return null;
              const crect = canvasRef.current.getBoundingClientRect();
              const wrect = previewWrapRef.current.getBoundingClientRect();
              const wrapEl = previewWrapRef.current;
              const canvasLeft = crect.left - wrect.left + (wrapEl.scrollLeft ?? 0);
              const canvasTop = crect.top - wrect.top + (wrapEl.scrollTop ?? 0);
              let cxF = 0.5, cyF = 0.5;
              const tgtItem = splineTarget.itemId ? findItem(splineTarget.itemId)?.item : undefined;
              if (tgtItem) { const bb = itemBBox(tgtItem as Item); cxF = bb.cx; cyF = bb.cy; }
              const isIn = mo.when === "in";
              const refMo = { type: mo.type, dir: mo.dir, dist: mo.dist, ease: mo.easing, bezier: mo.bezier, points: mo.points, path: mo.path, pathStart: mo.pathStart, pathEnd: mo.pathEnd } as unknown as Parameters<typeof motionOffsetAt>[0];
              const startOff = motionOffsetAt(refMo, isIn, 0);
              const endOff = motionOffsetAt(refMo, isIn, 1);
              const midPt: [number, number] = [(startOff[0] + endOff[0]) / 2, (startOff[1] + endOff[1]) / 2];
              const mids: [number, number][] = mo.path && mo.path.length ? mo.path : [midPt];
              const samples = splineSamples([startOff, ...mids, endOff], 60);
              const PX = (o: [number, number]): [number, number] => [canvasLeft + (cxF + o[0]) * crect.width, canvasTop + (cyF + o[1]) * crect.height];
              const pathD = samples.map((o, i) => { const [px, py] = PX(o); return `${i === 0 ? "M" : "L"}${(px - canvasLeft).toFixed(1)} ${(py - canvasTop).toFixed(1)}`; }).join(" ");
              const [sx0, sy0] = PX(startOff);
              const [ex0, ey0] = PX(endOff);
              const onHandleDown = (idx: number) => (e: React.PointerEvent) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.altKey && mids.length > 1) { patchSplineMotion({ path: mids.filter((_, i2) => i2 !== idx) }); return; }
                const mv = (ev: PointerEvent) => {
                  const wr = previewWrapRef.current!.getBoundingClientRect();
                  const cr2 = canvasRef.current!.getBoundingClientRect();
                  const cLeft = cr2.left - wr.left + (previewWrapRef.current?.scrollLeft ?? 0);
                  const cTop = cr2.top - wr.top + (previewWrapRef.current?.scrollTop ?? 0);
                  const wrapX = ev.clientX - wr.left + (previewWrapRef.current?.scrollLeft ?? 0);
                  const wrapY = ev.clientY - wr.top + (previewWrapRef.current?.scrollTop ?? 0);
                  const offX = (wrapX - cLeft) / Math.max(1, cr2.width) - cxF;
                  const offY = (wrapY - cTop) / Math.max(1, cr2.height) - cyF;
                  patchSplineMotion({ path: mids.map((m2, i2) => (i2 === idx ? [offX, offY] as [number, number] : m2)) });
                };
                const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
                window.addEventListener("pointermove", mv);
                window.addEventListener("pointerup", up);
              };
              const onEndpointDown = (e: React.PointerEvent) => {
                e.preventDefault();
                e.stopPropagation();
                const mv = (ev: PointerEvent) => {
                  const wr = previewWrapRef.current!.getBoundingClientRect();
                  const cr2 = canvasRef.current!.getBoundingClientRect();
                  const cLeft = cr2.left - wr.left + (previewWrapRef.current?.scrollLeft ?? 0);
                  const cTop = cr2.top - wr.top + (previewWrapRef.current?.scrollTop ?? 0);
                  const wrapX = ev.clientX - wr.left + (previewWrapRef.current?.scrollLeft ?? 0);
                  const wrapY = ev.clientY - wr.top + (previewWrapRef.current?.scrollTop ?? 0);
                  const offX = (wrapX - cLeft) / Math.max(1, cr2.width) - cxF;
                  const offY = (wrapY - cTop) / Math.max(1, cr2.height) - cyF;
                  if (isIn) patchSplineMotion({ pathStart: [offX, offY] }); else patchSplineMotion({ pathEnd: [offX, offY] });
                };
                const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
                window.addEventListener("pointermove", mv);
                window.addEventListener("pointerup", up);
              };
              return (
                <>
                  <svg style={{ position: "absolute", left: canvasLeft, top: canvasTop, width: crect.width, height: crect.height, overflow: "visible", pointerEvents: "none", zIndex: 30 }} viewBox={`0 0 ${crect.width} ${crect.height}`}>
                    <path d={pathD} fill="none" stroke="#c084fc" strokeWidth={2} strokeDasharray="5 4" opacity={0.9} />
                    <circle cx={sx0 - canvasLeft} cy={sy0 - canvasTop} r={3.5} fill="#e9d5ff" />
                    <circle cx={ex0 - canvasLeft} cy={ey0 - canvasTop} r={3.5} fill="#e9d5ff" />
                  </svg>
                  {mids.map((o, i) => { const [px, py] = PX(o); return (<div key={i} className="motion-path-handle" style={{ left: px, top: py }} onPointerDown={onHandleDown(i)} />); })}
                  {isIn ? (
                    <div key="ps" className="motion-path-handle end" title="Start point — drag to override Distance" style={{ left: sx0, top: sy0 }} onPointerDown={onEndpointDown} />
                  ) : (
                    <div key="pe" className="motion-path-handle end" title="End point — drag to override Distance" style={{ left: ex0, top: ey0 }} onPointerDown={onEndpointDown} />
                  )}
                </>
              );
            })()}
          </div>

          <div className={`transport${trCompact ? " compact" : ""}`} ref={transportRef}>
            <button className="icon-btn" title="Back to start" onClick={() => seekTo(0)}>{IC.backStart}</button>
            <button className="play-btn" title="Play / pause (Space)" onClick={togglePlay} disabled={tlDur <= 0}>
              {isPlaying ? (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
              )}
            </button>
            <button className="tbtn" title="Back 5 seconds" onClick={() => seekTo(Math.max(0, currentTime - 5))}>{IC.rewind5}</button>
            <button className="tbtn" title="Forward 5 seconds" onClick={() => seekTo(Math.min(tlDur, currentTime + 5))}>{IC.fwd5}</button>
            <span style={{ display: "inline-flex", alignItems: "center", color: "var(--muted)" }}>{IC.timecode}</span>
            <input
              className="tc-input mono"
              value={tcEdit ?? fmtTC(currentTime, tcFormat)}
              spellCheck={false}
              title="Timecode — click and type a time (e.g. 1:30 or 00:01:30.50), Enter jumps there, Esc resets display"
              onFocus={() => setTcEdit(fmtTC(currentTime, tcFormat))}
              onChange={(e) => setTcEdit(e.target.value)}
              onBlur={() => setTcEdit(null)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const t = parseTC(tcEdit ?? "");
                  if (t !== null) seekTo(t);
                  setTcEdit(null);
                } else if (e.key === "Escape") {
                  setTcEdit(null);
                }
              }}
            />
            <select
              className="tc-format"
              title="Timecode format"
              value={tcFormat}
              onChange={(e) => setTcFormat(e.target.value as "ms" | "cs" | "frames")}
            >
              <option value="ms">00:00</option>
              <option value="cs">00:00.00</option>
              <option value="frames">00:00:00:00</option>
            </select>
            <span className="flex-1" />
            <span className="range-label" title="Export range. Press I and O at the playhead to set it.">
              {(rangeIn !== null || rangeOut !== null)
                ? `I ${fmt(rangeIn ?? 0)} – O ${fmt(rangeOut ?? duration)}`
                : ""}
            </span>
            <span className="zoom-ic" title="Canvas zoom">{IC.search}</span>
            <button
              className="tbtn"
              title="Zoom canvas out"
              onClick={() => {
                const r = canvasRef.current?.getBoundingClientRect();
                if (r) zoomAtCursor(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.25);
              }}
            >
              −
            </button>
            <input
              type="range"
              className="zoom-range"
              style={{ width: 72, "--p": `${Math.max(0, Math.min(100, ((zoom - 0.25) / (3 - 0.25)) * 100))}%` } as React.CSSProperties}
              min={0.25}
              max={3}
              step={0.01}
              value={Math.min(3, Math.max(0.25, zoom))}
              title="Canvas zoom"
              onChange={(e) => {
                const target = parseFloat(e.target.value);
                const r = canvasRef.current?.getBoundingClientRect();
                if (r) zoomAtCursor(r.left + r.width / 2, r.top + r.height / 2, target / zoomRef.current);
              }}
            />
            <button
              className="tbtn"
              title="Zoom canvas in"
              onClick={() => {
                const r = canvasRef.current?.getBoundingClientRect();
                if (r) zoomAtCursor(r.left + r.width / 2, r.top + r.height / 2, 1.25);
              }}
            >
              +
            </button>
            <span className="vdiv" />
            {(() => {
              const PRESETS = [["16:9", 1280, 720], ["9:16", 720, 1280], ["1:1", 1080, 1080], ["4:5", 1080, 1350]] as const;
              const cur = PRESETS.find(([, w, h]) => project.width === w && project.height === h)?.[0] ?? `${project.width}×${project.height}`;
              const curIdx = Math.max(0, PRESETS.findIndex(([, w, h]) => project.width === w && project.height === h));
              const RECTS: [number, number, number, number][] = [[2, 6, 20, 12], [6, 2, 12, 20], [4.5, 4.5, 15, 15], [5, 3, 14, 18]];
              return (
                <span className="aspect-wrap">
                  <button
                    className="tbtn cv-aspect on"
                    title={`Canvas ölçüsü: ${cur} — değiştirmek için tıkla`}
                    onClick={(e) => {
                      if (!aspectOpen) {
                        const r = e.currentTarget.getBoundingClientRect();
                        setAspectPos({ right: window.innerWidth - r.right, bottom: window.innerHeight - r.top + 6 });
                      }
                      setAspectOpen((v) => !v);
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x={RECTS[curIdx][0]} y={RECTS[curIdx][1]} width={RECTS[curIdx][2]} height={RECTS[curIdx][3]} rx="2" /></svg>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg>
                  </button>
                  {aspectOpen && (
                    <>
                      <div className="aspect-backdrop" onClick={() => setAspectOpen(false)} />
                      <div className="aspect-menu" style={aspectPos ? { right: aspectPos.right, bottom: aspectPos.bottom } : undefined}>
                        {PRESETS.map(([lab, w, h], pi) => (
                          <button
                            key={lab}
                            title={`${lab} · ${w}×${h}`}
                            className={`aspect-opt ${project.width === w && project.height === h ? "on" : ""}`}
                            onClick={() => {
                              setProject((p) => ({ ...p, width: w, height: h }));
                              resetViewport();
                              setAspectOpen(false);
                            }}
                          >
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x={RECTS[pi][0]} y={RECTS[pi][1]} width={RECTS[pi][2]} height={RECTS[pi][3]} rx="2" /></svg>
                            {project.width === w && project.height === h ? <span className="aspect-opt-check">✓</span> : <span className="aspect-opt-check" />}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </span>
              );
            })()}
          </div>


        </section>

        <div
          className="resize-handle"
          title="Sağ panel genişliği (çift tık: sıfırla)"
          onPointerDown={(e) => onResizeDown(e, "right")}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
          onDoubleClick={resetWidths}
        />

        {/* SAĞ: KONTROLLER */}
        <aside className="inspector">
          {stemSelected ? (
            <div>
              <h3><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.inspSliders} Inspector</span></h3>
              <div className="sub">Audio track</div>
              <div className="insp-name-row">
                <span className="chip blue" style={{ flex: "none" }}>{(((selectedTrack()?.name ?? audioName) ?? "Demo")).split("—")[0].trim().slice(0, 14) || "Demo"}</span>
                <span className="muted small">Song&nbsp;&nbsp;{(selectedTrack()?.name ?? audioName) ?? "ses yok"}{tracks.length > 1 ? ` · ${tracks.length} tracks` : ""}</span>
              </div>
              <div className="sec-title" style={{ marginTop: 8 }}>Timing</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {inspField("Start (s)", (
                  <input className="inp" type="number" step={0.1} min={0} value={selectedTrack()?.start ?? stemStart} onChange={(e) => { const v = Math.max(0, parseFloat(e.target.value) || 0); const st = selectedTrack(); if (st) updateTrack(st.id, { start: v }); else setStemStart(v); }} />
                ))}
                {inspField("Length (s)", (
                  <input className="inp" type="number" step={0.1} min={0} value={selectedTrack()?.duration ?? Math.max(0, duration - stemStart)} onChange={(e) => { const st = selectedTrack(); if (st) updateTrack(st.id, { start: Math.max(0, st.start + st.duration - Math.max(0.1, parseFloat(e.target.value) || 0.1)) }); }} />
                ))}
              </div>
              {inspParam("Volume", (selectedTrack()?.muted ? 0 : (selectedTrack()?.gain ?? stemGain)), 0, 1.5, 0.01, `${Math.round(((selectedTrack()?.muted ? 0 : (selectedTrack()?.gain ?? stemGain))) * 100)}%`, (v) => { const st = selectedTrack(); if (st) updateTrack(st.id, { gain: v }); })}
              <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, margin: 0 }}>Mute</span>
                {inspSwitch(selectedTrack()?.muted ?? stemMuted, () => { const st = selectedTrack(); if (st) updateTrack(st.id, { muted: !st.muted }); })}
              </div>
              <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, margin: 0 }}>Solo</span>
                {inspSwitch(stemSolo, () => { const nv = !stemSolo; setStemSolo(nv); const st = selectedTrack(); for (const t of tracksRef.current.values()) updateTrack(t.id, { muted: nv ? t.id !== st?.id : false }); })}
              </div>
              <p className="field-hint">Drag the clip in the timeline to reposition it. Each song is its own audio track — load another song to add a track; tracks play together and are mixed in export.</p>
              <div className="insp-actions">
                <button className="icon-btn" title="Duplicate track" onClick={() => { const st = selectedTrack(); if (st?.path && isTauri) { void (async () => { const { convertFileSrc } = await import("@tauri-apps/api/core"); await loadAudioUrl(convertFileSrc(st.path as string), st.name, st.path); })(); } else pushToast("Duplicate needs a file-based track"); }}>⧉</button>
                <button className="icon-btn" title="Split at playhead (S)" onClick={() => pushToast("Split applies to visual clips; audio tracks stay whole")}>✂</button>
                <span style={{ flex: 1 }} />
                <button className="icon-btn" title="Delete track (Del)" style={{ color: "#f87171" }} onClick={() => { const st = selectedTrack(); if (st) removeTrack(st.id); if (tracksRef.current.size === 0) setStemSelected(false); }}>{trashSvg}</button>
              </div>
            </div>
          ) : (selectedSceneFxObj && selectedSceneFx) || (selectedFxObj && selected) ? (
            <div>
              <h3><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.inspSliders} Inspector</span></h3>
              <div className="sub">{(selectedSceneFxObj ?? selectedFxObj)!.name} · effect</div>
              {inspNameRow(
                (selectedSceneFxObj ?? selectedFxObj)!.name,
                (v) => (selectedSceneFxObj ? patchSelectedSceneFx({ name: v }) : patchSelectedFx({ name: v })),
                (selectedSceneFxObj ?? selectedFxObj)!.visible,
                () => (selectedSceneFxObj ? patchSelectedSceneFx({ visible: !(selectedSceneFxObj!.visible) }) : patchSelectedFx({ visible: !selectedFxObj!.visible })),
                false,
                () => pushToast("Effects can't be locked"),
              )}
              {inspHeaderTabs()}
              {inspTab === "style" && (
                <>
                  <div className="sec-title" style={{ marginTop: 2 }}>Effect settings</div>
                  {selectedSceneFxObj && selectedSceneFx && (
                    <>
                      <div className="field-label">Apply to</div>
                      <div className="fx-target-list">
                        {project.scenes.find((s) => s.id === selectedSceneFx.sceneId)?.items.map((it) => {
                          const ticked = (selectedSceneFxObj.applyTo ?? []).includes(it.id);
                          return (
                            <label key={it.id} className="fx-target-row">
                              <input type="checkbox" checked={ticked} onChange={() => {
                                const cur = selectedSceneFxObj.applyTo ?? [];
                                patchSelectedSceneFx({ applyTo: ticked ? cur.filter((x) => x !== it.id) : [...cur, it.id] });
                              }} />
                              <span>{it.name}</span>
                              <em>({kindLabelOf(it)})</em>
                            </label>
                          );
                        })}
                      </div>
                      <p className="field-hint" style={{ marginBottom: 10 }}>None ticked = whole frame. Ticked layers get this effect on their own pixels as one group — each object can still have its own layer effects too.</p>
                    </>
                  )}
                  {selectedFxObj && selected && !selectedSceneFxObj && (
                    <p className="field-hint" style={{ marginBottom: 10 }}>Linked to {selected.name} only — its pixels get this effect in isolation.</p>
                  )}
                  <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ flex: 1, margin: 0 }}>Auto Sync</span>
                    {inspSwitch(!!(selectedSceneFxObj ?? selectedFxObj)!.autoSync, () => {
                      const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                      if (selectedSceneFxObj) patchSelectedSceneFx({ autoSync: !fxNow.autoSync });
                      else patchSelectedFx({ autoSync: !fxNow.autoSync });
                    })}
                  </div>
                  {(EFFECT_PARAMS[(selectedSceneFxObj ?? selectedFxObj)!.type] ?? []).map((d) => {
                    const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                    const cur = typeof fxNow.params?.[d.k] === "number" ? (fxNow.params[d.k] as number) : d.def;
                    return inspParam(d.label, cur, d.min, d.max, d.step, d.k === "pixelSize" || d.k === "amount" && fxNow.type === "rgbshift" ? `${Math.round(cur)}` : cur.toFixed(2), (v) => {
                      const patch: Record<string, number | string> = { ...(fxNow.params ?? {}), [d.k]: v };
                      const upd: Partial<import("./types").SceneEffect> = { params: patch };
                      if (d.k === "strength" || d.k === "amount") upd.intensity = Math.max(0, Math.min(1, v));
                      if (selectedSceneFxObj) patchSelectedSceneFx(upd); else patchSelectedFx(upd);
                    });
                  })}
                  {(selectedSceneFxObj ?? selectedFxObj)!.type === "colorGrade" && (
                    <label className="field">
                      <span>Look</span>
                      <select className="inp" value={String((selectedSceneFxObj ?? selectedFxObj)!.params?.look ?? "tealOrange")} onChange={(e) => {
                        const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                        const upd = { params: { ...(fxNow.params ?? {}), look: e.target.value } };
                        if (selectedSceneFxObj) patchSelectedSceneFx(upd); else patchSelectedFx(upd);
                      }}>
                        <option value="tealOrange">Teal &amp; orange</option>
                        <option value="faded">Faded</option>
                        <option value="noir">Noir</option>
                        <option value="warm">Warm film</option>
                        <option value="cool">Cool grey</option>
                      </select>
                    </label>
                  )}
                  {(selectedSceneFxObj ?? selectedFxObj)!.type === "captions" && (() => {
                    const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                    const patchFx = (upd: Partial<SceneEffect>) => { if (selectedSceneFxObj) patchSelectedSceneFx(upd); else patchSelectedFx(upd); };
                    const setParam = (k: string, v: string | number) => patchFx({ params: { ...(fxNow.params ?? {}), [k]: v } });
                    const has = (fxNow.captions?.length ?? 0) > 0;
                    const stale = has && !!fxNow.captionAudioKey && fxNow.captionAudioKey !== captionAudioKey();
                    const modelTxt = capBusy === "downloading" ? "Downloading the Whisper medium model…"
                      : capBusy === "transcribing" ? "Transcribing the song with Whisper medium… this can take a few minutes."
                      : capModelReady === false ? "The Whisper medium model is not downloaded yet (about 800 MB, one-time)."
                      : capModelReady === true ? "Whisper medium model is installed."
                      : "Checking the caption model…";
                    return (
                      <>
                        <div className="sec-title">Captions (Whisper medium)</div>
                        <p className="field-hint" style={{ marginBottom: 8 }}>{modelTxt}</p>
                        {stale && <p className="field-hint" style={{ marginBottom: 8 }}>The loaded audio changed — generate captions again.</p>}
                        <label className="field"><span>Language</span>
                          <select className="inp" value={String(fxNow.params?.lang ?? "auto")} onChange={(e) => setParam("lang", e.target.value)}>
                            <option value="auto">Auto-detect</option>
                            <option value="en">English</option>
                            <option value="tr">Turkish</option>
                          </select>
                        </label>
                        <label className="field"><span>Position</span>
                          <select className="inp" value={String(fxNow.params?.position ?? "bottom")} onChange={(e) => setParam("position", e.target.value)}>
                            <option value="bottom">Bottom</option>
                            <option value="center">Center</option>
                            <option value="top">Top</option>
                          </select>
                        </label>
                        <button className="btn primary" disabled={capBusy !== ""} onClick={() => void ensureCaptions(patchFx, String(fxNow.params?.lang ?? "auto"))}>{capBusy === "transcribing" ? "Transcribing…" : has ? "Re-generate captions" : "Generate captions"}</button>
                        {has && <p className="field-hint" style={{ marginTop: 8 }}>{fxNow.captions!.length} caption lines generated from the song audio.</p>}
                      </>
                    );
                  })()}
                  {((selectedSceneFxObj ?? selectedFxObj)) && (() => {
                    const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                    const curBlend = fxNow.blendMode ?? "normal";
                    const patchBlend = (v: BlendMode) => { if (selectedSceneFxObj) patchSelectedSceneFx({ blendMode: v }); else patchSelectedFx({ blendMode: v }); };
                    const hovBase = selectedSceneFxObj && selectedSceneFx
                      ? { kind: "sceneFx" as const, sceneId: selectedSceneFx.sceneId, fxId: fxNow.id }
                      : { kind: "layerFx" as const, sceneId: selectedInfo!.scene.id, itemId: selected!.id, fxId: fxNow.id };
                    return (
                      <label className="field"><span>Blend mode</span>
                        <button type="button" className="inp" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", textAlign: "left" }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setFxBlendMenu({ x: r.left, y: r.bottom + 4 }); }}>
                          <span>{BLEND_MODES.find((b) => b.value === curBlend)?.label.split(" (")[0] ?? "Normal"}</span><span>▾</span>
                        </button>
                        {fxBlendMenu && (
                          <>
                            <div style={{ position: "fixed", inset: 0, zIndex: 60 }} onClick={() => { setFxBlendMenu(null); setHoverFxBlend(null); }} />
                            <div className="row-menu" style={{ left: Math.max(8, Math.min(fxBlendMenu.x, window.innerWidth - 230)), top: Math.max(8, Math.min(fxBlendMenu.y, window.innerHeight - 420)), width: 220, maxHeight: 400, overflowY: "auto", zIndex: 61 }} onClick={(e) => e.stopPropagation()} onMouseLeave={() => { setFxBlendMenu(null); setHoverFxBlend(null); }}>
                              {BLEND_MODES.map((b) => (
                                <button key={b.value} style={curBlend === b.value ? { color: "#e9d5ff", fontWeight: 700 } : undefined} onMouseEnter={() => setHoverFxBlend({ ...hovBase, blend: b.value })} onClick={() => { patchBlend(b.value as BlendMode); setFxBlendMenu(null); setHoverFxBlend(null); }}>{curBlend === b.value ? "✓ " : ""}{b.label.split(" (")[0]}</button>
                              ))}
                            </div>
                          </>
                        )}
                      </label>
                    );
                  })()}
                  <div className="sec-title">Opacity</div>
                  {inspParam("Opacity", (selectedSceneFxObj ?? selectedFxObj)!.opacity ?? 1, 0, 1, 0.01, (((selectedSceneFxObj ?? selectedFxObj)!.opacity ?? 1)).toFixed(2), (v) => {
                    if (selectedSceneFxObj) patchSelectedSceneFx({ opacity: v }); else patchSelectedFx({ opacity: v });
                  })}
                </>
              )}
              {inspTab === "reaction" && inspRxList(
                (selectedSceneFxObj ?? selectedFxObj)!.rx ?? [],
                (id, patch) => {
                  const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                  const list = (fxNow.rx ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r));
                  if (selectedSceneFxObj) patchSelectedSceneFx({ rx: list }); else patchSelectedFx({ rx: list });
                },
                (id) => {
                  const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                  const list = (fxNow.rx ?? []).filter((r) => r.id !== id);
                  if (selectedSceneFxObj) patchSelectedSceneFx({ rx: list }); else patchSelectedFx({ rx: list });
                },
                () => {
                  const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                  const entry: import("./types").RxEntry = { id: uid(), on: true, appliesTo: "self", modulates: "scale", source: "mix", follows: "hit", amount: 1 };
                  if (selectedSceneFxObj) patchSelectedSceneFx({ rx: [...(fxNow.rx ?? []), entry] }); else patchSelectedFx({ rx: [...(fxNow.rx ?? []), entry] });
                },
              )}
              {inspTab === "layout" && (
                <>
                  <div className="sec-title" style={{ marginTop: 2 }}>Timing</div>
                  {inspField("Start (s)", (
                    <input className="inp" type="number" step={0.1} min={0} value={(selectedSceneFxObj ?? selectedFxObj)!.inPoint ?? 0} onChange={(e) => { const v = Math.max(0, parseFloat(e.target.value) || 0); if (selectedSceneFxObj) patchSelectedSceneFx({ inPoint: v }); else patchSelectedFx({ inPoint: v }); }} />
                  ))}
                  {inspField("Length (s)", (
                    <input className="inp" type="number" step={0.1} min={0} value={(selectedSceneFxObj ?? selectedFxObj)!.len ?? 0} onChange={(e) => { const v = Math.max(0, parseFloat(e.target.value) || 0); if (selectedSceneFxObj) patchSelectedSceneFx({ len: v }); else patchSelectedFx({ len: v }); }} />
                  ))}
                  <p className="field-hint">Length 0 = whole song. Drag the effect clip on the timeline to time it.</p>
                </>
              )}
              {inspTab === "anim" && inspAnimTab(
                (selectedSceneFxObj ?? selectedFxObj)!.motions ?? [],
                (list) => { if (selectedSceneFxObj) patchSelectedSceneFx({ motions: list }); else patchSelectedFx({ motions: list }); },
                undefined,
                "fx",
                selectedSceneFxObj && selectedSceneFx ? { kind: "sceneFx", sceneId: selectedSceneFx.sceneId, fxId: selectedSceneFxObj.id } : { kind: "layerFx", sceneId: selectedInfo!.scene.id, itemId: selected!.id, fxId: selectedFxObj!.id },
              )}
              {inspActionsRow(
                () => {
                  const fxNow = (selectedSceneFxObj ?? selectedFxObj)!;
                  const copy = cloneWithNewIds(fxNow);
                  copy.name = `${fxNow.name} copy`;
                  if (selectedSceneFxObj && selectedSceneFx) patchSceneFx(selectedSceneFx.sceneId, fxNow.id, {});
                  if (selectedSceneFxObj && selectedSceneFx) {
                    setProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id !== selectedSceneFx.sceneId ? s : { ...s, effects: [...(s.effects ?? []), copy] })) }));
                    setSelectedSceneFx({ sceneId: selectedSceneFx.sceneId, fxId: copy.id });
                  } else if (selected && selectedFxObj) {
                    patchItem(selectedInfo!.scene.id, selected.id, { effects: [...(selected.effects ?? []), copy] });
                    setSelectedFx({ itemId: selected.id, fxId: copy.id });
                  }
                  pushToast("Effect duplicated");
                },
                () => pushToast("Effect order follows the Layers list"),
                () => pushToast("Effect order follows the Layers list"),
                () => {
                  if (selectedSceneFxObj && selectedSceneFx) deleteFxRow(selectedSceneFx.sceneId, selectedSceneFxObj.id);
                  else if (selectedFxObj && selected) {
                    patchItem(selectedInfo!.scene.id, selected.id, { effects: (selected.effects ?? []).filter((e) => e.id !== selectedFxObj.id) });
                    setSelectedFx(null);
                  }
                },
              )}
            </div>
          ) : selected ? (
            <div>
              <h3><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.inspSliders} Inspector</span></h3>
              <div className="sub">{selected.name} · {kindLabelOf(selected)}</div>
              {inspNameRow(
                selected.name,
                (v) => patchSelected({ name: v }),
                selected.visible,
                () => patchSelected({ visible: !selected.visible }),
                !!selected.locked,
                () => patchSelected({ locked: !selected.locked }),
              )}
              {inspHeaderTabs()}

              {inspTab === "style" && selected.type !== "background" && (
                <div className="field" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                  <span style={{ flex: 1, margin: 0 }}>Aspect lock</span>
                  {inspSwitch(!!selected.aspectLock, () => patchSelected({ aspectLock: !selected.aspectLock }))}
                  <p className="field-hint" style={{ flex: "1 0 100%", margin: 0 }}>Off: free transform — pictures crop-fill. On: resizing keeps the ratio.</p>
                </div>
              )}

              {inspTab === "style" && selected.type === "spectrum" && (
                <>
                  <div className="sec-title" style={{ marginTop: 2 }}>Visualizer — click to change</div>
                  <div className="viz-switch">
                    {REF_VIZ.map((v) => (
                      <button key={v.id} type="button" className={`viz-sw ${refVizIdOf(selected.style) === v.id ? "active" : ""}`} title={v.label}
                        onClick={() => patchSelected({ style: v.style })}>
                        <SpectrumIcon style={v.style} />
                      </button>
                    ))}
                  </div>
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSection("cols-spectrum", selected.colors && selected.colors.length >= 2 ? selected.colors : [selected.colorA, selected.colorB],
                    (cols) => patchSelected({ colors: cols, colorA: cols[0] ?? selected.colorA, colorB: cols[1] ?? selected.colorB }),
                    selected.hue ?? 0, (v) => patchSelected({ hue: v }))}
                  {inspSettingsSection("Spectrum", (
                    <>
                      <label className="field">
                        <span>Frequency range</span>
                        <select className="inp" value={String(selected.viz?.range ?? (selected.freqRange === "low" ? "low" : "all"))}
                          onChange={(e) => patchSelected({ freqRange: e.target.value === "low" || e.target.value === "bass" ? "low" : "all", viz: { ...selected.viz, range: e.target.value } })}>
                          <option value="all">All frequencies</option>
                          <option value="low">Low (30-500 Hz)</option>
                          <option value="bass">Bass</option>
                          <option value="mids">Mids</option>
                          <option value="highs">Highs</option>
                        </select>
                      </label>
                      {selected.style === "orb" && (
                        <label className="field"><span>Cover inside orb</span>
                          <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            <button type="button" className="btn" onClick={() => void pickOrbCover(selected.id)}>{(selected as unknown as { coverName?: string }).coverName ? "Change image" : "Choose image"}</button>
                            {(selected as unknown as { coverName?: string }).coverName && (
                              <button type="button" className="btn" onClick={() => { imagesRef.current.delete(selected.id); patchSelected({ coverPath: undefined, coverName: undefined } as unknown as Partial<Item>); }}>Remove</button>
                            )}
                          </span>
                          {(selected as unknown as { coverName?: string }).coverName && <span className="field-hint">{(selected as unknown as { coverName?: string }).coverName}</span>}
                        </label>
                      )}
                      {(VIZ_PARAMS[refVizIdOf(selected.style)] ?? []).map((d) => inspParam(d.label, getVizParam(selected, d.k, d.def), d.min, d.max, d.step,
                        d.k === "count" ? `${Math.round(getVizParam(selected, d.k, d.def))}` : getVizParam(selected, d.k, d.def).toFixed(d.step >= 1 ? 0 : 2),
                        (v) => patchSelected(setVizParamPatch(selected, d.k, v) as Record<string, unknown>)))}
                      {(selected.style === "text3d" || selected.style === "block3d") && (
                        <label className="field"><span>Text</span>
                          <input className="inp" type="text" value={String(selected.viz?.text ?? "")} placeholder={selected.style === "block3d" ? "3D" : selected.name} onChange={(e) => patchSelected({ viz: { ...selected.viz, text: e.target.value } })} />
                        </label>
                      )}
                      {selected.style === "drive" && (
                        <label className="field"><span>Theme</span>
                          <select className="inp" value={String(selected.viz?.theme ?? "synth")} onChange={(e) => patchSelected({ viz: { ...selected.viz, theme: e.target.value } })}>
                            <option value="synth">Synthwave Mor</option>
                            <option value="golden">Altın Gün Batımı</option>
                            <option value="cyber">Siber Mavi</option>
                          </select>
                        </label>
                      )}
                      {selected.style === "wave5" && (
                        <label className="field"><span>Mode</span>
                          <select className="inp" value={String(selected.viz?.mode ?? "icon")} onChange={(e) => patchSelected({ viz: { ...selected.viz, mode: e.target.value } })}>
                            <option value="icon">Icon içi</option>
                            <option value="full">Tam sahne</option>
                            <option value="mirror">Çift ayna</option>
                          </select>
                        </label>
                      )}
                      {selected.style === "timecode" && (
                        <>
                          <label className="field"><span>Mode</span>
                            <select className="inp" value={String(selected.viz?.mode ?? "up")} onChange={(e) => patchSelected({ viz: { ...selected.viz, mode: e.target.value } })}>
                              <option value="up">Count up</option><option value="down">Count down</option>
                            </select>
                          </label>
                          <label className="field"><span>Format</span>
                            <select className="inp" value={String(selected.viz?.format ?? "cs")} onChange={(e) => patchSelected({ viz: { ...selected.viz, format: e.target.value } })}>
                              <option value="cs">MM:SS.CS</option><option value="sec">MM:SS</option><option value="frames">HH:MM:SS:FF</option><option value="raw">Seconds</option>
                            </select>
                          </label>
                          <label className="field"><span>Align</span>
                            <select className="inp" value={String(selected.viz?.align ?? "center")} onChange={(e) => patchSelected({ viz: { ...selected.viz, align: e.target.value } })}>
                              <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                            </select>
                          </label>
                        </>
                      )}
                      {(selected.style === "wave" || selected.style === "radialwave") && (
                        <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ flex: 1, margin: 0 }}>Fill</span>
                          {inspSwitch(!!selected.fill, () => patchSelected({ fill: !selected.fill }))}
                        </div>
                      )}
                      {selected.style === "wave" && (
                        <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ flex: 1, margin: 0 }}>Mirror wave</span>
                          {inspSwitch(!!selected.mirrorWave, () => patchSelected({ mirrorWave: !selected.mirrorWave }))}
                        </div>
                      )}
                      {(selected.style === "bars" || selected.style === "mirror") && (
                        <>
                          <label className="field"><span>Cap</span>
                            <select className="inp" value={selected.cap ?? "none"} onChange={(e) => patchSelected({ cap: e.target.value })}>
                              <option value="none">None</option><option value="segment">Segment</option><option value="dot">Dot</option>
                            </select>
                          </label>
                          {inspParam("Roundness", selected.roundness ?? 0, 0, 1, 0.01, (selected.roundness ?? 0).toFixed(2), (v) => patchSelected({ roundness: v }))}
                          {inspParam("Min height", selected.minHeight ?? 0, 0, 0.4, 0.01, (selected.minHeight ?? 0).toFixed(2), (v) => patchSelected({ minHeight: v }))}
                          {inspParam("Outline", selected.outline ?? 0, 0, 1, 0.01, (selected.outline ?? 0).toFixed(2), (v) => patchSelected({ outline: v }))}
                          <label className="field"><span>Data</span>
                            <select className="inp" value={selected.dataMode ?? "spectrum"} onChange={(e) => patchSelected({ dataMode: e.target.value })}>
                              <option value="spectrum">Live spectrum</option>
                              <option value="song">Song waveform</option>
                            </select>
                          </label>
                        </>
                      )}
                      {inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>X mirror</span>
                        {inspSwitch(!!selected.flipX, () => patchSelected({ flipX: !selected.flipX }))}
                        <span style={{ flex: 1, margin: 0 }}>Y mirror</span>
                        {inspSwitch(!!selected.flipY, () => patchSelected({ flipY: !selected.flipY }))}
                      </div>
                    </>
                  ))}
                </>
              )}

              {inspTab === "style" && selected.type === "overlay" && (
                <>
                  <div className="sec-title" style={{ marginTop: 2 }}>Overlay — click to change</div>
                  <div className="viz-switch">
                    {REF_OVERLAYS.map((o) => (
                      <button key={o.id} type="button" className={`viz-sw ${selected.ovType === o.id ? "active" : ""}`} title={o.label} style={{ fontSize: 17 }}
                        onClick={() => patchSelected({ ovType: o.id, name: o.label })}>
                        {o.icon}
                      </button>
                    ))}
                  </div>
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSection("cols-overlay", selected.colors, (cols) => patchSelected({ colors: cols }))}
                  {inspSettingsSection("Overlay", (
                    <>
                      {selected.ovType === "motes" && (
                        <label className="field"><span>Mode</span>
                          <select className="inp" value={selected.ovMode ?? "motes"} onChange={(e) => patchSelected({ ovMode: e.target.value })}>
                            <option value="motes">Drifting motes</option><option value="snow">Snowfall</option>
                          </select>
                        </label>
                      )}
                      {(OVERLAY_PARAMS[selected.ovType] ?? []).map((d) => {
                        const cur = d.k === "count" ? (selected.ovCount ?? d.def) : d.k === "size" ? (selected.ovSize ?? d.def) : d.k === "speed" ? (selected.ovSpeed ?? d.def) : d.k === "radius" ? (selected.ovRadius ?? d.def) : d.k === "height" ? (selected.ovHeight ?? d.def) : d.k === "glow" ? (selected.glow ?? d.def) : d.k === "glowSize" ? (selected.glowSize ?? d.def) : d.k === "reactivity" ? 1 : d.def;
                        return inspParam(d.label, cur, d.min, d.max, d.step, cur.toFixed(d.step >= 1 ? 0 : 2), (v) => {
                          if (d.k === "count") patchSelected({ ovCount: Math.round(v) });
                          else if (d.k === "size") patchSelected({ ovSize: v });
                          else if (d.k === "speed") patchSelected({ ovSpeed: v });
                          else if (d.k === "radius") patchSelected({ ovRadius: v });
                          else if (d.k === "height") patchSelected({ ovHeight: v });
                          else if (d.k === "glow") patchSelected({ glow: v });
                          else if (d.k === "glowSize") patchSelected({ glowSize: v });
                          else if (d.k === "reactivity") pushToast("Reactivity follows the mix level");
                        });
                      })}
                      {inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v }))}
                    </>
                  ))}
                </>
              )}

              {inspTab === "style" && selected.type === "text" && (
                <>
                  {inspSec("sec-text", "Text", (
                    <>
                      {inspField("Text", (
                        <textarea className="inp" rows={2} value={selected.text} onChange={(e) => patchSelected({ text: e.target.value })} />
                      ))}
                      {inspField("Font", (
                        <select className="inp" value={FONT_CHOICES.includes(selected.fontFamily) ? selected.fontFamily : FONT_CHOICES[0]} onChange={(e) => patchSelected({ fontFamily: e.target.value })}>
                          {FONT_CHOICES.map((fq) => (<option key={fq} value={fq}>{fq}</option>))}
                        </select>
                      ))}
                      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                        <button type="button" className={`btn ${(selected.weight ?? 800) >= 700 ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ weight: (selected.weight ?? 800) >= 700 ? 400 : 700 })}>B</button>
                        <button type="button" className={`btn ${selected.italic ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, fontStyle: "italic", display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ italic: !selected.italic })}>I</button>
                        <button type="button" className={`btn ${selected.underline ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, textDecoration: "underline", display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ underline: !selected.underline })}>U</button>
                      </div>
                      <div className="font-num-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
                        {inspField("Weight", (
                          <select className="inp" value={selected.weight ?? 800} onChange={(e) => patchSelected({ weight: Number(e.target.value) })}>
                            {[100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => (<option key={w} value={w}>{w}</option>))}
                          </select>
                        ))}
                        {inspField("Align", (
                          <select className="inp" value={selected.align ?? "center"} onChange={(e) => patchSelected({ align: e.target.value })}>
                            <option value="left">left</option><option value="center">center</option><option value="right">right</option>
                          </select>
                        ))}
                      </div>
                      {inspParam("Text size", selected.frame ? selected.fontSize / selected.frame.h * 100 : selected.fontSize * 700, 5, 300, 1,
                        `${Math.round(selected.frame ? selected.fontSize / selected.frame.h * 100 : selected.fontSize * 700)}`,
                        (v) => patchSelected({ fontSize: selected.frame ? (v / 100) * selected.frame.h : v / 700 }))}
                      {inspParam("Letter spacing", selected.letterSpacing ?? 0, 0, 30, 0.5, `${selected.letterSpacing ?? 0}`, (v) => patchSelected({ letterSpacing: v }))}
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSec("sec-text-colors", (
                    <>
                      <div className="field-label">Text colour</div>
                      <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                        <input type="color" value={toHexColor(selected.color.startsWith("#") ? selected.color : "#ffffff")} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ color: e.target.value })} />
                        <input className="inp" value={selected.color} style={{ flex: 1 }} onChange={(e) => patchSelected({ color: e.target.value })} />
                      </div>
                    </>
                  ))}
                  {inspSettingsSection("Text settings", (
                    <>
                      {inspParam("Glow", selected.textGlow ?? 0.3, 0, 1, 0.05, (selected.textGlow ?? 0.3).toFixed(2), (v) => patchSelected({ textGlow: v }))}
                      {inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v }))}
                    </>
                  ))}
                </>
              )}

              {inspTab === "style" && selected.type === "logo" && (
                <>
                  {inspSec("sec-logo", "Logo", (
                    <>
                      {inspField("Monogram", (
                        <textarea className="inp" rows={1} value={selected.text} onChange={(e) => patchSelected({ text: e.target.value })} />
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Wave logo</span>
                        {inspSwitch(!!selected.wave, () => patchSelected({ wave: !selected.wave }))}
                      </div>
                      {inspField("Font", (
                        <select className="inp" value={FONT_CHOICES.includes(selected.fontFamily) ? selected.fontFamily : FONT_CHOICES[0]} onChange={(e) => patchSelected({ fontFamily: e.target.value })}>
                          {FONT_CHOICES.map((fq) => (<option key={fq} value={fq}>{fq}</option>))}
                        </select>
                      ))}
                      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                        <button type="button" className={`btn ${(selected.weight ?? 800) >= 700 ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ weight: (selected.weight ?? 800) >= 700 ? 400 : 700 })}>B</button>
                        <button type="button" className={`btn ${selected.italic ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, fontStyle: "italic", display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ italic: !selected.italic })}>I</button>
                        <button type="button" className={`btn ${selected.underline ? "primary" : ""}`} style={{ width: 36, height: 34, flex: "none", padding: 0, textDecoration: "underline", display: "grid", placeItems: "center", lineHeight: 1 }} onClick={() => patchSelected({ underline: !selected.underline })}>U</button>
                      </div>
                      <div className="font-num-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
                        {inspField("Weight", (
                          <select className="inp" value={selected.weight ?? 400} onChange={(e) => patchSelected({ weight: Number(e.target.value) })}>
                            {[100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => (<option key={w} value={w}>{w}</option>))}
                          </select>
                        ))}
                        {inspField("Align", (
                          <select className="inp" value={selected.align ?? "center"} onChange={(e) => patchSelected({ align: e.target.value })}>
                            <option value="left">left</option><option value="center">center</option><option value="right">right</option>
                          </select>
                        ))}
                      </div>
                      {inspParam("Text size", selected.fontSize * 100, 5, 200, 1, `${Math.round(selected.fontSize * 100)}`, (v) => patchSelected({ fontSize: v / 100 }))}
                      {inspParam("Letter spacing", selected.letterSpacing ?? 0, 0, 30, 0.5, `${selected.letterSpacing ?? 0}`, (v) => patchSelected({ letterSpacing: v }))}
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSec("sec-logo-colors", (
                    <>
                      <div className="field-label">Text colour</div>
                      <div className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px", marginTop: 0 }}>
                        <input type="color" value={toHexColor(selected.color)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ color: e.target.value })} />
                        <input className="inp" value={selected.color} style={{ flex: 1 }} onChange={(e) => patchSelected({ color: e.target.value })} />
                      </div>
                      <div className="field-label">Monogram colour</div>
                      <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                        <input type="color" value={toHexColor(selected.textColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                        <input className="inp" value={selected.textColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                      </div>
                    </>
                  ))}
                  {inspSettingsSection("Logo settings", inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v })))}
                </>
              )}

              {inspTab === "style" && selected.type === "shape" && (
                <>
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSec("sec-shape-colors", (
                    <>
                      <div className="field-label">Fill colour</div>
                      <div className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px", marginTop: 0 }}>
                        <input type="color" value={toHexColor(selected.color)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ color: e.target.value })} />
                        <input className="inp" value={selected.color} style={{ flex: 1 }} onChange={(e) => patchSelected({ color: e.target.value })} />
                      </div>
                      {selected.gradientFill && (
                        <>
                          <div className="field-label">Gradient colours</div>
                          {(selected.colors ?? [selected.color, "#a855f7"]).map((c, i, arr) => (
                            <div key={i} className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px", marginTop: 0 }}>
                              <input type="color" value={toHexColor(c)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }}
                                onChange={(e) => patchSelected({ colors: arr.map((cc, j) => (j === i ? e.target.value : cc)) })} />
                              <input className="inp" value={c} style={{ flex: 1 }} onChange={(e) => patchSelected({ colors: arr.map((cc, j) => (j === i ? e.target.value : cc)) })} />
                            </div>
                          ))}
                        </>
                      )}
                    </>
                  ))}
                  {inspSec("sec-shape", "Shape", (
                    <>
                      {inspField("Shape", (
                        <select className="inp" value={selected.shape} onChange={(e) => patchSelected({ shape: e.target.value })}>
                          <option value="rectangle">Rectangle</option>
                          <option value="circle">Circle</option>
                          <option value="ellipse">Ellipse</option>
                          <option value="rounded">Rounded</option>
                        </select>
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Gradient fill</span>
                        {inspSwitch(!!selected.gradientFill, () => patchSelected({ gradientFill: !selected.gradientFill, colors: selected.colors ?? [selected.color, "#a855f7"] }))}
                      </div>
                      {inspParam("Corners", selected.round ?? 0, 0, 50, 1, `${selected.round ?? 0}`, (v) => patchSelected({ round: Math.round(v) }))}
                    </>
                  ))}
                  {inspSettingsSection("Shape settings", inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v })))}
                </>
              )}

              {inspTab === "style" && (selected.type === "image" || selected.type === "video") && (
                <>
                  {inspLayerEffectsSection(selected)}
                  {inspSec("sec-picture", "Picture", (
                    <>
                      <button className="btn" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }}
                        onClick={() => selected.type === "image" ? void replaceImageFor(selected.id) : void pickVideo()}>
                        ▣&nbsp; Replace picture
                      </button>
                      <p className="field-hint" style={{ marginBottom: 10 }}>Choose an image file (PNG, JPG, SVG or WebP). With none uploaded, templates use the built-in demo cover.</p>
                      {inspField("Fit", (
                        <select className="inp" value={selected.fit ?? "fit"} onChange={(e) => patchSelected({ fit: e.target.value })}>
                          <option value="fill">cover</option>
                          <option value="fit">contain</option>
                          <option value="stretch">stretch</option>
                        </select>
                      ))}
                      {inspParam("Corners", (selected.round ?? 0) / 100, 0, 0.5, 0.01, ((selected.round ?? 0) / 100).toFixed(2), (v) => patchSelected({ round: Math.round(v * 100) }))}
                      {inspParam("Mirror length", (selected as unknown as { mirrorLen?: number }).mirrorLen ?? (selected.mirror ? 0.85 : 0), 0, 1, 0.01, ((selected as unknown as { mirrorLen?: number }).mirrorLen ?? (selected.mirror ? 0.85 : 0)).toFixed(2), (v) => patchSelected({ mirror: v > 0.02, mirrorLen: v } as Record<string, unknown>))}
                    </>
                  ))}
                  {inspSettingsSection("Settings", (
                    <>
                      {inspParam("Glow", selected.glowFx ?? 0, 0, 1, 0.05, (selected.glowFx ?? 0).toFixed(2), (v) => patchSelected({ glowFx: v }))}
                      {inspParam("Liquid warp", selected.liquidWarp ?? 0, 0, 1, 0.05, (selected.liquidWarp ?? 0).toFixed(2), (v) => patchSelected({ liquidWarp: v }))}
                      {inspParam("RGB split", selected.rgbSplit ?? 0, 0, 1, 0.05, (selected.rgbSplit ?? 0).toFixed(2), (v) => patchSelected({ rgbSplit: v }))}
                      {inspParam("Blur", selected.blurFx ?? 0, 0, 1, 0.05, (selected.blurFx ?? 0).toFixed(2), (v) => patchSelected({ blurFx: v }))}
                      {inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span>X</span>
                        {inspSwitch(!!selected.flipX, () => patchSelected({ flipX: !selected.flipX }))}
                        <span style={{ marginLeft: 10 }}>Y</span>
                        {inspSwitch(!!selected.flipY, () => patchSelected({ flipY: !selected.flipY }))}
                      </div>
                    </>
                  ))}
                </>
              )}

              {inspTab === "style" && selected.type === "youtube" && (
                <>
                  {inspSec("sec-youtube", "YouTube Subscribe", (
                    <>
                      {inspField("Channel name", (<input className="inp" value={selected.channel} onChange={(e) => patchSelected({ channel: e.target.value })} />))}
                      {inspField("Subscriber count", (<input className="inp" value={selected.subCount} onChange={(e) => patchSelected({ subCount: e.target.value })} />))}
                      {inspField("Subscribe text", (<input className="inp" value={selected.subText} onChange={(e) => patchSelected({ subText: e.target.value })} />))}
                      {inspField("Subscribed text", (<input className="inp" value={selected.subscribedText} onChange={(e) => patchSelected({ subscribedText: e.target.value })} />))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Show channel info</span>
                        {inspSwitch(selected.showInfo, () => patchSelected({ showInfo: !selected.showInfo }))}
                      </div>
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Auto-play animation</span>
                        {inspSwitch(selected.autoPlay, () => patchSelected({ autoPlay: !selected.autoPlay }))}
                      </div>
                      {inspParam("Cycle seconds", selected.cycleDur, 2, 10, 0.1, `${selected.cycleDur.toFixed(1)}s`, (v) => patchSelected({ cycleDur: v }))}
                      {inspField("Primary color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.primaryColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ primaryColor: e.target.value })} />
                          <input className="inp" value={selected.primaryColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ primaryColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Subscribed color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.subscribedColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ subscribedColor: e.target.value })} />
                          <input className="inp" value={selected.subscribedColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ subscribedColor: e.target.value })} />
                        </div>
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Subscribed (manual)</span>
                        {inspSwitch(!!selected.subscribed, () => patchSelected({ subscribed: !selected.subscribed }))}
                      </div>
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                </>
              )}

              {inspTab === "style" && selected.type === "subscribe" && (
                <>
                  {inspSec("sec-subscribe", "Subscribe Button", (
                    <>
                      {inspField("Subscribe text", (<input className="inp" value={selected.subText} onChange={(e) => patchSelected({ subText: e.target.value })} />))}
                      {inspField("Subscribed text", (<input className="inp" value={selected.subscribedText} onChange={(e) => patchSelected({ subscribedText: e.target.value })} />))}
                      {inspField("Primary color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.primaryColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ primaryColor: e.target.value })} />
                          <input className="inp" value={selected.primaryColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ primaryColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Subscribed color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.subscribedColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ subscribedColor: e.target.value })} />
                          <input className="inp" value={selected.subscribedColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ subscribedColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Text color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.textColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                          <input className="inp" value={selected.textColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                        </div>
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Auto-play animation</span>
                        {inspSwitch(selected.autoPlay, () => patchSelected({ autoPlay: !selected.autoPlay }))}
                      </div>
                      {inspParam("Cycle seconds", selected.cycleDur, 2, 10, 0.1, `${selected.cycleDur.toFixed(1)}s`, (v) => patchSelected({ cycleDur: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Subscribed (manual)</span>
                        {inspSwitch(!!selected.subscribed, () => patchSelected({ subscribed: !selected.subscribed }))}
                      </div>
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                </>
              )}

              {inspTab === "style" && selected.type === "bell" && (
                <>
                  {inspSec("sec-bell", "Notification Bell", (
                    <>
                      {inspField("Idle color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.idleColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ idleColor: e.target.value })} />
                          <input className="inp" value={selected.idleColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ idleColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Active color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.activeColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ activeColor: e.target.value })} />
                          <input className="inp" value={selected.activeColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ activeColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Icon color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.iconColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ iconColor: e.target.value })} />
                          <input className="inp" value={selected.iconColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ iconColor: e.target.value })} />
                        </div>
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Auto-play animation</span>
                        {inspSwitch(selected.autoPlay, () => patchSelected({ autoPlay: !selected.autoPlay }))}
                      </div>
                      {inspParam("Cycle seconds", selected.cycleDur, 2, 10, 0.1, `${selected.cycleDur.toFixed(1)}s`, (v) => patchSelected({ cycleDur: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Bell on (manual)</span>
                        {inspSwitch(!!selected.bellOn, () => patchSelected({ bellOn: !selected.bellOn, bellAt: playheadNow() }))}
                      </div>
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                </>
              )}

              {inspTab === "style" && selected.type === "like" && (
                <>
                  {inspSec("sec-like", "Like Button", (
                    <>
                      {inspField("Like text", (<input className="inp" value={selected.likeText} onChange={(e) => patchSelected({ likeText: e.target.value })} />))}
                      {inspField("Liked text", (<input className="inp" value={selected.likedText} onChange={(e) => patchSelected({ likedText: e.target.value })} />))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Show text</span>
                        {inspSwitch(selected.showText, () => patchSelected({ showText: !selected.showText }))}
                      </div>
                      {inspField("Active color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.activeColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ activeColor: e.target.value })} />
                          <input className="inp" value={selected.activeColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ activeColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Idle color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.idleColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ idleColor: e.target.value })} />
                          <input className="inp" value={selected.idleColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ idleColor: e.target.value })} />
                        </div>
                      ))}
                      {inspField("Text color", (
                        <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                          <input type="color" value={toHexColor(selected.textColor)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                          <input className="inp" value={selected.textColor} style={{ flex: 1 }} onChange={(e) => patchSelected({ textColor: e.target.value })} />
                        </div>
                      ))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Auto-play animation</span>
                        {inspSwitch(selected.autoPlay, () => patchSelected({ autoPlay: !selected.autoPlay }))}
                      </div>
                      {inspParam("Cycle seconds", selected.cycleDur, 2, 10, 0.1, `${selected.cycleDur.toFixed(1)}s`, (v) => patchSelected({ cycleDur: v }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Liked (manual)</span>
                        {inspSwitch(!!selected.liked, () => patchSelected({ liked: !selected.liked, likedAt: playheadNow() }))}
                      </div>
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                </>
              )}

              {inspTab === "style" && selected.type === "confetti" && (
                <>
                  {inspSec("sec-confetti", "Confetti", (
                    <>
                      {inspParam("Particle count", selected.count, 20, 300, 5, `${Math.round(selected.count)}`, (v) => patchSelected({ count: Math.round(v) }))}
                      <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ flex: 1, margin: 0 }}>Loop</span>
                        {inspSwitch(selected.loop, () => patchSelected({ loop: !selected.loop }))}
                      </div>
                    </>
                  ))}
                  {inspLayerEffectsSection(selected)}
                </>
              )}

              {inspTab === "style" && selected.type === "background" && (
                <>
                  {inspLayerEffectsSection(selected)}
                  {inspColorsSec("sec-bg-colors", (
                    <>
                      <div className="field-label">Colour</div>
                      <div className="fx-param" style={{ background: "transparent", border: 0, padding: 0, marginTop: 0 }}>
                        <input type="color" value={toHexColor(selected.color)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }} onChange={(e) => patchSelected({ color: e.target.value })} />
                        <input className="inp" value={selected.color} style={{ flex: 1 }} onChange={(e) => patchSelected({ color: e.target.value })} />
                      </div>
                    </>
                  ))}
                  {inspSettingsSection("Background settings", inspOpacityRow(selected.opacity, (v) => patchSelected({ opacity: v })))}
                </>
              )}

              {inspTab === "reaction" && inspRxList(
                selected.rx ?? [],
                (id, patch) => patchSelected({ rx: (selected.rx ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)) }),
                (id) => patchSelected({ rx: (selected.rx ?? []).filter((r) => r.id !== id) }),
                () => patchSelected({ rx: [...(selected.rx ?? []), { id: uid(), on: true, appliesTo: "self", modulates: "scale", source: "mix", follows: "hit", amount: 1 }] }),
              )}
              {inspTab === "layout" && inspLayoutTab(selected, (p) => patchSelected(p))}
              {inspTab === "anim" && inspAnimTab(
                selected.motions ?? [],
                (list) => patchSelected({ motions: list }),
                (mo) => {
                  const info = selectedInfo!;
                  setProject((p) => ({
                    ...p,
                    scenes: p.scenes.map((s) => {
                      if (s.id !== info.scene.id) return s;
                      let k = 0;
                      return {
                        ...s,
                        items: s.items.map((it) => {
                          if (it.id === info.item.id) return it;
                          const copy = { ...mo, id: uid(), delay: (mo.delay ?? 0) + 0.15 * (k + 1) };
                          k++;
                          return { ...it, motions: [...(it.motions ?? []), copy] };
                        }),
                      };
                    }),
                  }));
                  pushToast("Motion copied to all layers (stagger +0.15s)");
                },
                "item",
                { kind: "item", sceneId: selectedInfo!.scene.id, itemId: selected.id },
              )}
              {inspActionsRow(
                () => { duplicateItemById(selectedInfo!.scene.id, selected.id); pushToast("Layer duplicated"); },
                () => moveItemDir(selected.id, 1),
                () => moveItemDir(selected.id, -1),
                () => deleteItemRow(selectedInfo!.scene.id, selected.id),
              )}
            </div>
          ) : (
            <div>
              <h3><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.gear} Project settings</span></h3>
              <p className="sub">Nothing selected. Pick a clip on the timeline or in Layers to edit it — or change the project itself here.</p>
              <div className="field-label">Canvas size</div>
              <div className="seg">
                {(([[16, 9, 1280, 720], [9, 16, 720, 1280], [1, 1, 1080, 1080], [4, 5, 1080, 1350]] as const).map(([aw, ah, w2, h2]) => {
                  const on = Math.abs(project.width / project.height - aw / ah) < 0.02;
                  return (
                    <button key={`${aw}:${ah}`} type="button" className={on ? "active" : ""} onClick={() => { setProject((p) => ({ ...p, width: w2, height: h2 })); resetViewport(); }}>
                      {aw}:{ah}
                    </button>
                  );
                }))}
              </div>
              <div className="sec-title">Background</div>
              {(project.bg?.colors ?? ["#05060a", "#111827"]).map((c, i, arr) => (
                <div key={i} className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 6px", marginTop: 0 }}>
                  <input type="color" value={toHexColor(c)} style={{ width: 34, height: 26, padding: 0, border: "1px solid var(--border2)", borderRadius: 6, background: "none", flex: "none" }}
                    onChange={(e) => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).map((cc, j) => (j === i ? e.target.value : cc)), direction: p.bg?.direction ?? "to-bottom" } }))} />
                  <input className="inp" value={c} style={{ flex: 1 }} onChange={(e) => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).map((cc, j) => (j === i ? e.target.value : cc)), direction: p.bg?.direction ?? "to-bottom" } }))} />
                  {arr.length > 2 && (
                    <button className="icon-btn small" title="Remove colour" onClick={() => setProject((p) => ({ ...p, bg: { colors: (p.bg?.colors ?? arr).filter((_, j) => j !== i), direction: p.bg?.direction ?? "to-bottom" } }))}>{trashSvg}</button>
                  )}
                </div>
              ))}
              {(project.bg?.colors?.length ?? 2) < 6 && (
                <button className="fx-add" style={{ marginBottom: 8 }} onClick={() => setProject((p) => ({ ...p, bg: { colors: [...(p.bg?.colors ?? ["#05060a", "#111827"]), "#312e81"], direction: p.bg?.direction ?? "to-bottom" } }))}>+ Add colour</button>
              )}
              <label className="field">
                <span>Gradient direction</span>
                <select className="inp" value={project.bg?.direction ?? "to-bottom"} onChange={(e) => setProject((p) => ({ ...p, bg: { colors: p.bg?.colors ?? ["#05060a", "#111827"], direction: e.target.value as NonNullable<Project["bg"]>["direction"] } }))}>
                  <option value="to-bottom">to-bottom</option>
                  <option value="to-right">to-right</option>
                  <option value="diagonal">diagonal</option>
                  <option value="radial">radial</option>
                </select>
              </label>
              <div className="sec-title">Project</div>
              <div className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 4px", marginTop: 0 }}>
                <span style={{ flex: 1 }}>Song length</span><output>{fmt(duration)}</output>
              </div>
              <div className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 4px", marginTop: 0 }}>
                <span style={{ flex: 1 }}>Tempo</span><output>{Math.round(engineRef.current.bpm || 124)} BPM</output>
              </div>
              <div className="fx-param" style={{ background: "transparent", border: 0, padding: "0 0 4px", marginTop: 0 }}>
                <span style={{ flex: 1 }}>Layers</span><output>{layerRows.length} clips</output>
              </div>
              <div className="insp-actions">
                <button className="btn primary" style={{ width: "100%", justifyContent: "center" }} onClick={() => { setExportDone(null); setExportDoneUrl(null); setShowExport(true); }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.exportUp} Export video</span>
                </button>
              </div>
              <div className="sec-title">Keyboard</div>
              <p className="field-hint" style={{ lineHeight: 1.7 }}>
                Space play/pause · ←/→ step a frame (⇧: 1 s)<br />
                I start at playhead · O end at playhead<br />
                S split clip at the red line<br />
                Ctrl+Z undo · Ctrl+D duplicate · Del delete
              </p>
            </div>
          )}
        </aside>

      </div>

      <div
        className="splitter-h"
        title="Drag to resize the timeline (double-click to reset)"
        onPointerDown={onTlResizeDown}
        onDoubleClick={resetTlHeight}
      />

      <section className={`timeline ${bladeMode ? "blade-on" : ""}`} style={{ "--tl-h": `${tlHeight}px` } as React.CSSProperties}>
        {bladeMode && bladeHover && (<div className="blade-cursor-follow" style={{ left: bladeHover.cx, top: bladeHover.cy }}>{IC.knife}</div>)}
        <div className="tl-toolbar">
          <span className="tl-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{IC.tlHead}Timeline</span>
          <button className="tbtn" title="Trim start to the red line (Q)" onClick={trimStartItem}>{IC.trimStart}</button>
          <button className="tbtn" title="Split the clip in two at the red line (S)" onClick={splitAtPlayheadItem}>{IC.splitTl}</button>
          <button className="tbtn" title="Trim end to the red line (W)" onClick={trimEndItem}>{IC.trimEnd}</button>
          <button
            className={`tbtn ${bladeMode ? "active" : ""}`}
            title="Blade tool (B) — click anywhere on a clip in the timeline to cut it there"
            onClick={() => { setBladeMode((v) => !v); setBladeHover(null); }}
          >
            {IC.knife}
          </button>
          <button className="tbtn" title="Duplicate (Ctrl+D)" onClick={() => (selectedKey ? duplicateKeyframe() : duplicateSelectedItem())}>{IC.copy}</button>
          <button
            className="tbtn danger"
            title="Delete selected clips (Del)"
            onClick={() => (selectedKey ? deleteSelectedKey() : deleteSelected())}
          >
            {IC.trash}
          </button>
          <button className="tbtn" title="Clip speed — slow, normal, fast or custom" onClick={cycleClipSpeed}>{IC.fast}</button>
          <button className="tbtn" title="Cut (Ctrl+X)" disabled={!selectedKey} onClick={cutKeyframe}>{IC.scissors}</button>
          <button className="tbtn" title="Copy (Ctrl+C)" disabled={!selectedKey} onClick={copyKeyframe}>{IC.copy}</button>
          <button className="tbtn" title="Paste (Ctrl+V)" disabled={!kfClipboard} onClick={pasteKeyframe}>{IC.paste}</button>
          <span className="vdiv" />
          <button
            className={`tbtn cond-btn ${tlSnap ? "on" : ""}`}
            title="Snap in Timeline (M) — clips stick edge-to-edge when brought close"
            onClick={() => setTlSnap((v) => !v)}
          >
            {IC.magnetTl}
          </button>
          <button
            className={`tbtn cond-btn ${loopOn ? "on" : ""}`}
            id="tlLoopBtn"
            title="Loop playback"
            onClick={() => setLoopOn((v) => !v)}
          >
            {IC.loop}
          </button>
          <span className="vdiv" />
          <button className="tbtn" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undoProject}>{IC.undo}</button>
          <button className="tbtn" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redoProject}>{IC.redo}</button>
          <span className="vdiv" />
          <span className="zoom-ic" title="Timeline zoom">{IC.search}</span>
          <button className="tbtn" title="Zoom out timeline" onClick={() => setTlZoomPx((z) => Math.max(tlFitPx > 0 ? tlFitPx / 12 : 0.02, z / 1.3))}>−</button>
          <input
            type="range"
            className="zoom-range"
            style={{ width: 72, "--p": `${tlFitPx > 0 ? Math.max(0, Math.min(100, ((Math.min(tlZoomPx, tlFitPx) - tlFitPx / 12) / Math.max(0.01, tlFitPx - tlFitPx / 12)) * 100)) : ((tlZoomPx - 4) / (240 - 4)) * 100}%` } as React.CSSProperties}
            min={tlFitPx > 0 ? tlFitPx / 12 : 0.02}
            max={tlFitPx > 0 ? tlFitPx : 240}
            step={0.1}
            value={tlFitPx > 0 ? Math.min(tlZoomPx, tlFitPx) : tlZoomPx}
            title="Timeline zoom (sağ uç = fit)"
            onChange={(e) => setTlZoomPx(parseFloat(e.target.value))}
          />
          <button className="tbtn" title="Zoom in timeline" onClick={() => setTlZoomPx((z) => Math.min(Math.max(240, tlFitPx * 8), z * 1.3))}>+</button>
          <button className="tbtn" title="Fit the whole project into the timeline width" onClick={fitTimeline}>{IC.fit}</button>
          <span className="flex-1" />
          <span className="tl-hint">Space play · ←/→ frame · S split · M snap · B blade · I/O range · Del delete</span>
          <span className="sel-label">
            {stemSelected
              ? `♪ ${audioName ?? "ses"} · ${duration.toFixed(1)}s`
              : selectedSceneFxObj
                ? `✨ ${selectedSceneFxObj.name} · ${(((selectedSceneFxObj.len ?? 0) > 0 ? selectedSceneFxObj.len! : Math.max(0, duration - (selectedSceneFxObj.inPoint ?? 0)))).toFixed(1)}s`
                : selectedFxObj
                  ? `✨ ${selectedFxObj.name}`
                  : selected
                    ? `${selected.name} · ${(((selected.len ?? 0) > 0 ? selected.len! : Math.max(0, duration - (selected.inPoint ?? 0)))).toFixed(1)}s`
                    : ""}
          </span>
        </div>

        <div className="tl-body">
          <div className="tl-heads" ref={tlHeadsRef}>
            <div className="tl-head-ruler">TIME</div>
            {tlLanes.map((lane) => (
              <div
                key={lane.id}
                className="tl-head"
                style={{ height: lane.kind === "effect" ? 20 : 40, cursor: "pointer" }}
                onClick={() => {
                  const first = lane.clips[0];
                  if (!first) {
                    if (lane.kind === "audio") { setStemSelected(true); setSelectedId(null); setSelectedFx(null); setSelectedSceneFx(null); }
                    return;
                  }
                  if (first.item) selectItem(first.item.id);
                  else if (first.fx) { setSelectedSceneFx({ sceneId: first.sceneId, fxId: first.fx.id }); setSelectedId(null); setSelectedFx(null); setStemSelected(false); }
                  else if (lane.kind === "audio") { setStemSelected(true); setSelectedId(null); setSelectedFx(null); setSelectedSceneFx(null); }
                }}
              >
                {lane.kind === "audio" ? <span style={{ color: lane.color, display: "inline-flex", flex: "none" }}>{IC.audioSpk}</span> : <span className="dot" style={{ background: lane.color }} />}
                <span className="tl-head-name">{lane.label}</span>
                <small>{lane.clips.length || ""}</small>
              </div>
            ))}
          </div>

          <div
            className="tl-scroll"
            ref={tlScrollRef}
            onScroll={(e) => {
              if (tlHeadsRef.current) tlHeadsRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onPointerDown={onTlPointerDown}
            onPointerMove={onTlPointerMove}
            onPointerUp={onTlPointerUp}
            onPointerCancel={onTlPointerUp}
            onPointerLeave={() => setBladeHover(null)}
          >
            <div className="tl-content" style={{ width: tlDur > 0 ? `${Math.max(10, tlDur * tlZoomPx)}px` : "100%" }}>
              <canvas ref={waveRef} width={1200} height={26} className="tl-ruler" />
              {(rangeIn !== null || rangeOut !== null) && duration > 0 && (
                <div
                  className="tl-range"
                  style={{
                    left: `${(((rangeIn ?? 0) / tlDur) * 100).toFixed(3)}%`,
                    width: `${Math.max(0, (((rangeOut ?? duration) - (rangeIn ?? 0)) / tlDur) * 100).toFixed(3)}%`,
                  }}
                />
              )}
              <div className="tl-tracks">
                {tlLanes.map((lane) => (
                  <div key={lane.id} className={`tl-track ${lane.kind === "audio" ? "audio-track" : ""}`} data-track={lane.id} style={{ height: lane.kind === "effect" ? 20 : 40 }}>
                    {lane.clips.map((clip) => {
                      const leftPct = tlDur > 0 ? (clip.start / tlDur) * 100 : 0;
                      const widthPct = tlDur > 0 ? Math.max(0.6, ((clip.end - clip.start) / tlDur) * 100) : 100;
                      if (clip.item) {
                        const item = clip.item;
                        const isSel = item.id === selectedId;
                        const kindCls = item.type === "spectrum" ? "kind-visualizer" : item.type === "overlay" ? "kind-overlay" : item.type === "text" ? "kind-text" : "kind-element";
                        return (
                          <div key={item.id}>
                            <div
                              className={`clip ${kindCls} ${isSel ? "sel" : ""} ${!item.visible ? "off" : ""}`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              title={item.type === "video" ? `${item.name} — video süresi kadar (uzatılamaz, kısaltılabilir)` : `${item.name} — sürükle: taşı · kenarlar: kırp`}
                              onPointerDown={(e) => onItemClipDown(e, clip.sceneId, item)}
                              onClick={(e) => { if (e.shiftKey) toggleItemSelection(item.id); else selectItem(item.id); }}
                            >
                              <span className="clip-name">{item.name}</span>
                              <span style={{ display: "block", fontSize: 9, opacity: 0.85, whiteSpace: "nowrap", overflow: "hidden" }}>{tlTimeStr(clip.start)} · {(clip.end - clip.start).toFixed(1)}s</span>
                              <span className="trim l" onPointerDown={(e) => onItemClipDown(e, clip.sceneId, item, "l")} />
                              <span className="trim r" onPointerDown={(e) => onItemClipDown(e, clip.sceneId, item, "r")} />
                            </div>
                            {item.transitionIn && (
                              <span className="tr-box" style={{ left: `${leftPct}%` }} title={`Transition: ${TRANSITION_DEFS.find((d) => d.id === item.transitionIn!.type)?.label ?? item.transitionIn!.type} (${item.transitionIn!.dur.toFixed(1)}s)`}>fx</span>
                            )}
                            {tlDur > 0 &&
                              Object.entries(item.automation ?? {}).flatMap(([prop, keys]) =>
                                (keys ?? []).map((k, ki) => (
                                  <button
                                    key={`${prop}-${ki}`}
                                    className={`kf-diamond kf-${prop} ${selectedKey?.itemId === item.id && selectedKey.prop === prop && selectedKey.index === ki ? "active" : ""}`}
                                    style={{ left: `${(k.t / tlDur) * 100}%` }}
                                    title={`${ANIM_LABELS[prop as AnimProp]} @ ${fmt(k.t)} = ${k.v.toFixed(2)}`}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      selectItem(item.id);
                                      setSelectedKey({ itemId: item.id, prop: prop as AnimProp, index: ki });
                                    }}
                                  >
                                    ◆
                                  </button>
                                )),
                              )}
                          </div>
                        );
                      }
                      if (clip.fx) {
                        const fx = clip.fx;
                        const isSel = selectedSceneFx?.fxId === fx.id && selectedSceneFx.sceneId === clip.sceneId;
                        return (
                          <div
                            key={fx.id}
                            className={`clip kind-effect ${isSel ? "sel" : ""} ${!fx.visible ? "off" : ""}`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            title={`${fx.name} — sürükle: taşı · sağ kenar: uzat/kısalt`}
                            onPointerDown={(e) => {
                              const edge = (e.target as HTMLElement).classList.contains("fx-trim") || (e.target as HTMLElement).classList.contains("trim");
                              onFxClipDown(e, fx, edge, clip.sceneId);
                            }}
                            onClick={() => { setSelectedSceneFx({ sceneId: clip.sceneId, fxId: fx.id }); setSelectedId(null); setSelectedFx(null); setStemSelected(false); setInspTab("style"); }}
                          >
                            <span className="clip-name">{fx.name}</span>
                            <span className="trim r" />
                          </div>
                        );
                      }
                      const trkId = (clip as unknown as { trackId?: string }).trackId;
                      const trk = tracks.find((t) => t.id === trkId) ?? tracks[0];
                      if (!trk) return null;
                      return (
                        <div
                          key={trk.id}
                          className={`clip kind-audio ${stemSelected && selectedTrackId === trk.id ? "sel" : ""}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          title={`${trk.name} — sürükle: sesi kaydır · tıklayınca ses ayarları`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            const track = e.currentTarget.closest(".tl-track");
                            const rect = track?.getBoundingClientRect();
                            if (!track || !rect || rect.width <= 0 || tlDur <= 0) return;
                            const startX = e.clientX;
                            const startStem = trk.start;
                            const candsSt = tlSnap ? tlSnapCandidates("stem") : [];
                            const threshSt = rect.width > 0 ? (10 / rect.width) * tlDur : 0;
                            let prevStem = startStem;
                            const mv = (ev: PointerEvent) => {
                              const dt = ((ev.clientX - startX) / rect.width) * tlDur;
                              const raw = startStem + dt;
                              let ns = clampNum(raw, 0, 7200);
                              if (tlSnap) {
                                const s = tlSnapAdjust(raw, prevStem, candsSt, threshSt);
                                if (s !== null) ns = clampNum(s, 0, 7200);
                              }
                              prevStem = raw;
                              updateTrack(trk.id, { start: ns });
                            };
                            const up = () => {
                              window.removeEventListener("pointermove", mv);
                              window.removeEventListener("pointerup", up);
                              window.removeEventListener("pointercancel", up);
                            };
                            window.addEventListener("pointermove", mv);
                            window.addEventListener("pointerup", up);
                            window.addEventListener("pointercancel", up);
                          }}
                          onClick={() => { setStemSelected(true); setSelectedTrackId(trk.id); setSelectedId(null); setSelectedFx(null); setSelectedSceneFx(null); }}
                        >
                          <span className="clip-name" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{IC.audioSpk}{trk.name}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {selectedKey && (() => {
                const info = findItem(selectedKey.itemId);
                const kf = info?.item.automation?.[selectedKey.prop]?.[selectedKey.index];
                if (!info || !kf) return null;
                const range = PROP_RANGES[selectedKey.prop];
                return (
                  <div className="kf-editor" onClick={(e) => e.stopPropagation()}>
                    <span className="small">
                      ◆ {info.item.name} · {ANIM_LABELS[selectedKey.prop]} @ {fmt(kf.t)}
                    </span>
                    <input
                      type="range"
                      min={range.min}
                      max={range.max}
                      step={range.step}
                      value={kf.v}
                      onChange={(e) => {
                        const list = (info.item.automation![selectedKey.prop] ?? []).map((k, i) =>
                          i === selectedKey.index ? { ...k, v: parseFloat(e.target.value) } : k,
                        );
                        patchItem(info.scene.id, info.item.id, {
                          automation: { ...info.item.automation, [selectedKey.prop]: list },
                        });
                      }}
                    />
                    <span className="ctl-val">
                      {selectedKey.prop === "rotation" ? `${Math.round(kf.v)}°` : kf.v.toFixed(2)}
                    </span>
                    <button
                      onClick={() => deleteKeyframeAt(info.item.id, selectedKey.prop, selectedKey.index)}
                    >
                      Sil
                    </button>
                    <button className="icon-btn" onClick={() => setSelectedKey(null)}>✕</button>
                  </div>
                );
              })()}

              {bladeMode && bladeHover?.clip && (
                <div className="blade-line" style={{ left: bladeHover.cutX, top: bladeHover.top, height: bladeHover.height }} />
              )}
              {tlDur > 0 && (
                <div ref={playheadRef} className="tl-playhead" style={{ left: `${(currentTime / tlDur) * 100}%` }}>
                  <div className="tl-ph-head" />
                </div>
              )}
              {trDrag && tlDur > 0 && trDrag.snapT != null && (
                <div className="tr-snap-line" style={{ left: `${(trDrag.snapT / tlDur) * 100}%` }} />
              )}
              {trDrag && (
                <div className="tr-ghost" style={{ left: trDrag.x, top: trDrag.y }}>{TRANSITION_DEFS.find((d) => d.id === trDrag.defId)?.label ?? trDrag.defId}</div>
              )}
            </div>
          </div>
        </div>
      </section>


      {showExport && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !exporting) setShowExport(false);
          }}
        >
          <div className="modal export-modal" role="dialog" aria-label="Export">
            {exporting || progress ? (
              <div className="loading">
                <div className="modal-head">
                  <div>
                    <h3>Rendering…</h3>
                    <p>Keep this window open until the export finishes.</p>
                  </div>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
                <div className="progress-meta">
                  <span>{progressPct}%</span>
                  <span>{progress ? `${progress.done}/${progress.total} kare` : ""}</span>
                </div>
                <p className="field-hint">{encoderInfo}</p>
                {log.length > 0 && <pre className="log">{log.slice(-6).join("\n")}</pre>}
                <div className="modal-actions">
                  <span className="flex-1" />
                  <button
                    className="btn danger-ghost"
                    onClick={() => {
                      exportCancelRef.current = true;
                      pushLog("Export iptal ediliyor…", "warn", "export");
                    }}
                  >
                    Cancel export
                  </button>
                </div>
              </div>
            ) : exportDone ? (
              <div className="loading">
                <div className="modal-head">
                  <div>
                    <h3>Your video is ready!</h3>
                    <p>{exportDone.meta}</p>
                    <p className="field-hint" style={{ marginTop: 4 }}>{exportDone.path}</p>
                  </div>
                  <button className="icon-btn small" title="Close" onClick={() => { setShowExport(false); setExportDone(null); setExportDoneUrl(null); }}>✕</button>
                </div>
                {exportDoneUrl && (
                  <video src={exportDoneUrl} controls playsInline className="export-video" />
                )}
                <div className="modal-actions">
                  <button
                    className="btn"
                    onClick={async () => {
                      try {
                        if (navigator.share) await navigator.share({ title: "PulseViz export", url: exportDoneUrl ?? exportDone.path });
                        else {
                          await navigator.clipboard.writeText(exportDone.path);
                          pushLog("Dosya yolu panoya kopyalandı.");
                        }
                      } catch { /* paylaşım iptal edildi */ }
                    }}
                  >
                    Share
                  </button>
                  <span className="flex-1" />
                  <button className="btn" onClick={() => { setShowExport(false); setExportDone(null); setExportDoneUrl(null); }}>Close</button>
                  {exportDoneUrl && (
                    <a className="btn primary big" href={exportDoneUrl} download>Download</a>
                  )}
                </div>
              </div>
            ) : (
              <div className="loading">
                <div className="modal-head">
                  <div>
                    <h3>Export</h3>
                    <p>{encoderInfo || "MP4 çıktısı için kare kare render."}</p>
                  </div>
                  <button className="icon-btn small" title="Kapat (Esc)" onClick={() => setShowExport(false)}>✕</button>
                </div>

                <div className="fx-extra" style={{ paddingLeft: 0 }}>
                  {EXPORT_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      className={expPreset === p.name ? "primary" : ""}
                      title={p.desc}
                      onClick={() => applyExportPreset(p)}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>

                <label className="ctl-row">
                  <span className="ctl-label">Çözünürlük</span>
                  <select
                    value={`${exp.width}x${exp.height}`}
                    onChange={(e) => {
                      const [w, h] = e.target.value.split("x").map(Number);
                      updateExp({ width: w, height: h });
                    }}
                  >
                    <optgroup label="Yatay 16:9">
                      <option value="1280x720">720p (1280×720)</option>
                      <option value="1920x1080">1080p (1920×1080)</option>
                      <option value="2560x1440">1440p / 2K (2560×1440)</option>
                      <option value="3840x2160">4K (3840×2160)</option>
                    </optgroup>
                    <optgroup label="Dikey 9:16">
                      <option value="720x1280">720p Dikey (720×1280)</option>
                      <option value="1080x1920">1080p Dikey (1080×1920)</option>
                      <option value="1440x2560">2K Dikey (1440×2560)</option>
                      <option value="2160x3840">4K Dikey (2160×3840)</option>
                    </optgroup>
                    <optgroup label="Kare 1:1">
                      <option value="1080x1080">1080×1080</option>
                      <option value="2048x2048">2K Kare (2048×2048)</option>
                    </optgroup>
                  </select>
                </label>

                <label className="ctl-row">
                  <span className="ctl-label">Çıktıya sığdırma</span>
                  <select value={exp.fit} onChange={(e) => updateExp({ fit: e.target.value as ExportSettings["fit"] })}>
                    <option value="cover">Doldur / kırp (oranı koru)</option>
                    <option value="stretch">Esnet</option>
                  </select>
                </label>

                <label className="ctl-row">
                  <span className="ctl-label">FPS</span>
                  <select value={exp.fps} onChange={(e) => updateExp({ fps: Number(e.target.value) })}>
                    <option value={24}>24</option>
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                  </select>
                </label>

                <label className="ctl-row">
                  <span className="ctl-label">Kodlayıcı</span>
                  <select value={exp.encoder} onChange={(e) => updateExp({ encoder: e.target.value as ExportSettings["encoder"] })}>
                    <option value="auto">Otomatik (NVENC → QSV → libx264)</option>
                    <option value="nvenc">NVENC H.264 (NVIDIA)</option>
                    <option value="hevc_nvenc">NVENC H.265 (NVIDIA)</option>
                    <option value="qsv">QSV H.264 (Intel)</option>
                    <option value="libx264">libx264 (CPU)</option>
                    <option value="x265">H.265 libx265 (CPU)</option>
                  </select>
                </label>

                <label className="ctl-row">
                  <span className="ctl-label">Kodlayıcı hızı</span>
                  <select value={exp.speed} onChange={(e) => updateExp({ speed: e.target.value as ExportSettings["speed"] })}>
                    <option value="fast">Hızlı (büyük dosya, düşük kalite başına)</option>
                    <option value="balanced">Dengeli</option>
                    <option value="hq">HQ (yavaş, verimli)</option>
                    <option value="archive">Arşiv (en yavaş/en verimli)</option>
                  </select>
                </label>

                <label className="ctl-row">
                  <span className="ctl-label">Kalite modu</span>
                  <select value={exp.qualityMode} onChange={(e) => updateExp({ qualityMode: e.target.value as ExportSettings["qualityMode"] })}>
                    <option value="crf">Sabit Kalite (RF, önerilen)</option>
                    <option value="bitrate">Bit Hızı (Mbps)</option>
                  </select>
                </label>

                {exp.qualityMode === "crf" ? (
                  <>
                    <SliderRow label="Kalite (RF)" value={exp.qualityValue} min={8} max={34} step={1}
                      display={`RF ${exp.qualityValue}`}
                      onChange={(v) => updateExp({ qualityValue: Math.round(v) })} />
                    <div className="muted small">HandBrake RF ölçeği: düşük RF = yüksek kalite/büyük dosya. Sahnenin karmaşıklığına göre dosya boyutu kendiliğinden ayarlanır.</div>
                  </>
                ) : (
                  <label className="ctl-row">
                    <span className="ctl-label">Bitrate (Mbps)</span>
                    <input className="text-input" type="number" min={1} max={80} value={exp.bitrateMbps}
                      onChange={(e) => updateExp({ bitrateMbps: Number(e.target.value) || 12 })} />
                  </label>
                )}

                <label className="ctl-row">
                  <span className="ctl-label">Export aralığı</span>
                  <div className="seg" style={{ marginBottom: 0 }}>
                    <button type="button" className={expRangeMode === "all" ? "active" : ""} onClick={() => setExpRangeMode("all")}>Tüm şarkı</button>
                    <button type="button" className={expRangeMode === "range" ? "active" : ""} onClick={() => setExpRangeMode("range")}>I–O arası</button>
                    <button type="button" className={expRangeMode === "loudest" ? "active" : ""} onClick={() => setExpRangeMode("loudest")}>En gürültülü 30 sn</button>
                  </div>
                </label>
                {duration > 0 && (
                  <div className="muted small" style={{ marginBottom: 8 }}>
                    Render aralığı: {fmt(expRangeNow.start)}–{fmt(expRangeNow.end)} ({(expRangeNow.end - expRangeNow.start).toFixed(1)} sn)
                  </div>
                )}

                <label className="ctl-row">
                  <span className="ctl-label">Test süresi (sn, 0=tamamı)</span>
                  <input className="text-input" type="number" min={0} max={3600} value={exp.testSeconds}
                    onChange={(e) => updateExp({ testSeconds: Number(e.target.value) || 0 })} />
                </label>

                <button className="primary big" onClick={() => void startExport()} disabled={exporting || !isTauri}>
                  {exporting ? "Export ediliyor…" : "▶ Export Başlat"}
                </button>
                {!isTauri && (
                  <div className="hint small muted">
                    Export masaüstü uygulamasında çalışır. Başlatmak için:<br />
                    <code>npm run tauri dev</code>
                  </div>
                )}
                <div className="export-save-note">
                  <p><strong>Bu proje yalnızca bu cihazda kayıtlı.</strong></p>
                  <p>Projects üzerinden sonra tekrar açabilirsin. Export, MP4 dosyasını İndirilenler klasörüne yazar.</p>
                </div>
                {log.length > 0 && <pre className="log">{log.join("\n")}</pre>}
              </div>
            )}
          </div>
        </div>
      )}

      {showStartup && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setShowStartup(false); }}>
          <div className="modal" role="dialog" aria-label="Open a saved project">
            <div className="modal-head">
              <div>
                <h3>Open a saved project</h3>
                <p>Pick up where you left off, or start fresh.</p>
              </div>
            </div>
            <div>
              {savedProjects.length === 0 && <p className="field-hint" style={{ marginBottom: 10 }}>No saved projects yet — open a .pulseviz file below, or start a new project.</p>}
              {savedProjects.map((e) => (
                <div key={e.name} className="project-row">
                  <span className="dot" style={{ background: "#38bdf8" }} />
                  <span className="flex-1 min-w-0">
                    <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</b>
                    <small className="muted">{new Date(e.savedAt).toLocaleString()} · {e.data.scenes?.length ?? 0} sahne</small>
                  </span>
                  <button className="btn primary" onClick={() => openSavedProject(e)}>Open</button>
                  <button className="icon-btn small" title="Remove from list (file on disk stays)" onClick={() => deleteSavedProject(e.name)}>✕</button>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => { projectInputRef.current?.click(); }}>Open .pulseviz file…</button>
              <span className="flex-1" />
              <button className="btn" onClick={newProject}>New empty project</button>
              <button className="btn primary" onClick={() => setShowStartup(false)}>Continue</button>
            </div>
          </div>
        </div>
      )}

      {showProjects && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setShowProjects(false); }}>
          <div className="modal" role="dialog" aria-label="Projects">
            <div className="modal-head">
              <div>
                <h3>Your projects</h3>
                <p>All your saved projects on this device. Audio is kept on this device only.</p>
              </div>
              <button className="icon-btn small" title="Close" onClick={() => setShowProjects(false)}>✕</button>
            </div>
            <div>
              {savedProjects.length === 0 && <p className="field-hint" style={{ marginBottom: 10 }}>No projects saved yet — use Save as below, or Kaydet in the file menu.</p>}
              {savedProjects.map((e) => (
                <div key={e.name} className={`project-row ${e.name === project.name ? "cur" : ""}`}>
                  <span className="flex-1 min-w-0">
                    <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</b>
                    <small className="muted">{new Date(e.savedAt).toLocaleString()} · {e.data.scenes?.length ?? 0} sahne</small>
                  </span>
                  <button className="btn" onClick={() => openSavedProject(e)}>Open</button>
                  <button className="btn danger-ghost" title="Delete" onClick={() => deleteSavedProject(e.name)}>Delete</button>
                </div>
              ))}
            </div>
            <div className="saveas-row">
              <input
                className="inp"
                placeholder="Project name for Save as"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") requestSaveAs(saveAsName); }}
              />
              <button className="btn" onClick={() => requestSaveAs(saveAsName)}>Save as .pulseviz</button>
              <button className="btn" onClick={() => projectInputRef.current?.click()}>Open .pulseviz…</button>
            </div>
            <div className="modal-actions">
              <span className="flex-1" />
              <button className="btn" onClick={() => setShowProjects(false)}>Close</button>
              <button className="btn primary" onClick={newProject}>New project</button>
            </div>
          </div>
        </div>
      )}

      {showAbout && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setShowAbout(false); }}>
          <div className="modal" role="dialog" aria-label="About PulseViz" style={{ maxWidth: 440, textAlign: "center" }}>
            <img src={logoUrl} alt="PulseViz icon" width={76} height={76} style={{ margin: "4px auto 10px", display: "block", borderRadius: 18 }} />
            <h3 style={{ fontSize: 19 }}>PulseViz studio</h3>
            <p className="field-hint" style={{ margin: "6px 0 10px" }}>by <a href="mailto:gurkanerol@fmail.com" style={{ color: "inherit" }}>gurkanerol</a></p>
            <p style={{ fontSize: 12.5, lineHeight: 1.6, color: "#cbd5e1", margin: "0 0 10px" }}>
              A desktop studio for audio-reactive visuals: drop in a song, stems or a video, layer visualizers, titles, pictures and effects on a timeline, make them react to the sound, and export MP4 — right on this device.
            </p>
            <p style={{ fontSize: 12, lineHeight: 1.6, color: "#94a3b8", margin: "0 0 12px" }}>
              Everything runs locally on your device — no account, no uploads. Projects save as .pulseviz files you own.
            </p>
            <div style={{ textAlign: "left", fontSize: 11.5, lineHeight: 1.7, color: "#94a3b8", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, padding: "10px 14px", marginBottom: 12 }}>
              <b style={{ color: "#e2e8f0" }}>Shortcuts</b><br />
              Space — play/pause · S — split · M — snap in timeline · B — blade<br />
              Q / W — trim to playhead · I / O — export range<br />
              Ctrl+S — save · Ctrl+Z / Ctrl+Shift+Z — undo/redo · Del — delete selected
            </div>
            {encoderInfo && <p className="field-hint" style={{ margin: "0 0 12px" }}>{encoderInfo}</p>}
            <p style={{ fontSize: 12, color: "#94a3b8", margin: "0 0 12px" }}>
              Created by <b style={{ color: "#e2e8f0" }}><a href="mailto:gurkanerol@fmail.com" style={{ color: "inherit" }}>gurkanerol</a></b> · © 2026
            </p>
            <div className="modal-actions"><span className="flex-1" /><button className="btn primary" onClick={() => setShowAbout(false)}>Close</button></div>
          </div>
        </div>
      )}

      {capModal && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget && capModal.stage !== "download") { setCapModal(null); capPendingRef.current = null; } }}>
          <div className="modal" role="dialog" aria-label="Captions model" style={{ maxWidth: 440 }}>
            <div className="modal-head"><div><h3>Captions need the Whisper model</h3></div></div>
            {capModal.stage === "warn" && (
              <>
                <p className="field-hint" style={{ margin: "6px 0 14px", lineHeight: 1.6 }}>
                  This feature uses the Whisper <b>medium</b> speech model, which is not installed yet. To use Captions, you need to download the model first — about 800 MB, one-time, with an internet connection. The model is stored on this computer and reused afterwards.
                </p>
                <div className="modal-actions">
                  <span className="flex-1" />
                  <button className="btn" onClick={() => { setCapModal(null); capPendingRef.current = null; }}>Cancel</button>
                  <button className="btn primary" onClick={() => void downloadWhisperModel()}>Download model</button>
                </div>
              </>
            )}
            {capModal.stage === "download" && (
              <>
                <p className="field-hint" style={{ margin: "6px 0 10px" }}>Downloading the Whisper medium model… {capModal.pct}%</p>
                <div style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,.08)", overflow: "hidden", marginBottom: 8 }}>
                  <div style={{ height: "100%", width: `${capModal.pct}%`, background: "linear-gradient(90deg,#22d3ee,#a855f7,#ec4899)", transition: "width .2s" }} />
                </div>
                {capModal.file && <p className="field-hint" style={{ marginBottom: 10 }}>{capModal.file}</p>}
                <div className="modal-actions"><span className="flex-1" /><button className="btn" onClick={() => setCapModal(null)}>Close</button></div>
              </>
            )}
            {capModal.stage === "error" && (
              <>
                <p className="field-hint" style={{ margin: "6px 0 14px", lineHeight: 1.6 }}>The Whisper medium model could not be downloaded. Check your internet connection and try again.<br />{capModal.msg}</p>
                <div className="modal-actions">
                  <span className="flex-1" />
                  <button className="btn" onClick={() => setCapModal(null)}>Close</button>
                  <button className="btn primary" onClick={() => void downloadWhisperModel()}>Retry</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showOverwrite && pendingSaveName && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) { setShowOverwrite(false); pendingOverwriteRef.current = null; } }}>
          <div className="modal" role="alertdialog" aria-label="Overwrite warning" style={{ maxWidth: 440 }}>
            <div className="modal-head"><div><h3>Overwrite existing item?</h3></div></div>
            <p className="field-hint" style={{ margin: "6px 0 14px" }}>
              An item named “{pendingSaveName}” already exists. Saving again will overwrite it.
            </p>
            <div className="modal-actions">
              <span className="flex-1" />
              <button className="btn" onClick={() => { setShowOverwrite(false); setPendingSaveName(null); pendingOverwriteRef.current = null; }}>Cancel</button>
              <button
                className="btn danger-ghost"
                onClick={() => {
                  const name = pendingSaveName;
                  const act = pendingOverwriteRef.current;
                  setShowOverwrite(false);
                  setPendingSaveName(null);
                  pendingOverwriteRef.current = null;
                  if (act) act(); else doSaveAs(name);
                }}
              >
                Overwrite
              </button>
            </div>
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="toast-wrap" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <span>{t.msg}</span>
              {t.actionLabel && t.onAction && (
                <button onClick={() => { t.onAction?.(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.actionLabel}</button>
              )}
            </div>
          ))}
        </div>
      )}

      {rowMenu && (
        <div className="row-menu" style={{ left: Math.max(8, Math.min(rowMenu.x, window.innerWidth - 210)), top: Math.max(8, Math.min(rowMenu.y, window.innerHeight - 200)) }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { moveItemDir(rowMenu.itemId, 1); setRowMenu(null); }}>Bring forward</button>
          <button onClick={() => { moveItemDir(rowMenu.itemId, -1); setRowMenu(null); }}>Send backward</button>
          <button onClick={() => { const info = findItem(rowMenu.itemId); setRowMenu(null); if (info) { duplicateItemById(info.scene.id, rowMenu.itemId); pushToast("Layer duplicated"); } }}>Duplicate</button>
          <hr />
          <button className="danger" onClick={() => { const info = findItem(rowMenu.itemId); setRowMenu(null); if (info) deleteItemRow(info.scene.id, rowMenu.itemId); }}>Delete</button>
        </div>
      )}
      {fxRowMenu && (
        <div className="row-menu" style={{ left: Math.max(8, Math.min(fxRowMenu.x, window.innerWidth - 210)), top: Math.max(8, Math.min(fxRowMenu.y, window.innerHeight - 200)) }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => {
            const scene = project.scenes.find((s) => s.id === fxRowMenu.sceneId);
            const fxNow = scene?.effects?.find((e) => e.id === fxRowMenu.fxId);
            setFxRowMenu(null);
            if (scene && fxNow) {
              const copy = cloneWithNewIds(fxNow);
              copy.name = `${fxNow.name} copy`;
              patchSceneFx(scene.id, fxNow.id, {});
              setProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id !== scene.id ? s : { ...s, effects: [...(s.effects ?? []), copy] })) }));
              setSelectedSceneFx({ sceneId: scene.id, fxId: copy.id });
              pushToast("Effect duplicated");
            }
          }}>Duplicate</button>
          <hr />
          <button className="danger" onClick={() => { const m = fxRowMenu; setFxRowMenu(null); deleteFxRow(m.sceneId, m.fxId); }}>Delete</button>
        </div>
      )}
      {fxPickerFor && (
        <div className="row-menu" style={{ left: Math.max(8, Math.min(fxPickerFor.x, window.innerWidth - 230)), top: Math.max(8, Math.min(fxPickerFor.y, window.innerHeight - 390)), width: 220, maxHeight: 380, overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
          {EFFECT_PANEL_CATALOG.map((c) => (
            <button key={c.type}
              onMouseEnter={() => setHoverFx({ kind: "layer", itemId: fxPickerFor.itemId, sceneId: findItem(fxPickerFor.itemId)?.scene.id ?? "", type: c.type })}
              onMouseLeave={() => setHoverFx(null)}
              onClick={() => { setHoverFx(null); addLayerEffect(fxPickerFor.itemId, c.type); setFxPickerFor(null); }}>{c.label}</button>
          ))}
        </div>
      )}
      {blendMenu && (
        <div className="row-menu" style={{ left: Math.max(8, Math.min(blendMenu.x, window.innerWidth - 230)), top: Math.max(8, Math.min(blendMenu.y, window.innerHeight - 340)), width: 220, maxHeight: 380, overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
          {BLEND_MODES.map((b) => {
            const isActive = (findItem(blendMenu.itemId)?.item.blend ?? "normal") === b.value;
            return (
              <button key={b.value} style={isActive ? { color: "#38bdf8" } : undefined}
                onMouseEnter={() => setHoverBlend({ itemId: blendMenu.itemId, sceneId: blendMenu.sceneId, blend: b.value })}
                onMouseLeave={() => setHoverBlend(null)}
                onClick={() => { patchItem(blendMenu.sceneId, blendMenu.itemId, { blend: b.value as BlendMode }); setHoverBlend(null); setBlendMenu(null); }}>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}><span>{b.label.split(" (")[0]}</span>{isActive && <span>✓</span>}</span>
              </button>
            );
          })}
        </div>
      )}
      {(rowMenu || fxPickerFor || fxRowMenu || blendMenu) && (
        <div style={{ position: "fixed", inset: 0, zIndex: 190 }} onClick={() => { setRowMenu(null); setFxPickerFor(null); setFxRowMenu(null); setBlendMenu(null); setHoverBlend(null); }} />
      )}

      {showDebug && (
        <div className="debug-drawer">
          <div className="debug-head">
            <span style={{ fontWeight: 700 }}>🐛 Debug Konsolu</span>
            <label className="ctl-check">
              <input type="checkbox" checked={debugOnlyProblems}
                onChange={(e) => setDebugOnlyProblems(e.target.checked)} />
              Sadece sorunlar
            </label>
            <button onClick={downloadDebugLog}>İndir</button>
            <button onClick={() => setDebugEntries([])}>Temizle</button>
            <button className="icon-btn" onClick={() => setShowDebug(false)}>✕</button>
          </div>
          <div className="debug-meta">
            PulseViz 0.1.0 · {project.width}×{project.height} · {project.scenes.length} sahne · zoom %{Math.round(zoom * 100)} · pan {Math.round(pan.x)},{Math.round(pan.y)} · {debugEntries.length} kayıt
            <br />{encoderInfo}
          </div>
          <div className="debug-list" ref={debugListRef}>
            {filteredDebug.map((e) => (
              <div key={e.id} className="debug-row">
                <span className="debug-time">{e.time}</span>
                <span className={`debug-badge lvl-${e.level}`}>{e.level.toUpperCase()}</span>
                <span className="debug-source">{e.source}</span>
                <span className="debug-msg">{e.message}</span>
              </div>
            ))}
            {filteredDebug.length === 0 && (
              <div className="muted small" style={{ padding: 12 }}>Kayıt yok. Hatalar burada listelenir.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
