/**
 * PulseViz proje modeli v2 — Astrofox düzeninde:
 * Proje -> Sahneler -> Katmanlar (display) + sahne efektleri.
 * Her katmanın kendi efekt zinciri ve ses reaktörleri olabilir.
 * Eski düz format (items/effects[]) normalizeProject ile otomatik yükseltilir.
 */

export type ItemType = "background" | "spectrum" | "text" | "image" | "video" | "shape" | "logo" | "overlay" | "youtube" | "subscribe" | "bell" | "like" | "confetti";

/** Köşe-tabanlı yerleşim çerçevesi (kompozisyon oranları 0..1) */
export interface ItemFrame { x: number; y: number; w: number; h: number }

/** Giriş/çıkış hareketi (Anim sekmesi) */
export interface MotionItem {
  id: string;
  on: boolean;
  when: "in" | "out";
  type: string;
  easing: string;
  bezier?: [number, number, number, number];
  /** Custom spline eğrisi: [x,y] noktaları (uçlar sabit (0,0)-(1,1), aradakiler eğme noktaları) */
  points?: [number, number][];
  /** Hareket yolu ara noktaları (canvas kesri ofsetler; başlangıç→bitiş arası spline) */
  path?: [number, number][];
  /** Spline başlangıç noktası (girişte; yoksa Distance/Direction'dan türetilir) */
  pathStart?: [number, number];
  /** Spline bitiş noktası (çıkışta; yoksa Distance/Direction'dan türetilir) */
  pathEnd?: [number, number];
  delay: number;
  dur: number;
  /** Hareket yönü (slide/bump/drop…): left/right/top/bottom + köşeler */
  dir?: string;
  /** Mesafe (canvas oranının kesri) */
  dist?: number;
}

/** Reaction sekmesindeki modülasyon kartı */
export interface RxEntry {
  id: string;
  on: boolean;
  appliesTo: "self" | "fx" | "blend";
  modulates: "scale" | "opacity" | "rotation" | "offsetX" | "offsetY" | "vizMotion";
  /** 'mix' = tam mix, diğerleri stem kaynağı etiketi */
  source: string;
  follows: string;
  amount: number;
  curve?: string;
  min?: number;
  max?: number;
  threshold?: number;
  invert?: boolean;
}

/** Timeline kesimine uygulanan geçiş (Transform paneli) */
export interface ItemTransition { type: string; dur: number; dir?: string }

export interface Keyframe {
  /** saniye */
  t: number;
  v: number;
  easing?: "linear" | "smooth";
}

export type AnimProp = "opacity" | "x" | "y" | "scale" | "rotation";
export type AutomationTracks = Partial<Record<AnimProp, Keyframe[]>>;

/** Reaktörün dinlediği ses özelliği (Astrofox AudioReactor kavramının karşılığı). */
export type AudioFeatureName =
  | "bass"
  | "low"
  | "mid"
  | "high"
  | "rms"
  | "level"
  | "beat"
  | "hits";

export const AUDIO_FEATURE_LABELS: Record<AudioFeatureName, string> = {
  bass: "Bas (düşük)",
  low: "Düşük frek.",
  mid: "Orta frek.",
  high: "Yüksek frek.",
  rms: "RMS (şiddet)",
  level: "Whole mix (seviye)",
  beat: "Song beat grid",
  hits: "Hits (vuruşlar)",
};

/** Tepki eğrisi: doğrudan / yumuşak / darbe (pulse). */
export type ReactionCurve = "linear" | "smooth" | "pulse";

export interface ReactorBinding {
  feature: AudioFeatureName;
  /** özellik 0..1 iken çıktı aralığı */
  min: number;
  max: number;
  curve?: ReactionCurve;
  amount?: number;
  base?: number;
  enabled?: boolean;
}

export type ReactorMap = Partial<Record<AnimProp, ReactorBinding>>;

/**
 * Katmanlar arası ilişkilendirme: bu katmanın özelliği (kaynak) değiştikçe
 * hedef katmanın aynı özelliği göreli olarak birlikte değişir.
 * opacity/x/y: mutlak fark taşınır · scale: oran taşınır.
 */
export interface LayerLink {
  targetId: string;
  properties: AnimProp[];
}

