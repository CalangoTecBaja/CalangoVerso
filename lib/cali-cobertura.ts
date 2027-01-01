// Cobertura do CalangoGPT por aba (onda G6, regra anti-buraco).
//
// Causa estrutural da revisão completa: área nova entrava no sistema
// sem contrapartida no assistente e a pergunta certa recebia
// resposta de outra área com cara de completa. Este registro fecha a
// causa: toda aba de lib/nav.ts declara aqui, no mesmo ato em que
// nasce, o que o CalangoGPT lê, escreve, cita e sugere dela, qual
// dica e qual especialidade de tela ela tem, ou declara fora por
// desenho com o motivo.
//
// A trava é scripts/test-cali-g6.mjs, na CI: aba nova sem entrada,
// entrada velha sem aba, ferramenta citada que não existe,
// ferramenta órfã sem aba dona, dica ou especialidade divergindo do
// código real e sugestão que não resolve pela tela quebram a CI.
// Declarar fora é legítimo e às vezes obrigatório (NAAB, pilotos,
// candidatos, dado sensível); ficar sem declarar, não.

import type { AiSpecialty } from './types';

export interface CaliTabCoverage {
  /** Ferramentas de leitura (READ_TOOLS) que cobrem a aba, ou fora. */
  leitura: string[] | 'fora';
  /** Ferramentas de escrita (WRITE_TOOLS) da aba, ou fora. Escrita
   *  sempre com prévia, confirmação, idempotência e auditoria. */
  escrita: string[] | 'fora';
  /** Como a resposta cita a fonte da aba, ou fora. */
  citacao: 'ferramenta' | 'base-indexada' | 'fora';
  /** Chave de módulo das sugestões contextuais que a tela resolve
   *  (caliModuleKey sobre o rótulo da tela), ou fora. */
  sugestao: string | 'fora';
  /** Dica própria da tela, dicas pessoais genéricas, ou fora. */
  dica: 'propria' | 'pessoais' | 'fora';
  /** Especialidade sugerida explícita da tela, ou fora. Sem entrada
   *  explícita em SPECIALTY_BY_SCREEN não conta: padrão silencioso
   *  foi o buraco que esta regra fecha. */
  especialidade: AiSpecialty | 'fora';
  /** Motivo obrigatório quando qualquer campo é fora, e nota de
   *  cerca quando a cobertura tem limite declarado. */
  nota?: string;
}

/** Chave: hub/aba, exatamente como em lib/nav.ts e no contexto de
 *  tela. Ordem: a mesma da navegação. */
