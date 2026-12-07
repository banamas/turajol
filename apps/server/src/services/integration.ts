/**
 * Интеграции: исходящая очередь в 1С (гарантированная доставка с повторами и паузой без
 * интернета), выгрузка взвешиваний за период (JSON/XML), статус внешних систем и оборудования.
 */
import type { IntegrationStatus } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import {
  isRetryableAdapterError,
  parseOneCWeighingDoc,
  toOneCJson,
  toOneCXml,
  type Connectivity,
  type OneCClient,
  type OneCWeighingDoc,
  type PlateCamera,
  type ScaleTerminal,
  type TrafficProvider,
} from '../adapters';
import { describeError } from '../adapters/errors';
import { visitNumber } from '../core/ids';
import {
  driversRepo,
  materialsRepo,
  outboxRepo,
  suppliersRepo,
  visitsRepo,
  waybillsRepo,
  weighingsRepo,
} from '../db/repos';
import type { OutboxRow, VisitRow, WeighingRow } from '../db/types';
import type { ServiceContext } from './context';
import type { SettingsService } from './settings';
import type { SmsService } from './sms';

export interface IntegrationHardware {
  readonly onec: OneCClient;
  readonly connectivity: Connectivity;
  readonly traffic: TrafficProvider;
  readonly cameras: ReadonlyMap<string, PlateCamera>;
  readonly scales: ReadonlyMap<string, ScaleTerminal>;
}

export interface ExportFile {
  readonly contentType: string;
  readonly fileName: string;
  readonly body: string;
}

/** Пауза между попытками доставки в 1С растёт от 10 с до 10 мин (виртуальное время). */
const RETRY_BASE_MS = 10_000;
const RETRY_MAX_MS = 10 * MINUTE;
const MAX_ATTEMPTS = 20;
const BATCH = 20;

