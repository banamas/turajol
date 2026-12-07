/**
 * Последовательное выполнение асинхронных задач: одна линия связи — одна команда за раз
 * (модем не умеет две AT-команды одновременно, реле шлагбаума — две команды наперегонки).
 * Ошибка задачи достаётся только её вызывающему и не блокирует очередь.
 */
export class SerialQueue {
  private tail: Promise<void> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
