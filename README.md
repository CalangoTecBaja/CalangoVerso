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
- [Migrations](docs/migrations.md) — 0001–0071 (sem 0022), baseline, ordem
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

Pré-requisito declarado no package.json: Node ≥ 18.17. Para reproduzir a CI, use Node 24.

```bash
npm ci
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

O histórico de homologação está em [docs/homologacao.md](docs/homologacao.md).
O repositório contém migrations até 0071 (70 arquivos); isso não
comprova que estejam aplicadas em todos os ambientes. Consulte
[docs/migrations.md](docs/migrations.md) e confirme o estado do banco
com um responsável antes de atualizar produção.

O histórico das entregas consta no [CHANGELOG.md](CHANGELOG.md). Testes
automatizados e resultado de deploy não substituem a homologação
de permissões, dados sensíveis e navegação autenticada. Pendências
de configuração e decisões da equipe estão em
[docs/limites-conhecidos.md](docs/limites-conhecidos.md) e
[docs/RELATORIO-FINAL.md](docs/RELATORIO-FINAL.md) (histórico).
