# Permissões e RBAC

Matriz única em `lib/permissions.ts`, semeada no banco pelas migrations
(0002 + 0012 + 0013) e aplicada por **RLS + server actions**. A UI usa a
matriz só para esconder/desabilitar; a decisão final é do servidor/banco.
Se mudar a matriz, mude código e banco juntos.

## Cargos (9) e permissões (62)

Cargos, múltiplos por pessoa e múltiplos subsistemas por pessoa:
**Administrador, Capitania, Gerente, Líder de subsistema, Membro, Piloto,
Orientador, Conselheiro, Trainee**.

São 62 permissões no formato `modulo.acao` (ex.: `finance.view`,
`inventory.move`, `members.view_health_data`, `ai.use`). Origem: 44 na
0002, +9 de membros na 0012, +9 do CalangoGPT (`ai.*`) na 0013.
`npm run audit:permissions` confere a matriz; a proposta de enxugar para
~30 permissões está documentada mas **não aplicada** — depende de
aprovação item a item (ver [limites-conhecidos.md](limites-conhecidos.md)).

Resumo por cargo (detalhe exato em `lib/permissions.ts`):

- **Administrador**: tudo, **exceto** as permissões sensíveis de membros.
- **Capitania**: tudo, exceto `admin.access`. É a guardiã designada dos
  dados sensíveis.
- **Gerente**: gestão ampla, incluindo financeiro, compras (aprovar),
  membros e dados pessoais (documentos/contato) — sem saúde/emergência.
- **Líder de subsistema**: projetos/tarefas, engenharia, estoque,
  compras (ver/pedir, sem aprovar), sem financeiro.
- **Membro**: visualização base + tarefas, movimentar estoque, pedir
  compra, conhecimento.
- **Piloto**: visualização base + tarefas + `drivers.view`.
- **Orientador**: visualização base + financeiro/patrocínios/compras/
  seletivos (consulta) + saúde/emergência em consulta.
- **Conselheiro**: visualização base + relatórios.
- **Trainee**: subconjunto de visualização (sem estoque, oficina,
  engenharia, financeiro, compras, pilotos) + CalangoGPT em consulta.
  Negação vale também por URL direta, não só no menu (homologado).

Financeiro e Pilotos são restritos: quem não tem a permissão não vê a aba
nem acessa os dados por URL direta ou pela API.

## Categorias sensíveis de membros

CPF/RG, saúde e contatos de emergência vivem em tabelas próprias, fora de
`profiles` (migration 0012), com permissões granulares:

| Permissão | Quem tem |
|---|---|
| `members.view_directory` | todos os cargos (diretório institucional) |
| `members.manage` | Administrador, Capitania, Gerente |
| `members.view/edit_personal_data` | Capitania, Gerente |
| `members.view_health_data` | Capitania, Orientador |
| `members.edit_health_data` | Capitania (e a própria pessoa) |
| `members.view_emergency_contacts` | Capitania, Orientador |
| `members.edit_emergency_contacts` | Capitania (e a própria pessoa) |
| `members.export_sensitive_data` | Capitania (exportação auditada) |
| `members.view_access_logs` | Administrador, Capitania |

**Administrador geral não acessa saúde, emergência, dados pessoais nem
exportação sensível só por ser administrador** — administrar o sistema ≠
acessar dado sensível das pessoas. A própria pessoa sempre vê/edita os
próprios dados, sem que isso conceda cargo ou permissão.

## Cadastro: perfil só após aprovação

1. Cadastro público (ou convite aceito) entra na fila
   `pending_registrations` (migration 0015): **sem perfil, sem cargo, sem
   acesso**.
2. A aprovação em **Administração → Cadastros pendentes** (exige
   `members.manage`) cria o perfil ativo já com cargo e subsistema.
   Recusar tira da fila sem criar perfil.
3. Cadastro e redefinição de senha têm campo de confirmar senha.
4. A confirmação de e-mail do Supabase está **desligada** (o mailer
   embutido é limitado a 2 e-mails/hora no projeto inteiro); a fila de
   aprovação é o controle de entrada. SMTP próprio é pendência para
   recuperação de senha confiável (ver [deploy.md](deploy.md)).
5. O primeiro administrador é promovido por SQL uma única vez (roteiro em
   [deploy.md](deploy.md)); depois disso, tudo passa pela Administração.
