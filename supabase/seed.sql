-- Calangoverso — SEED DE DEMONSTRAÇÃO (opcional, fora da sequência principal).
-- ATENÇÃO: tudo aqui é fictício e marcado [DEMO]. NÃO rode em produção como se
-- fosse dado oficial; serve para testar telas num projeto Supabase descartável.
-- Pré-requisito: migrations 0001–0009 aplicadas (cronograma usa a 0006; RIC usa a 0007;
-- comentários/checklist/links de tarefa usam a 0009). Não cria usuários: cadastre-se
-- pelo app, promova-se a administrador (README) e só então os dados aparecem
-- (RLS exige permissão).

insert into public.prototypes (name, status, description)
select 'Protótipo 4x4 — em construção [DEMO]', 'Em construção',
       'Registro de demonstração derivado do site institucional: próximo protótipo é o primeiro 4x4, em construção.'
where not exists (select 1 from public.prototypes where name like '%[DEMO]%');

insert into public.announcements (title, body, category, audience, is_pinned)
select 'Bem-vindo ao Calangoverso [DEMO]',
       'Ambiente de teste com dados fictícios marcados [DEMO]. Sete times. Um carro. Uma plataforma.',
       'Geral', 'Toda a equipe', true
where not exists (select 1 from public.announcements where title like '%[DEMO]%');

insert into public.inventory_items (name, sku, category, unit, quantity, min_quantity, location)
select 'Parafuso sextavado M8 [DEMO]', 'DEMO-FIX-001', 'Fixadores', 'un', 0, 40, 'Gaveta A1 [DEMO]'
where not exists (select 1 from public.inventory_items where sku = 'DEMO-FIX-001');
-- Saldo inicial entra por movimentação de verdade (histórico), não por update:
-- depois de virar administrador, use a tela de Estoque → Movimentar → Entrada.

insert into public.knowledge_articles (title, body, category)
select 'Como registrar retirada de estoque [DEMO]',
       'Abra Estoque, encontre o item, clique em Movimentar e escolha Retirada. O sistema impede saldo negativo e registra responsável, data e hora.',
       'Procedimentos'
where not exists (select 1 from public.knowledge_articles where title like '%[DEMO]%');

-- --- Cronograma (migration 0006): cores, marco, dependência, ideias, lembrete
-- Pré-requisito adicional: migration 0006 aplicada. Datas RELATIVAS (now() +
-- intervalo) de propósito: nenhum prazo oficial é inventado aqui.
update public.subsystems set color = case slug
    when 'powertrain' then '#F97316'
    when 'suspensao-direcao' then '#3B82F6'
    when 'freios' then '#EC4899'
    when 'eletronica' then '#06B6D4'
    when 'estrutura' then '#22C55E'
    when 'calculo-estrutural' then '#A855F7'
    when 'gestao' then '#FFCC00'
    else color
  end
where color is null;

insert into public.tasks (title, subsystem_id, status, priority, starts_at, due_at, is_milestone)
select 'Marco: chassi liberado para montagem [DEMO]', s.id, 'a_fazer', 'critica',
       now() + interval '4 days', now() + interval '9 days', true
from public.subsystems s
where s.slug = 'estrutura'
  and not exists (select 1 from public.tasks where title like 'Marco:%[DEMO]%');

-- Dependente cruzado: Freios espera o marco da Estrutura (bloqueado até lá).
insert into public.tasks (title, subsystem_id, status, priority, starts_at, due_at, depends_on_ids)
select 'Montar pinças e linhas de freio no chassi [DEMO]', s.id, 'a_fazer', 'alta',
       now() + interval '10 days', now() + interval '16 days',
       array[(select id from public.tasks where title like 'Marco:%[DEMO]%' limit 1)]
from public.subsystems s
where s.slug = 'freios'
  and exists (select 1 from public.tasks where title like 'Marco:%[DEMO]%')
  and not exists (
    select 1 from public.tasks where title like 'Montar pinças%[DEMO]%');

-- --- RIC (migration 0007): uma ideia [DEMO] em cada status, datas relativas.
-- O Nº do RIC vem da sequence (não informar). A última está gravada
-- 'em_espera' há 45 dias de propósito: aparece como "Velha" derivada
-- (regra dos 30 dias). Pré-requisito adicional: migration 0007 aplicada.
insert into public.ideas
  (title, description, subsystem_id, status, author_name, author_role, waiting_since, created_at)
select 'Checklist de inspeção técnica no celular [DEMO]',
       'Transformar o checklist pré-competição em formulário rápido com foto por item.',
       s.id, 'em_espera', 'Capitania Demo', 'capitao',
       now() - interval '3 days', now() - interval '3 days'
