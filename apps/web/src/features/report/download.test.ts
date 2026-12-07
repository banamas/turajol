import { describe, expect, it } from 'vitest';
import { fileNameFrom } from './download';

describe('fileNameFrom', () => {
  it('читает имя в кавычках и без', () => {
    expect(fileNameFrom('attachment; filename="shift.csv"', 'x')).toBe('shift.csv');
    expect(fileNameFrom('attachment; filename=shift.csv', 'x')).toBe('shift.csv');
  });

  it('предпочитает UTF-8 имя', () => {
    expect(
      fileNameFrom("attachment; filename=a.csv; filename*=UTF-8''%D1%81%D0%BC%D0%B5%D0%BD%D0%B0.csv", 'x'),
    ).toBe('смена.csv');
  });

  it('без заголовка — запасное имя', () => {
    expect(fileNameFrom(null, 'report.csv')).toBe('report.csv');
  });
});
