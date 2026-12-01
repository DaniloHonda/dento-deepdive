// Ajustes da demonstração, carregados depois de app.js.
(function () {
  'use strict';
  // Terminal e grafo dependem do servidor: na demonstração só explicam o que fariam.
  $('homeTerm').onclick = () => toast('No app, abre o terminal do servidor (ttyd + tmux). Fica de fora da demonstração.');
  const grafo = document.querySelector('a[href="/segundo-cerebro"], a.home-card[href="#"]');
  if (grafo) { grafo.setAttribute('href', '#'); grafo.onclick = e => { e.preventDefault(); toast('No app, abre o grafo 3D da minha wiki. Fica de fora da demonstração.'); }; }

  // Microfone: em vez de pedir permissão, simula um ditado
  const mic = $('mic'), novo = mic.cloneNode(true);
  mic.replaceWith(novo);
  novo.onclick = () => {
    $('text').value = 'Qual é a minha agenda de amanhã?';
    autoGrow();
    toast('Ditado simulado. No app, o áudio é transcrito pelo Whisper no servidor.');
  };

  // No começo do mês quase não há dados: a demonstração abre as finanças no mês anterior
  const financasOriginal = window.showFinancas;
  window.showFinancas = function () {
    financasOriginal();
    if (new Date().getDate() < 10) { const sel = $('financasMes'); sel.selectedIndex = 1; financasMesAtual = sel.value; loadFinancas(); }
  };
  $('homeFinancas').onclick = window.showFinancas;

  // Atalhos usados pela página do deep dive (mesma origem)
  window.demoIr = function (tela) {
    $('folha').classList.add('hidden');
    $('agendaModal').classList.remove('on');
    if (tela === 'home') return showHome();
    if (tela === 'gaveta') { showHome(); return openSide(); }
    if (tela === 'conversa') { closeSide(); return openConv('c1'); }
    if (tela === 'agenda') { showHome(); return showAgenda(); }
    if (tela === 'noticias') { showHome(); return showNoticias(); }
    if (tela === 'financas') { showHome(); return showFinancas(); }
    if (tela === 'investimentos') return showInvestimentos();
  };
  // Avisa a página qual tela está aberta, para marcar o atalho certo
  const telas = ['home', 'chat', 'agenda', 'financas', 'noticias', 'investimentos'];
  const avisar = () => {
    const t = $('side').classList.contains('open') ? 'gaveta' : telas.find(id => !$(id).classList.contains('hidden'));
    if (parent !== window) parent.postMessage({ dento: 'tela', tela: t === 'chat' ? 'conversa' : t }, location.origin);
  };
  let pendente = 0;
  const agendar = () => { if (!pendente) pendente = requestAnimationFrame(() => { pendente = 0; avisar(); }); };
  new MutationObserver(agendar).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  avisar();
})();
