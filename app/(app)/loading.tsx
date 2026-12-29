import { ModuleLoading } from '@/components/module-loading';

// Troca de hub sem tela antiga congelada (auditoria de 2026-12-28):
// sem este arquivo, o Next mantinha a tela anterior até a rota nova
// ficar pronta e o clique parecia quebrado. Com ele, a área de
// conteúdo anuncia o carregamento na hora e a sidebar continua.
export default function Loading() {
  return <ModuleLoading label="a próxima tela" />;
}
