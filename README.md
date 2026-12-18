# Cena Web

PWA em português baseada na interface de Cena 1.5.4, com ícone próprio, controle de mídia do navegador e dados salvos por perfil neste dispositivo.

1. Abra a página. O primeiro acesso configura os endereços públicos de Saimo e Fênix Flix usados na versão web do Órbita TV Pro. As amostras abertas aparecem apenas como alternativa quando não há catálogo; não são o catálogo do aplicativo Android.
2. Em **Perfis → Configurações**, informe somente endereços HTTPS autorizados e adaptados para o navegador. O serviço deve permitir o acesso da origem da página (CORS).
3. Para instalar, use o botão de instalação do Cena ou o menu do navegador. No iPhone, use Safari → Compartilhar → Adicionar à Tela de Início.

A PWA não migra preferências do APK. Não é um motor de torrent nem um conversor de fontes Android. Não contorna autenticação, bloqueios de origem ou restrições de mídia. Vídeos exigem conexão e fontes compatíveis; a instalação e abertura da interface não são o mesmo que vídeo offline. TMDB é opcional e a chave é configurada pelo usuário no próprio navegador. Não inclua chaves, cookies, credenciais ou catálogos privados no repositório.

## Desenvolvimento
```sh
python3 -m http.server 8000
```
Abra http://localhost:8000/. Em um host estático, publique a raiz; os caminhos funcionam também em subdiretórios. Para GitHub Pages, aponte para a raiz do branch da PWA.

As fontes Inter e Barlow são redistribuídas com suas licenças SIL OFL neste diretório.

## Estado da integração web

Os endereços públicos usados no Órbita TV Pro foram validados pelo navegador na página do Cena. Eles entram uma única vez na configuração local e não substituem listas importadas, endereços personalizados ou outros dados já salvos. Se um serviço não estiver disponível, use em Configurações um feed autorizado em HTTPS que permita acesso de `https://angelmo55.github.io`. A inclusão dos endereços não garante que todos os vídeos do catálogo reproduzam. O APK original não foi afetado.

### Importação local e teste de conexão

A tela de configuração consegue testar a resposta do catálogo antes de salvar.
O perfil Saimo também pode importar arquivos autorizados Saimo e M3U neste
navegador, incluindo EPG local; não é uma integração com o proxy protegido do
Saimo. Consulte [DATA-FORMATS.md](DATA-FORMATS.md) para o formato e os limites.

### TV ao vivo no navegador

O mesmo vídeo é usado na prévia e na tela cheia. Se o navegador não liberar
tela cheia nativa, o player ocupa a tela disponível sem esticar a imagem.
O Cena tenta uma variante HLS ou uma fonte alternativa publicada quando uma
transmissão de TV tem som, mas não entrega imagem decodificável. A reprodução
depende de uma variante compatível; rádio identificado continua só com áudio.

### Fontes de filmes e séries

O seletor consulta Saimo e Fênix Flix para a mesma obra quando os identificadores
coincidem ou o título e o ano exatos correspondem sem conflito. Mostra quantas
fontes cada serviço devolveu, incluindo o motivo de exclusão dos links que o
navegador não oferece. Dentro do player, **Fontes** volta ao seletor do mesmo
filme ou episódio.
