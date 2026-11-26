import { nowIso } from '../db.js';
import { bad, notFound } from '../http.js';
import { DIMS, round2 } from '../../public/shared/grade.js';

export function parseTier(t) {
  return { ...t, base_values: t.base_values ? JSON.parse(t.base_values) : null };
}

export function parseProduct(p) {
  return { ...p, dims: JSON.parse(p.dims || '[]') };
}

export function getProduct(db, id, { withTiers = true } = {}) {
  const p = db.prepare(`SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p
    JOIN categories c ON c.id = p.category_id WHERE p.id = ?`).get(id);
  if (!p) throw notFound('Produto não encontrado.');
  const out = parseProduct(p);
  if (withTiers) out.tiers = getTiers(db, id);
  return out;
}

export function getTiers(db, productId) {
  return db.prepare('SELECT * FROM price_tiers WHERE product_id = ? ORDER BY sort, id').all(productId).map(parseTier);
}

export function listCategories(db) {
  return db.prepare('SELECT * FROM categories ORDER BY sort, id').all();
}

// Busca por código, nome, categoria e grau. "q" pode conter um grau (ex.: -1.25 ou +2,00).
export function searchProducts(db, { q, category, status, includeInactive } = {}) {
  const where = [];
  const args = [];
  if (!includeInactive) where.push("p.status = 'ativo'");
  else if (status) { where.push('p.status = ?'); args.push(status); }
  if (category) { where.push('c.slug = ?'); args.push(category); }
  let grau = null;
  if (q) {
    const m = String(q).trim().replace(',', '.').match(/^([+-]?\d{1,2}(\.\d{1,2})?)$/);
    if (m) grau = round2(Number(m[1]));
    else {
      where.push('(p.code LIKE ? OR p.name LIKE ? OR c.name LIKE ? OR p.lens_index LIKE ?)');
      const like = `%${q}%`;
      args.push(like, like, like, like);
    }
  }
  const rows = db.prepare(`SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p
    JOIN categories c ON c.id = p.category_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY c.sort, p.sort, p.name`).all(...args).map(parseProduct);
  const tiersBy = new Map();
  for (const t of db.prepare('SELECT * FROM price_tiers ORDER BY sort, id').all()) {
    if (!tiersBy.has(t.product_id)) tiersBy.set(t.product_id, []);
    tiersBy.get(t.product_id).push(parseTier(t));
  }
  let out = rows.map((p) => ({ ...p, tiers: tiersBy.get(p.id) || [] }));
  if (grau !== null) {
    // Produtos cuja grade contém o grau em ESF, CIL, ADD ou BASE.
    out = out.filter((p) => p.tiers.some((t) => {
      const inR = (a, b) => a !== null && b !== null && grau >= Math.min(a, b) - 1e-6 && grau <= Math.max(a, b) + 1e-6;
      return inR(t.esf_min, t.esf_max) || inR(t.cil_min, t.cil_max) || inR(t.add_min, t.add_max)
        || (t.base_values || []).some((b) => Math.abs(b - grau) < 1e-6);
    }));
  }
  return out;
}

export function findByCode(db, code) {
  return db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE').get(String(code || '').trim());
}

function numOrNull(v, field) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) throw bad(`Valor inválido em ${field}.`);
  return round2(n);
}

function centsOrNull(v, field) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw bad(`Valor inválido em ${field}.`);
  return n;
}

function intOrNull(v, field) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw bad(`Quantidade inválida em ${field}.`);
  return n;
}

