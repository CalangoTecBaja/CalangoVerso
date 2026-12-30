// Dimensionamento do sistema de freio (planilha
// Dimensionamento_Freio_Baja.xlsx, abas Dados de Entrada, Calculos,
// Verificacao, Relatorio e Legenda). Modulo puro: entradas, formulas,
// criterios e status vem da planilha, sem constante inventada.
// Hipoteses da planilha: frenagem no limite do grip, cilindro mestre
// tandem sem barra de balanco com a mesma pressao frente e tras,
// atrito nas duas faces do disco, sem perdas hidraulicas, inercia
// das rodas nem resistencia do ar.

import { fmtNumber } from './format';

export type BrakeInputStatus = 'OK' | 'CONFERIR' | 'MEDIR';

export interface BrakeInputs {
  massa: number;
  gravidade: number;
  raioPneu: number;
  entreEixos: number;
  xcg: number;
  ycg: number;
  muProjeto: number;
  muPista: number;
  relacaoPedal: number;
  diametroCilindroMestre: number;
  raioEfetivoDianteiro: number;
  raioEfetivoTraseiro: number;
  diametroPistaoDianteiro: number;
  diametroPistaoTraseiro: number;
  pistoesDianteiro: number;
  pistoesTraseiro: number;
  muPastilha: number;
  pincasDianteiro: number;
  pincasTraseiro: number;
  velocidadeMaxima: number;
  forcaMaximaPedal: number;
  margemMinima: number;
}

export type BrakeInputKey = keyof BrakeInputs;
export type BrakeInputStatuses = Record<BrakeInputKey, BrakeInputStatus>;

export interface BrakeField {
  key: BrakeInputKey;
  label: string;
  symbol: string;
  unit: string;
  group: string;
  hint: string;
  source: string;
  refMin?: number;
  refMax?: number;
  step: string;
  integer?: boolean;
}

export const BRAKE_FIELDS: BrakeField[] = [
  { key: 'massa', label: 'Massa do protótipo com piloto', symbol: 'm', unit: 'kg', group: 'Carro e centro de gravidade', hint: 'Massa total do carro pronto para correr, com piloto.', source: 'Balança sob cada roda com piloto dentro.', refMin: 250, refMax: 340, step: '1' },
  { key: 'gravidade', label: 'Aceleração da gravidade', symbol: 'g', unit: 'm/s²', group: 'Carro e centro de gravidade', hint: 'Transforma massa em peso.', source: 'Constante física.', step: '0.01' },
  { key: 'raioPneu', label: 'Raio de rolamento do pneu', symbol: 'R', unit: 'm', group: 'Carro e centro de gravidade', hint: 'Centro da roda até o chão com o carro carregado.', source: 'Medir do centro do cubo até o chão com carro e piloto.', refMin: 0.25, refMax: 0.3, step: '0.0001' },
  { key: 'entreEixos', label: 'Distância entre eixos', symbol: 'L', unit: 'm', group: 'Carro e centro de gravidade', hint: 'Eixo dianteiro ao traseiro. Maior, menos mergulho ao frear.', source: 'Trena no carro ou CAD.', refMin: 1.3, refMax: 1.6, step: '0.01' },
  { key: 'xcg', label: 'Distância do eixo dianteiro ao CG', symbol: 'Xcg', unit: 'm', group: 'Carro e centro de gravidade', hint: 'Define quanto peso fica em cada eixo. Xcg = L x peso traseiro dividido pelo peso total.', source: 'Pesar os eixos. A planilha alerta que 1,1067 m com L de 1,35 m põe 82% do peso na traseira: conferir a referência.', step: '0.0001' },
  { key: 'ycg', label: 'Altura do CG ao chão', symbol: 'Ycg', unit: 'm', group: 'Carro e centro de gravidade', hint: 'CG alto joga mais peso para a frente na frenagem.', source: 'Medir ou calcular pelo CAD conferido.', refMin: 0.45, refMax: 0.6, step: '0.01' },
  { key: 'muProjeto', label: 'Atrito pneu e chão, projeto', symbol: 'μ', unit: '', group: 'Piso e critérios', hint: 'Pior caso para dimensionar: 1,0 é asfalto bom e exige mais do freio.', source: 'Critério de projeto da planilha: 1,0.', refMin: 0.9, refMax: 1, step: '0.01' },
  { key: 'muPista', label: 'Atrito pneu e chão, teste ou pista', symbol: 'μ pista', unit: '', group: 'Piso e critérios', hint: 'Grip do piso real do teste. Terra e cascalho ficam perto de 0,6 a 0,8 na planilha.', source: 'Estimativa do piso, calibrável no travamento.', refMin: 0.5, refMax: 0.9, step: '0.01' },
  { key: 'forcaMaximaPedal', label: 'Força máxima aceitável no pedal', symbol: 'Fpé,máx', unit: 'N', group: 'Piso e critérios', hint: 'Limite de conforto do piloto, não a força máxima que ele consegue.', source: 'Critério de projeto, referência comum de 300 a 450 N na planilha.', refMin: 300, refMax: 450, step: '1' },
  { key: 'margemMinima', label: 'Margem de segurança mínima desejada', symbol: 'Mmín', unit: 'x', group: 'Piso e critérios', hint: 'Pressão que deve sobrar além do necessário para travar. 1,2 é 20% de folga.', source: 'Critério de projeto da planilha.', refMin: 1.2, refMax: 1.5, step: '0.01' },
  { key: 'velocidadeMaxima', label: 'Velocidade máxima', symbol: 'Vmax', unit: 'km/h', group: 'Piso e critérios', hint: 'Velocidade de onde o carro precisa parar no pior caso.', source: 'Informado pela equipe.', refMin: 45, refMax: 60, step: '0.01' },
  { key: 'relacaoPedal', label: 'Relação do pedal', symbol: 'Rp', unit: '', group: 'Pedal e cilindro mestre', hint: 'Quantas vezes o pedal multiplica a força do pé. Maior alivia o pedal e aumenta o curso.', source: 'Braço do pé dividido pelo braço da haste, medido no CAD.', refMin: 4, refMax: 7, step: '0.001' },
  { key: 'diametroCilindroMestre', label: 'Diâmetro do pistão do cilindro mestre', symbol: 'Dmc', unit: 'mm', group: 'Pedal e cilindro mestre', hint: 'Menor gera mais pressão com a mesma força, com mais curso.', source: 'Conferido na peça: 19,05 mm, três quartos de polegada.', refMin: 15.87, refMax: 19.05, step: '0.01' },
  { key: 'raioEfetivoDianteiro', label: 'Raio efetivo do disco dianteiro', symbol: 'Re,d', unit: 'mm', group: 'Pinças e discos', hint: 'Centro do disco até o meio da pastilha. Maior gera mais torque.', source: 'Raio externo mais raio interno da faixa de contato, dividido por dois. Estimado pela foto: conferir medindo.', refMin: 70, refMax: 110, step: '0.1' },
  { key: 'raioEfetivoTraseiro', label: 'Raio efetivo do disco traseiro', symbol: 'Re,t', unit: 'mm', group: 'Pinças e discos', hint: 'Centro do disco até o meio da pastilha, atrás.', source: 'Mesmo disco da dianteira na planilha. Conferir medindo.', refMin: 70, refMax: 110, step: '0.1' },
  { key: 'diametroPistaoDianteiro', label: 'Diâmetro do pistão da pinça dianteira', symbol: 'Dp,d', unit: 'mm', group: 'Pinças e discos', hint: 'Maior gera mais força de aperto.', source: 'Paquímetro na pinça.', refMin: 25, refMax: 38, step: '0.1' },
  { key: 'diametroPistaoTraseiro', label: 'Diâmetro do pistão da pinça traseira', symbol: 'Dp,t', unit: 'mm', group: 'Pinças e discos', hint: 'Maior gera mais força de aperto. Menor atrás ajuda no balanço com tandem.', source: 'Paquímetro na pinça.', refMin: 25, refMax: 38, step: '0.1' },
  { key: 'pistoesDianteiro', label: 'Pistões por pinça dianteira, um lado', symbol: 'np,d', unit: '', group: 'Pinças e discos', hint: 'Pinça flutuante normalmente tem um.', source: 'Conferido pela equipe: flutuante de um pistão.', refMin: 1, refMax: 2, step: '1', integer: true },
  { key: 'pistoesTraseiro', label: 'Pistões por pinça traseira, um lado', symbol: 'np,t', unit: '', group: 'Pinças e discos', hint: 'Pinça flutuante normalmente tem um.', source: 'Conferido pela equipe: flutuante de um pistão.', refMin: 1, refMax: 2, step: '1', integer: true },
  { key: 'muPastilha', label: 'Atrito pastilha e disco', symbol: 'μp', unit: '', group: 'Pinças e discos', hint: 'Quanto a pastilha agarra o disco.', source: 'Catálogo do fabricante. Típico de 0,3 a 0,4 na planilha.', refMin: 0.3, refMax: 0.45, step: '0.01' },
  { key: 'pincasDianteiro', label: 'Pinças no eixo dianteiro', symbol: 'nd', unit: '', group: 'Pinças e discos', hint: 'Uma pinça por roda dianteira.', source: 'Informado pela equipe.', step: '1', integer: true },
  { key: 'pincasTraseiro', label: 'Pinças no eixo traseiro', symbol: 'nt', unit: '', group: 'Pinças e discos', hint: 'Uma pinça por roda traseira.', source: 'Informado pela equipe.', step: '1', integer: true },
];

