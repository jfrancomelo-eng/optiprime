import {
  api, esc, brl, toast, toastError, modal, debounce, fmtDateTime, applyTheme, getTheme, bindThemeToggle, themeToggleButton, logoImg, statusBadge, promptDialog,
} from '/shared/ui.js';
import { GradePicker } from '/shared/grade-picker.js';
import { packagingHtml } from '/shared/embalagem.js';
import { UNITS, describeVariant, tierSummary, fmtGrau, fmtBase } from '/shared/grade.js';

const THEME_KEY = 'op-tema-site';
const root = document.getElementById('app');
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let me = null;
let catalog = null;
let vitrine = null;
let cart = [];
let cleanup = [];

const cartKey = () => `op-carrinho-${me?.customer?.code || ''}`;
function loadCart() { try { cart = JSON.parse(localStorage.getItem(cartKey()) || '[]'); } catch { cart = []; } }
function saveCart() { try { localStorage.setItem(cartKey(), JSON.stringify(cart)); } catch { /* sem armazenamento local */ } updateCount(); }
function updateCount() { const c = document.getElementById('cart-n'); if (!c) return; c.textContent = cart.length ? String(cart.length) : ''; c.hidden = !cart.length; }

const pic = (name, alt, cls = '', eager = false) => `<picture><source type="image/webp" srcset="/img/${name}-800.webp 800w, /img/${name}-1600.webp 1600w" sizes="(max-width: 900px) 100vw, 60vw">
  <img class="${cls}" src="/img/${name}-1600.jpg" alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>`;
const minus = (s) => String(s).replace(/^-/, '−');
const ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>';

// ---------------------------------------------------------------- inicialização
async function boot() {
  document.documentElement.classList.remove('demo');
  applyTheme(getTheme(THEME_KEY), THEME_KEY);
  try { me = await api('GET', '/api/me'); } catch (e) { root.innerHTML = `<div class="empty"><h3>Não foi possível conectar</h3><p>${esc(e.message)}</p></div>`; return; }
  document.documentElement.classList.toggle('demo', !!me.demo);
  if (me.customer) loadCart();
  renderShell();
}

function navLinks() {
  if (!me.customer) {
    return `<a href="#/" data-go="distribuidora">A distribuidora</a><a href="#/" data-go="linhas">Linhas</a><a href="#/" data-go="como-funciona">Como funciona</a>
      <a href="#/" data-go="contato">Contato</a>${themeToggleButton('link')}<a class="nav-cta" href="#/entrar">Área do cliente</a>`;
  }
  return `<a href="#/catalogo" data-r="catalogo">Catálogo</a><a href="#/pedidos" data-r="pedidos">Meus pedidos</a>
    <a href="#/carrinho" data-r="carrinho">Pedido atual<span class="cart-count" id="cart-n" hidden></span></a><a href="#/sobre" data-r="sobre">A OptiPrime</a>
    ${themeToggleButton('link')}<button class="link" id="pw">Senha</button><button class="link" id="out">Sair</button>`;
}

function renderShell() {
  root.innerHTML = `${me.demo ? '<div class="demo-banner">AMBIENTE DE DEMONSTRAÇÃO — DADOS FICTÍCIOS</div>' : ''}
    <header class="nav-bar" id="nav"><div class="nav-in"><a class="nav-logo" href="#/" aria-label="OptiPrime — início">${logoImg()}</a>
      <button class="nav-menu-btn" id="menu" aria-label="Abrir menu" aria-expanded="false">${ICON_MENU}</button>
      <nav class="nav-links" aria-label="Principal">${navLinks()}</nav></div></header>
    <main id="conteudo" tabindex="-1"></main>
    <footer class="site-foot"><div class="in"><span>© ${new Date().getFullYear()} ${esc(me.loja.nome)}</span><span>${esc(me.loja.contato)}</span>
      ${me.customer ? `<span>Conectado como <strong>${esc(me.customer.company_name)}</strong> (<span class="mono">${esc(me.customer.code)}</span>)</span>` : ''}</div></footer>`;
  applyTheme(document.documentElement.dataset.theme, THEME_KEY);
  updateCount();
  const nav = root.querySelector('#nav');
  root.querySelector('#menu').addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    root.querySelector('#menu').setAttribute('aria-expanded', String(open));
  });
  nav.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      nav.classList.remove('open');
      if (location.hash.replace(/^#\/?/, '') !== '' && location.hash !== '#/sobre') { sessionStorage.setItem('op-goto', go.dataset.go); location.hash = '#/'; return; }
      scrollToId(go.dataset.go);
    } else if (e.target.closest('a')) nav.classList.remove('open');
  });
  root.querySelector('#out')?.addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); me.customer = null; cart = []; catalog = null; location.hash = '#/'; renderShell(); });
  root.querySelector('#pw')?.addEventListener('click', () => modal({
    title: 'Trocar senha',
    body: `<div class="field"><label for="p0">Senha atual</label><input id="p0" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="p1">Nova senha</label><input id="p1" type="password" autocomplete="new-password"><div class="hint">Mínimo de 8 caracteres, com letras e números.</div></div>`,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Salvar', kind: 'primary', onClick: async (c, m) => { await api('POST', '/api/me/senha', { atual: m.querySelector('#p0').value, nova: m.querySelector('#p1').value }); toast('Senha alterada.'); return true; } }],
  }));
  window.onhashchange = route;
  route();
}

