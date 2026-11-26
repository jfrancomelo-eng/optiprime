// Seletor de grau + unidade + quantidade, usado no balcão e no site de pedidos.
// Para produtos com lado (multifocais), oferece o modo "dois lados": BASE e ADD comuns e
// ESF/CIL por lado, gerando um item OD e um item OE identificados.
import {
  productDims, optionsFor, fmtDim, DIM_LABEL, findTier, unitPrice, UNITS, brl, tierSummary,
} from './grade.js';
import { esc } from './ui.js';

const SHARED = ['base', 'add'];

export class GradePicker {
  constructor(el, product, { step, showPrices = true, onChange, canEditPrice = false } = {}) {
    this.el = el;
    this.p = product;
    this.step = step;
    this.showPrices = showPrices;
    this.onChange = onChange;
    this.canEditPrice = canEditPrice;
    this.dims = productDims(product);
    this.hasSide = this.dims.includes('side');
    this.gradeDims = this.dims.filter((d) => d !== 'side');
    this.perSide = this.gradeDims.filter((d) => !SHARED.includes(d));
    this.shared = this.gradeDims.filter((d) => SHARED.includes(d));
    this.state = {
      unit: product.unit_kind === 'unidade' ? 'unidade' : 'peca',
      qty: 1, mode: this.hasSide ? 'ambos' : 'um', side: 'OD',
      v: {}, od: {}, oe: {}, price: null,
    };
    this.render();
  }

  // Valores de cada dimensão para um lado (ou para o item sem lado).
  valuesFor(which) {
    const s = this.state;
    if (!this.hasSide) return { ...s.v };
    const own = which === 'OE' ? s.oe : s.od;
    const base = s.mode === 'ambos' ? { ...pick(s.v, this.shared), ...pick(own, this.perSide) } : { ...s.v };
    return { ...base, side: s.mode === 'ambos' ? which : s.side };
  }

  selectHtml(dim, values, key) {
    const opts = optionsFor(this.p, this.p.tiers, dim, values, this.step);
    const cur = values[dim];
    const id = `gp-${key}-${dim}-${this.p.id}`;
    return `<div class="field"><label for="${id}">${DIM_LABEL[dim]}</label>
      <select id="${id}" data-dim="${dim}" data-key="${key}">
        <option value="">—</option>
        ${opts.map((o) => `<option value="${o}" ${cur !== undefined && cur !== null && cur !== '' && Math.abs(Number(cur) - o) < 1e-6 ? 'selected' : ''}>${fmtDim(dim, o)}</option>`).join('')}
      </select></div>`;
  }

