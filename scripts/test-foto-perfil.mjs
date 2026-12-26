// Foto de perfil: entrada até 10 MB, gravação otimizada pequena.
// Lógica pura de lib/profile-photo.ts + contrato da tela. A
// decodificação e o canvas rodam no navegador; aqui prova-se o
// limite, o recorte, a conta de bytes e que a tela usa o otimizador
// em vez do base64 cru com teto de 600 KB.
// Uso: node scripts/test-foto-perfil.mjs
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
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
  confidenceToAlpha, maskCoverage, applyConfidenceMask,
  floodFillPersonMask, cornerColorSpread, alphaStats,
  hasRealTransparency, optimizeProfilePhoto,
} = photo;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('limite de entrada generoso e teto gravado menor que o antigo', () => {
  assert.equal(PROFILE_PHOTO_MAX_INPUT_BYTES, 10 * 1024 * 1024);
  assert.ok(PROFILE_PHOTO_MAX_STORED_BYTES < 600 * 1024,
    'o que grava e viaja no diretório fica menor que o limite antigo');
  assert.equal(PROFILE_PHOTO_OUTPUT_SIZE, 768);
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
    { sx: 500, sy: 0, side: 3000, size: 768 });
  assert.deepEqual(planProfilePhotoCrop(1080, 1920),
    { sx: 0, sy: 420, side: 1080, size: 768 });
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
  const ui = lerFonteExpandida(root, 'components/modules/membros.tsx');
  assert.match(ui, /optimizeProfilePhoto\(file, \{/);
  assert.match(ui, /otimizado automaticamente/);
  assert.match(ui, /PROFILE_PHOTO_MAX_INPUT_LABEL/);
  assert.match(ui, /Remover/);
  assert.doesNotMatch(ui, /600 \* 1024/);
  assert.doesNotMatch(ui, /readAsDataURL/);
});

check('confiança vira alfa suave e cobertura mede a pessoa', () => {
  assert.equal(confidenceToAlpha(0), 0);
  assert.equal(confidenceToAlpha(0.35), 0);
  assert.equal(confidenceToAlpha(0.5), 0.5);
  assert.equal(confidenceToAlpha(1), 1);
  assert.equal(maskCoverage(new Float32Array([1, 1, 0, 0.2])), 0.5);
  assert.equal(maskCoverage(new Float32Array([])), 0);
});

check('máscara aplicada zera fundo e preserva pessoa sem franja', () => {
  // Sintético 4x2: metade esquerda pessoa, direita fundo colorido.
  const rgba = new Uint8ClampedArray(4 * 2 * 4);
  for (let i = 0; i < 8; i += 1) {
    rgba.set([200, 30, 30, 255], i * 4);
  }
  const mask = new Float32Array([1, 1, 0, 0, 1, 1, 0, 0]);
  applyConfidenceMask(rgba, 4, 2, mask, 4, 2);
  assert.equal(rgba[3], 255, 'pessoa continua opaca');
  assert.equal(rgba[2 * 4 + 3], 0, 'fundo fica transparente');
  assert.deepEqual([...rgba.slice(2 * 4, 2 * 4 + 3)], [0, 0, 0],
    'cor do fundo zerada, sem franja');
});

check('máscara menor que a foto interpola sem degrau duro', () => {
  const rgba = new Uint8ClampedArray(8 * 8 * 4).fill(255);
  const mask = new Float32Array([1, 0, 1, 0]); // 2x2
  applyConfidenceMask(rgba, 8, 8, mask, 2, 2);
  const alphas = new Set();
  for (let i = 3; i < rgba.length; i += 4) alphas.add(rgba[i]);
  assert.ok(alphas.size > 2, 'borda tem alfa intermediário');
});

check('algoritmo clássico separa pessoa de fundo uniforme', () => {
  // Sintético 20x20: fundo branco, pessoa retangular no centro.
  const w = 20; const h = 20;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const person = x >= 6 && x < 14 && y >= 4 && y < 18;
      rgba.set(person ? [20, 20, 120, 255] : [245, 245, 245, 255],
        (y * w + x) * 4);
    }
  }
  const mask = floodFillPersonMask(rgba, w, h);
  assert.equal(mask[0], 0, 'canto é fundo');
  assert.equal(mask[10 * w + 10], 1, 'centro da pessoa fica');
  const coverage = maskCoverage(mask);
  assert.ok(coverage > 0.15 && coverage < 0.45,
    `cobertura plausível: ${coverage}`);
  applyConfidenceMask(rgba, w, h, mask, w, h);
  assert.equal(rgba[3], 0);
  assert.equal(rgba[(10 * w + 10) * 4 + 3], 255);
});