function scrollToId(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  cleanup.forEach((fn) => fn());
  cleanup = [];
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [path, arg] = h.split('/');
  const nav = root.querySelector('#nav');
  nav.classList.remove('open', 'over-hero');
  root.querySelectorAll('.nav-links a[data-r]').forEach((a) => (a.dataset.r === path ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const main = root.querySelector('#conteudo');
  const needLogin = ['catalogo', 'produto', 'carrinho', 'pedidos'].includes(path);
  if (needLogin && !me.customer) { sessionStorage.setItem('op-depois', h); location.hash = '#/entrar'; return; }
  try {
    if (path === '' && me.customer) { location.replace('#/catalogo'); return; }
    if (path === '' || path === 'sobre') await viewLanding(main);
    else if (path === 'entrar') { if (me.customer) { location.hash = '#/catalogo'; return; } viewAuth(main); }
    else if (path === 'catalogo') await viewCatalog(main);
    else if (path === 'produto') await viewProduct(main, Number(arg));
    else if (path === 'carrinho') viewCart(main);
    else if (path === 'pedidos' && arg) await viewOrder(main, Number(arg));
    else if (path === 'pedidos') await viewOrders(main);
    else main.innerHTML = '<div class="wrap empty"><h3>Página não encontrada</h3><p><a href="#/">Voltar ao início</a></p></div>';
  } catch (e) {
    if (seq !== routeSeq || e.status === 401) return;
    main.innerHTML = `<div class="wrap empty"><h3>Não foi possível carregar</h3><p>${esc(e.message)}</p></div>`;
  }
  if (seq !== routeSeq) return;
  if (path !== '' && path !== 'sobre') window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- página institucional
const LINE_IMG = {
  'vs-acabada': ['hero-lente', 'Lente acabada de visão simples sob luz de recorte'],
  'mf-acabada': ['otica', 'Óptico ajustando lente na armação'],
  'bloco-vs': ['laboratorio', 'Bloco de lente em gerador de surfaçagem'],
  'mf-bloco-156': ['laboratorio', 'Bloco multifocal em surfaçagem'],
  'mf-bloco-167': ['laboratorio', 'Bloco multifocal em surfaçagem'],
  bifocal: ['laboratorio', 'Bloco bifocal em surfaçagem'],
  'produtos-opticos': ['filtro-azul', 'Lente com filtro de luz azul diante de uma tela'],
};
const LINE_TEXT = {
  'vs-acabada': 'Lentes prontas para montagem, com antirreflexo, filtro azul, fotossensível e policarbonato. Grade regular e graus estendidos.',
  'mf-acabada': 'Multifocais acabadas 1.56 para entrega rápida na ótica, lançadas por lado: OD e OE.',
  'bloco-vs': 'Blocos de visão simples para surfaçagem em 1.56, 1.67 e 1.74, por base.',
  'mf-bloco-156': 'Blocos multifocais 1.56 por base, adição e lado, incluindo OptiBlue, Noline e Espace.',
  'mf-bloco-167': 'Blocos multifocais 1.67 em AR e filtro azul, por base, adição e lado.',
  bifocal: 'Blocos bifocais Ultex e Biovis nas bases 4 e 6.',
  'produtos-opticos': 'Itens de bancada: removedor de antirreflexo, ativador para fotossensível e caneta de teste de filtro azul.',
};

async function viewLanding(main) {
  if (!vitrine) vitrine = await api('GET', '/api/vitrine');
  const r = vitrine.resumo;
  const idx = r.indices.join(' · ');
  const manifest = 'Da tabela ao balcão da sua ótica: o grau exato, o lado certo e o preço da tabela, em cada pedido.';
  main.innerHTML = `
  <section class="hero" id="topo" aria-label="Abertura">
    <div class="hero-sticky">
      <div class="hero-media" id="hero-media">${pic('hero-lente', 'Lente oftálmica flutuando no escuro, com um fino arco de luz vermelha', '', true)}</div>
      <div class="hero-shade"></div>
      <svg class="hero-arc" viewBox="0 0 820 360" aria-hidden="true"><defs><radialGradient id="spk"><stop offset="0" stop-color="#ff5a62"/><stop offset="1" stop-color="#ff5a62" stop-opacity="0"/></radialGradient></defs>
        <path d="M 40 300 C 140 70, 560 -10, 760 60 C 812 80, 812 190, 740 300" fill="none" stroke="#e0242f" stroke-width="1.6" stroke-linecap="round"/>
        <g class="spark"><circle cx="40" cy="300" r="14" fill="url(#spk)"/><circle cx="40" cy="300" r="3.2" fill="#ff5a62"/></g></svg>
      <div class="hero-copy" id="hero-copy">
        <p class="eyebrow">OptiPrime · Distribuidora de lentes · São Luís</p>
        <h1><span class="ln">Precisão em cada grau.</span><span class="ln">Do pedido ao seu balcão.</span></h1>
        <p class="lead">Lentes acabadas, blocos e produtos ópticos para óticas e laboratórios. Peça on-line com o grau exato, o lado certo e o preço da tabela.</p>
        <div class="actions"><a class="pill pill-red" href="#/entrar">Fazer pedido</a><button class="pill pill-ghost" data-go="como-funciona">Como funciona</button></div>
      </div>
      <div class="scroll-cue" aria-hidden="true">Role<i></i></div>
    </div>
  </section>

  <section class="sec manifesto" aria-label="Manifesto"><div class="sec-in"><p id="manifesto">${manifest.split(' ').map((w) => `<span class="w${/grau|lado|preço/.test(w) ? ' red' : ''}">${esc(w)}</span>`).join(' ')}</p>
    <div class="specs reveal">
      <div class="spec"><div class="n" data-count="${r.produtos}">${r.produtos}</div><div class="l">itens na Tabela 2026</div></div>
      <div class="spec"><div class="n" data-count="${r.linhas}">${r.linhas}</div><div class="l">linhas de lentes e produtos</div></div>
      <div class="spec"><div class="n sm">${esc(minus(fmtGrau(r.esf_max)))}<span class="soft"> a </span>${esc(minus(fmtGrau(r.esf_min)))}</div><div class="l">faixa de esférico (ESF) na tabela</div></div>
      <div class="spec"><div class="n sm">${esc(r.indices[0] || '')}<span class="soft"> a </span>${esc(r.indices[r.indices.length - 1] || '')}</div><div class="l">índices de refração: ${esc(idx)}</div></div>
    </div></div></section>

  <section class="sec alt" id="distribuidora" aria-labelledby="h-dist"><div class="sec-in split reveal">
    <div class="media">${pic('distribuicao', 'Centro de distribuição de lentes organizado em gavetas e prateleiras')}</div>
    <div><p class="eyebrow">A distribuidora</p><h2 id="h-dist">Estoque organizado <span class="soft">grau a grau.</span></h2>
      <p class="intro">A OptiPrime distribui lentes e blocos para óticas e laboratórios a partir de São Luís. Cada combinação de produto, grau e lado tem controle próprio, para que o que você pede seja exatamente o que sai.</p>
      <ul class="ticks">
        <li><span class="k">01</span><div><strong>Lentes acabadas</strong><span>Visão simples e multifocais prontas para montagem.</span></div></li>
        <li><span class="k">02</span><div><strong>Blocos para surfaçagem</strong><span>Visão simples, multifocal e bifocal, por base e adição.</span></div></li>
        <li><span class="k">03</span><div><strong>Produtos ópticos</strong><span>Itens de bancada para o dia a dia do laboratório.</span></div></li>
      </ul></div></div></section>

  <section class="band" aria-labelledby="h-lab">${pic('laboratorio', 'Gerador de surfaçagem trabalhando um bloco de lente', 'band-img')}
    <div class="sec-in reveal"><p class="eyebrow" style="color:#a1a1a6">Para laboratórios</p><h2 id="h-lab">Blocos com a base certa <span class="soft">para cada receita.</span></h2>
      <p class="intro">Blocos de visão simples e multifocais em 1.56, 1.67 e 1.74, com antirreflexo, fotossensível e filtro azul.</p>
      <div class="chips">${['BASE 0.50', 'BASE 2.00', 'BASE 4.00', 'BASE 6.00', 'BASE 8.00', `ADD até ${fmtGrau(r.add_max)}`].map((c) => `<span class="chip">${c}</span>`).join('')}</div></div></section>

  <section class="sec" id="linhas" aria-labelledby="h-lin"><div class="sec-in">
    <div class="reveal"><p class="eyebrow">Linhas</p><h2 id="h-lin">Explore a grade <span class="soft">de cada lente.</span></h2>
      <p class="intro">Escolha uma linha e um produto para ver as faixas de grau da Tabela 2026. Os preços aparecem na área do cliente.</p></div>
    <div class="explorer reveal" id="explorer"></div></div></section>

  <section class="sec alt" id="como-funciona" aria-labelledby="h-como"><div class="sec-in">
    <div class="reveal"><p class="eyebrow">Como funciona</p><h2 id="h-como">Seu pedido, <span class="soft">em cinco passos.</span></h2>
      <p class="intro">O mesmo sistema que o balcão da OptiPrime usa recebe o seu pedido on-line, confere o estoque e acompanha cada etapa até a conclusão.</p></div>
    <div class="steps-wrap reveal" id="steps"></div>
    <div class="calc reveal" id="calc" aria-label="Calculadora de lentes"></div>
    <div class="steps-cta reveal"><a class="pill pill-red" href="#/entrar">Fazer meu pedido</a><p>Ainda sem acesso? <a class="textlink" href="#/entrar?primeiro">Primeiro acesso</a></p></div></div></section>

  <section class="sec" aria-labelledby="h-otica"><div class="sec-in split rev reveal">
    <div class="media">${pic('otica', 'Óptico encaixando uma lente em armação metálica na bancada')}</div>
    <div><p class="eyebrow">Para óticas</p><h2 id="h-otica">Feito para o ritmo <span class="soft">da sua bancada.</span></h2>
      <p class="intro">Peça quando for melhor para você. Cada pedido fica vinculado ao código da sua ótica, com histórico, situação atualizada e os mesmos preços da tabela do balcão.</p>
      <ul class="ticks">
        <li><span class="k">OD</span><div><strong>Multifocais por lado</strong><span>Direito e esquerdo identificados, com a mesma base e adição em um só passo.</span></div></li>
        <li><span class="k">1:2</span><div><strong>Peça ou par, sem ambiguidade</strong><span>1 peça = 1 lente. 1 par = 2 lentes. O total de lentes aparece em todo pedido.</span></div></li>
        <li><span class="k">◎</span><div><strong>Acompanhamento</strong><span>Recebido, em análise, confirmado, separado e concluído, com data de cada etapa.</span></div></li>
      </ul></div></div></section>

  <section class="sec alt" aria-labelledby="h-faq"><div class="sec-in reveal"><p class="eyebrow">Perguntas</p><h2 id="h-faq">Antes do primeiro pedido.</h2>
    <div class="faq">
      <details><summary>Como consigo acesso à área do cliente?</summary><p>A OptiPrime cadastra a sua ótica com um código de cliente e entrega um código de ativação de uso único. Em "Área do cliente › Primeiro acesso", você informa os dois e cria a sua senha.</p></details>
      <details><summary>Qual a diferença entre peça e par?</summary><p>Uma peça é uma lente. Um par são duas lentes do mesmo grau. Os preços da tabela são por peça; o par custa duas peças, salvo preço específico de par.</p></details>
      <details><summary>Como peço multifocais?</summary><p>Escolha "os dois lados (OD + OE)", informe a base e a adição uma vez e, nas acabadas, o esférico de cada lado. O sistema cria uma linha para o olho direito (OD) e outra para o esquerdo (OE).</p></details>
      <details><summary>O que é grau estendido?</summary><p>São faixas de grau fora da grade regular de um produto, com preço próprio na tabela. Elas aparecem identificadas na escolha do grau e no pedido.</p></details>
      <details><summary>Posso cancelar um pedido?</summary><p>Sim, pelo próprio site, enquanto ele estiver como "Recebido". Depois que a OptiPrime inicia a análise, fale com a equipe.</p></details>
    </div></div></section>

  <section class="sec closing" id="contato" aria-labelledby="h-cta"><div class="sec-in reveal"><p class="eyebrow">Contato</p><h2 id="h-cta">Pronto para o próximo pedido?</h2>
    <p class="intro">Entre na área do cliente ou fale com a OptiPrime para cadastrar a sua ótica.</p>
    <div class="row"><a class="pill pill-red" href="#/entrar">Área do cliente</a><a class="pill pill-ghost" href="#/entrar?primeiro">Primeiro acesso</a></div>
    <div class="contact-grid">
      <a href="https://wa.me/5598986042323" target="_blank" rel="noopener"><div class="t">WhatsApp</div><div class="v">(98) 98604-2323</div></a>
      <a href="https://instagram.com/optiprimeslzz" target="_blank" rel="noopener"><div class="t">Instagram</div><div class="v">@optiprimeslzz</div></a>
      <a href="https://www.google.com/maps/search/?api=1&query=Rua%20Ant%C3%B4nio%20Rayol%2C%2048%2C%20Centro%2C%20S%C3%A3o%20Lu%C3%ADs%20-%20MA" target="_blank" rel="noopener"><div class="t">Endereço</div><div class="v">Rua Antônio Rayol, 48 · Centro, São Luís</div></a>
    </div></div></section>`;

  root.querySelector('#nav').classList.add('over-hero');
  main.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); scrollToId(b.dataset.go); }));
  setupExplorer(main.querySelector('#explorer'));
  setupSteps(main.querySelector('#steps'));
  setupCalc(main.querySelector('#calc'));
  setupMotion(main);
  const go = sessionStorage.getItem('op-goto');
  if (go) { sessionStorage.removeItem('op-goto'); setTimeout(() => scrollToId(go), 60); } else if (location.hash === '#/sobre') window.scrollTo(0, 0);
}

