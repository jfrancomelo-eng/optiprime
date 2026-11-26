// Teste de ponta a ponta: sobe os dois servidores com um banco temporário e percorre os fluxos
// principais pela API, verificando a coerência entre pedidos, pagamentos, contas e estoque.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.OPTIPRIME_LOG = '0';
const { startServers } = await import('../server/main.js');
const { hashPassword } = await import('../server/auth.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optiprime-test-'));
let S, db;
const pw = () => 'T' + crypto.randomBytes(9).toString('base64url') + '9a';

function client(port) {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'optiprime', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
}

const CEO_PW = pw();
let ceo, vend, caixa, est;

before(async () => {
  S = await startServers({ file: path.join(dir, 'db.sqlite'), portLoja: 0, portSite: 0, quiet: true });
  db = S.db;
  db.prepare("INSERT INTO users(username, name, role, password_hash, must_change_password, created_at) VALUES ('ceo.teste','CEO Teste','ceo',?,0,?)")
    .run(hashPassword(CEO_PW), new Date().toISOString());
  ceo = client(S.portLoja);
  assert.equal((await ceo('POST', '/api/login', { username: 'ceo.teste', password: CEO_PW })).status, 200);

  async function mk(username, role) {
    const r = await ceo('POST', '/api/usuarios', { username, name: username, role });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const p = pw();
    const c = client(S.portLoja);
    assert.equal((await c('POST', '/api/redefinir', { username, codigo: r.data.activation_code, nova: p })).status, 200);
    assert.equal((await c('POST', '/api/login', { username, password: p })).status, 200);
    return c;
  }
  vend = await mk('vendedor1', 'vendedor');
  caixa = await mk('caixa1', 'caixa');
  est = await mk('estoque1', 'estoque');
});

