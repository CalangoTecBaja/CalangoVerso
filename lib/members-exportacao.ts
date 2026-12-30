// Importação e exportação de membros (OR7: separado de
// lib/members.ts): validação de importação com duplicidade e
// exportação sem sensível por padrão, sensível só com permissão.

import { validateBirthDate } from './birthdays';
import { toCsv } from './csv';
import { GESTAO_NUCLEO_NAMES, needsGestaoNucleo } from './hierarquia';
import { ROLE_LABELS, type Competition, type CompetitionParticipant, type CompletenessStatus, type Member, type MemberEmergencyContact, type MemberHealthData, type MemberPersonalData, type Season, type SensitiveCategory, type Subsystem } from './types';
import { ALLERGY_STATUSES, BLOOD_TYPES, COMPLETENESS_LABELS, NEW_IDENTITY_ISSUER, SITUATION_LABELS, allergyLabel, applyIdentityModel, bloodTypeLabel, displayName, formatCpf, formatPhoneBR, inferIdentityModel, isValidCpf, isValidEmail, isValidPhoneBR, normalizeCourse, normalizeCpf, primaryRole } from './members-validacao';

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
  sensitive?: Exclude<SensitiveCategory, 'exportacao'>;
  hint?: string;
}

export const IMPORT_FIELDS: ImportField[] = [
  { key: 'nome_completo', label: 'Nome completo', required: true },
  { key: 'nome_exibicao', label: 'Nome de exibição' },
  { key: 'email_autenticacao', label: 'E-mail de login', required: true, hint: 'único' },
  { key: 'email_contato', label: 'E-mail de contato', sensitive: 'dados_pessoais' },
  { key: 'telefone', label: 'Telefone', sensitive: 'dados_pessoais', hint: '(71) 90000-0000' },
  { key: 'cpf', label: 'CPF', sensitive: 'dados_pessoais', hint: '000.000.000-00' },
  { key: 'rg', label: 'RG', sensitive: 'dados_pessoais' },
  { key: 'rg_orgao', label: 'Órgão emissor do RG', sensitive: 'dados_pessoais' },
  { key: 'rg_uf', label: 'UF do RG', sensitive: 'dados_pessoais', hint: 'BA' },
  { key: 'modelo_identidade', label: 'Modelo de identidade', sensitive: 'dados_pessoais', hint: 'novo (RG = CPF) ou antigo' },
  { key: 'data_nascimento', label: 'Data de nascimento', sensitive: 'dados_pessoais', hint: 'AAAA-MM-DD' },
  { key: 'tipo_sanguineo', label: 'Tipo sanguíneo', sensitive: 'saude', hint: 'A+, O-, nao_sei' },
  { key: 'alergias_status', label: 'Alergias (estado)', sensitive: 'saude', hint: 'possui, nao_possui_conhecidas, nao_sabe' },
  { key: 'alergias_descricao', label: 'Alergias (descrição)', sensitive: 'saude', hint: 'só se possui' },
  { key: 'emergencia_nome', label: 'Emergência: nome', sensitive: 'emergencia' },
  { key: 'emergencia_telefone', label: 'Emergência: telefone', sensitive: 'emergencia' },
  { key: 'emergencia_vinculo', label: 'Emergência: vínculo', sensitive: 'emergencia' },
  { key: 'cargos', label: 'Cargo', hint: 'um cargo só: slug (membro, trainee…)' },
  { key: 'nucleo_gestao', label: 'Núcleo de Gestão', hint: 'nome exato de um dos seis núcleos; obrigatório para Gestão sem ser Gerente, Capitania ou Vice-capitania' },
  { key: 'subsistema_principal', label: 'Subsistema principal', hint: 'nome ou slug' },
  { key: 'subsistemas_adicionais', label: 'Subsistemas adicionais', hint: 'nomes/slugs separados por |' },
  { key: 'data_ingresso', label: 'Data de ingresso', hint: 'AAAA-MM-DD' },
  { key: 'temporada_ingresso', label: 'Temporada de ingresso', hint: 'nome da temporada' },
  { key: 'situacao', label: 'Situação', hint: 'ativo, pendente ou inativo' },
  { key: 'curso', label: 'Curso', hint: 'um dos 8 cursos do CIMATEC (nome exato)' },
  { key: 'competencias', label: 'Competências', hint: 'separadas por |' },
];

