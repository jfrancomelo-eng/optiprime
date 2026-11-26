// Seletor de variação (grau/base/adição/lado) sem preço, para estoque e níveis.
import { productDims, optionsFor, fmtDim, DIM_LABEL } from './grade.js';

export function variantFields(container, product, step, onChange) {
  const dims = productDims(product);
  const v = {};
  const draw = () => {
    if (!dims.length) { container.innerHTML = '<p class="small muted">Produto sem grade: o estoque é controlado por unidade.</p>'; onChange?.({}); return; }
    container.innerHTML = `<div class="grau-grid">${dims.map((d) => {
      const opts = d === 'side' ? ['OD', 'OE'] : optionsFor(product, product.tiers, d, v, step);
      return `<div class="field"><label for="vf-${d}">${DIM_LABEL[d]}</label><select id="vf-${d}" data-d="${d}"><option value="">—</option>
        ${opts.map((o) => `<option value="${o}" ${v[d] !== undefined && String(v[d]) === String(o) ? 'selected' : ''}>${d === 'side' ? (o === 'OD' ? 'OD — direito' : 'OE — esquerdo') : fmtDim(d, o)}</option>`).join('')}</select></div>`;
    }).join('')}</div>`;
    container.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => {
      const d = s.dataset.d;
      v[d] = s.value === '' ? undefined : (d === 'side' ? s.value : Number(s.value));
      for (const x of dims.slice(dims.indexOf(d) + 1)) if (x !== 'side') delete v[x];
      draw();
      container.querySelector(`#vf-${d}`)?.focus();
    }));
    const complete = dims.every((d) => v[d] !== undefined);
    onChange?.(complete ? { ...v } : null);
  };
  draw();
  return { values: () => ({ ...v }) };
}
