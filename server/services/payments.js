import { nowIso } from '../db.js';
import { bad, conflict, notFound } from '../http.js';

export const METHODS = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Cartão de débito',
  credito: 'Cartão de crédito',
  conta: 'Anotado na conta do cliente',
};
export const CASH_METHODS = ['dinheiro', 'pix', 'debito', 'credito'];

export function addEvent(db, orderId, actor, action, fromStatus, toStatus, details) {
  db.prepare(`INSERT INTO order_events(order_id, at, actor_type, actor_id, actor_name, action, from_status, to_status, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(orderId, nowIso(), actor?.type || 'sistema', actor?.id ?? null, actor?.name ?? null,
    action, fromStatus ?? null, toStatus ?? null, details ? JSON.stringify(details) : null);
}

// Situação financeira do pedido. "recebido" = entrou no caixa; "anotado" = foi para a conta do cliente.
export function orderBalance(db, order) {
  const rows = db.prepare("SELECT method, SUM(amount_cents) AS s FROM payments WHERE kind = 'pedido' AND order_id = ? GROUP BY method").all(order.id);
  const by = Object.fromEntries(rows.map((r) => [r.method, r.s]));
  const received = CASH_METHODS.reduce((a, m) => a + (by[m] || 0), 0);
  const onAccount = by.conta || 0;
  const settled = received + onAccount;
  return {
    total_cents: order.total_cents, received_cents: received, on_account_cents: onAccount,
    settled_cents: settled, due_cents: order.total_cents - settled, by_method: by,
  };
}

function setStatus(db, order, to, actor, action, details) {
  const now = nowIso();
  const extra = to === 'concluido' ? ', concluded_at = ?, concluded_by = ?' : '';
  const args = to === 'concluido' ? [now, actor?.id ?? null] : [];
  db.prepare(`UPDATE orders SET status = ?, updated_at = ?, updated_by = ?${extra} WHERE id = ?`).run(to, now, actor?.id ?? null, ...args, order.id);
  addEvent(db, order.id, actor, action, order.status, to, details);
}

export function recordOrderPayments(db, actor, orderId, list) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) throw notFound('Pedido não encontrado.');
  if (!['aguardando_caixa', 'confirmado', 'separado'].includes(order.status)) {
    throw conflict('Este pedido não está disponível para pagamento no caixa.');
  }
  if (!Array.isArray(list) || list.length === 0) throw bad('Informe ao menos um pagamento.');
  const bal = orderBalance(db, order);
  let sum = 0;
  const clean = list.map((p, i) => {
    const method = p.method;
    if (!METHODS[method]) throw bad(`Pagamento ${i + 1}: meio de pagamento inválido.`);
    const amount = Number(p.amount_cents);
    if (!Number.isInteger(amount) || amount <= 0) throw bad(`Pagamento ${i + 1}: valor inválido.`);
    let tendered = null;
    if (method === 'dinheiro' && p.tendered_cents !== undefined && p.tendered_cents !== null && p.tendered_cents !== '') {
      tendered = Number(p.tendered_cents);
      if (!Number.isInteger(tendered) || tendered < amount) throw bad(`Pagamento ${i + 1}: valor entregue menor que o valor pago.`);
    }
    sum += amount;
    return { method, amount, tendered, note: p.note ? String(p.note).slice(0, 300) : null };
  });
  if (sum > bal.due_cents) throw bad(`A soma dos pagamentos (${sum / 100}) é maior que o valor em aberto (${bal.due_cents / 100}).`);
  if (clean.some((p) => p.method === 'conta')) {
    if (!order.customer_id) throw bad('Para anotar na conta, o pedido precisa estar vinculado a um cliente.');
    const c = db.prepare('SELECT active, credit_allowed FROM customers WHERE id = ?').get(order.customer_id);
    if (!c || !c.active) throw bad('Cliente inativo.');
    if (!c.credit_allowed) throw bad('Este cliente não tem conta liberada para compras anotadas.');
  }
  const at = nowIso();
  const ins = db.prepare(`INSERT INTO payments(kind, order_id, customer_id, method, amount_cents, tendered_cents, received_at, user_id, note)
    VALUES ('pedido', ?, ?, ?, ?, ?, ?, ?, ?)`);
  const ids = clean.map((p) => Number(ins.run(order.id, order.customer_id, p.method, p.amount, p.tendered, at, actor.id, p.note).lastInsertRowid));
  addEvent(db, order.id, actor, 'pagamento', order.status, order.status,
    { pagamentos: clean.map((p) => ({ meio: p.method, valor_centavos: p.amount })) });
  const after = orderBalance(db, order);
  if (after.due_cents === 0 && order.origin === 'balcao' && order.status === 'aguardando_caixa') {
    setStatus(db, order, 'concluido', actor, 'quitado');
  }
  return { ids, balance: after };
}

export function reversePayment(db, actor, paymentId, reason, { fromCancel } = {}) {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!p) throw notFound('Pagamento não encontrado.');
  if (p.reverses_payment_id) throw bad('Este lançamento já é um estorno.');
  if (p.reversed_by_payment_id) throw conflict('Este pagamento já foi estornado.');
  if (!String(reason || '').trim()) throw bad('Informe o motivo do estorno.');
  const at = nowIso();
  const r = db.prepare(`INSERT INTO payments(kind, order_id, customer_id, method, amount_cents, received_at, user_id, note, reverses_payment_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.kind, p.order_id, p.customer_id, p.method, -p.amount_cents, at, actor.id,
    `Estorno: ${String(reason).slice(0, 300)}`, p.id);
  const revId = Number(r.lastInsertRowid);
  db.prepare('UPDATE payments SET reversed_by_payment_id = ? WHERE id = ?').run(revId, p.id);
  if (p.order_id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(p.order_id);
    addEvent(db, order.id, actor, 'estorno_pagamento', order.status, order.status, { pagamento: p.id, meio: p.method, valor_centavos: p.amount_cents, motivo: reason });
    if (!fromCancel && order.status === 'concluido') {
      const back = order.origin === 'balcao' ? 'aguardando_caixa' : 'separado';
      setStatus(db, order, back, actor, 'reaberto_por_estorno');
    }
  }
  return revId;
}

export function accountBalance(db, customerId) {
  const r = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN kind = 'pedido' AND method = 'conta' THEN amount_cents END), 0) AS debitos,
      COALESCE(SUM(CASE WHEN kind = 'conta' THEN amount_cents END), 0) AS creditos
    FROM payments WHERE customer_id = ?`).get(customerId);
  return { charged_cents: r.debitos, paid_cents: r.creditos, balance_cents: r.debitos - r.creditos };
}

export function accountLedger(db, customerId) {
  const rows = db.prepare(`SELECT pay.*, o.number AS order_number, u.name AS user_name FROM payments pay
    LEFT JOIN orders o ON o.id = pay.order_id LEFT JOIN users u ON u.id = pay.user_id
    WHERE pay.customer_id = ? AND ((pay.kind = 'pedido' AND pay.method = 'conta') OR pay.kind = 'conta')
    ORDER BY pay.received_at, pay.id`).all(customerId);
  let bal = 0;
  return rows.map((r) => {
    const signed = r.kind === 'conta' ? -r.amount_cents : r.amount_cents;
    bal += signed;
    let type;
    if (r.kind === 'pedido') type = r.reverses_payment_id ? 'estorno_compra_anotada' : 'compra_anotada';
    else if (r.reverses_payment_id) type = 'estorno_pagamento';
    else type = r.amount_cents < 0 ? 'devolucao_credito' : 'pagamento';
    return {
      id: r.id, at: r.received_at, type, order_id: r.order_id, order_number: r.order_number,
      method: r.kind === 'conta' ? r.method : null, amount_cents: signed, balance_cents: bal,
      user_name: r.user_name, note: r.note, reversed: !!r.reversed_by_payment_id,
    };
  });
}

// Devolve ao cliente um crédito a favor (saldo negativo). É uma saída de caixa pelo meio escolhido.
export function recordAccountRefund(db, actor, customerId, { method, amount_cents, note }) {
  const c = db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId);
  if (!c) throw notFound('Cliente não encontrado.');
  if (!CASH_METHODS.includes(method)) throw bad('Meio de devolução inválido.');
  const amount = Number(amount_cents);
  if (!Number.isInteger(amount) || amount <= 0) throw bad('Valor inválido.');
  const credit = -accountBalance(db, customerId).balance_cents;
  if (credit <= 0) throw bad('O cliente não tem crédito a devolver.');
  if (amount > credit) throw bad('O valor é maior que o crédito do cliente.');
  if (!String(note || '').trim()) throw bad('Informe o motivo da devolução.');
  const r = db.prepare(`INSERT INTO payments(kind, customer_id, method, amount_cents, received_at, user_id, note)
    VALUES ('conta', ?, ?, ?, ?, ?, ?)`).run(customerId, method, -amount, nowIso(), actor.id, `Devolução de crédito: ${String(note).slice(0, 280)}`);
  return Number(r.lastInsertRowid);
}

export function recordAccountPayment(db, actor, customerId, { method, amount_cents, tendered_cents, note }) {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!c) throw notFound('Cliente não encontrado.');
  if (!CASH_METHODS.includes(method)) throw bad('Meio de pagamento inválido para quitação de conta.');
  const amount = Number(amount_cents);
  if (!Number.isInteger(amount) || amount <= 0) throw bad('Valor inválido.');
  const bal = accountBalance(db, customerId).balance_cents;
  if (amount > bal) throw bad('O valor é maior que o saldo em aberto da conta.');
  let tendered = null;
  if (method === 'dinheiro' && tendered_cents) {
    tendered = Number(tendered_cents);
    if (!Number.isInteger(tendered) || tendered < amount) throw bad('Valor entregue menor que o valor pago.');
  }
  const r = db.prepare(`INSERT INTO payments(kind, customer_id, method, amount_cents, tendered_cents, received_at, user_id, note)
    VALUES ('conta', ?, ?, ?, ?, ?, ?, ?)`).run(customerId, method, amount, tendered, nowIso(), actor.id, note ? String(note).slice(0, 300) : null);
  return Number(r.lastInsertRowid);
}

export { setStatus };
