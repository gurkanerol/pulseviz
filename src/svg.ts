/**
 * SVG işleme yardımcıları (saf fonksiyonlar, DOM'suz — test edilebilir).
 * - Büyük intrinsic boyutta rasterize (her çözünürlükte net)
 * - Tek renk boyama veya renk paleti (orijinal renk -> yeni renk eşlemesi)
 */

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** SVG'deki distinct fill/stroke/stop-color değerlerini (sırayla) çıkarır. */
export function parseSvgColors(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /(?:fill|stroke|stop-color)\s*=\s*"([^"]+)"|(?:fill|stroke|stop-color)\s*:\s*([^;"]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const v = (m[1] ?? m[2] ?? "").trim();
    if (!v || v === "none" || v === "transparent" || v === "currentColor") continue;
    if (v.startsWith("url(")) continue;
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
      if (out.length >= 20) break;
    }
  }
  return out;
}

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000",
  blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080",
  pink: "#ffc0cb", gray: "#808080", grey: "#808080", cyan: "#00ffff",
  magenta: "#ff00ff", lime: "#00ff00", maroon: "#800000", navy: "#000080",
  teal: "#008080", silver: "#c0c0c0", gold: "#ffd700", brown: "#a52a2a",
};

/** Herhangi bir CSS rengini <input type=color> için #rrggbb'ye çevirir. */
export function toHexColor(c: string): string {
  const v = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  const rgb = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
    return `#${hex(rgb[1])}${hex(rgb[2])}${hex(rgb[3])}`;
  }
  return NAMED[v] ?? "#ffffff";
}

export function processSvgText(
  text: string,
  singleColor?: string,
  palette?: Record<string, string>,
): string {
  let out = text;
  // Kök svg boyutunu büyüt (viewBox oranını koru) — net rasterizasyon
  let wAttr = 2048;
  let hAttr = 2048;
  const vb = out.match(/viewBox="([^"]+)"/);
  if (vb) {
    const parts = vb[1].trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] > 0) {
      hAttr = Math.max(1, Math.round((2048 * parts[3]) / parts[2]));
    }
  }
  out = out.replace(/<svg([^>]*)>/, (_m, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height)="[^"]*"/g, "");
    return `<svg${cleaned} width="${wAttr}" height="${hAttr}">`;
  });

  const entries = palette ? Object.entries(palette).filter(([, v]) => v) : [];
  if (entries.length > 0) {
    // Uzun renk değerleri önce (kısmi eşleşme çakışmasını önle)
    entries.sort((a, b) => b[0].length - a[0].length);
    for (const [from, to] of entries) {
      const esc = escapeRegExp(from);
      out = out.replace(
        new RegExp(`(fill|stroke|stop-color)="${esc}"`, "gi"),
        `$1="${to}"`,
      );
      out = out.replace(
        new RegExp(`(fill|stroke|stop-color)(\\s*:\\s*)${esc}\\b`, "gi"),
        `$1$2${to}`,
      );
    }
  } else if (singleColor) {
    out = out.replace(
      /(fill|stroke|stop-color)="(?!none|transparent|url\()[^"]*"/g,
      `$1="${singleColor}"`,
    );
    out = out.replace(
      /(fill|stroke|stop-color)(\s*:\s*)(?!none|transparent)[^;"]+/g,
      `$1$2${singleColor}`,
    );
  }
  return out;
}

export function svgToBlobUrl(
  text: string,
  singleColor?: string,
  palette?: Record<string, string>,
): string {
  return URL.createObjectURL(
    new Blob([processSvgText(text, singleColor, palette)], { type: "image/svg+xml" }),
  );
}
