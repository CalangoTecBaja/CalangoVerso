import { civilToday } from './format';
import type { HubData } from './types';

// Dados de DEMONSTRAÇÃO. Tudo aqui é fictício e marcado [DEMO] na interface.
// Fatos reais usados (site institucional, 2026-12-23): equipe desde 2017,
// 7 subsistemas, próximo protótipo é o primeiro 4x4 em construção, estrutura
// Capitania/Gerentes/Líderes/Membros/Orientadores. Hierarquia H1+H2:
// Vice-capitania, selo técnico de administrador, função piloto e os
// seis núcleos de Gestão também aparecem marcados [DEMO].
// Nenhum nome, número ou data abaixo é dado oficial da CalangoTec.

const now = Date.now();
const day = 24 * 60 * 60 * 1000;
const iso = (offsetDays: number, hour = 12) => {
  const d = new Date(now + offsetDays * day);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
// Data de nascimento [DEMO] relativa: aniversário a `offsetDays` de hoje,
// `ageYears` anos atrás. Relativa de propósito, para o widget de
// aniversariantes do mês e o calendário sempre terem exemplo fictício.
const birth = (offsetDays: number, ageYears: number) => {
  const d = new Date(now + offsetDays * day);
  d.setFullYear(d.getFullYear() - ageYears);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Cor fixa por subsistema (lib/schedule.ts): 5 do cronograma observado +
// Cálculo Estrutural roxo (herdado da antiga Ergonomia) e Gestão amarelo.
export const DEMO_SUBSYSTEMS = [
  { id: 'sub-estrutura', name: 'Estrutura', slug: 'estrutura', color: '#22C55E' },
  { id: 'sub-freios', name: 'Freios', slug: 'freios', color: '#EC4899' },
  { id: 'sub-suspensao', name: 'Suspensão e direção', slug: 'suspensao-direcao', color: '#3B82F6' },
  { id: 'sub-powertrain', name: 'Powertrain', slug: 'powertrain', color: '#F97316' },
  { id: 'sub-eletronica', name: 'Eletrônica', slug: 'eletronica', color: '#06B6D4' },
  { id: 'sub-calculo-estrutural', name: 'Cálculo Estrutural', slug: 'calculo-estrutural', color: '#A855F7' },
  { id: 'sub-gestao', name: 'Gestão', slug: 'gestao', color: '#FFCC00' },
];

// Capa [DEMO] gerada: desenho declarado, nunca foto real fingindo ser
// do carro demo. No uso real a capa é upload otimizado (bucket privado
// prototipos); no demo, data URL otimizada guardada no registro.
const DEMO_COVER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">'
  + '<rect width="1280" height="720" fill="#0A0A0A"/>'
  + '<rect y="520" width="1280" height="200" fill="#FFCC00"/>'
  + '<text x="64" y="300" font-family="sans-serif" font-size="72" '
  + 'font-weight="bold" fill="#FFCC00">Protótipo [DEMO]</text>'
  + '<text x="64" y="380" font-family="sans-serif" font-size="36" '
  + 'fill="#FFFFFF">Foto de capa fictícia de demonstração</text></svg>');

export function buildDemoData(): HubData {
  return {
    seasons: (() => {
      const year = Number(civilToday().slice(0, 4));
      return [
        {
          id: 'season-atual', name: 'Temporada atual [DEMO]', year,
          is_current: true,
          starts_at: `${year}-01-01`, ends_at: `${year}-12-31`,
        },
        {
          id: 'season-anterior', name: 'Temporada anterior [DEMO]',
          year: year - 1, is_current: false,
          starts_at: `${year - 1}-01-01`, ends_at: `${year - 1}-12-31`,
        },
      ];
    })(),
    subsystems: DEMO_SUBSYSTEMS.map((s, i) => ({
      ...s,
      description: 'Nome editável em Administração [DEMO].',
      leader_id: i === 0 ? 'm-lider' : undefined,
      sort_order: i,
      is_active: true,
    })),
    // Membros [DEMO]: identidade institucional + categorias separadas abaixo
    // (personal/health/emergency). CPFs fictícios sequenciais com dígitos
    // verificadores válidos só para teste (000.000.001-91 etc.) — nenhum
    // dado real. Telefones 90000-000X também fictícios.
    members: [
      { id: 'm-admin', full_name: 'Admin Demo', display_name: 'Admin Demo', email: 'admin@demo.calangoverso', roles: ['membro'], is_system_admin: true, isSystemAdmin: true, subsystem_ids: ['sub-gestao'], primary_subsystem_id: 'sub-gestao', primary_nucleo_id: 'nuc-demo-3', nucleo_ids: ['nuc-demo-3'], nucleo_leader_ids: ['nuc-demo-3'], status: 'ativo', course: 'Engenharia [DEMO]', entry_date: iso(-90).slice(0, 10), entry_season_id: 'season-atual', skills: ['Administração do sistema [DEMO]'], created_at: iso(-90), updated_at: iso(-10) },
      { id: 'm-capitania', full_name: 'Capitania Demo', display_name: 'Capitania Demo', email: 'capitania@demo.calangoverso', roles: ['capitania'], is_system_admin: true, subsystem_ids: ['sub-gestao'], primary_subsystem_id: 'sub-gestao', primary_nucleo_id: 'nuc-demo-5', nucleo_ids: ['nuc-demo-5'], status: 'ativo', course: 'Engenharia de Controle e Automação', entry_date: iso(-90).slice(0, 10), entry_season_id: 'season-atual', skills: ['Gestão de equipe [DEMO]', 'Planejamento [DEMO]'], created_at: iso(-90), updated_at: iso(-5) },
      { id: 'm-vice', full_name: 'Vice-capitania Demo', display_name: 'Vice-capitania Demo', email: 'vice@demo.calangoverso', roles: ['vice-capitania'], subsystem_ids: ['sub-gestao'], primary_subsystem_id: 'sub-gestao', primary_nucleo_id: 'nuc-demo-1', nucleo_ids: ['nuc-demo-1'], nucleo_leader_ids: ['nuc-demo-1'], rh_leader: true, status: 'ativo', course: 'Engenharia [DEMO]', entry_date: iso(-85).slice(0, 10), entry_season_id: 'season-atual', skills: ['Coordenação [DEMO]'], created_at: iso(-85), updated_at: iso(-4) },
      { id: 'm-gerente', full_name: 'Gerente Demo', display_name: 'Gerente Demo', email: 'gerente@demo.calangoverso', roles: ['gerente'], subsystem_ids: ['sub-gestao', 'sub-powertrain'], primary_subsystem_id: 'sub-gestao', primary_nucleo_id: 'nuc-demo-4', nucleo_ids: ['nuc-demo-4'], nucleo_leader_ids: ['nuc-demo-4'], finance_leader: true, status: 'ativo', entry_date: iso(-80).slice(0, 10), entry_season_id: 'season-atual', skills: ['Cronograma [DEMO]'], created_at: iso(-80), updated_at: iso(-7) },
      { id: 'm-lider', full_name: 'Líder Demo', display_name: 'Líder Demo', email: 'lider@demo.calangoverso', roles: ['lider_subsistema'], subsystem_ids: ['sub-estrutura', 'sub-gestao'], primary_subsystem_id: 'sub-estrutura', primary_nucleo_id: 'nuc-demo-4', nucleo_ids: ['nuc-demo-4'], status: 'ativo', entry_date: iso(-70).slice(0, 10), entry_season_id: 'season-atual', skills: ['Soldagem [DEMO]', 'CAD [DEMO]'], created_at: iso(-70), updated_at: iso(-3) },
      { id: 'm-membro', full_name: 'Membro Demo', display_name: 'Membro Demo', email: 'membro@demo.calangoverso', roles: ['membro'], subsystem_ids: ['sub-freios'], primary_subsystem_id: 'sub-freios', status: 'ativo', entry_date: iso(-60).slice(0, 10), entry_season_id: 'season-atual', skills: ['Freios [DEMO]'], created_at: iso(-60), updated_at: iso(-4) },
      { id: 'm-piloto', full_name: 'Piloto Demo', display_name: 'Piloto Demo', email: 'piloto@demo.calangoverso', roles: ['membro'], is_pilot: true, subsystem_ids: ['sub-suspensao'], primary_subsystem_id: 'sub-suspensao', status: 'ativo', entry_date: iso(-55).slice(0, 10), entry_season_id: 'season-atual', skills: ['Pilotagem [DEMO]'], created_at: iso(-55), updated_at: iso(-6) },
      { id: 'm-orientador', full_name: 'Orientador Demo', display_name: 'Orientador Demo', email: 'orientador@demo.calangoverso', roles: ['orientador'], subsystem_ids: [], status: 'ativo', entry_date: iso(-100).slice(0, 10), entry_season_id: 'season-anterior', created_at: iso(-100), updated_at: iso(-20) },
      { id: 'm-trainee', full_name: 'Trainee Demo', email: 'trainee@demo.calangoverso', roles: ['trainee'], subsystem_ids: ['sub-eletronica'], primary_subsystem_id: 'sub-eletronica', status: 'ativo', entry_season_id: 'season-atual', created_at: iso(-20), updated_at: iso(-20) },
      { id: 'm-pendente', full_name: 'Cadastro Pendente Demo', email: 'pendente@demo.calangoverso', roles: [], subsystem_ids: [], status: 'pendente', created_at: iso(-2) },
      { id: 'm-arquivado', full_name: 'Ex-membro Demo', display_name: 'Ex-membro Demo', email: 'arquivado@demo.calangoverso', roles: ['membro'], subsystem_ids: [], status: 'arquivado', entry_date: iso(-300).slice(0, 10), entry_season_id: 'season-anterior', created_at: iso(-300), updated_at: iso(-40) },
    ],
    // Categorias sensíveis [DEMO] — fictícias, separadas do diretório.
    // Estados de alergia/sangue variados de propósito (possui / não possui
    // conhecidas / não sabe / prefere não informar; nao_sei /
    // prefiro_nao_informar) para exercitar completude e modo emergência.
    member_personal_data: [
      { id: 'pers-capitania', member_id: 'm-capitania', identity_model: 'antigo', cpf: '00000000191', rg: 'DEMO-0001', rg_issuer: 'SSP', rg_uf: 'BA', phone: '+5571900000001', contact_email: 'capitania.contato@demo.calangoverso', birth_date: birth(0, 24), created_at: iso(-90), updated_at: iso(-5) },
      { id: 'pers-gerente', member_id: 'm-gerente', cpf: '00000000272', rg: 'DEMO-0002', rg_issuer: 'SSP', rg_uf: 'BA', phone: '+5571900000002', contact_email: 'gerente.contato@demo.calangoverso', birth_date: birth(6, 23), created_at: iso(-80), updated_at: iso(-7) },
      { id: 'pers-lider', member_id: 'm-lider', cpf: '00000000353', rg: 'DEMO-0003', rg_issuer: 'SSP', rg_uf: 'BA', phone: '+5571900000003', contact_email: 'lider.contato@demo.calangoverso', birth_date: birth(-9, 22), created_at: iso(-70), updated_at: iso(-3) },
      { id: 'pers-membro', member_id: 'm-membro', identity_model: 'novo', cpf: '00000000434', rg: '00000000434', rg_issuer: 'CIN', rg_uf: 'BA', phone: '+5571900000004', contact_email: 'membro.contato@demo.calangoverso', birth_date: birth(45, 21), created_at: iso(-60), updated_at: iso(-4) },
      { id: 'pers-piloto', member_id: 'm-piloto', cpf: '00000000515', rg: 'DEMO-0005', rg_issuer: 'SSP', rg_uf: 'BA', phone: '+5571900000005', contact_email: 'piloto.contato@demo.calangoverso', created_at: iso(-55), updated_at: iso(-6) },
      { id: 'pers-admin', member_id: 'm-admin', phone: '+5571900000006', contact_email: 'admin.contato@demo.calangoverso', created_at: iso(-90), updated_at: iso(-10) },
    ],
    member_health_data: [
      { id: 'health-capitania', member_id: 'm-capitania', blood_type: 'O+', allergy_status: 'nao_possui_conhecidas', created_at: iso(-90), updated_at: iso(-5) },
      { id: 'health-lider', member_id: 'm-lider', blood_type: 'A-', allergy_status: 'possui', allergy_description: 'Poeira de oficina [DEMO]', created_at: iso(-70), updated_at: iso(-3) },
      { id: 'health-membro', member_id: 'm-membro', blood_type: 'nao_sei', allergy_status: 'nao_sabe', created_at: iso(-60), updated_at: iso(-4) },
      { id: 'health-piloto', member_id: 'm-piloto', blood_type: 'B+', allergy_status: 'prefere_nao_informar', created_at: iso(-55), updated_at: iso(-6) },
      { id: 'health-gerente', member_id: 'm-gerente', blood_type: 'prefiro_nao_informar', allergy_status: 'nao_possui_conhecidas', created_at: iso(-80), updated_at: iso(-7) },
    ],
    member_emergency_contacts: [
      { id: 'emg-capitania', member_id: 'm-capitania', name: 'Contato de Emergência Demo', phone: '+5571900000101', relationship: 'Familiar [DEMO]', is_primary: true, sort_order: 0, created_at: iso(-90), updated_at: iso(-5) },
      { id: 'emg-lider', member_id: 'm-lider', name: 'Contato de Emergência Demo', phone: '+5571900000103', relationship: 'Familiar [DEMO]', is_primary: true, sort_order: 0, created_at: iso(-70), updated_at: iso(-3) },
      { id: 'emg-membro', member_id: 'm-membro', name: 'Contato de Emergência Demo', phone: '+5571900000104', relationship: 'Responsável [DEMO]', is_primary: true, sort_order: 0, created_at: iso(-60), updated_at: iso(-4) },
      { id: 'emg-piloto', member_id: 'm-piloto', name: 'Contato de Emergência Demo', phone: '+5571900000105', relationship: 'Familiar [DEMO]', is_primary: true, sort_order: 0, created_at: iso(-55), updated_at: iso(-6) },
      { id: 'emg-gerente', member_id: 'm-gerente', name: 'Contato de Emergência Demo', phone: '+5571900000102', relationship: 'Familiar [DEMO]', is_primary: true, sort_order: 0, created_at: iso(-80), updated_at: iso(-7) },
    ],
    member_history: [
      { id: 'mh-1', member_id: 'm-lider', event_type: 'ingresso', detail: 'Ingresso na equipe [DEMO].', created_at: iso(-70) },
      { id: 'mh-2', member_id: 'm-lider', event_type: 'cargo', detail: 'Cargo atribuído: Líder [DEMO].', actor_id: 'm-capitania', created_at: iso(-65) },
      { id: 'mh-3', member_id: 'm-lider', event_type: 'subsistema', detail: 'Entrou no subsistema Estrutura [DEMO].', actor_id: 'm-capitania', created_at: iso(-65) },
      { id: 'mh-4', member_id: 'm-membro', event_type: 'ingresso', detail: 'Ingresso na equipe [DEMO].', created_at: iso(-60) },
      { id: 'mh-5', member_id: 'm-piloto', event_type: 'treinamento', detail: 'Treino de pilotagem registrado [DEMO].', created_at: iso(-12) },
      { id: 'mh-6', member_id: 'm-trainee', event_type: 'ingresso', detail: 'Ingresso como trainee [DEMO].', created_at: iso(-20) },
    ],
    // Trajetória na equipe [DEMO] (0056, Piloto na 0059): linha do
    // tempo fictícia cadastrada pela pessoa, no lugar dos eventos
    // do site no perfil. Piloto é função somada ao cargo.
    member_trajectory: [
      { id: 'traj-lider-1', member_id: 'm-lider', month: 3, year: 2025, role_label: 'Trainee [DEMO]', subsystem_id: 'sub-estrutura', description: 'Entrada na equipe pela Estrutura [DEMO].', is_current: false, created_by: 'm-lider', created_at: iso(-70) },
      { id: 'traj-lider-2', member_id: 'm-lider', month: 9, year: 2025, role_label: 'Membro [DEMO]', subsystem_id: 'sub-estrutura', is_current: false, created_by: 'm-lider', created_at: iso(-65) },
      { id: 'traj-lider-3', member_id: 'm-lider', month: 2, year: 2026, role_label: 'Líder [DEMO]', subsystem_id: 'sub-estrutura', description: 'Liderança do subsistema no protótipo 4x4 [DEMO].', is_current: true, created_by: 'm-lider', created_at: iso(-3) },
      { id: 'traj-membro-1', member_id: 'm-membro', month: 4, year: 2025, role_label: 'Trainee [DEMO]', subsystem_id: 'sub-freios', is_current: false, created_by: 'm-membro', created_at: iso(-60) },
      { id: 'traj-membro-2', member_id: 'm-membro', month: 1, year: 2026, role_label: 'Membro [DEMO]', subsystem_id: 'sub-freios', is_current: true, created_by: 'm-membro', created_at: iso(-4) },
      { id: 'traj-piloto-1', member_id: 'm-piloto', month: 4, year: 2025, role_label: 'Trainee [DEMO]', is_pilot: false, subsystem_id: 'sub-suspensao', is_current: false, created_by: 'm-piloto', created_at: iso(-55) },
      { id: 'traj-piloto-2', member_id: 'm-piloto', month: 1, year: 2026, role_label: 'Membro [DEMO]', is_pilot: true, subsystem_id: 'sub-suspensao', description: 'Membro e Piloto ao mesmo tempo [DEMO].', is_current: true, created_by: 'm-piloto', created_at: iso(-6) },
      { id: 'traj-vice-1', member_id: 'm-vice', month: 11, year: 2026, role_label: 'Líder do núcleo de Gestão [DEMO]', nucleo_id: 'nuc-demo-1', description: 'Responsável pelo NAAB na demonstração [DEMO].', is_current: true, created_by: 'm-vice', created_at: iso(-4) },
    ],
    // Auditoria [DEMO]: categoria/ação/finalidade — nunca o valor acessado.
    sensitive_access_logs: [
      { id: 'sal-1', actor_id: 'm-capitania', target_member_id: 'm-lider', category: 'emergencia', action: 'consulta', purpose: 'Conferência de cadastro [DEMO]', created_at: iso(-2) },
    ],
    member_data_requests: [
      { id: 'mdr-1', member_id: 'm-trainee', requested_by: 'm-capitania', kind: 'atualizacao', message: 'Complete seu cadastro quando puder [DEMO].', status: 'aberta', created_at: iso(-1) },
    ],
    // Completude é DERIVADA (lib/members.ts no demo; view no Supabase).
    member_completeness: [],
    // Aniversários [DEMO]: derivados das datas acima (só dia/mês).
    member_birthdays: [],
    prototypes: [
      {
        id: 'proto-4x4', name: 'Protótipo 4x4 (em construção) [DEMO]', season_id: 'season-atual',
        status: 'Em construção',
        description: 'Primeiro 4x4 da equipe, em construção [DEMO]. Detalhes reais a cadastrar.',
        started_at: iso(-120), created_at: iso(-120),
      },
      {
        id: 'proto-anterior', name: 'Protótipo anterior [DEMO]', season_id: 'season-anterior',
        status: 'Aposentado', description: 'Histórico por temporada [DEMO].',
        cover_photo_path: DEMO_COVER,
        traction: 'Tração fictícia [DEMO]', engine: 'Motor fictício [DEMO]',
        started_at: iso(-480), created_at: iso(-480),
      },
    ],
    projects: [
      // Status gravado legado de propósito: a tela mostra o DERIVADO das
      // tarefas (só Pausado/Arquivado manuais vencem — lib/projects.ts).
      { id: 'proj-chassi', name: 'Chassi do 4x4 [DEMO]', description: 'Fabricação do chassi do 4x4 [DEMO].', subsystem_id: 'sub-estrutura', prototype_id: 'proto-4x4', status: 'Em andamento', owner_id: 'm-lider', starts_at: iso(-40), ends_at: iso(30), created_at: iso(-40) },
      { id: 'proj-freio', name: 'Dimensionamento de freios [DEMO]', description: 'Cálculo e montagem dos freios [DEMO].', subsystem_id: 'sub-freios', prototype_id: 'proto-4x4', status: 'Em andamento', owner_id: 'm-membro', starts_at: iso(-35), ends_at: iso(21), created_at: iso(-35) },
      { id: 'proj-gestao', name: 'Captação de patrocínio [DEMO]', description: 'Prospecção e material para patrocinadores [DEMO].', subsystem_id: 'sub-gestao', status: 'Em andamento', owner_id: 'm-gerente', starts_at: iso(-25), ends_at: iso(45), created_at: iso(-25) },
    ],
    tasks: [
      { id: 't-1', title: 'Finalizar gabarito de soldagem do chassi [DEMO]', description: 'Conferir esquadro antes do marco do chassi [DEMO].', project_id: 'proj-chassi', subsystem_id: 'sub-estrutura', status: 'em_andamento', priority: 'alta', assignee_ids: ['m-lider'], starts_at: iso(-6), due_at: iso(3), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-6) },
      { id: 't-2', title: 'Revisar cálculo de bias de frenagem [DEMO]', project_id: 'proj-freio', subsystem_id: 'sub-freios', status: 'em_revisao', priority: 'media', assignee_ids: ['m-membro'], starts_at: iso(-9), due_at: iso(2), is_milestone: false, depends_on_ids: [], created_by: 'm-lider', created_at: iso(-9) },
      { id: 't-3', title: 'Montar apresentação para patrocinador [DEMO]', project_id: 'proj-gestao', subsystem_id: 'sub-gestao', status: 'a_fazer', priority: 'alta', assignee_ids: ['m-gerente', 'm-capitania'], starts_at: iso(1), due_at: iso(7), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-4) },
      { id: 't-4', title: 'Testar telemetria básica em bancada [DEMO]', subsystem_id: 'sub-eletronica', status: 'backlog', priority: 'baixa', assignee_ids: ['m-trainee'], starts_at: iso(14), due_at: iso(20), is_milestone: false, depends_on_ids: [], created_by: 'm-lider', created_at: iso(-3) },
      // Aberta com prazo passado: aparece como "Em atraso" derivado da data.
      { id: 't-5', title: 'Aguardando tubo de aço chegar [DEMO]', project_id: 'proj-chassi', subsystem_id: 'sub-estrutura', status: 'bloqueado', priority: 'critica', assignee_ids: ['m-lider'], starts_at: iso(-12), due_at: iso(-1), is_milestone: false, depends_on_ids: [], created_by: 'm-gerente', created_at: iso(-12) },
      { id: 't-6', title: 'Inventário inicial da oficina [DEMO]', subsystem_id: 'sub-gestao', status: 'concluido', priority: 'media', assignee_ids: ['m-admin'], starts_at: iso(-15), due_at: iso(-5), is_milestone: false, depends_on_ids: [], created_by: 'm-admin', created_at: iso(-15), completed_at: iso(-5), completed_by: 'm-admin' },
      { id: 't-7', title: 'Treino de pilotagem em terra [DEMO]', subsystem_id: 'sub-suspensao', status: 'a_fazer', priority: 'media', assignee_ids: ['m-piloto'], starts_at: iso(10), due_at: iso(10), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-2) },
      // Dependência cruzada 1: Eletrônica espera o Powertrain instalar o conjunto.
      { id: 't-8', title: 'Instalar conjunto motriz no chassi [DEMO]', subsystem_id: 'sub-powertrain', status: 'em_andamento', priority: 'alta', assignee_ids: ['m-gerente'], starts_at: iso(-2), due_at: iso(6), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-5) },
      { id: 't-9', title: 'Chicote e sensores do conjunto motriz [DEMO]', subsystem_id: 'sub-eletronica', status: 'a_fazer', priority: 'alta', assignee_ids: ['m-trainee'], starts_at: iso(7), due_at: iso(12), is_milestone: false, depends_on_ids: ['t-8'], created_by: 'm-lider', created_at: iso(-2) },
      // Marco [DEMO] com data futura RELATIVA (nunca uma data oficial): ao ser
      // concluído, libera Freios e Suspensão (dependência cruzada 2 e 3).
      { id: 't-marco', title: 'Marco: chassi liberado para montagem [DEMO]', project_id: 'proj-chassi', subsystem_id: 'sub-estrutura', status: 'a_fazer', priority: 'critica', assignee_ids: ['m-lider', 'm-capitania'], starts_at: iso(4), due_at: iso(9), is_milestone: true, depends_on_ids: ['t-1'], created_by: 'm-capitania', created_at: iso(-3) },
      { id: 't-10', title: 'Montar pinças e linhas de freio no chassi [DEMO]', project_id: 'proj-freio', subsystem_id: 'sub-freios', status: 'a_fazer', priority: 'alta', assignee_ids: ['m-membro'], starts_at: iso(10), due_at: iso(16), is_milestone: false, depends_on_ids: ['t-marco'], created_by: 'm-lider', created_at: iso(-2) },
      { id: 't-11', title: 'Montar bandejas e amortecedores [DEMO]', subsystem_id: 'sub-suspensao', status: 'backlog', priority: 'media', assignee_ids: ['m-piloto'], starts_at: iso(10), due_at: iso(18), is_milestone: false, depends_on_ids: ['t-marco'], created_by: 'm-lider', created_at: iso(-2) },
      { id: 't-12', title: 'Simulação estrutural da gaiola [DEMO]', subsystem_id: 'sub-calculo-estrutural', status: 'concluido', priority: 'media', assignee_ids: ['m-piloto'], starts_at: iso(-10), due_at: iso(-3), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-12), completed_at: iso(-3), completed_by: 'm-piloto' },
      { id: 't-13', title: 'Definir metas de captação da temporada [DEMO]', subsystem_id: 'sub-gestao', status: 'concluido', priority: 'media', assignee_ids: ['m-gerente'], starts_at: iso(-20), due_at: iso(-8), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-22), completed_at: iso(-8), completed_by: 'm-gerente' },
      // Vence hoje: alimenta o painel "Hoje" do calendário de tarefas.
      { id: 't-14', title: 'Confirmar escala do mutirão de oficina [DEMO]', subsystem_id: 'sub-gestao', status: 'em_andamento', priority: 'media', assignee_ids: ['m-capitania'], starts_at: iso(0, 9), due_at: iso(0, 18), is_milestone: false, depends_on_ids: [], created_by: 'm-capitania', created_at: iso(-1) },
    ],
    // P2 [DEMO]: comentários, checklist, link de evidência e histórico numa
    // tarefa (t-1) e comentários no marco — tudo fictício e marcado.
    task_comments: [
      { id: 'tc-1', task_id: 't-1', author_id: 'm-lider', body: 'Gabarito montado na bancada 2; falta conferir o esquadro dos nós traseiros [DEMO].', created_at: iso(-2) },
      { id: 'tc-2', task_id: 't-1', author_id: 'm-capitania', body: 'Depois do esquadro, libera o marco do chassi para Freios e Suspensão [DEMO].', created_at: iso(-1) },
      { id: 'tc-3', task_id: 't-marco', author_id: 'm-membro', body: 'Freios aguardando este marco para montar pinças e linhas [DEMO].', created_at: iso(-1) },
    ],
    task_checklist_items: [
      { id: 'chk-1', task_id: 't-1', title: 'Cortar e chanfrar tubos do gabarito [DEMO]', is_done: true, done_by: 'm-lider', done_at: iso(-3), sort_order: 0, created_by: 'm-lider', created_at: iso(-6) },
      { id: 'chk-2', task_id: 't-1', title: 'Conferir esquadro dos nós principais [DEMO]', is_done: true, done_by: 'm-lider', done_at: iso(-2), sort_order: 1, created_by: 'm-lider', created_at: iso(-6) },
      { id: 'chk-3', task_id: 't-1', title: 'Pontear e medir diagonal [DEMO]', is_done: false, sort_order: 2, created_by: 'm-capitania', created_at: iso(-6) },
      { id: 'chk-4', task_id: 't-1', title: 'Registrar foto do gabarito pronto [DEMO]', is_done: false, sort_order: 3, created_by: 'm-capitania', created_at: iso(-6) },
    ],
    task_links: [
      { id: 'lnk-1', task_id: 't-1', label: 'Foto do gabarito na bancada [DEMO]', url: 'https://example.com/calangoverso-demo/gabarito', created_by: 'm-lider', created_at: iso(-2) },
    ],
    // Histórico [DEMO] coerente com os fatos do seed (criação/comentário/
    // checklist) — nenhum passado inventado além do próprio seed fictício.
    task_history: [
      { id: 'hist-1', task_id: 't-1', actor_id: 'm-capitania', event_type: 'criada', detail: 'Tarefa criada.', created_at: iso(-6) },
      { id: 'hist-2', task_id: 't-1', actor_id: 'm-lider', event_type: 'checklist', detail: 'Checklist: "Cortar e chanfrar tubos do gabarito [DEMO]" concluído.', created_at: iso(-3) },
      { id: 'hist-3', task_id: 't-1', actor_id: 'm-lider', event_type: 'comentario', detail: 'Comentário adicionado.', created_at: iso(-2) },
      { id: 'hist-4', task_id: 't-6', actor_id: 'm-admin', event_type: 'concluida', detail: 'Status: Em andamento → Concluído.', created_at: iso(-5) },
    ],
    announcements: [
      { id: 'a-1', title: 'Bem-vindo ao Calangoverso [DEMO]', body: 'Demonstração com dados fictícios [DEMO] e entrada por perfil, sem login real.', category: 'Geral', audience: 'Toda a equipe', is_pinned: true, author_id: 'm-admin', created_at: iso(-1) },
      { id: 'a-2', title: 'Mutirão de oficina no sábado [DEMO]', body: 'Organização das bancadas e conferência do estoque. Tragam EPI.', category: 'Oficina', audience: 'Toda a equipe', is_pinned: false, author_id: 'm-capitania', created_at: iso(-3) },
    ],
    events: [
      { id: 'e-1', title: 'Reunião geral [DEMO]', category: 'Reunião', starts_at: iso(2, 19), location: 'Sala da equipe [DEMO]', created_by: 'm-capitania', created_at: iso(-5) },
      { id: 'e-2', title: 'Teste de freios em bancada [DEMO]', category: 'Teste', starts_at: iso(5, 9), location: 'Oficina [DEMO]', subsystem_id: 'sub-freios', created_by: 'm-membro', created_at: iso(-4) },
      { id: 'e-3', title: 'Prazo interno: relatório de projeto [DEMO]', category: 'Prazo', starts_at: iso(14, 23), created_by: 'm-gerente', created_at: iso(-6) },
    ],
    inventory_items: [
      { id: 'inv-1', name: 'Parafuso sextavado M8 [DEMO]', sku: 'DEMO-FIX-001', category: 'Fixadores', unit: 'un', quantity: 120, min_quantity: 40, location: 'Gaveta A1 [DEMO]', is_active: true, created_at: iso(-30) },
      { id: 'inv-2', name: 'Rolamento 6205 [DEMO]', sku: 'DEMO-ROL-001', category: 'Rolamentos', unit: 'un', quantity: 6, min_quantity: 8, location: 'Caixa B2 [DEMO]', subsystem_id: 'sub-suspensao', is_active: true, created_at: iso(-28) },
      { id: 'inv-3', name: 'Pastilha de freio [DEMO]', sku: 'DEMO-FRE-001', category: 'Freios', unit: 'par', quantity: 4, min_quantity: 2, location: 'Prateleira C1 [DEMO]', subsystem_id: 'sub-freios', is_active: true, created_at: iso(-25) },
      { id: 'inv-4', name: 'Tubo de aço 1" [DEMO]', sku: 'DEMO-EST-001', category: 'Estrutura', unit: 'm', quantity: 0, min_quantity: 6, location: 'Suporte lateral [DEMO]', subsystem_id: 'sub-estrutura', is_active: true, created_at: iso(-20) },
      { id: 'inv-5', name: 'Fio flexível 1,5 mm² [DEMO]', sku: 'DEMO-ELE-001', category: 'Elétrica', unit: 'm', quantity: 50, min_quantity: 10, location: 'Gaveta D3 [DEMO]', subsystem_id: 'sub-eletronica', is_active: true, created_at: iso(-18) },
    ],
    inventory_transactions: [
      { id: 'tx-1', item_id: 'inv-1', type: 'entrada', quantity: 150, balance_after: 150, reason: 'Estoque inicial [DEMO]', performed_by: 'm-admin', created_at: iso(-30) },
      { id: 'tx-2', item_id: 'inv-1', type: 'retirada', quantity: 30, balance_after: 120, reason: 'Montagem [DEMO]', performed_by: 'm-lider', created_at: iso(-10) },
      { id: 'tx-3', item_id: 'inv-4', type: 'retirada', quantity: 12, balance_after: 0, reason: 'Chassi [DEMO]', performed_by: 'm-lider', created_at: iso(-8) },
    ],
    tools: [
      { id: 'tool-1', name: 'Torquímetro [DEMO]', category: 'Medição', location: 'Armário 1 [DEMO]', status: 'disponivel', created_at: iso(-60) },
      { id: 'tool-2', name: 'Máquina de solda MIG [DEMO]', category: 'Soldagem', location: 'Bancada 2 [DEMO]', status: 'em_uso', responsible_id: 'm-lider', created_at: iso(-60) },
      { id: 'tool-3', name: 'Paquímetro digital [DEMO]', category: 'Medição', location: 'Gaveta de metrologia [DEMO]', status: 'manutencao', created_at: iso(-60) },
    ],
    purchase_requests: [
      { id: 'pr-1', title: 'Tubos de aço para o chassi [DEMO]', subsystem_id: 'sub-estrutura', project_id: 'proj-chassi', estimated_value: 1800, supplier_name: 'Fornecedor de tubos [DEMO]', quantity_requested: 12, unit: 'm', needed_by: iso(5).slice(0, 10), expected_delivery_at: iso(9).slice(0, 10), status: 'em_cotacao', requested_by: 'm-lider', created_at: iso(-6) },
      { id: 'pr-2', title: 'Pneus de competição [DEMO]', subsystem_id: 'sub-suspensao', estimated_value: 2400, status: 'solicitada', requested_by: 'm-piloto', created_at: iso(-2) },
      { id: 'pr-3', title: 'Pastilhas e fluido de freio [DEMO]', subsystem_id: 'sub-freios', project_id: 'proj-freio', estimated_value: 320, supplier_name: 'Fornecedor de freios [DEMO]', quantity_requested: 2, unit: 'par', needed_by: iso(7).slice(0, 10), expected_delivery_at: iso(3).slice(0, 10), status: 'aprovada', requested_by: 'm-membro', approved_by: 'm-capitania', approved_at: iso(-3), created_at: iso(-4) },
      { id: 'pr-4', title: 'Mangueiras aeroquip de freio [DEMO]', subsystem_id: 'sub-freios', project_id: 'proj-freio', estimated_value: 540, status: 'solicitada', requested_by: 'm-membro', created_at: iso(-1) },
      { id: 'pr-5', title: 'Sensores de rotação e temperatura [DEMO]', subsystem_id: 'sub-eletronica', estimated_value: 460, status: 'em_cotacao', requested_by: 'm-trainee', created_at: iso(-3) },
      { id: 'pr-6', title: 'Correia e polias do CVT [DEMO]', subsystem_id: 'sub-powertrain', estimated_value: 890, status: 'comprada', requested_by: 'm-gerente', created_at: iso(-8) },
      { id: 'pr-7', title: 'Item recusado [DEMO]', subsystem_id: 'sub-gestao', estimated_value: 150, status: 'rejeitada', requested_by: 'm-gerente', created_at: iso(-9) },
    ],
    financial_transactions: [
      { id: 'fin-1', description: 'Patrocínio de Empresa C [DEMO]', category: 'Patrocínio', type: 'receita', amount: 5000, status: 'realizado', paid_at: iso(-15), sponsor_id: 'sp-3', sponsorship_contribution_id: 'spc-3', created_at: iso(-15) },
      { id: 'fin-2', description: 'Material de soldagem [DEMO]', category: 'Oficina', type: 'despesa', amount: 640, status: 'realizado', paid_at: iso(-9), subsystem_id: 'sub-estrutura', created_at: iso(-9) },
      { id: 'fin-3', description: 'Inscrição em competição [DEMO]', category: 'Competição', type: 'despesa', amount: 3200, status: 'previsto', due_at: iso(40), created_at: iso(-7) },
      { id: 'fin-4', description: 'Pastilhas de freio [DEMO]', category: 'Peças', type: 'despesa', amount: 420, status: 'realizado', paid_at: iso(-2), subsystem_id: 'sub-freios', created_at: iso(-2) },
      { id: 'fin-5', description: 'Correia do CVT [DEMO]', category: 'Peças', type: 'despesa', amount: 890, status: 'previsto', due_at: iso(6), subsystem_id: 'sub-powertrain', created_at: iso(-3) },
      { id: 'fin-6', description: 'Ação de arrecadação da equipe [DEMO]', category: 'Arrecadação', type: 'arrecadacao', amount: 1250, status: 'realizado', paid_at: iso(-4), subsystem_id: 'sub-gestao', created_at: iso(-4) },
      { id: 'fin-7', description: 'Próxima ação de arrecadação [DEMO]', category: 'Arrecadação', type: 'arrecadacao', amount: 800, status: 'previsto', due_at: iso(12), subsystem_id: 'sub-gestao', created_at: iso(-1) },
    ],
    finance_goals: [
      { id: 'goal-demo-1', month: `${iso(0).slice(0, 7)}-01`, amount: 8000, updated_by: 'm-lider', created_at: iso(-12), updated_at: iso(-12) },
    ],
    finance_goal_history: [
      { id: 'goal-hist-demo-1', month: `${iso(0).slice(0, 7)}-01`, previous_amount: null, amount: 8000, changed_by: 'm-lider', created_at: iso(-12) },
    ],
    sponsors: [
      { id: 'sp-1', name: 'Empresa A [DEMO]', segment: 'Indústria', stage: 'negociacao', status: 'negociacao', plan_id: 'plan-prata', sponsorship_types: ['dinheiro', 'desconto_produtos'], created_at: iso(-20) },
      { id: 'sp-2', name: 'Empresa B [DEMO]', segment: 'Varejo', stage: 'encerrado', status: 'nao_renovou', plan_id: 'plan-bronze', sponsorship_types: ['pecas'], created_at: iso(-220) },
      { id: 'sp-3', name: 'Empresa C [DEMO]', segment: 'Serviços', stage: 'fechado', status: 'ativo', plan_id: 'plan-platina', sponsorship_types: ['dinheiro', 'licenca_software', 'treinamentos'], starts_at: iso(-40).slice(0, 10), renewal_at: iso(320).slice(0, 10), created_at: iso(-40) },
    ],
    sponsor_contacts: [
      { id: 'spct-3', sponsor_id: 'sp-3', contact_name: 'Contato fictício [DEMO]', created_at: iso(-40) },
    ],
    sponsorship_contributions: [
      { id: 'spc-1', sponsor_id: 'sp-1', kind: 'financeiro', description: 'Apoio financeiro em negociação [DEMO].', status: 'previsto', counterparty_promised: 'Logo no carro e post de agradecimento [DEMO].', counterparty_status: 'pendente', created_at: iso(-20) },
      { id: 'spc-2', sponsor_id: 'sp-2', kind: 'materiais', description: 'Material entregue na temporada passada [DEMO].', estimated_value: 3000, status: 'entregue', counterparty_status: 'entregue', created_at: iso(-220) },
      { id: 'spc-3', sponsor_id: 'sp-3', kind: 'financeiro', description: 'Verba da temporada [DEMO].', status: 'entregue', received_at: iso(-15).slice(0, 10), counterparty_promised: 'Logo no carro [DEMO].', counterparty_status: 'pendente', created_at: iso(-40) },
      { id: 'spc-4', sponsor_id: 'sp-3', kind: 'mentoria', description: 'Mentoria técnica mensal [DEMO].', status: 'confirmado', counterparty_status: 'nao_aplica', created_at: iso(-35) },
    ],
    sponsorship_financial_amounts: [
      { id: 'spfa-1', contribution_id: 'spc-1', amount: 8000, created_at: iso(-20) },
      { id: 'spfa-3', contribution_id: 'spc-3', amount: 5000, created_at: iso(-40) },
    ],
    sponsor_status_history: [
      { id: 'sph-1', sponsor_id: 'sp-1', from_status: null, to_status: 'negociacao', created_at: iso(-20) },
      { id: 'sph-2', sponsor_id: 'sp-2', from_status: 'ativo', to_status: 'nao_renovou', note: 'Não renovou para a temporada atual [DEMO].', created_at: iso(-30) },
      { id: 'sph-3', sponsor_id: 'sp-3', from_status: 'negociacao', to_status: 'ativo', created_at: iso(-40) },
    ],
    sponsorship_plans: [
      { id: 'plan-bronze', slug: 'bronze', name: 'Bronze', sort_order: 1, color: '#CD7F32', contribution_description: 'Nível de entrada fictício [DEMO], a equipe define o real.', is_active: true, created_at: iso(-60) },
      { id: 'plan-prata', slug: 'prata', name: 'Prata', sort_order: 2, color: '#9CA3AF', contribution_description: 'Nível intermediário fictício [DEMO], a equipe define o real.', is_active: true, created_at: iso(-60) },
      { id: 'plan-ouro', slug: 'ouro', name: 'Ouro', sort_order: 3, color: '#D4AF37', contribution_description: 'Nível alto fictício [DEMO], a equipe define o real.', is_active: true, created_at: iso(-60) },
      { id: 'plan-platina', slug: 'platina', name: 'Platina', sort_order: 4, color: '#B8C9D9', contribution_description: 'Nível platina fictício [DEMO], a equipe define o real.', is_active: true, created_at: iso(-60) },
      { id: 'plan-diamante', slug: 'diamante', name: 'Diamante', sort_order: 5, color: '#38BDF8', contribution_description: null, is_active: true, created_at: iso(-60) },
    ],
    sponsorship_plan_amounts: [
      { id: 'sppa-ouro', plan_id: 'plan-ouro', expected_amount: 5000, created_at: iso(-60) },
    ],
    sponsorship_plan_counterparties: [
      { id: 'sppcat-bronze-1', plan_id: 'plan-bronze', title: 'Logo no site da equipe [DEMO]', sort_order: 1, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-prata-1', plan_id: 'plan-prata', title: 'Logo no carro [DEMO]', sort_order: 1, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-prata-2', plan_id: 'plan-prata', title: 'Post de agradecimento [DEMO]', sort_order: 2, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-ouro-1', plan_id: 'plan-ouro', title: 'Logo em destaque no carro [DEMO]', sort_order: 1, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-ouro-2', plan_id: 'plan-ouro', title: 'Visita técnica à empresa [DEMO]', sort_order: 2, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-platina-1', plan_id: 'plan-platina', title: 'Logo em destaque no carro [DEMO]', sort_order: 1, is_active: true, created_at: iso(-60) },
      { id: 'sppcat-platina-2', plan_id: 'plan-platina', title: 'Visita técnica à empresa [DEMO]', sort_order: 2, is_active: true, created_at: iso(-60) },
    ],
    sponsor_plan_history: [
      { id: 'spph-1', sponsor_id: 'sp-1', from_plan_id: null, to_plan_id: 'plan-prata', created_at: iso(-20) },
      { id: 'spph-2', sponsor_id: 'sp-2', from_plan_id: null, to_plan_id: 'plan-bronze', created_at: iso(-220) },
      { id: 'spph-3', sponsor_id: 'sp-3', from_plan_id: 'plan-ouro', to_plan_id: 'plan-platina', note: 'Subiu de plano na renovação fictícia [DEMO].', created_at: iso(-40) },
    ],
    sponsor_plan_counterparties: [
      { id: 'sppch-1', sponsor_id: 'sp-1', plan_counterparty_id: 'sppcat-prata-1', title: 'Logo no carro [DEMO]', status: 'pendente', created_at: iso(-20) },
      { id: 'sppch-2', sponsor_id: 'sp-1', plan_counterparty_id: 'sppcat-prata-2', title: 'Post de agradecimento [DEMO]', status: 'pendente', created_at: iso(-20) },
      { id: 'sppch-3', sponsor_id: 'sp-3', plan_counterparty_id: 'sppcat-platina-1', title: 'Logo em destaque no carro [DEMO]', status: 'pendente', created_at: iso(-40) },
      { id: 'sppch-4', sponsor_id: 'sp-3', plan_counterparty_id: 'sppcat-platina-2', title: 'Visita técnica à empresa [DEMO]', status: 'entregue', delivered_at: iso(-10).slice(0, 10), created_at: iso(-40) },
    ],
    competitions: [
      { id: 'comp-1', name: 'Etapa Baja SAE [DEMO]', location: 'A definir [DEMO]', starts_at: iso(90), status: 'Planejada', notes: 'Data a confirmar [DEMO].', created_at: iso(-10) },
      { id: 'comp-passada', name: 'Etapa regional passada [DEMO]', location: 'Cidade fictícia [DEMO]', starts_at: iso(-210), ends_at: iso(-207), status: 'Encerrada', notes: 'Histórico fictício para testar participação, colocação e premiação [DEMO].', created_at: iso(-200) },
    ],
    // CP1/CP2 [DEMO]: participação futura do 4x4 e participação passada
    // do carro anterior, com colocação, provas e premiação fictícias e
    // marcadas. Nenhum número aqui é resultado oficial da equipe.
    competition_entries: [
      { id: 'entry-futura', competition_id: 'comp-1', prototype_id: 'proto-4x4', car_number: '00 [DEMO]', status: 'Inscrita', notes: 'Inscrição fictícia [DEMO].', created_at: iso(-9) },
      { id: 'entry-passada', competition_id: 'comp-passada', prototype_id: 'proto-anterior', car_number: '99 [DEMO]', category: 'Categoria fictícia [DEMO]', overall_position: 7, total_points: 612.5, teams_count: 24, status: 'Competiu', notes: 'Colocação fictícia de demonstração [DEMO].', created_at: iso(-200) },
    ],
    competition_results: [
      { id: 'result-demo-1', entry_id: 'entry-passada', event_name: 'Aceleração', event_key: 'aceleracao', event_kind: 'Dinâmica', position: 4, points: 88, measure: 'Tempo fictício [DEMO]', status: 'Pontuou', notes: 'Resultado fictício [DEMO].', created_at: iso(-200) },
      { id: 'result-demo-2', entry_id: 'entry-passada', event_name: 'Velocidade máxima', event_key: 'velocidade-maxima', event_kind: 'Dinâmica', position: 6, points: 74, measure: 'Velocidade fictícia [DEMO]', status: 'Pontuou', notes: 'Resultado fictício [DEMO].', created_at: iso(-200) },
      { id: 'result-demo-3', entry_id: 'entry-passada', event_name: 'Tração', event_key: 'tracao', event_kind: 'Dinâmica', status: 'Não pontuou', notes: 'Sem pontos neste exemplo fictício [DEMO].', created_at: iso(-200) },
      { id: 'result-demo-4', entry_id: 'entry-passada', event_name: 'Enduro', event_key: 'enduro', event_kind: 'Dinâmica', position: 5, points: 210, measure: 'Voltas fictícias [DEMO]', status: 'Pontuou', notes: 'Resultado fictício [DEMO].', created_at: iso(-200) },
      { id: 'result-demo-5', entry_id: 'entry-passada', event_name: 'Projeto', event_kind: 'Estática', position: 9, points: 96.5, status: 'Pontuou', notes: 'Fora do catálogo das sete provas, preservado [DEMO].', created_at: iso(-200) },
    ],
    competition_awards: [
      { id: 'award-demo-1', entry_id: 'entry-passada', title: 'Troféu de participação [DEMO]', award_type: 'Troféu', category: 'Geral [DEMO]', position: 7, received_at: iso(-207), notes: 'Premiação fictícia; troféu guardado na sala da equipe [DEMO].', created_at: iso(-200) },
    ],
    prototype_photos: [
      { id: 'photo-demo-1', prototype_id: 'proto-anterior', photo_path: DEMO_COVER, caption: 'Galeria fictícia do legado [DEMO]', sort_order: 0, created_at: iso(-200) },
    ],
    competition_checklists: [
      { id: 'box-demo-1', competition_id: 'comp-1', title: 'Freios testados [DEMO]', category: 'Testes', is_done: false, template_key: 'freios', sort_order: 2, created_at: iso(-2) },
      { id: 'box-demo-2', competition_id: 'comp-1', title: 'Documentos conferidos [DEMO]', category: 'Administração', is_done: true, template_key: 'documentacao', sort_order: 0, completed_at: iso(-1), created_at: iso(-2) },
    ],
    competition_participants: [
      { id: 'participant-demo-1', competition_id: 'comp-passada', member_id: 'm-piloto', role: 'Piloto', notes: 'Presença fictícia [DEMO].', created_at: iso(-200) },
      { id: 'participant-demo-2', competition_id: 'comp-passada', member_id: 'm-membro', role: 'Box', notes: 'Presença fictícia [DEMO].', created_at: iso(-200) },
      { id: 'participant-demo-3', competition_id: 'comp-1', member_id: 'm-capitania', role: 'Capitania', notes: 'Escala fictícia [DEMO].', created_at: iso(-2) },
    ],
    driver_records: [
      { id: 'drv-1', member_id: 'm-piloto', name: 'Piloto Demo', license_category: 'B [DEMO]', license_expires_at: iso(300), medical_clearance_at: iso(-30), training_hours: 12, created_at: iso(-50) },
    ],
    recruitment_processes: [
      { id: 'rec-1', name: 'Seletivo de novos membros [DEMO]', status: 'Aberto', opens_at: iso(-5), closes_at: iso(25), description: 'Banco de talentos do site é independente [DEMO].', created_at: iso(-5) },
    ],
    candidates: [
      { id: 'cand-1', process_id: 'rec-1', name: 'Candidata Demo', course: 'Engenharia [DEMO]', subsystem_interest: 'Eletrônica', stage: 'entrevista', created_at: iso(-3) },
      { id: 'cand-2', process_id: 'rec-1', name: 'Candidato Demo', course: 'Engenharia [DEMO]', subsystem_interest: 'Estrutura', stage: 'inscrito', created_at: iso(-1) },
    ],
    knowledge_articles: [
      { id: 'kb-1', title: 'Como registrar retirada de estoque [DEMO]', body: '1. Abra Estoque.\n2. Encontre o item pela busca ou localização física.\n3. Clique em Movimentar, escolha Retirada e informe a quantidade.\nO sistema impede saldo negativo e registra responsável, data e hora.', category: 'Procedimentos', author_id: 'm-admin', is_published: true, created_at: iso(-14), updated_at: iso(-14) },
      { id: 'kb-2', title: 'Checklist de segurança da oficina [DEMO]', body: 'EPI obrigatório, área de soldagem isolada, extintor acessível e bancadas livres ao fim do turno.', category: 'Segurança', author_id: 'm-capitania', is_published: true, created_at: iso(-11), updated_at: iso(-11) },
    ],
    suppliers: [
      { id: 'sup-demo-1', name: 'Fornecedor de rolamentos [DEMO]', segment: 'Rolamentos [DEMO]', subsystem_id: 'sub-powertrain', is_active: true, created_at: iso(-15) },
    ],
    documents: [
      { id: 'doc-1', title: 'Relatório de projeto do chassi [DEMO]', doc_type: 'Relatório', subsystem_id: 'sub-estrutura', prototype_id: 'proto-4x4', project_id: 'proj-chassi', version: 'v0.3', status: 'Em revisão', created_at: iso(-8) },
      { id: 'doc-2', title: 'Desenho do suporte de pinça [DEMO]', doc_type: 'Desenho técnico', subsystem_id: 'sub-freios', prototype_id: 'proto-4x4', project_id: 'proj-freio', version: 'v1.0', status: 'Aprovado', created_at: iso(-16) },
    ],
    validation_records: [
      { id: 'val-1', title: 'Teste de frenagem em bancada [DEMO]', subsystem_id: 'sub-freios', prototype_id: 'proto-4x4', result: 'pendente', scheduled_at: iso(5, 9), created_at: iso(-4) },
      { id: 'val-2', title: 'Inspeção de soldas do chassi [DEMO]', subsystem_id: 'sub-estrutura', prototype_id: 'proto-4x4', result: 'parcial', scheduled_at: iso(-6), notes: 'Reinspecionar nós críticos [DEMO].', created_at: iso(-7) },
    ],
    nonconformities: [
      { id: 'nc-1', title: 'Solda com porosidade em nó do chassi [DEMO]', subsystem_id: 'sub-estrutura', severity: 'alta', status: 'em_tratamento', description: 'Nó do chassi a reinspecionar [DEMO].', created_at: iso(-6) },
    ],
    // RIC [DEMO]: uma ideia em cada status, datas RELATIVAS. A Nº 5 está
    // gravada "em_espera" há 45 dias de propósito: aparece como "Velha"
    // derivada (regra dos 30 dias, lib/ric.ts) sem status manual.
    // Desde a 0058 com tipo pelo que entrega, benefício esperado até 2, ideias
    // relacionadas, custo, template,
    // histórico e material fictícios marcados [DEMO].
    ideas: [
      { id: 'idea-1', ric_number: 1, title: 'Checklist de inspeção técnica no celular [DEMO]', description: 'Transformar o checklist pré-competição em formulário rápido com foto por item.', subsystem_id: 'sub-gestao', author_id: 'm-capitania', author_name: 'Capitania Demo', author_role: 'capitao', change_type: 'processo_gestao', impact_categories: ['qualidade', 'tempo'], estimated_cost: 0, status: 'em_espera', waiting_since: iso(-3), created_at: iso(-3), updated_at: iso(-3) },
      { id: 'idea-2', ric_number: 2, title: 'Bancada de teste de freios com registro digital [DEMO]', description: 'Registrar pressão e temperatura de cada teste na base de conhecimento, ligado à tarefa do subsistema.', subsystem_id: 'sub-freios', author_id: 'm-membro', author_name: 'Membro Demo', author_role: 'membro', change_type: 'oficina', impact_categories: ['qualidade', 'tempo'], estimated_cost: 450, objective: 'Registrar cada teste de freio com pressão e temperatura [DEMO].', action_steps: 'Montar bancada [DEMO]\nLigar sensores [DEMO]\nPublicar registro [DEMO]', next_steps: 'Comprar sensores e testar na oficina [DEMO].', assistance_needed: 'Apoio de Eletrônica na ligação [DEMO].', status: 'desenvolvimento', waiting_since: iso(-10), adopter_id: 'm-lider', adopter_name: 'Líder Demo', adopter_role: 'lider', adopted_at: iso(-6), created_at: iso(-10), updated_at: iso(-6) },
      { id: 'idea-3', ric_number: 3, title: 'Simulador simples de relação do CVT [DEMO]', description: 'Ferramenta interna para comparar relações antes de comprar polias; aprovada em reunião e em prática com acompanhamento da Capitania.', subsystem_id: 'sub-powertrain', author_id: 'm-gerente', author_name: 'Gerente Demo', author_role: 'gerente', change_type: 'conhecimento', impact_categories: ['performance', 'custo'], estimated_cost: 120, status: 'execucao', waiting_since: iso(-20), adopter_name: 'Gerente Demo', adopter_role: 'gerente', adopted_at: iso(-14), created_at: iso(-20), updated_at: iso(-5) },
      { id: 'idea-4', ric_number: 4, title: 'Quadro de ferramentas com sombra pintada [DEMO]', description: 'Silhueta de cada ferramenta no painel para conferir devolução no fim do turno.', subsystem_id: 'sub-estrutura', author_id: 'm-lider', author_name: 'Líder Demo', author_role: 'lider', change_type: 'oficina', impact_categories: ['tempo', 'qualidade'], related_idea_ids: ['idea-5'], estimated_cost: 80, status: 'implementada', waiting_since: iso(-80), adopter_name: 'Membro Demo', adopter_role: 'membro', adopted_at: iso(-70), created_at: iso(-80), updated_at: iso(-40) },
      { id: 'idea-5', ric_number: 5, title: 'Etiquetas QR nas caixas de parafusos [DEMO]', description: 'Em espera há mais de 30 dias: aparece como Velha [DEMO].', subsystem_id: 'sub-eletronica', author_id: 'm-trainee', author_name: 'Trainee Demo', author_role: 'trainee', change_type: 'oficina', impact_categories: ['tempo'], related_idea_ids: ['idea-4'], status: 'em_espera', waiting_since: iso(-45), created_at: iso(-45), updated_at: iso(-45) },
      { id: 'idea-6', ric_number: 6, title: 'Registro de treinos de pilotagem em planilha única [DEMO]', description: 'Consolidar horas e condições de cada treino para acompanhar a evolução dos pilotos.', author_id: 'm-piloto', author_name: 'Piloto Demo', author_role: 'membro', change_type: 'conhecimento', impact_categories: ['qualidade', 'formacao'], status: 'em_espera', waiting_since: iso(-27), created_at: iso(-27), updated_at: iso(-27) },
    ],
    idea_votes: [
      { id: 'vote-1', idea_id: 'idea-2', user_id: 'm-lider', created_at: iso(-5) },
      { id: 'vote-2', idea_id: 'idea-2', user_id: 'm-piloto', created_at: iso(-4) },
      { id: 'vote-3', idea_id: 'idea-1', user_id: 'm-membro', created_at: iso(-2) },
      { id: 'vote-4', idea_id: 'idea-5', user_id: 'm-membro', created_at: iso(-30) },
    ],
    idea_events: [
      { id: 'iev-1', idea_id: 'idea-2', actor_id: 'm-membro', event_type: 'submetida', detail: 'Ideia submetida no Calangoverso [DEMO].', created_at: iso(-10) },
      { id: 'iev-2', idea_id: 'idea-2', actor_id: 'm-lider', event_type: 'adotada', detail: 'Adotada por Líder Demo: agora está em Desenvolvimento [DEMO].', created_at: iso(-6) },
      { id: 'iev-3', idea_id: 'idea-3', actor_id: 'm-capitania', event_type: 'decisao', decision: 'aprovada', detail: 'Aprovada em reunião com prazo de teste [DEMO].', created_at: iso(-5) },
      { id: 'iev-4', idea_id: 'idea-2', actor_id: 'm-gerente', event_type: 'feedback', detail: 'Trazer custo dos sensores na apresentação [DEMO].', created_at: iso(-2) },
    ],
    idea_attachments: [
      { id: 'iat-1', idea_id: 'idea-2', kind: 'apresentacao', file_name: 'apresentacao-bancada-freios-demo.pdf', storage_path: 'ideias/idea-2/demo-apresentacao.pdf', mime_type: 'application/pdf', size_bytes: 102400, uploaded_by: 'm-lider', created_at: iso(-2) },
    ],
    // Cronogramas C1 a C5 [DEMO]: catálogo da escada e cadência
    // padrão; linha de base e WIP nascem vazios, sem foto inventada.
    schedule_milestone_catalog: [
      { id: 'cat-demo-1', key: 'projeto_congelado', label: 'Projeto congelado', sort_order: 0, is_active: true },
      { id: 'cat-demo-2', key: 'estrutura_pronta', label: 'Estrutura pronta', sort_order: 1, is_active: true },
      { id: 'cat-demo-3', key: 'carro_montado', label: 'Carro montado', sort_order: 2, is_active: true },
      { id: 'cat-demo-4', key: 'carro_andando', label: 'Carro andando', sort_order: 3, is_active: true },
      { id: 'cat-demo-5', key: 'testes', label: 'Testes', sort_order: 4, is_active: true },
      { id: 'cat-demo-6', key: 'caixa_fechada', label: 'Caixa fechada', sort_order: 5, is_active: true },
    ],
    project_baselines: [],
    subsystem_wip_limits: [],
    schedule_settings: [
      { id: 'sched-demo-1', week_start_day: 1, person_wip_limit: 3 },
    ],
    reminders: [
      { id: 'rem-1', title: 'Cobrar cotação dos tubos de aço [DEMO]', notes: 'Fornecedor prometeu retorno; ligar de manhã.', due_at: iso(1, 9), owner_id: 'm-lider', assignee_id: 'm-lider', created_by: 'm-gerente', task_id: 't-5', is_done: false, created_at: iso(-2) },
      { id: 'rem-2', title: 'Revisar documentos da próxima competição [DEMO]', due_at: iso(12, 18), owner_id: 'm-capitania', assignee_id: 'm-capitania', created_by: 'm-capitania', competition_id: 'comp-1', is_done: false, created_at: iso(-1) },
      { id: 'rem-3', title: 'Lembrete vencido [DEMO]', due_at: iso(-2, 18), owner_id: 'm-membro', assignee_id: 'm-membro', created_by: 'm-lider', is_done: false, created_at: iso(-6) },
      { id: 'rem-4', title: 'Lembrete feito [DEMO]', due_at: iso(-4, 18), owner_id: 'm-admin', assignee_id: 'm-admin', created_by: 'm-admin', is_done: true, done_at: iso(-4, 17), created_at: iso(-7) },
    ],
    // Mapa de Dependências [DEMO]: relações MANUAIS de exemplo (as derivadas
    // de FK/depends_on_ids não são recadastradas) e metadados temporais de
    // dois pares que já existem em depends_on_ids — sem duplicar aresta.
    entity_relationships: [
      { id: 'rel-demo-1', source_type: 'tarefa', source_id: 't-5', target_type: 'compra', target_id: 'pr-1', relation_type: 'REQUER', notes: 'Tarefa aguardando o tubo depende desta compra [DEMO].', created_by: 'm-gerente', created_at: iso(-5) },
      { id: 'rel-demo-2', source_type: 'projeto', source_id: 'proj-chassi', target_type: 'item_estoque', target_id: 'inv-4', relation_type: 'UTILIZA', notes: 'Chassi consome o tubo de aço do estoque [DEMO].', created_by: 'm-lider', created_at: iso(-5) },
      { id: 'rel-demo-3', source_type: 'projeto', source_id: 'proj-gestao', target_type: 'competicao', target_id: 'comp-1', relation_type: 'ASSOCIADO_A', notes: 'Captação associada à próxima etapa [DEMO]. A ligação competição e carro agora é a participação, aresta derivada.', created_by: 'm-capitania', created_at: iso(-4) },
      { id: 'rel-demo-4', source_type: 'tarefa', source_id: 't-1', target_type: 'documento', target_id: 'doc-1', relation_type: 'DOCUMENTADO_POR', notes: 'Gabarito documentado no relatório do chassi [DEMO].', created_by: 'm-lider', created_at: iso(-3) },
    ],
    task_dependencies: [
      { id: 'tdep-demo-1', predecessor_id: 't-marco', successor_id: 't-10', dependency_type: 'FS', lag_days: 1, justification: 'Um dia para liberar a bancada depois do marco [DEMO].', criticality: 'alta', created_by: 'm-lider', created_at: iso(-2) },
      { id: 'tdep-demo-2', predecessor_id: 't-8', successor_id: 't-9', dependency_type: 'SS', lag_days: 2, justification: 'Chicote pode começar 2 dias depois do início da instalação [DEMO]. SS fica fora do CPM (só FS).', criticality: 'media', created_by: 'm-lider', created_at: iso(-2) },
    ],
    graph_views: [],
    graph_node_positions: [],
    impact_simulations: [],
    // CalangoGPT [DEMO]: conversa em modo local (sem provedor), memórias em
    // estados variados e configuração padrão (pesquisa externa desligada).
    // Nenhum dado sensível; custo local zero declarado.
    ai_conversations: [
      { id: 'ai-conv-demo', owner_id: 'm-capitania', title: 'Bloqueios da semana [DEMO]', specialty: 'gestao', context: '[{"kind":"geral","label":"Geral"}]', is_archived: false, is_favorite: true, created_at: iso(-1), updated_at: iso(-1) },
    ],
    ai_messages: [
      { id: 'ai-msg-1', conversation_id: 'ai-conv-demo', owner_id: 'm-capitania', role: 'user', content: 'O que está bloqueado na equipe? [DEMO]', specialty: 'gestao', created_at: iso(-1) },
      { id: 'ai-msg-2', conversation_id: 'ai-conv-demo', owner_id: 'm-capitania', role: 'assistant', content: 'Modo local: atividades bloqueadas estão em Projetos [DEMO].', specialty: 'gestao', mode: 'local', tools_used: '["tarefas","mapa"]', created_at: iso(-1) },
    ],
    ai_memories: [
      { id: 'ai-mem-1', scope: 'institucional', content: 'Reunião geral semanal é o ponto de sincronização da equipe [DEMO].', status: 'aprovada', origin: 'sugestão aprovada [DEMO]', owner_id: 'm-capitania', proposed_by: 'm-capitania', approved_by: 'm-capitania', created_at: iso(-10), updated_at: iso(-9) },
      { id: 'ai-mem-2', scope: 'subsistema', scope_id: 'sub-freios', content: 'Testes de freio em bancada acontecem na oficina com EPI [DEMO].', status: 'pendente', origin: 'sugestão da conversa [DEMO]', owner_id: 'm-membro', proposed_by: 'm-membro', created_at: iso(-2) },
      { id: 'ai-mem-3', scope: 'individual', content: 'Prefiro resumos curtos com prazos primeiro [DEMO].', status: 'aprovada', origin: 'manual [DEMO]', owner_id: 'm-capitania', proposed_by: 'm-capitania', approved_by: 'm-capitania', created_at: iso(-5) },
    ],
    ai_action_runs: [],
    ai_audit_logs: [
      { id: 'ai-audit-1', actor_id: 'm-capitania', action: 'consulta_local', tool: 'tarefas', detail: 'Ferramentas: tarefas, mapa [DEMO]', created_at: iso(-1) },
    ],
    ai_usage_records: [
      { id: 'ai-usage-1', actor_id: 'm-capitania', mode: 'local', provider: null, model: null, input_tokens: 0, output_tokens: 0, estimated_cost_usd: 0, created_at: iso(-1) },
    ],
    ai_knowledge_chunks: [],
    ai_knowledge_extractions: [],
    ai_drafts: [],
    ai_settings: [
      { id: 'ai-settings-1', external_search_enabled: false, daily_message_limit: 200, monthly_budget_usd: null, retention_days: 365, created_at: iso(-30) },
    ],
    // Leitura do CalangoGPT (G2) [DEMO]: CAD, núcleos, selo e
    // solicitações de cargo fictícios, marcados, para a ferramenta
    // executar no demo igual ao servidor. Peça genérica e sem nome
    // entram de propósito para a contagem declarada.
    cad_models: [
      { id: 'cad-demo-1', name: 'Modelo completo 4x4 [DEMO]', original_filename: 'modelo-4x4-demo.glb', format: 'glb', size_bytes: 5242880, prototype_id: 'proto-4x4', is_current: true, uploaded_by: 'm-lider', unit: 'mm', part_count: 42, parts_named: 30, parts_generic: 7, parts_unnamed: 5, bbox_width: 1400, bbox_height: 1100, bbox_length: 2400, scene_counted_at: iso(-5), notes: 'Versão fictícia de demonstração [DEMO].', created_at: iso(-5), updated_at: iso(-5) },
      { id: 'cad-demo-0', name: 'Modelo anterior [DEMO]', original_filename: 'modelo-anterior-demo.stl', format: 'stl', size_bytes: 1048576, prototype_id: 'proto-anterior', is_current: false, uploaded_by: 'm-gerente', unit: 'desconhecida', created_at: iso(-90), updated_at: iso(-90) },
    ],
    cad_component_links: [
      { id: 'cadlink-demo-1', cad_model_id: 'cad-demo-1', component_key: 'chassi/tubo-principal', component_name: 'Tubo principal do chassi [DEMO]', subsystem_slug: 'estrutura', link_type: 'estoque', inventory_item_id: 'inv-4', created_by: 'm-lider', created_at: iso(-4) },
      { id: 'cadlink-demo-2', cad_model_id: 'cad-demo-1', component_key: 'freios/mesh_37', component_name: 'mesh_37', subsystem_slug: 'freios', link_type: 'tarefa', task_id: 't-1', created_by: 'm-membro', created_at: iso(-4) },
      { id: 'cadlink-demo-3', cad_model_id: 'cad-demo-1', component_key: 'suspensao/peca-sem-nome', component_name: 'Peça sem nome no arquivo', subsystem_slug: 'suspensao-direcao', link_type: 'documento', document_id: 'doc-2', created_by: 'm-lider', created_at: iso(-3) },
    ],
    gestao_nucleos: [
      { id: 'nuc-demo-1', slug: 'recursos-humanos', name: 'Recursos Humanos', sort_order: 0, is_active: true },
      { id: 'nuc-demo-2', slug: 'patrocinios-e-parcerias', name: 'Patrocínios e Parcerias', sort_order: 1, is_active: true },
      { id: 'nuc-demo-3', slug: 'marketing-comunicacao-e-eventos', name: 'Marketing, Comunicação e Eventos', sort_order: 2, is_active: true },
      { id: 'nuc-demo-4', slug: 'financeiro-compras-e-logistica', name: 'Financeiro, Compras e Logística', sort_order: 3, is_active: true },
      { id: 'nuc-demo-5', slug: 'planejamento-estrategico-e-gestao-de-projetos', name: 'Planejamento Estratégico e Gestão de Projetos', sort_order: 4, is_active: true },
      { id: 'nuc-demo-6', slug: 'qualidade-processos-e-gestao-do-conhecimento', name: 'Qualidade, Processos e Gestão do Conhecimento', sort_order: 5, is_active: true },
    ],
    nucleo_members: [
      { user_id: 'm-vice', nucleo_id: 'nuc-demo-1', is_primary: true, is_leader: true },
      { user_id: 'm-admin', nucleo_id: 'nuc-demo-3', is_primary: true, is_leader: true },
      { user_id: 'm-gerente', nucleo_id: 'nuc-demo-4', is_primary: true, is_leader: true },
      { user_id: 'm-lider', nucleo_id: 'nuc-demo-4', is_primary: true, is_leader: false },
      { user_id: 'm-capitania', nucleo_id: 'nuc-demo-5', is_primary: true, is_leader: false },
    ],
    system_admins: [
      { user_id: 'm-admin', granted_by: 'm-capitania', approved_by: 'm-capitania', created_at: iso(-80) },
      { user_id: 'm-capitania', granted_by: 'm-admin', approved_by: 'm-admin', created_at: iso(-85) },
    ],
    role_change_requests: [
      { id: 'rcr-demo-1', member_id: 'm-trainee', requested_by: 'm-trainee', status: 'pendente', created_at: iso(-1) },
    ],
    notifications: [
      { id: 'n-1', title: 'Estoque abaixo do mínimo [DEMO]', body: 'Rolamento 6205 e Tubo de aço estão no/abaixo do mínimo.', href: '/oficina-e-estoque?aba=estoque', is_read: false, created_at: iso(-1) },
      { id: 'n-2', title: 'Novo comunicado [DEMO]', body: 'Mutirão de oficina no sábado.', href: '/inicio?aba=comunicados', is_read: false, created_at: iso(-3) },
    ],
  };
}
