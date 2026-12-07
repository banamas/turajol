/**
 * Документ взвешивания → форматы 1С (чистые функции).
 *
 * Привоз сырья — «Поступление товаров и услуг», вывоз цемента — «Реализация товаров и услуг».
 * XML построен по мотивам EnterpriseData (Message/Header/Body, «КлючевыеСвойства»,
 * русские имена элементов), но это собственный формат «TuraJol»: его разбирает обработка
 * расширения на стороне 1С, поэтому пространство имён своё, а не стандартное.
 * Ссылка документа — UUID, выведенный из id визита: повторная выгрузка того же рейса
 * попадает в тот же документ 1С, а не создаёт дубль.
 */
import { createHash } from 'node:crypto';
import { toLocalParts, type Direction, type WaybillKind } from '@tz/shared';
import type { OneCWeighingDoc } from './weighing-doc';
import { el, renderXmlDocument, type XmlElement } from './xml';

export const ONEC_FORMAT = 'urn:tura-zhol:enterprise-data:weighing:1';

export const ONEC_DOCUMENT_TYPES: Readonly<Record<Direction, string>> = {
  inbound: 'Документ.ПоступлениеТоваровУслуг',
  outbound: 'Документ.РеализацияТоваровУслуг',
};

const WAYBILL_KIND_NAMES: Readonly<Record<WaybillKind, string>> = { ettn: 'ЭТТН', paper: 'ТТН', snt: 'СНТ' };

/** Пространство имён для UUID v5 ссылок (произвольное, но постоянное). */
const REF_NAMESPACE = 'tura-zhol:onec:weighing';

/** Детерминированный UUID (v5-подобный, SHA-1) из id визита. */
export function oneCRef(docId: string): string {
  const bytes = createHash('sha1').update(`${REF_NAMESPACE}:${docId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Местное время завода в формате 1С: «2026-11-29T09:45:07» (без смещения). */
export function toOneCDateTime(ms: number, utcOffsetMin: number): string {
  const p = toLocalParts(ms, utcOffsetMin);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** Вес в 1С — целые килограммы (весы всё равно меряют с дискретом 20 кг). */
function kg(value: number): number {
  return Math.round(value);
}

export interface OneCJsonWeighing {
  kg: number;
  at: string;
  scaleId: string;
}

export interface OneCJsonDocument {
  format: typeof ONEC_FORMAT;
  documentType: string;
  ref: string;
  sourceId: string;
  number: string;
  date: string;
  direction: Direction;
  organization: { name: string; bin: string | null };
  counterparty: { name: string; bin: string | null };
  waybill: { kind: WaybillKind; kindName: string; number: string } | null;
  vehicle: { plate: string };
  driver: { name: string; phone: string | null } | null;
  goods: { code: string; name: string; unit: 'кг'; quantity: number };
  weighing: {
    gross: OneCJsonWeighing;
    tare: OneCJsonWeighing;
    netKg: number;
    declaredKg: number | null;
    diffKg: number | null;
    verdict: OneCWeighingDoc['verdict'];
    manual: boolean;
  };
}

/** JSON для HTTP-сервиса расширения 1С. */
export function toOneCJson(doc: OneCWeighingDoc): OneCJsonDocument {
  const at = (ms: number) => toOneCDateTime(ms, doc.utcOffsetMin);
  return {
    format: ONEC_FORMAT,
    documentType: ONEC_DOCUMENT_TYPES[doc.direction],
    ref: oneCRef(doc.id),
    sourceId: doc.id,
    number: doc.number,
    date: at(doc.completedAt),
    direction: doc.direction,
    organization: { name: doc.plant.name, bin: doc.plant.bin },
    counterparty: { name: doc.counterparty.name, bin: doc.counterparty.bin },
    waybill: doc.waybill
      ? { kind: doc.waybill.kind, kindName: WAYBILL_KIND_NAMES[doc.waybill.kind], number: doc.waybill.number }
      : null,
    vehicle: { plate: doc.plate },
    driver: doc.driver ? { name: doc.driver.name, phone: doc.driver.phone } : null,
    goods: { code: doc.material.id, name: doc.material.name, unit: 'кг', quantity: kg(doc.netKg) },
    weighing: {
      gross: { kg: kg(doc.gross.kg), at: at(doc.gross.at), scaleId: doc.gross.scaleId },
      tare: { kg: kg(doc.tare.kg), at: at(doc.tare.at), scaleId: doc.tare.scaleId },
      netKg: kg(doc.netKg),
      declaredKg: doc.declaredKg === null ? null : kg(doc.declaredKg),
      diffKg: doc.diffKg === null ? null : kg(doc.diffKg),
      verdict: doc.verdict,
      manual: doc.manual,
    },
  };
}

/** XML для файлового обмена (каталог, который забирает регламентное задание 1С). */
export function toOneCXml(doc: OneCWeighingDoc): string {
  const json = toOneCJson(doc);
  const text = (name: string, value: string | number | boolean) => el(name, null, String(value));
  const optional = (name: string, value: string | number | null) => (value === null ? null : text(name, value));
  const party = (name: string, p: { name: string; bin: string | null }) =>
    el(name, null, text('Наименование', p.name), optional('БИН', p.bin));
  const weighing = (name: string, w: OneCJsonWeighing): XmlElement => el(name, { Весы: w.scaleId, Время: w.at }, String(w.kg));

  const body = el(
    json.documentType,
    null,
    el(
      'КлючевыеСвойства',
      null,
      text('Ссылка', json.ref),
      text('Дата', json.date),
      text('Номер', json.number),
      party('Организация', json.organization),
    ),
    party('Контрагент', json.counterparty),
    json.waybill
      ? el('ТранспортнаяНакладная', null, text('Вид', json.waybill.kindName), text('Номер', json.waybill.number))
      : null,
    el(
      'Транспорт',
      null,
      text('ГосНомер', json.vehicle.plate),
      json.driver ? text('Водитель', json.driver.name) : null,
      json.driver ? optional('Телефон', json.driver.phone) : null,
    ),
    el(
      'Товары',
      null,
      el(
        'Строка',
        null,
        el('Номенклатура', null, text('Код', json.goods.code), text('Наименование', json.goods.name)),
        text('ЕдиницаИзмерения', json.goods.unit),
        text('Количество', json.goods.quantity),
      ),
    ),
    el(
      'Взвешивание',
      null,
      weighing('Брутто', json.weighing.gross),
      weighing('Тара', json.weighing.tare),
      text('Нетто', json.weighing.netKg),
      optional('ПоНакладной', json.weighing.declaredKg),
      optional('Расхождение', json.weighing.diffKg),
      optional('Вердикт', json.weighing.verdict),
      text('РучнойВвод', json.weighing.manual),
    ),
  );

  return renderXmlDocument(
    el(
      'Message',
      null,
      el('Header', null, text('Format', ONEC_FORMAT), text('Source', 'TuraJol'), text('SourceId', json.sourceId)),
      el('Body', null, body),
    ),
  );
}
