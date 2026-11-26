// Estoque em lote: lista todas as variações válidas da grade, exporta/importa planilha (CSV)
// com saldo contado, mínimo e recomendado. A importação é validada inteira antes de aplicar
// e cada alteração vira uma movimentação de ajuste rastreável.
import { bad } from '../http.js';
import { getSettings } from '../settings.js';
import {
  productDims, rangeValues, round2, variantKey, describeVariant, validateVariant, normalizeVariant,
} from '../../public/shared/grade.js';
import { getProduct } from './catalog.js';
import { move, currentQty, setLevels } from './stock.js';

// Todas as combinações válidas de grau de um produto (pela grade cadastrada).
export function allVariants(product, step) {
  const dims = productDims(product);
  if (!dims.length) return [{}];
  const seen = new Map();
  for (const t of product.tiers.filter((x) => x.active)) {
    let combos = [{}];
    for (const d of dims) {
      let vals;
      if (d === 'side') vals = ['OD', 'OE'];
      else if (d === 'base') vals = (t.base_values || []).map(round2);
      else if (t[d + '_min'] === null || t[d + '_min'] === undefined) vals = [];
      else vals = rangeValues(t[d + '_min'], t[d + '_max'], step);
      const next = [];
      for (const c of combos) for (const v of vals) next.push({ ...c, [d]: v });
      combos = next;
    }
    for (const c of combos) {
      const k = variantKey(product, c);
      if (!seen.has(k)) seen.set(k, { ...c, tier: t });
    }
  }
  return [...seen.values()];
}

export function parseVariantKey(key) {
  const v = {};
  if (!key || key === 'unico') return v;
  for (const part of String(key).split('|')) {
    const [k, val] = part.split('=');
    if (!k) continue;
    v[k.trim()] = k.trim() === 'side' ? String(val).trim().toUpperCase() : Number(String(val).trim().replace(',', '.'));
  }
  return v;
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^﻿/, '').replace(/\r/g, '');
  const lines = clean.split('\n').filter((l) => l.trim() !== '');
  if (!lines.length) return { header: [], rows: [] };
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  const split = (l) => {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) {
        if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim().replace(/^'/, ''));
  };
  const norm = (h) => h.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z_]/g, '');
  const header = split(lines[0]).map(norm);
  return { header, rows: lines.slice(1).map(split) };
}

