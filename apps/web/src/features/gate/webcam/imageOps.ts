/**
 * Подготовка кадра номера к распознаванию (docs/research/algorithms.md §5.1) — чистые функции
 * над одноканальным изображением, без DOM: их можно проверить тестами в Node.
 *
 * Конвейер: оттенки серого → растяжение контраста по 2-му и 98-му процентилям → порог Оцу →
 * «тёмный текст на светлом» → стирание рамки и разделителя региона (длинные тёмные линии).
 * Увеличение до ~50 px высоты символа делает canvas при вырезании кадра (frameCapture.ts).
 */

/** Одноканальное изображение: 0 — чёрный, 255 — белый. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

const BLACK = 0;
const WHITE = 255;

/** RGBA (ImageData.data) → яркость по формуле BT.601: 0.299R + 0.587G + 0.114B. */
export function toGrayscale(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!;
  }
  return { width, height, data };
}

function histogram(img: GrayImage): Uint32Array {
  const hist = new Uint32Array(256);
  for (const value of img.data) hist[value]! += 1;
  return hist;
}

/** Значение яркости, ниже которого лежит доля q пикселей. */
function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = q * total;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v]!;
    if (seen >= target) return v;
  }
  return 255;
}

/**
 * Растяжение контраста: [p_low, p_high] → [0, 255]. Процентили, а не min/max —
 * блик или тень в углу кадра не «съедают» весь диапазон.
 */
export function stretchContrast(img: GrayImage, low = 0.02, high = 0.98): GrayImage {
  const hist = histogram(img);
  const lo = percentile(hist, img.data.length, low);
  const hi = percentile(hist, img.data.length, high);
  if (hi - lo < 8) return img; // однотонный кадр — растягивать нечего, только усилим шум
  const scale = 255 / (hi - lo);
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = (img.data[i]! - lo) * scale;
  return { width: img.width, height: img.height, data };
}

/** Порог Оцу: максимизирует межклассовую дисперсию «фон / символы». */
export function otsuThreshold(img: GrayImage): number {
  const hist = histogram(img);
  const total = img.data.length;
  let sumAll = 0;
  for (let v = 0; v < 256; v++) sumAll += v * hist[v]!;

  let sumBackground = 0;
  let weightBackground = 0;
  let bestThreshold = 127;
  let bestVariance = -1;
  for (let t = 0; t < 256; t++) {
    weightBackground += hist[t]!;
    if (weightBackground === 0) continue;
    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;
    sumBackground += t * hist[t]!;
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sumAll - sumBackground) / weightForeground;
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      bestThreshold = t;
    }
  }
  return bestThreshold;
}

/** Всё, что не ярче порога, — чёрное, остальное — белое. */
export function binarize(img: GrayImage, threshold: number): GrayImage {
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = img.data[i]! <= threshold ? BLACK : WHITE;
  return { width: img.width, height: img.height, data };
}

export function darkShare(img: GrayImage): number {
  let dark = 0;
  for (const value of img.data) if (value === BLACK) dark += 1;
  return img.data.length > 0 ? dark / img.data.length : 0;
}

/** Tesseract ждёт тёмный текст на светлом фоне; если тёмного больше половины — номер инверсный. */
export function ensureDarkTextOnLight(img: GrayImage): GrayImage {
  if (darkShare(img) <= 0.5) return img;
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = WHITE - img.data[i]!;
  return { width: img.width, height: img.height, data };
}

/** Закрасить белым вертикальную полосу [fromX, toX) — например, поле флага и «KZ» слева. */
export function whitenColumns(img: GrayImage, fromX: number, toX: number): GrayImage {
  const data = new Uint8ClampedArray(img.data);
  const start = Math.max(0, Math.floor(fromX));
  const end = Math.min(img.width, Math.ceil(toX));
  for (let y = 0; y < img.height; y++) {
    data.fill(WHITE, y * img.width + start, y * img.width + end);
  }
  return { width: img.width, height: img.height, data };
}

export interface LineRemovalOptions {
  /** Столбец считается вертикальной линией, если тёмных в нём не меньше этой доли высоты. */
  columnDarkRatio: number;
  /** Строка — горизонтальная линия, если тёмных в ней не меньше этой доли ширины. */
  rowDarkRatio: number;
}

/**
 * Стирает рамку таблички и вертикальный разделитель перед кодом региона: это длинные тёмные линии,
 * которые Tesseract в режиме «одна строка» читает как «I» или «1». Символы так высоко не тянутся:
 * высота буквы — около двух третей таблички, поэтому порог для столбцов выше этой доли.
 */
export function removeLongLines(
  img: GrayImage,
  { columnDarkRatio, rowDarkRatio }: LineRemovalOptions = { columnDarkRatio: 0.85, rowDarkRatio: 0.7 },
): GrayImage {
  const { width, height } = img;
  const columnDark = new Uint32Array(width);
  const rowDark = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (img.data[y * width + x] === BLACK) {
        columnDark[x]! += 1;
        rowDark[y]! += 1;
      }
    }
  }
  const data = new Uint8ClampedArray(img.data);
  for (let x = 0; x < width; x++) {
    if (columnDark[x]! < columnDarkRatio * height) continue;
    for (let y = 0; y < height; y++) data[y * width + x] = WHITE;
  }
  for (let y = 0; y < height; y++) {
    if (rowDark[y]! < rowDarkRatio * width) continue;
    data.fill(WHITE, y * width, (y + 1) * width);
  }
  return { width, height, data };
}

/** Одноканальное → RGBA для putImageData. */
export function grayToRgba(img: GrayImage): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(img.width * img.height * 4);
  for (let i = 0, p = 0; i < img.data.length; i++, p += 4) {
    const value = img.data[i]!;
    rgba[p] = value;
    rgba[p + 1] = value;
    rgba[p + 2] = value;
    rgba[p + 3] = 255;
  }
  return rgba;
}

export interface PlatePreprocessOptions {
  /** Доля ширины слева, которую занимает поле флага и «KZ» (его не распознаём). */
  flagFieldShare: number;
}

/** Полный конвейер подготовки вырезанного номера к OCR. */
export function preprocessPlate(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  { flagFieldShare }: PlatePreprocessOptions,
): GrayImage {
  const gray = stretchContrast(toGrayscale(rgba, width, height));
  const binary = ensureDarkTextOnLight(binarize(gray, otsuThreshold(gray)));
  return removeLongLines(whitenColumns(binary, 0, width * flagFieldShare));
}
