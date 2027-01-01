'use client';

// Seletor de público único (ondas L1 a L4): um componente só para
// montar público em qualquer contexto, fino por fora e completo
// por dentro. Formulários usa nos quatro lugares (abrir, adicionar
// grupo, divisão do modelo e repetir modelo) e Assinaturas usa o
// mesmo na nova coleta, os dois em união de recortes, sem cópia.
//
// Anatomia: cabeçalho com título do contexto, contagem viva em
// selo amarelo, limpar e Como funciona recolhido; tipo como chips
// visíveis com seleção guardada por tipo durante a visita; busca
// única com selecionar todos do recorte e só selecionadas; lista
// compacta em duas colunas no desktop e uma no celular, linha de
// 36px sem borda individual, iniciais na cor do subsistema
// principal, nome com cargo e subsistema em apoio e selo de
// estado na linha; selecionadas como chips removíveis; barra de
// resumo única no pé com ver nomes recolhido, linha de zero fora
// e fora do escopo como única linha vermelha. A contagem mora no
// cabeçalho e no botão de ação de quem chama, em nenhum outro
// lugar. Textos de regra vêm de lib/publico.ts, fonte única.
//
// Quem chama resolve o público (resolveAudienceRefs) e a cerca de
// escopo (signatureSharesScope) e passa nomes e conferência
// prontos: o seletor não conhece tabela, hub nem regra de gravar.

import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PUBLICO_TEXTO, PUBLICO_TIPOS, alternarPessoaPublico,
  alternarRecortePublico, iniciaisPublico, limparPublico,
  pessoasTexto, temSelecaoPublico, textoSobreCorPublico,
  trocarTipoPublico, type AudienceKind, type PublicoMemoria,
  type PublicoModoRecortes, type PublicoPessoa, type PublicoPick,
  type PublicoRecorte, type PublicoResumoLinha,
} from '@/lib/publico';
import { chipCls, inputCls } from './ui';

export interface PublicoSeletorProps {
  /** Título do contexto, ex.: Público da abertura, Quem entra
   *  neste grupo, Público da coleta. */
  titulo: string;
  pick: PublicoPick;
  onChange: (pick: PublicoPick) => void;
  /** Equipe toda só aparece com isto ligado, só comando. */
  canManageAll?: boolean;
  /** União de recortes do mesmo tipo (padrão) ou recorte único,
   *  para contexto que ainda guarda um recorte só. */
  modoRecortes?: PublicoModoRecortes;
  /** Nota curta declarando o recorte único, quando o contexto
   *  precisar declarar a diferença na tela. */
  notaRecorteUnico?: string;
  refOptions: (kind: AudienceKind) => PublicoRecorte[];
  /** Pessoas nomeáveis, já ativas e visíveis: conta oculta e
   *  inativa fora é responsabilidade de quem chama. */
  pessoas: PublicoPessoa[];
  /** Público resolvido do pick atual, para contagem e ver nomes. */
  resolvidos: { id: string; nome: string }[];
  /** Nomes fora do escopo de quem monta: linha vermelha na barra
   *  de resumo e botão de ação travado por quem chama, como hoje. */
  foraEscopoNomes?: string[];
  /** Conferência do contexto em linhas sem zero, fundida na barra
   *  de resumo. Sem linhas, a barra mostra só ver nomes. */
  resumo?: PublicoResumoLinha[];
  /** Controle do contexto dentro da barra de resumo, ex.: mover
   *  quem já está em outro grupo, só quando há quem mover. */
  resumoExtra?: ReactNode;
  /** Atalho curto do contexto ao lado do título, ex.: dividir em
   *  grupos. Sem parágrafo. */
  cabecalhoExtra?: ReactNode;
  /** Linhas a mais no Como funciona, próprias do contexto. */
  comoFuncionaExtra?: string[];
}

const focoCls = 'focus-visible:outline-none focus-visible:ring-2 '
  + 'focus-visible:ring-yellow-600/60 '
  + 'dark:focus-visible:ring-calango/60';