/** Sahne geneli post-efekt (Astrofox efekt kataloğunun 2B karşılıkları). */
export type EffectType =
  | "vignette"
  | "scanline"
  | "glitch"
  | "pixelate"
  | "mirror"
  | "kaleidoscope"
  | "filmgrain"
  | "sepia"
  | "rgbshift"
  | "bloom"
  | "blur"
  | "blurBox"
  | "blurCircle"
  | "blurTriangle"
  | "invert"
  | "hue"
  | "feedback"
  | "distortion"
  | "snow"
  | "rain"
  | "zoom"
  | "motionBlur" | "bokehBlur" | "vhs" | "colorGrade" | "lightRays" | "captions";

/** Whisper ile üretilen altyazı satırı (kelime zaman damgalarıyla) */
export interface CaptionCue {
  start: number;
  end: number;
  text: string;
  words?: { w: string; s: number; e: number }[];
}

export interface SceneEffect {
  id: string;
  type: EffectType;
  name: string;
  visible: boolean;
  /** 0..1 şiddet */
  intensity: number;
  /** Kar/yağmur gibi efektlerde sabit renk (undefined = efekt varsayılanı) */
  color?: string;
  /** Renk müzikle (seviye/bas) değişsin */
  reactiveColor?: boolean;
  /** Boyut müzikle büyüyüp küçülsün (parçacık boyutu / zoom nabzı) */
  reactiveSize?: boolean;
  /** Şekil maskesi: blur/zoom yalnızca şekil içinde (box/circle/triangle) veya tersi uygulanır */
  shape?: EffectShape;
  /** Şekil merkezi (0..1, kompozisyon oranları) */
  shapeX?: number;
  shapeY?: number;
  /** Şekil boyutu (0.1..1) */
  shapeSize?: number;
  /** Kenar yumuşaklığı (0..1) */
  shapeSoft?: number;
  /** Şekil rotationsu (derece; box/üçgen) */
  shapeRot?: number;
  /** true = şeklin dışı etkilenir, içi net kalır */
  invertShape?: boolean;
  /** Efekt sonucunun karışımdaki opaklığı (0..1, undefined = 1) */
  opacity?: number;
  /** Karışım modu (undefined/"normal" = normal) */
  blendMode?: BlendMode;
  /** Şiddete ses reaktörü (Audio sekmesi ⚡) */
  intensityReact?: ReactorBinding;
  /** Zamanlama penceresi: başlangıç (sn) */
  inPoint?: number;
  /** Zamanlama uzunluğu (sn; 0/undefined = süresiz) */
  len?: number;
  /** Pencere başında fade-in */
  enterFade?: boolean;
  /** Efekt parametreleri (strength/threshold/amount/radius/pixelSize/look vb.) */
  params?: Record<string, number | string>;
  /** Boş/undefined = tüm kare; dolu = yalnız işaretli katmanlar (grup olarak) */
  applyTo?: string[];
  /** Auto Sync: şiddet sesle otomatik sürülür */
  autoSync?: boolean;
  /** Reaction kartları */
  rx?: RxEntry[];
  /** Anim sekmesindeki giriş/çıkış hareketleri (fade şiddeti etkiler) */
  motions?: MotionItem[];
  /** Ayar bazlı ses reaksiyonları (slug -> binding; ⚡ simgesiyle bağlanır) */
  paramRx?: Partial<Record<string, ReactorBinding>>;
  /** Captions efekti: üretilen altyazı satırları (yalnızca captions tipinde) */
  captions?: CaptionCue[];
  /** Altyazının üretildiği sesin kimliği (ses değişince bayat sayılır) */
  captionAudioKey?: string;
}

export type EffectShape = "full" | "box" | "circle" | "triangle";

export type BlendMode =
  | "normal" | "screen" | "multiply" | "overlay" | "soft-light" | "hard-light"
  | "difference" | "exclusion" | "lighten" | "darken"
  | "color-dodge" | "color-burn" | "hue" | "saturation" | "color" | "luminosity"
  | "lighter";

export const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "screen", label: "Screen (Aydınlat)" },
  { value: "lighter", label: "Lighter (Topla)" },
  { value: "multiply", label: "Multiply (Çarp)" },
  { value: "overlay", label: "Overlay" },
  { value: "soft-light", label: "Soft Light" },
  { value: "hard-light", label: "Hard Light" },
  { value: "difference", label: "Difference" },
  { value: "exclusion", label: "Exclusion" },
  { value: "lighten", label: "Lighten" },
  { value: "darken", label: "Darken" },
  { value: "color-dodge", label: "Color Dodge" },
  { value: "color-burn", label: "Color Burn" },
  { value: "hue", label: "Hue" },
  { value: "saturation", label: "Saturation" },
  { value: "color", label: "Color" },
  { value: "luminosity", label: "Luminosity" },
];

