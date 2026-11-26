// Catálogo inicial transcrito dos anexos:
//  - "Tabela Promocional OptiPrime 2026.pdf" (nomes, faixas de grau, bases, adições e preços)
//  - Foto da "TABELA DE CÓDIGOS" (códigos internos)
// Regras: nenhum código, grau ou preço foi inventado. Onde a fonte é ambígua ou ilegível,
// o campo fica vazio ou marcado como "a confirmar", e aparece na tela de Pendências.
import { nowIso } from './db.js';

const SRC_PDF_1 = 'Tabela Promocional 2026, pág. 1';
const SRC_PDF_2 = 'Tabela Promocional 2026, pág. 2';

export const CATEGORIES = [
  { slug: 'vs-acabada', name: 'Visão Simples Acabada', sort: 1 },
  { slug: 'mf-acabada', name: 'Multifocal Acabada 1.56', sort: 2 },
  { slug: 'bloco-vs', name: 'Blocos Visão Simples', sort: 3 },
  { slug: 'mf-bloco-156', name: 'Multifocal Bloco 1.56', sort: 4 },
  { slug: 'mf-bloco-167', name: 'Multifocal Bloco 1.67', sort: 5 },
  { slug: 'bifocal', name: 'Blocos Bifocal', sort: 6 },
  { slug: 'produtos-opticos', name: 'Produtos Ópticos', sort: 7 },
];

const c = (reais) => Math.round(reais * 100);

// Linha de VS acabada: ESF de `eMax` a `eMin`, CIL de `cMax` a `cMin`.
const vs = (eMax, eMin, cMax, cMin, price, src) => ({ esf_max: eMax, esf_min: eMin, cil_max: cMax, cil_min: cMin, price_cents: c(price), source_text: src });
const mfa = (addMin, addMax, price, src) => ({ esf_max: 3, esf_min: 0, add_min: addMin, add_max: addMax, price_cents: c(price), source_text: src });
const blk = (bases, price, src) => ({ base_values: bases, price_cents: c(price), source_text: src });
const mfb = (bases, addMax, price, src) => ({ base_values: bases, add_min: 1, add_max: addMax, price_cents: c(price), source_text: src });

// Nota padrão para a coluna amarela (lentes acabadas) da foto de códigos: a foto está cortada
// e não é possível ligar com segurança cada código à sua descrição.
const ACAB_NOTE = 'Foto da tabela de códigos cortada na coluna das acabadas (códigos lidos: VI, VA, VF, VB, LB, PB, PP, MA, MI, FA, FB, M…). Não foi possível confirmar qual código corresponde a este produto.';

