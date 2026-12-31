// Seções da janela de subsistema (S1 a S3, 2026-12-31): a página
// longa virou abas no padrão do Início. Visão geral abre de cara,
// Dimensionamento só existe em Freios e cada bloco tem uma casa só.
// A aba ativa mora em ?secao= para não colidir com o ?aba= do hub.

export type SubsystemSectionId =
  | 'visao-geral' | 'dimensionamento' | 'trabalho'
  | 'conhecimento' | 'oficina';

export interface SubsystemSection {
  id: SubsystemSectionId;
  label: string;
  icon: string;
}

const BASE_SECTIONS: SubsystemSection[] = [
  { id: 'visao-geral', label: 'Visão geral', icon: 'LayoutDashboard' },
  { id: 'trabalho', label: 'Trabalho', icon: 'ClipboardList' },
  { id: 'conhecimento', label: 'Conhecimento', icon: 'BookOpen' },
  { id: 'oficina', label: 'Oficina', icon: 'Wrench' },
];

const DIMENSIONAMENTO: SubsystemSection = {
  id: 'dimensionamento', label: 'Dimensionamento', icon: 'Gauge',
};

/** Abas do subsistema, na ordem da barra. Dimensionamento só em Freios. */
export function subsystemSections(slug: string): SubsystemSection[] {
  if (slug !== 'freios') return BASE_SECTIONS;
  return [BASE_SECTIONS[0], DIMENSIONAMENTO, ...BASE_SECTIONS.slice(1)];
}

/** Seção pedida na URL, resolvida: inválida ou de outro subsistema
 *  cai em Visão geral, nunca em tela morta. */
export function resolveSubsystemSection(
  slug: string, raw: string | null | undefined,
): SubsystemSectionId {
  const found = subsystemSections(slug).find((section) => section.id === raw);
  return found ? found.id : 'visao-geral';
}

/** Link para a seção dona do bloco. Visão geral é a base, sem
 *  parâmetro; as demais dizem a aba na URL. */
export function subsystemSectionHref(
  subsystemId: string, section: SubsystemSectionId,
): string {
  return section === 'visao-geral'
    ? `/subsistemas/${subsystemId}`
    : `/subsistemas/${subsystemId}?secao=${section}`;
}
