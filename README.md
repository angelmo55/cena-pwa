# Cena Web

PWA em português baseada na interface de Cena 1.5.4, com ícone próprio, controle de mídia do navegador e dados salvos por perfil neste dispositivo.

1. Abra a página. As amostras abertas servem para testar o reprodutor; não são o catálogo do aplicativo Android.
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

O código desta versão foi testado com fontes de demonstração e catálogos de teste. As verificações dos endereços conhecidos de Saimo e Fênix Flix para o uso em GitHub Pages voltaram com HTTP 403. Não estão configurados no código. Para a produção, configure um catálogo autorizado do provedor em JSON ou Stremio, em HTTPS, que permita acesso de `https://angelmo55.github.io`, conforme [DATA-FORMATS.md](DATA-FORMATS.md). O APK original não foi afetado.

### Importação local e teste de conexão

A tela de configuração consegue testar a resposta do catálogo antes de salvar.
O perfil Saimo também pode importar arquivos autorizados Saimo e M3U neste
navegador, incluindo EPG local; não é uma integração com o proxy protegido do
Saimo. Consulte [DATA-FORMATS.md](DATA-FORMATS.md) para o formato e os limites.