/** Sıralı liste düzeni: Işık → Blur/Kamera → Renk → Bozukluk → Doku → Parçacık */
export const EFFECT_CATALOG: { type: EffectType; label: string }[] = [
  { type: "vignette", label: "Vignette" },
  { type: "bloom", label: "Bloom" },
  { type: "blur", label: "Blur" },
  { type: "blurBox", label: "Blur (Box)" },
  { type: "blurCircle", label: "Blur (Daire)" },
  { type: "blurTriangle", label: "Blur (Üçgen)" },
  { type: "zoom", label: "Zoom" },
  { type: "pixelate", label: "Pixelate" },
  { type: "sepia", label: "Sepia" },
  { type: "invert", label: "Invert" },
  { type: "hue", label: "Hue Shift" },
  { type: "rgbshift", label: "RGB Shift" },
  { type: "glitch", label: "Glitch" },
  { type: "distortion", label: "Distortion" },
  { type: "feedback", label: "Feedback" },
  { type: "mirror", label: "Mirror" },
  { type: "kaleidoscope", label: "Kaleidoscope" },
  { type: "scanline", label: "Scanline" },
  { type: "filmgrain", label: "Film Grain" },
  { type: "snow", label: "Kar" },
  { type: "rain", label: "Yağmur" },
  { type: "captions", label: "Captions" },
];

export function makeEffect(type: EffectType): SceneEffect {
  const found = EFFECT_CATALOG.find((c) => c.type === type);
  const fx: SceneEffect = {
    id: uid(),
    type,
    name: found ? found.label : type,
    visible: true,
    intensity: 0.5,
  };
  // Şekilli blur'lar maskeli doğar; tam ekran blur/zoom da şekil seçebilir
  if (type === "blurBox" || type === "blurCircle" || type === "blurTriangle") {
    fx.shape = type === "blurBox" ? "box" : type === "blurCircle" ? "circle" : "triangle";
    fx.shapeX = 0.5;
    fx.shapeY = 0.5;
    fx.shapeSize = 0.45;
    fx.shapeSoft = 0.35;
    fx.shapeRot = 0;
  } else if (type === "blur" || type === "zoom") {
    fx.shape = "full";
    fx.shapeX = 0.5;
    fx.shapeY = 0.5;
    fx.shapeSize = 0.45;
    fx.shapeSoft = 0.35;
    fx.shapeRot = 0;
  } else if (type === "captions") {
    fx.intensity = 1;
    fx.params = { size: 0.045, bg: 0.55, karaoke: 1, lang: "auto", position: "bottom" };
  }
  return fx;
}

/** Efekt blur/zoom ailesinden mi (şekil kontrolleri gösterilir)? */
export function isShapeFx(type: EffectType): boolean {
  return type === "blur" || type === "zoom" || type === "blurBox" || type === "blurCircle" || type === "blurTriangle";
}

interface BaseItem {
  id: string;
  type: ItemType;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  /** Merkez konum, kompozisyon boyutuna göre 0..1 */
  x: number;
  y: number;
  /** 0.1 .. 4 */
  scale: number;
  /** Derece; otomasyon/reaktör ile de sürülebilir */
  rotation?: number;
  /** Zamanla kendi etrafında dön (CD/plak gibi) */
  spin?: boolean;
  /** Dönüş hızı RPM (spin=true ise spinRpm yoksa 6 rpm sayılır) */
  spinRpm?: number;
  /** Karışım modu (undefined = normal) */
  blend?: BlendMode;
  /** Zamanlama başlangıcı (sn); len ile birlikte görünürlük penceresi */
  inPoint?: number;
  /** Zamanlama uzunluğu (sn; 0/undefined = süresiz) */
  len?: number;
  /** Pencere başında fade-in */
  enterFade?: boolean;
  /** Medya (image/video) altında ayna yansıması (kapak görünümü) */
  mirror?: boolean;
  /** Medyayı daire içine kırp (CD kapağı) */
  circle?: boolean;
  /** Köşe yuvarlaklığı: kısa kenarın %0–50'si (50 = tam daire/oval) */
  round?: number;
  /** Zamanla değişen değerler (keyframe otomasyonu) */
  automation?: AutomationTracks;
  /** Ses reaktör bağları (özellik başına bir bağ) */
  reactors?: ReactorMap;
  /** Bu katmana özel efekt zinciri (sahne efektlerinden önce, katman izole uygulanır) */
  effects?: SceneEffect[];
  /** Diğer katmanlara göreli bağlantılar */
  links?: LayerLink[];
  /** Köşe-tabanlı çerçeve (varsa x/y/scale yerine bu kullanılır) */
  frame?: ItemFrame;
  /** Anim sekmesindeki giriş/çıkış hareketleri */
  motions?: MotionItem[];
  /** Reaction sekmesindeki modülasyonlar */
  rx?: RxEntry[];
  /** Bu klibin başlangıcındaki geçiş */
  transitionIn?: ItemTransition;
  /** Canvas'ta konumu kilitli */
  locked?: boolean;
  /** Ayar bazlı ses reaksiyonları (slug -> binding; ⚡ simgesiyle bağlanır) */
  paramRx?: Partial<Record<string, ReactorBinding>>;
  /** Boyutlandırırken oranı koru */
  aspectLock?: boolean;
  flipX?: boolean;
  flipY?: boolean;
}

