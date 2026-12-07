/**
 * Раскладка веса в регистрах терминала. Вес — 32-битное целое в двух 16-битных регистрах;
 * порядок слов у производителей разный (CAS, Mettler, «Тензо-М», FW650 — кто как),
 * поэтому он настраивается. Признак «стабильно» — бит в регистре состояния.
 */

/** high_first: старшее слово по меньшему адресу (классический Modbus); low_first — наоборот. */
export type WordOrder = 'high_first' | 'low_first';

export interface WeightRegisterLayout {
  /** Адрес первого из двух регистров веса. */
  weightRegister: number;
  wordOrder: WordOrder;
  signed: boolean;
  /** Вес, кг = значение регистра × scaleFactor (например, 10 при выводе в десятках кг). */
  scaleFactor: number;
  /** Регистр и бит признака покоя; null — терминал его не отдаёт. */
  stableFlag: { register: number; bit: number } | null;
}

/**
 * Датчики платформы в регистрах терминала (есть не у всех терминалов — настраиваются отдельно):
 *  - cells — нагрузка на тензодатчики подряд, по регистру на датчик (знаковое 16-битное × scaleFactor кг);
 *  - beams — регистр с битами ИК-лучей въезда и выезда (1 — луч перекрыт).
 */
export interface PlatformRegisterLayout {
  cells: { register: number; count: number; scaleFactor: number } | null;
  beams: { register: number; entryBit: number; exitBit: number } | null;
}

export interface RegisterBlock {
  start: number;
  count: number;
}

/** Если регистры лежат рядом, читаем одним запросом — показания согласованы по времени. */
const MAX_SINGLE_BLOCK = 16;

export function planRegisterBlocks(
  layout: WeightRegisterLayout,
  platform: PlatformRegisterLayout | null = null,
): RegisterBlock[] {
  const ranges: RegisterBlock[] = [{ start: layout.weightRegister, count: 2 }];
  if (layout.stableFlag) ranges.push({ start: layout.stableFlag.register, count: 1 });
  if (platform?.cells) ranges.push({ start: platform.cells.register, count: platform.cells.count });
  if (platform?.beams) ranges.push({ start: platform.beams.register, count: 1 });
  return mergeRanges(ranges);
}

/** Склеивает пересекающиеся и близкие диапазоны, пока блок не длиннее MAX_SINGLE_BLOCK. */
function mergeRanges(ranges: readonly RegisterBlock[]): RegisterBlock[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const blocks: RegisterBlock[] = [];
  for (const range of sorted) {
    const last = blocks.at(-1);
    const end = range.start + range.count - 1;
    if (last && Math.max(last.start + last.count - 1, end) - last.start + 1 <= MAX_SINGLE_BLOCK) {
      last.count = Math.max(last.start + last.count - 1, end) - last.start + 1;
    } else {
      blocks.push({ ...range });
    }
  }
  return blocks;
}

export function decodeInt32(first: number, second: number, wordOrder: WordOrder, signed: boolean): number {
  const [high, low] = wordOrder === 'high_first' ? [first, second] : [second, first];
  const unsigned = high * 0x10000 + low;
  return signed && unsigned >= 0x80000000 ? unsigned - 0x100000000 : unsigned;
}

export interface DecodedWeight {
  kg: number;
  terminalStable: boolean;
}

/**
 * Разбирает вес из прочитанных регистров. `registerAt(address)` возвращает значение
 * регистра по абсолютному адресу. Без признака покоя от терминала считаем вес «стабильным»
 * для терминала — решение тогда целиком за программным детектором стабилизации.
 */
export function decodeWeight(layout: WeightRegisterLayout, registerAt: (address: number) => number): DecodedWeight {
  const raw = decodeInt32(
    registerAt(layout.weightRegister),
    registerAt(layout.weightRegister + 1),
    layout.wordOrder,
    layout.signed,
  );
  const kg = Math.round(raw * layout.scaleFactor * 1_000) / 1_000;
  const flag = layout.stableFlag;
  const terminalStable = flag === null || ((registerAt(flag.register) >> flag.bit) & 1) === 1;
  return { kg, terminalStable };
}

export interface DecodedPlatform {
  cellsKg: number[];
  entryBeamBlocked: boolean;
  exitBeamBlocked: boolean;
}

/** Датчики платформы из регистров; null — ни датчики, ни лучи не настроены. */
export function decodePlatform(
  platform: PlatformRegisterLayout | null,
  registerAt: (address: number) => number,
): DecodedPlatform | null {
  if (platform === null || (platform.cells === null && platform.beams === null)) return null;
  const { cells, beams } = platform;
  const cellsKg = cells
    ? Array.from({ length: cells.count }, (_, i) => Math.round(toInt16(registerAt(cells.register + i)) * cells.scaleFactor))
    : [];
  const beamWord = beams ? registerAt(beams.register) : 0;
  return {
    cellsKg,
    entryBeamBlocked: beams !== null && ((beamWord >> beams.entryBit) & 1) === 1,
    exitBeamBlocked: beams !== null && ((beamWord >> beams.exitBit) & 1) === 1,
  };
}

function toInt16(value: number): number {
  return value >= 0x8000 ? value - 0x10000 : value;
}
