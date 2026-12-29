'use client';

// Ícones próprios dos sete subsistemas, desenhados numa grade única
// de 48 com o mesmo traço e pontas arredondadas, para o conjunto ler
// como família. Dois desenhos por subsistema, mesma identidade: o
// detalhado, ocupando a grade inteira sem moldura, para tamanho de
// card e legenda; o simplificado, de traço mais grosso, para pill e
// lista, onde o detalhe viraria ruído.
// O ícone é apoio visual na cor do subsistema e nunca substitui o
// nome: com nome ao lado ele é decorativo, sem nome ele recebe o
// rótulo de quem chama.

import type { ReactNode } from 'react';

export type SubsystemIconSlug =
  | 'powertrain'
  | 'suspensao-direcao'
  | 'freios'
  | 'eletronica'
  | 'estrutura'
  | 'calculo-estrutural'
  | 'gestao';

const ALIASES: Record<string, SubsystemIconSlug> = {
  powertrain: 'powertrain',
  'suspensao-direcao': 'suspensao-direcao',
  suspensao: 'suspensao-direcao',
  direcao: 'suspensao-direcao',
  freios: 'freios',
  freio: 'freios',
  eletronica: 'eletronica',
  estrutura: 'estrutura',
  'calculo-estrutural': 'calculo-estrutural',
  calculo: 'calculo-estrutural',
  // Slug antigo do banco, anterior à correção que trocou o nome do
  // subsistema: o desenho é o de Cálculo Estrutural.
  ergonomia: 'calculo-estrutural',
  gestao: 'gestao',
};

/** Slug do ícone a partir do slug cadastrado, ou null sem desenho. */
export function subsystemIconSlug(
  slug?: string | null,
): SubsystemIconSlug | null {
  if (!slug) return null;
  const normalized = slug
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return ALIASES[normalized] ?? null;
}

/** A partir daqui o desenho detalhado cabe sem virar ruído. */
const DETAILED_MIN_SIZE = 32;

