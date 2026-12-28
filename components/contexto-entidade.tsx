'use client';

// Entidade em tela para o CalangoGPT (G3): o módulo que está mostrando
// uma entidade registra só { kind, id } e o launcher envia a referência
// junto da pergunta, com a especialidade sugerida da tela. Nenhum botão
// de perguntar nasce aqui: a porta única continua sendo o launcher.
// O rótulo é resolvido contra o registro real e revalidado no
// servidor; referência fora do acesso é ignorada e declarada.

import { useEffect } from 'react';
import {
  setScreenEntityReferences, type ScreenReference,
} from '@/lib/contexto-tela';

/** Registra a entidade em tela enquanto o módulo está montado.
 *  `source` identifica o módulo para desmontar sem apagar a referência
 *  de outro. Referência vazia limpa a fonte. */
export function useScreenEntityReference(
  source: string, references: ScreenReference[],
): void {
  const key = references.map((ref) => `${ref.kind}:${ref.id}`).join('|');
  useEffect(() => {
    setScreenEntityReferences(source, references);
    return () => setScreenEntityReferences(source, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key]);
}
