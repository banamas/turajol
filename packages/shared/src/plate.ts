/**
 * Госномера Казахстана: нормализация, проверка формата, исправление ошибок OCR
 * с учётом позиций (цифра/буква), нечёткое сопоставление.
 *
 * Хранение: без пробелов, латиница, верхний регистр — «245KZA02».
 * Показ: «245 KZA 02».
 *
 * Шаблоны: D — цифра, L — латинская буква, R — цифра кода региона.
 * Стандарт 2012 г.: физлица «123 ABC 01», юрлица «123 AB 01».
 */

export interface PlateFormat {
  id: string;
  /** Шаблон позиций. */
  pattern: string;
  /** Группы для отображения: длины кусков через пробел. */
  groups: number[];
}

export const PLATE_FORMATS: readonly PlateFormat[] = [
  { id: 'kz2012_person', pattern: 'DDDLLLRR', groups: [3, 3, 2] }, // 123 ABC 02
  { id: 'kz2012_legal', pattern: 'DDDLLRR', groups: [3, 2, 2] }, // 123 AB 02
  { id: 'kz2012_trailer', pattern: 'DDLLLRR', groups: [2, 3, 2] }, // 23 ADR 02 (прицепы)
  { id: 'kz_foreign', pattern: 'LDDDDRR', groups: [1, 4, 2] }, // P 0055 02 (жёлтые)
  { id: 'kz1993_person', pattern: 'LDDDLLL', groups: [1, 3, 3] }, // A 643 KCG (старый образец)
  { id: 'kz1993_legal', pattern: 'LDDDLL', groups: [1, 3, 2] }, // A 644 DC
];

/** Коды регионов (2012+). 18–20 — области, созданные в 2022 г. */
export const REGION_CODES: Readonly<Record<string, string>> = {
  '01': 'Астана', '02': 'Алматы', '03': 'Акмолинская обл.', '04': 'Актюбинская обл.',
  '05': 'Алматинская обл.', '06': 'Атырауская обл.', '07': 'Западно-Казахстанская обл.',
  '08': 'Жамбылская обл.', '09': 'Карагандинская обл.', '10': 'Костанайская обл.',
  '11': 'Кызылординская обл.', '12': 'Мангистауская обл.', '13': 'Туркестанская обл.',
  '14': 'Павлодарская обл.', '15': 'Северо-Казахстанская обл.', '16': 'Восточно-Казахстанская обл.',
  '17': 'Шымкент', '18': 'обл. Абай', '19': 'обл. Жетісу', '20': 'обл. Ұлытау',
};

/**
 * Кириллица → латиница для ввода с русской/казахской клавиатуры телефона.
 * Сначала визуальные двойники (Р → P, Н → H — так буквы выглядят на номере),
 * затем фонетические замены для букв без двойника (З → Z, Д → D…): водитель печатает «как слышит».
 */
const CYR_TO_LAT: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y',
  Б: 'B', Г: 'G', Д: 'D', З: 'Z', И: 'I', Л: 'L', П: 'P', Ф: 'F', Ж: 'J', Қ: 'Q', Ү: 'U', Ұ: 'U', Ң: 'N',
};

/** Приводит ввод к виду хранения: латиница, без пробелов и дефисов. Формат не проверяет. */
export function normalizePlate(input: string): string {
  let out = '';
  for (const ch of input) {
    const mapped = CYR_TO_LAT[ch.toUpperCase()] ?? ch;
    const up = mapped.toUpperCase();
    if (/[A-Z0-9]/.test(up)) out += up;
  }
  return out;
}

function matchesPattern(plate: string, pattern: string): boolean {
  if (plate.length !== pattern.length) return false;
  for (let i = 0; i < pattern.length; i++) {
    const c = plate[i]!;
    const p = pattern[i]!;
    const isDigit = c >= '0' && c <= '9';
    if ((p === 'D' || p === 'R') && !isDigit) return false;
    if (p === 'L' && (isDigit || c < 'A' || c > 'Z')) return false;
  }
  const r = pattern.indexOf('R');
  if (r >= 0 && !(plate.slice(r, r + 2) in REGION_CODES)) return false;
  return true;
}

