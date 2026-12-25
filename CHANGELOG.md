# Changelog — Calangoverso

Histórico real de entregas (dezembro de 2026), agrupado por entrega.
Migrations citadas em cada item; detalhe em
[docs/migrations.md](docs/migrations.md).

## 2026-12-25 (madrugada, correção) — Salvar a própria ficha não quebra cargos

- Cargos e subsistemas gravam por diferença: salvar sem mexer não toca
  `user_roles`; antes o delete+insert removia a permissão de quem salvava
  a própria ficha e a RLS recusava o insert. Remover o próprio último
  cargo de gestão é recusado com mensagem clara. Erro de RLS neste fluxo
  vira português compreensível. Sem migration.

## 2026-12-25 (madrugada, ajuste) — Aba Status revisada contra a realidade

- Seletor de temporada extenso com criação na hora no formulário de protótipo e de membro (anos passados e futuros sugeridos, duplicada recusada); header, filtro de membros e Administração ordenados da mais recente para a mais antiga.
- Status das 33 abas revisado: 28 completas, parciais só as 5 do
  CalangoGPT, sem provedor da equipe, com o limite na descrição.
- Aba sem lista repetida, versão sem significado e histórico manual:
  resumo por hub, esquema até a migration 0028, Modelo CAD lendo o
  modelo atual cadastrado, SMTP e backup declarados como pendência e
  lista curta de decisões da equipe. Sem migration.

## 2026-12-25 (madrugada) — Assistente único: Dicas dentro do CalangoGPT

- Um launcher só na tela, com o mascote oficial e selo de dica
  acionável. Painel único com dois modos, Dicas e Perguntar, abrindo
  no último modo usado. Componentes antigos do companheiro e do
  widget removidos.
- Perguntar no painel: modo local no servidor com sessão, provedor em
  streaming quando configurado, selo de modo e fontes citadas.
  Pergunta avulsa fora do histórico. Escrita não executa no painel: a
  prévia exata e a confirmação seguem na conversa completa.
- Briefing "Resumo do dia" nascendo das dicas acionáveis da tela.
  Ctrl+K ganha ação explícita de perguntar e de ver as dicas.
- Preferências migradas sem ressuscitar modo ocultado: quem ocultou
  Dicas ou Perguntar mantém o modo oculto dentro do painel; quem
  ocultou os dois não tem launcher. Em /cali o launcher some para não
  cobrir o compositor. Sem migration.

## 2026-12-24 (noite, ajuste) — Cálculo Estrutural no lugar de Ergonomia

- Correção de Marcelo: a equipe não tem Ergonomia; tem **Cálculo
  Estrutural**, que herda a cor roxa #A855F7. Migration 0027 renomeia o
  subsistema preservando id e vínculos; peças CAD nomeadas com o termo
  antigo continuam agrupando pelo alias.

## 2026-12-24 (noite) — Spec de 48 seções: P0, P1, reorganização, P2 e P3

- **P0 Segurança** (migration 0018): fronteira de confiança do
  CalangoGPT (cliente nunca fornece prompt de sistema; servidor executa
  ferramentas), endurecimento de RLS/memória/auditoria, limites de uso
  persistentes, headers de segurança, fail-fast em produção sem
  configuração (sem cair em demo silencioso).
- **P1** (migration 0019 + código): unidade original declarada do Modelo
  CAD; layout/sidebar novos, busca global Ctrl+K, dashboard inteligente,
  CI no GitHub Actions (verde; `ci.yml` atualizado manualmente pela web —
  a integração de publicação não empurra workflows).
- **Reorganização de todas as abas** no padrão do dashboard.
- **P2 Integração operacional** (0020): necessidade → reserva/compra →
  aprovação → financeiro → recebimento parcial → estoque → desbloqueio
  humano (nunca automático).
- **P2 CAD** (0021): árvore de montagem e associações de componente a
  tarefa/compra/documento/estoque/subsistema.
- **P2 Membros/LGPD** (0023): solicitações do titular com decisão
  registrada e transições no banco; exportação sensível auditada.
- **P2 Base de conhecimento do CalangoGPT** (0024): invalidação de
  trechos indexados ao despublicar/editar documento.
- **P2 Mapa**: presets e uso mobile do Mapa de Dependências.
- **P2 Performance/PWA**: carregamento preguiçoso de coleções e aviso de
  nova versão.
