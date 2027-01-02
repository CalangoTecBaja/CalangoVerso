import type { Permission } from './types';

export type ModuleStatus = 'completo' | 'parcial' | 'planejado';

// ---------------------------------------------------------------------------
// Fonte única da navegação (R1 — reorganização visível, 2026-12-23).
//
// Antes (Onda A + CalangoGPT): 15 hubs / 33 abas, na ordem do spec original.
// Agora: 17 hubs / 42 abas, ordenados por frequência de uso, em 3 grupos:
//   Dia a dia: Início, Projetos, CalangoGPT, Repositório de Ideias (RIC),
//              Regulamento, Documentos e assinaturas (0073),
//              Formulários e pesquisas (0085)
//   Carro:     Protótipos, Subsistemas, Engenharia, Oficina e estoque
//   Gestão:    Financeiro, Patrocínios, Equipe, NAAB, Competições,
//              Administração. NAAB (0055) é hub próprio na barra
//              lateral: registro para a liderança de RH, visível só
//              para quem enviou e para essa liderança.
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
//   hub de aba única  -> /ideias
//   hub com abas      -> /inicio?aba=calendario
// Mapa mora em Projetos (pedido do Marcelo, 2026-12-27): gargalo é
// leitura de projeto e tarefa, não de documento. Link antigo de
// Engenharia com ?aba=mapa-dependencias redireciona preservando o
// recorte (LEGACY_REDIRECTS abaixo).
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
  // Descrição de escopo: aparece onde ajuda a escolher (busca, menu
  // "Mais", tooltip), nunca no cabeçalho da aba (C2).
  description: string;
  // C2, fonte única da linha do cabeçalho: regra curta que a pessoa
  // precisa saber antes de agir, exibida pelo PageHeader via
  // tabHeader(). Sem headerRule, o cabeçalho é só título e ações:
  // descrição de escopo repetida não volta para o topo. Texto novo
  // aqui só reaproveitando regra já declarada na aba, sem inventar.
  headerRule?: string;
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
      { slug: 'lembretes', label: 'Lembretes', icon: 'BellRing', status: 'completo', permission: 'dashboard.view', legacyHref: '/lembretes', description: 'Seus lembretes, só seus: vencimento e ligação a tarefa ou competição.', headerRule: 'Só você vê os seus lembretes. Nem Capitania nem administrador leem lembrete alheio.' },
    ],
  },
  {
    slug: 'projetos', href: '/projetos', label: 'Projetos', icon: 'KanbanSquare', group: 'Dia a dia', defaultTab: 'projetos',
    tabs: [
      { slug: 'projetos', label: 'Projetos', icon: 'KanbanSquare', status: 'completo', permission: 'projects.view', description: 'Kanban, lista, calendário e linha do tempo.', headerRule: 'Bloqueada só conclui após as dependências.' },
      // Mapa em Projetos desde 2026-12-27 (era aba de Engenharia).
      // Permissão continua engineering.view, a mesma de antes da
      // mudança de hub: ninguém ganha nem perde o Mapa por ele ter
      // mudado de casa (trainee segue sem a aba, como antes).
      { slug: 'mapa-dependencias', label: 'Mapa', icon: 'Network', status: 'completo', permission: 'engineering.view', legacyHref: '/mapa-dependencias', description: 'O que trava o carro, quem espera quem e a sequência que não pode atrasar. Depende de dependências cadastradas.', headerRule: 'O que trava o carro, quem espera quem e a sequência que não pode atrasar. Depende de dependências cadastradas.' },
    ],
  },
  {
    slug: 'cali', href: '/cali', label: 'CalangoGPT', icon: 'Bot', group: 'Dia a dia', defaultTab: 'conversa',
    tabs: [
      { slug: 'conversa', label: 'Conversa', icon: 'Bot', status: 'parcial', permission: 'ai.use', description: 'Conversa com provedor configurado ou modo local identificado pelo servidor.', headerRule: 'Só respondo com o que você pode abrir.' },
      { slug: 'memoria', label: 'Memória', icon: 'Brain', status: 'parcial', permission: 'ai.use', description: 'Aprovação humana; recursos dependem do provedor e do escopo. Nada sensível.', headerRule: 'Aprovação humana por escopo, nunca pela própria pessoa. Nada sensível; exclua as suas quando o banco permite (LGPD).' },
      { slug: 'rascunhos', label: 'Rascunhos', icon: 'FileText', status: 'parcial', permission: 'ai.use', description: 'Rascunhos para revisão humana; recursos dependem do provedor.', headerRule: 'Só registros que você pode abrir. Revisão humana, nunca oficial.' },
      { slug: 'base-indexada', label: 'Base indexada', icon: 'BookOpen', status: 'parcial', permission: 'ai.use', description: 'Busca por termos ou embeddings configurados, com citação e permissão.', headerRule: 'Só fontes publicadas que você pode abrir. Permissão verificada antes da busca.' },
      { slug: 'controle', label: 'Control Center', icon: 'Gauge', status: 'parcial', permission: ['ai.manage_settings', 'ai.view_usage'], description: 'Uso e limites conforme a configuração de provedor e preços.', headerRule: 'Sem conversa alheia. Chave só no servidor.' },
    ],
  },
  {
    slug: 'ideias', href: '/ideias', label: 'Repositório de Ideias (RIC)', shortLabel: 'RIC', icon: 'Lightbulb', group: 'Dia a dia', defaultTab: 'ideias',
    tabs: [
      { slug: 'ideias', label: 'Repositório de Ideias (RIC)', icon: 'Lightbulb', status: 'completo', permission: 'dashboard.view', description: 'Submeter, adotar e acompanhar ideias.' },
    ],
  },
  {
    // Regulamento (pedido do Marcelo, 2026-12-27): hub próprio na
    // barra lateral principal, leitura online e download do PDF
    // para todo membro aprovado. Saiu da página de subsistema, onde
    // ficava repetido nos sete. dashboard.view é a permissão que
    // todo cargo ativo tem, trainee e orientador incluídos.
    slug: 'regulamento', href: '/regulamento', label: 'Regulamento', icon: 'Scale', group: 'Dia a dia', defaultTab: 'regulamento',
    tabs: [
      { slug: 'regulamento', label: 'Regulamento', icon: 'Scale', status: 'completo', permission: 'dashboard.view', description: 'Regulamento da competição: leitura online e download do PDF oficial.' },
    ],
  },
  {
    // Documentos e assinaturas (0073): hub próprio no Dia a dia,
    // depois de Regulamento. Todo membro ativo abre Para assinar e
    // Meus documentos (dashboard.view, trainee e orientador
    // incluídos, porque qualquer pessoa pode ser chamada a
    // assinar). Coletas e Modelos são de quem cria coleta
    // (signatures.create: comando, gerente e líder no escopo) ou
    // acompanha todas (signatures.manage_all: comando). O selo
    // técnico não recebe nenhuma permissão de assinatura.
    slug: 'documentos-assinaturas', href: '/documentos-e-assinaturas',
    label: 'Documentos e assinaturas', shortLabel: 'Assinaturas',
    icon: 'FileSignature', group: 'Dia a dia', defaultTab: 'para-assinar',
    tabs: [
      { slug: 'para-assinar', label: 'Para assinar', icon: 'FileSignature', status: 'completo', permission: 'dashboard.view', description: 'Documentos para baixar, assinar no Gov e subir, por prazo.', headerRule: 'Baixe a cópia, assine na Assinatura Eletrônica gov.br e suba a versão assinada. Não há assinatura direto no site.' },
      { slug: 'meus-documentos', label: 'Meus documentos', icon: 'FileText', status: 'completo', permission: 'dashboard.view', description: 'Assinados, recusas e dispensas seus, com PDF e verificação por código.' },
      { slug: 'coletas', label: 'Coletas', icon: 'ClipboardList', status: 'completo', permission: ['signatures.create', 'signatures.manage_all'], description: 'Progresso, faltantes, lembrete, prazo e encerramento das coletas que você conduz.' },
      { slug: 'modelos', label: 'Modelos', icon: 'FileCog', status: 'completo', permission: 'signatures.create', description: 'Modelos reutilizáveis com campos e versões congeladas por coleta.' },
    ],
  },
  {
    // Formulários e pesquisas (0085): hub próprio no Dia a dia,
    // depois de Documentos e assinaturas. Todo membro ativo abre
    // Para responder (dashboard.view, trainee e orientador
    // incluídos, porque qualquer pessoa pode estar no público).
    // Meus formulários e Modelos são de quem cria (forms.create:
    // comando, gerente e líder no escopo) ou acompanha todos
    // (forms.manage_all: comando). O selo técnico não recebe
    // nenhuma permissão de formulário e não lê resposta por selo.
    slug: 'formularios-pesquisas', href: '/formularios-e-pesquisas',
    label: 'Formulários e pesquisas', shortLabel: 'Formulários',
    icon: 'ListChecks', group: 'Dia a dia', defaultTab: 'para-responder',
    tabs: [
      { slug: 'para-responder', label: 'Para responder', icon: 'ListChecks', status: 'completo', permission: 'dashboard.view', description: 'Formulários abertos para você na janela do seu grupo, com rascunho salvo.', headerRule: 'Pesquisa anônima grava a resposta sem vínculo com você. Em grupo pequeno, horário e ordem ainda podem sugerir quem respondeu.' },
      { slug: 'meus-formularios', label: 'Meus formulários', icon: 'ClipboardList', status: 'completo', permission: ['forms.create', 'forms.manage_all'], description: 'Criar, abrir, gerir público e grupos, acompanhar respostas e faltantes, exportar.' },
      { slug: 'modelos', label: 'Modelos', icon: 'FileCog', status: 'completo', permission: 'forms.create', description: 'Modelos reutilizáveis de formulário, em rascunho até ativar.' },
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
      { slug: 'modelo-cad', label: 'Modelo CAD', icon: 'Box', status: 'completo', permission: 'engineering.view', legacyHref: '/modelo-cad', description: 'Modelo atual em 3D/2D, normal ou explodido, por subsistema.' },
      { slug: 'documentacao', label: 'Documentação', icon: 'FileCog', status: 'completo', permission: 'engineering.view', description: 'Documentos técnicos, versões e revisões.' },
      { slug: 'testes', label: 'Testes', icon: 'FlaskConical', status: 'completo', permission: 'quality.view', legacyHref: '/testes', description: 'Validações, requisitos e não conformidades.' },
      { slug: 'conhecimento', label: 'Conhecimento', icon: 'BookOpen', status: 'completo', permission: 'knowledge.view', legacyHref: '/conhecimento', description: 'Wiki interna: guias, procedimentos e lições.' },
    ],
  },
  {
    // R1: Oficina + Ferramentas + Estoque num hub só. OR6: Oficina e
    // Ferramentas eram duas listas do mesmo ferramental e viraram uma
    // aba só (situação, responsável, cadastro e edição); quem tinha
    // workshop.view ou tools.view continua entrando, e ?aba=ferramentas
    // antigo cai na aba fundida pelo alias TAB_ALIASES abaixo.
    slug: 'oficina-estoque', href: '/oficina-e-estoque', label: 'Oficina e estoque', shortLabel: 'Oficina', icon: 'Wrench', group: 'Carro', defaultTab: 'oficina',
    tabs: [
      { slug: 'oficina', label: 'Oficina e ferramentas', icon: 'Wrench', status: 'completo', permission: ['workshop.view', 'tools.view'], legacyHref: '/oficina', description: 'Ferramental da oficina: situação, responsável, cadastro e edição.', headerRule: 'Sem rotina de bancadas ou reservas: isso não existe na plataforma.' },
      { slug: 'estoque', label: 'Estoque', icon: 'Package', status: 'completo', permission: 'inventory.view', legacyHref: '/estoque', description: 'Peças e materiais com localização física e histórico.', headerRule: 'Saldo nunca negativo.' },
    ],
  },
  {
    slug: 'financeiro', href: '/financeiro', label: 'Financeiro', icon: 'Wallet', group: 'Gestão', defaultTab: 'financeiro',
    tabs: [
      // Financeiro (0047): a aba abre para a equipe com dashboard
      // agregado. Lançamento individual só Capitania, Vice-capitania
      // e liderança do núcleo Financeiro (finance.view derivado).
      { slug: 'financeiro', label: 'Financeiro', icon: 'Wallet', status: 'completo', permission: 'dashboard.view', description: 'Saldo, meta de arrecadação do mês, contas a pagar, gastos por subsistema. Lançamentos restritos.' },
      // R1: Compras era hub próprio (/compras); compra é fluxo financeiro
      // com aprovação. Permissão por aba: quem só compra não ganha a aba
      // Financeiro, e quem só vê financeiro não ganha Compras. O módulo já
      // aceitava quem só solicita (purchases.request); a aba reflete isso
      // para não esconder função existente de membro com solicitação.
      { slug: 'compras', label: 'Compras', icon: 'ShoppingCart', status: 'completo', permission: ['purchases.view', 'purchases.request', 'purchases.approve'], legacyHref: '/compras', description: 'Por subsistema, com total estimado e aprovação.' },
      { slug: 'patrocinios', label: 'Verba de patrocínios', icon: 'Handshake', status: 'completo', permission: 'finance.view', description: 'Verba conseguida por patrocínio, lida do registro da Gestão. Só acesso completo ao Financeiro.', headerRule: 'Verba conseguida por patrocínio, lida do registro da Gestão. Cadastro e status ficam em Patrocínios, no grupo Gestão.' },
    ],
  },
  {
    // Patrocínios na Gestão (0046): casa do relacionamento com a
    // empresa, leitura da equipe. Contato e valor financeiro seguem
    // restritos no módulo e no banco. A aba homônima do Financeiro só
    // lê a verba projetada daqui, sem cadastro duplicado.
    slug: 'patrocinios', href: '/patrocinios', label: 'Patrocínios', icon: 'Handshake', group: 'Gestão', defaultTab: 'patrocinios',
    tabs: [
      { slug: 'patrocinios', label: 'Patrocínios', icon: 'Handshake', status: 'completo', permission: 'dashboard.view', description: 'Todos os patrocínios, status, tipos de apoio e contrapartidas.', headerRule: 'A verba financeira entra no Financeiro a partir daqui, sem cadastro duplicado.' },
    ],
  },
  {
    slug: 'equipe', href: '/equipe', label: 'Equipe', icon: 'Users', group: 'Gestão', defaultTab: 'membros',
    tabs: [
      { slug: 'membros', label: 'Membros', icon: 'Users', status: 'completo', permission: 'members.view_directory', legacyHref: '/membros', description: 'Diretório, cargos e organograma.' },
      // Lista completa só Capitania, Vice-capitania e Orientador
      // (drivers.view); quem tem a função Piloto abre a própria ficha
      // (drivers.own, lib/hierarquia.ts). Piloto é função, não cargo.
      { slug: 'pilotos', label: 'Pilotos', icon: 'Flag', status: 'completo', permission: ['drivers.view', 'drivers.own' as Permission], legacyHref: '/pilotos', description: 'Habilitação, aptidão e treinos. Lista completa restrita ao comando e ao Orientador; piloto vê a própria ficha.' },
      { slug: 'processos-seletivos', label: 'Seletivos', icon: 'UserPlus', status: 'completo', permission: 'recruitment.view', legacyHref: '/processos-seletivos', description: 'Candidatos por etapa.', headerRule: 'Banco de talentos do site segue independente.' },
    ],
  },
  {
    // NAAB (0055): Núcleo de Apoio e Acolhimento ao Bajeiro. Toda
    // pessoa ativa abre a aba para registrar e ver os próprios
    // registros; a caixa completa é só da liderança atual de RH,
    // imposto no servidor. Capitania, Vice, Gerente e selo não
    // leem registro alheio por cargo ou selo.
    slug: 'naab', href: '/naab', label: 'NAAB', icon: 'HeartHandshake', group: 'Gestão', defaultTab: 'naab',
    tabs: [
      { slug: 'naab', label: 'NAAB', icon: 'HeartHandshake', status: 'completo', permission: 'dashboard.view', description: 'Núcleo de Apoio e Acolhimento ao Bajeiro: registro para a liderança de Recursos Humanos e conversa agendada.', headerRule: 'Só você e a liderança atual de RH veem o seu registro. A liderança vê quem mandou: não é anônimo.' },
    ],
  },
  {
    slug: 'competicoes', href: '/competicoes', label: 'Competições', icon: 'Trophy', group: 'Gestão', defaultTab: 'competicoes',
    tabs: [
      { slug: 'competicoes', label: 'Competições', icon: 'Trophy', status: 'completo', permission: 'competitions.view', description: 'Etapas Baja SAE, prazos e checklists.' },
    ],
  },
  {
    slug: 'administracao', href: '/administracao', label: 'Administração', icon: 'ShieldCheck', group: 'Gestão', defaultTab: 'administracao',
    tabs: [
      { slug: 'relatorios', label: 'Relatórios', icon: 'BarChart3', status: 'completo', permission: 'reports.view', legacyHref: '/relatorios', description: 'Resumos dos registros, com exportação.' },
      { slug: 'configuracoes', label: 'Configurações', icon: 'Settings', status: 'completo', legacyHref: '/configuracoes', description: 'Perfil, senha, tema e preferências.' },
      // Aprovação e cargos são do comando (members.approve: Capitania e
      // Vice-capitania); status, configuração e logs são do selo técnico
      // (admin.access). A aba abre para os dois, com seções separadas.
      { slug: 'administracao', label: 'Administração', icon: 'ShieldCheck', status: 'completo', permission: ['members.approve' as Permission, 'admin.access'], description: 'Aprovações do comando; solicitação de cargo autorizada por administrador.' },
      // P1 (seções 9–11): os selos COMPLETO/PARCIAL saíram das abas e dos
      // títulos cotidianos; o estado de cada funcionalidade vive aqui,
      // derivado de `status` desta fonte + modo demo/Supabase + status do
      // CalangoGPT. Só o selo técnico (admin.access): status da
      // plataforma é manutenção do sistema, não comando da equipe.
      { slug: 'status', label: 'Status', icon: 'Activity', status: 'completo', permission: 'admin.access', description: 'Ambiente, esquema, serviços e decisões pendentes.' },
      // R1: a aba "Em breve" saiu — as 3 prévias superadas (Telemetria,
      // Radar de conformidade, Passaporte do bajeiro) foram removidas e
      // não restou prévia legítima. Nenhuma função real foi removida.
    ],
  },
];

