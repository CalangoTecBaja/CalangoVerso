// Exercita a lógica pura da navegação (lib/nav.ts + lib/permissions.ts +
// calendarItems de lib/schedule.ts): contagem 17 hubs/42 abas (R1 + Status + Patrocínios na Gestão + NAAB + Regulamento + Documentos e assinaturas + Formulários e pesquisas),
// ordem por frequência e grupos, fusões (Calendário em Início, Compras em
// Financeiro, Oficina+Ferramentas+Estoque), remoção das prévias do Em
// breve, aliases antigos, permissão por aba na matriz real de cargos,
// hub oculto, aba padrão/primeira permitida, breadcrumb, busca, barra
// mobile, rotas no filesystem, links internos e o espelho de redirects
// em next.config.js. Sem navegador e sem Supabase. Uso: npm run test:nav
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'nav-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const schedule = await loadTs('lib/schedule.ts', 'schedule.mjs');
const {
  HUBS, LEGACY_REDIRECTS, REMOVED_PREVIEW_DESTINATIONS, findHub, tabHref,
  permittedTabs, visibleHubs, hubEntryHref, resolveHubTab, findHubTab,
  searchableTabs, mobilePrimaryHubs, resolveLegacyHref,
  partitionOverflowTabs, prototypesForSeason, prototypeSelectionForSeason,
  tabHeader,
} = nav;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// Pessoa sintética por cargo, usando a matriz real de lib/permissions.ts.
const hasFor = (...roles) => {
  const set = hier.effectiveMemberPermissions({ status: 'ativo', roles });
  return (p) => set.has(p);
};
const hasMember = (member) => {
  const set = hier.effectiveMemberPermissions({ status: 'ativo', ...member });
  return (p) => set.has(p);
};
// Conjunto sintético de permissões (isola a regra por aba da matriz).
const hasOnly = (...permissions) => (p) => permissions.includes(p);
// Hierarquia H1+H2: administrador virou selo (capitania + selo vê tudo),
// conselheiro saiu (orientador é a consulta) e piloto virou função
// (membro + drivers.own da própria ficha, lib/hierarquia.ts).
const admin = (() => {
  const set = perms.memberPermissions(
    { status: 'ativo', roles: ['capitania'], is_system_admin: true });
  return (perm) => set.has(perm);
})();
const selo = hasMember({ roles: ['membro'], is_system_admin: true });
const vice = hasFor('vice-capitania');
const gerente = hasFor('gerente');
const membro = hasFor('membro');
const lider = hasFor('lider_subsistema');
const trainee = hasFor('trainee');
const conselheiro = hasFor('orientador');
const piloto = (() => {
  const set = perms.memberPermissions(
    { status: 'ativo', roles: ['membro'], is_pilot: true });
  set.add('drivers.own');
  return (perm) => set.has(perm);
})();
const orientador = hasFor('orientador');
const ninguem = () => false;

// --- Contagem e ordem: 15/33 -> 12/32 --------------------------------------
check('17 hubs na ordem de frequência aprovada, slugs e rotas únicos', () => {
  assert.equal(HUBS.length, 17);
  assert.equal(new Set(HUBS.map((h) => h.slug)).size, 17);
  assert.equal(new Set(HUBS.map((h) => h.href)).size, 17);
  assert.deepEqual(HUBS.map((h) => h.label), [
    'Início', 'Projetos', 'CalangoGPT', 'Repositório de Ideias (RIC)', 'Regulamento',
    'Documentos e assinaturas', 'Formulários e pesquisas',
    'Protótipos', 'Subsistemas', 'Engenharia', 'Oficina e estoque',
    'Financeiro', 'Patrocínios', 'Equipe', 'NAAB', 'Competições', 'Administração',
  ]);
  assert.deepEqual(HUBS.map((h) => h.href), [
    '/inicio', '/projetos', '/cali', '/ideias', '/regulamento',
    '/documentos-e-assinaturas', '/formularios-e-pesquisas', '/prototipos',
    '/subsistemas', '/engenharia', '/oficina-e-estoque', '/financeiro',
    '/patrocinios', '/equipe', '/naab', '/competicoes', '/administracao',
  ]);
});

check('grupos Dia a dia/Carro/Gestão contíguos na ordem', () => {
  assert.deepEqual(HUBS.map((h) => h.group), [
    'Dia a dia', 'Dia a dia', 'Dia a dia', 'Dia a dia', 'Dia a dia', 'Dia a dia',
    'Dia a dia',
    'Carro', 'Carro', 'Carro', 'Carro',
    'Gestão', 'Gestão', 'Gestão', 'Gestão', 'Gestão', 'Gestão',
  ]);
});

