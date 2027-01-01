# Formulários e pesquisas

Hub próprio no grupo Dia a dia, depois de Documentos e assinaturas, com
três abas: Para responder, Meus formulários e Modelos. Navegação com
17 hubs e 42 abas. Todo membro ativo abre Para responder, porque
qualquer pessoa pode estar no público. Meus formulários abre para quem
cria ou acompanha todos; Modelos, para quem cria.

## Fronteiras

- RIC continua sendo a porta de ideia. Pesquisa não é caixa de ideias.
- Documentos e assinaturas continua sendo a porta do documento com
  valor: baixar, assinar no Gov e subir. Formulário não gera termo nem
  coleta aceite com valor de assinatura.
- NAAB continua sendo a porta de acolhimento, sem anonimato. Pesquisa
  anônima não substitui o NAAB e não coleta relato sensível de
  acolhimento.
- CalangoGPT fica fora por desenho: nenhuma ferramenta lê pergunta,
  resposta ou pendência de formulário. A busca global só encontra o
  título de formulário aberto para a própria pessoa, respeitando a janela do grupo dela.

## Criar e abrir

Editor em cartões com seções, texto de apoio e bloco de imagem,
tipos de pergunta de
texto curto e longo, escolha única, lista suspensa, caixas de seleção,
sim ou não, escala linear, número, data, hora, data com hora, grade
genérica de dias por turnos configurável, matriz de escala, ordenação
de prioridades e aceite de ciência simples. Escolha única e caixas
aceitam Outro com texto livre. Validação simples no editor e no
servidor: mínimo e máximo de seleções nas caixas e de células na
grade, limite de caracteres no texto e número inteiro ou decimal.
Opções podem vir do cadastro vivo (subsistema, núcleo, protótipo e
pessoa ativa e visível, conta oculta fora): quem responde vê o
cadastro atual e a resposta guarda o texto escolhido, congelado, sem
mudar se o cadastro mudar depois. O editor importa pergunta de modelo
ou formulário meu como cópia editável, sem o caminho da origem, e
cola opções, linhas e colunas uma por linha. Escolha única e lista
com opções digitadas têm caminho por resposta: ao fim da seção, a
primeira regra que casa leva a uma seção à frente, pula a próxima
seção ou encerra; pergunta fora do caminho não aparece, não exige
resposta e o servidor recusa resposta nela. Escolha única e caixas
com opções digitadas têm vaga por opção, com limite, contagem ao
vivo sem nome de ninguém e lista de espera em ordem de chegada.
Quem desiste ou edita para fora libera a vaga e o primeiro da
espera sobe com aviso interno, declarado. A trava é a linha do
formulário no envio, então duas pessoas pela última vaga
serializam: uma confirma, a outra espera. Outro com texto livre e
opção dinâmica não têm vaga nem caminho. Imagem anexada vale para
pergunta, seção e texto de apoio, e o bloco de imagem solto entra
entre perguntas com legenda opcional, sem coletar resposta: JPG, PNG
ou WebP de até 10 MB, otimizada no navegador mantendo proporção e
transparência, em bucket privado com leitura só de quem já lê o
formulário ou o modelo que mostra a imagem, de quem enviou e do
banco de perguntas do escopo. Envio só de quem cria ou de coeditor
convidado, no próprio prefixo; selo sozinho não envia nem lê. Trocar
a imagem de pergunta já respondida versiona a pergunta, como trocar
o texto. Envio de arquivo como resposta continua fora.
Quem cria é comando, gerente e líder no próprio escopo, com a mesma
cerca das assinaturas. Abrir congela a lista nominal do público:
pessoas, subsistema, núcleo, cargo, temporada de ingresso,
participantes de competição e equipe toda só do comando. Recorte do
mesmo tipo pode marcar vários em união, como Líder e Gerente juntos:
quem estiver em qualquer recorte marcado entra, pessoa contada uma
vez, na abertura, no agendamento, ao adicionar público e ao repetir
do modelo. A cerca continua pessoa a pessoa e recusa o todo com
alguém fora do escopo, sem gravar parte. Conta oculta
fica fora do público. A abertura pode ser agendada com o público já
definido: abre sozinha na varredura ao abrir o hub, com aviso
interno, e quem ficar oculto ou inativo até lá sai do público na
abertura. Prazo fecha sozinho; sem prazo, fechamento manual.
Lembrete programado 3 dias e 1 dia antes do prazo avisa quem falta
respeitando o teto de um lembrete por dia por pessoa, somado ao
manual. Repetir a partir do modelo ativo cria a nova edição com
título e datas novos em um ato, mantendo o vínculo com o modelo:
sem público nasce rascunho, com público e data agenda, com público
sem data abre agora. Pergunta nova depois de aberto entra como
acréscimo, pergunta respondida não é apagada, é arquivada, e trocar
o texto ou o caminho de pergunta respondida cria versão nova sem
mudar o sentido da resposta antiga. Mudar limite de vaga não
versiona: é capacidade, e aumentar o limite promove a espera.

