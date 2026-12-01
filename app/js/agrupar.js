// Funções puras da gaveta de conversas, da folha de tema e das Recentes da Home. Testadas em tests/test_agrupar.py e tests/test_fase2e.py.
function diaDoCalendario(ms) { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
// atualizado do servidor é epoch em segundos; valores acima de 1e11 já vêm em ms (defensivo para o histórico Telegram)
function msDeAtualizado(atualizado) { const v = Number(atualizado) || 0; return v > 1e11 ? v : v * 1000; }
// Dia: Hoje, Ontem, Esta semana (2 a 6 dias corridos atrás), Mais antigas. Data futura conta como Hoje.
function agruparPorData(conversas, agora = new Date()) {
  const hoje = diaDoCalendario(agora.getTime());
  const grupos = [['Hoje', []], ['Ontem', []], ['Esta semana', []], ['Mais antigas', []]];
  conversas.forEach(c => {
    const dias = Math.round((hoje - diaDoCalendario(msDeAtualizado(c.atualizado))) / 864e5);
    const i = dias <= 0 ? 0 : dias === 1 ? 1 : dias <= 6 ? 2 : 3;
    grupos[i][1].push(c);
  });
  return grupos.filter(g => g[1].length).map(([nome, itens]) => ({ nome, itens }));
}
// Tema: pasta; vazio vira "Sem pasta", que fica por último
function agruparPorPasta(conversas) {
  const mapa = new Map();
  conversas.forEach(c => { const nome = c.pasta || 'Sem pasta'; if (!mapa.has(nome)) mapa.set(nome, []); mapa.get(nome).push(c); });
  const nomes = [...mapa.keys()].sort((a, b) => a === 'Sem pasta' ? 1 : b === 'Sem pasta' ? -1 : a.localeCompare(b, 'pt-BR'));
  return nomes.map(nome => ({ nome, itens: mapa.get(nome) }));
}
// Opções da folha de tema: Automático (valor '') + temas fixos; atual = pasta da conversa, Automático se não for tema fixo
function opcoesTema(temas, pastaAtual) {
  return [{ rotulo: 'Automático', valor: '', atual: !temas.includes(pastaAtual) },
    ...temas.map(t => ({ rotulo: t, valor: t, atual: t === pastaAtual }))];
}
const LIMITE_RECENTES = 3;
// Recentes da Home: atualizado desc (msDeAtualizado cobre segundos e ms); devolve cópia, não muta a entrada
function ordenarRecentes(conversas) { return conversas.slice().sort((a, b) => msDeAtualizado(b.atualizado) - msDeAtualizado(a.atualizado)); }
// Sem expandir: as LIMITE_RECENTES primeiras; expandido: todas
function recentesVisiveis(ordenadas, expandido) { return expandido ? ordenadas : ordenadas.slice(0, LIMITE_RECENTES); }
if (typeof module !== 'undefined') module.exports = { agruparPorData, agruparPorPasta, opcoesTema, ordenarRecentes, recentesVisiveis, LIMITE_RECENTES };
