import { api, esc, brl, fmtDateTime, fmtDate, toast, toastError, debounce, modal, showOnceCode, statusBadge, parseMoney, moneyInput } from '/shared/ui.js';
import { ledgerLabel } from './caixa.js';

export async function render(el, ctx) {
  if (ctx.args[0] === 'novo') return form(el, ctx, null);
  if (ctx.args[0] && ctx.args[1] === 'editar') return form(el, ctx, Number(ctx.args[0]));
  if (ctx.args[0]) return detail(el, ctx, Number(ctx.args[0]));
  return list(el, ctx);
}

const fmtCnpj = (c) => (c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c || '—');

async function list(el, { App }) {
  const f = { q: '', page: 1, ativos: '1' };
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Clientes</div><h1>Clientes</h1><p>Óticas e clientes com código único, CNPJ e responsável.</p></div>
    ${App.can('clientes.editar') ? '<a class="btn btn-primary" href="#/clientes/novo">Novo cliente</a>' : ''}</div>
    <div class="card" style="margin-bottom:1rem"><div class="row"><div class="field grow" style="margin:0"><label for="c-q" class="sr-only">Buscar</label><input id="c-q" placeholder="Código, empresa, CNPJ ou responsável"></div>
    <label class="check"><input type="checkbox" id="c-in"> Incluir inativos</label></div></div>
    <div class="card flush"><div class="table-wrap" id="c-list"></div></div>`;
  const load = async () => {
    const r = await api('GET', `/api/clientes?${new URLSearchParams(f)}`);
    const box = el.querySelector('#c-list');
    if (!r.rows.length) { box.innerHTML = `<div class="empty"><h3>Nenhum cliente</h3>${App.can('clientes.editar') ? '<p><a href="#/clientes/novo">Cadastrar o primeiro cliente</a></p>' : ''}</div>`; return; }
    const bal = r.rows[0].balance_cents !== undefined;
    box.innerHTML = `<table><thead><tr><th>Código</th><th>Empresa</th><th>CNPJ</th><th>Responsável</th><th>Contato</th><th>Conta</th><th>Site</th>${bal ? '<th class="num">Saldo em aberto</th>' : ''}</tr></thead>
      <tbody>${r.rows.map((c) => `<tr class="clickable" data-id="${c.id}" tabindex="0"><td class="mono">${esc(c.code)}</td><td>${esc(c.company_name)}${c.active ? '' : ' <span class="badge">inativo</span>'}</td>
        <td class="nowrap">${fmtCnpj(c.cnpj)}</td><td>${esc(c.contact_name || '—')}</td><td class="small">${esc(c.phone || c.email || '—')}</td>
        <td>${c.credit_allowed ? '<span class="badge badge-ok">liberada</span>' : '<span class="badge">não</span>'}</td><td>${c.portal_enabled ? '<span class="badge badge-info">ativo</span>' : '—'}</td>
        ${bal ? `<td class="num ${c.balance_cents > 0 ? 'red' : ''}">${brl(c.balance_cents)}</td>` : ''}</tr>`).join('')}</tbody></table>
      <div class="pager" style="padding:0.6rem 1rem"><span class="small muted">${r.total} cliente(s)</span><div class="row">
      <button class="btn btn-sm" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Anterior</button><button class="btn btn-sm" data-pg="1" ${r.page * r.size >= r.total ? 'disabled' : ''}>Próxima</button></div></div>`;
    box.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', () => { location.hash = `#/clientes/${tr.dataset.id}`; });
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') location.hash = `#/clientes/${tr.dataset.id}`; });
    });
    box.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { f.page += Number(b.dataset.pg); load(); }));
  };
  el.querySelector('#c-q').addEventListener('input', debounce((e) => { f.q = e.target.value; f.page = 1; load().catch(toastError); }, 250));
  el.querySelector('#c-in').addEventListener('change', (e) => { f.ativos = e.target.checked ? '0' : '1'; load().catch(toastError); });
  await load();
}