check('42 abas: mapa exato por hub, sem função perdida (OR6 fundiu Oficina e Ferramentas; NAAB, Assinaturas e Formulários entraram)', () => {
  const byHub = Object.fromEntries(HUBS.map((h) => [h.slug, h.tabs.map((t) => t.slug)]));
  assert.deepEqual(byHub, {
    inicio: ['dashboard', 'minhas-atividades', 'calendario', 'comunicados', 'lembretes'],
    projetos: ['projetos', 'mapa-dependencias'],
    cali: ['conversa', 'memoria', 'rascunhos', 'base-indexada', 'controle'],
    ideias: ['ideias'],
    regulamento: ['regulamento'],
    'documentos-assinaturas': ['para-assinar', 'meus-documentos', 'coletas', 'modelos'],
    'formularios-pesquisas': ['para-responder', 'meus-formularios', 'modelos'],
    prototipos: ['prototipos'],
    subsistemas: ['subsistemas'],
    engenharia: ['modelo-cad', 'documentacao', 'testes', 'conhecimento'],
    'oficina-estoque': ['oficina', 'estoque'],
    financeiro: ['financeiro', 'compras', 'patrocinios'],
    patrocinios: ['patrocinios'],
    equipe: ['membros', 'pilotos', 'processos-seletivos'],
    naab: ['naab'],
    competicoes: ['competicoes'],
    administracao: ['relatorios', 'configuracoes', 'administracao', 'status'],
  });
  assert.equal(HUBS.flatMap((h) => h.tabs).length, 42);
  for (const hub of HUBS) {
    assert.equal(new Set(hub.tabs.map((t) => t.slug)).size, hub.tabs.length, hub.slug);
    assert.ok(hub.tabs.some((t) => t.slug === hub.defaultTab), `defaultTab de ${hub.slug}`);
  }
});

check('C2: tabHeader é a fonte única de título e regra do cabeçalho', () => {
  // Título igual ao nome da aba, inclusive os renomeados da C2.
  assert.equal(tabHeader('projetos', 'projetos').title, 'Projetos');
  assert.equal(tabHeader('cali', 'conversa').title, 'Conversa');
  assert.equal(tabHeader('cali', 'memoria').title, 'Memória');
  assert.equal(tabHeader('cali', 'base-indexada').title, 'Base indexada');
  assert.equal(tabHeader('cali', 'controle').title, 'Control Center');
  assert.equal(tabHeader('ideias', 'ideias').title,
    'Repositório de Ideias (RIC)');
  // Os dois Patrocínios ganham sobrenome: Gestão cadastra, Financeiro
  // lê a verba (slug mantido nos dois).
  assert.equal(tabHeader('patrocinios', 'patrocinios').title, 'Patrocínios');
  assert.equal(tabHeader('financeiro', 'patrocinios').title,
    'Verba de patrocínios');
  // Regra curta só onde a aba já declarava regra no cabeçalho.
  assert.equal(tabHeader('projetos', 'projetos').description,
    'Bloqueada só conclui após as dependências.');
  assert.equal(tabHeader('oficina-estoque', 'estoque').description,
    'Saldo nunca negativo.');
  assert.ok(tabHeader('oficina-estoque', 'oficina').description
    .includes('Sem rotina de bancadas'));
  // Aba sem regra: cabeçalho só título e ações, sem escopo repetido.
  for (const [hub, tab] of [
    ['engenharia', 'modelo-cad'], ['engenharia', 'documentacao'],
    ['engenharia', 'testes'], ['engenharia', 'conhecimento'],
    ['financeiro', 'compras'], ['administracao', 'status'],
    ['administracao', 'configuracoes'], ['competicoes', 'competicoes'],
    ['subsistemas', 'subsistemas'], ['prototipos', 'prototipos'],
    ['ideias', 'ideias'],
  ]) {
    assert.equal(tabHeader(hub, tab).description, undefined, `${hub}/${tab}`);
  }
  // headerRule não repete a descrição de escopo (exceção: Mapa, cuja
  // linha já era regra e descrição ao mesmo tempo).
  for (const hub of HUBS) {
    for (const tab of hub.tabs) {
      if (tab.headerRule && tab.slug !== 'mapa-dependencias') {
        assert.notEqual(tab.headerRule, tab.description,
          `${hub.slug}/${tab.slug}`);
      }
    }
  }
});

check('fusões: Calendário/Compras/Estoque são abas, não hubs', () => {
  for (const slug of ['calendario', 'compras', 'estoque', 'oficina']) {
    assert.equal(findHub(slug), undefined, slug);
  }
  assert.ok(findHub('inicio').tabs.some((t) => t.slug === 'calendario'));
  assert.ok(findHub('financeiro').tabs.some((t) => t.slug === 'compras'));
  assert.deepEqual(findHub('oficina-estoque').tabs.map((t) => t.label),
    ['Oficina e ferramentas', 'Estoque']);
});

check('Em breve removido: sem aba, sem PLANNED_MODULES, sem prévia na navegação', () => {
  assert.equal(nav.PLANNED_MODULES, undefined);
  const tabs = HUBS.flatMap((h) => h.tabs);
  assert.ok(!tabs.some((t) => t.slug === 'em-breve'));
  for (const label of ['Telemetria', 'Radar de conformidade', 'Passaporte do bajeiro', 'Em breve']) {
    assert.ok(!tabs.some((t) => t.label === label), label);
    assert.ok(!HUBS.some((h) => h.label === label), label);
  }
  assert.ok(!tabs.some((t) => t.status === 'planejado'));
});

