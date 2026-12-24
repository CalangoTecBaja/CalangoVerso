import type { Permission } from './types';

export type ModuleStatus = 'completo' | 'parcial' | 'planejado';

// ---------------------------------------------------------------------------
// Fonte única da navegação (R1 — reorganização visível, 2026-12-23).
//
// Antes (Onda A + CalangoGPT): 15 hubs / 33 abas, na ordem do spec original.
// Agora: 12 hubs / 33 abas, ordenados por frequência de uso, em 3 grupos:
//   Dia a dia: Início, Projetos, CalangoGPT, Repositório de Ideias (RIC)
//   Carro:     Protótipos, Subsistemas, Engenharia, Oficina e estoque
//   Gestão:    Financeiro, Equipe, Competições, Administração
// Fusões da R1 (nenhuma função real removida):
//   Calendário virou aba do Início; Compras virou aba do Financeiro;
//   Oficina + Ferramentas + Estoque viraram o hub "Oficina e estoque"
//   (/oficina-e-estoque). A única aba que saiu é "Em breve": as 3 prévias
//   superadas (Telemetria, Radar de conformidade, Passaporte do bajeiro)
//   foram removidas e a aba ficou vazia, então ela saiu da Administração.
//   A antiga prévia Garagem virtual já redirecionava para Engenharia ›
//   Modelo CAD e continua redirecionando.
//
// Padrão de URL (limpo e compartilhável):
//   hub de aba única  -> /projetos
//   hub com abas      -> /inicio?aba=calendario
// A aba ativa está sempre na URL (?aba=<slug>) e sobrevive ao recarregar e
// ao compartilhamento do link. A base do hub sem ?aba= abre a aba padrão
// (defaultTab) quando permitida; sem permissão para a padrão, abre a
// primeira aba permitida (ex.: quem só compra abre Financeiro direto em
// Compras, sem ganhar a aba Financeiro — e vice-versa).
//
// Permissão é por aba: aba sem permissão não aparece na barra de abas nem
// na busca, o hub some da sidebar/barra mobile se nenhuma aba for
// permitida, e abrir a URL de uma aba restrita mostra aviso de acesso —
// o módulo nem é renderizado (Financeiro/Pilotos não vazam). Isto é a
// camada de UI; com Supabase, quem decide é RLS + server actions.
//
// Rotas antigas redirecionam (307) para hub+aba exata: a lista canônica é
// LEGACY_REDIRECTS abaixo, espelhada em next.config.js (que não importa
// TypeScript) e conferida por scripts/test-nav.mjs para não divergir.
// ---------------------------------------------------------------------------

export interface HubTab {
  slug: string;
  label: string;
  icon: string; // nome do ícone Lucide (resolvido em components/nav-icons.tsx)
  status: ModuleStatus;
  // Sem permissão = aba visível para qualquer membro ativo. Lista = basta
  // uma das permissões (ex.: Compras aceita quem só pode solicitar).
  permission?: Permission | Permission[];
  description: string;
  legacyHref?: string; // rota antiga deste módulo, quando diferente da base do hub
}

export type NavGroup = 'Dia a dia' | 'Carro' | 'Gestão';

export interface Hub {
  slug: string;
  href: string; // rota base do hub
  label: string;
  /** Rótulo curto p/ barra mobile (sem cortar o nome institucional). */
  shortLabel?: string;
  icon: string;
  group: NavGroup;
  defaultTab: string; // slug da aba aberta pela base sem ?aba= (e pelo clique no hub)
  tabs: HubTab[];
}

