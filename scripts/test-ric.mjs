// Exercita a lógica pura do RIC (lib/ric.ts), a exportação da
// planilha (lib/ric-exportacao.ts + lib/xlsx.ts) e o seed demo, sem
// navegador e sem Supabase.
// Uso: npm run test:ric
// Do arquivo histórico restou só o link do Drive (Materiais RIC):
// formulários e planilhas externas saíram do fluxo por decisão do
// Marcelo, e a planilha passou a ser exportada pelo sistema. A URL
// restante é conferida caractere a caractere contra o inventário
// (~/workspace/calango-hub-brief/REPOSITORIO-IDEIAS-RIC.md) quando ele
// existe; fora deste workspace, confere só o formato.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'ric-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const ric = await loadTs('lib/ric.ts', 'ric.mjs');
const ricExport = await loadTs('lib/ric-exportacao.ts', 'ric-exportacao.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- Arquivo histórico: só o Drive -----------------------------------------
const urls = Object.values(ric.RIC_URLS);
check('só resta a URL do Drive, como arquivo histórico', () => {
  assert.deepEqual(urls, [
    'https://drive.google.com/drive/folders/1NNovgWxB7PLdoWn7ZlHnxzn-zIwhd5P5?usp=drive_link',
  ]);
});
check('botão único do arquivo histórico, com o rótulo exato', () => {
  assert.deepEqual(ric.RIC_BUTTONS.map((b) => b.label), ['Materiais RIC']);
  assert.equal(ric.RIC_BUTTONS[0].href, ric.RIC_URLS.materiais);
  assert.equal(ric.RIC_FORMS, undefined);
  assert.equal(ric.RIC_SEASON_LABEL, undefined);
  assert.equal(ric.RIC_FLOW_STEPS.length, 5);
  assert.deepEqual(ric.RIC_CHANGE_TYPES, [
    'carro', 'oficina', 'processo_gestao', 'conhecimento',
    'pessoas_regras', 'comunidade',
  ]);
  assert.deepEqual(ric.RIC_BENEFITS, [
    'performance', 'custo', 'qualidade', 'tempo', 'formacao',
    'visibilidade',
  ]);
  assert.equal(ric.RIC_BENEFIT_MAX, 2);
  assert.deepEqual(ric.RIC_IMPACTS, ric.RIC_BENEFITS);
});
const inventoryPath = join(root, '..', 'calango-hub-brief', 'REPOSITORIO-IDEIAS-RIC.md');
if (existsSync(inventoryPath)) {
  check('URL do Drive idêntica à do inventário, caractere a caractere', () => {
    const inventory = readFileSync(inventoryPath, 'utf8');
    const found = [...inventory.matchAll(/https:\/\/(?:docs|drive)\.google\.com\/[^\s)]+/g)]
      .map((m) => m[0]);
    // O inventário guarda os destinos antigos; o site mostra só o
    // Drive. As demais URLs saíram do fluxo de propósito.
    assert.ok(found.includes(urls[0]), 'Materiais RIC fora do inventário');
  });
} else {
  console.log('aviso - inventário não encontrado; URLs conferidas só por formato');
}

// --- Velha derivada (30 dias em Em espera) ---------------------------------
const day = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-23T12:00:00Z');
const waiting = (days) => ({
  status: 'em_espera',
  waiting_since: new Date(now.getTime() - days * day).toISOString(),
  created_at: new Date(now.getTime() - days * day).toISOString(),
});
check('29 dias em espera ainda é Em espera; 30 dias vira Velha', () => {
  assert.equal(ric.effectiveRicStatus(waiting(29), now), 'em_espera');
  assert.equal(ric.effectiveRicStatus(waiting(30), now), 'velha');
  assert.equal(ric.effectiveRicStatus(waiting(45), now), 'velha');
  assert.equal(ric.ricWaitingDays(waiting(45), now), 45);
});
check('status gravados não são derivados', () => {
  for (const status of ['desenvolvimento', 'execucao', 'velha', 'implementada']) {
    assert.equal(
      ric.effectiveRicStatus({ ...waiting(90), status }, now), status);
  }
});

// --- Adoção -----------------------------------------------------------------
check('adoção registra adotante e move para Desenvolvimento', () => {
  const patch = ric.adoptRicIdeaPatch('  Maria Silva  ', 'lider', now);
  assert.deepEqual(patch, {
    status: 'desenvolvimento',
    adopter_id: null,
    adopter_name: 'Maria Silva',
    adopter_role: 'lider',
    adopted_at: now.toISOString(),
  });
  assert.throws(() => ric.adoptRicIdeaPatch('   ', 'membro', now));
  assert.throws(() => ric.adoptRicIdeaPatch('Maria Silva', 'presidente', now));
});
check('quem pode adotar: espera/velha/desenvolvimento sem adotante', () => {
  assert.equal(ric.canAdoptRicIdea(waiting(3), now), true);
  assert.equal(ric.canAdoptRicIdea(waiting(45), now), true); // Velha derivada
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'desenvolvimento' }, now), true);
  assert.equal(ric.canAdoptRicIdea(
    { ...waiting(3), status: 'desenvolvimento', adopter_name: 'Alguém' }, now), false);
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'execucao' }, now), false);
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'implementada' }, now), false);
});

// --- Implementadas separadas + numeração ------------------------------------
check('Implementadas separadas da lista ativa', () => {
  const ideas = [
    { ...waiting(1) }, { ...waiting(40) },
    { ...waiting(90), status: 'implementada' },
  ];
  const { active, implemented } = ric.splitRicIdeas(ideas, now);
  assert.equal(active.length, 2);
  assert.equal(implemented.length, 1);
});
check('numeração sequencial do Nº do RIC', () => {
  assert.equal(ric.nextRicNumber([]), 1);
  assert.equal(ric.nextRicNumber([{ ric_number: 1 }, { ric_number: 6 }, {}]), 7);
});

// --- Migração de status antigos ---------------------------------------------
check('mapeamento dos status genéricos antigos', () => {
  assert.equal(ric.mapLegacyIdeaStatus('nova'), 'em_espera');
  assert.equal(ric.mapLegacyIdeaStatus('em_analise'), 'desenvolvimento');
  assert.equal(ric.mapLegacyIdeaStatus('aprovada'), 'execucao');
  assert.equal(ric.mapLegacyIdeaStatus('arquivada'), 'velha');
  assert.equal(ric.mapLegacyIdeaStatus('execucao'), 'execucao');
});

