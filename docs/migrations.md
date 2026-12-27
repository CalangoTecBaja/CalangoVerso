# Migrations e ordem de aplicação

Banco: Supabase Postgres (produção em São Paulo, `sa-east-1`). Migrations
em `supabase/migrations/`, aplicadas **na ordem, uma por vez**, no SQL
Editor do Supabase. São 56 arquivos: 0001–0057, **sem 0022** (número
pulado na sequência do spec; não é arquivo faltando). Aplicadas em
produção até a 0056; a 0057 está preparada e pendente de Marcelo rodar.

| # | Arquivo | Propósito |
|---|---|---|
| 0001 | `0001_core.sql` | Núcleo: perfis, RBAC, temporadas, protótipos, subsistemas, projetos/tarefas, comunicação, notificações, auditoria |
| 0002 | `0002_rbac_seed.sql` | 9 cargos, 44 permissões originais, matriz cargo→permissão, 7 subsistemas configuráveis, temporada corrente |
| 0003 | `0003_operations.sql` | Operação: estoque, oficina, engenharia, qualidade, financeiro, compras, patrocínios, competições, pilotos, seletivos, wiki |
| 0004 | `0004_functions_rls.sql` | Funções de permissão, RPC de estoque (`inventory_move`, impede saldo negativo), triggers e RLS |
| 0005 | `0005_storage.sql` | Buckets privados do Storage (`documentos`, `avatars`, `competicoes`) com políticas; nenhum bucket público |
| 0006 | `0006_cronograma_ideias.sql` | Ideias do Cronograma Pré-Teste: cor fixa por subsistema, marco/dependências de tarefas, `ideas`, `idea_votes`, `reminders` (sem importar as tarefas reais) |
| 0007 | `0007_ric_repositorio_ideias.sql` | RIC: nº sequencial imutável, status/processo reais do repositório de ideias |
| 0008 | `0008_modelo_cad.sql` | Modelo CAD: `cad_models`, RPC de troca do modelo atual, RLS com permissões de engenharia |
| 0009 | `0009_projetos_p1_p2.sql` | Projetos: `tasks.completed_by`, checklist/links/histórico de tarefa, `project_id` em compras/documentos, arquivamento |
| 0010 | `0010_mapa_dependencias.sql` | Mapa de Dependências: `entity_relationships`, `task_dependencies`, `graph_views`, posições, simulações de impacto |
| 0011 | `0011_mapa_views_equipe.sql` | Visualização salva do mapa com escopo pessoal × equipe |
| 0012 | `0012_membros.sql` | Membros ("Nossa equipe"): categorias sensíveis em tabelas separadas + 9 permissões granulares (total 53) |
| 0013 | `0013_cali.sql` | CalangoGPT: conversas/memórias/ferramentas/auditoria + 9 permissões `ai.*` (total 62) |
| 0014 | `0014_grants.sql` | Grants da API (PostgREST) — sem eles, `authenticated` recebe 403 mesmo com RLS correta |
| 0015 | `0015_cadastros_pendentes.sql` | Perfil só após aprovação: `pending_registrations` + RPC `approve_registration` |
| 0016 | `0016_historico_tarefa_array.sql` | Correção do histórico de tarefa (`array_append`); tarefa bloqueada não conclui |
| 0017 | `0017_cad_link_drive.sql` | CAD: link do arquivo completo no Drive + tamanho original (prévia otimizada no Storage) |
| 0018 | `0018_seguranca_rls.sql` | P0 segurança: fronteira de confiança do CalangoGPT, endurecimento de RLS/memória/auditoria, limites persistentes |
| 0019 | `0019_cad_unidade.sql` | Unidade original declarada do Modelo CAD (mm/cm/m/polegadas/desconhecida) |
| 0020 | `0020_integracao_operacional.sql` | Integração operacional: necessidade → reserva/compra → aprovação → financeiro → recebimento parcial → estoque → desbloqueio humano |
| 0021 | `0021_cad_associacoes.sql` | Associações de componente CAD a tarefa/compra/documento/estoque/subsistema |
| 0023 | `0023_membros_lgpd.sql` | LGPD: solicitações do titular com decisão registrada e transições impostas no banco |
| 0024 | `0024_calangogpt_base_conhecimento.sql` | Base de conhecimento do CalangoGPT: invalidação de trechos ao despublicar/editar documento |
| 0025 | `0025_excluir_item_estoque.sql` | Excluir item do estoque: RPC transacional auditada (exige `inventory.manage`) |
| 0026 | `0026_aniversarios.sql` | Data de nascimento em dados pessoais + view `member_birthdays` (só dia/mês, exige `members.view_directory`) |
| 0027 | `0027_calculo_estrutural.sql` | Renomeia o subsistema Ergonomia para Cálculo Estrutural (mesmo id, cor roxa herdada), categoria de estoque e slug das associações CAD |
| 0028 | `0028_memoria_auditoria_calangogpt.sql` | Memória do CalangoGPT sem beco (aprovação humana em qualquer escopo) e auditoria/uso só pelo servidor |
| 0029 | `0029_cargos_ultimo_gestor.sql` | Cargos com hierarquia e último gestor (RPC transacional), arquivamento protegido, aprovação refeita, temporada atual transacional, matriz/perfis sem exclusão pela API |
| 0030 | `0030_integracao_travas.sql` | Travas da integração operacional, estoque e tarefas: compra e financeiro ligados sem CRUD genérico, máquina de estados da compra avulsa, recebimento e reserva com item/unidade da necessidade, `delete_task`, `op_cancel_purchase`, `inventory_move` sem reserva e com idempotência opcional, conclusão de tarefa com necessidade pendente recusada, item nasce com saldo zero |
| 0031 | `0031_ficha_completude_essencial.sql` | Completude da ficha só do essencial (telefone, emergência, cargo, subsistema, ingresso); view do diretório sem pressionar CPF/RG/saúde |
| 0032 | `0032_ficha_obrigatoria.sql` | Ficha obrigatória: `identity_model` (novo/antigo, nullable) em dados pessoais; completude com 8 itens (essencial + curso dos 8 do CIMATEC + documentos + saúde respondida) só com booleanos agregados e categorias genéricas, sem valor sensível |
| 0033 | `0033_hierarquia_matriz_transicao.sql` | Hierarquia H1+H2 (matriz e transição): Vice-capitania nasce, Líder (rótulo), selo técnico `system_admins` como única fonte de `admin.access`/`settings.manage`, função Piloto `profiles.is_pilot`, núcleos de Gestão (`gestao_nucleos`/`nucleo_members`, 6 semeados), `members.approve` só Capitania/Vice, matriz reescrita (63 permissões × 7 cargos), transição de administrador/piloto/conselheiro sem ninguém perder acesso e remoção dos três cargos antigos |
| 0034 | `0034_hierarquia_governanca.sql` | Governança H1+H2: quem concede cada cargo (Capitania concede Capitania/Vice/Orientador; Vice até Gerente; Gerente só Líder do próprio subsistema), últimos protegidos (Capitania, Vice ocupada, aprovador/gestor, selo, gerente de subsistema, líder de núcleo), selo caindo ao virar trainee/arquivar, aprovação/recusa com `members.approve` e RPCs auditadas de selo, função Piloto e vínculo/liderança de núcleo |
| 0035 | `0035_cerca_escopo_base.sql` | Cerca de escrita H3: base, modo aviso ou trava, avisos e políticas de núcleo |
| 0036 | `0036_cerca_escopo_gatilhos.sql` | Cerca de escrita H3: gatilhos por área, leitura livre e exceções declaradas |
| 0037 | `0037_solicitacoes_cargo.sql` | Solicitações de mudança de cargo: administrador edita o próprio cargo e outros direto; quem não tem autoridade direta solicita e aguarda um administrador autorizar, com fila, notificações, auditoria e últimos protegidos |
| 0038 | `0038_cargo_unico_nucleo_principal.sql` | Cargo único por pessoa (transição mantém o maior na hierarquia, removidos declarados em `audit_logs`/`member_history`, selo preservado, índice único em `user_roles`) e núcleo principal obrigatório para pessoa de Gestão com cargo não isento (gerente, capitania e vice isentos; pendência em `member_nucleo_pendency` sem travar acesso; `p_nucleo_id` opcional no fim de `approve_registration`, `assign_member_roles_subsystems` e `request_role_change`, guardado na solicitação e aplicado na decisão; último núcleo principal protegido) |
| 0039 | `0039_participacao_competicao_prototipo.sql` | CP1 competições × protótipos: `competition_entries` muitos-para-muitos (único por par, competição cascade, protótipo restrict, colocação/pontos/equipes com checks, status Inscrita/Confirmada/Competiu/Não compareceu/Desclassificada, leitura `competitions.view` ou `prototypes.view`, escrita `competitions.manage`), `prototypes.cover_photo_path` + bucket privado `prototipos` (leitura `prototypes.view`, escrita `prototypes.manage` só em `<prototype_id>/...`, 2 MB, png/jpeg/webp), prefixo de premiação `premiacoes/<competition_id>/...` reservado no bucket `competicoes`, função reutilizável `touch_updated_at`. Sem permissão nova, fora da cerca H3 |
| 0040 | `0040_resultados_premiacoes.sql` | CP2: `competition_results` (prova livre, tipo Estática/Dinâmica/Apresentação/Inspeção/Geral, colocação/pontos/medida, status Pontuou/Não pontuou/Não participou/Desclassificado) e `competition_awards` (título, tipo Troféu/Medalha/Certificado/Menção/Prêmio/Outro, categoria, colocação, `photo_path` no bucket `competicoes`, data), pendurados na participação com cascade, RLS espelhando a participação. Sem permissão nova, fora da cerca H3 |

