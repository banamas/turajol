/**
 * «Эхо» своего нажатия. Ответ на «Опаздываю» водитель видит в листе результата, а сервер в ту же
 * секунду шлёт уведомление о том же (перенос окна / опоздание учтено) — тост поверх листа повторил бы
 * ту же фразу ещё раз. Лист отмечает рейс перед отправкой, а первое такое уведомление по рейсу
 * в ближайшие секунды тостом не показываем (в «Мой рейс» оно всё равно попадёт строкой причины).
 * Если нажатие ушло в очередь без связи — отметку снимаем: ответ придёт позже, и тогда тост нужен.
 */
const ECHO_WINDOW_MS = 20_000;

const expected = new Map<string, number>();

export const actionEcho = {
  expect(visitId: string): void {
    expected.set(visitId, Date.now());
  },
  cancel(visitId: string): void {
    expected.delete(visitId);
  },
  /** Уведомление по рейсу — ответ на нажатие, уже показанное в листе? Отметка срабатывает один раз. */
  consume(visitId: string | null, now: number = Date.now()): boolean {
    if (visitId === null) return false;
    const at = expected.get(visitId);
    if (at === undefined) return false;
    expected.delete(visitId);
    return now - at <= ECHO_WINDOW_MS;
  },
};
