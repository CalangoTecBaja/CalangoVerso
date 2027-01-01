# Permissões e RBAC

Matriz única em `lib/permissions.ts`, semeada no banco pelas migrations
(0002 + 0012 + 0013, reescrita na hierarquia 0033) e aplicada por
**RLS + RPCs**. A UI usa a matriz só para esconder/desabilitar; a
decisão final é do servidor/banco. Se mudar a matriz, mude código e
banco juntos.

## Hierarquia (ondas H1 a H3, solicitações de cargo e cargo único, migrations 0033 a 0038)

Cargos de hierarquia são sete, **um único cargo por pessoa** (0038,
com índice único no banco; múltiplos subsistemas por pessoa
continuam): **Capitania, Vice-capitania, Gerente, Líder**
(slug `lider_subsistema` mantido), **Membro, Trainee, Orientador**.
Na transição da 0038, quem tinha mais de um cargo mantém o maior na
hierarquia (capitania > vice-capitania > gerente > líder >
orientador > membro > trainee), com os removidos declarados em
`audit_logs` e no histórico do membro, e o selo preservado.

Administrador saiu de cargo e virou **selo técnico** independente
(`system_admins`): qualquer pessoa designada, exceto trainee, pode
recebê-lo com aprovação de outro administrador. É a única fonte de
`admin.access` e `settings.manage` — nenhum cargo concede os dois. O
selo dá configuração do sistema, status e logs; não dá comando, não
aprova cadastro/cargo e não abre dado sensível. Cai se a pessoa virar
trainee ou for arquivada, e o último administrador é protegido.

Piloto saiu de cargo e virou **função** (`profiles.is_pilot`), somada
ao cargo: libera ver/editar a própria ficha de piloto. A lista
completa (`drivers.view`) é de Capitania, Vice-capitania e Orientador
em consulta; `drivers.manage` é de Capitania e Vice.

Conselheiro foi removido: na transição da 0033, quem só tinha esse
cargo virou Membro (não Orientador, para não abrir saúde/emergência
sem decisão nomeada da Capitania).

Gestão tem seis **núcleos** (`gestao_nucleos` + `nucleo_members`):
Recursos Humanos; Patrocínios e Parcerias; Marketing, Comunicação e
Eventos; Financeiro, Compras e Logística; Planejamento Estratégico e
Gestão de Projetos; Qualidade, Processos e Gestão do Conhecimento.
Uma pessoa fica em apenas um núcleo por vez (0079); cada núcleo tem seu líder, sob o Gerente de Gestão. Liderança vale só no subsistema principal (0081): Gerente e Líder comandam só o principal, secundário é participação, e liderança de núcleo só existe com Gestão como principal. A cerca de escrita por
subsistema e por núcleo é a onda H3 e ainda não vale: por enquanto
vale a permissão do cargo, sem escopo.

Desde a 0038, pessoa de Gestão cujo cargo não é gerente, capitania
nem vice-capitania precisa de um **núcleo** ativo; os três
cargos são isentos. Quem já estava em Gestão sem núcleo
não tem o acesso travado, mas aparece como pendência na view
`member_nucleo_pendency`, e novas gravações pelas RPCs que coloquem
ou mantenham a pessoa em Gestão exigem o núcleo
(`p_nucleo_id` opcional no fim de `approve_registration`,
`assign_member_roles_subsystems` e `request_role_change`; na
solicitação, o núcleo fica guardado e só é gravado na aprovação).
Remover ou desmarcar o último núcleo de quem precisa dele
é recusado; sair de Gestão ou virar cargo isento libera.

São 69 permissões no formato `modulo.acao`: 44 na 0002, +9 de membros
na 0012, +9 do CalangoGPT (`ai.*`) na 0013, `members.approve` na
0033, as três de assinaturas (`signatures.create`,
`signatures.manage_all`, `signatures.export`) na 0073 e as três de
formulários (`forms.create`, `forms.manage_all`, `forms.export`) na
0085. Criar modelo, coleta e formulário é de Capitania,
Vice-capitania, Gerente e Líder, gerente e líder só no próprio
escopo; acompanhar todas e exportar, só do comando, com o criador
continuando a ler e exportar o que criou. O selo técnico não recebe
nenhuma das seis e não lê conteúdo por selo. Assinar a própria
participação e responder formulário do próprio público não são
permissão de cargo. `npm run audit:permissions` confere a matriz e **falha** se ela
divergir do inventário versionado `supabase/baseline/PERMISSOES.md`
ou quebrar regra estrutural (permissão fora do tipo, duplicada,
morta ou sem cargo fora do selo). Mudança aprovada na matriz
regenera o inventário com `npm run audit:permissions -- --write`,
com revisão do diff. A proposta de
enxugar para ~30 permissões está documentada mas **não aplicada**.

Resumo por cargo (detalhe exato em `lib/permissions.ts` e em
`supabase/baseline/PERMISSOES.md`):

