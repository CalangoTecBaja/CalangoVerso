# Cerca de escrita por subsistema e núcleo (H3)

Migrations `0035_cerca_escopo_base.sql` e `0036_cerca_escopo_gatilhos.sql`,
depois da 0034. `SCHEMA_MIGRATION` continua `0034` até Marcelo aplicar
em produção e aprovar o deploy.

## Desenho

A cerca entra em **modo aviso** (proposta de hierarquia, seção 3,
item 6): escrita fora do escopo é permitida e registrada em
`scope_fence_warnings` — quem, quando, área, ação
(criar/editar/excluir/aprovar), registro (id e rótulo), subsistema do
registro, núcleo do registro, subsistemas e núcleos da pessoa. Leitura
dos avisos só para Capitania e Vice-capitania; aviso não se edita nem
se apaga pela API.

A chave `scope_fence_settings.mode` (`aviso` | `trava`) liga a trava
dura sem nova migration, pela RPC `set_scope_fence_mode(p_mode)`: só
Capitania **com o selo técnico** de Administrador, com auditoria em
`audit_logs`. Em `trava`, a mesma escrita fora do escopo é recusada
com mensagem em português, sem nome de tabela.

Enforcement por **gatilho** `BEFORE INSERT/UPDATE/DELETE` em cada
tabela cercada, chamando a função reutilizável
`scope_actor_in_scope(...)` (espelho de `lib/escopo.ts`). Gatilho, e
não só RLS, porque em modo aviso é preciso permitir **e** registrar na
mesma transação; política de RLS só permite ou nega. RPCs operacionais
(`op_*`, `inventory_move`, `delete_inventory_item`, `delete_task`,
`set_current_cad_model` e escritas do CalangoGPT com a sessão da
pessoa) passam pelos mesmos gatilhos: a ação principal é cercada com
o escopo de quem chamou e o efeito colateral do sistema não gera
aviso duplicado (lançamento ligado à compra aprovada, saldo de
estoque movimentado, status da necessidade refrescado pelo fluxo,
modelo CAD anterior desativado na troca).

Leitura não ganha cerca nova: segue a matriz vigente. Financeiro e
dado sensível continuam fechados como já estavam; a cerca não abre
leitura nem afrouxa permissão de cargo. Ela só decide a escrita de
quem já passou pela permissão na RLS. Trainee e Orientador seguem sem
escrita operacional (Orientador publica comunicado e calendário).

## Escopo

- Capitania e Vice-capitania: equipe toda.
- Gerente e Líder: comando só no subsistema principal (0081).
  Subsistema secundário é participação: trabalho comum continua,
  aprovar e excluir como liderança ficam fora, e ficha de terceiro
  só de quem tem o mesmo principal.
- Membro: subsistemas dele e próprias tarefas.
- Gestão: Financeiro e Recursos Humanos fechados, Marketing aberto
  (comunicado e calendário também são de qualquer pessoa de Gestão);
  líder de núcleo escreve no núcleo, Gerente de Gestão (Gestão como
  principal) em todos,
  membro de Gestão nos núcleos dele. Projeto e tarefa ganham
  `nucleo_id` opcional; ferramenta ganha `subsystem_id` opcional.
- Como a matriz por cargo não expressa núcleo, a 0035 adiciona
  políticas RLS de escrita do núcleo dono da área (Financeiro:
  financeiro, orçamento, decisão de compra, fornecedor e cotação;
  Patrocínios: patrocinadores e interações; Marketing: comunicados,
  eventos e reuniões; RH: seletivos, candidatos e ficha institucional
  sem e-mail/status/piloto; Qualidade: não conformidades, requisitos,
  validações e conhecimento; Planejamento e líder de núcleo: projeto
  de integração e do núcleo). Sensível não afrouxa: saúde, emergência
  e documentos de terceiros seguem a matriz.

## Áreas cercadas (34 gatilhos)

Projeto; tarefa com checklist, link e dependência; compra (pedido,
cotação, fornecedor, necessidade de material); financeiro
(lançamento e orçamento); estoque (cadastro, ajuste e exclusão de
item); oficina (ferramenta com subsistema); engenharia (documento,
versão, mudança de engenharia, modelo CAD, vínculo CAD, BOM);
qualidade (requisito, validação, não conformidade); membros (ficha
institucional, dado pessoal, saúde e emergência — já fechados, a
cerca só registra o que a permissão deixar passar, ex.: Gerente
gravando documento de membro de outro subsistema); patrocínio
(patrocinador e interação); comunicado; calendário (evento e
reunião); conhecimento (aberto entre subsistemas para quem escreve,
como a proposta prevê); seletivo (processo e candidato, pelo
subsistema de interesse).

