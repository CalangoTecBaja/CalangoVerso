-- Calangoverso: 0044, catálogo fixo das provas da competição
-- (2026-12-25). Marcelo definiu as sete provas, nesta ordem:
-- Aceleração, Velocidade máxima, Tração, Manobrabilidade, Suspensão,
-- Super Prime e Enduro. Cada uma tem colocação própria por
-- participação, além da colocação geral da competição, que continua
-- na participação (competition_entries.overall_position) e nunca
-- vira prova.
--
-- Aditiva e idempotente. Aplicar depois da 0043, antes do deploy da
-- interface das sete provas. Não apaga dado, não cria permissão nova
-- e não muda a matriz: leitura e escrita seguem as policies da 0040.
-- Fora da cerca H3, como competições e protótipos já eram.
-- SCHEMA_MIGRATION continua 0043 até Marcelo aplicar e confirmar.
--
-- Desenho:
-- * event_key guarda a chave do catálogo (lib/provas-competicao.ts);
--   event_name continua existindo e passa a guardar o nome canônico
--   nas linhas do catálogo. Registro fora do catálogo (Projeto,
--   Custo, Geral antigo) fica com event_key nulo e nome intacto:
--   preservado, nunca apagado nem contado como prova.
-- * Nome equivalente já cadastrado manualmente (sem acento, caixa
--   diferente, "Velocidade", "Endurance", "Superprime" e afins) é
--   migrado para a chave e para o nome canônico, sem duplicar.
-- * Se a mesma participação tiver dois registros equivalentes da
--   mesma prova, só o mais completo recebe a chave (colocação,
--   pontos e medida pesam, depois o mais antigo). O outro fica
--   preservado sem chave, visível na tela como duplicado a conferir;
--   excluir é decisão de quem cadastra, nunca desta migration.
-- * Índice único parcial garante uma linha do catálogo por prova e
--   participação daqui em diante.

-- ---------------------------------------------------------------------------
-- 1. Coluna da chave do catálogo
-- ---------------------------------------------------------------------------
alter table public.competition_results
  add column if not exists event_key text;

comment on column public.competition_results.event_key is
  'Chave do catálogo fixo das sete provas (0044): aceleracao, '
  'velocidade-maxima, tracao, manobrabilidade, suspensao, '
  'super-prime, enduro. Nulo = registro fora do catálogo preservado. '
  'Colocação geral mora em competition_entries.overall_position.';

-- ---------------------------------------------------------------------------
-- 2. Migração dos nomes equivalentes já cadastrados
--    Normalização igual à de lib/provas-competicao.ts: minúsculo, sem
--    acento, só letras e números separados por espaço. unaccent não é
--    extensão garantida; translate cobre o português do cadastro.
-- ---------------------------------------------------------------------------
with normalized as (
  select
    r.id,
    r.entry_id,
    r.position,
    r.points,
    r.measure,
    r.measure_value,
    r.created_at,
    trim(regexp_replace(
      translate(lower(r.event_name),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9]+', ' ', 'g')) as folded
  from public.competition_results r
  where r.event_key is null
),
mapped as (
  select
    n.*,
    case n.folded
      when 'aceleracao' then 'aceleracao'
      when 'prova de aceleracao' then 'aceleracao'
      when 'arrancada' then 'aceleracao'
      when 'velocidade maxima' then 'velocidade-maxima'
      when 'velocidade' then 'velocidade-maxima'
      when 'prova de velocidade' then 'velocidade-maxima'
      when 'velocidade final' then 'velocidade-maxima'
      when 'tracao' then 'tracao'
      when 'prova de tracao' then 'tracao'
      when 'puxada' then 'tracao'
      when 'traction' then 'tracao'
      when 'manobrabilidade' then 'manobrabilidade'
      when 'prova de manobrabilidade' then 'manobrabilidade'
      when 'maneuverability' then 'manobrabilidade'
      when 'suspensao' then 'suspensao'
      when 'prova de suspensao' then 'suspensao'
      when 'suspensao e direcao' then 'suspensao'
      when 'suspension' then 'suspensao'
      when 'super prime' then 'super-prime'
      when 'superprime' then 'super-prime'
      when 'super prime baja' then 'super-prime'
      when 'enduro' then 'enduro'
      when 'endurance' then 'enduro'
      when 'prova de enduro' then 'enduro'
      when 'resistencia' then 'enduro'
      else null
    end as mapped_key
  from normalized n
),
ranked as (
  select
    m.id,
    m.mapped_key,
    row_number() over (
      partition by m.entry_id, m.mapped_key
      order by
        (case when m.position is not null then 4 else 0 end
         + case when m.points is not null then 2 else 0 end
         + case when m.measure is not null
                  or m.measure_value is not null then 1 else 0 end) desc,
        m.created_at asc,
        m.id asc
    ) as rn,
    exists (
      select 1 from public.competition_results existing
      where existing.entry_id = m.entry_id
        and existing.event_key = m.mapped_key
    ) as already_keyed
  from mapped m
  where m.mapped_key is not null
)
update public.competition_results r
set
  event_key = ranked.mapped_key,
  event_name = case ranked.mapped_key
    when 'aceleracao' then 'Aceleração'
    when 'velocidade-maxima' then 'Velocidade máxima'
    when 'tracao' then 'Tração'
    when 'manobrabilidade' then 'Manobrabilidade'
    when 'suspensao' then 'Suspensão'
    when 'super-prime' then 'Super Prime'
    when 'enduro' then 'Enduro'
  end,
  event_kind = 'Dinâmica'
from ranked
where r.id = ranked.id
  and ranked.rn = 1
  and not ranked.already_keyed;

-- ---------------------------------------------------------------------------
-- 3. Trava do catálogo: chave conhecida e uma por prova e participação
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'competition_results_event_key_check'
      and conrelid = 'public.competition_results'::regclass
  ) then
    alter table public.competition_results
      add constraint competition_results_event_key_check
      check (event_key is null or event_key in (
        'aceleracao', 'velocidade-maxima', 'tracao',
        'manobrabilidade', 'suspensao', 'super-prime', 'enduro'));
  end if;
end $$;

create unique index if not exists competition_results_entry_event_key_unique
  on public.competition_results (entry_id, event_key)
  where event_key is not null;

comment on index public.competition_results_entry_event_key_unique is
  'Uma linha do catálogo por prova e participação (0044). Registro '
  'fora do catálogo ou duplicado equivalente preservado fica sem '
  'chave e fora deste índice.';

-- Rollback (volta ao nome livre da 0040; os nomes canônicos gravados
-- no passo 2 permanecem, porque são o mesmo nome da prova):
--   drop index public.competition_results_entry_event_key_unique;
--   alter table public.competition_results
--     drop constraint competition_results_event_key_check;
--   alter table public.competition_results drop column event_key;
