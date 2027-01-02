# Changelog — Calangoverso

Histórico real de entregas (dezembro de 2026), agrupado por entrega.
Migrations citadas em cada item; detalhe em
[docs/migrations.md](docs/migrations.md).

## 2027-01-02 (Polimento visual: grade do início, menu e subsistemas)

- Início em duas colunas só em telas largas (xl), uma coluna nas
  menores, com a ordem de leitura e de personalização preservada e
  sem altura mínima artificial. Cabeçalho de widget e bloco do
  marco mais compactos, número de dias e datas se adaptando à
  largura sem empurrar o cartão.
- Menu lateral mais compacto no desktop: espaçamentos decorativos
  entre grupos, logo e linhas menores, mantendo alvos de 40px,
  drawer, modo recolhido, selos, rotas e rolagem interna.
- Grade de subsistemas com duas colunas até xl e três em telas
  maiores, respeitando os tokens de densidade no respiro e no
  cartão. Ícones, cores, dados e o texto de subsistema sem tarefas
  ficam como estavam. Verificação nova em `test:or6-visual` trava
  grade, ordem e densidade. Marca, temas, densidade, ordem dos
  widgets, rotas e dados preservados; conferência visual nos
  breakpoints e nos dois temas fica para o smoke.

## 2027-01-02 (Refatoração: adaptadores e campos compartilhados)

- Adaptadores puros de Formulários (perguntas, modelos, público,
  respostas, progresso e serialização do estado de demonstração)
  saíram da tela para `lib/formularios-adaptadores.ts`, movidos sem
  reescrever: payloads, grupos, janelas, campos anuláveis, marcas,
  gabaritos e a separação do registro anônimo ficam como estavam.
  A tela de formulários cai de 11.748 para 10.788 linhas.
- Nome exibido e conversão de data e hora civil da Bahia, que
  existiam duplicados em Formulários e Assinaturas, viraram
  `lib/documentos-campos.ts` com o mesmo contrato, incluindo a
  tolerância a prazo vazio. Menu de ações e campo de resposta de
  Assinaturas foram extraídos para
  `components/modules/assinaturas-campos.tsx` sem mudar tela,
  validação, upload ou aceite no Gov. A tela de assinaturas cai
  de 3.738 para 3.591 linhas.
- Módulos puros e partes registrados em `scripts/modulos-puros.mjs`
  para as suítes estáticas lerem o conjunto, e duas verificações
  novas em `test:formularios` travam o contrato das conversões e
  a ida e volta dos adaptadores na seed sintética. Nenhum contrato
  de banco, permissão ou tela muda. A continuação da refatoração
  em recortes menores fica registrada como dívida, sem reescrita.

## 2027-01-02 (Integridade: status honesto e zero sem barra)

- Descrições das abas do CalangoGPT não afirmam mais provedor
  pendente: a configuração vem do servidor, com consulta, erro,
  modo local e provedor configurado como estados distintos em
  `caliStatusPresentation`. Configurado não é selo de saúde, e a
  classificação funcional das abas não muda. SMTP e backup seguem
  pendência conhecida declarada, não verificada na tela.
- Subsistema sem tarefas no recorte mostra texto, sem barra 0/0, no
  card e no Radar do Início. Busca de subsistema tolera líder
  indefinido sem quebrar, mantendo conta oculta fora.
- `docs/migrations.md` registra 0094 e 0095 rodadas por Marcelo em
  2027-01-01 e ganha a conferência de consistência do ambiente,
  sem migration nova. Saneamento de dados reais segue proposta
  para confirmação humana, nada gravado.

## 2027-01-01 (CI: descoberta automática de suítes e virada de ano)

- `test:pg-temporadas` não depende mais do calendário: os anos do
  cenário derivam do ano da execução em America/Bahia, a temporada
  semeada pela baseline fica isolada fora da faixa exercitada e
  `TEMPORADAS_PG_ANO` simula o ano para provar a suíte dos dois
  lados da virada. A colisão que derrubava a suíte na virada de
  2026 para 2027 não volta.
- O `ci.yml` não lista mais suíte por suíte: `scripts/suites-ci.mjs`
  parte os scripts `test:*`/`audit:*` do `package.json` em guarda,
  principal e Postgres, e `scripts/rodar-suites-ci.mjs` executa cada
  partição. Suíte nova entra só no `package.json`. A guarda
  `test:ci-cobertura` prova a partição completa, a descoberta de
  suíte nova simulada e o workflow sem lista manual. Falta uma
  última colagem manual do `ci.yml` pela web do GitHub, porque a
  integração de publicação não empurra `.github/workflows/`; depois
  dela, nenhuma onda pede colagem.

## 2027-01-01 (Assinaturas: seletor de público único, L4)

- Nova coleta adota o mesmo seletor de Formulários, com título
  Público da coleta e união de recortes do mesmo tipo, como Líder
  e Gerente juntos, pessoa contada uma vez. A cópia própria do
  seletor saiu de Assinaturas; conferência da coleta em uma linha
  na barra de resumo, sem repetir nomes, contagem só no cabeçalho
  do seletor e no botão, fora do escopo em linha vermelha com
  botão travado e selo na linha da pessoa.
- Migration 0095 aditiva e idempotente, rodada por Marcelo em
  2027-01-01 depois da 0094 e antes do deploy: a coleta grava a origem do
  público (tipo, recortes em união e descrição) junto da lista
  nominal congelada, coleta antiga lê igual, chamada antiga da
  RPC continua compatível, equipe toda só do comando e conta
  oculta ou inativa fora também no servidor. Trava de duplicação
  estendida em `test:publico-seletor` para o quinto uso.

## 2027-01-01 (Formulários: seletor de público único, L1 a L3)

- L1, seletor compartilhado: montar público sai do módulo de
  Formulários para `components/publico-seletor.tsx`, com título por
  contexto, fiação única de nomes e fora do escopo nos quatro usos,
  textos de regra em constantes únicas em `lib/publico.ts`, Como
  funciona recolhido e conferência dupla de Adicionar grupo fundida
  em uma barra de resumo. Sem mudança de comportamento nem de
  banco.
- L2, seletor novo: chips de tipo visíveis com seleção guardada por
  tipo durante a visita, busca única, lista compacta em duas
  colunas no desktop e uma no celular com iniciais na cor do
  subsistema principal, cargo e subsistema em apoio, selos de
  estado na linha, chips de selecionadas removíveis, selecionar
  todos do recorte de busca, só selecionadas, limpar, contagem viva
  só no cabeçalho e no botão de ação e barra de resumo única com
  ver nomes recolhido e fora do escopo em linha vermelha.
- L3, cascas finas: Abrir formulário com ritmo em uma linha, prazo
  teto como selo com atalho para Configurações e link curto para
  dividir em grupos; Adicionar grupo ou pessoas com destino, nome e
  janela compactos, anunciar pequeno sem ajuda permanente e mover
  só quando há quem mover; divisão do modelo com resumo recolhido
  por grupo e repetir modelo herdando o seletor só quando ligado e
  sem divisão guardada. Trava em `test:publico-seletor`. L4, que
  leva o mesmo seletor para Assinaturas com união de recortes,
  entrou na onda seguinte, acima.

## 2027-01-01 (Cards de subsistema sem nome do líder)

- Os cards de subsistema não mostram mais o nome do líder. A
  liderança continua aparecendo dentro da janela do subsistema.

## 2027-01-01 (Formulários: público editável e janelas por grupo, P1 a P4)

- P1, público visível e editável: visão Público entre Perguntas e
  Respostas, com grupos, lista atual com origem e estado, adicionar,
  mover, retirar e readicionar pessoa e grupo depois de publicado,
  retirados recolhido com rastro e faltantes e progresso sem retirado
  e sem aguardando como faltante. Quem mexe é responsável ou
  forms.manage_all; criador com outro responsável e coeditor leem sem
  comandar o público e selo sozinho não mexe.
- P2, janelas por grupo: abertura e fechamento próprios dentro do
  prazo geral como teto, linha do tempo, estado por grupo, aviso na
  abertura, lembrete pelo fechamento da pessoa e cerca de tempo no
  servidor para ver, rascunhar, enviar, editar, imagem, progresso e
  vaga. Para responder, Precisa de você e busca global seguem a
  janela da pessoa; antes dela o formulário não aparece, salvo
  anúncio opcional só com título e data.
- P3, reorganização enxuta: cabeçalho com próximo marco e
  respondidos sobre liberados e total, Configurações em Resposta,
  Ritmo geral e Pessoas sem campo duplicado, Faltantes agrupado por
  grupo, conferência antes de adicionar ou mover e celular com
  marcos em lista, mantendo identidade e todas as funções.
- P4, complementos: prorrogar só quem falta, fechar ou reabrir um
  grupo agora, modelo guardando a divisão em dias relativos para
  repetir da data de início, anunciar antes opcional, aviso opcional
  ao retirar e leitura e cruzamento por grupo de acesso, com célula
  mínima de 5 na anônima. Retirar mantém resposta, marca e rascunho
  selado; readicionar restaura. Interseção de recortes e entrada
  automática ficam fora.
- Migration 0094 aditiva e idempotente, pendente de Marcelo rodar
  depois da 0093 e antes do deploy do código que depende dela.

## 2027-01-01 (CalangoGPT e CAD: três erros dos prints)

- Saudação sem pedido não vira panorama: um "Oi" caía no fallback
  da especialidade, rodava as ferramentas do panorama e respondia
  com contagem de membros e citações do diretório. Conversa social
  sem anexo agora recebe resposta curta sem ferramenta, sem leitura
  de registro, sem memória, sem busca semântica ou externa e sem
  citação, no provedor, no local do servidor, no local do cliente e
  no lançador. Pedido junto com a saudação segue o caminho normal.
- Peças do CAD: a contagem da cena vivia só na tela e o assistente
  lia apenas as peças associadas a registros, respondendo zero
  como se fosse o total do modelo. Migration 0093 grava no
  registro peças na cena, nomeadas, genéricas e sem nome, caixa
  envolvente e quando contou, ao abrir a prévia com
  engineering.manage e no envio otimizado. A ferramenta responde o
  total da cena primeiro, separado das associadas; modelo ainda
  não contado declara a falta, nunca zero. Trava de contagem
  negativa no banco, aditiva e idempotente.
- Comprimento do CAD formatado: o cartão mostrava a coordenada crua
  do arquivo com quinze casas quando a unidade era desconhecida.
  Agora sai como toda cota, com até três casas e vírgula decimal,
  e a unidade desconhecida segue declarada sem fingir medida.

## 2027-01-01 (CalangoGPT: forma e fluidez, V1 a V4)

- V1, resposta curta e direta: regra de forma no prompt de sistema
  ao lado das regras de segurança, sem tocar nelas. Brevidade padrão
  e detalhe sob pedido, navegação em duas a quatro linhas, dado com
  número e recorte, falta em uma frase e nome de bloco, ferramenta e
  tabela fora do texto. Teto de saída proporcional ao tipo da
  pergunta (navegação 384, dado 640, geral e anexo 1024 tokens),
  aplicado ao provedor principal e aos fallbacks antes da reserva de
  orçamento; análise pedida usa o teto configurado inteiro.
- V2, leitura fluida: texto da resposta em 15 e 16px com respiro,
  título discreto em caixa normal sem fonte display, cartão de dados
  em faixa integrada só com item acionável ou número pedido diferente
  de zero (zero some da faixa e cartão só de zeros não aparece),
  citação em chip pequeno, origem discreta com provedor e modelo
  visíveis e áreas consultadas em detalhes recolhido com nome da
  área, mascote só na primeira resposta e na espera e resposta longa
  recolhida com Mostrar tudo. A prévia de escrita segue o único
  cartão destacado do centro.
- V3, fluidez: espera nomeada por etapa a partir das ferramentas já
  escolhidas, sem nome interno, cursor de escrita no streaming,
  rolagem que acompanha só perto do fim, chips de continuação do
  contexto e do cargo, no máximo três e nunca após prévia ou recusa,
  rodapé do campo enxuto com pesquisa externa só quando disponível,
  regenerar e exportar no menu de mais, destino fora do rodapé e
  sombra suave do campo ao rolar. Enter, Shift mais Enter e Parar
  como antes, movimento reduzido respeitado.
- V4, acabamento: conversa ativa com faixa amarela fina na lateral,
  Recentes sem título quando é o único grupo, busca só com ícone até
  focar e acessível por teclado e leitor de tela, abertura com
  sugestões agrupadas em Navegar, Conferir e Pedir, tema claro
  conferido nas cores novas e celular com chips roláveis, cartão sem
  estourar a largura e campo acima da navegação inferior sem cobrir
  a última resposta.
- Sem migration. Permissão no máximo a de quem pergunta, dado
  sensível e NAAB fora, escrita só com prévia exata, confirmação,
  idempotência e auditoria, modo honesto e launcher e URLs como
  antes. Suíte nova test:cali-visual travando V1 a V4, registrada na
  CI. Aguardando o "Sobe o código" de Marcelo, sem push nem deploy.

## 2027-01-01 (Formulários: imagem e público com vários recortes)

- Imagem anexada a pergunta, seção e texto de apoio e bloco de
  imagem solto entre perguntas, com legenda opcional e texto
  alternativo. JPG, PNG ou WebP de até 10 MB, otimizada no
  navegador mantendo proporção e transparência, em bucket privado
  com leitura só de quem já lê o formulário ou o modelo que mostra
  a imagem, de quem enviou e do banco de perguntas do escopo.
  Envio só de quem cria ou de coeditor convidado, no próprio
  prefixo; selo sozinho não envia nem lê. Trocar a imagem de
  pergunta já respondida versiona a pergunta, como trocar o texto.
- Público com vários recortes do mesmo tipo em união, como Líder e
  Gerente juntos, valendo para subsistema, núcleo, temporada de
  ingresso e competição, na abertura, no agendamento, ao adicionar
  público e ao repetir do modelo. Pessoa contada uma vez, lista
  nominal congelada e cerca pessoa a pessoa como antes, sem
  mudança de RPC.
- Migration 0092 aditiva e idempotente, pendente de Marcelo rodar
  depois da 0091 e antes do deploy.

## 2026-12-31 (Formulários, onda M3: resposta virando ação)

- Aba Virar ação nas respostas, sempre proposta editável
  confirmada por quem comanda o formulário, nunca automática, com
  permissão do módulo destino conferida no servidor.
- Disponibilidade com mapa de calor e recorte por subsistema
  virando evento no calendário no horário escolhido, convidando
  quem marcou aquele horário. Tamanhos com contagem, quantidade
  editável e quem falta virando lista de compra em rascunho em
  Compras, para revisão antes de virar pedido. Ponto mais fraco
  do feedback virando tarefa proposta com título editável,
  responsável e prazo.
- Presença com vaga alimentando o evento do calendário direto
  das vagas, confirmados e espera na mesma lista, sem segunda
  lista nem segundo evento. Comparar edições do mesmo modelo com
  média, distribuição, variação e amostra declaradas.
- Pesquisa anônima só gera ação agregada com 5 respostas ou mais,
  sem convite nominal nem nome de quem falta. Migration 0090
  aditiva e idempotente, pendente de Marcelo rodar depois da 0089
  e antes do deploy. Onda M5 não entrou.

## 2026-12-31 (Formulários, onda M4: ler com profundidade)

- Leitura profunda nas respostas: cruzamento por subsistema
  principal, núcleo de Gestão, cargo e temporada de ingresso, com
  recorte congelado no envio. Na anônima, só recorte com célula
  mínima de 5 respostas é detalhado, agregado no servidor e sem
  vínculo com a pessoa; recorte abaixo do mínimo fica omitido e
  declarado, e a leitura fica registrada sem conteúdo.
- Evolução dos envios por dia e funil por seção com quantos
  abriram, onde pararam e quantos enviaram, só em contagem, a
  partir de evento mínimo sem conteúdo registrado na abertura e
  na primeira resposta em cada seção, sem expor resposta de quem
  não enviou.
- Tabela com busca, filtro por resposta e ordenação, exportação
  registrada do recorte ou do todo declarado, com recorte anônimo
  abaixo de 5 linhas recusado. Relatório imprimível do resumo no
  padrão da casa, sem nome nem texto bruto individual, e palavra
  frequente do texto livre declarada como contagem.
- Permissões, anônima sem vínculo, conta oculta fora do público e
  selo sem leitura como antes, CalangoGPT fora. Migration 0089
  aditiva e idempotente, pendente de Marcelo rodar depois da 0088
  e antes do deploy. Ondas M3 e M5 não entraram.

## 2026-12-31 (Formulários, onda M2: caminho, vaga e ritmo)

- Lógica condicional em escolha única e lista: ao fim da seção, a
  resposta leva a uma seção à frente, pula a próxima seção ou
  encerra. Pergunta fora do caminho não aparece nem exige resposta,
  e o servidor recusa resposta nela.
- Vaga por opção em escolha única e caixas, com limite, contagem ao
  vivo sem nome, lista de espera em ordem de chegada e promoção
  declarada com aviso interno quando alguém desiste ou edita para
  fora. A trava da linha do formulário serializa a corrida pela
  última vaga. Vaga em pesquisa anônima é recusada no servidor,
  porque a promoção ligaria a resposta à pessoa.
- Abertura agendada com público definido, abrindo sozinha na
  varredura com aviso interno, e lembrete programado 3 e 1 dia
  antes do prazo respeitando o teto de um por dia somado ao manual.
- Repetir a partir do modelo ativo com título e datas novos em um
  ato, mantendo o vínculo com o modelo, agendando ou abrindo no
  mesmo ato. Mensagem de confirmação própria e cópia da própria
  resposta na tela de confirmação, com a situação da vaga.
- Permissões, anônima sem vínculo, conta oculta fora do público e
  selo sem leitura como antes, CalangoGPT fora. Migration 0088
  aditiva e idempotente, pendente de Marcelo rodar depois da 0087 e
  antes do deploy. Ondas M3 a M5 não entraram.

## 2026-12-31 (Formulários, onda M1: perguntar melhor)

- Outro com texto livre em escolha única e caixas, agrupado no
  resumo; validação simples de mínimo e máximo de seleções, limite
  de caracteres e número inteiro ou decimal; hora e data com hora;
  grade genérica de dias por turnos configurável com mapa de calor;
  matriz de escala com média por item; ordenação de prioridades com
  posição média. No celular, a grade vira lista por linha.
- Opções dinâmicas de subsistema, núcleo, protótipo e pessoa do
  cadastro vivo, congeladas no texto ao responder; conta oculta fora
  da opção pessoa. Editor importa pergunta de modelo ou formulário
  meu e cola opções uma por linha. Modelos de partida atualizados em
  rascunho: disponibilidade em grade e prioridade do semestre novo.
