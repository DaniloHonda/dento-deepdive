// API falsa da demonstração: responde no navegador às mesmas rotas /api/* do server.py,
// com dados de exemplo. Nada sai daqui: não há servidor, conta nem dado real por trás.
// Carregado antes de app.js. Gerado por tools/montar_demo.py; edite aqui e rode o script de novo.
(function () {
  'use strict';
  const agora = Date.now();
  const HOJE = new Date(); HOJE.setHours(12, 0, 0, 0);
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const diaRel = n => { const d = new Date(HOJE); d.setDate(d.getDate() + n); return iso(d); };
  const espera = ms => new Promise(r => setTimeout(r, ms));

  // ---------- conversas ----------
  const conversas = {};
  function conv(id, titulo, pasta, horas, msgs) {
    const t0 = agora - horas * 3600e3;
    conversas[id] = { id, titulo, pasta, atualizado: t0 / 1000 + msgs.length * 40, contexto: '', resumo: '', corte: 0,
      mensagens: msgs.map(([role, text], i) => ({ role, text, t: t0 + i * 40000 })) };
  }
  conv('c1', 'Resumo da semana de recrutamento', 'Power BI', 0.3, [
    ['me', 'Me ajuda a montar o resumo da semana pro relatório de segunda? Foco em conversão por etapa.'],
    ['bot', 'Claro. Eu separaria em quatro partes:\n\n1. Volume da semana e a variação contra a anterior.\n2. Conversão em cada etapa, de triagem a decisão, destacando onde está a maior queda.\n3. Tempo de ciclo: mediana e P90. Se o P90 subiu, vale citar as vagas que puxaram a cauda.\n4. Duas ou três ações concretas, cada uma com um responsável.\n\nQuer que eu escreva a parte de conversão a partir dos números?'],
    ['me', 'Quero, pode escrever.'],
    ['bot', 'Na semana, a triagem converteu 41% das aplicações para entrevista, 3 pontos acima da semana anterior. A maior perda segue entre entrevista e decisão: só 28% avançam, e metade das recusas concentra-se em duas vagas de tecnologia.\n\nSugestão: revisar o perfil dessas duas vagas com os gestores antes da próxima rodada.']]);
  conv('c2', 'Ideias para o TCC: Grad-CAM', 'Wiki e conhecimento', 5, [
    ['me', 'Como explico o Grad-CAM em uma frase?'],
    ['bot', 'Ele pinta as regiões da imagem que mais empurraram a previsão do modelo. No retinógrafo, mostra se a rede olhou para as lesões ou para o fundo.']]);
  conv('c3', 'Script de backup cifrado', 'Código e OMP', 26, [
    ['me', 'Revisa meu script de backup?'],
    ['bot', 'Revisei. Dois pontos: use mktemp para o arquivo temporário e confira o código de saída do openssl antes de apagar o original.']]);
  conv('c4', 'Viagem de fim de ano', 'Pessoal', 50, [['me', 'Lista do que levar para a praia, 5 dias.'], ['bot', 'Aqui vai uma lista curta: protetor, chinelo, carregador, remédios de uso contínuo, documento e uma blusa para a noite.']]);
  conv('c5', 'Gastos de novembro', 'Agenda e tarefas', 80, [['me', 'Quanto gastei com mercado em novembro?'], ['bot', 'Em novembro foram R$ 1.240 em mercado, 8% abaixo de outubro.']]);
  conv('c6', 'Bolsa e juros: o que mudou', 'Notícias e mercado', 120, [['me', 'Resumo do mercado hoje'], ['bot', 'Ibovespa subiu 1,2% puxado por bancos; o dólar caiu para R$ 5,31 com a expectativa de corte de juros.']]);

  // ---------- notícias ----------
  const noticias = {
    data: diaRel(0),
    clima: { resumo: 'Parcialmente nublado, com pancadas no fim da tarde', min: 19, max: 29, chuva: 40, fonte: 'Climatempo' },
    itens: [
      ['ia', 'Modelos multimodais ganham espaço em triagem médica', 'Estudos comparam modelos gerais e especializados em exames de imagem.', 'Nature News'],
      ['ia', 'Agentes com ferramentas chegam às empresas', 'Times de dados adotam fluxos com vários agentes integrados a bancos e BI.', 'The Verge'],
      ['mercado', 'Ibovespa fecha em alta puxado por bancos', 'Índice sobe 1,2% com expectativa de corte de juros.', 'InfoMoney'],
      ['mercado', 'Dólar recua para R$ 5,31', 'Moeda americana cai pelo terceiro dia seguido.', 'Valor'],
      ['politica', 'Congresso vota orçamento do próximo ano', 'Sessão deve se estender até a madrugada.', 'Folha'],
      ['clima', 'Calor volta a São Paulo no fim de semana', 'Máximas devem passar de 31 °C a partir de sábado.', 'Climatempo'],
    ].map(([categoria, titulo, resumo, fonte], i) => ({ categoria, titulo, resumo, fonte, url: '#', publicado: `${diaRel(0)}T${pad(9 + i)}:00:00Z` }))
  };

  // ---------- agenda ----------
  const agenda = {};
  let seqEvento = 0;
  function evento(titulo, dia, h1, h2, cor, local = '', lembrete) {
    const id = 'ev' + (++seqEvento);
    agenda[id] = { id, titulo, inicio: `${diaRel(dia)}T${h1}:00-03:00`, fim: `${diaRel(dia)}T${h2}:00-03:00`, dia_inteiro: false, local, descricao: '', cor };
    if (lembrete !== undefined) agenda[id].lembrete = lembrete;
  }
  evento('Daily People Analytics', 0, '09:30', '09:45', 'verde', 'Teams', 5);
  evento('Revisão do dashboard de recrutamento', 0, '14:00', '15:00', 'azul', 'Sala 3', 30);
  evento('Academia', 0, '19:00', '20:00', 'roxo');
  evento('Banca do TCC: ensaio', 1, '10:00', '11:30', 'laranja', 'Mackenzie', 60);
  evento('Entrega do relatório semanal', 2, '17:00', '17:30', 'vermelho', '', 120);
  evento('Almoço com a família', 4, '12:30', '14:00', 'verde');
  const google = [
    { id: 'google_1', titulo: 'Dentista', inicio: `${diaRel(1)}T08:00:00-03:00`, fim: `${diaRel(1)}T08:40:00-03:00`, local: 'Consultório', descricao: '', origem: 'google', dia_inteiro: false },
    { id: 'google_2', titulo: 'Aniversário da Ana', inicio: diaRel(3), fim: diaRel(4), local: '', descricao: '', origem: 'google', dia_inteiro: true },
  ];

  // ---------- clima ----------
  function clima() {
    const h = new Date().getHours();
    const horas = Array.from({ length: 12 }, (_, i) => {
      const hh = (h + i) % 24, t = Math.round(23 + 5 * Math.sin((hh - 9) / 24 * 2 * Math.PI));
      const chuva = hh >= 16 && hh <= 20 ? 60 : 10;
      return { hora: pad(hh) + ':00', temp: t, chuva, descricao: chuva > 50 ? 'Pancadas de chuva' : 'Parcialmente nublado', icone: chuva > 50 ? 'chuva' : 'nuvem-sol' };
    });
    const nomes = [['Parcialmente nublado', 'nuvem-sol', 40], ['Trovoadas', 'trovoada', 80], ['Chuva fraca', 'chuva', 60], ['Céu limpo', 'sol', 5], ['Quase limpo', 'sol', 10], ['Nublado', 'nuvem', 30]];
    const dia = h >= 6 && h < 19;
    return {
      cidade: 'São Paulo', fonte: 'Open-Meteo (exemplo)', atualizado: Math.floor(agora / 1000),
      atual: { temp: horas[0].temp, sensacao: horas[0].temp + 2, umidade: 64, vento: 9, chuva_mm: 0, dia, descricao: 'Parcialmente nublado', icone: 'nuvem-sol' },
      proximas_horas: horas,
      dias: nomes.map(([descricao, icone, chuva], i) => ({ dia: diaRel(i), min: 18 + (i % 3), max: 27 + ((i * 2) % 5), chuva, descricao, icone, nascer: '05:14', por: '18:43' }))
    };
  }

  // ---------- investimentos (saída de investimentos.normalizar com uma carteira fictícia) ----------
  const INVEST = {"total": 54381.05, "lucro": 4081.05, "aplicado": 50300.0, "por_tipo": [{"tipo": "FIXED_INCOME", "rotulo": "Renda fixa", "valor": 32770.5, "n": 3, "pct": 60.3}, {"tipo": "EQUITY", "rotulo": "Ações", "valor": 7420.0, "n": 2, "pct": 13.6}, {"tipo": "SECURITY", "rotulo": "Previdência", "valor": 7300.0, "n": 1, "pct": 13.4}, {"tipo": "MUTUAL_FUND", "rotulo": "Fundos", "valor": 6890.55, "n": 1, "pct": 12.7}], "ativos": [{"nome": "CDB Banco Exemplo", "codigo": "", "tipo": "FIXED_INCOME", "tipo_rotulo": "Renda fixa", "subtipo": "CDB", "valor": 18250.4, "aplicado": 16000.0, "lucro": 2250.4, "quantidade": null, "preco": null, "rent_mes": null, "rent_12m": 12.1, "taxa": null, "indexador": "CDI", "taxa_indexador": 110.0, "vencimento": "2027-08-15", "emissor": "Banco Exemplo", "data": ""}, {"nome": "Tesouro IPCA+ 2035", "codigo": "", "tipo": "FIXED_INCOME", "tipo_rotulo": "Renda fixa", "subtipo": "Tesouro", "valor": 9420.1, "aplicado": 8800.0, "lucro": 620.1, "quantidade": null, "preco": null, "rent_mes": null, "rent_12m": null, "taxa": 6.2, "indexador": "IPCA", "taxa_indexador": null, "vencimento": "2035-05-15", "emissor": "", "data": ""}, {"nome": "Previdência PGBL Exemplo", "codigo": "", "tipo": "SECURITY", "tipo_rotulo": "Previdência", "subtipo": "PGBL", "valor": 7300.0, "aplicado": 6900.0, "lucro": 400.0, "quantidade": null, "preco": null, "rent_mes": null, "rent_12m": null, "taxa": null, "indexador": "", "taxa_indexador": null, "vencimento": "", "emissor": "", "data": ""}, {"nome": "Fundo Multimercado Exemplo", "codigo": "", "tipo": "MUTUAL_FUND", "tipo_rotulo": "Fundos", "subtipo": "Multimercado", "valor": 6890.55, "aplicado": 6500.0, "lucro": 390.55, "quantidade": null, "preco": null, "rent_mes": null, "rent_12m": 9.8, "taxa": null, "indexador": "", "taxa_indexador": null, "vencimento": "", "emissor": "", "data": ""}, {"nome": "LCI Exemplo", "codigo": "", "tipo": "FIXED_INCOME", "tipo_rotulo": "Renda fixa", "subtipo": "LCI", "valor": 5100.0, "aplicado": 5000.0, "lucro": 100.0, "quantidade": null, "preco": null, "rent_mes": null, "rent_12m": null, "taxa": null, "indexador": "CDI", "taxa_indexador": 95.0, "vencimento": "2027-01-10", "emissor": "Banco Exemplo", "data": ""}, {"nome": "ITUB4", "codigo": "ITUB4", "tipo": "EQUITY", "tipo_rotulo": "Ações", "subtipo": "Ação", "valor": 4180.0, "aplicado": 3700.0, "lucro": 480.0, "quantidade": 110.0, "preco": 38.0, "rent_mes": 2.4, "rent_12m": null, "taxa": null, "indexador": "", "taxa_indexador": null, "vencimento": "", "emissor": "", "data": ""}, {"nome": "HGLG11", "codigo": "HGLG11", "tipo": "EQUITY", "tipo_rotulo": "Ações", "subtipo": "FII", "valor": 3240.0, "aplicado": 3400.0, "lucro": -160.0, "quantidade": 20.0, "preco": 162.0, "rent_mes": -1.1, "rent_12m": null, "taxa": null, "indexador": "", "taxa_indexador": null, "vencimento": "", "emissor": "", "data": ""}], "vencimentos": [{"nome": "LCI Exemplo", "vencimento": "2027-01-10", "valor": 5100.0}, {"nome": "CDB Banco Exemplo", "vencimento": "2027-08-15", "valor": 18250.4}, {"nome": "Tesouro IPCA+ 2035", "vencimento": "2035-05-15", "valor": 9420.1}], "atualizado": 1796171649};

  // ---------- personalizar (harness): mesmo formato do harness.py, só em memória ----------
  const MODELOS_DEMO = { 'claude-haiku-5-5': 'Haiku 5.5', 'claude-sonnet-5': 'Sonnet 5', 'claude-opus-5-5': 'Opus 5.5' };
  const harness = { instrucoes: '', modelo_padrao: 'claude-opus-5-5', contextos: { financas: true, investimentos: true, agenda: true, clima: true } };
  const PALAVRAS_H = { financas: /finan|gast|dinheiro|despes|renda|salari|fatura|cartao|orcamento|extrato/, investimentos: /invest|carteira|cdb|tesouro|acoes|fundo|rendiment/,
    agenda: /agenda|compromisso|reuniao|evento|amanha|hoje|semana|lembrete/, clima: /clima|chuva|chover|temperatura|frio|calor|previsao/ };
  function previaHarness(texto) {
    const t = texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const fontes = Object.keys(PALAVRAS_H).filter(f => harness.contextos[f] && PALAVRAS_H[f].test(t));
    const agora = new Date().toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    let s = `Você é o Dento, o assistente pessoal do Danilo, respondendo pelo app Dento.\nAgora: ${agora} (America/Sao_Paulo).\n\nComo responder:\n- Português do Brasil, direto.\n- Use os blocos "Dados do app" abaixo: foram buscados agora no servidor para esta pergunta.`;
    if (harness.instrucoes.trim()) s += '\n\nInstruções pessoais do Danilo (siga sempre):\n' + harness.instrucoes.trim();
    if (fontes.length) s += '\n\nDados do app (buscados agora):\n\n' + fontes.map(f => `### ${f}\n(na demonstração, os dados fictícios desta página)`).join('\n\n');
    return { sistema: s, fontes };
  }

  // ---------- finanças: análise mensal sintética, determinística por mês ----------
  function aleatorio(semente) { let s = semente >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const CATS = [['Alimentação', 1680], ['Mercado', 1240], ['Transporte', 520], ['Assinaturas', 189], ['Saúde', 340], ['Lazer', 610], ['Casa', 450], ['Educação', 300]];
  const LUGARES = [['iFood', 'Alimentação'], ['Pão de Açúcar', 'Mercado'], ['Uber', 'Transporte'], ['Spotify', 'Assinaturas'], ['Drogasil', 'Saúde'], ['Cinemark', 'Lazer'], ['Leroy Merlin', 'Casa'], ['Udemy', 'Educação'], ['Starbucks', 'Alimentação'], ['Carrefour', 'Mercado']];
  function mesesAte(mes, n) {
    const [a, m] = mes.split('-').map(Number), r = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(a, m - 1 - i, 1); r.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }
    return r;
  }
  function gastoMes(mes) { const r = aleatorio(Number(mes.replace('-', ''))); return Math.round(4300 + r() * 1400); }
  function transacoes(mes) {
    const r = aleatorio(Number(mes.replace('-', '')) * 7);
    const [a, m] = mes.split('-').map(Number), dias = new Date(a, m, 0).getDate();
    const corrente = mes === iso(HOJE).slice(0, 7), ultimo = corrente ? HOJE.getDate() : dias;
    const lista = [];
    for (let d = 1; d <= ultimo; d++) {
      const n = Math.floor(r() * 3) + (r() < 0.3 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const [nome, cat] = LUGARES[Math.floor(r() * LUGARES.length)];
        const valor = Math.round((cat === 'Mercado' ? 90 + r() * 260 : cat === 'Casa' ? 60 + r() * 300 : 15 + r() * 95) * 100) / 100;
        lista.push({ date: `${mes}-${pad(d)}T12:00:00`, description: nome, category: cat, amount: valor, _conta_nome: 'Cartão XP', _conta_tipo: 'CREDIT_CARD' });
      }
    }
    if (ultimo >= 5) lista.push({ date: `${mes}-05T09:00:00`, description: 'Salário', category: 'Salário', amount: 7800, _conta_nome: 'Conta Corrente', _conta_tipo: 'CHECKING_ACCOUNT' });
    if (ultimo >= 10) lista.push({ date: `${mes}-10T09:00:00`, description: 'Aluguel', category: 'Casa', amount: -1900, _conta_nome: 'Conta Corrente', _conta_tipo: 'CHECKING_ACCOUNT' });
    return lista.sort((x, y) => y.date.localeCompare(x.date));
  }
  function gastoDe(t) { return t._conta_tipo === 'CREDIT_CARD' ? Math.max(0, t.amount) : Math.max(0, -t.amount); }
  function analise(mes) {
    const [a, m] = mes.split('-').map(Number), ndias = new Date(a, m, 0).getDate();
    const corrente = mes === iso(HOJE).slice(0, 7), hojeDia = corrente ? HOJE.getDate() : ndias;
    const txs = transacoes(mes), gastos = txs.filter(t => gastoDe(t) > 0);
    const porDia = Array(ndias).fill(0); gastos.forEach(t => { porDia[Number(t.date.slice(8, 10)) - 1] += gastoDe(t); });
    const gasto_diario = porDia.map((v, i) => ({ dia: i + 1, valor: i + 1 > hojeDia ? null : Math.round(v * 100) / 100, dia_semana: (new Date(a, m - 1, i + 1).getDay() + 6) % 7 }));
    const gasto = Math.round(gastos.reduce((s, t) => s + gastoDe(t), 0) * 100) / 100;
    const renda = (hojeDia >= 5 ? 7800 : 0) + (m % 3 === 0 ? 1200 : 0);
    const porCat = {}; gastos.forEach(t => { porCat[t.category] = (porCat[t.category] || 0) + gastoDe(t); });
    const r = aleatorio(m * 31 + a);
    const categorias = Object.entries(porCat).sort((x, y) => y[1] - x[1]).map(([categoria, v]) => ({ categoria, valor: Math.round(v * 100) / 100, variacao_pct: Math.round((r() * 50 - 20) * 10) / 10 }));
    const pico = gasto_diario.filter(d => d.valor).reduce((p, d) => (!p || d.valor > p.valor ? d : p), null);
    const somaSem = Array(7).fill(0), nSem = Array(7).fill(0);
    gasto_diario.forEach(d => { if (d.valor !== null) { somaSem[d.dia_semana] += d.valor; nSem[d.dia_semana]++; } });
    const dia_semana = somaSem.map((s, i) => ({ dia_semana: i, media: nSem[i] ? Math.round(s / nSem[i] * 100) / 100 : null }));
    const maisCaro = dia_semana.reduce((p, d) => (d.media !== null && (p === null || d.media > dia_semana[p].media) ? d.dia_semana : p), null);
    let acc = 0; const atual = gasto_diario.map(d => (d.valor === null ? null : Math.round((acc += d.valor) * 100) / 100));
    const anteriorTotal = gastoMes(mesesAte(mes, 2)[0]); const anterior = Array.from({ length: ndias }, (_, i) => Math.round(anteriorTotal * (i + 1) / ndias));
    let projecao = null, fechamento = null;
    if (corrente && hojeDia < ndias) {
      const ritmo = acc / hojeDia; fechamento = Math.round(acc + ritmo * (ndias - hojeDia));
      projecao = Array.from({ length: ndias }, (_, i) => (i + 1 < hojeDia ? null : Math.round(acc + ritmo * (i + 1 - hojeDia))));
    }
    const lugares = {}; gastos.forEach(t => { const l = lugares[t.description] || (lugares[t.description] = { nome: t.description, valor: 0, n: 0 }); l.valor += gastoDe(t); l.n++; });
    const top = Object.values(lugares).sort((x, y) => y.valor - x.valor).slice(0, 5).map(l => ({ ...l, valor: Math.round(l.valor * 100) / 100 }));
    const maiores = gastos.slice().sort((x, y) => gastoDe(y) - gastoDe(x)).slice(0, 5).map(t => ({ data: t.date.slice(0, 10), descricao: t.description, valor: gastoDe(t) }));
    const serie = mesesAte(mes, 6).map(mm => ({ mes: mm, gasto_total: mm === mes ? gasto : gastoMes(mm) }));
    const sobra = Math.round((renda - gasto) * 100) / 100;
    const catTop = categorias[0] || { categoria: 'Alimentação', variacao_pct: 0 };
    return {
      mes, parcial: false, cache_velho: false,
      leituras: [
        { texto: renda ? `Você gastou ${Math.round(gasto / renda * 100)}% da renda${corrente ? ' até agora' : ''}; sobraram ${sobra.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.` : 'Começo de mês: a renda ainda não entrou.' },
        { texto: `${catTop.categoria} lidera os gastos, ${catTop.variacao_pct >= 0 ? 'acima' : 'abaixo'} do mês anterior (${catTop.variacao_pct.toLocaleString('pt-BR')}%).` },
        { texto: 'Assinaturas somam R$ 189/mês em 4 serviços recorrentes.' }],
      cabecalho: { renda, gasto, sobra, taxa_poupanca: renda ? Math.round(sobra / renda * 1000) / 10 : null, aplicacoes: 1500 },
      renda: { origens: (hojeDia >= 5 ? [{ origem: 'Salário', valor: 7800 }] : []).concat(renda > 7800 ? [{ origem: 'Freela', valor: 1200 }] : []), mes_anterior: 7800 },
      fluxo: { categorias, contas: [{ conta: 'Cartão XP', valor: Math.round((gasto - (hojeDia >= 10 ? 1900 : 0)) * 100) / 100 }].concat(hojeDia >= 10 ? [{ conta: 'Conta Corrente', valor: 1900 }] : []) },
      gasto_diario, pico_diario: pico ? { dia: pico.dia, valor: pico.valor } : null,
      dia_semana, dia_semana_mais_caro: maisCaro,
      acumulado_diario: { atual, anterior, projecao }, projecao_fechamento: fechamento, saldo_previsto: fechamento === null ? null : Math.round(renda - fechamento),
      serie_meses: serie,
      recorrentes: [{ descricao: 'Spotify', valor_medio_mensal: 21.9, meses: 6 }, { descricao: 'Netflix', valor_medio_mensal: 44.9, meses: 6 }, { descricao: 'Academia', valor_medio_mensal: 99.9, meses: 5 }, { descricao: 'iCloud', valor_medio_mensal: 22.3, meses: 6 }],
      estabelecimentos: top, maiores_gastos: maiores,
      cartao: { atual: Math.round((gasto - (hojeDia >= 10 ? 1900 : 0)) * 100) / 100, anterior: anteriorTotal - 1900 },
      compromissos: { disponivel: true, total: 880, por_mes: [1, 2, 3].map(i => { const d = new Date(a, m - 1 + i, 1); return { mes: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, valor: [380, 380, 120][i - 1] }; }) },
      fora_do_padrao: pico ? [{ tipo: 'dia', data: `${mes}-${pad(pico.dia)}`, valor: pico.valor }] : []
    };
  }

  // ---------- respostas do chat ----------
  function resposta(texto) {
    const t = texto.toLowerCase();
    const evs = Object.values(agenda).concat(google);
    const lista = dia => evs.filter(e => e.inicio.slice(0, 10) === diaRel(dia)).sort((x, y) => x.inicio.localeCompare(y.inicio))
      .map(e => `• ${e.dia_inteiro ? 'dia todo' : e.inicio.slice(11, 16)} ${e.titulo}${e.local ? ' (' + e.local + ')' : ''}`).join('\n') || '• nada marcado';
    if (/amanh/.test(t)) return `Amanhã você tem:\n\n${lista(1)}\n\nQuer que eu te lembre de algo antes de algum deles?`;
    if (/agenda|hoje|compromisso|reuni/.test(t)) return `Hoje você tem:\n\n${lista(0)}\n\nO lembrete de cada um chega como notificação no horário que você escolheu no evento.`;
    if (/finan|gast|dinheiro|cart/.test(t)) {
      const a = analise(iso(HOJE).slice(0, 7));
      return `Resumo do mês até agora:\n\n• Renda: R$ ${a.cabecalho.renda.toLocaleString('pt-BR')}\n• Gasto: R$ ${a.cabecalho.gasto.toLocaleString('pt-BR')}\n• Maior categoria: ${a.fluxo.categorias[0].categoria}\n\nA tela de Finanças tem o detalhe por dia, categoria e estabelecimento.`;
    }
    if (/invest|carteira|cdb|a[cç][aã]o/.test(t)) return `Sua carteira soma R$ ${INVEST.total.toLocaleString('pt-BR')}, com ${INVEST.por_tipo[0].pct.toLocaleString('pt-BR')}% em ${INVEST.por_tipo[0].rotulo.toLowerCase()}. O próximo vencimento é ${INVEST.vencimentos[0].nome}.`;
    if (/tempo|clima|chuva|calor|frio/.test(t)) { const c = clima(); return `Agora faz ${c.atual.temp}° em ${c.cidade}, ${c.atual.descricao.toLowerCase()}. Hoje: mínima de ${c.dias[0].min}° e máxima de ${c.dias[0].max}°, ${c.dias[0].chuva}% de chance de chuva.`; }
    if (/script|c[oó]digo|python|bug/.test(t)) return 'Posso revisar, sim. No app de verdade eu leio o arquivo direto do servidor e respondo com o trecho corrigido. Nesta demonstração eu só tenho respostas prontas, mas a conversa, a fila e o título automático funcionam como no app.';
    return 'Esta é uma demonstração: eu respondo com textos prontos, sem modelo de linguagem por trás. Tente perguntar sobre a agenda de amanhã, o tempo, seus gastos ou seus investimentos.\n\nNo app de verdade, quem responde é o agente Hermes, rodando no meu servidor.';
  }
  function temaDe(texto) {
    const t = texto.toLowerCase();
    if (/agenda|amanh|hoje|reuni/.test(t)) return 'Agenda e tarefas';
    if (/finan|gast|invest|mercado|bolsa/.test(t)) return 'Notícias e mercado';
    if (/script|c[oó]digo|python/.test(t)) return 'Código e OMP';
    return 'Pessoal';
  }

  // ---------- roteador ----------
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  function respostaStream(cid, texto, tPergunta) {
    const enc = new TextEncoder(), partes = texto.match(/\S+\s*/g) || [texto];
    return new Response(new ReadableStream({
      async start(ctrl) {
        await espera(450);  // "pensando"
        for (const p of partes) { ctrl.enqueue(enc.encode('data: ' + JSON.stringify({ d: p }) + '\n\n')); await espera(28 + Math.random() * 40); }
        const c = conversas[cid];
        if (c) {
          c.mensagens.push({ role: 'bot', text: texto, t: Date.now() });
          c.atualizado = Date.now() / 1000;
          if (c.titulo === 'Conversa' || !c.titulo) { c.titulo = (c.mensagens[0].text.split('\n')[0] || 'Conversa').slice(0, 48); c.pasta = temaDe(c.mensagens[0].text); }
        }
        ctrl.enqueue(enc.encode('data: {"fim": true}\n\n'));
        ctrl.close();
      }
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }

  async function rota(url, opts) {
    const u = new URL(url, location.href), p = u.pathname.replace(/^.*\/api\//, '/api/'), q = u.searchParams;
    const metodo = (opts.method || 'GET').toUpperCase();
    let corpo = {};
    if (metodo === 'POST' && typeof opts.body === 'string') { try { corpo = JSON.parse(opts.body); } catch (e) {} }
    await espera(110);  // latência de rede de mentira (fixa: respostas chegam na ordem dos pedidos)

    if (p === '/api/me') return json({ ok: true });
    if (p === '/api/uso') return json({ janelas: [{ nome: 'Sessão (5 h)', usado: 23, restante: 77, reinicia: '3 h 12 min', quando: 'hoje' }, { nome: 'Semana', usado: 41, restante: 59, reinicia: '4 dias', quando: 'segunda' }], atualizado: new Date().toTimeString().slice(0, 5) });
    if (p === '/api/conversas') return json(Object.values(conversas).map(c => ({ id: c.id, titulo: c.titulo, atualizado: c.atualizado, pasta: c.pasta || '', rodando: false })).sort((x, y) => y.atualizado - x.atualizado));
    if (p === '/api/conversa' && metodo === 'GET') { const c = conversas[q.get('id')]; return c ? json({ ...c, rodando: false }) : json({ erro: 'conversa não encontrada' }, 404); }
    if (p === '/api/conversa' && metodo === 'POST') {
      const c = conversas[corpo.id] || (conversas[corpo.id] = { id: corpo.id, pasta: '' });
      Object.assign(c, { titulo: c.titulo && c.titulo !== 'Conversa' ? c.titulo : (corpo.titulo || 'Conversa'), mensagens: corpo.mensagens || [], contexto: corpo.contexto || '', resumo: corpo.resumo || '', corte: corpo.corte || 0, atualizado: Date.now() / 1000 });
      return json({ ok: true });
    }
    if (p === '/api/conversa/renomear') { if (conversas[corpo.id]) conversas[corpo.id].titulo = String(corpo.titulo).slice(0, 80); return json({ ok: true }); }
    if (p === '/api/conversa/pasta') { if (conversas[corpo.id]) conversas[corpo.id].pasta = corpo.pasta || ''; return json({ ok: true }); }
    if (p === '/api/conversa/apagar') { delete conversas[corpo.id]; return json({ ok: true }); }
    if (p === '/api/conversa/wiki') {
      const c = conversas[corpo.id]; if (!c) return json({ erro: 'conversa não encontrada' }, 404);
      const slug = (c.titulo || 'conversa').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
      const novo = !c._wiki; c._wiki = true;
      return json({ caminho: `raw/transcripts/dento-${diaRel(0)}-${slug}-${c.id}.md`, novo, mensagens: c.mensagens.length });
    }
    if (p === '/api/busca') {
      const termo = (q.get('q') || '').toLowerCase();
      return json(Object.values(conversas).filter(c => (c.titulo + ' ' + c.mensagens.map(m => m.text).join(' ')).toLowerCase().includes(termo)).map(c => c.id));
    }
    if (p === '/api/chat' && metodo === 'POST') {
      const cid = corpo.session;
      if (!corpo.stream) return json({ resposta: 'Resumo: a conversa tratou dos pontos acima; nada pendente. (demonstração)' });
      const c = conversas[cid] || (conversas[cid] = { id: cid, titulo: 'Conversa', pasta: '', mensagens: [], contexto: '', resumo: '', corte: 0 });
      const texto = String(corpo.message || '').replace(/^\[Contexto[\s\S]*?\]\n\n/, '');
      const t = Date.now();
      c.mensagens.push({ role: 'me', text: texto, t, imgs: corpo.images || [] });
      return respostaStream(cid, resposta(texto), t);
    }
    if (p === '/api/chat/acompanhar') return json({ erro: 'nada em andamento' }, 404);
    if (p === '/api/chat/parar') return json({ ok: true });
    if (p === '/api/upload') return json({ caminho: '/demo/uploads/arquivo', nome: 'arquivo', tamanho: 0 });
    if (p === '/api/anexos') return json([]);
    if (p === '/api/stt') return json({ texto: 'Qual é a minha agenda de amanhã?' });
    if (p === '/api/noticias/dias') return json([diaRel(0)]);
    if (p === '/api/noticias') {
      if (q.get('dia') && q.get('dia') !== noticias.data) return json({ erro: 'notícias não encontradas para este dia' }, 404);
      const cat = q.get('cat') || '', termo = (q.get('q') || '').toLowerCase();
      return json({ ...noticias, itens: noticias.itens.filter(i => (!cat || i.categoria === cat) && (!termo || (i.titulo + i.resumo + i.fonte).toLowerCase().includes(termo))) });
    }
    if (p === '/api/agenda' && metodo === 'GET') {
      const de = q.get('de'), ate = q.get('ate');
      return json(Object.values(agenda).filter(e => e.fim.slice(0, 10) >= de && e.inicio.slice(0, 10) <= ate).sort((x, y) => x.inicio.localeCompare(y.inicio)));
    }
    if (p === '/api/agenda/google') {
      const de = q.get('inicio'), ate = q.get('fim');
      return json({ eventos: google.filter(e => e.inicio.slice(0, 10) >= de && e.inicio.slice(0, 10) <= ate), erro: null });
    }
    if (p === '/api/agenda' && metodo === 'POST') { const id = 'ev' + (++seqEvento); agenda[id] = { id, ...corpo }; return json({ id }); }
    const mAgenda = p.match(/^\/api\/agenda\/([\w-]+)(\/apagar)?$/);
    if (mAgenda && metodo === 'POST') {
      if (mAgenda[2]) delete agenda[mAgenda[1]]; else agenda[mAgenda[1]] = { id: mAgenda[1], ...corpo };
      return json({ ok: true });
    }
    if (p === '/api/clima') return json(clima());
    if (p === '/api/investimentos') return json({ ...INVEST, atualizado: Math.floor(Date.now() / 1000) });
    if (p === '/api/financas/analise') return json(analise(q.get('mes')));
    if (p === '/api/financas/transacoes') {
      const termo = (q.get('q') || '').toLowerCase(), cat = q.get('categoria') || '';
      return json({ transacoes: transacoes(q.get('mes')).filter(t => (!termo || t.description.toLowerCase().includes(termo)) && (!cat || t.category === cat)) });
    }
    if (p === '/api/harness' && metodo === 'GET') return json({ ...harness, modelos: MODELOS_DEMO });
    if (p === '/api/harness' && metodo === 'POST') {
      if (corpo.modelo_padrao && MODELOS_DEMO[corpo.modelo_padrao]) harness.modelo_padrao = corpo.modelo_padrao;
      if (typeof corpo.instrucoes === 'string') harness.instrucoes = corpo.instrucoes.slice(0, 8000);
      if (corpo.contextos) Object.keys(harness.contextos).forEach(k => { if (k in corpo.contextos) harness.contextos[k] = !!corpo.contextos[k]; });
      return json({ ...harness, modelos: MODELOS_DEMO });
    }
    if (p === '/api/harness/previa') return json(previaHarness(q.get('texto') || ''));
    if (p.startsWith('/api/push/')) return json({ public_key: 'demo', ok: true });
    return json({ erro: 'rota inexistente na demonstração' }, 404);
  }

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = function (url, opts = {}) {
    const s = typeof url === 'string' ? url : url.url;
    if (/^\/api\/|\/api\//.test(s) && !/^https?:\/\/(?!localhost|127\.0\.0\.1)/.test(s)) return rota(s, opts);
    return fetchOriginal(url, opts);
  };

  // Sem service worker, push ou pedido de permissão na demonstração
  // `ready` nunca resolve: o app não tenta mostrar notificação nem registrar push
  const swFalso = { register: () => Promise.resolve({}), ready: new Promise(() => {}), getRegistration: () => Promise.resolve(undefined), addEventListener() {} };
  try { Object.defineProperty(navigator, 'serviceWorker', { value: swFalso, configurable: true }); } catch (e) {}
  try { delete window.PushManager; } catch (e) {}
  window.Notification = { permission: 'denied', requestPermission: () => Promise.resolve('denied') };
})();
