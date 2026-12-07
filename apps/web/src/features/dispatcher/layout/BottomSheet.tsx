/**
 * Нижний лист поверх карты (телефон, планшет): три положения — «шапка» (видны только вкладки),
 * «половина» и «почти весь экран». Тянется за ручку пальцем или мышью и прилипает к ближайшему положению;
 * нажатие на ручку переключает «шапка» ↔ «половина». Высоту видимой части сообщает наружу —
 * карта целится в незакрытую часть экрана.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';

export type SheetSnap = 'peek' | 'half' | 'full';

/** Высота «шапки»: ручка + строка вкладок. */
export const SHEET_PEEK_PX = 100;
/** Над развёрнутым листом остаётся полоса карты — видно, что лист поверх неё. */
const FULL_GAP_PX = 64;
/** Сдвиг пальцем меньше этого — нажатие, а не перетаскивание. */
const TAP_SLOP_PX = 6;

function snapHeight(snap: SheetSnap, container: number): number {
  if (snap === 'peek') return SHEET_PEEK_PX;
  if (snap === 'half') return Math.max(SHEET_PEEK_PX + 120, Math.round(container * 0.5));
  return Math.max(SHEET_PEEK_PX + 120, container - FULL_GAP_PX);
}

function nearestSnap(height: number, container: number): SheetSnap {
  const options: SheetSnap[] = ['peek', 'half', 'full'];
  return options.reduce((best, snap) => (Math.abs(snapHeight(snap, container) - height) < Math.abs(snapHeight(best, container) - height) ? snap : best), 'peek');
}

export interface BottomSheetProps {
  readonly snap: SheetSnap;
  readonly onSnap: (snap: SheetSnap) => void;
  /** Видимая высота листа, px (после прилипания). */
  readonly onHeight?: (height: number) => void;
  readonly label: string;
  /** Строка под ручкой (вкладки) — видна и в свёрнутом положении. */
  readonly header: ReactNode;
  readonly children: ReactNode;
}

export function BottomSheet({ snap, onSnap, onHeight, label, header, children }: BottomSheetProps) {
  const t = useT();
  const rootRef = useRef<HTMLElement>(null);
  const [container, setContainer] = useState(0);
  const [drag, setDrag] = useState<{ startY: number; startH: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const parent = rootRef.current?.parentElement;
    if (!parent) return;
    const update = () => setContainer(parent.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  const resting = snapHeight(snap, container);
  const height = drag ? drag.height : resting;

  useEffect(() => {
    if (container > 0) onHeight?.(Math.min(resting, Math.round(container * 0.5)));
  }, [resting, container, onHeight]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ startY: event.clientY, startH: resting, height: resting });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const next = Math.min(snapHeight('full', container), Math.max(SHEET_PEEK_PX, drag.startH + drag.startY - event.clientY));
    setDrag({ ...drag, height: next });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const moved = Math.abs(drag.startY - event.clientY);
    setDrag(null);
    if (moved < TAP_SLOP_PX) onSnap(snap === 'peek' ? 'half' : 'peek');
    else onSnap(nearestSnap(drag.height, container));
  };

  return (
    <section
      ref={rootRef}
      aria-label={label}
      style={{ height }}
      className={cn(
        'absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-3xl border-t border-line bg-surface shadow-[0_-8px_30px_rgba(11,27,46,0.18)]',
        !drag && 'transition-[height] duration-300 ease-out motion-reduce:transition-none',
      )}
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        className="flex shrink-0 touch-none cursor-grab select-none flex-col items-center pt-2 active:cursor-grabbing"
      >
        {/* Нажатие пальцем обрабатывает onPointerUp выше; с клавиатуры (detail = 0) — сама кнопка. */}
        <button
          type="button"
          aria-label={snap === 'peek' ? t('dispatcher.sheet.expand') : t('dispatcher.sheet.collapse')}
          aria-expanded={snap !== 'peek'}
          onClick={(event) => {
            if (event.detail === 0) onSnap(snap === 'peek' ? 'half' : 'peek');
          }}
          className="flex h-6 w-24 items-center justify-center rounded-full"
        >
          <span aria-hidden="true" className="h-1.5 w-12 rounded-full bg-line-strong" />
        </button>
      </div>
      <div className="shrink-0">{header}</div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </section>
  );
}
