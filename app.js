(function(){
'use strict';
const B=window.BOOK, parts=B.parts;
let SEG=window.SEGMENTS;
// part offsets come from the audio files themselves (s01-s03, s04-s06, s07-s09, s10-s12),
// so the timeline is continuous by construction and never drifts from the real durations.
const off=[];
if(SEG && SEG.length){
  for(let i=0;i<parts.length;i++){ off.push(SEG[i*3]?SEG[i*3][0]:0); }
}else{
  let acc=0; parts.forEach(p=>{off.push(acc); acc+=p.dur;});
}
const TOTAL = (SEG && SEG.length) ? SEG[SEG.length-1][1] : parts.reduce((a,p)=>a+p.dur,0);
if(!SEG) SEG=parts.map((p,i)=>[off[i],off[i]+p.dur,'audio/part'+(i+1)+'.mp3']);
const segStarts=SEG.map(s=>s[0]);
const TOCG=(window.TOC||[]).map(e=>({t:e.t,l:e.l,g:(off[e.p-1]!==undefined?off[e.p-1]:(SEG[e.p-1]?SEG[e.p-1][0]:0))+e.s})).sort((x,y)=>x.g-y.g);
function tocIndexFor(t){ let lo=0,hi=TOCG.length-1,ans=-1; while(lo<=hi){const m=(lo+hi)>>1; if(TOCG[m].g<=t){ans=m;lo=m+1;}else hi=m-1;} return ans; }

const flow=document.getElementById('flow'), reader=document.getElementById('reader');
const pageNum=document.getElementById('pageNum'), fill=document.getElementById('fill');
const pageChip=document.getElementById('pageChip');
const bufEl=document.getElementById('buf'), knob=document.getElementById('knob');
const track=document.getElementById('track'), tip=document.getElementById('tip');
const tcur=document.getElementById('tcur'), ttot=document.getElementById('ttot');
const playBtn=document.getElementById('play'), speedBtn=document.getElementById('speedBtn');
const speedLbl=document.getElementById('speedLbl'), speedMenu=document.getElementById('speedMenu');
const jumpBtn=document.getElementById('jump');
const resumeBox=document.getElementById('resume'), resumeTxt=document.getElementById('resumeTxt');
const resumeGo=document.getElementById('resumeGo'), resumeStart=document.getElementById('resumeFromStart');

let SENT=[], WORDS=[];
let curSent=-1, curWord=-1, curSeg=-1, started=false, playing=false, dragging=false;
let lastSentEl=null, lastWordEl=null;
let lastPage=null, userScrolledAt=0, autoScrollAt=0, rafId=0;

const AR='٠١٢٣٤٥٦٧٨٩';
const ar=n=>String(n).replace(/\d/g,d=>AR[+d]);
function fmt(s){
  s=Math.max(0,Math.floor(s||0));
  const h=Math.floor(s/3600), m=Math.floor((s%3600)/60), x=s%60;
  return (h?ar(h)+':':'')+ar(String(m).padStart(2,'0'))+':'+ar(String(x).padStart(2,'0'));
}

/* ---------- build the text ---------- */
function build(){
  const frag=document.createDocumentFragment();
  const tp=document.createElement('div');
  tp.className='titlepage';
  tp.innerHTML='<h1></h1><p class="sub"></p><p class="au"></p><p class="orn">❖</p>';
  tp.querySelector('h1').textContent=B.title;
  tp.querySelector('.sub').textContent=B.sub;
  tp.querySelector('.au').textContent=B.author;
  frag.appendChild(tp);
  const headNames=['الأول','الثاني','الثالث','الرابع','الخامس','السادس'];

  parts.forEach((p,pi)=>{
    if(pi>0){
      const h=document.createElement('div'); h.className='parthead';
      h.textContent='الجزء '+(headNames[pi]||ar(pi+1));
      frag.appendChild(h);
    }
    let shownPage=null;
    p.u.forEach((u,ui)=>{
      const text=u[0], a=off[pi]+u[1], b=off[pi]+u[2], page=u[3], wsrc=u[4];
      if(page && page!==shownPage){
        const pn=document.createElement('span'); pn.className='pnum'; pn.textContent=ar(page);
        frag.appendChild(pn); shownPage=page;
      }
      const span=document.createElement('span'); span.className='u';
      const words=text.split(/\s+/).filter(Boolean);
      const wordStart=WORDS.length;
      if(wsrc && wsrc.length===words.length){
        words.forEach((w,k)=>{
          const ws=document.createElement('span'); ws.className='w'; ws.textContent=w;
          const t0=off[pi]+wsrc[k][1], t1=off[pi]+wsrc[k][2];
          ws.dataset.t=t0.toFixed(3);
          span.appendChild(ws); span.appendChild(document.createTextNode(' '));
          WORDS.push({t0:t0,t1:t1,el:ws});
        });
      }else{
        // fallback: spread by character count inside the sentence
        let tot=0; const wl=words.map(w=>{const l=w.length+1; tot+=l; return l;});
        let wa2=0;
        words.forEach((w,k)=>{
          const wa=a+(b-a)*wa2/tot; wa2+=wl[k];
          const wb=a+(b-a)*wa2/tot;
          const ws=document.createElement('span'); ws.className='w'; ws.textContent=w;
          ws.dataset.t=wa.toFixed(3);
          span.appendChild(ws); span.appendChild(document.createTextNode(' '));
          WORDS.push({t0:wa,t1:wb,el:ws});
        });
      }
      frag.appendChild(span);
      SENT.push({a:a,b:b,el:span,page:page,ws:wordStart,we:WORDS.length});
    });
  });
  flow.appendChild(frag);
  // chapter headings inside the reading flow
  if(TOCG.length && SENT.length){
    TOCG.forEach(e=>{
      if(e.l>2) return;
      let lo=0,hi=SENT.length;
      while(lo<hi){const m=(lo+hi)>>1; if(SENT[m].a<e.g) lo=m+1; else hi=m;}
      const tgt=SENT[lo]?SENT[lo].el:null;
      if(!tgt||!tgt.parentNode) return;
      const hd=document.createElement('div');
      hd.className='chaphead l'+e.l;
      hd.textContent=e.t;
      tgt.parentNode.insertBefore(hd,tgt);
      e.hd=hd;
    });
  }
  // WORDS are already in document order, which is time order
  ttot.textContent=fmt(TOTAL);
}

/* ---------- binary search ---------- */
function segIndexFor(t){
  let lo=0,hi=segStarts.length-1,ans=0;
  while(lo<=hi){const m=(lo+hi)>>1; if(segStarts[m]<=t){ans=m;lo=m+1;}else hi=m-1;}
  return ans;
}
function sentIndexFor(t){
  let lo=0,hi=SENT.length-1,ans=0;
  while(lo<=hi){const m=(lo+hi)>>1; if(SENT[m].a<=t){ans=m;lo=m+1;}else hi=m-1;}
  return ans;
}
function wordIndexFor(t){
  let lo=0,hi=WORDS.length-1,ans=-1;
  while(lo<=hi){const m=(lo+hi)>>1; if(WORDS[m].t0<=t){ans=m;lo=m+1;}else hi=m-1;}
  if(ans>=0 && t>WORDS[ans].t1+0.6) return ans; // keep last word highlighted in pauses
  return ans;
}

/* ---------- audio ---------- */
const audio=new Audio();
audio.preload='metadata';
let pendingPlay=false;
let pendingT=null, pendingAt=0;   // intended position while a seek into a not-yet-loaded file is in flight

function rawT(){ return curSeg<0?0:(SEG[curSeg][0]+(audio.currentTime||0)); }
function gt(){
  const raw=rawT();
  if(pendingT!==null){
    if(Math.abs(raw-pendingT)<=2){ pendingT=null; return raw; }
    if(Date.now()-pendingAt>8000){ pendingT=null; return raw; }
    return pendingT;
  }
  return raw;
}

function loadSeg(i,cb){
  if(curSeg===i && audio.src){ if(cb)cb(); return; }
  curSeg=i; audio.src=SEG[i][2]; audio.load();
  if(cb) audio.addEventListener('loadedmetadata',cb,{once:true});
}
function applyTime(local,play){
  const set=()=>{
    try{ audio.currentTime=local; }catch(e){}
    if(play) audio.play().catch(()=>{});
    render(true);
  };
  if(audio.readyState>=1) set();
  else audio.addEventListener('loadedmetadata',set,{once:true});
}
function seekGlobal(t,play){
  t=Math.max(0,Math.min(TOTAL-0.4,t));
  const i=segIndexFor(t), local=Math.max(0,t-SEG[i][0]);
  pendingT=t; pendingAt=Date.now();
  window.__lastSeek=t;
  if(i!==curSeg){ curSeg=i; audio.src=SEG[i][2]; audio.load(); }
  applyTime(local,play);
  curSent=-1; curWord=-1; render(true);
  save();
}

/* ---------- progress paint ---------- */
function paintProgress(t){
  const pct=Math.min(100,Math.max(0,t/TOTAL*100));
  fill.style.width=pct.toFixed(3)+'%';
  if(knob) knob.style.insetInlineStart='calc('+pct.toFixed(3)+'% - '+(pct/100*11).toFixed(2)+'px)';
  // buffered
  let bufEnd=0;
  try{
    if(curSeg>=0 && audio.buffered.length){
      bufEnd=SEG[curSeg][0]+audio.buffered.end(audio.buffered.length-1);
    }
  }catch(e){}
  if(bufEnd>t) bufEl.style.width=Math.min(100,bufEnd/TOTAL*100).toFixed(3)+'%';
  tcur.textContent=fmt(t);
}

/* ---------- highlight ---------- */
function scrollToEl(el,off){
  if(!el) return;
  const rr=reader.getBoundingClientRect(), er=el.getBoundingClientRect();
  if(off===undefined){
    const cb=document.getElementById('chapbar');
    off=(cb?cb.getBoundingClientRect().bottom-rr.top:0)+10;
  }
  const top=Math.max(0, reader.scrollTop+(er.top-rr.top)-off);
  autoScrollAt=Date.now()+1400;
  reader.scrollTo({top:top,behavior:'instant'});
}
function jumpTo(t,hd){
  const i=sentIndexFor(t);
  const s=SENT[i];
  scrollToEl(hd || (s?s.el:null));
}
function ensureVisible(el){
  // never pull the page back while he is reading somewhere else
  if(Date.now()-userScrolledAt<7000) return;
  const rr=reader.getBoundingClientRect(), er=el.getBoundingClientRect();
  const band=rr.height*0.26;
  const offTop=er.top-rr.top;
  if(offTop<band || er.bottom>rr.bottom-band*0.7){
    const target=Math.max(0, reader.scrollTop+offTop-rr.height*0.32);
    autoScrollAt=Date.now()+1400;
    reader.scrollTo({top:target,behavior:'smooth'});
  }
}
function render(force){
  const t=gt();
  paintProgress(t);
  updateChap(t);
  const si=sentIndexFor(t);
  if(si!==curSent){
    if(lastSentEl) lastSentEl.classList.remove('cur');
    curSent=si;
    const rec=SENT[si];
    if(rec){
      rec.el.classList.add('cur'); lastSentEl=rec.el;
      if(started && !dragging) ensureVisible(rec.el);
      if(rec.page && rec.page!==lastPage){
        lastPage=rec.page; pageNum.textContent=ar(rec.page);
        if(pageChip) pageChip.textContent='ص '+ar(rec.page);
        pageNum.classList.add('flip');
        setTimeout(()=>pageNum.classList.remove('flip'),260);
      }
    }
  }
  const wi=wordIndexFor(t);
  if(wi!==curWord){
    if(lastWordEl) lastWordEl.classList.remove('cur');
    curWord=wi;
    if(wi>=0 && WORDS[wi]){ WORDS[wi].el.classList.add('cur'); lastWordEl=WORDS[wi].el; }
    else lastWordEl=null;
  }
  updateJump();
}

/* ---------- loop ---------- */
function tick(){
  if(!playing) return;
  render();
  prefetchNext(gt());
  rafId=requestAnimationFrame(tick);
}
function startLoop(){ cancelAnimationFrame(rafId); rafId=requestAnimationFrame(tick); }

/* ---------- sticky chapter bar ---------- */
let chap1=null, chap2=null, cb1El=null, cb2El=null, chapBarEl=null, lastChapH=-1;
function updateChap(t){
  if(!chapBarEl){ chapBarEl=document.getElementById('chapbar'); cb1El=document.getElementById('cb1'); cb2El=document.getElementById('cb2'); }
  if(!chapBarEl) return;
  if(!TOCG.length){ chapBarEl.hidden=true; return; }
  if(chapBarEl.hidden) chapBarEl.hidden=false;
  const i=Math.max(0,tocIndexFor(t));
  let l1='',l2='';
  for(let k=i;k>=0;k--){ const e=TOCG[k]; if(e.l===1){ l1=e.t; break; } if(e.l===2 && !l2) l2=e.t; }
  if(!l1) l1=TOCG[0].t;
  if(l1!==chap1){ chap1=l1; cb1El.textContent=l1; }
  if(l2!==chap2){ chap2=l2; cb2El.textContent=l2; }
  const hh=chapBarEl.offsetHeight;
  if(hh!==lastChapH){ lastChapH=hh; document.documentElement.style.setProperty('--chap-h',hh+'px'); }
}

/* ---------- jump-back pill ---------- */
function updateJump(){
  if(panel && !panel.hidden) { try{ nowBox.textContent='أنت الآن عند '+labelFor(gt()); }catch(e){} }
  if(!started || curSent<0 || !SENT[curSent]){ jumpBtn.classList.remove('show'); return; }
  const rr=reader.getBoundingClientRect(), er=SENT[curSent].el.getBoundingClientRect();
  const outside = er.bottom < rr.top+10 || er.top > rr.bottom-10;
  jumpBtn.classList.toggle('show', outside);
}

/* ---------- storage ---------- */
const KEY='mbf.reader.v3';
let saveTimer=0;
function save(){
  try{
    localStorage.setItem(KEY,JSON.stringify({t:gt(),rate:audio.playbackRate,ts:Date.now()}));
  }catch(e){}
}
function saveThrottled(){ const now=Date.now(); if(now-saveTimer>4000){ saveTimer=now; save(); } }
function restore(){
  try{ const st=JSON.parse(localStorage.getItem(KEY)||'null'); if(!st) return null; return st; }catch(e){ return null; }
}

/* ---------- speed menu ---------- */
const RATES=[0.8,1,1.15,1.3,1.5,1.75,2];
function buildSpeedMenu(){
  speedMenu.innerHTML='';
  RATES.forEach(r=>{
    const b=document.createElement('button');
    b.type='button';
    b.setAttribute('role','menuitemradio');
    b.textContent=(r===1?'١':ar(String(r).replace('.','٫')))+'×';
    b.dataset.rate=r;
    b.setAttribute('aria-checked',String(Math.abs(audio.playbackRate-r)<0.001));
    b.addEventListener('click',()=>{
      audio.playbackRate=r; speedLbl.textContent=b.textContent;
      buildSpeedMenu(); closeMenu(); save();
    });
    speedMenu.appendChild(b);
  });
}
function openMenu(){ speedMenu.hidden=false; buildSpeedMenu(); }
function closeMenu(){ speedMenu.hidden=true; }
speedBtn.addEventListener('click',e=>{ e.stopPropagation(); speedMenu.hidden?openMenu():closeMenu(); });
document.addEventListener('click',e=>{ if(!speedMenu.hidden && !speedMenu.contains(e.target) && e.target!==speedBtn) closeMenu(); });

/* ---------- controls ---------- */
playBtn.addEventListener('click',()=>{
  if(audio.paused){ started=true; audio.play().catch(()=>{}); }
  else audio.pause();
});
audio.addEventListener('play',()=>{ playing=true; started=true; playBtn.classList.add('playing'); playBtn.title='إيقاف مؤقت'; hideResume(); startLoop(); });
audio.addEventListener('pause',()=>{ playing=false; playBtn.classList.remove('playing'); playBtn.title='تشغيل'; cancelAnimationFrame(rafId); render(); save(); updateJump(); });
audio.addEventListener('timeupdate',()=>{ if(!playing) render(); saveThrottled(); });
audio.addEventListener('ended',()=>{
  if(curSeg<SEG.length-1){ loadSeg(curSeg+1,()=>{ audio.play().catch(()=>{}); }); }
  else { playing=false; playBtn.classList.remove('playing'); }
});
audio.addEventListener('error',()=>{ /* keep silent, the bar stays usable */ });
audio.addEventListener('seeked',()=>{ if(!playing) render(true); });
audio.addEventListener('loadedmetadata',()=>{ if(!playing) render(true); });
let prefetched=-1;
function prefetchNext(t){
  const i=segIndexFor(t);
  if(i+1>=SEG.length || prefetched===i+1) return;
  if(SEG[i][1]-t<30){ prefetched=i+1; try{ const w=new Audio(); w.preload='auto'; w.src=SEG[i+1][2]; w.load(); }catch(e){} }
}
/* buffering state on the play button */
function setBuffering(on){ playBtn.classList.toggle('buffering',!!on); }
audio.addEventListener('waiting',()=>setBuffering(true));
audio.addEventListener('playing',()=>setBuffering(false));
audio.addEventListener('canplay',()=>setBuffering(false));

document.getElementById('prev').addEventListener('click',()=>scrollByPage(-1));
document.getElementById('next').addEventListener('click',()=>scrollByPage(1));
function scrollByPage(dir){
  const first=SENT[sentIndexFor(gt())];
  if(first){
    const rr=reader.getBoundingClientRect(), er=first.el.getBoundingClientRect();
    if((dir>0 && er.top>rr.bottom-40) || (dir<0 && er.bottom<rr.top+40)){
      reader.scrollTo({top:Math.max(0,reader.scrollTop+(er.top-rr.top)-rr.height*0.3),behavior:'smooth'});
      return;
    }
  }
  reader.scrollBy({top:dir*reader.clientHeight*0.9,behavior:'smooth'});
}

/* progress scrubbing */
function fracFromEvent(e){
  const r=track.getBoundingClientRect();
  const x=(e.touches?e.touches[0].clientX:e.clientX);
  return Math.min(1,Math.max(0,(r.right-x)/r.width));
}
let wasPlaying=false, lastFrac=0;
function scrubStart(e){
  dragging=true; wasPlaying=!audio.paused; track.classList.add('drag');
  try{ track.setPointerCapture(e.pointerId); }catch(_){}
  audio.pause(); scrubMove(e);
  track.addEventListener('pointermove',scrubMove);
  track.addEventListener('pointerup',scrubEnd);
  track.addEventListener('pointercancel',scrubEnd);
}
function scrubMove(e){
  if(!dragging) return;
  const f=fracFromEvent(e), t=f*TOTAL;
  lastFrac=f;
  paintProgress(t);
  const r=track.getBoundingClientRect();
  tip.style.insetInlineStart=(f*100).toFixed(2)+'%';
  tip.textContent=fmt(t);
}
function scrubEnd(e){
  if(!dragging) return;
  dragging=false; track.classList.remove('drag');
  track.removeEventListener('pointermove',scrubMove);
  track.removeEventListener('pointerup',scrubEnd);
  track.removeEventListener('pointercancel',scrubEnd);
  try{ track.releasePointerCapture(e.pointerId); }catch(_){}
  const f=(e && e.type!=='pointercancel' && (e.clientX||e.touches)) ? fracFromEvent(e) : lastFrac;
  seekGlobal(f*TOTAL, wasPlaying);
}
track.addEventListener('pointerdown',e=>{ e.preventDefault(); scrubStart(e); });

/* click a word = start exactly there */
flow.addEventListener('click',e=>{
  const w=e.target.closest('.w'); if(!w) return;
  const t=parseFloat(w.dataset.t);
  started=true; userScrolledAt=0;
  w.classList.add('flash');
  setTimeout(()=>w.classList.remove('flash'),480);
  seekGlobal(t,true);
});

jumpBtn.addEventListener('click',()=>{
  const rec=SENT[curSent]; if(!rec) return;
  userScrolledAt=0;
  autoScrollAt=Date.now()+1400;
  const rr=reader.getBoundingClientRect(), er=rec.el.getBoundingClientRect();
  reader.scrollTo({top:Math.max(0,reader.scrollTop+(er.top-rr.top)-rr.height*0.32),behavior:'smooth'});
});

/* keyboard */
window.addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT') return;
  if(e.code==='Space'){ e.preventDefault(); playBtn.click(); }
  else if(e.key==='ArrowLeft'||e.key==='PageUp'){ e.preventDefault(); scrollByPage(-1); }
  else if(e.key==='ArrowRight'||e.key==='PageDown'){ e.preventDefault(); scrollByPage(1); }
  else if(e.key==='Home'){ seekGlobal(0,false); reader.scrollTo({top:0,behavior:'smooth'}); }
  else if(e.key==='Escape'){ closeMenu(); }
});

