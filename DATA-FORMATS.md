# Fontes do Cena Web

Ative apenas catálogos e conteúdos para os quais você tem autorização. O Cena Web
não tem servidor intermediário: o catálogo, o guia, as legendas e os segmentos HLS
devem aceitar HTTPS e o acesso do navegador (CORS). Por exemplo, em um serviço seu,
configure `Access-Control-Allow-Origin` para a origem exata do Cena Web. A aplicação
não encaminha cookies, cabeçalhos de sessão de outros aplicativos nem credenciais
embutidas; uma configuração só afeta o navegador em que foi inserida.

## Manifesto Stremio compatível

Aceita `catalogs` dos tipos `movie`, `series`, `tv`, `live` e `channel` e os
recursos `meta` e `stream` quando publicados pelo provedor. Para catálogos, usa
`skip`, `genre` e `search` quando anunciados. Um catálogo que não anuncia
paginação pode mostrar apenas a página que o provedor retorna. O adaptador não
reconstrói endereços, credenciais, catálogos internos ou páginas omitidas do manifesto.
A lista de fontes reúne as duas integrações quando há uma correspondência por ID
estável (IMDb/TMDB ou dados de identificação fornecidos). Para séries, usa os IDs
dos episódios publicados, sem inventar episódios a partir do TMDB.

## Catálogo e guia em JSON autorizado

A configuração pode apontar também para um arquivo JSON com `items`,
`sections` (cada seção com `title` e `items`) e/ou `channels`:

```json
{
  "items": [{
    "id": "seu-filme",
    "type": "movie",
    "title": "Título",
    "year": "2026",
    "poster": "https://exemplo.invalid/capa.jpg",
    "genres": ["Animação"],
    "streams": [{
      "url": "https://exemplo.invalid/licenciado.mp4",
      "quality": "1080p",
      "audio": "Português",
      "subtitles": [{"url": "https://exemplo.invalid/legenda.vtt", "lang": "pt-BR"}]
    }]
  }],
  "channels": [{
    "id": "canal-1",
    "title": "Seu canal",
    "group": "Cinema",
    "streamUrl": "https://exemplo.invalid/ao-vivo.m3u8",
    "epgId": "canal-1"
  }],
  "epg": {
    "canal-1": [{
      "title": "Programa",
      "start": "2027-01-01T12:00:00-03:00",
      "end": "2027-01-01T13:00:00-03:00"
    }]
  }
}
```

Um item `series` pode incluir `seasons: [{number, episodes}]` e cada episódio
`{id, number, title, synopsis, thumbnail, streams}`. O guia também aceita o
array `epg` no canal ou um `epgUrl` HTTPS para um array `items`/`programs`, com
datas ISO 8601 ou timestamps Unix (segundos/milissegundos). Programação de
demonstração não é apresentada como programação oficial.

Não são compatíveis: exportação TXT nativa, torrent/magnet, fontes que exigem
cabeçalhos secretos do APK, DRM ou redirecionamentos em pedidos do catálogo. Se
um serviço não libera CORS para a página, use um formato web fornecido pelo
proprietário da fonte; não tente publicar chaves ou links de conta.

Amostras abertas: trailer **Sintel**, © Blender Foundation, CC BY 3.0
([licença e créditos](https://durian.blender.org/about/)), servido pelo W3C;
**Big Buck Bunny**, © Blender Foundation, CC BY 3.0
([licença e créditos](https://peach.blender.org/about/)), amostra HLS de teste.
