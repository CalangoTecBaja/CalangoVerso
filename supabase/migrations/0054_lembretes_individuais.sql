-- Calangoverso: 0054 lembretes individuais.
--
-- Decisao de Marcelo (2026-12-26): a aba Lembretes e individual de
-- cada usuario. Cada pessoa so visualiza os proprios lembretes, e a
-- privacidade e imposta no servidor: nem Capitania, nem Vice, nem
-- Gerente, nem selo de administrador leem, editam ou excluem
-- lembrete alheio. calendar.manage deixa de moderar lembrete: a
-- permissao continua valendo para o Calendario, nao para esta aba.
--
-- Tratamento do existente, sem apagar dado:
--   dono = responsavel atual (assignee_id); sem responsavel, quem
--   criou (created_by). Quem criou para outra pessoa perde o acesso
--   na virada: o lembrete passa a ser so de quem devia cumprir.
--   Sem responsavel e sem criador, o lembrete fica arquivado
--   (archived_at preenchido), preservado no banco e visivel para
--   ninguem. Nada e apagado nem transferido em silencio.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0053 ate Marcelo rodar esta migration.
-- Ordem: rodar a 0054 antes de subir o codigo dos cards. Codigo
-- antigo depois da 0054 continua seguro: o gatilho forca dono,
-- responsavel e criador para quem grava, entao nem a tela velha
-- cria lembrete para outra pessoa nem le o alheio.

-- ---------------------------------------------------------------------
-- 1. Dono explicito e arquivamento do orfao
-- ---------------------------------------------------------------------

alter table public.reminders
  add column if not exists owner_id uuid
    references public.profiles (id) on delete set null;
alter table public.reminders
  add column if not exists archived_at timestamptz;

-- Backfill uma unica vez por linha ainda sem dono. Rodar de novo nao
-- muda nada: quem ja tem dono mantem, e orfao ja arquivado mantem a
-- data do arquivamento.
update public.reminders
   set owner_id = coalesce(assignee_id, created_by)
 where owner_id is null
   and coalesce(assignee_id, created_by) is not null;

update public.reminders
   set archived_at = coalesce(archived_at, now())
 where owner_id is null;

-- Responsavel passa a ser o dono, para leitura antiga e relatorio
-- nao apontarem outra pessoa. Criador historico fica como esta: ele
-- registra quem criou, nao concede leitura.
update public.reminders
   set assignee_id = owner_id
 where owner_id is not null
   and assignee_id is distinct from owner_id;

create index if not exists reminders_owner_due_idx
  on public.reminders (owner_id, due_at) where not is_done;

-- ---------------------------------------------------------------------
-- 2. Gatilho: dono nao se transfere nem se forja
-- ---------------------------------------------------------------------
-- Com sessao (auth.uid() presente), quem grava e o dono: insert forca
-- owner_id, assignee_id e created_by para a sessao, mesmo que a tela
-- mande outra pessoa. Update mantem dono e criador originais e
-- responsavel igual ao dono, entao editar nunca transfere.
-- Sem sessao (seed, service role, SQL manual de Marcelo), o valor
-- informado e respeitado e o dono cai para responsavel ou criador,
-- igual ao backfill. Orfao sem sessao nasce arquivado.

create or replace function public.reminders_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.owner_id := auth.uid();
      new.assignee_id := auth.uid();
      new.created_by := auth.uid();
      new.archived_at := null;
    else
      new.owner_id := coalesce(new.owner_id, new.assignee_id,
                               new.created_by);
      new.assignee_id := coalesce(new.owner_id, new.assignee_id);
      if new.owner_id is null then
        new.archived_at := coalesce(new.archived_at, now());
      end if;
    end if;
    return new;
  end if;

  -- UPDATE: dono e criador sao imutaveis pela aplicacao. Linha orfa
  -- arquivada continua orfa: sem dono, a RLS nem entrega a linha
  -- para alguem tentar adotar.
  new.owner_id := old.owner_id;
  new.created_by := old.created_by;
  new.assignee_id := old.owner_id;
  if old.owner_id is null then
    new.archived_at := coalesce(old.archived_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists reminders_owner_guard on public.reminders;
create trigger reminders_owner_guard
  before insert or update on public.reminders
  for each row execute function public.reminders_owner_guard();

-- ---------------------------------------------------------------------
-- 3. RLS so do dono
-- ---------------------------------------------------------------------
-- Sem is_member, sem has_permission, sem selo: a unica credencial e
-- ser o dono. Membro arquivado continua dono dos proprios lembretes
-- se um dia voltar; conta sem perfil aprovado nao tem lembrete.

alter table public.reminders enable row level security;

drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists reminders_insert on public.reminders;
create policy reminders_insert on public.reminders for insert to authenticated
  with check (auth.uid() is not null and owner_id = auth.uid());

drop policy if exists reminders_update on public.reminders;
create policy reminders_update on public.reminders for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists reminders_delete on public.reminders;
create policy reminders_delete on public.reminders for delete to authenticated
  using (owner_id = auth.uid());

-- Auditoria continua pelo gatilho da 0006 (log_audit grava ator,
-- tabela, id e acao, sem conteudo do lembrete).

-- Rollback: reaplicar as policies da 0006 e dropar o gatilho
-- reminders_owner_guard. As colunas owner_id e archived_at podem
-- ficar: sem elas, o responsavel volta a ser a referencia antiga e
-- nenhum lembrete e apagado no caminho de volta.
