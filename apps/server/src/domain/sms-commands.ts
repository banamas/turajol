/**
 * Разбор SMS водителя с кнопочного телефона: русский, казахский (кириллица), транслит латиницей и цифры.
 *
 *   ЗАПИСЬ 245KZA02 [материал] [завтра] [14:00]   — записаться (ЖАЗЫЛУ, ZAPIS)
 *   1 | ЕДУ | БАРАМЫН | ВЫЕХАЛ                     — подтверждаю, еду
 *   2 [40] | ОПАЗДЫВАЮ 40 | КЕШІГЕМІН 1 САҒАТ      — опаздываю (минуты необязательны)
 *   3 | ПОЛОМКА | БҰЗЫЛДЫ                          — поломка
 *   ОТДЫХАЮ | ДЕМАЛЫП ЖАТЫРМЫН                     — стою, всё в порядке (ответ на «машина стоит»)
 *   СТАТУС | ? | ҚАЙДА                             — где я в очереди
 *   ОТМЕНА | НЕ ПРИЕДУ | БАС ТАРТУ                 — отменить запись
 *   0 | ПОМОЩЬ | КӨМЕК                             — список команд
 * Если открыто меню выбора окна (сервис прислал варианты 1–3), одиночная цифра — выбор варианта.
 * Шаблоны SMS сервера должны предлагать те же цифры: «1 — еду, 2 — опаздываю, 3 — поломка».
 *
 * Сравнение идёт по «скелету» слова: транслитерация в латиницу и упрощение (Ы/Й/Y → I, Ю → U, Я → A,
 * Ж → J, двойные буквы схлопываются). Поэтому «ЕДУ», «edu», «EДУ» с латинской E и «Еду!!» равнозначны,
 * а казахское «БҰЗЫЛДЫ» совпадает с набранным без казахской раскладки «БУЗЫЛДЫ».
 */
import { correctPlateOcr, normalizePlate } from '@tz/shared';

export type SmsCommand =
  | {
      readonly kind: 'book';
      /** Нормализованный номер; null — номер не указан или не распознан. */
      readonly plate: string | null;
      readonly materialId: string | null;
      readonly day: 'today' | 'tomorrow' | null;
      /** Желаемое время «HH:MM» по заводу. */
      readonly time: string | null;
    }
  | { readonly kind: 'confirm' }
  | { readonly kind: 'late'; readonly minutes: number | null }
  | { readonly kind: 'breakdown' }
  | { readonly kind: 'resting' }
  | { readonly kind: 'status' }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'choose'; readonly option: 1 | 2 | 3 }
  | { readonly kind: 'help' }
  | { readonly kind: 'unknown'; readonly text: string };

export type SmsCommandKind = SmsCommand['kind'];

/** Названия материала на всех языках (ru, kk, en, код) — из справочника материалов. */
export interface MaterialVocabulary {
  readonly id: string;
  readonly names: readonly string[];
}

export interface SmsContext {
  /** Сервис прислал водителю пронумерованные варианты окон и ждёт выбора. */
  readonly menuOpen: boolean;
  readonly materials?: readonly MaterialVocabulary[];
}

/** Предел опоздания, которое принимаем из SMS, мин (больше — скорее опечатка). */
const MAX_LATE_MIN = 12 * 60;

// ───────────────────────────── Скелет слова ─────────────────────────────

// prettier-ignore
const CYR_TO_LATIN: Readonly<Record<string, string>> = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'E', Ж: 'ZH', З: 'Z', И: 'I', Й: 'I', К: 'K',
  Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'H', Ц: 'C',
  Ч: 'CH', Ш: 'SH', Щ: 'SH', Ъ: '', Ы: 'I', Ь: '', Э: 'E', Ю: 'U', Я: 'A',
  Ә: 'A', Ғ: 'G', Қ: 'K', Ң: 'N', Ө: 'O', Ұ: 'U', Ү: 'U', Һ: 'H', І: 'I',
};

/** Латинские буквы, которые на телефоне легко набрать вместо кириллических двойников. */
// prettier-ignore
const LATIN_LOOKALIKE_TO_CYR: Readonly<Record<string, string>> = {
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У',
};

const HAS_CYRILLIC = /[Ѐ-ӿ]/;

