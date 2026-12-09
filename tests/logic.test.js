// Testes das regras (valores ficticios). Rodar: node --test tests/logic.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const ASSIN = 500.00; // valores ficticios
const cfg = (parcDiv, folgas = []) => ({ teto: 4000, automaticos: [{ grupo: 'assinaturas', desc: 'Assinaturas', valor: ASSIN, noTeto: true }, { grupo: 'diversos', desc: 'Parcelas antigas', valor: parcDiv, noTeto: true }, { grupo: 'moradia', desc: 'Aluguel', valor: 1800.00, noTeto: false }], folgas });
let seq = 0;
const lanc = (o) => ({ id: 'x' + (++seq), origem: 'manual', parcelas: 1, conta: 'itau', ...o, valorCent: L.cent(o.valor) });

test('1. Envelopes com centavo impar: livre 1.499,99 -> 150,00 / 674,99 / 675,00 (centavo em Diversos)', () => {
  const livre = L.livreDoMes(cfg(2000.01));
  assert.equal(livre, 149999);
  assert.deepEqual(L.envelopes(livre), { transporte: 15000, alimentacao: 67499, diversos: 67500 });
});

test('2. Envelopes com livre par: 3.200,00 -> 150,00 / 1.525,00 / 1.525,00', () => {
  const livre = L.livreDoMes(cfg(300.00));
  assert.equal(livre, 320000);
  assert.deepEqual(L.envelopes(livre), { transporte: 15000, alimentacao: 152500, diversos: 152500 });
});

test('3. Credito em 27/12 conta em jan; em 28/12 conta em fev; PIX conta no proprio mes', () => {
  assert.equal(L.mesTeto({ tipo: 'credito', data: '2026-12-27' }), '2027-01');
  assert.equal(L.mesTeto({ tipo: 'credito', data: '2026-12-28' }), '2027-02');
  assert.equal(L.mesTeto({ tipo: 'pix', data: '2026-12-28' }), '2026-12');
  assert.equal(L.mesTeto({ tipo: 'credito', data: '2026-11-30' }), '2027-01');
});

test('4. Parcelado 3 x 89,90 em 28/12 -> fev, mar, abr', () => {
  const l = lanc({ tipo: 'credito', cartao: '1760', data: '2026-12-28', valor: 89.90, parcelas: 3, categoria: 'diversos', descricao: 'Tenis' });
  const p = L.pesos([l]);
  assert.deepEqual(p.map(x => [x.mes, x.valor]), [['2027-02', 8990], ['2027-03', 8990], ['2027-04', 8990]]);
});

test('5. Saque de 80,00 em Alimentacao consome 80,00 uma vez', () => {
  const s = L.situacao('2027-01', cfg(2000.01), [lanc({ tipo: 'dinheiro', conta: 'itau', data: '2027-01-10', valor: 80, categoria: 'alimentacao', descricao: 'Saque feira' })]);
  assert.equal(s.gasto.alimentacao, 8000);
  assert.equal(s.totalGasto, 8000);
});

test('6. Envelope estourado fica marcado e o lancamento e aceito', () => {
  const l = lanc({ tipo: 'pix', data: '2027-01-05', valor: 700, categoria: 'diversos', descricao: 'Presente' });
  assert.deepEqual(L.validar(l), []);
  const s = L.situacao('2027-01', cfg(2000.01), [l]);
  assert.equal(s.estourado.diversos, true);
  assert.equal(s.disponivel, 149999 - 70000);
});

test('6b. Saude e Educacao consomem o envelope Diversos', () => {
  const s = L.situacao('2027-01', cfg(2000.01), [
    lanc({ tipo: 'pix', data: '2027-01-05', valor: 40, categoria: 'saude', descricao: 'Farmacia' }),
    lanc({ tipo: 'debito', data: '2027-01-06', valor: 20, categoria: 'educacao', descricao: 'Caderno' })]);
  assert.equal(s.gasto.diversos, 6000);
  assert.equal(s.porCat.saude, 4000);
  assert.equal(s.porCat.educacao, 2000);
});

test('7. Editar e apagar recalculam o mes', () => {
  const l = lanc({ tipo: 'pix', data: '2027-01-05', valor: 50, categoria: 'alimentacao', descricao: 'Padaria' });
  let lancs = [l];
  assert.equal(L.situacao('2027-01', cfg(2000.01), lancs).gasto.alimentacao, 5000);
  lancs = [{ ...l, valorCent: 2000 }];
  assert.equal(L.situacao('2027-01', cfg(2000.01), lancs).gasto.alimentacao, 2000);
  lancs = [];
  assert.equal(L.situacao('2027-01', cfg(2000.01), lancs).gasto.alimentacao, 0);
});

