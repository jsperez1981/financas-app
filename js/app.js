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

  let estado = { lancamentos: [], config: {}, checklist: [], dividas: [], conferencia: null };
  let tela = 'inicio', mes = L.mesDe(hoje()), aba = 'categoria', filtroMov = 'tudo', filtroEvo = 'total', editando = null;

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
    if (L.avisoExportar(hoje())) h += `<div class="aviso"><b>Dias 01 a 05: hora do fechamento.</b><br>Exporte o mês que fechou e coloque extratos e faturas na pasta.<button class="btn sec" data-acao="exportarMes">Exportar ${esc(nomeMes(L.somaMes(L.mesDe(hoje()), -1)))}</button></div>`;
    if (!s) return h + `<div class="card vazio">Sem teto para ${esc(nomeMes(mes))}.<br>Importe o arquivo de atualização na tela Conferência.</div>`;
    const env = [['alimentacao', 'Alimentação'], ['transporte', 'Transporte'], ['diversos', 'Diversos (inclui Saúde e Educação)']];
    h += `<div class="card"><div class="lb">Ainda pode gastar no mês</div><div class="big ${s.disponivel < 0 ? 'neg' : ''}">R$ ${R(s.disponivel)}</div><div class="lb">livre do mês: ${R(s.livre)}${cfg.soConta ? ' · só PIX, débito e dinheiro' : ''}</div></div><div class="card">`;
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
  function telaMovimentos() {
    const f = filtroMov, pill = (v, n) => `<button class="pill ${f === v ? 'on' : ''}" data-filtro="${v}">${n}</button>`;
    let h = `<div class="pills">${pill('tudo', 'Tudo')}${pill('itau', 'Itaú')}${pill('bradesco', 'Bradesco')}${pill('1760', '1760')}${pill('pix', 'PIX')}${pill('debito', 'Débito')}${pill('credito', 'Crédito')}${pill('dinheiro', 'Dinheiro')}${pill('auto', 'Automáticos')}</div>`;
    const itens = [];
    for (const p of L.pesos(estado.lancamentos)) {
      if (p.mes !== mes) continue;
      const l = estado.lancamentos.find(x => x.id === p.id);
      itens.push({ id: l.id, data: l.data, nome: l.descricao + (p.de > 1 ? ` ${p.parcela}/${p.de}` : ''), sub: `${NOME_TIPO[l.tipo]} ${l.cartao || NOME_CONTA[l.conta] || ''} · ${L.NOME_CAT[l.categoria]}`, valor: p.valor, tipo: l.tipo, conta: l.conta, cartao: l.cartao, auto: false });
    }
    for (const l of estado.lancamentos.filter(x => x.origem === 'historico' && L.mesDe(x.data) === mes)) {
      itens.push({ id: l.id, data: l.data, nome: l.descricao, sub: `Histórico · ${L.NOME_CAT[l.categoria] || l.categoria}${l.conta ? ' · ' + (NOME_CONTA[l.conta] || l.conta) : ''}`, valor: l.valorCent, credito: l.natureza === 'C', conta: l.conta, auto: false, hist: true });
    }
    const cfg = estado.config[mes];
    for (const a of (cfg && cfg.automaticos) || []) itens.push({ nome: a.desc, sub: `Automático · ${L.NOME_CAT[a.cat || a.grupo] || a.grupo}${a.noTeto ? '' : ', fora do teto'}${a.status === 'previa' ? ' · prévia, a confirmar' : ''}`, valor: L.cent(a.valor), auto: true, previa: a.status === 'previa', data: mes + '-00' });
    const ok = i => f === 'tudo' || (f === 'auto' ? i.auto : f === '1760' ? i.cartao === '1760' : ['itau', 'bradesco'].includes(f) ? i.conta === f : i.tipo === f);
    const lista = itens.filter(ok).sort((a, b) => b.data.localeCompare(a.data));
    if (!lista.length) return h + `<div class="card vazio">Nada em ${esc(nomeMes(mes))} com esse filtro.</div>`;
    const porTipo = {}; itens.filter(i => i.tipo && !i.auto).forEach(i => { porTipo[i.tipo] = (porTipo[i.tipo] || 0) + i.valor; });
    h += '<div class="card">' + lista.map(i => `<div class="mov" ${i.auto || i.hist ? '' : `data-editar="${esc(i.id)}" role="button" tabindex="0"`}><span>${esc(i.nome)}<small>${esc(i.sub)}</small></span><span class="num ${i.credito ? 'ok' : i.previa ? 'wr' : 'neg'}">${i.credito ? '+' : '-'}${R(i.valor)}</span></div>`).join('') + '</div>';
    if (Object.keys(porTipo).length) h += `<div class="card"><div class="lb">Por tipo no mês (seus registros)</div>${Object.entries(porTipo).map(([k, v]) => `<div class="linha"><span>${NOME_TIPO[k]}</span><span class="num">${R(v)}</span></div>`).join('')}</div>`;
    return h;
  }

  // ---------- Graficos ----------
  const CORES = { alimentacao: '#141210', transporte: '#c8371e', diversos: '#8a847a', saude: '#2f6b3a', educacao: '#b07d2a', assinaturas: '#5b6fa8', parcelas: '#b9b3a8' };
  function gastoMes(m, cat) {
    const cfg = estado.config[m];
    let t = 0;
    const vale = c => cat === 'total' ? true : (cat === c);
    if (cfg) {
      for (const p of L.pesos(estado.lancamentos)) if (p.mes === m && vale(p.cat) && !(cfg.soConta && p.tipo === 'credito')) t += p.valor;
      if (cat === 'total') (cfg.automaticos || []).filter(a => a.noTeto).forEach(a => { t += L.cent(a.valor); });
      else (cfg.automaticos || []).filter(a => a.noTeto && a.cat === cat).forEach(a => { t += L.cent(a.valor); });
      return { v: t, plano: true };
    }
    const varCats = ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao', 'assinaturas'];
    for (const l of estado.lancamentos) if (l.origem === 'historico' && l.natureza !== 'C' && L.mesDe(l.data) === m && (cat === 'total' ? varCats.includes(l.categoria) : l.categoria === cat)) t += l.valorCent;
    return { v: t, plano: false };
  }
  function telaGraficos() {
    const sub = (v, n) => `<button class="pill ${aba === v ? 'on' : ''}" data-aba="${v}">${n}</button>`;
    let h = `<div class="pills">${sub('categoria', 'Categoria')}${sub('evolucao', 'Mês a mês')}${sub('dividas', 'Dívidas')}</div>`;
    if (aba === 'categoria') {
      const cfg = estado.config[mes], s = L.situacao(mes, cfg, estado.lancamentos);
      const fatias = [];
      if (s) {
        ['alimentacao', 'transporte', 'diversos', 'saude', 'educacao'].forEach(c => { if (s.porCat[c]) fatias.push([L.NOME_CAT[c], s.porCat[c], CORES[c]]); });
        const assin = (cfg.automaticos || []).filter(a => a.noTeto && a.grupo === 'assinaturas').reduce((x, a) => x + L.cent(a.valor), 0);
        const parc = (cfg.automaticos || []).filter(a => a.noTeto && a.grupo !== 'assinaturas').reduce((x, a) => x + L.cent(a.valor), 0);
        if (assin) fatias.push(['Assinaturas', assin, CORES.assinaturas]);
        if (parc) fatias.push(['Parcelas antigas', parc, CORES.parcelas]);
      } else {
        const g = {}; estado.lancamentos.filter(l => l.origem === 'historico' && l.natureza !== 'C' && L.mesDe(l.data) === mes).forEach(l => { g[l.categoria] = (g[l.categoria] || 0) + l.valorCent; });
        Object.entries(g).sort((a, b) => b[1] - a[1]).forEach(([c, v]) => fatias.push([L.NOME_CAT[c] || c, v, CORES[c] || CORES.parcelas]));
      }
      const tot = fatias.reduce((x, f) => x + f[1], 0);
      if (!tot) return h + `<div class="card vazio">Sem gastos em ${esc(nomeMes(mes))}.</div>`;
      let ang = 0; const C = 2 * Math.PI * 50;
      const arcos = fatias.map(f => { const len = f[1] / tot * C, a = `<circle cx="80" cy="80" r="50" fill="none" stroke="${f[2]}" stroke-width="24" stroke-dasharray="${len} ${C}" stroke-dashoffset="${-ang}" transform="rotate(-90 80 80)"/>`; ang += len; return a; }).join('');
      h += `<div class="card"><svg viewBox="0 0 160 160" width="100%" style="max-width:260px;display:block;margin:0 auto" role="img" aria-label="Gastos por categoria">${arcos}<text x="80" y="84" text-anchor="middle" style="font-size:14px;fill:var(--ink)">${R(tot)}</text></svg>`;
      h += fatias.sort((a, b) => b[1] - a[1]).map(f => `<div class="linha"><span><span class="leg" style="background:${f[2]}"></span>${esc(f[0])}</span><span class="num">${R(f[1])}</span></div>`).join('') + '</div>';
    } else if (aba === 'evolucao') {
      const cats = [['total', 'Total'], ['alimentacao', 'Alimentação'], ['transporte', 'Transporte'], ['diversos', 'Diversos'], ['saude', 'Saúde'], ['educacao', 'Educação']];
      h += `<div class="pills">${cats.map(([v, n]) => `<button class="pill ${filtroEvo === v ? 'on' : ''}" data-evo="${v}">${n}</button>`).join('')}</div>`;
      const ms = []; for (let i = -11; i <= 0; i++) ms.push(L.somaMes(mes, i));
      const dados = ms.map(m => ({ m, ...gastoMes(m, filtroEvo) }));
      const max = Math.max(1, ...dados.map(d => d.v), filtroEvo === 'total' ? 400000 : 0);
      const W = 320, H = 180, bw = W / 12;
      const barras = dados.map((d, i) => { const hh = d.v / max * (H - 30); return `<rect x="${i * bw + 3}" y="${H - 20 - hh}" width="${bw - 6}" height="${hh}" rx="2" fill="${d.plano ? 'var(--ink)' : '#8a847a'}"><title>${esc(nomeMes(d.m))}: ${R(d.v)}</title></rect><text x="${i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${MESES[Number(d.m.slice(5, 7)) - 1].slice(0, 3)}</text>`; }).join('');
      const linha = filtroEvo === 'total' ? `<line x1="0" x2="${W}" y1="${H - 20 - 400000 / max * (H - 30)}" y2="${H - 20 - 400000 / max * (H - 30)}" stroke="#c8371e" stroke-dasharray="4 3"/>` : '';
      const comPlano = dados.filter(d => d.plano && d.v && !(estado.config[d.m] || {}).soConta);
      h += `<div class="card"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Gasto mês a mês">${barras}${linha}</svg><div class="lb">${filtroEvo === 'total' ? 'Linha vermelha: teto de 4.000. ' : ''}Cinza: antes do plano. Preto: com o plano.</div>`;
      if (comPlano.length) { const mx = comPlano.reduce((a, b) => b.v > a.v ? b : a), mn = comPlano.reduce((a, b) => b.v < a.v ? b : a); h += `<div class="linha"><span>Maior mês</span><span class="num">${esc(nomeMes(mx.m))}: ${R(mx.v)}</span></div><div class="linha"><span>Menor mês</span><span class="num">${esc(nomeMes(mn.m))}: ${R(mn.v)}</span></div>`; }
      h += '</div>';
    } else {
      const ds = estado.dividas || [];
      if (!ds.length) return h + '<div class="card vazio">Sem dívidas carregadas. Importe o arquivo de atualização.</div>';
      h += '<div class="card">' + ds.map(d => { const pct = Math.round(d.restantes / d.total * 100); return `<div class="linha" style="border:0;padding-bottom:2px"><span>${esc(d.nome)}</span><span class="num">${d.restantes} de ${d.total}</span></div><div class="bar"><i style="width:${100 - pct}%;background:var(--ok)"></i></div>`; }).join('');
      h += `<div class="linha"><span>Parcela total por mês</span><span class="num">R$ ${R(ds.reduce((x, d) => x + L.cent(d.parcela), 0))}</span></div></div>`;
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
    const ant = L.somaMes(L.mesDe(hoje()), -1);
    h += `<div class="card"><button class="btn" data-acao="exportarMes">Exportar ${esc(nomeMes(ant))}</button><button class="btn sec" data-acao="exportarAgora">Exportar agora (cópia de segurança)</button><button class="btn sec" data-acao="importar">Importar atualização</button>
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
    const comMes = ['inicio', 'movimentos', 'graficos'].includes(tela);
    $('#mesAnt').style.visibility = $('#mesProx').style.visibility = comMes ? 'visible' : 'hidden';
    $('#tela').innerHTML = TELAS[tela](extra);
    document.querySelectorAll('.abas button').forEach(b => b.classList.toggle('on', b.dataset.tela === tela));
  }
  function irPara(t) { tela = t; if (t !== 'registrar') editando = null; window.scrollTo(0, 0); desenhar(); }

  document.addEventListener('click', async ev => {
    const b = ev.target.closest('button,[data-editar]'); if (!b) return;
    if (b.dataset.tela) return irPara(b.dataset.tela === 'registrar' && !editando ? (rasc = novoRascunho(), 'registrar') : b.dataset.tela);
    if (b.id === 'mesAnt') { mes = L.somaMes(mes, -1); return desenhar(); }
    if (b.id === 'mesProx') { mes = L.somaMes(mes, 1); return desenhar(); }
    if (b.dataset.campo) { lerForm(); const v = b.dataset.valor; rasc[b.dataset.campo] = v === 'true' ? true : v === 'false' ? false : v; if (b.dataset.campo === 'parcelado' && !rasc.parcelado) rasc.parcelas = 1; if (b.dataset.campo === 'parcelado' && rasc.parcelado) { rasc.tipo = 'credito'; if (Number(rasc.parcelas) < 2) rasc.parcelas = 2; } return desenhar(); }
    if (b.dataset.filtro) { filtroMov = b.dataset.filtro; return desenhar(); }
    if (b.dataset.aba) { aba = b.dataset.aba; return desenhar(); }
    if (b.dataset.evo) { filtroEvo = b.dataset.evo; return desenhar(); }
    if (b.dataset.editar) {
      const l = estado.lancamentos.find(x => x.id === b.dataset.editar); if (!l) return;
      editando = l.id; rasc = { parcelado: l.parcelas > 1, parcelas: l.parcelas, valor: R(l.valorCent), tipo: l.tipo, conta: l.conta || '', categoria: l.categoria, descricao: l.descricao, data: l.data };
      tela = 'registrar'; return desenhar();
    }
    const acao = b.dataset.acao;
    if (acao === 'apagar') { estado.lancamentos = estado.lancamentos.filter(x => x.id !== editando); editando = null; rasc = novoRascunho(); await salvar(); toast('Lançamento apagado.'); return irPara('movimentos'); }
    if (acao === 'cancelar') { editando = null; rasc = novoRascunho(); return irPara('movimentos'); }
    if (acao === 'exportarMes') { const m = L.somaMes(L.mesDe(hoje()), -1); return baixar(L.exportar(estado, m, new Date().toISOString()), `app_${m}.json`); }
    if (acao === 'exportarAgora') return baixar(L.exportar(estado, null, new Date().toISOString()), `app_copia_${hoje()}.json`);
    if (acao === 'importar') return $('#arquivo').click();
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset && ev.target.dataset.editar) ev.target.click(); });
  document.addEventListener('submit', async ev => {
    ev.preventDefault(); lerForm();
    const l = montar(), erros = L.validar(l);
    if (erros.length) return desenhar(erros);
    const i = estado.lancamentos.findIndex(x => x.id === l.id);
    if (i >= 0) estado.lancamentos[i] = l; else estado.lancamentos.push(l);
    await salvar(); editando = null; rasc = novoRascunho(); mes = L.mesTeto(l, 1);
    toast(`Salvo. Conta no teto de ${nomeMes(mes)}.`); irPara('inicio');
  });
  document.addEventListener('input', ev => { if (['fData'].includes(ev.target.id)) { lerForm(); const p = document.querySelector('#form .lb b'); if (p) p.textContent = previa(); } });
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
