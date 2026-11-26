import { getSettings } from '../settings.js';
import { bad } from '../http.js';
import { localDate, dayStartUtc, monthStartLocal, subtractMonths, periodUtc } from '../time.js';
import { describeVariant } from '../../public/shared/grade.js';
import { levelsOf } from './stock.js';

const DAY = 86400e3;
const MONTH_DAYS = 30.4375;

// Compra efetiva = pedido encaminhado ao caixa (balcão) ou confirmado (site), não cancelado.
const EFFECTIVE = "status NOT IN ('rascunho','recebido','em_analise','cancelado')";

export function classify(value, st) {
  const tiers = [...(st.classificacao_niveis || [])]
    .filter((t) => t && t.nome && Number.isInteger(t.minimo_centavos))
    .sort((a, b) => b.minimo_centavos - a.minimo_centavos);
  if (!tiers.length) return { nivel: null, motivo: 'Classificação não configurada' };
  const hit = tiers.find((t) => value >= t.minimo_centavos);
  return hit ? { nivel: hit.nome, minimo_centavos: hit.minimo_centavos } : { nivel: null, motivo: 'Abaixo do menor nível configurado' };
}

export function customerMetrics(db, customerId, st = getSettings(db)) {
  const tz = st.fuso_horario;
  const now = Date.now();
  const all = db.prepare(`SELECT created_at, total_cents FROM orders WHERE customer_id = ? AND ${EFFECTIVE} ORDER BY created_at`).all(customerId);
  const last = all.length ? all[all.length - 1].created_at : null;
  const today = localDate(now, tz);
  const limitDate = dayStartUtc(subtractMonths(today, st.inatividade_meses), tz);
  const inactive = last ? last < limitDate : true;

  const windowStart = new Date(now - st.janela_analise_dias * DAY).toISOString();
  const first = all.length ? all[0].created_at : null;
  // Período efetivo: a janela configurada, ou menos se o histórico for mais curto.
  const effStart = first && first > windowStart ? first : windowStart;
  const inWin = all.filter((o) => o.created_at >= windowStart);
  const spanDays = Math.max(1, (now - Date.parse(effStart)) / DAY);
  const months = Math.max(1, spanDays / MONTH_DAYS);
  const sum = inWin.reduce((s, o) => s + o.total_cents, 0);
  let avgInterval = null;
  if (inWin.length >= 2) {
    const t = inWin.map((o) => Date.parse(o.created_at));
    avgInterval = (t[t.length - 1] - t[0]) / DAY / (t.length - 1);
  }
  const monthFrom = dayStartUtc(monthStartLocal(now, tz), tz);
  const monthTotal = all.filter((o) => o.created_at >= monthFrom).reduce((s, o) => s + o.total_cents, 0);
  const monthlyAvg = Math.round(sum / months);
  const base = st.classificacao_base === 'total_mes' ? monthTotal : monthlyAvg;
  return {
    last_purchase_at: last,
    days_since_last: last ? Math.floor((now - Date.parse(last)) / DAY) : null,
    inactive_alert: inactive,
    never_bought: !last,
    analysis_period: { de: effStart, ate: new Date(now).toISOString(), dias: Math.round(spanDays), meses_considerados: Math.round(months * 10) / 10 },
    purchases_in_period: inWin.length,
    frequency_per_month: Math.round((inWin.length / months) * 100) / 100,
    avg_interval_days: avgInterval === null ? null : Math.round(avgInterval * 10) / 10,
    month_total_cents: monthTotal,
    period_total_cents: sum,
    avg_ticket_cents: inWin.length ? Math.round(sum / inWin.length) : null,
    monthly_avg_cents: monthlyAvg,
    classification: classify(base, st),
    classification_base: st.classificacao_base,
  };
}

export const METRIC_DEFINITIONS = (st) => ({
  compra: 'Pedido efetivado: balcão encaminhado ao caixa ou pedido do site confirmado; cancelados e rascunhos não contam.',
  ultima_compra: 'Data original do pedido efetivado mais recente.',
  alerta_inatividade: `Sem compras desde ${st.inatividade_meses} mês(es) antes de hoje (meses de calendário, fuso ${st.fuso_horario}).`,
  periodo: `Janela de ${st.janela_analise_dias} dias até hoje; se o primeiro pedido do cliente for mais recente, a janela começa nele (mínimo de 1 mês).`,
  frequencia: 'Compras no período ÷ meses do período (30,44 dias por mês).',
  intervalo_medio: 'Média de dias entre compras consecutivas no período (precisa de 2 ou mais compras).',
  total_mes: `Soma dos pedidos efetivados desde o dia 1º do mês corrente (fuso ${st.fuso_horario}).`,
  ticket_medio: 'Total comprado no período ÷ número de compras no período.',
  media_mensal: 'Total comprado no período ÷ meses do período.',
  classificacao: `Usa ${st.classificacao_base === 'total_mes' ? 'o total do mês corrente' : 'a média mensal'} e os níveis configurados: o cliente recebe o nível de maior valor mínimo que ele alcança. Os níveis não se sobrepõem por construção.`,
});