test('8. Exportar e importar em app limpo: mesma quantidade e mesma soma', () => {
  const lancs = [
    lanc({ tipo: 'pix', data: '2027-01-05', valor: 18.5, categoria: 'alimentacao', descricao: 'Padaria' }),
    lanc({ tipo: 'credito', cartao: '1760', data: '2027-01-07', valor: 31.2, categoria: 'transporte', descricao: 'Uber' }),
    lanc({ tipo: 'credito', cartao: '1760', data: '2027-01-08', valor: 89.9, parcelas: 3, categoria: 'diversos', descricao: 'Tenis' })];
  const arq = JSON.stringify(L.exportar({ lancamentos: lancs, checklist: [] }, '2027-01', '2027-02-01T10:00:00'));
  const limpo = L.aplicar({ lancamentos: [] }, L.lerArquivo(arq));
  assert.deepEqual(L.resumo(limpo.lancamentos), L.resumo(lancs));
});

test('9. Importar atualizacao nao apaga lancamentos do mes novo', () => {
  const novoMes = lanc({ tipo: 'pix', data: '2027-02-02', valor: 12, categoria: 'alimentacao', descricao: 'Cafe' });
  const fechado = lanc({ tipo: 'pix', data: '2027-01-20', valor: 32, categoria: 'alimentacao', descricao: 'Lanche' });
  const atual = { tipo: 'atualizacao', versao: 1, meses: { '2027-02': cfg(1500.00) },
    correcoes: [{ acao: 'atualizar', id: fechado.id, lancamento: { ...fechado, valorCent: 2300 } }] };
  const r = L.aplicar({ lancamentos: [novoMes, fechado] }, atual);
  assert.equal(r.lancamentos.length, 2);
  assert.ok(r.lancamentos.find(l => l.id === novoMes.id));
  assert.equal(r.lancamentos.find(l => l.id === fechado.id).valorCent, 2300);
});

test('10. Parcela antecipada: sem comprovacao nada muda; com comprovacao de 400,00 o livre sobe 400,00', () => {
  assert.equal(L.livreDoMes(cfg(2000.01, [{ desc: 'Parcelas', valor: 400, comprovado: false }])), 149999);
  assert.equal(L.livreDoMes(cfg(2000.01, [{ desc: 'Parcelas', valor: 400, comprovado: true }])), 189999);
});

test('11. Previas de luz e gas ficam a confirmar', () => {
  const fixos = [{ grupo: 'moradia', desc: 'Luz', valor: 250.10, status: 'previa' }, { grupo: 'moradia', desc: 'Gas', valor: 30.05, status: 'previa' }];
  assert.deepEqual(fixos.map(f => [f.desc, L.cent(f.valor), f.status]), [['Luz', 25010, 'previa'], ['Gas', 3005, 'previa']]);
});

test('Mes especial: teto 1.000,01 a partir de 07/12, so PIX, debito e dinheiro', () => {
  const dez = { teto: 1000.01, aPartirDe: '2026-12-07', soConta: true, automaticos: [], folgas: [] };
  assert.deepEqual(L.envelopes(L.livreDoMes(dez)), { transporte: 15000, alimentacao: 42500, diversos: 42501 });
  const s = L.situacao('2026-12', dez, [
    lanc({ tipo: 'pix', data: '2026-12-04', valor: 60, categoria: 'diversos', descricao: 'Antes de 07/12' }),
    lanc({ tipo: 'pix', data: '2026-12-08', valor: 25, categoria: 'alimentacao', descricao: 'Padaria' }),
    lanc({ tipo: 'credito', cartao: '1760', data: '2026-12-10', valor: 100, categoria: 'diversos', descricao: 'Cartao vai para jan' })]);
  assert.equal(s.totalGasto, 2500);
});

test('Comprometido no mes seguinte soma compras no cartao depois do fechamento', () => {
  const s = L.situacao('2027-01', cfg(2000.01), [lanc({ tipo: 'credito', cartao: '1760', data: '2026-12-29', valor: 89.9, categoria: 'diversos', descricao: 'x' })]);
  assert.equal(s.comprometidoProx, 8990);
});

test('Validacao barra o que nao pode', () => {
  assert.ok(L.validar({ data: '2027-01-01', valorCent: 1000, tipo: 'pix', conta: 'itau', categoria: 'diversos', descricao: 'x', parcelas: 3 }).includes('Compra parcelada só existe no cartão.'));
  assert.ok(L.validar({ data: '2027-01-01', valorCent: 0, tipo: 'pix', conta: 'itau', categoria: 'diversos', descricao: 'x' }).length > 0);
  assert.ok(L.validar({ data: '2027-01-01', valorCent: 100, tipo: 'credito', cartao: '3996', categoria: 'diversos', descricao: 'x' }).includes('No crédito, o cartão é o 1760.'));
});

