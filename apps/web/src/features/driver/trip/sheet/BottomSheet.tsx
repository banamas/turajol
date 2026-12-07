/**
 * Нижняя шторка поверх карты, как в Яндекс Про: тянется пальцем, после броска докатывается
 * до ближайшего положения (свёрнута / половина / развёрнута). Кнопка этапа закреплена под шторкой
 * и видна в любом положении. Сверху шторка не заходит на плашку статуса (topReserve).
 *
 * Во время перетаскивания React не перерисовывается: сдвиг пишем прямо в style.transform.
 * В развёрнутой шторке тело прокручивается, а тянуть её вниз можно за ручку и строку статуса.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { clampSnap, pickSnap, rubberBand, snapHeights, type SheetSnap, type SnapHeights } from './snap';

export interface BottomSheetProps {
  /** Название шторки для диктора. */
  readonly label: string;
  /** Строка статуса — видна всегда, в том числе в свёрнутой шторке. */
  readonly header: ReactNode;
  /** Тело: факты, действия, шаги рейса. */
  readonly children: ReactNode;
  /** Кнопка этапа под шторкой; null — кнопки нет. */
  readonly footer: ReactNode | null;
  readonly snap: SheetSnap;
  readonly onSnapChange: (snap: SheetSnap) => void;
  /** Сверху занято плашкой статуса, px. */
  readonly topReserve: number;
  /** Сколько снизу закрыто шторкой вместе с кнопкой — для полей карты, px. */
  readonly onCoverChange?: (px: number) => void;
  readonly halfRatio?: number;
  /** Поверх — свой экран системы (вызов, режим вождения): шторку не видно и не слышно, место она держит. */
  readonly hidden?: boolean;
}

/** Высота элемента с живым обновлением (ResizeObserver). */
function useHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setHeight(Math.round(element.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return height;
}

interface DragState {
  readonly id: number;
  readonly startY: number;
  readonly startVisible: number;
  active: boolean;
  samples: { y: number; t: number }[];
}

/** Порог, после которого касание считается перетаскиванием, а не нажатием, px. */
const DRAG_SLOP_PX = 8;
/** Окно для расчёта скорости броска, мс. */
const VELOCITY_WINDOW_MS = 100;
/** После перетаскивания нажатие не срабатывает ещё столько, мс (палец отпустили на кнопке). */
const CLICK_GUARD_MS = 350;

function translateFor(heights: SnapHeights, visible: number): string {
  return `translate3d(0, ${Math.round(heights.full - visible)}px, 0)`;
}

function useSheetDrag(
  sheetRef: RefObject<HTMLDivElement | null>,
  headerRef: RefObject<HTMLDivElement | null>,
  heights: SnapHeights,
  snap: SheetSnap,
  onSnapChange: (snap: SheetSnap) => void,
) {
  const drag = useRef<DragState | null>(null);
  const draggedAt = useRef(0);

  const settle = useCallback(
    (next: SheetSnap) => {
      const sheet = sheetRef.current;
      if (sheet) {
        sheet.style.transition = '';
        sheet.style.transform = translateFor(heights, heights[next]);
      }
      onSnapChange(next);
    },
    [sheetRef, heights, onSnapChange],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    const inHeader = headerRef.current?.contains(target) ?? false;
    // Развёрнутая шторка: тело прокручивается само, тянуть — за ручку и строку статуса.
    if (snap === 'full' && !inHeader) return;
    if (target.closest('input, textarea, select, [data-no-drag]')) return;
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startVisible: heights[snap],
      active: false,
      samples: [{ y: e.clientY, t: e.timeStamp }],
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const sheet = sheetRef.current;
    if (!state || !sheet || e.pointerId !== state.id) return;
    const dy = e.clientY - state.startY;
    if (!state.active) {
      if (Math.abs(dy) < DRAG_SLOP_PX) return;
      state.active = true;
      sheet.setPointerCapture(e.pointerId);
      sheet.style.transition = 'none';
    }
    const visible = rubberBand(state.startVisible - dy, heights.collapsed, heights.full);
    sheet.style.transform = translateFor(heights, visible);
    state.samples.push({ y: e.clientY, t: e.timeStamp });
    while (state.samples.length > 2 && e.timeStamp - state.samples[0]!.t > VELOCITY_WINDOW_MS) state.samples.shift();
  };

  const finish = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = drag.current;
    if (!state || e.pointerId !== state.id) return;
    drag.current = null;
    if (!state.active) return;
    draggedAt.current = performance.now();
    const first = state.samples[0]!;
    const dt = Math.max(1, e.timeStamp - first.t);
    const velocity = cancelled ? 0 : (e.clientY - first.y) / dt;
    const visible = state.startVisible - (e.clientY - state.startY);
    settle(pickSnap(heights, visible, velocity));
  };

  /** Палец отпустили на кнопке после перетаскивания — это не нажатие. */
  const onClickCapture = (e: ReactMouseEvent) => {
    if (performance.now() - draggedAt.current < CLICK_GUARD_MS) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => finish(e, false),
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => finish(e, true),
    onClickCapture,
  };
}