export interface BackgroundItem extends BaseItem {
  type: "background";
  color: string;
}

export type SpectrumParam =
  | "gap" | "roundness" | "glow" | "glowSize" | "hue"
  | "minHeight" | "outline" | "sensitivity" | "intensity";

export interface SpectrumItem extends BaseItem {
  type: "spectrum";
  colorA: string;
  colorB: string;
  /** Gradient durakları (yoksa [colorA, colorB] kullanılır) */
  colors?: string[];
  gradientMode?: "vertical" | "horizontal";
  bars: number;
  maxHeight: number;
  gap: number;
  glow: number;
  /** Glow blur çarpanı (0.2..3) */
  glowSize?: number;
  /** Çubuk uç kapağı */
  cap?: "none" | "segment" | "dot";
  /** Köşe yuvarlaklığı 0..1 */
  roundness?: number;
  /** Minimum çubuk yüksekliği (oran 0..0.4) */
  minHeight?: number;
  /** Kontur kalınlığı 0..1 */
  outline?: number;
  /** Renk kayması derece (-180..180) */
  hue?: number;
  /** Seviye çarpanı (0.2..3) */
  sensitivity?: number;
  /** Parlaklık çarpanı (0..2) */
  intensity?: number;
  /** Tepki yumuşaklığı 0..100 (undefined = global yumuşatma) */
  reactivity?: number;
  /** Parametre başına ses reaktörü (WaveMotion Audio-react tarzı) */
  paramReacts?: Partial<Record<SpectrumParam, { feature: AudioFeatureName; min?: number; max?: number; curve?: ReactionCurve; amount?: number; base?: number; enabled?: boolean }>>;
  /** Gösterim modu: canlı spektrum / şarkı waveform'u (progress dolgulu) / kayan loudness */
  dataMode?: "spectrum" | "song" | "scroll";
  /** Dairesel yarıçap (min boyutun oranı; circular/radialwave/orb) */
  radius?: number;
  /** Yay açısı derece (circular/radialwave; undefined = 360) */
  arc?: number;
  /** Çizgi kalınlığı: wave/radialwave/neonwave'de 720p px, circular'da çarpan, particles'da boyut px */
  thickness?: number;
  /** Nokta boyutu (dotted; min boyutun oranı) */
  dotSize?: number;
  /** Dotted ayna (noktalar alta da çizilir) */
  dotMirror?: boolean;
  /** Skyline pencere yoğunluğu 0..1 */
  windows?: number;
  /** Dönüş hızı RPM (circular/radialwave/sphere/particles) */
  spinRpm?: number;
  /** Animasyon hız çarpanı (particles/sphere) */
  speed?: number;
  /** Dolgu açık mı (wave/radialwave) */
  fill?: boolean;
  /** Dolgu opaklığı 0..1 */
  fillOpacity?: number;
  /** Wave'i taban çizgisi altında da aynala */
  mirrorWave?: boolean;
  /** Neonwave ufuk çizgisi */
  horizon?: boolean;
  /** Neonwave iz (hayalet çizgi) sayısı + yayılımı */
  trails?: number;
  trailSpread?: number;
  /** Sphere tel kafes çizgileri */
  wireframe?: boolean;
  /** Nokta yumuşatma 0..1 (radialwave/wave) */
  smooth?: number;
  /** Orb yankı halkaları */
  echoRing?: boolean;
  echoCount?: number;
  echoSpread?: number;
  /** Partikül yoğunluğu çarpanı (0.3..2; nebula/galaxy/tunel vb.) */
  density?: number;
  /** Ses tepkisi derinliği (0..2; bas/mid/tiz modülasyonu) */
  audioReact?: number;
  /** Kamera görüş çarpanı (0.5..2; 3B stiller) */
  fov?: number;
  /** Spiral/tünel bükülme (galaxy twist %, tunel dalga) */
  twist?: number;
  /** Frekans aralığı: tümü / düşük (30–500 Hz) */
  freqRange?: "all" | "low";
  /** Orb içine çizilen kapak görseli (yerel dosya yolu + adı) */
  coverPath?: string;
  coverName?: string;
  /** Stiller: WaveMotion 13'lüsünün 2B karşılıkları + waveform/ring (bizde ekstra) */
  style:
    | "bars" | "mirror" | "wave" | "dotted" | "circular" | "radialwave"
    | "orb" | "neonwave" | "skyline" | "sphere" | "particles"
    | "waveform" | "ring"
    | "nebula360" | "nebulakure" | "filament" | "gazbulutu" | "volumetrik"
    | "tunel" | "galaxy" | "blokfont" | "fisheye" | "cdjewel" | "applecd"
    | "timecode" | "terrain" | "drive" | "scope"
  | "cdMorph" | "jewelCase" | "barber" | "block3d" | "galaxy2" | "sunCore" | "tunnel2" | "nebula2" | "yt3d" | "text3d" | "squircle" | "logoWave" | "wave5";
  /** Stil parametreleri (referans katalog tanımları; tanıdık alanlar yukarıda, kalanlar burada) */
  viz?: Record<string, number | string | boolean>;
}

