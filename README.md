# Calangoverso — CalangoTec Baja

Plataforma web **privada** de gestão interna da **CalangoTec Baja**
(Baja SAE, SENAI CIMATEC, Salvador–BA; equipe desde 2017).

> **Toda equipe tem uma história. A nossa tem um verso.**

- **Produção**: `calango-verso.vercel.app` (login real, Supabase em
  São Paulo). Repositório público para permanecer no Vercel Hobby —
  segredo só em variável de ambiente, nunca no código.
- **Não** é loja, e-commerce, ERP comercial nem site público. O site
  institucional é independente: esta plataforma não o altera nem publica
  nada nele sem autorização.
- Dado `[DEMO]` é fictício, marcado e nunca é dado oficial.

## Documentação

Tudo em [`docs/`](docs/README.md):

- [Arquitetura](docs/arquitetura.md) — stack, estrutura, demo × produção
- [Permissões/RBAC](docs/permissoes-rbac.md) — 7 cargos, 63 permissões,
  categorias sensíveis, perfil só após aprovação
- [Migrations](docs/migrations.md) — 0001–0055 (sem 0022), baseline, ordem
- [Deploy](docs/deploy.md) — Vercel/Supabase, variáveis, PWA/cache
- [Homologação](docs/homologacao.md) — roteiro smoke
- [Operação/LGPD](docs/operacao-lgpd.md) — solicitações, retenção a definir
- [CalangoGPT](docs/calangogpt.md) — fronteira de confiança, modo local
- [Modelo CAD](docs/cad.md) — otimização no navegador, unidade, Drive
- [RIC](docs/ric.md) — URLs externas exatas
- [Limites conhecidos](docs/limites-conhecidos.md) e
  [Relatório final (§47)](docs/RELATORIO-FINAL.md)

Histórico de entregas: [CHANGELOG.md](CHANGELOG.md).

## Stack

Next.js 15.5.31 (App Router) + React 18.3.1 + TypeScript 5.5.4 +
Tailwind CSS 3.4.6 + Supabase (Postgres, Auth, Storage, RLS). three.js só
na aba Modelo CAD. Identidade amarelo/preto (`#FFCC00`/`#0A0A0A`), tema
escuro padrão.

## Como rodar

Pré-requisito: Node ≥ 18.17.

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm run lint       # next lint
npm run build      # build de produção
npm run test:ric   # testes de lógica pura: test:ric, test:cad, test:nav, …
```

Sem `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY`, o app
roda em **modo demonstração isolado e identificado** (seleção de perfil
demo — não é login real; dados `[DEMO]` só no navegador). Com as
variáveis (ver `.env.example`, sem valores reais no repositório), usa
Supabase Auth/Postgres/RLS reais. Setup completo em
[docs/deploy.md](docs/deploy.md) e [docs/migrations.md](docs/migrations.md).

## Estado honesto

No ar e homologado ao vivo em 24/12/2026: login/aprovação, negações por
cargo, estoque nunca negativo, tarefa bloqueada, RIC, CAD real otimizado
no navegador, CalangoGPT local, mobile. Operação Refinamento OR1 a OR4
no ar com esquema 0050 (leitura sensível auditada, verdade dos números
e orçamento do CalangoGPT com reserva atômica); OR5 (CI completa), OR6
(visual e redundância, Oficina e Ferramentas fundidas) e OR7
(fatiamento e consolidação) aguardam publicação e homologação ao vivo.
Pendências e decisões (SMTP próprio, base legal/retenção LGPD,
subsistemas 5×7, importar 62 tarefas, chave do CalangoGPT, tema claro,
trava da cerca H3, piloto) estão em
[docs/RELATORIO-FINAL.md](docs/RELATORIO-FINAL.md) — nada aqui promete o
que não existe.
