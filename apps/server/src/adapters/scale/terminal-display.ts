/**
 * Обработка сигнала внутри весового терминала (для симулятора):
 *  - цифровой фильтр — скользящее среднее последних 5 отсчётов (0,5 с при 10 Гц);
 *  - индикация с ценой деления d (20 кг для весов 60 т класса III);
 *  - признак покоя — размах отфильтрованного сигнала за 1 с не больше d.
 * Настоящие терминалы делают то же самое; программный детектор стабилизации в домене
 * проверяет вес строже (окно 3 с, СКО, медиана).
 */
export interface DisplayValue {
  kg: number;
  stable: boolean;
}

export class TerminalDisplay {
  private readonly filterWindow: number[] = [];
  private readonly motionWindow: number[] = [];

  constructor(
    private readonly divisionKg: number,
    private readonly filterSize = 5,
    private readonly motionSize = 10,
  ) {}

  push(rawKg: number): DisplayValue {
    pushBounded(this.filterWindow, rawKg, this.filterSize);
    const filtered = average(this.filterWindow);
    pushBounded(this.motionWindow, filtered, this.motionSize);
    const stable =
      this.motionWindow.length === this.motionSize &&
      Math.max(...this.motionWindow) - Math.min(...this.motionWindow) <= this.divisionKg;
    return { kg: quantize(filtered, this.divisionKg), stable };
  }
}

/** Округление до цены деления; «+ 0» убирает −0, который иначе виден на табло как «-0». */
export function quantize(kg: number, divisionKg: number): number {
  return Math.round(kg / divisionKg) * divisionKg + 0;
}

function pushBounded(window: number[], value: number, size: number): void {
  window.push(value);
  if (window.length > size) window.shift();
}

function average(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}
