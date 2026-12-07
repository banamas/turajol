import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AdapterError } from '../../src/adapters/errors';
import { FileOneCClient, HttpOneCClient, MockOneCClient, oneCFileName } from '../../src/adapters/onec/clients';
import { oneCRef, toOneCDateTime, toOneCJson, toOneCXml } from '../../src/adapters/onec/export';
import { parseOneCWeighingDoc, type OneCWeighingDoc } from '../../src/adapters/onec/weighing-doc';
import { escapeXmlAttr, escapeXmlText } from '../../src/adapters/onec/xml';
import type { FetchFn } from '../../src/adapters/util/http';
import { jsonResponse } from './helpers';
import { find, parseXml, textOf } from './xml-check';

const UTC5 = 300;
// 29.11.2026 09:45:07 по заводу = 04:45:07 UTC.
const COMPLETED_AT = Date.UTC(2026, 10, 29, 4, 45, 7);

function makeDoc(overrides: Partial<OneCWeighingDoc> = {}): OneCWeighingDoc {
  return {
    id: 'vis_k3j9x0a2m1qp',
    number: 'ТЖ-0142',
    direction: 'inbound',
    plant: { name: 'Цементный завод (демо)', bin: '123456789012' },
    counterparty: { name: 'Карьер «Северный» (демо)', bin: '987654321098' },
    waybill: { kind: 'ettn', number: 'ЭТТН-2026-000815' },
    plate: '245KZA02',
    driver: { name: 'Ерлан Абдрахманов', phone: '+77011234567' },
    material: { id: 'limestone', name: 'Известняк' },
    gross: { kg: 38_420, at: COMPLETED_AT - 40 * 60_000, scaleId: 'wb1' },
    tare: { kg: 14_110, at: COMPLETED_AT, scaleId: 'wb2' },
    netKg: 24_310,
    declaredKg: 24_400,
    diffKg: 90,
    verdict: 'ok',
    manual: false,
    completedAt: COMPLETED_AT,
    utcOffsetMin: UTC5,
    ...overrides,
  };
}

