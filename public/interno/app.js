import {
  api, esc, toast, toastError, applyTheme, getTheme, bindThemeToggle, themeToggleButton, logoImg, setTimeZone, modal,
} from '/shared/ui.js';

const THEME_KEY = 'op-tema-loja';
const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  painel: I('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  balcao: I('<path d="M3 7h18l-2 11H5z"/><path d="M8 7a4 4 0 0 1 8 0"/>'),
  pedidos: I('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>'),
  caixa: I('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>'),
  estoque: I('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  produtos: I('<circle cx="9" cy="12" r="5"/><circle cx="17" cy="12" r="4"/>'),
  clientes: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>'),
  analise: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  financeiro: I('<path d="M12 2v20M17 6.5c0-1.9-2.2-3.5-5-3.5s-5 1.6-5 3.5S9.2 10 12 10s5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5"/>'),
  admin: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>'),
  pendencias: I('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>'),
  menu: I('<path d="M3 6h18M3 12h18M3 18h18"/>'),
};

export const App = {
  me: null,
  can(...perms) { return !!this.me && perms.some((p) => this.me.user.perms.includes(p)); },
  go(hash) { location.hash = hash; },
  settings() { return this.me?.settings || {}; },
};

const ROUTES = [
  { path: '', title: 'Painel', icon: 'painel', perms: ['painel.ver'], load: () => import('./views/painel.js') },
  { path: 'balcao', title: 'Balcão', icon: 'balcao', perms: ['vendas.lancar'], load: () => import('./views/balcao.js') },
  { path: 'pedidos', title: 'Pedidos', icon: 'pedidos', perms: ['pedidos.ver', 'vendas.lancar'], load: () => import('./views/pedidos.js') },
  { path: 'caixa', title: 'Caixa', icon: 'caixa', perms: ['caixa.receber', 'caixa.fechar'], load: () => import('./views/caixa.js') },
  { path: 'estoque', title: 'Estoque', icon: 'estoque', perms: ['estoque.ver'], load: () => import('./views/estoque.js') },
  { path: 'produtos', title: 'Produtos', icon: 'produtos', perms: ['produtos.ver'], load: () => import('./views/produtos.js') },
  { path: 'clientes', title: 'Clientes', icon: 'clientes', perms: ['clientes.ver'], load: () => import('./views/clientes.js') },
  { path: 'analise', title: 'Análise de clientes', icon: 'analise', perms: ['analise.clientes'], group: 'Gestão', load: () => import('./views/analise.js') },
  { path: 'financeiro', title: 'Financeiro', icon: 'financeiro', perms: ['financeiro.ver'], group: 'Gestão', load: () => import('./views/financeiro.js') },
  { path: 'pendencias', title: 'Pendências de dados', icon: 'pendencias', perms: ['produtos.editar', 'config.loja'], group: 'Gestão', load: () => import('./views/pendencias.js') },
  { path: 'admin', title: 'Administração', icon: 'admin', perms: ['usuarios.gerir', 'config.loja', 'config.sistema', 'auditoria.ver'], group: 'Gestão', load: () => import('./views/admin.js') },
];

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, ...rest] = h.split('?')[0].split('/');
  const query = Object.fromEntries(new URLSearchParams(h.split('?')[1] || ''));
  return { path: path || '', args: rest, query };
}

const root = document.getElementById('app');

async function boot() {
  document.documentElement.classList.remove('demo');
  applyTheme(getTheme(THEME_KEY), THEME_KEY);
  bindThemeToggle(THEME_KEY, (t) => { if (App.me?.user) api('PUT', '/api/me/tema', { theme: t }).catch(() => {}); });
  window.addEventListener('op:unauthorized', () => { if (App.me?.user) { App.me = null; renderLogin('Sua sessão terminou. Entre novamente.'); } });
  try {
    App.me = await api('GET', '/api/me');
  } catch (e) {
    root.innerHTML = `<div class="empty"><h3>Não foi possível conectar ao servidor</h3><p>${esc(e.message)}</p></div>`;
    return;
  }
  document.documentElement.classList.toggle('demo', !!App.me.demo);
  if (!App.me.user) return renderLogin();
  if (App.me.user.theme && App.me.user.theme !== getTheme(THEME_KEY)) applyTheme(App.me.user.theme, THEME_KEY);
  if (App.me.user.must_change_password) return renderChangePassword(true);
  setTimeZone(App.me.settings.fuso_horario);
  renderShell();
}