export interface TextItem extends BaseItem {
  type: "text";
  text: string;
  fontSize: number;
  color: string;
  fontFamily: string;
  reactive: boolean;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  align?: "left" | "center" | "right";
  letterSpacing?: number;
  textGlow?: number;
}

export interface LogoItem extends BaseItem {
  type: "logo";
  text: string;
  /** Disk rengi */
  color: string;
  /** Monogram rengi */
  textColor: string;
  /** Wave logosu (koyu kare + gradyan dalga) */
  wave?: boolean;
  fontSize: number;
  fontFamily: string;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  align?: "left" | "center" | "right";
  letterSpacing?: number;
}

export type OverlayKind =
  | "starfield" | "motes" | "bokeh" | "nebula" | "aurora" | "beams" | "flame"
  | "meteor" | "dust" | "ripple" | "portal" | "smoke" | "lightLeak" | "road" | "timecode";

export interface OverlayItem extends BaseItem {
  type: "overlay";
  ovType: OverlayKind;
  colors: string[];
  ovCount?: number;
  ovSize?: number;
  ovSpeed?: number;
  ovMode?: string;
  ovRadius?: number;
  ovHeight?: number;
  glow?: number;
  glowSize?: number;
}

export type LookKey = "glow" | "liquid" | "rgb" | "blur";
export type MediaFit = "fill" | "fit" | "stretch";
export type MediaShapeMode = "rect" | "rounded" | "circle" | "record";

/** Medya "Look" parametreleri (Glow/Liquid warp/RGB split/Blur) + reaktörleri */
export interface MediaLookFields {
  fit?: MediaFit;
  /**
   * Transform çerçevesi boyutu (kompozisyon oranı). Belirlenirse kenar
   * tutamaçları çerçeveyi bağımsız büyütür/küçültür; içerik Fit moduna
   * göre çerçevenin içinde kalır (Fill=kırp, Fit=sığdır, Stretch=esnet).
   */
  frameW?: number;
  frameH?: number;
  shapeMode?: MediaShapeMode;
  glowFx?: number;
  liquidWarp?: number;
  rgbSplit?: number;
  blurFx?: number;
  lookReacts?: Partial<Record<LookKey, ReactorBinding>>;
}

export interface ImageItem extends BaseItem, MediaLookFields {
  type: "image";
  srcName: string;
  sourcePath?: string;
  /** SVG ise: fill/stroke renklerini bu renkle değiştir (undefined = orijinal) */
  svgColor?: string;
  /** SVG renk paleti eşlemesi: orijinal renk -> yeni renk */
  svgPaletteOverrides?: Record<string, string>;
}

