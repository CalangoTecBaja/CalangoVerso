'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { dependencyState, isTaskOverdue, subsystemColor } from '@/lib/schedule';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  CompactEmpty, dateCell, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SimpleCrud, SubsystemChip, SubsystemDot, useNames, ViewInMapLink, type Rec,
} from './shared';

// A aba Projetos (Kanban/detalhe/página do projeto) vive em
// components/modules/projetos.tsx desde o P1+P2 (2026-12-23).
//
// Reorganização no padrão do Dashboard do Início (2026-12-24): cabeçalho
// compacto, faixa de indicadores derivados dos registros reais (clicar
// filtra a lista da própria aba ou abre a origem), blocos SectionBlock e
// vazios compactos. Nenhuma regra/permissão/rota mudou; o SimpleCrud segue
// sendo o CRUD (aqui só filtramos as linhas que ele recebe).

const PROTOTYPE_STATUSES = ['Em projeto', 'Em construção', 'Em testes', 'Competindo', 'Aposentado'] as const;

function prototypeTone(status: string): 'neutral' | 'yellow' | 'green' | 'red' {
  if (status === 'Competindo' || status === 'Em testes') return 'green';
  if (status === 'Aposentado') return 'neutral';
  return 'yellow';
}

export function PrototiposModule() {
  const { data, currentUser } = useHub();
  const canManage = can(currentUser, 'prototypes.manage');
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  const currentSeason = data.seasons.find((s) => s.is_current);
  const currentCar = currentSeason
    ? data.prototypes.find((p) => p.season_id === currentSeason.id)
    : undefined;
  const byStatus = (statuses: readonly string[]) =>
    data.prototypes.filter((p) => statuses.includes(p.status)).length;
  const rows = statusFilter
    ? data.prototypes.filter((p) => p.status === statusFilter)
    : data.prototypes;

  return (
    <div>
      <PageHeader
        title="Protótipos" status="completo"
        description="Carros da equipe por temporada. Histórico real deve ser cadastrado pela equipe. Registros [DEMO] são fictícios."
      />
      <IndicatorStrip
        label="Protótipos cadastrados"
        items={[
          {
            label: 'Carros cadastrados', value: data.prototypes.length,
            hint: statusFilter ? `filtrando: ${statusFilter}, clique para limpar` : 'clique para ver todos',
            onClick: () => setStatusFilter(null),
          },
          {
            label: 'Em projeto / construção',
            value: byStatus(['Em projeto', 'Em construção']),
            hint: 'clique para filtrar a lista',
            tone: 'yellow',
            onClick: () => setStatusFilter(
              data.prototypes.some((p) => p.status === 'Em construção') ? 'Em construção' : 'Em projeto',
            ),
          },
          {
            label: 'Em testes / competindo',
            value: byStatus(['Em testes', 'Competindo']),
            hint: 'clique para filtrar a lista',
            tone: 'green',
            onClick: () => setStatusFilter(
              data.prototypes.some((p) => p.status === 'Competindo') ? 'Competindo' : 'Em testes',
            ),
          },
          {
            label: 'Aposentados', value: byStatus(['Aposentado']),
            hint: 'clique para filtrar a lista',
            onClick: () => setStatusFilter('Aposentado'),
          },
          {
            label: 'Temporadas com carro',
            value: new Set(data.prototypes.map((p) => p.season_id).filter(Boolean)).size,
            hint: currentSeason
              ? `atual: ${currentSeason.name} (${currentSeason.year})${currentCar ? ` · ${currentCar.name}` : ' · sem carro ligado'}`
              : 'nenhuma temporada marcada como atual',
          },
          {
            label: 'Projetos ligados',
            value: data.projects.filter((p) => p.prototype_id).length,
            hint: 'projetos com protótipo vinculado',
            href: '/projetos',
          },
        ]}
      />
      <SectionBlock
        title="Carros cadastrados"
        subtitle={statusFilter
          ? `Mostrando só “${statusFilter}” (${rows.length} de ${data.prototypes.length}).`
          : 'Todos os carros, de todas as temporadas.'}
        action={statusFilter ? (
          <button type="button" className={btnGhost} onClick={() => setStatusFilter(null)}>
            Limpar filtro
          </button>
        ) : undefined}
      >
        <SimpleCrud
          collection="prototypes"
          rows={rows as unknown as Rec[]}
          searchKeys={['name', 'status']}
          canManage={canManage}
          newLabel="Novo protótipo"
          emptyTitle={statusFilter ? `Nenhum protótipo em “${statusFilter}”` : 'Nenhum protótipo cadastrado'}
          emptyHint={statusFilter
            ? 'Limpe o filtro de status para ver os demais carros.'
            : 'Cadastre o carro da temporada para ligar projetos, documentos e testes a ele.'}
          columns={[
            {
              key: 'name', label: 'Protótipo',
              render: (r) => (
                <span className="block min-w-0">
                  <span className="font-semibold">{String(r.name)}</span>
                  {typeof r.description === 'string' && r.description && (
                    <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">{r.description}</span>
                  )}
                </span>
              ),
            },
            { key: 'status', label: 'Status', render: (r) => <Pill tone={prototypeTone(String(r.status))}>{String(r.status)}</Pill> },
            {
              key: 'season_id', label: 'Temporada',
              render: (r) => {
                const season = data.seasons.find((s) => s.id === r.season_id);
                return season ? `${season.name} (${season.year})` : 'não informada';
              },
            },
            {
              key: 'id', label: 'Projetos ligados',
              render: (r) => String(data.projects.filter((p) => p.prototype_id === r.id).length),
            },
            { key: 'started_at', label: 'Início', render: (r) => dateCell(r.started_at) },
          ]}
          extraActions={(r) => <ViewInMapLink type="prototipo" id={r.id} compact />}
          fields={[
            { key: 'name', label: 'Nome', required: true },
            { key: 'status', label: 'Status', type: 'select', required: true, options: PROTOTYPE_STATUSES.map((v) => ({ value: v, label: v })) },
            { key: 'season_id', label: 'Temporada', type: 'select', options: data.seasons.map((s) => ({ value: s.id, label: s.name })) },
            { key: 'started_at', label: 'Início', type: 'date' },
            { key: 'description', label: 'Descrição', type: 'textarea' },
          ]}
        />
      </SectionBlock>
    </div>
  );
}