describe('экспорт в 1С', () => {
  it('время — местное время завода без смещения', () => {
    expect(toOneCDateTime(COMPLETED_AT, UTC5)).toBe('2026-11-29T09:45:07');
  });

  it('ссылка документа детерминирована и похожа на UUID v5', () => {
    const ref = oneCRef('vis_k3j9x0a2m1qp');
    expect(ref).toBe(oneCRef('vis_k3j9x0a2m1qp'));
    expect(ref).not.toBe(oneCRef('vis_other'));
    expect(ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('JSON: поступление для привоза, реализация для вывоза', () => {
    const json = toOneCJson(makeDoc());
    expect(json).toMatchObject({
      documentType: 'Документ.ПоступлениеТоваровУслуг',
      number: 'ТЖ-0142',
      date: '2026-11-29T09:45:07',
      counterparty: { name: 'Карьер «Северный» (демо)', bin: '987654321098' },
      waybill: { kind: 'ettn', kindName: 'ЭТТН', number: 'ЭТТН-2026-000815' },
      goods: { code: 'limestone', unit: 'кг', quantity: 24_310 },
      weighing: {
        gross: { kg: 38_420, at: '2026-11-29T09:05:07', scaleId: 'wb1' },
        tare: { kg: 14_110, scaleId: 'wb2' },
        netKg: 24_310,
        declaredKg: 24_400,
        diffKg: 90,
      },
    });
    expect(toOneCJson(makeDoc({ direction: 'outbound' })).documentType).toBe('Документ.РеализацияТоваровУслуг');
  });

  it('XML well-formed и содержит все реквизиты взвешивания', () => {
    const root = parseXml(toOneCXml(makeDoc()));
    const doc = find(root, 'Body', 'Документ.ПоступлениеТоваровУслуг');
    expect(textOf(find(doc, 'КлючевыеСвойства', 'Номер'))).toBe('ТЖ-0142');
    expect(textOf(find(doc, 'Контрагент', 'БИН'))).toBe('987654321098');
    expect(textOf(find(doc, 'ТранспортнаяНакладная', 'Вид'))).toBe('ЭТТН');
    expect(textOf(find(doc, 'Транспорт', 'ГосНомер'))).toBe('245KZA02');
    const gross = find(doc, 'Взвешивание', 'Брутто');
    expect(textOf(gross)).toBe('38420');
    expect(gross.attrs).toEqual({ Весы: 'wb1', Время: '2026-11-29T09:05:07' });
    expect(textOf(find(doc, 'Взвешивание', 'Нетто'))).toBe('24310');
    expect(textOf(find(doc, 'Взвешивание', 'Расхождение'))).toBe('90');
  });

  it('XML экранирует спецсимволы в тексте и атрибутах и убирает запрещённые символы', () => {
    const nasty = `ТОО "Бетон & Ко" <опт> 'Сауда'\u0001\u0008`;
    const xml = toOneCXml(
      makeDoc({
        counterparty: { name: nasty, bin: null },
        gross: { kg: 38_420, at: COMPLETED_AT, scaleId: 'wb"1<&>' },
        driver: { name: 'Ли & Ким', phone: null },
      }),
    );
    expect(xml).not.toMatch(/[\u0001\u0008]/);
    const doc = find(parseXml(xml), 'Body', 'Документ.ПоступлениеТоваровУслуг');
    expect(textOf(find(doc, 'Контрагент', 'Наименование'))).toBe(`ТОО "Бетон & Ко" <опт> 'Сауда'`);
    expect(find(doc, 'Взвешивание', 'Брутто').attrs['Весы']).toBe('wb"1<&>');
    expect(textOf(find(doc, 'Транспорт', 'Водитель'))).toBe('Ли & Ким');
    // Пустые реквизиты не выводятся вовсе.
    expect(() => find(doc, 'Контрагент', 'БИН')).toThrow();
    expect(() => find(doc, 'Транспорт', 'Телефон')).toThrow();
  });

  it('без накладной и сравнения — без этих элементов', () => {
    const xml = toOneCXml(makeDoc({ waybill: null, declaredKg: null, diffKg: null, verdict: null, manual: true }));
    const doc = find(parseXml(xml), 'Body', 'Документ.ПоступлениеТоваровУслуг');
    expect(() => find(doc, 'ТранспортнаяНакладная')).toThrow();
    expect(() => find(doc, 'Взвешивание', 'ПоНакладной')).toThrow();
    expect(textOf(find(doc, 'Взвешивание', 'РучнойВвод'))).toBe('true');
  });

  it('функции экранирования', () => {
    expect(escapeXmlText('a<b>&c\r')).toBe('a&lt;b&gt;&amp;c&#13;');
    expect(escapeXmlAttr(`"x"\n'y'\t`)).toBe('&quot;x&quot;&#10;&apos;y&apos;&#9;');
    expect(escapeXmlText('\uD800x\uDC00ok😀')).toBe('xok😀');
  });

  it('payload из очереди валидируется', () => {
    expect(parseOneCWeighingDoc(JSON.parse(JSON.stringify(makeDoc())))).toEqual(makeDoc());
    expect(() => parseOneCWeighingDoc({ ...makeDoc(), netKg: 'много' })).toThrow(AdapterError);
  });
});

describe('клиенты 1С', () => {
  let dir: string | null = null;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  it('MockOneCClient запоминает документы и умеет имитировать сбой', async () => {
    const client = new MockOneCClient();
    client.failNext(1);
    await expect(client.send(makeDoc())).rejects.toMatchObject({ retryable: true });
    await expect(client.send(makeDoc())).resolves.toEqual({ externalId: oneCRef('vis_k3j9x0a2m1qp') });
    await client.send(makeDoc({ netKg: 24_320 }));
    expect(client.received()).toHaveLength(1);
    expect(client.received()[0]!.netKg).toBe(24_320);
  });

  it('FileOneCClient пишет XML атомарно, повтор перезаписывает тот же файл', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tz-onec-'));
    const exchange = join(dir, 'exchange');
    const client = new FileOneCClient(exchange);
    const result = await client.send(makeDoc());
    await client.send(makeDoc());
    expect(result.externalId).toBe('2026-11-29_ТЖ-0142_vis_k3j9x0a2m1qp.xml');
    expect(await readdir(exchange)).toEqual([result.externalId]);
    const xml = await readFile(join(exchange, result.externalId!), 'utf8');
    expect(() => parseXml(xml)).not.toThrow();
    expect(oneCFileName(makeDoc({ number: 'ТЖ/01 42' }))).toBe('2026-11-29_ТЖ_01_42_vis_k3j9x0a2m1qp.xml');
  });

  it('HttpOneCClient шлёт JSON с basic auth и ключом идемпотентности', async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchFn: FetchFn = async (input, init) => {
      requests.push({ url: String(input), init });
      return jsonResponse({ ref: '1c-doc-77' });
    };
    const client = new HttpOneCClient({ url: 'http://1c.local/hs/tura-zhol/weighings', user: 'обмен', password: 'p@ss', fetchFn });
    await expect(client.send(makeDoc())).resolves.toEqual({ externalId: '1c-doc-77' });
    const headers = requests[0]!.init!.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Basic ${Buffer.from('обмен:p@ss').toString('base64')}`);
    expect(headers['idempotency-key']).toBe(oneCRef('vis_k3j9x0a2m1qp'));
    expect(JSON.parse(String(requests[0]!.init!.body))).toMatchObject({ number: 'ТЖ-0142', sourceId: 'vis_k3j9x0a2m1qp' });
  });

  it('HttpOneCClient: 409 — уже загружено, 5xx — повторить, 400 — не повторять', async () => {
    let status = 409;
    const fetchFn: FetchFn = async () => new Response('', { status });
    const client = new HttpOneCClient({ url: 'http://1c.local/x', user: '', password: '', fetchFn });
    await expect(client.send(makeDoc())).resolves.toEqual({ externalId: oneCRef('vis_k3j9x0a2m1qp') });
    status = 503;
    await expect(client.send(makeDoc())).rejects.toMatchObject({ retryable: true });
    status = 400;
    await expect(client.send(makeDoc())).rejects.toMatchObject({ retryable: false });
  });
});
