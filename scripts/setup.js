// Configuração inicial segura: cria o primeiro CEO.
// A senha é digitada pelo responsável (não aparece na tela) ou lida de um arquivo de segredo
// indicado em OPTIPRIME_SENHA_ARQUIVO. Ela nunca é gravada em texto aberto: só o hash scrypt.
import fs from 'node:fs';
import { openDb, dbPath, nowIso } from '../server/db.js';
import { seedCatalog, applyCatalogRevisions } from '../server/catalog-seed.js';
import { hashPassword, passwordPolicy, audit } from '../server/auth.js';
import { ask, askHidden } from './prompt.js';

const demo = process.argv.includes('--demo');
const db = openDb(dbPath({ demo }));
seedCatalog(db);
applyCatalogRevisions(db);

const existing = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ceo' AND password_hash IS NOT NULL").get().n;
if (existing && !process.argv.includes('--adicional')) {
  console.log('Já existe um CEO configurado. Para criar outro, entre no sistema como CEO (Administração › Usuários).');
  console.log('Se perdeu o acesso, use:  npm run reset-senha -- <usuario>');
  process.exit(0);
}

console.log('\nOptiPrime — configuração do primeiro acesso (CEO)\n');
const username = (process.env.OPTIPRIME_CEO_USUARIO || await ask('Usuário do CEO (ex.: ceo.nome): ')).toLowerCase();
if (!/^[a-z0-9._-]{3,40}$/.test(username)) { console.error('Usuário inválido: use 3 a 40 letras minúsculas, números, ponto ou hífen.'); process.exit(1); }
if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) { console.error('Este usuário já existe.'); process.exit(1); }
const name = process.env.OPTIPRIME_CEO_NOME || await ask('Nome completo: ');
if (!name) { console.error('Informe o nome.'); process.exit(1); }

let password;
if (process.env.OPTIPRIME_SENHA_ARQUIVO) {
  password = fs.readFileSync(process.env.OPTIPRIME_SENHA_ARQUIVO, 'utf8').replace(/\r?\n$/, '');
  console.log('Senha lida do arquivo de segredo informado. Apague ou proteja esse arquivo após a configuração.');
} else {
  console.log('Regras: mínimo de 12 caracteres, com letras e números. Não reutilize senhas de outros serviços.');
  password = await askHidden('Senha: ');
  const again = await askHidden('Repita a senha: ');
  if (password !== again) { console.error('As senhas não conferem.'); process.exit(1); }
}
const err = passwordPolicy(password, 'ceo');
if (err) { console.error(err); process.exit(1); }

const r = db.prepare('INSERT INTO users(username, name, role, password_hash, active, must_change_password, created_at) VALUES (?, ?, ?, ?, 1, 0, ?)')
  .run(username, name, 'ceo', hashPassword(password), nowIso());
audit(db, { type: 'sistema', name: 'setup' }, 'ceo_criado_setup', 'usuario', Number(r.lastInsertRowid), { usuario: username });
password = null;
console.log(`\nCEO "${username}" criado. Inicie o sistema com:  npm start${demo ? ' -- --demo' : ''}\n`);
