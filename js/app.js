// Telas do app. Usa Logic (regras) e DB (armazenamento no iPhone).
(function () {
  'use strict';
  const L = window.Logic;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const R = c => L.reais(c);
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = m => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const NOME_TIPO = { pix: 'PIX', debito: 'Débito', credito: 'Crédito', dinheiro: 'Dinheiro' };
  const NOME_CONTA = { itau: 'Itaú', bradesco: 'Bradesco' };

  let estado = { lancamentos: [], config: {}, checklist: [], dividas: [], conferencia: null, contas: [] };
  let tela = 'inicio', mes = L.mesDe(hoje()), aba = 'categoria', filtroMov = 'tudo', filtroEvo = 'total', editando = null;
  let modoReg = 'gasto', editandoConta = null;
  const novaConta = () => ({ chave: '', descricao: '', valor: '', vencimento: '' });
  let rascC = novaConta();
  // Situacao para o usuario: paga (so o Claude marca), vencida (passou do dia e ainda nao conferida), vence hoje ou em aberto.
  const situacaoConta = c => c.status === 'paga' ? 'Paga (conferida no extrato)' : c.vencimento < hoje() ? `Emitida · VENCIDA em ${c.vencimento.slice(8, 10)}/${c.vencimento.slice(5, 7)} (aguardando conferência)` : c.vencimento === hoje() ? 'Emitida · vence hoje' : 'Emitida · em aberto';
  const nomeConta = c => c.chave === 'outra' ? (c.descricao || 'Outra') : L.NOME_CONTA_FIXA[c.chave];
  const caixa = m => L.resumoCaixa(L.saldoReal(estado.saldo, estado.lancamentos, hoje()), estado.config[m], estado.contas, m, estado.config[L.somaMes(m, 1)]);

  const salvar = () => DB.gravar(estado);
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  // ---------- Inicio ----------
  function telaInicio() {
    const cfg = estado.config[mes];
    const s = L.situacao(mes, cfg, estado.lancamentos);
    let h = '';
    if (L.avisoExportar(hoje())) h += `<div class="aviso"><b>Dias 01 a 05: hora do fechamento.</b><br>Exporte o app e coloque extratos e faturas na pasta.<button class="btn sec" data-acao="exportar">Exportar</button></div>`;
    const vencidas = (estado.contas || []).filter(c => c.status !== 'paga' && c.vencimento < hoje()).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    if (vencidas.length) h += `<div class="card" id="avisoVencidas" style="border:1.5px solid var(--br)"><div class="neg" style="font-weight:700">${vencidas.length === 1 ? '1 conta vencida' : vencidas.length + ' contas vencidas'} aguardando conferência</div>${vencidas.map(c => `<div class="linha"><span>${esc(nomeConta(c))} · venceu ${c.vencimento.slice(8, 10)}/${c.vencimento.slice(5, 7)}</span><span class="num neg">${R(c.valorCent)}</span></div>`).join('')}<div class="lb">Se já pagou, ela sai quando o Claude conferir no extrato. Se não pagou, pague hoje.</div></div>`;
    if (!s) return h + `<div class="card vazio">Sem teto para ${esc(nomeMes(mes))}.<br>Importe o arquivo de atualização na tela Conferência.</div>`;
    const env = [['alimentacao', 'Alimentação'], ['transporte', 'Transporte'], ['diversos', 'Diversos (inclui Saúde e Educação)']];
    if (mes === L.mesDe(hoje()) && estado.saldo) {
      const sr = L.saldoReal(estado.saldo, estado.lancamentos, hoje()), cx = caixa(mes), dif = sr - L.cent(estado.saldo.valor);
      const dExt = estado.saldo.data.slice(8, 10) + '/' + estado.saldo.data.slice(5, 7), proxNome = nomeMes(L.somaMes(mes, 1)).split(' ')[0];
      const temAjuste = cx.ajusteProx !== 0 || cx.reserva > 0;
      h += `<div class="card"><div class="lb">Saldo real hoje (Itaú + Bradesco)</div><div class="big ${sr < 0 ? 'neg' : ''}" id="saldoReal">R$ ${R(sr)}</div><div class="lb">Extrato de ${dExt}: ${R(L.cent(estado.saldo.valor))} · seus registros: ${dif <= 0 ? '−' : '+'}${R(Math.abs(dif))}</div></div>`;
      h += `<div class="card"><div class="lb">Pode usar no mês</div><div class="big ${cx.podeUsar < 0 ? 'neg' : ''}" id="podeUsar">R$ ${R(cx.podeUsar)}</div><div class="lb">depois das provisões e do que fica guardado</div></div>`;
      const subDeb = cx.contasMes ? `<small class="lb" style="display:block">inclui contas emitidas: ${cx.doMes.map(c => esc(nomeConta(c)) + ' ' + R(c.valorCent)).join(', ')}</small>` : '';
      h += `<div class="card" id="caixa"><div class="linha"><span>Saldo real hoje</span><span class="num">${R(cx.saldo)}</span></div><div class="linha"><span>(−) Débitos provisionados${subDeb}</span><span class="num neg">${R(cx.debitos)}</span></div><div class="linha"><span>(+) Créditos provisionados</span><span class="num ok">${R(cx.creditos)}</span></div><div class="linha tot"><span>Disponível após provisões</span><span class="num">${R(cx.disponivel)}</span></div><div class="linha"><span>(−) Guardar para ${esc(proxNome)}${temAjuste ? ' (plano)' : ''}</span><span class="num wr">${R(cx.guardar)}</span></div>`;
      if (cx.ajusteProx !== 0) h += `<div class="linha" id="ajusteProx"><span>${cx.ajusteProx > 0 ? '(+) Contas emitidas abaixo da estimativa' : '(−) Contas emitidas acima da estimativa'}<small class="lb" style="display:block">${cx.detalheProx.map(d => esc(nomeConta(d.conta)) + ': ' + R(d.conta.valorCent) + (d.estimativa === null ? ' sem estimativa' : ' no lugar de ' + R(d.estimativa))).join('; ')}</small></span><span class="num ${cx.ajusteProx > 0 ? 'ok' : 'neg'}">${R(Math.abs(cx.ajusteProx))}</span></div>`;
      if (cx.reserva > 0) h += `<div class="linha" id="reserva"><span>(−) Contas emitidas de meses seguintes<small class="lb" style="display:block">${cx.posteriores.map(c => esc(nomeConta(c)) + ' de ' + c.vencimento.slice(8, 10) + '/' + c.vencimento.slice(5, 7)).join('; ')}</small></span><span class="num wr">${R(cx.reserva)}</span></div>`;
      h += `<div class="linha tot"><span>Pode usar no mês</span><span class="num">${R(cx.podeUsar)}</span></div></div>`;
    }
    h += `<div class="card"><div class="linha" style="border:0;padding-top:0"><span class="sub" style="margin:0">Dia a dia · ainda pode gastar</span><span class="num sub ${s.disponivel < 0 ? 'neg' : ''}" style="margin:0" id="limiteMes">R$ ${R(s.disponivel)}</span></div><div class="lb" style="margin-bottom:8px">livre do mês: ${R(s.livre)}${cfg.soConta ? ' · só PIX, débito e dinheiro' : ''}</div>`;
    for (const [k, nome] of env) {
      const pct = s.env[k] > 0 ? Math.min(100, Math.round(s.gasto[k] / s.env[k] * 100)) : 100;
      h += `<div class="linha" style="border:0;padding-bottom:2px"><span>${nome}</span><span class="num ${s.estourado[k] ? 'neg' : ''}">${R(s.gasto[k])} / ${R(s.env[k])}</span></div><div class="bar"><i class="${s.estourado[k] ? 'x' : ''}" style="width:${pct}%"></i></div>`;
    }
    h += '</div>';
    const noTeto = (cfg.automaticos || []).filter(a => a.noTeto);
    if (noTeto.length) {
      h += `<div class="card"><div class="lb">Já dentro do teto de ${R(L.cent(cfg.teto))}</div>`;
      const g = {}; noTeto.forEach(a => { const k = a.grupo === 'assinaturas' ? 'Assinaturas' : 'Parcelas antigas'; g[k] = (g[k] || 0) + L.cent(a.valor); });
      Object.entries(g).forEach(([k, v]) => { h += `<div class="linha"><span>${k}</span><span class="num">${R(v)}</span></div>`; });
      const folgas = (cfg.folgas || []).filter(f => f.comprovado);
      folgas.forEach(f => { h += `<div class="linha"><span>Folga comprovada: ${esc(f.desc)}</span><span class="num ok">+${R(L.cent(f.valor))}</span></div>`; });
      h += '</div>';
    }
    if (s.comprometidoProx) h += `<div class="card"><div class="lb">Já comprometido em ${esc(nomeMes(L.somaMes(mes, 1)))}</div>Cartão 1760: R$ ${R(s.comprometidoProx)}</div>`;
    return h;
  }

  // ---------- Registrar ----------
  const novoRascunho = () => ({ parcelado: false, parcelas: 1, valor: '', tipo: '', conta: '', categoria: '', descricao: '', data: hoje() });
  let rasc = novoRascunho();
  function telaRegistrar(erros = []) {
    const seletor = `<div class="pills" style="margin-top:0"><button type="button" class="pill ${modoReg === 'gasto' ? 'on' : ''}" data-modo="gasto">Gasto do dia a dia</button><button type="button" class="pill ${modoReg === 'conta' ? 'on' : ''}" data-modo="conta">Conta emitida</button></div>`;
    return seletor + (modoReg === 'conta' ? telaConta(erros) : telaGasto(erros));
  }
  function telaConta(erros = []) {
    const r = rascC, pill = (v, nome) => `<button type="button" class="pill ${r.chave === v ? 'on' : ''}" data-cc="${v}">${nome}</button>`;
    let h = `<form class="card" id="formConta" novalidate><div class="lb" style="font-weight:700;color:var(--ink)">${editandoConta ? 'Editar conta emitida' : 'Nova conta emitida (a pagar)'}</div>
      <label>Qual conta</label><div class="pills">${L.CONTAS.map(k => pill(k, L.NOME_CONTA_FIXA[k])).join('')}</div>`;
    if (r.chave === 'outra') h += `<label for="cDesc">Descrição (só em Outra)</label><input id="cDesc" type="text" maxlength="60" value="${esc(r.descricao)}">`;
    h += `<label for="cValor">Valor (R$)</label><input id="cValor" inputmode="decimal" placeholder="0,00" value="${esc(r.valor)}">
      <label for="cVenc">Vencimento</label><input id="cVenc" type="date" value="${esc(r.vencimento)}">`;
    h += previaConta();
    h += erros.map(e => `<div class="erro" role="alert">${esc(e)}</div>`).join('');
    h += `<button class="btn" type="submit">Salvar</button><div class="lb" style="margin-top:8px">Salva como Emitida, paga pela conta Itaú.</div>`;
    if (editandoConta) h += `<button class="btn perigo" type="button" data-acao="apagarConta">Apagar</button><button class="btn sec" type="button" data-acao="cancelarConta">Cancelar</button>`;
    return h + '</form>';
  }
  function lerConta() {
    const v = id => { const e = $(id); return e ? e.value : undefined; };
    if (v('#cDesc') !== undefined) rascC.descricao = v('#cDesc');
    if (v('#cValor') !== undefined) rascC.valor = v('#cValor');
    if (v('#cVenc') !== undefined) rascC.vencimento = v('#cVenc');
  }
  function montarConta() {
    const antes = editandoConta ? (estado.contas || []).find(c => c.id === editandoConta) : null;
    return { id: editandoConta || ('K' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)), chave: rascC.chave, descricao: rascC.chave === 'outra' ? rascC.descricao.trim() : '',
      valorCent: valorCent(rascC.valor), vencimento: rascC.vencimento, status: 'emitida', pagaPor: 'itau', criado_em: antes ? antes.criado_em : new Date().toISOString() };
  }
  // Mostra o efeito da conta antes de salvar (mesma regra do Inicio).
  function previaConta() {
    const c = montarConta(), atual = L.mesDe(hoje());
    if (!L.CONTAS.includes(c.chave) || !(c.valorCent > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(c.vencimento) || L.mesDe(c.vencimento) < atual) return '';
    const outras = (estado.contas || []).filter(x => x.id !== c.id), cfgA = estado.config[atual], cfgP = estado.config[L.somaMes(atual, 1)];
    const sr = estado.saldo ? L.saldoReal(estado.saldo, estado.lancamentos, hoje()) : 0;
    const sem = L.resumoCaixa(sr, cfgA, outras, atual, cfgP), com = L.resumoCaixa(sr, cfgA, [...outras, c], atual, cfgP), d = com.podeUsar - sem.podeUsar;
    const mv = L.mesDe(c.vencimento), prox = L.somaMes(atual, 1), lin = (a, b, cls = '') => `<div class="linha"><span>${a}</span><span class="num ${cls}">${b}</span></div>`;
    const sinal = v => (v > 0 ? '+' : v < 0 ? '−' : '') + R(Math.abs(v)), cor = v => v > 0 ? 'ok' : v < 0 ? 'neg' : '';
    let h = `<div class="card" id="previaConta" style="background:var(--bg);margin:6px 0 4px"><div class="lb" style="color:var(--ink);font-weight:700">Vence em ${esc(nomeMes(mv))}${mv === atual ? ' (mês atual)' : mv > prox ? ' (depois do mês seguinte)' : ''}</div>`;
    if (mv <= atual) {
      const sub = com.substituidas.filter(p => !sem.substituidas.includes(p));
      if (sub.length) h += lin('Substitui a provisão (estimativa)', R(sub.reduce((s, p) => s + L.cent(p.valor), 0)));
      h += lin('Entra como débito provisionado', R(c.valorCent), 'neg');
    } else if (mv === prox) {
      const dp = com.detalheProx.find(x => x.conta.id === c.id);
      h += dp.estimativa === null ? lin('Sem estimativa no plano', '-') : lin(`Estimativa que estava no plano (${esc(L.estimativas(prox, cfgP, []).find(e => e.chave === c.chave).base)})`, R(dp.estimativa));
      h += lin('Valor da conta emitida', R(c.valorCent)) + `<div class="linha tot"><span>Guardar para ${esc(nomeMes(prox).split(' ')[0])}</span><span class="num ${cor(d)}">${sinal(-d)}</span></div>`;
    } else h += lin('Fica reservado desde já', R(c.valorCent), 'wr');
    return h + `<div class="linha tot"><span>Pode usar no mês</span><span class="num ${cor(d)}">${sinal(d)}</span></div></div>`;
  }
  function telaGasto(erros = []) {
    const r = rasc, pill = (campo, v, nome) => `<button type="button" class="pill ${r[campo] === v ? 'on' : ''}" data-campo="${campo}" data-valor="${v}">${nome}</button>`;
    let h = `<form class="card" id="form" novalidate><div class="lb" style="font-weight:700;color:var(--ink)">${editando ? 'Editar lançamento' : 'Novo gasto'}</div>
      <label>1. É parcelado?</label><div class="pills">${pill('parcelado', false, 'Não')}${pill('parcelado', true, 'Sim')}</div>`;
    if (r.parcelado) h += `<label for="fParc">Quantas parcelas</label><input id="fParc" inputmode="numeric" value="${esc(r.parcelas)}">`;
    h += `<label for="fValor">${r.parcelado ? 'Valor de cada parcela (R$)' : 'Valor (R$)'}</label><input id="fValor" inputmode="decimal" placeholder="0,00" value="${esc(r.valor)}">
      <label>Tipo</label><div class="pills">${pill('tipo', 'pix', 'PIX')}${pill('tipo', 'debito', 'Débito')}${pill('tipo', 'credito', 'Crédito')}${pill('tipo', 'dinheiro', 'Dinheiro')}</div>`;
    if (r.tipo === 'credito') h += `<label>Cartão</label><div class="pills"><button type="button" class="pill on" disabled>1760</button></div>`;
    else if (r.tipo) h += `<label>${r.tipo === 'dinheiro' ? 'Conta do saque' : 'Conta'}</label><div class="pills">${pill('conta', 'itau', 'Itaú')}${pill('conta', 'bradesco', 'Bradesco')}</div>`;
    h += `<label>Categoria</label><div class="pills">${L.CATEGORIAS.map(c => pill('categoria', c, L.NOME_CAT[c])).join('')}</div>
      <label for="fDesc">Descrição</label><input id="fDesc" type="text" placeholder="Padaria" value="${esc(r.descricao)}" maxlength="80">
      <label for="fData">Data</label><input id="fData" type="date" value="${esc(r.data)}">`;
    const prev = previa();
    if (prev) h += `<div class="lb" style="margin:4px 0 6px">Vai pesar no teto de: <b style="color:var(--ink)">${esc(prev)}</b></div>`;
    h += erros.map(e => `<div class="erro" role="alert">${esc(e)}</div>`).join('');
    h += `<button class="btn" type="submit">Salvar</button>`;
    if (editando) h += `<button class="btn perigo" type="button" data-acao="apagar">Apagar</button><button class="btn sec" type="button" data-acao="cancelar">Cancelar</button>`;
    return h + '</form>';
  }
  function lerForm() {
    const v = id => { const e = $(id); return e ? e.value : undefined; };
    if (v('#fParc') !== undefined) rasc.parcelas = v('#fParc');
    if (v('#fValor') !== undefined) rasc.valor = v('#fValor');
    if (v('#fDesc') !== undefined) rasc.descricao = v('#fDesc');
    if (v('#fData') !== undefined) rasc.data = v('#fData');
  }
  const valorCent = t => { const s = String(t || '').trim().replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
  function montar() {
    const n = rasc.parcelado ? Number(rasc.parcelas) : 1;
    return { id: editando || ('L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)), origem: 'manual', data: rasc.data, tipo: rasc.tipo,
      conta: rasc.tipo === 'credito' ? null : rasc.conta, cartao: rasc.tipo === 'credito' ? '1760' : null, categoria: rasc.categoria,
      descricao: rasc.descricao.trim(), valorCent: valorCent(rasc.valor), parcelas: n, criado_em: new Date().toISOString() };
  }
  function previa() {
    if (!rasc.tipo || !/^\d{4}-\d{2}-\d{2}$/.test(rasc.data)) return '';
    const l = { tipo: rasc.tipo, data: rasc.data }, n = rasc.parcelado ? Math.max(1, Math.min(48, Number(rasc.parcelas) || 1)) : 1;
    const ms = []; for (let i = 1; i <= n; i++) ms.push(L.mesTeto(l, i));
    return n > 3 ? `${nomeMes(ms[0])} a ${nomeMes(ms[n - 1])}` : ms.map(nomeMes).join(', ');
  }

  // ---------- Movimentacoes ----------
  // Filtros: Tudo (conta e cartao), Conta (saldo, registros, extrato, provisoes), Cartao (fatura do 1760 que vence no mes).
  function telaMovimentos() {
    const f = filtroMov, pill = (v, n) => `<button class="pill ${f === v ? 'on' : ''}" data-filtro="${v}">${n}</button>`;
    let h = `<div class="pills">${pill('tudo', 'Tudo')}${pill('conta', 'Conta')}${pill('cartao', 'Cartão')}</div>`;
    const cfg = estado.config[mes];
    const linha = (nome, sub, valor, cls, id) => `<div class="mov" ${id ? `data-editar="${esc(id)}" role="button" tabindex="0"` : ''}><span>${esc(nome)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="num ${cls}">${valor}</span></div>`;
    const dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
    // Conta
    const conta = [];
    for (const l of estado.lancamentos) {
      if (l.origem === 'historico') { if (l.tipo_doc === 'extrato' && L.mesDe(l.data) === mes) conta.push({ d: l.data, h: linha(`${dm(l.data)} ${l.descricao}`, `Extrato · ${L.NOME_CAT[l.categoria] || l.categoria} · ${NOME_CONTA[l.conta] || l.conta || ''}`, `${l.natureza === 'C' ? '+' : '−'}${R(l.valorCent)}`, l.natureza === 'C' ? 'ok' : 'neg') }); continue; }
      if (l.tipo === 'credito' || L.mesDe(l.data) !== mes) continue;
      conta.push({ d: l.data, h: linha(`${dm(l.data)} ${l.descricao}`, `${NOME_TIPO[l.tipo]} ${NOME_CONTA[l.conta] || ''} · ${L.NOME_CAT[l.categoria]}`, `−${R(l.valorCent)}`, 'neg', l.id) });
    }
    if (estado.saldo && L.mesDe(estado.saldo.data) === mes) conta.push({ d: estado.saldo.data, h: linha(`${dm(estado.saldo.data)} Saldo do extrato`, '', R(L.cent(estado.saldo.valor)), '') });
    conta.sort((a, b) => b.d.localeCompare(a.d));
    const prov = ((cfg && cfg.provisoes) || []).slice().sort((a, b) => a.data.localeCompare(b.data));
    const cxM = estado.saldo ? L.resumoCaixa(0, cfg, estado.contas, mes, estado.config[L.somaMes(mes, 1)]) : null;
    const provVis = cxM ? prov.filter(p => !cxM.substituidas.includes(p)) : prov;
    const contasM = (estado.contas || []).filter(c => L.mesDe(c.vencimento) === mes).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const linhaConta = c => `<div class="mov" ${c.status === 'emitida' ? `data-editar-conta="${esc(c.id)}" role="button" tabindex="0"` : ''}><span>${esc(dm(c.vencimento) + ' ' + nomeConta(c))}<small class="${c.status !== 'paga' && c.vencimento < hoje() ? 'neg' : ''}">A pagar · ${situacaoConta(c)}</small></span><span class="num ${c.status === 'paga' ? '' : 'neg'}">−${R(c.valorCent)}</span></div>`;
    const estM = L.estimativas(mes, cfg, estado.contas);
    const contasHtml = (contasM.length ? `<div class="grupo" id="gContas">Contas emitidas (você registrou)</div><div class="card">${contasM.map(linhaConta).join('')}</div>` : '')
      + (estM.length ? `<div class="grupo" id="gEstimadas">Ainda estimadas (sem conta emitida)</div><div class="card">${estM.map(e => linha(e.desc, e.base, `−${R(e.valor)}`, 'wr')).join('')}</div>` : '')
      + (contasM.length ? '<div class="lb" style="margin-bottom:12px">Toque na conta emitida para editar ou apagar. No fechamento, o Claude confere com o extrato e marca como paga.</div>' : '');
    const provHtml = contasHtml + (provVis.length ? `<div class="grupo">Provisões (a cobrar; não mudam o saldo)</div><div class="card">${provVis.map(p => linha(`${dm(p.data)} ${p.desc}`, NOME_CONTA[p.conta] || '', `${p.tipo === 'C' ? '+' : '−'}${R(L.cent(p.valor))}`, 'wr')).join('')}</div>` : '');
    // Cartao
    const fat = L.fatura(mes, cfg, estado.lancamentos);
    const histCartao = estado.lancamentos.filter(l => l.origem === 'historico' && l.tipo_doc === 'fatura' && L.mesComp(l) === mes);   // M3-b: pelo mes da fatura
    const prox = L.fatura(L.somaMes(mes, 1), estado.config[L.somaMes(mes, 1)], estado.lancamentos);
    const cartaoHtml = () => {
      // P2: fatura que ja veio no arquivo mostra o total por cartao (e as antecipadas); sem fatura no arquivo, registrado + identificado.
      const rf = L.resumoFaturas(mes, estado.lancamentos, estado.faturasPagas);
      let c = rf ? `<div class="card" id="faturasArquivo"><div class="lb">Faturas de ${esc(nomeMes(mes))} · vieram no arquivo${estado.saldo ? ' de ' + dm(estado.saldo.data) : ''}</div><div class="big" id="faturaTotal">R$ ${R(rf.total)}</div>`
        + rf.cartoes.map(x => `<div class="linha" data-cartao="${esc(x.cartao)}"><span>Cartão ${esc(x.cartao)}<small class="lb" style="display:block">${x.pagaEm ? 'paga em ' + dm(x.pagaEm) : 'pagamento ainda não conferido'}</small></span><span class="num">${R(x.total)}</span></div>`).join('')
        + (rf.antecipadas ? `<div class="linha" id="faturaAntecipadas"><span>Antecipadas pagas em ${esc(nomeMes(mes).split(' ')[0])}<small class="lb" style="display:block">${rf.cartoesAntecipadas.length > 1 ? 'cartões ' + rf.cartoesAntecipadas.slice(0, -1).join(', ') + ' e ' + rf.cartoesAntecipadas.slice(-1) : 'cartão ' + rf.cartoesAntecipadas.join('')} · parcelas de meses seguintes</small></span><span class="num">${R(rf.antecipadas)}</span></div>` : '')
        + `<div class="linha" style="border:0"><span>Seus registros no cartão para esta fatura</span><span class="num">${R(fat.totalRegistrado)}</span></div><div class="lb">Quando a fatura ainda não veio no arquivo, o quadro mostra registrado + identificado.</div></div>`
        : `<div class="card"><div class="lb">Cartão 1760 · fatura que vence em ${esc(nomeMes(mes))} · fecha dia 28</div><div class="big" id="faturaTotal">R$ ${R(fat.total)}</div><div class="lb">registrado + identificado nas faturas</div></div>`;
      c += `<div class="grupo">Você registrou</div><div class="card">${fat.registrados.length ? fat.registrados.map(p => { const l = estado.lancamentos.find(x => x.id === p.id); return linha(`${dm(l.data)} ${l.descricao}${p.de > 1 ? ` ${p.parcela}/${p.de}` : ''}`, L.NOME_CAT[l.categoria], `−${R(p.valor)}`, 'neg', l.id); }).join('') : '<div class="lb">Nada registrado para esta fatura.</div>'}</div>`;
      if (fat.identificados.length || fat.aIdentificar.length) c += `<div class="grupo">Identificado nas faturas</div><div class="card">${fat.identificados.map(a => linha(a.desc, L.NOME_CAT[a.cat || a.grupo] || a.grupo, `−${R(L.cent(a.valor))}`, 'neg')).join('')}${fat.aIdentificar.length ? linha('Assinaturas', 'cartão a identificar no próximo fechamento', 'a identificar', 'wr') : ''}</div>`;
      if (histCartao.length) c += `<div class="grupo">Histórico das faturas</div><div class="card">${histCartao.sort((a, b) => b.data.localeCompare(a.data)).map(l => linha(`${dm(l.data)} ${l.descricao}`, `Fatura ${String(l.cartao || '').slice(0, 4)} · ${L.NOME_CAT[l.categoria] || l.categoria}`, `${l.natureza === 'C' ? '+' : '−'}${R(l.valorCent)}`, l.natureza === 'C' ? 'ok' : 'neg')).join('')}</div>`;
      c += `<div class="card"><div class="lb">Próxima fatura (${esc(nomeMes(L.somaMes(mes, 1)))})</div>R$ <span id="faturaProx">${R(prox.total)}</span></div>`;
      return c;
    };
    const sr = estado.saldo ? L.saldoReal(estado.saldo, estado.lancamentos, hoje()) : null;
    const contaHtml = (titulo) => `${titulo}<div class="card">${conta.length ? conta.map(x => x.h).join('') : '<div class="lb">Nada na conta neste mês.</div>'}</div>${provHtml}`;
    if (f === 'conta') h += (sr !== null && mes === L.mesDe(hoje()) ? `<div class="card"><div class="lb">Saldo real hoje</div><div class="big">R$ ${R(sr)}</div></div>` : '') + contaHtml('');
    else if (f === 'cartao') h += cartaoHtml();
    else {
      h += contaHtml(`<div class="grupo">Conta${sr !== null && mes === L.mesDe(hoje()) ? ' · saldo ' + R(sr) : ''}</div>`);
      h += `<div class="grupo">Cartão 1760 · fatura de ${esc(nomeMes(mes))}</div><div class="card">${fat.registrados.length ? fat.registrados.map(p => { const l = estado.lancamentos.find(x => x.id === p.id); return linha(`${dm(l.data)} ${l.descricao}${p.de > 1 ? ` ${p.parcela}/${p.de}` : ''}`, `Crédito · ${L.NOME_CAT[l.categoria]}`, `−${R(p.valor)}`, 'neg', l.id); }).join('') : '<div class="lb">Nada registrado para esta fatura.</div>'}</div>`;
      const porTipo = {}; L.pesos(estado.lancamentos).filter(p => p.mes === mes || (p.tipo !== 'credito' && L.mesDe(p.data) === mes)).forEach(p => { if (p.mes === mes) porTipo[p.tipo] = (porTipo[p.tipo] || 0) + p.valor; });
      if (Object.keys(porTipo).length) h += `<div class="card"><div class="lb">Por tipo (seus registros)</div>${Object.entries(porTipo).map(([k, v]) => `<div class="linha"><span>${NOME_TIPO[k]}</span><span class="num">${R(v)}</span></div>`).join('')}</div>`;
    }
    return h;
  }

  // ---------- Graficos ----------
  // So gastos (regra do usuario). Categoria: 2 graficos (todos os gastos e dia a dia). Mes a mes: valor em cima da barra + tabela.
  // Dividas: mes atual e futuros = posicao (parcela mensal e quantas faltam); meses passados = o que foi pago no mes.
  const CORES = { alimentacao: '#141210', transporte: '#c8371e', diversos: '#8a847a', saude: '#2f6b3a', educacao: '#b07d2a', assinaturas: '#5b6fa8',
    moradia: '#4a6b7d', dividas: '#7d3c4a', seguros: '#6b5a8a', previdencia: '#3d7d6b', tarifas: '#b0705a', ipva: '#9a9a4a' };
  const mil = c => (c / 100000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function rosca(titulo, g, idc) {
    const fatias = Object.entries(g.porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => [L.NOME_CAT[c] || c, v, CORES[c] || '#b9b3a8']);
    let h = `<div class="card" id="${idc}"><p class="sub">${titulo}</p>`;
    if (!g.total) return h + `<div class="lb">Sem gastos em ${esc(nomeMes(g.mes))}.</div></div>`;
    let ang = 0; const C = 2 * Math.PI * 50;
    const arcos = fatias.map(f => { const len = f[1] / g.total * C, a = `<circle cx="80" cy="80" r="50" fill="none" stroke="${f[2]}" stroke-width="24" stroke-dasharray="${len} ${C}" stroke-dashoffset="${-ang}" transform="rotate(-90 80 80)"/>`; ang += len; return a; }).join('');
    h += `<svg viewBox="0 0 160 160" width="100%" style="max-width:220px;display:block;margin:0 auto" role="img" aria-label="${esc(titulo)}">${arcos}<text x="80" y="84" text-anchor="middle" style="font-size:13px;fill:var(--ink)">${R(g.total)}</text></svg>`;
    h += `<div class="lb" style="text-align:center;margin-bottom:6px">${g.fonte === 'estimado' ? 'estimado (plano + seus registros)' : g.fonte === 'realizado' ? 'realizado (extrato e faturas + seus registros)' : ''}</div>`;
    return h + fatias.map(f => `<div class="linha"><span><span class="leg" style="background:${f[2]}"></span>${esc(f[0])}</span><span class="num">${R(f[1])}</span></div>`).join('') + '</div>';
  }
  function telaGraficos() {
    const sub = (v, n) => `<button class="pill ${aba === v ? 'on' : ''}" data-aba="${v}">${n}</button>`;
    let h = `<div class="pills">${sub('categoria', 'Categoria')}${sub('evolucao', 'Mês a mês')}${sub('dividas', 'Dívidas')}</div>`;
    const atual = L.mesDe(hoje());
    if (aba === 'categoria') {
      h += rosca('Todos os gastos', L.gastosMes(mes, estado.config[mes], estado.lancamentos, 'todos'), 'gTodos');
      h += rosca('Dia a dia (o que pesa no teto)', L.gastosMes(mes, estado.config[mes], estado.lancamentos, 'dia'), 'gDia');
    } else if (aba === 'evolucao') {
      const cats = [['total', 'Total do dia a dia'], ['alimentacao', 'Alimentação'], ['transporte', 'Transporte'], ['diversos', 'Diversos'], ['saude', 'Saúde'], ['educacao', 'Educação']];
      h += `<div class="pills">${cats.map(([v, n]) => `<button class="pill ${filtroEvo === v ? 'on' : ''}" data-evo="${v}">${n}</button>`).join('')}</div>`;
      const ms = []; for (let i = -5; i <= 6; i++) ms.push(L.somaMes(mes, i));
      const dados = ms.map(m => { const g = L.gastosMes(m, estado.config[m], estado.lancamentos, 'dia'); const cfg = estado.config[m];
        return { m, v: filtroEvo === 'total' ? g.total : (g.porCat[filtroEvo] || 0), est: g.fonte === 'estimado' || m > atual, vazio: g.fonte === 'sem dados', teto: cfg && filtroEvo === 'total' ? L.cent(cfg.teto) : null }; });
      const max = Math.max(1, ...dados.map(d => d.v), ...dados.map(d => d.teto || 0));
      const W = 320, H = 190, bw = W / 12, topo = 16;
      const y = v => H - 20 - v / max * (H - 20 - topo);
      const barras = dados.map((d, i) => { const hh = H - 20 - y(d.v); return `<rect x="${i * bw + 3}" y="${y(d.v)}" width="${bw - 6}" height="${hh}" rx="2" fill="${d.est ? 'url(#listra)' : 'var(--ink)'}" ${d.est ? 'stroke="#8a847a" stroke-width="0.6" data-futuro="1"' : ''}/>${d.v ? `<text x="${i * bw + bw / 2}" y="${y(d.v) - 3}" text-anchor="middle" style="font-size:8.5px;fill:var(--ink)" data-valor="${d.m}">${mil(d.v)}</text>` : ''}<text x="${i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${MESES[Number(d.m.slice(5, 7)) - 1].slice(0, 3)}</text>`; }).join('');
      const tetos = dados.map((d, i) => d.teto ? `<line x1="${i * bw + 1}" x2="${(i + 1) * bw - 1}" y1="${y(d.teto)}" y2="${y(d.teto)}" stroke="#c8371e" stroke-dasharray="3 2"/>` : '').join('');
      h += `<div class="card"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Gasto mês a mês"><defs><pattern id="listra" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="4" fill="#8a847a"/></pattern></defs>${barras}${tetos}</svg>
        <div class="lb">Valores em mil reais. Preto: realizado · listrado: estimado${filtroEvo === 'total' ? ' · tracejado vermelho: teto' : ''}.</div></div>`;
      h += `<div class="card"><table class="tab" id="tabMeses"><tr><th>Mês</th><th>Gasto</th>${filtroEvo === 'total' ? '<th>Teto</th>' : ''}</tr>${dados.map(d => `<tr class="${d.est ? 'fut' : ''} ${d.m === mes ? 'sel' : ''}"><td>${MESES[Number(d.m.slice(5, 7)) - 1].slice(0, 3)}/${d.m.slice(2, 4)}</td><td>${d.vazio ? '-' : R(d.v) + (d.est ? ' (est.)' : '')}</td>${filtroEvo === 'total' ? `<td>${d.teto ? R(d.teto) : '-'}</td>` : ''}</tr>`).join('')}</table></div>`;
    } else {
      // Quadro "Parcelas por mes": dividas + contas fixas (aluguel, condominio, luz, gas, internet/TV) + assinaturas.
      const ds = estado.dividas || [];
      const dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
      const lin = (nome, sub, v) => `<div class="linha"><span>${esc(nome)}${sub ? `<small class="lb" style="display:block">${esc(sub)}</small>` : ''}</span><span class="num">${v < 0 ? '−' + R(-v) : R(v)}</span></div>`;
      const tot = (n, v) => `<div class="linha tot"><span>${n}</span><span class="num">${R(v)}</span></div>`;
      const pagos = () => {
        const p = L.pagamentosDividas(mes, estado.lancamentos), f = L.fixasPagas(mes, estado.lancamentos);
        let c = '<div class="lb sec-t">Dívidas</div>' + (p.itens.length ? p.itens.map(l => lin(l.item || l.descricao, `${l.tipo_doc === 'fatura' ? 'na fatura do cartão ' + String(l.cartao).slice(0, 4) : dm(l.data)}${l.antecipada ? ' · antecipada' : ''}`, l.valorCent)).join('') : '<div class="lb">Nenhum pagamento de dívida.</div>');
        c += '<div class="lb sec-t">Contas fixas e assinaturas</div>' + (f.itens.length ? f.itens.map(i => lin(i.nome, `${i.cartao ? 'na fatura do cartão ' + String(i.cartao).slice(0, 4) : dm(i.data)}${i.valor < 0 ? ' · reembolso' : ''}`, i.valor)).join('') : '<div class="lb">Nenhuma conta fixa ou assinatura.</div>');
        return c + tot('Total pago', p.total + f.total);
      };
      if (mes < atual) return h + `<div class="card" id="dvPagos"><p class="sub">Pago em ${esc(nomeMes(mes))}</p>${pagos()}<div class="lb" style="margin-top:6px">Compra no cartão conta no mês da fatura. Item que não aparece não foi pago no mês ou não existe mais.</div></div>`;
      // Mes atual e futuros: quadro unico, cada linha com pago ou aberto.
      const q = L.quadroMes(mes, ds, estado.config[mes], estado.lancamentos, estado.contas);
      const nm = m => MESES[Number(m.slice(5, 7)) - 1].slice(0, 3) + '/' + m.slice(2, 4);
      const st = i => i.status === 'pago' ? `<b class="ok">pago</b>${i.cartao ? ' na fatura do cartão ' + String(i.cartao).slice(0, 4) : i.data ? ' ' + dm(i.data) : ''}` : '<b class="neg">aberto</b>';
      const linQ = (i, sub) => `<div class="linha" data-status="${i.status}"><span>${esc(i.nome)}<small class="lb" style="display:block">${st(i)}${sub ? ' · ' + esc(sub) : ''}</small></span><span class="num">${i.valor < 0 ? '−' + R(-i.valor) : R(i.valor)}</span></div>`;
      const subD = i => [i.unica ? (i.cartao ? 'na fatura do cartão ' + String(i.cartao).slice(0, 4) + ' · ' : '') + 'do plano (pagamento único)' : '', i.antecipada ? 'antecipada' + (i.parcelaDe && i.parcelaDe !== mes ? ', parcela de ' + nm(i.parcelaDe) : '') : '', i.restantes != null ? `faltam ${i.restantes} de ${i.total}` : '', i.obs || ''].filter(Boolean).join(' · ');
      const subF = i => i.status === 'pago' ? (i.reembolso ? 'reembolso' : '') : i.situacao;
      const dv = q.itens.filter(i => i.grupo === 'dividas'), fx = q.itens.filter(i => i.grupo === 'fixas');
      let c = '<div class="lb sec-t">Dívidas</div>' + (dv.length ? dv.map(i => linQ(i, subD(i))).join('') : '<div class="lb">Sem dívidas carregadas. Importe o arquivo de atualização.</div>');
      c += '<div class="lb sec-t">Contas fixas e assinaturas</div>' + (fx.length ? fx.map(i => linQ(i, subF(i))).join('') : '<div class="lb">Nenhuma conta fixa ou assinatura neste mês.</div>');
      h += `<div class="card" id="dvPosicao"><p class="sub">Dívidas e contas de ${esc(nomeMes(mes))}</p>${c}${tot('Pago', q.pago)}<div class="linha"><span>Em aberto</span><span class="num">${R(q.aberto)}</span></div>${tot('Total do mês', q.total)}<div class="lb" style="margin-top:6px">Dívidas: posição do último arquivo de atualização${estado.saldo ? ' (' + dm(estado.saldo.data) + ')' : ''}. Pago: confirmado no extrato ou na fatura. Contas: plano do mês; com conta emitida, vale a conta.</div></div>`;
    }
    return h;
  }

  // ---------- Conferencia ----------
  function telaConferencia() {
    const c = estado.conferencia;
    let h = '';
    if (c) {
      h += `<div class="card"><div class="lb">Fechamento de ${esc(nomeMes(c.mes))}</div><div class="linha"><span>App contra extratos e faturas</span><span class="num">${c.batem} batem · ${(c.diferencas || []).length} diferentes</span></div>`;
      const cor = { falta: 'neg', sobra: 'neg', valor: 'wr', previa: 'wr' };
      h += (c.diferencas || []).map(d => `<div class="linha"><span class="${cor[d.tipo] || ''}">${esc(d.texto)}<small class="lb" style="display:block">${esc(d.detalhe || '')}</small></span></div>`).join('');
      h += '<div class="lb" style="margin-top:8px">Cada diferença recebe o motivo e é corrigida ou sinalizada.</div></div>';
    } else h += '<div class="card vazio">Nenhuma conferência ainda. Ela chega no arquivo de atualização depois do fechamento.</div>';
    h += `<div class="card"><button class="btn" data-acao="exportar">Exportar</button><div class="lb" style="margin:6px 0 4px">Leva tudo o que está no app (gastos, contas e checklist). Serve para o fechamento e como cópia de segurança.</div><button class="btn sec" data-acao="importar">Importar atualização</button>
      <div class="lb" style="margin-top:10px">Salve e busque os arquivos em OneDrive › Documentos › Financas_Pessoais › 07_App.</div></div>`;
    return h;
  }

  // ---------- Checklist ----------
  function telaChecklist() {
    const itens = [...(estado.checklist || [])].sort((a, b) => (a.data || '').localeCompare(b.data || '') || (a.processo || '').localeCompare(b.processo || ''));
    if (!itens.length) return '<div class="card vazio">Sem pendências. Elas chegam no arquivo de atualização, depois que você aprova a análise.</div>';
    let h = '', dia = null, proc = null;
    for (const c of itens) {
      if (c.data !== dia) { if (dia !== null) h += '</div>'; dia = c.data; proc = null; const d = new Date(c.data + 'T12:00:00'); h += `<div class="grupo">${esc(d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }))}</div><div class="card">`; }
      if (c.processo !== proc) { proc = c.processo; h += `<div class="lb" style="margin-top:4px">${esc(proc)}</div>`; }
      h += `<label class="chk ${c.feito ? 'feito' : ''}"><input type="checkbox" data-chk="${esc(c.id)}" ${c.feito ? 'checked' : ''}><span>${esc(c.texto)}</span></label>`;
    }
    return h + '</div>';
  }

  // ---------- Arquivos ----------
  async function baixar(obj, nome) {
    const texto = JSON.stringify(obj, null, 1), arq = new File([texto], nome, { type: 'application/json' });
    try { if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], title: nome }); return toast('Arquivo pronto: salve em Arquivos › OneDrive › 07_App › Exportado_do_app.'); } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(arq); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Arquivo ' + nome + ' gerado.');
  }
  async function importar(file) {
    try {
      const arq = L.lerArquivo(await file.text());
      const antes = estado.lancamentos.length;
      estado = { ...estado, ...L.aplicar(estado, arq) };
      await salvar();
      toast(arq.tipo === 'atualizacao' ? `Atualização importada. Lançamentos: ${antes} → ${estado.lancamentos.length}.` : `Cópia restaurada: ${estado.lancamentos.length} lançamentos.`);
      desenhar();
    } catch (e) { toast(e.message || 'Não foi possível importar.'); }
  }

  // ---------- Navegacao ----------
  const TELAS = { inicio: telaInicio, registrar: telaRegistrar, movimentos: telaMovimentos, graficos: telaGraficos, conferencia: telaConferencia, checklist: telaChecklist };
  function desenhar(extra) {
    $('#tituloMes').textContent = tela === 'registrar' || tela === 'conferencia' || tela === 'checklist' ? ({ registrar: 'Registrar', conferencia: 'Conferência', checklist: 'Checklist' })[tela] : nomeMes(mes).replace(/^./, c => c.toUpperCase());
    if (tela === 'movimentos' && filtroMov === 'cartao') $('#tituloMes').textContent = 'Fatura de ' + nomeMes(mes);
    const comMes = ['inicio', 'movimentos', 'graficos'].includes(tela);
    $('#mesAnt').style.visibility = $('#mesProx').style.visibility = comMes ? 'visible' : 'hidden';
    $('#tela').innerHTML = TELAS[tela](extra);
    document.querySelectorAll('.abas button').forEach(b => b.classList.toggle('on', b.dataset.tela === tela));
  }
  function irPara(t) { tela = t; if (t !== 'registrar') { editando = null; editandoConta = null; } window.scrollTo(0, 0); desenhar(); }

  document.addEventListener('click', async ev => {
    const b = ev.target.closest('button,[data-editar],[data-editar-conta]'); if (!b) return;
    if (b.dataset.tela) return irPara(b.dataset.tela === 'registrar' && !editando && !editandoConta ? (rasc = novoRascunho(), rascC = novaConta(), modoReg = 'gasto', 'registrar') : b.dataset.tela);
    if (b.id === 'mesAnt') { mes = L.somaMes(mes, -1); return desenhar(); }
    if (b.id === 'mesProx') { mes = L.somaMes(mes, 1); return desenhar(); }
    if (b.dataset.campo) { lerForm(); const v = b.dataset.valor; rasc[b.dataset.campo] = v === 'true' ? true : v === 'false' ? false : v; if (b.dataset.campo === 'parcelado' && !rasc.parcelado) rasc.parcelas = 1; if (b.dataset.campo === 'parcelado' && rasc.parcelado) { rasc.tipo = 'credito'; if (Number(rasc.parcelas) < 2) rasc.parcelas = 2; } return desenhar(); }
    if (b.dataset.modo) { if (modoReg === 'gasto') lerForm(); else lerConta(); modoReg = b.dataset.modo; return desenhar(); }
    if (b.dataset.cc) { lerConta(); rascC.chave = b.dataset.cc; return desenhar(); }
    if (b.dataset.editarConta) {
      const c = (estado.contas || []).find(x => x.id === b.dataset.editarConta); if (!c || c.status !== 'emitida') return;
      editandoConta = c.id; modoReg = 'conta'; rascC = { chave: c.chave, descricao: c.descricao || '', valor: R(c.valorCent), vencimento: c.vencimento };
      tela = 'registrar'; return desenhar();
    }
    if (b.dataset.filtro) { filtroMov = b.dataset.filtro; return desenhar(); }
    if (b.dataset.aba) { aba = b.dataset.aba; return desenhar(); }
    if (b.dataset.evo) { filtroEvo = b.dataset.evo; return desenhar(); }
    if (b.dataset.editar) {
      const l = estado.lancamentos.find(x => x.id === b.dataset.editar); if (!l) return;
      editando = l.id; rasc = { parcelado: l.parcelas > 1, parcelas: l.parcelas, valor: R(l.valorCent), tipo: l.tipo, conta: l.conta || '', categoria: l.categoria, descricao: l.descricao, data: l.data };
      tela = 'registrar'; return desenhar();
    }
    const acao = b.dataset.acao;
    if (acao === 'apagarConta') { estado.contas = (estado.contas || []).filter(x => x.id !== editandoConta); editandoConta = null; rascC = novaConta(); await salvar(); toast('Conta apagada.'); return irPara('movimentos'); }
    if (acao === 'cancelarConta') { editandoConta = null; rascC = novaConta(); return irPara('movimentos'); }
    if (acao === 'apagar') { estado.lancamentos = estado.lancamentos.filter(x => x.id !== editando); editando = null; rasc = novoRascunho(); await salvar(); toast('Lançamento apagado.'); return irPara('movimentos'); }
    if (acao === 'cancelar') { editando = null; rasc = novoRascunho(); return irPara('movimentos'); }
    if (acao === 'exportar') return baixar(L.exportar(estado, L.mesDe(hoje()), new Date().toISOString()), `app_${hoje()}.json`);
    if (acao === 'importar') return $('#arquivo').click();
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset && (ev.target.dataset.editar || ev.target.dataset.editarConta)) ev.target.click(); });
  document.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (ev.target.id === 'formConta') {
      lerConta(); const c = montarConta(), erros = L.validarConta(c, hoje());
      if (erros.length) return desenhar(erros);
      estado.contas = estado.contas || [];
      const i = estado.contas.findIndex(x => x.id === c.id);
      if (i >= 0) estado.contas[i] = c; else estado.contas.push(c);
      await salvar(); editandoConta = null; rascC = novaConta(); mes = L.mesDe(hoje());
      toast('Conta salva como emitida.'); return irPara('inicio');
    }
    lerForm();
    const l = montar(), erros = L.validar(l);
    if (erros.length) return desenhar(erros);
    const i = estado.lancamentos.findIndex(x => x.id === l.id);
    if (i >= 0) estado.lancamentos[i] = l; else estado.lancamentos.push(l);
    await salvar(); editando = null; rasc = novoRascunho(); mes = L.mesTeto(l, 1);
    toast(`Salvo. Conta no teto de ${nomeMes(mes)}.`); irPara('inicio');
  });
  document.addEventListener('input', ev => {
    if (['cValor', 'cVenc', 'cDesc'].includes(ev.target.id)) { lerConta(); const p = $('#previaConta'), n = previaConta(); if (p) p.outerHTML = n || '<div id="previaConta"></div>'; else if (n) { const s = $('#formConta button[type=submit]'); if (s) s.insertAdjacentHTML('beforebegin', n); } return; } if (['fData'].includes(ev.target.id)) { lerForm(); const p = document.querySelector('#form .lb b'); if (p) p.textContent = previa(); } });
  document.addEventListener('change', async ev => {
    if (ev.target.id === 'arquivo' && ev.target.files[0]) { await importar(ev.target.files[0]); ev.target.value = ''; }
    if (ev.target.dataset && ev.target.dataset.chk) { const c = estado.checklist.find(x => x.id === ev.target.dataset.chk); if (c) { c.feito = ev.target.checked; await salvar(); desenhar(); } }
    if (ev.target.id === 'fData') { lerForm(); desenhar(); }
  });

  (async function iniciar() {
    try { const e = await DB.ler(); if (e) estado = { ...estado, ...e }; } catch (e) { toast('Não foi possível ler os dados do aparelho.'); }
    DB.persistir();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    desenhar();
  })();
})();