| 0041 | `0041_corrige_policies_fotos.sql` | Corrige as policies de escrita dos buckets `prototipos` e `competicoes` da 0039: dentro do EXISTS, `name` solto resolvia para `prototypes.name`/`competitions.name` e recusava toda escrita, inclusive Capitania; a 0041 qualifica `objects.name` nos oito usos, mesma regra e mesma matriz. Provada em Postgres descartável (`scripts/fotos-policies-pg.mjs`) |
| 0042 | `0042_acervo_subsistema_fornecedores.sql` | PT1 e modelo comum de subsistema: `external_url` em documentos e artigos, fornecedor ligado a subsistema com site, regulamento oficial emenda 06/2025 como documento e fornecedores de Powertrain levantados no site antigo |
| 0043 | `0043_legado_pt2_cp3.sql` | PT2 restante e CP3 sobre o cadastro manual: fonte oficial em competição, participação e prova sem sobrescrever dado manual, especificações mínimas e galeria do protótipo, valor e unidade do gráfico como dado de prova, checklist de box reutilizável na tabela da 0003 e prefixo `manuais/` no bucket privado de documentos |
| 0044 | `0044_provas_catalogo.sql` | Catálogo fixo das sete provas definidas por Marcelo (Aceleração, Velocidade máxima, Tração, Manobrabilidade, Suspensão, Super Prime e Enduro): `event_key` em `competition_results` com check das sete chaves e índice único parcial por participação e prova, nome equivalente já cadastrado migrado para chave e nome canônico sem duplicar, duplicado equivalente e registro fora do catálogo preservados sem chave, colocação geral continua na participação |
| 0045 | `0045_participantes_competicao.sql` | R4 história utilizável: `competition_participants` liga pessoa e etapa com função exercida (Capitania, Piloto, Box, Mecânica, Eletrônica, Estratégia, Comunicação, Apoio, Outro), único por etapa e pessoa, leitura `competitions.view`, escrita `competitions.manage`, observação interna fora da exportação para patrocínio. Sem permissão nova, fora da cerca H3 |

