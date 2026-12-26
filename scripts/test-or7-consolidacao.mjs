// Operação Refinamento OR7, fatiamento e consolidação: arquivos
// grandes separados por responsabilidade com re-export compatível,
// confirmação padronizada sem window.confirm, download e formatação
// únicos, dynamic por aba nos hubs e código morto removido.
// Conferência estática de fonte, no padrão das outras suítes.
// Uso: npm run test:or7-consolidacao
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerFonteExpandida } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => lerFonteExpandida(root, rel);
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

function fontes(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return fontes(rel);
      return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
    });
}
const todas = [...fontes('app'), ...fontes('components'), ...fontes('lib')];
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

check('sem window.confirm: confirmação é o ConfirmModal único', () => {
  for (const rel of todas) {
    assert.ok(!texto(rel).includes('window.confirm('),
      `${rel} ainda usa window.confirm`);
  }
  assert.match(texto('components/ui.tsx'), /export function ConfirmModal/);
  assert.match(texto('components/ui.tsx'),
    /export function ConfirmDeleteModal[\s\S]{0,400}<ConfirmModal/);
  assert.ok(!texto('components/modules/projetos.tsx')
    .includes('function ConfirmModal('),
  'cópia local de Projetos removida');
});

check('download único em lib/download.ts', () => {
  const permitidos = new Set([
    'lib/download.ts',
    // Prévia de imagem e rasterização de SVG, não download.
    'components/modules/modelo-cad.tsx',
    'components/modules/mapa-dependencias.tsx',
    'lib/profile-photo.ts',
    'lib/cover-photo.ts',
  ]);
  for (const rel of todas) {
    if (permitidos.has(rel)) continue;
    assert.ok(!texto(rel).includes('createObjectURL'),
      `${rel} cria object URL fora do download único`);
    assert.ok(!/\.download =/.test(texto(rel)),
      `${rel} baixa arquivo fora do download único`);
  }
  assert.match(texto('lib/csv.ts'), /from '\.\/download'/);
});

check('formatação única em lib/format.ts', () => {
  for (const rel of todas) {
    if (rel === 'lib/format.ts') continue;
    assert.ok(!/toLocale(DateString|String)\('pt-BR'/.test(texto(rel)),
      `${rel} formata pt-BR fora de lib/format.ts`);
  }
});

check('hubs com dynamic por aba, sem import estático de módulo', () => {
  const paginas = fontes('app/(app)').filter((rel) => rel.endsWith('page.tsx'));
  assert.ok(paginas.length >= 13, 'páginas de hub presentes');
  for (const rel of paginas) {
    assert.ok(!/^import .* from '@\/components\/modules\//m.test(texto(rel)),
      `${rel} importa módulo estático`);
    assert.ok(texto(rel).includes('dynamic('),
      `${rel} sem dynamic por aba`);
  }
});

check('arquivos fatiados existem e o principal re-exporta', () => {
  const grupos = [
    ['components/modules/membros.tsx', [
      'components/modules/membros-paineis.tsx',
      'components/modules/membros-formulario.tsx',
      'components/modules/membros-exportacao.tsx',
    ]],
    ['components/modules/participacoes.tsx', [
      'components/modules/participacoes-base.tsx',
      'components/modules/participacoes-resumo.tsx',
      'components/modules/participacoes-editores.tsx',
    ]],
    ['components/modules/projetos.tsx', [
      'components/modules/projetos-acoes.tsx',
      'components/modules/projetos-tarefa-detalhe.tsx',
      'components/modules/projetos-formularios.tsx',
    ]],
    ['components/cali/cali-panels.tsx', [
      'components/cali/cali-memory-panel.tsx',
      'components/cali/cali-drafts-panel.tsx',
      'components/cali/cali-knowledge-panel.tsx',
      'components/cali/cali-control-panel.tsx',
    ]],
    ['lib/store.tsx', ['lib/store-tabelas.ts', 'lib/store-carga.ts']],
    ['lib/graph.ts', [
      'lib/graph-base.ts', 'lib/graph-montagem.ts', 'lib/graph-espera.ts',
      'lib/graph-analise.ts', 'lib/graph-layout.ts', 'lib/graph-entrada.ts',
    ]],
    ['lib/cali.ts', [
      'lib/cali-base.ts', 'lib/cali-ferramentas.ts',
      'lib/cali-escrita.ts', 'lib/cali-apresentacao.ts',
    ]],
    ['lib/members.ts', [
      'lib/members-validacao.ts', 'lib/members-diretorio.ts',
      'lib/members-exportacao.ts', 'lib/members-governanca.ts',
    ]],
  ];
  for (const [principal, partes] of grupos) {
    for (const parte of partes) {
      assert.ok(existsSync(join(root, parte)), `${parte} existe`);
      assert.ok(texto(principal).includes(parte.split('/').pop().replace(/\.tsx?$/, '')),
        `${principal} re-exporta ou importa ${parte}`);
    }
  }
});

check('código morto comprovado removido', () => {
  const mortos = [
    'errorCls', 'EVENT_SUGGESTIONS', 'POWERTRAIN_STORES_URL',
    'AiDraftRecord', 'MISSING_HIERARQUIA_MESSAGE', 'StatCard',
    'dateTimeCell', 'PrototypeAwardsLine', 'BestPositionsGrid',
  ];
  for (const rel of todas) {
    for (const nome of mortos) {
      assert.ok(!new RegExp(`\\b${nome}\\b`).test(texto(rel)),
        `${nome} voltou em ${rel}`);
    }
  }
});

check('documentação no estado real: esquema 0051, 63 permissões, 13 hubs', () => {
  assert.match(read('lib/platform-status.ts'), /SCHEMA_MIGRATION = '0053'/);
  for (const rel of ['README.md', 'docs/README.md', 'docs/arquitetura.md']) {
    assert.ok(!texto(rel).includes('0001–0047'),
      `${rel} ainda declara migrations até 0047`);
  }
  assert.match(texto('docs/migrations.md'), /0001–0054/);
  assert.match(texto('docs/permissoes-rbac.md'), /63 permissões/);
  assert.match(texto('docs/arquitetura.md'), /13 hubs/);
});

console.log(`\n${passed} verificações da OR7 passaram.`);