check('tela alterna transparente e original com prévia quadriculada', () => {
  const ui = lerFonteExpandida(root, 'components/modules/membros.tsx');
  assert.match(ui, /Remover o fundo da foto ao enviar/);
  assert.match(ui, /Fundo transparente/);
  assert.match(ui, /Fundo original/);
  assert.match(ui, /checkerboard/);
  // OR6: aviso compartilhado com peso do modelo, em components/ui.tsx.
  const sharedUi = readFileSync(join(root, 'components/ui.tsx'), 'utf8');
  assert.match(sharedUi, /não sai dele/);
  assert.match(sharedUi, /14 MB/);
  assert.match(ui, /<MediaPipeWeightNotice \/>/);
  const perfil = readFileSync(
    join(root, 'components/modules/membro-perfil.tsx'), 'utf8');
  assert.match(perfil, /variant="hero"/);
  assert.match(perfil, /size=\{176\}/);
});


check('fundo branco com pessoa encostando na borda não vaza nem apaga', () => {
  // Reproduz o defeito ao vivo: fundo branco com vinheta, pessoa em
  // degrade encostando na borda inferior e nas laterais (ombros no
  // recorte quadrado). O clássico antigo semeava toda a borda e
  // vazava pelo degrade, apagando a pessoa; a guarda mantinha o
  // original com fundo branco.
  const w = 200; const h = 200;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const isPerson = (x, y) => {
    const dx = (x - 100) / 55; const dy = (y - 85) / 70;
    return dx * dx + dy * dy < 1
      || (y > 140 && Math.abs(x - 100) < 95 - (y - 140) * 0.2);
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (isPerson(x, y)) {
        const t = y / h;
        rgba.set([210 - 90 * t, 160 - 70 * t, 130 - 50 * t, 255],
          (y * w + x) * 4);
      } else {
        const v = 252 - 18 * Math.hypot(x - 100, y - 100) / 140;
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    }
  }
  const mask = floodFillPersonMask(rgba, w, h);
  const coverage = maskCoverage(mask);
  assert.ok(coverage > 0.3 && coverage < 0.75,
    `cobertura plausível de pessoa: ${coverage}`);
  applyConfidenceMask(rgba, w, h, mask, w, h);
  assert.equal(rgba[3], 0, 'canto branco fica transparente');
  assert.equal(rgba[(2 * 4) + 3], 0, 'fundo branco some');
  assert.equal(rgba[(85 * w + 100) * 4 + 3], 255,
    'centro da pessoa continua opaco');
  assert.ok(rgba[(199 * w + 100) * 4 + 3] > 0,
    'ombro encostado na borda inferior não é apagado');
});

check('falha de remoção é declarada e foto atual reprocessa', () => {
  const ui = lerFonteExpandida(root, 'components/modules/membros.tsx');
  assert.match(ui, /backgroundFailed/);
  assert.match(ui, /Tentar remover de novo/);
  assert.match(ui, /Manter fundo original/);
  assert.match(ui, /Remover fundo da foto atual/);
  const lib = readFileSync(join(root, 'lib/profile-photo.ts'), 'utf8');
  assert.match(lib, /backgroundFailed: boolean/);
});

check('CSP libera o loader do modelo e qualidade preserva detalhe', () => {
  const config = readFileSync(join(root, 'next.config.js'), 'utf8');
  assert.match(config, /script-src[^"]*cdn\.jsdelivr\.net/);
  const lib = readFileSync(join(root, 'lib/profile-photo.ts'), 'utf8');
  assert.match(lib, /quality: 0\.92/);
  assert.ok(PROFILE_PHOTO_MAX_STORED_BYTES <= 256 * 1024,
    'teto gravado continua razoável para o diretório');
});


check('carro em fundo branco: dispersão baixa e clássico recorta o carro', () => {
  // Sintético no espírito do print ao vivo: carro escuro e amarelo
  // sobre fundo branco de estúdio, rodas encostando perto da base.
  const w = 320; const h = 180;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const isCar = (x, y) => (x > 60 && x < 260 && y > 70 && y < 140)
    || (x > 120 && x < 210 && y > 35 && y < 75)
    || (Math.hypot(x - 95, y - 140) < 26)
    || (Math.hypot(x - 230, y - 140) < 26);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (isCar(x, y)) {
        rgba.set(x < 150 ? [20, 20, 20, 255] : [240, 200, 0, 255],
          (y * w + x) * 4);
      } else {
        rgba.set([252, 252, 252, 255], (y * w + x) * 4);
      }
    }
  }
  assert.ok(cornerColorSpread(rgba, w, h) <= 18,
    'fundo branco é uniforme e dispensa o modelo');
  const mask = floodFillPersonMask(rgba, w, h);
  const coverage = maskCoverage(mask);
  assert.ok(coverage > 0.2 && coverage < 0.6,
    `cobertura plausível de carro: ${coverage}`);
  applyConfidenceMask(rgba, w, h, mask, w, h);
  assert.equal(rgba[3], 0, 'canto branco fica transparente');
  assert.equal(rgba[(100 * w + 160) * 4 + 3], 255, 'carro continua opaco');
  // Fundo movimentado dispersa: pede o modelo.
  const busy = new Uint8ClampedArray(rgba);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!isCar(x, y)) {
        busy.set([(x * 7) % 255, (y * 11) % 255, ((x + y) * 5) % 255, 255],
          (y * w + x) * 4);
      }
    }
  }
  assert.ok(cornerColorSpread(busy, w, h) > 18,
    'fundo movimentado não é uniforme');
});


