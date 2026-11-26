import { api, esc, brl, fmtDateTime, toast, toastError, modal, parseMoney, moneyInput, debounce, statusBadge, promptDialog } from '/shared/ui.js';
import { openPaymentModal } from './pagamento.js';

const CASH = [['pix', 'Pix'], ['debito', 'Cartão de débito'], ['credito', 'Cartão de crédito'], ['dinheiro', 'Dinheiro']];

export async function render(el, { App, query }) {
  const tabs = [];
  if (App.can('caixa.receber')) tabs.push(['fila', 'Fila do caixa'], ['conta', 'Receber conta de cliente']);
  if (App.can('caixa.fechar')) tabs.push(['fechamento', 'Conferência e fechamento'], ['historico', 'Fechamentos anteriores']);
  let tab = tabs.find((t) => t[0] === query.aba)?.[0] || tabs[0][0];
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Caixa</div><h1>Caixa</h1>
    <p>Pagamentos guardam data e hora próprias; a data original do pedido nunca muda.</p></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab" role="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>
    <div id="cx"></div>`;
  const box = el.querySelector('#cx');
  const show = async (t) => {
    tab = t;
    el.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    box.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      if (t === 'fila') await fila(box, App);
      if (t === 'conta') await conta(box, App);
      if (t === 'fechamento') await fechamento(box, App);
      if (t === 'historico') await historico(box);
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  el.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  await show(tab);
}

async function fila(box, App) {
  const list = await api('GET', '/api/caixa/fila');
  if (!list.length) { box.innerHTML = '<div class="card empty"><h3>Fila vazia</h3><p>Nenhum pedido aguardando pagamento.</p></div>'; return; }
  box.innerHTML = `<div class="card flush"><div class="table-wrap"><table><thead><tr><th>Pedido</th><th>Data do pedido</th><th>Origem</th><th>Cliente</th><th>Vendedor</th><th>Situação</th><th class="num">Total</th><th class="num">Em aberto</th><th></th></tr></thead>
    <tbody>${list.map((o) => `<tr><td class="mono"><a href="#/pedidos/${o.id}">${esc(o.number)}</a></td><td class="nowrap">${fmtDateTime(o.created_at)}</td>
      <td>${o.origin === 'site' ? '<span class="badge badge-info">Site</span>' : 'Balcão'}</td><td>${esc(o.customer_name || 'não identificado')}</td><td>${esc(o.seller_name || '—')}</td>
      <td>${statusBadge(o.status, o.status_label)}</td><td class="num">${brl(o.total_cents)}</td><td class="num red"><strong>${brl(o.due_cents)}</strong></td>
      <td><button class="btn btn-primary btn-sm" data-pay="${o.id}">Receber</button></td></tr>`).join('')}</tbody></table></div></div>`;
  box.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const o = await api('GET', `/api/pedidos/${b.dataset.pay}`);
      if (await openPaymentModal(o)) { App.refreshCounts?.(); fila(box, App); }
    } catch (e) { toastError(e); }
  }));
}

async function conta(box) {
  box.innerHTML = `<div class="grid grid-2"><div class="card"><h2 style="margin-bottom:0.8rem">Pagamento posterior de conta</h2>
      <p class="small muted" style="margin-bottom:0.8rem">Use quando o cliente paga compras que foram anotadas na conta. O valor entra no caixa pelo meio escolhido e reduz o saldo da conta.</p>
      <div class="field" style="position:relative"><label for="cc-q">Cliente</label><input id="cc-q" placeholder="Código, nome ou CNPJ" autocomplete="off"><div class="suggest" id="cc-sug" hidden></div></div>
      <div id="cc-form"></div></div><div id="cc-ledger"></div></div>`;
  const q = box.querySelector('#cc-q');
  const sug = box.querySelector('#cc-sug');
  q.addEventListener('input', debounce(async () => {
    if (!q.value.trim()) { sug.hidden = true; return; }
    const r = await api('GET', `/api/clientes?q=${encodeURIComponent(q.value.trim())}&size=8`);
    sug.innerHTML = r.rows.map((c) => `<button type="button" data-id="${c.id}"><span><strong>${esc(c.company_name)}</strong> <span class="mono small">${esc(c.code)}</span></span>
      <span class="small ${c.balance_cents > 0 ? 'red' : 'muted'}">${c.balance_cents !== undefined ? brl(c.balance_cents) : ''}</span></button>`).join('') || '<div class="empty small">Nenhum cliente.</div>';
    sug.hidden = false;
  }, 200));
  sug.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) { sug.hidden = true; pick(Number(b.dataset.id)); } });

  async function pick(id) {
    const c = await api('GET', `/api/clientes/${id}`);
    q.value = `${c.company_name} (${c.code})`;
    const bal = c.account?.balance_cents ?? 0;
    box.querySelector('#cc-form').innerHTML = `<div class="sum-box" style="grid-template-columns:1fr 1fr"><div><div class="small muted">Saldo em aberto</div><div class="v ${bal > 0 ? 'red' : ''}">${brl(bal)}</div></div>
      <div><div class="small muted">Total anotado / pago</div><div class="v small">${brl(c.account?.charged_cents ?? 0)} / ${brl(c.account?.paid_cents ?? 0)}</div></div></div>
      ${bal > 0 ? `<div class="grid grid-2"><div class="field"><label for="cc-m">Meio</label><select id="cc-m">${CASH.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="field"><label for="cc-v">Valor (R$)</label><input id="cc-v" inputmode="decimal" value="${moneyInput(bal)}"></div></div>
      <div class="field"><label for="cc-n">Observação</label><input id="cc-n"></div>
      <button class="btn btn-primary" id="cc-ok">Registrar pagamento da conta</button>` : '<div class="alert alert-ok">Sem saldo em aberto.</div>'}`;
    box.querySelector('#cc-ok')?.addEventListener('click', async () => {
      const v = parseMoney(box.querySelector('#cc-v').value);
      if (!v) { toast('Informe o valor.', 'error'); return; }
      try {
        const r = await api('POST', `/api/clientes/${id}/conta/pagamentos`, { method: box.querySelector('#cc-m').value, amount_cents: v, note: box.querySelector('#cc-n').value });
        toast(`Pagamento registrado. Saldo atual: ${brl(r.account.balance_cents)}.`);
        pick(id);
      } catch (e) { toastError(e); }
    });
    const led = c.ledger || [];
    box.querySelector('#cc-ledger').innerHTML = `<div class="card flush"><div class="card-head"><h2>Extrato da conta</h2></div>
      ${led.length ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Lançamento</th><th class="num">Valor</th><th class="num">Saldo</th></tr></thead>
      <tbody>${led.slice().reverse().map((l) => `<tr><td class="nowrap">${fmtDateTime(l.at)}</td><td>${ledgerLabel(l)}</td><td class="num">${brl(l.amount_cents)}</td><td class="num">${brl(l.balance_cents)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty small">Sem lançamentos.</div>'}</div>`;
  }
}

export function ledgerLabel(l) {
  const m = { pix: 'Pix', debito: 'débito', credito: 'crédito', dinheiro: 'dinheiro' };
  if (l.type === 'compra_anotada') return `Compra anotada · pedido <a href="#/pedidos/${l.order_id}">${esc(l.order_number)}</a>`;
  if (l.type === 'estorno_compra_anotada') return `Estorno de compra anotada · pedido ${esc(l.order_number)}`;
  if (l.type === 'pagamento') return `Pagamento (${m[l.method]}) · ${esc(l.user_name || '')}`;
  if (l.type === 'devolucao_credito') return `Devolução de crédito ao cliente (${m[l.method]}) · ${esc(l.user_name || '')}`;
  return `Estorno de pagamento (${m[l.method]})`;
}

async function fechamento(box, App) {
  const p = await api('GET', '/api/caixa/fechamento/previa');
  const needAuth = !App.can('caixa.autorizar');
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="row-between"><div>
      <div class="eyebrow">Período deste fechamento</div>
      <h2>${p.first_closure ? 'Desde o início da operação' : `De ${fmtDateTime(p.period_start_exclusive)}`} até ${fmtDateTime(p.period_end)}</h2>
      <p class="small muted">Começa onde o último fechamento terminou. Pagamentos registrados depois desta prévia ficarão para o próximo fechamento.</p></div>
      <button class="btn" id="fx-refresh">Atualizar prévia</button></div></div>
    <div class="grid" style="grid-template-columns:minmax(0,1.4fr) minmax(280px,1fr)">
      <div class="card flush"><div class="card-head"><h2>Conferência por meio</h2></div><div class="table-wrap">
        <table class="close-table"><thead><tr><th>Meio</th><th class="num">Registrado no sistema</th><th class="num">De pedidos</th><th class="num">De contas</th><th class="num" style="min-width:130px">Conferido (R$)</th><th class="num">Diferença</th></tr></thead>
        <tbody>${CASH.map(([k, l]) => `<tr><td>${l}</td><td class="num" data-exp="${k}">${brl(p.expected[k])}</td><td class="num small muted">${brl(p.from_orders[k])}</td><td class="num small muted">${brl(p.from_accounts[k])}</td>
          <td><input aria-label="Valor conferido de ${l}" inputmode="decimal" data-c="${k}" placeholder="0,00"></td><td class="num" data-d="${k}">—</td></tr>`).join('')}
          <tr><td>Fundo de troco (opcional)</td><td class="num muted small" colspan="3">Somado ao esperado em dinheiro</td><td><input aria-label="Fundo de troco" inputmode="decimal" id="fx-fundo" placeholder="0,00"></td><td></td></tr></tbody>
        <tfoot><tr><td>Total</td><td class="num" id="fx-exp-t">${brl(CASH.reduce((s, [k]) => s + p.expected[k], 0))}</td><td colspan="2"></td><td class="num" id="fx-c-t">—</td><td class="num" id="fx-d-t">—</td></tr></tfoot></table></div>
        <div style="padding:1rem 1.2rem">
          <div class="field"><label for="fx-notes">Observações ${'<span class="muted small">(obrigatórias se houver diferença)</span>'}</label><textarea id="fx-notes"></textarea></div>
          ${needAuth ? `<div class="alert alert-info" style="margin-bottom:0.8rem">O fechamento precisa ser autorizado por um gerente ou CEO, que informa as próprias credenciais aqui.</div>
            <div class="grid grid-2"><div class="field"><label for="fx-au">Usuário do autorizador</label><input id="fx-au" autocomplete="off" autocapitalize="none"></div>
            <div class="field"><label for="fx-ap">Senha do autorizador</label><input id="fx-ap" type="password" autocomplete="off"></div></div>` : `<p class="small muted" style="margin-bottom:0.8rem">Você tem permissão para autorizar: o fechamento será registrado como realizado e autorizado por você.</p>`}
          <button class="btn btn-primary btn-lg" id="fx-ok">Concluir fechamento</button></div></div>
      <div class="stack">
        <div class="card"><h3 style="margin-bottom:0.5rem">Fora do caixa</h3><dl class="kv">
          <dt>Anotado em contas</dt><dd><strong>${brl(p.on_account)}</strong> <span class="small muted">a receber, não é dinheiro</span></dd>
          <dt>Estornos no período</dt><dd>${brl(p.reversals)}</dd></dl></div>
        <div class="card flush"><div class="card-head"><h3>Pendentes (todos os períodos)</h3><span class="badge ${p.pending.length ? 'badge-warn' : 'badge-ok'}">${p.pending.length}</span></div>
          ${p.pending.length ? `<div class="table-wrap"><table><tbody>${p.pending.map((x) => `<tr><td class="mono"><a href="#/pedidos/${x.id}">${esc(x.number)}</a></td><td class="small">${esc(x.customer_name || '—')}</td><td class="num red">${brl(x.due_cents)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Nenhum pedido com valor em aberto.</div>'}</div>
        <div class="card flush"><div class="card-head"><h3>Pedidos do período</h3><span class="small muted">${p.orders.length}</span></div>
          ${p.orders.length ? `<div class="table-wrap" style="max-height:300px"><table><tbody>${p.orders.map((o) => `<tr><td class="mono"><a href="#/pedidos/${o.id}">${esc(o.number)}</a></td><td>${statusBadge(o.status, o.status_label)}</td><td class="num">${brl(o.total_cents)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Nenhum pedido no período.</div>'}</div>
      </div></div>`;
  const recalc = () => {
    const fundo = parseMoney(box.querySelector('#fx-fundo').value) || 0;
    let ct = 0, et = 0, all = true;
    for (const [k] of CASH) {
      const exp = p.expected[k] + (k === 'dinheiro' ? fundo : 0);
      et += exp;
      const raw = box.querySelector(`[data-c="${k}"]`).value;
      const c = parseMoney(raw);
      const cell = box.querySelector(`[data-d="${k}"]`);
      box.querySelector(`[data-exp="${k}"]`).textContent = brl(exp);
      if (raw.trim() === '' || c === null) { cell.textContent = '—'; cell.className = 'num'; all = false; continue; }
      ct += c;
      const d = c - exp;
      cell.textContent = (d > 0 ? '+' : '') + brl(d);
      cell.className = `num ${d === 0 ? 'diff-zero' : d > 0 ? 'diff-pos' : 'diff-neg'}`;
    }
    box.querySelector('#fx-exp-t').textContent = brl(et);
    box.querySelector('#fx-c-t').textContent = all ? brl(ct) : '—';
    const dt = box.querySelector('#fx-d-t');
    dt.textContent = all ? (ct - et > 0 ? '+' : '') + brl(ct - et) : '—';
    dt.className = `num ${all ? (ct === et ? 'diff-zero' : ct > et ? 'diff-pos' : 'diff-neg') : ''}`;
  };
  box.addEventListener('input', recalc);
  box.querySelector('#fx-refresh').addEventListener('click', () => fechamento(box, App));
  box.querySelector('#fx-ok').addEventListener('click', async () => {
    const counted = {};
    for (const [k, l] of CASH) {
      const v = parseMoney(box.querySelector(`[data-c="${k}"]`).value);
      if (v === null) { toast(`Informe o valor conferido de ${l} (use 0 se não houve).`, 'error'); return; }
      counted[k] = v;
    }
    const body = { period_end: p.period_end, counted, fundo_troco: parseMoney(box.querySelector('#fx-fundo').value) || 0, notes: box.querySelector('#fx-notes').value };
    if (needAuth) body.authorizer = { username: box.querySelector('#fx-au').value.trim(), password: box.querySelector('#fx-ap').value };
    const ok = await modal({
      title: 'Concluir fechamento',
      body: '<p>Depois de concluído, o fechamento <strong>não pode ser alterado nem apagado</strong>. Correções futuras entram como observações adicionais.</p>',
      actions: [{ label: 'Voltar', value: false }, { label: 'Concluir', kind: 'primary', value: true }],
    });
    if (!ok) return;
    try {
      await api('POST', '/api/caixa/fechamentos', body);
      toast('Fechamento concluído e registrado.');
      historicoTab();
    } catch (e) { toastError(e); }
  });
  function historicoTab() { document.querySelector('.tab[data-t="historico"]')?.click(); }
}

async function historico(box) {
  const list = await api('GET', '/api/caixa/fechamentos');
  if (!list.length) { box.innerHTML = '<div class="card empty"><h3>Nenhum fechamento ainda</h3></div>'; return; }
  box.innerHTML = `<div class="card flush"><div class="table-wrap"><table><thead><tr><th>Nº</th><th>Período</th><th>Realizado por</th><th>Autorizado por</th><th class="num">Esperado</th><th class="num">Conferido</th><th class="num">Diferença</th><th class="num">Anotado em conta</th><th></th></tr></thead>
    <tbody>${list.map((k) => `<tr><td>${k.id}</td><td class="small">${fmtDateTime(k.period_start)}<br>${fmtDateTime(k.period_end)}</td><td>${esc(k.closed_by_name)}<div class="small muted">${fmtDateTime(k.created_at)}</div></td><td>${esc(k.authorized_by_name)}</td>
      <td class="num">${brl(k.summary.total_esperado)}</td><td class="num">${brl(k.summary.total_conferido)}</td>
      <td class="num ${k.summary.diferenca_total === 0 ? 'diff-zero' : k.summary.diferenca_total > 0 ? 'diff-pos' : 'diff-neg'}">${brl(k.summary.diferenca_total)}</td><td class="num">${brl(k.summary.anotado_em_conta)}</td>
      <td><button class="btn btn-sm" data-k="${k.id}">Detalhes</button></td></tr>`).join('')}</tbody></table></div></div>`;
  box.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
    const k = list.find((x) => x.id === Number(b.dataset.k));
    modal({
      title: `Fechamento nº ${k.id}`, wide: true,
      body: `<p class="small muted" style="margin-bottom:0.8rem">${fmtDateTime(k.period_start)} → ${fmtDateTime(k.period_end)} · realizado por ${esc(k.closed_by_name)} · autorizado por ${esc(k.authorized_by_name)} · registrado em ${fmtDateTime(k.created_at)}</p>
        <div class="table-wrap"><table><thead><tr><th>Meio</th><th class="num">Esperado</th><th class="num">Conferido</th><th class="num">Diferença</th></tr></thead>
        <tbody>${CASH.map(([c, l]) => `<tr><td>${l}</td><td class="num">${brl(k.expected[c])}</td><td class="num">${brl(k.counted[c])}</td><td class="num">${brl(k.differences[c])}</td></tr>`).join('')}</tbody></table></div>
        <p class="small" style="margin-top:0.8rem">Fundo de troco: ${brl(k.summary.fundo_troco)} · Anotado em contas: ${brl(k.summary.anotado_em_conta)} · Estornos: ${brl(k.summary.estornos)} · Pendentes na hora: ${k.summary.pendentes.length}</p>
        ${k.notes ? `<div class="alert" style="margin-top:0.8rem"><strong>Observações:</strong> ${esc(k.notes)}</div>` : ''}
        ${k.notes_added.length ? `<h3 style="margin-top:1rem">Observações adicionadas depois</h3><ul class="timeline">${k.notes_added.map((n) => `<li>${esc(n.note)}<div class="muted">${fmtDateTime(n.at)} · ${esc(n.user_name)}</div></li>`).join('')}</ul>` : ''}`,
      actions: [
        {
          label: 'Adicionar observação',
          onClick: async () => {
            const note = await promptDialog('Observação no fechamento', 'Observação', { multiline: true, hint: 'O fechamento não muda; a observação fica registrada com data e autor.' });
            if (!note) return false;
            await api('POST', `/api/caixa/fechamentos/${k.id}/observacao`, { note });
            toast('Observação registrada.');
            historico(box);
            return true;
          },
        },
        { label: 'Fechar', kind: 'primary', value: true },
      ],
    });
  }));
}
