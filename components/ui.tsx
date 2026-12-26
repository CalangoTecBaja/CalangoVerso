'use client';

import Image from 'next/image';
import { X } from 'lucide-react';
import {
  useEffect, useId, useRef, useState, type ReactNode, type RefObject,
} from 'react';
import type { ModuleStatus } from '@/lib/nav';

// Alvos de toque >= 40px nas ações/campos principais (min-h-10) e contraste
// AA no tema claro: neutral-600 (7,8:1 no branco) em vez de neutral-500
// (4,35:1 sobre o fundo #F5F5F5) e amarelo escuro legível no foco —
// #FFCC00 sobre branco é 1,51:1 e não serve como texto/anel no claro.
export const inputCls =
  'density-target min-h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none placeholder:text-neutral-600 focus:border-yellow-700 focus:ring-2 focus:ring-yellow-600/40 dark:border-carbon-700 dark:bg-carbon-900 dark:text-neutral-100 dark:placeholder:text-neutral-400 dark:focus:border-calango dark:focus:ring-calango/40';
/** C2, escala tipográfica fechada por papel, não por módulo.
 *  Nenhum nível menor passa do pai em nenhum viewport:
 *  página (h1, um degrau só) > seção (h2) > cartão (h3) > rótulo.
 *  Edo (font-title) só em página, seção e cartão, nunca em rótulo
 *  nem em subtítulo pequeno. Módulo novo escolhe um degrau daqui,
 *  não inventa tamanho próprio para título. */
export const TYPE_SCALE = {
  pagina: 'font-title text-[clamp(1.5rem,5vw,1.875rem)] leading-tight',
  secao: 'font-title text-xl leading-tight',
  cartao: 'font-title text-lg leading-tight',
  rotulo: 'text-xs font-semibold uppercase tracking-wide',
} as const;
export const labelCls = `mb-1 block ${TYPE_SCALE.rotulo} text-neutral-600 dark:text-neutral-400`;
export const btnPrimary =
  'density-target inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-lg bg-calango px-4 py-2 text-center text-sm font-bold leading-snug text-black transition hover:bg-calango-light disabled:cursor-not-allowed disabled:opacity-50';
export const btnGhost =
  'density-target inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 text-center text-sm font-medium leading-snug text-neutral-700 transition hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white';
export const cardCls =
  'min-w-0 rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-carbon-700 dark:bg-carbon-850 dark:shadow-none';

/**
 * OR6, amarelo com função única: amarelo cheio (#FFCC00) é só ação
 * primária (btnPrimary) e marca (logo, faixa, selo da temporada).
 * Seleção e filtro ativo usam inversão neutra (preto no claro, branco
 * no escuro) com aria-pressed/aria-current de quem chama; aviso usa
 * âmbar tingido com borda lateral (warnCls), nunca o amarelo cheio.
 * Assim, o que é clicável para executar se distingue do que está
 * apenas selecionado e do que é alerta.
 */
export const chipCls = (active: boolean): string =>
  `density-target inline-flex min-h-10 max-w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold leading-snug transition ${
    active
      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
      : 'border-neutral-300 text-neutral-700 hover:border-neutral-500 hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:border-carbon-600 dark:hover:text-white'
  }`;
export const warnCls =
  'break-words rounded-xl border border-amber-500/70 border-l-4 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100';

/** Selo de estado — P1: fora de aba/título cotidiano; vive em
 *  Administração › Status. */
