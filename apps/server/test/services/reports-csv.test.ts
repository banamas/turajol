/** CSV смены для Excel: формулы из пользовательских полей не выполняются, «+» телефона не теряется. */
import { describe, expect, it } from 'vitest';
import { driversRepo } from '../../src/db/repos';
import { csvCell } from '../../src/services/reports';
import { createHarness } from './harness';

describe('ячейка CSV', () => {
  it('строки, похожие на формулу, получают апостроф; числа остаются числами', () => {
    for (const text of ['=1+1', '+77010000001', '-2+3', '@SUM(A1)', '\t=1', '\r=1', '＝1+1']) {
      expect(csvCell(text)).toMatch(/^"?'/);
    }
    expect(csvCell('Айгерим')).toBe('Айгерим');
    expect(csvCell(-120)).toBe('-120');
    expect(csvCell(-0.45)).toBe('-0.45');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('=HYPERLINK("http://x";"y")')).toBe(`"'=HYPERLINK(""http://x"";""y"")"`);
  });
});

describe('CSV смены', () => {
  it('имя водителя-формула и телефон пишутся текстом', () => {
    const h = createHarness();
    try {
      const visit = h.services.reports.shift('2026-11-28', 'day').visits[0]!;
      driversRepo.update(h.db, visit.driverId, { name: "=1+1+cmd|' /C calc'!A0" });
      const csv = h.services.reports.shiftCsv('2026-11-28', 'day');
      expect(csv).toContain(";'=1+1+cmd|' /C calc'!A0;");
      expect(csv).not.toMatch(/;[=+@]/);
      expect(csv).toMatch(/;'\+7 \d{3} \d{3} \d{2} \d{2};/);
    } finally {
      h.close();
    }
  });
});
