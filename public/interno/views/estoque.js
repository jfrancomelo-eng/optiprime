import { api, esc, fmtDateTime, toast, toastError, modal, debounce, todayLocal, addDaysStr } from '/shared/ui.js';
import { variantFields } from '/shared/variant-fields.js';

const STATUS = { ok: ['OK', 'badge-ok'], baixo: ['Em baixa', 'badge-warn'], negativo: ['Negativo', 'badge-red'], sem_minimo: ['Sem mínimo', ''] };

export async function render(el, { App, query }) {
  const tabs = [['saldos', 'Saldos']];
  if (App.can('estoque.movimentar')) tabs.push(['movimentar', 'Movimentar']);
  tabs.push(['movimentos', 'Movimentações']);
  if (App.can('estoque.configurar')) tabs.push(['regras', 'Níveis e regras']);
  if (App.can('estoque.movimentar') && App.can('estoque.configurar')) tabs.push(['lote', 'Lote (planilha)']);
  if (App.can('estoque.analise')) tabs.push(['analise', 'Análise de saída']);
  let tab = tabs.find((t) => t[0] === query.aba)?.[0] || 'saldos';
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Estoque</div><h1>Estoque por produto e grau</h1>
    <p>Cada combinação de produto + grau (ESF/CIL/BASE/ADD/lado) tem saldo próprio. Unidade de estoque = 1 lente (ou 1 unidade, para acessórios).</p></div>
    <div class="row"><a class="btn btn-sm" href="/api/export/estoque">Exportar saldos (CSV)</a></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab" role="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div><div id="es"></div>`;
  const box = el.querySelector('#es');
  const step = App.settings().grade_passo;
  const show = async (t) => {
    tab = t;
    el.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    box.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      if (t === 'saldos') await saldos(box, App, query, step);
      if (t === 'movimentar') await movimentar(box, step, App);
      if (t === 'movimentos') await movimentos(box);
      if (t === 'regras') await regras(box);
      if (t === 'analise') await analise(box);
      if (t === 'lote') await lote(box);
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  el.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  await show(tab);
}

const LIMIT = 300;

async function saldos(box, App, query, step) {
  const f = { q: '', baixo: query.baixo === '1', produto: '' };
  const products = await api('GET', '/api/produtos');
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="row">
    <div class="field" style="margin:0;min-width:240px"><label for="s-p">Produto</label><select id="s-p"><option value="">Todos</option>
      ${products.map((p) => `<option value="${p.id}">${esc(p.code || '—')} · ${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field grow" style="margin:0"><label for="s-q">Buscar</label><input id="s-q" placeholder="Código, nome ou grau (ex.: base=4.00, esf=-2.00)"></div>
    <label class="check" style="margin-top:1.4rem"><input type="checkbox" id="s-low" ${f.baixo ? 'checked' : ''}> Somente em baixa / negativos</label></div></div>
    <div class="card flush"><div class="table-wrap" id="s-list"></div></div>`;
  const load = async () => {
    const all = await api('GET', `/api/estoque/itens?${new URLSearchParams({ q: f.q, baixo: f.baixo ? '1' : '0', produto: f.produto })}`);
    const r = all.slice(0, LIMIT);
    const list = box.querySelector('#s-list');
    if (!r.length) {
      list.innerHTML = `<div class="empty"><h3>${f.baixo ? 'Nenhum item em baixa' : 'Nenhum saldo lançado'}</h3><p>${f.baixo ? 'Itens só aparecem aqui quando têm mínimo configurado e chegam a ele.' : 'O estoque começa vazio: os anexos não trazem quantidades. Lance o estoque inicial na aba Movimentar.'}</p></div>`;
      return;
    }
    const tot = all.reduce((s, x) => s + x.qty, 0);
    list.innerHTML = `<div class="row-between small" style="padding:0.7rem 1rem"><span>${all.length} variação(ões) · ${tot} lentes/unidades em estoque${all.length > LIMIT ? ` · <strong>mostrando ${LIMIT}</strong>: escolha um produto ou refine a busca` : ''}</span>
      <a class="btn btn-sm" href="/api/export/estoque${f.produto ? '?produto=' + f.produto : ''}">Exportar estes saldos (CSV)</a></div><table><thead><tr><th>Código</th><th>Produto</th><th>Grau / variação</th><th class="num">Saldo</th><th class="num">Mínimo</th><th class="num">Recomendado</th><th class="num">Falta p/ recomendado</th><th>Situação</th>${App.can('estoque.configurar') ? '<th></th>' : ''}</tr></thead>
      <tbody>${r.map((x) => `<tr><td class="mono">${esc(x.code || '—')}</td><td>${esc(x.name)}</td><td>${esc(x.variant_desc || 'único')}</td>
        <td class="num"><strong>${x.qty}</strong></td><td class="num">${x.min ?? '—'}${x.min_own === null && x.min !== null ? '<span class="small muted"> (padrão)</span>' : ''}</td>
        <td class="num">${x.recommended ?? '—'}</td><td class="num">${x.missing_to_recommended ?? '—'}</td>
        <td><span class="badge ${STATUS[x.status][1]}">${STATUS[x.status][0]}</span></td>
        ${App.can('estoque.configurar') ? `<td><button class="btn btn-ghost btn-sm" data-lv='${esc(JSON.stringify({ product_id: x.product_id, id: x.id, min: x.min_own, rec: x.recommended_own, desc: `${x.name} ${x.variant_desc}` }))}'>Níveis</button></td>` : ''}</tr>`).join('')}</tbody></table>`;
    list.querySelectorAll('[data-lv]').forEach((b) => b.addEventListener('click', () => editLevels(JSON.parse(b.dataset.lv), load)));
  };
  box.querySelector('#s-q').addEventListener('input', debounce((e) => { f.q = e.target.value; load(); }, 250));
  box.querySelector('#s-low').addEventListener('change', (e) => { f.baixo = e.target.checked; load(); });
  box.querySelector('#s-p').addEventListener('change', (e) => { f.produto = e.target.value; load(); });
  await load();
}

async function editLevels(x, after) {
  const item = await api('GET', `/api/produtos/${x.product_id}`);
  const stockItem = (await api('GET', `/api/estoque/itens?produto=${x.product_id}`)).find((s) => s.id === x.id);
  const variant = {};
  for (const part of stockItem.variant_key.split('|')) {
    const [k, v] = part.split('=');
    if (k && k !== 'unico') variant[k] = k === 'side' ? v : Number(v);
  }
  modal({
    title: 'Níveis desta variação',
    body: `<p class="small muted" style="margin-bottom:0.8rem">${esc(x.desc)}. Deixe vazio para usar o padrão do produto (${item.default_min ?? '—'} / ${item.default_recommended ?? '—'}).</p>
      <div class="grid grid-2"><div class="field"><label for="lv-min">Mínimo (aviso)</label><input id="lv-min" type="number" min="0" value="${x.min ?? ''}"></div>
      <div class="field"><label for="lv-rec">Recomendado</label><input id="lv-rec" type="number" min="0" value="${x.rec ?? ''}"></div></div>`,
    actions: [{ label: 'Cancelar', value: false }, {
      label: 'Salvar', kind: 'primary',
      onClick: async (c, m) => {
        await api('POST', '/api/estoque/niveis', { product_id: x.product_id, ...variant, min: m.querySelector('#lv-min').value, recommended: m.querySelector('#lv-rec').value });
        toast('Níveis salvos.');
        after();
        return true;
      },
    }],
  });
}

async function movimentar(box, step, App) {
  const products = await api('GET', '/api/produtos');
  box.innerHTML = `<div class="grid grid-2"><div class="card">
    <h2 style="margin-bottom:0.8rem">Lançar movimentação</h2>
    <div class="field"><label for="m-type">Tipo</label><select id="m-type">
      <option value="inicial">Estoque inicial</option><option value="entrada">Entrada (compra / novo produto)</option><option value="reposicao">Reposição</option>
      <option value="ajuste">Ajuste de inventário</option><option value="devolucao">Devolução de cliente</option><option value="perda">Perda / avaria</option></select></div>
    <div class="field"><label for="m-prod">Produto</label><select id="m-prod"><option value="">Selecione…</option>
      ${products.map((p) => `<option value="${p.id}">${esc(p.code || '—')} · ${esc(p.name)}</option>`).join('')}</select></div>
    <div id="m-var"></div>
    <div id="m-qtybox"></div>
    <div class="grid grid-2"><div class="field"><label for="m-doc">Documento / referência</label><input id="m-doc" placeholder="NF, inventário, pedido de compra…"></div>
      <div class="field"><label for="m-reason">Motivo</label><input id="m-reason" placeholder="Obrigatório em ajuste e perda"></div></div>
    <button class="btn btn-primary" id="m-ok" disabled>Lançar</button>
    <p class="small muted" style="margin-top:0.7rem">Saídas por venda são automáticas: o pedido baixa exatamente o produto, grau e quantidade lançados.</p>
  </div><div class="card" id="m-recent"><h2>Últimos lançamentos</h2><div id="m-last" class="small muted" style="margin-top:0.6rem">—</div></div></div>`;
  let product = null, variant = null;
  const ok = box.querySelector('#m-ok');
  const qtyBox = box.querySelector('#m-qtybox');
  const drawQty = () => {
    const t = box.querySelector('#m-type').value;
    qtyBox.innerHTML = t === 'ajuste'
      ? `<div class="field"><span class="eyebrow">Modo do ajuste</span><div class="row" style="margin-top:0.3rem">
          <label class="check"><input type="radio" name="m-mode" value="definir" checked> Definir saldo contado</label>
          <label class="check"><input type="radio" name="m-mode" value="delta"> Somar/subtrair quantidade</label></div></div>
        <div class="field"><label for="m-qty">Quantidade</label><input id="m-qty" type="number" step="1"><div class="hint">No modo "definir", informe o saldo físico contado. No modo somar/subtrair, use número negativo para retirar.</div></div>`
      : `<div class="field"><label for="m-qty">Quantidade (${product?.unit_kind === 'unidade' ? 'unidades' : 'lentes'})</label><input id="m-qty" type="number" min="1" step="1"></div>`;
  };
  drawQty();
  box.querySelector('#m-type').addEventListener('change', drawQty);
  box.querySelector('#m-prod').addEventListener('change', async (e) => {
    variant = null;
    ok.disabled = true;
    if (!e.target.value) { box.querySelector('#m-var').innerHTML = ''; return; }
    product = await api('GET', `/api/produtos/${e.target.value}`);
    drawQty();
    variantFields(box.querySelector('#m-var'), product, step, (v) => { variant = v; ok.disabled = !v; });
  });
  ok.addEventListener('click', async () => {
    const type = box.querySelector('#m-type').value;
    const q = Number(box.querySelector('#m-qty').value);
    if (!Number.isInteger(q) || (type !== 'ajuste' && q <= 0)) { toast('Informe uma quantidade inteira válida.', 'error'); return; }
    const mode = box.querySelector('input[name="m-mode"]:checked')?.value;
    try {
      const r = await api('POST', '/api/estoque/movimentos', {
        product_id: product.id, ...variant, type, quantity: q, mode,
        document: box.querySelector('#m-doc').value, reason: box.querySelector('#m-reason').value,
      });
      toast(`Lançado. Saldo atual: ${r.qty_after}.`);
      box.querySelector('#m-last').innerHTML = `<div>${esc(product.name)} · ${esc(r.variant_key)} → saldo <strong>${r.qty_after}</strong></div>` + box.querySelector('#m-last').innerHTML.replace('—', '');
      box.querySelector('#m-qty').value = '';
      App.refreshCounts?.();
    } catch (e) { toastError(e); }
  });
}

async function movimentos(box) {
  const f = { tipo: '', de: addDaysStr(todayLocal(), -30), ate: todayLocal(), page: 1 };
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="grid grid-4">
    <div class="field"><label for="mv-t">Tipo</label><select id="mv-t"><option value="">Todos</option>
      ${['inicial', 'entrada', 'reposicao', 'ajuste', 'devolucao', 'perda', 'venda', 'estorno_venda'].map((t) => `<option value="${t}">${t.replace('_', ' ')}</option>`).join('')}</select></div>
    <div class="field"><label for="mv-de">De</label><input id="mv-de" type="date" value="${f.de}"></div>
    <div class="field"><label for="mv-ate">Até</label><input id="mv-ate" type="date" value="${f.ate}"></div>
    <div class="field" style="align-self:end"><a class="btn btn-block" id="mv-csv" href="#">Exportar (CSV)</a></div></div></div>
    <div class="card flush"><div class="table-wrap" id="mv-list"></div></div>`;
  const load = async () => {
    box.querySelector('#mv-csv').href = `/api/export/movimentos?de=${f.de}&ate=${f.ate}`;
    const r = await api('GET', `/api/estoque/movimentos?${new URLSearchParams(f)}`);
    const l = box.querySelector('#mv-list');
    if (!r.rows.length) { l.innerHTML = '<div class="empty">Nenhuma movimentação no período.</div>'; return; }
    l.innerHTML = `<table><thead><tr><th>Data</th><th>Tipo</th><th>Produto</th><th>Variação</th><th class="num">Qtd</th><th class="num">Saldo após</th><th>Motivo / referência</th><th>Usuário</th></tr></thead>
      <tbody>${r.rows.map((m) => `<tr><td class="nowrap">${fmtDateTime(m.at)}</td><td>${esc(m.type_label)}</td><td><span class="mono">${esc(m.code || '')}</span> ${esc(m.name)}</td><td class="small">${esc(m.variant_key)}</td>
        <td class="num ${m.delta < 0 ? 'red' : 'ok-text'}">${m.delta > 0 ? '+' : ''}${m.delta}</td><td class="num">${m.qty_after}</td>
        <td class="small">${esc(m.reason || '')}${m.document ? ` · doc. ${esc(m.document)}` : ''}${m.order_number ? ` · <a href="#/pedidos/${m.ref_id}">${esc(m.order_number)}</a>` : ''}</td><td>${esc(m.user_name || '—')}</td></tr>`).join('')}</tbody></table>
      <div class="pager" style="padding:0.6rem 1rem"><span class="small muted">${r.total} movimentação(ões)</span><div class="row">
        <button class="btn btn-sm" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Anterior</button><button class="btn btn-sm" data-pg="1" ${r.page * r.size >= r.total ? 'disabled' : ''}>Próxima</button></div></div>`;
    l.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { f.page += Number(b.dataset.pg); load(); }));
  };
  box.addEventListener('change', (e) => {
    if (e.target.id === 'mv-t') f.tipo = e.target.value;
    if (e.target.id === 'mv-de') f.de = e.target.value;
    if (e.target.id === 'mv-ate') f.ate = e.target.value;
    f.page = 1;
    load().catch(toastError);
  });
  await load();
}

