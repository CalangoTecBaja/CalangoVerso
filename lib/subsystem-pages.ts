// PT1 + modelo comum de página de subsistema (2026-12-25).
//
// O site antigo de Powertrain vira acervo estruturado: apresentação
// reescrita, ficha dos sete componentes com pendência declarada,
// manuais, biblioteca pesquisável, fornecedores e regulamento. Nada
// aqui é especificação oficial sem confirmação do gerente: o conteúdo
// levantado nasce marcado como acervo a confirmar.
//
// O mesmo modelo vale para os sete subsistemas. Os demais nascem com
// estrutura e pendência declarada, sem texto inventado: cada gerente
// levanta ficha, manuais, biblioteca, fornecedores e trechos do
// regulamento do próprio subsistema. Gestão troca peça por processo,
// com página por núcleo.

export interface SubsystemFichaItem {
  name: string;
  detail: string;
  pending: string;
}

export interface SubsystemManual {
  title: string;
  href: string;
  access: 'publico' | 'acervo-login';
  note: string;
}

export interface LibraryEntry {
  title: string;
  category: string;
  href: string;
  kind: 'livro-referencia' | 'artigo' | 'documento-equipe';
  exactFileLink: boolean;
}

export interface ArchiveSupplier {
  name: string;
  segment: string;
}

export interface SubsystemPageTemplate {
  slug: string;
  presentation: string;
  fichaTitle: string;
  ficha: SubsystemFichaItem[];
  manuals: SubsystemManual[];
  library: LibraryEntry[];
  suppliers: ArchiveSupplier[];
  regulationTopics: string[];
  archiveHref?: string;
  archiveLabel?: string;
  optionalBlocks: string[];
}

export const POWERTRAIN_ARCHIVE_URL =
  'https://sites.google.com/aln.senaicimatec.edu.br/powertrain-calangotecbaja';
export const POWERTRAIN_LIBRARY_URL = `${POWERTRAIN_ARCHIVE_URL}/artigos-e-pesquisas`;
export const POWERTRAIN_STORES_URL = `${POWERTRAIN_ARCHIVE_URL}/lojas`;
export const REGULATION_URL =
  'https://arquivos.saebrasil.org.br/2025/Baja%20Nacional/RATBSB_emenda_06.pdf';
export const REGULATION_LABEL =
  'Regulamento Administrativo e Técnico Baja SAE Brasil, emenda 06/2025';

const drive = (id: string) => `https://drive.google.com/file/d/${id}/view?usp=sharing`;
const gdoc = (id: string) => `https://docs.google.com/document/d/${id}/edit?usp=sharing`;

