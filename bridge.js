/* Cena 1.5.4 web adapter. Credentials and activity are device-local; no server relay. */
(function () {
'use strict';
const boxes=[{id:'saimo',name:'Saimo'},{id:'fenix',name:'Fênix Flix'}];
const byId=Object.fromEntries(boxes.map(x=>[x.id,x]));
const img='https://image.tmdb.org/t/p/';
const api='https://api.themoviedb.org/3/';
const cinemeta='https://v3-cinemeta.strem.io/manifest.json';
const asset=name=>new URL(name,document.baseURI).href;
const demoMP4='https://media.w3.org/2010/05/sintel/trailer.mp4';
const demoHLS='https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const list=x=>Array.isArray(x)?x:[];
const str=(x,d='')=>typeof x==='string'?x.trim():d;
const fold=x=>str(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const num=(x,d=0)=>Number.isFinite(Number(x))?Number(x):d;
const limit=(x,a,b)=>Math.min(b,Math.max(a,num(x,a)));
const positive=x=>Number.isInteger(+x)&&+x>0;
const pageNumber=x=>Number.isSafeInteger(+x)&&+x>0&&+x<=Math.floor(Number.MAX_SAFE_INTEGER/100)?+x:1;
const stable=x=>[x.type,x.id].join(':');
const unique=(xs,key)=>Array.from(new Map(xs.filter(Boolean).map(x=>[key(x),x])).values());
const storeKey='cena-pwa-state-v1';
const fresh=()=>({active:'default',viewers:[{id:'default',name:'Principal',avatar:0}],users:{},config:{}});
let state;
try{state=JSON.parse(localStorage.getItem(storeKey))||fresh();}catch(_){state=fresh();}
if(!Array.isArray(state.viewers)||!state.users||!state.config)state=fresh();
// The credential-free catalog addresses from Angel's Órbita TV Pro setup.
const orbitaPublicSaimo=Object.freeze({
 live:'https://canais-saimo.pages.dev/', vod:'https://filmes-saimo.pages.dev/'
});
const legacyFenix='https://fenixflix.fenixhub.online/manifest.json';
const orbitaPublicFenix='https://fenixflix.fenixhub.online/qualities=4k,1080p,720p,sd%7Caudio=dublado,legendado%7Ccatalogs=populares_movie,populares_series,recentes_movie,recentes_series,sazonal_movie,episodios_novos%7Cfallback=1/manifest.json';
let defaultsChanged=false;
if(state.verifiedDefaultProfilesV1!==true){
 // Do not replace a custom provider, local import, profile, or watch history.
 if(!state.config.saimo&&!state.saimoRoots&&!state.localSaimo)state.saimoRoots={...orbitaPublicSaimo};
 if(!state.config.fenix)state.config.fenix=orbitaPublicFenix;
 state.verifiedDefaultProfilesV1=true;
 defaultsChanged=true;
}
// Only replace the old default, not a custom address or a removed profile.
if(state.configuredFenixCatalogV1!==true){
 if(state.config.fenix===legacyFenix)state.config.fenix=orbitaPublicFenix;
 state.configuredFenixCatalogV1=true;
 defaultsChanged=true;
}
if(defaultsChanged){try{save();}catch(_){}}
function save(){localStorage.setItem(storeKey,JSON.stringify(state));}
function user(){return state.users[state.active]||(state.users[state.active]={favorites:{},progress:{},positions:{},requests:[]});}
function webURL(raw,relative){
  if(typeof raw!=='string'||raw.length>5000||/[\s\\]/.test(raw))return '';
  try{const a=relative?new URL(raw,relative):new URL(raw);
    return a.protocol==='https:'&&!a.username&&!a.password ? a.href : '';
  }catch(_){return '';}
}
// Some Saimo VOD index entries are legacy HTTP aliases. Match the same
// origin/path over TLS; never send an HTTP media request or add special headers.
function saimoVodMediaURL(raw){
 if(typeof raw!=='string'||raw.includes('|'))return '';
 return webURL(raw.replace(/^http:\/\//i,'https://'));
}
function assetURL(raw,base){return webURL(raw,base)||(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(str(raw))&&str(raw).startsWith(location.origin+'/')?raw:'');}
const iconA=asset('demo-dragon.svg'), iconB=asset('demo-blender.svg');
const demos=[
 {id:'demo-sintel',type:'movie',source:'demo',title:'Sintel · Trailer',year:'2010',poster:iconA,backdrop:iconA,genres:['Animação','Fantasia'],synopsis:'Uma jovem aventureira atravessa terras geladas à procura de seu amigo dragão. Amostra em vídeo do curta aberto da Blender Foundation (CC BY 3.0).',trailerYouTubeId:'eRsGyueVLvQ'},
 {id:'demo-blender',type:'series',source:'demo',title:'Curtas abertos · Blender',poster:iconB,backdrop:iconB,genres:['Animação'],year:'2010',synopsis:'Coleção demonstrativa com vídeos abertos da Blender Foundation. Os episódios abaixo servem para testar o catálogo, a reprodução e o botão de próximo episódio.',seasons:[{number:1,season:1,episodes:[
  {id:'demo-sintel-clip',number:1,episode:1,title:'Sintel · Prévia',thumbnail:iconA,synopsis:'Trailer do curta Sintel, CC BY 3.0.'},
  {id:'demo-bunny-clip',number:2,episode:2,title:'Big Buck Bunny',thumbnail:iconB,synopsis:'Curta de animação da Blender Foundation, CC BY 3.0.'}
 ]}],seasonCount:1,trailerYouTubeId:'eRsGyueVLvQ'}
];
const demoChannel={id:'demo-hls',type:'live',source:'demo',title:'Demonstração HLS',logo:iconB,group:'Amostras de reprodução'};
const found=new Map(), aliases=new Map(), network=new Map(), staticCache=new WeakMap(), livePaging=new Map(), liveViews=new Map();
function remember(item){
  if(found.size>=45000&&!found.has(item.source+'|'+stable(item)))found.delete(found.keys().next().value);
  found.set(item.source+'|'+stable(item),item);
  for(const k of identities(item)){
   if(aliases.size>=90000&&!aliases.has(k))aliases.delete(aliases.keys().next().value);
   const m=aliases.get(k)||new Map();m.set(item.source,item);aliases.set(k,m);
  }
  return item;
}
function imdbOf(x){const v=str(x?.imdbId||x?.ids?.imdb||x?.id);return /^tt\d{1,24}$/.test(v)?v:'';}
function tmdbOf(x){const v=str(String(x?.tmdbId||x?.ids?.tmdb||''));return /^\d{1,15}$/.test(v)?v:'';}
function identities(x){
 const imdb=imdbOf(x), tmdb=tmdbOf(x);
 return [imdb&&x.type+':'+imdb,tmdb&&x.type+':tmdb:'+tmdb].filter(Boolean);
}
function identity(x){return identities(x)[0]||'';}
function matchTitle(a,b){
 if(a.type!==b.type)return false;
 const i=imdbOf(a), j=imdbOf(b), m=tmdbOf(a), n=tmdbOf(b);
 if(i&&j&&i!==j||m&&n&&m!==n)return false;
 if(i&&i===j||m&&m===n)return true;
 const y=str(a.year), z=str(b.year);
 return /^\d{4}$/.test(y)&&y===z&&[a.title,a.originalTitle].some(s=>str(s)&&[b.title,b.originalTitle].some(t=>fold(s)===fold(t)));
}
function oneMatch(rows,want){
 const same=unique(rows.filter(x=>matchTitle(x,want)),x=>x.source+'|'+stable(x));
 const ids=identities(want), matched=ids.length?same.filter(x=>identities(x).some(k=>ids.includes(k))):[];
 return matched.length===1?matched[0]:matched.length?null:same.length===1?same[0]:null;
}
function localFor(x){return found.get(x.source+'|'+stable(x))||demos.find(z=>z.id===x.id)||(x.id===demoChannel.id?demoChannel:x);}
function epoch(v){if(v==null||v==='')return 0;const n=Number(v);if(!Number.isFinite(n)){const p=Date.parse(v);return Number.isFinite(p)?p:0;}return n<1e11?n*1000:n;}
async function json(url,opts={},ttl=45000,refresh=false){
  const key=[url,JSON.stringify(opts.headers||{})].join('|');const old=network.get(key);
  if(!refresh&&old&&Date.now()<old.expires)return old.job;
  if(network.size>=600)network.delete(network.keys().next().value);
  const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),8500);
  const job=fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',...opts,signal:ctl.signal}).then(async r=>{
    if(!r.ok)throw Error('HTTP '+r.status);
    const body=await r.text();
    if(body.length>45000000)throw Error('Arquivo acima do limite da versão web.');
    return JSON.parse(body);
  }).catch(e=>{if(network.get(key)?.job===job)network.delete(key);throw e;}).finally(()=>clearTimeout(timer));
  network.set(key,{job,expires:Date.now()+ttl});return job;
}
function explain(e){return /^HTTP \d{3}$/.test(e?.message)?e.message:e?.message?.startsWith('Arquivo acima')?e.message:'Sem acesso pelo navegador. Confira o endereço e se o provedor permite CORS.';}
/* Direct access to a publisher's explicitly configured Saimo directories. The browser enforces CORS. */
function saimoId(kind,key){
 let a=2166136261,b=0x811c9dc5;
 for(let i=0;i<key.length;i++){const c=key.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,1597334677);}
 return 'local-saimo-'+kind+'-'+(a>>>0).toString(36)+(b>>>0).toString(36);
}
function saimoRoot(value){
 const u=webURL(str(value));
 if(!u)return '';
 const p=new URL(u);
 if(p.search||p.hash||!p.pathname.endsWith('/'))return '';
 return p.href;
}
function saimoLines(t){return String(t||'').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);}
function saimoKey(kind,title,year){
 const y=str(year)||str(title).match(/\((\d{4})\)\s*$/)?.[1]||'';
 return kind+':'+fold(str(title).replace(/\s+\(\d{4}\)\s*$/,''))+':'+y;
}
function saimoLetter(title){return fold(title).slice(0,1).toUpperCase().match(/^[A-Z]$/)?.[0]||'#';}
function saimoPath(kind,letter,chunk){
 if(!/^[A-Z#]$/.test(letter))throw Error('Índice Saimo incompatível.');
 const file=(kind==='movie'?'filmes-':'series-')+letter;
 if(chunk!=null&&!/^\d{1,4}$/.test(String(chunk)))throw Error('Índice Saimo incompatível.');
 return file+(chunk==null?'':'-'+chunk)+'.txt';
}
function saimoText(root,name,refresh=false){
 const allowed=/^(?:catalogo|canais|guia|indice|busca|destaques|fichas)\.txt$|^epg(?:-leve)?\.json$|^(?:filmes|series)-[A-Z#](?:-\d{1,4})?\.txt$/;
 if(!saimoRoot(root)||!allowed.test(name))return Promise.reject(Error('Endereço Saimo inválido.'));
 const uri=new URL(encodeURIComponent(name),root).href, key='saimo-txt:'+uri, old=network.get(key);
 if(!refresh&&old&&Date.now()<old.expires)return old.job;
 if(network.size>=600)network.delete(network.keys().next().value);
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8500);
 const job=fetch(uri,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctrl.signal}).then(async r=>{
  if(!r.ok)throw Error('HTTP '+r.status);
  const length=Number(r.headers?.get('content-length'))||0;
  if(length>16000000)throw Error('Arquivo acima do limite da versão web.');
  const content=await r.text();
  if(content.length>16000000)throw Error('Arquivo acima do limite da versão web.');
  if(/^\s*(?:<!DOCTYPE html|<html)/i.test(content))throw Error('A resposta não é uma lista Saimo.');
  return content;
 }).catch(e=>{if(network.get(key)?.job===job){if(e.message==='HTTP 404')network.get(key).expires=Date.now()+45000;else network.delete(key);}throw e;}).finally(()=>clearTimeout(timer));
 network.set(key,{job,expires:Date.now()+120000});return job;
}
const saimoOptional=(root,name,refresh)=>saimoText(root,name,refresh).catch(()=>null);
function parseSaimoIndex(txt){
 const rows=saimoLines(txt).flatMap(line=>{
  const [letter,m,s]=line.split('\t');
  return /^[A-Z#]$/.test(letter)&&/^\d+$/.test(m||'')&&/^\d+$/.test(s||'')?[{letter,m:+m,s:+s}]:[];
 });
 if(!rows.some(r=>r.m||r.s))throw Error('O indice.txt não informa filmes ou séries.');
 return unique(rows,x=>x.letter);
}
async function validateSaimoRoots(roots){
 if(!roots?.live&&!roots?.vod)throw Error('Informe ao menos uma pasta HTTPS do formato Saimo.');
 if(roots.live&&!saimoRoot(roots.live)||roots.vod&&!saimoRoot(roots.vod))throw Error('Informe pastas HTTPS terminadas em /, sem parâmetros.');
 const all=await Promise.all([
  roots.live?saimoText(roots.live,'catalogo.txt',true).then(text=>parseSaimoFiles([{name:'catalogo.txt',text}]).counts.channels):0,
  roots.vod?saimoText(roots.vod,'indice.txt',true).then(parseSaimoIndex):[]
 ]);
 return {channels:all[0],letters:all[1].length,advertised:all[1].reduce((a,r)=>a+r.m+r.s,0)};
}
async function saimoLive(cfg,withGuide=false,refresh=false){
 const root=cfg.direct.live;if(!root)return {channels:[],epg:{}};
 const catalog=await saimoText(root,'catalogo.txt',refresh);
 const extra=await saimoOptional(root,'canais.txt',refresh);
 const files=[{name:'catalogo.txt',text:catalog}];
 if(extra)files.push({name:'canais.txt',text:extra});
 if(withGuide){
  const [guide,epg]=await Promise.all([saimoOptional(root,'guia.txt'),saimoOptional(root,'epg.json').then(x=>x||saimoOptional(root,'epg-leve.json'))]);
  if(epg)files.push({name:'epg.json',text:epg});if(guide)files.push({name:'guia.txt',text:guide});
 }
 return parseSaimoFiles(files).data;
}
function saimoTitle(kind,full,year,letter,chunk){
 const title=str(full).replace(/\s+\(\d{4}\)\s*$/,'');
 const y=/^\d{4}$/.test(str(year))?str(year):str(full).match(/\((\d{4})\)\s*$/)?.[1]||'';
 return title?{id:saimoId(kind,saimoKey(kind,full,y)),type:kind,title,year:y,_letter:letter,_full:full,_chunk:chunk}:null;
}
function saimoMeta(t,kind,letter){
 return saimoLines(t).flatMap(raw=>{
  if(raw.startsWith('#'))return [];
  const [title,a,b,d]=raw.split('\t');
  if(!a&&kind==='movie'||kind==='series'&&(!/^\d{1,4}$/.test(b||'')||d===undefined))return [];
  const y=saimoTitle(kind,title,kind==='series'?a:'',letter,kind==='series'?b:undefined);
  return y?[y]:[];
 });
}
function saimoCovers(t){
 let base='';const map=new Map();
 for(const row of saimoLines(t)){
  if(/^capa:/i.test(row)){base=webURL(str(row.slice(5)));continue;}
  const [v,full,tmdbId,path,gen]=row.split('\t');
  if(!/^[fs]$/.test(v)||!full)continue;
  const poster=webURL(path)||(base&&path?.startsWith('/')?webURL(base.replace(/\/$/,'')+path):'');
  map.set(v+'|'+fold(full),{poster,tmdbId:/^\d+$/.test(tmdbId||'')?tmdbId:'',genres:str(gen).split(',').map(x=>x.trim()).filter(Boolean)});
 }
 return map;
}
function saimoRow(x,cover,root){
 const v=x.type==='movie'?'f':'s', c=cover.get(v+'|'+fold(x._full))||cover.get(v+'|'+fold(x.title))||{};
 return normalize({...x,...c,poster:c.poster||x.poster},'saimo',x.type,root);
}
const saimoIndexes=new Map();
function saimoSnapshot(root,refresh=false){
 const old=saimoIndexes.get(root);
 if(!refresh&&old&&old.expires>Date.now())return old.get;
 if(saimoIndexes.size>=4&&!old)saimoIndexes.delete(saimoIndexes.keys().next().value);
 const get=(async()=>{
  const [index,cover,busca]=await Promise.all([
   saimoText(root,'indice.txt',refresh).then(parseSaimoIndex),
   saimoOptional(root,'fichas.txt',refresh).then(saimoCovers),
   saimoOptional(root,'busca.txt',refresh)
  ]);
  const known=new Set(index.map(x=>x.letter)), raw=new Map(), byPartition=new Map(), errors=[];
  function add(x){
   if(!x||raw.has(stable(x)))return;
   raw.set(stable(x),x);
   const key=x.type+':'+x._letter;
   byPartition.set(key,(byPartition.get(key)||0)+1);
  }
  for(const row of saimoLines(busca)){
   const [full,v,letter,y]=row.split('\t');
   if(/^[fs]$/.test(v)&&known.has(letter))add(saimoTitle(v==='f'?'movie':'series',full,y,letter));
  }
  const partitions=index.flatMap(r=>[['movie',r.m],['series',r.s]].filter(([,n])=>n>0).map(([kind,total])=>({kind,total,letter:r.letter})));
  // busca.txt is optional and sometimes partial. Use exactly the documented letter partitions
  // advertised by indice.txt to fill the missing rows, without touching media or episode files.
  const gaps=partitions.filter(x=>(byPartition.get(x.kind+':'+x.letter)||0)<x.total);
  for(let i=0;i<gaps.length;i+=6){
   const out=await Promise.allSettled(gaps.slice(i,i+6).map(x=>saimoText(root,saimoPath(x.kind,x.letter),refresh).then(t=>saimoMeta(t,x.kind,x.letter))));
   for(const result of out){
    if(result.status==='rejected')errors.push(providerIssue(result.reason));
    else result.value.forEach(add);
   }
  }
  const incomplete=partitions.some(x=>(byPartition.get(x.kind+':'+x.letter)||0)<x.total);
  if(incomplete)errors.push('A fonte não devolveu todos os títulos anunciados pelo índice.');
  const rows=Array.from(raw.values(),x=>saimoRow(x,cover,root)).filter(Boolean);
  return {rows,advertised:{movie:index.reduce((n,r)=>n+r.m,0),series:index.reduce((n,r)=>n+r.s,0)},errors:[...new Set(errors)],filters:new Map()};
 })().catch(e=>{if(saimoIndexes.get(root)?.get===get)saimoIndexes.delete(root);throw e;});
 saimoIndexes.set(root,{expires:Date.now()+180000,get});return get;
}
async function saimoBrowse(cfg,arg,phase,page){
 const root=cfg.direct.vod, empty={sections:[],errors:[],offsets:{},shelves:[],total:0};
 if(!root)return empty;
 const refresh=!!arg.refresh;
 const fn=x=>x&&matches(x,arg);
 if(phase!=='home'){
  const snap=await saimoSnapshot(root,refresh);
  const needle=fold(arg.query),genre=fold(arg.genre), key=[arg.type||'',needle,genre].join('|');
  let rows=snap.filters.get(key);
  if(!rows){
   rows=snap.rows.filter(x=>(!arg.type||arg.type===x.type)&&(!needle||fold(x.title).includes(needle)||fold(x.originalTitle).includes(needle))&&
     (!genre||!x.genres.length||x.genres.some(g=>fold(g)===genre)));
   if(snap.filters.size>=16)snap.filters.delete(snap.filters.keys().next().value);
   snap.filters.set(key,rows);
  }
  const advertised=arg.type?snap.advertised[arg.type]:snap.advertised.movie+snap.advertised.series;
  const at=(page-1)*60, more=rows.length>at+60;
  return {...empty,total:rows.length,advertised,complete:!snap.errors.length,errors:snap.errors,
   offsets:more?{'saimo:txt':{skip:at+60}}:{},sections:[{key:'saimo:txt',title:'Saimo',items:rows.slice(at,at+60).map(remember)}]};
 }
 const index=await saimoText(root,'indice.txt',refresh).then(parseSaimoIndex);
 const cover=await saimoOptional(root,'fichas.txt',refresh).then(saimoCovers);
 const kinds=['movie','series'].filter(k=>!arg.type||k===arg.type);
 const targets=index.flatMap(row=>kinds.filter(k=>k==='movie'?row.m>0:row.s>0).map(kind=>({kind,letter:row.letter})));
 const knownLetters=new Set(index.map(x=>x.letter));
 if(phase==='home'){
   let artBase='',featuredTitle='Destaques · Saimo';
   const rows=saimoLines(await saimoOptional(root,'destaques.txt',refresh)).flatMap(row=>{
    if(/^capa:/i.test(row)){artBase=webURL(str(row.slice(5)));return [];}
    if(/^fila\t/i.test(row)){if(featuredTitle==='Destaques · Saimo')featuredTitle=str(row.split('\t')[1])||featuredTitle;return [];}
    const [v,full,letter,year,path]=row.split('\t');
    if(!/^[fs]$/.test(v)||!knownLetters.has(letter))return [];
    const base=saimoTitle(v==='f'?'movie':'series',full,year,letter);
    if(!base)return [];
    base.poster=webURL(path)||(artBase&&path?.startsWith('/')?webURL(artBase.replace(/\/$/,'')+path):'');
    return [saimoRow(base,cover,root)];
   });
   if(rows.length)return {...empty,sections:[{key:'saimo:txt:featured',title:featuredTitle,items:rows.filter(fn).slice(0,20).map(remember)}]};
   const firsts=kinds.map(k=>targets.find(x=>x.kind===k)).filter(Boolean);
   const out=await Promise.allSettled(firsts.map(x=>saimoText(root,saimoPath(x.kind,x.letter),refresh).then(t=>saimoMeta(t,x.kind,x.letter).slice(0,12).map(r=>saimoRow(r,cover,root)))));
   return {...empty,sections:out.flatMap((r,i)=>r.status==='fulfilled'&&r.value.length?[{key:'saimo:txt:'+firsts[i].kind,title:firsts[i].kind==='movie'?'Filmes · Saimo':'Séries · Saimo',items:r.value.filter(fn).map(remember)}]:[]),errors:out.flatMap(r=>r.status==='rejected'?[providerIssue(r.reason)]:[])};
 }

}
async function saimoLoadDetails(cfg,item){
 const root=cfg.direct.vod;
 if(!root||item.source!=='saimo'||!/^local-saimo-(?:movie|series)-/.test(item.id||''))return item;
 if(item._raw?.streams?.length||item.seasons?.some(x=>x.episodes?.length))return item;
 const letter=item._raw?._letter||saimoLetter(item.title);
 const file=saimoPath(item.type,letter);
 const [txt,ind]=await Promise.all([saimoText(root,file),saimoText(root,'indice.txt')]);
 const matched=saimoMeta(txt,item.type,letter).find(x=>x.id===item.id);
 if(!matched)return item;
 let files=[{name:'indice.txt',text:ind}];
 if(item.type==='movie'){
   const row=saimoLines(txt).filter(r=>{const [t]=r.split('\t');return t===matched._full;}).join('\n');
   files.push({name:file,text:row});
 }else{
   const episodeFile=saimoPath('series',letter,matched._chunk), episodeText=await saimoText(root,episodeFile);
   const rows=[];let inBlock=false;
   for(const line of saimoLines(episodeText)){
    if(line.startsWith('@')){const [full,year]=line.slice(1).split('\t');inBlock=saimoKey('series',full,year)===saimoKey('series',matched._full,matched.year);}
    if(inBlock)rows.push(line);
   }
   if(!rows.length)return item;
   files.push({name:file,text:[matched._full,matched.year,matched._chunk,'1'].join('\t')},{name:episodeFile,text:rows.join('\n')});
 }
 let out;
 try{out=parseSaimoFiles(files,{includeUnplayable:true,upgradeVodHTTPS:true}).data.items.find(x=>x.id===item.id);}catch(_){return item;}
 if(!out)return item;
 return remember(normalize({...out,poster:item.poster,synopsis:item.synopsis,genres:item.genres,tmdbId:item.tmdbId,imdbId:item.imdbId,_letter:letter},'saimo',item.type,root));
}
/* Local, documented Saimo files; never upload playlist text or resolve restricted metadata. */
function parseSaimoFiles(files,options={}){
 const clean=s=>String(s||'').replace(/^\uFEFF/,'');
 const lines=t=>clean(t).split(/\r?\n/);
 const filesByName=new Map(files.map(f=>[f.name.toLowerCase(),clean(f.text)]));
 const id=saimoId;
 const years=t=>str(t).match(/\((\d{4})\)\s*$/)?.[1]||'';
 const radioGroup=t=>/^(?:radio(?:s| fm| am)?|audio|audio only|musica e radios)$/i.test(fold(t));
 const titleFold=t=>fold(str(t)).replace(/\s+(?:f?hd|4k|sd)\s*$/i,'').trim();
 const channels=new Map(), all=new Map(), bases=new Map(), hints=new Map(), epg={};
 let skipped=0;
 const rejected=[];
 function drop(reason,row){skipped++;if(options.includeUnplayable)rejected.push(sourceUnavailable(row,reason));return null;}
 function clip(row,vod=false){
   if(!row)return null;
   const url=vod&&options.upgradeVodHTTPS?saimoVodMediaURL(str(row.url)):webURL(str(row.url));
   const reason=row.blocked?'restricted':streamReason(row,url);
   if(reason)return drop(reason,row);
   return {url,quality:str(row.quality),audio:str(row.audio),label:str(row.label)};
 }
 function changes(before){return rejected.slice(before);}
 function append(target,variants){const known=new Set(target.map(streamKey));variants.forEach(x=>{if(x&&!known.has(streamKey(x))){target.push(x);known.add(streamKey(x));}});}
 function channel(raw){
  const name=str(raw.title).slice(0,160);if(!name||!raw.streams.length)return;
  const key=titleFold(name), item=channels.get(key)||{id:id('live',key),type:'live',title:name,group:str(raw.group)||'Outros canais',audioOnly:raw.audioOnly===true||radioGroup(raw.group),logo:webURL(str(raw.logo)),epgId:str(raw.epgId),streams:[]};
  if(raw.audioOnly===true)item.audioOnly=true;
  if(!item.logo)item.logo=webURL(str(raw.logo));
  if(!item.epgId)item.epgId=str(raw.epgId);
  append(item.streams,raw.streams);channels.set(key,item);
 }
 function parseCatalog(txt){
  let c=null,s=null;
  function put(){if(c){const x=clip(s);if(x)c.streams.push(x);channel(c);}s=null;}
  for(const line of lines(txt)){
    const m=line.match(/^\s*([\p{L}-]+)\s*:\s*(.+)$/u);if(!m)continue;
    const k=fold(m[1]),v=m[2].trim();
    if(k==='canal'){put();c={title:v,streams:[]};}
    else if(c){
     if(k==='fonte'){if(s){const x=clip(s);if(x)c.streams.push(x);}s={url:v};}
     else if(k==='logo')c.logo=v;
     else if(k==='categoria')c.group=v;
     else if(s&&k==='nome')s.label=v;
     else if(s&&k==='qualidade')s.quality=v;
     else if(s&&['referer','agente','chave','licenca','drm'].includes(k))s.blocked=true;
    }
  }
  put();
 }
 function parseM3U(txt){
  let row=null;
  for(const raw of lines(txt)){
    const line=raw.trim();if(!line)continue;
    if(/^#EXTINF\s*:/i.test(line)){
      let csv=-1,quoted=false;
      for(let i=0;i<line.length;i++){if(line[i]==='"')quoted=!quoted;else if(line[i]===','&&!quoted){csv=i;break;}}
      if(csv<0) {row=null;continue;}
      const attrs=Object.fromEntries([...line.slice(0,csv).matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map(m=>[m[1].toLowerCase(),m[2]]));
      row={title:line.slice(csv+1).trim()||attrs['tvg-name'],group:attrs['group-title'],logo:attrs['tvg-logo'],epgId:attrs['tvg-id'],audioOnly:/^(?:1|true|yes|sim)$/i.test(attrs.radio||attrs['tvg-radio']||''),blocked:Object.keys(attrs).some(k=>/license|drm|http-(referer|user-agent)/i.test(k))};
    }else if(row&&/^#EXTGRP:/i.test(line))row.group=line.split(':').slice(1).join(':').trim();
    else if(row&&/^#(?:EXTVLCOPT|KODIPROP|EXTHTTP):/i.test(line))row.blocked=true;
    else if(row&&line[0]!=='#'){
      const x=clip({url:line,blocked:row.blocked});if(x)channel({...row,streams:[x]});row=null;
    }
  }
 }
 function variants(txt,mode){
  const audio=/^dub$/i.test(mode)?'Dublado':/^leg$/i.test(mode)?'Legendado':'';
  return String(txt||'').split(',').flatMap(piece=>{
    const f=piece.trim(), rel=f.match(/^(\d{1,4}):([a-z0-9_.\/-]+)(\?[^\s#|]*)?$/i);
    let raw=f;
    if(rel){
      const base=bases.get(rel[1]), file=rel[2];
      if(!base||file.startsWith('/')||file.split('/').some(x=>x==='..'||x==='.'||x==='')){drop('address',{audio});return [];}
      raw=new URL((/\.[a-z0-9]{2,5}$/i.test(file.split('/').at(-1))?file:file+'.mp4')+(rel[3]||''),base).href;
    }
    const x=clip({url:raw,audio},true);return x?[x]:[];
  });
 }
 function entry(kind,t,y){
   const title=str(t).slice(0,200), year=/^\d{4}$/.test(str(y))?str(y):years(title);
   if(!title)return null;
   const name=title.replace(/\s+\(\d{4}\)\s*$/,'').trim(),key=kind+':'+fold(name)+':'+year;
   if(!all.has(key))all.set(key,{id:id(kind,key),title:name,year,type:kind,streams:[],seasons:[],_ep:new Map()});
   const item=all.get(key);
   hints.set(kind+':'+fold(title),item);
   if(!hints.has(kind+':'+fold(name)))hints.set(kind+':'+fold(name),item);
   return item;
 }
 const byType=k=>k==='f'?'movie':/^[sad]$/.test(k)?'series':'';
 for(const line of lines(filesByName.get('indice.txt'))){
   const m=line.match(/^base:\s*(\d{1,4})\s+(https?:\/\/[^\s?#|]+)\s*$/i);
   if(!m)continue;
   const url=options.upgradeVodHTTPS?saimoVodMediaURL(m[2]):webURL(m[2]);
   if(url)bases.set(m[1],url.replace(/\/?$/,'/'));
 }
 const catalogue=filesByName.get('catalogo.txt');if(catalogue)parseCatalog(catalogue);
 for(const [name,txt] of filesByName){
   if(/\.m3u8?$/.test(name)||name==='canais.txt'&&/^\s*#EXTM3U/i.test(txt))parseM3U(txt);
   if(/^filmes-[a-z#]\.txt$/.test(name))for(const line of lines(txt)){
     if(!line||line.startsWith('#'))continue;
     const [title,...fields]=line.split('\t'), streams=[], before=rejected.length;
     for(const field of fields){const eq=field.indexOf('=');if(eq>0)append(streams,variants(field.slice(eq+1),field.slice(0,eq)));}
     const dropped=changes(before);
     if(streams.length||options.includeUnplayable&&dropped.length){
      const x=entry('movie',title);if(x){append(x.streams,streams);x._rejected=list(x._rejected).concat(dropped);}
     }
   }
   if(/^series-[a-z#]\.txt$/.test(name))for(const line of lines(txt)){
     if(!line||line.startsWith('#'))continue;const [title,year]=line.split('\t');if(line.includes('\t'))entry('series',title,year);
   }
 }
 for(const [name,txt] of filesByName){
  if(!/^series-[a-z#]-\d+\.txt$/.test(name)&&!/^links-(animes|doramas)\.txt$/.test(name))continue;
  let current=null;
  for(const line of lines(txt)){
   if(line.startsWith('@')){
    const [title,year,tmdbId]=line.slice(1).split('\t');current=entry('series',title,year);
    if(current&&/^\d+$/.test(tmdbId||''))current.tmdbId=tmdbId;
    if(current&&name.startsWith('links-'))current.genres=[name.includes('anime')?'Anime':'Dorama'];
   }else if(current&&/^\d+\t\d+\t/.test(line)){
    const [s,e,version,links]=line.split('\t'), season=Number(s), episode=Number(e);
    if(season>100||episode<1||episode>5000)continue;
    const before=rejected.length, streams=variants(links,version), dropped=changes(before);
    if(!streams.length&&!(options.includeUnplayable&&dropped.length))continue;
    const key=season+':'+episode,ep=current._ep.get(key)||{id:current.id+':'+key,season,number:episode,title:'Episódio '+e,streams:[]};
    append(ep.streams,streams);ep._rejected=list(ep._rejected).concat(dropped);current._ep.set(key,ep);
   }
  }
 }
 let artBase='';
 for(const line of lines(filesByName.get('fichas.txt'))){
  if(/^capa:/i.test(line)){artBase=webURL(str(line.slice(5)));continue;}
  if(!line||line.startsWith('#'))continue;
  const [t,title,tmdbId,poster,genres]=line.split('\t'), kind=byType(t), x=hints.get(kind+':'+fold(title));
  if(!x)continue;
  if(/^\d+$/.test(tmdbId||''))x.tmdbId=tmdbId;
  const image=webURL(poster)||(artBase&&poster?.startsWith('/')?webURL(artBase.replace(/\/$/,'')+poster):'');
  if(image)x.poster=image;
  if(genres)x.genres=[...new Set(list(x.genres).concat(genres.split(',').map(s=>str(s)).filter(Boolean)))];
 }
 const guide=filesByName.get('epg.json')||filesByName.get('epg-leve.json');
 if(guide){
  let g;try{g=JSON.parse(guide).g;}catch(_){throw Error('Guia EPG inválido. Selecione um epg.json do formato Saimo.');}
  if(!g||typeof g!=='object'||Array.isArray(g))throw Error('Guia EPG inválido. Selecione um epg.json do formato Saimo.');
  const map=new Map();for(const line of lines(filesByName.get('guia.txt'))){const [_,name,code]=line.split('\t');if(name&&code)map.set(titleFold(name),str(code));}
  for(const [key,channel] of channels){
   const code=map.get(key)||channel.epgId||key.replace(/\s+/g,'-');
   const raw=Object.hasOwn(g,code)?g[code]:[];
   epg[channel.id]=list(raw).slice(0,400).map(r=>Array.isArray(r)?{start:r[0],end:r[1],title:r[2],synopsis:r[3]}:r);
  }
 }
 const items=Array.from(all.values()).flatMap(({_ep,...item})=>{
  if(item.type==='movie')return item.streams.length||options.includeUnplayable&&list(item._rejected).length?[item]:[];
  const sm=new Map();for(const ep of _ep.values()){if(!sm.has(ep.season))sm.set(ep.season,[]);sm.get(ep.season).push(ep);}
  item.seasons=Array.from(sm,([number,episodes])=>({number,episodes:episodes.sort((a,b)=>a.number-b.number)})).sort((a,b)=>a.number-b.number);
  return item.seasons.length?[item]:[];
 });
 if(channels.size>100000||items.length>100000)throw Error('Limite de 100 mil canais ou títulos. Nenhum item foi importado.');
 if(!channels.size&&!items.length)throw Error('Nenhuma fonte HTTPS compatível. Selecione catalogo.txt, M3U ou os arquivos de filmes e séries completos.');
 return {data:{items,channels:[...channels.values()],epg},counts:{channels:channels.size,movies:items.filter(x=>x.type==='movie').length,series:items.filter(x=>x.type==='series').length,skipped}};
}
let idb, importedData;
function localRecord(mode,value){
 if(!window.indexedDB)return Promise.reject(Error('Este navegador não permite armazenar a lista local.'));
 if(!idb)idb=new Promise((resolve,reject)=>{
  const req=window.indexedDB.open('cena-web-dados-locais',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('listas');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=req.onblocked=()=>{idb=null;reject(Error('Não foi possível abrir o armazenamento local.'));};
 });
 return idb.then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('listas',mode==='get'?'readonly':'readwrite'), os=tx.objectStore('listas');
  const req=mode==='get'?os.get('saimo'):mode==='put'?os.put(value,'saimo'):os.delete('saimo');
  tx.oncomplete=()=>resolve(req.result);
  tx.onerror=tx.onabort=()=>reject(Error('Não foi possível guardar a lista neste navegador.'));
 }));
}
function providerConfigured(id){return !!state.config[id]||id==='saimo'&&(!!state.localSaimo||!!state.saimoRoots);}
function providerIssue(e){
 if(e?.name==='SyntaxError')return 'A resposta não é um catálogo JSON. Verifique o endereço do manifesto.';
 if(/^Exportação|^Use um manifesto|^Não foi possível abrir o armazenamento|^O navegador não permitiu|^A lista local|^A resposta não é uma lista Saimo|^Informe (?:pastas|ao menos)|^O indice|^Nenhuma fonte|^Índice/.test(e?.message||''))return e.message;
 return explain(e);
}
async function remoteSetup(id,uri,refresh){
  if(!uri)return null;
  const data=await json(uri,{},120000,refresh);
  if(!data||typeof data!=='object')throw Error('Use um manifesto Stremio ou um catálogo JSON autorizado.');
  if(data.format==='saimo-authorized-v1'||data.legacyFull)throw Error('Exportação TXT remota não suportada. Importe os arquivos da sua lista autorizada.');
  if(!Array.isArray(data)&&!['catalogs','items','sections','channels','streams','episodes','epg','resources'].some(k=>Object.hasOwn(data,k)))throw Error('Use um manifesto Stremio ou um catálogo JSON autorizado.');
  return {uri,data,id};
}
async function setup(id,refresh){
  if(id==='saimo'&&state.localSaimo){
   if(!importedData)importedData=await localRecord('get');
   if(!importedData)throw Error('A lista local não foi encontrada. Importe novamente nos ajustes.');
   return {uri:document.baseURI,data:importedData,id};
  }
  if(id==='saimo'&&state.saimoRoots)return {uri:state.saimoRoots.vod||state.saimoRoots.live,data:{},id,direct:state.saimoRoots};
  return remoteSetup(id,webURL(state.config[id]),refresh);
}
async function providers(arg,job){
 return Promise.all(boxes.filter(p=>providerConfigured(p.id)&&(!arg.source||arg.source===p.id)).map(async p=>{
   try {const cfg=await setup(p.id,!!arg.refresh);return {provider:p.id,...await job(cfg)};}
   catch(e){return {provider:p.id,error:providerIssue(e)};}
 }));
}
function normalizeEpisode(raw,season,base){
  if(!raw||typeof raw!=='object')return null;
  const n=Number(raw.episode??raw.number??raw.episode_number); if(!positive(n))return null;
  const title=str(raw.title)||str(raw.name)||'Episódio '+n;
  return {id:str(raw.id),number:n,episode:n,season,title,synopsis:str(raw.synopsis||raw.overview||raw.description).slice(0,6000),
   thumbnail:webURL(raw.thumbnail||raw.still||raw.image||raw.thumbnailUrl,base), duration:num(raw.duration??raw.runtime,0),
   _raw:raw};
}
function normalize(raw,src,defaultType,base){
 if(!raw||typeof raw!=='object')return null;
 const typ=str(raw.type,defaultType||'movie').toLowerCase();
 const type=/^(live|channel|tv|radio)$/.test(typ)?'live':/^(series|show|tvshow)$/.test(typ)?'series':typ==='movie'?'movie':'';
 const id=str(String(raw.id??raw.channelId??raw.imdbId??'')), title=str(raw.title)||str(raw.name);
 if(!type||!id||!title||id.length>160||title.length>250)return null;
 const imdbId=str(raw.imdbId||raw.imdb_id||raw.ids?.imdb||(/^tt\d+$/.test(id)?id:'')), tmdbId=str(String(raw.tmdbId??raw.tmdb_id??raw.ids?.tmdb??''));
 const seasonMap=new Map();
 function add(season,e){if(!Number.isInteger(season)||season<0||season>100)return;
   if(!seasonMap.has(season))seasonMap.set(season,[]);
   const ep=normalizeEpisode(e,season,base);if(ep)seasonMap.get(season).push(ep);}
 list(raw.seasons).forEach(s=>{if(!s||typeof s!=='object')return;const n=Number(s.number??s.season??s.season_number);if(Number.isInteger(n)&&n>=0&&n<=100&&!seasonMap.has(n))seasonMap.set(n,[]);list(s.episodes).concat(list(s.videos)).forEach(e=>add(n,e));});
 list(raw.videos).concat(list(raw.episodes)).forEach(e=>{if(e)add(Number(e.season??e.season_number),e);});
 const genres=unique((Array.isArray(raw.genres)?raw.genres:typeof raw.genre==='string'?raw.genre.split(','):[]).map(g=>typeof g==='string'?g.trim():str(g?.name)).filter(Boolean),fold);
 const trailers=list(raw.trailerYouTubeIds).concat([raw.trailerYouTubeId],list(raw.trailers).map(t=>t?.source||t?.ytId),list(raw.trailerStreams).map(t=>t?.ytId)).filter(x=>typeof x==='string'&&/^[A-Za-z0-9_-]{11}$/.test(x));
 const cast=list(raw.cast||raw.actors).map(p=>typeof p==='string'?{name:p}:p&&{name:str(p.name),role:str(p.role||p.character),photo:webURL(p.photo||p.headshot||p.image,base)}).filter(p=>p?.name).slice(0,24);
 const seasons=Array.from(seasonMap,([number,episodes])=>({number,season:number,episodes:unique(episodes,e=>e.number).sort((a,b)=>a.number-b.number)})).sort((a,b)=>a.number-b.number);
 return {id:type==='live'?src+':'+id:id,type,source:src,title,originalTitle:str(raw.originalTitle||raw.original_title||raw.original_name),year:String(raw.year||raw.releaseInfo||raw.releaseDate||raw.release_date||raw.first_air_date||'').match(/\d{4}/)?.[0]||'',imdbId,tmdbId,
 poster:webURL(raw.poster||raw.posterUrl||raw.thumbnail,base), backdrop:webURL(raw.backdrop||raw.background||raw.backdropUrl,base),logo:webURL(raw.logo||raw.icon,base),synopsis:str(raw.synopsis||raw.description||raw.overview).slice(0,6000),
 genres,cast,trailerYouTubeId:trailers[0],trailerYouTubeIds:[...new Set(trailers)].slice(0,8),trailerUrl:webURL(raw.trailerUrl,base),seasonCount:seasons.length||num(raw.seasonCount),seasons,
 group:str(raw.group||raw.category,'Outros canais'),audioOnly:type==='live'&&(typ==='radio'||raw.audioOnly===true||raw.isRadio===true||/^(?:radios?|audio)$/.test(fold(raw.group||raw.category))),_raw:raw,_base:base,_sourceId:id};
}
function expose(item){const {_raw,_base,_sourceId,...out}=item;
 if(out.seasons)out.seasons=out.seasons.map(s=>({...s,episodes:list(s.episodes).map(({_raw,...e})=>e)}));
 const u=user(), f=u.favorites[stable(item)], p=u.progress[stable(item)];
 return {...out,favorite:!!f,...(p?{progress:p.progress,resumeSeason:p.resumeSeason,resumeEpisode:p.resumeEpisode}:{})};}
function route(cfg,res,type,id,extras){
 const u=new URL(cfg.uri);u.hash='';
 // Preserve authorized query parameters; never transfer them to another host.
 const path=u.pathname.replace(/\/manifest\.json$/i,'').replace(/\/$/,'');
 const ext=extras&&extras.toString()?'/'+extras.toString().replace(/\+/g,'%20'):'';
 u.pathname=path+'/'+res+'/'+encodeURIComponent(type)+'/'+encodeURIComponent(id)+ext+'.json';
 return u.href;
}
function extras(cat){return new Map(list(cat.extra).map(x=>[x.name,x]));}
const canSkip=c=>extras(c).has('skip')||list(c.extraSupported).includes('skip')||list(c.extraRequired).includes('skip');
function pageSignature(rows){let a=2166136261,b=0x811c9dc5;for(const row of rows){
 const key=[row?.id,row?.imdbId,row?.name,row?.title].join('|')+';';for(let i=0;i<key.length;i++){const c=key.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,1597334677);}
 }return rows.length+':'+(a>>>0).toString(36)+':'+(b>>>0).toString(36);}
async function settledLimit(items,job,max=6){
 const out=new Array(items.length);let next=0;
 await Promise.all(Array.from({length:Math.min(max,items.length)},async()=>{
   while(next<items.length){const i=next++;try{out[i]={status:'fulfilled',value:await job(items[i])};}catch(reason){out[i]={status:'rejected',reason};}}
 }));
 return out;
}
function isCatalog(c){return c&&typeof c==='object'&&typeof c.id==='string'&&/^(movie|series|tv|live|channel)$/.test(c.type);}
async function catalogSection(cfg,c,arg,offset){
 const allowed=extras(c), params=new URLSearchParams(), hasSkip=canSkip(c);
 // Use exact declared option when a manifest provides allowed values.
 const options=list(allowed.get('genre')?.options);
 const genre=options.find(x=>fold(x)===fold(arg.genre))||arg.genre;
 if(arg.query&&(allowed.has('search')||list(c.extraSupported).includes('search')))params.set('search',arg.query);
 if(genre&&(allowed.has('genre')||list(c.extraSupported).includes('genre')))params.set('genre',genre);
 const required=list(c.extraRequired).concat(list(c.extra).filter(x=>x.isRequired).map(x=>x.name));
 if(hasSkip&&(offset||required.includes('skip')))params.set('skip',String(offset));
 if(required.some(x=>!params.has(x)))return null;
 if(offset&&!hasSkip)return null;
 const payload=await json(route(cfg,'catalog',c.type,c.id,params),{},45000,!!arg.refresh);
 const raw=list(payload.metas||payload.items);const seen=raw.map(x=>normalize(x,cfg.id,c.type,cfg.uri)).filter(Boolean).map(remember);
 const filtered=seen.filter(x=>matches(x,arg));
 return {key:cfg.id+':'+c.type+':'+c.id,title:str(c.name,c.id),shelf:c.id,items:filtered,rawCount:raw.length,
   next:hasSkip&&raw.length>0?offset+raw.length:null,signature:pageSignature(raw)};
}
function matches(x,a){return (!a.type||a.type===x.type)&&(!a.query||fold(x.title).includes(fold(a.query))||fold(x.originalTitle).includes(fold(a.query)))&&(!a.genre||!x.genres.length||x.genres.some(g=>fold(g)===fold(a.genre)));}
function localCatalog(cfg){
 const d=cfg.data, src=cfg.id, base=cfg.uri;
 const prior=staticCache.get(d); if(prior?.[src])return prior[src];
 const sections=list(d.sections).map((s,i)=>({key:src+':'+(str(s.key)||i),title:str(s.title||s.name,byId[src].name),items:list(s.items).map(x=>normalize(x,src,str(s.type),base)).filter(Boolean)}));
 const top=(Array.isArray(d)?d:list(d.items)).map(x=>normalize(x,src,'movie',base)).filter(Boolean);
 if(top.length)sections.unshift({key:src+':all',title:byId[src].name,items:top});
 staticCache.set(d,{...prior,[src]:sections});return sections;
}
// Public metadata fallback for the explicitly configured, reachable, stream-capable Fênix addon.
function acceptsCinemeta(cfg,type,id){
 if(cfg.id!=='fenix'||!webURL(state.config.fenix)||webURL(state.config.fenix)!==cfg.uri||!list(cfg.data.types).includes(type)&&list(cfg.data.types).length)return false;
 const stream=list(cfg.data.resources).find(x=>x==='stream'||x?.name==='stream');
 if(!stream||list(stream.types).length&&!stream.types.includes(type))return false;
 const prefixes=list(stream.idPrefixes).length?stream.idPrefixes:list(cfg.data.idPrefixes);
 return !prefixes.length||prefixes.some(x=>typeof x==='string'&&(id?id.startsWith(x):'tt'.startsWith(x)||/^tt\d+$/.test(x)));
}
async function indexedFenixSearch(cfg,arg,catalogs,staticSections){
 const query=str(arg.query).slice(0,160);
 if(!query||arg.shelf||arg.genre||num(arg.page,1)!==1)return [];
 const searchable=['movie','series'].filter(type=>
  (!arg.type||arg.type===type)&&acceptsCinemeta(cfg,type)&&!catalogs.some(x=>x.type===type)&&
  !staticSections.some(s=>s.items.some(x=>x.type===type)));
 const out=await Promise.allSettled(searchable.map(async type=>{
  // Only the title search goes to Cinemeta: do not pass the selected addon URL, tokens, or headers.
  const payload=await json(route({uri:cinemeta},'catalog',type,'top',new URLSearchParams({search:query})),{},90000);
  if(!acceptsCinemeta(cfg,type))return null;
  const items=list(payload?.metas).slice(0,30).filter(row=>/^tt\d{1,24}$/.test(str(row?.id))&&acceptsCinemeta(cfg,type,row.id))
   .map(row=>normalize(row,'fenix',type,cinemeta)).filter(x=>x?.type===type)
   .map(x=>remember({...x,metadataOnly:true}));
  return items.length?{key:'fenix:index:'+type,title:'Índice Cinemeta · Fênix Flix',items}:null;
 }));
 return out.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[]);
}
async function remoteCatalog(arg,phase){
 const all=await providers(arg,async cfg=>{
  const page=pageNumber(arg.page);
  if(cfg.direct){
   if(phase==='live'){
    const data=await saimoLive(cfg,false,!!arg.refresh);
    const rows=list(data.channels).map(x=>normalize(x,cfg.id,'live',cfg.direct.live)).filter(Boolean).map(remember);
    return {rows,errors:[],remoteNext:false};
   }
   return saimoBrowse(cfg,arg,phase,page);
  }
  let c=list(cfg.data.catalogs).filter(isCatalog).filter(x=>!arg.type||arg.type===x.type||arg.type==='live'&&/^(live|tv|channel)$/.test(x.type));
  if(arg.shelf)c=c.filter(x=>x.id===arg.shelf);
  const shelves=unique(c.map(x=>({id:x.id,name:str(x.name,x.id),title:str(x.name,x.id)})),x=>x.id);
  if(phase==='home')c=c.filter(x=>/^(movie|series)$/.test(x.type)).slice(0,7);
  if(phase==='live')c=c.filter(x=>/^(live|tv|channel)$/.test(x.type));
  const offsets={}, caveats=[];const settled=await settledLimit(c,x=>{
    const k=cfg.id+':'+x.type+':'+x.id;
    if(phase==='live'){
      const stateKey=cfg.uri+'|'+k;
      let accum=livePaging.get(stateKey);
      if(!accum){accum={items:[],seen:new Set(),signatures:[],next:0,loaded:0};livePaging.set(stateKey,accum);}
      return (async()=>{
       if(page>accum.loaded&&accum.next!==null){
        if(!accum.pending){accum.pending=catalogSection(cfg,x,arg,accum.next).then(s=>{
         if(!s){accum.next=null;return;}
         if(s.rawCount&&accum.signatures.includes(s.signature)){accum.next=null;return;}
         for(const item of s.items){if(accum.seen.has(stable(item)))continue;accum.seen.add(stable(item));accum.items.push(item);}
         if(s.rawCount)accum.signatures=accum.signatures.concat(s.signature).slice(-8);
         accum.loaded++;accum.next=s.next;
        }).finally(()=>delete accum.pending);}
        await accum.pending;
       }
       if(accum.next!==null)offsets[k]=true;
       return {items:accum.items};
      })();
    }
    const stored=arg.offsets?.[k]; let at=0;
    if(page>1){if(!stored||typeof stored!=='object')return null;at=num(stored.skip,-1);if(!Number.isSafeInteger(at)||at<0)return null;}
    const recent=list(stored?.recent).filter(x=>typeof x==='string'&&x.length<80).slice(-8);
    return catalogSection(cfg,x,arg,at).then(s=>{
      if(!s)return null;
      if(s.rawCount&&recent.includes(s.signature)){
        caveats.push(s.title+': o servidor repetiu uma página; não há avanço confirmado.');
        return null;
      }
      if(s.next!==null)offsets[k]={skip:s.next,recent:recent.concat(s.signature).slice(-8)};
      return s;
    },error=>{
      const attempts=Number(stored?.retry)||0, msg=providerIssue(error);
      if(attempts<2&&(/^HTTP 5\d\d$/.test(msg)||error?.name==='AbortError'))offsets[k]={skip:at,recent,retry:attempts+1};
      throw error;
    });
  });
  const sections=settled.flatMap(v=>v.status==='fulfilled'&&v.value?[v.value]:[]);
  const errors=settled.filter(x=>x.status==='rejected').map(x=>providerIssue(x.reason)).concat(caveats);
  const staticSections=localCatalog(cfg);
  let total=0;
  if(phase==='home')for(const s of staticSections)sections.push({...s,items:s.items.filter(x=>x.type!=='live').slice(0,20).map(remember)});
  if(phase==='search'){
   const rows=unique(staticSections.flatMap(s=>s.items).filter(x=>x.type!=='live'&&matches(x,arg)),stable);
   const at=(page-1)*60;total=rows.length;
   if(rows.length>at+60)offsets[cfg.id+':json']=true;
   if(!arg.shelf)sections.push({key:cfg.id+':json',title:byId[cfg.id].name,items:rows.slice(at,at+60).map(remember)});
   if(cfg.id==='fenix')sections.push(...await indexedFenixSearch(cfg,arg,list(cfg.data.catalogs).filter(isCatalog),staticSections));
  }
  if(phase==='live'){
   const staticLive=list(cfg.data.channels).map(x=>normalize(x,cfg.id,'live',cfg.uri)).filter(Boolean);
   const rows=unique(staticLive.concat(staticSections.flatMap(s=>s.items).filter(x=>x.type==='live')).concat(sections.flatMap(s=>s.items)),stable).map(remember);
   return {rows,remoteNext:Object.keys(offsets).length>0,errors};
  }
  return {sections,errors,offsets,shelves,total,pagedShelves:c.filter(canSkip).length,availableShelves:c.length};
 });
 return all;
}
function collapse(items){const seen=new Map();items.forEach(x=>{const k=identity(x)||x.source+'|'+stable(x);if(!seen.has(k))seen.set(k,x);});return Array.from(seen.values());}
function localEntry(e){
 const {seasons,_raw,_base,...safe}=e;return safe;
}
function markConfigured(){return boxes.map(p=>({...p,configured:providerConfigured(p.id),local:p.id==='saimo'&&state.localSaimo||null,direct:p.id==='saimo'&&!!state.saimoRoots}));}
function settings(){return {providers:markConfigured(),tmdbConfigured:!!state.config.tmdb};}
function clearSources(){saimoIndexes.clear();network.clear();found.clear();aliases.clear();livePaging.clear();liveViews.clear();}
async function validateConnection(id,address){
 const cfg=await remoteSetup(id,address,true), offered=list(cfg.data.catalogs).filter(isCatalog);
 const sample=offered.find(c=>!list(c.extraRequired).length&&!list(c.extra).some(e=>e.isRequired));
 if(sample){const data=await json(route(cfg,'catalog',sample.type,sample.id),{},45000,true);
  if(!Array.isArray(data?.metas)&&!Array.isArray(data?.items))throw Error('Use um manifesto Stremio ou um catálogo JSON autorizado.');
  return {type:'manifest',sample:list(data.metas||data.items).length};
 }
 return {type:offered.length||declared(cfg.data,'stream')?'manifest':'json'};
}
function configForm(arg){
 const id=arg.provider, tmdb=id==='tmdb', p=byId[id], saimo=id==='saimo';if(!tmdb&&!p)return Promise.resolve({ok:false});
 return new Promise((resolve,reject)=>{
  const name=tmdb?'TMDB':p.name;
  const dlg=document.createElement('dialog');dlg.className='web-settings-dialog';
  const form=document.createElement('form'), title=document.createElement('h2'), help=document.createElement('p'), input=document.createElement('input'), status=document.createElement('p'), controls=document.createElement('div');
  title.textContent='Configurar '+name;
  help.textContent=tmdb?'Informe sua chave de API ou token de leitura do TMDB. O navegador guarda localmente; a chave não é incluída na página pública.':'Informe um catálogo JSON ou manifesto Stremio autorizado por '+name+' (HTTPS e CORS). O Cena verifica o acesso deste navegador antes de salvar.';
  input.className='field'; input.type='password';input.maxLength=5000;input.autocomplete='off';input.spellcheck=false;
  input.setAttribute('aria-label',tmdb?'Chave ou token TMDB':'Endereço autorizado HTTPS');input.placeholder=tmdb?'Chave ou token de leitura':'https://…/manifest.json';
  if(state.config[id])input.placeholder='Digite um valor novo para substituir';
  status.setAttribute('role','status');status.className='viewer-error';
  controls.className='controls';
  const cancel=document.createElement('button'), remove=document.createElement('button'), submit=document.createElement('button');
  cancel.type=remove.type='button';submit.type='submit';cancel.textContent='Cancelar';remove.textContent='Remover';submit.textContent=tmdb?'Salvar':'Testar e salvar';cancel.className=remove.className='btn';submit.className='btn primary';remove.disabled=tmdb?!state.config[id]:!providerConfigured(id);
  let importing=null,fileInput=null,directSubmit=null,liveRoot=null,vodRoot=null;
  controls.append(cancel,remove,submit);form.append(title,help,input,status,controls);
  if(saimo){
   const local=document.createElement('section'), summary=document.createElement('button'), hint=document.createElement('p');
   local.id='saimo-import-fields';local.hidden=true;summary.type='button';summary.className='btn';
   summary.textContent='Importar lista Saimo ou M3U';summary.setAttribute('aria-expanded','false');summary.setAttribute('aria-controls',local.id);
   summary.onclick=()=>{local.hidden=!local.hidden;summary.setAttribute('aria-expanded',String(!local.hidden));};
   const saved=state.localSaimo;
   hint.textContent=(saved?saved.channels+' canais, '+saved.movies+' filmes e '+saved.series+' séries importados. '+(saved.skipped?saved.skipped+' fontes incompatíveis ignoradas. ':''):'')+'Escolha os arquivos da sua lista autorizada juntos. A lista fica neste navegador e substitui a anterior.';
   fileInput=document.createElement('input');fileInput.type='file';fileInput.multiple=true;fileInput.accept='.txt,.m3u,.m3u8,.json';fileInput.className='field';fileInput.setAttribute('aria-label','Arquivos da lista Saimo');
   importing=document.createElement('button');importing.type='button';importing.className='btn';importing.textContent='Importar arquivos';importing.disabled=true;
   fileInput.onchange=()=>{importing.disabled=!fileInput.files.length;};
   local.append(hint,fileInput,importing);form.append(summary,local);
   const openDirect=document.createElement('button'), panel=document.createElement('section'), note=document.createElement('p');
   panel.id='saimo-direct-fields';panel.hidden=true;
   openDirect.type='button';openDirect.className='btn';openDirect.textContent='Conectar pastas Saimo';openDirect.setAttribute('aria-expanded','false');openDirect.setAttribute('aria-controls',panel.id);
   openDirect.onclick=()=>{panel.hidden=!panel.hidden;openDirect.setAttribute('aria-expanded',String(!panel.hidden));};
   note.textContent='Informe a pasta HTTPS autorizada dos canais, dos filmes e séries, ou ambas. O servidor precisa permitir consulta direta pelo navegador. Cada endereço termina em /.';
   function rootInput(label,placeholder){
    const n=document.createElement('input');n.type='password';n.className='field';n.autocomplete='off';n.spellcheck=false;n.setAttribute('aria-label',label);n.placeholder=placeholder;return n;
   }
   liveRoot=rootInput('Pasta HTTPS dos canais','https://…/canais/');
   vodRoot=rootInput('Pasta HTTPS dos filmes e séries','https://…/filmes/');
   directSubmit=document.createElement('button');directSubmit.type='button';directSubmit.className='btn primary';directSubmit.textContent='Testar e salvar pastas';
   panel.append(note,liveRoot,vodRoot,directSubmit);form.append(openDirect,panel);

  }
  dlg.append(form);document.body.append(dlg);
  let finished=false,inCommit=false;
  dlg.addEventListener('cancel',e=>{if(inCommit)e.preventDefault();});
  dlg.addEventListener('close',()=>{finished=true;input.value='';if(fileInput)fileInput.value='';if(liveRoot)liveRoot.value=vodRoot.value='';dlg.remove();resolve(settings());},{once:true});
  cancel.onclick=()=>dlg.close();
  function busy(is,msg=''){submit.disabled=is;remove.disabled=is||(tmdb?!state.config[id]:!providerConfigured(id));if(importing)importing.disabled=is||!fileInput.files.length;
   if(fileInput)fileInput.disabled=is;if(directSubmit){directSubmit.disabled=is;liveRoot.disabled=is;vodRoot.disabled=is;}status.textContent=msg;}
  async function changed(value,newImport,newRoots){
   inCommit=true;cancel.disabled=true;
   try{
    const old=state.config[id], oldRoots=saimo?state.saimoRoots:null, oldLocal=saimo?state.localSaimo:null, oldData=oldLocal?(importedData||await localRecord('get')):undefined;
    if(newImport)await localRecord('put',newImport.data);
    else if(oldLocal)await localRecord('delete');
    if(saimo){if(newRoots)state.saimoRoots=newRoots;else delete state.saimoRoots;}
    if(newImport){
      state.localSaimo=newImport.counts;importedData=newImport.data;delete state.config[id];
    }else{
      if(saimo){delete state.localSaimo;importedData=undefined;}
      if(value)state.config[id]=value;else delete state.config[id];
    }
    try{save();}
    catch(e){
     if(old)state.config[id]=old;else delete state.config[id];
     if(saimo){
      if(oldLocal)state.localSaimo=oldLocal;else delete state.localSaimo;
      if(oldRoots)state.saimoRoots=oldRoots;else delete state.saimoRoots;importedData=oldData;
      if(oldData)await localRecord('put',oldData).catch(()=>{});
      else if(newImport)await localRecord('delete').catch(()=>{});
     }
     throw Error('O navegador não permitiu salvar essa configuração.');
    }
    clearSources();if(!finished)dlg.close();
   }finally{inCommit=false;cancel.disabled=false;}
  }
  remove.onclick=async()=>{busy(true,'Removendo…');try{await changed('');}catch(e){if(!finished)busy(false,e.message);}};
  if(importing)importing.onclick=async()=>{
   const files=Array.from(fileInput.files);
   if(!files.length)return;
   if(files.length>220||files.reduce((a,f)=>a+f.size,0)>48*1024**2){busy(false,'O limite é 220 arquivos e 48 MB por importação.');return;}
   busy(true,'Lendo arquivos locais…');
   try{
    const read=await Promise.all(files.map(async f=>({name:f.name,text:await f.text()})));
    if(finished)return;
    const parsed=parseSaimoFiles(read);
    if(parsed.counts.skipped)status.textContent=parsed.counts.skipped+' fontes incompatíveis foram ignoradas.';
    await changed('',parsed);
   }catch(e){if(!finished)busy(false,e.message||'Não foi possível importar a lista.');}
  };
  if(directSubmit)directSubmit.onclick=async()=>{
   const live=str(liveRoot.value),vod=str(vodRoot.value);
   if(!live&&!vod){busy(false,'Informe ao menos uma pasta HTTPS do formato Saimo.');return;}
   if(live&&!saimoRoot(live)||vod&&!saimoRoot(vod)){busy(false,'Informe pastas HTTPS terminadas em /, sem parâmetros.');return;}
   const roots={live:live?saimoRoot(live):'',vod:vod?saimoRoot(vod):''};
   busy(true,'Testando as pastas neste navegador…');
   try{await validateSaimoRoots(roots);if(!finished)await changed('',null,roots);}
   catch(e){if(!finished)busy(false,providerIssue(e));}
  };
  form.onsubmit=async e=>{
   e.preventDefault();const v=input.value.trim();const safe=tmdb?(/^[A-Za-z0-9_.-]{20,600}$/.test(v)?v:''):webURL(v);
   if(!safe){status.textContent=tmdb?'Formato da chave inválido.':'Use um endereço HTTPS válido.';input.focus();return;}
   busy(true,tmdb?'Salvando…':'Testando a conexão neste navegador…');
   try{
    if(!tmdb)await validateConnection(id,safe);
    if(!finished)await changed(safe);
   }catch(error){if(!finished)busy(false,tmdb?error.message:providerIssue(error));}
  };
  if(typeof dlg.showModal==='function'){dlg.showModal();input.focus();}else {dlg.remove();reject(Error('Este navegador não oferece a tela de configuração.'));}
 });
}
function profiles(arg){
 const {action,id}=arg, active=state.active;
 if(!action)return {items:state.viewers,active};
 if(action==='switch'){
  if(!state.viewers.some(x=>x.id===id))return {error:'Perfil não encontrado.'};
  state.active=id;save();return {items:state.viewers,active:state.active};
 }
 if(action==='create'||action==='rename'){
  const name=str(arg.name),avatar=limit(arg.avatar,0,5);if(!name||name.length>24)return {error:'Informe um nome de até 24 caracteres.'};
  if(state.viewers.some(x=>fold(x.name)===fold(name)&&x.id!==id))return {error:'Esse nome já está em uso.'};
  if(action==='create'){
   if(state.viewers.length>=6)return {error:'Limite de seis perfis.'};
   const newId=crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
   state.viewers.push({id:newId,name,avatar});state.active=newId;
  }else{
   const row=state.viewers.find(x=>x.id===id);if(!row)return {error:'Perfil não encontrado.'};
   Object.assign(row,{name,avatar});
  }
  save();return {items:state.viewers,active:state.active};
 }
 return {error:'Ação indisponível.'};
}
function decorate(x){const d=expose(x);return {...d,poster:d.poster||undefined,backdrop:d.backdrop||undefined};}
function tmdbReady(){return !!state.config.tmdb;}
function tmdbPath(path,params){
 const key=str(state.config.tmdb), u=new URL(path,api), headers={};
 if(!key)return Promise.resolve(null);
 Object.entries(params||{}).forEach(([k,v])=>{if(v!==undefined&&v!==null&&v!=='')u.searchParams.set(k,v);});
 if(/^[A-Fa-f0-9]{32}$/.test(key))u.searchParams.set('api_key',key);else headers.Authorization='Bearer '+key;
 return json(u.href,{headers},180000).catch(()=>null);
}
async function matchTmdb(item){
 if(!tmdbReady()||item.source==='demo'||item.type==='live')return '';
 if(/^\d+$/.test(item.tmdbId||''))return item.tmdbId;
 const kind=item.type==='series'?'tv':'movie';
 if(/^tt\d+$/.test(item.imdbId||'')){
   const hits=await tmdbPath('find/'+item.imdbId,{external_source:'imdb_id'});
   return list(hits?.[kind+'_results'])[0]?.id||'';
 }
 if(!/^\d{4}$/.test(item.year||''))return '';
 const info=await tmdbPath('search/'+kind,{query:item.originalTitle||item.title,language:'pt-BR',[kind==='tv'?'first_air_date_year':'year']:item.year});
 const choices=list(info?.results).filter(x=>String(x.release_date||x.first_air_date||'').startsWith(item.year)&&[x.title,x.name,x.original_title,x.original_name].some(n=>n&&[item.title,item.originalTitle].some(y=>fold(y)===fold(n))));
 return choices.length===1?choices[0].id:'';
}
function tmdbPoster(size,path){return /^\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(str(path))?img+size+path:'';}
function tmdbTrailers(d){
 return list(d?.videos?.results).filter(x=>x.site==='YouTube'&&/^Trailer$/i.test(x.type||'')&&/^[A-Za-z0-9_-]{11}$/.test(x.key||''))
  .sort((a,b)=>Number(!!b.official)-Number(!!a.official)).map(x=>x.key);
}
async function metaTMDB(item,detail){
 const id=await matchTmdb(item);if(!id)return item;
 const kind=item.type==='series'?'tv':'movie', path=kind+'/'+id, append_to_response=detail?'credits,videos,external_ids':'videos';
 const [pt,en]=await Promise.all([tmdbPath(path,{language:'pt-BR',append_to_response}),tmdbPath(path,{language:'en-US',append_to_response:'videos'})]);
 if(!pt&&!en)return item;
 const d=pt||en;
 const y=[...new Set(tmdbTrailers(pt).concat(tmdbTrailers(en),list(item.trailerYouTubeIds),item.trailerYouTubeId).filter(Boolean))].slice(0,8);
 const cast=list(pt?.credits?.cast).slice(0,18).map(x=>({name:x.name,role:x.character,photo:tmdbPoster('w185',x.profile_path)})).filter(x=>x.name);
 const genres=list(pt?.genres).map(x=>x.name).filter(Boolean);
 return {...item,tmdbId:String(id),imdbId:item.imdbId||pt?.external_ids?.imdb_id||pt?.imdb_id||'',synopsis:str(pt?.overview)||str(en?.overview)||item.synopsis,
  poster:tmdbPoster('w500',d.poster_path)||item.poster,backdrop:tmdbPoster('w1280',d.backdrop_path)||item.backdrop,
  cast:cast.length?cast:item.cast,genres:genres.length?genres:item.genres,
  trailerYouTubeIds:y,trailerYouTubeId:y[0]||'',seasonCount:item.seasonCount||num(d.number_of_seasons)};
}
function providerType(x){return str(x?._raw?.type,x?.type||'movie');}
function resourceFor(cfg,name){return list(cfg.data.resources).find(x=>x===name||x?.name===name);}
function allowResource(cfg,name,type){
 const r=resourceFor(cfg,name), providerTypes=list(cfg.data.types), resourceTypes=list(r?.types);
 return !!r&&(!providerTypes.length||providerTypes.includes(type))&&(!resourceTypes.length||resourceTypes.includes(type));
}
function prefixAllows(cfg,name,id,explicit=false){
 const r=resourceFor(cfg,name);
 const accepted=list(r?.idPrefixes).length?r.idPrefixes:list(cfg.data.idPrefixes);
 return (!explicit&&!accepted.length)||accepted.some(p=>typeof p==='string'&&p&&id.startsWith(p));
}
function exactIDs(item,provider,cfg,mediaType){
 const keys=identities(item);
 const known=oneMatch(keys.map(k=>aliases.get(k)?.get(provider)).filter(Boolean),item);
 const own=item.source===provider?localFor(item):known;
 const complete=own?._raw||own?.source==='demo';
 const rows=complete?[]:localCatalog(cfg).flatMap(s=>s.items);
 const indexed=complete?own:rows.find(x=>x.type===item.type&&item.source===provider&&x.id===item.id)||oneMatch(rows,item);
 if(indexed)return {id:indexed._sourceId||indexed.id,item:remember(indexed)};
 if(own)return {id:own._sourceId||own.id,item:own};
 const imdb=imdbOf(item), tmdb=tmdbOf(item), ref='tmdb:'+tmdb;
 if(imdb&&prefixAllows(cfg,mediaType,imdb))return {id:imdb,item:null};
 if(tmdb&&prefixAllows(cfg,mediaType,ref,true))return {id:ref,item:null};
 return {id:'',item:null};
}
function declared(data,name){return list(data.resources).some(x=>x===name||x?.name===name);}
async function details(arg){
 const hint=arg.item||arg;let item=localFor(hint);
 if(!item.id)return {};
 if(item.source==='demo')return decorate(item);
 const options=await providers({source:item.source},async cfg=>{
   if(cfg.direct)return {item:await saimoLoadDetails(cfg,item)};
   const target=exactIDs(item,cfg.id,cfg,'meta');
   if(item.metadataOnly&&item.type==='series'&&/^tt\d{1,24}$/.test(target.id)&&acceptsCinemeta(cfg,'series',target.id)){
    let indexed=null;
    try{
     const r=await json(route({uri:cinemeta},'meta','series',target.id),{},90000);
     if(acceptsCinemeta(cfg,'series',target.id)&&str(r.meta?.id)===target.id){
      const videos=list(r.meta.videos).filter(e=>Number.isInteger(e?.season)&&e.season>=0&&positive(e.episode)&&e.id===target.id+':'+e.season+':'+Number(e.episode));
      const record=normalize({...r.meta,videos,seasons:undefined},cfg.id,'series',cinemeta);
      if(record?.type==='series')indexed={...item,...Object.fromEntries(Object.entries(record).filter(([,v])=>v!==''&&(!Array.isArray(v)||v.length))),id:item.id,metadataOnly:true};
     }
    }catch(_){}
    if(indexed)return {item:indexed};
   }
   if(!declared(cfg.data,'meta'))return target.item?{item:target.item}:{};
   if(!target.id)return {};
   const r=await json(route(cfg,'meta',providerType(item),target.id),{},90000);
   const meta=normalize(r.meta||r.item,cfg.id,item.type,cfg.uri);
   if(!meta)return {};
   // preserve original id and playable rows from the provider's full catalog entry
   return {item:{...item,...Object.fromEntries(Object.entries(meta).filter(([,v])=>v!==''&&(!Array.isArray(v)||v.length))),id:item.id,_raw:{...item._raw,...meta._raw}}};
 });
 if(options[0]?.item)item=remember(options[0].item);
 item=await metaTMDB(item,true);
 if(item.source!=='demo')remember(item);
 return decorate(item);
}
async function season(arg){
 const i=localFor(arg.item||arg), n=Number(arg.season);
 if(!Number.isInteger(n)||n<0||n>100)return {episodes:[]};
 const eps=list(i.seasons).find(s=>s.number===n)?.episodes||[];
 const id=await matchTmdb(i);
 if(!id)return {episodes:list(eps).map(({_raw,...x})=>x)};
 const [pt,en]=await Promise.all([tmdbPath('tv/'+id+'/season/'+n,{language:'pt-BR'}),tmdbPath('tv/'+id+'/season/'+n,{language:'en-US'})]);
 const ens=new Map(list(en?.episodes).map(e=>[e.episode_number,e]));const pts=new Map(list(pt?.episodes).map(e=>[e.episode_number,e]));
 // Never invent playable IDs from TMDB. It enriches the provider's episode rows.
 return {episodes:list(eps).map(({_raw,...e})=>{
  const p=pts.get(e.number),f=ens.get(e.number);
  return {...e,title:str(p?.name)||str(f?.name)||e.title,synopsis:str(p?.overview)||str(f?.overview)||e.synopsis,
    thumbnail:tmdbPoster('w300',p?.still_path||f?.still_path)||e.thumbnail,duration:p?.runtime||f?.runtime||e.duration};
 })};
}
function format(raw,uri){
 const hint=str(raw.contentType||raw.mimeType||raw.format).toLowerCase(), path=new URL(uri).pathname;
 if(/mpegurl|m3u8|hls/.test(hint)||/\.m3u8$/i.test(path))return 'hls';
 if(/\.mpd$/i.test(path)||/dash/.test(hint))return 'dash';
 if(/\.(?:ts|m2ts)$/i.test(path)||/mp2t|mpeg.?ts|m2ts/.test(hint))return 'mpegts';
 if(/^audio(?:\/|$)/.test(hint)||/\.(?:mp3|aac|m4a|opus|oga|ogg|flac|wav)$/i.test(path))return 'audio';
 return hint||'video';
}
function suppliedHeaders(v){
 if(v==null||v===false||v==='')return false;
 if(typeof v!=='object')return true;
 return Object.values(v).some(x=>typeof x==='object'?suppliedHeaders(x):x!=null&&String(x)!=='');
}
function streamReason(r,url,provider){
 const raw=r.url||r.playbackUrl||r.streamUrl, hd=r.behaviorHints||{};
 if(r.infoHash||r.magnet||/^magnet:/i.test(str(raw))||/\.torrent(?:$|[?#])/i.test(str(raw)))return 'torrent';
 if(r.drm||r.license||r.licenseUrl||r.headers&&suppliedHeaders(r.headers)||suppliedHeaders(hd.proxyHeaders))return 'restricted';
 // notWebReady is a format/transport hint, not evidence of required authorization.
 // For Fênix direct HTTPS candidates, let the browser check playback without a proxy.
 if((hd.notWebReady||r.notWebReady)&&(provider!==byId.fenix.name||list(hd.countryWhitelist).length||list(r.countryWhitelist).length))return 'restricted';
 if(r.externalUrl||r.ytId&&!raw)return 'external';
 if(!url||url.includes('|'))return 'address';
 if(/\.(?:mkv|avi|zip)$/i.test(new URL(url).pathname))return 'format';
 return '';
}
// Keep display-only metadata, never a restricted URL, token, or request header.
function sourceUnavailable(row,reason){
 const r=row||{}, clean=x=>str(x).replace(/https?:\/\/\S+|magnet:\S+/gi,'').replace(/[\s\u0000-\u001f]+/g,' ').trim();
 const meta=clean([r.quality,r.title,r.name,r.label].map(x=>str(x)).join(' '));
 const quality=meta.match(/\b(4k|2160p|1080p|720p|480p|360p|UHD|FHD|HD|SD)\b/i)?.[1]||'';
 const hint=clean(r.audio||r.language);
 const audio=/^(?:[a-z]{2,3}(?:-[a-z]{2})?|dublado|legendado|dual[ -]audio|original|portugu[eê]s|ingl[eê]s|espanhol)$/i.test(hint)?hint:'';
 return {reason,quality,audio};
}
function streamKey(x){return [x.provider||'',x.url,x.quality||'',x.audio||'',x.label||'',JSON.stringify(x.subtitles||[])].join('|');}
function streamsFrom(raws,base,provider,rejected=[]){
 const items=[], reasons={}, unavailable=[];
 function include(r){const reason=r.reason;reasons[reason]=(reasons[reason]||0)+1;unavailable.push({...r,provider});}
 list(rejected).forEach(include);
 for(const x of list(raws)){
  const r=typeof x==='string'?{url:x}:x;
  if(!r||typeof r!=='object'){include(sourceUnavailable(null,'address'));continue;}
  const url=webURL(r.url||r.playbackUrl||r.streamUrl,base), reason=streamReason(r,url,provider);
  if(reason){include(sourceUnavailable(r,reason));continue;}
  const tt=str(r.quality)||(str((str(r.title)+' '+str(r.name)).match(/\b(4k|2160p|1080p|720p|480p)\b/i)?.[1]));
  const tracks=list(r.subtitles).concat(list(r.tracks)).flatMap(t=>{
   if(!t||t.kind&&t.kind!=='subtitles'&&t.kind!=='captions')return [];
   const u=webURL(t.url||t.src,base);return u?[{url:u,lang:str(t.lang||t.srclang,'pt-BR'),label:str(t.label||t.name||t.lang,'Legenda')}]:[];
  });
  items.push({id:str(r.id),url,format:format(r,url),audioOnly:r.audioOnly===true||r.isRadio===true,provider,quality:tt,audio:str(r.audio||r.language),
   label:str(r.label||r.name||r.title).slice(0,120),subtitles:unique(tracks,x=>x.url+'|'+x.lang+'|'+x.label)});
 }
 const eligible=unique(items,streamKey), omitted=Object.values(reasons).reduce((a,n)=>a+n,0);
 return {items:eligible,unavailable,omitted,reasons,returned:list(raws).length+list(rejected).length,duplicates:items.length-eligible.length};
}
function sameEpisode(item,arg){
 if(item?.type!=='series'||!positive(arg.episode)||arg.season==null)return null;
 const eps=list(list(item.seasons).find(s=>s.number===Number(arg.season))?.episodes);
 return eps.find(e=>e.number===Number(arg.episode))||null;
}
function providerSourceRow(item,arg){return item?.type==='series'?sameEpisode(item,arg)?._raw||{}:item?._raw||{};}
function baseStreams(item,arg){
 const raw=providerSourceRow(item,arg);
 return list(raw.streams).concat(list(raw.sources),raw.url||raw.playbackUrl||raw.streamUrl?[raw]:[]);
}
async function sources(arg){
 const picked=arg.item||arg, item=localFor(picked);
 if(item.source==='demo'||/^demo-/.test(item.id||'')){
  const url=item.type==='live'||Number(arg.episode)===2?demoHLS:demoMP4;
  return {items:[{id:item.id,provider:'Blender Foundation · CC BY 3.0',url,format:url===demoHLS?'hls':'video',quality:url===demoHLS?'Adaptativa':'MP4'}],errors:[]};
 }
 const result=await providers({refresh:!!arg.refresh},async cfg=>{
   let known=exactIDs(item,cfg.id,cfg,'stream'), target=known.item, metaError='';
   if(cfg.direct){
    if((!target||target.source!=='saimo')&&item.type!=='live'&&cfg.direct.vod){
     const snapshot=await saimoSnapshot(cfg.direct.vod);
     target=oneMatch(snapshot.rows,item);
    }
    const selected=target||item;
    if(selected.source!=='saimo')return {items:[],omitted:0};
    const loaded=selected.type==='live'?selected:await saimoLoadDetails(cfg,selected);
    return streamsFrom(baseStreams(loaded,arg),cfg.uri,byId.saimo.name,providerSourceRow(loaded,arg)._rejected);
   }
   if(!known.id&&item.type!=='live'&&/^\d{4}$/.test(str(item.year))){
    const possible=list(cfg.data.catalogs).filter(c=>isCatalog(c)&&c.type===item.type&&(extras(c).has('search')||list(c.extraSupported).includes('search'))).slice(0,4);
    const matches=await settledLimit(possible,c=>catalogSection(cfg,c,{query:str(item.title).slice(0,160),type:item.type},0),4);
    target=oneMatch(matches.flatMap(r=>r.status==='fulfilled'?list(r.value?.items):[]),item);
    if(target)known={id:target._sourceId||target.id,item:target};
   }
   const type=item.type==='live'?providerType(target||item):item.type;
   if(known.id&&item.type==='series'&&!sameEpisode(target,arg)?.id&&allowResource(cfg,'meta',type)){
    try{
     const r=await json(route(cfg,'meta',type,known.id),{},90000);
     const meta=normalize(r.meta||r.item,cfg.id,'series',cfg.uri);
     if(meta?.type==='series'&&(meta._sourceId===known.id||identities(meta).some(k=>identities(item).includes(k))&&matchTitle(meta,item)))target=remember(meta);
    }catch(e){metaError=providerIssue(e);}
   }
   const maps=cfg.data.streams?.[target?._sourceId||target?.id||known.id];
   let all=baseStreams(target,arg).concat(item.type==='series'?list(maps?.[String(arg.season)+':'+String(arg.episode)]):list(maps));
   let id=known.id;
   if(item.type==='series'){
    const row=sameEpisode(target,arg);
    if(row?.id)id=row.id;
    else if(item.source===cfg.id&&str(arg.episodeId)&&!/^local-saimo-/.test(str(arg.episodeId)))id=str(arg.episodeId);
    else if(/^tt\d+$/.test(known.id)&&positive(arg.episode)&&arg.season!=null&&Number.isInteger(Number(arg.season))&&Number(arg.season)>=0)id=known.id+':'+Number(arg.season)+':'+Number(arg.episode);
    else id='';
   }
   if(id&&allowResource(cfg,'stream',type)){
    try{const r=await json(route(cfg,'stream',type,id),{},12000,!!arg.refresh);all=all.concat(list(r.streams),list(r.sources),list(r.items));}
    catch(e){return {...streamsFrom(all,cfg.uri,byId[cfg.id].name),error:providerIssue(e)};}
   }
   const rows=streamsFrom(all,cfg.uri,byId[cfg.id].name);
   return !id&&metaError?{...rows,error:metaError}:rows;
 });
 return {items:result.flatMap(r=>list(r.items)),unavailable:result.flatMap(r=>list(r.unavailable)),errors:result.filter(r=>r.error).map(r=>({provider:r.provider,message:r.error})),
   providers:Object.fromEntries(result.map(r=>[r.provider,{status:r.error?(r.items?.length?'partial':'error'):r.items?.length?'ok':r.omitted?'unsupported':'noMatch',
      omitted:r.omitted||0,reasons:r.reasons||{},returned:r.returned||0,compatible:r.items?.length||0,duplicates:r.duplicates||0}]))};
}
function guideItems(value){return Array.isArray(value)?value:list(value?.items||value?.programs);}
function epgOut(raw){
 const seen=new Set();
 return guideItems(raw).flatMap(p=>{
  if(!p||typeof p!=='object')return [];
  const start=epoch(p.start||p.startMs||p.begin),end=epoch(p.end||p.endMs||p.stop),title=str(p.title||p.name).slice(0,180);
  if(!title||start<=0||end<=start||end-start>86400000||end<Date.now()-120000)return [];
  const id=start+'|'+end+'|'+title;if(seen.has(id))return [];seen.add(id);
  return [{title,start,end,synopsis:str(p.synopsis||p.description).slice(0,1200)}];
 }).sort((a,b)=>a.start-b.start).slice(0,200);
}
async function guide(arg){
 if(arg.id===demoChannel.id)return {items:[],notice:'Amostra técnica sem programação oficial.'};
 const channel=boxes.map(p=>found.get(p.id+'|live:'+arg.id)).find(Boolean);
 if(!channel)return {items:[],notice:'Canal não encontrado.'};
 const res=await providers({source:channel.source},async cfg=>{
   if(cfg.direct){
    const data=await saimoLive(cfg,true);
    return {items:epgOut(data.epg[channel._sourceId]),source:byId.saimo.name};
   }
   const row=channel._raw||{};
   let epg=guideItems(row.epg||row.guide||row.programs);
   if(!epg.length&&cfg.data.epg&&typeof cfg.data.epg==='object')epg=guideItems(cfg.data.epg[row.epgId||channel._sourceId||arg.id]);
   if(!epg.length){
    const raw=row.epgUrl||row.guideUrl||str(cfg.data.epgUrl).replaceAll('{id}',encodeURIComponent(row.epgId||channel._sourceId||arg.id));
    const candidate=webURL(raw,cfg.uri);
    if(raw&&candidate){
     const data=await json(candidate,{},30000);
     epg=guideItems(data?.channels?.[row.epgId||channel._sourceId||arg.id]||data?.[row.epgId||channel._sourceId||arg.id]||data);
    }
   }
   return {items:epgOut(epg),source:byId[cfg.id].name};
 });
 if(res[0]?.items?.length)return res[0];
 return {items:[],notice:res[0]?.error||'A fonte não forneceu a programação deste canal.'};
}
function groups(rows){
 const all=new Map();
 rows.forEach(x=>{const name=x.group||'Outros canais',id=fold(name);const g=all.get(id)||{id,title:name,count:0};g.count++;all.set(id,g);});
 return [{id:'all',title:'Todos os canais',count:rows.length},...Array.from(all.values()).sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'))];
}
async function live(arg){
 // JSON is cached; do not reload channel rows or guide for each move in the list.
 const gathered=await remoteCatalog({type:'live',page:arg.page},'live'), clean=gathered.flatMap(p=>list(p.rows));
 const rows=clean.length?clean:[demoChannel];
 const filtered=rows.filter(x=>(!arg.group||arg.group==='all'||fold(x.group)===arg.group)&&(!arg.query||fold(x.title).includes(fold(arg.query))));
 const page=pageNumber(arg.page), k=[fold(arg.group),fold(arg.query)].join('|');
 if(liveViews.size>=80&&!liveViews.has(k))liveViews.delete(liveViews.keys().next().value);
 const seen=page>1&&liveViews.has(k)?liveViews.get(k):new Set();
 const available=filtered.filter(x=>!seen.has(stable(x))), portion=available.slice(0,100);
 portion.forEach(x=>seen.add(stable(x)));liveViews.set(k,seen);
 const networkError=gathered.flatMap(x=>x.errors||x.error&&[x.error]||[])[0];
 return {items:portion.map(decorate),groups:groups(rows),total:filtered.length,nextPage:available.length>100||gathered.some(r=>r.remoteNext)?page+1:0,notice:networkError||''};
}
async function home(arg){
 const g=await remoteCatalog(arg,'home'), vod=g.flatMap(p=>list(p.sections)).map(s=>({...s,items:s.items.filter(x=>x.type!=='live').slice(0,20).map(decorate)})).filter(s=>s.items.length);
 const notes=g.flatMap(r=>r.errors||r.error&&[r.error]||[]);
 const demo={key:'demo',title:'Amostras de reprodução',items:demos.map(decorate)};
 const favorites=Object.values(user().favorites).map(x=>({...x,favorite:true}));
 const continued=Object.values(user().progress).reverse().filter(x=>x.progress>.006&&x.progress<.95).slice(0,30);
 const mainShelves=vod.length?vod:[demo];
 const sections=mainShelves.concat([{key:'favorites',title:'Minha lista',items:favorites},{key:'continue',title:'Continuar assistindo',items:continued}]);
 const spotlight=collapse(mainShelves.flatMap(s=>s.items)).slice(0,10);
 return {sections,hero:spotlight,notice:notes[0]||'',requiresSources:!boxes.some(p=>providerConfigured(p.id)),favorites,continueWatching:continued};
}
async function search(arg){
 const g=await remoteCatalog(arg,'search'), p=pageNumber(arg.page);
 const base=g.flatMap(r=>list(r.sections)).flatMap(s=>list(s.items)).filter(x=>x.type!=='live');
 if(!arg.source&&p===1&&!boxes.some(x=>providerConfigured(x.id)))base.push(...demos.filter(x=>matches(x,arg)));
 const offsets=Object.assign({},...g.map(r=>r.offsets||{}));
 const catalogs=Object.fromEntries(g.map(r=>[r.provider,{status:r.error?'error':r.errors?.length?'partial':'ok',exposedShelves:list(r.shelves).map(x=>({key:x.id,title:x.title})),complete:r.complete??(!list(r.shelves).length&&!r.error&&!r.errors?.length),matched:r.total||0,advertised:r.advertised,pagedShelves:r.pagedShelves,availableShelves:r.availableShelves,metadataOnly:list(r.sections).some(s=>s.key?.startsWith('fenix:index:'))}]));
 const notes=g.flatMap(r=>r.errors||r.error&&[r.error]||[]);
 return {items:collapse(base).map(decorate),offsets,nextPage:Object.keys(offsets).length?p+1:0,catalogs,notice:notes[0]||''};
}
async function genres(arg){
 const counts=new Map();
 const bump=(name,n=1)=>{if(name){const k=fold(name),g=counts.get(k)||{id:name,name,count:0};g.count+=n;counts.set(k,g);}};
 const raw=await providers({},async cfg=>{
  if(cfg.direct){
   const cover=cfg.direct.vod?await saimoOptional(cfg.direct.vod,'fichas.txt').then(saimoCovers):new Map();
   return {names:Array.from(new Set(Array.from(cover.values()).flatMap(x=>x.genres))),items:[]};
  }
  return {names:list(cfg.data.catalogs).filter(x=>isCatalog(x)&&(!arg.type||arg.type===x.type)).flatMap(x=>list(extras(x).get('genre')?.options)),
    items:localCatalog(cfg).flatMap(s=>s.items)};
 });
 const existing=collapse(demos.concat(Array.from(found.values()),raw.flatMap(x=>list(x.items))));
 existing.filter(x=>x.type!=='live'&&(!arg.type||x.type===arg.type)).forEach(x=>list(x.genres).forEach(n=>bump(n)));
 raw.flatMap(x=>list(x.names)).forEach(n=>bump(n,0));
 return {genres:Array.from(counts.values()).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))};
}
function setFavorite(arg){
 const i=arg.item;if(!i?.id)return {ok:false};
 const f=user().favorites,k=stable(i);
 if(arg.favorite){f[k]=localEntry(i);if(Object.keys(f).length>200)delete f[Object.keys(f)[0]];}
 else delete f[k];
 save();return {ok:true};
}
function saveProgress(p){
 const item=p?.item,pos=num(p?.positionMs??p?.position),dur=num(p?.durationMs??p?.duration);
 if(!item?.id||item.type==='live'||dur<1000||pos<0)return;
 const u=user(), k=stable(item), current=localEntry(item);
 const key=str(p.key||p.playbackKey)||[item.id,p.season??item.resumeSeason??'',p.episode??item.resumeEpisode??''].join(':');
 if(pos<dur*.95)u.positions[key]=pos;else delete u.positions[key];
 delete u.progress[k];u.progress[k]={...current,progress:pos/dur,resumeSeason:p.season??item.resumeSeason,resumeEpisode:p.episode??item.resumeEpisode};
 if(Object.keys(u.progress).length>100)delete u.progress[Object.keys(u.progress)[0]];
 if(Object.keys(u.positions).length>300)delete u.positions[Object.keys(u.positions)[0]];
 try{save();}catch(_){}
}
function requestTitle(a){const t=str(a.title).slice(0,180);if(!t)return {ok:false};
 const rows=user().requests;rows.push({title:t,year:a.year==null?null:num(a.year)});if(rows.length>100)rows.shift();save();return {ok:true,localOnly:true};}
function artwork(arg){return Promise.all(list(arg.items).slice(0,9).map(i=>metaTMDB(localFor(i),false).then(decorate))).then(items=>({items}));}
function media(method,arg){
 const request=window.CenaWebPlayer?.request;if(typeof request!=='function')return Promise.resolve({ok:false});
 return request.call(window.CenaWebPlayer,method,arg,(name,params)=>handler[name]?.(params||{}));
}
const handler={viewerProfiles:profiles, settings, configure:configForm, home, search, genres, artwork, detail:details, seasonDetails:season, live, guide, sources,
 setFavorite, requestTitle, trailerState:()=>({ok:true})};
['play','liveTune','liveStop','liveRect','liveProgram'].forEach(m=>handler[m]=a=>media(m,a));
window.CenaWebStore={saveProgress,positionFor:key=>Number(user().positions[key])||0};
window.CenaAdapter=handler;
window.CenaSaimoFormat={parse:parseSaimoFiles,validateConnection,validateSaimoRoots};
}());