from public.subsystems s
where s.slug = 'gestao'
  and not exists (select 1 from public.ideas
                  where title = 'Checklist de inspeção técnica no celular [DEMO]');

insert into public.ideas
  (title, description, subsystem_id, status, author_name, author_role,
   adopter_name, adopter_role, adopted_at, waiting_since, created_at)
select 'Bancada de teste de freios com registro digital [DEMO]',
       'Registrar pressão e temperatura de cada teste na base de conhecimento.',
       s.id, 'desenvolvimento', 'Membro Demo', 'membro',
       'Líder Demo', 'lider', now() - interval '6 days',
       now() - interval '10 days', now() - interval '10 days'
from public.subsystems s
where s.slug = 'freios'
  and not exists (select 1 from public.ideas
                  where title = 'Bancada de teste de freios com registro digital [DEMO]');

insert into public.ideas
  (title, description, subsystem_id, status, author_name, author_role,
   adopter_name, adopter_role, adopted_at, waiting_since, created_at)
select 'Simulador simples de relação do CVT [DEMO]',
       'Ferramenta interna para comparar relações antes de comprar polias.',
       s.id, 'execucao', 'Gerente Demo', 'gerente',
       'Gerente Demo', 'gerente', now() - interval '14 days',
       now() - interval '20 days', now() - interval '20 days'
from public.subsystems s
where s.slug = 'powertrain'
  and not exists (select 1 from public.ideas
                  where title = 'Simulador simples de relação do CVT [DEMO]');

insert into public.ideas
  (title, description, subsystem_id, status, author_name, author_role,
   adopter_name, adopter_role, adopted_at, waiting_since, created_at)
select 'Quadro de ferramentas com sombra pintada [DEMO]',
       'Silhueta de cada ferramenta no painel para conferir devolução no fim do turno.',
       s.id, 'implementada', 'Líder Demo', 'lider',
       'Membro Demo', 'membro', now() - interval '70 days',
       now() - interval '80 days', now() - interval '80 days'
from public.subsystems s
where s.slug = 'estrutura'
  and not exists (select 1 from public.ideas
                  where title = 'Quadro de ferramentas com sombra pintada [DEMO]');

insert into public.ideas
  (title, description, subsystem_id, status, author_name, author_role, waiting_since, created_at)
select 'Etiquetas QR nas caixas de parafusos [DEMO]',
       'Exemplo da regra dos 30 dias: em espera há mais de 30 dias, aparece como Velha.',
       s.id, 'em_espera', 'Trainee Demo', 'trainee',
       now() - interval '45 days', now() - interval '45 days'
from public.subsystems s
where s.slug = 'eletronica'
  and not exists (select 1 from public.ideas
                  where title = 'Etiquetas QR nas caixas de parafusos [DEMO]');

insert into public.reminders (title, due_at, is_done)
select 'Revisar documentos da próxima competição [DEMO]', now() + interval '12 days', false
where not exists (select 1 from public.reminders where title like '%[DEMO]%');

-- --- Projetos P1+P2 (migration 0009): comentário, checklist e link [DEMO]
-- na tarefa-marco do cronograma. Autor nulo de propósito (seed não cria
-- usuários); na tela aparece como "—". Pré-requisito: migration 0009.
insert into public.task_comments (task_id, body)
select t.id, 'Freios aguardando este marco para montar pinças e linhas [DEMO].'
from public.tasks t
where t.title like 'Marco:%[DEMO]%'
  and not exists (select 1 from public.task_comments c where c.body like '%[DEMO]%');

insert into public.task_checklist_items (task_id, title, is_done, sort_order)
select t.id, 'Conferir esquadro do chassi [DEMO]', true, 0
from public.tasks t
where t.title like 'Marco:%[DEMO]%'
  and not exists (select 1 from public.task_checklist_items i
                  where i.title = 'Conferir esquadro do chassi [DEMO]');

insert into public.task_checklist_items (task_id, title, is_done, sort_order)
select t.id, 'Registrar foto do chassi liberado [DEMO]', false, 1
from public.tasks t
where t.title like 'Marco:%[DEMO]%'
  and not exists (select 1 from public.task_checklist_items i
                  where i.title = 'Registrar foto do chassi liberado [DEMO]');

insert into public.task_links (task_id, label, url)
select t.id, 'Foto do chassi [DEMO]', 'https://example.com/calangoverso-demo/chassi'
from public.tasks t
where t.title like 'Marco:%[DEMO]%'
  and not exists (select 1 from public.task_links l
                  where l.label = 'Foto do chassi [DEMO]');
