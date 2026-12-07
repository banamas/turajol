/**
 * Экранные подписи камеры (OSD), как у регистраторов видеонаблюдения: дата и время слева сверху,
 * канал и запись справа сверху, имя камеры слева снизу. Белый моноширинный текст с тёмным контуром —
 * читается и на снегу, и на асфальте.
 *
 * Стоп-кадр (последний кадр события, а не живое изображение) честно отличается от живого: время
 * стоит на моменте кадра, вместо мигающего REC — метка «Стоп-кадр». Иначе затемнённый старый кадр
 * с идущими часами выдавал бы себя за трансляцию.
 */
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';

const OUTLINE = '[text-shadow:0_0_2px_#000,0_0_2px_#000,0_1px_1px_#000]';

/** Дата и время в подписи камеры. */
function OsdTime({ at }: { at: number }) {
  const f = useFormat();
  return (
    <span className="tabular-nums">
      {f.date(at)} {f.timeWithSeconds(at)}
    </span>
  );
}

/** Живые часы: перерисовываются раз в секунду только у живого кадра. */
function LiveTime() {
  return <OsdTime at={usePlantNow(1_000)} />;
}

/** Часы в углу: идут у живого кадра, стоят на времени стоп-кадра, скрыты, если время кадра неизвестно. */
function OsdClock({ frozenAt }: { frozenAt: number | null | undefined }) {
  if (frozenAt === undefined) return <LiveTime />;
  // Пустой span держит канал и метки справа на своём месте.
  return frozenAt === null ? <span /> : <OsdTime at={frozenAt} />;
}

export interface CctvOsdProps {
  name: string;
  /** «CH01» */
  channel: string;
  night: boolean;
  size?: 'md' | 'sm';
  /**
   * Стоп-кадр: на экране последний кадр события, а не живое изображение.
   * Не задано — живой кадр (часы идут, горит REC); число — время кадра; null — время кадра неизвестно (часы скрыты).
   */
  frozenAt?: number | null;
}

export function CctvOsd({ name, channel, night, size = 'md', frozenAt }: CctvOsdProps) {
  const t = useT();
  const frozen = frozenAt !== undefined;
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 flex flex-col justify-between font-mono font-semibold uppercase tracking-wide text-white',
        OUTLINE,
        size === 'md' ? 'p-2.5 text-[13px]' : 'p-1.5 text-[11px]',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <OsdClock frozenAt={frozenAt} />
        <span className="flex items-center gap-2">
          {night && <span className="rounded-sm bg-white/15 px-1">{t('gate.camera.osd.ir')}</span>}
          {frozen ? (
            <span className="rounded-sm bg-white/25 px-1">{t('gate.camera.osd.still')}</span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-full bg-[#ff3b30] shadow-[0_0_4px_#ff3b30] motion-safe:animate-live-dot" />
              {t('gate.camera.osd.rec')}
            </span>
          )}
          <span>{channel}</span>
        </span>
      </div>
      <span className="self-start normal-case">{name}</span>
    </div>
  );
}
