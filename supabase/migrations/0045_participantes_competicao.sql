-- Calangoverso: 0045, participantes da etapa (2026-12-26, R4).
-- Quem da equipe foi para cada competição, com a função exercida na
-- etapa. Serve para história da equipe, certificado e currículo
-- interno. Participação do carro continua em competition_entries;
-- esta tabela é de pessoas e não altera resultado nenhum.
--
-- Aditiva e idempotente. Aplicar depois da 0044, antes do deploy da
-- interface R3+R4. Não apaga dado, não cria permissão nova e não
-- muda a matriz: leitura segue competitions.view e escrita segue
-- competitions.manage, como participação, resultado e checklist.
-- Fora da cerca H3, como competições e protótipos já eram.
-- SCHEMA_MIGRATION continua 0044 até Marcelo aplicar e confirmar.
--
-- Desenho:
-- * Uma linha por pessoa e etapa, com função da lista fechada da
--   interface (Capitania, Piloto, Box, Mecânica, Eletrônica,
--   Estratégia, Comunicação, Apoio, Outro).
-- * Excluir a competição apaga os participantes dela. Excluir o
--   perfil apaga o vínculo, sem apagar a etapa.
-- * Observação é interna: não entra na exportação para patrocínio,
--   que só leva história esportiva e ficha do carro.

create table if not exists public.competition_participants (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null
    references public.competitions (id) on delete cascade,
  member_id uuid not null
    references public.profiles (id) on delete cascade,
  role text not null default 'Apoio'
    check (role in (
      'Capitania', 'Piloto', 'Box', 'Mecânica', 'Eletrônica',
      'Estratégia', 'Comunicação', 'Apoio', 'Outro')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, member_id)
);

create index if not exists competition_participants_competition_idx
  on public.competition_participants (competition_id, role, created_at);
create index if not exists competition_participants_member_idx
  on public.competition_participants (member_id, created_at);

comment on table public.competition_participants is
  'Pessoas da equipe presentes numa competicao (0045, R4), com a '
  'funcao exercida na etapa. Unico por etapa e pessoa. Leitura '
  'competitions.view; escrita competitions.manage. Observacao '
  'interna, fora da exportacao para patrocinio.';

drop trigger if exists competition_participants_touch_updated_at
  on public.competition_participants;
create trigger competition_participants_touch_updated_at
  before update on public.competition_participants
  for each row execute function public.touch_updated_at();

alter table public.competition_participants enable row level security;

drop policy if exists competition_participants_select
  on public.competition_participants;
create policy competition_participants_select
  on public.competition_participants
  for select to authenticated
  using (public.has_permission('competitions.view'));

drop policy if exists competition_participants_insert
  on public.competition_participants;
create policy competition_participants_insert
  on public.competition_participants
  for insert to authenticated
  with check (public.has_permission('competitions.manage'));

drop policy if exists competition_participants_update
  on public.competition_participants;
create policy competition_participants_update
  on public.competition_participants
  for update to authenticated
  using (public.has_permission('competitions.manage'))
  with check (public.has_permission('competitions.manage'));

drop policy if exists competition_participants_delete
  on public.competition_participants;
create policy competition_participants_delete
  on public.competition_participants
  for delete to authenticated
  using (public.has_permission('competitions.manage'));

revoke all on public.competition_participants from anon;
grant select, insert, update, delete
  on public.competition_participants to authenticated;
grant all on public.competition_participants to service_role;

-- Rollback (apaga só o vínculo pessoa e etapa; resultado do carro,
-- checklist e premiação não são tocados):
--   drop table public.competition_participants;
