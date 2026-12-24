-- Calangoverso — remoção do seed [DEMO] no banco (R2)
-- Uso: SOMENTE se o supabase/seed.sql foi rodado num banco que vai virar
-- oficial. Primeiro rode a PRÉVIA (selects), confira as contagens, e só
-- então rode os deletes. Apaga apenas linhas marcadas [DEMO]/DEMO-;
-- registro real sem marca não é tocado. Faça backup antes (Supabase >
-- Database > Backups, ou pg_dump) — delete não tem desfazer.

-- ===== PRÉVIA (somente leitura) =====
select 'prototypes' t, count(*) from public.prototypes where name like '%[DEMO]%'
union all select 'announcements', count(*) from public.announcements where title like '%[DEMO]%'
union all select 'inventory_items', count(*) from public.inventory_items where sku like 'DEMO-%' or name like '%[DEMO]%'
union all select 'knowledge_articles', count(*) from public.knowledge_articles where title like '%[DEMO]%';

-- ===== REMOÇÃO (rode só depois de conferir a prévia e o backup) =====
-- begin;
-- delete from public.prototypes where name like '%[DEMO]%';
-- delete from public.announcements where title like '%[DEMO]%';
-- delete from public.inventory_items where sku like 'DEMO-%' or name like '%[DEMO]%';
-- delete from public.knowledge_articles where title like '%[DEMO]%';
-- commit;
-- Depois, repita a prévia: esperado 0 em todas.
