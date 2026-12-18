/* Run: node --test tests/web-data.test.cjs. Uses no external requests or credentials. */
'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), crypto=require('node:crypto').webcrypto;
const src=fs.readFileSync(require('node:path').join(__dirname,'..','bridge.js'),'utf8');
const now=Date.now();
const state=(config={})=>({active:'default',viewers:[{id:'default',name:'Principal',avatar:0}],users:{},config,verifiedDefaultProfilesV1:true});
function instance(fixture, initial, saved=new Map()){
 if(initial)saved.set('cena-pwa-state-v1',JSON.stringify(initial));
 const calls=[];
 const sandbox={URL,URLSearchParams,AbortController,setTimeout,clearTimeout,crypto,Date,window:{},
  document:{baseURI:'https://test.cena.invalid/app/'},location:{origin:'https://test.cena.invalid'},
  localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},
  fetch:async (uri,opts)=>{
   calls.push({uri,opts});
   const out=await fixture(new URL(uri),opts);
   return out===undefined?{ok:false,status:404}:{ok:true,text:async()=>typeof out?.textFixture==='string'?out.textFixture:JSON.stringify(out)};
  }
 };
 vm.runInNewContext(src,sandbox,{filename:'bridge.js'});
 return {adapter:sandbox.window.CenaAdapter,window:sandbox.window,calls,saved};
}
const content=(n,overrides={})=>({id:'m'+n,imdbId:'tt'+(120000+n),type:'movie',title:'Teste '+n,year:'2021',genres:['Ação'],streams:[{url:'https://stream.invalid/movie'+n+'.mp4',quality:'720p'}],...overrides});
const channels=Array.from({length:125},(_,i)=>({id:'ch'+i,title:'Canal '+i,type:'channel',group:'Cinema',streamUrl:'https://stream.invalid/live'+i+'.m3u8',epgId:'guide'+i}));
test('ships playable open samples without shipping provider requests or keys',async()=>{
 const {adapter,calls}=instance(()=>{throw Error('network forbidden')},state());
 const home=await adapter.home({});
 assert.equal(home.sections[0].title,'Amostras de reprodução');
 assert.equal(home.hero[0].title,'Sintel · Trailer');
 assert.match((await adapter.sources({item:home.hero[0]})).items[0].url,/^https:\/\/media\.w3\.org\/.+\.mp4$/);
 const live=await adapter.live({page:1});
 assert.equal(live.total,1);
 assert.equal((await adapter.guide({id:live.items[0].id})).items.length,0);
 assert.equal(calls.length,0);
});
test('static catalog page boundaries, live guide, source merge and media allowlist',async()=>{
 const m3=content(3,{streams:[{url:'https://stream.invalid/saimo.m3u8',quality:'1080p'},{url:'http://stream.invalid/insecure.mp4'},{infoHash:'exampleHash'},{url:'https://stream.invalid/headers.mp4',headers:{Authorization:'secret'}}]});
 const {adapter,calls}=instance(uri=>{
  if(uri.host==='saimo.invalid')return {items:Array.from({length:130},(_,i)=>i===3?m3:content(i)),channels,epg:{guide0:[
   {name:'Em cartaz',start:Math.floor((now-5000)/1000),end:Math.floor((now+3600000)/1000)},{title:'Invalid',start:now+1000,end:now-1000}
  ]}};
  if(uri.host==='fenix.invalid')return {sections:[{name:'Minha coleção',items:[content(3,{id:'fenix-local',streams:['https://stream.invalid/fenix.mp4']})]}]};
 },state({saimo:'https://saimo.invalid/index.json',fenix:'https://fenix.invalid/index.json'}));
 const p1=await adapter.search({source:'saimo',type:'movie',page:1});
 assert.equal(p1.items.length,60);assert.equal(p1.nextPage,2);
 const p2=await adapter.search({source:'saimo',type:'movie',page:2,offsets:p1.offsets});
 const p3=await adapter.search({source:'saimo',type:'movie',page:3,offsets:p2.offsets});
 assert.equal(p3.items.length,10);assert.equal(p3.nextPage,0);
 assert.ok((await adapter.genres({type:'movie'})).genres.some(g=>g.name==='Ação'&&g.count===130));
 const match=p1.items.find(r=>r.id==='m3');
 const sources=await adapter.sources({item:match});
 assert.deepEqual(Array.from(sources.items,x=>x.provider),['Saimo','Fênix Flix']);assert.equal(sources.providers.saimo.omitted,3);
 const live=await adapter.live({group:'cinema',page:1});
 assert.equal(live.total,125);
 assert.equal(live.items.length,100);
 assert.equal(live.nextPage,2);
 assert.equal((await adapter.live({group:'cinema',page:2})).items.length,25);
 const channel=live.items.find(x=>x.id==='saimo:ch0');
 const guide=await adapter.guide({id:channel.id});
 assert.equal(guide.items[0].title,'Em cartaz');assert.equal(guide.items.length,1);assert.ok(guide.items[0].start>1e12);
 assert.equal((await adapter.sources({item:channel})).items[0].format,'hls');
 assert.ok(calls.every(x=>x.opts.credentials==='omit'&&x.opts.redirect==='error'));
});
test('profiles, favorites, watch position and requests survive reload without profile mixing',async()=>{
 const {adapter,window,saved}=instance(()=>undefined,state());
 const item=(await adapter.home({})).hero[0];
 assert.equal((await adapter.setFavorite({item,favorite:true})).ok,true);
 window.CenaWebStore.saveProgress({item,key:'demo-pos',positionMs:17000,durationMs:60000});
 assert.equal(window.CenaWebStore.positionFor('demo-pos'),17000);
 const create=await adapter.viewerProfiles({action:'create',name:'Meu perfil',avatar:4});assert.notEqual(create.active,'default');
 assert.equal((await adapter.home({})).favorites.length,0);
 assert.equal(window.CenaWebStore.positionFor('demo-pos'),0);
 await adapter.requestTitle({title:'Pedido local',year:2026});
 const next=instance(()=>undefined,undefined,saved);
 assert.equal((await next.adapter.viewerProfiles({})).active,create.active);
 await next.adapter.viewerProfiles({action:'switch',id:'default'});
 assert.equal((await next.adapter.home({})).favorites[0].id,item.id);
 assert.equal((await next.adapter.home({})).continueWatching[0].id,item.id);
 assert.equal(next.window.CenaWebStore.positionFor('demo-pos'),17000);
});
test('Stremio catalog pagination and remote details/episodes with TMDB pt-BR fallback',async()=>{
 const manifest={catalogs:[{id:'main',name:'Coleção',type:'series',extra:[{name:'skip'},{name:'search'}]}],idPrefixes:['tt'],resources:['meta','stream']};
 const series={id:'tt12345',type:'series',name:'Série teste',releaseInfo:'2024'};
 const {adapter,calls}=instance(uri=>{
  const p=decodeURIComponent(uri.pathname);
  if(uri.host==='fenix.invalid'){
    if(p.endsWith('/manifest.json'))return manifest;
    if(p.includes('/catalog/series/main/skip=1'))return {metas:[{...series,id:'tt12346',name:'Outra série'}]};
    if(p.includes('/catalog/series/main/skip=2'))return {metas:[]};
    if(p.includes('/catalog/series/main'))return {metas:[series]};
    if(p.includes('/meta/series/tt12345'))return {meta:{...series,description:'Sinopse da fonte',videos:[{id:'tt12345:1:2',season:1,episode:2,title:'Episódio 2'}]}};
    if(p.includes('/stream/series/tt12345:1:2'))return {streams:[{url:'https://stream.invalid/ep.mp4',subtitles:[{lang:'por',url:'https://stream.invalid/ep.vtt'}]},{url:'https://stream.invalid/ep.mpd',format:'dash'}]};
  }
  if(uri.host==='api.themoviedb.org'){
   if(p.includes('/find/tt12345'))return {tv_results:[{id:9}]};
   if(p.endsWith('/season/1'))return {episodes:[{episode_number:2,name:uri.searchParams.get('language')==='pt-BR'?'Um capítulo':'A chapter',still_path:'/look.jpg',runtime:42}]};
   if(p.endsWith('/tv/9'))return uri.searchParams.get('language')==='pt-BR'?
    {overview:'Sinopse em português',poster_path:'/poster.jpg',credits:{cast:[{name:'Pessoa teste',profile_path:'/face.jpg'}]},videos:{results:[]}}:
    {overview:'English synopsis',videos:{results:[{site:'YouTube',type:'Trailer',official:true,key:'abcdefghijk'}]}};
  }
 },state({fenix:'https://fenix.invalid/authorized/manifest.json',tmdb:'012345678901234567890123456789ab'}));
 const r=await adapter.search({type:'series',source:'fenix',page:1});assert.equal(r.items.length,1);assert.equal(r.nextPage,2);
 const more=await adapter.search({type:'series',source:'fenix',page:2,offsets:r.offsets});
 assert.equal(more.items[0].id,'tt12346');
 assert.equal((await adapter.search({type:'series',source:'fenix',page:3,offsets:more.offsets})).nextPage,0);
 const d=await adapter.detail({item:r.items[0]});
 assert.equal(d.synopsis,'Sinopse em português');assert.equal(d.cast[0].name,'Pessoa teste');assert.equal(d.trailerYouTubeId,'abcdefghijk');
 assert.equal(d.seasons[0].episodes[0].id,'tt12345:1:2');
 assert.equal((await adapter.seasonDetails({item:d,season:1})).episodes[0].title,'Um capítulo');
 const src=await adapter.sources({item:d,season:1,episode:2,episodeId:'tt12345:1:2'});
 assert.equal(src.items.length,2);assert.equal(src.items[0].subtitles[0].lang,'por');assert.equal(src.items[1].format,'dash');
 assert.ok(calls.filter(x=>x.uri.includes('01234567')).every(x=>x.uri.startsWith('https://api.themoviedb.org/')));
});
test('player gets only local adapter resolver; unsupported native export reports limitation',async()=>{
 const {adapter,window}=instance(()=>({format:'saimo-authorized-v1'}),state({saimo:'https://saimo.invalid/manifest.json'}));
 assert.match((await adapter.home({})).notice,/Exportação TXT remota não suportada/);
 window.CenaWebPlayer={request:async(method,args,resolve)=>({method,candidate:(await resolve('sources',{item:args.item})).items[0]})};
 const tune=await adapter.liveTune({item:(await adapter.live({page:1})).items[0]});
 assert.equal(tune.method,'liveTune');assert.equal(tune.candidate.format,'hls');
});
test('local Saimo files and M3U merge authorized HLS, episode variants, covers and compact EPG',()=>{
 const {window,calls}=instance(()=>{throw Error('no fetch allowed')},state());
 const fixture=[
  {name:'catalogo.txt',text:'canal: Canal Local HD\nlogo: https://owner.invalid/logo.png\ncategoria: Cinema\nfonte: https://owner.invalid/show.m3u8\nnome: Principal\nfonte: https://owner.invalid/protected.m3u8\nreferer: https://blocked.invalid\nfonte: https://owner.invalid/show.mpd\nchave: IgnoreThisFixture\n'},
  {name:'canais.txt',text:'#EXTM3U\n#EXTINF:-1 tvg-id="local" group-title="Cinema",Canal Local\nhttps://owner.invalid/reserve.m3u8\n#EXTINF:-1,Não deve vazar\n#EXTVLCOPT:http-user-agent=secret\nhttps://owner.invalid/blocked.m3u8\n'},
  {name:'guia.txt',text:'meuguia\tCanal Local\tlocal'},
  {name:'epg.json',text:JSON.stringify({v:1,g:{local:[[Math.floor(now/1000)-60,Math.floor(now/1000)+60,'Programa real da amostra','Sinopse']]}})},
  {name:'indice.txt',text:'base: 0 https://owner.invalid/filmes/\nbase: 1 https://owner.invalid/series/\nA\t1\t1\t0'},
  {name:'filmes-A.txt',text:'A história (2026)\tdub=0:11\tdub=http://owner.invalid/insecure.mp4\tleg=https://owner.invalid/history-en.mp4'},
  {name:'series-A.txt',text:'A série\t2024\t0\t3'},
  {name:'series-A-0.txt',text:'@A série\t2024\n1\t2\tdub\t1:season1/episode2\n1\t2\tleg\thttps://owner.invalid/episode2-leg.mp4\n1\t1\tdub\t1:episode1.mp4\n1\t3\tleg\t1:../blocked.mp4'},
  {name:'fichas.txt',text:'capa: https://image.tmdb.org/t/p/w342\nf\tA história (2026)\t123\t/story.jpg\tAção,Comédia'},
  {name:'restritos.txt',text:'canal: Restrito não importado\nfonte: https://owner.invalid/restricted.m3u8'}
 ];
 const {data,counts}=window.CenaSaimoFormat.parse(fixture);
 assert.equal(calls.length,0);assert.equal(counts.channels,1);assert.equal(counts.movies,1);assert.equal(counts.series,1);assert.ok(counts.skipped>=4);
 assert.equal(data.channels[0].streams.length,2);assert.equal(data.channels[0].streams[0].label,'Principal');
 assert.equal(data.epg[data.channels[0].id][0].title,'Programa real da amostra');
 assert.equal(data.items[0].poster,'https://image.tmdb.org/t/p/w342/story.jpg');
 assert.equal(data.items[0].streams[0].url,'https://owner.invalid/filmes/11.mp4');
 assert.equal(data.items[1].seasons[0].episodes[0].number,1);
 assert.equal(data.items[1].seasons[0].episodes[1].streams.length,2);
 assert.doesNotMatch(JSON.stringify(data),/restricted|protected|secret|insecure|blocked\.mp4/);
});
test('connection validation verifies format and a manifest catalog, never fabricates access',async()=>{
 const {window,calls}=instance(u=>{
   if(u.host==='legit.invalid'&&u.pathname==='/manifest.json')return {catalogs:[{type:'movie',id:'p'}]};
   if(u.host==='legit.invalid'&&u.pathname==='/catalog/movie/p.json')return {metas:[content(1)]};
   if(u.host==='format.invalid')return {message:'no catalog here'};
   return undefined;
 },state());
 assert.equal((await window.CenaSaimoFormat.validateConnection('fenix','https://legit.invalid/manifest.json')).sample,1);
 assert.deepEqual(Array.from(calls,x=>new URL(x.uri).pathname),['/manifest.json','/catalog/movie/p.json']);
 await assert.rejects(window.CenaSaimoFormat.validateConnection('saimo','https://format.invalid/'),/Use um manifesto/);
 await assert.rejects(window.CenaSaimoFormat.validateConnection('saimo','https://blocked.invalid/'),/HTTP 404/);
});
test('direct Saimo validates declared roots, lists pages and fetches only the selected episode chunk',async()=>{
 const n=Date.now(), table={
  '/live/catalogo.txt':'canal: Canal Autor\nfonte: https://media.invalid/channel.m3u8\ncategoria: Cinema',
  '/live/canais.txt':'#EXTM3U\n#EXTINF:-1 tvg-id="canal-autor" group-title="Cinema",Canal Autor\nhttps://media.invalid/reserva.m3u8',
  '/live/epg.json':JSON.stringify({v:1,g:{'canal-autor':[[n-120000,n+120000,'Programa autorizado']]}}),
  '/vod/indice.txt':'base: 0 https://media.invalid/filmes/\nbase: 1 https://media.invalid/series/\nA\t61\t2\t0\n#\t1\t0\t0',
  '/vod/busca.txt':Array.from({length:61},(_,i)=>'Aventura '+i+' (2026)\tf\tA\t2026').concat(['A Série\t s\tA\t2026'.replace(' s','s'),'A Outra Série\ts\tA\t2025','123 História\tf\t#\t2022']).join('\n'),
  '/vod/destaques.txt':'capa: https://art.invalid/thumb\nfila\tSeleção autorizada\ns\tA Série\tA\t2026\t/poster.png',
  '/vod/fichas.txt':'capa: https://art.invalid/thumb\ns\tA Série\t112\t/series.png\tDrama',
  '/vod/filmes-A.txt':Array.from({length:61},(_,i)=>'Aventura '+i+' (2026)\tdub=0:a'+i).join('\n'),
  '/vod/filmes-#.txt':'123 História (2022)\tleg=0:123',
  '/vod/series-A.txt':'A Série\t2026\t2\t3\nA Outra Série\t2025\t7\t10',
  '/vod/series-A-2.txt':'@A Série\t2026\n1\t1\tdub\t1:9000\n1\t1\tleg\t1:9100\n1\t2\tdub\t1:9001\n@Não carregar\t2026\n1\t1\tdub\t1:other',
  '/vod/series-A-7.txt':'@A Outra Série\t2025\n1\t1\tdub\t1:other'
 };
 const roots={live:'https://publisher.invalid/live/',vod:'https://publisher.invalid/vod/'};
 const {adapter,window,calls}=instance(u=>{
  if(u.host==='publisher.invalid'){
   const textFixture=table[decodeURIComponent(u.pathname)];
   if(textFixture)return {textFixture};
  }
 },{...state(),saimoRoots:roots});
 assert.equal((await window.CenaSaimoFormat.validateSaimoRoots(roots)).advertised,64);
 assert.deepEqual(Array.from(calls,x=>decodeURIComponent(new URL(x.uri).pathname)).sort(),['/live/catalogo.txt','/vod/indice.txt']);
 const home=await adapter.home({});
 assert.equal(home.hero[0].title,'A Série');
 assert.equal(home.sections.some(x=>x.key==='demo'),false);
 const p1=await adapter.search({source:'saimo',type:'movie',page:1});
 const p2=await adapter.search({source:'saimo',type:'movie',page:2,offsets:p1.offsets});
 assert.equal(p1.items.length,60);assert.equal(p1.nextPage,2);assert.equal(p2.items.length,2);assert.equal(p2.nextPage,0);
 assert.ok(!calls.some(x=>/series-A-\d+\.txt|filmes-A\.txt/.test(x.uri)),'list does not download title streams or episode archive');
 const d=await adapter.detail({item:home.hero[0]});
 assert.equal(d.seasons[0].episodes.length,2);assert.equal(d.poster,'https://art.invalid/thumb/series.png');
 const play=await adapter.sources({item:d,episode:1,season:1,episodeId:d.seasons[0].episodes[0].id});
 assert.deepEqual(Array.from(play.items,x=>x.url),['https://media.invalid/series/9000.mp4','https://media.invalid/series/9100.mp4']);
 assert.ok(calls.some(x=>/series-A-2\.txt/.test(x.uri)));
 assert.ok(!calls.some(x=>/series-A-7\.txt/.test(x.uri)));
 const one=await adapter.search({source:'saimo',type:'movie',query:'123',page:1});
 const movie=await adapter.sources({item:one.items[0]});assert.equal(movie.items[0].url,'https://media.invalid/filmes/123.mp4');
 assert.ok(calls.some(x=>/filmes-%23\.txt/.test(x.uri)));
 const tv=await adapter.live({page:1});assert.equal(tv.items[0].title,'Canal Autor');
 assert.equal((await adapter.sources({item:tv.items[0]})).items.length,2);
 assert.equal((await adapter.guide({id:tv.items[0].id})).items[0].title,'Programa autorizado');
 assert.ok(calls.every(x=>x.opts.credentials==='omit'&&x.opts.redirect==='error'&&!x.opts.headers));
});
test('direct mode falls back to announced letter files, never touches an unconfigured provider on validation failure',async()=>{
 const root='https://publisher.invalid/public/';
 const {adapter,window,calls}=instance(u=>{
  if(u.pathname.endsWith('/indice.txt')&&u.host==='publisher.invalid')return {textFixture:'Letra\tN\t0\nB\t1\t0\t0'};
  if(u.pathname.endsWith('/filmes-B.txt'))return {textFixture:'Boa tarde (2026)\tdub=https://media.invalid/boa.mp4'};
 },{...state(),saimoRoots:{vod:root}});
 const result=await adapter.search({source:'saimo',query:'boa'});
 assert.equal(result.items[0].title,'Boa tarde');
 assert.ok(calls.some(x=>/\/filmes-B\.txt$/.test(x.uri)));
 await assert.rejects(window.CenaSaimoFormat.validateSaimoRoots({vod:'https://forbidden.invalid/folder/'}),/HTTP 404/);
 await assert.rejects(window.CenaSaimoFormat.validateSaimoRoots({vod:'https://forbidden.invalid/path?private=unused'}),/sem parâmetros/);
 assert.equal((await adapter.settings()).providers[0].direct,true);
 assert.ok(!calls.some(x=>x.uri.includes('private=')));
});