- Servidor recusa resposta inválida de cada tipo novo; anônima,
  permissões e selo sem leitura como antes, CalangoGPT fora.
  Migration 0087 aditiva e idempotente, pendente de Marcelo rodar
  depois da 0086 e antes do deploy. Ondas M2 a M5 não entraram.

## 2026-12-31 (Ingresso ajustável na própria ficha)

- Defeito relatado por Marcelo: dado da ficha que a Capitania
  modifica e o dono não conseguia ajustar. Na etapa Equipe, data de
  ingresso vinha travada para o dono e ano de ingresso aparecia
  editável, mas o servidor recusava. Ingresso é fato da história da
  pessoa: o dono agora ajusta data e ano do próprio ingresso, na
  tela e no servidor, sem a situação viajar junto.
- Regra mantida: cargo e subsistema mudam por solicitação com
  justificativa, núcleo e função Piloto e selo têm caminho próprio,
  situação é do comando ou do selo, e ingresso de terceiro continua
  só com comando, selo ou Recursos Humanos em ficha alheia.
  Migration 0086 aditiva, pendente de Marcelo rodar antes do deploy.

## 2026-12-31 (Formulários carrega sem erro de coluna)

- Defeito ao vivo relatado por Marcelo: a tela de Formulários e
  pesquisas mostrava erro de coluna inexistente e lista vazia, mesmo
  com rascunho criado. Causa: a carga ordenava as respostas por
  `created_at`, coluna que a migration 0085 não criou em
  `form_responses`; a coluna de envio é `submitted_at`. Um erro na
  carga derrubava a lista inteira.
- Correção na raiz: ordenar por `submitted_at`. Auditoria das
  consultas irmãs em Formulários, Início e busca global: as demais
  colunas pedidas existem na 0085. Trava nova na suíte de
  formulários cruza toda coluna pedida pelo cliente com as colunas
  da migration. Sem migration nova.

## 2026-12-31 (Formulários e pesquisas, ondas 1 a 3)

- Hub novo no Dia a dia, depois de Documentos e assinaturas: Para
  responder, Meus formulários e Modelos (17 hubs, 42 abas). Editor em
  cartões com seções, pré-visualização, público nominal congelado na
  abertura com a cerca de escopo, prazo com fechamento automático e
  rascunho privado salvo sozinho.
- Resposta identificada ou anônima: a anônima grava sem vínculo com a
  pessoa no banco, marca de já respondeu separada e resumo só a partir
  de 5 respostas. Resumo com barras, escala, número e texto, respostas
  individuais, tabela com exportação registrada, faltantes com
  lembrete uma vez por dia e quatro modelos de partida em rascunho.
- Permissões próprias `forms.create`, `forms.manage_all` e
  `forms.export` (69 no total); selo técnico não lê resposta.
  CalangoGPT fora por desenho, busca global só pelo título de
  formulário aberto para a pessoa e formulário vencendo na faixa
  Precisa de você. Migration 0085 aditiva, pendente de Marcelo rodar
  antes do deploy.

## 2026-12-31 (Ficha de quem nasceu sem dados pessoais salva)
- Defeito relatado por Marcelo: usuário que entrou com a senha padrão preencheu os dados faltantes da ficha e recebeu erro de campo em formato inválido. Causa: sem linha em member_personal_data, a RPC de leitura sensível devolve só member_id e login_email, sem id, e o cliente tratava esse objeto como registro existente, tentando update com id undefined, que o banco recusava. Quem nasceu sem dados pessoais, como conta criada por administrador, nunca conseguia completar a ficha.
- Correção na raiz: splitLoginEmail, agora em lib/members-governanca.ts e reexportado pela carga, só devolve linha quando há id; sem id é ausência de registro e a ficha grava insert. Defesa no formulário: findCategoryRecord só conta linha com id como existente, nas três categorias. Carga inicial, recarga preguiçosa, leitura por alvo e exportação passam pela mesma função. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-31 (Conta oculta das listas da equipe)
- Pedido de Marcelo: na aba de Administração, poder deixar uma conta como oculta, de forma que ela continue acessando normalmente o sistema, mas nenhum usuário consiga visualizar ela no hall da equipe. Bloco Contas ocultas na Administração, depois de Acessos da equipe, com busca por nome, contagem, confirmação ao ocultar e Mostrar de novo. É onde a Administração continua vendo a conta oculta, para desocultar. Acessos da equipe marca a conta oculta e a ficha dela ganha selo para a própria pessoa e para quem abre a Administração.
- A conta oculta some de Equipe, cards, tabela, organograma, busca global, apresentação do subsistema, cards de subsistema, aniversários, mapa, mascote, CalangoGPT, seletores de responsável, público de coleta de assinaturas, participantes de competição, pilotos, liderança do NAAB, exportação e emergência para os outros, inclusive comando e selo nas listas gerais. A própria pessoa continua vendo a si mesma e acessando normalmente, com cargo e dados intactos. Registros já ligados a ela, como tarefas, participações e histórico, continuam existindo.
- Migration 0084 aditiva e idempotente, para Marcelo rodar antes do deploy: profiles.is_hidden com hidden_at e hidden_by, RPC set_member_hidden só para Capitania, Vice-capitania ou selo técnico, com histórico e cerca de update direto. No servidor, diretório, completude, aniversários, vínculos de cargo, subsistema, núcleo e selo e histórico institucional só entregam a conta oculta para a própria pessoa e para quem abre a Administração. Só conta ativa pode ficar oculta. Marcelo precisa colar o ci.yml novo pelo GitHub web no push, pelos passos test:conta-oculta e test:pg-conta-oculta. Sem push nem deploy nesta entrega.

## 2026-12-31 (Acessos da equipe na Administração)
- Pedido de Marcelo ao enviar o link para a equipe: bloco Acessos da equipe na aba Administração, logo depois de Cadastros pendentes, com quem já fez login, quem entrou mas falta trocar a senha inicial e quem nunca entrou, último acesso de cada um, busca por nome, filtro por grupo e botão Atualizar. Quem já entrou recolhe por padrão, com a contagem no título e no resumo do bloco. Cadastro aguardando aprovação entra marcado; conta arquivada fica fora.
- O banco já sabia: o último login mora no provedor de autenticação. Migration 0083 aditiva e idempotente, para Marcelo rodar antes do deploy: RPC `admin_member_logins` lê `auth.users.last_sign_in_at` só para Capitania, Vice-capitania ou selo técnico e devolve nome, situação da conta, último login e troca pendente, sem e-mail nem dado sensível. Sem tabela nova e sem registro de acesso criado. No demo o bloco declara que não há login real. Marcelo precisa colar o ci.yml novo pelo GitHub web no push, pelos passos test:acessos-equipe e test:pg-acessos-equipe. Sem push nem deploy nesta entrega.

## 2026-12-31 (CalangoGPT no padrão das outras IA, L1 a L3)
- Pedido de Marcelo com o print do ChatGPT como referência: organização visual semelhante a outras IA, mantendo a identidade visual. L1, coluna lateral de conversas encostada na borda da área do hub, Nova conversa em amarelo, busca discreta, grupos Fixadas, Recentes e Arquivadas recolhida com contagem, ações no menu de três pontos, confirmações aguardando fechamento em aviso curto acima do rodapé e Memória, Rascunhos, Base indexada e Control Center no rodapé da coluna, cada área só para quem tem a permissão, no lugar da barra de abas só neste hub, com URLs ?aba= mantidas e gaveta no celular.
- L2, centro em coluna de leitura sem cartão de cabeçalho: abertura com mascote em anel amarelo, saudação curta sem nome, a regra em uma linha, campo logo abaixo e sugestões em linhas de texto; pergunta em bolha, resposta em texto corrido com mascote pequeno, origem e ferramentas em linha discreta e copiar e avaliação discretos. L3, campo em pílula com menu de mais para anexo, contexto, pedir ação e sugerir memória, especialidade dentro do campo como seletor de modelo com descrição, fontes e a frase de que não amplia acesso no painel, contexto em pílulas removíveis acima do texto, enviar redondo amarelo virando Parar e selo de modo discreto no topo com aviso, limites, movimento reduzido e usar provedor recolhidos atrás dele. Permissão, limite de acesso, escrita com prévia e modo honesto intactos; PERMISSOES.md regenerado só na contagem de uso de ai.execute_actions, matriz 66 por 7 intacta. Sem migration, sem push nem deploy nesta entrega. Marcelo precisa colar o ci.yml novo pelo GitHub web no push, pelo passo test:cali-layout.

## 2026-12-31 (Janela de assinar direta, J1 a J3)
- Pedido de Marcelo sobre os prints da janela de assinar: enxugar sem retirar função nem o link de redirecionamento para o Gov. J1, repetição fora: a instrução baixar, Gov, subir aparece uma vez só nos três passos; PDF externo vira uma linha com Abrir PDF anexado ao lado; prazo só no topo e documento só no título; frase de rascunho só quando há campo e depois de salvar ou falhar.
- J2, passos em linha: número em círculo, título curto e ação ao lado na mesma linha, Baixar a cópia com marca de feito e Baixada em depois do download e aviso de campo mudado só com campo e cópia baixada, Assinar no Gov com Conta prata ou ouro e o mesmo botão Abrir o assinador do Gov, Subir o PDF assinado com Escolher arquivo no padrão da casa e nome do arquivo no apoio. No celular cada passo empilha título e botão em largura total.
- J3, rodapé e detalhes: Detalhes da versão recolhidos com quem assina, versão, resumo e a declaração curta; signatários do coletivo recolhidos com contagem; rodapé em uma faixa com Subir versão assinada, Fechar e Não vou assinar discreto à direita, recusa expandindo o motivo no mesmo lugar. Aceite por extenso, permissão, trilha e link do Gov intactos. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-31 (Abas dentro da janela de subsistema, S1 a S3)
- Pedido de Marcelo com o print das abas do Início como referência: a página longa de cada subsistema virou abas no mesmo padrão. Visão geral abre de cara com Apresentação, núcleos de Gestão dentro dela, Travando e travado por só quando tem item e a linha de trabalho com link. Dimensionamento é aba própria só em Freios, logo depois da Visão geral. Trabalho guarda projetos, tarefas e importação guiada de cronograma. Conhecimento guarda ficha técnica, documentos e manuais e biblioteca. Oficina guarda estoque, fornecedores recomendados e plano de testes. Indicadores seguem acima da barra, em todas as abas.
- Aba ativa em ?secao=, sem colidir com o ?aba= do hub: recarregar e compartilhar abrem na mesma aba, valor inválido cai em Visão geral e trocar de aba não perde o digitado na calculadora nem na busca da biblioteca. Selo só na exceção: tarefas em atraso em Trabalho e itens no mínimo ou abaixo em Oficina. Busca global, Radar, mascote e CalangoGPT apontam para a aba dona do bloco. Sem migration, sem mudar permissão e sem bloco com segunda cópia. Marcelo precisa colar o ci.yml novo pelo GitHub web no push, pelo passo test:abas-subsistema.

## 2026-12-31 (Quem mandou a coleta baixa os assinados de todos)
- Pergunta de Marcelo: quem manda um documento para assinatura consegue ver e baixar as versões assinadas de todos. Para responsável, substituto e manage_all já funcionava, com botão por pessoa em Coletas. A lacuna era quem cria a coleta e indica outro responsável: a tela listava pelo criador, mas o servidor não deixava ler coleta, participantes nem arquivos.
- Migration 0082 aditiva e idempotente, para Marcelo rodar antes do deploy: criador lê coleta, participantes, assinaturas, arquivos e eventos e baixa o assinado de cada pessoa no bucket privado, sem comandar a coleta e sem ler resposta de campo. Baixar a versão assinada registra evento assinado_baixado com quem baixou, sem conteúdo, e a tela só gera a URL depois do registro. Lista de pessoas abre em Todos, faltantes primeiro, para o assinado aparecer com o botão de baixar. Sem push nem deploy nesta entrega.

## 2026-12-31 (Liderança só no subsistema principal)
- Correção de Marcelo sobre o print da Apresentação: quem é Líder em um subsistema é líder apenas nesse subsistema e não aparece como líder em subsistema secundário. Apresentação, organograma, card, ficha, busca, gráfico, mascote e CalangoGPT derivam liderança do subsistema principal; secundário é participação sem liderança e nomeação antiga fora da regra fica ignorada na leitura, com a vaga a definir.
- Declarado: Gerente segue a mesma regra e comanda só o principal. Liderança de núcleo só vale com Gestão como principal; quem lidera subsistema técnico e participa de núcleo continua participando, sem segunda liderança. Financeiro completo e NAAB seguem a liderança válida do núcleo.
- Escopo: no secundário o trabalho comum continua, aprovar e excluir como Gerente ou Líder ficam fora; ficha de terceiro só no mesmo principal; assinaturas sem vínculo secundário comum ampliando coleta. Migration 0081 aditiva e idempotente, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-31 (Cards de membros apertados, ficha completa sem aviso)
- Pedido de Marcelo sobre o print dos cards novos: muito espaço vazio e ficha completa não precisa avisar. Sai a faixa de completude do rodapé com barra e texto Ficha completa; só a ficha incompleta mostra barra curta e Ficha em percentual, na linha dos rótulos Ingresso e Curso, sem reservar altura e sem mudar quem pode ver completude.
- Zonas reservadas apertadas mantendo o alinhamento entre vizinhos: avatar de 56 para 48, nome em duas linhas mais baixo, linha de nome completo mais fina, cargo em uma linha de 20px, identidade de 52 para 40px, rodapé com coluna de ingresso fixa e curso em duas linhas mais baixas, respiros menores entre blocos. Grade com linhas de altura igual continua. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-31 (Cards de membros no desenho dos subsistemas, M1 a M3)
- M1, identidade: faixa superior de 4px, anel do avatar e iniciais tingidos na cor do subsistema principal, subsistema com ícone de 20px e nome na cor sem pílula, demais subsistemas em texto de apoio e menu sem moldura. Sem subsistema, faixa e iniciais neutras e texto Sem subsistema. No tema claro a cor do texto escurece para continuar legível, caso da Gestão amarela.
- M2, alinhamento: nome em duas linhas reservadas, identidade em duas linhas com núcleo em linha de apoio ou pendência na mesma linha, rodapé em colunas Ingresso e Curso com curso em até duas linhas e grade com linhas de altura igual. Acaba o vão no meio de quem tem menos informação.
- M3, repetição fora: Ativo sai do card e situação só aparece na exceção, nome completo só quando o nome de exibição é apelido e completude vira barra fina com Ficha completa ou Ficha em percentual, em zona reservada mesmo sem permissão de leitura. Permissão de completude e emergência não mudam; tabela e organograma fora do escopo. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-30 (Assinatura só pelo Gov: baixar, assinar fora e subir)
- Regra nova de Marcelo: não há assinatura direto no site. A pessoa preenche os campos, baixa uma cópia em PDF, assina na Assinatura Eletrônica gov.br com conta prata ou ouro e sobe a versão assinada. O sistema guarda cópia, arquivo final, resumo SHA-256, estado e trilha; responsável acompanha quem baixou, quem subiu e quem falta. Saem da tela o desenho, a digitada e a confirmação de senha ao assinar.
- Assinatura interna desenhada ou digitada já feita continua como registro histórico, com PDF de conferência e verificação intactos, sem apagar nem converter. Participação pendente segue o fluxo novo sem perder rascunho; editar campo depois de baixar invalida a cópia e pede baixar de novo; lista coletiva vira cópia comum com subida individual e PDF de conferência.
- Migration 0080 aditiva e idempotente, rodada por Marcelo em 2026-12-30 antes do deploy: downloaded_at, uploaded_at, download_hash, método gov_br, arquivos copia_para_assinar e assinado_gov, RPCs de baixar e subir e recusa de assinatura interna nova no servidor. Sem push nem deploy nesta entrega.

## 2026-12-30 (PERMISSOES.md regenerado, CI verde de novo)
- O CI do push do Início (78bba08) falhou em audit:permissions: o PERMISSOES.md estava divergente da matriz atual depois das ondas I1 a I4. Regenerado com o próprio script da auditoria; só contagens de uso mudaram (calendar.view, prototypes.view, subsystems.view, projects.view, members.approve, members.view_directory, competitions.view), matriz 66 por 7 intacta, nenhuma permissão ou cargo alterado. Audit verde localmente; aguardando aprovação para subir.

## 2026-12-30 (Dimensionamento de freios enxuto, F1 a F4)
- F1, entradas diretas: as medições que decidem o veredito ficam em tabela compacta com valor largo e unidade no campo, status como selo clicável só em Conferir ou Medir, referência só fora da faixa com casas por grandeza, explicação atrás do ponto de interrogação e o alerta do Xcg visível enquanto ele estiver a conferir. Critérios, contagens de arquitetura e velocidade máxima recolhem em Critérios e arquitetura com os padrões da planilha. Gravidade sai da tela como constante de 9,81 e continua nos dados e no cenário salvo.
- F2, veredito único: tabela final projeto contra pista com margem, pedal, pressão necessária por eixo e distância de parada, mais pressão gerada e relação de pressões. Cinco vereditos em linha: trava no projeto, trava na pista, eixo que trava primeiro, força no pedal e margem de segurança, com ação só quando não passa e detalhe recolhido. Pressão no sistema, centro de gravidade e confiabilidade dos dados recolhem em Outras verificações. Diagnóstico, Verificação e Comparativo deixam de ser três seções repetidas na tela.
- F3, prova recolhida: Como calculou guarda os 61 passos e o comparativo com referências, hipóteses viram uma linha e a exportação mantém o resumo completo. Nenhuma fórmula, critério ou status do módulo puro foi tocado: a prova numérica contra a planilha continua a mesma.
- F4, cenários discretos: barra fina com seletor de cenário salvo, abrir, comparar, excluir, nome, salvar e exportar. Observações e comparação recolhem. Permissão e formato salvo não mudam. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-30 (Início em três faixas, I1 a I4)
- Revisão do Início aprovada por Marcelo nas cinco decisões recomendadas. I1, sem segunda cópia: notificações, atrasadas e bloqueadas com uma contagem por destino, Membros ativos fora dos indicadores, seção vazia do Radar some, comunicado fora da Agenda, densidade fora do painel Personalizar (fica só em Configurações) e cadastro aguardando aprovação só na faixa de quem aprova.
- I2, faixa Precisa de você no topo, ordenada por urgência (atrasado e vencido, bloqueado e aguardando decisão, prazo de sete dias, ficha incompleta, notificações), com assinaturas vencendo dentro dela, estado calmo declarado "Nada pendente para você agora", Minhas atividades abertas como contexto no fim da faixa e números da equipe como linha de apoio do Radar. Atalhos duplicados da saudação saem; compra aprovada aguardando compra vira item da faixa.
- I3, Marco e O carro num cartão só, personalizável como os demais blocos: dias em destaque, progresso, folga, frentes atrasadas, dias para a data alvo e marcos seguintes dentro dele (no máximo dois), fora do Radar e da Agenda. O bloco fixo BlocoCarro é aposentado.
- I4, Radar compacto sem número de membros, seções só com item e até três itens com restante ligando para a aba dona, próprio subsistema primeiro para Líder e Membro com os demais recolhidos (Gerência vê o próprio primeiro com os demais à vista, Capitania e Vice veem completo). Agenda só de hoje e sete dias, agrupada em Hoje e Esta semana, sem comunicado na lista e com fixado novo de até 14 dias como linha única. Aniversários em faixa fina com hoje e sete dias nomeados e resto do mês como contagem para o Calendário filtrado por tipo. Financeiro em linha de saldo e próxima despesa, oculto por padrão. Visões nomeadas aposentadas com migração da preferência antiga: ordem e ocultos migram com os ids novos e a visão padrão vira a configuração atual. Presets por cargo definem a faixa da equipe e o Orientador abre com carro e agenda, sem faixa pessoal de tarefa.
- Permissão continua decidindo o que existe, nenhum número inventado, lembrete só do dono, aniversário só dia e mês, financeiro só com permissão pelo mesmo agregado. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-30 (Atividade recente em Administração)
- O bloco Atividade recente sai do Dashboard do Início e passa a morar na aba Administração, sem duplicar: mesmo conteúdo, mesma derivação por permissão de quem abre e sem dado sensível, com o mesmo estado vazio. O widget some da personalização do dashboard e preferência salva com ele é descartada na leitura, sem quebrar a visão da pessoa. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-30 (Rótulo principal fora do núcleo)
- Como cada pessoa fica em apenas um núcleo, a palavra principal sai do núcleo em toda a casa: ficha, card, tabela, organograma, painel de núcleos, pendências, aprovação, importação e CalangoGPT mostram só o nome do núcleo ou Núcleo de Gestão. Subsistema principal e contato principal continuam, porque ali há mais de um.
- A coluna da planilha de importação vira nucleo_gestao, com a coluna antiga nucleo_principal ainda aceita na leitura. Sem migration, sem push nem deploy nesta entrega.

