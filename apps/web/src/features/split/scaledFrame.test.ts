import { describe, expect, it } from 'vitest';
import { scaledFrameStyle } from './scaledFrame';

describe('scaledFrameStyle', () => {
  it('узкое окно (ноутбук 1366×768): страница шире окна и уменьшена до его размера', () => {
    const style = scaledFrameStyle({ width: 950, height: 672 }, 1366);
    expect(style.width).toBeCloseTo(1366);
    expect(style.height).toBeCloseTo((672 * 1366) / 950);
    expect(style.transform).toBe(`scale(${950 / 1366})`);
  });

  it('широкое окно (проектор 1920×1080): без масштаба, во весь контейнер', () => {
    expect(scaledFrameStyle({ width: 1456, height: 984 }, 1366)).toEqual({
      width: 1456,
      height: 984,
      transform: undefined,
      transformOrigin: '0 0',
    });
  });
});