// Destinos sensatos das prévias removidas na R1 (sem 404 e sem fingir que
// a prévia virou função): cada rota antiga cai no módulo real mais próximo
// do assunto.
//   telemetria   -> Testes (onde dado de pista/teste é tratado)
//   conformidade -> Mapa (quem trava quem cobre o radar)
//   passaporte   -> Equipe › Membros (trajetória vive no diretório/perfil)
//   garagem-virtual -> Modelo CAD (já era assim; a prévia evoluiu)
//   calango-ai   -> CalangoGPT (já era assim; a prévia virou hub)
export const REMOVED_PREVIEW_DESTINATIONS: Record<string, string> = {
  telemetria: '/engenharia?aba=testes',
  conformidade: '/projetos?aba=mapa-dependencias',
  passaporte: '/equipe?aba=membros',
};

// Rotas antigas -> hub+aba exata (redirect 307 em next.config.js, espelho
// conferido por scripts/test-nav.mjs). As bases que continuam hub
// (/inicio, /projetos, /cali, /ideias, /prototipos, /subsistemas,
// /engenharia, /financeiro, /patrocinios, /equipe, /competicoes,
// /administracao) não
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
  // Notificação da migration 0073 aponta para a forma curta; a rota
  // canônica do hub é /documentos-e-assinaturas.
  { source: '/documentos-assinaturas', destination: '/documentos-e-assinaturas?aba=para-assinar' },
  { source: '/dashboard', destination: '/inicio?aba=dashboard' },
  { source: '/minhas-atividades', destination: '/inicio?aba=minhas-atividades' },
  { source: '/calendario', destination: '/inicio?aba=calendario' },
  { source: '/comunicados', destination: '/inicio?aba=comunicados' },
  { source: '/lembretes', destination: '/inicio?aba=lembretes' },
  { source: '/modelo-cad', destination: '/engenharia?aba=modelo-cad' },
  { source: '/testes', destination: '/engenharia?aba=testes' },
  { source: '/conhecimento', destination: '/engenharia?aba=conhecimento' },
  { source: '/mapa-dependencias', destination: '/projetos?aba=mapa-dependencias' },
  // Mapa mudou de Engenharia para Projetos (2026-12-27): link antigo
  // com recorte (?foco=, ?escopo=, filtros) cai na aba nova com os
  // parâmetros preservados pelo redirect e por resolveLegacyHref.
  { source: '/engenharia', hasQuery: { aba: 'mapa-dependencias' }, destination: '/projetos?aba=mapa-dependencias' },
  { source: '/oficina', hasQuery: { aba: 'ferramentas' }, destination: '/oficina-e-estoque?aba=oficina' },
  { source: '/oficina', destination: '/oficina-e-estoque?aba=oficina' },
  { source: '/ferramentas', destination: '/oficina-e-estoque?aba=oficina' },
  { source: '/estoque', destination: '/oficina-e-estoque?aba=estoque' },
  { source: '/compras', destination: '/financeiro?aba=compras' },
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

