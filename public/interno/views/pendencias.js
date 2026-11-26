import { api, esc } from '/shared/ui.js';

export async function render(el) {
  const list = await api('GET', '/api/pendencias');
  const groups = {};
  for (const p of list) (groups[p.grupo] ||= []).push(p);
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Gestão</div><h1>Pendências de dados</h1>
    <p>Informações que não estão nos anexos (ou estão ambíguas) e precisam ser preenchidas ou confirmadas por um administrador. A lista se atualiza sozinha conforme os dados são completados.</p></div></div>
    ${list.length ? Object.entries(groups).map(([g, items]) => `<div class="card flush" style="margin-bottom:1rem"><div class="card-head"><h2>${esc(g)}</h2><span class="badge badge-warn">${items.length}</span></div>
      <div class="table-wrap"><table><thead><tr><th>Item</th><th>Detalhe</th><th>Onde resolver</th></tr></thead>
      <tbody>${items.map((p) => `<tr><td><strong>${esc(p.item)}</strong></td><td class="small">${esc(p.detalhe)}</td><td class="small nowrap">${esc(p.onde)}</td></tr>`).join('')}</tbody></table></div></div>`).join('')
      : '<div class="card empty"><h3>Nenhuma pendência</h3><p>Todos os dados obrigatórios foram preenchidos ou confirmados.</p></div>'}`;
}
