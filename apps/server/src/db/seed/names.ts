/**
 * Имена водителей демо-мира: казахские, русские (включая немцев, корейцев и украинцев Казахстана)
 * и несколько иностранных водителей из соседних стран. Все — вымышленные сочетания.
 */
import type { Lang } from '@tz/shared';
import type { Rng } from './random';

// prettier-ignore
const KAZAKH_FIRST = [
  'Ерлан', 'Нурлан', 'Бауыржан', 'Асхат', 'Ержан', 'Данияр', 'Серик', 'Марат', 'Талгат', 'Жандос',
  'Айдос', 'Канат', 'Ербол', 'Дастан', 'Нуржан', 'Арман', 'Бекзат', 'Олжас', 'Саят', 'Тимур',
  'Руслан', 'Максат', 'Кайрат', 'Медет', 'Азамат', 'Галым', 'Жанибек', 'Бахтияр', 'Еркебулан', 'Мухтар',
  'Самат', 'Бекжан', 'Аслан', 'Ринат', 'Дамир', 'Алмас', 'Мейрам', 'Аскар', 'Берик', 'Толеген',
];

// prettier-ignore
const KAZAKH_LAST = [
  'Абенов', 'Сейткалиев', 'Жумабаев', 'Ахметов', 'Касымов', 'Бекмуханов', 'Нургалиев', 'Тулегенов',
  'Искаков', 'Мусин', 'Есенов', 'Кенжебаев', 'Смагулов', 'Байжанов', 'Утепов', 'Сарсенбаев',
  'Кожахметов', 'Жаксылыков', 'Аубакиров', 'Темирханов', 'Ибраев', 'Мукашев', 'Шаймерденов', 'Калиев',
  'Садыков', 'Ермеков', 'Байтасов', 'Нуркенов', 'Алибеков', 'Оспанов', 'Рахимов', 'Дуйсенбаев',
  'Сагындыков', 'Амантаев', 'Тлеубаев', 'Ержанов', 'Муратов', 'Боранбаев', 'Исабеков', 'Сулейменов',
  'Жакупов', 'Бейсенов', 'Мамыров', 'Курманов', 'Аширов', 'Нысанбаев', 'Омарбеков', 'Турсынов',
  'Шарипов', 'Кулжанов', 'Ыскаков', 'Тажибаев',
];

// prettier-ignore
const RUSSIAN_FIRST = [
  'Сергей', 'Александр', 'Дмитрий', 'Владимир', 'Андрей', 'Николай', 'Игорь', 'Виктор', 'Евгений', 'Олег',
  'Павел', 'Юрий', 'Алексей', 'Константин', 'Михаил', 'Роман', 'Вадим', 'Геннадий', 'Станислав', 'Артём',
];

// prettier-ignore
const RUSSIAN_LAST = [
  'Ковалёв', 'Петренко', 'Иванов', 'Ким', 'Шевченко', 'Мельников', 'Волков', 'Беккер', 'Соколов', 'Кравченко',
  'Литвинов', 'Морозов', 'Гриценко', 'Цой', 'Фёдоров', 'Зайцев', 'Тарасов', 'Шульц', 'Попов', 'Новиков',
  'Бондаренко', 'Пак', 'Савченко', 'Лысенко',
];

/** Водители из Узбекистана и Кыргызстана: интерфейс на английском, имя латиницей. */
const FOREIGN_NAMES = ['Rustam Karimov', 'Bakyt Usenov', 'Farrukh Aliev', 'Azizbek Tursunov'];

export interface DriverIdentity {
  name: string;
  lang: Lang;
}

/** Уникальные «Имя Фамилия»: фамилии в группе не повторяются, чтобы диспетчер не путал водителей. */
function uniqueNames(rng: Rng, firsts: readonly string[], lasts: readonly string[], count: number): string[] {
  if (count > lasts.length) throw new Error(`Not enough surnames: need ${count}, have ${lasts.length}`);
  const surnames = rng.shuffle(lasts).slice(0, count);
  return surnames.map((last) => `${rng.pick(firsts)} ${last}`);
}

/**
 * Состав по языкам ≈ 55% ru / 40% kk / 5% en: часть казахов предпочитает русский интерфейс,
 * поэтому язык не выводится из имени напрямую.
 */
export function buildDriverIdentities(rng: Rng, total: number): DriverIdentity[] {
  const enCount = Math.min(FOREIGN_NAMES.length, Math.round(total * 0.05));
  const kkCount = Math.round(total * 0.4);
  const russianCount = Math.round(total * 0.26);
  const kazakhCount = total - enCount - russianCount;
  if (kazakhCount < kkCount) throw new Error('Driver mix: not enough Kazakh names for the kk share');

  const kazakh = uniqueNames(rng, KAZAKH_FIRST, KAZAKH_LAST, kazakhCount).map((name, i): DriverIdentity => ({
    name,
    lang: i < kkCount ? 'kk' : 'ru',
  }));
  const russian = uniqueNames(rng, RUSSIAN_FIRST, RUSSIAN_LAST, russianCount).map((name): DriverIdentity => ({
    name,
    lang: 'ru',
  }));
  const foreign = FOREIGN_NAMES.slice(0, enCount).map((name): DriverIdentity => ({ name, lang: 'en' }));
  return rng.shuffle([...kazakh, ...russian, ...foreign]);
}