export const BRAKE_DEFAULT_INPUTS: BrakeInputs = {
  massa: 340, gravidade: 9.81, raioPneu: 0.2664, entreEixos: 1.35,
  xcg: 1.1067, ycg: 0.58, muProjeto: 1, muPista: 0.7,
  relacaoPedal: 4.565, diametroCilindroMestre: 19.05,
  raioEfetivoDianteiro: 90, raioEfetivoTraseiro: 90,
  diametroPistaoDianteiro: 30, diametroPistaoTraseiro: 30,
  pistoesDianteiro: 1, pistoesTraseiro: 1, muPastilha: 0.3,
  pincasDianteiro: 2, pincasTraseiro: 2, velocidadeMaxima: 52.97,
  forcaMaximaPedal: 450, margemMinima: 1.2,
};

export const BRAKE_DEFAULT_STATUSES: BrakeInputStatuses = {
  massa: 'OK', gravidade: 'OK', raioPneu: 'OK', entreEixos: 'CONFERIR',
  xcg: 'CONFERIR', ycg: 'CONFERIR', muProjeto: 'OK', muPista: 'OK',
  relacaoPedal: 'OK', diametroCilindroMestre: 'OK',
  raioEfetivoDianteiro: 'CONFERIR', raioEfetivoTraseiro: 'CONFERIR',
  diametroPistaoDianteiro: 'OK', diametroPistaoTraseiro: 'OK',
  pistoesDianteiro: 'OK', pistoesTraseiro: 'OK', muPastilha: 'OK',
  pincasDianteiro: 'OK', pincasTraseiro: 'OK', velocidadeMaxima: 'OK',
  forcaMaximaPedal: 'OK', margemMinima: 'OK',
};

export type BrakeCheckStatus = 'OK' | 'ATENÇÃO' | 'PROBLEMA' | 'INFO'
  | 'AUMENTAR' | 'REDUZIR';

export interface BrakeCheck {
  label: string;
  value: number;
  unit: string;
  limit: string;
  status: BrakeCheckStatus;
  why: string;
  action: string;
}

export interface BrakeDiagnostic {
  question: string;
  status: BrakeCheckStatus;
  explanation: string;
}

export interface BrakeComparison {
  label: string;
  value: number;
  unit: string;
  refMin: number;
  refMax: number;
  evaluation: 'BOM' | 'ABAIXO' | 'ACIMA' | 'BAIXA' | 'NÃO TRAVA' | 'SOBRANDO';
  meaning: string;
  percent?: boolean;
}

export interface BrakeStep {
  code: string;
  label: string;
  formula: string;
  value: number;
  unit: string;
  meaning: string;
}

export interface BrakeResult {
  errors: string[];
  steps: { part: string; steps: BrakeStep[] }[];
  values: Record<string, number>;
  checks: BrakeCheck[];
  diagnostics: BrakeDiagnostic[];
  comparisons: BrakeComparison[];
  overall: string;
  overallStatus: 'OK' | 'ATENÇÃO' | 'PROBLEMA';
  uncertainCount: number;
}

const fmt = (value: number, digits = 0) => fmtNumber(value, {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});