async function regras(box) {
  const products = await api('GET', '/api/produtos');
  box.innerHTML = `<div class="alert alert-info" style="margin-bottom:1rem">O nível do produto vale para todas as variações (graus) que não tiverem nível próprio. O aviso de estoque baixo aparece quando o saldo fica <strong>igual ou abaixo do mínimo</strong>.
    A regra de venda acima do estoque, quando vazia, segue a regra geral da loja (Administração › Configurações).</div>
    <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th>Mínimo padrão</th><th>Recomendado padrão</th><th>Venda acima do estoque</th><th></th></tr></thead>
    <tbody>${products.map((p) => `<tr data-id="${p.id}"><td class="mono">${esc(p.code || '—')}</td><td>${esc(p.name)}</td>
      <td><input type="number" min="0" style="max-width:110px" aria-label="Mínimo de ${esc(p.name)}" data-f="default_min" value="${p.default_min ?? ''}"></td>
      <td><input type="number" min="0" style="max-width:110px" aria-label="Recomendado de ${esc(p.name)}" data-f="default_recommended" value="${p.default_recommended ?? ''}"></td>
      <td><select data-f="stock_policy" aria-label="Regra de estoque de ${esc(p.name)}"><option value="">Regra geral da loja</option>
        ${[['avisar', 'Avisar e pedir confirmação'], ['bloquear', 'Bloquear'], ['permitir', 'Permitir sem aviso']].map(([v, l]) => `<option value="${v}" ${p.stock_policy === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><button class="btn btn-sm" data-save>Salvar</button></td></tr>`).join('')}</tbody></table></div></div>`;
  box.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', async () => {
    const tr = b.closest('tr');
    const body = {};
    tr.querySelectorAll('[data-f]').forEach((i) => { body[i.dataset.f] = i.value; });
    try { await api('PUT', `/api/estoque/produto/${tr.dataset.id}`, body); toast('Regras salvas.'); } catch (e) { toastError(e); }
  }));
}

async function analise(box) {
  const f = { de: addDaysStr(todayLocal(), -29), ate: todayLocal(), horizonte: 30 };
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="grid grid-4">
    <div class="field"><label for="a-de">De</label><input id="a-de" type="date" value="${f.de}"></div>
    <div class="field"><label for="a-ate">Até</label><input id="a-ate" type="date" value="${f.ate}"></div>
    <div class="field"><label for="a-h">Horizonte da estimativa (dias)</label><input id="a-h" type="number" min="1" max="365" value="${f.horizonte}"></div>
    <div class="field" style="align-self:end"><button class="btn btn-primary btn-block" id="a-go">Analisar</button></div></div></div><div id="a-res"></div>`;
  const load = async () => {
    f.de = box.querySelector('#a-de').value; f.ate = box.querySelector('#a-ate').value; f.horizonte = box.querySelector('#a-h').value;
    const r = await api('GET', `/api/estoque/analise?${new URLSearchParams(f)}`);
    box.querySelector('#a-res').innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,2fr)">
      <div class="card flush"><div class="card-head"><h2>Produtos com maior saída</h2></div>
        ${r.produtos.length ? `<div class="table-wrap"><table><thead><tr><th>Produto</th><th class="num">Saída</th><th class="num">Graus</th></tr></thead>
        <tbody>${r.produtos.map((p) => `<tr><td><span class="mono">${esc(p.code || '')}</span> ${esc(p.name)}</td><td class="num">${p.saida}</td><td class="num">${p.variacoes}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Sem vendas no período.</div>'}</div>
      <div class="card flush"><div class="card-head"><h2>Graus com maior saída e reposição</h2></div>
        ${r.variacoes.length ? `<div class="table-wrap"><table><thead><tr><th>Produto / grau</th><th class="num">Saída</th><th class="num">Média/dia</th><th class="num">Saldo</th><th class="num">Cobertura</th><th class="num">Falta p/ recom.</th><th class="num">Reposição estimada</th></tr></thead>
        <tbody>${r.variacoes.map((v) => `<tr><td>${esc(v.name)}<div class="small muted">${esc(v.variant_desc)}</div></td><td class="num">${v.saida}</td><td class="num">${v.media_diaria}</td>
          <td class="num">${v.saldo}</td><td class="num">${v.cobertura_dias === null ? '—' : v.cobertura_dias + ' d'}</td><td class="num">${v.falta_para_recomendado ?? '—'}</td><td class="num"><strong>${v.reposicao_estimada}</strong></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Sem vendas no período.</div>'}</div></div>
      <div class="card" style="margin-top:1rem"><h3 style="margin-bottom:0.5rem">Como estes números são calculados</h3><ul class="small">${r.criterios.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`;
  };
  box.querySelector('#a-go').addEventListener('click', () => load().catch(toastError));
  await load();
}

async function lote(box) {
  const products = await api('GET', '/api/produtos');
  box.innerHTML = `<div class="grid grid-2">
    <div class="card"><h2 style="margin-bottom:0.6rem">Como alterar o estoque em lote</h2>
      <ol class="small" style="padding-left:1.1rem">
        <li><strong>Baixe a planilha:</strong> os saldos atuais (todos ou de um produto) ou o <strong>modelo</strong> de um produto com <em>todas</em> as combinações de grau válidas.</li>
        <li>Abra no Excel/LibreOffice e edite só as colunas <strong>saldo</strong> (contagem física), <strong>minimo</strong> e <strong>recomendado</strong>. Não altere <em>produto_id</em> nem <em>variacao</em>.</li>
        <li>Célula vazia = não altera. Use <strong>-</strong> em mínimo/recomendado para voltar ao padrão do produto.</li>
        <li>Salve como CSV, envie ao lado, confira a <strong>prévia</strong> e aplique.</li></ol>
      <p class="small muted" style="margin-top:0.5rem">Cada diferença de saldo vira um <strong>ajuste</strong> com data, usuário e documento; nada é apagado. A importação só é aplicada se não houver nenhum erro.</p>
      <div class="row" style="margin-top:0.8rem"><a class="btn btn-sm" href="/api/export/estoque">Baixar saldos atuais (todos)</a></div>
      <div class="row" style="margin-top:0.6rem;align-items:end"><div class="field grow" style="margin:0"><label for="lt-p">Modelo com todos os graus de</label><select id="lt-p">
        ${products.map((p) => `<option value="${p.id}">${esc(p.code || '—')} · ${esc(p.name)}</option>`).join('')}</select></div>
        <a class="btn btn-sm" id="lt-model" href="#">Baixar modelo</a></div></div>
    <div class="card"><h2 style="margin-bottom:0.6rem">Enviar planilha</h2>
      <div class="field"><label for="lt-file">Arquivo CSV</label><input id="lt-file" type="file" accept=".csv,text/csv"></div>
      <div class="field"><label for="lt-doc">Documento / referência</label><input id="lt-doc" placeholder="Ex.: Inventário 11/2026"></div>
      <div class="row"><button class="btn" id="lt-prev" disabled>Pré-visualizar</button><button class="btn btn-primary" id="lt-apply" disabled>Aplicar alterações</button></div>
      <div id="lt-res" style="margin-top:0.9rem"></div></div></div>`;
  const sel = box.querySelector('#lt-p');
  const model = box.querySelector('#lt-model');
  const setModel = () => { model.href = `/api/export/estoque-modelo?produto=${sel.value}`; };
  sel.addEventListener('change', setModel);
  setModel();
  let text = '';
  box.querySelector('#lt-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('Arquivo grande demais (máx. 8 MB).', 'error'); return; }
    text = await f.text();
    box.querySelector('#lt-prev').disabled = false;
    box.querySelector('#lt-apply').disabled = true;
    box.querySelector('#lt-res').innerHTML = '';
  });
  const show = (r) => {
    box.querySelector('#lt-res').innerHTML = `<div class="alert ${r.total_erros ? 'alert-red' : r.aplicado ? 'alert-ok' : 'alert-info'}">
      ${r.aplicado ? '<strong>Aplicado.</strong> ' : ''}${r.linhas} linha(s) · ${r.alteracoes_saldo} saldo(s) a alterar · ${r.alteracoes_niveis} nível(is) · ${r.total_erros} erro(s)</div>
      ${r.erros.length ? `<div class="table-wrap" style="max-height:220px;margin-top:0.5rem"><table><tbody>${r.erros.map((x) => `<tr><td>Linha ${x.linha}</td><td>${esc(x.erro)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${r.previa.length && !r.aplicado ? `<div class="table-wrap" style="max-height:260px;margin-top:0.5rem"><table><thead><tr><th>Produto</th><th>Grau</th><th class="num">Atual</th><th class="num">Novo</th><th class="num">Mín.</th><th class="num">Rec.</th></tr></thead>
        <tbody>${r.previa.map((x) => `<tr><td class="small">${esc(x.produto)}</td><td class="small">${esc(x.grau)}</td><td class="num">${x.saldo_atual}</td><td class="num ${x.saldo_novo !== x.saldo_atual ? 'warn-text' : ''}">${x.saldo_novo}</td><td class="num">${x.minimo ?? ''}</td><td class="num">${x.recomendado ?? ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  };
  box.querySelector('#lt-prev').addEventListener('click', async () => {
    try {
      const r = await api('POST', '/api/estoque/lote', { csv: text, aplicar: false });
      show(r);
      box.querySelector('#lt-apply').disabled = r.total_erros > 0 || (r.alteracoes_saldo + r.alteracoes_niveis) === 0;
    } catch (e) { toastError(e); }
  });
  box.querySelector('#lt-apply').addEventListener('click', async () => {
    try {
      const r = await api('POST', '/api/estoque/lote', { csv: text, aplicar: true, documento: box.querySelector('#lt-doc').value || 'Planilha de estoque' });
      show(r);
      box.querySelector('#lt-apply').disabled = true;
      toast('Estoque atualizado em lote.');
    } catch (e) { toastError(e); }
  });
}
