// Seletor de público único (ondas L1 a L4 da revisão de layout do
// público): trava para o bloco não voltar a duplicar. Um componente
// só nos quatro usos de Formulários e no quinto, a nova coleta de
// Assinaturas em união de recortes, textos de regra em um lugar
// só, sem select de tipo, sem rodapé de contagem da busca e sem
// caixa de conferência de nomes sempre visível. A seleção guardada
// por tipo e os modos união e recorte único são provados na lib
// pura.
// Uso: node scripts/test-publico-seletor.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'publico-seletor-test-'));
prepararModulosPuros(root, tmp);
const publico = await import(
  pathToFileURL(join(tmp, 'publico.mjs')).href);

let passed = 0;
const check = (name, fn) => {
  fn(); passed += 1; console.log(`ok - ${name}`);
};

const formularios = read('components/modules/formularios.tsx');
const assinaturas = read('components/modules/assinaturas.tsx');
const seletor = read('components/publico-seletor.tsx');
const lib = read('lib/publico.ts');

check('tipos em chips, equipe toda só comando', () => {
  assert.deepEqual(publico.PUBLICO_TIPOS.map((t) => t.label), [
    'Pessoas', 'Subsistema', 'Núcleo', 'Cargo', 'Temporada',
    'Competição', 'Equipe toda',
  ]);
  assert.equal(publico.PUBLICO_TIPOS.at(-1).soComando, true);
  assert.ok(seletor.includes('aria-pressed={pick.kind === tipo.kind}'));
  assert.ok(seletor.includes('!tipo.soComando || canManageAll'));
  assert.ok(!seletor.includes('<select'), 'sem select de tipo');
});

check('seleção guardada ao trocar de tipo e voltar', () => {
  const pessoas = {
    kind: 'pessoas', refs: [], namedIds: ['a', 'b'],
  };
  const cargo = publico.trocarTipoPublico(pessoas, 'cargo', {});
  assert.deepEqual(cargo.pick,
    { kind: 'cargo', refs: [], namedIds: [] });
  const marcado = publico.alternarRecortePublico(
    cargo.pick, 'lider_subsistema', true);
  const uniao = publico.alternarRecortePublico(
    marcado, 'gerente', true);
  assert.deepEqual(uniao.refs, ['lider_subsistema', 'gerente']);
  const volta = publico.trocarTipoPublico(
    uniao, 'pessoas', cargo.memoria);
  assert.deepEqual(volta.pick.namedIds, ['a', 'b']);
  const recargo = publico.trocarTipoPublico(
    volta.pick, 'cargo', volta.memoria);
  assert.deepEqual(recargo.pick.refs,
    ['lider_subsistema', 'gerente']);
});

check('modo recorte único troca em vez de somar', () => {
  const pick = { kind: 'cargo', refs: ['gerente'], namedIds: [] };
  const trocado = publico.alternarRecortePublico(
    pick, 'lider_subsistema', true, 'unico');
  assert.deepEqual(trocado.refs, ['lider_subsistema']);
  const limpo = publico.alternarRecortePublico(
    trocado, 'lider_subsistema', false, 'unico');
  assert.deepEqual(limpo.refs, []);
  const guardado = publico.trocarTipoPublico(
    { kind: 'pessoas', refs: [], namedIds: [] }, 'cargo',
    { cargo: { refs: ['gerente', 'lider_subsistema'], namedIds: [] } },
    'unico');
  assert.deepEqual(guardado.pick.refs, ['gerente']);
});

check('limpar apaga a memória e seleção ativa se declara', () => {
  const limpo = publico.limparPublico();
  assert.deepEqual(limpo.pick, publico.emptyPublicoPick());
  assert.deepEqual(limpo.memoria, {});
  assert.equal(publico.temSelecaoPublico(limpo.pick), false);
  assert.equal(publico.temSelecaoPublico(
    { kind: 'equipe_toda', refs: [], namedIds: [] }), true);
  assert.equal(publico.temSelecaoPublico(
    { kind: 'cargo', refs: ['gerente'], namedIds: [] }), true);
});

check('contagem, iniciais e contraste da cor do subsistema', () => {
  assert.equal(publico.pessoasTexto(1), '1 pessoa');
  assert.equal(publico.pessoasTexto(12), '12 pessoas');
  assert.equal(publico.iniciaisPublico('Ana Beatriz Souza'), 'AS');
  assert.equal(publico.iniciaisPublico('Ana'), 'A');
  assert.equal(publico.textoSobreCorPublico('#FFCC00'), '#000000');
  assert.equal(publico.textoSobreCorPublico('#0A0A0A'), '#FFFFFF');
  assert.equal(publico.textoSobreCorPublico(undefined), '#000000');
});

check('um componente só nos quatro usos de Formulários', () => {
  assert.ok(!formularios.includes('AudienceBuilder'));
  assert.equal(
    formularios.split('renderSeletorPublico({').length - 1, 4);
  assert.equal(
    formularios.split('<PublicoSeletor').length - 1, 1);
  for (const titulo of [
    'Público da abertura', 'Quem entra neste grupo',
    'Quem entra em', 'Público da repetição',
  ]) {
    assert.ok(formularios.includes(titulo), titulo);
  }
});

