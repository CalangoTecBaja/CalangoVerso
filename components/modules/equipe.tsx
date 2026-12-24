'use client';

import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { daysUntil, fmtDate } from '@/lib/format';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';

import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, EmptyState, Field, inputCls, Modal, PageHeader, RestrictedNotice } from '../ui';
import { dateCell, Pill, SimpleCrud, useNames, ViewInMapLink, type Rec } from './shared';

// Membros ("Nossa equipe") vive em membros.tsx + membro-perfil.tsx
// (redesign 2026-12-23); reexportado aqui para preservar os imports do hub.
export { MembrosModule } from './membros';

export function PilotosModule() {
  const { data, currentUser } = useHub();
  if (!can(currentUser, 'drivers.view')) {
    return (
      <div>
        <PageHeader title="Pilotos" status="parcial" description="Acesso restrito por permissão." />
        <RestrictedNotice what="ver os registros de pilotos" />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Pilotos" status="parcial"
        description="Habilitação, aptidão médica e horas de treino (acesso restrito). Dados sensíveis: trate conforme a LGPD." />
      <SimpleCrud
        collection="driver_records"
        rows={data.driver_records as unknown as Rec[]}
        searchKeys={['name']}
        canManage={can(currentUser, 'drivers.manage')}
        newLabel="Novo piloto"
        emptyTitle="Nenhum piloto registrado"
        columns={[
          { key: 'name', label: 'Piloto', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'license_category', label: 'CNH' },
          {
            key: 'license_expires_at', label: 'Validade CNH',
            render: (r) => {
              const days = daysUntil(r.license_expires_at as string);
              return (
                <span>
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
          { key: 'member_id', label: 'Membro ligado', type: 'select', options: data.members.filter((m) => m.status === 'ativo').map((m) => ({ value: m.id, label: m.full_name })) },
          { key: 'license_category', label: 'Categoria da CNH' },
          { key: 'license_expires_at', label: 'Validade da CNH', type: 'date' },
          { key: 'medical_clearance_at', label: 'Aptidão médica em', type: 'date' },
          { key: 'training_hours', label: 'Horas de treino', type: 'number', step: '0.5' },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ training_hours: 0 }}
      />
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
        <PageHeader title="Processos seletivos" status="parcial" />
        <RestrictedNotice what="ver os processos seletivos" />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Processos seletivos" status="parcial"
        description="Seletivos internos e candidatos por etapa. O banco de talentos do site institucional continua independente; formulário público é evolução planejada." />
      <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">Processos</h2>
      <SimpleCrud
        collection="recruitment_processes"
        rows={data.recruitment_processes as unknown as Rec[]}
        searchKeys={['name', 'status']}
        canManage={canManage}
        newLabel="Novo processo"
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
      <h2 className="mb-3 mt-8 font-display text-2xl font-bold uppercase tracking-wide">Candidatos</h2>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {CANDIDATE_STAGES.map((stage) => (
          <div key={stage.value} className={`${cardCls} min-w-32 flex-1 p-3 text-center`}>
            <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-400">{stage.label}</p>
            <p className="font-display text-3xl font-bold">
              {data.candidates.filter((c) => c.stage === stage.value).length}
            </p>
          </div>
        ))}
      </div>
      <SimpleCrud
        collection="candidates"
        rows={data.candidates as unknown as Rec[]}
        searchKeys={['name', 'course', 'subsystem_interest']}
        canManage={canManage}
        newLabel="Novo candidato"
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
            <button type="button" className="rounded-lg bg-calango px-2.5 py-1.5 text-xs font-bold text-black"
              onClick={async () => {
                if (await updateRecord('candidates', row.id, { stage: next.value })) toast(`Candidato movido para ${next.label}.`);
              }}>
              Avançar →
            </button>
          );
        } : undefined}
      />
    </div>
  );
}

export function CompeticoesModule() {
  const { data, currentUser } = useHub();
  const next = [...data.competitions]
    .filter((c) => c.starts_at && new Date(c.starts_at).getTime() > Date.now())
    .sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''))[0];
  const days = daysUntil(next?.starts_at);
  return (
    <div>
      <PageHeader title="Competições" status="parcial"
        description="Etapas Baja SAE e prazos. A contagem regressiva é derivada da data cadastrada — cadastre a data oficial quando confirmada."
        actions={<AskCaliButton contextKind="geral" contextLabel="Competições"
          question="Quando é a próxima competição cadastrada?" specialty="competicao" />} />
      {next && days !== null && (
        <div className={`${cardCls} mb-5 flex flex-wrap items-center gap-4 border-calango/60 p-5`}>
          <p className="font-display text-6xl font-bold leading-none text-yellow-800 dark:text-calango">{days}</p>
          <div>
            <p className="font-display text-2xl font-bold uppercase tracking-wide">dia(s) para {next.name}</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {fmtDate(next.starts_at)}{next.location ? ` · ${next.location}` : ''}
            </p>
          </div>
        </div>
      )}
      <SimpleCrud
        collection="competitions"
        rows={data.competitions as unknown as Rec[]}
        searchKeys={['name', 'location', 'status']}
        canManage={can(currentUser, 'competitions.manage')}
        newLabel="Nova competição"
        emptyTitle="Nenhuma competição cadastrada"
        columns={[
          { key: 'name', label: 'Competição', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'location', label: 'Local' },
          { key: 'starts_at', label: 'Início', render: (r) => dateCell(r.starts_at) },
          { key: 'ends_at', label: 'Fim', render: (r) => dateCell(r.ends_at) },
          { key: 'status', label: 'Status', render: (r) => <Pill tone="yellow">{String(r.status)}</Pill> },
        ]}
        extraActions={(r) => <ViewInMapLink type="competicao" id={r.id} compact />}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'location', label: 'Local' },
          { key: 'starts_at', label: 'Início', type: 'date' },
          { key: 'ends_at', label: 'Fim', type: 'date' },
          { key: 'status', label: 'Status', type: 'select', required: true, options: ['Planejada', 'Inscrita', 'Em preparação', 'Competindo', 'Encerrada'].map((v) => ({ value: v, label: v })) },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ status: 'Planejada' }}
      />
    </div>
  );
}

