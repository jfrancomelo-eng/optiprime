import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');

// O banco de demonstração é um arquivo separado: nunca se mistura com a operação real.
export function dbPath(opts = {}) {
  if (process.env.OPTIPRIME_DB) return path.resolve(process.env.OPTIPRIME_DB);
  return path.join(DATA_DIR, opts.demo ? 'optiprime-demo.sqlite' : 'optiprime.sqlite');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('vendedor','caixa','estoque','gerente','ceo')),
  password_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  theme TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id),
  perm TEXT NOT NULL,
  granted INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER,
  PRIMARY KEY (user_id, perm)
);

CREATE TABLE IF NOT EXISTS reset_tokens (
  id INTEGER PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user','customer')),
  subject_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('staff','customer')),
  subject_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id INTEGER,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  details TEXT,
  ip TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  cnpj TEXT,
  company_name TEXT NOT NULL,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  credit_allowed INTEGER NOT NULL DEFAULT 0,
  portal_enabled INTEGER NOT NULL DEFAULT 0,
  portal_password_hash TEXT,
  portal_failed_attempts INTEGER NOT NULL DEFAULT 0,
  portal_locked_until TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE COLLATE NOCASE,
  code_status TEXT NOT NULL DEFAULT 'confirmado' CHECK (code_status IN ('confirmado','a_confirmar','sem_codigo')),
  code_note TEXT,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  lens_index TEXT,
  specification TEXT,
  source_ref TEXT,
  unit_kind TEXT NOT NULL DEFAULT 'lente' CHECK (unit_kind IN ('lente','unidade')),
  dims TEXT NOT NULL DEFAULT '[]',
  packaging_image TEXT,
  packaging_note TEXT,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','inativo','rascunho')),
  stock_policy TEXT CHECK (stock_policy IN ('bloquear','avisar','permitir')),
  default_min INTEGER,
  default_recommended INTEGER,
  cost_cents INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS price_tiers (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  label TEXT,
  is_extended INTEGER NOT NULL DEFAULT 0,
  esf_min REAL, esf_max REAL,
  cil_min REAL, cil_max REAL,
  add_min REAL, add_max REAL,
  base_values TEXT,
  price_cents INTEGER,
  price_pair_cents INTEGER,
  source_text TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS stock_items (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  variant_key TEXT NOT NULL,
  esf REAL, cil REAL, "add" REAL, base REAL, side TEXT,
  qty INTEGER NOT NULL DEFAULT 0,
  min_qty INTEGER,
  recommended_qty INTEGER,
  updated_at TEXT,
  UNIQUE (product_id, variant_key)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
  product_id INTEGER NOT NULL,
  variant_key TEXT NOT NULL,
  delta INTEGER NOT NULL,
  qty_after INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('inicial','entrada','reposicao','ajuste','venda','estorno_venda','devolucao','perda')),
  reason TEXT,
  ref_type TEXT,
  ref_id INTEGER,
  document TEXT,
  user_id INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  origin TEXT NOT NULL CHECK (origin IN ('balcao','site')),
  customer_id INTEGER REFERENCES customers(id),
  seller_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('rascunho','recebido','em_analise','aguardando_caixa','confirmado','separado','concluido','cancelado')),
  stock_committed INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  lenses_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  customer_notes TEXT,
  stock_warning TEXT,
  created_at TEXT NOT NULL,
  created_by_type TEXT NOT NULL,
  created_by INTEGER,
  submitted_at TEXT,
  submitted_by INTEGER,
  concluded_at TEXT,
  concluded_by INTEGER,
  canceled_at TEXT,
  canceled_by INTEGER,
  cancel_reason TEXT,
  updated_at TEXT,
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  line_no INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_code TEXT,
  product_name TEXT NOT NULL,
  tier_id INTEGER,
  tier_label TEXT,
  is_extended INTEGER NOT NULL DEFAULT 0,
  variant_key TEXT NOT NULL,
  variant_desc TEXT,
  esf REAL, cil REAL, "add" REAL, base REAL, side TEXT,
  unit TEXT NOT NULL CHECK (unit IN ('peca','par','unidade')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  stock_units INTEGER NOT NULL,
  table_price_cents INTEGER,
  unit_price_cents INTEGER NOT NULL,
  price_overridden INTEGER NOT NULL DEFAULT 0,
  line_total_cents INTEGER NOT NULL,
  pair_group TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  at TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id INTEGER,
  actor_name TEXT,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  details TEXT
);