// Biblioteca levantada aba por aba: 73 títulos e categorias. Os 20
// primeiros destinos de arquivo foram transcritos um a um na análise;
// os demais apontam para a página de acervo até a extração completa,
// declarados com exactFileLink falso. Livro comercial é só referência:
// nenhum arquivo de livro entra no repositório público nem no bucket.
const LIBRARY_TITLES: Array<[string, string[]]> = [
  ['Livros', [
    'Projeto de máquinas',
    'Livro - Automotive transmission',
  ]],
  ['CVT', [
    'OTIMIZAÇÃO EXPERIMENTAL DE UM CÂMBIO CVT DE UM VEÍCULO BAJA SAE',
    'ANÁLISE DE UM SISTEMA DE RESFRIAMENTO DE UMA CVT PARA UM VEICULO BAJA SAE',
    'DESENVOLVIMENTO E VALIDAÇÃO EXPERIMENTAL DE MODELO MATEMÁTICO DE TRANSMISSÃO CONTINUAMENTE VARIÁVEL (CVT) PARA VEÍCULOS',
    'UMA ANÁLISE DA EFICIÊNCIA DE UMA TRANSMISSÃO CVT',
    'PROJETO E CONSTRUÇÃO DE UMA NOVA BANCADA DE ENSAIO DE CVT',
    'Estudo de uma transmissão CVT destinada a baja',
    'SIMULAÇÃO NUMÉRICA DO COMPORTAMENTO DINÂMICO DE UM CÂMBIO CONTINUAMENTE VARIÁVEL UTILIZADO EM VEÍCULOS DO TIPO BAJA',
    'Caracterização da Resposta Dinâmica de uma CVT por Polias Expansivas',
    'ESTUDO TEÓRICO E EXPERIMENTAL DE UMA TRANSMISSÃO CONTINUAMENTE VARIÁVEL PARA VEÍCULO BAJA SAE',
    'PROJETO DA TRANSMISSÃO DE POTÊNCIA PARA VEÍCULOS BAJA SAE UTILIZANDO DUAS CVTS',
    'ANÁLISE DE DESEMPENHO E SUBSTITUIÇÃO DE UM CÂMBIO CVT POR CÂMBIO DE RELAÇÕES FIXAS DE 3 VELOCIDADES PARA PROTÓTIPO',
    'ANÁLISE CINEMÁTICA E DINÂMICA DE UMA TRANSMISSÃO CONTINUAMENTE VARIÁVEL',
    'MODELAGEM COMPUTACIONAL DO FUNCIONAMENTO DE UMA TRANSMISSÃO CONTINUAMENTE VARIÁVEL (CVT) APLICADA EM UM PROTÓTIPO DO TI',
    'Instruções de trabalho para substituição da correia em V',
    'Resfriamento de CVT para protótipos baja',
    'Relatório Resumido: Cálculo da Correia em Transmissão CVT',
    'Desenvolvimento de um sistema de arrefecimento para câmbios CVT utilizados em protótipos BAJA SAE',
    'Relatório exemplos de utilização de ventoinha CVT',
  ]],
  ['Motor', [
    'Curva motor Briggs Stratton - série 19',
    'DESENVOLVIMENTO DE UM MECANISMO PARA TESTES DE TORQUE E POTÊNCIA DE MOTORES',
    'Desenvolvimento de uma Bancada de Testes para Motores a Combustão Interna',
  ]],
  ['Sistema completo', [
    'Lições aprendidas - 2017',
    'Banner Carpoeira - 2018',
    'Desafio 4x4 para competição sae brasil 2020',
    'ESTUDO DE VIABILIDADE DE UMA TRANSMISSÃO 4X4 AWD EM UM VEÍCULO BAJA SAE FUNDAMENTADO NA DINÂMICA VEICULAR',
    'DETERMINATION OF THE TYPE OF TRANSMISSION SHAFT FOR A BAJA SAE PROTOTYPE FROM THE MVP METHODOLOGY',
    'PROJETO DE UM SISTEMA DE TRAÇÃO 4X4 PARA UM VEÍCULO OFF- ROAD DO TIPO BAJA',
    'Desenvolvimento de um método para levantamento de tecnologias de materiais empregados no trem de força automotivo',
    'ANÁLISE DA EFICIÊNCIA TRATÓRIA DE UM VEÍCULO OFF-ROAD TIPO BAJA',
    'Simulação de um trocador de calor casco e tubos com fluido turbulento utilizando código CFD',
    'Relatório de Projeto UFMT Baja SAE: Bajacaré III',
    'Definições Básicas Sistema de Powertrain: Caixa de Redução, sistema homocinetico, Cálculos, Suportes',
    'Análise e Sensoriamento dos Parâmetros de Funcionamento do Sistema Powertrain de Um Veículo Baja SAE',
    'AVALIAÇÃO DA EFICIÊNCIA DO SISTEMA DE TRANSMISSÃO UTILIZADO EM PROTÓTIPOS BAJA SAE',
    'PROJETO DE VARIADOR DE VELOCIDADES ESCALONADO DE DUAS MARCHAS PARA PROTÓTIPO BAJA SAE',
    'APLICAÇÃO DE UMA METODOLOGIA DE PROJETO DE PRODUTO PARA CONCEPÇÃO E DIMENSIONAMENTO DE UMA CAIXA DE TRANSMISSÃO',
    'DIMENSIONAMENTO DE COMPONENTES DE TRANSMISSÃO PARA UM PROTÓTIPO BAJA SAE',
    'PROJETO DE DINAMÔMETRO PARA ENSAIOS DE MCI DE PEQUENO PORTE',
    'PROJETO PRELIMINAR DE UM SISTEMA DE TRAÇÃO 4X4 APLICADO A UM VEÍCULO BAJA SAE',
    'Cálculo do torque para transpor obstáculos',
    'DIMENSIONAMENTO DO SISTEMA DE TRANSMISSÃO MECÂNICA PARA O VEÍCULO BAJA UNIVATES',
    'Análise e Sensoriamento dos Parâmetros de Funcionamento do Sistema Powertrain de Um Veículo Baja SAE',
    'ANÁLISE E DEFINIÇÃO DE UMA TRANSMISSÃO FIXA PARA UM PROTÓTIPO TIPO BAJA',
    'Resumo: Resistência do parafuso para fixação do suporte dos diferenciais',
    'Análise Fluidodinâmica Computacional Para Otimização Do Desempenho De Um Veículo Baja SAE',
    'DETERMINAÇÃO DAS RELACÕES DE TRANSMISSÃO PARA UM PROTÓTIPO BAJA SAE',
    'Dimensionamento do sistema de transmissão mecânica',
    'ANÁLISE DE TRANSMISSÃO 4X4 APLICADA EM UM MODELO 4X2 BAJA SAE',
    'Proteção dos componentes de powertrain (Estudo de Materiais)',
    'Relatório Resumido: Angulação do pedal',
  ]],
  ['Caixa de redução', [
    'Relatório - Caixa de redução - 2018',
    'PROJETO DE CAIXA DE REDUÇÃO DE VELOCIDADE POR CORREIA SINCRONIZADORA PARA VEÍCULO BAJA SAE®',
    'PROJETO DE CAIXA DE REDUÇÃO POR ENGRENAGENS PARA VEÍCULO BAJA SAE E IMPACTO DA INÉRCIA ROTACIONAL DOS COMPONENTES',
    'DIMENSIONAMENTO DE UMA CAIXA DE REDUÇÃO FIXA',
    'Desenvolvimento de flange do eixo de saída da caixa de redução de um veículo fora de estrada',
    'Desenvolvimento de caixa de redução para veículo Baja SAE',
    'DIMENSIONAMENTO DE UM VARIADOR DE VELOCIDADE ESCALONADO DE DUAS MARCHAS PARA UM VEÍCULO BAJA',
  ]],
  ['Homocinética', [
    'Dimensionamento e metodologia de projeto para semi árvores de transmissão e juntas universais aplicadas',
    'ESTUDO DE CASO: COMPARATIVO DE VIDA EM FADIGA DE SEMI- EIXO AUTOMOTIVO',
    'Definição do eixo de transmissão para um protótipo BAJA SAE a partir da metodologia MVP',
    'Manual de manutenção - Juntas homocinéticas',
    'Análise do semieixo homocinético',
    'Resumo: Substituição dos semi-eixos traseiros de eixo cardan para homocinética',
    'Pesquisa Juntas homocinéticas',
  ]],
  ['Diferencial', [
    'Diferenciais - Análise de falhas',
    'Resumo: Um estudo sobre a substituição da caixa de redução por 3 diferenciais e tipos de diferenciais para substituição',
  ]],
  ['Tanque de combustível', [
    'SISTEMA DE MEDIÇÃO DE NÍVEL DE COMBUSTÍVEL PARA UM CARRO BAJA SAE',
  ]],
  ['Cardan', [
    'Cardan - Análise de falhas',
    'Manual de lubrificação - Cardan',
  ]],
  ['Telemetria', [
    'Telemetria de um veículo Baja SAE através de rede CAN',
    'IMPLEMENTAÇÃO DE TELEMETRIA NO VEÍCULO DA EQUIPE CERRADO BAJA SAE',
  ]],
];

