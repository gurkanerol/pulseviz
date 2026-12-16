# PulseViz — Geliştirme Günlüğü ve Yol Haritası

> Bu dosya; mimarinin, alınan tasarım kararlarının ("çözüm yolları") ve sıradaki
> geliştirme başlangıç noktalarının tek kaynağıdır. Yeni bir işe başlamadan önce
> ilgili bölümü oku.

## 1. Genel Bakış

PulseViz, Tauri 2 (Rust) + React/TypeScript ile yazılmış bir masaüstü müzik
görselleştirici/editörüdür. Arayüz ve canvas çizimi, referans web uygulamasının
(`C:\Users\gurkanerol\Documents\pulseviz-w`) birebir (1:1) portudur;
iş mantığı temiz oda (clean-room) olarak yeniden yazıldı.

- Proje kökü: `C:\Users\gurkanerol\Desktop\pulseviz`
- Masaüstü kısayolu: `src-tauri\target\release\pulseviz.exe`'yi gösterir.

## 2. Mimari Harita

| Dosya | Sorumluluk |
|---|---|
| `src/App.tsx` | Tüm editör UI'ı: rail, paneller, inspector, timeline, canvas etkileşimi (sürükle/boyutlandır/döndür), snap sistemleri, çoklu seçim, ses izleri, captions akışı, export başlatma. |
| `src/wmvRender.ts` | 1:1 canvas hattı: `drawSceneWmv` → sahne/katman çizimi, visualizer'lar (bars→wave5), overlay'ler, elementler (text/logo/shape/media/widget'lar), motion'lar, geçişler. Önizleme + export + küçük resimler aynı hattı kullanır. |
| `src/render.ts` | Efekt motoru (`applyEffects`/`applyEffect`, wrap/blend/maske), easing + spline (`applyEasing`, `splineEaseY`), legacy `drawScene`/`itemBoxPx`, reaction değerlendiriciler. |
| `src/types.ts` | Proje modeli: sahneler, item tipleri, `MotionItem` (bezier + `points` spline), `SceneEffect`, fabrika fonksiyonları (`makeSpectrum`, `makeEffect`...). |
| `src/audio.ts` | `AudioEngine`: bir kez analiz + cache (spektrum/hits/beat/peaks), canlı FFT fallback, demo şarkı, `getMono16k()` (Whisper için). |
| `src/captions.ts` | Whisper medium (transformers.js) model yükleme/indirme, model cache kontrolü, 16 kHz sesi kelime zaman damgalarıyla çözümleme. |
| `src/visualizers.ts` | Legacy tam-canvas visualizer'lar (galaxy/tunel/nebula360/cdjewel...) ve `drawOverlayFx` overlay çizicileri. |
| `src/export.ts` | Kare kare render döngüsü → Rust/FFmpeg'e raw frame stream; çoklu izde özellik karışımı. |
| `src/templates.ts` | 28 referans şablon; `applyTemplateToProject` süreleri damgalar. |
| `src-tauri/src/lib.rs` | FFmpeg encode oturumu (NVENC/QSV/libx264/x265), `extract_video_audio`, çoklu ses `amix` mux'u. |
| `src/index.css` | Uygulama stilleri + pulseviz-w tema bloğu + sonradan eklenen override'lar. |

## 3. Derleme

```powershell
# Frontend (kök dizinde)
npm.cmd run build
# Masaüstü (src-tauri içinde)
npx.cmd tauri build
```

- `npm.cmd` kullan (PowerShell `npm.ps1`'i blokluyor).
- **Kilit (os error 5/32)**: Çalışan PulseViz süreci `pulseviz.exe`'yi tutar.
  Derlemeden önce `*Desktop*pulseviz*` süreçlerini öldür, `release\pulseviz.exe`
  ve NSIS setup'ı sil, hızlıca derle. Exe genelde NSIS bundling takılsa bile güncellenir.
- İzole test örneği: `WEBVIEW2_USER_DATA_FOLDER` + ayrı profil; aynı pencerede
  kullanıcı aktifken GUI otomasyonu yarışır (imleç konumunu her tıklamadan önce tekrar oku).
- **Tek dosya taşınabilir exe**: `pulseviz.exe` (~124 MB) tek başına yeterlidir.
  `bin/ffmpeg.exe` (105 MB) binary'e gömülüdür (`include_bytes!`); ilk kullanımda
  `%TEMP%\pulseviz-bin\ffmpeg.exe`'ye çıkarılır. Yanında `bin/` gerekmez,
  kurulum gerekmez — exe'yi kopyala ve çalıştır (WebView2 Runtime sistemde olmalı;
  Windows 11'de hazır gelir). NSIS kurulumu da aynı gömülü kopyayı kullanır.

## 4. Çözüm Yolları (karar günlüğü)

### 4.1 Canvas hattı
- Referans `WMV.drawScene` birebir taşındı; öğe→clip çevirisi her karede yapılır
  (`itemToClip`). Modelde her öğenin köşe tabanlı `frame`'i birincil kaynaktır;
  legacy `x/y/scale` öğeleri `itemBoxPx` ile türetilir (tek kaynak: render, seçim, hit-test, snap aynı kutuyu kullanır).
- Efektler iki yoldan uygulanır: katman kendi piksellerine, sahne efekti tüm kareye
  (veya "Apply to" işaretli katman grubuna). Opacity/blend/maske `applyWrappedEffect`
  kaplayıcısıyla her efekte geneldir (önce/sonra kareleri + maske + feather).

### 4.2 Etkileşim (seçim / sürükleme / snap)
- Sürükleme, sürükleme-anlık override mimarisiyle çalışır: hareket sırasında state'e
  yazılmaz, DOM senkronu + çizim döngüsü override'ı uygular, bırakışta tek commit.
  Pencere-seviyesi yedek dinleyiciler pointer kaybını kurtarır.
- Boyutlandırma, sürükleme-başı snapshot'larıyla hesaplanır (çapalı kenar / Alt-merkez).
- Canvas sınırları artboard'dur: snap kılavuzları yalnızca çeker; nesneler canvas
  dışına taşabilir. Yalnızca doğal olarak taşan efektler (legacy tam-canvas stiller,
  particles) kırpılır; hiçbir nesne kendi çerçevesi dışında doğal olarak çizilmez.
- Snap: süpürülen parça yakalama + yapışkan kilitler (giriş 3px, bırakış 5px).
  Timeline snap'i ve canvas snap'i ayrı durumlardır (M yalnız timeline).
- Çoklu seçim (Shift): tek union çerçeve, grup taşı/boşalt/döndür/sil; hizalama
  tek seçimde canvas'a, çok seçimde union'a hizalar.

### 4.3 Zaman çizgisi
- Süre `tlDur = max(şarkı, en uzak klip/fx bitişi, 30)`. Zoom slider'ının sağ ucu = fit.
- Yeni panel öğeleri 5 sn, şablonlar 30 sn, **videolar kendi süresi kadar** eklenir;
  video klibi uzatılamaz (yalnızca kısaltılabilir, `srcDur`/`srcOffset`).
- Bölünen video parçası `srcOffset` ile kaldığı yerden oynar ve kendi
  `<video>` elemanına sahiptir (lazy `ensureVideoElement`).
- **Scrub'da kare**: seek sırasında kare decode edilmemişse son kare önbelleği
  (`_videoSnap`) çizilir; "Cover art" yer tutucusu yalnızca hiç kare yoksa görünür.
- **Duraklatma sesi**: senkron her kare koşar (kare atlama senkronu atlayamaz) —
  aksi halde görüntü donar, ses arkada sürerdi.

### 4.4 Ses — çoklu iz
- Her şarkı bir `AudioEngine` + bir izdir (`tracksRef`). İlk iz birincil motordur
  (legacy yollar korunur); birden fazla izde ana saat sessiz saattir, her motor
  `sceneTime - track.start` konumuna senkronlanır.
- Özellikler (reaksiyonlar) aktif izlerin maksimum karışımıdır.
- Export: izler FFmpeg `filter_complex` ile `atrim + adelay + volume + amix + alimiter`
  üzerinden karıştırılır; dosya yolu olmayan izler (demo/tarayıcı) mux'a giremez.

### 4.5 Captions (Whisper medium)
- Model: `Xenova/whisper-medium` (q8 quantized, ~800 MB, tek seferlik indirme).
  Model yoksa İngilizce uyarı modalı ("you need to download the model first") +
  indirme çubuğu; model tarayıcı cache'inde saklanır (`transformers-cache`).
- Ses: birincil izin 16 kHz mono'su (`AudioEngine.getMono16k`), 30 sn pencereler,
  kelime zaman damgaları → satır gruplama → `SceneEffect.captions`.
- Çizim: `render.ts` captions durumu; karaoke vurgusu, konum/yazı/arka plan ayarları.
  Ses değişince bayat altyazı otomatik temizlenir (`captionAudioKey`).

### 4.6 Animasyon eğrileri (spline)
- `MotionItem.points`: uçları sabit (0,0)-(1,1), arası eğme noktaları.
  Değerlendirme Catmull-Rom örneklemesiyle (`splineSamples`/`splineEaseY`),
  hem legacy hatta (`applyEasing`) hem wmv hattında (`motionEase`) aynı sonuç.
- Panel/editör yok: Anim sekmesinde hareket açılınca canvas üzerinde hareketin
  kendisini gösteren kesikli spline çizgisi belirir; mor noktalar sürüklenerek
  yol bükülür (`MotionItem.path`), Alt+tıkla nokta silinir.

### 4.7 Export
- Kareler ham RGBA IPC body ile Rust'a stream edilir; FFmpeg pipe:0'dan okur.
- Kodlayıcı seçimi kurulu FFmpeg'in `-encoders` çıktısına göre (NVENC→QSV→libx264/x265).
- Video sesi: şarkı yoksa ilk sesli klibin sesi çıkarılıp klip başlangıcına göre
  kaydırılarak mux'lanır; klip kesilirse ses de kesilir (konum her karede hesaplanır).

## 5. Kontrol Denetimi (son tahlil)

Ölü/etkisiz kontroller kaldırıldı veya bağlandı:

| Kontrol | Durum |
|---|---|
| `glowSize` (tüm stiller) | Bağlandı: `shadowBlur` çarpanı artık tüm çizimlerde; birim düzeltildi (varsayılan 16). |
| VIZ `count` (yeni stiller) | Builder `viz.count`'u yok sayıyordu → bağlandı; panelden eklemede varsayılanlar damgalanıyor (galaxy2 700, particles 260...). |
| Orb `radius` | Slider yoktu → eklendi. |
| Efektler: pixelate/kaleidoscope/blur/hue/rgbshift/distortion/zoom | Slider'lar çizimde okunmuyordu → `pv()` ile bağlandı. |
| Efektler: sepia/invert/mirror/feedback/snow/rain/blurCircle/blurTriangle | Slider yoktu → eklendi (mirror miktarı alfa ile). |
| Overlay: timecode boyutu | %50 çarpan birimi hatalıydı → P_SIZE + kutuya sığdırma. |
| Overlay: meteor | Sabit 4 meteor/sol köşe → Count + Size slider'ları, tam genişliğe yayılım. |
| Overlay P_REACT / starfield hız+glow | Okunmuyordu → kaldırıldı. Aurora height bağlandı, portal glowSize bağlandı. |
| Stem: Source offset / Speed / Fade in-out / Role | Hiç kullanılmıyordu → kaldırıldı. |
| Spectrum: Gradient direction | Okunmuyordu → kaldırıldı. Cap/Roundness/Min height/Outline/Data(slide)→ bağlandı; X/Y mirror sahte toggle'dan gerçek flip'e çevrildi. |
| Spectrum: Glow gösterimi | 18 birimi slider'a yansıtıldı (bölme düzeltmesi). |

## 6. Bilinen Sınırlamalar

- Captions yalnızca birincil şarkı izinden üretilir (video sesi üzerinden değil).
- Ses izleri proje/şablon dosyasına yol+konum olarak kaydedilir; dosya taşınırsa
  iz bulunamaz (tarayıcı blob'ları hiç kaydedilemez).
- Üst üste iki video klibi aynı anda görünürse sesleri üst üste duyulur.
- Whisper medium CPU'da dakikalar sürebilir; model indirimi internet ister.
- Motion-path canvas kolları yok (eğriler inspector'dan düzenlenir).
- Export sırasında önizleme durur (CPU render'a kalır).

## 7. Geliştirme Başlangıç Noktaları (yol haritası)

Öncelik sırasıyla önerilen başlangıçlar:

1. **Proje kalıcılığı**: `Project`'e `audioTracks: {name, path, start, gain, muted}[]`
   ekle; kaydet/yükle akışında izleri geri yükle. (Model değişikliği + save/load.)
2. **Captions × video sesi**: captions kaynağını seçilebilir yap
   (birincil iz / video sesi çıkarımı). `captions.ts` girişini dosya URL'si alacak şekilde genelleştir.
3. **Kodlayıcı dışı etki**: `items` için `srcOffset` timeline sürüklemelerinde
   (sol kenar) kaynak konumunu da kaydır (şu an yalnızca bölmede ayarlanıyor).
4. **Motion-path kolları**: canvas'ta `arc/spiral` yollarının tutamaçlarını ekle
   (`dist`/`dir` yerine gerçek yol noktaları).
5. **Export hızı**: kare yolculuğunu WebGL/wgpu'ya taşıma araştırması
   (şu an CPU canvas + pipe; 31 sn doğrulandı, uzun projelerde yavaş).
6. **Test başlıkları**: izole profilde (kullanıcı penceresi kapalıyken) GUI turları —
   captions modalı/indirme, çoklu iz senkronu, spline sürükleme, snap yapışması.
7. **pulseviz-rust**: paralel Rust uygulaması ayrı depodadır; oradaki export
   PNG-inflate takılması orada çözülmeli (bu depoya dokunmayın).

## 8. Hızlı Sorun Giderme

- **Derleme kilidi (os error 5/32)**: §3'teki öldür-sil-derle sırasını uygula.
- **FFmpeg bulunamadı**: `bin\ffmpeg.exe` sidecar'ı veya `PATH` /
  `PULSEVIZ_FFMPEG` ortam değişkenini kontrol et.
- **Video görünmüyor**: kodek (WebView2 H.264/HEVC desteği) ve asset-protocol
  kapsamı (`tauri.conf.json` → `assetProtocol.scope: ["**"]`).
- **Model tekrar iniyor**: `transformers-cache` tarayıcı önbelleği temizlenmiş olabilir;
  modal ilerlemesi dosya bazlı toplamdan hesaplanır.

## 9. Stabilite ve Güvenlik Denetimi (2026-12-16)

Genel not: **B (iyi, ~80/100)** — yerel tek kullanıcılı uygulama için güçlü temel;
aşağıdaki maddeler notu belirleyen kalemler.

### Güçlü yanlar
- Rust komutları `Result` tabanlı; tek `unwrap` korumalı dalda. FFmpeg kare boyutu
  doğrulanıyor, görsel decode 8192px/40MP ile sınırlı.
- Yetenek listesi minimal: yalnız event + dialog + window-size; shell/fs/http yok.
- Render hataları `DebugBoundary` (main.tsx) ile yakalanıyor; kare döngüsü artık
  try/catch/finally ile korunuyor (hata döngüyü öldürmüyor).
- Bellek: scratch tuvalleri yeniden kullanılıyor, feature geçmişi (120) ve debug
  kayıtları (300) sınırlı, silinen öğelerin medya kayıtları temizleniyor.

### Bu denetimde düzeltildi
- Kare döngüsüne try/catch/finally (tek hatada donma yerine log + devam).
- `_rxState` / `_fxAudioClock` haritalarına büyüme sınırı (2000).
- Spline örneklemesi WeakMap önbelleği (kare başına tekrar hesap yok).
- Export kare sayısına güvenlik sınırı (300.000 kare).
- Proje/şablon değişiminde medya haritaları temizleniyor (eski kayıt sızıntısı yok).

### Kalan riskler (notu düşüren)
- **CSP null** + **assetProtocol kapsamı `**`**: Yerel uygulama için kabul edilebilir
  ödünleşim; sıkı CSP (wasm/blob istisnalarıyla) bir sonraki sertleştirme adımı.
- **Whisper** çözümlemesi sırasında geçici ~1–2 GB RAM (ONNX WASM).
- İzole edilmemiş sınırsızlık: sonsuz sayıda ses izi / çok büyük görseller kullanıcı
  kaynaklıdır; uygulama içi kota yoktur (decode tarafında 40MP sınırı var).
- Export UI iş parçacığını bloke eder (tasarım gereği); iptal butonu var.
- Kare başına clip dönüşümü nesne üretir (GC baskısı; sızıntı değil).
