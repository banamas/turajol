/**
 * Клиенты 1С. Каждый делает ровно одну попытку доставки: повторы, учёт попыток и статус
 * «в очереди/отправлено» ведёт сервис интеграции через integration_outbox.
 *
 *  - MockOneCClient — для демо и тестов: документы остаются в памяти.
 *  - HttpOneCClient — POST JSON в HTTP-сервис расширения 1С (обычно в локальной сети завода).
 *  - FileOneCClient — XML в каталог обмена, который забирает регламентное задание 1С.
 */
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localDateKey } from '@tz/shared';
import { AdapterError } from '../errors';
import type { OneCClient, OneCSendResult } from '../types';
import { isRecord, parseJsonSafely, readBodyText, type FetchFn } from '../util/http';
import { oneCRef, toOneCJson, toOneCXml } from './export';
import type { OneCWeighingDoc } from './weighing-doc';

export class MockOneCClient implements OneCClient {
  readonly mode = 'mock';
  private readonly docs = new Map<string, OneCWeighingDoc>();
  private failuresLeft = 0;

  send(doc: OneCWeighingDoc): Promise<OneCSendResult> {
    if (this.failuresLeft > 0) {
      this.failuresLeft--;
      return Promise.reject(new AdapterError('onec:mock', 'Simulated 1C outage', true));
    }
    this.docs.set(doc.id, doc); // повтор того же визита заменяет документ — как и в настоящей 1С
    return Promise.resolve({ externalId: oneCRef(doc.id) });
  }

  /** Принятые «1С» документы. */
  received(): OneCWeighingDoc[] {
    return [...this.docs.values()];
  }

  /** Следующие count отправок завершатся временной ошибкой — проверка повторов очереди. */
  failNext(count = 1): void {
    this.failuresLeft = count;
  }
}

export interface HttpOneCOptions {
  url: string;
  user: string;
  password: string;
  timeoutMs?: number;
  fetchFn?: FetchFn;
}

export class HttpOneCClient implements OneCClient {
  readonly mode = 'http';
  private readonly fetchFn: FetchFn;
  private readonly timeoutMs: number;

  constructor(private readonly options: HttpOneCOptions) {
    if (options.url === '') throw new AdapterError('onec:http', 'ONEC_URL is required for ONEC_MODE=http', false);
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async send(doc: OneCWeighingDoc): Promise<OneCSendResult> {
    const payload = toOneCJson(doc);
    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      'idempotency-key': payload.ref,
    };
    if (this.options.user !== '') {
      const credentials = Buffer.from(`${this.options.user}:${this.options.password}`, 'utf8').toString('base64');
      headers.authorization = `Basic ${credentials}`;
    }
    let response: Response;
    try {
      response = await this.fetchFn(this.options.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new AdapterError('onec:http', '1C HTTP service is unreachable', true, { cause: err });
    }
    const body = await readBodyText(response);
    // 409 — документ с этой ссылкой уже загружен: для нас это успех (идемпотентность).
    if (response.status === 409) return { externalId: payload.ref };
    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
      throw new AdapterError('onec:http', `1C answered HTTP ${response.status}: ${body.slice(0, 300)}`, retryable);
    }
    return { externalId: extractExternalId(parseJsonSafely(body)) ?? payload.ref };
  }
}

/** Ответ расширения 1С: { ref } / { id } / { number } — что вернула обработка. */
function extractExternalId(json: unknown): string | null {
  if (!isRecord(json)) return null;
  const found = [json.ref, json.id, json.number].find((v) => typeof v === 'string' && v !== '');
  return typeof found === 'string' ? found : null;
}

export class FileOneCClient implements OneCClient {
  readonly mode = 'file';

  constructor(private readonly dir: string) {}

  /** Запись атомарная: временный файл + rename, чтобы 1С никогда не прочитала половину файла. */
  async send(doc: OneCWeighingDoc): Promise<OneCSendResult> {
    const fileName = oneCFileName(doc);
    const target = join(this.dir, fileName);
    const temp = `${target}.${process.pid}.tmp`;
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(temp, toOneCXml(doc), 'utf8');
      await rename(temp, target);
    } catch (err) {
      // Уборка временного файла — по возможности; важна исходная ошибка, её и пробрасываем.
      await rm(temp, { force: true }).catch(() => undefined);
      throw new AdapterError('onec:file', `Cannot write 1C exchange file ${target}`, true, { cause: err });
    }
    return { externalId: fileName };
  }
}

/** «2026-11-29_ТЖ-0142_vis_k3j9x0a2m1qp.xml» — один файл на рейс, повтор перезаписывает его. */
export function oneCFileName(doc: OneCWeighingDoc): string {
  const safe = (part: string) => part.replace(/[^\p{L}\p{N}_-]+/gu, '_');
  return `${localDateKey(doc.completedAt, doc.utcOffsetMin)}_${safe(doc.number)}_${safe(doc.id)}.xml`;
}