export function importTemplateCsv(includeSensitive: boolean): string {
  const fields = IMPORT_FIELDS.filter((f) => includeSensitive || !f.sensitive);
  return toCsv(fields.map((f) => f.key), [
    fields.map((f) => {
      if (f.key === 'nome_completo') return 'Nome Exemplo [DEMO]';
      if (f.key === 'email_autenticacao') return 'exemplo@demo.calangoverso';
      return '';
    }),
  ]);
}

export interface ImportRowResult {
  line: number;
  values: Record<string, string>;
  errors: string[];
  duplicate: string | null;
}

export function validateImportRows(
  rows: Record<string, string>[],
  ctx: {
    existingEmails: Set<string>;
    existingCpfs: Set<string>;
    subsystems: Subsystem[];
    seasons: Season[];
    canEditCategory: (c: Exclude<SensitiveCategory, 'exportacao'>) => boolean;
  },
): ImportRowResult[] {
  const seenEmails = new Set<string>();
  const seenCpfs = new Set<string>();
  const subByKey = new Map<string, Subsystem>();
  for (const s of ctx.subsystems) {
    subByKey.set(s.slug.toLowerCase(), s);
    subByKey.set(s.name.toLowerCase(), s);
  }
  return rows.map((values, idx) => {
    const errors: string[] = [];
    const get = (k: string) => (values[k] ?? '').trim();
    if (!get('nome_completo')) errors.push('Nome completo é obrigatório.');
    const email = get('email_autenticacao').toLowerCase();
    if (!email) errors.push('E-mail de login é obrigatório.');
    else if (!isValidEmail(email)) errors.push('E-mail de login inválido.');
    if (get('email_contato') && !isValidEmail(get('email_contato'))) {
      errors.push('E-mail de contato inválido.');
    }
    if (get('telefone') && !isValidPhoneBR(get('telefone'))) {
      errors.push('Telefone inválido (esperado DDD + número brasileiro).');
    }
    const cpf = normalizeCpf(get('cpf'));
    if (get('cpf') && !isValidCpf(cpf)) errors.push('CPF inválido (dígitos verificadores).');
    if (get('rg_uf') && !/^[A-Za-z]{2}$/.test(get('rg_uf'))) {
      errors.push('UF do RG deve ter 2 letras.');
    }
    const birthError = validateBirthDate(get('data_nascimento'));
    if (birthError) errors.push(birthError);
    const blood = get('tipo_sanguineo');
    if (blood && !BLOOD_TYPES.some((b) => b.value === blood)) {
      errors.push(`Tipo sanguíneo inválido: "${blood}".`);
    }
    const allergy = get('alergias_status');
    if (allergy && !ALLERGY_STATUSES.some((a) => a.value === allergy)) {
      errors.push(`Estado de alergias inválido: "${allergy}".`);
    }
    if (allergy === 'possui' && !get('alergias_descricao')) {
      errors.push('Alergias "possui" exige a descrição.');
    }
    if (allergy && allergy !== 'possui' && get('alergias_descricao')) {
      errors.push('Descrição de alergias só pode existir quando o estado é "possui".');
    }
    const emergencyParts = ['emergencia_nome', 'emergencia_telefone', 'emergencia_vinculo']
      .filter((k) => get(k));
    if (emergencyParts.length > 0 && emergencyParts.length < 3) {
      errors.push('Contato de emergência incompleto (nome, telefone e vínculo).');
    }
    if (get('emergencia_telefone') && !isValidPhoneBR(get('emergencia_telefone'))) {
      errors.push('Telefone de emergência inválido.');
    }
    const importRoles = [...new Set(
      get('cargos').split('|').map((r) => r.trim()).filter(Boolean))];
    for (const role of importRoles) {
      if (!(role in ROLE_LABELS)) {
        errors.push(role === 'administrador' || role === 'piloto' || role === 'conselheiro'
          ? `Cargo "${role}" não existe mais: Administrador é selo técnico, Piloto é função e Conselheiro saiu da hierarquia. Use um dos sete cargos.`
          : `Cargo desconhecido: "${role}".`);
      }
    }
    // Cargo único: linha com mais de um cargo é recusada por inteiro,
    // declarada na prévia. Nada de manter o maior em silêncio.
    if (importRoles.length > 1) {
      errors.push(
        'Informe apenas um cargo por pessoa. Esta linha traz '
        + `${importRoles.length} cargos (${importRoles.join(', ')}): `
        + 'deixe só o cargo da pessoa e importe de novo.');
    }
    const subKeys = [get('subsistema_principal'),
      ...get('subsistemas_adicionais').split('|').map((s) => s.trim())].filter(Boolean);
    for (const key of subKeys) {
      if (!subByKey.has(key.toLowerCase())) errors.push(`Subsistema desconhecido: "${key}".`);
    }
    // Núcleo de Gestão na planilha: nome exato de um dos
    // seis. Obrigatório quando a linha põe a pessoa em Gestão com
    // cargo não isento; Gerente, Capitania e Vice são isentos.
    // Coluna antiga nucleo_principal continua aceita na leitura.
    const nucleoGestao = get('nucleo_gestao') || get('nucleo_principal');
    if (nucleoGestao
      && !(GESTAO_NUCLEO_NAMES as readonly string[]).includes(nucleoGestao)) {
      errors.push(
        `Núcleo desconhecido: "${nucleoGestao}". `
        + `Use o nome exato de um dos seis núcleos: ${GESTAO_NUCLEO_NAMES.join('; ')}.`);
    }
    const importSubsystemIds = subKeys
      .map((key) => subByKey.get(key.toLowerCase())?.id)
      .filter(Boolean) as string[];
    if (importRoles.length === 1
      && needsGestaoNucleo(importRoles[0], importSubsystemIds, ctx.subsystems)
      && !nucleoGestao) {
      errors.push(
        'Núcleo de Gestão é obrigatório nesta linha: a pessoa '
        + 'entra em Gestão sem ser Gerente, Capitania ou Vice-capitania. '
        + 'Preencha a coluna nucleo_gestao com um dos seis núcleos.');
    }
    if (get('data_ingresso') && Number.isNaN(new Date(`${get('data_ingresso')}T12:00:00`).getTime())) {
      errors.push('Data de ingresso inválida (AAAA-MM-DD).');
    }
    if (get('temporada_ingresso')
      && !ctx.seasons.some((s) => s.name.toLowerCase() === get('temporada_ingresso').toLowerCase())) {
      errors.push(`Temporada desconhecida: "${get('temporada_ingresso')}".`);
    }
    if (get('situacao') && !['ativo', 'pendente', 'inativo', 'arquivado'].includes(get('situacao').toLowerCase())) {
      errors.push(`Situação inválida: "${get('situacao')}".`);
    }
    // Curso: opcional na importação (arquivo antigo sem a coluna ou sem
    // o valor continua importando e a completude cobra depois), mas,
    // quando preenchido, precisa ser um dos 8 cursos. Variação de
    // caixa/acento é canonizada para o nome exato nos valores devolvidos.
    const course = get('curso') ? normalizeCourse(get('curso')) : null;
    if (get('curso') && !course) {
      errors.push(`Curso fora da lista do CIMATEC: "${get('curso')}". Use um dos 8 cursos (ex.: Engenharia Mecânica).`);
    }
    // Modelo de identidade: coluna nova e opcional (arquivo antigo sem
    // ela importa igual). 'novo' exige CPF e espelha o RG nele; RG
    // preenchido diferente do CPF é erro da linha, não correção muda.
    const identityModel = get('modelo_identidade').toLowerCase();
    if (identityModel && !['novo', 'antigo'].includes(identityModel)) {
      errors.push(`Modelo de identidade inválido: "${get('modelo_identidade')}" (use novo ou antigo).`);
    }
    if (identityModel === 'novo' && !cpf) {
      errors.push('Modelo novo de identidade exige o CPF (o RG é o próprio CPF).');
    }
    if (identityModel === 'novo' && get('rg')
      && normalizeCpf(get('rg')) !== cpf) {
      errors.push('Modelo novo: o RG precisa ser igual ao CPF (ou deixe o RG vazio para espelhar).');
    }
    // Saúde legada: 'prefiro/prefere não informar' de arquivo antigo
    // continua aceito na importação (não quebra o arquivo), mas não
    // conta como saúde respondida na completude.
    // Sensível preenchido sem permissão da categoria: erro explícito.
    for (const field of IMPORT_FIELDS) {
      if (field.sensitive && get(field.key) && !ctx.canEditCategory(field.sensitive)) {
        errors.push(`Sem permissão para importar "${field.label}" (dado sensível).`);
      }
    }
    let duplicate: string | null = null;
    if (email && ctx.existingEmails.has(email)) duplicate = 'E-mail já cadastrado';
    else if (email && seenEmails.has(email)) duplicate = 'E-mail repetido no arquivo';
    else if (cpf && ctx.existingCpfs.has(cpf)) duplicate = 'CPF já cadastrado';
    else if (cpf && seenCpfs.has(cpf)) duplicate = 'CPF repetido no arquivo';
    if (email) seenEmails.add(email);
    if (cpf) seenCpfs.add(cpf);
    // Valores canonizados para a gravação: curso no nome exato, modelo
    // em minúsculas e, no modelo novo, RG espelhado do CPF e órgão
    // vazio como 'CIN' (mesma regra de applyIdentityModel).
    const normalizedValues = {
      ...values,
      nucleo_gestao: nucleoGestao,
      ...(course ? { curso: course } : {}),
      ...(identityModel ? { modelo_identidade: identityModel } : {}),
      ...(identityModel === 'novo' && cpf ? { rg: cpf } : {}),
      ...(identityModel === 'novo' && !get('rg_orgao')
        ? { rg_orgao: NEW_IDENTITY_ISSUER } : {}),
    };
    return {
      line: idx + 2, values: normalizedValues,
      errors: [...new Set(errors)], duplicate,
    };
  });
}

