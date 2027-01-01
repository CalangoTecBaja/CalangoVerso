# Arquitetura

## O que é (e o que não é)

- Gestão interna da equipe: membros/cargos, subsistemas, protótipos,
  projetos/tarefas e Mapa de Dependências (aba de Projetos desde
  2026-12-27), estoque, oficina, engenharia (documentos, Modelo CAD),
  qualidade, compras, financeiro, patrocínios,
  competições, pilotos, seletivos, conhecimento, comunicação, calendário,
  RIC e CalangoGPT.
- **Não** é loja, e-commerce, ERP comercial nem site público. Estoque é
  controle interno de peças/materiais, sem vendas.
- O site institucional da equipe é independente: esta plataforma não o
  altera nem publica nada nele sem autorização.

## Stack

| Peça | Versão |
|---|---|
| Next.js (App Router) | 15.5.31 |
| React / React DOM | 18.3.1 |
| TypeScript | 5.5.4 |
| Tailwind CSS | 3.4.6 |
| Supabase (Postgres + Auth + Storage + RLS) | `@supabase/supabase-js` ^2.44.4, `@supabase/ssr` ^0.5.2 |
| three.js (só na aba Modelo CAD, dynamic import) | ^0.188.0 |
| glTF Transform + meshoptimizer (otimização CAD no navegador) | ^4.5.1 / ^1.3.0 |
| React Hook Form + Zod (login/cadastro) | ^7.52.2 / ^3.23.8 |
| Lucide (`lucide-react`) | ^0.408.0 |
| Fontes | Edo SZ (títulos, self-hosted, licença em public/fonts/EDO-SZ-LICENSE.txt) + Barlow Condensed (números e destaques) + Inter (UI), via `next/font` |

Identidade: fundo `#0A0A0A`/`#111111`, cards `#171717`, bordas `#303030`,
amarelo `#FFCC00`, texto `#F5F5F5`/`#A3A3A3`; tema escuro padrão, claro
opcional. Componentes próprios em `components/ui.tsx` (sem shadcn/ui);
Kanban com drag-and-drop nativo HTML5 + seletor acessível; sem biblioteca
de gráficos (barras derivadas de contagens explícitas).

## Estrutura do código

```
app/            Rotas (App Router): (app)/ hubs autenticados, login,
                cadastro, recuperar-senha, auth/, api/cali (CalangoGPT)
components/     Shell/sidebar, busca global (Ctrl+K), ui (Modal e
                ConfirmModal únicos), modules/ (abas, fatiadas por
                responsabilidade: membros-*, participacoes-*,
                projetos-*), cad/ e cali/ (um painel por arquivo)
lib/            Lógica pura e acesso a dados: nav.ts (17 hubs, 42 abas),
                permissions.ts (7 cargos, 69 permissões), store.tsx +
                store-tabelas.ts + store-carga.ts (estado/demo ×
                Supabase), ric.ts, cad.ts/cad-optimize.ts/cad-tree.ts,
                cali.ts (re-exporta cali-base/ferramentas/escrita/
                apresentacao), members.ts e graph.ts (re-exportam os
                submódulos), format.ts e download.ts (formatação e
                download únicos), integracao-operacional.ts,
                dashboard.ts, demo-data.ts
supabase/       migrations/ (0001–0057, sem 0022), baseline/ consolidada,
                seed.sql ([DEMO], opcional, fora da sequência)
scripts/        Testes de lógica pura e auditorias (npm run test:*,
                audit:baseline, audit:permissions) e provas de banco
                test:pg-* (Postgres descartável via PGlite, fora das
                dependências; na CI, instalado só no job)
middleware.ts   Sessão Supabase e proteção de rotas
next.config.js  Headers de segurança (CSP etc.)
```

Navegação: 17 hubs e 42 abas por frequência de uso (Início, Projetos,
CalangoGPT, RIC, Regulamento, Documentos e assinaturas, Protótipos, Subsistemas, Engenharia, Oficina e estoque,
Financeiro, Patrocínios, Equipe, NAAB, Competições, Administração), definidos
em `lib/nav.ts` com a permissão de cada aba. O Mapa é aba de Projetos
(`/projetos?aba=mapa-dependencias`, permissão `engineering.view` como
antes); link antigo de Engenharia com essa aba redireciona preservando
o recorte. Oficina e Ferramentas são
uma aba só (Oficina e ferramentas, OR6); link antigo `?aba=ferramentas`
cai nela. Cada aba carrega em chunk próprio (dynamic por aba, OR7).
Recentes e favoritos não existem na navegação. A UI esconde o que a pessoa não pode ver, mas quem
decide é o banco (RLS) + server actions — esconder botão não é segurança.

## Demo isolado × produção

| | Demonstração | Produção |
|---|---|---|
| Quando | Sem `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` | Com as duas variáveis (Vercel) |
| Entrada | Seleção de perfil demo, declarada na tela como **não é login real** | Supabase Auth real (login/cadastro com aprovação) |
| Dados | `[DEMO]` fictícios, em memória + `localStorage` do navegador | Postgres do Supabase (São Paulo, `sa-east-1`) |
| Uso | Testar telas/permissões; nada sai do navegador | Uso real da equipe |

Regras que valem sempre:

- Dado `[DEMO]` é fictício, marcado, removível e **nunca** é dado oficial
  nem vai para produção como se fosse real.
- Nunca cadastrar dado real sensível (CPF/RG, saúde, emergência) em
  ambiente demo.
- Em produção, build sem as variáveis públicas falha de forma explícita
  (fail-fast) em vez de cair silenciosamente em demo.
- Erro de leitura nunca é mascarado como "zero": a tela mostra o erro.

## Fronteiras

- **Autorização no servidor/banco**: RLS em todas as tabelas de dados,
  RPCs transacionais para operações críticas (estoque, aprovação de
  cadastro, integração operacional, exclusão de item).
- **Segredos só em variáveis de ambiente** (ver [deploy.md](deploy.md));
  `.env.example` documenta os nomes, sem valores.
- **CalangoGPT enxerga no máximo o acesso de quem pergunta** e dado
  sensível de membro nunca entra em contexto, ferramenta, memória, log ou
  provedor externo (ver [calangogpt.md](calangogpt.md)).
- **Estoque nunca fica negativo** e saldo só muda via RPC com responsável
  e data registrados.