export class IntegrationService {
  /** Когда можно снова пытаться отправить документ (после сбоя). */
  private readonly nextAttemptAt = new Map<string, number>();
  private delivering = false;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly sms: SmsService,
    private readonly hw: IntegrationHardware,
  ) {
    ctx.bus.on('demo.reset', () => this.nextAttemptAt.clear());
  }

  /** Поставить документ взвешивания в очередь (в транзакции завершения рейса). */
  enqueueWeighing(visitId: string): void {
    const doc = this.buildDoc(visitsRepo.getById(this.ctx.db, visitId));
    if (!doc) return;
    this.ctx.uow.run(() =>
      outboxRepo.enqueue(this.ctx.db, { at: this.ctx.clock.now(), kind: 'onec_weighing', payload: doc, status: 'queued', attempts: 0 }),
    );
  }

  /**
   * Задача доставки. Без интернета очередь копится (1С завода — в облаке или в офисе);
   * файловый обмен работает и без сети.
   */
  async deliver(now: number): Promise<void> {
    if (this.delivering) return;
    if (!this.hw.connectivity.isOnline() && this.hw.onec.mode !== 'file') return;
    this.delivering = true;
    try {
      for (const row of outboxRepo.listByStatus(this.ctx.db, 'queued', BATCH)) {
        if ((this.nextAttemptAt.get(row.id) ?? 0) > now) continue;
        await this.deliverOne(row, now);
      }
    } finally {
      this.delivering = false;
    }
  }

  status(): IntegrationStatus {
    const db = this.ctx.db;
    const sms = this.sms.counts();
    return {
      online: this.hw.connectivity.isOnline(),
      sms: { channel: this.sms.channel(), queued: sms.queued, sent: sms.sent },
      onec: {
        mode: this.hw.onec.mode,
        queued: outboxRepo.countByStatus(db, 'queued'),
        sent: outboxRepo.countByStatus(db, 'sent'),
        lastSyncAt: outboxRepo.lastSentAt(db),
      },
      traffic: { provider: this.hw.traffic.kind, available: this.hw.traffic.isAvailable() },
      cameras: [...this.hw.cameras.values()].map((c) => ({ id: c.id, kind: c.kind, online: c.isOnline() })),
      scales: [...this.hw.scales.values()].map((s) => ({ id: s.id, kind: s.kind, online: s.isOnline() })),
    };
  }

  /** Выгрузка взвешиваний за период — для ручного импорта в 1С и для бухгалтерии. */
  exportWeighings(from: number, to: number, format: 'json' | 'xml'): ExportFile {
    const docs = visitsRepo
      .listByRange(this.ctx.db, from, to)
      .filter((v) => v.status === 'completed' && v.gateOutAt !== null)
      .flatMap((v) => {
        const doc = this.buildDoc(v);
        return doc ? [doc] : [];
      });
    if (format === 'json') {
      return {
        contentType: 'application/json; charset=utf-8',
        fileName: 'tura-zhol-weighings.json',
        body: JSON.stringify(docs.map(toOneCJson), null, 2),
      };
    }
    return { contentType: 'application/xml; charset=utf-8', fileName: 'tura-zhol-weighings.xml', body: xmlBatch(docs) };
  }

  /** Документ 1С по завершённому рейсу; null — нет двух взвешиваний. */
  buildDoc(visit: VisitRow | null): OneCWeighingDoc | null {
    if (!visit || visit.weigh1Kg === null || visit.weigh2Kg === null || visit.netKg === null) return null;
    const db = this.ctx.db;
    const rows = weighingsRepo.listByVisit(db, visit.id);
    const first = weighingRecord(rows.find((w) => w.seq === 1), visit.weigh1Kg, visit.weigh1At);
    const second = weighingRecord(rows.filter((w) => w.seq >= 2).at(-1), visit.weigh2Kg, visit.weigh2At);
    const [gross, tare] = visit.direction === 'inbound' ? [first, second] : [second, first];
    const supplier = visit.supplierId ? suppliersRepo.getById(db, visit.supplierId) : null;
    const material = materialsRepo.getById(db, visit.materialId);
    const driver = driversRepo.getById(db, visit.driverId);
    const waybill = visit.waybillId ? waybillsRepo.getById(db, visit.waybillId) : null;
    const settings = this.settings.get();
    return {
      id: visit.id,
      number: visitNumber(visit.seq),
      direction: visit.direction,
      plant: { name: settings.plantName.ru, bin: null },
      counterparty: { name: supplier?.name ?? 'Без контрагента', bin: supplier?.bin ?? null },
      waybill: waybill ? { kind: waybill.kind, number: waybill.number } : null,
      plate: visit.plate,
      driver: driver ? { name: driver.name, phone: driver.phone } : null,
      material: { id: visit.materialId, name: material?.nameRu ?? visit.materialId },
      gross,
      tare,
      netKg: visit.netKg,
      declaredKg: waybill?.declaredNetKg ?? null,
      diffKg: visit.diffKg,
      verdict: visit.verdict,
      manual: rows.some((w) => w.manual),
      completedAt: visit.gateOutAt ?? visit.weigh2At ?? this.ctx.clock.now(),
      utcOffsetMin: settings.utcOffsetMin,
    };
  }

  private async deliverOne(row: OutboxRow, now: number): Promise<void> {
    const attempts = row.attempts + 1;
    try {
      const doc = parseOneCWeighingDoc(row.payload);
      await this.hw.onec.send(doc);
      this.nextAttemptAt.delete(row.id);
      this.update(row.id, { status: 'sent', attempts, sentAt: this.ctx.clock.now(), lastError: null });
    } catch (err) {
      const retry = isRetryableAdapterError(err) && attempts < MAX_ATTEMPTS;
      this.nextAttemptAt.set(row.id, now + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (attempts - 1)));
      this.ctx.log.warn({ err: describeError(err), outboxId: row.id, attempts, retry }, '1C delivery failed');
      this.update(row.id, { status: retry ? 'queued' : 'failed', attempts, lastError: describeError(err) });
    }
  }

  private update(id: string, patch: Parameters<typeof outboxRepo.update>[2]): void {
    // Сброс демо мог удалить строку, пока документ был в пути.
    try {
      this.ctx.uow.run(() => outboxRepo.update(this.ctx.db, id, patch));
    } catch (err) {
      this.ctx.log.warn({ err: describeError(err), outboxId: id }, 'outbox row update skipped');
    }
  }
}

function weighingRecord(row: WeighingRow | undefined, kg: number, at: number | null) {
  return { kg, at: row?.at ?? at ?? 0, scaleId: row?.scaleId ?? 'unknown' };
}

/** Несколько документов обмена в одном файле: каждый — свой Message внутри общего корня. */
function xmlBatch(docs: readonly OneCWeighingDoc[]): string {
  const declaration = /^<\?xml[^>]*\?>\s*/;
  const body = docs.map((d) => toOneCXml(d).replace(declaration, '').trimEnd()).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Exchange count="${docs.length}">\n${body}\n</Exchange>\n`;
}