// ---------------------------------------------------------------------------
// Exportação: campos institucionais por padrão; sensível só com
// members.export_sensitive_data + finalidade + auditoria (a UI registra o
// log antes de baixar). Campo sensível pedido sem permissão é REMOVIDO e
// reportado em `omitted` — nunca exportado em silêncio.
// ---------------------------------------------------------------------------

export interface ExportField {
  key: string;
  label: string;
  sensitive?: Exclude<SensitiveCategory, 'exportacao'>;
}

export const EXPORT_FIELDS: ExportField[] = [
  { key: 'nome_completo', label: 'Nome completo' },
  { key: 'nome_exibicao', label: 'Nome de exibição' },
  { key: 'cargos', label: 'Cargo' },
  { key: 'subsistema_principal', label: 'Subsistema principal' },
  { key: 'subsistemas', label: 'Subsistemas' },
  { key: 'situacao', label: 'Situação' },
  { key: 'ingresso', label: 'Ingresso' },
  { key: 'temporada_ingresso', label: 'Temporada de ingresso' },
  { key: 'curso', label: 'Curso' },
  { key: 'competencias', label: 'Competências' },
  { key: 'completude', label: 'Completude' },
  { key: 'email_autenticacao', label: 'E-mail de login', sensitive: 'dados_pessoais' },
  { key: 'email_contato', label: 'E-mail de contato', sensitive: 'dados_pessoais' },
  { key: 'telefone', label: 'Telefone', sensitive: 'dados_pessoais' },
  { key: 'cpf', label: 'CPF', sensitive: 'dados_pessoais' },
  { key: 'rg', label: 'RG', sensitive: 'dados_pessoais' },
  { key: 'modelo_identidade', label: 'Modelo de identidade', sensitive: 'dados_pessoais' },
  { key: 'data_nascimento', label: 'Data de nascimento', sensitive: 'dados_pessoais' },
  { key: 'tipo_sanguineo', label: 'Tipo sanguíneo (autodeclarado)', sensitive: 'saude' },
  { key: 'alergias', label: 'Alergias', sensitive: 'saude' },
  { key: 'emergencia', label: 'Contato de emergência', sensitive: 'emergencia' },
];

