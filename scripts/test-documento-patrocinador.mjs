// Documento para patrocinador no papel timbrado: trava de valor
// por finance.view dentro do modelo, contato fora por construção,
// empresa sem plano, plano sem valor e sem contrapartidas
// declarados, contrapartidas unificadas com origem discreta,
// abertura com destaque, detalhe em linhas, indicadores em
// cartões, histórico em três linhas e template único (D1 a D3).
// Uso: npm run test:documento-patrocinador
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'documento-patrocinador-test-'));
prepararModulosPuros(root, tmp);
const d = await import(
  pathToFileURL(join(tmp, 'documento-patrocinador.mjs')).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const plan = {
  id: 'plan-ouro', slug: 'ouro', name: 'Ouro', sort_order: 3,
  color: '#D4AF37', contribution_description: 'Apoio forte',
  is_active: true, created_at: '',
};
const sponsor = {
  id: 'emp-1', name: 'Empresa Exemplo', segment: 'Indústria',
  stage: 'fechado', status: 'ativo', plan_id: 'plan-ouro',
  sponsorship_types: ['dinheiro', 'pecas'],
  starts_at: '2026-01-10', ends_at: '2026-12-10',
  renewal_at: '2026-11-01', owner_id: 'membro-secreto',
  notes: 'observacao-interna-secreta', created_at: '2026-01-01',
};
const contributions = [
  {
    id: 'c1', sponsor_id: 'emp-1', kind: 'financeiro',
    description: 'Verba da temporada', status: 'confirmado',
    counterparty_promised: 'Logo no carro',
    counterparty_status: 'pendente',
    counterparty_due_at: '2026-06-01', created_at: '',
  },
  {
    id: 'c2', sponsor_id: 'emp-1', kind: 'materiais',
    description: 'Peças de reposição', estimated_value: 7500,
    status: 'entregue', counterparty_status: 'nao_aplica',
    created_at: '',
  },
  {
    id: 'c3', sponsor_id: 'emp-1', kind: 'financeiro',
    description: 'Apoio cancelado', status: 'cancelado',
    counterparty_status: 'nao_aplica', created_at: '',
  },
  {
    id: 'c9', sponsor_id: 'outra', kind: 'financeiro',
    description: 'De outra empresa', status: 'entregue',
    counterparty_status: 'nao_aplica', created_at: '',
  },
];
const base = {
  sponsor,
  plans: [plan],
  planAmount: {
    id: 'pa1', plan_id: 'plan-ouro', expected_amount: 20000,
    created_at: '',
  },
  planCounterparties: [
    {
      id: 'pc1', plan_id: 'plan-ouro', title: 'Logo na carenagem',
      description: 'Lateral do carro', sort_order: 1,
      is_active: true, created_at: '',
    },
    {
      id: 'pc2', plan_id: 'plan-ouro', title: 'Item desativado',
      sort_order: 2, is_active: false, created_at: '',
    },
  ],
  checklist: [{
    id: 'ck1', sponsor_id: 'emp-1', plan_counterparty_id: 'pc1',
    title: 'Logo na carenagem', status: 'pendente',
    due_at: '2026-07-01', notes: 'nota-checklist-secreta',
    created_at: '',
  }],
  contributions,
  financialAmounts: [
    { id: 'v1', contribution_id: 'c1', amount: 15000, created_at: '' },
    { id: 'v3', contribution_id: 'c3', amount: 99999, created_at: '' },
    { id: 'v9', contribution_id: 'c9', amount: 88888, created_at: '' },
  ],
  issuedAt: '2026-12-28T12:00:00-03:00',
  achievements: {
    facts: [{ label: 'Competições disputadas', value: '12' }],
    history: [{
      competition: 'Baja SAE Brasil', year: 2025,
      prototype: 'Carro X', overall: '1º', events: 'Enduro 2º',
      awards: 'Sem premiação cadastrada', sourceUrl: null,
    }],
  },
};
const text = (doc) => JSON.stringify(doc);

check('com finance.view o valor entra nomeado pelo estado', () => {
  const doc = d.sponsorDocument({ ...base, financeView: true });
  const all = text(doc);
  assert.match(all, /Valor esperado do plano/);
  assert.match(all, /20\.000,00/);
  assert.match(all, /Valor financeiro confirmado: R\$\s?15\.000,00/);
  assert.match(all, /Valor estimado do apoio não financeiro/);
  assert.match(all, /7\.500,00/);
  // Cancelado e outra empresa ficam fora, cancelado declarado.
  assert.doesNotMatch(all, /99\.999|88\.888|Apoio cancelado|outra empresa/);
  assert.match(all, /1 apoio cancelado ficou fora/);
});

check('sem finance.view nenhum valor entra, mesmo lido', () => {
  const doc = d.sponsorDocument({ ...base, financeView: false });
  const all = text(doc);
  assert.doesNotMatch(all, /15\.000|20\.000|7\.500|R\$/);
  assert.doesNotMatch(all, /Valor esperado do plano/);
  // O resto do documento continua inteiro.
  assert.match(all, /Empresa Exemplo/);
  assert.match(all, /Logo no carro/);
});

check('contato e observação interna fora por construção', () => {
  const source = read('lib/documento-patrocinador.ts');
  assert.doesNotMatch(source, /SponsorContact|sponsor_contacts/);
  assert.doesNotMatch(source, /contact_name|contact_email|contact_phone/);
  const doc = d.sponsorDocument({ ...base, financeView: true });
  const all = text(doc);
  assert.doesNotMatch(all, /observacao-interna-secreta/);
  assert.doesNotMatch(all, /nota-checklist-secreta|membro-secreto/);
});

check('empresa sem plano declara e não inventa contrapartida', () => {
  const doc = d.sponsorDocument({
    ...base,
    financeView: true,
    sponsor: {
      ...sponsor, plan_id: null, segment: null,
      sponsorship_types: [], starts_at: null, ends_at: null,
      renewal_at: null,
    },
    planAmount: null,
    planCounterparties: [],
    checklist: [],
    contributions: [],
    financialAmounts: [],
  });
  const all = text(doc);
  assert.match(doc.subtitle, /Sem plano vinculado/);
  assert.match(all, /"label":"Segmento","value":"Não cadastrado"/);
  assert.match(all, /Tipos de apoio fornecidos","value":"Não cadastrados"/);
  assert.match(all, /Empresa sem plano vinculado e sem contrapartida/);
  assert.match(all, /Nenhum apoio registrado para esta empresa/);
  assert.doesNotMatch(all, /Valor esperado do plano/);
});

check('plano sem valor e sem contrapartidas aparece declarado', () => {
  const doc = d.sponsorDocument({
    ...base,
    financeView: true,
    planAmount: null,
    plans: [{ ...plan, contribution_description: null }],
    planCounterparties: [],
    checklist: [],
  });
  const all = text(doc);
  assert.match(
    all, /Valor esperado do plano","value":"Ainda não definido/);
  assert.match(
    all, /Nível de contribuição esperado do plano","value":"Ainda não/);
  assert.match(all, /Contrapartidas do plano ainda não definidas/);
  assert.match(all, /Nenhum item de checklist herdado/);
});

check('contrapartidas unificadas, item igual uma vez só', () => {
  const doc = d.sponsorDocument({ ...base, financeView: false });
  const section = doc.sections.find((s) => s.title === 'Contrapartidas');
  assert.equal(section.groups, undefined);
  // Catálogo e checklist têm o mesmo item: aparece uma vez, com o
  // estado mais avançado e as duas origens na marca discreta.
  const logo = section.counterparties.filter(
    (item) => item.title === 'Logo na carenagem');
  assert.equal(logo.length, 1);
  assert.equal(logo[0].detail, 'Lateral do carro');
  assert.match(logo[0].status, /Pendente, prazo 01\/07\/2026/);
  assert.equal(logo[0].origin, 'plano · checklist');
  assert.doesNotMatch(text(section), /Item desativado/);
  const promised = section.counterparties.find(
    (item) => item.title === 'Logo no carro');
  assert.equal(promised.origin, 'apoio');
  assert.match(promised.status, /Prometida, pendente/);
  assert.match(promised.detail, /apoio de financeiro/);
});

check('abertura com destaque e detalhe do apoio em linhas', () => {
  const doc = d.sponsorDocument({ ...base, financeView: true });
  assert.equal(doc.opening.strong, 'Empresa Exemplo');
  assert.match(doc.opening.text, /é parceira da CalangoTec Baja no Plano Ouro/);
  assert.match(doc.opening.text, /de 10\/01\/2026 a 10\/12\/2026/);
  const apoio = doc.sections.find((s) => s.title === 'Apoio registrado');
  const lines = apoio.table.rows[0][1];
  assert.equal(lines[0].text, 'Verba da temporada');
  assert.match(lines[1].text,
    /Valor financeiro confirmado: R\$\s?15\.000,00\./);
  assert.equal(lines[1].strong, true);
  // Sem finance.view a linha de valor nem existe.
  const semValor = d.sponsorDocument({ ...base, financeView: false });
  const apoioSem = semValor.sections.find(
    (s) => s.title === 'Apoio registrado');
  assert.doesNotMatch(text(apoioSem), /R\$/);
  // Status em negociação não vira parceria ativa na frase.
  const negociando = d.sponsorDocument({
    ...base, financeView: false,
    sponsor: { ...sponsor, status: 'negociacao' },
  });
  assert.match(negociando.opening.text, /em negociação de parceria/);
});

check('título, emissão, arquivo e conquistas reaproveitadas', () => {
  const doc = d.sponsorDocument({ ...base, financeView: false });
  assert.equal(doc.title, 'Empresa Exemplo');
  assert.match(doc.subtitle, /Plano Ouro/);
  assert.equal(doc.issuedLabel, 'Emitido em 28/12/2026');
  assert.equal(
    doc.fileName,
    'calangotec-documento-patrocinador-empresa-exemplo-2026-12-28');
  const conquistas = doc.sections.find(
    (s) => s.title === 'Conquistas da equipe');
  assert.deepEqual(conquistas.highlights,
    [{ label: 'Competições disputadas', value: '12' }]);
  assert.equal(conquistas.table, undefined);
  assert.match(conquistas.history[0].title, /2025 · Baja SAE Brasil/);
  assert.match(conquistas.history[0].result, /Colocação geral: 1º/);
  assert.match(conquistas.history[0].awards, /Premiações:/);
  // Fechamento com slogan e contato, sem regra de sistema.
  assert.match(doc.closing.slogan, /Toda equipe tem uma história/);
  assert.match(doc.closing.contact, /calangotecbaja@gmail\.com/);
  assert.doesNotMatch(text(doc), /Campo sem cadastro aparece/);
});

check('template único: timbrado, print e porta única no cartão', () => {
  const css = read('app/globals.css');
  for (const needle of [
    '@page', 'size: A4 portrait', 'margin: 0',
    'print-color-adjust: exact', '#1C1C1C',
    '#FFC20E', 'table-header-group', 'table-footer-group',
    '.doc-sheet-table', 'transform-origin: top left',
    '.doc-highlights', '.doc-history-item', 'orphans: 2',
    'break-inside: avoid', '.doc-cover-compact',
    'width: 210mm', 'min-height: 297mm',
  ]) {
    assert.ok(css.includes(needle), `globals.css sem ${needle}`);
  }
  const sheet = read('components/modules/documento-patrocinador.tsx');
  for (const needle of [
    'logo-calangotec-baja.png', 'CalangoTec Baja SAE',
    'Universidade SENAI CIMATEC · Salvador - BA',
    'print-export sponsor-doc', 'document.title',
    'doc-opening', 'doc-counterparties', 'doc-history',
    'O PDF em tela é a via principal',
  ]) {
    assert.ok(sheet.includes(needle), `folha sem ${needle}`);
  }
  // Um amarelo só (D1) e losangos finos na escala da referência.
  assert.doesNotMatch(css + sheet, /#F5C518|#f5c518/);
  assert.match(sheet, /DiamondPolygon/);
  assert.doesNotMatch(sheet, /<pattern/);
  // Regressão da impressão real: timbrado fixo ou absoluto com
  // recorte SVG cobria a página e o conteúdo saía numa faixa.
  // Cabeçalho e rodapé moram no thead e tfoot da tabela da folha.
  assert.doesNotMatch(sheet, /<clipPath/);
  assert.match(sheet, /doc-sheet-table/);
  assert.match(sheet, /<thead>/);
  assert.match(sheet, /<tfoot>/);
  const printCss = css.split('@media print')[1] ?? '';
  assert.doesNotMatch(printCss, /position:\s*fixed/);
  assert.doesNotMatch(css, /height: 160mm|height: 50mm/);
  // Prévia escalada com largura já escalada, sem cortar a direita.
  assert.match(sheet, /width: sheetSize\.width \* scale/);
  assert.match(css, /\.doc-logo \{[\s\S]*?width: 28mm;/);
  const patrocinios = read('components/modules/patrocinios.tsx');
  assert.equal(
    patrocinios.split('Documento do patrocinador').length - 1, 1,
    'botão do documento deve ser porta única no cartão da empresa');
  assert.match(patrocinios, /financeView: access\.canSeeValue/);
  // Foto do protótipo atual só com capa cadastrada (D3).
  assert.match(patrocinios, /currentPrototype\(data, currentSeason\(data\)\)/);
  assert.match(patrocinios, /coverCompact/);
  const historia = read('components/modules/historia.tsx');
  assert.match(historia, /SponsorDocumentDialog/);
  assert.doesNotMatch(historia, /window\.print\(\)/);
});

console.log(`\n${passed} verificações do documento do patrocinador ok`);
