// Diálogo de recebimento: aceita vários meios no mesmo pedido, calcula troco e
// separa claramente o que é dinheiro recebido do que é anotado na conta do cliente.
import { api, esc, brl, modal, toast, parseMoney, moneyInput } from '/shared/ui.js';

export const METHODS = [
  ['pix', 'Pix'],
  ['debito', 'Cartão de débito'],
  ['credito', 'Cartão de crédito'],
  ['dinheiro', 'Dinheiro'],
  ['conta', 'Anotar na conta do cliente'],
];

export function openPaymentModal(order) {
  const due = order.balance.due_cents;
  const canAccount = !!order.customer_id && !!order.credit_allowed;
  let rows = [{ method: 'pix', amount: moneyInput(due), tendered: '' }];
  return modal({
    title: `Receber pedido ${order.number}`,
    wide: true,
    body: `<div class="sum-box">
        <div><div class="small muted">Total do pedido</div><div class="v">${brl(order.total_cents)}</div></div>
        <div><div class="small muted">Já pago / anotado</div><div class="v">${brl(order.balance.settled_cents)}</div></div>
        <div><div class="small muted">Em aberto</div><div class="v red">${brl(due)}</div></div>
      </div>
      <p class="small muted" style="margin-bottom:0.6rem">Cliente: <strong>${esc(order.customer_name || 'não identificado')}</strong>
        ${order.customer_id ? (canAccount ? ' · conta liberada para compras anotadas' : ' · <span class="warn-text">conta não liberada</span>') : ' · não é possível anotar em conta sem cliente'}.
        Data original do pedido preservada; a data e hora do pagamento serão registradas agora.</p>
      <div id="pay-rows"></div>
      <button class="btn btn-sm" id="pay-add" type="button">+ Dividir em outro meio</button>
      <div id="pay-sum" style="margin-top:0.9rem"></div>`,
    onOpen: (m) => {
      const box = m.querySelector('#pay-rows');
      const draw = () => {
        box.innerHTML = rows.map((r, i) => `<div class="pay-row">
          <div><label for="pm-${i}">Meio</label><select id="pm-${i}" data-i="${i}" data-f="method">
            ${METHODS.map(([v, l]) => `<option value="${v}" ${r.method === v ? 'selected' : ''} ${v === 'conta' && !canAccount ? 'disabled' : ''}>${l}</option>`).join('')}</select></div>
          <div><label for="pv-${i}">Valor (R$)</label><input id="pv-${i}" inputmode="decimal" data-i="${i}" data-f="amount" value="${esc(r.amount)}"></div>
          <div>${r.method === 'dinheiro' ? `<label for="pt-${i}">Valor entregue (R$)</label><input id="pt-${i}" inputmode="decimal" data-i="${i}" data-f="tendered" value="${esc(r.tendered)}" placeholder="opcional">` : ''}</div>
          <div>${rows.length > 1 ? `<button class="btn btn-ghost btn-sm" data-rm="${i}" aria-label="Remover meio ${i + 1}">✕</button>` : ''}</div></div>`).join('');
        sum();
      };
      const sum = () => {
        let total = 0, cash = 0, acc = 0, change = 0;
        for (const r of rows) {
          const v = parseMoney(r.amount) || 0;
          total += v;
          if (r.method === 'conta') acc += v; else cash += v;
          if (r.method === 'dinheiro') { const t = parseMoney(r.tendered); if (t && t > v) change += t - v; }
        }
        const rest = due - total;
        m.querySelector('#pay-sum').innerHTML = `<div class="sum-box">
          <div><div class="small muted">Recebido agora (entra no caixa)</div><div class="v">${brl(cash)}</div></div>
          <div><div class="small muted">Anotado na conta (não entra no caixa)</div><div class="v">${brl(acc)}</div></div>
          <div><div class="small muted">${rest >= 0 ? 'Ficará em aberto' : 'Excede o devido'}</div><div class="v ${rest < 0 ? 'red' : ''}">${brl(Math.abs(rest))}</div></div></div>
          ${change ? `<div class="alert alert-info"><strong>Troco:</strong> ${brl(change)}</div>` : ''}`;
      };
      box.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.i === undefined) return;
        rows[Number(t.dataset.i)][t.dataset.f] = t.value;
        sum();
      });
      box.addEventListener('change', (e) => {
        const t = e.target;
        if (t.dataset.f === 'method') { rows[Number(t.dataset.i)].method = t.value; draw(); }
      });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rm]');
        if (b) { rows.splice(Number(b.dataset.rm), 1); draw(); }
      });
      m.querySelector('#pay-add').addEventListener('click', () => {
        const used = rows.reduce((s, r) => s + (parseMoney(r.amount) || 0), 0);
        rows.push({ method: 'dinheiro', amount: moneyInput(Math.max(0, due - used)), tendered: '' });
        draw();
      });
      draw();
    },
    actions: [
      { label: 'Cancelar', value: false },
      {
        label: 'Registrar pagamento', kind: 'primary',
        onClick: async () => {
          const payments = [];
          for (const r of rows) {
            const amount = parseMoney(r.amount);
            if (!amount) { toast('Informe o valor de cada meio de pagamento.', 'error'); return false; }
            const p = { method: r.method, amount_cents: amount };
            if (r.method === 'dinheiro' && r.tendered) {
              const t = parseMoney(r.tendered);
              if (t === null || t < amount) { toast('Valor entregue em dinheiro menor que o valor pago.', 'error'); return false; }
              p.tendered_cents = t;
            }
            payments.push(p);
          }
          const res = await api('POST', `/api/pedidos/${order.id}/pagamentos`, { payments });
          toast(res.balance.due_cents === 0 ? 'Pagamento registrado. Pedido quitado.' : `Pagamento registrado. Em aberto: ${brl(res.balance.due_cents)}.`);
          return true;
        },
      },
    ],
  });
}
