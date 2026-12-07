/**
 * Печать одного документа поверх экрана: содержимое рендерится в отдельный корень у <body>,
 * а на время печати всё остальное скрыто. Так талон печатается без шапки и панелей весовой,
 * и не нужно открывать новое окно (его блокируют настройки браузера на демо-ноутбуке).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const ROOT_ID = 'tz-print-root';
/** Пауза перед печатью: шрифты и разметка талона успевают примениться. */
const PRINT_DELAY_MS = 100;

const PRINT_CSS = `
@media screen { #${ROOT_ID} { display: none; } }
@media print {
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; }
}`;

export interface PrintPortalProps {
  children: ReactNode;
  /** Печать завершена или отменена — документ можно убрать. */
  onDone: () => void;
}

export function PrintPortal({ children, onDone }: PrintPortalProps) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  // Экран весовой перерисовывается несколько раз в секунду (живой вес): печать запускаем один раз,
  // а не при каждой новой функции onDone.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    const element = document.createElement('div');
    element.id = ROOT_ID;
    document.body.appendChild(element);
    setRoot(element);
    return () => element.remove();
  }, []);

  useEffect(() => {
    if (!root) return;
    const done = () => onDoneRef.current();
    window.addEventListener('afterprint', done, { once: true });
    // Печатаем после того, как браузер отрисовал документ в корне печати.
    const timer = window.setTimeout(() => window.print(), PRINT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', done);
    };
  }, [root]);

  if (!root) return null;
  return createPortal(
    <>
      <style>{PRINT_CSS}</style>
      {children}
    </>,
    root,
  );
}
