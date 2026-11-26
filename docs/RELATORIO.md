# Relatório de implementação — Sistema OptiPrime

## 1. Visão geral e arquitetura

O projeto aberto (OpenMontage) é um sistema de produção de vídeo em Python, sem relação com vendas. Para preservá-lo intacto, o sistema OptiPrime foi criado na pasta própria `optiprime/`, sem tocar em nenhum arquivo existente. A única alteração fora da pasta foi uma entrada nova em `.claude/launch.json`, para pré-visualização.

| Decisão | Motivo |
|---|---|
| **Node.js puro, sem dependências** (`node:http`, `node:sqlite`, `node:crypto`) | Nada para instalar nem atualizar, sem riscos da cadeia de pacotes; simples de manter |
| **SQLite** (arquivo `data/optiprime.sqlite`, modo WAL) | Persistência real e transacional para uma loja; backup é copiar um arquivo |
| **Dois servidores separados** no mesmo processo: loja (3000) e site (3001) | O site não registra nenhuma rota interna e usa um cookie de sessão com outro nome. Navegadores não isolam cookies por porta: em produção, publique loja e site em domínios ou subdomínios diferentes |
| Front-end em **JavaScript modular, sem build** | Abre direto no navegador; a lógica de grade e preço é um único módulo compartilhado com o servidor |
| Valores em **centavos inteiros** | Sem erros de arredondamento |
| Datas em **UTC** no banco, exibidas no fuso configurado | Fuso padrão `America/Fortaleza` (São Luís, UTC−3) |

## 2. O que foi implementado (com persistência real)

Tudo abaixo grava no banco e foi exercitado pelos testes de ponta a ponta (`npm test`, 21 cenários) e/ou no navegador.

- **Autenticação e perfis:** login com scrypt, sessões com token aleatório (só o hash SHA-256 fica no banco), expiração absoluta e por inatividade, bloqueio após tentativas, limite por IP, troca e redefinição de senha por código de uso único, encerramento de sessões, CSRF (cabeçalho obrigatório + verificação de origem + `SameSite=Strict`), cabeçalhos de segurança (CSP, `X-Frame-Options` etc.).
- **Permissões por operação** aplicadas no servidor em cada rota e espelhadas na interface (menus e botões).
- **Catálogo:** 47 itens transcritos dos anexos, em 7 categorias, com faixas de grau e preço, situação do código e a fonte de cada faixa. Cadastro, edição, inativação (sem apagar), novos produtos, faixas regulares e estendidas, preço por peça e por par opcional, preço de custo interno, envio da foto da embalagem real.
- **Embalagem por produto:** ilustração provisória gerada a partir dos dados do cadastro e marcada como tal; substituível por foto.
- **Venda de balcão:** tabela de códigos de acesso rápido (botão/F2, com filtro e impressão); busca por código (Enter), nome, categoria ou grau; peça/par; grade filtrada; selo de grau estendido; multifocais com OD/OE e ação "os dois lados" (mesma BASE e ADD); totais com lentes; rascunho; lembrete de conferência obrigatório; encaminhar ao caixa; reabrir para correção; cancelar; histórico com itens antes/depois.
- **Caixa:** fila, pagamento dividido em vários meios, troco, anotar na conta, pagamento posterior de conta, estorno (linha negativa), conferência e fechamento com autorização e imutabilidade.
- **Contas de clientes:** extrato com saldo corrido, compras anotadas, pagamentos e estornos.
- **Estoque em lote:** exportação dos saldos e modelo por produto (todas as combinações de grau válidas) em CSV; importação validada por inteiro, com prévia, que aplica ajustes rastreáveis de saldo e níveis. Script de estoque **fictício de teste** (`npm run estoque-teste`), removível.
- **Estoque:** saldo por produto + combinação de grau, baixa automática na venda, estorno no cancelamento/reabertura, movimentações manuais rastreáveis, níveis por produto e por grau, alertas, falta para o recomendado, regra de venda acima do estoque (geral e por produto), análise de saída e reposição.
- **Site de pedidos:** ativação por código, login por código do cliente, catálogo por abas com busca, montagem com OD/OE, pedido atual, envio, acompanhamento de estados, cancelamento enquanto "Recebido", troca de senha.
- **Pedidos do site no sistema interno:** estados recebido → em análise → confirmado (baixa de estoque) → separado → concluído (exige quitação) ou cancelado, cada um com data e responsável.
- **Financeiro, análise de clientes, resumo semanal com mensagens, exportações CSV, auditoria, configurações, pendências de dados, modo demonstração separado.**

