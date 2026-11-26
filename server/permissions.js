// Catálogo de permissões. Cada rota do servidor exige uma destas; a interface só usa
// a mesma lista para esconder o que o usuário não pode fazer.
export const PERMS = {
  'painel.ver': 'Ver painel inicial',
  'clientes.ver': 'Consultar clientes',
  'clientes.editar': 'Cadastrar e editar clientes',
  'clientes.portal': 'Liberar acesso de clientes ao site de pedidos',
  'produtos.ver': 'Consultar produtos e preços',
  'produtos.editar': 'Cadastrar, editar e desativar produtos e faixas de preço',
  'produtos.precos': 'Editar faixas de grau e preços de venda',
  'produtos.custo': 'Ver e editar preço de custo',
  'vendas.lancar': 'Lançar vendas de balcão (rascunho e encaminhar ao caixa)',
  'vendas.corrigir': 'Reabrir para correção pedidos ainda não pagos',
  'vendas.cancelar': 'Cancelar pedidos sem pagamento',
  'vendas.cancelar_pago': 'Cancelar pedidos já pagos ou concluídos (com estorno)',
  'vendas.alterar_preco': 'Alterar preço unitário em relação à tabela',
  'pedidos.ver': 'Consultar pedidos',
  'pedidos.site.atender': 'Atender pedidos do site (análise, confirmação)',
  'pedidos.site.separar': 'Marcar pedidos do site como separados',
  'pedidos.concluir': 'Concluir pedidos do site já quitados',
  'caixa.receber': 'Registrar pagamentos e recebimentos',
  'caixa.estornar': 'Estornar pagamentos',
  'caixa.fechar': 'Realizar conferência e fechamento de caixa',
  'caixa.autorizar': 'Autorizar fechamento de caixa',
  'contas.ver': 'Consultar contas de clientes (saldo e histórico)',
  'estoque.ver': 'Consultar estoque e movimentações',
  'estoque.movimentar': 'Lançar entradas, reposições e ajustes',
  'estoque.configurar': 'Definir mínimos, níveis recomendados e regras de aviso',
  'estoque.analise': 'Ver análise de saída e reposição',
  'analise.clientes': 'Ver análise de clientes (frequência, nível, inatividade)',
  'financeiro.ver': 'Área financeira restrita (faturamento, recebimentos, contas a receber)',
  'relatorios.exportar': 'Exportar relatórios operacionais',
  'relatorios.financeiros': 'Exportar relatórios financeiros',
  'usuarios.gerir': 'Gerenciar usuários operacionais (vendedor, caixa, estoque)',
  'usuarios.gerir_admin': 'Gerenciar gerentes e CEO',
  'permissoes.gerir': 'Ajustar permissões operacionais de usuários',
  'config.loja': 'Editar regras da loja (estoque, classificação, resumo semanal)',
  'config.sistema': 'Editar configurações críticas (fuso, moeda, sessões)',
  'auditoria.ver': 'Ver registro de atividades',
};

// Permissões que só gerente e CEO podem ter, mesmo por concessão individual.
export const RESTRICTED = new Set([
  'financeiro.ver', 'relatorios.financeiros', 'usuarios.gerir', 'usuarios.gerir_admin',
  'permissoes.gerir', 'config.sistema', 'config.loja', 'auditoria.ver', 'caixa.autorizar',
  'vendas.cancelar_pago', 'produtos.custo', 'produtos.precos', 'vendas.alterar_preco', 'caixa.estornar',
]);

// Permissões que só o CEO pode ter.
export const CEO_ONLY = new Set(['usuarios.gerir_admin', 'config.sistema']);

export const ROLES = {
  vendedor: 'Vendedor',
  caixa: 'Caixa',
  estoque: 'Estoque',
  gerente: 'Gerente',
  ceo: 'CEO',
};

const ALL = Object.keys(PERMS);

export const ROLE_DEFAULTS = {
  vendedor: [
    'painel.ver', 'clientes.ver', 'produtos.ver', 'vendas.lancar', 'vendas.corrigir',
    'pedidos.ver', 'pedidos.site.atender', 'estoque.ver',
  ],
  caixa: [
    'painel.ver', 'clientes.ver', 'produtos.ver', 'pedidos.ver', 'pedidos.concluir',
    'caixa.receber', 'caixa.fechar', 'contas.ver',
  ],
  estoque: [
    'painel.ver', 'produtos.ver', 'produtos.editar', 'pedidos.ver', 'pedidos.site.separar',
    'estoque.ver', 'estoque.movimentar', 'estoque.configurar', 'estoque.analise',
  ],
  gerente: ALL.filter((p) => !CEO_ONLY.has(p)),
  ceo: ALL,
};

export function canHoldPerm(role, perm) {
  if (!PERMS[perm]) return false;
  if (CEO_ONLY.has(perm)) return role === 'ceo';
  if (RESTRICTED.has(perm)) return role === 'gerente' || role === 'ceo';
  return true;
}

export function effectivePerms(db, user) {
  const set = new Set(ROLE_DEFAULTS[user.role] || []);
  const rows = db.prepare('SELECT perm, granted FROM user_permissions WHERE user_id = ?').all(user.id);
  for (const r of rows) {
    if (r.granted) set.add(r.perm);
    else set.delete(r.perm);
  }
  // Nenhuma concessão individual ultrapassa o teto do perfil.
  return [...set].filter((p) => canHoldPerm(user.role, p)).sort();
}

export const ADMIN_ROLES = new Set(['gerente', 'ceo']);