const acaoPequenaCls = 'inline-flex min-h-9 shrink-0 items-center '
  + 'rounded-lg border border-neutral-300 px-2.5 text-xs '
  + 'font-semibold text-neutral-700 transition '
  + 'hover:border-neutral-500 hover:text-neutral-900 '
  + 'dark:border-carbon-700 dark:text-neutral-300 '
  + `dark:hover:border-carbon-600 dark:hover:text-white ${focoCls}`;

const normalize = (value: string) => value.normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const matches = (haystack: string, query: string) =>
  !normalize(query) || normalize(haystack).includes(normalize(query));

interface ItemLista {
  id: string;
  label: string;
  apoio?: string;
  cor?: string;
  estado?: PublicoPessoa['estado'];
  checked: boolean;
}

export function PublicoSeletor({
  titulo, pick, onChange, canManageAll = false,
  modoRecortes = 'uniao', notaRecorteUnico, refOptions, pessoas,
  resolvidos, foraEscopoNomes = [], resumo = [], resumoExtra,
  cabecalhoExtra, comoFuncionaExtra = [],
}: PublicoSeletorProps) {
  const [query, setQuery] = useState('');
  const [soSelecionadas, setSoSelecionadas] = useState(false);
  const [comoFunciona, setComoFunciona] = useState(false);
  const [memoria, setMemoria] = useState<PublicoMemoria>({});
  // Reset externo (depois de gravar, quem chama zera o pick) apaga
  // a seleção guardada da visita; desmarcar tudo à mão não apaga,
  // porque o pick emitido aqui já nasce conhecido.
  const emitidoRef = useRef(JSON.stringify(pick));
  const pickKey = JSON.stringify(pick);
  useEffect(() => {
    if (pickKey === emitidoRef.current) return;
    emitidoRef.current = pickKey;
    const atual = JSON.parse(pickKey) as PublicoPick;
    if (atual.kind === 'pessoas' && !atual.refs.length
      && !atual.namedIds.length) {
      setMemoria({});
      setQuery('');
      setSoSelecionadas(false);
    }
  }, [pickKey]);

  const emit = (next: PublicoPick) => {
    emitidoRef.current = JSON.stringify(next);
    onChange(next);
  };

  const trocarTipo = (kind: AudienceKind) => {
    if (kind === pick.kind) return;
    const trocado = trocarTipoPublico(
      pick, kind, memoria, modoRecortes);
    setMemoria(trocado.memoria);
    setQuery('');
    setSoSelecionadas(false);
    emit(trocado.pick);
  };

  const limpar = () => {
    const limpo = limparPublico();
    setMemoria(limpo.memoria);
    setQuery('');
    setSoSelecionadas(false);
    emit(limpo.pick);
  };

  const ehPessoas = pick.kind === 'pessoas';
  const ehEquipeToda = pick.kind === 'equipe_toda';
  const opcoes = ehPessoas || ehEquipeToda
    ? [] : refOptions(pick.kind);
  const itens: ItemLista[] = ehPessoas
    ? pessoas.map((pessoa) => ({
      id: pessoa.id, label: pessoa.nome, apoio: pessoa.apoio,
      cor: pessoa.cor, estado: pessoa.estado,
      checked: pick.namedIds.includes(pessoa.id),
    }))
    : opcoes.map((opcao) => ({
      id: opcao.id, label: opcao.label, apoio: opcao.apoio,
      checked: pick.refs.includes(opcao.id),
    }));
  const visiveis = itens.filter((item) =>
    matches(`${item.label} ${item.apoio ?? ''}`, query)
    && (!soSelecionadas || item.checked));
  const selecionados = itens.filter((item) => item.checked);

  const alternar = (item: ItemLista, marcado: boolean) => {
    emit(ehPessoas
      ? alternarPessoaPublico(pick, item.id, marcado)
      : alternarRecortePublico(pick, item.id, marcado, modoRecortes));
  };
  const selecionarTodos = () => {
    const ids = visiveis.map((item) => item.id);
    emit(ehPessoas
      ? { ...pick, namedIds: [...new Set([...pick.namedIds, ...ids])] }
      : { ...pick, refs: [...new Set([...pick.refs, ...ids])] });
  };

  const buscaLabel = ehPessoas
    ? 'Buscar pessoa do público' : 'Buscar recorte do público';

  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold">{titulo}</span>
        {cabecalhoExtra}
        <span className="ml-auto inline-flex items-center gap-2">
          <span className="rounded-full bg-calango px-2 py-0.5 text-xs font-bold text-black">
            {pessoasTexto(resolvidos.length)}
          </span>
          {temSelecaoPublico(pick) && (
            <button type="button" onClick={limpar}
              className={`text-xs font-semibold underline underline-offset-2 ${focoCls}`}>
              Limpar
            </button>
          )}
          <button type="button" aria-expanded={comoFunciona}
            onClick={() => setComoFunciona(!comoFunciona)}
            className={`text-xs font-semibold text-neutral-600 underline underline-offset-2 dark:text-neutral-400 ${focoCls}`}>
            Como funciona
          </button>
        </span>
      </div>
      {comoFunciona && (
        <ul className="grid gap-1 rounded-lg bg-neutral-50 px-3 py-2 text-xs leading-relaxed text-neutral-700 dark:bg-carbon-900 dark:text-neutral-300">
          {[...PUBLICO_TEXTO.comoFunciona, ...comoFuncionaExtra]
            .map((linha) => <li key={linha}>{linha}</li>)}
        </ul>
      )}

      <div className="flex flex-wrap gap-1.5" role="group"
        aria-label="Tipo de público">
        {PUBLICO_TIPOS
          .filter((tipo) => !tipo.soComando || canManageAll)
          .map((tipo) => (
            <button key={tipo.kind} type="button"
              className={`${chipCls(pick.kind === tipo.kind)} ${focoCls}`}
              aria-pressed={pick.kind === tipo.kind}
              onClick={() => trocarTipo(tipo.kind)}>
              {tipo.label}
            </button>
          ))}
      </div>

      {ehEquipeToda ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Equipe toda ativa entra neste público.
        </p>
      ) : (
        <>
          {selecionados.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selecionados.map((item) => (
                <span key={item.id}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-yellow-600/50 bg-calango/25 px-2 py-0.5 text-xs font-semibold text-neutral-900 dark:border-calango/50 dark:bg-calango/15 dark:text-neutral-100">
                  <span className="truncate">{item.label}</span>
                  <button type="button"
                    aria-label={`Remover ${item.label} do público`}
                    className={`shrink-0 rounded-full ${focoCls}`}
                    onClick={() => alternar(item, false)}>
                    <X size={12} aria-hidden />
                  </button>
                </span>
              ))}
              {!ehPessoas && modoRecortes === 'uniao'
                && selecionados.length > 1 && (
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {PUBLICO_TEXTO.uniao}
                </span>
              )}
              {!ehPessoas && modoRecortes === 'unico'
                && notaRecorteUnico && (
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {notaRecorteUnico}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="relative min-w-0 flex-1 basis-40">
              <Search size={16} aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
              <input className={`${inputCls} pl-8`} value={query}
                aria-label={buscaLabel} placeholder={buscaLabel}
                onChange={(e) => setQuery(e.target.value)} />
            </span>
            {modoRecortes === 'uniao' || ehPessoas ? (
              <button type="button" className={acaoPequenaCls}
                onClick={selecionarTodos}
                disabled={visiveis.length === 0}>
                Selecionar todos
              </button>
            ) : null}
            <button type="button" aria-pressed={soSelecionadas}
              onClick={() => setSoSelecionadas(!soSelecionadas)}
              className={`${acaoPequenaCls} ${soSelecionadas
                ? 'border-neutral-900 bg-neutral-900 text-white hover:text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black dark:hover:text-black'
                : ''}`}>
              Só selecionadas
            </button>
          </div>

          {visiveis.length === 0 ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              {soSelecionadas && selecionados.length === 0
                ? 'Nada selecionado ainda.'
                : ehPessoas
                  ? 'Nenhuma pessoa com essa busca.'
                  : 'Nenhum recorte com essa busca.'}
            </p>
          ) : (
            <ul aria-label={titulo}
              className="grid max-h-72 overflow-y-auto pr-1 sm:grid-cols-2 sm:gap-x-3">
              {visiveis.map((item) => (
                <li key={item.id} className="min-w-0">
                  <label
                    className={`flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md border-b border-neutral-100 px-2 text-sm focus-within:ring-2 focus-within:ring-yellow-600/60 dark:border-carbon-700/60 dark:focus-within:ring-calango/60 ${item.checked
                      ? 'bg-calango/20 dark:bg-calango/15' : ''}`}>
                    <input type="checkbox"
                      className={`h-4 w-4 shrink-0 accent-yellow-500 ${focoCls}`}
                      checked={item.checked}
                      aria-label={item.apoio
                        ? `${item.label}, ${item.apoio}` : item.label}
                      onChange={(e) => alternar(
                        item, e.target.checked)} />
                    <span aria-hidden
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold ${item.cor
                        ? '' : 'bg-neutral-200 text-neutral-700 dark:bg-carbon-700 dark:text-neutral-200'}`}
                      style={item.cor ? {
                        backgroundColor: item.cor,
                        color: textoSobreCorPublico(item.cor),
                      } : undefined}>
                      {iniciaisPublico(item.label)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{item.label}</span>
                      {item.apoio && (
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {' · '}{item.apoio}
                        </span>
                      )}
                    </span>
                    {item.estado && (
                      <span
                        className={`max-w-[45%] shrink-0 truncate rounded-full border px-1.5 py-0.5 text-[11px] font-semibold ${item.estado.tom === 'vermelho'
                          ? 'border-red-500/50 text-red-700 dark:text-red-300'
                          : 'border-neutral-300 text-neutral-600 dark:border-carbon-600 dark:text-neutral-300'}`}>
                        {item.estado.rotulo}
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="grid gap-1 border-t border-neutral-200 pt-2 text-sm dark:border-carbon-700">
        {resumo.map((linha) => (
          <div key={linha.chave}
            className="flex flex-wrap items-baseline gap-x-2">
            <span>{linha.texto}</span>
            {linha.nomes && linha.nomes.length > 0 && (
              <details className="min-w-0 flex-1">
                <summary
                  className={`cursor-pointer text-xs font-semibold underline underline-offset-2 ${focoCls}`}>
                  ver nomes
                </summary>
                <p className="mt-1 max-h-32 overflow-y-auto text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {linha.nomes.join(', ')}
                </p>
              </details>
            )}
          </div>
        ))}
        {resumo.length === 0 && (resolvidos.length > 0 ? (
          <details>
            <summary
              className={`cursor-pointer text-xs font-semibold underline underline-offset-2 ${focoCls}`}>
              ver nomes de quem entra
            </summary>
            <p className="mt-1 max-h-32 overflow-y-auto text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {resolvidos.map((pessoa) => pessoa.nome).join(', ')}
            </p>
          </details>
        ) : (
          <p className="font-semibold">{PUBLICO_TEXTO.ninguem}</p>
        ))}
        {foraEscopoNomes.length > 0 && (
          <p className="font-semibold text-red-700 dark:text-red-300">
            Fora do seu escopo: {foraEscopoNomes.join(', ')}.{' '}
            {PUBLICO_TEXTO.foraEscopoCurto}
          </p>
        )}
        {resumoExtra}
      </div>
    </div>
  );
}