export function brakeInputEvaluation(
  field: BrakeField, value: number,
): 'BOM' | 'ABAIXO' | 'ACIMA' | 'sem referência' {
  if (field.refMin === undefined || field.refMax === undefined) {
    return 'sem referência';
  }
  if (value < field.refMin) return 'ABAIXO';
  if (value > field.refMax) return 'ACIMA';
  return 'BOM';
}

export function validateBrakeInputs(inputs: BrakeInputs): string[] {
  const errors: string[] = [];
  for (const field of BRAKE_FIELDS) {
    const value = inputs[field.key];
    if (!Number.isFinite(value)) {
      errors.push(`${field.label}: informe um número.`);
    } else if (field.integer && (!Number.isInteger(value) || value < 1)) {
      errors.push(`${field.label}: precisa ser inteiro de pelo menos 1.`);
    } else if (value <= 0) {
      errors.push(`${field.label}: precisa ser maior que zero.`);
    }
  }
  if (Number.isFinite(inputs.xcg) && Number.isFinite(inputs.entreEixos)
    && inputs.xcg >= inputs.entreEixos) {
    errors.push('Distância do eixo dianteiro ao CG precisa ser menor que a distância entre eixos, senão o CG fica fora dos eixos e a conta de carga não vale.');
  }
  return errors;
}

