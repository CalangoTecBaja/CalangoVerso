# Repositório de Ideias (RIC)

Hub **Repositório de Ideias (RIC)**: desde a migration 0058 (R1+R2 da
revisão de automação, 27/12/2026) o Calangoverso é a fonte única do
processo. Submissão e adoção acontecem dentro do sistema, com autor e
adotante vinculados ao membro e nome e cargo vindos do perfil, sem
redigitar e sem formulário Google embutido.

## Processo dentro do sistema

- **Submissão**: título específico, descrição obrigatória guiada pelo
  tipo, tipo pelo que a ideia entrega (Carro, Oficina, Processo e
  gestão, Conhecimento, Pessoas e regras ou Comunidade, desde a
  migration 0071), benefício esperado opcional com teto de 2
  (Performance, Custo, Qualidade, Tempo, Formação e Visibilidade),
  custo estimado com links e subsistema. A ideia nasce numerada e em
  espera, e o responsável do RIC é avisado. Na dúvida do tipo, vale
  o que fica pronto quando a ideia termina, não o meio de fazer.
- **Classificação das 53**: as ideias da planilha 2026.2 foram
  reclassificadas na taxonomia nova pela 0071, com evento no
  histórico dizendo o tipo antigo e o novo. Benefício nasceu vazio:
  quem adotar declara, e o checklist cobra na adoção. Ideia
  relacionada é vínculo manual entre ideias irmãs ou conflitantes,
  gravado de um lado e lido dos dois. Responsável sugerido por tipo
  é declarado, sem atribuir sozinho: Carro sugere a liderança do
  subsistema, Oficina quem cuida da oficina, Processo e gestão e
  Conhecimento a liderança de Qualidade, Pessoas e regras a de
  Recursos Humanos e Comunidade a de Marketing.
- **Responsável do RIC por função**: liderança atual do núcleo
  Qualidade, Processos e Gestão do Conhecimento. Sem liderança
  definida, Capitania e Vice-capitania recebem os avisos. A regra
  vive em `ric_responsible_ids` no banco.
- **Adoção**: botão na ideia, adotante vinculado ao membro, status
  muda para Desenvolvimento na hora.
- **Envelhecimento derivado**: aviso aos 25 dias em espera, Velha
  aos 30. Apoio reativa a ideia velha e recomeça o relógio.
- **Template e checklist**: objetivo, mapeamento da ação em passos,
  próximos passos, assistência necessária, custo e data de
  implementação são campos da ideia. O checklist dos avaliadores é
  conferência automática antes da reunião, com itens específicos por
  tipo (Carro cobra peso e item do regulamento citados, Oficina
  segurança de uso e onde fica guardado, Pessoas e regras quem
  aprova e o estatuto, Comunidade custo por ação e uso de imagem) e
  o benefício esperado cobrado na adoção.
- **Pauta e decisão**: reservar apresentação cria evento no
  Calendário ligado à ideia e a pauta aparece na aba. A decisão da
  reunião é registrada na ideia (aprovada para Execução, rejeitada
  com motivo ou volta para Desenvolvimento com ajustes), com os
  feedbacks no histórico.
- **Materiais**: anexos por ideia no bucket privado `ric-materiais`,
  com tipo declarado, no lugar das pastas numeradas do Drive.
- **Importação conferida**: quem modera (`knowledge.manage`) importa
  o CSV exportado de cada aba da planilha antiga, com prévia do que
  cria e do que atualiza pelo número oficial. Idempotente: rodar de
  novo não duplica. Nenhum dado real é gravado sem confirmação na
  tela.
- **Exportação da planilha**: quem modera (`knowledge.manage`, a
  mesma permissão da importação) baixa o `.xlsx` gerado pelo
  sistema, atualizado e no mesmo molde da planilha antiga: abas
  RIC, Implementadas, Rejeitadas, Ideias submetidas e Requisição de
  Desenvolvimento, com os cabeçalhos exatos, status e cargos no
  vocabulário da planilha, tipo no rótulo novo da taxonomia e
  envelhecimento pela fórmula do molde
  (hoje menos a data de criação). Ideia implementada ou rejeitada
  sai da aba RIC para a aba dela; submetidas traz uma linha por
  ideia e requisição, uma por adoção registrada. O arquivo é
  montado no navegador, sem biblioteca nova (`lib/xlsx.ts` gera o
  OOXML), com antifórmula nas células de texto. Leitura parcial das
  ideias sai marcada como parcial e falha de leitura desabilita o
  botão: nenhum arquivo se passa por atualizado sem estar.
- **Status**: Em espera, Desenvolvimento, Execução, Velha,
  Implementada e Rejeitada, com transições guardadas no banco. O
  selo da temporada é derivado da temporada atual, sem ano fixo.

## Arquivo histórico

Centralizado em `lib/ric.ts` (`RIC_URLS`). Do arquivo antigo restou
um único link visível na aba, a pasta de materiais no Drive, só como
histórico e sem etapa obrigatória. Formulários e planilhas externas
saíram do fluxo: submissão e adoção vivem no sistema e a planilha do
RIC é exportada daqui, atualizada.

| Destino | URL |
|---|---|
| Materiais RIC (pasta Drive) | https://drive.google.com/drive/folders/1NNovgWxB7PLdoWn7ZlHnxzn-zIwhd5P5?usp=drive_link |