/* touch: native scrolling stays native. Any manual scroll pauses the auto-follow for a while,
   so the page no longer fights the finger while the audio is playing. */
reader.addEventListener('pointerdown',()=>{ userScrolledAt=Date.now(); },{passive:true});
reader.addEventListener('touchstart',()=>{ userScrolledAt=Date.now(); },{passive:true});
reader.addEventListener('wheel',()=>{ userScrolledAt=Date.now(); },{passive:true});

reader.addEventListener('scroll',()=>{
  if(Date.now()>autoScrollAt) userScrolledAt=Date.now();
  updateJump();
},{passive:true});

/* resume toast */
function showResume(t){
  resumeTxt.textContent='واصلنا من حيث توقفت · '+fmt(t);
  resumeBox.hidden=false;
  resumeGo.onclick=()=>{ hideResume(); started=true; seekGlobal(t,true); };
  resumeStart.onclick=()=>{ hideResume(); seekGlobal(0,false); reader.scrollTo({top:0,behavior:'smooth'}); };
  setTimeout(hideResume,12000);
}
function hideResume(){ resumeBox.classList.add('out'); setTimeout(()=>{resumeBox.hidden=true;resumeBox.classList.remove('out');},400); }


/* ---------- index panel & bookmarks ---------- */
const BK='mbf.bm.v1';
const panel=document.getElementById('panel'), scrim=document.getElementById('scrim');
const nowBox=document.getElementById('nowBox'), bmList=document.getElementById('bmList');
let activeTocRow=null;
const tocBtn=document.getElementById('tocBtn'), bmBtn=document.getElementById('bmBtn');

