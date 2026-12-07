import { describe, expect, it } from 'vitest';
import { parseSmsCommand, type MaterialVocabulary } from '../../src/domain/sms-commands';

const MATERIALS: MaterialVocabulary[] = [
  { id: 'limestone', names: ['Известняк', 'Әктас', 'Limestone'] },
  { id: 'clay', names: ['Глина', 'Саз', 'Clay'] },
  { id: 'coal', names: ['Уголь', 'Көмір', 'Coal'] },
  { id: 'cement_bulk', names: ['Цемент навалом', 'Үйме цемент', 'Bulk cement'] },
  { id: 'cement_bag', names: ['Цемент в мешках', 'Қаптағы цемент', 'Bagged cement'] },
];

const parse = (text: string, menuOpen = false) => parseSmsCommand(text, { menuOpen, materials: MATERIALS });

describe('подтверждение «еду»', () => {
  it.each([
    '1',
    'ЕДУ',
    'еду!',
    '  Еду   дальше ',
    'EDU',
    'edu',
    'EДУ',
    'БАРАМЫН',
    'Барамын',
    'baramyn',
    'ВЫЕХАЛ',
    'ДА',
    'ИӘ',
    'ok',
  ])('«%s» → confirm', (text) => {
    expect(parse(text)).toEqual({ kind: 'confirm' });
  });
});

describe('опоздание', () => {
  it.each([
    ['2', null],
    ['2 40', 40],
    ['2 40мин', 40],
    ['ОПАЗДЫВАЮ 40', 40],
    ['опаздываю на 40 минут', 40],
    ['Опаздываю, 1 час', 60],
    ['опаздываю на час', 60],
    ['ОПАЗДЫВАЮ 1.5', 90],
    ['опаздываю 1:30', 90],
    ['опаздываю на полчаса', 30],
    ['КЕШІГЕМІН 40', 40],
    ['кешигемин 1 сағат', 60],
    ['КЕШІГЕМІН жарты сағат', 30],
    ['keshigemin 25', 25],
    ['opazdyvayu 15', 15],
    ['ЗАДЕРЖИВАЮСЬ', null],
  ])('«%s» → late %s', (text, minutes) => {
    expect(parse(text)).toEqual({ kind: 'late', minutes });
  });
});

describe('поломка, отдых, статус, отмена, помощь', () => {
  it.each(['3', 'ПОЛОМКА', 'поломка!!', 'сломался', 'БҰЗЫЛДЫ', 'бузылды', 'polomka', 'Машина сынды'])(
    '«%s» → breakdown',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'breakdown' });
    },
  );

  it.each(['ОТДЫХАЮ', 'демалып жатырмын', 'otdyhayu'])('«%s» → resting', (text) => {
    expect(parse(text)).toEqual({ kind: 'resting' });
  });

  it.each(['СТАТУС', '?', '??', 'status', 'ҚАЙДА', 'где я?', 'Кезек'])('«%s» → status', (text) => {
    expect(parse(text)).toEqual({ kind: 'status' });
  });

  it.each([
    'ОТМЕНА',
    'отменить',
    'НЕ ПРИЕДУ',
    'HE ПРИЕДУ',
    'не еду',
    'БАС ТАРТУ',
    'бас тартамын',
    'otmena',
    'бармаймын',
  ])('«%s» → cancel', (text) => {
    expect(parse(text)).toEqual({ kind: 'cancel' });
  });

  it.each(['0', 'ПОМОЩЬ', 'помощь', 'КӨМЕК', 'help'])('«%s» → help', (text) => {
    expect(parse(text)).toEqual({ kind: 'help' });
  });
});

describe('выбор варианта в открытом меню', () => {
  it('одиночная цифра — номер варианта, но «2 40» — всё ещё опоздание', () => {
    expect(parse('1', true)).toEqual({ kind: 'choose', option: 1 });
    expect(parse(' 3 ', true)).toEqual({ kind: 'choose', option: 3 });
    expect(parse('2 40', true)).toEqual({ kind: 'late', minutes: 40 });
    expect(parse('ЕДУ', true)).toEqual({ kind: 'confirm' });
  });
});

describe('запись', () => {
  it('номер слитно, материал и день', () => {
    expect(parse('ЗАПИСЬ 245KZA02 известняк завтра')).toEqual({
      kind: 'book',
      plate: '245KZA02',
      materialId: 'limestone',
      day: 'tomorrow',
      time: null,
    });
  });

  it('номер с пробелами и кириллицей, время', () => {
    expect(parse('запись 245 КЗА 02 уголь 14:00')).toEqual({
      kind: 'book',
      plate: '245KZA02',
      materialId: 'coal',
      day: null,
      time: '14:00',
    });
  });

  it('по-казахски и транслитом', () => {
    expect(parse('ЖАЗЫЛУ 245KZA02 көмір ертең')).toMatchObject({
      kind: 'book',
      plate: '245KZA02',
      materialId: 'coal',
      day: 'tomorrow',
    });
    expect(parse('zapis 245kza02 glina segodnya')).toMatchObject({
      kind: 'book',
      plate: '245KZA02',
      materialId: 'clay',
      day: 'today',
    });
  });

  it('ошибка OCR-типа в номере исправляется, цемент в мешках отличается от навала', () => {
    expect(parse('ЗАПИСЬ 245KZAO2 цемент в мешках')).toMatchObject({
      plate: '245KZA02',
      materialId: 'cement_bag',
    });
    expect(parse('ЗАПИСЬ 245KZA02 цемент навалом')).toMatchObject({ materialId: 'cement_bulk' });
  });

  it('без номера — запись с plate = null', () => {
    expect(parse('ЗАПИСЬ')).toEqual({ kind: 'book', plate: null, materialId: null, day: null, time: null });
  });
});

describe('непонятное', () => {
  it('возвращает исходный текст', () => {
    expect(parse('привет как дела')).toEqual({ kind: 'unknown', text: 'привет как дела' });
    expect(parse('   ')).toEqual({ kind: 'unknown', text: '' });
    expect(parse('7')).toEqual({ kind: 'unknown', text: '7' });
  });
});