export const PRODUCTS = [
  // ---------------- Visão simples acabada ----------------
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "VS AR".',
    name: 'VS Acabada AR 1.56', cat: 'vs-acabada', lens_index: '1.56', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      vs(6, -6, 0, -2, 9.99, 'ESF: +600 A -600 | CIL 000 A -200'),
      vs(6, -6, -2.25, -4, 26.99, 'ESF: +600 A -600 | CIL 225 A -400'),
      vs(-6.25, -10, 0, -2, 29.99, 'ESF: -625 A -10.00 | CIL 000 A -2.00'),
      vs(-6.25, -10, -2.25, -4, 44.99, 'ESF: -625 A -10.00 | CIL -225 A -4.00'),
      vs(-6.25, -10, -4.25, -6, 49.99, 'ESF: -625 A -10.00 | CIL -425 A -6.00'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "BLUE".',
    name: 'VS Acabada OptiBlue AR Azul 1.56', cat: 'vs-acabada', lens_index: '1.56', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      vs(5, -6, 0, -2, 17.99, 'ESF: +500 A -600 | CIL 000 A -200'),
      vs(4, -4, -2.25, -4, 39.99, 'ESF: +400 A -400 | CIL -225 A -400'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "F.BLUE".',
    name: 'VS Acabada OptiBlue Foto AR Azul 1.56', cat: 'vs-acabada', lens_index: '1.56', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      vs(5, -6, 0, -2, 38.99, 'ESF: +500 A -600 | CIL 000 A -200'),
      vs(4, -4, -2.25, -4, 69.99, 'ESF: +400 A -400 | CIL -225 A -400'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "FOTO AR".',
    name: 'VS Acabada Foto AR 1.56 New', cat: 'vs-acabada', lens_index: '1.56', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      // A fonte diz apenas "CIL -200"; interpretado como 0.00 a -2.00 (a confirmar).
      vs(6, -6, 0, -2, 19.99, 'ESF: +600 A -600 | CIL -200 (interpretado como 0.00 a -2.00 — confirmar)'),
      vs(6, -6, -2.25, -4, 44.99, 'ESF: +600 A -600 | CIL -225 A -400'),
      vs(-6.25, -8, 0, -4, 54.99, 'ESF: -625 A -8,00 | CIL -000 A -400'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "POLI BLUE".',
    name: 'VS Acabada Poly OptiBlue AR Azul 1.59', cat: 'vs-acabada', lens_index: '1.59', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      vs(5, -6, 0, -2, 44.99, 'ESF: +500 A -600 | CIL 000 A -200'),
      vs(5, -6, -2.25, -4, 69.99, 'ESF: +500 A -600 | CIL -225 A -400'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "P.FOTO BLUE".',
    name: 'VS Acabada Poly OptiBlue Foto AR Azul 1.59', cat: 'vs-acabada', lens_index: '1.59', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      vs(5, -6, 0, -2, 149.99, 'ESF: +500 A -600 | CIL 000 A -200'),
      vs(5, -6, -2.25, -4, 179.99, 'ESF: +500 A -600 | CIL -225 A -400'),
    ],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "VS AR 1.67".',
    name: 'VS Acabada AR 1.67', cat: 'vs-acabada', lens_index: '1.67', dims: ['esf', 'cil'], src: SRC_PDF_1,
    tiers: [
      // A fonte diz "ESF: -600 15.00"; interpretado como -6.00 a -15.00 (a confirmar).
      vs(-6, -15, 0, -2, 99.99, 'ESF: -600 15.00 (interpretado como -6.00 a -15.00 — confirmar) | CIL 000 A -200'),
    ],
  },

  // ---------------- Multifocal acabada 1.56 ----------------
  // A fonte diz "ADD +300" (valor único) para CR/AR/Foto/Foto AR; mantido literalmente: ADD +3.00.
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT INCOLOR".',
    name: 'Multifocal CR (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(3, 3, 22.99, 'ESF +000 A +300 | ADD +300')],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT AR AC".',
    name: 'Multifocal AR (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(3, 3, 29.99, 'ESF +000 A +300 | ADD +300')],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT FOTO AC".',
    name: 'Multifocal Foto (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(3, 3, 37.99, 'ESF +000 A +300 | ADD +300')],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT FOTO A…" (cortada).',
    name: 'Multifocal Foto AR (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(3, 3, 42.99, 'ESF +000 A +300 | ADD +300')],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT BLUE".',
    name: 'Multifocal OptiBlue AR (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(1, 3, 44.99, 'ESF +000 A +300 | ADD DE 100 A +300')],
  },
  {
    code: null, code_status: 'a_confirmar', code_note: ACAB_NOTE + ' Descrição na foto: "MULT F. BLUE".',
    name: 'Multifocal OptiBlue Foto AR (acabada)', cat: 'mf-acabada', lens_index: '1.56', dims: ['esf', 'add', 'side'], src: SRC_PDF_1,
    tiers: [mfa(1, 3, 59.99, 'ESF +000 A +300 | ADD DE 100 A +300')],
  },

  // ---------------- Blocos visão simples ----------------
  {
    code: 'B51', name: 'Bloco V.S Incolor 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2,
    code_note: 'Foto: "B51 BL VS INCOLOR".',
    tiers: [
      blk([0.5, 2], 19.00, 'BASE 0.50/2.00'),
      blk([4, 6, 8], 22.00, 'BASE 400/600/800'),
    ],
  },
  { code: 'B52', code_note: 'Foto: "B52 BL VS AR".', name: 'Bloco V.S AR 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 24.99, 'BASE 050/200/400/600/800')] },
  { code: 'B53', code_note: 'Foto: "B53 BL VS FOTO".', name: 'Bloco V.S Foto 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 34.99, 'BASE 050/200/400/600/800')] },
  { code: 'B54', code_note: 'Foto: "B54 BL VS FOTO AR".', name: 'Bloco V.S Foto AR 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6], 39.99, 'BASE 050/200/400/600')] },
  { code: 'B59', code_note: 'Foto: "B59 BL BLUE".', name: 'Bloco V.S OptiBlue Filtro Azul AR 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 39.99, 'BASE 050/200/400/600/800')] },
  { code: 'B58', code_note: 'Foto: "B58 BL FT BLUE".', name: 'Bloco V.S OptiBlue Foto AR (Filtro Foto) 1.56', cat: 'bloco-vs', lens_index: '1.56', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 89.99, 'BASE 050/200/400/600/800')] },
  { code: 'B55', code_note: 'Foto: "B55 BL VS AR 1.67".', name: 'Bloco V.S AR 1.67', cat: 'bloco-vs', lens_index: '1.67', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 109.90, 'BASE 050/200/400/600/800')] },
  { code: 'B62', code_note: 'Foto: "B62 BL FOTO AR 1.67".', name: 'Bloco V.S Foto AR 1.67', cat: 'bloco-vs', lens_index: '1.67', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 219.99, 'BASE 050/200/400/600/800')] },
  { code: 'B61', code_note: 'Foto: "B61 BL BLUE 1.67".', name: 'Bloco V.S OptiBlue Filtro Azul AR 1.67', cat: 'bloco-vs', lens_index: '1.67', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 149.99, 'BASE 050/200/400/600/800')] },
  { code: 'B60', code_note: 'Foto: "B60 BL FOTO BLUE 167".', name: 'Bloco V.S OptiBlue Foto (Filtro Foto) AR 1.67', cat: 'bloco-vs', lens_index: '1.67', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 269.99, 'BASE 050/200/400/600/800')] },
  {
    code: null, code_status: 'sem_codigo', code_note: 'Produto presente na tabela de preços, mas sem código na foto da tabela de códigos.',
    name: 'Bloco V.S Incolor sem AR 1.74', cat: 'bloco-vs', lens_index: '1.74', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 250.00, 'BASE 050/200/400/600/800')],
  },
  { code: 'B56', code_note: 'Foto: "B56 BL VS AR 1.74".', name: 'Bloco V.S AR 1.74', cat: 'bloco-vs', lens_index: '1.74', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 315.00, 'BASE 050/200/400/600/800')] },
  {
    code: null, code_status: 'a_confirmar', code_note: 'Foto: "B?5 BL FT AR 1.74" — o código está parcialmente encoberto (provável B75). Confirmar antes de usar.',
    name: 'Bloco V.S Foto AR 1.74', cat: 'bloco-vs', lens_index: '1.74', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 510.00, 'BASE 050/200/400/600/800')],
  },
  { code: 'B74', code_note: 'Foto: "B74 BL BLUE 1.74".', name: 'Bloco V.S OptiBlue Filtro Azul AR 1.74', cat: 'bloco-vs', lens_index: '1.74', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 470.00, 'BASE 050/200/400/600/800')] },
  { code: 'B76', code_note: 'Foto: "B76 BLFT BLUE 1.74".', name: 'Bloco V.S OptiBlue Foto (Filtro Foto) AR 1.74', cat: 'bloco-vs', lens_index: '1.74', dims: ['base'], src: SRC_PDF_2, tiers: [blk([0.5, 2, 4, 6, 8], 600.00, 'BASE 050/200/400/600/800')] },

  // ---------------- Multifocal bloco 1.56 ----------------
  { code: 'MI0', code_note: 'Foto: "MI0 BL PROG INCOLOR".', name: 'Multifocal CR Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([2, 4, 6, 8], 3.5, 19.99, 'BASE 200/400/600/800 | ADD: 100 ATÉ 350')] },
  { code: 'MI1', code_note: 'Foto: "MI1 BL PROG AR".', name: 'Multifocal AR Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([2, 4, 6, 8], 3.5, 29.99, 'BASE 200/400/600/800 | ADD: 100 ATÉ 350')] },
  { code: 'MI2', code_note: 'Foto: "MI2 BL PROG FOTO".', name: 'Multifocal Foto Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([2, 4, 6, 8], 3.5, 25.99, 'BASE 200/400/600/800 | ADD: 100 ATÉ 350')] },
  {
    code: null, code_status: 'sem_codigo', code_note: 'Produto presente na tabela de preços, mas sem código na foto da tabela de códigos.',
    name: 'Multifocal New Foto Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([2, 4, 6, 8], 3.5, 35.99, 'BASE 200/400/600/800 | ADD: 100 ATÉ 350')],
  },
  { code: 'MI3', code_note: 'Foto: "MI3 BL PROG FOTO AR".', name: 'Multifocal Foto AR Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([2, 4, 6, 8], 3.5, 39.99, 'BASE 200/400/600/800 | ADD: 100 ATÉ 350')] },
  { code: 'MB1', code_note: 'Foto: "MB1 BL PROG BLUE".', name: 'Multifocal OptiBlue AR Azul Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([4, 6], 3.5, 39.99, 'BASE 400/600 | ADD: 100 ATÉ 350')] },
  { code: 'MB2', code_note: 'Foto: "MB2 BL PROG FT BLUE".', name: 'Multifocal OptiBlue Foto AR Azul Bloco 1.56', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([4, 6], 3.5, 69.99, 'BASE 400/600 | ADD: 100 ATÉ 350')] },
  { code: 'MO0', code_note: 'Foto: "MO0 NO LINE".', name: 'Multifocal Noline aco 20mm Bloco', cat: 'mf-bloco-156', lens_index: '1.56', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([4, 6], 3, 39.99, 'BASE 400/600 | ADD: 100 ATÉ 300')] },
  { code: 'ME0', code_note: 'Foto: "ME0 ESPACE".', name: 'Multifocal Espace CR39 aco 20mm Bloco', cat: 'mf-bloco-156', lens_index: 'CR39', dims: ['base', 'add', 'side'], src: SRC_PDF_1, tiers: [mfb([4, 6], 3, 39.99, 'BASE 400/600 | ADD: 100 ATÉ 300')] },

  // ---------------- Multifocal bloco 1.67 ----------------
  { code: 'MU0', code_note: 'Foto: "MU0 BL PROG AR 1.67".', name: 'Multifocal AR Bloco 1.67', cat: 'mf-bloco-167', lens_index: '1.67', dims: ['base', 'add', 'side'], src: SRC_PDF_2, tiers: [mfb([1, 4, 6], 3, 259.99, 'BASE 100/400/600 | ADD: 100 ATÉ 300')] },
  { code: 'MU1', code_note: 'Foto: "MU1 BL PROG BLUE 1.67".', name: 'Multifocal Filtro Azul Bloco 1.67', cat: 'mf-bloco-167', lens_index: '1.67', dims: ['base', 'add', 'side'], src: SRC_PDF_2, tiers: [mfb([1, 4, 6], 3, 319.99, 'BASE 100/400/600 | ADD: 100 ATÉ 300')] },

  // ---------------- Bifocal ----------------
  // A tabela só informa BASE para os bifocais (sem ADD nem lado). Mantido assim; ver Pendências.
  { code: 'DU0', code_note: 'Foto: "DU0 ULTEX INCOLOR".', name: 'Ultex CR', cat: 'bifocal', lens_index: null, dims: ['base'], src: SRC_PDF_2, tiers: [blk([4, 6], 26.90, 'BASE 400/600')] },
  { code: 'FP0', code_note: 'Foto: "FP0 BL BIOVIS INCOLOR".', name: 'Biovis CR', cat: 'bifocal', lens_index: null, dims: ['base'], src: SRC_PDF_2, tiers: [blk([4, 6], 25.00, 'BASE 400/600')] },
  {
    code: 'FP1', code_note: 'Foto: "FP1 BL VIOVIS FT AR" (lido como Biovis Foto AR).',
    name: 'Biovis Foto AR', cat: 'bifocal', lens_index: null, dims: ['base'], src: SRC_PDF_2,
    // A fonte diz "BASE 400/6"; interpretado como 4.00/6.00 (a confirmar).
    tiers: [blk([4, 6], 49.99, 'BASE 400/6 (interpretado como 4.00/6.00 — confirmar)')],
  },
  { code: 'PF5', code_note: 'Foto: "PF5 ULTEX FOTO".', name: 'Ultex Foto', cat: 'bifocal', lens_index: null, dims: ['base'], src: SRC_PDF_2, tiers: [blk([4, 6], 55.00, 'BASE 400/600')] },

  // ---------------- Produtos ópticos ----------------
  { code: '/0036', code_note: 'Foto: "/0036 REMOVEDOR…".', name: 'Removedor de Antirreflexo', cat: 'produtos-opticos', unit_kind: 'unidade', dims: [], src: SRC_PDF_2, tiers: [{ price_cents: c(60), source_text: 'REMOVEDOR DE ANTIREFLEXO' }] },
  {
    code: null, code_status: 'sem_codigo', code_note: 'Produto presente na tabela de preços, mas sem código identificável na foto.',
    name: 'Ativador para Fotossensível', cat: 'produtos-opticos', unit_kind: 'unidade', dims: [], src: SRC_PDF_2, tiers: [{ price_cents: c(75), source_text: 'ATIVADOR PARA FOTOSSENSÍVEL' }],
  },
  { code: '/0041', code_note: 'Foto: "/0041 CANET…".', name: 'Caneta Teste Filtro Azul', cat: 'produtos-opticos', unit_kind: 'unidade', dims: [], src: SRC_PDF_2, tiers: [{ price_cents: c(40), source_text: 'CANETA TESTE FILTRO AZUL' }] },
  {
    code: '/0060', status: 'rascunho', code_note: 'Foto: "/0060 CABIN…" — descrição parcialmente legível e item ausente da tabela de preços.',
    name: 'Item /0060 (descrição a confirmar)', cat: 'produtos-opticos', unit_kind: 'unidade', dims: [], src: 'Foto da tabela de códigos',
    tiers: [{ price_cents: null, source_text: 'Sem preço na tabela' }],
  },
];

export function seedCatalog(db) {
  const has = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  if (has > 0) return false;
  const now = nowIso();
  const catIds = {};
  for (const cat of CATEGORIES) {
    db.prepare('INSERT OR IGNORE INTO categories(slug, name, sort) VALUES (?, ?, ?)').run(cat.slug, cat.name, cat.sort);
    catIds[cat.slug] = db.prepare('SELECT id FROM categories WHERE slug = ?').get(cat.slug).id;
  }
  const insP = db.prepare(`INSERT INTO products(code, code_status, code_note, name, category_id, lens_index, specification,
    source_ref, unit_kind, dims, packaging_note, status, sort, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insT = db.prepare(`INSERT INTO price_tiers(product_id, label, is_extended, esf_min, esf_max, cil_min, cil_max,
    add_min, add_max, base_values, price_cents, source_text, sort, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  PRODUCTS.forEach((p, i) => {
    const spec = p.tiers.map((t) => t.source_text).join(' • ');
    const r = insP.run(
      p.code, p.code_status || 'confirmado', p.code_note || null, p.name, catIds[p.cat], p.lens_index || null, spec,
      p.src, p.unit_kind || 'lente', JSON.stringify(p.dims), 'Embalagem ilustrativa provisória — substituir pela embalagem real.',
      p.status || 'ativo', i + 1, now,
    );
    const pid = Number(r.lastInsertRowid);
    // Em VS acabada, a primeira linha é a grade regular e as demais são graus estendidos.
    const extendedApplies = p.cat === 'vs-acabada';
    p.tiers.forEach((t, j) => {
      const isExt = extendedApplies && j > 0 ? 1 : 0;
      const label = p.dims.length === 0 ? 'Único' : (isExt ? `Estendido ${j}` : (p.tiers.length > 1 && !extendedApplies ? `Faixa ${j + 1}` : 'Regular'));
      insT.run(pid, label, isExt, t.esf_min ?? null, t.esf_max ?? null, t.cil_min ?? null, t.cil_max ?? null,
        t.add_min ?? null, t.add_max ?? null, t.base_values ? JSON.stringify(t.base_values) : null,
        t.price_cents ?? null, t.source_text, j + 1, now);
    });
  });
  return true;
}

// ---------------- Revisões do catálogo ----------------
// Aplicadas uma única vez em cada banco (novo ou existente), registradas em settings.
// Revisão 1 (27/10/2026): o usuário confirmou que os códigos "sem BL" da foto são das lentes
// acabadas. Leitura linha a linha da foto ampliada: 9 códigos legíveis; FB provável; 3 encobertos.
const REVISOES = [
  {
    id: 'codigos-acabadas-2026-10-27',
    produtos: [
      ['VS Acabada AR 1.56', 'VI', 'confirmado', 'Foto: "VI — VS AR". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada AR 1.67', 'VA', 'confirmado', 'Foto: "VA — VS AR 1.67". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada Foto AR 1.56 New', 'VF', 'confirmado', 'Foto: "VF — FOTO AR". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada OptiBlue AR Azul 1.56', 'VB', 'confirmado', 'Foto: "VB — BLUE". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada OptiBlue Foto AR Azul 1.56', 'LB', 'confirmado', 'Foto: "LB — F BLUE". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada Poly OptiBlue AR Azul 1.59', 'PB', 'confirmado', 'Foto: "PB — POLI BLUE". Confirmado pelo usuário em 27/10/2026.'],
      ['VS Acabada Poly OptiBlue Foto AR Azul 1.59', 'PP', 'confirmado', 'Foto: "PP — P FOTO BLUE". Confirmado pelo usuário em 27/10/2026.'],
      ['Multifocal CR (acabada)', 'MA', 'confirmado', 'Foto: "MA — MULT INCOLOR". Confirmado pelo usuário em 27/10/2026.'],
      ['Multifocal Foto (acabada)', 'FA', 'confirmado', 'Foto: "FA — MULT FOTO AC". Confirmado pelo usuário em 27/10/2026.'],
      ['Multifocal Foto AR (acabada)', 'FB', 'a_confirmar', 'Foto: "F? — MULT FOTO A…": a 2ª letra está borrada; leitura provável FB. Confirmar.'],
      ['Multifocal AR (acabada)', null, 'a_confirmar', 'Foto: "M? — MULT AR AC": a 2ª letra do código está encoberta. Confirmar.'],
      ['Multifocal OptiBlue AR (acabada)', null, 'a_confirmar', 'Foto: "M? — MULT BLUE": a 2ª letra do código está encoberta. Confirmar.'],
      ['Multifocal OptiBlue Foto AR (acabada)', null, 'a_confirmar', 'Foto: "M? — MULT F. BLUE": a 2ª letra do código está encoberta. Confirmar.'],
    ],
  },
  {
    // Revisão 2 (27/10/2026): códigos informados pelo usuário para as multifocais acabadas e
    // códigos novos definidos no sistema (seguindo as séries existentes) para os que faltavam.
    id: 'codigos-informados-e-novos-2026-10-27',
    produtos: [
      ['Multifocal AR (acabada)', 'MR', 'confirmado', 'Informado pelo usuário em 27/10/2026: "MR — mult AR acabada".'],
      ['Multifocal Foto AR (acabada)', 'FR', 'confirmado', 'Informado pelo usuário em 27/10/2026: "FR — mult foto AR acabada" (substitui a leitura provável FB).'],
      ['Multifocal OptiBlue AR (acabada)', 'MB', 'confirmado', 'Informado pelo usuário em 27/10/2026: "MB — mult blue".'],
      ['Multifocal OptiBlue Foto AR (acabada)', 'MFB', 'confirmado', 'Informado pelo usuário em 27/10/2026: "MFB — mult f. blue".'],
      ['Bloco V.S Foto AR 1.74', 'B75', 'confirmado', 'Código novo definido em 27/10/2026 (série 1.74: B74/B75/B76; coincide com o "B?5" da foto).'],
      ['Bloco V.S Incolor sem AR 1.74', 'B73', 'confirmado', 'Código novo definido em 27/10/2026 (série 1.74). Não constava na tabela de códigos.'],
      ['Multifocal New Foto Bloco 1.56', 'MI4', 'confirmado', 'Código novo definido em 27/10/2026 (série MI0–MI3). Não constava na tabela de códigos.'],
      ['Ativador para Fotossensível', '/0042', 'confirmado', 'Código novo definido em 27/10/2026 (série de produtos ópticos, após /0041). Não constava na tabela de códigos.'],
    ],
  },
];

export function applyCatalogRevisions(db) {
  const done = new Set(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'catalogo_revisoes'").get()?.value || '[]'));
  for (const rev of REVISOES) {
    if (done.has(rev.id)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [name, code, status, note] of rev.produtos) {
        const p = db.prepare('SELECT id, code, code_status FROM products WHERE name = ?').get(name);
        // Não sobrescreve um código confirmado diferente (ex.: definido por um administrador);
        // códigos "a confirmar" podem ser substituídos pela revisão.
        if (!p || (p.code && p.code !== code && p.code_status === 'confirmado')) continue;
        if (code && db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE AND id != ?').get(code, p.id)) continue;
        db.prepare('UPDATE products SET code = ?, code_status = ?, code_note = ?, updated_at = ? WHERE id = ?').run(code, status, note, nowIso(), p.id);
      }
      done.add(rev.id);
      db.prepare(`INSERT INTO settings(key, value, updated_at) VALUES ('catalogo_revisoes', ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(JSON.stringify([...done]), nowIso());
      db.prepare(`INSERT INTO audit_log(at, actor_type, actor_name, action, entity, details) VALUES (?, 'sistema', 'revisão do catálogo', 'catalogo_revisado', 'catalogo', ?)`)
        .run(nowIso(), JSON.stringify({ revisao: rev.id }));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