## 2026-12-30 (Um núcleo por pessoa)
- Causa do resíduo: a ficha ainda mostrava Planejamento Estratégico e Gestão de Projetos como principal e Recursos Humanos ao lado porque a 0077 só corrigia a troca futura, preservando vínculo secundário e liderança nomeada de outro núcleo, sem limpar quem já tinha dois vínculos.
- Regra de Marcelo aplicada em toda a casa: uma pessoa fica em apenas um núcleo por vez. Ficha, card, organograma, NAAB, cerca de escopo, Financeiro, solicitação aprovada e painel de núcleos resolvem um vínculo só, mantendo o principal quando há resíduo. Vincular a outro núcleo ou nomear liderança move a pessoa, com recusa quando a troca deixaria o núcleo atual sem liderança. Cargo e subsistema não mudam.
- Migration 0079 aditiva e idempotente, para Marcelo rodar antes do deploy: limpa o resíduo mantendo o principal, cria índice único por pessoa em nucleo_members e troca o vínculo inteiro nas RPCs. Sem push nem deploy nesta entrega.

## 2026-12-30 (Dimensionamento de freios no espaço de Freios)
- A planilha Dimensionamento_Freio_Baja.xlsx vira calculadora dentro da página do subsistema Freios: 22 entradas agrupadas com unidade, referência, avaliação e status conferir ou medir, resultado imediato, diagnóstico em 10 perguntas, verificação em 6 critérios, comparativo em 11 indicadores e os 61 passos de cálculo das partes A a D, com as fórmulas e hipóteses da planilha declaradas.
- Cenário nomeado salvo no banco com entradas e status de cada dado, para reabrir, comparar contra o atual e exportar o resumo completo. Leitura com engineering.view e escrita com engineering.manage, sem permissão nova. No demo, cenário fica no navegador e identificado.
- Migration 0078 aditiva e idempotente, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-30 (Troca de núcleo principal e organograma de Gestão)
- Causas: trocar o núcleo principal só desmarcava o anterior, que ficava como vínculo secundário no perfil e no card; e o organograma excluía Líder de Gestão dos blocos de núcleo quando não havia liderança nomeada separada, deixando Gestão com pessoas no cartão e todos os núcleos com zero pessoas e vaga aberta.
- Correção: trocar o principal substitui o vínculo principal anterior sem liderança nomeada, preserva secundários legítimos e mantém liderança nomeada do anterior como secundária, no banco e no espelho local da ficha, da solicitação aprovada e do vínculo explícito. Cargo não muda.
- Organograma: Líder de Gestão conta no núcleo principal e é reconhecido como líder dele, a mesma definição do NAAB, sem duplicar a pessoa na linha do cartão.
- Migration 0077 aditiva e idempotente, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-30 (NAAB: liderança de RH reconhecida)
- Causa: ajustar o perfil para Líder de Recursos Humanos gravava cargo Líder com o núcleo como principal, mas o NAAB só reconhecia a nomeação separada de liderança do núcleo. A ficha dizia uma coisa e a aba outra, então publicar horário, Caixa do RH e resposta não apareciam.
- Correção numa definição só, tela e servidor: liderança atual de RH é pessoa ativa e não trainee com liderança nomeada no núcleo ou cargo Líder com esse núcleo como principal. Vínculo secundário não basta. Na tela do NAAB, quem decide é a resposta de naab_status, a mesma função que libera leitura, resposta, publicação e reserva no servidor.
- Privacidade intacta: registro continua visível só para quem enviou e para a liderança atual de RH. Capitania, Vice, Gerente, Orientador e selo de administrador não leem sem essa liderança.
- Migration 0076 aditiva e idempotente, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-30 (Assinaturas: aviso de migration corrigido)
- Para assinar ordenava as versões do modelo por version_number, nome interno da tela, mas a coluna da 0073 se chama version. A consulta falhava e a tela concluía que as migrations 0073 e 0074 faltavam, mesmo aplicadas. Ordenação corrigida para a coluna real.
- O aviso de migration faltando ficou estreito: só tabela, função ou coluna nova da 0074 que não existe prova ausência. Permissão negada, erro de regra e coluna antiga com nome errado mostram o erro real, sem culpar migration aplicada. Sem migration nova.

## 2026-12-30 (Organograma em faixas O1 a O3)
- Organograma deixa de ser árvore de vínculos: faixa de comando no topo com Capitania, Vice-capitania e Orientador discreto, um cartão por subsistema com ícone, contagem de pessoas do subsistema principal, linha de liderança com Gerente e Líder e lista de Membros e Trainees nesta ordem. Cada pessoa ativa aparece uma vez e a soma dos cartões, do comando e de quem está sem subsistema fecha com o total de pessoas ativas.
- Gestão é cartão como os outros, com os núcleos dentro, líder na primeira linha de cada núcleo, vaga declarada e bloco Sem núcleo com a pendência. Vínculo secundário vira texto curto também em na linha da pessoa, com interruptor Mostrar vínculos secundários desligado por padrão listando em cinza quem participa sem ser principal.
- Rótulos repetidos saem: cargo não se repete onde o título já diz, principal e liderança do subsistema somem do texto e o selo de administrador é só o distintivo de verificação. Foto pequena em cada pessoa, Piloto como selo e nome sempre ao lado do ícone do subsistema.
- Busca e filtros passam a agir no organograma: pessoa encontrada fica destacada, filtro de subsistema mostra só aquele cartão e o resumo no topo traz pessoas ativas, subsistemas, núcleos sem líder e pessoas sem subsistema. Sem migration.

## 2026-12-29 (Ficha alheia parcial por administrador)
- Administrador preenche a ficha de outra pessoa com os dados que já possui e salva como estiver, sem travar nos obrigatórios: curso, documentos, saúde e emergência parciais gravam campo a campo e a pessoa completa depois o que faltar, com a pendência continuando visível para ela.
- Regra anterior que muda, declarada: documento, saúde e emergência só a própria pessoa preenchia, com terceiro apenas por permissão da categoria cobrando todos os obrigatórios. Agora o selo grava parcial pela RPC admin_save_member_record_partial, só escrita e só campo editado: campo não enviado não é tocado, mesmo sem a tela ter mostrado o valor.
- Leitura sensível não muda: continua restrita a Capitania, Vice e Orientador pelas permissões da categoria e o selo sozinho não ganha leitura nova. Toda escrita em ficha alheia fica auditada com autor e nomes dos campos alterados, nunca com valor sensível no log. Formato errado continua recusado.
- Migration 0075 aditiva e idempotente, provada em Postgres descartável aplicada duas vezes, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-29 (Membros: fim do diretório enxuto)
- Saem do fim de Equipe, Membros os quadros Solicitações de dados da equipe, Auditoria de exportações e Privacidade e retenção.
- Proteção intacta: solicitação de correção ou exclusão, decisão registrada e política gravada continuam no perfil, em Configurações, com edição da política só pela Capitania. Log de exportação continua gravado no servidor, sem quadro de leitura geral. Sem migration.

## 2026-12-29 (Rolagem com mousepad)
- Causa do retorno em Projetos: sincronizar os filtros apagava ?aba=projetos da URL, a casca do hub recolocava a aba e os dois efeitos navegavam em laço, puxando a rolagem de volta. A query da aba agora preserva a aba e parâmetro alheio, com trava de teste de ponto fixo e auditoria das telas irmãs que escrevem a própria URL.
- Rolagem da página direta, sem suavização global somando atraso ao gesto contínuo do mousepad. Faixa horizontal, como kanban e cartões de projeto, rola só na horizontal e não prende mais o gesto de dois dedos nem vaza para a página no fim. Lista interna não arrasta a página ao chegar no fim.
- Cabeçalho fixo com fundo sólido, sem desfoque repintando a cada quadro da rolagem, e transições da casca limitadas a largura e respiro. Sem migration.

## 2026-12-29 (Importação cadastral em lote)
- Equipe, Membros ganha Lote cadastral só para o selo de administrador: lê XLSX ou CSV no navegador, envia ao servidor só dado institucional seguro e mostra prévia por pessoa antes de criar. Documento, saúde, emergência, nascimento e e-mail pessoal são ignorados e cada pessoa completa a própria ficha.
- Conta nasce Trainee aprovada com senha padrão e troca obrigatória, sem permissão até trocar. Cargo da planilha é só proposta. Gestão nasce sem núcleo, com pendência declarada para preencher manualmente depois. Duplicado é pulado sem redefinir senha nem cargo, falha é isolada por pessoa e rodar de novo é idempotente. Sem migration.

## 2026-12-29 (Documentos e assinaturas A1 a A4)
- Superfície enxuta: declaração de limite uma vez em Para assinar, curta no ato e completa no PDF; Para assinar sem indicadores e com um selo só quando atrasado, vence hoje ou em preenchimento; Meus documentos só com concluídos e recusas, busca sem acento e três recortes; Coletas com uma ação primária, resto no menu de três pontos, barra de progresso, busca e filtro de pessoas com faltantes primeiro e filtro de abertas e encerradas; Modelos com busca, filtro por estado, versão atual em uma linha, histórico recolhido e duplicar como rascunho.
- Criar sem fricção: seis modelos de partida em rascunho para revisar (ciência do Regulamento, oficina e EPI, presença, imagem, viagem e entrega de ferramenta), nova coleta em dois passos herdando do modelo com conferência nominal do público, novo modelo com prévia de quem assina, campos compactos reordenáveis e interruptores visíveis de mostrar signatários (desligado por padrão) e exigir motivo de recusa. Repetir coleta encerrada com público e prazo novos.
- Assinar com confiança: leitura cheia sem rolagem dupla, instrução do modelo no topo, resumo final antes do botão, nome pré-preenchido, desfazer último traço, rascunho automático declarado e recusa discreta com motivo conforme o modelo.
- Ciclo fechado: fechamento automático por prazo com trilha e assinatura tardia recusada no servidor, retenção padrão por categoria gravada no modelo e herdada pela coleta, verificação curta com código e caminho direto no PDF e botão em qualquer aba. E-mail de aviso segue só interno, com desenho pronto declarado. Documentação corrigida: 0073 aplicada.
- Migration 0074 aditiva e idempotente, provada em Postgres descartável aplicada duas vezes, para Marcelo rodar antes do deploy. Sem push nem deploy nesta entrega.

## 2026-12-29 (Competições: protótipo ao lado da etapa)
- Foto e nome do protótipo saem do cabeçalho do ano e ficam ao lado da competição em que ele participou, em tamanho consistente. Pendências do carro aparecem uma vez, na primeira etapa visível dele, e carro do ano sem competição ligada continua no fim do ano com ficha e menu.
- Ano discreto com contagem de etapas, linhas com respiro e realce ao passar o mouse, uma ação neutra por etapa. Sem migration nem perda de informação.

## 2026-12-29 (Documentos e assinaturas D1 a D5)
- Hub novo Documentos e assinaturas no Dia a dia, depois de Regulamento: Para assinar, Meus documentos, Coletas e Modelos. Navegação passa a 16 hubs e 39 abas. Modelo versionado, coleta com versão e público congelados, participação com respostas, rascunho privado, recusa e dispensa com motivo.
- Assinatura desenhada em canvas guardada como traços e vetorial no PDF, ou digitada em fonte itálica declarada, sempre com aceite explícito. Modelo de maior peso pode exigir senha conferida por reautenticação. Declaração de limite visível no hub, no ato e no PDF: assinatura eletrônica interna, sem certificado ICP-Brasil.
- Público por pessoas, subsistema, núcleo, cargo, temporada de ingresso, participantes de competição e equipe toda só do comando. Lembrete com trava de um por dia, prorrogação, anulação com nova participação, encerramento, cancelamento com motivo, CSV de estados com log, documento externo assinado e coleta a partir de PDF externo. Verificação por código e revisão de retenção registradas.
- PDF final gerado no servidor sem dependência nova, bucket privado assinaturas e download por URL assinada curta. Permissões novas signatures.create, signatures.manage_all e signatures.export, total de 66; selo técnico sem nenhuma. CalangoGPT e busca global fora do conteúdo. Indicador no Início só com contagem de pendências vencendo. E-mail de aviso fora até aprovação de remetente e custo.
- Migration 0073 rodada por Marcelo antes do deploy.

## 2026-12-29 (Administração: enxuta e reorganizada)
- Ordem por tarefa: decidir cadastros e solicitações no topo, selo e núcleos lado a lado, temporadas, cerca e matriz de cargos recolhida. Indicadores só do que pede ação.
- Porta duplicada cortada: Núcleos de Gestão só na Administração, fora de Equipe, Membros. Convidar membro e Ambiente, status e logs viraram linha de ligação. Aviso da hierarquia uma vez só.
- Decisões recentes de cargo, avisos antigos da cerca, fusão de temporada e funcionalidades por hub recolhidos com contagem. Sem migration nem perda de função ou permissão.

## 2026-12-29 (Competições: histórico enxuto)
- Histórico da equipe sem parede de chips amarelos: uma ação neutra por etapa, demais pendências no menu de três pontos e pendências do carro no menu do cabeçalho do ano.
- Ano em grade fixa, carros alinhados em colunas mesmo quando são vários, fonte curta como Fonte oficial uma vez por etapa e hierarquia neutra entre ano, carro e competição. Sem migration nem perda de porta ou informação.

## 2026-12-29 (Trajetória: marca ao lado do mês)
- Ícone do subsistema sai da linha do contexto e ocupa o lugar do traço ao lado do mês, na cor do subsistema. Gestão aparece antes do núcleo. Capitania usa o logotipo da equipe; Vice-capitania, Orientador e marco sem subsistema mantêm o traço de reserva.

## 2026-12-29 (Competições U1 a U3: bloco único)
- Histórico da equipe por ano, do mais recente ao mais antigo, substitui tabela de passadas, Completude do legado e Linha do tempo: carro do ano com foto uma vez no cabeçalho, título curto derivado com nome completo no detalhe, período, local, participação, geral, provas, número do carro, premiações e fonte na mesma linha.
- Pendência vira estado da linha: botão primário com a ação mais urgente e chips para o resto, chips Todas, Com pendência com contagem e Completas, recorte de pendência ordenado por prioridade com seletor de tipo. Título abre Participação e resultado; Detalhes, Editar etapa, mapa e Excluir no menu de três pontos. Próximas no topo do bloco e Sem ano definido no fim. Conquistas e Evolução continuam fora.
- Sem migration nem perda de informação ou ação.

## 2026-12-29 (RIC: benefício sem quebra)
- Benefício esperado em três colunas e duas linhas no modal largo, duas colunas no celular: nome inteiro sem partir no meio, visto no fluxo com vaga reservada sem cobrir a letra. Tipo do RIC e visões de Projetos quebram só entre palavras.

## 2026-12-29 (RIC: classificação completa)
- Migration 0072 preenche benefício esperado e subsistema das 53 ideias pela tabela aprovada, sem sobrescrever preenchimento humano e com evento no histórico. Tipo mantido.

## 2026-12-29 (Pacote 06: consolidação)
- Data inválida no formulário genérico declara erro em vez de gravar nulo silencioso; datas e horas civis impossíveis são recusadas sem mudar as válidas.
- Falha de transporte na paginação vira erro explícito, nunca lista parcial como completa nem falha como vazio.
- Tela de status declara a última migration versionada no código, sem prometer versão medida no banco.
- Instalação corrigida: banco vazio usa baseline ou migrations, nunca os dois; roteiro antigo de dois cargos do primeiro administrador removido, com cargo único e selo separados.
- Sem migration nova, função nova ou alteração de dados.

## 2026-12-29 (Pacote 05: manutenção)
- Formulário genérico centraliza inicialização e serialização em funções puras, preservando validação, moeda pt-BR, zero, datas civis, defaults de criação e null contra undefined.
- Paginação reaproveita uma consulta para coleções, vínculos e diretório, preservando colunas explícitas, contagem, ordem, teto, parcial, erro, vazio e fallback do diretório só com erro, sem ampliar dado pessoal.
- Normalização de texto centraliza acento e caixa em projetos, busca e CalangoGPT, sem mudar ranking nem contexto. Referência morta sem leitura removida, proteções por usuário, sessão e geração mantidas.
- Sem migrations, visual novo, função nova ou alteração de dados.

## 2026-12-29 (Pacote 04: desempenho)
- Índice único de bloqueios por conjunto de tarefas: indicadores, progresso, Projetos, Minhas atividades e pendências da casca reutilizam a definição existente, sem recalcular dependências para cada linha.
- Busca global deixa de percorrer registros com o painel fechado; normaliza a consulta uma vez, indexa vínculos/nome e agrupa resultados sem copiar arrays repetidamente. Pontuação e permissões preservadas.
- Retorno à aba e ao ficar online compartilham revalidação silenciosa da mesma conta; solicitação preguiçosa vencida não remove o controle de uma nova. Falha inesperada de leitura é declarada.
- Sem migrations, novos módulos de negócio, mudanças de permissões ou alteração de dados.

