/* Ambient sound beds under the narration.
   - four long (12 min) non-looping beds, crossfaded at random points, so nothing repeats
   - one independent volume per layer
   - routed through Web Audio so the sliders work on iPhone too (iOS ignores el.volume)
   - default: off, and nothing is downloaded until a layer is actually turned on */
(function(){
'use strict';

var LAYERS=[
  {id:'rain',  name:'مطر',            src:'audio/ambient/rain.mp3'},
  {id:'wind',  name:'هوا وشجر',       src:'audio/ambient/wind.mp3'},
  {id:'sea',   name:'بحر',            src:'audio/ambient/sea.mp3'},
  {id:'night', name:'ليل وصراصير',    src:'audio/ambient/night.mp3'}
];
var KEY='mbf.amb.v1';
var FADE_IN=4.0, CROSS=8.0, FADE_OUT=1.2;
var AR='٠١٢٣٤٥٦٧٨٩';
function ar(n){ return String(n).replace(/[0-9]/g,function(d){ return AR[+d]; }); }

var vol={rain:0,wind:0,sea:0,night:0};
var enabled=false;

try{
  var st=JSON.parse(localStorage.getItem(KEY)||'null');
  if(st){
    if(st.vol) LAYERS.forEach(function(L){ if(typeof st.vol[L.id]==='number') vol[L.id]=Math.max(0,Math.min(1,st.vol[L.id])); });
    enabled=!!st.enabled;
  }
}catch(e){}

var ctx=null, master=null, rt={}, els={};

function save(){
  try{ localStorage.setItem(KEY, JSON.stringify({enabled:enabled, vol:vol})); }catch(e){}
}
/* slider 0..1 -> gain. The beds sit about 9 dB under the narration, so full scale is
   a clearly audible bed, and a third of the way up is a quiet one. */
function gainFor(v){ return Math.max(0,Math.min(1,v))*0.5; }

function ensureCtx(){
  if(ctx) return ctx;
  var AC=window.AudioContext||window.webkitAudioContext;
  if(!AC) return null;
  try{ ctx=new AC(); }catch(e){ ctx=null; return null; }
  master=ctx.createGain();
  master.gain.value=0.95;
  master.connect(ctx.destination);
  return ctx;
}
function wakeCtx(){
  ensureCtx();
  if(ctx && ctx.state==='suspended'){ try{ ctx.resume(); }catch(e){} }
}

function makeLayer(id){
  if(rt[id]) return rt[id];
  var L=null;
  LAYERS.forEach(function(x){ if(x.id===id) L=x; });
  if(!L) return null;
  var rec={L:L, els:[], gains:[], cur:0, playing:false, timer:0};
  ensureCtx();
  for(var i=0;i<2;i++){
    var el=new Audio();
    el.preload='auto';
    el.loop=false;
    el.setAttribute('playsinline','');
    el.src=L.src;
    rec.els.push(el);
    var g=null;
    if(ctx){
      try{
        var src=ctx.createMediaElementSource(el);
        g=ctx.createGain(); g.gain.value=0;
        src.connect(g); g.connect(master);
      }catch(e){ g=null; }
    }
    rec.gains.push(g);
    el.addEventListener('ended',function(){
      var self=this;
      var idx=rec.els.indexOf(self);
      if(idx===rec.cur && enabled && vol[id]>0) swap(id);
    });
    el.addEventListener('error',function(){ /* silent: a missing bed just stays quiet */ });
  }
  rt[id]=rec;
  return rec;
}

function setGain(rec,i,v,dur){
  var g=rec.gains[i];
  if(g && ctx){
    var t=ctx.currentTime;
    try{
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value,t);
      g.gain.linearRampToValueAtTime(v,t+Math.max(0.05,dur));
    }catch(e){}
  }else{
    try{ rec.els[i].volume=Math.max(0,Math.min(1,v)); }catch(e){}
  }
}

function offsetFor(el){
  var d=el.duration;
  if(!isFinite(d)||d<20) return 0;
  return 4+Math.random()*Math.max(1,d-40);
}
function playEl(el){
  var p=el.play();
  if(p && p.catch) p.catch(function(){});
}

function startLayer(id){
  var rec=makeLayer(id);
  if(!rec) return;
  wakeCtx();
  var el=rec.els[rec.cur];
  if(rec.playing) { setGain(rec,rec.cur,gainFor(vol[id]),0.3); return; }
  rec.playing=true;
  var go=function(){
    try{ el.currentTime=offsetFor(el); }catch(e){}
    playEl(el);
    setGain(rec,rec.cur,gainFor(vol[id]),FADE_IN);
    setGain(rec,1-rec.cur,0,0.1);
    schedule(rec);
  };
  if(isFinite(el.duration)&&el.duration>20) go();
  else el.addEventListener('loadedmetadata',function once(){ el.removeEventListener('loadedmetadata',once); go(); });
}

function schedule(rec){
  clearTimeout(rec.timer);
  var el=rec.els[rec.cur];
  var d=el.duration;
  var remain;
  if(isFinite(d)&&d>20){
    remain=(d-(el.currentTime||0))-CROSS-6;
    if(remain<20) remain=20;
  }else{
    remain=120;
  }
  rec.timer=setTimeout(function(){
    if(enabled && vol[rec.L.id]>0) swap(rec.L.id);
  }, remain*1000);
}

function swap(id){
  var rec=rt[id];
  if(!rec || !enabled) return;
  var a=rec.cur, b=1-a;
  var eb=rec.els[b];
  var run=function(){
    try{ eb.currentTime=offsetFor(eb); }catch(e){}
    playEl(eb);
    setGain(rec,b,gainFor(vol[id]),CROSS);
    setGain(rec,a,0,CROSS);
    rec.cur=b;
    setTimeout(function(){
      if(rec.cur!==a){ try{ rec.els[a].pause(); }catch(e){} }
    }, CROSS*1000+400);
    schedule(rec);
  };
  if(isFinite(eb.duration)&&eb.duration>20) run();
  else eb.addEventListener('loadedmetadata',function once(){ eb.removeEventListener('loadedmetadata',once); run(); });
}

function stopLayer(id,dur){
  var rec=rt[id];
  if(!rec) return;
  clearTimeout(rec.timer);
  if(!rec.playing) return;
  setGain(rec,rec.cur,0,dur||FADE_OUT);
  var a=rec.cur;
  rec.playing=false;
  setTimeout(function(){
    if(!enabled||vol[id]<=0){ try{ rec.els[a].pause(); }catch(e){} }
  }, (dur||FADE_OUT)*1000+300);
}

function applyAll(){
  if(!enabled){ LAYERS.forEach(function(L){ stopLayer(L.id,FADE_OUT); }); return; }
  wakeCtx();
  LAYERS.forEach(function(L){
    if(vol[L.id]>0) startLayer(L.id);
    else stopLayer(L.id,0.6);
  });
}

/* ---------------- UI ---------------- */
var panel,scrim,rowsEl,powerBtn,headBtn;

function buildUI(){
  headBtn=document.getElementById('ambBtn');
  if(!headBtn) return;

  scrim=document.createElement('div');
  scrim.className='amb-scrim';
  scrim.hidden=true;
  document.body.appendChild(scrim);

  panel=document.createElement('aside');
  panel.className='amb-panel';
  panel.id='ambPanel';
  panel.hidden=true;
  panel.innerHTML=
    '<div class="grab"></div>'+
    '<div class="panel-head">'+
      '<span>الصوت المحيط</span>'+
      '<button id="ambPower" class="amb-power" type="button" aria-pressed="false"><i></i><span>مقفول</span></button>'+
      '<button id="ambClose" class="hbtn" type="button" aria-label="إغلاق">'+
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'+
      '</button>'+
    '</div>'+
    '<div class="amb-body"><div class="amb-rows"></div>'+
    '<p class="amb-hint">كل صوت لوحده. الأصوات طويلة ومش بتتكرر، وبتتشغل مع بعض.</p></div>';
  document.body.appendChild(panel);

  rowsEl=panel.querySelector('.amb-rows');
  powerBtn=panel.querySelector('#ambPower');

  LAYERS.forEach(function(L){
    var row=document.createElement('div');
    row.className='amb-row';
    row.innerHTML=
      '<span class="amb-name">'+L.name+'</span>'+
      '<input class="amb-slider" type="range" min="0" max="100" step="1" value="'+Math.round(vol[L.id]*100)+'" aria-label="'+L.name+'">'+
      '<span class="amb-val">'+ar(Math.round(vol[L.id]*100))+'٪</span>';
    var sl=row.querySelector('input'), val=row.querySelector('.amb-val');
    sl.addEventListener('input',function(){
      var v=+sl.value;
      vol[L.id]=v/100;
      val.textContent=ar(v)+'٪';
      row.classList.toggle('on',v>0);
      if(v>0 && !enabled) setEnabled(true,true);
      if(enabled) applyAll();
      save(); paintState();
    });
    sl.addEventListener('change',function(){ save(); });
    rowsEl.appendChild(row);
  });

  powerBtn.addEventListener('click',function(){ setEnabled(!enabled); });
  panel.querySelector('#ambClose').addEventListener('click',close);
  scrim.addEventListener('click',close);
  headBtn.addEventListener('click',function(e){
    e.stopPropagation();
    if(panel.hidden) open(); else close();
  });
  paintState();
}

function paintState(){
  if(!headBtn) return;
  headBtn.classList.toggle('on',enabled);
  if(powerBtn){
    powerBtn.setAttribute('aria-pressed',enabled?'true':'false');
    powerBtn.classList.toggle('on',enabled);
    powerBtn.querySelector('span').textContent=enabled?'شغال':'مقفول';
  }
  if(rowsEl){
    var rows=rowsEl.querySelectorAll('.amb-row');
    for(var i=0;i<rows.length;i++){
      var inp=rows[i].querySelector('.amb-slider');
      rows[i].classList.toggle('on', +(inp?inp.value:0)>0);
    }
  }
}

function setEnabled(on,fromSlider){
  enabled=!!on;
  if(enabled){
    var any=false;
    LAYERS.forEach(function(L){ if(vol[L.id]>0) any=true; });
    if(!any){
      vol.rain=0.35;
      if(rowsEl){
        var sl=rowsEl.querySelector('.amb-slider');
        if(sl){ sl.value=35; var v=rowsEl.querySelector('.amb-val'); if(v) v.textContent=ar(35)+'٪'; }
      }
    }
    wakeCtx();
  }
  applyAll();
  save();
  paintState();
}

function open(){
  if(!panel) return;
  panel.hidden=false; scrim.hidden=false;
  requestAnimationFrame(function(){ panel.classList.add('open'); scrim.classList.add('show'); });
}
function close(){
  if(!panel) return;
  panel.classList.remove('open'); scrim.classList.remove('show');
  setTimeout(function(){ panel.hidden=true; scrim.hidden=true; },260);
}

/* iOS: the audio context has to be unlocked by a gesture; the first tap anywhere does it */
function unlock(){
  wakeCtx();
  window.removeEventListener('pointerdown',unlock,true);
  window.removeEventListener('touchstart',unlock,true);
}

function boot(){
  buildUI();
  window.addEventListener('pointerdown',unlock,true);
  window.addEventListener('touchstart',unlock,true);
  /* the mix never starts on its own: a saved "on" state waits for the first gesture */
  if(enabled){
    var once=function(){
      window.removeEventListener('pointerdown',once,true);
      applyAll();
    };
    window.addEventListener('pointerdown',once,true);
  }
  /* expose for the reader page and for checks */
  window.__amb={vol:vol, isOn:function(){return enabled;}, setEnabled:setEnabled, layers:LAYERS,
                gains:function(id){ return rt[id]?rt[id].gains.map(function(g){return g?+g.gain.value.toFixed(3):null;}):null; },
                playing:function(id){ return rt[id]?rt[id].playing:false; },
                probe:function(id){ var r=rt[id]; if(!r) return null;
                  return r.els.map(function(e){ return {paused:e.paused, t:+e.currentTime.toFixed(1),
                    dur:isFinite(e.duration)?+e.duration.toFixed(1):null}; }); }};
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
else boot();
})();
