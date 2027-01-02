// Apoio às suítes (OR7): transpila os módulos puros novos da lib
// (download, format e os submódulos de graph/cali/members) para o
// diretório temporário da suíte, sem importar. Sem isto, o loader de
// cada suíte, que transpila um arquivo por vez, não resolveria os
// imports relativos novos. Não é suíte: não entra no package.json
// nem no ci.yml.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const MODULOS = [
  'download', 'format', 'seasons', 'lembretes', 'types', 'permissions',
  'hierarquia', 'schedule', 'trajetoria', 'ric', 'xlsx', 'cronogramas',
  'projects', 'text', 'crud-form', 'collection-load', 'store-tabelas', 'escopo',
  'ric-exportacao',
  'graph-base', 'graph-montagem', 'graph-espera', 'graph-analise',
  'graph-layout', 'graph-entrada', 'graph-portas',
  'cali-base', 'cali-ferramentas', 'cali-escrita', 'cali-apresentacao',
  'cali-cobertura', 'cali-visual', 'mascote', 'lazy-collections',
  'members-validacao', 'members-diretorio', 'members-exportacao',
  'members-governanca', 'cad', 'regulamento', 'subsystem-pages',
  'birthdays', 'dashboard', 'patrocinios',
  'documento-patrocinador', 'mascote-prefs', 'contexto-tela', 'nav',
  'assinaturas', 'assinaturas-pdf', 'subsistema-secoes', 'acessos-equipe',
  'conta-oculta', 'formularios', 'publico', 'documentos-campos', 'formularios-adaptadores',
];

export function prepararModulosPuros(root, tmp) {
  for (const mod of MODULOS) {
    const rel = join(root, 'lib', `${mod}.ts`);
    if (!existsSync(rel)) continue;
    const source = readFileSync(rel, 'utf8')
      .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
      },
    });
    writeFileSync(join(tmp, `${mod}.mjs`), outputText);
  }
}

// OR7: arquivos fatiados por responsabilidade. Conferência estática
// de fonte lê o conjunto (arquivo principal + partes), com a mesma
// asserção de antes; só o endereço mudou.
const PARTES = {
  'components/modules/formularios.tsx': [
    'components/modules/formularios.tsx', 'lib/formularios-adaptadores.ts', 'lib/documentos-campos.ts',
  ],
  'components/modules/assinaturas.tsx': [
    'components/modules/assinaturas.tsx', 'components/modules/assinaturas-campos.tsx', 'lib/documentos-campos.ts',
  ],
  'components/modules/shared.tsx': [
    'components/modules/shared.tsx', 'lib/crud-form.ts',
  ],
  'components/modules/membros.tsx': [
    'components/modules/membros.tsx',
    'components/modules/membros-paineis.tsx',
    'components/modules/membros-formulario.tsx',
    'components/modules/membros-exportacao.tsx',
  ],
  'components/modules/projetos.tsx': [
    'components/modules/projetos.tsx',
    'components/modules/projetos-acoes.tsx',
    'components/modules/projetos-tarefa-detalhe.tsx',
    'components/modules/projetos-formularios.tsx',
    'components/modules/projetos-cronograma.tsx',
  ],
  'components/modules/participacoes.tsx': [
    'components/modules/participacoes.tsx',
    'components/modules/participacoes-base.tsx',
    'components/modules/participacoes-resumo.tsx',
    'components/modules/participacoes-editores.tsx',
  ],
  'components/cali/cali-panels.tsx': [
    'components/cali/cali-panels.tsx',
    'components/cali/cali-memory-panel.tsx',
    'components/cali/cali-drafts-panel.tsx',
    'components/cali/cali-knowledge-panel.tsx',
    'components/cali/cali-control-panel.tsx',
  ],
  'components/modules/mapa-dependencias.tsx': [
    'components/modules/mapa-dependencias.tsx',
    'components/modules/mapa-dependencias-base.tsx',
  ],
  'lib/store.tsx': [
    'lib/store.tsx', 'lib/store-tabelas.ts', 'lib/store-carga.ts',
  ],
  'lib/graph.ts': [
    'lib/graph.ts', 'lib/graph-base.ts', 'lib/graph-montagem.ts',
    'lib/graph-espera.ts', 'lib/graph-analise.ts',
    'lib/graph-layout.ts', 'lib/graph-entrada.ts', 'lib/graph-portas.ts',
  ],
  'lib/cali.ts': [
    'lib/cali.ts', 'lib/cali-base.ts', 'lib/cali-ferramentas.ts',
    'lib/cali-escrita.ts', 'lib/cali-apresentacao.ts',
    'lib/cali-cobertura.ts', 'lib/cali-visual.ts',
  ],
  'lib/members.ts': [
    'lib/members.ts', 'lib/members-validacao.ts',
    'lib/members-diretorio.ts', 'lib/members-exportacao.ts',
    'lib/members-governanca.ts',
  ],
};

export function lerFonteExpandida(root, rel) {
  const partes = PARTES[rel] ?? [rel];
  return partes
    .map((parte) => readFileSync(join(root, parte), 'utf8'))
    .join('\n');
}
