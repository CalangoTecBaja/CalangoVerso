// Geração e dono de carga (Operação Refinamento OR1).
//
// Defeito corrigido: loadSupabase e a carga sensível não tinham geração
// nem dono. Duas cargas concorrentes terminavam na ordem da rede e a
// resposta vencida podia sobrescrever o estado, inclusive depois de
// troca de conta no mesmo aparelho.
//
// Uso: quem inicia uma carga guarda o token; antes de aplicar qualquer
// resultado, confere isCurrent(token). Resultado vencido é descartado
// sem tocar estado, erro ou loading de quem assumiu depois.

export interface LoadToken {
  generation: number;
  owner: string | null;
}

export class LoadGuard {
  private generation = 0;
  private owner: string | null = null;

  /** Nova geração: invalida qualquer carga anterior deste guarda. */
  begin(owner: string | null = null): LoadToken {
    this.generation += 1;
    this.owner = owner;
    return { generation: this.generation, owner };
  }

  /** Token da geração vigente, sem invalidar cargas irmãs (ex.: abas
   *  sensíveis diferentes da mesma sessão). */
  tokenFor(owner: string | null): LoadToken {
    return { generation: this.generation, owner };
  }

  /** Amarra o dono descoberto no meio da carga (auth.getUser), só se a
   *  geração continua sendo a dela. Devolve false se já venceu. */
  claimOwner(token: LoadToken, owner: string | null): boolean {
    if (token.generation !== this.generation) return false;
    this.owner = owner;
    token.owner = owner;
    return true;
  }

  /** Troca de conta ou saída: tudo que está em voo vence na hora. */
  invalidate(): void {
    this.generation += 1;
    this.owner = null;
  }

  isCurrent(token: LoadToken): boolean {
    return token.generation === this.generation
      && token.owner === this.owner;
  }

  get currentOwner(): string | null {
    return this.owner;
  }

  get currentGeneration(): number {
    return this.generation;
  }
}
