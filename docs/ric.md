# Repositório de Ideias (RIC)

Hub **Repositório de Ideias (RIC)**: desde a migration 0058 (R1+R2 da
revisão de automação, 27/12/2026) o Calangoverso é a fonte única do
processo. Submissão e adoção acontecem dentro do sistema, com autor e
adotante vinculados ao membro e nome e cargo vindos do perfil, sem
redigitar e sem formulário Google embutido.

## Processo dentro do sistema

- **Submissão**: título específico, descrição, tipo da alteração (as
  quatro opções do formulário antigo), categorias de impacto do
  template em escolha múltipla, custo estimado com links e
  subsistema. A ideia nasce numerada e em espera, e o responsável do
  RIC é avisado.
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
  conferência automática antes da reunião.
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
- **Status**: Em espera, Desenvolvimento, Execução, Velha,
  Implementada e Rejeitada, com transições guardadas no banco. O
  selo da temporada é derivado da temporada atual, sem ano fixo.

## Arquivo histórico

Centralizado em `lib/ric.ts` (`RIC_URLS`). Os destinos antigos do
Google ficam recolhidos na aba como arquivo histórico, sem etapa
obrigatória: template, planilha, pasta de materiais e agenda e ata.
Os formulários antigos não são mais incorporados nem fazem parte do
processo.

| Destino | URL |
|---|---|
| Template de apresentação | https://docs.google.com/presentation/d/1W7qlaq6e1NzWfyH3Atkqgl5aBq-tAE03-EUe-w4WvS0/edit?usp=sharing |
| RIC atual (planilha) | https://docs.google.com/spreadsheets/d/1-abAHYaPErN4qozu951Q9OV1LftkReKZcZPCLG1KxK8/edit?usp=sharing |
| Materiais RIC (pasta Drive) | https://drive.google.com/drive/folders/1NNovgWxB7PLdoWn7ZlHnxzn-zIwhd5P5?usp=drive_link |
| Agenda e ata (planilha) | https://docs.google.com/spreadsheets/d/1Bsq5rmPK15sb90b5r_uCJfpv3X4Dgd6A0HdYcQi9bzU/edit?usp=sharing |
| Formulário "Submeter RIC" (aposentado) | https://docs.google.com/forms/d/e/1FAIpQLSfCJmQwB35Krv5_J5c3nZTOAy2T5kgsmJ1Bt-8jRzs4T1vX-w/viewform |
| Formulário "Adote uma ideia" (aposentado) | https://docs.google.com/forms/d/e/1FAIpQLSehyScbC5pVOzf6fCe5huMADCNkoQsi9LtimYb6w-sWbiWpUw/viewform |
