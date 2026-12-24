-- Calangoverso — 0024: base de conhecimento do CalangoGPT (Fase 8).
--
-- Problema: ai_knowledge_chunks é um retrato gravado. Sem invalidação no
-- banco, despublicar um artigo / tirar um documento de "Aprovado" /
-- editar o texto deixava o trecho antigo legível por quem tem a
-- permissão gravada (RLS de 0013) e embeddável até alguém reindexar.
-- Quem não vê (mais) o documento não pode receber o trecho.
--
-- Esta migration é aditiva e não cria tabela/coluna/permissão nova:
-- 1. Guard de trecho reforçado (substitui a função da 0018 mantendo as
--    checagens dela): required_permission precisa ser EXATAMENTE a
--    permissão da fonte (artigo=knowledge.view,
--    documento=engineering.view, comunicado=announcements.view) — trecho
--    com permissão mais fraca ou nula é recusado — e a fonte precisa
--    estar PUBLICADA (artigo is_published, documento status 'Aprovado',
--    comunicado fora da categoria 'Rascunho CalangoGPT').
-- 2. Invalidação automática: editar/despublicar/excluir a fonte apaga os
--    trechos dela no ato (trigger security definer, pois quem despublica
--    pode não ter ai.manage_knowledge para apagar o retrato). Republicar
--    não recria trecho sozinho: a busca derivada já enxerga o publicado
--    na hora e o retrato converge na reindexação manual/automática da
--    aba Base indexada (plano por diferença em lib/cali.ts).
-- 3. Limpeza única dos trechos já órfãos/inválidos existentes (fonte
--    ausente, despublicada ou permissão divergente): são retrato
--    derivado, recriável pela reindexação — nenhum registro oficial é
--    apagado.
--
-- Rollback: dropar os triggers/funções de invalidação abaixo e restaurar
-- guard_ai_knowledge_chunk() da 0018 (texto integral naquela migration);
-- trechos apagados pela limpeza/invalidação voltam com uma reindexação
-- na aba Base indexada (ai.manage_knowledge).

-- ---------------------------------------------------------------------------
-- 1. Guard reforçado do trecho (0018 + publicação + permissão exata)
-- ---------------------------------------------------------------------------
create or replace function public.guard_ai_knowledge_chunk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_permission text;
begin
  v_expected_permission := case new.source_type
    when 'artigo' then 'knowledge.view'
    when 'documento' then 'engineering.view'
    when 'comunicado' then 'announcements.view'
    else null
  end;
  if v_expected_permission is null then
    raise exception 'Tipo de fonte de trecho desconhecido: %.',
      new.source_type;
  end if;
  if new.required_permission is distinct from v_expected_permission then
    raise exception
      'Trecho de % exige required_permission = % (permissão da fonte).',
      new.source_type, v_expected_permission;
  end if;
  if new.source_type = 'artigo' and not exists (
    select 1 from public.knowledge_articles a
     where a.id = new.source_id and a.is_published) then
    raise exception 'Fonte do trecho (artigo) não existe ou não está publicada.';
  end if;
  if new.source_type = 'documento' and not exists (
    select 1 from public.documents d
     where d.id = new.source_id and d.status = 'Aprovado') then
    raise exception 'Fonte do trecho (documento) não existe ou não está Aprovado.';
  end if;
  if new.source_type = 'comunicado' and not exists (
    select 1 from public.announcements an
     where an.id = new.source_id
       and an.category <> 'Rascunho CalangoGPT') then
    raise exception 'Fonte do trecho (comunicado) não existe ou é rascunho.';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists guard_ai_knowledge_chunks on public.ai_knowledge_chunks;
create trigger guard_ai_knowledge_chunks
  before insert or update on public.ai_knowledge_chunks
  for each row execute function public.guard_ai_knowledge_chunk();

-- ---------------------------------------------------------------------------
-- 2. Invalidação automática ao editar/despublicar/excluir a fonte
-- ---------------------------------------------------------------------------
create or replace function public.invalidate_ai_knowledge_chunks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source_type text := tg_argv[0];
begin
  -- Qualquer mudança relevante na fonte torna o retrato desatualizado;
  -- apagar é o lado seguro (a busca derivada continua correta na hora e
  -- o retrato é recriado na reindexação). DELETE idem.
  delete from public.ai_knowledge_chunks
   where source_type = v_source_type
     and source_id = old.id;
  return old;
end;
$$;

drop trigger if exists invalidate_ai_chunks_article on public.knowledge_articles;
create trigger invalidate_ai_chunks_article
  after update of title, body, category, subsystem_id, is_published
     or delete on public.knowledge_articles
  for each row execute function public.invalidate_ai_knowledge_chunks('artigo');

drop trigger if exists invalidate_ai_chunks_document on public.documents;
create trigger invalidate_ai_chunks_document
  after update of title, doc_type, subsystem_id, version, status, notes
     or delete on public.documents
  for each row execute function public.invalidate_ai_knowledge_chunks('documento');

drop trigger if exists invalidate_ai_chunks_announcement on public.announcements;
create trigger invalidate_ai_chunks_announcement
  after update of title, body, category
     or delete on public.announcements
  for each row execute function public.invalidate_ai_knowledge_chunks('comunicado');

-- ---------------------------------------------------------------------------
-- 3. Limpeza única de trechos órfãos/inválidos já gravados
-- ---------------------------------------------------------------------------
delete from public.ai_knowledge_chunks c
 where (c.source_type = 'artigo' and (
          c.required_permission is distinct from 'knowledge.view'
          or not exists (select 1 from public.knowledge_articles a
                          where a.id = c.source_id and a.is_published)))
    or (c.source_type = 'documento' and (
          c.required_permission is distinct from 'engineering.view'
          or not exists (select 1 from public.documents d
                          where d.id = c.source_id and d.status = 'Aprovado')))
    or (c.source_type = 'comunicado' and (
          c.required_permission is distinct from 'announcements.view'
          or not exists (select 1 from public.announcements an
                          where an.id = c.source_id
                            and an.category <> 'Rascunho CalangoGPT')));

comment on function public.invalidate_ai_knowledge_chunks() is
  'Apaga os trechos RAG da fonte editada/despublicada/excluída (0024): '
  'quem não vê mais o documento não recebe o trecho; retrato recriável '
  'pela reindexação da aba Base indexada.';
comment on function public.guard_ai_knowledge_chunk() is
  'Trecho RAG só de fonte publicada e com required_permission exata da '
  'fonte (0024, reforça a 0018).';