after(() => {
  S.loja.close();
  S.site.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const pid = (code) => db.prepare('SELECT id FROM products WHERE code = ?').get(code).id;
const pidByName = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
const qty = (productId, key) => db.prepare('SELECT qty FROM stock_items WHERE product_id = ? AND variant_key = ?').get(productId, key)?.qty ?? 0;

let customerId, orderId;

test('catálogo veio dos anexos', async () => {
  const r = await vend('GET', '/api/produtos/codigo/B52');
  assert.equal(r.status, 200);
  assert.equal(r.data.name, 'Bloco V.S AR 1.56');
  assert.equal(r.data.tiers[0].price_cents, 2499);
  assert.deepEqual(r.data.tiers[0].base_values, [0.5, 2, 4, 6, 8]);
  assert.equal(r.data.cost_cents, undefined, 'vendedor não vê custo');
  const busca = await vend('GET', '/api/produtos?q=-8.00');
  assert.ok(busca.data.some((p) => p.name === 'VS Acabada AR 1.56'), 'busca por grau');
});

test('permissões: vendedor não cadastra cliente, não vê financeiro nem usuários', async () => {
  assert.equal((await vend('POST', '/api/clientes', { code: 'X1', company_name: 'X' })).status, 403);
  assert.equal((await vend('GET', '/api/financeiro/resumo')).status, 403);
  assert.equal((await vend('GET', '/api/usuarios')).status, 403);
  assert.equal((await caixa('GET', '/api/financeiro/resumo')).status, 403);
  assert.equal((await est('GET', '/api/config')).status, 403);
});

test('estoque: entrada e níveis', async () => {
  const r = await est('POST', '/api/estoque/movimentos', { product_id: pid('B52'), base: 4, quantity: 10, type: 'inicial', document: 'INV-01' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(qty(pid('B52'), 'base=4.00'), 10);
  const bad = await est('POST', '/api/estoque/movimentos', { product_id: pid('B52'), base: 3, quantity: 1, type: 'entrada' });
  assert.equal(bad.status, 400, 'base fora da grade');
  assert.equal((await est('POST', '/api/estoque/niveis', { product_id: pid('B52'), base: 4, min: 7, recommended: 12 })).status, 200);
});

test('cliente com conta', async () => {
  const r = await ceo('POST', '/api/clientes', { code: 'OT001', company_name: 'Ótica Teste', cnpj: '11.222.333/0001-81', contact_name: 'Ana', credit_allowed: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  customerId = r.data.id;
  assert.equal((await ceo('POST', '/api/clientes', { code: 'OT002', company_name: 'X', cnpj: '11.222.333/0001-82' })).status, 400, 'CNPJ inválido');
});

test('venda de balcão: grade, preço estendido, aviso de estoque, baixa exata', async () => {
  const fora = await vend('POST', '/api/pedidos', { items: [{ product_id: pidByName('VS Acabada AR 1.56'), unit: 'peca', quantity: 1, esf: -10.25, cil: 0 }] });
  assert.equal(fora.status, 400, 'grau fora da grade');
  const preco = await vend('POST', '/api/pedidos', { items: [{ product_id: pid('B52'), unit: 'peca', quantity: 1, base: 4, unit_price_cents: 1 }] });
  assert.equal(preco.status, 403, 'vendedor não altera preço');

  const mi1 = pid('MI1');
  const items = [
    { product_id: pid('B52'), unit: 'peca', quantity: 2, base: 4 },
    { product_id: pid('B52'), unit: 'par', quantity: 1, base: 4 },
    { product_id: pidByName('VS Acabada AR 1.56'), unit: 'peca', quantity: 1, esf: -7, cil: -4.5 },
    { product_id: mi1, unit: 'peca', quantity: 1, base: 4, add: 2, side: 'OD', pair_group: 'g1' },
    { product_id: mi1, unit: 'peca', quantity: 1, base: 4, add: 2, side: 'OE', pair_group: 'g1' },
  ];
  const r1 = await vend('POST', '/api/pedidos', { customer_id: customerId, items, encaminhar: true, conferido: true });
  assert.equal(r1.status, 409, 'estoque insuficiente pede confirmação');
  assert.ok(r1.data.needs_confirmation);
  orderId = r1.data.order_id;
  const o = (await vend('GET', `/api/pedidos/${orderId}`)).data;
  assert.equal(o.status, 'rascunho');
  // 2×24,99 + par 49,98 + estendido 49,99 + 2×29,99
  assert.equal(o.total_cents, 2 * 2499 + 4998 + 4999 + 2 * 2999);
  assert.equal(o.lenses_count, 2 + 2 + 1 + 2);
  assert.equal(o.items[2].is_extended, 1);
  assert.equal((await vend('POST', `/api/pedidos/${orderId}/encaminhar`, { conferido: false })).status, 400, 'lembrete de conferência obrigatório');
  assert.equal((await vend('POST', `/api/pedidos/${orderId}/encaminhar`, { conferido: true, accept_shortage: true })).status, 200);
  assert.equal(qty(pid('B52'), 'base=4.00'), 10 - 4);
  assert.equal(qty(mi1, 'base=4.00|add=+2.00|side=OD'), -1);
  assert.equal(qty(mi1, 'base=4.00|add=+2.00|side=OE'), -1);
  const low = (await est('GET', '/api/estoque/itens?baixo=1')).data;
  assert.ok(low.some((x) => x.variant_key === 'base=4.00' && x.missing_to_recommended === 6), 'abaixo do mínimo e quanto falta');
});

test('caixa: pagamento dividido, troco e conta do cliente', async () => {
  assert.equal((await vend('POST', `/api/pedidos/${orderId}/pagamentos`, { payments: [{ method: 'pix', amount_cents: 100 }] })).status, 403);
  const o = (await caixa('GET', `/api/pedidos/${orderId}`)).data;
  const total = o.total_cents;
  const over = await caixa('POST', `/api/pedidos/${orderId}/pagamentos`, { payments: [{ method: 'pix', amount_cents: total + 1 }] });
  assert.equal(over.status, 400, 'não aceita mais que o devido');
  const r = await caixa('POST', `/api/pedidos/${orderId}/pagamentos`, {
    payments: [
      { method: 'pix', amount_cents: 5000 },
      { method: 'debito', amount_cents: 3000 },
      { method: 'dinheiro', amount_cents: 2000, tendered_cents: 5000 },
      { method: 'conta', amount_cents: total - 10000 },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.balance.received_cents, 10000, 'conta não conta como recebido');
  assert.equal(r.data.balance.on_account_cents, total - 10000);
  const after = (await caixa('GET', `/api/pedidos/${orderId}`)).data;
  assert.equal(after.status, 'concluido');
  assert.equal(after.created_at, o.created_at, 'data original preservada');
  assert.ok(after.payments.every((p) => p.received_at >= o.created_at));
  const cli = (await caixa('GET', `/api/clientes/${customerId}`)).data;
  assert.equal(cli.account.balance_cents, total - 10000);
  const pay = await caixa('POST', `/api/clientes/${customerId}/conta/pagamentos`, { method: 'credito', amount_cents: 1000 });
  assert.equal(pay.status, 200);
  assert.equal(pay.data.account.balance_cents, total - 11000);
});

test('fechamento de caixa: diferença exige observação e autorização de gerente/CEO', async () => {
  const prev = (await caixa('GET', '/api/caixa/fechamento/previa')).data;
  assert.equal(prev.expected.pix, 5000);
  assert.equal(prev.expected.debito, 3000);
  assert.equal(prev.expected.dinheiro, 2000);
  assert.equal(prev.expected.credito, 1000, 'pagamento de conta entra no crédito');
  assert.ok(prev.on_account > 0);
  const counted = { pix: 5000, debito: 3000, credito: 1000, dinheiro: 1900 };
  let r = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted });
  assert.equal(r.status, 400, 'diferença sem observação');
  r = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'Faltaram R$ 1,00' });
  assert.equal(r.status, 403, 'caixa precisa de autorização');
  r = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'Faltaram R$ 1,00', authorizer: { username: 'ceo.teste', password: 'errada123' } });
  assert.equal(r.status, 403);
  r = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'Faltaram R$ 1,00', authorizer: { username: 'ceo.teste', password: CEO_PW } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const k = db.prepare('SELECT * FROM cash_closures WHERE id = ?').get(r.data.id);
  assert.equal(JSON.parse(k.differences).dinheiro, -100);
  assert.throws(() => db.prepare("UPDATE cash_closures SET notes = 'x' WHERE id = ?").run(r.data.id), /não pode ser alterado/);
  assert.throws(() => db.prepare('DELETE FROM payments').run(), /não podem ser apagados/);
  const again = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'dup', authorizer: { username: 'ceo.teste', password: CEO_PW } });
  assert.equal(again.status, 409, 'não fecha o mesmo período duas vezes');
});

