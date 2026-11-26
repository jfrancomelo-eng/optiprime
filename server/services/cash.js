import { nowIso } from '../db.js';
import { bad, conflict, forbidden } from '../http.js';
import { getSettings } from '../settings.js';
import { verifyPassword, loadStaff, ipRateLimited, audit } from '../auth.js';
import { CASH_METHODS, METHODS, orderBalance, accountBalance } from './payments.js';
import { STATUS } from './orders.js';
import { periodUtc, addDays, localDate, localWeekday } from '../time.js';
import { brl } from '../../public/shared/grade.js';

const EFFECTIVE = "o.status NOT IN ('rascunho','recebido','em_analise','cancelado')";

function lastClosure(db) {
  return db.prepare('SELECT * FROM cash_closures ORDER BY period_end DESC, id DESC LIMIT 1').get();
}

// Valores registrados no sistema para um intervalo (start, end].
function registered(db, start, end) {
  const rows = db.prepare(`SELECT kind, method, SUM(amount_cents) AS s, COUNT(*) AS n,
      SUM(CASE WHEN amount_cents < 0 THEN amount_cents ELSE 0 END) AS estornos
    FROM payments WHERE received_at > ? AND received_at <= ? GROUP BY kind, method`).all(start, end);
  const exp = { pix: 0, debito: 0, credito: 0, dinheiro: 0 };
  const fromOrders = { pix: 0, debito: 0, credito: 0, dinheiro: 0 };
  const fromAccounts = { pix: 0, debito: 0, credito: 0, dinheiro: 0 };
  let anotado = 0, estornos = 0;
  for (const r of rows) {
    estornos += r.estornos || 0;
    if (r.method === 'conta') { anotado += r.s; continue; }
    exp[r.method] += r.s;
    if (r.kind === 'pedido') fromOrders[r.method] += r.s;
    else fromAccounts[r.method] += r.s;
  }
  return { expected: exp, from_orders: fromOrders, from_accounts: fromAccounts, on_account: anotado, reversals: estornos };
}

function pendingOrders(db) {
  const rows = db.prepare(`SELECT o.*, c.company_name AS customer_name, c.code AS customer_code FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.status IN ('aguardando_caixa','confirmado','separado') ORDER BY o.created_at`).all();
  return rows.map((o) => ({ ...o, status_label: STATUS[o.status], balance: orderBalance(db, o) }))
    .filter((o) => o.balance.due_cents > 0)
    .map((o) => ({ id: o.id, number: o.number, created_at: o.created_at, customer_name: o.customer_name, customer_code: o.customer_code, status_label: o.status_label, total_cents: o.total_cents, due_cents: o.balance.due_cents }));
}

export function closurePreview(db) {
  const last = lastClosure(db);
  const start = last ? last.period_end : '1970-01-01T00:00:00.000Z';
  const end = nowIso();
  const reg = registered(db, start, end);
  const orders = db.prepare(`SELECT o.id, o.number, o.origin, o.status, o.total_cents, o.created_at, c.company_name AS customer_name
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.created_at > ? AND o.created_at <= ? AND o.status != 'rascunho' ORDER BY o.created_at`).all(start, end)
    .map((o) => ({ ...o, status_label: STATUS[o.status] }));
  const payments = db.prepare(`SELECT p.*, o.number AS order_number, c.company_name AS customer_name, u.name AS user_name FROM payments p
    LEFT JOIN orders o ON o.id = p.order_id LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = p.user_id
    WHERE p.received_at > ? AND p.received_at <= ? ORDER BY p.received_at`).all(start, end)
    .map((p) => ({ ...p, method_label: METHODS[p.method] }));
  return {
    period_start: last ? start : (payments[0]?.received_at || orders[0]?.created_at || end),
    period_start_exclusive: start, period_end: end, first_closure: !last,
    ...reg, orders, payments, pending: pendingOrders(db),
  };
}

