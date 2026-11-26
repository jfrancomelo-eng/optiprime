# OptiPrime — Sistema da loja e site de pedidos

> **Repositório:** https://github.com/jfrancomelo-eng/optiprime · Sistema com servidor (Node.js), então não roda no GitHub Pages: siga "Demonstração" abaixo para abrir no seu computador.

## Conceito

A OptiPrime é uma distribuidora de lentes que vende para óticas. O sistema junta, num só lugar, o que antes ficava em papel e planilha: **balcão de vendas, caixa, estoque, clientes e financeiro**. Além disso, tem um **site de pedidos** onde cada ótica cliente faz o pedido sozinha.

A decisão principal de desenho é a separação: o sistema interno e o site dos clientes usam o mesmo banco, mas rodam em servidores e portas diferentes. O site não tem nenhuma rota interna, então um cliente nunca chega no caixa ou no financeiro.

## Como é feito (base)

| Parte | Tecnologia |
|---|---|
| Servidor | Node.js 22.13+ puro, sem nenhuma dependência (`npm install` não é necessário) |
| Banco | SQLite embutido no Node (`node:sqlite`) |
| Senhas | scrypt (só o hash é gravado); sessões com token aleatório |
| Telas | HTML, CSS e JavaScript puros em `public/interno` (loja) e `public/site` (clientes) |
| Catálogo | Tabela Promocional OptiPrime 2026, preço por peça (1 lente) |
| Testes | `node --test` de ponta a ponta (pedidos, caixa, contas, estoque, site, segurança) |

## Perfis de acesso

CEO, gerente, vendedor, caixa e estoque. Cada perfil só vê as telas da sua função. O cliente (ótica) só entra pelo site de pedidos.


Sistema de vendas de balcão, caixa, estoque, clientes e área financeira da OptiPrime, mais um **site de pedidos separado** para os clientes (óticas). Os dois se conectam ao mesmo banco, mas rodam em **portas e servidores diferentes**: o site não tem nenhuma rota interna, financeira ou administrativa.

- Sistema interno da loja: `http://127.0.0.1:3000`
- Site de pedidos dos clientes: `http://127.0.0.1:3001`

## Requisitos

- **Node.js 22.13 ou mais recente** (testado com Node 24). Não há dependências externas, então não é preciso rodar `npm install`. O sistema usa o SQLite, o scrypt e o servidor HTTP embutidos no Node.

## Primeiro uso (operação real)

```bash
cd optiprime
```

```bash
npm run setup
```

O `setup` cria o **primeiro CEO**. O responsável digita o usuário, o nome e a senha no terminal (a senha não aparece na tela) e só o hash scrypt é gravado. Veja [docs/RELATORIO.md › Credenciais](docs/RELATORIO.md#7-configuração-segura-das-credenciais-iniciais) para a alternativa por arquivo de segredo.

```bash
npm start
```

Depois disso, entre em `http://127.0.0.1:3000` com o usuário do CEO e siga o [tutorial](docs/TUTORIAL.md):
1. Revise **Pendências de dados** (o que os anexos não trazem).
2. Crie os usuários (vendedor, caixa, estoque, gerente).
3. Lance o **estoque inicial** e os mínimos.
4. Cadastre os clientes e libere o acesso ao site.

## Demonstração (dados fictícios, banco separado)

```bash
npm run demo
```

```bash
npm run start:demo
```

Para ter estoque nos testes: `npm run estoque-teste`. A demonstração usa `data/optiprime-demo.sqlite`, separado do banco real (`data/optiprime.sqlite`), e mostra a faixa **"AMBIENTE DE DEMONSTRAÇÃO"** nas duas interfaces. As senhas fictícias ficam só em `data/demo-credenciais.txt`. Para refazer do zero: `npm run demo -- --recriar`.

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | Sobe o sistema interno (3000) e o site (3001) com o banco real |
| `npm run setup` | Cria o primeiro CEO de forma segura |
| `npm run reset-senha -- <usuario>` | Recuperação de emergência: gera um código de uso único (1 h) |
| `npm run demo` / `npm run start:demo` | Cria e sobe a demonstração |
| `npm run estoque-teste` | Preenche a demonstração com estoque **fictício de teste** (mínimo e recomendado inclusos). `-- --remover` desfaz; `-- --real` aplica no banco real |
| `npm test` | Testes de ponta a ponta (pedidos, caixa, contas, estoque, site, segurança) |

Variáveis opcionais: `OPTIPRIME_PORTA_LOJA`, `OPTIPRIME_PORTA_SITE`, `OPTIPRIME_HOST` (padrão `127.0.0.1`), `OPTIPRIME_DB` (caminho do banco), `OPTIPRIME_HTTPS=1` (cookies `Secure`, use atrás de um proxy HTTPS) e `OPTIPRIME_LOG=0` (desliga o log de requisições).

## Documentação

- [Tutorial por perfil e fluxos](docs/TUTORIAL.md)
- [Relatório de implementação, decisões, permissões e fórmulas](docs/RELATORIO.md)
- [Informações que faltam nos anexos](docs/PENDENCIAS.md)

## Estrutura

```
server/            servidor (Node, sem dependências)
  main.js          sobe os dois servidores
  internal-app.js  API do sistema interno (porta 3000)
  customer-app.js  API do site de pedidos (porta 3001)
  catalog-seed.js  catálogo transcrito dos anexos
  services/        pedidos, pagamentos, caixa, estoque, análises, pendências
public/interno/    interface do sistema interno
public/site/       interface do site de pedidos
public/shared/     tema, grade de graus, embalagens, utilitários
scripts/           setup, redefinição de senha, demonstração
tests/             testes de ponta a ponta
data/              bancos e imagens enviadas (fora do controle de versão)
```

**Backup:** copie a pasta `data/` com o sistema parado, ou use `sqlite3 data/optiprime.sqlite ".backup backup.sqlite"` com ele rodando.
