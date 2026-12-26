// Navegação livre nas etapas da ficha de membro (2026-12-25):
// qualquer chip clicável (visited é só indicador visual), saída da
// etapa editada valida e salva, etapa intocada inválida só bloqueia
// ao avançar/Continuar e libera voltar/Revisão, e a Revisão lista as
// pendências de todas as etapas editáveis com botão para a etapa.
// Asserts estáticos sobre a fonte, sem navegador e sem Supabase.
// Uso: node scripts/test-ficha-navegacao.mjs
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ui = lerFonteExpandida(root, 'components/modules/membros.tsx');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

/** Recorte da fonte entre dois marcadores, para o assert não casar
 *  com trecho parecido de outra parte do arquivo. */
const slice = (from, to) => {
  const start = ui.indexOf(from);
  assert.ok(start >= 0, `marcador inicial ausente: ${from}`);
  const end = ui.indexOf(to, start);
  assert.ok(end > start, `marcador final ausente: ${to}`);
  return ui.slice(start, end);
};

const navigation = slice(
  '// Navegação livre entre etapas', 'const requestClose');
const chips = slice(
  'aria-label="Etapas do cadastro"', 'role="progressbar"');
const review = slice(
  'const reviewPendencies', 'Finalidade: gestão interna');
const finalSave = slice('const save = async () => {', 'const fieldError');

// --- Chips livres e acessíveis ----------------------------------------------
check('chip não é desabilitado por visited; só salvando desabilita', () => {
  assert.ok(!ui.includes('disabled={i !== step && !visited.has(i)}'));
  assert.doesNotMatch(ui, /disabled=\{[^}]*visited/);
  assert.ok(chips.includes('disabled={saving}'));
  // visited segue existindo só como indicador visual de estilo.
  assert.ok(chips.includes(': visited.has(i)'));
  assert.ok(!navigation.includes('visited.has'));
});

check('chip é button com aria-current, foco visível e alvo de 40px', () => {
  assert.ok(chips.includes('<button type="button" onClick={() => chipClick(i)}'));
  assert.ok(chips.includes("aria-current={i === step ? 'step' : undefined}"));
  assert.ok(chips.includes('min-h-10'));
  assert.ok(chips.includes('focus-visible:ring-2'));
  assert.ok(chips.includes('focus-visible:outline-none'));
});

check('chips quebram de linha no celular sem estourar', () => {
  assert.ok(ui.includes(
    '<ol className="mb-3 flex flex-wrap gap-1.5" aria-label="Etapas do cadastro">'));
  assert.ok(chips.includes('max-w-full'));
});

// --- Regra de saída da etapa -------------------------------------------------
check('chipClick navega livre para qualquer etapa, sem visited', () => {
  assert.ok(navigation.includes(
    "const chipClick = (index: number) => void navigateTo(index, 'livre');"));
});

check('etapa editada inválida bloqueia qualquer saída declarando erro', () => {
  assert.ok(navigation.includes('const stepEdited = (index: number)'));
  assert.ok(navigation.includes('FORM_STEP_FIELDS[index]'));
  assert.ok(navigation.includes(
    'if (hasErrors && (advancing || stepEdited(step)))'));
  assert.ok(navigation.includes('setErrors(stepErrors);\n      return;'));
});

check('intocada inválida só bloqueia ao avançar ou no Continuar', () => {
  assert.ok(navigation.includes("const advancing = via === 'continuar'"));
  assert.ok(navigation.includes(
    '|| (target > step && target < FORM_STEPS.length - 1);'));
  // Revisão (último índice) não conta como avançar: acessível sempre
  // a partir de etapa intocada, com a pendência listada lá.
  assert.ok(navigation.includes('target < FORM_STEPS.length - 1'));
});

check('sair da etapa salva antes de navegar, em qualquer direção', () => {
  assert.ok(navigation.includes(
    'if (await saveStep(step)) goTo(target);'));
  assert.ok(navigation.includes(
    "const back = () => void navigateTo(step - 1, 'livre');"));
  assert.ok(ui.includes('onClick={back}>Voltar</button>'));
});

check('Continuar segue validando a etapa atual sempre', () => {
  assert.ok(navigation.includes('const next = () => void navigateTo('));
  assert.ok(navigation.includes(
    "Math.min(step + 1, FORM_STEPS.length - 1), 'continuar');"));
  assert.ok(ui.includes("onClick={next}"));
  assert.ok(ui.includes("'Continuar'"));
});

check('sair da Revisão não valida nem salva etapa', () => {
  assert.ok(navigation.includes(
    'if (step === FORM_STEPS.length - 1) { goTo(target); return; }'));
});

check('regra de navegação documentada no código', () => {
  for (const trecho of [
    'visited é',
    'só indicador visual no chip',
    'Etapa intocada e inválida por dado antigo faltante',
    'pendência aparece listada na',
    'O salvamento final continua validando todas as etapas',
  ]) {
    assert.ok(navigation.includes(trecho), trecho);
  }
});

// --- Pendências na Revisão ----------------------------------------------------
check('revisão valida cada etapa editável e lista pendências', () => {
  assert.ok(review.includes('FORM_STEPS.slice(0, -1)'));
  assert.ok(review.includes('errors: Object.values(validateStep(i))'));
  assert.ok(review.includes(
    '.filter((block) => block.errors.length > 0)'));
  assert.ok(review.includes('Pendências para concluir'));
  assert.ok(review.includes('reviewPendencies.map((block)'));
});

check('pendência tem botão acessível para ir à etapa', () => {
  assert.ok(review.includes('onClick={() => goTo(block.step)}>'));
  assert.ok(review.includes('Ir para {block.title}'));
  assert.ok(review.includes('min-h-10'));
  assert.ok(review.includes('focus-visible:ring-2'));
});

check('revisão sem pendência declara, e resumo de alterações continua', () => {
  assert.ok(review.includes(
    'Sem pendências: todas as etapas editáveis estão válidas.'));
  assert.ok(review.includes('reviewBlocks.length === 0'));
  assert.ok(review.includes('Nenhuma alteração nesta sessão.'));
});

// --- Salvamento final e textos -------------------------------------------------
check('salvamento final continua validando todas as etapas', () => {
  assert.ok(finalSave.includes(
    'for (let i = 0; i < FORM_STEPS.length - 1; i++)'));
  assert.ok(finalSave.includes('const stepErrors = validateStep(i);'));
});

check('textos novos da navegação e da revisão sem travessão', () => {
  for (const trecho of [
    'Clique em qualquer etapa para navegar',
    'Pendências para concluir',
    'Sem pendências: todas as etapas editáveis estão válidas.',
    'Ir para {block.title}',
  ]) {
    assert.ok(ui.includes(trecho), trecho);
    assert.ok(!trecho.includes('—'), trecho);
  }
  const novos = ui.split('\n').filter((line) =>
    /Clique em qualquer etapa|Pendências para concluir|Sem pendências|Ir para/.test(line));
  assert.ok(novos.length >= 4);
  for (const line of novos) assert.ok(!line.includes('—'), line);
});

console.log(`\n${passed} verificações da navegação da ficha passaram.`);