function renderLogin(msg) {
  root.innerHTML = `${App.me?.demo ? '<div class="demo-banner">AMBIENTE DE DEMONSTRAÇÃO — DADOS FICTÍCIOS</div>' : ''}
  <main class="login-wrap" id="conteudo">
    <div class="login-scene" aria-hidden="true"><picture><source type="image/webp" srcset="/shared/img/hero-lente-1600.webp"><img src="/shared/img/hero-lente-1600.jpg" alt=""></picture>
      <div class="cap"><div class="eyebrow" style="color:#a1a1a6">OptiPrime · Sistema da loja</div><h2>Balcão, caixa e estoque em um só lugar.</h2></div></div>
    <div class="login-side"><div class="login-card">
      ${logoImg('logo')}
      <div class="card">
        <div class="eyebrow" style="margin-bottom:0.3rem">Sistema da loja</div>
        <h1 style="margin-bottom:1.2rem">Entrar</h1>
        ${msg ? `<div class="alert alert-warn" style="margin-bottom:0.9rem">${esc(msg)}</div>` : ''}
        <form id="f-login" novalidate>
          <div class="field"><label for="l-user">Usuário</label><input id="l-user" autocomplete="username" required autocapitalize="none"></div>
          <div class="field"><label for="l-pass">Senha</label><input id="l-pass" type="password" autocomplete="current-password" required></div>
          <div class="error-text" id="l-err" role="alert"></div>
          <button class="btn btn-primary btn-block btn-lg" style="margin-top:0.6rem">Entrar</button>
        </form>
        <div class="login-foot">
          <button class="btn btn-ghost btn-sm" id="l-code" type="button">Tenho um código (primeiro acesso / redefinição)</button>
          ${themeToggleButton()}
        </div>
      </div>
    </div></div>
  </main>`;
  applyTheme(document.documentElement.dataset.theme, THEME_KEY);
  root.querySelector('#l-user').focus();
  root.querySelector('#f-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = root.querySelector('#l-err');
    err.textContent = '';
    try {
      await api('POST', '/api/login', { username: root.querySelector('#l-user').value.trim(), password: root.querySelector('#l-pass').value });
      location.hash = '#/';
      // "Pular para o conteúdo" sem acionar o roteador por hash.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a.skip-link');
  if (!a) return;
  e.preventDefault();
  document.getElementById('conteudo')?.focus();
});

boot();
    } catch (ex) { err.textContent = ex.message; }
  });
  root.querySelector('#l-code').addEventListener('click', () => {
    modal({
      title: 'Definir senha com código',
      body: `<p class="small muted" style="margin-bottom:0.8rem">Use o código de uso único entregue pelo gerente/CEO (primeiro acesso ou redefinição).</p>
        <div class="field"><label for="r-user">Usuário</label><input id="r-user" autocapitalize="none" autocomplete="username"></div>
        <div class="field"><label for="r-code">Código</label><input id="r-code" class="mono" placeholder="XXXX-XXXX-XXXX" autocomplete="one-time-code"></div>
        <div class="field"><label for="r-new">Nova senha</label><input id="r-new" type="password" autocomplete="new-password">
          <div class="hint">Mínimo de 8 caracteres com letras e números (12 para gerente e CEO).</div></div>
        <div class="field"><label for="r-new2">Repita a nova senha</label><input id="r-new2" type="password" autocomplete="new-password"></div>`,
      actions: [
        { label: 'Cancelar', value: false },
        {
          label: 'Definir senha', kind: 'primary',
          onClick: async (close, el) => {
            const nova = el.querySelector('#r-new').value;
            if (nova !== el.querySelector('#r-new2').value) { toast('As senhas não conferem.', 'error'); return false; }
            await api('POST', '/api/redefinir', { username: el.querySelector('#r-user').value.trim(), codigo: el.querySelector('#r-code').value, nova });
            toast('Senha definida. Entre com a nova senha.');
            return true;
          },
        },
      ],
    });
  });
}

function renderChangePassword(forced) {
  return modal({
    title: forced ? 'Defina uma nova senha' : 'Trocar minha senha',
    body: `<div class="field"><label for="c-old">Senha atual</label><input id="c-old" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="c-new">Nova senha</label><input id="c-new" type="password" autocomplete="new-password">
      <div class="hint">Mínimo de 8 caracteres com letras e números (12 para gerente e CEO).</div></div>
      <div class="field"><label for="c-new2">Repita a nova senha</label><input id="c-new2" type="password" autocomplete="new-password"></div>`,
    actions: [
      { label: 'Cancelar', value: false },
      {
        label: 'Salvar', kind: 'primary',
        onClick: async (close, el) => {
          const nova = el.querySelector('#c-new').value;
          if (nova !== el.querySelector('#c-new2').value) { toast('As senhas não conferem.', 'error'); return false; }
          await api('POST', '/api/me/senha', { atual: el.querySelector('#c-old').value, nova });
          toast('Senha alterada. As outras sessões foram encerradas.');
          return true;
        },
      },
    ],
  }).then(() => { if (forced) boot(); });
}

