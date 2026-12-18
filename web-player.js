/* Browser playback for Cena. No proxying or changes to origin permissions. */
(function(){
'use strict';
let active=null, generation=0, guide=new Map();
// Defer optional engines to the streams that need them. Version and bytes are pinned.
const formatEngines={
  mpegts:['https://cdn.jsdelivr.net/npm/mpegts.js@1.8.2/dist/mpegts.min.js','sha384-5dPBQ3PLXPelLRMInb+61xzr8qJPwwZaSe8wEUC/p2ffPpuXjjjUPS9OHUHdZkV8','mpegts'],
  dash:['https://cdn.jsdelivr.net/npm/dashjs@5.3.0/dist/modern/umd/dash.mediaplayer.min.js','sha384-TE7FMGZvt9eF4FANW/rDtTlGme7KKKXRc+slKCUo6UA0c903tVjy+N5e5Zc6LUuR','dashjs']
};
const engineJobs=new Map();
function optionalEngine(mode){
  const [src,integrity,name]=formatEngines[mode];
  if(window[name])return Promise.resolve(window[name]);
  if(engineJobs.has(mode))return engineJobs.get(mode);
  const job=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.integrity=integrity;script.crossOrigin='anonymous';script.referrerPolicy='no-referrer';
    script.onload=()=>window[name]?resolve(window[name]):reject(Error('Engine unavailable'));
    script.onerror=()=>{script.remove();reject(Error('Engine unavailable'));};
    script.src=src;document.head.append(script);
  }).catch(err=>{engineJobs.delete(mode);throw err;});
  engineJobs.set(mode,job);return job;
}
async function clearDashManifest(url,signal){
  const r=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!r.ok||Number(r.headers.get('content-length'))>2000000)throw Error('Invalid manifest');
  const t=await r.text();
  if(t.length>2000000||/<!DOCTYPE/i.test(t))throw Error('Invalid manifest');
  const doc=new DOMParser().parseFromString(t,'application/xml');
  if(doc.documentElement.localName!=='MPD'||doc.getElementsByTagNameNS('*','parsererror').length||
      doc.getElementsByTagNameNS('*','ContentProtection').length||
      Array.from(doc.getElementsByTagName('*')).some(e=>e.hasAttributeNS('http://www.w3.org/1999/xlink','href')))
    throw Error('Invalid or protected manifest');
}
async function attachOptional(s,a,url){
  const valid=()=>s===active&&s.attempt===a;
  try{
    if(!window.MediaSource&&!window.ManagedMediaSource)throw Error('MSE unavailable');
    if(a.mode==='dash'){
      a.abort=new AbortController();
      await clearDashManifest(url,a.abort.signal);
      if(!valid())return;
    }
    const lib=await optionalEngine(a.mode);if(!valid())return;
    const v=s.video, onError=()=>{if(valid())fail(s,'startup');};
    if(a.mode==='mpegts'){
      const flags=lib.getFeatureList();
      if(!flags.msePlayback||s.live&&!flags.mseLivePlayback)throw Error('MPEG-TS unavailable');
      const player=lib.createPlayer({type:'mpegts',url,isLive:s.live,cors:true,withCredentials:false},{enableWorker:false,enableStashBuffer:!s.live});
      s.engine={destroy:()=>player.destroy()};
      player.on(lib.Events.ERROR,onError);
      player.attachMediaElement(v);player.load();if(valid())void start(s);
    }else{
      // This bundle excludes the protection module. Never supply license settings.
      const player=lib.MediaPlayer().create();
      s.engine={destroy:()=>player.destroy()};
      player.on(lib.MediaPlayer.events.ERROR,onError);
      player.on(lib.MediaPlayer.events.STREAM_INITIALIZED,()=>{if(valid())void start(s);});
      player.initialize(v,url,false);
    }
  }catch(_){if(valid())fail(s,'startup');}
}
const ui=()=>window.CenaUI||{};
const element=(tag,className,label)=>{const n=document.createElement(tag);if(className)n.className=className;if(label)n.textContent=label;return n;};
const button=(label,fn)=>{const n=element('button','web-player-btn',label);n.type='button';n.onclick=fn;return n;};
function mediaUrl(value){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch(_){return '';}
}
function displayTime(t){if(!Number.isFinite(t)||t<0)t=0;const s=Math.floor(t), h=Math.floor(s/3600), m=Math.floor(s/60)%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s%60).padStart(2,'0');}
function toast(state,line,error){state.note.hidden=!line;state.note.textContent=line||'';state.note.classList.toggle('is-error',!!error);}
function liveStatus(s,status,message=''){if(s.preview&&ui().liveStatus)ui().liveStatus({token:s.args.token,status:status,message});}
const TV_START_MS=17000, TV_FRAME_MS=5600, TV_STALL_MS=14500, TV_RECOVERY_MS=42000;
const noPicture='A fonte tem som, mas não entregou imagem compatível com este navegador.';
function audioOnly(s){
  const item=s.args.item;return !!(item&&(item.audioOnly===true||item.isRadio===true));
}
function frames(v){
  try{const q=v.getVideoPlaybackQuality&&v.getVideoPlaybackQuality();if(q&&Number.isFinite(q.totalVideoFrames))return Math.max(0,q.totalVideoFrames-(q.droppedVideoFrames||0));}catch(_){}
  return Number.isFinite(v.webkitDecodedFrameCount)?v.webkitDecodedFrameCount:null;
}
function markPicture(s,a){
  if(s!==active||s.attempt!==a||s.video.paused||!s.video.videoWidth)return;
  a.frameAt=performance.now();
  if(!s.played){s.everPlayed=true;s.recoveryBy=0;markPlaying(s,'playing');}
}
function markPlaying(s,status){
  clearTimeout(s.timer);s.timer=0;s.loading=false;s.played=true;s.renders=status;
  s.panel.classList.remove('web-gate');toast(s,status==='audio'?'Rádio · transmissão de áudio':'');
  if(s.preview){liveStatus(s,status);position(s);}
  refresh(s);showControls(s);
}
function watchLive(s,a){
  const v=s.video;
  function received(){
    if(s!==active||s.attempt!==a)return;
    if(a.started)markPicture(s,a);
    a.callback=v.requestVideoFrameCallback(received);
  }
  if(!a.radio&&typeof v.requestVideoFrameCallback==='function')a.callback=v.requestVideoFrameCallback(received);
  a.monitor=setInterval(()=>{
    if(s!==active||s.attempt!==a||a.gated)return;
    const now=performance.now(), t=v.currentTime, count=frames(v);
    if(document.hidden){a.frameAt=now;a.motionAt=now;a.since=now;a.mediaTime=t;a.count=count;return;}
    if(a.radio){
      if(!a.started&&now-a.since>TV_START_MS)fail(s,'startup');
      return;
    }
    if(!a.started){
      if(now-a.since>TV_START_MS||(s.recoveryBy&&now>s.recoveryBy))fail(s,'startup');
      return;
    }
    if(v.paused){a.frameAt=now;a.motionAt=now;a.mediaTime=t;a.count=count;return;}
    if(t>a.mediaTime+.05){a.motionAt=now;a.mediaTime=t;}
    if((count!==null&&a.count!==null&&count>a.count)||
       (count===null&&typeof v.requestVideoFrameCallback!=='function'&&a.readyFrame&&v.readyState>=2&&v.videoWidth)){
      markPicture(s,a);
    }
    a.count=count;
    // The clocks can move with a valid audio track while no video frames are decoded.
    if(!s.played&&s.recoveryBy&&now>s.recoveryBy)fail(s,'startup');
    else if(now-a.frameAt>TV_FRAME_MS&&now-a.motionAt<2300&&t>a.initialTime+.25)fail(s,'noVideo');
    else if(now-a.motionAt>TV_STALL_MS)fail(s,'startup');
  },450);
}
function remember(s,next,report){
  if(s.live)return;
  const v=s.video, pos=Math.floor(v.currentTime*1000), dur=Math.floor(v.duration*1000);
  if(!(Number.isFinite(pos)&&Number.isFinite(dur)&&dur>0))return;
  const payload={item:s.args.item,key:s.args.playbackKey,season:s.args.season,episode:s.args.episode,positionMs:pos,durationMs:dur,nextEpisode:!!next};
  try{if(window.CenaWebStore)window.CenaWebStore.saveProgress(payload);}catch(_){}
  if(report&&ui().playbackResult)ui().playbackResult(payload);
}
function stopTransport(s){
  clearTimeout(s.timer);s.timer=0;
  if(s.attempt){
    const a=s.attempt;s.attempt=null;
    if(a.abort)a.abort.abort();
    clearInterval(a.monitor);
    if(a.callback!=null&&s.video.cancelVideoFrameCallback)s.video.cancelVideoFrameCallback(a.callback);
  }
  if(s.engine){const engine=s.engine;s.engine=null;try{engine.destroy();}catch(_){}}
  s.video.removeAttribute('src');
  s.video.querySelectorAll('track').forEach(n=>n.remove());
  s.video.load();
}
function close(s,report=true,next=false){
  if(!s||s!==active)return;
  active=null;
  if(!s.live&&report){refresh(s,true);remember(s,next,false);}
  if(fullscreenElement()===s.panel)leaveNativeFullscreen();
  if(s.persist)s.persist.disconnect();
  clearInterval(s.epgTimer);clearTimeout(s.osdTimer);
  stopTransport(s);s.panel.remove();
  document.body.classList.remove('web-player-open');
  if(s.previous&&s.previous.isConnected&&report){
    try{s.previous.focus({preventScroll:true});}catch(_){}
  }
  if(s.preview&&s.expanded&&report&&ui().liveFullscreenClosed)ui().liveFullscreenClosed();
  if(!s.live&&report)rememberResult(s,next);
}
// Capture position before detaching/resetting the element.
function rememberResult(s,next){
  const pos=s.lastPosition,dur=s.lastDuration;
  if(s.args.item&&ui().playbackResult&&(Number.isFinite(dur)&&dur>0||next))
    ui().playbackResult({item:s.args.item,key:s.args.playbackKey,season:s.args.season,episode:s.args.episode,positionMs:pos||0,durationMs:dur||0,nextEpisode:!!next});
}
function position(s){
  if(!s.preview||s.expanded||s!==active)return;
  const frame=document.querySelector('.live-screen');
  const mast=document.querySelector('.mast');
  const modal=document.querySelector('#overlays');
  if(s.unavailable||!frame||modal&&modal.firstElementChild){s.panel.hidden=true;return;}
  const b=frame.getBoundingClientRect(), vp=window.visualViewport;
  const left=Math.max(0,b.left,vp?vp.offsetLeft:0),
    right=Math.min(innerWidth,b.right,vp?vp.offsetLeft+vp.width:innerWidth),
    top=Math.max(0,b.top,mast?mast.getBoundingClientRect().bottom:0,vp?vp.offsetTop:0),
    bottom=Math.min(innerHeight,b.bottom,vp?vp.offsetTop+vp.height:innerHeight);
  if(right-left<4||bottom-top<4){s.panel.hidden=true;return;}
  s.panel.hidden=false;
  for(const [k,v] of Object.entries({top:b.top,left:b.left,width:b.width,height:b.height}))s.panel.style[k]=v+'px';
  // Keep the same video geometry when the phone viewport cuts part of the preview off.
  s.panel.style.clipPath='inset('+[top-b.top,b.right-right,b.bottom-bottom,left-b.left].map(x=>Math.max(0,x)+'px').join(' ')+')';
}
function showControls(s){
  s.panel.classList.remove('web-osd-hidden');clearTimeout(s.osdTimer);
  if(s.preview&&!s.expanded||s.video.paused||!s.played||!s.tracks.hidden)return;
  s.osdTimer=setTimeout(()=>{if(s===active&&s.played&&!s.video.paused&&s.tracks.hidden)s.panel.classList.add('web-osd-hidden');},5000);
}
function expand(s,enabled,native=false){
  if(!s||s!==active||!s.preview)return false;
  s.expanded=enabled;s.fullButton.textContent=enabled?'Sair da tela cheia':'Tela cheia';s.panel.classList.toggle('web-mini',!enabled);s.panel.classList.toggle('web-stage',enabled);
  document.body.classList.toggle('web-player-open',enabled);
  if(enabled){
    s.panel.hidden=false;
    if(native)enterNativeFullscreen(s);
    if(s.autosilenced){s.video.muted=false;s.autosilenced=false;}
    if(s.video.paused)start(s,true);
    s.exit.focus({preventScroll:true});showControls(s);
  }else{
    if(fullscreenElement()===s.panel)leaveNativeFullscreen();
    clearTimeout(s.osdTimer);s.panel.classList.remove('web-osd-hidden');
    position(s);
    if(ui().liveFullscreenClosed)ui().liveFullscreenClosed();
  }
  return true;
}
function fullscreenElement(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
function leaveNativeFullscreen(){
  const exit=document.exitFullscreen||document.webkitExitFullscreen;
  if(exit)try{Promise.resolve(exit.call(document)).catch(()=>{});}catch(_){}
}
function enterNativeFullscreen(s){
  if(fullscreenElement()===s.panel)return;
  const enter=s.panel.requestFullscreen||s.panel.webkitRequestFullscreen;
  const nativeVideo=()=>{
    if(s===active&&s.video.videoWidth&&s.video.webkitEnterFullscreen)
      try{s.video.webkitEnterFullscreen();}catch(_){}
  };
  // CSS fullscreen remains in place when the browser denies native fullscreen.
  if(enter){try{Promise.resolve(enter.call(s.panel)).catch(nativeVideo);}catch(_){nativeVideo();}}
  else nativeVideo();
}
function fullscreen(s){
  if(s.preview){
    if(s.expanded)expand(s,false);else expand(s,true,true);
  }else if(fullscreenElement()===s.panel)leaveNativeFullscreen();
  else enterNativeFullscreen(s);
}
function nativeFullscreenChanged(){
  const s=active;if(!s||!s.preview)return;
  if(fullscreenElement()===s.panel){s.nativeEntered=true;return;}
  if(s.nativeEntered){s.nativeEntered=false;if(s.expanded)expand(s,false);}
}
document.addEventListener('fullscreenchange',nativeFullscreenChanged);
document.addEventListener('webkitfullscreenchange',nativeFullscreenChanged);
function audioSelector(s){
  const v=s.video, engine=s.attempt?.mode==='mse'?s.engine:null;
  const getAudio=()=>engine?(engine.audioTracks||[]):v.audioTracks?Array.from(v.audioTracks):[];
  const getSubs=()=>engine?(engine.subtitleTracks||[]):Array.from(v.textTracks||[]);
  const row=element('div','web-player-tracks');
  function select(label,list,value,change,off){
    if(!list.length)return;
    const wrapper=element('label','web-player-track-label',label), field=element('select');field.setAttribute('aria-label',label);
    if(off){const o=element('option','','Desativadas');o.value='-1';field.append(o);}
    list.forEach((track,index)=>{const o=element('option','',String(track.name||track.label||track.lang||track.language||((off?'Legenda':'Faixa')+' '+(index+1))).slice(0,90));o.value=String(index);field.append(o);});
    field.value=String(value);field.onchange=()=>change(Number(field.value));wrapper.append(field);row.append(wrapper);
  }
  const a=getAudio(), b=getSubs();
  select('Áudio',a,engine?engine.audioTrack:Math.max(0,a.findIndex(x=>x.enabled)),index=>{
    if(engine)engine.audioTrack=index;else a.forEach((x,i)=>x.enabled=i===index);
  });
  select('Legendas',b,engine?engine.subtitleTrack:b.findIndex(x=>x.mode==='showing'),index=>{
    if(engine){engine.subtitleTrack=index;engine.subtitleDisplay=index!==-1;}
    else b.forEach((x,i)=>x.mode=i===index?'showing':'disabled');
  },true);
  if(!row.childNodes.length)row.append(element('span','','Esta fonte não oferece outras faixas no navegador.'));
  s.tracks.replaceChildren(row);
}
function refresh(s,closing=false){
  if(s!==active&&!closing)return;
  const v=s.video;
  s.play.textContent=v.paused?'Reproduzir':'Pausar';s.mute.textContent=v.muted?'Com som':'Sem som';
  if(!s.live&&Number.isFinite(v.duration)&&v.duration>0){
    if(!s.seeking){s.slider.max=String(v.duration);s.slider.value=String(v.currentTime);}
    s.elapsed.textContent=displayTime(v.currentTime)+' / '+displayTime(v.duration);
    s.lastPosition=Math.floor(v.currentTime*1000);s.lastDuration=Math.floor(v.duration*1000);
    if(Date.now()-s.lastSave>6000&&s.lastPosition>1000){s.lastSave=Date.now();remember(s,false,false);}
  }
  if(s.live){
    const rows=guide.get(String(s.args.item&&s.args.item.id))||[],now=Date.now();
    const p=rows.find(x=>Number(x.startMs)<=now&&now<Number(x.endMs));
    s.elapsed.textContent=p?'NO AR · '+String(p.title||'')+' · '+Math.floor((now-p.startMs)/60000)+' min decorridos':'NO AR';
    if(p){s.liveProgress.value=(now-p.startMs)/(p.endMs-p.startMs);s.liveProgress.hidden=false;}
    else s.liveProgress.hidden=true;
  }
}
async function start(s,byUser=false){
  const a=s.attempt;
  if(a&&byUser&&a.gated){a.gated=false;a.since=performance.now();a.frameAt=a.since;a.motionAt=a.since;}
  try{await s.video.play();return;}
  catch(err){
    if(s!==active||s.attempt!==a||err&&err.name==='AbortError')return;
    if(!byUser&&s.preview&&!s.video.muted&&err&&err.name==='NotAllowedError'){
      s.video.muted=true;s.autosilenced=true;
      try{await s.video.play();refresh(s);return;}catch(_){}
    }
    if(s!==active||s.attempt!==a)return;
    if(err&&err.name==='NotAllowedError'){
      clearTimeout(s.timer);s.timer=0;
      if(s.attempt)s.attempt.gated=true;
      s.panel.classList.add('web-gate');
      toast(s,'Toque em Reproduzir para começar.');
      refresh(s);
      return;
    }
    // Media errors and unsupported formats are handled by the transport's error event.
  }
}
function preferredLevels(levels){
  const rank=x=>{const c=String(x.videoCodec||''),h=Number(x.height)||0;
    return [/^avc[13]/i.test(c)?0:h>0||c?1:2,h<=720?Math.abs(h-540):1000+h,Number(x.bitrate)||0];};
  return (levels||[]).map((level,index)=>({index,level})).filter(x=>x.level.videoCodec||x.level.height||x.level.width).sort((a,b)=>{
    const x=rank(a.level),y=rank(b.level);return (x[0]-y[0])||(x[1]-y[1])||(x[2]-y[2]);
  }).map(x=>x.index);
}
function load(s,index,option={}){
  s.index=index;
  stopTransport(s);
  const source=s.sources[index],v=s.video;
  if(!source){fail(s,'startup');return;}
  const url=source.url, now=performance.now();
  const isHls=(/\.m3u8(?:[?#]|$)/i).test(url)||/mpegurl|^hls$/i.test(String(source.mimeType||source.format||source.type||''));
  const canMse=isHls&&window.Hls&&window.Hls.isSupported();
  const fmt=String(source.mimeType||source.format||source.type||'');
  const isDash=/\.mpd(?:[?#]|$)/i.test(url)||/dash/i.test(fmt);
  const isTs=/\.(?:ts|m2ts)(?:[?#]|$)/i.test(url)||/mp2t|mpeg.?ts|m2ts/i.test(fmt);
  const mode=isHls?(option.mode||(v.canPlayType('application/vnd.apple.mpegurl')?'native':'mse')):isDash?'dash':isTs?'mpegts':'direct';
  const a={started:false,since:now,frameAt:now,motionAt:now,initialTime:0,mediaTime:0,count:null,
    radio:audioOnly(s),mode,level:option.level??null,candidates:[],candidateRetry:option.retry||0};
  s.attempt=a;
  s.loading=true;s.started=false;s.played=false;s.unavailable=false;
  s.panel.classList.remove('web-gate');
  const recovering=s.live&&(s.everPlayed||index>0||a.candidateRetry>0||option.mode);
  s.play.disabled=false;
  const switching=!s.live&&index>0;
  toast(s,recovering?'Tentando recuperar a imagem…':switching?'Tentando a próxima fonte ('+(index+1)+' de '+s.sources.length+')…':'Carregando…');if(s.preview)liveStatus(s,recovering?'recovering':'loading');
  if(s.live&&!a.radio&&(source.audioOnly===true||/^(?:audio(?:\/|$)|radio$)/i.test(String(source.mimeType||source.format||'')))){
    fail(s,'noVideo');return;
  }
  if(s.live)watchLive(s,a);
  if(mode==='mse'){
    if(!canMse){fail(s,'startup');return;}
    const engine=new window.Hls({enableWorker:false,autoStartLoad:!s.live,backBufferLength:s.live?20:40,capLevelToPlayerSize:true});
    s.engine=engine;
    engine.on(window.Hls.Events.MANIFEST_PARSED,(_,info)=>{
      if(active!==s||s.engine!==engine)return;
      audioSelector(s);
      if(s.live){
        a.candidates=preferredLevels(engine.levels);
        if(!a.radio&&info?.audio&&!info.video&&!a.candidates.length){fail(s,'noVideo');return;}
        a.level=a.level??(a.radio?null:a.candidates[0]??null);
        if(a.level!==null&&engine.levels[a.level]){
          engine.startLevel=a.level;
          // Lock the one fallback rendition while verifying its first real frame.
          if(a.candidateRetry)engine.loadLevel=a.level;
        }
        engine.startLoad(-1);
      }
      void start(s);
    });
    engine.on(window.Hls.Events.AUDIO_TRACKS_UPDATED,()=>{if(active===s&&s.engine===engine)audioSelector(s);});
    engine.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED,()=>{if(active===s&&s.engine===engine)audioSelector(s);});
    engine.on(window.Hls.Events.ERROR,(_,data)=>{if(active===s&&s.engine===engine&&data.fatal)fail(s,'startup');});
    engine.loadSource(url);engine.attachMedia(v);
  }else{
    const subs=Array.isArray(source.subtitles)?source.subtitles.slice(0,24):[];
    for(const subtitle of subs){
      const url=mediaUrl(subtitle&&subtitle.url);if(!url)continue;
      const track=element('track');track.kind='subtitles';track.label=String(subtitle.label||subtitle.name||subtitle.lang||'Legenda').slice(0,45);track.srclang=String(subtitle.lang||'und').slice(0,20);track.src=url;v.append(track);
    }
    if(mode==='dash'||mode==='mpegts')void attachOptional(s,a,url);
    else {v.src=url;void start(s);}
  }
  if(!s.live&&s.attempt===a)s.timer=setTimeout(()=>{if(s===active&&!s.played)fail(s,'startup');},16000);
}
function fail(s,reason='startup',manual=false){
  if(s!==active||s.unavailable&&!manual)return;
  const a=s.attempt, now=performance.now();
  if(s.live){
    s.sawAudioOnly||=reason==='noVideo';
    if(!s.recoveryBy)s.recoveryBy=now+TV_RECOVERY_MS;
    if(now<s.recoveryBy&&a){
      if(a.mode==='native'&&window.Hls?.isSupported()){
        load(s,s.index,{mode:'mse',retry:0});return;
      }
      if(!a.radio&&a.mode==='mse'&&!a.candidateRetry&&a.candidates.length>1){
        const engine=s.engine, running=engine&&(engine.currentLevel>=0?engine.currentLevel:engine.loadLevel);
        const next=a.candidates.find(i=>i!==a.level&&i!==running);
        if(next!==undefined){load(s,s.index,{mode:'mse',retry:1,level:next});return;}
      }
    }
    if(now<s.recoveryBy&&s.index+1<s.sources.length){load(s,s.index+1);return;}
  }else if(a&&!s.played&&!a.gated){
    if(a.mode==='native'&&window.Hls?.isSupported()){load(s,s.index,{mode:'mse'});return;}
    if(s.index+1<s.sources.length){load(s,s.index+1);return;}
  }
  const exhausted=!s.live&&!s.played&&s.sources.length>1&&s.index===s.sources.length-1;
  stopTransport(s);s.loading=false;s.started=false;s.played=false;s.unavailable=true;s.play.disabled=true;
  const message=s.sawAudioOnly?noPicture:exhausted?'Nenhuma das '+s.sources.length+' fontes testadas abriu. Toque em Fontes para escolher outra opção.':'A fonte não abriu. Confira a conexão ou escolha outra fonte compatível.';
  if(s.preview){liveStatus(s,'unavailable',message);if(!s.expanded)s.panel.hidden=true;}
  toast(s,message,true);showControls(s);
}
function retry(s){
  if(s!==active||!s.live)return;
  s.recoveryBy=0;s.sawAudioOnly=false;
  if(s.unavailable)load(s,0);
  else if(s.attempt&&(s.attempt.candidates.length>1||s.index+1<s.sources.length||s.attempt.mode==='native'&&window.Hls?.isSupported()))fail(s,'startup',true);
  else load(s,s.index);
}
function open(args,sources,preview){
  if(active)close(active,false);
  const panel=element('section',preview?'web-player web-mini':'web-player web-stage');panel.setAttribute('aria-label','Reprodutor');
  const video=element('video','web-player-video');video.playsInline=true;video.preload='metadata';
  const live=preview||args.item&&args.item.type==='live';
  const s={args,sources,preview,panel,video,live,expanded:false,previous:document.activeElement,engine:null,timer:0,index:0,lastSave:0,loading:true,played:false,autosilenced:false};
  const top=element('header','web-player-top'), controls=element('div','web-player-controls'), bar=element('div','web-player-time'), tools=element('div','web-player-tools'), title=element('div','web-player-title',String(args.title||args.item&&args.item.title||'Reprodução').slice(0,200));
  s.exit=button('Voltar',()=>{if(preview)expand(s,false);else close(s);});
  top.append(s.exit,title);
  s.note=element('div','web-player-note','Carregando…');s.note.setAttribute('role','status');
  s.play=button('Pausar',()=>video.paused?start(s,true):video.pause());
  s.mute=button('Sem som',()=>{video.muted=!video.muted;s.autosilenced=false;refresh(s);});
  const skip=(seconds)=>{if(Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+seconds));};
  s.elapsed=element('span','web-player-elapsed');s.slider=element('input');s.slider.type='range';s.slider.step='0.1';s.slider.min='0';s.slider.max='1';s.slider.value='0';s.slider.hidden=live;
  s.slider.setAttribute('aria-label','Posição do vídeo');s.slider.oninput=()=>{s.seeking=true;s.elapsed.textContent=displayTime(Number(s.slider.value))+' / '+displayTime(video.duration);};
  s.slider.onchange=()=>{if(Number.isFinite(video.duration))video.currentTime=Number(s.slider.value);s.seeking=false;};
  s.liveProgress=element('progress','web-player-guide-progress');s.liveProgress.hidden=true;s.liveProgress.max=1;s.liveProgress.setAttribute('aria-label','Progresso estimado pela programação');
  bar.append(s.slider,s.liveProgress,s.elapsed);
  s.tracks=element('div','web-player-track-panel');s.tracks.hidden=true;
  const tracksButton=button('Áudio e legendas',()=>{s.tracks.hidden=!s.tracks.hidden;tracksButton.setAttribute('aria-expanded',String(!s.tracks.hidden));audioSelector(s);showControls(s);});
  tracksButton.setAttribute('aria-expanded','false');tools.append(s.play);
  if(!live)tools.append(button('−10 s',()=>skip(-10)),button('+10 s',()=>skip(10)));
  tools.append(s.mute,tracksButton);
  if(live)tools.append(button('Recuperar imagem',()=>retry(s)));
  if(!live&&args.playbackKey&&typeof ui().choosePlaybackSource==='function'){
    tools.append(button('Fontes',()=>{
      if(s!==active)return;
      close(s,true);
      ui().choosePlaybackSource(args.playbackKey);
    }));
  }
  if(args.hasNextEpisode&&!live)tools.append(button('Próximo episódio',()=>close(s,true,true)));
  s.fullButton=button('Tela cheia',()=>fullscreen(s));tools.append(s.fullButton);
  controls.append(bar,tools,s.tracks);
  const screenTap=button('Mostrar controles',()=>showControls(s));screenTap.classList.add('web-player-hit');screenTap.tabIndex=-1;
  panel.append(video,screenTap,top,s.note,controls);
  panel.addEventListener('pointermove',()=>showControls(s));
  panel.addEventListener('focusin',()=>showControls(s));
  if(preview){
    const startMini=button('Reproduzir prévia',()=>start(s,true));
    startMini.classList.add('web-mini-start');panel.append(startMini);
    if(window.ResizeObserver){s.persist=new ResizeObserver(()=>position(s));
      const frame=document.querySelector('.live-screen');if(frame)s.persist.observe(frame);}
  }else{
    panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    document.body.classList.add('web-player-open');
  }
  active=s;document.body.append(panel);
  if(preview)position(s);else s.exit.focus({preventScroll:true});
  video.addEventListener('loadedmetadata',()=>{
    if(s!==active)return;
    if(!s.live){
      const stored=window.CenaWebStore&&window.CenaWebStore.positionFor?window.CenaWebStore.positionFor(args.playbackKey):0;
      const secs=(Number(args.positionMs)||Number(stored)||0)/1000;
      if(secs>0&&secs<video.duration*.98)try{video.currentTime=secs;}catch(_){}
    }
    audioSelector(s);refresh(s);
  });
  video.addEventListener('loadeddata',()=>{if(s.attempt)s.attempt.readyFrame=true;});
  video.addEventListener('playing',()=>{
    if(s!==active||!s.attempt)return;
    const a=s.attempt, now=performance.now();
    s.started=true;
    s.panel.classList.remove('web-gate');
    if(!s.live||a.radio){markPlaying(s,a.radio?'audio':'playing');return;}
    if(!a.started){
      a.started=true;a.gated=false;a.initialTime=video.currentTime;a.mediaTime=video.currentTime;
      a.frameAt=now;a.motionAt=now;a.count=frames(video);
    }
    if(s.played)toast(s,'');
    else toast(s,'Verificando a imagem do canal…');
    refresh(s);showControls(s);
  });
  video.addEventListener('error',()=>{if(s.attempt&&video.error&&video.currentSrc)fail(s,'startup');});
  for(const ev of ['timeupdate','pause','volumechange','durationchange'])video.addEventListener(ev,()=>{refresh(s);if(ev==='pause')showControls(s);});
  video.addEventListener('waiting',()=>{if(s===active&&s.played&&!video.paused){toast(s,'Carregando…');}});
  video.addEventListener('ended',()=>{if(!s.live){remember(s,false,false);refresh(s);}});
  if(live)s.epgTimer=setInterval(()=>refresh(s),15000);
  load(s,0);
  return s;
}
function normalize(source){
  const url=mediaUrl(source&&source.url), hints=source?.behaviorHints;
  if(!url||url.includes('|')||source.drm||source.license||source.licenseUrl||
     source.headers&&Object.keys(source.headers).length||hints?.proxyHeaders||hints?.notWebReady||
     source.notWebReady||source.externalUrl||source.magnet||source.infoHash)return null;
  return Object.assign({},source,{url});
}
function playbackQueue(selected,choices){
  const key=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const provider=key(selected.provider), audio=key(selected.audio||selected.language), label=key(selected.label);
  const queue=[selected], seen=new Set([selected.url]);
  if(!provider)return queue;
  for(const raw of Array.isArray(choices)?choices:[]){
    const row=normalize(raw);if(!row||seen.has(row.url)||key(row.provider)!==provider)continue;
    if(key(row.audio||row.language)!==audio||!audio&&(!label||key(row.label)!==label))continue;
    seen.add(row.url);queue.push(row);if(queue.length>=4)break;
  }
  return queue;
}
async function request(method,args,resolve){
  args=args||{};
  if(method==='liveProgram'){
    if(Array.isArray(args.items)){
      if(guide.size>=48&&!guide.has(String(args.channelId)))guide.delete(guide.keys().next().value);
      guide.set(String(args.channelId),args.items.slice(0,180));
    }
    if(active)refresh(active);return {ok:true};
  }
  if(method==='liveRect'){if(active)position(active);return {ok:true};}
  if(method==='liveStop'){
    ++generation;if(active&&active.preview)close(active,false);return {ok:true};
  }
  if(method==='liveTune'){
    const token=++generation;
    if(active)close(active,false);
    const item=args.item;
    if(!item||item.type!=='live')return {ok:false};
    const out=await resolve('sources',Object.assign({},item,{item}));
    if(token!==generation)return {ok:false};
    const rows=(Array.isArray(out)?out:out&&out.items)||[];
    const unique=new Map();
    rows.map(normalize).filter(Boolean).forEach(source=>{if(!unique.has(source.url))unique.set(source.url,source);});
    const src=Array.from(unique.values()).slice(0,8);
    if(!src.length)return {ok:false};
    open(args,src,true);
    return {ok:true,sourceCount:src.length};
  }
  if(method==='play'){
    if(args.liveAuto){
      if(!active||!active.preview||active.unavailable||String(active.args.item.id)!==String(args.item&&args.item.id))return {ok:false};
      return {ok:expand(active,true,true)};
    }
    const src=normalize(args);
    if(!src)return {ok:false,error:'Escolha uma fonte HTTPS direta e compatível.'};
    ++generation;
    if(active&&active.preview&&args.item&&args.item.type==='live'){
      const s=active;
      if(args.item.id===s.args.item.id){
        s.sources=[src].concat(s.sources.filter(x=>x.url!==src.url));
        expand(s,true);load(s,0);return {ok:true};
      }
    }
    const queue=args.item?.type==='live'?[src]:playbackQueue(src,args.sourceChoices);
    // Do not keep the resolver payload in playback state after selecting the queue.
    const {sourceChoices,...playingArgs}=args;
    open(playingArgs,queue,false);return {ok:true};
  }
  return {ok:false};
}
document.addEventListener('keydown',event=>{
  const s=active;if(!s||s.preview&&!s.expanded)return;
  if(event.key==='Escape'||event.key==='BrowserBack'||event.key==='GoBack'){
    event.preventDefault();event.stopImmediatePropagation();
    if(s.preview)expand(s,false);
    else if(fullscreenElement()===s.panel)leaveNativeFullscreen();
    else close(s);
    return;
  }
  if(!s.panel.contains(event.target))return;
  if(s.panel.classList.contains('web-osd-hidden')&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopImmediatePropagation();showControls(s);return;}
  showControls(s);
  if(event.key==='Tab'||/^Arrow/.test(event.key)){
    event.stopImmediatePropagation();
    if((event.target.matches('input,select')&&event.key!=='Tab')||event.key==='Tab'&&!document.body.classList.contains('web-player-open'))return;
    const nodes=Array.from(s.panel.querySelectorAll('button:not([tabindex="-1"]),select,input')).filter(n=>n.getClientRects().length);
    if(!nodes.length)return;
    const index=nodes.indexOf(event.target), step=event.shiftKey||event.key==='ArrowUp'||event.key==='ArrowLeft'?-1:1;
    event.preventDefault();nodes[(Math.max(index,0)+step+nodes.length)%nodes.length].focus({preventScroll:true});
  }
},true);
window.addEventListener('scroll',()=>{if(active)position(active);},true);
window.addEventListener('resize',()=>{if(active)position(active);});
if(window.visualViewport){window.visualViewport.addEventListener('resize',()=>{if(active)position(active);});window.visualViewport.addEventListener('scroll',()=>{if(active)position(active);});}
window.addEventListener('pagehide',()=>{if(active)remember(active,false,false);});
window.CenaWebPlayer={request};
})();