export interface VideoItem extends BaseItem, MediaLookFields {
  type: "video";
  srcName: string;
  sourcePath?: string;
  /** Kaynak videonun gerçek süresi (sn) — klip bu kadar uzatılamaz, kısaltılabilir */
  srcDur?: number;
  /** Klibin kaynakta başladığı konum (sn) — bölünen parçalar doğru yerden oynar */
  srcOffset?: number;
  /** Önizleme oynatma adresi (asset URL / blob) — bölünen parça için yeni eleman açılır */
  srcUrl?: string;
}

export interface ShapeItem extends BaseItem {
  type: "shape";
  shape: "circle" | "rectangle" | "ellipse" | "rounded";
  color: string;
  gradientFill?: boolean;
  colors?: string[];
}

export interface YoutubeItem extends BaseItem {
  type: "youtube";
  channel: string;
  subCount: string;
  subText: string;
  subscribedText: string;
  showInfo: boolean;
  autoPlay: boolean;
  cycleDur: number;
  primaryColor: string;
  subscribedColor: string;
  subscribed?: boolean;
}

export interface SubscribeItem extends BaseItem {
  type: "subscribe";
  subText: string;
  subscribedText: string;
  primaryColor: string;
  subscribedColor: string;
  textColor: string;
  autoPlay: boolean;
  cycleDur: number;
  subscribed?: boolean;
}

export interface BellItem extends BaseItem {
  type: "bell";
  activeColor: string;
  idleColor: string;
  iconColor: string;
  autoPlay: boolean;
  cycleDur: number;
  bellOn?: boolean;
  bellAt?: number;
}

export interface LikeItem extends BaseItem {
  type: "like";
  likeText: string;
  likedText: string;
  showText: boolean;
  activeColor: string;
  idleColor: string;
  textColor: string;
  autoPlay: boolean;
  cycleDur: number;
  liked?: boolean;
  likedAt?: number;
}

export interface ConfettiItem extends BaseItem {
  type: "confetti";
  count: number;
  loop: boolean;
}

export type Item = BackgroundItem | SpectrumItem | TextItem | ImageItem | VideoItem | ShapeItem | LogoItem | OverlayItem | YoutubeItem | SubscribeItem | BellItem | LikeItem | ConfettiItem;

export interface Scene {
  id: string;
  name: string;
  visible: boolean;
  /** 0..1 sahne opaklığı */
  opacity: number;
  items: Item[];
  /** Sahne geneli efektler (sahnedeki her şey çizildikten sonra) */
  effects: SceneEffect[];
  /** Sahne opaklığına ses reaktörü */
  reactors?: ReactorMap;
}

export type EncoderKind = "auto" | "nvenc" | "qsv" | "libx264" | "hevc_nvenc" | "x265";
export type SpeedTier = "fast" | "balanced" | "hq" | "archive";

export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
  encoder: EncoderKind;
  bitrateMbps: number;
  testSeconds: number;
  /** Kompozisyon oranından farklı çıktı oranında: cover=kırp (oran koru), stretch=esnet */
  fit: "cover" | "stretch";
  /** HandBrake tarzı: "crf" = sabit kalite (RF), "bitrate" = sabit bit hızı */
  qualityMode: "crf" | "bitrate";
  /** RF değeri 0..51 (düşük = daha kaliteli/büyük) */
  qualityValue: number;
  /** Kodlayıcı hız kademesi */
  speed: SpeedTier;
  /** Export aralığı başlangıcı (sn; undefined = 0) */
  rangeStart?: number;
  /** Export aralığı bitişi (sn; undefined = şarkı sonu) */
  rangeEnd?: number;
}

/** Kaydedilen ses izi (dosya yolu + zaman çizgisi yerleşimi) */
export interface ProjectAudioTrack {
  name: string;
  path: string | null;
  start: number;
  gain: number;
  muted: boolean;
}

export interface Project {
  name: string;
  width: number;
  height: number;
  scenes: Scene[];
  /** Proje arka plan gradyanı */
  bg?: { colors: string[]; direction: "to-bottom" | "to-right" | "diagonal" | "radial" };
  /** Ses izleri (dosya yollarıyla; tarayıcı blob'ları yüklenemez, path null olur) */
  audioTracks?: ProjectAudioTrack[];
}

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function makeScene(name = "Sahne 1"): Scene {
  return { id: uid(), name, visible: true, opacity: 1, items: [], effects: [] };
}

