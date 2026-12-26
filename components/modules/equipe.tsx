'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { competitionTiming, groupCompetitions, nextCompetition } from '@/lib/competitions';
import { civilDateOf, daysUntil, fmtDate } from '@/lib/format';
import { canHierarquia as can, isPilot } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';

import { tabHeader } from '@/lib/nav';
import {
  HierarchyNoticeBanner, PilotFunctionControl,
} from './hierarquia-panels';
import { btnGhost, btnPrimary, Field, inputCls, Modal, PageHeader, RestrictedNotice } from '../ui';
import {
  CompactEmpty, CrudNewButton, dateCell, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SimpleCrud, SubsystemChip, useNames, ViewInMapLink, type Rec,
} from './shared';
import { ScopeNotice } from './escopo';
import {
  competitionAwards, competitionEntries, competitionResults,
  CompetitionEntrySummary, CompetitionPanelModal,
  EntriesMigrationNotice, GuidedHistoryModal,
} from './participacoes';
import { LegacyOverview } from './legado';
import {
  filterCompetitions, legacyCompletenessQueue,
} from '@/lib/historia';
import { competitionScope, competitionYear } from '@/lib/legado';
import {
  NextCompetitionHighlight, SponsorshipExport,
} from './historia';

// Membros ("Nossa equipe") vive em membros.tsx + membro-perfil.tsx e
// é importado direto de lá por quem usa: reexportar aqui fazia rotas
// leves (Competições) baixarem o módulo de Membros inteiro (OR1).