test('Arquivo de versao mais nova e recusado', () => {
  assert.throws(() => L.lerArquivo(JSON.stringify({ tipo: 'atualizacao', versao: 99 })), /versão mais nova/);
  assert.throws(() => L.lerArquivo('nao json'), /JSON/);
});

test('Aviso de exportar entre 01 e 05', () => {
  assert.equal(L.avisoExportar('2027-02-01'), true);
  assert.equal(L.avisoExportar('2027-02-05'), true);
  assert.equal(L.avisoExportar('2027-02-06'), false);
});

test('V6. Saldo real: extrato menos PIX, debito e dinheiro registrados depois do extrato; credito nao mexe', () => {
  const saldo = { data: '2027-03-05', valor: 5000.00 };
  const lancs = [
    lanc({ tipo: 'pix', data: '2027-03-04', valor: 10, categoria: 'alimentacao', descricao: 'Antes do extrato' }),
    lanc({ tipo: 'pix', data: '2027-03-07', valor: 20, categoria: 'alimentacao', descricao: 'Padaria' }),
    lanc({ tipo: 'dinheiro', data: '2027-03-08', valor: 50, categoria: 'diversos', descricao: 'Saque' }),
    lanc({ tipo: 'credito', cartao: '1760', data: '2027-03-08', valor: 100, categoria: 'diversos', descricao: 'Cartao' }),
    lanc({ tipo: 'debito', data: '2027-03-20', valor: 30, categoria: 'transporte', descricao: 'Futuro' })];
  assert.equal(L.saldoReal(saldo, lancs, '2027-03-10'), 500000 - 2000 - 5000);
  assert.equal(L.saldoReal(null, lancs, '2027-03-10'), null);
});

test('V6. Caixa: disponivel = saldo - debitos provisionados + creditos provisionados; pode usar = disponivel - guardar', () => {
  const cfgM = { provisoes: [{ data: '2027-03-10', desc: 'Conta', valor: 300, tipo: 'D' }, { data: '2027-03-20', desc: 'Bonus', valor: 1000, tipo: 'C' }, { data: '2027-03-21', desc: 'Parcela', valor: 200.01, tipo: 'D' }], guardar: 2500 };
  const campos = r => ({ saldo: r.saldo, debitos: r.debitos, creditos: r.creditos, disponivel: r.disponivel, guardar: r.guardar, podeUsar: r.podeUsar });
  assert.deepEqual(campos(L.resumoCaixa(500000, cfgM)), { saldo: 500000, debitos: 50001, creditos: 100000, disponivel: 549999, guardar: 250000, podeUsar: 299999 });
  assert.deepEqual(campos(L.resumoCaixa(100000, {})), { saldo: 100000, debitos: 0, creditos: 0, disponivel: 100000, guardar: 0, podeUsar: 100000 });
});

test('V6. Fatura do 1760: registradas do mes da fatura + identificadas do 1760; outros cartoes ficam fora', () => {
  const cfgM = { automaticos: [{ grupo: 'diversos', desc: 'Parcela A', valor: 100, noTeto: true, cartao: '1760' }, { grupo: 'diversos', desc: 'Parcela B', valor: 70, noTeto: true, cartao: '4857' },
    { grupo: 'moradia', desc: 'Aluguel no cartao', valor: 300, noTeto: false, cartao: '1760' }, { grupo: 'assinaturas', desc: 'Streaming', valor: 40, noTeto: true }] };
  const lancs = [lanc({ tipo: 'credito', cartao: '1760', data: '2027-02-10', valor: 89.9, parcelas: 3, categoria: 'diversos', descricao: 'Tenis' }),
    lanc({ tipo: 'pix', data: '2027-02-10', valor: 15, categoria: 'alimentacao', descricao: 'Pix' })];
  const f = L.fatura('2027-03', cfgM, lancs);
  assert.equal(f.totalRegistrado, 8990);
  assert.equal(f.totalIdentificado, 40000);
  assert.equal(f.total, 48990);
  assert.equal(f.aIdentificar.length, 1);
});

test('V6. Importar atualizacao com saldo grava o saldo e mantem os lancamentos', () => {
  const l = lanc({ tipo: 'pix', data: '2027-03-07', valor: 20, categoria: 'alimentacao', descricao: 'Padaria' });
  const r = L.aplicar({ lancamentos: [l] }, { tipo: 'atualizacao', versao: 1, saldo: { data: '2027-03-05', valor: 5000 } });
  assert.deepEqual(r.saldo, { data: '2027-03-05', valor: 5000 });
  assert.equal(r.lancamentos.length, 1);
  const r2 = L.aplicar(r, { tipo: 'atualizacao', versao: 1 });
  assert.deepEqual(r2.saldo, { data: '2027-03-05', valor: 5000 });
});

