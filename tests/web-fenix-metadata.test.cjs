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
   return out===undefined?{ok:false,status:404}:{ok:true,text:async()=>JSON.stringify(out)};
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
test('reachable stream-only Fênix searches public metadata, uses exact authorized Fênix route for episodes',async()=>{
 const series={id:'tt12345',type:'series',name:'Série de teste'};
 const {adapter,calls}=instance((uri,opts)=>{
  const p=decodeURIComponent(uri.pathname);
  if(uri.host==='fenix.invalid'){
   assert.equal(uri.searchParams.get('auth'),'fake-provider-secret');
   if(p.endsWith('/manifest.json'))return {id:'fixture.fenix',types:['series'],resources:['stream'],idPrefixes:['tt'],catalogs:[]};
   if(p.endsWith('/stream/series/tt12345:1:2.json'))return {streams:[{url:'https://media.invalid/sample.mp4'}]};
  }
  if(uri.host==='v3-cinemeta.strem.io'){
   assert.equal(uri.search,'');assert.equal(opts.headers,undefined);
   assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
   if(p.includes('/catalog/series/top/search=Série'))return {metas:[series,{id:'not-an-imdb',name:'Wrong',type:'series'}]};
   if(p.endsWith('/meta/series/tt12345.json'))return {meta:{...series,videos:[{id:'tt12345:1:2',season:1,episode:2,title:'Capítulo'},{id:'tt99999:1:3',season:1,episode:3,title:'Other title'}]}};
  }
 },state({fenix:'https://fenix.invalid/authorized/manifest.json?auth=fake-provider-secret'}));
 const home=await adapter.home({});assert.equal(home.hero.some(x=>x.source==='fenix'),false);
 assert.equal((await adapter.search({type:'series',query:''})).items.length,0);
 assert.equal(calls.some(x=>x.uri.includes('v3-cinemeta')),false);
 const out=await adapter.search({type:'series',query:'Série'});
 assert.equal(out.items.length,1);assert.equal(out.items[0].metadataOnly,true);assert.equal(out.catalogs.fenix.metadataOnly,true);
 const item=await adapter.detail({item:out.items[0]});
 assert.equal(item.metadataOnly,true);
 assert.equal(item.seasons[0].episodes.length,1);assert.equal(item.seasons[0].episodes[0].title,'Capítulo');
 const streams=await adapter.sources({item,season:1,episode:2,episodeId:'tt12345:1:2'});
 assert.equal(streams.items.length,1);assert.equal(streams.items[0].provider,'Fênix Flix');
});
test('missing, inaccessible, native-catalog or incompatible manifests do not fetch fallback metadata',async()=>{
 for(const [initial,manifest] of [
  [state(),undefined],
  [state({fenix:'https://fenix.invalid/manifest.json'}),undefined],
  [state({fenix:'https://fenix.invalid/manifest.json'}),{resources:['stream'],catalogs:[{type:'series',id:'native'}]}],
  [state({fenix:'https://fenix.invalid/manifest.json'}),{resources:['stream'],idPrefixes:['other:'],catalogs:[]}],
  [state({fenix:'https://fenix.invalid/manifest.json'}),{resources:['meta'],catalogs:[]}]
 ]){
  const {adapter,calls}=instance(uri=>uri.host==='fenix.invalid'&&uri.pathname.endsWith('/manifest.json')?manifest:undefined,initial);
  const out=await adapter.search({source:'fenix',type:'series',query:'Série'});
  assert.equal(out.items.length,0);
  assert.equal(calls.some(x=>x.uri.includes('v3-cinemeta')),false);
 }
});
