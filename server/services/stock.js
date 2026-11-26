import { nowIso } from '../db.js';
import { bad } from '../http.js';
import { getSettings } from '../settings.js';
import { variantKey, normalizeVariant, validateVariant, describeVariant } from '../../public/shared/grade.js';
import { getProduct } from './catalog.js';

export const MOVE_TYPES = {
  inicial: 'Estoque inicial',
  entrada: 'Entrada (compra/novo produto)',
  reposicao: 'Reposição',
  ajuste: 'Ajuste de inventário',
  devolucao: 'Devolução de cliente',
  perda: 'Perda / avaria',
  venda: 'Saída por venda',
  estorno_venda: 'Estorno de venda',
};

export function stockPolicy(db, product) {
  return product.stock_policy || getSettings(db).politica_estoque;
}

export function getOrCreateItem(db, product, variant) {
  const v = normalizeVariant(product, variant);
  const key = variantKey(product, v);
  let row = db.prepare('SELECT * FROM stock_items WHERE product_id = ? AND variant_key = ?').get(product.id, key);
  if (!row) {
    const r = db.prepare(`INSERT INTO stock_items(product_id, variant_key, esf, cil, "add", base, side, qty, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`).run(product.id, key, v.esf ?? null, v.cil ?? null, v.add ?? null, v.base ?? null, v.side ?? null, nowIso());
    row = db.prepare('SELECT * FROM stock_items WHERE id = ?').get(Number(r.lastInsertRowid));
  }
  return row;
}

export function currentQty(db, productId, key) {
  const r = db.prepare('SELECT qty FROM stock_items WHERE product_id = ? AND variant_key = ?').get(productId, key);
  return r ? r.qty : 0;
}

// Aplica uma movimentação rastreável. delta > 0 entra, delta < 0 sai.
export function move(db, { product, variant, delta, type, reason, refType, refId, document, userId }) {
  if (!MOVE_TYPES[type]) throw bad('Tipo de movimentação inválido.');
  if (!Number.isInteger(delta) || delta === 0) throw bad('Quantidade da movimentação inválida.');
  const item = getOrCreateItem(db, product, variant);
  const after = item.qty + delta;
  const at = nowIso();
  db.prepare('UPDATE stock_items SET qty = ?, updated_at = ? WHERE id = ?').run(after, at, item.id);
  db.prepare(`INSERT INTO stock_movements(at, stock_item_id, product_id, variant_key, delta, qty_after, type, reason, ref_type, ref_id, document, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(at, item.id, product.id, item.variant_key, delta, after, type,
    reason || null, refType || null, refId ?? null, document || null, userId ?? null);
  return { item_id: item.id, qty_after: after, variant_key: item.variant_key };
}

// Movimentação manual (entrada, reposição, ajuste...). Valida a variação contra a grade.
export function manualMove(db, { productId, variant, quantity, type, reason, document, userId, mode }) {
  const product = getProduct(db, productId);
  const st = getSettings(db);
  if (product.dims.length) {
    const vr = validateVariant(product, product.tiers, variant, st.grade_passo);
    if (!vr.ok) throw bad(vr.error);
  }
  const q = Number(quantity);
  if (!Number.isInteger(q)) throw bad('Informe uma quantidade inteira.');
  if (!String(reason || '').trim() && (type === 'ajuste' || type === 'perda')) throw bad('Informe o motivo do ajuste.');
  let delta;
  if (type === 'ajuste' && mode === 'definir') {
    // "Definir saldo": calcula a diferença para chegar ao valor contado.
    if (q < 0) throw bad('O saldo contado não pode ser negativo.');
    const key = variantKey(product, normalizeVariant(product, variant));
    delta = q - currentQty(db, product.id, key);
    if (delta === 0) throw bad('O saldo informado já é o saldo atual; nada a ajustar.');
  } else if (type === 'perda') {
    if (q <= 0) throw bad('Informe a quantidade perdida.');
    delta = -q;
  } else if (type === 'ajuste') {
    if (q === 0) throw bad('Informe a quantidade do ajuste (positiva ou negativa).');
    delta = q;
  } else {
    if (q <= 0) throw bad('A quantidade de entrada deve ser positiva.');
    delta = q;
  }
  return move(db, { product, variant, delta, type, reason, document, userId, refType: 'manual' });
}

export function setLevels(db, { productId, variant, min, recommended }) {
  const product = getProduct(db, productId);
  const item = getOrCreateItem(db, product, variant);
  const norm = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const mn = norm(min), rc = norm(recommended);
  for (const v of [mn, rc]) if (v !== null && (!Number.isInteger(v) || v < 0)) throw bad('Níveis devem ser inteiros não negativos.');
  if (mn !== null && rc !== null && rc < mn) throw bad('O nível recomendado deve ser maior ou igual ao mínimo.');
  db.prepare('UPDATE stock_items SET min_qty = ?, recommended_qty = ?, updated_at = ? WHERE id = ?').run(mn, rc, nowIso(), item.id);
  return item.id;
}

// Níveis efetivos: o da variação prevalece sobre o padrão do produto.
export function levelsOf(item, product) {
  const min = item.min_qty ?? product.default_min ?? null;
  const rec = item.recommended_qty ?? product.default_recommended ?? null;
  return { min, rec };
}

export function stockStatus(qty, min) {
  if (qty < 0) return 'negativo';
  if (min === null || min === undefined) return 'sem_minimo';
  if (qty <= min) return 'baixo';
  return 'ok';
}

export function listItems(db, { productId, onlyLow, q } = {}) {
  const where = [];
  const args = [];
  if (productId) { where.push('s.product_id = ?'); args.push(Number(productId)); }
  if (q) { where.push('(p.code LIKE ? OR p.name LIKE ? OR s.variant_key LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = db.prepare(`SELECT s.*, p.code, p.name, p.dims, p.default_min, p.default_recommended, p.status AS product_status
    FROM stock_items s JOIN products p ON p.id = s.product_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY p.sort, s.variant_key`).all(...args);
  const out = rows.map((r) => {
    const product = { id: r.product_id, dims: JSON.parse(r.dims), default_min: r.default_min, default_recommended: r.default_recommended };
    const { min, rec } = levelsOf(r, product);
    return {
      id: r.id, product_id: r.product_id, code: r.code, name: r.name, variant_key: r.variant_key,
      variant_desc: describeVariant(product, r), qty: r.qty, min, recommended: rec,
      min_own: r.min_qty, recommended_own: r.recommended_qty,
      missing_to_recommended: rec === null ? null : Math.max(0, rec - r.qty),
      status: stockStatus(r.qty, min), updated_at: r.updated_at, product_status: r.product_status,
    };
  });
  return onlyLow ? out.filter((x) => x.status === 'baixo' || x.status === 'negativo') : out;
}

// Verifica disponibilidade para uma lista de itens (agrupa a mesma variação).
export function checkAvailability(db, items) {
  const need = new Map();
  for (const it of items) {
    const k = `${it.product_id}#${it.variant_key}`;
    const cur = need.get(k) || { product_id: it.product_id, variant_key: it.variant_key, desc: `${it.product_name}${it.variant_desc ? ' — ' + it.variant_desc : ''}`, needed: 0 };
    cur.needed += it.stock_units;
    need.set(k, cur);
  }
  const shortages = [];
  for (const n of need.values()) {
    const available = currentQty(db, n.product_id, n.variant_key);
    if (available < n.needed) shortages.push({ ...n, available });
  }
  return shortages;
}