export function detectPlateFormat(plate: string): PlateFormat | null {
  const n = normalizePlate(plate);
  return PLATE_FORMATS.find((f) => matchesPattern(n, f.pattern)) ?? null;
}

export function isValidPlate(plate: string): boolean {
  return detectPlateFormat(plate) !== null;
}

/** «245KZA02» → «245 KZA 02». Неизвестный формат возвращается нормализованным. */
export function formatPlate(plate: string): string {
  const n = normalizePlate(plate);
  const f = detectPlateFormat(n);
  if (!f) return n;
  const parts: string[] = [];
  let pos = 0;
  for (const len of f.groups) {
    parts.push(n.slice(pos, pos + len));
    pos += len;
  }
  return parts.join(' ');
}

/** Код региона для номера образца 2012+, иначе null. */
export function plateRegion(plate: string): string | null {
  const n = normalizePlate(plate);
  const f = detectPlateFormat(n);
  if (!f) return null;
  const r = f.pattern.indexOf('R');
  return r >= 0 ? n.slice(r, r + 2) : null;
}

// Типичные путаницы OCR: буква, похожая на цифру, и наоборот.
const LETTER_TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', T: '7', A: '4' };
const DIGIT_TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '7': 'T', '4': 'A' };

export interface PlateCorrection {
  plate: string;
  format: PlateFormat | null;
  /** Сколько символов пришлось исправить по шаблону. */
  fixes: number;
}

/**
 * Исправляет сырой результат OCR по шаблонам форматов: в позиции цифры букву-двойник
 * меняет на цифру, в позиции буквы — наоборот. Выбирает формат с наименьшим числом правок.
 */
export function correctPlateOcr(raw: string): PlateCorrection {
  const n = normalizePlate(raw);
  let best: PlateCorrection = { plate: n, format: null, fixes: Number.POSITIVE_INFINITY };
  for (const f of PLATE_FORMATS) {
    if (n.length !== f.pattern.length) continue;
    let fixes = 0;
    let ok = true;
    let out = '';
    for (let i = 0; i < n.length; i++) {
      const c = n[i]!;
      const p = f.pattern[i]!;
      const isDigit = c >= '0' && c <= '9';
      if (p === 'L') {
        if (isDigit) {
          const l = DIGIT_TO_LETTER[c];
          if (!l) { ok = false; break; }
          out += l;
          fixes++;
        } else out += c;
      } else if (!isDigit) {
        const d = LETTER_TO_DIGIT[c];
        if (!d) { ok = false; break; }
        out += d;
        fixes++;
      } else out += c;
    }
    if (ok && !matchesPattern(out, f.pattern)) ok = false; // например, код региона вне 01–20
    if (ok && fixes < best.fixes) best = { plate: out, format: f, fixes };
  }
  if (best.format === null) return { plate: n, format: null, fixes: 0 };
  return best;
}

/** Расстояние Левенштейна (для нечёткого поиска номера среди ожидаемых машин). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]!;
}

export interface PlateMatch<T> {
  item: T;
  plate: string;
  distance: number;
}

/**
 * Лучшее совпадение среди кандидатов. Возвращает null, если ближайший дальше maxDistance
 * или если два кандидата одинаково близки (неоднозначность — решает оператор).
 */
export function bestPlateMatch<T>(
  read: string,
  candidates: readonly T[],
  plateOf: (item: T) => string,
  maxDistance = 1,
): PlateMatch<T> | null {
  const target = normalizePlate(read);
  let best: PlateMatch<T> | null = null;
  let ambiguous = false;
  for (const item of candidates) {
    const plate = normalizePlate(plateOf(item));
    const d = levenshtein(target, plate);
    if (d > maxDistance) continue;
    if (!best || d < best.distance) {
      best = { item, plate, distance: d };
      ambiguous = false;
    } else if (d === best.distance && plate !== best.plate) {
      ambiguous = true;
    }
  }
  return ambiguous ? null : best;
}
