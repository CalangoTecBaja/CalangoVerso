# Operação e LGPD

## Operação do dia a dia

- **Entrada de membros**: fila de aprovação em Administração (perfil só
  após aprovação, com cargo e subsistema). Convites pelo app exigem
  `SUPABASE_SERVICE_ROLE_KEY` no servidor; sem ela, convide pelo painel
  do Supabase — quem aceita também entra na fila.
- **Cargos**: conceder o menor cargo que resolve; Administrador não é
  cargo padrão (e nem acessa dado sensível — ver
  [permissoes-rbac.md](permissoes-rbac.md)).
- **Dados de teste**: contas sintéticas e itens de teste são apagados
  após homologação; `[DEMO]` nunca vira dado oficial.
- **Auditoria**: movimentações de estoque, aprovações, exclusões e
  exportações sensíveis registram quem e quando. Logs de acesso a dados
  de membros: `members.view_access_logs` (Administrador, Capitania).
- **Backup**: plano Free do Supabase tem limites próprios de backup/
  restauração — confira o plano vigente antes de depender dele como
  única cópia de dado oficial.

## Dados pessoais e categorias sensíveis

- Diretório institucional (nome, cargo, subsistema) é visível à equipe.
- Documentos/contato (CPF/RG etc.): Capitania e Gerente.
- Saúde e contatos de emergência: só Capitania (edita) e Orientador
  (consulta) — nem Administrador geral. A própria pessoa sempre acessa
  os próprios dados.
- Exportação de dado sensível: só Capitania, **auditada**
  (`members.export_sensitive_data`).

## Solicitações do titular

Fluxo implementado (migration 0023): a pessoa solicita acesso/correção/
exclusão dos próprios dados; a solicitação passa por análise
(`em_analise`) e decisão registrada (nota, quem decidiu, quando), com
transições impostas por trigger no banco — não é só a tela que controla.
Atender à solicitação continua sendo ato humano da Capitania/
Administração; o sistema registra o caminho.

## Pendências de governança (decisão da equipe)

- **Base legal e retenção a definir**: antes de cadastrar dado real
  sensível em massa, a equipe precisa definir e registrar a base legal
  (LGPD) de cada categoria e por quanto tempo cada dado é retido
  (incluindo o que acontece quando o membro sai da equipe). O sistema já
  separa as categorias e restringe o acesso; a definição formal é
  pendência de decisão, não de código.
- **SMTP próprio** para recuperação de senha confiável (ver
  [deploy.md](deploy.md)).
- Piloto com grupo pequeno e dado real antes de abrir para a equipe
  inteira, com limpeza conferida dos dados de teste restantes.
