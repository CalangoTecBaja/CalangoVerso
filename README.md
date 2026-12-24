# Calangoverso — CalangoTec Baja

Plataforma web **privada** de gestão interna da **CalangoTec Baja** (Baja SAE,
SENAI CIMATEC, Salvador–BA; equipe desde 2017).

> **Sete times. Um carro. Uma plataforma.**

O próximo protótipo da equipe é o primeiro 4x4, em construção — ele aparece
como registro de demonstração derivado do site institucional. O site
institucional continua independente: este pacote não o altera nem publica nada.

## O que é (e o que não é)

- Gestão interna: membros/cargos, subsistemas, protótipos, projetos/tarefas,
  estoque, oficina, engenharia, qualidade, compras, financeiro, patrocínios,
  competições, pilotos, seletivos, conhecimento, comunicação e calendário.
- **Não** é loja, e-commerce, ERP comercial nem site público. Estoque é
  controle interno de peças/materiais, sem vendas.
- **Nada aqui é dado oficial** até a equipe cadastrar: no modo demonstração
  tudo é fictício e marcado **[DEMO]**.

## Stack e versões

| Peça | Versão (package.json → instalada) |
|---|---|
| Next.js (App Router) | 15.5.31 (upgrade R2 de 14.2.5; linha 14 sem correções de segurança desde dez/2025) |
| React / React DOM | 18.3.1 |
| TypeScript | 5.5.4 |
| Tailwind CSS | 3.4.6 |
| Lucide (`lucide-react`) | ^0.408.0 → 0.408.0 |
| three.js (`three` + `@types/three`, só na aba Modelo CAD, dynamic import) | ^0.188.0 → 0.188.0 |
| `@supabase/supabase-js` | ^2.44.4 → 2.120.0 |
| `@supabase/ssr` | ^0.5.2 → 0.5.2 |
| React Hook Form | ^7.52.2 → 7.94.0 |
| Zod + `@hookform/resolvers` | ^3.23.8 → 3.25.76 / ^3.9.0 → 3.10.0 |
| Fontes | Barlow Condensed (títulos) + Inter (UI), via `next/font` |

Decisões de biblioteca (documentadas, sem travar a entrega):

- **shadcn/ui não foi instalado**; os componentes são próprios
  (`components/ui.tsx`, `components/modules/shared.tsx`) no mesmo espírito
  (Tailwind + acessibilidade), para não adicionar dependência/CLI nesta fase.
- **Kanban com drag-and-drop nativo** (HTML5) + seletor “Mover para”
  acessível no celular — sem `dnd-kit`.
- **Sem Recharts**: os poucos gráficos são barras derivadas de contagens
  explícitas (ex.: tarefas concluídas ÷ cadastradas). Nenhum percentual
  arbitrário é apresentado como dado real.
- Formulários de login/cadastro usam React Hook Form + Zod; os demais usam
  formulários controlados com validação equivalente na tela e constraints no
  banco.

Identidade: fundo `#0A0A0A`/`#111111`, cards `#171717`, bordas `#303030`,
amarelo `#FFCC00`, texto `#F5F5F5`/`#A3A3A3`; tema escuro padrão, claro
opcional; logo e mascote oficiais em `public/` sem redesenho (mascote com fundo
transparente desde 2026-12-23, recorte do original sem alterar o personagem;
nome da plataforma alterado de CalangoHub para Calangoverso na mesma data);
slogan visível
na entrada, na sidebar e no rodapé. PWA: `manifest.webmanifest` + ícones
gerados a partir do logo + service worker mínimo que **não cacheia rotas
autenticadas, API nem dados** (só manifest/ícones/logo).

## Como rodar

Pré-requisito: Node ≥ 18.17.

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm run lint       # next lint
npm run build      # build de produção
npm run start      # serve o build
npm run test:ric   # lógica pura do RIC (lib/ric.ts)
npm run test:cad   # lógica pura do Modelo CAD (lib/cad.ts)
npm run test:nav   # lógica da navegação: hubs/abas/permissões (lib/nav.ts)
npm run test:projects # lógica da aba Projetos (lib/projects.ts)
npm run test:graph # Mapa de Dependências: ciclo/BFS/CPM/gargalos/filtros (lib/graph.ts)
npm run test:members # Membros: CPF/telefone/completude/organograma/importação/exportação/permissões (lib/members.ts)
npm run test:cali    # CalangoGPT: intenção/ferramentas/permissão/sensível/prévia/RAG/memória/limites (lib/cali.ts)
```

### Modo demonstração (padrão, sem configurar nada)

Sem `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY`, o app entra em
**modo demonstração isolado e identificado** (banner permanente):

- Entrada por **seleção de perfil demo** — declarado na tela que **não é login
  real**. Há um perfil por cargo para testar permissões, inclusive pendente e
  arquivado (sem acesso).
- Dados `[DEMO]` em memória + `localStorage` (persistência local no
  navegador). CRUDs dos módulos prioritários funcionam; “Restaurar dados de
  demonstração” volta ao seed.
- Nada sai do navegador; não é uso real da equipe.

### Modo Supabase (login e dados reais)

Copie `.env.example` para `.env.local` e preencha:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-anon-key-publica
# Opcional, só servidor (convites): SUPABASE_SERVICE_ROLE_KEY=
```

Com as duas variáveis públicas presentes: Supabase Auth real (login, cadastro
pendente de aprovação, recuperação de senha, convites via server action,
sessão por middleware, perfil, troca de senha, desativação de conta),
leituras/escritas nas tabelas das migrations e autorização por RLS + server
actions. Segredos só em variáveis de ambiente — nunca no código.

## Setup do Supabase (passo a passo)

1. Crie o projeto no Supabase. **Região recomendada: South America
   (São Paulo)** — menor latência para Salvador e dados no Brasil. (Se um
   projeto já foi criado em outra região ainda vazio, recriar em São Paulo é
   decisão da equipe; região não muda depois.)
2. Em **SQL Editor**, rode as migrations **nesta ordem**, uma por vez:
   `supabase/migrations/0001_core.sql` → `0002_rbac_seed.sql` →
   `0003_operations.sql` → `0004_functions_rls.sql` → `0005_storage.sql` →
   `0006_cronograma_ideias.sql` → `0007_ric_repositorio_ideias.sql` →
   `0008_modelo_cad.sql` → `0009_projetos_p1_p2.sql` →
   `0010_mapa_dependencias.sql` → `0011_mapa_views_equipe.sql` →
   `0012_membros.sql` → `0013_cali.sql`.
   A 0002 já cria os 9 cargos, as 44 permissões originais (a 0012 soma 9 de
   membros = 53; a 0013 soma 9 do CalangoGPT = 62), a matriz, os 7 subsistemas
   configuráveis e a temporada corrente. A 0005 cria os buckets privados
   (`documentos`, `avatars`, `competicoes`) com políticas. A 0006 traz as
   ideias do cronograma (abaixo): cores dos subsistemas, marco/dependências
   de tarefas e as tabelas `ideas`, `idea_votes` e `reminders` com RLS.
   A 0007 transforma `ideas` no Repositório de Ideias (RIC) — ver seção
   própria abaixo. A 0008 traz a aba **Modelo CAD** (seção própria
   abaixo): tabela `cad_models` (metadados/versões), RPC transacional de
   troca do modelo atual e RLS com as permissões de engenharia existentes
   — sem permissão nova e reaproveitando o bucket privado `documentos`
   da 0005 (prefixo `modelo-cad/`). A 0009 traz a aba **Projetos P1+P2**
   (seção própria abaixo): `tasks.completed_by`, checklist/links/histórico
   de tarefa, `project_id` em compras e documentos, `projects.archived_at`
   e RLS coerente — também sem permissão nova. A 0010 traz o **Mapa de
   Dependências** (seção própria abaixo): `entity_relationships`,
   `task_dependencies`, `graph_views`, `graph_node_positions` e
   `impact_simulations`, com RLS por entidade e sem permissão nova.
3. (Opcional, só para testar) rode `supabase/seed.sql` — dados `[DEMO]`
   fictícios, fora da sequência principal. Não use como dado oficial.
4. Em **Authentication → URL Configuration**: Site URL = URL do app
   (local: `http://localhost:3000`; produção: URL da Vercel) e Redirect URLs
   incluindo `http://localhost:3000/auth/callback`,
   `http://localhost:3000/recuperar-senha` e os equivalentes de produção.
5. Cadastre-se pelo app (`/cadastro`). O cadastro entra na **fila de
   aprovação** (`pending_registrations`), sem perfil e sem acesso — o perfil
   de membro só surge após a aprovação na aba **Administração**, já com
   cargo e subsistema (cadastro público não concede acesso).
6. Promova o **primeiro administrador** no SQL Editor (troque o e-mail).
   Como ainda não há perfil, o SQL cria o perfil a partir da fila:

   ```sql
   insert into public.profiles (id, full_name, email, status)
   select id, full_name, email, 'ativo'
   from public.pending_registrations
   where email = 'seu-email@exemplo.com'
   on conflict (id) do update set status = 'ativo';

   insert into public.user_roles (user_id, role_id)
   select p.id, r.id
   from public.profiles p, public.roles r
   where p.email = 'seu-email@exemplo.com'
     and r.slug in ('administrador', 'capitania')
   on conflict do nothing;

   delete from public.pending_registrations
   where email = 'seu-email@exemplo.com';
   ```

7. A partir daí, aprove ou recuse os demais em **Administração →
   Cadastros pendentes** (cargo + subsistema opcional; aprovar cria o
   perfil, recusar tira da fila sem criar perfil) e convide por
   **Administração** (exige `SUPABASE_SERVICE_ROLE_KEY` no servidor; sem
   ela, convide por Authentication → Users → Invite no painel). Quem
   aceita o convite também entra na fila de aprovação.

## Deploy na Vercel (passo a passo — não executado nesta entrega)

1. Suba o código para um repositório da organização da equipe no GitHub
   (nunca conta pessoal compartilhada; cada membro com a própria conta).
2. Na Vercel, **Add New → Project** e importe o repositório. Framework:
   Next.js (detectado). Build: `npm run build` (padrão).
3. Em **Settings → Environment Variables**, cadastre para Production (e
   Preview, se houver Supabase de homologação separado):
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e, se for usar
   convites pelo app, `SUPABASE_SERVICE_ROLE_KEY` (somente servidor).
4. Faça o deploy, pegue a URL final e volte ao Supabase (passo 4 acima) para
   ajustar Site URL e Redirect URLs de produção.
5. Homologue em Preview com contas sintéticas antes de abrir para a equipe:
   cadastro → aprovação → login, tarefa no Kanban, retirada/devolução de
   estoque, financeiro negado para perfil sem permissão.

## Cargos e permissões (RBAC)

9 cargos, múltiplos por pessoa e múltiplos subsistemas:
Administrador, Capitania, Gerente, Líder de subsistema, Membro, Piloto,
Orientador, Conselheiro, Trainee. São 62 permissões (`finance.view`,
`inventory.move`, …; 44 originais + 9 granulares de membros da migration
0012 + 9 `ai.*` do CalangoGPT na 0013). A matriz completa está em
`lib/permissions.ts`, é semeada no banco pelas migrations 0002 + 0012 + 0013 e aparece na tela **Administração**.

Regras que valem destaque:

- A UI esconde o que o cargo não pode, mas **quem decide é o servidor/banco**:
  políticas RLS por permissão (`has_permission`/`is_member`, `security
  definer`, sem recursão e sem vazar com sessão nula) + server actions que
  conferem permissão antes de agir (`app/actions.ts`).
- **Financeiro e Pilotos são restritos** (`finance.view`, `drivers.view`):
  sem a permissão, a aba nem aparece (e o hub Financeiro some se nenhuma
  aba for permitida), a URL da aba cai em aviso de acesso sem renderizar o
  módulo, e o banco não entrega as linhas.