// ---------- Contas emitidas (valores ficticios) ----------
const cfgAtual = { guardar: 3000, provisoes: [{ id: 'P1', data: '2027-03-10', desc: 'Gás', valor: 30, tipo: 'D', conta: 'itau' }, { id: 'P2', data: '2027-03-15', desc: 'Juros', valor: 100, tipo: 'D', conta: 'itau' }, { id: 'P3', data: '2027-03-20', desc: 'Bonus', valor: 500, tipo: 'C', conta: 'bradesco' }] };
const cfgProx = { automaticos: [{ grupo: 'moradia', desc: 'Luz', valor: 200.00, noTeto: false }, { grupo: 'moradia', desc: 'Aluguel', valor: 1500, noTeto: false }, { grupo: 'moradia', desc: 'Aluguel de ago parcelado no cartão', valor: 400, noTeto: false, cartao: '1760' }] };
const conta = (o) => ({ id: 'c' + (++seq), status: 'emitida', descricao: '', ...o, valorCent: L.cent(o.valor) });

test('C0. Sem contas o caixa fica igual ao da V6', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [], '2027-03', cfgProx);
  assert.deepEqual([r.debitos, r.creditos, r.disponivel, r.guardar, r.ajusteProx, r.reserva, r.podeUsar], [13000, 50000, 1037000, 300000, 0, 0, 737000]);
  assert.equal(L.resumoCaixa(1000000, cfgAtual).podeUsar, 737000);
});

test('C1. Conta do mes atual sem provisao igual: entra como debito e reduz o pode usar', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'luz', valor: 180.50, vencimento: '2027-03-25' })], '2027-03', cfgProx);
  assert.equal(r.debitos, 13000 + 18050); assert.equal(r.podeUsar, 737000 - 18050);
});

test('C2. Conta do mes atual substitui a provisao da mesma conta (nao soma)', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'gas', valor: 45, vencimento: '2027-03-12' })], '2027-03', cfgProx);
  assert.equal(r.debitos, 10000 + 4500); assert.equal(r.substituidas.length, 1); assert.equal(r.podeUsar, 737000 + 3000 - 4500);
});

test('C3. Mes seguinte: ajusta o guardar pela diferenca contra a estimativa (abaixo e acima)', () => {
  const abaixo = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'luz', valor: 180.11, vencimento: '2027-04-04' })], '2027-03', cfgProx);
  assert.equal(abaixo.ajusteProx, 1989); assert.equal(abaixo.podeUsar, 737000 + 1989);
  const acima = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'aluguel', valor: 1550, vencimento: '2027-04-07' })], '2027-03', cfgProx);
  assert.equal(acima.ajusteProx, -5000); assert.equal(acima.podeUsar, 737000 - 5000);
});

test('C4. Mes seguinte sem estimativa (Outra): guarda o valor inteiro', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'outra', descricao: 'Boleto', valor: 99.99, vencimento: '2027-04-10' })], '2027-03', cfgProx);
  assert.equal(r.ajusteProx, -9999); assert.equal(r.podeUsar, 737000 - 9999);
});

test('C5. Depois do mes seguinte: reserva o valor inteiro desde ja', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'outra', descricao: 'Boleto', valor: 500, vencimento: '2027-05-10' }), conta({ chave: 'luz', valor: 210, vencimento: '2027-06-04' })], '2027-03', cfgProx);
  assert.equal(r.reserva, 71000); assert.equal(r.ajusteProx, 0); assert.equal(r.podeUsar, 737000 - 71000);
});

test('C6. Conta paga nao entra em nada', () => {
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'luz', valor: 180, vencimento: '2027-03-25', status: 'paga' }), conta({ chave: 'luz', valor: 180, vencimento: '2027-04-04', status: 'paga' })], '2027-03', cfgProx);
  assert.equal(r.podeUsar, 737000);
});

test('C7. Contas nao entram no teto do dia a dia', () => {
  const s1 = L.situacao('2027-03', cfg(2000.01), []);
  const r = L.resumoCaixa(1000000, cfgAtual, [conta({ chave: 'luz', valor: 180, vencimento: '2027-03-25' })], '2027-03', cfgProx);
  assert.ok(r.contasMes > 0); assert.deepEqual(L.situacao('2027-03', cfg(2000.01), []), s1);
});

test('C8. Validacao da conta emitida', () => {
  const ok = { chave: 'luz', valorCent: 100, vencimento: '2027-04-04' };
  assert.deepEqual(L.validarConta(ok, '2027-03-08'), []);
  assert.ok(L.validarConta({ ...ok, chave: '' }, '2027-03-08').includes('Escolha a conta.'));
  assert.ok(L.validarConta({ ...ok, chave: 'outra' }, '2027-03-08').includes('Escreva a descrição.'));
  assert.ok(L.validarConta({ ...ok, valorCent: 0 }, '2027-03-08').includes('Informe um valor maior que zero.'));
  assert.ok(L.validarConta({ ...ok, vencimento: '' }, '2027-03-08').includes('Informe o vencimento.'));
  assert.ok(L.validarConta({ ...ok, vencimento: '2027-02-28' }, '2027-03-08').includes('Vencimento em mês que já passou.'));
});