test('first open seeds both Órbita profiles exactly once without replacing local settings',async()=>{
 const never=()=>{throw Error('settings must not fetch')};
 const {adapter,calls,saved}=instance(never);
 assert.equal((await adapter.settings()).providers.every(x=>x.configured),true);
 assert.equal(calls.length,0);
 const data=JSON.parse(saved.get('cena-pwa-state-v1'));
 assert.equal(data.config.fenix,'https://fenixflix.fenixhub.online/qualities=4k,1080p,720p,sd%7Caudio=dublado,legendado%7Ccatalogs=populares_movie,populares_series,recentes_movie,recentes_series,sazonal_movie,episodios_novos%7Cfallback=1/manifest.json');
 assert.equal(data.saimoRoots.live,'https://canais-saimo.pages.dev/');
 assert.equal(data.saimoRoots.vod,'https://filmes-saimo.pages.dev/');
 assert.equal(data.verifiedDefaultProfilesV1,true);
 delete data.config.fenix;
 const next=instance(never,data);
 assert.equal((await next.adapter.settings()).providers.find(x=>x.id==='fenix').configured,false);
 const existing=state({saimo:'https://custom.invalid/catalog.json',fenix:'https://custom.invalid/manifest.json'});
 delete existing.verifiedDefaultProfilesV1;
 const m=instance(never,existing);
 const persisted=JSON.parse(m.saved.get('cena-pwa-state-v1'));
 assert.equal(persisted.config.saimo,existing.config.saimo);
 assert.equal(persisted.config.fenix,existing.config.fenix);
 assert.equal(persisted.saimoRoots,undefined);
});
test('30k+ Saimo index is fully pageable; partial busca is supplemented using only advertised letter lists', async()=>{
 const base='https://large-catalog.test/filmes/';
 const names=Array.from({length:30061},(_,i)=>(i<15000?'A':'B')+' título '+i+' (2026)');
 const pick=(n,letter)=>names.filter(s=>s.startsWith(letter)).slice(0,n);
 const fixture={
  'indice.txt':'A\t15000\t0\t0\nB\t15061\t0\t0',
  'busca.txt':pick(15000,'A').concat(pick(230,'B')).map(n=>[n,'f',n[0],'2026'].join('\t')).join('\n'),
  'filmes-B.txt':pick(15061,'B').map(n=>n+'\tdub=https://example.invalid/compatible.mp4').join('\n')
 };
 const {adapter,calls}=instance(u=>{
  const t=fixture[u.pathname.split('/').pop()];return t===undefined?undefined:{textFixture:t};
 },{...state(),saimoRoots:{vod:base}});
 let next=1,offsets,rows=new Map(),rounds=0;
 while(next){
  rounds++;assert.ok(rounds<=502);
  const result=await adapter.search({type:'movie',source:'saimo',page:next,offsets});
  assert.equal(result.catalogs.saimo.advertised,30061);
  assert.equal(result.catalogs.saimo.matched,30061);
  assert.equal(result.catalogs.saimo.complete,true);
  assert.equal(result.notice,'');
  result.items.forEach(x=>rows.set(x.id,x.title));
  next=result.nextPage;offsets=result.offsets;
 }
 assert.equal(rounds,502);assert.equal(rows.size,30061);
 assert.ok(Array.from(rows.values()).includes('B título 30060'));
 assert.equal(calls.filter(x=>x.uri.endsWith('/busca.txt')).length,1,'shared snapshot avoids re-fetch per page');
 assert.equal(calls.filter(x=>x.uri.endsWith('/filmes-B.txt')).length,1);
 assert.equal(calls.filter(x=>x.uri.endsWith('/filmes-A.txt')).length,0,'complete partitions need not be downloaded');
 assert.ok(!calls.some(x=>/series-[A-Z]-\d+|compatible.mp4/.test(x.uri)));
});
test('Fênix exposes past the 24th advertised shelf and overlapping pages with same first item', async()=>{
 const catalogs=Array.from({length:27},(_,i)=>({type:'movie',id:'s'+i,extra:i===26?[{name:'skip',isRequired:true}]:[]}));
 let simultaneous=0,peak=0;
 const {adapter,calls}=instance(async u=>{
  if(u.pathname==='/manifest.json')return {catalogs};
  if(u.pathname.startsWith('/catalog/')){
   simultaneous++;peak=Math.max(peak,simultaneous);
   await new Promise(r=>setTimeout(r,1));
   simultaneous--;
   const id=u.pathname.split('/')[3].split('.')[0];
   if(id==='s26'){
    if(/skip=0/.test(u.pathname))return {metas:[content(996),content(997)]};
    if(/skip=2/.test(u.pathname))return {metas:[content(996),content(998)]};
    if(/skip=4/.test(u.pathname))return {metas:[content(996),content(998)]};
    throw Error('no speculative next');
   }
   return {metas:[content(Number(id.slice(1)))]};
  }
 },state({fenix:'https://fenix-catalog.test/manifest.json'}));
 const p=await adapter.search({type:'movie',source:'fenix',page:1});
 assert.equal(p.catalogs.fenix.availableShelves,27);assert.equal(p.catalogs.fenix.pagedShelves,1);
 assert.equal(p.items.length,28);assert.equal(p.nextPage,2);assert.ok(peak<=6);
 const q=await adapter.search({type:'movie',source:'fenix',page:2,offsets:p.offsets});
 assert.ok(q.items.some(x=>x.id==='m998'));assert.equal(q.nextPage,3);
 const r=await adapter.search({type:'movie',source:'fenix',page:3,offsets:q.offsets});
 assert.equal(r.items.length,0);assert.equal(r.nextPage,0);assert.match(r.notice,/repetiu uma página/);
 assert.ok(!calls.some(x=>x.uri.includes('skip=6')));
});
test('Saimo direct TV exposes all multiple batches, not just the first 100',async()=>{
 const textFixture=Array.from({length:231},(_,i)=>'canal: Canal autor '+i+'\nfonte: https://valid.test/asset'+i+'.m3u8\ncategoria: Cinema').join('\n');
 const {adapter}=instance(u=>u.pathname.endsWith('/catalogo.txt')?{textFixture}:undefined,{...state(),saimoRoots:{live:'https://saimo-tv.test/live/'}});
 let p=1,n=0; const ids=new Set();
 while(p){const r=await adapter.live({group:'cinema',page:p});r.items.forEach(x=>ids.add(x.id));assert.equal(r.total,231);p=r.nextPage;n++;assert.ok(n<=3);}
 assert.equal(ids.size,231);
});
test('a Fênix card finds exact unwatched Saimo match and retains signed short-link query plus intelligible omissions',async()=>{
 const lists={
  'indice.txt':'base: 0 http://media.test/movies\nA\t2\t0\t0',
  'busca.txt':'A Casa (1990)\tf\tA\t1990\nA Casa (2020)\tf\tA\t2020',
  'fichas.txt':'f\tA Casa (1990)\t350\t\tComédia\nf\tA Casa (2020)\t351\t\tComédia',
  'filmes-A.txt':'A Casa (1990)\tdub=0:main?authorized=public-sample&format=mp4\tleg=0:main?authorized=public-sample&format=mp4\tdub=http://media.test/native.mp4\tdub=http://media.test/blocked.mp4|Authorization=secret\tleg=0:legacy.mkv\nA Casa (2020)\tdub=0:wrong-remake'
 };
 const {adapter,calls}=instance(u=>{
  if(u.host==='saimo-lists.test'){
   const textFixture=lists[u.pathname.split('/').pop()];if(textFixture)return {textFixture};
  }
  if(u.host==='fenix-feed.test'){
   if(u.pathname.endsWith('manifest.json'))return {resources:[{name:'stream',types:['movie'],idPrefixes:['tt']}],types:['movie']};
   if(u.pathname==='/stream/movie/tt929292.json')return {streams:[
    {url:'https://media.test/fenix.mp4',headers:{},behaviorHints:{proxyHeaders:{request:{},response:{}}}},
    {url:'https://media.test/player.mpd'}, {url:'http://media.test/plain.mp4'}, {infoHash:'synthetic'}, {externalUrl:'https://provider.test/player'},
    {url:'https://media.test/restricted.mp4',name:'Fonte 1080p',audio:'Dublado',behaviorHints:{proxyHeaders:{request:{Referer:'https://protected.test'}}}}
   ]};
  }
 },{...state({fenix:'https://fenix-feed.test/manifest.json'}),saimoRoots:{vod:'https://saimo-lists.test/vod/'}});
 const r=await adapter.sources({item:{id:'tt929292',imdbId:'tt929292',type:'movie',source:'fenix',title:'A Casa',year:'1990',tmdbId:'350'}});
 assert.equal(r.providers.saimo.compatible,3);assert.equal(r.providers.saimo.omitted,2);
 assert.equal(r.providers.fenix.compatible,2);assert.equal(r.providers.fenix.omitted,4);
 assert.deepEqual(JSON.parse(JSON.stringify(r.providers.fenix.reasons)),{address:1,torrent:1,external:1,restricted:1});
 assert.deepEqual(Array.from(r.items.filter(x=>x.provider==='Saimo'),x=>x.audio),['Dublado','Legendado','Dublado']);
 assert.deepEqual(Array.from(r.unavailable.filter(x=>x.provider==='Saimo'), x=>[x.reason,x.audio]), [['address','Dublado'],['format','Legendado']]);
 assert.equal(r.unavailable.filter(x=>x.provider==='Fênix Flix').length,4);
 const restricted=r.unavailable.find(x=>x.reason==='restricted');
 assert.equal(restricted.quality,'1080p');assert.equal(restricted.audio,'Dublado');
 assert.doesNotMatch(JSON.stringify(r.unavailable),/https?:|magnet:|Referer|protected\.test|restricted\.mp4/);
 assert.deepEqual(Array.from(r.items.filter(x=>x.provider==='Saimo'),x=>x.url),['https://media.test/movies/main.mp4?authorized=public-sample&format=mp4','https://media.test/movies/main.mp4?authorized=public-sample&format=mp4','https://media.test/native.mp4']);
 assert.ok(!calls.some(x=>new URL(x.uri).host==='media.test'),'media was never fetched for discovery');
 const wrong=await adapter.sources({item:{id:'tt929293',imdbId:'tt929293',type:'movie',source:'fenix',title:'A Casa',year:'1990',tmdbId:'999'}});
 assert.equal(wrong.providers.saimo.compatible,0,'conflicting IDs must not route an identically named title');
});
test('episode from Saimo requests Fênix exact provider episode ID when card exists without episode data',async()=>{
 const lists={'indice.txt':'base: 0 http://media.test/episodes/\nA\t0\t1\t0','busca.txt':'A Jornada\ts\tA\t2024','fichas.txt':'s\tA Jornada\t777\t\tDrama',
  'series-A.txt':'A Jornada\t2024\t1\t2','series-A-1.txt':'@A Jornada\t2024\n1\t1\tdub\t0:episode1\n1\t2\tleg\thttps://media.test/episode2.mp4'};
 const {adapter,calls}=instance(u=>{
  if(u.host==='saimo-lists.test'){
   const textFixture=lists[u.pathname.split('/').pop()];if(textFixture)return {textFixture};
  }
  if(u.host==='fenix-feed.test'){
   if(u.pathname.endsWith('manifest.json'))return {catalogs:[{type:'series',id:'popular'}],resources:['stream','meta']};
   if(u.pathname==='/catalog/series/popular.json')return {metas:[{id:'fenix-series-555',type:'series',name:'A Jornada',releaseInfo:'2024',imdbId:'tt55555',tmdbId:777}]};
   if(u.pathname==='/meta/series/fenix-series-555.json')return {meta:{id:'fenix-series-555',type:'series',name:'A Jornada',releaseInfo:'2024',imdbId:'tt55555',tmdbId:777,
    videos:[{id:'ep-555-1',season:1,episode:1},{id:'ep-555-2',season:1,episode:2}]}};
   if(u.pathname==='/stream/series/ep-555-2.json')return {streams:[],items:[{url:'https://media.test/fenix-episode2.mp4'}]};
  }
 },{...state({fenix:'https://fenix-feed.test/manifest.json'}),saimoRoots:{vod:'https://saimo-lists.test/vod/'}});
 const f=await adapter.search({source:'fenix',type:'series'});assert.equal(f.items[0].id,'fenix-series-555');
 const s=await adapter.search({source:'saimo',type:'series'});assert.equal(s.items[0].tmdbId,'777');
 const d=await adapter.detail({item:s.items[0]});
 const r=await adapter.sources({item:d,season:1,episode:2,episodeId:d.seasons[0].episodes[1].id});
 assert.deepEqual(Array.from(r.items,x=>x.url),['https://media.test/episode2.mp4','https://media.test/fenix-episode2.mp4']);
 assert.ok(calls.some(x=>x.uri.endsWith('/meta/series/fenix-series-555.json')));
 assert.ok(!calls.some(x=>x.uri.includes('ep-555-1')||x.uri.includes('/stream/')&&x.uri.includes('local-saimo')));
});
test('authorized JSON streams and sources arrays plus episode maps are additive, never wrong season',async()=>{
 const {adapter}=instance(u=>u.pathname==='/contents.json'?{items:[
  {id:'series-local',type:'series',title:'A Série',year:'2026',
   seasons:[{season:1,episodes:[{id:'e1',number:2,streams:[],sources:[{url:'https://media.test/s01e02.mp4'}]}]},{season:2,episodes:[{id:'e2',number:2,streams:[{url:'https://media.test/s02e02.mp4'}]}]}]}
 ],streams:{'series-local':{'1:2':[{url:'https://media.test/s01e02-alt.mp4'}]}}}:undefined,state({fenix:'https://json.test/contents.json'}));
 const x=(await adapter.search({source:'fenix',type:'series'})).items[0];
 const r=await adapter.sources({item:x,season:1,episode:2,episodeId:'e2'});
 assert.deepEqual(Array.from(r.items,y=>y.url),['https://media.test/s01e02.mp4','https://media.test/s01e02-alt.mp4']);
});