export const DEFAULT_EXPORT_KEYS = EXPORT_FIELDS.filter((f) => !f.sensitive)
  .map((f) => f.key);

export type MemberExportScope =
  | 'geral' | 'subsistema' | 'ativos' | 'competicao' | 'selecionados' | 'ficha';

/** Quem pode incluir campo sensível NESTE escopo, recalculado a cada
 *  troca de escopo (OR1). Regra vigente: members.export_sensitive_data
 *  é só da Capitania; a própria pessoa exporta a própria ficha. Abrir
 *  pela ficha própria e trocar para geral NÃO libera sensível de
 *  terceiros para Vice, Orientador ou Gerente. */
export function canExportSensitiveForScope(input: {
  hasExportSensitivePermission: boolean;
  scope: MemberExportScope;
  memberId?: string | null;
  currentUserId?: string | null;
}): boolean {
  if (input.hasExportSensitivePermission) return true;
  return input.scope === 'ficha'
    && Boolean(input.memberId)
    && input.memberId === input.currentUserId;
}

/**
 * Escopo "para competição" da exportação (OR3): só quem está em
 * competition_participants (0045) da etapa escolhida. Antes exportava
 * todos os ativos, com risco de expor dado sensível de quem não vai.
 * Participante sem perfil no diretório (arquivado ou fora da leitura)
 * não entra nem é inventado: a contagem de vínculos sem perfil volta
 * separada para a tela declarar. Sem competição escolhida ou sem
 * participante, o resultado é vazio declarado, nunca a equipe toda.
 */
