import path from 'node:path';
import { Router, createHandler, bad, forbidden, HttpError, cookieHeader } from './http.js';
import { tx, nowIso, ROOT } from './db.js';
import {
  hashPassword, verifyPassword, passwordPolicy, createSession, readSession, revokeSession, revokeAllFor,
  audit, ipRateLimited, consumeResetToken, sha256,
} from './auth.js';
import { getSettings } from './settings.js';
import { listCategories, searchProducts, publicProduct } from './services/catalog.js';
import { createOrder, getOrderFull, cancelOrder, STATUS } from './services/orders.js';
import { servePackaging } from './services/packaging.js';

const COOKIE = 'op_cliente';
const loginFails = new Map();

// Site de pedidos: processo e porta separados do sistema interno. Só existem aqui rotas de
// cliente; nenhuma rota administrativa, financeira ou de estoque é registrada neste servidor.
export function createCustomerApp(db, { demo, secureCookies }) {
  const r = new Router();

  async function authenticate(ctx) {
    ctx.customer = null;
    const s = readSession(db, 'customer', ctx.cookies[COOKIE]);
    if (!s) return;
    const c = db.prepare('SELECT id, code, company_name, contact_name, email, phone, active, portal_enabled FROM customers WHERE id = ?').get(s.subject_id);
    if (c && c.active && c.portal_enabled) ctx.customer = c;
  }

  const need = (ctx) => {
    if (!ctx.customer) throw new HttpError(401, 'Entre com o código do cliente e a senha.');
  };
  const actor = (ctx) => ({ type: 'customer', id: ctx.customer.id, name: `${ctx.customer.code} — ${ctx.customer.company_name}`, perms: [] });

  r.post('/api/login', (ctx) => {
    if (ipRateLimited(ctx.ip)) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const st = getSettings(db);
    const codigo = String(ctx.body.codigo || '').trim();
    // Bloqueio por código + dispositivo (IP), contado também para códigos inexistentes: não revela
    // se o código existe e impede que alguém bloqueie de propósito o acesso de outra ótica.
    const key = `${codigo.toLowerCase()}|${ctx.ip}`;
    const f = loginFails.get(key);
    if (f && f.until > Date.now()) throw new HttpError(429, 'Muitas tentativas a partir deste dispositivo. Aguarde alguns minutos.');
    const c = db.prepare('SELECT * FROM customers WHERE code = ? COLLATE NOCASE').get(codigo);
    const ok = verifyPassword(String(ctx.body.senha || ''), c?.portal_password_hash);
    if (!c || !ok || !c.active || !c.portal_enabled) {
      const n = (f && f.until <= Date.now() && f.until ? 0 : f?.n || 0) + 1;
      loginFails.set(key, { n: n >= st.tentativas_login ? 0 : n, until: n >= st.tentativas_login ? Date.now() + st.bloqueio_min * 60e3 : 0 });
      throw new HttpError(401, 'Código do cliente ou senha incorretos.');
    }
    loginFails.delete(key);
    const { token } = createSession(db, 'customer', c.id, ctx.ip);
    ctx.headers['Set-Cookie'] = cookieHeader(COOKIE, token, { secure: secureCookies });
    audit(db, { type: 'cliente', id: c.id, name: c.code }, 'login_site', 'cliente', c.id, null, ctx.ip);
    return { ok: true };
  });

  r.post('/api/ativar', (ctx) => {
    if (ipRateLimited(ctx.ip)) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const c = db.prepare('SELECT * FROM customers WHERE code = ? COLLATE NOCASE').get(String(ctx.body.codigo || '').trim());
    if (!c || !c.active || !c.portal_enabled) throw bad('Código de ativação inválido ou expirado.');
    const err = passwordPolicy(ctx.body.nova);
    if (err) throw bad(err);
    return tx(db, () => {
      if (!consumeResetToken(db, 'customer', c.id, ctx.body.ativacao)) throw bad('Código de ativação inválido ou expirado.');
      db.prepare('UPDATE customers SET portal_password_hash = ?, portal_failed_attempts = 0, portal_locked_until = NULL WHERE id = ?')
        .run(hashPassword(ctx.body.nova), c.id);
      revokeAllFor(db, 'customer', c.id);
      audit(db, { type: 'cliente', id: c.id, name: c.code }, 'senha_site_definida', 'cliente', c.id, null, ctx.ip);
      return { ok: true };
    });
  });

  r.post('/api/logout', (ctx) => {
    revokeSession(db, ctx.cookies[COOKIE]);
    ctx.headers['Set-Cookie'] = cookieHeader(COOKIE, '', { maxAge: 0, secure: secureCookies });
    return { ok: true };
  });

  r.get('/api/me', (ctx) => {
    const st = getSettings(db);
    return {
      customer: ctx.customer ? { code: ctx.customer.code, company_name: ctx.customer.company_name, contact_name: ctx.customer.contact_name } : null,
      demo, loja: { nome: st.loja_nome, contato: st.loja_contato }, pedidos_ativos: st.site_pedidos_ativo,
      grade_passo: st.grade_passo, mostrar_precos: st.mostrar_precos_site,
    };
  });

  // Vitrine pública (sem login): linhas, produtos e faixas de grau. Não inclui preços,
  // estoque nem nenhum dado interno.
  r.get('/api/vitrine', () => {
    const st = getSettings(db);
    const cats = listCategories(db);
    const prods = searchProducts(db, {});
    const all = prods.flatMap((p) => p.tiers.filter((t) => t.active));
    const ext = (k, fn) => { const v = all.map((t) => t[k]).filter((x) => x !== null && x !== undefined); return v.length ? fn(...v) : null; };
    return {
      loja: { nome: st.loja_nome, contato: st.loja_contato },
      resumo: {
        produtos: prods.length, linhas: cats.filter((c) => prods.some((p) => p.category_slug === c.slug)).length,
        indices: [...new Set(prods.map((p) => p.lens_index).filter((x) => x && /^\d/.test(x)))].sort(),
        esf_max: ext('esf_max', Math.max), esf_min: ext('esf_min', Math.min), cil_min: ext('cil_min', Math.min), add_max: ext('add_max', Math.max),
      },
      linhas: cats.map((c) => ({
        slug: c.slug, nome: c.name,
        produtos: prods.filter((p) => p.category_slug === c.slug).map((p) => {
          const pub = publicProduct(p, false);
          return { id: pub.id, nome: pub.name, codigo: pub.code, indice: pub.lens_index, dims: pub.dims, unidade: pub.unit_kind, faixas: pub.tiers.map(({ price_cents, price_pair_cents, ...t }) => t) };
        }),
      })).filter((l) => l.produtos.length),
    };
  });

  r.post('/api/me/senha', (ctx) => {
    need(ctx);
    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(ctx.customer.id);
    if (!verifyPassword(String(ctx.body.atual || ''), c.portal_password_hash)) throw bad('Senha atual incorreta.');
    const err = passwordPolicy(ctx.body.nova);
    if (err) throw bad(err);
    db.prepare('UPDATE customers SET portal_password_hash = ? WHERE id = ?').run(hashPassword(ctx.body.nova), c.id);
    db.prepare(`UPDATE sessions SET revoked_at = ? WHERE kind = 'customer' AND subject_id = ? AND token_hash != ? AND revoked_at IS NULL`)
      .run(nowIso(), c.id, sha256(ctx.cookies[COOKIE] || ''));
    audit(db, { type: 'cliente', id: c.id, name: c.code }, 'senha_site_alterada', 'cliente', c.id, null, ctx.ip);
    return { ok: true };
  });

  r.get('/api/catalogo', (ctx) => {
    need(ctx);
    const st = getSettings(db);
    return {
      categorias: listCategories(db),
      produtos: searchProducts(db, { q: ctx.query.q, category: ctx.query.categoria }).map((p) => publicProduct(p, st.mostrar_precos_site)),
    };
  });

  r.get('/api/embalagem/:id', (ctx) => {
    need(ctx);
    const p = db.prepare("SELECT status FROM products WHERE id = ?").get(Number(ctx.params.id));
    if (!p || p.status !== 'ativo') throw forbidden();
    return servePackaging(db, ctx.params.id);
  });

  r.post('/api/pedidos', (ctx) => {
    need(ctx);
    const st = getSettings(db);
    if (!st.site_pedidos_ativo) throw bad('O recebimento de pedidos pelo site está temporariamente suspenso. Fale com a OptiPrime.');
    // O cliente do pedido é sempre o cliente autenticado; qualquer customer_id enviado é ignorado.
    const items = (ctx.body.items || []).map((it) => ({ ...it, unit_price_cents: undefined }));
    return tx(db, () => {
      const id = createOrder(db, actor(ctx), {
        origin: 'site', customer_id: ctx.customer.id, items,
        customer_notes: ctx.body.observacoes,
      });
      audit(db, { type: 'cliente', id: ctx.customer.id, name: ctx.customer.code }, 'pedido_site_criado', 'pedido', id, null, ctx.ip);
      const o = db.prepare('SELECT number FROM orders WHERE id = ?').get(id);
      return { id, number: o.number };
    });
  });

  r.get('/api/pedidos', (ctx) => {
    need(ctx);
    return db.prepare(`SELECT id, number, status, created_at, total_cents, lenses_count FROM orders
      WHERE customer_id = ? AND origin IN ('site','balcao') AND status != 'rascunho' ORDER BY created_at DESC LIMIT 200`)
      .all(ctx.customer.id).map((o) => ({ ...o, status_label: STATUS[o.status] }));
  });

  r.get('/api/pedidos/:id', (ctx) => {
    need(ctx);
    const o = db.prepare('SELECT customer_id, status FROM orders WHERE id = ?').get(Number(ctx.params.id));
    // Mesmo erro para "não existe" e "é de outro cliente", para não revelar pedidos alheios.
    if (!o || o.customer_id !== ctx.customer.id || o.status === 'rascunho') throw new HttpError(404, 'Pedido não encontrado.');
    return getOrderFull(db, ctx.params.id, { forCustomer: true });
  });

  r.post('/api/pedidos/:id/cancelar', (ctx) => {
    need(ctx);
    const o = db.prepare('SELECT customer_id FROM orders WHERE id = ?').get(Number(ctx.params.id));
    if (!o || o.customer_id !== ctx.customer.id) throw new HttpError(404, 'Pedido não encontrado.');
    tx(db, () => cancelOrder(db, actor(ctx), Number(ctx.params.id), String(ctx.body.motivo || 'Cancelado pelo cliente no site')));
    return { ok: true, at: nowIso() };
  });

  return createHandler({
    router: r, authenticate, name: 'site',
    staticRoots: [
      { prefix: '/shared/', dir: path.join(ROOT, 'public', 'shared') },
      { prefix: '/', dir: path.join(ROOT, 'public', 'site') },
    ],
    spaFallback: path.join(ROOT, 'public', 'site', 'index.html'),
  });
}