test('legacy Fênix defaults migrate once; deliberate config and removal survive',async()=>{
 const legacy='https://fenixflix.fenixhub.online/manifest.json';
 const never=()=>{throw Error('settings must not fetch')};
 const load=data=>{
  const {saved}=instance(never,data);
  return JSON.parse(saved.get('cena-pwa-state-v1'));
 };
 assert.match(load(state({fenix:legacy})).config.fenix,/episodios_novos%7Cfallback=1/);
 assert.equal(load(state({})).config.fenix,undefined);
 assert.equal(load(state({fenix:'https://custom.test/manifest.json'})).config.fenix,'https://custom.test/manifest.json');
 assert.equal(load({...state({fenix:legacy}),configuredFenixCatalogV1:true}).config.fenix,legacy);
});
test('TS and clear DASH survive source selection without weakening protection or HTTPS checks',async()=>{
 const data={channels:[{id:'test-live',title:'Test',type:'live',streams:[
  {url:'https://test.invalid/test.ts'},
  {url:'https://test.invalid/manifest.mpd'},
  {url:'https://test.invalid/secured.mpd',drm:true},
  {url:'http://test.invalid/plain.ts'}
 ]}]};
 const {adapter}=instance(()=>data,state({saimo:'https://fixture.test/index.json'}));
 const {items}=await adapter.live({});
 const r=await adapter.sources({item:items[0]});
 assert.deepEqual(Array.from(r.items,x=>x.format),['mpegts','dash']);
 assert.deepEqual(Array.from(r.unavailable,x=>x.reason),['restricted','address']);
});

