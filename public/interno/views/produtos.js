import { api, esc, brl, toast, toastError, debounce, parseMoney, moneyInput, confirmDialog } from '/shared/ui.js';
import { packagingHtml } from '/shared/embalagem.js';
import { tierSummary, productDims, DIM_LABEL, fmtDim } from '/shared/grade.js';

const CODE_STATUS = { confirmado: ['Código confirmado', 'badge-ok'], a_confirmar: ['Código a confirmar', 'badge-warn'], sem_codigo: ['Sem código', 'badge-warn'] };
const P_STATUS = { ativo: ['Ativo', 'badge-ok'], inativo: ['Inativo', ''], rascunho: ['Rascunho', 'badge-warn'] };

export async function render(el, ctx) {
  if (ctx.args[0]) return detail(el, ctx, ctx.args[0]);
  return list(el, ctx);
}

async function list(el, { App, query }) {
  const cats = await api('GET', '/api/categorias');
  const f = { q: query.q || '', categoria: query.categoria || '', todos: App.can('produtos.editar') ? '1' : '' };
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Produtos</div><h1>Catálogo de lentes e produtos</h1>
    <p>Dados da Tabela Promocional 2026 e da tabela de códigos. Preços por ${App.settings().preco_tabela_base === 'par' ? 'par' : 'peça (1 lente)'}${App.settings().preco_tabela_base_confirmado ? '' : ' — <span class="warn-text">base de preço a confirmar</span>'}.</p></div>
    ${App.can('produtos.editar') ? '<a class="btn btn-primary" href="#/produtos/novo">Novo produto</a>' : ''}</div>
    <div class="row" style="margin-bottom:0.8rem"><div class="field grow" style="margin:0"><label for="p-q" class="sr-only">Buscar</label>
      <input id="p-q" value="${esc(f.q)}" placeholder="Buscar por código, nome, categoria ou grau (ex.: -4.00, 1.67)"></div></div>
    <div class="tabs" role="tablist"><button class="tab" role="tab" data-c="" aria-selected="${!f.categoria}">Todas</button>
      ${cats.map((c) => `<button class="tab" role="tab" data-c="${esc(c.slug)}" aria-selected="${f.categoria === c.slug}">${esc(c.name)}</button>`).join('')}</div>
    <div id="p-list"></div>`;
  const load = async () => {
    const r = await api('GET', `/api/produtos?${new URLSearchParams(f)}`);
    const box = el.querySelector('#p-list');
    if (!r.length) { box.innerHTML = '<div class="empty"><h3>Nenhum produto encontrado</h3></div>'; return; }
    box.innerHTML = `<div class="prod-grid">${r.map((p) => {
      const prices = p.tiers.filter((t) => t.active && t.price_cents !== null).map((t) => t.price_cents);
      const min = prices.length ? Math.min(...prices) : null, max = prices.length ? Math.max(...prices) : null;
      return `<a class="card prod-card" href="#/produtos/${p.id}" style="text-decoration:none;color:inherit">
        ${packagingHtml(p, p.packaging_image ? `/api/embalagem/${p.id}` : null)}
        <div class="row-between"><span class="mono small">${esc(p.code || '—')}</span><span class="badge ${P_STATUS[p.status][1]}">${P_STATUS[p.status][0]}</span></div>
        <strong>${esc(p.name)}</strong>
        <span class="small muted">${esc(p.category_name)}${p.code_status !== 'confirmado' ? ` · <span class="warn-text">${CODE_STATUS[p.code_status][0]}</span>` : ''}</span>
        <span>${min === null ? '<span class="badge badge-red">Sem preço</span>' : min === max ? brl(min) : `${brl(min)} a ${brl(max)}`}<span class="small muted"> / ${p.unit_kind === 'unidade' ? 'un.' : 'peça'}</span></span></a>`;
    }).join('')}</div>`;
  };
  el.querySelector('#p-q').addEventListener('input', debounce((e) => { f.q = e.target.value; load().catch(toastError); }, 250));
  el.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    f.categoria = b.dataset.c;
    el.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    load().catch(toastError);
  }));
  await load();
}

async function detail(el, { App }, idArg) {
  const isNew = idArg === 'novo';
  const cats = await api('GET', '/api/categorias');
  const p = isNew
    ? { id: null, code: '', code_status: 'confirmado', name: '', category_id: cats[0].id, category_slug: cats[0].slug, lens_index: '', specification: '', unit_kind: 'lente', dims: [], status: 'rascunho', tiers: [], code_note: '' }
    : await api('GET', `/api/produtos/${idArg}`);
  const canEdit = App.can('produtos.editar');
  const canPrice = App.can('produtos.precos');
  const canCost = App.can('produtos.custo');
  const img = p.packaging_image ? `/api/embalagem/${p.id}?t=${Date.now()}` : null;

  el.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/produtos">Produtos</a> › ${esc(p.category_name || 'Novo')}</div>
      <h1>${esc(p.name || 'Novo produto')}</h1>
      ${!isNew ? `<div class="row" style="margin-top:0.4rem"><span class="badge ${P_STATUS[p.status][1]}">${P_STATUS[p.status][0]}</span><span class="badge ${CODE_STATUS[p.code_status][1]}">${CODE_STATUS[p.code_status][0]}</span></div>` : ''}</div></div>
    <div class="grid" style="grid-template-columns:minmax(240px,320px) minmax(0,1fr)">
      <div class="stack">
        <div class="card">${packagingHtml(p, img)}
          <p class="small muted" style="margin-top:0.6rem">${esc(p.packaging_note || (img ? '' : 'Embalagem ilustrativa provisória.'))}</p>
          ${canEdit && !isNew ? `<div class="field" style="margin-top:0.7rem"><label for="pk-file">Enviar foto da embalagem real</label><input id="pk-file" type="file" accept="image/png,image/jpeg,image/webp"><div class="hint">PNG, JPEG ou WebP, até 2 MB.</div></div>
            ${img ? '<button class="btn btn-sm" id="pk-rm">Voltar para a ilustração</button>' : ''}` : ''}
        </div>
        ${p.code_note ? `<div class="alert ${p.code_status === 'confirmado' ? '' : 'alert-warn'}"><strong>Origem do código:</strong> ${esc(p.code_note)}</div>` : ''}
        ${p.source_ref ? `<div class="small muted">Fonte: ${esc(p.source_ref)}</div>` : ''}
      </div>
      <div class="stack">
        <form class="card" id="pf"><h2 style="margin-bottom:0.8rem">Cadastro</h2>
          <fieldset ${canEdit ? '' : 'disabled'} style="border:0;padding:0;margin:0">
          <div class="grid grid-3">
            <div class="field"><label for="f-code">Código</label><input id="f-code" class="mono" value="${esc(p.code || '')}"></div>
            <div class="field"><label for="f-cs">Situação do código</label><select id="f-cs">${Object.entries(CODE_STATUS).map(([k, [l]]) => `<option value="${k}" ${p.code_status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label for="f-st">Situação do produto</label><select id="f-st">${Object.entries(P_STATUS).map(([k, [l]]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
              <div class="hint">Produtos nunca são apagados: inative para tirar de venda e manter o histórico.</div></div>
          </div>
          <div class="field"><label for="f-name">Nome</label><input id="f-name" value="${esc(p.name)}" required></div>
          <div class="grid grid-3">
            <div class="field"><label for="f-cat">Categoria</label><select id="f-cat">${cats.map((c) => `<option value="${c.id}" ${p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
            <div class="field"><label for="f-idx">Índice / material</label><input id="f-idx" value="${esc(p.lens_index || '')}"></div>
            <div class="field"><label for="f-unit">Vendido como</label><select id="f-unit"><option value="lente" ${p.unit_kind === 'lente' ? 'selected' : ''}>Lente (peça ou par)</option><option value="unidade" ${p.unit_kind === 'unidade' ? 'selected' : ''}>Unidade (acessório)</option></select></div>
          </div>
          <div class="field"><span class="eyebrow">Dimensões da grade</span><div class="row" style="margin-top:0.35rem">
            ${['esf', 'cil', 'base', 'add', 'side'].map((d) => `<label class="check"><input type="checkbox" data-dim="${d}" ${p.dims.includes(d) ? 'checked' : ''}> ${DIM_LABEL[d]}${d === 'side' ? ' (OD/OE)' : ''}</label>`).join('')}</div>
            <div class="hint">Cada combinação dessas dimensões é uma variação com estoque próprio.</div></div>
          <div class="field"><label for="f-spec">Especificação (como na fonte)</label><textarea id="f-spec">${esc(p.specification || '')}</textarea></div>
          <div class="field"><label for="f-note">Observação sobre o código</label><input id="f-note" value="${esc(p.code_note || '')}"></div>
          ${canCost ? `<div class="field" style="max-width:220px"><label for="f-cost">Preço de custo (R$, interno)</label><input id="f-cost" inputmode="decimal" value="${moneyInput(p.cost_cents)}"><div class="hint">Nunca é exibido no site de pedidos.</div></div>` : ''}
          ${canEdit ? `<button class="btn btn-primary">${isNew ? 'Criar produto' : 'Salvar cadastro'}</button>` : ''}
          </fieldset>
        </form>
        ${!isNew ? tiersCard(p, canPrice) : '<div class="alert alert-info">Depois de criar o produto, cadastre as faixas de grau e preço.</div>'}
      </div>
    </div>`;

  const form = el.querySelector('#pf');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      code: form.querySelector('#f-code').value.trim(), code_status: form.querySelector('#f-cs').value, status: form.querySelector('#f-st').value,
      name: form.querySelector('#f-name').value.trim(), category_id: Number(form.querySelector('#f-cat').value), lens_index: form.querySelector('#f-idx').value.trim(),
      unit_kind: form.querySelector('#f-unit').value, dims: [...form.querySelectorAll('[data-dim]:checked')].map((c) => c.dataset.dim),
      specification: form.querySelector('#f-spec').value, code_note: form.querySelector('#f-note').value,
      default_min: p.default_min, default_recommended: p.default_recommended, stock_policy: p.stock_policy, packaging_note: p.packaging_note,
    };
    if (canCost) body.cost_cents = parseMoney(form.querySelector('#f-cost').value);
    if (!isNew && JSON.stringify(body.dims) !== JSON.stringify(p.dims)) {
      const ok = await confirmDialog('Alterar dimensões da grade', 'Mudar as dimensões altera como os graus são identificados. Saldos e pedidos antigos continuam com a variação original. Continuar?');
      if (!ok) return;
    }
    try {
      if (isNew) {
        const r = await api('POST', '/api/produtos', body);
        toast('Produto criado.');
        location.hash = `#/produtos/${r.id}`;
      } else {
        await api('PUT', `/api/produtos/${p.id}`, body);
        toast('Cadastro salvo.');
        detail(el, { App }, p.id);
      }
    } catch (ex) { toastError(ex); }
  });

  el.querySelector('#pk-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('A imagem deve ter no máximo 2 MB.', 'error'); return; }
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    try { await api('POST', `/api/produtos/${p.id}/embalagem`, { data_base64: data }); toast('Embalagem atualizada.'); detail(el, { App }, p.id); } catch (ex) { toastError(ex); }
  });
  el.querySelector('#pk-rm')?.addEventListener('click', async () => {
    try { await api('POST', `/api/produtos/${p.id}/embalagem/remover`); toast('Ilustração provisória restaurada.'); detail(el, { App }, p.id); } catch (ex) { toastError(ex); }
  });
  if (!isNew) bindTiers(el, p, canPrice, () => detail(el, { App }, p.id));
}

function tiersCard(p, canPrice) {
  const dims = productDims(p).filter((d) => d !== 'side');
  const active = p.tiers.filter((t) => t.active);
  return `<div class="card flush"><div class="card-head"><h2>Grade de graus e preços</h2>${canPrice ? '<button class="btn btn-sm" id="t-edit">Editar faixas</button>' : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>Faixa</th><th>Grade</th><th class="num">Peça (1 lente)</th><th class="num">Par (2 lentes)</th><th>Fonte</th></tr></thead>
    <tbody>${active.map((t) => `<tr><td>${esc(t.label)} ${t.is_extended ? '<span class="badge badge-warn">estendido</span>' : ''}</td><td>${esc(tierSummary(p, t) || 'único')}</td>
      <td class="num">${t.price_cents === null ? '<span class="badge badge-red">sem preço</span>' : brl(t.price_cents)}</td>
      <td class="num">${t.price_pair_cents !== null ? brl(t.price_pair_cents) : t.price_cents !== null && p.unit_kind !== 'unidade' ? `<span class="muted">${brl(t.price_cents * 2)} (2× peça)</span>` : '—'}</td>
      <td class="small muted">${esc(t.source_text || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhuma faixa cadastrada.</td></tr>'}</tbody></table></div>
    ${dims.length ? `<p class="small muted" style="padding:0.6rem 1.2rem 1rem">Os graus disponíveis são todos os valores entre os limites de cada faixa, no passo configurado. "Estendido" = fora da grade regular, com preço próprio.</p>` : ''}
    <div id="t-editor"></div></div>`;
}

function bindTiers(el, p, canPrice, reload) {
  const btn = el.querySelector('#t-edit');
  if (!btn || !canPrice) return;
  btn.addEventListener('click', () => {
    const dims = productDims(p).filter((d) => d !== 'side');
    let rows = p.tiers.filter((t) => t.active).map((t) => ({ ...t }));
    const box = el.querySelector('#t-editor');
    const draw = () => {
      box.innerHTML = `<div style="padding:0 1.2rem 1.2rem"><div class="table-wrap"><table class="tier-table"><thead><tr><th>Rótulo</th><th>Estendido</th>
        ${dims.map((d) => d === 'base' ? '<th>BASES (separe por /)</th>' : `<th>${DIM_LABEL[d]} de</th><th>${DIM_LABEL[d]} até</th>`).join('')}
        <th>Peça (R$)</th><th>Par (R$, opcional)</th><th></th></tr></thead>
        <tbody>${rows.map((t, i) => `<tr data-i="${i}"><td><input data-f="label" value="${esc(t.label || '')}" aria-label="Rótulo"></td>
          <td><input type="checkbox" data-f="is_extended" ${t.is_extended ? 'checked' : ''} aria-label="Grau estendido"></td>
          ${dims.map((d) => d === 'base'
            ? `<td><input data-f="base_values" value="${esc((t.base_values || []).map((b) => fmtDim('base', b)).join('/'))}" aria-label="Bases"></td>`
            : `<td><input data-f="${d}_max" value="${t[d + '_max'] ?? ''}" aria-label="${DIM_LABEL[d]} de"></td><td><input data-f="${d}_min" value="${t[d + '_min'] ?? ''}" aria-label="${DIM_LABEL[d]} até"></td>`).join('')}
          <td><input data-f="price" inputmode="decimal" value="${moneyInput(t.price_cents)}" aria-label="Preço por peça"></td>
          <td><input data-f="price_pair" inputmode="decimal" value="${moneyInput(t.price_pair_cents)}" aria-label="Preço por par"></td>
          <td><button type="button" class="btn btn-ghost btn-sm" data-rm="${i}" aria-label="Remover faixa">✕</button></td></tr>`).join('')}</tbody></table></div>
        <div class="row" style="margin-top:0.7rem"><button class="btn btn-sm" id="t-add" type="button">+ Faixa</button><span class="grow"></span>
          <button class="btn" id="t-cancel" type="button">Cancelar</button><button class="btn btn-primary" id="t-save" type="button">Salvar faixas</button></div>
        <p class="small muted" style="margin-top:0.5rem">Faixas removidas ficam inativas (pedidos antigos continuam apontando para elas). Use ponto ou vírgula nos graus (ex.: -6.25).</p></div>`;
      box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { collect(); rows.splice(Number(b.dataset.rm), 1); draw(); }));
      box.querySelector('#t-add').addEventListener('click', () => { collect(); rows.push({ label: `Faixa ${rows.length + 1}`, is_extended: rows.length > 0 ? 1 : 0 }); draw(); });
      box.querySelector('#t-cancel').addEventListener('click', () => { box.innerHTML = ''; });
      box.querySelector('#t-save').addEventListener('click', async () => {
        collect();
        try {
          await api('PUT', `/api/produtos/${p.id}/faixas`, { tiers: rows });
          toast('Faixas de grau e preço salvas.');
          reload();
        } catch (e) { toastError(e); }
      });
    };
    const num = (s) => (s === '' || s === undefined ? null : Number(String(s).replace(',', '.')));
    const collect = () => {
      box.querySelectorAll('tr[data-i]').forEach((tr) => {
        const t = rows[Number(tr.dataset.i)];
        tr.querySelectorAll('[data-f]').forEach((inp) => {
          const f = inp.dataset.f;
          if (f === 'is_extended') t.is_extended = inp.checked ? 1 : 0;
          else if (f === 'label') t.label = inp.value;
          else if (f === 'base_values') t.base_values = inp.value.split('/').map((x) => x.trim()).filter(Boolean).map(num);
          else if (f === 'price') t.price_cents = parseMoney(inp.value);
          else if (f === 'price_pair') t.price_pair_cents = parseMoney(inp.value);
          else t[f] = num(inp.value);
        });
      });
    };
    draw();
  });
}
