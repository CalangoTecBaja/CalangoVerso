# Documentos e assinaturas

Hub próprio no grupo Dia a dia, depois de Regulamento, com quatro
abas: Para assinar, Meus documentos, Coletas e Modelos. Navegação
com 17 hubs e 42 abas. Todo membro ativo abre as duas primeiras,
porque qualquer pessoa pode ser chamada a assinar. Coletas abre para
quem cria coleta ou acompanha todas; Modelos, para quem cria.

## Regra: assinar é no Gov, fora do site

Decisão de Marcelo em 30 de dezembro de 2026: não há assinatura
direto no site. O fluxo é baixar uma cópia, assinar na Assinatura
Eletrônica gov.br, em assinador.iti.br, com conta gov.br prata ou
ouro, e subir de volta a versão assinada. O Calangoverso guarda a
cópia baixada, o arquivo assinado subido, o resumo SHA-256 dele, o
estado de cada pessoa e a trilha de eventos. O site não integra com
a API do gov.br e não valida sozinho a assinatura do arquivo: quem
assina e entrega é a própria pessoa, com aceite de entrega
registrado, e a conferência do arquivo é do responsável.

Assinatura interna desenhada ou digitada feita antes da mudança
continua guardada como registro histórico da coleta antiga, com PDF
de conferência e verificação intactos. Nada é apagado nem
convertido. Participação pendente de coleta aberta segue o fluxo
novo, sem perder rascunho nem respostas já preenchidas, e assinatura
interna nova é recusada no servidor.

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
  rascunho privado, horário em que baixou a cópia, horário em que
  subiu o assinado e arquivo final próprios. Responsável vê estado
  e horários na lista de progresso; resposta de campo pessoal só
  pela leitura permitida e auditada.

Modos: individual, com uma cópia e um arquivo assinado por pessoa;
lista coletiva, com texto comum, cada pessoa baixando a própria
cópia com as suas respostas e subindo a própria versão assinada. O
arquivo final da lista é o conjunto das versões assinadas mais o
PDF de conferência, não um único PDF com todas as assinaturas
embutidas. Mostrar signatários é interruptor do modelo, desligado
por padrão: ligado, quem participa de lista coletiva vê nome e
estado de quem já subiu o assinado, nunca respostas nem motivos.
Exigir motivo de recusa é o outro interruptor do modelo, imposto
também no servidor. Os dois congelam na coleta na abertura, junto
com a instrução curta, que aparece no topo do fluxo.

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
nunca são sugeridos. Os campos são preenchidos antes de baixar,
para as respostas entrarem na cópia que vai para o Gov. Mudar um
campo depois de baixar invalida a cópia baixada: a pessoa baixa de
novo, e o servidor registra a invalidação.

## Baixar, assinar no Gov e subir

O fluxo da pessoa é em três passos, na aba Para assinar:

1. Ler o documento, preencher os campos e baixar a cópia em PDF,
   gerada no servidor com texto, respostas, código de verificação
   e instrução do fluxo. Coleta de PDF externo baixa o arquivo base.
2. Assinar a cópia na Assinatura Eletrônica gov.br, pelo link
   oficial na tela, e baixar de lá o arquivo assinado.
3. Subir o PDF assinado com o aceite de entrega. O servidor exige
   download anterior registrado, arquivo PDF no prefixo da própria
   conta no bucket privado e resumo SHA-256 válido; grava arquivo
   final, prova com método gov_br, horários e evento na trilha, e
   avisa o responsável.

Recusa é ação discreta no fim, com motivo conforme o modelo. O
rascunho de preenchimento salva sozinho ao preencher, declarado
como salvo com horário, e continua privado da pessoa. Documento
assinado não se edita: anulação com motivo preserva o histórico e
abre nova participação, que segue o fluxo de baixar, assinar no Gov
e subir.

## Coletas e público

Nova coleta em dois passos: documento e público. Título, categoria,
modo e privacidade vêm herdados do modelo e ficam nos ajustes
recolhidos; prazo e regra de conclusão são decisão da coleta, com o
prazo padrão do modelo já aplicado e declarado. O público é
montado no seletor único compartilhado com Formulários (onda L4),
com conferência da coleta em uma linha na barra de resumo
(documento, modo, prazo e regra de conclusão), nomes recolhidos
atrás de ver nomes e contagem só no cabeçalho do seletor e no
botão de abrir.

Público por pessoas nomeadas, subsistema, núcleo de Gestão, cargo,
temporada de ingresso, participantes de competição cadastrados e
equipe toda ativa, esta só para o comando. Recortes do mesmo tipo
somam em união, como Líder e Gerente juntos, com a pessoa contada
uma vez; a origem (tipo, recortes e descrição) fica gravada na
coleta pela 0095 junto da lista nominal congelada, e coleta
antiga, sem origem gravada, lê igual. Sem
`signatures.manage_all`, a cerca de escopo recusa o todo sem
gravar parte e conta oculta ou inativa fica fora, na tela e no
servidor. Responsável acompanha
quem subiu o assinado, quem baixou e falta subir e quem falta
baixar, com barra de progresso, busca de pessoas e faltantes
primeiro, e baixa a versão assinada de cada pessoa na lista de
pessoas, com evento `assinado_baixado` na trilha. Quem criou a
coleta e indicou outro responsável acompanha e baixa os assinados
do mesmo jeito, sem comandar a coleta e sem ler resposta de
campo (0082); lembra faltantes com trava de um lembrete por dia por
coleta, prorroga prazo, dispensa com motivo, anula participação,
adiciona pessoa com registro, encerra, cancela com motivo, baixa o
PDF de conferência exporta CSV
de estados com baixou em e subiu em, sem respostas, com permissão
de exportação e log, e registra documento externo assinado com
upload. Nova coleta nasce de modelo ativo ou de PDF externo para
baixar e assinar no Gov.