| 0046 | `0046_patrocinios_gestao.sql` | Patrocínios na Gestão como fonte única: status ativo/em negociação/não renovou/encerrado/recusado com histórico, período, contato restrito, contribuições por tipo com contrapartidas, valor financeiro restrito e projeção única da verba confirmada ou recebida em `financial_transactions`, ligando lançamento antigo sem ambiguidade e preservando legado sem vínculo |
| 0047 | `0047_financeiro_restrito_dashboard.sql` | Financeiro restrito: lançamento individual só Capitania, Vice-capitania e liderança do núcleo Financeiro, Compras e Logística (`finance.view/manage` derivados em `has_permission`, políticas de núcleo inteiro da 0035 removidas, Orientador sem `finance.view`); dashboard agregado para a equipe pela RPC `finance_dashboard` com saldo em caixa, meta de captação do mês com progresso, despesas da semana, contas a pagar agregadas sem credor e gastos por subsistema acumulados no ano; meta editável só com acesso completo pela RPC `set_finance_goal`, com histórico em `finance_goal_history` |
| 0048 | `0048_leitura_sensivel_auditada.sql` | Leitura sensível auditada (OR1 e OR2): select direto revogado nas tabelas sensíveis (resta `id, member_id` para confirmar escrita), leitura só pelas RPCs `get_member_sensitive` e `get_members_sensitive_for_export` com log; exportação institucional sem campo sensível liberada à Vice com log distinguindo sensível de institucional (sensível continua só Capitania); diretório `member_directory` sem e-mail de login nem telefone legado e select de `profiles` só nas colunas institucionais; colunas legadas de contato e valor em `sponsors` migradas, anuladas e travadas por trigger; duplicidade de importação conferida no servidor sem devolver e-mail ou CPF cadastrado. Recorte do Gerente em documentos segue decisão pendente de Marcelo, sem mudança |
| 0049 | `0049_verdade_dos_numeros.sql` | Verdade dos números (OR3): `finance_dashboard` passa a devolver também `years` (anos com lançamento, seletor de ano de quem só tem agregado) e `totals` (receitas e despesas realizadas, previstos e contagem somados no servidor), fonte única de Financeiro, Início, Relatórios e CalangoGPT, sem lançamento individual; índices `(created_at, id)` nas coleções que crescem e são lidas paginadas com ordem estável. Sem permissão nova, sem mudança de RLS |
| 0050 | `0050_orcamento_calangogpt_reserva_atomica.sql` | Orçamento e reserva atômica do CalangoGPT (OR4): tabela `ai_provider_reservations` sem leitura para papéis da API, RPC `reserve_ai_provider_usage_server` só para `service_role` com trava consultiva serializando reservas, limite diário e orçamento mensal global da equipe contados no banco antes do gasto, `resolve_ai_provider_reservation_server` fecha a reserva e `cali_limits_status` devolve só agregados para quem tem `ai.use`, sem registro de outra pessoa. Sem permissão nova; provedor passa a exigir a 0050 e `SUPABASE_SERVICE_ROLE_KEY` no servidor, sem isso bloqueia declarado e o modo local segue |
| 0051 | `0051_planos_patrocinio.sql` | Planos de patrocínio Bronze, Prata, Ouro e Diamante: catálogo fixo editável por quem gerencia patrocínios, com nível de contribuição esperado em texto, cor de identidade e contrapartidas do plano, sem valor nem contrapartida inventados; valor esperado em dinheiro em tabela restrita com a leitura do valor financeiro, gravado só pela RPC `save_sponsorship_plan`; empresa vinculada por `sponsors.plan_id` com histórico de troca por gatilho; contrapartidas ativas do plano herdadas como checklist da empresa sem apagar contrapartida própria nem estado já marcado. Plano não projeta lançamento: verba continua fonte única da contribuição financeira (0046). Aplicada por Marcelo em 26/12/2026 |

