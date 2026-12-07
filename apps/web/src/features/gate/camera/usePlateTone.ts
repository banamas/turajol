/**
 * Тон номера для фото: один раз на фото меряем пиксели вокруг исходного номера (canvas)
 * и запоминаем. Фото лежат на том же сервере, поэтому canvas не «заражается» чужим источником.
 */
import { useEffect, useState } from 'react';
import { quadBounds, type Quad } from './homography';
import { DEFAULT_TONE, NIGHT_TONE, plateToneFromPixels, type PlateTone } from './plateTone';

const cache = new Map<string, PlateTone>();

/** Сколько окрестности берём вокруг номера (в высотах номера) — бампер, решётка, тени. */
const AROUND_HEIGHTS = 1.5;
/** Края размытого номера смешаны с фоном — для оттенка берём середину. */
const INNER_SHRINK = 0.18;

async function measure(src: string, quad: Quad): Promise<PlateTone> {
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  await image.decode();
  const plate = quadBounds(quad);
  const margin = plate.height * AROUND_HEIGHTS;
  const x = Math.max(0, Math.floor(plate.x - margin));
  const y = Math.max(0, Math.floor(plate.y - margin));
  const width = Math.min(image.naturalWidth - x, Math.ceil(plate.width + margin * 2));
  const height = Math.min(image.naturalHeight - y, Math.ceil(plate.height + margin * 2));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || width <= 0 || height <= 0) return DEFAULT_TONE;
  context.drawImage(image, x, y, width, height, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return plateToneFromPixels(data, width, height, {
    x: Math.round(plate.x - x + plate.width * INNER_SHRINK),
    y: Math.round(plate.y - y + plate.height * INNER_SHRINK),
    width: Math.round(plate.width * (1 - INNER_SHRINK * 2)),
    height: Math.round(plate.height * (1 - INNER_SHRINK * 2)),
  });
}

/**
 * Во что превратить белое поле и чёрные символы накладываемого номера.
 * Ночью — ИК-тон (номер светится), днём — по пикселям фото; пока фото не измерено — тон по умолчанию.
 */
export function usePlateTone(src: string, quad: Quad | null, night: boolean): PlateTone {
  const key = quad ? `${src}|${quad.flat().join(',')}` : null;
  const [measured, setMeasured] = useState<{ key: string; tone: PlateTone } | null>(null);
  useEffect(() => {
    if (night || !key || !quad || cache.has(key)) return;
    let alive = true;
    measure(src, quad)
      .catch(() => DEFAULT_TONE)
      .then((tone) => {
        cache.set(key, tone);
        if (alive) setMeasured({ key, tone });
      });
    return () => {
      alive = false;
    };
    // quad входит в key: новый массив с теми же углами не должен перезапускать замер.
  }, [key, night, src]);
  if (night) return NIGHT_TONE;
  if (!key) return DEFAULT_TONE;
  return cache.get(key) ?? (measured?.key === key ? measured.tone : DEFAULT_TONE);
}
