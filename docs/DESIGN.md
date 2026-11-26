# OptiPrime — Direção visual "Precisão cinematográfica"

Referências de princípio (não de cópia): **Apple** (blocos pretos absolutos, título grande e justo, um produto por cena, respiro amplo, navegação translúcida fina, texto que se revela com a rolagem) e **ZEISS** (rigor técnico, réguas finas, números e especificações como protagonistas, grade de graus mostrada como gráfico). A marca OptiPrime entra com o **vermelho do arco da logo**, usado com parcimônia.

## Tokens
| Token | Escuro (padrão) | Claro |
|---|---|---|
| Fundo de cena | `#000000` | `#ffffff` |
| Fundo alternado | `#0b0b0d` | `#f5f5f7` |
| Superfície | `#161618` | `#ffffff` |
| Texto | `#f5f5f7` | `#1d1d1f` |
| Texto secundário | `#a1a1a6` | `#6e6e73` |
| Régua (hairline) | `rgba(255,255,255,.12)` | `rgba(0,0,0,.1)` |
| Acento | `#e0242f` (arco da logo) | `#c4141f` |

- **Tipografia:** fonte do sistema (SF Pro no Mac/iOS, Segoe UI Variable no Windows), sem fonte externa (CSP e desempenho). Display: 600, tracking −0,035em, até 6rem. Rótulos: caixa alta espaçada, eco do "LENTES & EQUIPAMENTOS ÓPTICOS" da logo. Números tabulares.
- **Raio:** 18 px em cartões de vitrine, 999 px em botões (pílula), 10 px em controles.
- **Sombra:** quase nenhuma; profundidade vem da luz das fotos e das réguas.
- **Imagens:** cenas fotorrealistas escuras com luz de recorte, uma só luz vermelha como assinatura (geradas no Magic Patterns e servidas localmente em WebP/JPEG, 800 e 1600 px).
- **Ícones:** traço fino de 1,6 px.

## Movimento
- Abertura: a lente surge do preto (1,6 s), o arco vermelho se desenha e o título entra em linhas, com 120 ms entre elas.
- Rolagem: o hero fica fixo enquanto a lente aproxima e o texto sai; a frase-manifesto acende palavra por palavra; as seções entram com fade + 24 px.
- Interações: 150–300 ms, ease-out. Paralaxe da lente com o cursor (até 12 px).
- `prefers-reduced-motion`: tudo estático e visível desde o início (o estado oculto só existe quando o movimento é permitido), sem passo automático. Com movimento, os passos de "Como funciona" têm botão Pausar e não são anunciados automaticamente pelo leitor de tela.

## Tom de voz
Executivo e direto. Frases curtas, fatos da tabela (índices, faixas de grau, linhas), sem promessas que a empresa não confirmou (nada de prazos de entrega ou números inventados).
