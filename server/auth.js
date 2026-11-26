import crypto from 'node:crypto';
import { nowIso } from './db.js';
import { getSettings } from './settings.js';
import { effectivePerms, ADMIN_ROLES } from './permissions.js';

// scrypt com sal aleatório. Formato: scrypt$N$r$p$sal$hash (base64).
const N = 32768, R = 8, P = 1, KEYLEN = 64;
const MAXMEM = 128 * N * R * 2;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof password !== 'string') {
    // Gasta tempo equivalente para não revelar se o usuário existe.
    crypto.scryptSync('x', 'y', KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
    return false;
  }
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 128 * Number(n) * Number(r) * 2,
  });
  return crypto.timingSafeEqual(expected, got);
}

export function passwordPolicy(password, role) {
  const min = role && ADMIN_ROLES.has(role) ? 12 : 8;
  if (typeof password !== 'string' || password.length < min) {
    return `A senha precisa ter pelo menos ${min} caracteres.`;
  }
  if (password.length > 200) return 'Senha longa demais.';
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) {
    return 'Use letras e números na senha.';
  }
  return null;
}

export function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

// Código de uso único legível (para ativação/redefinição), ex.: K7QF-2MZD-8PXA
export function readableCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) {
    s += alphabet[bytes[i] % alphabet.length];
    if (i % 4 === 3 && i < 11) s += '-';
  }
  return s;
}

export function createSession(db, kind, subjectId, ip) {
  const st = getSettings(db);
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + st.sessao_horas * 3600e3);
  db.prepare(`INSERT INTO sessions(token_hash, kind, subject_id, created_at, last_seen, expires_at, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(sha256(token), kind, subjectId, now.toISOString(), now.toISOString(), expires.toISOString(), ip || null);
  return { token, expires };
}

export function readSession(db, kind, token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND kind = ?').get(sha256(token), kind);
  if (!row || row.revoked_at) return null;
  const now = Date.now();
  if (Date.parse(row.expires_at) < now) return null;
  const st = getSettings(db);
  if (now - Date.parse(row.last_seen) > st.sessao_inatividade_min * 60e3) return null;
  db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(new Date(now).toISOString(), row.token_hash);
  return row;
}

export function revokeSession(db, token) {
  if (!token) return;
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(nowIso(), sha256(token));
}

export function revokeAllFor(db, kind, subjectId) {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE kind = ? AND subject_id = ? AND revoked_at IS NULL').run(nowIso(), kind, subjectId);
}

export function loadStaff(db, userId) {
  const u = db.prepare('SELECT id, username, name, role, active, must_change_password, theme FROM users WHERE id = ?').get(userId);
  if (!u || !u.active) return null;
  u.perms = effectivePerms(db, u);
  return u;
}

export function audit(db, actor, action, entity, entityId, details, ip) {
  db.prepare(`INSERT INTO audit_log(at, actor_type, actor_id, actor_name, action, entity, entity_id, details, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    nowIso(), actor?.type || 'sistema', actor?.id ?? null, actor?.name ?? null, action,
    entity ?? null, entityId ?? null, details ? JSON.stringify(details) : null, ip ?? null,
  );
}

// Tentativas de login: bloqueio temporário por conta, além de limite por IP em memória.
const ipHits = new Map();
export function ipRateLimited(ip) {
  const now = Date.now();
  const arr = (ipHits.get(ip) || []).filter((t) => now - t < 10 * 60e3);
  arr.push(now);
  ipHits.set(ip, arr);
  return arr.length > 30;
}

export function createResetToken(db, subjectType, subjectId, createdBy, hours = 24) {
  const code = readableCode();
  db.prepare(`UPDATE reset_tokens SET used_at = ? WHERE subject_type = ? AND subject_id = ? AND used_at IS NULL`)
    .run(nowIso(), subjectType, subjectId);
  db.prepare(`INSERT INTO reset_tokens(subject_type, subject_id, token_hash, expires_at, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?)`).run(subjectType, subjectId, sha256(code.replace(/-/g, '')),
    new Date(Date.now() + hours * 3600e3).toISOString(), nowIso(), createdBy ?? null);
  return code;
}

export function consumeResetToken(db, subjectType, subjectId, code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const row = db.prepare(`SELECT * FROM reset_tokens WHERE token_hash = ? AND subject_type = ? AND subject_id = ?`)
    .get(sha256(clean), subjectType, subjectId);
  if (!row || row.used_at || Date.parse(row.expires_at) < Date.now()) return false;
  db.prepare('UPDATE reset_tokens SET used_at = ? WHERE id = ?').run(nowIso(), row.id);
  return true;
}
