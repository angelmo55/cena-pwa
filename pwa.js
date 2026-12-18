'use strict';
(() => {
  const button = document.getElementById('install-cena');
  const guide = document.getElementById('install-guide');
  let promptEvent = null;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  button.hidden = Boolean(standalone);
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event;
    button.hidden = false;
  });
  addEventListener('appinstalled', () => {
    promptEvent = null;
    button.hidden = true;
  });
  button.addEventListener('click', async () => {
    if (promptEvent) {
      const p = promptEvent;
      promptEvent = null;
      try {
        await p.prompt();
        if ((await p.userChoice).outcome === 'accepted') button.hidden = true;
        return;
      } catch { /* browser menu remains available */ }
    }
    const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    document.getElementById('install-steps').textContent = appleMobile
      ? 'Abra esta página no Safari. Toque em Compartilhar e escolha “Adicionar à Tela de Início”.'
      : 'Abra o menu do navegador e procure “Instalar aplicativo” ou “Adicionar à tela inicial”. Se não aparecer, você pode continuar usando o Cena no navegador.';
    if (guide.showModal) guide.showModal();
  });
  if ('serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'}).catch(() => {});
  }
})();
