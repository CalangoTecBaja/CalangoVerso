# Documentos e assinaturas

Hub próprio no grupo Dia a dia, depois de Regulamento, com quatro
abas: Para assinar, Meus documentos, Coletas e Modelos. Navegação
passa a 16 hubs e 39 abas. Todo membro ativo abre as duas primeiras,
porque qualquer pessoa pode ser chamada a assinar. Coletas abre para
quem cria coleta ou acompanha todas; Modelos, para quem cria.

## Limite jurídico declarado

A assinatura registrada aqui comprova, dentro do Calangoverso, quem
assinou, quando assinou e qual versão do documento foi assinada. Ela
não é assinatura qualificada com certificado ICP-Brasil. Documento
que exigir esse nível deve ser assinado no serviço indicado pela
instituição responsável e registrado aqui como documento externo
assinado. A declaração completa aparece uma vez na aba Para assinar,
curta no ato de assinar e inteira no PDF final. Chamar de assinatura
eletrônica interna ou aceite eletrônico registrado, nunca de
assinatura digital qualificada.

## Modelo, coleta e participação

- Modelo: texto e campos reutilizáveis, versionado. Nasce rascunho,
  ativa depois de revisão e pode ser arquivado. Editar cria versão
  nova e não altera coleta aberta nem documento assinado. Duplicar
  cria rascunho novo com a versão atual copiada.
- Coleta: rodada concreta com versão congelada, público nominal
  congelado, prazo, responsável, substituto opcional e regra de
  conclusão. Correção de erro grave é cancelar com motivo e abrir
  coleta nova. Coleta encerrada pode ser repetida com o mesmo modelo
  na versão atual, público ajustável e prazo novo.
- Participação: a parte de cada pessoa, com respostas, estado,
  rascunho privado e assinatura próprios. Responsável vê estado e
  horários na lista de progresso; resposta de campo pessoal só pela
  leitura permitida e auditada.

Modos: individual, com uma via e um PDF por pessoa; lista coletiva,
com documento comum, tabela de assinantes e um PDF só. Signatário da
lista vê o texto comum e a própria linha. Mostrar signatários é
interruptor do modelo, desligado por padrão: ligado, quem assina em
lista coletiva vê nome e estado de quem já assinou pela RPC
`signature_list_signers`, nunca respostas nem motivos. Exigir motivo
de recusa é o outro interruptor do modelo, imposto também no
servidor. Os dois congelam na coleta na abertura, junto com a
instrução curta, que aparece no topo do ato de assinar.

## Modelos de partida

A migration 0074 semeia seis modelos em rascunho, marcados como
ponto de partida para revisar: ciência do Regulamento em lista
coletiva, termo de uso da oficina e EPI individual, lista de
presença de reunião, autorização de uso de imagem, termo de viagem
para competição e entrega e devolução de ferramenta ou peça.
Nenhum nasce ativo e nenhum abre coleta sem revisão e ativação do
comando. Os trechos entre colchetes são o que a equipe precisa
preencher ou confirmar antes de ativar.

## Campos

Tipos: texto curto, texto longo, número, data, escolha única, sim ou
não, aceite obrigatório e calculado da ficha. Cada campo declara
rótulo, obrigatoriedade, opções quando houver, origem sugerida da
ficha da própria pessoa (nome, curso, cargo, subsistema, núcleo ou
data da assinatura), se é dado pessoal e se o responsável pode ver a
resposta. Sugestão da ficha é editável; CPF, RG, saúde e emergência
nunca são sugeridos. Documento assinado é retrato do momento. No
editor do modelo, os campos são lista compacta reordenável por
arrastar ou pelas setas, com prévia ao lado do jeito que quem
assina vê.

## Assinar

Formas: desenhada em canvas, guardada como traços e desenhada como
vetor no PDF, com desfazer do último traço; ou digitada, com o nome
pré-preenchido da ficha, renderizada em fonte itálica e declarada
como digitada. O ato é leitura cheia, sem rolagem dentro de
rolagem: instrução, texto, campos, assinatura e resumo final com
nome, documento, versão e prazo antes do botão. As duas formas
exigem leitura do documento, campos obrigatórios, aceite explícito
e botão Assinar. Modelo de maior peso pode exigir confirmação de
senha, conferida reautenticando a conta antes de assinar. Recusa é
ação discreta no fim, com motivo conforme o modelo. O rascunho de
preenchimento salva sozinho ao preencher, declarado como salvo com
horário, e continua privado da pessoa. Assinatura não se edita:
anulação com motivo preserva o histórico e abre nova participação.

## Coletas e público

Nova coleta em dois passos: documento e público. Título, categoria,
modo e privacidade vêm herdados do modelo e ficam nos ajustes
recolhidos; prazo e regra de conclusão são decisão da coleta, com o
prazo padrão do modelo já aplicado e declarado. A conferência final
mostra os nomes do público, o prazo e a regra antes de abrir.

Público por pessoas nomeadas, subsistema, núcleo de Gestão, cargo,
temporada de ingresso, participantes de competição cadastrados e
equipe toda ativa, esta só para o comando. A lista de pessoas
nomeadas não tem corte escondido. Responsável acompanha progresso
com barra, busca de pessoas e filtro de faltantes, assinados e
todos, faltantes primeiro; lembra faltantes com trava de um
lembrete por dia por coleta, prorroga prazo, dispensa com motivo,
anula participação, adiciona pessoa com registro, encerra, cancela
com motivo, baixa o PDF, exporta CSV de estados com permissão de
exportação e log, e registra documento externo assinado com upload.
Na lista de coletas há uma ação primária conforme o momento,
lembrar faltantes na aberta e baixar PDF na encerrada, com o resto
no menu de três pontos e filtro de abertas, encerradas e todas.
Nova coleta nasce de modelo ativo ou de PDF externo para leitura e
assinatura interna.

