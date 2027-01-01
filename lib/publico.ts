// Público compartilhado (ondas L1 a L4 da revisão de layout do
// público, 2027-01-01): tipos, textos de regra e seleção guardada
// do seletor único de público, usado por Formulários e por
// Assinaturas, sem cópia própria em nenhum dos dois. A resolução do
// recorte continua em lib/assinaturas.ts (resolveAudienceRefs,
// união de recortes da 0092) e a cerca de escopo continua
// signatureSharesScope, conferida de novo no servidor. Aqui só
// mora o desenho comum: quem monta público em qualquer hub lê a
// mesma regra, escrita uma vez.

import type { AudienceKind } from './assinaturas';

export type { AudienceKind };

/** Escolha de público em montagem: um tipo, um ou mais recortes
 *  dele em união (modo recorte único guarda no máximo um) ou
 *  pessoas nomeadas. Lista nominal congela na abertura, como
 *  antes: o pick é só a montagem, nunca o público gravado. */
export interface PublicoPick {
  kind: AudienceKind;
  refs: string[];
  namedIds: string[];
}

export const emptyPublicoPick = (): PublicoPick => ({
  kind: 'pessoas', refs: [], namedIds: [],
});

/** Tipos visíveis como chips, na ordem da tela. Equipe toda só
 *  aparece para quem comanda (canManageAll de quem chama). */
export const PUBLICO_TIPOS: {
  kind: AudienceKind; label: string; soComando?: boolean;
}[] = [
  { kind: 'pessoas', label: 'Pessoas' },
  { kind: 'subsistema', label: 'Subsistema' },
  { kind: 'nucleo', label: 'Núcleo' },
  { kind: 'cargo', label: 'Cargo' },
  { kind: 'temporada_ingresso', label: 'Temporada' },
  { kind: 'competicao', label: 'Competição' },
  { kind: 'equipe_toda', label: 'Equipe toda', soComando: true },
];

/** Textos de regra do público, fonte única. Regra permanente não
 *  ocupa a tela: mora no Como funciona recolhido do seletor e só
 *  a exceção (fora do escopo) aparece aberta, na barra de resumo.
 *  UI sem travessão, como no resto do sistema. */
export const PUBLICO_TEXTO = {
  comoFunciona: [
    'Ao abrir, o público vira lista nominal congelada: quem '
      + 'entrar na equipe depois só entra se o responsável '
      + 'adicionar, declarado.',
    'Conta oculta e conta inativa ficam fora das listas e do '
      + 'público resolvido.',
    'Recortes do mesmo tipo somam em união: quem estiver em '
      + 'qualquer um entra, com a pessoa contada uma vez.',
    'Sem a permissão de comando do hub, o público só alcança '
      + 'quem tem o mesmo subsistema principal que você ou '
      + 'participa do núcleo que você lidera. '
      + 'Vínculo secundário não basta.',
  ],
  /** Linhas do Como funciona só de Formulários, passadas pelo
   *  contexto: anunciar e aviso por grupo não existem em
   *  Assinaturas, e regra de um hub não vaza para o outro. */
  comoFuncionaFormularios: [
    'Anunciar antes da janela mostra cartão mínimo em Para '
      + 'responder, com título e data de abertura, sem '
      + 'perguntas. Nasce desligado.',
    'Aviso interno sai para cada grupo quando a janela dele '
      + 'abrir.',
  ],
  /** Linhas do Como funciona só de Assinaturas: aviso da coleta
   *  e e-mail desligado, como a conferência antiga declarava. */
  comoFuncionaAssinaturas: [
    'Aviso interno sai para o público ao abrir a coleta. '
      + 'E-mail de aviso não está ligado: quem não abre o '
      + 'sistema não recebe aviso fora dele.',
    'Equipe toda é só do comando, com signatures.manage_all.',
  ],
  uniao: 'quem estiver em qualquer um entra',
  foraEscopoCurto: 'Fora do escopo recusa o todo, sem gravar '
    + 'parte.',
  anunciarAjuda: 'Cartão mínimo em Para responder com título e '
    + 'data de abertura, sem perguntas. Desligado por padrão.',
  ninguem: 'Ninguém neste público ainda. Ajuste o recorte acima.',
} as const;

/** Pessoa da lista nomeada, já resolvida por quem chama: nome,
 *  apoio curto (cargo e subsistema principal), cor do subsistema
 *  principal para as iniciais e selo de estado quando o contexto
 *  conhece um (em outro grupo, retirado, fora do escopo). Nenhum
 *  dado além do institucional já visível na Equipe. */
export interface PublicoPessoa {
  id: string;
  nome: string;
  apoio?: string;
  cor?: string;
  estado?: { rotulo: string; tom: 'neutro' | 'vermelho' } | null;
}