// Autorização do fechamento. Fica fora da transação do fechamento para que as tentativas
// erradas sejam gravadas (e bloqueiem a conta) mesmo quando a autorização é recusada.
export function resolveAuthorizer(db, actor, body, ip) {
  // Autorização: o próprio usuário, se tiver a permissão; senão um gerente/CEO informa as credenciais.
  let authorizedBy = null;
  if (actor.perms.includes('caixa.autorizar')) authorizedBy = actor.id;
  else {
    const a = body.authorizer || {};
    if (ipRateLimited(ip)) throw forbidden('Muitas tentativas de autorização. Aguarde alguns minutos.');
    const st = getSettings(db);
    const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(String(a.username || ''));
    if (u && u.locked_until && Date.parse(u.locked_until) > Date.now()) throw forbidden('Autorização inválida: informe usuário e senha de um gerente ou CEO.');
    const ok = u && u.active && verifyPassword(String(a.password || ''), u.password_hash);
    if (u && !ok) {
      // Mesma regra do login: tentativas erradas contam e bloqueiam a conta do autorizador.
      const fails = u.failed_attempts + 1;
      const lock = fails >= st.tentativas_login ? new Date(Date.now() + st.bloqueio_min * 60e3).toISOString() : null;
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : fails, lock, u.id);
      audit(db, { type: 'staff', id: actor.id, name: actor.name }, 'autorizacao_fechamento_falhou', 'usuario', u.id, null, ip);
    } else if (u && ok) db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(u.id);
    const staff = ok ? loadStaff(db, u.id) : null;
    if (!staff || !staff.perms.includes('caixa.autorizar')) throw forbidden('Autorização inválida: informe usuário e senha de um gerente ou CEO.');
    if (staff.id === actor.id) throw forbidden('A autorização precisa ser de outra pessoa.');
    authorizedBy = staff.id;
  }
  return authorizedBy;
}