## Público, grupos e janelas (P1 a P4, 0094)

Depois de publicado, o público continua editável por quem comanda o
formulário: responsável ou `forms.manage_all`. Criador que indicou
outro responsável e coeditor leem sem comandar o público; selo
sozinho não mexe. A visão Público fica entre Perguntas e Respostas,
com linha do tempo, cartão por grupo, lista de pessoas com origem e
estado, busca, retirados recolhido e conferência antes de adicionar
ou mover: entram os novos, quem já está em outro grupo fica onde
está salvo mover declarado, e alguém fora do escopo recusa o todo.
Cada pessoa pertence a um grupo só. Formulário sem divisão usa o
grupo padrão Público geral e se comporta como antes.

Cada grupo pode abrir e fechar na sua janela, dentro do prazo geral,
que é o teto final: liderança pode responder do dia 2 ao dia 4 e o
restante só entrar no dia 5, no mesmo formulário, com resumo e
faltantes únicos. Antes da janela a pessoa não vê o formulário, salvo
anunciar antes opcional por grupo, que mostra só título e data, sem
pergunta. A cerca de tempo é do servidor para ver, rascunhar,
enviar, editar a própria resposta, progresso, imagem e vaga.
Aviso de abertura sai uma vez por grupo e lembrete programado conta
do fechamento da pessoa. Faltantes só lista quem já pode responder e
ainda não respondeu, agrupado por grupo; progresso declara
respondidos sobre liberados e sobre o total. O formulário fecha na
última janela ou no teto; fechar manual fecha todos os grupos e
reabrir pede janela nova para quem volta. Resultado da conferência e
resumo liberado continuam abrindo só no fechamento inteiro.

Retirar pessoa ou grupo tira o acesso na hora sem apagar linha nem
resposta: quem já respondeu mantém resposta e marca contadas, com
selo na lista; rascunho fica guardado e selado e volta ao readicionar;
vaga confirmada é liberada e a espera promove. Aviso ao retirar é
opcional e nasce desligado. Complementos: prorrogar só quem falta,
fechar ou reabrir um grupo agora, modelo guardando a divisão em dias
relativos para repetir a partir da data de início, leitura e
cruzamento por grupo de acesso com célula mínima de 5 na anônima.
Interseção de recortes e entrada automática de quem entra na equipe
ficam fora: a lista nominal continua congelada e declarada.

Montar público usa o seletor único compartilhado
(`components/publico-seletor.tsx`, textos de regra em
`lib/publico.ts`) nos quatro lugares: abrir formulário, adicionar
grupo ou pessoas, divisão de público do modelo e repetir modelo
sem divisão guardada. Tipo como chips visíveis com seleção guardada
por tipo durante a visita, busca única, lista compacta com iniciais
na cor do subsistema principal, cargo e subsistema em apoio e selo
de estado na linha (em outro grupo, retirado, fora do escopo),
selecionadas como chips removíveis, selecionar todos do recorte de
busca, só selecionadas e limpar. A contagem viva mora no cabeçalho
do seletor e no botão de ação; a conferência é a barra de resumo
única no pé, sem linha de zero, com nomes recolhidos e fora do
escopo como linha vermelha travando o botão. Regra permanente mora
no Como funciona recolhido. O seletor aceita modo união de recortes
e modo recorte único, para Assinaturas adotar o mesmo desenho na
onda L4. Sem migration nesta mudança: comportamento, cerca e lista
nominal congelada seguem os mesmos.

## Responder

Uma resposta por pessoa. Rascunho privado salvo sozinho e declarado
com a hora. Editar a própria resposta até o fechamento do grupo da pessoa é configuração do
formulário, desligada por padrão. Desistir da resposta identificada
apaga resposta e marca, libera a vaga para a lista de espera e
permite responder de novo enquanto estiver aberto. A tela de
confirmação mostra a mensagem própria do formulário, quando houver,
a cópia da própria resposta pelo caminho percorrido e a situação da
vaga, confirmada ou posição na espera. Formulário com a janela da pessoa aberta e vencendo em até 3 dias entra na faixa Precisa de você do Início; aguardando abertura não entra. Aviso é só notificação interna, sem e-mail.