/**
 * Транслит + упрощение: одинаковый скелет у кириллицы, транслита и смешанного набора.
 * asCyrillic — читать латинские двойники как кириллицу («HE» → «НЕ»).
 */
function skeleton(word: string, asCyrillic: boolean): string {
  const fixed = asCyrillic ? [...word].map((ch) => LATIN_LOOKALIKE_TO_CYR[ch] ?? ch).join('') : word;
  const latin = [...fixed].map((ch) => CYR_TO_LATIN[ch] ?? ch).join('');
  return latin
    .replace(/ZH/g, 'J')
    .replace(/SCH/g, 'SH')
    .replace(/KH/g, 'H')
    .replace(/Y[UO]/g, (m) => m.slice(1))
    .replace(/YA/g, 'A')
    .replace(/Y/g, 'I')
    .replace(/W/g, 'V')
    .replace(/Q/g, 'K')
    .replace(/X/g, 'H')
    .replace(/(.)\1+/g, '$1');
}

interface Token {
  /** Как набрано (верхний регистр). */
  readonly raw: string;
  /**
   * Варианты скелета. Слово из одних латинских букв в кириллическом сообщении могло быть
   * набрано двойниками («HE ПРИЕДУ»), поэтому для него проверяем оба прочтения.
   */
  readonly skels: readonly string[];
}

function tokenize(text: string): Token[] {
  const upper = text.toUpperCase();
  const cyrillicMessage = HAS_CYRILLIC.test(upper);
  return (
    upper
      // Цифры и буквы, набранные слитно («40МИН», «1ЧАС»), разделяем; номер потом склеивается обратно.
      .replace(/(\p{N})(\p{L})/gu, '$1 $2')
      .replace(/(\p{L})(\p{N})/gu, '$1 $2')
      .split(/[^\p{L}\p{N}:.]+/u)
      .map((t) => t.replace(/^[.:]+|[.:]+$/g, ''))
      .filter((t) => t.length > 0)
      .map((raw) => {
        const own = skeleton(raw, HAS_CYRILLIC.test(raw));
        const alt = cyrillicMessage ? skeleton(raw, true) : own;
        return { raw, skels: alt === own ? [own] : [own, alt] };
      })
  );
}

function tokenIs(t: Token | undefined, test: (skel: string) => boolean): boolean {
  return t !== undefined && t.skels.some(test);
}

// ───────────────────────────── Словарь команд ─────────────────────────────

interface Keyword {
  readonly stem: string;
  readonly exact: boolean;
}
const stems = (...words: string[]): Keyword[] => words.map((stem) => ({ stem, exact: false }));
const exact = (...words: string[]): Keyword[] => words.map((stem) => ({ stem, exact: true }));

type KeywordCommand = 'book' | 'confirm' | 'late' | 'breakdown' | 'resting' | 'status' | 'cancel' | 'help';

/** Порядок важен: «БАРМАЙМЫН» (не поеду) проверяется раньше «БАРАМЫН» (еду). */
const KEYWORDS: readonly (readonly [KeywordCommand, readonly Keyword[]])[] = [
  ['cancel', stems('OTMEN', 'BOLDIRMA', 'BARMAIM', 'CANCEL')],
  ['book', stems('ZAPIS', 'JAZIL', 'BRON', 'BOOK')],
  ['late', stems('OPAZD', 'OPOZD', 'ZADERJ', 'KESHIG', 'KESHIK', 'LATE')],
  [
    'breakdown',
    [...stems('POLOMK', 'SLOMAL', 'AVARI', 'NEISPRAV', 'BUZIL', 'BREAK', 'REMONT'), ...exact('SINDI')],
  ],
  ['resting', stems('OTDIH', 'DEMAL', 'REST')],
  ['status', [...stems('STATUS', 'OCHERED', 'KEZEK', 'KAIDA', 'INFO'), ...exact('GDE')]],
  ['help', stems('POMOSH', 'SPRAVK', 'KOMEK', 'KOMAND', 'HELP')],
  [
    'confirm',
    [
      ...stems(
        'EDU',
        'IEDU',
        'EDEM',
        'VIEHAL',
        'VIEZJA',
        'PODTVERJ',
        'BARAM',
        'JOLDAMIN',
        'SHIKTIM',
        'CONFIRM',
      ),
      ...exact('DA', 'OK', 'IA', 'IE', 'YES'),
    ],
  ],
];

