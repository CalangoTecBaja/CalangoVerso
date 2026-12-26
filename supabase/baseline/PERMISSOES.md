# Matriz de permissões auditada (gerado por scripts/audit-permissions.mjs)

Total: **63 permissões × 7 cargos**
(capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee).

- Permissões que TODOS os cargos têm (não diferenciam ninguém): dashboard.view, announcements.view, calendar.view, prototypes.view, subsystems.view, projects.view, members.view, members.view_directory, competitions.view, knowledge.view, ai.use, ai.use_internal_tools
- Permissões que NENHUM cargo tem (derivam do selo técnico de Administrador, system_admins): settings.manage, admin.access
- Sem uso no código nem no SQL: nenhuma
- Só no SQL/RLS (sem checagem no app): sponsors.view, settings.manage

| Permissão | Cargos | Quem tem | Usos no app | Usos no SQL |
|---|---|---|---|---|
| dashboard.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 24 | 22 |
| announcements.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 13 | 22 |
| announcements.manage | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 5 | 14 |
| calendar.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 16 | 21 |
| calendar.manage | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 5 | 19 |
| prototypes.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 13 | 33 |
| prototypes.manage | 3/7 | capitania, vice-capitania, gerente | 9 | 28 |
| subsystems.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 16 | 20 |
| subsystems.manage | 3/7 | capitania, vice-capitania, gerente | 3 | 12 |
| projects.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 54 | 32 |
| projects.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 7 | 12 |
| tasks.manage | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, membro | 12 | 44 |
| engineering.view | 6/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador | 28 | 40 |
| engineering.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 9 | 49 |
| quality.view | 6/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador | 6 | 20 |
| quality.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 3 | 14 |
| workshop.view | 6/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador | 1 | 17 |
| workshop.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 2 | 11 |
| inventory.view | 6/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador | 16 | 22 |
| inventory.move | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, membro | 4 | 28 |
| inventory.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 3 | 19 |
| inventory.adjust | 3/7 | capitania, vice-capitania, gerente | 4 | 11 |
| tools.view | 6/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador | 2 | 17 |
| tools.manage | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 2 | 11 |
| purchases.view | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 14 | 18 |
| purchases.request | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, membro | 14 | 18 |
| purchases.approve | 3/7 | capitania, vice-capitania, gerente | 20 | 23 |
| finance.view | 3/7 | capitania, vice-capitania, orientador | 17 | 17 |
| finance.manage | 2/7 | capitania, vice-capitania | 3 | 12 |
| sponsors.view | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 0 | 14 |
| sponsors.manage | 3/7 | capitania, vice-capitania, gerente | 3 | 19 |
| members.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 1 | 87 |
| members.manage | 2/7 | capitania, vice-capitania | 20 | 63 |
| members.approve | 2/7 | capitania, vice-capitania | 14 | 38 |
| members.view_directory | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 21 | 22 |
| members.view_personal_data | 3/7 | capitania, vice-capitania, gerente | 2 | 11 |
| members.edit_personal_data | 3/7 | capitania, vice-capitania, gerente | 2 | 11 |
| members.view_health_data | 3/7 | capitania, vice-capitania, orientador | 7 | 13 |
| members.edit_health_data | 1/7 | capitania | 2 | 8 |
| members.view_emergency_contacts | 3/7 | capitania, vice-capitania, orientador | 7 | 13 |
| members.edit_emergency_contacts | 1/7 | capitania | 2 | 8 |
| members.export_sensitive_data | 1/7 | capitania | 2 | 7 |
| members.view_access_logs | 2/7 | capitania, vice-capitania | 3 | 8 |
| drivers.view | 3/7 | capitania, vice-capitania, orientador | 6 | 13 |
| drivers.manage | 2/7 | capitania, vice-capitania | 2 | 13 |
| recruitment.view | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 5 | 14 |
| recruitment.manage | 3/7 | capitania, vice-capitania, gerente | 2 | 10 |
| competitions.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 17 | 40 |
| competitions.manage | 3/7 | capitania, vice-capitania, gerente | 13 | 49 |
| knowledge.view | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 12 | 22 |
| knowledge.manage | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, membro | 6 | 23 |
| reports.view | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, orientador | 3 | 13 |
| settings.manage | 0/7 | — (selo técnico) | 0 | 11 |
| admin.access | 0/7 | — (selo técnico) | 9 | 36 |
| ai.use | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 17 | 50 |
| ai.use_internal_tools | 7/7 | capitania, vice-capitania, gerente, lider_subsistema, membro, orientador, trainee | 6 | 9 |
| ai.use_external_search | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 5 | 6 |
| ai.execute_actions | 5/7 | capitania, vice-capitania, gerente, lider_subsistema, membro | 7 | 11 |
| ai.manage_knowledge | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 4 | 11 |
| ai.approve_memories | 4/7 | capitania, vice-capitania, gerente, lider_subsistema | 6 | 34 |
| ai.manage_models | 1/7 | capitania | 2 | 3 |
| ai.view_usage | 3/7 | capitania, vice-capitania, gerente | 2 | 11 |
| ai.manage_settings | 1/7 | capitania | 4 | 8 |

## Proposta enxuta (~30) — NÃO aplicada, aguarda aprovação item a item

Manter granular onde há sensível ou decisão: finance.view/manage,
drivers.view/manage, members.approve, members.manage,
members.view/edit_personal_data,
members.view/edit_health_data, members.view/edit_emergency_contacts,
members.export_sensitive_data, members.view_access_logs, admin.access,
settings.manage, purchases.approve, inventory.adjust, ai.manage_models,
ai.manage_settings, ai.view_usage, ai.execute_actions.

Fundir pares ver/gerenciar de módulo comum em uma permissão de gestão com
leitura implícita para cargos ativos: announcements, calendar, prototypes,
subsystems, projects (+tasks.manage), engineering, quality, workshop,
tools, competitions, knowledge, sponsors, recruitment — 13 módulos,
economia estimada de ~18 permissões. Fundir members.view em
members.view_directory (duplicada de fato) e dashboard.view como implícita
de membro ativo. ai.use + ai.use_internal_tools viram uma; ai.manage_knowledge
+ ai.approve_memories viram ai.manage_knowledge; ai.use_external_search
fica (custo/privacidade).

Resultado estimado: 63 → ~30, sem tocar nas sensíveis.
Cada fusão muda RLS + matriz + telas: entra uma a uma, com teste por cargo,
depois da homologação — não antes.

## Divergências hospedado × pacote (para alinhar na homologação)

- Hospedado tem ideas.write, reminders.write e documents.write próprios;
  pacote reutiliza permissões existentes (sem essas três).
- Trainee em Compras: hospedado cai na aba Compras dentro do Financeiro;
  pacote não dá purchases.* ao trainee e o hub some inteiro.
- Grupos da sidebar: pacote 3 grupos, hospedado 5, mesma ordem de hubs.
- Requisitos/não conformidades são entidades no hospedado; no pacote ainda
  não têm coleção/tela (CalangoGPT e mapa declaram a ausência).
- Importação XLSX funciona no hospedado; no pacote é pendente declarada.
- CalangoGPT: hospedado usa inferência real da plataforma; pacote usa modo
  local até a equipe configurar chave própria no servidor.