## Identificada e anônima

Identificada é o padrão: responsável e criador veem quem respondeu,
quem falta e a resposta de cada um; quem responde vê só a própria.
Anônima grava a resposta sem vínculo com a pessoa no banco, e a marca
de já respondeu fica em registro separado, sem ligação com a resposta.
Vaga por opção não combina com anônima e a combinação é recusada no
servidor na criação, na edição e na abertura: lista de espera e
promoção precisam saber quem é a pessoa, e isso ligaria a resposta
anônima a ela. Caminho condicional em anônima pode, porque não grava
vínculo nenhum, e desistir de resposta anônima não existe pelo mesmo
motivo.
Resumo anônimo só abre a partir de 5 respostas, sem nome nem horário.
O envio carimba na resposta o recorte de grupo de quem respondeu
(subsistema principal, núcleo, cargo, temporada de ingresso e grupo de acesso no momento do envio) para o cruzamento da leitura profunda. É rótulo
de grupo, nunca a pessoa: a resposta anônima continua sem vínculo
e o carimbo só sai do servidor agregado, com célula mínima.
Mesmo assim, em grupo pequeno, horário e ordem podem sugerir quem
respondeu, e isso fica declarado para quem cria e para quem responde.
Resumo para quem respondeu é desligado por padrão e só pode ser
liberado pelo criador depois do fechamento, nunca com respostas
individuais alheias.

## Respostas, faltantes e exportação

Resumo por pergunta com barras em escolha e caixas e Outro agrupado
com os textos, média e distribuição em escala, média, menor e maior
em número, lista em texto com busca e palavra frequente declarada
como contagem de palavra, sem interpretação, mapa de calor da
grade com a maior concentração declarada, média por item na matriz
de escala e posição média com vezes em primeiro na ordenação.
Rótulo dinâmico antigo continua no resumo pelo texto congelado na
resposta. Vaga aparece em painel próprio com confirmadas por opção
e lista de espera ordenada com nomes para quem lê respostas, e na
exportação como coluna de vagas. Respostas individuais uma pessoa
por vez. Tabela com busca, filtro por resposta e ordenação por
cabeçalho, com exportação em CSV e planilha do recorte ou do todo,
declarado no registro de quem exportou, com quantas linhas de
quantas; recorte anônimo abaixo de 5 linhas não exporta, para o
filtro não identificar ninguém. Relatório imprimível do resumo no
padrão de impressão da casa, sem nome de quem respondeu e sem
texto bruto individual, para reunião de gestão e para fora só com
liberação de quem comanda. Faltantes agrupado por grupo, só com janela aberta, com lembrar faltantes travado uma vez por dia, somando manual e programado. Resumo e leitura podem filtrar por grupo de acesso. Retenção declarada
por formulário; arquivar não apaga resposta.

## Leitura profunda

Aba própria nas respostas de quem lê. Cruzamento de pergunta de
escolha, lista, caixas, sim ou não, aceite, escala e número por
subsistema principal, núcleo de Gestão, cargo, temporada de ingresso e grupo de acesso, com o recorte congelado no envio; resposta identificada
anterior à leitura profunda usa o cadastro atual e anônima
anterior cai no recorte sem registro, declarado. Na anônima só
recorte com célula mínima de 5 respostas na pergunta é detalhado,
agregado no servidor e sem vínculo com a pessoa; recorte abaixo
do mínimo fica omitido e declarado, e a leitura do cruzamento fica
registrada sem conteúdo. Grade, matriz, ordenação e texto têm
leitura própria no resumo e não entram no cruzamento. Evolução
dos envios por dia pela marca de já respondeu, com acumulado.
Funil por seção com quantos abriram, onde pararam e quantos
enviaram, só em contagem de pessoas, a partir de evento mínimo
sem conteúdo registrado na abertura e na primeira resposta em
cada seção, sem expor resposta de quem não enviou; envio anterior
a esta leitura não tem evento de abertura e aparece só em
enviaram, declarado na tela.

## Resposta virando ação

Aba Virar ação nas respostas de quem lê, sempre como proposta
editável: nada é criado sozinho a partir de resposta. Quem
confirma comanda o formulário e precisa da permissão do módulo
destino, conferida no servidor no mesmo ato: `calendar.manage`
para evento, `purchases.request` para lista de compra e
`tasks.manage` para tarefa. Criador que indicou outro
responsável lê a proposta sem gravar. O vínculo do que já virou
ação fica declarado na aba, sem guardar resposta nem nome de
respondente.