check('rotas no filesystem são exatamente as 14 bases de hub', () => {
  const dirs = readdirSync(join(root, 'app/(app)'), { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => `/${e.name}`).sort();
  assert.deepEqual(dirs, HUBS.map((h) => h.href).sort());
});

// --- Aliases antigos ---------------------------------------------------------
const OLD_ROUTES = [
  '/dashboard', '/comunicados', '/calendario', '/minhas-atividades',
  '/ideias', '/lembretes', '/prototipos', '/subsistemas', '/modelo-cad',
  '/projetos', '/engenharia', '/testes', '/oficina', '/estoque',
  '/ferramentas', '/compras', '/financeiro', '/patrocinios', '/membros',
  '/pilotos', '/processos-seletivos', '/competicoes', '/conhecimento',
  '/relatorios', '/configuracoes', '/administracao',
  '/futuro/calango-ai', '/futuro/telemetria', '/futuro/conformidade',
  '/futuro/passaporte', '/futuro/garagem-virtual',
];

check('toda rota antiga (26 + 5 /futuro/*) redireciona ou é base de hub, sem loop', () => {
  assert.equal(OLD_ROUTES.length, 31);
  const bases = new Set(HUBS.map((h) => h.href));
  const sources = new Set(LEGACY_REDIRECTS.map((r) => r.source));
  // Redirect genérico (sem hasQuery) nunca pode ter como fonte uma base
  // de hub (loop); o condicionado por query pode (/administracao?aba=
  // em-breve), porque só casa na query antiga.
  const genericSources = new Set(
    LEGACY_REDIRECTS.filter((r) => !r.hasQuery).map((r) => r.source));
  for (const route of OLD_ROUTES) {
    assert.ok(bases.has(route) || sources.has(route), route);
    assert.ok(!(bases.has(route) && genericSources.has(route)), `loop em ${route}`);
  }
});

check('destinos exatos das fusões e das prévias removidas', () => {
  const bySource = new Map(LEGACY_REDIRECTS.map((r) => [r.source, r.destination]));
  assert.equal(bySource.get('/calendario'), '/inicio?aba=calendario');
  assert.equal(bySource.get('/compras'), '/financeiro?aba=compras');
  assert.equal(bySource.get('/estoque'), '/oficina-e-estoque?aba=estoque');
  assert.equal(bySource.get('/oficina'), '/oficina-e-estoque?aba=oficina');
  assert.equal(bySource.get('/ferramentas'), '/oficina-e-estoque?aba=oficina');
  // Prévias removidas: destino sensato, sem 404 e sem aba Em breve.
  assert.equal(bySource.get('/futuro/telemetria'), '/engenharia?aba=testes');
  assert.equal(bySource.get('/futuro/conformidade'), '/projetos?aba=mapa-dependencias');
  assert.equal(bySource.get('/futuro/passaporte'), '/equipe?aba=membros');
  assert.equal(bySource.get('/futuro/garagem-virtual'), '/engenharia?aba=modelo-cad');
  assert.equal(bySource.get('/futuro/calango-ai'), '/cali?aba=conversa');
  for (const destination of Object.values(REMOVED_PREVIEW_DESTINATIONS)) {
    assert.ok(!destination.includes('em-breve'), destination);
  }
});

check('destino de cada alias é hub+aba exata e válida', () => {
  for (const { source, destination } of LEGACY_REDIRECTS) {
    const [path, query] = destination.split('?');
    const hub = HUBS.find((h) => h.href === path);
    assert.ok(hub, `${source} -> ${destination}: hub inexistente`);
    const aba = new URLSearchParams(query ?? '').get('aba');
    assert.ok(aba, `${source} -> ${destination}: sem ?aba=`);
    const tab = hub.tabs.find((t) => t.slug === aba);
    assert.ok(tab, `${source} -> ${destination}: aba inexistente`);
    assert.equal(tabHref(hub, tab), `${path}?aba=${aba}`);
  }
});

check('legacyHref de cada aba bate com o redirect (e vice-versa)', () => {
  const bySource = new Map(LEGACY_REDIRECTS.map((r) => [r.source, r.destination]));
  for (const hub of HUBS) {
    for (const tab of hub.tabs) {
      if (!tab.legacyHref) continue;
      assert.equal(bySource.get(tab.legacyHref), tabHref(hub, tab), tab.legacyHref);
    }
  }
});

check('next.config.js espelha LEGACY_REDIRECTS sem divergir (incl. has)', () => {
  const config = readFileSync(join(root, 'next.config.js'), 'utf8');
  // Só linhas de redirect (com destination): headers() da 0018 também
  // usa source, mas não é redirect.
  const lines = config.split('\n')
    .filter((l) => l.includes("source: '") && l.includes('destination:'));
  assert.equal(lines.length, LEGACY_REDIRECTS.length);
  LEGACY_REDIRECTS.forEach((entry, i) => {
    const line = lines[i];
    assert.ok(line.includes(`source: '${entry.source}'`), line);
    assert.ok(line.includes(`destination: '${entry.destination}'`), line);
    assert.ok(line.includes('permanent: false'), line);
    for (const [key, value] of Object.entries(entry.hasQuery ?? {})) {
      assert.ok(line.includes(`key: '${key}', value: '${value}'`), line);
    }
    if (!entry.hasQuery) assert.ok(!line.includes('has:'), line);
  });
  // Condicionado vem antes do genérico da mesma base (Next usa o 1º).
  const oficina = LEGACY_REDIRECTS.filter((r) => r.source === '/oficina');
  assert.ok(oficina[0].hasQuery && !oficina[1].hasQuery);
});

check('resolveLegacyHref normaliza href guardado, aba antiga vence a do destino', () => {
  assert.equal(resolveLegacyHref('/calendario'), '/inicio?aba=calendario');
  assert.equal(resolveLegacyHref('/compras'), '/financeiro?aba=compras');
  assert.equal(resolveLegacyHref('/estoque'), '/oficina-e-estoque?aba=estoque');
  assert.equal(resolveLegacyHref('/oficina'), '/oficina-e-estoque?aba=oficina');
  // OR6: aba fundida, link antigo cai na aba única.
  assert.equal(resolveLegacyHref('/oficina?aba=ferramentas'),
    '/oficina-e-estoque?aba=oficina');
  assert.equal(resolveLegacyHref('/ferramentas'), '/oficina-e-estoque?aba=oficina');
  assert.equal(resolveLegacyHref('/oficina-e-estoque?aba=ferramentas'),
    '/oficina-e-estoque?aba=oficina');
  assert.equal(resolveLegacyHref('/comunicados'), '/inicio?aba=comunicados');
  assert.equal(resolveLegacyHref('/pilotos'), '/equipe?aba=pilotos');
  assert.equal(resolveLegacyHref('/futuro/telemetria'), '/engenharia?aba=testes');
  assert.equal(resolveLegacyHref('/futuro/conformidade'),
    '/projetos?aba=mapa-dependencias');
  // Mapa mudou de Engenharia para Projetos: link antigo com recorte
  // cai na aba nova preservando os parâmetros.
  assert.equal(resolveLegacyHref('/engenharia?aba=mapa-dependencias&foco=projeto%3Ap1'),
    '/projetos?aba=mapa-dependencias&foco=projeto%3Ap1');
  assert.equal(resolveLegacyHref('/mapa-dependencias'),
    '/projetos?aba=mapa-dependencias');
  assert.equal(resolveLegacyHref('/engenharia?aba=documentacao'),
    '/engenharia?aba=documentacao');
  assert.equal(resolveLegacyHref('/futuro/passaporte'), '/equipe?aba=membros');
  assert.equal(resolveLegacyHref('/futuro/garagem-virtual'),
    '/engenharia?aba=modelo-cad');
  assert.equal(resolveLegacyHref('/administracao?aba=em-breve&modulo=passaporte'),
    '/equipe?aba=membros');
  assert.equal(resolveLegacyHref('/administracao?aba=em-breve'),
    '/administracao?aba=configuracoes');
  assert.equal(resolveLegacyHref('/administracao?aba=configuracoes'),
    '/administracao?aba=configuracoes');
  assert.equal(resolveLegacyHref('/inicio?aba=calendario'), '/inicio?aba=calendario');
  assert.equal(resolveLegacyHref('/financeiro?aba=compras'), '/financeiro?aba=compras');
  assert.equal(resolveLegacyHref('/projetos'), '/projetos');
  assert.equal(resolveLegacyHref('https://exemplo.com/x'), 'https://exemplo.com/x');
});

check('nenhum link interno aponta para rota antiga (fora de lib/nav.ts)', () => {
  const stale = [
    "'/estoque'", '"/estoque"', "'/compras'", '"/compras"',
    "'/calendario'", '"/calendario"', '"/oficina?aba=', "'/oficina'",
    'EmBreveModule', 'PLANNED_MODULES',
  ];
  const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  for (const dir of ['app', 'components', 'lib']) {
    for (const file of walk(dir)) {
      if (!/\.(ts|tsx)$/.test(file) || file === 'lib/nav.ts') continue;
      const source = readFileSync(join(root, file), 'utf8');
      for (const pattern of stale) {
        assert.ok(!source.includes(pattern), `${file} contém ${pattern}`);
      }
    }
  }
});

// --- URL canônica e aba padrão ----------------------------------------------
check('tabHref: aba única sem query, hub com abas com ?aba= exata', () => {
  assert.equal(tabHref(findHub('ideias'), findHub('ideias').tabs[0]), '/ideias');
  assert.equal(tabHref(findHub('projetos'), findHub('projetos').tabs[0]),
    '/projetos?aba=projetos');
  const inicio = findHub('inicio');
  assert.equal(tabHref(inicio, inicio.tabs.find((t) => t.slug === 'calendario')),
    '/inicio?aba=calendario');
  const oficina = findHub('oficina-estoque');
  assert.equal(tabHref(oficina, oficina.tabs.find((t) => t.slug === 'estoque')),
    '/oficina-e-estoque?aba=estoque');
  const financeiro = findHub('financeiro');
  assert.equal(tabHref(financeiro, financeiro.tabs.find((t) => t.slug === 'compras')),
    '/financeiro?aba=compras');
});

check('base sem ?aba= abre a aba padrão', () => {
  assert.equal(resolveHubTab('inicio', null, admin).active.slug, 'dashboard');
  assert.equal(resolveHubTab('engenharia', null, admin).active.slug, 'documentacao');
  assert.equal(resolveHubTab('oficina-estoque', null, admin).active.slug, 'oficina');
  assert.equal(resolveHubTab('financeiro', null, admin).active.slug, 'financeiro');
  assert.equal(resolveHubTab('equipe', null, admin).active.slug, 'membros');
  assert.equal(resolveHubTab('administracao', null, admin).active.slug, 'administracao');
});

check('entrada do hub cai na primeira aba permitida sem a padrão', () => {
  assert.equal(hubEntryHref(findHub('administracao'), orientador),
    '/administracao?aba=relatorios');
  assert.equal(hubEntryHref(findHub('administracao'), membro),
    '/administracao?aba=configuracoes');
  assert.equal(hubEntryHref(findHub('engenharia'), trainee),
    '/engenharia?aba=conhecimento');
  assert.equal(resolveHubTab('administracao', null, membro).active.slug, 'configuracoes');
});

// --- Permissão por aba na matriz real ----------------------------------------
check('capitania com selo vê 17 hubs e 42 abas', () => {
  assert.equal(visibleHubs(admin).length, 17);
  assert.equal(searchableTabs(admin).length, 42);
  assert.equal(selo('admin.access'), true);
  assert.equal(selo('members.approve'), false);
  assert.equal(vice('members.approve'), true);
  assert.equal(gerente('members.approve'), false);
  assert.equal(gerente('finance.view'), false);
  assert.equal(resolveHubTab('administracao', 'administracao', selo).state, 'ok');
  assert.equal(resolveHubTab('administracao', 'status', vice).state, 'restricted');
});

check('membro: dashboard do Financeiro e Compras, sem verba de Patrocínios', () => {
  assert.deepEqual(permittedTabs(findHub('financeiro'), membro).map((t) => t.slug),
    ['financeiro', 'compras']);
  assert.equal(hubEntryHref(findHub('financeiro'), membro), '/financeiro?aba=financeiro');
  assert.equal(resolveHubTab('financeiro', null, membro).active.slug, 'financeiro');
  assert.equal(resolveHubTab('financeiro', 'financeiro', membro).state, 'ok');
  assert.equal(membro('finance.view'), false);
  assert.equal(resolveHubTab('financeiro', 'patrocinios', membro).state, 'restricted');
  assert.equal(resolveHubTab('financeiro', 'compras', membro).state, 'ok');
});

check('líder: dashboard e Compras no Financeiro, verba restrita, Gestão aberta', () => {
  assert.deepEqual(permittedTabs(findHub('financeiro'), lider).map((t) => t.slug),
    ['financeiro', 'compras']);
  assert.equal(resolveHubTab('financeiro', 'patrocinios', lider).state, 'restricted');
  assert.equal(resolveHubTab('patrocinios', null, lider).state, 'ok');
  assert.equal(resolveHubTab('patrocinios', null, trainee).state, 'ok');
  assert.equal(hubEntryHref(findHub('financeiro'), lider), '/financeiro?aba=financeiro');
  assert.equal(resolveHubTab('financeiro', 'financeiro', lider).state, 'ok');
  assert.equal(resolveHubTab('financeiro', null, lider).active.slug, 'financeiro');
});

check('orientador vê dashboard e Compras, sem lançamento nem verba', () => {
  assert.equal(orientador('finance.view'), false);
  assert.deepEqual(permittedTabs(findHub('financeiro'), orientador).map((t) => t.slug),
    ['financeiro', 'compras']);
  assert.equal(resolveHubTab('financeiro', 'patrocinios', orientador).state, 'restricted');
  assert.equal(hubEntryHref(findHub('financeiro'), orientador),
    '/financeiro?aba=financeiro');
});

check('trainee: só dashboard agregado do Financeiro, sem Compras', () => {
  assert.equal(trainee('finance.view'), false);
  assert.equal(trainee('purchases.view'), false);
  assert.equal(trainee('purchases.request'), false);
  assert.equal(trainee('purchases.approve'), false);
  assert.deepEqual(permittedTabs(findHub('financeiro'), trainee).map((t) => t.slug),
    ['financeiro']);
  assert.equal(hubEntryHref(findHub('financeiro'), trainee), '/financeiro?aba=financeiro');
  assert.equal(resolveHubTab('financeiro', 'compras', trainee).state, 'restricted');
  assert.equal(resolveHubTab('financeiro', 'financeiro', trainee).state, 'ok');
});

check('quem só tem finance.view não ganha Compras (e vice-versa)', () => {
  const soFinanceiro = hasOnly('finance.view', 'dashboard.view');
  assert.deepEqual(permittedTabs(findHub('financeiro'), soFinanceiro).map((t) => t.slug),
    ['financeiro', 'patrocinios']);
  assert.equal(resolveHubTab('financeiro', 'compras', soFinanceiro).state, 'restricted');
  const soCompras = hasOnly('purchases.request');
  assert.deepEqual(permittedTabs(findHub('financeiro'), soCompras).map((t) => t.slug),
    ['compras']);
  assert.equal(hubEntryHref(findHub('financeiro'), soCompras), '/financeiro?aba=compras');
  assert.equal(resolveHubTab('financeiro', 'financeiro', soCompras).state, 'restricted');
});

check('membro sem Pilotos; função Piloto com a própria ficha e só dashboard financeiro', () => {
  assert.deepEqual(permittedTabs(findHub('equipe'), membro).map((t) => t.slug), ['membros']);
  assert.equal(resolveHubTab('equipe', 'pilotos', membro).state, 'restricted');
  assert.ok(permittedTabs(findHub('equipe'), piloto).some((t) => t.slug === 'pilotos'));
  assert.equal(resolveHubTab('equipe', 'processos-seletivos', piloto).state, 'restricted');
  assert.equal(resolveHubTab('equipe', 'processos-seletivos', lider).state, 'ok');
  assert.equal(piloto('drivers.own'), true);
  assert.equal(piloto('drivers.view'), false);
  assert.equal(resolveHubTab('financeiro', 'financeiro', piloto).state, 'ok');
  assert.equal(piloto('finance.view'), false);
});

check('Oficina e estoque: permissões por aba preservadas', () => {
  assert.deepEqual(permittedTabs(findHub('oficina-estoque'), membro).map((t) => t.slug),
    ['oficina', 'estoque']);
  assert.equal(hubEntryHref(findHub('oficina-estoque'), membro),
    '/oficina-e-estoque?aba=oficina');
  // Trainee não tem workshop/tools/inventory: hub some inteiro.
  assert.ok(!visibleHubs(trainee).some((h) => h.slug === 'oficina-estoque'));
  assert.equal(resolveHubTab('oficina-estoque', 'estoque', trainee).state, 'hidden');
  // Só estoque: abre direto no Estoque, Oficina/Ferramentas restritas.
  const soEstoque = hasOnly('inventory.view');
  assert.deepEqual(permittedTabs(findHub('oficina-estoque'), soEstoque).map((t) => t.slug),
    ['estoque']);
  assert.equal(hubEntryHref(findHub('oficina-estoque'), soEstoque),
    '/oficina-e-estoque?aba=estoque');
  assert.equal(resolveHubTab('oficina-estoque', null, soEstoque).active.slug, 'estoque');
  assert.equal(resolveHubTab('oficina-estoque', 'oficina', soEstoque).state, 'restricted');
  assert.equal(resolveHubTab('oficina-estoque', 'ferramentas', soEstoque).state, 'restricted');
  // OR6: só tools.view ou só workshop.view entra na aba fundida.
  assert.equal(hubEntryHref(findHub('oficina-estoque'), hasOnly('tools.view')),
    '/oficina-e-estoque?aba=oficina');
  assert.equal(resolveHubTab('oficina-estoque', 'ferramentas', hasOnly('tools.view')).state, 'ok');
  assert.equal(hubEntryHref(findHub('oficina-estoque'), hasOnly('workshop.view')),
    '/oficina-e-estoque?aba=oficina');
});

check('Calendário é aba do Início com calendar.view; sem ela, restrito', () => {
  assert.ok(permittedTabs(findHub('inicio'), trainee).some((t) => t.slug === 'calendario'));
  assert.equal(resolveHubTab('inicio', 'calendario', membro).state, 'ok');
  const semCalendario = hasOnly('dashboard.view');
  assert.ok(!permittedTabs(findHub('inicio'), semCalendario)
    .some((t) => t.slug === 'calendario'));
  assert.equal(resolveHubTab('inicio', 'calendario', semCalendario).state, 'restricted');
  const soCalendario = hasOnly('calendar.view');
  assert.deepEqual(permittedTabs(findHub('inicio'), soCalendario).map((t) => t.slug),
    ['calendario']);
  assert.equal(hubEntryHref(findHub('inicio'), soCalendario), '/inicio?aba=calendario');
});

check('Mapa mora em Projetos, mesma permissão de antes, restrito ao trainee', () => {
  const proj = findHub('projetos');
  const mapa = proj.tabs.find((t) => t.slug === 'mapa-dependencias');
  assert.ok(mapa, 'aba Mapa no hub Projetos');
  assert.equal(tabHref(proj, mapa), '/projetos?aba=mapa-dependencias');
  assert.ok(!findHub('engenharia').tabs.some((t) => t.slug === 'mapa-dependencias'),
    'sem porta duplicada em Engenharia');
  assert.equal(resolveHubTab('engenharia', 'mapa-dependencias', membro).state,
    'invalid-tab');
  // Permissão não mudou com o hub: engineering.view, como em Engenharia.
  assert.equal(mapa.permission, 'engineering.view');
  assert.equal(resolveHubTab('projetos', 'mapa-dependencias', trainee).state, 'restricted');
  assert.equal(resolveHubTab('projetos', 'mapa-dependencias', membro).state, 'ok');
  assert.equal(resolveHubTab('projetos', 'mapa-dependencias', orientador).state, 'ok');
  // Trainee continua entrando no hub pela aba Projetos.
  assert.deepEqual(permittedTabs(proj, trainee).map((t) => t.slug), ['projetos']);
  assert.equal(hubEntryHref(proj, trainee), '/projetos?aba=projetos');
  assert.equal(resolveHubTab('projetos', null, membro).active.slug, 'projetos');
});

check('sem permissão nenhuma: só Configurações (Em breve não existe mais)', () => {
  assert.deepEqual(visibleHubs(ninguem).map((h) => h.slug), ['administracao']);
  assert.deepEqual(permittedTabs(findHub('administracao'), ninguem).map((t) => t.slug),
    ['configuracoes']);
});

check('aba inexistente é invalid-tab, hub inexistente é undefined', () => {
  assert.equal(resolveHubTab('inicio', 'nada', admin).state, 'invalid-tab');
  assert.equal(resolveHubTab('administracao', 'em-breve', admin).state, 'invalid-tab');
  assert.equal(resolveHubTab('nada', null, admin), undefined);
  assert.equal(resolveHubTab('calendario', null, admin), undefined);
  assert.equal(resolveHubTab('compras', null, admin), undefined);
  assert.equal(resolveHubTab('estoque', null, admin), undefined);
});

// --- Breadcrumb, busca e barra mobile ----------------------------------------
check('breadcrumb hub › aba nos lugares novos; restrita fora da trilha', () => {
  const cal = findHubTab('/inicio', 'calendario', admin);
  assert.equal(cal.hub.label, 'Início');
  assert.equal(cal.tab.label, 'Calendário');
  const est = findHubTab('/oficina-e-estoque', 'estoque', admin);
  assert.equal(est.hub.label, 'Oficina e estoque');
  assert.equal(est.tab.label, 'Estoque');
  const com = findHubTab('/financeiro', 'compras', membro);
  assert.equal(com.hub.label, 'Financeiro');
  assert.equal(com.tab.label, 'Compras');
  assert.equal(findHubTab('/financeiro', 'financeiro', membro).tab.slug, 'financeiro');
  assert.equal(findHubTab('/financeiro', 'patrocinios', membro).tab, null);
  assert.equal(findHubTab('/equipe', 'pilotos', membro).tab, null);
  assert.equal(findHubTab('/projetos', null, admin).tab.slug, 'projetos');
  assert.equal(findHubTab('/projetos', 'mapa-dependencias', admin).tab.label, 'Mapa');
  assert.equal(findHubTab('/projetos', 'mapa-dependencias', trainee).tab, null);
  assert.equal(findHubTab('/subsistemas/abc', null, admin).hub.slug, 'subsistemas');
  assert.equal(findHubTab('/administracao', 'em-breve', admin).tab, null);
  assert.equal(findHubTab('/login', null, admin), undefined);
});

check('busca só oferece abas permitidas, com URL da aba exata', () => {
  const membroTabs = searchableTabs(membro);
  const labels = membroTabs.map(({ tab }) => tab.label);
  assert.ok(labels.includes('Financeiro'));
  assert.ok(!labels.includes('Pilotos'));
  assert.ok(labels.includes('Patrocínios'));
  assert.equal(membroTabs.find(({ hub }) => hub.slug === 'patrocinios').href,
    '/patrocinios');
  assert.ok(labels.includes('Compras'));
  assert.equal(membroTabs.find(({ tab }) => tab.slug === 'compras').href,
    '/financeiro?aba=compras');
  assert.equal(membroTabs.find(({ tab }) => tab.slug === 'calendario').href,
    '/inicio?aba=calendario');
  assert.equal(membroTabs.find(({ tab }) => tab.slug === 'estoque').href,
    '/oficina-e-estoque?aba=estoque');
  const traineeLabels = searchableTabs(trainee).map(({ tab }) => tab.label);
  assert.ok(!traineeLabels.includes('Compras'));
  assert.ok(!traineeLabels.includes('Estoque'));
  assert.ok(traineeLabels.includes('Financeiro'));
  assert.ok(traineeLabels.includes('Calendário'));
  const cad = searchableTabs(admin).find(({ tab }) => tab.slug === 'modelo-cad');
  assert.equal(cad.href, '/engenharia?aba=modelo-cad');
});

check('barra mobile: Início/Projetos/CalangoGPT/Oficina e estoque, completa sem buraco', () => {
  assert.deepEqual(mobilePrimaryHubs(admin).map((h) => h.slug),
    ['inicio', 'projetos', 'cali', 'oficina-estoque']);
  // Trainee não vê Oficina e estoque: completa com o próximo visível (RIC).
  assert.deepEqual(mobilePrimaryHubs(trainee).map((h) => h.slug),
    ['inicio', 'projetos', 'cali', 'ideias']);
  const bar = mobilePrimaryHubs(membro).map((h) => h.slug);
  assert.equal(bar.length, 4);
  assert.ok(bar.every((slug) => visibleHubs(membro).some((h) => h.slug === slug)));
});

// --- Calendário único ---------------------------------------------------------
check('calendarItems reúne evento, tarefa com prazo e marco sem duplicar', () => {
  const events = [
    { id: 'e1', title: 'Reunião geral', category: 'Reunião', starts_at: '2026-12-28T19:00:00.000Z', subsystem_id: 'sub-gestao', created_at: '2026-12-01T00:00:00.000Z' },
    { id: 'e2', title: 'Data quebrada', category: 'Teste', starts_at: 'não-é-data', created_at: '2026-12-01T00:00:00.000Z' },
  ];
  const tasks = [
    { id: 't1', title: 'Usinar suporte', status: 'em_andamento', due_at: '2026-12-27T12:00:00.000Z', is_milestone: false, subsystem_id: 'sub-estrutura' },
    { id: 't2', title: 'Carro pronto para teste', status: 'a_fazer', due_at: '2026-12-29T12:00:00.000Z', is_milestone: true, subsystem_id: null },
    { id: 't3', title: 'Sem prazo', status: 'backlog', due_at: null, is_milestone: false },
    { id: 't4', title: 'Prazo quebrado', status: 'backlog', due_at: 'xx', is_milestone: false },
  ];
  const items = schedule.calendarItems(events, tasks);
  assert.deepEqual(items.map((i) => `${i.kind}:${i.id}`),
    ['tarefa:t1', 'evento:e1', 'marco:t2']);
  // Marco aparece uma vez só, como marco.
  assert.equal(items.filter((i) => i.id === 't2').length, 1);
  assert.equal(items.find((i) => i.id === 't1').href, '/projetos?tarefa=t1');
  assert.equal(items.find((i) => i.id === 't2').href, '/projetos?tarefa=t2');
  assert.equal(items.find((i) => i.id === 'e1').href, '/inicio?aba=calendario');
  // Sem projects.view: só eventos, título de tarefa não vaza.
  const soEventos = schedule.calendarItems(events, tasks, { includeTasks: false });
  assert.deepEqual(soEventos.map((i) => i.kind), ['evento']);
});

// --- P1: Status da Plataforma, overflow de abas e temporada -------------------
check('Status da Plataforma é aba da Administração só com admin.access', () => {
  const adm = findHub('administracao');
  const status = adm.tabs.find((t) => t.slug === 'status');
  assert.equal(status.label, 'Status');
  assert.equal(tabHref(adm, status), '/administracao?aba=status');
  assert.equal(resolveHubTab('administracao', 'status', admin).state, 'ok');
  // Sem selo ninguém ganha a aba, nem comando (admin.access é do selo).
  for (const has of [hasFor('capitania'), hasFor('gerente'), membro, trainee]) {
    assert.equal(resolveHubTab('administracao', 'status', has).state, 'restricted');
    assert.ok(!searchableTabs(has).some(({ tab }) => tab.slug === 'status'));
  }
  // Base da Administração continua abrindo a aba Administração (padrão).
  assert.equal(resolveHubTab('administracao', null, admin).active.slug, 'administracao');
});

check('overflow "Mais": ativa priorizada, nenhuma aba some nem duplica', () => {
  const tabs = findHub('engenharia').tabs;
  const all = partitionOverflowTabs(tabs, 'conhecimento', 99);
  assert.equal(all.visible.length, tabs.length);
  assert.equal(all.overflow.length, 0);
  const part = partitionOverflowTabs(tabs, 'conhecimento', 3);
  assert.deepEqual(part.visible.map((t) => t.slug),
    ['modelo-cad', 'documentacao', 'conhecimento']);
  assert.deepEqual(part.overflow.map((t) => t.slug), ['testes']);
  const semAtiva = partitionOverflowTabs(tabs, null, 2);
  assert.deepEqual(semAtiva.visible.map((t) => t.slug), ['modelo-cad', 'documentacao']);
  assert.equal(semAtiva.visible.length + semAtiva.overflow.length, tabs.length);
  const minima = partitionOverflowTabs(tabs, 'testes', 0);
  assert.deepEqual(minima.visible.map((t) => t.slug), ['testes']);
});

check('temporada restringe protótipos e limpa seleção de outra temporada', () => {
  const protos = [
    { id: 'p1', season_id: 's1' }, { id: 'p2', season_id: 's2' }, { id: 'p3' },
  ];
  assert.deepEqual(prototypesForSeason(protos, null).map((p) => p.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(prototypesForSeason(protos, 's1').map((p) => p.id), ['p1']);
  assert.equal(prototypeSelectionForSeason(protos, 's1', 'p1'), 'p1');
  assert.equal(prototypeSelectionForSeason(protos, 's1', 'p2'), null);
  assert.equal(prototypeSelectionForSeason(protos, 's1', 'p3'), null);
  assert.equal(prototypeSelectionForSeason(protos, null, 'p2'), 'p2');
  assert.equal(prototypeSelectionForSeason(protos, 's1', null), null);
});


console.log(`\n${passed} verificações da navegação passaram.`);