export const HUBS: Hub[] = [
  {
    slug: 'inicio', href: '/inicio', label: 'Início', icon: 'Home', group: 'Dia a dia', defaultTab: 'dashboard',
    tabs: [
      { slug: 'dashboard', label: 'Dashboard', icon: 'LayoutDashboard', status: 'completo', permission: 'dashboard.view', legacyHref: '/dashboard', description: 'Indicadores derivados dos registros da equipe.' },
      { slug: 'minhas-atividades', label: 'Minhas atividades', icon: 'CheckSquare', status: 'completo', permission: 'dashboard.view', legacyHref: '/minhas-atividades', description: 'Suas tarefas, prazos e retiradas de estoque.' },
      // R1: era hub próprio (/calendario); um calendário só, reunindo
      // eventos, tarefas com prazo e marcos (tipos distinguíveis).
      { slug: 'calendario', label: 'Calendário', icon: 'CalendarDays', status: 'completo', permission: 'calendar.view', legacyHref: '/calendario', description: 'Eventos, tarefas com prazo e marcos num calendário só.' },
      { slug: 'comunicados', label: 'Comunicados', icon: 'Megaphone', status: 'completo', permission: 'announcements.view', legacyHref: '/comunicados', description: 'Avisos oficiais da capitania e dos subsistemas.' },
      { slug: 'lembretes', label: 'Lembretes', icon: 'BellRing', status: 'completo', permission: 'dashboard.view', legacyHref: '/lembretes', description: 'Lembretes com data, responsável e ligação a tarefa/competição.' },
    ],
  },
  {
    slug: 'projetos', href: '/projetos', label: 'Projetos', icon: 'KanbanSquare', group: 'Dia a dia', defaultTab: 'projetos',
    tabs: [
      { slug: 'projetos', label: 'Projetos', icon: 'KanbanSquare', status: 'completo', permission: 'projects.view', description: 'Projetos e atividades em Kanban, lista, calendário e linha do tempo.' },
    ],
  },
  {
    slug: 'cali', href: '/cali', label: 'CalangoGPT', icon: 'Bot', group: 'Dia a dia', defaultTab: 'conversa',
    tabs: [
      { slug: 'conversa', label: 'Conversa', icon: 'Bot', status: 'parcial', permission: 'ai.use', description: 'CalangoGPT — a inteligência por trás de cada conquista. Modo local identificado sem provedor; com chave no servidor, provedor real com as mesmas ferramentas.' },
      { slug: 'memoria', label: 'Memória', icon: 'Brain', status: 'parcial', permission: 'ai.use', description: 'Memórias por escopo com aprovação humana; nada permanente sozinho e nada sensível.' },
      { slug: 'rascunhos', label: 'Rascunhos e briefings', icon: 'FileText', status: 'parcial', permission: 'ai.use', description: 'Relatórios, atas, briefings e propostas gerados dos registros, sempre como rascunho para revisão humana.' },
      { slug: 'base-indexada', label: 'Base indexada', icon: 'BookOpen', status: 'parcial', permission: 'ai.use', description: 'Documentos e artigos indexados para busca com citação (RAG), filtrados pela sua permissão.' },
      { slug: 'controle', label: 'Control Center', icon: 'Gauge', status: 'parcial', permission: ['ai.manage_settings', 'ai.view_usage'], description: 'Provedores, ferramentas, limites, uso, auditoria e retenção do CalangoGPT (administração autorizada).' },
    ],
  },
  {
    slug: 'ideias', href: '/ideias', label: 'Repositório de Ideias (RIC)', shortLabel: 'RIC', icon: 'Lightbulb', group: 'Dia a dia', defaultTab: 'ideias',
    tabs: [
      { slug: 'ideias', label: 'Repositório de Ideias (RIC)', icon: 'Lightbulb', status: 'completo', permission: 'dashboard.view', description: 'RIC da CalangoTec: submeter, adotar e acompanhar ideias até a implementação.' },
    ],
  },
  {
    slug: 'prototipos', href: '/prototipos', label: 'Protótipos', icon: 'Car', group: 'Carro', defaultTab: 'prototipos',
    tabs: [
      { slug: 'prototipos', label: 'Protótipos', icon: 'Car', status: 'completo', permission: 'prototypes.view', description: 'Carros por temporada, do projeto à competição.' },
    ],
  },
  {
    slug: 'subsistemas', href: '/subsistemas', label: 'Subsistemas', icon: 'Cog', group: 'Carro', defaultTab: 'subsistemas',
    tabs: [
      { slug: 'subsistemas', label: 'Subsistemas', icon: 'Cog', status: 'completo', permission: 'subsystems.view', description: 'Os sete times que fazem um carro.' },
    ],
  },
  {
    slug: 'engenharia', href: '/engenharia', label: 'Engenharia', icon: 'FileCog', group: 'Carro', defaultTab: 'documentacao',
    tabs: [
      { slug: 'modelo-cad', label: 'Modelo CAD', icon: 'Box', status: 'parcial', permission: 'engineering.view', legacyHref: '/modelo-cad', description: 'Download do modelo atual e pré-visualização 3D/2D, normal e explodida, por subsistema. Nasce com modelo demo [DEMO]; o real entra por upload.' },
      { slug: 'documentacao', label: 'Documentação', icon: 'FileCog', status: 'parcial', permission: 'engineering.view', description: 'Documentos técnicos, versões e revisões.' },
      { slug: 'mapa-dependencias', label: 'Mapa de Dependências', icon: 'Network', status: 'parcial', permission: 'engineering.view', legacyHref: '/mapa-dependencias', description: 'Grafo das entidades cadastradas: dependências, bloqueios, impacto, gargalos, caminho crítico e simulações.' },
      { slug: 'testes', label: 'Testes e qualidade', icon: 'FlaskConical', status: 'parcial', permission: 'quality.view', legacyHref: '/testes', description: 'Validações, requisitos e não conformidades.' },
      { slug: 'conhecimento', label: 'Base de conhecimento', icon: 'BookOpen', status: 'parcial', permission: 'knowledge.view', legacyHref: '/conhecimento', description: 'Wiki interna: guias, procedimentos e lições.' },
    ],
  },
  {
    // R1: Oficina + Ferramentas + Estoque num hub só (quem retira peça usa
    // os três na mesma visita física), permissões por aba preservadas.
    slug: 'oficina-estoque', href: '/oficina-e-estoque', label: 'Oficina e estoque', shortLabel: 'Oficina', icon: 'Wrench', group: 'Carro', defaultTab: 'oficina',
    tabs: [
      { slug: 'oficina', label: 'Oficina', icon: 'Wrench', status: 'parcial', permission: 'workshop.view', legacyHref: '/oficina', description: 'Bancadas, reservas e rotina da oficina.' },
      { slug: 'ferramentas', label: 'Ferramentas', icon: 'Hammer', status: 'parcial', permission: 'tools.view', legacyHref: '/ferramentas', description: 'Ferramental da oficina e responsáveis.' },
      { slug: 'estoque', label: 'Estoque', icon: 'Package', status: 'completo', permission: 'inventory.view', legacyHref: '/estoque', description: 'Peças e materiais com localização física e histórico.' },
    ],
  },
  {
    slug: 'financeiro', href: '/financeiro', label: 'Financeiro', icon: 'Wallet', group: 'Gestão', defaultTab: 'financeiro',
    tabs: [
      { slug: 'financeiro', label: 'Financeiro', icon: 'Wallet', status: 'parcial', permission: 'finance.view', description: 'Receitas, despesas e orçamento (acesso restrito).' },
      // R1: Compras era hub próprio (/compras); compra é fluxo financeiro
      // com aprovação. Permissão por aba: quem só compra não ganha a aba
      // Financeiro, e quem só vê financeiro não ganha Compras. O módulo já
      // aceitava quem só solicita (purchases.request); a aba reflete isso
      // para não esconder função existente de membro com solicitação.
      { slug: 'compras', label: 'Compras', icon: 'ShoppingCart', status: 'parcial', permission: ['purchases.view', 'purchases.request', 'purchases.approve'], legacyHref: '/compras', description: 'Compras por subsistema, com total estimado e aprovação.' },
      { slug: 'patrocinios', label: 'Patrocínios', icon: 'Handshake', status: 'parcial', permission: 'sponsors.view', legacyHref: '/patrocinios', description: 'Funil de patrocinadores e interações.' },
    ],
  },
  {
    slug: 'equipe', href: '/equipe', label: 'Equipe', icon: 'Users', group: 'Gestão', defaultTab: 'membros',
    tabs: [
      { slug: 'membros', label: 'Membros', icon: 'Users', status: 'completo', permission: 'members.view_directory', legacyHref: '/membros', description: 'Nossa equipe: diretório, cargos, subsistemas e organograma.' },
      { slug: 'pilotos', label: 'Pilotos', icon: 'Flag', status: 'parcial', permission: 'drivers.view', legacyHref: '/pilotos', description: 'Habilitação, aptidão e treinos (acesso restrito).' },
      { slug: 'processos-seletivos', label: 'Processos seletivos', icon: 'UserPlus', status: 'parcial', permission: 'recruitment.view', legacyHref: '/processos-seletivos', description: 'Seletivos e candidatos por etapa.' },
    ],
  },
  {
    slug: 'competicoes', href: '/competicoes', label: 'Competições', icon: 'Trophy', group: 'Gestão', defaultTab: 'competicoes',
    tabs: [
      { slug: 'competicoes', label: 'Competições', icon: 'Trophy', status: 'parcial', permission: 'competitions.view', description: 'Etapas Baja SAE, prazos e checklists.' },
    ],
  },
  {
    slug: 'administracao', href: '/administracao', label: 'Administração', icon: 'ShieldCheck', group: 'Gestão', defaultTab: 'administracao',
    tabs: [
      { slug: 'relatorios', label: 'Relatórios', icon: 'BarChart3', status: 'parcial', permission: 'reports.view', legacyHref: '/relatorios', description: 'Resumos derivados dos registros, com exportação.' },
      { slug: 'configuracoes', label: 'Configurações', icon: 'Settings', status: 'parcial', legacyHref: '/configuracoes', description: 'Perfil, senha, tema e preferências.' },
      { slug: 'administracao', label: 'Administração', icon: 'ShieldCheck', status: 'parcial', permission: 'admin.access', description: 'Aprovações, cargos, convites e auditoria.' },
      // P1 (seções 9–11): os selos COMPLETO/PARCIAL saíram das abas e dos
      // títulos cotidianos; o estado de cada funcionalidade vive aqui,
      // derivado de `status` desta fonte + modo demo/Supabase + status do
      // CalangoGPT. Só admin.access: é área administrativa, não vitrine.
      { slug: 'status', label: 'Status da Plataforma', icon: 'Activity', status: 'parcial', permission: 'admin.access', description: 'Funcionalidades disponíveis e experimentais, dependências de configuração, serviços indisponíveis, versão e histórico resumido.' },
      // R1: a aba "Em breve" saiu — as 3 prévias superadas (Telemetria,
      // Radar de conformidade, Passaporte do bajeiro) foram removidas e
      // não restou prévia legítima. Nenhuma função real foi removida.
    ],
  },
];