test('C9. Exportar e importar levam as contas; atualizacao nunca apaga conta e so o Claude marca paga', () => {
  const c = conta({ chave: 'luz', valor: 180, vencimento: '2027-04-04' });
  const arq = JSON.parse(JSON.stringify(L.exportar({ lancamentos: [], checklist: [], contas: [c] }, '2027-03', 'x')));
  const limpo = L.aplicar({ lancamentos: [] }, L.lerArquivo(JSON.stringify(arq)));
  assert.equal(limpo.contas.length, 1);
  const r = L.aplicar(limpo, { tipo: 'atualizacao', versao: 1 });
  assert.equal(r.contas.length, 1); assert.equal(r.contas[0].status, 'emitida');
  const r2 = L.aplicar(r, { tipo: 'atualizacao', versao: 1, contas_pagas: [{ id: c.id, data: '2027-04-04' }] });
  assert.equal(r2.contas[0].status, 'paga'); assert.equal(r.contas[0].status, 'emitida');
});

test('C10. Editar e apagar recalculam', () => {
  const c = conta({ chave: 'luz', valor: 180.11, vencimento: '2027-04-04' });
  assert.equal(L.resumoCaixa(1000000, cfgAtual, [{ ...c, valorCent: 21000 }], '2027-03', cfgProx).ajusteProx, -1000);
  assert.equal(L.resumoCaixa(1000000, cfgAtual, [], '2027-03', cfgProx).ajusteProx, 0);
});

test('C11. Estimativas pendentes: so contas fixas fora do cartao e sem conta emitida', () => {
  const e = L.estimativas('2027-04', cfgProx, [conta({ chave: 'luz', valor: 180, vencimento: '2027-04-04' })]);
  assert.deepEqual(e.map(x => [x.chave, x.valor, x.base]), [['aluguel', 150000, 'último valor']]);
  assert.equal(L.estimativas('2027-04', cfgProx, []).find(x => x.chave === 'luz').base, 'média 6 meses');
});

test('C12. Chave da conta: campo novo `chave` ou pelo nome (moradia fora do cartao, provisao de debito)', () => {
  assert.equal(L.chaveDe({ grupo: 'moradia', desc: 'Internet/TV (com celular)' }), 'internet');
  assert.equal(L.chaveDe({ grupo: 'moradia', desc: 'Condomínio parcelado no cartão', cartao: '1760' }), null);
  assert.equal(L.chaveDe({ grupo: 'seguros', desc: 'Luz' }), null);
  assert.equal(L.chaveDe({ tipo: 'C', desc: 'Gás' }, true), null);
  assert.equal(L.chaveDe({ chave: 'luz', grupo: 'x', desc: 'qualquer' }), 'luz');
});

// ---------- Graficos: so gastos (valores ficticios) ----------
const H = (o) => ({ id: 'h' + (++seq), origem: 'historico', tipo_doc: 'extrato', natureza: 'D', ...o, valorCent: L.cent(o.valor) });

test('G1. Mes com extrato: so gastos; neutros, receitas e patrimonio ficam fora; estorno abate', () => {
  const ls = [H({ data: '2026-09-03', categoria: 'neutros', valor: 40000 }), H({ data: '2026-09-05', categoria: 'moradia', valor: 1500 }),
    H({ data: '2026-09-06', categoria: 'alimentacao', valor: 100 }), H({ data: '2026-09-07', categoria: 'diversos', valor: 80 }),
    H({ data: '2026-09-08', categoria: 'diversos', valor: 30, natureza: 'C' }), H({ data: '2026-09-09', categoria: 'receitas', valor: 5000, natureza: 'C' }),
    H({ data: '2026-09-10', categoria: 'dividas', valor: 900 })];
  const t = L.gastosMes('2026-09', null, ls, 'todos'), d = L.gastosMes('2026-09', null, ls, 'dia');
  assert.equal(t.fonte, 'realizado');
  assert.deepEqual(t.porCat, { moradia: 150000, alimentacao: 10000, diversos: 5000, dividas: 90000 });
  assert.equal(t.total, 255000);
  assert.deepEqual(d.porCat, { alimentacao: 10000, diversos: 5000 }); assert.equal(d.total, 15000);
});

