/**
 * Всплывающие уведомления водителя — как баннеры в телефоне: появляются под шапкой экрана (или под
 * плашкой статуса над картой), не перекрывая её, и уходят свайпом вверх или в сторону.
 * Очередь общая с персоналом (lib/toast); общее окно персонала в приложении водителя скрыто (driver.css).
 * На шагах записи старые подсказки убираются при переходе — иначе легли бы на заголовок шага.
 * Крестик и кнопка в подсказке — с зоной касания 48×48, как всё в приложении водителя.
 * Слой — над всем, что приложение кладёт поверх экрана (TOASTS_LAYER): иначе подсказка пряталась бы под вызовом на КПП.
 */
import { CircleCheck, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { useT } from '@/lib/i18n';
import { toast, useToastItems, type ToastItem, type ToastTone } from '@/lib/toast';
import { cn } from '@/ui';

const TONE: Readonly<Record<ToastTone, { icon: LucideIcon; className: string }>> = {
  info: { icon: Info, className: 'bg-primary text-[color:var(--d-on-primary)]' },
  success: { icon: CircleCheck, className: 'bg-success text-white' },
  warning: { icon: TriangleAlert, className: 'bg-warning text-white' },
  danger: { icon: OctagonAlert, className: 'bg-danger text-[color:var(--d-on-danger)]' },
};

/** Сдвиг пальцем, после которого уведомление уходит. */
const SWIPE_AWAY_PX = 64;
/** Отступ под шапкой. */
const GAP_PX = 8;

/**
 * Слой уведомлений: выше шторок и режима вождения (z-50) и полноэкранного вызова на КПП (CallAlert, z-[60]).
 * Под вызовом остальное приложение неактивно (inert на #root), а уведомления живут в body — их можно смахнуть.
 */
const TOASTS_LAYER = 'z-[65]';

/** Шаги записи на окно: при переходе на них старые подсказки убираем. */
const FLOW_PATHS = ['/driver/book', '/driver/reschedule'] as const;
/** Подсказка моложе этого — ответ на только что сделанное действие перед переходом: её оставляем. */
const FRESH_MS = 1_000;

/** Убрать подсказки старше FRESH_MS при переходе на шаг записи. */
function useClearOnFlowStep(items: readonly ToastItem[]): void {
  const { pathname } = useLocation();
  const born = useRef(new Map<number, number>());
  useEffect(() => {
    const now = Date.now();
    const alive = new Set(items.map((item) => item.id));
    for (const id of born.current.keys()) if (!alive.has(id)) born.current.delete(id);
    for (const id of alive) if (!born.current.has(id)) born.current.set(id, now);
  }, [items]);
  useEffect(() => {
    if (!FLOW_PATHS.some((path) => pathname.startsWith(path))) return;
    const now = Date.now();
    for (const [id, at] of born.current) if (now - at > FRESH_MS) toast.dismiss(id);
  }, [pathname]);
}

/** Низ верхней «шапки» экрана: элементы с data-driver-top (шапка экрана, плашка над картой). */
function measureTop(): number {
  let bottom = 0;
  for (const element of document.querySelectorAll<HTMLElement>('[data-driver-top]')) {
    const rect = element.getBoundingClientRect();
    if (rect.height > 0 && rect.top < window.innerHeight / 2) bottom = Math.max(bottom, rect.bottom);
  }
  return Math.round(bottom);
}

function useTopOffset(active: boolean): number {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!active) return;
    const update = () => setTop(measureTop());
    update();
    window.addEventListener('resize', update);
    const timer = window.setInterval(update, 500);
    return () => {
      window.removeEventListener('resize', update);
      window.clearInterval(timer);
    };
  }, [active]);
  return top;
}

interface Drag {
  pointerId: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

function ToastBanner({ item }: { item: ToastItem }) {
  const t = useT();
  const { icon: Icon, className } = TONE[item.tone];
  const drag = useRef<Drag | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [leaving, setLeaving] = useState<null | 'up' | 'left' | 'right'>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(item.duration)) return;
    const timer = window.setTimeout(() => toast.dismiss(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration]);

  useEffect(() => {
    if (leaving === null) return;
    const timer = window.setTimeout(() => toast.dismiss(item.id), 180);
    return () => window.clearTimeout(timer);
  }, [leaving, item.id]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.dx = event.clientX - current.x;
    // Вниз — с сопротивлением: баннер тянется, но не уезжает на экран.
    const dy = event.clientY - current.y;
    current.dy = dy > 0 ? dy * 0.25 : dy;
    setOffset({ x: current.dx, y: current.dy });
  };
  const onPointerUp = () => {
    const current = drag.current;
    drag.current = null;
    setDragging(false);
    if (!current) return;
    if (current.dy < -SWIPE_AWAY_PX / 2) setLeaving('up');
    else if (Math.abs(current.dx) > SWIPE_AWAY_PX) setLeaving(current.dx > 0 ? 'right' : 'left');
    else setOffset({ x: 0, y: 0 });
  };

  let transform = `translate3d(${offset.x}px, ${Math.min(offset.y, 24)}px, 0)`;
  if (leaving === 'up') transform = 'translate3d(0, -140%, 0)';
  else if (leaving === 'left') transform = 'translate3d(-110%, 0, 0)';
  else if (leaving === 'right') transform = 'translate3d(110%, 0, 0)';

  return (
    <div
      role={item.tone === 'danger' ? 'alert' : 'status'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        transform,
        opacity: leaving ? 0 : 1 - Math.min(0.6, Math.abs(offset.x) / 300),
        transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms',
      }}
      className="drv-toast pointer-events-auto w-full max-w-xl cursor-grab select-none"
    >
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-3 pr-2 text-ink shadow-[var(--shadow-raised)]">
        <span aria-hidden="true" className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', className)}>
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 py-0.5">
          <p className="font-semibold leading-snug">{item.title}</p>
          {item.description && <p className="d-caption mt-0.5 text-ink-muted">{item.description}</p>}
          {item.action && (
            <button
              type="button"
              onClick={() => {
                item.action?.onClick();
                toast.dismiss(item.id);
              }}
              className="d-caption -mb-2 mt-0.5 inline-flex min-h-12 items-center font-semibold text-primary-ink"
            >
              {item.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label={t('common.toast.dismiss')}
          onClick={() => setLeaving('up')}
          className="relative grid size-8 shrink-0 place-items-center rounded-full text-ink-subtle before:absolute before:-inset-2.5 before:content-[''] active:bg-surface-2"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {/* Ручка — подсказка, что баннер можно смахнуть. */}
      <span aria-hidden="true" className="mx-auto mt-1 block h-1 w-8 rounded-full bg-line-strong opacity-70" />
    </div>
  );
}

export function DriverToasts() {
  const t = useT();
  const items = useToastItems();
  const top = useTopOffset(items.length > 0);
  useClearOnFlowStep(items);
  return createPortal(
    <section
      data-toast-region
      data-driver-toasts
      aria-label={t('common.toast.region')}
      aria-live="polite"
      style={{ top: Math.max(top, 0) + GAP_PX }}
      className={cn(
        'pointer-events-none fixed inset-x-0 flex flex-col items-center gap-2 px-3',
        TOASTS_LAYER,
        top === 0 && 'pt-[env(safe-area-inset-top)]',
      )}
    >
      {items.map((item) => (
        <ToastBanner key={item.id} item={item} />
      ))}
    </section>,
    document.body,
  );
}
