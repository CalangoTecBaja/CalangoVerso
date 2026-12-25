// Textos da interface sem travessão (pedido de Marcelo, 2026-12-24):
// nenhum "—" em texto voltado ao usuário em app/, components/, lib/ e no
// manifest do PWA. Comentários de código podem manter o travessão.
// Exceção funcional única: o regex de parsing de nomes de peças em
// lib/cad-tree.ts aceita travessão como separador em arquivos CAD da
// equipe; não é texto exibido. O escape \u2014 na tokenização da busca
// global também é funcional e não aparece na tela.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';

let checks = 0;

function walk(dir, out = []) {
  for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const rel = `${dir}/${entry}`;
    const abs = new URL(`../${rel}`, import.meta.url);
    if (statSync(abs).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(rel);
  }
  return out;
}

// Remove comentários de bloco e de linha preservando strings de forma
// aproximada: suficiente para o estilo do projeto (sem "/*" dentro de
// string de UI; URLs com // ficam dentro de aspas e são ignoradas pelo
// contador de aspas simples/duplas/crase da linha).
function stripComments(source) {
  const lines = source.split('\n');
  let inBlock = false;
  return lines.map((line) => {
    let out = '';
    let quote = null;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const next = line[i + 1] ?? '';
      if (inBlock) {
        if (ch === '*' && next === '/') { inBlock = false; i += 1; }
        continue;
      }
      if (quote) {
        out += ch;
        if (ch === '\\') { out += next; i += 1; continue; }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; out += ch; continue; }
      if (ch === '/' && next === '*') { inBlock = true; i += 1; continue; }
      if (ch === '/' && next === '/') break;
      out += ch;
    }
    return out;
  });
}

const ALLOWED = [
  // Regex de separador em nomes de peças CAD (funcional, não exibido).
  { file: 'lib/cad-tree.ts', needle: '(?:—|–|-|\\/)' },
];

const files = [...walk('app'), ...walk('components'), ...walk('lib')];
const offenders = [];
for (const file of files) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const stripped = stripComments(source);
  stripped.forEach((line, idx) => {
    if (!line.includes('—')) return;
    if (ALLOWED.some((a) => a.file === file && line.includes(a.needle))) return;
    offenders.push(`${file}:${idx + 1}: ${line.trim().slice(0, 120)}`);
  });
  checks += 1;
}

const manifest = readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');
checks += 1;
assert.ok(!manifest.includes('—'), 'manifest.webmanifest não deveria conter travessão');

assert.deepEqual(offenders, [], `Travessão em texto de UI:\n${offenders.join('\n')}`);
console.log(`test:textos OK (${checks} arquivos conferidos, nenhum travessão fora de comentário)`);