| 0052 | `0052_temporadas_entidade_oficial.sql` | Temporadas como entidade oficial (T2 e T3 da revisão de temporadas): período civil `starts_at` e `ends_at` podendo cruzar o ano, nascendo pendente sem período inventado, arquivamento, autoria e auditoria de escrita; nome normalizado único e período sem sobreposição entre não arquivadas impostos por gatilho, sem quebrar duplicada legada, que fica para fusão guiada; escrita direta revogada, só pelas RPCs `save_season` e `merge_seasons` para Capitania, Vice ou selo de administrador, com prévia humana dos vínculos movidos e nada apagado; temporada atual derivada do período em America/Bahia, flag manual só como legado de temporada sem período. Aplicada por Marcelo em 26/12/2026; esquema declarado 0052 |

| 0053 | `0053_arrecadacao_financeiro.sql` | Arrecadação como tipo próprio de lançamento: constraint passa a aceitar `receita`, `arrecadacao` e `despesa`, com arrecadação sem vínculo de compra, patrocinador ou contribuição e sem categoria Patrocínio, para não duplicar a fonte única da Gestão (0046); meta mensal vira meta de arrecadação, alimentada só por arrecadação realizada; `finance_dashboard` soma receita e arrecadação no saldo, separa receitas e arrecadações realizadas e previstas nos totais e devolve arrecadação por subsistema acumulada no ano ao lado dos gastos, corrigindo o total por subsistema que a CTE antiga multiplicava por 12. Sem permissão nova, sem mudança de RLS. Aplicada por Marcelo em 26/12/2026; esquema declarado 0053 |

| 0054 | `0054_lembretes_individuais.sql` | Lembretes individuais: `owner_id` explícito com backfill pelo responsável e, sem responsável, por quem criou; sem nenhum dos dois, lembrete arquivado em `archived_at`, preservado e visível para ninguém, nada apagado. RLS só do dono em leitura, criação, edição e exclusão, sem `calendar.manage`, sem Capitania e sem selo de administrador; gatilho força dono, responsável e criador para quem grava e impede transferência por edição, então nem tela antiga cria lembrete para outra pessoa. Sem permissão nova. Aplicada por Marcelo em 26/12/2026; esquema declarado 0054 |

