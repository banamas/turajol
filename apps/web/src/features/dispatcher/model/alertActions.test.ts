/**
 * Кнопки у тревог про весы: у каждой есть действие, и весовая открывается с нужными весами.
 */
import type { AlertDTO, VisitDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { alertAction, alertScaleId, scaleScreenPath } from './alertActions';

const visit = { id: 'v1', status: 'weigh_in' } as VisitDTO;

function about(type: AlertDTO['type'], params: AlertDTO['params'] = {}): Pick<AlertDTO, 'type' | 'params'> {
  return { type, params };
}

describe('тревоги про весы', () => {
  it('колесо на краю: машина известна — звоним водителю, нет — открываем весовую', () => {
    expect(alertAction(about('platform_beam'), visit)).toBe('callDriver');
    expect(alertAction(about('platform_beam'), undefined)).toBe('scale');
  });

  it('весы без связи — всегда есть что нажать: экран весовой', () => {
    expect(alertAction(about('scale_offline'), undefined)).toBe('scale');
    expect(alertAction(about('scale_offline'), visit)).toBe('scale');
  });

  it('весовая открывается с весами из тревоги', () => {
    expect(alertScaleId(about('platform_beam', { scaleId: 'wb2' }))).toBe('wb2');
    expect(alertScaleId(about('scale_offline', { scaleId: '' }))).toBeNull();
    expect(alertScaleId(about('weight_discrepancy', { scaleId: 'wb1' }))).toBeNull();
    expect(scaleScreenPath('wb 2')).toBe('/scale?scale=wb%202');
    expect(scaleScreenPath(null)).toBe('/scale');
  });
});
