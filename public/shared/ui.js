// Utilitários de interface compartilhados.
export { brl } from './grade.js';

export function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || `Erro ${status}`);
    this.status = status;
    this.data = data || {};
  }
}

export async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'optiprime' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new ApiError(res.status, typeof data === 'object' ? data : { error: data });
    if (res.status === 401) window.dispatchEvent(new CustomEvent('op:unauthorized'));
    throw err;
  }
  return data;
}

let TZ = 'America/Fortaleza';
export function setTimeZone(tz) { TZ = tz || TZ; }
export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ });
}
export function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function addDaysStr(d, n) {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
}

// "12,50" | "12.50" | "1.234,56" -> centavos (inteiro). Retorna null se vazio/inválido.
export function parseMoney(s) {
  if (s === null || s === undefined) return null;
  let t = String(s).trim().replace(/[R$\s]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
export function moneyInput(cents) {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---------- Avisos ----------
function toastHost() {
  let h = document.querySelector('.toasts');
  if (!h) {
    h = document.createElement('div');
    h.className = 'toasts';
    h.setAttribute('role', 'status');
    h.setAttribute('aria-live', 'polite');
    document.body.appendChild(h);
  }
  return h;
}
export function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind === 'ok' ? '' : kind}`;
  el.textContent = msg;
  toastHost().appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3800);
}
export function toastError(e) {
  toast(e?.message || 'Algo deu errado.', 'error');
}

// ---------- Diálogos ----------
// actions: [{label, kind, value, onClick(close, modalEl) -> valor | Promise}]
export function modal({ title, body, actions = [], wide = false, onOpen }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    const id = 'm' + Math.random().toString(36).slice(2);
    back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${id}">
      <div class="modal-head"><h2 id="${id}">${esc(title)}</h2>
        <button class="btn btn-ghost btn-sm" data-x aria-label="Fechar">✕</button></div>
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.kind ? 'btn-' + a.kind : ''}" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>`;
    const prevFocus = document.activeElement;
    const close = (v) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(undefined);
      if (e.key === 'Tab') {
        const f = [...back.querySelectorAll('button, input, select, textarea, a[href]')].filter((x) => !x.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    back.addEventListener('click', async (e) => {
      if (e.target === back || e.target.closest('[data-x]')) { close(undefined); return; }
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const a = actions[Number(b.dataset.act)];
      if (a.onClick) {
        b.disabled = true;
        try {
          const v = await a.onClick(close, back);
          if (v !== false && v !== undefined) close(v);
        } catch (err) { toastError(err); } finally { b.disabled = false; }
      } else close(a.value);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    const first = back.querySelector('.modal-body input, .modal-body select, .modal-body textarea') || back.querySelector('.modal-foot .btn-primary') || back.querySelector('[data-x]');
    first?.focus();
    onOpen?.(back, close);
  });
}

export function confirmDialog(title, text, { confirmLabel = 'Confirmar', danger = false } = {}) {
  return modal({
    title, body: `<p>${text}</p>`,
    actions: [{ label: 'Voltar', value: false }, { label: confirmLabel, kind: danger ? 'danger' : 'primary', value: true }],
  });
}

export function promptDialog(title, label, { required = true, multiline = false, confirmLabel = 'Confirmar', danger = false, hint = '' } = {}) {
  return modal({
    title,
    body: `<div class="field"><label for="pd-in">${esc(label)}</label>${multiline ? '<textarea id="pd-in"></textarea>' : '<input id="pd-in">'}
      ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<div class="error-text" id="pd-err" hidden></div></div>`,
    actions: [
      { label: 'Voltar', value: null },
      {
        label: confirmLabel, kind: danger ? 'danger' : 'primary',
        onClick: (close, el) => {
          const v = el.querySelector('#pd-in').value.trim();
          if (required && !v) { const e = el.querySelector('#pd-err'); e.hidden = false; e.textContent = 'Campo obrigatório.'; return false; }
          return v;
        },
      },
    ],
  });
}

// Mostra um código de uso único (ativação/redefinição) apenas uma vez.
export function showOnceCode(title, intro, code, extra = '') {
  return modal({
    title,
    body: `<p>${intro}</p>
      <div class="card" style="margin:0.9rem 0;text-align:center"><div class="eyebrow">Código de uso único</div>
      <div class="mono" style="font-size:1.6rem;letter-spacing:0.12em;margin-top:0.3rem" id="once-code">${esc(code)}</div></div>
      <p class="small muted">Este código não será mostrado novamente e não fica guardado em texto aberto. Entregue-o pessoalmente ou por um canal privado.</p>${extra}`,
    actions: [
      { label: 'Copiar', onClick: async () => { try { await navigator.clipboard.writeText(code); toast('Código copiado.'); } catch { toast('Não foi possível copiar; anote o código.', 'warn'); } return false; } },
      { label: 'Concluído', kind: 'primary', value: true },
    ],
  });
}

// ---------- Tema ----------
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

export function getTheme(key) {
  try { return localStorage.getItem(key) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}
export function applyTheme(theme, key) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(key, theme); } catch { /* armazenamento indisponível */ }
  document.querySelectorAll('[data-theme-logo]').forEach((img) => { img.src = img.dataset[theme === 'light' ? 'light' : 'dark']; });
  document.querySelectorAll('.theme-toggle').forEach((b) => {
    b.innerHTML = `${theme === 'dark' ? SUN : MOON}<span>${theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>`;
    b.setAttribute('aria-label', theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro');
  });
}
export function themeToggleButton(extraClass = '') {
  return `<button type="button" class="btn btn-ghost btn-sm theme-toggle ${extraClass}"></button>`;
}
export function bindThemeToggle(key, onChange) {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.theme-toggle');
    if (!b) return;
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next, key);
    onChange?.(next);
  });
}
export function logoImg(cls = '', alt = 'OptiPrime — Lentes & Equipamentos Ópticos') {
  const theme = document.documentElement.dataset.theme || 'dark';
  return `<img class="${cls}" data-theme-logo data-dark="/shared/img/logo-escuro-t.png" data-light="/shared/img/logo-claro-t.png" src="/shared/img/logo-${theme === 'light' ? 'claro' : 'escuro'}-t.png" alt="${esc(alt)}">`;
}

export function statusBadge(status, label) {
  const map = {
    rascunho: '', recebido: 'badge-info', em_analise: 'badge-info', aguardando_caixa: 'badge-warn',
    confirmado: 'badge-info', separado: 'badge-info', concluido: 'badge-ok', cancelado: 'badge-red',
  };
  return `<span class="badge ${map[status] || ''}"><span class="dot"></span>${esc(label || status)}</span>`;
}
