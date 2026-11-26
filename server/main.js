import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { openDb, dbPath } from './db.js';
import { seedCatalog, applyCatalogRevisions } from './catalog-seed.js';
import { createInternalApp } from './internal-app.js';
import { createCustomerApp } from './customer-app.js';

export function startServers({ demo = false, file, portLoja, portSite, host, quiet } = {}) {
  const db = openDb(file || dbPath({ demo }));
  seedCatalog(db);
  applyCatalogRevisions(db);
  const secureCookies = process.env.OPTIPRIME_HTTPS === '1';
  const loja = http.createServer(createInternalApp(db, { demo, secureCookies }));
  const site = http.createServer(createCustomerApp(db, { demo, secureCookies }));
  const h = host || process.env.OPTIPRIME_HOST || '127.0.0.1';
  const pl = portLoja ?? Number(process.env.OPTIPRIME_PORTA_LOJA || 3000);
  const ps = portSite ?? Number(process.env.OPTIPRIME_PORTA_SITE || 3001);
  return new Promise((resolve) => {
    loja.listen(pl, h, () => {
      site.listen(ps, h, () => {
        const ceo = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ceo' AND active = 1 AND password_hash IS NOT NULL").get().n;
        if (!quiet) {
          console.log(`\nOptiPrime ${demo ? '[DEMONSTRAÇÃO] ' : ''}iniciado`);
          console.log(`  Sistema interno da loja : http://${h}:${loja.address().port}`);
          console.log(`  Site de pedidos (clientes): http://${h}:${site.address().port}`);
          console.log(`  Banco de dados: ${file || dbPath({ demo })}`);
          if (!ceo) console.log('\n  ATENÇÃO: nenhum CEO configurado. Pare o servidor e rode:  npm run setup\n');
        }
        resolve({ db, loja, site, portLoja: loja.address().port, portSite: site.address().port });
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // --publico: publicação atrás de túnel/proxy HTTPS (IP real do visitante e cookies Secure).
  if (process.argv.includes('--publico')) { process.env.OPTIPRIME_PROXY = '1'; process.env.OPTIPRIME_HTTPS = '1'; }
  startServers({ demo: process.argv.includes('--demo') });
}
