import { getSettings } from '../settings.js';

// Lista viva de informações que faltam nos anexos e precisam ser preenchidas pelo administrador.
export function listPendencias(db) {
  const st = getSettings(db);
  const out = [];
  const add = (grupo, item, detalhe, onde) => out.push({ grupo, item, detalhe, onde });

  if (!st.preco_tabela_base_confirmado) {
    add('Preços', 'Preço da tabela: por peça ou por par?', 'A tabela não informa. O sistema adota "por peça" (1 lente); o par custa 2× a peça, salvo preço de par cadastrado na faixa. Confirme em Configurações.', 'Administração › Configurações');
  }
  if (!st.grade_passo_confirmado) {
    add('Grade', 'Passo da grade de graus', `A tabela informa só os limites. O sistema usa passo de ${st.grade_passo} D entre os limites. Confirme em Configurações.`, 'Administração › Configurações');
  }
  if (!(st.classificacao_niveis || []).length) {
    add('Clientes', 'Níveis de classificação de clientes', 'Nenhum nível definido. As faixas citadas no briefing se sobrepõem; cadastre limites mínimos sem sobreposição.', 'Administração › Configurações');
  }
  const prods = db.prepare(`SELECT p.id, p.code, p.name, p.code_status, p.code_note, p.status, p.packaging_image, p.default_min, p.default_recommended, c.slug
    FROM products p JOIN categories c ON c.id = p.category_id ORDER BY p.sort`).all();
  for (const p of prods) {
    if (p.code_status === 'a_confirmar') add('Códigos', `Código a confirmar — ${p.name}`, p.code_note || '', `Produtos › ${p.name}`);
    if (p.code_status === 'sem_codigo') add('Códigos', `Sem código — ${p.name}`, p.code_note || '', `Produtos › ${p.name}`);
    if (p.status === 'rascunho') add('Produtos', `Produto em rascunho — ${p.name}`, p.code_note || 'Complete descrição e preço para ativar.', `Produtos › ${p.name}`);
    if (p.slug === 'bifocal') add('Grade', `Bifocal sem ADD/lado — ${p.name}`, 'A tabela só informa BASE. Se o bloco for vendido por adição e/ou lado (OD/OE), ative essas dimensões no produto e cadastre as faixas.', `Produtos › ${p.name}`);
  }
  const tiers = db.prepare(`SELECT t.label, t.source_text, p.name FROM price_tiers t JOIN products p ON p.id = t.product_id
    WHERE t.active = 1 AND p.status != 'inativo'`).all();
  for (const t of tiers) {
    if (t.source_text && t.source_text.includes('confirmar')) add('Grade', `Faixa interpretada — ${t.name}`, t.source_text, `Produtos › ${t.name}`);
  }
  const noPrice = db.prepare(`SELECT p.name, t.label FROM price_tiers t JOIN products p ON p.id = t.product_id
    WHERE t.active = 1 AND t.price_cents IS NULL AND p.status != 'inativo'`).all();
  for (const t of noPrice) add('Preços', `Sem preço — ${t.name}`, `Faixa "${t.label}" sem preço cadastrado.`, `Produtos › ${t.name}`);

  const noImg = prods.filter((p) => !p.packaging_image && p.status !== 'inativo').length;
  if (noImg) add('Embalagens', `${noImg} produto(s) com embalagem ilustrativa provisória`, 'Não há fotos das embalagens reais nos anexos. Envie a imagem de cada embalagem para substituir a ilustração.', 'Produtos › Embalagem');
  const noLevels = prods.filter((p) => p.status === 'ativo' && p.default_min === null && p.default_recommended === null).length;
  if (noLevels) add('Estoque', `${noLevels} produto(s) sem mínimo/recomendado`, 'Os anexos não trazem estoque mínimo nem nível recomendado. Sem isso, não há aviso de estoque baixo.', 'Estoque › Níveis');
  const moves = db.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE type IN ('inicial','entrada','reposicao','ajuste')").get().n;
  if (!moves) add('Estoque', 'Estoque inicial não lançado', 'Os anexos não trazem quantidades. O estoque começa vazio; lance o saldo inicial de cada produto/grau.', 'Estoque › Movimentar');
  const cost = db.prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'ativo' AND cost_cents IS NULL").get().n;
  if (cost) add('Preços', `${cost} produto(s) sem preço de custo`, 'Opcional. Os anexos não trazem custo; preencha se quiser margens nos relatórios internos.', 'Produtos');
  return out;
}