- **Capitania** (67): tudo, exceto `admin.access`/`settings.manage`
  (selo). Guardiã designada dos dados sensíveis; só ela concede
  Capitania, Vice-capitania e Orientador, exporta dado sensível, edita
  saúde/emergência de terceiros e aprova memória institucional.
- **Vice-capitania** (62): Capitania no dia a dia, menos exportar
  sensível, editar saúde/emergência de terceiros e gerenciar
  modelo/limites do CalangoGPT (só leitura de uso). Concede até
  Gerente.
- **Gerente** (49): autoridade só do subsistema principal (cerca na H3, regra do principal na 0081).
  Sem `members.approve`/`members.manage` e sem financeiro global
  (`finance.view`/`finance.manage`); mantém `purchases.approve` do
  fluxo e documentos/contato do time dele. Concede Líder só de quem tem o mesmo
  subsistema principal que ele.
- **Líder** (39): move tarefa e estoque, pede compra, sem aprovar
  compra/dinheiro/cargo e sem financeiro.
- **Membro** (22): visualização base + tarefas, movimentar estoque,
  pedir compra, conhecimento.
- **Orientador** (26): consulta e orientação — saúde/emergência e
  lista de pilotos em consulta, publica comunicado/calendário,
  relatórios e financeiro em leitura, sem escrita operacional.
- **Trainee** (12): leitura do andamento, base de conhecimento e RIC.
  Sem escrita operacional, sem mover tarefa, sem financeiro e sem
  dado sensível de terceiros. Negação vale também por URL direta.

Solicitação de cargo (0037): administrador ativo edita o próprio
cargo e outros diretamente, com auditoria e últimos protegidos.
Quem não é administrador e não tem autoridade direta H2 solicita na
ficha e aguarda um administrador autorizar na Administração. A
concessão direta de Capitania, Vice e Gerente continua; solicitação
é o caminho de quem não tem autoridade direta, inclusive no próprio
cargo de quem não é administrador. Com o cargo único (0038), o
Gerente conceder Líder é a troca Membro → Líder no subsistema dele
(remover é Líder → Membro); tirar trainee, gerente, orientador,
capitania ou vice de alguém continua exigindo Capitania/Vice.

Governança no servidor (0034): ninguém adiciona cargo a si mesmo nem
se autoaprova; últimos protegidos são Capitania, Vice depois de
ocupada, ativo com `members.approve`/`members.manage`, administrador
(selo), gerente de subsistema ativo que já teve um e líder de núcleo
que já teve um. Concessão e remoção são auditadas.

Financeiro e Pilotos são restritos: quem não tem a permissão não vê a
aba nem acessa os dados por URL direta ou pela API.

## Categorias sensíveis de membros

CPF/RG, saúde e contatos de emergência vivem em tabelas próprias,
fora de `profiles` (migration 0012), com permissões granulares:

| Permissão | Quem tem |
|---|---|
| `members.view_directory` | todos os cargos (diretório institucional) |
| `members.approve` | Capitania, Vice-capitania |
| `members.manage` | Capitania, Vice-capitania |
| `members.view/edit_personal_data` | Capitania, Vice-capitania, Gerente |
| `members.view_health_data` | Capitania, Vice-capitania, Orientador |
| `members.edit_health_data` | Capitania (e a própria pessoa) |
| `members.view_emergency_contacts` | Capitania, Vice-capitania, Orientador |
| `members.edit_emergency_contacts` | Capitania (e a própria pessoa) |
| `members.export_sensitive_data` | Capitania (exportação auditada) |
| `members.view_access_logs` | Capitania, Vice-capitania |

**O selo técnico não acessa saúde, emergência, dados pessoais,
exportação sensível nem logs de acesso a dado sensível** — administrar
o sistema ≠ acessar dado sensível das pessoas. A própria pessoa
sempre vê/edita os próprios dados, sem que isso conceda cargo ou
permissão.

## Cadastro: perfil só após aprovação

1. Cadastro público (ou convite aceito) entra na fila
   `pending_registrations` (migration 0015): **sem perfil, sem cargo,
   sem acesso**.
2. A aprovação em **Administração → Cadastros pendentes** (exige
   `members.approve`: Capitania ou Vice-capitania) cria o perfil ativo
   já com cargo e subsistema, respeitando quem pode conceder cada
   cargo. Recusar tira da fila sem criar perfil.
3. Cadastro e redefinição de senha têm campo de confirmar senha.
4. A confirmação de e-mail do Supabase está **desligada** (o mailer
   embutido é limitado a 2 e-mails/hora no projeto inteiro); a fila de
   aprovação é o controle de entrada. SMTP próprio é pendência para
   recuperação de senha confiável (ver [deploy.md](deploy.md)).
5. O primeiro administrador é promovido por SQL uma única vez (roteiro
   em [deploy.md](deploy.md)); depois disso, tudo passa pela
   Administração e pelas RPCs de governança.