## Exceções sem aviso

Dependência entre subsistemas; tarefa atribuída à pessoa (mover e
concluir, não criar se atribuindo); compra ligada à tarefa ou projeto
do subsistema da pessoa ou à tarefa atribuída a ela (aprovar continua
cercado); não conformidade crítica (emergência detectável); próprio
registro ao editar ou excluir (criar em outro subsistema não vira
próprio por ser a autora); movimentação de estoque (retirada,
devolução e entrada mudam só o saldo e são livres entre
subsistemas). Mover registro de subsistema confere os dois lados.

## Fora da cerca, e por quê

- Retirada/devolução/entrada de estoque e reservas/recebimentos do
  fluxo operacional: livres por desenho ou escrita só por RPC do
  fluxo (`inventory_transactions`, `inventory_reservations`,
  `purchase_receipts`); a decisão da compra em si é cercada.
- RIC (`ideas`, `idea_votes`): aberto para a equipe toda, inclusive
  Trainee, por desenho da proposta.
- Comentário de tarefa, lembrete, notificação, presença, voto:
  conversa e registro pessoal, não escrita operacional de subsistema.
- Competições e checklist de competição: Gerente edita para a equipe
  toda na proposta; sem subsistema do registro.
- Participação competição × protótipo, resultado por prova e
  premiação (0039/0040, CP1+CP2) e foto de capa do protótipo:
  registro institucional e estrutura da equipe, escrita por
  `competitions.manage`/`prototypes.manage` (Capitania, Vice e
  Gerente), sem subsistema do registro.
- Protótipos, subsistemas e temporadas: estrutura da equipe, já
  restrita a Capitania/Vice/Gerente por permissão, sem subsistema do
  registro.
- Cargos, vínculos, selo, piloto e aprovação de cadastro: governança
  da 0034, não cerca.
- Pilotos (`driver_records`): função piloto e comando, já cercado.
- CalangoGPT (`ai_*`): fronteira própria (0018/0028); a escrita
  operacional dele cai nas tabelas cercadas com a sessão de quem pede.
- Grafo (`entity_relationships`, vistas e posições), simulações:
  relação entre entidades é integração; vista é pessoal.
- Logs, auditoria, configurações e matriz de permissões: sistema e
  selo técnico.
- Ferramenta sem subsistema: cerca só onde há subsistema do item.

## Alinhamento interface e banco

Na integração final da H3, `evaluateScope` em `lib/escopo.ts` foi
alinhado ao `scope_actor_in_scope` do banco: o núcleo dono da área
fechada escreve também em registro ligado a outro subsistema
(lançamento do caixa com subsistema de Freios pelo núcleo Financeiro,
ficha de membro de Freios pelo RH), porque quem cuida da área é o
núcleo. A exceção parcial da compra vale dos dois lados: o Financeiro
aprova e acompanha compra de qualquer subsistema, mas pedir compra
continua sendo do subsistema que pede. Trainee vinculado a núcleo e
núcleo inativo também não dão escrita de área dos dois lados. A
regressão está em `scripts/test-escopo.mjs`.

Divergência restante, conhecida e aceita: a interface cerca protótipo
e ferramenta sem subsistema; o banco não registra aviso nesses dois
casos (motivos acima).

## Prova

Postgres descartável (PGlite WASM, stubs mínimos de `auth`/`storage`,
extensão `vector` substituída por texto só no descartável): baseline
0001–0034 + 0035 + 0036 aplicadas e reaplicadas sem erro; 47
verificações por cargo/subsistema/núcleo — dentro sem aviso, fora com
aviso e campos completos, exceções sem aviso, leitura livre, avisos
só para comando, troca de modo só Capitania com selo e auditada,
trava recusando em português sem nome de tabela e mantendo exceções.
Harness reproduzível em `scripts/cerca-h3-pg.mjs` (requer
`@electric-sql/pglite` instalado fora das dependências do projeto).
Limite: PGlite não é o Supabase real; homologação em projeto de teste
continua sendo a prova final antes de ligar a trava.
