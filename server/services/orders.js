import crypto from 'node:crypto';
import { nowIso, nextCounter } from '../db.js';
import { bad, conflict, forbidden, notFound } from '../http.js';
import { getSettings } from '../settings.js';
import {
  validateVariant, normalizeVariant, variantKey, describeVariant, unitPrice, UNITS, productDims,
} from '../../public/shared/grade.js';
import { getProduct } from './catalog.js';
import { move, stockPolicy, checkAvailability } from './stock.js';
import { addEvent, orderBalance, reversePayment, setStatus, METHODS } from './payments.js';

export const STATUS = {
  rascunho: 'Rascunho',
  recebido: 'Recebido',
  em_analise: 'Em análise',
  aguardando_caixa: 'Aguardando caixa',
  confirmado: 'Confirmado',
  separado: 'Separado',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

// Transições do site de pedidos e a permissão exigida para cada uma.
const SITE_FLOW = {
  recebido: { em_analise: 'pedidos.site.atender' },
  em_analise: { confirmado: 'pedidos.site.atender' },
  confirmado: { separado: 'pedidos.site.separar' },
  separado: { concluido: 'pedidos.concluir' },
};

// Valida e precifica os itens. Os preços vêm sempre das faixas cadastradas no servidor.
export function buildItems(db, rawItems, actor, { site = false } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw bad('Inclua ao menos um item.');
  if (rawItems.length > 200) throw bad('Pedido com itens demais.');
  const st = getSettings(db);
  const canOverride = actor.type === 'staff' && actor.perms.includes('vendas.alterar_preco');
  const cache = new Map();
  return rawItems.map((raw, i) => {
    const n = i + 1;
    const pid = Number(raw.product_id);
    if (!cache.has(pid)) cache.set(pid, getProduct(db, pid));
    const product = cache.get(pid);
    if (product.status !== 'ativo') throw bad(`Item ${n}: o produto "${product.name}" não está ativo para venda.`);
    const dims = productDims(product);
    let unit = raw.unit;
    if (product.unit_kind === 'unidade') unit = 'unidade';
    else if (unit !== 'peca' && unit !== 'par') throw bad(`Item ${n}: escolha peça ou par.`);
    if (unit === 'par' && dims.includes('side')) {
      throw bad(`Item ${n}: para multifocais, lance o par como OD + OE (um item por lado).`);
    }
    const qty = Number(raw.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw bad(`Item ${n}: quantidade inválida.`);
    const v = normalizeVariant(product, raw);
    let tier;
    if (dims.length) {
      const vr = validateVariant(product, product.tiers, v, st.grade_passo);
      if (!vr.ok) throw bad(`Item ${n} (${product.name}): ${vr.error}`);
      tier = vr.tier;
    } else {
      tier = product.tiers.find((t) => t.active);
    }
    const tablePrice = unitPrice(tier, unit);
    let price = tablePrice;
    let overridden = 0;
    const asked = raw.unit_price_cents;
    if (!site && asked !== undefined && asked !== null && asked !== '' && Number(asked) !== tablePrice) {
      if (!canOverride) throw forbidden(`Item ${n}: você não tem permissão para alterar o preço da tabela.`);
      price = Number(asked);
      if (!Number.isInteger(price) || price < 0) throw bad(`Item ${n}: preço inválido.`);
      overridden = 1;
    }
    if (price === null || price === undefined) {
      throw bad(`Item ${n} (${product.name}): preço não cadastrado para esta faixa. Peça ao administrador para cadastrar o preço.`);
    }
    const stockUnits = unit === 'unidade' ? qty : qty * UNITS[unit].lenses;
    return {
      line_no: n, product_id: product.id, product_code: product.code, product_name: product.name,
      tier_id: tier?.id ?? null, tier_label: tier?.label ?? null, is_extended: tier?.is_extended ? 1 : 0,
      variant_key: variantKey(product, v), variant_desc: describeVariant(product, v),
      esf: v.esf ?? null, cil: v.cil ?? null, add: v.add ?? null, base: v.base ?? null, side: v.side ?? null,
      unit, quantity: qty, stock_units: stockUnits, table_price_cents: tablePrice,
      unit_price_cents: price, price_overridden: overridden, line_total_cents: price * qty,
      pair_group: raw.pair_group ? String(raw.pair_group).slice(0, 40) : null,
      note: raw.note ? String(raw.note).slice(0, 200) : null,
    };
  });
}

function writeItems(db, orderId, items) {
  db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  const ins = db.prepare(`INSERT INTO order_items(order_id, line_no, product_id, product_code, product_name, tier_id, tier_label,
    is_extended, variant_key, variant_desc, esf, cil, "add", base, side, unit, quantity, stock_units, table_price_cents,
    unit_price_cents, price_overridden, line_total_cents, pair_group, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  let total = 0, lenses = 0;
  for (const it of items) {
    ins.run(orderId, it.line_no, it.product_id, it.product_code, it.product_name, it.tier_id, it.tier_label, it.is_extended,
      it.variant_key, it.variant_desc, it.esf, it.cil, it.add, it.base, it.side, it.unit, it.quantity, it.stock_units,
      it.table_price_cents, it.unit_price_cents, it.price_overridden, it.line_total_cents, it.pair_group, it.note);
    total += it.line_total_cents;
    if (it.unit !== 'unidade') lenses += it.stock_units;
  }
  db.prepare('UPDATE orders SET total_cents = ?, lenses_count = ? WHERE id = ?').run(total, lenses, orderId);
  return { total, lenses };
}

function checkCustomer(db, customerId, { required } = {}) {
  if (customerId === null || customerId === undefined || customerId === '') {
    if (required) throw bad('Selecione o cliente.');
    return null;
  }
  const c = db.prepare('SELECT id, active FROM customers WHERE id = ?').get(Number(customerId));
  if (!c) throw bad('Cliente não encontrado.');
  if (!c.active) throw bad('Cliente inativo.');
  return c.id;
}

export function createOrder(db, actor, { origin, customer_id, notes, customer_notes, items }) {
  const built = buildItems(db, items, actor, { site: origin === 'site' });
  const now = nowIso();
  const n = nextCounter(db, 'pedido');
  const number = `${origin === 'site' ? 'S' : 'B'}-${String(n).padStart(6, '0')}`;
  const status = origin === 'site' ? 'recebido' : 'rascunho';
  const cid = checkCustomer(db, customer_id, { required: origin === 'site' });
  const r = db.prepare(`INSERT INTO orders(number, origin, customer_id, seller_id, status, notes, customer_notes, created_at, created_by_type, created_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(number, origin, cid, actor.type === 'staff' ? actor.id : null, status,
    notes ? String(notes).slice(0, 1000) : null, customer_notes ? String(customer_notes).slice(0, 1000) : null,
    now, actor.type, actor.id, now);
  const id = Number(r.lastInsertRowid);
  const totals = writeItems(db, id, built);
  addEvent(db, id, actor, 'criado', null, status, { itens: built.length, total_centavos: totals.total });
  return id;
}

export function updateDraft(db, actor, orderId, { customer_id, notes, items }) {
  const order = mustGet(db, orderId);
  if (order.status !== 'rascunho') throw conflict('Só é possível editar pedidos em rascunho. Use "Reabrir para correção".');
  if (order.seller_id !== actor.id && !actor.perms.includes('vendas.corrigir')) throw forbidden('Este rascunho é de outro vendedor.');
  const built = buildItems(db, items, actor);
  const cid = checkCustomer(db, customer_id);
  db.prepare('UPDATE orders SET customer_id = ?, notes = ?, updated_at = ?, updated_by = ? WHERE id = ?')
    .run(cid, notes ? String(notes).slice(0, 1000) : null, nowIso(), actor.id, orderId);
  const before = order.total_cents;
  // Guarda a versão anterior dos itens no histórico do pedido.
  const snap = (list) => list.map((it) => `${it.quantity} ${it.unit} ${it.product_code || ''} ${it.product_name} ${it.variant_desc || ''} @ ${it.unit_price_cents}`.replace(/\s+/g, ' ').trim());
  const itemsBefore = snap(getItems(db, orderId));
  const totals = writeItems(db, orderId, built);
  addEvent(db, orderId, actor, 'editado', 'rascunho', 'rascunho', {
    total_antes: before, total_depois: totals.total, itens_antes: itemsBefore, itens_depois: snap(built),
  });
}

export function mustGet(db, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
  if (!o) throw notFound('Pedido não encontrado.');
  return o;
}

export function getItems(db, orderId) {
  return db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY line_no').all(orderId);
}

// Baixa de estoque com exatamente a variação e a quantidade lançadas.
function commitStock(db, order, actor, { acceptShortage }) {
  if (order.stock_committed) return null;
  const items = getItems(db, order.id);
  const shortages = checkAvailability(db, items);
  let warning = null;
  if (shortages.length) {
    const short = new Set(shortages.map((s) => s.product_id));
    const policies = new Set([...short].map((pid) => stockPolicy(db, getProduct(db, pid, { withTiers: false }))));
    const list = shortages.map((s) => ({ item: s.desc, disponivel: s.available, necessario: s.needed }));
    if (policies.has('bloquear')) {
      throw conflict('Estoque insuficiente. A regra atual bloqueia vendas acima do estoque.', { shortages: list, blocked: true });
    }
    if (policies.has('avisar') && !acceptShortage) {
      throw conflict('Estoque insuficiente para alguns itens. Confirme para continuar mesmo assim.', { shortages: list, needs_confirmation: true });
    }
    warning = JSON.stringify(list);
  }
  for (const it of items) {
    const product = getProduct(db, it.product_id, { withTiers: false });
    move(db, {
      product, variant: it, delta: -it.stock_units, type: 'venda',
      reason: `Pedido ${order.number}`, refType: 'pedido', refId: order.id, userId: actor.type === 'staff' ? actor.id : null,
    });
  }
  db.prepare('UPDATE orders SET stock_committed = 1, stock_warning = ? WHERE id = ?').run(warning, order.id);
  return warning;
}

function releaseStock(db, order, actor, reason) {
  if (!order.stock_committed) return;
  for (const it of getItems(db, order.id)) {
    const product = getProduct(db, it.product_id, { withTiers: false });
    move(db, {
      product, variant: it, delta: it.stock_units, type: 'estorno_venda',
      reason: `${reason} — pedido ${order.number}`, refType: 'pedido', refId: order.id, userId: actor.id,
    });
  }
  db.prepare('UPDATE orders SET stock_committed = 0 WHERE id = ?').run(order.id);
}

export function submitToCashier(db, actor, orderId, { conferido, accept_shortage }) {
  const order = mustGet(db, orderId);
  if (order.origin !== 'balcao') throw bad('Somente pedidos de balcão são encaminhados por aqui.');
  if (order.status !== 'rascunho') throw conflict('O pedido já foi encaminhado ou não está em rascunho.');
  if (order.seller_id !== actor.id && !actor.perms.includes('vendas.corrigir')) throw forbidden('Este rascunho é de outro vendedor.');
  if (!conferido) throw bad('Confirme que os itens foram conferidos com o cliente antes de encaminhar.');
  if (getItems(db, orderId).length === 0) throw bad('O pedido não tem itens.');
  const warning = commitStock(db, order, actor, { acceptShortage: !!accept_shortage });
  const now = nowIso();
  db.prepare('UPDATE orders SET status = ?, submitted_at = ?, submitted_by = ?, updated_at = ?, updated_by = ? WHERE id = ?')
    .run('aguardando_caixa', now, actor.id, now, actor.id, orderId);
  addEvent(db, orderId, actor, 'encaminhado_caixa', 'rascunho', 'aguardando_caixa', { conferido_com_cliente: true, aviso_estoque: warning ? JSON.parse(warning) : null });
}

export function reopenForCorrection(db, actor, orderId, reason) {
  const order = mustGet(db, orderId);
  if (order.status !== 'aguardando_caixa') throw conflict('Só é possível reabrir pedidos aguardando caixa.');
  const bal = orderBalance(db, order);
  if (bal.settled_cents !== 0) throw conflict('O pedido já tem pagamentos. Estorne os pagamentos antes de corrigir.');
  if (!String(reason || '').trim()) throw bad('Informe o motivo da correção.');
  releaseStock(db, order, actor, 'Reaberto para correção');
  db.prepare('UPDATE orders SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?').run('rascunho', nowIso(), actor.id, orderId);
  addEvent(db, orderId, actor, 'reaberto_correcao', 'aguardando_caixa', 'rascunho', { motivo: reason });
}

export function cancelOrder(db, actor, orderId, reason) {
  const order = mustGet(db, orderId);
  if (order.status === 'cancelado') throw conflict('O pedido já está cancelado.');
  if (!String(reason || '').trim()) throw bad('Informe o motivo do cancelamento.');
  const bal = orderBalance(db, order);
  const hasMoney = bal.settled_cents !== 0 || order.status === 'concluido';
  if (actor.type === 'customer') {
    if (order.customer_id !== actor.id || order.status !== 'recebido') throw forbidden('Este pedido não pode mais ser cancelado pelo site. Fale com a OptiPrime.');
  } else if (hasMoney) {
    if (!actor.perms.includes('vendas.cancelar_pago')) throw forbidden('Pedido com pagamento: o cancelamento exige gerente ou CEO.');
  } else {
    const perm = order.origin === 'site' ? 'pedidos.site.atender' : 'vendas.cancelar';
    const own = order.origin === 'balcao' && order.status === 'rascunho' && order.seller_id === actor.id && actor.perms.includes('vendas.lancar');
    if (!actor.perms.includes(perm) && !actor.perms.includes('vendas.cancelar') && !own) throw forbidden();
  }
  // Estorna todos os pagamentos ainda válidos (inclusive valores anotados na conta).
  const open = db.prepare('SELECT id FROM payments WHERE order_id = ? AND reverses_payment_id IS NULL AND reversed_by_payment_id IS NULL').all(order.id);
  for (const p of open) reversePayment(db, actor, p.id, `Cancelamento do pedido ${order.number}: ${reason}`, { fromCancel: true });
  releaseStock(db, order, actor.type === 'staff' ? actor : { id: null }, 'Cancelamento');
  const now = nowIso();
  db.prepare('UPDATE orders SET status = ?, canceled_at = ?, canceled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?')
    .run('cancelado', now, actor.type === 'staff' ? actor.id : null, String(reason).slice(0, 500), now, orderId);
  addEvent(db, orderId, actor, 'cancelado', order.status, 'cancelado', { motivo: reason, pagamentos_estornados: open.length });
}

export function siteTransition(db, actor, orderId, to, { accept_shortage, note } = {}) {
  const order = mustGet(db, orderId);
  if (order.origin !== 'site') throw bad('Este fluxo é só para pedidos do site.');
  const perm = SITE_FLOW[order.status]?.[to];
  if (!perm) throw conflict(`Não é possível passar de "${STATUS[order.status]}" para "${STATUS[to] || to}".`);
  if (!actor.perms.includes(perm)) throw forbidden();
  if (to === 'confirmado') commitStock(db, order, actor, { acceptShortage: !!accept_shortage });
  if (to === 'concluido') {
    const bal = orderBalance(db, order);
    if (bal.due_cents !== 0) throw conflict('O pedido ainda tem valor em aberto. Registre o pagamento ou anote na conta antes de concluir.');
  }
  if (to === 'confirmado') {
    db.prepare('UPDATE orders SET submitted_at = ?, submitted_by = ? WHERE id = ?').run(nowIso(), actor.id, order.id);
  }
  setStatus(db, order, to, actor, `status_${to}`, note ? { observacao: String(note).slice(0, 300) } : null);
}

export function getOrderFull(db, id, { forCustomer } = {}) {
  const o = db.prepare(`SELECT o.*, c.code AS customer_code, c.company_name AS customer_name, c.credit_allowed,
      us.name AS seller_name, uc.name AS canceled_by_name, uco.name AS concluded_by_name, usb.name AS submitted_by_name
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users us ON us.id = o.seller_id
    LEFT JOIN users uc ON uc.id = o.canceled_by LEFT JOIN users uco ON uco.id = o.concluded_by
    LEFT JOIN users usb ON usb.id = o.submitted_by WHERE o.id = ?`).get(Number(id));
  if (!o) throw notFound('Pedido não encontrado.');
  const items = getItems(db, o.id);
  const events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY at, id').all(o.id)
    .map((e) => ({ ...e, details: e.details ? JSON.parse(e.details) : null }));
  const balance = orderBalance(db, o);
  if (forCustomer) {
    return {
      id: o.id, number: o.number, status: o.status, status_label: STATUS[o.status], created_at: o.created_at,
      total_cents: o.total_cents, lenses_count: o.lenses_count, customer_notes: o.customer_notes, cancel_reason: o.cancel_reason,
      items: items.map((it) => ({
        line_no: it.line_no, product_name: it.product_name, product_code: it.product_code, variant_desc: it.variant_desc,
        is_extended: it.is_extended, unit: it.unit, quantity: it.quantity, stock_units: it.stock_units,
        unit_price_cents: it.unit_price_cents, line_total_cents: it.line_total_cents, side: it.side, pair_group: it.pair_group,
      })),
      history: events.filter((e) => e.to_status && e.to_status !== e.from_status).map((e) => ({ at: e.at, status: e.to_status, status_label: STATUS[e.to_status] })),
      settled: balance.due_cents === 0,
    };
  }
  const payments = db.prepare(`SELECT p.*, u.name AS user_name FROM payments p LEFT JOIN users u ON u.id = p.user_id
    WHERE p.order_id = ? ORDER BY p.received_at, p.id`).all(o.id).map((p) => ({ ...p, method_label: METHODS[p.method] }));
  return { ...o, status_label: STATUS[o.status], stock_warning: o.stock_warning ? JSON.parse(o.stock_warning) : null, items, events, payments, balance };
}

export function listOrders(db, f = {}) {
  const where = [];
  const args = [];
  if (f.status) {
    const list = String(f.status).split(',').filter((s) => STATUS[s]);
    if (list.length) { where.push(`o.status IN (${list.map(() => '?').join(',')})`); args.push(...list); }
  }
  if (f.origin === 'balcao' || f.origin === 'site') { where.push('o.origin = ?'); args.push(f.origin); }
  if (f.customer_id) { where.push('o.customer_id = ?'); args.push(Number(f.customer_id)); }
  if (f.seller_id) { where.push('o.seller_id = ?'); args.push(Number(f.seller_id)); }
  if (f.from) { where.push('o.created_at >= ?'); args.push(f.from); }
  if (f.to) { where.push('o.created_at < ?'); args.push(f.to); }
  if (f.q) {
    where.push('(o.number LIKE ? OR c.company_name LIKE ? OR c.code LIKE ? OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND (i.product_code LIKE ? OR i.product_name LIKE ?)))');
    const like = `%${f.q}%`;
    args.push(like, like, like, like, like);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(f.page) || 1);
  const size = Math.min(200, Math.max(1, Number(f.size) || 30));
  const total = db.prepare(`SELECT COUNT(*) AS n FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ${whereSql}`).get(...args).n;
  const rows = db.prepare(`SELECT o.*, c.code AS customer_code, c.company_name AS customer_name, u.name AS seller_name,
      COALESCE((SELECT SUM(amount_cents) FROM payments p WHERE p.order_id = o.id AND p.kind = 'pedido' AND p.method != 'conta'), 0) AS received_cents,
      COALESCE((SELECT SUM(amount_cents) FROM payments p WHERE p.order_id = o.id AND p.kind = 'pedido' AND p.method = 'conta'), 0) AS on_account_cents
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users u ON u.id = o.seller_id
    ${whereSql} ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
  return {
    total, page, size,
    rows: rows.map((r) => ({
      ...r, status_label: STATUS[r.status],
      due_cents: r.status === 'cancelado' || r.status === 'rascunho' ? 0 : r.total_cents - r.received_cents - r.on_account_cents,
    })),
  };
}

export function newPairGroup() {
  return crypto.randomBytes(6).toString('hex');
}