// Destinos sensatos das prévias removidas na R1 (sem 404 e sem fingir que
// a prévia virou função): cada rota antiga cai no módulo real mais próximo
// do assunto.
//   telemetria   -> Testes e qualidade (onde dado de pista/teste é tratado)
//   conformidade -> Mapa de Dependências (o Radar de Gargalos cobre o radar)
//   passaporte   -> Equipe › Membros (trajetória vive no diretório/perfil)
//   garagem-virtual -> Modelo CAD (já era assim; a prévia evoluiu)
//   calango-ai   -> CalangoGPT (já era assim; a prévia virou hub)
export const REMOVED_PREVIEW_DESTINATIONS: Record<string, string> = {
  telemetria: '/engenharia?aba=testes',
  conformidade: '/engenharia?aba=mapa-dependencias',
  passaporte: '/equipe?aba=membros',
};

// Rotas antigas -> hub+aba exata (redirect 307 em next.config.js, espelho
// conferido por scripts/test-nav.mjs). As bases que continuam hub
// (/inicio, /projetos, /cali, /ideias, /prototipos, /subsistemas,
// /engenharia, /financeiro, /equipe, /competicoes, /administracao) não
// redirecionam: a própria base abre a aba padrão ou a primeira permitida.
export interface LegacyRedirect {
  source: string;
  destination: string;
  // Redirect condicionado à query (next.config `has`): URLs canônicas
  // antigas cuja aba difere da aba do redirect genérico da base
  // (/oficina?aba=ferramentas) e a antiga aba Em breve. Vem ANTES do
  // redirect genérico da mesma base: o Next usa o primeiro que casa.
  hasQuery?: Record<string, string>;
}