function navHtml(counts = {}) {
  const cur = parseHash().path;
  let lastGroup = null;
  return ROUTES.filter((r) => App.can(...r.perms)).map((r) => {
    let g = '';
    if (r.group && r.group !== lastGroup) { g = `<div class="group eyebrow">${esc(r.group)}</div>`; lastGroup = r.group; }
    const n = counts[r.path];
    return `${g}<a href="#/${r.path}" ${cur === r.path ? 'aria-current="page"' : ''}>${ICONS[r.icon]}<span>${esc(r.title)}</span>${n ? `<span class="count" aria-label="${n} pendentes">${n}</span>` : ''}</a>`;
  }).join('');
}

function renderShell() {
  const u = App.me.user;
  root.innerHTML = `${App.me.demo ? '<div class="demo-banner">AMBIENTE DE DEMONSTRAÇÃO — DADOS FICTÍCIOS, SEPARADOS DA OPERAÇÃO REAL</div>' : ''}
  <div class="shell" id="shell">
    <aside class="side" aria-label="Menu principal">
      <div class="brand"><a href="#/">${logoImg()}</a></div>
      <nav class="nav" id="nav">${navHtml()}</nav>
      <div class="me">
        <div class="name">${esc(u.name)}</div>
        <div class="muted small">${esc(App.me.roles[u.role])} · ${esc(u.username)}</div>
        <div class="row" style="margin-top:0.6rem;gap:0.3rem">
          <button class="btn btn-ghost btn-sm" id="btn-senha">Trocar senha</button>
          <button class="btn btn-ghost btn-sm" id="btn-sair">Sair</button>
        </div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="row"><button class="btn btn-ghost btn-sm menu-btn" id="btn-menu" aria-label="Abrir menu">${ICONS.menu}</button>
          <span class="eyebrow" id="crumb"></span></div>
        <div class="row">${themeToggleButton()}</div>
      </header>
      <main class="content" id="conteudo" tabindex="-1"></main>
    </div>
  </div>`;
  applyTheme(document.documentElement.dataset.theme, THEME_KEY);
  root.querySelector('#btn-sair').addEventListener('click', async () => {
    await api('POST', '/api/logout').catch(() => {});
    App.me = { user: null, demo: App.me.demo };
    renderLogin();
  });
  root.querySelector('#btn-senha').addEventListener('click', () => renderChangePassword(false));
  root.querySelector('#btn-menu').addEventListener('click', () => root.querySelector('#shell').classList.toggle('nav-open'));
  window.onhashchange = route;
  route();
  refreshCounts();
}

async function refreshCounts() {
  if (!App.can('painel.ver')) return;
  try {
    const p = await api('GET', '/api/painel');
    const counts = {
      caixa: p.fila_caixa || 0,
      pedidos: (p.site || []).filter((s) => s.status === 'recebido').reduce((a, s) => a + s.n, 0),
      estoque: p.estoque_baixo || 0,
      pendencias: p.pendencias || 0,
    };
    App.counts = counts;
    const nav = document.getElementById('nav');
    if (nav) nav.innerHTML = navHtml(counts);
  } catch { /* contadores são opcionais */ }
}
App.refreshCounts = refreshCounts;

let renderSeq = 0;
async function route() {
  const { path, args, query } = parseHash();
  const r = ROUTES.find((x) => x.path === path);
  const main = document.getElementById('conteudo');
  document.getElementById('shell')?.classList.remove('nav-open');
  const nav = document.getElementById('nav');
  if (nav) nav.innerHTML = navHtml(App.counts);
  if (!r) { main.innerHTML = '<div class="empty"><h3>Página não encontrada</h3><a href="#/">Voltar ao painel</a></div>'; return; }
  if (!App.can(...r.perms)) { main.innerHTML = '<div class="empty"><h3>Acesso não permitido</h3><p>Seu perfil não tem acesso a esta área.</p></div>'; return; }
  document.getElementById('crumb').textContent = r.title;
  document.title = `${r.title} · OptiPrime`;
  const seq = ++renderSeq;
  main.innerHTML = '<div class="empty">Carregando…</div>';
  try {
    const mod = await r.load();
    if (seq !== renderSeq) return;
    await mod.render(main, { args, query, App });
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e?.data?.must_change_password) return renderChangePassword(true);
    main.innerHTML = `<div class="empty"><h3>Não foi possível carregar</h3><p>${esc(e.message)}</p></div>`;
    toastError(e);
  }
  main.focus({ preventScroll: true });
}

boot();
