/** Прогноз прибытия (domain/eta) → колонки визита и обратно в DTO. */
import type { EtaDTO } from '@tz/shared';
import { toEtaDTO, type EtaEstimate } from '../domain/eta';
import type { VisitFields } from './visit-store';

export function etaFields(estimate: EtaEstimate): VisitFields {
  return etaDtoFields(toEtaDTO(estimate));
}

function etaDtoFields(e: EtaDTO): VisitFields {
  return {
    etaAt: e.at,
    etaP10At: e.p10At,
    etaP90At: e.p90At,
    etaPLate: e.pLate,
    etaDistanceKm: e.distanceKm,
    etaSpeedKmh: e.speedKmh,
    etaLat: e.lat,
    etaLon: e.lon,
    etaSource: e.source,
    etaTraffic: e.trafficFactor,
    etaStopped: e.stopped,
    etaUpdatedAt: e.updatedAt,
  };
}
