-- PT1 + modelo comum de página de subsistema (2026-12-25).
--
-- O site antigo de Powertrain vira acervo estruturado sem migration de
-- conteúdo inventado: esta migration só abre os campos que a página
-- comum precisa e semeia o documento oficial do regulamento e os
-- fornecedores levantados na página Lojas, ligados ao Powertrain.
-- Ficha técnica e biblioteca vivem como acervo a confirmar na
-- interface (lib/subsystem-pages.ts) até o gerente validar e virar
-- artigo publicado; livro comercial é só referência, nenhum arquivo
-- de livro entra no banco nem no repositório público.
--
-- Aditiva e idempotente. Rodar antes do deploy do código PT1.

alter table public.documents
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://');

alter table public.knowledge_articles
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://');

alter table public.suppliers
  add column if not exists subsystem_id uuid
    references public.subsystems (id) on delete set null,
  add column if not exists website_url text
    check (website_url is null or website_url ~ '^https://'),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists suppliers_subsystem_idx
  on public.suppliers (subsystem_id) where subsystem_id is not null;

comment on column public.documents.external_url is
  'Link externo oficial ou de acervo do documento (PT1).';
comment on column public.knowledge_articles.external_url is
  'Link externo do índice da biblioteca do subsistema (PT1).';
comment on column public.suppliers.subsystem_id is
  'Subsistema que recomenda o fornecedor (PT1). Nulo é fornecedor geral.';

-- Regulamento oficial como documento da equipe, leitura livre pela
-- permissão de documentos vigente e citado pela base do CalangoGPT
-- quando indexado. Idempotente pelo título e pela versão.
insert into public.documents (
  title, doc_type, version, status, external_url, notes
)
select
  'Regulamento Administrativo e Técnico Baja SAE Brasil',
  'Regulamento',
  'emenda 06/2025',
  'Aprovado',
  'https://arquivos.saebrasil.org.br/2025/Baja%20Nacional/RATBSB_emenda_06.pdf',
  'Documento oficial vigente levantado no acervo de Powertrain. Conferir a cada emenda nova e atualizar versão e link.'
where not exists (
  select 1 from public.documents d
  where d.title = 'Regulamento Administrativo e Técnico Baja SAE Brasil'
    and d.version = 'emenda 06/2025'
);

-- Fornecedores da página Lojas do site antigo, ligados ao Powertrain.
-- Sem contato, site ou preço inventados: só nome e segmento levantados.
insert into public.suppliers (name, segment, subsystem_id, notes)
select v.name, v.segment, s.id,
  'Levantado na página Lojas do site antigo de Powertrain. Confirmar contato e condições antes de comprar.'
from public.subsystems s
cross join (values
  ('Universitária', 'Impressões'),
  ('Casa da cópia', 'Impressões'),
  ('Wagner parafusos', 'Parafusos'),
  ('CBP parafusos', 'Parafusos'),
  ('Robshow', 'Rolamentos e retentores'),
  ('Cobra rolamentos', 'Rolamentos e retentores'),
  ('BME Retentores', 'Rolamentos e retentores'),
  ('Lumo', 'Tarugos, chapas e blocos'),
  ('H Metais', 'Tarugos, chapas e blocos'),
  ('Distak ferro', 'Tarugos, chapas e blocos'),
  ('Bahia Ferro', 'Tarugos, chapas e blocos'),
  ('Mundo dos retentores', 'Anel travante'),
  ('Talbike', 'Cabo de embreagem de bicicleta, corrugado e conexões'),
  ('Casa eloy', 'Trava capa CVT'),
  ('Fimac soluções', 'Mangueira de combustível'),
  ('Mille autopeças', 'Anilha de borracha para vedação de mangueira')
) as v(name, segment)
where s.slug = 'powertrain'
  and not exists (
    select 1 from public.suppliers existing
    where existing.subsystem_id = s.id
      and lower(existing.name) = lower(v.name)
  );