// Cria ou edita produto. Nunca apaga: desativar = status 'inativo'.
export function saveProduct(db, data, userId, canCost) {
  const now = nowIso();
  const name = String(data.name || '').trim();
  if (!name) throw bad('Informe o nome do produto.');
  const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(data.category_id));
  if (!cat) throw bad('Categoria inválida.');
  const dims = (Array.isArray(data.dims) ? data.dims : []).filter((d) => DIMS.includes(d));
  const unitKind = data.unit_kind === 'unidade' ? 'unidade' : 'lente';
  if (unitKind === 'unidade' && dims.length) throw bad('Itens vendidos por unidade não têm grade de grau.');
  const code = String(data.code || '').trim() || null;
  const codeStatus = ['confirmado', 'a_confirmar', 'sem_codigo'].includes(data.code_status) ? data.code_status : (code ? 'confirmado' : 'sem_codigo');
  if (code) {
    const dup = db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE AND id != ?').get(code, Number(data.id || 0));
    if (dup) throw bad(`O código ${code} já está em uso por outro produto.`);
  }
  const status = ['ativo', 'inativo', 'rascunho'].includes(data.status) ? data.status : 'ativo';
  const policy = ['bloquear', 'avisar', 'permitir'].includes(data.stock_policy) ? data.stock_policy : null;
  const fields = {
    code, code_status: codeStatus, code_note: data.code_note ?? null, name,
    category_id: cat.id, lens_index: data.lens_index || null, specification: data.specification || null,
    unit_kind: unitKind, dims: JSON.stringify(dims), packaging_note: data.packaging_note ?? null,
    status, stock_policy: policy,
    default_min: intOrNull(data.default_min, 'mínimo'),
    default_recommended: intOrNull(data.default_recommended, 'recomendado'),
  };
  if (canCost) fields.cost_cents = centsOrNull(data.cost_cents, 'custo');
  let id = Number(data.id || 0);
  if (id) {
    const before = getProduct(db, id);
    if (JSON.stringify(before.dims) !== fields.dims) {
      const withQty = db.prepare('SELECT COUNT(*) AS n FROM stock_items WHERE product_id = ? AND qty != 0').get(id).n;
      if (withQty) throw bad(`Este produto tem saldo em ${withQty} variação(ões). Zere o estoque dele (Estoque › Movimentar › Ajuste) antes de mudar as dimensões da grade.`);
    }
    const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE products SET ${sets}, updated_at = ?, updated_by = ? WHERE id = ?`).run(...Object.values(fields), now, userId, id);
    return { id, before };
  }
  const cols = Object.keys(fields);
  const r = db.prepare(`INSERT INTO products(${cols.join(', ')}, source_ref, created_at, created_by, sort)
    VALUES (${cols.map(() => '?').join(', ')}, ?, ?, ?, (SELECT COALESCE(MAX(sort),0)+1 FROM products))`)
    .run(...Object.values(fields), 'Cadastro manual', now, userId);
  id = Number(r.lastInsertRowid);
  return { id, before: null };
}

// Substitui as faixas de preço. Faixas existentes são editadas pelo id; faixas removidas
// ficam inativas (pedidos antigos continuam apontando para elas).
export function saveTiers(db, productId, tiers, userId) {
  const product = getProduct(db, productId, { withTiers: false });
  const now = nowIso();
  if (!Array.isArray(tiers)) throw bad('Faixas inválidas.');
  const keep = new Set();
  tiers.forEach((t, i) => {
    const row = {
      label: String(t.label || '').trim() || `Faixa ${i + 1}`,
      is_extended: t.is_extended ? 1 : 0,
      esf_min: numOrNull(t.esf_min, 'ESF'), esf_max: numOrNull(t.esf_max, 'ESF'),
      cil_min: numOrNull(t.cil_min, 'CIL'), cil_max: numOrNull(t.cil_max, 'CIL'),
      add_min: numOrNull(t.add_min, 'ADD'), add_max: numOrNull(t.add_max, 'ADD'),
      base_values: Array.isArray(t.base_values) && t.base_values.length ? JSON.stringify(t.base_values.map((b) => numOrNull(b, 'BASE'))) : null,
      price_cents: centsOrNull(t.price_cents, 'preço por peça'),
      price_pair_cents: centsOrNull(t.price_pair_cents, 'preço por par'),
      source_text: t.source_text || null,
      sort: i + 1,
      active: t.active === false || t.active === 0 ? 0 : 1,
    };
    for (const d of ['esf', 'cil', 'add']) {
      if (product.dims.includes(d) && (row[d + '_min'] === null || row[d + '_max'] === null)) {
        throw bad(`Faixa "${row.label}": informe o intervalo de ${d.toUpperCase()}.`);
      }
    }
    if (product.dims.includes('base') && !row.base_values) throw bad(`Faixa "${row.label}": informe as bases.`);
    if (t.id) {
      const exists = db.prepare('SELECT id FROM price_tiers WHERE id = ? AND product_id = ?').get(Number(t.id), productId);
      if (!exists) throw bad('Faixa não pertence ao produto.');
      const sets = Object.keys(row).map((k) => `${k} = ?`).join(', ');
      db.prepare(`UPDATE price_tiers SET ${sets}, updated_at = ?, updated_by = ? WHERE id = ?`).run(...Object.values(row), now, userId, Number(t.id));
      keep.add(Number(t.id));
    } else {
      const cols = Object.keys(row);
      const r = db.prepare(`INSERT INTO price_tiers(product_id, ${cols.join(', ')}, updated_at, updated_by)
        VALUES (?, ${cols.map(() => '?').join(', ')}, ?, ?)`).run(productId, ...Object.values(row), now, userId);
      keep.add(Number(r.lastInsertRowid));
    }
  });
  for (const t of db.prepare('SELECT id FROM price_tiers WHERE product_id = ?').all(productId)) {
    if (!keep.has(t.id)) db.prepare('UPDATE price_tiers SET active = 0, updated_at = ?, updated_by = ? WHERE id = ?').run(now, userId, t.id);
  }
}

// Remove campos internos antes de enviar ao site dos clientes.
export function publicProduct(p, showPrices) {
  return {
    id: p.id, code: p.code_status === 'confirmado' ? p.code : null, name: p.name,
    category_slug: p.category_slug, category_name: p.category_name, lens_index: p.lens_index,
    specification: p.specification, unit_kind: p.unit_kind, dims: p.dims,
    packaging_image: p.packaging_image ? `/api/embalagem/${p.id}` : null,
    tiers: (p.tiers || []).filter((t) => t.active).map((t) => ({
      id: t.id, label: t.label, is_extended: t.is_extended, active: 1,
      esf_min: t.esf_min, esf_max: t.esf_max, cil_min: t.cil_min, cil_max: t.cil_max,
      add_min: t.add_min, add_max: t.add_max, base_values: t.base_values,
      price_cents: showPrices ? t.price_cents : null, price_pair_cents: showPrices ? t.price_pair_cents : null,
    })),
  };
}