export const LEGACY_REDIRECTS: LegacyRedirect[] = [
  { source: '/dashboard', destination: '/inicio?aba=dashboard' },
  { source: '/minhas-atividades', destination: '/inicio?aba=minhas-atividades' },
  { source: '/calendario', destination: '/inicio?aba=calendario' },
  { source: '/comunicados', destination: '/inicio?aba=comunicados' },
  { source: '/lembretes', destination: '/inicio?aba=lembretes' },
  { source: '/modelo-cad', destination: '/engenharia?aba=modelo-cad' },
  { source: '/testes', destination: '/engenharia?aba=testes' },
  { source: '/conhecimento', destination: '/engenharia?aba=conhecimento' },
  { source: '/mapa-dependencias', destination: '/engenharia?aba=mapa-dependencias' },
  { source: '/oficina', hasQuery: { aba: 'ferramentas' }, destination: '/oficina-e-estoque?aba=ferramentas' },
  { source: '/oficina', destination: '/oficina-e-estoque?aba=oficina' },
  { source: '/ferramentas', destination: '/oficina-e-estoque?aba=ferramentas' },
  { source: '/estoque', destination: '/oficina-e-estoque?aba=estoque' },
  { source: '/compras', destination: '/financeiro?aba=compras' },
  { source: '/patrocinios', destination: '/financeiro?aba=patrocinios' },
  { source: '/membros', destination: '/equipe?aba=membros' },
  { source: '/pilotos', destination: '/equipe?aba=pilotos' },
  { source: '/processos-seletivos', destination: '/equipe?aba=processos-seletivos' },
  { source: '/relatorios', destination: '/administracao?aba=relatorios' },
  { source: '/configuracoes', destination: '/administracao?aba=configuracoes' },
  { source: '/futuro/calango-ai', destination: '/cali?aba=conversa' },
  { source: '/futuro/telemetria', destination: REMOVED_PREVIEW_DESTINATIONS.telemetria },
  { source: '/futuro/conformidade', destination: REMOVED_PREVIEW_DESTINATIONS.conformidade },
  { source: '/futuro/passaporte', destination: REMOVED_PREVIEW_DESTINATIONS.passaporte },
  { source: '/futuro/garagem-virtual', destination: '/engenharia?aba=modelo-cad' },
  // Antiga aba Em breve (link guardado/compartilhado): destino sensato da
  // prévia, sem depender de redirect no cliente.
  { source: '/administracao', hasQuery: { aba: 'em-breve', modulo: 'telemetria' }, destination: REMOVED_PREVIEW_DESTINATIONS.telemetria },
  { source: '/administracao', hasQuery: { aba: 'em-breve', modulo: 'conformidade' }, destination: REMOVED_PREVIEW_DESTINATIONS.conformidade },
  { source: '/administracao', hasQuery: { aba: 'em-breve', modulo: 'passaporte' }, destination: REMOVED_PREVIEW_DESTINATIONS.passaporte },
  { source: '/administracao', hasQuery: { aba: 'em-breve' }, destination: '/administracao?aba=configuracoes' },
];

