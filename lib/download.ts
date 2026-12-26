// Download único do Calangoverso (Operação Refinamento OR7): toda
// baixa de arquivo gerado no navegador passa por aqui. Antes eram sete
// implementações (CSV, mapa, CAD, carteirinha, conversa e rascunho do
// CalangoGPT), com revogação da object URL ora imediata ora em 4 s.
//
// Regras:
// - Âncora temporária anexada ao body, clique e remoção.
// - Object URL revogada após 4 s: revogar no mesmo tick pode cancelar
//   a baixa em alguns navegadores; o atraso é o comportamento que o
//   mapa e o CAD já usavam e vale para todos agora.
// - Nada aqui busca rede: quem chama entrega Blob, texto ou URL pronta.

const REVOKE_DELAY_MS = 4000;

export function downloadUrl(url: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function downloadText(
  filename: string,
  text: string,
  type = 'text/plain;charset=utf-8',
): void {
  downloadBlob(new Blob([text], { type }), filename);
}