export const CALI_TAB_COVERAGE: Record<string, CaliTabCoverage> = {
  'inicio/dashboard': {
    leitura: ['tarefas', 'calendario', 'lembretes', 'temporadas'],
    escrita: ['criar_lembrete'],
    citacao: 'ferramenta', sugestao: 'inicio', dica: 'propria',
    especialidade: 'gestao',
  },
  'inicio/minhas-atividades': {
    leitura: ['tarefas', 'estoque', 'lembretes'],
    escrita: ['atualizar_atividade', 'criar_lembrete'],
    citacao: 'ferramenta', sugestao: 'projetos', dica: 'propria',
    especialidade: 'gestao',
    nota: 'Retirada de estoque é leitura de movimentação; retirar e devolver seguem na aba Estoque.',
  },
  'inicio/calendario': {
    leitura: ['calendario', 'competicoes'],
    escrita: ['criar_evento'],
    citacao: 'ferramenta', sugestao: 'inicio', dica: 'propria',
    especialidade: 'competicao',
  },
  'inicio/comunicados': {
    leitura: ['comunicados'],
    escrita: ['comunicado_rascunho'],
    citacao: 'ferramenta', sugestao: 'inicio', dica: 'propria',
    especialidade: 'geral',
    nota: 'Comunicado nasce rascunho e só publicado é lido como oficial.',
  },
  'inicio/lembretes': {
    leitura: ['lembretes'],
    escrita: ['criar_lembrete'],
    citacao: 'ferramenta', sugestao: 'lembretes', dica: 'propria',
    especialidade: 'gestao',
    nota: 'Só lembretes de quem pergunta, em leitura, escrita, dica e briefing. Alheio nunca entra.',
  },
  'projetos/projetos': {
    leitura: ['projetos', 'tarefas', 'cronogramas'],
    escrita: ['criar_projeto', 'criar_atividade', 'atualizar_atividade'],
    citacao: 'ferramenta', sugestao: 'projetos', dica: 'propria',
    especialidade: 'gestao',
  },
  'projetos/mapa-dependencias': {
    leitura: ['mapa'],
    escrita: ['sugerir_relacao_mapa'],
    citacao: 'ferramenta', sugestao: 'mapa', dica: 'propria',
    especialidade: 'gestao',
  },
  'cali/conversa': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'A conversa é a porta do assistente, não uma área de dado: leitura, escrita e citação são declaradas na aba dona de cada ferramenta. Sugestão genérica por cargo continua na tela.',
  },
  'cali/memoria': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'propria', especialidade: 'geral',
    nota: 'Memória aprovada e visível entra no contexto citada como memória; não é ferramenta de leitura da aba e nada sensível vira memória.',
  },
  'cali/rascunhos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'propria', especialidade: 'geral',
    nota: 'Rascunho e briefing são gerados dos registros que a pessoa pode abrir, com falta declarada; nunca oficiais.',
  },
  'cali/base-indexada': {
    leitura: ['conhecimento'],
    escrita: ['artigo_base'],
    citacao: 'base-indexada', sugestao: 'documentacao',
    dica: 'propria', especialidade: 'academy',
    nota: 'Trecho só de fonte visível, com permissão da fonte conferida antes de recuperar; artigo nasce não publicado.',
  },
  'cali/controle': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'propria', especialidade: 'dados',
    nota: 'Control Center lê agregado de uso, limites e auditoria; conversa privada alheia nunca entra e chave só em variável de ambiente do servidor.',
  },
  'ideias/ideias': {
    leitura: ['ideias'],
    escrita: ['proposta_ric'],
    citacao: 'ferramenta', sugestao: 'ideias', dica: 'propria',
    especialidade: 'inovacao',
  },
  'regulamento/regulamento': {
    leitura: ['regulamento', 'conhecimento'],
    escrita: 'fora',
    citacao: 'base-indexada', sugestao: 'regulamento',
    dica: 'propria', especialidade: 'competicao',
    nota: 'Metadados, versão e tópicos para todo membro aprovado; regra do PDF só por extração conferida, sem extração a falta é declarada.',
  },
  'documentos-assinaturas/para-assinar': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Documentos e assinaturas fora por desenho: nenhuma ferramenta lê documento, resposta de campo pessoal ou assinatura, e nenhuma dica nasce da pendência. Baixar a cópia, assinar no Gov e subir a versão assinada segue na aba, pela própria pessoa.',
  },
  'documentos-assinaturas/meus-documentos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Arquivo pessoal assinado fora do assistente: PDF, recusa, dispensa e código de verificação não entram em ferramenta, contexto, memória ou provedor.',
  },
  'documentos-assinaturas/coletas': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Progresso de coleta com nomes é do responsável e do comando, na aba. O assistente não lê faltantes, respostas nem exporta estados.',
  },
  'documentos-assinaturas/modelos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Modelo e versão de documento fora do assistente: texto e campos são revisados por pessoa antes de ativar e abrir coleta.',
  },
  'formularios-pesquisas/para-responder': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Formulários e pesquisas fora por desenho: nenhuma ferramenta lê pergunta, resposta ou pendência de formulário, e nenhuma dica nasce da pendência. Responder segue na aba, pela própria pessoa.',
  },
  'formularios-pesquisas/meus-formularios': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Resumo, respostas e faltantes são de quem conduz o formulário, na aba. O assistente não lê resposta identificada nem anônima, não exporta e não lembra faltantes.',
  },
  'formularios-pesquisas/modelos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Modelo de formulário fora do assistente: perguntas são revisadas por pessoa antes de ativar e abrir.',
  },
  'prototipos/prototipos': {
    leitura: ['prototipos', 'temporadas', 'competicoes'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'prototipos', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Cadastro e edição de protótipo seguem na aba; o assistente lê a entidade.',
  },
  'subsistemas/subsistemas': {
    leitura: ['prototipos', 'membros_diretorio'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'prototipos', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Diretório sem contato nem dado sensível; liderança e núcleos são leitura.',
  },
  'engenharia/modelo-cad': {
    leitura: ['cad', 'documentos'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'cad', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Upload e associação de peça seguem na aba; a contagem da cena grava no registro ao abrir a prévia e modelo ainda não contado declara a falta.',
  },
  'engenharia/documentacao': {
    leitura: ['documentos', 'cad'],
    escrita: ['documento_rascunho'],
    citacao: 'ferramenta', sugestao: 'documentacao',
    dica: 'propria', especialidade: 'engenharia',
    nota: 'Documento nasce rascunho ou em revisão, para revisão humana.',
  },
  'engenharia/testes': {
    leitura: ['testes'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'testes', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Validação e não conformidade são leitura; requisito sem coleção é declarado, nunca inventado.',
  },
  'engenharia/conhecimento': {
    leitura: ['conhecimento', 'documentos'],
    escrita: ['artigo_base'],
    citacao: 'base-indexada', sugestao: 'documentacao',
    dica: 'propria', especialidade: 'academy',
    nota: 'Artigo nasce não publicado; não publicado fica fora da base indexada.',
  },
  'oficina-estoque/oficina': {
    leitura: ['oficina', 'estoque'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'oficina', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Cadastro, manutenção e responsabilidade de ferramenta seguem na aba.',
  },
  'oficina-estoque/estoque': {
    leitura: ['estoque', 'compras'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'estoque', dica: 'propria',
    especialidade: 'engenharia',
    nota: 'Retirada e devolução seguem na aba Estoque, com saldo nunca negativo; movimentação é leitura.',
  },
  'financeiro/financeiro': {
    leitura: ['financeiro', 'patrocinios', 'compras'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'financeiro', dica: 'propria',
    especialidade: 'financeiro',
    nota: 'Agregado para a equipe; lançamento individual e valor de patrocínio só com acesso completo. Lançamento nunca é criado pelo assistente.',
  },
  'financeiro/compras': {
    leitura: ['compras', 'estoque', 'financeiro'],
    escrita: ['solicitar_compra'],
    citacao: 'ferramenta', sugestao: 'financeiro', dica: 'propria',
    especialidade: 'financeiro',
    nota: 'Solicitação nasce solicitada; aprovação continua com quem aprova.',
  },
  'financeiro/patrocinios': {
    leitura: ['patrocinios', 'financeiro'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'financeiro', dica: 'propria',
    especialidade: 'financeiro',
    nota: 'Verba lida do registro da Gestão, sem cadastro duplicado; valor só com acesso completo e contato nunca.',
  },
  'patrocinios/patrocinios': {
    leitura: ['patrocinios'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'patrocinios', dica: 'propria',
    especialidade: 'gestao',
    nota: 'Cadastro, plano e status seguem na aba; contato nunca e valor só com acesso completo ao Financeiro.',
  },
  'equipe/membros': {
    leitura: ['membros_diretorio'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'equipe', dica: 'propria',
    especialidade: 'gestao',
    nota: 'Diretório com trajetória e aniversário só dia e mês; saúde, emergência, documentos e contato fora por desenho.',
  },
  'equipe/pilotos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'propria', especialidade: 'competicao',
    nota: 'Pilotos fora por desenho para qualquer cargo: habilitação, aptidão e treinos não entram em ferramenta, contexto, memória, dica de conteúdo ou provedor. A dica da tela é contagem de vencimento para quem já abre a aba e a pergunta sobre ela recebe a declaração de exclusão.',
  },
  'equipe/processos-seletivos': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'propria', especialidade: 'gestao',
    nota: 'Candidatos fora por desenho: dado pessoal de terceiros não entra no assistente. A dica da tela é contagem para quem já abre a aba e a pergunta sobre ela recebe a declaração de exclusão.',
  },
  'naab/naab': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'NAAB fora por desenho: nenhum registro entra em ferramenta, contexto, memória, log, embedding ou provedor, e nenhuma dica nasce dele. Dica pessoal genérica na tela não lê o NAAB.',
  },
  'competicoes/competicoes': {
    leitura: ['competicoes', 'calendario', 'regulamento', 'temporadas'],
    escrita: ['criar_evento'],
    citacao: 'ferramenta', sugestao: 'competicoes', dica: 'propria',
    especialidade: 'competicao',
  },
  'administracao/relatorios': {
    leitura: ['tarefas', 'projetos', 'financeiro'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'administracao',
    dica: 'propria', especialidade: 'dados',
    nota: 'Resumo derivado das ferramentas das áreas; exportação segue na aba, com a cerca de dado sensível da exportação.',
  },
  'administracao/configuracoes': {
    leitura: 'fora', escrita: 'fora', citacao: 'fora',
    sugestao: 'fora', dica: 'pessoais', especialidade: 'geral',
    nota: 'Perfil, senha e preferência são da pessoa e da tela; o assistente não lê nem escreve configuração da conta.',
  },
  'administracao/administracao': {
    leitura: ['administracao', 'temporadas', 'membros_diretorio'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'administracao',
    dica: 'propria', especialidade: 'gestao',
    nota: 'Só contagem e estado para quem já abre a aba; nome de cadastro pendente, justificativa e dado pessoal nunca entram. Aprovação e cargo seguem na aba.',
  },
  'administracao/status': {
    leitura: ['administracao'],
    escrita: 'fora',
    citacao: 'ferramenta', sugestao: 'administracao',
    dica: 'propria', especialidade: 'dados',
    nota: 'Status agregado da plataforma para o selo técnico; o selo sozinho não concede permissão do assistente.',
  },
};