// Canvas falso mínimo para exercitar o pipeline de otimização sem
// navegador: compõe com alfa (source-over), preenche branco quando
// pedido e codifica os pixels crus em base64. Se o pipeline
// preencher branco sobre um PNG já transparente, o alfa do canto
// da saída denuncia.
class FakeCanvas {
  constructor() {
    this._width = 0; this._height = 0;
    this.pixels = new Uint8ClampedArray(0);
    // Como no navegador, redimensionar limpa o canvas.
    for (const prop of ['width', 'height']) {
      Object.defineProperty(this, prop, {
        get() { return this[`_${prop}`]; },
        set(v) { this[`_${prop}`] = v; this.pixels = new Uint8ClampedArray(0); },
      });
    }
  }
  ensure() {
    if (this.pixels.length !== this.width * this.height * 4) {
      this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
    }
  }
  getContext() {
    this.ensure();
    const canvas = this;
    return {
      fillStyle: '', imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
      fillRect(x, y, w, h) {
        canvas.ensure();
        for (let yy = y; yy < y + h; yy += 1) {
          for (let xx = x; xx < x + w; xx += 1) {
            canvas.pixels.set([255, 255, 255, 255], (yy * canvas.width + xx) * 4);
          }
        }
      },
      drawImage(src, ...a) {
        canvas.ensure();
        const [sx, sy, sw, sh, dx, dy, dw, dh] = a.length === 4
          ? [0, 0, src.width, src.height, ...a] : a;
        for (let yy = 0; yy < dh; yy += 1) {
          for (let xx = 0; xx < dw; xx += 1) {
            const srcX = Math.min(src.width - 1, sx + Math.floor((xx / dw) * sw));
            const srcY = Math.min(src.height - 1, sy + Math.floor((yy / dh) * sh));
            const si = (srcY * src.width + srcX) * 4;
            const di = ((dy + yy) * canvas.width + (dx + xx)) * 4;
            const sA = src.pixels[si + 3] / 255;
            const dA = canvas.pixels[di + 3] / 255;
            const outA = sA + dA * (1 - sA);
            for (let c = 0; c < 3; c += 1) {
              canvas.pixels[di + c] = outA === 0 ? 0
                : (src.pixels[si + c] * sA
                  + canvas.pixels[di + c] * dA * (1 - sA)) / outA;
            }
            canvas.pixels[di + 3] = outA * 255;
          }
        }
      },
      getImageData(x, y, w, h) {
        canvas.ensure();
        return { data: new Uint8ClampedArray(canvas.pixels), width: w, height: h };
      },
      putImageData(img) { canvas.pixels.set(img.data); },
    };
  }
  toDataURL(type) {
    this.ensure();
    return `data:${type};base64,${Buffer.from(this.pixels).toString('base64')}`;
  }
}
function transparentPngBitmap(width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const subject = x > width * 0.3 && x < width * 0.7
        && y > height * 0.3 && y < height * 0.8;
      if (subject) pixels.set([240, 200, 0, 255], (y * width + x) * 4);
    }
  }
  return { width, height, pixels, close() {} };
}
function outputPixels(dataUrl) {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

check('alfa real: PNG recortado conta, opaco e franja não contam', () => {
  const cut = transparentPngBitmap(100, 100).pixels;
  assert.equal(hasRealTransparency(cut), true);
  assert.ok(alphaStats(cut).nonOpaqueFraction > 0.5);
  const opaque = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  assert.equal(hasRealTransparency(opaque), false);
  const fringe = new Uint8ClampedArray(opaque);
  fringe[3] = 0;
  assert.equal(hasRealTransparency(fringe), false,
    'um pixel de franja não é fundo transparente');
});

globalThis.document = { createElement: () => new FakeCanvas() };
globalThis.createImageBitmap = async (file) => file.bitmap;
for (const removeBackground of [true, false]) {
  const out = await optimizeProfilePhoto(
    { size: 50_000, type: 'image/png', bitmap: transparentPngBitmap(160, 90) },
    { removeBackground });
  assert.equal(out.sourceTransparent, true);
  assert.equal(out.backgroundMethod, 'original');
  assert.equal(out.backgroundFailed, false);
  assert.equal(out.transparent, true);
  const px = outputPixels(out.dataUrl);
  assert.equal(px.length, out.width * out.height * 4);
  assert.equal(px[3], 0,
    `canto continua transparente na saída (remoção ${removeBackground ? 'ligada' : 'desligada'})`);
  const center = (Math.floor(out.height / 2) * out.width
    + Math.floor(out.width / 2)) * 4;
  assert.equal(px[center + 3], 255, 'assunto continua opaco');
  passed += 1;
  console.log(`ok - PNG transparente de perfil mantém alfa na saída, remoção ${removeBackground ? 'ligada' : 'desligada'}`);
}
const uiMembros = lerFonteExpandida(root, 'components/modules/membros.tsx');
assert.match(uiMembros, /Fundo transparente original mantido/);
passed += 1;
console.log('ok - tela de perfil declara a transparência mantida');

console.log(`\n${passed} verificações de foto de perfil aprovadas.`);
