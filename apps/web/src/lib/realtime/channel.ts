/**
 * Канал между вкладками и iframe одного сайта (BroadcastChannel) в минимальной обёртке:
 * выборы ведущего и раздача событий зависят только от неё, поэтому в тестах её легко подменить.
 * Входящие сообщения — unknown: их пишет и другая версия приложения в соседней вкладке,
 * поэтому получатель сам проверяет форму.
 */

export interface ChannelPort {
  /** Сообщение получат все остальные участники канала (себе — нет), асинхронно. */
  post(message: unknown): void;
  close(): void;
}

export type OpenChannel = (name: string, onMessage: (message: unknown) => void) => ChannelPort;

/** BroadcastChannel браузера; null — его нет (старый Safari до 15.4). */
export function browserChannel(): OpenChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return (name, onMessage) => {
    const channel = new BroadcastChannel(name);
    let closed = false;
    channel.onmessage = (event: MessageEvent<unknown>) => onMessage(event.data);
    return {
      post(message) {
        // После close() postMessage бросает InvalidStateError — закрытый канал просто молчит.
        if (!closed) channel.postMessage(message);
      },
      close() {
        closed = true;
        channel.onmessage = null;
        channel.close();
      },
    };
  };
}
