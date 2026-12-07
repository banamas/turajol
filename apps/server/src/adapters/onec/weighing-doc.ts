/**
 * Документ взвешивания для 1С — то, что сервис интеграции кладёт в integration_outbox
 * (payload) и что адаптер 1С превращает в JSON (HTTP-сервис расширения) или XML (файловый обмен).
 * Все значения уже посчитаны доменом: адаптер ничего не пересчитывает, только переводит в формат 1С.
 */
import { DIRECTIONS, WAYBILL_KINDS, WEIGHT_VERDICTS } from '@tz/shared';
import { z } from 'zod';
import { AdapterError } from '../errors';

const WeighingRecord = z.object({
  kg: z.number().nonnegative(),
  /** Момент фиксации веса, мс UTC. */
  at: z.number().int(),
  scaleId: z.string().min(1),
});

export const OneCWeighingDocSchema = z.object({
  /** Id визита — ключ идемпотентности: повторная отправка не создаёт дубль в 1С. */
  id: z.string().min(1),
  /** Номер рейса для людей: «ТЖ-0142». */
  number: z.string().min(1),
  /** inbound — поступление сырья, outbound — реализация продукции. */
  direction: z.enum(DIRECTIONS),
  plant: z.object({ name: z.string().min(1), bin: z.string().nullable() }),
  /** Поставщик (привоз) или покупатель (вывоз). */
  counterparty: z.object({ name: z.string().min(1), bin: z.string().nullable() }),
  waybill: z.object({ kind: z.enum(WAYBILL_KINDS), number: z.string().min(1) }).nullable(),
  plate: z.string().min(1),
  driver: z.object({ name: z.string().min(1), phone: z.string().nullable() }).nullable(),
  material: z.object({ id: z.string().min(1), name: z.string().min(1) }),
  gross: WeighingRecord,
  tare: WeighingRecord,
  netKg: z.number(),
  /** Нетто по накладной; null — накладной нет (машина без документов). */
  declaredKg: z.number().nullable(),
  /** declared − net, как посчитал домен; null — нечего сравнивать. */
  diffKg: z.number().nullable(),
  verdict: z.enum(WEIGHT_VERDICTS).nullable(),
  /** Хотя бы один вес введён вручную — 1С должна это видеть для аудита. */
  manual: z.boolean(),
  completedAt: z.number().int(),
  /** Пояс завода: 1С хранит местное время без смещения. */
  utcOffsetMin: z.number().int(),
});

export type OneCWeighingDoc = z.infer<typeof OneCWeighingDocSchema>;

/** Проверить payload из исходящей очереди (там JSON из БД, типы не гарантированы). */
export function parseOneCWeighingDoc(payload: unknown): OneCWeighingDoc {
  const result = OneCWeighingDocSchema.safeParse(payload);
  if (!result.success) {
    throw new AdapterError('onec', 'Invalid 1C weighing document', false, {
      details: { issues: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) },
    });
  }
  return result.data;
}