function matches(skel: string, k: Keyword): boolean {
  return k.exact ? skel === k.stem : skel.startsWith(k.stem);
}

function findKeyword(tokens: readonly Token[]): { command: KeywordCommand; index: number } | null {
  for (let i = 0; i < tokens.length; i++) {
    for (const [command, keywords] of KEYWORDS) {
      if (keywords.some((k) => tokenIs(tokens[i], (s) => matches(s, k)))) return { command, index: i };
    }
  }
  return null;
}

/** «НЕ ПРИЕДУ», «НЕ ЕДУ», «БАС ТАРТУ» — отказ, хотя внутри есть слово «еду». */
function isCancelPhrase(tokens: readonly Token[]): boolean {
  const comes = (s: string) => s.startsWith('PRIED') || s.startsWith('EDU') || s.startsWith('BUDU');
  for (let i = 0; i + 1 < tokens.length; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (tokenIs(a, (s) => s === 'NE') && tokenIs(b, comes)) return true;
    if (tokenIs(a, (s) => s === 'BAS') && tokenIs(b, (s) => s.startsWith('TART'))) return true;
  }
  return false;
}

// ───────────────────────────── Опоздание ─────────────────────────────

const HOUR_UNITS = ['CHAS', 'CH', 'SAG', 'H', 'HOUR'];
const isHourWord = (s: string) => HOUR_UNITS.some((u) => s.startsWith(u));

/** «40», «40 мин», «1 час», «1.5», «1:30», «полчаса», «жарты сағат», «час». */
function parseDelayMinutes(tokens: readonly Token[]): number | null {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const next = tokens[i + 1];
    const hm = /^(\d{1,2}):(\d{2})$/.exec(token.raw);
    if (hm) return clampDelay(Number(hm[1]) * 60 + Number(hm[2]));
    const num = /^(\d+)(?:\.(\d+))?$/.exec(token.raw);
    if (num) {
      // Дробное число без единиц — это часы («1.5»), целое — минуты.
      const hours = tokenIs(next, isHourWord) || num[2] !== undefined;
      return clampDelay(hours ? Number(token.raw) * 60 : Number(token.raw));
    }
    if (tokenIs(token, (s) => s.startsWith('POLCHAS'))) return 30;
    if (tokenIs(token, (s) => s === 'JARTI') && tokenIs(next, isHourWord)) return 30;
    if (tokenIs(token, (s) => s.startsWith('POLTOR'))) return 90;
    if (tokenIs(token, (s) => s.length > 2 && isHourWord(s))) return 60;
  }
  return null;
}

function clampDelay(minutes: number): number | null {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return Math.min(MAX_LATE_MIN, Math.round(minutes));
}

// ───────────────────────────── Запись ─────────────────────────────

/** Кириллица, которой нет среди двойников латиницы, — по звучанию (КЗА → KZA). */
// prettier-ignore
const PLATE_PHONETIC: Readonly<Record<string, string>> = {
  Б: 'B', Г: 'G', Д: 'D', З: 'Z', И: 'I', Й: 'Y', Л: 'L', П: 'P', Ф: 'F', Ц: 'C', Ж: 'J',
  Ә: 'A', Ғ: 'G', Қ: 'K', Ң: 'N', Ө: 'O', Ұ: 'U', Ү: 'U', Һ: 'H', І: 'I',
};

function plateFrom(parts: readonly Token[]): string | null {
  const joined = parts.map((t) => [...t.raw].map((ch) => PLATE_PHONETIC[ch] ?? ch).join('')).join('');
  const corrected = correctPlateOcr(normalizePlate(joined));
  return corrected.format ? corrected.plate : null;
}

/** Номер может быть набран слитно или с пробелами: «245KZA02», «245 KZA 02». */
function findPlate(tokens: readonly Token[]): { plate: string; used: ReadonlySet<number> } | null {
  for (let i = 0; i < tokens.length; i++) {
    for (let len = Math.min(3, tokens.length - i); len >= 1; len--) {
      const plate = plateFrom(tokens.slice(i, i + len));
      if (plate) return { plate, used: new Set(Array.from({ length: len }, (_, k) => i + k)) };
    }
  }
  return null;
}

