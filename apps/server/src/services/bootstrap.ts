/**
 * Стартовые данные клиента: настройки, справочники, часы, КПП и весовые, адреса сервера
 * в локальной сети (для QR-кода приложения водителя) и удобства зоны ожидания.
 */
import { networkInterfaces } from 'node:os';
import type { Bootstrap, I18nText, SiteDTO } from '@tz/shared';
import { toMaterialDTO, toPointDTO, toRouteDTO, toSupplierDTO } from '../db/mappers';
import { materialsRepo, pointsRepo, routesRepo, suppliersRepo } from '../db/repos';
import { DEFAULT_FACILITIES } from '../db/settings';
import type { ClockService } from './clock';
import type { ServiceContext } from './context';
import type { SettingsService } from './settings';

export interface BootstrapOptions {
  /** Порт, на котором слушает сервер (для ссылок в локальной сети). */
  readonly port: number;
  readonly gateIds: readonly string[];
  readonly scaleIds: readonly string[];
  /** ГИС-слой площадки — единственный источник геометрии точек завода. */
  readonly site: SiteDTO;
}

export class BootstrapService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly options: BootstrapOptions,
  ) {}

  bootstrap(): Bootstrap {
    const db = this.ctx.db;
    const site = this.options.site;
    const points = pointsRepo.list(db).map((row) => toPointDTO(row, site));
    const nameOf = (id: string): I18nText => points.find((p) => p.id === id)?.name ?? { ru: id, kk: id, en: id };
    return {
      settings: this.settings.get(),
      materials: materialsRepo.list(db).map(toMaterialDTO),
      points,
      suppliers: suppliersRepo.list(db).map(toSupplierDTO),
      routes: routesRepo.list(db).map(toRouteDTO),
      clock: this.clock.dto(),
      gates: this.options.gateIds.map((id) => ({ id, name: nameOf(id) })),
      scales: this.options.scaleIds.map((id) => ({ id, name: nameOf(id) })),
      lanUrls: lanUrls(this.options.port),
      facilities: [...DEFAULT_FACILITIES],
      site,
    };
  }
}

/** IPv4-адреса сетевых интерфейсов (кроме loopback) — по ним телефон в той же Wi-Fi откроет приложение. */
export function lanUrls(port: number): string[] {
  const urls: string[] = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const a of addresses ?? []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${port}`);
    }
  }
  return urls;
}
