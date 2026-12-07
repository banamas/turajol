import { cameraPhoto } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { overviewPlate, photoSource } from './frameSource';

const overview = cameraPhoto('steppe-approach')!;

describe('overviewPlate — номер на фото обзорной камеры', () => {
  it('самосвал едет к КПП — на фото самосвала его номер', () => {
    expect(overviewPlate(overview, { plate: '072RK09', vehicleType: 'dump_truck' })).toBe('072RK09');
    expect(overviewPlate(overview, { plate: '245KZA02', vehicleType: 'tipper_trailer' })).toBe('245KZA02');
  });

  it('цементовоз или бортовой — номер на самосвал не накладываем (стоп-кадр)', () => {
    expect(overviewPlate(overview, { plate: '072RK09', vehicleType: 'cement_tanker' })).toBeNull();
    expect(overviewPlate(overview, { plate: '072RK09', vehicleType: 'flatbed' })).toBeNull();
  });

  it('на подъезде никого — номера нет', () => {
    expect(overviewPlate(overview, null)).toBeNull();
  });

  it('кадр без номера сохраняет разметку номера — окно камеры не прыгает', () => {
    const withPlate = photoSource(overview, '072RK09', false);
    const without = photoSource(overview, null, false);
    expect(without.plate).toBeNull();
    expect(without.quad).toEqual(withPlate.quad);
  });
});