export function closeCash(db, actor, body, ip, preAuthorizedBy) {
  const preview = closurePreview(db);
  const end = String(body.period_end || '');
  if (!end || Number.isNaN(Date.parse(end))) throw bad('Período inválido. Atualize a prévia e tente novamente.');
  if (end > nowIso()) throw bad('O fim do período não pode estar no futuro.');
  if (end <= preview.period_start_exclusive) throw conflict('Já existe fechamento cobrindo este período. Atualize a prévia.');
  const reg = registered(db, preview.period_start_exclusive, end);
  const counted = {};
  for (const m of CASH_METHODS) {
    const v = body.counted?.[m];
    if (v === undefined || v === null || v === '') throw bad(`Informe o valor conferido de ${METHODS[m]}.`);
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw bad(`Valor conferido inválido em ${METHODS[m]}.`);
    counted[m] = n;
  }
  const fundo = body.fundo_troco ? Number(body.fundo_troco) : 0;
  if (!Number.isInteger(fundo) || fundo < 0) throw bad('Fundo de troco inválido.');
  const expected = { ...reg.expected, dinheiro: reg.expected.dinheiro + fundo };
  const diffs = {};
  let anyDiff = false;
  for (const m of CASH_METHODS) {
    diffs[m] = counted[m] - expected[m];
    if (diffs[m] !== 0) anyDiff = true;
  }
  const notes = String(body.notes || '').trim();
  if (anyDiff && !notes) throw bad('Há diferenças entre o conferido e o registrado. Explique nas observações.');

  const authorizedBy = preAuthorizedBy ?? resolveAuthorizer(db, actor, body, ip);
  const summary = {
    total_esperado: CASH_METHODS.reduce((s, m) => s + expected[m], 0),
    total_conferido: CASH_METHODS.reduce((s, m) => s + counted[m], 0),
    anotado_em_conta: reg.on_account,
    recebido_de_pedidos: reg.from_orders,
    recebido_de_contas: reg.from_accounts,
    estornos: reg.reversals,
    fundo_troco: fundo,
    pendentes: pendingOrders(db).map((p) => ({ numero: p.number, cliente: p.customer_name, em_aberto: p.due_cents })),
    ip,
  };
  summary.diferenca_total = summary.total_conferido - summary.total_esperado;
  const r = db.prepare(`INSERT INTO cash_closures(period_start, period_end, created_at, closed_by, authorized_by, expected, counted, differences, summary, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(preview.period_start_exclusive, end, nowIso(), actor.id, authorizedBy,
    JSON.stringify(expected), JSON.stringify(counted), JSON.stringify(diffs), JSON.stringify(summary), notes || null);
  return { id: Number(r.lastInsertRowid), authorizedBy };
}

export function listClosures(db) {
  return db.prepare(`SELECT k.*, a.name AS closed_by_name, b.name AS authorized_by_name FROM cash_closures k
    JOIN users a ON a.id = k.closed_by JOIN users b ON b.id = k.authorized_by ORDER BY k.period_end DESC`).all()
    .map((k) => ({
      ...k, expected: JSON.parse(k.expected), counted: JSON.parse(k.counted), differences: JSON.parse(k.differences),
      summary: JSON.parse(k.summary),
      notes_added: db.prepare(`SELECT n.*, u.name AS user_name FROM closure_notes n JOIN users u ON u.id = n.user_id WHERE closure_id = ? ORDER BY at`).all(k.id),
    }));
}

// ---------------- Área financeira ----------------

export function financialSummary(db, de, ate) {
  const tz = getSettings(db).fuso_horario;
  const p = periodUtc(de, ate, tz);
  if (!p) throw bad('Período inválido.');
  const fat = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS s FROM orders o WHERE ${EFFECTIVE} AND created_at >= ? AND created_at < ?`).get(p.from, p.to);
  const closed = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS s FROM orders WHERE status = 'concluido' AND concluded_at >= ? AND concluded_at < ?`).get(p.from, p.to);
  const canceled = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS s FROM orders WHERE status = 'cancelado' AND canceled_at >= ? AND canceled_at < ?`).get(p.from, p.to);
  const reg = registered(db, new Date(Date.parse(p.from) - 1).toISOString(), new Date(Date.parse(p.to) - 1).toISOString());
  const receivedTotal = CASH_METHODS.reduce((s, m) => s + reg.expected[m], 0);
  const customers = db.prepare('SELECT id, code, company_name FROM customers').all()
    .map((c) => ({ ...c, ...accountBalance(db, c.id) })).filter((c) => c.balance_cents !== 0)
    .sort((a, b) => b.balance_cents - a.balance_cents);
  const receivable = customers.reduce((s, c) => s + Math.max(0, c.balance_cents), 0);
  const credits = customers.filter((c) => c.balance_cents < 0);
  const pending = pendingOrders(db);
  const byDay = db.prepare(`SELECT substr(received_at,1,10) AS d, method, SUM(amount_cents) AS s FROM payments
    WHERE received_at >= ? AND received_at < ? AND method != 'conta' GROUP BY d, method ORDER BY d`).all(p.from, p.to);
  return {
    period: { de, ate, fuso: tz },
    faturamento: { pedidos: fat.n, total_cents: fat.s, definicao: 'Soma dos pedidos efetivados (encaminhados ao caixa ou confirmados), pela data original do pedido; exclui rascunhos, pedidos do site ainda não confirmados e cancelados.' },
    vendas_fechadas: { pedidos: closed.n, total_cents: closed.s, definicao: 'Pedidos concluídos (quitados) no período, pela data de conclusão.' },
    recebimentos: { total_cents: receivedTotal, por_meio: reg.expected, de_pedidos: reg.from_orders, de_contas: reg.from_accounts, estornos_cents: reg.reversals, definicao: 'Dinheiro efetivamente recebido (Pix, débito, crédito, dinheiro) pela data do pagamento, já descontados estornos. Não inclui valores anotados em conta.' },
    anotado_em_conta: { total_cents: reg.on_account, definicao: 'Valores lançados na conta de clientes no período (a receber, não é entrada de caixa).' },
    contas_a_receber: { total_cents: receivable, clientes: customers.filter((c) => c.balance_cents > 0), definicao: 'Saldo atual em aberto nas contas dos clientes (independe do período).' },
    creditos_clientes: { total_cents: credits.reduce((s, c) => s - c.balance_cents, 0), clientes: credits, definicao: 'Crédito a favor de clientes (ex.: compra anotada já paga e depois cancelada). Pode ser devolvido em Caixa › Receber conta de cliente.' },
    pendentes: { total_cents: pending.reduce((s, x) => s + x.due_cents, 0), pedidos: pending, definicao: 'Pedidos efetivados com valor ainda não pago nem anotado em conta.' },
    cancelados: { pedidos: canceled.n, total_cents: canceled.s },
    recebimentos_por_dia_utc: byDay,
  };
}

