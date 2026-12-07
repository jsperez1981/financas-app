// Regras do app de financas. Funcoes puras, sem tela. Valores em centavos (inteiros).
(function (root) {
  'use strict';
  const VERSAO_ARQUIVO = 1;
  const DIA_FECHAMENTO = 28;          // compra no dia 28 ou depois vai para a fatura seguinte
  const TRANSPORTE_CENT = 15000;      // teto fixo do Transporte
  const CATEGORIAS = ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao'];
  const NOME_CAT = { alimentacao: 'Alimentação', transporte: 'Transporte', diversos: 'Diversos', saude: 'Saúde', educacao: 'Educação',
    assinaturas: 'Assinaturas', seguros: 'Seguros', moradia: 'Moradia', dividas: 'Dívidas', previdencia: 'Previdência',
    tarifas: 'Tarifas e juros', receitas: 'Receitas', neutros: 'Neutros', ipva: 'IPVA' };
  const ENVELOPE = { alimentacao: 'alimentacao', transporte: 'transporte', diversos: 'diversos', saude: 'diversos', educacao: 'diversos' };
  const TIPOS = ['pix', 'debito', 'credito', 'dinheiro'];

  const cent = v => Math.round(Number(v) * 100);
  const reais = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mesDe = data => data.slice(0, 7);
  const somaMes = (mes, n) => {
    let [a, m] = mes.split('-').map(Number);
    m += n; a += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    return `${a}-${String(m).padStart(2, '0')}`;
  };

  // Mes do teto da parcela i (1..n) de um lancamento.
  // Credito: ate o dia 27 cai na fatura que vence no mes seguinte; do dia 28 em diante, na outra.
  // PIX, debito e dinheiro: o proprio mes.
  function mesTeto(lanc, i = 1) {
    const base = mesDe(lanc.data);
    if (lanc.tipo !== 'credito') return base;
    const dia = Number(lanc.data.slice(8, 10));
    return somaMes(base, (dia >= DIA_FECHAMENTO ? 2 : 1) + (i - 1));
  }

  // Valida um lancamento novo. Devolve lista de erros (vazia = ok).
  function validar(l) {
    const e = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.data || '')) e.push('Informe a data.');
    if (!(l.valorCent > 0)) e.push('Informe um valor maior que zero.');
    if (!TIPOS.includes(l.tipo)) e.push('Escolha o tipo.');
    if (!CATEGORIAS.includes(l.categoria)) e.push('Escolha a categoria.');
    if (!(l.descricao || '').trim()) e.push('Escreva a descrição.');
    if (l.tipo === 'credito' && l.cartao !== '1760') e.push('No crédito, o cartão é o 1760.');
    if (l.tipo !== 'credito' && !['itau', 'bradesco'].includes(l.conta)) e.push('Escolha a conta.');
    const n = Number(l.parcelas || 1);
    if (!(Number.isInteger(n) && n >= 1 && n <= 48)) e.push('Parcelas entre 1 e 48.');
    if (n > 1 && l.tipo !== 'credito') e.push('Compra parcelada só existe no cartão.');
    return e;
  }

  // Expande lancamentos manuais em "pesos" por mes de teto (uma linha por parcela).
  function pesos(lancs) {
    const out = [];
    for (const l of lancs) {
      if (l.origem === 'historico' || !CATEGORIAS.includes(l.categoria)) continue;
      const n = Number(l.parcelas || 1);
      for (let i = 1; i <= n; i++) out.push({ id: l.id, mes: mesTeto(l, i), cat: l.categoria, env: ENVELOPE[l.categoria], valor: l.valorCent, parcela: i, de: n, data: l.data, tipo: l.tipo });
    }
    return out;
  }

  // Configuracao de um mes vinda do arquivo de atualizacao.
  // { teto, aPartirDe?, soConta?, automaticos:[{grupo,desc,valor,noTeto,cat?,status}], folgas:[{desc,valor,comprovado}] }
  function livreDoMes(cfg) {
    if (!cfg) return null;
    const teto = cent(cfg.teto);
    const noTeto = (cfg.automaticos || []).filter(a => a.noTeto).reduce((s, a) => s + cent(a.valor), 0);
    const folga = (cfg.folgas || []).filter(f => f.comprovado === true).reduce((s, f) => s + cent(f.valor), 0);
    return teto - noTeto + folga;
  }

  // Divide o livre: Transporte 150, o resto metade para Alimentacao, e o centavo que sobrar vai para Diversos.
  function envelopes(livreCent) {
    const resto = livreCent - TRANSPORTE_CENT;
    const alimentacao = Math.floor(resto / 2);
    return { transporte: TRANSPORTE_CENT, alimentacao, diversos: resto - alimentacao };
  }

  // Situacao do mes: limites, gasto por envelope e quanto ainda pode gastar.
  function situacao(mes, cfg, lancs) {
    const livre = livreDoMes(cfg);
    if (livre === null) return null;
    const env = envelopes(livre);
    const gasto = { alimentacao: 0, transporte: 0, diversos: 0 };
    const porCat = {};
    for (const p of pesos(lancs)) {
      if (p.mes !== mes) continue;
      if (cfg.soConta && p.tipo === 'credito') continue;
      if (cfg.aPartirDe && p.data < cfg.aPartirDe) continue;
      gasto[p.env] += p.valor; porCat[p.cat] = (porCat[p.cat] || 0) + p.valor;
    }
    const totalGasto = gasto.alimentacao + gasto.transporte + gasto.diversos;
    const comprometidoProx = pesos(lancs).filter(p => p.mes === somaMes(mes, 1) && p.tipo === 'credito').reduce((s, p) => s + p.valor, 0);
    const estourado = Object.fromEntries(Object.keys(env).map(k => [k, gasto[k] > env[k]]));
    return { mes, teto: cent(cfg.teto), livre, env, gasto, porCat, totalGasto, disponivel: livre - totalGasto, comprometidoProx, estourado };
  }


  // ---------- Caixa (saldo real e provisoes) ----------
  // Saldo real = saldo do ultimo extrato menos PIX, debito e dinheiro registrados depois da data do extrato (ate hoje).
  // Credito nao mexe no saldo: sai na fatura. Provisoes nao mudam o saldo.
  function saldoReal(saldo, lancs, hojeISO) {
    if (!saldo) return null;
    let v = cent(saldo.valor);
    for (const l of lancs) {
      if (l.origem === 'historico' || l.tipo === 'credito' || !CATEGORIAS.includes(l.categoria)) continue;
      if (l.data > saldo.data && l.data <= hojeISO) v -= l.valorCent;
    }
    return v;
  }

  // ---------- Contas emitidas (so a pagar; sempre pela conta Itau) ----------
  const CONTAS = ['luz', 'gas', 'aluguel', 'condominio', 'internet', 'outra'];
  const NOME_CONTA_FIXA = { luz: 'Luz', gas: 'Gás', aluguel: 'Aluguel', condominio: 'Condomínio', internet: 'Internet/TV', outra: 'Outra' };
  const semAcento = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  // Chave da conta fixa de uma estimativa (automatico) ou provisao: campo `chave` (arquivo novo) ou pelo nome
  // (arquivo antigo): so automatico de moradia fora do cartao, ou provisao de debito.
  function chaveDe(x, ehProvisao) {
    if (!x) return null;
    if (x.chave) return CONTAS.includes(x.chave) && x.chave !== 'outra' ? x.chave : null;
    if (ehProvisao ? x.tipo !== 'D' : (x.grupo !== 'moradia' || x.cartao)) return null;
    const d = semAcento(x.desc);
    return ['luz', 'gas', 'aluguel', 'condominio', 'internet'].find(k => d.startsWith(k)) || null;
  }
  const baseDe = x => x.base === 'media6' ? 'média 6 meses' : x.base === 'ultimo' ? 'último valor' : (['luz', 'gas'].includes(chaveDe(x)) ? 'média 6 meses' : 'último valor');
  const ativas = contas => (contas || []).filter(c => c.status !== 'paga');

  function validarConta(c, hojeISO) {
    const e = [];
    if (!CONTAS.includes(c.chave)) e.push('Escolha a conta.');
    if (c.chave === 'outra' && !(c.descricao || '').trim()) e.push('Escreva a descrição.');
    if (!(c.valorCent > 0)) e.push('Informe um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.vencimento || '')) e.push('Informe o vencimento.');
    else if (hojeISO && mesDe(c.vencimento) < mesDe(hojeISO)) e.push('Vencimento em mês que já passou.');
    return e;
  }

  // Estimativas do mes (contas fixas do plano) que ainda nao tem conta emitida registrada.
  function estimativas(mes, cfgMes, contas) {
    const comConta = new Set(ativas(contas).filter(c => mesDe(c.vencimento) === mes).map(c => c.chave));
    return ((cfgMes && cfgMes.automaticos) || []).filter(a => chaveDe(a) && !comConta.has(chaveDe(a)))
      .map(a => ({ chave: chaveDe(a), desc: a.desc, valor: cent(a.valor), base: baseDe(a) }));
  }

  // Resumo do mes: saldo real, provisoes a cobrar, disponivel, reserva e quanto pode usar.
  // Contas emitidas: (1) mes atual ou anterior = debito provisionado, substituindo a provisao da mesma conta;
  // (2) mes seguinte = ajusta o guardar pela diferenca contra a estimativa (sem estimativa: valor inteiro);
  // (3) depois do mes seguinte = reserva o valor inteiro desde ja. Conta paga nao entra.
  function resumoCaixa(saldoCent, cfg, contas, mes, cfgProx) {
    const prov = (cfg && cfg.provisoes) || [];
    const at = ativas(contas), prox = mes ? somaMes(mes, 1) : null;
    const doMes = mes ? at.filter(c => mesDe(c.vencimento) <= mes) : [];
    const chavesMes = new Set(doMes.map(c => c.chave).filter(k => k !== 'outra'));
    const substituidas = prov.filter(p => { const k = chaveDe(p, true); return k && chavesMes.has(k); });
    const provAtivas = prov.filter(p => !substituidas.includes(p));
    const contasMes = doMes.reduce((s, c) => s + c.valorCent, 0);
    const debitos = provAtivas.filter(p => p.tipo === 'D').reduce((s, p) => s + cent(p.valor), 0) + contasMes;
    const creditos = provAtivas.filter(p => p.tipo === 'C').reduce((s, p) => s + cent(p.valor), 0);
    const disponivel = saldoCent - debitos + creditos;
    const guardar = cent((cfg && cfg.guardar) || 0);
    const est = {}; ((cfgProx && cfgProx.automaticos) || []).forEach(a => { const k = chaveDe(a); if (k && !(k in est)) est[k] = cent(a.valor); });
    const detalheProx = []; let ajusteProx = 0;
    for (const c of (prox ? at.filter(x => mesDe(x.vencimento) === prox) : [])) {
      const e = c.chave !== 'outra' && (c.chave in est) ? est[c.chave] : null;
      if (e !== null) delete est[c.chave];
      ajusteProx += (e === null ? 0 : e) - c.valorCent; detalheProx.push({ conta: c, estimativa: e });
    }
    const posteriores = prox ? at.filter(c => mesDe(c.vencimento) > prox) : [];
    const reserva = posteriores.reduce((s, c) => s + c.valorCent, 0);
    return { saldo: saldoCent, debitos, creditos, disponivel, guardar, ajusteProx, reserva, contasMes, doMes, substituidas, detalheProx, posteriores,
      podeUsar: disponivel - guardar + ajusteProx - reserva };
  }

  // Fatura do cartao 1760 que vence no mes: compras registradas + itens identificados nas faturas.
  function fatura(mes, cfg, lancs) {
    const registrados = pesos(lancs).filter(p => p.tipo === 'credito' && p.mes === mes);
    const auto = (cfg && cfg.automaticos) || [];
    const identificados = auto.filter(a => a.cartao === '1760');
    const aIdentificar = auto.filter(a => a.grupo === 'assinaturas' && !a.cartao);
    const totReg = registrados.reduce((s, p) => s + p.valor, 0);
    const totId = identificados.reduce((s, a) => s + cent(a.valor), 0);
    return { registrados, identificados, aIdentificar, totalRegistrado: totReg, totalIdentificado: totId, total: totReg + totId };
  }

  // ---------- Arquivos ----------
  function exportar(estado, mes, agora) {
    return { tipo: 'exportacao', versao: VERSAO_ARQUIVO, mes: mes || null, exportado_em: agora,
      lancamentos: estado.lancamentos, checklist: estado.checklist || [], contas: estado.contas || [] };
  }

  function lerArquivo(texto) {
    let j; try { j = JSON.parse(texto); } catch (e) { throw new Error('Arquivo inválido: não é JSON.'); }
    if (!j || !['exportacao', 'atualizacao'].includes(j.tipo)) throw new Error('Arquivo não reconhecido.');
    if (j.versao > VERSAO_ARQUIVO) throw new Error('Arquivo de versão mais nova. Atualize o app.');
    return j;
  }

  // Aplica um arquivo ao estado. Nunca apaga lancamentos que o arquivo nao cita.
  function aplicar(estado, arq) {
    const novo = { lancamentos: [...estado.lancamentos], config: { ...(estado.config || {}) }, checklist: [...(estado.checklist || [])],
      dividas: estado.dividas || [], conferencia: estado.conferencia || null, fixos: { ...(estado.fixos || {}) }, saldo: estado.saldo || null, contas: (estado.contas || []).map(c => ({ ...c })) };
    const idx = new Map(novo.lancamentos.map((l, i) => [l.id, i]));
    const upsert = l => { if (idx.has(l.id)) novo.lancamentos[idx.get(l.id)] = l; else { idx.set(l.id, novo.lancamentos.length); novo.lancamentos.push(l); } };
    const upsertConta = c => { const i = novo.contas.findIndex(x => x.id === c.id); if (i >= 0) novo.contas[i] = c; else novo.contas.push(c); };
    if (arq.tipo === 'exportacao') {
      (arq.lancamentos || []).forEach(upsert);
      (arq.contas || []).forEach(upsertConta);
      const ids = new Set(novo.checklist.map(c => c.id));
      (arq.checklist || []).forEach(c => { if (!ids.has(c.id)) novo.checklist.push(c); });
      return novo;
    }
    Object.assign(novo.config, arq.meses || {});
    Object.assign(novo.fixos, arq.fixos || {});
    if (arq.dividas) novo.dividas = arq.dividas;
    if (arq.saldo) novo.saldo = arq.saldo;
    if (arq.conferencia) novo.conferencia = arq.conferencia;
    // Contas pagas: so o Claude marca, depois de conferir no extrato. Nunca apaga conta.
    for (const p of arq.contas_pagas || []) { const c = novo.contas.find(x => x.id === p.id); if (c) Object.assign(c, { status: 'paga', pago_em: p.data || null }); }
    (arq.historico || []).forEach(upsert);
    for (const c of arq.correcoes || []) {
      if (c.acao === 'remover') { const i = novo.lancamentos.findIndex(l => l.id === c.id); if (i >= 0) novo.lancamentos.splice(i, 1); idx.clear(); novo.lancamentos.forEach((l, k) => idx.set(l.id, k)); }
      else if (c.lancamento) upsert(c.lancamento);
    }
    if (arq.checklist) {
      const feitos = new Set(novo.checklist.filter(c => c.feito).map(c => c.id));
      const porId = new Map(novo.checklist.map(c => [c.id, c]));
      arq.checklist.forEach(c => porId.set(c.id, { ...c, feito: feitos.has(c.id) || !!c.feito }));
      novo.checklist = [...porId.values()];
    }
    return novo;
  }

  const resumo = lancs => ({ n: lancs.length, soma: lancs.reduce((s, l) => s + (l.valorCent || 0), 0) });

  // Aviso de exportacao entre os dias 01 e 05.
  const avisoExportar = hojeISO => Number(hojeISO.slice(8, 10)) <= 5;

  const api = { VERSAO_ARQUIVO, DIA_FECHAMENTO, CATEGORIAS, NOME_CAT, ENVELOPE, TIPOS, cent, reais, mesDe, somaMes, mesTeto, validar, pesos,
    livreDoMes, envelopes, situacao, saldoReal, resumoCaixa, fatura, CONTAS, NOME_CONTA_FIXA, chaveDe, validarConta, estimativas, exportar, lerArquivo, aplicar, resumo, avisoExportar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