// --- Seed demo ---------------------------------------------------------------
check('seed [DEMO]: cada status do RIC, Velha derivada e Nº sequencial', () => {
  const data = demo.buildDemoData();
  const statuses = new Set(data.ideas.map((i) => ric.effectiveRicStatus(i)));
  assert.deepEqual([...statuses].sort(), [
    'desenvolvimento', 'em_espera', 'execucao', 'implementada', 'velha',
  ]);
  const numbers = data.ideas.map((i) => i.ric_number).sort((a, b) => a - b);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  for (const idea of data.ideas) {
    assert.match(idea.title, /\[DEMO\]/);
    assert.ok(idea.author_name && idea.author_role, `autor nome/cargo: ${idea.title}`);
    assert.ok(ric.RIC_CHANGE_TYPES.includes(idea.change_type),
      `tipo da ideia: ${idea.title}`);
    assert.ok((idea.impact_categories ?? []).length > 0
      && idea.impact_categories.length <= ric.RIC_BENEFIT_MAX
      && idea.impact_categories.every((b) => ric.RIC_BENEFITS.includes(b)),
      `benefício esperado até 2: ${idea.title}`);
  }
  assert.ok(data.idea_events.length > 0);
  assert.ok(data.idea_attachments.length > 0);
  const velha = data.ideas.find((i) => ric.effectiveRicStatus(i) === 'velha');
  assert.equal(velha.status, 'em_espera'); // derivada, não gravada
  assert.ok(ric.ricWaitingDays(velha) >= 30);
  const { active, implemented } = ric.splitRicIdeas(data.ideas);
  assert.equal(implemented.length, 1);
  assert.equal(active.length, data.ideas.length - 1);
});


// --- R1+R2: aviso, checklist, transições e importação -----------------------
check('aviso de envelhecimento aos 25 dias, velha aos 30', () => {
  assert.equal(ric.ricAging(waiting(24), now), 'ok');
  assert.equal(ric.ricAging(waiting(25), now), 'aviso');
  assert.equal(ric.ricAging(waiting(29), now), 'aviso');
  assert.equal(ric.ricAging(waiting(30), now), 'velha');
  assert.equal(ric.ricAging({ ...waiting(90), status: 'desenvolvimento' }, now), 'ok');
});
check('transições guardadas do fluxo', () => {
  assert.equal(ric.canTransitionRic('em_espera', 'desenvolvimento'), true);
  assert.equal(ric.canTransitionRic('em_espera', 'execucao'), false);
  assert.equal(ric.canTransitionRic('desenvolvimento', 'execucao'), true);
  assert.equal(ric.canTransitionRic('desenvolvimento', 'rejeitada'), true);
  assert.equal(ric.canTransitionRic('implementada', 'em_espera'), false);
  assert.equal(ric.canTransitionRic('rejeitada', 'em_espera'), true);
});
check('checklist dos avaliadores a partir do template', () => {
  const idea = {
    id: 'i1', title: 'Teste', description: 'Descrição da ideia',
    status: 'desenvolvimento',
    change_type: 'processo_gestao', impact_categories: ['qualidade'],
    objective: 'Objetivo da rotina', action_steps: 'Responsável define o fluxo',
    next_steps: 'Seguir', assistance_needed: 'Nenhuma', estimated_cost: 0,
    implementation_date: '2027-01-10', presentation_event_id: 'e1',
    created_at: now.toISOString(),
  };
  const items = ric.ricChecklist(idea, [{ idea_id: 'i1', kind: 'apresentacao' }]);
  assert.equal(ric.ricChecklistReady(items), true);
  // Benefício cobrado na adoção e descrição obrigatória no checklist.
  const semBeneficio = ric.ricChecklist(
    { ...idea, impact_categories: [] }, []);
  assert.equal(semBeneficio.find((i) => i.key === 'beneficio').done, false);
  const semDescricao = ric.ricChecklist({ ...idea, description: ' ' }, []);
  assert.equal(semDescricao.find((i) => i.key === 'descricao').done, false);
  const missing = ric.ricChecklist({ ...idea, objective: '' }, []);
  assert.equal(missing.find((i) => i.key === 'objetivo').done, false);
  assert.equal(missing.find((i) => i.key === 'material').done, false);
});
check('checklist específico por tipo cobra o que a reunião pergunta', () => {
  const base = {
    id: 'i1', title: 'Teste', description: 'Descrição',
    status: 'desenvolvimento', impact_categories: ['qualidade'],
    objective: 'Objetivo', action_steps: 'Passo', next_steps: 'Seguir',
    assistance_needed: 'Nenhuma', estimated_cost: 10,
    implementation_date: '2027-01-10', presentation_event_id: 'e1',
    created_at: now.toISOString(),
  };
  const keysOf = (change_type, extra = {}) => ric.ricChecklist(
    { ...base, change_type, ...extra }, [])
    .filter((i) => i.key.includes('-')).map((i) => [i.key, i.done]);
  assert.deepEqual(keysOf('carro'), [
    ['carro-peso', false], ['carro-regulamento', false]]);
  assert.deepEqual(keysOf('carro', {
    action_steps: 'Pesar: peso de 2 kg, item do regulamento conferido',
  }), [['carro-peso', true], ['carro-regulamento', true]]);
  assert.deepEqual(keysOf('oficina', {
    objective: 'Segurança de uso com EPI, guardado na prateleira',
  }), [['oficina-seguranca', true], ['oficina-guardado', true]]);
  assert.deepEqual(keysOf('pessoas_regras', {
    objective: 'Capitania aprova e entra no estatuto',
  }), [['pessoas-aprova', true], ['pessoas-estatuto', true]]);
  assert.deepEqual(keysOf('comunidade', {
    objective: 'Custo por ação e autorização de uso de imagem',
  }), [['comunidade-custo', true], ['comunidade-imagem', true]]);
  assert.deepEqual(keysOf('conhecimento').map(([k]) => k),
    ['conhecimento-formato', 'conhecimento-publico']);
  assert.deepEqual(keysOf('processo_gestao').map(([k]) => k),
    ['processo-responsavel', 'processo-rotina']);
  // Sem tipo, nenhum item específico inventado.
  assert.deepEqual(keysOf(null), []);
});
check('responsável sugerido por tipo, sem atribuir sozinho', () => {
  assert.equal(ric.ricSuggestedOwner(
    { change_type: 'carro', subsystem_id: 'sub-freios' }, 'Freios').label,
    'Liderança de Freios');
  assert.match(ric.ricSuggestedOwner({ change_type: 'carro' }).detail,
    /falta declarar o subsistema/);
  assert.equal(ric.ricSuggestedOwner({ change_type: 'oficina' }).label,
    'Quem cuida da oficina');
  for (const tipo of ['processo_gestao', 'conhecimento', null]) {
    assert.equal(ric.ricSuggestedOwner({ change_type: tipo }).nucleoSlug,
      'qualidade-processos-gestao-conhecimento', String(tipo));
  }
  assert.equal(ric.ricSuggestedOwner(
    { change_type: 'pessoas_regras' }).nucleoSlug, 'recursos-humanos');
  assert.equal(ric.ricSuggestedOwner(
    { change_type: 'comunidade' }).nucleoSlug,
    'marketing-comunicacao-eventos');
});
check('relacionadas lidas dos dois lados do vínculo', () => {
  const ideas = [
    { id: 'a', related_idea_ids: ['b'] },
    { id: 'b', related_idea_ids: [] },
    { id: 'c', related_idea_ids: ['a'] },
    { id: 'd', related_idea_ids: [] },
  ];
  assert.deepEqual(ric.ricRelatedIdeas(ideas[0], ideas).map((i) => i.id),
    ['b', 'c']);
  assert.deepEqual(ric.ricRelatedIdeas(ideas[3], ideas), []);
});
check('importação da planilha com prévia e número preservado', () => {
  const rows = ric.parseRicImport([
    ['Nº', 'Título', 'Descrição', 'Data de criação', 'Nome do criador',
      'Cargo', 'Status', 'Desenvolvedor', 'Categoria', 'Impacto', 'Custo'],
    ['42', 'Organizar RIC por categorias', 'Texto', '01/10/2026',
      'Autora Teste', 'Líder', 'Desenvolvimento', 'Dev Teste',
      'Alteração/criação de ferramenta/dispositivo',
      'Qualidade, Organizacional, Marketing', 'R$ 1.250,50'],
    ['', 'Ideia sem número', '', '26/12/2026', 'Autor Teste', 'Membro',
      'em espera', '', 'Alteração/criação de design/projeto', '', ''],
    ['7', '', '', '', '', '', '', '', '', '', ''],
  ]);
  assert.equal(rows[0].ric_number, 42);
  // Nº 42 na planilha antiga era Ferramenta: vale a classificação
  // conferida do apêndice, não a conversão genérica para Oficina.
  assert.equal(rows[0].change_type, 'processo_gestao');
  // Benefício antigo convertido e cortado no teto de 2, na ordem
  // declarada: qualidade, organizacional vira tempo, marketing cai.
  assert.deepEqual(rows[0].impact_categories, ['qualidade', 'tempo']);
  assert.equal(rows[0].estimated_cost, 1250.5);
  assert.equal(rows[0].author_role, 'lider');
  assert.equal(rows[0].status, 'desenvolvimento');
  assert.equal(rows[1].ric_number, null);
  assert.equal(rows[1].change_type, 'carro');
  assert.ok(rows[1].import_key.startsWith('ric-sem-numero:'));
  assert.equal(rows[0].import_key, null);
  assert.ok(rows[2].error);
  assert.equal(ric.ricImportAction(rows[0], new Set([42])), 'atualizar');
  assert.equal(ric.ricImportAction(rows[0], new Set()), 'criar');
  assert.equal(ric.ricImportAction(rows[2], new Set()), 'erro');
  assert.equal(ric.ricImportAction(rows[1], new Set()), 'criar');
  assert.equal(
    ric.ricImportAction(rows[1], new Set(), new Set([rows[1].import_key])),
    'atualizar');
});