## 2026-12-29 (Financeiro L1 a L3: lançamentos enxutos)

- L1: tabela de lançamentos fundida em quatro colunas mais
  ações (Lançamento com linha de apoio, Valor com sinal e cor,
  Vencimento curto ou "sem data", Situação em pill). Tipo,
  categoria, subsistema com ícone e vínculo só quando ligado
  descem para a linha de apoio; vazio de subsistema e de vínculo
  não ganha rótulo. Linha travada mostra cadeado com o motivo no
  detalhe e no nome acessível. No celular, nome e valor primeiro,
  situação e vencimento em seguida, apoio depois.
- L2: chips de tipo, busca e contagem na mesma linha; busca sem
  acento cobre também subsistema e situação. Ordem declarada no
  subtítulo: previstos por vencimento, realizados recentes,
  cancelados por último. Sem filtro de situação.
- L3: formulário em modal largo de duas colunas, tipo e situação
  em botões, valor com prefixo R$ e vírgula decimal, subsistema
  com opção explícita de equipe toda, escopo em uma linha só no
  formulário e fora da lista, rodapé estático. Categoria manual
  sem Patrocínio e Arrecadação, mantendo as antigas legíveis e
  editáveis. Base genérica por opções declaradas de coluna e
  campo, sem redesenhar os outros CRUDs. Cerca financeira
  intacta, sem migration.

## 2026-12-29 (RIC: benefício legível e rodapé estático)

- Benefício esperado em grade de uma linha no modal largo e
  duas no celular, com ícone e nome por benefício. O
  significado curto de cada um aparece na linha do título ao
  passar, focar ou tocar, sem parágrafo. As vagas do teto de
  dois ficam ao lado do título, o selecionado é amarelo com
  visto e tentar marcar o terceiro explica o teto no gesto,
  sem botão desabilitado mudo. Valores e teto intactos.
- Cancelar e Salvar do formulário de ideia deixam de ser
  fixos: o rodapé grudado flutuava acima da base do modal e
  cobria os campos de baixo. Agora fica estático no fim do
  formulário, como nos outros modais. Sem migration.

## 2026-12-29 (Ícones dos subsistemas: família nova e usos novos)

- Família nova dos sete ícones, sem moldura e nas cores atuais,
  com o desenho detalhado só a partir de 32px. Compactos
  corrigidos onde a prévia perdia no pequeno: Powertrain com
  bloco alto, duas aletas e polia encostada; Suspensão com
  pneu e amortecedor vertical de mola larga nos dois tamanhos;
  Estrutura com gaiola alta, travessa e diagonais em V.
- Usos novos, sempre com o nome ao lado: página do subsistema
  com o detalhado de 40px no cabeçalho, busca global com ícone
  de 16px no resultado que tem subsistema e linha de gasto por
  subsistema do Financeiro com a marca antes do nome. Sem
  migration.

## 2026-12-29 (RIC F1 a F3: formulário de ideia enxuto)

- Formulário de ideia em modal largo, na ordem do obrigatório ao
  opcional: nome com aviso de ideia genérica só quando o título
  parece vago, tipo em seis botões compactos de uma linha com
  ponto de cor e definição só do selecionado, descrição com a
  pergunta guia só no placeholder e benefício visível em chips
  com contador, sem parágrafo. A frase de qualidade mora no
  título do chip Qualidade.
- Subsistema, custo e links agrupados na faixa recolhida
  Detalhes opcionais, que abre sozinha quando algo já vem
  preenchido. Rodapé de autor só na criação e Cancelar e Salvar
  fixos no rodapé do modal. Sem migration e sem mudar regra:
  tipo obrigatório único, descrição obrigatória, benefício
  opcional com teto de dois e aviso de ideia parecida intactos.

## 2026-12-29 (RIC T1 a T4: tipos, benefício e triagem)

- Taxonomia nova pelo que a ideia entrega: Carro, Oficina,
  Processo e gestão, Conhecimento, Pessoas e regras e
  Comunidade. Impacto vira Benefício esperado, opcional e
  com teto de 2. Migration 0071 reclassifica as 53 ideias
  importadas com o tipo antigo no histórico, converte
  benefício antigo e cria relacionadas entre ideias.
- Formulário com tipo em botões com exemplo, descrição
  obrigatória guiada pelo tipo, aviso de ideia parecida,
  links de compra em área de texto e contador de benefício.
- Lista com chips de tipo e contagem, agrupar por tipo,
  pill colorida e fila de classificação da moderação.
- Detalhe com checklist por tipo, responsável sugerido,
  relacionadas irmãs ou conflitantes e destino para ideia
  sobre o próprio RIC já atendida pelo sistema.
- Exportação escreve o vocabulário novo e importação aceita
  o antigo e o novo. CalangoGPT lê os rótulos novos.

## 2026-12-28 (Financeiro: gastos por subsistema)

- Despesa sem subsistema sai do ranking de gastos por
  subsistema e aparece só como parcela declarada do total do
  ano, que continua batendo. Percentuais sobre o total com
  subsistema, base declarada na tela e no CalangoGPT.
- Bloco de arrecadação por subsistema removido da tela, do
  CalangoGPT e do resumo gerado: arrecadação é da equipe,
  segue na meta do mês, nos totais e nos lançamentos.
- Sem migration: a leitura do agregado separa a parcela e
  ignora o recorte antigo da RPC. Cerca financeira intacta.

## 2026-12-28 (Pacote 03: fluxos e consistência)
- Indicadores do Início abrem os filtros correspondentes em Minhas atividades e Projetos; filtro pessoal preservado na URL.
- Projetos distingue abertas de concluídas e adota a definição compartilhada de bloqueio (dependência ou status manual), inclusive no detalhe.
- Busca dos cadastros genéricos e das abas pessoais tolera acentos; diferencia lista vazia de busca sem resultado, mostra contagem filtrada e permite limpar a busca.
- Formulários genéricos: validação de campos obrigatórios, envio por teclado e bloqueio de reenvio durante o salvamento; valores e regras de acesso preservados.
- Sem novos módulos, alterações de permissões, migrations ou operações em dados de produção.

## 2026-12-28 (Refinamento visual: casca, tabelas e projetos)

- Assistente passa ao cabeçalho, com mascote e mesmas funções, sem sobrepor ações quando fechado; menus do perfil e notificações ancoram na largura do cabeçalho no celular.
- Projetos: grade de filtros com rótulos alinhados, visões com alvos consistentes e filtros rápidos separados, preservando valores, URL e ações de criação no Kanban.
- Tabelas genéricas: mais largura para a identificação do registro, metadados compactos e ações em linha no desktop; preservados rótulos dos cartões móveis e rolagem quando necessária.
- Indicadores: hints completos, foco visível e texto adaptável; excedente com controle compacto e nomes acessíveis. Cronograma no Início sem contagem textual incorreta.
- Sem novo módulo, alteração de permissões, migration ou mudança de dados.

## 2026-12-28 (Defeitos da auditoria ao vivo)

- Cadastros pendentes com fonte única: Início, Membros,
  Administração e dicas contam só cadastro sem perfil
  aguardando aprovação, e a Administração relê a fila ao abrir.
- Financeiro: acumulado por subsistema corrigido na RPC
  (migration 0070) e recuperado na leitura enquanto ela não
  roda; contas previstas sem vencimento declaradas com número.
- Linha do tempo separa carro do ano de participação ligada;
  colocações por prova não cadastradas declaradas como tal.
- Excedente da faixa de números abre por botão nomeado, sem
  texto interno na tela; botão de registro nunca é anunciado
  pelo nome do arquivo da foto.
- Navegação com retorno imediato: troca de hub anuncia
  carregamento, item clicado mostra giro e o drawer móvel só
  fecha quando a rota muda.
- Launcher do assistente menor e sem rótulo no móvel, com
  respiro no fim do conteúdo.
- Documento vigente sem revisão há mais de um ano ganha
  destaque vermelho, indicador e filtro em Engenharia.
- Oficina vazia e coluna vazia do Kanban declaram o próximo
  passo. Migration 0070 pendente de Marcelo rodar.

## 2026-12-28 (Consolidação do pacote de auditoria, ondas 2 e 3)

- Paginação mantém contagens coerentes e distingue leitura
  incompleta de coleção vazia; mapa de dependências limpa
  filtros, seleção e foco ao restaurar a estrutura.
- Markdown da Cali preserva ênfases aninhadas; painel inicial
  atualiza datas ao longo da sessão; formulários de projeto
  exigem título.
- Visualizador CAD distingue falha de carregamento de ausência
  de modelo; regulamento não substitui a edição oficial por
  documento não aprovado, renova URL temporária e trata falhas
  de download.
- RIC renderiza ideias em lotes de 12 nos dois modos e mantém
  busca e contagens sobre o recorte inteiro. O guia Como
  funciona segue aberto na primeira visita, com preferência
  salva prevalecendo.
- A onda de credenciais do pacote não entrou: a senha padrão
  inicial definida pela equipe e a troca obrigatória no
  primeiro acesso seguem como estão.

## 2026-12-28 (Aprovação de cadastro, erro diagnosticável)

- Investigação do erro ao autorizar conta nova: o fluxo de
  aprovação foi reproduzido em Postgres descartável e funciona
  para Capitania e Vice-capitania, incluindo conta criada por
  administrador e promoção direta pelo selo. As recusas
  desenhadas seguem: selo sem comando não aprova cadastro,
  Gestão sem núcleo principal não aprova e perfil já existente
  não é sobrescrito. O que faltava era diagnóstico: erro de
  aprovar ou recusar agora registra código e mensagem no
  console e, quando a fila estava desatualizada (conta já
  aprovada, recusada ou criada por administrador em outra
  tela), a fila atualiza e a tela declara o estado em vez do
  erro seco. Sem migration.

## 2026-12-28 (Documento do patrocinador, impressão corrigida)

- A impressão real pelo navegador estava quebrada: o timbrado
  fixo de 160mm e 50mm com recorte SVG cobria a página e o
  conteúdo aparecia só numa faixa branca no meio, cortado no topo
  e no rodapé. Cabeçalho e rodapé passaram a ser thead e tfoot
  da tabela da folha, repetindo em cada página reservando o
  próprio espaço, com as linhas dos losangos recortadas pela
  geometria, sem recorte de renderizador e sem pattern. A prévia em tela também cortava a direita
  porque a escala partia do centro com largura sem escala; a
  caixa agora tem a largura já escalada. Vale para o documento
  por empresa e para a folha de conquistas, que usam a mesma
  folha. Sem migration.

## 2026-12-28 (Documento do patrocinador, ondas D1 a D3)

