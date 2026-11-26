import { api, esc, brl, fmtDateTime, toast, toastError, modal, promptDialog, statusBadge, debounce } from '/shared/ui.js';
import { UNITS } from '/shared/grade.js';
import { openPaymentModal, METHODS } from './pagamento.js';

const STATUS = {
  rascunho: 'Rascunho', recebido: 'Recebido', em_analise: 'Em análise', aguardando_caixa: 'Aguardando caixa',
  confirmado: 'Confirmado', separado: 'Separado', concluido: 'Concluído', cancelado: 'Cancelado',
};
const ACTIONS = {
  criado: 'Pedido criado', editado: 'Itens editados', encaminhado_caixa: 'Encaminhado ao caixa', pagamento: 'Pagamento registrado',
  quitado: 'Quitado', estorno_pagamento: 'Pagamento estornado', reaberto_por_estorno: 'Reaberto após estorno',
  reaberto_correcao: 'Reaberto para correção', cancelado: 'Cancelado', status_em_analise: 'Em análise',
  status_confirmado: 'Confirmado (estoque baixado)', status_separado: 'Separado', status_concluido: 'Concluído',
};

export async function render(el, ctx) {
  if (ctx.args[0]) return renderDetail(el, ctx, Number(ctx.args[0]));
  return renderList(el, ctx);
}

async function renderList(el, { query }) {
  const f = { q: query.q || '', status: query.status || '', origin: query.origin || '', de: query.de || '', ate: query.ate || '', page: Number(query.page) || 1 };
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Pedidos</div><h1>Pedidos de balcão e do site</h1>
    <p>Data mostrada = data original do pedido. Pagamentos têm data própria no detalhe.</p></div></div>
    <div class="card" style="margin-bottom:1rem"><form class="grid grid-4" id="pf">
      <div class="field"><label for="pf-q">Busca</label><input id="pf-q" value="${esc(f.q)}" placeholder="Número, cliente, código"></div>
      <div class="field"><label for="pf-s">Situação</label><select id="pf-s"><option value="">Todas</option>
        ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}
        <option value="em_analise,confirmado,separado" ${f.status === 'em_analise,confirmado,separado' ? 'selected' : ''}>Site em andamento</option></select></div>
      <div class="field"><label for="pf-o">Origem</label><select id="pf-o"><option value="">Todas</option>
        <option value="balcao" ${f.origin === 'balcao' ? 'selected' : ''}>Balcão</option><option value="site" ${f.origin === 'site' ? 'selected' : ''}>Site</option></select></div>
      <div class="row" style="align-items:end"><div class="field grow"><label for="pf-de">De</label><input id="pf-de" type="date" value="${esc(f.de)}"></div>
        <div class="field grow"><label for="pf-ate">Até</label><input id="pf-ate" type="date" value="${esc(f.ate)}"></div></div>
    </form></div>
    <div class="card flush"><div class="table-wrap" id="pl"></div></div>`;
  const load = async () => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    const r = await api('GET', `/api/pedidos?${qs}`);
    const box = el.querySelector('#pl');
    if (!r.rows.length) { box.innerHTML = '<div class="empty"><h3>Nenhum pedido</h3><p>Ajuste os filtros ou lance uma venda no balcão.</p></div>'; return; }
    box.innerHTML = `<table><thead><tr><th>Pedido</th><th>Data do pedido</th><th>Origem</th><th>Cliente</th><th>Vendedor</th><th>Situação</th><th class="num">Lentes</th><th class="num">Total</th><th class="num">Em aberto</th></tr></thead>
      <tbody>${r.rows.map((o) => `<tr class="clickable" data-id="${o.id}" tabindex="0"><td class="mono nowrap">${esc(o.number)}</td><td class="nowrap">${fmtDateTime(o.created_at)}</td>
        <td>${o.origin === 'site' ? '<span class="badge badge-info">Site</span>' : 'Balcão'}</td><td>${esc(o.customer_name || '—')}</td><td>${esc(o.seller_name || '—')}</td>
        <td>${statusBadge(o.status, o.status_label)}</td><td class="num">${o.lenses_count}</td><td class="num">${brl(o.total_cents)}</td>
        <td class="num ${o.due_cents > 0 ? 'red' : ''}">${o.due_cents > 0 ? brl(o.due_cents) : '—'}</td></tr>`).join('')}</tbody></table>
      <div class="pager" style="padding:0.6rem 1rem"><span class="small muted">${r.total} pedido(s)</span>
        <div class="row"><button class="btn btn-sm" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Anterior</button><span class="small">Página ${r.page} de ${Math.max(1, Math.ceil(r.total / r.size))}</span>
        <button class="btn btn-sm" data-pg="1" ${r.page * r.size >= r.total ? 'disabled' : ''}>Próxima</button></div></div>`;
    box.querySelectorAll('tr[data-id]').forEach((tr) => {
      const open = () => { location.hash = `#/pedidos/${tr.dataset.id}`; };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
    box.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { f.page += Number(b.dataset.pg); load(); }));
  };
  const form = el.querySelector('#pf');
  const sync = () => {
    f.q = form.querySelector('#pf-q').value; f.status = form.querySelector('#pf-s').value; f.origin = form.querySelector('#pf-o').value;
    f.de = form.querySelector('#pf-de').value; f.ate = form.querySelector('#pf-ate').value; f.page = 1;
    load().catch(toastError);
  };
  form.addEventListener('input', debounce(sync, 300));
  form.addEventListener('submit', (e) => e.preventDefault());
  await load();
}

