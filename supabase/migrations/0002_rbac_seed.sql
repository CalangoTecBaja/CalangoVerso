-- Calangoverso — 0002: cargos, permissões e matriz cargo→permissão.
-- GERADO a partir de lib/permissions.ts (mesma matriz da UI); se mudar um,
-- mude o outro. Aplicada no banco por RLS (0004), não só na interface.
insert into public.roles (slug, label) values
  ('administrador', 'Administrador'),
  ('capitania', 'Capitania'),
  ('gerente', 'Gerente'),
  ('lider_subsistema', 'Líder de subsistema'),
  ('membro', 'Membro'),
  ('piloto', 'Piloto'),
  ('orientador', 'Orientador'),
  ('conselheiro', 'Conselheiro'),
  ('trainee', 'Trainee')
on conflict (slug) do nothing;

insert into public.permissions (slug, label) values
  ('dashboard.view', 'dashboard.view'),
  ('announcements.view', 'announcements.view'),
  ('announcements.manage', 'announcements.manage'),
  ('calendar.view', 'calendar.view'),
  ('calendar.manage', 'calendar.manage'),
  ('prototypes.view', 'prototypes.view'),
  ('prototypes.manage', 'prototypes.manage'),
  ('subsystems.view', 'subsystems.view'),
  ('subsystems.manage', 'subsystems.manage'),
  ('projects.view', 'projects.view'),
  ('projects.manage', 'projects.manage'),
  ('tasks.manage', 'tasks.manage'),
  ('engineering.view', 'engineering.view'),
  ('engineering.manage', 'engineering.manage'),
  ('quality.view', 'quality.view'),
  ('quality.manage', 'quality.manage'),
  ('workshop.view', 'workshop.view'),
  ('workshop.manage', 'workshop.manage'),
  ('inventory.view', 'inventory.view'),
  ('inventory.move', 'inventory.move'),
  ('inventory.manage', 'inventory.manage'),
  ('inventory.adjust', 'inventory.adjust'),
  ('tools.view', 'tools.view'),
  ('tools.manage', 'tools.manage'),
  ('purchases.view', 'purchases.view'),
  ('purchases.request', 'purchases.request'),
  ('purchases.approve', 'purchases.approve'),
  ('finance.view', 'finance.view'),
  ('finance.manage', 'finance.manage'),
  ('sponsors.view', 'sponsors.view'),
  ('sponsors.manage', 'sponsors.manage'),
  ('members.view', 'members.view'),
  ('members.manage', 'members.manage'),
  ('drivers.view', 'drivers.view'),
  ('drivers.manage', 'drivers.manage'),
  ('recruitment.view', 'recruitment.view'),
  ('recruitment.manage', 'recruitment.manage'),
  ('competitions.view', 'competitions.view'),
  ('competitions.manage', 'competitions.manage'),
  ('knowledge.view', 'knowledge.view'),
  ('knowledge.manage', 'knowledge.manage'),
  ('reports.view', 'reports.view'),
  ('settings.manage', 'settings.manage'),
  ('admin.access', 'admin.access')
on conflict (slug) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'administrador' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'settings.manage', 'admin.access')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'settings.manage')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'gerente' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'prototypes.manage', 'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.manage', 'recruitment.view', 'recruitment.manage', 'competitions.manage', 'knowledge.manage', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'lider_subsistema' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view', 'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'membro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'piloto' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'tasks.manage', 'drivers.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'orientador' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'reports.view', 'finance.view', 'sponsors.view', 'purchases.view', 'recruitment.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'conselheiro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'trainee' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'members.view', 'knowledge.view', 'competitions.view')
on conflict do nothing;

-- Estrutura inicial: sete subsistemas configuráveis (nomes do spec; a equipe
-- ajusta para os nomes oficiais) e uma temporada corrente editável.
insert into public.subsystems (name, slug, sort_order) values
  ('Estrutura', 'estrutura', 0),
  ('Freios', 'freios', 1),
  ('Suspensão e direção', 'suspensao-direcao', 2),
  ('Powertrain', 'powertrain', 3),
  ('Eletrônica', 'eletronica', 4),
  ('Ergonomia', 'ergonomia', 5),
  ('Gestão', 'gestao', 6)
on conflict (slug) do nothing;

insert into public.seasons (name, year, is_current)
select 'Temporada ' || extract(year from now())::int, extract(year from now())::int, true
where not exists (select 1 from public.seasons);
