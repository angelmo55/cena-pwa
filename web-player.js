/* Browser playback for Cena. No proxying or changes to origin permissions. */
(function(){
'use strict';
let active=null, generation=0, guide=new Map();
const ui=()=>window.CenaUI||{};
const element=(tag,className,label)=>{const n=document.createElement(tag);if(className)n.className=className;if(label)n.textContent=label;return n;};
const button=(label,fn)=>{const n=element('button','web-player-btn',label);n.type='button';n.onclick=fn;return n;};
function mediaUrl(value){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch(_){return '';}
}
function displayTime(t){if(!Number.isFinite(t)||t<0)t=0;const s=Math.floor(t), h=Math.floor(s/3600), m=Math.floor(s/60)%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s%60).padStart(2,'0');}
function toast(state,line,error){state.note.hidden=!line;state.note.textContent=line||'';state.note.classList.toggle('is-error',!!error);}
function liveStatus(s,status){if(s.preview&&ui().liveStatus)ui().liveStatus({token:s.args.token,status:status});}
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
  if(s.engine){s.engine.destroy();s.engine=null;}
  s.video.removeAttribute('src');
  s.video.querySelectorAll('track').forEach(n=>n.remove());
  s.video.load();
}
function close(s,report=true,next=false){
  if(!s||s!==active)return;
  active=null;
  if(!s.live&&report){refresh(s,true);remember(s,next,false);}
  if(document.fullscreenElement===s.panel){document.exitFullscreen().catch(()=>{});}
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
  const b=frame.getBoundingClientRect();
  if(b.width<8||b.height<8||b.bottom>innerHeight+3||b.right>innerWidth+3||b.left<0||b.top<(mast?mast.getBoundingClientRect().bottom:0)-1){s.panel.hidden=true;return;}
  s.panel.hidden=false;
  for(const [k,v] of Object.entries({top:b.top,left:b.left,width:b.width,height:b.height}))s.panel.style[k]=v+'px';
}
function showControls(s){
  s.panel.classList.remove('web-osd-hidden');clearTimeout(s.osdTimer);
  if(s.preview&&!s.expanded||s.video.paused||!s.played||!s.tracks.hidden)return;
  s.osdTimer=setTimeout(()=>{if(s===active&&s.played&&!s.video.paused&&s.tracks.hidden)s.panel.classList.add('web-osd-hidden');},5000);
}
function expand(s,enabled){
  if(!s||s!==active||!s.preview)return false;
  s.expanded=enabled;s.panel.classList.toggle('web-mini',!enabled);s.panel.classList.toggle('web-stage',enabled);
  document.body.classList.toggle('web-player-open',enabled);
  if(enabled){
    s.panel.hidden=false;
    if(s.autosilenced){s.video.muted=false;s.autosilenced=false;}
    if(s.video.paused)start(s,true);
    s.exit.focus({preventScroll:true});showControls(s);
  }else{
    if(document.fullscreenElement===s.panel)document.exitFullscreen().catch(()=>{});
    clearTimeout(s.osdTimer);s.panel.classList.remove('web-osd-hidden');
    position(s);
    if(ui().liveFullscreenClosed)ui().liveFullscreenClosed();
  }
  return true;
}
function fullscreen(s){
  if(document.fullscreenElement===s.panel){
    document.exitFullscreen().catch(()=>{});
    return;
  }
  if(s.panel.requestFullscreen){
    s.panel.requestFullscreen().catch(()=>{
      if(s.video.webkitEnterFullscreen)try{s.video.webkitEnterFullscreen();}catch(_){}
    });
  }else if(s.video.webkitEnterFullscreen){
    try{s.video.webkitEnterFullscreen();}catch(_){}
  }
}
function audioSelector(s){
  const v=s.video;
  const getAudio=()=>s.engine?(s.engine.audioTracks||[]):v.audioTracks?Array.from(v.audioTracks):[];
  const getSubs=()=>s.engine?(s.engine.subtitleTracks||[]):Array.from(v.textTracks||[]);
  const row=element('div','web-player-tracks');
  function select(label,list,value,change,off){
    if(!list.length)return;
    const wrapper=element('label','web-player-track-label',label), field=element('select');field.setAttribute('aria-label',label);
    if(off){const o=element('option','','Desativadas');o.value='-1';field.append(o);}
    list.forEach((track,index)=>{const o=element('option','',String(track.name||track.label||track.lang||track.language||((off?'Legenda':'Faixa')+' '+(index+1))).slice(0,90));o.value=String(index);field.append(o);});
    field.value=String(value);field.onchange=()=>change(Number(field.value));wrapper.append(field);row.append(wrapper);
  }
  const a=getAudio(), b=getSubs();
  select('Áudio',a,s.engine?s.engine.audioTrack:Math.max(0,a.findIndex(x=>x.enabled)),index=>{
    if(s.engine)s.engine.audioTrack=index;else a.forEach((x,i)=>x.enabled=i===index);
  });
  select('Legendas',b,s.engine?s.engine.subtitleTrack:b.findIndex(x=>x.mode==='showing'),index=>{
    if(s.engine){s.engine.subtitleTrack=index;s.engine.subtitleDisplay=index!==-1;}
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
  try{await s.video.play();return;}
  catch(err){
    if(s!==active||err&&err.name==='AbortError')return;
    if(!byUser&&s.preview&&!s.video.muted&&err&&err.name==='NotAllowedError'){
      s.video.muted=true;s.autosilenced=true;
      try{await s.video.play();refresh(s);return;}catch(_){}
    }
    if(s!==active)return;
    if(err&&err.name==='NotAllowedError'){
      clearTimeout(s.timer);s.timer=0;
      s.panel.classList.add('web-gate');
      toast(s,'Toque em Reproduzir para começar.');
      refresh(s);
      return;
    }
    // Media errors and unsupported formats are handled by the transport's error event.
  }
}
function load(s,index){
  s.index=index;
  stopTransport(s);
  const source=s.sources[index],v=s.video;
  if(!source){fail(s);return;}
  const url=source.url;
  const isHls=(/\.m3u8(?:[?#]|$)/i).test(url)||/mpegurl|^hls$/i.test(String(source.mimeType||source.format||source.type||''));
  s.loading=true;s.played=false;s.unavailable=false;s.panel.classList.remove('web-gate');
  toast(s,'Carregando…');if(s.preview)liveStatus(s,'loading');
  if(isHls&&!v.canPlayType('application/vnd.apple.mpegurl')){
    if(window.Hls&&window.Hls.isSupported()){
      const engine=new window.Hls({enableWorker:false,backBufferLength:s.live?20:40,capLevelToPlayerSize:true});
      s.engine=engine;
      engine.on(window.Hls.Events.MANIFEST_PARSED,()=>{if(active===s&&s.engine===engine){audioSelector(s);void start(s);}});
      engine.on(window.Hls.Events.AUDIO_TRACKS_UPDATED,()=>{if(active===s)audioSelector(s);});
      engine.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED,()=>{if(active===s)audioSelector(s);});
      engine.on(window.Hls.Events.ERROR,(_,data)=>{if(active===s&&s.engine===engine&&data.fatal)fail(s);});
      engine.loadSource(url);engine.attachMedia(v);
    }else{fail(s);return;}
  }else{
    const subs=Array.isArray(source.subtitles)?source.subtitles.slice(0,24):[];
    for(const subtitle of subs){
      const url=mediaUrl(subtitle&&subtitle.url);if(!url)continue;
      const track=element('track');track.kind='subtitles';track.label=String(subtitle.label||subtitle.name||subtitle.lang||'Legenda').slice(0,45);track.srclang=String(subtitle.lang||'und').slice(0,20);track.src=url;v.append(track);
    }
    v.src=url;void start(s);
  }
  s.timer=setTimeout(()=>{if(s===active&&!s.played)fail(s);},16000);
}
function fail(s){
  if(s!==active)return;
  if(s.timer){clearTimeout(s.timer);s.timer=0;}
  if(s.preview&&s.index+1<s.sources.length){load(s,s.index+1);return;}
  s.loading=false;
  if(s.preview&&!s.expanded){s.unavailable=true;liveStatus(s,'unavailable');s.panel.hidden=true;}
  else toast(s,'A fonte não abriu. Confira a conexão ou escolha outra fonte compatível.',true);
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
  if(live)tools.append(button('Recuperar imagem',()=>{load(s,s.index);}));
  if(args.hasNextEpisode&&!live)tools.append(button('Próximo episódio',()=>close(s,true,true)));
  tools.append(button('Tela cheia',()=>fullscreen(s)));
  controls.append(bar,tools,s.tracks);
  const screenTap=button('Mostrar controles',()=>showControls(s));screenTap.classList.add('web-player-hit');screenTap.tabIndex=-1;
  panel.append(video,screenTap,top,s.note,controls);
  panel.addEventListener('pointermove',()=>showControls(s));
  panel.addEventListener('focusin',()=>showControls(s));
  if(preview){
    const startMini=button('Reproduzir prévia',()=>start(s,true));
    startMini.classList.add('web-mini-start');panel.append(startMini);
    s.persist=new ResizeObserver(()=>position(s));
    const frame=document.querySelector('.live-screen');if(frame)s.persist.observe(frame);
  }else{
    panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    document.body.classList.add('web-player-open');
  }
  active=s;document.body.append(panel);
  if(preview)position(s);else s.exit.focus({preventScroll:true});
  video.addEventListener('loadedmetadata',()=>{
    if(s!==active)return;
    if(!s.live&&s.index===0){
      const stored=window.CenaWebStore&&window.CenaWebStore.positionFor?window.CenaWebStore.positionFor(args.playbackKey):0;
      const secs=(Number(args.positionMs)||Number(stored)||0)/1000;
      if(secs>0&&secs<video.duration*.98)try{video.currentTime=secs;}catch(_){}
    }
    audioSelector(s);refresh(s);
  });
  video.addEventListener('playing',()=>{
    if(s!==active)return;
    clearTimeout(s.timer);s.timer=0;s.loading=false;s.played=true;
    toast(s,'');s.panel.classList.remove('web-gate');
    if(preview){liveStatus(s,'playing');position(s);}
    refresh(s);showControls(s);
  });
  video.addEventListener('error',()=>{if(video.error&&video.currentSrc)fail(s);});
  for(const ev of ['timeupdate','pause','volumechange','durationchange'])video.addEventListener(ev,()=>{refresh(s);if(ev==='pause')showControls(s);});
  video.addEventListener('waiting',()=>{if(s===active&&s.played&&!video.paused){toast(s,'Carregando…');}});
  video.addEventListener('ended',()=>{if(!s.live){remember(s,false,false);refresh(s);}});
  if(live)s.epgTimer=setInterval(()=>refresh(s),15000);
  load(s,0);
  return s;
}
function normalize(source){
  const url=mediaUrl(source&&source.url);
  if(!url||source.drm||source.behaviorHints&&source.behaviorHints.proxyHeaders)return null;
  return Object.assign({},source,{url});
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
      if(!active||!active.preview||!active.played||String(active.args.item.id)!==String(args.item&&args.item.id))return {ok:false};
      return {ok:expand(active,true)};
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
    open(args,[src],false);return {ok:true};
  }
  return {ok:false};
}
document.addEventListener('keydown',event=>{
  const s=active;if(!s||s.preview&&!s.expanded)return;
  if(event.key==='Escape'||event.key==='BrowserBack'||event.key==='GoBack'){
    event.preventDefault();event.stopImmediatePropagation();
    if(document.fullscreenElement===s.panel)document.exitFullscreen().catch(()=>{});
    else if(s.preview)expand(s,false);else close(s);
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
window.addEventListener('pagehide',()=>{if(active)remember(active,false,false);});
window.CenaWebPlayer={request};
})();
