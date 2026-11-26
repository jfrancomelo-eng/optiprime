// ESTOQUE DE TESTE — quantidades FICTÍCIAS no porte de uma distribuidora média de lentes,
// com mínimo e nível recomendado (indicativo) por grau. Serve apenas para testar o sistema.
//
//   npm run estoque-teste                  aplica no banco de demonstração
//   npm run estoque-teste -- --real        aplica no banco real (marcado como TESTE)
//   npm run estoque-teste -- --remover     zera o estoque de teste e limpa os níveis de teste
//   (combine --real --remover para remover do banco real)
//
// Tudo entra como movimentação rastreável com documento "TESTE-ESTOQUE". Para trocar pelos
// números reais depois: Estoque › Lote (planilha) ou Estoque › Movimentar › Ajuste.
import { openDb, dbPath, nowIso, tx } from '../server/db.js';
import { seedCatalog, applyCatalogRevisions } from '../server/catalog-seed.js';
import { getSettings } from '../server/settings.js';
import { getProduct } from '../server/services/catalog.js';
import { move, getOrCreateItem } from '../server/services/stock.js';
import { allVariants } from '../server/services/stock-batch.js';
import { variantKey } from '../public/shared/grade.js';
import { audit } from '../server/auth.js';

const DOC = 'TESTE-ESTOQUE';
const real = process.argv.includes('--real');
const remover = process.argv.includes('--remover');
const db = openDb(dbPath({ demo: !real }));
seedCatalog(db);
applyCatalogRevisions(db);
const st = getSettings(db);

// Variação pseudoaleatória determinística (±20%) para os números não ficarem todos iguais.
function jitter(key) {
  let h = 2166136261;
  for (const ch of key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 1000) / 1000;
}

const idxFactor = (p) => (p.lens_index === '1.74' ? 0.25 : p.lens_index === '1.67' ? 0.45 : p.lens_index === '1.59' ? 0.7 : 1);

// Quantidade "recomendada" (indicativo) por grau, no porte de uma distribuidora média.
function recommendedFor(p, v) {
  const a = (x) => Math.abs(x ?? 0);
  switch (p.category_slug) {
    case 'vs-acabada': {
      if (v.tier.is_extended) return 3;
      const fe = a(v.esf) <= 2 ? 1 : a(v.esf) <= 4 ? 0.6 : 0.35;
      const fc = a(v.cil) === 0 ? 1 : a(v.cil) <= 1 ? 0.75 : 0.45;
      return 36 * fe * fc * idxFactor(p);
    }
    case 'mf-acabada':
      return 10 * (v.esf >= 1 && v.esf <= 2.5 ? 1 : 0.6);
    case 'bloco-vs':
      return ({ 4: 60, 6: 60, 2: 40 }[v.base] ?? 20) * idxFactor(p);
    case 'mf-bloco-156':
    case 'mf-bloco-167':
      return 16 * ([4, 6].includes(v.base) ? 1 : 0.5) * (v.add >= 1.5 && v.add <= 2.5 ? 1 : 0.6) * idxFactor(p);
    case 'bifocal':
      return 25;
    default:
      return 12;
  }
}

if (remover) {
  const items = db.prepare(`SELECT DISTINCT s.id, s.product_id, s.qty FROM stock_items s
    JOIN stock_movements m ON m.stock_item_id = s.id AND m.document = ?`).all(DOC);
  tx(db, () => {
    for (const it of items) {
      const product = getProduct(db, it.product_id, { withTiers: false });
      const row = db.prepare('SELECT * FROM stock_items WHERE id = ?').get(it.id);
      if (row.qty !== 0) move(db, { product, variant: row, delta: -row.qty, type: 'ajuste', reason: 'Remoção do estoque de teste', document: 'REMOCAO-TESTE-ESTOQUE', refType: 'teste' });
      db.prepare('UPDATE stock_items SET min_qty = NULL, recommended_qty = NULL, updated_at = ? WHERE id = ?').run(nowIso(), it.id);
    }
    // Limpa só os indicativos padrão que ainda são os valores de teste.
    db.prepare("UPDATE products SET default_min = NULL, default_recommended = NULL WHERE (unit_kind = 'lente' AND default_min = 2 AND default_recommended = 4) OR (unit_kind = 'unidade' AND default_min = 3 AND default_recommended = 10)").run();
    audit(db, { type: 'sistema', name: 'estoque-teste' }, 'estoque_teste_removido', 'estoque', null, { itens: items.length });
  });
  console.log(`Estoque de teste removido de ${items.length} variação(ões) no banco ${real ? 'REAL' : 'de demonstração'}. As movimentações ficam no histórico.`);
  process.exit(0);
}

const already = db.prepare('SELECT COUNT(*) AS n FROM stock_movements WHERE document = ?').get(DOC).n;
if (already) {
  console.log(`O estoque de teste já foi aplicado neste banco (${already} movimentações). Para refazer: --remover e depois aplique de novo.`);
  process.exit(0);
}

const products = db.prepare("SELECT id FROM products WHERE status = 'ativo' ORDER BY sort").all();
let variants = 0, units = 0, low = 0;
tx(db, () => {
  for (const { id } of products) {
    const p = getProduct(db, id);
    const isLens = p.unit_kind === 'lente';
    // Indicativo padrão do produto, usado por graus que ainda não têm nível próprio.
    db.prepare('UPDATE products SET default_min = ?, default_recommended = ?, updated_at = ? WHERE id = ?')
      .run(isLens ? 2 : 3, isLens ? 4 : 10, nowIso(), id);
    for (const v of allVariants(p, st.grade_passo)) {
      const key = variantKey(p, v);
      const j = jitter(`${p.id}|${key}`);
      const rec = Math.max(2, Math.round(recommendedFor(p, v) * (0.8 + 0.4 * j)));
      const min = Math.max(1, Math.ceil(rec * 0.3));
      // Cerca de 8% dos graus ficam abaixo do mínimo, para testar alertas e reposição.
      let qty = j < 0.08 ? Math.floor(min / 2) : Math.round(rec * (0.6 + 0.6 * jitter(key + 'q')));
      if (qty > 0) {
        move(db, { product: p, variant: v, delta: qty, type: 'inicial', reason: 'Quantidade FICTÍCIA de teste — substituir pela contagem real', document: DOC, refType: 'teste' });
      } else getOrCreateItem(db, p, v);
      db.prepare('UPDATE stock_items SET min_qty = ?, recommended_qty = ? WHERE product_id = ? AND variant_key = ?').run(min, rec, p.id, key);
      if (qty <= min) low++;
      variants++;
      units += qty;
    }
  }
  audit(db, { type: 'sistema', name: 'estoque-teste' }, 'estoque_teste_aplicado', 'estoque', null, { variacoes: variants, unidades: units, documento: DOC });
});
console.log(`Estoque de TESTE aplicado no banco ${real ? 'REAL' : 'de demonstração'}: ${variants} variações, ${units} lentes/unidades, ${low} em baixa (proposital).`);
console.log('Para trocar pelos números reais: Estoque › Lote (planilha) ou Movimentar › Ajuste. Para remover: npm run estoque-teste -- --remover' + (real ? ' --real' : ''));