export function ConhecimentoModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [reading, setReading] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState({ title: '', category: 'Procedimentos', body: '', subsystem_id: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canManage = can(currentUser, 'knowledge.manage');
  const articles = data.knowledge_articles.filter((a) => {
    const q = query.trim().toLowerCase();
    return !q || [a.title, a.category, a.body].join(' ').toLowerCase().includes(q);
  });
  const current = data.knowledge_articles.find((a) => a.id === reading);

  const submit = async () => {
    if (!form.title.trim() || !form.body.trim()) { toast('Preencha título e conteúdo.', 'erro'); return; }
    const payload = {
      title: form.title, category: form.category, body: form.body,
      subsystem_id: form.subsystem_id || undefined, is_published: true,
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
      <PageHeader title="Base de conhecimento" status="parcial"
        description="Wiki interna: procedimentos, guias e lições aprendidas para não reinventar a roda (nem o cubo)."
        actions={canManage && (
          <button type="button" className={btnPrimary}
            onClick={() => { setForm({ title: '', category: 'Procedimentos', body: '', subsystem_id: '' }); setEditing('new'); }}>
            Novo artigo
          </button>
        )} />
      <div className="relative mb-4 max-w-md">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar na base…"
          aria-label="Buscar artigos" className={`${inputCls} pl-9`} />
      </div>
      {articles.length === 0 ? (
        <EmptyState title="Nenhum artigo encontrado" hint="Escreva o primeiro procedimento da equipe." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((a) => (
            <article key={a.id} className={`${cardCls} flex flex-col p-4`}>
              <div className="flex gap-1.5">
                <Pill tone="yellow">{a.category}</Pill>
                {a.subsystem_id && <Pill>{names.subsystem(a.subsystem_id)}</Pill>}
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold uppercase leading-tight tracking-wide">{a.title}</h2>
              <p className="mt-1 line-clamp-3 flex-1 text-sm text-neutral-500 dark:text-neutral-400">{a.body}</p>
              <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                {names.member(a.author_id)} · atualizado em {fmtDate(a.updated_at)}
              </p>
              <button type="button" className={`${btnPrimary} mt-3 justify-center`} onClick={() => setReading(a.id)}>
                Ler artigo
              </button>
            </article>
          ))}
        </div>
      )}
      <Modal open={current !== undefined} onClose={() => { setReading(null); setConfirmDelete(false); }} title={current?.title ?? ''} wide>
        {current && (
          <div>
            <div className="mb-3 flex gap-1.5">
              <Pill tone="yellow">{current.category}</Pill>
              {current.subsystem_id && <Pill>{names.subsystem(current.subsystem_id)}</Pill>}
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-700 dark:text-neutral-200">{current.body}</p>
            <p className="mt-4 text-xs text-neutral-600 dark:text-neutral-400">
              {names.member(current.author_id)} · atualizado em {fmtDate(current.updated_at)}
            </p>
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
                    setForm({ title: current.title, category: current.category, body: current.body, subsystem_id: current.subsystem_id ?? '' });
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
                {['Procedimentos', 'Segurança', 'Engenharia', 'Gestão', 'Competição', 'Onboarding'].map((c) => <option key={c}>{c}</option>)}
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
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar artigo</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