export function makeBackground(): BackgroundItem {
  return {
    id: uid(), type: "background", name: "Arka Plan",
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 1, color: "#0b0f1c",
  };
}

export function makeSpectrum(style: SpectrumItem["style"] = "bars"): SpectrumItem {
  const centered = ["circular", "radialwave", "orb", "sphere", "particles", "ring", "mirror", "timecode", "terrain", "drive", "scope",
    "nebula360", "nebulakure", "filament", "gazbulutu", "volumetrik", "tunel", "galaxy", "blokfont", "fisheye", "cdjewel", "applecd"];
  return {
    id: uid(), type: "spectrum", name: "Spectrum",
    visible: true, opacity: 1, x: 0.5, y: centered.includes(style) ? 0.5 : 0.92, scale: 1,
    colorA: "#22d3ee", colorB: "#a855f7", bars: 64,
    maxHeight: 0.55, gap: 0.25, glow: 18, style,
  };
}

export function makeText(text = "PULSEVIZ", name = "Metin"): TextItem {
  return {
    id: uid(), type: "text", name,
    visible: true, opacity: 1, x: 0.5, y: 0.32, scale: 1,
    text, fontSize: 0.11, color: "#ffffff",
    fontFamily: "Arial, sans-serif", reactive: true,
  };
}

export function makeImage(srcName: string, sourcePath?: string): ImageItem {
  return {
    id: uid(), type: "image", name: srcName,
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.6, srcName, sourcePath, fit: "fill",
  };
}

export function makeLogo(text = "PV"): LogoItem {
  return {
    id: uid(), type: "logo", name: "Logo",
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.3,
    text, color: "#0ea5e9", textColor: "#ffffff",
    fontSize: 0.5, fontFamily: "Bebas Neue", weight: 400,
    frame: { x: 0.41, y: 0.22, w: 0.18, h: 0.32 },
  };
}

export function makeOverlay(ovType: OverlayKind, colors?: string[]): OverlayItem {
  const names: Record<OverlayKind, string> = {
    starfield: "Starfield", motes: "Drifting motes", bokeh: "Bokeh lights", nebula: "Nebula",
    aurora: "Aurora", beams: "Stage beams", flame: "Flame ring", meteor: "Meteors", dust: "Film dust",
    ripple: "Ripples", portal: "Portal", smoke: "Smoke", lightLeak: "Light leak", road: "Night road", timecode: "Timecode",
  };
  return {
    id: uid(), type: "overlay", name: names[ovType], ovType,
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 1,
    colors: colors ?? ["#ffffff", "#f9a8d4", "#7dd3fc"],
    frame: { x: 0, y: 0, w: 1, h: 1 },
  };
}

export function makeShape(shape: "circle" | "rectangle"): ShapeItem {
  return {
    id: uid(), type: "shape", shape,
    name: shape === "circle" ? "Daire" : "Dikdörtgen",
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.5,
    color: "#22d3ee", round: shape === "rectangle" ? 6 : 0,
  };
}

export function makeVideo(srcName: string, sourcePath?: string): VideoItem {
  return {
    id: uid(), type: "video", name: srcName,
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.85, srcName, sourcePath,
  };
}

export function makeYoutube(): YoutubeItem {
  return {
    id: uid(), type: "youtube", name: "YouTube Abone Ol",
    visible: true, opacity: 1, x: 0.5, y: 0.48, scale: 1,
    channel: "Kanal Adı", subCount: "125 B abone",
    subText: "Abone Ol", subscribedText: "Abone Olundu",
    showInfo: true, autoPlay: true, cycleDur: 4.5,
    primaryColor: "#FF0000", subscribedColor: "#27272A",
    frame: { x: 0.22, y: 0.4, w: 0.56, h: 0.2 },
  };
}

export function makeSubscribe(): SubscribeItem {
  return {
    id: uid(), type: "subscribe", name: "Abone Ol",
    visible: true, opacity: 1, x: 0.5, y: 0.48, scale: 1,
    subText: "Abone Ol", subscribedText: "Abone Olundu",
    primaryColor: "#FF0000", subscribedColor: "#27272A", textColor: "#FFFFFF",
    autoPlay: true, cycleDur: 3.6,
    frame: { x: 0.36, y: 0.44, w: 0.28, h: 0.12 },
  };
}

