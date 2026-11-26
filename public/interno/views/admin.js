import { api, esc, fmtDateTime, toast, toastError, modal, showOnceCode, parseMoney, moneyInput, confirmDialog } from '/shared/ui.js';

export async function render(el, { App, query }) {
  const tabs = [];
  if (App.can('usuarios.gerir')) tabs.push(['usuarios', 'Usuários e permissões']);
  if (App.can('config.loja', 'config.sistema')) tabs.push(['config', 'Configurações']);
  if (App.can('auditoria.ver')) tabs.push(['auditoria', 'Registro de atividades']);
  let tab = tabs.find((t) => t[0] === query.aba)?.[0] || tabs[0][0];
  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Gestão</div><h1>Administração</h1></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div><div id="ad"></div>`;
  const box = el.querySelector('#ad');
  const show = async (t) => {
    tab = t;
    el.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    box.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      if (t === 'usuarios') await usuarios(box, App);
      if (t === 'config') await config(box, App);
      if (t === 'auditoria') await auditoria(box);
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  el.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  await show(tab);
}

async function usuarios(box, App) {
  const [users, meta] = await Promise.all([api('GET', '/api/usuarios'), api('GET', '/api/permissoes')]);
  const roles = meta.roles;
  const creatable = Object.keys(roles).filter((r) => (r === 'gerente' || r === 'ceo') ? App.can('usuarios.gerir_admin') : true);
  box.innerHTML = `<div class="row-between" style="margin-bottom:0.8rem"><p class="small muted">Novos usuários recebem um código de uso único para criar a própria senha. Nenhuma senha é definida ou vista por administradores.</p>
    <button class="btn btn-primary" id="u-new">Novo usuário</button></div>
    <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th>Permissões</th><th></th></tr></thead>
    <tbody>${users.map((u) => `<tr><td><strong>${esc(u.name)}</strong></td><td class="mono">${esc(u.username)}</td><td>${esc(roles[u.role])}</td>
      <td>${u.active ? (u.locked_until && Date.parse(u.locked_until) > Date.now() ? '<span class="badge badge-warn">bloqueado temporariamente</span>' : '<span class="badge badge-ok">ativo</span>') : '<span class="badge">inativo</span>'}</td>
      <td class="small">${u.last_login ? fmtDateTime(u.last_login) : 'nunca'}</td>
      <td class="small">${u.perms.length} ${u.overrides.length ? `<span class="badge badge-info">${u.overrides.length} ajuste(s)</span>` : ''}</td>
      <td class="nowrap">${u.can_manage ? `<button class="btn btn-sm" data-edit="${u.id}">Editar</button> ${App.can('permissoes.gerir') && u.id !== App.me.user.id ? `<button class="btn btn-sm" data-perm="${u.id}">Permissões</button>` : ''}
        <button class="btn btn-ghost btn-sm" data-reset="${u.id}">Redefinir senha</button> <button class="btn btn-ghost btn-sm" data-kill="${u.id}">Encerrar sessões</button>` : '<span class="small muted">somente o CEO</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    <details class="card" style="margin-top:1rem"><summary><strong>Permissões padrão de cada perfil</strong></summary>
      <div class="table-wrap" style="margin-top:0.8rem"><table><thead><tr><th>Permissão</th>${Object.values(roles).map((r) => `<th>${esc(r)}</th>`).join('')}</tr></thead>
      <tbody>${Object.entries(meta.perms).map(([k, l]) => `<tr><td>${esc(l)}${meta.restricted.includes(k) ? ' <span class="badge">restrita</span>' : ''}</td>${Object.keys(roles).map((r) => `<td>${meta.defaults[r].includes(k) ? '●' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="small muted" style="margin-top:0.6rem">"Restrita" = só pode ser concedida a gerente ou CEO (área financeira, usuários, configurações, auditoria, autorização de caixa, preços).</p></details>`;

  box.querySelector('#u-new').addEventListener('click', () => modal({
    title: 'Novo usuário',
    body: `<div class="field"><label for="nu-name">Nome completo</label><input id="nu-name"></div>
      <div class="field"><label for="nu-user">Usuário (login)</label><input id="nu-user" autocapitalize="none" placeholder="ex.: maria.silva"></div>
      <div class="field"><label for="nu-role">Perfil</label><select id="nu-role">${creatable.map((r) => `<option value="${r}">${esc(roles[r])}</option>`).join('')}</select></div>`,
    actions: [{ label: 'Cancelar', value: false }, {
      label: 'Criar', kind: 'primary',
      onClick: async (c, m) => {
        const r = await api('POST', '/api/usuarios', { name: m.querySelector('#nu-name').value.trim(), username: m.querySelector('#nu-user').value.trim(), role: m.querySelector('#nu-role').value });
        c(true);
        await showOnceCode('Usuário criado', `Entregue ao novo usuário o login <span class="mono">${esc(m.querySelector('#nu-user').value.trim().toLowerCase())}</span> e o código abaixo (válido por ${r.expires_hours} horas). Na tela de login ele clica em "Tenho um código" e cria a própria senha.`, r.activation_code);
        usuarios(box, App);
        return true;
      },
    }],
  }));

  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    const u = users.find((x) => x.id === Number(b.dataset.edit));
    modal({
      title: `Editar ${u.name}`,
      body: `<div class="field"><label for="eu-name">Nome</label><input id="eu-name" value="${esc(u.name)}"></div>
        <div class="field"><label for="eu-role">Perfil</label><select id="eu-role" ${u.id === App.me.user.id ? 'disabled' : ''}>${creatable.concat(creatable.includes(u.role) ? [] : [u.role]).map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(roles[r])}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" id="eu-active" ${u.active ? 'checked' : ''} ${u.id === App.me.user.id ? 'disabled' : ''}> Usuário ativo</label>
        <p class="small muted" style="margin-top:0.6rem">Desativar ou mudar o perfil encerra as sessões do usuário. O histórico de ações dele é mantido.</p>`,
      actions: [{ label: 'Cancelar', value: false }, {
        label: 'Salvar', kind: 'primary',
        onClick: async (c, m) => {
          await api('PUT', `/api/usuarios/${u.id}`, { name: m.querySelector('#eu-name').value.trim(), role: m.querySelector('#eu-role').value, active: m.querySelector('#eu-active').checked });
          toast('Usuário atualizado.');
          usuarios(box, App);
          return true;
        },
      }],
    });
  }));

  box.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    const u = users.find((x) => x.id === Number(b.dataset.reset));
    if (!(await confirmDialog('Redefinir senha', `Gerar um código de redefinição para ${esc(u.name)}? As sessões abertas dele serão encerradas.`))) return;
    try {
      const r = await api('POST', `/api/usuarios/${u.id}/redefinir`);
      await showOnceCode('Código de redefinição', `Entregue a ${esc(u.name)} (login <span class="mono">${esc(u.username)}</span>). Válido por ${r.expires_hours} horas.`, r.activation_code);
    } catch (e) { toastError(e); }
  }));

  box.querySelectorAll('[data-kill]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/api/usuarios/${b.dataset.kill}/encerrar-sessoes`); toast('Sessões encerradas.'); } catch (e) { toastError(e); }
  }));

  box.querySelectorAll('[data-perm]').forEach((b) => b.addEventListener('click', () => {
    const u = users.find((x) => x.id === Number(b.dataset.perm));
    const ov = Object.fromEntries(u.overrides.map((o) => [o.perm, !!o.granted]));
    const allowed = (k) => {
      if (meta.ceo_only.includes(k)) return u.role === 'ceo';
      if (meta.restricted.includes(k)) return u.role === 'gerente' || u.role === 'ceo';
      return true;
    };
    modal({
      title: `Permissões de ${u.name} (${roles[u.role]})`, wide: true,
      body: `<p class="small muted" style="margin-bottom:0.7rem">"Padrão" segue o perfil. Você só pode conceder permissões que você mesmo tem; permissões restritas só valem para gerente/CEO.</p>
        <div class="table-wrap" style="max-height:55vh"><table><thead><tr><th>Permissão</th><th>Padrão do perfil</th><th>Ajuste</th></tr></thead>
        <tbody>${Object.entries(meta.perms).map(([k, l]) => `<tr><td>${esc(l)}</td><td>${meta.defaults[u.role].includes(k) ? 'sim' : 'não'}</td>
          <td><select data-p="${k}" ${allowed(k) ? '' : 'disabled'} aria-label="Ajuste de ${esc(l)}">
            <option value="" ${ov[k] === undefined ? 'selected' : ''}>Padrão</option>
            <option value="1" ${ov[k] === true ? 'selected' : ''} ${App.me.user.perms.includes(k) ? '' : 'disabled'}>Conceder</option>
            <option value="0" ${ov[k] === false ? 'selected' : ''}>Retirar</option></select></td></tr>`).join('')}</tbody></table></div>`,
      actions: [{ label: 'Cancelar', value: false }, {
        label: 'Salvar permissões', kind: 'primary',
        onClick: async (c, m) => {
          const overrides = {};
          m.querySelectorAll('[data-p]').forEach((s) => {
            const before = ov[s.dataset.p];
            const now = s.value === '' ? undefined : s.value === '1';
            if (before !== now) overrides[s.dataset.p] = now === undefined ? null : now;
          });
          await api('PUT', `/api/usuarios/${u.id}/permissoes`, { overrides });
          toast('Permissões atualizadas.');
          usuarios(box, App);
          return true;
        },
      }],
    });
  }));
}