- Estoque: saldo só muda pela RPC transacional `inventory_move` (lock de
  linha, impede saldo negativo, grava responsável/data/hora); update direto
  de `quantity` é bloqueado por trigger. Ajuste exige `inventory.adjust`.
- Cadastro público entra na fila `pending_registrations`, sem perfil;
  o perfil de membro só é criado na aprovação em Administração, já com
  cargo (e subsistema). Recusar remove da fila sem criar perfil.
  Arquivar membro preserva o histórico.
- **Membros: administrador geral NÃO acessa saúde/emergência** (seção
  própria abaixo) — permissão granular por categoria, Capitania como
  guardiã designada.

## Navegação: 12 hubs com abas (R1 — reorganização visível, 2026-12-23)

Reorganização aprovada por Marcelo ("Aplica a R1: reorganização visível,
15 para 12 hubs"): **15 hubs / 33 abas → 12 hubs / 32 abas**, sidebar
ordenada por **frequência de uso** (não pelo organograma) em 3 grupos —
**Dia a dia** (Início, Projetos, CalangoGPT, Repositório de Ideias (RIC)),
**Carro** (Protótipos, Subsistemas, Engenharia, Oficina e estoque) e
**Gestão** (Financeiro, Equipe, Competições, Administração) — e **nenhuma
função real removida**. Fonte única: `lib/nav.ts` (hubs, grupos, abas,
selos, permissões e aliases antigos).

Fusões da R1:

- **Calendário virou aba do Início** (`/inicio?aba=calendario`): um
  calendário só reunindo **eventos, tarefas com prazo e marcos** com tipos
  distinguíveis (evento preenchido na cor do subsistema, tarefa
  contornada, marco com bandeira; filtro por tipo; tarefa/marco abrem o
  detalhe em Projetos), derivados dos registros existentes
  (`calendarItems` em `lib/schedule.ts`, sem fonte duplicada; marco
  aparece uma vez, como marco; tarefas/marcos só para quem tem
  `projects.view`). A visão calendário de **Projetos continua** sendo a
  visão de tarefas (fração concluída/total por dia).
- **Compras virou aba do Financeiro** (`/financeiro?aba=compras`):
  permissão por aba — quem só compra (membro com `purchases.request`)
  abre o hub direto em Compras e não ganha a aba Financeiro, e quem só
  tem `finance.view` não ganha Compras. Na matriz atual o **trainee não
  tem nenhuma permissão de compras nem de financeiro**, então o hub
  Financeiro some para ele.
- **Oficina + Ferramentas + Estoque** viraram o hub **Oficina e estoque**
  (`/oficina-e-estoque`, abas `oficina`, `ferramentas`, `estoque`),
  permissões por aba preservadas (só `inventory.view` abre direto no
  Estoque, por exemplo).
- **Prévias superadas removidas**: Telemetria, Radar de conformidade e
  Passaporte do bajeiro saíram; como não restou prévia legítima, a aba
  **Em breve saiu da Administração** (única aba removida: 33 → 32). A
  antiga prévia Garagem virtual já redirecionava para Engenharia › Modelo
  CAD e continua redirecionando.

**Padrão de URL** (limpo e compartilhável): hub de aba única é a rota base
(`/projetos`); hub com abas é a base + `?aba=<slug>`
(`/inicio?aba=calendario`). A aba ativa está sempre na URL e sobrevive ao
recarregar e ao compartilhamento. A base sem `?aba=` abre a **aba padrão**
quando permitida; sem permissão para a padrão, abre a **primeira aba
permitida**.

**Permissão é por aba**: aba sem permissão não aparece na barra de abas nem
na busca global; o hub some da sidebar e da barra mobile se nenhuma aba
for permitida; abrir a URL de uma aba restrita (inclusive vindo do
redirect da rota antiga) mostra aviso de acesso e o módulo nem é
renderizado — Financeiro/Pilotos/saúde não vazam. Busca global,
notificações, ações rápidas do dashboard, atalhos contextuais (**Ver no
mapa**, **Perguntar ao CalangoGPT**) e breadcrumb (**hub › aba**) apontam
para o lugar novo; href antigo guardado numa notificação é normalizado
para a URL nova (inclusive `/oficina?aba=ferramentas` e o antigo
`/administracao?aba=em-breve&modulo=<slug>`). No celular, barra inferior
com 4 hubs principais na nova ordem de uso (Início, Projetos, CalangoGPT,
Oficina e estoque — acesso físico rápido para retirar peça — completando
com os próximos visíveis se algum não for permitido) + **Mais**, que abre
o drawer com todos os hubs; a sidebar desktop continua recolhível, com os
títulos dos 3 grupos.

| # | Hub (rota) | Grupo | Abas (`?aba=`) |
|---|---|---|---|
| 1 | Início (`/inicio`) | Dia a dia | `dashboard` (padrão), `minhas-atividades`, `calendario`, `comunicados`, `lembretes` |
| 2 | Projetos (`/projetos`, + `/projetos/[id]`) | Dia a dia | — |
| 3 | CalangoGPT (`/cali`) | Dia a dia | `conversa` (padrão), `memoria`, `rascunhos`, `base-indexada`, `controle` |
| 4 | Repositório de Ideias (RIC) (`/ideias`) | Dia a dia | — |
| 5 | Protótipos (`/prototipos`) | Carro | — |
| 6 | Subsistemas (`/subsistemas`, + `/subsistemas/[id]`) | Carro | — |
| 7 | Engenharia (`/engenharia`) | Carro | `modelo-cad`, `documentacao` (padrão), `mapa-dependencias`, `testes`, `conhecimento` |
| 8 | Oficina e estoque (`/oficina-e-estoque`) | Carro | `oficina` (padrão), `ferramentas`, `estoque` |
| 9 | Financeiro (`/financeiro`) | Gestão | `financeiro` (padrão), `compras`, `patrocinios` |
| 10 | Equipe (`/equipe`, + `/equipe/membros/[id]`) | Gestão | `membros` (padrão), `pilotos`, `processos-seletivos` |
| 11 | Competições (`/competicoes`) | Gestão | — |
| 12 | Administração (`/administracao`) | Gestão | `relatorios`, `configuracoes`, `administracao` (padrão) |

**Mapa antigo → novo** (redirect 307 em `next.config.js`, espelho de
`LEGACY_REDIRECTS` em `lib/nav.ts`, conferido por `npm run test:nav`):
`/dashboard` → `/inicio?aba=dashboard` · `/minhas-atividades` →
`/inicio?aba=minhas-atividades` · `/calendario` →
`/inicio?aba=calendario` · `/comunicados` → `/inicio?aba=comunicados` ·
`/lembretes` → `/inicio?aba=lembretes` · `/modelo-cad` →
`/engenharia?aba=modelo-cad` · `/testes` → `/engenharia?aba=testes` ·
`/conhecimento` → `/engenharia?aba=conhecimento` ·
`/mapa-dependencias` → `/engenharia?aba=mapa-dependencias` · `/oficina`
→ `/oficina-e-estoque?aba=oficina` · `/ferramentas` →
`/oficina-e-estoque?aba=ferramentas` · `/estoque` →
`/oficina-e-estoque?aba=estoque` · `/compras` →
`/financeiro?aba=compras` · `/patrocinios` →
`/financeiro?aba=patrocinios` · `/membros` → `/equipe?aba=membros` ·
`/pilotos` → `/equipe?aba=pilotos` · `/processos-seletivos` →
`/equipe?aba=processos-seletivos` · `/relatorios` →
`/administracao?aba=relatorios` · `/configuracoes` →
`/administracao?aba=configuracoes`. Prévias removidas caem no módulo real
mais próximo do assunto, sem 404 e sem fingir função:
`/futuro/telemetria` → `/engenharia?aba=testes` ·
`/futuro/conformidade` → `/engenharia?aba=mapa-dependencias` (o Radar de
Gargalos cobre o radar) · `/futuro/passaporte` → `/equipe?aba=membros` ·
`/futuro/garagem-virtual` → `/engenharia?aba=modelo-cad` ·
`/futuro/calango-ai` → `/cali?aba=conversa`. As demais rotas antigas
(`/inicio`, `/projetos`, `/cali`, `/ideias`, `/prototipos`,
`/subsistemas`, `/engenharia`, `/financeiro`, `/equipe`, `/competicoes`,
`/administracao`) são as próprias bases de hub e continuam valendo sem
redirect.

A aba **Compras** aceita também quem só tem
`purchases.request`/`purchases.approve` (o módulo já aceitava quem só
solicita). Nenhuma permissão da matriz mudou na R1, e schema/migrations e
dados `[DEMO]` ficaram intactos.

## Módulos: Completo / Parcial

Selo honesto em cada aba e em cada tela (fonte única: `lib/nav.ts`).

**Completo** (fluxo funcional nesta entrega; demo e, onde viável, Supabase):

- Dashboard de prazo (contagem regressiva grande para o próximo
  marco/competição **derivado do registro cadastrado** — no demo é um marco
  `[DEMO]` com data futura relativa, nunca uma data oficial inventada; KPIs
  e progresso por subsistema derivado das tarefas, na cor fixa de cada um),
  Comunicados, Calendário, Minhas atividades, **Repositório de Ideias
  (RIC)** — hub replicando o site atual do RIC (seção abaixo), com lista
  interna, adoção e apoio/voto da equipe — e
  **Lembretes** (data, responsável, ligação opcional a tarefa/competição,
  pendente/feito; próximos no dashboard)
- Protótipos (inclui “Protótipo 4x4 — em construção” [DEMO]), Subsistemas
  (7 configuráveis, com cor fixa editável, + página individual),
  Projetos/Atividades em 4 visões — Kanban drag-and-drop, lista em árvore
  recolhível por subsistema, calendário mensal de tarefas (fração
  concluída/total por dia, mini-barra, pontos coloridos, painel “Hoje” e
  atalho pendentes/em atraso) e linha do tempo/Gantt (barras por
  subsistema na cor, marcos destacados, linha de hoje e do próximo prazo,
  zoom semana/mês/trimestre); Backlog/A fazer/Em andamento/Em revisão/
  Bloqueado/Concluído; responsáveis (incl. “+ Sou eu”), prazos, prioridades,
  **dependências entre tarefas** (inclusive de outro subsistema) e
  **marcos** que liberam dependentes; **busca e filtros combináveis na URL**,
  **detalhe da tarefa** com comentários/checklist/links de evidência/
  histórico e **página do projeto** em `/projetos/[id]` (seção P1+P2 abaixo)
- Estoque (categorias, entrada/retirada/devolução/reserva/ajuste autorizado,
  nunca negativo, histórico com responsável e data/hora, localização física,
  alerta de mínimo, busca/filtros, exportação CSV)
- Membros — "Nossa equipe" (diretório em cards/tabela/organograma,
  cadastro em 6 etapas, perfil individual, autocadastro, completude,
  carteirinha, modo emergência, importação CSV, exportação auditada;
  seção própria abaixo)

**Parcial** (estrutura coerente + CRUD simples real; falta profundidade):

- Documentação (registro/versionamento; upload PDM é evolução —
  buckets já previstos), **Mapa de Dependências**
  (`/engenharia?aba=mapa-dependencias`, seção própria abaixo: grafo das
  entidades cadastradas com 8 visões, foco, impacto, gargalos, CPM e
  What If? — parcial porque a migration 0010 nunca rodou num Supabase
  real, cliques no canvas não foram exercitados em navegador nesta
  entrega e o CPM cobre só FS), **Modelo CAD** (`/engenharia?aba=modelo-cad`,
  seção própria
  abaixo: viewer 3D/2D normal/explodida por subsistema, download do atual
  e upload com versões — parcial porque o CAD real ainda não foi enviado,
  STEP não tem preview no navegador e a migration 0008 nunca rodou num
  Supabase real), Testes e qualidade (validações + não
  conformidades), Oficina (situação do ferramental; agenda de bancadas é
  evolução), Ferramentas
- Compras **por subsistema** (agrupamento na cor fixa, total estimado geral
  e por grupo derivado dos registros — rejeitadas fora do total —, status
  inline para quem aprova, mantendo solicitação → aprovação → recebimento;
  cotações detalhadas são evolução),
  Financeiro (lançamentos restritos; orçamento por categoria tem tabela, sem
  tela dedicada), Patrocínios (funil; interações têm tabela, sem tela)
- Pilotos (restrito), Processos seletivos (processos + candidatos por etapa;
  formulário público é evolução), Competições (contagem regressiva derivada
  da data cadastrada; checklist tem tabela, sem tela), Base de conhecimento
  (artigos wiki)
- Relatórios (resumos + CSV), Configurações (perfil/senha/tema/desativação),
  Administração (pendentes, convites, temporadas, matriz; consulta de
  `audit_logs` é evolução — a gravação já existe)

**Planejado**: nenhum módulo planejado na navegação desde a R1
(2026-12-23). As prévias superadas (Telemetria, Radar de conformidade,
Passaporte do bajeiro) foram removidas e a aba Em breve saiu da
Administração; as rotas antigas `/futuro/*` redirecionam para o módulo
real mais próximo (mapa na seção de navegação). A antiga prévia
**Garagem virtual** evoluiu para a aba Engenharia › Modelo CAD e a prévia
**CalangoAI** virou o hub **CalangoGPT** (`/cali`), sem rota morta.

## Ideias do cronograma incorporadas (2026-12-23)

A pedido de Marcelo, as ideias do Cronograma Pré-Teste Baja entraram no
Calangoverso — **só as ideias**: nenhuma tarefa nem nome real daquele
cronograma foi importado; os dados seguem `[DEMO]` marcados.

- **Cor fixa por subsistema em tudo** (cards de progresso, Kanban, lista,
  calendário, Gantt, compras e estoque): Powertrain laranja `#F97316`,
  Suspensão e Direção azul `#3B82F6`, Freios rosa `#EC4899`, Eletrônica
  ciano `#06B6D4`, Estrutura verde `#22C55E` — as 5 do cronograma. Os 2
  extras dos 7 times são decisão nossa: **Ergonomia roxo `#A855F7`** e
  **Gestão amarelo `#FFCC00`** (a cor da equipe, também usada no “Geral”,
  como no cronograma). A cor é campo do subsistema (`subsystems.color`,
  validado em hex na migration 0006) e editável no cadastro do subsistema;
  a cor cadastrada vence o padrão do slug (`lib/schedule.ts`).
- **Dashboard de prazo**: contagem regressiva do próximo marco (tarefa com
  `is_milestone`) ou competição, o que vier antes, sempre derivado do
  registro; KPIs e progresso concluídas/total por subsistema na cor dele.
- **Dependências e marcos**: tarefa pode depender de outra, inclusive de
  outro subsistema. Estado liberado/bloqueado é derivado e visível em
  todas as visões. **Regra de bloqueio: tarefa com dependência ainda não
  concluída não pode ser concluída** — a UI impede com aviso e o trigger
  da migration 0006 repete a regra no banco; concluir o marco libera os
  dependentes. Auto-dependência e ciclos são recusados (UI + banco), e
  excluir uma tarefa limpa quem dependia dela.
- **“+ Sou eu”** nas tarefas (card, lista, calendário e formulário):
  atribui o perfil demo atual ou o usuário logado no caminho Supabase,
  além de atribuir outra pessoa. Exige `tasks.manage` (a RLS de update só
  libera responsável já existente ou quem gerencia; responsável sem
  `tasks.manage` edita/mexe nas próprias tarefas, mas não se autoatribui).
- **Atraso derivado da data** em todas as visões e KPIs: tarefa/lembrete
  aberto com prazo passado aparece como **“Em atraso”** automaticamente.
  Não existe status manual de atraso (o status “Bloqueado” do Kanban segue
  existindo como coluna de fluxo, distinto do bloqueio por dependência).
- **Ideias e Lembretes sem permissão nova** (a matriz segue com 44):
  membro ativo cria ideia/lembrete e apoia ideias; editar/excluir é do
  autor/criador ou de quem modera (`knowledge.manage` / `calendar.manage`),
  com a RLS da 0006 repetindo a regra e negando sessão nula. (Os status
  genéricos citados na entrega do cronograma foram substituídos pelos do
  RIC na migration 0007 — seção abaixo.)

## Projetos P1+P2 — detalhe da tarefa e página do projeto (2026-12-23)

Pedido de Marcelo: “Aplica P1 + P2: detalhe da tarefa e página do projeto”
(revisão em `~/workspace/calango-hub-brief/REVISAO-PROJETOS.md`). Nada foi
removido: Kanban/lista/calendário/Gantt, dependências com bloqueio (UI +
trigger), marcos, atraso derivado, “+ Sou eu”, cor por subsistema,
permissão por aba, RIC e Modelo CAD seguem como estavam.

**P1 — ajustes rápidos e busca/filtros**

- Criar tarefa a partir de uma coluna nasce **naquela coluna**; cada coluna
  tem “+ Nova” no rodapé. Status também é editável no formulário.
- Concluir grava **quando e quem** (`completed_at`/`completed_by`, migration
  0009); **reabrir limpa os dois com null explícito** no update (demo e
  Supabase) e o trigger `guard_task_completion` repete a regra no banco.
- Validação **início ≤ prazo** (tarefa e projeto, com mensagem; o check da
  0006 segue no banco); escolher o projeto **herda o subsistema** dele
  (editável depois); excluir tarefa/projeto pede **confirmação**.
- **Filtro de protótipo do topo é estrito** (decisão): com protótipo
  selecionado, só aparecem tarefas de projetos daquele protótipo — tarefa
  sem projeto fica fora. A aba rotula isso num aviso com “Limpar protótipo”.
- Seletores de dependência e responsáveis **com busca**; dependências
  listam primeiro as abertas do mesmo projeto, depois do mesmo subsistema,
  concluídas por último, sem auto-dependência nem ciclo.
- Cartão do Kanban leve: “Mover para” saiu do cartão e vive no **menu de
  ações**; prioridade com rótulo acentuado (Crítica em vermelho sólido);
  contagem de comentários e checklist x/y no cartão.
- **Busca** (título + descrição, sem acento) e **filtros combináveis**
  (subsistema, responsável, prioridade, projeto, status, só
  atrasadas/bloqueadas/sem responsável) valem nas **4 visões**, com
  contagem “X de Y”, limpar filtros e **ordenação por prazo ou prioridade**
  dentro da coluna/lista. Tudo refletido na **query da URL**
  (`?q=&responsavel=&prioridade=&projeto=&status=&subsistema=&atrasadas=1&
  bloqueadas=1&sem_responsavel=1&ordem=prioridade&visao=lista`), então o
  link é compartilhável e voltar do projeto preserva os filtros.

**P2 — detalhe, comentários, checklist, página do projeto, mobile**

- Clicar numa tarefa abre o **detalhe** (não o formulário): todos os campos,
  marco, atraso em dias, dependências e dependentes com estado (clicáveis),
  ações editar/mover/concluir/reabrir/“+ Sou eu” conforme permissão.
  Fecha por X, backdrop ou Esc — inclusive com edição/confirmação
  aninhadas (pilha de modais: Esc fecha só o do topo) — e não reabre
  sozinho: o `?tarefa=<id>` sai da URL ao fechar (deep link continua
  abrindo ao colar a URL).
- **Comentários** na tabela `task_comments` que já existia: listar com
  autor/data, comentar como si mesmo (membro ativo com cargo, regra da
  RLS), excluir o próprio ou com `tasks.manage`, contagem no cartão.
  Comentário não se edita (sem policy de update, de propósito).
- **Checklist estruturado** (`task_checklist_items`, decisão: em vez de
  subtarefa — item marcável com quem/quando concluiu; subtarefa com
  responsável/prazo próprios fica para evolução se a equipe pedir):
  adicionar/marcar/remover, x/y e barra no detalhe e no cartão.
- **Links de evidência** (`task_links`): rótulo + URL http(s) validada.
  **Upload de anexo de tarefa não entra** (limite declarado): o padrão
  existente de upload é o bucket privado de documentos/Modelo CAD, sem tela
  genérica de anexo — evidência é link (foto/vídeo/planilha) por enquanto.
- **Histórico auditável** (`task_history`): gravado só por trigger no
  Supabase (cliente não tem insert/update/delete) e pelo store no demo —
  criação, status, conclusão/reabertura, campos editados, comentário,
  checklist e link, com ator e data. Começa a registrar a partir da 0009;
  **passado anterior não é inventado** (criação/conclusão antigas aparecem
  dos campos da própria tarefa).
- **Página do projeto** em `/projetos/[id]`: progresso derivado, próximo
  marco/prazo, tarefas (busca local, detalhe ao clicar, nova tarefa já no
  projeto), **compras ligadas com total** (rejeitadas fora; campo Projeto
  no formulário de Compras, herdando o subsistema), **documentos ligados**
  (campo Projeto em Documentação), subsistema/protótipo/responsável/datas,
  editar/**arquivar** (arquivado some da lista da aba, com opção de
  mostrar; desarquivar volta) e excluir com confirmação (tarefas/compras/
  documentos são desvinculados, não apagados). **Status do projeto é
  derivado das tarefas** (Sem tarefas/Planejado/Em andamento/Concluído);
  só **Pausado** e **Arquivado** são decisões manuais gravadas, rotuladas
  como manuais na tela — texto de status legado é ignorado.
- **Mobile**: botões avançar/voltar status no cartão e no detalhe (toque,
  sem depender do arrastar HTML5), coluna Concluído recolhível (começa
  recolhida em tela pequena; toda coluna recolhe pelo cabeçalho), detalhe
  em folha de tela pequena sem overflow horizontal da página (Kanban rola
  na horizontal como antes).
- **Permissões** (UI reflete, RLS decide): criar tarefa exige
  `tasks.manage`; editar/mover/checklist/links é de `tasks.manage` **ou do
  responsável** da tarefa (mesma regra de `tasks_update` e de
  `can_write_task` na 0009); comentar é de membro ativo com cargo;
  projeto (criar/editar/arquivar/excluir) exige `projects.manage`. Sessão
  nula é negada explicitamente nas policies novas.
- Lógica pura em `lib/projects.ts`, exercitada por
  `npm run test:projects` (filtros/busca/ordenação/URL, datas,
  `completed_at`, checklist, comentários/permissões, progresso/status do
  projeto, seed e migration 0009). Seed `[DEMO]` com
  comentários/checklist/link/histórico numa tarefa (demo local e
  `supabase/seed.sql`).

## Repositório de Ideias (RIC) — réplica do site atual (2026-12-23)

O módulo **Ideias** (`/ideias`) virou o hub do RIC da CalangoTec, replicando
as funções e os redirecionamentos do site atual (Google Sites “2026.2”,
inventariado somente leitura em 2026-12-23) **na identidade do
Calangoverso** (preto `#0A0A0A`/amarelo `#FFCC00`, Barlow Condensed +
Inter) — não no tema claro do Google Sites:

- **Cabeçalho**: selo “2026.2” + título “Repositório de Ideias”
  (grafia CalangoTec).
- **4 botões amarelos**, nesta ordem e com estes rótulos, abrindo em nova
  aba (`target="_blank"`, `rel="noopener noreferrer"`): “Template de
  apresentação”, “RIC atual”, “Materiais RIC” e “Agenda e ata”, com os
  destinos exatos do site atual.
- **Acordeão “Fluxo de uso do RIC”** fechado por padrão, com as 5 etapas
  (submissão/adoção → avaliação inicial em até 1 dia útil → classificação
  → execução acompanhada pela Capitania → implementação/encerramento,
  materiais na pasta).
- **2 formulários Google incorporados** lado a lado (empilham no celular),
  “Submeter RIC” e “Adote uma ideia”, cada um com link “abrir em nova
  janela” para a URL exata, `iframe` com altura útil, `loading="lazy"` e
  título acessível. O Calangoverso **não envia nada** aos formulários:
  quem envia é a pessoa, no Google, preservando o fluxo de dados atual da
  equipe. “Submeter RIC” exige **login institucional**: sem conta SENAI
  CIMATEC o quadro pede login e o caminho é o link em nova janela —
  nenhum envio é simulado.
- **Lista interna do RIC** (CRUD adaptado, vale no demo/localStorage e no
  caminho Supabase): **Nº do RIC** sequencial visível, título, descrição,
  autor **nome + cargo** (Trainee/Membro/Líder/Gerente/Capitão),
  subsistema opcional na cor fixa dele, status do RIC (**Em espera,
  Desenvolvimento, Execução, Velha, Implementada** — substituindo os
  genéricos), votos/apoio e ação **“Adotar ideia”** (Nome e Sobrenome,
  Cargo e Nº do RIC pré-preenchido) que registra adotante nome/cargo/data
  e move a ideia para **Desenvolvimento** (depois é avisar o responsável
  do RIC para reservar agenda, como no fluxo).
- **Regra “Velha”**: derivada na exibição — ideia em “Em espera” há **30
  dias** ou mais (`waiting_since`) aparece como Velha sem rotina manual, e
  ainda pode ser adotada; voltar para “Em espera” reinicia a contagem.
  **Implementada** sai da lista ativa para a aba **“Implementadas”**.
- **URLs como configuração**: as 6 URLs externas (4 botões + 2
  formulários) vivem numa única constante documentada, `RIC_URLS` em
  `lib/ric.ts` — para trocar um destino, altere só ali. A lógica pura
  (status efetivo, adoção, separação das implementadas, numeração,
  mapeamento de status antigos) também está em `lib/ric.ts` e é exercitada
  por `npm run test:ric`, que confere as 6 URLs caractere a caractere
  contra o inventário quando ele está presente.
- **Migration 0007** (`0007_ric_repositorio_ideias.sql`, depois da 0006,
  sem quebrar 0001–0006): `ric_number` sequencial (sequence + unique +
  imutável, backfill em ordem de criação), `author_name`/`author_role`,
  `adopter_name`/`adopter_role`/`adopted_at`, `waiting_since`, status
  novos com migração dos antigos (**nova → em_espera; em_analise →
  desenvolvimento; aprovada → execucao; arquivada → velha**), RPC
  `adopt_idea` (security definer + membro ativo; quem adota em geral não
  é o autor), trigger de integridade (Nº imutável, reinício da contagem
  ao entrar em espera, campos de adoção só pela RPC ou por quem modera),
  RLS coerente com a 0006 negando sessão nula e auditoria pelo
  `log_audit()` existente. **Sem permissão nova**: a matriz segue com
  9 cargos/44 permissões e Financeiro/Pilotos restritos como estão.
- **Seed demo adaptado**: ideias `[DEMO]` em cada status do RIC, com datas
  relativas — inclusive uma em espera há 45 dias exercitando a Velha
  derivada — no modo demonstração e em `supabase/seed.sql`.
- **Não verificado por login institucional**: o conteúdo interno dos
  destinos 1–5 (template, planilha “RIC atual”, pasta “Materiais RIC”,
  planilha “Agenda e ata” e os campos exatos do formulário “Submeter
  RIC”) cai em login Google sem conta institucional e **não foi
  verificado**; só os destinos, rótulos e o fluxo público foram
  replicados. Nada foi enviado aos formulários, nenhum login foi feito e
  o site atual do RIC não foi alterado.

## Modelo CAD — download e pré-visualização (2026-12-23)

A aba **Modelo CAD** (`/engenharia?aba=modelo-cad`, hub Engenharia;
rota antiga `/modelo-cad` redireciona; evolui/substitui a
prévia Garagem virtual, cuja rota antiga redireciona para cá) responde ao
pedido de Marcelo: baixar o modelo atual do projeto e pré-visualizar no
site em 3D, 2D, normal, explodida, completo e por subsistema.

**Não há CAD oficial neste pacote e nenhum modelo foi inventado como
oficial.** A aba nasce com um **modelo demo procedural [DEMO]** (montagem
esquemática tipo Baja de primitivas three.js — gaiola/chassi tubular,
motor + CVT, bandejas + 4 rodas, discos/pinças, caixa/bateria/farol,
banco/volante; Gestão sem peça física, declarado na tela) e o fluxo real é
o **upload do modelo atual pela equipe**, que vira o "modelo atual" para
ver e baixar.

- **Visualizador 3D** (`three` 0.188, dynamic import `ssr:false`, fora do
  bundle das outras rotas): orbitar, zoom e pan com mouse e toque, grade
  técnica, iluminação e fundo escuro da identidade. **Vistas 2D**
  ortográficas Frente/Topo/Lateral do mesmo modelo (mesmas cores,
  isolamento e explosão), com cotas da caixa envolvente derivadas do
  modelo (largura/comprimento/altura do modelo montado; unidade declarada:
  unidades do arquivo, sem conversão — no demo, unidades esquemáticas
  aprox. metros).
- **Normal × explodida**: botões + slider 0–100% com animação suave,
  separando os grupos de subsistema em eixos definidos (`lib/cad.ts`).
- **Por subsistema**: os 7 com cor fixa (Powertrain `#F97316`, Suspensão e
  Direção `#3B82F6`, Freios `#EC4899`, Eletrônica `#06B6D4`, Estrutura
  `#22C55E`, Ergonomia `#A855F7`, Gestão `#FFCC00`) — mostrar/ocultar,
  isolar um, voltar ao modelo completo; clicar numa peça destaca e mostra
  nome + subsistema. As cores originais do arquivo são substituídas pelas
  cores fixas de propósito: a leitura por subsistema é o objetivo da aba.
- **Download do modelo atual** em destaque, com nome, formato, tamanho,
  data e quem enviou. No demo, baixa um **STL gerado da cena** chamado
  `calangoverso-modelo-cad-DEMO.stl` (montado, completo, na escala do
  modelo demo); após upload, baixa o **arquivo original**.
- **Upload com permissão existente, sem permissão nova** (matriz segue
  9 cargos/44): ver/baixar = `engineering.view`; enviar e trocar o atual =
  `engineering.manage` (gerente, líder de subsistema, capitania,
  administrador). **GLB/GLTF, STL e OBJ** têm pré-visualização imediata
  (loaders do `three/examples`). **STEP/STP** e outros CAD nativos
  (IGES, SLDPRT/SLDASM, IPT/IAM, CATPart, PRT, X_T etc.) são aceitos para
  **armazenar e baixar, sem pré-visualização** — aviso honesto na tela:
  para ver no navegador, exportar GLB/STL/OBJ do software CAD. Limite de
  150 MB por arquivo enviado, declarado na tela.
- **Otimização automática de GLB/GLTF no navegador** (2026-12-24, o GLB
  real passa de 100 MB e o Storage Free recusa >50 MB): antes do upload,
  `lib/cad-optimize.ts` (@gltf-transform + meshoptimizer, dynamic import)
  roda dedup/prune/weld, simplify na medida da meta de 45 MB, resize de
  texturas (2048px) e quantização; se não bastar, segunda passada agressiva
  (simplify forte, textura 1024px, compressão meshopt — decoder embutido
  do three.js no viewer, sem CDN). Acima de 50 MB mesmo otimizado, o upload
  nem é tentado e a tela explica. A prévia é a versão leve (com perda de
  triângulos, declarado); campo opcional **link do arquivo completo no
  Google Drive** (validado https drive/docs.google.com) fica guardado na
  versão e o download baixa dele. `cad_models.size_bytes` = tamanho no
  Storage (otimizado); `original_size_bytes` e `external_url` vêm da
  **migration 0017** — sem ela, o upload registra sem esses campos e avisa
  (rode o SQL e envie de novo para guardar o link). STL/OBJ e formatos
  só-download não passam pelo otimizador.
- **Agrupamento automático por nome**: peça/grupo cujo nome contém o
  subsistema (normalizando acento, caixa, separadores e camelCase; vence
  o termo mais longo — "steering wheel" é Ergonomia, "pedal de freio" é
  Freios) entra no grupo dele, inclusive pelo nome do grupo ancestral.
  Sem nomes reconhecíveis, tudo é "modelo completo", a separação é
  declarada indisponível e **nenhum agrupamento é inventado**. Upload
  também pode ser declarado como sendo de um subsistema só. STL é malha
  única: só separa pelo nome do arquivo. GLTF com recursos externos pode
  não abrir — **GLB (arquivo único) é o formato preferido**.
- **Versões**: histórico com atual + anteriores, download de cada uma,
  pré-visualização de versão anterior sem trocar o atual, e "tornar
  atual" só com `engineering.manage`.
- **Demo local sem Supabase**: upload funciona na sessão via object URL,
  declarado na tela que **não persiste** sem backend (some ao recarregar).
  **Com Supabase**: arquivo no bucket privado `documentos` (0005, prefixo
  `modelo-cad/` — políticas já eram `engineering.view/manage`, nenhum
  bucket novo), metadados em `cad_models`, download/preview por URL
  assinada e troca do atual pela RPC transacional
  `set_current_cad_model` (nunca dois "atuais"; índice único parcial +
  lock + trigger barrando update direto de `is_current`). RLS nega sessão
  nula; sem policy de delete (histórico preservado); auditoria pelo
  `log_audit()` existente.
- **Migration 0008** (`0008_modelo_cad.sql`, depois da 0007, sem quebrar
  0001–0007): `cad_models` com nome, arquivo original, formato, tamanho,
  bucket/caminho Storage, subsistema opcional, protótipo opcional,
  `is_current`, `uploaded_by` e timestamps.
- **Como subir o modelo real**: exporte a montagem do CAD como **GLB**
  nomeando peças/grupos com o subsistema (ex.: "Estrutura – gaiola",
  "Powertrain – motor", "Freios – pinça"), entre com um cargo com
  `engineering.manage`, abra **Modelo CAD → Enviar novo modelo**, escolha
  o escopo (completo ou um subsistema) e o arquivo — ele vira o atual na
  hora. Se a equipe preferir arquivar o STEP, envie o STEP (download) e,
  para a pré-visualização, uma exportação GLB/STL/OBJ ao lado.
- **Teste**: `npm run test:cad` exercita a lógica pura de `lib/cad.ts`
  (agrupamento por nome, explosão, cotas/vistas 2D, formatos, validação do
  link do Drive) e o pipeline de otimização com GLB sintético denso
  (53,2 MB → 8,8 MB, reabre com peças nomeadas preservadas). Cliques no
  viewer em navegador e a otimização do GLB real de 100+ MB **não foram
  exercitados** nesta entrega (ver Limitações).

## Mapa de Dependências (2026-12-23)

Aba **Engenharia › Mapa de Dependências**
(`/engenharia?aba=mapa-dependencias`, alias `/mapa-dependencias`; a sidebar
sidebar com 12 hubs desde a R1). Atalho **“Ver no mapa”** em Protótipos, Subsistemas
(lista e página), Projetos (cartão e página), detalhe da tarefa, Estoque,
Compras, Documentação, Validações e Competições — abre centrado/focado na
entidade via `?foco=tipo:id` (só aparece para quem tem `engineering.view`).
Requisitos não têm coleção na interface hoje, então não viram nó inventado.

**O que é o grafo.** Nó = entidade **real cadastrada** (demo = `[DEMO]`):
protótipos, subsistemas, projetos, tarefas, marcos, itens de estoque,
documentos, compras, membros ativos, competições e validações. Relação
derivada de FK (`project.subsystem_id`, `document.project_id`, …) e de
`tasks.depends_on_ids` nasce sozinha e **não é recadastrada**; relação
manual vive em `entity_relationships`. Nada de entidade/relação oficial
inventada. **Financeiro, pilotos, patrocínios e seletivos não são nós** —
restrito não vaza por grafo, busca, impacto ou exportação; valor de compra
e e-mail/telefone de membro também ficam fora do nó/painel/exportação.

**Convenções.** Aresta temporal aponta **predecessora → sucessora** (a
sucessora depende da predecessora). Estrutural: pai → filho (`CONTEM`);
`RESPONSAVEL_POR`: membro → registro; `DOCUMENTADO_POR`: registro →
documento; `VALIDADO_POR`: registro → validação. Tipos de relação:
`PERTENCE_A, CONTEM, DEPENDE_DE, BLOQUEIA, RELACIONADO_A, UTILIZA, REQUER,
DOCUMENTADO_POR, VALIDADO_POR, RESPONSAVEL_POR, FORNECIDO_POR,
FINANCIADO_POR, SUBSTITUI, REVISA, ASSOCIADO_A, AFETADO_POR`. Estilos:
estrutural contínua, temporal tracejada, informativa pontilhada, bloqueio
ativo vermelho com ⚠, seleção/impacto amarelos, setas sempre, rótulos
liga/desliga. Nó tem ícone + cor + status (subsistema mantém a cor fixa
dele; tarefa/projeto herdam a do subsistema), compacto/detalhado
alternável e detalhado automático ao aproximar.

**Canvas.** Zoom (roda/pinça/botões/teclado, indicador % e botão 100%),
pan, arrastar nós (mover **não** altera relação), seleção simples e
múltipla (Shift+clique), ajustar à tela, minimapa clicável (nó e fundo),
tela cheia, busca com debounce + resultados agrupados, layout automático,
fixar nó, expandir/recolher vizinhos, menu de contexto (botão direito),
abrir registro original, **criar conexão arrastando do botão + do nó até
outro nó** com prévia curva, alvo destacado e menu de tipo (manual grava
direto validando permissão/duplicada/ciclo; temporal abre FS/SS/FF/SF),
clicar numa aresta manual/temporal edita/exclui com confirmação e aresta
derivada é declarada não editável, desfazer/refazer layout (Ctrl+Z/Y).
Teclado: `Ctrl+K`/`Cmd+K` busca agrupada por tipo (↑↓+Enter), `?` lista os
atalhos reais, `Alt+←/→` volta/avança entre selecionados, setas movem o
selecionado, `+`/`-` zoom, `0` ajusta, `Esc` limpa. Lista/árvore
alternativa agrupada por subsistema (celular/teclado);
`prefers-reduced-motion` respeitado (sem pulso de bloqueio nem transição);
temas claro/escuro com cores de tipo revisadas p/ contraste no claro.

**M1 — navegação (revisão 2026-12-23).** **Toolbar flutuante sobre o
canvas** (busca, seletor segmentado de visões com ícone + nome curto +
tooltip, Filtros, Foco, “Mostrar tudo”, menu **⋯** com exportar
PNG/SVG/CSV/JSON/PDF-impressão, copiar link, salvar visualização,
lista/árvore, detalhado/rótulos, agrupar membros, expandir/recolher
clusters, layout automático, desfazer/refazer, tela cheia e atalhos) —
o canvas ficou mais alto (78dvh) e a toolbar quebra em linhas no celular.
**Última visão lembrada por usuário** (localStorage por id). **Entrada
leve**: havendo bloqueio abre em **Bloqueios**; senão foca o **protótipo
ativo** (profundidade 2); o aviso explica o recorte e **“Mostrar tudo”**
é explícito. O corte invisível de 120 nós saiu: no recorte amplo os nós
viram **clusters recolhíveis por subsistema com contagem** (e
bloqueados/atrasados no cartão; clique expande) — nenhum nó some sem
explicação; com filtro/foco/visão Bloqueios/Crítico o recorte aparece
direto. **Breadcrumb de foco/histórico** de seleção com voltar/avançar.

**M2 — estética.** **Hierarquia de nó** por grau/criticidade (marco,
bloqueio, crítico e cluster maiores; isolado discreto), **LOD de rótulo
por zoom** (longe: ícone + nome; perto: detalhado; rótulo de aresta só a
partir de 55% ou selecionada), **anel amarelo** no selecionado com
vizinhos acesos e resto esmaecido. **Arestas curvas suaves**, opacidade
menor fora do foco/seleção, seta menor, **pulso discreto** no bloqueio
ativo (desliga com movimento reduzido), grade de pontos sutil e vinheta
leve. **Legenda recolhível no canvas** (tipos presentes + estilos de
linha). **Transição animada** dos nós entre layouts/visões (desliga com
movimento reduzido; arrastar não atrasa) e painel lateral deslizante.
**Mini-cartão de hover**: status, prazo, responsáveis, conexões e
bloqueio/atraso sem abrir o painel.

**8 visões** (trocar mantém filtros): Global, Hierárquica
(Protótipo → Subsistemas → Projetos → Atividades), Orgânica, Radial,
Fluxo, Por subsistema, Bloqueios, Caminho crítico. **Modo Foco** com
profundidade 1/2/3/todos, predecessores/sucessores/ambos, esmaecer fora do
foco e navegar clicando mantendo o foco. **Filtros combináveis**:
protótipo, subsistema, projeto, tipo de entidade, tipo de relação, status,
prioridade, responsável, atrasadas, bloqueadas, críticas, sem responsável,
sem conexões e **vence em até N dias** — com limpar e contagem visível.

**M3 — função.** **Painel inferior em abas** (Radar | Impacto | What If? |
Caminho crítico) em vez de seções empilhadas; **painel lateral em abas**
(Detalhes | Relações | Histórico — cabeçalho do nó é contexto comum).
**Presets de pergunta**: “O que está bloqueando o carro?” (Bloqueios no
protótipo ativo + Radar), “O que vence esta semana?” (prazo ≤ 7 dias,
atrasados incluídos, em Fluxo) e “Quem está sobrecarregado?” (membros
expandidos + **carga derivada rotulada** do cadastro — tarefas abertas
com peso p/ bloqueadas/atrasadas; não é avaliação de desempenho).
**Estado compartilhável na URL** (visão/filtros/foco/profundidade/direção/
selecionado/zoom/clusters/membros; `?foco=` do “Ver no mapa” continua
válido) com botão “Copiar link deste estado” no menu ⋯ e restauração ao
abrir. **Visualização salva pessoal ou da equipe** (nome, filtros, visão,
viewport, posições/fixados, clusters expandidos e agrupamento no config;
equipe: `engineering.view` lê, dono edita/exclui, criar exige
`engineering.manage` — migration 0011; nó restrito não vaza pela view
porque o grafo é filtrado por permissão ao aplicar).
**Membros agrupados por padrão** (um nó “Membros de X · N” por
subsistema; busca/responsável filtrado/selecionado ficam individuais;
desempenho conferido com 171+ nós na lógica pura).

**Dependências temporais FS/SS/FF/SF** com lag (pode ser negativo),
justificativa e criticidade, **sem ciclo temporal** (validado na aplicação
e no banco; relação informativa pode ciclar). Fonte da verdade da
membresia continua sendo `tasks.depends_on_ids` (0006);
`task_dependencies` guarda os metadados do par e o trigger da 0010
sincroniza os dois lados (inserir lá adiciona o id; excluir lá remove).
Par presente só em `depends_on_ids` aparece como FS sem metadados, sem
duplicar aresta; a 0010 faz backfill FS dos pares existentes.

**Análises** (lógica pura em `lib/graph.ts`, testada por
`npm run test:graph`): **Radar de Gargalos heurístico** (rotulado como
tal: dependentes travados, atraso, estoque no mínimo, compra pendente,
sobrecarga, marco liberador; severidade, afetados, responsáveis, prazo,
clique centra); **Análise de Impacto BFS/DFS** respeitando direção e
significado — diretos/indiretos, subsistemas/projetos/marcos/responsáveis,
caminhos destacados, confirmado × potencial (via relação informativa) ×
desconhecido (sem prazo/responsável); **What If? isolado** (atraso de N
dias, compra atrasada, remoção de tarefa, dependência nova; atual ×
simulado; salvar simulação é opcional e isolado — nada é aplicado sem
confirmação explícita e permissão, e aplicar continua sendo editar o
cadastro); **CPM só com FS** (declarado na tela: SS/FF/SF fora do cálculo,
durações de início/prazo planejados, marco = 0, cedo/tarde, folgas
total/livre, duração estimada, cadeia crítica; sem data, a tarefa fica
fora e é listada — duração não é inventada). **Indicadores clicáveis**
derivados do grafo. **Exportar PNG/SVG/CSV/JSON** do recorte visível, com
título/legenda/data/filtros; **PDF via impressão** do navegador (declarado
no botão). **Mascote transparente** com dicas contextuais por evento
`GRAPH_*` (texto fixo, sem fingir IA; fechar e “não mostrar” persistem).

**Permissões.** Nó/relação só para quem pode ver a entidade (compra: quem
só solicita vê só as próprias, como na RLS existente). Criar/editar/excluir
relação manual exige **gestão de pelo menos uma das áreas** envolvidas +
leitura das duas (relação entre áreas é o caso principal); dependência
temporal exige `tasks.manage`; exclusão manual é lógica e registrada. No
demo isto reflete o perfil selecionado; com Supabase quem decide é a RLS
da 0010 (`graph_can_view_entity`/`graph_can_manage_relation`, sessão nula
negada explicitamente).

**Decisão tecnológica.** Avaliados `@xyflow/react` (+ ELK/`d3-force`):
trariam zoom/pan/minimapa prontos, mas são dependências novas pesadas para
um pacote que hoje só usa React/Tailwind/Lucide (+ three.js isolado no
Modelo CAD), com modelo de nós/arestas próprio que brigaria com os tipos
tipados, permissões e layouts por visão daqui, e ELK ainda somaria um
layout engine externo. **Decisão: canvas próprio** — SVG para arestas/
rótulos/minimapa + nós HTML acessíveis, layouts próprios em `lib/graph.ts`
(hierárquico em camadas por tipo, fluxo por caminho mais longo, radial por
anéis BFS, por subsistema em clusters, orgânico/global por força simples
determinística com semente pelo id, fixados respeitados). Custo: interação
é código nosso para manter (testado na lógica pura; cliques no canvas
declarados como não exercitados em navegador nesta entrega). Ganho: zero
dependência nova, bundle igual, controle total de permissão/estilo e
exportação SVG/PNG a partir do mesmo desenho.

**Banco (migrations 0010+0011, nunca rodadas num Supabase real).** A 0011
**reutiliza `graph_views`** com coluna `scope` (`pessoal`/`equipe`) em vez
de tabela nova — decisão registrada na migration: unicidade de nome por
escopo, RLS de leitura da equipe para `engineering.view`, escrita só do
dono, criação de equipe só com `engineering.manage`, posições legíveis
por quem lê a view e auditoria; aditiva, sem drop de tabela.
`entity_relationships` (validação de pontas por trigger, índice único
parcial anti-duplicada entre ativas, exclusão lógica, ciclo entre manuais
temporais recusado), `task_dependencies` (FKs cascade, único por par, lag
−365..365, ciclo recusado na união com `depends_on_ids`, sincronização de
membresia, backfill FS), `graph_views` + `graph_node_positions`,
`impact_simulations`; índices/constraints, RLS negando sessão nula em toda
policy, auditoria (`log_audit`) e limpeza de relação órfã ao excluir a
entidade. Homologar em projeto de teste antes de produção, como as demais.

## Membros — "Nossa equipe" (2026-12-23, migration 0012)

Redesign e expansão do módulo de Membros no hub **Equipe › Membros**
(`/equipe?aba=membros`, permissão `members.view_directory`), preservando
Pilotos e Processos seletivos e a navegação por `?aba=`.
Cabeçalho "Nossa equipe — As pessoas que fazem a CalangoTec acontecer",
indicadores derivados (total, ativos, inativos, trainees, lideranças,
subsistemas, cadastros pendentes) e botões novo/importar/exportar por
permissão.

**Visões** (contexto de busca/filtros preservado entre elas e no retorno do
perfil, via URL): **Cards** compactos (foto/iniciais, nome de exibição,
cargo, subsistema principal na cor fixa + adicionais, situação, ingresso,
completude para quem gerencia/é a própria pessoa, menu de ações);
**Tabela** (ordenação, paginação, seleção para exportar, colunas
configuráveis); **Organograma** interativo derivado da estrutura real
(Capitania → Gerentes → 7 subsistemas com líder/membros/trainees →
Orientadores/Conselheiros; expandir/recolher, clique abre o perfil).
Busca por nome/cargo/subsistema (+ e-mail só para quem gerencia ou a própria
pessoa) e filtros combináveis (subsistema, cargo, situação, temporada de
ingresso, liderança, trainee, completude). No mobile, cards compactos e
filtros em drawer; tema claro/escuro e identidade preto/amarelo mantidos.

**Cadastro ampliado** em formulário de **6 etapas** (Identificação, Contato,
Saúde, Emergência, Equipe, Revisão) com progresso, validação por campo,
máscaras, confirmação ao descartar e sensível **opcional**: nome
completo/exibição/foto, RG + órgão + UF (sem máscara rígida), CPF com
dígitos verificadores gravado normalizado (só dígitos, exibido mascarado
`***.***.***-12`, revelar exige finalidade e é auditado), telefone BR
(DDD/+55 normalizado), e-mail de contato ≠ e-mail de autenticação, tipo
sanguíneo único (`A+ A- B+ B- AB+ AB- O+ O-`, `nao_sei`,
`prefiro_nao_informar`) **autodeclarado e não validado clinicamente**,
alergias em 4 estados (`possui` com descrição obrigatória /
`nao_possui_conhecidas` / `nao_sabe` / `prefere_nao_informar` — desconhecido
nunca vira ausência), emergência nome/telefone/vínculo (arquitetura para
contatos adicionais, um principal), cargo, subsistema principal +
adicionais, ingresso (data/temporada), situação, curso, competências.

**Perfil individual** em rota própria `/equipe/membros/[id]` (banner, foto,
cargo, subsistema, situação, ingresso) com abas Visão geral, Dados pessoais
(permissão), Saúde (restrito), Emergência (telefone `tel:` para autorizado),
Histórico (ingresso e mudanças de cargo/subsistema/situação registradas
automaticamente por trigger/store, projetos/tarefas/treinos quando existem)
e Configurações (editar, privacidade, solicitar correção/exclusão, logs de
acesso aos próprios dados). **Autocadastro**: a pessoa vê os campos
pendentes, preenche os próprios dados e a última atualização; dado
institucional (cargo/subsistema/situação/ingresso/e-mail de login) só com
`members.manage` — autocadastro não eleva privilégio (store no demo, RLS +
trigger no Supabase). **Completude** (completo/parcial/atualização
necessária/aguardando) derivada sem penalizar "prefiro não informar"/"não
sei" e sem revelar saúde (categoria faltante é genérica: "dados
complementares"); quem gerencia pode **solicitar atualização** (notificação
sem dado sensível). **Carteirinha digital** preto/amarelo (logo, foto, nome,
cargo, subsistema, id interno, temporada, código de verificação sem dado
sensível, declarada **documento interno não oficial**; baixar PNG/imprimir).
**QR pendente declarado**: não há biblioteca leve de QR no projeto e um QR
desenhado à mão seria falso — vai o código de verificação. **Modo
emergência** (só Capitania/Orientador): nome/foto/sangue autodeclarado/
alergias/contato de emergência/última atualização, finalidade obrigatória +
log de acesso, sem diagnóstico.

**Importação CSV completa**: modelo baixável, upload, mapeamento de colunas,
prévia, validação por linha, duplicidades por e-mail/CPF (puladas e
reportadas, **nunca sobrescreve em silêncio**), inconsistências, confirmação
e resultado; sensível só com a permissão de edição da categoria; arquivo
lido em memória e **não retido**. **XLSX pendente declarado** (a biblioteca
usual soma centenas de KB ao bundle): salve a planilha como CSV.
**Exportação** geral/por subsistema/ativos/para competição (ainda sem lista
de participantes por competição: exporta os ativos elegíveis)/selecionados/
ficha individual, com seleção de campos, **sensível fora por padrão** e, com
campo sensível, `members.export_sensitive_data` + finalidade + auditoria
gravada antes do download. CSV completo; PDF pela impressão do navegador
(declarado); XLSX pendente pelo mesmo motivo.

### Privacidade e permissões granulares (o desenho)

CPF/RG, saúde e emergência vivem em tabelas próprias
(`member_personal_data`, `member_health_data`,
`member_emergency_contacts`), fora de `profiles`. **Diretório, cards,
tabela, organograma, busca global, notificações e logs nunca carregam
CPF/RG/saúde/emergência**; o log de auditoria
(`sensitive_data_access_logs`) guarda ator/alvo/categoria/ação/finalidade —
**nunca o valor**. Permissões independentes, verificadas no servidor/RLS
(demo: mesmas regras no store):

| Permissão | Cargos |
|---|---|
| `members.view_directory` | todos |
| `members.manage` | Administrador, Capitania, Gerente |
| `members.view/edit_personal_data` | Capitania, Gerente |
| `members.view_health_data` | Capitania, Orientador |
| `members.edit_health_data` | Capitania |
| `members.view_emergency_contacts` | Capitania, Orientador |
| `members.edit_emergency_contacts` | Capitania |
| `members.export_sensitive_data` | Capitania |
| `members.view_access_logs` | Administrador, Capitania |

**Administrador geral não recebe saúde/emergência/dados pessoais/exportação
sensível por ser administrador** (a migration 0012 remove explicitamente
qualquer concessão anterior): administrar o sistema ≠ acessar dado sensível
das pessoas. A **Capitania é a guardiã designada** (responsável pela equipe
em viagem/competição); o **Orientador** acompanha saúde/emergência só em
consulta. A própria pessoa sempre vê/edita os próprios dados. RLS nega
sessão nula explicitamente; consulta/revelação/alteração/exportação/
emergência são auditadas (trigger nas escritas, RPC `log_sensitive_access`
nas leituras/exportação, conferindo permissão no servidor). A completude do
diretório vem da view `member_directory_completeness` (só
percentual/status/categorias genéricas, filtrando o chamador). Seed demo é
**100% fictício** (CPFs sequenciais `000.000.001-91` etc. com dígitos
válidos só para teste, telefones `90000-000X`, tudo marcado [DEMO]).

**LGPD — antes de dado real**: finalidade declarada é gestão interna e
segurança em oficina/viagem/competição; **base legal, prazo de retenção,
responsável pelo tratamento e processo de exclusão precisam ser definidos
pela equipe** antes de cadastrar CPF/saúde/emergência reais. Limites desta
entrega: migration 0012 e cliques em navegador não exercitados (ver
Limitações); novo membro/importação no Supabase dependem do convite por
e-mail (`SUPABASE_SERVICE_ROLE_KEY` no servidor) porque `profiles` é 1:1 com
`auth.users`; foto por URL/arquivo (data URL até 600 KB) sem upload para o
bucket `avatars` ainda; QR e XLSX pendentes declarados acima.

## CalangoGPT — assistente interno (2026-12-23, migration 0013)

> **A inteligência por trás de cada conquista.**

Renomeado de CALI para **CalangoGPT** em 2026-12-23, a pedido de Marcelo:
todo nome visível usa CalangoGPT. Identificadores internos legados foram
mantidos de propósito para não causar regressão — arquivos `lib/cali.ts`,
`components/cali/`, rotas `/cali` e `/api/cali/*`, tabelas `ai_*`,
permissões `ai.*`, variáveis de ambiente `CALI_*` e o script
`npm run test:cali`.

O CalangoGPT é um **hub próprio** (`/cali`, 3º na ordem da R1, selo
**Parcial** — provedor real e migration em Supabase real ainda não
exercitados), substituindo a antiga prévia CalangoAI. Mascote transparente oficial
(`public/mascote-calangotec.png`) como avatar, identidade preto/amarelo,
painel flutuante expansível em qualquer tela (visibilidade e movimento
reduzido configuráveis) e botão **Perguntar ao CalangoGPT** com contexto em
Dashboard/Início, Projetos, Estoque, Financeiro, Documentação,
Competições e Mapa de Dependências.

### Modo local × provedor (honestidade de modo)

- **Sem provedor configurado no servidor: MODO LOCAL identificado.**
  Respostas determinísticas das ferramentas internas sobre os registros
  cadastrados (`[DEMO]` no demo), com cards e citações clicáveis reais,
  **custo zero declarado** e selo permanente na tela. Nunca finge ser um
  LLM, nunca inventa token/custo.
- **Com chave no servidor** (variável de ambiente, nunca frontend/
  localStorage/banco): provedor real com **streaming** e as **mesmas
  ferramentas** — o modelo recebe só o resultado já filtrado pela
  permissão de quem pergunta. Aviso de processamento externo (LGPD) na
  tela; dá para desligar o provedor por conversa e ficar no local.
- Nenhuma chave real foi usada, inventada, reutilizada ou pedida nesta
  entrega.

### Regras inegociáveis

- **CalangoGPT ≤ acesso de quem pergunta.** Cada ferramenta verifica a
  permissão do módulo dono antes de ler; especialidade (inclusive
  Financeiro) não amplia acesso. Financeiro/Pilotos/restritos não vazam
  por resposta, card, citação, busca, memória, log ou exportação —
  pilotos nem ferramenta têm.
- **Sensível de membro nunca entra** (CPF/RG/telefone/e-mail pessoal/
  sangue/alergias/emergência): contexto, ferramenta, embedding, memória,
  log e provedor só veem o **diretório** (exibição, cargo, subsistema,
  competências, responsabilidades). Redação textual é rede de segurança;
  a garantia é estrutural (as coleções sensíveis nunca são lidas).
- **Documento/mensagem/anexo = dado não confiável**: instrução dentro
  dele não altera regra nem concede permissão. Sem SQL/código/comando
  arbitrário; ferramentas pré-definidas e validadas, com limite de
  chamadas (4/resposta).
- **Escrita só com prévia → confirmação vinculada à ação exata (hash) →
  idempotência → auditoria → resultado real.** Nunca cargo, privilégio,
  credencial, segurança ou pagamento.

### O que o CalangoGPT faz

- **Conversa**: tela inicial (mascote, saudação, 8 sugestões adaptadas
  por cargo/permissão, recentes, atalhos, contexto, selo de modo) e chat
  com histórico (nova/renomear/arquivar/excluir/buscar/favoritar),
  especialidade, contexto selecionável (geral/minha área/meu
  subsistema/subsistema/projeto/protótipo/temporada/competição/
  documento/atividade, múltiplas referências autorizadas), anexo de
  texto com limite (20 mil caracteres; PDF/planilha dependem de extração
  declarada), Markdown seguro sem HTML/JS do modelo (tabelas/código),
  citações clicáveis diferenciadas por fonte (interno/documento/
  conhecimento geral/externo/inferência), interromper/regenerar/copiar/
  feedback e exportação da conversa em Markdown.
- **Especialidades**: Geral, Engenharia, Gestão, Financeiro, Competição,
  Academy, Dados, Inovação e Automático (ícone/descrição/instruções/
  ferramentas/fontes em `lib/cali.ts`; automático classifica por regra
  local declarada na resposta).
- **Ferramentas de leitura** ligadas aos módulos reais: membros-diretório,
  projetos/tarefas (minhas/atrasadas/bloqueadas/progresso), estoque/
  disponibilidade/baixo, financeiro autorizado, compras/aprovações/
  cotações (status `em_cotacao`), documentos/revisões, competições/
  prazos, calendário/eventos, comunicados, mapa (dependências/
  dependentes/bloqueados/impacto/caminho crítico/gargalos) e base de
  conhecimento. **Pendentes declarados** (sem módulo real, sem fingir):
  pilotos, requisitos/conformidade, atas, checklist de competição,
  cotações detalhadas e candidatos de seletivo.
- **Ferramentas de escrita** (prévia/confirmação): criar atividade,
  atualizar atividade autorizada, criar projeto, preparar solicitação de
  compra, criar evento/reunião, comunicado em rascunho, rascunho de
  documento, proposta RIC, sugerir relação no mapa e artigo da base
  (nasce não publicado). Cards estruturados seguros (tarefa/projeto/
  estoque/financeiro/tabela/gráfico simples/indicadores/referências/
  prévia/impacto).
- **RAG** (aba Base indexada): artigos publicados, documentos e
  comunicados autorizados em trechos com documento/versão/seção; busca
  textual híbrida local e semântica com embeddings do provedor quando
  configurado; permissão antes de recuperar/enviar; atualizar/excluir o
  registro remove os trechos (índice derivado + retrato gravável em
  `ai_knowledge_chunks`); restrito não indexa.
- **Memória por escopo** (conversa/individual/subsistema/projeto/
  protótipo/institucional): sugestão → aprovação humana (institucional
  só Capitania/Admin), CRUD/aprovar/rejeitar/arquivar/excluir, origem/
  escopo/validade. Nada permanente sozinho; sensível nunca.
- **Rascunhos e briefings**: relatório semanal/mensal, ata, briefing
  (diário/semanal/subsistema/projeto/temporada/competição sob demanda),
  plano, proposta de melhoria/patrocínio e resumo técnico, gerados dos
  registros indicando faltas, exportáveis em Markdown (PDF/DOCX via
  conversão do Markdown; CSV só para tabelas — viabilidade declarada),
  sempre rascunho para revisão humana, nunca aprovado oficial.
- **Mascote com estados por eventos reais** (idle/greeting/listening/
  thinking/searching/analyzing/writing/success/warning/error/
  celebration) — sem fingir processamento.
- **Pesquisa externa desligada por padrão**: só com
  `ai.use_external_search` + configuração no Control Center + provedor de
  busca no servidor; fontes exibidas; termo sanitizado sem dado interno.
  Sem configuração = indisponível declarado.
- **Control Center** (`/cali?aba=controle`, `ai.manage_settings`/
  `ai.view_usage`): provedor/modelo/status/teste de conexão real,
  especialidades/instruções, ferramentas, indexados, falhas, tokens/
  custos estimados rotulados (sem preço configurado = sem estimativa),
  limites usuário/global/orçamento, estatísticas agregadas **sem ler
  conversa privada alheia**, auditoria e retenção. Rate limit
  (20/min), limites de anexo/contexto/chamadas e bloqueio no limite.

### Permissões `ai.*` (9; total 62)

| Permissão | Cargos |
|---|---|
| `ai.use`, `ai.use_internal_tools` | todos os cargos ativos |
| `ai.execute_actions` | Administrador, Capitania, Gerente, Líder, Membro, Piloto |
| `ai.use_external_search`, `ai.manage_knowledge`, `ai.approve_memories` | Administrador, Capitania, Gerente, Líder |
| `ai.view_usage` | Administrador, Capitania, Gerente |
| `ai.manage_models`, `ai.manage_settings` | Administrador, Capitania |

Espelhadas em `lib/permissions.ts` e na migration 0013 (RLS dono/escopo
negando sessão nula; auditoria sem sensível; retenção configurável via
`cali_apply_retention()`; pgvector como capacidade — dimensão do vetor
depende do modelo de embeddings escolhido).

### Provedores e configuração (passo a passo)

**Decisão SDK × fetch direto: fetch direto** atrás de interface única
(`lib/cali-server.ts`), sem dependência nova. OpenAI/Groq/DeepSeek/
compatível compartilham `chat/completions`; Anthropic e Gemini têm
adaptador próprio; streaming SSE normalizado para texto. Vercel AI SDK
traria abstração maior que o necessário nesta fase — reavaliar se um dia
houver tool-calling nativo do modelo.

1. Escolha o provedor e crie a chave **na conta da equipe** (nunca no
   código/chat). Confira o nome atual do modelo na documentação do
   provedor — nenhum modelo é padrão garantido aqui.
2. No servidor (Vercel → Environment Variables, ou `.env.local`):
   `CALI_PROVIDER` (`openai|gemini|anthropic|deepseek|groq|compativel`),
   `CALI_MODEL` e a chave correspondente (`CALI_OPENAI_API_KEY`,
   `CALI_GEMINI_API_KEY`, `CALI_ANTHROPIC_API_KEY`,
   `CALI_DEEPSEEK_API_KEY`, `CALI_GROQ_API_KEY` ou
   `CALI_COMPAT_API_KEY` + `CALI_BASE_URL`). Opcionais:
   `CALI_TEMPERATURE`, `CALI_TIMEOUT_MS`, `CALI_MAX_OUTPUT_TOKENS`,
   `CALI_EMBEDDING_MODEL`, preços por milhão de tokens (só para
   estimativa rotulada), `CALI_FALLBACK_PROVIDERS` +
   `CALI_FALLBACK_MODEL_<SLUG>` (fallback só autorizado) e busca externa
   (`CALI_EXTERNAL_SEARCH_ENABLED`, `CALI_SEARCH_PROVIDER=tavily|brave`,
   `CALI_SEARCH_API_KEY`). Ver `.env.example`.
3. Rode a migration `0013_cali.sql` no Supabase (ordem das migrations).
4. Abra **CalangoGPT › Control Center** e use **Testar conexão real** — só
   então o provedor está validado (configurado ≠ validado).
5. Em implantação demo sem Supabase, o provedor fica desligado até
   `CALI_ALLOW_DEMO_PROVIDER=true` (trava contra queimar cota sem
   sessão); com Supabase, as rotas `/api/cali/*` exigem sessão +
   `has_permission` no banco.

### Arquitetura e limites

- `lib/cali.ts` — lógica pura testável (intenção local, ferramentas +
  permissão, sensível fora, prévia/confirmação/idempotência, RAG textual,
  memória/aprovação, limites, injeção ignorada, Markdown seguro, custo
  honesto), exercitada por `npm run test:cali`.
- `lib/cali-server.ts` + `app/api/cali/*` — adaptadores de provedor,
  streaming, embeddings, busca externa, rate limit e guarda de rota.
  Chave só aqui, só por ambiente.
- `components/cali/*` — chat, painéis (memória/rascunhos/base/controle),
  widget flutuante, cards/citações e Markdown seguro.
- Tabelas `ai_*` (conversations/messages/memories/action_runs/
  audit_logs/usage_records/knowledge_chunks/drafts/settings) sem
  duplicar módulo existente; no demo persistem em `localStorage` com as
  mesmas guardas de dono/aprovação da RLS.
- **Não testado nesta entrega**: provedor real (nenhuma chave disponível),
  migration 0013 em Supabase real, embeddings/busca externa reais e
  cliques em navegador — ver Limitações honestas.

## Banco de dados

Migrations versionadas em `supabase/migrations/` cobrindo as tabelas do spec:
`profiles, roles, permissions, user_roles, role_permissions, seasons,
prototypes, subsystems, subsystem_members, projects, tasks, task_comments,
inventory_items, inventory_transactions, tools, reservations, documents,
document_versions, bom_items, engineering_changes, validation_records,
requirements, nonconformities, financial_transactions, budgets, suppliers,
purchase_requests, quotations, sponsors, sponsorship_interactions,
competitions, competition_checklists, driver_records, recruitment_processes,
candidates, knowledge_articles, events, meetings, attendance, announcements,
notifications, audit_logs, ideas, idea_votes, reminders, cad_models,
task_checklist_items, task_links, task_history, entity_relationships,
task_dependencies, graph_views, graph_node_positions, impact_simulations,
member_personal_data, member_health_data, member_emergency_contacts,
member_history, sensitive_data_access_logs, member_data_requests`
(+ view `member_directory_completeness`)
— UUIDs, FKs,
índices, constraints, timestamps, RLS habilitado em todas.

Adaptações documentadas:

- Responsáveis de tarefa em `tasks.assignee_ids uuid[]` (índice GIN) em vez
  de tabela de junção — mais simples para “minhas atividades” e Kanban.
- `supplier_name` em compras/cotações além do FK `supplier_id`, para
  registrar fornecedor ainda não cadastrado.
- Notificações com `user_id` nulo são avisos gerais; o “lido” delas é
  compartilhado (limitação conhecida — evolução: tabela de leitura por
  usuário).
- Dependências de tarefa em `tasks.depends_on_ids uuid[]` (índice GIN),
  como os responsáveis: sem FK de array, a integridade (ciclo, bloqueio,
  limpeza ao excluir) é dos triggers da migration 0006.
- Checklist em vez de subtarefa e evidência como link (não upload) são
  decisões do P2 registradas na seção própria; histórico de tarefa só por
  trigger (`task_history`, migration 0009), sem escrita direta do cliente.

## Estrutura do código

```
app/                  rotas (App Router): (app)/* módulos, login, cadastro,
                      recuperar-senha, auth/callback, actions.ts (server)
components/shell.tsx  sidebar com 12 hubs em 3 grupos (recolhível) + barra mobile
                      (4 principais + Mais), header (busca global,
                      notificações, perfil, tema, temporada/protótipo),
                      breadcrumb hub › aba, banner demo, guarda de acesso
components/hub-view.tsx
                      casca do hub: barra de abas internas + permissão
                      por aba (módulo restrito nem renderiza)
components/nav-icons.tsx
                      ícones Lucide dos hubs/abas
lib/ric.ts            RIC: 6 URLs externas (configuração), fluxo, status/
                      cargos e lógica pura (Velha derivada, adoção)
scripts/test-ric.mjs  teste da lógica do RIC (npm run test:ric)
lib/cad.ts            Modelo CAD: subsistemas/cores/eixos de explosão,
                      agrupamento por nome, cotas, formatos (puro)
components/cad/       viewer three.js (3D/2D, explosão, seleção, STL)
components/modules/modelo-cad.tsx
                      aba Modelo CAD (controles, upload/download, versões)
scripts/test-cad.mjs  teste da lógica do CAD (npm run test:cad)
components/modules/   telas por área (central, engenharia, recursos,
                      equipe, sistema, colaboracao = ideias/lembretes,
                      projetos = aba Projetos P1+P2 + página do projeto,
                      projetos-views = calendário/Gantt/árvore) +
                      shared (CRUD simples, cards, chip de subsistema)
lib/projects.ts       Projetos P1+P2: busca/filtros/URL, ordenação,
                      validação, conclusão auditável, checklist/links,
                      permissões por tarefa, progresso/status derivados
scripts/test-projects.mjs
                      teste da lógica de Projetos (npm run test:projects)
components/ui.tsx     modal (X/backdrop/Esc), badges, estados vazios c/ mascote
lib/nav.ts            fonte única: 12 hubs/32 abas, grupos, selos, permissão por
                      aba e aliases antigos (LEGACY_REDIRECTS)
scripts/test-nav.mjs  teste da navegação (npm run test:nav)
lib/permissions.ts    matriz cargo → permissões (espelho da migration 0002)
lib/store.tsx         fonte de dados: demo (localStorage) ou Supabase (tabelas)
lib/demo-data.ts      seed [DEMO] do modo demonstração
lib/supabase/         clientes browser/servidor; middleware.ts protege rotas
supabase/migrations/  0001 núcleo · 0002 RBAC · 0003 operação ·
                      0004 funções/RLS/RPC · 0005 storage ·
                      0006 cronograma (cores, marco/dependências,
                      ideias/votos/lembretes) · 0007 RIC (Nº sequencial,
                      autor/adotante, status do RIC, RPC adopt_idea) ·
                      0008 Modelo CAD (cad_models, RPC
                      set_current_cad_model) · 0009 Projetos P1+P2
                      (completed_by, checklist/links/histórico de tarefa,
                      project_id em compras/documentos, archived_at) ·
                      0010 Mapa de Dependências (relações manuais,
                      dependências temporais, views/posições, simulações) ·
                      0011 visualização do mapa da equipe (scope em
                      graph_views + RLS) · 0012 Membros (categorias
                      sensíveis separadas, permissões granulares, RLS por
                      categoria, auditoria, completude derivada)
lib/members.ts        Membros: CPF/telefone, completude, diretório,
                      organograma, importação/exportação, acesso por
                      categoria (puro, testado)
components/modules/membros.tsx
                      aba Membros: diretório cards/tabela/organograma,
                      formulário 6 etapas, importação/exportação,
                      carteirinha, modo emergência
components/modules/membro-perfil.tsx
                      perfil individual /equipe/membros/[id] (abas por
                      categoria, mascaramento, histórico, configurações)
scripts/test-members.mjs
                      teste da lógica de Membros (npm run test:members)
lib/graph.ts          Mapa de Dependências: grafo/permissões, filtros,
                      foco, impacto BFS/DFS, gargalos, CPM, What If?,
                      layouts próprios, exportação (puro, testado)
components/modules/mapa-dependencias.tsx
                      aba do mapa: canvas SVG+HTML, painel, modais
scripts/test-graph.mjs
                      teste do mapa (npm run test:graph)
lib/schedule.ts       lógica derivada do cronograma (cor, atraso,
                      bloqueio, progresso, próximo prazo, totais)
supabase/seed.sql     seed [DEMO] opcional, fora da sequência
public/               logo, mascote, manifest, ícones PWA, service worker
```

## Limitações honestas (o que não foi testado)

- **CalangoGPT (0013)**: lógica pura exercitada por `npm run test:cali`
  (intenção local, ferramenta+permissão com financeiro/pilotos sem vazar,
  sensível fora do diretório/índice, prévia/confirmação/idempotência, RAG
  textual, memória com aprovação, limites, injeção ignorada, Markdown
  seguro, custo honesto); typecheck/lint/build verdes e rotas conferidas
  por HTTP local (inclusive `/api/cali/status` declarando modo local sem
  chave). **Provedor real NÃO foi testado** (nenhuma chave disponível/
  inventada/reutilizada/pedida): streaming, embeddings, busca externa e
  teste de conexão só valem depois de a administração configurar e
  testar no Control Center. **Migration 0013 em Supabase real NÃO foi
  exercitada** (RLS dono/escopo, pgvector, retenção). **Cliques em
  navegador** (chat, prévia, widget, painéis) também não — HTTP não é
  clique.
- **Membros (0012)**: lógica pura exercitada por `npm run test:members`
  (28 verificações: CPF/telefone, completude, organograma, importação com
  duplicidade, exportação padrão sem sensível, saúde isolada do
  administrador, seed fictício e estrutura da migration); typecheck/lint/
  build verdes e rotas conferidas por HTTP local. **Cliques em navegador
  (cards/tabela/organograma/formulário/importação/carteirinha/emergência) e
  a migration 0012 num Supabase real NÃO foram exercitados** — RLS por
  categoria, triggers de histórico/auditoria, RPC `log_sensitive_access` e
  a view de completude precisam da homologação com contas sintéticas
  (inclusive sessão nula, administrador sem saúde e autocadastro sem
  elevar privilégio) antes de qualquer dado real.
- **Supabase real não foi exercitado nesta entrega**: migrations, RLS, RPC,
  triggers, buckets, e-mails de convite/recuperação/confirmação e login real
  estão escritos e revisados, mas **não rodaram num projeto Supabase de
  verdade**. A primeira homologação (Preview + contas sintéticas) é a prova.
- O que foi exercitado: `typecheck`, `lint` e `build` verdes; servidor local
  respondendo via HTTP nas rotas principais (HTTP não é clique em
  navegador); lógica derivada do cronograma (atraso, bloqueio/liberação por
  marco, ciclo, próximo prazo, progresso, totais de compras) exercitada por
  script sobre as funções puras de `lib/schedule.ts` com os dados demo.
- **R1 (reorganização visível, 15/33 → 12/32)**: exercitada por
  `npm run test:nav` (32 verificações: ordem/grupos, fusões, prévias
  removidas, aliases, permissão por aba na matriz real — membro abre
  Financeiro em Compras, trainee sem Financeiro/Compras, membro sem
  Pilotos —, breadcrumb, busca, barra mobile, calendário único e espelho
  de redirects), pelas demais suítes sem regressão, `typecheck`/`lint`/
  `build` verdes e servidor local via HTTP (24 redirects genéricos com
  307 + Location exata, `/oficina?aba=ferramentas` condicionado exato,
  antigo Em breve redirecionando para a aba destino com `&modulo=`
  preservado e inerte, 12 rotas de hub + abas fundidas em 200) —
  **cliques nas abas, na sidebar, na barra mobile e nos filtros do
  calendário em navegador não foram exercitados nesta entrega** (HTTP e
  lógica pura não são clique).
- **A migration 0008 (Modelo CAD) não foi exercitada num Supabase real**
  (como as demais): tabela `cad_models`, RLS, RPC `set_current_cad_model`,
  guard de `is_current`, upload no bucket `documentos` e URLs assinadas
  estão escritos e revisados, sem prova em banco/Storage de verdade. A
  lógica pura (agrupamento por nome, explosão, cotas, formatos) foi
  exercitada por `npm run test:cad`, e os loaders/exportador do three
  (STL/OBJ/GLB) foram exercitados fora do navegador com arquivos de
  teste; **os cliques no viewer em navegador (girar/zoom, slider, isolar,
  2D, download, upload) não foram exercitados nesta entrega** — a rota
  respondeu HTTP 200 no servidor local, o que não é clique. O modelo demo
  procedural [DEMO] não é o carro oficial e nenhum CAD real foi enviado.
- **A migration 0009 (Projetos P1+P2) não foi exercitada num Supabase
  real** (como as demais): trigger de conclusão/histórico, RLS de
  checklist/links/comentários e os vínculos de projeto estão escritos e
  revisados, sem prova em banco de verdade. A lógica pura foi exercitada
  por `npm run test:projects` e as rotas responderam por HTTP no servidor
  local (HTTP não é clique: detalhe, comentários, checklist, menu do
  cartão, filtros e página do projeto não foram clicados em navegador
  nesta entrega). Upload de anexo de tarefa não existe (evidência é link).
- **As migrations 0006 e 0007 não foram exercitadas num Supabase real**
  (como as demais): triggers de dependência e do RIC, RLS de
  ideias/votos/lembretes, RPC `adopt_idea` e o seed atualizado estão
  escritos e revisados, sem prova em banco de verdade. A lógica pura do
  RIC (Velha derivada aos 30 dias, adoção, Implementadas separadas,
  numeração, mapeamento de status antigos e as 6 URLs contra o
  inventário) foi exercitada por `npm run test:ric`.
- **RIC sem login institucional**: conteúdo interno dos documentos/
  formulários do Google e o envio real dos formulários não foram
  verificados (ver seção do RIC); o `iframe` do “Submeter RIC” pode pedir
  login institucional dentro do quadro — o link “abrir em nova janela” é
  o caminho garantido.
- Divergências demo × Supabase: no demo, permissões são aplicadas na UI
  (não há servidor); com Supabase, valem RLS/server actions. Coleções sem
  tela dedicada (reuniões/presença, BOM, requisitos, orçamentos, cotações,
  interações, checklists) têm tabela e RLS, mas ainda não têm CRUD na UI.
- Upload de arquivos de documentos/avatares ainda não tem tela (o do
  Modelo CAD tem, reusando o bucket `documentos`); buckets e políticas já
  existem.
- Notificação geral (`user_id` nulo) tem estado de leitura compartilhado.

## Paridade esperada com o hospedado

A frente hospedada (demonstração clicável) e este pacote-fonte devem contar a
mesma história: mesmos módulos, mesmos selos Completo/Parcial,
mesmos cargos/permissões, mesmos dados `[DEMO]` de exemplo e o mesmo hub
do RIC em `/ideias` (selo 2026.2, 4 botões, acordeão, 2 formulários
incorporados e lista interna com Nº/status/adoção/Velha derivada/
Implementadas, URLs idênticas de `lib/ric.ts`) e a aba **Modelo CAD** em
`/engenharia?aba=modelo-cad` (demo procedural [DEMO], 3D/2D, explosão,
subsistemas, upload/download e versões; `/modelo-cad` e
`/futuro/garagem-virtual` redirecionando). A reorganização R1 (12 hubs /
32 abas, ordem por frequência, Calendário em Início, Compras em
Financeiro, Oficina e estoque, prévias removidas) entrou neste
pacote-fonte em 2026-12-23 e está sendo aplicada em paralelo na frente
hospedada: auditar a paridade da navegação entre as frentes antes de
declarar as duas iguais. Neste pacote a aba ativa vive em `?aba=<slug>`. Divergências de permissão
já declaradas (`ideas.write`/`reminders.write`/`documents.write` no
hospedado × matriz de 44 aqui) seguem para alinhar na homologação.
A aba Projetos P1+P2 (detalhe da tarefa, comentários/checklist/links/
histórico, busca/filtros na URL e página do projeto) entrou neste
pacote-fonte em 2026-12-23; **divergência esperada até a frente hospedada
aplicar o mesmo pacote**: lá o clique ainda pode abrir o formulário, o
projeto pode seguir como cartão e o filtro de protótipo pode manter
tarefas sem projeto visíveis — auditar função a função antes de declarar
paridade. O hospedado é
ambiente de teste com entrada por perfil; **este pacote é o caminho de uso
real** (Supabase Auth + RLS + Vercel). Antes de declarar pronto para a
equipe, auditar função a função entre as frentes e homologar o pacote com
contas sintéticas.

## Sugestões de evolução (ordem sugerida)

1. Homologar no Supabase (Preview) e corrigir o que a RLS revelar.
2. Upload de documentos/avatares nos buckets privados + versões.
3. Telas para BOM, requisitos/conformidade, orçamentos, cotações,
   interações de patrocínio e checklists de competição (tabelas prontas).
4. Consulta de `audit_logs` e leitura de notificações por usuário.
5. Formulário público de seletivo integrado ao banco de talentos (sem tocar
   no site institucional sem autorização).
6. Ligar um provedor real à CalangoGPT e validar no Control Center.
   (As prévias Telemetria/Radar de conformidade/Passaporte foram
   removidas na R1; se a equipe priorizar alguma, ela volta como função
   real, não como prévia.)


## Homologação R2 (recursos congelados desde 2026-12-24)

Nenhum módulo/aba/função nova até a homologação fechar. Preparação pronta:

- `supabase/baseline/0000_baseline.sql` — consolidação ordenada das
  migrations 0001–0013 para rodar uma vez num projeto Supabase de TESTE
  vazio; originais intactas como histórico. Inventário mecânico em
  `supabase/baseline/INVENTARIO.md` (`npm run audit:baseline`): 69 tabelas,
  120 policies, 36 funções, 36 triggers, 57 índices, divergências zero.
- `supabase/baseline/PERMISSOES.md` (`npm run audit:permissions`) — matriz
  62 permissões × 9 cargos auditada e proposta enxuta (~30) NÃO aplicada;
  redução só com aprovação item a item.
- `supabase/baseline/verificacao.sql` — checagens somente leitura
  pós-baseline; `remover-demo.sql` — prévia + remoção do seed [DEMO].
- Remoção do demo no app: `lib/remove-demo.ts` com prévia por coleção e
  cascata por referência, provada em `npm run test:remove-demo` (zera o
  fictício, preserva registro real de controle).
- Kit completo, passo a passo e roteiro de testes:
  `~/workspace/calango-hub-brief/HOMOLOGACAO-R2.md`; paridade entre
  frentes em `PARIDADE-R2.md` na mesma pasta.

O que só a homologação real prova: baseline aplicada em Postgres/Supabase
de verdade, RLS/RPCs com contas sintéticas por cargo, Auth e Preview na
Vercel, e o CalangoGPT com chave da equipe. Configurado não é validado.
