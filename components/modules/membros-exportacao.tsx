'use client';

// Importação, exportação, carteirinha e emergência (OR7: separado de
// membros.tsx). Exportação sensível continua auditada e recalculada
// pelo escopo atual; importação lê o arquivo em memória e descarta.

import { CreditCard, Download, Printer, Siren, Upload } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { inviteMember } from '@/app/actions';
import { fmtDate } from '@/lib/format';
import { DEFAULT_EXPORT_KEYS, EMERGENCY_PURPOSE_SUGGESTIONS, EXPORT_FIELDS, IMPORT_FIELDS, buildExport, canExportSensitiveForScope, exportAuditPurpose, membersForCompetitionExport, displayName, emergencyCardData, emergencyQuickList, formatPhoneBR, importTemplateCsv, initials, internalId, normalizeCpf, normalizePhoneBR, parseCsv, primaryRole, sensitiveCategoriesForExportKeys, validateImportRows, validateRoleGovernance, verificationCode } from '@/lib/members';
import { canHierarquia as can, effectiveMemberPermissions as memberPermissions, memberRoleSummary, nucleosOfMember } from '@/lib/hierarquia';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import { downloadCsvText } from '@/lib/csv';
import { downloadUrl } from '@/lib/download';
import { currentSeasonResolution } from '@/lib/seasons';
import { useHub, type MemberSensitiveData } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { ROLE_LABELS, type AllergyStatus, type BloodType, type Member, type RoleSlug } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal, RestrictedNotice } from '../ui';
import { MemberAvatar, useMemberDerived } from './membros-paineis';