## 3. Coerência entre pedidos, pagamentos, contas e estoque

Regras que mantêm tudo consistente (todas cobertas por testes):

1. **Uma única fonte para dinheiro:** a tabela `payments`. O saldo da conta, o "recebido" do pedido, o fechamento e o financeiro são **calculados** a partir dela; não há saldos duplicados para sair de sincronia.
2. **"Anotar na conta" não é dinheiro:** `method = 'conta'` entra no saldo do cliente e no "anotado em conta"; fica **fora** de recebimentos e do esperado no fechamento. Quando o cliente paga a conta, o pagamento (`kind = 'conta'`) entra no caixa pelo meio usado.
3. **Débito e crédito** são meios distintos em todos os relatórios.
4. **Somente inclusão:** pagamentos, movimentações de estoque, fechamentos, histórico de pedidos e auditoria são protegidos por *triggers* do banco contra alteração e exclusão. Pedidos não podem ser apagados. Correções são feitas com **estornos** (linhas negativas com data própria) e **cancelamentos** com motivo.
5. **Datas:** `orders.created_at` é a data original e nunca muda; cada pagamento tem `received_at` e `user_id` próprios.
6. **Estoque segue o pedido:** a baixa acontece ao encaminhar (balcão) ou confirmar (site), com a mesma chave de variação do item (produto + grau + lado) e a quantidade de lentes/unidades. Reabrir ou cancelar devolve exatamente o que foi baixado. Cada movimento referencia o pedido.
7. **Cancelamento de pedido pago:** estorna todos os pagamentos ainda válidos (inclusive valores anotados em conta, reduzindo o saldo do cliente) e devolve o estoque. Se a compra anotada já tinha sido paga, o cliente fica com **crédito a favor** (saldo negativo), mostrado no cliente e no financeiro. Esse crédito pode ser devolvido por gerente/CEO em Clientes › Devolver crédito, como saída de caixa rastreável. Fechamentos antigos não mudam: os estornos aparecem no período em que ocorreram.
8. **Preços congelados no pedido:** cada item guarda nome, código, faixa, preço de tabela e preço praticado. Mudar o catálogo não altera pedidos antigos.
9. **O servidor recalcula tudo:** preço, faixa, lentes e total vêm das faixas cadastradas; o preço enviado pelo navegador é ignorado no site e só aceito no balcão com a permissão "alterar preço".

## 4. Permissões

Permissões padrão por perfil (ajustáveis por usuário em Administração; ninguém concede o que não tem):

| Permissão | Vend. | Caixa | Estoque | Gerente | CEO |
|---|:-:|:-:|:-:|:-:|:-:|
| Painel; consultar produtos | ● | ● | ● | ● | ● |
| Consultar clientes | ● | ● | | ● | ● |
| Lançar vendas de balcão; reabrir para correção | ● | | | ● | ● |
| Consultar pedidos | ● | ● | ● | ● | ● |
| Atender pedidos do site (análise/confirmação) | ● | | | ● | ● |
| Marcar pedido do site como separado | | | ● | ● | ● |
| Concluir pedido do site quitado | | ● | | ● | ● |
| Registrar pagamentos e recebimentos | | ● | | ● | ● |
| Conferência e fechamento de caixa | | ● | | ● | ● |
| Consultar contas de clientes | | ● | | ● | ● |
| Consultar estoque | ● | | ● | ● | ● |
| Movimentar estoque; definir níveis; análise de saída | | | ● | ● | ● |
| Cadastrar/editar produtos | | | ● | ● | ● |
| Cadastrar clientes; liberar acesso ao site | | | | ● | ● |
| Cancelar pedidos sem pagamento | | | | ● | ● |
| **Restritas** (só gerente/CEO): área financeira, relatórios financeiros, estornar, cancelar pedido pago, alterar preço na venda, editar faixas e preços, preço de custo, autorizar fechamento, usuários operacionais, permissões, regras da loja, auditoria | | | | ● | ● |
| **Só CEO:** gerenciar gerentes/CEO; configurações críticas (fuso, moeda, base de preço, passo da grade, sessão) | | | | | ● |