/** Совпадение слов: точное (от 3 букв) или общее начало из 4–5 букв («известняк» ~ «известняка»). */
function wordsMatch(a: string, b: string): boolean {
  if (a === b) return a.length >= 3;
  const n = Math.min(5, a.length, b.length);
  return n >= 4 && a.slice(0, n) === b.slice(0, n);
}

function findMaterial(tokens: readonly Token[], vocabulary: readonly MaterialVocabulary[]): string | null {
  let best: { id: string; score: number } | null = null;
  for (const m of vocabulary) {
    const words = m.names.flatMap((name) => tokenize(name).flatMap((t) => t.skels));
    const score = tokens.filter((t) => words.some((w) => tokenIs(t, (s) => wordsMatch(s, w)))).length;
    if (score > 0 && (!best || score > best.score)) best = { id: m.id, score };
  }
  return best?.id ?? null;
}

function findDay(tokens: readonly Token[]): 'today' | 'tomorrow' | null {
  for (const t of tokens) {
    if (tokenIs(t, (s) => s.startsWith('ZAVTR') || s.startsWith('ERTEN') || s === 'TOMOROV'))
      return 'tomorrow';
    if (tokenIs(t, (s) => s.startsWith('SEGODN') || s.startsWith('BUGIN') || s === 'TODAI')) return 'today';
  }
  return null;
}

function findTime(tokens: readonly Token[]): string | null {
  for (const { raw } of tokens) {
    const hm = /^(\d{1,2})[:.](\d{2})$/.exec(raw);
    const h = hm ? Number(hm[1]) : /^\d{1,2}$/.test(raw) ? Number(raw) : null;
    const m = hm ? Number(hm[2]) : 0;
    if (h !== null && h <= 23 && m <= 59)
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return null;
}

function parseBooking(rest: readonly Token[], ctx: SmsContext): SmsCommand {
  const found = findPlate(rest);
  const others = rest.filter((_, i) => !found?.used.has(i));
  return {
    kind: 'book',
    plate: found?.plate ?? null,
    materialId: findMaterial(others, ctx.materials ?? []),
    day: findDay(others),
    time: findTime(others),
  };
}

// ───────────────────────────── Точка входа ─────────────────────────────

const MENU_OPTIONS: Readonly<Record<string, 1 | 2 | 3>> = { 1: 1, 2: 2, 3: 3 };

/** Цифровые ответы: «1» — еду, «2 [мин]» — опаздываю, «3» — поломка, «0» — помощь. */
function numericCommand(tokens: readonly Token[], ctx: SmsContext): SmsCommand | null {
  const first = tokens[0]?.raw;
  if (first === undefined || !/^\d$/.test(first)) return null;
  const option = MENU_OPTIONS[first];
  if (ctx.menuOpen && tokens.length === 1 && option !== undefined) return { kind: 'choose', option };
  switch (first) {
    case '0':
      return { kind: 'help' };
    case '1':
      return { kind: 'confirm' };
    case '2':
      return { kind: 'late', minutes: parseDelayMinutes(tokens.slice(1)) };
    case '3':
      return { kind: 'breakdown' };
    default:
      return null;
  }
}

export function parseSmsCommand(text: string, ctx: SmsContext = { menuOpen: false }): SmsCommand {
  const trimmed = text.trim();
  if (/^\?+$/.test(trimmed)) return { kind: 'status' };
  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return { kind: 'unknown', text: trimmed };

  const numeric = numericCommand(tokens, ctx);
  if (numeric) return numeric;
  if (isCancelPhrase(tokens)) return { kind: 'cancel' };

  const found = findKeyword(tokens);
  if (!found) return trimmed.endsWith('?') ? { kind: 'status' } : { kind: 'unknown', text: trimmed };
  const rest = tokens.slice(found.index + 1);
  switch (found.command) {
    case 'book':
      return parseBooking(rest, ctx);
    case 'late':
      return { kind: 'late', minutes: parseDelayMinutes(rest) };
    case 'confirm':
    case 'breakdown':
    case 'resting':
    case 'status':
    case 'cancel':
    case 'help':
      return { kind: found.command };
  }
}
