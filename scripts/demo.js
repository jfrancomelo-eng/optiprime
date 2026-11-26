// Cria o ambiente de DEMONSTRAÇÃO em um banco separado (data/optiprime-demo.sqlite).
// Nada aqui toca o banco real. Clientes e pedidos são fictícios e marcados como [DEMO].
// As senhas de demonstração são aleatórias e gravadas apenas em data/demo-credenciais.txt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb, dbPath, DATA_DIR, nowIso, tx } from '../server/db.js';
import { seedCatalog, applyCatalogRevisions } from '../server/catalog-seed.js';
import { hashPassword } from '../server/auth.js';
import { effectivePerms } from '../server/permissions.js';
import { createOrder, submitToCashier, siteTransition } from '../server/services/orders.js';
import { recordOrderPayments, recordAccountPayment } from '../server/services/payments.js';
import { manualMove } from '../server/services/stock.js';

const file = dbPath({ demo: true });
if (fs.existsSync(file) && !process.argv.includes('--recriar')) {
  console.log(`O banco de demonstração já existe (${file}). Use  npm run demo -- --recriar  para refazê-lo.`);
  process.exit(0);
}
for (const f of [file, file + '-wal', file + '-shm']) if (fs.existsSync(f)) fs.rmSync(f);
const db = openDb(file);
seedCatalog(db);
applyCatalogRevisions(db);

const pw = () => crypto.randomBytes(9).toString('base64url') + '7a';
const creds = [];
const users = {};
for (const [username, name, role] of [
  ['demo.ceo', 'CEO Demonstração', 'ceo'], ['demo.gerente', 'Gerente Demonstração', 'gerente'],
  ['demo.vendedor', 'Vendedor Demonstração', 'vendedor'], ['demo.caixa', 'Caixa Demonstração', 'caixa'], ['demo.estoque', 'Estoque Demonstração', 'estoque'],
]) {
  const p = pw() + (role === 'ceo' || role === 'gerente' ? 'Xy9' : '');
  const r = db.prepare('INSERT INTO users(username, name, role, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, 0, ?)').run(username, name, role, hashPassword(p), nowIso());
  const u = { id: Number(r.lastInsertRowid), username, name, role };
  users[role] = { type: 'staff', id: u.id, name, perms: effectivePerms(db, u) };
  creds.push(`${role.padEnd(9)} usuário: ${username.padEnd(14)} senha: ${p}`);
}

const pid = (code) => db.prepare('SELECT id FROM products WHERE code = ?').get(code).id;
const custs = [];
for (const [code, name, contact, credit] of [
  ['DEMO01', '[DEMO] Ótica Exemplo Centro', 'Responsável Exemplo A', 1],
  ['DEMO02', '[DEMO] Ótica Exemplo Cohama', 'Responsável Exemplo B', 1],
  ['DEMO03', '[DEMO] Ótica Exemplo Renascença', 'Responsável Exemplo C', 0],
]) {
  const r = db.prepare(`INSERT INTO customers(code, company_name, contact_name, notes, active, credit_allowed, portal_enabled, created_at)
    VALUES (?, ?, ?, 'Cliente fictício de demonstração', 1, ?, 1, ?)`).run(code, name, contact, credit, nowIso());
  custs.push(Number(r.lastInsertRowid));
}
const portalPw = pw();
db.prepare('UPDATE customers SET portal_password_hash = ?').run(hashPassword(portalPw));
creds.push(`site      clientes DEMO01, DEMO02, DEMO03 — senha: ${portalPw}`);

tx(db, () => {
  const st = users.estoque;
  for (const [code, variants] of [
    ['B52', [{ base: 0.5 }, { base: 2 }, { base: 4 }, { base: 6 }, { base: 8 }]],
    ['B53', [{ base: 2 }, { base: 4 }, { base: 6 }]],
    ['MI1', [{ base: 4, add: 1.5, side: 'OD' }, { base: 4, add: 1.5, side: 'OE' }, { base: 4, add: 2, side: 'OD' }, { base: 4, add: 2, side: 'OE' }]],
    ['/0036', [{}]],
  ]) {
    for (const v of variants) manualMove(db, { productId: pid(code), variant: v, quantity: 12, type: 'inicial', document: 'DEMO', userId: st.id });
  }
  db.prepare("UPDATE products SET default_min = 4, default_recommended = 10 WHERE code IN ('B52','B53','MI1')").run();
});

const vend = users.vendedor;
const cx = users.caixa;
const vs = db.prepare("SELECT id FROM products WHERE name = 'VS Acabada AR 1.56'").get().id;
const sale = (customer, items, pays, daysAgo) => tx(db, () => {
  const id = createOrder(db, vend, { origin: 'balcao', customer_id: customer, items, notes: 'Pedido de demonstração' });
  submitToCashier(db, vend, id, { conferido: true, accept_shortage: true });
  if (pays) recordOrderPayments(db, cx, id, pays);
  // Data original simulada para alimentar a análise de clientes (apenas na demonstração).
  if (daysAgo) db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(new Date(Date.now() - daysAgo * 86400e3).toISOString(), id);
  return id;
});
sale(custs[0], [{ product_id: pid('B52'), unit: 'par', quantity: 2, base: 4 }], [{ method: 'pix', amount_cents: 9996 }], 75);
sale(custs[0], [{ product_id: vs, unit: 'peca', quantity: 2, esf: -1.25, cil: -0.5 }, { product_id: vs, unit: 'peca', quantity: 1, esf: -7, cil: -4.5 }], [{ method: 'conta', amount_cents: 2 * 999 + 4999 }], 20);
sale(custs[1], [{ product_id: pid('MI1'), unit: 'peca', quantity: 1, base: 4, add: 2, side: 'OD', pair_group: 'demo1' }, { product_id: pid('MI1'), unit: 'peca', quantity: 1, base: 4, add: 2, side: 'OE', pair_group: 'demo1' }],
  [{ method: 'debito', amount_cents: 3000 }, { method: 'dinheiro', amount_cents: 2998, tendered_cents: 5000 }], 3);
sale(null, [{ product_id: pid('/0036'), unit: 'unidade', quantity: 1 }], null, 0);
tx(db, () => recordAccountPayment(db, cx, custs[0], { method: 'credito', amount_cents: 2000, note: 'Pagamento parcial (demo)' }));
tx(db, () => {
  const id = createOrder(db, { type: 'customer', id: custs[1], name: 'DEMO02', perms: [] }, {
    origin: 'site', customer_id: custs[1], customer_notes: 'Pedido de demonstração pelo site',
    items: [{ product_id: pid('B53'), unit: 'par', quantity: 1, base: 4 }],
  });
  siteTransition(db, users.vendedor, id, 'em_analise');
});

fs.mkdirSync(DATA_DIR, { recursive: true });
const credFile = path.join(DATA_DIR, 'demo-credenciais.txt');
fs.writeFileSync(credFile, `CREDENCIAIS DE DEMONSTRAÇÃO (fictícias, só para o banco de demonstração)\nGeradas em ${new Date().toLocaleString('pt-BR')}\n\n${creds.join('\n')}\n`, { mode: 0o600 });
console.log(`\nDemonstração criada em ${file}`);
console.log(`Credenciais fictícias gravadas em ${credFile} (não são exibidas aqui).`);
console.log('Inicie com:  npm run start:demo\n');