async function form(el, { App }, id) {
  const c = id ? await api('GET', `/api/clientes/${id}`) : { code: '', company_name: '', cnpj: '', contact_name: '', phone: '', email: '', address: '', notes: '', active: 1, credit_allowed: 0 };
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/clientes">Clientes</a></div><h1>${id ? 'Editar cliente' : 'Novo cliente'}</h1></div></div>
    <form class="card" id="cf" style="max-width:820px" novalidate>
      <div class="grid grid-3">
        <div class="field"><label for="cf-code">Código do cliente *</label><input id="cf-code" class="mono" value="${esc(c.code)}" required ${id && c.orders?.length ? 'readonly' : ''}>
          <div class="hint">Único. É o login do cliente no site de pedidos.${id && c.orders?.length ? ' Não pode mudar: já há pedidos.' : ''}</div></div>
        <div class="field"><label for="cf-cnpj">CNPJ</label><input id="cf-cnpj" value="${esc(fmtCnpj(c.cnpj) === '—' ? '' : fmtCnpj(c.cnpj))}" inputmode="numeric" placeholder="00.000.000/0000-00"></div>
        <div class="field"><label for="cf-active">Situação</label><select id="cf-active"><option value="1" ${c.active ? 'selected' : ''}>Ativo</option><option value="0" ${c.active ? '' : 'selected'}>Inativo</option></select></div>
      </div>
      <div class="field"><label for="cf-name">Nome da empresa *</label><input id="cf-name" value="${esc(c.company_name)}" required></div>
      <div class="grid grid-3">
        <div class="field"><label for="cf-contact">Responsável pelo código</label><input id="cf-contact" value="${esc(c.contact_name || '')}"></div>
        <div class="field"><label for="cf-phone">Telefone / WhatsApp</label><input id="cf-phone" value="${esc(c.phone || '')}" inputmode="tel"></div>
        <div class="field"><label for="cf-email">E-mail</label><input id="cf-email" type="email" value="${esc(c.email || '')}"></div>
      </div>
      <div class="field"><label for="cf-addr">Endereço</label><input id="cf-addr" value="${esc(c.address || '')}"></div>
      <div class="field"><label for="cf-notes">Observações internas</label><textarea id="cf-notes">${esc(c.notes || '')}</textarea></div>
      <label class="check" style="margin-bottom:1rem"><input type="checkbox" id="cf-credit" ${c.credit_allowed ? 'checked' : ''}> Conta liberada para compras anotadas</label>
      <div class="error-text" id="cf-err" role="alert"></div>
      <div class="row"><button class="btn btn-primary">${id ? 'Salvar' : 'Cadastrar cliente'}</button><a class="btn btn-ghost" href="#/clientes${id ? '/' + id : ''}">Cancelar</a></div>
    </form>`;
  el.querySelector('#cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const g = (s) => el.querySelector(s).value.trim();
    const body = {
      code: g('#cf-code'), cnpj: g('#cf-cnpj'), company_name: g('#cf-name'), contact_name: g('#cf-contact'), phone: g('#cf-phone'),
      email: g('#cf-email'), address: g('#cf-addr'), notes: g('#cf-notes'), active: g('#cf-active') === '1', credit_allowed: el.querySelector('#cf-credit').checked,
    };
    try {
      if (id) { await api('PUT', `/api/clientes/${id}`, body); toast('Cliente salvo.'); location.hash = `#/clientes/${id}`; }
      else { const r = await api('POST', '/api/clientes', body); toast('Cliente cadastrado.'); location.hash = `#/clientes/${r.id}`; }
    } catch (ex) { el.querySelector('#cf-err').textContent = ex.message; }
  });
}

