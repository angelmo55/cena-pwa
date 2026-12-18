# Fontes do Cena Web

Ative apenas catálogos e conteúdos para os quais você tem autorização. O Cena Web
não tem servidor intermediário: o catálogo, o guia, as legendas e os segmentos HLS, MPEG-TS ou DASH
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
Para novas instalações e para quem ainda usa o endereço-padrão anterior, o Fênix
Flix anuncia também **Novos Episódios**, com paginação quando o serviço devolve
mais resultados. Uma configuração personalizada ou removida continua intacta.
A opção de fontes de reserva é solicitada ao provedor; ela não concede acesso
a mídias que exigem permissões extras.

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

MPEG-TS e DASH sem DRM usam bibliotecas de versão fixa, carregadas apenas quando
necessárias. O navegador precisa suportar Media Source Extensions (MSE) e o codec
do vídeo. Quando uma fonte não abre, o player pode tentar outra fonte da lista.
Em filmes e episódios, tenta até quatro fontes diretas da mesma faixa de idioma e
do mesmo provedor; outras opções continuam disponíveis em **Fontes**.

Não são compatíveis: endereços TXT não autorizados ou bloqueados no navegador, torrent/magnet, fontes que exigem
cabeçalhos secretos do APK, DRM ou redirecionamentos em pedidos do catálogo. Se
um serviço não libera CORS para a página, use um formato web fornecido pelo
proprietário da fonte; não tente publicar chaves ou links de conta.

Amostras abertas: trailer **Sintel**, © Blender Foundation, CC BY 3.0
([licença e créditos](https://durian.blender.org/about/)), servido pelo W3C;
**Big Buck Bunny**, © Blender Foundation, CC BY 3.0
([licença e créditos](https://peach.blender.org/about/)), amostra HLS de teste.

## Importar arquivos Saimo ou M3U (somente neste navegador)

Em **Perfis → Configurações → Saimo → Importar lista Saimo ou M3U**, selecione
os arquivos da sua própria lista autorizada. A importação é local; não envia
a lista a um servidor nem a inclui no repositório. Até 220 arquivos e 48 MB
por importação. Selecione juntos todos os arquivos que pertencem à mesma lista:

- Canais: `catalogo.txt` ou arquivos M3U. Um M3U complementar pode acrescentar
  reservas aos canais do catálogo. Para programação, selecione também
  `guia.txt` e `epg.json` ou `epg-leve.json`, quando disponíveis.
- Filmes: `indice.txt` com as bases HTTPS (se houver referências abreviadas),
  e os arquivos `filmes-<letra>.txt`. Metadados de `fichas.txt` são opcionais.
- Séries: selecione os arquivos `series-<letra>.txt` e os pedaços de
  episódios `series-<letra>-<n>.txt`. Episódios de arquivos `links-animes.txt`
  e `links-doramas.txt` também são reconhecidos. Só títulos com fontes
  HTTPS compatíveis entram no catálogo. O Cena não importa `restritos.txt`
  nem tenta abrir links protegidos por chaves ou cabeçalhos de outros apps.
  A importação não acessa guias remotos de sites terceiros; usa o EPG fornecido.

Os layouts de destaque e coleções do Saimo não são copiados. Para troca de
computador ou navegador, importe a lista novamente. Em **Remover**, o Cena apaga
o vínculo e a lista local configurada. O botão **Testar e salvar** valida a
resposta do catálogo ou do manifesto e, se disponível, uma primeira página.
Ele não garante que todos os vídeos do catálogo reproduzam no navegador.

Referência de interoperabilidade: [documentação oficial do formato Saimo](https://saimo-tv.com.br/formato).

## Pastas Saimo publicadas com CORS (acesso direto)

Em **Perfis → Configurações → Saimo → Conectar pastas Saimo**, informe a pasta
HTTPS de canais, a de filmes e séries ou ambas. Use um endereço autorizado
que termine em / e não tenha parâmetros. O Cena verifica catalogo.txt nos
canais e indice.txt no VOD no próprio navegador antes de substituir suas
configurações. Se houver HTTP 403, erro de CORS ou formato inválido, nada é
salvo. Não há proxy, servidor padrão, autenticação externa ou cabeçalhos
de outro aplicativo.

Usa os nomes exatos do formato oficial: destaques, índice de busca, fichas,
fatias por letra, arquivos de canais e EPG opcional. Para tocar uma série,
lê somente seu pedaço de episódios. O catálogo inclui o que a lista fornece
e o navegador consegue abrir; fontes que exigem DRM, cabeçalhos privados
ou bloqueiam o acesso continuam incompatíveis. Os endereços ficam salvos
neste navegador. Nenhum deles é adicionado ao repositório.


### Índice de busca para perfis Fênix sem catálogo

Se um manifesto Fênix autorizado responde e anuncia fontes IMDb sem catálogo próprio para o tipo, a busca de texto usa o índice público [Cinemeta](https://github.com/Stremio/stremio-cinemeta) para encontrar fichas e episódios. O índice não é fonte de vídeo. Cena consulta o manifesto configurado pelo usuário apenas para obter fontes e identifica títulos sem reprodução verificada. Não usa esse índice quando a conexão Fênix falha.

### Alcance dos catálogos

Quando o índice de busca do Saimo estiver parcial ou ausente, o Cena consulta
as fatias anunciadas em indice.txt para completar os títulos acessíveis. Isso
não baixa o vídeo nem o acervo de episódios. A interface carrega 60 títulos do
Saimo por página e 100 canais de TV por lote, não um limite total.
O Fênix Flix é consultado por coleção; o Cena continua as páginas somente
quando o manifesto anuncia a opção de paginação. Em caso de erro de acesso ou
resposta repetida, a aplicação distingue a limitação de uma lista completa.