// Movimento: hero fixo com aproximação, paralaxe pelo cursor, manifesto e revelações.
function setupMotion(main) {
  const nav = root.querySelector('#nav');
  const hero = main.querySelector('.hero');
  const media = main.querySelector('#hero-media img');
  const copy = main.querySelector('#hero-copy');
  const words = [...main.querySelectorAll('#manifesto .w')];
  const manifesto = main.querySelector('#manifesto');
  const bandSec = main.querySelector('.band');
  const band = bandSec?.querySelector('img');
  let mx = 0, my = 0, raf = 0;

  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); countUp(en.target); }
  }, { threshold: 0.18 });
  main.querySelectorAll('.reveal').forEach((el) => io.observe(el));
  cleanup.push(() => io.disconnect());

  if (REDUCED) { words.forEach((w) => w.classList.add('on')); nav.classList.remove('over-hero'); return; }

  const frame = () => {
    raf = 0;
    const vh = window.innerHeight;
    const hr = hero.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, -hr.top / (hr.height - vh)));
    if (media) media.style.transform = `translate3d(${mx * -12}px, ${my * -8}px, 0) scale(${1 + p * 0.22})`;
    if (media) media.style.filter = `brightness(${1 - p * 0.45})`;
    if (copy) {
      copy.style.opacity = String(Math.max(0, 1 - p * 1.8));
      copy.style.transform = window.innerWidth <= 760 ? `translateY(${p * -60}px)` : `translateY(calc(-50% - ${p * 60}px))`;
    }
    nav.classList.toggle('over-hero', hr.bottom > 80);
    if (manifesto) {
      const mr = manifesto.getBoundingClientRect();
      const q = Math.min(1, Math.max(0, (vh * 0.85 - mr.top) / (mr.height + vh * 0.35)));
      const n = Math.round(q * words.length);
      words.forEach((w, i) => w.classList.toggle('on', i < n));
    }
    if (band) {
      const br = bandSec.getBoundingClientRect();
      if (br.bottom > 0 && br.top < vh) band.style.transform = `translate3d(0, ${(br.top / vh) * -60}px, 0)`;
    }
  };
  const req = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const onMove = (e) => { mx = e.clientX / window.innerWidth - 0.5; my = e.clientY / window.innerHeight - 0.5; req(); };
  window.addEventListener('scroll', req, { passive: true });
  window.addEventListener('resize', req);
  window.addEventListener('pointermove', onMove, { passive: true });
  cleanup.push(() => { window.removeEventListener('scroll', req); window.removeEventListener('resize', req); window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); });
  frame();
}

