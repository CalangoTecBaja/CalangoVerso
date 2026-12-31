-- Calangoverso: 0082, quem mandou a coleta ve e baixa os
-- assinados de todos.
--
-- Pergunta de Marcelo (2026-12-31): quem manda um documento para
-- assinatura consegue ver e baixar as versoes assinadas de todos
-- depois que cada membro assina no Gov e anexa de volta. Para o
-- responsavel, o substituto e quem tem manage_all ja funcionava:
-- RLS de signature_files e do bucket liberam a leitura e a tela de
-- Coletas tem o botao por pessoa. A lacuna era quem cria a coleta
-- e indica outra pessoa como responsavel: a tela listava a coleta
-- pelo created_by, mas o servidor nao deixava ler coleta,
-- participantes nem arquivos, entao nada aparecia no modo real.
--
-- Esta migration da ao criador leitura da propria coleta:
-- coleta, participantes, assinaturas, arquivos, eventos e objeto
-- no bucket, para acompanhar quem baixou, quem subiu e baixar o
-- assinado de cada pessoa. Nao da comando: lembrar, prorrogar,
-- dispensar, anular e encerrar continuam do responsavel, do
-- substituto e de manage_all. Resposta de campo continua fora:
-- leitura auditada de respostas nao muda. Selo sozinho continua
-- sem ler nada.
--
-- Tambem entra a trilha do download do assinado: baixar a versao
-- assinada de alguem registra evento assinado_baixado com quem
-- baixou, sem conteudo do documento. A RPC confere a mesma regra
-- de leitura antes de registrar, e a tela so gera a URL assinada
-- depois do registro.
--
-- Aditiva e idempotente: funcao nova, policies recriadas com a
-- mesma regra mais o criador e RPC nova. Nenhuma tabela, coluna
-- ou dado e apagado ou convertido.

-- ---------------------------------------------------------------------
-- 1. Quem criou a coleta
-- ---------------------------------------------------------------------

create or replace function public.signature_is_creator(
  p_campaign_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.signature_campaigns c
    where c.id = p_campaign_id and c.created_by = p_user
  );
$$;

comment on function public.signature_is_creator(uuid, uuid) is
  'Quem criou a coleta (0082): le a coleta, os participantes e os '
  'arquivos assinados para acompanhar e baixar. Nao comanda a '
  'coleta nem le resposta de campo.';

revoke execute on function public.signature_is_creator(uuid, uuid)
  from public, anon;
grant execute on function public.signature_is_creator(uuid, uuid)
  to authenticated;