O cliente do site não tem nenhuma permissão interna: só vê o catálogo público (sem custo, estoque ou regras), cria pedidos vinculados ao **próprio** código e consulta os próprios pedidos. Pedidos de outros clientes respondem "não encontrado".

## 5. Fórmulas e definições

**Grade e preço**
- Grau válido = valor entre os limites da faixa, no passo configurado (0,25), ou BASE presente na lista da faixa. Lado ∈ {OD, OE}.
- Faixa = a primeira faixa ativa que contém o grau. Em VS acabada, a 1ª linha da tabela é a **regular** e as seguintes são **estendidas**.
- Preço peça = preço da faixa. Preço par = preço de par da faixa, se cadastrado; senão 2 × peça.
- Lentes do item = quantidade × (1 por peça, 2 por par). Unidades de acessórios contam à parte.

**Financeiro** (período por data local)
- **Faturamento** = soma dos pedidos efetivados (balcão encaminhado ou site confirmado; exclui rascunho, site não confirmado e cancelado), pela **data original**.
- **Vendas fechadas** = pedidos concluídos no período, pela data de conclusão.
- **Recebimentos** = Pix + débito + crédito + dinheiro, pela data do pagamento, já com estornos; inclui pagamentos de conta; **exclui** valores anotados.
- **Anotado em conta** = valores lançados na conta no período.
- **Contas a receber** = saldo atual de todas as contas (independe do período).
- **Pendentes** = pedidos efetivados com valor nem pago nem anotado.

**Fechamento de caixa**
- Período = (fim do último fechamento, momento da prévia].
- Esperado por meio = soma líquida dos pagamentos daquele meio no período; dinheiro esperado = recebido em dinheiro + fundo de troco.
- Diferença = conferido − esperado. Com diferença, as observações são obrigatórias.

**Análise de clientes**
- Compra = pedido efetivado (mesma definição do faturamento).
- Alerta de inatividade = última compra antes de *hoje − 2 meses de calendário* (configurável), ou nenhuma compra.
- Período analisado = últimos 180 dias (configurável) ou desde a 1ª compra, se mais recente (mínimo de 1 mês).
- Frequência = compras no período ÷ meses do período (30,44 dias/mês). Intervalo médio = média de dias entre compras consecutivas.
- Total no mês = soma desde o dia 1º do mês corrente. Ticket médio = total do período ÷ compras. Média mensal = total do período ÷ meses.
- **Classificação** = maior nível cujo mínimo o cliente atinge (pela média mensal ou pelo total do mês). Os limites são editáveis, sem sobreposição por construção, e aparecem na tela. **Nenhum nível vem configurado.**

**Estoque**
- Em baixa = saldo ≤ mínimo (mínimo do grau, ou o padrão do produto). Falta para o recomendado = recomendado − saldo.
- Análise de saída: saída = lentes baixadas por venda − estornos no período; média diária = saída ÷ dias; cobertura = saldo ÷ média diária; reposição estimada = média diária × horizonte − saldo. São estimativas.

**Resumo semanal:** semana de 7 dias terminando no dia configurado (sexta). Mensagem por cliente com os pedidos, itens, total e saldo em aberto; pronta para revisão e cópia, **sem envio automático**.

## 6. Configurações e padrões adotados