// Importa planilha. Colunas reconhecidas (as demais são ignoradas):
//   produto_id (ou codigo), variacao, saldo, minimo, recomendado
// Célula vazia = não altera. "-" em mínimo/recomendado = limpa o nível próprio do grau.
export function importStockCsv(db, text, userId, { apply = false, document = 'Planilha de estoque' } = {}) {
  const st = getSettings(db);
  const { header, rows } = parseCsv(text);
  const col = (name) => header.indexOf(name);
  const iId = col('produto_id'), iCode = col('codigo'), iVar = col('variacao'), iQty = col('saldo');
  const iMin = col('minimo'), iRec = col('recomendado');
  if (iVar < 0 || (iId < 0 && iCode < 0)) throw bad('A planilha precisa das colunas "produto_id" (ou "codigo") e "variacao". Use o arquivo exportado pelo sistema como modelo.');
  if (rows.length > 20000) throw bad('Planilha grande demais (máximo de 20.000 linhas por importação).');
  const errors = [];
  const ops = [];
  const seen = new Map();
  const cache = new Map();
  const intCell = (v, label, line, allowDash) => {
    if (v === undefined || v === '') return undefined;
    if (allowDash && v === '-') return null;
    const n = /^\d+$/.test(String(v).trim()) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 0) { errors.push({ linha: line, erro: `${label} inválido: "${v}" (use inteiro ≥ 0)` }); return undefined; }
    return n;
  };
  rows.forEach((r, idx) => {
    const line = idx + 2;
    let pid = iId >= 0 && r[iId] ? Number(r[iId]) : null;
    if (!pid && iCode >= 0 && r[iCode]) pid = db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE').get(r[iCode])?.id ?? null;
    if (!pid) { errors.push({ linha: line, erro: 'Produto não encontrado (produto_id ou código).' }); return; }
    if (!cache.has(pid)) {
      try { cache.set(pid, getProduct(db, pid)); } catch { cache.set(pid, null); }
    }
    const product = cache.get(pid);
    if (!product) { errors.push({ linha: line, erro: `Produto ${pid} não existe.` }); return; }
    const v = normalizeVariant(product, parseVariantKey(r[iVar]));
    if (product.dims.length) {
      const vr = validateVariant(product, product.tiers, v, st.grade_passo);
      if (!vr.ok) { errors.push({ linha: line, erro: `${product.name}: ${vr.error}` }); return; }
    }
    const qty = iQty >= 0 ? intCell(r[iQty], 'Saldo', line) : undefined;
    const min = iMin >= 0 ? intCell(r[iMin], 'Mínimo', line, true) : undefined;
    const rec = iRec >= 0 ? intCell(r[iRec], 'Recomendado', line, true) : undefined;
    const vkey = `${product.id}#${variantKey(product, v)}`;
    if (seen.has(vkey)) { errors.push({ linha: line, erro: `Variação repetida (já aparece na linha ${seen.get(vkey)}).` }); return; }
    seen.set(vkey, line);
    // Confere o mínimo/recomendado finais, juntando o que vem na planilha com o que já está salvo.
    const curLv = db.prepare('SELECT min_qty, recommended_qty FROM stock_items WHERE product_id = ? AND variant_key = ?').get(product.id, variantKey(product, v)) || {};
    const fMin = min === undefined ? curLv.min_qty ?? null : min;
    const fRec = rec === undefined ? curLv.recommended_qty ?? null : rec;
    if (fMin !== null && fRec !== null && fRec < fMin) errors.push({ linha: line, erro: `Recomendado (${fRec}) menor que o mínimo (${fMin}).` });
    if (qty === undefined && min === undefined && rec === undefined) return;
    ops.push({ line, product, v, qty, min, rec });
  });
  let moved = 0, leveled = 0;
  const preview = [];
  for (const op of ops) {
    const key = variantKey(op.product, op.v);
    const cur = currentQty(db, op.product.id, key);
    const delta = op.qty === undefined ? 0 : op.qty - cur;
    if (delta !== 0) moved++;
    if (op.min !== undefined || op.rec !== undefined) leveled++;
    if (preview.length < 200 && (delta !== 0 || op.min !== undefined || op.rec !== undefined)) {
      preview.push({ linha: op.line, produto: op.product.name, grau: describeVariant(op.product, op.v) || 'único', saldo_atual: cur, saldo_novo: op.qty ?? cur, minimo: op.min, recomendado: op.rec });
    }
  }
  const summary = { linhas: rows.length, alteracoes_saldo: moved, alteracoes_niveis: leveled, erros: errors.slice(0, 200), total_erros: errors.length, previa: preview };
  if (!apply || errors.length) return { ...summary, aplicado: false };
  for (const op of ops) {
    const key = variantKey(op.product, op.v);
    if (op.qty !== undefined) {
      const delta = op.qty - currentQty(db, op.product.id, key);
      if (delta !== 0) move(db, { product: op.product, variant: op.v, delta, type: 'ajuste', reason: 'Ajuste em lote (planilha)', document, userId, refType: 'lote' });
    }
    if (op.min !== undefined || op.rec !== undefined) {
      const item = db.prepare('SELECT min_qty, recommended_qty FROM stock_items WHERE product_id = ? AND variant_key = ?').get(op.product.id, key);
      setLevels(db, {
        productId: op.product.id, variant: op.v,
        min: op.min === undefined ? item?.min_qty ?? null : op.min,
        recommended: op.rec === undefined ? item?.recommended_qty ?? null : op.rec,
      });
    }
  }
  return { ...summary, aplicado: true };
}