async function detail(el, { App }, id) {
  const c = await api('GET', `/api/clientes/${id}`);
  const m = c.metrics;
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/clientes">Clientes</a> › <span class="mono">${esc(c.code)}</span></div>
      <h1>${esc(c.company_name)}</h1><p>${fmtCnpj(c.cnpj)} · Responsável: ${esc(c.contact_name || '—')}</p></div>
      <div class="row">${App.can('clientes.editar') ? `<a class="btn" href="#/clientes/${id}/editar">Editar</a>` : ''}
        ${App.can('clientes.portal') ? `<button class="btn" id="c-portal">${c.portal_enabled ? 'Gerar novo código de acesso ao site' : 'Liberar acesso ao site'}</button>${c.portal_enabled ? '<button class="btn btn-ghost" id="c-portal-off">Bloquear acesso ao site</button>' : ''}` : ''}
        ${App.can('vendas.lancar') ? '<a class="btn btn-primary" href="#/balcao">Nova venda</a>' : ''}</div></div>
    ${m ? `<div class="grid grid-4" style="margin-bottom:1rem">
      ${stat('Última compra', m.last_purchase_at ? fmtDate(m.last_purchase_at) : 'nunca comprou', m.inactive_alert ? `<span class="badge badge-red">Sem compra há mais de ${App.settings().inatividade_meses || 2} mês(es)</span>` : (m.days_since_last !== null ? `há ${m.days_since_last} dia(s)` : ''))}
      ${stat('Frequência', `${m.frequency_per_month} compra(s)/mês`, `${m.purchases_in_period} compra(s) em ${m.analysis_period.dias} dias${m.avg_interval_days !== null ? ` · intervalo médio ${m.avg_interval_days} d` : ''}`)}
      ${stat('Total no mês', brl(m.month_total_cents), `Média mensal ${brl(m.monthly_avg_cents)} · ticket médio ${m.avg_ticket_cents === null ? '—' : brl(m.avg_ticket_cents)}`)}
      ${stat('Nível', m.classification.nivel || '—', m.classification.nivel ? `mínimo ${brl(m.classification.minimo_centavos)} (${m.classification_base === 'total_mes' ? 'total do mês' : 'média mensal'})` : esc(m.classification.motivo))}
    </div>
    <details class="small muted" style="margin:-0.4rem 0 1rem"><summary>Como estes indicadores são calculados</summary><ul>${Object.values(c.metric_definitions).map((d) => `<li>${esc(d)}</li>`).join('')}</ul></details>` : ''}
    <div class="grid" style="grid-template-columns:minmax(0,1.5fr) minmax(280px,1fr)">
      <div class="stack">
        ${c.orders ? `<div class="card flush"><div class="card-head"><h2>Pedidos</h2></div>${c.orders.length ? `<div class="table-wrap"><table><thead><tr><th>Pedido</th><th>Data</th><th>Situação</th><th class="num">Lentes</th><th class="num">Total</th><th class="num">Em aberto</th></tr></thead>
          <tbody>${c.orders.map((o) => `<tr class="clickable" data-o="${o.id}"><td class="mono">${esc(o.number)}</td><td class="nowrap">${fmtDateTime(o.created_at)}</td><td>${statusBadge(o.status, o.status_label)}</td><td class="num">${o.lenses_count}</td><td class="num">${brl(o.total_cents)}</td><td class="num">${o.due_cents > 0 ? brl(o.due_cents) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Nenhum pedido.</div>'}</div>` : ''}
        ${c.ledger ? `<div class="card flush"><div class="card-head"><h2>Conta do cliente</h2><span>${c.credit_allowed ? '<span class="badge badge-ok">conta liberada</span>' : '<span class="badge">conta não liberada</span>'}</span></div>
          <div class="sum-box" style="padding:0 1.2rem"><div><div class="small muted">Total anotado</div><div class="v">${brl(c.account.charged_cents)}</div></div>
          <div><div class="small muted">Total pago</div><div class="v">${brl(c.account.paid_cents)}</div></div><div><div class="small muted">${c.account.balance_cents < 0 ? 'Crédito a favor do cliente' : 'Saldo em aberto'}</div><div class="v ${c.account.balance_cents > 0 ? 'red' : c.account.balance_cents < 0 ? 'ok-text' : ''}">${brl(Math.abs(c.account.balance_cents))}</div></div></div>
          ${c.ledger.length ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Lançamento</th><th class="num">Valor</th><th class="num">Saldo</th></tr></thead>
          <tbody>${c.ledger.slice().reverse().map((l) => `<tr><td class="nowrap">${fmtDateTime(l.at)}</td><td>${ledgerLabel(l)}</td><td class="num">${brl(l.amount_cents)}</td><td class="num">${brl(l.balance_cents)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Sem lançamentos na conta.</div>'}
          ${App.can('caixa.receber') && c.account.balance_cents > 0 ? '<div style="padding:0.8rem 1.2rem"><a class="btn" href="#/caixa?aba=conta">Receber pagamento da conta</a></div>' : ''}
          ${App.can('caixa.estornar') && c.account.balance_cents < 0 ? '<div style="padding:0.8rem 1.2rem"><button class="btn" id="c-refund">Devolver crédito ao cliente</button></div>' : ''}</div>` : ''}
      </div>
      <div class="card"><h2 style="margin-bottom:0.7rem">Dados</h2><dl class="kv">
        <dt>Código</dt><dd class="mono">${esc(c.code)}</dd><dt>CNPJ</dt><dd>${fmtCnpj(c.cnpj)}</dd><dt>Responsável</dt><dd>${esc(c.contact_name || '—')}</dd>
        <dt>Telefone</dt><dd>${esc(c.phone || '—')}</dd><dt>E-mail</dt><dd>${esc(c.email || '—')}</dd><dt>Endereço</dt><dd>${esc(c.address || '—')}</dd>
        <dt>Situação</dt><dd>${c.active ? 'Ativo' : 'Inativo'}</dd><dt>Site de pedidos</dt><dd>${c.portal_enabled ? 'Acesso liberado' : 'Sem acesso'}</dd>
        <dt>Cadastrado</dt><dd>${fmtDateTime(c.created_at)}</dd></dl>
        ${c.notes ? `<p class="small" style="margin-top:0.8rem">${esc(c.notes)}</p>` : ''}</div>
    </div>`;
  el.querySelectorAll('tr[data-o]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/pedidos/${tr.dataset.o}`; }));
  el.querySelector('#c-portal')?.addEventListener('click', async () => {
    try {
      const r = await api('POST', `/api/clientes/${id}/portal`, {});
      await showOnceCode('Acesso ao site de pedidos', `Entregue ao responsável o <strong>código do cliente</strong> <span class="mono">${esc(r.customer_code)}</span> e o código de ativação abaixo (válido por ${r.expires_hours} horas). No site, ele clica em "Primeiro acesso" e cria a própria senha.`, r.activation_code);
      detail(el, { App }, id);
    } catch (e) { toastError(e); }
  });
  el.querySelector('#c-refund')?.addEventListener('click', () => {
    const credit = -c.account.balance_cents;
    modal({
      title: 'Devolver crédito ao cliente',
      body: `<p class="small muted" style="margin-bottom:0.8rem">O cliente tem ${brl(credit)} de crédito (ex.: compra anotada já paga e depois cancelada). A devolução é registrada como saída de caixa pelo meio escolhido e aparece no fechamento.</p>
        <div class="grid grid-2"><div class="field"><label for="rf-m">Meio</label><select id="rf-m"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Cartão de débito</option><option value="credito">Cartão de crédito</option></select></div>
        <div class="field"><label for="rf-v">Valor (R$)</label><input id="rf-v" inputmode="decimal" value="${moneyInput(credit)}"></div></div>
        <div class="field"><label for="rf-n">Motivo</label><input id="rf-n" placeholder="Obrigatório"></div>`,
      actions: [{ label: 'Cancelar', value: false }, {
        label: 'Registrar devolução', kind: 'primary',
        onClick: async (cl, m) => {
          const v = parseMoney(m.querySelector('#rf-v').value);
          if (!v) { toast('Informe o valor.', 'error'); return false; }
          await api('POST', `/api/clientes/${id}/conta/devolucoes`, { method: m.querySelector('#rf-m').value, amount_cents: v, note: m.querySelector('#rf-n').value });
          toast('Devolução registrada.');
          detail(el, { App }, id);
          return true;
        },
      }],
    });
  });
  el.querySelector('#c-portal-off')?.addEventListener('click', async () => {
    const ok = await modal({ title: 'Bloquear acesso ao site', body: '<p>O cliente deixa de entrar no site e as sessões abertas são encerradas. Pedidos e histórico continuam.</p>', actions: [{ label: 'Voltar', value: false }, { label: 'Bloquear', kind: 'danger', value: true }] });
    if (!ok) return;
    try { await api('POST', `/api/clientes/${id}/portal`, { enabled: false }); toast('Acesso ao site bloqueado.'); detail(el, { App }, id); } catch (e) { toastError(e); }
  });
}

function stat(label, value, sub) {
  return `<div class="card stat"><span class="label">${esc(label)}</span><span class="value" style="font-size:1.25rem">${esc(value)}</span><span class="def">${sub}</span></div>`;
}
