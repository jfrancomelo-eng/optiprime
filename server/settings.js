import { nowIso } from './db.js';

// Padrões adotados. Todos podem ser alterados na tela de Configurações.
// Nenhum valor comercial (preço, quantidade, mínimo) é presumido aqui.
export const DEFAULT_SETTINGS = {
  loja_nome: 'OptiPrime — Lentes & Equipamentos Ópticos',
  loja_contato: '(98) 98604-2323 · @optiprimeslzz · Rua Antônio Rayol, 48 — Centro, São Luís',
  fuso_horario: 'America/Fortaleza',
  moeda: 'BRL',
  localidade: 'pt-BR',
  // Passo da grade de graus (dioptrias). A tabela não informa o passo; 0,25 é o padrão óptico
  // e fica como pendência para confirmação.
  grade_passo: 0.25,
  grade_passo_confirmado: false,
  // Confirmado pela OptiPrime em 27/10/2026: os preços da tabela são por peça (1 lente).
  preco_tabela_base: 'peca',
  preco_tabela_base_confirmado: true,
  // Venda acima do estoque disponível: 'bloquear' | 'avisar' | 'permitir'.
  // Padrão 'avisar' porque o estoque inicial está vazio até o administrador lançá-lo.
  politica_estoque: 'avisar',
  mostrar_precos_site: true,
  site_pedidos_ativo: true,
  // Análise de clientes
  inatividade_meses: 2,
  janela_analise_dias: 180,
  classificacao_base: 'media_mensal',
  // Lista de níveis {nome, minimo_centavos}. Vazia até o administrador definir.
  classificacao_niveis: [],
  // Resumo semanal: a semana termina neste dia (0=domingo ... 5=sexta).
  semana_fim_dia: 5,
  sessao_horas: 12,
  sessao_inatividade_min: 240,
  tentativas_login: 5,
  bloqueio_min: 15,
};

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[r.key] = JSON.parse(r.value); } catch { /* ignora valor inválido */ }
  }
  return out;
}

export function getSetting(db, key) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!r) return DEFAULT_SETTINGS[key];
  return JSON.parse(r.value);
}

export function setSetting(db, key, value, userId) {
  db.prepare(`INSERT INTO settings(key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(key, JSON.stringify(value), nowIso(), userId ?? null);
}

// Chaves e quem pode alterá-las.
export const SETTING_SCOPE = {
  loja_nome: 'config.sistema',
  loja_contato: 'config.loja',
  fuso_horario: 'config.sistema',
  moeda: 'config.sistema',
  localidade: 'config.sistema',
  grade_passo: 'config.sistema',
  grade_passo_confirmado: 'config.sistema',
  preco_tabela_base: 'config.sistema',
  preco_tabela_base_confirmado: 'config.sistema',
  politica_estoque: 'config.loja',
  mostrar_precos_site: 'config.loja',
  site_pedidos_ativo: 'config.loja',
  inatividade_meses: 'config.loja',
  janela_analise_dias: 'config.loja',
  classificacao_base: 'config.loja',
  classificacao_niveis: 'config.loja',
  semana_fim_dia: 'config.loja',
  sessao_horas: 'config.sistema',
  sessao_inatividade_min: 'config.sistema',
  tentativas_login: 'config.sistema',
  bloqueio_min: 'config.sistema',
};