export function membersForCompetitionExport(input: {
  members: readonly Member[];
  participants: readonly CompetitionParticipant[];
  competitionId: string | null | undefined;
}): { members: Member[]; participantCount: number; missingProfiles: number } {
  if (!input.competitionId) {
    return { members: [], participantCount: 0, missingProfiles: 0 };
  }
  const participantIds = [...new Set(input.participants
    .filter((p) => p.competition_id === input.competitionId)
    .map((p) => p.member_id))];
  const byId = new Map(input.members.map((m) => [m.id, m]));
  const members = participantIds
    .map((id) => byId.get(id))
    .filter((m): m is Member => Boolean(m))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'));
  return {
    members,
    participantCount: participantIds.length,
    missingProfiles: participantIds.length - members.length,
  };
}

/** Finalidade auditada da exportação: escopo, competição e
 *  quantidade entram no log, sem nenhum valor exportado. */
export function exportAuditPurpose(input: {
  purpose: string;
  scope: MemberExportScope;
  count: number;
  sensitiveKeys: readonly string[];
  competition?: Pick<Competition, 'id' | 'name'> | null;
}): string {
  const parts = [
    input.purpose.trim(),
    input.sensitiveKeys.length
      ? `[com campos sensíveis: ${input.sensitiveKeys.join(', ')}]`
      : '[sem campos sensíveis]',
    `escopo ${input.scope}`,
  ];
  if (input.scope === 'competicao' && input.competition) {
    parts.push(
      `competição ${input.competition.name} (${input.competition.id})`);
  }
  parts.push(
    `${input.count} ${input.count === 1 ? 'registro' : 'registros'}`);
  return parts.join(' · ');
}

/** Categorias sensíveis que os campos pedidos exigem, para buscar só
 *  o necessário pela leitura auditada. */
export function sensitiveCategoriesForExportKeys(
  keys: readonly string[],
): Exclude<SensitiveCategory, 'exportacao'>[] {
  const categories = new Set<Exclude<SensitiveCategory, 'exportacao'>>();
  for (const key of keys) {
    const field = EXPORT_FIELDS.find((f) => f.key === key);
    if (field?.sensitive) categories.add(field.sensitive);
  }
  return [...categories];
}

