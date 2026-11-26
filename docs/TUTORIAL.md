# Tutorial — Sistema OptiPrime

Este tutorial cobre cada perfil, cada módulo e os fluxos do dia a dia. As telas usam o tema **escuro** por padrão. O botão **Tema claro / Tema escuro** fica no topo de todas as telas, e a escolha é lembrada.

> **Unidade de venda.** 1 **peça** = 1 lente. 1 **par** = 2 lentes. Acessórios (removedor, caneta, ativador) são vendidos por **unidade**. Todo pedido mostra a quantidade de lentes junto com o total em reais.

---

## 1. Entrar no sistema

1. Abra `http://127.0.0.1:3000` (sistema da loja).
2. Informe **usuário** e **senha**.
3. **Primeiro acesso ou senha esquecida:** clique em **"Tenho um código"**, informe seu usuário, o código de uso único entregue pelo gerente/CEO e a nova senha.
   - Senha: mínimo de 8 caracteres, com letras e números (12 para gerente e CEO).
   - Após 5 tentativas erradas, a conta fica bloqueada por 15 minutos (configurável).
4. Para sair, use **Sair** no canto inferior do menu. Para trocar a senha, use **Trocar senha**.

O menu mostra só os módulos do seu perfil. Os números vermelhos no menu indicam pendências (fila do caixa, pedidos novos do site, itens em baixa, pendências de dados).

---

## 2. Perfis — o que cada um faz

| Perfil | Pode | Não pode |
|---|---|---|
| **Vendedor** | Consultar clientes, produtos e estoque disponível; lançar vendas de balcão (rascunho, encaminhar ao caixa); reabrir para correção pedidos ainda não pagos; atender pedidos do site (análise e confirmação) | Receber pagamentos, ver financeiro, cadastrar clientes, administrar usuários, alterar preços |
| **Caixa** | Ver pedidos encaminhados; registrar pagamentos (inclusive divididos e anotados em conta); receber pagamentos de contas; fazer a conferência e o fechamento de caixa; concluir pedidos do site quitados | Autorizar o próprio fechamento (precisa de gerente/CEO), estornar, ver a área financeira |
| **Estoque** | Ver saldos e movimentações; lançar estoque inicial, entradas, reposições, ajustes e perdas; definir mínimos e recomendados; cadastrar e editar produtos (sem preço); marcar pedidos do site como separados; ver a análise de saída | Alterar preços, receber pagamentos, ver financeiro |
| **Gerente** | Tudo da operação, área financeira, relatórios, estornos, cancelamentos de pedidos pagos, autorizar fechamento, preços, usuários operacionais e suas permissões, regras da loja, auditoria | Criar/alterar gerentes e CEO; configurações críticas (fuso, moeda, sessão) |
| **CEO** | Acesso administrativo total | — |

A tabela completa de permissões fica em **Administração › Usuários e permissões › Permissões padrão de cada perfil**.

---

## 3. Venda de balcão (vendedor)

**Menu › Balcão**

1. **Produto:** digite o código (ex.: `B52`, `MI1`) e pressione **Enter**. Para consultar todos os códigos, abra a **Tabela de códigos** (botão no topo ou tecla **F2**): ela filtra por código ou nome, mostra grade e preço, permite imprimir, e um clique (ou Enter) na linha já abre o produto para lançar. Também é possível buscar por nome, categoria ou grau (ex.: `-2.00`). Use as setas para escolher na lista.
2. O produto abre com a embalagem, a especificação e a grade.
3. **Lentes sem lado (visão simples, blocos, bifocais):**
   - Escolha **Peça** (1 lente) ou **Par** (2 lentes).
   - Escolha o grau: ESF e CIL (lente acabada) ou BASE (bloco). Só aparecem graus que existem na grade.
   - Se o grau cair numa faixa **estendida**, aparece o selo "Grau estendido" e o preço da faixa.
4. **Multifocais (OD/OE):**
   - **"Os dois lados (OD + OE)"** (padrão): escolha BASE e ADD uma vez; o sistema cria um item **OD — olho direito** e outro **OE — olho esquerdo**. Nas multifocais acabadas, o ESF é escolhido em cada lado (há o botão "Copiar graus do OD para o OE").
   - **"Somente um lado":** escolha OD ou OE e o grau.
   - Cada lado é uma peça (1 lente).
