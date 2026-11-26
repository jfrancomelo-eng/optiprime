import { api, esc, brl, fmtDate } from '/shared/ui.js';

export async function render(el, { App, query }) {
  let onlyInactive = query.inativos === '1';
  let sort = 'inativo';
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Gestão</div><h1>Análise de clientes</h1>
    <p>Indicadores contínuos calculados com o histórico real de pedidos. Relatório detalhado só quando solicitado (exportação).</p></div>
    ${App.can('relatorios.exportar') ? '<a class="btn" href="/api/export/clientes-analise">Gerar relatório detalhado (CSV)</a>' : ''}</div>
    <div id="an"></div>`;
  const box = el.querySelector('#an');
  const load = async () => {
    const r = await api('GET', `/api/analise/clientes${onlyInactive ? '?inativos=1' : ''}`);
    const levels = [...(r.levels || [])].sort((a, b) => b.minimo_centavos - a.minimo_centavos);
    const rows = [...r.customers].sort((a, b) => {
      if (sort === 'inativo') return (b.inactive_alert - a.inactive_alert) || ((b.days_since_last ?? 1e9) - (a.days_since_last ?? 1e9));
      if (sort === 'mes') return b.month_total_cents - a.month_total_cents;
      if (sort === 'freq') return b.frequency_per_month - a.frequency_per_month;
      return b.monthly_avg_cents - a.monthly_avg_cents;
    });
    box.innerHTML = `<div class="grid grid-2" style="margin-bottom:1rem">
      <div class="card"><h3 style="margin-bottom:0.5rem">Classificação de valor — limites atuais</h3>
        ${levels.length ? `<table><thead><tr><th>Nível</th><th class="num">A partir de</th><th class="num">Até</th></tr></thead><tbody>${levels.map((l, i) => `<tr><td>${esc(l.nome)}</td><td class="num">${brl(l.minimo_centavos)}</td><td class="num">${i === 0 ? 'sem limite' : brl(levels[i - 1].minimo_centavos - 1)}</td></tr>`).join('')}</tbody></table>
          <p class="small muted" style="margin-top:0.5rem">Base: ${r.settings.classificacao_base === 'total_mes' ? 'total comprado no mês corrente' : 'média mensal no período de análise'}. Faixas sem sobreposição e sem lacunas acima do menor nível.</p>`
          : `<div class="alert alert-warn">Nenhum nível configurado. As faixas do briefing se sobrepõem, então o sistema não classifica até o administrador definir limites em ${App.can('config.loja') ? '<a href="#/admin?aba=config">Configurações</a>' : 'Configurações'}.</div>`}</div>
      <div class="card"><h3 style="margin-bottom:0.5rem">Parâmetros</h3><dl class="kv small">
        <dt>Alerta de inatividade</dt><dd>sem compra há mais de ${r.settings.inatividade_meses} mês(es)</dd>
        <dt>Período de análise</dt><dd>últimos ${r.settings.janela_analise_dias} dias (ou desde a 1ª compra, se mais recente)</dd></dl>
        <details class="small" style="margin-top:0.5rem"><summary>Definições e fórmulas</summary><ul>${Object.values(r.definitions).map((d) => `<li>${esc(d)}</li>`).join('')}</ul></details></div></div>
      <div class="row-between" style="margin-bottom:0.6rem"><label class="check"><input type="checkbox" id="an-in" ${onlyInactive ? 'checked' : ''}> Somente clientes com alerta de inatividade</label>
        <div class="row"><label for="an-s" class="small muted" style="margin:0">Ordenar por</label><select id="an-s" style="width:auto">
          <option value="inativo" ${sort === 'inativo' ? 'selected' : ''}>Mais tempo sem comprar</option><option value="mes" ${sort === 'mes' ? 'selected' : ''}>Total no mês</option>
          <option value="media" ${sort === 'media' ? 'selected' : ''}>Média mensal</option><option value="freq" ${sort === 'freq' ? 'selected' : ''}>Frequência</option></select></div></div>
      <div class="card flush"><div class="table-wrap">${rows.length ? `<table><thead><tr><th>Cliente</th><th>Última compra</th><th class="num">Compras/mês</th><th class="num">Intervalo médio</th><th class="num">Total no mês</th><th class="num">Média mensal</th><th class="num">Ticket médio</th><th>Nível</th><th>Período</th></tr></thead>
        <tbody>${rows.map((c) => `<tr class="clickable" data-id="${c.id}"><td><strong>${esc(c.company_name)}</strong> <span class="mono small muted">${esc(c.code)}</span></td>
          <td class="nowrap">${c.last_purchase_at ? fmtDate(c.last_purchase_at) : 'nunca'} ${c.inactive_alert ? '<span class="badge badge-red">alerta</span>' : ''}<div class="small muted">${c.days_since_last !== null ? `há ${c.days_since_last} d` : ''}</div></td>
          <td class="num">${c.frequency_per_month}</td><td class="num">${c.avg_interval_days === null ? '—' : c.avg_interval_days + ' d'}</td>
          <td class="num">${brl(c.month_total_cents)}</td><td class="num">${brl(c.monthly_avg_cents)}</td><td class="num">${c.avg_ticket_cents === null ? '—' : brl(c.avg_ticket_cents)}</td>
          <td>${c.classification.nivel ? `<span class="badge badge-info">${esc(c.classification.nivel)}</span>` : `<span class="small muted">${esc(c.classification.motivo)}</span>`}</td>
          <td class="small muted">${c.analysis_period.dias} d</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum cliente nesta visão.</div>'}</div></div>`;
    box.querySelector('#an-in').addEventListener('change', (e) => { onlyInactive = e.target.checked; load(); });
    box.querySelector('#an-s').addEventListener('change', (e) => { sort = e.target.value; load(); });
    box.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/clientes/${tr.dataset.id}`; }));
  };
  await load();
}
