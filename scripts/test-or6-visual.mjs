// Operação Refinamento OR6 (visual e redundância, sem redesign):
// verificações estáticas do que a onda promete. Sem navegador: o que
// só screenshot valida fica declarado no relatório da onda.
// Uso: npm run test:or6-visual
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => lerFonteExpandida(root, rel);
function walk(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}
const tsxFiles = [...walk('app'), ...walk('components')]
  .filter((f) => f.endsWith('.tsx'));
const allTsx = tsxFiles.map((f) => [f, read(f)]);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('amarelo cheio não é seleção nem filtro ativo', () => {
  for (const [file, source] of allTsx) {
    assert.ok(!source.includes("? 'bg-calango text-black'"), file);
    assert.ok(!source.includes("'border-calango bg-calango text-black'"), file);
    assert.ok(!source.includes('hover:bg-calango hover:text-black'), file);
  }
  const ui = read('components/ui.tsx');
  assert.ok(ui.includes('chipCls') && ui.includes('warnCls'));
  assert.ok(ui.includes('amarelo com função única'));
});

check('Edo SZ só em título e identidade, nunca em subtítulo pequeno', () => {
  for (const [file, source] of allTsx) {
    assert.ok(!/font-title text-(xs|sm|base)\b/.test(source), file);
  }
});

check('RIC: fonte única, Como funciona no topo, sem iframe', () => {
  const ric = read('components/modules/colaboracao.tsx');
  const lista = ric.indexOf('Lista do RIC');
  const externo = ric.indexOf('Como funciona o RIC');
  assert.ok(externo > 0 && externo < lista);
  assert.ok(ric.includes('flowOpen &&'));
  assert.ok(ric.includes('arquivo histórico'));
  // R1: formulário Google aposentado, nada incorporado.
  assert.ok(!ric.includes('<iframe'));
});

check('Oficina e Ferramentas fundidas, sem bancada inventada', () => {
  const nav = read('lib/nav.ts');
  assert.ok(nav.includes("label: 'Oficina e ferramentas'"));
  assert.ok(!nav.includes("slug: 'ferramentas', label: 'Ferramentas'"));
  assert.ok(nav.includes("TAB_ALIASES"));
  assert.ok(nav.includes("permission: ['workshop.view', 'tools.view']"));
  const recursos = read('components/modules/recursos.tsx');
  assert.ok(recursos.includes('OficinaFerramentasModule'));
  // C2: a regra mora na fonte única (lib/nav.ts), não no módulo.
  assert.ok(nav.includes('Sem rotina de bancadas ou reservas'));
  assert.ok(recursos.includes("can(currentUser, 'tools.manage')"));
  assert.ok(recursos.includes("can(currentUser, 'workshop.manage')"));
  const engenharia = read('components/modules/engenharia.tsx');
  assert.ok(!engenharia.includes('export function OficinaModule'));
});

check('Relatórios só exportação, sem contadores repetidos', () => {
  const sistema = read('components/modules/sistema.tsx');
  const relatorios = sistema.slice(
    sistema.indexOf('export function RelatoriosModule'),
    sistema.indexOf('function AssistentePrefsControls'),
  );
  assert.ok(!relatorios.includes('IndicatorStrip'));
  assert.ok(!relatorios.includes('Por subsistema'));
  assert.ok(relatorios.includes('downloadCsv'));
});

check('login: mostrar senha e erro associado ao campo', () => {
  const login = read('app/login/page.tsx');
  assert.ok(login.includes('Mostrar senha'));
  assert.ok(login.includes('aria-describedby'));
  assert.ok(login.includes('aria-invalid'));
  assert.ok(login.includes('htmlFor={emailId}'));
  assert.ok(login.includes('htmlFor={passwordId}'));
});

check('aviso de peso do MediaPipe antes de baixar', () => {
  const ui = read('components/ui.tsx');
  assert.ok(ui.includes('MediaPipeWeightNotice'));
  assert.ok(ui.includes('14 MB'));
  assert.ok(read('components/modules/membros.tsx')
    .includes('<MediaPipeWeightNotice />'));
  assert.ok(read('components/modules/participacoes.tsx')
    .includes('<MediaPipeWeightNotice />'));
});

check('carteirinha: fontes da marca, nome sem corte, foto na impressão', () => {
  const membros = read('components/modules/membros.tsx');
  const cart = membros.slice(membros.indexOf('export function CarteirinhaModal'));
  assert.ok(!cart.includes('.slice(0, 26)'));
  assert.ok(cart.includes("--font-title"));
  assert.ok(cart.includes("--font-display"));
  assert.ok(cart.includes('member.photo_url'));
  assert.ok(!cart.includes("px Arial"));
});