- D1, timbrado e ritmo: losangos finos desenhados como linhas
  recortadas, sem costura branca entre ladrilhos, logo menor com
  ar até o filete, um amarelo só (#FFC20E) no timbrado e no
  conteúdo e respiro entre seções no ritmo da referência.
- D2, leitura do patrocinador: abertura com frase de destaque
  montada do cadastro, contrapartidas unificadas numa lista só
  com estado mais avançado e origem discreta, detalhe do apoio em
  linhas com valor em negrito e fechamento com slogan e contato
  público, sem regra de sistema na folha.
- D3, página e conquistas: quebra protegida sem item órfão,
  indicadores em cartões de número grande, histórico em três
  linhas com fonte oficial, foto pequena do protótipo atual no
  documento por empresa quando houver capa cadastrada e
  conferência em preto e branco com o PDF em tela declarado como
  via principal na prévia. A folha de conquistas segue o mesmo
  desenho. Sem migration.

## 2026-12-28 (Conta criada por administrador)

- Quem tem o selo de administrador cria conta para um novo usuário
  em Equipe, Membros, Novo membro, Criar conta agora, com os dados
  que já tiver em mãos: nome, e-mail de login e, opcionais, nome de
  exibição, curso, telefone, subsistema e data de ingresso.
  Documentos, saúde e emergência quem preenche é a própria pessoa.
- A conta nasce aprovada pelo administrador que criou, cargo
  inicial Trainee, sem selo e com ficha incompleta declarada. A
  senha padrão inicial vive só no provedor de autenticação, nunca
  em tabela, log ou auditoria, e a criação fica auditada com quem
  criou.
- No primeiro acesso, a tela de troca de senha é obrigatória antes
  de usar o sistema, com confirmação e saída sem entrar. Com a
  senha padrão ainda vigente, nenhuma permissão vale no banco.
  Depois da troca, a obrigação some e a pessoa cai no perfil para
  finalizar a ficha com os campos obrigatórios atuais.
- Migration 0069, pendente de Marcelo rodar antes do push.

## 2026-12-28 (Documento para patrocinador no papel timbrado)

- A aba Patrocínios ganhou, no cartão de cada empresa, o botão
  Documento do patrocinador: folha A4 no papel timbrado CalangoTec
  do Guia 3DEXPERIENCE de referência, pronta para imprimir ou
  salvar em PDF pelo navegador, com nome de arquivo sugerido.
- O documento sai só do cadastro real: empresa, segmento, plano,
  tipos de apoio, período, renovação, apoios com estado,
  contrapartidas separadas por fonte (catálogo do plano, checklist
  herdado e promessa por apoio) e conquistas da equipe. Campo sem
  cadastro aparece declarado. Contato e observação interna ficam
  fora por construção.
- Valor em dinheiro só entra com finance.view, travado no modelo
  puro (lib/documento-patrocinador.ts) e nomeado pelo estado:
  valor esperado do plano, previsto, confirmado ou entregue.
  Sem a permissão, nenhum valor chega à folha.
- A folha de conquistas de Competições, Protótipos e painel do
  carro passou ao mesmo timbrado, com os mesmos botões e recortes.
  Sem migration.

## 2026-12-28 (Ícones dos subsistemas sem hexágono, maiores)

- A moldura hexagonal saiu de todos os tamanhos: o desenho
  detalhado ocupa a grade inteira, maior nos cards de subsistema
  (44px) e na legenda do Modelo CAD (40px).
- O desenho detalhado ganhou mais elementos e acabamento nos sete
  subsistemas, mantendo cor, conjunto consistente, nome ao lado e
  a versão simplificada legível em pill e lista.

## 2026-12-28 (Ícones dos subsistemas detalhados)

- Os sete ícones foram redesenhados com mais detalhe e acabamento,
  no espírito da referência de hexágonos: motor em V com correia e
  cárter aletado, pneu com amortecedor e bandeja, disco ventilado
  com pinça, chip com pinos e trilhas, chassi com gaiola e nós de
  solda, viga biapoiada com carga distribuída e deflexão, gestão
  com pessoa cercada por relógio, engrenagem, gráfico e dinheiro.
- Dois desenhos por subsistema, mesma identidade: detalhado a
  partir de 20px, simplificado de traço grosso em pill e lista.
  Moldura hexagonal sutil na cor do subsistema a partir de 26px,
  nos cards de subsistema e na legenda do Modelo CAD, sem bloco de
  cor. O nome continua ao lado em todos os casos.

## 2026-12-27 (Ícones dos subsistemas)

- Conjunto próprio de sete ícones vetoriais, um por subsistema, na
  mesma grade e no mesmo traço, cada um na cor do subsistema:
  motor no Powertrain, amortecedor em Suspensão e Direção, disco
  em Freios, circuito em Eletrônica, treliça em Estrutura, viga
  com carga em Cálculo Estrutural e prancheta em Gestão.
- O desenho entrou onde antes havia ponto ou selo genérico: chip
  e marca de subsistema em todo o site, cards de subsistema,
  legenda e árvore do Modelo CAD, contexto da trajetória e nós
  de subsistema na busca do Mapa. O nome continua ao lado, o ícone
  é apoio visual e nunca substitui o texto.

## 2026-12-27 (Regulamento hospedado no site, fora do Google)

- A aba Regulamento não incorpora mais link externo: o documento
  cadastrado apontava para o Google Drive e a tela de acesso do
  Google aparecia dentro do site. Sem PDF hospedado, a aba declara a
  falta e oferece Hospedar PDF para quem gerencia a documentação,
  com versão ou emenda declarada; o arquivo fica no bucket privado
  documentos, prefixo regulamento/, ligado ao documento oficial.
- Leitura online e download do PDF hospedado por URL assinada da
  sessão, para todo membro aprovado, trainee incluído. Enquanto a
  emenda vigente não é hospedada, a emenda oficial conhecida
  (06/2025) é servida pela rota do próprio site, declarada como
  versão conhecida anterior à cadastrada quando não é ela.
- CSP sem incorporação do Google nem do host da SAE: frame-src só
  rota do site e bucket privado. Auditoria do irmão: nenhum outro
  documento é incorporado de Drive; o link de materiais do RIC e o
  campo de link do CAD são botões e cadastro, sem incorporação.
- Migration 0068 preparada e provada em Postgres descartável:
  leitura do documento e do prefixo regulamento/ para todo membro
  aprovado e escrita só de quem gerencia a documentação. Marcelo
  roda a 0068 antes do push; depois hospeda o PDF da emenda atual
  na própria aba.

## 2026-12-27 (CalangoGPT G6: homologação por cargo e processo anti-buraco)

- Toda aba declara a cobertura do assistente em
  `lib/cali-cobertura.ts`: leitura, escrita, citação, sugestão,
  dica e especialidade, ou fora por desenho com motivo. A suíte
  `test:cali-g6`, na CI, quebra quando aba nova fica sem declaração,
  ferramenta fica órfã ou dica, especialidade e sugestão divergem
  do código real. Onda nova declara a cobertura no mesmo ato, regra
  escrita em `docs/calangogpt.md`.
- Roteiro de homologação ao vivo por cargo salvo fora do repositório,
  na pasta de briefs, com passo, esperado e folha de registro.
  Nada está homologado sem ter sido clicado.
- Lacunas menores fechadas sem migration e sem chave: sugestão
  contextual pela tela real e não só pela rota, com Pilotos, NAAB,
  seletivos e Configurações sem sugestão herdada do hub; sugestões
  próprias de Patrocínios; especialidade explícita das abas do
  CalangoGPT e de Configurações; briefing e relatório com
  cronogramas, mapa, RIC, patrocínios, regulamento, lembretes
  próprios só em contagem e modelo CAD, com coleção não carregada
  declarada; imagem de markdown sem carregar arquivo externo.
- Sem migration nova, sem chave inventada e modo local identificado
  segue oficial. Migrations 0065 a 0067 continuam pendentes de
  Marcelo rodar antes do código subir.

## 2026-12-27 (CalangoGPT G3: contexto de tela e escrita completa)

- O launcher passa a enviar a especialidade sugerida da tela e as
  referências da entidade em tela; sugestão contextual mantém a
  especialidade dela. Módulos registram a entidade mostrada (página
  de subsistema, projeto, atividade aberta, protótipo e temporada em
  Protótipos, competição e protótipo em Competições, nó único do
  Mapa, temporada e protótipo do cabeçalho onde o recorte filtra)
  sem botão de perguntar próprio, e o botão contextual morto sai.
- Referência de temporada, protótipo e subsistema vira recorte de
  verdade nas ferramentas cujo registro tem o vínculo e resolve no
  servidor contra o registro visível: rótulo nasce do dado, fora do
  acesso ou inexistente cai declarado sem confirmar existência, e a
  resposta declara o recorte aplicado. Referência nunca amplia
  acesso nem vira instrução.
- Escrita por frase cobre as 11 ferramentas, incluindo atualizar
  atividade, comunicado e documento em rascunho, artigo da base,
  relação do mapa e lembrete próprio com prévia e data obrigatória,
  só de quem confirma e sem título no resumo de auditoria. Campo
  faltando ou alvo ambíguo abre o formulário Pedir ação declarado.
  Seletores cortados em 60 declaram o corte. A relação do mapa
  aceita os 11 tipos do contrato, cada um com a permissão do módulo
  dono. Sem migration, sem tool-calling nativo, escrita continua
  fora do painel do launcher.

## 2026-12-27 (Regulamento em hub próprio)

- O regulamento da competição sai da página de subsistema, onde
  ficava repetido nos sete, e ganha hub próprio na barra lateral
  principal (`/regulamento`, grupo Dia a dia), com leitura online
  do PDF dentro do site e botão de download. Acesso de todo membro
  aprovado (`dashboard.view`, trainee e orientador incluídos).
- A fonte continua sendo o documento oficial cadastrado na
  Documentação: atualizar versão e link lá atualiza a aba. Sem
  documento cadastrado, a aba mostra o link oficial conhecido da
  SAE BRASIL, declarado. Arquivo no bucket privado abre só por URL
  assinada de leitura e de download.
- Download do PDF do host oficial passa por rota própria que
  entrega o arquivo como anexo e só aceita o host da SAE BRASIL.
  Trechos por subsistema moram na aba nova, recolhidos por
  subsistema. Navegação passa a 15 hubs e 35 abas. Sem migration.

## 2026-12-27 (Mapa sai de Engenharia e vai para Projetos)

- A aba Mapa passa a morar no hub Projetos
  (`/projetos?aba=mapa-dependencias`), sem porta duplicada em
  Engenharia. Título, busca, contexto de tela, dicas do mascote e
  citações do CalangoGPT apontam para a casa nova.
- Permissão da aba continua `engineering.view`, a mesma de antes da
  mudança: ninguém ganha nem perde o Mapa por ele ter mudado de hub.
  Trainee segue sem a aba e entra no hub pela aba Projetos.
- Link antigo continua chegando: `/mapa-dependencias` e
  `/engenharia?aba=mapa-dependencias` com recorte (foco, escopo,
  filtros) redirecionam para a aba nova preservando os parâmetros,
  no redirect HTTP e na normalização de href guardado.
- Atalhos Ver no mapa, indicadores de bloqueadas e seção embutida
  de cadeia completa abrem a aba em Projetos com o mesmo recorte.
  Coleções do grafo carregam ao abrir a aba no hub novo. O seletor
  de temporada e protótipo do cabeçalho não aparece na aba Mapa sem
  seleção ativa, porque ela não consome essa seleção. Sem migration.

## 2026-12-27 (Peças sem nome no CAD, ondas N1 a N3)

- N1: nome sintético do carregador (mesh_37) e nome genérico do
  exportador (Body1, Solid1, Part1) não são mais identificação. A peça
  aparece declarada como sem nome no arquivo, com o texto original só
  em detalhe, contagem de peças, sem nome e sem subsistema na árvore e
  no indicador, filtro Só sem nome e barra de seleção com nome inteiro
  e caminho de conjuntos. Nome só no conjunto não é promovido a nome
  da peça.
- N2: identidade lida das fontes originais do glTF, nó, malha e
  extras com código ou descrição, sem sufixo de unicidade. Material
  vira pista declarada, nunca nome. Primitivas da mesma malha são uma
  peça só no inventário, no clique e no destaque. Instância clicada é
  identificada com a contagem do conjunto. Upload de GLB reporta
  nomeadas, genéricas e sem nome no original e na prévia, avisando
  quando a otimização reduz a identificação.
- N3: otimização com dedup preservando nomes únicos e prune
  preservando folhas nomeadas e extras. Teste hierárquico novo
  otimiza e relê GLB com nome só no nó, nome só na malha, sem nome,
  genérico, extras, malha duplicada com nomes diferentes e primitiva
  múltipla. Sem migration: esquema segue 0064 após as migrations de
  cronogramas rodadas pelo Marcelo.

## 2026-12-27 (Cronogramas micro e macro, ondas C1 a C5)

- Três escalas, um cadastro só, sem aba nova: macro é o protótipo,
  micro é o projeto, trabalho é a tarefa. Macro e semana vivem
  dentro de Projetos, sem digitar duas vezes.
- C1 (migration 0060): ideia do RIC em Execução vira projeto por
  botão com confirmação, nunca automático. Os passos do template
  viram tarefas rascunho sem prazo nem responsável inventados, em
  cadeia por padrão. O detalhe da ideia mostra andamento, atrasos
  e próximo marco do projeto ligado; custo estimado vira sugestão
  de compra confirmada e tarefas todas concluídas viram sugestão
  de marcar Implementada, sempre com confirmação humana.
- C2 (migration 0061): protótipo ganha data alvo com origem
  declarada (competição ligada sugerida e confirmada, ou manual)
  e marcos de integração de catálogo fixo editável pela
  Capitania e Vice. A visão Macro do carro monta barras das
  frentes, folga contra a data alvo e frentes atrasadas a partir
  dos projetos e tarefas que já existem. Progresso do projeto
  passa a ser ponderado pela duração cadastrada. Início, card do
  protótipo ativo, subsistema e Calendário leem o mesmo cadastro.
- C3 (migration 0062): linha de base imutável para frente do macro
  e projeto do RIC, com leitura de adiantado, no ritmo ou
  atrasado e escorregamento em dias por tarefa. Replanejar guarda
  foto nova sem apagar a anterior.
- C4 (migration 0063): cadência semanal com compromisso da semana
  por tarefa, limite de trabalho em andamento por subsistema e
  por pessoa com aviso sem trava, e capacidade simples derivada
  das tarefas abertas com responsável. Dia de virada configurável.
- C5 (migration 0064): compra ganha data de necessidade e previsão
  de entrega, com risco derivado contra tarefa e projeto ligados.
  Avisos enxutos por escrita no registro: dependência liberada,
  marco em risco e compra atrasada. Sem remarcação automática e
  sem rotina agendada nesta onda.
- Sem permissão nova: a matriz segue 63 x 7. Buraco de cadastro
  aparece declarado como fora do cálculo, nunca como zero ou no
  prazo. Fora de propósito: story points, velocidade, burndown,
  CPI/SPI, alocação percentual e importação das tarefas antigas
  sem conferência humana.
- Ordem de aplicação: Marcelo roda 0060, 0061, 0062, 0063 e 0064
  no Supabase, nesta ordem, e só depois o código sobe. Até lá o
  esquema segue 0059.

## 2026-12-27 (Dashboard sem filtros de ano e protótipo)

- Os filtros "Todos os anos" e "Todos os protótipos" saíram do
  Início. O dashboard ignora a seleção de temporada e protótipo e
  mostra sempre o recorte padrão: temporada atual derivada e
  protótipo atual com status, sem linha "Vendo" nem protótipo
  selecionado. Indicadores, listas e links não mudam, pois já
  usavam o recorte padrão.
- Os filtros continuam em Projetos, onde filtram de verdade, e
  aparecem nas outras telas com seleção ativa para limpar sem
  voltar. Sem migration: esquema segue 0059.

## 2026-12-27 (Temporada sem jargão na tela)

- Nenhuma superfície de uso mostra "legada", "período pendente",
  "sem período" ou "atual pelo período". O rótulo de temporada
  virou só nome e ano; Início mostra o ano e o protótipo atual com
  status, Protótipos mostra ano e carro, RIC e carteirinha mostram
  só a temporada ou o ano.
- A pendência de preencher as datas continua existindo uma vez, em
  linguagem simples e acionável, só na Administração de
  temporadas: "Falta preencher as datas de: ..." com o caminho de
  Editar na lista. CalangoGPT também responde sem o jargão.
- Regra de derivação da temporada atual e dados intactos: limpeza
  de apresentação, sem migration, esquema segue 0059.

## 2026-12-27 (Temporada se escolhe pelo ano)

- Todo seletor de temporada virou seletor de ano único e
  reutilizável: um item por ano, mais recente primeiro, ano atual
  marcado só como "atual", sem repetir nome, "sem período" nem
  "atual legada" em cada item. Vale para o campo de formulário
  (protótipo, ano de ingresso, carro novo), o recorte do topo e os
  filtros de Protótipos e Membros; o seletor de protótipo mostra
  nome e ano.
- Ano duplicado no banco aparece uma vez só e resolve para o
  registro canônico do ano, em ordem declarada no código: não
  arquivada, atual derivada, com período, nome padrão. Nada é
  apagado nem fundido ao selecionar; vínculo já gravado em
  duplicata mostra o ano dele e só muda se outro ano for
  escolhido. Fusão e período continuam na Administração.
- Ano ainda não listado entra por "Outro ano…", pedindo só o ano;
  nome nasce padrão e período se ajusta depois na Administração.
  Sem migration: esquema segue 0059.

## 2026-12-27 (RIC: lista em grade de zonas fixas)

- L1, grade da lista: cada linha vira grade de cinco zonas fixas
  iguais em toda linha (número, ideia, estado, trilho de ações e
  menu), com classificação separada do estado, metadados em itens
  com quebra só entre itens, Apoiar e Adotar empilhados sempre no
  mesmo lugar, coluna de menu reservada quando alguma linha tem
  menu e cabeçalho fino de colunas na grade completa.
- L2, larguras menores: reorganização declarada pela largura do
  conteúdo, sem quebra livre e sem rolagem lateral. No médio o
  estado desce para a fileira da classificação; no estreito, áreas
  empilhadas com Apoiar e Adotar lado a lado em metades iguais.
- L3, card harmonizado: rodapé em grade de colunas iguais,
  metadados no mesmo componente da lista e selo "Nº 53" nos dois
  modos. Sem migration: esquema segue 0059.

## 2026-12-27 (Mapa: portas por estado, escopo e histórico)

- P1, porta cercada pelo estado: "Ver no mapa" só aparece onde
  ainda pode existir gargalo. Protótipo aposentado, projeto
  arquivado ou concluído, tarefa concluída, compra rejeitada,
  cancelada ou recebida, documento aprovado ou obsoleto, validação
  aprovada e estoque acima do mínimo perdem a porta. Estoque no
  mínimo ou zerado, documento em rascunho ou revisão e validação
  pendente, reprovada ou parcial mantêm. Card de subsistema perde a
  porta: indicador de bloqueadas e seção embutida já entregam.
  Competição futura ou em andamento só ganha porta com espera
  cadastrada apontando para ela. Legado de aposentado abre direto
  na capa; com espera aberta residual, a seção Travando aparece
  declarada como resíduo.
- P2, porta entrega o escopo: cadeia completa da seção embutida abre
  o recorte do escopo inteiro, foco de protótipo, subsistema e
  projeto responde pelas tarefas dentro dele, projeto inclui as
  tarefas bloqueadas e não só a compra requerida, e o indicador
  "Em atraso / bloqueadas" do subsistema abre os dois recortes
  juntos, declarados.
- P3, histórico fora do desenho: registro encerrado sai do padrão e
  do Ver tudo, e volta só com o filtro Histórico ligado e declarado,
  ou quando é ponta de relação manual de espera ainda cadastrada.
  Relação manual continua podendo apontar para registro encerrado.
  Sem migration: esquema segue 0059.

## 2026-12-27 (Retorno à aba sem refresh)

- Voltar para a aba não recarrega mais o site: a renovação do
  token do Supabase e o SIGNED_IN da mesma conta eram tratados
  como ordem de recarregar a base inteira, com tela de
  carregamento desmontando rolagem, modal e formulário.
- Evento de auth só mexe nos dados na entrada de verdade, na
  troca de conta e na saída. Ausência longa ou rede de volta
  revalida em silêncio quando a última carga passou de dois
  minutos, sem tela de espera; troca rápida de aba não busca
  nada. Recarga manual com sessão na tela também não desmonta
  mais a interface.

## 2026-12-27 (RIC: Como funciona no topo e visualização por lista)

- Como funciona o RIC saiu do rodapé para o topo da aba, com
  resumo da fonte única sempre visível, passos atualizados para o
  processo atual (categorias, custo estimado, template, checklist,
  materiais anexados, pauta, decisão, envelhecimento, exportação
  pelo menu Planilha e Drive só como arquivo histórico) em grade
  compacta, recolhível com estado lembrado neste navegador.
- Propostas com visualização por lista além dos cards, alternância
  lembrada, mesmos filtros, ordem, chips e ações: menu de três
  pontos e Apoiar/Adotar saem de um lugar só nos dois modos.

## 2026-12-27 (RIC enxuto V1 a V4)

- V1, topo e portas de status: faixa com os quatro números de fila
  e alerta (Em espera, Desenvolvimento, Execução e Velhas, que
  antes ficava escondido atrás do teto de indicadores), fileira
  única de chips de status com contagem incluindo Implementadas e
  Rejeitadas, selo de temporada neutro e Importar e Exportar no
  menu Planilha, com Nova ideia sozinha como primária.
- V2, card enxuto: descrição em duas linhas, teto de pills com
  "+n", tipo em rótulo curto e pill neutra, metadados numa linha,
  checklist só em Desenvolvimento e Execução, envelhecimento só
  como selo de aviso ou Velha, título clicável sem botão Detalhes
  e editar, excluir e status de moderação no menu de três pontos.
  Apoiar e Adotar continuam visíveis.
- V3, lista e rodapé: ordem por mais recentes (padrão), mais
  apoiadas, perto de virar Velha ou número; tipo e impacto atrás
  de Mais filtros com contagem; pauta como chip Na pauta com a
  próxima apresentação declarada; fluxo e arquivo histórico
  fundidos no rodapé Como funciona o RIC, com o link do Drive.
- V4, detalhe legível: template em leitura com edição sob demanda
  e campo vazio fora para quem só lê, checklist como progresso
  com faltantes nomeados e lista completa recolhida, upload atrás
  de Anexar material, apresentação declarada com remarcação sob
  demanda e fora dos status finais, decisão e feedback na seção
  Reunião e feedbacks e histórico recolhido com os três recentes.
- Sem migration e sem remover função: cada uma desceu um nível
  ou passou a morar num lugar só.

## 2026-12-27 (Botão duplicado no card do protótipo)

- O card do protótipo mostrava "Legado do protótipo" duas
  vezes: a primária amarela do cartão e o botão da linha que o
  CRUD soma às ações. O CRUD passou a dizer às ações extras se
  elas vão para a tabela ou para o cartão, e o botão da linha
  só entra na tabela. No cartão fica a primária, ao lado de
  Ver no mapa. Card de competição auditado: recebe as ações
  uma vez só e não tinha o padrão.

## 2026-12-27 (RIC: planilha exportada pelo sistema)

- Botão Exportar planilha na aba do RIC, para quem modera
  (`knowledge.manage`, mesma permissão da importação): baixa o
  `.xlsx` atualizado no mesmo molde da planilha antiga, com as
  cinco abas, cabeçalhos exatos, status e cargos no vocabulário da
  planilha, envelhecimento pela fórmula do molde e antifórmula nas
  células de texto. O arquivo é gerado no navegador, sem biblioteca
  nova. Leitura parcial sai marcada e falha de leitura desabilita
  o botão.
- Arquivo histórico do RIC enxuto: restou só o link da pasta de
  materiais no Drive. Template, planilhas e formulários externos
  saíram do fluxo e da tela.

## 2026-12-27 (Trajetória com Piloto como função)

- Piloto virou função separada combinável ao cargo no marco da
  trajetória (migration 0059 preparada, pendente de Marcelo
  rodar; esquema declarado segue 0058): a pessoa continua
  Gerente e também é Piloto no mesmo marco, sem marco só de
  Piloto. Cargo saiu da lista com Piloto dentro e o formulário
  ganhou a marca "Também era Piloto neste marco".
- Marco antigo gravado só como Piloto continua legível como
  está, marcado com a função sem cargo inventado. Ao editar, a
  pessoa escolhe o cargo da época com a função já marcada.
- Visual da trajetória no molde de barra de progresso: trilho
  vertical com nós, trecho entre marcos em gradiente das cores
  dos contextos, marco atual no topo com nó amarelo de
  confirmação e painel destacado, data em selo de leitura
  rápida e selo Piloto ao lado do cargo, ainda enxuto.

## 2026-12-27 (RIC fonte única R1+R2)

- O RIC virou fonte única do processo (migration 0058 preparada,
  pendente de Marcelo rodar; esquema declarado segue 0057):
  submissão e adoção dentro do sistema com autor e adotante
  vinculados ao membro, sem redigitar nome e cargo e sem
  formulário Google embutido. Os links antigos ficam recolhidos
  como arquivo histórico.
- Categorias em dois eixos com filtro: tipo da alteração, as
  quatro opções do formulário antigo, e impacto do template em
  escolha múltipla. Custo estimado e links do que precisa comprar
  viraram campos da ideia.
- Importação conferida da planilha por CSV exportado de cada aba,
  com prévia do que cria e do que atualiza pelo número oficial,
  idempotente e só para quem modera. Nenhum dado real foi gravado
  por conta própria: a importação espera a confirmação na tela.
- Campos do template na ideia com checklist dos avaliadores,
  reserva de apresentação virando evento no Calendário e pauta
  na aba, decisão e feedbacks registrados no histórico da ideia
  e materiais anexados no bucket privado, no lugar das pastas
  numeradas do Drive.
- Envelhecimento derivado com aviso aos 25 dias, apoio reativando
  ideia velha, status rejeitada e transições guardadas no banco.
  Selo da temporada derivado, sem o 2026.2 fixo.

## 2026-12-27 (Cards de membros enxutos)

- Card do diretório redistribuído: nome e nome completo sem
  quebrar palavra por palavra, estado na linha do cargo e só
  emergência e menu no topo; ingresso, curso e completude no
  rodapé do card, com altura igual na grade. A palavra liderança
  saiu de ao lado do cargo no card e no banner do perfil, ficando
  só no núcleo, onde diz quem lidera aquele núcleo.
- Administrador virou só o selo de verificação ao lado do cargo,
  com rótulo acessível e título, sem o texto longo. Sem
  migration: o esquema segue 0057.

## 2026-12-27 (Botões duplicados B1 a B4)

- Cortes dos 56 botões duplicados comprovados na revisão: vazio
  sem repetir a primária visível, indicador sem clique que repete
  filtro, um atalho por destino na mesma tela e uma porta para
  mover tarefa. Nenhuma função saiu, só a segunda porta. Sem
  migration: o esquema segue 0057.

## 2026-12-27 (Trajetória enxuta, atual no topo)

- A Trajetória do perfil ficou enxuta, uma linha por marco, com
  o marco atual no topo e o primeiro embaixo, em ordem
  decrescente. O sugestor pelo cargo atual saiu.
- No formulário, cargo ou função é selecionável da hierarquia e
  das funções da equipe, de Capitania a Piloto; marco antigo
  gravado em texto livre continua válido e editável como opção
  preservada. A área separa subsistemas técnicos de Gestão: em
  Gestão, quem não é Gerente escolhe um dos seis núcleos, e
  Gerente de Gestão fica sem núcleo. Sem migration: o esquema
  segue 0057.

## 2026-12-27 (Planos do melhor para o pior)

- Os planos de patrocínio aparecem do melhor para o pior em toda
  superfície: Diamante, Platina, Ouro, Prata e Bronze nos cartões
  dos planos, no resumo recolhido, no agrupamento de empresas,
  no filtro, no seletor do cadastro e no CalangoGPT. Empresa sem
  plano continua por último no agrupamento. É só apresentação: o
  nível gravado de cada plano não muda e não há migration.

## 2026-12-27 (Platina, tipos de patrocínio e cards por plano)

- Plano Platina entre Ouro e Diamante (migration 0057 preparada,
  pendente de Marcelo rodar; esquema declarado segue 0056), com
  nível de contribuição, valor esperado e contrapartidas nascendo
  vazios para a equipe preencher, como os demais planos.
- A empresa declara os tipos de patrocínio que fornece, com
  seleção múltipla: dinheiro, peças, ferramentas, licença de
  software, serviços, descontos em produtos, descontos em serviços
  e treinamentos. O cadastro existente é migrado das contribuições
  já registradas, sem apagar apoio, vínculo ou lançamento, e o
  filtro da aba passa a ser por tipo fornecido.
- Dinheiro marcado no cadastro classifica o patrocínio e não cria
  lançamento: a verba continua nascendo só da contribuição
  financeira confirmada ou recebida, fonte única no Financeiro.
  Contribuição nova soma o tipo correspondente à empresa, sem
  remover seleção manual.
- Cards das empresas e cartões dos planos com identidade visual
  própria de cada plano: gradiente, ícone, selo e borda na cor do
  plano aderido, tipos fornecidos em selos com ícone, sem perder
  densidade nem esconder valor restrito de quem não tem acesso.

## 2026-12-26 (Trajetória na equipe)

- O perfil troca o histórico do site pela trajetória cadastrada
  pela própria pessoa (migration 0056 preparada, pendente de
  Marcelo rodar; esquema declarado segue 0055): linha do tempo
  com mês e ano, cargo ou função, subsistema ou núcleo de Gestão
  na cor de cada um, descrição curta opcional e marco atual
  destacado, no máximo um por pessoa.
- Cadastro, edição e exclusão pela própria pessoa; Capitania e
  Vice-capitania corrigem com auditoria sem descrição no log.
  Selo de administrador sozinho e Gerente não editam trajetória
  alheia. Escrita só por RPC, com marco futuro, ano anterior a
  2017 e subsistema junto de núcleo recusados no banco.
- Sugestão de marco a partir do cargo e do vínculo atuais só
  preenche o formulário: nada grava sem a pessoa confirmar e
  ajustar o mês em que começou.
- Os eventos do site de cargo atribuído e removido saem do
  perfil e continuam gravados em `member_history` e
  `audit_logs` para auditoria. Nada foi apagado.

## 2026-12-26 (NAAB)

- Nova aba na barra lateral: NAAB, Núcleo de Apoio e Acolhimento
  ao Bajeiro (migration 0055 preparada, pendente de Marcelo rodar;
  esquema declarado segue 0054), responsável a liderança de
  Recursos Humanos. Registro de ocorrência que a pessoa viveu ou
  viu, mediação de conflito e proposta de melhoria no âmbito
  pessoal, com urgência declarada por quem registra.
- Privacidade imposta no servidor: só quem enviou e a liderança
  atual de RH veem o registro e a conversa dele. Capitania, Vice,
  Gerente e selo de administrador não leem por cargo ou selo; se a
  mesma pessoa acumular a liderança de RH, entra por essa função.
  A liderança vê quem mandou: não é anônimo, e isso é declarado.
  Fora das coleções globais, da exportação geral e do CalangoGPT,
  sem log genérico com metadado de quem registrou.
- Conversa dentro do próprio registro, estados de acolhimento,
  encaminhamento só com consentimento marcado e sem liberar
  leitura de ninguém aqui dentro, indicador agregado sem conteúdo
  só para a liderança e regras declaradas sem promessa clínica.
- Horários de conversa publicados pela liderança de RH, presencial
  ou virtual, com reserva atômica, cancelamento e local ou link
  visível só para quem reservou e para a liderança.

## 2026-12-26 (Lembretes individuais e cards)

- Lembrete vira individual (migration 0054 preparada, pendente de
  Marcelo rodar; esquema declarado segue 0053): cada pessoa só vê
  os próprios, com RLS só do dono no servidor. Nem Capitania, nem
  Vice, nem Gerente, nem selo de administrador leem, editam ou
  excluem lembrete alheio, e calendar.manage deixa de moderar a
  aba. Gatilho força dono, responsável e criador para quem grava e
  impede transferência por edição.
- Legado sem apagar dado: dono é o responsável atual e, sem
  responsável, quem criou. Quem criou para outra pessoa perde o
  acesso na virada. Sem responsável e sem criador, o lembrete fica
  arquivado, preservado no banco e visível para ninguém.
- Aba em cards como visualização principal, com alternância para
  lista, ordenação por vencimento e estado vencido, hoje, futuro e
  feito com cor de função. Formulário sem campo de responsável:
  não dá para criar lembrete para outra pessoa. Dashboard, agenda,
  mascote e CalangoGPT só contam e mostram lembretes próprios.

## 2026-12-26 (Arrecadação no Financeiro)

- Arrecadação entra como tipo próprio de lançamento (migration 0053
  preparada, pendente de Marcelo rodar; esquema declarado segue
  0052): formulário, filtro por tipo, indicadores e exportação com
  rótulo e sinal. Distinção declarada na tela em uma linha:
  arrecadação é captação da equipe, patrocínio entra pela Gestão e
  receita é outra entrada. No banco, arrecadação não aceita vínculo
  de compra, patrocinador ou contribuição nem categoria Patrocínio.
- Meta mensal vira meta de arrecadação, alimentada só por
  arrecadação realizada do mês; receita genérica e verba de
  patrocínio ficam fora. Saldo soma receita e arrecadação
  realizadas menos despesa, totais separam os três tipos e o
  agregado por subsistema e ano ganha arrecadação ao lado dos
  gastos, no Financeiro, no Início e no CalangoGPT.
- Correção achada pela prova em Postgres descartável: o total por
  subsistema da RPC somava os meses depois do cross join e devolvia
  o valor multiplicado por 12; a 0053 soma uma vez só, nos gastos e
  na arrecadação.

## 2026-12-26 (Cabeçalhos C1 a C4)

- C1, Início e verdade dos números: saudação como h1 único sem
  PageHeader Dashboard acima, contexto só com temporada e protótipo
  atuais ou recorte, pendências como chips clicáveis de 40px cobrindo
  as filas reais do cargo (cadastros, compras, ficha própria) e nada
  quando zerado, atalhos só com número de estado. Bloqueada e
  atrasada com definição única em lib/schedule.ts, reusada por
  Início, Minhas atividades, mascote e selo da sidebar.
- C2, padrão de cabeçalho nas 33 abas: componente único com variantes
  padrão e banner, título igual ao nome da aba (Verba de patrocínios
  no Financeiro), regra do cabeçalho em fonte única no nav, AskCali
  fora dos cabeçalhos, prop status morta removida, escala tipográfica
  fechada e ação primária no cabeçalho, inclusive as do SimpleCrud.
  Exceções declaradas: saudação do Início, Nossa equipe, slogan de
  Protótipos e nome do registro nos detalhes.
- C3, indicadores e empilhamento: teto de 4 por faixa priorizando
  fila clicável, celular compacto em duas colunas, zero nunca verde,
  planos de patrocínio recolhidos com resumo de uma linha, Financeiro
  sem indicador repetindo meta e contas, detalhe de subsistema e
  perfil sem resumo duplicado.
- C4, semântica e alvos: skip link antes do header, tablist falso
  removido dos módulos, descrição de aba acessível, alvos pequenos
  corrigidos para 40px e ordem de headings alinhada à escala.
- Sem migration: esquema declarado segue 0052.

## 2026-12-26 (Temporadas T1, T2 e T3)

- Verdade e segurança sem migration (T1): criação de temporada
  unificada com a mesma validação no formulário inline e na
  Administração, rótulo único com ano e estado em todos os seletores,
  temporada selecionada no cabeçalho declarada como recorte e separada
  da atual, briefing de temporada do CalangoGPT declarando que o
  escopo ainda não é aplicado, datas civis em America/Bahia no ano de
  competição, na sugestão de carro e no ingresso de membro. Carro de
  outra temporada não é mais eleito como atual.
- Entidade oficial (T2, migration 0052 rodada por Marcelo; esquema
  declarado 0052): período civil podendo
  cruzar o ano, status derivado e arquivamento, nome normalizado único
  e período sem sobreposição impostos no banco, edição e fusão guiada
  de duplicadas com prévia dos vínculos e auditoria, período sugerido
  a partir do ano como ponto de partida editável. Nada é apagado nem
  movido sem prévia humana.
- Atual derivada (T3): a temporada atual sai do período em
  America/Bahia, sem flag manual; quando nenhuma cobre hoje a tela
  declara, e a ausência de sucessora planejada vira aviso na
  Administração.

## 2026-12-26 (Planos de patrocínio)

- Aba Patrocínios com planos Bronze, Prata, Ouro e Diamante
  (migration 0051 aplicada por Marcelo; esquema declarado 0051). Catálogo editável por quem gerencia
  patrocínios: nível de contribuição esperado, cor de identidade e
  contrapartidas do plano, nascendo vazios declarados sem valor
  inventado. Valor esperado em dinheiro restrito ao Financeiro,
  fora da linha pública do plano.
- Empresa vinculada ao plano aderido, com histórico de troca,
  filtro por plano, agrupamento da lista por plano e indicadores
  por plano. Contrapartidas do plano herdadas como checklist da
  empresa, marcando entregue e pendente, sem apagar contrapartida
  própria das contribuições. Verba continua fonte única no
  Financeiro; plano não projeta lançamento.

## 2026-12-26 (Operação Refinamento OR7)

- Fatiamento e consolidação, sem migration (esquema segue 0050), sem
  módulo novo e sem mudar comportamento ou permissão. Arquivos grandes
  separados por responsabilidade com re-export compatível: Membros
  (diretório, painéis, formulário, exportação), Participações (base,
  resumo, editores, painéis), Projetos (ações, detalhe, formulários,
  telas), painéis do CalangoGPT um por aba, store (tabelas, carga,
  provider), graph, cali e members em submódulos puros. Mapa segue um
  componente só, com a base separada: canvas e painéis compartilham o
  mesmo estado.
- Confirmação padronizada: ConfirmModal único em components/ui.tsx,
  ConfirmDeleteModal delega para ele, cópia local de Projetos e os
  dois window.confirm removidos. Download único em lib/download.ts e
  formatação única em lib/format.ts, sem toLocale pt-BR espalhado.
- Dynamic por aba em todos os hubs: Administração, Financeiro, RIC,
  Patrocínios, Projetos, Protótipos, Subsistemas e perfil de membro
  entraram no padrão. First Load medido no build com env dummy caiu
  para 252 kB nessas rotas (Protótipos e Subsistemas de 375 kB,
  Financeiro de 343 kB, Projetos de 334 kB).
- Código morto comprovado removido (10 exports sem uso) e nenhuma
  dependência removida: todas têm uso comprovado por grep, react-dom
  inclusive como runtime do Next. Documentação no estado real:
  esquema 0050, 7 cargos, 63 permissões, 13 hubs e 33 abas, Oficina e
  Ferramentas fundidas. Nova suíte test:or7-consolidacao no CI
  (67 suítes). Relatório final da operação no brief.

## 2026-12-26 (Operação Refinamento OR6)

- Visual e redundância, sem redesign e sem migration (esquema segue
  0050). Amarelo cheio só para ação primária e marca: seleção e
  filtro ativo usam inversão neutra, aviso usa âmbar tingido com
  borda lateral e selo de contagem usa vermelho de atenção. Edo SZ
  só em título de página, seção e identidade; subtítulo pequeno usa
  Barlow Condensed.
- RIC com a lista interna primeiro; botões externos, fluxo e
  formulários Google ficam recolhidos em "Fluxo externo do RIC" e
  os iframes só montam ao abrir. Oficina e Ferramentas fundidas
  numa aba só (situação, responsável, cadastro e edição; link
  antigo ?aba=ferramentas cai nela), sem rotina de bancadas ou
  reservas, que não existem na plataforma. Relatórios só
  exportação, sem contadores que repetiam as abas donas.
- Dashboard enxuto por padrão (Atividade recente e Financeiro
  nascem ocultos, disponíveis em Personalizar) e agenda como
  recorte de cinco datas do Calendário. Selos da sidebar levam ao
  recorte que prometem; seletores de temporada e protótipo só
  aparecem onde filtram (Início e Projetos) ou com seleção ativa.
  Tabela genérica vira cartão no celular, diretório com cabeçalho
  compacto e página sem rolagem horizontal.
- Carteirinha com fontes da marca no PNG, nome inteiro sem corte e
  foto na impressão quando há foto. Aviso de peso do MediaPipe
  (cerca de 14 MB na primeira vez) antes de baixar, nos dois
  envios de foto. Login com mostrar senha, erro associado ao campo
  e contraste revisado. Mascote menos interruptivo: padrão só
  dicas importantes (escolha guardada preservada) e botão recolhido
  sobre modal e durante digitação em formulário.
- Tema claro: decisão de Marcelo pendente (claro de verdade ou
  moldura escura como identidade). Sem redesenho nesta onda; só
  contraste legível nos dois temas. Favoritos e recentes continuam
  removidos. Nova suíte test:or6-visual no CI (66 suítes).

## 2026-12-26 (Operação Refinamento OR5)

- CI completa: todas as suítes `test:*`/`audit:*` do `package.json`
  rodam no `ci.yml`, um passo nomeado por suíte, incluindo as que
  faltavam (`test:cad-tree`, `test:mapa-presets`, `test:integracao`,
  `test:cali-transparencia`, `test:performance`, `audit:permissions`
  e as do refinamento). Os passos sem nome no fim do workflow antigo
  ganharam nome e grupo; nenhum check mascara erro, exceto o
  `npm audit` report-only já documentado.
- Teste-guarda `test:ci-cobertura` falha se uma suíte nova ficar fora
  do `ci.yml`, rodar duas vezes, perder o nome do passo ou mascarar
  erro. Allowlist vazia de propósito: só entra script que exige
  Postgres ou ambiente indisponível na CI, com justificativa escrita.
- `audit:permissions` virou check de verdade: falha quando a matriz
  diverge de `supabase/baseline/PERMISSOES.md` ou quebra regra
  estrutural (permissão fora do tipo, duplicada, morta ou sem cargo
  fora do selo técnico). Regenerar o inventário é explícito:
  `npm run audit:permissions -- --write`.
- Postgres descartável na CI: job próprio roda as oito provas
  `test:pg-*` (cerca H3, cargos, fotos, provas, financeiro, leitura
  sensível, números e orçamento do CalangoGPT), que aplicam baseline
  e migrations num Postgres real via PGlite pinado, instalado só no
  job com `--no-save`, fora das dependências e do lockfile. Limites
  declarados no workflow: extensão `vector` substituída, uma conexão
  só e PGlite não é o Supabase real.
- Onze suítes afirmavam `SCHEMA_MIGRATION = '0048'` já com o esquema
  declarado em 0050 e falhavam antes desta onda; literais atualizados
  para 0050, sem mudar a constante.
- Sem migration, sem módulo novo e sem tocar em permissão. O
  `ci.yml` novo entra no GitHub pela web, por Marcelo: a integração
  de publicação não empurra `.github/workflows/`.

## 2026-12-26 (Operação Refinamento OR4)

- CalangoGPT com contagem oficial única: migration 0050 cria
  reservas de uso do provedor no banco. Limite diário e orçamento
  mensal global da equipe são conferidos e reservados numa RPC
  atômica antes de qualquer gasto, sem check-then-act estourável
  por concorrência e sem expor registro de outra pessoa: o status
  devolve só agregados. Cliente sem contagem própria, mensagem
  local sem consumir cota do provedor e pipeline único de pergunta
  entre conversa completa e painel Perguntar. Sem a 0050 ou sem
  `SUPABASE_SERVICE_ROLE_KEY` no servidor, o provedor bloqueia
  declarado e o modo local segue. Nenhum provedor pago habilitado.
- Desempenho: recarga escopada por coleção após escrita no lugar da
  carga completa, fases da carga inicial em paralelo respeitando
  geração, dono da sessão e estado parcial ou erro por coleção,
  servidor do CalangoGPT lendo só as tabelas das ferramentas
  pedidas, status sob demanda no launcher, contexto memoizado,
  colunas nomeadas nas consultas largas e mascote com `sizes` em
  todos os usos.

## 2026-12-26 (Operação Refinamento OR3)

- Verdade dos números: fim do teto silencioso de 500 sem ordem.
  Carga inicial, coleções preguiçosas, fluxo operacional, logs de
  acesso sensível e ferramentas do CalangoGPT no servidor leem
  paginado por range com ordem estável e contagem exata, até
  esgotar ou bater no teto de segurança de 5000 com estado parcial
  declarado na interface, com quantos estão em tela e quantos
  existem. Erro de leitura por coleção é aviso distinto de vazio,
  com nova tentativa; falha ao ler perfil ou cargos não vira
  aguardando aprovação.
- Fonte financeira única: agregado da RPC `finance_dashboard` na
  carga inicial alimenta Financeiro, Início, Relatórios e
  CalangoGPT local e do servidor. Migration 0049 aditiva amplia a
  RPC com anos com lançamento e totais do detalhe somados no
  servidor, mais índices da paginação. Anos do Financeiro vêm do
  agregado, troca de ano não mostra dado anterior sob rótulo novo,
  zero financeiro do CalangoGPT para quem só tem agregado acabou:
  agregado real ou indisponível declarado, erro da RPC nunca vira
  zero.
- Exportação de membros por competição filtra pelos participantes
  da etapa (`competition_participants`, 0045), com vazio declarado,
  bloqueio se a lista de participantes falhar ou vier parcial e
  auditoria com competição e quantidade. Quem não vai não entra,
  nem com campo sensível.
- Esquema declarado continua 0048 até a 0049 rodar em produção,
  antes do deploy do código.

## 2026-12-26 (Operação Refinamento OR1 e OR2)

- OR1: escalação na exportação de membros fechada, com permissão
  recalculada pelo escopo atual e seletor travado na ficha própria;
  carga com geração e dono, resposta obsoleta descartada e limpeza
  síncrona na troca de conta e no logout; CSV único com antifórmula
  nas quatro exportações; `next` validado e preservado em
  middleware, login, callback e sessão caída; datas civis em
  America/Bahia sem deslocar dia nem empurrar vencimento; texto de
  saúde corrigido para obrigatório; descrição honesta da Oficina;
  documentação de deploy e índices atualizados; contraste corrigido
  e drawers com trap de foco; re-exports fora, Competições com
  First Load de 393 kB para 245 kB; `clsx`, `tailwind-merge` e
  fonte duplicada removidos.
- OR2, migration 0048: fim da carga coletiva de sensíveis ao abrir
  Equipe; leitura de documentos, saúde e emergência só por alvo e
  categoria pela RPC auditada, fora do estado global; select direto
  nas tabelas sensíveis revogado; exportação institucional sem
  campo sensível liberada à Vice, sensível continua só Capitania ou
  ficha própria; diretório sem e-mail de login nem telefone legado;
  colunas legadas de patrocinador migradas, anuladas e travadas.
  Recorte do Gerente mantido, decisão pendente registrada.
- Esquema declarado continua 0047 até a 0048 rodar em produção,
  antes do deploy do código.

## 2026-12-26 (Navegação sem recentes e favoritos)

- Lista de Recentes, botão Limpar, seção de Favoritos e estrelas
  de favoritar removidos da navegação lateral, no desktop e no
  drawer mobile. Grupos Dia a dia, Carro e Gestão e busca Ctrl+K
  continuam como estavam.
- Estado e persistência das duas funções removidos. Preferência
  antiga salva com esses campos é lida sem quebrar a abertura e
  regravada só com recolhido e grupos fechados.
- Sem migration.

## 2026-12-26 (Competições enxuta, CE1 a CE5)

- CE1: faixa de indicadores sai da aba Competições e as contagens
  vão para os títulos dos grupos; destaque da próxima etapa só com
  pendência com prazo e status com intenção; colunas Participantes
  e Status e o Link direto por linha saem, link direto fica no
  painel da etapa.
- CE2: painel de conquistas vira resumo de uma linha antes das
  conquistas por tipo; bloco História para patrocínio sai, botão
  fica no cabeçalho; linha de provas sai da linha do tempo;
  evolução por prova recolhe fechada; reconciliação de fontes é
  absorvida pela fila de completude, com botão Ligar fonte no item
  e sem sobrescrever cadastro manual. Sem data e status divergente
  da data também viram pendência da fila.
- CE3: painel da etapa com âncoras Box, Resultado, Premiações e
  Participantes; participantes recolhidos com formulário atrás de
  botão; gráficos recolhidos sem dado importado; botão do resultado
  ao vivo junto do título da grade das sete, sem resumo duplicado.
- CE4: Comparar carros muda para Protótipos, recolhido.
- CE5: textos só com critério, Cadastrar histórico antigo recolhido
  em Mais ações quando a fila de completude está curta e estado
  vazio da próxima etapa em uma linha.
- Sem migration, sem tocar em cadastro ou permissão. Conquistas por
  tipo, catálogo das sete, ausência declarada, registros
  preservados, fila acionável, resultado ao vivo, checklist por
  tempo, fonte sem sobrescrever e URL direta intactos.

## 2026-12-26 (Financeiro restrito e dashboard da equipe)

- Lançamentos individuais exclusivos de Capitania, Vice-capitania
  e liderança do núcleo Financeiro, Compras e Logística. Gerente
  de Gestão não entra pelo cargo, Orientador perde o acesso que
  tinha, membro do núcleo sem liderança perde o CRUD do núcleo
  inteiro e o selo técnico continua sem abrir financeiro.
- Para os demais, a aba Financeiro vira dashboard só de leitura:
  saldo atual em caixa, meta de captação do mês com progresso,
  despesas da semana, contas a pagar agregadas com vencimento
  próximo sem credor e gastos por subsistema acumulados durante
  o ano, com recorte por ano. O servidor manda: RLS fecha a
  tabela e a RPC `finance_dashboard` devolve só números, sem
  descrição, categoria ou credor. CalangoGPT, exportação e busca
  seguem o mesmo corte.
- Meta de captação editável por quem tem acesso completo, com
  histórico de troca visível só para esse grupo.
- Migration 0047 aditiva, baseline anexada, provada em Postgres
  descartável. `SCHEMA_MIGRATION` continua 0046 até Marcelo rodar
  a 0047.

## 2026-12-26 (Patrocínios na Gestão)

- Nova aba Patrocínios no grupo Gestão, com todos os patrocínios e
  em que pé estão: ativo, em negociação, não renovou, encerrado e
  recusado, com histórico de mudança de status, período, renovação,
  contato restrito e o que cada empresa patrocinou por tipo
  (financeiro, materiais, licenças, mentoria, serviços,
  equipamentos ou outro), com descrição, valor estimado do apoio
  não financeiro e contrapartidas prometidas e entregues.
- Fonte única: contribuição financeira confirmada ou recebida
  projeta a verba em Financeiro › Patrocínios e nos lançamentos,
  sem escrever nos dois. Pipeline em negociação fica fora do saldo.
  Lançamento antigo de patrocínio sem vínculo é preservado como
  legado e contado uma vez; casamento inequívoco na migração liga o
  lançamento existente em vez de duplicar.
- Leitura da equipe no relacionamento; contato restrito a quem
  gerencia patrocínio, ao núcleo Patrocínios e Parcerias ou ao
  Financeiro; valor financeiro só com acesso ao Financeiro na tela.
  Escrita cercada pela H3. CalangoGPT cita status, tipo e
  contrapartida, sem contato e sem valor para quem não tem
  Financeiro.
- Migration 0046 aditiva, baseline anexada, aplicada por Marcelo
  em 2026-12-26. `SCHEMA_MIGRATION` em 0046.

## 2026-12-26 (Mapa MP1 + MP2)

- MP1, cada porta entrega o recorte que promete: indicador
  Bloqueadas de Subsistemas abre o Mapa já filtrado naquele
  subsistema, com a lista coerente com o número. A aba abre nas
  perguntas prontas, com a resposta em lista primeiro e o desenho
  depois como apoio, recortado no protótipo atual só com espera e
  bloqueio. Estrutura óbvia só se pedir. Ver tudo sai da barra e
  fica no menu secundário, nunca é a tela inicial. Vocabulário da
  equipe alinhado entre aba, navegação, dashboard e CalangoGPT, e
  o selo da aba passa a completo, igual ao da navegação. O toggle
  de dica do Mapa é absorvido na preferência geral do mascote.
- MP2, resumo embutido onde se decide: bloco Travando / travado
  por em lista na página do subsistema e no legado do protótipo,
  do mesmo motor do Mapa, sem desenho novo, com link para a cadeia
  completa. Ver no mapa sai das linhas de tarefa, documento e
  validação e fica no detalhe do registro; permanece em
  subsistema, compra, estoque e protótipo; projeto só no detalhe;
  competição só em etapa futura, no detalhe. Exportações, salvar
  visualização e arrastar para conectar vão para o menu
  secundário. Sequência que não pode atrasar, impacto e simulação
  ganham leitura em frase quando já existem dados.
- Sem migration: nenhuma tabela nova foi necessária.
  SCHEMA_MIGRATION segue 0045.

## 2026-12-26 (Loading da marca)

- Tela de abertura com o logotipo oficial da CalangoTec Baja
  protagonista sobre preto, faixa de competição, aviso
  "Carregando" estilizado com pontos animados e barra
  indeterminada amarela. Mesmo padrão, em painel compacto, na
  troca de aba, na espera de dados do hub, nos fallbacks de rota
  e no visualizador 3D; espera curta dentro de cartão usa aviso
  compacto com selo do logotipo. Animação leve, desligada com
  movimento reduzido.

## 2026-12-26 (Protótipos e Competições) - Revisão R3 + R4

- R3, navegação e leitura: URL direta de carro
  (`/prototipos?carro=id`) e etapa (`/competicoes?etapa=id`), com
  links cruzados entre painel da etapa, legado do carro e linha do
  tempo. Âncoras de capa, especificações, galeria, competições e
  evolução no painel do carro. Linha do tempo com capa de cada
  carro. Filtros de carro por busca, temporada e status; filtros de
  etapa por busca, ano, Nacional ou Regional e carro. Carro da
  temporada atual e próxima etapa em destaque. Lista de carros em
  cartões com capa protagonista e tabela densa como alternativa.
- R4, história utilizável: completude do legado como fila única de
  pendências acionáveis com link direto para corrigir, comparação
  entre dois carros, exportação imprimível para patrocínio só com
  história esportiva, ficha e fontes, evolução da mesma prova
  entre etapas, participantes da etapa com função exercida e modo
  de resultado ao vivo no celular do box, com registro rápido por
  prova, geral separada e faltantes declaradas.
- CalangoGPT cita participantes e função na etapa, sem observação
  interna, com a mesma permissão da aba.
- Conquistas por prova em tabelas separadas por tipo de competição
  cadastrado, Etapa Nordeste, Nacional e outros tipos com tabela
  própria, em Competições e no legado do carro. Cada tabela calcula
  melhor geral e melhor de cada prova só do grupo dela, com
  competição do recorde, pódios e participações.
- Migration 0045 aditiva, baseline anexada. `SCHEMA_MIGRATION`
  continua 0044 até Marcelo rodar a 0045.

## 2026-12-26 (Protótipos e Competições) - Revisão R1 + R2

- R1, ordem e repetição: o legado da equipe ganhou casa única em
  Competições, depois da lista de etapas; Protótipos mostra resumo
  de uma linha com link. Indicadores das duas abas sem repetir
  melhor colocação geral e premiações do painel de conquistas.
  Fonte oficial uma vez no painel da etapa, com a fonte própria da
  participação junto da colocação geral quando difere. Checklist
  de box abre o painel em etapa futura ou em andamento e fica
  recolhido no fim em etapa passada. Gráficos do subsistema junto
  das sete provas, fora de Premiações. Reconciliação de fontes só
  aparece com pendência. Selo de Competições alinhado ao completo
  da navegação.
- R2, correções e cadastro único: indicador combinado de status
  filtra o conjunto inteiro que o número soma. Extensão do arquivo
  da capa coerente com os bytes, PNG transparente grava em caminho
  .png. Remoção de foto da galeria e de item de box em dois
  passos, e item concluído mostra quem concluiu e quando. Barra
  de medida só compara a mesma prova na mesma unidade, contra o
  maior valor cadastrado dela. Um caminho só para cadastrar as
  sete provas: o botão do painel abre o editor de participação já
  na seção das provas. Textos de ajuda e de permissão enxutos, sem
  nome técnico de permissão na tela.
- Sem migration: `SCHEMA_MIGRATION` continua 0044.

## 2026-12-25 (Protótipos) - Slogan no subtítulo

- Subtítulo da aba Protótipos trocado de "[DEMO] é fictício." para
  "Construir um Baja é nosso evento canônico", a pedido de Marcelo.
  A marcação [DEMO] nos registros e nos avisos de ambiente demo
  continua onde protege a leitura de dado fictício.

## 2026-12-25 (Sete provas) - Catálogo fixo e colocação por prova

- As provas da competição são o catálogo fixo definido por Marcelo,
  nesta ordem: Aceleração, Velocidade máxima, Tração,
  Manobrabilidade, Suspensão, Super Prime e Enduro. Cada uma tem
  colocação, pontos e medida próprios por participação.
- Ao registrar participação, no cadastro guiado de histórico e no
  painel da etapa, as sete provas aparecem prontas para preencher,
  sem prova solta digitada. Linha vazia não cria registro.
- Colocação geral da competição destacada e separada das provas no
  formulário, no painel da etapa, no histórico do protótipo e no
  legado. Protótipo e legado mostram a melhor colocação geral e a
  melhor de cada prova, com painel de conquistas por prova.
- Cadastro manual anterior preservado: nome equivalente migra para
  a chave e o nome canônico sem duplicar; duplicado equivalente e
  registro fora do catálogo, como Projeto, ficam visíveis como
  outros registros preservados, sem apagamento automático.
- CalangoGPT cita colocação geral separada, colocação por prova na
  ordem do catálogo e a melhor colocação de cada prova.
- Migration 0044 aditiva, baseline anexada. `SCHEMA_MIGRATION`
  continua 0043 até Marcelo rodar a 0044.

## 2026-12-25 (PT2 restante + CP3) - Legado sobre o cadastro manual

- Sem duplicar competição ou protótipo já cadastrado: reconciliação
  de fontes oficiais 2018 a 2025 só preenche fonte vazia, com 2018
  fora do ar e Nordeste 2025 sem link declarados como pendência.
- Página de legado do protótipo com capa transparente sobre painel
  escuro, especificações mínimas, competições, posições, premiações,
  resultados por prova e galeria com fotos do carro e dos troféus.
- Linha do tempo desde 2017 e painel de conquistas calculados do
  cadastro, sem número inventado. Checklist de box reutilizável por
  evento, com modelo de testes e manutenção e cópia do evento
  anterior sem duplicar.
- Gráficos do subsistema como resultado por prova com valor e
  unidade, importação guiada com prévia; extração logada continua
  pendência declarada. Manuais de motor e CVT ganham fluxo de subir
  o arquivo extraído para o bucket privado e ligar ao documento.
  Destinos restantes da biblioteca ficam como pendência registrável
  com link de acervo. Cronograma e disponibilidade entram por
  importação guiada para tarefas e calendário, com revisão humana.
- CalangoGPT cita participação, colocação, prova, premiação, fonte
  e checklist cadastrados, com a mesma permissão da aba.
- Migration 0043 aditiva, baseline anexada. `SCHEMA_MIGRATION`
  continua 0042 até Marcelo rodar a 0043.

## 2026-12-25 (PT1) - Acervo de Powertrain e modelo comum de subsistema

- Página comum dos sete subsistemas com oito blocos fixos:
  apresentação, ficha técnica ou de processo, documentos e manuais,
  biblioteca, fornecedores, projetos e tarefas, estoque e
  regulamento, com bloco opcional de testes e indicadores. Gerente é
  dono da página, líder mantém, leitura livre e escrita cercada pela
  H3. Gestão ganha página de processo por núcleo, com área fechada em
  Financeiro e Recursos Humanos e sem ficha de pessoa no RH.
- Powertrain valida o modelo com o acervo do site antigo:
  apresentação reescrita, ficha dos sete componentes com pendência
  declarada e nada como especificação oficial sem confirmação do
  gerente, manuais ligados (cardan público, motor e CVT como acervo
  com login até extração), biblioteca pesquisável com 73 títulos e
  20 destinos de arquivo transcritos, livro comercial só como
  referência, fornecedores da página Lojas e link de acervo.
- Migration 0042 abre `external_url` em documentos e artigos, liga
  fornecedor a subsistema com site, semeia o regulamento oficial
  emenda 06/2025 como documento e os fornecedores de Powertrain.
  Fornecedor cadastrado aparece como sugestão nas compras. Artigo
  publicado alimenta a base do CalangoGPT com citação; rascunho fica
  fora. `SCHEMA_MIGRATION` continua 0041 até Marcelo rodar a 0042.

## 2026-12-25 (PNG transparente) - Alfa original mantido no upload

- PNG que já vem com fundo transparente mantém a transparência na
  capa do protótipo, na foto de premiação e na foto de perfil, sem
  gerar fundo branco e sem rodar remoção de fundo. Causa do defeito:
  a variante original sempre preenchia branco antes de desenhar e,
  com a remoção desligada ou falhando, era ela a gravada. Agora uma
  sonda mede o alfa decodificado (`alphaStats` em
  `lib/profile-photo.ts`); transparência real codifica direto em
  WebP com alfa ou PNG de reserva, a tela declara "fundo
  transparente original mantido" e a alternância não volta para
  fundo branco. Prova com PNG sintético transparente atravessando o
  pipeline em `test:foto-perfil` e `test:prototipos`: canto com
  alfa 0 e assunto opaco na saída, remoção ligada e desligada.

## 2026-12-25 (capa do protótipo) - Correção de policy e fundo transparente

- Defeito ao vivo: Capitania com selo de administrador recebia
  "Sem permissão para gravar esta foto com o seu cargo" ao salvar a
  capa. Causa provada em Postgres descartável: nas policies da
  0039, dentro do EXISTS, `name` solto resolvia para
  `prototypes.name` (e `competitions.name` no bucket de
  premiações), então a comparação era id contra a primeira pasta
  do nome do carro e recusava todo mundo. Migration 0041 qualifica
  `objects.name` nos oito usos dos dois buckets, mesma regra e
  mesma matriz; baseline anexada, prova em
  `scripts/fotos-policies-pg.mjs` com Capitania gravando,
  sobrescrevendo e apagando capa e foto de premiação, e Membro
  continuando recusado. `SCHEMA_MIGRATION` segue 0040 até Marcelo
  rodar a 0041.
- Fundo transparente na foto do protótipo, como na foto de perfil:
  capa remove o fundo por padrão, fundo uniforme pelo algoritmo
  clássico ancorado na cor do fundo em resolução cheia, fundo
  movimentado pela segmentação geral DeepLab v3 local no navegador
  (classes de veículo e pessoa), foto nunca sai do aparelho.
  Prévia quadriculada com alternância transparente e original,
  falha declarada com tentar de novo ou manter o original, capa
  exibida sobre fundo escuro. Foto de premiação nasce com fundo
  original e a mesma caixa disponível, porque troféu e certificado
  não são classe do modelo. Limite declarado: modelo de 257 px
  pode errar borda fina da gaiola e do pneu em fundo movimentado.

## 2026-12-25 (CP1+CP2 banco) - Participação, resultados e premiações

- Migrations 0039 e 0040 (ainda não aplicadas em produção;
  `SCHEMA_MIGRATION` segue 0038): participação competição × protótipo
  muitos-para-muitos com número do carro, categoria, colocação geral,
  pontuação oficial e total de equipes ("5º de 32"); foto de capa do
  protótipo em bucket privado novo `prototipos` com escrita só no
  prefixo do próprio carro; resultados por prova e premiações
  pendurados na participação, foto da premiação no bucket
  `competicoes` em prefixo reservado. Sem permissão nova: leitura
  `competitions.view` ou `prototypes.view`, escrita
  `competitions.manage` e capa `prototypes.manage`, fora da cerca H3
  como competições e protótipos já eram.
- Lógica pura em `lib/prototypes.ts` com suíte `test:prototipos`:
  ordenação dos protótipos (temporada mais recente primeiro, sem
  temporada por último), leitura de resultado, indicadores de
  conquista sem zero inventado, sugestões de prova e de protótipo,
  coerência do cadastro e convenções de caminho do Storage.
- Baseline anexada até a 0040, `audit:baseline` com zero divergência.
  Interface das abas é frente separada; nada foi aplicado em produção
  nem publicado.

## 2026-12-25 (cargo único) - Um cargo por pessoa e núcleo principal de Gestão

- Cada pessoa tem apenas um cargo. A ficha troca os checkboxes por
  seleção única, organograma, cartão, perfil, busca, saudação e
  preset do dashboard mostram só o maior cargo, com selo de
  Administrador e função Piloto somados como selo e função. Na
  transição, cargos acumulados legados não somam permissões: vale só
  o maior cargo pelo rank, com pendência declarada até salvar a
  etapa Equipe.
- Pessoa do subsistema Gestão que não é Gerente, Capitania ou
  Vice-capitania precisa selecionar um núcleo principal entre os
  seis, na ficha, na solicitação de cargo e na aprovação de cadastro.
  Gerente, Capitania e Vice-capitania são isentos. Quem já está em
  Gestão sem núcleo principal fica com pendência declarada na ficha,
  no perfil e na completude, sem travar o acesso inteiro; ao salvar
  a etapa Equipe, a seleção passa a ser exigida.
- Interface pronta para a migration 0038 da frente de banco: o store
  envia `p_nucleo_id` no fim de `approve_registration`,
  `assign_member_roles_subsystems` e `request_role_change`. Sem a
  0038 neste ambiente, a alteração é recusada com declaração e nada
  é gravado, sem fingir sucesso.
- CSV de importação recusa a linha com mais de um cargo, declarando
  o motivo, e ganha a coluna `nucleo_principal` com o nome exato de
  um dos seis núcleos, obrigatória para Gestão não isenta. Demo com
  um cargo por pessoa e núcleo principal nas pessoas de Gestão.

## 2026-12-25 (ficha e cargo) - Navegação livre nas etapas e solicitação de cargo

- Ficha de membro: qualquer etapa clicável direto, sem passar por
  Continuar. Etapa editada e inválida declara o erro e não perde o
  digitado; etapa editada e válida salva ao sair em qualquer direção;
  Revisão acessível a qualquer momento com as pendências de cada
  etapa editável e caminho para corrigir.
- Migration 0037 (ainda não aplicada em produção;
  `SCHEMA_MIGRATION` segue 0036): administrador ativo edita o
  próprio cargo e outros diretamente, com auditoria. Quem não é
  administrador e não tem autoridade direta H2 solicita a mudança
  na ficha, com justificativa, e aguarda um administrador autorizar
  na Administração. Fila com aprovação, recusa com nota,
  cancelamento pelo solicitante, notificações e proteções de último
  Capitania, Vice, aprovador, gestor e selo valendo também para o
  administrador. A concessão direta de Capitania, Vice e Gerente
  continua como na H2.

## 2026-12-25 (H3 banco) - Cerca de escrita por subsistema e núcleo, em modo aviso

- Migrations 0035/0036 (ainda não aplicadas em produção;
  `SCHEMA_MIGRATION` segue 0034): cerca de escrita da hierarquia
  entra em modo aviso — escrita fora do escopo é permitida e
  registrada em `scope_fence_warnings` para conferência da Capitania
  e da Vice-capitania. A chave `scope_fence_settings.mode` liga a
  trava dura depois, sem nova migration, só pela Capitania com o
  selo técnico e com auditoria.
- Gatilhos em 34 tabelas (projetos, tarefas, compras, financeiro,
  estoque, oficina, engenharia, qualidade, membros, patrocínios,
  comunicados, calendário, conhecimento e seletivos), função de
  escopo reutilizável e políticas de escrita dos núcleos de Gestão
  nas áreas deles, sem afrouxar dado sensível. Exceções: dependência
  entre subsistemas, tarefa atribuída, compra ligada, emergência
  (não conformidade crítica), próprio registro e movimentação de
  estoque. Desenho, áreas fora e limites em `docs/CERCA-H3.md`.
- Prova em Postgres descartável (PGlite): baseline + 0035/0036 e 47
  verificações por cargo, subsistema e núcleo
  (`scripts/cerca-h3-pg.mjs`); teste estático em
  `scripts/test-cerca-h3.mjs`.

## 2026-12-25 (slogan) - Novo slogan da plataforma

- Slogan trocado por decisão de Marcelo: sai "Sete times. Um carro.
  Uma plataforma.", entra "Toda equipe tem uma história. A nossa tem
  um verso." em sidebar, login, cadastro, carteirinha, mapa,
  CalangoGPT, manifest PWA, metadados e documentação.

## 2026-12-25 (foto) - Fundo branco removido de verdade e mais detalhe

- Correção do teste ao vivo em que a foto continuou com fundo branco.
  Duas causas: a CSP bloqueava o script do loader WASM do MediaPipe
  em produção (script-src sem o CDN), forçando sempre o algoritmo
  clássico; e o clássico semeava toda a borda como fundo, vazando
  pelo degrade da pessoa encostada na borda até apagar a pessoa, o
  que fazia a guarda manter o original. CSP liberada para o loader
  de versão fixada e clássico ancorado na cor do fundo estimada dos
  cantos, com teste sintético de fundo branco e ombros na borda.
- Falha de remoção agora é declarada na tela com Tentar remover de
  novo ou Manter fundo original, e foto já gravada com fundo pode
  ser reprocessada sem reenviar pelo botão Remover fundo da foto
  atual.
- Otimização preservando mais detalhe: saída de 512 para 768 pixels,
  qualidade WebP inicial de 0,85 para 0,92 e teto gravado de 160 KB
  para 224 KB, descendo só se estourar.

## 2026-12-25 (perfil) - Cabeçalho reorganizado e foto sem fundo

- Cabeçalho do perfil de membro reorganizado: foto grande em destaque
  à esquerda, identidade ao lado e ações em faixa própria embaixo, sem
  coluna estreita nem vazio à direita. Cartão do diretório e
  carteirinha com foto maior.
- Upload de foto remove o fundo no navegador (segmentação de pessoa
  MediaPipe local, modelo baixado sob demanda e em cache; algoritmo
  clássico de reserva), gravando WebP com transparência. Prévia
  quadriculada com alternar transparente/original e opção de manter o
  fundo. A foto nunca é enviada para terceiro.

## 2026-12-25 (fonte) - Título Edo sem partir palavra

- Correção dos prints de homologação: título em Edo nunca quebra no
  meio da palavra (overflow-wrap, word-break e hyphens normais na
  classe de título, sem break-words nos 63 pontos). Marca da sidebar
  em uma linha no tamanho que cabe, login e cadastro com tamanho
  responsivo, nome em cartão, perfil, organograma, revisão e
  carteirinha quebrando só entre palavras, com clamp onde o espaço
  é estreito. Teste de acessibilidade trava a regressão.

## 2026-12-25 (fonte) - Títulos em Edo SZ

- Fonte de títulos trocada de Barlow Condensed para Edo SZ (Vic Fieger,
  brush, licença gratuita para uso pessoal e comercial registrada em
  `public/fonts/EDO-SZ-LICENSE.txt`), self-hosted em woff2 de 17 KB via
  `next/font/local`, sem CDN. Entra em títulos de página, seções, modais,
  marca, login, saudação do dashboard e carteirinha, sem caixa alta
  forçada. Números, tabelas, formulários, botões e texto corrido seguem
  em Barlow Condensed e Inter, por leitura rápida. Acentos do português
  conferidos no arquivo da fonte.

## 2026-12-25 (foto) - Foto de perfil até 10 MB com otimização

- Entrada de arquivo até 10 MB (antes 600 KB gravados como veio).
  O navegador otimiza antes de gravar (`lib/profile-photo.ts`):
  orientação do EXIF, recorte quadrado central, 320x320, WebP com
  qualidade ajustada até caber em 120 KB gravados, fallback JPEG.
  O que viaja no diretório fica menor que o limite antigo. Prévia do
  recorte, botão Remover, erro claro para não imagem ou acima do
  limite. URL externa e limpar foto seguem como estavam. Storage
  continua F3, com bucket, policies e migração das fotos atuais.

## 2026-12-25 (ficha) - Curso, documentos e saúde obrigatórios (migration 0032)

- Lógica pura em `lib/members.ts`: `MEMBER_COURSES` com os 8 cursos do
  CIMATEC (nomes exatos do CimaTetris), validação/canonização de curso,
  modelo de identidade (`novo` espelha RG no CPF, órgão vazio vira
  `CIN` e segue editável, UF editável e obrigatória porque não deriva
  do CPF), inferência de modelo só com RG gravado igual ao CPF,
  documentos obrigatórios e saúde emergencial sem "prefiro não
  informar" (`Não sei`/`Não sabe` contam). Cobrança por categoria:
  quem edita terceiro sem permissão de edição da categoria não é
  barrado por ela.
- Completude com 8 itens (essencial + curso + documentos + saúde),
  documentos/saúde como item genérico único; view do diretório só com
  booleanos agregados e categorias genéricas, sem valor sensível.
- Migration 0032 aditiva: `identity_model` nullable com check
  novo/antigo, sem backfill e sem NOT NULL; curso sem check no banco
  para não quebrar perfil legado (lista imposta no select/CSV/
  completude). Sem a migration, o store regrava sem a coluna e avisa.
- CSV: curso validado contra a lista (variação de caixa/acento
  canonizada; arquivo antigo sem curso/modelo continua importando),
  coluna opcional `modelo_identidade`, exportação sensível com modelo
  de identidade e data de nascimento.

## 2026-12-25 (madrugada, ficha) - Preenchimento sem medo F1+F2 (migration 0031)

- F1: limpar campo institucional grava null; apagar contato de
  emergência remove de verdade e contatos adicionais ganham CRUD na aba
  Emergência do perfil; curso e competências fora da permissão de dados
  pessoais; erros traduzidos sem inglês cru; abas restritas escondidas;
  falha parcial declara o que gravou e o que falta sem duplicar membro;
  Editar terceiro não carrega nem audita categoria sem necessidade e o
  formulário só grava categoria carregada ou editada na sessão.
- F2: ordem nova Você, Documentos, Saúde, Emergência, Equipe, Revisão;
  salvar por etapa no servidor com retomada; validação ao sair do campo;
  Revisão só com o que mudou e link por bloco; convite em 2 campos num
  lugar só; completude só do essencial (telefone, emergência, cargo,
  subsistema, ingresso) com botão para a pendência, sem pressionar
  CPF/RG; onboarding pós-aprovação com notificação e dica do assistente;
  autocadastro sem promessa de confirmação de e-mail.
- Migration 0031: view de completude do diretório espelha a conta só do
  essencial. Aditiva, só substitui a view.

## 2026-12-25 (madrugada, segurança) - Escritas seguras no cliente, CalangoGPT e mapa

- Falso sucesso sob RLS fechado: `updateRecord`, `removeRecord` e a
  atualização de perfil no store passam a usar `.select('id')` e exigir
  exatamente 1 linha afetada no modo Supabase. Zero linhas vira erro
  claro em português, sem aplicar estado local e sem toast de sucesso
  de quem chamou. Patch vazio e perfil só com cargo/subsistema são
  recusas explícitas declaradas, não sucesso com zero linhas; nenhum
  fluxo legítimo dependia disso. Mesmo padrão nas escritas diretas:
  unidade do CAD (`saveUnit`), remoção de associação CAD, política de
  privacidade e server actions (concluir tarefa e apoio do RIC).
  Lógica pura em `lib/escritas-seguras.ts`.
- Reindexação do conhecimento do CalangoGPT nunca apaga antes de
  inserir: os trechos novos entram e são confirmados primeiro, só
  então os antigos substituídos saem. Falha em inserção não remove
  nada, mantém o retrato anterior utilizável e declara parcial; falha
  em remoção declara o duplicado temporário. A reindexação automática
  ao abrir a aba segue a mesma ordem e não degrada a base se falhar.
- Mapa de dependências sem segunda escrita de `tasks.depends_on_ids`
  por snapshot no Supabase: o trigger `sync_task_dependency_membership`
  (0010) é a fonte, e o store só espelha a membresia na memória da
  tela (demo inclusive). Excluir dependência só segue se a primeira
  escrita confirmar, com erro claro e modal aberto se falhar.
- Prévia do CalangoGPT presa em confirmada tem recuperação segura:
  confirmar de novo nunca reexecuta. Recente (menos de 2 minutos)
  responde aguardar; antiga reconcilia pela evidência (targetId do
  resultado intermediário gravado antes do fechamento, alvo já com os
  valores da prévia ou criação única depois do claim com os campos
  exatos) e só fecha como executada com evidência única. Sem
  evidência, estado indeterminado declarado com caminho manual, sem
  duplicar. Claim, allowlist, hash e permissão intactos, sem
  migration nova. A conversa lista as confirmações aguardando
  fechamento com botão de conferir estado sem reexecutar. Prévia que
  falhou ao gravar não abre como confirmável: erro claro e sem botão
  de confirmar morto.
- Exclusões imediatas ganharam confirmação nomeando o registro e o
  que apaga junto: comunicado, evento, conversa do CalangoGPT (com
  todas as mensagens), memória, rascunho, visão salva de equipe e
  associação CAD (só o vínculo). O modal genérico do SimpleCrud nomeia
  o registro quando possível e declara as cascatas conhecidas.
- Limpar campo manda null explícito onde o banco aceita: descrição e
  líder de subsistema, responsável de ferramenta fora de uso (ou em
  uso sem responsável informado). Lembrete reaberto limpa `done_at`.
- Testes: `npm run test:escritas-seguras`
  (`scripts/test-escritas-seguras.mjs`), registrado no CI. Sem
  migration nesta frente e sem ampliar permissão.

## 2026-12-25 (madrugada, segurança) - Integração operacional, estoque e tarefas travados no banco

- Migration 0030 (`0030_integracao_travas.sql`, anexada à baseline):
  compra ligada a necessidade e lançamento financeiro ligado não são
  excluídos fora das RPCs do fluxo (flag `app.op_rpc`); campos
  estruturais da compra ligada congelam após a aprovação e o
  financeiro ligado não muda valor, status nem tipo fora da RPC.
  Compra avulsa nasce solicitada e segue máquina de estados por
  trigger, com o status novo cancelada. Recebimento exige quantidade
  pedida com teto sempre aplicado, item igual ao da compra ou da
  necessidade e unidade igual à da necessidade; reserva exige o mesmo
  item e a mesma unidade. `delete_task` (tasks.manage) recusa com
  necessidade ativa, reserva ativa ou compra aberta ligada, nomeando
  o impedimento. `delete_inventory_item` recusa com saldo, reserva
  ativa, recebimento ou compra e necessidade abertas ligadas; item de
  teste limpo continua excluível. `inventory_move` recusa o tipo
  reserva e aceita chave de idempotência opcional, em assinatura
  única de 5 argumentos com defaults (a antiga de 4 sai para o
  PostgREST não ficar ambíguo; chamadores antigos por nome seguem
  funcionando). `op_cancel_purchase` cancela compra aprovada ou
  comprada sem recebimento, estorna o financeiro ligado, recalcula a
  necessidade e grava histórico. Concluir tarefa com necessidade de
  material pendente é recusado, dependência é avaliada pela união do
  array antigo com o novo e o carimbo de conclusão é sempre do
  servidor. Item de estoque nasce com saldo zero e ferramenta fora
  de uso limpa o responsável.
- Cliente sem fallback inseguro: excluir tarefa no Supabase só pela
  RPC `delete_task`, com contagens de necessidades, reservas e
  compras ligadas no modal; sem a RPC, recusa declarando a migration
  0030. Cancelar compra com confirmação no painel operacional e em
  Compras, pela RPC. Compra ligada sem editar nem excluir genérico e
  financeiro ligado sem editar nem excluir genérico, com o caminho
  declarado na tela. Status da compra avulsa só oferece transições
  válidas. Movimentação de estoque manda chave por envio e o botão
  fica desabilitado durante o envio. Ferramenta fora de uso manda
  responsável nulo explícito.
- Ordem de aplicação: migration 0030 antes do deploy. A constante de
  esquema da aba Status não muda nesta frente, porque ela declara a
  última migration aplicada em produção.

## 2026-12-25 (madrugada, segurança) — Cargos, aprovações, arquivamento e temporada

- Migration 0029 (`0029_cargos_ultimo_gestor.sql`, anexada à baseline):
  RPC transacional `assign_member_roles_subsystems` com hierarquia
  (administrador só por administrador ativo; capitania só por
  capitania/administrador ativo), sem autoelevação, sem zerar ativo com
  `members.manage`, administrador ou capitania, e sem membro ativo sem
  cargo. Trigger em `profiles` recusa arquivar quem sustenta a
  governança sozinho, na auto-desativação e por terceiro.
  `approve_registration` refeita com trava da fila, recusa de perfil já
  existente e a mesma hierarquia. `set_current_season` troca a temporada
  atual numa transação (`admin.access`). Matriz de cargos e perfis sem
  exclusão pela API (membro arquiva, matriz é leitura).
- Cliente sem fallback inseguro: sem a RPC, alterar cargo ou temporada
  recusa declarando que falta aplicar a 0029, sem gravar nada. Demo
  aplica a mesma validação pura (`lib/members.ts`).
- Formulário de membro só oferece cargo concedível pelo ator, não
  oferece Pendente para quem já tem perfil, exige cargo para ativo e
  valida situação + cargos juntos antes de gravar. Aprovação em
  Administração só lista cargos concedíveis. Desativar conta recusa se
  for último gestor/administrador/capitania.
- Novo membro por convite e importação CSV no Supabase só enviam o
  convite: cargo e subsistema são definidos na aprovação e categorias
  depois que a pessoa entrar, sem gravar contra perfil inexistente.
  Importação confere cada escrita, conta só sucesso real, relata por
  linha e mantém o arquivo carregado havendo falha.
- Ordem de aplicação: migration 0029 antes do deploy. A constante de
  esquema da aba Status continua 0028 até a migration ser aplicada em
  produção, porque ela declara a última aplicada.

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
