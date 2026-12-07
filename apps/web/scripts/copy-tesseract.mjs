#!/usr/bin/env node
/**
 * Копирует файлы распознавания номеров (tesseract.js) в apps/web/public/tesseract/,
 * чтобы КПП читал госномер с веб-камеры полностью офлайн — без CDN jsDelivr,
 * куда tesseract.js по умолчанию ходит за воркером, ядром WebAssembly и словарём.
 *
 * Запуск (из корня репозитория или из apps/web):  node apps/web/scripts/copy-tesseract.mjs
 * Скрипт идемпотентный: файл копируется, только если его нет или размер отличается.
 *
 * Что копируем:
 *   worker.min.js                          — веб-воркер tesseract.js;
 *   core/tesseract-core-simd-lstm.wasm.js  — ядро с SIMD (современные браузеры);
 *   core/tesseract-core-lstm.wasm.js       — ядро без SIMD (запасное);
 *   lang/eng.traineddata.gz                — модель LSTM «eng» (best_int): латиница и цифры, как на номерах РК.
 * Нужны только LSTM-ядра: воркер создаётся с OEM.LSTM_ONLY. Файлы *.wasm.js содержат WebAssembly внутри.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(webRoot, 'public', 'tesseract');
const require = createRequire(join(webRoot, 'package.json'));

/** Каталог установленного пакета (через его package.json — так работает и с хойстингом npm workspaces). */
function packageDir(name) {
  return dirname(require.resolve(`${name}/package.json`));
}

const FILES = [
  { from: join(packageDir('tesseract.js'), 'dist', 'worker.min.js'), to: 'worker.min.js' },
  {
    from: join(packageDir('tesseract.js-core'), 'tesseract-core-simd-lstm.wasm.js'),
    to: 'core/tesseract-core-simd-lstm.wasm.js',
  },
  {
    from: join(packageDir('tesseract.js-core'), 'tesseract-core-lstm.wasm.js'),
    to: 'core/tesseract-core-lstm.wasm.js',
  },
  {
    from: join(packageDir('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'),
    to: 'lang/eng.traineddata.gz',
  },
];

function sameSize(a, b) {
  return existsSync(b) && statSync(a).size === statSync(b).size;
}

let copied = 0;
for (const file of FILES) {
  if (!existsSync(file.from)) {
    console.error(`[copy-tesseract] не найден ${file.from} — выполните npm install`);
    process.exit(1);
  }
  const destination = join(target, file.to);
  if (sameSize(file.from, destination)) continue;
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(file.from, destination);
  copied += 1;
  console.log(`[copy-tesseract] ${relative(webRoot, destination)}`);
}
console.log(
  copied === 0 ? '[copy-tesseract] всё уже на месте' : `[copy-tesseract] скопировано файлов: ${copied}`,
);