const DETAILED: Record<SubsystemIconSlug, ReactNode> = {
  // Motor monocilíndrico aletado e polia de saída, em vista lateral.
  powertrain: (
    <>
      <path d="M11 20V9h17v11M8 20h21l4 4v3" fill="currentColor" fillOpacity="0.10" />
      <path d="M8 12h23M8 16h23M16 9V5h8v4M28 9h7v6h-4" />
      <path d="M8 20v15l5 4h15M4 25h4M4 30h4M13 39v3h13" />
      <path d="M12 25h9M12 30h5M12 35h5" />
      <circle cx="32.5" cy="32.5" r="9.5" fill="currentColor" fillOpacity="0.10" />
      <circle cx="32.5" cy="32.5" r="4" />
      <path d="M32.5 23v4.8M42 32.5h-5.5M32.5 42v-5.5" strokeOpacity="0.65" />
    </>
  ),
  // Pneu off-road e amortecedor vertical com mola de três voltas
  // largas sobre a bandeja: vertical lê em qualquer tamanho, a mola
  // inclinada virava rabisco diagonal no pequeno.
  'suspensao-direcao': (
    <>
      <rect x="5" y="11" width="10" height="27" rx="4" fill="currentColor" fillOpacity="0.10" />
      <path d="m7.5 17 2.5 2 2.5-2M7.5 24l2.5 2 2.5-2M7.5 31l2.5 2 2.5-2" />
      <circle cx="10" cy="24.5" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="30" cy="6.5" r="2.7" />
      <path d="M30 9.2V12M23 12h14M23 32h14M30 32v6" />
      <path d="m23.5 14 13 3-13 3 13 3-13 3 13 3-13 3" />
      <path d="M30 12v20" strokeOpacity="0.45" />
      <path d="M15 38h26M41 38v-7" />
      <circle cx="41" cy="28.5" r="2" />
    </>
  ),
  // Rotor ventilado, cubo e pinça com silhueta claramente separada.
  freios: (
    <>
      <path d="M30 10.5a17 17 0 1 0 0 27" />
      <path d="M30 7.5h5.5L43 16v16l-7.5 8.5H30l2.5-9.5V17z" fill="currentColor" fillOpacity="0.14" />
      <path d="M36.5 17v14M40 17v14" strokeOpacity="0.55" />
      <circle cx="20" cy="24" r="6.5" />
      <circle cx="20" cy="24" r="2" fill="currentColor" stroke="none" />
      <circle cx="20" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="29.5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="20" cy="36" r="1.4" fill="currentColor" stroke="none" />
      <path d="M25 13.8l2 2.2M25 34.2l2-2.2" />
    </>
  ),
  // Microcontrolador com terminais e um sinal elétrico ao centro.
  eletronica: (
    <>
      <rect x="12" y="12" width="24" height="24" rx="4" fill="currentColor" fillOpacity="0.10" />
      <path d="M18 12V5M24 12V5M30 12V5M18 36v7M24 36v7M30 36v7M12 18H5M12 24H5M12 30H5M36 18h7M36 24h7M36 30h7" />
      <rect x="16.5" y="16.5" width="15" height="15" rx="2" strokeOpacity="0.55" />
      <path d="M19 26h3l2-6 2 8 2-4h1" />
      <circle cx="15" cy="15" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  // Gaiola tubular de um Baja em perfil lateral: arco, bico e triangulação.
  estrutura: (
    <>
      <path d="M5 36v-9l9-3 5-13h12l12 17v8z" fill="currentColor" fillOpacity="0.08" />
      <path d="M14 24l9 12 8-25M19 11l4 13h17M5 27l9 9 9-12 13 12 7-8" />
      <path d="M5 40h38M10 36v4M38 36v4" strokeOpacity="0.60" />
      <circle cx="19" cy="11" r="1.55" fill="currentColor" stroke="none" />
      <circle cx="31" cy="11" r="1.55" fill="currentColor" stroke="none" />
      <circle cx="23" cy="24" r="1.55" fill="currentColor" stroke="none" />
      <circle cx="14" cy="24" r="1.55" fill="currentColor" stroke="none" />
    </>
  ),
  // Diagrama de viga biapoiada, carregamento e deformada.
  'calculo-estrutural': (
    <>
      <path d="M8 7h32" strokeOpacity="0.55" />
      <path d="M12 7v10m-3-3 3 3 3-3M24 7v10m-3-3 3 3 3-3M36 7v10m-3-3 3 3 3-3" />
      <rect x="5" y="21" width="38" height="4" rx="1.5" fill="currentColor" fillOpacity="0.12" />
      <path d="M11 25 6.5 33h9zM37 25l-4.5 8h9zM5 36h12M31 36h12" />
      <path d="M11 27Q24 44 37 27" strokeDasharray="3 3" />
      <path d="M24 28v6m-2.5-2.5 2.5 2.5 2.5-2.5" strokeOpacity="0.55" />
    </>
  ),
  // Prancheta de planejamento com checklists e gráfico de andamento.
  gestao: (
    <>
      <rect x="9" y="8" width="30" height="35" rx="4" fill="currentColor" fillOpacity="0.08" />
      <rect x="18" y="5" width="12" height="7" rx="2" fill="currentColor" fillOpacity="0.18" />
      <path d="m14 19 2.5 2.5 4-5M25 19h8m-19 9 2.5 2.5 4-5M25 28h8" />
      <path d="M15 37h18M19 37v-3M24 37v-5M29 37v-8" strokeOpacity="0.65" />
    </>
  ),
};

const SIMPLE: Record<SubsystemIconSlug, ReactNode> = {
  // Motor aletado e polia encostada no bloco: bloco alto com duas
  // aletas só, porque aleta demais em 14px vira pilha de linhas.
  powertrain: (
    <>
      <path d="M16 9V5h7v4M11 42V9h17v12M7 15h21M7 21h21M11 21v21h12" />
      <circle cx="32" cy="31" r="9" />
      <circle cx="32" cy="31" r="2.8" fill="currentColor" stroke="none" />
    </>
  ),
  // Pneu e amortecedor vertical de mola larga, bandeja curta.
  'suspensao-direcao': (
    <>
      <rect x="6" y="12" width="10" height="26" rx="3.5" />
      <circle cx="11" cy="25" r="1.8" fill="currentColor" stroke="none" />
      <path d="M30 5v6M23 11h14M23 31h14M30 31v7" />
      <path d="m23 13 14 4.5-14 4.5 14 4.5-14 4.5" />
      <path d="M16 38h25" />
    </>
  ),
  freios: (
    <>
      <path d="M29 10a16.5 16.5 0 1 0 0 28" />
      <path d="M31 8h5l6 8v16l-6 8h-5l2-11V19z" />
      <circle cx="20" cy="24" r="6" />
      <circle cx="20" cy="12.5" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="20" cy="35.5" r="1.7" fill="currentColor" stroke="none" />
    </>
  ),
  eletronica: (
    <>
      <rect x="13" y="13" width="22" height="22" rx="3.5" />
      <path d="M19 13V6M29 13V6M19 35v7M29 35v7M13 19H6M13 29H6M35 19h7M35 29h7" />
      <path d="M24 19v10M19 24h10" />
    </>
  ),
  // Gaiola alta: arco principal, travessa e duas diagonais em V,
  // ocupando a grade na vertical para não achatar no pequeno.
  estrutura: (
    <>
      <path d="M9 42 15 9h18l6 33M6 42h36" />
      <path d="M12 26h24M12 26l12 16 12-16" />
    </>
  ),
  'calculo-estrutural': (
    <>
      <path d="M24 6v12m-5-5 5 5 5-5M5 23h38" />
      <path d="M11 24 7 34h8zM37 24l-4 10h8zM11 27Q24 44 37 27" />
    </>
  ),
  gestao: (
    <>
      <rect x="10" y="9" width="28" height="33" rx="4" />
      <path d="M19 9V5h10v4M15 21l3 3 6-7M27 21h6M15 33h18" />
    </>
  ),
};

export function SubsystemIcon({
  slug, size = 16, color, label, className,
}: {
  slug?: string | null;
  size?: number;
  color?: string;
  /** Sem nome ao lado, o rótulo nomeia o ícone para leitor de tela. */
  label?: string;
  className?: string;
}) {
  const key = subsystemIconSlug(slug);
  if (!key) return null;
  const detailed = size >= DETAILED_MIN_SIZE;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={detailed ? 2.4 : 3.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block shrink-0 ${className ?? ''}`}
      style={color ? { color } : undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {label ? <title>{label}</title> : null}
      {detailed ? DETAILED[key] : SIMPLE[key]}
    </svg>
  );
}
