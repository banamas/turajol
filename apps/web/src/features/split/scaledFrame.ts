/**
 * Окно персонала внутри /split: страница рисуется с логической шириной не меньше заданной
 * и уменьшается целиком — так экраны сохраняют свою широкую раскладку и на ноутбуке 1366×768.
 */
import type { CSSProperties } from 'react';

/** Логическая ширина окна персонала, px: с запасом выше xl (1280), под которую свёрстаны экраны. */
export const STAFF_MIN_WIDTH = 1366;

export interface Size {
  width: number;
  height: number;
}

/** Стиль iframe: логический размер не уже minWidth, уменьшение до размера контейнера (от левого верхнего угла). */
export function scaledFrameStyle(container: Size, minWidth: number): CSSProperties {
  const scale = Math.min(1, container.width / minWidth);
  return {
    width: container.width / scale,
    height: container.height / scale,
    transform: scale < 1 ? `scale(${scale})` : undefined,
    transformOrigin: '0 0',
  };
}
