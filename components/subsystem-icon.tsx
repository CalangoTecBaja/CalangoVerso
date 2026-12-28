'use client';

// Ícones próprios dos sete subsistemas, desenhados numa grade única
// de 24 com o mesmo traço de 2 e pontas arredondadas, para o conjunto
// ler como família e continuar reconhecível em tamanho pequeno.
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

const DRAWINGS: Record<SubsystemIconSlug, ReactNode> = {
  // Motor: bloco com cabeçote e polia no centro.
  powertrain: (
    <>
      <path d="M8 8V5h7v3" />
      <path d="M4 8h16v9h-3v3h-4v-3H8v3H5v-3H4z" />
      <circle cx="12" cy="12.5" r="2.2" />
    </>
  ),
  // Amortecedor: pratos nas pontas e mola em zigue-zague no meio.
  'suspensao-direcao': (
    <>
      <path d="M6 3h12" />
      <path d="M12 3v2.5" />
      <path d="M8 5.5h8l-8 3h8l-8 3h8l-8 3h8" />
      <path d="M12 14.5V21" />
      <path d="M6 21h12" />
    </>
  ),
  // Disco de freio: disco, cubo e furos de ventilação.
  freios: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="6.8" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="10.2" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="15" cy="15.8" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="9" cy="15.8" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="7.5" cy="10.2" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),
  // Circuito: chip central com trilhas e nós nas pontas.
  eletronica: (
    <>
      <rect x="9" y="9" width="6" height="6" rx="1" />
      <path d="M12 9V5M12 19v-4M9 12H5M19 12h-4" />
      <path d="M5 5h4M15 19h4" />
      <circle cx="5" cy="5" r="1.4" />
      <circle cx="19" cy="19" r="1.4" />
      <circle cx="5" cy="19" r="1.4" />
      <path d="M5 17.6V12" />
    </>
  ),
  // Treliça do chassi: triângulo com montante e diagonais.
  estrutura: (
    <>
      <path d="M12 4 20 20H4z" />
      <path d="M12 4v16" />
      <path d="M7.6 12h8.8" />
      <path d="M7.6 12 12 20M16.4 12 12 20" />
    </>
  ),
  // Viga com carga no meio e curva de deflexão.
  'calculo-estrutural': (
    <>
      <path d="M12 3v5" />
      <path d="m9 5.5 3 3 3-3" />
      <path d="M3 12h18" />
      <path d="M3 12c3 4.5 15 4.5 18 0" />
      <path d="M5 21h4M15 21h4" />
      <path d="M7 17.5V21M17 17.5V21" />
    </>
  ),
  // Prancheta com visto: gestão e conferência.
  gestao: (
    <>
      <rect x="6" y="4.5" width="12" height="16.5" rx="2" />
      <path d="M9.5 4.5V3h5v1.5" />
      <path d="m9.2 14.2 2.1 2.1 3.8-4.3" />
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
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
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
      {DRAWINGS[key]}
    </svg>
  );
}
