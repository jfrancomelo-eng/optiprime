import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router, createHandler, bad, forbidden, notFound, HttpError, cookieHeader } from './http.js';
import { tx, nowIso, ROOT } from './db.js';
import {
  hashPassword, verifyPassword, passwordPolicy, createSession, readSession, revokeSession, revokeAllFor,
  loadStaff, audit, ipRateLimited, createResetToken, consumeResetToken,
} from './auth.js';
import { PERMS, ROLES, ROLE_DEFAULTS, RESTRICTED, CEO_ONLY, canHoldPerm, effectivePerms, ADMIN_ROLES } from './permissions.js';
import { getSettings, setSetting, SETTING_SCOPE, DEFAULT_SETTINGS } from './settings.js';
import { listCategories, searchProducts, getProduct, saveProduct, saveTiers, findByCode } from './services/catalog.js';
import { manualMove, setLevels, listItems, MOVE_TYPES, currentQty } from './services/stock.js';
import {
  createOrder, updateDraft, submitToCashier, reopenForCorrection, cancelOrder, siteTransition,
  getOrderFull, listOrders, STATUS, mustGet,
} from './services/orders.js';
import { recordOrderPayments, reversePayment, recordAccountPayment, recordAccountRefund, accountBalance, accountLedger, METHODS } from './services/payments.js';
import { closurePreview, closeCash, resolveAuthorizer, listClosures, financialSummary, weeklyByCustomer, weekRange } from './services/cash.js';
import { customerMetrics, customersAnalysis, stockAnalysis, METRIC_DEFINITIONS } from './services/analytics.js';
import { listPendencias } from './services/pendencias.js';
import { UPLOADS, sniffImage, servePackaging } from './services/packaging.js';
import { importStockCsv, allVariants } from './services/stock-batch.js';
import { variantKey, normalizeVariant, describeVariant } from '../public/shared/grade.js';
import { localDate, periodUtc, addDays } from './time.js';

const COOKIE = 'op_staff';

function need(ctx, ...perms) {
  if (!ctx.user) throw new HttpError(401, 'Faça login para continuar.');
  if (!perms.some((p) => ctx.user.perms.includes(p))) throw forbidden();
}

function actorOf(ctx) {
  return { type: 'staff', id: ctx.user.id, name: ctx.user.name, perms: ctx.user.perms };
}

function auditCtx(db, ctx, action, entity, id, details) {
  audit(db, { type: 'staff', id: ctx.user?.id, name: ctx.user?.name }, action, entity, id, details, ctx.ip);
}

function csv(rows, columns) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // Evita injeção de fórmulas ao abrir no Excel.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c[0])).join(';');
  const body = rows.map((r) => columns.map((c) => esc(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(';')).join('\n');
  return '﻿' + head + '\n' + body + '\n';
}
const money = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));

function cleanCustomer(body) {
  const code = String(body.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9._-]{2,30}$/.test(code)) throw bad('Código do cliente: use de 2 a 30 letras, números, ponto, hífen ou sublinhado.');
  const name = String(body.company_name || '').trim();
  if (!name) throw bad('Informe o nome da empresa.');
  const cnpjDigits = String(body.cnpj || '').replace(/\D/g, '');
  if (cnpjDigits && !validCnpj(cnpjDigits)) throw bad('CNPJ inválido.');
  const email = String(body.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('E-mail inválido.');
  return {
    code, company_name: name.slice(0, 200), cnpj: cnpjDigits || null,
    contact_name: String(body.contact_name || '').trim().slice(0, 200) || null,
    phone: String(body.phone || '').trim().slice(0, 50) || null, email: email || null,
    address: String(body.address || '').trim().slice(0, 300) || null,
    notes: String(body.notes || '').trim().slice(0, 1000) || null,
    active: body.active === false || body.active === 0 ? 0 : 1,
    credit_allowed: body.credit_allowed ? 1 : 0,
  };
}

