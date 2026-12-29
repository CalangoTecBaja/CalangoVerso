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
assinado. O texto aparece no hub, no ato de assinar e no PDF final.
Chamar de assinatura eletrônica interna ou aceite eletrônico
registrado, nunca de assinatura digital qualificada.

## Modelo, coleta e participação

- Modelo: texto e campos reutilizáveis, versionado. Nasce rascunho,
  ativa depois de revisão e pode ser arquivado. Editar cria versão
  nova e não altera coleta aberta nem documento assinado.
- Coleta: rodada concreta com versão congelada, público nominal
  congelado, prazo, responsável, substituto opcional e regra de
  conclusão. Correção de erro grave é cancelar com motivo e abrir
  coleta nova.
- Participação: a parte de cada pessoa, com respostas, estado,
  rascunho privado e assinatura próprios. Responsável vê estado e
  horários na lista de progresso; resposta de campo pessoal só pela
  leitura permitida e auditada.

Modos: individual, com uma via e um PDF por pessoa; lista coletiva,
com documento comum, tabela de assinantes e um PDF só. Signatário da
lista vê o texto comum e a própria linha; ver quem já assinou é
escolha do modelo, desligada por padrão.

## Campos

Tipos: texto curto, texto longo, número, data, escolha única, sim ou
não, aceite obrigatório e calculado da ficha. Cada campo declara
rótulo, obrigatoriedade, opções quando houver, origem sugerida da
ficha da própria pessoa (nome, curso, cargo, subsistema, núcleo ou
data da assinatura), se é dado pessoal e se o responsável pode ver a
resposta. Sugestão da ficha é editável; CPF, RG, saúde e emergência
nunca são sugeridos. Documento assinado é retrato do momento.

## Assinar

Formas: desenhada em canvas, guardada como traços e desenhada como
vetor no PDF; ou digitada, renderizada em fonte itálica e declarada
como digitada. As duas exigem leitura do documento, campos
obrigatórios, aceite explícito e botão Assinar. Modelo de maior peso
pode exigir confirmação de senha, conferida reautenticando a conta
antes de assinar. Recusa aceita motivo, obrigatório quando o modelo
declara. Rascunho de preenchimento é privado da pessoa. Assinatura
não se edita: anulação com motivo preserva o histórico e abre nova
participação.

## Coletas e público

Público por pessoas nomeadas, subsistema, núcleo de Gestão, cargo,
temporada de ingresso, participantes de competição cadastrados e
equipe toda ativa, esta só para o comando. Responsável acompanha
progresso, lembra faltantes com trava de um lembrete por dia por
coleta, prorroga prazo, dispensa com motivo, anula participação,
adiciona pessoa com registro, encerra, cancela com motivo, baixa o
PDF, exporta CSV de estados com permissão de exportação e log, e
registra documento externo assinado com upload. Nova coleta nasce de
modelo ativo ou de PDF externo para leitura e assinatura interna.

Avisos são notificações internas do sistema. E-mail de aviso não
entra sem aprovação de remetente e custo pela equipe; quando entrar,
aponta para a aba Para assinar, sem anexar documento com dado
pessoal. O Início mostra só a contagem de pendências próprias
vencendo ou atrasadas, ligando para a aba, sem duplicar a lista.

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
assinatura, código de verificação, resumo curto e declaração de
limite. Coleta aberta gera PDF parcial declarado como coleta em
andamento. O arquivo sobe no bucket privado `assinaturas`, registra
em `signature_files` e baixa por URL assinada curta depois da
checagem da linha. No demo, o mesmo gerador roda no cliente sobre
seed sintético marcado. A verificação por código mostra título,
coleta, versão, estado e se o resumo confere, sem conteúdo restrito.

## Banco e estado

Migration 0073, pendente de Marcelo rodar, cria as tabelas
`signature_templates`, `signature_template_versions`,
`signature_campaigns`, `signature_participants`,
`signature_participant_responses`, `signature_signatures`,
`signature_files` e `signature_events`, o bucket privado
`assinaturas`, RLS por participação e responsável, e as RPCs
`signature_*`. Sem a migration, a tela declara a falta e nada é
fingido. Retenção por categoria deve ser definida antes da primeira
coleta real; documento assinado não é apagado por botão comum e a
revisão de retenção fica registrada.
