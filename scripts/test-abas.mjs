// Reorganização das abas no padrão do dashboard (2026-12-24): conferência
// estática de que toda aba usa os componentes compartilhados
// (IndicatorStrip/SectionBlock/CompactEmpty/FilterBar de shared.tsx) e de
// que o estado vazio gigante não voltou. Não substitui o smoke visual.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerFonteExpandida } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
import assert from 'node:assert/strict';

let checks = 0;
const read = (p) => lerFonteExpandida(root, p);
const has = (file, needle) => {
  checks += 1;
  assert.ok(read(file).includes(needle), `${file} deveria conter ${needle}`);
};
const lacks = (file, needle) => {
  checks += 1;
  assert.ok(!read(file).includes(needle), `${file} não deveria conter ${needle}`);
};

// Componentes compartilhados existem e são exportados.
for (const name of ['IndicatorStrip', 'SectionBlock', 'CompactEmpty', 'FilterBar']) {
  has('components/modules/shared.tsx', `export function ${name}`);
}

// Cada arquivo de aba usa faixa de indicadores + bloco + vazio compacto.
const tabFiles = [
  'components/modules/central.tsx',
  'components/modules/colaboracao.tsx',
  'components/modules/projetos.tsx',
  'components/modules/engenharia.tsx',
  'components/modules/modelo-cad.tsx',
  'components/modules/recursos.tsx',
  'components/modules/equipe.tsx',
  'components/modules/membro-perfil.tsx',
  'components/modules/sistema.tsx',
  'components/cali/cali-panels.tsx',
];
for (const file of tabFiles) {
  has(file, 'IndicatorStrip');
  has(file, 'SectionBlock');
  has(file, 'CompactEmpty');
}
// Visões de projetos e conversa do CalangoGPT: bloco/vazio compacto
// (indicadores vivem no módulo pai).
has('components/modules/projetos-views.tsx', 'SectionBlock');
has('components/modules/projetos-views.tsx', 'CompactEmpty');
has('components/cali/cali-chat.tsx', 'CompactEmpty');
// Mapa: toque leve de propósito (canvas intocado) — indicadores + vazio.
has('components/modules/mapa-dependencias.tsx', 'IndicatorStrip');
has('components/modules/mapa-dependencias.tsx', 'CompactEmpty');
// Membros: diretório em cartões/tabela/organograma próprios — indicadores,
// filtros e vazio no padrão, sem forçar SectionBlock em volta das visões.
has('components/modules/membros.tsx', 'IndicatorStrip');
has('components/modules/membros.tsx', 'FilterBar');
has('components/modules/membros.tsx', 'CompactEmpty');

// Estado vazio compacto: sem o cartão gigante antigo (py-10 + mascote h-28).
lacks('components/ui.tsx', 'py-10');
lacks('components/ui.tsx', 'h-28');

// Selo COMPLETO/PARCIAL só em Administração › Status da Plataforma.
for (const file of tabFiles.filter((f) => !f.endsWith('sistema.tsx'))) {
  lacks(file, 'StatusBadge');
}

// C2, padrão de cabeçalho único nas abas do escopo desta frente
// (Início, Central, shared e shell são frentes paralelas). Leitura
// direta do arquivo, sem expansão de partes irmãs.
const headerFiles = [
  'components/modules/recursos.tsx',
  'components/modules/colaboracao.tsx',
  'components/modules/modelo-cad.tsx',
  'components/modules/projetos.tsx',
  'components/modules/sistema.tsx',
  'components/modules/equipe.tsx',
  'components/modules/engenharia.tsx',
  'components/modules/patrocinios.tsx',
  'components/modules/mapa-dependencias.tsx',
  'components/modules/membros.tsx',
  'components/cali/cali-chat.tsx',
  'components/cali/cali-control-panel.tsx',
  'components/cali/cali-drafts-panel.tsx',
  'components/cali/cali-knowledge-panel.tsx',
  'components/cali/cali-memory-panel.tsx',
];
const readRaw = (p) => readFileSync(join(root, p), 'utf8');
for (const file of headerFiles) {
  const source = readRaw(file);
  // AskCali fora do cabeçalho: assistente global é a porta contextual.
  checks += 1;
  assert.ok(!source.includes('AskCaliButton'), `${file}: AskCali no cabeçalho`);
  // Prop status morta removida de todos os chamadores do escopo.
  checks += 1;
  assert.ok(!/<PageHeader[^>]*\bstatus=/.test(source),
    `${file}: PageHeader com prop status`);
  // Título e regra vêm da fonte única (tabHeader), salvo exceções
  // declaradas: Nossa equipe (banner) e detalhe de registro.
  if (!file.endsWith('membros.tsx')) {
    checks += 1;
    assert.ok(source.includes('tabHeader('), `${file}: sem tabHeader`);
  }
  // Sem descrição estática no chamador: regra mora no nav. Exceção
  // declarada: slogan de Protótipos em engenharia.tsx.
  const staticDescriptions = source.match(/description="/g) ?? [];
  checks += 1;
  assert.equal(staticDescriptions.length,
    file.endsWith('engenharia.tsx') ? 1 : 0,
    `${file}: descrição estática fora da fonte única`);
}
// Títulos antigos divergentes não voltam.
for (const file of headerFiles) {
  for (const oldTitle of [
    'Projetos e atividades', 'Memória do CalangoGPT',
    'Base indexada (RAG)', 'CalangoGPT Control Center',
  ]) {
    checks += 1;
    assert.ok(!readRaw(file).includes(`title="${oldTitle}"`),
      `${file}: título antigo ${oldTitle}`);
  }
}
// Exceções declaradas presentes e nomeadas.
has('components/modules/engenharia.tsx',
  'Construir um Baja é nosso evento canônico');
has('components/modules/membros.tsx', 'variant="banner"');
has('components/modules/membros.tsx', 'exceção declarada de título');
has('components/cali/cali-chat.tsx', "tabHeader('cali', 'conversa')");
// Componente único: variantes, teto de título e escala fechada.
const ui = readRaw('components/ui.tsx');
for (const needle of [
  "variant?: 'padrao' | 'banner'", 'TYPE_SCALE',
  'clamp(1.5rem,5vw,1.875rem)', 'TYPE_SCALE.cartao', 'TYPE_SCALE.secao',
]) {
  checks += 1;
  assert.ok(ui.includes(needle), `ui.tsx deveria conter ${needle}`);
}
checks += 1;
assert.ok(!/status\?: ModuleStatus/.test(ui),
  'ui.tsx: prop status morta voltou ao PageHeader');

console.log(`test-abas: ${checks} verificações OK`);