function countUp(scope) {
  scope.querySelectorAll('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count);
    if (REDUCED || !end) return;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / 1100);
      el.textContent = String(Math.round(end * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

// Explorador de grade: dados reais da tabela, sem preços.
function setupExplorer(box) {
  const lines = vitrine.linhas;
  let line = lines[0];
  let prod = line.produtos[0];
  const ESF = [-15, 6], CIL = [-6, 0], ADD = [0.75, 3.5];
  const pct = (v, [a, b]) => ((v - a) / (b - a)) * 100;
  const gauge = (label, dim, range, ticks) => {
    const tiers = prod.faixas.filter((t) => t[dim + '_min'] !== null && t[dim + '_min'] !== undefined);
    if (!tiers.length) return '';
    const segs = tiers.map((t) => {
      const lo = Math.min(t[dim + '_min'], t[dim + '_max']), hi = Math.max(t[dim + '_min'], t[dim + '_max']);
      const l = pct(lo, range), w = Math.max(1.2, pct(hi, range) - l);
      return `<span class="seg ${t.is_extended ? 'ext' : ''}" style="left:${l}%;width:${w}%" title="${esc(`${label} ${fmtGrau(hi)} a ${fmtGrau(lo)}${t.is_extended ? ' (estendido)' : ''}`)}"></span>`;
    }).join('');
    const lo = Math.min(...tiers.map((t) => Math.min(t[dim + '_min'], t[dim + '_max']))), hi = Math.max(...tiers.map((t) => Math.max(t[dim + '_min'], t[dim + '_max'])));
    const zero = range[0] < 0 && range[1] >= 0 ? `<span class="zero" style="left:${pct(0, range)}%"></span>` : '';
    return `<div class="gauge"><div class="lbl"><strong>${label}</strong><span>${lo === hi ? fmtGrau(lo) : `${fmtGrau(hi)} a ${fmtGrau(lo)}`}</span></div>
      <div class="track" role="img" aria-label="${esc(`${label}: de ${fmtGrau(hi)} a ${fmtGrau(lo)}`)}">${zero}${segs}</div>
      <div class="scale">${ticks.map((t) => `<span>${t}</span>`).join('')}</div></div>`;
  };
  const draw = () => {
    const bases = [...new Set(prod.faixas.flatMap((t) => t.base_values || []))].sort((a, b) => a - b);
    const ext = prod.faixas.some((t) => t.is_extended);
    const [img, alt] = LINE_IMG[line.slug] || LINE_IMG['vs-acabada'];
    box.innerHTML = `<div class="ex-lines" role="tablist" aria-label="Linhas">${lines.map((l) => `<button class="ex-line" role="tab" id="ex-t-${esc(l.slug)}" aria-controls="ex-panel" tabindex="${l === line ? 0 : -1}" aria-selected="${l === line}" data-l="${esc(l.slug)}"><span>${esc(l.nome)}</span><span class="c">${l.produtos.length}</span></button>`).join('')}</div>
      <div class="ex-panel" role="tabpanel" id="ex-panel" aria-labelledby="ex-t-${esc(line.slug)}">
        <div class="ex-head">
          <div><p class="eyebrow">${esc(line.nome)}</p><p class="intro" style="margin-top:0.4rem">${esc(LINE_TEXT[line.slug] || '')}</p></div>
          <div class="media" style="aspect-ratio:1;border-radius:16px">${pic(img, alt)}</div></div>
        <div class="ex-prods" role="group" aria-label="Produtos">${line.produtos.map((p) => `<button class="ex-prod" aria-pressed="${p === prod}" data-p="${p.id}">${p.codigo ? `<span class="mono">${esc(p.codigo)}</span> · ` : ''}${esc(p.nome)}</button>`).join('')}</div>
        <h3 style="font-size:1.4rem;letter-spacing:-0.02em">${esc(prod.nome)}</h3>
        <p class="muted small" style="margin-top:0.3rem">${prod.indice ? `Índice ${esc(prod.indice)} · ` : ''}${prod.dims.includes('side') ? 'vendido por lado (OD/OE) · ' : ''}${prod.unidade === 'unidade' ? 'vendido por unidade' : '1 peça = 1 lente'}</p>
        ${gauge('ESF', 'esf', ESF, ['−15', '−10', '−5', '0', '+6'])}
        ${gauge('CIL', 'cil', CIL, ['−6', '−4', '−2', '0'])}
        ${gauge('ADD', 'add', ADD, ['+0.75', '+1.50', '+2.50', '+3.50'])}
        ${bases.length ? `<div class="gauge"><div class="lbl"><strong>BASE</strong><span>${bases.length} opç${bases.length > 1 ? 'ões' : 'ão'}</span></div><div class="chips" style="margin-top:0">${bases.map((b) => `<span class="chip">${fmtBase(b)}</span>`).join('')}</div></div>` : ''}
        ${prod.dims.some((d) => ['esf', 'cil', 'add'].includes(d)) ? `<div class="legend"><span><i></i>Grade regular</span>${ext ? '<span><i class="ext"></i>Grau estendido (preço próprio)</span>' : ''}</div>` : ''}
        ${!prod.dims.length ? '<p class="muted" style="margin-top:1.4rem">Produto sem grade de grau.</p>' : ''}
        <p style="margin-top:1.6rem"><a class="textlink" href="#/entrar">Ver preços e pedir</a></p>
      </div>`;
    box.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => { line = lines.find((l) => l.slug === b.dataset.l); prod = line.produtos[0]; draw(); box.querySelector('[aria-selected="true"]').focus(); }));
    box.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { prod = line.produtos.find((p) => String(p.id) === b.dataset.p); draw(); box.querySelector(`[data-p="${prod.id}"]`).focus(); }));
    box.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const i = lines.indexOf(line) + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1);
      line = lines[(i + lines.length) % lines.length]; prod = line.produtos[0]; draw();
      box.querySelector('[aria-selected="true"]').focus();
    });
  };
  draw();
}