function OwnPilotRecord() {
  const { data, currentUser, addRecord, updateRecord, toast } = useHub();
  const own = data.driver_records.find((d) => d.member_id === currentUser?.id);
  const [form, setForm] = useState({
    license_category: '', license_expires_at: '', medical_clearance_at: '',
    training_hours: '0', notes: '',
  });
  const [loadedId, setLoadedId] = useState<string | null>(null);
  useEffect(() => {
    if (!own || loadedId === own.id) return;
    setLoadedId(own.id);
    setForm({
      license_category: own.license_category ?? '',
      license_expires_at: civilDateOf(own.license_expires_at) ?? '',
      medical_clearance_at: civilDateOf(own.medical_clearance_at) ?? '',
      training_hours: String(own.training_hours ?? 0),
      notes: own.notes ?? '',
    });
  }, [own, loadedId]);
  if (!currentUser) return null;
  const save = async () => {
    const payload = {
      name: currentUser.display_name?.trim() || currentUser.full_name,
      member_id: currentUser.id,
      license_category: form.license_category || undefined,
      license_expires_at: form.license_expires_at || undefined,
      medical_clearance_at: form.medical_clearance_at || undefined,
      training_hours: Number(form.training_hours) || 0,
      notes: form.notes || undefined,
    };
    const ok = own
      ? await updateRecord('driver_records', own.id, payload)
      : await addRecord('driver_records', payload);
    if (ok) toast('Sua ficha de piloto foi salva.');
  };
  return (
    <SectionBlock
      title="Minha ficha de piloto"
      subtitle="Você vê e edita só a sua ficha. A lista completa é da Capitania, da Vice-capitania e do Orientador em consulta."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Categoria da CNH">
          <input className={inputCls} value={form.license_category}
            onChange={(e) => setForm({ ...form, license_category: e.target.value })} />
        </Field>
        <Field label="Validade da CNH">
          <input type="date" className={inputCls} value={form.license_expires_at}
            onChange={(e) => setForm({ ...form, license_expires_at: e.target.value })} />
        </Field>
        <Field label="Aptidão médica em">
          <input type="date" className={inputCls} value={form.medical_clearance_at}
            onChange={(e) => setForm({ ...form, medical_clearance_at: e.target.value })} />
        </Field>
        <Field label="Horas de treino">
          <input type="number" step="0.5" min="0" className={inputCls}
            value={form.training_hours}
            onChange={(e) => setForm({ ...form, training_hours: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Observações">
            <textarea rows={3} className={inputCls} value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </div>
      </div>
      <button type="button" className={`${btnPrimary} mt-3`} onClick={save}>
        {own ? 'Salvar minha ficha' : 'Criar minha ficha de piloto'}
      </button>
    </SectionBlock>
  );
}

export function PilotosModule() {
  const { data, currentUser } = useHub();
  const [functionMemberId, setFunctionMemberId] = useState('');
  const canViewList = can(currentUser, 'drivers.view');
  const ownPilot = isPilot(currentUser);
  if (!canViewList && !ownPilot) {
    return (
      <div>
        <PageHeader title={tabHeader('equipe', 'pilotos').title} />
        <RestrictedNotice what="ver os registros de pilotos" />
        <p className="mt-3 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          A lista completa é da Capitania, da Vice-capitania e do
          Orientador em consulta. Quem tem a função Piloto vê e edita a
          própria ficha aqui.
        </p>
      </div>
    );
  }
  const functionMember = data.members.find((m) => m.id === functionMemberId);
  return (
    <div>
      {/* Linha dinâmica de estado por acesso (exceção declarada). */}
      <PageHeader
        {...tabHeader('equipe', 'pilotos')}
        description={canViewList
          ? 'Função Piloto somada ao cargo. Lista completa restrita ao comando e ao Orientador.'
          : 'Sua ficha de piloto, somada ao seu cargo.'}
        actions={canViewList && can(currentUser, 'drivers.manage') && (
          <CrudNewButton collection="driver_records" newLabel="Novo registro de piloto" />
        )}
      />
      <HierarchyNoticeBanner />
      {ownPilot && <OwnPilotRecord />}
      {canViewList && (
        <>
          <IndicatorStrip label="Pilotos em números" items={[
            { label: 'Pilotos registrados', value: data.driver_records.length },
            {
              label: 'CNH vencida ou vencendo',
              value: data.driver_records.filter((d) => {
                const days = daysUntil(d.license_expires_at);
                return days !== null && days < 90;
              }).length,
              hint: 'Vencida ou a menos de 90 dias do vencimento',
              tone: data.driver_records.some((d) => {
                const days = daysUntil(d.license_expires_at);
                return days !== null && days < 90;
              }) ? 'red' : 'green',
            },
            {
              label: 'Aptidão médica registrada',
              value: data.driver_records.filter((d) => d.medical_clearance_at).length,
              hint: `De ${data.driver_records.length} ${data.driver_records.length === 1 ? 'piloto' : 'pilotos'}`,
            },
            {
              label: 'Horas de treino (soma)',
              value: `${data.driver_records.reduce((sum, d) => sum + (d.training_hours ?? 0), 0)}h`,
            },
          ]} />
          {can(currentUser, 'drivers.manage') && (
            <SectionBlock
              title="Função Piloto"
              subtitle="Conceder e remover a função é da Capitania e da Vice-capitania. O cargo da pessoa não muda."
              className="mb-4"
            >
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-56 flex-1">
                  <Field label="Pessoa ativa">
                    <select
                      className={inputCls}
                      value={functionMemberId}
                      onChange={(e) => setFunctionMemberId(e.target.value)}
                    >
                      <option value="">Escolha a pessoa</option>
                      {data.members
                        .filter((m) => m.status === 'ativo')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name?.trim() || m.full_name}
                            {isPilot(m) ? ' · já é piloto' : ''}
                          </option>
                        ))}
                    </select>
                  </Field>
                </div>
                {functionMember && <PilotFunctionControl member={functionMember} />}
              </div>
            </SectionBlock>
          )}
          <SectionBlock title="Registros de pilotos">
            <SimpleCrud
              collection="driver_records"
              rows={data.driver_records as unknown as Rec[]}
              searchKeys={['name']}
              canManage={can(currentUser, 'drivers.manage')}
              newLabel="Novo registro de piloto" newInHeader
              emptyTitle="Nenhum piloto registrado"
              columns={[
                { key: 'name', label: 'Piloto', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
                { key: 'license_category', label: 'CNH' },
                {
                  key: 'license_expires_at', label: 'Validade CNH',
                  render: (r) => {
                    const days = daysUntil(r.license_expires_at as string);
                    return (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {dateCell(r.license_expires_at)}
                        {days !== null && days < 90 && <Pill tone={days < 0 ? 'red' : 'yellow'}>{days < 0 ? 'vencida' : `${days}d`}</Pill>}
                      </span>
                    );
                  },
                },
                { key: 'medical_clearance_at', label: 'Aptidão médica', render: (r) => dateCell(r.medical_clearance_at) },
                { key: 'training_hours', label: 'Horas de treino' },
              ]}
              fields={[
                { key: 'name', label: 'Nome do piloto', required: true },
                {
                  key: 'member_id', label: 'Pessoa com a função Piloto', type: 'select',
                  options: data.members
                    .filter((m) => m.status === 'ativo' && isPilot(m))
                    .map((m) => ({ value: m.id, label: m.display_name?.trim() || m.full_name })),
                },
                { key: 'license_category', label: 'Categoria da CNH' },
                { key: 'license_expires_at', label: 'Validade da CNH', type: 'date' },
                { key: 'medical_clearance_at', label: 'Aptidão médica em', type: 'date' },
                { key: 'training_hours', label: 'Horas de treino', type: 'number', step: '0.5' },
                { key: 'notes', label: 'Observações', type: 'textarea' },
              ]}
              defaults={{ training_hours: 0 }}
            />
          </SectionBlock>
        </>
      )}
    </div>
  );
}


const CANDIDATE_STAGES = [
  { value: 'inscrito', label: 'Inscrito' },
  { value: 'triagem', label: 'Triagem' },
  { value: 'entrevista', label: 'Entrevista' },
  { value: 'dinamica', label: 'Dinâmica' },
  { value: 'aprovado', label: 'Aprovado' },
  { value: 'reprovado', label: 'Reprovado' },
] as const;

export function SeletivosModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'recruitment.manage');
  if (!can(currentUser, 'recruitment.view')) {
    return (
      <div>
        <PageHeader title={tabHeader('equipe', 'processos-seletivos').title} />
        <RestrictedNotice what="ver os processos seletivos" />
      </div>
    );
  }
  return (
    <div>
      <PageHeader {...tabHeader('equipe', 'processos-seletivos')}
        actions={canManage && (
          <>
            <CrudNewButton collection="recruitment_processes" newLabel="Novo processo" />
            <CrudNewButton collection="candidates" newLabel="Novo candidato" />
          </>
        )} />
      <IndicatorStrip label="Seletivos em números" items={[
        {
          label: 'Processos abertos',
          value: data.recruitment_processes.filter((pr) => pr.status === 'Aberto').length,
          hint: `${data.recruitment_processes.length} ${data.recruitment_processes.length === 1 ? 'processo' : 'processos'} no total`,
          tone: data.recruitment_processes.some((pr) => pr.status === 'Aberto') ? 'green' : 'neutral',
        },
        { label: 'Candidatos', value: data.candidates.length },
        {
          label: 'Em avaliação',
          value: data.candidates.filter((c) => ['triagem', 'entrevista', 'dinamica'].includes(c.stage)).length,
          hint: 'Triagem, entrevista ou dinâmica',
          tone: 'yellow',
        },
        {
          label: 'Aprovados',
          value: data.candidates.filter((c) => c.stage === 'aprovado').length,
          tone: 'green',
        },
      ]} />
      <SectionBlock title="Processos" className="mb-4">
      <SimpleCrud
        collection="recruitment_processes"
        rows={data.recruitment_processes as unknown as Rec[]}
        searchKeys={['name', 'status']}
        canManage={canManage}
        newLabel="Novo processo" newInHeader
        emptyTitle="Nenhum processo seletivo"
        columns={[
          { key: 'name', label: 'Processo', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'status', label: 'Status', render: (r) => <Pill tone="yellow">{String(r.status)}</Pill> },
          { key: 'opens_at', label: 'Abre', render: (r) => dateCell(r.opens_at) },
          { key: 'closes_at', label: 'Fecha', render: (r) => dateCell(r.closes_at) },
          { key: 'id', label: 'Candidatos', render: (r) => String(data.candidates.filter((c) => c.process_id === r.id).length) },
        ]}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'status', label: 'Status', type: 'select', required: true, options: ['Planejado', 'Aberto', 'Em avaliação', 'Encerrado'].map((v) => ({ value: v, label: v })) },
          { key: 'opens_at', label: 'Abertura', type: 'date' },
          { key: 'closes_at', label: 'Encerramento', type: 'date' },
          { key: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        defaults={{ status: 'Planejado' }}
      />
      </SectionBlock>
      <SectionBlock title="Candidatos">
      <IndicatorStrip label="Candidatos por etapa" items={CANDIDATE_STAGES.map((stage) => ({
        label: stage.label,
        value: data.candidates.filter((c) => c.stage === stage.value).length,
        tone: stage.value === 'aprovado' ? 'green' as const
          : stage.value === 'reprovado' ? 'red' as const : 'neutral' as const,
      }))} />
      <SimpleCrud
        collection="candidates"
        rows={data.candidates as unknown as Rec[]}
        searchKeys={['name', 'course', 'subsystem_interest']}
        canManage={canManage}
        newLabel="Novo candidato" newInHeader
        emptyTitle="Nenhum candidato"
        columns={[
          { key: 'name', label: 'Candidato', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'course', label: 'Curso' },
          { key: 'subsystem_interest', label: 'Interesse' },
          { key: 'stage', label: 'Etapa', render: (r) => <Pill tone={r.stage === 'aprovado' ? 'green' : r.stage === 'reprovado' ? 'red' : 'yellow'}>{CANDIDATE_STAGES.find((s) => s.value === r.stage)?.label ?? String(r.stage)}</Pill> },
        ]}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'process_id', label: 'Processo', type: 'select', options: data.recruitment_processes.map((p) => ({ value: p.id, label: p.name })) },
          { key: 'email', label: 'E-mail' },
          { key: 'course', label: 'Curso' },
          { key: 'subsystem_interest', label: 'Subsistema de interesse', type: 'select', options: data.subsystems.map((s) => ({ value: s.name, label: s.name })) },
          { key: 'stage', label: 'Etapa', type: 'select', required: true, options: CANDIDATE_STAGES.map((s) => ({ ...s })) },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ stage: 'inscrito' }}
        extraActions={canManage ? (row) => {
          const idx = CANDIDATE_STAGES.findIndex((s) => s.value === row.stage);
          const next = CANDIDATE_STAGES[idx + 1];
          if (!next || row.stage === 'aprovado' || row.stage === 'reprovado') return null;
          return (
            <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-calango px-2.5 py-1.5 text-xs font-bold text-black"
              onClick={async () => {
                if (await updateRecord('candidates', row.id, { stage: next.value })) toast(`Candidato movido para ${next.label}.`);
              }}>
              Avançar →
            </button>
          );
        } : undefined}
      />
      </SectionBlock>
    </div>
  );
}