export type HasPermission = (permission: Permission) => boolean;

export function findHub(slug: string): Hub | undefined {
  return HUBS.find((h) => h.slug === slug);
}

export function findHubByPathname(pathname: string): Hub | undefined {
  return HUBS.find((h) => pathname === h.href || pathname.startsWith(`${h.href}/`));
}

export function tabPermitted(tab: HubTab, has: HasPermission): boolean {
  if (!tab.permission) return true;
  const list = Array.isArray(tab.permission) ? tab.permission : [tab.permission];
  return list.some((p) => has(p));
}

export function permittedTabs(hub: Hub, has: HasPermission): HubTab[] {
  return hub.tabs.filter((t) => tabPermitted(t, has));
}

/** Hubs que a pessoa pode ver: pelo menos uma aba permitida. */
export function visibleHubs(has: HasPermission): Hub[] {
  return HUBS.filter((h) => permittedTabs(h, has).length > 0);
}

/** URL canônica de uma aba: hub de aba única não carrega ?aba=. */
export function tabHref(hub: Hub, tab: HubTab): string {
  return hub.tabs.length === 1 ? hub.href : `${hub.href}?aba=${tab.slug}`;
}

/**
 * URL de entrada do hub (sidebar, barra mobile, breadcrumb): aba padrão se
 * permitida, senão a primeira aba permitida. null = hub oculto.
 */