| 0055 | `0055_naab.sql` | NAAB, Núcleo de Apoio e Acolhimento ao Bajeiro: hub próprio na barra lateral, responsável a liderança atual de Recursos Humanos por vínculo de núcleo, não por cargo. Registro de ocorrência vivida ou vista, mediação de conflito e proposta de melhoria pessoal, com urgência declarada, estados, conversa dentro do registro e encaminhamento só com consentimento, sem liberar leitura de ninguém. Leitura por RLS só de quem enviou e da liderança atual de RH: Capitania, Vice, Gerente e selo de administrador não leem por cargo ou selo. Escrita direta revogada, só por RPC; horários de conversa presencial ou virtual publicados pela liderança, com local e link escondidos de quem não reservou e reserva atômica; indicador agregado sem conteúdo só para a liderança. Sem gatilho de auditoria genérico, fora de exportação geral e do CalangoGPT. Sem permissão nova. Aplicada por Marcelo em 26/12/2026; esquema declarado 0055 |

| 0056 | `0056_trajetoria_equipe.sql` | Trajetória na equipe no perfil: linha do tempo cadastrada pela própria pessoa, com mês e ano, cargo ou função, subsistema ou núcleo de Gestão (um dos dois, ou nenhum), descrição curta opcional e no máximo um marco atual por pessoa, imposto por índice parcial. O perfil deixa de mostrar os eventos do site de cargo atribuído e removido; `member_history` e `audit_logs` continuam gravando para auditoria, nada é apagado. Cadastro pela própria pessoa, Capitania e Vice-capitania corrigem com auditoria sem descrição no log; selo de administrador sozinho e Gerente não editam trajetória alheia. Leitura de quem vê o diretório, escrita direta revogada, só pelas RPCs `save_member_trajectory_entry` e `delete_member_trajectory_entry`, com marco futuro, ano anterior a 2017 e contexto duplo recusados no banco. Sem permissão nova. Aplicada por Marcelo em 26/12/2026; esquema declarado 0056 |

| 0057 | `0057_platina_tipos_patrocinio.sql` | Plano Platina entre Ouro e Diamante no catálogo fixo (Bronze, Prata, Ouro, Platina e Diamante), com nível, valor esperado e contrapartidas nascendo vazios para a equipe preencher, e tipos de patrocínio fornecidos pela empresa em `sponsors.sponsorship_types`, seleção múltipla entre dinheiro, peças, ferramentas, licença de software, serviços, descontos em produtos, descontos em serviços e treinamentos. Cadastro existente migrado das contribuições não canceladas (financeiro para dinheiro, materiais para peças, licenças para licença de software, mentoria para treinamentos, serviços para serviços, equipamentos para ferramentas; outro continua só como apoio), sem apagar contribuição, vínculo com plano ou lançamento. Normalização e recusa de tipo inválido no banco, índice GIN para o filtro e gatilho que soma o tipo correspondente quando contribuição nova entra, sem remover seleção manual. Tipo é classificação: dinheiro marcado não cria lançamento, a verba continua fonte única da contribuição financeira (0046). Sem permissão nova. **Pendente de aplicação**: `SCHEMA_MIGRATION` segue 0056 até Marcelo rodar |

`supabase/seed.sql` é dado `[DEMO]` opcional, fora da sequência — nunca
dado oficial, nunca em produção como se fosse real.

## Baseline consolidada

`supabase/baseline/0000_baseline.sql` consolida as migrations em um único
arquivo para subir um projeto novo do zero (foi assim que produção nasceu:
baseline aplicada com sucesso em 24/12/2026). Acompanha:

- `supabase/baseline/INVENTARIO.md` — conferência mecânica baseline ×
  migrations (`npm run audit:baseline`); divergências devem ser 0.
- `supabase/baseline/PERMISSOES.md` — matriz auditada.
  `npm run audit:permissions` é check e falha se divergir;
  regenerar só com `npm run audit:permissions -- --write`.
- `supabase/baseline/verificacao.sql` — checagens somente leitura
  pós-aplicação.
- `supabase/baseline/remover-demo.sql` — prévia + remoção do seed `[DEMO]`.

Ao criar migration nova, regenere/atualize a baseline e rode as duas
auditorias antes de declarar equivalência. Em banco existente, rode
só as migrations novas, nesta ordem, antes do deploy do código que
depende delas. `SCHEMA_MIGRATION` em `lib/platform-status.ts` declara
`0055`, o esquema aplicado em produção.

## Regra de ordem SQL × deploy

**Quando o código novo depende de objeto novo no banco (tabela, coluna,
RPC, policy), rode o SQL antes do deploy** — código no ar chamando RPC
inexistente quebra a tela. Na dúvida, SQL primeiro: as migrations são
aditivas/idempotentes quando possível e não quebram o código anterior.
Depois do deploy, rode o smoke de [homologacao.md](homologacao.md).
