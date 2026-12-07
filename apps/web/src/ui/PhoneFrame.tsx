import { BatteryFull, Signal, Wifi } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn } from './cn';

/** Толщина рамки и высота строки состояния — в пикселях «телефона» (до масштабирования). */
const BEZEL = 14;
const STATUS_BAR = 46;

export interface PhoneFrameProps {
  children: ReactNode;
  /** Размер экрана в CSS-пикселях телефона (по умолчанию — типичный смартфон 390×844). */
  width?: number;
  height?: number;
  /**
   * Масштаб: число, либо 'fit' — вписать в родителя (родитель должен иметь размеры,
   * например h-full в flex-колонке экрана для жюри).
   */
  scale?: number | 'fit';
  /** Строка состояния с часами завода и значками сети. */
  statusBar?: boolean;
  /** Подпись для диктора. */
  label?: string;
  className?: string;
}

function useFitScale(enabled: boolean, outerWidth: number, outerHeight: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const update = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setScale(Math.min(1, width / outerWidth, height / outerHeight));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, outerWidth, outerHeight]);
  return { ref, scale };
}

function StatusBar() {
  const f = useFormat();
  const now = usePlantNow(5_000);
  return (
    <div className="relative flex shrink-0 items-center justify-between bg-navy px-7 text-white" style={{ height: STATUS_BAR }}>
      <span className="font-sans text-[15px] font-semibold tabular-nums">{f.time(now)}</span>
      <span aria-hidden="true" className="absolute left-1/2 top-2.5 h-[30px] w-[112px] -translate-x-1/2 rounded-full bg-black" />
      <span aria-hidden="true" className="flex items-center gap-1.5 [&_svg]:size-4">
        <Signal />
        <Wifi />
        <BatteryFull />
      </span>
    </div>
  );
}

/**
 * Реалистичный корпус телефона для экрана жюри (/split): внутрь обычно кладут
 * <iframe src="/driver" className="size-full" /> — у водителя свой документ, свой токен и шрифт 18 px.
 */
export function PhoneFrame({
  children,
  width = 390,
  height = 844,
  scale = 1,
  statusBar = true,
  label,
  className,
}: PhoneFrameProps) {
  const t = useT();
  const outerWidth = width + BEZEL * 2;
  const outerHeight = height + BEZEL * 2;
  const fit = useFitScale(scale === 'fit', outerWidth, outerHeight);
  const factor = scale === 'fit' ? fit.scale : scale;

  const device = (
    <div
      role="group"
      aria-label={label ?? t('common.phone.frame')}
      className="relative rounded-[58px] bg-[#0d1117] shadow-phone ring-1 ring-[#2b323c]"
      style={{ width: outerWidth, height: outerHeight, padding: BEZEL }}
    >
      {/* Боковые кнопки: громкость слева, питание справа. */}
      <span aria-hidden="true" className="absolute -left-[3px] top-[150px] h-[34px] w-[3px] rounded-l bg-[#2b323c]" />
      <span aria-hidden="true" className="absolute -left-[3px] top-[200px] h-[60px] w-[3px] rounded-l bg-[#2b323c]" />
      <span aria-hidden="true" className="absolute -left-[3px] top-[270px] h-[60px] w-[3px] rounded-l bg-[#2b323c]" />
      <span aria-hidden="true" className="absolute -right-[3px] top-[220px] h-[96px] w-[3px] rounded-r bg-[#2b323c]" />
      <div className="relative flex size-full flex-col overflow-hidden rounded-[44px] bg-bg">
        {statusBar && <StatusBar />}
        <div className="relative min-h-0 flex-1">{children}</div>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-1/2 h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-ink/50"
        />
      </div>
    </div>
  );

  if (scale === 'fit') {
    return (
      <div ref={fit.ref} className={cn('relative size-full min-h-0 overflow-hidden', className)}>
        <div
          className="absolute left-1/2 top-1/2"
          style={{ transform: `translate(-50%, -50%) scale(${factor})`, transformOrigin: 'center' } satisfies CSSProperties}
        >
          {device}
        </div>
      </div>
    );
  }

  return (
    <div className={cn('relative shrink-0', className)} style={{ width: outerWidth * factor, height: outerHeight * factor }}>
      <div style={{ transform: `scale(${factor})`, transformOrigin: 'top left' } satisfies CSSProperties}>{device}</div>
    </div>
  );
}