function loadBm(){ try{ return JSON.parse(localStorage.getItem(BK)||'[]'); }catch(e){ return []; } }
function saveBm(a){ try{ localStorage.setItem(BK, JSON.stringify(a.slice(0,50))); }catch(e){} }
function pageAt(t){ const s=SENT[sentIndexFor(t)]; return (s&&s.page)?s.page:null; }
function labelFor(t){ const p=pageAt(t); return (p? 'صفحة '+ar(p)+' · ':'')+fmt(t); }
function addBm(){ const a=loadBm(); a.unshift({t:Math.round(gt()*10)/10, label:labelFor(gt()), ts:Date.now()}); saveBm(a); renderPanel(); }
function delBm(i){ const a=loadBm(); a.splice(i,1); saveBm(a); renderPanel(); }

function mkItem(label, sub, onGo, onDel, active){
  const row=document.createElement('div'); row.className='item'+(active?' active':'');
  const b=document.createElement('button'); b.className='lbl'; b.style.textAlign='start';
  b.textContent=label; b.onclick=onGo; row.appendChild(b);
  const t=document.createElement('span'); t.className='t'; t.textContent=sub; row.appendChild(t);
  if(onDel){ const d=document.createElement('button'); d.className='del'; d.textContent='✕';
    d.title='حذف'; d.onclick=onDel; row.appendChild(d); }
  return row;
}

