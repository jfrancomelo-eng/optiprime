// Embalagem ilustrativa provisória de cada produto, gerada a partir dos dados cadastrados.
// Só usa informações do próprio cadastro (nome, código, índice, categoria): não acrescenta
// nenhuma característica técnica. Quando o administrador envia a foto da embalagem real,
// ela substitui esta ilustração.
import { esc } from './ui.js';

const CAT = {
  'vs-acabada': { line: 'VISÃO SIMPLES', sub: 'LENTE ACABADA', accent: '#e0242f' },
  'mf-acabada': { line: 'MULTIFOCAL', sub: 'LENTE ACABADA', accent: '#b0182a' },
  'bloco-vs': { line: 'VISÃO SIMPLES', sub: 'BLOCO', accent: '#9aa3ad' },
  'mf-bloco-156': { line: 'MULTIFOCAL', sub: 'BLOCO 1.56', accent: '#c9a45a' },
  'mf-bloco-167': { line: 'MULTIFOCAL', sub: 'BLOCO 1.67', accent: '#d8b86e' },
  bifocal: { line: 'BIFOCAL', sub: 'BLOCO', accent: '#c07a3a' },
  'produtos-opticos': { line: 'PRODUTO ÓPTICO', sub: 'ACESSÓRIO', accent: '#8c8a92' },
};

// Selos lidos do próprio nome do produto.
function tagsFromName(name) {
  const n = name.toUpperCase();
  const t = [];
  if (/OPTIBLUE|FILTRO AZUL|AZUL/.test(n)) t.push({ k: 'blue', label: 'FILTRO AZUL' });
  if (/FOTO/.test(n)) t.push({ k: 'foto', label: 'FOTOSSENSÍVEL' });
  if (/\bAR\b/.test(n) && !/SEM AR/.test(n)) t.push({ k: 'ar', label: 'ANTIRREFLEXO' });
  if (/SEM AR/.test(n)) t.push({ k: 'plain', label: 'SEM AR' });
  if (/POLY/.test(n)) t.push({ k: 'plain', label: 'POLICARBONATO' });
  if (/\bCR\b|CR39|INCOLOR/.test(n)) t.push({ k: 'plain', label: /INCOLOR/.test(n) ? 'INCOLOR' : 'CR-39' });
  return t;
}

function shortName(name) {
  return name.replace(/^VS Acabada /i, '').replace(/^Bloco V\.S /i, '').replace(/ \(acabada\)$/i, '').replace(/ Bloco( 1\.\d\d)?$/i, '');
}

function wrap(text, max) {
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

export function packagingSvg(p, { provisional = true } = {}) {
  const cat = CAT[p.category_slug] || CAT['produtos-opticos'];
  const tags = tagsFromName(p.name);
  const hasBlue = tags.some((t) => t.k === 'blue');
  const hasFoto = tags.some((t) => t.k === 'foto');
  const uid = 'g' + (p.id || 0) + Math.random().toString(36).slice(2, 6);
  const title = wrap(shortName(p.name), 16);
  const idx = p.lens_index && /^\d/.test(p.lens_index) ? p.lens_index : (p.lens_index || '');
  const code = p.code_status === 'confirmado' && p.code ? p.code : '';
  // Faixa de lente: cor indica o que o nome já declara (azul = filtro azul; gradiente = fotossensível).
  const lensFill = hasFoto ? `url(#${uid}f)` : hasBlue ? '#2b4f8f' : '#3a3a42';
  return `<svg class="pkg" viewBox="0 0 320 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc('Embalagem ilustrativa: ' + p.name)}">
  <defs>
    <linearGradient id="${uid}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1c21"/><stop offset="1" stop-color="#0c0c0e"/></linearGradient>
    <linearGradient id="${uid}f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#55555e"/><stop offset="1" stop-color="#131316"/></linearGradient>
    <radialGradient id="${uid}g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ff4a52" stop-opacity="0.9"/><stop offset="1" stop-color="#ff4a52" stop-opacity="0"/></radialGradient>
  </defs>
  <rect x="1" y="1" width="318" height="218" rx="14" fill="url(#${uid}b)" stroke="#2e2e35"/>
  <rect x="1" y="1" width="8" height="218" rx="4" fill="${cat.accent}"/>
  <path d="M 120 27 C 160 4, 268 6, 298 22 C 314 31, 312 66, 296 84" fill="none" stroke="#e0242f" stroke-width="2" stroke-linecap="round"/>
  <circle cx="120" cy="27" r="8" fill="url(#${uid}g)"/><circle cx="120" cy="27" r="3" fill="#ff4a52"/>
  <text x="26" y="40" fill="#f4f2ef" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="600" letter-spacing="0.5">OptiPrime</text>
  <text x="26" y="56" fill="#9a97a1" font-family="Segoe UI, Arial, sans-serif" font-size="7.5" letter-spacing="2.2">${esc(cat.line)} · ${esc(cat.sub)}</text>
  ${title.map((l, i) => `<text x="26" y="${96 + i * 22}" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="700">${esc(l)}</text>`).join('')}
  <circle cx="262" cy="132" r="34" fill="${lensFill}" stroke="#55555e" stroke-width="1.5"/>
  <path d="M 238 140 Q 262 158 286 140" fill="none" stroke="#e0242f" stroke-width="3" stroke-linecap="round"/>
  ${idx ? `<text x="262" y="128" text-anchor="middle" fill="#f4f2ef" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="700">${esc(idx)}</text>` : ''}
  <text x="26" y="${168}" fill="#c9c6cc" font-family="Segoe UI, Arial, sans-serif" font-size="8.5" letter-spacing="1.4">${esc(tags.map((t) => t.label).join(' · '))}</text>
  ${code ? `<text x="26" y="196" fill="#9a97a1" font-family="Cascadia Mono, Consolas, monospace" font-size="10">CÓD. ${esc(code)}</text>` : ''}
  ${provisional ? `<rect x="196" y="186" width="112" height="20" rx="10" fill="#e7a83a" fill-opacity="0.16"/><text x="252" y="199.5" text-anchor="middle" fill="#e7a83a" font-family="Segoe UI, Arial, sans-serif" font-size="8" font-weight="700" letter-spacing="0.8">ILUSTRAÇÃO PROVISÓRIA</text>` : ''}
</svg>`;
}

// HTML da apresentação: foto real, se houver; senão a ilustração provisória.
export function packagingHtml(p, imgUrl) {
  if (imgUrl) {
    return `<div class="pkg-frame"><img class="pkg" src="${esc(imgUrl)}" alt="${esc('Embalagem: ' + p.name)}" loading="lazy"></div>`;
  }
  return `<div class="pkg-frame">${packagingSvg(p)}</div>`;
}