export function computeBrakeSizing(
  inputs: BrakeInputs, statuses: BrakeInputStatuses,
): BrakeResult {
  const errors = validateBrakeInputs(inputs);
  const uncertainCount = BRAKE_FIELDS
    .filter((field) => statuses[field.key] !== 'OK').length;
  if (errors.length > 0) {
    return {
      errors, steps: [], values: {}, checks: [], diagnostics: [],
      comparisons: [], overall: 'Corrija as entradas para calcular.',
      overallStatus: 'PROBLEMA', uncertainCount,
    };
  }
  const i = inputs;
  // Parte A: o que o freio entrega com a forca maxima aceitavel.
  const forcaHaste = i.forcaMaximaPedal * i.relacaoPedal;
  const areaCilindro = Math.PI * (i.diametroCilindroMestre / 1000) ** 2 / 4;
  const pressaoGerada = forcaHaste / areaCilindro / 100000;
  const areaPistaoD = i.pistoesDianteiro
    * Math.PI * (i.diametroPistaoDianteiro / 1000) ** 2 / 4;
  const areaPistaoT = i.pistoesTraseiro
    * Math.PI * (i.diametroPistaoTraseiro / 1000) ** 2 / 4;
  const apertoD = pressaoGerada * 100000 * areaPistaoD;
  const apertoT = pressaoGerada * 100000 * areaPistaoT;
  const torqueD = 2 * i.muPastilha * apertoD * i.raioEfetivoDianteiro / 1000;
  const torqueT = 2 * i.muPastilha * apertoT * i.raioEfetivoTraseiro / 1000;
  const fPneuD = torqueD / i.raioPneu;
  const fPneuT = torqueT / i.raioPneu;
  const fTotal = i.pincasDianteiro * fPneuD + i.pincasTraseiro * fPneuT;
  const ganho = fPneuD / i.forcaMaximaPedal;
  // Parte B: cargas e limite do pneu, projeto e pista.
  const peso = i.massa * i.gravidade;
  const b = i.entreEixos - i.xcg;
  const cargaFrente = peso * b / i.entreEixos;
  const cargaTras = peso * i.xcg / i.entreEixos;
  const pctFrenteParado = cargaFrente / peso;
  const ycgSobreL = i.ycg / i.entreEixos;
  const desaceleracao = i.muProjeto * i.gravidade;
  const transferencia = peso * i.ycg / i.entreEixos * i.muProjeto;
  const cargaFrenteDin = cargaFrente + transferencia;
  const cargaTrasDin = cargaTras - transferencia;
  const pctFrenteFreando = cargaFrenteDin / peso;
  const fMaxD = i.muProjeto * cargaFrenteDin / i.pincasDianteiro;
  const fMaxT = i.muProjeto * cargaTrasDin / i.pincasTraseiro;
  const transferenciaPista = peso * i.ycg / i.entreEixos * i.muPista;
  const cargaFrentePista = cargaFrente + transferenciaPista;
  const cargaTrasPista = cargaTras - transferenciaPista;
  const fMaxDPista = i.muPista * cargaFrentePista / i.pincasDianteiro;
  const fMaxTPista = i.muPista * cargaTrasPista / i.pincasTraseiro;
  // Parte C: margem, pressao e forca para travar.
  const margemD = fPneuD / fMaxD;
  const margemT = fPneuT / fMaxT;
  const margem = Math.min(margemD, margemT);
  const margemDPista = fPneuD / fMaxDPista;
  const margemTPista = fPneuT / fMaxTPista;
  const margemPista = Math.min(margemDPista, margemTPista);
  const torqueTravarD = fMaxD * i.raioPneu;
  const torqueTravarT = fMaxT * i.raioPneu;
  const pressaoD = torqueTravarD
    / (2 * i.muPastilha * i.raioEfetivoDianteiro / 1000) / areaPistaoD / 100000;
  const pressaoT = torqueTravarT
    / (2 * i.muPastilha * i.raioEfetivoTraseiro / 1000) / areaPistaoT / 100000;
  const relacaoPressoes = pressaoT > 0 ? pressaoD / pressaoT : 0;
  const pedalD = pressaoD * 100000 * areaCilindro / i.relacaoPedal;
  const pedalT = pressaoT * 100000 * areaCilindro / i.relacaoPedal;
  const hasteTravar = Math.max(pressaoD, pressaoT) * 100000 * areaCilindro;
  const pedal4 = hasteTravar / i.relacaoPedal;
  const pedalKgf = pedal4 / i.gravidade;
  const pressaoDPista = fMaxDPista * i.raioPneu
    / (2 * i.muPastilha * i.raioEfetivoDianteiro / 1000) / areaPistaoD / 100000;
  const pressaoTPista = fMaxTPista * i.raioPneu
    / (2 * i.muPastilha * i.raioEfetivoTraseiro / 1000) / areaPistaoT / 100000;
  const pedalDPista = pressaoDPista * 100000 * areaCilindro / i.relacaoPedal;
  const pedalTPista = pressaoTPista * 100000 * areaCilindro / i.relacaoPedal;
  const pedal4Pista = Math.max(pedalDPista, pedalTPista);
  const relacaoPedalMinima = hasteTravar / i.forcaMaximaPedal;
  const diametroMaximo = Math.sqrt(
    4 * (i.forcaMaximaPedal * i.relacaoPedal
      / (Math.max(pressaoD, pressaoT) * 100000)) / Math.PI) * 1000;
  // Parte D: parada do carro.
  const velocidade = i.velocidadeMaxima / 3.6;
  const energia = 0.5 * i.massa * velocidade ** 2;
  const energiaDiscoD = energia * pctFrenteFreando / i.pincasDianteiro;
  const distancia = velocidade ** 2 / (2 * desaceleracao);
  const tempo = velocidade / desaceleracao;
  const distanciaPista = velocidade ** 2 / (2 * i.muPista * i.gravidade);
  const tempoPista = velocidade / (i.muPista * i.gravidade);
  const pressaoMaxima = Math.max(pressaoD, pressaoT);

  const values: Record<string, number> = {
    forcaHaste, areaCilindro, pressaoGerada, areaPistaoD, areaPistaoT,
    apertoD, apertoT, torqueD, torqueT, fPneuD, fPneuT, fTotal, ganho,
    peso, b, cargaFrente, cargaTras, pctFrenteParado, ycgSobreL,
    desaceleracao, transferencia, cargaFrenteDin, cargaTrasDin,
    pctFrenteFreando, fMaxD, fMaxT, transferenciaPista, cargaFrentePista,
    cargaTrasPista, fMaxDPista, fMaxTPista, margemD, margemT, margem,
    margemDPista, margemTPista, margemPista, torqueTravarD, torqueTravarT,
    pressaoD, pressaoT, relacaoPressoes, pedalD, pedalT, hasteTravar,
    pedal4, pedalKgf, pressaoDPista, pressaoTPista, pedalDPista,
    pedalTPista, pedal4Pista, relacaoPedalMinima, diametroMaximo,
    velocidade, energia, energiaDiscoD, distancia, tempo, distanciaPista,
    tempoPista, pressaoMaxima,
  };

  const step = (
    code: string, label: string, formula: string, value: number,
    unit: string, meaning: string,
  ): BrakeStep => ({ code, label, formula, value, unit, meaning });
  const steps: BrakeResult['steps'] = [
    { part: 'Parte A: o que o freio entrega', steps: [
      step('1.1', 'Força na haste do cilindro mestre', 'Fpé,máx x Rp', forcaHaste, 'N', 'Com a força máxima aceitável no pedal.'),
      step('2.1', 'Área do pistão do cilindro mestre', 'π x Dmc² dividido por 4', areaCilindro, 'm²', 'Pistão menor gera mais pressão com a mesma força.'),
      step('2.2', 'Pressão gerada, frente e trás', 'F haste dividido por área do cilindro', pressaoGerada, 'bar', 'Tandem sem barra de balanço: mesma pressão nos dois eixos.'),
      step('3.1', 'Área de pistão da pinça dianteira', 'np,d x π x Dp,d² dividido por 4', areaPistaoD, 'm²', 'Área onde a pressão empurra.'),
      step('3.2', 'Área de pistão da pinça traseira', 'np,t x π x Dp,t² dividido por 4', areaPistaoT, 'm²', 'Área onde a pressão empurra, atrás.'),
      step('3.3', 'Força de aperto da pinça dianteira', 'pressão x área do pistão', apertoD, 'N', 'Aperto sobre o disco dianteiro.'),
      step('3.4', 'Força de aperto da pinça traseira', 'pressão x área do pistão', apertoT, 'N', 'Aperto sobre o disco traseiro.'),
      step('4.1', 'Torque de frenagem por roda dianteira', '2 x μp x aperto x Re,d', torqueD, 'N·m', 'O 2 é pelas duas faces do disco.'),
      step('4.2', 'Torque de frenagem por roda traseira', '2 x μp x aperto x Re,t', torqueT, 'N·m', 'O 2 é pelas duas faces do disco.'),
      step('5.1', 'Força no chão por roda dianteira', 'torque dividido por R', fPneuD, 'N', 'O que o freio pede ao pneu dianteiro.'),
      step('5.2', 'Força no chão por roda traseira', 'torque dividido por R', fPneuT, 'N', 'O que o freio pede ao pneu traseiro.'),
      step('5.3', 'Força total disponível nas rodas', 'nd x dianteira mais nt x traseira', fTotal, 'N', 'Se nenhuma roda travar antes.'),
      step('5.4', 'Ganho do sistema na roda dianteira', 'força dianteira dividido por Fpé,máx', ganho, 'x', 'Cada 1 N no pedal vira esse tanto por roda dianteira.'),
    ] },
    { part: 'Parte B: o que o pneu aguenta', steps: [
      step('6.1', 'Peso total', 'm x g', peso, 'N', 'Massa transformada em força.'),
      step('6.2', 'CG ao eixo traseiro', 'L menos Xcg', b, 'm', 'O que sobra do entre-eixos atrás do CG.'),
      step('6.3', 'Carga estática no eixo dianteiro', 'W x b dividido por L', cargaFrente, 'N', 'Carro parado.'),
      step('6.4', 'Carga estática no eixo traseiro', 'W x Xcg dividido por L', cargaTras, 'N', 'Carro parado. Frente mais trás é o peso total.'),
      step('6.5', 'Peso na dianteira, parado', 'carga dianteira dividido por W', pctFrenteParado * 100, '%', 'Distribuição estática.'),
      step('6.6', 'Altura do CG sobre entre-eixos', 'Ycg dividido por L', ycgSobreL, '', 'Quanto o carro joga peso para a frente ao frear.'),
      step('7.1', 'Desaceleração máxima no projeto', 'μ x g', desaceleracao, 'm/s²', 'No limite do grip de projeto.'),
      step('7.2', 'Carga transferida para a frente, projeto', 'W x Ycg dividido por L x μ', transferencia, 'N', 'Peso que passa da traseira para a dianteira.'),
      step('7.3', 'Carga dinâmica dianteira, projeto', 'estática mais transferência', cargaFrenteDin, 'N', 'Peso sobre a frente freando.'),
      step('7.4', 'Carga dinâmica traseira, projeto', 'estática menos transferência', cargaTrasDin, 'N', 'Negativo quer dizer traseira levantando.'),
      step('7.5', 'Peso na dianteira, freando no projeto', 'dinâmica dianteira dividido por W', pctFrenteFreando * 100, '%', 'Divisão ideal de trabalho do freio nesse piso.'),
      step('7.6', 'Força máxima por roda dianteira, projeto', 'μ x carga dinâmica dividido por nd', fMaxD, 'N', 'Acima disso o pneu dianteiro escorrega.'),
      step('7.7', 'Força máxima por roda traseira, projeto', 'μ x carga dinâmica dividido por nt', fMaxT, 'N', 'Acima disso o pneu traseiro escorrega.'),
      step('8.1', 'Carga transferida para a frente, pista', 'W x Ycg dividido por L x μ pista', transferenciaPista, 'N', 'Menor, porque a desaceleração é menor.'),
      step('8.2', 'Carga dinâmica dianteira, pista', 'estática mais transferência', cargaFrentePista, 'N', 'Peso sobre a frente no piso do teste.'),
      step('8.3', 'Carga dinâmica traseira, pista', 'estática menos transferência', cargaTrasPista, 'N', 'Peso sobre a traseira no piso do teste.'),
      step('8.4', 'Força máxima por roda dianteira, pista', 'μ pista x carga dividido por nd', fMaxDPista, 'N', 'Limite do pneu dianteiro no teste.'),
      step('8.5', 'Força máxima por roda traseira, pista', 'μ pista x carga dividido por nt', fMaxTPista, 'N', 'Limite do pneu traseiro no teste.'),
    ] },
    { part: 'Parte C: as rodas travam?', steps: [
      step('9.1', 'Margem dianteira, projeto', 'força do freio dividido por força máxima do pneu', margemD, 'x', 'De 1 para cima, a dianteira trava.'),
      step('9.2', 'Margem traseira, projeto', 'força do freio dividido por força máxima do pneu', margemT, 'x', 'De 1 para cima, a traseira trava.'),
      step('9.3', 'Margem do sistema, projeto', 'menor margem dos dois eixos', margem, 'x', 'As rodas só travam todas com a menor margem de 1 para cima.'),
      step('9.4', 'Margem dianteira, pista', 'força do freio dividido por força máxima do pneu', margemDPista, 'x', 'No piso do teste.'),
      step('9.5', 'Margem traseira, pista', 'força do freio dividido por força máxima do pneu', margemTPista, 'x', 'No piso do teste.'),
      step('9.6', 'Margem do sistema, pista', 'menor margem dos dois eixos', margemPista, 'x', 'Comparar com o que acontece no carro.'),
      step('10.1', 'Torque para travar a roda dianteira', 'força máxima do pneu x R', torqueTravarD, 'N·m', 'No piso de projeto.'),
      step('10.2', 'Torque para travar a roda traseira', 'força máxima do pneu x R', torqueTravarT, 'N·m', 'No piso de projeto.'),
      step('10.3', 'Pressão para travar a dianteira, projeto', 'torque dividido por 2 μp Re e pela área do pistão', pressaoD, 'bar', 'Pressão que o cilindro precisa gerar.'),
      step('10.4', 'Pressão para travar a traseira, projeto', 'torque dividido por 2 μp Re e pela área do pistão', pressaoT, 'bar', 'Pressão que o cilindro precisa gerar, atrás.'),
      step('10.5', 'Relação de pressões frente e trás', 'pressão dianteira dividido por traseira', relacaoPressoes, 'x', 'Com tandem, ideal perto de 1. Acima, traseira trava primeiro.'),
      step('10.6', 'Pedal para travar a dianteira, projeto', 'pressão x área do cilindro dividido por Rp', pedalD, 'N', 'Força no pé nesse instante.'),
      step('10.7', 'Pedal para travar a traseira, projeto', 'pressão x área do cilindro dividido por Rp', pedalT, 'N', 'Força no pé nesse instante, atrás.'),
      step('10.8', 'Haste para travar as rodas, projeto', 'maior pressão x área do cilindro', hasteTravar, 'N', 'No tandem vale a maior das duas pressões.'),
      step('10.9', 'Pedal para travar as rodas, projeto', 'haste dividido por Rp', pedal4, 'N', 'Comparar com o limite de conforto.'),
      step('10.10', 'Pedal no projeto em kgf', 'pedal dividido por g', pedalKgf, 'kgf', 'A mesma força, mais fácil de sentir.'),
      step('10.11', 'Pressão para travar a dianteira, pista', 'força máxima x R dividido por 2 μp Re e área', pressaoDPista, 'bar', 'Com o grip do teste.'),
      step('10.12', 'Pressão para travar a traseira, pista', 'força máxima x R dividido por 2 μp Re e área', pressaoTPista, 'bar', 'Com o grip do teste, atrás.'),
      step('10.13', 'Pedal para travar a dianteira, pista', 'pressão x área do cilindro dividido por Rp', pedalDPista, 'N', 'Força no pé na terra.'),
      step('10.14', 'Pedal para travar a traseira, pista', 'pressão x área do cilindro dividido por Rp', pedalTPista, 'N', 'Força no pé na terra, atrás.'),
      step('10.15', 'Pedal para travar as rodas, pista', 'maior força dos dois eixos', pedal4Pista, 'N', 'Se travou no teste, o piloto pisou pelo menos isso.'),
      step('10.16', 'Relação de pedal mínima, projeto', 'haste para travar dividido por Fpé,máx', relacaoPedalMinima, '', 'Menor relação que trava dentro do limite.'),
      step('10.17', 'Diâmetro máximo do cilindro mestre, projeto', 'raiz de 4 x Fpé,máx x Rp dividido por pressão máxima e π', diametroMaximo, 'mm', 'Maior diâmetro que trava dentro do limite.'),
    ] },
    { part: 'Parte D: parada do carro', steps: [
      step('11.1', 'Velocidade máxima em m/s', 'Vmax dividido por 3,6', velocidade, 'm/s', 'Conversão de unidade.'),
      step('11.2', 'Energia cinética a dissipar', 'metade de m x v²', energia, 'J', 'Vira calor nos discos numa parada.'),
      step('11.3', 'Energia por disco dianteiro, projeto', 'energia x peso na frente freando dividido por nd', energiaDiscoD, 'J', 'A frente recebe a maior parte do calor.'),
      step('11.4', 'Distância de parada, projeto', 'v² dividido por 2 x μ x g', distancia, 'm', 'Mínima teórica, sem tempo de reação.'),
      step('11.5', 'Tempo de parada, projeto', 'v dividido por μ x g', tempo, 's', 'Tempo teórico da frenagem.'),
      step('11.6', 'Distância de parada, pista', 'v² dividido por 2 x μ pista x g', distanciaPista, 'm', 'Mínima teórica no piso do teste.'),
      step('11.7', 'Tempo de parada, pista', 'v dividido por μ pista x g', tempoPista, 's', 'Tempo teórico no piso do teste.'),
    ] },
  ];

  const checks: BrakeCheck[] = [
    { label: 'Força no pedal para travar as rodas, projeto', value: pedal4, unit: 'N', limit: `até ${fmt(i.forcaMaximaPedal)} N`, status: pedal4 <= i.forcaMaximaPedal ? 'OK' : 'ATENÇÃO', why: 'O piloto precisa travar sem esforço exagerado, inclusive cansado no enduro.', action: 'Aumentar a relação do pedal, reduzir o cilindro mestre, pistão de pinça maior, disco maior ou pastilha com mais atrito.' },
    { label: 'Balanço frente e trás, relação de pressões', value: relacaoPressoes, unit: 'x', limit: '0,8 a 1,2', status: relacaoPressoes >= 0.8 && relacaoPressoes <= 1.2 ? 'OK' : 'ATENÇÃO', why: 'Com tandem as pressões são iguais. Frente pedindo muito mais que a traseira faz a traseira travar primeiro e o carro tende a rodar.', action: 'Válvula proporcionadora no circuito traseiro, pastilha de menor atrito ou pinça e disco menores atrás, ou pastilha de maior atrito na frente.' },
    { label: 'Traseira continua no chão ao frear', value: cargaTrasDin, unit: 'N', limit: 'maior que 0 N', status: cargaTrasDin > 0 ? 'OK' : 'ATENÇÃO', why: 'Carga traseira dinâmica negativa quer dizer carro empinando para a frente.', action: 'Baixar o CG, aumentar o entre-eixos ou levar massa para trás.' },
    { label: 'Pressão máxima no sistema', value: pressaoMaxima, unit: 'bar', limit: 'até cerca de 100 bar', status: pressaoMaxima <= 100 ? 'OK' : 'ATENÇÃO', why: 'Pressão alta exige mais de mangueiras, conexões e vedações e aumenta o curso. Cerca de 100 bar é referência prática da planilha, confirmar no catálogo.', action: 'Pistões de pinça maiores, raio efetivo maior ou pastilha com mais atrito.' },
    { label: 'Relação de pedal mínima para o limite de força', value: relacaoPedalMinima, unit: '', limit: `atual ${fmt(i.relacaoPedal, 3)}`, status: relacaoPedalMinima <= i.relacaoPedal ? 'OK' : 'AUMENTAR', why: 'Menor relação que mantém o pé dentro do limite, resto igual.', action: 'Típico em Baja entre 4 e 7 na planilha. Relação maior aumenta o curso.' },
    { label: 'Diâmetro máximo do cilindro mestre para o limite', value: diametroMaximo, unit: 'mm', limit: `atual ${fmt(i.diametroCilindroMestre, 2)} mm`, status: diametroMaximo >= i.diametroCilindroMestre ? 'OK' : 'REDUZIR', why: 'Maior diâmetro que ainda mantém o pé dentro do limite.', action: 'Cilindro igual ou menor que esse valor, como 15,87 mm ou 19,05 mm.' },
  ];

  const eixoMenorMargem = margemD < margemT ? 'dianteiro' : 'traseiro';
  const diagnostics: BrakeDiagnostic[] = [
    { question: 'Pior caso: as rodas dianteiras travam?', status: margemD >= 1 ? 'OK' : 'PROBLEMA', explanation: margemD >= 1
      ? `Sim. Com ${fmt(i.forcaMaximaPedal)} N no pedal o sistema gera ${fmt(pressaoGerada)} bar e a dianteira precisa de ${fmt(pressaoD)} bar: sobra ${fmt((margemD - 1) * 100)}% de pressão.`
      : `Não. O sistema gera ${fmt(pressaoGerada)} bar e a dianteira precisa de ${fmt(pressaoD)} bar: faltam ${fmt((1 - margemD) * 100)}%. Para travar, pisar com ${fmt(pedalD)} N, cerca de ${fmt(pedalD / i.gravidade)} kgf. Na frenagem a frente fica com ${fmt(pctFrenteFreando * 100)}% do peso.` },
    { question: 'Pior caso: as rodas traseiras travam?', status: margemT >= 1 ? 'OK' : 'PROBLEMA', explanation: margemT >= 1
      ? `Sim. A traseira precisa de ${fmt(pressaoT)} bar e o sistema gera ${fmt(pressaoGerada)} bar: sobra ${fmt((margemT - 1) * 100)}%.`
      : `Não. A traseira precisa de ${fmt(pressaoT)} bar e o sistema gera ${fmt(pressaoGerada)} bar: faltam ${fmt((1 - margemT) * 100)}%. Para travar, pisar com ${fmt(pedalT)} N. Resolver com relação de pedal maior, cilindro menor, disco maior, pistão maior ou pastilha com mais atrito.` },
    { question: 'Pista: as rodas travam?', status: margemPista < i.margemMinima ? 'ATENÇÃO' : 'OK', explanation: margemPista >= 1
      ? `Sim. Com μ pista ${fmt(i.muPista, 2)} as rodas travam com ${fmt(pedal4Pista)} N no pedal, cerca de ${fmt(pedal4Pista / i.gravidade)} kgf. Dianteira pede ${fmt(pressaoDPista)} bar e traseira ${fmt(pressaoTPista)} bar. Com a força máxima sobra ${fmt((margemPista - 1) * 100)}% de pressão. No pior caso seriam ${fmt(pedal4)} N.`
      : `Não com a força máxima: margem de ${fmt(margemPista, 2)}x na pista. Para travar as rodas seriam ${fmt(pedal4Pista)} N no pedal.` },
    { question: 'A margem de segurança é suficiente no pior caso?', status: margem < 1 ? 'PROBLEMA' : margem < i.margemMinima ? 'ATENÇÃO' : 'OK', explanation: margem < 1
      ? 'Não se aplica ainda: nem todas as rodas travam. Primeiro fazer as rodas travarem com a força máxima.'
      : margem < i.margemMinima
        ? `Trava, mas com margem baixa: sobra ${fmt((margem - 1) * 100)}% no eixo ${eixoMenorMargem}, e o desejado é pelo menos ${fmt((i.margemMinima - 1) * 100)}%. Pastilha quente perde atrito, piloto cansado faz menos força e o grip muda com o terreno.`
        : `Sim: margem de ${fmt(margem, 2)}x, acima do mínimo de ${fmt(i.margemMinima, 2)}x.` },
    { question: 'Qual eixo trava primeiro?', status: relacaoPressoes >= 0.8 && relacaoPressoes <= 1.2 ? 'OK' : relacaoPressoes > 1.2 ? 'PROBLEMA' : 'ATENÇÃO', explanation: relacaoPressoes > 1.2
      ? `A traseira: trava com ${fmt(pedalT)} N, enquanto a dianteira só com ${fmt(pedalD)} N. O tandem manda a mesma pressão, então a traseira, que pede ${fmt(pressaoT)} bar, trava antes da dianteira, que pede ${fmt(pressaoD)} bar. Traseira travada perde estabilidade e tende a rodar. Soluções sem barra de balanço: válvula proporcionadora atrás, pastilha de menor atrito ou pinça e disco menores atrás, ou pastilha de maior atrito na frente.`
      : relacaoPressoes < 0.8
        ? `A dianteira: trava com ${fmt(pedalD)} N, antes da traseira, com ${fmt(pedalT)} N. Relação de pressões de ${fmt(relacaoPressoes, 2)}x, abaixo da faixa de 0,8 a 1,2 da planilha.`
        : `Juntos, dentro da faixa: dianteira com ${fmt(pedalD)} N e traseira com ${fmt(pedalT)} N, relação de ${fmt(relacaoPressoes, 2)}x.` },
    { question: 'Por que a pressão da frente e de trás é diferente?', status: 'INFO', explanation: `A dianteira pede ${fmt(relacaoPressoes, 1)} vez a pressão da traseira: ${fmt(pressaoD)} bar contra ${fmt(pressaoT)} bar. Ao frear, ${fmt(transferencia)} N passam para a frente e ela fica com ${fmt(pctFrenteFreando * 100)}% do peso. Mais peso é mais grip e mais torque para travar. A traseira fica leve e trava com pouca pressão.` },
    { question: 'A força no pedal está boa no pior caso?', status: pedal4 > i.forcaMaximaPedal ? 'PROBLEMA' : pedal4 < 200 ? 'ATENÇÃO' : 'OK', explanation: pedal4 > i.forcaMaximaPedal
      ? `Não: ${fmt(pedal4)} N, cerca de ${fmt(pedalKgf)} kgf, acima do limite de ${fmt(i.forcaMaximaPedal)} N. Relação de pedal de pelo menos ${fmt(relacaoPedalMinima, 1)}, atual ${fmt(i.relacaoPedal, 1)}, ou cilindro de no máximo ${fmt(diametroMaximo, 1)} mm, atual ${fmt(i.diametroCilindroMestre, 2)} mm.`
      : pedal4 < 200
        ? `Muito baixa: ${fmt(pedal4)} N. O freio fica nervoso e qualquer toque trava as rodas, pelo critério de 200 N da planilha.`
        : `Sim: ${fmt(pedal4)} N, cerca de ${fmt(pedalKgf)} kgf, dentro do limite de ${fmt(i.forcaMaximaPedal)} N e acima dos 200 N de sensibilidade da planilha.` },
    { question: 'Centro de gravidade e transferência de carga', status: ycgSobreL > 0.45 ? 'ATENÇÃO' : 'OK', explanation: `Ycg sobre L é ${fmt(ycgSobreL, 2)}, CG a ${fmt(i.ycg, 2)} m e entre-eixos de ${fmt(i.entreEixos, 2)} m. Freando, a dianteira vai de ${fmt(pctFrenteParado * 100)}% para ${fmt(pctFrenteFreando * 100)}% do peso.${ycgSobreL > 0.45 ? ' Alto pela referência de até 0,45: joga muito peso para a frente e deixa a traseira quase sem carga. Baixar o CG ou aumentar o entre-eixos ajudaria.' : ' Dentro do esperado para um Baja pela planilha.'}` },
    { question: 'A pressão no sistema é aceitável?', status: pressaoMaxima > 100 ? 'ATENÇÃO' : 'OK', explanation: pressaoMaxima > 100
      ? `A necessária chega a ${fmt(pressaoMaxima)} bar, acima da referência prática de cerca de 100 bar. Reduzir com pistões maiores, raio efetivo maior ou pastilha com mais atrito.`
      : `Máxima necessária de ${fmt(pressaoMaxima)} bar, dentro da referência prática de até cerca de 100 bar.` },
    { question: 'Os dados de entrada são confiáveis?', status: uncertainCount > 0 ? 'ATENÇÃO' : 'OK', explanation: uncertainCount > 0
      ? `${uncertainCount} dado(s) ainda marcados como conferir ou medir. O resultado pode mudar depois da medição, principalmente raio efetivo do disco, atrito da pastilha e grip da pista. Tratar como preliminar.`
      : 'Todos os dados marcados como conferidos.' },
  ];

  const rangeEval = (
    value: number, min: number, max: number,
  ): BrakeComparison['evaluation'] => value < min ? 'ABAIXO'
    : value > max ? 'ACIMA' : 'BOM';
  const comparisons: BrakeComparison[] = [
    { label: 'Peso na dianteira, parado', value: pctFrenteParado, unit: '%', refMin: 0.35, refMax: 0.45, evaluation: rangeEval(pctFrenteParado, 0.35, 0.45), meaning: 'Abaixo: frente leve para esterçar e frear. Acima: freio e direção dianteiros sobrecarregados.', percent: true },
    { label: 'Peso na dianteira, freando', value: pctFrenteFreando, unit: '%', refMin: 0.6, refMax: 0.8, evaluation: rangeEval(pctFrenteFreando, 0.6, 0.8), meaning: 'Mais alto, mais o freio dianteiro trabalha e mais leve fica a traseira.', percent: true },
    { label: 'Relação Ycg sobre L', value: ycgSobreL, unit: '', refMin: 0.3, refMax: 0.45, evaluation: rangeEval(ycgSobreL, 0.3, 0.45), meaning: 'Abaixo da faixa é ótimo. Acima: transferência excessiva.' },
    { label: 'Pedal para travar as rodas, pior caso', value: pedal4, unit: 'N', refMin: 200, refMax: i.forcaMaximaPedal, evaluation: rangeEval(pedal4, 200, i.forcaMaximaPedal), meaning: 'Acima: piloto cansa. Abaixo: freio sensível demais.' },
    { label: 'Pedal para travar as rodas, pista', value: pedal4Pista, unit: 'N', refMin: 200, refMax: i.forcaMaximaPedal, evaluation: rangeEval(pedal4Pista, 200, i.forcaMaximaPedal), meaning: 'É o número que deve bater com o que o piloto sente no carro.' },
    { label: 'Menor margem de travamento, pior caso', value: margem, unit: 'x', refMin: i.margemMinima, refMax: 1.6, evaluation: margem < 1 ? 'NÃO TRAVA' : margem < i.margemMinima ? 'BAIXA' : margem > 1.6 ? 'SOBRANDO' : 'BOM', meaning: 'Abaixo de 1 não trava. Entre 1 e o mínimo, pouca folga. Acima da faixa, freio superdimensionado.' },
    { label: 'Relação de pressões frente e trás', value: relacaoPressoes, unit: 'x', refMin: 0.8, refMax: 1.2, evaluation: rangeEval(relacaoPressoes, 0.8, 1.2), meaning: 'Acima: traseira trava primeiro. Abaixo: dianteira trava primeiro.' },
    { label: 'Pressão máxima no sistema', value: pressaoMaxima, unit: 'bar', refMin: 40, refMax: 100, evaluation: rangeEval(pressaoMaxima, 40, 100), meaning: 'Acima exige mais de mangueiras e vedações. Abaixo pode ser superdimensionado.' },
    { label: 'Relação de pedal', value: i.relacaoPedal, unit: '', refMin: relacaoPedalMinima, refMax: 7, evaluation: rangeEval(i.relacaoPedal, relacaoPedalMinima, 7), meaning: 'O mínimo é a relação necessária para o limite de força com o sistema atual.' },
    { label: 'Diâmetro do cilindro mestre', value: i.diametroCilindroMestre, unit: 'mm', refMin: 12.7, refMax: diametroMaximo, evaluation: rangeEval(i.diametroCilindroMestre, 12.7, diametroMaximo), meaning: 'O máximo é o maior diâmetro que mantém o pé dentro do limite.' },
    { label: 'Distância de parada teórica da velocidade máxima', value: distancia, unit: 'm', refMin: 0, refMax: 15, evaluation: rangeEval(distancia, 0, 15), meaning: 'Mínima teórica no limite do grip. Na prática é maior.' },
  ];

  const problems = diagnostics.filter((d) => d.status === 'PROBLEMA').length;
  const attentions = diagnostics.filter((d) => d.status === 'ATENÇÃO').length;
  const overallStatus = problems > 0 ? 'PROBLEMA'
    : attentions > 0 ? 'ATENÇÃO' : 'OK';
  const overall = problems > 0
    ? `Reprovado no pior caso: ${problems} problema(s). ${margemPista >= 1 ? `Na pista, μ ${fmt(i.muPista, 2)}, as rodas travam com ${fmt(pedal4Pista)} N no pedal.` : `Na pista, μ ${fmt(i.muPista, 2)}, travar as rodas pede ${fmt(pedal4Pista)} N no pedal.`}`
    : attentions > 0
      ? `Aprovado com ressalvas: ${attentions} ponto(s) de atenção.`
      : 'Aprovado: o sistema atende a todos os critérios da planilha.';

  return {
    errors: [], steps, values, checks, diagnostics, comparisons,
    overall, overallStatus, uncertainCount,
  };
}

