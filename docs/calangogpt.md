# CalangoGPT

Assistente interno da equipe ("A inteligência por trás de cada
conquista."). Hub próprio com Conversa, Memória, Rascunhos e
briefings, Base indexada e Control Center. O Mapa de Dependências
mora em Projetos e o Regulamento é hub próprio. Esquema aplicado em
produção: 0064, com as migrations 0060 a 0064 de cronogramas rodadas.

Estado oficial hoje: **modo local identificado, custo zero, nenhuma
chave existe ou foi inventada**. Provedor é código completo atrás de
variável de ambiente que a equipe ainda não configurou. A onda G1
(27/12/2026) corrigiu o que quebrava e passou a declarar o que
falta; a onda G2 (27/12/2026) cobriu as áreas novas em leitura, a
onda G3 (27/12/2026) ligou o contexto de tela e completou a escrita,
a onda G4 deixou o provedor pronto sem chave, a onda G5 persistiu a
semântica com migrations 0065 a 0067 pendentes de rodar e a onda G6
fechou a regra anti-buraco e o roteiro de homologação por cargo,
sem migration nova.

## Fronteira de confiança (regra central)

- **O cliente nunca fornece o prompt de sistema** nem decide
  ferramenta: o servidor monta o contexto, executa as ferramentas e
  todo conteúdo recuperado vai em bloco delimitado, declarado não
  confiável.
- **CalangoGPT enxerga no máximo o acesso de quem pergunta.** Cada
  ferramenta verifica a permissão do módulo dono no banco, a leitura
  usa a sessão de quem pergunta com a RLS dela, e ferramenta negada
  nem lê tabela. Especialidade só escolhe instrução e ferramentas;
  nunca amplia acesso.
- **Dado sensível de membro nunca entra** em contexto, ferramenta,
  memória, embedding ou log: saúde, emergência, documentos pessoais,
  pilotos, candidatos e contato de patrocinador estão fora por
  desenho, para qualquer cargo. O **NAAB** também: nenhum registro
  dele entra no assistente, e pergunta sobre o NAAB recebe a
  declaração de área excluída.
- **Financeiro restrito**: agregado da fonte única para a equipe,
  incluindo Trainee, como na aba desde a migration 0047. Lançamento
  individual e valor de patrocínio só com `finance.view`, de
  Capitania, Vice-capitania ou liderança do núcleo Financeiro.
  Contato de patrocinador nunca. Erro da fonte vira indisponível
  declarado, nunca zero.
- **O selo de administrador não concede nenhuma permissão do
  assistente.** Ele é selo técnico independente: quem pergunta pelo
  CalangoGPT vale pelo cargo, e selo sozinho não lê financeiro,
  sensível nem conversa alheia.
- Conversas, mensagens, rascunhos e prévias são do dono; o Control
  Center lê agregados e auditoria, nunca conversa privada alheia.
- Memórias têm escopo e aprovação sempre por outra pessoa;
  institucional só Capitania. Nada permanente sozinho e memória com
  dado sensível é proibida. Só memória aprovada e visível entra no
  contexto.
- Base de conhecimento: só artigo publicado, documento aprovado e
  comunicado publicado indexam, com a permissão exata da fonte
  conferida antes de recuperar trecho. Despublicar ou editar a fonte
  invalida o trecho. Reindexação do retrato gravado é só com clique
  de quem tem `ai.manage_knowledge`: abrir a aba não escreve.
- Escrita só com prévia exata, confirmação, idempotência e
  auditoria: o cliente envia só o id da prévia, o servidor relê
  ferramenta e payload do banco, revalida a allowlist e o hash, e
  claim atômico impede execução dupla. Comunicado, documento e
  artigo nascem rascunho ou não publicados, para revisão humana.
- Pergunta e anexo digitados pela pessoa vão como ela escreveu para
  o provedor, se um dia houver provedor, e a pergunta fica no
  histórico dela. A cerca protege coleção sensível, não o que a
  própria pessoa digita: não cole dado sensível na pergunta.

## Cobertura de leitura hoje

23 ferramentas de leitura, cada uma com a permissão do módulo dono
conferida no servidor, busca por termo antes do corte, corte de
lista declarado, ausência declarada sem número inventado e citações
numeradas clicáveis:

- Diretório de membros com cargo, subsistema, núcleo de Gestão e
  liderança, competências, trajetória cadastrada pela pessoa,
  aniversário só dia e mês, ano de ingresso e completude da ficha
  em percentual. Saúde, emergência, documentos e contato nunca.
- Projetos com progresso derivado, busca e filtro por ano ou
  temporada; tarefas com minhas, atrasadas e bloqueadas.
- Cronogramas C1 a C5 inteiros: vínculo ideia e projeto, data alvo
  e origem, catálogo e total de marcos de integração, frentes,
  linha de base e escorregamento, semana, WIP, capacidade e risco
  de compra com datas.
- Lembretes próprios: vencidos, de hoje, futuros e feitos, só de
  quem pergunta. Lembrete alheio nunca entra, nem para Capitania
  ou selo.
- Regulamento para todo membro aprovado: metadados, versão,
  tópicos por subsistema já cadastrados e link para o hub. Texto
  do PDF oficial não é lido nem resumido; extração conferida é a
  onda G5.
- Temporadas e ano: atual derivada do período em America/Bahia,
  próxima, última, pendência de datas, sucessora e carros por ano.
  Ano filtra projetos, competições, financeiro e patrocínios.
- RIC completo de leitura: autor, adotante, descrição, template,
  checklist do avaliador, pauta no Calendário, decisão e feedback,
  histórico, materiais sem caminho interno, votos, projeto de
  execução, importação conferida e exportação declarada na aba.
- Modelo CAD: metadados e versões, unidade declarada, peças na
  cena do arquivo com nomeadas, genéricas e sem nome, caixa
  envolvente e associações. A contagem da cena grava no registro
  ao abrir a prévia (0093); modelo ainda não contado declara a
  falta e peça associada nunca se passa pelo total.
- Conversa social sem pedido, como saudação, agradecimento ou
  despedida, recebe resposta curta sem ferramenta, sem panorama
  da equipe e sem citação. Pedido junto segue o caminho normal.
- Oficina e ferramentas: situação, responsável, localização,
  manutenção e ferramentas com quem pergunta.
- Testes e validações: validações e não conformidades por
  subsistema, protótipo, resultado e gravidade. Requisitos sem
  coleção são declarados, nunca inventados.
- Protótipos e subsistemas como entidade: status, temporada,
  especificações do legado, fotos, participações, descrição,
  liderança, núcleos de Gestão e membros ligados.
- Estoque com saldo, mínimo, localização e movimentações:
  retiradas, devoluções e quem está com o quê derivado do
  histórico.
- Compras com datas de necessidade e entrega, risco, fornecedor,
  quantidade, vínculo com projeto, tarefa e item, e aprovação.
  Comparação de cotações sem coleção é declarada.
- Financeiro com busca, ano e tipo para quem tem acesso completo;
  sem acesso completo, só o agregado da fonte única, sem busca por
  lançamento, categoria ou credor. Patrocínios com busca por
  empresa, plano, status e histórico, tipos de apoio,
  contrapartidas com prazo e recorte por ano; contato nunca e
  valor só com acesso ao Financeiro. Competições com busca,
  recorte por ano e tipo, sete provas, itens do checklist de box
  e notas cadastradas.
- Calendário unificado: eventos, tarefas com prazo e marcos.
  Documentos, comunicados publicados, mapa em Projetos e base de
  conhecimento com citação seguem como antes.
- Administração agregada só contagem e estado para quem já abre a
  aba, por comando ou selo: cadastros aguardando, solicitações de
  cargo por status, temporadas e selos. Nome de cadastro pendente,
  justificativa e dado pessoal nunca entram.

Fora por desenho, com declaração na própria resposta: NAAB,
pilotos, candidatos de seletivo, ficha de membro e dado sensível.
Ainda sem leitura completa, declarado em `PENDING_SOURCES` em
`lib/cali-ferramentas.ts` e no Control Center: texto do PDF do
Regulamento, total de peças do arquivo CAD, requisitos de testes,
cotações comparadas, atas, notificações, artigos não publicados e
escrita de estoque (retirada e devolução seguem na aba Estoque).
Área sem ferramenta nunca responde outra área com cara de completa.

## Contexto de tela e escrita (G3)

- O launcher envia a especialidade sugerida da tela e as referências
  da entidade em tela. O módulo que mostra a entidade registra só
  tipo e id, sem botão de perguntar próprio: a porta única continua
  sendo o launcher. Sugestão contextual clicada mantém a
  especialidade dela.
- Referência de temporada, protótipo e subsistema é recorte de
  verdade: resolve contra o registro visível no cliente e no
  servidor, o rótulo nasce do registro, fora do acesso ou
  inexistente cai e a queda é declarada sem confirmar existência.
  Ferramenta cujo registro não tem esse vínculo não é filtrada por
  ele, e a resposta declara o recorte aplicado. Referência nunca
  amplia acesso nem vira instrução.
- 11 ferramentas de escrita, todas com prévia e confirmação na
  conversa completa, e escrita por frase cobre as 11: criar e
  atualizar atividade, criar projeto, solicitar compra, criar
  evento, comunicado em rascunho, documento em rascunho, proposta
  para o RIC, relação no mapa, artigo da base não publicado e
  lembrete próprio. Campo obrigatório faltando, alvo ambíguo ou não
  encontrado abre o formulário Pedir ação declarado, sem presumir
  data, valor ou registro. Seletor cortado em 60 declara o corte.
- Lembrete próprio nasce só para quem confirma, com data
  obrigatória e prévia exata. O resumo de auditoria não carrega o
  título do lembrete. Lembrete alheio continua fora de tudo.
- A relação do mapa aceita os 11 tipos de entidade do contrato,
  incluindo marco, item de estoque, compra, membro do diretório e
  validação, cada um com a permissão do módulo dono conferida antes
  de resolver nome ou existência.
- O painel do launcher não executa escrita: ele declara e leva a
  pergunta pronta, com especialidade e referências, para a conversa
  completa, sem enviar. Link com pergunta pronta também só
  preenche: enviar é clique da pessoa. Sem tool-calling nativo do
  modelo: a intenção continua por regra local declarada.

## Modo local e provedor

- **Modo local (atual)**: sem provedor configurado, roda
  identificado como local, com ferramentas determinísticas no
  servidor, memória aprovada citada e custo zero. Se o servidor não
  responder, a resposta local do navegador declara a falha, sem
  fingir memória do banco nem registro de uso. Se a leitura do
  status falhar, o selo declara modo não verificado, nunca modo
  local presumido.
- **Provedor real**: a administração define provedor, modelo e chave
  só em variáveis de ambiente do servidor (`CALI_PROVIDER`,
  `CALI_MODEL`, `CALI_<PROVEDOR>_API_KEY` e preços, nomes em
  `.env.example`, sem valores no repositório). Confira o nome atual
  do modelo na documentação do provedor antes de usar; nenhum
  modelo é padrão garantido. Ligar provedor pede dono da conta,
  orçamento mensal, limite diário e preço configurado antes.
- Pesquisa externa é desligada por padrão e exige configuração no
  servidor, Control Center e permissão `ai.use_external_search`.
  Sem preço próprio por busca, fica desligada de forma declarada.
- **G4, caminho pronto sem chave inventada**: fallback só autorizado
  e com preço próprio de cada um; sem preço, é declarado no Control
  Center e nunca é usado. A reserva do chat é pelo pior caso entre
  principal e fallbacks elegíveis, e o custo usa a tarifa de quem
  respondeu. Embeddings pedem modelo e preço próprio; sem um dos
  dois, desligados declarados e a busca textual segue. A interface
  declara que a pergunta digitada e o anexo colado vão ao provedor
  quando ele estiver ligado, e que hoje o modo é local e nada sai.
  Streaming, fallback só antes do primeiro trecho, interrupção sem
  misturar provedor e teste de conexão são provados com provedor
  simulado em `test:cali-g4`, sem chamada real e sem chave de
  verdade. O passo a passo para a equipe, com dono da conta,
  orçamento, limites e preços a conferir, sem nome de modelo como
  recomendação fechada, está em
  `docs/calangogpt-configuracao-provedor.md`.

## Limites, custos e permissões

- Limites de uso são persistentes no banco e, desde a migration
  0050, a contagem oficial é a reserva atômica no servidor: limite
  diário por pessoa e orçamento mensal global da equipe reservados
  antes do gasto, sem janela de concorrência e sem expor registro
  de outra pessoa. Mensagem em modo local não consome cota. Sem a
  0050 ou sem `SUPABASE_SERVICE_ROLE_KEY` no servidor, o provedor
  bloqueia declarado e o modo local segue.
- Custo só existe com provedor real; a estimativa usa os preços por
  milhão de tokens configurados em `CALI_INPUT_PRICE_PER_MILLION_USD`
  e `CALI_OUTPUT_PRICE_PER_MILLION_USD` e é exibida como estimativa
  rotulada, não como fatura. Custo desconhecido é nulo declarado,
  nunca zero presumido.
- Permissões `ai.*` (9), por cargo único: `ai.use` e
  `ai.use_internal_tools` para todos os cargos ativos, inclusive
  Trainee e Orientador; `ai.execute_actions` para Capitania,
  Vice-capitania, Gerente, Líder e Membro; `ai.use_external_search`,
  `ai.manage_knowledge` e `ai.approve_memories` para Capitania,
  Vice-capitania, Gerente e Líder; `ai.view_usage` para Capitania,
  Vice-capitania e Gerente; `ai.manage_models` e
  `ai.manage_settings` só Capitania. O selo de administrador não
  entra nessa lista.

## Busca semântica, extração e retenção (G5)

- Vetor persistido no trecho, com modelo, dimensão, hash do conteúdo
  e permissão da fonte. Editar ou despublicar a fonte apaga trecho e
  vetor no mesmo ato; editar o trecho limpa o vetor antigo. O
  ranking é no servidor, por cosseno sobre os vetores visíveis para
  quem pergunta, e devolve trecho só de fonte visível, com link,
  seção e versão. Vetor não desce ao navegador e vetor de outro
  modelo não entra no ranking. Indexar vetores roda em lotes de até
  40 trechos, com restante declarado, e trecho fora do acesso de
  quem indexa não é embeddado.
- PDF e planilha só entram com extração cadastrada e conferida por
  outra pessoa na aba Base indexada, com título, versão, seção e
  página ou célula. Pendente, rejeitada e arquivada nunca indexam.
  Regulamento é extração conferida com permissão de todo membro
  aprovado; sem extração conferida sobre o tema, a falta é declarada
  e nenhuma regra é inventada. Editar extração conferida devolve
  para pendente e apaga os trechos.
- Preferência do assistente sincronizada por conta, só do dono,
  com cópia local declarada quando a conta não responde. Retenção
  pelo prazo do Control Center, com rotina diária no banco via
  pg_cron quando disponível e passo manual documentado quando não
  agendada; memória aprovada, extração conferida e trecho indexado
  nunca entram. Memória rejeitada exige motivo e quem propôs
  desarquiva ou reabre com motivo, voltando a pendente para nova
  aprovação. Auditoria cobre prévia, memória, indexação, extração,
  configuração, exportação e conversa excluída, sem conteúdo
  sensível no detalhe. Migrations 0065, 0066 e 0067, nesta ordem,
  sobre o esquema 0064 aplicado; Marcelo roda e só depois o código
  sobe.

## Processo anti-buraco e homologação (G6)

- Toda aba declara a cobertura do assistente em
  `lib/cali-cobertura.ts`: o que o CalangoGPT lê, escreve, cita e
  sugere daquela área, qual dica e qual especialidade de tela ela
  tem, ou fora por desenho com o motivo. Onda nova que cria hub,
  aba ou área declara essa cobertura no mesmo ato em que a área
  nasce, junto com ferramenta, dica, sugestão e especialidade
  quando houver. Declarar fora é legítimo e às vezes obrigatório,
  como NAAB, pilotos, candidatos e dado sensível; ficar sem
  declarar, não.
- A trava é `npm run test:cali-g6`, na CI: aba nova sem entrada,
  entrada velha sem aba, ferramenta citada que não existe,
  ferramenta órfã sem aba dona, dica ou especialidade divergindo
  do código real e sugestão que não resolve pela tela quebram a
  CI. Ferramenta nova também entra no registro no mesmo ato, com a
  aba dona declarada.
- Sugestão contextual nasce da tela real, hub e aba permitida, não
  só do caminho da rota. Aba fora por desenho resolve para nenhuma
  sugestão, em vez de herdar a do hub vizinho. Rascunho e briefing
  cobrem cronogramas, mapa, RIC, patrocínios, regulamento,
  lembretes próprios só em contagem e modelo CAD, cada seção com a
  permissão do módulo dono e coleção não carregada declarada em
  vez de virar zero. Imagem em markdown do modelo não carrega
  arquivo externo: vira texto com o alternativo declarado.
- O roteiro de homologação ao vivo por cargo é
  `HOMOLOGACAO-CALANGOGPT.md`, na pasta de briefs da equipe, com
  Capitania, Vice-capitania, Gerente, Líder, Membro, Trainee e
  Orientador, negação, agregado financeiro, escrita confirmada,
  memória com duas contas, orçamento, dicas, mobile, teclado e
  leitor de tela, com passo, esperado e folha de registro. Nada
  está homologado sem ter sido clicado: item não clicado fica
  pendente e item dependente de chave fica não aplicável com
  motivo, nunca aprovado por escrito.

**Pendente**: Marcelo rodar as migrations 0065 a 0067 e o código
subir, decisão da equipe sobre provedor e chave, com conta e custo
de quem, e executar o roteiro de homologação ao vivo por cargo.
Até lá, modo local identificado é o comportamento oficial. Busca
semântica, fallback, streaming e custo contra fatura só se provam
ao vivo com a chave real da equipe, e homologação só se prova
clicando.