function renderPanel(){
  const t=gt();
  nowBox.textContent='أنت الآن عند '+labelFor(t);
  bmList.innerHTML='';
  const bms=loadBm();
  if(!bms.length){
    const e=document.createElement('div'); e.className='item'; e.style.color='var(--muted)';
    e.textContent='مفيش بوكماركات لسه.'; bmList.appendChild(e);
  }else{
    bms.forEach((bm,i)=>{
      const ago=Math.round((Date.now()-bm.ts)/60000);
      const sub=ago<60? (ago+' د') : (Math.round(ago/60)+' س');
      bmList.appendChild(mkItem(bm.label, sub,
        ()=>{ seekGlobal(bm.t,false); closePanel(); requestAnimationFrame(()=>jumpTo(bm.t)); },
        ()=>delBm(i), i===0));
    });
  }
  const tl=document.getElementById('tocList');
  activeTocRow=null;
  if(tl){
    tl.innerHTML='';
    const cur=tocIndexFor(t);
    TOCG.forEach((e,i)=>{
      const b=document.createElement('button');
      b.type='button';
      b.className='tocrow l'+e.l+(i===cur?' on':'');
      b.textContent=e.t;
      b.addEventListener('click',()=>{ seekGlobal(e.g+0.05,false); closePanel(); requestAnimationFrame(()=>jumpTo(e.g+0.05,e.hd)); });
      tl.appendChild(b);
      if(i===cur) activeTocRow=b;
    });
  }
}