export function buildExport(
  members: Member[],
  requestedKeys: string[],
  ctx: {
    subsystems: Subsystem[];
    seasons: Season[];
    personalOf: (m: Member) => MemberPersonalData | undefined;
    healthOf: (m: Member) => MemberHealthData | undefined;
    emergencyOf: (m: Member) => MemberEmergencyContact[];
    completenessOf: (m: Member) => CompletenessStatus | undefined;
    canExportSensitive: boolean;
    /** E-mail de login vindo da leitura sensível auditada (0048). O
     *  diretório não carrega e-mail de terceiro: sem isto, o campo
     *  sensível email_autenticacao sai vazio para terceiros. */
    loginEmailOf?: (m: Member) => string | undefined;
  },
): { csv: string; fields: ExportField[]; omitted: ExportField[] } {
  const fields: ExportField[] = [];
  const omitted: ExportField[] = [];
  for (const key of requestedKeys) {
    const field = EXPORT_FIELDS.find((f) => f.key === key);
    if (!field) continue;
    if (field.sensitive && !ctx.canExportSensitive) omitted.push(field);
    else fields.push(field);
  }
  const subName = (id?: string) =>
    ctx.subsystems.find((s) => s.id === id)?.name ?? '';
  const value = (m: Member, key: string): string => {
    const personal = ctx.personalOf(m);
    const health = ctx.healthOf(m);
    switch (key) {
      case 'nome_completo': return m.full_name;
      case 'nome_exibicao': return displayName(m);
      case 'cargos': return [
        primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : '',
        ...(m.is_pilot ? ['Piloto (função)'] : []),
        ...(m.is_system_admin ? ['Administrador (selo técnico)'] : []),
      ].filter(Boolean).join(' | ');
      case 'subsistema_principal': return subName(m.primary_subsystem_id ?? m.subsystem_ids[0]);
      case 'subsistemas': return m.subsystem_ids.map(subName).join(' | ');
      case 'situacao': return SITUATION_LABELS[m.status];
      case 'ingresso': return m.entry_date ?? (m.entry_year ? String(m.entry_year) : '');
      case 'temporada_ingresso':
        return ctx.seasons.find((s) => s.id === m.entry_season_id)?.name ?? '';
      case 'curso': return m.course ?? '';
      case 'competencias': return (m.skills ?? []).join(' | ');
      case 'completude': {
        const c = ctx.completenessOf(m);
        return c ? COMPLETENESS_LABELS[c] : '';
      }
      case 'email_autenticacao': return ctx.loginEmailOf?.(m) ?? m.email;
      case 'email_contato': return personal?.contact_email ?? '';
      case 'telefone': return personal?.phone ? formatPhoneBR(personal.phone) : '';
      case 'cpf': return personal?.cpf ? formatCpf(personal.cpf) : '';
      case 'rg': return [personal?.rg, personal?.rg_issuer, personal?.rg_uf]
        .filter(Boolean).join(' ');
      // Declarado ou inferido só pelo RG igual ao CPF (nunca presumido
      // 'antigo'); vazio quando não dá para saber.
      case 'modelo_identidade': return inferIdentityModel(personal) ?? '';
      case 'data_nascimento': return personal?.birth_date ?? '';
      case 'tipo_sanguineo': return health?.blood_type ? bloodTypeLabel(health.blood_type) : '';
      case 'alergias': return health?.allergy_status ? allergyLabel(health) : '';
      case 'emergencia': {
        const primary = [...ctx.emergencyOf(m)].sort(
          (a, b) => Number(b.is_primary) - Number(a.is_primary))[0];
        return primary
          ? `${primary.name} (${primary.relationship}) ${formatPhoneBR(primary.phone)}`
          : '';
      }
      default: return '';
    }
  };
  return {
    csv: toCsv(fields.map((f) => f.key), members.map((m) => fields.map((f) => value(m, f.key)))),
    fields,
    omitted,
  };
}

// ---------------------------------------------------------------------------
// Solicitações de dados do titular (LGPD, migration 0023): correção,
// exclusão e atualização de cadastro. Fluxo completo e auditável:
//   titular (ou gestão, p/ atualização) solicita → responsável trata
//   (aberta → em_analise) → decisão registrada (atendida/recusada, com
//   justificativa, autor e data) → titular vê o desfecho no próprio perfil.
// Nada é apagado pela solicitação: exclusão atendida registra a DECISÃO;
// a remoção em si é ato separado, posterior e também registrado. Solicitação
// decidida é imutável (trigger no banco; aqui é o espelho puro da regra).
// ---------------------------------------------------------------------------
