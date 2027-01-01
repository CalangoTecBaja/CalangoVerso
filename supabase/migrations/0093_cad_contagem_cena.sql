-- 0093: contagem da cena do modelo CAD persistida no registro.
-- A aba Modelo CAD conta as pecas ao abrir o arquivo no navegador,
-- mas essa contagem vivia so na tela: o CalangoGPT lia apenas as
-- pecas associadas a registros e respondia zero como se fosse o
-- total do modelo. Agora a contagem da cena, a identificacao e a
-- caixa envolvente gravam em cad_models quando quem tem
-- engineering.manage abre a previa ou envia o modelo, e a leitura
-- distingue total da cena de pecas associadas. Aditiva e
-- idempotente: colunas novas anulaveis, sem apagar nem converter
-- registro existente. Modelo ainda nao contado segue null e a tela
-- e o assistente declaram a falta, nunca zero inventado.

alter table public.cad_models
  add column if not exists part_count integer,
  add column if not exists parts_named integer,
  add column if not exists parts_generic integer,
  add column if not exists parts_unnamed integer,
  add column if not exists bbox_width numeric,
  add column if not exists bbox_height numeric,
  add column if not exists bbox_length numeric,
  add column if not exists scene_counted_at timestamptz;

comment on column public.cad_models.part_count is
  '0093: pecas na cena do arquivo, contadas no navegador ao abrir a previa. Null = ainda nao contado.';
comment on column public.cad_models.parts_named is
  '0093: pecas da cena com nome util no arquivo.';
comment on column public.cad_models.parts_generic is
  '0093: pecas da cena com nome generico no arquivo.';
comment on column public.cad_models.parts_unnamed is
  '0093: pecas da cena sem nome no arquivo.';
comment on column public.cad_models.bbox_width is
  '0093: largura da caixa envolvente nos numeros originais do arquivo, na unidade declarada em unit.';
comment on column public.cad_models.bbox_height is
  '0093: altura da caixa envolvente nos numeros originais do arquivo, na unidade declarada em unit.';
comment on column public.cad_models.bbox_length is
  '0093: comprimento da caixa envolvente nos numeros originais do arquivo, na unidade declarada em unit.';
comment on column public.cad_models.scene_counted_at is
  '0093: quando a contagem da cena foi gravada pela previa.';

-- Contagem negativa nao existe: a trava vale para escrita direta
-- tambem, nao so para a tela.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'cad_models_scene_counts_nonnegative'
      and conrelid = 'public.cad_models'::regclass
  ) then
    alter table public.cad_models
      add constraint cad_models_scene_counts_nonnegative
      check (
        (part_count is null or part_count >= 0)
        and (parts_named is null or parts_named >= 0)
        and (parts_generic is null or parts_generic >= 0)
        and (parts_unnamed is null or parts_unnamed >= 0)
        and (bbox_width is null or bbox_width >= 0)
        and (bbox_height is null or bbox_height >= 0)
        and (bbox_length is null or bbox_length >= 0)
      );
  end if;
end
$$;