// --- T1: taxonomia, apêndice das 53 e vocabulário antigo -------------------
check('apêndice das 53: distribuição e tabela igual à migration 0071', () => {
  const entries = Object.entries(ric.RIC_CLASSIFICATION_53);
  assert.equal(entries.length, 53);
  const counts = {};
  for (const [, { next }] of entries) counts[next] = (counts[next] ?? 0) + 1;
  assert.deepEqual(counts, {
    processo_gestao: 12, pessoas_regras: 6, oficina: 15, carro: 11,
    conhecimento: 7, comunidade: 2,
  });
  // A migration aplica a mesma tabela pelo número oficial.
  const migration = readFileSync(join(
    root, 'supabase/migrations/0071_ric_taxonomia_tipos_beneficio.sql'),
    'utf8');
  const inSql = [...migration.matchAll(/\((\d+), '([a-z_]+)'\)/g)]
    .map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(inSql,
    entries.map(([n, { next }]) => [Number(n), next]));
  // Ideias sobre o próprio RIC classificadas, sem status tocado aqui.
  for (const n of [1, 16, 29, 42]) {
    assert.equal(ric.RIC_CLASSIFICATION_53[n].next, 'processo_gestao');
  }
  assert.ok(!migration.includes("status = 'implementada'"),
    'migration não marca implementada automaticamente');
});
check('importação aceita vocabulário antigo e novo, com politica sem acento', () => {
  const header = ['Nº', 'Título', 'Categoria', 'Benefício esperado'];
  const rows = ric.parseRicImport([header,
    ['60', 'A', 'Alteração/criação de politica/estatuto', 'Marketing'],
    ['61', 'B', 'Alteração/criação de design/projeto', 'Manufatura, Custo'],
    ['62', 'C', 'Comunidade', 'Visibilidade, Formação, Tempo'],
    ['63', 'D', 'Processo e gestão', 'Segurança'],
    ['64', 'E', 'Conhecimento', ''],
    ['65', 'F', 'Carro', 'Performance'],
    ['37', 'Torcida organizada', 'Alteração/criação de processo', ''],
    ['42', 'Organizar o RIC', 'Processo e gestão', ''],
    ['43', 'Manual', '', ''],
  ]);
  assert.deepEqual(rows.map((r) => r.change_type), [
    'pessoas_regras', 'carro', 'comunidade', 'processo_gestao',
    'conhecimento', 'carro', 'comunidade', 'processo_gestao',
    'conhecimento',
  ]);
  assert.deepEqual(rows.map((r) => r.impact_categories), [
    ['visibilidade'], ['custo'], ['visibilidade', 'formacao'], ['qualidade'],
    [], ['performance'], [], [], [],
  ]);
  // Tradução genérica do vocabulário antigo, fora das 53.
  assert.equal(ric.mapLegacyRicChangeType('ferramenta_dispositivo'), 'oficina');
  assert.equal(ric.mapLegacyRicBenefit('manufatura'), null);
  assert.deepEqual(ric.normalizeRicBenefits(
    ['marketing', 'organizacional', 'custo']), ['visibilidade', 'tempo']);
});

