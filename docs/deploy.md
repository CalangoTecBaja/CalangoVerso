# Deploy — Vercel + Supabase

Estado atual (dez/2026): produção no ar em `calango-verso.vercel.app`,
código no repositório público `CalangoTecBaja/CalangoVerso`, Supabase
organização "CalangoTec Baja" (Free), projeto em São Paulo (`sa-east-1`).
O repositório é público para permanecer no plano **Hobby** da Vercel;
isso não muda a regra: **segredo só em variável de ambiente**.

## Variáveis de ambiente (nomes, sem valores)

Documentadas em `.env.example`. Nunca commite valor real.

| Variável | Tipo na Vercel | Para quê |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Config (pública) | URL do projeto Supabase; sem ela o app é demo |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Config (pública) | Chave anon; quem protege é a RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** (só servidor) | Convites administrativos e tarefas de servidor. Nunca `NEXT_PUBLIC_`, nunca no cliente |
| `CALI_*` (provedor, modelo, chaves, limites) | **Secret** (só servidor) | CalangoGPT com provedor real — ver [calangogpt.md](calangogpt.md). Sem elas, modo local |
| `CALI_EXTERNAL_SEARCH_*` / `CALI_SEARCH_*` | **Secret** | Pesquisa externa do CalangoGPT (desligada por padrão) |

Regra prática: `NEXT_PUBLIC_*` é pública por definição (vai para o
navegador) — só URL e anon key. Qualquer chave de serviço/provedor é
Secret, sem prefixo `NEXT_PUBLIC_`.

## Subir um ambiente do zero

1. **Supabase**: crie um projeto vazio de homologação (região São Paulo
   recomendada). Escolha **uma** das opções: aplique
   `supabase/baseline/0000_baseline.sql` uma única vez (já contém as
   migrations 0001–0095, sem 0022), **ou** aplique as 94 migrations
   individuais em ordem. Não aplique ambas nem repita as migrations
   incorporadas na baseline. Execute as checagens de leitura de
   `supabase/baseline/verificacao.sql` e revise o resultado; consulte
   [migrations.md](migrations.md). Em banco existente, aplique somente
   migrations comprovadamente pendentes.
2. **Authentication → URL Configuration**: Site URL = URL do app;
   Redirect URLs com `/auth/callback` e `/recuperar-senha` do ambiente.
3. **Vercel**: importe o repositório (framework Next.js detectado, build
   `npm run build`), cadastre as variáveis acima para Production (e
   Preview, se houver Supabase de homologação separado) e faça o deploy.
4. Volte ao Supabase e ajuste Site URL/Redirect URLs para a URL final.
5. **Primeira Capitania e selo técnico de Administrador**: o cadastro
   público entra na fila. Desde 0033, Administrador é um selo em
   `system_admins`, não cargo; desde 0038, cada pessoa tem um único
   cargo. O antigo SQL que concedia dois cargos não é mais válido.
   Em ambiente novo e vazio, um responsável autorizado deve conferir
   o UUID do cadastro pendente na conta de autenticação e criar,
   em uma única transação administrativa, o perfil ativo a partir
   da fila, um único vínculo de cargo `capitania` em `user_roles` e
   o selo em `system_admins`. Remover a fila somente após as três
   inserções bem-sucedidas. Conferir RLS, login e acesso em
   homologação antes de usar em produção. Para os demais membros,
   seguir o fluxo de aprovação e concessão de selo do próprio app
   ([permissoes-rbac.md](permissoes-rbac.md)). Não reutilizar esse
   procedimento em banco com equipe existente nem desativar triggers
   ou RLS. O procedimento administrativo deve ser validado em banco
   descartável conforme o esquema efetivamente aplicado.

6. Homologue com contas sintéticas ([homologacao.md](homologacao.md))
   antes de abrir para a equipe; apague contas/dados sintéticos ao final.

## Atualizar produção

1. Se a mudança tem migration e o código depende dela: **SQL antes do
   deploy** (ver [migrations.md](migrations.md)).
2. Push na `main` dispara o deploy na Vercel e o CI no GitHub Actions
   (guarda de cobertura, typecheck, lint, todas as suítes
   `test:*`/`audit:*` descobertas do `package.json` por partição,
   job de Postgres descartável com as provas `test:pg-*` via PGlite
   pinado fora das dependências, build, sem segredos, com variáveis
   dummy declaradas). Suíte nova entra só no `package.json` e já
   roda na CI; o guarda `test:ci-cobertura` prova a descoberta.
3. **Limite conhecido**: a integração usada para publicar código não
   empurra arquivos em `.github/workflows/`. O `ci.yml` com descoberta
   automática precisa de uma última colagem manual pela interface web
   do GitHub; depois dela, suíte nova não pede colagem nenhuma.
4. Smoke pós-deploy ([homologacao.md](homologacao.md)).

## E-mail (confirmação e recuperação de senha)

- Confirmação de e-mail **desligada** em produção: o mailer embutido do
  Supabase permite 2 e-mails/hora no projeto inteiro, o que travaria o
  cadastro da equipe. A fila de aprovação na Administração é o controle
  de entrada (ver [permissoes-rbac.md](permissoes-rbac.md)).
- **SMTP próprio pendente**: sem ele, recuperação de senha por e-mail é
  limitada pelo mesmo mailer. Configurar SMTP da equipe no Supabase
  (Authentication → SMTP) é a pendência; nenhum código precisa mudar.

## PWA e cache

Manifest + ícones + service worker mínimo que **não cacheia rotas
autenticadas, API nem dados** (só manifest/ícones/logo), com aviso de
nova versão. Mesmo assim, cache antigo já serviu bundle velho em
homologação: se a tela contradiz o banco, limpe os dados do site e use
sempre `calango-verso.vercel.app` (não URL de deployment).