// Destinos exatos transcritos na análise, na ordem da página. Os dois
// livros citados no acervo (Shigley e Norton) entram só como
// referência, sem redistribuição de arquivo.
const LIBRARY_EXACT_HREFS: string[] = [
  drive('1JC6zTgUfHJVmFiXzKN8ukkCQXqNB48f6'),
  drive('1efFW4R4dl6UfEOE6ORAHHiQ7i_-dr_ej'),
  drive('1wCxhfHuLklnd3SJGrfMO3NRKtOHqkGGM'),
  drive('1cMsO-f-y20V1HKzBLpYyBRleMpFnwKh_'),
  drive('1sb6dVx6jrZ5G09tXCYfTlpTX10QLN0B3'),
  drive('1qidToFA4citT7Dh1mhPY2hAOw2744CRf'),
  drive('1zHoDKpAL50vxPShUfSdDPD8TYcvKfOaz'),
  drive('15_qbeQBEJYdkDvmjcf-iRk5UqTTZ5_cS'),
  drive('1fTr1M44eNOi15j4iFv6u-bVkFbapyjLF'),
  drive('1mBdeLDJeihCIMQzjldqB4EtvIry7INHx'),
  drive('1R6oFSdIbrfzm3IPGoVBCIblfmllPz_J0'),
  drive('1jo3BNge0pte-lxlCRH4VTmuJac0bGepq'),
  drive('1Ik7QcSyn8wIoDxxAGmwR8Sg0QnV1Ull6'),
  drive('16JmxN5VgDbd7cj1pfJtz1cMwuRBdbakX'),
  drive('1L3s76o2aDgBWMKnv2kHuXWmJ8RamOUbN'),
  drive('1t3DJdkB4xe_yxbLjlZK5OqvOoaNPL3zd'),
  drive('13BaDIkunwfsZkdkhXNdpkeFkLuhV3Lkv'),
  gdoc('1wiiYOmA-PPfsNF8fXNEon8W5DH2TuhSC'),
  drive('1NbhmoxO2_E6zt2k2hoAMBD55SjvdbkXk'),
  gdoc('1nIE5hffNG8XtOOP3P09oO6UxCkP5ZErs'),
];