  render() {
    const s = this.state;
    const p = this.p;
    let html = '';
    if (p.unit_kind !== 'unidade') {
      if (!this.hasSide) {
        html += `<div class="field"><span class="eyebrow">Unidade de venda</span>
          <div class="row" role="radiogroup" aria-label="Unidade de venda" style="margin-top:0.35rem">
            ${['peca', 'par'].map((u) => `<label class="check"><input type="radio" name="gp-unit-${p.id}" value="${u}" ${s.unit === u ? 'checked' : ''}> ${UNITS[u].label} <span class="muted small">(${UNITS[u].hint})</span></label>`).join('')}
          </div></div>`;
      } else {
        html += `<div class="field"><span class="eyebrow">Lançamento</span>
          <div class="row" role="radiogroup" aria-label="Modo de lançamento" style="margin-top:0.35rem">
            <label class="check"><input type="radio" name="gp-mode-${p.id}" value="ambos" ${s.mode === 'ambos' ? 'checked' : ''}> Os dois lados (OD + OE)</label>
            <label class="check"><input type="radio" name="gp-mode-${p.id}" value="um" ${s.mode === 'um' ? 'checked' : ''}> Somente um lado</label>
          </div>
          <div class="hint">Multifocal: cada lado é uma peça (1 lente). Com "os dois lados", BASE e ADD são iguais para OD e OE.</div></div>`;
      }
    }
    if (this.gradeDims.length) {
      if (!this.hasSide || s.mode === 'um') {
        if (this.hasSide) {
          html += `<div class="field"><label for="gp-side-${p.id}">Lado</label><select id="gp-side-${p.id}" data-side>
            <option value="OD" ${s.side === 'OD' ? 'selected' : ''}>OD — olho direito</option>
            <option value="OE" ${s.side === 'OE' ? 'selected' : ''}>OE — olho esquerdo</option></select></div>`;
        }
        html += `<div class="grau-grid">${this.gradeDims.map((d) => this.selectHtml(d, s.v, 'v')).join('')}</div>`;
      } else {
        if (this.shared.length) html += `<div class="grau-grid">${this.shared.map((d) => this.selectHtml(d, s.v, 'v')).join('')}</div>`;
        const sideBox = (k, title, cls) => {
          const vals = { ...pick(s.v, this.shared), ...(k === 'od' ? s.od : s.oe) };
          return `<div class="card ${cls}" style="padding:0.75rem 0.9rem">
            <div class="side-label">${title}</div>
            ${this.perSide.length ? `<div class="grau-grid" style="margin-top:0.5rem">${this.perSide.map((d) => this.selectHtml(d, vals, k)).join('')}</div>`
              : `<div class="small muted" style="margin-top:0.3rem">${this.shared.map((d) => `${DIM_LABEL[d]} ${s.v[d] !== undefined && s.v[d] !== '' ? fmtDim(d, s.v[d]) : '—'}`).join(' · ')}</div>`}
          </div>`;
        };
        html += `<div class="grid grid-2" style="margin-bottom:0.9rem">${sideBox('od', 'OD — olho direito', 'side-od')}${sideBox('oe', 'OE — olho esquerdo', 'side-oe')}</div>`;
        if (this.perSide.length) html += `<button type="button" class="btn btn-sm" data-copy>Copiar graus do OD para o OE</button>`;
      }
    }
    html += `<div class="grid grid-2" style="margin-top:0.9rem">
      <div class="field"><label for="gp-qty-${p.id}">Quantidade ${this.hasSide && s.mode === 'ambos' ? '(por lado)' : ''}</label>
        <input id="gp-qty-${p.id}" type="number" min="1" max="999" step="1" inputmode="numeric" value="${s.qty}" data-qty></div>
      ${this.canEditPrice ? `<div class="field"><label for="gp-price-${p.id}">Preço unitário (R$)</label>
        <input id="gp-price-${p.id}" inputmode="decimal" data-price placeholder="da tabela" value="${s.price ?? ''}">
        <div class="hint">Deixe vazio para usar o preço da tabela.</div></div>` : '<div></div>'}
    </div>
    <div data-preview></div>`;
    this.el.innerHTML = html;
    this.bind();
    this.updatePreview();
  }

  bind() {
    const s = this.state;
    this.el.querySelectorAll('select[data-dim]').forEach((sel) => sel.addEventListener('change', () => {
      const target = sel.dataset.key === 'v' ? s.v : sel.dataset.key === 'od' ? s.od : s.oe;
      target[sel.dataset.dim] = sel.value === '' ? '' : Number(sel.value);
      // Limpa as dimensões seguintes que deixaram de ser válidas.
      const after = this.gradeDims.slice(this.gradeDims.indexOf(sel.dataset.dim) + 1);
      for (const d of after) {
        for (const obj of [s.v, s.od, s.oe]) {
          if (obj[d] === undefined || obj[d] === '') continue;
          const ok = optionsFor(this.p, this.p.tiers, d, { ...s.v, ...obj }, this.step).some((o) => Math.abs(o - obj[d]) < 1e-6);
          if (!ok) obj[d] = '';
        }
      }
      this.render();
      this.el.querySelector(`#${CSS.escape(sel.id)}`)?.focus();
    }));
    this.el.querySelectorAll(`input[name="gp-unit-${this.p.id}"]`).forEach((r) => r.addEventListener('change', () => { s.unit = r.value; this.updatePreview(); }));
    this.el.querySelectorAll(`input[name="gp-mode-${this.p.id}"]`).forEach((r) => r.addEventListener('change', () => { s.mode = r.value; this.render(); }));
    this.el.querySelector('[data-side]')?.addEventListener('change', (e) => { s.side = e.target.value; this.updatePreview(); });
    this.el.querySelector('[data-qty]')?.addEventListener('input', (e) => { s.qty = Math.max(1, Math.min(999, Number(e.target.value) || 1)); this.updatePreview(); });
    this.el.querySelector('[data-price]')?.addEventListener('input', (e) => { s.price = e.target.value; this.updatePreview(); });
    this.el.querySelector('[data-copy]')?.addEventListener('click', () => { s.oe = { ...s.od }; this.render(); });
  }