export function ImportMembersModal({ onClose }: { onClose: () => void }) {
  const {
    data, mode, currentUser, addRecord, assignRoles, gestaoNucleos, toast,
    checkImportDuplicates,
  } = useHub();
  const perms = memberPermissions(currentUser);
  const canEditCategory = (c: 'dados_pessoais' | 'saude' | 'emergencia') =>
    perms.has({
      dados_pessoais: 'members.edit_personal_data',
      saude: 'members.edit_health_data',
      emergencia: 'members.edit_emergency_contacts',
    }[c] as never);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const mappedRows = useMemo(() => rows.map((row) => {
    const out: Record<string, string> = {};
    for (const field of IMPORT_FIELDS) {
      const idx = mapping[field.key];
      out[field.key] = idx === undefined ? '' : (row[idx] ?? '');
    }
    return out;
  }), [rows, mapping]);

  // Duplicidade sem baixar e-mail nem CPF de ninguém (0048): o
  // servidor devolve só, dos valores do arquivo, quais já existem.
  // Sem a conferência neste ambiente, vale só o que já está em
  // memória e a tela declara a limitação.
  const [serverDuplicates, setServerDuplicates] = useState<{
    emails: Set<string>; cpfs: Set<string>;
  } | null>(null);
  const [duplicatesUnavailable, setDuplicatesUnavailable] = useState(false);
  useEffect(() => {
    if (mode !== 'supabase' || mappedRows.length === 0) {
      setServerDuplicates(null);
      setDuplicatesUnavailable(false);
      return;
    }
    let cancelled = false;
    const emails = mappedRows.map((r) => r.email_autenticacao ?? '')
      .filter(Boolean);
    const cpfs = mappedRows.map((r) => normalizeCpf(r.cpf ?? ''))
      .filter(Boolean);
    void checkImportDuplicates(emails, cpfs).then((found) => {
      if (cancelled) return;
      setServerDuplicates(found);
      setDuplicatesUnavailable(!found);
    });
    return () => { cancelled = true; };
  }, [mode, mappedRows, checkImportDuplicates]);

  const validation = useMemo(() => validateImportRows(mappedRows, {
    existingEmails: new Set([
      ...data.members.map((m) => m.email.toLowerCase()).filter(Boolean),
      ...(serverDuplicates?.emails ?? []),
    ]),
    existingCpfs: new Set([
      ...(data.member_personal_data
        .map((x) => x.cpf).filter(Boolean) as string[]),
      ...(serverDuplicates?.cpfs ?? []),
    ]),
    subsystems: data.subsystems,
    seasons: data.seasons,
    canEditCategory: mode === 'supabase' ? () => true : canEditCategory,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [mappedRows, data, serverDuplicates]);

  const importable = validation.filter((r) => !r.errors.length && !r.duplicate);

  const onFile = async (file: File) => {
    setResult(null);
    if (/\.xlsx?$/i.test(file.name)) {
      toast('XLSX ainda não é aceito (biblioteca pesada; pendente declarado). Salve a planilha como CSV e importe o CSV.', 'erro');
      return;
    }
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      toast('Arquivo sem linhas de dados (cabeçalho + ao menos 1 linha).', 'erro');
      return;
    }
    const [head, ...body] = parsed;
    setHeaders(head);
    setRows(body);
    setFileName(file.name);
    const auto: Record<string, number> = {};
    for (const field of IMPORT_FIELDS) {
      const idx = head.findIndex((h) =>
        h.trim().toLowerCase() === field.key
        || h.trim().toLowerCase() === field.label.toLowerCase());
      if (idx >= 0) auto[field.key] = idx;
    }
    setMapping(auto);
  };

  const runImport = async () => {
    setImporting(true);
    // Relatório honesto por linha: sucesso só conta com todas as
    // escritas da linha confirmadas. No Supabase a importação só envia
    // convites (não existe perfil ainda): cargo e subsistema nascem na
    // aprovação e categorias depois que a pessoa entrar, então nada
    // disso é gravado nem contado como importado.
    let created = 0;
    let invitedCount = 0;
    const failures: string[] = [];
    const lineNotes: string[] = [];
    try {
      for (const row of importable) {
        const v = row.values;
        const roles = v.cargos.split('|').map((r) => r.trim())
          .filter(Boolean) as RoleSlug[];
        const subByKey = new Map<string, string>();
        for (const sub of data.subsystems) {
          subByKey.set(sub.slug.toLowerCase(), sub.id);
          subByKey.set(sub.name.toLowerCase(), sub.id);
        }
        const primaryId = v.subsistema_principal
          ? subByKey.get(v.subsistema_principal.toLowerCase()) : undefined;
        const subsystemIds = [...new Set([
          ...(primaryId ? [primaryId] : []),
          ...v.subsistemas_adicionais.split('|').map((x) => x.trim())
            .filter(Boolean)
            .map((x) => subByKey.get(x.toLowerCase()))
            .filter(Boolean) as string[],
        ])];
        const status = (v.situacao.toLowerCase() === 'inativo'
          ? 'arquivado'
          : v.situacao.toLowerCase() || (roles.length ? 'ativo' : 'pendente')) as Member['status'];
        const season = data.seasons.find(
          (x) => x.name.toLowerCase() === v.temporada_ingresso.toLowerCase());
        if (mode === 'supabase') {
          const invited = await inviteMember(
            v.email_autenticacao.trim(), v.nome_completo.trim());
          if (!invited.ok) {
            failures.push(`Linha ${row.line}: convite não enviado (${invited.message ?? 'falha no convite'}).`);
            continue;
          }
          invitedCount += 1;
          const notApplied = [
            roles.length ? 'cargo' : null,
            v.nucleo_gestao ? 'núcleo' : null,
            subsystemIds.length ? 'subsistemas' : null,
            (v.cpf || v.rg || v.telefone || v.email_contato
              || v.data_nascimento || v.tipo_sanguineo || v.alergias_status
              || v.emergencia_nome) ? 'categorias' : null,
            (v.curso || v.competencias || v.data_ingresso
              || v.temporada_ingresso || v.situacao || v.nome_exibicao)
              ? 'dados institucionais' : null,
          ].filter(Boolean);
          lineNotes.push(
            `Linha ${row.line}: convite enviado para ${v.email_autenticacao.trim()}; `
            + 'cargo, subsistema e núcleo são definidos na aprovação e categorias '
            + 'depois que a pessoa entrar'
            + (notApplied.length
              ? ` (${notApplied.join(', ')} da planilha não foram gravados).`
              : '.'));
          continue;
        }
        // Demo: mesma hierarquia e trava de ativo sem cargo do
        // formulário, antes de criar qualquer coisa da linha.
        const governanceError = validateRoleGovernance({
          actorId: currentUser?.id ?? null,
          actorRoles: currentUser?.roles ?? [],
          memberId: `importacao-linha-${row.line}`,
          currentRoles: [],
          nextRoles: roles,
          nextStatus: status,
          members: data.members,
          managerRoles: (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
            .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage')),
        });
        if (governanceError) {
          failures.push(`Linha ${row.line}: ${governanceError}`);
          continue;
        }
        const memberId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const nucleoId = v.nucleo_gestao
          ? gestaoNucleos.find((n) => n.name === v.nucleo_gestao)?.id
          : undefined;
        if (v.nucleo_gestao && !nucleoId) {
          failures.push(`Linha ${row.line}: núcleo "${v.nucleo_gestao}" não encontrado neste ambiente. Nada da linha foi criado.`);
          continue;
        }
        const ok = await addRecord('members', {
          id: memberId,
          full_name: v.nome_completo.trim(),
          display_name: v.nome_exibicao.trim() || undefined,
          email: v.email_autenticacao.trim().toLowerCase(),
          roles, subsystem_ids: subsystemIds,
          primary_subsystem_id: primaryId,
          primary_nucleo_id: nucleoId,
          nucleo_ids: nucleoId ? [nucleoId] : undefined,
          status,
          course: v.curso.trim() || undefined,
          skills: v.competencias.split('|').map((x) => x.trim()).filter(Boolean),
          entry_date: v.data_ingresso || undefined,
          entry_season_id: season?.id,
        });
        if (!ok) {
          failures.push(`Linha ${row.line}: falha ao criar o membro; nada da linha foi contado como importado.`);
          continue;
        }
        if (nucleoId) {
          const linked = await assignRoles(
            memberId, roles, subsystemIds, primaryId ?? null, nucleoId);
          if (!linked) {
            failures.push(`Linha ${row.line}: membro criado, mas o núcleo de Gestão não foi vinculado. Confira a ficha e complete manualmente; a linha não conta como importação completa.`);
            continue;
          }
        }
        // Categorias: cada escrita conferida. Falha aqui é linha
        // parcial declarada, nunca sucesso completo.
        const categoryWrites: { label: string; run: () => Promise<boolean> }[] = [];
        if (v.cpf || v.rg || v.telefone || v.email_contato || v.data_nascimento) {
          categoryWrites.push({
            label: 'dados pessoais',
            run: () => addRecord('member_personal_data', {
              member_id: memberId,
              cpf: v.cpf ? normalizeCpf(v.cpf) : undefined,
              rg: v.rg || undefined, rg_issuer: v.rg_orgao || undefined,
              rg_uf: v.rg_uf.toUpperCase() || undefined,
              phone: v.telefone ? normalizePhoneBR(v.telefone) ?? undefined : undefined,
              contact_email: v.email_contato || undefined,
              birth_date: v.data_nascimento || undefined,
            }),
          });
        }
        if (v.tipo_sanguineo || v.alergias_status) {
          categoryWrites.push({
            label: 'saúde',
            run: () => addRecord('member_health_data', {
              member_id: memberId,
              blood_type: (v.tipo_sanguineo || undefined) as BloodType | undefined,
              allergy_status: (v.alergias_status || undefined) as AllergyStatus | undefined,
              allergy_description: v.alergias_status === 'possui'
                ? v.alergias_descricao : undefined,
            }),
          });
        }
        if (v.emergencia_nome) {
          categoryWrites.push({
            label: 'emergência',
            run: () => addRecord('member_emergency_contacts', {
              member_id: memberId, name: v.emergencia_nome,
              phone: normalizePhoneBR(v.emergencia_telefone) ?? v.emergencia_telefone,
              relationship: v.emergencia_vinculo, is_primary: true, sort_order: 0,
            }),
          });
        }
        const failedCategories: string[] = [];
        for (const write of categoryWrites) {
          if (!await write.run()) failedCategories.push(write.label);
        }
        if (failedCategories.length) {
          failures.push(
            `Linha ${row.line}: membro criado, mas ${failedCategories.join(', ')} `
            + 'não gravou. Confira a ficha e complete manualmente; a linha '
            + 'não conta como importação completa.');
          continue;
        }
        created += 1;
      }
    } finally {
      setImporting(false);
    }
    const skippedDup = validation.filter((r) => r.duplicate).length;
    const skippedErr = validation.filter((r) => r.errors.length).length;
    const successPart = mode === 'supabase'
      ? `${invitedCount} ${invitedCount === 1 ? 'convite enviado' : 'convites enviados'} `
        + '(perfil, cargo, subsistema e núcleo só na aprovação)'
      : `${created} ${created === 1 ? 'criado' : 'criados'}`;
    setResult(
      `Importação concluída: ${successPart}, `
      + `${skippedDup} ${skippedDup === 1 ? 'duplicado pulado' : 'duplicados pulados'} `
      + `sem sobrescrever, ${skippedErr} ${skippedErr === 1 ? 'linha com erro pulada' : 'linhas com erro puladas'}.`
      + (lineNotes.length ? ` ${lineNotes.join(' ')}` : '')
      + (failures.length
        ? ` Falhas (${failures.length}): ${failures.join(' ')} `
          + 'O arquivo continua carregado para conferência; corrija e '
          + 'importe de novo só as linhas que faltam (duplicadas são puladas).'
        : ''),
    );
    // Arquivo só sai da tela sem falha: havendo falha, fica para
    // conferência e nova tentativa das linhas que faltam.
    if (!failures.length) {
      setHeaders([]); setRows([]); setMapping({}); setFileName('');
    }
  };

  return (
    <Modal open onClose={onClose} wide title="Importar membros (CSV)">
      <div className="space-y-4 text-sm">
        <p className="text-neutral-600 dark:text-neutral-400">
          {mode === 'supabase'
            ? 'No Supabase a importação só envia convites: ainda não existe '
              + 'perfil, então cargo, subsistema, núcleo e categorias da planilha '
              + 'não são gravados. Cargo e subsistema são definidos na '
              + 'aprovação, em Administração; categorias, depois que a '
              + 'pessoa entrar. '
            : 'Sensível só com permissão da categoria. '}
          Duplicidade por e-mail/CPF é pulada, sem sobrescrever. Arquivo{' '}
          <strong>não é retido</strong> no servidor; havendo falha, ele
          continua carregado nesta tela para conferência. XLSX pendente:
          importe CSV.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost}
            onClick={() => downloadCsvText(
              'modelo-importacao-membros.csv',
              importTemplateCsv(
                canEditCategory('dados_pessoais') || canEditCategory('saude')
                || canEditCategory('emergencia'),
              ),
            )}>
            <Download size={15} /> Baixar modelo CSV
          </button>
          <label className={`${btnPrimary} cursor-pointer`}>
            <Upload size={15} /> Escolher arquivo CSV
            <input type="file" accept=".csv,.xlsx,.xls,text/csv" className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = '';
              }} />
          </label>
          {fileName && <span className="self-center text-neutral-600 dark:text-neutral-400">{fileName}</span>}
        </div>

        {duplicatesUnavailable && (
          <p role="alert" className="rounded-xl border border-amber-500/60 bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            Conferência de duplicidade no servidor indisponível neste
            ambiente (falta a migration 0048): a prévia só compara com
            o que já está em memória. Confira e-mails repetidos antes
            de importar.
          </p>
        )}

        {result && (
          <p role="status" className="rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-4 py-3">
            {result}
          </p>
        )}

        {headers.length > 0 && (
          <>
            <fieldset>
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Mapeamento de colunas
              </legend>
              <div className="grid max-h-52 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {IMPORT_FIELDS.map((field) => (
                  <label key={field.key} className="flex items-center gap-2">
                    <span className="w-44 shrink-0">
                      {field.label}{field.required ? ' *' : ''}
                      {field.sensitive && (
                        <span className="ml-1 text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                          sensível
                        </span>
                      )}
                    </span>
                    <select className={inputCls} value={mapping[field.key] ?? ''}
                      aria-label={`Coluna para ${field.label}`}
                      onChange={(e) => setMapping({
                        ...mapping,
                        [field.key]: e.target.value === '' ? undefined as never : Number(e.target.value),
                      })}>
                      <option value="">Não importar</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <p className="mb-2 font-bold">
                Prévia e validação: {validation.length}{' '}
                {validation.length === 1 ? 'linha' : 'linhas'} ·{' '}
                {importable.length} {importable.length === 1 ? 'pronta' : 'prontas'} ·{' '}
                {validation.filter((r) => r.duplicate).length}{' '}
                {validation.filter((r) => r.duplicate).length === 1 ? 'duplicada' : 'duplicadas'} ·{' '}
                {validation.filter((r) => r.errors.length).length} com erro
              </p>
              <div className="max-h-64 overflow-auto rounded-xl border border-neutral-200 dark:border-carbon-700">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-carbon-700">
                      <th className="px-3 py-2">Linha</th>
                      <th className="px-3 py-2">Nome</th>
                      <th className="px-3 py-2">E-mail</th>
                      <th className="px-3 py-2">Situação da linha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validation.slice(0, 50).map((r) => (
                      <tr key={r.line} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                        <td className="px-3 py-2">{r.line}</td>
                        <td className="px-3 py-2">{r.values.nome_completo || 'Não informado'}</td>
                        <td className="px-3 py-2">{r.values.email_autenticacao || 'Não informado'}</td>
                        <td className="px-3 py-2">
                          {r.duplicate
                            ? <span className="font-bold text-yellow-700 dark:text-calango">Duplicada: {r.duplicate} (será pulada)</span>
                            : r.errors.length
                              ? <span className="font-semibold text-red-600 dark:text-red-400">{r.errors.join(' ')}</span>
                              : <span className="font-semibold text-emerald-700 dark:text-emerald-300">Pronta</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validation.length > 50 && (
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Mostrando 50 de {validation.length} linhas na prévia; a
                  validação cobre todas.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
              <button type="button" className={btnPrimary}
                disabled={importing || importable.length === 0}
                onClick={() => void runImport()}>
                {importing ? 'Importando…' : `Confirmar importação (${importable.length})`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Exportação: escopo + seleção de campos. Sensível fora por padrão.
// Com campo sensível: só Capitania ou a própria ficha, leitura pela
// RPC auditada em lote. Sem campo sensível: exportação institucional
// de Capitania e Vice, com log distinguindo as duas no servidor
// (0048). CSV completo; PDF pela impressão do navegador (declarado);
// XLSX pendente (biblioteca pesada).
// ---------------------------------------------------------------------------

export type ExportScope =
  | 'geral' | 'subsistema' | 'ativos' | 'competicao' | 'selecionados' | 'ficha';

export function ExportMembersModal({ scope: initialScope, memberId, selectedIds, onClose }: {
  scope: ExportScope;
  memberId?: string;
  selectedIds?: Set<string>;
  onClose: () => void;
}) {
  const {
    data, currentUser, logSensitiveAccess,
    loadMembersSensitiveForExport, toast, collectionLoadInfo, mode,
  } = useHub();
  const derived = useMemberDerived();
  const [scope, setScope] = useState<ExportScope>(initialScope);
  // Recalculado pelo escopo ATUAL (OR1): abrir pela ficha própria e
  // trocar para geral não libera sensível de terceiros. Na abertura
  // pela ficha própria o seletor fica travado nesse escopo.
  const ownFichaOpening = initialScope === 'ficha'
    && Boolean(memberId) && currentUser?.id === memberId;
  const canExportSensitive = canExportSensitiveForScope({
    hasExportSensitivePermission:
      can(currentUser, 'members.export_sensitive_data'),
    scope, memberId, currentUserId: currentUser?.id,
  });
  const [subsystemId, setSubsystemId] = useState(data.subsystems[0]?.id ?? '');
  const [competitionId, setCompetitionId] = useState(data.competitions[0]?.id ?? '');
  const [fields, setFields] = useState<Set<string>>(new Set(DEFAULT_EXPORT_KEYS));
  const [purpose, setPurpose] = useState('');
  const [exporting, setExporting] = useState(false);

  // Escopo competição (OR3): só participantes da etapa em
  // competition_participants (0045). Quem não vai não entra, nem
  // com campo sensível. Sem participante, vazio declarado.
  const competitionExport = useMemo(
    () => membersForCompetitionExport({
      members: visibleMembers(data.members, currentUser?.id),
      participants: data.competition_participants ?? [],
      competitionId,
    }),
    [data.members, currentUser?.id, data.competition_participants, competitionId],
  );
  const competition = data.competitions
    .find((c) => c.id === competitionId) ?? null;
  const participantsState =
    collectionLoadInfo.competition_participants?.state;
  const competitionBlocked = scope === 'competicao' && mode === 'supabase'
    && participantsState !== undefined
    && participantsState !== 'carregada';

  const members = useMemo(() => {
    switch (scope) {
      case 'ficha': return data.members.filter((m) => m.id === memberId);
      case 'selecionados':
        return data.members.filter((m) => selectedIds?.has(m.id));
      case 'subsistema':
        return visibleMembers(data.members, currentUser?.id)
          .filter((m) => m.subsystem_ids.includes(subsystemId));
      case 'ativos':
        return visibleMembers(data.members, currentUser?.id)
          .filter((m) => m.status === 'ativo');
      case 'competicao':
        return competitionExport.members;
      default: return visibleMembers(data.members, currentUser?.id);
    }
  }, [scope, data.members, currentUser?.id, memberId, selectedIds,
    subsystemId, competitionExport]);

  const sensitiveSelected = EXPORT_FIELDS
    .filter((f) => f.sensitive && fields.has(f.key));

  const build = (fresh?: Map<string, MemberSensitiveData>) =>
    buildExport(members, [...fields], {
      subsystems: data.subsystems,
      seasons: data.seasons,
      // Sensível só do mapa recém-lido pela RPC auditada, guardado
      // local nesta exportação. Sem mapa, nenhum valor sensível de
      // terceiro existe em memória para montar arquivo.
      personalOf: (m) => fresh?.get(m.id)?.personal ?? undefined,
      healthOf: (m) => fresh?.get(m.id)?.health ?? undefined,
      emergencyOf: (m) => fresh?.get(m.id)?.emergency ?? [],
      loginEmailOf: (m) => fresh?.get(m.id)?.loginEmail,
      completenessOf: (m) => derived.detailOf(m).status,
      canExportSensitive,
    });

  const auditAndRun = async (run: (csv: string) => void) => {
    if (!purpose.trim()) {
      toast('Informe a finalidade da exportação.', 'erro');
      return;
    }
    if (sensitiveSelected.length && !canExportSensitive) {
      toast('Campos sensíveis exigem a permissão de exportação sensível.', 'erro');
      return;
    }
    if (scope === 'competicao') {
      if (!competition) {
        toast('Escolha a competição da exportação.', 'erro');
        return;
      }
      if (competitionBlocked) {
        toast(participantsState === 'erro'
          ? 'Participantes da competição não puderam ser lidos. Exportação bloqueada para não exportar quem não vai.'
          : 'Participantes da competição em leitura parcial. Exportação bloqueada até a lista estar completa.', 'erro');
        return;
      }
      if (members.length === 0) {
        toast(`Nenhum participante cadastrado em ${competition.name}. Nada foi exportado.`, 'erro');
        return;
      }
    }
    if (members.length === 0) {
      toast('Nenhum registro neste escopo. Nada foi exportado.', 'erro');
      return;
    }
    setExporting(true);
    try {
      // Auditoria com competição e quantidade (OR3), sem valores.
      const purposeText = exportAuditPurpose({
        purpose,
        scope,
        count: members.length,
        sensitiveKeys: sensitiveSelected.map((f) => f.key),
        competition: scope === 'competicao' ? competition : null,
      });
      let fresh: Map<string, MemberSensitiveData> | undefined;
      if (sensitiveSelected.length) {
        // Leitura e log de exportação na mesma transação da RPC:
        // se ela recusa, nenhum arquivo nasce e nenhum log falso fica.
        const loaded = await loadMembersSensitiveForExport(
          members.map((m) => m.id),
          sensitiveCategoriesForExportKeys([...fields]),
          purposeText,
        );
        if (!loaded) return;
        fresh = loaded;
      } else {
        const logged = await logSensitiveAccess({
          targetMemberId: scope === 'ficha' ? memberId : undefined,
          category: 'exportacao',
          action: 'exportacao',
          purpose: purposeText,
          sensitiveExport: false,
        });
        if (!logged) return;
      }
      const { csv, omitted } = build(fresh);
      if (omitted.length) {
        toast(`Campos omitidos por falta de permissão: ${omitted.map((f) => f.label).join(', ')}.`, 'erro');
      }
      run(csv);
      toast(`Exportação registrada e gerada com ${members.length} ${members.length === 1 ? 'registro' : 'registros'}.`);
      onClose();
    } finally {
      setExporting(false);
    }
  };

  const printPdf = () => {
    void auditAndRun((csv) => {
      const rows = parseCsv(csv);
      const win = window.open('', '_blank');
      if (!win) { toast('Permita pop-ups para imprimir/PDF.', 'erro'); return; }
      const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <title>Membros CalangoTec</title>
        <style>body{font-family:Arial,sans-serif}h1{font-size:18px}
        table{border-collapse:collapse;width:100%;font-size:11px}
        th,td{border:1px solid #999;padding:4px 6px;text-align:left}
        th{background:#0a0a0a;color:#ffcc00}</style></head><body>
        <h1>CalangoTec Baja: membros (exportação interna)</h1>
        <p>Finalidade: ${esc(purpose)} · ${members.length} ${members.length === 1 ? 'registro' : 'registros'}</p>
        <table>${rows.map((r, i) => `<tr>${r.map((c) => i === 0
          ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
        </table></body></html>`);
      win.document.close();
      win.focus();
      win.print();
    });
  };

  return (
    <Modal open onClose={onClose} wide title="Exportar membros">
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Escopo">
            <select className={inputCls} value={scope}
              disabled={ownFichaOpening}
              onChange={(e) => {
                const nextScope = e.target.value as ExportScope;
                setScope(nextScope);
                // Escopo novo sem direito a sensível: campo sensível
                // marcado sai da seleção, não fica esperando o erro.
                if (!canExportSensitiveForScope({
                  hasExportSensitivePermission:
                    can(currentUser, 'members.export_sensitive_data'),
                  scope: nextScope, memberId,
                  currentUserId: currentUser?.id,
                })) {
                  setFields((prev) => new Set([...prev].filter(
                    (key) => !EXPORT_FIELDS
                      .find((f) => f.key === key)?.sensitive)));
                }
              }}>
              <option value="geral">Geral (todos)</option>
              <option value="subsistema">Por subsistema</option>
              <option value="ativos">Só ativos</option>
              <option value="competicao">Para competição (participantes da etapa)</option>
              <option value="selecionados" disabled={!selectedIds?.size}>
                Selecionados na tabela ({selectedIds?.size ?? 0})
              </option>
              <option value="ficha" disabled={!memberId}>Ficha individual</option>
            </select>
            {ownFichaOpening && (
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                Exportação da sua ficha: o escopo fica travado aqui.
                Campo sensível de terceiros é só da Capitania.
              </span>
            )}
          </Field>
          {scope === 'subsistema' && (
            <Field label="Subsistema">
              <select className={inputCls} value={subsystemId}
                onChange={(e) => setSubsystemId(e.target.value)}>
                {data.subsystems.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
          )}
          {scope === 'competicao' && (
            <Field label="Competição">
              <select className={inputCls} value={competitionId}
                onChange={(e) => setCompetitionId(e.target.value)}>
                {data.competitions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                Só participantes cadastrados nesta etapa entram.
                Quem não vai não é exportado, nem com campo sensível.
              </span>
              {competitionBlocked ? (
                <span role="alert" className="mt-1 block text-xs font-semibold text-red-700 dark:text-red-300">
                  {participantsState === 'erro'
                    ? 'Participantes não puderam ser lidos. Exportação bloqueada para não exportar quem não vai.'
                    : 'Participantes em leitura parcial. Exportação bloqueada até a lista estar completa.'}
                </span>
              ) : competitionExport.participantCount === 0 ? (
                <span role="status" className="mt-1 block text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Nenhum participante cadastrado nesta competição.
                  Nada será exportado neste escopo.
                </span>
              ) : (
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  {competitionExport.members.length} de{' '}
                  {competitionExport.participantCount} participantes
                  com perfil no diretório.
                  {competitionExport.missingProfiles > 0
                    ? ` ${competitionExport.missingProfiles} vínculo(s) sem perfil não entram.`
                    : ''}
                </span>
              )}
            </Field>
          )}
        </div>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Campos ({members.length} {members.length === 1 ? 'registro' : 'registros'} no escopo)
          </legend>
          <div className="grid max-h-56 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
            {EXPORT_FIELDS.map((field) => {
              const locked = Boolean(field.sensitive) && !canExportSensitive;
              return (
                <label key={field.key}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}>
                  <input type="checkbox" checked={fields.has(field.key)}
                    disabled={locked}
                    onChange={() => {
                      const next = new Set(fields);
                      if (next.has(field.key)) next.delete(field.key);
                      else next.add(field.key);
                      setFields(next);
                    }} />
                  {field.label}
                  {field.sensitive && (
                    <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                      sensível{locked ? ' · sem permissão' : ''}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Nenhum campo sensível por padrão. CSV, ou PDF pela impressão do navegador.
          </p>
        </fieldset>
        <Field label="Finalidade da exportação *">
          <input className={inputCls} value={purpose}
            placeholder="Ex.: inscrição em competição"
            onChange={(e) => setPurpose(e.target.value)} />
          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
            Finalidade registrada em auditoria, sem valores.
          </span>
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button type="button" className={btnGhost}
            disabled={exporting || members.length === 0 || competitionBlocked}
            onClick={printPdf}>
            <Printer size={15} /> Imprimir / PDF
          </button>
          <button type="button" className={btnPrimary}
            disabled={exporting || members.length === 0 || competitionBlocked}
            onClick={() => void auditAndRun((csv) =>
              downloadCsvText(`calangoverso-membros-${scope}.csv`, csv))}>
            <Download size={15} /> Exportar CSV
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Carteirinha digital preto/amarelo. Sem QR: não há biblioteca leve de QR no
// projeto e um QR desenhado à mão seria falso — vai o código de verificação
// (deriva só do id interno + temporada, sem dado sensível) e a declaração de
// documento interno não oficial. Baixar PNG (canvas) ou imprimir.
// ---------------------------------------------------------------------------

export function CarteirinhaModal({ member, onClose }: {
  member: Member;
  onClose: () => void;
}) {
  const { data, toast, gestaoNucleos, nucleoMembers } = useHub();
  const season = currentSeasonResolution(data.seasons).season;
  const primary = member.primary_subsystem_id ?? member.subsystem_ids[0];
  const subsystemName = data.subsystems.find((s) => s.id === primary)?.name
    ?? 'CalangoTec Baja';
  const code = verificationCode(member.id, season?.name ?? '');
  const nucleoPrincipal = nucleosOfMember(member, gestaoNucleos, nucleoMembers, data.subsystems)
    .find((row) => row.isPrimary);
  const role = [
    memberRoleSummary(member) || 'Membro',
    nucleoPrincipal ? nucleoPrincipal.nucleo.name : '',
  ].filter(Boolean).join(' · ');

  const downloadPng = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1012;
    canvas.height = 638;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // OR6: fontes da marca (Edo SZ no título, Barlow Condensed no
    // resto) lidas das variáveis do layout; Arial só como reserva.
    const rootStyle = getComputedStyle(document.documentElement);
    const titleFont = rootStyle.getPropertyValue('--font-title').trim()
      || 'sans-serif';
    const displayFont = rootStyle.getPropertyValue('--font-display').trim()
      || 'sans-serif';
    try { await document.fonts.ready; } catch { /* reserva do sistema */ }
    const fitFont = (text: string, weight: string, size: number,
      family: string, maxWidth: number): number => {
      let current = size;
      ctx.font = `${weight} ${current}px ${family}`;
      while (current > 18 && ctx.measureText(text).width > maxWidth) {
        current -= 2;
        ctx.font = `${weight} ${current}px ${family}`;
      }
      return current;
    };
    ctx.fillStyle = '#0A0A0A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFCC00';
    ctx.fillRect(0, 0, canvas.width, 26);
    ctx.fillRect(0, canvas.height - 26, canvas.width, 26);
    const loadImage = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    const logo = await loadImage('/logo-calangotec-baja.png');
    if (logo) ctx.drawImage(logo, 48, 56, 120, 110);
    const photo = member.photo_url ? await loadImage(member.photo_url) : null;
    ctx.save();
    ctx.beginPath();
    ctx.arc(150, 330, 92, 0, Math.PI * 2);
    ctx.clip();
    if (photo) {
      ctx.drawImage(photo, 58, 238, 184, 184);
    } else {
      ctx.fillStyle = '#FFCC00';
      ctx.fillRect(58, 238, 184, 184);
      ctx.fillStyle = '#0A0A0A';
      ctx.font = `700 84px ${displayFont}`;
      ctx.textAlign = 'center';
      ctx.fillText(initials(member), 150, 362);
    }
    ctx.restore();
    ctx.strokeStyle = '#FFCC00';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(150, 330, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFCC00';
    ctx.font = `40px ${titleFont}`;
    ctx.fillText('CalangoTec Baja', 200, 110);
    ctx.fillStyle = '#F5F5F5';
    // Nome inteiro, sem corte: encolhe e quebra em até duas linhas.
    const fullName = displayName(member);
    const nameSize = fitFont(fullName, '400', 56, titleFont, 660);
    ctx.font = `${nameSize}px ${titleFont}`;
    if (ctx.measureText(fullName).width <= 660) {
      ctx.fillText(fullName, 290, 320);
    } else {
      const words = fullName.split(' ');
      let line1 = '';
      let line2 = '';
      for (const word of words) {
        if (!line2 && ctx.measureText(`${line1} ${word}`.trim()).width <= 660) {
          line1 = `${line1} ${word}`.trim();
        } else {
          line2 = `${line2} ${word}`.trim();
        }
      }
      fitFont(line2, '400', nameSize, titleFont, 660);
      ctx.fillText(line1, 290, 292);
      ctx.fillText(line2, 290, 292 + nameSize + 6);
    }
    fitFont(role, '600', 32, displayFont, 660);
    ctx.fillStyle = '#FFCC00';
    ctx.fillText(role, 292, 368);
    ctx.fillStyle = '#D4D4D4';
    fitFont(subsystemName, '500', 30, displayFont, 660);
    ctx.fillText(subsystemName, 292, 414);
    ctx.font = `500 26px ${displayFont}`;
    ctx.fillText(`ID interno: ${internalId(member.id)}`, 292, 472);
    ctx.fillText(`Temporada: ${season ? season.year : 'sem temporada atual'}`, 292, 512);
    ctx.fillText(`Verificação: ${code}`, 292, 552);
    ctx.font = `italic 500 22px ${displayFont}`;
    ctx.fillStyle = '#A3A3A3';
    ctx.fillText('Documento interno da equipe, não oficial.', 48, 592);
    downloadUrl(
      canvas.toDataURL('image/png'),
      `carteirinha-${internalId(member.id).toLowerCase()}.png`,
    );
    toast('Carteirinha baixada (sem dado sensível).');
  };

  const printCard = () => {
    const win = window.open('', '_blank');
    if (!win) { toast('Permita pop-ups para imprimir a carteirinha.', 'erro'); return; }
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    // OR6: impressão com foto (quando há) e fontes da marca nomeadas,
    // nome inteiro sem corte.
    const photo = member.photo_url
      ? `<img src="${esc(member.photo_url).replace(/"/g, '&quot;')}" alt="Foto de ${esc(displayName(member))}" style="width:104px;height:104px;border-radius:50%;object-fit:cover;border:3px solid #ffcc00">`
      : '';
    win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <title>Carteirinha ${esc(displayName(member))}</title>
      <style>body{font-family:"Barlow Condensed","Arial Narrow",sans-serif}
      .card{width:540px;max-width:92vw;background:#0a0a0a;color:#f5f5f5;
      border-top:10px solid #ffcc00;border-bottom:10px solid #ffcc00;
      border-radius:16px;padding:24px;display:flex;gap:18px;align-items:center;
      -webkit-print-color-adjust:exact;print-color-adjust:exact}
      .y{color:#ffcc00}h1{margin:0;font-size:30px;line-height:1.1;overflow-wrap:break-word}
      p{margin:6px 0}</style></head><body><div class="card">
      ${photo}
      <div>
      <p class="y"><strong>CALANGOTEC BAJA</strong></p>
      <h1>${esc(displayName(member))}</h1>
      <p class="y">${esc(role)} · ${esc(subsystemName)}</p>
      <p>ID interno: ${internalId(member.id)}<br>
      Temporada: ${season ? season.year : 'sem temporada atual'}<br>
      Verificação: ${code}</p>
      <p><em>Documento interno da equipe, não oficial.</em></p>
      </div></div></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <Modal open onClose={onClose} title="Carteirinha digital">
      <div className="dark overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50 shadow-xl">
        <div className="hazard-stripe h-2.5" aria-hidden />
        <div className="flex items-center gap-4 p-5">
          <Image src="/logo-calangotec-baja.png" alt="Logo CalangoTec Baja"
            width={64} height={59} className="h-14 w-auto" />
          <div>
            <p className="font-title text-[clamp(1.6rem,7.5vw,2.25rem)] leading-[1.02]">
              Calango<span className="text-calango">Tec</span> Baja
            </p>
            <p className="text-xs text-neutral-400">Toda equipe tem uma história. A nossa tem um verso.</p>
          </div>
        </div>
        <div className="flex items-center gap-4 px-5 pb-5">
          <MemberAvatar member={member} size={104} variant="hero" />
          <div className="min-w-0">
            <p className="font-title text-[clamp(1.9rem,8.5vw,2.75rem)] leading-[1.02]">
              {displayName(member)}
            </p>
            <p className="mt-1 font-bold text-calango">{role}</p>
            <p className="text-sm text-neutral-300">{subsystemName}</p>
            <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
              ID interno {internalId(member.id)} ·{' '}
              {season ? season.year : 'Sem temporada atual'} ·{' '}
              Verificação <span className="font-mono font-bold text-neutral-100">{code}</span>
            </p>
          </div>
        </div>
        <div className="hazard-stripe h-2.5" aria-hidden />
      </div>
      <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
        Documento interno da equipe, <strong>não oficial</strong>. Sem QR por
        enquanto (não há biblioteca leve de QR no projeto; código de
        verificação no lugar) e sem nenhum dado sensível.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={printCard}>
          <Printer size={15} /> Imprimir
        </button>
        <button type="button" className={btnPrimary} onClick={() => void downloadPng()}>
          <CreditCard size={15} /> Baixar PNG
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Modo emergência: só nome/foto/sangue autodeclarado/alergias/contato de
// emergência/última atualização. Finalidade obrigatória + log de acesso
// antes de revelar. Sem diagnóstico, sem documento, sem telefone pessoal.
// ---------------------------------------------------------------------------

export function EmergencyModal({ member: initial, onClose }: {
  member: Member | null;
  onClose: () => void;
}) {
  const { data, currentUser, loadMemberSensitive } = useHub();
  const [memberId, setMemberId] = useState(initial?.id ?? '');
  const [query, setQuery] = useState('');
  const [purpose, setPurpose] = useState('');
  const [revealed, setRevealed] = useState(false);
  // Saúde e emergência do alvo, só neste modal: fechar limpa.
  const [sensitiveData, setSensitiveData] =
    useState<MemberSensitiveData | null>(null);
  const member = data.members.find((m) => m.id === memberId) ?? null;
  const authorized = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');

  const reveal = async () => {
    if (!member) return;
    // Leitura por alvo e categoria pela RPC auditada, com ação de
    // modo emergência e finalidade: o log grava antes de revelar e
    // se a leitura falhar, nenhum cartão vazio aparece.
    const loaded = await loadMemberSensitive(
      member.id, ['saude', 'emergencia'], {
        purpose: purpose.trim(), action: 'modo_emergencia',
      });
    if (loaded) {
      setSensitiveData(loaded);
      setRevealed(true);
    }
  };

  const card = member && revealed && sensitiveData
    ? emergencyCardData(
      member,
      sensitiveData.health ?? undefined,
      sensitiveData.emergency ?? [])
    : null;

  return (
    <Modal open onClose={onClose} title="Modo emergência">
      {!authorized ? (
        <RestrictedNotice what="usar o modo emergência (saúde + emergência)" />
      ) : (
        <div className="space-y-4 text-sm">
          <p className="rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 dark:bg-red-950">
            <Siren size={15} className="mr-1.5 inline text-red-600 dark:text-red-400" />
            Acesso restrito e auditado: informe a finalidade (ex.: atendimento
            em competição) para revelar só o necessário ao socorro.
          </p>
          {!initial && !member && (
            <div>
              <Field label="Quem precisa de atendimento?">
                <input className={inputCls} value={query} autoFocus
                  placeholder="Buscar nome, cargo ou subsistema…"
                  aria-label="Buscar pessoa para o modo emergência"
                  onChange={(e) => setQuery(e.target.value)} />
              </Field>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                {emergencyQuickList(visibleMembers(data.members, currentUser?.id), query, data.subsystems)
                  .slice(0, 20).map((m) => (
                    <li key={m.id}>
                      <button type="button"
                        className="flex w-full items-center gap-3 rounded-xl border border-neutral-200 px-3 py-2 text-left hover:border-red-500/60 hover:bg-red-50 dark:border-carbon-700 dark:hover:bg-red-950"
                        onClick={() => { setMemberId(m.id); setRevealed(false); setSensitiveData(null); }}>
                        <MemberAvatar member={m} size={36} />
                        <span className="min-w-0">
                          <span className="block truncate font-bold">{displayName(m)}</span>
                          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                            {primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo'}
                            {' · '}
                            {data.subsystems.find((s) => s.id
                              === (m.primary_subsystem_id ?? m.subsystem_ids[0]))?.name
                              ?? 'Sem subsistema'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
              {emergencyQuickList(visibleMembers(data.members, currentUser?.id), query, data.subsystems).length === 0 && (
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  Nenhuma pessoa ativa encontrada para “{query}”.
                </p>
              )}
            </div>
          )}
          {member && !revealed && (
            <>
              <div className="flex items-center gap-3">
                <MemberAvatar member={member} size={48} />
                <p className="font-display text-2xl font-bold uppercase">
                  {displayName(member)}
                </p>
              </div>
              <Field label="Finalidade do acesso *">
                <input className={inputCls} value={purpose}
                  placeholder="Ex.: mal-estar durante teste de freios"
                  onChange={(e) => setPurpose(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-1.5" aria-label="Finalidades rápidas">
                {EMERGENCY_PURPOSE_SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button"
                    aria-pressed={purpose === suggestion}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold ${purpose === suggestion
                      ? 'border-red-500 bg-red-600 text-white'
                      : 'border-neutral-300 dark:border-carbon-700'}`}
                    onClick={() => setPurpose(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
              {!initial && (
                <button type="button" className="text-sm font-bold text-yellow-800 hover:underline dark:text-calango"
                  onClick={() => { setMemberId(''); setPurpose(''); setRevealed(false); setSensitiveData(null); }}>
                  ← Escolher outra pessoa
                </button>
              )}
              <button type="button" className="w-full rounded-lg bg-red-600 px-4 py-2.5 font-bold text-white disabled:opacity-50"
                disabled={!purpose.trim()} onClick={() => void reveal()}>
                Registrar finalidade e revelar
              </button>
            </>
          )}
          {card && member && (
            <div className="space-y-3 rounded-2xl border-2 border-red-500/60 p-4">
              <div className="flex items-center gap-3">
                <MemberAvatar member={member} size={64} />
                <div>
                  <p className="font-display text-3xl font-bold uppercase leading-none">
                    {card.name}
                  </p>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Última atualização: {fmtDate(card.last_updated_at)}
                  </p>
                </div>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl bg-neutral-100 p-3 dark:bg-carbon-800">
                  <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Tipo sanguíneo
                  </dt>
                  <dd className="font-display text-4xl font-bold">{card.blood_type}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">{card.blood_note}</dd>
                </div>
                <div className="rounded-xl bg-neutral-100 p-3 dark:bg-carbon-800">
                  <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Alergias
                  </dt>
                  <dd className="font-semibold">{card.allergies}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">
                    “Não sabe” não significa ausência de alergia.
                  </dd>
                </div>
              </dl>
              {card.emergency_contact ? (
                <div className="rounded-xl bg-red-50 p-3 dark:bg-red-950">
                  <p className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Contato de emergência
                  </p>
                  <p className="font-bold">
                    {card.emergency_contact.name} ({card.emergency_contact.relationship})
                  </p>
                  <a href={`tel:${card.emergency_contact.phone}`}
                    className="font-display text-3xl font-bold text-red-700 underline dark:text-red-300">
                    {formatPhoneBR(card.emergency_contact.phone)}
                  </a>
                </div>
              ) : (
                <p className="rounded-xl bg-neutral-100 p-3 font-semibold dark:bg-carbon-800">
                  Nenhum contato de emergência cadastrado.
                </p>
              )}
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Acesso registrado no log de auditoria com a finalidade
                informada (sem gravar os valores exibidos).
              </p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
