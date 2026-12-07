/**
 * Кадр камеры без чёрной вспышки. Когда камера читает новую машину, её фото ещё могло не загрузиться —
 * окно на секунду-две становилось чёрным, и поверх темноты висела только рамка номера. Поэтому:
 *  - фото демо-библиотеки загружаем и декодируем заранее, как только открыт экран КПП или весовой;
 *  - кадр меняем, только когда новое фото уже декодировано: до этого на экране остаётся прежний кадр
 *    целиком (фото, номер, рамка) — как у настоящего видеорегистратора, а не пустое окно.
 * Фото, которое не декодировалось (битое, нет сети), тоже показываем — <img> попробует сам.
 */
import { CAMERA_PHOTOS } from '@tz/shared';
import { useEffect, useLayoutEffect, useReducer, useRef } from 'react';

/** Адреса, чья загрузка закончилась (удачно или нет): кадр с ними можно показывать. */
const settled = new Set<string>();
const inFlight = new Map<string, Promise<void>>();
/** Фото библиотеки держим в памяти, чтобы браузер не выбросил их до следующей машины. */
const kept: HTMLImageElement[] = [];

export function isFrameSettled(src: string): boolean {
  return settled.has(src);
}

/** Загрузить и декодировать фото; один запрос на адрес, сколько бы окон его ни ждали. */
export function settleFrame(src: string, keep = false): Promise<void> {
  if (settled.has(src)) return Promise.resolve();
  const pending = inFlight.get(src);
  if (pending) return pending;
  // Без браузера (тесты) грузить нечего.
  if (typeof Image === 'undefined') {
    settled.add(src);
    return Promise.resolve();
  }
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  const done = image
    .decode()
    .then(
      () => {
        if (keep) kept.push(image);
      },
      () => undefined,
    )
    .finally(() => {
      settled.add(src);
      inFlight.delete(src);
    });
  inFlight.set(src, done);
  return done;
}

/** Все фото библиотеки камер — заранее (их семь, по 300–400 КБ). */
export function preloadCameraPhotos(): void {
  for (const photo of CAMERA_PHOTOS) void settleFrame(photo.file, true);
}

/** Экран с камерами открыт — подгружаем фото библиотеки. */
export function usePreloadCameraPhotos(): void {
  useEffect(() => preloadCameraPhotos(), []);
}

/**
 * Что показывать в окне камеры: новый кадр (value с фото src), когда его фото готово, а до того —
 * последний показанный. src = null — кадра нет, это показываем сразу. Первого кадра ждать не на что —
 * он виден, пока грузится.
 */
export function useSettledFrame<T>(value: T, src: string | null): T {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const lastShown = useRef<{ value: T } | null>(null);
  const ready = src === null || isFrameSettled(src);
  const shown = ready || lastShown.current === null ? value : lastShown.current.value;

  useLayoutEffect(() => {
    lastShown.current = { value: shown };
  });

  useEffect(() => {
    if (src === null || isFrameSettled(src)) return;
    let alive = true;
    void settleFrame(src).then(() => {
      if (alive) rerender();
    });
    return () => {
      alive = false;
    };
  }, [src]);

  return shown;
}