let siteOrderId, site, site2;

test('site de pedidos: ativação, catálogo sem dados internos, isolamento entre clientes', async () => {
  const act = await ceo('POST', `/api/clientes/${customerId}/portal`, {});
  assert.equal(act.status, 200);
  site = client(S.portSite);
  const sp = pw();
  assert.equal((await site('POST', '/api/ativar', { codigo: 'OT001', ativacao: act.data.activation_code, nova: sp })).status, 200);
  assert.equal((await site('POST', '/api/ativar', { codigo: 'OT001', ativacao: act.data.activation_code, nova: sp })).status, 400, 'código de uso único');
  assert.equal((await site('POST', '/api/login', { codigo: 'OT001', senha: sp })).status, 200);
  const cat = (await site('GET', '/api/catalogo')).data;
  const json = JSON.stringify(cat);
  assert.ok(!json.includes('cost_cents') && !json.includes('stock_policy') && !json.includes('default_min'), 'sem dados internos');
  assert.ok(cat.produtos.length > 30);
  for (const p of ['/api/usuarios', '/api/financeiro/resumo', '/api/estoque/itens', '/api/clientes']) {
    assert.equal((await site('GET', p)).status, 404, `rota interna ausente no site: ${p}`);
  }
  const mi1 = pid('MI1');
  const r = await site('POST', '/api/pedidos', {
    customer_id: 999, observacoes: 'Entregar terça',
    items: [
      { product_id: mi1, unit: 'peca', quantity: 1, base: 6, add: 1.5, side: 'OD', pair_group: 'p', unit_price_cents: 1 },
      { product_id: mi1, unit: 'peca', quantity: 1, base: 6, add: 1.5, side: 'OE', pair_group: 'p' },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  siteOrderId = r.data.id;
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(siteOrderId);
  assert.equal(o.customer_id, customerId, 'vinculado ao cliente autenticado');
  assert.equal(o.total_cents, 2 * 2999, 'preço do servidor, não do cliente');

  const other = await ceo('POST', '/api/clientes', { code: 'OT003', company_name: 'Outra Ótica' });
  const act2 = await ceo('POST', `/api/clientes/${other.data.id}/portal`, {});
  site2 = client(S.portSite);
  const sp2 = pw();
  await site2('POST', '/api/ativar', { codigo: 'OT003', ativacao: act2.data.activation_code, nova: sp2 });
  await site2('POST', '/api/login', { codigo: 'OT003', senha: sp2 });
  assert.equal((await site2('GET', `/api/pedidos/${siteOrderId}`)).status, 404, 'não vê pedido de outro cliente');
  assert.equal((await site2('GET', '/api/pedidos')).data.length, 0);
});

test('pedido do site no sistema interno: estados, baixa e conclusão', async () => {
  const mi1 = pid('MI1');
  assert.equal((await caixa('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'em_analise' })).status, 403);
  assert.equal((await vend('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'em_analise' })).status, 200);
  assert.equal((await vend('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'confirmado' })).status, 409, 'aviso de estoque');
  assert.equal((await vend('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'confirmado', accept_shortage: true })).status, 200);
  assert.equal(qty(mi1, 'base=6.00|add=+1.50|side=OD'), -1);
  assert.equal((await est('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'separado' })).status, 200);
  assert.equal((await caixa('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'concluido' })).status, 409, 'precisa estar quitado');
  assert.equal((await caixa('POST', `/api/pedidos/${siteOrderId}/pagamentos`, { payments: [{ method: 'conta', amount_cents: 5998 }] })).status, 200);
  assert.equal((await caixa('POST', `/api/pedidos/${siteOrderId}/status`, { to: 'concluido' })).status, 200);
  const view = (await site('GET', `/api/pedidos/${siteOrderId}`)).data;
  assert.equal(view.status, 'concluido');
  assert.ok(!JSON.stringify(view).includes('payments'), 'cliente não vê pagamentos internos');
});

test('cancelamento auditável com estorno de pagamentos e estoque', async () => {
  const b52 = pid('B52');
  const before = qty(b52, 'base=4.00');
  const bal0 = (await ceo('GET', `/api/clientes/${customerId}`)).data.account.balance_cents;
  const onAcc = (await ceo('GET', `/api/pedidos/${orderId}`)).data.balance.on_account_cents;
  assert.equal((await vend('POST', `/api/pedidos/${orderId}/cancelar`, { motivo: 'teste' })).status, 403);
  assert.equal((await ceo('POST', `/api/pedidos/${orderId}/cancelar`, { motivo: 'Cliente desistiu' })).status, 200);
  const o = (await ceo('GET', `/api/pedidos/${orderId}`)).data;
  assert.equal(o.status, 'cancelado');
  assert.equal(o.balance.settled_cents, 0, 'pagamentos estornados');
  assert.equal(o.payments.filter((p) => p.amount_cents < 0).length, 4, 'estornos são novas linhas');
  assert.equal(qty(b52, 'base=4.00'), before + 4, 'estoque devolvido');
  const bal1 = (await ceo('GET', `/api/clientes/${customerId}`)).data.account.balance_cents;
  assert.equal(bal1, bal0 - onAcc, 'conta do cliente ajustada');
  const fin = (await ceo('GET', '/api/financeiro/resumo')).data;
  assert.equal(fin.recebimentos.total_cents, 1000, 'recebido líquido = só o pagamento de conta (pedido estornado)');
  assert.ok(fin.contas_a_receber.total_cents >= 0);
});

test('análise, semanal e pendências', async () => {
  const a = (await ceo('GET', '/api/analise/clientes')).data;
  const c = a.customers.find((x) => x.code === 'OT001');
  assert.ok(c.last_purchase_at);
  assert.equal(c.classification.nivel, null);
  assert.ok(a.definitions.frequencia);
  const w = (await ceo('GET', '/api/financeiro/semanal')).data;
  assert.ok(w.de && w.ate);
  const pend = (await ceo('GET', '/api/pendencias')).data;
  assert.ok(!pend.some((p) => p.item.includes('por peça ou por par')), 'base de preço já confirmada');
  assert.ok(pend.some((p) => p.item.includes('Passo da grade')));
  assert.ok(pend.some((p) => p.item.includes('Item /0060')));
  const csv = await ceo('GET', '/api/export/vendas');
  assert.equal(csv.status, 200);
  assert.ok(String(csv.data).includes('Pedido;Origem'));
  assert.equal((await vend('GET', '/api/export/financeiro')).status, 403);
});

test('segurança: senha nunca em texto aberto, CSRF e bloqueio por tentativas', async () => {
  const dump = JSON.stringify(db.prepare('SELECT * FROM users').all()) + JSON.stringify(db.prepare('SELECT * FROM audit_log').all());
  assert.ok(!dump.includes(CEO_PW));
  const res = await fetch(`http://127.0.0.1:${S.portLoja}/api/logout`, { method: 'POST' });
  assert.equal(res.status, 403, 'sem cabeçalho anti-CSRF');
  const x = client(S.portLoja);
  for (let i = 0; i < 5; i++) await x('POST', '/api/login', { username: 'vendedor1', password: 'errada' + i });
  assert.equal((await x('POST', '/api/login', { username: 'vendedor1', password: 'qualquer' })).status, 423);
});

test('códigos das lentes acabadas confirmados (revisão do catálogo)', async () => {
  const vi = await vend('GET', '/api/produtos/codigo/VI');
  assert.equal(vi.data.name, 'VS Acabada AR 1.56');
  assert.equal(vi.data.code_status, 'confirmado');
  for (const [code, name] of [['VA', 'VS Acabada AR 1.67'], ['LB', 'VS Acabada OptiBlue Foto AR Azul 1.56'], ['MA', 'Multifocal CR (acabada)'], ['FA', 'Multifocal Foto (acabada)']]) {
    assert.equal((await vend('GET', `/api/produtos/codigo/${code}`)).data.name, name);
  }
  for (const [code, name] of [['MR', 'Multifocal AR (acabada)'], ['FR', 'Multifocal Foto AR (acabada)'], ['MB', 'Multifocal OptiBlue AR (acabada)'], ['MFB', 'Multifocal OptiBlue Foto AR (acabada)'],
    ['B75', 'Bloco V.S Foto AR 1.74'], ['B73', 'Bloco V.S Incolor sem AR 1.74'], ['MI4', 'Multifocal New Foto Bloco 1.56'], ['/0042', 'Ativador para Fotossensível']]) {
    const r = (await vend('GET', `/api/produtos/codigo/${encodeURIComponent(code)}`)).data;
    assert.equal(r.name, name);
    assert.equal(r.code_status, 'confirmado');
  }
  assert.equal((await vend('GET', '/api/produtos/codigo/FB')).status, 404, 'FB substituído por FR');
  const pend = (await ceo('GET', '/api/pendencias')).data;
  assert.ok(!pend.some((p) => p.item.includes('VS Acabada AR 1.56')));
  assert.ok(!pend.some((p) => p.grupo === 'Códigos'), 'nenhum código pendente');
});

test('estoque em lote: modelo, prévia, validação e aplicação', async () => {
  const b52 = pid('B52');
  const model = await est('GET', `/api/export/estoque-modelo?produto=${b52}`);
  assert.equal(model.status, 200);
  const lines = String(model.data).replace(/^﻿/, '').trim().split('\n');
  assert.equal(lines.length, 1 + 5, 'cabeçalho + 5 bases');
  const header = lines[0].split(';');
  const iVar = header.indexOf('variacao'), iQty = header.indexOf('saldo'), iMin = header.indexOf('minimo'), iRec = header.indexOf('recomendado');
  const edited = [lines[0], ...lines.slice(1).map((l) => {
    const c = l.split(';');
    if (c[iVar] === 'base=2.00') { c[iQty] = '7'; c[iMin] = '3'; c[iRec] = '9'; }
    return c.join(';');
  })].join('\n');
  const bad = await est('POST', '/api/estoque/lote', { csv: edited + `\n${b52};B52;x;base=3.00;;;5`, aplicar: true });
  assert.equal(bad.data.aplicado, false, 'não aplica com erro');
  assert.equal(bad.data.total_erros, 1);
  assert.equal(qty(b52, 'base=2.00'), 0);
  const prev = await est('POST', '/api/estoque/lote', { csv: edited, aplicar: false });
  assert.equal(prev.data.alteracoes_saldo, 1);
  assert.equal(prev.data.aplicado, false);
  const ok = await est('POST', '/api/estoque/lote', { csv: edited, aplicar: true, documento: 'Inventário teste' });
  assert.equal(ok.data.aplicado, true);
  assert.equal(qty(b52, 'base=2.00'), 7);
  const it = db.prepare("SELECT min_qty, recommended_qty FROM stock_items WHERE product_id = ? AND variant_key = 'base=2.00'").get(b52);
  assert.deepEqual([it.min_qty, it.recommended_qty], [3, 9]);
  const mv = db.prepare("SELECT type, document FROM stock_movements WHERE product_id = ? AND variant_key = 'base=2.00' ORDER BY id DESC").get(b52);
  assert.deepEqual([mv.type, mv.document], ['ajuste', 'Inventário teste']);
  assert.equal((await vend('POST', '/api/estoque/lote', { csv: edited })).status, 403, 'vendedor não importa');
});

test('vitrine pública do site: sem login e sem preço, custo ou estoque', async () => {
  const res = await fetch(`http://127.0.0.1:${S.portSite}/api/vitrine`);
  assert.equal(res.status, 200);
  const d = await res.json();
  const txt = JSON.stringify(d);
  for (const k of ['price', 'cost', 'stock', 'qty', 'default_min', 'policy']) assert.ok(!txt.includes(k), `não expõe ${k}`);
  assert.ok(d.resumo.produtos > 30 && d.linhas.length === 7);
  assert.equal((await fetch(`http://127.0.0.1:${S.portSite}/api/catalogo`)).status, 401, 'catálogo com preço exige login');
});

test('revisão: origem do pedido de balcão não pode ser forjada', async () => {
  const r = await vend('POST', '/api/pedidos', { origin: 'site', customer_id: customerId, items: [{ product_id: pid('B52'), unit: 'peca', quantity: 1, base: 6 }] });
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT origin, status FROM orders WHERE id = ?').get(r.data.id).origin, 'balcao');
});

test('revisão: cookie ou caminho malformado não derruba a API', async () => {
  const a = await fetch(`http://127.0.0.1:${S.portSite}/api/vitrine`, { headers: { Cookie: 'x=%E0%A4%A' } });
  assert.equal(a.status, 200);
  const b = await fetch(`http://127.0.0.1:${S.portLoja}/api/pedidos/%E0`, { headers: { Cookie: 'x=%E0%A4%A' } });
  assert.ok(b.status < 500, `status ${b.status}`);
});

test('revisão: autorizador do fechamento bloqueia após tentativas erradas', async () => {
  const g = await ceo('POST', '/api/usuarios', { username: 'gerente.aut', name: 'Gerente Aut', role: 'gerente' });
  const gp = pw() + 'Abc123';
  await client(S.portLoja)('POST', '/api/redefinir', { username: 'gerente.aut', codigo: g.data.activation_code, nova: gp });
  await caixa('POST', `/api/clientes/${customerId}/conta/pagamentos`, { method: 'pix', amount_cents: 100 }).catch(() => {});
  const prev = (await caixa('GET', '/api/caixa/fechamento/previa')).data;
  const counted = Object.fromEntries(['pix', 'debito', 'credito', 'dinheiro'].map((m) => [m, Math.max(0, prev.expected[m])]));
  let last;
  for (let i = 0; i < 5; i++) last = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'teste', authorizer: { username: 'gerente.aut', password: 'errada' + i } });
  assert.equal(last.status, 403, JSON.stringify(last.data));
  // Barrado pelo bloqueio da conta ou, antes disso, pelo limite de tentativas do IP.
  const locked = db.prepare("SELECT locked_until FROM users WHERE username = 'gerente.aut'").get().locked_until;
  assert.ok(locked || /Muitas tentativas/.test(last.data.error), 'tentativas erradas são contidas');
  const r = await caixa('POST', '/api/caixa/fechamentos', { period_end: prev.period_end, counted, notes: 'teste', authorizer: { username: 'gerente.aut', password: gp } });
  assert.equal(r.status, 403, 'senha certa não passa enquanto bloqueado');
});

test('revisão: lote recusa linhas repetidas, números ambíguos e nível conflitante', async () => {
  const b52 = pid('B52');
  db.prepare("UPDATE stock_items SET min_qty = 2, recommended_qty = 5 WHERE product_id = ? AND variant_key = 'base=2.00'").run(b52);
  const head = 'produto_id;variacao;saldo;minimo;recomendado';
  const dup = await est('POST', '/api/estoque/lote', { csv: `${head}\n${b52};base=4.00;3;;\n${b52};base=4.00;4;;` });
  assert.equal(dup.data.total_erros, 1);
  const amb = await est('POST', '/api/estoque/lote', { csv: `${head}\n${b52};base=4.00;1.000;;` });
  assert.equal(amb.data.total_erros, 1);
  const lvl = await est('POST', '/api/estoque/lote', { csv: `${head}\n${b52};base=2.00;;10;` });
  assert.equal(lvl.data.total_erros, 1, 'mínimo 10 > recomendado salvo 5 é erro já na prévia');
});

test('revisão: crédito do cliente após cancelamento pode ser devolvido', async () => {
  const c = await ceo('POST', '/api/clientes', { code: 'OT009', company_name: 'Ótica Crédito', credit_allowed: true });
  const o = await vend('POST', '/api/pedidos', { customer_id: c.data.id, items: [{ product_id: pid('B52'), unit: 'peca', quantity: 1, base: 6 }], encaminhar: true, conferido: true, accept_shortage: true });
  const total = db.prepare('SELECT total_cents FROM orders WHERE id = ?').get(o.data.id).total_cents;
  await caixa('POST', `/api/pedidos/${o.data.id}/pagamentos`, { payments: [{ method: 'conta', amount_cents: total }] });
  await caixa('POST', `/api/clientes/${c.data.id}/conta/pagamentos`, { method: 'pix', amount_cents: total });
  await ceo('POST', `/api/pedidos/${o.data.id}/cancelar`, { motivo: 'teste crédito' });
  let cli = (await ceo('GET', `/api/clientes/${c.data.id}`)).data;
  assert.equal(cli.account.balance_cents, -total, 'crédito a favor');
  const fin = (await ceo('GET', '/api/financeiro/resumo')).data;
  assert.ok(fin.creditos_clientes.clientes.some((x) => x.id === c.data.id), 'crédito aparece no financeiro');
  assert.equal((await caixa('POST', `/api/clientes/${c.data.id}/conta/devolucoes`, { method: 'pix', amount_cents: total, note: 'x' })).status, 403, 'caixa não devolve');
  const r = await ceo('POST', `/api/clientes/${c.data.id}/conta/devolucoes`, { method: 'pix', amount_cents: total, note: 'Devolução ao cliente' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  cli = (await ceo('GET', `/api/clientes/${c.data.id}`)).data;
  assert.equal(cli.account.balance_cents, 0);
  assert.equal(cli.ledger.at(-1).type, 'devolucao_credito');
});

test('revisão: não muda a grade de produto com saldo', async () => {
  const p = (await ceo('GET', `/api/produtos/${pid('B52')}`)).data;
  const r = await ceo('PUT', `/api/produtos/${p.id}`, { ...p, dims: ['base', 'side'] });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Zere o estoque/);
});