Disponibilidade: mapa de calor da grade com recorte por
subsistema principal, célula clicável e proposta de evento no
calendário na data e hora escolhidas, convidando quem marcou
aquele horário com aviso interno. Tamanhos: contagem por opção
com quantidade editável e conferência de quem falta, gerando
lista de compra em Compras como rascunho em revisão, fora do
total estimado, que só vira pedido quando quem pediu enviar em
Compras. Feedback: ponto mais fraco entre escala e matriz vira
tarefa proposta em Projetos com título editável, responsável e
prazo, só depois da confirmação. Presença: opção com vaga
alimenta o evento do calendário direto das vagas, confirmados e
espera na mesma lista, com promoção, desistência e edição para
fora refletindo no evento sem segunda lista nem segundo evento.
Convidados, confirmados e espera aparecem no evento do
calendário para quem tem `calendar.view`, como presença de
evento da equipe.
Comparar edições, em aba própria: edições do mesmo modelo lado
a lado, média e distribuição com variação declarada e tamanho
de cada amostra por pergunta.

Pesquisa anônima só gera ação agregada: com menos de 5
respostas nenhuma ação sai, convite nominal é recusado, nome de
quem falta não entra em descrição e recorte do mapa de calor
por subsistema só detalha célula com 5 respostas ou mais no
recorte, agregado no servidor. Presença com vaga continua sem
existir na anônima, porque a vaga liga a resposta à pessoa.

## Permissões

Três permissões da migration 0085, total de 69: `forms.create` para
comando, gerente e líder no próprio escopo, `forms.manage_all` só
para o comando acompanhar qualquer formulário e `forms.export` para
exportar respostas com registro. Criador que indica outro responsável
continua lendo e exportando as respostas do que criou, sem comandar o
formulário. Selo técnico sozinho não cria, não lê resposta e não
exporta. Seis modelos de partida nascem em rascunho para revisar
antes de ativar: disponibilidade de horários em grade, prioridade do
semestre em ordenação, tamanho de camisa e uniforme, avaliação de
treinamento, feedback de competição e conferência de treinamento. A
onda M1 é a migration 0087, a onda M2, de caminho, vaga e ritmo, é a
0088, a onda M4, de ler com profundidade, é a 0089, a onda M3, de
resposta virando ação, é a 0090, a onda M5, de conferência e
trabalho a duas mãos, é a 0091 e imagem em pergunta e bloco com
público de vários recortes é a 0092 e público editável com grupos e janelas P1 a P4 é a 0094, nesta ordem e antes do deploy do código que depende delas.

## Conferência e trabalho a duas mãos (M5, 0091)

Modo conferência confere entendimento depois de um treinamento, sem
nota oficial e sem ranking público. Pergunta de escolha única, lista
suspensa, caixas de seleção e texto curto pode pontuar: gabarito,
ponto e explicação por pergunta, com caixas pontuando só pelo
conjunto exato e texto curto aceitando mais de uma resposta, sem
caixa alta nem acento. Pergunta sem gabarito continua no formulário
como apoio, sem contar ponto. O gabarito mora fora das perguntas, em
tabela sem leitura direta de quem responde: antes da liberação,
nenhum caminho entrega ponto, gabarito ou explicação para quem
respondeu, e o servidor pontua no envio. O resultado sai imediato,
depois do fechamento (padrão) ou liberado pelo responsável; depois
que libera, a resposta não edita nem desiste. Quem lê as respostas
vê média, respondentes e perguntas mais erradas primeiro, para o
próximo treinamento atacar onde a turma tropeçou, sem lista ordenada
de pessoas. Embaralhar opções só existe na conferência, com ordem
estável por pessoa. Conferência não combina com resposta anônima,
porque o resultado de cada pessoa pede vínculo com quem respondeu, e
não combina com vaga por opção; o servidor recusa as duas
combinações de forma declarada. Resumo liberado para quem responde
também não combina com resultado liberado pelo responsável.

Banco de perguntas reutilizáveis fica no escopo de quem guardou:
quem cria e compartilha escopo com o dono importa uma cópia editável,
com gabarito junto, sem vínculo com o banco. Coeditor e leitor são
convidados por quem comanda, dentro do escopo de quem criou e com a
mesma cerca de criação: coeditor edita perguntas, configuração e
gabarito e lê respostas, sem comandar o formulário; leitor só lê
respostas e resumo, sem editar, duplicar ou ver gabarito. Leitura e
edição do colaborador ficam registradas em evento, convite e remoção
também, com aviso interno. Selo técnico sozinho continua sem criar,
ler, exportar, ver banco, resumo ou respostas.
