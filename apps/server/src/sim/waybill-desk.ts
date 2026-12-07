/**
 * Выписка накладных контрагентами демо-мира: э-ТТН поставщика при погрузке (привоз) и заказ клиента
 * (вывоз). На заводе накладные приходят из ЕСУТД/учётной системы поставщика — у сервисов для этого
 * нет входа, поэтому эмулятор внешней системы пишет документ в справочник накладных напрямую.
 * Это единственная запись симулятора мимо сервисов (см. CONTRACT REQUEST: приём э-ТТН сервисом).
 * Всё остальное — запись на окно, КПП, весы — идёт через сервисы, которые эти накладные и находят.
 */
import { waybillsRepo } from '../db/repos';
import type { Services } from '../services';

export interface WaybillRequest {
  readonly plate: string;
  readonly driverId: string;
  readonly supplierId: string;
  readonly materialId: string;
  readonly declaredNetKg: number;
}

export class WaybillDesk {
  private seq = 0;

  /** dateKey задаёт серию номеров дня: «ЭТТН-2611290001». */
  constructor(private readonly dateKey: string) {}

  issue(services: Services, request: WaybillRequest): string {
    this.seq += 1;
    const { ctx } = services;
    const row = ctx.uow.run(() =>
      waybillsRepo.create(ctx.db, {
        kind: 'ettn',
        number: `ЭТТН-${this.dateKey.slice(2).replaceAll('-', '')}${String(this.seq).padStart(4, '0')}`,
        supplierId: request.supplierId,
        materialId: request.materialId,
        plate: request.plate,
        driverId: request.driverId,
        declaredNetKg: request.declaredNetKg,
        issuedAt: ctx.clock.now(),
        status: 'issued',
        visitId: null,
      }),
    );
    return row.id;
  }
}
