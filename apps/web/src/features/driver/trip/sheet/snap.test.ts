import { describe, expect, it } from 'vitest';
import { clampSnap, distinctSnaps, pickSnap, rubberBand, snapHeights } from './snap';

/** Телефон 390×844: область над меню разделов ≈ 754 px, плашка статуса сверху ≈ 76 px, кнопка этапа 80 px. */
const PHONE = { container: 754, topReserve: 76, footer: 80, header: 76, halfRatio: 0.52 };

describe('положения шторки', () => {
  it('длинное содержимое — три положения, развёрнутая не заходит на плашку статуса', () => {
    const h = snapHeights({ ...PHONE, content: 2000 });
    expect(h).toEqual({ collapsed: 76, half: 312, full: 598 });
    expect(h.full + PHONE.footer + PHONE.topReserve).toBe(PHONE.container);
    expect(distinctSnaps(h)).toEqual(['collapsed', 'half', 'full']);
  });

  it('короткое содержимое — шторка не выше него, лишних положений нет', () => {
    const h = snapHeights({ ...PHONE, content: 250 });
    expect(h.full).toBe(250);
    expect(h.half).toBe(250);
    expect(distinctSnaps(h)).toEqual(['collapsed', 'half']);
    expect(clampSnap('full', h)).toBe('half');
  });

  it('бросок вверх раскрывает, вниз сворачивает; медленно — к ближайшему', () => {
    const h = snapHeights({ ...PHONE, content: 2000 });
    expect(pickSnap(h, 330, 0)).toBe('half');
    expect(pickSnap(h, 330, -1.5)).toBe('full');
    expect(pickSnap(h, 330, 1.5)).toBe('collapsed');
    expect(pickSnap(h, 120, 0)).toBe('collapsed');
  });

  it('за краем шторка тянется с сопротивлением', () => {
    expect(rubberBand(700, 76, 598)).toBeCloseTo(632);
    expect(rubberBand(40, 76, 598)).toBeCloseTo(64);
    expect(rubberBand(300, 76, 598)).toBe(300);
  });
});