5. Informe a **quantidade**. Gerente e CEO podem informar um preço diferente da tabela, e o pedido registra a alteração.
6. Clique em **Adicionar ao pedido**. O resumo à direita mostra cada item com preço individual, a quantidade de lentes e o **total**.
7. **Cliente:** busque por código, nome ou CNPJ. Sem cliente, a venda fica para "consumidor não identificado" e não pode ser anotada em conta.
8. **Salvar rascunho** guarda para continuar depois (Pedidos › filtrar "Rascunho" › Continuar no balcão).
9. **Encaminhar ao caixa:** o sistema mostra o **lembrete de conferência** com a tabela de itens. Confira com o cliente, marque "Conferi os itens e o cliente verificou o pedido" e confirme.
   - Se algum item **exceder o estoque**, aparece o aviso. Conforme a regra da loja, você pode confirmar mesmo assim (o estoque fica negativo e o aviso fica no pedido) ou a venda é bloqueada.
   - Ao encaminhar, o estoque é baixado com **exatamente** o produto, grau, lado e quantidade lançados.

**Corrigir um pedido já encaminhado:** em Pedidos › abrir o pedido › **Reabrir para correção** (só sem pagamentos). Informe o motivo; o estoque volta e o pedido vira rascunho. O histórico guarda os itens de antes e de depois.

**Cancelar:** rascunhos e pedidos sem pagamento podem ser cancelados com motivo. Pedidos pagos só podem ser cancelados por gerente/CEO ("Cancelar com estorno").

---

## 4. Caixa

**Menu › Caixa**

### Receber um pedido
1. Aba **Fila do caixa**: lista os pedidos com valor em aberto (balcão e site), com a data original do pedido.
2. Clique em **Receber**. O diálogo mostra total, já pago e em aberto.
3. Escolha o meio: **Pix, Cartão de débito, Cartão de crédito, Dinheiro** ou **Anotar na conta do cliente**.
4. Para dividir, clique em **+ Dividir em outro meio**; o valor restante é sugerido.
5. Em **Dinheiro**, informe o valor entregue para ver o **troco**.
6. O diálogo separa o que **entra no caixa** do que fica **anotado na conta** (não é dinheiro).
7. **Registrar pagamento.** A data e a hora do pagamento e o seu usuário ficam registrados; a data do pedido não muda. Pedido de balcão quitado fica **Concluído**.

### Anotar na conta do cliente
- Só aparece para pedidos com cliente cuja conta esteja **liberada** (cadastro do cliente).
- O valor vai para a conta do cliente e **não** entra no caixa nem no fechamento como dinheiro.

### Crédito a favor do cliente
Se uma compra anotada na conta já tinha sido paga e depois o pedido é cancelado, o cliente fica com **crédito** (aparece em verde no cliente e no Financeiro). Gerente/CEO devolvem o valor em **Clientes › cliente › Devolver crédito ao cliente**, informando meio, valor e motivo. A devolução sai do caixa pelo meio escolhido e entra no fechamento.

### Receber pagamento de conta (pagamento posterior)
1. Aba **Receber conta de cliente** › busque o cliente.
2. Veja o saldo e o extrato, escolha o meio e o valor e registre. O valor entra no caixa pelo meio escolhido e reduz o saldo.

### Conferência e fechamento
1. Aba **Conferência e fechamento**. O período começa onde o último fechamento terminou.
2. A tabela mostra, por meio, o **registrado no sistema** (separando o que veio de pedidos e de contas).
3. Digite o **valor conferido** de Pix, débito, crédito e dinheiro (use 0 se não houve). Informe o **fundo de troco**, se houver; ele soma ao esperado em dinheiro.
4. As **diferenças** aparecem na hora (verde = confere, laranja = sobra, vermelho = falta).
5. À direita: valor **anotado em contas** (fora do caixa), estornos, **pedidos pendentes** e pedidos do período.
6. Se houver diferença, escreva as **observações** (obrigatório).
7. **Autorização:** se você é do perfil Caixa, um gerente ou CEO informa o próprio usuário e senha no formulário. Gerente e CEO autorizam o próprio fechamento.
8. **Concluir fechamento.** Depois de concluído, ele **não pode ser alterado nem apagado**. Em **Fechamentos anteriores**, é possível ver os detalhes e **adicionar observações** posteriores, que ficam datadas e assinadas.

---

## 5. Pedidos (todos os perfis com acesso)

**Menu › Pedidos**: filtros por busca, situação, origem (balcão/site) e período.

Detalhe do pedido:
- Itens com grau, lado, unidade, quantidade, **lentes**, preço unitário e total (com o preço de tabela quando houve alteração).
- Pagamentos com data própria, meio, responsável, troco e estornos.
- Resumo: total, **recebido**, **anotado em conta** e **em aberto**.
- **Histórico**: quem criou, editou, encaminhou, recebeu, estornou, cancelou ou concluiu, com data e hora.
- Gerente/CEO: **Estornar** um pagamento (cria um lançamento negativo; nada é apagado).

### Pedidos do site
Estados: **Recebido → Em análise → Confirmado → Separado → Concluído** (ou **Cancelado**).