// --- Exportação da planilha no molde antigo --------------------------------
// Abre o .xlsx gerado como zip (método store), confere CRC de cada
// parte e lê as folhas em XML: é a prova de estrutura do arquivo,
// sem depender de biblioteca de planilha.
function unzipStore(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map();
  let offset = 0;
  const crcOf = (data) => {
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) {
        crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  while (view.getUint32(offset, true) === 0x04034b50) {
    const crc = view.getUint32(offset + 14, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 30, offset + 30 + nameLength));
    const dataStart = offset + 30 + nameLength + extraLength;
    const data = bytes.subarray(dataStart, dataStart + size);
    assert.equal(crcOf(data), crc, `CRC divergente em ${name}`);
    files.set(name, new TextDecoder().decode(data));
    offset = dataStart + size;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50,
    'diretório central do zip ausente');
  return files;
}

const unescapeXml = (value) => value
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Células de uma folha: mapa referência -> {style, text, number, formula}. */
function sheetCells(xml) {
  const cells = new Map();
  for (const match of xml.matchAll(
    /<c r="([A-Z]+\d+)" s="(\d+)"(?: t="inlineStr")?(?:\/>|>(.*?)<\/c>)/g)) {
    const [, ref, style, inner = ''] = match;
    const text = inner.match(/<t(?: xml:space="preserve")?>(.*?)<\/t>/s);
    const number = inner.match(/<v>(.*?)<\/v>/);
    const formula = inner.match(/<f>(.*?)<\/f>/);
    cells.set(ref, {
      style: Number(style),
      text: text ? unescapeXml(text[1]) : null,
      number: number ? Number(number[1]) : null,
      formula: formula ? unescapeXml(formula[1]) : null,
    });
  }
  return cells;
}

