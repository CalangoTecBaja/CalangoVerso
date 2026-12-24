'use client';

import Link from 'next/link';
import { useState } from 'react';
import { isTaskOverdue, subsystemColor } from '@/lib/schedule';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, EmptyState, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  dateCell, Pill, SimpleCrud, StatCard, SubsystemChip, SubsystemDot, useNames,
  ViewInMapLink, type Rec,
} from './shared';

// A aba Projetos (Kanban/detalhe/página do projeto) vive em
// components/modules/projetos.tsx desde o P1+P2 (2026-12-23).

export function PrototiposModule() {
  const { data, currentUser } = useHub();
  const canManage = can(currentUser, 'prototypes.manage');
  return (
    <div>
      <PageHeader
        title="Protótipos" status="completo"
        description="Carros da equipe por temporada. Histórico real deve ser cadastrado pela equipe — registros [DEMO] são fictícios."
      />
      <SimpleCrud
        collection="prototypes"
        rows={data.prototypes as unknown as Rec[]}
        searchKeys={['name', 'status']}
        canManage={canManage}
        newLabel="Novo protótipo"
        emptyTitle="Nenhum protótipo cadastrado"
        emptyHint="Cadastre o carro da temporada para ligar projetos, documentos e testes a ele."
        columns={[
          { key: 'name', label: 'Protótipo', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'status', label: 'Status', render: (r) => <Pill tone="yellow">{String(r.status)}</Pill> },
          {
            key: 'season_id', label: 'Temporada',
            render: (r) => data.seasons.find((s) => s.id === r.season_id)?.name ?? '—',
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
          { key: 'status', label: 'Status', type: 'select', required: true, options: ['Em projeto', 'Em construção', 'Em testes', 'Competindo', 'Aposentado'].map((v) => ({ value: v, label: v })) },
          { key: 'season_id', label: 'Temporada', type: 'select', options: data.seasons.map((s) => ({ value: s.id, label: s.name })) },
          { key: 'started_at', label: 'Início', type: 'date' },
          { key: 'description', label: 'Descrição', type: 'textarea' },
        ]}
      />
    </div>
  );
}

export function SubsistemasModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'subsystems.manage');
  const [editing, setEditing] = useState<string | null>(null);
  const { updateRecord, toast } = useHub();
  const [form, setForm] = useState({ name: '', description: '', leader_id: '', color: '#FFCC00' });

  const openEdit = (id: string) => {
    const s = data.subsystems.find((x) => x.id === id);
    if (!s) return;
    setForm({ name: s.name, description: s.description ?? '', leader_id: s.leader_id ?? '', color: subsystemColor(s) });
    setEditing(id);
  };

  return (
    <div>
      <PageHeader
        title="Subsistemas" status="completo"
        description="Os sete times da CalangoTec. Nomes são configuráveis — ajuste para os nomes oficiais da equipe."
      />
      {data.subsystems.length === 0 ? (
        <EmptyState title="Nenhum subsistema" hint="Rode o seed ou cadastre os subsistemas em Administração." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...data.subsystems].sort((a, b) => a.sort_order - b.sort_order).map((s) => {
            const members = data.members.filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id));
            const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
            const open = tasks.filter((t) => t.status !== 'concluido').length;
            return (
              <article key={s.id} className={`${cardCls} flex flex-col p-4`}
                style={{ borderTop: `4px solid ${subsystemColor(s)}` }}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
                    <SubsystemDot subsystemId={s.id} size={12} /> {s.name}
                  </h2>
                  {!s.is_active && <Pill>Inativo</Pill>}
                </div>
                <p className="mt-1 flex-1 text-sm text-neutral-500 dark:text-neutral-400">{s.description ?? 'Sem descrição.'}</p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                  <div><dt className="text-[11px] uppercase text-neutral-400">Membros</dt><dd className="font-display text-2xl font-bold">{members.length}</dd></div>
                  <div><dt className="text-[11px] uppercase text-neutral-400">Tarefas abertas</dt><dd className="font-display text-2xl font-bold">{open}</dd></div>
                  <div><dt className="text-[11px] uppercase text-neutral-400">Projetos</dt><dd className="font-display text-2xl font-bold">{data.projects.filter((p) => p.subsystem_id === s.id).length}</dd></div>
                </dl>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                  role="img" aria-label={`${tasks.filter((t) => t.status === 'concluido').length} de ${tasks.length} tarefas concluídas`}>
                  <div className="h-full" style={{
                    backgroundColor: subsystemColor(s),
                    width: tasks.length ? `${(tasks.filter((t) => t.status === 'concluido').length / tasks.length) * 100}%` : '0%',
                  }} />
                </div>
                <p className="mt-2 text-xs text-neutral-400">
                  {tasks.filter((t) => t.status === 'concluido').length}/{tasks.length} tarefa(s) concluída(s) · Líder: {names.member(s.leader_id)}
                </p>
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
              <input type="color" aria-label="Cor do subsistema" className="h-10 w-14 cursor-pointer rounded-lg border border-neutral-300 bg-white p-1 dark:border-carbon-700 dark:bg-carbon-900"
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
          <div className="flex justify-end gap-2 pt-1">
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
        <EmptyState title="Subsistema não encontrado" hint="Ele pode ter sido removido. Volte à lista de subsistemas." />
        <Link href="/subsistemas" className={`${btnPrimary} mt-4`}>Voltar aos subsistemas</Link>
      </div>
    );
  }
  const members = data.members.filter((m) => m.subsystem_ids.includes(s.id));
  const projects = data.projects.filter((p) => p.subsystem_id === s.id);
  const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
  const items = data.inventory_items.filter((i) => i.subsystem_id === s.id);
  const docs = data.documents.filter((d) => d.subsystem_id === s.id);

  return (
    <div>
      <PageHeader title={s.name} status="completo" description={s.description}
        actions={(
          <>
            <SubsystemChip subsystemId={s.id} />
            <ViewInMapLink type="subsistema" id={s.id} />
          </>
        )} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Membros" value={members.filter((m) => m.status === 'ativo').length} hint={`Líder: ${names.member(s.leader_id)}`} />
        <StatCard label="Projetos" value={projects.length} href="/projetos" />
        <StatCard label="Tarefas abertas" value={tasks.filter((t) => t.status !== 'concluido').length} hint={`${tasks.filter((t) => t.status === 'concluido').length} concluída(s)`} href="/projetos" />
        <StatCard label="Itens de estoque ligados" value={items.length} href="/oficina-e-estoque?aba=estoque" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Membros</h2>
          {members.length === 0
            ? <p className="text-sm text-neutral-500">Nenhum membro ligado a este subsistema.</p>
            : (
              <ul className="space-y-2 text-sm">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2">
                    <span className="font-medium">{m.full_name}</span>
                    <Pill tone={m.status === 'ativo' ? 'green' : 'neutral'}>{m.status}</Pill>
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Projetos e tarefas</h2>
          {projects.length === 0 && tasks.length === 0
            ? <p className="text-sm text-neutral-500">Nada cadastrado ainda.</p>
            : (
              <ul className="space-y-2 text-sm">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Pill tone="yellow">Projeto</Pill>{' '}
                    <Link href={`/projetos/${p.id}`}
                      className="font-medium hover:text-calango-dark dark:hover:text-calango">
                      {p.name}
                    </Link>
                  </li>
                ))}
                {tasks.slice(0, 8).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-1.5">
                    <SubsystemDot subsystemId={t.subsystem_id} />
                    <Pill>{TASK_STATUS_LABELS[t.status]}</Pill>{' '}
                    <Link href={`/projetos?tarefa=${t.id}`}
                      className="hover:text-calango-dark dark:hover:text-calango">
                      {t.title}
                    </Link>
                    {t.is_milestone && <Pill tone="yellow">Marco</Pill>}
                    {isTaskOverdue(t) && <Pill tone="red">Em atraso</Pill>}
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Estoque ligado</h2>
          {items.length === 0
            ? <p className="text-sm text-neutral-500">Nenhum item ligado.</p>
            : (
              <ul className="space-y-2 text-sm">
                {items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span>{i.name}</span>
                    <span className="text-neutral-500">{i.quantity} {i.unit} · {i.location}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Documentos</h2>
          {docs.length === 0
            ? <p className="text-sm text-neutral-500">Nenhum documento ligado.</p>
            : (
              <ul className="space-y-2 text-sm">
                {docs.map((d) => (
                  <li key={d.id}><span className="font-medium">{d.title}</span> — {d.version} · {d.status}</li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </div>
  );
}

export function EngenhariaModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  return (
    <div>
      <PageHeader
        title="Documentação" status="parcial"
        description="Registro de documentos técnicos com versão e status. Upload de arquivos e PDM completo são evolução planejada (buckets privados já previstos nas migrations)."
        actions={<AskCaliButton contextKind="geral" contextLabel="Documentação"
          question="Quais documentos estão em revisão?" specialty="engenharia" />}
      />
      <SimpleCrud
        collection="documents"
        rows={data.documents as unknown as Rec[]}
        searchKeys={['title', 'doc_type', 'status']}
        canManage={can(currentUser, 'engineering.manage')}
        newLabel="Novo documento"
        emptyTitle="Nenhum documento registrado"
        columns={[
          { key: 'title', label: 'Documento', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
          { key: 'doc_type', label: 'Tipo' },
          { key: 'subsystem_id', label: 'Subsistema', render: (r) => names.subsystem(r.subsystem_id as string) },
          { key: 'project_id', label: 'Projeto', render: (r) => names.project(r.project_id as string) },
          { key: 'version', label: 'Versão', render: (r) => <Pill tone="yellow">{String(r.version)}</Pill> },
          { key: 'status', label: 'Status' },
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
    </div>
  );
}

export function TestesModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'quality.manage');
  const resultTone = { pendente: 'yellow', aprovado: 'green', reprovado: 'red', parcial: 'yellow' } as const;
  return (
    <div>
      <PageHeader
        title="Testes e qualidade" status="parcial"
        description="Validações planejadas/executadas, requisitos do regulamento e não conformidades."
      />
      <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">Validações</h2>
      <SimpleCrud
        collection="validation_records"
        rows={data.validation_records as unknown as Rec[]}
        searchKeys={['title', 'result']}
        canManage={canManage}
        newLabel="Nova validação"
        emptyTitle="Nenhuma validação registrada"
        columns={[
          { key: 'title', label: 'Validação', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
          { key: 'subsystem_id', label: 'Subsistema', render: (r) => names.subsystem(r.subsystem_id as string) },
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
      <h2 className="mb-3 mt-8 font-display text-2xl font-bold uppercase tracking-wide">Não conformidades</h2>
      <SimpleCrud
        collection="nonconformities"
        rows={data.nonconformities as unknown as Rec[]}
        searchKeys={['title', 'status', 'severity']}
        canManage={canManage}
        newLabel="Nova não conformidade"
        emptyTitle="Nenhuma não conformidade aberta"
        columns={[
          { key: 'title', label: 'Registro', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
          { key: 'subsystem_id', label: 'Subsistema', render: (r) => names.subsystem(r.subsystem_id as string) },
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
    </div>
  );
}

export function OficinaModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'workshop.manage');
  const statusTone = { disponivel: 'green', em_uso: 'yellow', manutencao: 'red', indisponivel: 'neutral' } as const;
  return (
    <div>
      <PageHeader
        title="Oficina" status="parcial"
        description="Situação do ferramental e da rotina da oficina. Reserva de bancadas com agenda é evolução planejada; aqui você marca uso e manutenção."
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Ferramentas" value={data.tools.length} href="/oficina-e-estoque?aba=ferramentas" />
        <StatCard label="Disponíveis" value={data.tools.filter((t) => t.status === 'disponivel').length} />
        <StatCard label="Em uso" value={data.tools.filter((t) => t.status === 'em_uso').length} />
        <StatCard label="Em manutenção" value={data.tools.filter((t) => t.status === 'manutencao').length} />
      </div>
      {data.tools.length === 0 ? (
        <EmptyState title="Nenhuma ferramenta cadastrada" hint="Cadastre o ferramental em Ferramentas." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.tools.map((tool) => (
            <article key={tool.id} className={`${cardCls} p-4`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{tool.name}</h2>
                <Pill tone={statusTone[tool.status]}>{tool.status.replace('_', ' ')}</Pill>
              </div>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                {tool.category} · {tool.location}
                {tool.responsible_id ? ` · com ${names.member(tool.responsible_id)}` : ''}
              </p>
              {canManage && (
                <label className="mt-3 block text-xs text-neutral-500">
                  Situação{' '}
                  <select
                    aria-label={`Situação de ${tool.name}`}
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-900"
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
    </div>
  );
}
