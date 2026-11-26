// Lógica de grade de graus e preço — compartilhada entre servidor e navegador.
// Uma "faixa" (tier) descreve uma linha da tabela de preços: intervalos de ESF/CIL/ADD,
// lista de BASES e o preço. Nada aqui inventa valores: tudo vem das faixas cadastradas.

// Ordem canônica, igual à leitura da tabela: "BASE … | ADD …".
export const DIMS = ['esf', 'cil', 'base', 'add', 'side'];
export const DIM_LABEL = { esf: 'ESF', cil: 'CIL', add: 'ADD', base: 'BASE', side: 'Lado' };
export const SIDES = { OD: 'OD — olho direito', OE: 'OE — olho esquerdo' };
export const UNITS = {
  peca: { label: 'Peça', lenses: 1, hint: '1 peça = 1 lente' },
  par: { label: 'Par', lenses: 2, hint: '1 par = 2 lentes' },
  unidade: { label: 'Unidade', lenses: 0, hint: 'item não é lente' },
};

const EPS = 1e-6;

export function round2(v) {
  return Math.round(Number(v) * 100) / 100;
}

export function fmtGrau(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = round2(v);
  if (Math.abs(n) < EPS) return '0.00';
  return (n > 0 ? '+' : '') + n.toFixed(2);
}

export function fmtBase(v) {
  return round2(v).toFixed(2);
}

export function fmtDim(dim, v) {
  if (dim === 'side') return v;
  if (dim === 'base') return fmtBase(v);
  return fmtGrau(v);
}

export function onStep(v, step) {
  const r = Math.abs(v / step - Math.round(v / step));
  return r < 1e-4;
}

// Valores de um intervalo, do maior para o menor, respeitando o passo.
export function rangeValues(min, max, step) {
  const out = [];
  const lo = Math.min(min, max), hi = Math.max(min, max);
  const n = Math.round((hi - lo) / step);
  for (let i = 0; i <= n; i++) out.push(round2(hi - i * step));
  return out;
}

export function productDims(product) {
  const d = Array.isArray(product.dims) ? product.dims : JSON.parse(product.dims || '[]');
  return DIMS.filter((x) => d.includes(x));
}

// Dimensões que definem a faixa de preço (o lado não muda preço).
function tierFits(tier, dims, v, step) {
  for (const dim of dims) {
    if (dim === 'side') {
      if (v.side !== 'OD' && v.side !== 'OE') return false;
      continue;
    }
    const val = v[dim];
    if (val === null || val === undefined || val === '' || Number.isNaN(Number(val))) return false;
    const n = round2(val);
    if (dim === 'base') {
      const list = tier.base_values || [];
      if (!list.some((b) => Math.abs(round2(b) - n) < EPS)) return false;
      continue;
    }
    const min = tier[dim + '_min'], max = tier[dim + '_max'];
    if (min === null || min === undefined || max === null || max === undefined) return false;
    const lo = Math.min(min, max), hi = Math.max(min, max);
    if (n < lo - EPS || n > hi + EPS) return false;
    if (!onStep(n, step)) return false;
  }
  return true;
}

export function findTier(product, tiers, v, step) {
  const dims = productDims(product);
  const active = tiers.filter((t) => t.active !== 0 && t.active !== false);
  if (dims.length === 0) return active[0] || null;
  return active.find((t) => tierFits(t, dims, v, step)) || null;
}

export function normalizeVariant(product, v) {
  const dims = productDims(product);
  const out = {};
  for (const d of dims) {
    if (d === 'side') out.side = v.side === 'OD' || v.side === 'OE' ? v.side : null;
    else out[d] = v[d] === null || v[d] === undefined || v[d] === '' ? null : round2(v[d]);
  }
  return out;
}

export function variantKey(product, v) {
  const dims = productDims(product);
  if (dims.length === 0) return 'unico';
  return dims.map((d) => `${d}=${fmtDim(d, v[d])}`).join('|');
}

export function describeVariant(product, v) {
  const dims = productDims(product);
  if (dims.length === 0) return '';
  return dims
    .map((d) => (d === 'side' ? v.side : `${DIM_LABEL[d]} ${fmtDim(d, v[d])}`))
    .join(' · ');
}

export function validateVariant(product, tiers, v, step) {
  const dims = productDims(product);
  for (const d of dims) {
    if (v[d] === null || v[d] === undefined || v[d] === '') {
      return { ok: false, error: `Informe ${DIM_LABEL[d]}${d === 'side' ? ' (OD/OE)' : ''}.` };
    }
  }
  const tier = findTier(product, tiers, v, step);
  if (!tier) {
    return { ok: false, error: `Grau fora da grade cadastrada: ${describeVariant(product, v)}.` };
  }
  return { ok: true, tier };
}

// Preço de uma unidade de venda. Retorna null quando o preço não foi cadastrado.
export function unitPrice(tier, unit) {
  if (!tier) return null;
  if (unit === 'par') {
    if (tier.price_pair_cents !== null && tier.price_pair_cents !== undefined) return tier.price_pair_cents;
    if (tier.price_cents === null || tier.price_cents === undefined) return null;
    return tier.price_cents * 2;
  }
  return tier.price_cents ?? null;
}

export function lensesFor(unit, qty) {
  return (UNITS[unit]?.lenses ?? 0) * qty;
}

// Valores possíveis de uma dimensão dado o que já foi escolhido nas anteriores.
export function optionsFor(product, tiers, dim, partial, step) {
  const dims = productDims(product);
  if (dim === 'side') return ['OD', 'OE'];
  const idx = dims.indexOf(dim);
  const before = dims.slice(0, idx).filter((d) => d !== 'side');
  const set = new Map();
  for (const t of tiers) {
    if (t.active === 0 || t.active === false) continue;
    let ok = true;
    for (const d of before) {
      if (partial[d] === null || partial[d] === undefined || partial[d] === '') continue;
      if (!tierFits(t, [d], partial, step)) { ok = false; break; }
    }
    if (!ok) continue;
    const vals = dim === 'base'
      ? (t.base_values || []).map(round2)
      : (t[dim + '_min'] === null || t[dim + '_min'] === undefined ? [] : rangeValues(t[dim + '_min'], t[dim + '_max'], step));
    for (const x of vals) set.set(x.toFixed(2), x);
  }
  return [...set.values()].sort((a, b) => b - a);
}

export function tierSummary(product, tier) {
  const dims = productDims(product);
  const parts = [];
  for (const d of dims) {
    if (d === 'side') continue;
    if (d === 'base') parts.push(`BASE ${(tier.base_values || []).map(fmtBase).join(' / ')}`);
    else if (tier[d + '_min'] !== null && tier[d + '_min'] !== undefined) {
      // ESF/CIL seguem a tabela (do maior para o menor); ADD vai do menor para o maior.
      const [a, b] = d === 'add' ? [tier.add_min, tier.add_max] : [tier[d + '_max'], tier[d + '_min']];
      parts.push(Math.abs(a - b) < EPS ? `${DIM_LABEL[d]} ${fmtGrau(a)}` : `${DIM_LABEL[d]} ${fmtGrau(a)} a ${fmtGrau(b)}`);
    }
  }
  return parts.join(' | ');
}

export function brl(cents) {
  if (cents === null || cents === undefined) return '—';
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