export const POWERTRAIN_LIBRARY: LibraryEntry[] = (() => {
  const entries: LibraryEntry[] = [];
  let index = 0;
  for (const [category, titles] of LIBRARY_TITLES) {
    for (const title of titles) {
      const exact = LIBRARY_EXACT_HREFS[index];
      entries.push({
        title,
        category,
        href: exact ?? POWERTRAIN_LIBRARY_URL,
        kind: category === 'Livros' ? 'livro-referencia' : 'artigo',
        exactFileLink: Boolean(exact),
      });
      index += 1;
    }
  }
  return entries;
})();

export const POWERTRAIN_SUPPLIERS: ArchiveSupplier[] = [
  { name: 'Universitária', segment: 'Impressões' },
  { name: 'Casa da cópia', segment: 'Impressões' },
  { name: 'Wagner parafusos', segment: 'Parafusos' },
  { name: 'CBP parafusos', segment: 'Parafusos' },
  { name: 'Robshow', segment: 'Rolamentos e retentores' },
  { name: 'Cobra rolamentos', segment: 'Rolamentos e retentores' },
  { name: 'BME Retentores', segment: 'Rolamentos e retentores' },
  { name: 'Lumo', segment: 'Tarugos, chapas e blocos' },
  { name: 'H Metais', segment: 'Tarugos, chapas e blocos' },
  { name: 'Distak ferro', segment: 'Tarugos, chapas e blocos' },
  { name: 'Bahia Ferro', segment: 'Tarugos, chapas e blocos' },
  { name: 'Mundo dos retentores', segment: 'Anel travante' },
  { name: 'Talbike', segment: 'Cabo de embreagem de bicicleta, corrugado e conexões' },
  { name: 'Casa eloy', segment: 'Trava capa CVT' },
  { name: 'Fimac soluções', segment: 'Mangueira de combustível' },
  { name: 'Mille autopeças', segment: 'Anilha de borracha para vedação de mangueira' },
];

const pendingFicha = (names: string[]): SubsystemFichaItem[] =>
  names.map((name) => ({
    name,
    detail: 'Estrutura criada pelo modelo comum.',
    pending: 'Ficha a levantar pelo gerente e pelo líder do subsistema.',
  }));