async function config(box, App) {
  const r = await api('GET', '/api/config');
  const v = r.values;
  const can = (k) => App.can(r.scope[k]);
  const dis = (k) => (can(k) ? '' : 'disabled');
  const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  let levels = [...(v.classificacao_niveis || [])];
  box.innerHTML = `<form id="cfg" class="stack" novalidate>
    <div class="card"><h2 style="margin-bottom:0.8rem">Loja e sistema</h2><div class="grid grid-3">
      <div class="field"><label for="k-nome">Nome da loja</label><input id="k-nome" value="${esc(v.loja_nome)}" ${dis('loja_nome')}></div>
      <div class="field"><label for="k-tz">Fuso horário</label><input id="k-tz" value="${esc(v.fuso_horario)}" ${dis('fuso_horario')}><div class="hint">Padrão adotado: America/Fortaleza (São Luís, UTC−3).</div></div>
      <div class="field"><label for="k-moeda">Moeda</label><select id="k-moeda" ${dis('moeda')}><option value="BRL">Real (BRL)</option></select></div></div>
      <div class="field"><label for="k-contato">Contato exibido no site</label><input id="k-contato" value="${esc(v.loja_contato)}" ${dis('loja_contato')}></div></div>

    <div class="card"><h2 style="margin-bottom:0.8rem">Preços e grade</h2><div class="grid grid-2">
      <div class="field"><label for="k-base">Preço da tabela refere-se a</label><select id="k-base" ${dis('preco_tabela_base')}><option value="peca" ${v.preco_tabela_base === 'peca' ? 'selected' : ''}>Peça (1 lente)</option><option value="par" ${v.preco_tabela_base === 'par' ? 'selected' : ''}>Par (2 lentes)</option></select>
        <label class="check" style="margin-top:0.5rem"><input type="checkbox" id="k-base-ok" ${v.preco_tabela_base_confirmado ? 'checked' : ''} ${dis('preco_tabela_base_confirmado')}> Confirmado pela OptiPrime</label>
        <div class="hint">A tabela promocional não informa. Hoje os preços cadastrados são tratados como preço por peça; o par custa 2× a peça, salvo preço de par próprio na faixa. Se a tabela for por par, ajuste as faixas dos produtos.</div></div>
      <div class="field"><label for="k-step">Passo da grade (dioptrias)</label><select id="k-step" ${dis('grade_passo')}>${[0.125, 0.25, 0.5].map((s) => `<option value="${s}" ${v.grade_passo === s ? 'selected' : ''}>${String(s).replace('.', ',')}</option>`).join('')}</select>
        <label class="check" style="margin-top:0.5rem"><input type="checkbox" id="k-step-ok" ${v.grade_passo_confirmado ? 'checked' : ''} ${dis('grade_passo_confirmado')}> Confirmado pela OptiPrime</label>
        <div class="hint">A tabela só informa os limites das faixas; 0,25 é o passo óptico usual.</div></div></div></div>

    <div class="card"><h2 style="margin-bottom:0.8rem">Estoque e site</h2><div class="grid grid-3">
      <div class="field"><label for="k-pol">Venda acima do estoque (regra geral)</label><select id="k-pol" ${dis('politica_estoque')}>
        ${[['avisar', 'Avisar e pedir confirmação'], ['bloquear', 'Bloquear'], ['permitir', 'Permitir sem aviso']].map(([a, l]) => `<option value="${a}" ${v.politica_estoque === a ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="hint">Padrão adotado: avisar, porque o estoque inicial começa vazio. Cada produto pode ter regra própria.</div></div>
      <div class="field"><label class="check" style="margin-top:1.6rem"><input type="checkbox" id="k-site" ${v.site_pedidos_ativo ? 'checked' : ''} ${dis('site_pedidos_ativo')}> Receber pedidos pelo site</label></div>
      <div class="field"><label class="check" style="margin-top:1.6rem"><input type="checkbox" id="k-prices" ${v.mostrar_precos_site ? 'checked' : ''} ${dis('mostrar_precos_site')}> Mostrar preços no site</label></div></div></div>

    <div class="card"><h2 style="margin-bottom:0.8rem">Análise de clientes e resumo semanal</h2><div class="grid grid-4">
      <div class="field"><label for="k-in">Alerta de inatividade (meses)</label><input id="k-in" type="number" min="1" max="24" value="${v.inatividade_meses}" ${dis('inatividade_meses')}></div>
      <div class="field"><label for="k-win">Período de análise (dias)</label><input id="k-win" type="number" min="30" max="1095" value="${v.janela_analise_dias}" ${dis('janela_analise_dias')}></div>
      <div class="field"><label for="k-cb">Classificar por</label><select id="k-cb" ${dis('classificacao_base')}><option value="media_mensal" ${v.classificacao_base === 'media_mensal' ? 'selected' : ''}>Média mensal</option><option value="total_mes" ${v.classificacao_base === 'total_mes' ? 'selected' : ''}>Total do mês corrente</option></select></div>
      <div class="field"><label for="k-wd">Semana termina em</label><select id="k-wd" ${dis('semana_fim_dia')}>${days.map((d, i) => `<option value="${i}" ${v.semana_fim_dia === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div></div>
      <h3 style="margin:0.4rem 0 0.5rem">Níveis de classificação</h3>
      <p class="small muted" style="margin-bottom:0.6rem">Cada nível tem um valor mínimo. O cliente recebe o maior nível cujo mínimo ele atinge — assim as faixas nunca se sobrepõem. Abaixo do menor mínimo, o cliente fica sem nível.</p>
      <div id="lv"></div><button type="button" class="btn btn-sm" id="lv-add" ${dis('classificacao_niveis')}>+ Nível</button></div>

    <div class="card"><h2 style="margin-bottom:0.8rem">Segurança de acesso</h2><div class="grid grid-4">
      <div class="field"><label for="k-sh">Duração máxima da sessão (h)</label><input id="k-sh" type="number" min="1" max="72" value="${v.sessao_horas}" ${dis('sessao_horas')}></div>
      <div class="field"><label for="k-si">Encerrar após inatividade (min)</label><input id="k-si" type="number" min="5" max="1440" value="${v.sessao_inatividade_min}" ${dis('sessao_inatividade_min')}></div>
      <div class="field"><label for="k-tl">Tentativas de login</label><input id="k-tl" type="number" min="3" max="20" value="${v.tentativas_login}" ${dis('tentativas_login')}></div>
      <div class="field"><label for="k-bm">Bloqueio após tentativas (min)</label><input id="k-bm" type="number" min="1" max="1440" value="${v.bloqueio_min}" ${dis('bloqueio_min')}></div></div></div>
    <div><button class="btn btn-primary btn-lg">Salvar configurações</button> <span class="small muted">Campos desabilitados só podem ser alterados pelo CEO.</span></div></form>`;
  const drawLv = () => {
    const sorted = levels.map((l, i) => ({ ...l, i }));
    box.querySelector('#lv').innerHTML = sorted.length ? `<div class="table-wrap"><table><thead><tr><th>Nome do nível</th><th>Mínimo (R$)</th><th></th></tr></thead><tbody>
      ${sorted.map((l) => `<tr><td><input data-lv-n="${l.i}" value="${esc(l.nome)}" ${dis('classificacao_niveis')}></td><td><input data-lv-m="${l.i}" inputmode="decimal" value="${moneyInput(l.minimo_centavos)}" ${dis('classificacao_niveis')}></td>
      <td><button type="button" class="btn btn-ghost btn-sm" data-lv-rm="${l.i}" ${dis('classificacao_niveis')}>✕</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="small muted">Nenhum nível definido.</p>';
    box.querySelectorAll('[data-lv-rm]').forEach((b) => b.addEventListener('click', () => { readLv(); levels.splice(Number(b.dataset.lvRm), 1); drawLv(); }));
  };
  const readLv = () => {
    levels = levels.map((l, i) => ({ nome: box.querySelector(`[data-lv-n="${i}"]`)?.value.trim() ?? l.nome, minimo_centavos: parseMoney(box.querySelector(`[data-lv-m="${i}"]`)?.value) ?? l.minimo_centavos }));
  };
  drawLv();
  box.querySelector('#lv-add').addEventListener('click', () => { readLv(); levels.push({ nome: '', minimo_centavos: null }); drawLv(); });
  box.querySelector('#cfg').addEventListener('submit', async (e) => {
    e.preventDefault();
    readLv();
    const g = (id) => box.querySelector(id);
    const all = {
      loja_nome: g('#k-nome').value, fuso_horario: g('#k-tz').value.trim(), moeda: g('#k-moeda').value, loja_contato: g('#k-contato').value,
      preco_tabela_base: g('#k-base').value, preco_tabela_base_confirmado: g('#k-base-ok').checked,
      grade_passo: Number(g('#k-step').value), grade_passo_confirmado: g('#k-step-ok').checked,
      politica_estoque: g('#k-pol').value, site_pedidos_ativo: g('#k-site').checked, mostrar_precos_site: g('#k-prices').checked,
      inatividade_meses: Number(g('#k-in').value), janela_analise_dias: Number(g('#k-win').value), classificacao_base: g('#k-cb').value,
      semana_fim_dia: Number(g('#k-wd').value), classificacao_niveis: levels,
      sessao_horas: Number(g('#k-sh').value), sessao_inatividade_min: Number(g('#k-si').value), tentativas_login: Number(g('#k-tl').value), bloqueio_min: Number(g('#k-bm').value),
    };
    const values = Object.fromEntries(Object.entries(all).filter(([k]) => can(k)));
    try { await api('PUT', '/api/config', { values }); toast('Configurações salvas.'); config(box, App); } catch (ex) { toastError(ex); }
  });
}

async function auditoria(box) {
  const f = { acao: '', usuario: '', page: 1 };
  box.innerHTML = `<div class="card" style="margin-bottom:1rem"><div class="grid grid-3">
    <div class="field"><label for="au-a">Ação</label><input id="au-a" placeholder="ex.: login, pedido, permissoes"></div>
    <div class="field"><label for="au-u">Usuário</label><input id="au-u"></div></div>
    <p class="small muted">O registro é somente-inclusão: não pode ser alterado nem apagado. Senhas, códigos e tokens nunca são registrados.</p></div>
    <div class="card flush"><div class="table-wrap" id="au-l"></div></div>`;
  const load = async () => {
    const r = await api('GET', `/api/auditoria?${new URLSearchParams(f)}`);
    box.querySelector('#au-l').innerHTML = `<table><thead><tr><th>Data</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhes</th><th>IP</th></tr></thead>
      <tbody>${r.rows.map((a) => `<tr><td class="nowrap">${fmtDateTime(a.at)}</td><td>${esc(a.actor_name || a.actor_type)}</td><td class="mono small">${esc(a.action)}</td><td class="small">${esc(a.entity || '')} ${a.entity_id ?? ''}</td>
        <td class="small" style="max-width:420px;overflow-wrap:anywhere">${esc(a.details || '')}</td><td class="small muted">${esc(a.ip || '')}</td></tr>`).join('')}</tbody></table>
      <div class="pager" style="padding:0.6rem 1rem"><span class="small muted">${r.total} registro(s)</span><div class="row">
      <button class="btn btn-sm" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Anterior</button><button class="btn btn-sm" data-pg="1" ${r.page * r.size >= r.total ? 'disabled' : ''}>Próxima</button></div></div>`;
    box.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { f.page += Number(b.dataset.pg); load(); }));
  };
  let t;
  box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.acao = box.querySelector('#au-a').value; f.usuario = box.querySelector('#au-u').value; f.page = 1; load(); }, 300); });
  await load();
}