export function StatusBadge({ status }: { status: ModuleStatus }) {
  const map: Record<ModuleStatus, { label: string; cls: string }> = {
    completo: { label: 'Completo', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40' },
    parcial: { label: 'Parcial', cls: 'bg-calango/15 text-yellow-800 dark:text-calango border-calango/40' },
    planejado: { label: 'Planejado', cls: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300 border-neutral-500/40' },
  };
  const s = map[status];
  return (
    <span className={`inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase leading-snug tracking-wide ${s.cls}`}>
      {s.label}
    </span>
  );
}

/**
 * C2, cabeçalho único de aba, com teto de altura por variante.
 *
 * Variantes declaradas:
 * - "padrao" (a maioria das abas): título igual ao nome da aba, um
 *   degrau só (TYPE_SCALE.pagina), linha de regra ou estado compacta
 *   quando existe, ações à direita.
 * - "banner" (identidade: Nossa equipe; perfil e detalhe podem
 *   adotar): faixa escura com foto ou marca (media), nome e ações,
 *   mesmo degrau de título, sem resumo duplicado abaixo.
 *
 * Ações: no máximo uma primária amarela (o "Novo X" da aba, sempre
 * aqui) e uma contextual neutra. Chamador legítimo com mais ações
 * funcionais (ex.: detalhe de registro) mantém as suas, sem virar
 * regra. AskCali não mora aqui: a porta contextual é o assistente
 * global do shell, que já sabe a tela.
 *
 * Título e regra vêm de tabHeader() em lib/nav.ts (fonte única).
 * Exceções declaradas de título: saudação do Início, "Nossa equipe"
 * (aba Membros), slogan de Protótipos na linha de descrição e
 * detalhe de registro (nome do registro). Linha dinâmica de estado
 * (acesso, modo demo) pode sobrescrever description no chamador.
 * Sem description, a linha não existe: nada de escopo repetido.
 */
export function PageHeader({
  title, description, actions, variant = 'padrao', eyebrow, media,
}: {
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  variant?: 'padrao' | 'banner';
  /** Selo curto acima do título (ex.: temporada do RIC). */
  eyebrow?: ReactNode;
  /** Foto ou marca à esquerda, só na variante banner. */
  media?: ReactNode;
}) {
  if (variant === 'banner') {
    return (
      <div className="dark relative mb-4 overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50">
        <div className="hazard-stripe h-2" aria-hidden />
        <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
          {media}
          <div className="min-w-0 flex-1 basis-56">
            {eyebrow}
            <h1 className={TYPE_SCALE.pagina}>{title}</h1>
            {description && (
              <p className="mt-0.5 max-w-2xl break-words text-sm leading-relaxed text-neutral-300">
                {description}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        {eyebrow}
        <h1 className={`${TYPE_SCALE.pagina} text-neutral-900 dark:text-neutral-50`}>
          {title}
        </h1>
        {description && <p className="mt-0.5 max-w-2xl break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  // Compacto no padrão do dashboard (2026-12-24): linha com mascote pequeno
  // inteiro (object-contain, sem corte), nunca cartão gigante ocupando a aba.
  return (
    <div className={`${cardCls} flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-4 text-center sm:text-left`}>
      <Image
        src="/mascote-calangotec.png"
        alt="Mascote da CalangoTec"
        width={96}
        height={144}
        sizes="35px"
        className="h-16 w-auto shrink-0 object-contain"
      />
      <div className="min-w-0 max-w-md">
        <p className={`${TYPE_SCALE.cartao} text-neutral-800 dark:text-neutral-100`}>{title}</p>
        {hint && <p className="mt-0.5 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{hint}</p>}
      </div>
    </div>
  );
}

// Pilha de modais abertos: Esc fecha SÓ o do topo (detalhe da tarefa com
// edição/confirmação aninhadas — fechar o de cima nunca fecha nem reabre o
// de baixo). Sem a pilha, cada Modal ouvia o Esc no document e todos
// fechavam juntos.
const modalStack: string[] = [];

/** Elementos focáveis visíveis dentro de um painel (Modal e drawers). */
function focusablesIn(panel: HTMLElement | null): HTMLElement[] {
  return Array.from(
    panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [],
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/**
 * Trap de foco para drawers (menu mobile, filtros), reusando o padrão
 * do Modal: ao abrir, o foco entra no painel; Tab e Shift+Tab circulam
 * dentro dele sem vazar para a página atrás; Esc fecha; ao fechar, o
 * foco volta para quem abriu e a rolagem do fundo é devolvida.
 * `initialFocusRef` aponta o primeiro alvo (ex.: botão fechar); sem
 * ele, o primeiro focável do painel recebe o foco.
 */
export function useFocusTrap(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>,
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    const panel = panelRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'Tab') {
        const items = focusablesIn(panelRef.current);
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panelRef.current?.contains(active))) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && (active === last || !panelRef.current?.contains(active))) {
          e.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (initialFocusRef?.current ?? focusablesIn(panel)[0])?.focus();
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (opener && document.contains(opener)
        && (document.activeElement === document.body
          || panel?.contains(document.activeElement))) {
        opener.focus();
      }
    };
    // panelRef e initialFocusRef são refs estáveis de quem chama.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}


export function Modal({
  open, onClose, title, children, wide,
}: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    modalStack.push(id);
    // Foco: guarda quem abriu para devolver ao fechar (sem isso o foco cai
    // no <body> e quem navega por teclado perde o lugar na página).
    const opener = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    const focusables = () => focusablesIn(panelRef.current);
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'Tab') {
        // Trap: Tab/Shift+Tab circulam dentro do modal do topo; sem isto o
        // foco vaza para a página atrás do overlay (aria-modal promete o
        // contrário para leitor de tela).
        const items = focusables();
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panelRef.current?.contains(active))) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && (active === last || !panelRef.current?.contains(active))) {
          e.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const panel = panelRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const idx = modalStack.indexOf(id);
      if (idx >= 0) modalStack.splice(idx, 1);
      // Só devolve a rolagem quando o último modal fecha.
      if (modalStack.length === 0) document.body.style.overflow = prevOverflow;
      // Devolve o foco a quem abriu, se ele ainda estiver na página e o
      // foco não tiver sido levado para outro modal (aninhado) entretanto.
      if (opener && document.contains(opener)
        && (document.activeElement === document.body
          || panel?.contains(document.activeElement))) {
        opener.focus();
      }
    };
  }, [open, id]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
    >
      <div
        ref={panelRef}
        className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-carbon-700 dark:bg-carbon-850 sm:rounded-2xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={`${id}-title`} className={`min-w-0 ${TYPE_SCALE.secao} text-neutral-900 dark:text-neutral-50`}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-600 hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Confirmação padronizada (OR7): único modal de confirmar/cancelar do
 *  app. Substitui window.confirm e a cópia local de Projetos. Quem chama
 *  nomeia a ação e a consequência no corpo; onConfirm devolve true só
 *  quando a ação aconteceu, e o modal só fecha nesse caso (recusa ou
 *  erro mantém o modal aberto para a pessoa decidir de novo). */
export function ConfirmModal({
  open, title, body, confirmLabel, busyLabel = 'Confirmando…',
  danger = true, onClose, onConfirm,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<boolean> | boolean;
}) {
  const [busy, setBusy] = useState(false);
  const confirmCls = danger
    ? 'inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50'
    : `${btnPrimary} disabled:cursor-not-allowed disabled:opacity-50`;
  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} title={title}>
      <div className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
        {body}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} disabled={busy}
          onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          aria-label={confirmLabel}
          disabled={busy}
          className={confirmCls}
          onClick={async () => {
            setBusy(true);
            try {
              if (await onConfirm()) onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/** Confirmação de exclusão nomeando o registro e o que apaga junto.
 *  Exclusão imediata sem confirmação era o padrão em comunicado,
 *  evento, conversa/memória/rascunho do CalangoGPT, visão salva e
 *  associação CAD: um toque errado apagava sem volta. */
export function ConfirmDeleteModal({
  open, title, body, confirmLabel = 'Excluir', onClose, onConfirm,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  return (
    <ConfirmModal
      open={open} title={title} body={body} confirmLabel={confirmLabel}
      busyLabel="Excluindo…" onClose={onClose} onConfirm={onConfirm}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

export function RestrictedNotice({ what }: { what: string }) {
  return (
    <EmptyState
      title="Acesso restrito"
      hint={`Seu cargo não tem permissão para ${what}. Peça revisão à Capitania ou à Vice-capitania.`}
    />
  );
}

/**
 * OR6: aviso de peso antes de baixar o modelo de segmentação
 * (MediaPipe, cerca de 14 MB na primeira vez, depois em cache).
 * Quem está em rede móvel decide antes, desmarcando a remoção.
 */
export function MediaPipeWeightNotice() {
  return (
    <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
      Remover o fundo roda no seu aparelho e a foto não sai dele. Na
      primeira vez, o modelo de segmentação baixa cerca de 14 MB e
      fica em cache. Em rede móvel, desmarque para não baixar.
    </p>
  );
}
