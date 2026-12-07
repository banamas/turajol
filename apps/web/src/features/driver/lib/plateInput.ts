/**
 * Как показать набираемый госномер на «пластине»: основная часть («123 ABC») и код региона («02») —
 * в отдельном окошке справа, как на номере образца 2012 г. Работает и с недописанным номером:
 * цифры после букв уходят в окошко региона по мере набора.
 */

export interface PlateInputParts {
  /** Основная часть с пробелами между группами: «123 ABC», «P 0055». */
  main: string;
  /** Код региона, набранный на сейчас (0–2 цифры). */
  region: string;
  /** Набор уже перешёл в окошко региона (курсор — там). */
  regionStarted: boolean;
  /** У этого формата есть окошко региона (у старых номеров 1993 г. — нет). */
  hasRegion: boolean;
}

/** 2012 г.: «123 ABC 02», «123 AB 02», прицепы «23 ADR 02». */
const MODERN = /^(\d{1,3})([A-Z]{0,3})(\d{0,2})$/;
/** Иностранные (жёлтые): «P 0055 02». */
const FOREIGN = /^([A-Z])(\d{4})(\d{0,2})$/;
/** Старые 1993 г.: «A 643 KCG», «A 644 DC» — без окошка региона. */
const OLD = /^([A-Z])(\d{1,3})([A-Z]{0,3})$/;

/** value — уже нормализованный ввод (латиница, без пробелов). */
export function splitPlateInput(value: string): PlateInputParts {
  const modern = MODERN.exec(value);
  if (modern) {
    const [, digits = '', letters = '', region = ''] = modern;
    return {
      main: letters ? `${digits} ${letters}` : digits,
      region,
      regionStarted: region !== '',
      hasRegion: true,
    };
  }
  const foreign = FOREIGN.exec(value);
  if (foreign) {
    const [, letter = '', digits = '', region = ''] = foreign;
    return { main: `${letter} ${digits}`, region, regionStarted: region !== '', hasRegion: true };
  }
  const old = OLD.exec(value);
  if (old) {
    const [, letter = '', digits = '', letters = ''] = old;
    const main = [letter, digits, letters].filter(Boolean).join(' ');
    // «A» или «A64» ещё может оказаться иностранным номером — окошко региона оставляем.
    return { main, region: '', regionStarted: false, hasRegion: letters === '' };
  }
  return { main: value, region: '', regionStarted: false, hasRegion: true };
}