test('G2. Mes com extrato + registros do app depois da ultima data do extrato (sem contar duas vezes)', () => {
  const ls = [H({ data: '2026-12-03', categoria: 'diversos', valor: 50 }),
    lanc({ tipo: 'pix', data: '2026-12-02', valor: 50, categoria: 'diversos', descricao: 'ja esta no extrato' }),
    lanc({ tipo: 'debito', data: '2026-12-08', valor: 25.5, categoria: 'alimentacao', descricao: 'Padaria' }),
    lanc({ tipo: 'credito', cartao: '1760', data: '2026-12-08', valor: 90, categoria: 'diversos', descricao: 'vai para jan' })];
  const g = L.gastosMes('2026-12', { teto: 1000.01, soConta: true, aPartirDe: '2026-12-07', automaticos: [] }, ls, 'dia');
  assert.deepEqual(g.porCat, { diversos: 5000, alimentacao: 2550 });
});

test('G3. Mes sem extrato com plano: estimado = itens do plano + registros; todos inclui fixos, dia so o teto; patrimonio fora', () => {
  const c = { teto: 4000, automaticos: [{ grupo: 'assinaturas', cat: 'assinaturas', desc: 'A', valor: 50, noTeto: true }, { grupo: 'diversos', cat: 'saude', desc: 'Farmacia', valor: 30, noTeto: true },
    { grupo: 'moradia', desc: 'Aluguel', valor: 1000, noTeto: false }, { grupo: 'patrimonio', desc: 'Capitalizacao', valor: 100, noTeto: false }] };
  const ls = [lanc({ tipo: 'credito', cartao: '1760', data: '2026-12-08', valor: 90, categoria: 'diversos', descricao: 'cai em jan' })];
  const t = L.gastosMes('2027-01', c, ls, 'todos'), d = L.gastosMes('2027-01', c, ls, 'dia');
  assert.equal(t.fonte, 'estimado');
  assert.deepEqual(t.porCat, { assinaturas: 5000, saude: 3000, moradia: 100000, diversos: 9000 });
  assert.deepEqual(d.porCat, { assinaturas: 5000, saude: 3000, diversos: 9000 });
  assert.equal(L.gastosMes('2027-01', null, [], 'todos').fonte, 'sem dados');
});

test('G4. Pagamentos de dividas do mes: valor realmente pago, por data', () => {
  const ls = [H({ data: '2026-12-07', categoria: 'dividas', valor: 300.25, descricao: 'Antecipacao' }), H({ data: '2026-12-01', categoria: 'dividas', valor: 1000.10, descricao: 'Parcela' }),
    H({ data: '2026-12-02', categoria: 'moradia', valor: 10, descricao: 'x' }), H({ data: '2026-11-03', categoria: 'dividas', valor: 1, descricao: 'outro mes' })];
  const p = L.pagamentosDividas('2026-12', ls);
  assert.deepEqual(p.itens.map(l => l.valorCent), [100010, 30025]); assert.equal(p.total, 130035);
});

test('G5. L2-b: compra no cartao conta no mes da fatura (competencia); extrato pelo mes do lancamento', () => {
  const ls = [H({ data: '2026-11-20', categoria: 'alimentacao', valor: 90, tipo_doc: 'fatura', competencia: '2026-12' }),
    H({ data: '2026-12-04', categoria: 'moradia', valor: 3000 }), H({ data: '2026-11-10', categoria: 'diversos', valor: 50 })];
  assert.equal(L.gastosMes('2026-12', null, ls, 'todos').total, 9000 + 300000);
  assert.equal(L.gastosMes('2026-11', null, ls, 'todos').total, 5000);
  const d = [H({ data: '2026-09-07', categoria: 'dividas', valor: 700, tipo_doc: 'fatura', competencia: '2026-12', antecipada: true })];
  assert.equal(L.pagamentosDividas('2026-12', d).total, 70000); assert.equal(L.pagamentosDividas('2026-09', d).total, 0);
});

test('G6. L3-a: item do plano pago antecipado sai do grafico do mes original (e segue no teto)', () => {
  const cfg = { teto: 4000, automaticos: [{ grupo: 'diversos', cat: 'diversos', desc: 'Loja', valor: 250, noTeto: true, antecipado: true },
    { grupo: 'alimentacao', cat: 'alimentacao', desc: 'x', valor: 100, noTeto: true }] };
  assert.equal(L.gastosMes('2027-02', cfg, [], 'dia').total, 10000);
  assert.equal(L.livreDoMes(cfg), 400000 - 25000 - 10000); // C2-b: a parcela antecipada continua consumindo o teto
});

