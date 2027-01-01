-- 0086: a própria pessoa ajusta a data e o ano de ingresso na
-- própria ficha. Ingresso é fato da história da pessoa, não cargo:
-- quem entrou sabe quando entrou e não precisa da Capitania para
-- corrigir. Cargo, subsistema principal, situação, e-mail e função
-- Piloto continuam com a mesma cerca de antes, e ingresso de
-- terceiro continua só com members.manage ou Recursos Humanos em
-- ficha alheia. Aditiva e idempotente: só redefine a guarda do
-- perfil, sem tabela nem coluna nova.

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if coalesce(current_setting('app.governance_rpc', true), '') <> 'on'
     and not public.has_permission('members.manage') then
    if public.actor_in_nucleo('recursos-humanos')
       and old.id <> auth.uid() then
      -- RH em ficha de terceiro: institucional sim, identidade e
      -- status não.
      if new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.status is distinct from old.status then
        raise exception 'Recursos Humanos edita a ficha institucional, mas não e-mail nem status do membro. Arquivar é decisão da Capitania ou da Vice-capitania.';
      end if;
    elsif new.email is distinct from old.email
       or new.id is distinct from old.id
       or ((new.entry_date is distinct from old.entry_date
            or new.entry_season_id is distinct from old.entry_season_id)
           and old.id <> auth.uid())
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado')
       or (new.status is distinct from old.status
           and old.id <> auth.uid()) then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