function openPanel(){ renderPanel(); panel.hidden=false; scrim.hidden=false;
  requestAnimationFrame(()=>{ panel.classList.add('open'); scrim.classList.add('show');
    if(activeTocRow){ try{ activeTocRow.scrollIntoView({block:'center'}); }catch(e){} } }); }
function closePanel(){ panel.classList.remove('open'); scrim.classList.remove('show');
  setTimeout(()=>{ panel.hidden=true; scrim.hidden=true; },260); }

tocBtn.addEventListener('click',e=>{ e.stopPropagation(); panel.hidden?openPanel():closePanel(); });
document.getElementById('panelClose').addEventListener('click',closePanel);
scrim.addEventListener('click',closePanel);
bmBtn.addEventListener('click',e=>{ e.stopPropagation(); addBm();
  bmBtn.classList.add('on'); setTimeout(()=>bmBtn.classList.remove('on'),600);
  const d=document.createElement('div'); d.className='resume'; d.style.zIndex=25;
  d.textContent='اتحفظ بوكمارك · '+labelFor(gt()); document.body.appendChild(d);
  setTimeout(()=>{ d.classList.add('out'); setTimeout(()=>d.remove(),400); },1800); });
document.getElementById('bmAdd').addEventListener('click',()=>{ addBm(); });

