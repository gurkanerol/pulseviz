/* PulseViz studio by gurkanerol — visualizer / overlay / effect renderers + template registry.
   All drawing happens in a design space of W x H pixels (any resolution: preview or export).
   An analysis "frame" is {bass,mid,high,loud,hit,kick,bins[48],scope,peaks,progress}
   values in 0..1, produced by the audio engine (or fakeFrame for thumbs / no audio). */
(function (global) {
'use strict';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const lerp=(a,b,t)=>a+(b-a)*t;
function hexRgb(hex){hex=(hex||'#ffffff').replace('#','');if(hex.length===3)hex=hex.split('').map(c=>c+c).join('');const n=parseInt(hex,16);return [(n>>16)&255,(n>>8)&255,n&255];}
function rgba(hex,a){const c=hexRgb(hex);return `rgba(${c[0]},${c[1]},${c[2]},${a})`;}
function mixHex(h1,h2,t){const a=hexRgb(h1),b=hexRgb(h2);return `rgb(${a.map((v,i)=>Math.round(lerp(v,b[i],t))).join(',')})`;}
function seededRand(seed){let s=seed>>>0||1;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
function binsAt(frame,count,range){
  const bins=frame.bins||[]; const out=new Float32Array(count);
  let lo=0,hi=bins.length;
  if(range==='low'){hi=Math.max(4,Math.round(bins.length*.3));}
  else if(range==='mids'){lo=Math.round(bins.length*.25);hi=Math.round(bins.length*.7);}
  else if(range==='highs'){lo=Math.round(bins.length*.65);}
  else if(range==='bass'){hi=Math.max(4,Math.round(bins.length*.22));}
  const span=Math.max(1,hi-lo);
  for(let i=0;i<count;i++){
    const pos=lo+(i/(count-1||1))*span; const i0=Math.floor(pos),i1=Math.min(bins.length-1,i0+1),f=pos-i0;
    const v=lerp(bins[i0]||0,bins[i1]||0,f);
    out[i]=clamp(Math.pow(Math.max(0,v),.85)*1.08,0,1.15); // gentle expansion so mid-level passages still move visibly
  }
  return out;
}
function validColor(c){return typeof c==='string'&&/^#?[0-9a-fA-F]{6}$/.test(c)&&isFinite(parseInt(c.replace('#',''),16));}
function makeGrad(ctx,x0,y0,x1,y1,colors){
  const g=ctx.createLinearGradient(x0,y0,x1,y1); const cs=(colors&&colors.length?colors:['#22d3ee','#a855f7']).map(c=>validColor(c)?c:'#888888');
  cs.forEach((c,i)=>g.addColorStop(cs.length===1?0:i/(cs.length-1),c)); return g;
}
/* effective frame after a clip's audio-react modulation */
function applyReact(frame,react){
  if(!frame) return frame;
  const amt=react&&react.amount!=null?react.amount:1;
  if(amt===1) return frame;
  const blend=v=>clamp(.22+(v-.22)*amt,0,1.4);
  const bins=frame.bins?Array.from(frame.bins,b=>blend(b)):frame.bins;
  return {...frame,bass:blend(frame.bass),mid:blend(frame.mid),high:blend(frame.high),loud:blend(frame.loud),hit:clamp(frame.hit*amt,0,1.4),kick:clamp(frame.kick*amt,0,1.4),bins};
}
function fakeFrame(t,bpm){
  bpm=bpm||124; const beat=(t*bpm/60)%1; const kick=Math.exp(-beat*7);
  const bins=new Float32Array(48);
  for(let i=0;i<48;i++){const f=i/48; bins[i]=clamp(.28+.5*Math.abs(Math.sin(t*1.7+i*.55))*(1-f*.55)+kick*.35*(1-f*2.4)+.12*Math.sin(t*3.1+i*1.3),0,1);}
  const bass=lerp(bins[0],bins[5],.5)+kick*.25;
  const peaks=new Float32Array(240); for(let i=0;i<240;i++)peaks[i]=.25+.55*Math.abs(Math.sin(i*.09+t))*(.5+.5*Math.abs(Math.sin(i*.013)));
  const bpmV=bpm||124, beatNum=Math.floor(t*bpmV/60), ph=((t*bpmV/60)%1+1)%1;
  const snare=(beatNum%4===1||beatNum%4===3)?Math.exp(-ph*7):0;
  const hat=Math.exp(-(((ph+.5)%1))*11)*.85;
  const beatPulse=Math.exp(-ph*6)*(beatNum%4===0?1:.72);
  return {bass:clamp(bass,0,1.2),mid:clamp(.4+.25*Math.sin(t*.9),0,1),high:clamp(.35+.3*Math.sin(t*2.3+1),0,1),loud:clamp(.5+.25*Math.sin(t*1.3)+kick*.2,0,1.2),hit:kick,kick,snare,hat,beat:beatPulse,bpm:bpmV,bins,scope:fakeScope(t),peaks,progress:0};
}
function fakeScope(t){const a=new Float32Array(256);for(let i=0;i<256;i++)a[i]=Math.sin(i*.11+t*7)*.6*Math.sin(i*.013+t*2)+Math.sin(i*.031-t*4)*.25;return a;}

/* ---------------- parameter definitions ---------------- */
const P={
  count:(min,max,d)=>({k:'count',label:'Bar count',type:'range',min,max,step:1,def:d}),
  colors:{k:'colors',label:'Colours',type:'colors'},
  glow:{k:'glow',label:'Glow',type:'range',min:0,max:2,step:.05,def:.7},
  glowSize:{k:'glowSize',label:'Glow size',type:'range',min:0,max:80,step:1,def:16},
  react:{k:'reactivity',label:'Reactivity',type:'range',min:0,max:2.5,step:.05,def:1,hint:'How far the visual moves for the same loudness'},
  range:{k:'range',label:'Fr kHz',type:'select',def:'all',options:[['all','All frequencies'],['low','Low (30-500 Hz)'],['bass','Bass'],['mids','Mids'],['highs','Highs']]},
  radius:{k:'radius',label:'Ring radius',type:'range',min:.08,max:.6,step:.01,def:.3},
  size:{k:'size',label:'Size',type:'range',min:.05,max:1.4,step:.01,def:.5},
  speed:{k:'speed',label:'Speed',type:'range',min:0,max:3,step:.05,def:1},
  amp:{k:'amplitude',label:'Amplitude',type:'range',min:.05,max:1.5,step:.01,def:.75},
  thick:{k:'thickness',label:'Thickness',type:'range',min:.2,max:4,step:.05,def:1},
  opacity:{k:'opacity',label:'Opacity',type:'range',min:0,max:1,step:.01,def:1},
};
function paramsOf(list){const o={};for(const p of list){if(p.k==='colors')o.colors=['#22d3ee','#a855f7','#f472b6'];else o[p.k]=p.def;}return o;}

/* ---------------- visualizer renderers ----------------
   draw(ctx, box, p, frame, t, api)  box={x,y,w,h,cx,cy}  api={image:clip->drawable|null} */
function drawBars(ctx,b,p,f,t){
  // Bars span the FULL box width edge-to-edge, like the Song waveform visualizer.
  // Mirror length > 0: bars sit on a baseline raised by the mirror amount,
  // with a fading reflection below it (0 = mirror off, no toggle needed).
  const n=Math.round(p.count), vals=binsAt(f,n,p.range);
  const mLen=p.mirrorLen!=null?clamp(p.mirrorLen,0,1):(p.mirror?1:0);
  const base=b.y+b.h*(1-.38*mLen), step=b.w/n, bw=Math.min(step*.96,Math.max(1.2,step*.8*(p.thickness||1))); // bars flush with the box bottom (or the mirror baseline)
  const grad=makeGrad(ctx,0,base,0,b.y,p.colors); ctx.save(); ctx.shadowColor=p.colors[0]; ctx.shadowBlur=18*p.glow;
  ctx.fillStyle=grad;
  const x0=b.x, bars=[], hFac=.86-.31*mLen;
  for(let i=0;i<n;i++){const v=clamp(vals[i]*p.reactivity,0,1.3); const h=Math.max(2,v*b.h*hFac*p.amplitude); const x=x0+i*step+(step-bw)/2;
    bars.push({x,h});
    ctx.beginPath(); ctx.roundRect(x,base-h,bw,h,[Math.min(6,bw/2),Math.min(6,bw/2),0,0]); ctx.fill();}
  if(mLen>0){
    const rg=ctx.createLinearGradient(0,base,0,b.y+b.h);
    rg.addColorStop(0,rgba(p.colors[0],.4*mLen)); rg.addColorStop(1,rgba(p.colors[0],0));
    ctx.fillStyle=rg; ctx.shadowBlur=0;
    for(const bar of bars){const rh=Math.min(bar.h*.65,b.h*.36*mLen); ctx.fillRect(bar.x,base,bw,rh);}
  }
  ctx.restore();
}
function drawMirrorBars(ctx,b,p,f,t){
  // Mirror bars span the FULL box width edge-to-edge, like the Song waveform
  const n=Math.round(p.count), vals=binsAt(f,n,p.range), mid=b.cy, step=b.w/n, bw=Math.min(step*.96,Math.max(1.2,step*.8*(p.thickness||1))), x0=b.x;
  const grad=makeGrad(ctx,b.x,b.y,b.x+b.w,b.y,p.colors); ctx.save(); ctx.shadowColor=p.colors[1]||p.colors[0]; ctx.shadowBlur=16*p.glow; ctx.fillStyle=grad;
  for(let i=0;i<n;i++){const v=clamp(vals[i]*p.reactivity,0,1.3), h=v*b.h*.44*p.amplitude, x=x0+i*step+(step-bw)/2;
    ctx.fillRect(x,mid-h,bw,h); ctx.fillRect(x,mid,bw,h);}
  ctx.restore();
}
function drawDots(ctx,b,p,f,t){
  // Dotted bars span the FULL box width edge-to-edge, like the Song waveform
  const n=Math.round(p.count), vals=binsAt(f,n,p.range), base=b.y+b.h, cw=b.w/n, x0=b.x; // dot columns flush with the box bottom
  const gap=p.gap!=null?p.gap:4;
  const r=Math.max(1.2,cw*.16*p.size*2-gap*.5), grad=makeGrad(ctx,x0,base,x0+b.w,b.y,p.colors);
  ctx.save(); ctx.shadowColor=p.colors[0]; ctx.shadowBlur=10*p.glow; ctx.fillStyle=grad;
  for(let i=0;i<n;i++){const v=clamp(vals[i]*p.reactivity,0,1.3), dots=Math.max(1,Math.round(v*14*p.amplitude)), x=x0+i*cw+cw/2;
    for(let d=0;d<dots;d++){ctx.beginPath();ctx.arc(x,base-d*(r*2.5+gap)-r,r,0,7);ctx.fill();}}
  ctx.restore();
}
function drawLine(ctx,b,p,f,t){
  const n=clamp(Math.round(b.w/Math.max(2,p.gap||6)),8,400), grad=makeGrad(ctx,b.x,0,b.x+b.w,0,p.colors);
  ctx.save(); ctx.lineJoin='round'; ctx.lineCap='round';
  const path=()=>{ctx.beginPath();for(let i=0;i<=n;i++){const x=b.x+(i/n)*b.w; const ph=(i/n)*(p.frequency||1)*6+t*(p.speed||1)*2; const v=binsAt(f,48,p.range); const vi=v[Math.floor((i/n)*47)]||.3;
    const y=b.cy+Math.sin(ph)*b.h*.3*p.amplitude*vi*(0.4+f.bass*.8*(p.reactivity||1))+Math.sin(ph*2.7+1.3)*b.h*.06*(0.3+f.high); i?ctx.lineTo(x,y):ctx.moveTo(x,y);}};
  if(p.fill){path();ctx.lineTo(b.x+b.w,b.y+b.h);ctx.lineTo(b.x,b.y+b.h);ctx.closePath();const g2=makeGrad(ctx,0,b.cy,0,b.y+b.h,p.colors);ctx.globalAlpha=.32;ctx.fillStyle=g2;ctx.fill();ctx.globalAlpha=1;}
  ctx.shadowColor=p.colors[0]; ctx.shadowBlur=16*p.glow; ctx.strokeStyle=grad; ctx.lineWidth=2.6*p.thickness; path(); ctx.stroke();
  if(p.echo){ctx.globalAlpha=.35;ctx.lineWidth=1.6*p.thickness;ctx.save();ctx.translate(0,10*p.echo);path();ctx.stroke();ctx.restore();ctx.globalAlpha=1;}
  ctx.restore();
}
function circleCenter(b,p){return {cx:b.cx,cy:b.cy,r:Math.min(b.w,b.h)*(p.radius||.3)};}
function drawCircleBars(ctx,b,p,f,t){
  const {cx,cy,r}=circleCenter(b,p), n=Math.round(p.count), vals=binsAt(f,n,p.range), arc=(p.arc*Math.PI/180), start=-Math.PI/2-arc/2+(p.arc<360?0:0);
  const grad=makeGrad(ctx,cx-r,cy-r,cx+r,cy+r,p.colors);
  ctx.save(); ctx.strokeStyle=grad; ctx.shadowColor=p.colors[0]; ctx.shadowBlur=14*p.glow; ctx.lineCap='round';
  for(let i=0;i<n;i++){const a=start+arc*(n===1?0:i/(n-1)); const v=clamp(vals[i]*p.reactivity,0,1.4); const len=(4+v*b.h*.26*p.amplitude);
    ctx.lineWidth=Math.max(1.5,(arc*r/Math.max(1,n))*(p.thickness*.62)); ctx.globalAlpha=.25+.75*v;
    ctx.beginPath(); ctx.moveTo(cx+Math.cos(a)*(r),cy+Math.sin(a)*(r)); ctx.lineTo(cx+Math.cos(a)*(r+len),cy+Math.sin(a)*(r+len)); ctx.stroke();}
  ctx.restore();
}
function drawCircleLine(ctx,b,p,f,t){
  const {cx,cy,r}=circleCenter(b,p), n=160, vals=binsAt(f,48,p.range);
  const grad=makeGrad(ctx,cx-r*1.4,cy,cx+r*1.4,cy,p.colors);
  ctx.save(); ctx.strokeStyle=grad; ctx.shadowColor=p.colors[0]; ctx.shadowBlur=18*p.glow; ctx.lineWidth=2.4*p.thickness; ctx.lineJoin='round';
  ctx.beginPath();
  for(let i=0;i<=n;i++){const a=(i/n)*Math.PI*2 - Math.PI/2; const vi=vals[Math.floor((i/n)*47)]||.3; const rr=r+(vi-.25)*b.h*.3*p.amplitude*(0.5+f.bass*.7*(p.reactivity||1))+Math.sin(a*3+t*2)*2;
    const x=cx+Math.cos(a)*rr,y=cy+Math.sin(a)*rr; i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
  ctx.closePath(); ctx.stroke();
  if(p.echoRings){for(let k=1;k<=Math.round(p.echoRings);k++){ctx.globalAlpha=.35/k;ctx.beginPath();ctx.arc(cx,cy,r+k*14*p.echoSpread+Math.sin(t*2+k)*3,0,7);ctx.lineWidth=1.4;ctx.stroke();}ctx.globalAlpha=1;}
  ctx.restore();
}
function drawOrbFire(ctx,cx,cy,R,p,f,t,shape){
  if(!p.fire||p.fire<=0)return;
  ctx.save(); ctx.globalCompositeOperation='lighter';
  const rand=seededRand(777); const count=Math.floor(120*p.fire);
  for(let i=0;i<count;i++){
    const a=rand()*Math.PI*2, seed=rand();
    const cyc=((seed+t*.45*(0.6+f.bass))%1+1)%1;
    // base point ON the orb shape's perimeter (circle/square/rounded-superellipse)
    const ca=Math.cos(a), sa=Math.sin(a);
    let dx,dy;
    if(shape==='square'){const sc=R/Math.max(Math.abs(ca),Math.abs(sa),.0001); dx=ca*sc; dy=sa*sc;}
    else if(shape==='rounded'){dx=R*Math.sign(ca)*Math.pow(Math.abs(ca),.5); dy=R*Math.sign(sa)*Math.pow(Math.abs(sa),.5);}
    else{dx=ca*R; dy=sa*R;}
    const radial=1.03+cyc*.30;
    const x=cx+dx*radial+Math.sin(a*3+t*2)*2;
    const y=cy+dy*radial-cyc*R*.38;
    const s=(1-cyc)*R*.13*p.fire*(0.7+f.bass*.6+f.hit*.4);
    if(s<=0.5)continue;
    const g=ctx.createRadialGradient(x,y,0,x,y,s*2.2);
    g.addColorStop(0,`rgba(253,224,171,${(0.85*(1-cyc)*p.fire).toFixed(3)})`);
    g.addColorStop(.45,`rgba(249,115,22,${(0.55*(1-cyc)*p.fire).toFixed(3)})`);
    g.addColorStop(1,'rgba(220,38,38,0)');
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,s*2.2,0,7); ctx.fill();
  }
  ctx.restore();
}
function drawOrb(ctx,b,p,f,t,api,clip){
  const {cx,cy}=circleCenter(b,p); const R=Math.min(b.w,b.h)*(p.radius!=null?p.radius:.5)*(1+f.bass*.14*p.reactivity); // size comes from the frame (Transform) unless an old radius is stored
  const inside=p.inside||'cover';
  // Circle is made with Corners (like a picture), not a preset shape:
  // corner 0 = square, .5 = full circle, in between = rounded.
  const cornerFrac=p.corner!=null?clamp(p.corner,0,.5):(p.shape==='square'?0:p.shape==='rounded'?0.18:.5);
  const orbShape=cornerFrac<=0.001?'square':cornerFrac>=0.49?'circle':'rounded'; // for fire perimeter sampling
  const orbPath=(c,px,py,pr)=>{
    c.beginPath();
    c.roundRect(px-pr,py-pr,2*pr,2*pr,Math.min(pr,cornerFrac*2*pr));
  };
  const plainGrad=()=>{
    const g=ctx.createRadialGradient(cx-R*.35,cy-R*.4,R*.1,cx,cy,R*1.25);
    g.addColorStop(0,p.colors[2]||'#ffffff');g.addColorStop(.45,p.colors[1]);g.addColorStop(1,p.colors[0]);
    ctx.fillStyle=g;ctx.fillRect(cx-R,cy-R,2*R,2*R);
  };
  ctx.save();
  orbPath(ctx,cx,cy,R);ctx.clip();
  if(inside==='cover'){
    const img=api.image(clip);
    if(img){
      const s=Math.max((2*R)/img.width,(2*R)/img.height);
      ctx.drawImage(img,cx-img.width*s/2,cy-img.height*s/2,img.width*s,img.height*s);
    }
    else{plainGrad();
      ctx.fillStyle='rgba(255,255,255,.75)';ctx.font=`700 ${R*.32}px Inter,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('♪',cx,cy);}
  }else if(inside==='skyline'){
    const sg=ctx.createLinearGradient(cx,cy-R,cx,cy+R);sg.addColorStop(0,p.colors[1]||'#312e81');sg.addColorStop(1,p.colors[0]||'#0ea5e9');
    ctx.fillStyle=sg;ctx.fillRect(cx-R,cy-R,2*R,2*R);
    ctx.fillStyle=rgba(p.colors[2]||'#f8fafc',.9);ctx.beginPath();ctx.arc(cx+R*.42,cy-R*.48,R*.13,0,7);ctx.fill();
    const rand=seededRand(42), n=16, vals=binsAt(f,n,'all'), bw=2*R/n, base=cy+R, layerHs=[];
    for(let layer=0;layer<2;layer++){
      const hs=[];for(let i=0;i<n;i++)hs.push((.18+rand()*.4+vals[i]*(layer?.8:.55))*(0.7+f.bass*.5)*R*(layer?.95:.7));
      layerHs.push(hs);
      ctx.fillStyle=layer?'rgba(4,6,12,.92)':'rgba(15,23,42,.8)';
      ctx.beginPath();ctx.moveTo(cx-R,base);
      for(let i=0;i<n;i++){const x=cx-R+i*bw,bh=hs[i];ctx.lineTo(x,base-bh);ctx.lineTo(x+bw*.82,base-bh);ctx.lineTo(x+bw*.82,base);}
      ctx.lineTo(cx+R,base);ctx.closePath();ctx.fill();
    }
    const r2=seededRand(7);ctx.fillStyle=rgba(p.colors[2]||'#fbbf24',.95);
    const hs=layerHs[1];
    for(let i=0;i<n;i++){const bh=hs[i];for(let wy=0;wy<3;wy++)for(let wx=0;wx<2;wx++){if(r2()<f.loud*.75+.1)ctx.fillRect(cx-R+i*bw+bw*(.15+wx*.32),base-bh+6+wy*bh*.28,Math.max(2,bw*.18),3);}}
  }else if(inside==='flame'){
    const fg=ctx.createLinearGradient(cx,cy+R,cx,cy-R);fg.addColorStop(0,'#991b1b');fg.addColorStop(.45,'#ea580c');fg.addColorStop(1,'#431407');
    ctx.fillStyle=fg;ctx.fillRect(cx-R,cy-R,2*R,2*R);
    const glow=ctx.createRadialGradient(cx,cy+R*.85,0,cx,cy+R*.85,R*1.15);
    glow.addColorStop(0,'rgba(253,224,171,.55)');glow.addColorStop(1,'rgba(253,224,171,0)');
    ctx.fillStyle=glow;ctx.fillRect(cx-R,cy-R,2*R,2*R);
    const drawFlameLayer=(scale,col,seedOff)=>{
      const rand=seededRand(seedOff), peaks=9, hs=[];
      for(let i=0;i<peaks;i++)hs.push(.45+rand()*.55);
      ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(cx-R,cy+R);
      for(let i=0;i<peaks;i++){
        const x0=cx-R+2*R*(i/peaks), x1=cx-R+2*R*((i+1)/peaks), xm=(x0+x1)/2;
        const sway=Math.sin(t*3+i*1.7+seedOff)*(0.7+f.bass*.5);
        const hgt=R*1.15*scale*hs[i]*(0.75+f.bass*.45+f.hit*.3);
        ctx.quadraticCurveTo(xm+sway*R*.06,cy+R-hgt*1.25,x1,cy+R-hgt*.55);
        ctx.lineTo(x1,cy+R);
      }
      ctx.closePath();ctx.fill();
    };
    drawFlameLayer(.62,'rgba(220,38,38,.55)',11);
    drawFlameLayer(.85,'rgba(249,115,22,.78)',29);
    drawFlameLayer(1.05,'rgba(253,224,171,.85)',47);
  }else if(inside==='sunset'){
    const sg=ctx.createLinearGradient(cx,cy-R,cx,cy+R);
    sg.addColorStop(0,p.colors[1]||'#7e22ce');sg.addColorStop(.5,p.colors[2]||'#f472b6');sg.addColorStop(.78,'#fb923c');sg.addColorStop(1,'#fde68a');
    ctx.fillStyle=sg;ctx.fillRect(cx-R,cy-R,2*R,2*R);
    const sy=cy+R*.22, sr=R*.34*(1+f.bass*.07*(p.reactivity||1));
    ctx.save();ctx.shadowColor='#fb923c';ctx.shadowBlur=30*p.glow;
    const sung=ctx.createLinearGradient(cx,sy-sr,cx,sy+sr);sung.addColorStop(0,'#fde68a');sung.addColorStop(1,'#f97316');
    ctx.fillStyle=sung;ctx.beginPath();ctx.arc(cx,sy,sr,0,7);ctx.fill();ctx.restore();
    const mLayer=(baseOff,amp,col,seed)=>{
      const rand=seededRand(seed), peaks=7;
      ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(cx-R,cy+R);
      for(let i=0;i<=peaks;i++){
        const x=cx-R+2*R*(i/peaks);
        const hgt=amp*(.35+rand()*.65)*(0.85+f.bass*.25);
        ctx.lineTo(x,cy+R-baseOff-hgt);
      }
      ctx.lineTo(cx+R,cy+R);ctx.closePath();ctx.fill();
    };
    mLayer(R*.35,R*.5,'rgba(76,29,149,.75)',5);
    mLayer(R*.55,R*.42,'rgba(12,8,24,.95)',9);
  }else{ // plain
    plainGrad();
  }
  const sheen=ctx.createLinearGradient(cx-R,cy,cx+R,cy);sheen.addColorStop(0,'rgba(255,255,255,.20)');sheen.addColorStop(.5,'rgba(255,255,255,0)');sheen.addColorStop(1,'rgba(0,0,0,.22)');
  ctx.fillStyle=sheen;ctx.fillRect(cx-R,cy-R,2*R,2*R);ctx.restore();
  // Mirror OUTSIDE the orb, like a glossy floor reflection (all inside modes):
  // snapshot of the rendered interior, flipped + perspective-compressed +
  // skewed + blurred below the orb, widened into a shallow ellipse, faded by
  // a gradient, counter-rotated so it stays put when the clip rotates.
  {
    const mLenR=p.mirrorLen!=null?clamp(p.mirrorLen,0,1):(p.mirror===false?0:.68);
    if(mLenR>0){
      try{
        const topY=cy+R, bandH=R*mLenR*.62, bandW=2*R, offX=cx-R; // shallow lens like the picture reflection
        const scratchW=3*R, scratchOffX=cx-1.5*R; // wider canvas so the skew doesn't clip the right edge
        const scratchTopY=cy+R*.78, scratchH=(topY+bandH)-scratchTopY; // start above the tangent so the lens hugs the orb's bottom arc (no side gaps)
        _orbSnapScratch.width=Math.max(2,Math.ceil(2*R));_orbSnapScratch.height=Math.max(2,Math.ceil(2*R));
        const snapCtx=_orbSnapScratch.getContext('2d');
        snapCtx.clearRect(0,0,_orbSnapScratch.width,_orbSnapScratch.height);
        snapCtx.drawImage(ctx.canvas,cx-R,cy-R,2*R,2*R,0,0,2*R,2*R);
        _orbScratch.width=Math.max(2,Math.ceil(scratchW));_orbScratch.height=Math.max(2,Math.ceil(scratchH));
        const sctx=_orbScratch.getContext('2d');
        sctx.clearRect(0,0,_orbScratch.width,_orbScratch.height);
        sctx.save();
        sctx.translate(-scratchOffX,-scratchTopY);
        // same clip as the picture mirror: mirrored shape ∩ shallow ellipse
        sctx.beginPath();sctx.roundRect(cx-R,topY,2*R,2*R,Math.min(R,cornerFrac*2*R));sctx.clip();
        sctx.beginPath();sctx.ellipse(cx,topY,R,bandH,0,0,7);sctx.clip();
        const comp=Math.max(.06,mLenR*.31);
        sctx.translate(cx,topY);sctx.transform(1,0,-.18,-comp,0,0);sctx.translate(-cx,-topY);
        try{sctx.filter=`blur(${clamp(p.mirrorBlur!=null?p.mirrorBlur:6,0,20)}px)`;}catch(e){}
        const coverImgR=inside==='cover'?api.image(clip):null;
        if(coverImgR){const sR=Math.max((2*R)/coverImgR.width,(2*R)/coverImgR.height);sctx.drawImage(coverImgR,cx-coverImgR.width*sR/2,cy-coverImgR.height*sR/2,coverImgR.width*sR,coverImgR.height*sR);}
        else sctx.drawImage(_orbSnapScratch,cx-R,cy-R,2*R,2*R);
        try{sctx.filter='none';}catch(e){}
        sctx.fillStyle='rgba(0,0,0,.08)';sctx.fillRect(scratchOffX,scratchTopY,scratchW,scratchH);
        sctx.restore();
        sctx.globalCompositeOperation='destination-in';
        const mOpR=clamp(p.mirrorOpacity!=null?p.mirrorOpacity:.85,0,1);
        const fg=sctx.createLinearGradient(0,topY-scratchTopY,0,scratchH);
        fg.addColorStop(0,`rgba(0,0,0,${(.85*mOpR).toFixed(3)})`);fg.addColorStop(.5,`rgba(0,0,0,${(.42*mOpR).toFixed(3)})`);fg.addColorStop(1,'rgba(0,0,0,0)');
        sctx.fillStyle=fg;sctx.fillRect(0,0,_orbScratch.width,_orbScratch.height);
        sctx.globalCompositeOperation='source-over';
        ctx.save();
        let totalRot=(clip&&clip.rotation)||0;
        try{
          const sp2=(clip&&clip.speed)?clip.speed:1;
          const tt2=clip?clip.start+(t-clip.start)/sp2:t;
          const mm2=motionMods(clip,tt2,100,100,api); if(mm2&&mm2.drot)totalRot+=mm2.drot;
          const mods2=rxMods(clip,f,tt2,api); if(mods2&&mods2.rot)totalRot+=mods2.rot;
        }catch(e){}
        const rotRad=totalRot*Math.PI/180;
        if(rotRad){ctx.translate(cx,cy);ctx.rotate(-rotRad);ctx.translate(-cx,-cy);}
        ctx.drawImage(_orbScratch,scratchOffX,scratchTopY);
        const cg=ctx.createLinearGradient(cx-R*1.1,0,cx+R*1.1,0);
        cg.addColorStop(0,'rgba(255,255,255,0)');cg.addColorStop(.5,`rgba(255,255,255,${(.14*mOpR).toFixed(3)})`);cg.addColorStop(1,'rgba(255,255,255,0)');
        ctx.fillStyle=cg;ctx.fillRect(cx-R*1.1,topY-1,R*2.2,Math.max(2,R*.012));
        ctx.restore();
      }catch(e){}
    }
  }
  if(p.thickness>0){ctx.save();ctx.strokeStyle=p.colors[2]||'#fff';ctx.shadowColor=p.colors[0];ctx.shadowBlur=22*p.glow;ctx.lineWidth=2.5*p.thickness;orbPath(ctx,cx,cy,R+f.bass*6);ctx.stroke();ctx.restore();}
  drawOrbFire(ctx,cx,cy,R,p,f,t,orbShape);
}
function drawSkyline(ctx,b,p,f,t){
  const rand=seededRand(42), n=Math.round(p.count), vals=binsAt(f,n,p.range), base=b.y+b.h, bw=b.w/n; // buildings flush with the box bottom
  ctx.save();
  // moon
  ctx.fillStyle=rgba(p.colors[2]||'#f8fafc',.9);ctx.beginPath();ctx.arc(b.x+b.w*.82,b.y+b.h*.2,Math.min(b.w,b.h)*.045,0,7);ctx.fill();
  let grad=makeGrad(ctx,0,b.y,0,base,p.colors);
  for(let layer=0;layer<2;layer++){
    ctx.fillStyle=layer? 'rgba(4,6,12,.92)' : rgba(p.colors[1]||'#1e293b',.75);
    ctx.beginPath();ctx.moveTo(b.x,base);
    for(let i=0;i<n;i++){const bh=(.12+rand()*.35+vals[i]*.5*p.amplitude*p.reactivity)*b.h*(layer?.8:.62);const x=b.x+i*bw;ctx.lineTo(x,base-bh);ctx.lineTo(x+bw*.82,base-bh);ctx.lineTo(x+bw*.82,base);}
    ctx.lineTo(b.x+b.w,base);ctx.closePath();ctx.fill();
    if(layer===1){let r2=seededRand(7);ctx.fillStyle=rgba(p.colors[2]||'#fbbf24',.95);
      for(let i=0;i<n;i++){const bh=(.12+ (seededRand(42+i)()*.35) + vals[i]*.5*p.amplitude)*b.h*.8; for(let wy=0;wy<3;wy++)for(let wx=0;wx<2;wx++){if(r2()<f.loud*.75+.1){ctx.fillRect(b.x+i*bw+bw*(.15+wx*.32),base-bh+6+wy*bh*.28,bw*.18,3);}}}
    }
  }
  ctx.restore();
}
function drawNeonWave(ctx,b,p,f,t){
  const horizon=b.y+b.h*(p.horizon!=null?p.horizon:1);
  const ampP=p.amplitude!=null?p.amplitude:.75, react=p.reactivity!=null?p.reactivity:1, thick=p.thickness||1;
  ctx.save();ctx.lineCap='round';
  // sun/disc glow
  const cx=b.cx; const R=Math.min(b.w,b.h)*.2*(1+f.bass*.1*react);
  const sg=ctx.createRadialGradient(cx,horizon,R*.2,cx,horizon,R*2.4); sg.addColorStop(0,rgba(p.colors[0],.5*Math.min(1,p.glow==null?.7:p.glow)));sg.addColorStop(1,'rgba(0,0,0,0)'); // glow 0 = no halo
  ctx.fillStyle=sg;ctx.fillRect(cx-R*2.4,horizon-R*2.4,R*4.8,R*2.4);
  const binVals=binsAt(f,48,p.range||'all');
  const drawW=(col,ampMul,phase,width,alpha)=>{ctx.beginPath();for(let i=0;i<=120;i++){const x=b.x+(i/120)*b.w, ph=(i/120)*9+t*(p.speed||1)*2.2+phase; const y=horizon-Math.abs(Math.sin(ph))*ampMul*ampP*b.h*.22*(0.30+f.bass*react)*(0.5+(binVals[Math.floor((i/120)*47)]||.3)*react); i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.strokeStyle=col;ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.shadowColor=col;ctx.shadowBlur=16*p.glow;ctx.stroke();ctx.globalAlpha=1;};
  drawW(p.colors[1]||'#f472b6',1,2.2,1.8*thick,.8);
  drawW(p.colors[0],1.25,0,3*thick,1);
  ctx.strokeStyle=rgba('#ffffff',.35);ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(b.x,horizon);ctx.lineTo(b.x+b.w,horizon);ctx.stroke();
  ctx.restore();
}
function drawSphere(ctx,b,p,f,t){
  const {cx,cy}=circleCenter(b,p); const R=Math.min(b.w,b.h)*p.radius*(1+f.bass*.12*p.reactivity);
  ctx.save();ctx.strokeStyle=p.colors[0];ctx.shadowColor=p.colors[0];ctx.shadowBlur=12*p.glow;ctx.lineWidth=1.3;
  const vals=binsAt(f,64,p.range);
  for(let i=0;i<10;i++){const a=t*p.speed*.6+i*(Math.PI/10);ctx.beginPath();ctx.ellipse(cx,cy,Math.abs(Math.cos(a))*R*(1+vals[i%64]*.18*f.bass),R,0,0,7);ctx.globalAlpha=.75;ctx.stroke();}
  for(let j=-3;j<=3;j++){const yy=cy+j*R/3.4, w=R*Math.sqrt(Math.max(0,1-(j/3.4)**2));ctx.beginPath();ctx.ellipse(cx,yy+(f.bass*4*(j%2?1:-1)),w*(1+f.mid*.08),R*.16,0,0,7);ctx.globalAlpha=.55;ctx.stroke();}
  ctx.globalAlpha=1;const g=ctx.createRadialGradient(cx-R*.4,cy-R*.4,2,cx,cy,R);g.addColorStop(0,rgba(p.colors[2]||'#fff',.28));g.addColorStop(1,rgba(p.colors[0],.05));ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,R,0,7);ctx.fill();ctx.restore();
}
function drawTerrain(ctx,b,p,f,t){
  const horizon=b.y+b.h*.48, vals=binsAt(f,64,p.range);
  ctx.save();ctx.strokeStyle=p.colors[0];ctx.shadowColor=p.colors[0];ctx.shadowBlur=8*p.glow;ctx.lineWidth=1.2;
  // mountain silhouette
  ctx.beginPath();ctx.moveTo(b.x,horizon);
  for(let i=0;i<=64;i++){const x=b.x+(i/64)*b.w;const y=horizon-(vals[i]*b.h*.3*p.amplitude*(0.4+f.bass*.8)+Math.sin(i*.7+t*2)*4);ctx.lineTo(x,y);}
  ctx.lineTo(b.x+b.w,horizon);ctx.closePath();const g=makeGrad(ctx,0,horizon-b.h*.3,0,horizon,p.colors);ctx.globalAlpha=.35;ctx.fillStyle=g;ctx.fill();ctx.globalAlpha=1;
  ctx.beginPath();ctx.moveTo(b.x,horizon);for(let i=0;i<=64;i++){const x=b.x+(i/64)*b.w;const y=horizon-(vals[i]*b.h*.3*p.amplitude*(0.4+f.bass*.8)+Math.sin(i*.7+t*2)*4);i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();
  // ground grid
  ctx.globalAlpha=.8;
  for(let i=-8;i<=8;i++){ctx.beginPath();ctx.moveTo(b.cx+i*b.w*.012,horizon);ctx.lineTo(b.cx+i*b.w*.16,b.y+b.h);ctx.stroke();}
  for(let j=0;j<9;j++){const z=((j/9)+ (t*p.speed*.25)%(1/9));const y=horizon+Math.pow(z,2.2)*(b.h*.52);ctx.beginPath();ctx.moveTo(b.x,y);ctx.lineTo(b.x+b.w,y);ctx.stroke();}
  ctx.restore();
}
function drawTunnel(ctx,b,p,f,t){
  // Forward flight through a twisting vortex: rings rush from the vanishing
  // point toward (and past) the camera, each deeper ring rotated further so
  // the walls spiral. Longitudinal spokes connect the rings into real walls.
  const {cx,cy}=circleCenter(b,p);
  const speed=p.speed||1, twist=p.twist!=null?p.twist:2.4;
  const maxR=Math.min(b.w,b.h)*(p.radius||.3)*2.7*(1+f.bass*.10*p.reactivity);
  const N=24, nSeg=72;
  const flow=((t*speed*.30)%1+1)%1; // 0..1 advance of one ring slot
  const rings=[];
  for(let i=0;i<N;i++){
    const u=(i+flow)/N;                       // 0 = far ahead, 1 = at the camera
    const persp=Math.pow(u,2.6);              // perspective: far rings bunch near the centre
    const r=maxR*(0.05+0.95*persp);
    const rot=u*twist + t*speed*.18;          // vortex twist grows with depth
    const pts=[];
    for(let k=0;k<nSeg;k++){
      const a=(k/nSeg)*Math.PI*2+rot;
      const wob=1+0.055*Math.sin(a*5-u*7-t*2.2)+0.03*Math.sin(a*11+u*11);
      const rr=r*wob*(1+f.bass*.06*persp);
      pts.push([cx+Math.cos(a)*rr,cy+Math.sin(a)*rr]);
    }
    rings.push({u,pts});
  }
  ctx.save(); ctx.lineJoin='round';
  // walls: spokes along the twist
  ctx.strokeStyle=p.colors[1]||p.colors[0]; ctx.globalAlpha=.20;
  ctx.lineWidth=Math.max(1,1.3*p.thickness);
  for(let s=0;s<nSeg;s+=3){
    ctx.beginPath();
    rings.forEach((ring,ri)=>{const pt=ring.pts[s]; ri?ctx.lineTo(pt[0],pt[1]):ctx.moveTo(pt[0],pt[1]);});
    ctx.stroke();
  }
  // rings: far = thin/dim/small, near = thick/bright/large, streaming outward
  ctx.shadowColor=p.colors[0]; ctx.shadowBlur=13*p.glow;
  for(const ring of rings){
    const u=ring.u;
    ctx.strokeStyle=mixHex(p.colors[0],p.colors[1]||p.colors[0],u);
    ctx.lineWidth=(0.6+u*3.6)*p.thickness;
    ctx.globalAlpha=.18+.82*u;
    ctx.beginPath();
    ring.pts.forEach((pt,i)=>i?ctx.lineTo(pt[0],pt[1]):ctx.moveTo(pt[0],pt[1]));
    ctx.closePath(); ctx.stroke();
  }
  // vanishing-point glow
  ctx.globalAlpha=1; ctx.shadowBlur=0;
  const g=ctx.createRadialGradient(cx,cy,0,cx,cy,maxR*.16);
  g.addColorStop(0,rgba(p.colors[2]||'#ffffff',.55*(0.5+f.loud)*Math.min(1,(p.glow==null?.7:p.glow)*1.4))); g.addColorStop(1,'rgba(0,0,0,0)'); // glow 0 = no centre halo
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(cx,cy,maxR*.16,0,7); ctx.fill();
  ctx.restore();
}
function drawParticles3d(ctx,b,p,f,t){
  const rand=seededRand(99); const N=Math.round(p.count); ctx.save();
  const grad=makeGrad(ctx,b.x,b.y,b.x+b.w,b.y+b.h,p.colors); ctx.fillStyle=grad;
  ctx.shadowColor=p.colors[0]; ctx.shadowBlur=12*(p.glow||0);
  const speed=p.speed*(0.25+(f.hit*1.6+f.bass*.4)*(p.reactivity||1));
  for(let i=0;i<N;i++){const sx=rand(),sy=rand(),sz=rand();let z=((sz - t*speed*.12)%1+1)%1; z=1-z; const scale=1/(0.25+z*1.8);
    const x=b.cx+(sx-.5)*b.w*.9*scale*.6, y=b.cy+(sy-.5)*b.h*.9*scale*.6, r=(0.6+z*3.2)*p.size*4*(0.5+f.hit);
    ctx.globalAlpha=clamp(1.1-z,0,1)*.9; ctx.beginPath();ctx.arc(x,y,Math.max(.4,r),0,7);ctx.fill();
    if(f.hit>.45){ctx.strokeStyle=rgba(p.colors[0],.35);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(b.cx+(x-b.cx)*1.12,b.cy+(y-b.cy)*1.12);ctx.stroke();}}
  ctx.restore();
}
function drawDrive(ctx,b,p,f,t){
  const hor=b.y+b.h*.62, shake=f.hit*3*p.shake; const rand=seededRand(5);
  ctx.save();ctx.translate((rand()-.5)*shake,(rand()-.5)*shake);
  // striped sun
  const cx=b.cx, R=Math.min(b.w,b.h)*.17*(1+f.bass*.08*(p.reactivity||1));
  const g=makeGrad(ctx,0,hor-R,0,hor+R,[p.colors[0],p.colors[1]||'#facc15']);ctx.fillStyle=g;
  ctx.beginPath();ctx.arc(cx,hor-R*.15,R,0,7);ctx.fill();
  ctx.fillStyle='rgba(5,1,15,.9)';for(let i=0;i<4;i++)ctx.fillRect(cx-R,hor-R*.1+i*R*.16,2*R,R*(.03+i*.012));
  // skyline
  ctx.fillStyle='rgba(3,4,12,.95)';ctx.beginPath();ctx.moveTo(b.x,hor);
  for(let i=0;i<24;i++){const x=b.x+(i/24)*b.w, hgt=(20+ ((i*37)%53) + binsAt(f,48,'bass')[i%12]*26)* (b.h/720);ctx.lineTo(x,hor-hgt);ctx.lineTo(x+b.w/24*.85,hor-hgt);ctx.lineTo(x+b.w/24*.85,hor);}
  ctx.lineTo(b.x+b.w,hor);ctx.fill();
  // road
  ctx.fillStyle='#070612';ctx.beginPath();ctx.moveTo(cx-b.w*.035,hor);ctx.lineTo(cx+b.w*.035,hor);ctx.lineTo(cx+b.w*.3,b.y+b.h);ctx.lineTo(cx-b.w*.3,b.y+b.h);ctx.closePath();ctx.fill();
  ctx.strokeStyle=p.colors[0];ctx.shadowColor=p.colors[0];ctx.shadowBlur=12*p.glow;ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(cx-b.w*.035,hor);ctx.lineTo(cx-b.w*.3,b.y+b.h);ctx.stroke();
  ctx.beginPath();ctx.moveTo(cx+b.w*.035,hor);ctx.lineTo(cx+b.w*.3,b.y+b.h);ctx.stroke();
  ctx.strokeStyle=p.colors[1]||'#22d3ee';ctx.setLineDash([16,20]);ctx.lineDashOffset=-t*160*p.speed;ctx.beginPath();ctx.moveTo(cx,hor);ctx.lineTo(cx,b.y+b.h);ctx.stroke();ctx.setLineDash([]);
  // red sports car (rear view) on the road
  const cw=b.w*.17, chh=b.h*.16, cyb=b.y+b.h*.94+f.bass*2.2;
  ctx.save();
  const ug=ctx.createRadialGradient(cx,cyb+2,0,cx,cyb+2,cw*.95);
  ug.addColorStop(0,'rgba(244,63,94,.22)');ug.addColorStop(1,'rgba(244,63,94,0)');
  ctx.fillStyle=ug;ctx.beginPath();ctx.ellipse(cx,cyb+2,cw*.95,chh*.22,0,0,7);ctx.fill();
  ctx.restore();
  const bodyG=ctx.createLinearGradient(cx,cyb-chh,cx,cyb);
  bodyG.addColorStop(0,'#f43f5e');bodyG.addColorStop(.45,'#e11d2e');bodyG.addColorStop(1,'#7f0d18');
  ctx.fillStyle=bodyG;ctx.beginPath();
  ctx.moveTo(cx-cw,cyb);
  ctx.lineTo(cx-cw,cyb-chh*.42);
  ctx.quadraticCurveTo(cx-cw,cyb-chh*.62,cx-cw*.62,cyb-chh*.66);
  ctx.lineTo(cx-cw*.34,cyb-chh*.92);
  ctx.quadraticCurveTo(cx-cw*.3,cyb-chh,cx-cw*.12,cyb-chh);
  ctx.lineTo(cx+cw*.12,cyb-chh);
  ctx.quadraticCurveTo(cx+cw*.3,cyb-chh,cx+cw*.34,cyb-chh*.92);
  ctx.lineTo(cx+cw*.62,cyb-chh*.66);
  ctx.quadraticCurveTo(cx+cw,cyb-chh*.62,cx+cw,cyb-chh*.42);
  ctx.lineTo(cx+cw,cyb);
  ctx.closePath();ctx.fill();
  // cabin glass
  ctx.fillStyle='rgba(10,16,28,.92)';ctx.beginPath();
  ctx.moveTo(cx-cw*.27,cyb-chh*.9);ctx.lineTo(cx+cw*.27,cyb-chh*.9);
  ctx.lineTo(cx+cw*.42,cyb-chh*.64);ctx.lineTo(cx-cw*.42,cyb-chh*.64);ctx.closePath();ctx.fill();
  // rear wing
  ctx.fillStyle='#450a0f';
  ctx.fillRect(cx-cw*.92,cyb-chh*.78,cw*1.84,Math.max(2,chh*.1));
  ctx.fillRect(cx-cw*.8,cyb-chh*.78,4,chh*.22);
  ctx.fillRect(cx+cw*.8-4,cyb-chh*.78,4,chh*.22);
  // taillights
  ctx.save();ctx.shadowColor='#f43f5e';ctx.shadowBlur=14*p.glow+6;ctx.fillStyle='#ff5c7a';
  ctx.beginPath();ctx.roundRect(cx-cw*.88,cyb-chh*.38,cw*.5,Math.max(2.5,chh*.11),3);ctx.fill();
  ctx.beginPath();ctx.roundRect(cx+cw*.38,cyb-chh*.38,cw*.5,Math.max(2.5,chh*.11),3);ctx.fill();
  ctx.restore();
  // wheels
  const wr=chh*.34;
  [cx-cw*.72,cx+cw*.72].forEach(wx=>{
    ctx.fillStyle='#05050c';ctx.beginPath();ctx.arc(wx,cyb,wr,0,7);ctx.fill();
    ctx.fillStyle='#9aa7bd';ctx.beginPath();ctx.arc(wx,cyb,wr*.45,0,7);ctx.fill();
    ctx.fillStyle='#1f2937';ctx.beginPath();ctx.arc(wx,cyb,wr*.18,0,7);ctx.fill();
  });
  // body highlight stripe
  ctx.fillStyle='rgba(255,255,255,.35)';
  ctx.fillRect(cx-cw*.9,cyb-chh*.52,cw*1.8,Math.max(1.5,chh*.05));
  ctx.restore();
}
function drawWaveform(ctx,b,p,f,t){
  const peaks=f.peaks||[]; const n=120, grad=makeGrad(ctx,b.x,0,b.x+b.w,0,p.colors); const base=b.y+b.h*.88, mid=b.cy;
  ctx.save();ctx.fillStyle=grad;ctx.shadowColor=p.colors[0];ctx.shadowBlur=10*p.glow;
  const bw=b.w/n;
  for(let i=0;i<n;i++){let v=.18; if(peaks.length){const idx=Math.floor((i/n)*(peaks.length-1));v=clamp(peaks[idx]*1.15,0,1);}
    const h=Math.max(2,v*b.h*p.amplitude);
    ctx.globalAlpha=(i/n)<=(f.progress||0)?1:.42;
    ctx.beginPath();ctx.roundRect(b.x+i*bw+bw*.16,mid-h/2,Math.max(1.5,bw*.68),h,3);ctx.fill();}
  ctx.restore();
}
function drawScope(ctx,b,p,f,t){
  const s=f.scope||fakeScope(t); ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  ctx.strokeStyle=p.colors[0];ctx.shadowColor=p.colors[0];ctx.shadowBlur=16*p.glow;ctx.lineWidth=2.4*p.thickness;
  ctx.beginPath();for(let i=0;i<s.length;i++){const x=b.x+(i/(s.length-1))*b.w,y=b.cy - s[i]*b.h*.36*p.amplitude*(0.5+f.loud);i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();
  ctx.globalAlpha=.3;ctx.strokeStyle=p.colors[1]||'#a855f7';ctx.beginPath();for(let i=0;i<s.length;i++){const x=b.x+(i/(s.length-1))*b.w,y=b.cy - s[i]*b.h*.36*p.amplitude*(0.5+f.loud)+7;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();ctx.restore();
}

const VIS={
  bars:{label:'Bars',group:'2D',params:[{k:'count',label:'Columns',type:'range',min:8,max:128,step:1,def:56},P.range,P.amp,P.thick,P.glow,P.glowSize,P.react,P.colors,{k:'mirrorLen',label:'Mirror length',type:'range',min:0,max:1,step:.01,def:0}],draw:drawBars},
  mirrorBars:{label:'Mirror bars',group:'2D',params:[{k:'count',label:'Columns',type:'range',min:8,max:128,step:1,def:48},P.range,P.amp,P.thick,P.glow,P.glowSize,P.react,P.colors],draw:drawMirrorBars},
  dots:{label:'Dotted bars',group:'2D',params:[{k:'count',label:'Columns',type:'range',min:8,max:96,step:1,def:36},P.range,P.amp,P.size,{k:'gap',label:'Dot gap',type:'range',min:0,max:30,step:1,def:4},P.glow,P.glowSize,P.react,P.colors],draw:drawDots},
  circleBars:{label:'Radial bars',group:'2D',params:[P.count(24,180,84),P.range,P.radius,P.amp,P.thick,P.glow,P.glowSize,P.react,P.colors,{k:'arc',label:'Arc (°)',type:'range',min:90,max:360,step:5,def:360}],draw:drawCircleBars},
  line:{label:'Wave line',group:'2D',params:[P.range,P.amp,P.frequency={k:'frequency',label:'Frequency detail',type:'range',min:.3,max:3,def:1,step:.05},P.speed,P.thick,P.glow,P.glowSize,{k:'gap',label:'Line gap',type:'range',min:2,max:24,step:1,def:6},{k:'fill',label:'Fill',type:'toggle',def:true},{k:'echo',label:'Echo trails',type:'range',min:0,max:2,step:.1,def:.4},P.react,P.colors],draw:drawLine},
  circleLine:{label:'Radial wave',group:'2D',params:[P.range,P.radius,P.amp,P.thick,P.glow,P.glowSize,P.react,P.colors,{k:'echoRings',label:'Echo rings',type:'range',min:0,max:5,step:1,def:2},{k:'echoSpread',label:'Echo spread',type:'range',min:.4,max:3,step:.1,def:1}],draw:drawCircleLine},
  orb:{label:'Orb',group:'2D',params:[{k:'corner',label:'Corners',type:'range',min:0,max:.5,step:.01,def:.5},P.glow,{k:'fire',label:'Fire',type:'range',min:0,max:1,step:.05,def:0},P.react,{k:'thickness',label:'Thickness',type:'range',min:0,max:4,step:.05,def:1},{k:'mirrorLen',label:'Mirror length',type:'range',min:0,max:1,step:.01,def:.68},{k:'mirrorBlur',label:'Mirror blur',type:'range',min:0,max:12,step:.5,def:6},{k:'mirrorOpacity',label:'Mirror opacity',type:'range',min:0,max:1,step:.01,def:.85},P.colors],draw:drawOrb},
  timecode:{label:'Timecode',group:'2D',params:[{k:'mode',label:'Mode',type:'select',def:'up',options:[['up','Count up'],['down','Count down']]},{k:'format',label:'Format',type:'select',def:'cs',options:[['cs','MM:SS.CS'],['sec','MM:SS'],['frames','HH:MM:SS:FF'],['raw','Seconds']]},{k:'size',label:'Text size',type:'range',min:5,max:200,step:1,def:50},P.glow,{k:'align',label:'Align',type:'select',def:'center',options:[['left','Left'],['center','Center'],['right','Right']]},P.colors],draw:ovTimecode},
  skyline:{label:'City skyline',group:'2D',params:[P.count(10,64,28),P.amp,P.react,P.colors],draw:drawSkyline},
  neonWave:{label:'Neon wave',group:'2D',params:[P.amp,P.thick,P.glow,P.speed,{k:'horizon',label:'Horizon line',type:'range',min:.3,max:1,step:.01,def:1},P.react,P.colors],draw:drawNeonWave},
  waveform:{label:'Song waveform',group:'2D',params:[P.amp,P.glow,P.colors],draw:drawWaveform},
  scope:{label:'Oscilloscope',group:'2D',params:[P.amp,P.thick,P.glow,P.colors],draw:drawScope},
  sphere:{label:'3D Sphere',group:'3D',pro:true,params:[P.radius,P.speed,P.glow,P.glowSize,P.react,P.range,P.colors],draw:drawSphere},
  terrain:{label:'3D Terrain',group:'3D',pro:true,params:[P.amp,P.speed,P.glow,P.glowSize,P.react,P.range,P.colors],draw:drawTerrain},
  tunnel:{label:'3D Tunnel',group:'3D',pro:true,params:[P.radius,P.speed,{k:'twist',label:'Twist',type:'range',min:0,max:6,step:.1,def:2.4},P.thick,P.glow,P.glowSize,P.react,P.colors],draw:drawTunnel},
  particles:{label:'3D Particles',group:'3D',pro:true,params:[P.count(60,700,260),P.size,P.speed,P.glow,P.glowSize,P.react,P.colors],draw:drawParticles3d},
  drive:{label:'3D Drive',group:'3D',pro:true,params:[P.speed,P.glow,P.glowSize,P.react,{k:'shake',label:'Camera shake',type:'range',min:0,max:2,step:.05,def:.6},P.colors],draw:drawDrive},
};
/* (previously a stray line here overwrote Wave line's Frequency parameter with a duplicate
   Amplitude entry, leaving p.frequency undefined -> NaN path -> the wave never drew.) */

/* ---------------- overlays ---------------- */
function ovStarfield(ctx,b,p,f,t){const rand=seededRand(1234);ctx.save();for(let i=0;i<p.count;i++){const x=b.x+rand()*b.w,y=b.y+rand()*b.h*.75,r=.6+rand()*1.7*(1+f.high);ctx.globalAlpha=.35+rand()*.6*(0.6+f.loud);ctx.fillStyle=p.colors[i%3];ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill();
  if(f.hit>.5&&rand()<.2){ctx.strokeStyle=rgba(p.colors[0],.6);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(x-b.cx)*.18,y+(y-b.cy)*.18);ctx.stroke();}}ctx.restore();}
function ovMotes(ctx,b,p,f,t){
  const rand=seededRand(77);ctx.save();
  if(p.mode==='snow'){
    // Snowfall: flakes fall downward with a gentle sideways sway, wrapping
    // from bottom back to the top. Speed param drives the fall rate.
    for(let i=0;i<p.count;i++){
      const sx=rand(),sy=rand(),ph=rand()*9,fall=.55+rand()*.9,swayR=.5+rand()*1.6,fr=1.2+rand()*2.4;
      const y=b.y+(((sy+t*.055*p.speed*fall*(0.7+f.bass*.4))%1)+1)%1*b.h;
      const x=b.x+(((sx+.028*swayR*Math.sin(t*1.3+ph)+t*.004*p.speed)%1)+1)%1*b.w;
      ctx.globalAlpha=.45+.5*f.loud;
      ctx.fillStyle='#ffffff';ctx.shadowColor='#e0f2fe';ctx.shadowBlur=5;
      ctx.beginPath();ctx.arc(x,y,fr*p.size*1.9,0,7);ctx.fill();
    }
    ctx.restore();return;
  }
  for(let i=0;i<p.count;i++){const sx=rand(),sy=rand(),ph=rand()*9;const x=b.x+((sx+t*.008*p.speed*(0.5+f.bass))%1)*b.w,y=b.y+((sy+.02*Math.sin(t+ph))%1)*b.h;ctx.globalAlpha=.25+.55*f.loud;ctx.fillStyle=p.colors[i%3];ctx.shadowColor=p.colors[0];ctx.shadowBlur=6;ctx.beginPath();ctx.arc(x,y,(1+rand()*2)*p.size*3,0,7);ctx.fill();}ctx.restore();
}
function ovBokeh(ctx,b,p,f,t){const rand=seededRand(31);ctx.save();ctx.globalCompositeOperation='screen';for(let i=0;i<p.count;i++){const x=b.x+(rand()+Math.sin(t*.1+i)*0.02)*b.w,y=b.y+rand()*b.h,R=(20+rand()*70)*p.size*(0.8+f.high*.5);const g=ctx.createRadialGradient(x,y,0,x,y,R);g.addColorStop(0,rgba(p.colors[i%3],.20+f.loud*.18));g.addColorStop(1,rgba(p.colors[i%3],0));ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,R,0,7);ctx.fill();}ctx.restore();}
function ovNebula(ctx,b,p,f,t){const rand=seededRand(8);ctx.save();ctx.globalCompositeOperation='screen';for(let i=0;i<7;i++){const x=b.cx+Math.sin(t*.07+i*1.7)*b.w*.3,y=b.cy+Math.cos(t*.05+i)*b.h*.22,R=b.w*(.16+rand()*.2)*p.size*(0.85+f.bass*.35);const g=ctx.createRadialGradient(x,y,0,x,y,R);g.addColorStop(0,rgba(p.colors[i%3],.30));g.addColorStop(1,rgba(p.colors[i%3],0));ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,R,0,7);ctx.fill();}ctx.restore();}
function ovAurora(ctx,b,p,f,t){ctx.save();ctx.globalCompositeOperation='screen';for(let k=0;k<3;k++){ctx.beginPath();const baseY=b.y+b.h*(.18+k*.09);for(let i=0;i<=90;i++){const x=b.x+(i/90)*b.w;const y=baseY+Math.sin(i*.07+t*.7*p.speed+k*1.4)*b.h*.07*(0.5+f.mid+f.high);i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
  for(let i=90;i>=0;i--){const x=b.x+(i/90)*b.w;const y=baseY+Math.sin(i*.07+t*.7*p.speed+k*1.4)*b.h*.07*(0.5+f.mid)+b.h*(.1+k*.02);ctx.lineTo(x,y);}ctx.closePath();const g=makeGrad(ctx,0,baseY,0,baseY+b.h*.22,[p.colors[k%3]]);g.addColorStop(0,rgba(p.colors[k%3],.35*(0.5+f.high)));g.addColorStop(1,rgba(p.colors[k%3],0));ctx.fillStyle=g;ctx.fill();}ctx.restore();}
function ovBeams(ctx,b,p,f,t){ctx.save();ctx.globalCompositeOperation='screen';const origins=[[b.x+b.w*.08,b.y],[b.x+b.w*.92,b.y],[b.cx,b.y]];origins.forEach((o,oi)=>{const ang=Math.PI/2+Math.sin(t*.6*p.speed+oi*2.1)*(.5+f.bass*.4)*(oi===2?1:-1)+(oi===1?-.35:oi===0?.35:0);const len=b.h*1.15,wdt=b.w*.05*(1+f.bass);const g=ctx.createLinearGradient(o[0],o[1],o[0]+Math.cos(ang)*len,o[1]+Math.sin(ang)*len);g.addColorStop(0,rgba(p.colors[oi%3],.4));g.addColorStop(1,rgba(p.colors[oi%3],0));ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(o[0],o[1]);ctx.lineTo(o[0]+Math.cos(ang-.09)*len,o[1]+Math.sin(ang-.09)*len);ctx.lineTo(o[0]+Math.cos(ang+.09)*len*(1+wdt*.4),o[1]+Math.sin(ang+.09)*len);ctx.closePath();ctx.fill();});ctx.restore();}
function ovFlame(ctx,b,p,f,t){const {cx,cy,r}=circleCenter(b,{radius:p.radius});ctx.save();ctx.globalCompositeOperation='lighter';const rand=seededRand(17);for(let i=0;i<p.count;i++){const a=(i/p.count)*Math.PI*2+rand()*.2;const rise=((t*p.speed*.5+rand())%1);const rr=r+rise*b.h*.16*f.bass*2;const x=cx+Math.cos(a)*rr,y=cy+Math.sin(a)*rr-rise*b.h*.14;const s=(1-rise)*7*p.size*(0.6+f.bass+f.hit*.5);const g=ctx.createRadialGradient(x,y,0,x,y,s*2.4);g.addColorStop(0,rgba(p.colors[2]||'#fde68a',.85));g.addColorStop(.5,rgba(p.colors[0],.55));g.addColorStop(1,rgba(p.colors[0],0));ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,s*2.4,0,7);ctx.fill();}ctx.restore();}
function ovMeteor(ctx,b,p,f,t){const rand=seededRand(55);ctx.save();ctx.lineCap='round';for(let i=0;i<4;i++){const ph=((t*.13*p.speed+i*.27+seededRand(i*3+1)()*.2)%1);if(ph>.22)continue;const x=b.x+b.w*(.15+ph*1.4*(i%2?-.5:.9)),y=b.y+b.h*(.08+ph*.7);const g=ctx.createLinearGradient(x,y,x-90,y-36);g.addColorStop(0,rgba(p.colors[0],.95));g.addColorStop(1,rgba(p.colors[0],0));ctx.strokeStyle=g;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-90,y-36);ctx.stroke();}ctx.restore();}
function ovDust(ctx,b,p,f,t){const rand=seededRand(2024);ctx.save();ctx.fillStyle=rgba(p.colors[0],.5);for(let i=0;i<p.count;i++){const x=b.x+((rand()+t*.002*p.speed)%1)*b.w,y=b.y+((rand()+Math.sin(t*.3+i)*.004)%1)*b.h;ctx.globalAlpha=.15+rand()*.4;ctx.fillRect(x,y,1.1,1.1);}ctx.restore();}
function ovRipple(ctx,b,p,f,t){ctx.save();const {cx,cy}=circleCenter(b,{radius:p.radius});for(let i=0;i<4;i++){const u=((t*.45*p.speed+i*.25)%1);ctx.globalAlpha=(1-u)*(.25+f.hit*.7);ctx.strokeStyle=p.colors[i%3];ctx.lineWidth=2;ctx.beginPath();ctx.arc(cx,cy,10+u*Math.min(b.w,b.h)*p.radius*1.7*(0.7+f.bass*.5),0,7);ctx.stroke();}ctx.restore();}
function ovPortal(ctx,b,p,f,t){const {cx,cy,r}=circleCenter(b,{radius:p.radius});ctx.save();ctx.shadowColor=p.colors[0];ctx.shadowBlur=18*p.glow;for(let k=0;k<3;k++){ctx.strokeStyle=p.colors[(k+ (Math.floor(t*2)%3))%3];ctx.lineWidth=2.5;ctx.setLineDash([26,14]);ctx.lineDashOffset=t*60*(k%2?-1:1)*p.speed;ctx.beginPath();ctx.arc(cx,cy,r*(.55+k*.3)*(1+f.bass*.08),t*.3*k,t*.3*k+4.4);ctx.stroke();}ctx.setLineDash([]);ctx.restore();}
function ovSmoke(ctx,b,p,f,t){const rand=seededRand(64);ctx.save();for(let i=0;i<p.count;i++){const x=b.x+((rand()+t*.01*p.speed)%1)*b.w,y=b.y+b.h*(.3+rand()*.6)+Math.sin(t*.4+i)*8;const R=(40+rand()*90)*p.size;const g=ctx.createRadialGradient(x,y,0,x,y,R);g.addColorStop(0,rgba(p.colors[0],.10+f.loud*.08));g.addColorStop(1,rgba(p.colors[0],0));ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,R,0,7);ctx.fill();}ctx.restore();}
function ovLightLeak(ctx,b,p,f,t){ctx.save();ctx.globalCompositeOperation='screen';const x=b.x+b.w*(.5+.35*Math.sin(t*.23)),y=b.y+b.h*.1;const R=b.w*.55*p.size*(0.8+f.high*.4);const g=ctx.createRadialGradient(x,y,0,x,y,R);g.addColorStop(0,rgba(p.colors[0],.4));g.addColorStop(.5,rgba(p.colors[1]||p.colors[0],.16));g.addColorStop(1,rgba(p.colors[0],0));ctx.fillStyle=g;ctx.fillRect(b.x,b.y,b.w,b.h);ctx.restore();}
function ovRoad(ctx,b,p,f,t){ // night road to striped sun (also used by drive-ish templates)
  const hor=b.y+b.h*.6;ctx.save();
  const cx=b.cx,R=Math.min(b.w,b.h)*.21;
  const g=makeGrad(ctx,0,hor-R,0,hor+R,[p.colors[0],p.colors[1]||'#facc15']);ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,hor-R*.12,R,0,7);ctx.fill();
  ctx.fillStyle='rgba(5,1,15,.92)';for(let i=0;i<4;i++)ctx.fillRect(cx-R,hor+i*R*.13,R*2,R*(.028+i*.014));
  ctx.fillStyle='#070612';ctx.beginPath();ctx.moveTo(cx-b.w*.03,hor);ctx.lineTo(cx+b.w*.03,hor);ctx.lineTo(cx+b.w*.32,b.y+b.h);ctx.lineTo(cx-b.w*.32,b.y+b.h);ctx.closePath();ctx.fill();
  ctx.strokeStyle=p.colors[0];ctx.shadowColor=p.colors[0];ctx.shadowBlur=10;ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(cx-b.w*.03,hor);ctx.lineTo(cx-b.w*.32,b.y+b.h);ctx.stroke();
  ctx.beginPath();ctx.moveTo(cx+b.w*.03,hor);ctx.lineTo(cx+b.w*.32,b.y+b.h);ctx.stroke();
  ctx.setLineDash([18,22]);ctx.lineDashOffset=-t*170*p.speed;ctx.beginPath();ctx.moveTo(cx,hor);ctx.lineTo(cx,b.y+b.h);ctx.stroke();ctx.setLineDash([]);ctx.restore();
}
function ovTimecode(ctx,b,p,f,t,api,clip){
  // Music-timeline timecode: undo this clip's own speed so the counter
  // always follows the song position, counting up or down over its length.
  const sp=clip&&clip.speed?clip.speed:1;
  const tt=clip?clip.start+(t-clip.start)/sp:t;
  const dur=(api&&api.duration!=null)?api.duration:Math.max(tt,0);
  const val=(p.mode==='down')?Math.max(0,dur-tt):Math.max(0,tt);
  const fmt=p.format||'cs';
  const pad=(n,l)=>String(Math.floor(n)).padStart(l||2,'0');
  let txt;
  if(fmt==='frames'){txt=pad(Math.floor(val/3600))+':'+pad(Math.floor(val/60)%60)+':'+pad(Math.floor(val)%60)+':'+pad(Math.floor((val%1)*30));}
  else if(fmt==='sec'){txt=pad(Math.floor(val/60))+':'+pad(Math.floor(val)%60);}
  else if(fmt==='raw'){txt=val.toFixed(2)+'s';}
  else{txt=pad(Math.floor(val/60))+':'+pad(Math.floor(val)%60)+'.'+pad(Math.floor((val%1)*100));}
  const size=Math.max(1,b.h*(p.size||50)/100);
  ctx.save();
  ctx.font=`700 ${size}px Inter,sans-serif`;
  ctx.textAlign=p.align||'center';ctx.textBaseline='alphabetic';
  ctx.fillStyle=(p.colors&&p.colors[0])||'#ffffff';
  if(p.glow){ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=18*p.glow;}
  const lx=p.align==='left'?b.x+b.w*.04:p.align==='right'?b.x+b.w*.96:b.cx;
  const mm=ctx.measureText(txt), asc=mm.actualBoundingBoxAscent||size*.8, desc=mm.actualBoundingBoxDescent||0;
  ctx.fillText(txt,lx,b.cy+(asc-desc)/2);
  ctx.restore();
}
const OVERLAYS={
  starfield:{label:'Starfield',params:[{k:'count',label:'Density',type:'range',min:20,max:400,step:5,def:160},P.speed,P.glow,P.glowSize,P.react,P.colors],draw:ovStarfield},
  motes:{label:'Drifting motes',params:[{k:'mode',label:'Mode',type:'select',def:'motes',options:[['motes','Drifting motes'],['snow','Snowfall']]},{k:'count',label:'Count',type:'range',min:10,max:220,step:5,def:70},P.size,P.speed,P.react,P.colors],draw:ovMotes},
  bokeh:{label:'Bokeh lights',params:[{k:'count',label:'Count',type:'range',min:4,max:40,step:1,def:14},P.size,P.react,P.colors],draw:ovBokeh},
  nebula:{label:'Nebula',params:[P.size,P.react,P.colors],draw:ovNebula},
  aurora:{label:'Aurora',params:[P.speed,P.react,{k:'height',label:'Height',type:'range',min:.2,max:1,step:.05,def:.6},P.colors],draw:ovAurora},
  beams:{label:'Stage beams',params:[P.speed,P.react,P.colors],draw:ovBeams},
  flame:{label:'Flame ring',params:[{k:'count',label:'Count',type:'range',min:20,max:240,step:5,def:110},P.radius,P.size,P.speed,P.react,P.colors],draw:ovFlame},
  meteor:{label:'Meteors',params:[P.speed,P.react,P.colors],draw:ovMeteor},
  dust:{label:'Film dust',params:[{k:'count',label:'Count',type:'range',min:20,max:500,step:10,def:220},P.speed,P.colors],draw:ovDust},
  ripple:{label:'Ripples',params:[P.radius,P.speed,P.react,P.colors],draw:ovRipple},
  portal:{label:'Portal',params:[P.radius,P.speed,P.glow,P.glowSize,P.react,P.colors],draw:ovPortal},
  smoke:{label:'Smoke',params:[{k:'count',label:'Count',type:'range',min:4,max:40,step:1,def:14},P.size,P.speed,P.react,P.colors],draw:ovSmoke},
  lightLeak:{label:'Light leak',params:[P.size,P.react,P.colors],draw:ovLightLeak},
  road:{label:'Night road',params:[P.speed,P.react,P.colors],draw:ovRoad},
  timecode:{label:'Timecode',params:[{k:'mode',label:'Mode',type:'select',def:'up',options:[['up','Count up'],['down','Count down']]},{k:'format',label:'Format',type:'select',def:'cs',options:[['cs','MM:SS.CS'],['sec','MM:SS'],['frames','HH:MM:SS:FF'],['raw','Seconds']]},{k:'size',label:'Text size',type:'range',min:5,max:200,step:1,def:50},P.glow,{k:'align',label:'Align',type:'select',def:'center',options:[['left','Left'],['center','Center'],['right','Right']]},P.colors],draw:ovTimecode},
};

/* ---------------- effects ---------------- */
function fxCopy(ctx,W,H,scratch){scratch.width=W;scratch.height=H;const s=scratch.getContext('2d');s.clearRect(0,0,W,H);s.drawImage(ctx.canvas,0,0);return s;}
const EFFECTS={
  bloom:{label:'Bloom',params:[{k:'strength',label:'Strength',type:'range',min:0,max:2,step:.05,def:.6},{k:'threshold',label:'Threshold',type:'range',min:0,max:1,step:.05,def:.55}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=Math.min(1,p.strength*.6);ctx.filter=`blur(${Math.max(3,W*.008)}px) brightness(${1.45-p.threshold*.55})`;ctx.drawImage(sc,0,0);ctx.restore();}},
  vignette:{label:'Vignette',params:[{k:'amount',label:'Amount',type:'range',min:0,max:1,step:.01,def:.55}],apply(ctx,W,H,p){ctx.save();const g=ctx.createRadialGradient(W/2,H/2,Math.min(W,H)*.42,W/2,H/2,Math.max(W,H)*.72);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,`rgba(0,0,0,${p.amount})`);ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.restore();}},
  filmGrain:{label:'Film grain',params:[{k:'amount',label:'Amount',type:'range',min:0,max:.4,step:.01,def:.1}],apply(ctx,W,H,p,f,t,sc){ctx.save();const tile=makeNoiseTile();ctx.globalAlpha=p.amount;const rnd=seededRand(Math.floor(t*24)+11);const ox=Math.floor(rnd()*128),oy=Math.floor(rnd()*128);for(let x=-ox;x<W;x+=128)for(let y=-oy;y<H;y+=128)ctx.drawImage(tile,x,y);ctx.restore();}},
  scanlines:{label:'Scanlines',params:[{k:'amount',label:'Amount',type:'range',min:0,max:1,step:.05,def:.65}],apply(ctx,W,H,p){ctx.save();ctx.fillStyle=`rgba(0,0,0,${.48*p.amount})`;for(let y=0;y<H;y+=4)ctx.fillRect(0,y,W,1.8);ctx.restore();}},
  glitch:{label:'Glitch',params:[{k:'strength',label:'Strength',type:'range',min:0,max:2,step:.05,def:.7}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);const rnd=seededRand(Math.floor(t*9));ctx.save();for(let i=0;i<7*p.strength;i++){const y=rnd()*H,hh=2+rnd()*16,dx=(rnd()-.5)*46*p.strength;ctx.drawImage(sc,0,y,W,hh,dx,y,W,hh);}ctx.fillStyle='rgba(34,211,238,.18)';ctx.fillRect(0,rnd()*H,W,3);ctx.restore();}},
  rgbShift:{label:'RGB shift',params:[{k:'amount',label:'Amount',type:'range',min:0,max:30,step:1,def:8}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.55;ctx.filter='sepia(1) saturate(6) hue-rotate(-50deg)';ctx.drawImage(sc,p.amount,0);ctx.filter='sepia(1) saturate(6) hue-rotate(170deg)';ctx.drawImage(sc,-p.amount,0);ctx.restore();}},
  pixelate:{label:'Pixelate',params:[{k:'pixelSize',label:'Pixel size',type:'range',min:2,max:28,step:1,def:10}],apply(ctx,W,H,p,f,t,sc){sc.width=Math.max(2,Math.round(W/p.pixelSize));sc.height=Math.max(2,Math.round(H/p.pixelSize));const s=sc.getContext('2d');s.imageSmoothingEnabled=true;s.drawImage(ctx.canvas,0,0,sc.width,sc.height);ctx.save();ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,W,H);ctx.drawImage(sc,0,0,W,H);ctx.restore();}},
  gaussianBlur:{label:'Gaussian blur',params:[{k:'radius',label:'Radius',type:'range',min:0,max:30,step:.5,def:6}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.clearRect(0,0,W,H);ctx.filter=`blur(${p.radius||0}px)`;ctx.drawImage(sc,0,0);ctx.restore();}},
  boxBlur:{label:'Box blur',params:[{k:'radius',label:'Radius',type:'range',min:1,max:30,step:1,def:8}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.clearRect(0,0,W,H);const r=p.radius||8,n=5;ctx.globalAlpha=1/n;for(let i=0;i<n;i++){const o=-r+(2*r*i)/(n-1);ctx.drawImage(sc,o,0);ctx.drawImage(sc,0,o);}ctx.restore();}},
  motionBlur:{label:'Motion blur',params:[{k:'amount',label:'Amount',type:'range',min:0,max:40,step:1,def:14},{k:'angle',label:'Angle',type:'range',min:0,max:180,step:5,def:0}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.clearRect(0,0,W,H);const a=(p.angle||0)*Math.PI/180,amt=p.amount||0,n=9;ctx.globalAlpha=1/n;for(let i=0;i<n;i++){const o=-amt/2+amt*i/(n-1);ctx.drawImage(sc,Math.cos(a)*o,Math.sin(a)*o);}ctx.restore();}},
  zoomBlur:{label:'Zoom blur',params:[{k:'amount',label:'Amount',type:'range',min:0,max:30,step:1,def:12}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.clearRect(0,0,W,H);const cx=W/2,cy=H/2,n=10;ctx.globalAlpha=1/n;for(let i=0;i<n;i++){const u=i/(n-1),scale=1+(p.amount||0)/100*u;ctx.save();ctx.translate(cx,cy);ctx.scale(scale,scale);ctx.translate(-cx,-cy);ctx.drawImage(sc,0,0);ctx.restore();}ctx.restore();}},
  bokehBlur:{label:'Bokeh blur',params:[{k:'radius',label:'Radius',type:'range',min:2,max:40,step:1,def:12}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.clearRect(0,0,W,H);ctx.filter=`blur(${p.radius||0}px) brightness(1.18)`;ctx.drawImage(sc,0,0);ctx.restore();}},
  hueShift:{label:'Hue / saturation',params:[{k:'hue',label:'Hue',type:'range',min:-180,max:180,step:1,def:40},{k:'saturation',label:'Saturation',type:'range',min:0,max:2.4,step:.05,def:1.25}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();ctx.filter=`hue-rotate(${p.hue}deg) saturate(${p.saturation})`;ctx.drawImage(sc,0,0);ctx.restore();}},
  vhs:{label:'VHS / CRT',params:[{k:'amount',label:'Amount',type:'range',min:0,max:2,step:.05,def:.8}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();for(let y=0;y<H;y+=14){const dx=Math.sin(y*.09+t*6)*3*p.amount;ctx.drawImage(sc,0,y,W,14,dx,y,W,14);}ctx.filter='saturate(1.25) contrast(1.08)';ctx.drawImage(sc,0,0);ctx.restore();const ty=((t*70)%(H+120));ctx.fillStyle='rgba(255,255,255,.10)';ctx.fillRect(0,ty,W,26);offNoise(ctx,W,H,p.amount*.5);}},
  liquidWarp:{label:'Liquid warp',params:[{k:'amount',label:'Amount',type:'range',min:0,max:2,step:.05,def:.7}],apply(ctx,W,H,p,f,t,sc){const s=fxCopy(ctx,W,H,sc);ctx.save();const strip=8;for(let y=0;y<H;y+=strip){const dx=Math.sin(y*.015+t*2.4)*16*p.amount*(0.4+f.bass);ctx.drawImage(sc,0,y,W,strip,-dx,y,W,strip);}ctx.restore();}},
  kaleidoscope:{label:'Kaleidoscope',params:[{k:'segments',label:'Segments',type:'range',min:4,max:24,step:2,def:8},{k:'amount',label:'Amount',type:'range',min:0,max:1,step:.05,def:1},{k:'speed',label:'Rotation speed',type:'range',min:-1,max:1,step:.01,def:.12}],apply(ctx,W,H,p,f,t,sc){
    // Proper mandala: the source wedge is tiled around the centre with
    // alternating mirroring, so every seam matches (dihedral symmetry).
    // Even segment counts only (odd counts can't mirror-tile seamlessly).
    fxCopy(ctx,W,H,sc);
    const n=Math.max(2,Math.round((p.segments||8)/2)*2);
    const seg=Math.PI*2/n, R=Math.hypot(W,H)/2;
    const ctr=_kaleiCenter||{x:W/2,y:H/2}; const cx=ctr.x, cy=ctr.y;
    const rot=(p.speed!=null?p.speed:.12)*t;
    const out=_kaleiScratch; out.width=W; out.height=H;
    const o=out.getContext('2d');
    o.clearRect(0,0,W,H);
    for(let i=0;i<n;i++){
      o.save();
      o.beginPath(); o.moveTo(cx,cy); o.arc(cx,cy,R,i*seg+rot,(i+1)*seg+rot); o.closePath(); o.clip();
      o.translate(cx,cy);
      if(i%2===0)o.rotate(i*seg+rot);
      else{o.rotate((i+1)*seg+rot); o.scale(1,-1);}
      o.drawImage(sc,-cx,-cy,W,H);
      o.restore();
    }
    const amt=clamp(p.amount!=null?p.amount:1,0,1);
    ctx.save();
    if(amt>=1)ctx.clearRect(0,0,W,H);
    ctx.globalAlpha=amt;
    ctx.drawImage(out,0,0);
    ctx.restore();
  }},
  colorGrade:{label:'Colour grade',params:[{k:'look',label:'Look',type:'select',def:'tealOrange',options:[['tealOrange','Teal & orange'],['faded','Faded'],['noir','Noir'],['warm','Warm film'],['cool','Cool grey']]},{k:'strength',label:'Strength',type:'range',min:0,max:1.5,step:.05,def:.6}],apply(ctx,W,H,p,f,t,sc){ctx.save();const looks={tealOrange:['rgba(13,148,136,', 'rgba(249,115,22,.18)','contrast(1.08) saturate(1.15)'],faded:['rgba(180,170,150,','rgba(120,110,90,.10)','contrast(.92) brightness(1.08) saturate(.8)'],noir:['rgba(0,0,0,','rgba(60,60,70,.12)','grayscale(1) contrast(1.3)'],warm:['rgba(251,191,36,','rgba(153,27,27,.12)','sepia(.35) saturate(1.2)'],cool:['rgba(56,189,248,','rgba(30,41,59,.15)','saturate(.85) brightness(1.03)']};const L=looks[p.look]||looks.tealOrange;
  const s=fxCopy(ctx,W,H,sc);ctx.filter=L[2];ctx.globalAlpha=p.strength;ctx.drawImage(sc,0,0);ctx.filter='none';ctx.globalAlpha=p.strength;const g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,L[0]+'0.20)');g.addColorStop(1,L[1]);ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.restore();}},
  lightRays:{label:'Light rays',params:[{k:'strength',label:'Strength',type:'range',min:0,max:2,step:.05,def:.8},{k:'length',label:'Ray length',type:'range',min:.2,max:2.2,step:.05,def:1},{k:'threshold',label:'Threshold',type:'range',min:0,max:.95,step:.01,def:.62}],apply(ctx,W,H,p,f,t,sc){
    // Content-aware light leak (Photoshop-style radial rays): only pixels whose
    // LUMINANCE clears the Threshold emit light — mid-tones and saturated dark
    // colours contribute nothing, so the spectrum stays narrow and rays leak
    // only from the picture's real highlights. The thresholded frame is drawn
    // repeatedly scaled about a focal point with additive blending.
    const sctx=fxCopy(ctx,W,H,sc);
    const W2=Math.min(480,Math.max(160,Math.round(W/2))), H2=Math.max(90,Math.round(W2*H/W));
    const mc=_raysThresh, rc=_raysOut;
    mc.width=W2; mc.height=H2;
    const mx=mc.getContext('2d');
    mx.clearRect(0,0,W2,H2);
    mx.drawImage(sc,0,0,W,H,0,0,W2,H2);
    const thr=p.threshold!=null?p.threshold:.62;
    try{
      const img=mx.getImageData(0,0,W2,H2), d=img.data;
      for(let i=0;i<d.length;i+=4){
        const lum=(d[i]*.2126+d[i+1]*.7152+d[i+2]*.0722)/255;
        let a=0;
        if(lum>thr){const x=Math.min(1,(lum-thr)/.22);a=x*x*(3-2*x);} // soft knee above threshold
        d[i]*=a; d[i+1]*=a; d[i+2]*=a; d[i+3]=255;
      }
      mx.putImageData(img,0,0);
    }catch(e){return;}
    rc.width=W2; rc.height=H2;
    const rx=rc.getContext('2d');
    rx.clearRect(0,0,W2,H2);
    rx.globalCompositeOperation='lighter';
    const Fx=W2/2, Fy=H2*.45, steps=16, len=p.length||1;
    for(let i=0;i<steps;i++){
      const u=i/(steps-1), scale=1+u*.38*len;
      rx.globalAlpha=Math.max(0,(0.13*p.strength)*(1-u*.55));
      rx.save(); rx.translate(Fx,Fy); rx.scale(scale,scale); rx.translate(-Fx,-Fy);
      rx.drawImage(mc,0,0);
      rx.restore();
    }
    rx.globalAlpha=1; rx.globalCompositeOperation='source-over';
    ctx.save(); ctx.globalCompositeOperation='screen';
    ctx.globalAlpha=Math.min(1,p.strength*.9);
    ctx.imageSmoothingEnabled=true;
    ctx.drawImage(rc,0,0,W,H);
    ctx.restore();
  }},
};
let _noiseTile=null;
function makeNoiseTile(){if(_noiseTile)return _noiseTile;const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');const img=x.createImageData(128,128);for(let i=0;i<img.data.length;i+=4){const v=Math.random()*255|0;img.data[i]=img.data[i+1]=img.data[i+2]=v;img.data[i+3]=255;}x.putImageData(img,0,0);_noiseTile=c;return c;}
function offNoise(ctx,W,H,amt){ctx.save();ctx.globalAlpha=.10*amt;const tile=makeNoiseTile();for(let x=0;x<W;x+=128)for(let y=0;y<H;y+=128)ctx.drawImage(tile,x,y);ctx.restore();}

/* ---------------- elements ---------------- */
function drawTextEl(ctx,b,p,f,t){
  const lines=(p.text||'Your Title').split('\n');
  // Text size is now in percent units starting at 50 (= 50% of frame height);
  // legacy fractional sizes (<5, e.g. 0.85) are scaled up transparently.
  const szPct=(p.size!=null&&p.size<5)?p.size*100:(p.size||50);
  const size=Math.max(1,b.h*szPct/100*(1+(f.bass||0)*.06*(p.reactivity||0)));
  ctx.save();ctx.textAlign=p.align||'center';ctx.textBaseline='alphabetic';
  ctx.font=`${p.italic?'italic ':''}${p.weight||700} ${size}px "${p.fontFamily||'Inter'}",sans-serif`;
  ctx.fillStyle=p.color||'#ffffff'; if(p.glow) {ctx.shadowColor=p.color;ctx.shadowBlur=22*p.glow;}
  const lh=size*1.22, total=lh*lines.length, y0=b.cy-total/2+lh/2;
  try{ctx.letterSpacing=(p.letterSpacing||0)+'px';}catch(e){}
  lines.forEach((ln,i)=>{
    const lx=p.align==='left'?b.x+b.w*.04: p.align==='right'?b.x+b.w*.96:b.cx;
    // centre the GLYPH BOX in the line, not the em box: offset by the font's
    // actual ascent/descent so the visible text sits dead-centre in the frame
    const m=ctx.measureText(ln);
    const asc=m.actualBoundingBoxAscent||size*.8, desc=m.actualBoundingBoxDescent||0;
    const by=(y0+i*lh)+(asc-desc)/2;
    ctx.fillText(ln,lx,by);
    if(p.underline){
      const tw=m.width;
      const ux=p.align==='left'?lx: p.align==='right'?lx-tw: b.cx-tw/2;
      const uy=by+Math.max(desc,size*.06)+size*.05;
      ctx.save();ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=Math.max(1.5,size*.055);ctx.beginPath();ctx.moveTo(ux,uy);ctx.lineTo(ux+tw,uy);ctx.stroke();ctx.restore();
    }
  });
  ctx.restore();
}
function drawShapeEl(ctx,b,p,f,t){
  const s=1+f.bass*.12*(p.reactivity||1)* (p.reactScale?1:0);
  const w=b.w*s,h=b.h*s,x=b.cx-w/2,y=b.cy-h/2; ctx.save();
  if(p.gradient){ctx.fillStyle=makeGrad(ctx,x,y,x+w,y+h,p.colors||[p.color||'#38bdf8','#a855f7']);}
  else ctx.fillStyle=p.color||'#38bdf8';
  ctx.globalAlpha=p.opacity!=null?p.opacity:1; if(p.glow){ctx.shadowColor=p.color||p.colors?.[0];ctx.shadowBlur=24*p.glow;}
  ctx.beginPath();
  const r=(p.corner||0)*Math.min(w,h);
  if(p.shape==='circle')ctx.arc(b.cx,b.cy,Math.min(w,h)/2,0,7);
  else if(p.shape==='ellipse')ctx.ellipse(b.cx,b.cy,w/2,h/2,0,0,7);
  else ctx.roundRect(x,y,w,h,[r,r,r,r]);
  ctx.fill();ctx.restore();
}
function drawImageEl(ctx,b,p,f,t,api,clip){
  const img=api.image(clip); ctx.save(); ctx.globalAlpha=p.opacity!=null?p.opacity:1;
  const scale=1+f.bass*.09*(p.reactivity||0);
  const w=b.w*scale,h=b.h*scale,x=b.cx-w/2,y=b.cy-h/2;
  let drawnRect=null;
  ctx.beginPath();const r=(p.corner||0)*Math.min(w,h);ctx.roundRect(x,y,w,h,[r,r,r,r]);ctx.clip();
  if(img){let dw=w,dh=h,dx=x,dy=y;const iw=img.videoWidth||img.width, ih=img.videoHeight||img.height;const ir=iw&&ih?iw/ih:1, br=w/h;
    if(p.fit==='cover'){if(ir>br){dh=h;dw=h*ir;}else{dw=w;dh=w/ir;}dx=x+(w-dw)/2;dy=y+(h-dh)/2;}
    else if(p.fit==='contain'){if(ir>br){dw=w;dh=w/ir;}else{dh=h;dw=h*ir;}dx=x+(w-dw)/2;dy=y+(h-dh)/2;}
    ctx.drawImage(img,dx,dy,dw,dh);drawnRect={x:dx,y:dy,w:dw,h:dh};}
  else{const g=makeGrad(ctx,x,y,x+w,y+h,p.colors||['#27272a','#e9d5ff']);ctx.fillStyle=g;ctx.fillRect(x,y,w,h);ctx.fillStyle='rgba(255,255,255,.85)';ctx.font=`600 ${Math.min(w,h)*.09}px Inter`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('Cover art',b.cx,b.cy);}
  ctx.restore();
  // Mirror under the picture (same treatment as the orb): flipped,
  // perspective-compressed skewed copy fading below the frame, value-driven
  // (mirrorLen 0 = off), counter-rotated so it stays put when the layer rotates.
  const mLenP=clamp(p.mirrorLen!=null?p.mirrorLen:0,0,1);
  if(img&&drawnRect&&clip&&clip.type==='image'&&mLenP>0){
    try{
      const topY=y+h, bandH=h*mLenP, bandW=w, offX=b.cx-bandW/2;
      const scratchW=bandW*1.5, scratchOffX=b.cx-scratchW/2; // wider canvas so the skew doesn't clip the right edge
      _orbScratch.width=Math.max(2,Math.ceil(scratchW));_orbScratch.height=Math.max(2,Math.ceil(bandH));
      const sctx=_orbScratch.getContext('2d');
      sctx.clearRect(0,0,_orbScratch.width,_orbScratch.height);
      sctx.save();
      sctx.translate(-scratchOffX,-topY);
      // footprint follows the picture's own rounded shape (mirrored frame),
      // then the shallow ellipse taper — same treatment as the orb shapes
      sctx.beginPath();sctx.roundRect(x,topY,w,2*h,r);sctx.clip();
      sctx.beginPath();sctx.ellipse(b.cx,topY,bandW/2,bandH,0,0,7);sctx.clip();
      const comp=Math.max(.12,mLenP/2);
      sctx.translate(b.cx,topY);sctx.transform(1,0,-.18,-comp,0,0);sctx.translate(-b.cx,-topY);
      try{sctx.filter=`blur(${clamp(p.mirrorBlur!=null?p.mirrorBlur:5,0,20)}px)`;}catch(e){}
      sctx.drawImage(img,drawnRect.x,drawnRect.y,drawnRect.w,drawnRect.h);
      try{sctx.filter='none';}catch(e){}
      sctx.fillStyle='rgba(0,0,0,.08)';sctx.fillRect(scratchOffX,topY,scratchW,bandH);
      sctx.restore();
      sctx.globalCompositeOperation='destination-in';
      const mOpP=clamp(p.mirrorOpacity!=null?p.mirrorOpacity:.8,0,1);
      const fg=sctx.createLinearGradient(0,0,0,bandH);
      fg.addColorStop(0,`rgba(0,0,0,${(.78*mOpP).toFixed(3)})`);fg.addColorStop(.55,`rgba(0,0,0,${(.38*mOpP).toFixed(3)})`);fg.addColorStop(1,'rgba(0,0,0,0)');
      sctx.fillStyle=fg;sctx.fillRect(0,0,_orbScratch.width,_orbScratch.height);
      sctx.globalCompositeOperation='source-over';
      ctx.save();
      let totalRotP=(clip.rotation)||0;
      try{
        const sp3=(clip&&clip.speed)?clip.speed:1;
        const tt3=clip?clip.start+(t-clip.start)/sp3:t;
        const mm3=motionMods(clip,tt3,100,100,api); if(mm3&&mm3.drot)totalRotP+=mm3.drot;
        const mods3=rxMods(clip,f,tt3,api); if(mods3&&mods3.rot)totalRotP+=mods3.rot;
      }catch(e){}
      const rotRad=totalRotP*Math.PI/180;
      if(rotRad){ctx.translate(b.cx,b.cy);ctx.rotate(-rotRad);ctx.translate(-b.cx,-b.cy);}
      ctx.drawImage(_orbScratch,scratchOffX,topY);
      const cg=ctx.createLinearGradient(b.cx-bandW*.35,0,b.cx+bandW*.35,0);
      cg.addColorStop(0,'rgba(255,255,255,0)');cg.addColorStop(.5,`rgba(255,255,255,${(.22*mOpP).toFixed(3)})`);cg.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=cg;ctx.fillRect(b.cx-bandW*.35,topY-1,bandW*.7,Math.max(2,h*.012));
      ctx.restore();
    }catch(e){}
  }
}
function drawLyricsEl(ctx,b,p,f,t,cues,now){
  const active=cues.find(c=>now>=c.start&&now<c.end)||cues[cues.length-1];
  ctx.save();ctx.textAlign='center';ctx.textBaseline='alphabetic';
  const drawLine=(txt,cy,size,color,alpha)=>{ctx.globalAlpha=alpha;ctx.font=`${p.weight||800} ${size}px "${p.fontFamily||'Inter'}",sans-serif`;if(p.glow){ctx.shadowColor=p.color;ctx.shadowBlur=18*p.glow;}ctx.fillStyle=color;const mm=ctx.measureText(txt);const asc=mm.actualBoundingBoxAscent||size*.8,desc=mm.actualBoundingBoxDescent||0;const by=cy+(asc-desc)/2;ctx.fillText(txt,W_text(b,txt,size,p.fontFamily),by);return {by,desc};};
  function W_text(box,txt,size,fam){return box.cx;}
  if(active){const size=b.h*p.size; const info=drawLine(active.text,b.cy,size,p.color||'#fff',1);
    const u=clamp((now-active.start)/Math.max(.1,active.end-active.start),0,1);
    ctx.globalAlpha=1;ctx.fillStyle=p.color||'#fff';const wdt=ctx.measureText(active.text).width;ctx.fillRect(b.cx-wdt/2,info.by+Math.max(info.desc,size*.08)+size*.12,wdt*u,Math.max(2,size*.07));}
  ctx.restore();
}
const ELEMENT_TYPES={
  text:{label:'Text',draw:drawTextEl},
  image:{label:'Cover art / picture',draw:drawImageEl},
  video:{label:'Video',draw:drawImageEl},
  shape:{label:'Shape',draw:drawShapeEl},
  logo:{label:'Logo',draw:(ctx,b,p,f,t,api,clip)=>{drawShapeEl(ctx,b,{...p,shape:'circle',color:p.color||'#0ea5e9',gradient:false,corner:0},f,t);ctx.save();const lsz=(p.size!=null&&p.size<5)?p.size*100:(p.size||50);const lszPx=b.h*lsz/100*1.1;ctx.font=`${p.italic?'italic ':''}800 ${lszPx}px "${p.fontFamily||'Inter'}"`;ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillStyle=p.textColor||'#fff';const _lm=ctx.measureText(p.text||'WM');const _asc=_lm.actualBoundingBoxAscent||lszPx*.8,_desc=_lm.actualBoundingBoxDescent||0;const _by=b.cy+b.h*.02+(_asc-_desc)/2;ctx.fillText(p.text||'WM',b.cx,_by);if(p.underline){const tw=_lm.width;const uyy=_by+Math.max(_desc,lszPx*.06)+lszPx*.05;ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=Math.max(1.5,lszPx*.055);ctx.beginPath();ctx.moveTo(b.cx-tw/2,uyy);ctx.lineTo(b.cx+tw/2,uyy);ctx.stroke();}ctx.restore();}},
};

/* ---------------- scene ---------------- */
function clipBox(clip,W,H){const fr=clip.frame||{x:0,y:0,w:1,h:1};const x=fr.x*W,y=fr.y*H,w=fr.w*W,h=fr.h*H;return {x,y,w,h,cx:x+w/2,cy:y+h/2};}
function drawBackground(ctx,W,H,bg){
  if(!bg||!bg.colors||!bg.colors.length){ctx.fillStyle='#05060a';ctx.fillRect(0,0,W,H);return;}
  let g;
  if(bg.direction==='radial'){g=ctx.createRadialGradient(W/2,H/2,10,W/2,H/2,Math.max(W,H)*.75);}
  else if(bg.direction==='to-right'){g=ctx.createLinearGradient(0,0,W,0);}
  else if(bg.direction==='diagonal'){g=ctx.createLinearGradient(0,0,W,H);}
  else g=ctx.createLinearGradient(0,0,0,H);
  bg.colors.forEach((c,i)=>g.addColorStop(bg.colors.length===1?0:i/(bg.colors.length-1),validColor(c)?c:'#111827'));
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
}
const _scratch=document.createElement('canvas');
const _kaleiScratch=document.createElement('canvas');
let _kaleiCenter=null; // set by drawScene for layer-linked kaleidoscope (its layer's centre)
const _layerScratch=document.createElement('canvas');
const _orbScratch=document.createElement('canvas');
const _orbSnapScratch=document.createElement('canvas');
const _maskScratch=document.createElement('canvas');
function fxMaskBlur(type,params){
  params=params||{};
  switch(type){
    case 'gaussianBlur': case 'bokehBlur': return params.radius||0;
    case 'bloom': return 12;
    case 'pixelate': return params.pixelSize||4;
    case 'boxBlur': return params.radius||6;
    case 'motionBlur': case 'zoomBlur': return params.amount||6;
    default: return 2.5;
  }
}
const _raysThresh=document.createElement('canvas');
const _raysOut=document.createElement('canvas');
/* ---- per-layer property reactions (scale/opacity/rotation/offsetX/offsetY
   driven by a followed audio signal, with envelope attack/decay, threshold,
   curve, invert and pulse repeats; state is live for the inspector meters) ---- */
const _rxState=new Map();
const RX_PULSE_FEATURES=['beat','hit','kick','snare','hat'];
function rxRawValue(fr,rx,t){
  switch(rx.feature){
    case 'beat': {const bpm=fr.bpm||124, ph=((t*bpm/60)%1+1)%1, bn=Math.floor(t*bpm/60); return Math.exp(-ph*6)*(bn%4===0?1:.72);}
    case 'hit': return fr.hit||0;
    case 'kick': return fr.kick||0;
    case 'snare': return fr.snare||0;
    case 'hat': return fr.hat||0;
    case 'bass': return fr.bass||0;
    case 'mids': return fr.mid||0;
    case 'highs': return fr.high||0;
    default: return fr.loud||0;
  }
}
function rxShape(v,rx){
  const thr=rx.threshold||0;
  v=clamp((v-thr)/Math.max(.001,1-thr),0,1);
  switch(rx.curve){
    case 'easeIn': v=v*v; break;
    case 'easeOut': v=1-(1-v)*(1-v); break;
    case 'easeInOut': v=v<.5?2*v*v:1-Math.pow(-2*v+2,2)/2; break;
    case 'exp': v=Math.pow(v,2.2); break;
  }
  if(rx.invert)v=1-v;
  return v;
}
function rxValue(rx,raw,t){
  let st=_rxState.get(rx.id);
  if(!st){st={env:0,lastT:null,prevRaw:0,triggers:[],meter:0};_rxState.set(rx.id,st);}
  const dt=st.lastT==null?999:t-st.lastT;
  if(dt<0||dt>0.5){st.env=raw;st.lastT=t;st.prevRaw=raw;st.triggers.length=0;}
  else{
    const aMs=rx.attackMs||0, dMs=rx.decayMs!=null?rx.decayMs:180;
    const coeff=raw>st.env?(aMs<=0?1:1-Math.exp(-dt*1000/aMs)):(dMs<=0?1:1-Math.exp(-dt*1000/Math.max(1,dMs)));
    st.env+=(raw-st.env)*coeff;
    st.lastT=t;
    if(RX_PULSE_FEATURES.includes(rx.feature)){
      if(st.prevRaw<.55&&raw>=.55)st.triggers.push(t);
      while(st.triggers.length&&t-st.triggers[0]>3)st.triggers.shift();
    }
    st.prevRaw=raw;
  }
  let v=st.env;
  if(rx.repeat>0&&RX_PULSE_FEATURES.includes(rx.feature)&&st.triggers.length){
    const aS=(rx.attackMs||0)/1000, dS=Math.max(.02,(rx.decayMs!=null?rx.decayMs:180)/1000);
    for(const tau of st.triggers)for(let k=1;k<=rx.repeat;k++){
      const d2=t-(tau+k*(aS+dS)); if(d2<0)continue;
      const shape=d2<aS?(aS>0?d2/aS:1):Math.exp(-(d2-aS)/Math.max(.02,dS/3));
      v=Math.max(v,shape*Math.pow(.65,k)*Math.min(1,raw+.3));
    }
  }
  v=rxShape(v,rx);
  st.meter=v; st.signal=v; // signal = shaped followed envelope (amount-independent, for the spectrum view)
  return v;
}
/* Which parameter of each effect an "Effect amount" reaction modulates */
const FX_PRIMARY={vignette:'amount',filmGrain:'amount',scanlines:'amount',vhs:'amount',liquidWarp:'amount',motionBlur:'amount',zoomBlur:'amount',bloom:'strength',rgbShift:'amount',pixelate:'pixelSize',gaussianBlur:'radius',boxBlur:'radius',bokehBlur:'radius',hueShift:'saturation',kaleidoscope:'amount',colorGrade:'strength',lightRays:'strength',glitch:'strength'};
/* Auto Sync effects (applies to EVERY effect, no per-effect checking):
   normally an effect's internal time is the playhead clock, so animated
   effects (glitch slices, grain flicker, VHS wobble/tracking bar, liquid
   warp) keep moving on their own. With audioDriven on, the effect instead
   runs on an AUDIO CLOCK: phase += dt * signal * 1.35, where signal is the
   transient envelope (hit/kick, mostly) plus a little loudness. Silence ->
   signal ~0 -> the clock (and therefore the effect's movement) freezes;
   a hit -> the clock jumps and the movement steps with the sound. The main
   parameter is also gated by the same envelope (0.3 in silence .. 1.0 on a
   hit) so every effect — animated or static — visibly follows the sound. */
const _fxAudioClock=new Map();
function fxAudioSignal(frame){
  if(!frame)return 0;
  return clamp(Math.max(frame.hit||0,frame.kick||0)*.9+(frame.loud||0)*.35,0,1.3);
}
function fxAudioTime(id,t,frame){
  const key=id||'fx';
  let st=_fxAudioClock.get(key);
  if(!st){st={phase:t,lastT:t};_fxAudioClock.set(key,st);return st.phase;}
  const dt=t-st.lastT;
  if(dt<0||dt>0.5){st.phase=t;st.lastT=t;return st.phase;} // seek/scrub/thumbnail: reseed
  if(dt>0)st.phase+=dt*fxAudioSignal(frame)*1.35;
  st.lastT=t;
  return st.phase;
}
function fxAudioGate(frame){return .3+.7*clamp(fxAudioSignal(frame),0,1);}
function rxMods(clip,frame,t,api){
  const mods={scale:1,opacity:1,rot:0,dx:0,dy:0,fxScale:null,blendV:null,internalAmount:null};
  const grpRx=(clip.groupId&&api&&api.groups)?(((api.groups.find(g=>g.id===clip.groupId)||{}).reactions)||[]):[];
  const list=[...(clip.reactions||[]),...grpRx].filter(r=>r.enabled);
  for(const rx of list){
    const fr=api.frameFor?api.frameFor({react:{source:rx.source,feature:'loudness',amount:1}},frame):frame;
    const v=rxValue(rx,rxRawValue(fr,rx,t),t);
    const a=rx.amount!=null?rx.amount:1;
    // Destination: the reaction's own Modulates property, plus optional
    // Advanced drives — linked effects' main parameter and/or blend strength
    const effTarget=rx.scope==='effect'?'fxAmount':rx.scope==='blend'?'blend':rx.target;
    switch(effTarget){
      case 'scale': mods.scale*=Math.max(.05,1+(v-.2)*a*.6); break;
      case 'opacity': mods.opacity*=clamp(1-(1-v)*a*.85,.03,1); break;
      case 'rotation': mods.rot+=v*a*45; break;
      case 'offsetX': mods.dx+=v*a*.07; break;
      case 'offsetY': mods.dy+=v*a*.07; break;
      case 'fxAmount': mods.fxScale=(mods.fxScale==null?1:mods.fxScale)*(1+(v-.3)*a); break;
      case 'blend': mods.blendV=Math.max(mods.blendV||0,clamp(v*a,0,1)); break;
      case 'internal':
        // Drives the renderer's own motion: the followed signal (through this
        // reaction's envelope) scales how strongly the analysis frame moves it.
        // First enabled internal reaction wins.
        if(mods.internalAmount==null)mods.internalAmount=a*(0.15+0.85*v);
        break;
    }
    if(rx.fxDrive)mods.fxScale=(mods.fxScale==null?1:mods.fxScale)*(1+(v-.3)*a);
    if(rx.blendDrive)mods.blendV=Math.max(mods.blendV||0,clamp(v*a,0,1));
    // meter shows the reaction's OUTPUT strength (signal × Amount), so moving
    // the Amount slider visibly moves the bar even when the signal is steady
    const st=_rxState.get(rx.id); if(st)st.meter=clamp(v*a,0,1);
  }
  // Auto Sync blend (per-layer switch in the blend menu): blend strength
  // follows the same hit envelope as auto sync effects — silence means
  // Normal (strength 0), a hit means the chosen blend mode at full strength.
  // Shares mods.blendV with the "Blend mode" reaction scope; strongest wins.
  if(clip.blendAudioDriven){
    const fr=api.frameFor?api.frameFor(clip,frame):frame;
    mods.blendV=Math.max(mods.blendV||0,clamp(fxAudioSignal(fr),0,1));
  }
  return mods;
}
/* ---- entrance / exit motion (per-layer clip.motionIn / clip.motionOut):
   type slide|fade|bump|pop|zigzag; dir left|right|top|bottom = the side it
   comes FROM (entrance) / leaves TO (exit); dist = travel distance as a
   fraction of canvas width/height; delay = seconds to wait after the clip
   starts (entrance) or before the exit begins (exit); dur = seconds the
   motion itself takes. Pure function of t, so preview/export/scrub agree. */
const _easeOutCubic=p=>1-Math.pow(1-clamp(p,0,1),3);
const _easeInCubic=p=>{p=clamp(p,0,1);return p*p*p;};
const _easeInOut=p=>{p=clamp(p,0,1);return p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;};
const _easeOutBack=(p,s)=>{p=clamp(p,0,1);s=s||1.70158;const u=p-1;return 1+(s+1)*u*u*u+s*u*u;};
const _easeInBack=(p,s)=>{p=clamp(p,0,1);s=s||1.70158;return (s+1)*p*p*p-s*p*p;};
const _easeOutBounce=x=>{x=clamp(x,0,1);const n1=7.5625,d1=2.75;if(x<1/d1)return n1*x*x;if(x<2/d1)return n1*(x-=1.5/d1)*x+.75;if(x<2.5/d1)return n1*(x-=2.25/d1)*x+.9375;return n1*(x-=2.625/d1)*x+.984375;};
const _easeOutElastic=x=>{x=clamp(x,0,1);if(x===0||x===1)return x;const c4=(2*Math.PI)/3;return Math.pow(2,-10*x)*Math.sin((x*10-.75)*c4)+1;};
function _bezierEase(p,x1,y1,x2,y2){
  if(p<=0)return 0; if(p>=1)return 1;
  let t=p;
  for(let i=0;i<10;i++){
    const mt=1-t;
    const x=3*mt*mt*t*x1+3*mt*t*t*x2+t*t*t;
    const dx=3*mt*mt*x1+6*mt*t*(x2-x1)+3*t*t*(1-x2);
    const err=x-p; if(Math.abs(err)<1e-4)break;
    t=clamp(t-err/(dx||1e-6),0,1);
  }
  const mt=1-t;
  return 3*mt*mt*t*y1+3*mt*t*t*y2+t*t*t;
}
/* Easing curves: easeOut (fast start, soft arrival), easeIn (slow start,
   accelerating), easeInOut (both ends soft), linear, hold (stepped: value
   stays put until the end, then jumps — the classic hold keyframe) and
   custom cubic-bezier (fixed x anchors .25/.75, Y1/Y2 adjustable). */
function motionEase(p,name,m){
  p=clamp(p,0,1);
  switch(name){
    case 'linear': return p;
    case 'hold': return p>=1?1:0;
    case 'easeIn': return _easeInCubic(p);
    case 'easeInOut': return _easeInOut(p);
    case 'custom': return _bezierEase(p,m&&m.bx1!=null?m.bx1:.25,m&&m.by1!=null?m.by1:.35,m&&m.bx2!=null?m.bx2:.75,m&&m.by2!=null?m.by2:.65);
    default: return _easeOutCubic(p);
  }
}
/* Position offset (canvas fractions) of a motion at raw progress pp.
   Shared by motionMods (rendering) and the motion-path previews. */
function motionOffsetAt(m,isIn,pp){
  if(!m||!m.type)return [0,0];
  const dist=m.dist!=null?m.dist:.35;
  const dir=m.dir||'left';
  const DV={'left':[-1,0],'right':[1,0],'top':[0,-1],'bottom':[0,1],'top-left':[-.7071,-.7071],'top-right':[.7071,-.7071],'bottom-left':[-.7071,.7071],'bottom-right':[.7071,.7071]};
  const dv=DV[dir]||[-1,0]; const vx=dv[0], vy=dv[1];
  // Hand-placed path points (dragged on the canvas) override dir+dist:
  // startDx/startDy = entrance origin, endDx/endDy = exit destination,
  // ctrlDx/ctrlDy = arc control point — all offsets from the object centre
  // as canvas fractions.
  const startVec=m.startDx!=null?[m.startDx,m.startDy||0]:[vx*dist,vy*dist];
  const endVec=m.endDx!=null?[m.endDx,m.endDy||0]:[vx*dist,vy*dist];
  const bow=m.curve!=null?m.curve:.5;
  const ctrlVec=m.ctrlDx!=null?[m.ctrlDx,m.ctrlDy||0]:[-vy*bow*dist,vx*bow*dist];
  const easeName=m.ease||(isIn?'easeOut':'easeIn');
  const qq=motionEase(pp,easeName,m);
  const ant=m.ant||0;
  const ak=(ant>0&&pp>0&&pp<1)?Math.sin(clamp(pp/.3,0,1)*Math.PI)*ant:0;
  const antSign=isIn?1:-1;
  const V=isIn?startVec:endVec;
  switch(m.type){
    case 'slide': {const k=(isIn?1-qq:qq)+antSign*ak; return [V[0]*k,V[1]*k];}
    case 'bump': {
      const sBack=m.over!=null?m.over:1.7;
      const b=isIn?_easeOutBack(qq,sBack):_easeInBack(qq,sBack);
      const k=(isIn?1-b:b)+antSign*ak; return [V[0]*k,V[1]*k];
    }
    case 'zigzag': {
      const along=(isIn?1-qq:qq)+antSign*ak;
      const len=Math.hypot(V[0],V[1])||dist||1;
      // smooth sway: bell envelope (zero slope at both ends) x 1.5 waves —
      // no kinks at the start/end like the old linear-decay sine.
      const sway=Math.sin(pp*Math.PI)*Math.sin(pp*Math.PI*3)*len*.32;
      const perp=Math.abs(V[0])>=Math.abs(V[1])?[0,1]:[1,0];
      return [V[0]*along+perp[0]*sway,V[1]*along+perp[1]*sway];
    }
    case 'arc': {
      const P0=isIn?startVec:[0,0];
      const P2=isIn?[0,0]:endVec;
      const P1=ctrlVec;
      const u=1-qq;
      return [u*u*P0[0]+2*u*qq*P1[0]+qq*qq*P2[0]+V[0]*antSign*ak,
              u*u*P0[1]+2*u*qq*P1[1]+qq*qq*P2[1]+V[1]*antSign*ak];
    }
    case 'bounce': {const b=_easeOutBounce(pp); const k=(isIn?1-b:b)+antSign*ak; return [V[0]*k,V[1]*k];}
    case 'elastic': {const e2=_easeOutElastic(pp); const k=(isIn?1-e2:e2)+antSign*ak; return [V[0]*k,V[1]*k];}
    case 'roll': {const k=(isIn?1-qq:qq)+antSign*ak; return [V[0]*k,V[1]*k];}
    case 'drop': {const g=pp*pp; const k=(isIn?1-g:g)+antSign*ak; return [V[0]*k,V[1]*k];}
    case 'float': {
      const e2=_easeInOut(pp); const k=(isIn?1-e2:e2)+antSign*ak;
      const len=Math.hypot(V[0],V[1])||dist;
      const bob=Math.sin(pp*Math.PI*2)*len*.08*(isIn?1-pp:pp);
      const perp=Math.abs(V[0])>=Math.abs(V[1])?[0,1]:[1,0];
      return [V[0]*k+perp[0]*bob,V[1]*k+perp[1]*bob];
    }
    case 'spiral': {
      const a0=Math.atan2(V[1],V[0]);
      const rF=(isIn?1-qq:qq)+antSign*ak;
      const ang=a0+(isIn?1:-1)*pp*Math.PI*3;
      const r=Math.hypot(V[0],V[1])*rF;
      return [Math.cos(ang)*r,Math.sin(ang)*r];
    }
    case 'shake': {const amp=isIn?(1-pp):pp; return [Math.sin(pp*42)*.02*amp,Math.cos(pp*37)*.015*amp];}
    default: return [0,0];
  }
}
function motionMods(clip,t,W,H,api){
  W=W||16; H=H||9;
  const out={dx:0,dy:0,drot:0,scale:1,scaleX:1,scaleY:1,alpha:1,reveal:null,revealCircle:null,morph:null};
  const lt=t-(clip.start||0);
  const apply=(m,isIn,isExtra)=>{
    if(!m||!m.type||m.type==='none'||m.enabled===false)return;
    const delay=m.delay||0, dur=Math.max(.01,m.dur!=null?m.dur:.6), dist=m.dist!=null?m.dist:.35;
    let p;
    if(isIn){
      if(lt<delay){if(!isExtra)out.alpha=0;return;} // primary still waiting: not entered yet (extras just don't apply yet)
      p=clamp((lt-delay)/dur,0,1); if(p>=1)return;
    }else{
      if(!(clip.duration>0))return;
      // Exit always ENDS exactly at the clip end: the delay only stretches the
      // exit earlier (gentler start), it never finishes it before the end.
      const effDur=dur+delay;
      const startOut=clip.duration-effDur;
      if(lt<startOut)return;
      p=clamp((lt-startOut)/effDur,0,1);
    }
    const dir=m.dir||'left';
    const DV={'left':[-1,0],'right':[1,0],'top':[0,-1],'bottom':[0,1],'top-left':[-.7071,-.7071],'top-right':[.7071,-.7071],'bottom-left':[-.7071,.7071],'bottom-right':[.7071,.7071]};
    const dv=DV[dir]||[-1,0]; const vx=dv[0], vy=dv[1];
    const easeName=m.ease||(isIn?'easeOut':'easeIn'); // fast visible start on entrance (no slow fade-in lag)
    const q=motionEase(p,easeName,m);
    // Anticipation: a short pull-back against the travel direction at the
    // very start (crouch before the jump), peaking at 30% of the motion.
    const ant=m.ant||0;
    const antK=(ant>0&&p>0&&p<1)?Math.sin(clamp(p/.3,0,1)*Math.PI)*ant:0;
    const antSign=isIn?1:-1;
    // Position offset at raw progress pp (shared with path previews),
    // sampled ±ε for orient-along-path tangents.
    const offsetAt=(pp)=>motionOffsetAt(m,isIn,pp);
    switch(m.type){
      case 'slide': case 'bump': case 'bounce': case 'elastic': case 'roll': case 'drop': case 'float': case 'spiral': case 'shake': case 'zigzag': case 'arc': {
        const o=offsetAt(p); out.dx+=o[0]; out.dy+=o[1];
        if(m.type==='zigzag'||m.type==='shake'){ // fade in/out over the first/last 30% of the travel
          const ss=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
          out.alpha*=isIn?ss(p/.3):1-ss((p-.7)/.3);
        }
        if(m.type==='roll'&&vx!==0)out.drot+=(isIn?(1-q)*vx*180:q*vx*180);
        if(m.orient&&(m.type==='arc'||m.type==='zigzag'||m.type==='spiral')){
          const e=.02;
          const a=offsetAt(Math.max(0,p-e)), b=offsetAt(Math.min(1,p+e));
          const tang=Math.atan2((b[1]-a[1])*H,(b[0]-a[0])*W);
          const travel=isIn?Math.atan2(-vy*H,-vx*W):Math.atan2(vy*H,vx*W);
          let rel=tang-travel;
          while(rel>Math.PI)rel-=2*Math.PI;
          while(rel<-Math.PI)rel+=2*Math.PI;
          out.drot+=clamp(rel*Math.sin(Math.PI*clamp(p,0,1))*180/Math.PI,-75,75);
        }
        break;
      }
      case 'flip': { // rotate around the axis across the travel direction:
        // left/right flips around the vertical axis (scaleX), top/bottom
        // around the horizontal axis (scaleY); passes edge-on mid-motion.
        const ang=(isIn?(1-q):q)*Math.PI;
        const c=Math.cos(ang);
        if(vx!==0)out.scaleX*=c; else out.scaleY*=c;
        break;
      }
      case 'swing': out.drot+=Math.sin(p*Math.PI*2.2)*30*(isIn?(1-p):p); break;
      case 'spin': out.drot+=isIn?-(1-q)*360:q*360; break;
      case 'sway': {
        out.drot+=Math.sin(p*Math.PI*2)*(isIn?(1-p):p)*14;
        out.alpha*=isIn?clamp(p*2.5,0,1):1-clamp((p-.6)/.4,0,1);
        break;
      }
      case 'tada': {
        const env=isIn?(1-p):p;
        out.scale*=1+Math.sin(p*Math.PI*3)*.12*env;
        out.drot+=Math.sin(p*Math.PI*3)*3*env;
        out.alpha*=isIn?clamp(p*3,0,1):1-clamp((p-.7)/.3,0,1);
        break;
      }
      case 'jello': {
        const env=isIn?(1-p):p;
        const a=Math.sin(p*Math.PI*3)*.22*env;
        out.scaleX*=1+a; out.scaleY*=1-a*.65;
        out.alpha*=isIn?clamp(p*3,0,1):1-clamp((p-.7)/.3,0,1);
        break;
      }
      case 'heartbeat': {
        const pulse=Math.max(0,Math.sin(p*Math.PI*2));
        const env=isIn?(1-p):p;
        out.scale*=1+.14*pulse*env;
        out.alpha*=isIn?clamp(p*3,0,1):1-clamp((p-.7)/.3,0,1);
        break;
      }
      case 'zoom': {
        out.scale*=isIn?.35+.65*q:1-.65*q;
        out.alpha*=clamp(isIn?q:1-q,0,1);
        break;
      }
      case 'center': {
        const f=isIn?q:1-q;
        out.reveal=vx!==0?[.5-f/2,0,.5+f/2,1]:[0,.5-f/2,1,.5+f/2];
        break;
      }
      case 'fade': out.alpha*=clamp(isIn?q:1-q,0,1); break;
      case 'pop': {
        const sBack=m.over!=null?m.over:2.4;
        if(isIn){out.scale*=Math.max(0,_easeOutBack(q,sBack))*(1-.35*antK); out.alpha*=clamp(q*2.5,0,1);}
        else{out.scale*=Math.max(0,1-_easeInCubic(q)); out.alpha*=1-clamp(q*1.5,0,1);}
        break;
      }
      case 'wipe': { // reveal/masking: a moving edge uncovers the object from one side
        const f=isIn?q:1-q; // visible fraction
        if(dir==='right')out.reveal=[1-f,0,1,1];
        else if(dir==='top')out.reveal=[0,0,1,f];
        else if(dir==='bottom')out.reveal=isIn?[0,1-f,1,1]:[0,q,1,1];
        else out.reveal=[0,0,f,1];
        break;
      }
      case 'circle': out.revealCircle=clamp(isIn?q:1-q,0,1); break;
      case 'morph': out.morph=clamp(isIn?q:1-q,0,1); break;
    }
  };
  apply(clip.motionIn,true);
  apply(clip.motionOut,false);
  // additional stacked motions (Anim tab "Additional motions"): each extra
  // entry layers its transform on top; a delayed extra simply doesn't apply
  // yet instead of hiding the clip.
  for(const xm of (clip.extraMotions||[])){
    if(xm.enabled===false)continue;
    apply(xm,xm.slot!=='out',true);
  }
  // group-level extra motions (stored on the group record, applied to every member)
  if(api&&clip.groupId&&api.groups){
    const g=api.groups.find(x=>x.id===clip.groupId);
    for(const xm of (g&&g.extraMotions||[])){
      if(xm.enabled===false)continue;
      apply(xm,xm.slot!=='out',true);
    }
  }
  out.alpha=clamp(out.alpha,0,1);
  if(out.scale<0)out.scale=0;
  return out;
}
/* ---------------- video transitions (transforms between two clips) ----------------
   A transition sits on the CUT between an outgoing clip (fromId) and an
   incoming clip (toId). Its window is centred on the boundary B (midpoint of
   the outgoing end and incoming start): the outgoing clip keeps rendering
   into the second half, the incoming starts in the first half, both driven
   by the same eased progress q. */
/* Core transforms only — direction variants are NOT separate transforms:
   the direction lives on the transition (tr.dir) and is picked in the
   inspector's Movement section. Legacy ids (slideLeft, wipeUp, flipH…)
   from older saves still render via _trNorm below. */
const TRANSITIONS=[
 {id:'crossfade',label:'Dissolve'},
 {id:'fadeBlack',label:'Fade to Black'},
 {id:'fadeWhite',label:'Fade to White'},
 {id:'flash',label:'Flash'},
 {id:'slide',label:'Slide'},
 {id:'push',label:'Push'},
 {id:'zoom',label:'Zoom'},
 {id:'spin',label:'Spin'},
 {id:'roll',label:'Roll'},
 {id:'wipe',label:'Wipe'},
 {id:'circle',label:'Circle Iris'},
 {id:'diamond',label:'Diamond'},
 {id:'barnDoor',label:'Barn Door'},
 {id:'blinds',label:'Blinds'},
 {id:'checker',label:'Checkerboard'},
 {id:'pixelate',label:'Pixel Dissolve'},
 {id:'clock',label:'Clock Wipe'},
 {id:'blurFade',label:'Blur Crossfade'},
 {id:'glitch',label:'Glitch Cut'},
 {id:'ice',label:'Ice Crystals'},
 {id:'diag',label:'Diagonal Scan'},
 {id:'flashBlur',label:'Flash Blur'},
 {id:'glowSlide',label:'Glow Slide'},
 {id:'stretch',label:'Stretch'},
 {id:'grid',label:'Grid'},
 {id:'zoomCut',label:'Zoom Cut'},
 {id:'zoomBlur',label:'Zoom Blur'},
];
const _TR_LEGACY_DIR={slideLeft:['slide','left'],slideRight:['slide','right'],slideUp:['slide','up'],slideDown:['slide','down'],pushLeft:['push','left'],pushRight:['push','right'],pushUp:['push','up'],pushDown:['push','down'],wipeLeft:['wipe','left'],wipeRight:['wipe','right'],wipeUp:['wipe','up'],wipeDown:['wipe','down'],rollLeft:['roll','left'],rollRight:['roll','right'],rollUp:['roll','up'],rollDown:['roll','down'],flipH:['stretch','right'],flipV:['stretch','down'],zoomIn:['zoom','left'],zoomOut:['zoom','left']};
function _trNorm(type,dir){
  const m=_TR_LEGACY_DIR[type];
  if(m)return {core:m[0],dir:dir||m[1]};
  return {core:type,dir:dir||(type==='clock'?'right':'left')};
}
/* Fade-family transitions blend simultaneously (that IS their effect).
   EVERY other transform runs in two SEQUENTIAL phases, uniformly: the
   outgoing clip completes its whole exit animation in the first half
   (diamond shrinks to nothing, slide exits fully, zoom spins out…), then
   the incoming clip completes its entrance in the second half. No
   half-finished animation is ever cut off by the other clip. */
const _TR_SIMULTANEOUS=['crossfade','fadeBlack','fadeWhite','flash','blurFade','flashBlur','zoomCut','glitch']; // zoomBlur is sequential+reverse, not here
function _trEase(q){q=clamp(q,0,1);return q*q*(3-2*q);}
function transitionMod(type,side,q,amt,dir,opts){
  const isIn=side==='in';
  const o={dx:0,dy:0,drot:0,scale:1,scaleX:1,scaleY:1,alpha:1};
  const fadeTail=isIn?clamp(q*2.5,0,1):1-clamp((q-.75)/.25,0,1);
  const nz=_trNorm(type,dir), core=nz.core, d=nz.dir;
  const DV={'left':[-1,0],'right':[1,0],'top':[0,-1],'bottom':[0,1],'top-left':[-.7071,-.7071],'top-right':[.7071,-.7071],'bottom-left':[-.7071,.7071],'bottom-right':[.7071,.7071]};
  const dv=DV[d]||[-1,0], vx=dv[0], vy=dv[1];
  const travel=f=>{
    const ak=(opts&&opts.ant)?Math.sin(clamp(q/.3,0,1)*Math.PI)*opts.ant:0;
    const k=isIn?((1-q)+ak):(q-ak);
    o.dx=vx*(isIn?-k*f:k*f);o.dy=vy*(isIn?-k*f:k*f);
  };
  switch(core){
    case 'crossfade': o.alpha=isIn?q:1-q; break;
    case 'fadeBlack': o.alpha=isIn?q:1-q; o.flash={color:'#000000',alpha:Math.sin(Math.PI*q)*.88}; break;
    case 'fadeWhite': o.alpha=isIn?q:1-q; o.flash={color:'#ffffff',alpha:Math.sin(Math.PI*q)*.88}; break;
    case 'flash': o.alpha=isIn?clamp(q*1.5,0,1):1-clamp((q-.35)*1.5,0,1); o.flash={color:(opts&&opts.flashColor==='black')?'#000000':'#ffffff',alpha:Math.sin(Math.PI*q)*.95}; break;
    case 'zoomCut': {
      // Zoom to the extreme, swap via a short crossfade at matched scale
      // (never a hard pop): "in" = zoom IN huge then pull back out;
      // "out" = shrink calmly to almost nothing, then grow back the same way.
      const zOut=opts&&opts.zoomDir==='out';
      const op=clamp(q*2,0,1), ip=clamp(q*2-1,0,1);
      const xf=clamp((q-.4)/.2,0,1);
      if(!isIn){o.scale=zOut?1-op*.96:1+op*1.8;o.alpha=1-xf;}
      else{o.scale=zOut?.04+ip*.96:2.8-ip*1.8;o.alpha=xf;}
      break;
    }
    case 'zoomBlur':
      // reverse-playback pair: outgoing zooms+blurs away to the extreme,
      // incoming starts at that same extreme and settles back (rewind).
      if(isIn){o.scale=1+.6*(1-q);o.blur=16*(1-q);o.alpha=q;}
      else{o.scale=1+.6*q;o.blur=16*q;o.alpha=1-q;}
      break;
    case 'slide': travel(1.15); o.alpha=fadeTail; break;
    case 'push': travel(1); break;
    case 'zoom': {
      // one Zoom transform; Movement picks In or Out (legacy zoomIn/zoomOut map here).
      // "in": outgoing grows away, incoming grows into place.
      // "out": outgoing shrinks away, incoming grows back from that end point.
      const zOut=(opts&&opts.zoomDir==='out')||type==='zoomOut';
      if(zOut){
        if(isIn){o.scale=.45+.55*q;o.alpha=q;}
        else{o.scale=1-.55*q;o.alpha=1-q;}
      } else {
        if(isIn){o.scale=.25+.75*q;o.alpha=q;}
        else{o.scale=1+.5*q;o.alpha=1-q;}
      }
      break;
    }
    case 'spin': if(isIn){o.drot=-(1-q)*360;o.scale=.4+.6*q;o.alpha=q;}else{o.drot=q*360;o.scale=1-.35*q;o.alpha=1-q;} break;
    case 'roll': travel(1.1); o.drot=(vx!==0?vx:-vy)*(isIn?(1-q)*180:q*180); break;
    case 'wipe': o.trMask={kind:'sweep',ux:vx,uy:vy,prog:isIn?q:1-q}; break;
    case 'diag': o.trMask={kind:'sweep',ux:vx,uy:vy,prog:isIn?q:1-q}; if(isIn)o.scan={ux:vx,uy:vy,prog:q}; break;
    case 'glowSlide': travel(1.15); o.alpha=fadeTail; if(isIn)o.glow={edge:Math.abs(vx)>=Math.abs(vy)?(vx<0?'left':'right'):(vy<0?'top':'bottom'),strength:Math.sin(Math.PI*q)}; break;
    case 'stretch': {
      // close fully (to a hairline), THEN reopen the same way in reverse:
      // incoming scale is the exact mirror of the outgoing close.
      const useX2=Math.abs(vx)>=Math.abs(vy);
      if(isIn){const s=Math.max(.001,.02+.98*q);if(useX2)o.scaleX=s;else o.scaleY=s;o.alpha=clamp(q/.15,0,1);}
      else{const s=Math.max(.001,1-.98*q);if(useX2)o.scaleX=s;else o.scaleY=s;o.alpha=1-clamp((q-.85)/.15,0,1);}
      break;
    }
    case 'circle': o.revealCircle=isIn?q:1-q; break;
    case 'diamond': o.trMask={kind:'diamond',prog:isIn?q:1-q}; break;
    case 'barnDoor': o.trMask={kind:'barndoor',prog:isIn?q:1-q}; break;
    case 'blinds': o.trMask={kind:'blinds',prog:isIn?q:1-q}; break;
    case 'checker': o.trMask={kind:'checker',prog:isIn?q:1-q}; break;
    case 'pixelate': o.trMask={kind:'pixelate',prog:isIn?q:1-q}; break;
    case 'clock': o.trMask={kind:'clock',prog:isIn?q:1-q,sign:(d==='left'||d==='top-left'||d==='bottom-left')?-1:1}; break;
    case 'ice': o.trMask={kind:'ice',prog:isIn?q:1-q}; break;
    case 'grid': o.trMask={kind:'grid',prog:isIn?q:1-q,mode:(opts&&opts.gridMode)||'random'}; break;
    case 'blurFade': o.alpha=isIn?q:1-q; o.blur=Math.sin(Math.PI*q)*13; break;
    case 'flashBlur': o.alpha=isIn?q:1-q; o.blur=Math.sin(Math.PI*q)*13; o.flash={color:(opts&&opts.flashColor==='black')?'#000000':'#ffffff',alpha:Math.sin(Math.PI*q)*.75}; break;
    case 'glitch': {
      o.alpha=isIn?q:1-q;
      const j=Math.sin(Math.PI*q);
      o.dx=(isIn?1:-1)*Math.sin(q*43)*.028*j; o.dy=Math.cos(q*37)*.012*j;
      break;
    }
    default: o.alpha=isIn?q:1-q; break;
  }
  const A=amt!=null?amt:1;
  if(A!==1){
    o.dx*=A;o.dy*=A;o.drot*=A;
    o.scale=Math.max(.01,1+(o.scale-1)*A);
    o.scaleX=Math.max(0,1+(o.scaleX-1)*A);o.scaleY=Math.max(0,1+(o.scaleY-1)*A);
    if(o.blur)o.blur*=A;
    if(o.flash)o.flash={color:o.flash.color,alpha:clamp(o.flash.alpha*A,0,1)};
  }
  return o;
}
function computeTrMods(trs,t){
  const map=new Map();
  const add=(id,mod)=>{
    if(!map.has(id))map.set(id,{dx:0,dy:0,drot:0,scale:1,scaleX:1,scaleY:1,alpha:1});
    const m=map.get(id);
    m.dx+=mod.dx||0;m.dy+=mod.dy||0;m.drot+=mod.drot||0;
    m.scale*=mod.scale||1;m.scaleX*=mod.scaleX||1;m.scaleY*=mod.scaleY||1;
    m.alpha*=mod.alpha!=null?mod.alpha:1;
    if(mod.reveal)m.reveal=mod.reveal;
    if(mod.revealCircle!=null)m.revealCircle=mod.revealCircle;
    if(mod.trMask)m.trMask=mod.trMask;
    if(mod.blur)m.blur=mod.blur;
    if(mod.flash)m.flash=mod.flash;
    if(mod.glow)m.glow=mod.glow;
    if(mod.scan)m.scan=mod.scan;
  };
  const easeOf=(x,v)=>{switch(x.tr.ease){case 'linear':return v;case 'easeIn':return v*v;case 'easeOut':return 1-(1-v)*(1-v);default:return _trEase(v);}};
  for(const x of trs){
    if(t<x.w0||t>x.w1)continue;
    const qr=clamp((t-x.w0)/x.dur,0,1);
    const core=_trNorm(x.tr.type,x.tr.dir).core;
    const opts={flashColor:x.tr.flashColor,gridMode:x.tr.gridMode,zoomDir:x.tr.zoomDir,ant:x.tr.ant};
    if(!_TR_SIMULTANEOUS.includes(core)){
      // two-phase: outgoing completes its exit in the first half, then the
      // incoming completes its entrance in the second half — each animation
      // fully finishes instead of being cut off halfway by the other clip.
      const qo=easeOf(x,clamp(qr*2,0,1)), qi=easeOf(x,clamp(qr*2-1,0,1));
      add(x.from.id,transitionMod(x.tr.type,'out',qo,x.tr.amount,x.tr.dir,opts));
      add(x.to.id,transitionMod(x.tr.type,'in',qi,x.tr.amount,x.tr.dir,opts));
    } else {
      const q=easeOf(x,qr);
      add(x.from.id,transitionMod(x.tr.type,'out',q,x.tr.amount,x.tr.dir,opts));
      add(x.to.id,transitionMod(x.tr.type,'in',q,x.tr.amount,x.tr.dir,opts));
    }
  }
  return map;
}
/* Full centre-trajectory of a clip's entrance/exit motions, in canvas pixels
   (for the preview motion-path overlay and thumbnails). */
function motionPathPoints(clip,W,H,api){
  const box=clipBox(clip,W,H);
  const BT=['slide','bump','bounce','elastic','roll','zigzag','arc','spiral','drop','float'];
  const ctrlFor=(m)=>{
    if(!m||m.type!=='arc')return null;
    const dist=m.dist!=null?m.dist:.35;
    const dir=m.dir||'left';
    const DV={'left':[-1,0],'right':[1,0],'top':[0,-1],'bottom':[0,1],'top-left':[-.7071,-.7071],'top-right':[.7071,-.7071],'bottom-left':[-.7071,.7071],'bottom-right':[.7071,.7071]};
    const dv=DV[dir]||[-1,0]; const vx=dv[0], vy=dv[1];
    const bow=m.curve!=null?m.curve:.5;
    const cv=m.ctrlDx!=null?[m.ctrlDx,m.ctrlDy||0]:[-vy*bow*dist,vx*bow*dist];
    return [box.cx+cv[0]*W,box.cy+cv[1]*H];
  };
  // Every motion gets a path entry (primary, per-layer extras and group
  // extras) so entrance AND exit splines/handles exist for all of them.
  const entries=[];
  const add=(key,m,isIn,grp)=>{
    if(!m||!m.type||m.type==='none'||m.enabled===false||!BT.includes(m.type))return;
    const pts=[];
    for(let i=0;i<=20;i++){const o=motionOffsetAt(m,isIn,i/20);pts.push([box.cx+o[0]*W,box.cy+o[1]*H]);}
    entries.push({key,slot:isIn?'in':'out',grp:!!grp,pts,ctrl:ctrlFor(m)});
  };
  add('prim-in',clip.motionIn,true,false);
  add('prim-out',clip.motionOut,false,false);
  for(const xm of (clip.extraMotions||[]))add(xm.id,xm,xm.slot!=='out',false);
  if(api&&api.groups&&clip.groupId){
    const g=api.groups.find(x=>x.id===clip.groupId);
    if(g)for(const xm of (g.extraMotions||[]))add('grp:'+xm.id,xm,xm.slot!=='out',true);
  }
  const primIn=entries.find(e=>e.key==='prim-in'), primOut=entries.find(e=>e.key==='prim-out');
  return {in:primIn?primIn.pts:null,out:primOut?primOut.pts:null,inCtrl:primIn?primIn.ctrl:null,outCtrl:primOut?primOut.ctrl:null,entries};
}
function hueShiftHex(hex,deg){
  if(!hex||hex[0]!=='#'||(hex.length!==7&&hex.length!==4))return hex;
  let r,g,b;
  if(hex.length===4){r=parseInt(hex[1]+hex[1],16);g=parseInt(hex[2]+hex[2],16);b=parseInt(hex[3]+hex[3],16);}
  else{r=parseInt(hex.slice(1,3),16);g=parseInt(hex.slice(3,5),16);b=parseInt(hex.slice(5,7),16);}
  const R=r/255,G=g/255,B=b/255,mx=Math.max(R,G,B),mn=Math.min(R,G,B),dl=mx-mn;
  let h=0;
  if(dl>0){if(mx===R)h=((G-B)/dl)%6;else if(mx===G)h=(B-R)/dl+2;else h=(R-G)/dl+4;h*=60;if(h<0)h+=360;}
  const s=dl===0?0:(mx===0?0:dl/mx), l=(mx+mn)/2;
  h=((h+deg)%360+360)%360;
  const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs((h/60)%2-1)), m=l-c/2;
  let R2,G2,B2;
  if(h<60){R2=c;G2=x;B2=0;}else if(h<120){R2=x;G2=c;B2=0;}else if(h<180){R2=0;G2=c;B2=x;}else if(h<240){R2=0;G2=x;B2=c;}else if(h<300){R2=x;G2=0;B2=c;}else{R2=c;G2=0;B2=x;}
  const to=v=>Math.round((v+m)*255).toString(16).padStart(2,'0');
  return '#'+to(R2)+to(G2)+to(B2);
}
function drawClipLayer(ctx,clip,W,H,frame,t,api){
  const fr=api.frameFor?api.frameFor(clip,frame):frame;
  const mods=rxMods(clip,frame,t,api);
  // An "internal" reaction takes over the renderer's own audio modulation
  // (its followed signal + envelope drive the motion); otherwise legacy clip.react applies
  const eff=applyReact(fr,mods.internalAmount!=null?{amount:mods.internalAmount}:clip.react);
  const p={...clip.params}; if(p.opacity==null)p.opacity=1;
  if(p.hue&&p.colors&&p.colors.length)p.colors=p.colors.map(c=>hueShiftHex(c,p.hue));
  const mm=motionMods(clip,t,W,H,api); // entrance/exit motion
  // Parenting: inherit the parent layer's motion (offset/scale/alpha/rotation)
  if(clip.parentId&&api&&api.clips){
    let cur=clip,depth=0; const seen=new Set([clip.id]);
    while(cur.parentId&&depth<5&&!seen.has(cur.parentId)){
      const par=api.clips.find(c=>c.id===cur.parentId); if(!par)break;
      seen.add(par.id);
      const pm=motionMods(par,t,W,H,api);
      mm.dx+=pm.dx; mm.dy+=pm.dy; mm.drot+=pm.drot||0; mm.scale*=pm.scale; mm.scaleX=(mm.scaleX||1)*(pm.scaleX||1); mm.scaleY=(mm.scaleY||1)*(pm.scaleY||1); mm.alpha*=pm.alpha;
      cur=par; depth++;
    }
  }
  // Cut transition (Transform panel): drives both clips around their join,
  // including rendering slightly OUTSIDE each clip's own span.
  const trm=api&&api._trMods?api._trMods.get(clip.id):null;
  if(trm){
    if(mm.alpha<=0)mm.alpha=1; // transition window overrides entrance-delay hiding
    mm.dx+=trm.dx||0; mm.dy+=trm.dy||0; mm.drot+=trm.drot||0;
    mm.scale*=trm.scale||1; mm.scaleX=(mm.scaleX||1)*(trm.scaleX||1); mm.scaleY=(mm.scaleY||1)*(trm.scaleY||1);
    // NOTE: transition alpha is applied at composite time in drawScene, not
    // here — several renderers reset globalAlpha, which would make the
    // incoming clip render fully opaque and COVER the outgoing one.
    if(trm.reveal)mm.reveal=trm.reveal;
    if(trm.revealCircle!=null)mm.revealCircle=trm.revealCircle;
    if(trm.trMask)mm.trMask=trm.trMask;
    if(trm.blur)mm.blur=trm.blur;
    if(trm.flash)mm.flash=trm.flash;
    if(trm.glow)mm.glow=trm.glow;
    if(trm.scan)mm.scan=trm.scan;
  }
  // Motion alpha is applied at composite time in drawScene (like reaction
  // opacity): some renderers (shape/image) reset globalAlpha themselves,
  // which would otherwise make motion fades render fully opaque.
  (api._mmAlphaMap=api._mmAlphaMap||new Map()).set(clip.id,mm.alpha);
  if(mm.alpha<=0)return;
  // Morph (shape layers): corner radius travels circle -> the layer's own shape
  if(mm.morph!=null&&clip.type==='shape'){
    const oc=clip.params.corner||0;
    p.corner=.5+(oc-.5)*mm.morph;
    if(mm.morph<.5)p.shape='rectangle';
  }
  // NOTE: reaction Opacity (mods.opacity) is applied by drawScene at composite
  // time, not here — several renderers set globalAlpha themselves and would
  // overwrite a multiplier applied at this level.
  ctx.save(); ctx.globalAlpha=(clip.opacity!=null?clip.opacity:1)*(p.opacity!=null?p.opacity:1); // motion alpha applied at composite (see above)
  const _trBlur=clip.blur||mm.blur; if(_trBlur)ctx.filter=`blur(${_trBlur}px)`; // per-layer Gaussian blur (legacy/migrated) / transition blur
  const box=clipBox(clip,W,H);
  // Group-relative transforms: a grouped clip's motion pivot and reveal
  // masks are computed over the GROUP's bounding box, so the group animates
  // as one composition instead of each member reacting around its own frame.
  let gbox=null;
  if(clip.groupId&&api&&api.clips){
    const mem=api.clips.filter(c=>c.groupId===clip.groupId&&c.kind!=='effect');
    if(mem.length>1){
      let gx1=Infinity,gy1=Infinity,gx2=-Infinity,gy2=-Infinity;
      for(const mc of mem){const mb=clipBox(mc,W,H);gx1=Math.min(gx1,mb.x);gy1=Math.min(gy1,mb.y);gx2=Math.max(gx2,mb.x+mb.w);gy2=Math.max(gy2,mb.y+mb.h);}
      gbox={x:gx1,y:gy1,w:gx2-gx1,h:gy2-gy1,cx:(gx1+gx2)/2,cy:(gy1+gy2)/2};
    }
  }
  const rbox=gbox||box;
  // Anchor point: rotation/scale pivot inside the frame (0.5,0.5 = centre)
  const anch=clip.anchor||{};
  const ax=gbox?gbox.cx:box.x+(anch.x!=null?anch.x:.5)*box.w, ay=gbox?gbox.cy:box.y+(anch.y!=null?anch.y:.5)*box.h;
  ctx.translate(ax+(mods.dx+mm.dx)*W,ay+(mods.dy+mm.dy)*H);
  ctx.rotate(((clip.rotation||0)+mods.rot+(mm.drot||0))*Math.PI/180);
  ctx.scale(mods.scale*mm.scale*(mm.scaleX||1)*(clip.flipX?-1:1),mods.scale*mm.scale*(mm.scaleY||1)*(clip.flipY?-1:1));
  ctx.translate(-ax,-ay);
  ctx.save();
  if(mm.reveal){ctx.beginPath();ctx.rect(rbox.x+mm.reveal[0]*rbox.w,rbox.y+mm.reveal[1]*rbox.h,(mm.reveal[2]-mm.reveal[0])*rbox.w,(mm.reveal[3]-mm.reveal[1])*rbox.h);ctx.clip();}
  if(mm.revealCircle!=null){ctx.beginPath();ctx.arc(rbox.cx,rbox.cy,mm.revealCircle*Math.hypot(rbox.w,rbox.h)/2,0,7);ctx.clip();}
  if(mm.morph!=null){ // morph: superellipse blob mask — small circle grows into
    // a rounded-rectangle then the full frame. Mask-based, so it works on ANY
    // layer content (image, text, video, visualizer), not just shapes.
    const mn=2+6*clamp(mm.morph,0,1);
    const mRad=.45+.55*clamp(mm.morph,0,1);
    const mrx=rbox.w/2*mRad, mry=rbox.h/2*mRad;
    ctx.beginPath();
    for(let i=0;i<=40;i++){
      const th=i/40*Math.PI*2, co=Math.cos(th), si=Math.sin(th);
      const px=rbox.cx+mrx*Math.sign(co)*Math.pow(Math.abs(co),2/mn);
      const py=rbox.cy+mry*Math.sign(si)*Math.pow(Math.abs(si),2/mn);
      i?ctx.lineTo(px,py):ctx.moveTo(px,py);
    }
    ctx.closePath(); ctx.clip();
  }
  if(mm.trMask){ // transition reveal masks (diamond / barn-door / blinds / checker / pixel / clock)
    const mk=mm.trMask, bx=rbox.x, by=rbox.y, bw=rbox.w, bh=rbox.h, pr=clamp(mk.prog,0,1);
    ctx.beginPath();
    if(mk.kind==='diamond'){ctx.moveTo(rbox.cx,rbox.cy-pr*bh);ctx.lineTo(rbox.cx+pr*bw,rbox.cy);ctx.lineTo(rbox.cx,rbox.cy+pr*bh);ctx.lineTo(rbox.cx-pr*bw,rbox.cy);ctx.closePath();}
    else if(mk.kind==='barndoor'){ctx.rect(bx+bw*(.5-pr/2),by,Math.max(0,bw*pr),bh);}
    else if(mk.kind==='blinds'){const n=8;for(let i=0;i<n;i++)ctx.rect(bx,by+i*bh/n,bw,bh/n*pr);}
    else if(mk.kind==='checker'){const nx=8,ny=6;for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){if(((i*7+j*13)%17)/17<pr)ctx.rect(bx+i*bw/nx,by+j*bh/ny,bw/nx,bh/ny);}}
    else if(mk.kind==='pixelate'){const nx=14,ny=10;for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){if(((i*31+j*17+((i*j)%7)*5)%23)/23<pr)ctx.rect(bx+i*bw/nx,by+j*bh/ny,bw/nx,bh/ny);}}
    else if(mk.kind==='clock'){const sg=mk.sign<0?-1:1;ctx.moveTo(rbox.cx,rbox.cy);ctx.arc(rbox.cx,rbox.cy,Math.hypot(bw,bh)/2,-Math.PI/2,-Math.PI/2+sg*Math.PI*2*pr,sg<0);ctx.closePath();}
    else if(mk.kind==='ice'){
      const nx=9,ny=6,cw2=bw/nx,ch2=bh/ny;
      for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
        const h=((i*37+j*17)%101)/101;
        const lp=clamp(pr*1.7-h*.7,0,1); if(lp<=0)continue;
        const s=Math.min(cw2,ch2)*1.05*lp;
        ctx.save();ctx.translate(bx+cw2*(i+.5),by+ch2*(j+.5));ctx.rotate((h*1.5-.75));ctx.rect(-s/2,-s/2,s,s);ctx.restore();
      }
    }
    else if(mk.kind==='grid'){
      const nx=6,ny=4,cw2=bw/nx,ch2=bh/ny;
      for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
        let lp;
        if(mk.mode==='rows')lp=clamp(pr*(ny+1)-j-(i/nx)*.35,0,1);
        else{const h=((i*31+j*17)%97)/97;lp=clamp(pr*1.7-h*.7,0,1);}
        if(lp<=0)continue;
        const ix=cw2*(1-lp)/2, iy=ch2*(1-lp)/2;
        ctx.rect(bx+i*cw2+ix,by+j*ch2+iy,Math.max(0,cw2-2*ix),Math.max(0,ch2-2*iy));
      }
    }
    else if(mk.kind==='sweep'){
      // half-plane mask: visible where projection on (ux,uy) <= threshold
      const len=Math.hypot(mk.ux*bw,mk.uy*bh)||1, pxu=mk.ux*bw/len, pyu=mk.uy*bh/len;
      const R=(Math.abs(pxu)*bw+Math.abs(pyu)*bh)/2, thr=-R+2*R*pr;
      const S2=(x,y)=>(x-rbox.cx)*pxu+(y-rbox.cy)*pyu;
      let poly=[[bx,by],[bx+bw,by],[bx+bw,by+bh],[bx,by+bh]];
      const clipped=[];
      for(let i=0;i<poly.length;i++){
        const cur=poly[i], nxt=poly[(i+1)%poly.length];
        const dc=S2(cur[0],cur[1])-thr, dn=S2(nxt[0],nxt[1])-thr;
        if(dc<=0)clipped.push(cur);
        if((dc<0&&dn>0)||(dc>0&&dn<0)){const f=dc/(dc-dn);clipped.push([cur[0]+(nxt[0]-cur[0])*f,cur[1]+(nxt[1]-cur[1])*f]);}
      }
      clipped.forEach((pt,i)=>i?ctx.lineTo(pt[0],pt[1]):ctx.moveTo(pt[0],pt[1]));
      if(clipped.length)ctx.closePath();
    }
    ctx.clip();
  }
  // Clip speed: the clip's internal animation clock runs at (speed x) from
  // its start (span unchanged); entrance/exit timing above stays on the
  // timeline clock.
  const rt=clip.speed?clip.start+(t-clip.start)*clip.speed:t;
  try{
    if(clip.kind==='visualizer'||clip.kind==='overlay'){
      const reg=(clip.kind==='visualizer'?VIS:OVERLAYS)[clip.type]; if(reg) reg.draw(ctx,box,p,eff,rt,api,clip);
    } else if(clip.kind==='element'){
      const et=ELEMENT_TYPES[clip.type]||ELEMENT_TYPES.text; et.draw(ctx,box,p,eff,rt,api,clip);
    } else if(clip.kind==='lyrics'){
      drawLyricsEl(ctx,box,p,eff,rt,api.cues||[],rt);
    }
  }catch(e){/* a single bad layer must not kill the preview */}
  ctx.restore(); // reveal clip
  if(mm.flash){ctx.save();ctx.globalAlpha=clamp(mm.flash.alpha,0,1);ctx.fillStyle=mm.flash.color;ctx.fillRect(box.x,box.y,box.w,box.h);ctx.restore();}
  if(mm.glow){ // glow slide: bright band on the leading edge, fading mid-transition
    const gl=mm.glow, a=clamp(gl.strength,0,1)*.9;
    ctx.save();ctx.globalCompositeOperation='lighter';
    let gr;
    if(gl.edge==='left'){gr=ctx.createLinearGradient(box.x,0,box.x+box.w*.22,0);gr.addColorStop(0,`rgba(125,211,252,${a})`);gr.addColorStop(1,'rgba(125,211,252,0)');}
    else if(gl.edge==='right'){gr=ctx.createLinearGradient(box.x+box.w,0,box.x+box.w*.78,0);gr.addColorStop(0,`rgba(125,211,252,${a})`);gr.addColorStop(1,'rgba(125,211,252,0)');}
    else if(gl.edge==='top'){gr=ctx.createLinearGradient(0,box.y,0,box.y+box.h*.22);gr.addColorStop(0,`rgba(125,211,252,${a})`);gr.addColorStop(1,'rgba(125,211,252,0)');}
    else{gr=ctx.createLinearGradient(0,box.y+box.h,0,box.y+box.h*.78);gr.addColorStop(0,`rgba(125,211,252,${a})`);gr.addColorStop(1,'rgba(125,211,252,0)');}
    ctx.fillStyle=gr;ctx.fillRect(box.x,box.y,box.w,box.h);ctx.restore();
  }
  if(mm.scan){ // diagonal scan: glowing band riding the sweep boundary
    const sc=mm.scan, pr2=clamp(sc.prog,0,1);
    const len=Math.hypot(sc.ux*box.w,sc.uy*box.h)||1, pxu=sc.ux*box.w/len, pyu=sc.uy*box.h/len;
    const R=(Math.abs(pxu)*box.w+Math.abs(pyu)*box.h)/2, thr=-R+2*R*pr2;
    const gr=ctx.createLinearGradient(rbox.cx+pxu*(thr-R*.3),rbox.cy+pyu*(thr-R*.3),rbox.cx+pxu*(thr+R*.3),rbox.cy+pyu*(thr+R*.3));
    const peak=.9*Math.sin(Math.PI*pr2);
    gr.addColorStop(0,'rgba(125,211,252,0)');gr.addColorStop(.5,`rgba(165,243,252,${peak})`);gr.addColorStop(1,'rgba(125,211,252,0)');
    ctx.save();ctx.globalCompositeOperation='lighter';ctx.fillStyle=gr;ctx.fillRect(box.x,box.y,box.w,box.h);ctx.restore();
  }
  ctx.restore();
}
function drawScene(ctx,W,H,doc,frame,t,api){
  api=api||{image:()=>null,frameFor:()=>frame,cues:doc.lyricsCues||[]};
  api.clips=doc.clips; // parenting resolves parents through here (always this doc)
  api.groups=doc.groups||[]; // group reactions / group extra motions resolve through here
  api.duration=(doc.audioClips&&doc.audioClips.length)?Math.max(...doc.audioClips.map(c=>c.start+c.duration)):((doc.clips&&doc.clips.length)?Math.max(...doc.clips.map(c=>(c.start||0)+(c.duration||0))):Math.max(t,0)); // song length for countdowns
  ctx.save(); ctx.clearRect(0,0,W,H);
  drawBackground(ctx,W,H,doc.background);
  const byId=new Map(doc.clips.map(c=>[c.id,c]));
  // Resolve cut transitions against the CURRENT clip positions, and extend
  // each partner's activity into the transition window around the join.
  const _trs=[];
  for(const tr of (doc.transitions||[])){
    const from=byId.get(tr.fromId), to=byId.get(tr.toId);
    if(!from||!to||from.id===to.id)continue;
    const fe=from.start+from.duration, B=(fe+to.start)/2, dur=clamp(tr.dur||.8,.1,5);
    const w0=(tr.pos==='before'?B-dur:tr.pos==='after'?B:B-dur/2)+(tr.delay||0);
    _trs.push({tr,from,to,B,dur,w0,w1:w0+dur});
  }
  api._trMods=computeTrMods(_trs,t);
  const _inTr=c=>_trs.some(x=>(x.from.id===c.id||x.to.id===c.id)&&t>=x.w0&&t<=x.w1);
  const active=doc.clips.filter(c=>c.visible!==false&&((t>=c.start&&t<c.start+c.duration)||_inTr(c)));
  const sorted=[...active].sort((a,b)=>(a.z||0)-(b.z||0));
  const _trModsMap=api._trMods;
  // Transition partners draw as ONE unit at the outgoing clip's stack slot
  // (outgoing first, incoming right after it): the incoming clip never jumps
  // over unrelated layers that sit between/above the two partners, and the
  // pair's internal order is correct whatever their individual z values are.
  const _activeIds=new Set(active.map(c=>c.id));
  const _rel=new Map();
  for(const x of _trs){if(t>=x.w0&&t<=x.w1){_rel.set(x.from.id,{pid:x.to.id,role:'from'});_rel.set(x.to.id,{pid:x.from.id,role:'to'});}}
  const _ordered=[]; const _emitted=new Set();
  for(const c of sorted){
    if(_emitted.has(c.id))continue;
    const rel=_rel.get(c.id);
    if(rel){
      const other=byId.get(rel.pid);
      const pair=rel.role==='from'?[c,other]:[other,c];
      for(const p of pair){if(p&&_activeIds.has(p.id)&&!_emitted.has(p.id)){_ordered.push(p);_emitted.add(p.id);}}
    } else {_ordered.push(c);_emitted.add(c.id);}
  }
  // Effects linked to a specific object (clip.targetId) apply ONLY to that
  // object's pixels; unlinked effects apply to the whole frame as before.
  const targeted=new Map(); const fullFrameEffects=[];
  for(const clip of sorted){
    if(clip.kind!=='effect'||clip.enabled===false)continue;
    // Group effects (targetIds[]: apply to each listed object only) and legacy
    // single-target effects (targetId) run per-object, masked to that object's
    // own pixels; untargeted effects apply to the whole frame.
    const tgtIds=clip.targetIds&&clip.targetIds.length?clip.targetIds:(clip.targetId?[clip.targetId]:[]);
    if(tgtIds.length){
      for(const tid of tgtIds){
        const tgt=byId.get(tid);
        if(tgt&&tgt.kind!=='effect'&&tgt.visible!==false&&((t>=tgt.start&&t<tgt.start+tgt.duration)||_inTr(tgt))){
          if(!targeted.has(tgt.id))targeted.set(tgt.id,[]);
          targeted.get(tgt.id).push(clip);
        }
        /* inactive/missing members simply get nothing right now */
      }
    } else fullFrameEffects.push(clip);
  }
  for(const clip of _ordered){
    if(clip.kind==='effect') continue;
    // per-layer effects stored ON the clip (clip.fx) run first, in list order;
    // legacy targeted effect clips (pre-migration saves) run after them
    // Per-layer effects can have their own time window inside the owner's
    // span (fxStart/fxDur, seconds from the owner's start): outside it the
    // effect simply doesn't apply — it can be trimmed/moved on the timeline.
    const ltFx=t-clip.start;
    const ownFx=(clip.fx||[]).filter(f=>f.enabled!==false&&EFFECTS[f.type]&&(f.fxStart==null||(ltFx>=f.fxStart&&ltFx<f.fxStart+(f.fxDur!=null?f.fxDur:clip.duration))));
    const effs=[...ownFx.map(f=>({id:f.id,type:f.type,params:f.params,audioDriven:!!f.audioDriven})),...(targeted.get(clip.id)||[])];
    const clipMods=rxMods(clip,frame,t,api); // for fxAmount / blend-strength reactions
    const _trm=_trModsMap?_trModsMap.get(clip.id):null;
    const trA=_trm&&_trm.alpha!=null?_trm.alpha:1; // transition alpha, applied at composite below
    let mA=1; // motion alpha (entrance/exit fades) — read from _mmAlphaMap AFTER drawClipLayer sets it
    if(effs&&effs.length){
      // render this layer alone, run its linked effects on it, then composite
      _layerScratch.width=W; _layerScratch.height=H;
      const lctx=_layerScratch.getContext('2d');
      lctx.clearRect(0,0,W,H);
      drawClipLayer(lctx,clip,W,H,frame,t,api);
      mA=api._mmAlphaMap&&api._mmAlphaMap.has(clip.id)?api._mmAlphaMap.get(clip.id):1;
      // remember the layer's own alpha: linked effects must apply ONLY to the
      // object's own pixels (e.g. the glyphs of a text), never stain the whole
      // frame rectangle behind it — paint-type effects (vignette gradient,
      // glitch line, colour wash) are masked back to the object's shape below
      _maskScratch.width=W; _maskScratch.height=H;
      const mctx=_maskScratch.getContext('2d');
      mctx.clearRect(0,0,W,H); mctx.drawImage(_layerScratch,0,0);
      // linked effects may only paint inside their object's frame
      const tbox=clipBox(clip,W,H);
      lctx.save(); lctx.beginPath(); lctx.rect(tbox.x,tbox.y,tbox.w,tbox.h); lctx.clip();
      for(const fx of effs){
        const reg=EFFECTS[fx.type]; if(!reg)continue;
        let fp=fx.params;
        const effFrame=eff0(frame,fx);
        let tFx=t, scale=1;
        if(clipMods.fxScale!=null)scale*=clipMods.fxScale; // an "Effect amount" reaction scales the main parameter
        if(fx.audioDriven){ // audio clock + envelope gate (every effect; see fxAudioTime)
          tFx=fxAudioTime(fx.id||fx.type,t,effFrame);
          scale*=fxAudioGate(effFrame);
        }
        if(scale!==1){
          const pk=FX_PRIMARY[fx.type];
          const def=pk&&reg.params.find(pp=>pp.k===pk);
          if(pk&&def){fp={...(fx.params||{})};const base=fp[pk]!=null?fp[pk]:def.def;fp[pk]=clamp(base*scale,def.min!=null?def.min:0,def.max!=null?def.max:1e9);}
        }
        if(fx.type==='kaleidoscope')_kaleiCenter={x:tbox.cx,y:tbox.cy};
        try{reg.apply(lctx,W,H,fp,effFrame,tFx,_scratch);}catch(e){console.warn('[pulseviz] effect failed:',fx.type,e);}
        if(fx.type==='kaleidoscope')_kaleiCenter=null;
      }
      lctx.restore();
      // mask the effected result by the object's original alpha (soft edge so
      // blur/bloom can still bleed a little beyond the glyphs)
      const mb=Math.max(2,...effs.map(fx=>fxMaskBlur(fx.type,fx.params||{})));
      lctx.save(); lctx.globalCompositeOperation='destination-in'; lctx.filter=`blur(${mb}px)`;
      lctx.drawImage(_maskScratch,0,0); lctx.restore();
      // Blend STRENGTH (a "Blend mode" reaction or auto sync blend)
      // crossfades Normal <-> the chosen blend mode: pass 1 is Normal at
      // (1-strength), pass 2 is the blend mode at strength. Drawing Normal
      // at full strength first would break this — white pixels would just
      // multiply over themselves and the blend would never show.
      const hasBlendRx=clipMods.blendV!=null&&clip.blendMode&&clip.blendMode!=='source-over';
      const gsz=clip.params&&clip.params.glowSize;
      if(gsz>0){ctx.save();ctx.globalAlpha=clamp((clip.params.glow!=null?clip.params.glow:1),0,2)*.45*trA*mA;ctx.filter=`blur(${gsz}px)`;ctx.globalCompositeOperation='lighter';ctx.drawImage(_layerScratch,0,0);ctx.restore();}
      ctx.save();
      if(hasBlendRx)ctx.globalAlpha=(1-clamp(clipMods.blendV,0,1))*clipMods.opacity*trA*mA;
      else{if(clip.blendMode&&clip.blendMode!=='source-over')ctx.globalCompositeOperation=clip.blendMode; ctx.globalAlpha=clipMods.opacity*trA*mA;}
      ctx.drawImage(_layerScratch,0,0); ctx.restore();
      if(hasBlendRx){
        ctx.save(); ctx.globalCompositeOperation=clip.blendMode; ctx.globalAlpha=clamp(clipMods.blendV,0,1)*clipMods.opacity*trA*mA;
        ctx.drawImage(_layerScratch,0,0); ctx.restore();
      }
    } else {
      // Always composite through scratch so reaction Opacity applies even for
      // renderers that set globalAlpha themselves, and blend-strength pass
      // alphas multiply correctly.
      _layerScratch.width=W; _layerScratch.height=H;
      const lctx=_layerScratch.getContext('2d');
      lctx.clearRect(0,0,W,H);
      drawClipLayer(lctx,clip,W,H,frame,t,api);
      mA=api._mmAlphaMap&&api._mmAlphaMap.has(clip.id)?api._mmAlphaMap.get(clip.id):1;
      const hasBlendRx=clipMods.blendV!=null&&clip.blendMode&&clip.blendMode!=='source-over';
      const bv=hasBlendRx?clamp(clipMods.blendV,0,1):0;
      const gsz=clip.params&&clip.params.glowSize;
      if(gsz>0){ctx.save();ctx.globalAlpha=clamp((clip.params.glow!=null?clip.params.glow:1),0,2)*.45*trA*mA;ctx.filter=`blur(${gsz}px)`;ctx.globalCompositeOperation='lighter';ctx.drawImage(_layerScratch,0,0);ctx.restore();}
      ctx.save();
      if(hasBlendRx)ctx.globalAlpha=(1-bv)*clipMods.opacity*trA*mA;
      else{if(clip.blendMode&&clip.blendMode!=='source-over')ctx.globalCompositeOperation=clip.blendMode; ctx.globalAlpha=clipMods.opacity*trA*mA;}
      ctx.drawImage(_layerScratch,0,0); ctx.restore();
      if(hasBlendRx){
        ctx.save(); ctx.globalCompositeOperation=clip.blendMode; ctx.globalAlpha=bv*clipMods.opacity*trA*mA;
        ctx.drawImage(_layerScratch,0,0); ctx.restore();
      }
    }
  }
  for(const clip of fullFrameEffects){
    const reg=EFFECTS[clip.type]; if(!reg)continue;
    let fp=clip.params, tFx=t;
    const effFrame=eff0(frame,clip);
    if(clip.audioDriven){ // same universal audio clock + gate as linked effects
      tFx=fxAudioTime(clip.id,t,effFrame);
      const pk=FX_PRIMARY[clip.type];
      const def=pk&&reg.params.find(pp=>pp.k===pk);
      if(pk&&def){fp={...clip.params};const base=fp[pk]!=null?fp[pk]:def.def;fp[pk]=clamp(base*fxAudioGate(effFrame),def.min!=null?def.min:0,def.max!=null?def.max:1e9);}
    }
    try{reg.apply(ctx,W,H,fp,effFrame,tFx,_scratch);}catch(e){console.warn('[pulseviz] effect failed:',clip.type,e);}
  }
  ctx.restore();
}
function eff0(frame,clip){return applyReact(frame,clip.react);}

function defaultsFor(kind,type){
  const reg=(kind==='visualizer'?VIS:kind==='overlay'?OVERLAYS:EFFECTS)[type];
  const o={}; if(reg) for(const p of reg.params){ if(p.k==='colors') o.colors=['#22d3ee','#a855f7','#f472b6']; else if(p.def!==undefined)o[p.k]=p.def; else if(p.type==='range')o[p.k]=(p.min+p.max)/2; else if(p.type==='toggle')o[p.k]=false; else if(p.type==='select')o[p.k]=p.options[0][0];}
  return o;
}

/* ---------------- templates ---------------- */
function V(type,params,opts){return {kind:'visualizer',type,name:(VIS[type]||{}).label||type,params:Object.assign(defaultsFor('visualizer',type),params||{}),...(opts||{})};}
function OV(type,params,opts){return {kind:'overlay',type,name:(OVERLAYS[type]||{}).label||type,params:Object.assign(defaultsFor('overlay',type),params||{}),...(opts||{})};}
function FX(type,params){return {kind:'effect',type,name:(EFFECTS[type]||{}).label||type,params:Object.assign(defaultsFor('effect',type),params||{})};}
function EL(type,params,opts){return {kind:'element',type,name:(ELEMENT_TYPES[type]||{}).label||type,params:Object.assign({color:'#ffffff',opacity:1},params||{}),...(opts||{})};}
function cover(frame,opts){return EL('image',{fit:'cover',corner:.03,opacity:1,needsImage:true},{name:'Cover art',frame:frame||{x:.31,y:.16,w:.38,h:.68},...opts});}
function title(text,y,size,opts){return EL('text',{text:text||'Your Title',fontFamily:'Bebas Neue',size:((size||.09)/.14)*100,color:'#ffffff',align:'center',weight:700,letterSpacing:2,glow:.35},{name:'Title',frame:{x:.06,y:y||.8,w:.88,h:.14},...opts});}
function artist(text,y){return EL('text',{text:text||'Your Artist — Your Track',fontFamily:'Inter',size:58.3,color:'rgba(255,255,255,.85)',align:'center',weight:500},{name:'Artist',frame:{x:.06,y:y||.915,w:.88,h:.06}});}

const TEMPLATES=[
 {id:'cover-ring',name:'Cover Ring',description:'Your cover inside a white orb that bulges with the bass, with a red echo behind it and motes flying out on the drums',swatch:['#e24b4b','#f8fafc'],needsImage:true,bg:{colors:['#0b0a10','#17101a']},build:()=>[cover({x:.3,y:.14,w:.4,h:.71}),V('orb',{radius:.34,colors:['#e24b4b','#f8fafc','#ffffff'],glow:1.1}),OV('motes',{count:80,size:.5,colors:['#ffffff','#ffe4dc','#fff3d6']}),FX('vignette',{amount:.5})]},
 {id:'night-drive',name:'Night Drive',description:'A road to a striped sun: light runs down the road on every kick, the city skyline follows the bass',swatch:['#7e1d6b','#22d3ee'],bg:{colors:['#05010f','#1e0b3c','#7e1d6b','#0a0418','#05010f']},build:()=>[OV('starfield',{count:150,colors:['#ffffff','#f9a8d4','#7dd3fc']}),OV('road',{speed:1.2,colors:['#f0abfc','#f43f5e']}),V('skyline',{count:26,colors:['#0f1b4d','#312e81','#fbbf24']},{}),title('NIGHT DRIVE',.06,.075),FX('bloom',{strength:.55,threshold:.6}),FX('vignette',{amount:.45})]},
 {id:'ember-ring',name:'Ember Ring',description:'Flames round your logo or cover over real fire, with the artist and track under it. The flames burst up on the kick',swatch:['#1a0a0a','#ff8a00'],needsImage:true,bg:{colors:['#1a0a0a','#070202']},build:()=>[cover({x:.33,y:.18,w:.34,h:.6}),OV('flame',{radius:.3,count:150,colors:['#ff8a00','#f43f5e','#fde68a']}),artist('Your Artist — Your Track',.86),FX('bloom',{strength:.7,threshold:.5}),FX('vignette',{amount:.65})]},
 {id:'album-cover-blur',name:'Album Cover Blur',description:'Your cover, sharp in the middle over a blurred copy of itself, with a spectrum on each side',swatch:['#27272a','#e9d5ff'],needsImage:true,bg:{colors:['#27272a','#111113']},build:()=>[EL('image',{fit:'cover',corner:0,opacity:.55,needsImage:true},{name:'Cover backdrop (blurred)',frame:{x:0,y:0,w:1,h:1}}),FX('pixelate',{pixelSize:44}),cover({x:.34,y:.13,w:.32,h:.57}),V('bars',{count:28,colors:['#e9d5ff','#a855f7','#f472b6']},{frame:{x:.02,y:.3,w:.26,h:.4}}),V('bars',{count:28,colors:['#e9d5ff','#a855f7','#f472b6']},{frame:{x:.72,y:.3,w:.26,h:.4}}),FX('vignette',{amount:.5})]},
 {id:'aurora',name:'Aurora',description:'Northern lights that brighten with the vocals over a starry sky and a terrain on the bass',swatch:['#031a26','#22c55e'],bg:{colors:['#031a26','#02141f']},build:()=>[OV('starfield',{count:180,colors:['#ffffff','#a7f3d0','#7dd3fc']}),OV('aurora',{colors:['#22c55e','#22d3ee','#a855f7']}),V('terrain',{colors:['#22c55e','#0ea5e9','#031a26'],amplitude:.8})]},
 {id:'halo-drop',name:'Halo Drop',description:'Your logo over a city skyline inside a white orb with a cyan rim that bursts up with the bass, with drifting snow',swatch:['#1e414d','#2fd3e0'],bg:{colors:['#1e414d','#0a1a24']},build:()=>[EL('logo',{text:'WM',fontFamily:'Bebas Neue',size:.16,color:'#164e63',textColor:'#ffffff'},{name:'Logo',frame:{x:.41,y:.22,w:.18,h:.32}}),V('orb',{radius:.3,colors:['#2fd3e0','#f8fafc','#ffffff']}),OV('dust',{count:260,colors:['#ffffff']}),V('skyline',{count:30,colors:['#0a1a24','#1e414d','#2fd3e0']},{frame:{x:0,y:.55,w:1,h:.45}})]},
 {id:'vinyl-record',name:'Vinyl Record',description:'A spinning record with your cover as the label, ringed by outlined bars that hit with the kick',swatch:['#0a0a0a','#ef4444'],needsImage:true,bg:{colors:['#0a0a0a','#0d0d10']},build:()=>[V('circleBars',{count:72,radius:.36,colors:['#ef4444','#f8fafc','#ef4444']}),cover({x:.385,y:.245,w:.23,h:.41}),title('Your Title',.84,.06)]},
 {id:'nebula-drive',name:'Nebula Drive',description:'A living nebula and hyperspace stars around a ring of bars',swatch:['#7c3aed','#22d3ee'],bg:{colors:['#12061f','#1e0b3c']},build:()=>[OV('nebula',{size:1.15,colors:['#7c3aed','#22d3ee','#f472b6']}),OV('starfield',{count:160,colors:['#ffffff','#c4b5fd','#22d3ee']}),V('circleBars',{count:84,radius:.3,colors:['#22d3ee','#a855f7','#f472b6']}),V('particles',{count:220,colors:['#ffffff','#7dd3fc','#c4b5fd']})]},
 {id:'city-skyline',name:'City Skyline',description:'Two skylines whose towers rise with the music and whose windows light up on loud parts',swatch:['#0f1b4d','#fbbf24'],bg:{colors:['#0f1b4d','#1e2a5a','#0a1029']},build:()=>[V('skyline',{count:32,colors:['#0f1b4d','#fbbf24','#fcd34d']}),title('CITY LIGHTS',.05,.07),FX('bloom',{strength:.4,threshold:.7})]},
 {id:'deep-space',name:'Deep Space',description:'Particles burst on drums, bass sphere, feedback trails',swatch:['#3b82f6','#f43f5e'],bg:{colors:['#020617','#0b1026']},build:()=>[V('particles',{count:340,colors:['#93c5fd','#f43f5e','#ffffff']}),V('sphere',{radius:.3,colors:['#3b82f6','#f43f5e','#ffffff']}),FX('bloom',{strength:.6,threshold:.5})]},
 {id:'milky-way',name:'Milky Way',description:'Night-sky photo, stars that streak on the kick, a warm light leak on the lead',swatch:['#312e81','#f59e0b'],bg:{colors:['#312e81','#0f0c29','#050510']},build:()=>[OV('starfield',{count:260,colors:['#ffffff','#e0e7ff','#fde68a']}),OV('lightLeak',{colors:['#f59e0b','#f97316','#312e81']}),V('circleLine',{radius:.3,colors:['#e0e7ff','#818cf8','#f59e0b']})]},
 {id:'neon-pulse',name:'Neon Radial',description:'Radial bars on the mix, a bass ring inside, kick-driven bloom and RGB split',swatch:['#22d3ee','#a855f7'],bg:{colors:['#030014','#0b0620']},build:()=>[V('circleBars',{count:96,radius:.33,amplitude:.7,colors:['#22d3ee','#a855f7','#f472b6']}),V('circleLine',{radius:.2,colors:['#22d3ee','#22d3ee','#a855f7'],amplitude:.8}),FX('bloom',{strength:.5,threshold:.55}),FX('rgbShift',{amount:3})]},
 {id:'cover-pulse',name:'Cover Pulse',description:'Your cover art pulses on the kick inside a ring of bars, with a shockwave on every hit',swatch:['#a855f7','#f59e0b'],needsImage:true,bg:{colors:['#1b1035','#0a0618']},build:()=>[cover({x:.35,y:.2,w:.3,h:.53}),V('circleBars',{count:80,radius:.36,colors:['#f59e0b','#a855f7','#f472b6']}),OV('ripple',{radius:.32,colors:['#f59e0b','#a855f7','#f472b6']})]},
 {id:'liquid-bass',name:'Liquid Bass',description:'A glowing radial wave on the bass in a flowing colour field, ripples on the drums',swatch:['#7e22ce','#06b6d4'],bg:{colors:['#1e0533','#3b0764']},build:()=>[OV('nebula',{colors:['#7e22ce','#06b6d4','#f472b6']}),V('circleLine',{radius:.31,colors:['#06b6d4','#a855f7','#f0abfc'],amplitude:1.1,range:'bass'}),OV('ripple',{radius:.3,colors:['#06b6d4','#a855f7']}),FX('liquidWarp',{amount:.4})]},
 {id:'kick-pump',name:'Kick Pump',description:'The frame pumps on the kick: bass orb, vocal wave, snare glow and hi-hat motes each move on their own stem',swatch:['#4c1d95','#22d3ee'],bg:{colors:['#2e1065','#0f0524']},build:()=>[V('orb',{radius:.27,colors:['#22d3ee','#a855f7','#ffffff']}),V('line',{colors:['#f472b6','#a855f7','#22d3ee']},{frame:{x:.08,y:.62,w:.84,h:.3}}),OV('motes',{count:60,colors:['#f9a8d4','#22d3ee']}),FX('vignette',{amount:.6})]},
 {id:'horizon-wave',name:'Horizon Wave',description:'A neon wave on a horizon line across your cover that swells and glows with the bass, and the artist and track beside it',swatch:['#3f3f46','#f4f4f4'],needsImage:true,bg:{colors:['#18181b','#27272a']},build:()=>[cover({x:0,y:0,w:.52,h:1}),V('neonWave',{horizon:.62,colors:['#f8fafc','#f472b6','#22d3ee']}),artist('Your Artist — Your Track',.9),FX('vignette',{amount:.45})]},
 {id:'neon-tunnel',name:'Neon Tunnel',description:'A 3D tunnel that bulges with the bass, a spinning portal gate and RGB split on hits',swatch:['#f0abfc','#22d3ee'],bg:{colors:['#0a0014','#12002b']},build:()=>[V('tunnel',{colors:['#f0abfc','#22d3ee','#a855f7']}),OV('portal',{radius:.26,colors:['#f0abfc','#22d3ee','#a855f7']}),FX('rgbShift',{amount:4})]},
 {id:'particle-burst',name:'Particle Burst',description:'Particles burst on every drum hit over a dotted equalizer and streaking stars',swatch:['#140a2e','#c4b5fd'],bg:{colors:['#140a2e','#07030f']},build:()=>[OV('starfield',{count:140,colors:['#ffffff','#c4b5fd']}),V('dots',{count:36,colors:['#c4b5fd','#7c3aed','#f472b6']}),V('particles',{count:260,colors:['#e9d5ff','#a78bfa','#f472b6']})]},
 {id:'stage-lights',name:'Stage Lights',description:'Light beams that spread with the bass over a half-circle of bars, haze and a strobe on the big hits',swatch:['#120318','#f472b6'],bg:{colors:['#120318','#1e0525']},build:()=>[OV('beams',{colors:['#f472b6','#22d3ee','#facc15']}),V('circleBars',{count:64,arc:180,radius:.42,colors:['#f472b6','#e879f9','#22d3ee']}),OV('smoke',{count:10,colors:['#c4b5fd']}),FX('bloom',{strength:.6,threshold:.5})]},
 {id:'retro-grid',name:'Synthwave Grid',description:'Neon terrain that rolls with the bass, scanlines and a glitch on hits',swatch:['#f43f5e','#facc15'],bg:{colors:['#1a0533','#3b0764']},build:()=>[V('terrain',{colors:['#f43f5e','#facc15','#22d3ee']}),OV('road',{colors:['#f43f5e','#facc15']}),FX('scanlines',{amount:.6}),FX('glitch',{strength:.35})]},
 {id:'club-strobe',name:'Club Strobe',description:'Mirrored bars, strobe and shockwave on the kick, liquid warp on the bass',swatch:['#f0abfc','#22d3ee'],bg:{colors:['#050510','#0d0221']},build:()=>[V('mirrorBars',{count:56,colors:['#f0abfc','#22d3ee','#a855f7']}),OV('ripple',{radius:.35,colors:['#22d3ee','#f0abfc']}),FX('liquidWarp',{amount:.55}),FX('bloom',{strength:.7,threshold:.45})]},
 {id:'storm-front',name:'Storm Front',description:'Storm clouds and drifting smoke, blue lightning flashes on every hit',swatch:['#1e293b','#7dd3fc'],bg:{colors:['#1e293b','#0b1220']},build:()=>[OV('smoke',{count:22,size:1.4,colors:['#94a3b8']}),V('bars',{count:48,colors:['#7dd3fc','#3b82f6','#e2e8f0']}),OV('meteor',{colors:['#bae6fd','#7dd3fc']}),FX('vignette',{amount:.6})]},
 {id:'ocean-drift',name:'Ocean Drift',description:'Waves on rocks that ripple with the bass, floating bokeh lights',swatch:['#0e7490','#f8fafc'],bg:{colors:['#0e7490','#083344']},build:()=>[OV('bokeh',{count:12,colors:['#a5f3fc','#f0abfc','#fde68a']}),V('line',{colors:['#a5f3fc','#22d3ee','#f8fafc'],fill:true},{frame:{x:0,y:.42,w:1,h:.55}}),V('circleLine',{radius:.24,colors:['#a5f3fc','#67e8f9','#f8fafc']})]},
 {id:'dreamy',name:'Dreamy',description:'Soft sunset gradient, big bokeh, film dust and a faded grade',swatch:['#f9a8d4','#c4b5fd'],bg:{colors:['#f9a8d4','#c4b5fd','#fbcfe8']},build:()=>[OV('bokeh',{count:16,size:1.4,colors:['#fda4af','#fbcfe8','#fef3c7']}),OV('dust',{count:160,colors:['#ffffff']}),title('dreamy',.82,.08),FX('colorGrade',{look:'faded',strength:.7})]},
 {id:'vhs-tape',name:'VHS / Lo-fi',description:'Warm wave line on worn tape: VHS wobble, film grade, a soft flash on hits',swatch:['#f97316','#fde68a'],bg:{colors:['#2b1608','#120a04']},build:()=>[V('line',{colors:['#f97316','#fde68a','#f43f5e'],fill:false}),FX('vhs',{amount:.9}),FX('filmGrain',{amount:.16}),FX('colorGrade',{look:'warm',strength:.6})]},
 {id:'oscilloscope',name:'Oscilloscope',description:'A green phosphor trace that scrolls with the song on a curved CRT screen',swatch:['#03140a','#4ade80'],bg:{colors:['#03140a','#010805']},build:()=>[V('scope',{colors:['#4ade80','#22c55e','#a7f3d0']}),FX('vignette',{amount:.75}),FX('scanlines',{amount:.35})]},
 {id:'minimal-bars',name:'Minimal Bars',description:'Clean white bars with a faint delayed echo and a type-only title',swatch:['#0a0a0a','#f5f5f5'],bg:{colors:['#0a0a0a','#050505']},build:()=>[V('bars',{count:44,colors:['#f5f5f5','#d4d4d8','#a1a1aa'],glow:.12}),title('Your Title',.82,.08),FX('vignette',{amount:.35})]},
 {id:'stem-stack',name:'Stem Stack',description:'One mirrored bar row per stem, each in its stem colour',swatch:['#f97316','#22d3ee'],bg:{colors:['#0b0d12','#11141c']},build:()=>[V('mirrorBars',{count:48,colors:['#f97316','#fb923c','#fdba74']},{frame:{x:.05,y:.02,w:.9,h:.3}}),V('mirrorBars',{count:48,colors:['#22d3ee','#38bdf8','#7dd3fc']},{frame:{x:.05,y:.35,w:.9,h:.3}}),V('mirrorBars',{count:48,colors:['#a3e635','#84cc16','#bef264']},{frame:{x:.05,y:.68,w:.9,h:.3}})]},
 {id:'audiogram',name:'Classic Audiogram',description:'Clean bars and a title, like the WaveVisual editor',swatch:['#ffffff','#0ea5e9'],bg:{colors:['#ffffff','#eef2f7']},build:()=>[EL('text',{text:'Your Title',fontFamily:'Inter',size:.58,color:'#0f172a',align:'center',weight:800},{name:'Title',frame:{x:.1,y:.14,w:.8,h:.12}}),V('waveform',{colors:['#0ea5e9','#0284c7','#38bdf8']},{frame:{x:.06,y:.62,w:.88,h:.3}}),EL('text',{text:'Your Artist — Your Track',fontFamily:'Inter',size:.5,color:'#64748b',align:'center',weight:500},{name:'Artist',frame:{x:.1,y:.9,w:.8,h:.06}})]},
 {id:'lyric-video',name:'Lyric Video',description:'Big animated words that follow the singing, over a simple background. Paste lyrics or an LRC file in the Lyrics panel.',swatch:['#0ea5e9','#a855f7'],bg:{colors:['#05060a','#111827']},build:()=>[{kind:'lyrics',type:'lyrics',name:'Lyrics',params:{size:.075,color:'#ffffff',fontFamily:'Inter',weight:800,glow:.5},frame:{x:.05,y:.72,w:.9,h:.22}}]},
];

global.WMV={VIS,OVERLAYS,EFFECTS,ELEMENT_TYPES,TEMPLATES,TRANSITIONS,_trNorm,/*_TR_SEQUENTIAL*/transitionMod,computeTrMods,drawScene,drawBackground,fakeFrame,fakeScope,applyReact,defaultsFor,clipBox,clamp,lerp,hexRgb,rgba,binsAt,mixHex,seededRand,makeGrad,P,_rxState,fxAudioTime,fxAudioGate,fxAudioSignal,_fxAudioClock,motionMods,motionEase,rxRawValue,rxShape,motionOffsetAt,motionPathPoints};
})(window);
