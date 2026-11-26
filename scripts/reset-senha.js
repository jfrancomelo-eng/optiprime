// Recuperação de emergência (exige acesso ao servidor): gera um código de uso único, válido por
// 1 hora, para o usuário definir uma nova senha na tela de login ("Tenho um código").
// O código é exibido uma única vez e só o hash dele é guardado.
import { openDb, dbPath } from '../server/db.js';
import { createResetToken, revokeAllFor, audit } from '../server/auth.js';

const demo = process.argv.includes('--demo');
const username = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!username) { console.error('Uso: npm run reset-senha -- <usuario>'); process.exit(1); }
const db = openDb(dbPath({ demo }));
const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
if (!u) { console.error('Usuário não encontrado.'); process.exit(1); }
const code = createResetToken(db, 'user', u.id, null, 1);
db.prepare('UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE id = ?').run(u.id);
revokeAllFor(db, 'staff', u.id);
audit(db, { type: 'sistema', name: 'reset-senha (terminal)' }, 'senha_redefinicao_gerada', 'usuario', u.id, null, null);
console.log(`\nCódigo de redefinição para "${u.username}" (válido por 1 hora, uso único):\n\n    ${code}\n`);
console.log('Na tela de login, clique em "Tenho um código" e defina a nova senha.\n');