/**
 * C2, cabeçalho da aba a partir da fonte única: título é o nome da
 * aba e description é a regra curta (headerRule), quando existe.
 * Uso: <PageHeader {...tabHeader('projetos', 'projetos')} actions={...} />.
 * Linha dinâmica de estado (acesso, modo demo) entra depois do
 * spread, sobrescrevendo description, e é a exceção declarada.
 * Exceções de título fora daqui: saudação do Início, "Nossa equipe"
 * (Membros), slogan de Protótipos na linha de descrição e detalhe
 * de registro (nome do registro).
 */
export function tabHeader(
  hubSlug: string, tabSlug: string,
): { title: string; description?: string } {
  const tab = findHub(hubSlug)?.tabs.find((t) => t.slug === tabSlug);
  if (!tab) return { title: tabSlug };
  return { title: tab.label, description: tab.headerRule };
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
/** Abas fundidas: slug antigo -> slug atual, por hub. Link guardado
 *  com ?aba=ferramentas abre a aba fundida, sem tela morta. */
export const TAB_ALIASES: Record<string, Record<string, string>> = {
  'oficina-estoque': { ferramentas: 'oficina' },
};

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
  const canonical = TAB_ALIASES[hubSlug]?.[aba] ?? aba;
  const requested = hub.tabs.find((t) => t.slug === canonical);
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
  if (!hit) {
    // Link já no hub novo com aba fundida: canonicaliza.
    if (path === '/oficina-e-estoque' && params.get('aba') === 'ferramentas') {
      params.set('aba', 'oficina');
      return `${path}?${params.toString()}`;
    }
    return href;
  }
  if (!query) return hit.destination;
  const [destPath, destQuery] = hit.destination.split('?', 2);
  const merged = new URLSearchParams(destQuery ?? '');
  params.forEach((value, key) => merged.set(key, value));
  // ?modulo= era só o destaque do cartão no Em breve; não carrega adiante.
  merged.delete('modulo');
  if (destPath === '/oficina-e-estoque' && merged.get('aba') === 'ferramentas') {
    merged.set('aba', 'oficina');
  }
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
// filtro que Projetos consome (selectedPrototypeId), sem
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
