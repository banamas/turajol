import { describe, expect, it } from 'vitest';
import { AutoFrame, MIN_FRAME_PX } from './autoFrame';

describe('AutoFrame — кадр «К заводу» до первого движения камеры', () => {
  it('ждёт настоящего размера контейнера', () => {
    const frame = new AutoFrame();
    expect(frame.shouldFrame(0, 0)).toBe(false);
    expect(frame.shouldFrame(MIN_FRAME_PX - 1, 900)).toBe(false);
    expect(frame.shouldFrame(1488, 882)).toBe(true);
  });

  it('ставится снова при каждом поводе (загрузка схемы, новый размер), пока камеру не тронули', () => {
    const frame = new AutoFrame();
    expect(frame.shouldFrame(1920, 1080)).toBe(true);
    expect(frame.shouldFrame(1488, 882)).toBe(true);
    expect(frame.holding).toBe(true);
  });

  it('после движения камеры больше не вмешивается', () => {
    const frame = new AutoFrame();
    frame.release();
    expect(frame.holding).toBe(false);
    expect(frame.shouldFrame(1488, 882)).toBe(false);
  });
});
