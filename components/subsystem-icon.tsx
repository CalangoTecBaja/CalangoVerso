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
const DETAILED_MIN_SIZE = 20;

const DETAILED: Record<SubsystemIconSlug, ReactNode> = {
  // Motor em V: admissão no topo, cabeçotes inclinados com parafusos,
  // bloco, polia central com correia para as polias laterais e cárter
  // aletado embaixo.
  powertrain: (
    <>
      <rect x="20" y="5" width="8" height="5" rx="1.5" />
      <path d="M24 10v3" />
      <path d="M7 17 15 9l5 5-7 7z" />
      <path d="M41 17 33 9l-5 5 7 7z" />
      <circle cx="13" cy="15" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="35" cy="15" r="1.1" fill="currentColor" stroke="none" />
      <path d="M14 21h20l-2 12H16z" />
      <circle cx="24" cy="27" r="4.6" />
      <circle cx="24" cy="27" r="1.6" />
      <circle cx="15.5" cy="31" r="2.6" />
      <circle cx="32.5" cy="31" r="2.6" />
      <path d="M19.8 29.5 17.6 30M28.2 29.5l2.2.5" />
      <path d="M18 33h12l-1.6 6h-8.8z" />
      <path d="M21 35v2.5M24 35v2.5M27 35v2.5" />
      <path d="M10 24c-2 1-3 3-3 6M38 24c2 1 3 3 3 6" />
      <path d="M20 7.5h8M18.5 12.5 13 18M29.5 12.5 35 18" />
      <path d="M11 20.5 16 15M37 20.5 32 15" strokeOpacity="0.55" />
      <path d="M14.5 24.5h4M29.5 24.5h4" />
      <path d="M7 30c-1.8 3.5-1 7 2 9.5M41 30c1.8 3.5 1 7-2 9.5" />
      <circle cx="18.5" cy="36.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="29.5" cy="36.5" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  // Pneu com banda de rodagem, cubo, amortecedor inclinado com mola,
  // bandeja inferior e terminal de direção.
  'suspensao-direcao': (
    <>
      <rect x="6" y="11" width="11" height="28" rx="4.5" />
      <path d="m8.5 17 3 2.4 3-2.4M8.5 24l3 2.4 3-2.4M8.5 31l3 2.4 3-2.4" />
      <circle cx="11.5" cy="25" r="2.2" />
      <circle cx="33" cy="7" r="3" />
      <path d="M31 9.5 22 22" />
      <path d="M29.5 12.5l-4.5 1 3.5 3-4.5 1 3.5 3-4.5 1" />
      <path d="M22 22l-3 6" />
      <path d="M17 34h21" />
      <path d="M38 34v-8" />
      <circle cx="38" cy="23" r="2.4" />
      <path d="M17 34l-2-4M38 34l3 4" />
      <path d="M17 30h9M26 30l12-4" />
      <path d="M20 38h18M24 34v4M34 34v4" strokeOpacity="0.55" />
      <circle cx="11.5" cy="21.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="27" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="8.5" cy="27" r="0.9" fill="currentColor" stroke="none" />
      <path d="M35.5 10.5c2.5.5 4 2 4.5 4.5" />
    </>
  ),
  // Disco ventilado com furos, ranhuras, cubo parafusado e pinça
  // abraçando o topo direito do disco.
  freios: (
    <>
      <circle cx="22" cy="25" r="15.5" />
      <circle cx="22" cy="25" r="10.5" strokeDasharray="3.5 4.5" />
      <circle cx="22" cy="25" r="5.5" />
      <circle cx="22" cy="25" r="1.8" />
      <circle cx="22" cy="21.2" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="25.6" cy="23.8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="24.2" cy="28" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="19.8" cy="28" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="18.4" cy="23.8" r="0.9" fill="currentColor" stroke="none" />
      <path
        d="M27 7.5c5 .8 9.5 4 12 9l-6.5 3c-1.8-3.4-4.4-5.6-8-6.8z"
        fill="currentColor"
        fillOpacity="0.28"
      />
      <circle cx="33" cy="13.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="37.5" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
      <path d="M29.5 10.5c3.5 1 6.5 3.2 8.5 6.5" strokeOpacity="0.55" />
      <path d="M10 33.5c2.5 3.8 6.5 6 11 6.2" />
      <path d="M8.5 18.5c1.2-3 3.5-5.5 6.5-7" strokeDasharray="3 3.5" />
    </>
  ),
  // Chip com núcleo, pinos nos quatro lados e trilhas com nós
  // saindo pelos cantos.
  eletronica: (
    <>
      <rect x="15" y="15" width="18" height="18" rx="2.5" />
      <rect x="20.5" y="20.5" width="7" height="7" rx="1.2" />
      <path d="M19 15V9M24 15V9M29 15V9M19 39v-6M24 39v-6M29 39v-6" />
      <path d="M15 19H9M15 24H9M15 29H9M39 19h-6M39 24h-6M39 29h-6" />
      <path d="M9 9h6M33 39h6M9 39h6M33 9h6" />
      <circle cx="9" cy="9" r="1.7" />
      <circle cx="39" cy="39" r="1.7" />
      <circle cx="9" cy="39" r="1.7" />
      <circle cx="39" cy="9" r="1.7" />
      <circle cx="18" cy="18" r="1" fill="currentColor" stroke="none" />
      <path d="M20.5 24h-3M27.5 24h3M24 20.5v-3M24 27.5v3" strokeOpacity="0.55" />
      <path d="M15 33l-4 4M33 15l4-4" />
      <circle cx="24" cy="24" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  // Chassi com gaiola: arco principal, teto, diagonais, longarinas e
  // nós de solda nos encontros.
  estrutura: (
    <>
      <path d="M9 41 15 13h18l6 28" />
      <path d="M7 41h34" />
      <path d="M15 13l9 14 9-14" />
      <path d="M12 27h24" />
      <path d="M12 27l12 14 12-14" />
      <path d="M19 13v14M29 13v14" />
      <circle cx="15" cy="13" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="33" cy="13" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="27" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="36" cy="27" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="24" cy="41" r="1.6" fill="currentColor" stroke="none" />
      <path d="M18.5 8.5h11M18.5 8.5 15 13M29.5 8.5 33 13" />
      <path d="M9.5 34h29" strokeOpacity="0.55" />
      <path d="M12 27l3.5 7M36 27l-3.5 7" />
      <circle cx="24" cy="27" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  // Viga biapoiada com carga distribuída em setas, apoios hachurados
  // e curva de deflexão tracejada sob a viga.
  'calculo-estrutural': (
    <>
      <path d="M13 5v9M24 5v9M35 5v9" />
      <path d="m9.5 10.5 3.5 3.5 3.5-3.5M20.5 10.5l3.5 3.5 3.5-3.5M31.5 10.5l3.5 3.5 3.5-3.5" />
      <path d="M5 18h38M5 21.5h38" />
      <path d="M5 27c6 6 32 6 38 0" strokeDasharray="4 3.5" />
      <path d="M12 21.5 7.5 31h9zM36 21.5 31.5 31h9z" />
      <path d="M5 34h12M31 34h12" />
      <path d="m7 37 2.5-3M11 37l2.5-3M33 37l2.5-3M37 37l2.5-3" />
      <path d="M24 30v7M21 34.5l3 3 3-3" />
      <path d="M8 9.5h32" strokeDasharray="3 3.5" strokeOpacity="0.55" />
      <path d="M10.5 18v3.5M16 18v3.5M21.5 18v3.5M27 18v3.5M32.5 18v3.5M38 18v3.5" strokeOpacity="0.55" />
      <circle cx="24" cy="31.5" r="1.4" fill="currentColor" stroke="none" />
      <path d="M12 40.5h24M12 38.5v4M36 38.5v4" />
    </>
  ),
  // Pessoa no centro cercada pelos quatro selos da gestão: relógio,
  // engrenagem, gráfico e dinheiro, ligados por órbita tracejada.
  gestao: (
    <>
      <circle cx="24" cy="24" r="16.5" strokeDasharray="3.5 4" />
      <circle cx="24" cy="20" r="4.2" />
      <path d="M15.5 34c1.8-5 15.2-5 17 0" />
      <circle cx="10" cy="12" r="5.2" fill="currentColor" fillOpacity="0.14" />
      <path d="M10 9v3l2.2 1.6" />
      <circle cx="38" cy="12" r="5.2" fill="currentColor" fillOpacity="0.14" />
      <circle cx="38" cy="12" r="1.7" />
      <path d="M38 8.2v1.6M38 14.2v1.6M34.2 12h1.6M40.2 12h1.6M35.3 9.3l1.1 1.1M39.6 13.6l1.1 1.1M40.7 9.3l-1.1 1.1M36.4 13.6l-1.1 1.1" />
      <circle cx="10" cy="36" r="5.2" fill="currentColor" fillOpacity="0.14" />
      <path d="M7.5 38.5v-3M10 38.5v-5M12.5 38.5v-4" />
      <circle cx="38" cy="36" r="5.2" fill="currentColor" fillOpacity="0.14" />
      <text
        x="38"
        y="39.2"
        textAnchor="middle"
        fontSize="8.5"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        $
      </text>
      <path d="M16.5 12.5c2-2.2 4.8-3.4 7.5-3.4s5.5 1.2 7.5 3.4" strokeOpacity="0.55" />
      <path d="M16.5 35.5c2 2.2 4.8 3.4 7.5 3.4s5.5-1.2 7.5-3.4" strokeOpacity="0.55" />
      <circle cx="24" cy="7.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="24" cy="40.5" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
};

const SIMPLE: Record<SubsystemIconSlug, ReactNode> = {
  // Motor: bloco com cabeçote e polia no centro.
  powertrain: (
    <>
      <path d="M16 16V10h14v6" />
      <path d="M8 16h32v18h-6v6h-8v-6H16v6h-6v-6H8z" />
      <circle cx="24" cy="25" r="4.4" />
    </>
  ),
  // Amortecedor: pratos nas pontas e mola em zigue-zague no meio.
  'suspensao-direcao': (
    <>
      <path d="M12 6h24" />
      <path d="M24 6v5" />
      <path d="M16 11h16l-16 6h16l-16 6h16l-16 6h16" />
      <path d="M24 29v13" />
      <path d="M12 42h24" />
    </>
  ),
  // Disco de freio: disco, cubo e furos de ventilação.
  freios: (
    <>
      <circle cx="24" cy="24" r="17" />
      <circle cx="24" cy="24" r="6" />
      <circle cx="24" cy="13.6" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="33" cy="20.4" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="30" cy="31.6" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18" cy="31.6" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="15" cy="20.4" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  // Circuito: chip central com trilhas e nós nas pontas.
  eletronica: (
    <>
      <rect x="18" y="18" width="12" height="12" rx="2" />
      <path d="M24 18V10M24 38v-8M18 24H10M38 24h-8" />
      <path d="M10 10h8M30 38h8" />
      <circle cx="10" cy="10" r="2.8" />
      <circle cx="38" cy="38" r="2.8" />
      <circle cx="10" cy="38" r="2.8" />
      <path d="M10 35.2V24" />
    </>
  ),
  // Treliça do chassi: triângulo com montante e diagonais.
  estrutura: (
    <>
      <path d="M24 8 40 40H8z" />
      <path d="M24 8v32" />
      <path d="M15.2 24h17.6" />
      <path d="M15.2 24 24 40M32.8 24 24 40" />
    </>
  ),
  // Viga com carga no meio e curva de deflexão.
  'calculo-estrutural': (
    <>
      <path d="M24 6v10" />
      <path d="m18 11 6 6 6-6" />
      <path d="M6 24h36" />
      <path d="M6 24c6 9 30 9 36 0" />
      <path d="M10 42h8M30 42h8" />
      <path d="M14 35v7M34 35v7" />
    </>
  ),
  // Prancheta com visto: gestão e conferência.
  gestao: (
    <>
      <rect x="12" y="9" width="24" height="33" rx="4" />
      <path d="M19 9V6h10v3" />
      <path d="m18.4 28.4 4.2 4.2 7.6-8.6" />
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