-- Leitura da coleta passa a incluir o criador. Comando nao muda:
-- signature_can_manage_campaign continua responsavel, substituto
-- e manage_all.
create or replace function public.signature_can_read_campaign(
  p_campaign_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.signature_actor_id() is not null
     and (public.signature_is_participant(p_campaign_id, auth.uid())
          or public.signature_is_responsible(p_campaign_id, auth.uid())
          or public.signature_is_creator(p_campaign_id, auth.uid())
          or public.has_permission('signatures.manage_all'));
$$;

-- ---------------------------------------------------------------------
-- 2. RLS de leitura com o criador
-- ---------------------------------------------------------------------

drop policy if exists signature_participants_select
  on public.signature_participants;
create policy signature_participants_select
  on public.signature_participants
  for select to authenticated
  using (member_id = auth.uid()
         or public.signature_can_manage_campaign(campaign_id)
         or public.signature_is_creator(campaign_id, auth.uid()));

drop policy if exists signature_signatures_select
  on public.signature_signatures;
create policy signature_signatures_select
  on public.signature_signatures
  for select to authenticated
  using (exists (
    select 1 from public.signature_participants sp
    where sp.id = participant_id
      and (sp.member_id = auth.uid()
           or public.signature_can_manage_campaign(sp.campaign_id)
           or public.signature_is_creator(
                sp.campaign_id, auth.uid()))));

drop policy if exists signature_files_select
  on public.signature_files;
create policy signature_files_select
  on public.signature_files
  for select to authenticated
  using (public.has_permission('signatures.export')
         or public.signature_can_manage_campaign(campaign_id)
         or public.signature_is_creator(campaign_id, auth.uid())
         or exists (
           select 1 from public.signature_participants sp
           where sp.id = participant_id
             and sp.member_id = auth.uid())
         or (kind in ('pdf_coletivo', 'externo', 'externo_assinado')
             and public.signature_is_participant(
                   campaign_id, auth.uid())));

drop policy if exists signature_events_select
  on public.signature_events;
create policy signature_events_select
  on public.signature_events
  for select to authenticated
  using ((campaign_id is not null
          and (public.signature_can_manage_campaign(campaign_id)
               or public.signature_is_creator(
                    campaign_id, auth.uid())))
         or (campaign_id is null
             and (actor_id = auth.uid()
                  or public.has_permission(
                       'signatures.manage_all')))
         or exists (
           select 1 from public.signature_participants sp
           where sp.id = participant_id
             and sp.member_id = auth.uid()));

-- Bucket: mesma regra da tabela de arquivos, com o criador.
drop policy if exists "assinaturas_select" on storage.objects;
create policy "assinaturas_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'assinaturas'
         and (exists (
                select 1 from public.signature_files f
                where f.storage_path = name
                  and (public.has_permission('signatures.export')
                       or public.signature_can_manage_campaign(
                            f.campaign_id)
                       or public.signature_is_creator(
                            f.campaign_id, auth.uid())
                       or exists (
                         select 1
                         from public.signature_participants sp
                         where sp.id = f.participant_id
                           and sp.member_id = auth.uid())
                       or (f.kind in ('pdf_coletivo', 'externo',
                                      'externo_assinado')
                           and public.signature_is_participant(
                                 f.campaign_id, auth.uid()))))
              or exists (
                select 1 from public.signature_campaigns c
                where c.external_file_path = name
                  and (public.signature_can_read_campaign(c.id)
                       or public.has_permission(
                            'signatures.export')))));

-- ---------------------------------------------------------------------
-- 3. Trilha do download do assinado
-- ---------------------------------------------------------------------
-- Registra quem baixou a versao assinada de quem, sem conteudo.
-- Vale para o assinado do Gov e para o externo assinado. Quem
-- pode baixar e quem ja pode ler o arquivo: dono da participacao,
-- responsavel, substituto, criador, manage_all e export.

create or replace function public.signature_log_signed_download(
  p_file_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_file public.signature_files%rowtype;
begin
  if v_actor is null then
    raise exception 'Assinaturas: conta nao ativa.';
  end if;
  select * into v_file from public.signature_files f
   where f.id = p_file_id;
  if not found
     or v_file.kind not in ('assinado_gov', 'externo_assinado') then
    raise exception 'Assinaturas: arquivo assinado nao encontrado '
      'para voce.';
  end if;
  if not (public.has_permission('signatures.export')
          or public.signature_can_manage_campaign(v_file.campaign_id)
          or public.signature_is_creator(v_file.campaign_id, v_actor)
          or exists (
            select 1 from public.signature_participants sp
            where sp.id = v_file.participant_id
              and sp.member_id = v_actor)) then
    raise exception 'Assinaturas: sem permissao para baixar este '
      'arquivo assinado.';
  end if;
  perform public.signature_log_event(
    v_file.campaign_id, v_file.participant_id, 'assinado_baixado',
    'Versao assinada baixada por quem conduz ou acompanha a '
    'coleta.');
  return v_file.id;
end;
$$;

comment on function public.signature_log_signed_download(uuid) is
  'Trilha do download da versao assinada (0082): confere a regra '
  'de leitura do arquivo e registra o evento assinado_baixado, '
  'sem conteudo do documento.';

revoke execute on function public.signature_log_signed_download(uuid)
  from public, anon;
grant execute on function public.signature_log_signed_download(uuid)
  to authenticated;