Regra de conclusão por prazo fecha sozinha: a função
`signature_close_expired_campaigns` encerra coleta aberta com regra
prazo e prazo vencido, expira quem faltava, registra o evento
`encerrada_prazo` na trilha sem ator humano e avisa responsável e
participantes. A tela chama a varredura ao abrir o hub; se o
pg_cron estiver disponível no Supabase, a 0074 agenda a mesma
função a cada 15 minutos. Sem pg_cron, o fechamento acontece na
primeira abertura do hub depois do prazo. Baixar, subir o assinado,
recusar ou salvar rascunho depois do prazo de coleta com regra
prazo é recusado no servidor mesmo antes da varredura.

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

Três permissões da migration 0073, total de 66:
`signatures.create` para Capitania, Vice-capitania, Gerente e Líder;
`signatures.manage_all` e `signatures.export` só para Capitania e
Vice-capitania. O selo técnico não recebe nenhuma. Baixar a própria
cópia e subir o próprio assinado não é permissão de cargo: é
direito da pessoa chamada, imposto no servidor pela participação
dela. CalangoGPT não lê documento, resposta nem assinatura, e a
busca global não indexa conteúdo de documento.

## PDF, arquivos e verificação

Dois PDFs gerados no servidor em `app/api/assinaturas/pdf`, com
gerador manual em `lib/assinaturas-pdf.ts`, sem dependência nova:

- Cópia para assinar: só da própria pessoa, com texto, respostas
  preenchidas, código de verificação, resumo da coleta e instrução
  de assinar no Gov e subir de volta. Registrada como arquivo
  `copia_para_assinar`.
- Conferência da coleta: estado de cada pessoa visível para quem
  pede, quem baixou, quem subiu, horários, método e resumo SHA-256
  do arquivo assinado. Assinatura interna antiga aparece desenhada
  ou digitada, declarada como registro histórico. Coleta aberta
  gera conferência parcial declarada.

O arquivo assinado subido fica no bucket privado `assinaturas`,
registrado como `assinado_gov`, e baixa por URL assinada curta
depois da checagem da linha. No demo, o mesmo gerador roda no
cliente sobre seed sintético marcado, e o fluxo baixar e subir
funciona localmente sem arquivo real.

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
`signature_*`. Migration 0074 traz os interruptores do modelo, a
instrução congelada, a retenção padrão por categoria, o fechamento
automático por prazo com trilha, a lista de signatários restrita, a
verificação ampliada e os seis modelos de partida em rascunho.
Migration 0080, aditiva e idempotente, muda o fluxo para o Gov:
colunas `downloaded_at`, `uploaded_at` e `download_hash`, método
`gov_br`, tipos de arquivo `copia_para_assinar` e `assinado_gov`,
RPCs `signature_participant_download` e
`signature_participant_upload_signed`, invalidação da cópia ao
editar campo depois do download e recusa de assinatura interna
nova, preservando o histórico. Sem as migrations, a tela declara a
falta e nada é fingido. A 0080 foi rodada por Marcelo em 2026-12-30, antes do deploy do
código que depende dela. A 0081 aperta a cerca de criação: sem
`signatures.manage_all`, coleta só de quem tem o mesmo subsistema
principal que Gerente ou Líder, ou de participante do núcleo que
a pessoa lidera validamente, com Gestão como principal. A 0095,
pendente de Marcelo rodar depois da 0094 e antes do deploy do
código da L4, grava a origem do público com recortes em união e
mantém a chamada antiga de `signature_create_campaign` como
caminho compatível.

## Roteiro da primeira coleta sem dado sensível

1. Em Modelos, abra a lista de presença de reunião, revise texto e
   campos, e ative. Mostrar signatários pode ligar neste modelo,
   se a equipe quiser ver quem já subiu o assinado.
2. Em Coletas, nova coleta com esse modelo, prazo curto e regra
   por prazo, público pequeno do comando e de quem conduz.
3. Confira a linha da coleta e os nomes em ver nomes e abra. Cada pessoa baixa a
   cópia em Para assinar, assina no Gov com conta prata ou ouro e
   sobe a versão assinada; quem conduz acompanha quem baixou, quem
   subiu e quem falta em Pessoas.
4. Depois do prazo, abra o hub e confira o fechamento automático,
   baixe o PDF de conferência e um arquivo assinado, e verifique o
   código impresso pelo botão Verificar código.
5. Só depois dessa rodada, abra a primeira coleta com dado pessoal,
   já com a retenção da categoria gravada no modelo.
