import fs from 'node:fs';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const bad = (msg, extra) => new HttpError(400, msg, extra);
export const forbidden = (msg = 'Você não tem permissão para esta ação.') => new HttpError(403, msg);
export const notFound = (msg = 'Não encontrado.') => new HttpError(404, msg);
export const conflict = (msg, extra) => new HttpError(409, msg, extra);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function parseCookies(req) {
  const out = {};
  const h = req.headers.cookie;
  if (!h) return out;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignora cookie malformado */ }
  }
  return out;
}

export function cookieHeader(name, value, { maxAge, secure } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`;
  if (maxAge !== undefined) c += `; Max-Age=${maxAge}`;
  if (secure) c += '; Secure';
  return c;
}

export class Router {
  constructor() {
    this.routes = [];
  }
  add(method, pattern, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, handler });
  }
  get(p, h) { this.add('GET', p, h); }
  post(p, h) { this.add('POST', p, h); }
  put(p, h) { this.add('PUT', p, h); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(pathname);
      if (m) {
        const params = {};
        try { r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); } catch { throw bad('Endereço inválido.'); }
        return { handler: r.handler, params };
      }
    }
    return null;
  }
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Conteúdo grande demais.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

export function sendText(res, status, text, contentType, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Cache-Control': 'no-store', ...headers });
  res.end(text);
}

// Serve arquivos estáticos de uma lista de raízes, sem permitir escapar do diretório.
export function serveStatic(res, roots, urlPath, fallback) {
  let rel;
  try { rel = decodeURIComponent(urlPath.split('?')[0]); } catch { return false; }
  if (rel.endsWith('/')) rel += 'index.html';
  for (const { prefix, dir } of roots) {
    if (!rel.startsWith(prefix)) continue;
    const sub = rel.slice(prefix.length);
    const full = path.resolve(dir, '.' + path.posix.normalize('/' + sub));
    if (!full.startsWith(path.resolve(dir))) continue;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' });
      fs.createReadStream(full).pipe(res);
      return true;
    }
  }
  if (fallback && fs.existsSync(fallback)) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    fs.createReadStream(fallback).pipe(res);
    return true;
  }
  return false;
}

// Atrás de um proxy/túnel confiável (OPTIPRIME_PROXY=1), o IP real do visitante vem do
// cabeçalho X-Forwarded-For; sem isso, todos pareceriam vir do próprio computador.
const TRUST_PROXY = () => process.env.OPTIPRIME_PROXY === '1';
export function clientIp(req) {
  if (TRUST_PROXY()) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return req.socket.remoteAddress || '';
}
function requestHosts(req) {
  const hosts = [req.headers.host];
  if (TRUST_PROXY() && req.headers['x-forwarded-host']) hosts.push(String(req.headers['x-forwarded-host']).split(',')[0].trim());
  return hosts;
}

// Cria o handler HTTP de uma aplicação. `authenticate` preenche ctx.actor.
export function createHandler({ router, authenticate, staticRoots, spaFallback, name }) {
  return async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url, 'http://local');
    const pathname = url.pathname;
    try {
      if (pathname.startsWith('/api/')) {
        // Proteção contra CSRF: requisições que alteram dados precisam vir do mesmo site
        // e trazer o cabeçalho X-Requested-With (que formulários de outros sites não conseguem enviar).
        if (req.method !== 'GET') {
          if (req.headers['x-requested-with'] !== 'optiprime') throw forbidden('Requisição inválida.');
          const origin = req.headers.origin;
          if (origin && !requestHosts(req).includes(new URL(origin).host)) throw forbidden('Origem inválida.');
        }
        const m = router.match(req.method, pathname);
        if (!m) throw notFound('Rota não encontrada.');
        let body = {};
        if (req.method === 'POST' || req.method === 'PUT') {
          const raw = await readBody(req);
          if (raw) {
            try { body = JSON.parse(raw); } catch { throw bad('JSON inválido.'); }
          }
        }
        const ctx = {
          req, res, params: m.params, query: Object.fromEntries(url.searchParams), body,
          ip: clientIp(req), cookies: parseCookies(req), headers: {},
        };
        await authenticate(ctx);
        const result = await m.handler(ctx);
        if (result && result.__raw) {
          sendText(res, 200, result.body, result.contentType, { ...ctx.headers, ...(result.headers || {}) });
        } else {
          sendJson(res, 200, result ?? { ok: true }, ctx.headers);
        }
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        if (!serveStatic(res, staticRoots, pathname, spaFallback)) {
          sendText(res, 404, 'Não encontrado', 'text/plain; charset=utf-8');
        }
      } else {
        throw notFound();
      }
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(`[${name}] erro interno em ${req.method} ${pathname}:`, e.message);
      const msg = status === 500 ? 'Erro interno. Tente novamente; se persistir, avise o administrador.' : e.message;
      if (!res.headersSent) sendJson(res, status, { error: msg, ...(e.extra || {}) });
    } finally {
      // Log mínimo: nunca registra corpo da requisição, cookies, senhas ou tokens.
      if (process.env.OPTIPRIME_LOG !== '0' && pathname.startsWith('/api/')) {
        console.log(`[${name}] ${req.method} ${pathname} ${res.statusCode} ${Date.now() - started}ms`);
      }
    }
  };
}