| Configuração | Padrão | Observação |
|---|---|---|
| Fuso horário | America/Fortaleza | São Luís, UTC−3 |
| Moeda | BRL | única disponível |
| Base de preço da tabela | Peça (1 lente) | **confirmado pela OptiPrime** em 27/10/2026 |
| Passo da grade | 0,25 D | **a confirmar** |
| Venda acima do estoque | Avisar e pedir confirmação | estoque inicial vazio |
| Mostrar preços no site / receber pedidos | Sim / Sim | |
| Inatividade | 2 meses | |
| Período de análise | 180 dias | |
| Classificação | média mensal, sem níveis | definir níveis |
| Fim da semana | Sexta-feira | |
| Sessão | 12 h máximo, 240 min de inatividade | |
| Login | 5 tentativas, bloqueio de 15 min | |

## 7. Configuração segura das credenciais iniciais

- **Nenhuma senha existe no código, no banco em texto aberto, em exemplos, logs ou documentação.** A senha citada no briefing **não** é usada em lugar nenhum.
- **Primeiro CEO:** `npm run setup`. O responsável digita usuário, nome e senha no terminal (a senha não aparece e é pedida duas vezes; mínimo de 12 caracteres com letras e números). Só o hash **scrypt** (N=32768, r=8, p=1, sal aleatório de 16 bytes) é gravado.
  - Alternativa para gerenciador de segredos: defina `OPTIPRIME_SENHA_ARQUIVO` com o caminho de um arquivo de segredo montado (e, opcionalmente, `OPTIPRIME_CEO_USUARIO` e `OPTIPRIME_CEO_NOME`). O arquivo é lido uma vez; apague-o ou revogue o acesso depois.
- **Demais usuários (inclusive gerentes):** criados na interface. O sistema gera um **código de uso único** (72 h), mostrado uma só vez ao administrador e guardado apenas como hash; a pessoa cria a própria senha em "Tenho um código". Administradores nunca definem nem veem senhas.
- **Clientes do site:** mesma lógica, com código de ativação por cliente.
- **Redefinição:** pela interface (gerente para usuários operacionais; CEO para gerentes/CEO) ou, em emergência e com acesso ao servidor, `npm run reset-senha -- <usuario>` (código válido por 1 h). Toda redefinição encerra as sessões abertas.
- **Logs:** o servidor registra só método, rota, status e tempo. Nunca registra corpo, cookies, senhas, códigos ou tokens. A auditoria registra ações e alterações, nunca segredos.
- **Rede:** por padrão escuta apenas `127.0.0.1`. Para acesso pela rede ou internet, publique atrás de um proxy **HTTPS** (ex.: Caddy, Nginx) e defina `OPTIPRIME_HTTPS=1`. O site (3001) pode ser publicado sem expor a porta 3000.

## 8. Principais telas

| Tela | Para quê |
|---|---|
| Login / "Tenho um código" | Entrar; primeiro acesso e redefinição |
| Painel | Indicadores do perfil, atalhos, aviso de resumo semanal e pendências |
| Balcão | Lançar venda com grade, OD/OE, totais, conferência e envio ao caixa |
| Pedidos (lista e detalhe) | Filtros; itens, pagamentos, histórico; fluxo do site; estorno, reabertura e cancelamento |
| Caixa | Fila, recebimento dividido, pagamento de conta, fechamento e histórico |
| Estoque | Saldos, movimentar, movimentações, níveis e regras, análise de saída |
| Produtos | Catálogo por categoria, cadastro, grade e preços, embalagem |
| Clientes | Cadastro, conta, pedidos, indicadores e acesso ao site |
| Análise de clientes | Inatividade, frequência, médias e níveis, com fórmulas |
| Financeiro | Resumo do período e resumo semanal com mensagens |
| Pendências de dados | O que falta nos anexos |
| Administração | Usuários, permissões, configurações e auditoria |
| Site: catálogo, produto, pedido atual, meus pedidos | Pedidos on-line do cliente |

## 9. O que **não** foi implementado (e o que falta para isso)

Nada abaixo aparece na interface como se existisse.

