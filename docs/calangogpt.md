# CalangoGPT

Assistente interno da equipe ("A inteligência por trás de cada
conquista."). Hub próprio com Conversa, Memória, Rascunhos e briefings,
Base indexada e Control Center.

## Fronteira de confiança (regra central)

Endurecida na migration 0018 (P0 de segurança):

- **O cliente nunca fornece o prompt de sistema** nem decide ferramenta:
  o servidor monta o contexto e executa as ferramentas.
- **CalangoGPT enxerga no máximo o acesso de quem pergunta.** Cada
  ferramenta verifica a permissão do módulo dono — Trainee não lê
  financeiro nem pilotos pelo assistente (recusa homologada ao vivo).
  Especialidade (Financeiro, Engenharia…) só escolhe instruções/
  ferramentas; nunca amplia acesso.
- **Dado sensível de membro nunca entra** em contexto, ferramenta,
  memória, log ou provedor externo.
- Conversas, mensagens, rascunhos e prévias são do dono; o Control
  Center lê agregados e auditoria, nunca conversa privada alheia.
- Memórias têm escopo e aprovação humana; nada permanente sozinho,
  autoaprovação coletiva é bloqueada no banco.
- Base de conhecimento (0024): despublicar/editar documento invalida os
  trechos indexados no banco — quem não vê (mais) o documento não recebe
  o trecho.
- Ações de escrita exigem permissão `ai.execute_actions` e confirmação;
  o resultado é rascunho/prévia para revisão humana quando aplicável.

## Modo local × provedor

- **Modo local (atual)**: sem provedor configurado, roda identificado
  como local, com ferramentas internas determinísticas e custo zero.
  Nenhuma chave existe ou foi inventada.
- **Provedor real**: a administração define provedor, modelo e chave
  **só em variáveis de ambiente do servidor** (`CALI_PROVIDER`,
  `CALI_MODEL`, `CALI_<PROVEDOR>_API_KEY` etc. — nomes em
  `.env.example`, sem valores no repositório). Confira o nome atual do
  modelo na documentação do provedor antes de usar; nenhum modelo é
  padrão garantido.
- Pesquisa externa é desligada por padrão e exige configuração no
  servidor + Control Center + permissão `ai.use_external_search`.

## Limites e custos

- Limites de uso são **persistentes no banco** (0018) e, desde a
  migration 0050, a contagem oficial é a reserva atômica no
  servidor: limite diário e orçamento mensal global da equipe são
  reservados antes do gasto, sem janela de concorrência e sem
  expor registro de outra pessoa. O cliente não conta mensagem
  própria e mensagem em modo local não consome cota do provedor.
  Sem a 0050 ou sem `SUPABASE_SERVICE_ROLE_KEY` no servidor, o
  provedor bloqueia declarado e o modo local segue.
- Custo só existe com provedor real; a estimativa usa os preços por
  milhão de tokens configurados em `CALI_INPUT_PRICE_PER_MILLION_USD` /
  `CALI_OUTPUT_PRICE_PER_MILLION_USD` e é exibida como estimativa
  rotulada, não como fatura.
- Permissões `ai.*` (9): uso e ferramentas internas para todos os cargos
  ativos; executar ações para quem já escreve nos módulos; pesquisa
  externa, base e aprovação de memórias para Administrador/Capitania/
  Gerente/Líder; uso para Administrador/Capitania/Gerente; modelos e
  configurações para Administrador/Capitania.

**Pendente**: decisão da equipe sobre provedor/chave (conta e custo de
quem) — até lá, modo local identificado é o comportamento oficial.
