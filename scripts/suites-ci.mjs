// Partição das suítes da CI, descoberta do package.json.
//
// Fonte única: todo script test:*/audit:* entra em exatamente uma
// partição, sem lista escrita à mão em nenhum outro lugar:
// - guarda: test:ci-cobertura, que roda antes da instalação e
//   confere este contrato;
// - principal: as demais suítes sem Postgres, no job principal;
// - postgres: test:pg-*, no job com Postgres descartável (PGlite).
// Suíte nova só precisa entrar no package.json: o ci.yml chama o
// executor por partição e não muda mais a cada onda.
export function particaoSuites(pkg) {
  const todas = Object.keys(pkg.scripts ?? {})
    .filter((nome) => nome.startsWith('test:') || nome.startsWith('audit:'));
  return {
    guarda: todas.filter((nome) => nome === 'test:ci-cobertura'),
    principal: todas.filter((nome) =>
      nome !== 'test:ci-cobertura' && !nome.startsWith('test:pg-')),
    postgres: todas.filter((nome) => nome.startsWith('test:pg-')),
  };
}

export function suitesDaParticao(pkg, particao) {
  const particoes = particaoSuites(pkg);
  if (!(particao in particoes)) {
    throw new Error(
      `partição desconhecida: ${particao}. ` +
      `Use ${Object.keys(particoes).join(', ')}.`);
  }
  return particoes[particao];
}