// Semana que termina no dia configurado (padrão: sexta-feira).
export function weekRange(db, fim) {
  const st = getSettings(db);
  let end = fim && /^\d{4}-\d{2}-\d{2}$/.test(fim) ? fim : localDate(Date.now(), st.fuso_horario);
  if (!fim) {
    // Volta até o último dia de fechamento da semana (hoje, se for o dia).
    while (localWeekday(end) !== st.semana_fim_dia) end = addDays(end, -1);
  }
  return { de: addDays(end, -6), ate: end, tz: st.fuso_horario, isToday: end === localDate(Date.now(), st.fuso_horario) };
}

export function weeklyByCustomer(db, fim) {
  const { de, ate, tz, isToday } = weekRange(db, fim);
  const p = periodUtc(de, ate, tz);
  const orders = db.prepare(`SELECT o.*, c.code AS customer_code, c.company_name, c.contact_name FROM orders o
    JOIN customers c ON c.id = o.customer_id WHERE ${EFFECTIVE} AND o.created_at >= ? AND o.created_at < ? ORDER BY o.created_at`).all(p.from, p.to);
  const by = new Map();
  for (const o of orders) {
    if (!by.has(o.customer_id)) by.set(o.customer_id, { customer_id: o.customer_id, code: o.customer_code, company_name: o.company_name, contact_name: o.contact_name, orders: [], total_cents: 0 });
    const g = by.get(o.customer_id);
    const items = db.prepare('SELECT product_name, variant_desc, unit, quantity, line_total_cents FROM order_items WHERE order_id = ? ORDER BY line_no').all(o.id);
    const bal = orderBalance(db, o);
    g.orders.push({ id: o.id, number: o.number, created_at: o.created_at, total_cents: o.total_cents, received_cents: bal.received_cents, on_account_cents: bal.on_account_cents, due_cents: bal.due_cents, items });
    g.total_cents += o.total_cents;
  }
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: tz });
  const unitTxt = (u, q) => (u === 'par' ? `${q} par${q > 1 ? 'es' : ''}` : u === 'peca' ? `${q} peça${q > 1 ? 's' : ''}` : `${q} un.`);
  const list = [...by.values()].map((g) => {
    const acc = accountBalance(db, g.customer_id);
    const lines = [
      `Olá${g.contact_name ? ', ' + g.contact_name : ''}! Segue o resumo dos seus pedidos na OptiPrime de ${fmtDate(p.from)} a ${ate.split('-').reverse().join('/')}:`,
      '',
      ...g.orders.flatMap((o) => [
        `Pedido ${o.number} — ${fmtDate(o.created_at)} — ${brl(o.total_cents)}`,
        ...o.items.map((it) => `  • ${unitTxt(it.unit, it.quantity)} ${it.product_name}${it.variant_desc ? ' (' + it.variant_desc + ')' : ''} — ${brl(it.line_total_cents)}`),
      ]),
      '',
      `Total da semana: ${brl(g.total_cents)}`,
      acc.balance_cents < 0 ? `Crédito a seu favor: ${brl(-acc.balance_cents)}` : `Saldo em aberto na sua conta: ${brl(acc.balance_cents)}`,
      '',
      'Qualquer dúvida, estamos à disposição. OptiPrime — Lentes & Equipamentos Ópticos.',
    ];
    return { ...g, account_balance_cents: acc.balance_cents, message: lines.join('\n') };
  }).sort((a, b) => b.total_cents - a.total_cents);
  return { de, ate, is_closing_day_today: isToday, customers: list, total_cents: list.reduce((s, x) => s + x.total_cents, 0) };
}