export function SubsistemasModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'subsystems.manage');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', description: '', leader_id: '', color: '#FFCC00' });
  const [query, setQuery] = useState('');

  const openEdit = (id: string) => {
    const s = data.subsystems.find((x) => x.id === id);
    if (!s) return;
    setForm({ name: s.name, description: s.description ?? '', leader_id: s.leader_id ?? '', color: subsystemColor(s) });
    setEditing(id);
  };

  const sorted = useMemo(
    () => [...data.subsystems].sort((a, b) => a.sort_order - b.sort_order),
    [data.subsystems],
  );
  const q = query.trim().toLowerCase();
  const visible = q
    ? sorted.filter((s) => [s.name, s.description ?? '', names.member(s.leader_id)]
      .some((text) => text.toLowerCase().includes(q)))
    : sorted;

  const openTasks = data.tasks.filter((t) => t.status !== 'concluido');
  const overdue = openTasks.filter((t) => isTaskOverdue(t)).length;
  const blocked = openTasks.filter((t) => dependencyState(t, data.tasks).blocked).length;
  const activeMembers = data.members.filter(
    (m) => m.status === 'ativo' && m.subsystem_ids.length > 0,
  ).length;

  return (
    <div>
      <PageHeader
        title="Subsistemas" status="completo"
        description="Os sete times da CalangoTec. Nomes são configuráveis: ajuste para os nomes oficiais da equipe."
      />
      <IndicatorStrip
        label="Subsistemas e carga de trabalho"
        items={[
          {
            label: 'Subsistemas ativos',
            value: data.subsystems.filter((s) => s.is_active).length,
            hint: `de ${data.subsystems.length} cadastrado(s)`,
          },
          {
            label: 'Membros ativos ligados', value: activeMembers,
            hint: 'membros ativos em ao menos um subsistema',
          },
          {
            label: 'Tarefas abertas', value: openTasks.length,
            hint: `${data.tasks.length - openTasks.length} concluída(s) no total`,
            href: '/projetos',
          },
          {
            label: 'Em atraso', value: overdue,
            hint: 'tarefas abertas com prazo passado',
            tone: overdue > 0 ? 'red' : 'green',
            href: '/projetos',
          },
          {
            label: 'Bloqueadas', value: blocked,
            hint: 'aguardando predecessora concluir',
            tone: blocked > 0 ? 'yellow' : 'green',
            href: '/engenharia?aba=mapa-dependencias',
          },
          {
            label: 'Projetos ligados',
            value: data.projects.filter((p) => p.subsystem_id).length,
            hint: 'projetos com subsistema vinculado',
            href: '/projetos',
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar subsistema ou líder…"
        searchLabel="Buscar subsistema"
        count={`${visible.length} de ${sorted.length} subsistema(s)`}
      />
      {sorted.length === 0 ? (
        <CompactEmpty
          title="Nenhum subsistema"
          hint="Rode o seed ou cadastre os subsistemas em Administração."
        />
      ) : visible.length === 0 ? (
        <CompactEmpty
          title="Nenhum subsistema nesta busca"
          hint={`Nada casa com “${query.trim()}” em nome, descrição ou líder.`}
          action={(
            <button type="button" className={btnGhost} onClick={() => setQuery('')}>
              Limpar busca
            </button>
          )}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((s) => {
            const members = data.members.filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id));
            const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
            const open = tasks.filter((t) => t.status !== 'concluido');
            const done = tasks.length - open.length;
            const subOverdue = open.filter((t) => isTaskOverdue(t)).length;
            const subBlocked = open.filter((t) => dependencyState(t, data.tasks).blocked).length;
            return (
              <article key={s.id} className={`${cardCls} flex min-w-0 flex-col p-4`}
                style={{ borderTop: `4px solid ${subsystemColor(s)}` }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="flex min-w-0 items-center gap-2 break-words font-display text-xl font-bold uppercase leading-tight tracking-wide">
                    <SubsystemDot subsystemId={s.id} size={12} /> {s.name}
                  </h2>
                  {!s.is_active && <Pill>Inativo</Pill>}
                </div>
                <p className="mt-1 flex-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {s.description ?? 'Sem descrição.'}
                </p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Membros</dt><dd className="font-display text-2xl font-bold leading-none">{members.length}</dd></div>
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Tarefas abertas</dt><dd className="font-display text-2xl font-bold leading-none">{open.length}</dd></div>
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Projetos</dt><dd className="font-display text-2xl font-bold leading-none">{data.projects.filter((p) => p.subsystem_id === s.id).length}</dd></div>
                </dl>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                  role="img" aria-label={`${done} de ${tasks.length} tarefas concluídas`}>
                  <div className="h-full" style={{
                    backgroundColor: subsystemColor(s),
                    width: tasks.length ? `${(done / tasks.length) * 100}%` : '0%',
                  }} />
                </div>
                <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {done}/{tasks.length} tarefa(s) concluída(s) · Líder: {names.member(s.leader_id)}
                </p>
                {(subOverdue > 0 || subBlocked > 0) && (
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {subOverdue > 0 && <Pill tone="red">{subOverdue} em atraso</Pill>}
                    {subBlocked > 0 && <Pill tone="yellow">{subBlocked} bloqueada(s)</Pill>}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/subsistemas/${s.id}`} className={`${btnPrimary} flex-1 justify-center`}>Abrir</Link>
                  <ViewInMapLink type="subsistema" id={s.id} />
                  {canManage && (
                    <button type="button" className={btnGhost} onClick={() => openEdit(s.id)}>Editar</button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Editar subsistema">
        <div className="space-y-3">
          <Field label="Nome *">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Descrição">
            <textarea rows={3} className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Cor fixa do subsistema">
            <span className="flex items-center gap-2">
              <input type="color" aria-label="Cor do subsistema" className="h-10 w-14 shrink-0 cursor-pointer rounded-lg border border-neutral-300 bg-white p-1 dark:border-carbon-700 dark:bg-carbon-900"
                value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              <input className={inputCls} value={form.color} aria-label="Cor em hexadecimal"
                onChange={(e) => setForm({ ...form, color: e.target.value })} />
            </span>
          </Field>
          <Field label="Líder">
            <select className={inputCls} value={form.leader_id} onChange={(e) => setForm({ ...form, leader_id: e.target.value })}>
              <option value="">Sem líder definido</option>
              {data.members.filter((m) => m.status === 'ativo').map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </Field>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={async () => {
              if (!editing || !form.name.trim()) return;
              const ok = await updateRecord('subsystems', editing, {
                name: form.name, description: form.description || undefined,
                leader_id: form.leader_id || undefined,
                color: /^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : undefined,
              });
              if (ok) { toast('Subsistema atualizado.'); setEditing(null); }
            }}>Salvar</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function SubsistemaDetalheModule({ id }: { id: string }) {
  const { data } = useHub();
  const names = useNames();
  const s = data.subsystems.find((x) => x.id === id);
  if (!s) {
    return (
      <div>
        <PageHeader title="Subsistema" status="completo" />
        <CompactEmpty
          title="Subsistema não encontrado"
          hint="Ele pode ter sido removido. Volte à lista de subsistemas."
          action={<Link href="/subsistemas" className={btnPrimary}>Voltar aos subsistemas</Link>}
        />
      </div>
    );
  }
  const members = data.members.filter((m) => m.subsystem_ids.includes(s.id));
  const projects = data.projects.filter((p) => p.subsystem_id === s.id);
  const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
  const openTasks = tasks.filter((t) => t.status !== 'concluido');
  const overdue = openTasks.filter((t) => isTaskOverdue(t)).length;
  const blocked = openTasks.filter((t) => dependencyState(t, data.tasks).blocked).length;
  const items = data.inventory_items.filter((i) => i.subsystem_id === s.id);
  const docs = data.documents.filter((d) => d.subsystem_id === s.id);
  const lowStock = items.filter((i) => i.is_active && i.quantity <= i.min_quantity).length;

  return (
    <div>
      <PageHeader title={s.name} status="completo" description={s.description}
        actions={(
          <>
            <SubsystemChip subsystemId={s.id} />
            <ViewInMapLink type="subsistema" id={s.id} />
            <Link href="/subsistemas" className={btnGhost}>Todos os subsistemas</Link>
          </>
        )} />
      <IndicatorStrip
        label={`Indicadores de ${s.name}`}
        items={[
          {
            label: 'Membros ativos',
            value: members.filter((m) => m.status === 'ativo').length,
            hint: `Líder: ${names.member(s.leader_id)}`,
          },
          { label: 'Projetos', value: projects.length, hint: 'ligados a este subsistema', href: '/projetos' },
          {
            label: 'Tarefas abertas', value: openTasks.length,
            hint: `${tasks.length - openTasks.length} concluída(s) de ${tasks.length}`,
            href: '/projetos',
          },
          {
            label: 'Em atraso / bloqueadas', value: `${overdue} / ${blocked}`,
            hint: 'prazo passado / aguardando predecessora',
            tone: overdue > 0 ? 'red' : blocked > 0 ? 'yellow' : 'green',
            href: '/engenharia?aba=mapa-dependencias',
          },
          {
            label: 'Itens de estoque', value: items.length,
            hint: lowStock > 0 ? `${lowStock} no mínimo ou abaixo` : 'nenhum no mínimo',
            tone: lowStock > 0 ? 'yellow' : 'neutral',
            href: '/oficina-e-estoque?aba=estoque',
          },
          {
            label: 'Documentos', value: docs.length,
            hint: `${docs.filter((d) => d.status === 'Em revisão').length} em revisão`,
            href: '/engenharia?aba=documentacao',
          },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionBlock title="Membros" subtitle={`${members.length} pessoa(s) ligada(s) ao subsistema.`}>
          {members.length === 0 ? (
            <CompactEmpty title="Nenhum membro ligado a este subsistema" />
          ) : (
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words font-medium">{m.full_name}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {s.leader_id === m.id && <Pill tone="yellow">líder</Pill>}
                    <Pill tone={m.status === 'ativo' ? 'green' : 'neutral'}>{m.status}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>
        <SectionBlock
          title="Projetos e tarefas"
          subtitle={`${projects.length} projeto(s) · ${openTasks.length} tarefa(s) aberta(s).`}
          action={<Link href="/projetos" className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">Abrir Projetos</Link>}
        >
          {projects.length === 0 && tasks.length === 0 ? (
            <CompactEmpty title="Nada cadastrado ainda" hint="Projetos e tarefas deste subsistema aparecem aqui." />
          ) : (
            <ul className="space-y-2 text-sm">
              {projects.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-1.5">
                  <Pill tone="yellow">Projeto</Pill>
                  <Link href={`/projetos/${p.id}`}
                    className="min-w-0 break-words font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                    {p.name}
                  </Link>
                </li>
              ))}
              {tasks.slice(0, 8).map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-1.5">
                  <SubsystemDot subsystemId={t.subsystem_id} />
                  <Pill>{TASK_STATUS_LABELS[t.status]}</Pill>
                  <Link href={`/projetos?tarefa=${t.id}`}
                    className="min-w-0 break-words hover:text-yellow-800 hover:underline dark:hover:text-calango">
                    {t.title}
                  </Link>
                  {t.is_milestone && <Pill tone="yellow">Marco</Pill>}
                  {isTaskOverdue(t) && <Pill tone="red">Em atraso</Pill>}
                </li>
              ))}
              {tasks.length > 8 && (
                <li className="text-xs text-neutral-600 dark:text-neutral-400">
                  +{tasks.length - 8} tarefa(s), lista completa em{' '}
                  <Link href="/projetos" className="font-bold text-yellow-800 hover:underline dark:text-calango">Projetos</Link>.
                </li>
              )}
            </ul>
          )}
        </SectionBlock>
        <SectionBlock
          title="Estoque ligado"
          subtitle="Itens vinculados a este subsistema."
          action={<Link href="/oficina-e-estoque?aba=estoque" className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">Abrir estoque</Link>}
        >
          {items.length === 0 ? (
            <CompactEmpty title="Nenhum item ligado" />
          ) : (
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 break-words font-medium">{i.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-neutral-600 dark:text-neutral-400">
                    {i.quantity} {i.unit} · {i.location}
                    {i.is_active && i.quantity <= i.min_quantity && <Pill tone="yellow">no mínimo</Pill>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>
        <SectionBlock
          title="Documentos"
          subtitle="Documentos técnicos vinculados ao subsistema."
          action={<Link href="/engenharia?aba=documentacao" className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">Abrir documentação</Link>}
        >
          {docs.length === 0 ? (
            <CompactEmpty title="Nenhum documento ligado" />
          ) : (
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {docs.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
                  <span className="min-w-0 break-words font-medium">{d.title}</span>
                  <Pill tone="yellow">{d.version}</Pill>
                  <span className="text-neutral-600 dark:text-neutral-400">{d.status}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>
      </div>
    </div>
  );
}

export function EngenhariaModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const byStatus = (status: string) => data.documents.filter((d) => d.status === status).length;
  const rows = statusFilter
    ? data.documents.filter((d) => d.status === statusFilter)
    : data.documents;
  const statusTone = (status: string): 'neutral' | 'yellow' | 'green' | 'red' =>
    status === 'Aprovado' ? 'green' : status === 'Em revisão' ? 'yellow' : 'neutral';

  return (
    <div>
      <PageHeader
        title="Documentação" status="parcial"
        description="Registro de documentos técnicos com versão e status. Upload de arquivos e PDM completo são evolução planejada (buckets privados já previstos nas migrations)."
        actions={<AskCaliButton contextKind="geral" contextLabel="Documentação"
          question="Quais documentos estão em revisão?" specialty="engenharia" />}
      />
      <IndicatorStrip
        label="Documentos por status"
        items={[
          {
            label: 'Documentos', value: data.documents.length,
            hint: statusFilter ? `filtrando: ${statusFilter}, clique para limpar` : 'clique para ver todos',
            onClick: () => setStatusFilter(null),
          },
          {
            label: 'Em revisão', value: byStatus('Em revisão'),
            hint: 'aguardando aprovação', tone: 'yellow',
            onClick: () => setStatusFilter('Em revisão'),
          },
          {
            label: 'Aprovados', value: byStatus('Aprovado'),
            hint: 'clique para filtrar a lista', tone: 'green',
            onClick: () => setStatusFilter('Aprovado'),
          },
          {
            label: 'Rascunhos', value: byStatus('Rascunho'),
            hint: 'clique para filtrar a lista',
            onClick: () => setStatusFilter('Rascunho'),
          },
          {
            label: 'Obsoletos', value: byStatus('Obsoleto'),
            hint: 'clique para filtrar a lista',
            onClick: () => setStatusFilter('Obsoleto'),
          },
          {
            label: 'Sem subsistema',
            value: data.documents.filter((d) => !d.subsystem_id).length,
            hint: 'documentos ainda não vinculados',
          },
        ]}
      />
      <SectionBlock
        title="Documentos técnicos"
        subtitle={statusFilter
          ? `Mostrando só “${statusFilter}” (${rows.length} de ${data.documents.length}).`
          : 'Versão e status de cada documento registrado.'}
        action={statusFilter ? (
          <button type="button" className={btnGhost} onClick={() => setStatusFilter(null)}>
            Limpar filtro
          </button>
        ) : undefined}
      >
        <SimpleCrud
          collection="documents"
          rows={rows as unknown as Rec[]}
          searchKeys={['title', 'doc_type', 'status']}
          canManage={can(currentUser, 'engineering.manage')}
          newLabel="Novo documento"
          emptyTitle={statusFilter ? `Nenhum documento em “${statusFilter}”` : 'Nenhum documento registrado'}
          emptyHint={statusFilter ? 'Limpe o filtro de status para ver os demais documentos.' : undefined}
          columns={[
            { key: 'title', label: 'Documento', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
            { key: 'doc_type', label: 'Tipo' },
            {
              key: 'subsystem_id', label: 'Subsistema',
              render: (r) => (r.subsystem_id
                ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                : 'não informado'),
            },
            { key: 'project_id', label: 'Projeto', render: (r) => names.project(r.project_id as string) },
            { key: 'version', label: 'Versão', render: (r) => <Pill tone="yellow">{String(r.version)}</Pill> },
            { key: 'status', label: 'Status', render: (r) => <Pill tone={statusTone(String(r.status))}>{String(r.status)}</Pill> },
          ]}
          extraActions={(r) => <ViewInMapLink type="documento" id={r.id} compact />}
          fields={[
            { key: 'title', label: 'Título', required: true },
            { key: 'doc_type', label: 'Tipo', type: 'select', required: true, options: ['Relatório', 'Desenho técnico', 'Memorial de cálculo', 'Procedimento', 'Ata', 'Outro'].map((v) => ({ value: v, label: v })) },
            { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
            { key: 'prototype_id', label: 'Protótipo', type: 'select', options: data.prototypes.map((p) => ({ value: p.id, label: p.name })) },
            { key: 'project_id', label: 'Projeto', type: 'select', options: data.projects.map((p) => ({ value: p.id, label: p.name })) },
            { key: 'version', label: 'Versão', required: true },
            { key: 'status', label: 'Status', type: 'select', required: true, options: ['Rascunho', 'Em revisão', 'Aprovado', 'Obsoleto'].map((v) => ({ value: v, label: v })) },
            { key: 'notes', label: 'Observações', type: 'textarea' },
          ]}
          defaults={{ version: 'v0.1', status: 'Rascunho' }}
        />
      </SectionBlock>
    </div>
  );
}

export function TestesModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'quality.manage');
  const [resultFilter, setResultFilter] = useState<string | null>(null);
  const [ncFilter, setNcFilter] = useState<'abertas' | 'criticas' | null>(null);
  const resultTone = { pendente: 'yellow', aprovado: 'green', reprovado: 'red', parcial: 'yellow' } as const;

  const validations = data.validation_records;
  const ncs = data.nonconformities;
  const ncOpen = ncs.filter((n) => n.status !== 'fechada');
  const ncCritical = ncOpen.filter((n) => n.severity === 'critica' || n.severity === 'alta');
  const validationRows = resultFilter
    ? validations.filter((v) => v.result === resultFilter)
    : validations;
  const ncRows = ncFilter === 'abertas' ? ncOpen : ncFilter === 'criticas' ? ncCritical : ncs;

  return (
    <div>
      <PageHeader
        title="Testes e qualidade" status="parcial"
        description="Validações planejadas/executadas, requisitos do regulamento e não conformidades."
      />
      <IndicatorStrip
        label="Validações e não conformidades"
        items={[
          {
            label: 'Validações', value: validations.length,
            hint: resultFilter ? `filtrando: ${resultFilter}, clique para limpar` : 'clique para ver todas',
            onClick: () => setResultFilter(null),
          },
          {
            label: 'Pendentes', value: validations.filter((v) => v.result === 'pendente').length,
            hint: 'ainda sem resultado', tone: 'yellow',
            onClick: () => setResultFilter('pendente'),
          },
          {
            label: 'Aprovadas', value: validations.filter((v) => v.result === 'aprovado').length,
            hint: 'clique para filtrar a lista', tone: 'green',
            onClick: () => setResultFilter('aprovado'),
          },
          {
            label: 'Reprovadas / parciais',
            value: validations.filter((v) => v.result === 'reprovado' || v.result === 'parcial').length,
            hint: 'clique para filtrar as reprovadas',
            tone: validations.some((v) => v.result === 'reprovado') ? 'red' : 'yellow',
            onClick: () => setResultFilter('reprovado'),
          },
          {
            label: 'Não conformidades abertas', value: ncOpen.length,
            hint: `${ncs.length - ncOpen.length} fechada(s) de ${ncs.length}`,
            tone: ncOpen.length > 0 ? 'yellow' : 'green',
            onClick: () => setNcFilter('abertas'),
          },
          {
            label: 'NC altas / críticas abertas', value: ncCritical.length,
            hint: 'severidade alta ou crítica, ainda abertas',
            tone: ncCritical.length > 0 ? 'red' : 'green',
            onClick: () => setNcFilter('criticas'),
          },
        ]}
      />
      <div className="space-y-4">
        <SectionBlock
          title="Validações"
          subtitle={resultFilter
            ? `Mostrando só resultado “${resultFilter}” (${validationRows.length} de ${validations.length}).`
            : 'Validações planejadas e executadas, por subsistema.'}
          action={resultFilter ? (
            <button type="button" className={btnGhost} onClick={() => setResultFilter(null)}>
              Limpar filtro
            </button>
          ) : undefined}
        >
          <SimpleCrud
            collection="validation_records"
            rows={validationRows as unknown as Rec[]}
            searchKeys={['title', 'result']}
            canManage={canManage}
            newLabel="Nova validação"
            emptyTitle={resultFilter ? `Nenhuma validação “${resultFilter}”` : 'Nenhuma validação registrada'}
            emptyHint={resultFilter ? 'Limpe o filtro de resultado para ver as demais validações.' : undefined}
            columns={[
              { key: 'title', label: 'Validação', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
              {
                key: 'subsystem_id', label: 'Subsistema',
                render: (r) => (r.subsystem_id
                  ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                  : names.subsystem(r.subsystem_id as string)),
              },
              { key: 'result', label: 'Resultado', render: (r) => <Pill tone={resultTone[r.result as keyof typeof resultTone] ?? 'neutral'}>{String(r.result)}</Pill> },
              { key: 'scheduled_at', label: 'Data', render: (r) => dateCell(r.scheduled_at) },
            ]}
            extraActions={(r) => <ViewInMapLink type="validacao" id={r.id} compact />}
            fields={[
              { key: 'title', label: 'Título', required: true },
              { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
              { key: 'prototype_id', label: 'Protótipo', type: 'select', options: data.prototypes.map((p) => ({ value: p.id, label: p.name })) },
              { key: 'result', label: 'Resultado', type: 'select', required: true, options: ['pendente', 'aprovado', 'reprovado', 'parcial'].map((v) => ({ value: v, label: v })) },
              { key: 'scheduled_at', label: 'Data', type: 'date' },
              { key: 'notes', label: 'Observações', type: 'textarea' },
            ]}
            defaults={{ result: 'pendente' }}
          />
        </SectionBlock>
        <SectionBlock
          title="Não conformidades"
          subtitle={ncFilter
            ? `Mostrando só ${ncFilter === 'abertas' ? 'abertas/em tratamento' : 'altas/críticas abertas'} (${ncRows.length} de ${ncs.length}).`
            : 'Registros de não conformidade e seu tratamento.'}
          action={ncFilter ? (
            <button type="button" className={btnGhost} onClick={() => setNcFilter(null)}>
              Limpar filtro
            </button>
          ) : undefined}
        >
          <SimpleCrud
            collection="nonconformities"
            rows={ncRows as unknown as Rec[]}
            searchKeys={['title', 'status', 'severity']}
            canManage={canManage}
            newLabel="Nova não conformidade"
            emptyTitle={ncFilter ? 'Nenhuma não conformidade neste filtro' : 'Nenhuma não conformidade aberta'}
            emptyHint={ncFilter ? 'Limpe o filtro para ver todos os registros.' : undefined}
            columns={[
              { key: 'title', label: 'Registro', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
              {
                key: 'subsystem_id', label: 'Subsistema',
                render: (r) => (r.subsystem_id
                  ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                  : names.subsystem(r.subsystem_id as string)),
              },
              { key: 'severity', label: 'Severidade', render: (r) => <Pill tone={r.severity === 'critica' || r.severity === 'alta' ? 'red' : 'yellow'}>{String(r.severity)}</Pill> },
              { key: 'status', label: 'Status', render: (r) => String(r.status).replace('_', ' ') },
            ]}
            fields={[
              { key: 'title', label: 'Título', required: true },
              { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
              { key: 'severity', label: 'Severidade', type: 'select', required: true, options: ['baixa', 'media', 'alta', 'critica'].map((v) => ({ value: v, label: v })) },
              { key: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'aberta', label: 'aberta' }, { value: 'em_tratamento', label: 'em tratamento' }, { value: 'fechada', label: 'fechada' }] },
              { key: 'description', label: 'Descrição', type: 'textarea' },
            ]}
            defaults={{ severity: 'media', status: 'aberta' }}
          />
        </SectionBlock>
      </div>
    </div>
  );
}

export function OficinaModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'workshop.manage');
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const statusTone = { disponivel: 'green', em_uso: 'yellow', manutencao: 'red', indisponivel: 'neutral' } as const;
  const byStatus = (status: string) => data.tools.filter((t) => t.status === status).length;

  const q = query.trim().toLowerCase();
  const visible = data.tools.filter((tool) => {
    if (statusFilter && tool.status !== statusFilter) return false;
    if (!q) return true;
    return [tool.name, tool.category, tool.location, names.member(tool.responsible_id)]
      .some((text) => text.toLowerCase().includes(q));
  });

  return (
    <div>
      <PageHeader
        title="Oficina" status="parcial"
        description="Situação do ferramental e da rotina da oficina. Reserva de bancadas com agenda é evolução planejada; aqui você marca uso e manutenção."
      />
      <IndicatorStrip
        label="Ferramental por situação"
        items={[
          {
            label: 'Ferramentas', value: data.tools.length,
            hint: statusFilter ? 'clique para ver todas as situações' : 'cadastro completo em Ferramentas',
            onClick: () => setStatusFilter(null),
          },
          {
            label: 'Disponíveis', value: byStatus('disponivel'),
            hint: 'clique para filtrar a lista', tone: 'green',
            onClick: () => setStatusFilter('disponivel'),
          },
          {
            label: 'Em uso', value: byStatus('em_uso'),
            hint: 'clique para filtrar a lista', tone: 'yellow',
            onClick: () => setStatusFilter('em_uso'),
          },
          {
            label: 'Em manutenção', value: byStatus('manutencao'),
            hint: 'clique para filtrar a lista',
            tone: byStatus('manutencao') > 0 ? 'red' : 'neutral',
            onClick: () => setStatusFilter('manutencao'),
          },
          {
            label: 'Indisponíveis', value: byStatus('indisponivel'),
            hint: 'clique para filtrar a lista',
            onClick: () => setStatusFilter('indisponivel'),
          },
          {
            label: 'Categorias',
            value: new Set(data.tools.map((t) => t.category)).size,
            hint: 'categorias de ferramental cadastradas',
            href: '/oficina-e-estoque?aba=ferramentas',
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar ferramenta, categoria ou local…"
        searchLabel="Buscar ferramenta"
        count={`${visible.length} de ${data.tools.length} ferramenta(s)`}
        action={statusFilter ? (
          <button type="button" className={btnGhost} onClick={() => setStatusFilter(null)}>
            Limpar filtro: {statusFilter.replace('_', ' ')}
          </button>
        ) : undefined}
      />
      <SectionBlock
        title="Ferramental"
        subtitle={statusFilter
          ? `Mostrando só “${statusFilter.replace('_', ' ')}”. Marque uso e manutenção em cada cartão.`
          : 'Marque uso e manutenção em cada cartão.'}
      >
        {data.tools.length === 0 ? (
          <CompactEmpty
            title="Nenhuma ferramenta cadastrada"
            hint="Cadastre o ferramental em Ferramentas para acompanhar uso e manutenção aqui."
            action={(
              <Link href="/oficina-e-estoque?aba=ferramentas" className={btnPrimary}>
                Abrir Ferramentas
              </Link>
            )}
          />
        ) : visible.length === 0 ? (
          <CompactEmpty
            title="Nenhuma ferramenta neste recorte"
            hint="Ajuste a busca ou limpe o filtro de situação."
            action={(
              <button type="button" className={btnGhost}
                onClick={() => { setQuery(''); setStatusFilter(null); }}>
                Limpar busca e filtro
              </button>
            )}
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((tool) => (
              <article key={tool.id} className="min-w-0 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 break-words font-semibold leading-snug">{tool.name}</h3>
                  <Pill tone={statusTone[tool.status]}>{tool.status.replace('_', ' ')}</Pill>
                </div>
                <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {tool.category} · {tool.location}
                  {tool.responsible_id ? ` · com ${names.member(tool.responsible_id)}` : ''}
                </p>
                {canManage && (
                  <label className="mt-3 block text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                    Situação
                    <select
                      aria-label={`Situação de ${tool.name}`}
                      className={`${inputCls} mt-1`}
                      value={tool.status}
                      onChange={async (e) => {
                        const status = e.target.value as typeof tool.status;
                        const ok = await updateRecord('tools', tool.id, {
                          status,
                          responsible_id: status === 'em_uso' ? currentUser?.id : undefined,
                        });
                        if (ok) toast('Situação atualizada.');
                      }}
                    >
                      <option value="disponivel">disponível</option>
                      <option value="em_uso">em uso (comigo)</option>
                      <option value="manutencao">manutenção</option>
                      <option value="indisponivel">indisponível</option>
                    </select>
                  </label>
                )}
              </article>
            ))}
          </div>
        )}
      </SectionBlock>
    </div>
  );
}