// Passos do pedido com tela ilustrativa (montada em HTML, não é captura de tela).
const STEPS = [
  { t: 'Acesso da sua ótica', d: 'A OptiPrime cadastra o código da sua ótica e entrega um código de ativação. Você cria a sua senha no primeiro acesso.',
    s: () => `<div class="mock-h">Primeiro acesso</div><div class="mock-field">Código do cliente · <span class="mono">OTICA01</span></div><div class="mock-field">Código de ativação · <span class="mono">K7QF-2MZD-8PXA</span></div><div class="mock-field">Nova senha · ••••••••••</div><div class="mock-row"><span>Senha criada</span><span class="badge badge-ok">pronto</span></div>` },
  { t: 'Escolha no catálogo', d: 'Linhas em abas e busca por nome, código ou grau, com a grade de cada produto.',
    s: () => `<div class="mock-h">Catálogo 2026</div><div class="mock-field">Buscar · Foto AR 1.56</div>${vitrine.linhas.slice(0, 4).map((l) => `<div class="mock-row"><span>${esc(l.nome)}</span><span class="muted small">${l.produtos.length} itens</span></div>`).join('')}` },
  { t: 'Grau, lado e unidade', d: 'Peça ou par nas lentes de visão simples; nos multifocais, OD e OE com a mesma base e adição em um só passo.',
    s: () => `<div class="mock-h">Multifocal · os dois lados</div><div class="mock-row"><span>BASE 4.00 · ADD +2.00</span><span class="muted small">comum</span></div><div class="mock-row"><span><span class="od">OD</span> · 1 peça = 1 lente</span><span class="muted small">direito</span></div><div class="mock-row"><span><span class="oe">OE</span> · 1 peça = 1 lente</span><span class="muted small">esquerdo</span></div><div class="mock-row"><span>Total</span><strong>2 lentes</strong></div>` },
  { t: 'Revise e envie', d: 'Antes do envio, você confere produto, grau, lado, unidade e quantidade de cada item.',
    s: () => `<div class="mock-h">Confira antes de enviar</div><div class="mock-row"><span>Produto, grau e lado</span><span class="badge badge-ok">conferido</span></div><div class="mock-row"><span>Peça ou par</span><span class="badge badge-ok">conferido</span></div><div class="mock-row"><span>Observações</span><span class="muted small">opcional</span></div><div class="mock-row"><span>Pedido S-000128</span><span class="badge badge-info">enviado</span></div>` },
  { t: 'Acompanhe até a conclusão', d: 'A OptiPrime analisa, confirma a disponibilidade, separa e conclui. Cada etapa aparece com data em "Meus pedidos".',
    s: () => `<div class="mock-h">Pedido S-000128</div><div class="mock-flow"><div class="done">Recebido</div><div class="done">Em análise</div><div class="now">Confirmado</div><div>Separado</div><div>Concluído</div></div>` },
];

function setupSteps(box) {
  let cur = 0, timer = null, paused = false;
  const DUR = 6000;
  box.innerHTML = `<ol class="step-list" role="tablist" aria-label="Etapas do pedido">${STEPS.map((s, i) => `<li><button class="step-btn" role="tab" id="st-${i}" aria-controls="st-screen" aria-selected="${i === 0}">
      <span class="k">0${i + 1}</span><span><strong>${esc(s.t)}</strong><p>${esc(s.d)}</p></span><span class="bar" style="--dur:${DUR}ms"></span></button></li>`).join('')}</ol>
    <div><div class="device" aria-live="off" id="st-device"><div class="screen" id="st-screen" role="tabpanel"></div></div>
      <div class="device-cap"><span>Tela ilustrativa da área do cliente.</span>${REDUCED ? '' : ' <button class="link-btn" id="st-pause" aria-pressed="false">Pausar</button>'}</div></div>`;
  const btns = [...box.querySelectorAll('.step-btn')];
  const screen = box.querySelector('#st-screen');
  const show = (i, auto) => {
    cur = i;
    btns.forEach((b, j) => {
      b.setAttribute('aria-selected', String(j === i));
      b.tabIndex = j === i ? 0 : -1;
      const bar = b.querySelector('.bar');
      bar.classList.remove('run');
      if (j === i && auto && !REDUCED) { void bar.offsetWidth; bar.classList.add('run'); }
    });
    screen.setAttribute('aria-labelledby', `st-${i}`);
    screen.innerHTML = STEPS[i].s();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (REDUCED || paused) return;
    timer = setTimeout(() => { show((cur + 1) % STEPS.length, true); schedule(); }, DUR);
  };
  const device = box.querySelector('#st-device');
  const pauseBtn = box.querySelector('#st-pause');
  const setPaused = (v) => {
    paused = v;
    clearTimeout(timer);
    if (pauseBtn) { pauseBtn.textContent = v ? 'Retomar' : 'Pausar'; pauseBtn.setAttribute('aria-pressed', String(v)); }
    if (!v) { show(cur, true); schedule(); }
    else btns[cur].querySelector('.bar').classList.remove('run');
  };
  pauseBtn?.addEventListener('click', () => setPaused(!paused));
  // Troca manual: o leitor de tela anuncia; o avanço automático fica silencioso.
  const manual = (i) => { device.setAttribute('aria-live', 'polite'); setPaused(true); show(i, false); };
  btns.forEach((b, i) => b.addEventListener('click', () => manual(i)));
  box.addEventListener('keydown', (e) => {
    if (!e.target.closest('.step-btn')) return;
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    manual((cur + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + STEPS.length) % STEPS.length);
    btns[cur].focus();
  });
  // Só começa a avançar sozinho quando a seção aparece na tela.
  const io = new IntersectionObserver(([en]) => { if (en.isIntersecting && !paused) { show(cur, true); schedule(); } else clearTimeout(timer); }, { threshold: 0.35 });
  io.observe(box);
  cleanup.push(() => { io.disconnect(); clearTimeout(timer); });
  show(0, false);
}

function setupCalc(box) {
  let unit = 'par', qty = 2;
  const draw = () => {
    const lenses = unit === 'par' ? qty * 2 : qty;
    box.innerHTML = `<div><p class="eyebrow" style="margin-bottom:0.5rem">Peça ou par?</p><div class="seg-ctrl" role="group" aria-label="Unidade">
        <button aria-pressed="${unit === 'peca'}" data-u="peca">Peça</button><button aria-pressed="${unit === 'par'}" data-u="par">Par</button></div></div>
      <div><p class="eyebrow" style="margin-bottom:0.5rem">Quantidade</p><div class="stepper"><button data-d="-1" aria-label="Diminuir">−</button><output aria-live="polite">${qty}</output><button data-d="1" aria-label="Aumentar">+</button></div></div>
      <div class="res">${lenses} lente${lenses > 1 ? 's' : ''}<small>${qty} ${unit === 'par' ? (qty > 1 ? 'pares' : 'par') : (qty > 1 ? 'peças' : 'peça')} · 1 peça = 1 lente · 1 par = 2 lentes</small></div>`;
    box.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => { unit = b.dataset.u; draw(); box.querySelector(`[data-u="${unit}"]`).focus(); }));
    box.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { qty = Math.max(1, Math.min(99, qty + Number(b.dataset.d))); draw(); box.querySelector(`[data-d="${b.dataset.d}"]`).focus(); }));
  };
  draw();
}

