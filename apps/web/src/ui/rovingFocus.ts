import type { KeyboardEvent } from 'react';

const ARROW_STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Клавиатура в группах «один из» (вкладки, сегменты): стрелки, Home, End.
 * Возвращает индекс следующего доступного элемента или null, если клавиша не наша.
 */
export function nextRovingIndex(
  event: KeyboardEvent,
  currentIndex: number,
  isDisabled: (index: number) => boolean,
  count: number,
): number | null {
  const step = ARROW_STEPS[event.key];
  let start: number;
  let direction: number;
  if (step !== undefined) {
    start = currentIndex + step;
    direction = step;
  } else if (event.key === 'Home') {
    start = 0;
    direction = 1;
  } else if (event.key === 'End') {
    start = count - 1;
    direction = -1;
  } else {
    return null;
  }
  for (let i = 0; i < count; i++) {
    const index = (((start + i * direction) % count) + count) % count;
    if (!isDisabled(index)) return index;
  }
  return null;
}