export function hubEntryHref(hub: Hub, has: HasPermission): string | null {
  const allowed = permittedTabs(hub, has);
  if (!allowed.length) return null;
  const tab = allowed.find((t) => t.slug === hub.defaultTab) ?? allowed[0];
  return tabHref(hub, tab);
}

export type HubResolution =
  | { state: 'ok'; hub: Hub; permitted: HubTab[]; active: HubTab }
  | { state: 'restricted'; hub: Hub; permitted: HubTab[]; requested: HubTab }
  | { state: 'invalid-tab'; hub: Hub; permitted: HubTab[]; requestedSlug: string }
  | { state: 'hidden'; hub: Hub; permitted: HubTab[] };

/**
 * Resolve hub + ?aba= para a pessoa atual. Sem ?aba= abre a aba padrão
 * (ou a primeira permitida). Aba existente sem permissão = 'restricted'
 * (o conteúdo não é renderizado). Aba inexistente = 'invalid-tab'.
 */
export function resolveHubTab(
  hubSlug: string,
  aba: string | null | undefined,
  has: HasPermission,
): HubResolution | undefined {
  const hub = findHub(hubSlug);
  if (!hub) return undefined;
  const permitted = permittedTabs(hub, has);
  if (!permitted.length) return { state: 'hidden', hub, permitted };
  if (!aba) {
    const active = permitted.find((t) => t.slug === hub.defaultTab) ?? permitted[0];
    return { state: 'ok', hub, permitted, active };
  }
  const requested = hub.tabs.find((t) => t.slug === aba);
  if (!requested) return { state: 'invalid-tab', hub, permitted, requestedSlug: aba };
  if (!tabPermitted(requested, has)) return { state: 'restricted', hub, permitted, requested };
  return { state: 'ok', hub, permitted, active: requested };
}

/** Hub + aba para breadcrumb/busca a partir de pathname + ?aba=. */
export function findHubTab(
  pathname: string,
  aba: string | null | undefined,
  has: HasPermission,
): { hub: Hub; tab: HubTab | null } | undefined {
  const hub = findHubByPathname(pathname);
  if (!hub) return undefined;
  if (hub.tabs.length === 1) return { hub, tab: null };
  const resolution = resolveHubTab(hub.slug, aba, has);
  // Aba restrita/inexistente não entra na trilha: não anuncia o que a
  // pessoa não pode abrir.
  return { hub, tab: resolution?.state === 'ok' ? resolution.active : null };
}

/** Todas as abas permitidas, achatadas (busca global cai na aba exata). */
export function searchableTabs(
  has: HasPermission,
): { hub: Hub; tab: HubTab; href: string }[] {
  return HUBS.flatMap((hub) =>
    permittedTabs(hub, has).map((tab) => ({ hub, tab, href: tabHref(hub, tab) })),
  );
}

// Hubs principais da barra mobile (4 + "Mais" com todos os demais no
// drawer), na nova ordem de uso: Início, Projetos e CalangoGPT do dia a
// dia + Oficina e estoque para o acesso físico rápido (retirar peça no
// celular). Se um principal não for permitido, completa com os próximos
// hubs visíveis na ordem da sidebar — sem overflow e sem buraco.
export const MOBILE_PRIMARY_SLUGS = ['inicio', 'projetos', 'cali', 'oficina-estoque'];