| Ação | Quem | Efeito |
|---|---|---|
| Iniciar análise | Vendedor, gerente, CEO | Pedido em análise |
| Confirmar | Vendedor, gerente, CEO | **Baixa o estoque** e envia o pedido à fila do caixa |
| Marcar como separado | Estoque, gerente, CEO | — |
| Concluir | Caixa, gerente, CEO | Só se estiver **quitado** (pago ou anotado em conta) |

Cada mudança registra data e responsável e aparece para o cliente no site.

---

## 6. Estoque

**Menu › Estoque**

- **Saldos:** cada combinação de produto + grau (ESF/CIL/BASE/ADD/lado) tem saldo próprio. Mostra o mínimo, o recomendado, **quanto falta para o recomendado** e a situação (OK, em baixa, negativo, sem mínimo). Marque "Somente em baixa" para a lista de reposição. **Níveis** define o mínimo e o recomendado de um grau específico.
- **Movimentar:** escolha o tipo (estoque inicial, entrada, reposição, ajuste, devolução, perda), o produto, o grau, a quantidade, o documento e o motivo. O ajuste pode **definir o saldo contado** (o sistema calcula a diferença) ou somar/subtrair.
- **Movimentações:** histórico com data, tipo, quantidade, saldo após, motivo, documento, pedido de origem e usuário. Exportável em CSV.
- **Níveis e regras:** mínimo e recomendado padrão por produto (valem para todos os graus sem nível próprio) e a regra de venda acima do estoque por produto (avisar, bloquear ou permitir).
- **Lote (planilha):** para trocar muitos saldos e níveis de uma vez (ex.: inventário ou substituir o estoque de teste pelo real). Baixe os saldos atuais ou o **modelo** de um produto (todas as combinações de grau válidas), edite só as colunas `saldo`, `minimo` e `recomendado` no Excel/LibreOffice, salve em CSV, envie, confira a **prévia** e aplique. Célula vazia não altera; `-` em mínimo/recomendado volta ao padrão do produto. A planilha só é aplicada se não tiver nenhum erro, e cada diferença de saldo vira um ajuste rastreável.
- **Análise de saída:** escolha o período e o horizonte. Mostra os produtos e graus com maior saída, a média diária, a cobertura em dias, a falta para o recomendado e a **reposição estimada**. Os critérios aparecem na tela; são estimativas, não certezas.

> **Estoque de teste:** `npm run estoque-teste` preenche a demonstração com quantidades **fictícias** de uma distribuidora média, mínimo e recomendado por grau (documento `TESTE-ESTOQUE`). Remova com `npm run estoque-teste -- --remover`. No banco real, só com `--real`.
>
> O estoque real **começa vazio**. Os anexos não trazem quantidades: lance o estoque inicial antes de vender, ou as vendas ficarão com aviso de estoque insuficiente.

---

## 7. Produtos

**Menu › Produtos**: abas por categoria, busca por código, nome, categoria ou grau.

No detalhe do produto:
- **Embalagem:** cada produto tem uma ilustração **provisória** gerada só com os dados do cadastro, marcada como "Ilustração provisória". Envie a **foto da embalagem real** (PNG/JPEG/WebP, até 2 MB) para substituí-la, inclusive no site.
- **Cadastro:** código e situação do código (confirmado / a confirmar / sem código), nome, categoria, índice, forma de venda, **dimensões da grade**, especificação da fonte e preço de custo (somente gerente/CEO; nunca aparece no site).
- **Situação do produto:** Ativo, Inativo (sai de venda, histórico preservado) ou Rascunho. Produtos **nunca são apagados**.
- **Grade de graus e preços** (gerente/CEO): cada faixa tem limites de ESF/CIL/ADD ou lista de BASES, preço por peça e, opcionalmente, preço por par. Marque "Estendido" para faixas fora da grade regular. Faixas removidas ficam inativas; os pedidos antigos continuam com o preço da época.

---

## 8. Clientes

**Menu › Clientes**
- **Novo cliente:** código único (é o login no site), CNPJ (validado), nome da empresa, responsável pelo código, telefone, e-mail, endereço, observações e **Conta liberada** (permite anotar compras).
- **Detalhe:** pedidos, **conta** (total anotado, total pago, saldo e extrato) e **indicadores** (última compra, alerta de inatividade, frequência, total no mês, média mensal, ticket médio e nível), com as fórmulas em "Como estes indicadores são calculados".
- **Liberar acesso ao site:** gera um **código de ativação** de uso único (72 h). Entregue ao responsável o código do cliente e o código de ativação. **Bloquear acesso ao site** encerra as sessões do cliente.

---

## 9. Área financeira (gerente e CEO)