-- Pagamentos são somente-inclusão. Estornos são linhas negativas que apontam para a original.
-- kind 'pedido' = pagamento de um pedido; kind 'conta' = pagamento posterior da conta do cliente.
-- method 'conta' (só em kind 'pedido') = valor anotado na conta: NÃO é dinheiro recebido.
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('pedido','conta')),
  order_id INTEGER REFERENCES orders(id),
  customer_id INTEGER REFERENCES customers(id),
  method TEXT NOT NULL CHECK (method IN ('debito','credito','dinheiro','pix','conta')),
  amount_cents INTEGER NOT NULL,
  tendered_cents INTEGER,
  received_at TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  note TEXT,
  reverses_payment_id INTEGER REFERENCES payments(id),
  reversed_by_payment_id INTEGER
);

CREATE TABLE IF NOT EXISTS cash_closures (
  id INTEGER PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_by INTEGER NOT NULL,
  authorized_by INTEGER NOT NULL,
  expected TEXT NOT NULL,
  counted TEXT NOT NULL,
  differences TEXT NOT NULL,
  summary TEXT NOT NULL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS closure_notes (
  id INTEGER PRIMARY KEY,
  closure_id INTEGER NOT NULL REFERENCES cash_closures(id),
  at TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  note TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_pay_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_pay_received ON payments(received_at);
CREATE INDEX IF NOT EXISTS idx_pay_customer ON payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_mov_item ON stock_movements(stock_item_id);
CREATE INDEX IF NOT EXISTS idx_mov_at ON stock_movements(at);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_tiers_product ON price_tiers(product_id);

-- Histórico protegido: fechamentos, pagamentos, movimentações e auditoria não podem ser
-- alterados nem apagados. Correções são feitas com novos lançamentos.
CREATE TRIGGER IF NOT EXISTS closures_no_update BEFORE UPDATE ON cash_closures
BEGIN SELECT RAISE(ABORT, 'Fechamento concluído não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS closures_no_delete BEFORE DELETE ON cash_closures
BEGIN SELECT RAISE(ABORT, 'Fechamento concluído não pode ser apagado'); END;
CREATE TRIGGER IF NOT EXISTS closure_notes_no_update BEFORE UPDATE ON closure_notes
BEGIN SELECT RAISE(ABORT, 'Observação de fechamento não pode ser alterada'); END;
CREATE TRIGGER IF NOT EXISTS closure_notes_no_delete BEFORE DELETE ON closure_notes
BEGIN SELECT RAISE(ABORT, 'Observação de fechamento não pode ser apagada'); END;
CREATE TRIGGER IF NOT EXISTS payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'Pagamentos não podem ser apagados; use estorno'); END;
CREATE TRIGGER IF NOT EXISTS payments_only_link BEFORE UPDATE ON payments
WHEN NEW.amount_cents IS NOT OLD.amount_cents OR NEW.method IS NOT OLD.method
  OR NEW.received_at IS NOT OLD.received_at OR NEW.order_id IS NOT OLD.order_id
  OR NEW.customer_id IS NOT OLD.customer_id OR NEW.kind IS NOT OLD.kind
  OR NEW.user_id IS NOT OLD.user_id OR OLD.reversed_by_payment_id IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Pagamentos não podem ser alterados; use estorno'); END;
CREATE TRIGGER IF NOT EXISTS movements_no_update BEFORE UPDATE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'Movimentações de estoque não podem ser alteradas'); END;
CREATE TRIGGER IF NOT EXISTS movements_no_delete BEFORE DELETE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'Movimentações de estoque não podem ser apagadas'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'Registro de auditoria não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'Registro de auditoria não pode ser apagado'); END;
CREATE TRIGGER IF NOT EXISTS orders_no_delete BEFORE DELETE ON orders
BEGIN SELECT RAISE(ABORT, 'Pedidos não podem ser apagados; use cancelamento'); END;
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON order_events
BEGIN SELECT RAISE(ABORT, 'Histórico do pedido não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON order_events
BEGIN SELECT RAISE(ABORT, 'Histórico do pedido não pode ser apagado'); END;
`;

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

export function nowIso() {
  return new Date().toISOString();
}

// Transação simples. node:sqlite é síncrono, então não há intercalação dentro do processo.
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function nextCounter(db, name) {
  const row = db.prepare('SELECT value FROM counters WHERE name = ?').get(name);
  const v = (row ? row.value : 0) + 1;
  db.prepare('INSERT INTO counters(name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value').run(name, v);
  return v;
}