const exportNow = new Date('2026-12-27T15:00:00Z'); // 12h na Bahia
const exportIdeas = [
  {
    id: 'i1', ric_number: 1, title: 'Implementar (RIC)',
    description: 'Criar o repositório', status: 'implementada',
    author_name: 'Danilo Macedo', author_role: 'gerente',
    adopter_name: 'Danilo Macedo', adopter_role: 'gerente',
    adopted_at: '2026-09-02T15:00:00Z',
    change_type: 'processo_gestao', created_at: '2026-09-01T15:00:00Z',
  },
  {
    id: 'i2', ric_number: 2, title: '=HYPERLINK("https://exemplo.invalid")',
    description: '@somar tudo', status: 'em_espera',
    waiting_since: '2026-11-01T15:00:00Z',
    author_name: 'Autora Teste', author_role: 'lider',
    change_type: 'pessoas_regras', created_at: '2026-11-01T15:00:00Z',
  },
  {
    id: 'i3', ric_number: 3, title: 'Dobradora para olhais',
    description: 'Dobradora de chapa', status: 'desenvolvimento',
    author_name: 'Juliana Lisboa', author_role: 'gerente',
    adopter_name: 'Maria Teste', adopter_role: 'lider',
    adopted_at: '2026-12-20T15:00:00Z',
    change_type: 'oficina',
    created_at: '2026-12-10T15:00:00Z',
  },
  {
    id: 'i4', ric_number: 4, title: 'Novo subsistema',
    description: 'Dinâmica veicular', status: 'rejeitada',
    author_name: 'Milena Reis', author_role: 'membro',
    adopter_name: 'Milena Reis', adopter_role: 'gerente',
    adopted_at: '2026-11-15T15:00:00Z',
    change_type: 'pessoas_regras', created_at: '2026-10-01T15:00:00Z',
  },
  {
    id: 'i5', ric_number: 5, title: 'Ideia da madrugada',
    description: 'Criada às 23h30 na Bahia', status: 'em_espera',
    waiting_since: '2026-12-26T02:30:00Z',
    author_name: 'Autor Teste', author_role: 'capitao',
    change_type: 'processo_gestao', created_at: '2026-12-26T02:30:00Z',
  },
  {
    id: 'i6', ric_number: 6, title: 'Rejeitada sem evento',
    description: '', status: 'rejeitada',
    author_name: 'Autor Teste', author_role: 'trainee',
    change_type: 'processo_gestao', created_at: '2026-12-01T15:00:00Z',
  },
];
const exportEvents = [
  {
    id: 'e1', idea_id: 'i1', event_type: 'status', decision: null,
    detail: 'Status mudou de execucao para implementada.',
    created_at: '2026-10-16T15:00:00Z',
  },
  {
    id: 'e2', idea_id: 'i4', event_type: 'decisao', decision: 'rejeitada',
    detail: 'Rejeitada em reunião.', created_at: '2026-12-01T15:00:00Z',
  },
];
const exportOptions = {
  now: exportNow, seasonName: '2026.2', events: exportEvents,
};
const xlsxBytes = ricExport.buildRicExportXlsx(exportIdeas, exportOptions);
const xlsxFiles = unzipStore(xlsxBytes);
const sheetXmlOf = (index) => xlsxFiles.get(`xl/worksheets/sheet${index}.xml`);
const serialOf = (isoDate) => Math.round(
  (Date.parse(`${isoDate}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / day);

check('exportação: pacote OOXML válido com as cinco abas do molde', () => {
  assert.equal(xlsxBytes[0], 0x50); // P
  assert.equal(xlsxBytes[1], 0x4b); // K
  for (const part of [
    '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
    'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml',
    'xl/worksheets/sheet3.xml', 'xl/worksheets/sheet4.xml',
    'xl/worksheets/sheet5.xml',
  ]) assert.ok(xlsxFiles.has(part), `parte ausente: ${part}`);
  const names = [...xlsxFiles.get('xl/workbook.xml')
    .matchAll(/<sheet name="([^"]+)"/g)].map((m) => unescapeXml(m[1]));
  assert.deepEqual(names, [
    'RIC', 'Implementadas', 'Rejeitadas', 'Ideias submetidas',
    'Requisição de Desenvolvimento',
  ]);
  assert.equal(ricExport.ricExportFilename(exportOptions), 'RIC_2026.2.xlsx');
  assert.equal(
    ricExport.ricExportFilename({ now: exportNow }), 'RIC_2026-12-27.xlsx');
});

check('exportação: cabeçalhos exatos do molde, espaços incluídos', () => {
  const ricCells = sheetCells(sheetXmlOf(1));
  assert.deepEqual(
    ['A2', 'B2', 'C2', 'D2', 'E2', 'F2', 'G2', 'H2', 'I2']
      .map((ref) => ricCells.get(ref).text),
    [...ricExport.RIC_EXPORT_HEADERS.ric]);
  assert.match(ricCells.get('A1').text,
    /^RIC Repositório de ideias Calangotec +2026\.2$/);
  const implCells = sheetCells(sheetXmlOf(2));
  assert.deepEqual(
    ['A2', 'B2', 'C2', 'D2', 'E2', 'F2', 'G2', 'H2']
      .map((ref) => implCells.get(ref).text),
    [...ricExport.RIC_EXPORT_HEADERS.concluidas]);
  const submittedCells = sheetCells(sheetXmlOf(4));
  assert.deepEqual(
    ['A1', 'B1', 'C1', 'D1', 'E1', 'F1']
      .map((ref) => submittedCells.get(ref).text),
    [...ricExport.RIC_EXPORT_HEADERS.submetidas]);
  const requestCells = sheetCells(sheetXmlOf(5));
  assert.deepEqual(
    ['A1', 'B1', 'C1', 'D1'].map((ref) => requestCells.get(ref).text),
    [...ricExport.RIC_EXPORT_HEADERS.requisicao]);
  // Congelamento, mescla, filtro e validações do molde.
  assert.match(sheetXmlOf(1), /<pane ySplit="2"/);
  assert.match(sheetXmlOf(1), /<mergeCell ref="A1:I1"\/>/);
  assert.match(sheetXmlOf(1), /<autoFilter ref="A2:I5"\/>/);
  assert.match(sheetXmlOf(1),
    /Desenvolvimento,Velhas,Execução,em espera/);
  assert.match(sheetXmlOf(4), /<pane ySplit="1"/);
});

check('exportação: ideias nas abas certas, status e cargo da planilha', () => {
  const ricCells = sheetCells(sheetXmlOf(1));
  // Ativas por número: 2 (Velhas derivada), 3 e 5 (em espera).
  assert.deepEqual([ricCells.get('A3').number, ricCells.get('A4').number,
    ricCells.get('A5').number], [2, 3, 5]);
  assert.equal(ricCells.get('H3').text, 'Velhas');
  assert.equal(ricCells.get('H4').text, 'Desenvolvimento');
  assert.equal(ricCells.get('H5').text, 'em espera');
  assert.equal(ricCells.get('F3').text, 'Lider'); // sem acento, como o molde
  assert.equal(ricCells.get('F5').text, 'Capitão/Vice Capitão');
  assert.equal(ricCells.get('I4').text, 'Maria Teste'); // desenvolvedor
  const implCells = sheetCells(sheetXmlOf(2));
  assert.equal(implCells.get('A3').number, 1);
  assert.equal(implCells.get('E3').text, 'Danilo Macedo');
  assert.equal(implCells.get('H3').number, serialOf('2026-10-16'));
  const rejectedCells = sheetCells(sheetXmlOf(3));
  assert.deepEqual([rejectedCells.get('A3').number,
    rejectedCells.get('A4').number], [4, 6]);
  assert.equal(rejectedCells.get('H3').number, serialOf('2026-12-01'));
  // Sem evento de rejeição, a data fica em branco: nada inventado.
  assert.equal(rejectedCells.get('H4').number, null);
});

check('exportação: envelhecimento com a fórmula do molde e cache de hoje', () => {
  const ricCells = sheetCells(sheetXmlOf(1));
  assert.equal(ricCells.get('D3').number, serialOf('2026-11-01'));
  assert.equal(ricCells.get('G3').formula, 'IF(D3="","",TODAY()-D3)');
  assert.equal(ricCells.get('G3').number, 56); // 01/11 a 27/12
  assert.equal(ricExport.ricSheetAgingDays(
    '2026-11-01T15:00:00Z', exportNow), 56);
  // 02h30 UTC ainda é 23h30 do dia anterior na Bahia.
  assert.equal(ricCells.get('D5').number, serialOf('2026-12-25'));
  assert.equal(ricCells.get('G5').number, 2);
});

check('exportação: submetidas e requisição no molde dos formulários', () => {
  const submittedCells = sheetCells(sheetXmlOf(4));
  // Uma linha por ideia, em ordem de criação: 1, 4, 2, 6, 3, 5.
  assert.equal(submittedCells.get('B2').text, 'Implementar (RIC)');
  assert.equal(submittedCells.get('B7').text, 'Ideia da madrugada');
  assert.equal(submittedCells.get('E7').text, 'Capitão/Vice Capitão');
  assert.equal(submittedCells.get('F4').text,
    'Pessoas e regras'); // rótulo novo da taxonomia na exportação
  const stamp = submittedCells.get('A7').number;
  assert.equal(Math.floor(stamp), serialOf('2026-12-25'));
  assert.ok(Math.abs((stamp % 1) - 23.5 / 24) < 0.001, 'carimbo 23h30 Bahia');
  const requestCells = sheetCells(sheetXmlOf(5));
  // Adoções em ordem de carimbo: RIC 1, 4 e 3.
  assert.deepEqual([requestCells.get('D2').number,
    requestCells.get('D3').number, requestCells.get('D4').number], [1, 4, 3]);
  assert.equal(requestCells.get('B4').text, 'Maria Teste');
  assert.equal(requestCells.get('C4').text, 'Lider');
  assert.equal(requestCells.get('D5'), undefined);
});

check('exportação: antifórmula em texto, só o envelhecimento é fórmula', () => {
  const ricXml = sheetXmlOf(1);
  const ricCells = sheetCells(ricXml);
  const title = ricCells.get('B3');
  assert.equal(title.text, '=HYPERLINK("https://exemplo.invalid")');
  assert.equal(title.formula, null);
  // Estilo ímpar é o irmão com quotePrefix (marcador de texto).
  assert.equal(title.style % 2, 1);
  assert.equal(ricCells.get('C3').style % 2, 1);
  assert.match(xlsxFiles.get('xl/styles.xml'), /quotePrefix="1"/);
  for (const index of [1, 2, 3, 4, 5]) {
    for (const cell of sheetCells(sheetXmlOf(index)).values()) {
      if (cell.formula) {
        assert.match(cell.formula, /^IF\(D\d+="","",TODAY\(\)-D\d+\)$/);
      }
    }
  }
});

check('exportação: sem ideias, as cinco abas saem só com o molde', () => {
  const empty = unzipStore(ricExport.buildRicExportXlsx([], exportOptions));
  assert.equal(empty.size, xlsxFiles.size);
  const cells = sheetCells(empty.get('xl/worksheets/sheet1.xml'));
  assert.equal(cells.get('A2').text, 'Nº');
  assert.equal(cells.get('A3'), undefined);
});


// --- V1 a V4: página enxuta sem remover função -----------------------------
const colaboracao = readFileSync(
  join(root, 'components/modules/colaboracao.tsx'), 'utf8');
const ideias = colaboracao.slice(
  colaboracao.indexOf('export function IdeiasModule'),
  colaboracao.indexOf('const REMINDER_STATE_TONE'));
const paineis = readFileSync(
  join(root, 'components/modules/ric-paineis.tsx'), 'utf8');

check('V1: quatro indicadores, chips únicos e menu Planilha', () => {
  assert.deepEqual(ric.RIC_CHANGE_TYPE_SHORT_LABELS, {
    carro: 'Carro',
    oficina: 'Oficina',
    processo_gestao: 'Processo e gestão',
    conhecimento: 'Conhecimento',
    pessoas_regras: 'Pessoas e regras',
    comunidade: 'Comunidade',
  });
  for (const label of ['Todas as ativas', 'Implementadas (',
    'Rejeitadas (', 'Perto de virar Velha (', 'Na pauta (']) {
    assert.ok(ideias.includes(label), label);
  }
  assert.ok(ideias.includes('aria-label="Planilha do RIC"'));
  assert.ok(ideias.includes('Importar planilha'));
  assert.ok(ideias.includes('Exportar planilha'));
  assert.ok(!ideias.includes('Lista interna do RIC'));
  assert.ok(!ideias.includes('Filtrar por status do RIC'));
  assert.ok(!ideias.includes("label: 'Ativas'"));
  assert.ok(!ideias.includes("label: 'Implementadas'"));
  assert.ok(!ideias.includes('bg-calango px-2.5'));
});

check('V2: card enxuto, título clicável e menu de três pontos', () => {
  assert.ok(ideias.includes('line-clamp-2'));
  assert.ok(ideias.includes('impacts.slice(0, 2)'));
  assert.ok(ideias.includes('RIC_CHANGE_TYPE_SHORT_LABELS[idea.change_type]'));
  assert.ok(ideias.includes('Ações da ideia'));
  assert.ok(ideias.includes('Status (moderação)'));
  assert.ok(ideias.includes('Apoiar ({votes.length})'));
  assert.ok(ideias.includes('Adotar ideia'));
  assert.ok(!ideias.includes('>\n                      Detalhes'));
  assert.ok(!ideias.includes('Lightbulb'));
  assert.ok(!ideias.includes('borderTop:'));
});

check('V3: ordem, mais filtros e pauta em chip', () => {
  for (const label of ['Mais recentes', 'Mais apoiadas',
    'Perto de virar Velha', 'Número do RIC', 'Mais filtros',
    'Próxima apresentação:']) {
    assert.ok(ideias.includes(label), label);
  }
  assert.ok(!ideias.includes('Pauta de apresentação'));
  assert.ok(!ideias.includes('Fluxo de uso do RIC'));
  assert.ok(!ideias.includes('Arquivo histórico do RIC'));
});

check('V4: detalhe legível sem parede de formulário', () => {
  for (const label of ['Editar template', 'Template ainda não preenchido.',
    'Faltam:', 'Ver checklist completa', 'Anexar material',
    'Remarcar apresentação', 'Reunião e feedbacks',
    'Mostrar histórico completo', 'events.slice(0, 3)']) {
    assert.ok(paineis.includes(label), label);
  }
  assert.ok(!paineis.includes('disabled={!canEdit}'));
  assert.ok(!paineis.includes('Reservar apresentação\n            </h3>'));
});

check('Como funciona no topo, recolhível lembrado, e lista além dos cards', () => {
  // Topo da aba: antes dos indicadores e da lista, sem rodapé.
  const topo = ideias.indexOf('Como funciona o RIC');
  assert.ok(topo > 0 && topo < ideias.indexOf('IndicatorStrip'));
  assert.ok(topo < ideias.indexOf('Lista do RIC'));
  assert.ok(ideias.includes('Fonte única: submissão, adoção, apresentação e decisão'));
  assert.ok(ideias.includes('RIC_FLOW_STEPS.map'));
  assert.ok(ideias.includes('RIC_BUTTONS.map'));
  assert.ok(ideias.includes("calangoverso:ric-como-funciona"));
  assert.ok(ideias.includes('aria-expanded={flowOpen}'));
  // Passos coerentes com o processo atual.
  const bodies = ric.RIC_FLOW_STEPS.map((step) => step.body).join(' ');
  for (const trecho of ['tipo pelo que ela entrega', 'benefício esperado (até 2)',
    'custo estimado', '25 dias', '30', 'checklist dos avaliadores',
    'materiais da ideia', 'Calendário', 'menu Planilha',
    'arquivo histórico']) {
    assert.ok(bodies.includes(trecho), trecho);
  }
  // Lista no mesmo recorte: alternância lembrada, mesmas ações.
  assert.ok(ideias.includes('Visualização das propostas do RIC'));
  assert.ok(ideias.includes("calangoverso:ric-visualizacao"));
  assert.ok(ideias.includes("view === 'lista'"));
  assert.equal(ideias.split('ideaActions(idea, votes, mine)').length - 1, 2);
  assert.equal(ideias.split('ideaMenu(idea, status)').length - 1, 2);
  assert.equal(ideias.split('<HandHeart').length - 1, 1);
});

check('RIC compacto: guia aberto na primeira visita e lotes preservam o recorte inteiro', () => {
  assert.ok(ideias.includes('const [flowOpen, setFlowOpen] = useState(true)'));
  assert.ok(ideias.includes('const [visibleCount, setVisibleCount] = useState(12)'));
  assert.ok(ideias.includes('const visibleRows = rows.slice(0, visibleCount)'));
  assert.equal(ideias.split('visibleRows.map((idea)').length - 1, 2);
  assert.ok(ideias.includes('setVisibleCount(12);'));
  assert.ok(ideias.includes('[statusChip, subsystemFilter, changeTypeFilter, impactFilter, query, order]'));
  assert.ok(ideias.includes('count={`${rows.length}'));
  assert.ok(ideias.includes('setVisibleCount((count) => count + 12)'));
  assert.ok(ideias.includes('aria-live="polite"'));
});

check('L1 a L3: lista em grade de zonas fixas e card harmonizado', () => {
  const css = readFileSync(join(root, 'app/globals.css'), 'utf8');
  // L1: zonas fixas do arranjo A, estado separado da classificação,
  // trilho de ações, menu reservado e cabeçalho fino.
  for (const trecho of ['ric-lista-linha', 'ric-zona-numero',
    'ric-zona-ideia', 'ric-zona-classificacao', 'ric-zona-estado',
    'ric-zona-acoes', 'ric-zona-menu', 'ric-lista-cabecalho',
    'ric-lista-sem-menu']) {
    assert.ok(ideias.includes(trecho), trecho);
    assert.ok(css.includes('.' + trecho), trecho);
  }
  assert.ok(css.includes('container-type: inline-size'));
  assert.ok(css.includes('@container (min-width: 40rem)'));
  assert.ok(css.includes('@container (min-width: 48rem)'));
  assert.ok(css.includes('grid-template-columns: 4rem minmax(0, 1fr) 10.5rem 9.5rem 2.5rem'));
  // Ordem das zonas no DOM: ideia, classificação, estado, ações, menu.
  const linha = ideias.slice(ideias.indexOf('ric-lista-linha'));
  const ordem = ['ric-zona-numero', 'ric-zona-ideia',
    'ric-zona-classificacao', 'ric-zona-estado', 'ric-zona-acoes',
    'ric-zona-menu'].map((zona) => linha.indexOf(zona));
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
  // A lista antiga de quebra livre saiu.
  assert.ok(!ideias.includes('min-w-52 flex-1'));
  // L2: reorganização declarada, ações lado a lado no estreito.
  assert.ok(css.includes('"numero estado menu"'));
  assert.ok(css.includes('repeat(2, minmax(0, 1fr))'));
  // Metadados em itens num lugar só, usados na lista e no card.
  assert.equal(ideias.split('ideaMeta(idea, status, checklistDone, checklist.length)').length - 1, 2);
  assert.ok(css.includes('.ric-meta-item'));
  assert.ok(ideias.includes('ric-meta-autor'));
  // L3: selo igual nos dois modos e rodapé do card em grade igual.
  assert.equal(ideias.split("Nº {idea.ric_number ?? 's/n'}").length - 1, 2);
  assert.ok(!ideias.includes('Nº do RIC {idea.ric_number'));
  assert.ok(ideias.includes('repeat(auto-fit,minmax(min(100%,9rem),1fr))'));
  // Impactos seguem fora da lista: só o card corta em dois com +n.
  assert.equal(ideias.split('impacts.slice(0, 2)').length - 1, 1);
});

// --- F1 a F3: formulário de ideia enxuto -----------------------------------
// Revisão do formulário: cortes de texto, tipo compacto em modal
// largo, opcionais agrupados e ações fixas, sem mudar regra nenhuma.

check('F1: aviso de ideia genérica só quando o título parece vago', () => {
  // Vazio não avisa: o placeholder ensina.
  assert.equal(ric.ricTitleLooksGeneric(''), false);
  assert.equal(ric.ricTitleLooksGeneric('   '), false);
  // Curto demais ou verbo vago sem entrega nomeada avisa.
  assert.equal(ric.ricTitleLooksGeneric('Melhorar capacitação'), true);
  assert.equal(ric.ricTitleLooksGeneric('Melhorar a capacitação'), true);
  assert.equal(ric.ricTitleLooksGeneric('Organizar oficina'), true);
  assert.equal(ric.ricTitleLooksGeneric('Nova bancada'), true);
  // Entrega concreta nomeada não avisa, mesmo começando com criação.
  assert.equal(ric.ricTitleLooksGeneric(
    'Criação de documento de capacitação padronizado por subsistema'), false);
  assert.equal(ric.ricTitleLooksGeneric('Chanfradora de tubos'), false);
  assert.equal(ric.ricTitleLooksGeneric(
    'Melhorar capacitação com documento padronizado por subsistema'), false);
  // O aviso no formulário é condicional, não permanente.
  assert.ok(ideias.includes('{genericTitle && ('));
  assert.ok(ideias.includes('Evite ideia genérica.'));
});

check('F1: pergunta guia uma vez só, benefício sem parágrafo, rodapé só na criação', () => {
  // Pergunta guia só no placeholder da descrição.
  assert.ok(ideias.includes('placeholder={selectedType'));
  assert.ok(ideias.includes('selectedType.guide'));
  assert.equal(ideias.split('?.guide').length - 1, 0);
  // Benefício: título com opcional e vagas do teto, sem o
  // parágrafo antigo. Significado curto de cada um mora em
  // RIC_BENEFIT_HINTS e aparece um de cada vez na linha do título.
  assert.ok(ideias.includes('Benefício esperado'));
  assert.ok(!ideias.includes('RIC_BENEFIT_HELP'));
  assert.ok(!ideias.includes('Sem marcação a ideia não some'));
  assert.equal(ric.RIC_BENEFIT_HINTS.qualidade,
    'Segurança e confiabilidade');
  assert.deepEqual(Object.keys(ric.RIC_BENEFIT_HINTS).sort(),
    [...ric.RIC_BENEFITS].sort());
  assert.ok(paineis.includes('hint: RIC_BENEFIT_HINTS[key]'));
  // Grade de três colunas no modal largo e duas no celular:
  // seis colunas partiam o nome no meio. Nome inteiro sem
  // quebra, visto no fluxo com vaga reservada, nunca absoluto
  // sobre a letra. Ícone por benefício e selecionado amarelo.
  assert.ok(ideias.includes('grid grid-cols-2 gap-1.5 sm:grid-cols-3'));
  assert.ok(!ideias.includes('sm:grid-cols-6'));
  assert.ok(ideias.includes(
    '<span className="whitespace-nowrap">{benefit.label}</span>'));
  assert.ok(!ideias.includes('absolute right-1 top-1'));
  assert.ok(ideias.includes('w-[13px] shrink-0'));
  assert.ok(ideias.includes('RIC_BENEFIT_ICONS'));
  assert.ok(ideias.includes('border-calango-dark bg-calango text-black'));
  // Teto explicado no gesto: terceiro botão clicável com
  // aria-disabled, nunca disabled mudo, e aviso na linha do título.
  assert.ok(ideias.includes('aria-disabled={full || undefined}'));
  assert.ok(!ideias.includes('disabled={full}'));
  assert.ok(ideias.includes('setBenefitCapNotice(true)'));
  assert.ok(ideias.includes('desmarque um para trocar'));
  // Rodapé de autor só na criação; o texto de edição saiu.
  assert.ok(ideias.includes("{editing === 'new' && ("));
  assert.ok(ideias.includes('A ideia nasce numerada e em espera'));
  assert.ok(!ideias.includes('Autor, cargo e status não mudam por aqui'));
  // Benefício continua visível fora da faixa de opcionais: a legenda
  // aparece antes da faixa no formulário.
  assert.ok(ideias.indexOf('Benefício esperado')
    < ideias.indexOf('Detalhes opcionais: subsistema, custo e links'));
});

check('F2: tipo compacto de uma linha em modal largo, definição só do selecionado', () => {
  assert.ok(ideias.includes(
    '<Modal open={editing !== null} onClose={() => setEditing(null)} wide'));
  assert.ok(ideias.includes('grid grid-cols-2 gap-1.5 sm:grid-cols-3'));
  // Botão de uma linha: ponto de cor sólido, nome, alvo de 40px,
  // aria-pressed e definição no título para quem passa o mouse.
  assert.ok(ideias.includes('type.dotCls'));
  assert.ok(ideias.includes('title={type.example}'));
  assert.ok(ideias.includes('flex min-h-10 items-center gap-1.5'));
  assert.ok(paineis.includes('RIC_TYPE_DOT_CLS'));
  // Definição e exemplo só do selecionado; sem seleção, a regra de
  // desempate curta. A linha descreve o grupo para leitor de tela.
  assert.ok(ideias.includes('aria-describedby={typeHelpId}'));
  assert.ok(ideias.includes('{selectedType.example}'));
  assert.ok(ideias.includes(': RIC_CHANGE_TYPE_HELP}'));
  assert.equal(ric.RIC_CHANGE_TYPE_HELP,
    'Na dúvida, escolha pelo que fica pronto quando a ideia termina, não pelo meio de fazer.');
  // O cartão antigo com exemplo dentro de cada botão saiu do
  // formulário (a grade de filtros da aba continua como estava).
  const formulario = ideias.slice(ideias.indexOf('Nova ideia no RIC'));
  assert.ok(!formulario.includes('lg:grid-cols-3'));
  assert.ok(!formulario.includes('type.pillCls'));
});

check('F3: opcionais agrupados com abertura automática e ações estáticas', () => {
  assert.ok(ideias.includes(
    'Detalhes opcionais: subsistema, custo e links'));
  assert.ok(ideias.includes('aria-expanded={detailsOpen}'));
  assert.ok(ideias.includes('aria-controls={detailsId}'));
  // Abre sozinha quando algo já vem preenchido ao abrir o formulário.
  assert.ok(ideias.includes('setDetailsOpen(Boolean(nextForm.subsystem_id'));
  assert.ok(ideias.includes('nextForm.estimated_cost.trim()'));
  assert.ok(ideias.includes('nextForm.cost_links.trim()'));
  // Recolhida na mão com valor dentro, o selo avisa que há preenchido.
  assert.ok(ideias.includes('!detailsOpen && detailsFilled'));
  // Subsistema, custo e links dentro da faixa, sem repetir opcional
  // em cada rótulo.
  const faixa = ideias.slice(
    ideias.indexOf('Detalhes opcionais: subsistema, custo e links'));
  for (const rotulo of ['label="Subsistema"', 'label="Custo estimado (R$)"',
    'label="Links do que precisa comprar"']) {
    assert.ok(faixa.includes(rotulo), rotulo);
  }
  assert.ok(!ideias.includes('label="Subsistema (opcional)"'));
  // Cancelar e Salvar estáticos no fim do formulário: o sticky
  // flutuava acima da base do painel e cobria os campos de baixo.
  assert.ok(!ideias.includes('sticky bottom'));
  assert.ok(ideias.includes(
    'flex justify-end gap-2 border-t border-neutral-200 pt-3'));
  assert.ok(ideias.includes(
    "similarIdeas.length > 0 ? 'Salvar mesmo assim' : 'Salvar'"));
  // Regras intactas: tipo obrigatório único, descrição obrigatória,
  // benefício com teto e aviso de ideia parecida continuam.
  assert.ok(ideias.includes('Escolha o tipo da ideia'));
  assert.ok(ideias.includes('Descreva a ideia respondendo à pergunta'));
  assert.ok(ideias.includes('Já existe ideia parecida ativa.'));
  assert.equal(ric.RIC_BENEFIT_MAX, 2);
});

console.log(`\n${passed} verificações do RIC passaram.`);
