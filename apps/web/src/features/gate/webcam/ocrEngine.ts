/**
 * Распознавание госномера в браузере на tesseract.js — полностью офлайн.
 *
 * Воркер, ядро WebAssembly и модель «eng» лежат в public/tesseract/ (их кладёт туда
 * scripts/copy-tesseract.mjs), поэтому tesseract.js не ходит на CDN: на заводе интернета может не быть.
 * Пути абсолютные: воркер запускается из blob-URL и относительные адреса не разрешит.
 *
 * Один воркер на вкладку: загрузка модели занимает 1–2 с, поэтому воркер переживает переключение
 * вкладок камеры и закрывается через минуту после того, как его перестали использовать.
 */
import { createWorker, OEM, PSM, type Block, type Worker } from 'tesseract.js';

const ASSETS_PATH = '/tesseract';
/** Символы казахстанских номеров: латиница и цифры (кириллица на табличках не используется). */
export const PLATE_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const IDLE_TERMINATE_MS = 60_000;

export interface OcrResult {
  text: string;
  /** Средняя уверенность по символам, 0..100. */
  confidence: number;
}

export interface PlateOcr {
  recognize(image: HTMLCanvasElement): Promise<OcrResult>;
}

export interface OcrLease {
  ocr: PlateOcr;
  release(): void;
}

type ProgressListener = (progress: number) => void;

/**
 * Уверенность — среднее по символам. Уверенность страницы и слов со списком допустимых символов
 * Tesseract (LSTM) возвращает нулевой: строка без пробелов склеивается в одно «слово» без оценки.
 * Оценки символов при этом честные — по ним и считаем.
 */
export function meanSymbolConfidence(blocks: readonly Block[] | null, fallback: number): number {
  const symbols = (blocks ?? []).flatMap((block) =>
    block.paragraphs.flatMap((paragraph) =>
      paragraph.lines.flatMap((line) => line.words.flatMap((word) => word.symbols)),
    ),
  );
  if (symbols.length === 0) return fallback;
  return symbols.reduce((sum, symbol) => sum + symbol.confidence, 0) / symbols.length;
}

function assetUrl(path: string): string {
  return new URL(`${ASSETS_PATH}/${path}`, window.location.origin).href;
}

async function startWorker(onProgress: ProgressListener): Promise<Worker> {
  const worker = await createWorker(
    'eng',
    OEM.LSTM_ONLY,
    {
      workerPath: assetUrl('worker.min.js'),
      corePath: assetUrl('core'),
      langPath: assetUrl('lang'),
      gzip: true,
      logger: (message) => {
        // Две стадии загрузки (ядро и модель) сводим в одну шкалу 0..1.
        if (message.status.startsWith('loading tesseract core')) onProgress(message.progress * 0.4);
        else if (message.status.startsWith('loading language')) onProgress(0.4 + message.progress * 0.5);
        else if (message.status.startsWith('initializ')) onProgress(0.9 + message.progress * 0.1);
      },
    },
    // Словари английских слов только мешают: номер — не слово.
    { load_system_dawg: '0', load_freq_dawg: '0' },
  );
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: PLATE_CHARSET,
    user_defined_dpi: '300',
  });
  return worker;
}

let workerPromise: Promise<Worker> | null = null;
let leases = 0;
let idleTimer: number | null = null;
const progressListeners = new Set<ProgressListener>();

function notifyProgress(progress: number): void {
  for (const listener of progressListeners) listener(progress);
}

function scheduleTermination(): void {
  if (idleTimer !== null) window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    idleTimer = null;
    if (leases > 0 || !workerPromise) return;
    const pending = workerPromise;
    workerPromise = null;
    void pending.then((worker) => worker.terminate()).catch(() => undefined);
  }, IDLE_TERMINATE_MS);
}

/**
 * Взять распознаватель «в аренду». Промис отклоняется, если файлы tesseract не найдены
 * (не запускали copy-tesseract.mjs) или браузер не поддерживает WebAssembly.
 */
export async function acquirePlateOcr(onProgress: ProgressListener): Promise<OcrLease> {
  leases += 1;
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  progressListeners.add(onProgress);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    progressListeners.delete(onProgress);
    leases -= 1;
    if (leases === 0) scheduleTermination();
  };

  workerPromise ??= startWorker(notifyProgress);
  try {
    const worker = await workerPromise;
    onProgress(1);
    return {
      ocr: {
        async recognize(image) {
          const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
          return { text: data.text, confidence: meanSymbolConfidence(data.blocks, data.confidence) };
        },
      },
      release,
    };
  } catch (error) {
    // Неудачную загрузку не кешируем: после исправления (скопировали файлы) следующая попытка пройдёт.
    workerPromise = null;
    release();
    throw error;
  }
}