**Menu › Financeiro**
- **Resumo do período:** faturamento, recebimentos, anotado em conta, contas a receber, vendas fechadas, pendentes e cancelados. Cada número traz a sua definição na tela. Recebimentos por meio (débito e crédito separados), de pedidos e de contas. Contas a receber por cliente.
- **Exportações (CSV):** pagamentos, contas, fechamentos e vendas.
- **Resumo semanal por cliente:** a semana termina na **sexta-feira** (configurável). Na sexta, o painel avisa que o resumo está pronto. Para cada cliente aparecem os pedidos, valores, recebido, anotado e em aberto. **Gerar mensagem** cria um texto editável com os pedidos e valores da semana. **Copiar mensagem** e envie você mesmo; o sistema **não envia nada automaticamente**.

## 10. Análise de clientes (gerente e CEO)

**Menu › Análise de clientes**: tabela de todos os clientes com a última compra (alerta quando passa de 2 meses), frequência, intervalo médio, total no mês, média mensal, ticket médio, nível e período analisado. Mostra os **limites atuais de classificação** e as fórmulas. O **relatório detalhado** é gerado só quando solicitado (botão de CSV).

## 11. Pendências de dados (gerente, CEO e estoque)

Lista viva do que falta nos anexos (preço por peça ou par, códigos a confirmar, faixas interpretadas, estoque inicial, mínimos, embalagens reais, níveis de classificação). A lista diminui conforme os dados são preenchidos.

## 12. Administração

- **Usuários e permissões:** criar usuários (o sistema gera um código de uso único para a pessoa criar a própria senha), editar nome/perfil, ativar/desativar, **Redefinir senha** (novo código), **Encerrar sessões** e **Permissões** individuais (conceder/retirar em relação ao padrão do perfil). Ninguém concede o que não tem, e permissões restritas valem só para gerente/CEO.
- **Configurações:** nome e contato da loja, fuso horário, moeda, base de preço da tabela (peça/par), passo da grade, regra de venda acima do estoque, site ativo, mostrar preços no site, parâmetros da análise, níveis de classificação, dia de fim da semana e regras de sessão/bloqueio. Campos críticos só para o CEO.
- **Registro de atividades:** tudo o que foi feito (logins, vendas, pagamentos, estornos, cancelamentos, fechamentos, alterações de produto, preço, cliente, usuário, permissão e configuração), com quem, quando e IP. Não pode ser alterado nem apagado.

---

## 13. Site de pedidos (clientes)

Endereço: `http://127.0.0.1:3001` (separado do sistema da loja).

**Página institucional (aberta, sem login):** abertura com cena da lente, manifesto, números reais da Tabela 2026, a distribuidora, blocos para laboratório, **explorador de grade** (escolha a linha e o produto para ver as faixas de ESF/CIL/ADD/BASE, regular e estendida — sem preços), **como funciona** em 5 passos interativos com calculadora de peça/par, perguntas frequentes e contato (WhatsApp, Instagram e mapa). Os preços só aparecem depois do login. Direção visual em [DESIGN.md](DESIGN.md).

1. **Primeiro acesso:** em "Área do cliente", aba "Primeiro acesso", informe o **código do cliente**, o **código de ativação** recebido da OptiPrime e crie a senha.
2. **Catálogo:** abas por tipo de lente, busca, embalagem, grade disponível e preços (quando a loja permite mostrar).
3. **Montar item:** peça ou par; nas multifocais, "Os dois lados (OD + OE)" ou um lado; grau; quantidade; observação. **Adicionar ao pedido**.
4. **Pedido atual:** revise os itens, as lentes e o total, escreva observações e clique em **Enviar pedido**. Confirme a conferência.
5. **Meus pedidos:** situação (Recebido → Em análise → Confirmado → Separado → Concluído) e andamento com datas. Enquanto estiver **Recebido**, o cliente pode cancelar.
6. O cliente vê **somente** os próprios pedidos. Não vê custos, estoque, outros clientes nem dados financeiros internos.

---

## 14. Roteiros rápidos

**Venda de balcão:** Balcão › código + Enter › grau/peça ou par › Adicionar › cliente › Encaminhar ao caixa › conferir com o cliente › confirmar.

**Receber pedido on-line:** Pedidos (contador vermelho) › abrir S-xxxxx › Iniciar análise › Confirmar (baixa estoque) › Estoque marca Separado › Caixa recebe ou anota na conta › Concluir.

**Registrar pagamento:** Caixa › Fila do caixa › Receber › meio(s) e valores › Registrar pagamento.

**Compra na conta do cliente:** cliente com "Conta liberada" › no recebimento escolha "Anotar na conta do cliente" › o valor vai para o extrato da conta (não entra no caixa). Depois: Caixa › Receber conta de cliente.

**Movimentar estoque:** Estoque › Movimentar › tipo › produto › grau › quantidade › documento/motivo › Lançar.

**Fechar o caixa:** Caixa › Conferência e fechamento › digitar os valores conferidos › observações se houver diferença › autorização de gerente/CEO › Concluir fechamento.