- **P3 Refinamento** (sem migration): dashboards personalizados com
  visões nomeadas por usuário e densidade compacta/confortável, tema
  claro revisado, mascote companheiro com dicas contextuais por
  permissão, documentação final em `docs/` e relatório da seção 47.
- **Confirmar senha** no cadastro, na redefinição e nas configurações.
- **Excluir item do estoque** pela tela (0025): RPC transacional
  auditada.
- **Aniversários** (0026): data de nascimento na ficha com idade ao
  lado (dados pessoais), aniversário recorrente no Calendário e widget
  Aniversariantes do mês no dashboard. Calendário/dashboard leem só
  dia/mês da view `member_birthdays`; o ano nunca sai dos dados
  pessoais. 29/02 comemora em 28/02 em ano não bissexto.
- Confirmação de e-mail do Supabase desligada (mailer embutido de
  2/hora; fila de aprovação é o controle). SMTP próprio pendente.

## 2026-12-24 — Go-live e homologação completa

- Supabase organização "CalangoTec Baja" (Free), projeto em São Paulo
  (`sa-east-1`); baseline consolidada aplicada (70 tabelas/views, 219
  policies, 62 permissões, 9 cargos, 0 protótipos demo).
- Código no repositório público `CalangoTecBaja/CalangoVerso` (público
  para o Vercel Hobby); app no ar em `calango-verso.vercel.app` com login
  real.
- Migrations de homologação: 0014 (grants da API), 0015 (perfil só após
  aprovação), 0016 (histórico de tarefa; tarefa bloqueada não conclui),
  0017 (CAD otimizado + arquivo completo no Drive).
- Homologado ao vivo: login/aprovação, negações por cargo inclusive por
  URL direta, estoque nunca negativo, tarefa bloqueada, RIC (adoção),
  GLB real >100 MB otimizado no navegador (349 peças, explodida/isolada/
  clique), CalangoGPT local + recusa de financeiro para Trainee,
  retirada no celular, confirmar senha, excluir item do estoque.
- Preparação R2 (recursos congelados para homologar): baseline
  equivalente às migrations, auditoria de permissões (62; proposta
  enxuta ~30 documentada, não aplicada), Next.js 15.5.31, remoção de
  `[DEMO]` testada, kit de homologação e tabela de paridade.

## 2026-12-23 — Construção inicial (como CalangoHub, renomeado Calangoverso)

- Plataforma interna completa: 12 hubs por frequência de uso (R1),
  membros/cargos, subsistemas, protótipos, projetos/tarefas, estoque,
  oficina, engenharia, qualidade, compras, financeiro, patrocínios,
  competições, pilotos, seletivos, conhecimento, comunicação, calendário.
  Migrations 0001–0005 (núcleo, RBAC 9 cargos/44 permissões, operação,
  RLS/RPC de estoque, Storage privado).
- Ideias do Cronograma Pré-Teste (0006): cores fixas por subsistema,
  contagem de prazo, visões Calendário/Gantt/árvore, dependências/marcos,
  "+ Sou eu", Compras, Lembretes — sem importar as 62 tarefas reais.
- Projetos P1+P2 (0009): detalhe da tarefa, checklist/links/histórico,
  página do projeto.
- **RIC exato** (0007): réplica do Repositório de Ideias real, com as 6
  URLs externas centralizadas em `lib/ric.ts`.
- **Modelo CAD** (0008): 3D/2D/explodida por subsistema; esquemático
  `[DEMO]` procedural até o modelo real.
- **Mapa de Dependências** (0010–0011): grafo, bloqueios, impacto,
  gargalos, caminho crítico, visualizações salvas pessoal/equipe.
- **Membros "Nossa equipe"** (0012): categorias sensíveis em tabelas
  separadas; saúde/emergência só Capitania/Orientador (Administrador
  fora); +9 permissões (total 53).
- **CalangoGPT** (0013): assistente interno com ferramentas por
  permissão de quem pergunta, memória com aprovação humana, modo local
  identificado sem chave; +9 permissões `ai.*` (total 62).
- Identidade amarelo/preto (`#FFCC00`/`#0A0A0A`), slogan "Sete times. Um
  carro. Uma plataforma.", PWA sem cache de dado autenticado, modo demo
  isolado e identificado sem Supabase configurado.
