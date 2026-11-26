import { api, esc, brl, fmtDate } from '/shared/ui.js';

export async function render(el, { App }) {
  const p = await api('GET', '/api/painel');
  const u = App.me.user;
  const cards = [];
  const site = Object.fromEntries((p.site || []).map((s) => [s.status, s.n]));
  if (p.minhas_vendas_hoje) {
    cards.push(stat('Minhas vendas hoje', `${p.minhas_vendas_hoje.n} · ${brl(p.minhas_vendas_hoje.s)}`, 'Pedidos encaminhados ao caixa hoje.', '#/pedidos'));
    cards.push(stat('Meus rascunhos', p.meus_rascunhos, 'Vendas salvas e ainda não encaminhadas.', '#/pedidos?status=rascunho'));
  }
  if (p.fila_caixa !== undefined) cards.push(stat('Fila do caixa', p.fila_caixa, 'Pedidos com valor a receber.', '#/caixa'));
  if (p.site) {
    cards.push(stat('Pedidos do site novos', site.recebido || 0, 'Recebidos e ainda não analisados.', '#/pedidos?origin=site&status=recebido'));
    cards.push(stat('Site em andamento', (site.em_analise || 0) + (site.confirmado || 0) + (site.separado || 0), 'Em análise, confirmados ou separados.', '#/pedidos?origin=site&status=em_analise,confirmado,separado'));
  }
  if (p.estoque_baixo !== undefined) cards.push(stat('Itens em baixa', p.estoque_baixo, 'No mínimo configurado, abaixo dele ou negativos.', '#/estoque?baixo=1'));
  if (p.clientes_inativos !== undefined) cards.push(stat('Clientes sem comprar', p.clientes_inativos, 'Sem compra no prazo de inatividade configurado.', '#/analise?inativos=1'));
  if (p.hoje !== undefined) cards.push(stat('Recebido hoje', brl(p.hoje), 'Pix, cartões e dinheiro. Não inclui valores anotados em conta.', '#/financeiro'));
  if (p.pendencias !== undefined) cards.push(stat('Pendências de dados', p.pendencias, 'Informações que faltam nos anexos.', '#/pendencias'));

  const quick = [];
  if (App.can('vendas.lancar')) quick.push('<a class="btn btn-primary btn-lg" href="#/balcao">Nova venda de balcão</a>');
  if (App.can('caixa.receber')) quick.push('<a class="btn btn-lg" href="#/caixa">Abrir caixa</a>');
  if (App.can('estoque.movimentar')) quick.push('<a class="btn btn-lg" href="#/estoque?aba=movimentar">Lançar entrada de estoque</a>');

  el.innerHTML = `<div class="page-head"><div><div class="eyebrow">Painel</div><h1>Olá, ${esc(u.name.split(' ')[0])}</h1>
    <p>${esc(App.me.roles[u.role])} · ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
    <div class="row">${quick.join('')}</div></div>
    ${p.resumo_semanal?.hoje_e_dia_de_resumo ? `<div class="alert alert-info" style="margin-bottom:1rem"><strong>Hoje é dia de resumo semanal.</strong> O resumo de ${fmtDate(p.resumo_semanal.de + 'T12:00:00Z')} a ${fmtDate(p.resumo_semanal.ate + 'T12:00:00Z')} está pronto. <a href="#/financeiro?aba=semanal">Gerar mensagens por cliente</a></div>` : ''}
    ${!App.me.settings.preco_tabela_base_confirmado && App.can('config.sistema', 'produtos.editar') ? '<div class="alert alert-warn" style="margin-bottom:1rem"><strong>Pendência:</strong> confirme se os preços da tabela são por peça ou por par. Hoje o sistema considera <strong>por peça</strong> (1 lente). <a href="#/pendencias">Ver pendências</a></div>' : ''}
    <div class="grid grid-4">${cards.join('')}</div>`;
}

function stat(label, value, def, href) {
  return `<a class="card stat" href="${href}" style="text-decoration:none;color:inherit">
    <span class="label">${esc(label)}</span><span class="value">${esc(value)}</span><span class="def">${esc(def)}</span></a>`;
}
