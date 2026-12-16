/* PulseViz studio by gurkanerol — editor application logic.
   Left rail Audio/Templates/Layers/Visualizers/Elements/Lyrics/Overlays/Effects/Transform,
   timeline with split/range I-O, inspector with audio-react modulation, browser-rendered
   MP4 export. Everything runs locally in the browser: no accounts, no uploads. */
(function(){
'use strict';
const WMV=window.WMV;
const $=s=>document.querySelector(s);
const clamp=WMV.clamp, lerp=WMV.lerp;
const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);
const clone=o=>JSON.parse(JSON.stringify(o));
function fmtTime(sec){sec=Math.max(0,sec||0);const m=Math.floor(sec/60),s=sec-m*60;return m+':'+(s<10?'0':'')+s.toFixed(1);}
/* Timecode formats: 'ms' = MM:SS (00:00), 'cs' = MM:SS.CS centiseconds (default), 'frames' = HH:MM:SS:FF @30fps */
function fmtTC(sec){
  sec=Math.max(0,sec||0); const p2=n=>String(n).padStart(2,'0');
  const fmt=S.tcFormat||'cs';
  if(fmt==='frames'){
    const f=Math.floor((sec%1)*30), tot=Math.floor(sec);
    return `${p2(Math.floor(tot/3600))}:${p2(Math.floor(tot/60)%60)}:${p2(tot%60)}:${p2(f)}`;
  }
  const m=Math.floor(sec/60), s=Math.floor(sec%60);
  if(fmt==='ms')return `${p2(m)}:${p2(s)}`;
  const cs=Math.floor((sec-Math.floor(sec))*100);
  return `${p2(m)}:${p2(s)}.${p2(cs)}`;
}
function parseTC(str){
  if(str==null)return null;
  str=String(str).trim().replace(/;/g,':').replace(/,/g,'.');
  if(!str)return null;
  const parts=str.split(':');
  const num=v=>{const n=parseFloat(v);return isNaN(n)?null:n;};
  if(parts.length===4){const v=parts.map(num);if(v.includes(null))return null;return v[0]*3600+v[1]*60+v[2]+v[3]/30;}
  if(parts.length===3){
    if(str.includes('.')){const m=num(parts[0]),s=num(parts[1]),cs=num(parts[2]);if([m,s,cs].includes(null))return null;return m*60+s+cs/100;}
    const v=parts.map(num);if(v.includes(null))return null;return v[0]*3600+v[1]*60+v[2];
  }
  if(parts.length===2){const m=num(parts[0]),s=num(parts[1]);if(m==null||s==null)return null;return m*60+s;}
  const v=num(str); return v==null?null:v; // bare seconds
}
function fmtInt(sec){const m=Math.floor(sec/60),s=Math.floor(sec%60);return m+':'+String(s).padStart(2,'0');}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

/* ---------------- icons (inline SVG, lucide-style) ---------------- */
const PATHS={
music:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
template:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
layers:'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
bars:'<path d="M3 3v18h18"/><path d="M7 16v-5M12 16V8M17 16v-8"/>',
elements:'<circle cx="7" cy="7" r="3"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M13 3h8v8h-5a3 3 0 0 1-3-3Z"/>',
lyrics:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
sparkles:'<path d="M12 3v3m0 12v3M5.2 5.2l2.1 2.1m9.4 9.4 2.1 2.1M3 12h3m12 0h3M5.2 18.8l2.1-2.1m9.4-9.4 2.1-2.1"/><path d="m12 8 .9 1.8L15 11l-2.1 1.2L12 14l-.9-1.8L9 11l2.1-1.2Z"/>',
wand:'<path d="m15 4 5 5L8 21l-5-5Z"/><path d="m14 7 3 3M5 3v4M3 5h4M19 14v4M17 16h4"/>',
palette:'<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
play:'<polygon points="6 3 20 12 6 21 6 3" fill="currentColor" stroke="none"/>',
pause:'<rect x="5" y="4" width="4.5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14.5" y="4" width="4.5" height="16" rx="1" fill="currentColor" stroke="none"/>',
skipBack:'<polygon points="19 20 9 12 19 4 19 20" fill="currentColor" stroke="none"/><line x1="5" y1="19" x2="5" y2="5"/>',
undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>',
redo:'<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/>',
download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
share:'<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
folder:'<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
trash:'<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
scissors:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>',
paste:'<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>',
eye:'<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
eyeOff:'<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>',
x:'<path d="M18 6 6 18M6 6l12 12"/>',
upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
type:'<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
shape:'<rect x="3" y="3" width="9" height="9" rx="1"/><circle cx="16.5" cy="16.5" r="4.5"/>',
magnet:'<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4Z"/><path d="m14 7 3 3"/>',
repeat:'<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
canvasSel:'<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v5a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><circle cx="12" cy="12" r="1.6"/>',
info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
split:'<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="m21 3-7.536 7.536a2 2 0 0 1 0 2.828L21 21"/><path d="m3 3 7.536 7.536a2 2 0 0 0 2.828 0L21 3"/>',
transform:'<path d="M7 4 3 8l4 4"/><path d="M3 8h14"/><path d="m17 20 4-4-4-4"/><path d="M21 16H7"/>',
razor:'<path d="m8 14-6 6h9v-3"/><path d="M18.37 3.63 8 14l3 3L21.37 6.63a2.12 2.12 0 1 0-3-3Z"/>',
trimStart:'<path d="M4 5h16M4 19h16M4 5v14"/><path d="m15 9-4 3 4 3"/>',
trimEnd:'<path d="M4 5h16M4 19h16M20 5v14"/><path d="m9 9 4 3-4 3"/>',
speed:'<path d="M11 2 3 13h5l-1 7 8-11h-5l1-7Z"/><path d="m16.5 18.5 3 3 3-3"/>',
fitTl:'<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>',
alignGuide:'<rect x="7" y="8" width="10" height="8" rx="1.5"/><path d="M12 2v3.5M8.2 3.2l1.4 2.3M15.8 3.2l-1.4 2.3M12 22v-3.5M8.2 20.8l1.4-2.3M15.8 20.8l-1.4-2.3"/>',
splitBar:'<path d="M12 3v18"/><rect x="2.5" y="8" width="6.5" height="8" rx="1"/><rect x="15" y="8" width="6.5" height="8" rx="1"/>',
lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
chevL:'<path d="m15 18-6-6 6-6"/>',chevR:'<path d="m9 18 6-6-6-6"/>',chevD:'<path d="m6 9 6 6 6-6"/>',
arrowUp:'<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
arrowDown:'<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
zoomIn:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
zoomOut:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/>',
inMark:'<path d="M6 3v18"/><path d="M6 12h10l-3-3m3 6-3 3"/>',
outMark:'<path d="M18 3v18"/><path d="M18 12H8l3-3m-3 6 3 3"/>',
clearRange:'<circle cx="12" cy="12" r="9"/><path d="m5.5 5.5 13 13"/>',
fileText:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13h4M10 17h4"/>',
film:'<rect x="2" y="2" width="20" height="20" rx="2.18"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
timer:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
grip:'<circle cx="9" cy="5" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="5" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="19" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="19" r="1.3" fill="currentColor" stroke="none"/>',
/* minimal line icons for the inspector type switcher (v- = visualizer, o- = overlay) */
'v-bars':'<path d="M6 20v-4M10 20v-11M14 20v-8M18 20v-14"/>',
'v-mirrorBars':'<path d="M6 20v-6M10 20V5M14 20v-9M18 20v-4M6 12h0"/>',
'v-line':'<path d="M3 12c3-5 6-5 9 0s6 5 9 0"/>',
'v-dots':'<circle cx="6" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="6" cy="13" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="6" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="17" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
'v-circleBars':'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/>',
'v-circleLine':'<circle cx="12" cy="12" r="7" stroke-dasharray="2.6 2.8"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
'v-orb':'<circle cx="12" cy="12" r="8"/>',
'v-timecode':'<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.8M9.5 2.8h5"/>',
'v-skyline':'<path d="M4 20V11h3v9M7 20V6h4v14M11 20v-7h3v7M14 20V9h3v11M17 20v-5h3v5M2.5 20h19"/>',
'v-neonWave':'<path d="M3 11c3-4.5 6-4.5 9 0s6 4.5 9 0"/><path d="M3 17.5h18"/>',
'v-waveform':'<path d="M3 12h4l2-6 3 12 2.5-6H21"/>',
'v-scope':'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M5.5 12c2-4 4-4 6 0s4 4 6.5 0"/>',
'v-sphere':'<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5"/><path d="M3.5 12h17"/>',
'v-terrain':'<path d="M3 17l5-8 4 5 3-4 6 7"/><path d="M3 21h18M6 13.2l1.2 1.8"/>',
'v-tunnel':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2.2"/>',
'v-particles':'<circle cx="6" cy="7" r="1.6" fill="currentColor" stroke="none"/><circle cx="15" cy="5" r="1" fill="currentColor" stroke="none"/><circle cx="19" cy="11" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="14" r=".9" fill="currentColor" stroke="none"/><circle cx="17" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="5" cy="18" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="10" r=".7" fill="currentColor" stroke="none"/>',
'v-drive':'<circle cx="12" cy="6.5" r="2.4"/><path d="M5 20l4.5-9M19 20l-4.5-9M12 20v-2.5M12 14.5v-2"/>',
'o-starfield':'<circle cx="6" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="17" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="19" cy="13" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="17" r=".9" fill="currentColor" stroke="none"/><path d="M14.5 14l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" fill="currentColor" stroke="none"/>',
'o-motes':'<circle cx="7" cy="9" r="2.2"/><circle cx="16" cy="7" r="1.6"/><circle cx="17" cy="16" r="2.4"/><circle cx="9" cy="17" r="1.4"/>',
'o-bokeh':'<circle cx="9" cy="10" r="4"/><circle cx="16" cy="8" r="2.6"/><circle cx="15" cy="16" r="3.4"/>',
'o-nebula':'<circle cx="8" cy="13" r="3.5"/><circle cx="13" cy="9" r="4"/><circle cx="16" cy="14" r="3"/><circle cx="7" cy="8" r=".9" fill="currentColor" stroke="none"/>',
'o-aurora':'<path d="M3 9c3-3 6-3 9 0s6 3 9 0"/><path d="M3 14c3-3 6-3 9 0s6 3 9 0"/>',
'o-beams':'<path d="M12 3v8M5 4.5L8 13M19 4.5L16 13M4 20h16"/>',
'o-flame':'<path d="M12 3c2 3.5 5 6 5 9.5A5 5 0 017 12.5C7 9 10 6.5 12 3z"/><path d="M12 20a2.8 2.8 0 01-2.8-2.8c0-2 1.6-3.4 2.8-5 1.2 1.6 2.8 3 2.8 5A2.8 2.8 0 0112 20z"/>',
'o-meteor':'<path d="M4 20L14 10"/><circle cx="17" cy="7" r="2.2"/><path d="M8.5 15.5L6 18M11 13l-2.5 2.5"/>',
'o-dust':'<circle cx="6" cy="7" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="5" r=".9" fill="currentColor" stroke="none"/><circle cx="18" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="8" cy="12" r=".9" fill="currentColor" stroke="none"/><circle cx="16" cy="13" r=".9" fill="currentColor" stroke="none"/><circle cx="5" cy="17" r=".9" fill="currentColor" stroke="none"/><circle cx="13" cy="18" r=".9" fill="currentColor" stroke="none"/><circle cx="19" cy="18" r=".9" fill="currentColor" stroke="none"/>',
'o-ripple':'<circle cx="12" cy="19" r="4"/><circle cx="12" cy="19" r="8"/><circle cx="12" cy="19" r="12"/>',
'o-portal':'<circle cx="12" cy="12" r="8" stroke-dasharray="4 3"/><path d="M12 7.5a4.5 4.5 0 104.5 4.5"/>',
'o-timecode':'<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.8M9.5 2.8h5"/>',
'o-smoke':'<path d="M7 18a4 4 0 01-.4-8A5.5 5.5 0 0117.3 8.6 4.2 4.2 0 0117 18z"/>',
'o-lightLeak':'<circle cx="17" cy="7" r="3"/><path d="M17 1.5v2M21.5 7H23M20 4l1.4-1.4M4 20L9 15M3 12h4M4 4l3 3"/>',
'o-road':'<path d="M9 21l2-11M15 21l-2-11M8 10h8M12 21v-2.5M12 15.5V13M12 10.5V9"/>',
moreV:'<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
check:'<path d="M20 6 9 17l-5-5"/>',
};
function icon(name,size,sw){size=size||16;return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw||2}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]||PATHS.plus}</svg>`;}
const FONTS=['Inter','Space Grotesk','Bebas Neue','Anton','Archivo Black','Poppins','Montserrat','Barlow','Roboto','Lato','Open Sans','Oswald','Playfair Display','Merriweather','Lobster','Pacifico','Dancing Script','Caveat','Indie Flower','Permanent Marker','Yellowtail','Bangers','Orbitron','Syne','Monoton','Silkscreen','Krona One','Barrio','Shadows Into Light','Abril Fatface','Fredoka','Big Shoulders Display'];
const ROLE_LABEL={mix:'Full mix',master:'Full mix',kick:'Kick',snare:'Snare',hat:'Hi-hat',drums:'Drums',bass:'Bass',vocals:'Vocals',lead:'Lead',guitar:'Guitar',piano:'Piano',synth:'Synth',stem:'Stem'};
const ROLES=['mix','kick','snare','hat','drums','bass','vocals','lead','guitar','piano','synth','stem'];
const BLEND_MODES=[['source-over','Normal'],['multiply','Multiply'],['screen','Screen'],['overlay','Overlay'],['darken','Darken'],['lighten','Lighten'],['color-dodge','Color Dodge'],['color-burn','Color Burn'],['hard-light','Hard Light'],['soft-light','Soft Light'],['difference','Difference'],['exclusion','Exclusion'],['hue','Hue'],['saturation','Saturation'],['color','Color'],['luminosity','Luminosity']];
const BLEND_SHORT={'source-over':'Normal','multiply':'Mult.','screen':'Screen','overlay':'Overlay','darken':'Darken','lighten':'Lighten','color-dodge':'Dodge','color-burn':'Burn','hard-light':'Hard L.','soft-light':'Soft L.','difference':'Diff.','exclusion':'Excl.','hue':'Hue','saturation':'Satur.','color':'Color','luminosity':'Lumin.'};

function freshDoc(){return {id:uid(),name:'Untitled',aspect:'16:9',background:{colors:['#05060a','#111827'],direction:'to-bottom'},clips:[],audioTracks:[],audioClips:[],transitions:[],groups:[],lyricsCues:[],brandColors:['#0ea5e9','#a855f7','#f97316','#22d3ee'],demoBpm:124};}
let S={doc:freshDoc(),panel:'layers',panelTab:{templates:'templates',audio:'stems'},selectedId:null,selectedAudioId:null,selectedTrId:null,multiSel:[],editSingle:null,time:0,playing:false,loop:false,snap:true,zoom:34,range:{in:null,out:null},bpm:124,history:[],hIndex:-1,exporting:null,pendingImage:null,follow:true,expFast:true};
let ctx=null, masterGain=null, analyser=null, exportDest=null;
let tracks=[]; // runtime {id,name,role,blob,buffer,analysis,gain,srcs:[],muted,solo,demo,samples,wave240}
let images=new Map(); let userImages=[]; let demoCoverCanvas=null, demoCoverImg=null;
let videos=new Map(); // id -> {el,url,blob,name}
let playStartedAt=0, playOffset=0;
try{S.tcFormat=localStorage.getItem('pulseviz-tc-format')||'cs';}catch(e){S.tcFormat='cs';}
let autosaveTimer=null;

/* ---------------- toasts ---------------- */
function toast(msg,opts){
  opts=opts||{}; const wrap=$('#toasts'); const el=document.createElement('div'); el.className='toast'+(opts.error?' err':'');
  el.innerHTML=`<span>${esc(msg)}</span>`+(opts.actionLabel?`<button type="button">${esc(opts.actionLabel)}</button>`:'');
  if(opts.actionLabel) el.querySelector('button').onclick=()=>{opts.onAction&&opts.onAction();el.remove();};
  wrap.appendChild(el); setTimeout(()=>{el.style.opacity='0';el.style.transition='opacity .3s';setTimeout(()=>el.remove(),320);},opts.duration||4200);
}

/* ---------------- history ---------------- */
function snapshot(){return JSON.stringify(S.doc);}
function pushHistory(){S.history=S.history.slice(0,S.hIndex+1);S.history.push(snapshot());if(S.history.length>60)S.history.shift();S.hIndex=S.history.length-1;updateUndoBtns();}
function undo(){if(S.hIndex<=0)return;S.hIndex--;restoreDoc(JSON.parse(S.history[S.hIndex]));}
function redo(){if(S.hIndex>=S.history.length-1)return;S.hIndex++;restoreDoc(JSON.parse(S.history[S.hIndex]));}
/* Older saves stored linked effects as separate timeline clips (targetId).
   Migrate them onto their target layer's own fx list so no extra layer remains. */
function migrateDoc(){
  ensureAudioClips();
  if(!Array.isArray(S.doc.transitions))S.doc.transitions=[];
  if(!Array.isArray(S.doc.groups))S.doc.groups=[];
  S.doc.transitions=S.doc.transitions.filter(tr=>tr&&tr.type&&S.doc.clips.some(c=>c.id===tr.fromId)&&S.doc.clips.some(c=>c.id===tr.toId));
  for(const tr of S.doc.transitions){tr.dur=clamp(tr.dur||1.6,.2,5);tr.ant=clamp(tr.ant||0,0,.5);tr.delay=clamp(tr.delay||0,0,2);}
  for(const c of S.doc.clips)if((c.type==='text'||c.type==='logo')&&c.params&&c.params.size!=null&&c.params.size<5)c.params.size*=100; // legacy fractional font size -> percent (starts at 50)
  for(const c of S.doc.clips)for(const rx of (c.reactions||[])){
    // Applies-to is the destination selector (Layer itself / Linked effects /
    // Blend mode); fold any intermediate drive toggles back into the scope
    if(rx.fxDrive&&!rx.scope)rx.scope='effect';
    if(rx.blendDrive&&!rx.scope)rx.scope='blend';
    if(!rx.scope)rx.scope=rx.target==='fxAmount'?'effect':rx.target==='blend'?'blend':'layer';
    if(rx.scope==='effect')rx.target='fxAmount';
    if(rx.scope==='blend')rx.target='blend';
    delete rx.fxDrive; delete rx.blendDrive;
  }
  const byId=new Map(S.doc.clips.map(c=>[c.id,c]));
  let any=false;
  // legacy per-layer Gaussian blur slider -> a Gaussian blur entry in the layer's fx list
  for(const c of S.doc.clips){
    if(c.blur>0){c.fx=c.fx||[];c.fx.unshift({id:uid(),type:'gaussianBlur',params:{radius:c.blur}});delete c.blur;any=true;}
  }
  for(const c of [...S.doc.clips]){
    if(c.kind==='effect'&&c.targetId&&byId.has(c.targetId)){
      const tgt=byId.get(c.targetId);
      tgt.fx=tgt.fx||[];
      tgt.fx.push({id:uid(),type:c.type,params:clone(c.params||{}),...(c.audioDriven?{audioDriven:true}:{})});
      S.doc.clips=S.doc.clips.filter(x=>x!==c);
      any=true;
    }
  }
  return any;
}
function restoreDoc(doc){S.doc=doc;migrateDoc();syncDocToUI();refreshAll();}
function updateUndoBtns(){$('#undoBtn').disabled=S.hIndex<=0;$('#redoBtn').disabled=S.hIndex>=S.history.length-1;}

/* ---------------- derived ---------------- */
function songDuration(){
  if(Array.isArray(S.doc.audioClips))return audioClipsEnd();
  let d=0;for(const t of tracks)if(t.buffer)d=Math.max(d,t.buffer.duration);return d;
}
function clipsEnd(){let d=0;for(const c of S.doc.clips)d=Math.max(d,c.start+c.duration);return d;}
function projectDuration(){return Math.max(songDuration(),clipsEnd(),12);}
function selClip(){return S.doc.clips.find(c=>c.id===S.selectedId)||null;}
/* Alt multi-selection + persistent layer groups: Alt-click layers (panel or
   timeline) to build a selection; "Group" makes it persistent (clip.groupId).
   The effective group drives canvas group transforms and the group inspector
   (group reaction/effect/transition). Plain click = single selection. */
function multiSelIds(){return Array.isArray(S.multiSel)?S.multiSel.filter(id=>S.doc.clips.some(c=>c.id===id&&c.kind!=='effect')):[];}
function groupMembersOf(clip){return clip&&clip.groupId?S.doc.clips.filter(c=>c.groupId===clip.groupId&&c.kind!=='effect'):[];}
function effectiveGroupIds(){
  const prim=selClip();
  if(S.editSingle&&prim&&prim.id===S.editSingle)return [prim.id];
  const ms=multiSelIds();
  if(ms.length>=2)return ms;
  if(prim&&prim.groupId){const mem=groupMembersOf(prim).map(c=>c.id);if(mem.length>=2)return mem;}
  return prim?[prim.id]:[];
}
function toggleMultiSelect(id){
  S.editSingle=null;
  let ms=multiSelIds().slice();
  if(!S.doc.clips.some(c=>c.id===id))ms=ms.filter(x=>x!==id);
  else if(ms.includes(id)){if(ms.length>1)ms=ms.filter(x=>x!==id); /* sole selection: Alt-click starts grouping from this layer */}
  else ms.push(id);
  S.multiSel=ms;
  S.selectedId=ms.length?ms[ms.length-1]:null;
  S.selectedAudioId=null; S.selectedTrId=null; S.fxSel=null;
  renderTimelineClipsOnly(); renderInspector();
  if(S.panel==='layers')renderPanel();
}
function createGroupFromSelection(ids){
  ids=(ids||[]).filter(id=>{const c=S.doc.clips.find(x=>x.id===id);return c&&c.kind!=='effect';});
  if(ids.length<2)return null;
  S.doc.groups=S.doc.groups||[];
  const gid=uid(), name='Group '+(S.doc.groups.length+1);
  S.doc.groups.push({id:gid,name});
  for(const id of ids)S.doc.clips.find(c=>c.id===id).groupId=gid;
  return gid;
}
function ungroupIds(ids){
  const gids=new Set((ids||[]).map(id=>{const c=S.doc.clips.find(x=>x.id===id);return c?c.groupId:null;}).filter(Boolean));
  if(!gids.size)return;
  for(const c of S.doc.clips)if(gids.has(c.groupId))c.groupId=null;
  S.doc.groups=(S.doc.groups||[]).filter(g=>!gids.has(g.id));
}
function masterTrack(){return tracks.find(t=>t.role==='mix'||t.role==='master')||tracks[0]||null;}
/* ---------------- timeline audio clips ----------------
   The uploaded files stay in audioTracks (the source library); the timeline
   holds audioClips — placed segments {trackId,start,duration,offset,lane}
   that reference a source. Split/duplicate/paste create more segments of the
   same source with different offsets, exactly like video clips. Old saves
   (no audioClips field) migrate to one full-length clip per track; an
   existing (even empty) array is respected, so deleting a clip sticks. */
function audioClipsList(){return Array.isArray(S.doc.audioClips)?S.doc.audioClips:[];}
function ensureAudioClips(){
  if(!Array.isArray(S.doc.audioClips)){
    S.doc.audioClips=[];
    for(const m of (S.doc.audioTracks||[]))S.doc.audioClips.push({id:uid(),trackId:m.id,name:m.name,start:0,duration:m.duration||120,offset:0,lane:newLaneId('audio'),_auto:true});
  }
  for(const c of S.doc.audioClips){
    if(c._auto){
      const tr=tracks.find(t=>t.id===c.trackId);
      if(tr&&tr.buffer){c.duration=tr.buffer.duration;delete c._auto;const m=S.doc.audioTracks.find(x=>x.id===c.trackId);if(m)m.duration=tr.buffer.duration;}
    }
  }
}
function audioClipsEnd(){let d=0;for(const c of audioClipsList())d=Math.max(d,c.start+c.duration);return d;}
function selAudioClip(){return audioClipsList().find(c=>c.id===S.selectedAudioId)||null;}
function trackOfAudioClip(c){return c&&c.lane&&(c.lane==='audio'||c.lane.startsWith('audio-'))?c.lane:'audio';}
function makeAudioClip(track,over){
  over=over||{};
  const meta=S.doc.audioTracks.find(m=>m.id===track.id);
  const role=(meta&&meta.role)||track.role;
  let start=over.start;
  if(start==null){
    start=0;
    if(role==='mix'||role==='master'){
      const mixClips=audioClipsList().filter(c=>{const mt=S.doc.audioTracks.find(m=>m.id===c.trackId);return mt&&(mt.role==='mix'||mt.role==='master');});
      if(mixClips.length)start=Math.max(...mixClips.map(c=>c.start+c.duration));
    }
  }
  const bufDur=track.buffer?track.buffer.duration:(meta&&meta.duration)||null;
  const off=over.offset||0;
  const dur=over.duration!=null?over.duration:(bufDur||12);
  return {id:uid(),trackId:track.id,name:over.name||track.name,start:start,duration:bufDur?Math.min(dur,Math.max(.2,bufDur-off)):dur,offset:off,lane:over.lane||newLaneId('audio')};
}
function audioSrcTimeAt(trackId,t){
  const clips=audioClipsList().filter(c=>c.trackId===trackId);
  const c=clips.find(c=>t>=c.start&&t<c.start+c.duration);
  if(c)return (c.offset||0)+(t-c.start)*(c.speed||1);
  if(clips.length)return null; // this source is placed on the timeline, but silent here
  return t; // legacy fallback: no clips for this source yet
}
function frameForTrackAt(track,t){
  if(!track)return null;
  const st=audioSrcTimeAt(track.id,t);
  if(st==null)return null;
  return getTrackFrame(track,st);
}
function silentFrameLike(base){
  const b=base||WMV.fakeFrame(S.time,S.bpm);
  return {...b,bass:0,mid:0,high:0,loud:0,hit:0,kick:0,snare:0,hat:0,beat:0,bins:new Float32Array(48)};
}
function restartAudioIfPlaying(){if(S.playing)startPlayback(S.time);}
function selectAudioClip(id){
  S.selectedAudioId=id;
  if(id){S.selectedId=null;S.selectedTrId=null;S.fxSel=null;S.multiSel=[];S.editSingle=null;}
  renderTimelineClipsOnly(); renderInspector();
}
/* ---------------- cut transitions (Transform panel) ---------------- */
function selTransition(){return (S.doc.transitions||[]).find(t=>t.id===S.selectedTrId)||null;}
function selectTransition(id){
  S.selectedTrId=id;
  if(id){S.selectedId=null;S.selectedAudioId=null;S.fxSel=null;}
  renderTimelineClipsOnly(); renderInspector();
}
function deleteTransition(id){
  S.doc.transitions=(S.doc.transitions||[]).filter(t=>t.id!==id);
  if(S.selectedTrId===id)S.selectedTrId=null;
  changed('Transition removed');
}
function allCutCandidates(){
  const out=[]; const vids=S.doc.clips.filter(c=>c.kind!=='effect');
  for(const from of vids)for(const to of vids){
    if(from.id===to.id)continue;
    const fe=from.start+from.duration;
    if(Math.abs(to.start-fe)<=1.5)out.push({fromId:from.id,toId:to.id,B:(fe+to.start)/2});
  }
  return out;
}
function trCoreOf(type){return WMV._trNorm?WMV._trNorm(type).core:type;}
function trDirOf(tr){return WMV._trNorm?WMV._trNorm(tr.type,tr.dir).dir:(tr.dir||'left');}
function trLabelOf(type){const c=trCoreOf(type);return (WMV.TRANSITIONS.find(x=>x.id===c)||{}).label||type;}
function trWindow(tr,from,to){
  const B=(from.start+from.duration+to.start)/2, dur=tr.dur||1.6;
  const w0=(tr.pos==='before'?B-dur:tr.pos==='after'?B:B-dur/2)+(tr.delay||0);
  return {B,dur,w0,w1:w0+dur};
}
function findCutNear(t){
  const cs=allCutCandidates().sort((a,b)=>Math.abs(a.B-t)-Math.abs(b.B-t));
  return cs.length&&Math.abs(cs[0].B-t)<=.85?cs[0]:null;
}
function findCutForClip(clip){
  const cs=allCutCandidates().filter(c=>c.fromId===clip.id||c.toId===clip.id);
  if(!cs.length)return null;
  const nearStart=cs.filter(c=>c.toId===clip.id).sort((a,b)=>Math.abs(a.B-clip.start)-Math.abs(b.B-clip.start))[0];
  if(nearStart)return nearStart;
  return cs.sort((a,b)=>Math.abs(a.B-(clip.start+clip.duration))-Math.abs(b.B-(clip.start+clip.duration)))[0];
}
function createTransition(type,cut){
  if(!cut){toast('Drop the transition onto a join between two clips — or click a clip, then click the transition.',{error:true});return;}
  const from=S.doc.clips.find(c=>c.id===cut.fromId), to=S.doc.clips.find(c=>c.id===cut.toId);
  if(!from||!to)return;
  S.doc.transitions=S.doc.transitions||[];
  let tr=S.doc.transitions.find(x=>x.fromId===cut.fromId&&x.toId===cut.toId);
  const label=trLabelOf(type);
  if(tr){if(!tr.dir)tr.dir=trDirOf(tr);tr.type=type;}
  else{tr={id:uid(),type:type,fromId:cut.fromId,toId:cut.toId,dur:1.6};S.doc.transitions.push(tr);}
  S.selectedTrId=tr.id; S.selectedId=null; S.selectedAudioId=null; S.fxSel=null;
  changed('Transition “'+label+'” between '+from.name+' and '+to.name);
}
function applyTransitionAtTime(type,t){
  let cut=findCutNear(t);
  if(!cut){
    const clip=S.doc.clips.find(c=>c.kind!=='effect'&&t>=c.start&&t<c.start+c.duration);
    if(clip)cut=findCutForClip(clip);
  }
  createTransition(type,cut);
}
function applyTransitionAtPlayhead(type){
  let cut=findCutNear(S.time);
  if(!cut){const c=selClip(); if(c)cut=findCutForClip(c);}
  if(!cut)toast('Move the red line onto a join between two clips (or select a clip), then click the transition.',{error:true});
  else createTransition(type,cut);
}
function showCutMarkers(){
  clearCutMarkers();
  const content=$('#tlContent'); if(!content)return;
  allCutCandidates().forEach(cut=>{
    const d=document.createElement('div'); d.className='cut-marker'; d.dataset.cutb=cut.B;
    d.style.left=(cut.B*S.zoom)+'px'; content.appendChild(d);
  });
}
function clearCutMarkers(){document.querySelectorAll('.cut-marker').forEach(m=>m.remove());}
function moveDropLine(t){
  const el=$('#trDropLine'); if(!el)return;
  el.hidden=false; el.style.left=(t*S.zoom)+'px';
}
function hideDropLine(){const el=$('#trDropLine'); if(el)el.hidden=true;}
function aspectWH(a){const p=(a||'16:9').split(':');return [parseInt(p[0],10),parseInt(p[1],10)];}
function fmtSizeLabel(){const [aw,ah]=aspectWH(S.doc.aspect);return `${aw}:${ah}`;}
/* Canvas aspect change: objects shrink/grow PROPORTIONALLY instead of
   keeping the same fractions (which squeezes/stretches them non-uniformly
   in pixels so layers overlap). Width fractions stay the same; heights
   scale by s=Anew/Aold about each object's snap anchor — floor-snapped
   objects stay on the floor, top-snapped stay at the top, others scale
   about their centre position (fractions preserved, so a group arranged in
   the upper third stays there) — preserving every frame's pixel aspect. Full-height
   objects stay full-height (text/logo font size scales instead, so glyphs
   shrink with everything else). Vertical motion-path offsets scale along. */
function setAspect(newAspect){
  const oldAspect=S.doc.aspect||'16:9';
  if(newAspect&&newAspect!==oldAspect){
    const [ow,oh]=aspectWH(oldAspect), [nw,nh]=aspectWH(newAspect);
    const s=(nw/nh)/(ow/oh);
    const TOL=.02;
    const convVec=m=>{
      if(!m)return;
      for(const p of ['startDy','endDy','ctrlDy'])if(m[p]!=null)m[p]*=s;
    };
    for(const c of S.doc.clips){
      if(c.kind==='effect')continue;
      convVec(c.motionIn);convVec(c.motionOut);
      for(const xm of (c.extraMotions||[]))convVec(xm);
      if(!c.frame)continue;
      const f=c.frame;
      if(f.y<=TOL&&f.y+f.h>=1-TOL){
        // full-height frame stays put, so scale the FONT size itself —
        // otherwise the text keeps its old dominance at the new aspect
        if((c.type==='text'||c.type==='logo'||c.kind==='lyrics')&&c.params&&c.params.size!=null)c.params.size*=s;
        continue;
      }
      const snapTop=f.y<=TOL, snapBot=f.y+f.h>=1-TOL;
      const nh2=f.h*s;
      let ny;
      if(snapBot&&!snapTop)ny=1-nh2;            // anchored to the floor
      else if(snapTop&&!snapBot)ny=0;           // anchored to the top
      else ny=(f.y+f.h/2)-nh2/2;                // keep its centre position, shrink in place
      c.frame={...f,y:ny,h:nh2};
    }
    for(const g of (S.doc.groups||[]))for(const xm of (g.extraMotions||[]))convVec(xm);
  }
  S.doc.aspect=newAspect;
  syncCvAspectBtns();
  changed('Canvas format '+newAspect);
}

function defaultFrameFor(clip){
  const p={...clip.params};
  return p;
}
function makeClip(kind,type,over){
  const base={id:uid(),kind,type,name:'',start:0,duration:12,z:S.doc.clips.length,visible:true,opacity:1,params:{},react:{source:'master',feature:'loudness',amount:1}};
  base.lane=newLaneId(kind); // every newly added clip gets its own timeline lane
  const reg=kind==='visualizer'?WMV.VIS:kind==='overlay'?WMV.OVERLAYS:WMV.EFFECTS;
  if(reg&&reg[type]){base.name=reg[type].label;const d=WMV.defaultsFor(kind,type);base.params=d;}
  if(kind==='element'){base.name=(WMV.ELEMENT_TYPES[type]||{}).label||'Element';}
  if(kind==='visualizer'||kind==='overlay')base.frame={x:0,y:0,w:1,h:1};
  Object.assign(base,over||{});
  if(over&&over.params) base.params={...(kind==='element'?{}:(reg&&reg[type]?WMV.defaultsFor(kind,type):{})),...over.params};
  return base;
}

/* ---------------- FFT analysis ---------------- */
function fftInPlace(re,im){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len;const wr=Math.cos(ang),wi=Math.sin(ang);
    for(let i=0;i<n;i+=len){let cwr=1,cwi=0;for(let j=0;j<len/2;j++){const ur=re[i+j],ui=im[i+j];const vr=re[i+j+len/2]*cwr-im[i+j+len/2]*cwi;const vi=re[i+j+len/2]*cwi+im[i+j+len/2]*cwr;re[i+j]=ur+vr;im[i+j]=ui+vi;re[i+j+len/2]=ur-vr;im[i+j+len/2]=ui-vi;const nwr=cwr*wr-cwi*wi;cwi=cwr*wi+cwi*wr;cwr=nwr;}}}
}
async function analyseTrack(track,onProgress){
  const buf=track.buffer; if(!buf)return null;
  const sr=buf.sampleRate, ch=buf.getChannelData(0);
  track.samples=ch;
  const hopSec=.05, N=2048, step=Math.round(sr*hopSec), nFrames=Math.max(1,Math.ceil(buf.duration/hopSec));
  const bass=new Float32Array(nFrames),mid=new Float32Array(nFrames),high=new Float32Array(nFrames),loud=new Float32Array(nFrames),hit=new Float32Array(nFrames),peaks=new Float32Array(nFrames);
  const bins=new Float32Array(nFrames*48);
  const re=new Float64Array(N),im=new Float64Array(N),win=new Float64Array(N);
  for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/(N-1));
  const freqBin=f=>(f/sr)*N;
  const bandAvg=(mags,f0,f1)=>{const a=Math.max(1,Math.floor(freqBin(f0))),b=Math.min(N/2-1,Math.max(a+1,Math.ceil(freqBin(f1))));let s=0;for(let i=a;i<b;i++)s+=mags[i];return s/(b-a);};
  let prevE=0,hitEnv=0;
  for(let fr=0;fr<nFrames;fr++){
    const center=Math.round(fr*hopSec*sr), start=center-N/2;
    re.fill(0);im.fill(0);
    let rms=0, mn=1,mx=-1;
    const s0=Math.max(0,start), s1=Math.min(ch.length,start+N);
    for(let i=s0;i<s1;i++){const v=ch[i];re[i-start]=v*win[i-start];rms+=v*v;if(v<mn)mn=v;if(v>mx)mx=v;}
    loud[fr]=Math.sqrt(rms/Math.max(1,(s1-s0)));
    peaks[fr]=Math.max(Math.abs(mn),Math.abs(mx));
    fftInPlace(re,im);
    const mag=new Float32Array(N/2);
    for(let i=0;i<N/2;i++)mag[i]=Math.sqrt(re[i]*re[i]+im[i]*im[i])/(N/2)*3.2;
    bass[fr]=bandAvg(mag,20,250); mid[fr]=bandAvg(mag,250,2000); high[fr]=bandAvg(mag,2000,12000);
    // 48 log bins 20Hz..16kHz
    for(let b=0;b<48;b++){
      const f0=20*Math.pow(800,b/48), f1=20*Math.pow(800,(b+1)/48);
      bins[fr*48+b]=clamp(bandAvg(mag,f0,Math.max(f1,f0+8)),0,1.2);
    }
    const e=bass[fr]*1.6+loud[fr]*2.2;
    const flux=Math.max(0,e-prevE); prevE=e;
    hitEnv=Math.max(hitEnv*.80, clamp(flux*2.4,0,1));
    hit[fr]=hitEnv;
    if(fr%240===0){onProgress&&onProgress(fr/nFrames);await new Promise(r=>setTimeout(r,0));}
  }
  // gentle smoothing for bands
  const smooth=a=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++){const x0=a[Math.max(0,i-1)],x1=a[i],x2=a[Math.min(a.length-1,i+1)];o[i]=(x0+x1*2+x2)/4;}return o;};
  let bS=smooth(bass),mS=smooth(mid),hS=smooth(high),lS=smooth(loud);
  /* Adaptive level normalisation. Raw FFT magnitudes depend entirely on the
     recording's mastering level (a quiet master left every band at ~0.05-0.2,
     so visualizers barely moved). Scale each band — and each of the 48 log
     bins — so its 95th percentile over the whole song lands near 0.95,
     whatever the source level. Silent songs stay silent: gains are derived
     from the song itself, with a floor so empty high bins are not blown up. */
  const percentile=(arr,q)=>{const a=[];for(let i=0;i<arr.length;i++)if(arr[i]>0)a.push(arr[i]);if(!a.length)return 0;a.sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(q*a.length))]||0;};
  const meanOf=a=>{let s=0;for(const v of a)s+=v;return a.length?s/a.length:0;};
  const stats={};
  const scaleBand=(arr,target,name)=>{const rawMean=meanOf(arr);const p=percentile(arr,.95);const gain=p>1e-9?target/p:1;for(let i=0;i<arr.length;i++)arr[i]=clamp(arr[i]*gain,0,1.25);stats[name]={rawMean:+rawMean.toFixed(4),p95:+p.toFixed(4),gain:+gain.toFixed(2)};return arr;};
  bS=scaleBand(bS,.95,'bass'); mS=scaleBand(mS,.9,'mid'); hS=scaleBand(hS,.9,'high'); lS=scaleBand(lS,.88,'loud');
  // peaks (for waveform/loudest-range) normalised to their p99
  const peakP99=percentile(peaks,.99)||1e-9; const peakGain=Math.min(6,.95/peakP99);
  const peaksN=new Float32Array(peaks.length); for(let i=0;i<peaks.length;i++)peaksN[i]=clamp(peaks[i]*peakGain,0,1);
  stats.peaks={p99:+peakP99.toFixed(4),gain:+peakGain.toFixed(2)};
  // 48 log bins, per-bin gain with a global floor
  const binSample=[]; for(let fr2=0;fr2<nFrames;fr2+=7)for(let b2=0;b2<48;b2++)binSample.push(bins[fr2*48+b2]);
  const globalP=percentile(binSample,.95)||1e-9;
  const binGains=[];
  for(let b2=0;b2<48;b2++){
    const col=[]; for(let fr2=0;fr2<nFrames;fr2+=3)col.push(bins[fr2*48+b2]);
    const denom=Math.max(percentile(col,.95),globalP*.45,1e-9);
    binGains.push(.95/denom);
  }
  for(let fr2=0;fr2<nFrames;fr2++)for(let b2=0;b2<48;b2++)bins[fr2*48+b2]=clamp(bins[fr2*48+b2]*binGains[b2],0,1.25);
  stats.binGainMin=+Math.min(...binGains).toFixed(2); stats.binGainMax=+Math.max(...binGains).toFixed(2);
  // fade the first/last few frames so padded-window edge transients (e.g. a kick
  // exactly at t=0) do not pin every visualizer at maximum on frame one
  {for(let i=0;i<Math.min(3,nFrames);i++){const g=.35+.65*(i/2); bS[i]*=g;mS[i]*=g;hS[i]*=g;lS[i]*=g; for(let b2=0;b2<48;b2++)bins[i*48+b2]*=g;}
   for(let i=Math.max(0,nFrames-3);i<nFrames;i++){const g=.35+.65*((nFrames-1-i)/2); bS[i]*=g;mS[i]*=g;hS[i]*=g;lS[i]*=g; for(let b2=0;b2<48;b2++)bins[i*48+b2]*=g;}}
  // hit envelope recomputed from the normalised bands (flux of bass+loud)
  {let prev=0,env=0;for(let i=0;i<nFrames;i++){const e=bS[i]*1.15+lS[i]*.7;const flux=Math.max(0,e-prev);prev=e;env=Math.max(env*.80,clamp(flux*2.8,0,1));hit[i]=env;}}
  // dedicated per-band transient envelopes so reactions can follow kick / snare / hi-hat separately
  const fluxEnv=(src,scale)=>{const o=new Float32Array(src.length);let prev=0,env=0;for(let i=0;i<src.length;i++){const flux=Math.max(0,src[i]-prev);prev=src[i];env=Math.max(env*.78,clamp(flux*scale,0,1));o[i]=env;}return o;};
  const kickEnv=fluxEnv(bS,3.2), snareEnv=fluxEnv(mS,3.2), hatEnv=fluxEnv(hS,3.2);
  const out={hop:hopSec,bass:bS,mid:mS,high:hS,loud:lS,hit,kickEnv,snareEnv,hatEnv,bins,peaks:peaksN,dur:buf.duration,n:nFrames,stats,scopeGain:peakGain};
  // wave240 for waveform visualizer
  const w240=new Float32Array(240);
  for(let i=0;i<240;i++){const a=Math.floor(i/240*nFrames),b=Math.max(a+1,Math.floor((i+1)/240*nFrames));let m=0;for(let j=a;j<b;j++)m=Math.max(m,peaksN[j]);w240[i]=m;}
  track.wave240=w240; track.analysis=out;
  return out;
}
function estimateBpm(track){
  if(!track.analysis)return null; const hit=track.analysis.hit,hop=track.analysis.hop;
  const peaks=[]; for(let i=2;i<hit.length-2;i++)if(hit[i]>.55&&hit[i]>=hit[i-1]&&hit[i]>=hit[i+1]){if(!peaks.length||i-peaks[peaks.length-1]>3)peaks.push(i);}
  if(peaks.length<8)return null;
  const iv=[]; for(let i=1;i<peaks.length;i++){const d=(peaks[i]-peaks[i-1])*hop; if(d>.18&&d<1.2)iv.push(d);}
  if(iv.length<4)return null; iv.sort((a,b)=>a-b);
  const med=iv[Math.floor(iv.length/2)]; let bpm=60/med; while(bpm<70)bpm*=2; while(bpm>180)bpm/=2;
  return Math.round(bpm);
}
function getTrackFrame(track,t){
  if(!track||!track.analysis){return null;}
  const an=track.analysis, idx=clamp(t/an.hop,0,an.n-1.001), i0=Math.floor(idx), fr=idx-i0;
  const at=(arr)=>lerp(arr[i0],arr[Math.min(an.n-1,i0+1)],fr);
  const bins=new Float32Array(48); const src=an.bins;
  for(let b=0;b<48;b++)bins[b]=lerp(src[i0*48+b],src[Math.min(an.n-1,i0+1)*48+b],fr);
  // scope: 384 samples around t
  let scope=null;
  if(track.samples){const sr=track.buffer.sampleRate;const c=Math.round(t*sr);const sg=an.scopeGain||1;scope=new Float32Array(384);for(let i=0;i<384;i++){const s=c-192+i;scope[i]=s>=0&&s<track.samples.length?clamp(track.samples[s]*sg,-1,1):0;}}
  const bpmV=S.bpm||124, ph=((t*bpmV/60)%1+1)%1, bn=Math.floor(t*bpmV/60);
  return {bass:at(an.bass),mid:at(an.mid),high:at(an.high),loud:at(an.loud)*1.15,hit:at(an.hit),kick:an.kickEnv?at(an.kickEnv):at(an.hit),snare:an.snareEnv?at(an.snareEnv):0,hat:an.hatEnv?at(an.hatEnv):0,beat:Math.exp(-ph*6)*(bn%4===0?1:.72),bpm:bpmV,bins,scope:scope||WMV.fakeScope(t),peaks:track.wave240||[],progress:an.dur?t/an.dur:0};
}
function baseFrameAt(t){
  const playing=audioClipsList().filter(c=>t>=c.start&&t<c.start+c.duration);
  if(playing.length){
    const score=c=>{const tr=tracks.find(x=>x.id===c.trackId);return tr&&(tr.role==='mix'||tr.role==='master')?0:1;};
    playing.sort((a,b)=>score(a)-score(b));
    const tr=tracks.find(x=>x.id===playing[0].trackId);
    const f=tr?frameForTrackAt(tr,t):null;
    if(f)return f;
  } else if(audioClipsList().length){
    // audio is placed on the timeline but nothing plays at this moment (a gap)
    const ff=WMV.fakeFrame(t,S.bpm); ff.peaks=fakePeaks(); ff.progress=clamp(t/Math.max(12,projectDuration()),0,1);
    return silentFrameLike(ff);
  }
  const mt=masterTrack(); const f=mt?getTrackFrame(mt,t):null;
  if(f)return f;
  const ff=WMV.fakeFrame(t,S.bpm); ff.peaks=fakePeaks(); ff.progress=clamp(t/Math.max(12,projectDuration()),0,1); return ff;
}
let _fakePeaks=null;
function fakePeaks(){if(_fakePeaks)return _fakePeaks;const a=new Float32Array(240);for(let i=0;i<240;i++)a[i]=.3+.45*Math.abs(Math.sin(i*.11))*(0.6+0.4*Math.sin(i*.017));_fakePeaks=a;return a;}
function frameForClip(clip,base){
  const react=clip.react||{}; let fr=base;
  if(react.source&&react.source!=='master'){const tr=tracks.find(t=>t.id===react.source);const tf=tr?frameForTrackAt(tr,S.time):null; if(tf)fr=tf; else if(tr)fr=silentFrameLike(fr);}
  if(react.feature&&react.feature!=='loudness'&&fr){
    const v=react.feature==='bass'?fr.bass:react.feature==='mids'?fr.mid:react.feature==='highs'?fr.high:react.feature==='hits'?fr.hit:fr.loud;
    fr={...fr,loud:v}; if(react.feature==='bass')fr={...fr,bass:v}; if(react.feature==='mids')fr={...fr,mid:v}; if(react.feature==='highs')fr={...fr,high:v}; if(react.feature==='hits')fr={...fr,hit:v,kick:v};
  }
  return fr;
}

/* ---------------- audio context / playback ---------------- */
function ensureCtx(){
  if(ctx)return ctx;
  const AC=window.AudioContext||window.webkitAudioContext;
  ctx=new AC();
  masterGain=ctx.createGain(); masterGain.gain.value=.9;
  analyser=ctx.createAnalyser(); analyser.fftSize=2048;
  masterGain.connect(analyser); analyser.connect(ctx.destination);
  exportDest=ctx.createMediaStreamDestination();
  masterGain.connect(exportDest); // export recording taps the master bus here
  return ctx;
}
function applyGains(){
  const anySolo=tracks.some(t=>t.solo);
  for(const t of tracks){if(t.gainNode){const audible=!t.muted&&(!anySolo||t.solo);t.gainNode.gain.setTargetAtTime(audible?1:0,ctx?ctx.currentTime:0,.03);}}
}
function stopSources(){for(const t of tracks)for(const s of t.srcs){try{s.onended=null;s.stop();}catch(e){} try{s.disconnect();}catch(e){}} tracks.forEach(t=>t.srcs=[]);}
function startPlayback(from){
  ensureCtx(); if(ctx.state==='suspended')ctx.resume();
  stopSources();
  playOffset=clamp(from||0,0,Math.max(0,songDuration()-.01)); playStartedAt=ctx.currentTime;
  const startAt=ctx.currentTime+.02;
  const schedule=(tr,delay,srcOffset,srcDur,rate,clip,into)=>{
    if(!tr.buffer||srcDur<=0)return;
    if(!tr.gainNode){tr.gainNode=ctx.createGain();tr.gainNode.connect(masterGain);}
    const src=ctx.createBufferSource(); src.buffer=tr.buffer; src.playbackRate.value=rate||1;
    if(clip&&(clip.fadeIn>0||clip.fadeOut>0)){
      // per-clip gain node carrying the fade-in/fade-out envelope
      const g=ctx.createGain(); src.connect(g); g.connect(tr.gainNode);
      const curve=x=>{let v=1;if(clip.fadeIn>0)v=Math.min(v,clamp(x/clip.fadeIn,0,1));if(clip.fadeOut>0)v=Math.min(v,clamp((clip.duration-x)/clip.fadeOut,0,1));return v;};
      const t0=startAt+delay, pts=[[0,curve(into||0)]];
      if(clip.fadeIn>0&&(into||0)<clip.fadeIn)pts.push([clip.fadeIn-into,curve(clip.fadeIn)]);
      if(clip.fadeOut>0){const fs=clip.duration-clip.fadeOut-(into||0);if(fs>0)pts.push([fs,curve(clip.duration-clip.fadeOut)]);pts.push([clip.duration-(into||0),0]);}
      pts.sort((a,b)=>a[0]-b[0]);
      g.gain.setValueAtTime(pts[0][1],t0);
      for(let i=1;i<pts.length;i++)if(pts[i][0]>pts[i-1][0])g.gain.linearRampToValueAtTime(pts[i][1],t0+pts[i][0]);
    } else src.connect(tr.gainNode);
    try{src.start(startAt+delay,clamp(srcOffset,0,Math.max(0,tr.buffer.duration-.01)),srcDur);}catch(e){}
    tr.srcs.push(src);
  };
  const clips=audioClipsList();
  if(clips.length){
    // each timeline audio clip plays its slice of its source at its position
    for(const c of clips){
      const tr=tracks.find(t=>t.id===c.trackId); if(!tr||!tr.buffer)continue;
      if(c.start+c.duration<=playOffset+.001)continue;
      const into=Math.max(0,playOffset-c.start);
      schedule(tr,Math.max(0,c.start-playOffset),(c.offset||0)+into*(c.speed||1),c.duration-into,c.speed||1,c,into);
    }
  } else if(!Array.isArray(S.doc.audioClips)){
    for(const t of tracks)if(t.buffer)schedule(t,0,playOffset%t.buffer.duration,t.buffer.duration);
  }
  applyGains(); S.playing=true; updatePlayBtn();
}
function currentPos(){
  if(!S.playing||!ctx)return S.time;
  return playOffset+(ctx.currentTime-playStartedAt);
}
function pausePlayback(){
  S.time=currentPos(); stopSources(); S.playing=false; updatePlayBtn(); drawPreview(); updatePlayhead(); updateTimeLabel();
}
function seek(t,restart){
  const d=songDuration()||projectDuration();
  S.time=clamp(t,0,Math.max(0,d-.001));
  if(S.playing&&restart!==false)startPlayback(S.time);
  drawPreview(); updateTimeLabel(); updatePlayhead(); // tick() only moves the playhead while playing; paused seeks must move it too
}
function togglePlay(){
  if(S.playing){pausePlayback();return;}
  if(S.time>=projectDuration()-.05)S.time=(S.range.in!=null?S.range.in:0);
  startPlayback(S.time);
}

/* ---------------- demo song + demo cover ---------------- */
function generateDemoCover(){
  if(demoCoverCanvas)return demoCoverCanvas;
  const c=document.createElement('canvas');c.width=c.height=720;const x=c.getContext('2d');
  const g=x.createLinearGradient(0,0,720,720);g.addColorStop(0,'#2b0a3d');g.addColorStop(.55,'#7e1d6b');g.addColorStop(1,'#0ea5e9');
  x.fillStyle=g;x.fillRect(0,0,720,720);
  const rg=x.createRadialGradient(360,330,40,360,330,300);rg.addColorStop(0,'rgba(255,255,255,.5)');rg.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=rg;x.fillRect(0,0,720,720);
  x.fillStyle='#0b0d12';x.beginPath();x.arc(360,340,150,0,7);x.fill();
  x.save();x.beginPath();x.arc(360,340,150,0,7);x.clip();
  const barsG=x.createLinearGradient(210,490,510,190);barsG.addColorStop(0,'#22d3ee');barsG.addColorStop(1,'#f0abfc');x.fillStyle=barsG;
  for(let i=0;i<28;i++){const h=30+120*Math.abs(Math.sin(i*.7))*(0.5+((i*13)%7)/10);x.fillRect(222+i*10,490-h,6,h);}
  x.restore();x.strokeStyle='rgba(255,255,255,.9)';x.lineWidth=3;x.beginPath();x.arc(360,340,150,0,7);x.stroke();
  x.fillStyle='#fff';x.textAlign='center';x.font='700 44px "Bebas Neue",sans-serif';x.fillText('NIGHT DRIVE',360,565);
  x.font='500 19px Inter,sans-serif';x.fillStyle='rgba(255,255,255,.8)';x.fillText('DEMO · 124 BPM',360,596);
  demoCoverCanvas=c; demoCoverImg=c; return c;
}
async function generateDemoBuffer(){
  const bpm=124, totalBeats=64, dur=totalBeats*60/bpm, sr=44100;
  const off=new OfflineAudioContext(2,Math.ceil(sr*dur),sr);
  const master=off.createGain();master.gain.value=.85;master.connect(off.destination);
  const beat=60/bpm;
  const noiseBuf=off.createBuffer(1,sr*.5,sr);{const d=noiseBuf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;}
  const chords=[[220,261.63,329.63],[174.61,220,261.63],[196,246.94,293.66],[164.81,196,246.94]];
  const roots=[110,87.31,98,82.41];
  const env=(g,t,a,peak,dec)=>{g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(peak,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+dec);};
  for(let bar=0;bar<16;bar++){
    const ci=bar%4, t0=bar*4*beat, chord=chords[ci], root=roots[ci];
    // pad
    chord.forEach(f=>{const o=off.createOscillator();o.type='triangle';o.frequency.value=f;const g=off.createGain();g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(.055,t0+.5);g.gain.setValueAtTime(.055,t0+4*beat-1.2);g.gain.linearRampToValueAtTime(0,t0+4*beat);o.connect(g);g.connect(master);o.start(t0);o.stop(t0+4*beat+.05);});
    // bass eighth notes
    for(let e=0;e<8;e++){const t=t0+e*beat/2;const o=off.createOscillator();o.type='sawtooth';o.frequency.value=(e%4===3?root*1.5:root);const fl=off.createBiquadFilter();fl.type='lowpass';fl.frequency.value=420;const g=off.createGain();env(g,t,.008,.20,.21);o.connect(fl);fl.connect(g);g.connect(master);o.start(t);o.stop(t+.3);}
    // arp 16ths
    for(let s=0;s<16;s++){const t=t0+s*beat/4;const f=chord[s%3]*2;const o=off.createOscillator();o.type='sine';o.frequency.value=f;const g=off.createGain();env(g,t,.005,.075,.14);o.connect(g);g.connect(master);o.start(t);o.stop(t+.2);}
  }
  for(let b=0;b<totalBeats;b++){
    const t=b*beat;
    // kick
    {const o=off.createOscillator();o.type='sine';o.frequency.setValueAtTime(150,t);o.frequency.exponentialRampToValueAtTime(44,t+.11);const g=off.createGain();env(g,t,.002,.95,.24);o.connect(g);g.connect(master);o.start(t);o.stop(t+.3);}
    // snare on 2 & 4
    if(b%4===1||b%4===3){
      const n=off.createBufferSource();n.buffer=noiseBuf;const bp=off.createBiquadFilter();bp.type='bandpass';bp.frequency.value=1800;bp.Q.value=.8;const g=off.createGain();env(g,t,.001,.4,.15);n.connect(bp);bp.connect(g);g.connect(master);n.start(t);n.stop(t+.2);
      const o=off.createOscillator();o.type='triangle';o.frequency.value=190;const g2=off.createGain();env(g2,t,.001,.25,.09);o.connect(g2);g2.connect(master);o.start(t);o.stop(t+.12);
    }
    // hats offbeat
    {const n=off.createBufferSource();n.buffer=noiseBuf;const hp=off.createBiquadFilter();hp.type='highpass';hp.frequency.value=7000;const g=off.createGain();env(g,t+beat/2,.001,.16,.05);n.connect(hp);hp.connect(g);g.connect(master);n.start(t+beat/2);n.stop(t+beat/2+.08);}
  }
  return off.startRendering();
}
function guessRole(name){
  const n=name.toLowerCase();
  if(/kick/.test(n))return 'kick'; if(/snare/.test(n))return 'snare'; if(/hat|hihat|hi-hat/.test(n))return 'hat';
  if(/drum/.test(n))return 'drums'; if(/bass/.test(n))return 'bass'; if(/vocal|vox|lead/.test(n))return 'vocals';
  if(/guitar/.test(n))return 'guitar'; if(/piano|keys/.test(n))return 'piano'; if(/synth/.test(n))return 'synth';
  return 'mix';
}
async function addAudioBlob(blob,name,role,opts){
  opts=opts||{};
  ensureCtx();
  const buf=await ctx.decodeAudioData(await blob.arrayBuffer());
  const track={id:opts.id||uid(),name:name||blob.name||'Audio',role:role||'mix',blob:blob instanceof Blob?blob:null,buffer:buf,demo:!!opts.demo,muted:false,solo:false,srcs:[],gainNode:null,analysis:null,samples:null,wave240:null};
  tracks.push(track);
  if(!S.doc.audioTracks.find(t=>t.id===track.id))S.doc.audioTracks.push({id:track.id,name:track.name,role:track.role,muted:false,solo:false,demo:track.demo,duration:buf.duration});
  showAnalysing(true,'Analysing '+track.name+'…');
  await analyseTrack(track,p=>{$('#analysingText').textContent='Analysing '+track.name+'… '+Math.round(p*100)+'%';});
  showAnalysing(false);
  ensureAudioClips();
  if(!audioClipsList().some(c=>c.trackId===track.id))S.doc.audioClips.push(makeAudioClip(track));
  const est=estimateBpm(track); if(est&&(track.role==='mix')){S.bpm=est;S.doc.demoBpm=est;toast('Tempo found in the song: '+est+' BPM');}
  return track;
}
function showAnalysing(on,text){const b=$('#analysingBox');b.hidden=!on;if(text)$('#analysingText').textContent=text;}

/* ---------------- image assets ---------------- */
function resolveImage(clip){
  const p=clip.params||{};
  if(clip.type==='video'&&p.videoId&&videos.has(p.videoId))return videos.get(p.videoId).el;
  if(p.imageId&&images.has(p.imageId))return svgRecoloredImg(clip)||images.get(p.imageId).img;
  // An orb shows cover art inside itself by default (your uploaded cover, else the demo cover)
  if(clip.kind==='visualizer'&&clip.type==='orb'&&!p.noImage){
    for(let i=userImages.length-1;i>=0;i--){const im=images.get(userImages[i]);if(im)return im.img;}
    return generateDemoCover();
  }
  if(p.needsImage){
    // last user-uploaded image, else demo cover
    for(let i=userImages.length-1;i>=0;i--){const im=images.get(userImages[i]);if(im)return im.img;}
    return generateDemoCover();
  }
  return null;
}
function addImageData(dataUrl,name){
  return new Promise((res,rej)=>{
    const img=new Image(); img.onload=()=>{const id=uid();images.set(id,{img,dataUrl,name:name||'Image'});userImages.push(id);res(id);}; img.onerror=rej; img.src=dataUrl;
  });
}
/* SVG colour editing: the SVG's fill/stroke colours are read in the background
   (cached per image) and listed in the inspector; changing one stores a
   remap on the clip (params.svgMap) and a recoloured copy of the SVG is
   generated + cached for rendering. */
const _svgRecolorCache=new Map();
function svgTextFromDataUrl(dataUrl){
  if(!dataUrl||!dataUrl.startsWith('data:image/svg+xml'))return null;
  try{
    const comma=dataUrl.indexOf(','), meta=dataUrl.slice(0,comma), body=dataUrl.slice(comma+1);
    return /;base64/i.test(meta)?decodeURIComponent(escape(atob(body))):decodeURIComponent(body);
  }catch(e){return null;}
}
function svgNormColor(tok){
  tok=String(tok||'').trim().toLowerCase();
  if(tok==='currentcolor')return 'currentColor';
  let m=tok.match(/^#([0-9a-f]{3,8})$/);
  if(m){let h=m[1]; if(h.length===3||h.length===4)h=h.slice(0,3).split('').map(c=>c+c).join(''); else h=h.slice(0,6); return '#'+h;}
  m=tok.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if(m)return '#'+[m[1],m[2],m[3]].map(v=>(+v).toString(16).padStart(2,'0')).join('');
  return null;
}
function svgColorsOf(clip){
  const p=clip.params||{};
  if(!p.imageId||!images.has(p.imageId))return [];
  const key='cols:'+p.imageId;
  const hit=_svgRecolorCache.get(key);
  if(hit&&hit.colors)return hit.colors;
  const txt=svgTextFromDataUrl(images.get(p.imageId).dataUrl);
  const found=new Set();
  if(txt){
    const re=/(?:fill|stroke|stop-color)\s*=\s*["']([^"']+)["']|(?:fill|stroke|stop-color)\s*:\s*([^;}"']+)/gi;
    let m;
    while((m=re.exec(txt))){const n=svgNormColor((m[1]||m[2]||'').trim()); if(n&&n!=='currentColor')found.add(n);}
    const styleBlocks=txt.match(/<style[^>]*>([\s\S]*?)<\/style>/gi)||[];
    const re2=/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;
    for(const sb of styleBlocks){let m2; while((m2=re2.exec(sb))){const n=svgNormColor(m2[0]); if(n)found.add(n);}}
    if(/currentColor/.test(txt))found.add('currentColor');
  }
  const colors=[...found];
  _svgRecolorCache.set(key,{colors});
  return colors;
}
function svgRecoloredImg(clip){
  const p=clip.params||{};
  const rec=p.imageId?images.get(p.imageId):null;
  if(!rec)return null;
  const map=p.svgMap||{};
  const entries=Object.entries(map).filter(([k,v])=>v&&String(k).toLowerCase()!==String(v).toLowerCase());
  if(!entries.length)return rec.img;
  const key='img:'+p.imageId+':'+JSON.stringify(map);
  const hit=_svgRecolorCache.get(key);
  if(hit)return hit.img;
  const txt=svgTextFromDataUrl(rec.dataUrl);
  if(!txt)return rec.img;
  let out=txt;
  for(const [oldC,newC] of entries){
    if(oldC==='currentColor'){out=out.replace(/currentColor/gi,newC);continue;}
    const norm=svgNormColor(oldC)||String(oldC).toLowerCase();
    const hex=norm.slice(1);
    out=out.replace(new RegExp('#'+hex+'\\b','gi'),newC);
    if(hex[0]===hex[1]&&hex[2]===hex[3]&&hex[4]===hex[5])out=out.replace(new RegExp('#'+hex[0]+hex[2]+hex[4]+'\\b','gi'),newC);
    const r=parseInt(hex.slice(0,2),16),g=parseInt(hex.slice(2,4),16),b=parseInt(hex.slice(4,6),16);
    out=out.replace(new RegExp('rgba?\\(\\s*'+r+'\\s*,\\s*'+g+'\\s*,\\s*'+b+'[^)]*\\)','gi'),newC);
  }
  const entry={img:rec.img};
  _svgRecolorCache.set(key,entry);
  try{
    const img=new Image();
    img.onload=()=>{entry.img=img;drawPreview();};
    img.src=URL.createObjectURL(new Blob([out],{type:'image/svg+xml;charset=utf-8'}));
  }catch(e){}
  return entry.img;
}

/* ---------------- preview rendering ---------------- */
const previewCanvas=$('#previewCanvas'), pctx=previewCanvas.getContext('2d');
function previewApi(){return {image:resolveImage, frameFor:(clip,base)=>frameForClip(clip,base), cues:S.doc.lyricsCues};}
function drawPreview(){
  const W=previewCanvas.width,H=previewCanvas.height; if(!W||!H)return;
  const frame=baseFrameAt(S.time);
  WMV.drawScene(pctx,W,H,S.doc,frame,S.time,previewApi());
  drawMotionPaths(W,H);
  drawSelectionOverlay(W,H);
}
/* ---- direct canvas manipulation: click to select, drag to move,
        corner handles resize, top handle rotates (preview only, never exported) ---- */
function clipFrameOf(clip){return clip.frame||{x:0,y:0,w:1,h:1};}
function clipActiveAt(clip,t){return clip.visible!==false&&t>=clip.start&&t<clip.start+clip.duration;}
function canvasBoxPx(clip,rectW,rectH){const f=clipFrameOf(clip);return {x:f.x*rectW,y:f.y*rectH,w:f.w*rectW,h:f.h*rectH,cx:(f.x+f.w/2)*rectW,cy:(f.y+f.h/2)*rectH};}
/* Union box of the effective group (when a group is selected and we are not
   in single-member edit mode): the transform frame sits around the WHOLE
   group object, not around just the primary member. */
function groupBoxPx(rectW,rectH){
  const ids=effectiveGroupIds();
  if(!ids||ids.length<2)return null;
  let x=Infinity,y=Infinity,x2=-Infinity,y2=-Infinity,found=false;
  for(const id of ids){
    const c=S.doc.clips.find(cc=>cc.id===id);
    if(!c||!clipActiveAt(c,S.time))continue;
    const b=canvasBoxPx(c,rectW,rectH);
    x=Math.min(x,b.x);y=Math.min(y,b.y);x2=Math.max(x2,b.x+b.w);y2=Math.max(y2,b.y+b.h);found=true;
  }
  return found?{x,y,w:x2-x,h:y2-y,cx:(x+x2)/2,cy:(y+y2)/2}:null;
}
function handleAtBox(box,pt){
  if(!box)return null;
  if(Math.hypot(pt.px-box.cx,pt.py-(box.y-24))<13)return 'rotate';
  const corners={tl:[box.x,box.y],tr:[box.x+box.w,box.y],br:[box.x+box.w,box.y+box.h],bl:[box.x,box.y+box.h]};
  for(const k in corners){if(Math.hypot(pt.px-corners[k][0],pt.py-corners[k][1])<12)return 'resize-'+k;}
  const edges={t:[box.cx,box.y],r:[box.x+box.w,box.cy],b:[box.cx,box.y+box.h],l:[box.x,box.cy]};
  for(const k in edges){if(Math.hypot(pt.px-edges[k][0],pt.py-edges[k][1])<12)return 'resize-'+k;}
  return null;
}
/* Motion-path preview (preview only, never exported): the selected clip's
   centre trajectory rendered in the stage overlay — visible and grabbable
   even OUTSIDE the canvas bounds. Cyan dashed = where it comes from
   (entrance), pink dashed = where it goes to (exit); the round handles
   (start / arc control / exit end) are dragged by hand on the stage. */
function findMotByPathKey(clip,key){
  if(!clip||!key)return null;
  if(key==='prim-in')return clip.motionIn||null;
  if(key==='prim-out')return clip.motionOut||null;
  if(key.startsWith('grp:')){
    const g=(S.doc.groups||[]).find(x=>x.id===clip.groupId);
    return g?((g.extraMotions||[]).find(x=>x.id===key.slice(4))||null):null;
  }
  return (clip.extraMotions||[]).find(x=>x.id===key)||null;
}
function drawMotionPaths(W,H){
  const ov=document.querySelector('#pathOverlay');
  if(!ov)return;
  const clear=()=>{if(ov.innerHTML)ov.innerHTML='';S._pathHandles=[];};
  if(S.exporting||!WMV.motionPathPoints){clear();return;}
  const clip=selClip(); if(!clip||clip.kind==='effect'||!clipActiveAt(clip,S.time)){clear();return;}
  const paths=WMV.motionPathPoints(clip,W,H,{groups:S.doc.groups||[]});
  const entries=(paths&&paths.entries)||[];
  if(!entries.length){clear();return;}
  const wrap=document.querySelector('#previewWrap').getBoundingClientRect();
  const cr=previewCanvas.getBoundingClientRect();
  if(!wrap.width||!cr.width){clear();return;}
  const ox=cr.left-wrap.left, oy=cr.top-wrap.top;
  const X=px=>ox+px/W*cr.width, Y=py=>oy+py/H*cr.height;
  const line=(pts,color)=>pts?`<polyline points="${pts.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-dasharray="6 5"/>`:'';
  const handle=(pt,color,kind,label)=>pt?`<div class="path-handle" data-pathhandle="${kind}" title="${label}" style="left:${X(pt[0])}px;top:${Y(pt[1])}px;background:${color}"></div>`:'';
  let svg='',handles='';
  S._pathHandles=[];
  for(const en of entries){
    const isIn=en.slot==='in';
    const color=isIn?'#22d3ee':'#f472b6';
    svg+=line(en.pts,color);
    const endPt=isIn?en.pts[0]:en.pts[en.pts.length-1];
    const kind0=en.key+'|'+(isIn?'start':'end');
    handles+=handle(endPt,color,kind0,isIn?'Entrance start — drag to reposition':'Exit end — drag to reposition');
    if(endPt)S._pathHandles.push({clipId:clip.id,kind:kind0,x:endPt[0],y:endPt[1]});
    if(en.ctrl){
      const kind1=en.key+'|ctrl';
      handles+=handle(en.ctrl,'#a78bfa',kind1,'Curve control point — drag to reshape');
      S._pathHandles.push({clipId:clip.id,kind:kind1,x:en.ctrl[0],y:en.ctrl[1]});
    }
  }
  ov.innerHTML=`<svg width="100%" height="100%" viewBox="0 0 ${wrap.width} ${wrap.height}" preserveAspectRatio="none" style="position:absolute;inset:0;overflow:visible">${svg}</svg>`+handles;
}
function drawSelectionOverlay(W,H){
  const clip=selClip(); if(!clip||clip.kind==='effect')return;
  if(!clipActiveAt(clip,S.time))return;
  const b=canvasBoxPx(clip,W,H);
  const s=clamp(W/900,.7,1.6), hs=Math.max(9,11*s);
  pctx.save();
  if(S.guides&&S.guides.length){
    pctx.strokeStyle='#f472b6'; pctx.lineWidth=Math.max(1.2,1.6*s); pctx.setLineDash([]);
    for(const g of S.guides){
      pctx.beginPath();
      if(g.axis==='x'){pctx.moveTo(g.pos*W,0);pctx.lineTo(g.pos*W,H);}
      else{pctx.moveTo(0,g.pos*H);pctx.lineTo(W,g.pos*H);}
      pctx.stroke();
    }
  }
  // Group selected: ONE transform frame around the whole group bbox (with
  // handles), member boxes dashed inside it.
  const gb=groupBoxPx(W,H);
  if(gb&&!S.editSingle){
    for(const gid of effectiveGroupIds()){
      if(gid===clip.id)continue;
      const mc=S.doc.clips.find(c=>c.id===gid);
      if(!mc||!clipActiveAt(mc,S.time))continue;
      const mb=canvasBoxPx(mc,W,H);
      pctx.save();pctx.strokeStyle='rgba(56,189,248,.45)';pctx.lineWidth=Math.max(1,1.4*s);pctx.setLineDash([5,4]);
      pctx.strokeRect(mb.x,mb.y,mb.w,mb.h);pctx.restore();
    }
    pctx.save();
    pctx.strokeStyle='#38bdf8';pctx.lineWidth=Math.max(1.5,2*s);pctx.setLineDash(clip.locked?[6,4]:[]);
    pctx.strokeRect(gb.x,gb.y,gb.w,gb.h);
    if(!clip.locked){
      const rhx=gb.cx, rhy=gb.y-24*s;
      pctx.strokeStyle='rgba(56,189,248,.85)';pctx.lineWidth=Math.max(1.2,1.6*s);pctx.setLineDash([]);
      pctx.beginPath();pctx.moveTo(gb.cx,gb.y);pctx.lineTo(rhx,rhy);pctx.stroke();
      pctx.fillStyle='#fff';pctx.beginPath();pctx.arc(rhx,rhy,hs*.62,0,7);pctx.fill();
      pctx.strokeStyle='#0284c7';pctx.stroke();
      pctx.fillStyle='#fff';pctx.beginPath();pctx.arc(rhx,rhy,hs*.22,0,7);pctx.fill();
      for(const [hx,hy] of [[gb.x,gb.y],[gb.x+gb.w,gb.y],[gb.x+gb.w,gb.y+gb.h],[gb.x,gb.y+gb.h]]){
        pctx.fillStyle='#fff';pctx.fillRect(hx-hs/2,hy-hs/2,hs,hs);
        pctx.strokeStyle='#0284c7';pctx.lineWidth=Math.max(1.2,1.6*s);pctx.strokeRect(hx-hs/2,hy-hs/2,hs,hs);
      }
      for(const [hx,hy] of [[gb.cx,gb.y],[gb.x+gb.w,gb.cy],[gb.cx,gb.y+gb.h],[gb.x,gb.cy]]){
        pctx.fillStyle='#fff';pctx.beginPath();pctx.arc(hx,hy,hs*.45,0,7);pctx.fill();
        pctx.strokeStyle='#0284c7';pctx.stroke();
      }
    }
    pctx.restore();
    return;
  }
  pctx.translate(b.cx,b.cy); pctx.rotate((clip.rotation||0)*Math.PI/180); pctx.translate(-b.cx,-b.cy);
  pctx.strokeStyle='#38bdf8'; pctx.lineWidth=Math.max(1.5,2*s);
  pctx.strokeRect(b.x,b.y,b.w,b.h);
  // other group members: dashed boxes (they move/scale together with this one)
  for(const gid of effectiveGroupIds()){
    if(gid===clip.id)continue;
    const mc=S.doc.clips.find(c=>c.id===gid);
    if(!mc||!clipActiveAt(mc,S.time))continue;
    const mb=canvasBoxPx(mc,W,H);
    pctx.save();pctx.strokeStyle='rgba(56,189,248,.5)';pctx.lineWidth=Math.max(1,1.4*s);pctx.setLineDash([5,4]);
    pctx.translate(mb.cx,mb.cy);pctx.rotate((mc.rotation||0)*Math.PI/180);pctx.translate(-mb.cx,-mb.cy);
    pctx.strokeRect(mb.x,mb.y,mb.w,mb.h);pctx.restore();
  }
  if(clip.locked){pctx.setLineDash([6,4]);pctx.strokeRect(b.x,b.y,b.w,b.h);pctx.restore();return;} // locked: border only, no handles
  // rotate handle
  const rhx=b.cx, rhy=b.y-24*s;
  pctx.strokeStyle='rgba(56,189,248,.85)'; pctx.lineWidth=Math.max(1.2,1.6*s);
  pctx.beginPath(); pctx.moveTo(b.cx,b.y); pctx.lineTo(rhx,rhy); pctx.stroke();
  pctx.fillStyle='#fff'; pctx.beginPath(); pctx.arc(rhx,rhy,hs*.62,0,7); pctx.fill();
  pctx.strokeStyle='#0284c7'; pctx.stroke();
  pctx.fillStyle='#0284c7'; pctx.beginPath(); pctx.arc(rhx,rhy,hs*.22,0,7); pctx.fill();
  // corner handles
  for(const [hx,hy] of [[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]]){
    pctx.fillStyle='#fff'; pctx.fillRect(hx-hs/2,hy-hs/2,hs,hs);
    pctx.strokeStyle='#0284c7'; pctx.lineWidth=Math.max(1.2,1.6*s); pctx.strokeRect(hx-hs/2,hy-hs/2,hs,hs);
  }
  // edge-midpoint handles (resize from the sides too, not only the corners)
  for(const [hx,hy] of [[b.cx,b.y],[b.x+b.w,b.cy],[b.cx,b.y+b.h],[b.x,b.cy]]){
    pctx.fillStyle='#fff'; pctx.beginPath(); pctx.arc(hx,hy,hs*.45,0,7); pctx.fill();
    pctx.strokeStyle='#0284c7'; pctx.lineWidth=Math.max(1.2,1.6*s); pctx.stroke();
  }
  pctx.restore();
}
function canvasPoint(e){
  const r=previewCanvas.getBoundingClientRect();
  return {px:e.clientX-r.left,py:e.clientY-r.top,fx:(e.clientX-r.left)/r.width,fy:(e.clientY-r.top)/r.height,w:r.width,h:r.height};
}
function toLocal(clip,pt){
  const b=canvasBoxPx(clip,pt.w,pt.h); const rot=(clip.rotation||0)*Math.PI/180;
  const dx=pt.px-b.cx, dy=pt.py-b.cy, c=Math.cos(-rot), s=Math.sin(-rot);
  return {lx:b.cx+dx*c-dy*s, ly:b.cy+dx*s+dy*c, box:b};
}
function handleAt(clip,pt){
  if(!clip)return null;
  const {lx,ly,box}=toLocal(clip,pt);
  const rhx=box.cx, rhy=box.y-24;
  if(Math.hypot(lx-rhx,ly-rhy)<13)return 'rotate';
  const corners={tl:[box.x,box.y],tr:[box.x+box.w,box.y],br:[box.x+box.w,box.y+box.h],bl:[box.x,box.y+box.h]};
  for(const k in corners){if(Math.hypot(lx-corners[k][0],ly-corners[k][1])<12)return 'resize-'+k;}
  const edges={t:[box.cx,box.y],r:[box.x+box.w,box.cy],b:[box.cx,box.y+box.h],l:[box.x,box.cy]};
  for(const k in edges){if(Math.hypot(lx-edges[k][0],ly-edges[k][1])<12)return 'resize-'+k;}
  return null;
}
function hitClipAt(pt){
  const actives=S.doc.clips.filter(c=>c.kind!=='effect'&&clipActiveAt(c,S.time)).sort((a,b)=>(b.z||0)-(a.z||0));
  const inside=c=>{const {lx,ly,box}=toLocal(c,pt);return lx>=box.x&&lx<=box.x+box.w&&ly>=box.y&&ly<=box.y+box.h;};
  // elements/lyrics first (they sit on top visually), then visualizers/overlays
  return actives.find(c=>(c.kind==='element'||c.kind==='lyrics')&&inside(c))||actives.find(c=>inside(c))||null;
}
function snapFrac(v){return S.snap?Math.round(v*200)/200:v;}
function insideClip(clip,pt){
  if(!clip)return false;
  const {lx,ly,box}=toLocal(clip,pt);
  return lx>=box.x&&lx<=box.x+box.w&&ly>=box.y&&ly<=box.y+box.h;
}
/* Panel splitters: drag the borders to resize the left panel, the inspector
   (right) and the timeline (bottom); sizes persist, double-click resets. */
function syncCvAspectBtns(){document.querySelectorAll('[data-cvaspect]').forEach(b=>b.classList.toggle('on',b.dataset.cvaspect===S.doc.aspect));}
function bindPanelSplitters(){
  const root=document.documentElement;
  try{
    const pw=parseInt(localStorage.getItem('pulseviz-panel-w'),10);
    if(pw>=200&&pw<=560)root.style.setProperty('--panel-w',pw+'px');
    const iw=parseInt(localStorage.getItem('pulseviz-insp-w'),10);
    if(iw>=200&&iw<=560)root.style.setProperty('--insp-w',iw+'px');
    const th=parseInt(localStorage.getItem('pulseviz-tl-h'),10);
    if(th>=140&&th<=520)root.style.setProperty('--tl-h',th+'px');
  }catch(e){}
  let fitRaf=null;
  const scheduleFit=()=>{if(fitRaf)return;fitRaf=requestAnimationFrame(()=>{fitRaf=null;fitPreview();drawPreview();});};
  const wire=(el,setup)=>{
    if(!el)return;
    el.addEventListener('pointerdown',e=>{
      e.preventDefault();
      const start={x:e.clientX,y:e.clientY};
      const move=setup(start);
      el.classList.add('dragging');
      try{el.setPointerCapture(e.pointerId);}catch(_){}
      const mv=ev2=>{move(ev2);scheduleFit();};
      const up=()=>{
        el.classList.remove('dragging');
        el.removeEventListener('pointermove',mv);
        el.removeEventListener('pointerup',up);
        fitPreview();drawPreview();
      };
      el.addEventListener('pointermove',mv);
      el.addEventListener('pointerup',up);
    });
  };
  wire(document.querySelector('#splitL'),start=>{
    const w0=document.querySelector('#panel').getBoundingClientRect().width;
    return e=>{const w=clamp(Math.round(w0+(e.clientX-start.x)),200,560);root.style.setProperty('--panel-w',w+'px');try{localStorage.setItem('pulseviz-panel-w',String(w));}catch(_){}};
  });
  wire(document.querySelector('#splitV'),start=>{
    const w0=document.querySelector('#inspector').getBoundingClientRect().width;
    return e=>{const w=clamp(Math.round(w0-(e.clientX-start.x)),200,560);root.style.setProperty('--insp-w',w+'px');try{localStorage.setItem('pulseviz-insp-w',String(w));}catch(_){}};
  });
  wire(document.querySelector('#splitH'),start=>{
    const h0=document.querySelector('#timeline').getBoundingClientRect().height;
    return e=>{const h=clamp(Math.round(h0-(e.clientY-start.y)),140,520);root.style.setProperty('--tl-h',h+'px');try{localStorage.setItem('pulseviz-tl-h',String(h));}catch(_){}};
  });
  const dbl=(sel,prop,val,key)=>{
    const el=document.querySelector(sel); if(!el)return;
    el.addEventListener('dblclick',()=>{root.style.setProperty(prop,val+'px');try{localStorage.setItem(key,String(val));}catch(_){}fitPreview();drawPreview();});
  };
  dbl('#splitL','--panel-w',302,'pulseviz-panel-w');
  dbl('#splitV','--insp-w',284,'pulseviz-insp-w');
  dbl('#splitH','--tl-h',212,'pulseviz-tl-h');
}
function bindCanvasManipulation(){
  let drag=null;
  // Motion-path handles live in the stage overlay (visible/grabbable even
  // outside the canvas bounds); dragging them redefines the spline by hand.
  const pathOv=document.querySelector('#pathOverlay');
  if(pathOv){
    pathOv.addEventListener('pointerdown',e=>{
      const hd=e.target.closest&&e.target.closest('[data-pathhandle]');
      if(!hd)return;
      const clip=selClip(); if(!clip||clip.kind==='effect')return;
      if(clip.locked)return;
      e.preventDefault();
      e.stopPropagation(); // don't let the stage click-through deselect the clip
      S.pathDrag={kind:hd.dataset.pathhandle,clipId:clip.id,moved:false};
      try{pathOv.setPointerCapture(e.pointerId);}catch(_){}
    });
    window.addEventListener('pointermove',e=>{
      const pd=S.pathDrag; if(!pd)return;
      const clip=S.doc.clips.find(c=>c.id===pd.clipId); if(!clip){S.pathDrag=null;return;}
      const cr=previewCanvas.getBoundingClientRect();
      const b=canvasBoxPx(clip,previewCanvas.width,previewCanvas.height);
      const ccx=cr.left+b.cx/previewCanvas.width*cr.width, ccy=cr.top+b.cy/previewCanvas.height*cr.height;
      const ox=(e.clientX-ccx)/cr.width, oy=(e.clientY-ccy)/cr.height;
      const sync=(mm)=>{const len=Math.hypot(ox,oy);mm.dist=clamp(len,0,1.5);mm.dir=['right','bottom-right','bottom','bottom-left','left','top-left','top','top-right'][Math.round(((Math.atan2(oy,ox)*180/Math.PI)+360)%360/45)%8];};
      const [mkey,part]=pd.kind.split('|');
      const mm=findMotByPathKey(clip,mkey);
      if(mm){
        if(part==='start'){mm.startDx=ox;mm.startDy=oy;sync(mm);}
        else if(part==='end'){mm.endDx=ox;mm.endDy=oy;sync(mm);}
        else if(part==='ctrl'){mm.ctrlDx=ox;mm.ctrlDy=oy;}
      }
      pd.moved=true;
      drawPreview();
    });
    window.addEventListener('pointerup',()=>{
      const pd=S.pathDrag; if(!pd)return; S.pathDrag=null;
      if(pd.moved)changed('Motion path edited');
    });
  }
  function collectSnapLines(excludeId){
    const linesX=[0,.5,1], linesY=[0,.5,1];
    for(const c of S.doc.clips){
      if(c.id===excludeId||c.kind==='effect'||!clipActiveAt(c,S.time))continue;
      const f=clipFrameOf(c);
      linesX.push(f.x,f.x+f.w/2,f.x+f.w); linesY.push(f.y,f.y+f.h/2,f.y+f.h);
    }
    return {linesX,linesY};
  }
  function nearestSnap(v,lines,th){let best=null,bd=th;for(const L of lines){const d=Math.abs(L-v);if(d<bd){bd=d;best=L;}}return best;}
  /* Magnetic snap with hysteresis: once an anchor/edge locks onto a guide line
     (canvas walls 0/1, centre .5, other layers' edges) it STICKS there while
     the pointer keeps moving, and only releases once the raw position is
     ~26px past the line — so walls feel sticky instead of being skipped over
     by a fast drag. Capture threshold is 14px. */
  function snapAxis(raw,size,lines,dim,prev){
    const th=14/dim, rel=26/dim;
    if(prev){const v=raw+prev.off;if(Math.abs(v-prev.line)<=rel)return{delta:prev.line-v,snap:prev};}
    for(const off of [size/2,0,size]){const v=raw+off,L=nearestSnap(v,lines,th);if(L!=null)return{delta:L-v,snap:{off,line:L}};}
    return{delta:0,snap:null};
  }
  function snapEdgeVal(v,lines,dim,prev){
    const th=14/dim, rel=26/dim;
    if(prev&&Math.abs(v-prev.line)<=rel)return{delta:prev.line-v,snap:prev};
    const L=nearestSnap(v,lines,th);
    return L!=null?{delta:L-v,snap:{line:L}}:{delta:0,snap:null};
  }
  previewCanvas.addEventListener('pointerdown',e=>{
    const pt=canvasPoint(e);
    // Selection is made in the Layers panel (or timeline), never by clicking
    // the canvas: otherwise clicking a transparent area of a layer constantly
    // re-selects whatever full-frame visualizer sits behind it. The canvas
    // only transforms the layer that is already selected.
    let sel=selClip();
    // Canvas-selection mode (topbar toggle, like Snap): clicking a layer on
    // the canvas selects the topmost object there, then the drag handling
    // below moves/resizes it right away.
    if(S.canvasSelect){
      const hit=[...S.doc.clips].filter(c=>c.kind!=='effect'&&c.visible!==false&&clipActiveAt(c,S.time)&&insideClip(c,pt)).sort((a,b)=>(b.z||0)-(a.z||0))[0];
      if(hit){
        if(!sel||sel.id!==hit.id){selectClip(hit.id);sel=hit;}
        // Clicking a group member on the canvas edits THAT member only
        // (single-layer inspector + banner); group dragging stays available
        // when the group is selected from the Layers panel/timeline.
        if(hit.groupId&&S.editSingle!==hit.id){S.editSingle=hit.id;renderInspector();}
      }
    }
    if(!sel||sel.kind==='effect'||!clipActiveAt(sel,S.time))return;
    if(sel.locked){previewCanvas.style.cursor='not-allowed';return;} // locked: canvas drag/resize/rotate disabled (Layout transforms still work)
    let mode=null, clip=sel;
    // motion-path handles first: dragging the start/control/end point on the
    // canvas redefines the spline by hand (offsets stored as canvas fractions)
    const ph=(S._pathHandles||[]).find(h2=>h2.clipId===sel.id&&Math.hypot(pt.px-h2.x,pt.py-h2.y)<=14*clamp(pt.w/900,.7,1.6));
    if(ph){
      const b=canvasBoxPx(sel,pt.w,pt.h);
      drag={clip:sel,mode:'path:'+ph.kind,startPt:pt,center:{x:b.cx,y:b.cy},moved:false};
      previewCanvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    const gb=groupBoxPx(pt.w,pt.h);
    const h=gb?handleAtBox(gb,pt):handleAt(sel,pt);
    if(h){mode=h;}
    else if(insideClip(sel,pt)||(gb&&pt.px>=gb.x&&pt.px<=gb.x+gb.w&&pt.py>=gb.y&&pt.py<=gb.y+gb.h)){mode='move';}
    else{return;} // click on other/transparent objects: selection unchanged, no drag
    if(!clip.frame)clip.frame={x:0,y:0,w:1,h:1};
    const b=canvasBoxPx(clip,pt.w,pt.h);
    S.guides=[];
    const grpIds=effectiveGroupIds();
    const grpMembers=grpIds.length>1?grpIds.filter(id=>id!==sel.id).map(id=>S.doc.clips.find(cc=>cc.id===id)).filter(cc=>cc&&cc.kind!=='effect'&&!cc.locked).map(cc=>({c:cc,frame:{...clipFrameOf(cc)},rotation:cc.rotation||0})):[];
    const centerPx=gb?{x:gb.cx,y:gb.cy}:{x:b.cx,y:b.cy};
    drag={clip,mode,startPt:pt,orig:{...clip.frame},origRot:clip.rotation||0,center:centerPx,grp:grpMembers,
      grpBox:gb?{x:gb.x/pt.w,y:gb.y/pt.h,w:gb.w/pt.w,h:gb.h/pt.h}:null,
      grpCenterPx:gb?{x:gb.cx,y:gb.cy}:null,
      allOrig:gb?grpIds.map(id=>S.doc.clips.find(cc=>cc.id===id)).filter(cc=>cc&&cc.kind!=='effect'&&!cc.locked).map(cc=>({c:cc,frame:{...clipFrameOf(cc)},rotation:cc.rotation||0})):null,
      origRatioPx:b.w/Math.max(1,b.h), startAngle:Math.atan2(pt.py-centerPx.y,pt.px-centerPx.x), moved:false, snapLines:collectSnapLines(clip.id)};
    previewCanvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  previewCanvas.addEventListener('pointermove',e=>{
    const pt=canvasPoint(e);
    if(!drag){
      const sel=selClip(); const gbNow=groupBoxPx(pt.w,pt.h); const h=(gbNow?handleAtBox(gbNow,pt):null)||((sel&&clipActiveAt(sel,S.time))?handleAt(sel,pt):null);
      const ph2=sel?(S._pathHandles||[]).find(h2=>h2.clipId===sel.id&&Math.hypot(pt.px-h2.x,pt.py-h2.y)<=14*clamp(pt.w/900,.7,1.6)):null;
      const selHit=S.canvasSelect?[...S.doc.clips].some(c=>c.kind!=='effect'&&c.visible!==false&&clipActiveAt(c,S.time)&&insideClip(c,pt)):false;
      previewCanvas.style.cursor=(sel&&sel.locked&&clipActiveAt(sel,S.time)&&insideClip(sel,pt))?'not-allowed':ph2?'grab':h==='rotate'?'grab':h==='resize-t'||h==='resize-b'?'ns-resize':h==='resize-l'||h==='resize-r'?'ew-resize':(h==='resize-tr'||h==='resize-bl')?'nesw-resize':h?'nwse-resize':((sel&&clipActiveAt(sel,S.time)&&insideClip(sel,pt))||selHit?'move':'default');
      return;
    }
    const c=drag.clip, dx=(pt.px-drag.startPt.px)/pt.w, dy=(pt.py-drag.startPt.py)/pt.h, o=drag.orig;
    if(drag.mode.startsWith('path:')){
      const kind=drag.mode.slice(5);
      const ox=(pt.px-drag.center.x)/pt.w, oy=(pt.py-drag.center.y)/pt.h;
      const syncDirDist=(mm)=>{const len=Math.hypot(ox,oy);mm.dist=clamp(len,0,1.5);mm.dir=['right','bottom-right','bottom','bottom-left','left','top-left','top','top-right'][Math.round(((Math.atan2(oy,ox)*180/Math.PI)+360)%360/45)%8];};
      const [mkey2,part2]=kind.split('|');
      const mm2=findMotByPathKey(c,mkey2);
      if(mm2){
        if(part2==='start'){mm2.startDx=ox;mm2.startDy=oy;syncDirDist(mm2);}
        else if(part2==='end'){mm2.endDx=ox;mm2.endDy=oy;syncDirDist(mm2);}
        else if(part2==='ctrl'){mm2.ctrlDx=ox;mm2.ctrlDy=oy;}
      }
    } else if(drag.mode==='move'){
      let nx=o.x+dx, ny=o.y+dy;
      const guides=[];
      if(S.snap){
        const {linesX,linesY}=drag.snapLines;
        const sx=snapAxis(nx,c.frame.w,linesX,pt.w,drag.snapX);nx+=sx.delta;drag.snapX=sx.snap;if(sx.snap)guides.push({axis:'x',pos:sx.snap.line});
        const sy=snapAxis(ny,c.frame.h,linesY,pt.h,drag.snapY);ny+=sy.delta;drag.snapY=sy.snap;if(sy.snap)guides.push({axis:'y',pos:sy.snap.line});
      }
      S.guides=guides;
      c.frame.x=nx; c.frame.y=ny;
    } else if(drag.mode==='rotate'&&drag.grpBox){
      // group rotate: orbit every member around the group bbox centre
      const cen=drag.grpCenterPx;
      const a1=Math.atan2(pt.py-cen.y,pt.px-cen.x);
      let dr=(a1-drag.startAngle)*180/Math.PI;
      dr=((dr+180)%360+360)%360-180;
      let rot=drag.origRot+dr;
      if(S.snap)rot=Math.round(rot/15)*15;
      const applied=rot-drag.origRot;
      const rad=applied*Math.PI/180, cos=Math.cos(rad), sin=Math.sin(rad);
      for(const ao of drag.allOrig){
        const mcx=(ao.frame.x+ao.frame.w/2)*pt.w, mcy=(ao.frame.y+ao.frame.h/2)*pt.h;
        const ncx=cen.x+(mcx-cen.x)*cos-(mcy-cen.y)*sin;
        const ncy=cen.y+(mcx-cen.x)*sin+(mcy-cen.y)*cos;
        ao.c.frame={...ao.frame,x:ncx/pt.w-ao.frame.w/2,y:ncy/pt.h-ao.frame.h/2};
        ao.c.rotation=(ao.rotation||0)+applied;
      }
    } else if(drag.mode==='rotate'){
      const b=canvasBoxPx(c,pt.w,pt.h);
      const a1=Math.atan2(pt.py-b.cy,pt.px-b.cx);
      let rot=drag.origRot+(a1-drag.startAngle)*180/Math.PI;
      rot=((rot+180)%360+360)%360-180;
      if(S.snap)rot=Math.round(rot/15)*15;
      c.rotation=rot;
    } else if(drag.mode.startsWith('resize-')&&drag.grpBox){
      // group resize: scale every member from its original frame by the
      // group bbox's scale factors, anchored at the dragged bbox corner/edge
      const corner=drag.mode.slice(7), ob=drag.grpBox;
      let nw=ob.w, nh=ob.h, nx=ob.x, ny=ob.y;
      if(corner==='br'){nw=ob.w+dx;nh=ob.h+dy;}
      else if(corner==='tl'){nx=ob.x+dx;ny=ob.y+dy;nw=ob.w-dx;nh=ob.h-dy;}
      else if(corner==='tr'){ny=ob.y+dy;nw=ob.w+dx;nh=ob.h-dy;}
      else if(corner==='bl'){nx=ob.x+dx;nw=ob.w-dx;nh=ob.h+dy;}
      else if(corner==='r'){nw=ob.w+dx;}
      else if(corner==='l'){nx=ob.x+dx;nw=ob.w-dx;}
      else if(corner==='b'){nh=ob.h+dy;}
      else if(corner==='t'){ny=ob.y+dy;nh=ob.h-dy;}
      nw=clamp(nw,.02,4); nh=clamp(nh,.02,4);
      if(corner.includes('l'))nx=ob.x+ob.w-nw;
      if(corner.includes('t'))ny=ob.y+ob.h-nh;
      const gsx=nw/Math.max(.001,ob.w), gsy=nh/Math.max(.001,ob.h);
      for(const ao of drag.allOrig)ao.c.frame={x:nx+(ao.frame.x-ob.x)*gsx,y:ny+(ao.frame.y-ob.y)*gsy,w:Math.max(.01,ao.frame.w*gsx),h:Math.max(.01,ao.frame.h*gsy)};
    } else if(drag.mode.startsWith('resize-')){
      const corner=drag.mode.slice(7);
      let nw=o.w, nh=o.h, nx=o.x, ny=o.y;
      if(corner==='br'){nw=o.w+dx;nh=o.h+dy;}
      else if(corner==='tl'){nx=o.x+dx;ny=o.y+dy;nw=o.w-dx;nh=o.h-dy;}
      else if(corner==='tr'){ny=o.y+dy;nw=o.w+dx;nh=o.h-dy;}
      else if(corner==='bl'){nx=o.x+dx;nw=o.w-dx;nh=o.h+dy;}
      else if(corner==='r'){nw=o.w+dx;}
      else if(corner==='l'){nx=o.x+dx;nw=o.w-dx;}
      else if(corner==='b'){nh=o.h+dy;}
      else if(corner==='t'){ny=o.y+dy;nh=o.h-dy;}
      // Free transform by default: the frame takes whatever shape you drag it
      // into and pictures crop-fill it (fit: cover) instead of shrinking.
      // Aspect lock (Style tab tick, or holding Shift) keeps the frame ratio
      // while resizing — for pictures with the tick on, the picture's own ratio.
      const imgEl=c.type==='image'?resolveImage(c):null;
      const ratioPx=(c.aspectLock&&imgEl&&imgEl.naturalWidth)?imgEl.naturalWidth/imgEl.naturalHeight:drag.origRatioPx;
      const lockAspect=!!(c.aspectLock||e.shiftKey);
      // Snap also runs while resizing with the lock on: with the lock active
      // only the driving axis (dominant drag direction) snaps, then the lock
      // below derives the other axis from the ratio.
      S.guides=[];
      if(S.snap){
        const {linesX,linesY}=drag.snapLines;
        const xDrives=Math.abs(dx)>=Math.abs(dy);
        if(!lockAspect||xDrives){
          if(corner.includes('r')){const r=snapEdgeVal(nx+nw,linesX,pt.w,drag.snapR);nw+=r.delta;drag.snapR=r.snap;if(r.snap)S.guides.push({axis:'x',pos:r.snap.line});}
          else{const r=snapEdgeVal(nx,linesX,pt.w,drag.snapL);nx+=r.delta;nw-=r.delta;drag.snapL=r.snap;if(r.snap)S.guides.push({axis:'x',pos:r.snap.line});}
        }
        if(!lockAspect||!xDrives){
          if(corner.includes('b')){const r=snapEdgeVal(ny+nh,linesY,pt.h,drag.snapB);nh+=r.delta;drag.snapB=r.snap;if(r.snap)S.guides.push({axis:'y',pos:r.snap.line});}
          else{const r=snapEdgeVal(ny,linesY,pt.h,drag.snapT);ny+=r.delta;nh-=r.delta;drag.snapT=r.snap;if(r.snap)S.guides.push({axis:'y',pos:r.snap.line});}
        }
      }
      if(lockAspect){
        if(Math.abs(dx)>=Math.abs(dy)){nh=nw*(pt.w/pt.h)/ratioPx;}else{nw=nh*ratioPx/(pt.w/pt.h);}
        if(corner==='tl'||corner==='tr')ny=(o.y+o.h)-nh;
        if(corner==='tl'||corner==='bl')nx=(o.x+o.w)-nw;
        if(corner==='r'||corner==='l')ny=o.y+(o.h-nh)/2;
        if(corner==='l')nx=(o.x+o.w)-nw;
        if(corner==='t'||corner==='b')nx=o.x+(o.w-nw)/2;
        if(corner==='t')ny=(o.y+o.h)-nh;
      }
      c.frame.x=nx; c.frame.y=ny; c.frame.w=clamp(nw,.02,4); c.frame.h=clamp(nh,.02,4);
    }
    // group transform: every other member follows the same move/scale/rotate
    // (group-bbox resize/rotate above already applied to all members)
    if(drag.grp&&drag.grp.length&&!(drag.grpBox&&(drag.mode==='rotate'||drag.mode.startsWith('resize-')))){
      if(drag.mode==='move'){
        const ddx=c.frame.x-o.x, ddy=c.frame.y-o.y;
        for(const gm of drag.grp)gm.c.frame={x:gm.frame.x+ddx,y:gm.frame.y+ddy,w:gm.frame.w,h:gm.frame.h};
      } else if(drag.mode.startsWith('resize-')){
        const sx=c.frame.w/Math.max(.01,o.w), sy=c.frame.h/Math.max(.01,o.h);
        for(const gm of drag.grp)gm.c.frame={x:c.frame.x+(gm.frame.x-o.x)*sx,y:c.frame.y+(gm.frame.y-o.y)*sy,w:Math.max(.01,gm.frame.w*sx),h:Math.max(.01,gm.frame.h*sy)};
      } else if(drag.mode==='rotate'){
        const dr=(c.rotation||0)-drag.origRot;
        for(const gm of drag.grp)gm.c.rotation=(gm.rotation||0)+dr;
      }
    }
    drag.moved=true;
    drawPreview();
  });
  const endDrag=()=>{
    if(!drag)return;
    const wasMoved=drag.moved, clip=drag.clip, wasPath=drag.mode.startsWith('path:'); drag=null; S.guides=[];
    previewCanvas.style.cursor='default';
    if(wasMoved)changed(wasPath?'Motion path edited':(clip.type==='text'||clip.type==='logo'?'Moved '+clip.name:'Transformed '+clip.name));
    else drawPreview();
  };
  previewCanvas.addEventListener('pointerup',endDrag);
  previewCanvas.addEventListener('pointercancel',endDrag);
}
function fitPreview(){
  const wrap=$('#previewWrap'), box=$('#previewBox');
  const [aw,ah]=aspectWH(S.doc.aspect);
  const availW=wrap.clientWidth-44, availH=wrap.clientHeight-44;
  let w=availW, h=w*ah/aw;
  if(h>availH){h=availH;w=h*aw/ah;}
  const cz=S.canvasZoom||1; w*=cz; h*=cz;
  w=Math.max(160,Math.floor(w)); h=Math.max(90,Math.floor(h));
  box.style.width=w+'px'; box.style.height=h+'px';
  const dpr=Math.min(2,window.devicePixelRatio||1);
  const cw=Math.round(w*dpr), ch=Math.round(h*dpr);
  if(previewCanvas.width!==cw||previewCanvas.height!==ch){previewCanvas.width=cw;previewCanvas.height=ch;}
  drawPreview();
}

/* ---------------- main loop ---------------- */
let lastWaveDraw=0;
function tick(){
  requestAnimationFrame(tick);
  if(S.playing){
    const pos=currentPos(); const dur=songDuration()||projectDuration();
    const endLimit=(S.range.in!=null&&S.range.out!=null&&S.loop)?S.range.out:dur;
    if(pos>=dur-.02){
      if(S.loop){seek(S.range.in!=null?S.range.in:0);}
      else{S.time=dur;pausePlayback();}
    } else if(S.loop&&S.range.in!=null&&S.range.out!=null&&pos>=S.range.out){
      seek(S.range.in);
    } else {
      S.time=pos;
    }
    updateTimeLabel(); updatePlayhead();
    if(performance.now()-lastWaveDraw>140){lastWaveDraw=performance.now();drawWaveProgress();highlightCue();}
  }
  if(S.exporting)exportTick();
  syncVideos();
  drawPreview();
  // live reaction spectra next to each reaction's on/off switch: a scrolling
  // sparkline of the followed signal itself (kick spikes, bass swell, ...)
  if(S._rxMeterEls&&WMV._rxState){
    if(!S._rxHist)S._rxHist={};
    // followed-signal value at time tt (source stem aware), for spectrums
    const rxSignalAt=(info,tt)=>{
      const rx=info.rx; let fr;
      if(rx.source&&rx.source!=='master'){const tr=tracks.find(x=>x.id===rx.source); fr=tr?(frameForTrackAt(tr,tt)||silentFrameLike(baseFrameAt(tt))):baseFrameAt(tt);}
      else fr=baseFrameAt(tt);
      return clamp(WMV.rxShape(WMV.rxRawValue(fr,rx,tt),rx),0,1);
    };
    for(const id in S._rxMeterEls){
      const mel=S._rxMeterEls[id];
      if(!mel||!mel.isConnected){delete S._rxMeterEls[id];continue;}
      const st=WMV._rxState.get(id);
      const info=S._rxMeterInfo&&S._rxMeterInfo[id];
      const hist=S._rxHist[id]||(S._rxHist[id]=[]);
      let sig;
      if(S.playing){
        sig=(st&&st.signal!=null)?clamp(st.signal,0,1):(info?rxSignalAt(info,S.time):0);
        hist.push(sig); if(hist.length>56)hist.shift();
      }else if(info){
        // paused: draw the selected music's actual waveform ending at the playhead
        if(hist._forT!==S.time){
          hist.length=0;
          for(let k=55;k>=0;k--)hist.push(rxSignalAt(info,Math.max(0,S.time-k*.05)));
          hist._forT=S.time;
        }
        sig=hist[hist.length-1]||0;
      }else{
        sig=st?clamp(st.signal!=null?st.signal:(st.meter||0),0,1):0;
        hist.push(sig); if(hist.length>56)hist.shift();
      }
      const x=mel.getContext('2d'),W=mel.width,H=mel.height;
      x.clearRect(0,0,W,H);
      if(hist.length>1){
        x.beginPath();
        for(let i=0;i<hist.length;i++){const px=i/55*W,py=H-5-clamp(hist[i],0,1)*(H-12);i?x.lineTo(px,py):x.moveTo(px,py);}
        x.strokeStyle='#22d3ee';x.lineWidth=2.4;x.lineJoin='round';x.lineCap='round';x.shadowColor='#22d3ee';x.shadowBlur=5;x.stroke();
        x.shadowBlur=0;x.lineTo((hist.length-1)/55*W,H);x.lineTo(0,H);x.closePath();x.fillStyle='rgba(34,211,238,.13)';x.fill();
      }
    }
  }
}
function updateTimeLabel(){
  const d=songDuration()||projectDuration();
  const inp=$('#timeLabel');
  if(inp&&document.activeElement!==inp)inp.value=fmtTC(S.time);
  const durEl=$('#timeDur'); if(durEl)durEl.textContent='/ '+fmtTC(d);
  document.title=(S.playing&&d?Math.round(S.time/d*100)+'% · ':'')+'PulseViz studio by gurkanerol';
}
function updatePlayhead(){
  const x=S.time*S.zoom;
  $('#tlPlayhead').style.transform=`translateX(${x}px)`;
  const sc=$('#tlScroll');
  if(S.playing&&S.follow){const vx=sc.scrollLeft, vw=sc.clientWidth; if(x<vx||x>vx+vw-80)sc.scrollLeft=Math.max(0,x-120);}
}

/* ---------------- panels ---------------- */
const RAIL=[
 {id:'layers',label:'Layers',icon:'layers'},
 {id:'visualizers',label:'Visualizers',icon:'bars'},
 {id:'elements',label:'Elements',icon:'elements'},
 {id:'overlays',label:'Overlays',icon:'sparkles'},
 {id:'effects',label:'Effects',icon:'wand'},
 {id:'transform',label:'Transform',icon:'transform'},
 {id:'templates',label:'Templates',icon:'template'},
];
const PANEL_META={
 audio:['Audio','A full song, or separate stems. Each one can move any part of the picture.'],
 templates:['Templates','Replaces visuals and effects. Your audio stays.'],
 layers:['Layers','Titles, artwork, footage, shapes and backdrop pictures. All of them can react to audio.'],
 visualizers:['Visualizers','GPU visualizers. Pick which stem feeds them in the inspector.'],
 elements:['Elements','Titles, artwork, footage, shapes and backdrop pictures. All of them can react to audio.'],
 lyrics:['Lyrics','Paste lyrics or an LRC file and the words light up as they are sung.'],
 overlays:['Overlays','Generated light and atmosphere that go on top and react to a stem.'],
 effects:['Effects','Full-frame GPU effects. Drag their clips on the timeline to time them.'],
 transform:['Transform','Video transitions. Drag one onto a cut between two clips in the timeline.'],
 brand:['Brand','Your palettes, logo and fonts, in every project on this device.'],
};
function renderRail(){
  $('#rail').innerHTML=RAIL.map(r=>`<button class="rail-btn ${S.panel===r.id?'active':''}" data-panel="${r.id}" title="${r.label}">${icon(r.icon,19)}<span>${r.label}</span></button>`).join('')+'<div class="rail-spacer"></div>';
  $('#rail').querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>{S.panel=S.panel===b.dataset.panel?null:b.dataset.panel;renderRail();renderPanel();});
}
function setPanelHead(id){
  const m=PANEL_META[id]||['','']; $('#panelTitle').textContent=m[0]; $('#panelSub').textContent=m[1];
  $('#panel').classList.toggle('closed',!id);
  const addBtn=$('#panelAddBtn'); if(addBtn)addBtn.hidden=id!=='layers';
}
/* "+" in the Layers panel header: add anything (visualizer/element/overlay/effect)
   without switching panels. Effects link to the currently selected layer. */
/* Hover preview for the + add menu: hovering an item temporarily adds it to
   the canvas (visualizer/overlay/element clip at the top, or a temporary fx
   entry on the selected layer for effects) so you can see what it does before
   clicking. Leaving the menu reverts; clicking commits the previewed item. */
let addPreview=null;
function clearAddPreview(){
  if(!addPreview)return;
  const ap=addPreview; addPreview=null;
  if(ap.fxLayer){cancelFxPreview();}
  else if(ap.clip){S.doc.clips=S.doc.clips.filter(c=>c!==ap.clip);drawPreview();}
  const es=document.querySelector('#emptyState');
  if(es)es.classList.toggle('gone',tracks.length>0||S.doc.clips.length>0);
}
function previewAddItem(kind,type){
  clearAddPreview();
  const es=document.querySelector('#emptyState'); if(es)es.classList.add('gone'); // reveal the preview (drop card would cover it)
  const dur=projectDuration()||12;
  if(kind==='visualizer'||kind==='overlay'){
    const c=makeClip(kind,type,{start:0,duration:dur,z:9999,_preview:true});
    if(type==='orb')c.params.needsImage=true;
    S.doc.clips.push(c); addPreview={clip:c}; drawPreview();
  } else if(kind==='element'){
    let c=null;
    if(type==='text')c=makeClip('element','text',{start:0,duration:dur,z:9999,_preview:true,frame:{x:.1,y:.4,w:.8,h:.18},name:'Title',params:{text:'Your Title',fontFamily:'Bebas Neue',size:85,color:'#ffffff',align:'center',weight:700,letterSpacing:2,glow:.3}});
    else if(type==='image')c=makeClip('element','image',{start:0,duration:dur,z:9999,_preview:true,frame:frameForImage(1,1,null),name:'Cover art',params:{fit:'cover',corner:.03,opacity:1,needsImage:true}});
    else if(type==='logo')c=makeClip('element','logo',{start:0,duration:dur,z:9999,_preview:true,frame:{x:.42,y:.18,w:.16,h:.28},name:'Logo',params:{text:'WM',fontFamily:'Bebas Neue',size:50,color:S.doc.brandColors[0]||'#0ea5e9',textColor:'#ffffff'}});
    else if(type==='shape')c=makeClip('element','shape',{start:0,duration:dur,z:9999,_preview:true,frame:{x:.36,y:.36,w:.28,h:.28},name:'Shape',params:{shape:'rectangle',color:'#38bdf8',corner:.08,gradient:false,colors:['#38bdf8','#a855f7'],reactivity:1}});
    else if(type==='backdrop')c=makeClip('element','shape',{start:0,duration:dur,z:-5000,_preview:true,frame:{x:0,y:0,w:1,h:1},name:'Gradient backdrop',params:{shape:'rectangle',color:'#111827',corner:0,gradient:true,colors:[...S.doc.background.colors],opacity:1}});
    if(c){S.doc.clips.push(c);addPreview={clip:c};drawPreview();}
  } else if(kind==='effect'){
    // Effects from the panel/menu are GENERAL: they create a standalone
    // effect layer (whole frame by default; tick layers in its Style tab to
    // turn it into a group effect for those objects). Per-layer effects are
    // added from the layer's own "+ Effect" button instead.
    const c=makeClip('effect',type,{start:0,duration:dur,z:9999,_preview:true});
    S.doc.clips.push(c); addPreview={clip:c}; drawPreview();
  }
}
function commitAddPreview(){
  if(!addPreview)return null;
  const ap=addPreview; addPreview=null;
  if(ap.fxLayer){
    if(fxPreview&&fxPreview.layer===ap.fxLayer){const e=fxPreview.entry;fxPreview=null;e.id=uid();delete e._preview;return {kind:'fx',layer:ap.fxLayer,entry:e};}
    return null;
  }
  if(ap.clip){delete ap.clip._preview;return {kind:'clip',clip:ap.clip};}
  return null;
}
function openAddMenu(btn){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu add-menu';
  const item=(kind,type,label,ic)=>`<button data-additem="${kind}:${type}">${icon(ic,15)}<span>${label}</span></button>`;
  m.innerHTML=`<div class="row-menu-head">Add to project</div>
    <div class="add-menu-head">Visualizers</div>
    ${Object.keys(WMV.VIS).map(t=>item('visualizer',t,WMV.VIS[t].label,'v-'+t)).join('')}
    <div class="add-menu-head">Elements</div>
    ${item('media','audio','Music (audio file)','music')}${item('media','video','Video (video file)','film')}${item('element','text','Text','type')}${item('element','image','Cover art','image')}${item('element','picture','Picture','image')}${item('element','svg','SVG','image')}${item('element','logo','Logo','v-orb')}${item('element','shape','Shape','shape')}${item('element','backdrop','Gradient backdrop','template')}
    <div class="add-menu-head">Overlays</div>
    ${Object.keys(WMV.OVERLAYS).map(t=>item('overlay',t,WMV.OVERLAYS[t].label,'o-'+t)).join('')}
    <div class="add-menu-head">Effects</div>
    ${Object.keys(WMV.EFFECTS).map(t=>item('effect',t,WMV.EFFECTS[t].label,'wand')).join('')}
    <p class="field-hint" style="padding:4px 8px 6px">Effects link to the selected layer.</p>`;
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.right-238,window.innerWidth-246))+'px';
  m.style.top=(r.bottom+5)+'px';
  m.querySelectorAll('[data-additem]').forEach(b=>{
    const [kind,type]=b.dataset.additem.split(':');
    if(kind!=='media')b.addEventListener('mouseenter',()=>previewAddItem(kind,(type==='picture'||type==='svg')?'image':type));
    b.onclick=()=>{
      if(kind==='media'){
        clearAddPreview(); closeRowMenu();
        if(type==='audio')$('#audioInput').click();
        else{S.pendingVideoAt=null;S.pendingVideoReplace=null;$('#videoInput').click();}
        return;
      }
      if(kind==='element'&&(type==='image'||type==='picture'||type==='svg')){
        clearAddPreview();closeRowMenu();
        if(type==='image')addElement('image');
        else if(type==='picture'){S.pendingImage={mode:'add-element',name:'Picture',fit:'contain'};$('#imageInput').click();}
        else{S.pendingImage={mode:'add-element',name:'SVG',fit:'contain',svgOnly:true};const ii=$('#imageInput');ii.accept='image/svg+xml';ii.click();}
        return;
      }
      const committed=commitAddPreview();
      closeRowMenu();
      if(committed&&committed.kind==='clip'){
        S.selectedId=committed.clip.id;
        changed(committed.clip.name+' added');
      } else if(committed&&committed.kind==='fx'){
        changed(`${(WMV.EFFECTS[type]||{}).label||type} linked to ${committed.layer.name} only`);
      } else if(kind==='element')addElement(type);
      else addClipOfKind(kind,type);
    };
  });
  m.addEventListener('mouseleave',()=>clearAddPreview());
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function renderPanel(){
  setPanelHead(S.panel);
  const body=$('#panelBody');
  if(!S.panel){body.innerHTML='';return;}
  const fn={audio:panelAudio,templates:panelTemplates,layers:panelLayers,visualizers:panelVisualizers,elements:panelElements,lyrics:panelLyrics,overlays:panelOverlays,effects:panelEffects,transform:panelTransform,brand:panelBrand}[S.panel];
  body.innerHTML=fn?fn():'';
  if(fn)bindPanel();
}
function segControl(key,options){
  const cur=S.panelTab[key]||options[0][0];
  return `<div class="seg" data-seg="${key}">${options.map(o=>`<button data-v="${o[0]}" class="${cur===o[0]?'active':''}">${o[1]}</button>`).join('')}</div>`;
}
function bindSegs(scope){
  (scope||document).querySelectorAll('[data-seg]').forEach(el=>{
    el.querySelectorAll('button').forEach(b=>b.onclick=()=>{S.panelTab[el.dataset.seg]=b.dataset.v;renderPanel();});
  });
}

function panelAudio(){
  const rows=S.doc.audioTracks.map(m=>{
    const rt=tracks.find(t=>t.id===m.id);
    const dur=rt&&rt.buffer?fmtInt(rt.buffer.duration):'—';
    const roleOpts=ROLES.map(r=>`<option value="${r}" ${m.role===r?'selected':''}>${ROLE_LABEL[r]}</option>`).join('');
    const onTl=audioClipsList().some(c=>c.trackId===m.id);
    return `<div class="row-item" data-track="${m.id}">
      <div class="kind-ic">${icon('music',15)}</div>
      <div class="grow"><div class="rname" title="${esc(m.name)}">${esc(m.name)}</div><div class="rsub">${dur} · ${esc(ROLE_LABEL[m.role]||m.role)}</div></div>
      <select class="role-select" data-role="${m.id}" title="Stem role">${roleOpts}</select>
      <button class="mini-btn ${m.muted?'on':''}" data-mute="${m.id}" title="Mute">${m.muted?icon('eyeOff',14):icon('eye',14)}</button>
      <button class="mini-btn ${m.solo?'on':''}" data-solo="${m.id}" title="Solo" style="font-size:10px;font-weight:800">S</button>
      ${onTl?'<span class="chip blue" title="This song is on the timeline">on timeline</span>':`<button class="mini-btn" data-addtimeline="${m.id}" title="Add to timeline at the playhead">${icon('plus',14)}</button>`}
      <button class="mini-btn danger" data-removetrack="${m.id}" title="Remove song">${icon('trash',14)}</button>
    </div>`;
  }).join('');
  return `<div class="dropzone" id="audioDrop">
      ${icon('upload',26)}
      <p class="dz-title">Drop a song or stems</p>
      <p class="dz-sub">MP3, WAV, M4A, FLAC or OGG.<br/>One mix is enough — stems are optional.</p>
      <div class="dz-actions">
        <button class="btn primary" id="chooseSongBtn2">Choose a song</button>
        <button class="btn" id="demoBtn2">Try the demo song</button>
      </div>
    </div>
    <div class="sec-title">Song &amp; stems</div>
    ${rows||'<p class="hint">No audio yet. Upload a song or stems, or load the demo.</p>'}
    <div class="sec-title">Song info</div>
    <div class="row-item"><div class="kind-ic">${icon('timer',15)}</div><div class="grow"><div class="rname">${S.bpm?S.bpm+' BPM':'Tempo —'}</div><div class="rsub">Tempo found in the song. Bars count 4 beats.</div></div></div>
    <div class="sec-title">Stems</div>
    <button class="btn" id="splitStemsBtn" style="width:100%;justify-content:center">${icon('split',15)} Split the song into stems</button>
    <p class="hint" style="margin-top:8px">Kick, snare and hi-hat come from your own estimate here. Server-side drum detection and stem splitting are not part of this local app.</p>`;
}
const PALETTES=[
 ['Sunset drive',['#7e1d6b','#f43f5e','#facc15']],
 ['Deep ocean',['#083344','#0e7490','#22d3ee']],
 ['Neon nights',['#22d3ee','#a855f7','#f472b6']],
 ['Warm film',['#b45309','#f59e0b','#fde68a']],
 ['Mono',['#0a0a0a','#3f3f46','#f5f5f5']],
 ['Forest',['#052e16','#166534','#84cc16']],
];
const COLOR_PALETTES=[
 ['Sunset drive',['#7e1d6b','#be185d','#f43f5e','#fb923c','#facc15']],
 ['Deep ocean',['#082f49','#0e7490','#0891b2','#22d3ee','#a5f3fc']],
 ['Neon nights',['#22d3ee','#818cf8','#a855f7','#e879f9','#f472b6']],
 ['Warm film',['#78350f','#b45309','#f59e0b','#fde68a']],
 ['Mono',['#0a0a0a','#3f3f46','#71717a','#d4d4d8','#f5f5f5']],
 ['Forest',['#052e16','#14532d','#166534','#4ade80','#bef264']],
 ['Ice crystal',['#0c4a6e','#0369a1','#38bdf8','#7dd3fc','#e0f2fe']],
 ['Candy',['#f472b6','#fb7185','#fbbf24','#34d399','#22d3ee']],
 ['Ember',['#450a0a','#991b1b','#dc2626','#f97316','#fbbf24']],
 ['Lavender haze',['#2e1065','#6d28d9','#a78bfa','#c4b5fd','#f5d0fe']],
];
function openPaletteMenu(btn,clip){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu pal-menu';
  m.innerHTML='<div class="row-menu-head">Palettes — hover to preview</div>'+COLOR_PALETTES.map((pl,i)=>`<button class="pal-menu-row" data-palette="${i}" title="${esc(pl[0])}"><span class="pal-menu-grad" style="background:linear-gradient(90deg,${pl[1].join(',')})"></span><span>${esc(pl[0])}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-260))+'px';
  m.style.top=Math.min(r.bottom+6,window.innerHeight-340)+'px';
  const orig=(clip.params.colors||[]).slice();
  m.querySelectorAll('[data-palette]').forEach(b=>{
    b.addEventListener('mouseenter',()=>{clip.params.colors=COLOR_PALETTES[+b.dataset.palette][1].slice(0,6);drawPreview();});
    b.addEventListener('mouseleave',()=>{clip.params.colors=orig;drawPreview();});
    b.onclick=()=>{clip.params.colors=COLOR_PALETTES[+b.dataset.palette][1].slice(0,6);closeRowMenu();changed('Palette applied');};
  });
  m.addEventListener('mouseleave',()=>{clip.params.colors=orig;drawPreview();closeRowMenu();});
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function panelTemplates(){
  const tab=S.panelTab.templates||'templates';
  let h=segControl('templates',[['templates','Templates'],['project','Colours & format']]);
  if(tab==='templates'){
    h+=`<div class="card-grid">${WMV.TEMPLATES.map(t=>`<button class="card" data-template="${t.id}">
      <canvas width="288" height="162" data-thumb="${t.id}"></canvas>
      ${t.needsImage?'<span class="badge">COVER</span>':'<span class="badge free">NO COVER NEEDED</span>'}
      <span class="card-name">${esc(t.name)}</span><span class="card-desc">${esc(t.description)}</span></button>`).join('')}</div>
      <p class="hint" style="margin-top:10px">The pictures are live previews of the preset itself. Applying a template replaces visuals and effects; your audio stays. ⌘Z brings the old ones back.</p>`;
  } else {
    const bg=S.doc.background;
    h+=`<div class="sec-title">Canvas format</div>
    <div class="seg" id="aspectSeg">${['16:9','9:16','1:1','4:5'].map(a=>`<button data-v="${a}" class="${S.doc.aspect===a?'active':''}">${a}</button>`).join('')}</div>
    <div class="sec-title">Background</div>
    <div id="bgColors">${bg.colors.map((c,i)=>colorFieldHtml('bg',i,c)).join('')}</div>
    <label class="field"><span>Gradient direction</span><select class="inp" id="bgDir">${['to-bottom','to-right','diagonal','radial'].map(d=>`<option ${bg.direction===d?'selected':''}>${d}</option>`).join('')}</select></label>
    <div class="sec-title">Palettes</div>
    <div class="card-grid">${PALETTES.map((p,i)=>`<button class="card" data-palette="${i}" style="padding:8px"><span style="display:flex;gap:4px">${p[1].map(c=>`<span style="flex:1;height:22px;border-radius:5px;background:${c}"></span>`).join('')}</span><span class="card-name" style="padding:2px 0 0">${p[0]}</span></button>`).join('')}</div>`;
  }
  return h;
}
function colorFieldHtml(group,idx,val){
  return `<div class="color-row"><label class="color-swatch" style="background:${esc(val)}"><input type="color" value="${esc(val)}" data-color="${group}:${idx}"></label><input class="hex-inp" value="${esc(val)}" data-hex="${group}:${idx}"><button class="mini-btn danger" data-delcolor="${group}:${idx}" title="Remove colour">${icon('trash',13)}</button></div>`;
}
/* Layer ⋮ menu (like the reference screenshot): blend mode + ordering + actions */
/* Live blend preview: hovering a blend mode temporarily applies it to the
   layer's pixels (no history entry); clicking commits, leaving reverts. */
let blendPreviewState=null;
function previewBlend(clip,mode){
  if(!blendPreviewState||blendPreviewState.clip!==clip)blendPreviewState={clip,orig:clip.blendMode||'source-over'};
  clip.blendMode=mode;
  drawPreview();
}
function cancelBlendPreview(){
  if(!blendPreviewState)return;
  const {clip,orig}=blendPreviewState; blendPreviewState=null;
  clip.blendMode=orig; drawPreview();
}
function commitBlend(clip,mode,label){
  blendPreviewState=null;
  clip.blendMode=mode;
  closeRowMenu();
  changed('Blend mode: '+label);
}
function wireBlendHover(menuEl,clip){
  menuEl.querySelectorAll('[data-blend]').forEach(b=>{
    b.addEventListener('mouseenter',()=>previewBlend(clip,b.dataset.blend));
  });
  menuEl.addEventListener('mouseleave',()=>cancelBlendPreview());
}
function openBlendMenu(btn){
  closeRowMenu();
  const clip=S.doc.clips.find(c=>c.id===btn.dataset.blendbtn); if(!clip)return;
  const cur=clip.blendMode||'source-over';
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  m.innerHTML=`<div class="row-menu-head">Blend mode — hover to preview</div>`+
    BLEND_MODES.map(mm=>`<button data-blend="${mm[0]}" class="${cur===mm[0]?'active':''}"><span>${mm[1]}</span>${cur===mm[0]?icon('check',13):''}</button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-204))+'px';
  m.style.top=(r.bottom+5)+'px';
  if(m.offsetTop+m.offsetHeight>window.innerHeight-8)m.style.top=Math.max(8,r.top-m.offsetHeight-5)+'px';
  wireBlendHover(m,clip);
  m.querySelectorAll('[data-blend]').forEach(b=>b.onclick=()=>commitBlend(clip,b.dataset.blend,b.querySelector('span').textContent));
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function closeRowMenu(){cancelBlendPreview();if(typeof cancelFxPreview==='function')cancelFxPreview();if(typeof clearAddPreview==='function')clearAddPreview();const m=document.getElementById('rowMenu');if(m)m.remove();document.removeEventListener('pointerdown',rowMenuOutside,true);}
function rowMenuOutside(e){const m=document.getElementById('rowMenu');if(m&&!m.contains(e.target))closeRowMenu();}
function openRowMenu(btn){
  closeRowMenu();
  const clip=S.doc.clips.find(c=>c.id===btn.dataset.rowmenu); if(!clip)return;
  const cur=clip.blendMode||'source-over';
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  m.innerHTML=`<button data-act="fwd">Bring forward</button><button data-act="back">Send backward</button><button data-act="dup">Duplicate</button><button data-act="del" class="danger">Delete</button>`;
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.right-196,window.innerWidth-204))+'px';
  m.style.top=Math.min(r.bottom+5,window.innerHeight-m.offsetHeight-8)+'px';
  m.querySelector('[data-act="fwd"]').onclick=()=>{closeRowMenu();moveLayerZ(clip,1);changed('Brought forward');};
  m.querySelector('[data-act="back"]').onclick=()=>{closeRowMenu();moveLayerZ(clip,-1);changed('Sent backward');};
  m.querySelector('[data-act="dup"]').onclick=()=>{closeRowMenu();duplicateClip(clip.id);};
  m.querySelector('[data-act="del"]').onclick=()=>{closeRowMenu();deleteClip(clip.id);};
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
/* Live effect preview: hovering an effect in the add-effect popup temporarily
   attaches it to the layer so you can see what it does; leaving reverts,
   clicking commits it as a real fx entry on that layer. */
let fxPreview=null;
function previewFx(layer,type){
  cancelFxPreview();
  layer.fx=layer.fx||[];
  const entry={id:'__fxpreview__',type,params:WMV.defaultsFor('effect',type),_preview:true};
  layer.fx.push(entry);
  fxPreview={layer,entry};
  drawPreview();
}
function cancelFxPreview(){
  if(!fxPreview)return;
  const {layer,entry}=fxPreview; fxPreview=null;
  layer.fx=(layer.fx||[]).filter(f=>f!==entry);
  drawPreview();
}
function commitFxPreview(layer,type){
  let entry=null;
  if(fxPreview&&fxPreview.layer===layer&&fxPreview.entry.type===type){
    const e=fxPreview.entry; fxPreview=null; e.id=uid(); delete e._preview; entry=e;
  } else {
    cancelFxPreview();
    layer.fx=layer.fx||[];
    entry={id:uid(),type,params:WMV.defaultsFor('effect',type)};
    layer.fx.push(entry);
  }
  S.fxOpen=S.fxOpen||{}; S.fxOpen[entry.id]=true; // open the new effect card in the inspector
  return entry;
}
/* Popup to add an effect linked to a specific layer (from the layer row's + Effect
   button, or the inspector stack's Add effect button) */
function openFileMenu(btn){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  const item=(iconName,label,act)=>`<button data-fileact="${act}">${icon(iconName,15)}<span>${label}</span></button>`;
  m.innerHTML=`<div class="row-menu-head">File</div>`
    +item('download','Save','save')
    +item('download','Save As','saveas')
    +item('folder','Projects','projects')
    +item('share','Share','share');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.right-210,window.innerWidth-220))+'px';
  m.style.top=(r.bottom+5)+'px';
  m.querySelectorAll('[data-fileact]').forEach(b=>b.onclick=()=>{
    const act=b.dataset.fileact; closeRowMenu();
    if(act==='save')savePulsevizFile();
    else if(act==='saveas')savePulsevizFile(undefined,true);
    else if(act==='projects')openProjectsModal();
    else if(act==='share')shareProject();
  });
  m.addEventListener('mouseleave',closeRowMenu);
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function openFxMenu(btn,layerParam){
  closeRowMenu();
  const layer=layerParam||S.doc.clips.find(c=>c.id===btn.dataset.fxadd); if(!layer)return;
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  m.innerHTML=`<div class="row-menu-head">Add effect to ${esc(layer.name)} — hover to preview</div>`+
    Object.keys(WMV.EFFECTS).map(t=>`<button data-fxtype="${t}"><span>${esc(WMV.EFFECTS[t].label)}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-204))+'px';
  m.style.top=Math.min(r.bottom+5,window.innerHeight-m.offsetHeight-8)+'px';
  m.querySelectorAll('[data-fxtype]').forEach(b=>{
    b.addEventListener('mouseenter',()=>previewFx(layer,b.dataset.fxtype));
    b.onclick=()=>{
      commitFxPreview(layer,b.dataset.fxtype);
      closeRowMenu();
      changed(`${(WMV.EFFECTS[b.dataset.fxtype]||{}).label||b.dataset.fxtype} linked to ${layer.name} only`);
    };
  });
  m.addEventListener('mouseleave',()=>cancelFxPreview());
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function panelLayers(){
  const clips=[...S.doc.clips].sort((a,b)=>(b.z||0)-(a.z||0));
  if(!clips.length)return `<div class="dropzone" style="cursor:default"><p class="dz-title">No layers yet.</p><p class="dz-sub">Add a visualizer, text or picture from the other tabs.</p></div>`;
  const ms=multiSelIds();
  const prim=selClip();
  const grpRec=prim&&prim.groupId?(S.doc.groups||[]).find(g=>g.id===prim.groupId):null;
  let groupBar='';
  if(ms.length>=2&&!grpRec)groupBar=`<div class="group-bar"><span>${ms.length} layers selected (Alt-click to add/remove)</span><button class="btn" id="grpFxBtn" title="Group effect on these layers">${icon('wand',14)} Effect</button><button class="btn" id="grpCreateBtn">${icon('layers',14)} Group</button><button class="btn" id="grpClearBtn">Clear</button></div>`;
  // (persistent groups render as in-list headers at the top of their member block, below)
  const rowHtml=c=>{
    const ic=c.kind==='visualizer'?'bars':c.kind==='overlay'?'sparkles':c.kind==='effect'?'wand':c.kind==='lyrics'?'lyrics':c.type==='image'?'image':c.type==='text'?'type':'shape';
    const linkedFx=c.kind!=='effect'?(c.fx||[]):[];
    return `<div class="row-item ${S.selectedId===c.id||multiSelIds().includes(c.id)?'sel':''} ${S.layerDragId===c.id?'dragging':''}" data-layer="${c.id}" style="cursor:pointer" title="Alt-click to add/remove from the group selection">
      <span class="drag-handle" data-grip="${c.id}" title="Drag to reorder layers">${icon('grip',15)}</span>
      <div class="kind-ic">${icon(ic,15)}</div>
      <div class="grow"><div class="layer-head"><div class="layer-names"><div class="rname">${esc(c.name)}</div><div class="rsub">${esc(c.kind)}${c.kind==='effect'?(c.targetIds&&c.targetIds.length?` → Group: ${esc(c.targetIds.map(id=>{const tc=S.doc.clips.find(x=>x.id===id);return tc?tc.name:'?';}).join(', '))}`:(c.targetId?` → ${esc((S.doc.clips.find(x=>x.id===c.targetId)||{}).name||'whole frame')}`:' · whole frame')):''} · ${fmtTime(c.start)}–${fmtTime(c.start+c.duration)}</div></div>
      <button class="mini-btn ${c.locked?'on':''}" data-lock="${c.id}" title="${c.locked?'Unlock position on canvas':'Lock position on canvas'}">${icon('lock',14)}</button>
      <button class="mini-btn" data-eye="${c.id}" title="${c.visible?'Hide':'Show'}">${icon(c.visible?'eye':'eyeOff',14)}</button>
      <button class="mini-btn" data-rowmenu="${c.id}" title="Layer menu — blend mode & more">${icon('moreV',15)}</button>
      <button class="mini-btn danger" data-dellayer="${c.id}" title="Delete">${icon('trash',14)}</button></div>
      <div class="blend-fx-line">${c.kind!=='effect'?`<button class="blend-select blend-btn" data-blendbtn="${c.id}" title="Blend mode — hover to preview, click to apply"><span>${BLEND_SHORT[c.blendMode||'source-over']}</span>${c.blendAudioDriven?'<span title="Auto Sync blend — strength follows the sound">♪</span>':''}<span>▾</span></button>${linkedFx.map(fx=>`<span class="fx-chip ${fx.enabled===false?'off':''}">${icon('wand',11)}${esc((WMV.EFFECTS[fx.type]||{}).label||fx.type)}${fx.audioDriven?'<span title="Auto Sync — moves with the sound">♪</span>':''}<button data-fxremove="${fx.id}" title="Remove effect">×</button></span>`).join('')}<button class="fx-add" data-fxadd="${c.id}" title="Add an effect linked to this layer only">${icon('plus',12)} Effect</button>`:''}</div></div></div>`;
  };
  const seen=new Set(); let rows='';
  for(const c of clips){
    if(seen.has(c.id))continue;
    if(c.groupId){
      const mem=groupMembersOf(c).sort((a,b)=>(b.z||0)-(a.z||0));
      const grec=(S.doc.groups||[]).find(g=>g.id===c.groupId);
      if(grec&&mem.length>=2){
        const gActive=mem.some(m=>m.id===(selClip()||{}).id);
        rows+=`<div class="group-head ${gActive?'active':''}" data-grouphead="${grec.id}" title="Click to select the whole group">
          <span class="group-head-name">${icon('layers',14)} ${esc(grec.name)} · ${mem.length} layers</span>
          <button class="btn grp-head-btn" data-grpfxbtn="${grec.id}" title="Group effect on these layers">${icon('wand',14)} Effect</button>
          <button class="mini-btn danger" data-grpungroup="${grec.id}" title="Ungroup">×</button>
        </div>`;
        for(const m of mem){rows+=rowHtml(m);seen.add(m.id);}
        continue;
      }
    }
    rows+=rowHtml(c); seen.add(c.id);
  }
  return groupBar+rows;
}
function typeCards(kind){
  const reg=kind==='visualizer'?WMV.VIS:kind==='overlay'?WMV.OVERLAYS:WMV.EFFECTS;
  return Object.keys(reg).map(type=>{
    const r=reg[type];
    return `<button class="card" data-add="${kind}:${type}">
      ${kind==='effect'?`<span class="thumb" style="background:linear-gradient(135deg,#7e22ce,#0369a1);display:flex;align-items:center;justify-content:center;color:#fff">${icon('wand',26)}</span>`
        :`<canvas width="288" height="162" data-thumb="${kind}:${type}"></canvas>`}
      ${r.pro?'<span class="badge">3D</span>':''}
      <span class="card-name">${esc(r.label)}</span></button>`;
  }).join('');
}
function panelVisualizers(){return `<div class="card-grid">${typeCards('visualizer')}</div><p class="hint" style="margin-top:10px">3D visualizers were Pro-gated in the original; here every type is included locally.</p>`;}
function panelOverlays(){return `<div class="card-grid">${typeCards('overlay')}</div>`;}
function panelEffects(){return `<div class="card-grid">${typeCards('effect')}</div><p class="hint" style="margin-top:10px">Full-frame GPU effects. Drag their clips on the timeline to time them.</p>`;}
function panelElements(){
  const row=(ic,title,sub,act)=>`<button class="row-item" data-el="${act}" style="width:100%;text-align:left;cursor:pointer"><div class="kind-ic">${icon(ic,16)}</div><div class="grow"><div class="rname">${title}</div><div class="rsub">${sub}</div></div>${icon('plus',15)}</button>`;
  return `<div class="sec-title">Add to the picture</div>
    ${row('type','Text','Titles and words in any font','text')}
    ${row('image','Cover art / picture','PNG, JPG, SVG or WebP','image')}
    ${row('film','Video','MP4, WebM or MOV — plays muted, synced to the playhead','video')}
    ${row('image','Logo','Your monogram in a disc','logo')}
    ${row('shape','Shape','Rectangle, circle or ellipse','shape')}
    ${row('film','Gradient backdrop','A full-frame colour wash behind everything','backdrop')}
    <p class="hint" style="margin-top:12px">Titles, artwork, footage, shapes and backdrop pictures. All of them can react to audio — pick a stem in the inspector.</p>`;
}
function panelLyrics(){
  const cues=S.doc.lyricsCues||[];
  const list=cues.length?`<div class="cue-list">${cues.map((c,i)=>`<div class="cue-row ${S.time>=c.start&&S.time<c.end?'playing':''}" data-cue="${i}"><span class="cue-time">${fmtTime(c.start)}</span><span>${esc(c.text)}</span></div>`).join('')}</div>`:'<p class="hint">No lyrics yet. Paste lines below — or load with [mm:ss.xx] times from an LRC file.</p>';
  return `<label class="field"><span>Lyrics</span><textarea class="inp lyrics-area" id="lyricsText" placeholder="One line per lyric line, or LRC with [mm:ss.xx] times">${esc(S.doc.lyricsText||'')}</textarea></label>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
    <button class="btn primary" id="applyLyricsBtn">Add the words</button>
    <button class="btn" id="uploadLrcBtn">${icon('upload',14)} Upload .lrc</button>
    <button class="btn" id="demoLyricsBtn">Demo lyrics</button>
  </div>
  <button class="btn" id="transcribeBtn" style="width:100%;justify-content:center;margin-bottom:10px">${icon('lyrics',15)} Transcribe lyrics</button>
  <p class="hint" style="margin-bottom:10px">Finds the sung words and times each line. That uploads the audio to a transcription service; PulseViz is fully local and sends nothing anywhere, so paste lyrics or an LRC file here.</p>
  <div class="sec-title">Timed lines</div>${list}
  ${cues.length?'<button class="btn danger-ghost" id="clearLyricsBtn" style="margin-top:10px">Remove lyrics</button>':''}`;
}
function trPreviewStyle(type){
  // static mid-transition preview: the incoming clip (cyan) clip-path/transform
  const half={clip:'inset(0 0 0 50%)',tr:''};
  const core=WMV._trNorm?WMV._trNorm(type).core:type;
  switch(core){
    case 'slide': case 'push': case 'wipe': case 'glowSlide': return half;
    case 'diag': return {clip:'polygon(52% 0,100% 0,100% 100%,0 100%,0 52%)',tr:''};
    case 'roll': return {clip:'inset(10% 0 5% 42%)',tr:'transform:rotate(-9deg)'};
    case 'zoom': return {clip:'inset(14% 14% 14% 14%)',tr:'border-radius:6px'};
    case 'zoomCut': return {clip:'inset(6% 6% 6% 6%)',tr:'transform:scale(1.18);border-radius:6px'};
    case 'zoomBlur': return {clip:'inset(0 0 0 50%)',tr:'filter:blur(1.5px);transform:scale(1.08)'};
    case 'spin': return {clip:'inset(16% 16% 16% 16%)',tr:'transform:rotate(14deg);border-radius:50%'};
    case 'stretch': return {clip:'inset(8% 32% 8% 32%)',tr:''};
    case 'circle': return {clip:'circle(34% at 50% 50%)',tr:''};
    case 'diamond': return {clip:'polygon(50% 4%,92% 50%,50% 96%,8% 50%)',tr:''};
    case 'barnDoor': return {clip:'inset(0 30% 0 30%)',tr:''};
    case 'clock': return {clip:'polygon(50% 0,100% 0,100% 50%,50% 50%)',tr:''};
    case 'ice': return {clip:'inset(6% 6% 6% 6%)',tr:'background:repeating-conic-gradient(from 20deg,#7dd3fc 0 18deg,#38bdf8 18deg 36deg);border-radius:8px'};
    case 'grid': return {clip:'inset(0 0 0 50%)',tr:'background:repeating-linear-gradient(90deg,#0ea5e9 0 12px,#0284c7 12px 24px)'};
    case 'flashBlur': return {clip:'inset(0 0 0 50%)',tr:'filter:blur(1px) brightness(1.5)'};
    default: return half;
  }
}
function panelTransform(){
  const trs=WMV.TRANSITIONS||[];
  return `<p class="hint" style="margin-bottom:8px">Drag a transition onto a <b>cut</b> in the timeline — the join between two clips — and the two clips on either side will blend with that transform. Or click one, then the playhead on a cut. Drag a transition's edges on the timeline to resize it.</p>
  <div class="sec-title">Video transitions · ${trs.length}</div>
  <div class="tr-grid">${trs.map(t=>{const pv=trPreviewStyle(t.id);return `<div class="tr-card" draggable="true" data-trtype="${t.id}" title="${esc(t.label)} — drag onto a cut in the timeline, or click to apply at the playhead"><div class="tr-prev"><span class="tr-prev-in" style="clip-path:${pv.clip};${pv.tr}"></span></div><div class="tr-name">${esc(t.label)}</div></div>`;}).join('')}</div>`;
}
function panelBrand(){
  const cols=S.doc.brandColors.map((c,i)=>colorFieldHtml('brand',i,c)).join('');
  return `<div class="sec-title">Brand palette</div><div id="brandColors">${cols}</div>
  <div style="display:flex;gap:8px;margin-bottom:10px"><input type="color" id="brandNewColor" value="#0ea5e9" style="width:42px;height:30px;border:1px solid var(--border2);border-radius:7px;background:none;padding:2px"><button class="btn" id="addBrandColorBtn">${icon('plus',14)} Add colour</button></div>
  <p class="hint">Palettes apply to the background and new visualizers.</p>
  <div class="sec-title">Logo</div>
  <div style="display:flex;gap:8px"><input class="inp" id="brandLogoText" placeholder="Monogram, e.g. WM" maxlength="4" style="flex:1"><button class="btn" id="addLogoBtn">Add logo</button></div>
  <div class="sec-title">Fonts</div>
  <div>${FONTS.slice(0,14).map(f=>`<button class="row-item" data-font="${esc(f)}" style="width:100%;text-align:left;cursor:pointer"><span style="font-family:'${esc(f)}',sans-serif;font-size:15px;color:#fff">PulseViz</span><span class="rsub" style="margin-left:auto">${esc(f)}</span></button>`).join('')}</div>
  <p class="hint" style="margin-top:8px">Pick a font to apply it to the selected text layer (or the next one you add). Here the brand kit stays on this device — no account or Pro tier needed.</p>`;
}

/* ---------------- panel binding + thumbs ---------------- */
function bindPanel(){
  bindSegs($('#panelBody'));
  const q=s=>$('#panelBody').querySelector(s), qa=s=>[...$('#panelBody').querySelectorAll(s)];
  // thumbs
  qa('[data-thumb]').forEach(cv=>{
    const key=cv.dataset.thumb;
    try{
      if(S.panel==='templates'){const t=WMV.TEMPLATES.find(x=>x.id===key); if(t)drawTemplateThumb(cv,t);}
      else{const [kind,type]=key.split(':'); drawTypeThumb(cv,kind,type);}
    }catch(e){}
  });
  qa('[data-template]').forEach(b=>b.onclick=()=>applyTemplate(b.dataset.template));
  qa('[data-add]').forEach(b=>b.onclick=()=>{const [kind,type]=b.dataset.add.split(':');addClipOfKind(kind,type);});
  qa('[data-palette]').forEach(b=>b.onclick=()=>{const p=PALETTES[+b.dataset.palette];S.doc.background.colors=[p[1][0],p[1][1]];changed('Palette applied');toast('Palette “'+p[0]+'” applied');});
  qa('[data-el]').forEach(b=>b.onclick=()=>addElement(b.dataset.el));
  qa('[data-layer]').forEach(el=>el.onclick=e=>{if(e.target.closest('[data-eye],[data-dellayer],[data-grip],[data-rowmenu],[data-fxadd],[data-fxremove],[data-lock]'))return;if(e.altKey){toggleMultiSelect(el.dataset.layer);return;}S.fxSel=null;selectClip(el.dataset.layer);});
  const grpCreateB=q('#grpCreateBtn'); if(grpCreateB)grpCreateB.onclick=()=>{const gid=createGroupFromSelection(multiSelIds());if(gid)changed('Group created — drag any member on the canvas to move the group');};
  const grpClearB=q('#grpClearBtn'); if(grpClearB)grpClearB.onclick=()=>{const p=selClip();S.multiSel=p?[p.id]:[];renderTimelineClipsOnly();renderInspector();renderPanel();};
  const grpUngroupB=q('#grpUngroupBtn'); if(grpUngroupB)grpUngroupB.onclick=()=>{const p=selClip();if(p){ungroupIds([p.id]);changed('Group dissolved');}};
  const grpFxB=q('#grpFxBtn'); if(grpFxB)grpFxB.onclick=()=>openGroupEffectMenu(grpFxB,effectiveGroupIds());
  qa('[data-grpfxbtn]').forEach(b=>b.onclick=()=>openGroupEffectMenu(b,groupMembersOf({groupId:b.dataset.grpfxbtn}).map(c=>c.id)));
  qa('[data-grpungroup]').forEach(b=>b.onclick=()=>{ungroupIds(groupMembersOf({groupId:b.dataset.grpungroup}).map(c=>c.id));changed('Group dissolved');});
  qa('[data-grouphead]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    const mem=groupMembersOf({groupId:el.dataset.grouphead});
    S.editSingle=null; S.multiSel=mem.map(c=>c.id); S.selectedId=mem.length?mem[0].id:null;
    S.selectedAudioId=null; S.selectedTrId=null; S.fxSel=null;
    renderTimelineClipsOnly(); renderInspector(); renderPanel();
  });
  qa('[data-fxadd]').forEach(b=>b.onclick=e=>{e.stopPropagation();openFxMenu(b);});
  qa('[data-fxremove]').forEach(b=>b.onclick=e=>{
    e.stopPropagation();
    const owner=S.doc.clips.find(c=>(c.fx||[]).some(f=>f.id===b.dataset.fxremove));
    if(owner){owner.fx=owner.fx.filter(f=>f.id!==b.dataset.fxremove);changed('Effect removed from '+owner.name);}
    else deleteClip(b.dataset.fxremove); // legacy targeted effect clip fallback
  });
  qa('[data-rowmenu]').forEach(b=>b.onclick=e=>{e.stopPropagation();openRowMenu(b);});
  qa('[data-blendbtn]').forEach(b=>b.onclick=e=>{e.stopPropagation();openBlendMenu(b);});
  // drag the grip on the left of a layer row to reorder it (up = bring forward)
  qa('[data-grip]').forEach(grip=>{
    grip.addEventListener('pointerdown',e=>{
      const id=grip.dataset.grip; const clip=S.doc.clips.find(x=>x.id===id); if(!clip)return;
      S.layerDragId=id;
      selectClip(id);
      let moved=false;
      const moveToIndex=(targetDesc)=>{
        const desc=[...S.doc.clips].sort((a,b)=>(b.z||0)-(a.z||0));
        const cur=desc.indexOf(clip); if(cur<0||targetDesc===cur)return;
        desc.splice(cur,1); desc.splice(targetDesc,0,clip);
        desc.forEach((c,i)=>c.z=desc.length-1-i);
        moved=true;
        renderPanel(); // rows re-render live under the pointer (window listeners survive)
      };
      let groupDropTarget=null;
      const move=ev=>{
        const rows=[...document.querySelectorAll('[data-layer]')];
        if(!rows.length)return;
        // Dropping a layer onto an effect row (or an effect row onto a layer)
        // adds that layer to the effect's group instead of reordering.
        const hoverRow=rows.find(r=>{const b=r.getBoundingClientRect();return ev.clientY>=b.top&&ev.clientY<=b.bottom;});
        let groupPair=null;
        if(hoverRow&&hoverRow.dataset.layer!==id){
          const other=S.doc.clips.find(x=>x.id===hoverRow.dataset.layer);
          if(other&&((clip.kind==='effect')!==(other.kind==='effect')))groupPair={effectClip:clip.kind==='effect'?clip:other,objClip:clip.kind==='effect'?other:clip,rowEl:hoverRow};
        }
        rows.forEach(r=>r.classList.toggle('drop-group',!!groupPair&&r===groupPair.rowEl));
        groupDropTarget=groupPair;
        if(groupPair)return; // aiming at a group drop: don't reorder
        let target=rows.length-1;
        for(let i=0;i<rows.length;i++){const r=rows[i].getBoundingClientRect();if(ev.clientY<r.top+r.height/2){target=i;break;}}
        moveToIndex(target);
      };
      const up=()=>{
        window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
        S.layerDragId=null;
        document.querySelectorAll('.drop-group').forEach(r=>r.classList.remove('drop-group'));
        const gd=groupDropTarget; groupDropTarget=null;
        if(gd){
          const fx=gd.effectClip;
          fx.targetIds=fx.targetIds||(fx.targetId?[fx.targetId]:[]);
          delete fx.targetId;
          if(fx.targetIds.includes(gd.objClip.id)){toast(gd.objClip.name+' is already in this group effect');renderPanel();}
          else{fx.targetIds.push(gd.objClip.id);changed(`Added ${gd.objClip.name} to group effect`);}
          return;
        }
        if(moved)changed('Layer reordered');
        else renderPanel();
      };
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',up);
      e.preventDefault();
    });
  });
  qa('[data-eye]').forEach(b=>b.onclick=()=>{const c=S.doc.clips.find(x=>x.id===b.dataset.eye);if(c){c.visible=!c.visible;changed();}});
  qa('[data-dellayer]').forEach(b=>b.onclick=()=>{deleteClip(b.dataset.dellayer);});
  qa('[data-lock]').forEach(b=>b.onclick=()=>{const c=S.doc.clips.find(x=>x.id===b.dataset.lock);if(c){c.locked=!c.locked;changed(c.locked?'Position locked on canvas: '+c.name:'Position unlocked: '+c.name);}});
  qa('[data-font]').forEach(b=>b.onclick=()=>{const c=selClip();if(c&&(c.type==='text'||c.type==='logo')){c.params.fontFamily=b.dataset.font;changed();toast('Font “'+b.dataset.font+'” applied to '+c.name);}else toast('Select a text layer first, then pick its font here.');});
  // audio panel
  const dz=q('#audioDrop');
  if(dz){
    dz.addEventListener('click',e=>{if(e.target.closest('button'))return;$('#audioInput').click();});
    wireDropzone(dz,files=>handleAudioFiles(files));
    const cs=q('#chooseSongBtn2'); if(cs)cs.onclick=e=>{e.stopPropagation();$('#audioInput').click();};
    const db=q('#demoBtn2'); if(db)db.onclick=e=>{e.stopPropagation();loadDemoSong();};
    const sp=q('#splitStemsBtn'); if(sp)sp.onclick=()=>toast('Stem splitting is a server feature and is not in this local app. Upload stems as separate files and label each role above.',{duration:6500});
  }
  qa('[data-role]').forEach(sel=>sel.onchange=()=>{const m=S.doc.audioTracks.find(t=>t.id===sel.dataset.role);const rt=tracks.find(t=>t.id===m.id);if(m){m.role=sel.value;if(rt)rt.role=sel.value;changed('Stem role changed');}});
  qa('[data-mute]').forEach(b=>b.onclick=()=>{const m=S.doc.audioTracks.find(t=>t.id===b.dataset.mute);if(m){m.muted=!m.muted;const rt=tracks.find(t=>t.id===m.id);if(rt)rt.muted=m.muted;applyGains();renderPanel();}});
  qa('[data-solo]').forEach(b=>b.onclick=()=>{const m=S.doc.audioTracks.find(t=>t.id===b.dataset.solo);if(m){m.solo=!m.solo;const rt=tracks.find(t=>t.id===m.id);if(rt)rt.solo=m.solo;applyGains();renderPanel();}});
  qa('[data-removetrack]').forEach(b=>b.onclick=()=>removeTrack(b.dataset.removetrack));
  qa('[data-addtimeline]').forEach(b=>b.onclick=()=>{
    const tr=tracks.find(t=>t.id===b.dataset.addtimeline); if(!tr)return;
    ensureAudioClips();
    const ac=makeAudioClip(tr,{start:clamp(S.time,0,7200)});
    S.doc.audioClips.push(ac);
    changed('Added to the timeline at the playhead');
    selectAudioClip(ac.id);
  });
  // clicking a song row in the Audio panel selects its timeline clip (so
  // Del / Ctrl+X / Ctrl+D etc. work on it exactly like on visual clips)
  document.querySelectorAll('#panelBody .row-item[data-track]').forEach(row=>{
    row.addEventListener('click',e=>{
      if(e.target.closest('button,select,input'))return;
      const tid=row.dataset.track;
      const clip=audioClipsList().find(c=>c.trackId===tid);
      if(clip){
        selectAudioClip(clip.id);
        requestAnimationFrame(()=>{const el=document.querySelector(`[data-audioclip="${clip.id}"]`);if(el)el.scrollIntoView({block:'center',inline:'center'});});
      } else toast('This song is not on the timeline yet — click + on its row to place it at the playhead.');
    });
  });
  // transform panel: drag a transition onto a timeline cut, or click to apply
  qa('[data-trtype]').forEach(card=>{
    card.addEventListener('dragstart',e=>{
      S._dragTrType=card.dataset.trtype;
      try{e.dataTransfer.setData('text/plain','pulseviz-transition:'+card.dataset.trtype);e.dataTransfer.effectAllowed='copy';}catch(err){}
      showCutMarkers();
    });
    card.addEventListener('dragend',()=>{S._dragTrType=null;clearCutMarkers();hideDropLine();});
    card.onclick=()=>applyTransitionAtPlayhead(card.dataset.trtype);
  });
  // templates project tab
  const aSeg=q('#aspectSeg'); if(aSeg)aSeg.querySelectorAll('button').forEach(b=>b.onclick=()=>setAspect(b.dataset.v));
  const bgDir=q('#bgDir'); if(bgDir)bgDir.onchange=()=>{S.doc.background.direction=bgDir.value;changed();};
  bindColorInputs($('#panelBody'));
  // lyrics
  const applyL=q('#applyLyricsBtn'); if(applyL)applyL.onclick=applyLyricsFromPanel;
  const upL=q('#uploadLrcBtn'); if(upL)upL.onclick=()=>$('#lrcInput').click();
  const dmL=q('#demoLyricsBtn'); if(dmL)dmL.onclick=()=>{const ta=q('#lyricsText');ta.value=demoLyricsText();applyLyricsFromPanel();};
  const trB=q('#transcribeBtn'); if(trB)trB.onclick=()=>toast('Transcription uploads audio to a server, so it is not part of this local app. Paste lyrics or load an .lrc file instead.',{duration:6500});
  const clL=q('#clearLyricsBtn'); if(clL)clL.onclick=()=>{S.doc.lyricsCues=[];S.doc.lyricsText='';S.doc.clips=S.doc.clips.filter(c=>c.kind!=='lyrics');changed('Lyrics removed');};
  qa('[data-cue]').forEach((el,i)=>el.onclick=()=>{const c=S.doc.lyricsCues[i];if(c)seek(c.start+.01);});
  // brand
  const addBc=q('#addBrandColorBtn'); if(addBc)addBc.onclick=()=>{S.doc.brandColors.push(q('#brandNewColor').value);changed('Colour added to palette');};
  const addLogo=q('#addLogoBtn'); if(addLogo)addLogo.onclick=()=>{const tt=q('#brandLogoText').value.trim()||'WM';addElement('logo',tt);};
}
function bindColorInputs(scope){
  (scope||document).querySelectorAll('[data-color]').forEach(inp=>{
    inp.addEventListener('input',()=>{
      const [group,idx]=inp.dataset.color.split(':'); const val=inp.value;
      const arr=group==='bg'?S.doc.background.colors:S.doc.brandColors;
      arr[+idx]=val;
      const sw=inp.closest('.color-swatch'); if(sw)sw.style.background=val;
      const hex=scope.querySelector(`[data-hex="${group}:${idx}"]`); if(hex)hex.value=val.toUpperCase();
      drawPreview();
    });
    inp.addEventListener('change',()=>changed('Colour changed'));
  });
  (scope||document).querySelectorAll('[data-hex]').forEach(inp=>{
    inp.addEventListener('change',()=>{
      const [group,idx]=inp.dataset.hex.split(':'); let v=inp.value.trim(); if(!v.startsWith('#'))v='#'+v;
      if(!/^#[0-9a-fA-F]{6}$/.test(v)){toast('Hex colour needs 6 digits, like #0ea5e9.',{error:true});return;}
      const arr=group==='bg'?S.doc.background.colors:S.doc.brandColors; arr[+idx]=v; changed('Colour changed'); renderPanel();
    });
  });
  (scope||document).querySelectorAll('[data-delcolor]').forEach(b=>b.onclick=()=>{
    const [group,idx]=b.dataset.delcolor.split(':'); const arr=group==='bg'?S.doc.background.colors:S.doc.brandColors;
    if(arr.length<=1){toast('A palette needs at least one colour.',{error:true});return;}
    arr.splice(+idx,1); changed('Colour removed');
  });
}
function drawTypeThumb(cv,kind,type){
  const ctx=cv.getContext('2d'), W=cv.width,H=cv.height;
  const reg=(kind==='visualizer'?WMV.VIS:WMV.OVERLAYS)[type]; if(!reg)return;
  const doc={background:{colors:['#0a0c14','#131826'],direction:'to-bottom'},clips:[],lyricsCues:[]};
  const clip=makeClip(kind,type,{start:0,duration:10,z:0}); doc.clips.push(clip);
  WMV.drawScene(ctx,W,H,doc,WMV.fakeFrame(1.8,S.bpm),1.8,{image:resolveImage,frameFor:(c,f)=>f,cues:[]});
}
function drawTemplateThumb(cv,tpl){
  const ctx=cv.getContext('2d'), W=cv.width,H=cv.height;
  const clips=tpl.build().map((c,i)=>({...c,id:uid(),start:0,duration:16,z:i,visible:true,opacity:1,react:{source:'master',feature:'loudness',amount:1}}));
  const doc={background:tpl.bg,clips,lyricsCues:[]};
  WMV.drawScene(ctx,W,H,doc,WMV.fakeFrame(2.2,S.bpm),2.2,{image:resolveImage,frameFor:(c,f)=>f,cues:[]});
}
function wireDropzone(el,onFiles){
  ['dragenter','dragover'].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.add('drag');}));
  ['dragleave','drop'].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.remove('drag');}));
  el.addEventListener('drop',e=>{const fs=[...e.dataTransfer.files];if(fs.length)onFiles(fs,e);});
}

/* ---------------- adding clips / templates ---------------- */
function nextZ(){return S.doc.clips.reduce((m,c)=>Math.max(m,c.z||0),-1)+1;}
function addClipOfKind(kind,type){
  const dur=songDuration()||12;
  const start=clamp(S.time,0,Math.max(0,dur-1));
  // Panel/menu effects are GENERAL effect layers (whole frame by default;
  // tick layers in the effect's Style tab to make it a group effect).
  // Layer-specific effects are added via the layer row's "+ Effect" button.
  const c=makeClip(kind,type,{start,duration:kind==='effect'?Math.min(10,Math.max(2,dur-start)):Math.max(2,dur-start)});
  if(kind==='effect'){
    const gids=effectiveGroupIds();
    if(gids.length>=2){c.targetIds=gids.slice();delete c.targetId;} // group selected -> group effect on exactly those layers
  }
  S.doc.clips.push(c); S.selectedId=c.id; S.multiSel=[c.id]; S.editSingle=null;
  changed((kind==='visualizer'?'Visualizer':kind==='overlay'?'Overlay':'Effect')+' added');
  toast(`${c.name} added at ${fmtTime(start)}`);
}
function addElement(act,logoText){
  const dur=songDuration()||12;
  let c=null;
  if(act==='text')c=makeClip('element','text',{start:0,duration:dur,frame:{x:.1,y:.4,w:.8,h:.18},name:'Title',params:{text:'Your Title',fontFamily:'Bebas Neue',size:85,color:'#ffffff',align:'center',weight:700,letterSpacing:2,glow:.3}});
  else if(act==='image'){S.pendingImage={mode:'add-element'};$('#imageInput').click();return;}
  else if(act==='video'){S.pendingVideoAt=null;S.pendingVideoReplace=null;$('#videoInput').click();return;}
  else if(act==='logo')c=makeClip('element','logo',{start:0,duration:dur,frame:{x:.42,y:.18,w:.16,h:.28},name:'Logo',params:{text:(logoText||'WM').toUpperCase().slice(0,4),fontFamily:'Bebas Neue',size:50,color:S.doc.brandColors[0]||'#0ea5e9',textColor:'#ffffff'}});
  else if(act==='shape')c=makeClip('element','shape',{start:0,duration:dur,frame:{x:.36,y:.36,w:.28,h:.28},name:'Shape',params:{shape:'rectangle',color:'#38bdf8',corner:.08,gradient:false,colors:['#38bdf8','#a855f7'],reactivity:1}});
  else if(act==='backdrop'){c=makeClip('element','shape',{start:0,duration:dur,frame:{x:0,y:0,w:1,h:1},name:'Gradient backdrop',params:{shape:'rectangle',color:'#111827',corner:0,gradient:true,colors:[...S.doc.background.colors],opacity:1}});c.z=-100;sortZ();}
  if(c){S.doc.clips.push(c);S.selectedId=c.id;S.multiSel=[c.id];S.editSingle=null;changed('Element added');toast(c.name+' added — edit it in the inspector');}
}
function sortZ(){const sorted=[...S.doc.clips].sort((a,b)=>(a.z||0)-(b.z||0));sorted.forEach((c,i)=>c.z=i);}
/* Move a layer one step forward/back in the stacking order by swapping z with its
   neighbour. (Simply incrementing z by 1 ties with the neighbour and, after the
   stable re-sort in sortZ, nothing visibly changed — layers felt stuck.) */
function moveLayerZ(clip,dir){
  const sorted=[...S.doc.clips].sort((a,b)=>(a.z||0)-(b.z||0));
  const i=sorted.indexOf(clip); const j=i+dir;
  if(i<0||j<0||j>=sorted.length)return;
  const other=sorted[j]; const tmp=clip.z||0; clip.z=other.z||0; other.z=tmp;
  sortZ();
}
function applyTemplate(id){
  const tpl=WMV.TEMPLATES.find(t=>t.id===id); if(!tpl)return;
  pushHistory();
  const dur=Math.max(songDuration(),12);
  const kept=S.doc.clips.filter(c=>c.kind==='lyrics');
  const fresh=tpl.build().map((c,i)=>({...clone(c),id:uid(),lane:newLaneId(c.kind),start:0,duration:dur,z:i,visible:true,opacity:1,react:{source:'master',feature:'loudness',amount:1}}));
  kept.forEach((c,i)=>{c.z=fresh.length+i;});
  S.doc.clips=[...fresh,...kept];
  S.doc.background=clone(tpl.bg);
  S.selectedId=fresh[0]?fresh[0].id:null;
  changed(null,true);
  toast('Template “'+tpl.name+'” applied — your audio stays',{actionLabel:'Undo',onAction:undo,duration:6000});
}
function ensureLyricsClip(){
  let c=S.doc.clips.find(x=>x.kind==='lyrics');
  if(!c){c={id:uid(),kind:'lyrics',type:'lyrics',name:'Lyrics',start:0,duration:Math.max(songDuration(),12),z:nextZ(),visible:true,opacity:1,frame:{x:.05,y:.7,w:.9,h:.24},params:{size:.3,color:'#ffffff',fontFamily:'Inter',weight:800,glow:.5},react:{source:'master',feature:'loudness',amount:1}};S.doc.clips.push(c);}
  else{c.duration=Math.max(songDuration(),cuesEnd(),12);}
  return c;
}
function cuesEnd(){return (S.doc.lyricsCues||[]).reduce((m,c)=>Math.max(m,c.end),0);}
function parseLyrics(text){
  const lines=text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const cues=[]; const re=/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/;
  const dur=songDuration()||30;
  lines.forEach((ln,i)=>{
    const m=ln.match(re);
    if(m&&m[3])cues.push({start:parseInt(m[1],10)*60+parseFloat(m[2]),end:0,text:m[3]});
    else if(!ln.startsWith('['))cues.push({start:(i/Math.max(1,lines.length))*dur,end:0,text:ln});
  });
  cues.sort((a,b)=>a.start-b.start);
  cues.forEach((c,i)=>{c.end=i<cues.length-1?Math.max(c.start+.4,cues[i+1].start-.05):Math.min(dur,c.start+4);if(c.end<=c.start)c.end=c.start+.6;});
  return cues;
}
function demoLyricsText(){
  return ['Neon lights are burning up the midnight road','Your heart is beating right in time with the bass','We chase the horizon where the skyline glows','And every hit takes us higher, higher'];
}
function applyLyricsFromPanel(){
  const ta=$('#lyricsText'); const text=ta.value;
  const cues=parseLyrics(text);
  if(!cues.length){toast('No lyrics found. One line per lyric line, or LRC with [mm:ss.xx] times.',{error:true});return;}
  S.doc.lyricsText=text; S.doc.lyricsCues=cues;
  const c=ensureLyricsClip(); S.selectedId=c.id;
  changed('Lyrics added');
  toast(cues.length+' lyric lines timed to the song');
}

/* ---------------- inspector ---------------- */
function paramControl(pname,p,val,clip){
  const path='params.'+p.k; // was pname: callers passing a display name (e.g. 'reactAmount', 'size2') wrote to a dead field
  if(p.type==='toggle')return `<div class="toggle-row"><label>${esc(p.label||pname)}</label><button class="switch ${val?'on':''}" data-set="${path}" data-type="bool" role="switch" aria-checked="${!!val}"></button></div>`;
  if(p.type==='select')return `<label class="field"><span>${esc(p.label||pname)}</span><select class="inp" data-set="${path}" data-type="select">${p.options.map(o=>`<option value="${o[0]}" ${String(val)===String(o[0])?'selected':''}>${o[1]}</option>`).join('')}</select></label>`;
  if(p.type==='colors'){
    const cols=(val&&val.length?val:['#22d3ee','#a855f7','#f472b6']).slice(0,6);
    return `<label class="field"><span>${esc(p.label||'Colours')}</span></label>`
    +`<div class="pal-bar" data-palbar title="Click to pick a palette" style="background:linear-gradient(90deg,${cols.map(esc).join(',')})"></div>`
    +`<div class="pal-count">${cols.length} of 6 colors</div>`
    +`<div class="pal-chips">${cols.map((c,i)=>`<span class="pal-chip" style="background:${esc(c)}" title="${esc(c)}"><button type="button" class="pal-chip-x" data-delcolor="${i}" title="Remove color">×</button><input type="color" value="${esc(c)}" data-set="params.colors.${i}" data-type="color"></span>`).join('')}${cols.length<6?`<label class="pal-chip pal-add" title="Add a color"><input type="color" value="#38bdf8" data-addcolor="1"><span>+</span></label>`:''}</div>`
    +cols.map((c,i)=>`<div class="color-row"><label class="color-swatch" style="background:${esc(c)}"><input type="color" value="${esc(c)}" data-set="params.colors.${i}" data-type="color"></label><input class="hex-inp" value="${esc(c)}" data-set="params.colors.${i}" data-type="color"></div>`).join('');
  }
  // range
  const num=typeof val==='number'?val:p.def;
  const stp=p.step>1?1:(p.step||.01); // 1-by-1 sensitivity: never generate coarse steps
  return `<div class="field"><div class="bar-row"><div class="range-row slider-bar"><span class="field-label">${esc(p.label||pname)}${p.hint?` <span class="field-hint" style="display:inline">— ${esc(p.hint)}</span>`:''}</span><input type="range" min="${p.min}" max="${p.max}" step="${stp}" value="${num}" data-set="${path}" data-type="number"></div><input class="num-out" type="number" min="${p.min}" max="${p.max}" step="${stp}" value="${num}" data-out="${path}" title="Type a value, or scroll on the slider"></div></div>`;
}
function fmtParamVal(p,v){if(p.step===1)return String(Math.round(v));return (+v).toFixed(2).replace(/\.?0+$/,'');}
function clipTypeParams(clip){
  const reg=clip.kind==='visualizer'?WMV.VIS[clip.type]:clip.kind==='overlay'?WMV.OVERLAYS[clip.type]:clip.kind==='effect'?WMV.EFFECTS[clip.type]:null;
  const list=reg?reg.params:[];
  const seen=new Set(); const out=[];
  for(const p of list){if(seen.has(p.k))continue;seen.add(p.k);out.push(p);}
  return out;
}
function hueSliderHtml(clip){
  const v=clip.params.hue||0;
  return `<div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Hue shift</span><input type="range" id="inspHueRange" min="0" max="360" step="1" value="${v}"></div><input class="num-out" id="inspHueNum" type="number" min="0" max="360" step="1" value="${v}" title="Rotate all of this clip's colours by this many degrees"></div>`;
}
function transformSliderHtml(label,path,val,min,max,step,suffix){
  const num=typeof val==='number'?val:min;
  const outTxt=step===1?String(Math.round(num)):(+num).toFixed(2).replace(/\.?0+$/,'');
  return `<div class="field"><div class="bar-row"><div class="range-row slider-bar"><span class="field-label">${esc(label)}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${num}" data-set="${path}" data-type="number"></div><input class="num-out" type="number" min="${min}" max="${max}" step="${step}" value="${num}" data-out="${path}" title="Type a value, or scroll on the slider"></div></div>`;
}
/* Normalize type-switcher icons to one optical size: each glyph's bounding
   box is fitted into the same 18x16 target inside the 24-grid, so tiny
   icons (bars, dots) and big ones (orb, tunnel) all read at one size. */
function normalizeVizIcons(root){
  (root||document).querySelectorAll('.viz-sw svg').forEach(svg=>{
    try{
      const bb=svg.getBBox();
      if(!bb||!bb.width||!bb.height)return;
      const s=Math.min(18/bb.width,16/bb.height,1.7);
      const cx=bb.x+bb.width/2, cy=bb.y+bb.height/2;
      svg.setAttribute('viewBox',`${(cx-9/s).toFixed(2)} ${(cy-8/s).toFixed(2)} ${(18/s).toFixed(2)} ${(16/s).toFixed(2)}`);
    }catch(e){}
  });
}
function renderAudioInspector(el,ac){
  const meta=S.doc.audioTracks.find(m=>m.id===ac.trackId);
  const rt=tracks.find(t=>t.id===ac.trackId);
  const bufDur=rt&&rt.buffer?rt.buffer.duration:(meta&&meta.duration)||null;
  el.innerHTML=`<h3>${icon('music',16)} <span>Inspector</span></h3>
  <p class="sub">Audio clip · ${esc(meta?ROLE_LABEL[meta.role]||meta.role:'')}</p>
  <div class="name-clip-row"><input class="inp" id="inspAudioName" value="${esc(ac.name)}" title="Clip name"><span class="clip-on-label">Song</span><span class="mono" style="font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(meta?meta.name:'')}">${esc(meta?meta.name:'')}</span></div>
  <div class="sec-title">Timing</div>
  <div class="num-grid">
    <label class="field"><span>Start (s)</span><input class="inp" type="number" min="0" step="0.1" value="${ac.start.toFixed(1)}" data-audionum="start"></label>
    <label class="field"><span>Length (s)</span><input class="inp" type="number" min="0.2" step="0.1" value="${ac.duration.toFixed(1)}" data-audionum="duration"></label>
    <label class="field"><span>Source offset (s)</span><input class="inp" type="number" min="0" step="0.1" value="${(ac.offset||0).toFixed(1)}" data-audionum="offset"></label>
  </div>
  <div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Speed</span><input type="range" id="inspAudioSpeedRange" min="0.25" max="4" step="0.05" value="${ac.speed||1}"></div><input class="num-out" id="inspAudioSpeedNum" type="number" min="0.1" max="8" step="0.05" value="${ac.speed||1}" title="Playback speed of this audio clip (pitch follows the speed)"></div>
  <div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Fade in</span><input type="range" id="inspFadeInRange" min="0" max="10" step="0.1" value="${ac.fadeIn||0}"></div><input class="num-out" id="inspFadeInNum" type="number" min="0" max="10" step="0.1" value="${(ac.fadeIn||0).toFixed(1)}" title="Fade-in length in seconds (or drag the yellow handle at the clip's top-left corner)"></div>
  <div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Fade out</span><input type="range" id="inspFadeOutRange" min="0" max="10" step="0.1" value="${ac.fadeOut||0}"></div><input class="num-out" id="inspFadeOutNum" type="number" min="0" max="10" step="0.1" value="${(ac.fadeOut||0).toFixed(1)}" title="Fade-out length in seconds (or drag the yellow handle at the clip's top-right corner)"></div>
  <div class="sec-title">Source</div>
  <label class="field"><span>Role</span><select class="inp" id="inspAudioRole">${ROLES.map(r=>`<option value="${r}" ${meta&&meta.role===r?'selected':''}>${ROLE_LABEL[r]}</option>`).join('')}</select></label>
  <div class="toggle-row"><label>Mute</label><button class="switch ${meta&&meta.muted?'on':''}" id="inspAudioMute" role="switch" title="Mute this song"></button></div>
  <div class="toggle-row"><label>Solo</label><button class="switch ${meta&&meta.solo?'on':''}" id="inspAudioSolo" role="switch" title="Solo this song"></button></div>
  <p class="field-hint">Drag the clip or its edges in the timeline. S or B cuts it, Ctrl+X/C/V cut/copy/paste, Ctrl+D duplicate, Del delete — the same commands as every other clip.</p>
  <div class="insp-actions">
    <button class="btn" id="inspAudioDup" title="Duplicate (Ctrl+D)">${icon('copy',14)}</button>
    <button class="btn" id="inspAudioSplit" title="Split at the playhead (S)">${icon('split',14)}</button>
    <button class="btn danger-ghost" id="inspAudioDel" title="Delete (Del)">${icon('trash',14)}</button>
  </div>`;
  const nameInp=el.querySelector('#inspAudioName');
  if(nameInp)nameInp.addEventListener('change',()=>{ac.name=nameInp.value||ac.name;changed('Audio clip renamed');});
  el.querySelectorAll('[data-audionum]').forEach(inp=>inp.addEventListener('change',()=>{
    const k=inp.dataset.audionum, v=parseFloat(inp.value); if(!isFinite(v))return;
    if(k==='start')ac.start=clamp(v,0,7200);
    else if(k==='duration')ac.duration=clamp(v,.2,bufDur!=null?Math.max(.2,(bufDur-(ac.offset||0))/Math.max(.1,ac.speed||1)):7200);
    else ac.offset=clamp(v,0,bufDur!=null?Math.max(0,bufDur-ac.duration*Math.max(.1,ac.speed||1)):7200);
    changed('Audio clip timing updated'); restartAudioIfPlaying();
  }));
  const roleSel=el.querySelector('#inspAudioRole');
  if(roleSel)roleSel.onchange=()=>{if(meta){meta.role=roleSel.value;if(rt)rt.role=roleSel.value;}changed('Song role changed');};
  const aspR=el.querySelector('#inspAudioSpeedRange'), aspN=el.querySelector('#inspAudioSpeedNum');
  const applyAsp=v=>{ac.speed=clamp(v,.1,8);if(aspR)aspR.value=ac.speed;if(aspN)aspN.value=ac.speed;drawPreview();};
  if(aspR){aspR.addEventListener('input',()=>applyAsp(parseFloat(aspR.value)));aspR.addEventListener('change',()=>{changed('Audio speed '+ac.speed+'x');restartAudioIfPlaying();});}
  if(aspN)aspN.addEventListener('change',()=>{applyAsp(parseFloat(aspN.value)||1);changed('Audio speed '+ac.speed+'x');restartAudioIfPlaying();});
  const fiR=el.querySelector('#inspFadeInRange'), fiN=el.querySelector('#inspFadeInNum'), foR=el.querySelector('#inspFadeOutRange'), foN=el.querySelector('#inspFadeOutNum');
  const applyFade=(key,v,r,n)=>{ac[key]=clamp(v,0,Math.min(10,ac.duration));if(r)r.value=ac[key];if(n)n.value=ac[key].toFixed(1);drawPreview();drawWaveBase();renderTimelineClipsOnly();};
  if(fiR){fiR.addEventListener('input',()=>applyFade('fadeIn',parseFloat(fiR.value),fiR,fiN));fiR.addEventListener('change',()=>{changed('Fade in '+ac.fadeIn.toFixed(1)+'s');restartAudioIfPlaying();});}
  if(fiN)fiN.addEventListener('change',()=>{applyFade('fadeIn',parseFloat(fiN.value)||0,fiR,fiN);changed('Fade in '+ac.fadeIn.toFixed(1)+'s');restartAudioIfPlaying();});
  if(foR){foR.addEventListener('input',()=>applyFade('fadeOut',parseFloat(foR.value),foR,foN));foR.addEventListener('change',()=>{changed('Fade out '+ac.fadeOut.toFixed(1)+'s');restartAudioIfPlaying();});}
  if(foN)foN.addEventListener('change',()=>{applyFade('fadeOut',parseFloat(foN.value)||0,foR,foN);changed('Fade out '+ac.fadeOut.toFixed(1)+'s');restartAudioIfPlaying();});
  const muteB=el.querySelector('#inspAudioMute');
  if(muteB)muteB.onclick=()=>{if(meta){meta.muted=!meta.muted;if(rt)rt.muted=meta.muted;}applyGains();renderInspector();renderTimelineClipsOnly();if(S.panel==='audio')renderPanel();};
  const soloB=el.querySelector('#inspAudioSolo');
  if(soloB)soloB.onclick=()=>{if(meta){meta.solo=!meta.solo;if(rt)rt.solo=meta.solo;}applyGains();renderInspector();renderTimelineClipsOnly();if(S.panel==='audio')renderPanel();};
  const dup=el.querySelector('#inspAudioDup'); if(dup)dup.onclick=()=>duplicateAudioClip(ac.id);
  const spl=el.querySelector('#inspAudioSplit'); if(spl)spl.onclick=()=>splitSelected();
  const del=el.querySelector('#inspAudioDel'); if(del)del.onclick=()=>deleteAudioClip(ac.id);
}
function renderTransitionInspector(el,tr){
  const from=S.doc.clips.find(c=>c.id===tr.fromId), to=S.doc.clips.find(c=>c.id===tr.toId);
  const lab=trLabelOf(tr.type);
  const pos=tr.pos||'center', ease=tr.ease||'smooth', amt=tr.amount!=null?tr.amount:1;
  const core=trCoreOf(tr.type), curDir=trDirOf(tr);
  const dirTypes=['slide','push','wipe','roll','clock','diag','glowSlide','stretch'];
  const showDir=dirTypes.includes(core);
  const showAmt=['slide','push','zoom','spin','roll','glowSlide','stretch','blurFade','flashBlur','zoomBlur','zoomCut','glitch'].includes(core);
  const showFlash=['flash','flashBlur'].includes(core);
  const showGrid=core==='grid';
  const showZoomDir=core==='zoomCut'||core==='zoom';
  el.innerHTML=`<h3>${icon('transform',16)} <span>Inspector</span></h3>
  <p class="sub">Transition · ${esc(lab)}</p>
  <div class="rname" style="margin-bottom:8px">${esc(from?from.name:'?')} → ${esc(to?to.name:'?')}</div>
  <div class="sec-title">Transition — click to change</div>
  <div class="tr-sw-grid">${(WMV.TRANSITIONS||[]).map(t=>{const pv=trPreviewStyle(t.id);return `<button class="tr-sw ${core===t.id?'active':''}" data-trsw="${t.id}" title="${esc(t.label)}"><span class="tr-prev" style="display:block;height:22px"><span class="tr-prev-in" style="clip-path:${pv.clip};${pv.tr}"></span></span></button>`;}).join('')}</div>
  <div class="sec-title">Timing</div>
  <label class="field"><span>Position on the cut</span>
    <div class="seg" id="trPosSeg">
      <button data-trpos="before" class="${pos==='before'?'active':''}" title="Transition plays out before the cut, finishing exactly on it">Before cut</button>
      <button data-trpos="center" class="${pos==='center'?'active':''}" title="Transition is centred on the cut (half on each clip)">Centred</button>
      <button data-trpos="after" class="${pos==='after'?'active':''}" title="Transition starts on the cut and plays into the next clip">After cut</button>
    </div></label>
  <label class="field"><span>Easing</span><select class="inp" id="trEaseSel">
    ${[['smooth','Smooth (ease in-out)'],['linear','Linear'],['easeIn','Ease in'],['easeOut','Ease out']].map(o=>`<option value="${o[0]}" ${ease===o[0]?'selected':''}>${o[1]}</option>`).join('')}
  </select></label>
  <div class="sec-title">Movement</div>
  <div class="dir-pad dpad ${showDir?'':'is-disabled'}" style="margin-bottom:10px" role="group" aria-label="Transition direction">${['top-left','top','top-right','left',null,'right','bottom-left','bottom','bottom-right'].map(dd=>dd?`<button class="dir-btn ${showDir&&curDir===dd?'on':''}" data-trdir="${dd}" title="${dd==='left'?'Moves left (in from the right)':dd==='right'?'Moves right (in from the left)':dd==='top'?'Moves up (in from below)':dd==='bottom'?'Moves down (in from above)':dd}" aria-label="${dd}">${{'top-left':'↖','top':'▲','top-right':'↗','left':'◀','right':'▶','bottom-left':'↙','bottom':'▼','bottom-right':'↘'}[dd]}</button>`:'<span class="dir-pad-center"></span>').join('')}</div>
  ${showDir?'':'<p class="field-hint" style="margin:0 0 10px">This transform has no direction.</p>'}
  <label class="field"><span>Direction</span><select class="inp" id="trDirSel" ${showDir?'':'disabled'}>${[['left','To left'],['right','To right'],['top','To top'],['bottom','To bottom'],['top-left','To top-left'],['top-right','To top-right'],['bottom-left','To bottom-left'],['bottom-right','To bottom-right']].map(o=>`<option value="${o[0]}" ${curDir===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label>
  ${showFlash?`<div class="seg" style="margin-bottom:10px"><button data-trflash="white" class="${(tr.flashColor||'white')==='white'?'active':''}" title="White flash">White</button><button data-trflash="black" class="${tr.flashColor==='black'?'active':''}" title="Black flash">Black</button></div>`:''}
  ${showGrid?`<div class="seg" style="margin-bottom:10px"><button data-trgrid="rows" class="${(tr.gridMode||'random')==='rows'?'active':''}" title="Tiles complete row by row">Row by row</button><button data-trgrid="random" class="${(tr.gridMode||'random')==='random'?'active':''}" title="Tiles complete in random order">Random</button></div>`:''}
  ${showZoomDir?`<div class="seg" style="margin-bottom:10px"><button data-trzoomdir="in" class="${(tr.zoomDir||'in')==='in'?'active':''}" title="${core==='zoomCut'?'Zoom in, cut, pull back out':'Outgoing zooms in and away; incoming grows into place'}">${core==='zoomCut'?'Zoom cut in':'Zoom in'}</button><button data-trzoomdir="out" class="${tr.zoomDir==='out'?'active':''}" title="${core==='zoomCut'?'Zoom out, cut, push back in':'Outgoing shrinks away; incoming grows back from that point'}">${core==='zoomCut'?'Zoom cut out':'Zoom out'}</button></div>`:''}
  <div class="bar-row ${showAmt?'':'amount-disabled'}"><div class="range-row slider-bar"><span class="field-label">Distance</span><input type="range" id="trAmtRange" min="0.3" max="2" step="0.05" value="${amt}" ${showAmt?'':'disabled'}></div><input class="num-out" id="trAmtNum" type="number" min="0.3" max="2" step="0.05" value="${(+amt).toFixed(2)}" title="${showAmt?'How far the clips travel / scale during the transition':'This transform has no distance'}" ${showAmt?'':'disabled'}></div>
  <div class="bar-row ${['slide','push','glowSlide','roll'].includes(core)?'':'amount-disabled'}"><div class="range-row slider-bar"><span class="field-label">Anticipation</span><input type="range" id="trAntRange" min="0" max="0.5" step="0.01" value="${tr.ant||0}" ${['slide','push','glowSlide','roll'].includes(core)?'':'disabled'}></div><input class="num-out" id="trAntNum" type="number" min="0" max="0.5" step="0.01" value="${(tr.ant||0).toFixed(2)}" title="Pull back against the travel direction at the start" ${['slide','push','glowSlide','roll'].includes(core)?'':'disabled'}></div>
  <div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Delay (s)</span><input type="range" id="trDelayRange" min="0" max="2" step="0.05" value="${tr.delay||0}"></div><input class="num-out" id="trDelayNum" type="number" min="0" max="2" step="0.05" value="${(tr.delay||0).toFixed(2)}" title="Shift the whole transition later by this many seconds"></div>
  <div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Duration (s)</span><input type="range" id="trDurRange" min="0.2" max="5" step="0.05" value="${tr.dur||1.6}"></div><input class="num-out" id="trDurNum" type="number" min="0.2" max="5" step="0.05" value="${(tr.dur||1.6).toFixed(2)}" title="Transition duration in seconds"></div>
  <p class="field-hint">The outgoing clip finishes its animation first, then the incoming one plays in — nothing is cut off halfway.</p>
  <p class="field-hint">Drag the purple strip's edges in the timeline to resize, or press Del to remove it.</p>
  <div class="insp-actions"><button class="btn danger-ghost" id="trDelBtn">${icon('trash',14)} Remove transition</button></div>`;
  el.querySelectorAll('[data-trsw]').forEach(b=>b.onclick=()=>{
    if(!tr.dir)tr.dir=trDirOf(tr);
    tr.type=b.dataset.trsw;
    changed('Transition changed to '+trLabelOf(tr.type));
  });
  const rng=el.querySelector('#trDurRange'), num=el.querySelector('#trDurNum');
  const fmtD=v=>(+v).toFixed(2);
  const apply=v=>{tr.dur=clamp(v,.2,5);if(rng)rng.value=tr.dur;if(num)num.value=fmtD(tr.dur);drawPreview();renderTimelineClipsOnly();};
  if(rng){rng.addEventListener('input',()=>apply(parseFloat(rng.value)));rng.addEventListener('change',()=>changed('Transition length '+tr.dur.toFixed(2)+'s'));}
  if(num)num.addEventListener('change',()=>{apply(parseFloat(num.value)||.8);changed('Transition length '+tr.dur.toFixed(2)+'s');});
  el.querySelectorAll('[data-trpos]').forEach(b=>b.onclick=()=>{tr.pos=b.dataset.trpos;changed('Transition position: '+(tr.pos==='before'?'before the cut':tr.pos==='after'?'after the cut':'centred on the cut'));});
  const easeSel=el.querySelector('#trEaseSel');
  if(easeSel)easeSel.onchange=()=>{tr.ease=easeSel.value;changed('Transition easing updated');};
  const amtR=el.querySelector('#trAmtRange'), amtN=el.querySelector('#trAmtNum');
  const applyAmt=v=>{tr.amount=clamp(v,.3,2);if(amtR)amtR.value=tr.amount;if(amtN)amtN.value=fmtD(tr.amount);drawPreview();};
  if(amtR){amtR.addEventListener('input',()=>applyAmt(parseFloat(amtR.value)));amtR.addEventListener('change',()=>changed('Transition amount '+tr.amount.toFixed(2)));}
  if(amtN)amtN.addEventListener('change',()=>{applyAmt(parseFloat(amtN.value)||1);changed('Transition amount '+tr.amount.toFixed(2));});
  const antR=el.querySelector('#trAntRange'), antN=el.querySelector('#trAntNum');
  const applyAnt=v=>{tr.ant=clamp(v,0,.5);if(antR)antR.value=tr.ant;if(antN)antN.value=fmtD(tr.ant);drawPreview();};
  if(antR){antR.addEventListener('input',()=>applyAnt(parseFloat(antR.value)));antR.addEventListener('change',()=>changed('Anticipation updated'));}
  if(antN)antN.addEventListener('change',()=>{applyAnt(parseFloat(antN.value)||0);changed('Anticipation updated');});
  const dlyR=el.querySelector('#trDelayRange'), dlyN=el.querySelector('#trDelayNum');
  const applyDly=v=>{tr.delay=clamp(v,0,2);if(dlyR)dlyR.value=tr.delay;if(dlyN)dlyN.value=fmtD(tr.delay);drawPreview();renderTimelineClipsOnly();};
  if(dlyR){dlyR.addEventListener('input',()=>applyDly(parseFloat(dlyR.value)));dlyR.addEventListener('change',()=>changed('Transition delay updated'));}
  if(dlyN)dlyN.addEventListener('change',()=>{applyDly(parseFloat(dlyN.value)||0);changed('Transition delay updated');});
  const dirSel=el.querySelector('#trDirSel');
  if(dirSel)dirSel.onchange=()=>{tr.dir=dirSel.value;tr.type=core;changed('Direction: '+tr.dir);};
  el.querySelectorAll('[data-trdir]').forEach(b=>b.onclick=()=>{tr.dir=b.dataset.trdir;tr.type=core;changed('Transition direction: '+tr.dir);});
  el.querySelectorAll('[data-trflash]').forEach(b=>b.onclick=()=>{tr.flashColor=b.dataset.trflash;changed('Flash colour: '+tr.flashColor);});
  el.querySelectorAll('[data-trgrid]').forEach(b=>b.onclick=()=>{tr.gridMode=b.dataset.trgrid;changed(tr.gridMode==='rows'?'Grid: row by row':'Grid: random order');});
  el.querySelectorAll('[data-trzoomdir]').forEach(b=>b.onclick=()=>{tr.zoomDir=b.dataset.trzoomdir;changed('Zoom cut: '+(tr.zoomDir==='out'?'out':'in'));});
  const del=el.querySelector('#trDelBtn'); if(del)del.onclick=()=>deleteTransition(tr.id);
}
function ensureGroupRecord(ids){
  const members=(ids||[]).map(id=>S.doc.clips.find(c=>c.id===id)).filter(Boolean);
  if(members.length&&members[0].groupId&&members.every(m=>m.groupId===members[0].groupId)){
    const g=(S.doc.groups||[]).find(x=>x.id===members[0].groupId);
    if(g)return g;
  }
  ungroupIds(ids);
  const gid=createGroupFromSelection(ids);
  return gid?(S.doc.groups||[]).find(g=>g.id===gid):null;
}
function openGroupEffectMenu(btn,ids){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  m.innerHTML='<div class="row-menu-head">Group effect — applies to the selected layers</div>'+Object.keys(WMV.EFFECTS).map(t=>`<button data-gfx="${t}">${icon('wand',14)}<span>${esc(WMV.EFFECTS[t].label)}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-220))+'px';
  m.style.top=Math.min(r.bottom+6,window.innerHeight-420)+'px';
  m.querySelectorAll('[data-gfx]').forEach(b=>b.onclick=()=>{
    const ec=makeClip('effect',b.dataset.gfx,{});
    ec.targetIds=(ids||[]).slice(); delete ec.targetId;
    S.doc.clips.push(ec);
    closeRowMenu();
    changed(`Group effect applied to ${(ids||[]).length} layers`);
  });
  m.addEventListener('mouseleave',closeRowMenu);
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
const MOTION_TYPES_G=[['none','None'],['slide','Slide'],['fade','Fade'],['bump','Bump'],['bounce','Bounce'],['elastic','Elastic'],['pop','Pop'],['zoom','Zoom'],['flip','Flip'],['spin','Spin'],['roll','Roll'],['swing','Swing'],['sway','Sway'],['tada','Tada'],['jello','Jello'],['heartbeat','Heartbeat'],['zigzag','Zigzag'],['arc','Arc (curved path)'],['spiral','Spiral'],['drop','Drop'],['float','Float'],['shake','Shake'],['wipe','Wipe / Reveal'],['circle','Circle reveal'],['center','Center reveal'],['morph','Morph']];
const MOTION_EASES_G=[['easeOut','Ease Out'],['easeIn','Ease In'],['easeInOut','Ease In & Out'],['linear','Linear'],['hold','Hold (step)'],['custom','Custom Bezier']];
function motionSliderG(label,attr,val,min,max,step){return `<div class="bar-row"><label class="fx-param"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" ${attr}></label><input class="num-out" type="number" min="${min}" max="${max}" step="${step}" value="${val}" title="Type a value, or scroll on the slider"></div>`;}
function motionSectionG(key,title,fromWords,srcClip,staggerLabel,hideStagger){
  const m=(srcClip&&srcClip[key])||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};
  const attr=f=>`data-${key==='motionIn'?'motin':'motout'}="${f}"`;
  const hasDir=['slide','bump','bounce','elastic','flip','roll','zigzag','arc','spiral','drop','float','wipe','center'].includes(m.type);
  const hasDist=['slide','bump','bounce','elastic','roll','zigzag','arc','spiral','drop','float'].includes(m.type);
  const dirOpts=fromWords?[['left','From left'],['right','From right'],['top','From top'],['bottom','From bottom'],['top-left','From top-left'],['top-right','From top-right'],['bottom-left','From bottom-left'],['bottom-right','From bottom-right']]:[['left','To left'],['right','To right'],['top','To top'],['bottom','To bottom'],['top-left','To top-left'],['top-right','To top-right'],['bottom-left','To bottom-left'],['bottom-right','To bottom-right']];
  const effEase=m.ease||(key==='motionIn'?'easeOut':'easeIn');
  let graph='';
  if(m.type!=='none'&&window.WMV&&WMV.motionEase){
    const pts=[];
    for(let i=0;i<=24;i++){const pp=i/24;let q=WMV.motionEase(pp,effEase,m);if(!isFinite(q))q=1;q=Math.max(-.3,Math.min(1.3,q));pts.push((pp*100).toFixed(1)+','+(100-q*100).toFixed(1));}
    graph=`<svg class="ease-graph" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,25 H100 M0,50 H100 M0,75 H100 M25,0 V100 M50,0 V100 M75,0 V100" stroke="rgba(255,255,255,.06)" stroke-width="1" fill="none"/><path d="M0,100 L100,0" stroke="rgba(255,255,255,.10)" stroke-width="1" fill="none"/><polyline points="${pts.join(' ')}" fill="none" stroke="#a78bfa" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  let dirPad='';
  if(m.type!=='none'&&hasDir){
    const dirs=['top-left','top','top-right','left',null,'right','bottom-left','bottom','bottom-right'];
    const arrows={'top-left':'↖','top':'▲','top-right':'↗','left':'◀','right':'▶','bottom-left':'↙','bottom':'▼','bottom-right':'↘'};
    dirPad=`<div class="dir-pad dpad" role="group" aria-label="Motion direction">${dirs.map(d=>d?`<button class="dir-btn ${m.dir===d?'on':''}" data-dirdpad="${key}:${d}" title="${d}" aria-label="${d}">${arrows[d]}</button>`:'<span class="dir-pad-center"></span>').join('')}</div>`;
  }
  return `${title?`<div class="sec-title">${title}</div><p class="field-hint" style="margin:0 0 8px">${fromWords?'How this group enters the scene when its clips start.':'How this group leaves the scene when its clips end.'}</p>`:''}
  <label class="field"><span>Type</span><select class="inp" ${attr('type')}>${MOTION_TYPES_G.map(o=>`<option value="${o[0]}" ${m.type===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label>
  ${m.type!=='none'?`
    <label class="field"><span>Easing</span><select class="inp" ${attr('ease')}>${MOTION_EASES_G.map(o=>`<option value="${o[0]}" ${effEase===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label>
    ${graph}
    ${dirPad}
    ${effEase==='custom'?`${motionSliderG('Bezier Y1',attr('by1'),m.by1!=null?m.by1:.35,-1,2,.05)}${motionSliderG('Bezier Y2',attr('by2'),m.by2!=null?m.by2:.65,-1,2,.05)}`:''}
    ${hasDir?`<label class="field"><span>Direction</span><select class="inp" ${attr('dir')}>${dirOpts.map(o=>`<option value="${o[0]}" ${m.dir===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label>`:''}
    ${hasDist?motionSliderG('Distance',attr('dist'),m.dist!=null?m.dist:.35,0,1.5,.01):''}
    ${m.type==='arc'?motionSliderG('Path curve',attr('curve'),m.curve!=null?m.curve:.5,-1,1,.05):''}
    ${m.type==='bump'||m.type==='pop'?motionSliderG('Overshoot',attr('over'),m.over!=null?m.over:(m.type==='pop'?2.4:1.7),0,3,.1):''}
    ${['slide','bump','pop','zigzag','arc'].includes(m.type)?motionSliderG('Anticipation',attr('ant'),m.ant||0,0,.5,.01):''}
    ${m.type==='arc'||m.type==='zigzag'?`<div class="toggle-row"><label>Orient along path</label><button class="switch ${m.orient?'on':''}" data-motswitch="${key}:orient" title="Rotate the layers to follow the path direction while they move"></button></div>`:''}
    ${motionSliderG(fromWords?'Delay (s)':'Early start (s)',attr('delay'),m.delay||0,0,20,.05)}
    ${motionSliderG('Duration (s)',attr('dur'),m.dur!=null?m.dur:.6,.05,20,.05)}
    ${hideStagger?'':`<button class="btn" data-stagger="${key}" style="width:100%;justify-content:center;margin:2px 0 10px" title="Apply this motion to every group member, each starting 0.15s after the previous">${icon('plus',13)} ${staggerLabel||'Apply to group (stagger +0.15s)'}</button>`}`:''}`;
}
function openGroupReactionMenu(btn,ids){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  const targets=[['scale','Scale'],['opacity','Opacity'],['rotation','Rotation'],['offsetX','Offset X'],['offsetY','Offset Y'],['internal','Visualizer motion'],['fxAmount','Linked effects — main parameter'],['blend','Blend mode — strength']];
  m.innerHTML='<div class="row-menu-head">Add group reaction — modulates</div>'+targets.map(o=>`<button data-grxadd="${o[0]}"><span>${esc(o[1])}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-240))+'px';
  m.style.top=Math.min(r.bottom+6,window.innerHeight-360)+'px';
  m.querySelectorAll('[data-grxadd]').forEach(b=>b.onclick=()=>{
    const g=ensureGroupRecord(ids); if(!g){closeRowMenu();return;}
    g.reactions=g.reactions||[];
    const target=b.dataset.grxadd;
    const scope=target==='fxAmount'?'effect':target==='blend'?'blend':'layer';
    const rx={id:uid(),enabled:true,scope,target,source:'master',feature:'hit',amount:1,attackMs:40,decayMs:220,repeat:0,invert:false,threshold:0,curve:'linear'};
    g.reactions.push(rx);
    S.rxOpen=S.rxOpen||{}; S.rxOpen[rx.id]=true;
    closeRowMenu();
    changed('Group reaction added');
  });
  m.addEventListener('mouseleave',closeRowMenu);
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function openGroupFxMenu(btn,ids){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  m.innerHTML='<div class="row-menu-head">Add group effect</div>'+Object.keys(WMV.EFFECTS).map(t=>`<button data-grpfxtype="${t}"><span>${esc(WMV.EFFECTS[t].label)}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-240))+'px';
  m.style.maxHeight=Math.max(200,window.innerHeight-16)+'px';
  m.style.overflowY='auto';
  m.style.top=Math.max(8,Math.min(r.bottom+6,window.innerHeight-8-m.offsetHeight))+'px';
  m.querySelectorAll('[data-grpfxtype]').forEach(b=>b.onclick=()=>{
    const type=b.dataset.grpfxtype;
    const members=ids.map(id=>S.doc.clips.find(c=>c.id===id)).filter(Boolean);
    const ec=makeClip('effect',type,{});
    ec.targetIds=members.map(x=>x.id); delete ec.targetId;
    S.doc.clips.push(ec);
    S.fxOpen=S.fxOpen||{}; S.fxOpen[ec.id]=true;
    closeRowMenu();
    changed(`Group effect applied to ${members.length} layers`);
  });
  m.addEventListener('mouseleave',closeRowMenu);
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function openMotionAddMenu(btn,applyFn){
  closeRowMenu();
  const m=document.createElement('div'); m.id='rowMenu'; m.className='row-menu';
  // Single flat list of motion types — entrance vs exit is chosen afterwards
  // with the card's "When" select, not here.
  m.innerHTML=`<div class="row-menu-head">Add motion</div>`+MOTION_TYPES_G.filter(o=>o[0]!=='none').map(o=>`<button data-motadd="${o[0]}"><span>${esc(o[1])}</span></button>`).join('');
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-240))+'px';
  m.style.maxHeight=Math.max(200,window.innerHeight-16)+'px';
  m.style.overflowY='auto';
  m.style.top=Math.max(8,Math.min(r.bottom+6,window.innerHeight-8-m.offsetHeight))+'px';
  m.querySelectorAll('[data-motadd]').forEach(b=>b.onclick=()=>{
    closeRowMenu();
    if(applyFn)applyFn(b.dataset.motadd);
  });
  m.addEventListener('mouseleave',closeRowMenu);
  document.addEventListener('pointerdown',rowMenuOutside,true);
}
function renderGroupInspector(el,ids){
  const members=ids.map(id=>S.doc.clips.find(c=>c.id===id)).filter(Boolean);
  const gid=members.length&&members[0].groupId&&members.every(m=>m.groupId===members[0].groupId)?members[0].groupId:null;
  const grp=gid?(S.doc.groups||[]).find(g=>g.id===gid):null;
  const RX_T=[['scale','Scale'],['opacity','Opacity'],['rotation','Rotation'],['offsetX','Offset X'],['offsetY','Offset Y'],['internal','Visualizer motion']];
  const RX_F=[['beat','Beat'],['hit','Hit'],['kick','Kick'],['snare','Snare'],['hat','Hi-hat'],['bass','Bass'],['mids','Mid'],['highs','High'],['loudness','Loudness']];
  const RX_SCOPES_G=[['layer','Layer itself'],['effect','Linked effects'],['blend','Blend mode']];
  const RX_CURVES_G=[['linear','Linear'],['easeIn','Ease in'],['easeOut','Ease out'],['easeInOut','Ease in-out'],['exp','Exponential']];
  const opts=(list,cur)=>list.map(o=>`<option value="${o[0]}" ${cur===o[0]?'selected':''}>${esc(o[1])}</option>`).join('');
  const tab=S.grpInspTab||'style';
  const grpXms=grp?grp.extraMotions||[]:[];
  const grpMotEntries=[];
  if(members[0]&&members[0].motionIn&&members[0].motionIn.type&&members[0].motionIn.type!=='none')grpMotEntries.push({key:'prim-in',slot:'in',primary:true});
  if(members[0]&&members[0].motionOut&&members[0].motionOut.type&&members[0].motionOut.type!=='none')grpMotEntries.push({key:'prim-out',slot:'out',primary:true});
  for(const xm of grpXms)grpMotEntries.push({key:xm.id,slot:xm.slot==='out'?'out':'in',primary:false,xm});
  const animHtml=tab==='anim'?`<div class="sec-title">Motions</div>
  <p class="field-hint" style="margin:0 0 8px">Entrance/exit animations for the whole group — add as many as you like from the dropdown, toggle or delete each one. The main entrance/exit apply to every member together.</p>
  ${grpMotEntries.map(en=>{
    const open=!!(S.motOpen&&S.motOpen[en.key]);
    const slotKey=en.slot==='out'?'motionOut':'motionIn';
    const m=en.primary?members[0][slotKey]:en.xm;
    const tLabel=(MOTION_TYPES_G.find(o=>o[0]===m.type)||[])[1]||m.type;
    const enab=en.primary?members.every(x=>!x[slotKey]||x[slotKey].enabled!==false):(m.enabled!==false);
    const src=en.primary?members[0]:{[slotKey]:en.xm};
    return `<div class="rx-entry" data-grpmotentry="${en.key}"><div class="rx-head"><button class="switch ${enab?'on':''}" data-${en.primary?'grpmottoggle':'grpxmtoggle'}="${en.key}" title="Toggle motion"></button><button class="rx-title" data-${en.primary?'grpmotopen':'grpxmopen'}="${en.key}" title="${open?'Collapse':'Expand'}">${en.slot==='out'?'Exit':'Entrance'} · ${esc(tLabel)}</button><button class="mini-btn" data-${en.primary?'grpmotopen':'grpxmopen'}="${en.key}">${icon(open?'chevD':'chevR',13)}</button><button class="mini-btn danger" data-${en.primary?'grpmotdel':'grpxmdel'}="${en.key}" title="Delete this motion">${icon('trash',13)}</button></div>${open?`<div class="rx-body" ${en.primary?`data-motbody-g="${en.key}"`:`data-xmotion-grp="${en.key}"`}><label class="field"><span>When</span><select class="inp" ${en.primary?`data-grpmotwhen="${en.key}"`:`data-grpxmslot="${en.key}"`}><option value="in" ${en.slot!=='out'?'selected':''}>Entrance</option><option value="out" ${en.slot==='out'?'selected':''}>Exit</option></select></label>${motionSectionG(slotKey,'',en.slot!=='out',src,null,!en.primary)}</div>`:''}</div>`;
  }).join('')}
  <button class="btn" id="grpAddMotBtn" style="width:100%;justify-content:center">${icon('plus',14)} Add group motion</button>`:'';
  const membersHtml=tab==='style'?`<div class="sec-title">Members</div>
  ${members.map(m=>`<div class="row-item"><div class="grow"><div class="rname">${esc(m.name)}</div><div class="rsub">${esc(m.kind)} · ${fmtTime(m.start)}–${fmtTime(m.start+m.duration)}</div></div><button class="btn" data-grpedit="${m.id}" title="Edit only this layer">Edit</button></div>`).join('')}`:'';
  const grpBBox=(mem)=>{
    if(!mem||!mem.length)return null;
    let x=Infinity,y=Infinity,x2=-Infinity,y2=-Infinity;
    for(const m of mem){const f=clipFrameOf(m);x=Math.min(x,f.x);y=Math.min(y,f.y);x2=Math.max(x2,f.x+f.w);y2=Math.max(y2,f.y+f.h);}
    return {x,y,w:x2-x,h:y2-y};
  };
  const grpMemU=members.filter(m=>!m.locked);
  const grpBb=grpBBox(grpMemU.length?grpMemU:members);
  const grpMinStart=members.length?Math.min(...members.map(m=>m.start)):0;
  const grpSpan=members.length?Math.max(...members.map(m=>m.start+m.duration))-grpMinStart:0;
  const grpSlider=(label,field,val,min,max,step)=>`<div class="bar-row"><label class="fx-param"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-grpf="${field}"></label><input class="num-out" type="number" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
  const layoutHtml=tab==='layout'?`<div class="layout-top">
    <div>
      <div class="sec-title">Align</div>
      <div class="align-pad dpad" role="group" aria-label="Align group to canvas">${[['tl','↖'],['tc','▲'],['tr','↗'],['ml','◀'],['c','●'],['mr','▶'],['bl','↙'],['bc','▼'],['br','↘']].map(b=>`<button class="dir-btn" data-grpalign="${b[0]}" title="Align group">${b[1]}</button>`).join('')}</div>
    </div>
    <div class="timing-fields">
      <div class="sec-title">Timing</div>
      <label class="field"><span>Start (s)</span><input class="inp" type="number" min="0" step="0.1" value="${grpMinStart.toFixed(1)}" data-grpnum="start"></label>
      <label class="field"><span>Length (s)</span><input class="inp" type="number" min="0.2" step="0.1" value="${grpSpan.toFixed(1)}" data-grpnum="duration"></label>
    </div>
  </div>
  <div class="sec-title">Transform</div>
  <p class="field-hint" style="margin:0 0 10px">Drag on the canvas to move, resize or rotate. Shift locks the ratio while resizing.</p>
  ${grpBb?grpSlider('Position X','x',grpBb.x,-1,2,.01)+grpSlider('Position Y','y',grpBb.y,-1,2,.01)+grpSlider('Width','w',grpBb.w,.02,4,.01)+grpSlider('Height','h',grpBb.h,.02,4,.01)+grpSlider('Rotation','rot',(grpMemU[0]||members[0]).rotation||0,-180,180,1):''}`:'';
  const grpRxs=grp?grp.reactions||[]:[];
  const reactionHtml=tab==='reaction'?`<div class="sec-title">Group reactions</div>
  <p class="field-hint" style="margin:0 0 8px">Stored on the group — every entry applies to all members together. Add as many as you like from the dropdown.</p>
  ${grpRxs.map(rx=>{
    const open=!!(S.rxOpen&&S.rxOpen[rx.id]);
    const rxScope=rx.scope||'layer';
    const modOpts=rxScope==='effect'?[['fxAmount','Main parameter']]:rxScope==='blend'?[['blend','Strength']]:RX_T;
    const effTarget=rxScope==='effect'?'fxAmount':rxScope==='blend'?'blend':(RX_T.some(x=>x[0]===rx.target)?rx.target:'scale');
    const tLabel=(modOpts.find(x=>x[0]===effTarget)||[])[1]||effTarget;
    const fLabel=(RX_F.find(x=>x[0]===rx.feature)||[])[1]||rx.feature;
    const advOpen=!!(S.rxAdvOpen&&S.rxAdvOpen[rx.id]);
    return `<div class="rx-entry" data-grx="${rx.id}">
      <div class="rx-head">
        <button class="switch ${rx.enabled?'on':''}" data-grxtoggle="${rx.id}" title="${rx.enabled?'Reaction on':'Reaction off'} — click to toggle"></button>
        <button class="rx-title" data-grxopen="${rx.id}" title="${open?'Collapse':'Expand'}">${esc(tLabel)} · ${esc(fLabel)}</button>
        <canvas class="rx-meter" width="152" height="36" data-rxmeter="${rx.id}" title="Live ${esc(fLabel)} spectrum"></canvas>
        <button class="mini-btn" data-grxopen="${rx.id}">${icon(open?'chevD':'chevR',13)}</button>
        <button class="mini-btn danger" data-grxdel="${rx.id}" title="Delete this group reaction">${icon('trash',13)}</button>
      </div>
      ${open?`<div class="rx-body">
        <label class="field"><span>Applies to</span><select class="inp" data-grxfield="scope">${opts(RX_SCOPES_G,rxScope)}</select></label>
        <label class="field"><span>Modulates</span><select class="inp" data-grxfield="target">${opts(modOpts,effTarget)}</select></label>
        <label class="field"><span>Source</span><select class="inp" data-grxfield="source">${opts([['master','Whole mix'],...tracks.map(t=>[t.id,t.name])],rx.source||'master')}</select></label>
        <label class="field"><span>Follows</span><select class="inp" data-grxfield="feature">${opts(RX_F,rx.feature)}</select></label>
        <div class="bar-row"><label class="fx-param"><span>Amount</span><input type="range" min="0" max="2" step="0.05" value="${rx.amount!=null?rx.amount:1}" data-grxfield="amount"></label><input class="num-out" type="number" min="0" max="2" step="0.05" value="${rx.amount!=null?rx.amount:1}" data-grxfield="amount" data-grxout="amount"></div>
        <button class="rx-adv-toggle" data-grxadv="${rx.id}">${icon(advOpen?'chevD':'chevR',12)} Advanced</button>
        ${advOpen?`<div class="rx-adv">
        <div class="bar-row"><label class="fx-param"><span>Attack</span><input type="range" min="0" max="500" step="1" value="${rx.attackMs||0}" data-grxfield="attackMs"></label><input class="num-out" type="number" min="0" max="500" step="1" value="${rx.attackMs||0}" data-grxfield="attackMs" data-grxout="attackMs"></div>
        <div class="bar-row"><label class="fx-param"><span>Decay</span><input type="range" min="10" max="1000" step="1" value="${rx.decayMs!=null?rx.decayMs:180}" data-grxfield="decayMs"></label><input class="num-out" type="number" min="10" max="1000" step="1" value="${rx.decayMs!=null?rx.decayMs:180}" data-grxfield="decayMs" data-grxout="decayMs"></div>
        <div class="bar-row"><label class="fx-param"><span>Repeat</span><input type="range" min="0" max="8" step="1" value="${rx.repeat||0}" data-grxfield="repeat"></label><input class="num-out" type="number" min="0" max="8" step="1" value="${rx.repeat||0}" data-grxfield="repeat" data-grxout="repeat"></div>
        <div class="bar-row"><label class="fx-param"><span>Threshold</span><input type="range" min="0" max="0.95" step="0.01" value="${rx.threshold||0}" data-grxfield="threshold"></label><input class="num-out" type="number" min="0" max="0.95" step="0.01" value="${rx.threshold||0}" data-grxfield="threshold" data-grxout="threshold"></div>
        <label class="field"><span>Curve</span><select class="inp" data-grxfield="curve">${opts(RX_CURVES_G,rx.curve||'linear')}</select></label>
        <div class="toggle-row"><label>Invert</label><button class="switch ${rx.invert?'on':''}" data-grxinvert="${rx.id}" title="Invert the followed signal"></button></div>
        </div>`:''}
      </div>`:''}
    </div>`;
  }).join('')}
  <button class="btn" id="grpRxAddBtn" style="width:100%;justify-content:center">${icon('plus',14)} Add group reaction</button>`:'';
  const grpFxClips=S.doc.clips.filter(c=>c.kind==='effect'&&c.targetIds&&c.targetIds.length&&members.every(m=>c.targetIds.includes(m.id)));
  const grpFxParamsHtml=(ec)=>{
    const reg=WMV.EFFECTS[ec.type]; if(!reg)return '';
    return reg.params.map(p=>{
      const val=ec.params[p.k]!==undefined?ec.params[p.k]:p.def;
      if(p.type==='select')return `<label class="fx-param"><span>${esc(p.label)}</span><select class="inp" data-grpfxparam="${ec.id}" data-grpfxkey="${p.k}">${p.options.map(o=>`<option value="${o[0]}" ${String(val)===String(o[0])?'selected':''}>${esc(o[1])}</option>`).join('')}</select></label>`;
      if(p.type==='range'){const fstp=(p.step||.05)>1?1:(p.step||.05);return `<div class="bar-row"><label class="fx-param"><span>${esc(p.label)}</span><input type="range" min="${p.min}" max="${p.max}" step="${fstp}" value="${val}" data-grpfxparam="${ec.id}" data-grpfxkey="${p.k}"></label><input class="num-out" type="number" min="${p.min}" max="${p.max}" step="${fstp}" value="${val}"></div>`;}
      return '';
    }).join('');
  };
  const effectHtml=tab==='style'?`<div class="sec-title">Group effects</div>
  <p class="field-hint" style="margin:0 0 8px">Effects applied to every member of this group, masked to each layer's own pixels.</p>
  ${grpFxClips.length?grpFxClips.map(ec=>{
    const open=!!(S.fxOpen&&S.fxOpen[ec.id]);
    const label=(WMV.EFFECTS[ec.type]||{}).label||ec.type;
    const enab=ec.enabled!==false;
    return `<div class="rx-entry" data-grpfxentry="${ec.id}">
      <div class="rx-head">
        <button class="switch ${enab?'on':''}" data-grpfxtoggle="${ec.id}" title="${enab?'Effect on':'Effect off'} — click to toggle"></button>
        <button class="rx-title" data-grpfxopen="${ec.id}" title="${open?'Collapse':'Expand'}">${esc(label)}${ec.audioDriven?' ♪':''}</button>
        <button class="mini-btn" data-grpfxopen="${ec.id}">${icon(open?'chevD':'chevR',13)}</button>
        <button class="mini-btn danger" data-grpfxdel="${ec.id}" title="Remove effect">${icon('trash',13)}</button>
      </div>
      ${open?`<div class="rx-body">
        <p class="field-hint" style="margin:0 0 8px">group effect · whole layer duration</p>
        ${grpFxParamsHtml(ec)}
        <div class="toggle-row"><label>Auto Sync</label><button class="switch ${ec.audioDriven?'on':''}" data-grpfxaudiodrive="${ec.id}" title="Off: free-running motion. On: motion advances only with the sound."></button></div>
      </div>`:''}
    </div>`;
  }).join(''):'<p class="field-hint">No group effects yet. Add one below — it applies to every member.</p>'}
  <button class="btn" id="grpFxAddBtn" style="width:100%;justify-content:center;margin-bottom:10px">${icon('plus',14)} Add group effect</button>`:'';
  el.innerHTML=`<h3>${icon('layers',16)} <span>Inspector</span></h3>
  <p class="sub">Group · ${members.length} layers${grp?' · '+esc(grp.name):' (not saved yet)'}</p>
  <div class="seg" style="margin-bottom:10px">
    <button data-grptab="style" class="${tab==='style'?'active':''}">Style</button>
    <button data-grptab="reaction" class="${tab==='reaction'?'active':''}">Reaction</button>
    <button data-grptab="layout" class="${tab==='layout'?'active':''}">Layout</button>
    <button data-grptab="anim" class="${tab==='anim'?'active':''}">Anim</button>
  </div>
  ${grp?`<div class="name-clip-row"><input class="inp" id="grpName" value="${esc(grp.name)}" title="Group name"><span class="clip-on-label">Group</span></div>`:`<div class="name-clip-row"><span class="clip-on-label">${members.length} layers selected — Alt-click adds/removes</span></div>`}
  ${animHtml}${membersHtml}${layoutHtml}${reactionHtml}${effectHtml}
  <div class="insp-actions">${gid?`<button class="btn danger-ghost" id="grpUngroupBtn2">${icon('trash',14)} Ungroup</button>`:`<button class="btn" id="grpCreateBtn2">${icon('layers',14)} Create group from selection</button>`}</div>`;
  const nameInp=el.querySelector('#grpName');
  if(nameInp&&grp)nameInp.addEventListener('change',()=>{grp.name=nameInp.value||grp.name;changed('Group renamed');});
  el.querySelectorAll('[data-grpedit]').forEach(b=>b.onclick=()=>{S.editSingle=b.dataset.grpedit;S.selectedId=b.dataset.grpedit;S.multiSel=[b.dataset.grpedit];renderTimelineClipsOnly();renderInspector();});
  el.querySelectorAll('[data-grptab]').forEach(b=>b.onclick=()=>{S.grpInspTab=b.dataset.grptab;renderInspector();});
  el.querySelectorAll('[data-grpalign]').forEach(b=>b.onclick=()=>{
    const mem=members.filter(m=>!m.locked); if(!mem.length)return;
    let bx=Infinity,by=Infinity,bx2=-Infinity,by2=-Infinity;
    for(const m of mem){const f=clipFrameOf(m);m.frame={...f};bx=Math.min(bx,f.x);by=Math.min(by,f.y);bx2=Math.max(bx2,f.x+f.w);by2=Math.max(by2,f.y+f.h);}
    const a=b.dataset.grpalign;
    const dx=a.endsWith('l')?0-bx:a.endsWith('r')?1-bx2:.5-(bx+(bx2-bx)/2);
    const dy=a.startsWith('t')?0-by:a.startsWith('b')?1-by2:.5-(by+(by2-by)/2);
    for(const m of mem){m.frame.x+=dx;m.frame.y+=dy;}
    changed('Group aligned');
  });
  // group Layout: Timing (shift/scale all members in time) + Transform sliders
  // (group bounding box: Position X/Y, Width, Height, Rotation — same form as
  // the single-layer Layout; locked members stay out of the transform)
  el.querySelectorAll('[data-grpnum]').forEach(inp=>inp.addEventListener('change',()=>{
    const v=parseFloat(inp.value); if(isNaN(v)||!members.length)return;
    const minStart=Math.min(...members.map(m=>m.start));
    const maxEnd=Math.max(...members.map(m=>m.start+m.duration));
    if(inp.dataset.grpnum==='start'){const d=v-minStart; for(const m of members)m.start=Math.max(0,(m.start||0)+d);}
    else{const span=maxEnd-minStart; if(span>0){const k=Math.max(.05,v)/span; for(const m of members){m.start=minStart+(m.start-minStart)*k;m.duration=Math.max(.1,(m.duration||0)*k);}}}
    changed('Group timing updated');
  }));
  const grpScaleAxis=(axis,k)=>{
    const mem=members.filter(m=>!m.locked); const bb=grpBBox(mem); if(!bb||!isFinite(k))return;
    if(axis==='x'){const bc=bb.x+bb.w/2; for(const m of mem){const f=clipFrameOf(m);const cx=f.x+f.w/2;m.frame={...f,x:bc+(cx-bc)*k-f.w*k/2,w:f.w*k};}}
    else{const bc=bb.y+bb.h/2; for(const m of mem){const f=clipFrameOf(m);const cy=f.y+f.h/2;m.frame={...f,y:bc+(cy-bc)*k-f.h*k/2,h:f.h*k};}}
  };
  const grpRotate=(deg)=>{
    const mem=members.filter(m=>!m.locked); if(!mem.length||!deg)return;
    const [aw,ah]=aspectWH(S.doc.aspect), A=aw/ah;
    const bb=grpBBox(mem); if(!bb)return;
    const bcx=(bb.x+bb.w/2)*A, bcy=bb.y+bb.h/2;
    const rad=deg*Math.PI/180, cos=Math.cos(rad), sin=Math.sin(rad);
    for(const m of mem){
      const f=clipFrameOf(m);
      const cx=(f.x+f.w/2)*A, cy=f.y+f.h/2;
      const ncx=bcx+(cx-bcx)*cos-(cy-bcy)*sin, ncy=bcy+(cx-bcx)*sin+(cy-bcy)*cos;
      m.frame={...f,x:ncx/A-f.w/2,y:ncy-f.h/2};
      m.rotation=(m.rotation||0)+deg;
    }
  };
  el.querySelectorAll('[data-grpf]').forEach(inp=>{
    const applyGrpTf=()=>{
      const field=inp.dataset.grpf, v=parseFloat(inp.value);
      const mem=members.filter(m=>!m.locked); if(!mem.length||isNaN(v))return;
      const bb=grpBBox(mem); if(!bb)return;
      if(field==='x'){const d=v-bb.x; if(d)for(const m of mem)m.frame={...clipFrameOf(m),x:clipFrameOf(m).x+d};}
      else if(field==='y'){const d=v-bb.y; if(d)for(const m of mem)m.frame={...clipFrameOf(m),y:clipFrameOf(m).y+d};}
      else if(field==='w'){if(bb.w>0)grpScaleAxis('x',v/bb.w);}
      else if(field==='h'){if(bb.h>0)grpScaleAxis('y',v/bb.h);}
      else if(field==='rot'){const d=v-(mem[0].rotation||0); if(d)grpRotate(d);}
      const out=inp.closest('.bar-row')?.querySelector('.num-out'); if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyGrpTf);
    inp.addEventListener('change',()=>changed('Group transform updated'));
    const outEl=inp.closest('.bar-row')?.querySelector('.num-out');
    if(outEl)outEl.addEventListener('change',()=>{const v=parseFloat(outEl.value);if(!isNaN(v)){inp.value=v;applyGrpTf();changed('Group transform updated');}});
  });
  // group reactions (stored on the group record; add/toggle/open/delete/edit)
  el.querySelectorAll('[data-rxmeter]').forEach(m=>{
    S._rxMeterEls=S._rxMeterEls||{}; S._rxMeterInfo=S._rxMeterInfo||{};
    S._rxMeterEls[m.dataset.rxmeter]=m;
    const rx=grp&&grp.reactions?grp.reactions.find(r=>r.id===m.dataset.rxmeter):null;
    if(rx)S._rxMeterInfo[m.dataset.rxmeter]={rx};
  });
  const grpRxAddBtn=el.querySelector('#grpRxAddBtn');
  if(grpRxAddBtn)grpRxAddBtn.onclick=()=>openGroupReactionMenu(grpRxAddBtn,ids);
  el.querySelectorAll('[data-grxtoggle]').forEach(b=>b.onclick=()=>{const rx=grp&&grp.reactions?grp.reactions.find(r=>r.id===b.dataset.grxtoggle):null;if(rx){rx.enabled=!rx.enabled;changed('Group reaction '+(rx.enabled?'on':'off'));}});
  el.querySelectorAll('[data-grxopen]').forEach(b=>b.onclick=()=>{S.rxOpen=S.rxOpen||{};S.rxOpen[b.dataset.grxopen]=!S.rxOpen[b.dataset.grxopen];renderInspector();});
  el.querySelectorAll('[data-grxdel]').forEach(b=>b.onclick=()=>{if(grp&&grp.reactions){grp.reactions=grp.reactions.filter(r=>r.id!==b.dataset.grxdel);changed('Group reaction deleted');}});
  el.querySelectorAll('[data-grxadv]').forEach(b=>b.onclick=()=>{S.rxAdvOpen=S.rxAdvOpen||{};S.rxAdvOpen[b.dataset.grxadv]=!S.rxAdvOpen[b.dataset.grxadv];renderInspector();});
  el.querySelectorAll('[data-grxinvert]').forEach(b=>b.onclick=()=>{const rx=grp&&grp.reactions?grp.reactions.find(r=>r.id===b.dataset.grxinvert):null;if(rx){rx.invert=!rx.invert;b.classList.toggle('on',!!rx.invert);changed('Group reaction updated');}});
  el.querySelectorAll('[data-grxfield]').forEach(inp=>{
    const applyGRx=()=>{
      const card=inp.closest('[data-grx]'); if(!card)return;
      const rx=grp&&grp.reactions?grp.reactions.find(r=>r.id===card.dataset.grx):null; if(!rx)return;
      const field=inp.dataset.grxfield;
      rx[field]=(inp.type==='range'||inp.type==='number')?parseFloat(inp.value):inp.value;
      const out=inp.closest('.bar-row')?.querySelector('.num-out'); if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyGRx);
    inp.addEventListener('change',()=>{applyGRx();changed('Group reaction updated');});
  });
  // group extra motions (stored on the group record)
  el.querySelectorAll('[data-xmotion-grp] [data-motin],[data-xmotion-grp] [data-motout]').forEach(inp=>{
    const applyGX=()=>{
      const wrap=inp.closest('[data-xmotion-grp]'); if(!wrap||!grp)return;
      const xm=(grp.extraMotions||[]).find(x=>x.id===wrap.dataset.xmotionGrp); if(!xm)return;
      const isIn=inp.hasAttribute('data-motin');
      const field=isIn?inp.dataset.motin:inp.dataset.motout;
      xm[field]=inp.type==='range'?parseFloat(inp.value):inp.value;
      if(field==='dir'||field==='dist'){delete xm.startDx;delete xm.startDy;delete xm.endDx;delete xm.endDy;}
      if(field==='curve'){delete xm.ctrlDx;delete xm.ctrlDy;}
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out'); if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyGX);
    inp.addEventListener('change',()=>{applyGX();changed('Group motion updated');});
  });
  el.querySelectorAll('[data-xmotion-grp] [data-dirdpad]').forEach(b=>b.onclick=()=>{
    const wrap=b.closest('[data-xmotion-grp]'); if(!wrap||!grp)return;
    const xm=(grp.extraMotions||[]).find(x=>x.id===wrap.dataset.xmotionGrp); if(!xm)return;
    xm.dir=b.dataset.dirdpad.split(':')[1];
    delete xm.startDx;delete xm.startDy;delete xm.endDx;delete xm.endDy;
    changed('Group direction: '+xm.dir);
  });
  el.querySelectorAll('[data-xmotion-grp] [data-motswitch]').forEach(b=>b.onclick=()=>{
    const wrap=b.closest('[data-xmotion-grp]'); if(!wrap||!grp)return;
    const xm=(grp.extraMotions||[]).find(x=>x.id===wrap.dataset.xmotionGrp); if(!xm)return;
    const f=b.dataset.motswitch.split(':')[1];
    xm[f]=!xm[f]; b.classList.toggle('on',!!xm[f]);
    changed('Group motion updated');
  });
  el.querySelectorAll('[data-grpxmtoggle]').forEach(b=>b.onclick=()=>{const xm=grp&&grp.extraMotions?grp.extraMotions.find(x=>x.id===b.dataset.grpxmtoggle):null;if(xm){xm.enabled=xm.enabled===false?true:false;changed('Motion '+(xm.enabled?'on':'off'));}});
  el.querySelectorAll('[data-grpxmopen]').forEach(b=>b.onclick=()=>{S.motOpen=S.motOpen||{};S.motOpen[b.dataset.grpxmopen]=!S.motOpen[b.dataset.grpxmopen];renderInspector();});
  el.querySelectorAll('[data-grpxmdel]').forEach(b=>b.onclick=()=>{if(grp&&grp.extraMotions){grp.extraMotions=grp.extraMotions.filter(x=>x.id!==b.dataset.grpxmdel);changed('Motion deleted');}});
  el.querySelectorAll('[data-grpxmslot]').forEach(s=>s.onchange=()=>{const xm=grp&&grp.extraMotions?grp.extraMotions.find(x=>x.id===s.dataset.grpxmslot):null;if(xm){xm.slot=s.value;changed('Motion timing updated');}});
  const gAddMot=el.querySelector('#grpAddMotBtn'); if(gAddMot)gAddMot.onclick=()=>openMotionAddMenu(gAddMot,(type)=>{
    // New motions start as Entrance; the card's When select moves it to Exit.
    const base={type,dir:'left',dist:.35,delay:0,dur:.6,ease:'easeOut'};
    const first=members[0];
    if(first&&(!first.motionIn||first.motionIn.type==='none')){
      for(const m of members)m.motionIn={...base};
      S.motOpen=S.motOpen||{}; S.motOpen['prim-in']=true;
      changed('Motion added to group');
    } else {
      const g=ensureGroupRecord(ids); if(!g)return;
      g.extraMotions=g.extraMotions||[];
      const xm={id:uid(),slot:'in',enabled:true,...base};
      g.extraMotions.push(xm);
      S.motOpen=S.motOpen||{}; S.motOpen[xm.id]=true;
      changed('Motion added to group');
    }
  });
  el.querySelectorAll('[data-grpmottoggle]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.grpmottoggle; const on=!b.classList.contains('on');
    if(k==='prim-in')for(const m of members){if(m.motionIn)m.motionIn.enabled=on;}
    else if(k==='prim-out')for(const m of members){if(m.motionOut)m.motionOut.enabled=on;}
    changed('Motion '+(on?'on':'off'));
  });
  el.querySelectorAll('[data-grpmotopen]').forEach(b=>b.onclick=()=>{S.motOpen=S.motOpen||{};S.motOpen[b.dataset.grpmotopen]=!S.motOpen[b.dataset.grpmotopen];renderInspector();});
  // group primary When select: move every member's main motion to the other
  // slot, or convert it into a group additional motion when that slot is taken
  el.querySelectorAll('[data-grpmotwhen]').forEach(s=>s.onchange=()=>{
    const k=s.dataset.grpmotwhen, newSlot=s.value;
    const srcKey=k==='prim-out'?'motionOut':'motionIn';
    const dstKey=newSlot==='out'?'motionOut':'motionIn';
    if(srcKey===dstKey||!members[0]||!members[0][srcKey])return;
    S.motOpen=S.motOpen||{}; delete S.motOpen[k];
    const dstFree=members.every(m=>!m[dstKey]||m[dstKey].type==='none');
    if(dstFree){
      for(const m of members){if(m[srcKey]){m[dstKey]={...m[srcKey]};delete m[srcKey];}}
      S.motOpen['prim-'+newSlot]=true;
    } else {
      const g=ensureGroupRecord(ids);
      if(g){g.extraMotions=g.extraMotions||[];const xm={...members[0][srcKey],id:uid(),slot:newSlot};g.extraMotions.push(xm);S.motOpen[xm.id]=true;}
      for(const m of members)delete m[srcKey];
    }
    changed(newSlot==='out'?'Group motion set to Exit':'Group motion set to Entrance');
  });
  el.querySelectorAll('[data-grpmotdel]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.grpmotdel;
    if(k==='prim-in')for(const m of members)delete m.motionIn;
    else if(k==='prim-out')for(const m of members)delete m.motionOut;
    changed('Motion deleted');
  });
  // group effect cards (reaction-style): add via menu / toggle / open / delete / params
  const grpFxAddBtn=el.querySelector('#grpFxAddBtn');
  if(grpFxAddBtn)grpFxAddBtn.onclick=()=>openGroupFxMenu(grpFxAddBtn,ids);
  el.querySelectorAll('[data-grpfxtoggle]').forEach(b=>b.onclick=()=>{const ec=S.doc.clips.find(c=>c.id===b.dataset.grpfxtoggle);if(ec){ec.enabled=ec.enabled===false?true:false;changed(ec.enabled?'Effect on':'Effect off');}});
  el.querySelectorAll('[data-grpfxopen]').forEach(b=>b.onclick=()=>{S.fxOpen=S.fxOpen||{};S.fxOpen[b.dataset.grpfxopen]=!S.fxOpen[b.dataset.grpfxopen];renderInspector();});
  el.querySelectorAll('[data-grpfxdel]').forEach(b=>b.onclick=()=>deleteClip(b.dataset.grpfxdel));
  el.querySelectorAll('[data-grpfxaudiodrive]').forEach(b=>b.onclick=()=>{const ec=S.doc.clips.find(c=>c.id===b.dataset.grpfxaudiodrive);if(ec){ec.audioDriven=!ec.audioDriven;changed(ec.audioDriven?'Auto Sync on':'Free-running motion on');}});
  el.querySelectorAll('[data-grpfxparam]').forEach(inp=>{
    const applyGParams=()=>{
      const ec=S.doc.clips.find(c=>c.id===inp.dataset.grpfxparam); if(!ec)return;
      ec.params[inp.dataset.grpfxkey]=inp.type==='range'?parseFloat(inp.value):inp.value;
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param'))?.querySelector('.num-out'); if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyGParams);
    inp.addEventListener('change',()=>changed('Effect parameter changed'));
  });
  // group Anim: the existing entrance/exit motion controls, applied to every member
  const grpMotionSet=(key,field,val)=>{
    for(const m of members){
      m[key]=m[key]||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};
      m[key][field]=val;
      if(field==='dir'||field==='dist'){delete m[key].startDx;delete m[key].startDy;delete m[key].endDx;delete m[key].endDy;}
      if(field==='curve'){delete m[key].ctrlDx;delete m[key].ctrlDy;}
    }
  };
  el.querySelectorAll('[data-motin],[data-motout]').forEach(inp=>{
    const applyG=()=>{
      const isIn=inp.hasAttribute('data-motin');
      const field=isIn?inp.dataset.motin:inp.dataset.motout;
      const key=isIn?'motionIn':'motionOut';
      if(inp.closest('[data-xmotion-grp]'))return; // handled by the extra-motion bindings below
      grpMotionSet(key,field,inp.type==='range'?parseFloat(inp.value):inp.value);
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out');
      if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyG);
    inp.addEventListener('change',()=>{applyG();changed('Group motion updated');});
  });
  // NOTE: skip extra-motion card buttons here — they have their own handlers
  // above; assigning .onclick again would overwrite them with these no-ops.
  el.querySelectorAll('[data-motswitch]').forEach(b=>{
    if(b.closest('[data-xmotion-grp]'))return;
    b.onclick=()=>{
      const parts=b.dataset.motswitch.split(':'); const key=parts[0], field=parts[1];
      const v=!((members[0]&&members[0][key]&&members[0][key][field]));
      for(const m of members){m[key]=m[key]||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};m[key][field]=v;}
      b.classList.toggle('on',v);
      changed('Group motion updated');
    };
  });
  el.querySelectorAll('[data-dirdpad]').forEach(b=>{
    if(b.closest('[data-xmotion-grp]'))return;
    b.onclick=()=>{
      const parts=b.dataset.dirdpad.split(':'); const key=parts[0], dir=parts[1];
      grpMotionSet(key,'dir',dir);
      changed('Group direction: '+dir);
    };
  });
  el.querySelectorAll('[data-stagger]').forEach(b=>b.onclick=()=>{
    const key=b.dataset.stagger, m=members[0]&&members[0][key];
    if(!m||m.type==='none'){toast('Pick a motion type first, then stagger it across the group');return;}
    const layers=[...members]; if(key==='motionOut')layers.reverse();
    layers.forEach((c,i)=>{c[key]={...m,delay:(m.delay||0)+i*.15};});
    changed((key==='motionIn'?'Entrance':'Exit')+` staggered across the group (+0.15s each)`);
  });
  const createB=el.querySelector('#grpCreateBtn2');
  if(createB)createB.onclick=()=>{const g2=createGroupFromSelection(ids);if(g2)changed('Group created — drag any member to move the group');};
  const ungroupB=el.querySelector('#grpUngroupBtn2');
  if(ungroupB)ungroupB.onclick=()=>{ungroupIds(ids);changed('Group dissolved');};
}
function renderInspector(){
  const el=$('#inspector'); const clip=selClip();
  if(clip&&clip.kind!=='effect'){if(!clip.frame)clip.frame={x:0,y:0,w:1,h:1}; if(clip.rotation==null)clip.rotation=0;}
  if(!clip){
    const tr=selTransition(); if(tr){renderTransitionInspector(el,tr);return;}
    const ac=selAudioClip(); if(ac){renderAudioInspector(el,ac);return;}
    el.innerHTML=projectSettingsHtml();bindProjectSettings(el);return;
  }
  if(clip&&clip.kind!=='effect'&&!S.editSingle){
    const gids=effectiveGroupIds();
    if(gids.length>=2){renderGroupInspector(el,gids);return;}
  }
  const regLabel=(clip.kind==='visualizer'?(WMV.VIS[clip.type]||{}).label:clip.kind==='overlay'?(WMV.OVERLAYS[clip.type]||{}).label:clip.kind==='effect'?(WMV.EFFECTS[clip.type]||{}).label:(WMV.ELEMENT_TYPES[clip.type]||{}).label)||clip.type;
  const iconName=clip.kind==='visualizer'?'bars':clip.kind==='overlay'?'sparkles':clip.kind==='effect'?'wand':clip.kind==='lyrics'?'lyrics':clip.type==='image'?'image':'elements';
  const tab=['style','reaction','layout','anim'].includes(S.inspTab)?S.inspTab:'style';
  let h=`<h3>${icon(iconName,16)} <span>Inspector</span></h3>
  <p class="sub">${esc(regLabel)} · ${esc(clip.kind)}</p>
  <div class="name-clip-row"><input class="inp" id="inspName" value="${esc(clip.name)}" title="Layer name"><span class="clip-on-label">Clip on</span><button class="switch ${clip.visible!==false?'on':''}" id="inspVisible" role="switch" title="Clip on"></button><button class="mini-btn ${clip.locked?'on':''}" id="inspLock" title="Lock position on canvas — dragging on the canvas won't move it (transforms in Layout still work)">${icon('lock',14)}</button></div>
  <div class="seg" style="margin-bottom:10px">
    <button data-insp-tab="style" class="${tab==='style'?'active':''}">Style</button>
    <button data-insp-tab="reaction" class="${tab==='reaction'?'active':''}">Reaction</button>
    <button data-insp-tab="layout" class="${tab==='layout'?'active':''}">Layout</button>
    <button data-insp-tab="anim" class="${tab==='anim'?'active':''}">Anim</button>
  </div>`;
  let hStyle='', hReaction='', hAnim='';
  const timingFieldsHtml=`
    <label class="field"><span>Start (s)</span><input class="inp" type="number" min="0" step="0.1" value="${clip.start.toFixed(1)}" data-clipnum="start"></label>
    <label class="field"><span>Length (s)</span><input class="inp" type="number" min="0.2" step="0.1" value="${clip.duration.toFixed(1)}" data-clipnum="duration"></label>`;
  // Collapsible settings card (reaction-style head; state in S.secOpen)
  const secCard=(key,title,inner)=>{
    const open=!S.secOpen||S.secOpen[key]!==false;
    return `<div class="rx-entry" data-seccard="${key}"><div class="rx-head"><button class="rx-title" data-seccollapse="${key}" title="${open?'Collapse':'Expand'}">${esc(title)}</button><button class="mini-btn" data-seccollapse="${key}">${icon(open?'chevD':'chevR',13)}</button></div>${open?`<div class="rx-body">${inner}</div>`:''}</div>`;
  };
  let hLayout = clip.kind!=='effect' ? `<div class="layout-top">
    <div>
      <div class="sec-title">Align</div>
      <div class="dpad-top">
        <button class="dir-btn" id="inspRotL" title="Rotate -15°" aria-label="Rotate -15 degrees">↺</button>
        <button class="dir-btn ${clip.flipX?'on':''}" id="inspFlipX" title="Mirror horizontally" aria-label="Mirror horizontally">◧</button>
        <button class="dir-btn ${clip.flipY?'on':''}" id="inspFlipY" title="Mirror vertically" aria-label="Mirror vertically">⬓</button>
        <button class="dir-btn" id="inspRotR" title="Rotate +15°" aria-label="Rotate +15 degrees">↻</button>
      </div>
      <div class="align-pad dpad" role="group" aria-label="Align to canvas">
        ${[['tl','↖','Align top-left'],['tc','▲','Align top centre'],['tr','↗','Align top-right'],['ml','◀','Align left (centre vertically)'],['c','●','Centre horizontally and vertically'],['mr','▶','Align right'],['bl','↙','Align bottom-left'],['bc','▼','Align bottom centre'],['br','↘','Align bottom-right']].map(b=>`<button class="dir-btn" data-align="${b[0]}" title="${b[2]}" aria-label="${b[2]}">${b[1]}</button>`).join('')}
      </div>
    </div>
    <div class="timing-fields">
      <div class="sec-title">Timing</div>
      ${timingFieldsHtml}
    </div>
  </div>` : `<div class="sec-title">Timing</div>
  <div class="num-grid">${timingFieldsHtml}
  </div>`;
  // Aspect lock FIRST (top of Style, right under the tabs): off = free
  // transform (pictures crop-fill the frame), on = canvas resizing keeps the
  // frame's ratio (for pictures: the image's own ratio)
  // Clip Speed lives in the Settings card (below); it only does something on
  // animated content (visualizer/overlay internal motion, video playback,
  // lyric timing) — static pictures/text/shapes and purely audio-driven
  // bars/skyline/waveform/scope renderers don't read the clock.
  const SPEEDLESS_VIZ=['bars','mirrorBars','dots','circleBars','skyline','waveform','scope','orb','timecode'];
  const SPEEDLESS_OV=['starfield','timecode'];
  const showSpeed=clip.kind==='lyrics'||clip.type==='video'
    ||(clip.kind==='overlay'&&!SPEEDLESS_OV.includes(clip.type))
    ||(clip.kind==='visualizer'&&(!SPEEDLESS_VIZ.includes(clip.type)||(clip.type==='orb'&&clip.params.inside==='flame')));
  if(clip.kind!=='effect'){
    hStyle+=`<div class="toggle-row"><label>Aspect lock</label><button class="switch ${clip.aspectLock?'on':''}" id="inspAspectLock" role="switch" aria-checked="${!!clip.aspectLock}" title="When on, resizing on the canvas keeps this layer's ratio. Hold Shift while dragging for a temporary lock."></button></div>
    <p class="field-hint" style="margin:0 0 12px">Off: free transform — pictures crop-fill. On: resizing keeps the ratio.</p>`;
  }
  if(clip.type==='text'||clip.type==='logo'){
    const textInner=`<label class="field"><span>${clip.type==='logo'?'Monogram':'Text'}</span><textarea class="inp" id="inspText" rows="2">${esc(clip.params.text||'')}</textarea></label>
    <label class="field"><span>Font</span><select class="inp" data-set="params.fontFamily" data-type="select">${FONTS.map(f=>`<option ${clip.params.fontFamily===f?'selected':''} style="font-family:'${f}'">${f}</option>`).join('')}</select></label>
    <div class="fmt-row">
      <button class="fmt-btn ${(clip.params.weight||400)>=700?'on':''}" data-fmt="bold" title="Bold" style="font-weight:800">B</button>
      <button class="fmt-btn ${clip.params.italic?'on':''}" data-fmt="italic" title="Italic" style="font-style:italic;font-family:Georgia,serif">I</button>
      <button class="fmt-btn ${clip.params.underline?'on':''}" data-fmt="underline" title="Underline" style="text-decoration:underline;font-weight:700">U</button>
    </div>
    <div class="num-grid">
      <label class="field"><span>Weight</span><select class="inp" data-set="params.weight" data-type="number">${[400,500,600,700,800].map(w=>`<option ${clip.params.weight===w?'selected':''}>${w}</option>`).join('')}</select></label>
      <label class="field"><span>Align</span><select class="inp" data-set="params.align" data-type="select">${['left','center','right'].map(a=>`<option ${clip.params.align===a?'selected':''}>${a}</option>`).join('')}</select></label>
    </div>
    ${paramControl('size2',{k:'size',label:'Text size',type:'range',min:10,max:300,step:1,def:50},clip.params.size,clip)}
    ${paramControl('letterSpacing',{k:'letterSpacing',label:'Letter spacing',type:'range',min:0,max:24,step:.5,def:0},clip.params.letterSpacing,clip)}`;
    hStyle+=secCard('textcard',clip.type==='logo'?'Logo':'Text',textInner);
  }

  // Type switcher: every visualizer/overlay type as a clickable thumbnail icon,
  // so the layer's type can be changed in place (params reset, timing/transform/react kept)
  if(clip.kind==='visualizer'||clip.kind==='overlay'){
    const reg=clip.kind==='visualizer'?WMV.VIS:WMV.OVERLAYS;
    hStyle+=`<div class="sec-title">${clip.kind==='visualizer'?'Visualizer':'Overlay'} — click to change</div>
    <div class="viz-switch">${Object.keys(reg).map(t=>`<button class="viz-sw ${clip.type===t?'active':''}" data-viztype="${t}" title="${esc(reg[t].label)}" aria-label="${esc(reg[t].label)}">${icon((clip.kind==='visualizer'?'v-':'o-')+t,22)}</button>`).join('')}</div>`;
    // Colors card right below the type switcher (reaction-style collapsible);
    // the generic params loop below skips 'colors' for viz/overlay.
    const colorsP=clipTypeParams(clip).find(p=>p.k==='colors');
    if(colorsP){
      const cOpen=S.colorOpen!==false;
      hStyle+=`<div class="rx-entry" data-colorcard>
        <div class="rx-head">
          <button class="rx-title" data-coloropen="1" title="${cOpen?'Collapse':'Expand'}">Colors</button>
          <button class="mini-btn" data-coloropen="1">${icon(cOpen?'chevD':'chevR',13)}</button>
        </div>
        ${cOpen?`<div class="rx-body">${paramControl('colors',colorsP,clip.params.colors,clip)}${hueSliderHtml(clip)}</div>`:''}
      </div>`;
    }
  }
  // Element colour settings (text/logo/SVG-picture/shape/lyrics) live in the
  // same Colors card, right under the type switcher / aspect block.
  {
    let elemColorHtml='';
    if(clip.type==='text'||clip.type==='logo'){
      elemColorHtml=colorRowHtml('params.color','Text colour',clip.params.color||'#ffffff',clip);
      if(clip.type==='logo')elemColorHtml+=colorRowHtml('params.textColor','Monogram colour',clip.params.textColor||'#ffffff',clip);
    } else if(clip.type==='shape'){
      elemColorHtml=colorRowHtml('params.color','Fill colour',clip.params.color||'#38bdf8',clip)
        +`<label class="field"><span>Gradient colours</span></label>`+(clip.params.colors||['#38bdf8','#a855f7']).map((c,i)=>`<div class="color-row"><label class="color-swatch" style="background:${esc(c)}"><input type="color" value="${esc(c)}" data-set="params.colors.${i}" data-type="color"></label><input class="hex-inp" value="${esc(c)}" data-set="params.colors.${i}" data-type="color"></div>`).join('');
    } else if(clip.type==='image'){
      const svgCols=svgColorsOf(clip);
      if(svgCols.length)elemColorHtml=svgCols.map(oc=>{
        const cur=(clip.params.svgMap&&clip.params.svgMap[oc])||oc;
        const label=oc==='currentColor'?'currentColor':oc;
        return `<label class="field"><span>${esc(label)}</span></label><div class="color-row"><label class="color-swatch" style="background:${esc(cur)}"><input type="color" value="${esc(cur)}" data-svgcolor="${esc(oc)}"></label><input class="hex-inp" value="${esc(cur)}" data-svgcolorhex="${esc(oc)}"></div>`;
      }).join('')+`<button class="btn" id="svgColorReset" style="width:100%;justify-content:center;margin-bottom:10px">Reset SVG colors</button>`;
    } else if(clip.kind==='lyrics'){
      elemColorHtml=colorRowHtml('params.color','Colour',clip.params.color||'#ffffff',clip);
    }
    if(elemColorHtml){
      const cOpen=S.colorOpen!==false;
      hStyle+=`<div class="rx-entry" data-colorcard>
        <div class="rx-head">
          <button class="rx-title" data-coloropen="1" title="${cOpen?'Collapse':'Expand'}">Colors</button>
          <button class="mini-btn" data-coloropen="1">${icon(cOpen?'chevD':'chevR',13)}</button>
        </div>
        ${cOpen?`<div class="rx-body">${elemColorHtml}</div>`:''}
      </div>`;
    }
  }
  // Blend mode + Gaussian blur + linked-effect stack (every object layer)
  if(clip.kind!=='effect'){
    const linkedFx=[
      ...(clip.fx||[]).map(f=>({id:f.id,type:f.type,label:(WMV.EFFECTS[f.type]||{}).label||f.type,params:f.params||{},audioDriven:!!f.audioDriven,enabled:f.enabled!==false,legacy:false,win:f.fxStart!=null?`${f.fxStart.toFixed(1)}s – ${(f.fxStart+(f.fxDur!=null?f.fxDur:clip.duration)).toFixed(1)}s`:null})),
      ...S.doc.clips.filter(c=>c.kind==='effect'&&(c.targetId===clip.id||(c.targetIds||[]).includes(clip.id))).map(c=>({id:c.id,type:c.type,label:c.name,params:c.params||{},audioDriven:!!c.audioDriven,enabled:c.enabled!==false,legacy:true,groupTarget:(c.targetIds||[]).includes(clip.id)?clip.id:null}))
    ];
    const fxParamsHtml=(entry)=>{
      const reg=WMV.EFFECTS[entry.type]; if(!reg)return '';
      return reg.params.map(p=>{
        const val=entry.params[p.k]!==undefined?entry.params[p.k]:p.def;
        if(p.type==='select')return `<label class="fx-param"><span>${esc(p.label)}</span><select class="inp" data-fxparam="${entry.id}" data-fxkey="${p.k}" data-legacy="${entry.legacy?1:0}">${p.options.map(o=>`<option value="${o[0]}" ${String(val)===String(o[0])?'selected':''}>${esc(o[1])}</option>`).join('')}</select></label>`;
        if(p.type==='range'){const fstp=(p.step||.05)>1?1:(p.step||.05);return `<div class="bar-row"><label class="fx-param"><span>${esc(p.label)}</span><input type="range" min="${p.min}" max="${p.max}" step="${fstp}" value="${val}" data-fxparam="${entry.id}" data-fxkey="${p.k}" data-legacy="${entry.legacy?1:0}"></label><input class="num-out" type="number" min="${p.min}" max="${p.max}" step="${fstp}" value="${val}" data-fxout="${entry.id}:${p.k}"></div>`;}
        return '';
      }).join('');
    };
    hStyle+=`<div class="sec-title">Effects on this layer</div>
    <p class="field-hint" style="margin:0 0 8px">Blend mode is on the layer row. Effects here run only on this layer.</p>
    ${linkedFx.length?linkedFx.map(fx=>{
      const open=!!(S.fxOpen&&S.fxOpen[fx.id]);
      return `<div class="rx-entry" data-fxentry="${fx.id}">
        <div class="rx-head">
          <button class="switch ${fx.enabled?'on':''}" data-fxtoggle="${fx.id}" data-legacy="${fx.legacy?1:0}" title="${fx.enabled?'Effect on':'Effect off'} — click to toggle"></button>
          <button class="rx-title" data-fxopen="${fx.id}" title="${open?'Collapse':'Expand'}">${esc(fx.label)}${fx.audioDriven?' ♪':''}</button>
          <button class="mini-btn" data-fxopen="${fx.id}">${icon(open?'chevD':'chevR',13)}</button>
          <button class="mini-btn danger" data-unlinkfx="${fx.id}" data-legacy="${fx.legacy?1:0}" data-grouptarget="${fx.groupTarget||''}" title="Remove effect">${icon('trash',13)}</button>
        </div>
        ${open?`<div class="rx-body">
          <p class="field-hint" style="margin:0 0 8px">on this layer · ${fx.win||'whole layer duration'}</p>
          ${fxParamsHtml(fx)}
          <div class="toggle-row"><label>Auto Sync</label><button class="switch ${fx.audioDriven?'on':''}" data-fxaudiodrive="${fx.id}" data-legacy="${fx.legacy?1:0}" title="Off: the effect runs on its own clock. On: its motion advances only with the sound — silence freezes it — and its main parameter follows the hit envelope."></button></div>
        </div>`:''}
      </div>`;
    }).join(''):'<p class="field-hint">No effects yet.</p>'}
    <button class="btn" id="addFxBtn" style="width:100%;justify-content:center;margin-bottom:10px">${icon('plus',14)} Add effect</button>`;
  }
  // type-specific sections
  if(clip.type==='image'||clip.type==='video'){
    const isVid=clip.type==='video';
    const hasImg=isVid?(clip.params.videoId&&videos.has(clip.params.videoId)):(clip.params.imageId&&images.has(clip.params.imageId));
    hStyle+=`<div class="field"><span>${isVid?'Video':'Picture'}</span><button class="btn" id="replaceImageBtn" style="width:100%;justify-content:center">${icon(isVid?'film':'image',15)} ${hasImg?(isVid?'Replace video':'Replace picture'):(isVid?'Add video':'Use the demo cover art')}</button>
    <p class="field-hint">${isVid?'The video plays muted, synced to the playhead and loops inside its clip. Add its sound separately as a music track from the Layers + menu.':'Choose an image file (PNG, JPG, SVG or WebP). With none uploaded, templates use the built-in demo cover.'}</p></div>
    <label class="field"><span>Fit</span><select class="inp" data-set="params.fit" data-type="select">${['cover','contain','stretch'].map(f=>`<option ${clip.params.fit===f?'selected':''}>${f}</option>`).join('')}</select></label>
    ${paramControl('corner',{k:'corner',label:'Corners',type:'range',min:0,max:.5,step:.01,def:0},clip.params.corner,clip)}`;
    if(!isVid){
      hStyle+=paramControl('mirrorLen',{k:'mirrorLen',label:'Mirror length',type:'range',min:0,max:1,step:.01,def:0},clip.params.mirrorLen,clip);
      if((clip.params.mirrorLen||0)>0){
        hStyle+=paramControl('mirrorBlur',{k:'mirrorBlur',label:'Mirror blur',type:'range',min:0,max:12,step:.5,def:5},clip.params.mirrorBlur,clip);
        hStyle+=paramControl('mirrorOpacity',{k:'mirrorOpacity',label:'Mirror opacity',type:'range',min:0,max:1,step:.01,def:.8},clip.params.mirrorOpacity,clip);
      }
    }
  }
  if(clip.type==='shape'||clip.type==='logo'){
    if(clip.type==='shape'){
      hStyle+=`<label class="field"><span>Shape</span><select class="inp" data-set="params.shape" data-type="select">${['rectangle','circle','ellipse','rounded'].map(s2=>`<option value="${s2==='rounded'?'rectangle':s2}" ${clip.params.shape===(s2==='rounded'?'rectangle':s2)&&!(s2==='rounded')?'selected':''}>${s2[0].toUpperCase()+s2.slice(1)}</option>`).join('')}</select></label>`;
      hStyle+=`<div class="toggle-row"><label>Gradient fill</label><button class="switch ${clip.params.gradient?'on':''}" data-set="params.gradient" data-type="bool"></button></div>`;
      hStyle+=paramControl('corner',{k:'corner',label:'Corners',type:'range',min:0,max:.5,step:.01,def:0},clip.params.corner,clip);
    }
  }
  if(clip.kind==='lyrics'){
    hStyle+=`<label class="field"><span>Font</span><select class="inp" data-set="params.fontFamily" data-type="select">${FONTS.map(f=>`<option ${clip.params.fontFamily===f?'selected':''}>${f}</option>`).join('')}</select></label>
    ${paramControl('size',{k:'size',label:'Size',type:'range',min:.08,max:.8,step:.01,def:.3},clip.params.size,clip)}
    ${paramControl('glow',{k:'glow',label:'Glow',type:'range',min:0,max:2,step:.05,def:.5},clip.params.glow,clip)}
    <p class="hint">Words and timings are edited in the Lyrics panel.</p>`;
  }
  // orb: what lives INSIDE the orb (plain / skyline / flame / sunset / cover art)
  if(clip.type==='orb'){
    const hasImg=clip.params.imageId&&images.has(clip.params.imageId);
    const orbIn=clip.params.inside||'cover';
    const orbOpts=[
      ['plain','Plain','background:radial-gradient(circle at 35% 35%,#2dd4bf,#0f766e)',''],
      ['skyline','Skyline','background:linear-gradient(#155e75 55%,#082f3a 56%)','<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 20v-7h4v7M9 20V7h6v13M16 20v-9h4v9z" fill="#fff"/></svg>'],
      ['flame','Flame','background:radial-gradient(circle at 50% 75%,#f97316,#7f1d1d)','<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3c1 4-3 5-3 9a3 3 0 0 0 6 0c0-1-.5-2-1-3 2 1.2 3 3 3 5a5 5 0 0 1-10 0c0-4 4-6 5-11z" fill="#fdba74"/></svg>'],
      ['sunset','Sunset','background:linear-gradient(#7e22ce,#f472b6 55%,#fb923c)','<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="13" r="4" fill="#fde68a"/><path d="M3 20l6-6 3 3 4-5 5 8z" fill="#1e1b4b"/></svg>'],
      ['cover','Cover art','background:#1f2937','']
    ];
    const picClips=S.doc.clips.filter(c=>c.type==='image'&&c.params.imageId);
    const usedImgIds=new Set(picClips.map(c=>c.params.imageId));
    const extraImgs=userImages.filter(id=>images.has(id)&&!usedImgIds.has(id));
    const coverOptsHtml=`<option value="">Uploaded / demo cover</option>`
      +picClips.map(pc=>`<option value="${esc(pc.params.imageId)}" ${clip.params.imageId===pc.params.imageId?'selected':''}>${esc(pc.name)} (picture layer)</option>`).join('')
      +extraImgs.map(id=>`<option value="${esc(id)}" ${clip.params.imageId===id?'selected':''}>${esc((images.get(id)||{}).name||'Image')}</option>`).join('');
    hStyle+=`<div class="field"><span>Inside</span>
    <div class="orb-inside-row">${orbOpts.map(o=>`<button class="orb-in ${orbIn===o[0]?'on':''}" data-orbin="${o[0]}" title="${o[1]}"><span class="orb-in-dot" style="${o[2]}">${o[0]==='cover'?icon('image',17):o[3]}</span><label>${o[1]}</label></button>`).join('')}</div>
    ${orbIn==='cover'?`<label class="field"><span>Cover art</span><select class="inp" id="orbCoverFrom">${coverOptsHtml}</select></label>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
      <button class="btn" id="orbImageBtn">${icon('image',15)} ${hasImg?'Replace cover art':'Add cover art'}</button>
      ${hasImg?`<button class="btn danger-ghost" id="orbImageRemove">${icon('trash',14)} Remove picture</button>`:''}
    </div>
    <p class="field-hint">The picture sits inside the orb. Until you add one, the built-in demo cover is shown.</p>`:''}
    <p class="field-hint">Turn the Fire slider up for flames around the orb.</p></div>`;
  }
  // generic registry params (visualizer/overlay/effect) -> Style,
  // except the audio "Reactivity" param, which belongs to the Reaction tab
  const plist=clipTypeParams(clip);
  let reactParam=null;
  let settingsInner='';
  // (Orb shape is the Corners slider now — first param in its registry list.)
  if(plist.length){
    if(clip.kind==='effect'){
      const targets=S.doc.clips.filter(c=>c.kind!=='effect');
      const curTgts=clip.targetIds&&clip.targetIds.length?clip.targetIds:(clip.targetId?[clip.targetId]:[]);
      hStyle+=`<div class="sec-title">Effect settings</div>
      <div class="field"><span>Apply to</span>
        <div class="fx-target-list">${targets.map(tc=>`<label class="fx-target-row"><input type="checkbox" data-fxtarget="${tc.id}" ${curTgts.includes(tc.id)?'checked':''}><span>${esc(tc.name)} <em>(${esc(tc.kind)})</em></span></label>`).join('')||'<p class="field-hint">No layers yet.</p>'}</div>
        <p class="field-hint">None ticked = whole frame. Ticked layers get this effect on their own pixels as one group — each object can still have its own layer effects too.</p></div>
      <div class="toggle-row"><label>Auto Sync</label><button class="switch ${clip.audioDriven?'on':''}" id="inspFxAudioDrive" title="Off: the effect runs on its own clock. On: its motion advances only with the sound — silence freezes it — and its main parameter follows the hit envelope."></button></div>`;
    }
    for(const p of plist){
      if(p.k==='reactivity'&&clip.kind!=='effect'){reactParam=p;continue;}
      if(p.k==='colors'){if(clip.kind==='effect'){hStyle+=paramControl('colors',p,clip.params.colors,clip);hStyle+=hueSliderHtml(clip);}continue;}
      if(clip.kind!=='effect'&&p.k==='mirror')continue; // rendered in the flip row at the bottom of Settings
      // orb Corners renders in the loop (first Settings row)
      if((p.k==='mirrorBlur'||p.k==='mirrorOpacity')&&clip.params.mirrorLen!=null&&clip.params.mirrorLen<=0)continue; // mirror controls only while the mirror is on
      if(clip.kind==='effect')hStyle+=paramControl(p.k,p,clip.params[p.k],clip);
      else settingsInner+=paramControl(p.k,p,clip.params[p.k]!==undefined?clip.params[p.k]:p.def,clip);
    }
  }
  // Bottom of Settings: text glow (if any), Mirror + Flip X + Flip Y side by
  // side, then Opacity — one card, no separate Glow & mirror card.
  if(clip.kind!=='effect'){
    if((clip.type==='text'||clip.type==='logo')&&!plist.some(p=>p.k==='glow'))
      settingsInner+=paramControl('glow',{k:'glow',label:'Glow',type:'range',min:0,max:2,step:.05,def:.3},clip.params.glow,clip);
    if(showSpeed)settingsInner+=`<div class="bar-row"><div class="range-row slider-bar"><span class="field-label">Speed</span><input type="range" id="inspSpeedRange" min="0.25" max="4" step="0.05" value="${clip.speed||1}"></div><input class="num-out" id="inspSpeedNum" type="number" min="0.1" max="8" step="0.05" value="${clip.speed||1}" title="Playback speed inside this clip (its span on the timeline stays the same)"></div><p class="field-hint" style="margin:0 0 10px">Speed runs this clip's own animation/video faster or slower inside its span.</p>`;
    settingsInner+=paramControl('opacity',{k:'opacity',label:'Opacity',type:'range',min:0,max:1,step:.01,def:1},clip.opacity,clip).replace('data-set="params.opacity"','data-set="opacity"').replace('data-out="params.opacity"','data-out="opacity"');
    const gpMirror=plist.find(p=>p.k==='mirror');
    settingsInner+=`<div class="flip-row">${gpMirror?`<label class="flip-cell"><span>Mirror</span><button class="switch ${clip.params.mirror?'on':''}" data-set="params.mirror" data-type="bool" title="Mirror the bars with a fading reflection"></button></label>`:''}<label class="flip-cell"><span>X</span><button class="switch ${clip.flipX?'on':''}" id="inspFlipX2" title="Flip horizontally (X)"></button></label><label class="flip-cell"><span>Y</span><button class="switch ${clip.flipY?'on':''}" id="inspFlipY2" title="Flip vertically (Y)"></button></label></div>`;
    hStyle+=secCard('settingscard','Settings',settingsInner);
  }
  // (Legacy Layer modulation Source/Feature/Amount and Pulse-on-the-beat were
  // removed from this tab: the addable Reactions below now cover modulation —
  // each reaction picks its own source, followed signal and Amount.)
  // Property reactions: addable, collapsible entries that modulate
  // scale/opacity/rotation/offset X/Y by following a signal, with a live meter
  if(clip.kind!=='effect'){
    const RX_SCOPES=[['layer','Layer itself'],['effect','Linked effects'],['blend','Blend mode']]; // (legacy data only; drives are separate toggles now)
    const RX_LAYER_TARGETS=[['scale','Scale'],['opacity','Opacity'],['rotation','Rotation'],['offsetX','Offset X'],['offsetY','Offset Y'],['internal','Visualizer motion']];
    const RX_FEATURES=[['beat','Beat'],['hit','Hit'],['kick','Kick'],['snare','Snare'],['hat','Hi-hat'],['bass','Bass'],['mids','Mid'],['highs','High'],['loudness','Loudness']];
    const RX_CURVES=[['linear','Linear'],['easeIn','Ease in'],['easeOut','Ease out'],['easeInOut','Ease in-out'],['exp','Exponential']];
    const rxOpts=(list,cur)=>list.map(o=>`<option value="${o[0]}" ${cur===o[0]?'selected':''}>${esc(o[1])}</option>`).join('');
    const rxSlider=(label,field,val,min,max,step)=>`<div class="bar-row"><label class="fx-param"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-rxfield="${field}"></label><input class="num-out" type="number" min="${min}" max="${max}" step="${step}" value="${val}" data-rxout="${field}" title="Type a value, or scroll on the slider"></div>`;
    const rxs=clip.reactions||[];
    hReaction+=`<div class="sec-title">Reactions</div><p class="field-hint">Each reaction modulates one property by following a signal. The bar next to its switch shows that signal live.</p>`;
    hReaction+=rxs.map(rx=>{
      const open=!!(S.rxOpen&&S.rxOpen[rx.id]);
      const rxScope=rx.scope||(rx.target==='fxAmount'?'effect':rx.target==='blend'?'blend':'layer');
      const modOpts=rxScope==='effect'?[['fxAmount','Main parameter']]:rxScope==='blend'?[['blend','Strength']]:RX_LAYER_TARGETS;
      const effTarget=rxScope==='effect'?'fxAmount':rxScope==='blend'?'blend':(RX_LAYER_TARGETS.some(x=>x[0]===rx.target)?rx.target:'scale');
      const tLabel=(modOpts.find(x=>x[0]===effTarget)||[])[1]||effTarget;
      const advOpen=!!(S.rxAdvOpen&&S.rxAdvOpen[rx.id]);
      const fLabel=(RX_FEATURES.find(x=>x[0]===rx.feature)||[])[1]||rx.feature;
      return `<div class="rx-entry" data-rx="${rx.id}">
        <div class="rx-head">
          <button class="switch ${rx.enabled?'on':''}" data-rxtoggle="${rx.id}" title="${rx.enabled?'Reaction on':'Reaction off'} — click to toggle"></button>
          <button class="rx-title" data-rxopen="${rx.id}" title="${open?'Collapse':'Expand'}">${esc(tLabel)} · ${esc(fLabel)}</button>
          <canvas class="rx-meter" width="152" height="36" data-rxmeter="${rx.id}" title="Live ${esc(fLabel)} spectrum — the exact signal this reaction follows"></canvas>
          <button class="mini-btn" data-rxopen="${rx.id}">${icon(open?'chevD':'chevR',13)}</button>
          <button class="mini-btn danger" data-rxdel="${rx.id}" title="Remove reaction">${icon('trash',13)}</button>
        </div>
        ${open?`<div class="rx-body">
          <label class="field"><span>Applies to</span><select class="inp" data-rxfield="scope">${rxOpts(RX_SCOPES,rxScope)}</select></label>
          <label class="field"><span>Modulates</span><select class="inp" data-rxfield="target">${rxOpts(modOpts,effTarget)}</select></label>
          ${rxScope==='blend'?`<p class="field-hint">This controls the strength of the blend mode chosen on this layer's row (its blend button in the Layers panel) — with Normal selected there is nothing to strengthen.</p>`:''}
          <label class="field"><span>Source</span><select class="inp" data-rxfield="source">${rxOpts([['master','Whole mix'],...tracks.map(t=>[t.id,t.name])],rx.source||'master')}</select></label>
          <label class="field"><span>Follows</span><select class="inp" data-rxfield="feature">${rxOpts(RX_FEATURES,rx.feature)}</select></label>
          ${rxSlider('Amount','amount',rx.amount!=null?rx.amount:1,0,2,.05)}
          <button class="rx-adv-toggle" data-rxadv="${rx.id}">${icon(advOpen?'chevD':'chevR',12)} Advanced</button>
          ${advOpen?`<div class="rx-adv">
          ${rxSlider('Attack','attackMs',rx.attackMs||0,0,500,1)}
          ${rxSlider('Decay','decayMs',rx.decayMs!=null?rx.decayMs:180,10,1000,1)}
          ${rxSlider('Repeat','repeat',rx.repeat||0,0,8,1)}
          ${rxSlider('Threshold','threshold',rx.threshold||0,0,.95,.01)}
          <label class="field"><span>Curve</span><select class="inp" data-rxfield="curve">${rxOpts(RX_CURVES,rx.curve||'linear')}</select></label>
          <div class="toggle-row"><label>Invert</label><button class="switch ${rx.invert?'on':''}" data-rxinvert="${rx.id}" title="Invert the followed signal"></button></div>
          </div>`:''}
        </div>`:''}
      </div>`;
    }).join('');
    hReaction+=`<button class="btn" id="addRxBtn" style="width:100%;justify-content:center;margin-top:2px">${icon('plus',14)} Add reaction</button>`;
  }
  if(clip.kind==='effect')hReaction=`<p class="hint">Effects apply to the whole frame, so they don't react to a single stem. Their settings are in the Style tab and their timing in Layout.</p>`;
  if(clip.kind==='effect')hAnim=`<p class="hint">Whole-frame effects appear and disappear with their timeline clip. To animate something entering or leaving the scene, select that layer and set its Entrance/Exit motion here.</p>`;
  // transform (position & size) + opacity
  if(clip.kind!=='effect'){
    const fr=clip.frame;
    hLayout+=`<div class="sec-title">Transform</div>
    <p class="field-hint" style="margin:0 0 10px">Drag on the canvas to move, resize or rotate. Shift locks the ratio while resizing.</p>
    ${transformSliderHtml('Position X','frame.x',fr.x,-1,2,.01)}
    ${transformSliderHtml('Position Y','frame.y',fr.y,-1,2,.01)}
    ${transformSliderHtml('Width','frame.w',fr.w,.02,4,.01)}
    ${transformSliderHtml('Height','frame.h',fr.h,.02,4,.01)}
    ${transformSliderHtml('Rotation','rotation',clip.rotation||0,-180,180,1,'°')}
`;
    // Entrance / exit motion: how the object enters and leaves the scene
    const MOTION_TYPES=[['none','None'],['slide','Slide'],['fade','Fade'],['bump','Bump'],['bounce','Bounce'],['elastic','Elastic'],['pop','Pop'],['zoom','Zoom'],['flip','Flip'],['spin','Spin'],['roll','Roll'],['swing','Swing'],['sway','Sway'],['tada','Tada'],['jello','Jello'],['heartbeat','Heartbeat'],['zigzag','Zigzag'],['arc','Arc (curved path)'],['spiral','Spiral'],['drop','Drop'],['float','Float'],['shake','Shake'],['wipe','Wipe / Reveal'],['circle','Circle reveal'],['center','Center reveal'],['morph','Morph']];
    // (Anchor & parenting section removed: anchor only pivots rotation/scale
    // and parenting only inherited motion offsets — group motions cover that.)
    // Unified motion list (reaction-style cards): main entrance/exit motions
    // plus any additional stacked ones — add via dropdown, toggle/expand/delete.
    {
      const motEntries=[];
      if(clip.motionIn&&clip.motionIn.type&&clip.motionIn.type!=='none')motEntries.push({key:'prim-in',slot:'in',m:clip.motionIn,primary:true});
      if(clip.motionOut&&clip.motionOut.type&&clip.motionOut.type!=='none')motEntries.push({key:'prim-out',slot:'out',m:clip.motionOut,primary:true});
      for(const xm of (clip.extraMotions||[]))motEntries.push({key:xm.id,slot:xm.slot==='out'?'out':'in',m:xm,primary:false});
      hAnim+=`<div class="sec-title">Motions</div>
      <p class="field-hint" style="margin:0 0 8px">Entrance/exit animations for this layer — add as many as you like from the dropdown, toggle or delete each one. Canvas motion-path handles edit the first motion of each kind.</p>`;
      hAnim+=motEntries.map(en=>{
        const open=!!(S.motOpen&&S.motOpen[en.key]);
        const slotKey=en.slot==='out'?'motionOut':'motionIn';
        const wrapper={}; wrapper[slotKey]=en.m;
        const tLabel=(MOTION_TYPES.find(o=>o[0]===en.m.type)||[])[1]||en.m.type;
        return `<div class="rx-entry" data-motentry="${en.key}">
          <div class="rx-head">
            <button class="switch ${en.m.enabled!==false?'on':''}" data-mottoggle="${en.key}" title="${en.m.enabled!==false?'Motion on':'Motion off'} — click to toggle"></button>
            <button class="rx-title" data-motopen="${en.key}" title="${open?'Collapse':'Expand'}">${en.slot==='out'?'Exit':'Entrance'} · ${esc(tLabel)}</button>
            <button class="mini-btn" data-motopen="${en.key}">${icon(open?'chevD':'chevR',13)}</button>
            <button class="mini-btn danger" data-motdel="${en.key}" title="Delete this motion">${icon('trash',13)}</button>
          </div>
          ${open?`<div class="rx-body" data-motbody="${en.key}">
            <label class="field"><span>When</span><select class="inp" ${en.primary?`data-motwhen="${en.key}"`:`data-motslot="${en.key}"`}><option value="in" ${en.slot!=='out'?'selected':''}>Entrance</option><option value="out" ${en.slot==='out'?'selected':''}>Exit</option></select></label>
            ${motionSectionG(slotKey,'',en.slot!=='out',wrapper,en.primary?'Copy to all layers (stagger +0.15s)':null,!en.primary)}
          </div>`:''}
        </div>`;
      }).join('');
      hAnim+=`<button class="btn" id="addMotionBtn" style="width:100%;justify-content:center;margin-bottom:10px">${icon('plus',14)} Add motion</button>`;
    }
  }
  if(clip.kind==='effect')hStyle+=`<div class="sec-title">Opacity</div>
  ${paramControl('opacity',{k:'opacity',label:'Opacity',type:'range',min:0,max:1,step:.01,def:1},clip.opacity,clip).replace('data-set="params.opacity"','data-set="opacity"').replace('data-out="params.opacity"','data-out="opacity"')}`;
  h+=tab==='anim'?hAnim:(tab==='layout'?hLayout:(tab==='reaction'?hReaction:hStyle));
  h+=`<div class="insp-actions">
    <button class="btn" id="inspDup" title="Duplicate">${icon('copy',14)}</button>
    <button class="btn" id="inspFwd" title="Bring forward">${icon('arrowUp',14)}</button>
    <button class="btn" id="inspBack" title="Send backward">${icon('arrowDown',14)}</button>
    <span class="flex-1"></span>
    <button class="btn danger-ghost" id="inspDel" title="Delete">${icon('trash',14)}</button></div>`;
  el.innerHTML=h;
  bindInspector(el,clip);
  normalizeVizIcons(el);
  if(S.editSingle&&selClip()&&selClip().id===S.editSingle){
    const b=document.createElement('div');b.className='group-banner';
    b.innerHTML=`<span>Editing single layer</span><button class="btn" id="backToGroupBtn">Back to group</button>`;
    el.prepend(b);
    b.querySelector('#backToGroupBtn').onclick=()=>{S.editSingle=null;renderInspector();};
  }
}
function colorRowHtml(path,label,val,clip){
  return `<label class="field"><span>${esc(label)}</span></label><div class="color-row"><label class="color-swatch" style="background:${esc(val)}"><input type="color" value="${esc(val)}" data-set="${path}" data-type="color"></label><input class="hex-inp" value="${esc(val)}" data-set="${path}" data-type="color"></div>`;
}
function setNested(obj,path,val){
  const parts=path.split('.'); let cur=obj;
  for(let i=0;i<parts.length-1;i++){if(cur[parts[i]]==null)cur[parts[i]]={};cur=cur[parts[i]];}
  cur[parts[parts.length-1]]=val;
}
function getNested(obj,path){return path.split('.').reduce((o,k)=>o==null?undefined:o[k],obj);}
function bindInspector(el,clip){
  el.querySelectorAll('[data-insp-tab]').forEach(b=>b.onclick=()=>{S.inspTab=b.dataset.inspTab;renderInspector();});
  el.querySelectorAll('[data-coloropen]').forEach(b=>b.onclick=()=>{S.colorOpen=S.colorOpen===false?true:false;renderInspector();});
  el.querySelectorAll('[data-seccollapse]').forEach(b=>b.onclick=()=>{const k=b.dataset.seccollapse;S.secOpen=S.secOpen||{};S.secOpen[k]=S.secOpen[k]===false?true:false;renderInspector();});
  const nameInp=el.querySelector('#inspName');
  if(nameInp){nameInp.addEventListener('input',()=>{clip.name=nameInp.value;S.doc.name=S.doc.name;$('#projectName').value=S.doc.name;renderTimelineClipsOnly();});nameInp.addEventListener('change',()=>changed('Layer renamed'));}
  el.querySelectorAll('[data-clipnum]').forEach(inp=>inp.addEventListener('change',()=>{
    const v=parseFloat(inp.value); if(isNaN(v))return;
    if(inp.dataset.clipnum==='start')clip.start=clamp(v,0,projectDuration());
    else clip.duration=clamp(v,.2,projectDuration());
    changed('Timing changed');
  }));
  const vis=el.querySelector('#inspVisible'); if(vis)vis.onclick=()=>{clip.visible=clip.visible===false?true:false;changed();};
  const inspLock=el.querySelector('#inspLock'); if(inspLock)inspLock.onclick=()=>{clip.locked=!clip.locked;changed(clip.locked?'Position locked on canvas: '+clip.name:'Position unlocked: '+clip.name);};
  const txt=el.querySelector('#inspText'); if(txt){txt.addEventListener('input',()=>{clip.params.text=txt.value;drawPreview();});txt.addEventListener('change',()=>changed('Text edited'));}
  el.querySelectorAll('[data-fmt]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.fmt;
    if(k==='bold')clip.params.weight=(clip.params.weight||400)>=700?400:700;
    else clip.params[k]=!clip.params[k];
    changed('Text formatting updated');
  });
  const rep=el.querySelector('#replaceImageBtn'); if(rep)rep.onclick=()=>{
    if(clip.type==='video'){S.pendingVideoReplace=clip.id;$('#videoInput').click();}
    else{S.pendingImage={mode:'replace',clipId:clip.id};$('#imageInput').click();}
  };
  el.querySelectorAll('[data-orbin]').forEach(b=>b.onclick=()=>{clip.params.inside=b.dataset.orbin;changed('Orb inside: '+b.dataset.orbin);});
  const orbBtn=el.querySelector('#orbImageBtn'); if(orbBtn)orbBtn.onclick=()=>{S.pendingImage={mode:'orb-image',clipId:clip.id};$('#imageInput').click();};
  const orbCoverSel=el.querySelector('#orbCoverFrom'); if(orbCoverSel)orbCoverSel.onchange=()=>{const v=orbCoverSel.value; if(v){clip.params.imageId=v;delete clip.params.noImage;}else delete clip.params.imageId; changed('Orb cover art updated');};
  // SVG colour remapping: swatch/hex edits store params.svgMap[old]=new
  const applySvgColor=(oldC,newC)=>{
    if(!newC)return;
    clip.params.svgMap=clip.params.svgMap||{};
    clip.params.svgMap[oldC]=newC;
    drawPreview();
  };
  el.querySelectorAll('[data-svgcolor]').forEach(inp=>{
    inp.addEventListener('input',()=>applySvgColor(inp.dataset.svgcolor,inp.value));
    inp.addEventListener('change',()=>changed('SVG color updated'));
  });
  el.querySelectorAll('[data-svgcolorhex]').forEach(inp=>{
    inp.addEventListener('change',()=>{
      let v=inp.value.trim(); if(v&&v[0]!=='#')v='#'+v;
      if(!/^#[0-9a-f]{6}$/i.test(v)){inp.value=((clip.params.svgMap||{})[inp.dataset.svgcolorhex]||inp.dataset.svgcolorhex);return;}
      applySvgColor(inp.dataset.svgcolorhex,v.toLowerCase());changed('SVG color updated');
    });
  });
  const svgReset=el.querySelector('#svgColorReset'); if(svgReset)svgReset.onclick=()=>{delete clip.params.svgMap;changed('SVG colors reset');};
  const orbRm=el.querySelector('#orbImageRemove'); if(orbRm)orbRm.onclick=()=>{delete clip.params.imageId;clip.params.needsImage=false;clip.params.noImage=true;changed('Picture removed from orb');};
  el.querySelectorAll('[data-set]').forEach(inp=>{
    const apply=()=>{
      const path=inp.dataset.set, type=inp.dataset.type; let v;
      if(type==='bool'){v=inp.classList.contains('on')?!inp.classList.contains('on'):!getNested(clip,path); /* toggled below */}
      if(type==='number')v=parseFloat(inp.value);
      else if(type==='color'){v=inp.value; if(!/^#[0-9a-fA-F]{6}$/.test(v))return;}
      else if(type==='bool')v=!getNested(clip,path);
      else v=inp.value;
      setNested(clip,path,v);
      if(type==='bool'){inp.classList.toggle('on',!!v);inp.setAttribute('aria-checked',!!v);}
      const out=el.querySelector(`[data-out="${path}"]`);
      if(out&&type==='number'){const p=clipTypeParams(clip).find(x=>'params.'+x.k===path)||{step:inp.step};const fv=fmtParamVal({step:p.step},v);if(out.tagName==='INPUT')out.value=fv;else out.textContent=fv;}
      if(type==='color'){const sw=inp.closest('.color-swatch');if(sw)sw.style.background=v;}
      drawPreview();
    };
    if(inp.classList.contains('switch'))inp.addEventListener('click',()=>{apply();changed('Setting changed');});
    else if(inp.tagName==='SELECT')inp.addEventListener('change',()=>{apply();changed('Setting changed');});
    else inp.addEventListener('input',apply);
    if(inp.tagName!=='SELECT'&&!inp.classList.contains('switch'))inp.addEventListener('change',()=>changed('Setting changed'));
  });
  el.querySelectorAll('[data-frame]').forEach(inp=>inp.addEventListener('change',()=>{
    if(!clip.frame)return; const v=clamp(parseFloat(inp.value)||0,0,100)/100; clip.frame[inp.dataset.frame]=v; changed('Frame changed');
  }));
  el.querySelectorAll('[data-viztype]').forEach(b=>b.onclick=()=>{
    const nt=b.dataset.viztype; if(nt===clip.type)return;
    const reg=clip.kind==='visualizer'?WMV.VIS:WMV.OVERLAYS;
    const oldColors=clip.params&&clip.params.colors;
    clip.type=nt;
    clip.params=WMV.defaultsFor(clip.kind,nt);
    if(oldColors)clip.params.colors=[...oldColors];
    if(nt==='orb')delete clip.params.noImage;
    clip.name=reg[nt].label;
    changed((clip.kind==='visualizer'?'Visualizer':'Overlay')+' changed to '+clip.name);
  });
  // --- reactions: toggle/open/delete/fields/add + live meter registration ---
  S._rxMeterEls={};
  S._rxMeterInfo={};
  el.querySelectorAll('[data-rxmeter]').forEach(m=>{S._rxMeterEls[m.dataset.rxmeter]=m;const rx=(clip.reactions||[]).find(r=>r.id===m.dataset.rxmeter);if(rx)S._rxMeterInfo[m.dataset.rxmeter]={rx,clip};});
  const findRx=btn=>{const entry=btn.closest('[data-rx]');return entry?(clip.reactions||[]).find(r=>r.id===entry.dataset.rx):null;};
  el.querySelectorAll('[data-rxtoggle]').forEach(b=>b.onclick=e=>{e.stopPropagation();const rx=findRx(b);if(rx){rx.enabled=!rx.enabled;changed(rx.enabled?'Reaction on':'Reaction off');}});
  el.querySelectorAll('[data-rxadv]').forEach(b=>b.onclick=()=>{S.rxAdvOpen=S.rxAdvOpen||{};const id=b.dataset.rxadv;S.rxAdvOpen[id]=!S.rxAdvOpen[id];renderInspector();});
  el.querySelectorAll('[data-rxfxdrive]').forEach(b=>b.onclick=()=>{const rx=findRx(b);if(rx){rx.fxDrive=!rx.fxDrive;changed(rx.fxDrive?'Driving linked effects':'Effect drive off');}});
  el.querySelectorAll('[data-rxblenddrive]').forEach(b=>b.onclick=()=>{const rx=findRx(b);if(rx){rx.blendDrive=!rx.blendDrive;changed(rx.blendDrive?'Driving blend mode':'Blend drive off');}});
  el.querySelectorAll('[data-rxopen]').forEach(b=>b.onclick=()=>{S.rxOpen=S.rxOpen||{};const id=b.dataset.rxopen;S.rxOpen[id]=!S.rxOpen[id];renderInspector();});
  el.querySelectorAll('[data-rxdel]').forEach(b=>b.onclick=()=>{clip.reactions=(clip.reactions||[]).filter(r=>r.id!==b.dataset.rxdel);changed('Reaction removed');});
  el.querySelectorAll('[data-rxinvert]').forEach(b=>b.onclick=()=>{const rx=findRx(b);if(rx){rx.invert=!rx.invert;changed(rx.invert?'Reaction inverted':'Reaction invert off');}});
  el.querySelectorAll('[data-rxfield]').forEach(inp=>{
    const applyRx=()=>{
      const rx=findRx(inp); if(!rx)return;
      const field=inp.dataset.rxfield;
      if(field==='scope'){
        rx.scope=inp.value;
        rx.target=inp.value==='effect'?'fxAmount':inp.value==='blend'?'blend':(['scale','opacity','rotation','offsetX','offsetY','internal'].includes(rx.target)?rx.target:'scale');
      }
      else rx[field]=inp.type==='range'?parseFloat(inp.value):inp.value;
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out');
      if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyRx);
    inp.addEventListener('change',()=>{applyRx();changed('Reaction updated');});
  });
  const addRxBtn=el.querySelector('#addRxBtn');
  if(addRxBtn)addRxBtn.onclick=()=>{
    clip.reactions=clip.reactions||[];
    const rx={id:uid(),enabled:true,scope:'layer',target:'scale',source:'master',feature:'hit',amount:1,attackMs:40,decayMs:220,repeat:0,invert:false,threshold:0,curve:'linear'};
    clip.reactions.push(rx);
    S.rxOpen=S.rxOpen||{}; S.rxOpen[rx.id]=true;
    changed('Reaction added');
  };
  el.querySelectorAll('[data-fxtarget]').forEach(cb=>cb.onchange=()=>{
    const ids=[...el.querySelectorAll('[data-fxtarget]:checked')].map(x=>x.dataset.fxtarget);
    if(ids.length)clip.targetIds=ids; else delete clip.targetIds;
    delete clip.targetId;
    changed(ids.length?`Group effect on ${ids.length} layer${ids.length>1?'s':''}`:'Effect applies to whole frame');
  });
  const fxAd=el.querySelector('#inspFxAudioDrive');
  if(fxAd)fxAd.onclick=()=>{clip.audioDriven=!clip.audioDriven;changed(clip.audioDriven?'Auto Sync on — the sound moves this effect':'Free-running motion on');};
  const addFxBtn=el.querySelector('#addFxBtn');
  if(addFxBtn)addFxBtn.onclick=e=>{e.stopPropagation();openFxMenu(e.currentTarget,clip);};
  el.querySelectorAll('[data-unlinkfx]').forEach(b=>b.onclick=()=>{
    if(b.dataset.grouptarget){const gc=S.doc.clips.find(x=>x.id===b.dataset.unlinkfx);if(gc){gc.targetIds=(gc.targetIds||[]).filter(id=>id!==b.dataset.grouptarget);if(!gc.targetIds.length)delete gc.targetIds;changed('Removed from group effect');}}
    else if(b.dataset.legacy==='1')deleteClip(b.dataset.unlinkfx);
    else{clip.fx=(clip.fx||[]).filter(f=>f.id!==b.dataset.unlinkfx);changed('Effect removed from '+clip.name);}
  });
  // effect cards (reaction-style): on/off switch + expand/collapse
  el.querySelectorAll('[data-fxtoggle]').forEach(b=>b.onclick=()=>{
    let on=false;
    if(b.dataset.legacy==='1'){const c=S.doc.clips.find(x=>x.id===b.dataset.fxtoggle);if(!c)return;c.enabled=c.enabled===false?true:false;on=c.enabled;}
    else{const en=(clip.fx||[]).find(f=>f.id===b.dataset.fxtoggle);if(!en)return;en.enabled=en.enabled===false?true:false;on=en.enabled!==false;}
    changed(on?'Effect on':'Effect off');
  });
  el.querySelectorAll('[data-fxopen]').forEach(b=>b.onclick=()=>{S.fxOpen=S.fxOpen||{};S.fxOpen[b.dataset.fxopen]=!S.fxOpen[b.dataset.fxopen];renderInspector();});
  // Auto Sync switch on each linked effect: stop its free-running motion,
  // let the sound's hit envelope advance it instead (see fxAudioTime)
  el.querySelectorAll('[data-fxaudiodrive]').forEach(b=>b.onclick=()=>{
    let on=false;
    if(b.dataset.legacy==='1'){const c=S.doc.clips.find(x=>x.id===b.dataset.fxaudiodrive);if(!c)return;c.audioDriven=!c.audioDriven;on=!!c.audioDriven;}
    else{const en=(clip.fx||[]).find(f=>f.id===b.dataset.fxaudiodrive);if(!en)return;en.audioDriven=!en.audioDriven;on=!!en.audioDriven;}
    changed(on?'Auto Sync on — the sound moves this effect':'Free-running motion on');
  });
  // inline effect parameters (Amount, Radius, Strength...) inside the stack —
  // adjusting them here updates the linked effect without selecting its clip
  el.querySelectorAll('[data-fxparam]').forEach(inp=>{
    const applyFxParam=()=>{
      const eid=inp.dataset.fxparam, key=inp.dataset.fxkey;
      let targetParams=null;
      if(inp.dataset.legacy==='1'){const c=S.doc.clips.find(x=>x.id===eid);if(c)targetParams=c.params;}
      else{const en=(clip.fx||[]).find(f=>f.id===eid);if(en)targetParams=en.params;}
      if(!targetParams)return;
      targetParams[key]=inp.type==='range'?parseFloat(inp.value):inp.value;
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out');
      if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyFxParam);
    inp.addEventListener('change',()=>changed('Effect parameter changed'));
  });
  const al=el.querySelector('#inspAspectLock');
  if(al)al.onclick=()=>{
    clip.aspectLock=!clip.aspectLock;
    if(clip.aspectLock&&clip.type==='image'&&clip.frame){
      // snap the frame to the picture's own pixel aspect, keeping centre + width
      const img=resolveImage(clip);
      if(img&&img.naturalWidth&&img.naturalHeight){
        const [aw,ah]=aspectWH(S.doc.aspect); const canvasAspect=aw/ah;
        const imgAspect=img.naturalWidth/img.naturalHeight;
        const cy=clip.frame.y+clip.frame.h/2;
        clip.frame.h=clamp(clip.frame.w*canvasAspect/imgAspect,.02,4);
        clip.frame.y=cy-clip.frame.h/2;
      }
    }
    changed(clip.aspectLock?'Aspect lock on':'Aspect lock off');
  };
  // Align pad (canvas corners/edges/centre), mirror toggles, rotation presets/steps
  const normRot=r=>{const v=((Math.round(r)%360)+360)%360;return v>180?v-360:v;};
  el.querySelectorAll('[data-align]').forEach(b=>b.onclick=()=>{
    if(!clip.frame)return;
    const map={'tl':['left','top'],'tc':['center','top'],'tr':['right','top'],'ml':['left','center'],'c':['center','center'],'mr':['right','center'],'bl':['left','bottom'],'bc':['center','bottom'],'br':['right','bottom']};
    const m=map[b.dataset.align]; if(!m)return;
    if(m[0]==='left')clip.frame.x=0; else if(m[0]==='right')clip.frame.x=1-clip.frame.w; else clip.frame.x=(1-clip.frame.w)/2;
    if(m[1]==='top')clip.frame.y=0; else if(m[1]==='bottom')clip.frame.y=1-clip.frame.h; else clip.frame.y=(1-clip.frame.h)/2;
    changed('Aligned: '+b.title.replace('Align ',''));
  });
  const fxBtn=el.querySelector('#inspFlipX'); if(fxBtn)fxBtn.onclick=()=>{clip.flipX=!clip.flipX;changed(clip.flipX?'Mirrored horizontally (on)':'Mirror horizontal off');};
  const fyBtn=el.querySelector('#inspFlipY'); if(fyBtn)fyBtn.onclick=()=>{clip.flipY=!clip.flipY;changed(clip.flipY?'Mirrored vertically (on)':'Mirror vertical off');};
  const fx2=el.querySelector('#inspFlipX2'); if(fx2)fx2.onclick=()=>{clip.flipX=!clip.flipX;changed(clip.flipX?'Mirrored horizontally (on)':'Mirror horizontal off');};
  const fy2=el.querySelector('#inspFlipY2'); if(fy2)fy2.onclick=()=>{clip.flipY=!clip.flipY;changed(clip.flipY?'Mirrored vertically (on)':'Mirror vertical off');};
  const setRot=r=>{clip.rotation=normRot(r);changed('Rotation '+clip.rotation+'°');};
  const rl=el.querySelector('#inspRotL'); if(rl)rl.onclick=()=>setRot((clip.rotation||0)-15);
  const rr=el.querySelector('#inspRotR'); if(rr)rr.onclick=()=>setRot((clip.rotation||0)+15);

  const findMotEntry=(k)=>{
    if(k==='prim-in')return clip.motionIn||null;
    if(k==='prim-out')return clip.motionOut||null;
    return (clip.extraMotions||[]).find(x=>x.id===k)||null;
  };
  // entrance/exit motion fields (type/direction/distance/delay/duration)
  el.querySelectorAll('[data-motin],[data-motout]').forEach(inp=>{
    const applyMotion=()=>{
      const isIn=inp.hasAttribute('data-motin');
      const field=isIn?inp.dataset.motin:inp.dataset.motout;
      const key=isIn?'motionIn':'motionOut';
      const wrapEl=inp.closest('[data-motbody]');
      if(wrapEl){
        const xm=findMotEntry(wrapEl.dataset.motbody);
        if(xm){xm[field]=inp.type==='range'?parseFloat(inp.value):inp.value;if(field==='dir'||field==='dist'){delete xm.startDx;delete xm.startDy;delete xm.endDx;delete xm.endDy;}if(field==='curve'){delete xm.ctrlDx;delete xm.ctrlDy;}const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out');if(out)out.value=inp.value;drawPreview();}
        return;
      }
      clip[key]=clip[key]||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};
      clip[key][field]=inp.type==='range'?parseFloat(inp.value):inp.value;
      if(field==='dir'||field==='dist'){delete clip[key].startDx;delete clip[key].startDy;delete clip[key].endDx;delete clip[key].endDy;}
      if(field==='curve'){delete clip[key].ctrlDx;delete clip[key].ctrlDy;}
      const out=(inp.closest('.bar-row')||inp.closest('.fx-param')||inp.closest('.range-row'))?.querySelector('.num-out');
      if(out)out.value=inp.value;
      drawPreview();
    };
    inp.addEventListener('input',applyMotion);
    inp.addEventListener('change',()=>{applyMotion();changed('Motion updated');});
  });
  // orient-along-path switch, stagger copy-to-all
  el.querySelectorAll('[data-motswitch]').forEach(b=>b.onclick=()=>{
    const parts=b.dataset.motswitch.split(':');
    const key=parts[0], field=parts[1];
    const wrapElS=b.closest('[data-motbody]');
    if(wrapElS){
      const xm=findMotEntry(wrapElS.dataset.motbody);
      if(xm){xm[field]=!xm[field];b.classList.toggle('on',!!xm[field]);changed('Motion updated');}
      return;
    }
    clip[key]=clip[key]||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};
    clip[key][field]=!clip[key][field];
    b.classList.toggle('on',!!clip[key][field]);
    changed(clip[key][field]?'Orient along path on':'Orient along path off');
  });
  el.querySelectorAll('[data-stagger]').forEach(b=>b.onclick=()=>{
    const key=b.dataset.stagger, m=clip[key];
    if(!m||m.type==='none'){toast('Pick a motion type first, then stagger it to all layers');return;}
    const layers=S.doc.clips.filter(c=>c.kind!=='effect').sort((a,b2)=>(a.z||0)-(b2.z||0));
    if(key==='motionOut')layers.reverse();
    layers.forEach((c,i)=>{c[key]={...m,delay:(m.delay||0)+i*.15};});
    changed((key==='motionIn'?'Entrance':'Exit')+` staggered across ${layers.length} layers (+0.15s each)`);
  });
  // unified motion list: add (dropdown) / toggle / open / delete / slot
  const addMotionBtn=el.querySelector('#addMotionBtn');
  if(addMotionBtn)addMotionBtn.onclick=()=>openMotionAddMenu(addMotionBtn,(type)=>{
    // New motions start as Entrance; the card's When select moves it to Exit.
    const base={type,dir:'left',dist:.35,delay:0,dur:.6,ease:'easeOut'};
    if(!clip.motionIn||clip.motionIn.type==='none'||clip.motionIn.type===undefined){clip.motionIn={...base};S.motOpen=S.motOpen||{};S.motOpen['prim-in']=true;}
    else{clip.extraMotions=clip.extraMotions||[];const xm={id:uid(),slot:'in',enabled:true,...base};clip.extraMotions.push(xm);S.motOpen=S.motOpen||{};S.motOpen[xm.id]=true;}
    changed('Motion added');
  });
  el.querySelectorAll('[data-mottoggle]').forEach(b=>b.onclick=()=>{const m=findMotEntry(b.dataset.mottoggle);if(m){m.enabled=m.enabled===false?true:false;changed('Motion '+(m.enabled?'on':'off'));}});
  el.querySelectorAll('[data-motopen]').forEach(b=>b.onclick=()=>{S.motOpen=S.motOpen||{};S.motOpen[b.dataset.motopen]=!S.motOpen[b.dataset.motopen];renderInspector();});
  el.querySelectorAll('[data-motdel]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.motdel;
    if(k==='prim-in')delete clip.motionIn;
    else if(k==='prim-out')delete clip.motionOut;
    else clip.extraMotions=(clip.extraMotions||[]).filter(x=>x.id!==k);
    changed('Motion deleted');
  });
  el.querySelectorAll('[data-motslot]').forEach(s=>s.onchange=()=>{const xm=(clip.extraMotions||[]).find(x=>x.id===s.dataset.motslot);if(xm){xm.slot=s.value;changed('Motion timing updated');}});
  // primary card When select: move the main motion to the other slot (or
  // convert it into an additional motion when that slot is already taken)
  el.querySelectorAll('[data-motwhen]').forEach(s=>s.onchange=()=>{
    const k=s.dataset.motwhen, newSlot=s.value;
    const srcKey=k==='prim-out'?'motionOut':'motionIn';
    const dstKey=newSlot==='out'?'motionOut':'motionIn';
    const m=clip[srcKey]; if(!m||srcKey===dstKey)return;
    S.motOpen=S.motOpen||{}; delete S.motOpen[k];
    if(!clip[dstKey]||clip[dstKey].type==='none'||clip[dstKey].type===undefined){
      clip[dstKey]={...m}; delete clip[srcKey];
      S.motOpen['prim-'+newSlot]=true;
    } else {
      clip.extraMotions=clip.extraMotions||[];
      const xm={...m,id:uid(),slot:newSlot};
      clip.extraMotions.push(xm);
      delete clip[srcKey];
      S.motOpen[xm.id]=true;
    }
    changed(newSlot==='out'?'Motion set to Exit':'Motion set to Entrance');
  });
  // direction pad buttons (8-way incl. diagonals) — same effect as the
  // Direction dropdown; manual canvas start points are cleared
  el.querySelectorAll('[data-dirdpad]').forEach(b=>b.onclick=()=>{
    const parts=b.dataset.dirdpad.split(':');
    const key=parts[0], dir=parts[1];
    const wrapElD=b.closest('[data-motbody]');
    if(wrapElD){
      const xm=findMotEntry(wrapElD.dataset.motbody);
      if(xm){xm.dir=dir;delete xm.startDx;delete xm.startDy;delete xm.endDx;delete xm.endDy;changed('Direction: '+dir);}
      return;
    }
    clip[key]=clip[key]||{type:'none',dir:'left',dist:.35,delay:0,dur:.6};
    clip[key].dir=dir;
    delete clip[key].startDx;delete clip[key].startDy;delete clip[key].endDx;delete clip[key].endDy;
    changed('Direction: '+dir);
  });
  // (parent/anchor controls removed together with their Anim section)
  const spR=el.querySelector('#inspSpeedRange'), spN=el.querySelector('#inspSpeedNum');
  const applySp=v=>{clip.speed=clamp(v,.1,8);if(spR)spR.value=clip.speed;if(spN)spN.value=clip.speed;drawPreview();};
  if(spR){spR.addEventListener('input',()=>applySp(parseFloat(spR.value)));spR.addEventListener('change',()=>changed('Speed '+clip.speed+'x'));}
  if(spN)spN.addEventListener('change',()=>{applySp(parseFloat(spN.value)||1);changed('Speed '+clip.speed+'x');});
  const hueR=el.querySelector('#inspHueRange'), hueN=el.querySelector('#inspHueNum');
  const applyHue=v=>{clip.params.hue=clamp(v,0,360);if(hueR)hueR.value=clip.params.hue;if(hueN)hueN.value=clip.params.hue;drawPreview();};
  if(hueR){hueR.addEventListener('input',()=>applyHue(parseFloat(hueR.value)));hueR.addEventListener('change',()=>changed('Hue shift '+Math.round(clip.params.hue)+'°'));}
  if(hueN)hueN.addEventListener('change',()=>{applyHue(parseFloat(hueN.value)||0);changed('Hue shift '+Math.round(clip.params.hue)+'°');});
  el.querySelectorAll('[data-delcolor]').forEach(b=>b.onclick=()=>{
    const i=+b.dataset.delcolor;
    if(clip.params.colors&&clip.params.colors.length>1){clip.params.colors.splice(i,1);changed('Color removed');}
  });
  el.querySelectorAll('[data-addcolor]').forEach(inp=>inp.addEventListener('input',()=>{
    if(clip.params.colors&&clip.params.colors.length<6){clip.params.colors.push(inp.value);changed('Color added');}
  }));
  const palBar=el.querySelector('[data-palbar]');
  if(palBar)palBar.onclick=()=>openPaletteMenu(palBar,clip);
  const dup=el.querySelector('#inspDup'); if(dup)dup.onclick=()=>duplicateClip(clip.id);
  const del=el.querySelector('#inspDel'); if(del)del.onclick=()=>deleteClip(clip.id);
  const fwd=el.querySelector('#inspFwd'); if(fwd)fwd.onclick=()=>{moveLayerZ(clip,1);changed('Brought forward');};
  const back=el.querySelector('#inspBack'); if(back)back.onclick=()=>{moveLayerZ(clip,-1);changed('Sent backward');};
}
function projectSettingsHtml(){
  const bg=S.doc.background;
  return `<h3>${icon('template',16)} Project settings</h3><p class="sub">Nothing selected. Pick a clip on the timeline or in Layers to edit it — or change the project itself here.</p>
  <label class="field"><span>Canvas size</span></label>
  <div class="seg" id="projAspect">${['16:9','9:16','1:1','4:5'].map(a=>`<button data-v="${a}" class="${S.doc.aspect===a?'active':''}">${a}</button>`).join('')}</div>
  <div class="sec-title">Background</div>
  <div id="projBgColors">${bg.colors.map((c,i)=>colorFieldHtml('bg',i,c)).join('')}</div>
  <label class="field"><span>Gradient direction</span><select class="inp" id="projBgDir">${['to-bottom','to-right','diagonal','radial'].map(d=>`<option ${bg.direction===d?'selected':''}>${d}</option>`).join('')}</select></label>
  <div class="sec-title">Project</div>
  <div class="toggle-row"><label>Song length</label><span class="mono">${fmtTime(songDuration()||projectDuration())}</span></div>
  <div class="toggle-row"><label>Tempo</label><span class="mono">${S.bpm?S.bpm+' BPM':'—'}</span></div>
  <div class="toggle-row"><label>Layers</label><span class="mono">${S.doc.clips.length} clips</span></div>
  <div class="insp-actions"><button class="btn primary" id="projExportBtn" style="width:100%;justify-content:center">${icon('download',15)} Export video</button></div>
  <div class="sec-title">Keyboard</div>
  <p class="hint">Space play/pause · ←/→ step a frame (⇧: 1 s)<br/>I start at playhead · O end at playhead<br/>S split clip at the red line<br/>Ctrl+Z undo · Ctrl+D duplicate · Del delete</p>`;
}
function bindProjectSettings(el){
  el.querySelectorAll('#projAspect button').forEach(b=>b.onclick=()=>setAspect(b.dataset.v));
  const d=el.querySelector('#projBgDir'); if(d)d.onchange=()=>{S.doc.background.direction=d.value;changed();};
  const ex=el.querySelector('#projExportBtn'); if(ex)ex.onclick=openExport;
  bindColorInputs(el);
}

/* ---------------- timeline ---------------- */
const TRACK_DEFS=[
 {id:'visualizer',label:'Visualizers',kind:'visualizer',color:'#38bdf8',h:46},
 {id:'element',label:'Elements',kind:'element',color:'#34d399',h:46},
 {id:'overlay',label:'Overlays',kind:'overlay',color:'#fbbf24',h:40},
 {id:'effect',label:'Effects',kind:'effect',color:'#f472b6',h:40},
 {id:'audio',label:'Audio',kind:'audio',color:'#94a3b8',h:56},
];
function kindBase(kind){return kind==='visualizer'?'visualizer':kind==='overlay'?'overlay':kind==='effect'?'effect':kind==='audio'?'audio':'element';}
function newLaneId(kind){return kindBase(kind)+'-'+uid().slice(0,6);}
function trackOfClip(c){const b=kindBase(c.kind); if(c._preview)return b; return c.lane&&(c.lane===b||c.lane.startsWith(b+'-'))?c.lane:b;}
/* Dynamic timeline lanes: the 5 base lanes always exist; every clip that was
   added later carries its own lane (kind-xxxxxx), appearing right after its
   base lane. Dragging a clip onto another lane of the same kind moves it. */
function timelineLanes(){
  const lanes=[]; const used=new Set(); const kindCount={}; const defsById={};
  TRACK_DEFS.forEach(b=>defsById[b.id]=b);
  const baseOfLane=lid=>defsById[lid]?lid:lid.split('-')[0];
  const pushLane=lid=>{
    if(!lid||used.has(lid))return;
    const base=defsById[baseOfLane(lid)]; if(!base)return;
    kindCount[base.id]=(kindCount[base.id]||0)+1;
    lanes.push({id:lid,label:kindCount[base.id]===1?base.label:base.label+' '+kindCount[base.id],kind:base.kind,color:base.color,h:base.kind==='effect'?24:base.h,baseH:base.kind==='effect'?24:base.h});
    used.add(lid);
  };
  const desc=[...S.doc.clips].filter(c=>!c._preview).sort((a,b)=>(b.z||0)-(a.z||0));
  const tgtsOf=e=>e.targetIds&&e.targetIds.length?e.targetIds:(e.targetId?[e.targetId]:[]);
  // Lanes follow the Layers-panel order (top layer first): whole-frame
  // effects sit in their stack position at the top, targeted/group effects
  // sit directly UNDER the layer they affect — as thin strips.
  for(const c of desc){
    if(c.kind==='effect'){
      if(!tgtsOf(c).length)pushLane(trackOfClip(c));
      continue;
    }
    pushLane(trackOfClip(c));
    for(const e of desc)if(e.kind==='effect'&&tgtsOf(e).includes(c.id))pushLane(trackOfClip(e));
  }
  for(const c of audioClipsList())pushLane(trackOfAudioClip(c));
  for(const b of TRACK_DEFS){
    // Empty base lanes stay hidden: the timeline starts blank and a lane
    // only appears once something of that kind exists (Audio always shows,
    // until real audio clips take its place).
    const hasClips=S.doc.clips.some(c=>trackOfClip(c)===b.id);
    if(b.kind==='audio'? !audioClipsList().length : hasClips)pushLane(b.id);
  }
  for(const c of desc)pushLane(trackOfClip(c));
  // Per-layer effects (clip.fx entries) render as thin strips inside their
  // owner's lane, so the lane grows a little per attached effect.
  for(const ln of lanes){
    if(ln.kind==='effect'||ln.kind==='audio')continue;
    let fxN=0;
    for(const c of S.doc.clips)if(!c._preview&&c.kind!=='effect'&&trackOfClip(c)===ln.id)fxN+=(c.fx||[]).length;
    if(fxN)ln.h+=fxN*13;
  }
  return lanes;
}
function tlContentWidth(){return Math.max(projectDuration()*S.zoom+240,$('#tlScroll').clientWidth||800);}
function renderTimeline(){
  const scEl=$('#tlScroll'); const keepScroll=scEl?scEl.scrollTop:0;
  const heads=$('#tlHeads');
  heads.innerHTML=`<div class="tl-head-ruler">Time</div>`+timelineLanes().map(t=>{
    const count=t.kind==='audio'?audioClipsList().filter(c=>trackOfAudioClip(c)===t.id).length:S.doc.clips.filter(c=>trackOfClip(c)===t.id).length;
    return `<div class="tl-head" style="height:${t.h}px"><span class="dot" style="background:${t.color}"></span>${t.label}<small>${count||''}</small></div>`;
  }).join('');
  const tracksEl=$('#tlTracks');
  let waveIdGiven=false;
  tracksEl.innerHTML=timelineLanes().map(t=>{
    if(t.kind==='audio'){
      const wid=waveIdGiven?'':` id="waveCanvas"`; waveIdGiven=true;
      const nm=audioClipsList().filter(c=>trackOfAudioClip(c)===t.id).map(c=>c.name).join(', ');
      return `<div class="tl-track audio-track" data-track="${t.id}" style="height:${t.h}px;--secpx:${S.zoom}px" title="${esc(nm)}"><canvas class="tl-wave" data-wavefor="${t.id}"${wid}></canvas>${audioClipsList().length?'':'<div class="tl-audio-empty">Add a song in the Audio tab — it lands here as a clip you can cut, trim and move</div>'}</div>`;
    }
    return `<div class="tl-track" data-track="${t.id}" style="height:${t.h}px;--secpx:${S.zoom}px"></div>`;
  }).join('');
  const cw=tlContentWidth();
  $('#tlContent').style.width=cw+'px';
  $('#tlContent').style.minHeight=(26+timelineLanes().reduce((a,t)=>a+t.h,0))+'px';
  drawRuler(cw);
  renderTimelineClipsOnly();
  drawWaveBase();
  if(scEl)scEl.scrollTop=keepScroll;
  updateRangeEl(); updatePlayhead(); updateSelLabel();
}
function renderTimelineClipsOnly(){
  timelineLanes().forEach(t=>{
    if(t.kind==='audio'){
      const row=$(`.tl-track[data-track="${t.id}"]`); if(!row)return;
      row.innerHTML=audioClipsList().filter(c=>trackOfAudioClip(c)===t.id).map(c=>{
        const mt=S.doc.audioTracks.find(m=>m.id===c.trackId);
        const fzIn=c.fadeIn>0?`<span class="fade-zone l" style="width:${c.fadeIn*S.zoom}px"></span>`:'';
        const fzOut=c.fadeOut>0?`<span class="fade-zone r" style="width:${c.fadeOut*S.zoom}px"></span>`:'';
        return `<div class="clip kind-audio ${S.selectedAudioId===c.id?'sel':''} ${mt&&mt.muted?'off':''}" data-audioclip="${c.id}" style="left:${c.start*S.zoom}px;width:${Math.max(10,c.duration*S.zoom)}px;height:${(t.baseH||t.h)-10}px" title="${esc(c.name)}"><span class="trim l" data-trim="l"></span><span class="trim r" data-trim="r"></span>${fzIn}${fzOut}<span class="fade-handle l" data-fade="in" title="Fade in — drag right to lengthen"></span><span class="fade-handle r" data-fade="out" title="Fade out — drag left to lengthen"></span><div class="clip-name">♪ ${esc(c.name)}</div><div class="clip-meta">${fmtTime(c.start)} · ${c.duration.toFixed(1)}s${c.offset?` · src ${fmtTime(c.offset)}`:''}${c.fadeIn?` · f${c.fadeIn.toFixed(1)}`:''}${c.fadeOut?` · f${c.fadeOut.toFixed(1)}`:''}</div></div>`;
      }).join('');
      return;
    }
    const row=$(`.tl-track[data-track="${t.id}"]`); if(!row)return;
    row.style.backgroundSize=`${S.zoom}px 100%`;
    const targetedIds=new Set();
    for(const e of S.doc.clips)if(e.kind==='effect'){if(e.targetId)targetedIds.add(e.targetId);(e.targetIds||[]).forEach(id=>targetedIds.add(id));}
    const trStrips=(S.doc.transitions||[]).filter(tr=>{const to=S.doc.clips.find(c=>c.id===tr.toId);return to&&trackOfClip(to)===t.id;}).map(tr=>{
      const from=S.doc.clips.find(c=>c.id===tr.fromId), to=S.doc.clips.find(c=>c.id===tr.toId);
      if(!from||!to)return '';
      const tw=trWindow(tr,from,to), dur=tw.dur;
      const lab=trLabelOf(tr.type);
      return `<div class="tr-strip${S.selectedTrId===tr.id?' sel':''}" data-trid="${tr.id}" style="left:${tw.w0*S.zoom}px;width:${Math.max(16,dur*S.zoom)}px" title="${esc(lab)} · ${dur.toFixed(1)}s — drag the edges to resize, Del removes"><span class="fx-trim l" data-tr-trim="l"></span>${esc(lab)}<span class="fx-trim r" data-tr-trim="r"></span>${S.selectedTrId===tr.id?'<span class="tr-x" data-trx="1" title="Remove transition">×</span>':''}</div>`;
    }).join('');
    row.innerHTML=S.doc.clips.filter(c=>trackOfClip(c)===t.id).map(c=>{
      const kindCls=c.kind==='lyrics'?'lyrics':c.kind;
      const fxStrips=(c.fx||[]).map((fx2,i)=>{
        const fs0=fx2.fxStart!=null?fx2.fxStart:0, fd0=fx2.fxDur!=null?fx2.fxDur:c.duration;
        const flab=(WMV.EFFECTS[fx2.type]||{}).label||fx2.type;
        return `<div class="clip-fxrow${S.fxSel&&S.fxSel.ownerId===c.id&&S.fxSel.fxIdx===i?' sel':''}" data-fxowner="${c.id}" data-fxidx="${i}" style="left:${(c.start+fs0)*S.zoom}px;width:${Math.max(10,fd0*S.zoom)}px;top:${(t.baseH||t.h)-3+i*11}px" title="${esc(flab)} · ${fmtTime(c.start+fs0)}–${fmtTime(c.start+fs0+fd0)}${fx2.audioDriven?' (auto sync)':''} — drag to move, edges to trim"><span class="fx-trim l" data-fx-trim="l"></span>${esc(flab)}<span class="fx-trim r" data-fx-trim="r"></span></div>`;
      }).join('');
      return `<div class="clip kind-${kindCls} ${S.selectedId===c.id||multiSelIds().includes(c.id)?'sel':''} ${c.visible===false?'off':''}" data-clip="${c.id}" style="left:${c.start*S.zoom}px;width:${Math.max(10,c.duration*S.zoom)}px;height:${(t.baseH||t.h)-10}px" title="${esc(c.name)}">
        <span class="trim l" data-trim="l"></span><span class="trim r" data-trim="r"></span>
        <div class="clip-name">${esc(c.name)}</div><div class="clip-meta">${fmtTime(c.start)} · ${c.duration.toFixed(1)}s</div>${c.kind!=='effect'&&(((c.fx||[]).length)||targetedIds.has(c.id))?'<span class="clip-fxdot" title="Effect attached"></span>':''}</div>${fxStrips}`;
    }).join('')+trStrips;
  });
  bindClipDrag();
  bindFxStripDrag();
  bindAudioClipDrag();
  bindTransitionDrag();
  updateSelLabel();
}
function drawRuler(cw){
  const cv=$('#tlRuler'); const dpr=window.devicePixelRatio||1;
  cv.width=cw*dpr; cv.height=26*dpr; cv.style.width=cw+'px'; cv.style.height='26px';
  const x=cv.getContext('2d'); x.scale(dpr,dpr);
  x.fillStyle='#0d1016';x.fillRect(0,0,cw,26);
  x.font='10px ui-monospace,monospace';x.textBaseline='top';
  const z=S.zoom; const step=z<14?10:z<30?5:z<70?2:z<140?1:0.5;
  for(let t=0;t<=cw/z;t+=step){
    const px=t*z;
    x.fillStyle='rgba(255,255,255,.35)';x.fillRect(px,18,1,8);
    x.fillStyle='#8b95a7';x.fillText(fmtInt(t),px+4,4);
    if(step>=1){x.fillStyle='rgba(255,255,255,.12)';for(let s=1;s<step;s++)x.fillRect(px+s*z,21,1,5);}
  }
}
function drawWaveBase(){
  document.querySelectorAll('[data-wavefor]').forEach(cv=>paintLaneWave(cv));
}
function paintLaneWave(cv){
  const row=cv.parentElement; if(!row)return;
  const lane=cv.dataset.wavefor;
  const cw=tlContentWidth(), h=row.clientHeight||56;
  const dpr=window.devicePixelRatio||1;
  const Wpx=Math.round(cw*dpr), Hpx=Math.round(h*dpr);
  if(cv.width!==Wpx||cv.height!==Hpx){cv.width=Wpx;cv.height=Hpx;}
  cv.style.width=cw+'px';cv.style.height=h+'px';
  const x=cv.getContext('2d'); x.setTransform(dpr,0,0,dpr,0,0);
  x.clearRect(0,0,cw,h);
  x.fillStyle='rgba(148,163,184,.10)';x.fillRect(0,0,cw,h);
  const z=S.zoom;
  for(const c of audioClipsList().filter(cc=>trackOfAudioClip(cc)===lane)){
    const tr=tracks.find(t=>t.id===c.trackId);
    const an=tr&&tr.analysis; if(!an||!an.peaks)continue;
    const hop=an.hop||.05;
    const x0=c.start*z, x1=(c.start+c.duration)*z;
    x.save();x.beginPath();x.rect(Math.max(0,x0),0,Math.max(0,x1-x0),h);x.clip();
    const sp=c.speed||1;
    const i0=Math.max(0,Math.floor((c.offset||0)/hop)), i1=Math.min(an.peaks.length-1,Math.ceil(((c.offset||0)+c.duration*sp)/hop));
    const pw=Math.max(1,hop*z*.78/Math.max(.1,sp));
    for(let i=i0;i<=i1;i++){
      const tlT=c.start+(i*hop-(c.offset||0))/sp; const px=tlT*z;
      const lx=tlT-c.start;
      let fv=1;
      if(c.fadeIn>0)fv=Math.min(fv,clamp(lx/c.fadeIn,0,1));
      if(c.fadeOut>0)fv=Math.min(fv,clamp((c.duration-lx)/c.fadeOut,0,1));
      const hh=Math.max(2,(an.peaks[i]||0)*h*.8*fv);
      x.fillStyle=tlT<S.time?`rgba(56,189,248,${(.92*fv).toFixed(2)})`:`rgba(148,163,184,${(.78*fv).toFixed(2)})`;
      x.fillRect(px,h/2-hh/2,pw,hh);
    }
    x.restore();
  }
}
function drawWaveProgress(){
  document.querySelectorAll('[data-wavefor]').forEach(cv=>{if(cv.width)paintLaneWave(cv);});
}
function updateRangeEl(){
  const el=$('#tlRange'); const {in:a,out:b}=S.range;
  if(a==null||b==null||b<=a){el.style.display='none';}
  else{el.style.display='block';el.style.left=(a*S.zoom)+'px';el.style.width=((b-a)*S.zoom)+'px';}
  const lbl=$('#rangeLabel');
  lbl.textContent=(a!=null&&b!=null&&b>a)?`Range ${fmtTime(a)}–${fmtTime(b)}`:(a!=null?`In ${fmtTime(a)} · set O`:'');
}
function updateSelLabel(){
  const c=selClip(), a=selAudioClip(), tr=selTransition();
  $('#selLabel').textContent=a?`♪ ${a.name} · ${a.duration.toFixed(1)}s`:tr?`${trLabelOf(tr.type)} · ${(tr.dur||1.6).toFixed(1)}s transition`:c?`${c.name} · ${c.duration.toFixed(1)}s`:'';
  $('#delClipBtn').disabled=!c&&!a&&!tr; $('#dupClipBtn').disabled=!c&&!a; $('#splitBtn').disabled=!c&&!a;
  ['trimStartBtn','trimEndBtn','speedBtn'].forEach(id=>{const el=$('#'+id);if(el)el.disabled=!c&&!a;});
}
function selectClip(id){S.selectedId=id;if(id){S.selectedAudioId=null;S.selectedTrId=null;S.multiSel=[id];S.editSingle=null;}else{S.multiSel=[];S.editSingle=null;}renderTimelineClipsOnly();renderInspector();if(S.panel==='layers')renderPanel();}
function snapCandidates(excludeId){
  // Timeline snap is OBJECT-to-object only: a clip edge snaps (and shows its
  // pink guide line) solely when it reaches ANOTHER clip's edge — never on
  // beats, the playhead or the timeline start, so the guide always means
  // "you are aligned with that object".
  const cands=[];
  for(const c of S.doc.clips){if(c.id===excludeId)continue;cands.push(c.start,c.start+c.duration);}
  for(const c of audioClipsList()){if(c.id===excludeId)continue;cands.push(c.start,c.start+c.duration);}
  return cands;
}
function snapValueInfo(t,excludeId){
  if(!S.snap)return {v:t,line:null};
  const th=12/S.zoom; let best=t,bestD=th,line=null;
  for(const c of snapCandidates(excludeId)){const d=Math.abs(c-t);if(d<bestD){bestD=d;best=c;line=c;}}
  return {v:best,line};
}
function snapValue(t,excludeId){return snapValueInfo(t,excludeId).v;}
function showTlGuides(lines){
  const g=$('#tlGuides'); if(!g)return;
  g.innerHTML=lines.filter(x=>x!=null).map(t=>`<div class="tl-guide" style="left:${t*S.zoom}px"></div>`).join('');
}
function clearTlGuides(){const g=$('#tlGuides');if(g)g.innerHTML='';}
/* Magnetic attachment while MOVING a clip: its start OR its end snaps to a
   nearby edge (12px), so neighbouring pieces stick edge-to-edge. Same-lane
   neighbours additionally block overlap — pieces attach, they don't stack. */
function snapMoveStartInfo(propStart,dur,excludeId){
  if(!S.snap)return {v:clamp(propStart,0,7200),line:null};
  const th=12/S.zoom; let best=propStart,bestD=th,line=null;
  const cands=snapCandidates(excludeId);
  // pass 1: clip START aligns to an edge (the join being approached) — preferred
  for(const cand of cands){const d=Math.abs(cand-propStart);if(d<bestD){bestD=d;best=cand;line=cand;}}
  // pass 2: clip END aligns to an edge — only wins when clearly closer (>2px)
  for(const cand of cands){const al=cand-dur,d=Math.abs(al-propStart);if(d<bestD-2/S.zoom){bestD=d;best=al;line=cand;}}
  return {v:clamp(best,0,7200),line};
}
function snapMoveStart(propStart,dur,excludeId){return snapMoveStartInfo(propStart,dur,excludeId).v;}
function clampMoveNoOverlap(list,clip,origStart,propStart,laneOf){
  const dur=clip.duration||0; let ns=clamp(propStart,0,7200);
  for(const o of list){
    if(o.id===clip.id||laneOf(o)!==laneOf(clip))continue;
    const oS=o.start,oE=o.start+o.duration;
    if(ns<oE-.001&&ns+dur>oS+.001){
      if(origStart+dur<=oS+.001)ns=Math.min(ns,oS-dur);
      else if(origStart>=oE-.001)ns=Math.max(ns,oE);
      else ns=(ns+dur/2<(oS+oE)/2)?oS-dur:oE;
      ns=clamp(ns,0,7200);
    }
  }
  return ns;
}
function clampTrimNoOverlap(list,clip,orig,ns,ne,laneOf){
  for(const o of list){
    if(o.id===clip.id||laneOf(o)!==laneOf(clip))continue;
    const oS=o.start,oE=o.start+o.duration;
    if(ns<oE-.001&&ne>oS+.001){
      if(oE<=orig.start+.001)ns=Math.max(ns,oE);
      else if(oS>=orig.start+orig.duration-.001)ne=Math.min(ne,oS);
    }
  }
  if(ne-ns<.2)ne=ns+.2;
  return [ns,ne];
}
/* Drag/trim a per-layer effect's timeline segment (its strip under the
   owner's clip): move shifts the window, edge handles resize it. The effect
   then only applies inside that window of the owner's span. */
function bindFxStripDrag(){
  document.querySelectorAll('.clip-fxrow').forEach(el=>{
    el.addEventListener('pointerdown',e=>{
      const owner=S.doc.clips.find(c=>c.id===el.dataset.fxowner); if(!owner)return;
      const fx=owner.fx&&owner.fx[+el.dataset.fxidx]; if(!fx)return;
      const trimEl=e.target.closest&&e.target.closest('[data-fx-trim]');
      const mode=trimEl?trimEl.dataset.fxTrim:'move';
      selectClip(owner.id);
      S.fxSel={ownerId:owner.id,fxIdx:+el.dataset.fxidx};
      if(fx.fxStart==null)fx.fxStart=0;
      if(fx.fxDur==null)fx.fxDur=owner.duration;
      const startX=e.clientX, o={s:fx.fxStart,d:fx.fxDur};
      let moved=false;
      const move=ev2=>{
        if(Math.abs(ev2.clientX-startX)>2)moved=true;
        const dt=(ev2.clientX-startX)/S.zoom;
        if(mode==='move'){fx.fxStart=clamp(o.s+dt,0,Math.max(0,owner.duration-.1));}
        else if(mode==='l'){const ns=clamp(o.s+dt,0,o.s+o.d-.2);fx.fxDur=o.d+(o.s-ns);fx.fxStart=ns;}
        else{const maxD=Math.max(.2,owner.duration-fx.fxStart);fx.fxDur=clamp(o.d+dt,.2,maxD);}
        const cur=document.querySelector(`.clip-fxrow[data-fxowner="${owner.id}"][data-fxidx="${el.dataset.fxidx}"]`);
        if(cur){cur.style.left=((owner.start+fx.fxStart)*S.zoom)+'px';cur.style.width=Math.max(10,fx.fxDur*S.zoom)+'px';}
        drawPreview();
      };
      const up=()=>{
        window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
        if(moved)changed(mode==='move'?'Effect segment moved':'Effect segment trimmed');
        else renderTimelineClipsOnly();
      };
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',up);
      e.preventDefault(); e.stopPropagation();
    });
  });
}
function bindAudioClipDrag(){
  document.querySelectorAll('[data-audioclip]').forEach(el=>{
    el.addEventListener('pointerdown',e=>{
      const id=el.dataset.audioclip; const clip=audioClipsList().find(c=>c.id===id); if(!clip)return;
      const fadeEl=e.target.closest('[data-fade]');
      const trimEl=e.target.closest('.trim');
      const mode=fadeEl?('fade'+fadeEl.dataset.fade):trimEl?trimEl.dataset.trim:'move';
      const startX=e.clientX, orig={start:clip.start,duration:clip.duration,offset:clip.offset||0,fadeIn:clip.fadeIn||0,fadeOut:clip.fadeOut||0};
      const trk=tracks.find(t=>t.id===clip.trackId);
      const bufDur=trk&&trk.buffer?trk.buffer.duration:null;
      S.fxSel=null; _lastTimelinePick={clipId:id,at:performance.now()};
      selectAudioClip(id);
      let moved=false;
      const move=ev=>{
        if(Math.abs(ev.clientX-startX)>2)moved=true;
        const dt=(ev.clientX-startX)/S.zoom;
        if(mode==='fadein'){clip.fadeIn=clamp(orig.fadeIn+dt,0,orig.duration);}
        else if(mode==='fadeout'){clip.fadeOut=clamp(orig.fadeOut-dt,0,orig.duration);}
        else if(mode==='move'){
          const asi=snapMoveStartInfo(orig.start+dt,clip.duration,id);
          clip.start=S.snap?clampMoveNoOverlap(audioClipsList(),clip,orig.start,asi.v,trackOfAudioClip):asi.v;
          showTlGuides([asi.line]);
          const rowEl=[...document.querySelectorAll('.tl-track[data-track]')].find(r=>{const b=r.getBoundingClientRect();return ev.clientY>=b.top&&ev.clientY<=b.bottom;});
          if(rowEl){
            const lid=rowEl.dataset.track;
            if((lid==='audio'||lid.startsWith('audio-'))&&trackOfAudioClip(clip)!==lid){clip.lane=lid;moved=true;renderTimelineClipsOnly();drawWaveBase();}
          }
        }
        else if(mode==='l'){
          const asi=snapValueInfo(orig.start+dt,id);
          let ns0=clamp(asi.v,0,orig.start+orig.duration-.2);
          const ce=S.snap?clampTrimNoOverlap(audioClipsList(),clip,orig,ns0,orig.start+orig.duration,trackOfAudioClip):[ns0,orig.start+orig.duration];
          showTlGuides([asi.line]);
          const spL=clip.speed||1;
          let delta=clamp(ce[0]-orig.start,-orig.offset/Math.max(.1,spL),orig.duration-.2);
          clip.start=orig.start+delta; clip.offset=orig.offset+delta*spL; clip.duration=orig.duration-delta;
          if(delta>0)clip.fadeIn=Math.max(0,(clip.fadeIn||0)-delta);
        }
        else{
          const maxD=bufDur!=null?Math.max(.2,(bufDur-(clip.offset||0))/Math.max(.1,clip.speed||1)):7200;
          const asi=snapValueInfo(orig.start+orig.duration+dt,id);
          let ne=clamp(asi.v,orig.start+.2,orig.start+maxD);
          const ce=S.snap?clampTrimNoOverlap(audioClipsList(),clip,orig,orig.start,ne,trackOfAudioClip):[orig.start,ne];
          showTlGuides([asi.line]);
          clip.duration=ce[1]-ce[0];
          if((clip.fadeOut||0)>clip.duration)clip.fadeOut=clip.duration;
        }
        const cur=document.querySelector(`[data-audioclip="${id}"]`);
        if(cur){
          cur.style.left=(clip.start*S.zoom)+'px'; cur.style.width=Math.max(10,clip.duration*S.zoom)+'px';
          const meta=cur.querySelector('.clip-meta'); if(meta)meta.textContent=`${fmtTime(clip.start)} · ${clip.duration.toFixed(1)}s${clip.offset?` · src ${fmtTime(clip.offset)}`:''}${clip.fadeIn?` · f${clip.fadeIn.toFixed(1)}`:''}${clip.fadeOut?` · f${clip.fadeOut.toFixed(1)}`:''}`;
          // create the yellow fade zones LIVE on first application (during
          // the drag), not only after mouse-up re-renders the timeline
          let zl=cur.querySelector('.fade-zone.l'), zr=cur.querySelector('.fade-zone.r');
          const nameEl=cur.querySelector('.clip-name');
          if(clip.fadeIn>0&&!zl){zl=document.createElement('span');zl.className='fade-zone l';cur.insertBefore(zl,nameEl);}
          if(clip.fadeOut>0&&!zr){zr=document.createElement('span');zr.className='fade-zone r';cur.insertBefore(zr,nameEl);}
          if(zl){zl.style.width=((clip.fadeIn||0)*S.zoom)+'px';if(!(clip.fadeIn>0))zl.remove();}
          if(zr){zr.style.width=((clip.fadeOut||0)*S.zoom)+'px';if(!(clip.fadeOut>0))zr.remove();}
        }
        drawWaveBase();
      };
      const up=()=>{
        window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
        clearTlGuides();
        if(moved){changed(mode==='move'?'Audio clip moved':mode==='fadein'?'Fade in '+clip.fadeIn.toFixed(1)+'s':mode==='fadeout'?'Fade out '+clip.fadeOut.toFixed(1)+'s':(mode==='l'?'Audio clip trimmed':'Audio clip extended'));restartAudioIfPlaying();}
      };
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',up);
      e.preventDefault();
    });
  });
}
function bindTransitionDrag(){
  document.querySelectorAll('.tr-strip').forEach(el=>{
    el.addEventListener('pointerdown',e=>{
      const tr=(S.doc.transitions||[]).find(x=>x.id===el.dataset.trid); if(!tr)return;
      if(e.target.closest&&e.target.closest('[data-trx]')){e.preventDefault();e.stopPropagation();deleteTransition(tr.id);return;}
      const trimEl=e.target.closest&&e.target.closest('[data-tr-trim]');
      const mode=trimEl?trimEl.dataset.trTrim:'body';
      selectTransition(tr.id);
      const from=S.doc.clips.find(c=>c.id===tr.fromId), to=S.doc.clips.find(c=>c.id===tr.toId);
      if(!from||!to)return;
      const B=(from.start+from.duration+to.start)/2;
      const startX=e.clientX; let moved=false;
      const move=ev2=>{
        if(Math.abs(ev2.clientX-startX)>2)moved=true;
        if(mode==='body')return;
        const tAt=B+(ev2.clientX-startX)/S.zoom;
        const nd=clamp(Math.abs(tAt-B)*((tr.pos==='center'||!tr.pos)?2:1),.2,5);
        tr.dur=nd;
        const cur=document.querySelector(`.tr-strip[data-trid="${tr.id}"]`);
        if(cur){const w0n=tr.pos==='before'?B-nd:tr.pos==='after'?B:B-nd/2;cur.style.left=(w0n*S.zoom)+'px';cur.style.width=Math.max(16,nd*S.zoom)+'px';}
        drawPreview();
      };
      const up=()=>{
        window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
        if(moved&&mode!=='body')changed('Transition length '+tr.dur.toFixed(1)+'s');
        else renderTimelineClipsOnly();
      };
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',up);
      e.preventDefault(); e.stopPropagation();
    });
  });
}
/* ---------------- blade tool (B): razor cursor + highlighted cut area ---------------- */
function clearBladeHi(){document.querySelectorAll('.blade-hi,.blade-line,.blade-obj').forEach(el=>el.remove());}
function toggleBlade(on){
  S.blade=on!=null?on:!S.blade;
  document.body.classList.toggle('blade-on',!!S.blade);
  const bc=$('#bladeCursor'); if(bc)bc.hidden=!S.blade;
  const bb=$('#bladeBtn'); if(bb)bb.classList.toggle('active',!!S.blade);
  if(!S.blade)clearBladeHi();
  else toast('Blade tool on — click a clip, an audio clip or an effect strip to cut it there. B or Esc exits.');
}
function bladeTargetAt(e){
  // Coordinate-based targeting (NOT elementFromPoint): the lane under the
  // pointer Y, then the clip whose rect contains the pointer X. The razor
  // icon's tip sits exactly on the hotspot, so what you point at is what
  // gets highlighted/cut — never the lane above or below.
  const rows=[...document.querySelectorAll('.tl-track[data-track]')];
  const row=rows.find(r=>{const b=r.getBoundingClientRect();return e.clientY>=b.top&&e.clientY<=b.bottom;});
  if(!row)return null;
  const lid=row.dataset.track;
  const inside=el=>{const b=el.getBoundingClientRect();return e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom;};
  const fxEl=[...row.querySelectorAll('.clip-fxrow')].find(inside);
  if(fxEl)return {kind:'fx',el:fxEl,ownerId:fxEl.dataset.fxowner,fxIdx:+fxEl.dataset.fxidx};
  if(lid==='audio'||lid.startsWith('audio-')){
    const auEl=[...row.querySelectorAll('[data-audioclip]')].find(inside);
    if(auEl)return {kind:'audio',el:auEl,id:auEl.dataset.audioclip};
    return {kind:'lane',el:row,lane:lid};
  }
  const clEl=[...row.querySelectorAll('.clip[data-clip]')].find(inside);
  if(clEl)return {kind:'clip',el:clEl,id:clEl.dataset.clip};
  return {kind:'lane',el:row,lane:lid};
}
function bladeTimeAt(e){const r=$('#tlContent').getBoundingClientRect();return clamp((e.clientX-r.left)/S.zoom,0,7200);}
function updateBladeHover(e){
  clearBladeHi();
  if(!S.blade)return;
  const tgt=bladeTargetAt(e);
  const bc=$('#bladeCursor');
  if(bc){bc.hidden=!tgt;if(tgt){bc.style.left=(e.clientX-2)+'px';bc.style.top=(e.clientY-3)+'px';}}
  if(!tgt)return;
  const rawT=bladeTimeAt(e);
  if(tgt.kind==='fx'){
    const owner=S.doc.clips.find(c=>c.id===tgt.ownerId);
    const fx=owner&&owner.fx&&owner.fx[tgt.fxIdx];
    if(!owner||!fx)return;
    const fs=fx.fxStart!=null?fx.fxStart:0, fe=fs+(fx.fxDur!=null?fx.fxDur:owner.duration);
    const lt=clamp((S.snap?snapValue(rawT,owner.id):rawT)-owner.start,fs,fe);
    const obj=document.createElement('div'); obj.className='blade-obj fx';
    obj.style.left='0px'; obj.style.width=(tgt.el.offsetWidth||tgt.el.getBoundingClientRect().width)+'px';
    tgt.el.appendChild(obj);
    const hi=document.createElement('div'); hi.className='blade-hi fx';
    hi.style.left=((lt-fs)*S.zoom)+'px'; hi.style.width=Math.max(2,(fe-lt)*S.zoom)+'px';
    tgt.el.appendChild(hi);
    const ln=document.createElement('div'); ln.className='blade-line'; ln.style.left=((lt-fs)*S.zoom)+'px';
    tgt.el.appendChild(ln);
  } else if(tgt.kind==='clip'||tgt.kind==='audio'){
    const clip=tgt.kind==='audio'?audioClipsList().find(c=>c.id===tgt.id):S.doc.clips.find(c=>c.id===tgt.id);
    const row=tgt.el.closest('.tl-track');
    if(!clip||!row)return;
    let t=S.snap?snapValue(rawT,clip.id):rawT;
    t=clamp(t,clip.start+.01,clip.start+clip.duration-.01);
    const obj=document.createElement('div'); obj.className='blade-obj';
    obj.style.left=(clip.start*S.zoom)+'px'; obj.style.width=Math.max(2,clip.duration*S.zoom)+'px';
    row.appendChild(obj);
    const hi=document.createElement('div'); hi.className='blade-hi';
    hi.style.left=(t*S.zoom)+'px'; hi.style.width=Math.max(2,(clip.start+clip.duration-t)*S.zoom)+'px';
    row.appendChild(hi);
    const ln=document.createElement('div'); ln.className='blade-line'; ln.style.left=(t*S.zoom)+'px';
    row.appendChild(ln);
  } else if(tgt.kind==='lane'){
    const ln=document.createElement('div'); ln.className='blade-line'; ln.style.left=(rawT*S.zoom)+'px';
    tgt.el.appendChild(ln);
  }
}
function bladeCutAt(e){
  const tgt=bladeTargetAt(e); if(!tgt||tgt.kind==='lane')return false;
  const rawT=bladeTimeAt(e);
  if(tgt.kind==='fx'){
    const owner=S.doc.clips.find(c=>c.id===tgt.ownerId); if(!owner)return true;
    const t=S.snap?snapValue(rawT,owner.id):rawT;
    splitFxAt(owner,tgt.fxIdx,t);
    return true;
  }
  if(tgt.kind==='audio'){
    const ac=audioClipsList().find(c=>c.id===tgt.id); if(!ac)return true;
    const t=clamp(S.snap?snapValue(rawT,ac.id):rawT,ac.start+.1,ac.start+ac.duration-.1);
    splitAudioClipAt(ac,t);
    return true;
  }
  const c=S.doc.clips.find(x=>x.id===tgt.id); if(!c)return true;
  const t=clamp(S.snap?snapValue(rawT,c.id):rawT,c.start+.1,c.start+c.duration-.1);
  splitClipObjectAt(c,t);
  return true;
}
function bindBladeTool(){
  const body=$('#tlBody'); if(!body)return;
  window.addEventListener('pointermove',e=>{if(S.blade)updateBladeHover(e);});
  body.addEventListener('pointerdown',e=>{
    if(!S.blade)return;
    if(e.button===2){toggleBlade(false);return;}
    e.preventDefault(); e.stopPropagation();
    bladeCutAt(e);
  },true);
  body.addEventListener('pointerleave',()=>{clearBladeHi();const bc=$('#bladeCursor');if(bc)bc.hidden=true;});
  body.addEventListener('contextmenu',e=>{if(S.blade){e.preventDefault();toggleBlade(false);}});
}
function bindClipDrag(){
  document.querySelectorAll('.clip').forEach(el=>{
    el.addEventListener('pointerdown',e=>{
      const id=el.dataset.clip; const clip=S.doc.clips.find(c=>c.id===id); if(!clip)return;
      if(e.altKey&&clip.kind!=='effect'){e.preventDefault();e.stopPropagation();toggleMultiSelect(id);return;}
      const trimEl=e.target.closest('.trim'); const mode=trimEl?trimEl.dataset.trim:'move';
      const startX=e.clientX, orig={start:clip.start,duration:clip.duration};
      // NOTE: selectClip() re-renders the timeline DOM, replacing `el`. The drag
      // listeners therefore live on window (not on el) and always restyle the
      // current element — binding them to el made trim/move dead (the resize
      // cursor showed, but nothing ever moved).
      S.fxSel=null; _lastTimelinePick={clipId:id,at:performance.now()};
      selectClip(id);
      let moved=false;
      const move=ev=>{
        if(Math.abs(ev.clientX-startX)>2)moved=true;
        const dt=(ev.clientX-startX)/S.zoom;
        if(mode==='move'){
          const si=snapMoveStartInfo(orig.start+dt,clip.duration,id);
          clip.start=S.snap?clampMoveNoOverlap(S.doc.clips,clip,orig.start,si.v,trackOfClip):si.v;
          showTlGuides([si.line]);
          // vertical drag onto another lane of the same kind moves the clip there
          const rowEl=[...document.querySelectorAll('.tl-track[data-track]')].find(r=>{const b=r.getBoundingClientRect();return ev.clientY>=b.top&&ev.clientY<=b.bottom;});
          if(rowEl){
            const lid=rowEl.dataset.track, base=kindBase(clip.kind);
            if((lid===base||lid.startsWith(base+'-'))&&(clip.lane||base)!==lid){clip.lane=lid;moved=true;renderTimelineClipsOnly();}
          }
        }
        else if(mode==='l'){const si=snapValueInfo(orig.start+dt,id);let ns=clamp(si.v,0,orig.start+orig.duration-.2);const ce=S.snap?clampTrimNoOverlap(S.doc.clips,clip,orig,ns,orig.start+orig.duration,trackOfClip):[ns,orig.start+orig.duration];clip.start=ce[0];clip.duration=ce[1]-ce[0];showTlGuides([si.line]);}
        else{const si=snapValueInfo(orig.start+orig.duration+dt,id);let ne=clamp(si.v,orig.start+.2,7200);const ce=S.snap?clampTrimNoOverlap(S.doc.clips,clip,orig,orig.start,ne,trackOfClip):[orig.start,ne];clip.duration=ce[1]-ce[0];showTlGuides([si.line]);}
        const cur=document.querySelector(`.clip[data-clip="${id}"]`);
        if(cur){
          cur.style.left=(clip.start*S.zoom)+'px'; cur.style.width=Math.max(10,clip.duration*S.zoom)+'px';
          const meta=cur.querySelector('.clip-meta'); if(meta)meta.textContent=`${fmtTime(clip.start)} · ${clip.duration.toFixed(1)}s`;
        }
        // per-layer effect strips follow the clip LIVE during the drag
        // (they used to stay behind and only snap into place on mouse-up)
        if(clip.fx&&clip.fx.length){
          document.querySelectorAll(`.clip-fxrow[data-fxowner="${id}"]`).forEach(st=>{
            const fx=clip.fx[+st.dataset.fxidx]; if(!fx)return;
            const fs0=fx.fxStart!=null?fx.fxStart:0, fd0=fx.fxDur!=null?fx.fxDur:clip.duration;
            st.style.left=((clip.start+fs0)*S.zoom)+'px';
            st.style.width=Math.max(10,fd0*S.zoom)+'px';
          });
        }
        // transition strips anchored to this clip's edges follow live too
        if((S.doc.transitions||[]).length){
          document.querySelectorAll('.tr-strip').forEach(st=>{
            const tr=S.doc.transitions.find(x=>x.id===st.dataset.trid); if(!tr)return;
            const from=S.doc.clips.find(c=>c.id===tr.fromId), to=S.doc.clips.find(c=>c.id===tr.toId);
            if(!from||!to)return;
            const tw=trWindow(tr,from,to);
            st.style.left=(tw.w0*S.zoom)+'px'; st.style.width=Math.max(16,tw.dur*S.zoom)+'px';
          });
        }
        drawPreview();
      };
      const up=()=>{
        window.removeEventListener('pointermove',move); window.removeEventListener('pointerup',up); window.removeEventListener('pointercancel',up);
        clearTlGuides();
        if(moved)changed(mode==='move'?'Clip moved':(mode==='l'?'Clip trimmed':'Clip extended'));
      };
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',up);
      e.preventDefault();
    });
  });
}
function deleteClip(id){
  S.doc.clips=S.doc.clips.filter(c=>c.id!==id);
  S.doc.transitions=(S.doc.transitions||[]).filter(tr=>tr.fromId!==id&&tr.toId!==id);
  if(S.selectedId===id)S.selectedId=null;
  if(S.selectedTrId&&!selTransition())S.selectedTrId=null;
  changed('Clip deleted');
}
function deleteAudioClip(id){
  S.doc.audioClips=audioClipsList().filter(c=>c.id!==id);
  if(S.selectedAudioId===id)S.selectedAudioId=null;
  changed('Audio clip deleted');
  restartAudioIfPlaying();
}
function duplicateAudioClip(id){
  const c=audioClipsList().find(x=>x.id===id); if(!c)return;
  const copy=clone(c); copy.id=uid();
  let ns=c.start+c.duration;
  if(ns+c.duration>projectDuration()+.5)ns=c.start;
  copy.start=ns;
  S.doc.audioClips.push(copy); S.selectedAudioId=copy.id; S.selectedId=null;
  changed('Audio clip duplicated');
  restartAudioIfPlaying();
}
let _clipClipboard=null;
let _fxClipboard=null, _fxCopyStamp=0, _lastTimelinePick=null;
function copySelectedClip(cut){
  const ac=selAudioClip();
  if(ac&&!selClip()){
    _clipClipboard={audio:true,clip:clone(ac)};
    if(cut){deleteAudioClip(ac.id);toast('Audio clip cut — Ctrl+V to paste');}
    else toast('Audio clip copied — Ctrl+V to paste');
    return;
  }
  const c=selClip(); if(!c){toast('Select a clip first');return;}
  _clipClipboard={audio:false,clip:clone(c)};
  if(cut){deleteClip(c.id);toast('Clip cut — Ctrl+V to paste');}
  else toast('Clip copied — Ctrl+V to paste');
}
function pasteClip(){
  if(!_clipClipboard){toast('Nothing copied yet — select a clip and press Ctrl+C');return;}
  if(_clipClipboard.audio){
    const copy=clone(_clipClipboard.clip);
    if(!S.doc.audioTracks.find(m=>m.id===copy.trackId)){toast('That song was removed — paste cancelled',{error:true});return;}
    copy.id=uid(); copy.lane=newLaneId('audio');
    copy.start=clamp(S.time,0,7200);
    const trk=tracks.find(t=>t.id===copy.trackId);
    if(trk&&trk.buffer)copy.duration=Math.min(copy.duration,Math.max(.2,(trk.buffer.duration-(copy.offset||0))/Math.max(.1,copy.speed||1)));
    S.doc.audioClips=audioClipsList(); S.doc.audioClips.push(copy);
    S.selectedAudioId=copy.id; S.selectedId=null; S.selectedTrId=null;
    changed('Audio clip pasted');
    restartAudioIfPlaying();
    return;
  }
  const copy=clone(_clipClipboard.clip||_clipClipboard);
  copy.id=uid(); copy.lane=newLaneId(copy.kind);
  if(copy.fx)copy.fx.forEach(f=>f.id=uid());
  copy.start=clamp(S.time,0,7200);
  copy.z=nextZ();
  S.doc.clips.push(copy); S.selectedId=copy.id;
  changed('Clip pasted');
}
/* Copy/cut/paste for a single effect segment (fx strip): the clipboard
   holds just that effect with its trimmed window. Pasting targets the clip
   picked on the timeline after copying (at the playhead inside it), else the
   currently selected clip, else — with no new place picked — right after the
   original segment on its own layer. */
function copyFxSelected(cut){
  const sel=S.fxSel; if(!sel){copySelectedClip(cut);return;}
  const owner=S.doc.clips.find(c=>c.id===sel.ownerId);
  const fx=owner&&owner.fx&&owner.fx[sel.fxIdx];
  if(!owner||!fx){S.fxSel=null;copySelectedClip(cut);return;}
  _fxClipboard={ownerId:owner.id,entry:clone(fx)};
  _fxCopyStamp=performance.now();
  if(cut){owner.fx.splice(sel.fxIdx,1);S.fxSel=null;changed('Effect segment cut');}
  else toast('Effect segment copied — click a place in the timeline, then Ctrl+V (no place picked = pastes right after the original)');
}
function copySelection(cut){
  if(S.fxSel){copyFxSelected(cut);return;}
  copySelectedClip(cut);
}
function pasteFxClipboard(){
  if(!_fxClipboard)return false;
  const entry0=_fxClipboard.entry;
  const segDur0=entry0.fxDur!=null?entry0.fxDur:null;
  let target=null,startOff=0;
  const pick=_lastTimelinePick;
  if(pick&&pick.at>_fxCopyStamp){
    const pc=S.doc.clips.find(c=>c.id===pick.clipId);
    if(pc&&pc.kind!=='effect'){
      target=pc;
      const sd=segDur0!=null?segDur0:target.duration;
      startOff=clamp(S.time-target.start,0,Math.max(0,target.duration-Math.min(sd,target.duration)));
    }
  }
  if(!target&&S.fxSel){
    const src=S.doc.clips.find(c=>c.id===_fxClipboard.ownerId);
    const sFx=src&&src.fx&&src.fx[S.fxSel.fxIdx];
    if(src&&sFx){target=src;startOff=(sFx.fxStart!=null?sFx.fxStart:0)+(sFx.fxDur!=null?sFx.fxDur:src.duration);}
  }
  if(!target){
    const sc=selClip();
    if(sc&&sc.kind!=='effect'&&sc.id!==_fxClipboard.ownerId){
      target=sc;
      const sd=segDur0!=null?segDur0:target.duration;
      startOff=clamp(S.time-target.start,0,Math.max(0,target.duration-Math.min(sd,target.duration)));
    }
  }
  if(!target)return false;
  const srcOwner=S.doc.clips.find(c=>c.id===_fxClipboard.ownerId);
  const segDur=segDur0!=null?segDur0:(srcOwner?srcOwner.duration:target.duration);
  startOff=clamp(startOff,0,Math.max(0,target.duration-Math.min(segDur,target.duration)));
  const entry=clone(entry0);
  entry.id=uid(); entry.fxStart=startOff; entry.fxDur=Math.min(segDur,Math.max(.1,target.duration-startOff));
  target.fx=target.fx||[]; target.fx.push(entry);
  S.fxSel={ownerId:target.id,fxIdx:target.fx.length-1};
  changed('Effect pasted on '+target.name);
  return true;
}
function duplicateClip(id){
  const c=S.doc.clips.find(x=>x.id===id); if(!c)return;
  const copy=clone(c); copy.id=uid(); copy.name=c.name+' copy'; copy.lane=newLaneId(copy.kind);
  if(copy.fx)copy.fx.forEach(f=>f.id=uid());
  let ns=c.start+c.duration;
  if(ns+c.duration>projectDuration()+.5)ns=c.start;
  copy.start=ns; copy.z=nextZ();
  S.doc.clips.push(copy); S.selectedId=copy.id;
  changed('Clip duplicated'); toast('Clips selected: 1 — duplicated');
}
function splitClipObjectAt(c,t){
  if(!c||t<=c.start+.1||t>=c.start+c.duration-.1)return null;
  pushHistory();
  const right=clone(c); right.id=uid(); right.start=t; right.duration=c.start+c.duration-t; right.z=c.z; // cut parts stay in the SAME layer slot — never jump to the top and cover other layers
  if(right.fx)right.fx.forEach(f=>f.id=uid());
  // Split also cuts applied per-layer effects at the same point: each half
  // keeps only the part of the effect window that falls on it (re-based).
  // Legacy full-length entries (no window) stay full on both halves.
  const origDur=c.duration, splitOff=t-c.start;
  const adjFx=(list,from,to)=>(list||[]).map(f=>{
    if(f.fxStart==null)return f;
    const fs=f.fxStart, fe=fs+(f.fxDur!=null?f.fxDur:origDur);
    const ns=Math.max(fs,from), ne=Math.min(fe,to);
    if(ne<=ns)return null;
    return {...f,fxStart:ns-from,fxDur:ne-ns};
  }).filter(Boolean);
  c.fx=adjFx(c.fx,0,splitOff);
  right.fx=adjFx(right.fx,splitOff,origDur);
  // a transition anchored at this clip's end now belongs to the right half (same end)
  for(const tr of (S.doc.transitions||[]))if(tr.fromId===c.id)tr.fromId=right.id;
  if(S.fxSel&&(S.fxSel.ownerId===c.id||S.fxSel.ownerId===right.id))S.fxSel=null;
  c.duration=t-c.start;
  S.doc.clips.push(right);
  changed(null,true);
  toast('Cut “'+c.name+'” in two at '+fmtTime(t));
  return right;
}
function splitAudioClipAt(ac,t){
  if(!ac||t<=ac.start+.1||t>=ac.start+ac.duration-.1)return null;
  pushHistory();
  const right=clone(ac); right.id=uid(); right.start=t; right.offset=(ac.offset||0)+(t-ac.start)*(ac.speed||1); right.duration=ac.start+ac.duration-t;
  right.fadeIn=0; right.fadeOut=ac.fadeOut||0; ac.fadeOut=0;
  ac.duration=t-ac.start;
  S.doc.audioClips.push(right);
  changed(null,true);
  restartAudioIfPlaying();
  toast('Cut the audio clip in two at '+fmtTime(t));
  return right;
}
function splitFxAt(owner,fxIdx,t){
  const fx=owner&&owner.fx&&owner.fx[fxIdx]; if(!fx)return null;
  const lt=t-owner.start;
  const fs=fx.fxStart!=null?fx.fxStart:0, fe=fs+(fx.fxDur!=null?fx.fxDur:owner.duration);
  if(lt<=fs+.1||lt>=fe-.1){toast('Click inside the effect strip, away from its edges, to cut it.',{error:true});return null;}
  pushHistory();
  fx.fxStart=fs; fx.fxDur=lt-fs;
  const right=clone(fx); right.id=uid(); right.fxStart=lt; right.fxDur=fe-lt;
  owner.fx.splice(fxIdx+1,0,right);
  S.fxSel={ownerId:owner.id,fxIdx:fxIdx+1};
  changed(null,true);
  toast('Effect segment cut in two at '+fmtTime(t));
  return right;
}
function splitSelected(){
  const t=S.time;
  const ac=selAudioClip();
  if(ac&&!selClip()){
    if(t<=ac.start+.1||t>=ac.start+ac.duration-.1){toast('Move the red line into this audio clip to split it in two.',{error:true});return;}
    splitAudioClipAt(ac,t); return;
  }
  const c=selClip();
  if(!c){toast('Select a clip, then move the red line inside it to split it in two.');return;}
  if(t<=c.start+.1||t>=c.start+c.duration-.1){toast('Move the red line into this clip to split it in two. Leave a little of the clip on each side of the line.',{error:true});return;}
  splitClipObjectAt(c,t);
}
/* Trim a clip's start/end exactly to the playhead (Q / W), rebasing its
   per-layer effect windows and dropping transitions at the removed edge. */
function _rebaseFxForTrim(c,mode,cutTl){
  if(!c.fx||!c.fx.length)return;
  const oldDur=c.duration;
  c.fx=c.fx.map(f=>{
    if(f.fxStart==null)return f;
    const fs=f.fxStart, fe=fs+(f.fxDur!=null?f.fxDur:oldDur);
    if(mode==='start'){
      if(fe<=cutTl)return null;
      return {...f,fxStart:Math.max(0,fs-cutTl),fxDur:fe-Math.max(fs,cutTl)};
    }
    if(fs>=cutTl)return null;
    return {...f,fxStart:fs,fxDur:Math.min(fe,cutTl)-fs};
  }).filter(Boolean);
}
function trimStartToPlayhead(){
  const t=S.time, ac=selAudioClip(), c=selClip();
  if(ac&&!c){
    if(t<=ac.start+.1||t>=ac.start+ac.duration-.1){toast('Move the red line inside this audio clip to trim its start.',{error:true});return;}
    const delta=t-ac.start, sp=ac.speed||1, trk=tracks.find(x=>x.id===ac.trackId);
    ac.offset=(ac.offset||0)+delta*sp;
    if(trk&&trk.buffer)ac.duration=Math.min(ac.duration-delta,Math.max(.2,(trk.buffer.duration-ac.offset)/Math.max(.1,sp)));
    else ac.duration-=delta;
    ac.fadeIn=Math.max(0,(ac.fadeIn||0)-delta);
    ac.start=t;
    changed('Audio start trimmed to the playhead'); restartAudioIfPlaying(); return;
  }
  if(!c){toast('Select a clip, then move the red line to where it should start.');return;}
  if(t<=c.start+.1||t>=c.start+c.duration-.1){toast('Move the red line inside this clip to trim its start.',{error:true});return;}
  const delta=t-c.start;
  _rebaseFxForTrim(c,'start',delta);
  S.doc.transitions=(S.doc.transitions||[]).filter(tr=>tr.toId!==c.id);
  c.start=t; c.duration-=delta;
  changed('Start trimmed to the playhead');
}
function trimEndToPlayhead(){
  const t=S.time, ac=selAudioClip(), c=selClip();
  if(ac&&!c){
    if(t<=ac.start+.1||t>=ac.start+ac.duration-.1){toast('Move the red line inside this audio clip to trim its end.',{error:true});return;}
    ac.duration=t-ac.start;
    if((ac.fadeOut||0)>ac.duration)ac.fadeOut=ac.duration;
    changed('Audio end trimmed to the playhead'); restartAudioIfPlaying(); return;
  }
  if(!c){toast('Select a clip, then move the red line to where it should end.');return;}
  if(t<=c.start+.1||t>=c.start+c.duration-.1){toast('Move the red line inside this clip to trim its end.',{error:true});return;}
  const newDur=t-c.start;
  _rebaseFxForTrim(c,'end',newDur);
  S.doc.transitions=(S.doc.transitions||[]).filter(tr=>tr.fromId!==c.id);
  c.duration=newDur;
  changed('End trimmed to the playhead');
}
function setClipSpeed(v){
  v=clamp(v,.1,8);
  const ac=selAudioClip(), c=selClip();
  if(ac&&!c){ac.speed=v;changed('Audio speed '+v+'x');restartAudioIfPlaying();return;}
  if(!c){toast('Select a clip first, then set its speed.');return;}
  c.speed=v;
  changed(c.name+' speed '+v+'x');
}
function closeSpeedMenu(){const m=$('#speedMenu');if(m)m.remove();document.removeEventListener('pointerdown',speedMenuOutside,true);}
function speedMenuOutside(e){const m=$('#speedMenu');if(m&&!m.contains(e.target)&&!e.target.closest('#speedBtn'))closeSpeedMenu();}
function openSpeedMenu(btn){
  closeSpeedMenu();
  const m=document.createElement('div'); m.id='speedMenu'; m.className='row-menu speed-menu';
  m.innerHTML=`
    <button class="sp-item" data-spsub="slow"><span>Slow</span><span class="sp-chev">›</span></button>
    <button class="sp-item" data-spsub="fast"><span>Fast</span><span class="sp-chev">›</span></button>
    <button class="sp-item" data-spval="1"><span>Normal 1.0x</span></button>
    <div class="sp-sep"></div>
    <button class="sp-item" id="spCustomBtn"><span>Custom speed…</span></button>
    <div class="sp-custom-row" id="spCustomRow" hidden><input class="inp" type="number" id="spCustomVal" min="0.1" max="8" step="0.05" value="1.5"><span>x</span><button class="btn primary" id="spCustomApply">Apply</button></div>
    <div class="sp-sub" id="spSub-slow" hidden>${[.125,.25,.5].map(v=>`<button class="sp-item" data-spval="${v}"><span>${v}x</span></button>`).join('')}</div>
    <div class="sp-sub" id="spSub-fast" hidden>${[1.5,2,3,4].map(v=>`<button class="sp-item" data-spval="${v}"><span>${v}x</span></button>`).join('')}</div>`;
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-220))+'px';
  m.style.top=Math.min(r.bottom+6,window.innerHeight-280)+'px';
  const showSub=name=>{
    ['slow','fast'].forEach(n=>{const s=m.querySelector('#spSub-'+n);if(s)s.hidden=n!==name;});
    if(name){const s=m.querySelector('#spSub-'+name);const row=m.querySelector(`[data-spsub="${name}"]`);if(s&&row)s.style.top=row.offsetTop+'px';}
  };
  m.querySelectorAll('[data-spsub]').forEach(b=>{
    b.addEventListener('mouseenter',()=>showSub(b.dataset.spsub));
  });
  m.addEventListener('mouseleave',()=>showSub(null));
  m.querySelectorAll('[data-spval]').forEach(b=>b.onclick=()=>{const v=parseFloat(b.dataset.spval);closeSpeedMenu();setClipSpeed(v);});
  const custRow=m.querySelector('#spCustomRow');
  m.querySelector('#spCustomBtn').onclick=()=>{custRow.hidden=!custRow.hidden;if(!custRow.hidden)m.querySelector('#spCustomVal').focus();};
  m.querySelector('#spCustomApply').onclick=()=>{const v=parseFloat(m.querySelector('#spCustomVal').value);closeSpeedMenu();if(isFinite(v))setClipSpeed(v);};
  document.addEventListener('pointerdown',speedMenuOutside,true);
}
function duplicateSelected(){
  if(selTransition())return;
  const ac=selAudioClip(); if(ac&&!selClip()){duplicateAudioClip(ac.id);return;}
  const c=selClip(); if(c)duplicateClip(c.id);
}
function deleteFxSelected(){
  const sel=S.fxSel; if(!sel)return false;
  const owner=S.doc.clips.find(c=>c.id===sel.ownerId);
  const fx=owner&&owner.fx&&owner.fx[sel.fxIdx];
  if(!owner||!fx){S.fxSel=null;return false;}
  const lab=(WMV.EFFECTS[fx.type]||{}).label||fx.type;
  owner.fx.splice(sel.fxIdx,1);
  S.fxSel=null;
  changed(lab+' effect deleted from '+owner.name);
  return true;
}
function deleteSelected(){
  if(deleteFxSelected())return;
  const tr=selTransition(); if(tr){deleteTransition(tr.id);return;}
  const ac=selAudioClip(); if(ac&&!selClip()){deleteAudioClip(ac.id);return;}
  const c=selClip(); if(c)deleteClip(c.id);
}

/* ---------------- transport / timeline events ---------------- */
function updatePlayBtn(){$('#playBtn').innerHTML=icon(S.playing?'pause':'play',17);$('#playBtn').title=S.playing?'Pause':'Play / pause (Space)';}
function flashBtn(el){if(!el)return;el.classList.add('hit');setTimeout(()=>el.classList.remove('hit'),180);}
function updateSnapLoopBtns(){
  $('#snapBtn').classList.toggle('active',S.snap);
  $('#loopBtn').classList.toggle('active',S.loop);
  const ts=$('#tlSnapBtn'); if(ts){ts.classList.toggle('on',!!S.snap);ts.title=S.snap?'Alignment ON — the pink guide appears only when your clip edge reaches another clip; clips stick edge-to-edge and cannot overlap on the same lane':'Alignment OFF — no snap, no guide lines; clips move freely and CAN overlap on the same lane';}
  const tl=$('#tlLoopBtn'); if(tl){tl.classList.toggle('on',!!S.loop);tl.title=S.loop?'Loop playback ON':'Loop playback OFF';}
}
function highlightCue(){
  if(S.panel!=='lyrics')return;
  document.querySelectorAll('.cue-row').forEach((el,i)=>{const c=S.doc.lyricsCues[i];el.classList.toggle('playing',!!c&&S.time>=c.start&&S.time<c.end);});
}

/* ---------------- changed / refresh ---------------- */
function changed(label,skipHistory){
  if(!skipHistory)pushHistory();
  refreshAll();
  scheduleSave();
  if(label)toast(label);
}
function refreshAll(){
  S.doc.name=$('#projectName').value||S.doc.name;
  updateTimeLabel();
  fitPreview();
  renderTimeline();
  renderInspector();
  if(S.panel==='layers'||S.panel==='audio'||S.panel==='lyrics')renderPanel();
  updateUndoBtns(); updateRangeEl(); syncCvAspectBtns();
  $('#emptyState').classList.toggle('gone',tracks.length>0||S.doc.clips.length>0);
  $('#projectName').value=S.doc.name;
}
function syncDocToUI(){ /* after undo/redo/load */ }

/* ---------------- persistence (IndexedDB) ---------------- */
const DB_NAME='wavemotion-clone-v1';
function dbOpen(){return new Promise((res,rej)=>{
  const r=indexedDB.open(DB_NAME,1);
  r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('projects',{keyPath:'id'});db.createObjectStore('blobs');db.createObjectStore('assets');db.createObjectStore('meta');};
  r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
});}
function dbTx(store,mode,fn){return dbOpen().then(db=>new Promise((res,rej)=>{const tx=db.transaction(store,mode);const out=fn(tx.objectStore(store));tx.oncomplete=()=>res(out&&out.result!==undefined?out.result:out);tx.onerror=()=>rej(tx.error);}));}
function idbPut(store,key,val){return dbTx(store,'readwrite',s=>s.put(val,key));}
function idbGet(store,key){return dbOpen().then(db=>new Promise((res,rej)=>{const rq=db.transaction(store).objectStore(store).get(key);rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error);}));}
function idbAll(store){return dbOpen().then(db=>new Promise((res,rej)=>{const rq=db.transaction(store).objectStore(store).getAll();rq.onsuccess=()=>res(rq.result||[]);rq.onerror=()=>rej(rq.error);}));}
function idbDel(store,key){return dbTx(store,'readwrite',s=>s.delete(key));}
function scheduleSave(){clearTimeout(autosaveTimer);autosaveTimer=setTimeout(()=>saveProject(false),700);}
async function saveProject(manual){
  try{
    S.doc.name=$('#projectName').value||S.doc.name;
    const doc=clone(S.doc);
    await idbPut('projects',doc.id,{id:doc.id,name:doc.name,updatedAt:Date.now(),doc});
    for(const t of tracks){if(t.blob)await idbPut('blobs',doc.id+':'+t.id,t.blob);}
    for(const [vid,v] of videos){if(v.blob)await idbPut('blobs',doc.id+':video:'+vid,v.blob);}
    for(const [id,im] of images){if(userImages.includes(id))await idbPut('assets',doc.id+':'+id,{dataUrl:im.dataUrl,name:im.name});}
    await idbPut('meta','lastProjectId',doc.id);
    const d=new Date(); $('#savedNote').textContent='Saved '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
    if(manual)toast('Project saved on this device');
  }catch(e){console.warn('[pulseviz] save failed',e);}
}
async function loadProjectById(id){
  const rec=await idbGet('projects',id); if(!rec)return false;
  stopSources(); tracks=[]; images=new Map(); userImages=[];
  for(const v of videos.values()){try{URL.revokeObjectURL(v.url);}catch(e){}} videos=new Map();
  S.doc=rec.doc; S.selectedId=null; S.selectedAudioId=null; S.selectedTrId=null; S.range={in:null,out:null}; S.time=0; S.playing=false;
  {const pn0=$('#projectName'); if(pn0)pn0.value=S.doc.name||'';} // before async restore finishes
  // restore images
  const allAssets=await idbAll('assets');
  for(const rec2 of allAssets){ /* keys not in values; handled below per key scan */ }
  // per-key load via cursor through store
  await new Promise(res=>{
    dbOpen().then(db=>{
      const rq=db.transaction('assets').objectStore('assets').openCursor();
      rq.onsuccess=()=>{const cur=rq.result; if(!cur){res();return;}
        if(String(cur.key).startsWith(id+':')){const aid=String(cur.key).slice(id.length+1);const val=cur.value;
          const img=new Image(); img.onload=()=>{images.set(aid,{img,dataUrl:val.dataUrl,name:val.name});userImages.push(aid);cur.continue();}; img.onerror=()=>cur.continue(); img.src=val.dataUrl;}
        else cur.continue();};
      rq.onerror=()=>res();
    }).catch(()=>res());
  });
  // restore audio
  for(const m of S.doc.audioTracks){
    if(m.demo){const buf=await generateDemoBuffer();const tr={id:m.id,name:m.name,role:m.role,blob:null,buffer:buf,demo:true,muted:m.muted,solo:m.solo,srcs:[],gainNode:null,analysis:null,samples:null,wave240:null};tracks.push(tr);await analyseTrack(tr,null);}
    else{
      const blob=await idbGet('blobs',id+':'+m.id);
      if(blob){try{ensureCtx();const buf=await ctx.decodeAudioData(await blob.arrayBuffer());const tr={id:m.id,name:m.name,role:m.role,blob,buffer:buf,demo:false,muted:m.muted,solo:m.solo,srcs:[],gainNode:null,analysis:null,samples:null,wave240:null};tracks.push(tr);await analyseTrack(tr,null);}catch(e){console.warn('audio restore failed',e);}}
      else{ // audio file not kept (e.g. saved without permission) — keep metadata silent track placeholder
        toast('The audio of a track is not saved in this browser, so it is silent. Remove the track and add the song again.',{error:true,duration:7000});}
    }
  }
  // restore video blobs saved with the project
  await new Promise(res=>{
    dbOpen().then(db=>{
      const rq=db.transaction('blobs').objectStore('blobs').openCursor();
      rq.onsuccess=()=>{const cur=rq.result; if(!cur){res();return;}
        const key=String(cur.key), prefix=id+':video:';
        if(key.startsWith(prefix)){
          const vid=key.slice(prefix.length), blob=cur.value, url=URL.createObjectURL(blob);
          const el=document.createElement('video'); el.muted=true; el.loop=true; el.playsInline=true; el.preload='auto'; el.src=url;
          videos.set(vid,{el,url,blob,name:'Video'});
        }
        cur.continue();};
      rq.onerror=()=>res();
    }).catch(()=>res());
  });
  S.bpm=S.doc.demoBpm||S.bpm;
  migrateDoc();
  const pn=$('#projectName'); if(pn)pn.value=S.doc.name||'';
  pushHistory(); refreshAll(); fitZoomToContent();
  return true;
}
/* ---------------- .pulseviz project files (save / save as / open) ---------------- */
function blobToDataUrl(blob){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(blob);});}
async function serializePulseviz(){
  S.doc.name=($('#projectName').value||S.doc.name);
  const audio=[];
  for(const t of tracks){audio.push({id:t.id,name:t.name,role:t.role,muted:t.muted,solo:t.solo,demo:!!t.demo,dataUrl:(!t.demo&&t.blob)?await blobToDataUrl(t.blob):null});}
  const imgs={};
  for(const [id,im] of images){if(userImages.includes(id))imgs[id]={dataUrl:im.dataUrl,name:im.name};}
  const vids={};
  for(const [vid,v] of videos){if(v.blob){try{vids[vid]={dataUrl:await blobToDataUrl(v.blob),name:v.name||'Video'};}catch(e){}}}
  return {kind:'pulseviz-project',version:1,savedAt:new Date().toISOString(),doc:clone(S.doc),audio,images:imgs,videos:vids};
}
function confirmOverwrite(fname){
  return new Promise(res=>{
    const bd=$('#overwriteBackdrop'), tx=$('#overwriteText'), ok=$('#overwriteOk'), cancel=$('#overwriteCancel');
    if(!bd||!tx||!ok||!cancel){res(window.confirm('Overwrite '+fname+'?'));return;}
    tx.textContent='Saving will overwrite "'+fname+'" on disk. If this file belongs to a different project, cancel and use Save As instead — that other project would be lost.';
    bd.hidden=false;
    const done=v=>{bd.hidden=true;ok.onclick=cancel.onclick=null;bd.onclick=null;res(v);};
    ok.onclick=()=>done(true); cancel.onclick=()=>done(false);
    bd.onclick=e=>{if(e.target===bd)done(false);};
  });
}
async function savePulsevizFile(nameOverride,forceNew){
  const data=await serializePulseviz();
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
  const fname=((nameOverride||S.doc.name||'project')+'').replace(/[\\/:*?"<>|]+/g,'-').trim()||'project';
  try{localStorage.setItem('pulseviz-saved-once','1');}catch(e){}
  const d=new Date(); const sn=$('#savedNote'); if(sn)sn.textContent='Saved '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  // Preferred: write back to the same file on disk via its stored handle
  // (re-openable at startup from exactly where it was saved). Falls back to
  // a download where the File System Access API is unavailable.
  if(window.showSaveFilePicker){
    try{
      let handle=null;
      if(!nameOverride&&!forceNew){
        handle=await idbGet('meta','pulsevizFileHandle').catch(()=>null);
        if(handle){
          let perm='denied';
          try{perm=await handle.queryPermission({mode:'readwrite'});}catch(e){}
          if(perm==='granted'){
            if(!(await confirmOverwrite(handle.name))){toast('Save cancelled');return blob;}
            const w=await handle.createWritable(); await w.write(blob); await w.close();
            toast('Project saved to '+handle.name);
            return blob;
          }
        }
      }
      handle=await window.showSaveFilePicker({suggestedName:fname+'.pulseviz',types:[{description:'PulseViz project',accept:{'application/json':['.pulseviz']}}]});
      try{await idbPut('meta','pulsevizFileHandle',handle);}catch(e){}
      const w=await handle.createWritable(); await w.write(blob); await w.close();
      toast('Project saved as '+handle.name);
      return blob;
    }catch(e){
      if(e&&e.name==='AbortError'){toast('Save cancelled');return blob;}
      /* fall through to download */
    }
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=fname+'.pulseviz';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>{try{URL.revokeObjectURL(a.href);}catch(e){}},4000);
  toast('Project saved as '+fname+'.pulseviz');
  return blob;
}
async function loadPulsevizData(data){
  if(!data||data.kind!=='pulseviz-project')throw new Error('Not a .pulseviz project file');
  stopSources(); tracks=[]; images=new Map(); userImages=[];
  for(const v of videos.values()){try{URL.revokeObjectURL(v.url);}catch(e){}} videos=new Map();
  S.doc=data.doc; S.selectedId=null; S.selectedAudioId=null; S.selectedTrId=null; S.range={in:null,out:null}; S.time=0; S.playing=false;
  {const pn0=$('#projectName'); if(pn0)pn0.value=S.doc.name||'';} // before async restore: a pending autosave must not clobber the loaded name
  for(const id in (data.images||{})){
    const im=data.images[id];
    await new Promise(res=>{const img=new Image();img.onload=()=>{images.set(id,{img,dataUrl:im.dataUrl,name:im.name});userImages.push(id);res();};img.onerror=()=>res();img.src=im.dataUrl;});
  }
  for(const vid in (data.videos||{})){
    const vd=data.videos[vid];
    try{const blob=await (await fetch(vd.dataUrl)).blob();const url=URL.createObjectURL(blob);const el=document.createElement('video');el.muted=true;el.loop=true;el.playsInline=true;el.preload='auto';el.src=url;videos.set(vid,{el,url,blob,name:vd.name||'Video'});}catch(e){}
  }
  ensureCtx();
  for(const m of S.doc.audioTracks){
    if(m.demo){const buf=await generateDemoBuffer();const tr={id:m.id,name:m.name,role:m.role,blob:null,buffer:buf,demo:true,muted:m.muted,solo:m.solo,srcs:[],gainNode:null,analysis:null,samples:null,wave240:null};tracks.push(tr);await analyseTrack(tr,null);}
    else{
      const meta=(data.audio||[]).find(a=>a.id===m.id);
      if(meta&&meta.dataUrl){
        try{const blob=await (await fetch(meta.dataUrl)).blob();const buf=await ctx.decodeAudioData(await blob.arrayBuffer());const tr={id:m.id,name:m.name,role:m.role,blob,buffer:buf,demo:false,muted:m.muted,solo:m.solo,srcs:[],gainNode:null,analysis:null,samples:null,wave240:null};tracks.push(tr);await analyseTrack(tr,null);}catch(e){console.warn('audio restore failed',e);}
      }
    }
  }
  S.bpm=S.doc.demoBpm||S.bpm;
  migrateDoc();
  const pn=$('#projectName'); if(pn)pn.value=S.doc.name||'';
  pushHistory(); refreshAll(); fitZoomToContent();
  const sb=$('#startupBackdrop'); if(sb)sb.hidden=true;
  closeProjects();
}
async function loadPulsevizFile(file){
  const txt=await file.text();
  const data=JSON.parse(txt);
  await loadPulsevizData(data);
  toast('Project opened — “'+S.doc.name+'”');
}
function showStartupChooser(projs){
  const bd=$('#startupBackdrop'); if(!bd)return;
  const list=$('#startupList');
  const render=async()=>{
    let handle=null;
    try{handle=await idbGet('meta','pulsevizFileHandle');}catch(e){}
    const ps=projs||await listProjects().catch(()=>[]);
    let html='';
    if(handle){
      html+=`<div class="project-row">
        <div class="kind-ic">${icon('fileText',15)}</div>
        <div class="grow" style="flex:1;min-width:0"><div class="rname">${esc(handle.name)}</div><div class="rsub">Last saved .pulseviz file — opens from where you saved it</div></div>
        <button class="btn" data-startfile="1">Open</button>
      </div>`;
    }
    html+=ps.length?ps.map(p=>`<div class="project-row ${p.id===S.doc.id?'cur':''}">
      <div class="kind-ic">${icon('fileText',15)}</div>
      <div class="grow" style="flex:1;min-width:0"><div class="rname">${esc(p.name)}</div><div class="rsub">${new Date(p.updatedAt).toLocaleString()} · ${p.doc.clips.length} clips</div></div>
      ${p.id===S.doc.id?'<span class="chip blue">Open now</span>':`<button class="btn" data-startopen="${p.id}">Open</button>`}
    </div>`).join(''):(handle?'':'<p class="hint">No saved projects yet — open a .pulseviz file below, or start a new project.</p>');
    list.innerHTML=html;
    const fb=list.querySelector('[data-startfile]');
    if(fb)fb.onclick=async()=>{
      try{
        let perm='';
        try{perm=await handle.queryPermission({mode:'read'});}catch(e){}
        if(perm!=='granted'){perm=await handle.requestPermission({mode:'read'}).catch(()=>perm);}
        if(perm!=='granted'){toast('Permission to read the saved file was not granted.',{error:true});return;}
        const f=await handle.getFile();
        bd.hidden=true;
        await loadPulsevizFile(f);
      }catch(e){toast('Could not read the saved file.',{error:true});}
    };
    list.querySelectorAll('[data-startopen]').forEach(b=>b.onclick=async()=>{bd.hidden=true;toast('Opening project…');await loadProjectById(b.dataset.startopen);toast('Project opened');});
  };
  render();
  bd.hidden=false;
  $('#startupContinue').onclick=()=>{bd.hidden=true;};
  $('#startupNew').onclick=()=>{bd.hidden=true;newProject();};
  $('#startupOpenFile').onclick=()=>{$('#pulsevizInput').click();};
}
async function listProjects(){
  const all=await idbAll('projects'); return all.sort((a,b)=>b.updatedAt-a.updatedAt);
}
function openProjectsModal(){
  $('#projectsBackdrop').hidden=false;
  const list=$('#projectsList');
  list.innerHTML='<p class="hint">Loading…</p>';
  listProjects().then(projs=>{
    if(!projs.length){list.innerHTML='<p class="hint">No saved projects yet. Your work autosaves here on this device.</p>';return;}
    list.innerHTML=projs.map(p=>`<div class="project-row ${p.id===S.doc.id?'cur':''}">
      <div class="kind-ic">${icon('fileText',15)}</div>
      <div class="grow" style="flex:1;min-width:0"><div class="rname">${esc(p.name)}</div><div class="rsub">${new Date(p.updatedAt).toLocaleString()} · ${p.doc.clips.length} clips</div></div>
      ${p.id===S.doc.id?'<span class="chip blue">Open now</span>':`<button class="btn" data-openproj="${p.id}">Open</button>`}
      <button class="mini-btn danger" data-delproj="${p.id}" title="Delete project">${icon('trash',15)}</button></div>`).join('');
    list.querySelectorAll('[data-openproj]').forEach(b=>b.onclick=async()=>{closeProjects();toast('Opening project…');await loadProjectById(b.dataset.openproj);toast('Project opened');});
    list.querySelectorAll('[data-delproj]').forEach(b=>b.onclick=async()=>{await deleteProject(b.dataset.delproj);openProjectsModal();});
  });
}
function closeProjects(){$('#projectsBackdrop').hidden=true;}
async function deleteProject(id){
  await idbDel('projects',id);
  // clean blobs/assets by key scan
  await new Promise(res=>{dbOpen().then(db=>{let pend=2;const done=()=>{if(--pend<=0)res();};
    ['blobs','assets'].forEach(store=>{const rq=db.transaction(store,'readwrite').objectStore(store).openCursor();rq.onsuccess=()=>{const cur=rq.result;if(!cur){done();return;}if(String(cur.key).startsWith(id+':'))cur.delete();cur.continue();};rq.onerror=done;});}).catch(()=>res());});
  if(id===S.doc.id)newProject(true);
  toast('Project deleted');
}
function newProject(silent){
  pausePlayback(); stopSources(); tracks=[]; images=new Map(); userImages=[];
  for(const v of videos.values()){try{URL.revokeObjectURL(v.url);}catch(e){}} videos=new Map();
  S.doc=freshDoc(); S.selectedId=null; S.selectedAudioId=null; S.selectedTrId=null; S.range={in:null,out:null}; S.time=0; S.history=[];S.hIndex=-1;
  pushHistory(); refreshAll(); renderPanel();
  if(!silent)toast('New project started');
}
async function removeTrack(id){
  pausePlayback();
  const rt=tracks.find(t=>t.id===id);
  if(rt){for(const s of rt.srcs){try{s.stop();}catch(e){}} if(rt.gainNode)try{rt.gainNode.disconnect();}catch(e){}}
  tracks=tracks.filter(t=>t.id!==id);
  S.doc.audioTracks=S.doc.audioTracks.filter(m=>m.id!==id);
  if(S.selectedAudioId&&audioClipsList().some(c=>c.id===S.selectedAudioId&&c.trackId===id))S.selectedAudioId=null;
  S.doc.audioClips=audioClipsList().filter(c=>c.trackId!==id);
  for(const c of S.doc.clips){
    if(c.react&&c.react.source===id)c.react.source='master';
    for(const rx of (c.reactions||[]))if(rx.source===id)rx.source='master';
  }
  changed('Song removed');
}

/* ---------------- loading audio / demo ---------------- */
async function handleAudioFiles(files){
  const audioFiles=files.filter(f=>f.type.startsWith('audio')||/\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(f.name));
  if(!audioFiles.length){toast('No audio files there. Use MP3, WAV, M4A, FLAC or OGG.',{error:true});return;}
  const wasEmpty=S.doc.clips.length===0;
  for(const f of audioFiles){
    if(tracks.length>=8){toast('audio_rejected: too many files (capped).',{error:true});break;}
    try{const tr=await addAudioBlob(f,f.name,guessRole(f.name));toast('Added '+f.name+' as '+ROLE_LABEL[tr.role]);}
    catch(e){console.error(e);toast('Could not read this audio file: '+f.name,{error:true});}
  }
  if(wasEmpty&&tracks.length){
    const dur=songDuration();
    const c=makeClip('visualizer','circleBars',{start:0,duration:dur,name:'Radial bars'});
    c.params.colors=[...S.doc.brandColors.slice(0,3)];
    S.doc.clips.push(c); S.selectedId=c.id;
  }
  // stretch clips to song if shorter template was applied at 12s default? keep as-is except full-length ones
  changed('Audio added'); renderPanel(); fitZoomToContent();
}
let demoLoading=false;
async function loadDemoSong(){
  if(demoLoading)return; demoLoading=true;
  try{
    showAnalysing(true,'Reading your song…');
    if(!tracks.find(t=>t.demo)){
      ensureCtx();
      const buf=await generateDemoBuffer();
      const tr={id:'demo-track',name:'Demo — Night Drive (124 BPM)',role:'mix',blob:null,buffer:buf,demo:true,muted:false,solo:false,srcs:[],gainNode:null,analysis:null,samples:buf.getChannelData(0),wave240:null};
      tracks.push(tr);
      if(!S.doc.audioTracks.find(x=>x.id===tr.id))S.doc.audioTracks.push({id:tr.id,name:tr.name,role:tr.role,muted:false,solo:false,demo:true,duration:buf.duration});
      ensureAudioClips();
      if(!audioClipsList().some(c=>c.trackId===tr.id))S.doc.audioClips.push(makeAudioClip(tr));
      showAnalysing(true,'Analysing…');
      await analyseTrack(tr,p=>{$('#analysingText').textContent='Analysing… '+Math.round(p*100)+'%';});
    }
    S.bpm=124; S.doc.demoBpm=124;
    const wasEmpty=S.doc.clips.length===0;
    if(wasEmpty)applyTemplate('night-drive');
    changed('Demo song loaded');
    toast('Demo — Night Drive (124 BPM) loaded. Press play.');
  }catch(e){console.error(e);toast('Could not load the demo song.',{error:true});}
  finally{showAnalysing(false);demoLoading=false;}
}
function fitZoomToContent(){
  const d=projectDuration(); const w=$('#tlScroll').clientWidth||900;
  const z=clamp(Math.floor((w-40)/Math.max(1,d)),6,60);
  S.zoom=z; $('#zoomRange').value=z; renderTimeline();
}

/* ---------------- export ---------------- */
function exportDims(aspect,res){
  const [aw,ah]=aspectWH(aspect);
  let w,h;
  if(aw>=ah){h=res;w=Math.round(res*aw/ah);}else{w=res;h=Math.round(res*ah/aw);}
  w-=w%2;h-=h%2; return {w,h};
}
function loudestRange(){
  const sorted=[...audioClipsList()].sort((a,b)=>a.start-b.start);
  const mc=sorted.find(c=>{const mt2=S.doc.audioTracks.find(m=>m.id===c.trackId);return mt2&&(mt2.role==='mix'||mt2.role==='master');})||sorted[0];
  const mt=mc?tracks.find(t=>t.id===mc.trackId):masterTrack();
  if(!mt||!mt.analysis)return {start:0,end:Math.min(30,projectDuration())};
  const an=mt.analysis;
  const srcStart=mc?(mc.offset||0):0, srcEnd=mc?srcStart+mc.duration:an.dur;
  const win=Math.min(30,Math.max(1,srcEnd-srcStart)), stepFrames=Math.max(1,Math.round(1/an.hop));
  let best=-1,bestSrc=srcStart;
  const prefix=[0]; for(let i=0;i<an.n;i++)prefix.push(prefix[i]+(an.peaks[i]||0));
  const winFrames=Math.min(an.n,Math.floor(win/an.hop));
  const f0=Math.floor(srcStart/an.hop), f1=Math.max(f0,Math.floor(srcEnd/an.hop)-winFrames);
  for(let s=f0;s<=f1;s+=stepFrames){const v=prefix[Math.min(an.n,s+winFrames)]-prefix[s];if(v>best){best=v;bestSrc=s*an.hop;}}
  const tlStart=(mc?mc.start:0)+(bestSrc-srcStart);
  return {start:tlStart,end:tlStart+win};
}
function exportRangeFor(mode){
  const dur=songDuration()||projectDuration();
  if(mode==='range'&&S.range.in!=null&&S.range.out!=null&&S.range.out>S.range.in)return {start:S.range.in,end:S.range.out};
  if(mode==='loudest'){const r=loudestRange();return {start:r.start,end:Math.min(r.end,dur)};}
  return {start:0,end:dur};
}
function openExport(){
  $('#projectsBackdrop').hidden=true;
  $('#exportBackdrop').hidden=false;
  $('#exportForm').hidden=false;$('#exportProgress').hidden=true;$('#exportDone').hidden=true;
  document.querySelectorAll('#expAspect button').forEach(b=>b.classList.toggle('active',b.dataset.v===S.doc.aspect));
  document.querySelectorAll('#expRangeMode button').forEach((b,i)=>b.classList.toggle('active',i===0));
  updateExportMimeLabel(); updateExportRangeHint();
  const r=$('#renderBtn'); const mime=pickMime(); r.textContent=mime&&mime.includes('mp4')?'Render MP4':'Render video';
}
function updateExportRangeHint(){
  const mode=document.querySelector('#expRangeMode button.active')?.dataset.v||'all';
  const r=exportRangeFor(mode); const dur=songDuration();
  $('#expRangeHint').textContent=dur?`Will render ${fmtTime(r.start)}–${fmtTime(r.end)} (${(r.end-r.start).toFixed(1)}s) at the size below.`:'Add a song first, or the export renders silent visuals.';
}
function pickMime(){
  const cands=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
  for(const c of cands){if(window.MediaRecorder&&MediaRecorder.isTypeSupported(c))return c;}
  return '';
}
function updateExportMimeLabel(){
  const mime=pickMime();
  $('#expNote').textContent=mime&&mime.includes('mp4')?'Your browser records MP4 with audio. Rendering happens frame by frame in this tab.':'This browser records WebM (also video) instead of MP4. Rendering happens frame by frame in this tab; keep it in front.';
}
/* Fast offline export via WebCodecs: frames are rendered as fast as possible
   (no realtime playback), encoded VP8/VP9 + Opus and muxed into WebM here.
   Falls back to the realtime MediaRecorder path when unsupported. */
function ebmlSizeBytes(n){
  let len=1; while(len<8&&BigInt(n)>=(1n<<BigInt(7*len))-1n)len++;
  let v=(1n<<BigInt(7*len))|BigInt(n);
  const out=new Uint8Array(len);
  for(let i=len-1;i>=0;i--){out[i]=Number(v&0xffn);v>>=8n;}
  return out;
}
function ebmlUintBytes(n){
  if(!n)return new Uint8Array([0]);
  let hex=Math.floor(n).toString(16); if(hex.length%2)hex='0'+hex;
  const out=new Uint8Array(hex.length/2);
  for(let i=0;i<out.length;i++)out[i]=parseInt(hex.substr(i*2,2),16);
  return out;
}
function ebmlEl(idHex,data){
  const idBytes=[]; for(let i=0;i<idHex.length;i+=2)idBytes.push(parseInt(idHex.substr(i,2),16));
  const size=ebmlSizeBytes(data.length);
  const out=new Uint8Array(idBytes.length+size.length+data.length);
  out.set(idBytes,0); out.set(size,idBytes.length); out.set(data,idBytes.length+size.length);
  return out;
}
function ebmlFloat64(x){const b=new DataView(new ArrayBuffer(8));b.setFloat64(0,x);return new Uint8Array(b.buffer);}
function ebmlConcat(parts){let len=0;for(const p of parts)len+=p.length;const out=new Uint8Array(len);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;}
function muxWebmFast(w,h,fps,durSec,videoCodecId,videoChunks,audioChunks){
  const enc=new TextEncoder();
  const ebmlHead=ebmlEl('1A45DFA3',ebmlConcat([
    ebmlEl('4286',ebmlUintBytes(1)),ebmlEl('42F7',ebmlUintBytes(1)),ebmlEl('42F2',ebmlUintBytes(4)),ebmlEl('42F3',ebmlUintBytes(8)),
    ebmlEl('4282',enc.encode('webm')),ebmlEl('4287',ebmlUintBytes(2)),ebmlEl('4285',ebmlUintBytes(2))
  ]));
  const info=ebmlEl('1549A966',ebmlConcat([
    ebmlEl('2AD7B1',ebmlUintBytes(1000000)),ebmlEl('4D80',enc.encode('PulseViz')),ebmlEl('5741',enc.encode('PulseViz')),
    ebmlEl('4489',ebmlFloat64(durSec*1000))
  ]));
  const vTrack=ebmlEl('AE',ebmlConcat([
    ebmlEl('D7',ebmlUintBytes(1)),ebmlEl('73C5',ebmlUintBytes(1)),ebmlEl('83',ebmlUintBytes(1)),
    ebmlEl('86',enc.encode(videoCodecId)),ebmlEl('23E383',ebmlUintBytes(Math.round(1e9/fps))),
    ebmlEl('E0',ebmlConcat([ebmlEl('B0',ebmlUintBytes(w)),ebmlEl('BA',ebmlUintBytes(h))]))
  ]));
  const trackParts=[vTrack];
  if(audioChunks&&audioChunks.length){
    const opusHead=new Uint8Array(19);
    opusHead.set([0x4f,0x70,0x75,0x73,0x48,0x65,0x61,0x64,1,2],0);
    const dv=new DataView(opusHead.buffer); dv.setUint16(10,312,true); dv.setUint32(12,48000,true);
    trackParts.push(ebmlEl('AE',ebmlConcat([
      ebmlEl('D7',ebmlUintBytes(2)),ebmlEl('73C5',ebmlUintBytes(2)),ebmlEl('83',ebmlUintBytes(2)),
      ebmlEl('86',enc.encode('A_OPUS')),ebmlEl('63A2',opusHead),
      ebmlEl('E1',ebmlConcat([ebmlEl('B5',ebmlFloat64(48000)),ebmlEl('9F',ebmlUintBytes(2)),ebmlEl('6264',ebmlUintBytes(16))]))
    ])));
  }
  const tracks=ebmlEl('1654AE6B',ebmlConcat(trackParts));
  const blocks=[];
  for(const c of videoChunks)blocks.push({track:1,tsMs:c.ts/1000,key:c.key,data:c.data});
  if(audioChunks)for(const c of audioChunks)blocks.push({track:2,tsMs:c.ts/1000,key:true,data:c.data});
  blocks.sort((a,b2)=>a.tsMs-b2.tsMs);
  const clusters=[]; let curStart=-1, cur=[];
  const flushCluster=()=>{
    if(!cur.length)return;
    const parts=[ebmlEl('E7',ebmlUintBytes(curStart))];
    for(const bl of cur){
      const rel=Math.round(bl.tsMs-curStart);
      const hdr=new Uint8Array(4);
      hdr[0]=0x80|bl.track; hdr[1]=(rel>>8)&0xff; hdr[2]=rel&0xff; hdr[3]=bl.key?0x80:0x00;
      parts.push(ebmlEl('A3',ebmlConcat([hdr,bl.data])));
    }
    clusters.push(ebmlEl('1F43B675',ebmlConcat(parts)));
    cur=[];
  };
  for(const bl of blocks){
    const cs=Math.floor(bl.tsMs/1000)*1000;
    if(curStart<0||cs!==curStart){flushCluster();curStart=cs;}
    cur.push(bl);
  }
  flushCluster();
  const segHead=new Uint8Array([0x18,0x53,0x80,0x67,0xff,0xff,0xff,0xff,0xff,0xff,0xff,0xff]);
  return ebmlConcat([ebmlHead,segHead,info,tracks,...clusters]);
}
async function startFastExport(){
  const aspect=document.querySelector('#expAspect button.active')?.dataset.v||S.doc.aspect;
  const res=parseInt($('#expRes').value,10), fps=parseInt($('#expFps').value,10), quality=$('#expQuality').value;
  const mode=document.querySelector('#expRangeMode button.active')?.dataset.v||'all';
  const range=exportRangeFor(mode);
  const {w,h}=exportDims(aspect,res);
  const bitrate=Math.min(quality==='high'?Math.round(w*h*fps*.32):Math.round(w*h*fps*.16),45000000);
  if(!window.VideoEncoder||!window.VideoFrame||typeof VideoEncoder.isConfigSupported!=='function')return false;
  let vCodec='',vCodecId='';
  for(const cand of [['vp09.00.10.08','V_VP9'],['vp8','V_VP8']]){
    try{const s=await VideoEncoder.isConfigSupported({codec:cand[0],width:w,height:h,bitrate,framerate:fps});if(s&&s.supported){vCodec=cand[0];vCodecId=cand[1];break;}}catch(e){}
  }
  if(!vCodec)return false;
  const hasAudioClips=audioClipsList().some(c=>{const t=tracks.find(x=>x.id===c.trackId);return t&&t.buffer;});
  let aSupported=false;
  if(window.AudioEncoder&&AudioEncoder.isConfigSupported){try{const s=await AudioEncoder.isConfigSupported({codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:192000});aSupported=!!(s&&s.supported);}catch(e){}}
  if(hasAudioClips&&!aSupported)return false;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx2d=canvas.getContext('2d');
  const exFast={fast:true,cancelled:false};
  S.exporting=exFast;
  $('#exportForm').hidden=true;$('#exportProgress').hidden=false;$('#exportDone').hidden=true;
  $('#expFill').style.width='0%';$('#expPct').textContent='0%';$('#expEta').textContent='';
  const durSec=range.end-range.start;
  const setProgress=(done,label)=>{
    $('#expFill').style.width=(done*100).toFixed(1)+'%';
    $('#expPct').textContent=Math.round(done*100)+'% · '+label;
  };
  try{
    // --- audio: render the mix offline, then encode Opus ---
    let audioChunks=[];
    if(hasAudioClips){
      setProgress(0.02,'mixing audio…');
      const off=new OfflineAudioContext(2,Math.max(1,Math.ceil(durSec*48000)),48000);
      const master=off.createGain(); master.gain.value=.9; master.connect(off.destination);
      const anySolo=tracks.some(t=>t.solo);
      const schedOff=(tr,delay,srcOffset,srcDur,rate,clip,into)=>{
        if(!tr.buffer||srcDur<=0)return;
        const src=off.createBufferSource(); src.buffer=tr.buffer; src.playbackRate.value=rate||1;
        if(clip&&(clip.fadeIn>0||clip.fadeOut>0)){
          const g=off.createGain(); src.connect(g); g.connect(master);
          const curve=x=>{let v=1;if(clip.fadeIn>0)v=Math.min(v,clamp(x/clip.fadeIn,0,1));if(clip.fadeOut>0)v=Math.min(v,clamp((clip.duration-x)/clip.fadeOut,0,1));return v;};
          const t0=delay, pts=[[0,curve(into||0)]];
          if(clip.fadeIn>0&&(into||0)<clip.fadeIn)pts.push([clip.fadeIn-into,curve(clip.fadeIn)]);
          if(clip.fadeOut>0){const fs2=clip.duration-clip.fadeOut-(into||0);if(fs2>0)pts.push([fs2,curve(clip.duration-clip.fadeOut)]);pts.push([clip.duration-(into||0),0]);}
          pts.sort((a,b2)=>a[0]-b2[0]);
          g.gain.setValueAtTime(pts[0][1],t0);
          for(let i=1;i<pts.length;i++)if(pts[i][0]>pts[i-1][0])g.gain.linearRampToValueAtTime(pts[i][1],t0+pts[i][0]);
        } else src.connect(master);
        try{src.start(delay,clamp(srcOffset,0,Math.max(0,tr.buffer.duration-.01)),srcDur);}catch(e){}
      };
      const clips=audioClipsList();
      if(clips.length){
        for(const c of clips){
          const tr=tracks.find(t=>t.id===c.trackId); if(!tr||!tr.buffer)continue;
          if(tr.muted||(anySolo&&!tr.solo))continue;
          if(c.start+c.duration<=range.start+.001)continue;
          const into=Math.max(0,range.start-c.start);
          const tlDur=Math.min(c.duration-into,range.end-(c.start+into));
          if(tlDur<=0)continue;
          schedOff(tr,Math.max(0,c.start-range.start),(c.offset||0)+into*(c.speed||1),tlDur,c.speed||1,c,into);
        }
      } else {
        for(const t of tracks){if(!t.buffer||t.muted||(anySolo&&!t.solo))continue;schedOff(t,0,range.start%t.buffer.duration,durSec,1,null,0);}
      }
      const rendered=await off.startRendering();
      const aenc=new AudioEncoder({output:(chunk)=>{const buf=new ArrayBuffer(chunk.byteLength);chunk.copyTo(buf);audioChunks.push({ts:chunk.timestamp,data:new Uint8Array(buf)});},error:e=>{throw e;}});
      aenc.configure({codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:192000});
      const step=960, total=rendered.length;
      for(let offS=0;offS<total;offS+=step){
        if(exFast.cancelled)throw new Error('cancelled');
        const n=Math.min(step,total-offS);
        const tmpL=new Float32Array(n), tmpR=new Float32Array(n);
        rendered.copyFromChannel(tmpL,0,offS); rendered.copyFromChannel(tmpR,1,offS);
        const data=new Float32Array(n*2); data.set(tmpL,0); data.set(tmpR,n);
        const ad=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:n,numberOfChannels:2,timestamp:Math.round(offS*1e6/48000),data:data.buffer});
        aenc.encode(ad); ad.close();
        if(aenc.encodeQueueSize>32)await new Promise(r=>setTimeout(r,5));
      }
      await aenc.flush(); aenc.close();
    }
    if(exFast.cancelled)throw new Error('cancelled');
    // --- video: render + encode frame by frame ---
    const videoChunks=[];
    const venc=new VideoEncoder({output:(chunk,meta)=>{const buf=new ArrayBuffer(chunk.byteLength);chunk.copyTo(buf);videoChunks.push({ts:chunk.timestamp,key:chunk.type==='key',data:new Uint8Array(buf)});},error:e=>{throw e;}});
    const cfg={codec:vCodec,width:w,height:h,bitrate,framerate:fps};
    try{await venc.configure({...cfg,latencyMode:'quality'});}catch(e){await venc.configure(cfg);}
    const totalFrames=Math.max(1,Math.ceil(durSec*fps));
    const t0perf=performance.now();
    const wasTime=S.time;
    for(let i=0;i<totalFrames;i++){
      if(exFast.cancelled)throw new Error('cancelled');
      const pos=range.start+i/fps;
      S.time=pos;
      WMV.drawScene(ctx2d,w,h,S.doc,baseFrameAt(pos),pos,previewApi());
      const vf=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/fps),duration:Math.round(1e6/fps)});
      venc.encode(vf,{keyFrame:i%(fps*2)===0}); vf.close();
      if(venc.encodeQueueSize>90)await new Promise(r=>setTimeout(r,10));
      if(i%15===0||i===totalFrames-1){
        const done=(i+1)/totalFrames;
        const el=(performance.now()-t0perf)/1000;
        setProgress(0.05+done*0.9,fmtTime(pos-range.start)+' / '+fmtTime(durSec));
        $('#expEta').textContent=done>.02?'about '+Math.max(1,Math.round(el/done-el))+'s left, based on the speed so far':'';
        await new Promise(r=>setTimeout(r,0));
      }
    }
    await venc.flush(); venc.close();
    if(exFast.cancelled)throw new Error('cancelled');
    const bytes=muxWebmFast(w,h,fps,durSec,vCodecId,videoChunks,audioChunks);
    const blob=new Blob([bytes],{type:'video/webm'});
    S.exporting=null;
    S.time=wasTime; seek(S.time,false); drawPreview();
    finishExport({chunks:[blob],mime:'video/webm',ext:'webm',w,h,fps,range});
    return true;
  }catch(e){
    S.exporting=null;
    $('#exportProgress').hidden=true;$('#exportForm').hidden=false;
    if(e&&e.message==='cancelled'){toast('Export cancelled');drawPreview();return true;}
    console.warn('[pulseviz] fast export failed, falling back to realtime:',e);
    toast('Fast render failed — recording in realtime instead…');
    return false;
  }
}
async function startExport(){
  if(S.expFast!==false){
    const ok=await startFastExport();
    if(ok)return;
  }
  startExportRealtime();
}

function startExportRealtime(){
  const aspect=document.querySelector('#expAspect button.active')?.dataset.v||S.doc.aspect;
  const res=parseInt($('#expRes').value,10), fps=parseInt($('#expFps').value,10), quality=$('#expQuality').value;
  const mode=document.querySelector('#expRangeMode button.active')?.dataset.v||'all';
  const range=exportRangeFor(mode);
  const {w,h}=exportDims(aspect,res);
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const mime=pickMime();
  if(!mime||!canvas.captureStream){toast('This browser cannot export video yet. You can edit here, then export with Chrome on Android or on a computer.',{error:true});return;}
  ensureCtx();
  const stream=canvas.captureStream(fps);
  const hasAudio=audioClipsList().some(c=>{const t=tracks.find(x=>x.id===c.trackId);return t&&t.buffer;});
  let combined=stream;
  if(hasAudio){const at=exportDest.stream.getAudioTracks()[0]; if(at)combined=new MediaStream([...stream.getVideoTracks(),at]);}
  const bitrate=quality==='high'?Math.round((w*h*fps)*.32):Math.round((w*h*fps)*.16);
  const rec=new MediaRecorder(combined,{mimeType:mime,videoBitsPerSecond:Math.min(bitrate,45000000),audioBitsPerSecond:192000});
  const chunks=[];
  rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
  const ex={canvas,ctx2d:canvas.getContext('2d'),rec,chunks,mime,range,w,h,fps,startedPerf:performance.now(),hasAudio,startPos:range.start,ext:mime.includes('mp4')?'mp4':'webm'};
  S.exporting=ex;
  $('#exportForm').hidden=true;$('#exportProgress').hidden=false;$('#exportDone').hidden=true;
  $('#expFill').style.width='0%';$('#expPct').textContent='0%';$('#expEta').textContent='';updateExportMimeLabel();
  rec.onstop=()=>finishExport(ex);
  rec.start(200);
  if(hasAudio){seek(range.start);startPlayback(range.start);}
  else{S.time=range.start;}
}
function exportTick(){
  const ex=S.exporting; if(!ex)return;
  // Wall-clock based position: audio playback is also realtime, and this stays correct
  // even if the AudioContext is suspended (e.g. restrictive autoplay policies).
  let pos=ex.range.start+(performance.now()-ex.startedPerf)/1000;
  S.time=pos;
  const total=ex.range.end-ex.range.start; const done=clamp((pos-ex.range.start)/total,0,1);
  const frame=baseFrameAt(pos);
  WMV.drawScene(ex.ctx2d,ex.w,ex.h,S.doc,frame,pos,previewApi());
  $('#expFill').style.width=(done*100).toFixed(1)+'%';
  $('#expPct').textContent=Math.round(done*100)+'% · '+fmtTime(pos-ex.range.start)+' / '+fmtTime(total);
  const elapsed=(performance.now()-ex.startedPerf)/1000;
  if(done>.02&&done<1)$('#expEta').textContent='about '+Math.max(1,Math.round(elapsed/done-elapsed))+'s left, based on the speed so far';
  if(pos>=ex.range.end-.03||done>=1){stopExport(true);}
}
function stopExport(finish){
  const ex=S.exporting; if(!ex)return;
  if(ex.fast){ex.cancelled=true;return;}
  if(ex.hasAudio)pausePlayback();
  try{ex.rec.stop();}catch(e){if(finish)finishExport(ex);}
  S.exporting=null;
  if(!finish){$('#exportProgress').hidden=true;$('#exportForm').hidden=false;}
}
function finishExport(ex){
  if(!ex||!ex.chunks.length){toast('The export stopped because of an error. Try again.',{error:true});return;}
  const blob=new Blob(ex.chunks,{type:ex.mime.split(';')[0]});
  const url=URL.createObjectURL(blob);
  const name=(S.doc.name||'pulseviz').replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-').toLowerCase()||'pulseviz';
  $('#exportDoneMeta').textContent=`${ex.w}×${ex.h} · ${ex.fps} fps · ${(blob.size/1048576).toFixed(1)} MB · ${ex.ext.toUpperCase()}`;
  const vid=$('#exportVideo'); vid.src=url;
  const dl=$('#downloadVideoBtn'); dl.href=url; dl.download=name+'.'+ex.ext;
  $('#exportProgress').hidden=true;$('#exportDone').hidden=false;
  toast('Your video is ready!');
}
function closeExport(){
  if(S.exporting)stopExport(false);
  $('#exportBackdrop').hidden=true;
}

/* ---------------- init ---------------- */
function initStaticIcons(){
  $('#undoBtn').innerHTML=icon('undo',16); $('#redoBtn').innerHTML=icon('redo',16);
  $('#snapBtn').innerHTML=icon('magnet',16); $('#loopBtn').innerHTML=icon('repeat',16); $('#canvasSelBtn').innerHTML=icon('canvasSel',16);
  const aboutBtnInit=$('#aboutBtn'); if(aboutBtnInit)aboutBtnInit.innerHTML=icon('info',16);
  const fileMenuInit=$('#fileMenuBtn'); if(fileMenuInit)fileMenuInit.innerHTML=icon('folder',15)+'<span class="lbl">File</span><span>▾</span>';
  $('#exportOpenBtn').innerHTML=icon('download',15)+'<span>Export</span>';
  $('#panelClose').innerHTML=icon('chevL',15);
  $('#panelAddBtn').innerHTML=icon('plus',14)+'<span>Add</span>';
  $('#dropIcon').innerHTML=icon('music',24);
  $('#toStartBtn').innerHTML=icon('skipBack',16);
  $('#zoomInBtn').innerHTML=icon('zoomIn',13); $('#zoomOutBtn').innerHTML=icon('zoomOut',13);
  $('#splitBtn').innerHTML=icon('splitBar',15)+'<span>Split</span>';
  $('#bladeBtn').innerHTML=icon('razor',14);
  $('#bladeCursor').innerHTML=icon('razor',18,1.4); // the mouse blade IS the menu scalpel icon, smaller + thin-stroked
  $('#trimStartBtn').innerHTML=icon('trimStart',14);
  $('#trimEndBtn').innerHTML=icon('trimEnd',14);
  $('#speedBtn').innerHTML=icon('speed',14);
  $('#fitTlBtn').innerHTML=icon('fitTl',13);
  $('#tlSnapBtn').innerHTML=icon('alignGuide',15);
  $('#tlLoopBtn').innerHTML=icon('repeat',14);
  $('#dupClipBtn').innerHTML=icon('copy',14)+'<span>Duplicate</span>';
  $('#delClipBtn').innerHTML=icon('trash',14)+'<span>Delete</span>';
  $('#cutClipBtn').innerHTML=icon('scissors',14);
  $('#copyClipBtn').innerHTML=icon('copy',14);
  $('#pasteClipBtn').innerHTML=icon('paste',14);
  $('#tlUndoBtn').innerHTML=icon('undo',14);
  $('#tlRedoBtn').innerHTML=icon('redo',14);
  $('#cvZoomOut').innerHTML=icon('zoomOut',14);
  $('#cvZoomIn').innerHTML=icon('zoomIn',14);
  document.querySelectorAll('[data-close-export],[data-close-projects]').forEach(b=>b.innerHTML=icon('x',15));
  updatePlayBtn(); updateSnapLoopBtns();
}
function bindStatic(){
  $('#undoBtn').onclick=undo; $('#redoBtn').onclick=redo;
  $('#snapBtn').onclick=()=>{S.snap=!S.snap;updateSnapBtns();toast(S.snap?'Snap on: clips snap to other clips\u2019 edges — the pink line shows the alignment.':'Snap off');};
  $('#loopBtn').onclick=()=>{S.loop=!S.loop;updateSnapLoopBtns();toast(S.loop?'Loop on':'Loop off');};
  $('#canvasSelBtn').onclick=()=>{S.canvasSelect=!S.canvasSelect;$('#canvasSelBtn').classList.toggle('active-amber',!!S.canvasSelect);toast(S.canvasSelect?'Canvas selection on — click a layer on the canvas to select and move it':'Canvas selection off');};
  function updateSnapBtns(){updateSnapLoopBtns();$('#snapBtn').classList.toggle('active-amber',S.snap);}
  $('#snapBtn').classList.toggle('active-amber',S.snap);
  const fileMenuBtn=$('#fileMenuBtn'); if(fileMenuBtn)fileMenuBtn.onclick=e=>{e.stopPropagation();openFileMenu(e.currentTarget);};
  const aboutBtn=$('#aboutBtn'); if(aboutBtn)aboutBtn.onclick=()=>{$('#aboutBackdrop').hidden=false;};
  const aboutClose=$('#aboutClose'); if(aboutClose)aboutClose.onclick=()=>{$('#aboutBackdrop').hidden=true;};
  const aboutBd=$('#aboutBackdrop'); if(aboutBd)aboutBd.addEventListener('click',e=>{if(e.target===aboutBd)aboutBd.hidden=true;});
  const saBtn=$('#saveAsBtn'); if(saBtn)saBtn.onclick=()=>{const n=($('#saveAsName').value||'').trim();savePulsevizFile(n||undefined);};
  const opBtn=$('#openPulseBtn'); if(opBtn)opBtn.onclick=()=>$('#pulsevizInput').click();
  const pvInp=$('#pulsevizInput');
  if(pvInp)pvInp.onchange=async()=>{const f=pvInp.files&&pvInp.files[0];pvInp.value='';if(!f)return;try{await loadPulsevizFile(f);}catch(e){toast('Could not open that file — is it a .pulseviz project?',{error:true});}};
  async function shareProject(){
    const data={title:S.doc.name+' · PulseViz studio by gurkanerol',text:'Made with PulseViz studio by gurkanerol',url:location.href};
    if(navigator.share){try{await navigator.share(data);}catch(e){}}
    else{try{await navigator.clipboard.writeText(location.href);toast('Link copied — share the studio page');}catch(e){toast('Copy the page address to share this studio page.');}}
  }
  $('#exportOpenBtn').onclick=openExport;
  $('#panelClose').onclick=()=>{S.panel=null;renderRail();renderPanel();};
  $('#panelAddBtn').onclick=e=>{e.stopPropagation();openAddMenu(e.currentTarget);};
  $('#projectName').addEventListener('input',e=>{S.doc.name=e.target.value;});
  $('#projectName').addEventListener('change',()=>{changed('Project renamed');});
  $('#playBtn').onclick=togglePlay;
  // transport timecode: -5s/+5s steps, manual entry, format choice
  $('#tcBack5').onclick=()=>seek(S.time-5);
  $('#tcFwd5').onclick=()=>seek(S.time+5);
  const tcInp=$('#timeLabel');
  if(tcInp){
    tcInp.addEventListener('focus',()=>{tcInp.select();});
    tcInp.addEventListener('keydown',e=>{
      if(e.key==='Enter'){const v=parseTC(tcInp.value);if(v!=null)seek(v);tcInp.blur();updateTimeLabel();}
      else if(e.key==='Escape'){tcInp.blur();updateTimeLabel();}
      e.stopPropagation();
    });
    tcInp.addEventListener('blur',()=>updateTimeLabel()); // reset display to the playhead
  }
  const tcFmt=$('#tcFormat');
  if(tcFmt){
    tcFmt.value=S.tcFormat||'cs';
    tcFmt.onchange=()=>{S.tcFormat=tcFmt.value;try{localStorage.setItem('pulseviz-tc-format',S.tcFormat);}catch(e){}updateTimeLabel();};
  }
  // Paint the filled part of every range bar (blue fill up to the thumb,
  // grey track after it). WebKit reads the --p custom property; Firefox
  // paints via ::-moz-range-progress. Repainted on any DOM change + input.
  function paintRange(inp){
    if(parseFloat(inp.step)>1){inp.step=1;const w0=inp.closest&&(inp.closest('.bar-row')||inp.closest('.fx-param,.range-row'));const n0=w0&&w0.querySelector('.num-out');if(n0&&parseFloat(n0.step)>1)n0.step=1;}
    const min=parseFloat(inp.min||0), max=parseFloat(inp.max||1), v=parseFloat(inp.value);
    const p=isNaN(v)?0:(max>min?clamp((v-min)/(max-min)*100,0,100):0);
    const pv=p.toFixed(2)+'%';
    inp.style.setProperty('--p',pv);
    const bar=inp.closest&&inp.closest('.slider-bar,.fx-param'); // the bar container itself carries the fill
    if(bar)bar.style.setProperty('--p',pv);
  }
  function paintAllRanges(){document.querySelectorAll('input[type="range"]').forEach(paintRange);}
  document.addEventListener('input',e=>{if(e.target&&e.target.type==='range')paintRange(e.target);},true);
  // numeric boxes: focused value comes pre-selected (yellow border via CSS)
  document.addEventListener('focusin',e=>{if(e.target&&e.target.classList&&e.target.classList.contains('num-out'))setTimeout(()=>{try{e.target.select();}catch(_){}},0);});
  new MutationObserver(()=>paintAllRanges()).observe(document.body,{childList:true,subtree:true});
  paintAllRanges();
  // Fine adjustment: mouse wheel over any slider steps it (Shift = finer);
  // the numeric box next to a slider is editable and drives the same range.
  let wheelCommitT=null;
  document.addEventListener('wheel',e=>{
    let inp=e.target&&e.target.closest&&e.target.closest('input[type="range"]');
    if(!inp&&e.target&&e.target.classList&&e.target.classList.contains('num-out')){
      const wrap=e.target.closest('.bar-row,.fx-param,.range-row');
      inp=wrap&&wrap.querySelector('input[type="range"]');
    }
    if(!inp||inp.disabled)return;
    if(parseFloat(inp.step)>1)inp.step=1; // 1-by-1 sensitivity — never 5-by-5 step snaps
    if(e.target.classList&&e.target.classList.contains('num-out')&&parseFloat(e.target.step)>1)e.target.step=1;
    e.preventDefault();
    const step=parseFloat(inp.step)||1, min=parseFloat(inp.min), max=parseFloat(inp.max);
    const dir=e.deltaY<0?1:-1;
    // Wheel moves by 1 unit at a time (not by the slider's own step, e.g. Attack
    // goes 40 -> 41 -> 42 ms, not 40 -> 45); fractional sliders keep their step
    // (Shift = quarter-step fine adjustment there).
    const wheelStep=step>=1?1:step;
    const fine=e.shiftKey&&step<1?0.25:1;
    let v=parseFloat(inp.value)+dir*wheelStep*fine;
    if(!isNaN(min))v=Math.max(min,v); if(!isNaN(max))v=Math.min(max,v);
    if(step>0&&step<1&&!isNaN(min))v=min+Math.round((v-min)/step)*step;
    inp.value=String(v);
    inp.dispatchEvent(new Event('input',{bubbles:true}));
    clearTimeout(wheelCommitT); wheelCommitT=setTimeout(()=>inp.dispatchEvent(new Event('change',{bubbles:true})),350);
  },{passive:false,capture:true});
  document.addEventListener('change',e=>{
    const t=e.target;
    if(!t.classList||!t.classList.contains('num-out'))return;
    const wrap=t.closest('.bar-row,.range-row,.fx-param,label');
    const range=wrap&&wrap.querySelector('input[type="range"]');
    if(range&&t.value!==''&&!isNaN(parseFloat(t.value))){
      range.value=t.value;
      range.dispatchEvent(new Event('input',{bubbles:true}));
      range.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  $('#toStartBtn').onclick=()=>seek(0);
  $('#zoomRange').addEventListener('input',e=>{S.zoom=+e.target.value;renderTimeline();});
  $('#zoomInBtn').onclick=()=>{S.zoom=clamp(Math.round(S.zoom*1.3),4,240);$('#zoomRange').value=S.zoom;renderTimeline();};
  $('#zoomOutBtn').onclick=()=>{S.zoom=clamp(Math.round(S.zoom/1.3),4,240);$('#zoomRange').value=S.zoom;renderTimeline();};
  $('#chooseSongBtn').onclick=()=>$('#audioInput').click();
  const addVidBtn=$('#addVideoBtn'); if(addVidBtn)addVidBtn.onclick=()=>{S.pendingVideoAt=null;S.pendingVideoReplace=null;$('#videoInput').click();};
  $('#demoSongBtn').onclick=loadDemoSong;
  wireDropzone($('#dropCard'),files=>handleAudioFiles(files));
  wireDropzone($('#previewWrap'),(files,dropEvent)=>{
    const imgs=files.filter(f=>f.type.startsWith('image'));
    const vids=files.filter(f=>f.type.startsWith('video'));
    const pickAt=()=>{let atFrac=null;if(dropEvent){const r=previewCanvas.getBoundingClientRect();atFrac={x:clamp((dropEvent.clientX-r.left)/r.width,.05,.95),y:clamp((dropEvent.clientY-r.top)/r.height,.05,.95)};}return atFrac;};
    if(vids.length&&!files.some(f=>f.type.startsWith('audio'))){handleVideoFiles(vids,pickAt());return;}
    if(imgs.length&&!files.some(f=>f.type.startsWith('audio'))){
      // add the picture as a layer at the drop point, sized by its own aspect
      handleImageFiles(imgs,pickAt());return;
    }
    handleAudioFiles(files);
  });
  bindCanvasManipulation();
  bindPanelSplitters();
  const tlSc0=$('#tlScroll'), tlHd0=$('#tlHeads');
  if(tlSc0&&tlHd0)tlSc0.addEventListener('scroll',()=>{tlHd0.scrollTop=tlSc0.scrollTop;});
  // clicking the stage area outside the canvas itself releases the selection
  $('#previewWrap').addEventListener('pointerdown',e=>{
    if(e.target===previewCanvas)return;
    if(e.target.closest&&e.target.closest('#dropCard'))return;
    S.selectedAudioId=null; S.selectedTrId=null;
    selectClip(null);
  });
  // timeline toolbar
  $('#splitBtn').onclick=()=>{flashBtn($('#splitBtn'));splitSelected();};
  $('#trimStartBtn').onclick=()=>{flashBtn($('#trimStartBtn'));trimStartToPlayhead();};
  $('#trimEndBtn').onclick=()=>{flashBtn($('#trimEndBtn'));trimEndToPlayhead();};
  $('#bladeBtn').onclick=()=>toggleBlade();
  $('#speedBtn').onclick=e=>{flashBtn(e.currentTarget);if($('#speedMenu'))closeSpeedMenu();else openSpeedMenu(e.currentTarget);};
  $('#fitTlBtn').onclick=()=>{flashBtn($('#fitTlBtn'));fitZoomToContent();toast('Timeline zoomed to fit the whole project');};
  $('#cutClipBtn').onclick=()=>copySelection(true);
  $('#copyClipBtn').onclick=()=>copySelection(false);
  $('#pasteClipBtn').onclick=()=>{if(!(_fxClipboard&&pasteFxClipboard()))pasteClip();};
  $('#tlSnapBtn').onclick=()=>{S.snap=!S.snap;updateSnapLoopBtns();$('#snapBtn').classList.toggle('active-amber',S.snap);toast(S.snap?'Snap on — clips stick edge-to-edge when brought close':'Snap off');};
  $('#tlLoopBtn').onclick=()=>{S.loop=!S.loop;updateSnapLoopBtns();toast(S.loop?'Loop on':'Loop off');};
  $('#dupClipBtn').onclick=duplicateSelected;
  $('#delClipBtn').onclick=deleteSelected;
  $('#tlUndoBtn').onclick=undo;
  $('#tlRedoBtn').onclick=redo;
  const cvZR=$('#cvZoomRange');
  const applyCvZoom=v=>{
    S.canvasZoom=clamp(v,.25,3);
    if(cvZR)cvZR.value=S.canvasZoom;
    fitPreview(); drawPreview();
  };
  try{const cz0=parseFloat(localStorage.getItem('pulseviz-canvas-zoom'));if(cz0>=.25&&cz0<=3){S.canvasZoom=cz0;if(cvZR)cvZR.value=cz0;}}catch(e){}
  if(cvZR)cvZR.addEventListener('input',()=>applyCvZoom(parseFloat(cvZR.value)));
  if(cvZR)cvZR.addEventListener('change',()=>{try{localStorage.setItem('pulseviz-canvas-zoom',String(S.canvasZoom));}catch(e){}});
  $('#cvZoomIn').onclick=()=>applyCvZoom((S.canvasZoom||1)*1.25);
  $('#cvZoomOut').onclick=()=>applyCvZoom((S.canvasZoom||1)/1.25);
  document.querySelectorAll('[data-cvaspect]').forEach(b=>b.onclick=()=>setAspect(b.dataset.cvaspect));
  syncCvAspectBtns();
  // ruler + tracks seek/scrub
  const scrub=e=>{
    const rect=$('#tlContent').getBoundingClientRect();
    const x=e.clientX-rect.left; seek(clamp(x/S.zoom,0,projectDuration()));
  };
  $('#tlRuler').addEventListener('pointerdown',e=>{
    scrub(e);
    const move=ev=>scrub(ev); const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);};
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);
  });
  $('#tlTracks').addEventListener('pointerdown',e=>{
    if(e.target.closest('.clip'))return;
    const trackEl=e.target.closest('.tl-track'); if(!trackEl)return;
    scrub(e);
  });
  bindBladeTool();
  // Transform drag-and-drop: drop a transition card from the Transform panel
  // onto a cut (join between two clips) in the timeline
  const tlBodyEl=$('#tlBody');
  if(tlBodyEl){
    tlBodyEl.addEventListener('dragover',e=>{
      if(!S._dragTrType)return;
      e.preventDefault(); e.dataTransfer.dropEffect='copy';
      const rect=$('#tlContent').getBoundingClientRect();
      const t=(e.clientX-rect.left)/S.zoom;
      const cut=findCutNear(t);
      moveDropLine(cut?cut.B:t);
    });
    tlBodyEl.addEventListener('dragleave',e=>{if(!tlBodyEl.contains(e.relatedTarget))hideDropLine();});
    tlBodyEl.addEventListener('drop',e=>{
      e.preventDefault();
      const type=S._dragTrType||((e.dataTransfer.getData('text/plain')||'').replace('pulseviz-transition:','')||null);
      S._dragTrType=null; clearCutMarkers(); hideDropLine();
      if(!type)return;
      const rect=$('#tlContent').getBoundingClientRect();
      applyTransitionAtTime(type,(e.clientX-rect.left)/S.zoom);
    });
  }
  // file inputs
  $('#audioInput').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';if(fs.length)handleAudioFiles(fs);});
  $('#imageInput').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';e.target.accept='image/*';if(fs.length)handleImageFiles(fs);});
  $('#videoInput').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';if(fs.length)handleVideoFiles(fs,S.pendingVideoAt||null,S.pendingVideoReplace||null);S.pendingVideoAt=null;S.pendingVideoReplace=null;});
  $('#lrcInput').addEventListener('change',async e=>{
    const f=e.target.files[0]; e.target.value=''; if(!f)return;
    const text=await f.text();
    if(S.panel!=='lyrics'){S.panel='lyrics';renderRail();}
    renderPanel();
    const ta=$('#lyricsText'); if(ta)ta.value=text;
    applyLyricsFromPanel();
  });
  // export modal
  document.querySelectorAll('[data-close-export]').forEach(b=>b.addEventListener('click',closeExport));
  document.querySelectorAll('#expAspect button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#expAspect button').forEach(x=>x.classList.toggle('active',x===b));});
  document.querySelectorAll('#expRangeMode button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#expRangeMode button').forEach(x=>x.classList.toggle('active',x===b));updateExportRangeHint();});
  $('#renderBtn').onclick=startExport;
  const efb=$('#expFastBtn'); if(efb){efb.classList.toggle('on',S.expFast!==false);efb.onclick=()=>{S.expFast=!S.expFast;efb.classList.toggle('on',!!S.expFast);efb.setAttribute('aria-checked',String(!!S.expFast));}};
  $('#cancelExportBtn').onclick=()=>stopExport(false);
  $('#downloadVideoBtn').addEventListener('click',()=>toast('Downloading your video'));
  $('#shareVideoBtn').onclick=async()=>{
    const blob=await (await fetch($('#downloadVideoBtn').href)).blob();
    const file=new File([blob],'pulseviz.'+(S.exporting?S.exporting.ext:'mp4'),{type:blob.type});
    if(navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:S.doc.name});return;}catch(e){}}
    toast('Sharing did not work. Use Download instead.');
  };
  document.querySelectorAll('[data-close-projects]').forEach(b=>b.addEventListener('click',closeProjects));
  $('#newProjectBtn').onclick=()=>{closeProjects();newProject(false);};
  $('#deleteProjectBtn').onclick=async()=>{await deleteProject(S.doc.id);closeProjects();};
  $('#exportBackdrop').addEventListener('click',e=>{if(e.target.id==='exportBackdrop')closeExport();});
  $('#projectsBackdrop').addEventListener('click',e=>{if(e.target.id==='projectsBackdrop')closeProjects();});
  // keyboard
  window.addEventListener('keydown',e=>{
    const tag=(e.target.tagName||'').toLowerCase();
    const typing=tag==='input'||tag==='textarea'||tag==='select'||e.target.isContentEditable;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();savePulsevizFile();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();duplicateSelected();return;}
    if((e.ctrlKey||e.metaKey)&&!typing){
      const kk=e.key.toLowerCase();
      if(kk==='x'){e.preventDefault();copySelection(true);return;}
      if(kk==='c'){e.preventDefault();copySelection(false);return;}
      if(kk==='v'){e.preventDefault();if(!(_fxClipboard&&pasteFxClipboard()))pasteClip();return;}
    }
    if(e.key==='Escape'){if(S.blade){toggleBlade(false);return;}if(!$('#exportBackdrop').hidden){closeExport();return;}if(!$('#projectsBackdrop').hidden){closeProjects();return;}if(typing){e.target.blur();}else{S.selectedAudioId=null;S.selectedTrId=null;selectClip(null);}return;}
    if(typing)return;
    if(e.code==='Space'){e.preventDefault();togglePlay();}
    else if(e.key==='Delete'||e.key==='Backspace'){if(selClip()||selAudioClip()||selTransition()||S.fxSel){e.preventDefault();deleteSelected();}}
    else if(e.key==='ArrowLeft'){e.preventDefault();seek(S.time-(e.shiftKey?1:1/30));}
    else if(e.key==='ArrowRight'){e.preventDefault();seek(S.time+(e.shiftKey?1:1/30));}
    else if(e.key==='Home'){seek(0);}
    else if(e.key.toLowerCase()==='q'){trimStartToPlayhead();}
    else if(e.key.toLowerCase()==='w'){trimEndToPlayhead();}
    else if(e.key.toLowerCase()==='b'){toggleBlade();}
    else if(e.key.toLowerCase()==='s'){splitSelected();}
    else if(e.key.toLowerCase()==='i'){S.range.in=S.time;if(S.range.out!=null&&S.range.out<=S.range.in)S.range.out=null;updateRangeEl();toast('Start at the playhead — '+fmtTime(S.time));scheduleSave();}
    else if(e.key.toLowerCase()==='o'){S.range.out=S.time;if(S.range.in!=null&&S.range.out<=S.range.in)S.range.in=null;updateRangeEl();toast('End at the playhead — '+fmtTime(S.time));scheduleSave();}
  });
  window.addEventListener('resize',()=>{fitPreview();renderTimeline();});
}
/* Frame for a newly imported picture: sized from the image's own pixel aspect
   ratio (not a fixed square), centred on the canvas or on a drop point.
   The frame is in canvas fractions, so width/height fractions are converted
   through the canvas aspect: pixelAspect = (fw/fh) * canvasAspect. */
function frameForImage(imgW,imgH,atFrac){
  // The picture's own dimensions do not dictate the frame. Panel import fills
  // the whole canvas (fit: cover); a drop on the canvas lands large, centred
  // on the drop point. Either way the user then drags/resizes the transform
  // freely — parts outside the canvas are cropped by the canvas edge.
  if(!atFrac)return {x:0,y:0,w:1,h:1};
  const [aw,ah]=aspectWH(S.doc.aspect); const canvasAspect=aw/ah;
  const imgAspect=(imgW&&imgH)?imgW/imgH:1;
  let fh=1.2, fw=fh*imgAspect/canvasAspect;
  if(fw>1.8){fw=1.8;fh=fw*canvasAspect/imgAspect;}
  const cx=clamp(atFrac.x,.05,.95), cy=clamp(atFrac.y,.05,.95);
  return {x:cx-fw/2,y:cy-fh/2,w:fw,h:fh};
}
/* Video layers: muted <video> elements drawn into the frame, synced to the
   playhead (loops inside its clip). The video's own audio is not played —
   add the song separately as a music track when you need its sound. */
function syncVideos(){
  for(const [id,v] of videos){
    const el=v.el;
    const clip=S.doc.clips.find(c=>c.type==='video'&&c.params&&c.params.videoId===id);
    if(!clip){if(!el.paused)el.pause();continue;}
    const active=S.time>=clip.start&&S.time<clip.start+clip.duration;
    if(!active){if(!el.paused)el.pause();continue;}
    const dur=el.duration&&isFinite(el.duration)?el.duration:clip.duration;
    const sp=clip.speed||1;
    if(Math.abs((el.playbackRate||1)-sp)>.01){try{el.playbackRate=sp;}catch(e){}}
    if(dur>0){
      const target=(((S.time-clip.start)*sp)%dur+dur)%dur;
      if(Math.abs(el.currentTime-target)>0.35){try{el.currentTime=target;}catch(e){}}
    }
    if(S.playing&&el.paused)el.play().catch(()=>{});
    if(!S.playing&&!el.paused)el.pause();
  }
}
async function handleVideoFiles(files,atFrac,replaceClipId){
  for(const f of files){
    if(!f.type.startsWith('video'))continue;
    const url=URL.createObjectURL(f);
    const el=document.createElement('video');
    el.muted=true; el.loop=true; el.playsInline=true; el.preload='auto'; el.src=url;
    const id=uid();
    videos.set(id,{el,url,blob:f,name:f.name});
    await new Promise(res=>{let done=false;const fin=()=>{if(!done){done=true;res();}};el.onloadedmetadata=fin;el.onerror=fin;setTimeout(fin,3000);});
    if(replaceClipId){
      const c=S.doc.clips.find(x=>x.id===replaceClipId);
      if(c){c.params.videoId=id;changed('Video replaced');}
      continue;
    }
    const sd=songDuration();
    const vdur=el.duration&&isFinite(el.duration)?el.duration:12;
    const clipDur=sd?Math.max(sd,vdur):vdur;
    const c=makeClip('element','video',{start:0,duration:clipDur,frame:frameForImage(el.videoWidth,el.videoHeight,atFrac),name:(f.name||'Video').replace(/\.[^.]+$/,''),params:{fit:'cover',corner:.03,opacity:1,videoId:id}});
    S.doc.clips.push(c); S.selectedId=c.id;
    changed('Video added');
  }
  drawPreview();
}
async function handleImageFiles(files,atFrac){
  for(const f of files){
    const dataUrl=await new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.readAsDataURL(f);});
    let id; try{id=await addImageData(dataUrl,f.name);}catch(e){toast('This file is not an image the browser can read.',{error:true});continue;}
    const img=images.get(id).img;
    const pend=S.pendingImage; S.pendingImage=null;
    if(pend&&pend.mode==='replace'){
      // keep the layer's existing transform: the new picture fills that frame
      const c=S.doc.clips.find(x=>x.id===pend.clipId); if(c){c.params.imageId=id;c.params.needsImage=false;changed('Picture replaced');}
    } else if(pend&&pend.mode==='orb-image'){
      const c=S.doc.clips.find(x=>x.id===pend.clipId);
      if(c){c.params.imageId=id;c.params.needsImage=false;delete c.params.noImage;changed('Cover art added to orb');}
    } else if((pend&&pend.mode==='add-element')||atFrac){
      const dur=songDuration()||12;
      const c=makeClip('element','image',{start:0,duration:dur,frame:frameForImage(img.naturalWidth,img.naturalHeight,atFrac),name:(pend&&pend.name)||'Cover art',params:{fit:(pend&&pend.fit)||'cover',corner:.03,opacity:1,imageId:id,needsImage:false}});
      S.doc.clips.push(c);S.selectedId=c.id;changed(((pend&&pend.name)||'Cover art')+' added');
    } else {
      toast('Image added to your cover art — templates marked COVER will use it.');
    }
  }
  drawPreview();
}
function resizeObserverSetup(){
  const ro=new ResizeObserver(()=>fitPreview());
  ro.observe($('#previewWrap'));
}
async function boot(){
  initStaticIcons(); bindStatic(); renderRail(); renderPanel(); renderInspector();
  pushHistory();
  fitZoomToContent(); fitPreview();
  resizeObserverSetup();
  requestAnimationFrame(tick);
  // restore last project if any
  try{
    const lastId=await idbGet('meta','lastProjectId');
    if(lastId){
      const rec=await idbGet('projects',lastId);
      if(rec&&rec.doc){await loadProjectById(lastId);toast('Restored your last project — “'+S.doc.name+'”');}
    }
  }catch(e){console.warn('[pulseviz] restore failed',e);}
  // on open: offer the saved projects to choose from (when any exist)
  try{
    const projs=await listProjects().catch(()=>[]);
    showStartupChooser(projs);
  }catch(e){}
  renderPanel(); renderTimeline(); updatePlayBtn();
}
/* Small read-only debug handle (used by automated verification; harmless in production). */
window.PulseVizStudio={debug:()=>{
  const mt=masterTrack(); if(!mt||!mt.analysis)return null;
  const an=mt.analysis;
  const agg=a=>{let s=0,mx=0;for(const v of a){s+=v;if(v>mx)mx=v;}return {mean:+(s/a.length).toFixed(3),max:+mx.toFixed(3)};};
  let binSum=0,binCount=0; for(let i=0;i<an.bins.length;i+=7){binSum+=an.bins[i];binCount++;}
  let hi={v:-1,t:0},lo={v:9,t:0};
  for(let i=0;i<an.n;i++){const v=an.bass[i]; if(v>hi.v)hi={v,t:+(i*an.hop).toFixed(2)}; if(v<lo.v&&i*an.hop>1)lo={v,t:+(i*an.hop).toFixed(2)};}
  return {stats:an.stats,bass:agg(an.bass),mid:agg(an.mid),high:agg(an.high),loud:agg(an.loud),hit:agg(an.hit),binsMean:+(binSum/binCount).toFixed(3),loudestBassT:hi.t,quietestBassT:lo.t,time:+S.time.toFixed(2),playing:S.playing};
}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
