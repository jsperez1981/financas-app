// Regras do app de financas. Funcoes puras, sem tela. Valores em centavos (inteiros).
(function (root) {
  'use strict';
  const VERSAO_ARQUIVO = 1;
  const DIA_FECHAMENTO = 28;          // compra no dia 28 ou depois vai para a fatura seguinte
  const TRANSPORTE_CENT = 15000;      // teto fixo do Transporte
  const CATEGORIAS = ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao'];
  const NOME_CAT = { alimentacao: 'Alimentação', transporte: 'Transporte', diversos: 'Diversos', saude: 'Saúde', educacao: 'Educação',
    assinaturas: 'Assinaturas', seguros: 'Seguros', moradia: 'Moradia', dividas: 'Dívidas', previdencia: 'Previdência',
    tarifas: 'Tarifas e juros', receitas: 'Receitas', neutros: 'Neutros', ipva: 'IPVA', patrimonio: 'Patrimônio' };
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
      for (let i = 1; i <= n; i++) out.push({ id: l.id, mes: mesTeto(l, i), cat: l.categoria, env: ENVELOPE[l.categoria], valor: l.valorCent, parcela: i, de: n, data: l.data, tipo: l.tipo, conta: l.conta || null });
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

  // Ultima data de extrato de cada conta (itau, bradesco) no historico.
  function ultimoExtrato(lancs) {
    const u = {};
    for (const l of lancs) if (l.origem === 'historico' && l.tipo_doc === 'extrato' && l.conta && (!u[l.conta] || l.data > u[l.conta])) u[l.conta] = l.data;
    return u;
  }
  // Registro de PIX ou debito com data ate o ultimo extrato da conta: o extrato ja traz a compra.
  const cobertoPeloExtrato = (p, ult) => (p.tipo === 'pix' || p.tipo === 'debito') && !!ult[p.conta] && p.data <= ult[p.conta];

  // Situacao do mes: limites, gasto por envelope e quanto ainda pode gastar.
  function situacao(mes, cfg, lancs) {
    const livre = livreDoMes(cfg);
    if (livre === null) return null;
    const env = envelopes(livre);
    const gasto = { alimentacao: 0, transporte: 0, diversos: 0 };
    const porCat = {};
    // Etapa 2 [USUARIO 09/12]: o extrato conta no teto ate a data do ultimo extrato de cada conta; o registro do app
    // (PIX e debito) so conta depois dessa data. Credito e dinheiro (saque) contam sempre pelo registro.
    // Compra com data no nome da linha (ex.: "PAY PADAR 05/12") vale pela data da compra (dataCompra).
    const ult = ultimoExtrato(lancs);
    for (const l of lancs) {
      if (l.origem !== 'historico' || l.tipo_doc !== 'extrato' || !CATEGORIAS.includes(l.categoria)) continue;
      const d = l.dataCompra || l.data;
      if (mesDe(d) !== mes || (cfg.aPartirDe && d < cfg.aPartirDe)) continue;
      const v = l.natureza === 'C' ? -l.valorCent : l.valorCent;
      gasto[ENVELOPE[l.categoria]] += v; porCat[l.categoria] = (porCat[l.categoria] || 0) + v;
    }
    for (const p of pesos(lancs)) {
      if (p.mes !== mes) continue;
      if (cfg.soConta && p.tipo === 'credito') continue;
      if (cfg.aPartirDe && p.data < cfg.aPartirDe) continue;
      if (cobertoPeloExtrato(p, ult)) continue;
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

  // ---------- Graficos: so gastos ----------
  // Todos os gastos: dia a dia + contas fixas, dividas, seguros, previdencia, tarifas e IPVA.
  // Fora: neutros (transferencias entre contas, pagamento de fatura), receitas, patrimonio (capitalizacao) e repasses.
  const GASTO_TODOS = ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao', 'assinaturas', 'moradia', 'dividas', 'seguros', 'previdencia', 'tarifas', 'ipva'];
  const GASTO_DIA = ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao', 'assinaturas'];
  const catDe = a => a.cat || a.grupo;
  // Mes em que a linha pesa: compra no cartao = mes da fatura (competencia); extrato = mes do lancamento.
  // Parcela antecipada = mes em que foi paga (a linha ja vem com essa competencia).
  const mesComp = l => l.competencia || mesDe(l.data);
  // Gastos do mes por categoria. tipo 'todos' ou 'dia'.
  // Mes com extrato/fatura (historico): realizado = historico liquido (debitos menos estornos) + registros do app depois da ultima data do historico.
  // Mes sem historico e com plano: estimado = itens do plano (menos os ja pagos antecipados) + registros do app que pesam no mes.
  function gastosMes(mes, cfg, lancs, tipo) {
    const cats = tipo === 'dia' ? GASTO_DIA : GASTO_TODOS, porCat = {};
    const add = (c, v) => { if (cats.includes(c)) porCat[c] = (porCat[c] || 0) + v; };
    const hist = lancs.filter(l => l.origem === 'historico' && mesComp(l) === mes && cats.includes(l.categoria));
    let fonte = 'sem dados';
    if (hist.length) {
      fonte = 'realizado';
      hist.forEach(l => add(l.categoria, l.natureza === 'C' ? -l.valorCent : l.valorCent));
      const ult = hist.filter(l => l.tipo_doc === 'extrato').reduce((m, l) => (l.data > m ? l.data : m), '') || hist.reduce((m, l) => (l.data > m ? l.data : m), '');
      for (const p of pesos(lancs)) if (p.data > ult && (p.tipo === 'credito' ? p.mes === mes : mesDe(p.data) === mes)) add(p.cat, p.valor);
    } else if (cfg) {
      fonte = 'estimado';
      (cfg.automaticos || []).filter(a => !a.antecipado && (tipo === 'dia' ? a.noTeto : true)).forEach(a => add(catDe(a), cent(a.valor)));
      for (const p of pesos(lancs)) if (p.mes === mes && !(cfg.soConta && p.tipo === 'credito') && !(cfg.aPartirDe && p.data < cfg.aPartirDe && p.tipo !== 'credito')) add(p.cat, p.valor);
    }
    Object.keys(porCat).forEach(k => { if (porCat[k] <= 0) delete porCat[k]; });
    const total = Object.values(porCat).reduce((s, v) => s + v, 0);
    return { mes, fonte, porCat, total };
  }
  // Pagamentos de dividas do mes (extrato e fatura), com o valor realmente pago (com desconto, quando houve).
  function pagamentosDividas(mes, lancs) {
    const ps = lancs.filter(l => l.origem === 'historico' && l.categoria === 'dividas' && l.natureza !== 'C' && mesComp(l) === mes).sort((a, b) => a.data.localeCompare(b.data));
    return { itens: ps, total: ps.reduce((s, l) => s + l.valorCent, 0) };
  }
  // Contas fixas (aluguel, condominio, luz, gas, internet/TV) e assinaturas.
  // Mes com historico: o que foi pago (estorno ou reembolso abate). Sem historico: o plano do mes, com a conta emitida no lugar da estimativa.
  // Item que nao aparece no mes = nao foi pago ou nao existe mais.
  const FIXAS = ['Aluguel', 'Condomínio', 'Luz', 'Gás', 'Internet/TV'];
  function fixasPagas(mes, lancs) {
    const itens = lancs.filter(l => l.origem === 'historico' && mesComp(l) === mes && ((l.categoria === 'moradia' && FIXAS.includes(l.item)) || l.categoria === 'assinaturas'))
      .map(l => ({ grupo: l.categoria, nome: l.item || l.descricao, data: l.data, cartao: l.tipo_doc === 'fatura' ? l.cartao : null, valor: l.natureza === 'C' ? -l.valorCent : l.valorCent, antecipada: !!l.antecipada }))
      .sort((a, b) => (a.grupo === b.grupo ? a.nome.localeCompare(b.nome) || a.data.localeCompare(b.data) : a.grupo === 'moradia' ? -1 : 1));
    return { itens, total: itens.reduce((s, i) => s + i.valor, 0) };
  }
  function fixasPlano(mes, cfg, contas) {
    const emit = {}; ativas(contas).filter(c => mesDe(c.vencimento) === mes && c.chave !== 'outra').forEach(c => { emit[c.chave] = (emit[c.chave] || 0) + c.valorCent; });
    const itens = ((cfg && cfg.automaticos) || []).filter(a => a.grupo === 'moradia' || a.grupo === 'assinaturas').map(a => {
      const k = chaveDe(a), e = k && (k in emit);
      return { grupo: a.grupo, nome: a.desc, chave: a.cartao ? null : k, valor: e ? emit[k] : cent(a.valor), situacao: e ? 'conta emitida' : (a.base ? 'estimado' : a.cartao ? 'parcela no cartão ' + a.cartao : 'plano') };
    }).sort((a, b) => (a.grupo === b.grupo ? 0 : a.grupo === 'moradia' ? -1 : 1));
    return { itens, total: itens.reduce((s, i) => s + i.valor, 0) };
  }

  // Quadro unico do mes atual e dos futuros: todas as dividas e contas do mes, cada linha com pago ou aberto.
  // Divida da posicao: paga se houver pagamento ligado a ela referente ao mes (parcela antecipada vale para o mes da parcela).
  // Pagamentos do mes que nao sao a parcela do mes (antecipadas para meses seguintes, dividas fora da posicao) entram como linhas pagas.
  // Contas fixas: plano do mes (conta emitida no lugar da estimativa); conta ja paga no historico do mes troca o plano pelo pago.
  const CHAVE_ITEM = { Aluguel: 'aluguel', 'Condomínio': 'condominio', Luz: 'luz', 'Gás': 'gas', 'Internet/TV': 'internet' };
  function quadroMes(mes, dividas, cfg, lancs, contas) {
    const itens = [], usados = new Set();
    const pgs = lancs.filter(l => l.origem === 'historico' && l.categoria === 'dividas' && l.natureza !== 'C');
    const ref = l => l.parcelaDe || mesComp(l);
    for (const d of (dividas || [])) {
      const ps = pgs.filter(l => l.divida === d.nome && ref(l) === mes);
      // S3-a [USUARIO 09/12]: sem pagamento no mes, a divida so aparece ate a ultima parcela (campo ultima, AAAA-MM).
      if (!ps.length && d.ultima && mes > d.ultima) continue;
      ps.forEach(l => usados.add(l.id));
      if (ps.length) itens.push({ grupo: 'dividas', nome: d.nome, valor: ps.reduce((x, l) => x + l.valorCent, 0), status: 'pago', data: ps[ps.length - 1].data, cartao: ps.every(l => l.tipo_doc === 'fatura') ? ps[0].cartao : null, antecipada: ps.some(l => mesComp(l) !== mes), restantes: d.restantes, total: d.total, obs: d.obs });
      else itens.push({ grupo: 'dividas', nome: d.nome, valor: cent(d.parcela), status: 'aberto', restantes: d.restantes, total: d.total, obs: d.obs });
    }
    pgs.filter(l => mesComp(l) === mes && !usados.has(l.id)).sort((a, b) => a.data.localeCompare(b.data))
      .forEach(l => itens.push({ grupo: 'dividas', nome: l.item || l.divida || l.descricao, valor: l.valorCent, status: 'pago', data: l.data, cartao: l.tipo_doc === 'fatura' ? l.cartao : null, antecipada: !!l.antecipada, parcelaDe: l.parcelaDe }));
    // Divida de pagamento unico prevista no plano do mes (ex.: valor final de um aparelho na fatura).
    ((cfg && cfg.automaticos) || []).filter(a => a.grupo === 'dividas' && a.unica)
      .forEach(a => itens.push({ grupo: 'dividas', nome: a.desc, valor: cent(a.valor), status: 'aberto', cartao: a.cartao || null, unica: true }));
    const pagas = fixasPagas(mes, lancs).itens, plano = fixasPlano(mes, cfg, contas).itens;
    const chavesPagas = new Set(pagas.filter(i => i.grupo === 'moradia').map(i => CHAVE_ITEM[i.nome]));
    const temAss = pagas.some(i => i.grupo === 'assinaturas');
    plano.forEach(i => {
      if (i.grupo === 'assinaturas' ? temAss : (i.chave && chavesPagas.has(i.chave))) return;
      itens.push({ grupo: 'fixas', nome: i.nome, valor: i.valor, status: 'aberto', situacao: i.situacao });
    });
    pagas.forEach(i => itens.push({ grupo: 'fixas', nome: i.nome, valor: i.valor, status: 'pago', data: i.data, cartao: i.cartao, reembolso: i.valor < 0 }));
    const soma = st => itens.filter(i => i.status === st).reduce((x, i) => x + i.valor, 0);
    return { itens, pago: soma('pago'), aberto: soma('aberto'), total: soma('pago') + soma('aberto') };
  }

  // P2: faturas do mes que ja vieram no arquivo (historico de fatura pelo mes da fatura).
  // Total por cartao = compras e encargos menos estornos (pagamento da fatura anterior fica fora). Antecipadas em linha propria.
  // Sem fatura no arquivo: null (a tela continua com registrado + identificado).
  function resumoFaturas(mes, lancs, faturasPagas) {
    const ls = lancs.filter(l => l.origem === 'historico' && l.tipo_doc === 'fatura' && mesComp(l) === mes && l.categoria !== 'neutros');
    if (!ls.length) return null;
    const por = {}, cartoesAnt = new Set(); let antecipadas = 0;
    for (const l of ls) {
      const v = l.natureza === 'C' ? -l.valorCent : l.valorCent;
      if (l.antecipada) { antecipadas += v; cartoesAnt.add(String(l.cartao || '').slice(0, 4)); } else { const c = String(l.cartao || '').slice(0, 4); por[c] = (por[c] || 0) + v; }
    }
    const cartoes = Object.keys(por).sort().map(c => { const p = (faturasPagas || []).find(f => f.mes === mes && f.cartao === c);
      return { cartao: c, total: por[c], pagaEm: p && cent(p.total) === por[c] ? p.pagaEm : null }; });
    return { cartoes, antecipadas, cartoesAntecipadas: [...cartoesAnt].sort(), total: cartoes.reduce((x, c) => x + c.total, 0) + antecipadas };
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
      dividas: estado.dividas || [], conferencia: estado.conferencia || null, fixos: { ...(estado.fixos || {}) }, saldo: estado.saldo || null, contas: (estado.contas || []).map(c => ({ ...c })), faturasPagas: [...(estado.faturasPagas || [])] };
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
    // Faturas que vieram no arquivo, com o pagamento achado no extrato (substitui a do mesmo mes e cartao).
    for (const f of arq.faturas_pagas || []) { const i = novo.faturasPagas.findIndex(x => x.mes === f.mes && x.cartao === f.cartao); if (i >= 0) novo.faturasPagas[i] = f; else novo.faturasPagas.push(f); }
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
    livreDoMes, envelopes, situacao, saldoReal, resumoCaixa, fatura, CONTAS, NOME_CONTA_FIXA, chaveDe, validarConta, estimativas, GASTO_TODOS, GASTO_DIA, gastosMes, pagamentosDividas, ultimoExtrato, fixasPagas, fixasPlano, quadroMes, resumoFaturas, mesComp, exportar, lerArquivo, aplicar, resumo, avisoExportar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