/** Recorte marcável de um tipo (subsistema, cargo e afins). */
export interface PublicoRecorte {
  id: string;
  label: string;
  apoio?: string;
}

/** Linha da barra de resumo única: o que decide o clique, sem
 *  linha de zero (quem chama só passa linha com gente) e com os
 *  nomes recolhidos quando houver. Fora do escopo não entra
 *  aqui: é a linha vermelha própria do seletor. */
export interface PublicoResumoLinha {
  chave: string;
  texto: string;
  nomes?: string[];
}

export type PublicoModoRecortes = 'uniao' | 'unico';

/** Seleção guardada por tipo durante a visita: trocar de tipo
 *  para explorar recorte não apaga a marcação anterior. Nada é
 *  gravado; a contagem viva no cabeçalho e no botão mostra o
 *  tipo ativo. */
export type PublicoMemoria = Partial<Record<AudienceKind, {
  refs: string[]; namedIds: string[];
}>>;

const selecaoDe = (pick: PublicoPick) => ({
  refs: [...pick.refs], namedIds: [...pick.namedIds],
});

/** Troca o tipo guardando a seleção do tipo que sai e devolvendo
 *  a seleção guardada do tipo que entra, se houver. No modo
 *  recorte único, recorte guardado com mais de um item entra só
 *  com o primeiro, como a coleta de hoje guarda. */
export function trocarTipoPublico(
  pick: PublicoPick, novoTipo: AudienceKind,
  memoria: PublicoMemoria,
  modo: PublicoModoRecortes = 'uniao',
): { pick: PublicoPick; memoria: PublicoMemoria } {
  const guardada: PublicoMemoria = {
    ...memoria, [pick.kind]: selecaoDe(pick),
  };
  const volta = guardada[novoTipo];
  const refs = volta ? [...volta.refs] : [];
  return {
    memoria: guardada,
    pick: {
      kind: novoTipo,
      refs: modo === 'unico' ? refs.slice(0, 1) : refs,
      namedIds: volta ? [...volta.namedIds] : [],
    },
  };
}

/** Marca ou desmarca um recorte. União soma; recorte único troca
 *  o marcado pelo novo, e desmarcar o único limpa. */
export function alternarRecortePublico(
  pick: PublicoPick, refId: string, marcado: boolean,
  modo: PublicoModoRecortes = 'uniao',
): PublicoPick {
  if (modo === 'unico') {
    return { ...pick, refs: marcado ? [refId] : [] };
  }
  return {
    ...pick,
    refs: marcado
      ? [...new Set([...pick.refs, refId])]
      : pick.refs.filter((id) => id !== refId),
  };
}

export function alternarPessoaPublico(
  pick: PublicoPick, pessoaId: string, marcado: boolean,
): PublicoPick {
  return {
    ...pick,
    namedIds: marcado
      ? [...new Set([...pick.namedIds, pessoaId])]
      : pick.namedIds.filter((id) => id !== pessoaId),
  };
}

/** Limpar volta ao começo e apaga a memória da visita: seleção
 *  guardada não ressuscita depois de limpar de propósito. */
export function limparPublico(): {
  pick: PublicoPick; memoria: PublicoMemoria;
} {
  return { pick: emptyPublicoPick(), memoria: {} };
}

/** Há seleção ativa no tipo corrente, para mostrar o limpar. */
export function temSelecaoPublico(pick: PublicoPick): boolean {
  if (pick.kind === 'equipe_toda') return true;
  if (pick.kind === 'pessoas') return pick.namedIds.length > 0;
  return pick.refs.length > 0;
}

export const pessoasTexto = (n: number): string =>
  n === 1 ? '1 pessoa' : `${n} pessoas`;

/** Iniciais para o círculo da linha: primeira letra do primeiro
 *  e do último nome, maiúsculas. */
export function iniciaisPublico(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  const primeira = partes[0][0] ?? '?';
  const ultima = partes.length > 1
    ? partes[partes.length - 1][0] ?? '' : '';
  return (primeira + ultima).toUpperCase();
}

/** Texto legível sobre a cor do subsistema, que é editável no
 *  cadastro: preto ou branco pelo contraste, como no calendário. */
export function textoSobreCorPublico(
  cor?: string,
): '#000000' | '#FFFFFF' {
  if (!cor || !/^#[0-9a-fA-F]{6}$/.test(cor)) return '#000000';
  const canal = (i: number) => {
    const v = parseInt(cor.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminancia = 0.2126 * canal(1) + 0.7152 * canal(3)
    + 0.0722 * canal(5);
  const comPreto = (luminancia + 0.05) / 0.05;
  const comBranco = 1.05 / (luminancia + 0.05);
  return comBranco > comPreto ? '#FFFFFF' : '#000000';
}