export const SUBSYSTEM_PAGE_TEMPLATES: Record<string, SubsystemPageTemplate> = {
  powertrain: {
    slug: 'powertrain',
    presentation:
      'Projeta, desenvolve e otimiza o sistema de transmissão e tração do carro: motor, CVT, diferenciais e eixos dimensionados para potência, durabilidade e eficiência nas condições da competição off-road, com testes de validação e manutenção rápida em prova.',
    fichaTitle: 'Ficha técnica',
    ficha: [
      {
        name: 'Motor',
        detail: 'Briggs & Stratton Vanguard 10 HP, monocilíndrico, 4 tempos, 305 cc, gasolina, 10 hp a 3600 rpm, torque máximo de 1,87 kgf·m a 2600 rpm e massa de 21,7 kg, conforme o site antigo.',
        pending: 'Confirmar com o gerente se é o motor do carro atual e completar admissão, escape, restritor e limite de rotação vigentes.',
      },
      {
        name: 'CVT',
        detail: 'Comet 780 com polia motora e movida, correia trapezoidal de borracha e relação de 0,43 a 3,0, com calibração por massa dos pesos, molas e pré-carga, conforme o site antigo.',
        pending: 'Confirmar calibração atual, correia em uso e procedimento de troca e alinhamento.',
      },
      {
        name: 'Diferenciais',
        detail: 'Diferenciais de engrenagens cônicas dianteiro e traseiro no arranjo 4x4 descrito no site antigo, com carcaça, rolamentos, retentores e óleo.',
        pending: 'Campos xxx do site antigo: modelo, relação de redução e especificações a completar e confirmar.',
      },
      {
        name: 'Homocinéticas',
        detail: 'Juntas homocinéticas ligando diferenciais às rodas, com coifas e graxa e inspeção de folga e ruído, conforme o site antigo.',
        pending: 'Modelo, dimensões e procedimento de troca de coifa a completar.',
      },
      {
        name: 'Tanque de combustível',
        detail: 'Tanque com tampa, respiro, mangueiras e filtro, com cuidados de vedação e fixação conforme o regulamento, segundo o site antigo.',
        pending: 'Capacidade, modelo e fixação atual a completar.',
      },
      {
        name: 'Cardan central',
        detail: 'Eixo cardan central do 4x4 com cruzetas e flange, balanceamento, ângulos de trabalho e lubrificação das cruzetas, conforme o site antigo.',
        pending: 'Medidas, ângulos e intervalo de manutenção a confirmar.',
      },
      {
        name: 'Acoplamento',
        detail: 'Acoplamentos entre motor, CVT, caixa e diferenciais, com alinhamento, parafusos e inspeção, conforme o site antigo.',
        pending: 'Tipos em uso, torques e especificações a completar.',
      },
    ],
    manuals: [
      {
        title: 'Manual do motor',
        href: drive('1fmOLPO7psUYxLFvHNsenFYgIRYdj8ByK'),
        access: 'acervo-login',
        note: 'Link de acervo atrás de login. Extrair com conta institucional e guardar no bucket privado.',
      },
      {
        title: 'Manual da CVT',
        href: drive('15HmleazI20Zko6TVcE479GBoOfmvQfA1'),
        access: 'acervo-login',
        note: 'Link de acervo atrás de login. Extrair com conta institucional e guardar no bucket privado.',
      },
      {
        title: 'Catálogo de cardans Spicer e Dana',
        href: drive('17Nh4U_q0LWNQ3tl8JquasUnzfj7ER8bU'),
        access: 'publico',
        note: 'Manual público ligado do acervo. Guardar cópia só com direito confirmado.',
      },
    ],
    library: POWERTRAIN_LIBRARY,
    suppliers: POWERTRAIN_SUPPLIERS,
    regulationTopics: [
      'Motor permitido, restritor de admissão e limite de rotação',
      'Sistema de combustível, tanque e fixação',
      'Proteções de transmissão e partes móveis',
      'Inspeção técnica do conjunto motriz',
    ],
    archiveHref: POWERTRAIN_ARCHIVE_URL,
    archiveLabel: 'Site antigo de Powertrain',
    optionalBlocks: ['Plano de testes', 'Gráficos de desempenho'],
  },
  'suspensao-direcao': {
    slug: 'suspensao-direcao',
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha técnica',
    ficha: pendingFicha(['Amortecedores', 'Molas', 'Bandejas', 'Caixa de direção', 'Geometria']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Direção e curso de suspensão', 'Proteções e inspeção do conjunto'],
    optionalBlocks: ['Plano de testes', 'Gráficos de desempenho'],
  },
  freios: {
    slug: 'freios',
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha técnica',
    ficha: pendingFicha(['Pinças', 'Discos', 'Cilindro mestre', 'Linhas', 'Pedal']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Sistema de frenagem e prova de frenagem', 'Linhas, fixação e inspeção'],
    optionalBlocks: ['Plano de testes', 'Gráficos de desempenho'],
  },
  eletronica: {
    slug: 'eletronica',
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha técnica',
    ficha: pendingFicha(['Bateria', 'Chicote', 'Sensores', 'Telemetria', 'Painel']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Sistema elétrico e bateria', 'Interruptores e segurança elétrica'],
    optionalBlocks: ['Plano de testes', 'Telemetria'],
  },
  estrutura: {
    slug: 'estrutura',
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha técnica',
    ficha: pendingFicha(['Gaiola', 'Tubos', 'Soldas', 'Chassi', 'Proteções']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Gaiola, tubos e soldas', 'Cinto, assento e proteções do piloto'],
    optionalBlocks: ['Plano de testes', 'Inspeção estrutural'],
  },
  'calculo-estrutural': {
    slug: 'calculo-estrutural',
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha de simulação',
    ficha: pendingFicha(['Modelos', 'Malhas', 'Cargas', 'Critérios', 'Relatórios de simulação']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Requisitos estruturais do regulamento', 'Critérios de validação e correlação'],
    optionalBlocks: ['Indicadores de massa e rigidez', 'Correlação simulação e ensaio'],
  },
  gestao: {
    slug: 'gestao',
    presentation: 'Gestão organiza a equipe por núcleos, cada um com líder próprio sob o mesmo gerente. Página de processo por núcleo, sem ficha de pessoa.',
    fichaTitle: 'Ficha de processo',
    ficha: pendingFicha([
      'Recursos Humanos',
      'Patrocínios e Parcerias',
      'Marketing, Comunicação e Eventos',
      'Financeiro, Compras e Logística',
      'Planejamento Estratégico e Gestão de Projetos',
      'Qualidade, Processos e Gestão do Conhecimento',
    ]),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Inscrição, prazos e documentação da equipe', 'Regras administrativas da competição'],
    optionalBlocks: ['Indicadores por núcleo'],
  },
};

export const GESTAO_NUCLEO_PAGE_TEMPLATES: Record<string, {
  presentation: string;
  processItems: string[];
  regulationTopics: string[];
  closedArea: boolean;
}> = {
  'recursos-humanos': {
    presentation: 'Processos de entrada, acompanhamento e saída de membros. Publica processo, nunca ficha de pessoa.',
    processItems: ['Processo seletivo', 'Onboarding', 'Acompanhamento e efetivação'],
    regulationTopics: ['Documentação e elegibilidade da equipe'],
    closedArea: true,
  },
  'patrocinios-parcerias': {
    presentation: 'Captação, relacionamento e contrapartidas com patrocinadores e parceiros.',
    processItems: ['Prospecção', 'Proposta e contrato', 'Contrapartidas e prestação de contas'],
    regulationTopics: ['Identidade visual e exposição de marca no carro'],
    closedArea: false,
  },
  'marketing-comunicacao-eventos': {
    presentation: 'Comunicação da equipe, conteúdo, eventos e presença pública.',
    processItems: ['Calendário de conteúdo', 'Cobertura de competição', 'Eventos e seletivo'],
    regulationTopics: ['Uso de marca e comunicação oficial'],
    closedArea: false,
  },
  'financeiro-compras-logistica': {
    presentation: 'Orçamento, compras, fornecedores, transporte e logística de competição.',
    processItems: ['Orçamento por subsistema', 'Compras e fornecedores', 'Logística de viagem e box'],
    regulationTopics: ['Custos, inscrição e prazos administrativos'],
    closedArea: true,
  },
  'planejamento-estrategico-gestao-projetos': {
    presentation: 'Cronograma da temporada, marcos, riscos e integração entre subsistemas.',
    processItems: ['Cronograma e marcos', 'Gestão de riscos', 'Integração entre subsistemas'],
    regulationTopics: ['Prazos de inscrição e entregas da competição'],
    closedArea: false,
  },
  'qualidade-processos-gestao-conhecimento': {
    presentation: 'Processos, não conformidades, lições aprendidas e base de conhecimento.',
    processItems: ['Procedimentos e checklists', 'Não conformidades', 'Lições aprendidas e conhecimento'],
    regulationTopics: ['Inspeção técnica e conformidade'],
    closedArea: false,
  },
};

export function subsystemPageTemplate(
  subsystem: { slug?: string | null; name?: string | null } | null | undefined,
): SubsystemPageTemplate {
  const slug = subsystem?.slug ?? '';
  return SUBSYSTEM_PAGE_TEMPLATES[slug] ?? {
    slug,
    presentation: 'Página no modelo comum. Apresentação a escrever pelo gerente do subsistema.',
    fichaTitle: 'Ficha técnica',
    ficha: pendingFicha(['Componentes ou processos']),
    manuals: [], library: [], suppliers: [],
    regulationTopics: ['Trechos do regulamento a destacar pelo gerente'],
    optionalBlocks: [],
  };
}

export function searchLibrary(
  entries: readonly LibraryEntry[],
  query: string,
  category?: string,
): LibraryEntry[] {
  const fold = (value: string) => value.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const q = fold(query.trim());
  return entries.filter((entry) =>
    (!category || entry.category === category)
    && (!q || fold(`${entry.title} ${entry.category}`).includes(q)));
}