export function CompeticoesModule() {
  const { data, currentUser } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const panelParam = searchParams.get('etapa');
  const [panelCompetitionId, setPanelCompetitionId] =
    useState<string | null>(panelParam);
  const [guidedOpen, setGuidedOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('');
  const [prototypeFilter, setPrototypeFilter] = useState('');

  useEffect(() => {
    setPanelCompetitionId(panelParam);
  }, [panelParam]);

  const openPanel = (id: string | null) => {
    setPanelCompetitionId(id);
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('etapa', id);
    else params.delete('etapa');
    const queryString = params.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname,
      { scroll: false });
  };

  const entries = data.competition_entries ?? [];
  const filteredCompetitions = filterCompetitions(
    data.competitions, entries, data.prototypes, {
      query, year: yearFilter, scope: scopeFilter,
      prototypeId: prototypeFilter,
    });
  const grouped = groupCompetitions(filteredCompetitions);
  const next = nextCompetition(data.competitions);
  // CE5: levantamento quase completo recolhe o cadastro de
  // histórico antigo em menu de ações; com fila cheia ele fica
  // visível, porque ainda é o trabalho principal da aba.
  const legacyQueueLength = legacyCompletenessQueue({
    prototypes: data.prototypes,
    competitions: data.competitions,
    entries: competitionEntries(data),
    results: competitionResults(data),
    awards: competitionAwards(data),
    photos: data.prototype_photos ?? [],
    participants: data.competition_participants ?? [],
    checklists: data.competition_checklists ?? [],
  }).length;
  const historyCollapsed = legacyQueueLength <= 5;
  const panelCompetition = data.competitions
    .find((c) => c.id === panelCompetitionId) ?? null;
  const asRows = (list: typeof grouped.upcoming) => list as unknown as Rec[];
  const years = [...new Set(data.competitions
    .map(competitionYear)
    .filter((year): year is number => year !== null))]
    .sort((a, b) => b - a);
  const hasFilters = Boolean(
    query || yearFilter || scopeFilter || prototypeFilter);
  const clearFilters = () => {
    setQuery(''); setYearFilter(''); setScopeFilter('');
    setPrototypeFilter('');
  };
  const selectCls = 'min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850';

  return (
    <div>
      <PageHeader {...tabHeader('competicoes', 'competicoes')}
        actions={(
          <>
            {canManage && (
              <CrudNewButton collection="competitions" newLabel="Nova competição" />
            )}
            <SponsorshipExport />
            {canManage && (historyCollapsed ? (
              <details className="relative">
                <summary className={`${btnGhost} cursor-pointer list-none`}>
                  Mais ações
                </summary>
                <div className="absolute right-0 z-20 mt-2 rounded-lg border border-neutral-200 bg-white p-2 shadow-lg dark:border-carbon-700 dark:bg-carbon-850">
                  <button
                    type="button" className={btnGhost}
                    onClick={() => setGuidedOpen(true)}
                  >
                    Cadastrar histórico antigo
                  </button>
                </div>
              </details>
            ) : (
              <button
                type="button" className={btnGhost}
                onClick={() => setGuidedOpen(true)}
              >
                Cadastrar histórico antigo
              </button>
            ))}
          </>
        )} />
      <EntriesMigrationNotice />
      <NextCompetitionHighlight onOpen={openPanel} />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar etapa, local, carro, ano ou tipo"
        searchLabel="Buscar competição"
        count={`${filteredCompetitions.length} de ${data.competitions.length}`}
        action={hasFilters ? (
          <button type="button" className={btnGhost} onClick={clearFilters}>
            Limpar filtros
          </button>
        ) : undefined}
      >
        <select aria-label="Filtrar ano da competição" className={selectCls}
          value={yearFilter}
          onChange={(event) => setYearFilter(event.target.value)}>
          <option value="">Todos os anos</option>
          {years.map((year) => (
            <option key={year} value={year}>{year}</option>
          ))}
        </select>
        <select aria-label="Filtrar tipo da competição" className={selectCls}
          value={scopeFilter}
          onChange={(event) => setScopeFilter(event.target.value)}>
          <option value="">Nacional e Regional</option>
          <option value="Nacional">Nacional</option>
          <option value="Regional">Regional</option>
        </select>
        <select aria-label="Filtrar carro da competição" className={selectCls}
          value={prototypeFilter}
          onChange={(event) => setPrototypeFilter(event.target.value)}>
          <option value="">Todos os carros</option>
          {data.prototypes.map((prototype) => (
            <option key={prototype.id} value={prototype.id}>
              {prototype.name}
            </option>
          ))}
        </select>
      </FilterBar>
      <SimpleCrud
        collection="competitions"
        rows={asRows(filteredCompetitions)}
        hideSearch
        groups={[
          {
            key: 'proximas',
            title: `Próximas competições (${grouped.upcoming.length})`,
            rows: asRows(grouped.upcoming),
            variant: 'destaque',
            emptyTitle: hasFilters
              ? 'Nenhuma competição futura neste recorte'
              : 'Nenhuma competição futura cadastrada',
          },
          {
            key: 'passadas',
            title: `Competições passadas (${grouped.past.length})`,
            rows: asRows(grouped.past),
            variant: 'discreto',
            emptyTitle: hasFilters
              ? 'Nenhuma competição passada neste recorte'
              : 'Nenhuma competição passada cadastrada',
            emptyHint: canManage && !hasFilters
              ? 'Use Cadastrar histórico antigo para levantar etapas passadas com carro e colocação.'
              : undefined,
          },
          ...(grouped.undated.length > 0 ? [{
            key: 'sem-data',
            title: `Sem data definida (${grouped.undated.length})`,
            rows: asRows(grouped.undated),
            variant: 'padrao' as const,
            emptyTitle: 'Nenhuma competição sem data',
          }] : []),
        ]}
        searchKeys={['name', 'location', 'status']}
        canManage={canManage}
        newLabel="Nova competição" newInHeader
        emptyTitle={hasFilters ? 'Nenhuma competição neste recorte' : 'Nenhuma competição cadastrada'}
        columns={[
          {
            key: 'name', label: 'Competição',
            render: (r) => {
              const competition = data.competitions.find((c) => c.id === r.id);
              const scope = competition ? competitionScope(competition) : null;
              const year = competition ? competitionYear(competition) : null;
              const intention = competition
                && competitionTiming(competition) === 'futura'
                && ['Inscrita', 'Em preparação'].includes(competition.status)
                ? competition.status : null;
              return (
                <span className="block min-w-0">
                  <span className="font-semibold">{String(r.name)}</span>
                  {intention && (
                    <span className="ml-1.5 align-middle">
                      <Pill tone="yellow">{intention}</Pill>
                    </span>
                  )}
                  {(scope || year) && (
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      {[scope, year].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              );
            },
          },
          {
            key: 'starts_at', label: 'Quando',
            render: (r) => {
              const timing = competitionTiming(r as { starts_at?: string; ends_at?: string });
              const start = typeof r.starts_at === 'string' ? r.starts_at : undefined;
              const end = typeof r.ends_at === 'string' ? r.ends_at : undefined;
              const period = start && end && fmtDate(start) !== fmtDate(end)
                ? `${fmtDate(start)} a ${fmtDate(end)}`
                : fmtDate(start ?? end);
              const countdown = timing === 'futura' && r.id !== next?.id
                ? daysUntil(start ?? end) : null;
              return (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span>{period}</span>
                  {timing === 'andamento' && <Pill tone="yellow">Em andamento</Pill>}
                  {countdown !== null && (
                    <span className="font-display text-lg font-bold leading-none text-yellow-800 dark:text-calango">
                      {countdown === 0 ? 'é hoje' : `em ${countdown}d`}
                    </span>
                  )}
                </span>
              );
            },
          },
          { key: 'location', label: 'Local' },
          {
            key: 'carro', label: 'Carro e resultado',
            render: (r) => <CompetitionEntrySummary competitionId={r.id} />,
          },
        ]}
        extraActions={(r) => (
          <button
            type="button"
            className="density-target inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
            onClick={() => openPanel(r.id)}
          >
            Participação e resultado
          </button>
        )}
        detailActions={(r) => {
          const competition = data.competitions.find((c) => c.id === r.id);
          return competition
            && competitionTiming(competition) === 'futura'
            ? <ViewInMapLink type="competicao" id={r.id} />
            : null;
        }}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'location', label: 'Local' },
          { key: 'starts_at', label: 'Início', type: 'date' },
          { key: 'ends_at', label: 'Fim', type: 'date' },
          { key: 'status', label: 'Status', type: 'select', required: true, options: ['Planejada', 'Inscrita', 'Em preparação', 'Competindo', 'Encerrada'].map((v) => ({ value: v, label: v })) },
          { key: 'source_url', label: 'Fonte oficial do resultado' },
          { key: 'source_label', label: 'Nome da fonte' },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ status: 'Planejada' }}
      />
      <LegacyOverview />
      <CompetitionPanelModal
        competition={panelCompetition}
        open={panelCompetition !== null}
        onClose={() => openPanel(null)}
      />
      <GuidedHistoryModal
        open={guidedOpen}
        onClose={() => setGuidedOpen(false)}
      />
    </div>
  );
}

