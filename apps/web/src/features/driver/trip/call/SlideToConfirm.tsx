/**
 * «Свайп — еду на КПП»: подтверждение движением, а не касанием — случайное нажатие в кармане
 * или на стоянке не отправит «Еду». Ползунок тянется вправо; отпустили до конца — подтверждено,
 * раньше — возвращается.
 *
 * Тянуть можно только за ползунок (касание надписи его не двигает). Любое отпускание без подтверждения
 * показывает запасную кнопку «Еду на КПП» (см. slideGesture.ts).
 *
 * Доступность: дорожка — настоящая кнопка. С клавиатуры и экранного диктора (нажатие без указателя)
 * она подтверждает сразу; при появлении вызова фокус — на ней.
 */
import { ChevronsRight } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '@/ui';
import { vibrate } from '../../lib/alertSound';
import { slideOffset, slideRelease, type SlideStart } from './slideGesture';

export interface SlideToConfirmProps {
  readonly label: string;
  /** Подпись для диктора и клавиатуры («Еду на КПП»). */
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly onConfirm: () => void;
  /** Отпустили, не протянув до конца, — показать запасную кнопку. */
  readonly onTapWithoutSlide?: () => void;
  /** Поставить фокус на дорожку при появлении (диалог вызова). */
  readonly autoFocus?: boolean;
}

/** Размер ползунка и поля дорожки, px. */
const KNOB = 56;
const PAD = 4;

export function SlideToConfirm({ label, ariaLabel, disabled = false, onConfirm, onTapWithoutSlide, autoFocus = false }: SlideToConfirmProps) {
  const trackRef = useRef<HTMLButtonElement>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<(SlideStart & { id: number }) | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (autoFocus) trackRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const place = (x: number, animate: boolean) => {
    const knob = knobRef.current;
    if (!knob) return;
    knob.style.transition = animate ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    knob.style.transform = `translate3d(${x}px, 0, 0)`;
  };

  const confirm = () => {
    if (disabled || done) return;
    setDone(true);
    vibrate([30, 40, 30]);
    onConfirm();
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || done) return;
    const track = trackRef.current;
    if (!track) return;
    const onKnob = knobRef.current?.contains(e.target as Node) ?? false;
    drag.current = { id: e.pointerId, startX: e.clientX, max: track.clientWidth - KNOB - PAD * 2, onKnob };
    track.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state?.onKnob || state.id !== e.pointerId) return;
    place(slideOffset(state, e.clientX), false);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.id !== e.pointerId) return;
    drag.current = null;
    if (slideRelease(state, e.clientX) === 'confirm') {
      place(state.max, true);
      confirm();
      return;
    }
    place(0, true);
    onTapWithoutSlide?.();
  };

  return (
    <button
      ref={trackRef}
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      // Нажатие без указателя (Enter, пробел, диктор) — подтверждение; касание пальцем — нет (см. шапку).
      onClick={(e) => {
        if (e.detail === 0) confirm();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={cn(
        'relative flex h-16 w-full touch-none select-none items-center overflow-hidden rounded-full bg-primary p-1 text-[color:var(--d-on-primary)]',
        'disabled:opacity-60',
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-0 grid place-items-center pl-12 pr-4 text-[1.0625rem] font-semibold', !done && 'drv-slide-hint')}>
        {label}
      </span>
      <span
        ref={knobRef}
        aria-hidden="true"
        className="relative z-10 grid size-14 shrink-0 place-items-center rounded-full bg-surface text-primary-ink shadow-md"
      >
        <ChevronsRight className="size-7" />
      </span>
    </button>
  );
}