test('Fênix offers direct HTTPS sources flagged notWebReady without relaxing access checks',async()=>{
 const {adapter,calls}=instance(u=>{
   if(u.host!=='fenix-feed.test')return;
   if(u.pathname.endsWith('manifest.json'))return {resources:[{name:'stream',types:['series'],idPrefixes:['tt']}],types:['series']};
   if(decodeURIComponent(u.pathname)==='/stream/series/tt929292:1:1.json')return {streams:[
     {url:'https://media.test/public-direct',behaviorHints:{notWebReady:true,noProxy:true}},
     {url:'https://media.test/header',behaviorHints:{notWebReady:true,proxyHeaders:{request:{Authorization:'fixture'}}}},
     {url:'https://media.test/drm',drm:true,behaviorHints:{notWebReady:true}},
     {url:'https://media.test/geo',behaviorHints:{notWebReady:true,countryWhitelist:['BR']}},
     {url:'http://media.test/insecure',behaviorHints:{notWebReady:true}}
   ]};
 },state({fenix:'https://fenix-feed.test/manifest.json'}));
 const result=await adapter.sources({item:{id:'tt929292',imdbId:'tt929292',type:'series',source:'fenix',title:'Fixture'},season:1,episode:1});
 assert.deepEqual(Array.from(result.items,x=>x.url),['https://media.test/public-direct']);
 assert.equal(result.items[0].format,'video');
 assert.equal(result.providers.fenix.omitted,4);
 assert.ok(!calls.some(x=>new URL(x.uri).host==='media.test'));
});