export function ConhecimentoModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [reading, setReading] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState({ title: '', category: 'Procedimentos', body: '', subsystem_id: '', external_url: '', is_published: true });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canManage = can(currentUser, 'knowledge.manage');
  const articles = data.knowledge_articles.filter((a) => {
    if (category && a.category !== category) return false;
    const q = query.trim().toLowerCase();
    return !q || [a.title, a.category, a.body].join(' ').toLowerCase().includes(q);
  });
  const latestUpdate = data.knowledge_articles
    .map((a) => a.updated_at).filter(Boolean).sort().at(-1);
  const current = data.knowledge_articles.find((a) => a.id === reading);

  const submit = async () => {
    if (!form.title.trim() || !form.body.trim()) { toast('Preencha título e conteúdo.', 'erro'); return; }
    const payload = {
      title: form.title, category: form.category, body: form.body,
      subsystem_id: form.subsystem_id || undefined,
      is_published: form.is_published,
      external_url: form.external_url.trim() || undefined,
    };
    const ok = editing === 'new'
      ? await addRecord('knowledge_articles', { ...payload, author_id: currentUser?.id, updated_at: new Date().toISOString() })
      : editing
        ? await updateRecord('knowledge_articles', editing, { ...payload, updated_at: new Date().toISOString() })
        : false;
    if (ok) { toast('Artigo salvo.'); setEditing(null); }
  };

  return (
    <div>
      <PageHeader {...tabHeader('engenharia', 'conhecimento')}
        actions={canManage && (
          <button type="button" className={btnPrimary}
            onClick={() => { setForm({ title: '', category: 'Procedimentos', body: '', subsystem_id: '', external_url: '', is_published: true }); setEditing('new'); }}>
            Novo artigo
          </button>
        )} />
      <IndicatorStrip label="Base em números" items={[
        {
          label: 'Artigos', value: data.knowledge_articles.length,
          onClick: () => { setQuery(''); setCategory(''); },
        },
        {
          label: 'Categorias em uso',
          value: new Set(data.knowledge_articles.map((a) => a.category)).size,
        },
        {
          label: 'Subsistemas com artigos',
          value: new Set(data.knowledge_articles.map((a) => a.subsystem_id).filter(Boolean)).size,
          hint: 'Sem subsistema: geral',
        },
        {
          label: 'Última atualização',
          value: latestUpdate ? fmtDate(latestUpdate) : 'Sem registro',
        },
      ]} />
      <SectionBlock title="Artigos">
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar na base…" searchLabel="Buscar artigos"
        count={`${articles.length} ${articles.length === 1 ? 'artigo' : 'artigos'}`}
      >
        <select aria-label="Filtrar categoria do artigo" value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Todas as categorias</option>
          {[...new Set(['Procedimentos', 'Segurança', 'Engenharia', 'Gestão', 'Competição', 'Onboarding', 'Ficha técnica', 'Biblioteca', ...data.knowledge_articles.map((a) => a.category)])].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </FilterBar>
      {articles.length === 0 ? (
        <CompactEmpty title="Nenhum artigo encontrado"
          action={(
            <>
              <button type="button" className={btnGhost}
                onClick={() => { setQuery(''); setCategory(''); }}>
                Limpar filtros
              </button>
              {canManage && (
                <button type="button" className={btnPrimary}
                  onClick={() => { setForm({ title: '', category: 'Procedimentos', body: '', subsystem_id: '', external_url: '', is_published: true }); setEditing('new'); }}>
                  Novo artigo
                </button>
              )}
            </>
          )} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((a) => (
            <article key={a.id} className="flex min-w-0 flex-col rounded-lg border border-neutral-200 p-4 dark:border-carbon-700">
              <div className="flex flex-wrap gap-1.5">
                <Pill tone="yellow">{a.category}</Pill>
                {!a.is_published && <Pill>rascunho</Pill>}
                {a.subsystem_id && <SubsystemChip subsystemId={a.subsystem_id} />}
              </div>
              <h3 className="mt-2 font-title text-lg leading-tight ">{a.title}</h3>
              <p className="mt-1 line-clamp-3 flex-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{a.body}</p>
              <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                {names.member(a.author_id)} · atualizado em {fmtDate(a.updated_at)}
              </p>
              <button type="button" className={`${btnPrimary} mt-3 justify-center`} onClick={() => setReading(a.id)}>
                Ler artigo
              </button>
            </article>
          ))}
        </div>
      )}
      </SectionBlock>
      <Modal open={current !== undefined} onClose={() => { setReading(null); setConfirmDelete(false); }} title={current?.title ?? ''} wide>
        {current && (
          <div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              <Pill tone="yellow">{current.category}</Pill>
              {current.subsystem_id && <SubsystemChip subsystemId={current.subsystem_id} />}
            </div>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-200">{current.body}</p>
            {current.external_url && (
              <p className="mt-3 text-sm">
                <a href={current.external_url} target="_blank" rel="noreferrer"
                  className="font-bold text-yellow-800 hover:underline dark:text-calango">
                  Abrir referência externa
                </a>
              </p>
            )}
            <p className="mt-4 text-xs text-neutral-600 dark:text-neutral-400">
              {names.member(current.author_id)} · atualizado em {fmtDate(current.updated_at)}
            </p>
            {canManage && (
              <ScopeNotice
                className="mt-4"
                target={{
                  area: 'conhecimento', action: 'editar',
                  subsystemId: current.subsystem_id ?? null,
                  ownerId: current.author_id ?? null,
                }}
              />
            )}
            {canManage && (
              <div className="mt-4 flex justify-end gap-2">
                {/* Exclusão em dois passos: um toque só arma a confirmação
                    (antes excluía direto, sem desfazer). */}
                <button type="button"
                  className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold hover:underline ${confirmDelete ? 'bg-red-600 text-white hover:bg-red-700' : 'text-red-600 dark:text-red-400'}`}
                  onClick={async () => {
                    if (!confirmDelete) { setConfirmDelete(true); return; }
                    if (await removeRecord('knowledge_articles', current.id)) {
                      toast('Artigo excluído.'); setReading(null); setConfirmDelete(false);
                    }
                  }}>
                  {confirmDelete ? 'Confirmar exclusão?' : 'Excluir'}
                </button>
                <button type="button" className={btnGhost}
                  onClick={() => {
                    setForm({ title: current.title, category: current.category, body: current.body, subsystem_id: current.subsystem_id ?? '', external_url: current.external_url ?? '', is_published: current.is_published });
                    setEditing(current.id);
                    setReading(null);
                  }}>
                  Editar
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Novo artigo' : 'Editar artigo'} wide>
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Categoria">
              <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {[...new Set(['Procedimentos', 'Segurança', 'Engenharia', 'Gestão', 'Competição', 'Onboarding', 'Ficha técnica', 'Biblioteca', ...data.knowledge_articles.map((a) => a.category)])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Subsistema">
              <select className={inputCls} value={form.subsystem_id} onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
                <option value="">Geral</option>
                {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Conteúdo *">
            <textarea rows={10} className={inputCls} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>
          <Field label="Link externo">
            <input className={inputCls} value={form.external_url} placeholder="https://"
              onChange={(e) => setForm({ ...form, external_url: e.target.value })} />
          </Field>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_published}
              onChange={(e) => setForm({ ...form, is_published: e.target.checked })} />
            Publicado e na base do CalangoGPT com citação
          </label>
          <ScopeNotice target={{
            area: 'conhecimento',
            action: editing === 'new' ? 'criar' : 'editar',
            subsystemId: form.subsystem_id || null,
            ownerId: editing === 'new'
              ? null
              : data.knowledge_articles.find((a) => a.id === editing)?.author_id ?? null,
          }} />
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar artigo</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