test('G7. Contas fixas e assinaturas: pagas no mes (reembolso abate) e plano com conta emitida no lugar da estimativa', () => {
  const ls = [H({ data: '2026-12-04', categoria: 'moradia', valor: 1000, item: 'Condomínio' }), H({ data: '2026-12-07', categoria: 'moradia', valor: 40, natureza: 'C', item: 'Condomínio' }),
    H({ data: '2026-11-13', categoria: 'assinaturas', valor: 100, item: 'Apple', tipo_doc: 'fatura', competencia: '2026-12' }), H({ data: '2026-12-01', categoria: 'moradia', valor: 10, item: 'Recarga' })];
  const p = L.fixasPagas('2026-12', ls);
  assert.deepEqual(p.itens.map(i => [i.nome, i.valor, i.cartao]), [['Condomínio', 100000, null], ['Condomínio', -4000, null], ['Apple', 10000, undefined]]); assert.equal(p.total, 100000 - 4000 + 10000);
  const cfg = { automaticos: [{ grupo: 'moradia', desc: 'Luz', valor: 300, chave: 'luz', base: 'media6' }, { grupo: 'moradia', desc: 'Aluguel', valor: 3000, chave: 'aluguel', base: 'ultimo' },
    { grupo: 'assinaturas', desc: 'Musica', valor: 40 }, { grupo: 'dividas', desc: 'x', valor: 1 }] };
  const contas = [{ id: 'c1', chave: 'luz', valorCent: 28000, vencimento: '2027-01-04', status: 'emitida' }];
  const f = L.fixasPlano('2027-01', cfg, contas);
  assert.deepEqual(f.itens.map(i => [i.nome, i.valor, i.situacao, i.chave]), [['Luz', 28000, 'conta emitida', 'luz'], ['Aluguel', 300000, 'estimado', 'aluguel'], ['Musica', 4000, 'plano', null]]);
  assert.equal(f.total, 28000 + 300000 + 4000);
});

test('G8. 1-b: quadro unico do mes com pago/aberto; antecipada vale para o mes da parcela; conta paga troca o plano', () => {
  const ds = [{ nome: 'Carro', parcela: 2000, restantes: 23, total: 60 }, { nome: 'Consignado', parcela: 1000, restantes: 70, total: 72, obs: 'desconto no holerite' }];
  const ls = [H({ data: '2026-12-02', categoria: 'dividas', valor: 1990, divida: 'Carro' }),
    H({ data: '2026-12-07', categoria: 'dividas', valor: 1950, divida: 'Carro', parcelaDe: '2027-01', antecipada: true }),
    H({ data: '2025-12-13', categoria: 'dividas', valor: 1100, item: 'Dívida protestada', tipo_doc: 'fatura', competencia: '2026-12', cartao: '9999' }),
    H({ data: '2026-12-04', categoria: 'moradia', valor: 3000, item: 'Aluguel' })];
  const cfgJ = { automaticos: [{ grupo: 'moradia', desc: 'Aluguel', valor: 3000, chave: 'aluguel', base: 'ultimo' }, { grupo: 'moradia', desc: 'Luz', valor: 300, chave: 'luz', base: 'media6' }] };
  const dez = L.quadroMes('2026-12', ds, { automaticos: [{ grupo: 'moradia', desc: 'Aluguel', valor: 3000, chave: 'aluguel', base: 'ultimo' }] }, ls, []);
  assert.deepEqual(dez.itens.map(i => [i.nome, i.status, i.valor]), [['Carro', 'pago', 199000], ['Consignado', 'aberto', 100000],
    ['Dívida protestada', 'pago', 110000], ['Carro', 'pago', 195000], ['Aluguel', 'pago', 300000]]);
  assert.equal(dez.pago, 199000 + 110000 + 195000 + 300000); assert.equal(dez.aberto, 100000);
  const jan = L.quadroMes('2027-01', ds, cfgJ, ls, []);
  assert.deepEqual(jan.itens.map(i => [i.nome, i.status, i.valor, !!i.antecipada]), [['Carro', 'pago', 195000, true], ['Consignado', 'aberto', 100000, false],
    ['Aluguel', 'aberto', 300000, false], ['Luz', 'aberto', 30000, false]]);
});