export function customersAnalysis(db, { onlyInactive } = {}) {
  const st = getSettings(db);
  const rows = db.prepare('SELECT id, code, company_name, contact_name, active FROM customers WHERE active = 1 ORDER BY company_name').all();
  let out = rows.map((c) => ({ ...c, ...customerMetrics(db, c.id, st) }));
  if (onlyInactive) out = out.filter((c) => c.inactive_alert);
  return { customers: out, definitions: METRIC_DEFINITIONS(st), levels: st.classificacao_niveis, settings: { inatividade_meses: st.inatividade_meses, janela_analise_dias: st.janela_analise_dias, classificacao_base: st.classificacao_base } };
}

// Análise de saída e reposição a partir das movimentações reais de venda.
export function stockAnalysis(db, de, ate, horizonDays = 30) {
  const st = getSettings(db);
  const p = periodUtc(de, ate, st.fuso_horario);
  if (!p) throw bad('Período inválido.');
  const days = Math.max(1, Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY));
  const rows = db.prepare(`SELECT m.stock_item_id, m.product_id, SUM(-m.delta) AS saida, COUNT(DISTINCT m.ref_id) AS pedidos
    FROM stock_movements m WHERE m.type IN ('venda','estorno_venda') AND m.at >= ? AND m.at < ?
    GROUP BY m.stock_item_id HAVING saida > 0 ORDER BY saida DESC`).all(p.from, p.to);
  const variants = rows.map((r) => {
    const s = db.prepare(`SELECT s.*, p.code, p.name, p.dims, p.default_min, p.default_recommended FROM stock_items s
      JOIN products p ON p.id = s.product_id WHERE s.id = ?`).get(r.stock_item_id);
    const product = { dims: JSON.parse(s.dims), default_min: s.default_min, default_recommended: s.default_recommended };
    const { min, rec } = levelsOf(s, product);
    const daily = r.saida / days;
    const projected = Math.ceil(daily * horizonDays);
    return {
      product_id: r.product_id, code: s.code, name: s.name, variant_desc: describeVariant(product, s), variant_key: s.variant_key,
      saida: r.saida, pedidos: r.pedidos, media_diaria: Math.round(daily * 100) / 100, saldo: s.qty, minimo: min, recomendado: rec,
      cobertura_dias: daily > 0 ? Math.floor(Math.max(0, s.qty) / daily) : null,
      falta_para_recomendado: rec === null ? null : Math.max(0, rec - s.qty),
      reposicao_estimada: Math.max(0, projected - s.qty),
    };
  });
  const byProduct = new Map();
  for (const v of variants) {
    const g = byProduct.get(v.product_id) || { product_id: v.product_id, code: v.code, name: v.name, saida: 0, variacoes: 0 };
    g.saida += v.saida;
    g.variacoes += 1;
    byProduct.set(v.product_id, g);
  }
  return {
    period: { de, ate, dias: days }, horizonte_dias: horizonDays,
    produtos: [...byProduct.values()].sort((a, b) => b.saida - a.saida),
    variacoes: variants,
    criterios: [
      'Saída = lentes/unidades baixadas por vendas no período, menos estornos de vendas canceladas (movimentações reais de estoque).',
      `Média diária = saída ÷ ${days} dia(s) do período.`,
      'Cobertura = saldo atual ÷ média diária (quantos dias o saldo duraria se o ritmo do período se repetir).',
      `Reposição estimada = média diária × ${horizonDays} dias − saldo atual (mínimo zero).`,
      'Falta para o recomendado = nível recomendado − saldo atual, quando o nível foi configurado.',
      'Estas são estimativas baseadas no histórico do período escolhido, não previsões garantidas: sazonalidade, pedidos grandes e falta de estoque no período distorcem a média.',
    ],
  };
}