export function makeBell(): BellItem {
  return {
    id: uid(), type: "bell", name: "Bildirim Zili",
    visible: true, opacity: 1, x: 0.5, y: 0.48, scale: 1,
    activeColor: "#27272A", idleColor: "#18181B", iconColor: "#FFFFFF",
    autoPlay: true, cycleDur: 3.2,
    frame: { x: 0.455, y: 0.4, w: 0.09, h: 0.16 },
  };
}

export function makeLike(): LikeItem {
  return {
    id: uid(), type: "like", name: "Beğen",
    visible: true, opacity: 1, x: 0.5, y: 0.48, scale: 1,
    likeText: "Beğen", likedText: "Beğenildi", showText: true,
    activeColor: "#3B82F6", idleColor: "#27272A", textColor: "#FFFFFF",
    autoPlay: true, cycleDur: 3.2,
    frame: { x: 0.36, y: 0.43, w: 0.28, h: 0.14 },
  };
}

export function makeConfetti(): ConfettiItem {
  return {
    id: uid(), type: "confetti", name: "Konfeti",
    visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 1,
    count: 140, loop: true,
    frame: { x: 0, y: 0, w: 1, h: 1 },
  };
}

export function defaultProject(): Project {
  // İlk sahne BOŞ açılır — hazır şablon/katman kullanıcı seçene kadar eklenmez.
  const scene = makeScene("Sahne 1");
  return { name: "Untitled", width: 1280, height: 720, scenes: [scene], bg: { colors: ["#05060a", "#111827"], direction: "to-bottom" } };
}

/** Eski düz formatı (items + effects) veya eksik alanları yeni şemaya yükseltir. */
export function normalizeProject(raw: unknown): Project {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = typeof p.name === "string" ? p.name : "İsimsiz Proje";
  const width = typeof p.width === "number" ? p.width : 1280;
  const height = typeof p.height === "number" ? p.height : 720;

  const normScene = (s: unknown, idx: number): Scene => {
    const so = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    return {
      id: typeof so.id === "string" ? so.id : uid(),
      name: typeof so.name === "string" ? so.name : `Sahne ${idx + 1}`,
      visible: so.visible !== false,
      opacity: typeof so.opacity === "number" ? so.opacity : 1,
      items: Array.isArray(so.items) ? (so.items as Item[]) : [],
      effects: Array.isArray(so.effects) ? (so.effects as SceneEffect[]) : [],
      reactors: (so.reactors as Scene["reactors"]) ?? undefined,
    };
  };

  const bgRaw = p.bg as { colors?: unknown; direction?: unknown } | undefined;
  const bg = bgRaw && Array.isArray(bgRaw.colors) && bgRaw.colors.length > 0
    ? { colors: bgRaw.colors.map((c) => String(c)), direction: (["to-bottom", "to-right", "diagonal", "radial"].includes(String(bgRaw.direction)) ? String(bgRaw.direction) : "to-bottom") as NonNullable<Project["bg"]>["direction"] }
    : { colors: ["#05060a", "#111827"], direction: "to-bottom" as const };

  const audioTracks = Array.isArray(p.audioTracks)
    ? (p.audioTracks as unknown[]).filter((a): a is ProjectAudioTrack => !!a && typeof a === "object" && typeof (a as ProjectAudioTrack).name === "string")
      .map((a) => ({ name: a.name, path: typeof a.path === "string" ? a.path : null, start: typeof a.start === "number" ? a.start : 0, gain: typeof a.gain === "number" ? a.gain : 1, muted: !!a.muted }))
    : undefined;

  if (Array.isArray(p.scenes) && p.scenes.length > 0) {
    return { name, width, height, scenes: p.scenes.map(normScene), bg, audioTracks };
  }
  // Legacy: tek sahneye sar
  const scene = makeScene("Sahne 1");
  scene.items = Array.isArray(p.items) ? (p.items as Item[]) : [];
  scene.effects = Array.isArray(p.effects) ? (p.effects as SceneEffect[]) : [];
  if (scene.items.length === 0) {
    const d = defaultProject();
    return { name, width, height, scenes: d.scenes, bg, audioTracks };
  }
  return { name, width, height, scenes: [scene], bg, audioTracks };
}

/** Tüm sahnelerdeki tüm katmanları sırayla düzleştirir (export/timeline için). */
export function flattenItems(project: Project): { scene: Scene; item: Item }[] {
  const out: { scene: Scene; item: Item }[] = [];
  for (const scene of project.scenes) {
    for (const item of scene.items) out.push({ scene, item });
  }
  return out;
}
