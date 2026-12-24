'use client';

// Fallback acessível dos módulos carregados sob demanda (Fase 10):
// enquanto o chunk da aba baixa, leitor de tela ouve o que está
// carregando (role=status) e a área anuncia ocupação (aria-busy) —
// nunca tela branca nem módulo vazio fingindo "sem registros".

export function ModuleLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center dark:border-carbon-700"
    >
      <span
        aria-hidden
        className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-300 border-t-calango motion-reduce:animate-none dark:border-carbon-700 dark:border-t-calango"
      />
      <p className="break-words text-sm font-semibold text-neutral-700 dark:text-neutral-300">
        Carregando {label}…
      </p>
    </div>
  );
}
