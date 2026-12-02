const $ = (id) => document.getElementById(id);
const MODELS = { 'claude-haiku-5-5': 'Haiku 5.5', 'claude-sonnet-5': 'Sonnet 5', 'claude-opus-5-5': 'Opus 5.5' };
const TEMAS = ["Power BI", "Código e OMP", "Wiki e conhecimento", "Agenda e tarefas", "Notícias e mercado", "Harness e Hermes", "Pessoal", "Outros"];
const ICON_SEND = '<svg viewBox="0 0 24 24"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const log = $('log');
let convId = localStorage.getItem('convId') || newId();
let messages = [];   // [{role:'me'|'bot', text, imgs?, files?, t, err?}]
let model = localStorage.getItem('modelo') || 'claude-opus-5-5';
let busy = false, readOnly = false, pendings = [], cancelled = false, ctrl = null;
const emCurso = new Map();  // id da conversa -> {lista, ctx, ctrl}: respostas em andamento (uma por conversa)
let contexto = '';   // histórico antigo que vai junto na próxima mensagem (não aparece no chat)
let resumo = '';     // resumo da compactação in-place
let corte = 0;       // índice de mensagem a partir do qual a conversa compactada continua
let rec = null, chunks = [], stream = null, sr = null, liveText = '', timer = null, t0 = 0;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function fmtSize(n) { return n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'; }
function fmtTime(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function hora(t) { return new Date(t || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
function rotuloDia(t) {
  const d = new Date(t || Date.now()), hoje = new Date(), ontem = new Date(Date.now() - 864e5);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR');
}
// ----- Painel de atividade -----
function showActivity(msg) {
  const act = $('activity'), status = $('activityStatus');
  if (!act || !status) return;
  const body = act.querySelector('.activity-body'), header = act.querySelector('.activity-header');
  status.textContent = msg;
  act.classList.add('on');
  // No celular, começa colapsado
  if (window.innerWidth < 768) {
    body.classList.add('hidden');
    header.classList.add('collapsed');
  } else {
    body.classList.remove('hidden');
    header.classList.remove('collapsed');
  }
}
function hideActivity() {
  const act = $('activity');
  if (act) act.classList.remove('on');
}

function nearBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 120; }
function scroll(force) { if (force || nearBottom()) log.scrollTop = log.scrollHeight; }

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.erro || ('erro ' + r.status));
  return data;
}
let readOnlyFlag = false;
function setReadOnly(b) {
  readOnly = b;
  $('text').disabled = b;
  $('text').placeholder = b ? 'Conversa antiga (só leitura)' : 'Mensagem para o Dento';
  $('contBar').classList.toggle('hidden', !b);
  $('composer').classList.toggle('hidden', b);
  setBusy(busy);
}
let telaLigada = null;
async function manterTelaLigada(ligar) {   // não deixa a tela apagar enquanto o Dento responde
  try {
    if (ligar && navigator.wakeLock) telaLigada = await navigator.wakeLock.request('screen');
    else if (!ligar && telaLigada) { await telaLigada.release(); telaLigada = null; }
  } catch (e) { /* sem suporte ou bloqueado: segue sem */ }
}
function setBusy(b) {
  busy = b;
  manterTelaLigada(emCurso.size > 0);
  $('mic').disabled = b || readOnly; $('pick').disabled = b || readOnly;
  atualizaBotaoEnviar();
}
// Botão: quadrado de parar com resposta em curso e campo vazio; senão, seta de enviar
function atualizaBotaoEnviar() {
  const s = $('send'), parar = busy && !$('text').value.trim() && !pendings.length;
  s.disabled = readOnly;
  s.classList.toggle('stop', parar);
  s.innerHTML = parar ? ICON_STOP : ICON_SEND;
  s.title = parar ? 'Parar resposta' : 'Enviar';
}
function closeMenus() { ['modelMenu', 'usagePanel', 'attachMenu'].forEach(id => $(id).classList.add('hidden')); }

// ----- renderização -----
function bubbleFor(m) {
  const b = document.createElement('div');
  b.className = 'bubble' + (m.err ? ' err' : '');
  (m.imgs || []).forEach(src => { const i = document.createElement('img'); i.src = src; b.appendChild(i); });
  (m.files || []).forEach(fi => {
    const f = document.createElement('div'); f.className = 'file';
    f.appendChild(document.createTextNode('📄 ' + fi.name + ' '));
    const s = document.createElement('small'); s.textContent = fmtSize(fi.size); f.appendChild(s);
    b.appendChild(f);
  });
  if (m.text) b.appendChild(document.createTextNode(m.text));
  return b;
}
function metaRow(m, isLastMe) {
  const meta = document.createElement('div'); meta.className = 'meta';
  meta.appendChild(document.createTextNode(hora(m.t)));
  if (m.na_fila) { const q = document.createElement('small'); q.className = 'fila'; q.textContent = 'na fila'; meta.appendChild(q); }
  if (m.role === 'bot' && !m.err && m.text) {
    const c = document.createElement('button'); c.textContent = 'Copiar';
    c.onclick = async () => {
      try { await navigator.clipboard.writeText(m.text); }
      catch (e) { const ta = document.createElement('textarea'); ta.value = m.text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      c.textContent = 'Copiado ✓'; setTimeout(() => c.textContent = 'Copiar', 1500);
    };
    meta.appendChild(c);
    if ('speechSynthesis' in window) {
      const v = document.createElement('button'); v.textContent = 'Ouvir';
      v.onclick = () => {
        if (speechSynthesis.speaking) { speechSynthesis.cancel(); v.textContent = 'Ouvir'; return; }
        const u = new SpeechSynthesisUtterance(m.text.replace(/[`*#]/g, ''));
        u.lang = 'pt-BR'; u.onend = () => v.textContent = 'Ouvir';
        v.textContent = 'Parar'; speechSynthesis.speak(u);
      };
      meta.appendChild(v);
    }
  }
  if (m.role === 'me' && isLastMe && !busy && !readOnly) {
    const e = document.createElement('button'); e.textContent = 'Editar';
    e.onclick = editLast;
    meta.appendChild(e);
  }
  return meta;
}
function renderRow(m, isLastMe) {
  const day = rotuloDia(m.t);
  if (day !== renderRow.lastDay) {
    const s = document.createElement('div'); s.className = 'sep'; s.textContent = day; log.appendChild(s);
    renderRow.lastDay = day;
  }
  const row = document.createElement('div');
  row.className = 'row ' + (m.role === 'me' ? 'me' : 'bot');
  if (m.role !== 'me') { const w = document.createElement('div'); w.className = 'who-tag'; w.textContent = 'Dento'; row.appendChild(w); }
  row.appendChild(bubbleFor(m));
  row.appendChild(metaRow(m, isLastMe));
  log.appendChild(row);
  return row;
}
function renderAll() {
  log.innerHTML = ''; renderRow.lastDay = null;
  if (!messages.length) sysMsg('Olá, eu sou o Dento. Fale, digite ou anexe um arquivo.');
  setBusy(emCurso.has(convId));
  const lastMe = messages.map(m => m.role).lastIndexOf('me');
  messages.forEach((m, i) => {
    renderRow(m, i === lastMe);
    if (corte > 0 && i === corte - 1) {
      const sep = document.createElement('div');
      sep.className = 'sys';
      sep.textContent = 'Conversa compactada aqui: contexto anterior resumido, continue normalmente.';
      log.appendChild(sep);
    }
  });
  scroll(true);
}
function bolhaDoBot() {  // bolha da última resposta do bot na tela
  const rows = log.querySelectorAll('.row.bot');
  const r = rows[rows.length - 1];
  return r ? r.querySelector('.bubble') : null;
}
function sysMsg(t) { const d = document.createElement('div'); d.className = 'sys'; d.textContent = t; log.appendChild(d); scroll(true); }

// editar a última mensagem: volta o texto para a caixa e tira o último par da tela
function editLast() {
  if (busy || readOnly) return;
  const idx = messages.map(m => m.role).lastIndexOf('me');
  if (idx < 0) return;
  const m = messages[idx];
  const texto = (m.text || '').split('\n').filter(l => !l.startsWith('[Arquivo anexado no servidor:')).join('\n').trim();
  messages = messages.slice(0, idx);
  $('text').value = texto; autoGrow(); $('text').focus();
  renderAll();
  if (m.files && m.files.length || m.imgs && m.imgs.length) sysMsg('Os anexos não voltam ao editar; anexe de novo se precisar.');
  saveConv();
}

// ----- conversas -----
async function saveConv(id = convId, lista = messages, ctx = contexto, res = resumo, crt = corte) {
  if (!lista.length || readOnly) return;
  const first = lista.find(m => m.role === 'me');
  const titulo = (first && (first.text || (first.files && first.files[0] && first.files[0].name)) || 'Conversa').slice(0, 60);
  try { await api('/api/conversa', { method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ id, titulo, mensagens: lista, contexto: ctx, resumo: res, corte: crt }) }); listConvs(); } catch (e) { /* tenta de novo depois */ }
}

// ----- resposta nova: último 'atualizado' visto de cada conversa (fica neste aparelho) -----
function vistos() { try { return JSON.parse(localStorage.getItem('vistos') || '{}'); } catch (e) { return {}; } }
function marcarVisto(d) {
  if (!d || !d.id || !d.atualizado || d.somente_leitura) return;
  const v = vistos(); v[d.id] = d.atualizado; localStorage.setItem('vistos', JSON.stringify(v));
}
// Troca de conversa: fecha só o stream local da conversa que estava aberta. O job continua no
// servidor (por isso o endpoint de parar NÃO é chamado aqui). Ao abrir de novo, openConv reacopla.
let navSeq = 0;  // muda a cada troca; openConv atrasado descarta a própria resposta
function soltarConversaAtual() {
  navSeq++;
  const c = emCurso.get(convId);
  if (!c) return;
  c.trocada = true;
  emCurso.delete(convId);
  if (c.ctrl && c.conectado) c.ctrl.abort();  // sem cabeçalho ainda: a checagem após o fetch aborta
}
// transforma a conversa antiga em contexto para uma conversa nova
function continuarComo() {
  const linhas = messages.map(m => (m.role === 'me' ? 'Danilo: ' : 'Dento: ') + (m.text || ''));
  let texto = linhas.join('\n\n');
  if (texto.length > 30000) texto = '...(início omitido)...\n\n' + texto.slice(-30000);
  contexto = texto;
  convId = newId(); localStorage.setItem('convId', convId);
  messages = []; setReadOnly(false); renderAll(); markActive(); closeSide();
  sysMsg('Conversa nova continuando a antiga. O histórico vai junto na sua próxima mensagem, mas não aparece aqui.');
  $('text').focus();
}
$('contBtn').onclick = continuarComo;
async function openConv(id) {
  if (id !== convId) soltarConversaAtual();  // troca: fecha só o stream local da anterior; o job segue no servidor
  convId = id; localStorage.setItem('convId', id);  // escolha já feita: respostas atrasadas da anterior veem que não estão mais abertas
  const seq = navSeq;
  try {
    const aoVivo = emCurso.get(id);  // resposta ainda chegando: mostra o que já chegou
    const d = aoVivo ? { id, mensagens: aoVivo.lista, contexto: aoVivo.ctx, somente_leitura: false }
                     : await api('/api/conversa?id=' + encodeURIComponent(id));
    if (seq !== navSeq) return;  // o usuário já trocou de conversa: descarta esta resposta atrasada
    if (!d.rodando) marcarVisto(d);
    convId = d.id; localStorage.setItem('convId', convId);
    messages = d.mensagens || []; contexto = d.contexto || ''; resumo = d.resumo || ''; corte = d.corte || 0; renderAll(); markActive(); closeSide(); showChat();
    setReadOnly(!!d.somente_leitura);
    restoreDraft();
    
    // Se o servidor diz que está rodando mas não está em emCurso, reacoplar
    if (d.rodando && !emCurso.has(id)) {
      reacoplarJob(id);
    }
  } catch (e) { if (seq === navSeq) sysMsg('Não consegui abrir essa conversa.'); }
}
let buscaIds = null;
const ICON = {
  dl: '<path d="M12 3v12M6 11l6 6 6-6M4 21h16"/>',
  voz: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
};
function icone(nome, tam = 16) {
  return `<svg viewBox="0 0 24 24" style="width:${tam}px;height:${tam}px">${ICON[nome]}</svg>`;
}
function itemConv(c, v) {
  const d = document.createElement('div'); d.className = 'conv'; d.dataset.id = c.id;
  const pt = document.createElement('i'); pt.className = 'pt'; pt.title = 'resposta nova';
  if (c.id !== convId && v[c.id] !== undefined && c.atualizado > v[c.id]) pt.classList.add('on');
  d.appendChild(pt);
  const t = document.createElement('span'); t.className = 't';
  t.textContent = c.titulo;
  if (c.somente_leitura) { const s = document.createElement('small'); s.textContent = 'Telegram · só leitura'; t.appendChild(s); }
  if (c.rodando) { const r = document.createElement('small'); r.className = 'resp'; r.textContent = 'respondendo…'; t.appendChild(r); }
  d.appendChild(t);
  const mais = document.createElement('button'); mais.className = 'act'; mais.title = 'Ações'; mais.textContent = '⋯';
  mais.onclick = (e) => { e.stopPropagation(); abrirFolhaConv(c); };
  d.appendChild(mais);
  d.onclick = () => openConv(c.id);
  return d;
}
// Ações da conversa (⋯): baixar sempre; tema, renomear e apagar só em conversas do app (não Telegram)
function abrirFolhaConv(c) {
  const opcoes = [{ rotulo: 'Baixar como Markdown', acao: () => {
    const a = document.createElement('a'); a.href = '/api/exportar?id=' + encodeURIComponent(c.id); a.download = ''; a.click();
  } }];
  if (!c.somente_leitura) {
    opcoes.push({ rotulo: 'Salvar na wiki', acao: () => salvarNaWiki(c) });
    opcoes.push({ rotulo: 'Tema', acao: () => escolherTema(c) });
    opcoes.push({ rotulo: 'Renomear', acao: async () => {
      const novo = prompt('Novo nome da conversa:', c.titulo);
      if (!novo || !novo.trim()) return;
      await api('/api/conversa/renomear', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ id: c.id, titulo: novo.trim() }) });
      listConvs();
    } });
    opcoes.push({ rotulo: 'Apagar', perigo: true, acao: async () => {
      if (!confirm('Apagar esta conversa? Não dá para desfazer.')) return;
      await api('/api/conversa/apagar', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ id: c.id }) });
      if (c.id === convId) newConv(false);
      listConvs();
    } });
  }
  abrirFolha(c.titulo, opcoes);
}
// Folha genérica (ações da conversa e tema): opcoes = [{ rotulo, acao, perigo }]
function abrirFolha(titulo, opcoes) {
  $('folhaTitulo').textContent = titulo;
  const box = $('folhaOpcoes');
  box.innerHTML = '';
  opcoes.forEach(o => {
    const b = document.createElement('button'); b.className = o.perigo ? 'opt perigo' : 'opt';
    b.textContent = o.rotulo;
    b.onclick = () => { fecharFolha(); o.acao(); };
    box.appendChild(b);
  });
  $('folha').classList.remove('hidden');
}
function fecharFolha() { $('folha').classList.add('hidden'); }
$('folha').onclick = (e) => { if (e.target === $('folha')) fecharFolha(); };
$('folhaFechar').onclick = fecharFolha;
// Tema da conversa: Automático = pasta '' (mesmo POST /api/conversa/pasta de antes)
function escolherTema(c) {
  abrirFolha('Tema da conversa', opcoesTema(TEMAS, c.pasta).map(o => ({
    rotulo: (o.atual ? '✓ ' : '') + o.rotulo,
    acao: async () => {
      await api('/api/conversa/pasta', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ id: c.id, pasta: o.valor }) });
      listConvs();
    }
  })));
}
// Gaveta: modo Dia/Tema (localStorage 'dento.agrupar'; padrão 'dia')
function modoAgrupar() { return localStorage.getItem('dento.agrupar') === 'tema' ? 'tema' : 'dia'; }
function aplicarAgrupar() { document.querySelectorAll('#agruparSeletor button').forEach(b => b.classList.toggle('on', b.dataset.agrupar === modoAgrupar())); }
document.querySelectorAll('#agruparSeletor button').forEach(b => b.onclick = () => { localStorage.setItem('dento.agrupar', b.dataset.agrupar); listConvs(); });
async function listConvs() {
  const box = $('convs');
  $('agruparSeletor').classList.remove('hidden');
  try {
    let items = await api('/api/conversas');
    ajustarPolling(items.some(c => c.rodando));
    const v = vistos();
    const q = $('search').value.trim().toLowerCase();
    if (q.length >= 2 && buscaIds) items = items.filter(c => buscaIds.includes(c.id));
    else if (q) items = items.filter(c => c.titulo.toLowerCase().includes(q));
    box.innerHTML = '';
    if (!items.length) { box.innerHTML = '<div class="empty">' + (q ? 'Nada encontrado.' : 'Nenhuma conversa salva ainda.') + '</div>'; return; }
    aplicarAgrupar();
    const grupos = modoAgrupar() === 'tema' ? agruparPorPasta(items) : agruparPorData(items, new Date());
    grupos.forEach(g => {
      const h = document.createElement('div'); h.className = 'grupo'; h.textContent = g.nome; box.appendChild(h);
      g.itens.forEach(c => box.appendChild(itemConv(c, v)));
    });
    markActive();
  } catch (e) { box.innerHTML = '<div class="empty">Erro ao listar conversas.</div>'; }
}

let pollTimer = null;
// enquanto alguma conversa estiver respondendo, recarrega a lista a cada 5 s
function ajustarPolling(algumRodando) {
  if (algumRodando && !pollTimer) pollTimer = setInterval(listConvs, 5000);
  else if (!algumRodando && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
// página voltou a ficar visível: recarrega a lista (o job pode ter terminado em segundo plano)
document.addEventListener('visibilitychange', () => { if (!document.hidden) listConvs(); });

// lista de arquivos enviados (com download)
async function listAnexos() {
  const box = $('convs');
  $('agruparSeletor').classList.add('hidden');
  box.innerHTML = '';
  const topo = document.createElement('button'); topo.className = 'novo'; topo.style.background = 'var(--s3)';
  topo.textContent = '← Voltar às conversas';
  topo.onclick = () => listConvs();
  box.appendChild(topo);
  try {
    const itens = await api('/api/anexos');
    if (!itens.length) { box.insertAdjacentHTML('beforeend', '<div class="empty">Nenhum arquivo enviado ainda.</div>'); return; }
    itens.forEach(a => {
      const nome = a.nome.replace(/^\d{8}-\d{6}_[0-9a-f]{6}_/, '');
      const d = document.createElement('div'); d.className = 'conv';
      const t = document.createElement('span'); t.className = 't'; t.textContent = nome;
      const s = document.createElement('small'); s.textContent = fmtSize(a.tamanho) + ' · ' + new Date(a.quando * 1000).toLocaleDateString('pt-BR');
      t.appendChild(s); d.appendChild(t);
      const l = document.createElement('a'); l.href = '/api/arquivo?n=' + encodeURIComponent(a.nome); l.download = nome; l.className = 'act';
      l.innerHTML = icone('dl'); d.appendChild(l);
      box.appendChild(d);
    });
  } catch (e) { box.insertAdjacentHTML('beforeend', '<div class="empty">Erro ao listar arquivos.</div>'); }
}

// ----- notícias -----
let noticiasDia = '', noticiasCategoria = '', noticiasBusca = '';

async function renderNoticias(container) {
  container.innerHTML = '';
  
  // Filtros
  const filtros = document.createElement('div');
  filtros.className = 'news-filters';

  try {
    const dias = await api('/api/noticias/dias');
    if (!dias || !dias.length) {
      container.insertAdjacentHTML('beforeend', '<div class="news-vazio">Nenhuma notícia salva ainda.</div>');
      return;
    }
    
    if (!noticiasDia) noticiasDia = dias[0];
    
    // Seletor de dia
    const selDia = document.createElement('select');
    dias.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
      if (d === noticiasDia) opt.selected = true;
      selDia.appendChild(opt);
    });
    selDia.onchange = () => { noticiasDia = selDia.value; loadNoticiasInto(container); };
    filtros.appendChild(selDia);

    // Chips de categoria
    const chips = document.createElement('div');
    chips.className = 'news-chips';
    const cats = ['Todas', 'Clima', 'IA', 'Política', 'Mercado'];
    cats.forEach(cat => {
      const chip = document.createElement('button');
      chip.className = 'news-chip';
      chip.textContent = cat;
      if ((cat === 'Todas' && !noticiasCategoria) || cat.toLowerCase() === noticiasCategoria) {
        chip.classList.add('on');
      }
      chip.onclick = () => {
        noticiasCategoria = cat === 'Todas' ? '' : cat.toLowerCase();
        loadNoticiasInto(container);
      };
      chips.appendChild(chip);
    });
    filtros.appendChild(chips);

    // Campo de busca
    const busca = document.createElement('input');
    busca.type = 'search';
    busca.className = 'news-search';
    busca.placeholder = 'Buscar no título, resumo ou fonte';
    busca.value = noticiasBusca;
    let buscaTimer = null;
    busca.oninput = () => {
      clearTimeout(buscaTimer);
      buscaTimer = setTimeout(() => {
        noticiasBusca = busca.value.trim();
        loadNoticiasInto(container);
      }, 300);
    };
    filtros.appendChild(busca);

    container.appendChild(filtros);
    await loadNoticiasInto(container);
  } catch (e) {
    container.insertAdjacentHTML('beforeend', '<div class="news-vazio">Erro ao carregar notícias.</div>');
  }
}

async function loadNoticiasInto(container) {
  const existente = container.querySelector('.news-list');
  if (existente) existente.remove();

  const lista = document.createElement('div');
  lista.className = 'news-list';

  try {
    const params = new URLSearchParams({ dia: noticiasDia });
    if (noticiasCategoria) params.set('cat', noticiasCategoria);
    if (noticiasBusca) params.set('q', noticiasBusca);
    
    const dados = await api('/api/noticias?' + params.toString());

    // Clima no topo
    if (dados.clima && !noticiasCategoria && !noticiasBusca) {
      const clima = document.createElement('div');
      clima.className = 'news-clima';
      const h3 = document.createElement('h3');
      h3.textContent = '☀️ Clima';
      clima.appendChild(h3);
      const resumo = document.createElement('p');
      resumo.textContent = dados.clima.resumo || '';
      clima.appendChild(resumo);
      if (dados.clima.min != null && dados.clima.max != null) {
        const temp = document.createElement('p');
        temp.textContent = `${dados.clima.min}°C - ${dados.clima.max}°C`;
        if (dados.clima.chuva) temp.textContent += ` • Chuva: ${dados.clima.chuva}mm`;
        clima.appendChild(temp);
      }
      if (dados.clima.fonte) {
        const fonte = document.createElement('small');
        fonte.textContent = dados.clima.fonte;
        clima.appendChild(fonte);
      }
      lista.appendChild(clima);
    }

    // Itens de notícias
    if (!dados.itens || !dados.itens.length) {
      lista.insertAdjacentHTML('beforeend', '<div class="news-vazio">Nenhuma notícia encontrada para este dia.</div>');
    } else {
      dados.itens.forEach(item => {
        const card = document.createElement('div');
        card.className = 'news-card';
        if (item.categoria) {
          const tag = document.createElement('div'); tag.className = 'news-tag'; tag.textContent = item.categoria;
          card.appendChild(tag);
        }
        const h3 = document.createElement('h3');
        h3.textContent = item.titulo || '';
        card.appendChild(h3);
        const resumo = document.createElement('p');
        resumo.textContent = item.resumo || '';
        card.appendChild(resumo);
        const rodape = document.createElement('div');
        rodape.className = 'news-meta';
        const quando = Date.parse(item.publicado);
        rodape.textContent = [item.fonte, isNaN(quando) ? '' : rotuloDia(quando) + ' ' + hora(quando)].filter(Boolean).join(' · ');
        if (item.url) {
          rodape.textContent += ' • ';
          const link = document.createElement('a');
          link.href = item.url;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = 'Ver notícia';
          rodape.appendChild(link);
        }
        card.appendChild(rodape);
        
        lista.appendChild(card);
      });
    }

    container.appendChild(lista);
  } catch (e) {
    lista.innerHTML = '<div class="news-vazio">Erro ao carregar notícias: ' + (e.message || 'erro desconhecido') + '</div>';
    container.appendChild(lista);
  }
}
function markActive() { document.querySelectorAll('.conv').forEach(el => el.classList.toggle('on', el.dataset.id === convId)); }
function newConv(close = true) {
  soltarConversaAtual();
  convId = newId(); localStorage.setItem('convId', convId); messages = []; contexto = ''; resumo = ''; corte = 0; renderAll(); markActive(); setReadOnly(false); restoreDraft();
  showChat();
  if (close) closeSide();
}
const TELAS = ['home', 'chat', 'agenda', 'financas', 'noticias', 'investimentos'];  // só uma tela visível por vez
function mostrarTela(nome) { TELAS.forEach(t => $(t).classList.toggle('hidden', t !== nome)); }
function showHome() { closeSide(); mostrarTela('home'); renderRecentes(); carregarClima(); }
// Início: Recentes com "Mostrar mais" (3 primeiras, ou todas quando expandido); tocar abre a conversa; sem conversas, a seção fica oculta
let recentesOrdenadas = [], recentesExpandido = false;
async function renderRecentes() {
  recentesExpandido = false;
  try {
    recentesOrdenadas = ordenarRecentes(await api('/api/conversas'));
  } catch (e) { $('homeRecentes').classList.add('hidden'); return; }
  desenharRecentes();
}
function desenharRecentes() {
  const box = $('homeRecentesLista');
  $('homeRecentes').classList.toggle('hidden', !recentesOrdenadas.length);
  box.innerHTML = '';
  recentesVisiveis(recentesOrdenadas, recentesExpandido).forEach(c => {
    const ms = msDeAtualizado(c.atualizado);
    const linha = document.createElement('div'); linha.className = 'recente';
    const texto = document.createElement('div');
    const titulo = document.createElement('span'); titulo.textContent = c.titulo;
    const quando = document.createElement('small'); quando.textContent = rotuloDia(ms) + ' · ' + hora(ms);
    texto.appendChild(titulo); texto.appendChild(quando);
    const seta = document.createElement('span'); seta.className = 'seta'; seta.textContent = '›';
    linha.appendChild(texto); linha.appendChild(seta);
    linha.onclick = () => openConv(c.id);
    box.appendChild(linha);
  });
  const botao = $('homeMostrarMais');
  botao.classList.toggle('hidden', recentesOrdenadas.length <= LIMITE_RECENTES);
  botao.textContent = recentesExpandido ? 'Mostrar menos' : 'Mostrar mais';
}
$('homeMostrarMais').onclick = () => { recentesExpandido = !recentesExpandido; desenharRecentes(); };
function showChat() { mostrarTela('chat'); }
function openSide() { $('side').classList.add('open'); $('ovl').classList.remove('hidden'); listConvs(); }
function closeSide() { $('side').classList.remove('open'); $('ovl').classList.add('hidden'); }
$('menuBtn').onclick = openSide;
$('closeSide').onclick = closeSide;
$('ovl').onclick = closeSide;
$('inicioBtn').onclick = () => showHome();
$('novaConvBtn').onclick = () => { newConv(false); closeSide(); };
document.querySelectorAll('.home-chip').forEach(b => b.onclick = () => {
  const campo = document.querySelector('#entradaHome .entrada-texto');
  campo.value = b.textContent; ajustarAltura(campo); campo.focus();
});
$('homeNovaBtn').onclick = () => newConv(false);
$('chatNovaBtn').onclick = () => newConv(false);
['chatInicioBtn', 'agendaInicioBtn', 'financasInicioBtn', 'noticiasInicioBtn'].forEach(id => $(id).onclick = showHome);
// Barra de nova conversa (Home, Agenda, Finanças, Notícias): uma ligação para as 4 barras
function abrirNovaComTexto(texto) { newConv(false); $('text').value = texto; autoGrow(); }
document.querySelectorAll('.entrada').forEach(barra => {
  const campo = barra.querySelector('.entrada-texto');
  const enviar = () => {
    const t = campo.value.trim();
    if (!t && !pendings.length) return;  // vazio não troca de conversa
    abrirNovaComTexto(t); campo.value = ''; sendMessage();
  };
  barra.querySelector('.entrada-enviar').onclick = enviar;
  campo.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); enviar(); } });
  campo.addEventListener('input', () => ajustarAltura(campo));
  barra.querySelector('.entrada-mais').onclick = () => { abrirNovaComTexto(campo.value); campo.value = ''; $('pick').click(); };
  barra.querySelector('.entrada-mic').onclick = () => { abrirNovaComTexto(campo.value); campo.value = ''; $('mic').click(); };
});
$('homeAgenda').onclick = showAgenda;
$('homeNoticias').onclick = showNoticias;
$('anexosBtn').onclick = () => listAnexos();

// ----- compactar: resume a conversa in-place (mesmo chat, contexto resumido) -----
async function compactar() {
  if (busy || readOnly) return;
  closeSide();
  if (!messages.length) { sysMsg('Não há conversa para compactar.'); return; }
  if (!confirm('Compactar conversa atual? O contexto anterior será resumido, mas as mensagens continuam visíveis.')) return;
  setBusy(true);
  setReadOnly(true);
  sysMsg('Resumindo a conversa…');
  let texto = messages.map(m => (m.role === 'me' ? 'Danilo: ' : 'Dento: ') + (m.text || '')).join('\n\n');
  if (texto.length > 60000) texto = texto.slice(-60000);
  try {
    const d = await api('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Resuma esta conversa em português, em no máximo 25 linhas. Inclua: o que foi decidido, código, arquivos e repositórios citados, pendências e o estado atual do trabalho. Responda só com o resumo.\n\n' + texto,
        session: 'resumo-' + newId(), model: 'claude-haiku-5-5' }) });
    resumo = d.resposta;
    corte = messages.length;
    await saveConv(convId, messages, contexto, resumo, corte);
    renderAll();
    sysMsg('Conversa compactada. Mesmo chat, contexto resumido.');
  } catch (e) {
    sysMsg('Não consegui resumir: ' + e.message);
  } finally { setBusy(false); setReadOnly(false); }
}
$('compactBtn').onclick = compactar;

// ----- terminal do servidor: tela cheia, pede usuário e senha do Ubuntu dentro dele -----
$('homeTerm').onclick = () => {
  closeSide();
  let ov = document.getElementById('termOv');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'termOv';
    ov.style.cssText = 'position:fixed;inset:0;z-index:999;background:#000;display:flex;flex-direction:column;height:100vh;height:100dvh;overflow:hidden';
    ov.innerHTML = '<div style="display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top)) 10px 8px;background:var(--s1);color:var(--tx);flex:none"><button id="termFechar" style="background:var(--s3);color:var(--tx);border:0;border-radius:8px;padding:8px 12px;white-space:nowrap">&larr; Voltar</button><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Terminal do servidor</span></div><iframe src="https://' + location.hostname + ':7443/" style="flex:1;min-height:0;border:0;width:100%;display:block"></iframe>';
    document.body.appendChild(ov);
    document.getElementById('termFechar').onclick = () => { ov.remove(); };
  }
};
let buscaTimer = null;
$('search').addEventListener('input', () => {
  clearTimeout(buscaTimer);
  buscaTimer = setTimeout(async () => {
    const q = $('search').value.trim();
    buscaIds = null;
    if (q.length >= 2) { try { buscaIds = await api('/api/busca?q=' + encodeURIComponent(q)); } catch (e) {} }
    listConvs();
  }, 250);
});

// ----- ir para o fim -----
function atualizaBotaoFim() {
  const b = $('toBottom');
  b.style.bottom = ($('composerWrap').offsetHeight + 12) + 'px';
  b.classList.toggle('hidden', nearBottom());
}
log.addEventListener('scroll', atualizaBotaoFim);
$('toBottom').onclick = () => scroll(true);
window.addEventListener('resize', atualizaBotaoFim);

// ----- modelo -----
function renderModelMenu() {
  const m = $('modelMenu'); m.innerHTML = '<div class="sub">Modelo desta resposta</div>';
  Object.entries(MODELS).forEach(([id, nome]) => {
    const b = document.createElement('button'); b.className = 'opt';
    b.innerHTML = '<span></span><span class="ok"></span>';
    b.firstChild.textContent = nome;
    if (id === model) b.lastChild.textContent = '✓';
    b.onclick = () => { model = id; localStorage.setItem('modelo', id); $('modelName').textContent = nome; closeMenus(); };
    m.appendChild(b);
  });
}
$('modelBtn').onclick = (e) => {
  e.stopPropagation();
  const aberto = !$('modelMenu').classList.contains('hidden');
  closeMenus();
  if (!aberto) { renderModelMenu(); $('modelMenu').classList.remove('hidden'); }
};
$('modelName').textContent = MODELS[model] || 'Opus 5.5';
// sem escolha salva neste aparelho, segue o modelo padrão configurado em Personalizar
if (!localStorage.getItem('modelo')) api('/api/harness').then(h => { if (MODELS[h.modelo_padrao]) { model = h.modelo_padrao; $('modelName').textContent = MODELS[model]; } }).catch(() => {});

// ----- uso do plano -----
function winRow(j) {
  const d = document.createElement('div'); d.className = 'win';
  const cls = j.usado >= 85 ? 'hot' : j.usado >= 60 ? 'warn' : '';
  d.innerHTML = `<div class="top"><span></span><small></small></div><div class="track"><i class="${cls}"></i></div><div class="reset"></div>`;
  d.querySelector('.top span').textContent = j.nome;
  d.querySelector('.top small').textContent = j.usado + '% usado';
  d.querySelector('i').style.width = Math.min(100, j.usado) + '%';
  d.querySelector('.reset').textContent = 'reinicia em ' + j.reinicia + ' (' + j.quando + ')';
  return d;
}
async function refreshUsage() {
  try {
    const u = await api('/api/uso');
    const j = u.janelas || [];
    const sessao = j.find(x => /session|sess[aã]o|5/i.test(x.nome)) || j[0];
    $('usageTxt').textContent = sessao ? 'uso ' + sessao.usado + '%' : 'uso ?';
    const p = $('usagePanel'); p.innerHTML = '<div class="sub">Uso do plano · atualizado ' + (u.atualizado || '') + '</div>';
    if (!j.length) p.insertAdjacentHTML('beforeend', '<div class="win">Não consegui ler o uso agora.</div>');
    j.forEach(x => p.appendChild(winRow(x)));
  } catch (e) { $('usageTxt').textContent = 'uso ?'; }
}
$('usageBtn').onclick = async (e) => {
  e.stopPropagation();
  const aberto = !$('usagePanel').classList.contains('hidden');
  closeMenus();
  if (aberto) return;
  const p = $('usagePanel'); p.innerHTML = '<div class="win">carregando…</div>'; p.classList.remove('hidden');
  await refreshUsage();
};
setInterval(refreshUsage, 120000);

// ----- enviar: resposta em partes com botão de parar. Se a conversa já está respondendo, o servidor
// enfileira a mensagem (202): ela aparece com 'na fila' e é respondida quando a atual terminar.
async function sendMessage() {
  if (readOnly) return;
  const text = $('text').value.trim();
  if (!text && !pendings.length) return;
  const atts = pendings.slice(); pendings = []; showChip();
  $('text').value = ''; autoGrow(); localStorage.removeItem('rascunho:' + convId);
  const id = convId, lista = messages, ctxEnvio = contexto;
  const corrida = { lista, ctx: ctxEnvio, ctrl: new AbortController(), trocada: false, conectado: false };
  if (window.Notification && Notification.permission === 'default') Notification.requestPermission().then(ativarPush);
  const reply = { role: 'bot', text: '', t: Date.now() };  // entra na lista quando o servidor começa a responder
  let registrada = false, naFila = false, textoEl = null, avisoEl = null, mine = null;

  // Abre a conexão (POST ou acompanhar); null quando o servidor enfileirou a mensagem (202)
  async function abrir(url, corpo) {
    const res = await fetch(url, corpo ? { method: 'POST', credentials: 'same-origin', signal: corrida.ctrl.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }
      : { credentials: 'same-origin', signal: corrida.ctrl.signal });
    corrida.conectado = true;
    if (corrida.trocada) corrida.ctrl.abort();  // trocada enquanto conectava: fecha o corpo; o job segue no servidor
    if (res.status === 202) return null;
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.erro || ('erro ' + res.status)); }
    return res;
  }
  // Primeira resposta do servidor: a conversa passa a estar 'em curso' e a resposta entra na lista
  function registrar() {
    registrada = true;
    emCurso.set(id, corrida);
    lista.push(reply);
    if (convId === id) { renderAll(); textoEl = bolhaDoBot(); if (textoEl) textoEl.classList.add('cursor'); }
    scroll(true);
    showActivity('Respondendo...');
  }
  // Lê o SSE e vai desenhando os pedaços; true quando chega 'fim'
  async function lerStream(res) {
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) return false;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const bloco = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!bloco.startsWith('data:')) continue;
        const d = JSON.parse(bloco.slice(5));
        if (d.erro) throw new Error(d.erro);
        if (d.d) {
          reply.text += d.d;
          if (convId === id && !corrida.trocada) {
            if (!textoEl || !textoEl.isConnected) { renderAll(); textoEl = bolhaDoBot(); if (textoEl) textoEl.classList.add('cursor'); }
            if (textoEl) { textoEl.firstChild ? textoEl.firstChild.textContent = reply.text : textoEl.appendChild(document.createTextNode(reply.text)); }
            scroll();
          }
        }
        if (d.fim) return true;
      }
    }
  }

  try {
    const notas = [];
    for (const a of atts.filter(a => a.kind === 'file')) {
      const up = await api('/api/upload', { method: 'POST', headers: { 'X-Filename': encodeURIComponent(a.name), 'Content-Type': 'application/octet-stream' }, body: a.file });
      notas.push(`[Arquivo anexado no servidor: ${up.caminho}]`);
    }
    const imagens = atts.filter(a => a.kind === 'image').map(a => a.dataUrl);
    const message = [text, ...notas].filter(Boolean).join('\n');
    mine = { role: 'me', text: message, imgs: imagens, t: Date.now(),
      files: atts.filter(a => a.kind === 'file').map(a => ({ name: a.name, size: a.size })) };
    lista.push(mine);
    if (convId === id) renderAll();
    scroll(true);

    // Primeira tentativa: POST /api/chat; depois, reconexão com /api/chat/acompanhar
    const corpoEnvio = { message: ctxEnvio ? `[Contexto da conversa anterior, para referência:\n${ctxEnvio}\n]\n\n${message}` : message,
      images: imagens, session: id, model, stream: true };
    let tentativa = 0, backoff = 1000;
    while (true) {
      try {
        // Remover aviso de reconexão se houver
        if (avisoEl) { avisoEl.remove(); avisoEl = null; }
        const res = tentativa === 0
          ? await abrir('/api/chat', corpoEnvio)
          : await abrir('/api/chat/acompanhar?id=' + encodeURIComponent(id) + '&desde=' + reply.text.length);
        if (!res) { naFila = true; break; }
        if (!registrada) registrar();
        if (await lerStream(res)) break;
        throw new Error('conexão encerrada antes do fim');
      } catch (e) {
        if (e.name === 'AbortError' || corrida.trocada) throw e;  // parar ou conversa trocada: não reconectar
        // Erro de rede: reconectar com backoff
        tentativa++;
        if (convId === id) {
          if (!avisoEl) {
            avisoEl = document.createElement('small');
            avisoEl.textContent = 'conexão caiu, recuperando…';
            avisoEl.style.cssText = 'display:block;margin-top:4px;color:#888;font-size:12px';
            if (textoEl && textoEl.parentNode) textoEl.parentNode.appendChild(avisoEl);
          }
        }
        await new Promise(ok => setTimeout(ok, Math.min(backoff, 30000)));
        backoff *= 2;
      }
    }

    if (naFila) { mine.na_fila = true; return; }  // a resposta vem quando a atual terminar (finally reacopla)
    if (!reply.text) { reply.text = 'Sem resposta.'; }
    corrida.ctx = '';

    // Recarregar a conversa do servidor para garantir consistência
    if (!corrida.trocada && convId === id) {
      try {
        const d = await api('/api/conversa?id=' + encodeURIComponent(id));
        marcarVisto(d);
        if (d.mensagens && d.mensagens.length) {
          messages.length = 0;
          messages.push(...d.mensagens);
          contexto = d.contexto || corrida.ctx;
        }
      } catch (e) { /* ignora se não conseguir recarregar */ }
    }
  } catch (e) {
    if (corrida.trocada) { if (convId === id) openConv(id); return; }  // o job segue no servidor; se voltou para cá, reabre e reacopla
    if (avisoEl) avisoEl.remove();
    if (e.name === 'AbortError') {
      // Não alterar reply.text aqui; o servidor vai salvar "[resposta interrompida]"
      // Recarregar a conversa do servidor para pegar a versão salva
      if (convId === id) {
        try {
          const d = await api('/api/conversa?id=' + encodeURIComponent(id));
          if (d.mensagens && d.mensagens.length) {
            messages.length = 0;
            messages.push(...d.mensagens);
            contexto = d.contexto || corrida.ctx;
          }
        } catch (err) { 
          // Se não conseguir recarregar, usa o fallback antigo
          reply.text = (reply.text ? reply.text + '\n\n' : '') + '[resposta interrompida]';
        }
      }
    } else if (registrada) {
      reply.text = 'Erro: ' + e.message; reply.err = true;
    } else {
      sysMsg('Não consegui enviar: ' + e.message);
    }
  } finally {
    hideActivity();
    if (emCurso.get(id) === corrida) emCurso.delete(id);
    if (corrida.trocada) return;  // trocada: não mexe na tela nem notifica
    if (convId === id) contexto = corrida.ctx;
    if (convId === id) renderAll();
    if (convId === id && lista.length === 40) sysMsg('Conversa longa: use "Compactar conversa atual" no menu para gastar menos tokens.');
    setBusy(emCurso.has(convId));
    scroll(true);
    if (registrada) {
      // avisa quando o app está em segundo plano
      if (document.hidden && !reply.err && window.AndroidBridge) {
        AndroidBridge.avisar('Dento respondeu', (reply.text || '').slice(0, 120));
      } else if (document.hidden && !reply.err && window.Notification && Notification.permission === 'granted') {
        navigator.serviceWorker.ready.then(reg => reg.showNotification('Dento respondeu', {
          body: (reply.text || '').slice(0, 120), tag: 'dento', icon: '/dento.jpg', badge: '/dento.jpg', data: { url: '/?conv=' + encodeURIComponent(id) } })).catch(() => {});
      }
      if (navigator.vibrate) navigator.vibrate(120);
    }
    reacoplarSeRodando(id);  // a próxima mensagem da fila pode já ter começado
  }
}
$('send').onclick = async () => {
  // Com o campo vazio o botão é 'parar' (só na conversa aberta); com texto ou anexo, envia (entra na fila se preciso)
  const vazio = !$('text').value.trim() && !pendings.length;
  if (busy && vazio) {
    const id = convId, c = emCurso.get(id);
    if (c && c.ctrl) {
      // Pede ao servidor que pare o job desta conversa; depois fecha o stream local
      try { await api('/api/chat/parar', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ id }) }); } catch (e) {}
      c.ctrl.abort();
    }
  } else sendMessage();
};

// ----- reconexão automática -----
async function reacoplarJob(id) {
  if (emCurso.has(id)) return;  // já está em andamento
  const lista = messages, ctx = contexto;
  const corrida = { lista, ctx, ctrl: null, trocada: false, conectado: false };
  emCurso.set(id, corrida);
  setBusy(true);
  
  // A resposta em geração fica logo depois da última pergunta que não está na fila
  const ultimaPergunta = lista.map(m => m.role === 'me' && !m.na_fila).lastIndexOf(true);
  let reply = lista[ultimaPergunta + 1];
  if (!reply || reply.role !== 'bot') {
    reply = { role: 'bot', text: '', t: Date.now() };
    lista.splice(ultimaPergunta + 1, 0, reply);
  }
  
  if (convId === id) renderAll();
  let textoEl = bolhaDoBot();
  if (textoEl) textoEl.classList.add('cursor');
  scroll(true);
  
  const ctrl = new AbortController();
  corrida.ctrl = ctrl;
  
  try {
    const res = await fetch('/api/chat/acompanhar?id=' + encodeURIComponent(id) + '&desde=' + reply.text.length, 
      { credentials: 'same-origin', signal: ctrl.signal });
    corrida.conectado = true;
    if (corrida.trocada) ctrl.abort();
    if (!res.ok) throw new Error('erro ' + res.status);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '', terminou = false;
    while (!terminou) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const bloco = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!bloco.startsWith('data:')) continue;
        const d = JSON.parse(bloco.slice(5));
        if (d.semjob) { terminou = true; break; }  // job não existe mais
        if (d.d) {
          reply.text += d.d;
          if (convId === id && !corrida.trocada) {
            if (!textoEl || !textoEl.isConnected) { renderAll(); textoEl = bolhaDoBot(); if (textoEl) textoEl.classList.add('cursor'); }
            if (textoEl) { textoEl.firstChild ? textoEl.firstChild.textContent = reply.text : textoEl.appendChild(document.createTextNode(reply.text)); }
            scroll();
          }
        }
        if (d.fim) { terminou = true; break; }
        if (d.erro) { reply.text += '\nErro: ' + d.erro; reply.err = true; terminou = true; break; }
      }
    }
    
    // Recarregar do servidor para consistência
    if (!corrida.trocada && convId === id) {
      try {
        const updatedConv = await api('/api/conversa?id=' + encodeURIComponent(id));
        marcarVisto(updatedConv);
        if (updatedConv.mensagens) {
          messages.length = 0;
          messages.push(...updatedConv.mensagens);
          contexto = updatedConv.contexto || ctx;
        }
      } catch (e) { /* ignora */ }
    }
  } catch (e) {
    if (corrida.trocada) { if (convId === id) openConv(id); return; }
    if (e.name !== 'AbortError') {
      // Recarregar do servidor em caso de erro
      try {
        const updatedConv = await api('/api/conversa?id=' + encodeURIComponent(id));
        if (updatedConv.mensagens) {
          messages.length = 0;
          messages.push(...updatedConv.mensagens);
          contexto = updatedConv.contexto || ctx;
        }
      } catch (err) { /* ignora */ }
    }
  } finally {
    if (emCurso.get(id) === corrida) emCurso.delete(id);
    if (corrida.trocada) return;
    if (convId === id) renderAll();
    setBusy(emCurso.has(convId));
    scroll(true);
    reacoplarSeRodando(id);
  }
}

// Depois de uma resposta, a próxima mensagem da fila pode já ter começado no servidor: reacopla a ela
async function reacoplarSeRodando(id) {
  await new Promise(ok => setTimeout(ok, 300));  // pausa: o servidor pode ainda estar finalizando a resposta anterior
  if (convId !== id || emCurso.has(id)) return;
  try {
    const d = await api('/api/conversa?id=' + encodeURIComponent(id));
    if (convId !== id || emCurso.has(id)) return;  // enquanto isso algo começou aqui: não mexe
    if (d.mensagens) { messages.length = 0; messages.push(...d.mensagens); contexto = d.contexto || ''; renderAll(); }
    if (d.rodando) reacoplarJob(id);
  } catch (e) { /* ignora */ }
}

// Reconectar quando a página volta a ficar visível
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && convId) {
    try {
      const d = await api('/api/conversa?id=' + encodeURIComponent(convId));
      if (!d.rodando) marcarVisto(d);
      if (d.rodando && !emCurso.has(convId)) {
        reacoplarJob(convId);
      } else if (!d.rodando && !emCurso.has(convId)) {
        // Recarregar a conversa para mostrar resposta que terminou enquanto app estava fechado
        if (d.mensagens) {
          messages.length = 0;
          messages.push(...d.mensagens);
          contexto = d.contexto || '';
          renderAll();
        }
      }
    } catch (e) { /* ignora */ }
  }
});

// Enter: no computador envia; no celular quebra linha (como o WhatsApp).
$('text').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); sendMessage(); }
});
function ajustarAltura(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; }
function autoGrow() { ajustarAltura($('text')); syncClearText(); atualizaBotaoEnviar(); }
$('text').addEventListener('input', () => { autoGrow(); saveDraft(); });
// rascunho: o texto digitado fica salvo por conversa, mesmo se o app fechar
function saveDraft() { localStorage.setItem('rascunho:' + convId, $('text').value); }
function restoreDraft() { $('text').value = localStorage.getItem('rascunho:' + convId) || ''; autoGrow(); }

// ----- anexos -----
function showChip() {
  atualizaBotaoEnviar();
  const c = $('chip'), list = $('chipList');
  list.innerHTML = '';
  if (!pendings.length) { c.classList.remove('on'); return; }
  $('rmChip').textContent = pendings.length > 1 ? `Limpar anexos (${pendings.length})` : 'Limpar anexo';
  pendings.forEach((a, idx) => {
    const item = document.createElement('div'); item.className = 'chipItem';
    if (a.kind === 'image') { const im = document.createElement('img'); im.src = a.dataUrl; item.appendChild(im); }
    const nm = document.createElement('span'); nm.className = 'name';
    nm.textContent = a.kind === 'image' ? 'imagem ' + (idx + 1) : a.name + ' · ' + fmtSize(a.size);
    item.appendChild(nm);
    const x = document.createElement('button'); x.title = 'Remover';
    x.innerHTML = '<svg viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    x.onclick = () => { pendings.splice(idx, 1); showChip(); };
    item.appendChild(x);
    list.appendChild(item);
  });
  c.classList.add('on');
  atualizaBotaoFim();
}
$('rmChip').onclick = () => {
  if (!pendings.length) return;
  const n = pendings.length;
  if (!confirm(n > 1 ? `Remover os ${n} anexos?` : 'Remover o anexo?')) return;
  pendings = []; showChip();
};
function syncClearText() { $('clearText').classList.toggle('hidden', !$('text').value); }
$('clearText').onclick = () => {
  if (!$('text').value) return;
  if (!confirm('Apagar o texto digitado?')) return;
  $('text').value = ''; autoGrow(); $('text').focus();
};

function takeFile(f) {
  if (!f) return Promise.resolve();
  if (pendings.length >= 30) { sysMsg('No máximo 30 anexos por mensagem.'); return Promise.resolve(); }
  if (f.type.startsWith('image/')) {
    return new Promise((ok) => {
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => {
        const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        pendings.push({ kind: 'image', dataUrl: c.toDataURL('image/jpeg', 0.85) });
        URL.revokeObjectURL(url); showChip(); ok();
      };
      img.onerror = () => { sysMsg('Não consegui abrir a imagem ' + f.name + '.'); ok(); };
      img.src = url;
    });
  }
  if (f.size > 25 * 1024 * 1024) { sysMsg(f.name + ' passa de 25 MB.'); return Promise.resolve(); }
  pendings.push({ kind: 'file', file: f, name: f.name, size: f.size });
  showChip();
  return Promise.resolve();
}
async function takeFiles(list) { for (const f of Array.from(list || [])) await takeFile(f); }
$('pick').onclick = (e) => { e.stopPropagation(); $('attachMenu').classList.toggle('hidden'); };
// no APK, o próprio app abre o seletor e devolve os arquivos; no navegador, usa o input normal
let tirandoFotos = false;
function pedirAnexo(tipo, inputId) {
  closeMenus();
  tirandoFotos = tipo === 'camera';
  if (window.AndroidBridge && AndroidBridge.escolher) AndroidBridge.escolher(tipo);
  else $(inputId).click();
}
window.recebeAnexos = async function (lista) {
  const arquivos = lista.map(o => new File([Uint8Array.from(atob(o.b64), c => c.charCodeAt(0))], o.nome, { type: o.tipo }));
  await takeFiles(arquivos);
  // no modo câmera, pergunta se quer tirar outra; a foto já está na lista de anexos
  if (tirandoFotos) {
    if (confirm(`Foto adicionada (${pendings.length} anexo(s)). Tirar outra?`)) AndroidBridge.escolher('camera');
    else tirandoFotos = false;
  }
};
$('optGal').onclick = () => pedirAnexo('galeria', 'fGal');
$('optCam').onclick = () => pedirAnexo('camera', 'fCam');
$('optArq').onclick = () => pedirAnexo('arquivo', 'fArq');
['fGal', 'fCam', 'fArq'].forEach(id => $(id).onchange = () => { const lista = Array.from($(id).files); $(id).value = ''; takeFiles(lista); });
document.addEventListener('click', (e) => { if (!e.target.closest('.menu') && !e.target.closest('.pill')) closeMenus(); });

// ----- áudio: prévia ao vivo (navegador) + transcrição final (servidor) -----
function showRec(on) { $('recBar').classList.toggle('on', on); $('composer').classList.toggle('hidden', on); }
// no APK, a gravação é feita pelo Android (o WebView não abre o microfone)
let nativo = false;
window.erroAudio = (msg) => { nativo = false; clearInterval(timer); showRec(false); sysMsg(msg); };
window.recebeAudio = async (b64) => {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const blob = new Blob([bin], { type: 'audio/mp4' });
  setBusy(true);
  $('text').placeholder = 'transcrevendo…';
  try {
    const d = await api('/api/stt', { method: 'POST', headers: { 'Content-Type': 'audio/mp4' }, body: blob });
    if (d.texto) { $('text').value = d.texto; autoGrow(); $('text').focus(); }
    else sysMsg('Não entendi nada nesse áudio.');
  } catch (e) { sysMsg('Erro na transcrição: ' + e.message); }
  finally { $('text').placeholder = 'Mensagem para o Dento'; setBusy(false); }
};
$('mic').onclick = async () => {
  if (window.AndroidBridge && AndroidBridge.gravarInicio) {
    nativo = true;
    showRec(true);
    t0 = Date.now(); $('recTime').textContent = 'Gravando 0:00';
    clearInterval(timer);
    timer = setInterval(() => { $('recTime').textContent = 'Gravando ' + fmtTime(Math.floor((Date.now() - t0) / 1000)); }, 250);
    AndroidBridge.gravarInicio();
    return;
  }
  if (!navigator.mediaDevices || !window.MediaRecorder) { sysMsg('Este navegador não suporta gravação. Use HTTPS e um navegador atualizado.'); return; }
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { sysMsg('Microfone não liberado (' + e.name + ': ' + e.message + ')'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  chunks = []; cancelled = false;
  rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = finishRecording;
  rec.start();
  liveText = '';
  if (SR) {
    sr = new SR(); sr.lang = 'pt-BR'; sr.continuous = true; sr.interimResults = true;
    sr.onresult = (ev) => {
      let interim = '';
      for (let i = 0; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) liveText += r[0].transcript + ' '; else interim += r[0].transcript;
      }
      $('live').textContent = (liveText + interim).trim() || 'ouvindo…';
    };
    sr.onerror = () => {};
    try { sr.start(); } catch (e) { sr = null; }
  }
  $('live').classList.add('on'); $('live').textContent = 'ouvindo…';
  showRec(true);
  t0 = Date.now(); $('recTime').textContent = 'Gravando 0:00';
  timer = setInterval(() => { $('recTime').textContent = 'Gravando ' + fmtTime(Math.floor((Date.now() - t0) / 1000)); }, 250);
};
function stopRec(cancel) {
  if (!rec || rec.state !== 'recording') return;
  cancelled = cancel; clearInterval(timer);
  if (sr) { try { sr.stop(); } catch (e) {} }
  rec.stop();
}
$('recStop').onclick = () => {
  if (nativo) { nativo = false; clearInterval(timer); showRec(false); AndroidBridge.gravarFim(false); }
  else stopRec(false);
};
$('recCancel').onclick = () => {
  if (nativo) { nativo = false; clearInterval(timer); showRec(false); AndroidBridge.gravarFim(true); }
  else stopRec(true);
};
async function finishRecording() {
  stream.getTracks().forEach(t => t.stop());
  showRec(false);
  $('live').classList.remove('on'); $('live').textContent = '';
  if (cancelled) return;
  const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
  if (blob.size < 1000) { sysMsg('Áudio muito curto.'); return; }
  setBusy(true);
  $('text').placeholder = 'transcrevendo…';
  try {
    const d = await api('/api/stt', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
    if (d.texto) { $('text').value = d.texto; autoGrow(); $('text').focus(); }
    else sysMsg('Não entendi nada nesse áudio.');
  } catch (e) { sysMsg('Erro na transcrição: ' + e.message); }
  finally { $('text').placeholder = 'Mensagem para o Dento'; setBusy(false); }
}
// Handler de clique no header do painel de atividade
const activityPanel = $('activity');
if (activityPanel) {
  const actHeader = activityPanel.querySelector('.activity-header');
  if (actHeader) {
    actHeader.onclick = function() {
      const body = activityPanel.querySelector('.activity-body');
      body.classList.toggle('hidden');
      this.classList.toggle('collapsed');
    };
  }
}


// ----- início -----
async function start() {
  renderAll();
  listConvs();
  const qs = new URLSearchParams(location.search);
  if (qs.get('novo')) { newConv(false); history.replaceState(null, '', '/'); }
  else if (qs.get('conv')) { openConv(qs.get('conv')); history.replaceState(null, '', '/'); }
  else if (qs.get('tela') === 'agenda') { showHome(); showAgenda(); history.replaceState(null, '', '/'); }
  else showHome();
  restoreDraft();
  refreshUsage();
  atualizaBotaoFim();
}
start();
// Web Push: cria (ou reaproveita) a inscrição e envia ao servidor. Só roda com permissão 'granted'.
async function ativarPush() {
  if (!('PushManager' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { public_key } = await (await fetch('/api/push/vapid-public-key', { credentials: 'same-origin' })).json();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(public_key) });
    }
    await fetch('/api/push/subscribe', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() })
    });
  } catch (err) { console.error('Web Push:', err); }
}
function urlBase64ToUint8Array(b64) {
  const padding = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('/sw.js'); ativarPush(); }

// ----- Agenda -----
let agendaView = 'mes';  // 'dia', 'mes', 'lista'
let agendaData = new Date();  // Data atual da visualização
let eventoEditando = null;  // ID do evento sendo editado (null para novo)

function showAgenda() {
  closeSide();
  $('home').classList.add('hidden');
  $('chat').classList.add('hidden');
  $('agenda').classList.remove('hidden');
  agendaData = new Date();
  renderAgenda();
}

function hideAgenda() {
  $('agenda').classList.add('hidden');
  $('home').classList.remove('hidden');
}

function showNoticias() {
  closeSide();
  $('home').classList.add('hidden');
  $('chat').classList.add('hidden');
  $('agenda').classList.add('hidden');
  $('financas').classList.add('hidden');
  $('noticias').classList.remove('hidden');
  renderNoticias($('noticiasLista'));
}

function hideNoticias() {
  $('noticias').classList.add('hidden');
  $('home').classList.remove('hidden');
}

function renderAgenda() {
  atualizarTituloAgenda();
  if (agendaView === 'mes') renderAgendaMes();
  else if (agendaView === 'lista') renderAgendaLista();
  else if (agendaView === 'dia') renderAgendaDia();
}

function atualizarTituloAgenda() {
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mesAno = meses[agendaData.getMonth()] + ' de ' + agendaData.getFullYear();
  $('agendaTitulo').textContent = agendaView === 'dia' ? agendaData.getDate() + ' de ' + mesAno : mesAno;
}
// Dia (AAAA-MM-DD) de uma data, à meia-noite local
function diaISO(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.toISOString().split('T')[0]; }
// Mês de agendaData, com as pontas dos meses vizinhos que aparecem na grade
function intervaloMes() {
  const primeiro = new Date(agendaData.getFullYear(), agendaData.getMonth(), 1);
  const ultimo = new Date(agendaData.getFullYear(), agendaData.getMonth() + 1, 0);
  const ini = new Date(primeiro); ini.setDate(ini.getDate() - primeiro.getDay());
  const fim = new Date(ultimo); fim.setDate(fim.getDate() + (6 - ultimo.getDay()));
  return { de: diaISO(ini), ate: diaISO(fim) };
}
// Eventos de um dia, por início; mesmo critério de fuso (-03:00) da grade anterior
function eventosDoDia(eventos, diaStr) {
  const diaData = new Date(diaStr + 'T00:00:00-03:00');
  const diaFim = new Date(diaStr + 'T23:59:59-03:00');
  return eventos.filter(e => new Date(e.fim) > diaData && new Date(e.inicio) <= diaFim)
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}
// Cor do marcador: Google Agenda é cinza (somente leitura)
function marcaCor(e) { return e.origem === 'google' ? 'cinza' : (e.cor || 'azul'); }
// Linha de evento (dia e lista); toque abre a edição; evento do Google não edita
function itemAgenda(e) {
  const item = document.createElement('div');
  item.className = 'agenda-item' + (e.origem === 'google' ? ' google' : '');
  const marca = document.createElement('i'); marca.className = 'marca ' + marcaCor(e); item.appendChild(marca);
  const quando = document.createElement('b'); quando.textContent = e.dia_inteiro ? 'Dia inteiro' : hora(e.inicio); item.appendChild(quando);
  const texto = document.createElement('span'); texto.textContent = e.titulo;
  if (e.local) { const local = document.createElement('small'); local.textContent = e.local; texto.appendChild(local); }
  item.appendChild(texto);
  if (e.origem !== 'google') item.onclick = () => abrirFormularioEvento(e.id);
  return item;
}

// Busca e mescla eventos locais com eventos do Google
async function buscarEventosMesclados(de, ate) {
  let eventosLocais = [];
  let eventosGoogle = [];
  
  // Buscar eventos locais
  try {
    eventosLocais = await api('/api/agenda?de=' + de + '&ate=' + ate);
  } catch (e) {
    console.error('Erro ao carregar eventos locais:', e);
  }
  
  // Buscar eventos do Google
  try {
    const resultado = await api('/api/agenda/google?inicio=' + de + '&fim=' + ate);
    if (resultado.eventos) {
      eventosGoogle = resultado.eventos;
    }
    if (resultado.erro) {
      console.warn('Aviso do Google Agenda:', resultado.erro);
    }
  } catch (e) {
    console.error('Erro ao carregar eventos do Google:', e);
  }
  
  // Mesclar eventos
  return [...eventosLocais, ...eventosGoogle];
}

// Mês: grade com marcadores coloridos; tocar num dia seleciona e mostra os eventos dele embaixo
async function renderAgendaMes() {
  const { de, ate } = intervaloMes();
  const eventos = await buscarEventosMesclados(de, ate);
  const mes = agendaData.getMonth();
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const selecionado = new Date(agendaData); selecionado.setHours(0, 0, 0, 0);
  const primeiro = new Date(agendaData.getFullYear(), mes, 1);
  const ultimo = new Date(agendaData.getFullYear(), mes + 1, 0);
  const inicio = new Date(primeiro); inicio.setDate(inicio.getDate() - primeiro.getDay());
  const fim = new Date(ultimo); fim.setDate(fim.getDate() + (6 - ultimo.getDay()));
  const container = $('agendaConteudo');
  container.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'agenda-mes';
  ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach(d => {
    const cab = document.createElement('div'); cab.className = 'agenda-dow'; cab.textContent = d; grid.appendChild(cab);
  });
  for (let dia = new Date(inicio); dia <= fim; dia.setDate(dia.getDate() + 1)) {
    const cel = document.createElement('div');
    cel.className = 'agenda-mes-dia';
    if (dia.getMonth() !== mes) cel.classList.add('outro');
    if (dia.getTime() === hoje.getTime()) cel.classList.add('hoje');
    if (dia.getTime() === selecionado.getTime()) cel.classList.add('sel');
    cel.appendChild(document.createTextNode(String(dia.getDate())));
    const marcas = document.createElement('div'); marcas.className = 'marcas';
    eventosDoDia(eventos, diaISO(dia)).slice(0, 3).forEach(e => {
      const m = document.createElement('i'); m.className = 'marca ' + marcaCor(e); marcas.appendChild(m);
    });
    cel.appendChild(marcas);
    const alvo = new Date(dia);
    cel.onclick = () => { agendaData = alvo; renderAgenda(); };
    grid.appendChild(cel);
  }
  container.appendChild(grid);
  const painel = document.createElement('div'); painel.className = 'agenda-dia-sel';
  const titulo = document.createElement('h4');
  const diaPorExtenso = selecionado.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  titulo.textContent = diaPorExtenso.charAt(0).toUpperCase() + diaPorExtenso.slice(1);
  painel.appendChild(titulo);
  const novo = document.createElement('button'); novo.className = 'agenda-novo'; novo.textContent = '+ Novo evento';
  novo.onclick = () => abrirFormularioEvento(null, diaISO(selecionado));
  painel.appendChild(novo);
  const doDia = eventosDoDia(eventos, diaISO(selecionado));
  if (!doDia.length) painel.insertAdjacentHTML('beforeend', '<div class="agenda-vazio">Nenhum evento neste dia.</div>');
  doDia.forEach(e => painel.appendChild(itemAgenda(e)));
  container.appendChild(painel);
}
// Lista: eventos do mês agrupados por dia, mesma fonte da grade
async function renderAgendaLista() {
  const { de, ate } = intervaloMes();
  const eventos = await buscarEventosMesclados(de, ate);
  const container = $('agendaConteudo');
  container.innerHTML = '';
  const novo = document.createElement('button'); novo.className = 'agenda-novo'; novo.textContent = '+ Novo evento';
  novo.onclick = () => abrirFormularioEvento(null, diaISO(agendaData));
  container.appendChild(novo);
  const ano = agendaData.getFullYear(), mes = agendaData.getMonth();
  let algum = false;
  for (let n = 1; n <= new Date(ano, mes + 1, 0).getDate(); n++) {
    const dia = new Date(ano, mes, n);
    const doDia = eventosDoDia(eventos, diaISO(dia));
    if (!doDia.length) continue;
    algum = true;
    const titulo = document.createElement('h5'); titulo.className = 'agenda-dia-titulo';
    titulo.textContent = dia.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    container.appendChild(titulo);
    doDia.forEach(e => container.appendChild(itemAgenda(e)));
  }
  if (!algum) container.insertAdjacentHTML('beforeend', '<div class="agenda-vazio">Nenhum evento neste mês.</div>');
}

async function renderAgendaDia() {
  const dia = new Date(agendaData);
  dia.setHours(0, 0, 0, 0);
  const diaStr = dia.toISOString().split('T')[0];
  
  let eventos = await buscarEventosMesclados(diaStr, diaStr);
  
  const container = $('agendaConteudo');
  container.innerHTML = '';
  
  // Eventos de dia inteiro
  const diaInteiro = eventos.filter(e => e.dia_inteiro);
  if (diaInteiro.length > 0) {
    const lista = document.createElement('div');
    lista.className = 'agenda-dia-inteiro-lista';
    diaInteiro.forEach(e => {
      const item = document.createElement('div');
      item.className = 'agenda-dia-inteiro-item';
      item.textContent = e.titulo;
      item.onclick = () => {
        // Não permitir editar eventos do Google
        if (!e.origem || e.origem !== 'google') {
          abrirFormularioEvento(e.id);
        }
      };
      lista.appendChild(item);
    });
    container.appendChild(lista);
  }
  
  // Timeline
  const wrapper = document.createElement('div');
  wrapper.className = 'agenda-dia';
  const timeline = document.createElement('div');
  timeline.className = 'agenda-timeline';
  
  const agora = new Date();
  const horaAtual = agora.getHours() + agora.getMinutes() / 60;
  
  for (let h = 0; h < 24; h++) {
    const horaDiv = document.createElement('div');
    horaDiv.className = 'agenda-hora';
    horaDiv.style.position = 'relative';
    
    const label = document.createElement('div');
    label.className = 'agenda-hora-label';
    label.textContent = h + ':00';
    horaDiv.appendChild(label);
    
    const corpo = document.createElement('div');
    corpo.className = 'agenda-hora-corpo';
    
    // Eventos nesta hora
    const eventosHora = eventos.filter(e => {
      if (e.dia_inteiro) return false;
      const ini = new Date(e.inicio);
      const fim = new Date(e.fim);
      const horaInicio = ini.getHours() + ini.getMinutes() / 60;
      const horaFim = fim.getHours() + fim.getMinutes() / 60;
      return horaInicio < h + 1 && horaFim > h;
    });
    
    eventosHora.forEach(e => {
      const ini = new Date(e.inicio);
      const fim = new Date(e.fim);
      const horaInicio = ini.getHours() + ini.getMinutes() / 60;
      const horaFim = fim.getHours() + fim.getMinutes() / 60;
      
      // Posição relativa dentro da célula de 60px
      const top = Math.max(0, (horaInicio - h) * 60);
      const height = Math.min(60, (horaFim - h) * 60) - top;
      
      if (height > 0) {
        const bloco = document.createElement('div');
        bloco.className = 'agenda-evento-bloco ' + (e.origem === 'google' ? 'google' : (e.cor || 'azul'));
        bloco.style.top = top + 'px';
        bloco.style.height = height + 'px';
        bloco.textContent = e.titulo + ' (' + ini.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}) + ')';
        bloco.onclick = () => {
          // Não permitir editar eventos do Google
          if (!e.origem || e.origem !== 'google') {
            abrirFormularioEvento(e.id);
          }
        };
        corpo.appendChild(bloco);
      }
    });
    
    horaDiv.appendChild(corpo);
    
    // Linha da hora atual
    if (diaStr === agora.toISOString().split('T')[0] && horaAtual >= h && horaAtual < h + 1) {
      const linha = document.createElement('div');
      linha.className = 'agenda-linha-atual';
      linha.style.top = ((horaAtual - h) * 60) + 'px';
      horaDiv.appendChild(linha);
    }
    
    timeline.appendChild(horaDiv);
  }
  
  wrapper.appendChild(timeline);
  container.appendChild(wrapper);
}

async function abrirFormularioEvento(id, dataPadrao = null) {
  eventoEditando = id;
  
  // Limpar formulário
  $('eventoTitulo').value = '';
  $('eventoDiaInteiro').checked = false;
  $('eventoDataInicio').value = '';
  $('eventoHoraInicio').value = '09:00';
  $('eventoDataFim').value = '';
  $('eventoHoraFim').value = '10:00';
  $('eventoLocal').value = '';
  $('eventoCor').value = 'azul';
  $('eventoDescricao').value = '';
  $('eventoLembrete').value = '';
  
  if (id) {
    // Carregar evento existente
    try {
      const de = '2020-01-01';
      const ate = '2030-12-31';
      const eventos = await api('/api/agenda?de=' + de + '&ate=' + ate);
      const evento = eventos.find(e => e.id === id);
      if (!evento) {
        alert('Evento não encontrado');
        return;
      }
      
      $('agendaFormTitulo').textContent = 'Editar evento';
      $('eventoApagar').classList.remove('hidden');
      
      $('eventoTitulo').value = evento.titulo;
      $('eventoDiaInteiro').checked = evento.dia_inteiro;
      
      const ini = new Date(evento.inicio);
      const fim = new Date(evento.fim);
      $('eventoDataInicio').value = ini.toISOString().split('T')[0];
      $('eventoHoraInicio').value = ini.toTimeString().slice(0, 5);
      $('eventoDataFim').value = fim.toISOString().split('T')[0];
      $('eventoHoraFim').value = fim.toTimeString().slice(0, 5);
      
      $('eventoLocal').value = evento.local || '';
      $('eventoCor').value = evento.cor || 'azul';
      $('eventoDescricao').value = evento.descricao || '';
      $('eventoLembrete').value = evento.lembrete == null ? '' : String(evento.lembrete);
    } catch (e) {
      alert('Erro ao carregar evento: ' + e.message);
      return;
    }
  } else {
    $('agendaFormTitulo').textContent = 'Novo evento';
    $('eventoApagar').classList.add('hidden');
    
    if (dataPadrao) {
      $('eventoDataInicio').value = dataPadrao;
      $('eventoDataFim').value = dataPadrao;
    } else {
      const hoje = new Date().toISOString().split('T')[0];
      $('eventoDataInicio').value = hoje;
      $('eventoDataFim').value = hoje;
    }
  }
  
  toggleHorarios();
  $('agendaModal').classList.add('on');
}

function toggleHorarios() {
  const diaInteiro = $('eventoDiaInteiro').checked;
  $('eventoHoraInicioGrupo').style.display = diaInteiro ? 'none' : 'block';
  $('eventoHoraFimGrupo').style.display = diaInteiro ? 'none' : 'block';
  $('eventoLembreteGrupo').style.display = diaInteiro ? 'none' : 'block';  // lembrete só para evento com hora
}

async function salvarEvento() {
  const titulo = $('eventoTitulo').value.trim();
  if (!titulo) {
    alert('Título é obrigatório');
    return;
  }
  
  const diaInteiro = $('eventoDiaInteiro').checked;
  const dataIni = $('eventoDataInicio').value;
  const horaIni = diaInteiro ? '00:00' : $('eventoHoraInicio').value;
  const dataFim = $('eventoDataFim').value;
  const horaFim = diaInteiro ? '23:59' : $('eventoHoraFim').value;
  
  if (!dataIni || !dataFim) {
    alert('Datas de início e fim são obrigatórias');
    return;
  }
  
  const inicio = dataIni + 'T' + horaIni + ':00-03:00';
  const fim = dataFim + 'T' + horaFim + ':00-03:00';
  
  const evento = {
    titulo: titulo,
    inicio: inicio,
    fim: fim,
    dia_inteiro: diaInteiro,
    local: $('eventoLocal').value.trim(),
    cor: $('eventoCor').value,
    descricao: $('eventoDescricao').value.trim()
  };
  if ($('eventoLembrete').value !== '' && !diaInteiro) evento.lembrete = Number($('eventoLembrete').value);
  
  try {
    if (eventoEditando) {
      await api('/api/agenda/' + eventoEditando, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(evento) });
    } else {
      await api('/api/agenda', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(evento) });
    }
    $('agendaModal').classList.remove('on');
    renderAgenda();
  } catch (e) {
    alert('Erro ao salvar evento: ' + e.message);
  }
}

async function apagarEvento() {
  if (!eventoEditando) return;
  if (!confirm('Tem certeza que deseja apagar este evento?')) return;
  
  try {
    await api('/api/agenda/' + eventoEditando + '/apagar', { method: 'POST' });
    $('agendaModal').classList.remove('on');
    renderAgenda();
  } catch (e) {
    alert('Erro ao apagar evento: ' + e.message);
  }
}

$('agendaMenuBtn').onclick = openSide;
$('agendaVoltarBtn').onclick = hideAgenda;
$('noticiasVoltarBtn').onclick = hideNoticias;
$('agendaHoje').onclick = () => { agendaData = new Date(); renderAgenda(); };
$('agendaAnt').onclick = () => {
  if (agendaView === 'dia') agendaData.setDate(agendaData.getDate() - 1);
  else agendaData.setMonth(agendaData.getMonth() - 1);
  renderAgenda();
};
$('agendaProx').onclick = () => {
  if (agendaView === 'dia') agendaData.setDate(agendaData.getDate() + 1);
  else agendaData.setMonth(agendaData.getMonth() + 1);
  renderAgenda();
};
const BOTOES_VISAO = { dia: 'agendaViewDia', mes: 'agendaViewMes', lista: 'agendaViewLista' };
function trocarVisaoAgenda(visao) {
  agendaView = visao;
  Object.entries(BOTOES_VISAO).forEach(([v, id]) => $(id).classList.toggle('on', v === visao));
  renderAgenda();
}
$('agendaViewDia').onclick = () => trocarVisaoAgenda('dia');
$('agendaViewMes').onclick = () => trocarVisaoAgenda('mes');
$('agendaViewLista').onclick = () => trocarVisaoAgenda('lista');
$('eventoDiaInteiro').onchange = toggleHorarios;
$('eventoSalvar').onclick = salvarEvento;
$('eventoApagar').onclick = apagarEvento;
$('eventoCancelar').onclick = () => $('agendaModal').classList.remove('on');
$('agendaModal').onclick = (e) => { if (e.target === $('agendaModal')) $('agendaModal').classList.remove('on'); };


// ----- Finanças -----
let financasMesAtual = '';

function showFinancas() {
  closeSide();
  $('home').classList.add('hidden');
  $('chat').classList.add('hidden');
  $('agenda').classList.add('hidden');
  $('financas').classList.remove('hidden');
  
  // Preencher seletor de mês (últimos 12 meses)
  const sel = $('financasMes');
  sel.innerHTML = '';
  const hoje = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const mesStr = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const opt = document.createElement('option');
    opt.value = mesStr;
    opt.textContent = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    sel.appendChild(opt);
  }
  
  financasMesAtual = sel.value;
  loadFinancas();
}

function hideFinancas() {
  $('financas').classList.add('hidden');
  $('home').classList.remove('hidden');
}

// Painel analítico: um renderer por bloco; erro em um bloco não afeta os outros.
const FIN_BLOCOS = [
  ['financasLeituras', renderLeituras],
  ['financasCabecalho', renderCabecalho],
  ['financasRendaOrigens', renderRendaOrigens],
  ['financasFluxo', renderFluxo],
  ['financasDiario', renderDiario],
  ['financasCalendario', renderCalendario],
  ['financasDiaSemana', renderDiaSemana],
  ['financasAcumulado', renderAcumulado],
  ['financasMeses', renderMeses],
  ['financasCategorias', renderCategorias],
  ['financasRecorrentes', renderRecorrentes],
  ['financasEstabelecimentos', renderEstabelecimentos],
  ['financasMaiores', renderMaiores],
  ['financasCompromissos', renderCompromissos],
  ['financasForaPadrao', renderForaPadrao],
  ['financasPrevisao', renderPrevisao],
];
const FIN_CORES_FLUXO = ['var(--ac)', 'var(--warn)', 'var(--blue)', 'var(--pur)', 'var(--ac2)', 'var(--mu)'];
const FIN_MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function finEl(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined && texto !== null) el.textContent = texto;
  return el;
}

function finSvg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, String(v)));
  return el;
}

function finBrl(v) {
  return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function finMesCurto(mes) {
  return FIN_MESES_CURTOS[Number(mes.slice(5)) - 1];
}

function finVazio(el, msg) {
  el.replaceChildren(finEl('div', 'fin-vazio', msg));
}

function finLinha(rotulo, valor) {
  const linha = finEl('div', 'fin-linha');
  linha.appendChild(finEl('span', null, rotulo));
  linha.appendChild(finEl('span', null, valor));
  return linha;
}

function finBarraH(rotulo, valor, maximo, textoValor) {
  const linha = finEl('div', 'financas-cat');
  const topo = finEl('div', 'financas-cat-label');
  topo.appendChild(finEl('strong', null, rotulo));
  topo.appendChild(finEl('span', null, textoValor || finBrl(valor)));
  const barra = finEl('div', 'financas-cat-bar');
  const preenchimento = finEl('div');
  preenchimento.style.width = (maximo > 0 ? valor / maximo * 100 : 0) + '%';
  barra.appendChild(preenchimento);
  linha.appendChild(topo);
  linha.appendChild(barra);
  return linha;
}

function finSegmento(fracao, cor, tip) {
  const seg = finEl('div', 'fin-seg');
  seg.style.height = (Math.max(0, fracao) * 100).toFixed(2) + '%';
  seg.style.background = cor;
  seg.dataset.tip = tip;
  seg.addEventListener('click', (ev) => finMostrarTip(ev, tip));
  return seg;
}

function finMostrarTip(ev, texto) {
  const tip = $('financasTip');
  tip.textContent = texto;
  tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(ev.clientX, window.innerWidth - 160)) + 'px';
  tip.style.top = Math.max(8, ev.clientY - 44) + 'px';
}
document.addEventListener('click', (ev) => {
  const alvo = ev.target && ev.target.closest ? ev.target.closest('[data-tip]') : null;
  if (!alvo) $('financasTip').hidden = true;
});

function finGraficoBarras(barras, altura, maxRotulos) {
  const largura = 320, topo = 8, base = altura - 22;
  const svg = finSvg('svg', { viewBox: `0 0 ${largura} ${altura}`, class: 'fin-svg', role: 'img' });
  const maximo = Math.max(...barras.map((b) => b.valor), 1);
  const passo = largura / barras.length;
  const larg = passo * 0.7;
  svg.appendChild(finSvg('line', { x1: 0, y1: base, x2: largura, y2: base, style: 'stroke: var(--line)' }));
  barras.forEach((b, i) => {
    const h = b.futuro ? 0 : (b.valor / maximo) * (base - topo);
    const x = i * passo + (passo - larg) / 2;
    const rect = finSvg('rect', {
      x: x.toFixed(2), y: (base - h).toFixed(2), width: larg.toFixed(2), height: h.toFixed(2), rx: 2,
      style: 'fill: ' + (b.destaque ? 'var(--warn)' : 'var(--ac2)'),
    });
    if (b.tip) {
      rect.dataset.tip = b.tip;
      rect.addEventListener('click', (ev) => finMostrarTip(ev, b.tip));
    }
    svg.appendChild(rect);
  });
  const passoRotulo = Math.max(1, Math.ceil(barras.length / (maxRotulos || 5)));
  for (let i = 0; i < barras.length; i += passoRotulo) {
    const t = finSvg('text', { x: (i * passo + passo / 2).toFixed(2), y: altura - 6, class: 'fin-eixo', 'text-anchor': 'middle' });
    t.textContent = String(barras[i].rotulo);
    svg.appendChild(t);
  }
  return svg;
}

function finGraficoLinhas(series, dias) {
  const largura = 320, altura = 170, topo = 8, base = altura - 22, esq = 4, dir = 316;
  const svg = finSvg('svg', { viewBox: `0 0 ${largura} ${altura}`, class: 'fin-svg', role: 'img' });
  const todos = series.flatMap((s) => s.valores.filter((v) => v !== null));
  const maximo = Math.max(...todos, 1);
  const x = (i) => esq + (dir - esq) * (i / Math.max(dias - 1, 1));
  const y = (v) => base - (v / maximo) * (base - topo);
  svg.appendChild(finSvg('line', { x1: 0, y1: base, x2: largura, y2: base, style: 'stroke: var(--line)' }));
  series.forEach((s) => {
    let d = '';
    s.valores.forEach((v, i) => {
      if (v === null) return;
      d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1) + ' ';
    });
    if (!d) return;
    const attrs = { d: d.trim(), fill: 'none', 'stroke-width': 2, style: 'stroke: ' + s.cor };
    if (s.tracejada) attrs['stroke-dasharray'] = '4 4';
    svg.appendChild(finSvg('path', attrs));
  });
  const passoRotulo = Math.max(1, Math.ceil(dias / 5));
  for (let i = 0; i < dias; i += passoRotulo) {
    const t = finSvg('text', { x: x(i).toFixed(1), y: altura - 6, class: 'fin-eixo', 'text-anchor': 'middle' });
    t.textContent = String(i + 1);
    svg.appendChild(t);
  }
  return svg;
}

function renderLeituras(a) {
  const el = $('financasLeituras');
  el.replaceChildren();
  if (a.parcial) el.appendChild(finEl('div', 'fin-alerta', 'Dados parciais: alguns meses não foram carregados.'));
  if (!a.leituras.length) {
    el.appendChild(finEl('div', 'fin-vazio', 'Sem leituras neste mês.'));
    return;
  }
  a.leituras.forEach((l, i) => el.appendChild(finEl('p', 'fin-leitura' + (i === 0 ? ' principal' : ''), l.texto)));
}

function renderCabecalho(a) {
  const el = $('financasCabecalho');
  el.replaceChildren();
  const c = a.cabecalho;
  const grade = finEl('div', 'fin-cabecalho');
  const kpi = (rotulo, valor, classe) => {
    const k = finEl('div', 'fin-kpi');
    k.appendChild(finEl('small', null, rotulo));
    k.appendChild(finEl('b', classe || null, valor));
    grade.appendChild(k);
  };
  kpi('Renda', finBrl(c.renda));
  kpi('Gasto', finBrl(c.gasto));
  kpi('Sobra', finBrl(c.sobra), c.sobra >= 0 ? 'fin-pos' : 'fin-neg');
  kpi('Taxa de poupança', c.taxa_poupanca === null ? '—' : c.taxa_poupanca.toFixed(1).replace('.', ',') + '%');
  el.appendChild(grade);
  if (c.aplicacoes) el.appendChild(finEl('div', 'fin-legenda', 'Aplicações (fora da renda): ' + finBrl(c.aplicacoes)));
}

function renderRendaOrigens(a) {
  const el = $('financasRendaOrigens');
  el.replaceChildren();
  const r = a.renda;
  if (!r.origens.length) return finVazio(el, 'Sem renda registrada neste mês.');
  const maximo = Math.max(...r.origens.map((o) => o.valor), 1);
  r.origens.forEach((o) => el.appendChild(finBarraH(o.origem, o.valor, maximo)));
  if (r.mes_anterior !== null) el.appendChild(finEl('div', 'fin-legenda', 'Mês anterior: ' + finBrl(r.mes_anterior)));
}

function renderFluxo(a) {
  const el = $('financasFluxo');
  el.replaceChildren();
  const renda = a.cabecalho.renda;
  const gasto = a.cabecalho.gasto;
  if (!renda && !gasto) return finVazio(el, 'Sem movimentos neste mês.');
  const escala = Math.max(renda, gasto, 1);
  const grade = finEl('div', 'fin-fluxo');

  const colRenda = finEl('div', 'fin-col');
  colRenda.appendChild(finEl('div', 'fin-col-titulo', 'Renda ' + finBrl(renda)));
  const pilhaRenda = finEl('div', 'fin-empilhada');
  pilhaRenda.appendChild(finSegmento(renda / escala, 'var(--ac)', 'Renda: ' + finBrl(renda)));
  colRenda.appendChild(pilhaRenda);

  const cats = a.fluxo.categorias;
  const segmentos = cats.slice(0, 6).map((c) => ({ nome: c.categoria, valor: c.valor }));
  const outras = cats.slice(6).reduce((s, c) => s + c.valor, 0);
  if (outras > 0) segmentos.push({ nome: 'Outras', valor: outras });
  const colGasto = finEl('div', 'fin-col');
  colGasto.appendChild(finEl('div', 'fin-col-titulo', 'Gasto ' + finBrl(gasto)));
  const pilhaGasto = finEl('div', 'fin-empilhada');
  segmentos.forEach((s, i) => pilhaGasto.appendChild(
    finSegmento(s.valor / escala, FIN_CORES_FLUXO[i % FIN_CORES_FLUXO.length], s.nome + ': ' + finBrl(s.valor))));
  colGasto.appendChild(pilhaGasto);

  grade.appendChild(colRenda);
  grade.appendChild(colGasto);
  el.appendChild(grade);
  a.fluxo.contas.forEach((c) => el.appendChild(finLinha(c.conta, finBrl(c.valor))));
}

function renderDiario(a) {
  const el = $('financasDiario');
  el.replaceChildren();
  const dias = a.gasto_diario;
  if (!dias.some((d) => d.valor)) return finVazio(el, 'Sem gasto registrado neste mês.');
  const pico = a.pico_diario;
  const barras = dias.map((d) => ({
    rotulo: d.dia,
    valor: d.valor || 0,
    futuro: d.valor === null,
    destaque: pico !== null && d.dia === pico.dia,
    tip: 'Dia ' + d.dia + ': ' + finBrl(d.valor || 0),
  }));
  el.appendChild(finGraficoBarras(barras, 140, 5));
  if (pico) el.appendChild(finEl('div', 'fin-legenda', 'Pico: dia ' + pico.dia + ' com ' + finBrl(pico.valor)));
}

function renderCalendario(a) {
  const el = $('financasCalendario');
  el.replaceChildren();
  const dias = a.gasto_diario;
  if (!dias.some((d) => d.valor)) return finVazio(el, 'Sem gasto registrado neste mês.');
  const positivos = dias.map((d) => d.valor).filter((v) => v > 0).sort((x, y) => x - y);
  const corte = (p) => positivos[Math.min(positivos.length - 1, Math.floor(p * positivos.length))];
  const q1 = corte(0.25), q2 = corte(0.5), q3 = corte(0.75);
  const nivel = (v) => (!v ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4);
  const grade = finEl('div', 'fin-cal');
  ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].forEach((l) => grade.appendChild(finEl('div', 'fin-cal-cab', l)));
  for (let i = 0; i < dias[0].dia_semana; i++) grade.appendChild(finEl('div', 'fin-cal-cel'));
  dias.forEach((d) => {
    const nv = nivel(d.valor);
    const cel = finEl('div', 'fin-cal-cel' + (nv ? ' fin-cal-l' + nv : ''), String(d.dia));
    if (d.valor !== null) {
      cel.dataset.tip = 'Dia ' + d.dia + ': ' + finBrl(d.valor);
      cel.addEventListener('click', (ev) => finMostrarTip(ev, cel.dataset.tip));
    }
    grade.appendChild(cel);
  });
  el.appendChild(grade);
}

function renderDiaSemana(a) {
  const el = $('financasDiaSemana');
  el.replaceChildren();
  const nomes = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const itens = a.dia_semana;
  if (!itens.some((d) => d.media)) return finVazio(el, 'Sem gasto registrado neste mês.');
  const barras = itens.map((d) => ({
    rotulo: nomes[d.dia_semana],
    valor: d.media || 0,
    futuro: d.media === null,
    destaque: a.dia_semana_mais_caro === d.dia_semana,
    tip: nomes[d.dia_semana] + ': média ' + finBrl(d.media || 0),
  }));
  el.appendChild(finGraficoBarras(barras, 140, 7));
  if (a.dia_semana_mais_caro !== null) el.appendChild(finEl('div', 'fin-legenda', 'Mais caro: ' + nomes[a.dia_semana_mais_caro]));
}

function renderAcumulado(a) {
  const el = $('financasAcumulado');
  el.replaceChildren();
  const ac = a.acumulado_diario;
  const semDados = ac.atual.every((v) => !v) && ac.anterior.every((v) => !v);
  if (semDados) return finVazio(el, 'Sem gasto registrado neste mês.');
  const series = [
    { valores: ac.anterior, cor: 'var(--mu)' },
    { valores: ac.atual, cor: 'var(--ac)' },
  ];
  if (ac.projecao) series.push({ valores: ac.projecao, cor: 'var(--warn)', tracejada: true });
  el.appendChild(finGraficoLinhas(series, Math.max(ac.atual.length, ac.anterior.length)));
  let legenda = 'Atual (verde), anterior (cinza)';
  if (ac.projecao) legenda += ', projeção tracejada';
  el.appendChild(finEl('div', 'fin-legenda', legenda));
  if (a.projecao_fechamento !== null) el.appendChild(finEl('div', 'fin-legenda', 'Fechamento previsto: ' + finBrl(a.projecao_fechamento)));
}

function renderMeses(a) {
  const el = $('financasMeses');
  el.replaceChildren();
  const barras = a.serie_meses.map((s) => ({
    rotulo: finMesCurto(s.mes),
    valor: s.gasto_total || 0,
    futuro: s.gasto_total === null,
    destaque: s.mes === a.mes,
    tip: s.mes + ': ' + (s.gasto_total === null ? 'sem dados' : finBrl(s.gasto_total)),
  }));
  if (!barras.some((b) => b.valor > 0)) return finVazio(el, 'Sem gasto registrado nos últimos meses.');
  el.appendChild(finGraficoBarras(barras, 140, 6));
  el.appendChild(finEl('div', 'fin-legenda', 'Mês selecionado destacado. Toque na barra para o valor.'));
}

function renderCategorias(a) {
  const el = $('financasCategorias');
  el.replaceChildren();
  const cats = a.fluxo.categorias;
  if (!cats.length) return finVazio(el, 'Nenhuma transação com categoria neste mês.');
  const maximo = Math.max(...cats.map((c) => c.valor), 1);
  cats.forEach((c) => {
    const variacao = c.variacao_pct === null ? '' : ' (' + (c.variacao_pct > 0 ? '+' : '') + c.variacao_pct.toFixed(1).replace('.', ',') + '%)';
    el.appendChild(finBarraH(c.categoria, c.valor, maximo, finBrl(c.valor) + variacao));
  });
}

function renderRecorrentes(a) {
  const el = $('financasRecorrentes');
  el.replaceChildren();
  const itens = a.recorrentes;
  if (!itens.length) return finVazio(el, 'Nenhuma descrição apareceu em 3 meses ou mais.');
  const total = itens.reduce((s, r) => s + r.valor_medio_mensal, 0);
  el.appendChild(finEl('div', 'fin-legenda', 'Total mensal recorrente: ' + finBrl(total)));
  itens.forEach((r) => el.appendChild(finLinha(r.descricao, finBrl(r.valor_medio_mensal) + '/mês · ' + r.meses + ' meses')));
}

function renderEstabelecimentos(a) {
  const el = $('financasEstabelecimentos');
  el.replaceChildren();
  if (!a.estabelecimentos.length) return finVazio(el, 'Sem gasto neste mês.');
  a.estabelecimentos.forEach((e) => el.appendChild(finLinha(e.nome, finBrl(e.valor) + ' · ' + e.n + 'x')));
}

function renderMaiores(a) {
  const el = $('financasMaiores');
  el.replaceChildren();
  if (!a.maiores_gastos.length) return finVazio(el, 'Sem gasto neste mês.');
  a.maiores_gastos.forEach((m) => el.appendChild(finLinha(
    m.data.slice(8) + '/' + m.data.slice(5, 7) + ' · ' + m.descricao, finBrl(m.valor))));
}

function renderCompromissos(a) {
  const el = $('financasCompromissos');
  el.replaceChildren();
  el.appendChild(finLinha('Cartão: lançamentos do mês', finBrl(a.cartao.atual)));
  el.appendChild(finLinha('Cartão: mês anterior', a.cartao.anterior === null ? '—' : finBrl(a.cartao.anterior)));
  if (!a.compromissos.disponivel) {
    el.appendChild(finEl('div', 'fin-vazio', 'Pluggy não informou parcelamento neste período.'));
    return;
  }
  a.compromissos.por_mes.filter((m) => m.valor > 0).forEach((m) => el.appendChild(finLinha(
    'Parcelas em ' + finMesCurto(m.mes) + '/' + m.mes.slice(0, 4), finBrl(m.valor))));
  el.appendChild(finEl('div', 'fin-legenda', 'Total comprometido nos próximos 6 meses: ' + finBrl(a.compromissos.total)));
}

function renderForaPadrao(a) {
  const el = $('financasForaPadrao');
  el.replaceChildren();
  if (!a.fora_do_padrao.length) return finVazio(el, 'Nada fora do padrão frente aos 28 dias anteriores.');
  a.fora_do_padrao.forEach((f) => el.appendChild(finLinha(
    f.tipo === 'dia' ? 'Dia ' + f.data.slice(8) + ' acima do padrão' : f.data.slice(8) + '/' + f.data.slice(5, 7) + ' · ' + f.descricao,
    finBrl(f.valor))));
}

function renderPrevisao(a) {
  const el = $('financasPrevisao');
  el.replaceChildren();
  if (a.projecao_fechamento === null) return finVazio(el, 'Previsão disponível só para o mês corrente.');
  el.appendChild(finLinha('Gasto projetado até o fim do mês', finBrl(a.projecao_fechamento)));
  el.appendChild(finLinha('Sobra prevista (renda até hoje − projeção)', finBrl(a.saldo_previsto)));
}

async function loadFinancas() {
  const mes = financasMesAtual;
  let analise;
  try {
    analise = await api('/api/financas/analise?mes=' + mes);
  } catch (e) {
    FIN_BLOCOS.forEach(([id]) => $(id).replaceChildren(finEl('div', 'fin-erro', 'Erro ao carregar análise: ' + e.message)));
    loadTransacoes();
    return;
  }
  FIN_BLOCOS.forEach(([id, render]) => {
    try {
      render(analise);
    } catch (e) {
      $(id).replaceChildren(finEl('div', 'fin-erro', 'Erro ao montar este bloco'));
    }
  });
  if (analise.cache_velho) {
    $('financasAviso').textContent = 'Dados podem estar desatualizados';
    $('financasAviso').classList.remove('hidden');
  } else {
    $('financasAviso').classList.add('hidden');
  }
  loadTransacoes();
}

async function loadTransacoes() {
  const mes = financasMesAtual;
  const busca = $('financasBusca').value.trim();
  const categoria = $('financasCategoria').value;
  
  try {
    const params = new URLSearchParams({ mes });
    if (busca) params.set('q', busca);
    if (categoria) params.set('categoria', categoria);
    
    const resp = await api('/api/financas/transacoes?' + params.toString());
    const transacoes = resp.transacoes || [];
    
    const transDiv = $('financasTransacoes');
    transDiv.innerHTML = '';
    
    if (transacoes.length === 0) {
      transDiv.innerHTML = '<div style="color:var(--mu);text-align:center;padding:12px;font-size:13px">Nenhuma transação encontrada</div>';
      return;
    }
    
    transacoes.forEach(t => {
      const card = document.createElement('div');
      card.className = 'financas-trans';
      
      const desc = document.createElement('div');
      desc.className = 'financas-trans-desc';
      desc.textContent = t.description || 'Transação';
      
      const info = document.createElement('div');
      info.className = 'financas-trans-info';
      
      const left = document.createElement('span');
      left.textContent = (t.category || 'Sem categoria') + ' • ' + (t._conta_nome || 'Conta');
      
      const valor = document.createElement('span');
      valor.className = 'financas-trans-valor';
      
      const v = t.amount || 0;
      const tipo = t._conta_tipo || '';
      
      // Normalização do sinal para exibição
      let gastoPositivo = false;
      if (tipo === 'CREDIT_CARD' && v > 0) {
        gastoPositivo = true;
      } else if (tipo === 'CHECKING_ACCOUNT' && v < 0) {
        gastoPositivo = true;
      }
      
      if (gastoPositivo) {
        valor.textContent = '- R$ ' + Math.abs(v).toFixed(2).replace('.', ',');
      } else {
        valor.textContent = '+ R$ ' + Math.abs(v).toFixed(2).replace('.', ',');
        valor.classList.add('positivo');
      }
      
      info.appendChild(left);
      info.appendChild(valor);
      
      card.appendChild(desc);
      card.appendChild(info);
      transDiv.appendChild(card);
    });
  } catch (e) {
    $('financasTransacoes').innerHTML = '<div style="color:var(--bad);text-align:center;padding:12px">Erro ao carregar transações</div>';
  }
}

$('homeFinancas').onclick = showFinancas;
$('financasVoltarBtn').onclick = hideFinancas;
$('financasMes').onchange = () => { financasMesAtual = $('financasMes').value; loadFinancas(); };
$('financasBusca').oninput = () => {
  clearTimeout(buscaTimer);
  buscaTimer = setTimeout(loadTransacoes, 300);
};
$('financasCategoria').onchange = loadTransacoes;

renderRecentes();

// ----- arrastar e soltar arquivos na janela (só desktop) -----
if (matchMedia('(pointer:fine)').matches) {
  let dragDepth = 0;
  const temArquivos = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const overlay = $('dropOverlay');
  document.addEventListener('dragenter', (e) => { if (!temArquivos(e)) return; dragDepth++; overlay.classList.remove('hidden'); });
  document.addEventListener('dragleave', (e) => { if (!temArquivos(e)) return; if (--dragDepth <= 0) { dragDepth = 0; overlay.classList.add('hidden'); } });
  document.addEventListener('dragover', (e) => { if (temArquivos(e)) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    if (!temArquivos(e)) return;
    e.preventDefault(); dragDepth = 0; overlay.classList.add('hidden');
    takeFiles(e.dataTransfer.files);
  });
}

// ----- aviso curto na base da tela -----
function toast(texto, acao, detalhe) {
  let el = $('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  const corpo = finEl('span', null, texto);
  if (detalhe) corpo.appendChild(finEl('small', null, detalhe));
  el.replaceChildren(corpo);
  if (acao) {
    const b = finEl('button', null, acao.rotulo);
    b.type = 'button';
    b.onclick = () => { el.classList.remove('on'); acao.fn(); };
    el.appendChild(b);
  }
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), acao ? 7000 : 3500);
}

// ----- salvar conversa na wiki -----
async function salvarNaWiki(c) {
  try {
    const r = await api('/api/conversa/wiki', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id }) });
    toast(r.novo ? 'Conversa salva na wiki' : 'Conversa atualizada na wiki', {
      rotulo: 'Integrar',
      fn: () => {  // abre uma conversa nova com o pedido pronto para o agente levar o conteúdo às páginas
        closeSide();
        newConv(false);
        $('text').value = `Integre na wiki a conversa salva em ${r.caminho}, seguindo o SCHEMA (atualize ou crie as páginas, o index.md e o log.md).`;
        autoGrow();
      }
    }, r.caminho.split('/').pop());
  } catch (e) { toast('Não salvei na wiki: ' + e.message); }
}

// ----- clima na home -----
const CLIMA_ICONES = {
  'sol': '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  'lua': '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>',
  'nuvem-sol': '<path d="M8 3.5v1.5M3.5 8H2M4.6 4.6l1 1M12.4 4.6l-1 1"/><path d="M5.3 10.5A4 4 0 0 1 12 6.8"/><path d="M7 20h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 20z"/>',
  'nuvem': '<path d="M7 19h10a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.5 2A3.5 3.5 0 0 0 7 19z"/>',
  'neblina': '<path d="M4 9h16M2 13h20M5 17h14M8 21h8"/>',
  'garoa': '<path d="M7 15h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 15z"/><path d="M9 18v1M13 18v1M17 18v1"/>',
  'chuva': '<path d="M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  'trovoada': '<path d="M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z"/><path d="M12.5 14 10 18h3.5L11 22"/>',
  'neve': '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/>'
};
function climaIcone(nome, dia = true) {
  const k = !dia && nome === 'sol' ? 'lua' : nome;
  return '<svg viewBox="0 0 24 24">' + (CLIMA_ICONES[k] || CLIMA_ICONES.nuvem) + '</svg>';
}
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
async function carregarClima(forcar = false) {
  // propriedade da função (não `let`): showHome chama isto antes de o fim do arquivo rodar
  if (!forcar && Date.now() - (carregarClima.em || 0) < 10 * 60 * 1000) return;  // o servidor já cacheia 20 min
  let d;
  try { d = await api('/api/clima'); } catch (e) { return; }
  if (!d || d.erro || !d.atual) return;  // sem previsão: o card continua escondido
  carregarClima.em = Date.now();
  const a = d.atual, hoje = (d.dias || [])[0] || {};
  $('climaIco').innerHTML = climaIcone(a.icone, a.dia);  // SVG fixo da tabela acima, nada vindo da rede
  $('climaTemp').textContent = (a.temp ?? '--') + '°';
  $('climaDesc').textContent = a.descricao + (a.sensacao != null && a.sensacao !== a.temp ? ` · sensação ${a.sensacao}°` : '');
  $('climaCidade').textContent = d.cidade || '';
  $('climaMinMax').textContent = hoje.min != null ? `${hoje.min}° / ${hoje.max}°` + (hoje.chuva ? ` · chuva ${hoje.chuva}%` : '') : '';
  const horas = $('climaHoras'); horas.replaceChildren();
  (d.proximas_horas || []).forEach((h, i) => {
    const el = finEl('div', 'clima-hora');
    el.appendChild(finEl('span', null, i === 0 ? 'agora' : h.hora));
    el.appendChild(finEl('b', null, (h.temp ?? '--') + '°'));
    el.appendChild(finEl('span', 'chuva', h.chuva ? h.chuva + '%' : ' '));
    el.title = h.descricao;
    horas.appendChild(el);
  });
  const dias = $('climaDias'); dias.replaceChildren();
  (d.dias || []).slice(1, 6).forEach(x => {
    const el = finEl('div', 'clima-dia');
    el.appendChild(finEl('span', null, DIAS_SEMANA[new Date(x.dia + 'T12:00:00').getDay()]));
    el.appendChild(finEl('span', null, x.descricao));
    const t = finEl('span', null, `${x.min}° / ${x.max}°`);
    if (x.chuva) t.prepend(finEl('span', 'chuva', `${x.chuva}%  `));
    el.appendChild(t);
    dias.appendChild(el);
  });
  const quando = d.atualizado ? new Date(d.atualizado * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  $('climaFonte').textContent = `${d.fonte}${quando ? ' · atualizado às ' + quando : ''}${d.desatualizado ? ' · sem conexão, mostrando a última previsão' : ''}`;
  $('homeClima').classList.remove('hidden');
}
$('homeClima').onclick = () => {
  const aberto = !$('climaMais').classList.toggle('hidden');
  $('homeClima').setAttribute('aria-expanded', String(aberto));
};

// ----- investimentos (Pluggy) -----
const INV_CORES = ['var(--ac)', 'var(--blue)', 'var(--pur)', 'var(--warn)', 'var(--bad)', 'var(--ac2)', 'var(--mu)'];
const INV_BLOCOS = ['investTotal', 'investAlocacao', 'investVenc', 'investAtivos'];
function invPct(v) { return v == null ? '' : (v >= 0 ? '+' : '−') + Math.abs(Number(v)).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'; }
function invSinal(v) { return (v < 0 ? '−' : '+') + finBrl(Math.abs(v)); }
function invData(iso) { return iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : ''; }
function showInvestimentos() { closeSide(); mostrarTela('investimentos'); carregarInvestimentos(false); }
async function carregarInvestimentos(atualizar) {
  const aviso = $('investAviso');
  aviso.classList.add('hidden');
  INV_BLOCOS.forEach(id => finVazio($(id), 'Carregando…'));
  let d;
  try {
    const r = await fetch('/api/investimentos' + (atualizar ? '?atualizar=1' : ''), { credentials: 'same-origin' });
    d = await r.json().catch(() => ({ erro: 'resposta inválida' }));
  } catch (e) { d = { erro: 'sem conexão com o servidor' }; }
  if (d.erro) {
    aviso.textContent = 'Não consegui carregar os investimentos: ' + d.erro;
    aviso.classList.remove('hidden');
    INV_BLOCOS.forEach(id => finVazio($(id), '—'));
    return;
  }
  if (d.desatualizado) { aviso.textContent = 'O Pluggy não respondeu; mostrando os últimos dados.'; aviso.classList.remove('hidden'); }
  renderInvTotal(d);
  renderInvAlocacao(d);
  renderInvVencimentos(d);
  renderInvAtivos(d);
}
function renderInvTotal(d) {
  const tot = finEl('div', 'inv-total');
  tot.appendChild(finEl('small', null, 'Patrimônio investido'));
  tot.appendChild(finEl('b', null, finBrl(d.total)));
  if (d.lucro != null) {
    const pct = d.aplicado ? d.lucro / d.aplicado * 100 : null;
    const l = finEl('div', d.lucro >= 0 ? 'fin-pos' : 'fin-neg', `${invSinal(d.lucro)} de rendimento${pct != null ? ' (' + invPct(pct) + ')' : ''}`);
    l.style.fontSize = '13px';
    tot.appendChild(l);
  }
  const quando = new Date(d.atualizado * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  tot.appendChild(finEl('small', null, `${d.ativos.length} posições · dados de ${quando}`));
  $('investTotal').replaceChildren(tot);
}
function renderInvAlocacao(d) {
  const aloc = $('investAlocacao');
  if (!d.por_tipo.length) return finVazio(aloc, 'Nenhuma posição encontrada.');
  const barra = finEl('div', 'inv-barra');
  const leg = finEl('div', 'inv-leg');
  d.por_tipo.forEach((g, i) => {
    const cor = INV_CORES[i % INV_CORES.length];
    const seg = document.createElement('i'); seg.style.width = g.pct + '%'; seg.style.background = cor; seg.title = `${g.rotulo}: ${g.pct}%`;
    barra.appendChild(seg);
    const b = finEl('span', 'bolinha'); b.style.background = cor;
    leg.append(b, finEl('span', null, `${g.rotulo} (${g.n})`), finEl('span', 'pct', g.pct.toLocaleString('pt-BR') + '%'), finEl('span', null, finBrl(g.valor)));
  });
  aloc.replaceChildren(barra, leg);
}
function renderInvVencimentos(d) {
  const venc = $('investVenc');
  if (!d.vencimentos.length) return finVazio(venc, 'Nenhuma posição com vencimento.');
  venc.replaceChildren(...d.vencimentos.map(v => finLinha(`${invData(v.vencimento)} · ${v.nome}`, finBrl(v.valor))));
}
function renderInvAtivos(d) {
  const lista = $('investAtivos'); lista.replaceChildren();
  d.por_tipo.forEach(g => {
    const grupo = finEl('div', 'inv-grupo');
    grupo.appendChild(finEl('h4', null, g.rotulo));
    d.ativos.filter(a => a.tipo === g.tipo).forEach(a => {
      const linha = finEl('div', 'inv-ativo');
      const esq = finEl('div');
      esq.appendChild(finEl('b', null, a.nome));
      const taxa = a.taxa != null ? `${a.indexador ? a.indexador + ' + ' : ''}${Number(a.taxa).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% a.a.`
        : (a.taxa_indexador != null && a.indexador ? `${Number(a.taxa_indexador).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% do ${a.indexador}` : '');
      const det = [a.subtipo, a.emissor, taxa, a.vencimento ? 'vence ' + invData(a.vencimento) : '',
        a.quantidade && a.preco ? `${a.quantidade.toLocaleString('pt-BR')} × ${finBrl(a.preco)}` : ''].filter(Boolean).join(' · ');
      if (det) esq.appendChild(finEl('small', null, det));
      const dir = finEl('div', 'valor');
      dir.appendChild(finEl('b', null, finBrl(a.valor)));
      if (a.lucro != null) dir.appendChild(finEl('small', a.lucro >= 0 ? 'fin-pos' : 'fin-neg', invSinal(a.lucro)));
      const rent = a.rent_12m != null ? [a.rent_12m, `12m ${invPct(a.rent_12m)}`] : (a.rent_mes != null ? [a.rent_mes, `mês ${invPct(a.rent_mes)}`] : null);
      if (rent) dir.appendChild(finEl('small', rent[0] >= 0 ? 'fin-pos' : 'fin-neg', rent[1]));
      linha.append(esq, dir);
      grupo.appendChild(linha);
    });
    lista.appendChild(grupo);
  });
}
$('homeInvest').onclick = showInvestimentos;
$('investVoltarBtn').onclick = showHome;
$('investAtualizarBtn').onclick = () => carregarInvestimentos(true);
carregarClima();


// ----- personalizar (harness) -----
const HARNESS_FONTES = { financas: 'Finanças', investimentos: 'Investimentos', agenda: 'Agenda', clima: 'Clima' };
async function abrirHarness() {
  let h;
  try { h = await api('/api/harness'); } catch (e) { toast('Não consegui abrir: ' + e.message); return; }
  const sel = $('harnessModelo'); sel.replaceChildren();
  Object.entries(h.modelos || MODELS).forEach(([id, nome]) => { const o = document.createElement('option'); o.value = id; o.textContent = nome; sel.appendChild(o); });
  sel.value = h.modelo_padrao;
  $('harnessInstrucoes').value = h.instrucoes || '';
  const box = $('harnessFontes'); box.replaceChildren();
  Object.entries(HARNESS_FONTES).forEach(([id, nome]) => {
    const l = document.createElement('label'); l.className = 'harness-fonte';
    const c = document.createElement('input'); c.type = 'checkbox'; c.dataset.fonte = id; c.checked = h.contextos?.[id] !== false;
    l.append(c, document.createTextNode(nome)); box.appendChild(l);
  });
  $('harnessPrevia').classList.add('hidden');
  closeSide();
  $('harnessModal').classList.add('on');
}
async function salvarHarness() {
  const contextos = {};
  document.querySelectorAll('#harnessFontes input').forEach(c => { contextos[c.dataset.fonte] = c.checked; });
  const corpo = { modelo_padrao: $('harnessModelo').value, instrucoes: $('harnessInstrucoes').value, contextos };
  try {
    const h = await api('/api/harness', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    model = h.modelo_padrao; localStorage.setItem('modelo', model); $('modelName').textContent = MODELS[model] || model;
    $('harnessModal').classList.remove('on');
    toast('Personalização salva');
  } catch (e) { toast('Não salvou: ' + e.message); }
}
async function testarHarness() {
  const t = $('harnessTeste').value.trim(); if (!t) return;
  const pre = $('harnessPrevia'); pre.textContent = 'Buscando os dados…'; pre.classList.remove('hidden');
  try {
    const r = await api('/api/harness/previa?texto=' + encodeURIComponent(t));
    pre.textContent = (r.fontes.length ? 'Fontes: ' + r.fontes.map(f => HARNESS_FONTES[f]).join(', ') : 'Nenhuma fonte de dados para esse texto') + '\n\n' + r.sistema;
  } catch (e) { pre.textContent = 'Falhou: ' + e.message; }
}
$('ajustesBtn').onclick = abrirHarness;
$('harnessSalvar').onclick = salvarHarness;
$('harnessCancelar').onclick = () => $('harnessModal').classList.remove('on');
$('harnessTestar').onclick = testarHarness;
$('harnessTeste').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); testarHarness(); } });
$('harnessModal').onclick = (e) => { if (e.target === $('harnessModal')) $('harnessModal').classList.remove('on'); };