  // Linhas que seriam adicionadas ao pedido (ou erros de preenchimento).
  lines() {
    const s = this.state;
    const sides = this.hasSide ? (s.mode === 'ambos' ? ['OD', 'OE'] : [s.side]) : [null];
    const group = this.hasSide && s.mode === 'ambos' ? 'pg' + Math.random().toString(36).slice(2, 10) : null;
    const errors = [];
    const out = sides.map((side) => {
      const v = side ? this.valuesFor(side) : this.valuesFor();
      const missing = this.gradeDims.filter((d) => v[d] === undefined || v[d] === '' || v[d] === null);
      if (missing.length) {
        errors.push(`${side ? side + ': ' : ''}informe ${missing.map((d) => DIM_LABEL[d]).join(', ')}.`);
        return null;
      }
      const tier = findTier(this.p, this.p.tiers, v, this.step);
      if (!tier) { errors.push(`${side ? side + ': ' : ''}grau fora da grade cadastrada.`); return null; }
      const unit = this.p.unit_kind === 'unidade' ? 'unidade' : (this.hasSide ? 'peca' : s.unit);
      const table = unitPrice(tier, unit);
      return { product_id: this.p.id, unit, quantity: s.qty, ...v, side: side || undefined, tier, table_price_cents: table, pair_group: group };
    });
    return { errors, lines: errors.length ? [] : out };
  }

  updatePreview() {
    const box = this.el.querySelector('[data-preview]');
    if (!box) return;
    const { errors, lines } = this.lines();
    if (errors.length) {
      box.innerHTML = `<div class="small muted">${errors.map(esc).join('<br>')}</div>`;
      this.onChange?.(null);
      return;
    }
    const custom = this.state.price !== null && this.state.price !== '' ? this.state.price : null;
    const parts = lines.map((l) => {
      const lenses = l.unit === 'unidade' ? null : l.quantity * UNITS[l.unit].lenses;
      const price = l.table_price_cents;
      const ext = l.tier.is_extended ? '<span class="badge badge-warn">Grau estendido</span>' : '';
      const qtyTxt = l.unit === 'unidade' ? `${l.quantity} un.` : `${l.quantity} ${l.unit === 'par' ? (l.quantity > 1 ? 'pares' : 'par') : (l.quantity > 1 ? 'peças' : 'peça')} = ${lenses} lente${lenses > 1 ? 's' : ''}`;
      const priceTxt = !this.showPrices ? '' : price === null ? '<span class="badge badge-red">Preço não cadastrado</span>'
        : `${brl(price)} / ${l.unit === 'par' ? 'par' : l.unit === 'unidade' ? 'un.' : 'peça'} · <strong>${brl(price * l.quantity)}</strong>`;
      return `<div class="row-between small" style="padding:0.4rem 0;border-top:1px solid var(--border)">
        <span>${l.side ? `<strong>${l.side}</strong> · ` : ''}${qtyTxt} <span class="muted">· faixa ${esc(l.tier.label)} (${esc(tierSummary(this.p, l.tier) || 'única')})</span> ${ext}</span>
        <span class="num">${priceTxt}</span></div>`;
    });
    box.innerHTML = `<div style="margin-top:0.4rem">${parts.join('')}</div>${custom ? '<div class="small warn-text">Preço alterado manualmente — será registrado no pedido.</div>' : ''}`;
    this.onChange?.(lines);
  }

  customPrice() {
    return this.state.price;
  }

  reset() {
    this.state.v = {}; this.state.od = {}; this.state.oe = {}; this.state.qty = 1; this.state.price = null;
    this.render();
  }
}

function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj[k] !== undefined) o[k] = obj[k];
  return o;
}