// ---------------------------------------------------------------- entrar / primeiro acesso
function viewAuth(main) {
  const first = location.hash.includes('primeiro');
  main.innerHTML = `<div class="auth">
    <div class="auth-media">${pic('hero-lente', 'Lente oftálmica com luz de recorte', '', true)}<div class="cap"><p class="eyebrow" style="color:#a1a1a6">Área do cliente</p><h2>Pedidos de lentes com precisão de balcão.</h2></div></div>
    <div class="auth-form"><div class="box">
      <div class="auth-switch" role="tablist" aria-label="Acesso"><button role="tab" id="tab-login" aria-controls="af" data-m="login" aria-selected="${!first}">Entrar</button><button role="tab" id="tab-first" aria-controls="af" data-m="first" aria-selected="${first}">Primeiro acesso</button></div>
      <div id="af" role="tabpanel"></div>
      <p class="small muted" style="margin-top:1.4rem">Ainda não é cliente? <a href="https://wa.me/5598986042323" target="_blank" rel="noopener">Fale com a OptiPrime</a>.</p>
    </div></div></div>`;
  const box = main.querySelector('#af');
  const drawLogin = () => {
    box.innerHTML = `<h1>Entrar</h1><form id="lf" novalidate>
      <div class="field"><label for="lc">Código do cliente</label><input id="lc" class="mono" autocomplete="username" autocapitalize="characters" required></div>
      <div class="field"><label for="ls">Senha</label><input id="ls" type="password" autocomplete="current-password" required></div>
      <div class="error-text" id="le" role="alert"></div>
      <button class="pill pill-red" style="width:100%;justify-content:center;margin-top:0.6rem">Entrar</button></form>`;
    box.querySelector('#lc').focus();
    box.querySelector('#lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('POST', '/api/login', { codigo: box.querySelector('#lc').value.trim(), senha: box.querySelector('#ls').value });
        const next = sessionStorage.getItem('op-depois');
        sessionStorage.removeItem('op-depois');
        me = await api('GET', '/api/me');
        loadCart();
        location.hash = next ? `#/${next}` : '#/catalogo';
        renderShell();
      } catch (ex) { box.querySelector('#le').textContent = ex.message; }
    });
  };
  const drawFirst = () => {
    box.innerHTML = `<h1>Primeiro acesso</h1><p class="small muted" style="margin:-0.8rem 0 1.2rem">Use o código de ativação entregue pela OptiPrime.</p><form id="ff" novalidate>
      <div class="field"><label for="ac">Código do cliente</label><input id="ac" class="mono" autocapitalize="characters" required></div>
      <div class="field"><label for="aa">Código de ativação</label><input id="aa" class="mono" placeholder="XXXX-XXXX-XXXX" autocomplete="one-time-code" required></div>
      <div class="field"><label for="an">Nova senha</label><input id="an" type="password" autocomplete="new-password" required><div class="hint">Mínimo de 8 caracteres, com letras e números.</div></div>
      <div class="field"><label for="an2">Repita a senha</label><input id="an2" type="password" autocomplete="new-password" required></div>
      <div class="error-text" id="fe" role="alert"></div>
      <button class="pill pill-red" style="width:100%;justify-content:center;margin-top:0.6rem">Criar senha</button></form>`;
    box.querySelector('#ac').focus();
    box.querySelector('#ff').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = box.querySelector('#fe');
      if (box.querySelector('#an').value !== box.querySelector('#an2').value) { err.textContent = 'As senhas não conferem.'; return; }
      try {
        await api('POST', '/api/ativar', { codigo: box.querySelector('#ac').value.trim(), ativacao: box.querySelector('#aa').value, nova: box.querySelector('#an').value });
        toast('Senha criada. Entre com seu código e a nova senha.');
        setMode('login');
      } catch (ex) { err.textContent = ex.message; }
    });
  };
  const setMode = (m) => {
    main.querySelectorAll('[data-m]').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.m === m)); b.tabIndex = b.dataset.m === m ? 0 : -1; });
    box.setAttribute('aria-labelledby', m === 'login' ? 'tab-login' : 'tab-first');
    if (m === 'login') drawLogin(); else drawFirst();
  };
  main.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.m)));
  main.querySelector('.auth-switch').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const next = main.querySelector('[data-m][aria-selected="false"]');
    setMode(next.dataset.m);
    next.focus();
  });
  setMode(first ? 'first' : 'login');
}

// ---------------------------------------------------------------- área do cliente
function priceRange(p) {
  if (!me.mostrar_precos) return '<span class="small muted">Preço sob consulta</span>';
  const prices = p.tiers.map((t) => t.price_cents).filter((x) => x !== null);
  if (!prices.length) return '<span class="small muted">Preço sob consulta</span>';
  const min = Math.min(...prices), max = Math.max(...prices);
  const unit = p.unit_kind === 'unidade' ? 'un.' : 'peça';
  return min === max ? `${brl(min)} <span class="small muted">/ ${unit}</span>` : `<span class="small muted">a partir de</span> ${brl(min)} <span class="small muted">/ ${unit}</span>`;
}

async function viewCatalog(main) {
  let cat = sessionStorage.getItem('op-cat') || '';
  let q = '';
  catalog = await api('GET', '/api/catalogo');
  main.innerHTML = `<div class="wrap"><div class="page-top"><div><p class="eyebrow">Tabela 2026 · ${esc(me.customer.company_name)}</p><h1>Catálogo</h1>
      <p>Escolha a linha, abra o produto e monte o item com o grau e o lado.</p></div>
      <div class="search"><label for="cq" class="sr-only">Buscar</label>${ICON_SEARCH}<input id="cq" placeholder="Buscar por nome, código ou grau (ex.: -2.00, 1.67, Foto AR)"></div></div>
    <div class="pill-tabs" role="tablist" id="ctabs"></div><div id="cgrid"></div></div>`;
  const tabs = main.querySelector('#ctabs');
  tabs.innerHTML = `<button role="tab" data-c="" aria-selected="${!cat}">Todos</button>${catalog.categorias.map((c) => `<button role="tab" data-c="${esc(c.slug)}" aria-selected="${cat === c.slug}">${esc(c.name)}</button>`).join('')}`;
  const draw = async () => {
    const list = q ? (await api('GET', `/api/catalogo?q=${encodeURIComponent(q)}`)).produtos : catalog.produtos;
    const shown = list.filter((p) => !cat || p.category_slug === cat);
    const grid = main.querySelector('#cgrid');
    if (!grid || !main.isConnected) return;
    grid.innerHTML = shown.length ? `<div class="catalog">${shown.map((p) => `<a class="p-card" href="#/produto/${p.id}">
      ${packagingHtml(p, p.packaging_image)}
      <span class="eyebrow">${esc(p.category_name)}</span><span class="name">${esc(p.name)}</span>
      <span class="small muted">${p.code ? `Cód. <span class="mono">${esc(p.code)}</span> · ` : ''}${esc(p.tiers.map((t) => tierSummary(p, t)).filter(Boolean).slice(0, 2).join(' • ') || 'Produto óptico')}</span>
      <span class="price">${priceRange(p)}</span></a>`).join('')}</div>` : '<div class="empty"><h3>Nenhum produto encontrado</h3></div>';
  };
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    cat = b.dataset.c;
    try { sessionStorage.setItem('op-cat', cat); } catch { /* ignora */ }
    tabs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    draw().catch(toastError);
  });
  main.querySelector('#cq').addEventListener('input', debounce((e) => { q = e.target.value.trim(); draw().catch(toastError); }, 250));
  await draw();
}

