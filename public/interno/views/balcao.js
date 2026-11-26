// Venda de balcão: busca por código, grade, peça/par, lados OD/OE, totais e envio ao caixa.
import { api, esc, brl, toast, toastError, modal, debounce, parseMoney, confirmDialog, promptDialog } from '/shared/ui.js';
import { GradePicker } from '/shared/grade-picker.js';
import { packagingHtml } from '/shared/embalagem.js';
import { UNITS, describeVariant, tierSummary } from '/shared/grade.js';

let state;
let f2Handler = null;

export async function render(el, { args, App }) {
  state = { orderId: null, number: null, customer: null, items: [], notes: '', product: null, picker: null };
  if (args[0]) {
    const o = await api('GET', `/api/pedidos/${args[0]}`);
    if (o.status !== 'rascunho') { location.hash = `#/pedidos/${o.id}`; return; }
    state.orderId = o.id;
    state.number = o.number;
    state.notes = o.notes || '';
    if (o.customer_id) state.customer = { id: o.customer_id, code: o.customer_code, company_name: o.customer_name, credit_allowed: o.credit_allowed };
    state.items = o.items.map((it) => ({
      product_id: it.product_id, product_code: it.product_code, product_name: it.product_name, unit: it.unit, quantity: it.quantity,
      esf: it.esf, cil: it.cil, add: it.add, base: it.base, side: it.side, pair_group: it.pair_group,
      variant_desc: it.variant_desc, tier_label: it.tier_label, is_extended: it.is_extended,
      table_price_cents: it.table_price_cents, unit_price_cents: it.price_overridden ? it.unit_price_cents : null,
    }));
  }
  const canPrice = App.can('vendas.alterar_preco');
  const step = App.settings().grade_passo;
  const u = App.me.user;

  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Venda de balcão</div>
      <h1>${state.number ? `Rascunho ${esc(state.number)}` : 'Nova venda'}</h1>
      <p>Vendedor: <strong>${esc(u.name)}</strong> · data e hora registradas pelo servidor ao salvar.</p></div>
      <button class="btn" id="b-codes" title="Atalho: F2">Tabela de códigos <span class="badge">F2</span></button></div>
    <div class="pos">
      <section class="stack" aria-label="Itens">
        <div class="card">
          <div class="field" style="position:relative;margin-bottom:0">
            <label for="b-code">Código ou nome do produto</label>
            <input id="b-code" class="input-big" autocomplete="off" placeholder="Ex.: B52, MI1, Bloco AR…" aria-describedby="b-code-hint" role="combobox" aria-expanded="false" aria-controls="b-sug">
            <div class="hint" id="b-code-hint">Digite o código e pressione Enter para incluir. Também é possível buscar por nome, categoria ou grau (ex.: -2.00).</div>
            <div class="suggest" id="b-sug" role="listbox" hidden></div>
          </div>
        </div>
        <div class="card" id="b-product" hidden></div>
      </section>
      <aside class="ticket card" aria-label="Resumo do pedido">
        <div class="field" style="position:relative">
          <label for="b-cli">Cliente</label>
          <div id="b-cli-box"></div>
        </div>
        <div class="eyebrow" style="margin:0.4rem 0 0.2rem">Itens</div>
        <div id="b-lines"></div>
        <div id="b-total"></div>
        <div class="field" style="margin-top:0.6rem"><label for="b-notes">Observações</label><textarea id="b-notes" rows="2">${esc(state.notes)}</textarea></div>
        <div class="stack">
          <button class="btn btn-primary btn-lg btn-block" id="b-send">Encaminhar ao caixa</button>
          <div class="row">
            <button class="btn grow" id="b-draft">Salvar rascunho</button>
            <button class="btn btn-danger grow" id="b-cancel">${state.orderId ? 'Cancelar rascunho' : 'Limpar'}</button>
          </div>
        </div>
      </aside>
    </div>`;

  const code = el.querySelector('#b-code');
  const sug = el.querySelector('#b-sug');
  const productBox = el.querySelector('#b-product');

  let searchSeq = 0;
  const search = debounce(async () => {
    const seq = ++searchSeq;
    const q = code.value.trim();
    if (q.length < 1) { sug.hidden = true; code.setAttribute('aria-expanded', 'false'); return; }
    try {
      const list = await api('GET', `/api/produtos?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeq) return;
      sug.innerHTML = list.slice(0, 12).map((p) => `<button type="button" role="option" data-id="${p.id}">
        <span><strong class="mono">${esc(p.code || '—')}</strong> ${esc(p.name)}</span><span class="muted small">${esc(p.category_name)}</span></button>`).join('')
        || '<div class="empty small">Nenhum produto encontrado.</div>';
      sug.hidden = false;
      code.setAttribute('aria-expanded', 'true');
    } catch (e) { toastError(e); }
  }, 180);
  code.addEventListener('input', search);
  code.addEventListener('keydown', async (e) => {
    if (e.key === 'ArrowDown') { sug.querySelector('button')?.focus(); e.preventDefault(); }
    if (e.key === 'Escape') { sug.hidden = true; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = code.value.trim();
      if (!q) return;
      try {
        const p = await api('GET', `/api/produtos/codigo/${encodeURIComponent(q)}`);
        openProduct(p.id);
      } catch {
        const first = sug.querySelector('button[data-id]');
        if (first) openProduct(first.dataset.id); else toast(`Nenhum produto com o código "${q}".`, 'warn');
      }
    }
  });
  sug.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) openProduct(b.dataset.id); });
  sug.addEventListener('keydown', (e) => {
    const items = [...sug.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { items[Math.min(i + 1, items.length - 1)]?.focus(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { (i <= 0 ? code : items[i - 1]).focus(); e.preventDefault(); }
    if (e.key === 'Escape') { sug.hidden = true; code.focus(); }
  });

  async function openProduct(id) {
    searchSeq++;
    code.value = '';
    sug.hidden = true;
    code.setAttribute('aria-expanded', 'false');
    const p = await api('GET', `/api/produtos/${id}`);
    if (p.status !== 'ativo') { toast('Produto inativo ou em rascunho: não pode ser vendido.', 'warn'); return; }
    state.product = p;
    const img = p.packaging_image ? `/api/embalagem/${p.id}` : null;
    productBox.hidden = false;
    productBox.innerHTML = `<div class="product-head">${packagingHtml(p, img)}
      <div><div class="eyebrow">${esc(p.category_name)}</div><h2>${esc(p.name)}</h2>
        <div class="small muted" style="margin-top:0.2rem">Código <span class="mono">${esc(p.code || 'sem código')}</span>${p.code_status !== 'confirmado' ? ' <span class="badge badge-warn">código a confirmar</span>' : ''}${p.lens_index ? ` · índice ${esc(p.lens_index)}` : ''}</div>
        <div class="small" style="margin-top:0.4rem">${esc(p.specification || '')}</div></div></div>
      <div id="b-picker"></div>
      <div class="row-between" style="margin-top:0.8rem"><span class="small muted" id="b-stock"></span>
        <div class="row"><button class="btn btn-ghost" id="b-close">Fechar</button><button class="btn btn-primary" id="b-add" disabled>Adicionar ao pedido</button></div></div>`;
    const addBtn = productBox.querySelector('#b-add');
    let pending = null;
    state.picker = new GradePicker(productBox.querySelector('#b-picker'), p, {
      step, canEditPrice: canPrice,
      onChange: (lines) => { pending = lines; addBtn.disabled = !lines; showStock(lines); },
    });
    productBox.querySelector('#b-close').addEventListener('click', () => { productBox.hidden = true; code.focus(); });
    addBtn.addEventListener('click', () => {
      if (!pending) return;
      const custom = state.picker.customPrice();
      let priceOverride = null;
      if (custom !== null && custom !== '') {
        priceOverride = parseMoney(custom);
        if (priceOverride === null) { toast('Preço unitário inválido.', 'error'); return; }
      }
      for (const l of pending) {
        if (l.table_price_cents === null && priceOverride === null) { toast('Este grau não tem preço cadastrado. Peça ao gerente para cadastrar.', 'error'); return; }
        state.items.push({
          product_id: p.id, product_code: p.code, product_name: p.name, unit: l.unit, quantity: l.quantity,
          esf: l.esf, cil: l.cil, add: l.add, base: l.base, side: l.side || null, pair_group: l.pair_group,
          variant_desc: describeVariant(p, l), tier_label: l.tier.label, is_extended: l.tier.is_extended,
          table_price_cents: l.table_price_cents, unit_price_cents: priceOverride,
        });
      }
      toast(pending.length > 1 ? `${p.name}: OD e OE adicionados.` : `${p.name} adicionado.`);
      state.picker.reset();
      drawTicket();
      code.value = '';
      code.focus();
    });
    productBox.scrollIntoView({ block: 'nearest' });
    productBox.querySelector('select, input')?.focus();
  }

  const showStock = debounce(async (lines) => {
    const box = el.querySelector('#b-stock');
    if (!box) return;
    if (!lines || !App.can('estoque.ver', 'vendas.lancar')) { box.textContent = ''; return; }
    try {
      const parts = await Promise.all(lines.map(async (l) => {
        const q = new URLSearchParams({ product_id: l.product_id });
        for (const d of ['esf', 'cil', 'add', 'base', 'side']) if (l[d] !== undefined && l[d] !== null) q.set(d, l[d]);
        const r = await api('GET', `/api/estoque/disponivel?${q}`);
        const need = l.unit === 'par' ? l.quantity * 2 : l.quantity;
        return `${l.side ? l.side + ': ' : ''}estoque ${r.qty}${r.qty < need ? ' <span class="badge badge-warn">insuficiente</span>' : ''}`;
      }));
      box.innerHTML = parts.join(' · ');
    } catch { box.textContent = ''; }
  }, 200);

  // ----- Cliente -----
  const cliBox = el.querySelector('#b-cli-box');
  function drawCustomer() {
    if (state.customer) {
      cliBox.innerHTML = `<div class="row-between card" style="padding:0.55rem 0.75rem">
        <div><strong>${esc(state.customer.company_name)}</strong><div class="small muted mono">${esc(state.customer.code)}${state.customer.credit_allowed ? ' · conta liberada' : ''}</div></div>
        <button class="btn btn-ghost btn-sm" id="b-cli-x" aria-label="Remover cliente">Trocar</button></div>`;
      cliBox.querySelector('#b-cli-x').addEventListener('click', () => { state.customer = null; drawCustomer(); });
    } else {
      cliBox.innerHTML = `<input id="b-cli" placeholder="Código, nome ou CNPJ (opcional)" autocomplete="off">
        <div class="suggest" id="b-cli-sug" hidden></div><div class="hint">Sem cliente: venda para consumidor não identificado (não pode ser anotada em conta).</div>`;
      const inp = cliBox.querySelector('#b-cli');
      const s = cliBox.querySelector('#b-cli-sug');
      inp.addEventListener('input', debounce(async () => {
        if (!inp.value.trim()) { s.hidden = true; return; }
        const r = await api('GET', `/api/clientes?q=${encodeURIComponent(inp.value.trim())}&size=8`);
        s.innerHTML = r.rows.map((c) => `<button type="button" data-c='${esc(JSON.stringify({ id: c.id, code: c.code, company_name: c.company_name, credit_allowed: c.credit_allowed }))}'>
          <span><strong>${esc(c.company_name)}</strong></span><span class="mono small muted">${esc(c.code)}</span></button>`).join('') || '<div class="empty small">Nenhum cliente.</div>';
        s.hidden = false;
      }, 200));
      s.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-c]');
        if (!b) return;
        state.customer = JSON.parse(b.dataset.c);
        drawCustomer();
      });
    }
  }
  drawCustomer();

  // ----- Itens e totais -----
  function lineTotal(it) {
    const price = it.unit_price_cents ?? it.table_price_cents ?? 0;
    return price * it.quantity;
  }
  function drawTicket() {
    const lines = el.querySelector('#b-lines');
    if (!state.items.length) {
      lines.innerHTML = '<div class="empty small" style="padding:1rem 0">Nenhum item. Digite um código para começar.</div>';
    } else {
      lines.innerHTML = state.items.map((it, i) => {
        const price = it.unit_price_cents ?? it.table_price_cents;
        const lenses = it.unit === 'unidade' ? null : it.quantity * UNITS[it.unit].lenses;
        const unitTxt = it.unit === 'par' ? (it.quantity > 1 ? 'pares' : 'par') : it.unit === 'peca' ? (it.quantity > 1 ? 'peças' : 'peça') : 'un.';
        return `<div class="ticket-line">
          <div><div class="t">${it.side ? `<span class="badge ${it.side === 'OD' ? 'badge-info' : 'badge-warn'}">${it.side}</span> ` : ''}${esc(it.product_name)}</div>
            <div class="d"><span class="mono">${esc(it.product_code || '')}</span> ${esc(it.variant_desc || '')} ${it.is_extended ? '· <span class="warn-text">grau estendido</span>' : ''}</div>
            <div class="d">${it.quantity} ${unitTxt}${lenses !== null ? ` = ${lenses} lente${lenses > 1 ? 's' : ''}` : ''} × ${brl(price)}${it.unit_price_cents !== null && it.unit_price_cents !== undefined ? ' <span class="warn-text">(preço alterado)</span>' : ''}</div></div>
          <div class="num"><strong>${brl(lineTotal(it))}</strong></div>
          <button class="btn btn-ghost btn-sm" data-rm="${i}" aria-label="Remover item ${i + 1}">✕</button></div>`;
      }).join('');
      lines.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
        const it = state.items[Number(b.dataset.rm)];
        // Remover um lado de um par remove o vínculo do outro lado, mas mantém o item.
        state.items.splice(Number(b.dataset.rm), 1);
        if (it.pair_group) state.items.forEach((x) => { if (x.pair_group === it.pair_group) x.pair_group = null; });
        drawTicket();
      }));
    }
    const total = state.items.reduce((s, it) => s + lineTotal(it), 0);
    const lenses = state.items.reduce((s, it) => s + (it.unit === 'unidade' ? 0 : it.quantity * UNITS[it.unit].lenses), 0);
    const units = state.items.filter((it) => it.unit === 'unidade').reduce((s, it) => s + it.quantity, 0);
    el.querySelector('#b-total').innerHTML = `<div class="ticket-total"><span><span class="eyebrow">Total</span>
      <div class="small muted">${state.items.length} ite${state.items.length === 1 ? 'm' : 'ns'} · ${lenses} lente${lenses === 1 ? '' : 's'}${units ? ` · ${units} un. de produtos` : ''}</div></span>
      <span class="value">${brl(total)}</span></div>`;
  }
  drawTicket();

  function payload(extra = {}) {
    return {
      customer_id: state.customer?.id ?? null,
      notes: el.querySelector('#b-notes').value,
      items: state.items.map((it) => ({
        product_id: it.product_id, unit: it.unit, quantity: it.quantity, esf: it.esf, cil: it.cil, add: it.add, base: it.base,
        side: it.side, pair_group: it.pair_group, unit_price_cents: it.unit_price_cents ?? undefined,
      })),
      ...extra,
    };
  }

  async function save(extra) {
    if (!state.items.length) { toast('Inclua ao menos um item.', 'warn'); return null; }
    if (state.orderId) {
      await api('PUT', `/api/pedidos/${state.orderId}`, payload(extra));
      return state.orderId;
    }
    const r = await api('POST', '/api/pedidos', payload(extra));
    state.orderId = r.id;
    return r.id;
  }

  el.querySelector('#b-draft').addEventListener('click', async () => {
    try {
      const id = await save();
      if (id) { toast('Rascunho salvo.'); location.hash = `#/balcao/${id}`; }
    } catch (e) { toastError(e); }
  });

  el.querySelector('#b-cancel').addEventListener('click', async () => {
    if (!state.orderId) {
      if (state.items.length && !(await confirmDialog('Limpar venda', 'Remover todos os itens desta venda?', { confirmLabel: 'Limpar', danger: true }))) return;
      render(el, { args: [], App });
      return;
    }
    const motivo = await promptDialog('Cancelar rascunho', 'Motivo do cancelamento', { confirmLabel: 'Cancelar rascunho', danger: true });
    if (!motivo) return;
    try {
      await api('POST', `/api/pedidos/${state.orderId}/cancelar`, { motivo });
      toast('Rascunho cancelado.');
      location.hash = '#/balcao';
      render(el, { args: [], App });
    } catch (e) { toastError(e); }
  });

  el.querySelector('#b-send').addEventListener('click', async () => {
    if (!state.items.length) { toast('Inclua ao menos um item.', 'warn'); return; }
    const total = state.items.reduce((s, it) => s + lineTotal(it), 0);
    const lenses = state.items.reduce((s, it) => s + (it.unit === 'unidade' ? 0 : it.quantity * UNITS[it.unit].lenses), 0);
    const ok = await modal({
      title: 'Conferir antes de encaminhar',
      wide: true,
      body: `<div class="alert alert-warn" style="margin-bottom:0.9rem"><strong>Lembrete:</strong> confira cada item e peça ao cliente que verifique o pedido —
          produto, grau, lado (OD/OE), peça ou par e quantidade.</div>
        <div class="table-wrap"><table><thead><tr><th>Produto</th><th>Grau</th><th>Lado</th><th>Unid.</th><th class="num">Qtd</th><th class="num">Lentes</th><th class="num">Unitário</th><th class="num">Total</th></tr></thead>
        <tbody>${state.items.map((it) => `<tr><td>${esc(it.product_code || '')} ${esc(it.product_name)}</td><td>${esc(it.variant_desc || '—')}</td><td>${esc(it.side || '—')}</td>
          <td>${UNITS[it.unit].label}</td><td class="num">${it.quantity}</td><td class="num">${it.unit === 'unidade' ? '—' : it.quantity * UNITS[it.unit].lenses}</td>
          <td class="num">${brl(it.unit_price_cents ?? it.table_price_cents)}</td><td class="num">${brl(lineTotal(it))}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="5">Cliente: ${esc(state.customer?.company_name || 'não identificado')}</td><td class="num">${lenses}</td><td></td><td class="num">${brl(total)}</td></tr></tfoot></table></div>
        <label class="check" style="margin-top:1rem"><input type="checkbox" id="conf-ok"> Conferi os itens e o cliente verificou o pedido.</label>`,
      actions: [
        { label: 'Voltar e corrigir', value: false },
        {
          label: 'Encaminhar ao caixa', kind: 'primary',
          onClick: (close, m) => {
            if (!m.querySelector('#conf-ok').checked) { toast('Marque a confirmação de conferência.', 'warn'); return false; }
            return true;
          },
        },
      ],
    });
    if (!ok) return;
    await send(false);
  });

  async function send(acceptShortage) {
    try {
      const id = await save({ encaminhar: true, conferido: true, accept_shortage: acceptShortage });
      if (!id) return;
      toast('Pedido encaminhado ao caixa.');
      App.refreshCounts?.();
      location.hash = `#/pedidos/${id}`;
    } catch (e) {
      if (e.data?.order_id) state.orderId = e.data.order_id;
      if (e.status === 409 && e.data?.shortages) {
        const list = `<ul>${e.data.shortages.map((s) => `<li>${esc(s.item)} — disponível ${s.disponivel}, necessário ${s.necessario}</li>`).join('')}</ul>`;
        if (e.data.blocked) {
          await modal({ title: 'Estoque insuficiente', body: `<p>A regra da loja bloqueia vendas acima do estoque.</p>${list}<p class="small muted">O pedido ficou salvo como rascunho.</p>`, actions: [{ label: 'Entendi', kind: 'primary', value: true }] });
          if (state.orderId) location.hash = `#/balcao/${state.orderId}`;
          return;
        }
        const go = await modal({
          title: 'Estoque insuficiente',
          body: `<p>Estes itens excedem o estoque disponível:</p>${list}<p class="small muted">Se continuar, o estoque ficará negativo e o pedido registrará o aviso.</p>`,
          actions: [{ label: 'Voltar', value: false }, { label: 'Encaminhar mesmo assim', kind: 'danger', value: true }],
        });
        if (go) await send(true);
        else if (state.orderId) location.hash = `#/balcao/${state.orderId}`;
        return;
      }
      toastError(e);
    }
  }

  // ----- Tabela de códigos (botão ou F2) -----
  async function openCodes() {
    const [cats, list] = await Promise.all([api('GET', '/api/categorias'), api('GET', '/api/produtos')]);
    const range = (p) => {
      const prices = p.tiers.filter((t) => t.active && t.price_cents !== null).map((t) => t.price_cents);
      if (!prices.length) return '—';
      const min = Math.min(...prices), max = Math.max(...prices);
      return min === max ? brl(min) : `${brl(min)} a ${brl(max)}`;
    };
    const rows = (q) => {
      const t = q.trim().toLowerCase();
      return cats.map((c) => {
        const items = list.filter((p) => p.category_slug === c.slug && (!t || `${p.code || ''} ${p.name}`.toLowerCase().includes(t)));
        if (!items.length) return '';
        return `<tr><th colspan="4" style="position:static;padding-top:0.9rem">${esc(c.name)}</th></tr>${items.map((p) => `<tr class="clickable" data-pid="${p.id}" tabindex="0">
          <td class="mono nowrap"><strong style="font-size:1.05rem">${esc(p.code || '—')}</strong>${p.code_status !== 'confirmado' ? ' <span class="badge badge-warn">a confirmar</span>' : ''}</td>
          <td>${esc(p.name)}</td><td class="small muted">${esc(p.tiers.filter((x) => x.active).map((x) => tierSummary(p, x)).filter(Boolean).join(' • ') || '—')}</td>
          <td class="num nowrap">${range(p)}<span class="small muted"> /${p.unit_kind === 'unidade' ? 'un.' : 'peça'}</span></td></tr>`).join('')}`;
      }).join('') || '<tr><td colspan="4" class="empty">Nenhum produto encontrado.</td></tr>';
    };
    const picked = await modal({
      title: 'Tabela de códigos', wide: true,
      body: `<div class="row" style="margin-bottom:0.7rem"><div class="field grow" style="margin:0"><label for="tc-q" class="sr-only">Filtrar</label>
          <input id="tc-q" placeholder="Filtrar por código ou nome (ex.: MI, Foto AR, 1.67)" autocomplete="off"></div>
          <button class="btn btn-sm" id="tc-print" type="button">Imprimir</button></div>
        <p class="small muted" style="margin-bottom:0.5rem">Clique em uma linha (ou Enter) para lançar o produto. Preços por peça (1 lente); par = 2 lentes.</p>
        <div class="table-wrap" style="max-height:60vh" id="tc-box"><table id="tc-table"><thead><tr><th>Código</th><th>Produto</th><th>Grade</th><th class="num">Preço</th></tr></thead><tbody>${rows('')}</tbody></table></div>`,
      onOpen: (m, close) => {
        const q = m.querySelector('#tc-q');
        const body = m.querySelector('#tc-table tbody');
        q.addEventListener('input', () => { body.innerHTML = rows(q.value); });
        q.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { const first = body.querySelector('tr[data-pid]'); if (first) close(Number(first.dataset.pid)); }
          if (e.key === 'ArrowDown') { body.querySelector('tr[data-pid]')?.focus(); e.preventDefault(); }
        });
        body.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-pid]'); if (tr) close(Number(tr.dataset.pid)); });
        body.addEventListener('keydown', (e) => {
          const tr = e.target.closest('tr[data-pid]');
          if (!tr) return;
          if (e.key === 'Enter') close(Number(tr.dataset.pid));
          if (e.key === 'ArrowDown') { let n = tr.nextElementSibling; while (n && !n.dataset.pid) n = n.nextElementSibling; n?.focus(); e.preventDefault(); }
          if (e.key === 'ArrowUp') { let n = tr.previousElementSibling; while (n && !n.dataset.pid) n = n.previousElementSibling; (n || q).focus(); e.preventDefault(); }
        });
        m.querySelector('#tc-print').addEventListener('click', () => {
          const w = window.open('', '_blank');
          if (!w) { toast('Permita janelas pop-up para imprimir.', 'warn'); return; }
          w.document.write(`<!doctype html><meta charset="utf-8"><title>Tabela de códigos OptiPrime</title>
            <style>body{font:12px Arial,sans-serif;margin:16px}h1{font-size:16px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}th[colspan]{background:#eee}td.num{text-align:right}.badge{font-size:10px;color:#a60}.small,.muted{color:#555}</style>
            <h1>OptiPrime — Tabela de códigos</h1><table>${m.querySelector('#tc-table').innerHTML}</table>`);
          w.document.close();
          w.print();
        });
      },
    });
    if (picked) openProduct(picked);
  }
  el.querySelector('#b-codes').addEventListener('click', () => openCodes().catch(toastError));
  if (f2Handler) document.removeEventListener('keydown', f2Handler);
  const onKey = (e) => {
    if (e.key !== 'F2') return;
    if (!el.querySelector('#b-codes')) { document.removeEventListener('keydown', onKey); f2Handler = null; return; }
    e.preventDefault();
    if (!document.querySelector('.modal-backdrop')) openCodes().catch(toastError);
  };
  document.addEventListener('keydown', onKey);
  f2Handler = onKey;

  code.focus();
}