export function brakeSummary(
  name: string, inputs: BrakeInputs, statuses: BrakeInputStatuses,
  result: BrakeResult,
): string {
  const lines = [
    `Dimensionamento de freios: ${name}`,
    '',
    `Status geral: ${result.overall}`,
    '',
    'Entradas',
    ...BRAKE_FIELDS.map((field) => {
      const evaluation = brakeInputEvaluation(field, inputs[field.key]);
      return `- ${field.label} (${field.symbol}): ${fmt(inputs[field.key], 4)} ${field.unit} · ${statuses[field.key]} · ${evaluation}`;
    }),
    '',
    'Diagnóstico',
    ...result.diagnostics.map((d) => `- [${d.status}] ${d.question} ${d.explanation}`),
    '',
    'Verificação',
    ...result.checks.map((c) => `- [${c.status}] ${c.label}: ${fmt(c.value, 2)} ${c.unit} (limite: ${c.limit}). ${c.action}`),
    '',
    'Comparativo com referências da planilha',
    ...result.comparisons.map((c) => `- [${c.evaluation}] ${c.label}: ${c.percent ? `${fmt(c.value * 100, 1)}%` : `${fmt(c.value, 2)} ${c.unit}`} (referência ${c.percent ? `${fmt(c.refMin * 100)}% a ${fmt(c.refMax * 100)}%` : `${fmt(c.refMin, 2)} a ${fmt(c.refMax, 2)} ${c.unit}`}).`),
    '',
    'Cálculos',
    ...result.steps.flatMap((part) => [
      part.part,
      ...part.steps.map((s) => `- ${s.code} ${s.label}: ${fmt(s.value, 4)} ${s.unit} (${s.formula}).`),
    ]),
    '',
    'Hipóteses da planilha: frenagem no limite do grip, tandem sem barra de balanço com a mesma pressão frente e trás, atrito nas duas faces do disco, sem perdas hidráulicas, inércia das rodas nem resistência do ar. Faixas de referência são prática comum em equipes Baja, não regra do regulamento.',
  ];
  return lines.join('\n');
}

export interface BrakeScenario {
  id: string;
  name: string;
  notes: string | null;
  inputs: BrakeInputs;
  input_status: BrakeInputStatuses;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeBrakeInputs(raw: unknown): BrakeInputs {
  const source = (raw && typeof raw === 'object')
    ? raw as Record<string, unknown> : {};
  const out = { ...BRAKE_DEFAULT_INPUTS };
  for (const field of BRAKE_FIELDS) {
    const value = Number(source[field.key]);
    if (Number.isFinite(value)) out[field.key] = value;
  }
  return out;
}

export function normalizeBrakeStatuses(raw: unknown): BrakeInputStatuses {
  const source = (raw && typeof raw === 'object')
    ? raw as Record<string, unknown> : {};
  const out = { ...BRAKE_DEFAULT_STATUSES };
  for (const field of BRAKE_FIELDS) {
    const value = source[field.key];
    if (value === 'OK' || value === 'CONFERIR' || value === 'MEDIR') {
      out[field.key] = value;
    }
  }
  return out;
}
