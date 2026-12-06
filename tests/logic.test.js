// Testes das regras. Rodar: node --test tests/logic.test.js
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
  assert.deepEqual(L.resumoCaixa(500000, cfgM), { saldo: 500000, debitos: 50001, creditos: 100000, disponivel: 549999, guardar: 250000, podeUsar: 299999 });
  assert.deepEqual(L.resumoCaixa(100000, {}), { saldo: 100000, debitos: 0, creditos: 0, disponivel: 100000, guardar: 0, podeUsar: 100000 });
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