async function viewProduct(main, id) {
  if (!catalog) catalog = await api('GET', '/api/catalogo');
  const p = catalog.produtos.find((x) => x.id === id);
  if (!p) { main.innerHTML = '<div class="wrap empty"><h3>Produto indisponível</h3><a href="#/catalogo">Voltar ao catálogo</a></div>'; return; }
  main.innerHTML = `<div class="wrap"><p class="eyebrow" style="margin-bottom:1rem"><a href="#/catalogo">Catálogo</a> › ${esc(p.category_name)}</p>
    <div class="detail"><div>${packagingHtml(p, p.packaging_image)}${p.packaging_image ? '' : '<p class="small muted" style="margin-top:0.6rem">Ilustração provisória da embalagem.</p>'}</div>
      <div><h1 style="font-size:clamp(1.8rem,3.4vw,2.6rem);letter-spacing:-0.03em;font-weight:600">${esc(p.name)}</h1>
        <p class="muted" style="margin:0.4rem 0 1.2rem">${p.code ? `Código <span class="mono">${esc(p.code)}</span> · ` : ''}${p.lens_index ? `Índice ${esc(p.lens_index)}` : ''}</p>
        <div class="card" style="margin-bottom:1rem"><p class="eyebrow" style="margin-bottom:0.5rem">Grade disponível</p>
          <table><tbody>${p.tiers.map((t) => `<tr><td>${esc(tierSummary(p, t) || 'Produto único')} ${t.is_extended ? '<span class="badge badge-warn">grau estendido</span>' : ''}</td>
            <td class="num">${me.mostrar_precos && t.price_cents !== null ? `${brl(t.price_cents)} / ${p.unit_kind === 'unidade' ? 'un.' : 'peça'}` : '<span class="muted">sob consulta</span>'}</td></tr>`).join('')}</tbody></table>
          ${p.unit_kind !== 'unidade' ? '<p class="small muted" style="margin-top:0.6rem">1 peça = 1 lente · 1 par = 2 lentes. Grau estendido tem preço próprio, indicado acima.</p>' : ''}</div>
        <div class="card"><h2 style="font-size:1.3rem;letter-spacing:-0.02em;margin-bottom:0.8rem">Montar item</h2><div id="gp"></div>
          <div class="field" style="margin-top:0.6rem"><label for="it-note">Observação do item (opcional)</label><input id="it-note" maxlength="200"></div>
          <button class="pill pill-red" id="add" disabled>Adicionar ao pedido</button></div></div></div></div>`;
  let pending = null;
  const picker = new GradePicker(main.querySelector('#gp'), p, { step: me.grade_passo, showPrices: me.mostrar_precos, onChange: (l) => { pending = l; main.querySelector('#add').disabled = !l; } });
  main.querySelector('#add').addEventListener('click', () => {
    if (!pending) return;
    const note = main.querySelector('#it-note').value.trim();
    for (const l of pending) {
      cart.push({
        product_id: p.id, product_name: p.name, product_code: p.code, unit: l.unit, quantity: l.quantity,
        esf: l.esf, cil: l.cil, add: l.add, base: l.base, side: l.side || null, pair_group: l.pair_group,
        variant_desc: describeVariant(p, l), is_extended: l.tier.is_extended, price_cents: l.table_price_cents, note,
      });
    }
    saveCart();
    toast(pending.length > 1 ? 'OD e OE adicionados ao pedido.' : 'Item adicionado ao pedido.');
    picker.reset();
    main.querySelector('#it-note').value = '';
  });
}

function viewCart(main) {
  const total = cart.reduce((s, it) => s + (it.price_cents ?? 0) * it.quantity, 0);
  const lenses = cart.reduce((s, it) => s + (it.unit === 'unidade' ? 0 : it.quantity * UNITS[it.unit].lenses), 0);
  const missingPrice = cart.some((it) => it.price_cents === null);
  main.innerHTML = `<div class="wrap"><div class="page-top"><div><p class="eyebrow">Pedido atual</p><h1>Revise seu pedido</h1></div></div>
    ${!me.pedidos_ativos ? '<div class="alert alert-warn" style="margin-bottom:1rem">O recebimento de pedidos pelo site está suspenso no momento. Fale com a OptiPrime.</div>' : ''}
    ${cart.length ? `<div class="card">${cart.map((it, i) => `<div class="cart-line"><div>
        <strong>${it.side ? `<span class="badge ${it.side === 'OD' ? 'badge-info' : 'badge-warn'}">${it.side}</span> ` : ''}${esc(it.product_name)}</strong>
        <div class="small muted">${it.product_code ? `<span class="mono">${esc(it.product_code)}</span> · ` : ''}${esc(it.variant_desc || '')} ${it.is_extended ? '· <span class="warn-text">grau estendido</span>' : ''}</div>
        <div class="small">${it.quantity} ${it.unit === 'par' ? (it.quantity > 1 ? 'pares' : 'par') : it.unit === 'peca' ? (it.quantity > 1 ? 'peças' : 'peça') : 'un.'}${it.unit !== 'unidade' ? ` = ${it.quantity * UNITS[it.unit].lenses} lente(s)` : ''}${me.mostrar_precos && it.price_cents !== null ? ` × ${brl(it.price_cents)}` : ''}${it.note ? ` · ${esc(it.note)}` : ''}</div></div>
        <div class="num"><strong>${me.mostrar_precos && it.price_cents !== null ? brl(it.price_cents * it.quantity) : '—'}</strong></div>
        <button class="btn btn-ghost btn-sm" data-rm="${i}" aria-label="Remover item">✕</button></div>`).join('')}
      <div class="field" style="margin-top:1rem"><label for="obs">Observações para a OptiPrime</label><textarea id="obs" maxlength="1000"></textarea></div>
      <div class="cart-foot"><div><div class="small muted">${cart.length} item(ns) · ${lenses} lente(s)</div>
        <div class="total">${me.mostrar_precos ? brl(total) : ''}</div><div class="small muted">Valores conforme a tabela vigente; o total final é confirmado pela OptiPrime.${missingPrice ? ' Há itens com preço sob consulta.' : ''}</div></div>
        <div class="row"><a class="pill pill-ghost" href="#/catalogo">Continuar escolhendo</a><button class="pill pill-red" id="send" ${me.pedidos_ativos ? '' : 'disabled'}>Enviar pedido</button></div></div></div>`
      : '<div class="card empty"><h3>Seu pedido está vazio</h3><p><a href="#/catalogo">Ir ao catálogo</a></p></div>'}</div>`;
  main.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
    const it = cart[Number(b.dataset.rm)];
    cart.splice(Number(b.dataset.rm), 1);
    if (it.pair_group) cart.forEach((x) => { if (x.pair_group === it.pair_group) x.pair_group = null; });
    saveCart();
    viewCart(main);
  }));
  main.querySelector('#send')?.addEventListener('click', async () => {
    const ok = await modal({
      title: 'Confira antes de enviar',
      body: `<div class="alert alert-warn" style="margin-bottom:0.8rem">Verifique produto, grau, lado (OD = direito, OE = esquerdo), peça ou par e quantidade de cada item.</div>
        <ul class="small">${cart.map((it) => `<li>${it.side ? `<strong>${it.side}</strong> · ` : ''}${it.quantity} ${UNITS[it.unit].label.toLowerCase()} — ${esc(it.product_name)} ${esc(it.variant_desc || '')}</li>`).join('')}</ul>
        <label class="check" style="margin-top:0.8rem"><input type="checkbox" id="ck"> Conferi os itens do pedido.</label>`,
      actions: [{ label: 'Voltar', value: false }, { label: 'Enviar pedido', kind: 'primary', onClick: (c, m) => (m.querySelector('#ck').checked ? true : (toast('Marque a confirmação.', 'warn'), false)) }],
    });
    if (!ok) return;
    try {
      const r = await api('POST', '/api/pedidos', {
        observacoes: main.querySelector('#obs').value,
        items: cart.map((it) => ({ product_id: it.product_id, unit: it.unit, quantity: it.quantity, esf: it.esf, cil: it.cil, add: it.add, base: it.base, side: it.side, pair_group: it.pair_group, note: it.note })),
      });
      cart = [];
      saveCart();
      toast(`Pedido ${r.number} enviado.`);
      location.hash = `#/pedidos/${r.id}`;
    } catch (e) { toastError(e); }
  });
}