async function renderDetail(el, { App }, id) {
  const o = await api('GET', `/api/pedidos/${id}`);
  const can = (...p) => App.can(...p);
  const b = o.balance;
  const btns = [];
  if (o.status === 'rascunho' && can('vendas.lancar')) btns.push('<a class="btn btn-primary" href="#/balcao/' + o.id + '">Continuar no balcão</a>');
  if (['aguardando_caixa', 'confirmado', 'separado'].includes(o.status) && b.due_cents > 0 && can('caixa.receber')) btns.push('<button class="btn btn-primary" data-a="pagar">Receber pagamento</button>');
  if (o.origin === 'site') {
    if (o.status === 'recebido' && can('pedidos.site.atender')) btns.push('<button class="btn btn-primary" data-s="em_analise">Iniciar análise</button>');
    if (o.status === 'em_analise' && can('pedidos.site.atender')) btns.push('<button class="btn btn-primary" data-s="confirmado">Confirmar (baixa estoque)</button>');
    if (o.status === 'confirmado' && can('pedidos.site.separar')) btns.push('<button class="btn btn-primary" data-s="separado">Marcar como separado</button>');
    if (o.status === 'separado' && can('pedidos.concluir')) btns.push(`<button class="btn ${b.due_cents === 0 ? 'btn-primary' : ''}" data-s="concluido">Concluir</button>`);
  }
  if (o.status === 'aguardando_caixa' && b.settled_cents === 0 && can('vendas.corrigir')) btns.push('<button class="btn" data-a="reabrir">Reabrir para correção</button>');
  if (o.status !== 'cancelado') {
    const paid = b.settled_cents !== 0 || o.status === 'concluido';
    if (paid ? can('vendas.cancelar_pago') : can('vendas.cancelar', 'pedidos.site.atender') || (o.status === 'rascunho' && o.seller_id === App.me.user.id)) {
      btns.push(`<button class="btn btn-danger" data-a="cancelar">${paid ? 'Cancelar com estorno' : 'Cancelar pedido'}</button>`);
    }
  }
  btns.push('<button class="btn btn-ghost" data-a="imprimir">Imprimir</button>');

  el.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/pedidos">Pedidos</a> › ${o.origin === 'site' ? 'Site' : 'Balcão'}</div>
      <h1 class="row">Pedido <span class="mono">${esc(o.number)}</span> ${statusBadge(o.status, o.status_label)}</h1>
      <p>Data original do pedido: <strong>${fmtDateTime(o.created_at)}</strong>${o.submitted_at ? ` · encaminhado/confirmado ${fmtDateTime(o.submitted_at)} por ${esc(o.submitted_by_name || '—')}` : ''}</p></div>
      <div class="row">${btns.join('')}</div></div>
    ${o.stock_warning ? `<div class="alert alert-warn" style="margin-bottom:1rem"><strong>Vendido acima do estoque:</strong> ${o.stock_warning.map((s) => `${esc(s.item)} (disp. ${s.disponivel}, nec. ${s.necessario})`).join('; ')}</div>` : ''}
    ${o.status === 'cancelado' ? `<div class="alert alert-red" style="margin-bottom:1rem"><strong>Cancelado</strong> em ${fmtDateTime(o.canceled_at)} por ${esc(o.canceled_by_name || 'cliente (site)')}: ${esc(o.cancel_reason)}</div>` : ''}
    <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(280px,1fr)">
      <div class="stack">
        <div class="card flush"><div class="card-head"><h2>Itens</h2><span class="small muted">${o.lenses_count} lente(s) no total</span></div>
          <div class="table-wrap"><table><thead><tr><th>#</th><th>Produto</th><th>Grau</th><th>Lado</th><th>Unidade</th><th class="num">Qtd</th><th class="num">Lentes</th><th class="num">Unitário</th><th class="num">Total</th></tr></thead>
          <tbody>${o.items.map((it) => `<tr><td>${it.line_no}</td><td><span class="mono">${esc(it.product_code || '')}</span> ${esc(it.product_name)}${it.is_extended ? ' <span class="badge badge-warn">estendido</span>' : ''}</td>
            <td>${esc(it.variant_desc || '—')}</td><td>${it.side ? `<span class="badge ${it.side === 'OD' ? 'badge-info' : 'badge-warn'}">${it.side}</span>` : '—'}</td>
            <td>${UNITS[it.unit].label}</td><td class="num">${it.quantity}</td><td class="num">${it.unit === 'unidade' ? '—' : it.stock_units}</td>
            <td class="num">${brl(it.unit_price_cents)}${it.price_overridden ? `<div class="small warn-text">tabela ${brl(it.table_price_cents)}</div>` : ''}</td><td class="num">${brl(it.line_total_cents)}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="8">Total do pedido</td><td class="num">${brl(o.total_cents)}</td></tr></tfoot></table></div></div>
        <div class="card flush"><div class="card-head"><h2>Pagamentos</h2></div>
          ${o.payments.length ? `<div class="table-wrap"><table><thead><tr><th>Data do pagamento</th><th>Meio</th><th class="num">Valor</th><th>Responsável</th><th>Obs.</th><th></th></tr></thead>
          <tbody>${o.payments.map((p) => `<tr><td class="nowrap">${fmtDateTime(p.received_at)}</td><td>${esc(p.method_label)}${p.method === 'conta' ? ' <span class="badge">não entra no caixa</span>' : ''}</td>
            <td class="num ${p.amount_cents < 0 ? 'red' : ''}">${brl(p.amount_cents)}${p.tendered_cents ? `<div class="small muted">entregue ${brl(p.tendered_cents)} · troco ${brl(p.tendered_cents - p.amount_cents)}</div>` : ''}</td>
            <td>${esc(p.user_name)}</td><td class="small">${esc(p.note || '')}${p.reversed_by_payment_id ? ' <span class="badge badge-red">estornado</span>' : ''}</td>
            <td>${can('caixa.estornar') && p.amount_cents > 0 && !p.reversed_by_payment_id && o.status !== 'cancelado' ? `<button class="btn btn-ghost btn-sm" data-rev="${p.id}">Estornar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty small">Nenhum pagamento registrado.</div>'}</div>
      </div>
      <div class="stack">
        <div class="card"><h2 style="margin-bottom:0.7rem">Resumo</h2><dl class="kv">
          <dt>Cliente</dt><dd>${o.customer_id ? `<a href="#/clientes/${o.customer_id}">${esc(o.customer_name)}</a> <span class="mono small">${esc(o.customer_code)}</span>` : 'Não identificado'}</dd>
          <dt>Vendedor</dt><dd>${esc(o.seller_name || (o.origin === 'site' ? 'Pedido do site' : '—'))}</dd>
          <dt>Total</dt><dd>${brl(o.total_cents)}</dd>
          <dt>Recebido</dt><dd>${brl(b.received_cents)}</dd>
          <dt>Anotado em conta</dt><dd>${brl(b.on_account_cents)}</dd>
          <dt>Em aberto</dt><dd class="${b.due_cents > 0 && o.status !== 'cancelado' && o.status !== 'rascunho' ? 'red' : ''}"><strong>${brl(o.status === 'cancelado' ? 0 : b.due_cents)}</strong></dd>
          ${o.concluded_at ? `<dt>Concluído</dt><dd>${fmtDateTime(o.concluded_at)} · ${esc(o.concluded_by_name || '')}</dd>` : ''}
        </dl>
        ${o.notes ? `<div style="margin-top:0.8rem"><div class="eyebrow">Observações internas</div><p class="small">${esc(o.notes)}</p></div>` : ''}
        ${o.customer_notes ? `<div style="margin-top:0.8rem"><div class="eyebrow">Observação do cliente</div><p class="small">${esc(o.customer_notes)}</p></div>` : ''}</div>
        <div class="card"><h2 style="margin-bottom:0.6rem">Histórico</h2><ul class="timeline">
          ${o.events.map((e) => `<li><strong>${esc(ACTIONS[e.action] || e.action)}</strong>${e.to_status && e.to_status !== e.from_status ? ` → ${esc(STATUS[e.to_status])}` : ''}
            <div class="muted">${fmtDateTime(e.at)} · ${esc(e.actor_name || 'sistema')}</div>
            ${e.details?.motivo ? `<div>Motivo: ${esc(e.details.motivo)}</div>` : ''}
            ${e.details?.pagamentos ? `<div>${e.details.pagamentos.map((p) => `${esc((METHODS.find((m) => m[0] === p.meio) || [])[1] || p.meio)} ${brl(p.valor_centavos)}`).join(' + ')}</div>` : ''}
            ${e.details?.itens_antes ? `<details><summary class="small">Ver itens antes/depois</summary><div class="small">Antes: ${e.details.itens_antes.map(esc).join('<br>')}<br>Depois: ${e.details.itens_depois.map(esc).join('<br>')}</div></details>` : ''}</li>`).join('')}
        </ul></div>
      </div>
    </div>`;

  const reload = () => { App.refreshCounts?.(); renderDetail(el, { App }, id); };
  el.querySelectorAll('[data-s]').forEach((btn) => btn.addEventListener('click', () => transition(btn.dataset.s)));
  async function transition(to, accept = false) {
    try {
      await api('POST', `/api/pedidos/${id}/status`, { to, accept_shortage: accept });
      toast(`Pedido ${STATUS[to].toLowerCase()}.`);
      reload();
    } catch (e) {
      if (e.status === 409 && e.data?.needs_confirmation) {
        const go = await modal({
          title: 'Estoque insuficiente',
          body: `<ul>${e.data.shortages.map((s) => `<li>${esc(s.item)} — disponível ${s.disponivel}, necessário ${s.necessario}</li>`).join('')}</ul><p class="small muted">Confirmar deixará o estoque negativo, com o aviso registrado no pedido.</p>`,
          actions: [{ label: 'Voltar', value: false }, { label: 'Confirmar mesmo assim', kind: 'danger', value: true }],
        });
        if (go) transition(to, true);
      } else toastError(e);
    }
  }
  el.querySelector('[data-a="pagar"]')?.addEventListener('click', async () => { if (await openPaymentModal({ ...o, customer_name: o.customer_name })) reload(); });
  el.querySelector('[data-a="reabrir"]')?.addEventListener('click', async () => {
    const motivo = await promptDialog('Reabrir para correção', 'O que precisa ser corrigido?', { hint: 'O estoque baixado será devolvido e o pedido volta a rascunho. Fica registrado no histórico.' });
    if (!motivo) return;
    try { await api('POST', `/api/pedidos/${id}/reabrir`, { motivo }); toast('Pedido reaberto como rascunho.'); location.hash = `#/balcao/${id}`; } catch (e) { toastError(e); }
  });
  el.querySelector('[data-a="cancelar"]')?.addEventListener('click', async () => {
    const paid = b.settled_cents !== 0 || o.status === 'concluido';
    const motivo = await promptDialog(paid ? 'Cancelar com estorno' : 'Cancelar pedido', 'Motivo do cancelamento', {
      danger: true, confirmLabel: 'Cancelar pedido',
      hint: paid ? 'Todos os pagamentos e valores anotados em conta serão estornados com novas linhas, e o estoque será devolvido. Nada é apagado.' : 'O estoque baixado (se houver) será devolvido.',
    });
    if (!motivo) return;
    try { await api('POST', `/api/pedidos/${id}/cancelar`, { motivo }); toast('Pedido cancelado.'); reload(); } catch (e) { toastError(e); }
  });
  el.querySelectorAll('[data-rev]').forEach((btn) => btn.addEventListener('click', async () => {
    const motivo = await promptDialog('Estornar pagamento', 'Motivo do estorno', { danger: true, confirmLabel: 'Estornar', hint: 'Cria um lançamento negativo com data de hoje. O pagamento original continua no histórico.' });
    if (!motivo) return;
    try { await api('POST', `/api/pagamentos/${btn.dataset.rev}/estornar`, { motivo }); toast('Pagamento estornado.'); reload(); } catch (e) { toastError(e); }
  }));
  el.querySelector('[data-a="imprimir"]').addEventListener('click', () => window.print());
}
