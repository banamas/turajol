/**
 * Детерминированные id для тестов симулятора.
 *
 * Мир симуляции засевает случайность от id визита (rngFor(дата, 'site', visitId): качество кадра,
 * время подъезда, разгрузки, груз живой машины), а в проде id случайные (core/ids, crypto). Без этой
 * подмены каждый прогон теста разыгрывал бы немного другой день: сценарий выбирал другую машину,
 * колесо на краю доставалось другой, — и тесты падали «через раз», что под нагрузкой, что без неё.
 *
 * Подключение — в файле теста (vi.mock поднимается вверх файла):
 *   vi.mock('../../src/core/ids', async (importOriginal) =>
 *     (await import('./deterministic-ids')).seededIds(await importOriginal()));
 *
 * Зерно по умолчанию фиксировано; TZ_TEST_ID_SEED=<строка> разыгрывает другой день — так проверяется,
 * что тест держится на правилах, а не на удачном дне.
 */
import type * as Ids from '../../src/core/ids';
import { createRng, hashSeed } from '../../src/domain/stats';

type IdsModule = typeof Ids;

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const PASS_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const DEFAULT_SEED = 'tura-zhol-sim-tests';

export function seededIds(actual: IdsModule, seed: string = process.env.TZ_TEST_ID_SEED ?? DEFAULT_SEED): IdsModule {
  const rng = createRng(hashSeed(seed));
  const pick = (len: number, alphabet: string): string => {
    let out = '';
    for (let i = 0; i < len; i++) out += alphabet[Math.floor(rng.next() * alphabet.length)];
    return out;
  };
  return {
    ...actual,
    newId: (prefix: string) => `${prefix}_${pick(12, ALPHABET)}`,
    newPassCode: () => `TZ-${pick(4, PASS_ALPHABET)}-${pick(4, PASS_ALPHABET)}`,
  };
}