export function BottomSheet({
  label,
  header,
  children,
  footer,
  snap: requested,
  onSnapChange,
  topReserve,
  onCoverChange,
  halfRatio = 0.52,
  hidden = false,
}: BottomSheetProps) {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyInnerRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);

  const container = useHeight(rootRef);
  const headerHeight = useHeight(headerRef);
  const bodyHeight = useHeight(bodyInnerRef);
  const footerHeight = useHeight(footerRef);
  const heights = snapHeights({
    container,
    topReserve,
    footer: footerHeight,
    header: headerHeight,
    content: headerHeight + bodyHeight,
    halfRatio,
  });
  const snap = clampSnap(requested, heights);
  const drag = useSheetDrag(sheetRef, headerRef, heights, snap, onSnapChange);
  const cover = heights[snap] + footerHeight;

  useEffect(() => {
    if (container > 0) onCoverChange?.(cover);
  }, [cover, container, onCoverChange]);

  // Свернули — тело снова с начала: развернув шторку, водитель видит статус и факты, а не середину шагов.
  useEffect(() => {
    if (snap !== 'full') bodyRef.current?.scrollTo({ top: 0 });
  }, [snap]);

  const toggle = () => onSnapChange(snap === 'collapsed' ? 'half' : 'collapsed');
  const ready = container > 0 && headerHeight > 0;
  // Тело видно не целиком (шторка не развёрнута) — низ тела растворяется, а не режет строку пополам.
  const clipped = snap !== 'full' && bodyHeight > heights[snap] - headerHeight + 1;

  return (
    <div ref={rootRef} aria-hidden={hidden || undefined} className={cn('pointer-events-none absolute inset-0 overflow-clip', hidden && 'invisible')}>
      <section
        ref={sheetRef}
        aria-label={label}
        className={cn('drv-sheet pointer-events-auto absolute inset-x-0 flex flex-col', !ready && 'invisible')}
        style={{
          bottom: footerHeight,
          height: heights.full,
          transform: translateFor(heights, heights[snap]),
          touchAction: snap === 'full' ? 'pan-y' : 'none',
        }}
        {...drag}
      >
        <div ref={headerRef} className="shrink-0 touch-none select-none" onClick={snap === 'collapsed' ? toggle : undefined}>
          <button
            type="button"
            aria-expanded={snap !== 'collapsed'}
            aria-label={t(snap === 'collapsed' ? 'driver.trip.sheet.expand' : 'driver.trip.sheet.collapse')}
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
            // Видимая ручка 4 px, а нажать можно на 48 px (половина — поверх строки статуса): по правилу 48 px.
            className="relative z-10 -mb-6 flex h-12 w-full items-start justify-center pt-2"
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-line-strong" />
          </button>
          {header}
        </div>
        <div
          ref={bodyRef}
          className={cn(
            'min-h-0 flex-1 overscroll-contain [scrollbar-width:none]',
            snap === 'full' ? 'overflow-y-auto' : 'overflow-hidden',
            clipped && 'drv-sheet-fade',
          )}
        >
          <div ref={bodyInnerRef}>{children}</div>
        </div>
      </section>
      {/* Обёртка кнопки есть всегда (пустая — нулевой высоты): так её высота меряется и после смены этапа. */}
      <div ref={footerRef} className="drv-sheet-footer pointer-events-auto absolute inset-x-0 bottom-0 z-10 empty:hidden">
        {footer}
      </div>
    </div>
  );
}
