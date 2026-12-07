import type { TrafficEstimate, TrafficProvider } from '../types';

/**
 * Источника пробок нет (прод без ключа 2GIS). Лучше честно не знать пробки,
 * чем подставить в настоящий ETA выдуманный профиль симулятора.
 */
export class NoTrafficProvider implements TrafficProvider {
  readonly kind = 'none';

  isAvailable(): boolean {
    return false;
  }

  getFactor(): Promise<TrafficEstimate | null> {
    return Promise.resolve(null);
  }
}