| Item | Situação | O que falta |
|---|---|---|
| Envio automático de mensagens (WhatsApp/e-mail) | Não implementado, por decisão do briefing: as mensagens ficam prontas para cópia | Conta e credenciais de um serviço (ex.: API do WhatsApp Business) e decisão de envio |
| Integração com maquininha (TEF), API Pix ou conciliação bancária | Não implementado; os valores são registrados manualmente | Provedor escolhido e credenciais |
| Emissão de nota fiscal (NF-e/NFC-e) | Não implementado | Certificado digital, provedor fiscal e regras tributárias |
| Impressão de cupom formatado | Existe só "Imprimir" (impressão da página) | Modelo de cupom e impressora definidos |
| Hospedagem pública / HTTPS | Roda localmente | Servidor, domínio e proxy HTTPS |
| Backups automáticos | Manual (copiar `data/`) | Destino e rotina de backup |
| Várias lojas / filiais | Uma loja | — |
| Fotos reais das embalagens | Ilustração provisória em todos os produtos | Enviar as imagens |

## 10. Revisão independente (27–28/10/2026)

Um agente revisor auditou o projeto sem editar nada e reportou 19 achados. Todos foram corrigidos, e os do servidor ganharam teste automático:

| Achado | Correção |
|---|---|
| Hero invisível com `prefers-reduced-motion` | Estado oculto só existe quando há movimento permitido |
| Autorizador do fechamento sem limite de tentativas | Limite por IP + contagem e bloqueio da conta, gravados fora da transação (a recusa não desfaz o registro) |
| Vendedor podia forjar pedido "de site" | A origem do balcão é fixada no servidor |
| Cookie/caminho malformado causava erro 500 | Decodificação protegida |
| "Pular para o conteúdo" quebrava a rota e não aparecia | Link visível no foco, move o foco sem mudar a rota |
| Lote: prévia sem erro, aplicação falhava | Valida linhas repetidas, números ambíguos ("1.000") e mínimo/recomendado contra o valor já salvo |
| Crédito do cliente sumia dos relatórios | Crédito a favor visível e devolução registrável |
| Mudar a grade com saldo deixava estoque inalcançável | Bloqueado até zerar o saldo do produto |
| Site não tratava sessão expirada | Volta para "Entrar" com aviso |
| Passos avançavam sem pausa | Botão Pausar; anúncio só em troca manual; setas ←/→ |
| Navegações e buscas se atropelavam | Proteção de sequência e checagem de página ativa |
| Abas sem `aria-controls`/teclado | Abas com painel rotulado e navegação por setas |
| Catálogo em cache após sair | Recarregado ao abrir e limpo ao sair |
| Troca de senha do cliente mantinha outras sessões | Outras sessões encerradas |
| Rascunho de outro vendedor encaminhável | Exige ser o dono ou ter "corrigir vendas" |
| Regra de estoque somava itens sem falta | Considera só os itens em falta |
| Imagens de embalagem antigas acumulavam | A anterior é apagada ao substituir |
| Login do site revelava contas e permitia bloquear outra ótica | Bloqueio por código + dispositivo, mensagem igual para código inexistente |

## 11. Verificação realizada

- `npm test`: 21 cenários de ponta a ponta, todos aprovados. Cobrem o catálogo dos anexos, permissões, grade fora da faixa, preço estendido, alteração de preço sem permissão, aviso de estoque, baixa exata por variação, pagamento dividido com troco e conta, saldo de conta, fechamento com diferença e autorização, imutabilidade, site (ativação, isolamento entre clientes, preço do servidor, ausência de rotas internas), fluxo de estados do site, cancelamento com estornos, análise, resumo semanal, pendências, exportação e segurança (senha só em hash, CSRF, bloqueio).
- Navegador (demonstração): login, painel, venda de balcão com multifocal OD/OE e par, conferência, encaminhamento, recebimento com divisão e troco, pedido pelo site em tema claro, todas as telas internas carregando sem erro e layout de celular sem rolagem horizontal.
