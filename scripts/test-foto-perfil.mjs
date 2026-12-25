// Foto de perfil: entrada até 10 MB, gravação otimizada pequena.
// Lógica pura de lib/profile-photo.ts + contrato da tela. A
// decodificação e o canvas rodam no navegador; aqui prova-se o
// limite, o recorte, a conta de bytes e que a tela usa o otimizador
// em vez do base64 cru com teto de 600 KB.
// Uso: node scripts/test-foto-perfil.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'foto-perfil-test-'));
const source = readFileSync(join(root, 'lib/profile-photo.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const out = join(tmp, 'profile-photo.mjs');
writeFileSync(out, outputText);
const photo = await import(pathToFileURL(out).href);
const {
  PROFILE_PHOTO_MAX_INPUT_BYTES, PROFILE_PHOTO_MAX_STORED_BYTES,
  PROFILE_PHOTO_OUTPUT_SIZE, validateProfilePhotoFile,
  planProfilePhotoCrop, dataUrlBytes, formatPhotoBytes,
} = photo;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('limite de entrada generoso e teto gravado menor que o antigo', () => {
  assert.equal(PROFILE_PHOTO_MAX_INPUT_BYTES, 10 * 1024 * 1024);
  assert.ok(PROFILE_PHOTO_MAX_STORED_BYTES < 600 * 1024,
    'o que grava e viaja no diretório fica menor que o limite antigo');
  assert.equal(PROFILE_PHOTO_OUTPUT_SIZE, 320);
});

check('foto de celular grande entra, acima do limite recusa em português', () => {
  assert.equal(validateProfilePhotoFile(
    { size: 4_800_000, type: 'image/jpeg', name: 'foto.jpg' }), null);
  assert.equal(validateProfilePhotoFile(
    { size: PROFILE_PHOTO_MAX_INPUT_BYTES, type: 'image/png' }), null);
  const over = validateProfilePhotoFile(
    { size: PROFILE_PHOTO_MAX_INPUT_BYTES + 1, type: 'image/jpeg' });
  assert.match(over, /10 MB/);
});

check('arquivo que não é imagem recusa, vazio recusa, HEIC sem type tenta', () => {
  assert.match(validateProfilePhotoFile(
    { size: 1000, type: 'application/pdf' }), /não é uma imagem/);
  assert.match(validateProfilePhotoFile(
    { size: 0, type: 'image/jpeg' }), /vazio/);
  assert.equal(validateProfilePhotoFile({ size: 2_000_000, type: '' }), null);
});

check('recorte quadrado central sem ampliar imagem pequena', () => {
  assert.deepEqual(planProfilePhotoCrop(4000, 3000),
    { sx: 500, sy: 0, side: 3000, size: 320 });
  assert.deepEqual(planProfilePhotoCrop(1080, 1920),
    { sx: 0, sy: 420, side: 1080, size: 320 });
  assert.deepEqual(planProfilePhotoCrop(200, 150),
    { sx: 25, sy: 0, side: 150, size: 150 });
});

check('conta de bytes da data URL e formato legível', () => {
  const payload = Buffer.alloc(30_000, 7).toString('base64');
  assert.equal(dataUrlBytes(`data:image/webp;base64,${payload}`), 30_000);
  assert.equal(dataUrlBytes('https://exemplo.com/foto.jpg'), 0);
  assert.equal(formatPhotoBytes(30_000), '29 KB');
  assert.equal(formatPhotoBytes(4_800_000), '4,6 MB');
});

check('tela usa o otimizador, declara o limite e permite remover', () => {
  const ui = readFileSync(join(root, 'components/modules/membros.tsx'), 'utf8');
  assert.match(ui, /optimizeProfilePhoto\(file\)/);
  assert.match(ui, /otimizado automaticamente/);
  assert.match(ui, /PROFILE_PHOTO_MAX_INPUT_LABEL/);
  assert.match(ui, /Remover/);
  assert.doesNotMatch(ui, /600 \* 1024/);
  assert.doesNotMatch(ui, /readAsDataURL/);
});

console.log(`\n${passed} verificações de foto de perfil aprovadas.`);
