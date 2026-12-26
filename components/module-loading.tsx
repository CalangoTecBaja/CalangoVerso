'use client';

// Fallback acessível dos módulos carregados sob demanda (Fase 10):
// enquanto o chunk da aba baixa, leitor de tela ouve o que está
// carregando (role=status) e a área anuncia ocupação (aria-busy).
// Visual no padrão da marca (components/brand-loading.tsx):
// logotipo da equipe e aviso estilizado, sem tela cheia.

import { BrandLoading } from './brand-loading';

export function ModuleLoading({ label }: { label: string }) {
  return <BrandLoading label={label} />;
}