test('G9. P2: fatura que veio no arquivo: total por cartao (estorno abate, pagamento fica fora), antecipadas a parte, pagamento so com total igual', () => {
  const ls = [H({ data: '2026-11-10', categoria: 'diversos', valor: 100, tipo_doc: 'fatura', competencia: '2026-12', cartao: '1111 (adicional 22)' }),
    H({ data: '2026-11-11', categoria: 'diversos', valor: 10, natureza: 'C', tipo_doc: 'fatura', competencia: '2026-12', cartao: '1111' }),
    H({ data: '2026-11-05', categoria: 'neutros', valor: 900, natureza: 'C', tipo_doc: 'fatura', competencia: '2026-12', cartao: '1111' }),
    H({ data: '2026-11-12', categoria: 'tarifas', valor: 20, tipo_doc: 'fatura', competencia: '2026-12', cartao: '2222' }),
    H({ data: '2026-12-07', categoria: 'diversos', valor: 50, tipo_doc: 'fatura', competencia: '2026-12', cartao: '3333', antecipada: true }),
    H({ data: '2026-12-01', categoria: 'diversos', valor: 7, tipo_doc: 'fatura', competencia: '2027-01', cartao: '1111' })];
  const pagas = [{ mes: '2026-12', cartao: '1111', total: 90, pagaEm: '2026-12-04' }, { mes: '2026-12', cartao: '2222', total: 25, pagaEm: '2026-12-04' }];
  const r = L.resumoFaturas('2026-12', ls, pagas);
  assert.deepEqual(r.cartoes, [{ cartao: '1111', total: 9000, pagaEm: '2026-12-04' }, { cartao: '2222', total: 2000, pagaEm: null }]);
  assert.equal(r.antecipadas, 5000); assert.deepEqual(r.cartoesAntecipadas, ['3333']); assert.equal(r.total, 16000);
  assert.equal(L.resumoFaturas('2027-02', ls, pagas), null);
  const e = L.aplicar({ lancamentos: [], faturasPagas: [{ mes: '2026-12', cartao: '1111', total: 1, pagaEm: 'x' }] }, { tipo: 'atualizacao', versao: 1, faturas_pagas: pagas });
  assert.deepEqual(e.faturasPagas, pagas);
});

test('G10. Etapa 2: teto conta o extrato ate o ultimo extrato de cada conta; registro de PIX/debito so depois; credito e saque pelo registro', () => {
  const dez = { teto: 1000.01, aPartirDe: '2026-12-07', soConta: true, automaticos: [], folgas: [] };
  const ls = [H({ data: '2026-12-07', categoria: 'alimentacao', valor: 30, conta: 'aaa' }), H({ data: '2026-12-08', categoria: 'alimentacao', valor: 20, conta: 'aaa' }),
    H({ data: '2026-12-07', dataCompra: '2026-12-05', categoria: 'alimentacao', valor: 99, conta: 'aaa' }),
    H({ data: '2026-12-07', categoria: 'alimentacao', valor: 5, natureza: 'C', conta: 'aaa' }), H({ data: '2026-12-07', categoria: 'neutros', valor: 500, conta: 'aaa' }),
    H({ data: '2026-12-05', categoria: 'diversos', valor: 7, conta: 'bbb' }),
    lanc({ tipo: 'debito', conta: 'aaa', data: '2026-12-08', valor: 20, categoria: 'alimentacao', descricao: 'mesma compra do extrato' }),
    lanc({ tipo: 'pix', conta: 'aaa', data: '2026-12-09', valor: 11, categoria: 'diversos', descricao: 'depois do extrato' }),
    lanc({ tipo: 'pix', conta: 'bbb', data: '2026-12-08', valor: 4, categoria: 'transporte', descricao: 'outra conta, extrato so ate 05/12' }),
    lanc({ tipo: 'dinheiro', conta: 'aaa', data: '2026-12-08', valor: 9, categoria: 'alimentacao', descricao: 'saque' })];
  const s = L.situacao('2026-12', dez, ls);
  assert.deepEqual(s.gasto, { alimentacao: 3000 + 2000 - 500 + 900, transporte: 400, diversos: 1100 });
  assert.equal(s.totalGasto, 4500 + 900 + 400 + 1100);
  assert.deepEqual(L.ultimoExtrato(ls), { aaa: '2026-12-08', bbb: '2026-12-05' });
});

test('G11. S3-a: divida so ate a ultima parcela (salvo pagamento no mes); divida unica do plano entra aberta', () => {
  const ds = [{ nome: 'A', parcela: 100, restantes: 1, total: 5, ultima: '2027-01' }, { nome: 'B', parcela: 50, restantes: 10, total: 10 }];
  const cfgS = { automaticos: [{ grupo: 'dividas', desc: 'Aparelho valor final', valor: 900, unica: true, cartao: '9999' }, { grupo: 'dividas', desc: 'Outra do plano', valor: 1 }] };
  const jan = L.quadroMes('2027-01', ds, null, [], []), fev = L.quadroMes('2027-02', ds, cfgS, [], []);
  assert.deepEqual(jan.itens.map(i => i.nome), ['A', 'B']);
  assert.deepEqual(fev.itens.map(i => [i.nome, i.status, i.valor]), [['B', 'aberto', 5000], ['Aparelho valor final', 'aberto', 90000]]);
  const pagoDepois = L.quadroMes('2027-03', ds, null, [H({ data: '2027-03-02', categoria: 'dividas', valor: 100, divida: 'A' })], []);
  assert.deepEqual(pagoDepois.itens.map(i => [i.nome, i.status]), [['A', 'pago'], ['B', 'aberto']]);
});
