# Relatório final — Calangoverso (§47)

Documentação final (Fase 12) do spec de 48 seções, dezembro de 2026.
Este relatório fica em `docs/RELATORIO-FINAL.md`.

Critério de classificação, sem inflar: **validada** é só o que foi
exercitado ao vivo em produção (`calango-verso.vercel.app`) na
homologação de 24/12/2026. Implementado + testes de lógica + CI verde,
sem exercício ao vivo, é **aguardando homologação** (visual/funcional),
mesmo com o código no ar.

## Implementada e validada (ao vivo em produção)

- Login real (Supabase Auth), cadastro na fila e **perfil só após
  aprovação** na Administração (0015), com cargo e subsistema.
- **Negação por cargo**, inclusive por URL direta (Trainee sem
  Financeiro/Oficina no menu nem na rota).
- **Estoque nunca negativo**: retirada acima do saldo recusada no
  servidor; histórico com quem/quando; retirada no celular.
- **Tarefa bloqueada não conclui** até a predecessora concluir (0016).
- **RIC**: fluxo interno e adoção de ideia; destinos externos exatos.
- **Modelo CAD real**: GLB >100 MB otimizado no navegador, 349 peças,
  cores por subsistema, explodida/isolada/clique (0017).
- **CalangoGPT em modo local** + recusa de financeiro para Trainee.
- **Confirmar senha** (cadastro/redefinição/configurações) e **excluir
  item do estoque** pela tela (0025), confirmados em uso.
- **Go-live**: baseline aplicada no Supabase (São Paulo), repositório
  público, Vercel no ar, CI verde.

## Implementada, aguardando homologação (visual/funcional ao vivo)

- P0 segurança completo (0018): fronteira de confiança do CalangoGPT,
  RLS/memória/auditoria endurecidos, limites persistentes, headers,
  fail-fast — coberto por testes/CI, sem rodada visual completa.
- P1 (0019 + código): unidade CAD declarada, layout/sidebar, Ctrl+K,
  dashboard inteligente.
- Reorganização de todas as abas no padrão do dashboard.
- P2 integração operacional (0020): fluxo necessidade → reserva/compra →
  aprovação → financeiro → recebimento parcial → estoque → desbloqueio
  humano, ponta a ponta com dado real de teste.
- P2 CAD árvore/associações (0021) com o modelo real.
- P2 LGPD (0023): solicitação do titular ponta a ponta e exportação
  auditada.
- P2 base de conhecimento do CalangoGPT (0024): invalidação ao
  despublicar/editar.
- P2 mapa presets/mobile, performance e aviso de nova versão do PWA.
- Módulos construídos em 23/12 além do smoke (oficina, ferramentas,
  qualidade, compras, patrocínios, competições, pilotos, seletivos,
  relatórios, conhecimento) em uso real contínuo.
- **P3 refinamento**: dashboards personalizados (visões nomeadas por
  usuário, densidade compacta/confortável, tema claro revisado),
  mascote companheiro com dicas contextuais por permissão e
  documentação final — implementados localmente, sem migration,
  aguardando homologação visual.

## Parcial

- **CalangoGPT**: completo em modo local; provedor real implementado mas
  nunca exercitado com chave (ver dependente de configuração/decisão).
- **E-mail**: cadastro funciona sem confirmação (fila de aprovação é o
  controle); recuperação de senha depende do mailer limitado até o SMTP
  próprio.
- **Dashboards**: presets/dashboard inteligente entregues; visões
  nomeadas, densidade e mascote companheiro (P3) implementados
  localmente, aguardando homologação visual.

## Dependente de configuração

- **SMTP próprio** no Supabase (recuperação de senha confiável).
- **Provedor/chave do CalangoGPT** em variáveis de ambiente do servidor,
  se a equipe decidir ligar (conta/custo definidos por ela).
- Pesquisa externa do CalangoGPT (desligada por padrão; exige servidor +
  Control Center + permissão).

## Dependente de decisão da equipe

- **Base legal e retenção LGPD** por categoria de dado sensível, antes
  de cadastro real em massa.
- **Subsistemas 5 × 7**: divisão definitiva (hoje 7 configuráveis).
- **Importar as 62 tarefas do cronograma** (ideias incorporadas; tarefas
  reais não importadas).
- **Proposta enxuta de permissões** (62 → ~30): documentada, aguardando
  aprovação item a item; matriz atual segue vigente.
- **Limpeza dos dados de teste restantes** da homologação e **piloto
  com grupo pequeno** em dado real antes da abertura geral.

## Não implementada

- Importação automática das tarefas do cronograma e qualquer publicação
  automática no site institucional (fora de escopo sem autorização).

## Documentação entregue nesta fase

`docs/` (arquitetura, permissões/RBAC, migrations, deploy, homologação,
operação/LGPD, CalangoGPT, CAD, RIC, limites conhecidos e este
relatório), `README.md` atualizado apontando para `docs/` e
`CHANGELOG.md` com o histórico real. Sem segredos nem valores de
ambiente em nenhum documento.
