/**
 * История нижнего меню — как у Android: «Рейс» — начальный раздел. Уход с него добавляет шаг,
 * переходы между другими разделами его заменяют, возврат на «Рейс» — шаг назад, если «Рейс» лежит
 * под разделом в истории. Так системная «Назад» с «Записей» или «Профиля» ведёт на «Рейс».
 */
import { driverPaths } from '../routes';

/** Что сделать с историей: ничего, шаг назад, новый шаг или замена текущего. */
export type TabMove = 'none' | 'back' | 'push' | 'replace';

const normalize = (path: string) => path.replace(/\/+$/, '') || '/';

/** Касание раздела `to` на адресе `from`; overHome — под текущим разделом в истории лежит «Рейс». */
export function tabMove(from: string, to: string, overHome: boolean): TabMove {
  if (normalize(from) === to) return 'none';
  if (to === driverPaths.home) return overHome ? 'back' : 'replace';
  return normalize(from) === driverPaths.home ? 'push' : 'replace';
}
