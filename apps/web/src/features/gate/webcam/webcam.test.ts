import { describe, expect, it } from 'vitest';
import {
  binarize,
  darkShare,
  ensureDarkTextOnLight,
  otsuThreshold,
  removeLongLines,
  stretchContrast,
  toGrayscale,
  type GrayImage,
} from './imageOps';
import { passCodeFromQr } from './passCode';
import { plateCandidateFromOcr } from './plateCandidate';
import { PlateVoter } from './plateVoter';

function gray(width: number, height: number, pixel: (x: number, y: number) => number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = pixel(x, y);
  return { width, height, data };
}

describe('imageOps', () => {
  it('переводит RGBA в яркость по BT.601', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    expect(Array.from(toGrayscale(rgba, 4, 1).data)).toEqual([76, 150, 29, 255]);
  });

  it('растягивает узкий диапазон яркостей на всю шкалу', () => {
    const img = gray(100, 1, (x) => 100 + Math.floor(x / 2));
    const stretched = stretchContrast(img);
    expect(Math.min(...stretched.data)).toBe(0);
    expect(Math.max(...stretched.data)).toBe(255);
  });

  it('порог Оцу разделяет два пика гистограммы', () => {
    const img = gray(10, 10, (x) => (x < 3 ? 40 : 210));
    const threshold = otsuThreshold(img);
    expect(threshold).toBeGreaterThanOrEqual(40);
    expect(threshold).toBeLessThan(210);
    expect(darkShare(binarize(img, threshold))).toBeCloseTo(0.3);
  });

  it('инвертирует номер, если тёмного больше половины', () => {
    const img = binarize(
      gray(10, 1, (x) => (x < 8 ? 0 : 255)),
      127,
    );
    expect(darkShare(ensureDarkTextOnLight(img))).toBeCloseTo(0.2);
  });

  it('стирает рамку и разделитель, но не символы', () => {
    // 20×10: рамка по краям, разделитель в столбце 14, «символ» высотой 6 в столбце 5.
    const img = gray(20, 10, (x, y) => {
      if (x === 0 || x === 19 || y === 0 || y === 9 || x === 14) return 0;
      if (x === 5 && y >= 2 && y <= 7) return 0;
      return 255;
    });
    const cleaned = removeLongLines(img);
    expect(cleaned.data[0]).toBe(255); // угол рамки
    expect(cleaned.data[5 * 20 + 14]).toBe(255); // разделитель
    expect(cleaned.data[5 * 20 + 5]).toBe(0); // символ на месте
  });
});

describe('plateCandidateFromOcr', () => {
  it('принимает чистое чтение с пробелами', () => {
    expect(plateCandidateFromOcr('347 KTX 02')).toEqual({ plate: '347KTX02', cost: 0 });
  });

  it('исправляет похожие символы по шаблону формата', () => {
    expect(plateCandidateFromOcr('3A7KTX0Z')?.plate).toBe('347KTX02');
  });

  it('отбрасывает лишний символ рамки по краю', () => {
    expect(plateCandidateFromOcr('I347KTX02')).toEqual({ plate: '347KTX02', cost: 1 });
  });

  it('возвращает null для шума', () => {
    expect(plateCandidateFromOcr('HELLO')).toBeNull();
    expect(plateCandidateFromOcr('')).toBeNull();
  });
});

describe('PlateVoter', () => {
  let clock = 0;
  const read = (plate: string, confidence = 90) => ({ plate, confidence, at: (clock += 300) });

  it('принимает номер на третьем совпадении из пяти и только один раз', () => {
    const voter = new PlateVoter();
    clock = 0;
    expect(voter.push(read('347KTX02')).kind).toBe('voting');
    expect(voter.push(null).kind).toBe('voting');
    expect(voter.push(read('347KTX03')).kind).toBe('voting');
    expect(voter.push(read('347KTX02')).kind).toBe('voting');
    const accepted = voter.push(read('347KTX02', 60));
    expect(accepted).toEqual({
      kind: 'accepted',
      plate: '347KTX02',
      votes: 3,
      confidence: 80,
      firstSeenAt: 300,
    });
    expect(voter.push(read('347KTX02')).kind).toBe('held');
  });

  it('снова принимает номер, когда он покинул кадр', () => {
    const voter = new PlateVoter();
    for (let i = 0; i < 3; i++) voter.push(read('347KTX02'));
    for (let i = 0; i < 5; i++) voter.push(null);
    voter.push(read('347KTX02'));
    voter.push(read('347KTX02'));
    expect(voter.push(read('347KTX02')).kind).toBe('accepted');
  });

  it('при равенстве голосов лидирует последний прочитанный', () => {
    const voter = new PlateVoter();
    voter.push(read('111AAA01'));
    expect(voter.push(read('222BBB02'))).toEqual({ kind: 'voting', plate: '222BBB02', votes: 1 });
  });
});

describe('passCodeFromQr', () => {
  it('берёт код как есть', () => {
    expect(passCodeFromQr(' TZ-7K3P9Q ')).toBe('TZ-7K3P9Q');
  });

  it('достаёт код из ссылки', () => {
    expect(passCodeFromQr('http://192.168.1.10:8080/driver/pass?pass=TZ-0001')).toBe('TZ-0001');
    expect(passCodeFromQr('https://plant.local/p/TZ-0002')).toBe('TZ-0002');
  });

  it('отвергает посторонние QR', () => {
    expect(passCodeFromQr('Привет, мир!')).toBeNull();
    expect(passCodeFromQr('ab')).toBeNull();
  });
});