check('shell: selos com destino, seletores só onde filtram', () => {
  const shell = read('components/shell.tsx');
  assert.ok(shell.includes("href: '/inicio?aba=minhas-atividades'"));
  assert.ok(shell.includes("href: '/administracao?aba=administracao'"));
  assert.ok(shell.includes("action: 'notificacoes'"));
  // Dashboard sem filtros de ano e protótipo: seletores só em
  // Projetos ou com seleção ativa fora do Início.
  assert.ok(shell.includes("pathname === '/inicio'"));
  // Aba Mapa, no hub Projetos, não consome a seleção: sem seletor morto.
  assert.ok(shell.includes("aba !== 'mapa-dependencias'"));
  assert.ok(shell.includes("pathname === '/projetos'"));
  assert.ok(!shell.includes('Favoritos') && !shell.includes('Recentes'));
});

check('tabela genérica vira cartão no celular', () => {
  const css = read('app/globals.css');
  assert.ok(css.includes('.table-cards-mobile'));
  assert.ok(css.includes('overflow-x: clip'));
  const shared = read('components/modules/shared.tsx');
  assert.ok(shared.includes('table-cards-mobile'));
  assert.ok(shared.includes(
    "data-label={c.mobileLabel === false ? '' : c.label}"));
});

check('dashboard enxuto e agenda como recorte do calendário', () => {
  const dashboard = read('lib/dashboard.ts');
  assert.ok(dashboard.includes("['financeiro']"));
  // Atividade recente mora em Administração, sem duplicar no Início.
  const sistema = read('components/modules/sistema.tsx');
  assert.ok(sistema.includes('AtividadeRecentePanel'));
  assert.ok(sistema.includes('recentActivity'));
  assert.ok(!read('components/modules/inicio-dashboard.tsx').includes('recentActivity'));
  // Agenda curta da I4: janela de sete dias agrupada, com teto e
  // restante declarado, sem comunicado na lista.
  assert.ok(dashboard.includes('AGENDA_LIMIT = 8'));
  assert.ok(dashboard.includes('pinnedNew'));
});

check('mascote menos interruptivo', () => {
  assert.ok(read('lib/preferences.ts').includes("quaisDicas: 'importantes'"));
  const launcher = read('components/assistente-launcher.tsx');
  assert.ok(launcher.includes('suppressed'));
  assert.ok(launcher.includes('[aria-modal="true"]'));
});

check('contraste: sem neutral-500 em texto da interface', () => {
  for (const [file, source] of allTsx) {
    assert.ok(!source.includes('text-neutral-500'), file);
  }
});

check('C2: amarelo só executa, seleção em inversão neutra (chipCls)', () => {
  const scope = [
    'components/modules/engenharia.tsx',
    'components/modules/modelo-cad.tsx',
    'components/modules/colaboracao.tsx',
    'components/modules/recursos.tsx',
    'components/modules/projetos.tsx',
    'components/modules/sistema.tsx',
    'components/modules/equipe.tsx',
    'components/modules/patrocinios.tsx',
    'components/modules/mapa-dependencias.tsx',
  ];
  for (const file of scope) {
    assert.ok(!read(file).includes('? btnPrimary'), file);
  }
  assert.ok(read('components/modules/engenharia.tsx')
    .includes("chipCls(viewMode === 'cartoes')"));
  assert.ok(read('components/modules/modelo-cad.tsx')
    .includes('chipCls(view === option)'));
  assert.ok(read('components/modules/colaboracao.tsx')
    .includes('chipCls(true)'));
});

check('C2: escala tipográfica fechada, h1 um degrau só', () => {
  const ui = read('components/ui.tsx');
  assert.ok(ui.includes('TYPE_SCALE'));
  assert.ok(ui.includes('clamp(1.5rem,5vw,1.875rem)'));
  assert.ok(!ui.includes('clamp(1.75rem,7vw,2.25rem)'));
});


check('Polimento visual: dashboard em duas colunas só em largura suficiente, ordem e densidade intactas', () => {
  const dash = read('components/modules/inicio-dashboard.tsx');
  assert.ok(dash.includes('density-gap grid grid-cols-1 items-start xl:grid-cols-2'));
  assert.ok(dash.includes('visible.map((id)'));
  assert.ok(!dash.includes('grid-flow-dense'));
  const shell = read('components/shell.tsx');
  assert.ok(shell.includes('density-target relative flex min-h-10'));
  assert.ok(shell.includes('lg:space-y-0'));
  const eng = read('components/modules/engenharia.tsx');
  assert.ok(eng.includes('density-gap grid sm:grid-cols-2 xl:grid-cols-3'));
});

console.log(`\n${passed} verificações da OR6 passaram.`);
