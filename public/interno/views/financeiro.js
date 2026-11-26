import { api, esc, brl, fmtDateTime, toast, todayLocal, addDaysStr } from '/shared/ui.js';

const M = [['pix', 'Pix'], ['debito', 'Cartão de débito'], ['credito', 'Cartão de crédito'], ['dinheiro', 'Dinheiro']];

export async function render(el, { App, query }) {
  let tab = query.aba === 'semanal' ? 'semanal' : 'resumo';
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Área restrita · gerente e CEO</div><h1>Financeiro</h1>
    <p>Faturamento, recebimentos e valores pendentes são sempre apresentados separadamente.</p></div></div>
    <div class="tabs" role="tablist"><button class="tab" data-t="resumo" aria-selected="${tab === 'resumo'}">Resumo do período</button>
      <button class="tab" data-t="semanal" aria-selected="${tab === 'semanal'}">Resumo semanal por cliente</button></div><div id="fin"></div>`;
  const box = el.querySelector('#fin');
  const show = (t) => {
    tab = t;
    el.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    return t === 'resumo' ? resumo(box, App) : semanal(box);
  };
  el.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  await show(tab);
}

async function resumo(box, App) {
  const today = todayLocal();
  const f = { de: today.slice(0, 8) + '01', ate: today };
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="row" style="align-items:end">
    <div class="field" style="margin:0"><label for="fd">De</label><input id="fd" type="date" value="${f.de}"></div>
    <div class="field" style="margin:0"><label for="fa">Até</label><input id="fa" type="date" value="${f.ate}"></div>
    <div class="row"><button class="btn btn-sm" data-p="hoje">Hoje</button><button class="btn btn-sm" data-p="7">7 dias</button><button class="btn btn-sm" data-p="mes">Este mês</button></div>
    <span class="grow"></span>
    ${App.can('relatorios.financeiros') ? '<a class="btn btn-sm" id="x-fin">Exportar pagamentos (CSV)</a><a class="btn btn-sm" href="/api/export/contas">Exportar contas (CSV)</a><a class="btn btn-sm" href="/api/export/fechamentos">Exportar fechamentos (CSV)</a>' : ''}
    ${App.can('relatorios.exportar') ? '<a class="btn btn-sm" id="x-ven">Exportar vendas (CSV)</a>' : ''}</div></div><div id="fr"></div>`;
  const load = async () => {
    f.de = box.querySelector('#fd').value; f.ate = box.querySelector('#fa').value;
    const xf = box.querySelector('#x-fin'); if (xf) xf.href = `/api/export/financeiro?de=${f.de}&ate=${f.ate}`;
    const xv = box.querySelector('#x-ven'); if (xv) xv.href = `/api/export/vendas?de=${f.de}&ate=${f.ate}`;
    const r = await api('GET', `/api/financeiro/resumo?de=${f.de}&ate=${f.ate}`);
    box.querySelector('#fr').innerHTML = `<div class="grid grid-4" style="margin-bottom:1rem">
      ${card('Faturamento', brl(r.faturamento.total_cents), `${r.faturamento.pedidos} pedido(s)`, r.faturamento.definicao)}
      ${card('Recebimentos', brl(r.recebimentos.total_cents), 'entrou no caixa', r.recebimentos.definicao)}
      ${card('Anotado em conta', brl(r.anotado_em_conta.total_cents), 'no período', r.anotado_em_conta.definicao)}
      ${card('Contas a receber', brl(r.contas_a_receber.total_cents), 'saldo atual', r.contas_a_receber.definicao)}
    </div>
    <div class="grid grid-3" style="margin-bottom:1rem">
      ${card('Vendas fechadas', brl(r.vendas_fechadas.total_cents), `${r.vendas_fechadas.pedidos} pedido(s) concluído(s)`, r.vendas_fechadas.definicao)}
      ${card('Pedidos pendentes', brl(r.pendentes.total_cents), `${r.pendentes.pedidos.length} pedido(s)`, r.pendentes.definicao)}
      ${card('Cancelados no período', brl(r.cancelados.total_cents), `${r.cancelados.pedidos} pedido(s)`, 'Valores de pedidos cancelados (já estornados).')}
      ${r.creditos_clientes.clientes.length ? card('Crédito a favor de clientes', brl(r.creditos_clientes.total_cents), `${r.creditos_clientes.clientes.length} cliente(s)`, r.creditos_clientes.definicao) : ''}
    </div>
    <div class="grid grid-2">
      <div class="card flush"><div class="card-head"><h2>Recebimentos por meio</h2></div><div class="table-wrap"><table>
        <thead><tr><th>Meio</th><th class="num">De pedidos</th><th class="num">De contas</th><th class="num">Total</th></tr></thead>
        <tbody>${M.map(([k, l]) => `<tr><td>${l}</td><td class="num">${brl(r.recebimentos.de_pedidos[k])}</td><td class="num">${brl(r.recebimentos.de_contas[k])}</td><td class="num"><strong>${brl(r.recebimentos.por_meio[k])}</strong></td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total recebido</td><td></td><td></td><td class="num">${brl(r.recebimentos.total_cents)}</td></tr></tfoot></table></div>
        <p class="small muted" style="padding:0.6rem 1.2rem 1rem">Estornos no período (já descontados): ${brl(r.recebimentos.estornos_cents)}. Débito e crédito são contados separadamente.</p></div>
      <div class="card flush"><div class="card-head"><h2>Contas a receber por cliente</h2></div>
        ${r.contas_a_receber.clientes.length ? `<div class="table-wrap" style="max-height:360px"><table><thead><tr><th>Cliente</th><th class="num">Saldo</th></tr></thead>
        <tbody>${r.contas_a_receber.clientes.map((c) => `<tr class="clickable" data-c="${c.id}"><td>${esc(c.company_name)} <span class="mono small muted">${esc(c.code)}</span></td><td class="num ${c.balance_cents > 0 ? 'red' : ''}">${brl(c.balance_cents)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Nenhuma conta com saldo.</div>'}</div>
    </div>`;
    box.querySelectorAll('tr[data-c]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/clientes/${tr.dataset.c}`; }));
  };
  box.querySelector('#fd').addEventListener('change', load);
  box.querySelector('#fa').addEventListener('change', load);
  box.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
    const t = todayLocal();
    box.querySelector('#fa').value = t;
    box.querySelector('#fd').value = b.dataset.p === 'hoje' ? t : b.dataset.p === '7' ? addDaysStr(t, -6) : t.slice(0, 8) + '01';
    load();
  }));
  await load();
}

