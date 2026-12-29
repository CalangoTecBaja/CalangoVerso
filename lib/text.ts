/** Remove acentos e diferenças de caixa, sem decidir sobre espaços. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