Regra de conclusão por prazo fecha sozinha: a função
`signature_close_expired_campaigns` encerra coleta aberta com regra
prazo e prazo vencido, expira quem faltava, registra o evento
`encerrada_prazo` na trilha sem ator humano e avisa responsável e
participantes. A tela chama a varredura ao abrir o hub; se o
pg_cron estiver disponível no Supabase, a 0074 agenda a mesma
função a cada 15 minutos. Sem pg_cron, o fechamento acontece na
primeira abertura do hub depois do prazo. Assinar, recusar ou
salvar rascunho depois do prazo de coleta com regra prazo é
recusado no servidor mesmo antes da varredura.

## Avisos e e-mail desenhado e desligado

Avisos são notificações internas do sistema, e a conferência da
nova coleta declara isso. E-mail de aviso segue desligado por
decisão, até a primeira coleta real medir a falta e a equipe
aprovar remetente e custo. O desenho pronto para ligar: o ponto
único é `signature_notify` e os inserts em `notifications` das
RPCs; quando ligar, o e-mail sai só com título do documento, prazo
e link para a aba Para assinar, sem anexo e sem resposta de campo,
para o e-mail da conta de quem falta assinar, respeitando a mesma
trava de um lembrete por dia por coleta. Nenhum dado pessoal de
resposta entra no e-mail. O Início mostra só a contagem de
pendências próprias vencendo ou atrasadas, ligando para a aba, sem
duplicar a lista.

## Permissões

Três permissões novas na migration 0073, total de 66:
`signatures.create` para Capitania, Vice-capitania, Gerente e Líder;
`signatures.manage_all` e `signatures.export` só para Capitania e
Vice-capitania. O selo técnico não recebe nenhuma. Assinar a própria
participação não é permissão de cargo: é direito da pessoa chamada,
imposto no servidor pela participação dela. CalangoGPT não lê
documento, resposta nem assinatura, e a busca global não indexa
conteúdo de documento.

## PDF, arquivos e verificação

O PDF final é gerado no servidor em `app/api/assinaturas/pdf`, com
gerador manual em `lib/assinaturas-pdf.ts`, sem dependência nova:
cabeçalho da equipe, texto, respostas permitidas, assinantes,
assinatura, código de verificação com o caminho curto de
conferência, resumo curto e declaração de limite. Coleta aberta
gera PDF parcial declarado como coleta em andamento. O arquivo sobe
no bucket privado `assinaturas`, registra em `signature_files` e
baixa por URL assinada curta depois da checagem da linha. No demo,
o mesmo gerador roda no cliente sobre seed sintético marcado.

A verificação por código é alcançável de qualquer aba pelo botão
Verificar código e pelo caminho direto
`/documentos-e-assinaturas?verificar=CODIGO`, que o PDF imprime.
Ela mostra título, coleta, versão, prazo, estado, contagem de
assinaturas e resumo, sem conteúdo restrito.

## Retenção padrão por categoria

Retenção padrão gravada no modelo e herdada pela coleta como data
de guarda (`retention_until`): Termo, Autorização, Ciência e
Declaração guardam 5 anos (1825 dias); Presença, 2 anos (730 dias);
Ata, 10 anos (3650 dias); Outro, 3 anos (1095 dias). O modelo pode
ajustar o número com decisão registrada, mas nenhum modelo nem
coleta nasce sem regra de guarda. Documento assinado não é apagado
por botão comum e a revisão de retenção fica registrada na trilha.

## Banco e estado

Migration 0073, aplicada por Marcelo, cria as tabelas
`signature_templates`, `signature_template_versions`,
`signature_campaigns`, `signature_participants`,
`signature_participant_responses`, `signature_signatures`,
`signature_files` e `signature_events`, o bucket privado
`assinaturas`, RLS por participação e responsável, e as RPCs
`signature_*`. Migration 0074, aditiva e idempotente, traz os
interruptores do modelo, a instrução congelada, a retenção padrão
por categoria com preenchimento do que estava vazio, o fechamento
automático por prazo com trilha, a lista de signatários restrita,
a verificação ampliada e os seis modelos de partida em rascunho.
Sem as migrations, a tela declara a falta e nada é fingido. A 0074
precisa rodar antes do deploy do código que depende dela.

## Roteiro da primeira coleta sem dado sensível

1. Em Modelos, abra a lista de presença de reunião, revise texto e
   campos, e ative. Mostrar signatários pode ligar neste modelo,
   se a equipe quiser ver quem já assinou.
2. Em Coletas, nova coleta com esse modelo, prazo curto e regra
   por prazo, público pequeno do comando e de quem conduz.
3. Confira os nomes na conferência e abra. Cada pessoa assina em
   Para assinar; quem conduz acompanha faltantes em Pessoas.
4. Depois do prazo, abra o hub e confira o fechamento automático,
   baixe o PDF final e verifique o código impresso pelo botão
   Verificar código.
5. Só depois dessa rodada, abra a primeira coleta com dado pessoal,
   já com a retenção da categoria gravada no modelo.
