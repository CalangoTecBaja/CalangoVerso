# Matriz de permissões auditada (gerado por scripts/audit-permissions.mjs)

Total: **62 permissões × 9 cargos**
(administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee).

- Permissões que TODOS os cargos têm (não diferenciam ninguém): dashboard.view, announcements.view, calendar.view, prototypes.view, subsystems.view, projects.view, members.view, members.view_directory, competitions.view, knowledge.view, ai.use, ai.use_internal_tools
- Permissões que NENHUM cargo tem: nenhuma
- Sem uso no código nem no SQL: nenhuma
- Só no SQL/RLS (sem checagem no app): settings.manage

| Permissão | Cargos | Quem tem | Usos no app | Usos no SQL |
|---|---|---|---|---|
| dashboard.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 22 | 12 |
| announcements.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 13 | 15 |
| announcements.manage | 5/9 | administrador, capitania, gerente, lider_subsistema, orientador | 3 | 9 |
| calendar.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 16 | 14 |
| calendar.manage | 5/9 | administrador, capitania, gerente, lider_subsistema, orientador | 3 | 14 |
| prototypes.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 13 | 13 |
| prototypes.manage | 3/9 | administrador, capitania, gerente | 2 | 7 |
| subsystems.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 16 | 13 |
| subsystems.manage | 3/9 | administrador, capitania, gerente | 2 | 9 |
| projects.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 54 | 25 |
| projects.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 6 | 8 |
| tasks.manage | 6/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto | 10 | 30 |
| engineering.view | 8/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro | 27 | 33 |
| engineering.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 6 | 40 |
| quality.view | 8/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro | 6 | 14 |
| quality.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 2 | 10 |
| workshop.view | 8/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro | 1 | 11 |
| workshop.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 1 | 7 |
| inventory.view | 8/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro | 16 | 16 |
| inventory.move | 5/9 | administrador, capitania, gerente, lider_subsistema, membro | 3 | 23 |
| inventory.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 2 | 15 |
| inventory.adjust | 3/9 | administrador, capitania, gerente | 3 | 8 |
| tools.view | 8/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro | 2 | 11 |
| tools.manage | 4/9 | administrador, capitania, gerente, lider_subsistema | 1 | 7 |
| purchases.view | 5/9 | administrador, capitania, gerente, lider_subsistema, orientador | 14 | 13 |
| purchases.request | 5/9 | administrador, capitania, gerente, lider_subsistema, membro | 13 | 13 |
| purchases.approve | 3/9 | administrador, capitania, gerente | 18 | 19 |
| finance.view | 4/9 | administrador, capitania, gerente, orientador | 12 | 10 |
| finance.manage | 3/9 | administrador, capitania, gerente | 1 | 10 |
| sponsors.view | 5/9 | administrador, capitania, gerente, lider_subsistema, orientador | 3 | 9 |
| sponsors.manage | 3/9 | administrador, capitania, gerente | 1 | 7 |
| members.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 1 | 50 |
| members.manage | 3/9 | administrador, capitania, gerente | 20 | 40 |
| members.view_directory | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 21 | 10 |
| members.view_personal_data | 2/9 | capitania, gerente | 2 | 7 |
| members.edit_personal_data | 2/9 | capitania, gerente | 2 | 8 |
| members.view_health_data | 2/9 | capitania, orientador | 6 | 8 |
| members.edit_health_data | 1/9 | capitania | 2 | 7 |
| members.view_emergency_contacts | 2/9 | capitania, orientador | 6 | 8 |
| members.edit_emergency_contacts | 1/9 | capitania | 2 | 7 |
| members.export_sensitive_data | 1/9 | capitania | 2 | 4 |
| members.view_access_logs | 2/9 | administrador, capitania | 3 | 4 |
| drivers.view | 3/9 | administrador, capitania, piloto | 5 | 7 |
| drivers.manage | 2/9 | administrador, capitania | 1 | 6 |
| recruitment.view | 5/9 | administrador, capitania, gerente, lider_subsistema, orientador | 5 | 9 |
| recruitment.manage | 3/9 | administrador, capitania, gerente | 1 | 7 |
| competitions.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 17 | 17 |
| competitions.manage | 3/9 | administrador, capitania, gerente | 2 | 13 |
| knowledge.view | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 12 | 15 |
| knowledge.manage | 5/9 | administrador, capitania, gerente, lider_subsistema, membro | 3 | 18 |
| reports.view | 6/9 | administrador, capitania, gerente, lider_subsistema, orientador, conselheiro | 3 | 8 |
| settings.manage | 2/9 | administrador, capitania | 0 | 4 |
| admin.access | 1/9 | administrador | 12 | 19 |
| ai.use | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 17 | 32 |
| ai.use_internal_tools | 9/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto, orientador, conselheiro, trainee | 6 | 2 |
| ai.use_external_search | 4/9 | administrador, capitania, gerente, lider_subsistema | 4 | 2 |
| ai.execute_actions | 6/9 | administrador, capitania, gerente, lider_subsistema, membro, piloto | 6 | 6 |
| ai.manage_knowledge | 4/9 | administrador, capitania, gerente, lider_subsistema | 3 | 7 |
| ai.approve_memories | 4/9 | administrador, capitania, gerente, lider_subsistema | 5 | 26 |
| ai.manage_models | 2/9 | administrador, capitania | 2 | 2 |
| ai.view_usage | 3/9 | administrador, capitania, gerente | 2 | 8 |
| ai.manage_settings | 2/9 | administrador, capitania | 4 | 7 |

## Proposta enxuta (~30) — NÃO aplicada, aguarda aprovação item a item

Manter granular onde há sensível ou decisão: finance.view/manage,
drivers.view/manage, members.manage, members.view/edit_personal_data,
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

Resultado estimado: 62 → ~30, sem tocar nas sensíveis.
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