async function semanal(box, fim) {
  const r = await api('GET', `/api/financeiro/semanal${fim ? `?fim=${fim}` : ''}`);
  const fmt = (d) => d.split('-').reverse().join('/');
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="row-between"><div>
      <div class="eyebrow">Semana encerrada na sexta-feira</div><h2>${fmt(r.de)} a ${fmt(r.ate)}</h2>
      <p class="small muted">${r.is_closing_day_today ? 'Hoje é o dia do resumo semanal.' : 'Mostra a semana mais recente já encerrada (ou a de hoje, se hoje for o dia do resumo).'} As mensagens ficam prontas para revisão e cópia — nada é enviado automaticamente.</p></div>
      <div class="row"><button class="btn btn-sm" id="w-prev">← Semana anterior</button><button class="btn btn-sm" id="w-next">Próxima semana →</button></div></div>
      <div class="sum-box" style="grid-template-columns:1fr 1fr"><div><div class="small muted">Clientes com compras</div><div class="v">${r.customers.length}</div></div><div><div class="small muted">Total da semana (clientes identificados)</div><div class="v">${brl(r.total_cents)}</div></div></div></div>
    ${r.customers.length ? `<div class="stack">${r.customers.map((c, i) => `<div class="card"><div class="row-between"><div><h3>${esc(c.company_name)} <span class="mono small muted">${esc(c.code)}</span></h3>
        <p class="small muted">${c.orders.length} pedido(s) · total ${brl(c.total_cents)} · saldo em conta ${brl(c.account_balance_cents)}</p></div>
        <button class="btn btn-sm" data-msg="${i}">Gerar mensagem</button></div>
        <div class="table-wrap" style="margin-top:0.6rem"><table><thead><tr><th>Pedido</th><th>Data</th><th class="num">Total</th><th class="num">Recebido</th><th class="num">Na conta</th><th class="num">Em aberto</th></tr></thead>
        <tbody>${c.orders.map((o) => `<tr><td class="mono"><a href="#/pedidos/${o.id}">${esc(o.number)}</a></td><td>${fmtDateTime(o.created_at)}</td><td class="num">${brl(o.total_cents)}</td><td class="num">${brl(o.received_cents)}</td><td class="num">${brl(o.on_account_cents)}</td><td class="num">${brl(o.due_cents)}</td></tr>`).join('')}</tbody></table></div>
        <div data-box="${i}"></div></div>`).join('')}</div>` : '<div class="card empty"><h3>Nenhuma compra de cliente identificado nesta semana</h3></div>'}`;
  box.querySelector('#w-prev').addEventListener('click', () => semanal(box, addDaysStr(r.ate, -7)));
  box.querySelector('#w-next').addEventListener('click', () => semanal(box, addDaysStr(r.ate, 7)));
  box.querySelectorAll('[data-msg]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.msg);
    const c = r.customers[i];
    const slot = box.querySelector(`[data-box="${i}"]`);
    slot.innerHTML = `<div class="field" style="margin-top:0.8rem"><label for="msg-${i}">Mensagem para revisão (edite antes de copiar)</label>
      <textarea id="msg-${i}" rows="10" class="msg-box" style="width:100%">${esc(c.message)}</textarea></div>
      <div class="row"><button class="btn btn-primary btn-sm" data-copy="${i}">Copiar mensagem</button><span class="small muted">Envie você mesmo pelo canal de sua preferência.</span></div>`;
    slot.querySelector('[data-copy]').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(slot.querySelector('textarea').value); toast('Mensagem copiada.'); } catch { toast('Não foi possível copiar automaticamente; selecione o texto e copie.', 'warn'); }
    });
  }));
}

function card(label, value, sub, def) {
  return `<div class="card stat"><span class="label">${esc(label)}</span><span class="value">${esc(value)}</span><span class="small muted">${esc(sub)}</span><span class="def">${esc(def)}</span></div>`;
}