export function mobilePrimaryHubs(has: HasPermission): Hub[] {
  const visible = visibleHubs(has);
  const primary = MOBILE_PRIMARY_SLUGS
    .map((slug) => visible.find((h) => h.slug === slug))
    .filter((h): h is Hub => Boolean(h));
  for (const hub of visible) {
    if (primary.length >= 4) break;
    if (!primary.includes(hub)) primary.push(hub);
  }
  return primary.slice(0, 4);
}

/**
 * Normaliza um href guardado (notificação antiga no banco/localStorage)
 * para a URL nova, sem depender do redirect HTTP. Hrefs já novos e
 * externos passam intactos. Parâmetros da URL antiga vencem os do destino
 * (ex.: /oficina?aba=ferramentas cai na aba Ferramentas do hub novo, não
 * na aba Oficina do redirect da base). A antiga aba Em breve
 * (/administracao?aba=em-breve&modulo=<slug>) cai no destino sensato da
 * prévia removida; sem módulo, cai em Configurações.
 */
export function resolveLegacyHref(href: string): string {
  const [path, query] = href.split('?', 2);
  const params = new URLSearchParams(query ?? '');
  if (path === '/administracao' && params.get('aba') === 'em-breve') {
    const modulo = params.get('modulo') ?? '';
    return REMOVED_PREVIEW_DESTINATIONS[modulo] ?? '/administracao?aba=configuracoes';
  }
  const hit = LEGACY_REDIRECTS.find((r) => r.source === path
    && (!r.hasQuery || Object.entries(r.hasQuery)
      .every(([key, value]) => params.get(key) === value)));
  if (!hit) return href;
  if (!query) return hit.destination;
  const [destPath, destQuery] = hit.destination.split('?', 2);
  const merged = new URLSearchParams(destQuery ?? '');
  params.forEach((value, key) => merged.set(key, value));
  // ?modulo= era só o destaque do cartão no Em breve; não carrega adiante.
  merged.delete('modulo');
  const qs = merged.toString();
  return qs ? `${destPath}?${qs}` : destPath;
}

// ---------------------------------------------------------------------------
// P1 — abas compactas com overflow "Mais" (components/hub-view.tsx mede as
// larguras reais e chama isto): cabem `fitsCount` abas; a ativa é
// priorizada — se ela cairia no overflow, entra no lugar da última visível
// (que vai para o "Mais"), nunca some da barra.
// ---------------------------------------------------------------------------
export function partitionOverflowTabs<T extends { slug: string }>(
  tabs: T[],
  activeSlug: string | null,
  fitsCount: number,
): { visible: T[]; overflow: T[] } {
  if (fitsCount >= tabs.length) return { visible: [...tabs], overflow: [] };
  const count = Math.max(1, fitsCount);
  const visible = tabs.slice(0, count);
  const active = tabs.find((t) => t.slug === activeSlug);
  if (active && !visible.includes(active)) {
    visible[count - 1] = active;
  }
  const visibleSet = new Set(visible);
  return { visible, overflow: tabs.filter((t) => !visibleSet.has(t)) };
}

// ---------------------------------------------------------------------------
// P1 — temporada do cabeçalho com efeito consistente: protótipo é o elo
// (prototypes.season_id). Escolher temporada restringe o seletor de
// protótipo aos carros dela e limpa uma seleção de outra temporada — é o
// filtro que Projetos/Dashboard já consomem (selectedPrototypeId), sem
// fingir filtro em módulo cujo registro não tem season_id/protótipo.
// ---------------------------------------------------------------------------
export interface SeasonPrototypeRef { id: string; season_id?: string | null }

export function prototypesForSeason<T extends SeasonPrototypeRef>(
  prototypes: T[],
  seasonId: string | null,
): T[] {
  if (!seasonId) return [...prototypes];
  return prototypes.filter((p) => p.season_id === seasonId);
}

/** Seleção de protótipo válida para a temporada (null se for de outra). */
export function prototypeSelectionForSeason(
  prototypes: SeasonPrototypeRef[],
  seasonId: string | null,
  prototypeId: string | null,
): string | null {
  if (!prototypeId || !seasonId) return prototypeId;
  const proto = prototypes.find((p) => p.id === prototypeId);
  return proto && proto.season_id === seasonId ? prototypeId : null;
}