check('textos de regra em um lugar só', () => {
  for (const frase of [
    'vira lista nominal congelada',
    'Conta oculta e conta inativa ficam fora',
    'Vínculo secundário não basta',
    'Cartão mínimo em Para responder com título',
    'Fora do escopo recusa o todo',
  ]) {
    const onde = [formularios, seletor, lib]
      .filter((fonte) => fonte.includes(frase));
    assert.equal(onde.length, 1, frase);
    assert.ok(lib.includes(frase), frase);
  }
  assert.ok(seletor.includes('PUBLICO_TEXTO.comoFunciona'));
  assert.ok(formularios.includes('PUBLICO_TEXTO.anunciarAjuda'));
  assert.ok(formularios.includes(
    'PUBLICO_TEXTO.comoFuncionaFormularios'));
  assert.ok(assinaturas.includes(
    'PUBLICO_TEXTO.comoFuncionaAssinaturas'));
  for (const frase of [
    'E-mail de aviso não está ligado',
    'Equipe toda é só do comando',
    'Anunciar antes da janela mostra cartão mínimo',
  ]) {
    const onde = [formularios, assinaturas, seletor, lib]
      .filter((fonte) => fonte.includes(frase));
    assert.equal(onde.length, 1, frase);
    assert.ok(lib.includes(frase), frase);
  }
});

check('sem rodapé de busca nem conferência sempre visível', () => {
  for (const fonte of [formularios, seletor]) {
    assert.ok(!fonte.includes('Conferência do público'));
    assert.ok(!fonte.includes('Conferência antes de gravar'));
    assert.ok(!fonte.includes('neste recorte de'));
    assert.ok(!fonte.includes('Público do formulário'));
  }
  assert.ok(seletor.includes('ver nomes'));
  assert.ok(seletor.includes('Como funciona'));
  assert.ok(seletor.includes('foraEscopoNomes'));
});

check('anatomia enxuta: busca única, lista compacta, selos', () => {
  assert.equal(seletor.split('aria-label={buscaLabel}').length - 1, 1);
  assert.ok(seletor.includes('Selecionar todos'));
  assert.ok(seletor.includes('Só selecionadas'));
  assert.ok(seletor.includes('aria-pressed={soSelecionadas}'));
  assert.ok(seletor.includes('sm:grid-cols-2'));
  assert.ok(seletor.includes('h-9 min-w-0'));
  assert.ok(seletor.includes('bg-calango px-2'));
  assert.ok(seletor.includes('bg-calango/20'));
  assert.ok(seletor.includes('item.estado'));
  assert.ok(seletor.includes('Remover ${item.label} do público'));
  assert.ok(seletor.includes('dark:'));
});

check('cascas finas: abrir, adicionar, divisão e repetir', () => {
  assert.ok(formularios.includes('Dividir em grupos'));
  assert.ok(formularios.includes('prazo teto'));
  assert.ok(formularios.includes('Abre agora'));
  assert.ok(formularios.includes('Agendar abertura para'));
  assert.ok(formularios.includes('Abrir para ${pessoasTexto('));
  assert.ok(formularios.includes('Criar grupo com ${pessoasTexto('));
  assert.ok(formularios.includes(
    'conference.already_elsewhere_ids.length\n                ? ('));
  assert.ok(formularios.includes('Mover quem já está em outro grupo'));
  assert.ok(formularios.includes('pessoasTexto(resolved.length)'));
  assert.ok(formularios.includes('Criar repetição para'));
  assert.ok(formularios.includes("'fora do escopo'"));
  assert.ok(formularios.includes("'retirado'"));
  assert.ok(formularios.includes('em ${grupo.name}'));
});

check('quinto uso: Assinaturas no seletor único, em união', () => {
  assert.ok(assinaturas.includes(
    "import { PublicoSeletor } from '../publico-seletor';"));
  assert.equal(assinaturas.split('<PublicoSeletor').length - 1, 1);
  assert.ok(assinaturas.includes('titulo="Público da coleta"'));
  assert.ok(assinaturas.includes('modoRecortes="uniao"'));
  assert.ok(assinaturas.includes('resolveAudienceRefs('));
  assert.ok(assinaturas.includes('signatureSharesScope('));
  assert.ok(assinaturas.includes('foraEscopoNomes={'));
  assert.ok(assinaturas.includes("'fora do escopo'"));
  assert.ok(assinaturas.includes(
    'Abrir coleta para {pessoasTexto(resolvidos.length)}'));
  assert.ok(assinaturas.includes('p_audience_refs:'));
  // Sem cópia própria: nenhum select de tipo nem de recorte, sem
  // busca de pessoa própria e sem conferência de nomes aberta.
  assert.ok(!assinaturas.includes('audience_kind: e.target.value'));
  assert.ok(!assinaturas.includes('Recorte do público'));
  assert.ok(!assinaturas.includes('Conferência antes de abrir'));
  assert.ok(!assinaturas.includes('audienceNames'));
  assert.ok(!assinaturas.includes('neste recorte de busca'));
  assert.ok(!assinaturas.includes('resolveAudience('),
    'resolução de um recorte só fora, união no lugar');
});

check('suíte registrada em package.json e descoberta pela CI', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['test:publico-seletor'],
    'node scripts/test-publico-seletor.mjs');
  assert.equal(pkg.scripts['test:pg-assinaturas-publico'],
    'node scripts/assinaturas-publico-pg.mjs');
  // A CI descobre as suítes do package.json por partição: registrar
  // no package.json basta, sem passo escrito à mão no ci.yml.
  const ci = read('.github/workflows/ci.yml');
  assert.ok(ci.includes('node scripts/rodar-suites-ci.mjs principal'));
  assert.ok(ci.includes('node scripts/rodar-suites-ci.mjs postgres'));
});

console.log(`\n${passed} verificações do seletor de público ok`);
