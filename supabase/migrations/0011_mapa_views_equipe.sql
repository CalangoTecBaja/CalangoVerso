-- Calangoverso — migration 0011: visualização salva do Mapa de
-- Dependências com escopo de equipe (M3 da revisão do mapa, 2026-12-23).
--
-- Decisão: REUTILIZAR graph_views (0010) com coluna de escopo, em vez de
-- tabela nova. `scope = 'pessoal'` (padrão, comportamento da 0010: só o
-- dono) ou `scope = 'equipe'` (quem tem engineering.view LÊ; criar,
-- editar e excluir continua sendo só do dono, e criar de equipe exige
-- engineering.manage). A config (filtros/visão/foco/zoom/posições) pode
-- citar ids de entidades restritas: isso não vaza dado, porque ao aplicar
-- a visualização o grafo é montado já filtrado por permissão — nó sem
-- leitura não entra no mapa, na busca, no impacto nem na exportação.
-- Aditiva e idempotente; nenhuma tabela é removida.

alter table public.graph_views
  add column if not exists scope text not null default 'pessoal'
  check (scope in ('pessoal', 'equipe'));

comment on column public.graph_views.scope is
  'pessoal = só o dono; equipe = engineering.view lê, dono edita/exclui (criar de equipe exige engineering.manage).';

-- Unicidade de nome por escopo: pessoal continua única por dono; equipe é
-- única na equipe inteira (dois "Bloqueios do chassi" da equipe confundem).
drop index if exists public.graph_views_owner_name_unique;
create unique index if not exists graph_views_personal_name_unique
  on public.graph_views (owner_id, lower(name)) where scope = 'pessoal';
create unique index if not exists graph_views_team_name_unique
  on public.graph_views (lower(name)) where scope = 'equipe';
create index if not exists graph_views_scope_idx
  on public.graph_views (scope, created_at desc);

-- RLS: sessão nula negada explicitamente em toda policy (padrão da 0010).
alter table public.graph_views enable row level security;

drop policy if exists graph_views_all_own on public.graph_views;
drop policy if exists graph_views_select on public.graph_views;
create policy graph_views_select on public.graph_views
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      owner_id = auth.uid()
      or (scope = 'equipe' and public.has_permission('engineering.view'))
    )
  );

drop policy if exists graph_views_insert on public.graph_views;
create policy graph_views_insert on public.graph_views
  for insert to authenticated
  with check (
    auth.uid() is not null
    and owner_id = auth.uid()
    and (
      scope = 'pessoal'
      or public.has_permission('engineering.manage')
    )
  );

drop policy if exists graph_views_update on public.graph_views;
create policy graph_views_update on public.graph_views
  for update to authenticated
  using (auth.uid() is not null and owner_id = auth.uid())
  with check (
    auth.uid() is not null
    and owner_id = auth.uid()
    and (
      scope = 'pessoal'
      or public.has_permission('engineering.manage')
    )
  );

drop policy if exists graph_views_delete on public.graph_views;
create policy graph_views_delete on public.graph_views
  for delete to authenticated
  using (auth.uid() is not null and owner_id = auth.uid());

-- Posições da visualização: leitura acompanha a leitura da view (equipe
-- lê as posições da view de equipe); escrita continua só do dono.
alter table public.graph_node_positions enable row level security;

drop policy if exists graph_node_positions_all_own on public.graph_node_positions;
drop policy if exists graph_node_positions_select on public.graph_node_positions;
create policy graph_node_positions_select on public.graph_node_positions
  for select to authenticated
  using (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id
        and (
          v.owner_id = auth.uid()
          or (v.scope = 'equipe' and public.has_permission('engineering.view'))
        )
    )
  );

drop policy if exists graph_node_positions_write_own on public.graph_node_positions;
create policy graph_node_positions_write_own on public.graph_node_positions
  for all to authenticated
  using (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id and v.owner_id = auth.uid())
  )
  with check (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id and v.owner_id = auth.uid())
  );

-- Auditoria da visualização (quem criou/promoveu p/ equipe/excluiu).
drop trigger if exists audit_graph_views on public.graph_views;
create trigger audit_graph_views
  after insert or update or delete on public.graph_views
  for each row execute function public.log_audit();
