(function () {
'use strict';
var main=document.querySelector('#surface'), overlay=document.querySelector('#overlays'), mast=document.querySelector('.mast'), toast=document.querySelector('#toast');
var isTV=/\b(?:CenaTV\/|Android TV|Google TV|AFT|SmartTV|HbbTV)/i.test(navigator.userAgent);
if(isTV)document.documentElement.dataset.platform='tv';
var homeShelfState={top:0,rows:Object.create(null)};
var pending=new Map(), seq=0, serial=0, timer=0, toastTimer=0, modalSerial=0, lastFocused=null, returnFocus=null, lastSource=null;
var ui={page:'home',data:null,hero:0,filter:'',query:'',requestToken:0,detail:null,tab:'overview',season:null,liveView:{group:'',query:''},artwork:new Map(),stack:[],localFavorites:new Map(),localProgress:new Map(),localResume:new Map()};
function arr(v){return Array.isArray(v)?v:[];}
function el(tag, cls, value){var n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined&&value!==null)n.textContent=String(value);return n;}
function clear(n){while(n.firstChild)n.removeChild(n.firstChild);return n;}
function add(parent){for(var i=1;i<arguments.length;i++)if(arguments[i])parent.appendChild(arguments[i]);return parent;}
function btn(c,t,f){var n=el('button',c,t);n.type='button';if(f)n.addEventListener('click',f);return n;}
function textOnly(v,f){return typeof v==='string' && v.trim()?v.trim():f||'';}
function compact(item){
  return {id:item.id,type:item.type,title:item.title,source:item.source,year:item.year,poster:poster(item),backdrop:scenic(item),logo:item.logo,tmdbPoster:item.tmdbPoster,tmdbBackdrop:item.tmdbBackdrop,tmdbLogo:item.tmdbLogo,
    metadataOnly:item.metadataOnly===true,imdbId:item.imdbId,tmdbId:item.tmdbId,originalTitle:item.originalTitle,ids:item.ids,synopsis:textOnly(item.synopsis).slice(0,2200),genres:arr(item.genres).slice(0,12),
    trailerYouTubeId:item.trailerYouTubeId,trailerYouTubeIds:arr(item.trailerYouTubeIds).slice(0,10),trailerUrl:item.trailerUrl,seasonCount:item.seasonCount||arr(item.seasons).length,
    cast:arr(item.cast).slice(0,12).map(function(p){return {name:p.name,role:p.role||p.character,photo:p.photo||p.image||p.headshot,photoBackup:p.photoBackup};}),
    audioOnly:item.audioOnly===true||item.isRadio===true,resumeSeason:item.resumeSeason,resumeEpisode:item.resumeEpisode};
}
function field(item){return {id:item.id,type:item.type,source:item.source,title:item.title,originalTitle:item.originalTitle,year:item.year,ids:item.ids,imdbId:item.imdbId,tmdbId:item.tmdbId,item:compact(item)};}
function key(item){return [item.type,item.id].join(':');}
function liveItem(item){return !!item&&(String(item.type).toLowerCase()==='live'||item.isLive===true);}
function vod(items){return arr(items).filter(function(item){return item&&!liveItem(item);});}
function artKey(item){return [item.source||'',item.type,item.id].join(':');}
function withArt(item){var patch=ui.artwork.get(artKey(item))||ui.artwork.get(key(item));return patch?Object.assign({},item,patch):item;}
function mergeDetail(base, incoming){
  var out=Object.assign({},base,incoming||{});
  ['title','poster','backdrop','logo','synopsis','trailerYouTubeId','trailerUrl','cast','genres','seasons','related'].forEach(function(k){
    if((!out[k]||Array.isArray(out[k])&&!out[k].length)&&base[k])out[k]=base[k];
  });
  // Some live metadata providers return cast names without pictures. Preserve real seeded photos.
  var people=new Map();
  arr(base.cast).concat(arr(incoming&&incoming.cast)).forEach(function(person){
    if(typeof person==='string')person={name:person};
    if(!person||!person.name)return;
    var k=fold(person.name), old=people.get(k)||{};
    var imgs=[person.photoBackup,person.photo,person.image,person.headshot,old.photoBackup,old.photo,old.image,old.headshot].filter(Boolean);
    var pick=imgs.find(function(u){return !!bundled(u);})||imgs[0]||'';
    people.set(k,Object.assign({},old,person,{photo:pick,role:person.role||person.character||old.role||old.character||''}));
  });
  if(people.size)out.cast=Array.from(people.values());
  return out;
}
function activeButton(b,active){b.setAttribute('aria-pressed',active?'true':'false');return b;}
function safeURL(s){try {var u=new URL(s);return /^https?:$/.test(u.protocol)?u.href:'';}catch(e){return '';}}
function youtubeId(url){try{var u=new URL(url), host=u.hostname.toLowerCase(), id=host==='youtu.be'?u.pathname.slice(1):/^(www\.|m\.)?youtube\.com$/.test(host)?(u.searchParams.get('v')||u.pathname.split('/').pop()):'';return /^[A-Za-z0-9_-]{11}$/.test(id)?id:null;}catch(_){return null;}}
function bundled(url){
  try {
    var p=new URL(url,document.baseURI);
    if(p.hostname==='image.tmdb.org'&&p.protocol==='https:'){
      var name=p.pathname.split('/').pop(),table=window.CenaBundledArt||{};
      var f=Object.prototype.hasOwnProperty.call(table,name)?table[name]:'';
      if(typeof f==='string'&&/^[a-f0-9]{26}\.webp$/.test(f))return new URL('art/'+f,document.baseURI).href;
    }
    var local=new URL('art/',document.baseURI);
    if(p.href.indexOf(local.href)===0&&/^[a-f0-9]{26}\.webp$/.test(p.pathname.split('/').pop()))return p.href;
  }catch(_){}
  return '';
}
function image(parent, url, cls) {
  var arrUrl=Array.isArray(url)?url:[url], candidates=[];
  arrUrl.forEach(function(u){[bundled(u),safeURL(u)].forEach(function(candidate){if(candidate&&candidates.indexOf(candidate)<0)candidates.push(candidate);});});
  if(!candidates.length)return null;
  var i=el('img',cls), index=0;i.alt='';i.decoding='async';
  i.loading=(cls&&cls.indexOf('scenic')>=0)?'eager':'lazy';
  i.referrerPolicy='no-referrer';
  i.addEventListener('error',function(e){if(!e.isTrusted)return; e.stopImmediatePropagation();
    index++;if(index<candidates.length){i.src=candidates[index];return;}
    i.dispatchEvent(new Event('artfailure'));
    i.remove();
  });
  i.src=candidates[0];parent.appendChild(i);return i;
}
var trailerOrigin='https://www.youtube-nocookie.com', trailerSession=null, trailerTimer=null, autoUsed=new Set();
function itemTrailers(item){
  if(!item)return [];
  var values=[item.trailerYouTubeId].concat(arr(item.trailerYouTubeIds),[youtubeId(item.trailerUrl)]);
  return Array.from(new Set(values.filter(function(id){return typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id);}))).slice(0,5);
}
function itemTrailer(item){return itemTrailers(item)[0]||'';}
function clearTrailerTimer(){if(trailerTimer){clearTimeout(trailerTimer);trailerTimer=null;}}
function setTrailerFullscreen(enabled){
  var x=trailerSession;if(!x)return false;
  enabled=!!enabled;if(x.fullscreen===enabled)return true;
  x.fullscreen=enabled;
  x.hero.classList.toggle('trailer-expanded',enabled);
  document.body.classList.toggle('trailer-fullscreen',enabled);
  x.fullButton.textContent=enabled?'Sair da tela cheia':'Tela cheia';
  x.fullButton.setAttribute('aria-pressed',enabled?'true':'false');
  return true;
}
function toggleTrailerFullscreen(){return trailerSession?setTrailerFullscreen(!trailerSession.fullscreen):false;}
function trailerBack(){return trailerSession&&trailerSession.fullscreen?setTrailerFullscreen(false):stopTrailer();}
function stopTrailer(message){
  clearTrailerTimer();
  if(!trailerSession)return false;
  var x=trailerSession;trailerSession=null;
  x.layer.remove();x.tools.remove();x.hero.classList.remove('is-trailer','trailer-expanded');
  document.body.classList.remove('trailer-fullscreen');
  main.classList.remove('trailer-active');
  rpc('trailerState',{active:false}).catch(function(){});
  if(x.returnFocus&&x.returnFocus.isConnected){try{x.returnFocus.focus({preventScroll:true});}catch(_){x.returnFocus.focus();}}
  if(message)say(message);
  return true;
}
function showInlineTrailer(automatic,candidate){
  clearTrailerTimer();
  if(trailerSession||ui.page!=='detail'||overlay.firstChild||document.hidden)return false;
  var choices=itemTrailers(ui.detail);candidate=Number(candidate)||0;var videoId=choices[candidate];
  if(!videoId){if(!automatic)say('Trailer indisponível para este título.');return false;}
  var hero=main.querySelector('.detail-hero');if(!hero)return false;
  var layer=el('div','trailer-layer'), frame=el('iframe'), close=btn('trailer-close','Voltar à ficha',function(){stopTrailer();});
  var tools=el('div','trailer-tools'), full=btn('trailer-close trailer-full-toggle','Tela cheia',toggleTrailerFullscreen);
  full.setAttribute('aria-pressed','false');
  add(tools,full,close,candidate+1<choices.length&&btn('trailer-close','Outro trailer',function(){
    var size=trailerSession&&trailerSession.fullscreen;
    stopTrailer();if(showInlineTrailer(false,candidate+1)&&size)setTrailerFullscreen(true);
  }));
  frame.title='Trailer';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';frame.allowFullscreen=true;
  frame.referrerPolicy='strict-origin-when-cross-origin';
  var embed=new URL('/embed/'+videoId,trailerOrigin);
  embed.searchParams.set('autoplay','1');embed.searchParams.set('playsinline','1');embed.searchParams.set('rel','0');
  if(automatic)embed.searchParams.set('mute','1');
  frame.src=embed.href;
  if(!automatic)hero.scrollIntoView({block:'nearest'});
  var prior=document.activeElement;
  trailerSession={hero:hero,frame:frame,layer:layer,tools:tools,fullButton:full,fullscreen:false,returnFocus:prior};
  hero.classList.add('is-trailer');main.classList.add('trailer-active');layer.appendChild(frame);hero.appendChild(layer);hero.insertAdjacentElement('afterend',tools);
  rpc('trailerState',{active:true}).catch(function(){});
  return true;
}
function scheduleAutoTrailer(item){
  clearTrailerTimer();
  if(!itemTrailer(item)||!item||autoUsed.has(key(item))||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  var snapshot=key(item);
  trailerTimer=setTimeout(function(){
    if(ui.page!=='detail'||!ui.detail||key(ui.detail)!==snapshot||ui.tab!=='overview'||overlay.firstChild||document.hidden||window.scrollY>100)return;
    autoUsed.add(snapshot);showInlineTrailer(true);
  },3100);
}
document.addEventListener('visibilitychange',function(){if(document.hidden)stopTrailer();});
document.addEventListener('click',function(event){
  var button=event.target.closest&&event.target.closest('button');
  if(button&&trailerSession&&!trailerSession.tools.contains(button)){event.preventDefault();event.stopImmediatePropagation();stopTrailer();return;}
  if(button&&ui.page==='detail')clearTrailerTimer();
},true);
document.addEventListener('keydown',function(event){
  if(trailerSession){
    if(event.key==='Tab')return;
    if(trailerSession.tools.contains(event.target)&&(event.key==='Enter'||event.key===' '))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(event.repeat)return;
    if(event.key==='Enter'||event.key===' '){toggleTrailerFullscreen();}
    else if(event.key==='Escape'||event.key==='BrowserBack'||event.key==='GoBack')trailerBack();
    else if(!trailerSession.fullscreen)stopTrailer();
    return;
  }
  if(ui.page==='detail')clearTrailerTimer();
},true);
function parse(x){return typeof x==='string'?JSON.parse(x):x;}
function rpc(method,params,deadline){params=params||{};return new Promise(function(resolve,reject){
  if(window.CenaAdapter && typeof window.CenaAdapter[method]==='function'){Promise.resolve().then(function(){return window.CenaAdapter[method](params);}).then(resolve,reject);return;}
  if(!window.CenaBridge||typeof window.CenaBridge.request!=='function'){reject(new Error('Conexão com o aplicativo indisponível.'));return;}
  var id=String(++seq), tm=setTimeout(function(){pending.delete(id);reject(new Error('A solicitação demorou demais. Tente de novo.'));},deadline||45000);
  pending.set(id,{resolve:resolve,reject:reject,tm:tm});
  try{var response=window.CenaBridge.request(JSON.stringify({id:id,method:method,params:params}));
    if(response!==undefined&&response!==null&&response!==''){var p=parse(response);if(p&&typeof p.ok==='boolean')window.CenaUI.resolve(id,p.ok,p.payload===undefined?p.error:p.payload);else window.CenaUI.resolve(id,true,p);}
  }catch(e){window.CenaUI.resolve(id,false,e.message);}
});}
function say(m){toast.textContent=m;clearTimeout(toastTimer);toastTimer=setTimeout(function(){toast.textContent='';},3300);}
function loading(target){clear(target);var m=el('div','message');var icon=el('span','spinner');icon.setAttribute('aria-hidden','true');m.setAttribute('role','status');add(m,icon,el('span','','Carregando…'));add(target,m);}
function focusFirst(root,preferred){requestAnimationFrame(function(){if(!root.isConnected)return;var b=(preferred&&root.querySelector(preferred))||root.querySelector('button:not(:disabled), input, select');if(b)b.focus();});}
function message(target,title,body,actions){clear(target);var m=el('div','message'), h=el('h2','',title);add(m,h,body&&el('p','',body));if(actions&&actions.length){var row=el('div','controls');actions.forEach(function(a){row.appendChild(btn('btn'+(a.primary?' primary':''),a.label,a.tap));});m.appendChild(row);}target.appendChild(m);}
function itemMeta(item){var g=arr(item.genres).map(function(genre){return typeof genre==='string'?genre:genre.name;}).filter(Boolean).slice(0,3);if(item.year)g.push(item.year);var seasonCount=arr(item.seasons).length||item.seasonCount;if(seasonCount&&item.type==='series')g.push(seasonCount+' temporada'+(seasonCount===1?'':'s'));return g;}
function meta(item){var n=el('div','meta');itemMeta(item).forEach(function(t){n.appendChild(el('span','',t));});return n;}
function poster(item){return item.poster||item.posterUrl;}
function scenic(item){return item.backdrop||item.background||item.backdropUrl;}
function progress(item){var p=ui.localProgress.get(key(item));if(p!==undefined)return p;
  p=item.progress;if(p&&typeof p==='object')p=p.total?100*p.position/p.total:p.percent;
  if(typeof p!=='number'||!Number.isFinite(p))return 0;return Math.min(100,Math.max(0,p>0&&p<=1?p*100:p));
}
function isFavorite(item){return ui.localFavorites.has(key(item))?ui.localFavorites.get(key(item)).favorite:!!item.favorite;}
function favorite(item,button){var next=!isFavorite(item);
  rpc('setFavorite',{item:compact(item),favorite:next}).then(function(){ui.localFavorites.set(key(item),{favorite:next,item:compact(item)});updateFavorite(item,button);say(next?'Adicionado à minha lista.':'Removido da minha lista.');},function(){say('Não foi possível atualizar a lista.');});
}
function updateFavorite(item,button){if(!button)return;button.textContent=isFavorite(item)?'✓ Minha lista':'+ Minha lista';activeButton(button,isFavorite(item));}
function playBtn(label,cb){var n=btn('btn primary',null,cb);add(n,el('span','play'),document.createTextNode(label));return n;}
function titleArt(item){if(safeURL(item.logo)||safeURL(item.tmdbLogo)){var holder=el('h1');var logo=image(holder,[item.tmdbLogo,item.logo],'title-logo');logo.alt=item.title||'';logo.addEventListener('artfailure',function(){holder.textContent=item.title||'';},{once:true});return holder;}return el('h1','',item.title||'Sem título');}
function itemTile(item){item=withArt(item);var b=btn('tile',null,function(){openDetail(item,b);});b.dataset.itemKey=key(item);b.setAttribute('aria-label',item.title||'Abrir título');var art=el('div','tile-img');add(art,el('span','art-glyph','◈'));var pic=image(art,[item.tmdbBackdrop,scenic(item),item.tmdbPoster,poster(item)]);if(pic)pic.addEventListener('load',function(){art.classList.add('has-art');},{once:true});
  var p=progress(item);if(p>0&&p<100){var track=el('span','progress'), bar=el('i');bar.style.width=p+'%';add(art,add(track,bar));}add(b,art,el('span','tile-label',item.title||'Sem título'));
  if(item.metadataOnly){b.setAttribute('aria-label',(item.title||'Título')+' · Fonte não verificada');add(b,el('small','badge','Fonte não verificada'));}
  return b;}
function rowShelf(title,items,more){items=arr(items);if(!items.length)return null;var shelf=el('section','shelf'), heading=el('div','shelf-title'), row=el('div','row');add(heading,el('h2','',title));if(more)add(heading,btn('shelf-more','Ver mais ›',more));items.forEach(function(item){row.appendChild(itemTile(item));});return add(shelf,heading,row);}
function syncNav(){document.body.dataset.page=ui.page;mast.querySelectorAll('nav button').forEach(function(b){if(b.dataset.go===ui.page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});}
function homeSections(data){var sections=arr(data&&data.sections);if(!sections.length&&data){
  sections=[{key:'trending',title:'Em alta',items:arr(data.trending)},{key:'recent',title:'Adicionados recentemente',items:arr(data.recent)},{key:'favorites',title:'Minha lista',items:arr(data.favorites)},{key:'continue',title:'Continuar assistindo',items:arr(data.continueWatching)}];
  }
  var names={trending:'Em alta',recent:'Adicionados recentemente',favorites:'Minha lista',continue:'Continuar assistindo'};
  var merged=new Map();
  sections.forEach(function(group){
    var k=textOnly(group.key,'catalog'), t=textOnly(group.title,names[k]||'Catálogo');
    if(/\b(populares?|em alta|tendencias?|trending)\b/.test(fold(t)))k='trending';
    else if(/\b(recentes?|novidades|ultimos?|recently added)\b/.test(fold(t)))k='recent';
    else if(!(k in names))k='catalog:'+fold(t);
    if(!merged.has(k))merged.set(k,{key:k,title:names[k]||t,items:[],seen:new Set()});
    var groupOut=merged.get(k);
    vod(group.items).forEach(function(item){
      var fingerprint=[item.type,item.imdbId||item.tmdbId||(fold(item.title)+'|'+(item.year||''))].join(':');
      if(!groupOut.seen.has(fingerprint)){groupOut.seen.add(fingerprint);groupOut.items.push(item);}
    });
  });
  sections=Array.from(merged.values());
  var found=false; sections=sections.map(function(s){var copy={key:s.key,title:s.title||names[s.key]||'Catálogo',items:arr(s.items)};if(s.key==='favorites'){
    found=true;var set=new Map(copy.items.map(function(t){return[key(t),t];}));ui.localFavorites.forEach(function(v,k){if(v.favorite)set.set(k,v.item);else set.delete(k);});copy.items=vod(Array.from(set.values()));
  } return copy;});if(!found&&ui.localFavorites.size){var saved=Array.from(ui.localFavorites.values()).filter(function(v){return v.favorite;}).map(function(v){return v.item;});if(vod(saved).length)sections.push({key:'favorites',title:'Minha lista',items:vod(saved)});}
  if(ui.localResume.size){
    var current=sections.find(function(s){return s.key==='continue';});
    if(!current){current={key:'continue',title:'Continuar assistindo',items:[]};sections.unshift(current);}
    var savedResume=new Map(current.items.map(function(t){return [key(t),t];}));
    ui.localResume.forEach(function(value,k){if(value)savedResume.set(k,value);else savedResume.delete(k);});
    current.items=vod(Array.from(savedResume.values()));
  }
  var sectionOrder={continue:0,trending:1,recent:2,favorites:4};
  return sections.sort(function(a,b){return (sectionOrder[a.key]===undefined?3:sectionOrder[a.key])-(sectionOrder[b.key]===undefined?3:sectionOrder[b.key]);});
}
function saveHomeShelves(){
  var shelves=main.querySelector('.home-shelves');if(!shelves)return;
  homeShelfState.top=shelves.scrollTop;
  shelves.querySelectorAll('[data-shelf]').forEach(function(s){homeShelfState.rows[s.dataset.shelf]=s.querySelector('.row').scrollLeft;});
}
function restoreHomeShelves(shelves){
  shelves.scrollTop=homeShelfState.top;
  shelves.querySelectorAll('[data-shelf]').forEach(function(s){s.querySelector('.row').scrollLeft=homeShelfState.rows[s.dataset.shelf]||0;});
}
function homeRender(){var data=ui.data||{}, sections=homeSections(data);
  saveHomeShelves();
  var all=vod(data.hero).concat(sections.reduce(function(out,s){return out.concat(s.items);},[])).map(withArt), seen=new Set();
  all=all.filter(function(t){var k=key(t);if(seen.has(k))return false;seen.add(k);return true;});
  var heroes=all.filter(function(t){return safeURL(scenic(t));}).slice(0,7);
  if(!heroes.length)heroes=all.filter(function(t){return safeURL(poster(t));}).slice(0,7);
  if(!heroes.length&&all.length)heroes=all.slice(0,7);
  clear(main);
  if(!all.length){message(main,'Seu catálogo começa aqui',textOnly(data.notice,'Conecte uma fonte nas configurações para carregar filmes e séries.'),[{label:'Configurar fontes',primary:true,tap:function(){go('settings');}},{label:'Atualizar catálogo',tap:function(){loadHome(true);}},{label:'TV ao vivo',tap:function(){go('live');}}]);return;}
  if(heroes.length){ui.hero=Math.max(0,Math.min(ui.hero,heroes.length-1));main.appendChild(makeHero(heroes));}
  var shelves=el('div','home-shelves');
  if(data.notice)shelves.appendChild(el('p','catalog-notice',data.notice));
  if(data.requiresSources){
    var connect=el('aside','web-connect-callout');
    add(connect,add(el('div'),el('strong','','Seu catálogo no Cena'),el('p','','Conecte suas fontes para ver o catálogo. Por enquanto, você pode testar com as amostras abaixo.')),btn('btn','Configurar fontes',function(){go('settings');}));
    shelves.appendChild(connect);
  }
  sections.forEach(function(s){var shelf=rowShelf(s.title,s.items,function(){if(s.key==='movie'||s.key==='series')go(s.key);else openCollection(s.title,s.items);});if(shelf){shelf.dataset.shelf=s.key;shelves.appendChild(shelf);}});
  main.appendChild(shelves);restoreHomeShelves(shelves);
  clearTimeout(timer);if(heroes.length>1&&!window.matchMedia('(prefers-reduced-motion:reduce)').matches){timer=setTimeout(function change(){
    var old=main.querySelector('.hero');if(ui.page!=='home'||!old)return;
    if(!old.contains(document.activeElement)&&!old.matches(':hover')&&!overlay.firstChild){var previous=old.querySelector('.feature-scenic');ui.hero=(ui.hero+1)%heroes.length;old.replaceWith(makeHero(heroes,previous&&previous.src));}
    timer=setTimeout(change,8500);
  },8500);}
}
function makeHero(items,previousUrl){
  var item=items[ui.hero], n=el('section','hero');n.setAttribute('aria-label','Destaque: '+item.title);
  if(!scenic(item)&&poster(item))n.classList.add('poster-banner');
  var previous=previousUrl&&previousUrl!==scenic(item)?image(n,previousUrl,'scenic previous-scenic'):null;
  var art=image(n,[item.tmdbBackdrop,scenic(item),item.tmdbPoster,poster(item)],'scenic feature-scenic');
  if(art){
    art.fetchPriority='high';art.loading='eager';
    art.addEventListener('load',function(){requestAnimationFrame(function(){n.classList.add('hero-ready');});if(previous)setTimeout(function(){previous.remove();},610);},{once:true});
    art.addEventListener('artfailure',function(){if(previous)previous.remove();n.classList.add('hero-no-art');},{once:true});
  }
  var text=el('div','hero-copy'), ct=el('div','controls');
  var play=playBtn(progress(item)>0?'Continuar':'Assistir',function(){openDetail(item,play,true);});var info=btn('btn','Mais informações',function(){openDetail(item,info);});
  add(text,el('div','small-label',item.type==='series'?'SÉRIE EM DESTAQUE':'FILME EM DESTAQUE'),titleArt(item),meta(item),item.synopsis&&el('p','synopsis',item.synopsis),add(ct,play,info));add(n,text);
  var badges=arr(item.badges).slice();if(!badges.length){if(item.recent)badges.push('Adicionado recentemente');if(item.rank)badges.push('#'+item.rank+' em '+(item.type==='series'?'Séries':'Filmes'));}
  if(badges.length){var gg=el('div','hero-badges');badges.slice(0,2).forEach(function(label){gg.appendChild(el('span','badge',label));});n.appendChild(gg);}
  if(items.length>1){var dots=el('div','dots');items.forEach(function(it,k){var b=activeButton(btn('dot',null,function(){ui.hero=k;n.replaceWith(makeHero(items,art&&art.src));var r=main.querySelector('.dots button:nth-child('+(k+1)+')');if(r)r.focus();}),k===ui.hero);b.setAttribute('aria-label','Destaque '+(k+1)+': '+it.title);dots.appendChild(b);});n.appendChild(dots);}
  return n;
}
function hydrateHome(token, data){
  var seen=new Set(), candidates=vod(data.hero).concat(homeSections(data).reduce(function(a,r){return a.concat(r.items);},[])).filter(function(t){var k=artKey(t);if(seen.has(k))return false;seen.add(k);return !scenic(t)||!t.synopsis||(!t.trailerYouTubeId&&!t.trailerUrl);}).slice(0,9);
  if(!candidates.length)return;rpc('artwork',{items:candidates.map(compact)}).then(function(answer){
    var patches=arr(Array.isArray(answer)?answer:answer&&answer.items);if(!patches.length)return;
    patches.forEach(function(item){if(!item||!item.id||liveItem(item))return;var merged={};['backdrop','background','logo','poster','synopsis','trailerYouTubeId','trailerUrl','genres','seasonCount'].forEach(function(k){if(item[k])merged[k]=item[k];});ui.artwork.set(item.source?artKey(item):key(item),merged);});
    if(token!==serial||ui.page!=='home'||ui.data!==data||overlay.firstChild)return;
    var focused=main.contains(document.activeElement)?captureOrigin(document.activeElement):null,pos=window.scrollY;
    if(!focused||focused.item){homeRender();if(pos)window.scrollTo(0,pos);if(focused&&focused.item){var same=Array.from(main.querySelectorAll('[data-item-key]')).find(function(k){return k.dataset.itemKey===focused.item;});if(same)same.focus({preventScroll:true});}}
  },function(){});
}
function loadHome(force){var token=++serial;if(ui.data&&!force){homeRender();return;}loading(main);rpc('home',{refresh:!!force}).then(function(d){if(token!==serial||ui.page!=='home')return;ui.data=d||{};homeRender();hydrateHome(token,ui.data);},function(){if(token!==serial||ui.page!=='home')return;message(main,'Não foi possível carregar o catálogo','Confira as fontes nas configurações ou tente novamente.',[{primary:true,label:'Atualizar',tap:function(){loadHome(true);}},{label:'Configurações',tap:function(){go('settings');}},{label:'TV ao vivo',tap:function(){go('live');}}]);});}
function titleOf(p){return {series:'Séries',movie:'Filmes',search:'Buscar',genres:'Gêneros',live:'TV ao vivo',settings:'Configurações',request:'Solicitar um título'}[p]||'Catálogo';}
function localItems(type){var set=new Map();var data=ui.data||{};vod(data.hero).concat(homeSections(data).reduce(function(a,s){return a.concat(s.items);},[])).forEach(function(t){if(!type||t.type===type)set.set(key(t),t);});return Array.from(set.values());}
function fold(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function genresFrom(items){var g=new Set();items.forEach(function(t){arr(t.genres).forEach(function(y){var n=typeof y==='string'?y:y.name;if(n)g.add(n);});});return Array.from(g).sort(function(a,b){return a.localeCompare(b,'pt-BR');});}
function grid(target,items,append){var n=append&&target.querySelector('.catalog-grid');if(!n){clear(target);n=el('div','catalog-grid');target.appendChild(n);n.catalogSeen=new Set();}arr(items).forEach(function(t){var k=key(t);if(n.catalogSeen.has(k))return;n.catalogSeen.add(k);n.appendChild(itemTile(t));});return n;}
function showCatalog(page,{title,items,source,shelf}={}){
  var token=++serial;clear(main);
  var base=el('section','page catalog-page'), result=el('div'), chips=el('div','genre-strip');chips.setAttribute('aria-label','Categorias');
  add(base,el('p','small-label','CATÁLOGO'),el('h1','',title||titleOf(page)));main.appendChild(base);var input;
  var type=page==='series'||page==='movie'?page:'', all=vod(items||localItems(type)), genreList=genresFrom(all).map(function(g){return{id:g,name:g};}), selectedId='';
  var provider=source||'', shelfId=shelf||'', observer=null, shelves=new Map(), fetching=false;
  var providerStrip=el('div','catalog-providers'), shelfStrip=el('div','catalog-shelves'), coverage=el('p','catalog-coverage');
  providerStrip.setAttribute('aria-label','Servidores');shelfStrip.setAttribute('aria-label','Coleções do Fênix Flix');
  coverage.setAttribute('role','status');
  if(!items){
    [['','Todos os servidores'],['saimo','Saimo'],['fenix','Fênix Flix']].forEach(function(pair){
      var pick=btn('chip',pair[1],function(){provider=pair[0];shelfId='';shelves.clear();drawShelves();Array.from(providerStrip.children).forEach(function(n){activeButton(n,n===pick);});run(false,1);});
      activeButton(pick,provider===pair[0]);providerStrip.appendChild(pick);
    });
    add(base,providerStrip,shelfStrip,coverage);
  }
  function drawShelves(){
    var active=shelfStrip.contains(document.activeElement)?document.activeElement.dataset.shelf:null;
    clear(shelfStrip);shelfStrip.hidden=provider!=='fenix'||!shelves.size;
    if(shelfStrip.hidden)return;
    [['','Todas as coleções']].concat(Array.from(shelves.values()).map(function(g){return[g.key,g.title];})).forEach(function(pair){
      var b=btn('chip',pair[1],function(){shelfId=pair[0];drawShelves();run(false,1);});b.dataset.shelf=pair[0];activeButton(b,pair[0]===shelfId);shelfStrip.appendChild(b);
      if(active===pair[0])b.focus({preventScroll:true});
    });
  }
  function updateCoverage(data,count){
    var info=data&&data.catalogs||{}, saimo=info.saimo, fenix=info.fenix, legs=[];
    if(saimo&&saimo.complete&&Number.isFinite(saimo.matched)){
      legs.push('Saimo: '+saimo.matched.toLocaleString('pt-BR')+' no índice'+(type?'':' publicado'));
    }else if(saimo&&saimo.status==='partial'&&Number.isFinite(saimo.advertised)){
      legs.push('Saimo: '+saimo.advertised.toLocaleString('pt-BR')+' anunciados · índice parcial');
    }
    if(fenix){
      arr(fenix.exposedShelves).forEach(function(row){if(row&&row.title&&row.key&&!shelves.has(row.key))shelves.set(row.key,row);});
      if(provider==='fenix'&&!shelfId&&shelfStrip.children.length!==shelves.size+1)drawShelves();
      if(fenix.metadataOnly)legs.push('Busca no índice Cinemeta · reprodução depende de uma fonte do Fênix Flix');
      else if(fenix.status==='ok'||fenix.status==='partial'){
        if(fenix.availableShelves>0){
          legs.push('Fênix Flix: '+fenix.availableShelves+' '+(fenix.availableShelves===1?'coleção publicada':'coleções publicadas')+
            ' · '+(fenix.pagedShelves?fenix.pagedShelves+' com paginação':'sem paginação anunciada'));
        }else legs.push('Fênix Flix: '+(fenix.matched>0?'catálogo publicado':'sem catálogo publicado'));
      }else if(fenix.status==='error')legs.push('Fênix Flix indisponível');
    }
    coverage.textContent=[count.toLocaleString('pt-BR')+' exibidos'].concat(legs).join(' · ');
    coverage.title=textOnly(data&&data.notice);
  }
  if(page==='search'){var form=el('form','form-row');input=el('input','field');input.type='search';input.placeholder='Filme ou série';input.setAttribute('aria-label','Filme ou série');input.value=ui.query;
    var find=el('button','btn primary','Buscar');find.type='submit';add(base,add(form,input,find));form.addEventListener('submit',function(e){e.preventDefault();ui.query=input.value.trim();run(false,1);});}
  function drawChips(restore){
    clear(chips);[{id:'',name:'Todos'}].concat(genreList).forEach(function(g){var label=g.name, value=g.id;
      var b=btn('chip',label,function(){ui.filter=value===''?'':label;selectedId=value;chips.querySelectorAll('button').forEach(function(x){activeButton(x,x===b);});run(false,1);});
      b.dataset.genre=label;activeButton(b,(ui.filter||'Todos')===label);chips.appendChild(b);if(restore===label)b.focus({preventScroll:true});
    });
  }
  if(page!=='search'||genreList.length){base.appendChild(chips);drawChips();}
  base.appendChild(result);
  if(!items){rpc('genres',{type:type}).then(function(d){if(token!==serial)return;var remote=arr(d&&d.genres||d&&d.items||d);
    remote.forEach(function(g){if(typeof g==='string')g={id:g,name:g};if(!g||!textOnly(g.name||g.title||g.label))return;
      var name=g.name||g.title||g.label, existing=genreList.find(function(x){return fold(x.name)===fold(name);});if(existing){existing.id=String(g.id||existing.id);existing.count=g.count||existing.count;}else if(fold(name)!=='todos'){genreList.push({id:String(g.id||name),name:name,count:g.count});}
    });genreList.sort(function(a,b){return a.name.localeCompare(b.name,'pt-BR');});
    var focused=chips.contains(document.activeElement)?document.activeElement.dataset.genre:null;
    if(!chips.isConnected&&genreList.length)base.insertBefore(chips,result);
    if(chips.isConnected)drawChips(focused);
  },function(){});}
  function genreMatches(t){return !ui.filter||genresFrom([t]).some(function(g){return fold(g)===fold(ui.filter);});}
  function run(append,next,offsets){
    if(append&&fetching)return;
    fetching=true;
    if(observer){observer.disconnect();observer=null;}
    var n=++ui.requestToken, query=page==='search'?ui.query:'';
    var narrowed=all.filter(function(t){return (!provider||t.source===provider)&&(!query||fold(t.title).indexOf(fold(query))>=0)&&genreMatches(t);});
    if(!append&&narrowed.length)grid(result,narrowed,false);
    if(items||(page==='search'&&!query&&!ui.filter&&!provider)){
      fetching=false;
      if(!narrowed.length)message(result,page==='search'?'Busque um título':'Nenhum título disponível',null);return;
    }
    if(!append&&!narrowed.length)loading(result);var previous=result.querySelector('.next-page'),moveFocus=previous&&previous===document.activeElement;if(previous)previous.remove();
    var genre=ui.filter, genreId=selectedId||(genreList.find(function(x){return x.name===genre;})||{}).id||'';
    rpc('search',{query:query,type:type,genre:genre,genreId:genreId,page:next,offsets:offsets,source:provider,shelf:shelfId}).then(function(d){
      if(token!==serial||n!==ui.requestToken)return;
      fetching=false;
      var list=vod(Array.isArray(d)?d:d&&d.items).filter(function(t){return (!type||t.type===type)&&(!genre||!arr(t.genres).length||genreMatches(t));});
      if(list.length){
        var previousGrid=result.querySelector('.catalog-grid'), previousCount=append&&previousGrid?previousGrid.children.length:0;
        var g=grid(result,list,append);if(append&&moveFocus){var firstNew=g.children[previousCount];if(firstNew)firstNew.focus();}
      }else if(!append&&!narrowed.length){message(result,genre?'Nenhum título nesta categoria':'Nenhum título encontrado',genre?'Escolha outra categoria.':'Confira as fontes nas configurações.',genre?null:[{label:'Configurações',tap:function(){go('settings');}}]);}
      var seen=result.querySelector('.catalog-grid');
      if(!items)updateCoverage(d,seen?seen.children.length:0);
      if(d&&d.nextPage){
        var b=btn('btn next-page',!seen||list.length===0?'Procurar mais':'Carregar mais',function(){run(true,d.nextPage,d.offsets);});
        result.appendChild(b);if(moveFocus&&document.activeElement===document.body)b.focus();
        if(window.IntersectionObserver&&seen&&seen.children.length>=24){
          observer=new IntersectionObserver(function(entries){if(token!==serial||!b.isConnected){if(observer)observer.disconnect();return;}if(entries.some(function(x){return x.isIntersecting;}))run(true,d.nextPage,d.offsets);},{rootMargin:'220px'});
          observer.observe(b);
        }
      }
    },function(){if(token!==serial||n!==ui.requestToken)return;fetching=false;
      if(!narrowed.length&&!append)message(result,'Catálogo indisponível','Revise as fontes configuradas.',[{label:'Tentar novamente',tap:function(){run(false,1);}}]);
      else {say('Não foi possível atualizar os resultados.');if(append)result.appendChild(btn('btn next-page','Tentar carregar mais',function(){run(true,next,offsets);}));}
    });
  }
  run(false,1);
}
function liveName(g){return textOnly(g.title||g.name||g.label,'Categoria');}
function liveGroup(g){return String(g.id||g.key||liveName(g));}
var guideClock=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'});
function guideMs(t){t=Number(t);return t<1e12?t*1000:t;}
function guideRows(data){return arr(data&&data.items).filter(function(p){return p&&p.title&&guideMs(p.end)>Date.now()&&guideMs(p.start)>0;}).sort(function(a,b){return guideMs(a.start)-guideMs(b.start);});}
function toLiveProgramGuide(list){
  var distinct=new Set();
  return arr(list).map(function(p){
    return {title:textOnly(p.title).slice(0,180),startMs:Math.round(guideMs(p.start)),endMs:Math.round(guideMs(p.end))};
  }).filter(function(p){
    var k=[p.startMs,p.endMs,p.title].join('|');
    if(!p.title||!Number.isSafeInteger(p.startMs)||!Number.isSafeInteger(p.endMs)||
       p.startMs<=0||p.endMs<=p.startMs||p.endMs-p.startMs>86400000||distinct.has(k))return false;
    distinct.add(k);return true;
  }).sort(function(a,b){return a.startMs-b.startMs;}).slice(0,36);
}
function epgDuration(ms){
  var n=Math.max(0,Math.floor(ms/60000)), h=Math.floor(n/60), m=n%60;
  return (h?h+' h ':'')+m+' min';
}

function syncNativeGuide(item,items){
  if(item&&typeof item.id==='string')rpc('liveProgram',{channelId:item.id,items:items}).catch(function(){});
}
function requestGuide(item){
  return rpc('guide',{id:item.id},10000);
}
function openLiveGuide(item,origin,fetch){
  if(!item)return;
  if(overlay.firstChild)closeSheet(false);
  returnFocus=origin;var token=++modalSerial;
  var veil=el('div','veil epg-veil'), panel=el('section','sheet epg-sheet');
  panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','Guia de programação');
  var close=btn('btn epg-close','Voltar aos canais',function(){closeSheet();});
  var body=el('div','epg-browser'), title=el('h2','',item.title||'Canal');
  var chrome=el('header','epg-header');add(chrome,add(el('div','epg-heading'),el('div','sheet-tag','GUIA DE PROGRAMAÇÃO'),title),close);
  add(overlay,add(veil,add(panel,chrome,body)));setInert(true);close.focus({preventScroll:true});
  veil.addEventListener('click',function(e){if(e.target===veil)closeSheet();});
  var run=0;
  function valid(turn){return modalSerial===token&&turn===run&&body.isConnected;}
  function load(refresh){
    var turn=++run;
    if(body.contains(document.activeElement))close.focus({preventScroll:true});
    loading(body);body.setAttribute('aria-busy','true');
    fetch(item,refresh).then(function(entry){
      if(!valid(turn))return;
      clear(body);body.removeAttribute('aria-busy');
      var now=Date.now(), list=entry.items.filter(function(p){return p.endMs>now;});
      if(!list.length){
        message(body,'Sem programação disponível',textOnly(entry.notice,'Este canal não informou horários na guia.'),
          [{label:'Atualizar guia',tap:function(){load(true);}}]);return;
      }
      var rows=el('div','epg-list');rows.setAttribute('role','list');rows.setAttribute('aria-label','Programas deste canal');
      var dayFmt=new Intl.DateTimeFormat('pt-BR',{weekday:'short',day:'2-digit',month:'short'}), lastDay='';
      list.forEach(function(p,i){
        var row=el('article','schedule-row epg-event'), live=p.startMs<=now&&p.endMs>now;
        row.setAttribute('role','listitem');if(isTV)row.tabIndex=0;
        row.classList.toggle('is-now',live);
        var day=dayFmt.format(p.startMs), first=day!==lastDay;lastDay=day;
        var range=guideClock.format(p.startMs)+' – '+guideClock.format(p.endMs);
        row.setAttribute('aria-label',p.title+' · '+day+' '+range+(live?' · No ar':''));
        add(row,add(el('span','epg-when'),el('b','schedule-time',range),first?el('small','epg-day',day):null),
          el('strong','epg-title',p.title),live?el('small','epg-badge','No ar'):null);
        rows.appendChild(row);
      });
      body.appendChild(rows);
      if(isTV&&document.activeElement===close)focusRemote(rows.querySelector('.is-now')||rows.firstElementChild);
    },function(){
      if(!valid(turn))return;
      body.removeAttribute('aria-busy');
      message(body,'Não foi possível carregar a programação','A reprodução do canal continua. Tente carregar o guia de novo.',
        [{label:'Tentar de novo',tap:function(){load(true);}}]);
    });
  }
  panel.addEventListener('keydown',function(e){
    if(!isTV||!/^(ArrowUp|ArrowDown)$/.test(e.key))return;
    var a=document.activeElement, rows=body.querySelectorAll('.epg-event'), down=e.key==='ArrowDown';
    var i=Array.prototype.indexOf.call(rows,a);
    if(i>=0){
      e.preventDefault();e.stopPropagation();
      focusRemote(down?rows[i+1]:(rows[i-1]||close));
    }else if(a===close&&down){
      var target=rows[0]||body.querySelector('button:not(:disabled)');
      if(target){e.preventDefault();e.stopPropagation();focusRemote(target);}
    }
  });
  load(false);
}
function channelGuide(item, panel){
  var section=el('section','schedule'), toggle=btn('btn schedule-toggle','Guia de programação',function(){
    rows.hidden=!rows.hidden;toggle.setAttribute('aria-expanded',String(!rows.hidden));
  }), rows=el('div','schedule-rows');
  rows.hidden=true;toggle.setAttribute('aria-expanded','false');
  add(section,toggle,rows);panel.insertBefore(section,panel.querySelector('.sheet-tag'));
  rows.appendChild(el('p','','Carregando programação…'));
  requestGuide(item).then(function(data){
    var programmes=guideRows(data);syncNativeGuide(item,toLiveProgramGuide(programmes));
    if(!rows.isConnected)return;clear(rows);
    if(!programmes.length){rows.appendChild(el('p','',textOnly(data&&data.notice,'Sem programação disponível para este canal.')));return;}
    programmes.slice(0,16).forEach(function(p){
      var now=guideMs(p.start)<=Date.now(), time=guideClock.format(guideMs(p.start))+' – '+guideClock.format(guideMs(p.end));
      add(rows,add(el('div','schedule-row'+(now?' is-now':'')),el('span','schedule-time',time),el('span','',p.title),now&&el('small','','Agora')));
    });
  },function(){if(rows.isConnected){clear(rows);rows.appendChild(el('p','','Não foi possível carregar o guia agora.'));}});
}
var activeLive=null, liveRequestId=0;
function stopLive(){
  if(!activeLive)return;
  if(activeLive.cleanup)activeLive.cleanup();
  activeLive=null;
  rpc('liveStop',{}).catch(function(){});
}
function renderLive(){
  stopLive();
  var token=++serial,lSeq=0,known=[],cached=new Set(),tuned=null,previewState='',selected=null,guideTimer=null,guideVersion=0,rectState='',guideById=new Map(),guidePending=new Map(),lastRefresh=0;
  clear(main);
  var base=el('section','page live-page'), top=el('div','live-top'), layout=el('div','live-layout3'), groups=el('aside','live-groups'), center=el('div','live-results'), header=el('div','live-header'), channels=el('div','live-channels'), title=el('h2','','Todos os canais'), count=el('span','live-total');
  var right=el('aside','live-detail'), feed=el('div','live-box'), screen=btn('live-screen',null,function(){if(tuned)openFull(tuned);}), playerLabel=el('p','live-screen-status','Selecione um canal'), focusName=el('h2','live-detail-title','Guia de programação'), guide=el('div','schedule-rows'), tools=el('div','live-detail-tools');
  var tuneStatus=el('p','live-tune-status');tuneStatus.setAttribute('role','status');
  var timeline=el('div','live-program'), liveProgramName=el('strong','live-program-name'),
      liveProgramTrack=el('progress','live-progress'), liveProgramSpent=el('span'), liveProgramLeft=el('span');
  timeline.hidden=true;liveProgramTrack.setAttribute('aria-label','Progresso estimado pela programação');
  liveProgramTrack.max=100;
  add(timeline,add(el('div','live-program-heading'),el('span','live-program-live','NO AR'),liveProgramName),liveProgramTrack,
      add(el('div','live-program-labels'),liveProgramSpent,liveProgramLeft));

  var full=btn('btn live-full','Tela cheia',function(){if(tuned)openFull(tuned);});full.disabled=true;
  var chosenFrom=null, guideButton=btn('btn live-guide-open','Guia',function(){if(selected)openLiveGuide(selected,guideButton,getGuide);});
  guideButton.setAttribute('aria-label','Guia de programação');guideButton.disabled=true;
  var variants=btn('btn','Fontes',function(){if(selected)showSources(selected,null,null,variants);});variants.disabled=true;
  var retry=btn('btn','Tentar de novo',function(){if(tuned)tune(tuned);});retry.hidden=true;
  screen.disabled=true;screen.setAttribute('aria-label','Abrir canal em tela cheia');
  add(screen,playerLabel);add(feed,screen,tuneStatus,timeline,add(tools,guideButton,full,variants,retry));add(right,feed,focusName,guide);
  groups.setAttribute('aria-label','Categorias de TV ao vivo');add(top,el('h1','','TV ao vivo'));
  var form=el('form','live-search'), input=el('input','field');input.type='search';input.placeholder='Buscar canal';input.setAttribute('aria-label','Buscar canal');input.value=ui.liveView.query;
  var submit=el('button','btn','Buscar');submit.type='submit';add(form,input,submit);form.addEventListener('submit',function(e){e.preventDefault();ui.liveView.query=input.value.trim();load(false,1);});add(top,form);
  add(header,title,count);add(center,header,channels);add(layout,groups,center,right);add(main,add(base,top,layout));
  guide.appendChild(el('p','','Escolha um canal para ver o que está no ar e a seguir.'));
  function sendRect(){
    if(!tuned||!screen.isConnected||activeLive!==session)return;
    var r=screen.getBoundingClientRect(), h=innerHeight, mastHeight=mast.getBoundingClientRect().bottom;
    var showing=r.top>=mastHeight&&r.bottom<=h+2&&r.left>=0&&r.right<=innerWidth+2&&!overlay.firstChild;
    var p={viewport:innerWidth|0,viewportHeight:innerHeight|0,x:Math.round(r.left),y:Math.round(r.top),w:showing?Math.round(r.width):0,h:showing?Math.round(r.height):0};
    var k=JSON.stringify(p);if(k!==rectState){rectState=k;rpc('liveRect',p).catch(function(){});}
  }
  var scheduled=false;
  function queueRect(){
    if(scheduled)return;scheduled=true;requestAnimationFrame(function(){scheduled=false;sendRect();});
  }
  function getGuide(item,refresh){
    if(!refresh&&guideById.has(item.id)){
      var remembered=guideById.get(item.id);
      if(tuned&&tuned.id===item.id)syncNativeGuide(item,remembered.items);
      return Promise.resolve(remembered);
    }
    if(guidePending.has(item.id))return guidePending.get(item.id);
    var work=requestGuide(item).then(function(raw){
      guidePending.delete(item.id);
      var entry={items:toLiveProgramGuide(guideRows(raw)),notice:raw&&raw.notice};
      if(activeLive===session){
        if(guideById.size>=48)guideById.delete(guideById.keys().next().value);
        guideById.set(item.id,entry);syncNativeGuide(item,entry.items);updateTimeline();
      }
      return entry;
    },function(err){guidePending.delete(item.id);throw err;});
    guidePending.set(item.id,work);return work;
  }
  function drawGuide(entry){
    clear(guide);
    var programmes=entry.items.filter(function(p){return p.endMs>Date.now();}).slice(0,12);
    if(!programmes.length){guide.appendChild(el('p','',textOnly(entry.notice,'Programação não disponível para este canal.')));return;}
    programmes.forEach(function(p){
      var row=el('div','schedule-row');row.dataset.startMs=p.startMs;row.dataset.endMs=p.endMs;
      if(isTV)row.tabIndex=0;
      add(guide,add(row,el('span','schedule-time',guideClock.format(p.startMs)+' – '+guideClock.format(p.endMs)),el('span','',p.title),el('small','')));
    });updateTimeline();
  }
  function updateTimeline(){
    if(activeLive!==session)return;
    var entry=tuned&&guideById.get(tuned.id), now=Date.now(), current=null, next=false;
    guide.querySelectorAll('[data-start-ms]').forEach(function(row){
      var start=Number(row.dataset.startMs),end=Number(row.dataset.endMs),onAir=start<=now&&now<end;
      row.hidden=end<=now&&document.activeElement!==row;row.classList.toggle('is-now',onAir);
      row.querySelector('small').textContent=onAir?'Agora':(!next&&start>now?'A seguir':'');
      if(start>now)next=true;
    });
    if(entry)entry.items.forEach(function(p){if(now>=p.startMs&&now<p.endMs)current=p;});
    var was=timeline.hidden;
    timeline.hidden=!current;
    if(current){
      var elapsed=now-current.startMs,left=current.endMs-now;
      liveProgramName.textContent=current.title;
      liveProgramTrack.value=100*elapsed/(current.endMs-current.startMs);
      liveProgramSpent.textContent=epgDuration(elapsed)+' decorridos';
      liveProgramLeft.textContent='Faltam '+epgDuration(Math.ceil(left/60000)*60000);
    }
    if(was!==timeline.hidden)queueRect();
    if(tuned&&entry&&!entry.items.some(function(p){return p.endMs>now;})&&now-lastRefresh>60000){
      lastRefresh=now;
      var refreshedId=tuned.id;
      getGuide(tuned,true).then(function(updated){if(activeLive===session&&selected&&selected.id===refreshedId)drawGuide(updated);}).catch(function(){});
    }
  }
  var liveClock=setInterval(updateTimeline,1000);
  var session={next:0,rect:queueRect,cleanup:function(){clearInterval(liveClock);clearTimeout(guideTimer);},restore:function(){if(tuned&&activeLive===session){session.expanded=false;rectState='';tune(tuned);}},expand:function(){if(tuned)openFull(tuned);},closed:function(){
    if(!tuned||activeLive!==session)return;
    session.expanded=false;
    if(isTV)screen.focus({preventScroll:true});queueRect();
  },onStatus:function(p){
    if(!p||p.token!==session.next||activeLive!==session)return;
    previewState=p.status;
    if(p.status==='playing'){screen.disabled=false;full.disabled=false;screen.classList.add('has-picture');playerLabel.textContent='Ao vivo';tuneStatus.textContent='Ao vivo · '+tuned.title;retry.hidden=true;}
    else if(p.status==='audio'){screen.disabled=false;full.disabled=false;screen.classList.remove('has-picture');playerLabel.textContent='Som ao vivo';tuneStatus.textContent=textOnly(p.message,'Áudio ao vivo · '+tuned.title);retry.hidden=true;}
    else if(p.status==='loading'||p.status==='recovering'){screen.disabled=false;full.disabled=false;screen.classList.remove('has-picture');playerLabel.textContent=textOnly(p.message,'Abrindo '+tuned.title+'…');tuneStatus.textContent=playerLabel.textContent;retry.hidden=true;}
    else if(p.status==='unavailable'){screen.disabled=true;full.disabled=true;screen.classList.remove('has-picture');playerLabel.textContent=textOnly(p.message,'Nenhuma fonte abriu agora.');tuneStatus.textContent=playerLabel.textContent;retry.hidden=false;}
  }};
  activeLive=session;
  function select(item,force){
    if(!item)return;
    if(!force&&selected&&selected.id===item.id)return;
    selected=item;focusName.textContent=item.title||'Canal';variants.disabled=false;guideButton.disabled=false;
    clearTimeout(guideTimer);var version=++guideVersion;clear(guide);guide.appendChild(el('p','','Carregando programação…'));
    guideTimer=setTimeout(function(){getGuide(item,false).then(function(entry){
      if(token===serial&&version===guideVersion&&guide.isConnected)drawGuide(entry);
    },function(){if(guide.isConnected&&version===guideVersion){clear(guide);guide.appendChild(el('p','','Não foi possível carregar o guia agora.'));}});},175);
  }
  function openFull(item){
    if(session.expanded||full.disabled||!tuned||item.id!==tuned.id)return;
    session.expanded=true;
    function failed(){
      if(token!==serial)return;
      session.expanded=false;
      if(!full.disabled)say('Não foi possível ampliar este canal agora.');

    }
    rpc('play',{title:item.title,liveAuto:true,item:compact(item)}).then(function(r){if(r&&r.ok===false)failed();},failed);
  }
  function tune(item){
    if(!tuned||tuned.id!==item.id)lastRefresh=Date.now();
    tuned=item;select(item);updateTimeline();
    getGuide(item,false).catch(function(){});
    full.disabled=true;screen.disabled=true;screen.classList.remove('has-picture');retry.hidden=true;previewState='loading';
    playerLabel.textContent='Abrindo '+item.title+'…';tuneStatus.textContent='Abrindo '+item.title+'…';
    channels.querySelectorAll('.live-channel-row').forEach(function(b){b.classList.toggle('tuned',b.dataset.itemKey===key(item));});
    session.next=++liveRequestId;var id=session.next;
    var bounds=screen.getBoundingClientRect();
    if(bounds.top<mast.getBoundingClientRect().bottom||bounds.bottom>innerHeight)screen.scrollIntoView({block:'nearest',inline:'nearest'});
    sendRect();queueRect();
    rpc('liveTune',{item:compact(item),token:id}).then(function(r){
      if(token===serial&&r&&r.ok===false&&id===session.next)session.onStatus({status:'unavailable',token:id});
    },function(){if(token===serial&&id===session.next)session.onStatus({status:'unavailable',token:id});});
  }
  function groupList(total){
    var focus=groups.contains(document.activeElement)?document.activeElement.dataset.liveGroup:null;
    clear(groups);[{id:'',title:'Todos os canais',count:total}].concat(known).forEach(function(g){
      var id=String(g.id===''?'':liveGroup(g));
      var b=btn('live-group',null,function(){ui.liveView.group=id;groupList(total);load(false,1);});
      b.dataset.liveGroup=id;
      add(b,el('span','',liveName(g)),Number(g.count)>=0&&g.count!=null?el('b','live-group-count',g.count):null);
      activeButton(b,id===ui.liveView.group);groups.appendChild(b);if(focus===id)b.focus({preventScroll:true});
    });
  }
  function channelTile(item){
    var b=btn('live-channel-row',null,function(){if(tuned&&tuned.id===item.id&&!full.disabled)openFull(item);else tune(item);});
    b.dataset.itemKey=key(item);b.classList.toggle('tuned',tuned&&tuned.id===item.id);
    var art=el('span','channel-art'),initials=(textOnly(item.title,'TV').match(/[a-z0-9À-ÿ]+/gi)||['TV']).slice(0,2).map(function(x){return x[0];}).join('');
    add(art,el('span','channel-fallback',initials));image(art,item.logo||item.thumbnail||poster(item)||scenic(item),'channel-logo');
    add(b,art,el('span','channel-title',item.title||'Canal'),el('span','live-row-mark','▶'));b.setAttribute('aria-label','Assistir '+(item.title||'canal'));
    b.addEventListener('focus',function(){chosenFrom=b;select(item);});
    return b;
  }
  layout.addEventListener('keydown',function(e){
    if(!isTV||overlay.firstChild)return;
    var a=document.activeElement, next;
    if(channels.contains(a)&&e.key==='ArrowRight'&&!guideButton.disabled)next=guideButton;
    else if(a===guideButton&&e.key==='ArrowLeft')next=chosenFrom&&chosenFrom.isConnected?chosenFrom:channels.querySelector('.live-channel-row');
    else if(tools.contains(a)&&e.key==='ArrowDown')next=guide.querySelector('.schedule-row:not([hidden])');
    else if(guide.contains(a)&&e.key==='ArrowUp'&&a===guide.querySelector('.schedule-row:not([hidden])'))next=guideButton;
    if(next){e.stopPropagation();e.preventDefault();focusRemote(next);}
  });
  var total=null;groupList(total);
  function load(append,page){
    var run=++lSeq,id=ui.liveView.group,query=ui.liveView.query;
    var match=known.find(function(g){return liveGroup(g)===id;});title.textContent=id&&match?liveName(match):'Todos os canais';
    if(!append){loading(channels);count.textContent='';}
    rpc('live',{group:id,query:query,page:page}).then(function(r){
      if(token!==serial||run!==lSeq)return;
      r=r||{};var incoming=arr(r.groups);
      if(incoming.length)known=incoming.filter(function(g){return g&&liveGroup(g)!=='all'&&fold(liveName(g))!=='todos os canais';});
      var all=incoming.find(function(g){return g&&liveGroup(g)==='all';});if(all)total=all.count;
      groupList(total);match=known.find(function(g){return liveGroup(g)===id;});title.textContent=id&&match?liveName(match):'Todos os canais';
      var list=arr(r.items).filter(Boolean).map(function(t){return Object.assign({},t,{type:'live'});});
      if(!append&&!list.length){
        message(channels,r.nextPage?'Sem canais nesta página':(query?'Nenhum canal encontrado':'Nenhum canal disponível'),textOnly(r.notice,'Mude de categoria ou confira a sua fonte de TV.'),
          r.nextPage?[{label:'Procurar mais canais',tap:function(){load(true,r.nextPage);}}]:null);
        return;
      }
      var listNode=append&&channels.querySelector('.live-channel-list');
      if(!listNode){clear(channels);cached=new Set();listNode=el('div','live-channel-list');channels.appendChild(listNode);}
      var out=null,prev=channels.querySelector('.next-page'),restore=prev&&prev===document.activeElement;if(prev)prev.remove();
      list.forEach(function(item){if(!cached.has(key(item))){cached.add(key(item));var node=channelTile(item);listNode.appendChild(node);if(!out)out=node;}});
      var visibleCount=typeof r.total==='number'?r.total:cached.size;count.textContent=visibleCount+(visibleCount===1?' canal':' canais');
      if(r.nextPage)channels.appendChild(btn('btn next-page','Mais canais',function(){load(true,r.nextPage);}));
      if(restore&&out)out.focus();if(!selected&&list.length)select(list[0]);
    },function(){if(token===serial&&run===lSeq)message(channels,'TV ao vivo indisponível','Tente carregar novamente.',[{label:'Tentar de novo',tap:function(){load(false,1);}}]);});
  }
  load(false,1);
}
function openCollection(title,items){go('collection',{title:title,items:items});}
function openDetail(item,origin,auto){if(!item||!item.id)return;pushPage(origin);ui.page='detail';ui.detail=item;ui.tab='overview';ui.season=null;syncNav();window.scrollTo(0,0);drawDetail();if(isTV){var first=main.querySelector('.detail-hero .primary');if(first)first.focus({preventScroll:true});}else focusFirst(main,'.detail-hero .primary');
  var t=++serial; rpc('detail',field(item)).then(function(d){if(t!==serial||ui.page!=='detail')return;if(d&&typeof d==='object'){ui.detail=mergeDetail(item,d);if(!trailerSession)redrawDetailKeepingFocus();}if(auto)startWatch(ui.detail,document.activeElement);else scheduleAutoTrailer(ui.detail);},function(){if(auto&&t===serial)startWatch(ui.detail,document.activeElement);else if(t===serial)scheduleAutoTrailer(ui.detail);});
}
function detailFocusKey(node){return node&&main.contains(node)?node.dataset.focusKey:'';}
function redrawDetailKeepingFocus(){
  var old=document.activeElement, oldKey=detailFocusKey(old), originKey=detailFocusKey(returnFocus);
  var scrollY=window.scrollY, cast=main.querySelector('.cast'), castX=cast?cast.scrollLeft:0;
  drawDetail();
  var nodes=Array.from(main.querySelectorAll('[data-focus-key]'));
  function locate(k){return k&&nodes.find(function(n){return n.dataset.focusKey===k;});}
  window.scrollTo(0,scrollY);cast=main.querySelector('.cast');if(cast)cast.scrollLeft=castX;
  if(originKey&&overlay.firstChild)returnFocus=locate(originKey)||main.querySelector('.tab[aria-selected="true"]');
  if(!overlay.firstChild&&oldKey){
    var same=locate(oldKey)||main.querySelector('.tab[aria-selected="true"]');
    if(same){try{same.focus({preventScroll:true});}catch(_){same.focus();}}
  }
}
function episodeSeasons(item){
  var seasons=arr(item.seasons);
  if(!seasons.length&&arr(item.episodes).length){var grouped=new Map();item.episodes.forEach(function(e){var n=e.season==null?e.seasonNumber:e.season;if(n==null)n=1;if(!grouped.has(n))grouped.set(n,[]);grouped.get(n).push(e);});seasons=Array.from(grouped,function(p){return {number:p[0],episodes:p[1]};});}
  return seasons.filter(function(s){return s&&Number.isInteger(Number(seasonNum(s)))&&Number(seasonNum(s))>=0;}).sort(function(a,b){return (Number(seasonNum(a))||Infinity)-(Number(seasonNum(b))||Infinity);});
}
function seasonNum(s){return s.number===undefined?s.season:s.number;}
function episodeNum(e){return e.number===undefined?e.episode:e.number;}
function episodeTitle(e){var n=episodeNum(e), t=textOnly(e.title, textOnly(e.name));return t&& !/^(episode|episódio)\s*#?\s*\d+$/i.test(t)?t:'Episódio '+n;}
function selectedSeason(seasons){return seasons.find(function(s){return ui.season!=null&&Number(seasonNum(s))===Number(ui.season);})||seasons[0];}
var seasonMeta=new Map();
function seasonMetaKey(item,s){return artKey(item)+'|'+seasonNum(s);}
function seasonLocal(item,s){var k=seasonMetaKey(item,s);if(seasonMeta.has(k))return seasonMeta.get(k);
  if(seasonMeta.size>=36)seasonMeta.delete(seasonMeta.keys().next().value);
  var result=rpc('seasonDetails',Object.assign(field(item),{season:Number(seasonNum(s))})).then(function(payload){return arr(payload&&payload.episodes);},function(){seasonMeta.delete(k);return [];});
  seasonMeta.set(k,result);return result;
}
function renderEpisodeCopy(b,item,ep){
  var n=episodeNum(ep), title=episodeTitle(ep), summary=textOnly(ep.synopsis,textOnly(ep.overview,textOnly(ep.description))), dur=Number(ep.duration);
  var label='Episódio '+n+(title==='Episódio '+n?'':': '+title);
  b.setAttribute('aria-label',label);
  clear(b);
  var art=el('span','episode-art');image(art,[ep.thumb,ep.thumbnail,ep.image,ep.still,scenic(item),poster(item)]);
  var badges=el('span','episode-badges'),copy=el('span','episode-copy');
  add(badges,el('span','episode-index','E'+n),Number.isFinite(dur)&&dur>0?el('span','episode-duration',dur+' min'):null);
  add(copy,badges,el('strong','episode-title',title),summary?el('span','episode-synopsis',summary):null);
  add(b,art,el('span','episode-play','▶'),copy);
}
function mergeEpisodeCopy(row,local){
  ['title','synopsis','thumb','duration'].forEach(function(k){if(local[k])row[k]=local[k];});
}

function startWatch(item,origin){if(item.type!=='series'){showSources(item,null,null,origin);return;}var seasons=episodeSeasons(item), resume=ui.localResume.get(key(item))||item,
  s=seasons.find(function(z){return resume.resumeSeason!=null&&+seasonNum(z)===+resume.resumeSeason;})||
    seasons.find(function(z){return Number(seasonNum(z))>0&&arr(z.episodes).length>0;})||seasons.find(function(z){return arr(z.episodes).length>0;}),
  e=s&&(arr(s.episodes).find(function(z){return resume.resumeEpisode!=null&&+episodeNum(z)===+resume.resumeEpisode;})||arr(s.episodes)[0]);if(e){showSources(item,seasonNum(s),e,origin);return;}selectTab('episodes',true);}
function drawDetail(){var item=ui.detail;if(!item)return;clear(main);var hero=el('section','detail-hero'), copy=el('div','detail-copy'), controls=el('div','controls');image(hero,[item.tmdbBackdrop,scenic(item),item.tmdbPoster,poster(item)],'scenic');if(!scenic(item)&&poster(item))hero.classList.add('poster-banner');
  var play=playBtn(progress(item)>0?'Continuar':'Assistir',function(){startWatch(item,play);});play.dataset.focusKey='play';
  var fav=btn('btn',null,function(){favorite(item,fav);});fav.dataset.focusKey='favorite';updateFavorite(item,fav);
  add(copy,el('p','kicker',item.type==='series'?'Série':'Filme'),titleArt(item),meta(item),item.synopsis&&el('p','synopsis',item.synopsis),add(controls,play,fav));if(itemTrailer(item)){var trailerShortcut=btn('btn','Trailer',function(){selectTab('trailer',true);});trailerShortcut.dataset.focusKey='trailer-shortcut';controls.appendChild(trailerShortcut);}add(main,add(hero,copy));
  var tabs=el('div','tabs');tabs.setAttribute('role','tablist');var panes=[['overview','Visão geral']];if(item.type==='series')panes.push(['episodes','Episódios']);panes.push(['details','Detalhes'],['trailer','Trailer']);
  panes.forEach(function(t){var b=btn('tab',t[1],function(){selectTab(t[0],true);});b.setAttribute('role','tab');b.dataset.tab=t[0];b.dataset.focusKey='tab-'+t[0];b.setAttribute('aria-selected',ui.tab===t[0]?'true':'false');tabs.appendChild(b);});
  var panel=el('section','panel');panel.id='detail-panel';panel.setAttribute('role','tabpanel');add(main,tabs,panel);detailPanel(panel);
}
function selectTab(tab,focus){clearTrailerTimer();if(tab==='trailer'){showInlineTrailer(false);return;}ui.tab=tab;var target=main.querySelector('#detail-panel');if(!target)return;main.querySelectorAll('[data-tab]').forEach(function(b){b.setAttribute('aria-selected',b.dataset.tab===tab?'true':'false');if(focus&&b.dataset.tab===tab)b.focus();});detailPanel(target);}
function episodeList(item,seasons,limit){
  var wrap=el('div','episode-list'),s=selectedSeason(seasons);if(!s)return wrap;
  wrap.setAttribute('aria-label','Episódios');
  var rows=arr(s.episodes).filter(function(e){return e&&Number.isInteger(Number(episodeNum(e)))&&Number(episodeNum(e))>0;}).sort(function(a,b){return Number(episodeNum(a))-Number(episodeNum(b));});
  var shown=rows.slice(0,limit==null?rows.length:limit), controls=new Map();
  shown.forEach(function(ep){var n=episodeNum(ep), b=btn('episode',null,function(){showSources(item,seasonNum(s),ep,b);});
    b.dataset.focusKey='ep-'+seasonNum(s)+'-'+n;renderEpisodeCopy(b,item,ep);wrap.appendChild(b);controls.set(Number(n),b);
  });
  if(shown.length&&Number(seasonNum(s))>0)seasonLocal(item,s).then(function(data){
    if(!data.length)return;
    var local=new Map(data.filter(Boolean).map(function(e){return [Number(episodeNum(e)),e];}));
    shown.forEach(function(ep){var i=Number(episodeNum(ep)),l=local.get(i), b=controls.get(i);if(!l)return;
      mergeEpisodeCopy(ep,l);if(b&&b.isConnected)renderEpisodeCopy(b,item,ep);
    });
  });
  return wrap;
}
function detailPanel(panel){clear(panel);var item=ui.detail,seasons=episodeSeasons(item);
  if(ui.tab==='episodes'){
    if(!seasons.length){panel.appendChild(el('p','','Nenhum episódio informado pela fonte.'));return;}
    var selected=selectedSeason(seasons), tabs=el('div','seasons'), body=el('div','episode-panel-body');
    var heading=el('div','season-controls');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Temporadas');
    function renderSeason(){clear(body);var list=episodeList(item,seasons);add(body,list.children.length?list:el('p','','Nenhum episódio nesta temporada.'));}
    function selectSeason(n){ui.season=n;Array.from(tabs.children).forEach(function(b){activeButton(b,Number(b.dataset.season)===Number(n));});renderSeason();}
    function step(dir){
      var i=seasons.indexOf(selectedSeason(seasons)), next=seasons[i+dir];if(!next)return;
      selectSeason(seasonNum(next));var b=tabs.children[i+dir];b.focus({preventScroll:true});b.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function arrow(label,glyph,dir){var b=btn('season-step',glyph,function(){step(dir);});b.setAttribute('aria-label',label);return b;}
    seasons.forEach(function(s){var n=seasonNum(s),b=btn('chip',Number(n)===0?'Especiais':'Temporada '+n,function(){selectSeason(n);});b.dataset.season=n;
      b.dataset.focusKey='season-'+n;activeButton(b,s===selected);tabs.appendChild(b);});
    function horizontal(ev){if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight')return;
      var target=ev.target.closest('button'), next=target&&(ev.key==='ArrowRight'?target.nextElementSibling:target.previousElementSibling);
      if(next&&next.matches('button')){ev.preventDefault();ev.stopPropagation();next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',inline:'nearest'});}
    }
    tabs.addEventListener('keydown',horizontal);body.addEventListener('keydown',horizontal);renderSeason();
    if(seasons.length>1)add(heading,arrow('Temporada anterior','‹',-1),tabs,arrow('Próxima temporada','›',1));else add(heading,tabs);
    add(panel,heading,body);var current=tabs.querySelector('[aria-pressed="true"]');if(current&&current.offsetLeft>tabs.clientWidth)tabs.scrollLeft=current.offsetLeft-tabs.offsetLeft;return;
  }
  if(ui.tab==='details'){
    var synopsis=el('section','detail-synopsis-tv');
    add(synopsis,el('h2','','Sinopse'),el('p','',textOnly(item.synopsis,'Sinopse indisponível.')));
    if(isTV){synopsis.tabIndex=0;synopsis.dataset.focusKey='detail-synopsis';synopsis.setAttribute('aria-label','Sinopse');}
    add(panel,synopsis);
    var people=arr(item.cast), cast=el('section','detail-cast-tv');add(cast,el('h2','','Elenco'));
    if(people.length){
      var row=el('div','cast');
      people.forEach(function(person,i){
        var n=el('article','actor'), name=textOnly(person.name,'Artista'), role=person.role||person.character||'';
        var p=el('div','portrait',name.split(/\s+/).slice(0,2).map(function(a){return a[0];}).join(''));
        image(p,[person.photoBackup,person.photo,person.image,person.headshot]);
        if(isTV){n.tabIndex=0;n.dataset.focusKey='detail-cast-'+fold(name)+'-'+i;n.setAttribute('aria-label',role?name+' · '+role:name);}
        add(n,p,el('b','',name),el('span','',role));row.appendChild(n);
      });
      add(cast,row);
    }else{
      if(isTV){cast.tabIndex=0;cast.dataset.focusKey='detail-cast-empty';cast.setAttribute('aria-label','Elenco indisponível');}
      add(cast,el('p','','Elenco indisponível nesta fonte.'));
    }
    add(panel,cast);return;
  }
  if(seasons.length)add(panel,episodeList(item,seasons,1));if(arr(item.related).length)add(panel,rowShelf('Títulos relacionados',item.related,null));if(!panel.children.length&&item.synopsis)add(panel,el('p','',item.synopsis));
}
function sourceName(raw){var p=raw.provider||raw.source||'Fonte disponível';if(typeof p==='object')p=p.name||p.id||'Fonte';return /^saimo/i.test(p)?'Saimo':(/^f[eê]nix/i.test(p)?'Fênix Flix':p);}
function sourceProps(r){var q=r.quality||'', a=r.audio||r.language||'';return [String(q),String(a)];}
var sourceReasonLabels={format:'Formato não suportado',restricted:'Proteção ou cabeçalhos exigidos',torrent:'Torrent não suportado',address:'Endereço incompatível ou sem HTTPS',external:'Requer player externo'};
function providerSourceCounts(row,name){
 var note=[];
 if(row.status==='noMatch')return name+': não encontrou uma correspondência para este título ou episódio.';
 if(row.returned>0||row.omitted>0){
  var n=Number(row.compatible)||0;
  note.push(n+' '+(n===1?'fonte compatível':'fontes compatíveis'));
 }
 if(row.omitted>0)note.push(row.omitted+' '+(row.omitted===1?'indisponível nesta web':'indisponíveis nesta web'));
 if(row.duplicates>0)note.push(row.duplicates+' '+(row.duplicates===1?'repetição idêntica agrupada':'repetições idênticas agrupadas'));
 return note.length?name+': '+note.join(' · ')+'.':'';
}
function setInert(is){mast.inert=is;main.inert=is;document.body.classList.toggle('modal-open',is);if(activeLive)activeLive.rect();}
function closeSheet(restore){if(!overlay.firstChild)return;modalSerial++;clear(overlay);setInert(false);if(restore!==false&&returnFocus&&returnFocus.isConnected)returnFocus.focus();returnFocus=null;}
function showSources(item,season,ep,origin,refresh){if(!item)return;returnFocus=origin&&origin.isConnected?origin:document.activeElement;var token=++modalSerial;clear(overlay);setInert(true);var veil=el('div','veil'), panel=el('section','sheet'), close=btn('round close-sheet','×',function(){closeSheet();});close.setAttribute('aria-label','Fechar fontes');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','Escolher fonte');var e=ep&&episodeNum(ep);var title=safeEpisodeTitle(item,season,ep);
  var list=el('div','source-list'), filters=el('div','chips'), errors=el('ul','source-errors');add(panel,close,el('h2','','Escolher fonte'),el('p','eyeline',title),el('p','sheet-tag','FONTES DISPONÍVEIS'),filters,list,errors);add(overlay,add(veil,panel));loading(list);close.focus();veil.addEventListener('click',function(x){if(x.target===veil)closeSheet();});
  if(liveItem(item))channelGuide(item,panel);
  var args=Object.assign(field(item),{season:season,episode:e,episodeId:ep&&ep.id,refresh:!!refresh});rpc('sources',args).then(function(result){if(token!==modalSerial)return;var items=arr(Array.isArray(result)?result:result&&result.items);var unavailable=arr(result&&result.unavailable), all=items.concat(unavailable);var failure=result&&result.errors;
    if(!Array.isArray(failure)&&failure&&typeof failure==='object')failure=Object.keys(failure).map(function(p){return {provider:p,message:failure[p]};});
    arr(failure).forEach(function(report){var text=typeof report==='string'?report:sourceName(report)+': '+textOnly(report.message||report.error,'não foi possível consultar.');errors.appendChild(el('li','',text));});
    var stats=result&&result.providers;
    if(stats&&typeof stats==='object')Object.keys(stats).forEach(function(p){
      var row=stats[p]||{}, note=providerSourceCounts(row,sourceName({provider:p}));
      if(note)errors.appendChild(el('li','',note));
    });
    var providers=Array.from(new Set(all.map(sourceName)));if(!all.length){message(list,'Nenhuma fonte encontrada','Tente de novo ou revise as fontes configuradas.',[{label:'Tentar novamente',tap:function(){var o=returnFocus;closeSheet(false);showSources(item,season,ep,o,true);}}]);focusFirst(panel,'.source-list button');return;}
    var selected='Todas';['Todas'].concat(providers).forEach(function(p){var count=p==='Todas'?all.length:all.filter(function(r){return sourceName(r)===p;}).length;
      var b=activeButton(btn('chip',p,function(){selected=p;draw();}),p===selected);b.dataset.provider=p;b.appendChild(el('span','genre-count',count));filters.appendChild(b);});
    function draw(){
      clear(list);filters.querySelectorAll('button').forEach(function(b){activeButton(b,b.dataset.provider===selected);});
      function accepts(r){return selected==='Todas'||sourceName(r)===selected;}
      var playable=items.filter(accepts), notPlayable=unavailable.filter(accepts);
      if(playable.length)list.appendChild(el('h3','source-heading','Para testar na web'));
      playable.forEach(function(r){var p=sourceProps(r), b=btn('source',null,function(){doPlay(item,r,season,ep,items);});b.setAttribute('aria-label',[sourceName(r)].concat(p).filter(Boolean).join(', '));var name=sourceName(r),label=textOnly(r.label);if(label&&!/https?:\/\//i.test(label)&&label!==name)name+=' · '+label;add(b,el('span','play'),el('span','provider',name),el('span','',p[0]||'—'),el('span','',p[1]||'—'));list.appendChild(b);});
      if(notPlayable.length){
        list.appendChild(el('h3','source-heading','Não reproduzíveis na web'));
        var ranks=Object.create(null);
        notPlayable.forEach(function(r){var name=sourceName(r), p=sourceProps(r), reason=sourceReasonLabels[r.reason]||'Não disponível no navegador';
          ranks[name]=(ranks[name]||0)+1;
          add(list,add(el('div','source-unavailable'),
            el('strong','',name+' · Opção '+ranks[name]),el('span','',p.filter(Boolean).join(' · ')),el('small','',reason)));
        });
      }
    }
    draw();if(document.activeElement===close&&items.length)focusFirst(panel,'.source');
  },function(){if(token!==modalSerial)return;message(list,'Falha ao consultar as fontes','Tente novamente.',[{label:'Tentar novamente',tap:function(){var o=returnFocus;closeSheet(false);showSources(item,season,ep,o,true);}}]);focusFirst(panel,'.source-list button');});
}
function seasonKey(s){return s==null?"":s;}
function playbackKey(item,s,e){return [item.id,seasonKey(s),e?episodeNum(e):''].join(':');}
function safeEpisodeTitle(item,s,e){return e?'T'+s+' · E'+episodeNum(e)+' — '+episodeTitle(e):item.title;}
// Compute from the series provider's episode rows, not from a synthesized episode ID.
function nextEpisode(item,season,episode){
  if(!item||item.type!=='series'||season==null||!episode)return null;
  var S=Number(season), E=Number(episodeNum(episode));
  if(!Number.isInteger(S)||S<0||!Number.isInteger(E)||E<1)return null;
  var seasons=episodeSeasons(item), row=seasons.find(function(s){return Number(seasonNum(s))===S;});
  if(!row)return null;
  function valid(s){return arr(s.episodes).filter(function(e){var n=e&&Number(episodeNum(e));return Number.isInteger(n)&&n>0;}).sort(function(a,b){return Number(episodeNum(a))-Number(episodeNum(b));});}
  var current=valid(row);if(!current.some(function(e){return Number(episodeNum(e))===E;}))return null;
  var following=current.find(function(e){return Number(episodeNum(e))>E;});
  if(following)return {season:seasonNum(row),episode:following};
  if(S===0)return null; // Specials do not lead back into regular episodes.
  var nextSeason=seasons.find(function(s){return Number(seasonNum(s))===S+1;});
  var first=nextSeason&&valid(nextSeason)[0];return first?{season:seasonNum(nextSeason),episode:first}:null;
}
function launchNextSources(payload){
  var prior=lastSource;if(!prior||prior.nextHandled||!prior.episode)return;
  if(payload.key&&String(payload.key)!==playbackKey(prior.item,prior.season,prior.episode))return;
  var detail=ui.page==='detail'&&ui.detail&&artKey(ui.detail)===artKey(prior.item)?ui.detail:null;
  var item=detail||prior.item, next=nextEpisode(item,prior.season,prior.episode);
  if(!next){say('Não há um próximo episódio nesta lista.');return;}
  prior.nextHandled=true;stopTrailer();clearTrailerTimer();
  var origin=returnFocus;closeSheet(false);
  if(detail){
    ui.season=next.season;selectTab('episodes',false);
    origin=main.querySelector('[data-focus-key="ep-'+next.season+'-'+episodeNum(next.episode)+'"]')||
      main.querySelector('[data-focus-key="tab-episodes"]')||origin;
  }
  showSources(item,next.season,next.episode,origin&&origin.isConnected?origin:null);
}
function doPlay(item,r,s,e,choices){lastSource={item:item,source:r,season:s,episode:e};var stored=Object.assign(compact(item),{resumeSeason:s,resumeEpisode:e&&episodeNum(e)});var args=Object.assign({},r,{id:r.id||item.id,itemId:item.id,item:stored,title:r.title||safeEpisodeTitle(item,s,e),season:s,episode:e&&episodeNum(e),progress:progress(item),playbackKey:playbackKey(item,s,e),positionMs:positions.get(playbackKey(item,s,e))||0,hasNextEpisode:!!nextEpisode(item,s,e),subtitle:e?episodeTitle(e):""});
  if(!liveItem(item))args.sourceChoices=arr(choices);
  rpc('play',args).then(function(result){if(result&&(result.progress!==undefined||result.nextEpisode===true))window.CenaUI.playbackResult(result);if(result&&result.error)say(textOnly(result.error,'Não foi possível reproduzir esta fonte.'));},function(){say('Não foi possível reproduzir esta fonte. Tente outra opção.');});}
var viewerColors=['linear-gradient(140deg,#a93060,#62379c)','linear-gradient(140deg,#13699f,#254c76)','linear-gradient(140deg,#137858,#225754)','linear-gradient(140deg,#ba541e,#8a2c32)','linear-gradient(140deg,#41409c,#252954)','linear-gradient(140deg,#966919,#765125)'];
function viewerGlyph(name){return Array.from(textOnly(name,'?'))[0].toLocaleUpperCase('pt-BR');}
function switchViewer(){
  stopTrailer();closeSheet(false);ui.data=null;ui.hero=0;ui.localFavorites.clear();ui.localProgress.clear();ui.localResume.clear();positions.clear();lastSource=null;
  ui.detail=null;ui.liveView={group:'',query:''};go('home');focusFirst(mast,'[data-go="home"]');
}
function renderProfiles(editor){
  var token=++serial;stopTrailer();clear(main);
  var base=el('section','page profiles-page');add(main,base);
  if(editor){
    var form=el('form','viewer-form'), input=el('input','field'), colors=el('div','viewer-colors'), actions=el('div','viewer-actions'), error=el('p','viewer-error');
    var avatar=+editor.avatar||0;
    add(base,el('h1','',editor.id?'Editar perfil':'Adicionar perfil'),el('p','profiles-note','Escolha um nome e uma cor para o avatar.'));
    input.maxLength=24;input.required=true;input.placeholder='Nome do perfil';input.value=editor.name||'';input.setAttribute('aria-label','Nome do perfil');
    colors.setAttribute('aria-label','Cor do avatar');
    var colorNames=['Rosa','Azul','Verde','Vermelho','Roxo','Dourado'];
    viewerColors.forEach(function(p,i){var item=btn('avatar-pick',i===avatar?'✓':'',function(){avatar=i;Array.from(colors.children).forEach(function(n,j){activeButton(n,j===i);n.textContent=j===i?'✓':'';});});item.style.setProperty('--viewer-color',p);activeButton(item,i===avatar);item.setAttribute('aria-label',colorNames[i]);colors.appendChild(item);});
    var save=el('button','btn primary','Salvar');save.type='submit';
    var cancel=btn('btn','Cancelar',function(){renderProfiles();});
    error.setAttribute('role','status');
    add(base,add(form,input,colors,add(actions,save,cancel),error));
    form.addEventListener('submit',function(e){e.preventDefault();if(save.disabled)return;save.disabled=true;rpc('viewerProfiles',{action:editor.id?'rename':'create',id:editor.id||'',name:input.value.trim(),avatar:avatar}).then(function(out){if(token!==serial)return;if(out.error){error.textContent=out.error;save.disabled=false;input.focus();return;}if(editor.id)renderProfiles();else switchViewer();},function(){if(token!==serial)return;error.textContent='Não foi possível salvar o perfil.';save.disabled=false;});});
    focusFirst(form,'input');return;
  }
  loading(base);rpc('viewerProfiles',{}).then(function(d){
    if(token!==serial||ui.page!=='profiles')return;clear(base);
    add(base,el('h1','','Quem está assistindo?'),el('p','profiles-note','Cada perfil tem sua própria lista e progresso.'));
    var grid=el('div','viewer-grid'), tools=el('div','viewer-actions');
    arr(d.items).forEach(function(p){var cell=el('div','viewer-cell'),tile=btn('viewer-tile',null,function(){
      if(p.id===d.active){go('home');return;}
      if(tile.disabled)return;tile.disabled=true;rpc('viewerProfiles',{action:'switch',id:p.id}).then(function(){if(token===serial)switchViewer();},function(){if(token===serial){tile.disabled=false;say('Não foi possível trocar de perfil.');}});
    });
    var portrait=el('span','viewer-avatar',viewerGlyph(p.name));portrait.style.setProperty('--viewer-color',viewerColors[p.avatar]||viewerColors[0]);portrait.setAttribute('aria-hidden','true');
    activeButton(tile,p.id===d.active);
    add(grid,add(cell,add(tile,portrait,el('span','viewer-name',p.name)),btn('viewer-edit','Editar',function(){renderProfiles(p);})));
    cell.lastChild.setAttribute('aria-label','Editar perfil '+p.name);});
    if(arr(d.items).length<6){var create=btn('viewer-tile',null,function(){renderProfiles({avatar:arr(d.items).length%6});});create.setAttribute('aria-label','Adicionar perfil');add(grid,add(el('div','viewer-cell'),add(create,el('span','viewer-avatar add-avatar','+'),el('span','viewer-name','Adicionar perfil'))));}
    add(base,grid,add(tools,btn('btn','Configurações',function(){go('settings');})));focusFirst(grid,'[aria-pressed="true"]');
  },function(){if(token===serial)message(base,'Perfis indisponíveis',null,[{label:'Tentar de novo',tap:function(){renderProfiles();}},{label:'Configurações',tap:function(){go('settings');}}]);});
}

function renderSettings(){var token=++serial;loading(main);rpc('settings').then(function(d){if(token!==serial)return;clear(main);var base=el('section','page');add(main,add(base,el('h1','','Configurações'),el('p','','As fontes configuradas aparecem juntas no catálogo. Use fontes autorizadas com HTTPS e compatíveis com o navegador. Os dados e ajustes são salvos neste navegador.')));
  var providers=arr(d&&d.providers).slice();providers.push({id:'tmdb',name:'TMDB',configured:!!(d&&d.tmdbConfigured)});providers.forEach(function(p){var row=el('div','config-row'), info=el('div');add(info,el('strong','',p.name||p.id),el('p','',p.configured?'Configurado':'Não configurado'));var b=btn('btn',p.configured?'Editar':'Configurar',function(){rpc('configure',{provider:p.id}).then(function(){ui.data=null;if(ui.page==='settings')renderSettings();},function(){say('Não foi possível abrir as configurações.');});});add(base,add(row,info,b));});var attribution=el('section','metadata-credit');
  add(attribution,el('strong','','TMDB'),el('p','','Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.'),el('p','','This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  add(base,attribution,add(el('div','controls'),btn('btn','Voltar ao início',function(){go('home');})));
},function(){if(token!==serial)return;message(main,'Configurações indisponíveis',null,[{label:'Tentar novamente',tap:renderSettings}]);});}
function renderRequest(){clear(main);var base=el('section','page'), form=el('form','form-row'), title=el('input','field'), year=el('input','field'), submit=el('button','btn primary','Salvar pedido');title.required=true;title.placeholder='Nome do filme ou da série';title.setAttribute('aria-label','Nome do filme ou da série');year.type='number';year.min=1888;year.max=2150;year.placeholder='Ano (opcional)';year.setAttribute('aria-label','Ano opcional');submit.type='submit';form.addEventListener('submit',function(e){e.preventDefault();if(!title.value.trim())return;rpc('requestTitle',{title:title.value.trim(),year:year.value?Number(year.value):null}).then(function(){title.value='';year.value='';say('Pedido salvo neste aparelho.');},function(){say('Não foi possível salvar o pedido.');});});add(main,add(base,el('h1','','Solicitar um título'),el('p','','Guarde um pedido neste aparelho. Ele não é enviado aos provedores.'),add(form,title,year,submit)));}
function captureOrigin(origin){var n=origin||document.activeElement;return n&&{item:n.dataset.itemKey,go:n.dataset.go,focusKey:n.dataset.focusKey};}
function pushPage(origin){if(ui.page==='home')saveHomeShelves();ui.stack.push({page:ui.page,detail:ui.detail,tab:ui.tab,season:ui.season,filter:ui.filter,query:ui.query,args:ui.args,scroll:window.scrollY,origin:captureOrigin(origin)});}
function go(page,args){if(ui.page==='home')saveHomeShelves();if(ui.page==='live')stopLive();stopTrailer();closeSheet(false);clearTimeout(timer);if(page==='home')ui.stack=[];else if(page!==ui.page)pushPage(document.activeElement);++serial;ui.page=page;ui.args=args;ui.filter='';syncNav();window.scrollTo(0,0);renderPage();if(page==='search'||page==='genres'||page==='request')focusFirst(main,'input');}
function renderPage(){switch(ui.page){case 'home':loadHome(false);break;case 'detail':drawDetail();break;case 'request':renderRequest();break;case 'live':renderLive();break;case 'settings':renderSettings();break;case 'profiles':renderProfiles();break;default:showCatalog(ui.page,ui.args);}}
function back(){if(trailerBack())return true;if(overlay.firstChild){closeSheet();return true;}if(!ui.stack.length){if(ui.page!=='home'){go('home');return true;}return false;}
  if(ui.page==='live')stopLive();clearTimeout(timer);++serial;var p=ui.stack.pop();['page','detail','tab','season','filter','query','args'].forEach(function(k){ui[k]=p[k];});syncNav();renderPage();requestAnimationFrame(function(){window.scrollTo(0,p.scroll||0);var o=p.origin||{};var n=Array.from(document.querySelectorAll('button')).find(function(b){return (o.item&&b.dataset.itemKey===o.item)||(o.focusKey&&b.dataset.focusKey===o.focusKey)||(o.go&&b.dataset.go===o.go);});if(n){if(isTV)n.focus({preventScroll:true});else n.focus();}else focusFirst(main);});return true;
}
function focusRemote(node,block){
  if(!node)return;
  try{node.focus({preventScroll:true});}catch(_){node.focus();}
  node.scrollIntoView({block:block||'nearest',inline:'nearest'});
}
function focusDetailCast(node,vertical){
  focusRemote(node);
  if(vertical&&node){var cast=node.closest('.detail-cast-tv');if(cast)cast.scrollIntoView({block:'nearest',inline:'nearest'});}
}
function scrollLongSection(n,down){
  if(!n)return false;
  var r=n.getBoundingClientRect(), h=window.innerHeight, edge=mast.getBoundingClientRect().bottom+8;
  var distance=down?r.bottom-(h-8):edge-r.top;
  if(distance<6)return false;
  var step=Math.min(Math.max(90,(h-edge)*.64),distance);
  var before=window.scrollY;
  window.scrollBy(0,down?step:-step);
  return Math.abs(window.scrollY-before)>1;
}
function detailRemote(a,k){
  if(!a||!main.contains(a))return false;
  var down=k==='ArrowDown', up=k==='ArrowUp', left=k==='ArrowLeft', right=k==='ArrowRight';
  var selected=main.querySelector('.tab[aria-selected="true"]');
  if(a.matches('.tab')){
    if(left||right){focusRemote(right?a.nextElementSibling:a.previousElementSibling);return true;}
    if(down){
      if(a.dataset.tab!=='trailer'&&a.dataset.tab!==ui.tab)selectTab(a.dataset.tab,false);
      var panel=main.querySelector('#detail-panel');
      var next=panel.querySelector('[data-focus-key="detail-synopsis"], .seasons [aria-pressed="true"], .episode, .row .tile, button');
      if(ui.tab==='episodes')next=panel.querySelector('.seasons [aria-pressed="true"]')||next;
      if(next){focusRemote(next,next.matches('.detail-synopsis-tv')?'start':'nearest');return true;}
    }
  }
  if(a.matches('.detail-synopsis-tv')){
    if(down){if(!scrollLongSection(a,true))focusDetailCast(main.querySelector('.cast .actor, .detail-cast-tv[tabindex="0"]'),true);return true;}
    if(up){if(!scrollLongSection(a,false))focusRemote(selected);return true;}
    return true;
  }
  if(a.matches('.actor[tabindex="0"], .detail-cast-tv[tabindex="0"]')){
    if(left||right){focusDetailCast(right?a.nextElementSibling:a.previousElementSibling,false);return true;}
    if(up){focusRemote(main.querySelector('.detail-synopsis-tv')||selected);return true;}
    return true;
  }
  return false;
}
function keyDirections(ev){if(ev.defaultPrevented||document.querySelector('dialog[open]'))return;var k=ev.key;
  if(k==='Escape'||k==='BrowserBack'||k==='GoBack'){if(back())ev.preventDefault();return;}
  if(!/^Arrow(Up|Down|Right|Left)$/.test(k))return;
  var a=document.activeElement, scope=overlay.firstChild?overlay:document;
  if(a&&a.matches('input,textarea,select')&&!isTV)return;
  if(a&&a.matches('input,textarea,select')&&(k==='ArrowLeft'||k==='ArrowRight'||a.tagName==='SELECT'))return;
  var selectable=Array.from(scope.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')).filter(function(n){return n.getClientRects().length&&!n.closest('[inert]');});
  if(!selectable.length)return;
  ev.preventDefault();
  if(!a||!selectable.includes(a)){
    if(isTV&&lastFocused&&selectable.includes(lastFocused)){focusRemote(lastFocused);return;}
    var fallback=isTV&&ui.page==='detail'&&!overlay.firstChild?(main.querySelector('.tab[aria-selected="true"]')||main.querySelector('.detail-hero .primary')):null;
    focusRemote(fallback||selectable[0]);return;
  }
  if(isTV&&ui.page==='detail'&&!overlay.firstChild&&detailRemote(a,k))return;
  var aRect=a.getBoundingClientRect(), x=aRect.left+aRect.width/2,y=aRect.top+aRect.height/2, isX=k==='ArrowRight'||k==='ArrowLeft', sign=k==='ArrowRight'||k==='ArrowDown'?1:-1;
  var best=null,score=Infinity;selectable.forEach(function(n){if(n===a)return;var r=n.getBoundingClientRect(),dx=r.left+r.width/2-x,dy=r.top+r.height/2-y;
    if(isX){
      // An off-screen item in the current shelf is reachable, not a link hidden in a different shelf.
      if(Math.abs(dy)>Math.max(aRect.height,r.height)*.69)return;
    }else if(n.closest('.row')&&(r.right<0||r.left>innerWidth))return;
    var axial=(isX?dx:dy)*sign, perpendicular=Math.abs(isX?dy:dx);if(axial<5)return;
    var overlap=isX?Math.min(r.bottom,aRect.bottom)-Math.max(r.top,aRect.top):Math.min(r.right,aRect.right)-Math.max(r.left,aRect.left);
    var val=axial+perpendicular*(overlap>2?.40:3.4);if(val<score){score=val;best=n;}
  });
  if(best)focusRemote(best);
  else if(isTV&&ui.page==='detail'&&!overlay.firstChild&&!isX)window.scrollBy(0,sign*Math.max(90,innerHeight*.55));
}
function init(){mast.addEventListener('click',function(e){var b=e.target.closest('[data-go]');if(b)go(b.dataset.go);});document.addEventListener('keydown',keyDirections);window.addEventListener('resize',function(){if(activeLive)activeLive.rect();});window.addEventListener('scroll',function(){if(activeLive)activeLive.rect();},true);document.addEventListener('focusin',function(e){lastFocused=e.target;});syncNav();loadHome(false);}
window.CenaUI={
  resolve:function(id,ok,result){var p=pending.get(String(id));if(!p)return;pending.delete(String(id));clearTimeout(p.tm);if(ok)p.resolve(result);else p.reject(new Error(typeof result==='string'?result:result&&result.message||'Falha na solicitação.'));},
  back:back,
  endTrailer:stopTrailer,
  toggleTrailerFullscreen:toggleTrailerFullscreen,
  trailerBack:trailerBack,
  trailerDirection:function(){if(trailerSession&&!trailerSession.fullscreen)stopTrailer();},
  liveStatus:function(p){if(activeLive)activeLive.onStatus(p);},
  liveFullscreen:function(){if(activeLive)activeLive.expand();},
  liveFullscreenClosed:function(){if(activeLive)activeLive.closed();},
  liveResume:function(){if(activeLive)activeLive.restore();},
  settingsChanged:function(){ui.data=null;seasonMeta.clear();if(ui.page==='settings')renderSettings();else if(ui.page==='home')loadHome(true);else if(ui.page==='live')renderLive();},
  choosePlaybackSource:function(priorKey){
    var prior=lastSource;
    if(!prior||liveItem(prior.item)||String(priorKey)!==playbackKey(prior.item,prior.season,prior.episode))return;
    stopTrailer();clearTrailerTimer();showSources(prior.item,prior.season,prior.episode);
  },
  playbackResult:function(payload){try{payload=parse(payload);}catch(_){return;}if(!payload)return;if(payload.error){say('Não foi possível reproduzir esta fonte.');return;}var item=payload.item||(lastSource&&lastSource.item);if(!item)return;var pos=Number(payload.positionMs||payload.position||0), dur=Number(payload.durationMs||payload.duration||0), p=typeof payload.progress==='number'?payload.progress:dur?100*pos/dur:0;
    if(p>=0)ui.localProgress.set(key(item),p>0&&p<1?p*100:p);
    if(pos>0)positions.set(payload.key||playbackKey(item,lastSource&&lastSource.season,lastSource&&lastSource.episode),pos);
    if(!liveItem(item)&&pos>5000&&dur>0){
      var current=Object.assign(compact(item),{progress:Math.min(1,pos/dur),resumeSeason:lastSource&&lastSource.season,resumeEpisode:lastSource&&lastSource.episode&&episodeNum(lastSource.episode)});
      ui.localResume.set(key(item),pos<dur*.95?current:null);
    }
    if(payload.nextEpisode===true){launchNextSources(payload);return;}
    if(!overlay.firstChild&&ui.page==='home')homeRender();},
  focusLast:function(){if(lastFocused&&lastFocused.isConnected)lastFocused.focus();}
};
var positions=new Map();
init();
}());