/* ---------- boot ---------- */
build();
audio.playbackRate=1;
loadSeg(0);
const m=/#t=(\d+)/.exec(location.hash||'');
const st=restore();
if(st && st.rate && RATES.indexOf(st.rate)>=0){ audio.playbackRate=st.rate; }
speedLbl.textContent=(audio.playbackRate===1?'١':ar(String(audio.playbackRate).replace('.','٫')))+'×';
if(m){
  const t0=parseFloat(m[1]);
  started=true; seekGlobal(t0,false);
}else if(st && st.t>15 && st.t<TOTAL-30){
  seekGlobal(st.t,false);
  showResume(st.t);
}else{
  render(true);
}
requestAnimationFrame(()=>render(true));
if(document.fonts && document.fonts.ready) document.fonts.ready.then(()=>render(true));
window.addEventListener('resize',()=>{ setTimeout(()=>render(true),120); });
setInterval(()=>{ if(playing) save(); },5000);
document.addEventListener('visibilitychange',()=>{ if(document.hidden && playing===false) save(); else save(); });
window.addEventListener('beforeunload',save);
window.addEventListener('pagehide',save);
window.__mbf={lastSeek:()=>window.__lastSeek,audio:audio,seek:seekGlobal,gt:gt,total:()=>TOTAL,words:()=>WORDS,sents:()=>SENT,key:KEY,seg:()=>curSeg,started:()=>started};
})();