export function validCnpj(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const calc = (len) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((a, x, i) => a + x * Number(c[i]), 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

export function createInternalApp(db, { demo, secureCookies }) {
  const r = new Router();

  async function authenticate(ctx) {
    ctx.user = null;
    const s = readSession(db, 'staff', ctx.cookies[COOKIE]);
    if (s) ctx.user = loadStaff(db, s.subject_id);
    // Enquanto a senha provisória não for trocada, só rotas de conta ficam liberadas.
    const open = ['/api/me', '/api/me/senha', '/api/logout', '/api/login', '/api/redefinir'];
    if (ctx.user?.must_change_password && !open.includes(new URL(ctx.req.url, 'http://x').pathname)) {
      throw new HttpError(403, 'Troque sua senha para continuar.', { must_change_password: true });
    }
  }

  // ---------------- Autenticação ----------------
  r.post('/api/login', (ctx) => {
    const { username, password } = ctx.body;
    if (ipRateLimited(ctx.ip)) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const st = getSettings(db);
    const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(String(username || ''));
    if (u && u.locked_until && Date.parse(u.locked_until) > Date.now()) {
      throw new HttpError(423, 'Conta temporariamente bloqueada por tentativas incorretas. Tente mais tarde ou peça redefinição.');
    }
    const ok = verifyPassword(String(password || ''), u?.password_hash);
    if (!u || !ok || !u.active) {
      if (u) {
        const fails = u.failed_attempts + 1;
        const lock = fails >= st.tentativas_login ? new Date(Date.now() + st.bloqueio_min * 60e3).toISOString() : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : fails, lock, u.id);
        audit(db, { type: 'staff', id: u.id, name: u.name }, lock ? 'login_bloqueado' : 'login_falhou', 'usuario', u.id, null, ctx.ip);
      }
      throw new HttpError(401, 'Usuário ou senha incorretos.');
    }
    db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(u.id);
    const { token } = createSession(db, 'staff', u.id, ctx.ip);
    ctx.headers['Set-Cookie'] = cookieHeader(COOKIE, token, { secure: secureCookies });
    audit(db, { type: 'staff', id: u.id, name: u.name }, 'login', 'usuario', u.id, null, ctx.ip);
    return { ok: true, must_change_password: !!u.must_change_password };
  });

  r.post('/api/logout', (ctx) => {
    revokeSession(db, ctx.cookies[COOKIE]);
    if (ctx.user) auditCtx(db, ctx, 'logout', 'usuario', ctx.user.id);
    ctx.headers['Set-Cookie'] = cookieHeader(COOKIE, '', { maxAge: 0, secure: secureCookies });
    return { ok: true };
  });

  r.post('/api/redefinir', (ctx) => {
    const { username, codigo, nova } = ctx.body;
    if (ipRateLimited(ctx.ip)) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(String(username || ''));
    if (!u || !u.active) throw bad('Código inválido ou expirado.');
    const err = passwordPolicy(nova, u.role);
    if (err) throw bad(err);
    return tx(db, () => {
      if (!consumeResetToken(db, 'user', u.id, codigo)) throw bad('Código inválido ou expirado.');
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?')
        .run(hashPassword(nova), nowIso(), u.id);
      revokeAllFor(db, 'staff', u.id);
      audit(db, { type: 'staff', id: u.id, name: u.name }, 'senha_definida_por_codigo', 'usuario', u.id, null, ctx.ip);
      return { ok: true };
    });
  });

  r.get('/api/me', (ctx) => {
    if (!ctx.user) return { user: null, demo };
    const st = getSettings(db);
    return {
      user: ctx.user, demo, roles: ROLES,
      settings: {
        loja_nome: st.loja_nome, fuso_horario: st.fuso_horario, moeda: st.moeda, grade_passo: st.grade_passo,
        politica_estoque: st.politica_estoque, preco_tabela_base: st.preco_tabela_base,
        preco_tabela_base_confirmado: st.preco_tabela_base_confirmado, semana_fim_dia: st.semana_fim_dia,
        inatividade_meses: st.inatividade_meses,
      },
    };
  });

  r.post('/api/me/senha', (ctx) => {
    need(ctx, 'painel.ver', 'pedidos.ver', 'produtos.ver');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id);
    if (!verifyPassword(String(ctx.body.atual || ''), u.password_hash)) throw bad('Senha atual incorreta.');
    const err = passwordPolicy(ctx.body.nova, u.role);
    if (err) throw bad(err);
    if (ctx.body.atual === ctx.body.nova) throw bad('A nova senha precisa ser diferente da atual.');
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(hashPassword(ctx.body.nova), nowIso(), u.id);
    // Encerra as outras sessões; mantém a atual.
    db.prepare(`UPDATE sessions SET revoked_at = ? WHERE kind = 'staff' AND subject_id = ? AND token_hash != ? AND revoked_at IS NULL`)
      .run(nowIso(), u.id, crypto.createHash('sha256').update(ctx.cookies[COOKIE] || '').digest('hex'));
    auditCtx(db, ctx, 'senha_alterada', 'usuario', u.id);
    return { ok: true };
  });

  r.put('/api/me/tema', (ctx) => {
    if (!ctx.user) throw new HttpError(401, 'Faça login.');
    const t = ctx.body.theme === 'light' ? 'light' : 'dark';
    db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(t, ctx.user.id);
    return { ok: true };
  });

  // ---------------- Painel ----------------
  r.get('/api/painel', (ctx) => {
    need(ctx, 'painel.ver');
    const p = ctx.user.perms;
    const st = getSettings(db);
    const out = {};
    const today = localDate(Date.now(), st.fuso_horario);
    const day = periodUtc(today, today, st.fuso_horario);
    if (p.includes('vendas.lancar')) {
      out.meus_rascunhos = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'rascunho' AND seller_id = ?").get(ctx.user.id).n;
      out.minhas_vendas_hoje = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS s FROM orders
        WHERE seller_id = ? AND status NOT IN ('rascunho','cancelado') AND created_at >= ? AND created_at < ?`).get(ctx.user.id, day.from, day.to);
    }
    if (p.includes('caixa.receber')) {
      out.fila_caixa = listOrders(db, { status: 'aguardando_caixa,confirmado,separado', size: 200 }).rows.filter((o) => o.due_cents > 0).length;
    }
    if (p.includes('pedidos.site.atender') || p.includes('pedidos.site.separar')) {
      out.site = db.prepare(`SELECT status, COUNT(*) AS n FROM orders WHERE origin = 'site' AND status IN ('recebido','em_analise','confirmado','separado') GROUP BY status`).all();
    }
    if (p.includes('estoque.ver')) {
      out.estoque_baixo = listItems(db, { onlyLow: true }).length;
    }
    if (p.includes('analise.clientes')) {
      out.clientes_inativos = customersAnalysis(db, { onlyInactive: true }).customers.length;
    }
    if (p.includes('financeiro.ver')) {
      const w = weekRange(db);
      out.resumo_semanal = { de: w.de, ate: w.ate, hoje_e_dia_de_resumo: w.isToday };
      out.hoje = financialSummary(db, today, today).recebimentos.total_cents;
    }
    if (p.includes('produtos.editar') || p.includes('config.loja')) out.pendencias = listPendencias(db).length;
    return out;
  });

  // ---------------- Catálogo ----------------
  r.get('/api/categorias', (ctx) => { need(ctx, 'produtos.ver'); return listCategories(db); });

  const stripCost = (ctx, p) => (ctx.user.perms.includes('produtos.custo') ? p : { ...p, cost_cents: undefined });

  r.get('/api/produtos', (ctx) => {
    need(ctx, 'produtos.ver');
    const includeInactive = ctx.query.todos === '1' && ctx.user.perms.includes('produtos.editar');
    return searchProducts(db, { q: ctx.query.q, category: ctx.query.categoria, includeInactive, status: ctx.query.status }).map((p) => stripCost(ctx, p));
  });

  r.get('/api/produtos/codigo/:code', (ctx) => {
    need(ctx, 'produtos.ver');
    const f = findByCode(db, ctx.params.code);
    if (!f) throw notFound(`Nenhum produto com o código ${ctx.params.code}.`);
    return stripCost(ctx, getProduct(db, f.id));
  });

  r.get('/api/produtos/:id', (ctx) => { need(ctx, 'produtos.ver'); return stripCost(ctx, getProduct(db, Number(ctx.params.id))); });

  r.post('/api/produtos', (ctx) => {
    need(ctx, 'produtos.editar');
    return tx(db, () => {
      const { id } = saveProduct(db, { ...ctx.body, id: null }, ctx.user.id, ctx.user.perms.includes('produtos.custo'));
      if (Array.isArray(ctx.body.tiers) && ctx.user.perms.includes('produtos.precos')) saveTiers(db, id, ctx.body.tiers, ctx.user.id);
      auditCtx(db, ctx, 'produto_criado', 'produto', id, { nome: ctx.body.name, codigo: ctx.body.code || null });
      return { id };
    });
  });

  r.put('/api/produtos/:id', (ctx) => {
    need(ctx, 'produtos.editar');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const { before } = saveProduct(db, { ...ctx.body, id }, ctx.user.id, ctx.user.perms.includes('produtos.custo'));
      const after = getProduct(db, id, { withTiers: false });
      const changed = {};
      for (const k of ['code', 'code_status', 'name', 'status', 'category_id', 'dims', 'stock_policy', 'default_min', 'default_recommended', 'lens_index', 'specification']) {
        if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) changed[k] = { de: before[k], para: after[k] };
      }
      auditCtx(db, ctx, 'produto_editado', 'produto', id, changed);
      return { ok: true };
    });
  });

  r.put('/api/produtos/:id/faixas', (ctx) => {
    need(ctx, 'produtos.precos');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const before = getProduct(db, id).tiers;
      saveTiers(db, id, ctx.body.tiers, ctx.user.id);
      const after = getProduct(db, id).tiers;
      auditCtx(db, ctx, 'faixas_precos_editadas', 'produto', id, {
        antes: before.map((t) => ({ id: t.id, rotulo: t.label, preco: t.price_cents, par: t.price_pair_cents, ativo: t.active })),
        depois: after.map((t) => ({ id: t.id, rotulo: t.label, preco: t.price_cents, par: t.price_pair_cents, ativo: t.active })),
      });
      return { ok: true };
    });
  });

  r.post('/api/produtos/:id/embalagem', (ctx) => {
    need(ctx, 'produtos.editar');
    const id = Number(ctx.params.id);
    getProduct(db, id, { withTiers: false });
    const b64 = String(ctx.body.data_base64 || '').replace(/^data:[^,]+,/, '');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0) throw bad('Arquivo vazio.');
    if (buf.length > 2 * 1024 * 1024) throw bad('A imagem deve ter no máximo 2 MB.');
    const ext = sniffImage(buf);
    if (!ext) throw bad('Envie uma imagem PNG, JPEG ou WebP.');
    fs.mkdirSync(UPLOADS, { recursive: true });
    const name = `embalagem-${id}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS, name), buf);
    const old = db.prepare('SELECT packaging_image FROM products WHERE id = ?').get(id)?.packaging_image;
    if (old) fs.rmSync(path.join(UPLOADS, path.basename(old)), { force: true });
    db.prepare('UPDATE products SET packaging_image = ?, packaging_note = ?, updated_at = ?, updated_by = ? WHERE id = ?')
      .run(name, String(ctx.body.note || 'Imagem enviada pelo administrador.').slice(0, 300), nowIso(), ctx.user.id, id);
    auditCtx(db, ctx, 'embalagem_enviada', 'produto', id, { arquivo: name, bytes: buf.length });
    return { ok: true };
  });

  r.post('/api/produtos/:id/embalagem/remover', (ctx) => {
    need(ctx, 'produtos.editar');
    const id = Number(ctx.params.id);
    db.prepare("UPDATE products SET packaging_image = NULL, packaging_note = 'Embalagem ilustrativa provisória — substituir pela embalagem real.', updated_at = ?, updated_by = ? WHERE id = ?")
      .run(nowIso(), ctx.user.id, id);
    auditCtx(db, ctx, 'embalagem_removida', 'produto', id);
    return { ok: true };
  });

  r.get('/api/embalagem/:id', (ctx) => { need(ctx, 'produtos.ver'); return servePackaging(db, ctx.params.id); });

  // ---------------- Clientes ----------------
  r.get('/api/clientes', (ctx) => {
    need(ctx, 'clientes.ver');
    const q = ctx.query.q ? `%${ctx.query.q}%` : null;
    const page = Math.max(1, Number(ctx.query.page) || 1);
    const size = Math.min(100, Number(ctx.query.size) || 30);
    const where = [];
    const args = [];
    if (q) { where.push('(code LIKE ? OR company_name LIKE ? OR cnpj LIKE ? OR contact_name LIKE ?)'); args.push(q, q, q.replace(/\D/g, '') ? `%${ctx.query.q.replace(/\D/g, '')}%` : q, q); }
    if (ctx.query.ativos !== '0') where.push('active = 1');
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM customers ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT id, code, cnpj, company_name, contact_name, phone, email, active, credit_allowed, portal_enabled
      FROM customers ${w} ORDER BY company_name LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
    const withBal = ctx.user.perms.includes('contas.ver');
    return { total, page, size, rows: rows.map((c) => (withBal ? { ...c, balance_cents: accountBalance(db, c.id).balance_cents } : c)) };
  });

  r.get('/api/clientes/:id', (ctx) => {
    need(ctx, 'clientes.ver');
    const id = Number(ctx.params.id);
    const c = db.prepare('SELECT id, code, cnpj, company_name, contact_name, phone, email, address, notes, active, credit_allowed, portal_enabled, created_at, updated_at FROM customers WHERE id = ?').get(id);
    if (!c) throw notFound('Cliente não encontrado.');
    const out = { ...c };
    if (ctx.user.perms.includes('contas.ver')) {
      out.account = accountBalance(db, id);
      out.ledger = accountLedger(db, id);
    }
    if (ctx.user.perms.includes('analise.clientes')) {
      out.metrics = customerMetrics(db, id);
      out.metric_definitions = METRIC_DEFINITIONS(getSettings(db));
    }
    if (ctx.user.perms.includes('pedidos.ver')) out.orders = listOrders(db, { customer_id: id, size: 50 }).rows;
    return out;
  });

  r.post('/api/clientes', (ctx) => {
    need(ctx, 'clientes.editar');
    const c = cleanCustomer(ctx.body);
    if (db.prepare('SELECT id FROM customers WHERE code = ? COLLATE NOCASE').get(c.code)) throw bad(`O código ${c.code} já está em uso.`);
    return tx(db, () => {
      const cols = Object.keys(c);
      const res = db.prepare(`INSERT INTO customers(${cols.join(', ')}, created_at, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`)
        .run(...Object.values(c), nowIso(), ctx.user.id);
      const id = Number(res.lastInsertRowid);
      auditCtx(db, ctx, 'cliente_criado', 'cliente', id, { codigo: c.code, empresa: c.company_name });
      return { id };
    });
  });

  r.put('/api/clientes/:id', (ctx) => {
    need(ctx, 'clientes.editar');
    const id = Number(ctx.params.id);
    const before = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!before) throw notFound('Cliente não encontrado.');
    const c = cleanCustomer(ctx.body);
    if (db.prepare('SELECT id FROM customers WHERE code = ? COLLATE NOCASE AND id != ?').get(c.code, id)) throw bad(`O código ${c.code} já está em uso.`);
    if (c.code !== before.code && db.prepare('SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?').get(id).n > 0) {
      throw bad('O código não pode ser alterado: o cliente já tem pedidos vinculados a ele.');
    }
    return tx(db, () => {
      db.prepare(`UPDATE customers SET ${Object.keys(c).map((k) => `${k} = ?`).join(', ')}, updated_at = ?, updated_by = ? WHERE id = ?`)
        .run(...Object.values(c), nowIso(), ctx.user.id, id);
      const changed = {};
      for (const k of Object.keys(c)) if (String(before[k] ?? '') !== String(c[k] ?? '')) changed[k] = { de: before[k], para: c[k] };
      auditCtx(db, ctx, 'cliente_editado', 'cliente', id, changed);
      if (!c.active) revokeAllFor(db, 'customer', id);
      return { ok: true };
    });
  });

  // Libera o acesso ao site: gera um código de ativação de uso único (válido por 72 h).
  r.post('/api/clientes/:id/portal', (ctx) => {
    need(ctx, 'clientes.portal');
    const id = Number(ctx.params.id);
    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!c) throw notFound('Cliente não encontrado.');
    return tx(db, () => {
      if (ctx.body.enabled === false) {
        db.prepare('UPDATE customers SET portal_enabled = 0, updated_at = ?, updated_by = ? WHERE id = ?').run(nowIso(), ctx.user.id, id);
        revokeAllFor(db, 'customer', id);
        auditCtx(db, ctx, 'portal_desativado', 'cliente', id);
        return { ok: true };
      }
      if (!c.active) throw bad('Cliente inativo.');
      db.prepare('UPDATE customers SET portal_enabled = 1, updated_at = ?, updated_by = ? WHERE id = ?').run(nowIso(), ctx.user.id, id);
      const code = createResetToken(db, 'customer', id, ctx.user.id, 72);
      auditCtx(db, ctx, 'portal_codigo_gerado', 'cliente', id);
      return { ok: true, activation_code: code, customer_code: c.code, expires_hours: 72 };
    });
  });

  r.post('/api/clientes/:id/conta/pagamentos', (ctx) => {
    need(ctx, 'caixa.receber');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const pid = recordAccountPayment(db, actorOf(ctx), id, ctx.body);
      auditCtx(db, ctx, 'pagamento_conta', 'cliente', id, { pagamento: pid, meio: ctx.body.method, valor_centavos: Number(ctx.body.amount_cents) });
      return { id: pid, account: accountBalance(db, id) };
    });
  });

  r.post('/api/clientes/:id/conta/devolucoes', (ctx) => {
    need(ctx, 'caixa.estornar');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const pid = recordAccountRefund(db, actorOf(ctx), id, ctx.body);
      auditCtx(db, ctx, 'devolucao_credito_cliente', 'cliente', id, { pagamento: pid, meio: ctx.body.method, valor_centavos: Number(ctx.body.amount_cents) });
      return { id: pid, account: accountBalance(db, id) };
    });
  });

  // ---------------- Pedidos ----------------
  r.get('/api/pedidos', (ctx) => {
    need(ctx, 'pedidos.ver', 'vendas.lancar');
    const f = { ...ctx.query };
    const tz = getSettings(db).fuso_horario;
    if (f.de || f.ate) {
      const p = periodUtc(f.de || '2000-01-01', f.ate || localDate(Date.now(), tz), tz);
      if (p) { f.from = p.from; f.to = p.to; }
    }
    // Sem "pedidos.ver", o vendedor só enxerga os próprios pedidos.
    if (!ctx.user.perms.includes('pedidos.ver')) f.seller_id = ctx.user.id;
    return listOrders(db, f);
  });

  r.get('/api/pedidos/:id', (ctx) => {
    need(ctx, 'pedidos.ver', 'vendas.lancar', 'caixa.receber');
    const o = getOrderFull(db, ctx.params.id);
    if (!ctx.user.perms.includes('pedidos.ver') && !ctx.user.perms.includes('caixa.receber') && o.seller_id !== ctx.user.id) throw forbidden();
    return o;
  });

  r.post('/api/pedidos', (ctx) => {
    need(ctx, 'vendas.lancar');
    const id = tx(db, () => {
      const oid = createOrder(db, actorOf(ctx), { ...ctx.body, origin: 'balcao' });
      auditCtx(db, ctx, 'pedido_criado', 'pedido', oid);
      return oid;
    });
    if (ctx.body.encaminhar) {
      try {
        tx(db, () => submitToCashier(db, actorOf(ctx), id, ctx.body));
      } catch (e) {
        // O rascunho fica salvo; a interface mostra o motivo (ex.: estoque insuficiente).
        if (e instanceof HttpError) { e.extra = { ...(e.extra || {}), order_id: id, saved_as_draft: true }; }
        throw e;
      }
    }
    return { id };
  });

  r.put('/api/pedidos/:id', (ctx) => {
    need(ctx, 'vendas.lancar');
    const id = Number(ctx.params.id);
    tx(db, () => updateDraft(db, actorOf(ctx), id, ctx.body));
    if (ctx.body.encaminhar) tx(db, () => submitToCashier(db, actorOf(ctx), id, ctx.body));
    return { id };
  });

  r.post('/api/pedidos/:id/encaminhar', (ctx) => {
    need(ctx, 'vendas.lancar');
    tx(db, () => submitToCashier(db, actorOf(ctx), Number(ctx.params.id), ctx.body));
    return { ok: true };
  });

  r.post('/api/pedidos/:id/reabrir', (ctx) => {
    need(ctx, 'vendas.corrigir');
    tx(db, () => reopenForCorrection(db, actorOf(ctx), Number(ctx.params.id), ctx.body.motivo));
    auditCtx(db, ctx, 'pedido_reaberto', 'pedido', Number(ctx.params.id), { motivo: ctx.body.motivo });
    return { ok: true };
  });

  r.post('/api/pedidos/:id/cancelar', (ctx) => {
    need(ctx, 'vendas.cancelar', 'vendas.lancar', 'pedidos.site.atender', 'vendas.cancelar_pago');
    const id = Number(ctx.params.id);
    tx(db, () => {
      cancelOrder(db, actorOf(ctx), id, ctx.body.motivo);
      auditCtx(db, ctx, 'pedido_cancelado', 'pedido', id, { motivo: ctx.body.motivo });
    });
    return { ok: true };
  });

  r.post('/api/pedidos/:id/status', (ctx) => {
    need(ctx, 'pedidos.site.atender', 'pedidos.site.separar', 'pedidos.concluir');
    const id = Number(ctx.params.id);
    tx(db, () => {
      siteTransition(db, actorOf(ctx), id, ctx.body.to, ctx.body);
      auditCtx(db, ctx, 'pedido_status', 'pedido', id, { para: ctx.body.to });
    });
    return { ok: true };
  });

  r.post('/api/pedidos/:id/pagamentos', (ctx) => {
    need(ctx, 'caixa.receber');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const res = recordOrderPayments(db, actorOf(ctx), id, ctx.body.payments);
      auditCtx(db, ctx, 'pagamento_pedido', 'pedido', id, { pagamentos: res.ids });
      return res;
    });
  });

  r.post('/api/pagamentos/:id/estornar', (ctx) => {
    need(ctx, 'caixa.estornar');
    const id = Number(ctx.params.id);
    return tx(db, () => {
      const rev = reversePayment(db, actorOf(ctx), id, ctx.body.motivo);
      auditCtx(db, ctx, 'pagamento_estornado', 'pagamento', id, { estorno: rev, motivo: ctx.body.motivo });
      return { id: rev };
    });
  });

  // ---------------- Caixa ----------------
  r.get('/api/caixa/fila', (ctx) => {
    need(ctx, 'caixa.receber');
    return listOrders(db, { status: 'aguardando_caixa,confirmado,separado', size: 200 }).rows.filter((o) => o.due_cents > 0);
  });

  r.get('/api/caixa/fechamento/previa', (ctx) => { need(ctx, 'caixa.fechar'); return closurePreview(db); });

  r.post('/api/caixa/fechamentos', (ctx) => {
    need(ctx, 'caixa.fechar');
    // Valida o autorizador antes (fora da transação), registrando tentativas erradas.
    const authorizedBy = ctx.body.authorizer && !ctx.user.perms.includes('caixa.autorizar') ? resolveAuthorizer(db, actorOf(ctx), ctx.body, ctx.ip) : undefined;
    return tx(db, () => {
      const res = closeCash(db, actorOf(ctx), ctx.body, ctx.ip, authorizedBy);
      auditCtx(db, ctx, 'caixa_fechado', 'fechamento', res.id, { autorizado_por: res.authorizedBy });
      return res;
    });
  });

  r.get('/api/caixa/fechamentos', (ctx) => { need(ctx, 'caixa.fechar', 'financeiro.ver'); return listClosures(db); });

  r.post('/api/caixa/fechamentos/:id/observacao', (ctx) => {
    need(ctx, 'caixa.fechar');
    const note = String(ctx.body.note || '').trim();
    if (!note) throw bad('Escreva a observação.');
    const id = Number(ctx.params.id);
    if (!db.prepare('SELECT id FROM cash_closures WHERE id = ?').get(id)) throw notFound('Fechamento não encontrado.');
    db.prepare('INSERT INTO closure_notes(closure_id, at, user_id, note) VALUES (?, ?, ?, ?)').run(id, nowIso(), ctx.user.id, note.slice(0, 1000));
    auditCtx(db, ctx, 'fechamento_observacao', 'fechamento', id);
    return { ok: true };
  });

  // ---------------- Estoque ----------------
  r.get('/api/estoque/itens', (ctx) => {
    need(ctx, 'estoque.ver');
    return listItems(db, { productId: ctx.query.produto, onlyLow: ctx.query.baixo === '1', q: ctx.query.q });
  });

  r.get('/api/estoque/disponivel', (ctx) => {
    need(ctx, 'estoque.ver', 'vendas.lancar');
    const product = getProduct(db, Number(ctx.query.product_id), { withTiers: false });
    const key = variantKey(product, normalizeVariant(product, ctx.query));
    return { variant_key: key, qty: currentQty(db, product.id, key), policy: product.stock_policy || getSettings(db).politica_estoque };
  });

  r.get('/api/estoque/movimentos', (ctx) => {
    need(ctx, 'estoque.ver');
    const where = [];
    const args = [];
    if (ctx.query.produto) { where.push('m.product_id = ?'); args.push(Number(ctx.query.produto)); }
    if (ctx.query.tipo && MOVE_TYPES[ctx.query.tipo]) { where.push('m.type = ?'); args.push(ctx.query.tipo); }
    const tz = getSettings(db).fuso_horario;
    if (ctx.query.de || ctx.query.ate) {
      const p = periodUtc(ctx.query.de || '2000-01-01', ctx.query.ate || localDate(Date.now(), tz), tz);
      if (p) { where.push('m.at >= ? AND m.at < ?'); args.push(p.from, p.to); }
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const page = Math.max(1, Number(ctx.query.page) || 1);
    const size = 50;
    const total = db.prepare(`SELECT COUNT(*) AS n FROM stock_movements m ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT m.*, p.code, p.name, u.name AS user_name, o.number AS order_number FROM stock_movements m
      JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.user_id
      LEFT JOIN orders o ON m.ref_type = 'pedido' AND o.id = m.ref_id ${w} ORDER BY m.at DESC, m.id DESC LIMIT ? OFFSET ?`)
      .all(...args, size, (page - 1) * size).map((m) => ({ ...m, type_label: MOVE_TYPES[m.type] }));
    return { total, page, size, rows, types: MOVE_TYPES };
  });

  r.post('/api/estoque/movimentos', (ctx) => {
    need(ctx, 'estoque.movimentar');
    if (['venda', 'estorno_venda'].includes(ctx.body.type)) throw bad('Saídas por venda são lançadas automaticamente pelos pedidos.');
    return tx(db, () => {
      const res = manualMove(db, {
        productId: Number(ctx.body.product_id), variant: ctx.body, quantity: ctx.body.quantity, type: ctx.body.type,
        reason: ctx.body.reason, document: ctx.body.document, userId: ctx.user.id, mode: ctx.body.mode,
      });
      auditCtx(db, ctx, 'estoque_movimentado', 'estoque', res.item_id, { tipo: ctx.body.type, quantidade: Number(ctx.body.quantity), saldo: res.qty_after, documento: ctx.body.document || null });
      return res;
    });
  });

  // Importação/ajuste em lote por planilha. Sem "aplicar", só valida e mostra a prévia.
  r.post('/api/estoque/lote', (ctx) => {
    need(ctx, 'estoque.movimentar');
    if (!ctx.user.perms.includes('estoque.configurar')) throw forbidden('A importação em lote exige também a permissão de definir níveis de estoque.');
    const documento = String(ctx.body.documento || 'Planilha de estoque').slice(0, 120);
    if (!ctx.body.aplicar) return importStockCsv(db, ctx.body.csv, ctx.user.id, { apply: false, document: documento });
    return tx(db, () => {
      const r2 = importStockCsv(db, ctx.body.csv, ctx.user.id, { apply: true, document: documento });
      if (r2.aplicado) auditCtx(db, ctx, 'estoque_lote_importado', 'estoque', null, { documento, saldos: r2.alteracoes_saldo, niveis: r2.alteracoes_niveis, linhas: r2.linhas });
      return r2;
    });
  });

  r.post('/api/estoque/niveis', (ctx) => {
    need(ctx, 'estoque.configurar');
    return tx(db, () => {
      const id = setLevels(db, { productId: Number(ctx.body.product_id), variant: ctx.body, min: ctx.body.min, recommended: ctx.body.recommended });
      auditCtx(db, ctx, 'estoque_niveis', 'estoque', id, { minimo: ctx.body.min, recomendado: ctx.body.recommended });
      return { ok: true };
    });
  });

  r.put('/api/estoque/produto/:id', (ctx) => {
    need(ctx, 'estoque.configurar');
    const id = Number(ctx.params.id);
    const p = getProduct(db, id, { withTiers: false });
    const n = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    const min = n(ctx.body.default_min), rec = n(ctx.body.default_recommended);
    for (const v of [min, rec]) if (v !== null && (!Number.isInteger(v) || v < 0)) throw bad('Níveis devem ser inteiros não negativos.');
    if (min !== null && rec !== null && rec < min) throw bad('O recomendado deve ser maior ou igual ao mínimo.');
    const pol = ['bloquear', 'avisar', 'permitir'].includes(ctx.body.stock_policy) ? ctx.body.stock_policy : null;
    db.prepare('UPDATE products SET default_min = ?, default_recommended = ?, stock_policy = ?, updated_at = ?, updated_by = ? WHERE id = ?')
      .run(min, rec, pol, nowIso(), ctx.user.id, id);
    auditCtx(db, ctx, 'estoque_regras_produto', 'produto', id, { de: { min: p.default_min, rec: p.default_recommended, politica: p.stock_policy }, para: { min, rec, politica: pol } });
    return { ok: true };
  });

  r.get('/api/estoque/analise', (ctx) => {
    need(ctx, 'estoque.analise');
    const tz = getSettings(db).fuso_horario;
    const ate = ctx.query.ate || localDate(Date.now(), tz);
    const de = ctx.query.de || addDays(ate, -29);
    return stockAnalysis(db, de, ate, Math.min(365, Math.max(1, Number(ctx.query.horizonte) || 30)));
  });

  // ---------------- Financeiro e análises ----------------
  r.get('/api/financeiro/resumo', (ctx) => {
    need(ctx, 'financeiro.ver');
    const tz = getSettings(db).fuso_horario;
    const ate = ctx.query.ate || localDate(Date.now(), tz);
    return financialSummary(db, ctx.query.de || ate.slice(0, 8) + '01', ate);
  });

  r.get('/api/financeiro/semanal', (ctx) => { need(ctx, 'financeiro.ver'); return weeklyByCustomer(db, ctx.query.fim); });

  r.get('/api/analise/clientes', (ctx) => {
    need(ctx, 'analise.clientes');
    return customersAnalysis(db, { onlyInactive: ctx.query.inativos === '1' });
  });

  // ---------------- Exportações (CSV) ----------------
  r.get('/api/export/:tipo', (ctx) => {
    const tipo = ctx.params.tipo;
    const tz = getSettings(db).fuso_horario;
    const ate = ctx.query.ate || localDate(Date.now(), tz);
    const de = ctx.query.de || ate.slice(0, 8) + '01';
    const p = periodUtc(de, ate, tz);
    if (!p) throw bad('Período inválido.');
    const dt = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: tz }) : '');
    let body;
    if (tipo === 'vendas') {
      need(ctx, 'relatorios.exportar');
      const rows = listOrders(db, { from: p.from, to: p.to, size: 200000 }).rows;
      body = csv(rows, [['Pedido', 'number'], ['Origem', 'origin'], ['Data do pedido', (r) => dt(r.created_at)], ['Situação', 'status_label'],
        ['Cliente', 'customer_code'], ['Empresa', 'customer_name'], ['Vendedor', 'seller_name'], ['Lentes', 'lenses_count'],
        ['Total', (r) => money(r.total_cents)], ['Recebido', (r) => money(r.received_cents)], ['Anotado em conta', (r) => money(r.on_account_cents)], ['Em aberto', (r) => money(r.due_cents)]]);
    } else if (tipo === 'itens') {
      need(ctx, 'relatorios.exportar');
      const rows = db.prepare(`SELECT i.*, o.number, o.created_at, o.status FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.created_at >= ? AND o.created_at < ? AND o.status NOT IN ('rascunho','cancelado') ORDER BY o.created_at, i.line_no`).all(p.from, p.to);
      body = csv(rows, [['Pedido', 'number'], ['Data', (r) => dt(r.created_at)], ['Situação', (r) => STATUS[r.status]], ['Código', 'product_code'], ['Produto', 'product_name'],
        ['Grau', 'variant_desc'], ['Faixa', 'tier_label'], ['Estendido', (r) => (r.is_extended ? 'sim' : 'não')], ['Unidade', 'unit'], ['Quantidade', 'quantity'],
        ['Lentes/unid. baixadas', 'stock_units'], ['Preço unitário', (r) => money(r.unit_price_cents)], ['Preço tabela', (r) => money(r.table_price_cents)], ['Total', (r) => money(r.line_total_cents)]]);
    } else if (tipo === 'estoque') {
      need(ctx, 'estoque.ver');
      // Mesmo formato aceito pela importação em lote: edite saldo/minimo/recomendado e reimporte.
      body = csv(listItems(db, { productId: ctx.query.produto }), [['produto_id', 'product_id'], ['codigo', 'code'], ['produto', 'name'], ['variacao', 'variant_key'], ['grau', 'variant_desc'],
        ['saldo', 'qty'], ['minimo', 'min_own'], ['recomendado', 'recommended_own'], ['minimo_efetivo', 'min'], ['recomendado_efetivo', 'recommended'], ['falta_p_recomendado', 'missing_to_recommended'], ['situacao', 'status']]);
    } else if (tipo === 'estoque-modelo') {
      need(ctx, 'estoque.ver');
      const product = getProduct(db, Number(ctx.query.produto));
      const items = new Map(listItems(db, { productId: product.id }).map((x) => [x.variant_key, x]));
      const rows = allVariants(product, getSettings(db).grade_passo).map((v) => {
        const key = variantKey(product, v);
        const it = items.get(key);
        return { product_id: product.id, code: product.code, name: product.name, variant_key: key, variant_desc: describeVariant(product, v) || 'único',
          faixa: v.tier?.label, qty: it?.qty ?? 0, min_own: it?.min_own ?? '', recommended_own: it?.recommended_own ?? '' };
      });
      body = csv(rows, [['produto_id', 'product_id'], ['codigo', 'code'], ['produto', 'name'], ['variacao', 'variant_key'], ['grau', 'variant_desc'], ['faixa', 'faixa'],
        ['saldo', 'qty'], ['minimo', 'min_own'], ['recomendado', 'recommended_own']]);
    } else if (tipo === 'movimentos') {
      need(ctx, 'estoque.ver');
      const rows = db.prepare(`SELECT m.*, pr.code, pr.name, u.name AS user_name FROM stock_movements m JOIN products pr ON pr.id = m.product_id
        LEFT JOIN users u ON u.id = m.user_id WHERE m.at >= ? AND m.at < ? ORDER BY m.at`).all(p.from, p.to);
      body = csv(rows, [['Data', (r) => dt(r.at)], ['Tipo', (r) => MOVE_TYPES[r.type]], ['Código', 'code'], ['Produto', 'name'], ['Variação', 'variant_key'],
        ['Quantidade', 'delta'], ['Saldo após', 'qty_after'], ['Motivo', 'reason'], ['Documento', 'document'], ['Usuário', 'user_name']]);
    } else if (tipo === 'clientes-analise') {
      need(ctx, 'analise.clientes');
      need(ctx, 'relatorios.exportar');
      body = csv(customersAnalysis(db).customers, [['Código', 'code'], ['Empresa', 'company_name'], ['Última compra', (r) => dt(r.last_purchase_at)],
        ['Dias sem comprar', 'days_since_last'], ['Alerta inatividade', (r) => (r.inactive_alert ? 'sim' : 'não')], ['Compras no período', 'purchases_in_period'],
        ['Frequência (compras/mês)', 'frequency_per_month'], ['Intervalo médio (dias)', 'avg_interval_days'], ['Total no mês', (r) => money(r.month_total_cents)],
        ['Ticket médio', (r) => money(r.avg_ticket_cents)], ['Média mensal', (r) => money(r.monthly_avg_cents)], ['Nível', (r) => r.classification.nivel || r.classification.motivo]]);
    } else if (tipo === 'financeiro') {
      need(ctx, 'relatorios.financeiros');
      const rows = db.prepare(`SELECT pay.*, o.number, o.created_at AS order_created_at, c.code, c.company_name, u.name AS user_name FROM payments pay
        LEFT JOIN orders o ON o.id = pay.order_id LEFT JOIN customers c ON c.id = pay.customer_id LEFT JOIN users u ON u.id = pay.user_id
        WHERE pay.received_at >= ? AND pay.received_at < ? ORDER BY pay.received_at`).all(p.from, p.to);
      body = csv(rows, [['Data do pagamento', (r) => dt(r.received_at)], ['Tipo', (r) => (r.kind === 'conta' ? 'Pagamento de conta' : 'Pagamento de pedido')],
        ['Meio', (r) => METHODS[r.method]], ['Entra no caixa', (r) => (r.method === 'conta' ? 'não (anotado)' : 'sim')], ['Valor', (r) => money(r.amount_cents)],
        ['Pedido', 'number'], ['Data original do pedido', (r) => dt(r.order_created_at)], ['Cliente', 'code'], ['Empresa', 'company_name'], ['Usuário', 'user_name'], ['Observação', 'note']]);
    } else if (tipo === 'contas') {
      need(ctx, 'relatorios.financeiros');
      const rows = db.prepare('SELECT id, code, company_name, credit_allowed FROM customers ORDER BY company_name').all().map((c) => ({ ...c, ...accountBalance(db, c.id) }));
      body = csv(rows, [['Código', 'code'], ['Empresa', 'company_name'], ['Conta liberada', (r) => (r.credit_allowed ? 'sim' : 'não')], ['Total anotado', (r) => money(r.charged_cents)], ['Total pago', (r) => money(r.paid_cents)], ['Saldo em aberto', (r) => money(r.balance_cents)]]);
    } else if (tipo === 'fechamentos') {
      need(ctx, 'relatorios.financeiros');
      body = csv(listClosures(db), [['Nº', 'id'], ['Início', (r) => dt(r.period_start)], ['Fim', (r) => dt(r.period_end)], ['Fechado por', 'closed_by_name'], ['Autorizado por', 'authorized_by_name'],
        ['Esperado', (r) => money(r.summary.total_esperado)], ['Conferido', (r) => money(r.summary.total_conferido)], ['Diferença', (r) => money(r.summary.diferenca_total)],
        ['Anotado em conta', (r) => money(r.summary.anotado_em_conta)], ['Observações', 'notes']]);
    } else throw notFound('Relatório desconhecido.');
    auditCtx(db, ctx, 'relatorio_exportado', 'relatorio', null, { tipo, de, ate });
    return { __raw: true, body, contentType: 'text/csv; charset=utf-8', headers: { 'Content-Disposition': `attachment; filename="optiprime-${tipo}-${de}-a-${ate}.csv"` } };
  });

  // ---------------- Administração ----------------
  r.get('/api/permissoes', (ctx) => {
    need(ctx, 'usuarios.gerir', 'permissoes.gerir');
    return { perms: PERMS, roles: ROLES, defaults: ROLE_DEFAULTS, restricted: [...RESTRICTED], ceo_only: [...CEO_ONLY] };
  });

  function canManageRole(ctx, role) {
    if (ADMIN_ROLES.has(role)) return ctx.user.perms.includes('usuarios.gerir_admin');
    return ctx.user.perms.includes('usuarios.gerir');
  }

  r.get('/api/usuarios', (ctx) => {
    need(ctx, 'usuarios.gerir');
    return db.prepare('SELECT id, username, name, role, active, must_change_password, locked_until, created_at, updated_at FROM users ORDER BY active DESC, role, name').all()
      .map((u) => ({
        ...u, perms: effectivePerms(db, u),
        overrides: db.prepare('SELECT perm, granted FROM user_permissions WHERE user_id = ?').all(u.id),
        can_manage: canManageRole(ctx, u.role),
        last_login: db.prepare("SELECT MAX(at) AS at FROM audit_log WHERE action = 'login' AND actor_id = ?").get(u.id).at,
      }));
  });

  r.post('/api/usuarios', (ctx) => {
    need(ctx, 'usuarios.gerir');
    const username = String(ctx.body.username || '').trim().toLowerCase();
    const name = String(ctx.body.name || '').trim();
    const role = ctx.body.role;
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw bad('Usuário: 3 a 40 caracteres (letras minúsculas, números, ponto, hífen).');
    if (!name) throw bad('Informe o nome.');
    if (!ROLES[role]) throw bad('Perfil inválido.');
    if (!canManageRole(ctx, role)) throw forbidden('Somente o CEO cria gerentes e CEO.');
    if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) throw bad('Este usuário já existe.');
    return tx(db, () => {
      const res = db.prepare('INSERT INTO users(username, name, role, active, must_change_password, created_at, created_by) VALUES (?, ?, ?, 1, 1, ?, ?)')
        .run(username, name, role, nowIso(), ctx.user.id);
      const id = Number(res.lastInsertRowid);
      const code = createResetToken(db, 'user', id, ctx.user.id, 72);
      auditCtx(db, ctx, 'usuario_criado', 'usuario', id, { usuario: username, perfil: role });
      return { id, activation_code: code, expires_hours: 72 };
    });
  });

  r.put('/api/usuarios/:id', (ctx) => {
    need(ctx, 'usuarios.gerir');
    const id = Number(ctx.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('Usuário não encontrado.');
    if (!canManageRole(ctx, u.role)) throw forbidden('Somente o CEO altera gerentes e CEO.');
    const role = ctx.body.role || u.role;
    if (!ROLES[role] || !canManageRole(ctx, role)) throw forbidden('Perfil não permitido.');
    const active = ctx.body.active === undefined ? u.active : (ctx.body.active ? 1 : 0);
    if (id === ctx.user.id && (!active || role !== u.role)) throw bad('Você não pode desativar nem mudar o próprio perfil.');
    if (u.role === 'ceo' && (role !== 'ceo' || !active)) {
      const others = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ceo' AND active = 1 AND id != ?").get(id).n;
      if (!others) throw bad('É preciso manter ao menos um CEO ativo.');
    }
    const name = String(ctx.body.name || u.name).trim();
    return tx(db, () => {
      db.prepare('UPDATE users SET name = ?, role = ?, active = ?, updated_at = ?, updated_by = ? WHERE id = ?').run(name, role, active, nowIso(), ctx.user.id, id);
      if (!active || role !== u.role) revokeAllFor(db, 'staff', id);
      auditCtx(db, ctx, 'usuario_editado', 'usuario', id, { de: { nome: u.name, perfil: u.role, ativo: u.active }, para: { nome: name, perfil: role, ativo: active } });
      return { ok: true };
    });
  });

  r.post('/api/usuarios/:id/redefinir', (ctx) => {
    need(ctx, 'usuarios.gerir');
    const id = Number(ctx.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('Usuário não encontrado.');
    if (!canManageRole(ctx, u.role)) throw forbidden('Somente o CEO redefine senhas de gerentes e CEO.');
    return tx(db, () => {
      const code = createResetToken(db, 'user', id, ctx.user.id, 24);
      db.prepare('UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE id = ?').run(id);
      revokeAllFor(db, 'staff', id);
      auditCtx(db, ctx, 'senha_redefinicao_gerada', 'usuario', id);
      return { activation_code: code, expires_hours: 24 };
    });
  });

  r.post('/api/usuarios/:id/encerrar-sessoes', (ctx) => {
    need(ctx, 'usuarios.gerir');
    const id = Number(ctx.params.id);
    const u = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('Usuário não encontrado.');
    if (!canManageRole(ctx, u.role)) throw forbidden();
    revokeAllFor(db, 'staff', id);
    auditCtx(db, ctx, 'sessoes_encerradas', 'usuario', id);
    return { ok: true };
  });

  r.put('/api/usuarios/:id/permissoes', (ctx) => {
    need(ctx, 'permissoes.gerir');
    const id = Number(ctx.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('Usuário não encontrado.');
    if (id === ctx.user.id) throw bad('Você não pode alterar as próprias permissões.');
    if (ADMIN_ROLES.has(u.role) && ctx.user.role !== 'ceo') throw forbidden('Somente o CEO ajusta permissões de gerentes.');
    const changes = ctx.body.overrides || {};
    return tx(db, () => {
      const log = {};
      for (const [perm, val] of Object.entries(changes)) {
        if (!PERMS[perm]) throw bad(`Permissão desconhecida: ${perm}`);
        if (val === null) {
          db.prepare('DELETE FROM user_permissions WHERE user_id = ? AND perm = ?').run(id, perm);
        } else {
          if (val && !canHoldPerm(u.role, perm)) throw forbidden(`O perfil ${ROLES[u.role]} não pode receber "${PERMS[perm]}".`);
          // Gerente só concede o que ele mesmo tem.
          if (val && !ctx.user.perms.includes(perm)) throw forbidden(`Você não pode conceder "${PERMS[perm]}".`);
          db.prepare(`INSERT INTO user_permissions(user_id, perm, granted, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, perm) DO UPDATE SET granted = excluded.granted, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
            .run(id, perm, val ? 1 : 0, nowIso(), ctx.user.id);
        }
        log[perm] = val;
      }
      auditCtx(db, ctx, 'permissoes_alteradas', 'usuario', id, log);
      return { perms: effectivePerms(db, u) };
    });
  });

  r.get('/api/config', (ctx) => {
    need(ctx, 'config.loja', 'config.sistema');
    return { values: getSettings(db), defaults: DEFAULT_SETTINGS, scope: SETTING_SCOPE };
  });

  r.put('/api/config', (ctx) => {
    need(ctx, 'config.loja', 'config.sistema');
    const vals = ctx.body.values || {};
    const cur = getSettings(db);
    return tx(db, () => {
      const log = {};
      for (const [k, v] of Object.entries(vals)) {
        const scope = SETTING_SCOPE[k];
        if (!scope) throw bad(`Configuração desconhecida: ${k}`);
        if (JSON.stringify(cur[k]) === JSON.stringify(v)) continue;
        if (!ctx.user.perms.includes(scope)) throw forbidden(`Somente o CEO altera "${k}".`);
        validateSetting(k, v);
        setSetting(db, k, v, ctx.user.id);
        log[k] = { de: cur[k], para: v };
      }
      auditCtx(db, ctx, 'configuracao_alterada', 'config', null, log);
      return { ok: true };
    });
  });

  r.get('/api/auditoria', (ctx) => {
    need(ctx, 'auditoria.ver');
    const page = Math.max(1, Number(ctx.query.page) || 1);
    const size = 50;
    const where = [];
    const args = [];
    if (ctx.query.acao) { where.push('action LIKE ?'); args.push(`%${ctx.query.acao}%`); }
    if (ctx.query.usuario) { where.push('actor_name LIKE ?'); args.push(`%${ctx.query.usuario}%`); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_log ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT * FROM audit_log ${w} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
    return { total, page, size, rows };
  });

  r.get('/api/pendencias', (ctx) => { need(ctx, 'produtos.ver'); return listPendencias(db); });

  return createHandler({
    router: r, authenticate, name: 'loja',
    staticRoots: [
      { prefix: '/shared/', dir: path.join(ROOT, 'public', 'shared') },
      { prefix: '/', dir: path.join(ROOT, 'public', 'interno') },
    ],
    spaFallback: path.join(ROOT, 'public', 'interno', 'index.html'),
  });
}

function validateSetting(k, v) {
  const isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  switch (k) {
    case 'fuso_horario':
      try { new Intl.DateTimeFormat('pt-BR', { timeZone: v }); } catch { throw bad('Fuso horário inválido (use o formato IANA, ex.: America/Fortaleza).'); }
      break;
    case 'moeda': if (v !== 'BRL') throw bad('Somente BRL está disponível nesta versão.'); break;
    case 'grade_passo': if (![0.125, 0.25, 0.5].includes(v)) throw bad('Passo da grade: 0,125, 0,25 ou 0,5.'); break;
    case 'preco_tabela_base': if (!['peca', 'par'].includes(v)) throw bad('Base de preço inválida.'); break;
    case 'politica_estoque': if (!['bloquear', 'avisar', 'permitir'].includes(v)) throw bad('Política de estoque inválida.'); break;
    case 'inatividade_meses': if (!isInt(v, 1, 24)) throw bad('Inatividade: de 1 a 24 meses.'); break;
    case 'janela_analise_dias': if (!isInt(v, 30, 1095)) throw bad('Janela de análise: de 30 a 1095 dias.'); break;
    case 'classificacao_base': if (!['media_mensal', 'total_mes'].includes(v)) throw bad('Base de classificação inválida.'); break;
    case 'semana_fim_dia': if (!isInt(v, 0, 6)) throw bad('Dia inválido.'); break;
    case 'sessao_horas': if (!isInt(v, 1, 72)) throw bad('Sessão: de 1 a 72 horas.'); break;
    case 'sessao_inatividade_min': if (!isInt(v, 5, 1440)) throw bad('Inatividade da sessão: de 5 a 1440 minutos.'); break;
    case 'tentativas_login': if (!isInt(v, 3, 20)) throw bad('Tentativas: de 3 a 20.'); break;
    case 'bloqueio_min': if (!isInt(v, 1, 1440)) throw bad('Bloqueio: de 1 a 1440 minutos.'); break;
    case 'classificacao_niveis': {
      if (!Array.isArray(v)) throw bad('Níveis inválidos.');
      const names = new Set();
      const mins = new Set();
      for (const t of v) {
        if (!t || !String(t.nome || '').trim()) throw bad('Cada nível precisa de um nome.');
        if (!Number.isInteger(t.minimo_centavos) || t.minimo_centavos < 0) throw bad(`Nível "${t.nome}": valor mínimo inválido.`);
        if (names.has(t.nome)) throw bad(`Nível repetido: ${t.nome}.`);
        if (mins.has(t.minimo_centavos)) throw bad('Dois níveis não podem ter o mesmo valor mínimo.');
        names.add(t.nome); mins.add(t.minimo_centavos);
      }
      break;
    }
    default:
      if (['grade_passo_confirmado', 'preco_tabela_base_confirmado', 'mostrar_precos_site', 'site_pedidos_ativo'].includes(k) && typeof v !== 'boolean') throw bad('Valor inválido.');
      if (['loja_nome', 'loja_contato', 'localidade'].includes(k) && (typeof v !== 'string' || v.length > 300)) throw bad('Texto inválido.');
  }
}
