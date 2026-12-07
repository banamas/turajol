/**
 * Общая механика модальных окон (Modal, Sheet): портал, затемнение, ловушка фокуса,
 * Esc закрывает только верхнее окно, блокировка прокрутки страницы, возврат фокуса на место.
 */
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { cn } from './cn';
import { IconButton } from './IconButton';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Стек открытых окон: Esc и ловушка фокуса работают только у верхнего. */
const openDialogs: string[] = [];
let scrollLocks = 0;
let savedOverflow = '';

function lockScroll(): () => void {
  if (scrollLocks === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  return () => {
    scrollLocks -= 1;
    if (scrollLocks === 0) document.body.style.overflow = savedOverflow;
  };
}

function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function useDialogBehavior(
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  dismissible: boolean,
  initialFocusRef?: RefObject<HTMLElement | null>,
): void {
  const id = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDialogs.push(id);
    const unlockScroll = lockScroll();
    (initialFocusRef?.current ?? focusableIn(container)[0] ?? container).focus();

    const isTop = () => openDialogs[openDialogs.length - 1] === id;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === 'Escape' && dismissible) {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusableIn(container);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        container.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = openDialogs.lastIndexOf(id);
      if (index >= 0) openDialogs.splice(index, 1);
      unlockScroll();
      previouslyFocused?.focus();
    };
  }, [containerRef, dismissible, id, initialFocusRef]);
}

export interface DialogBaseProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Кнопки действий внизу окна. */
  footer?: ReactNode;
  /**
   * Можно ли закрыть окно Esc, кликом по фону и крестиком. false — для решений,
   * которые нельзя пропустить (например, подтверждение веса).
   */
  dismissible?: boolean;
  /** Куда поставить фокус при открытии (по умолчанию — первый интерактивный элемент). */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

interface DialogFrameProps extends DialogBaseProps {
  /** Классы раскладки затемнения (где стоит окно). */
  overlayClassName: string;
  /** Классы самого окна. */
  panelClassName: string;
  /** Полоска-ручка сверху (у нижней шторки). */
  handle?: boolean;
}

function DialogPanel({
  onClose,
  title,
  description,
  children,
  footer,
  dismissible = true,
  initialFocusRef,
  overlayClassName,
  panelClassName,
  handle = false,
}: Omit<DialogFrameProps, 'open'>) {
  const t = useT();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useDialogBehavior(panelRef, onClose, dismissible, initialFocusRef);

  return (
    <div className={cn('fixed inset-0 z-50 flex bg-navy-950/60 motion-safe:animate-fade-in', overlayClassName)}>
      {dismissible && <div aria-hidden="true" className="absolute inset-0" onClick={onClose} />}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn('relative flex max-h-full flex-col bg-surface text-ink shadow-raised outline-none', panelClassName)}
      >
        {handle && <span aria-hidden="true" className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-full bg-line-strong" />}
        <header className="flex items-start gap-3 px-5 pb-2 pt-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-xl font-bold leading-snug">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-ink-muted">
                {description}
              </p>
            )}
          </div>
          {dismissible && <IconButton icon={<X />} label={t('common.actions.close')} onClick={onClose} className="-mr-2 -mt-1" />}
        </header>
        {children && (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 last:pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
            {children}
          </div>
        )}
        {footer && (
          <footer className="flex flex-wrap justify-end gap-3 border-t border-line px-5 py-4 pb-safe sm:px-6">{footer}</footer>
        )}
      </div>
    </div>
  );
}

export function DialogFrame({ open, ...rest }: DialogFrameProps) {
  if (!open) return null;
  return createPortal(<DialogPanel {...rest} />, document.body);
}
