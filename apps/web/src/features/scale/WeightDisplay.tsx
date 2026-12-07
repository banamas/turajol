/**
 * Табло живого веса: «семисегментные» цифры, как на весовом терминале.
 * Зелёные цифры — вес стабилен и его можно записать, янтарные — колеблется или машина стоит
 * не целиком (перекрыт ИК-луч: число верное, но занижено), красные прочерки — нет связи;
 * словами то же самое говорит состояние весовой рядом (ScaleHero), поэтому цвет здесь не единственный носитель смысла.
 */
import type { ScaleStateDTO } from '@tz/shared';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { SevenSegment } from './SevenSegment';

/** Разрядов на табло: до 999 999 кг, как у терминала на 60 т с запасом. */
const DIGITS = 6;

function displayText(state: ScaleStateDTO | undefined): string {
  if (!state?.online) return '-'.repeat(DIGITS);
  const kg = Math.max(0, Math.round(state.kg));
  return String(kg).slice(-DIGITS).padStart(DIGITS, ' ');
}

export function WeightDisplay({
  state,
  className,
}: {
  state: ScaleStateDTO | undefined;
  className?: string;
}) {
  const t = useT();
  const f = useFormat();
  const online = state?.online ?? false;
  // Стабильное, но заниженное показание (колесо на краю) зелёным не красим: записать его нельзя.
  const stable = online && (state?.stable ?? false) && state?.captureBlock !== 'beam_blocked';
  const label =
    online && state ? t('scale.display.label', { kg: f.kg(state.kg) }) : t('scale.display.offline');

  return (
    <div
      role="group"
      aria-label={t('scale.display.title')}
      className={cn('flex items-end gap-3 rounded-2xl bg-navy-950 p-4 text-white shadow-raised', className)}
    >
      <SevenSegment
        text={displayText(state)}
        tone={!online ? 'red' : stable ? 'green' : 'amber'}
        label={label}
        className="min-w-0 flex-1"
      />
      <span className="pb-1 font-display text-2xl font-extrabold text-white/80 sm:text-4xl">
        {t('common.units.kg')}
      </span>
    </div>
  );
}