async function viewOrders(main) {
  const list = await api('GET', '/api/pedidos');
  main.innerHTML = `<div class="wrap"><div class="page-top"><div><p class="eyebrow">Histórico</p><h1>Meus pedidos</h1><p>Pedidos feitos pelo site e no balcão da OptiPrime para o seu código.</p></div>
    <a class="pill pill-red" href="#/catalogo">Novo pedido</a></div>
    ${list.length ? `<div class="card flush"><div class="table-wrap"><table><thead><tr><th>Pedido</th><th>Data</th><th>Situação</th><th class="num">Lentes</th><th class="num">Total</th></tr></thead>
    <tbody>${list.map((o) => `<tr class="clickable" data-id="${o.id}" tabindex="0"><td class="mono nowrap">${esc(o.number)}</td><td>${fmtDateTime(o.created_at)}</td><td>${statusBadge(o.status, o.status_label)}</td><td class="num">${o.lenses_count}</td><td class="num">${brl(o.total_cents)}</td></tr>`).join('')}</tbody></table></div></div>`
      : '<div class="card empty"><h3>Nenhum pedido ainda</h3><p><a href="#/catalogo">Fazer o primeiro pedido</a></p></div>'}</div>`;
  main.querySelectorAll('tr[data-id]').forEach((tr) => {
    tr.addEventListener('click', () => { location.hash = `#/pedidos/${tr.dataset.id}`; });
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') location.hash = `#/pedidos/${tr.dataset.id}`; });
  });
}

const FLOW = ['recebido', 'em_analise', 'confirmado', 'separado', 'concluido'];
const LABEL = { recebido: 'Recebido', em_analise: 'Em análise', confirmado: 'Confirmado', separado: 'Separado', concluido: 'Concluído' };

async function viewOrder(main, id) {
  const o = await api('GET', `/api/pedidos/${id}`);
  const idx = FLOW.indexOf(o.status);
  main.innerHTML = `<div class="wrap"><p class="eyebrow" style="margin-bottom:0.6rem"><a href="#/pedidos">Meus pedidos</a></p>
    <div class="page-top"><div><h1>Pedido <span class="mono">${esc(o.number)}</span></h1><p>Feito em ${fmtDateTime(o.created_at)}</p>
      ${o.status === 'cancelado' ? `<div class="alert alert-red" style="margin-top:0.6rem">Pedido cancelado${o.cancel_reason ? `: ${esc(o.cancel_reason)}` : ''}.</div>`
        : `<div class="steps">${FLOW.map((s, i) => `<span class="s ${i < idx ? 'done' : i === idx ? 'now' : ''}">${LABEL[s]}</span>`).join('')}</div>`}</div>
      ${o.status === 'recebido' ? '<button class="pill pill-ghost" id="cancel">Cancelar pedido</button>' : ''}</div>
    <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Produto</th><th>Grau</th><th>Lado</th><th>Unidade</th><th class="num">Qtd</th><th class="num">Lentes</th><th class="num">Unitário</th><th class="num">Total</th></tr></thead>
      <tbody>${o.items.map((it) => `<tr><td>${esc(it.product_name)}${it.is_extended ? ' <span class="badge badge-warn">estendido</span>' : ''}</td><td>${esc(it.variant_desc || '—')}</td><td>${esc(it.side || '—')}</td>
        <td>${UNITS[it.unit].label}</td><td class="num">${it.quantity}</td><td class="num">${it.unit === 'unidade' ? '—' : it.stock_units}</td><td class="num">${brl(it.unit_price_cents)}</td><td class="num">${brl(it.line_total_cents)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="num">${o.lenses_count}</td><td></td><td class="num">${brl(o.total_cents)}</td></tr></tfoot></table></div></div>
    ${o.customer_notes ? `<p class="small" style="margin-top:0.8rem"><strong>Suas observações:</strong> ${esc(o.customer_notes)}</p>` : ''}
    <div class="card" style="margin-top:1rem"><h3 style="margin-bottom:0.5rem">Andamento</h3><ul class="small">${o.history.map((h) => `<li>${fmtDateTime(h.at)} — ${esc(h.status_label)}</li>`).join('')}</ul></div></div>`;
  main.querySelector('#cancel')?.addEventListener('click', async () => {
    const motivo = await promptDialog('Cancelar pedido', 'Motivo (opcional)', { required: false, danger: true, confirmLabel: 'Cancelar pedido' });
    if (motivo === null || motivo === undefined) return;
    try { await api('POST', `/api/pedidos/${id}/cancelar`, { motivo: motivo || 'Cancelado pelo cliente no site' }); toast('Pedido cancelado.'); viewOrder(main, id); } catch (e) { toastError(e); }
  });
}

bindThemeToggle(THEME_KEY);
window.addEventListener('op:unauthorized', () => {
  if (!me?.customer) return;
  me.customer = null;
  cart = [];
  catalog = null;
  toast('Sua sessão terminou. Entre novamente para continuar.', 'warn');
  sessionStorage.setItem('op-depois', location.hash.replace(/^#\/?/, ''));
  location.hash = '#/entrar';
  renderShell();
});
// "Pular para o conteúdo" sem acionar o roteador por hash.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a.skip-link');
  if (!a) return;
  e.preventDefault();
  document.getElementById('conteudo')?.focus();
});
boot();
