# Informações ausentes ou ambíguas nos anexos

O administrador precisa preencher ou confirmar os itens abaixo. O sistema mantém essa lista **atualizada automaticamente** em **Menu › Pendências de dados**, que é a fonte de verdade depois do primeiro uso.

Anexos analisados: *Tabela Promocional OptiPrime 2026* (PDF, 2 páginas), foto da *Tabela de Códigos* e a folha de identidade visual da logo.

## 1. Preços

| Pendência | Situação adotada | Onde resolver |
|---|---|---|
| ~~Os preços da tabela são por peça ou por par?~~ | **Resolvido em 27/10/2026:** confirmado pela OptiPrime que os preços são **por peça (1 lente)**. O par custa 2× a peça, salvo preço de par cadastrado na faixa. | — |
| Preço do **Item /0060** (código na foto, ausente da tabela) | Produto em **rascunho**, sem preço, fora de venda | Produtos › Item /0060 |
| **Preço de custo** de todos os produtos | Vazio (opcional, uso interno) | Produtos › cadastro (gerente/CEO) |

## 2. Códigos

**Resolvido em 27/10/2026.** Todos os produtos ativos têm código confirmado.

| Origem | Códigos |
|---|---|
| Foto da tabela (lentes acabadas, confirmados pelo usuário) | **VI** VS AR 1.56 · **VA** VS AR 1.67 · **VF** VS Foto AR 1.56 New · **VB** OptiBlue AR 1.56 · **LB** OptiBlue Foto AR 1.56 · **PB** Poly OptiBlue 1.59 · **PP** Poly OptiBlue Foto 1.59 · **FA** Multifocal Foto |
| Informados pelo usuário | **MA** Multifocal CR (incolor) · **MR** Multifocal AR · **FR** Multifocal Foto AR · **MB** Multifocal OptiBlue AR · **MFB** Multifocal OptiBlue Foto AR |
| **Novos**, definidos no sistema seguindo as séries existentes (não constavam na tabela) | **B75** Bloco V.S Foto AR 1.74 (coincide com o "B?5" da foto) · **B73** Bloco V.S Incolor sem AR 1.74 · **MI4** Multifocal New Foto Bloco 1.56 · **/0042** Ativador para Fotossensível |

Continua pendente apenas o **Item /0060** (descrição "CABIN…" parcialmente legível e sem preço), que está em rascunho e fora de venda. Os códigos podem ser alterados em Produtos › cadastro, e a mudança fica na auditoria.

## 3. Grade de graus

| Pendência | Situação adotada |
|---|---|
| **Passo da grade** (a tabela só dá os limites) | **0,25 D** entre os limites (padrão óptico). Confirmar em Configurações. |
| VS Acabada Foto AR 1.56 New — "CIL -200" | Interpretado como **CIL 0.00 a -2.00**. |
| VS Acabada AR 1.67 — "ESF: -600 15.00" | Interpretado como **ESF -6.00 a -15.00**. |
| Biovis Foto AR — "BASE 400/6" | Interpretado como **BASE 4.00 / 6.00**. |
| Multifocais acabadas CR, AR, Foto e Foto AR — "ADD +300" | Mantido **literalmente: só ADD +3.00**. Se a grade for +1.00 a +3.00, ajuste as faixas. |
| Sinais omitidos na fonte (ex.: "CIL 225 A -400") | Lidos como cilindro negativo (-2.25 a -4.00), como no restante da tabela. |
| **Bifocais** (Ultex, Biovis) — a tabela só informa BASE | Sem ADD e sem lado. Se forem vendidos por adição e/ou OD/OE, ative essas dimensões no produto e cadastre as faixas. |

## 4. Estoque

| Pendência | Situação adotada |
|---|---|
| **Quantidades iniciais reais** | No banco **real**: vazio. Na **demonstração**: quantidades **fictícias de teste** (porte de distribuidora média, ~6.800 graus, documento `TESTE-ESTOQUE`). Substitua pela contagem real em **Estoque › Lote (planilha)**. |
| **Estoque mínimo** e **nível recomendado reais** | Na demonstração: mínimo ≈ 30% do recomendado por grau e indicativo padrão de 2/4 por produto (3/10 para acessórios), **apenas para teste**. Ajuste em Lote (planilha), Níveis e regras ou Saldos › Níveis. |
| **Regra de venda acima do estoque** | **Avisar e pedir confirmação** (porque o estoque começa vazio). Pode ser mudada para bloquear, geral ou por produto. |

## 5. Clientes e análise

| Pendência | Situação adotada |
|---|---|
| **Cadastro de clientes** (códigos, CNPJ, responsáveis) | Nenhum cliente real foi criado. |
| **Níveis de classificação de valor** | O briefing cita faixas que se sobrepõem e deixam lacunas, e os valores não estavam nos anexos. **Nenhum nível configurado**: o sistema não classifica até o administrador definir os mínimos. |
| Prazo de inatividade | 2 meses (do briefing), configurável. |

## 6. Embalagens

Não há fotos das embalagens reais nos anexos. **Todos os produtos usam uma ilustração provisória** (marcada como tal), gerada só com nome, código, índice e categoria. Envie a foto real em Produtos › produto › "Enviar foto da embalagem real".

## 7. Decisões operacionais a confirmar

- Se o **cliente pode cancelar** pedidos do site só enquanto "Recebido" (adotado) ou também depois.
- Se pedidos do site devem ser **pagos antes da separação** (hoje a separação não exige pagamento; a conclusão exige quitação).
