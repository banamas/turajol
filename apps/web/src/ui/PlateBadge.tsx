import { detectPlateFormat, formatPlate, normalizePlate } from '@tz/shared';
import { useT } from '@/lib/i18n';
import { cn } from './cn';

export interface PlateParts {
  /** Основная часть: «245 KZA». */
  main: string;
  /** Код региона в отдельном поле справа: «02»; null — у старых и нераспознанных номеров. */
  region: string | null;
}

/** Делит номер на основную часть и код региона — как на настоящей табличке образца 2012 г. */
export function splitPlate(plate: string): PlateParts {
  const normalized = normalizePlate(plate);
  const format = detectPlateFormat(normalized);
  const formatted = formatPlate(normalized);
  if (!format?.pattern.endsWith('RR')) return { main: formatted, region: null };
  return { main: formatted.slice(0, -2).trimEnd(), region: normalized.slice(-2) };
}

export type PlateBadgeSize = 'sm' | 'md' | 'lg' | 'xl';

const FONT_SIZE: Readonly<Record<PlateBadgeSize, string>> = {
  sm: 'text-sm',
  md: 'text-lg',
  lg: 'text-2xl',
  xl: 'text-4xl',
};

/** Упрощённый флаг Казахстана: голубое поле, солнце, степной орёл, орнамент у древка. */
function KzFlag() {
  return (
    <svg viewBox="0 0 30 15" aria-hidden="true" className="h-[0.62em] w-[1.24em]">
      <rect width="30" height="15" fill="#00AFCA" />
      <rect x="1.2" y="0.8" width="1.4" height="13.4" fill="#FEC50C" opacity="0.9" />
      <circle cx="16.5" cy="6.2" r="3" fill="#FEC50C" />
      <path d="M11 10.3c2.2-.9 3.9-.7 5.5.3 1.6-1 3.3-1.2 5.5-.3-1.7 1.4-3.6 1.8-5.5 1.1-1.9.7-3.8.3-5.5-1.1z" fill="#FEC50C" />
    </svg>
  );
}

export interface PlateBadgeProps {
  plate: string;
  size?: PlateBadgeSize;
  className?: string;
}

/**
 * Госномер в виде настоящей казахстанской таблички: белая, чёрная рамка, флаг и «KZ» слева,
 * код региона — в отдельном поле справа. Так охранник и водитель узнают номер с одного взгляда.
 */
export function PlateBadge({ plate, size = 'md', className }: PlateBadgeProps) {
  const t = useT();
  const { main, region } = splitPlate(plate);
  const spoken = region ? `${main} ${region}` : main;
  return (
    <span
      role="img"
      aria-label={t('common.plate.label', { plate: spoken })}
      className={cn(
        'inline-flex shrink-0 items-stretch overflow-hidden rounded-[0.3em] border-[0.11em] border-black bg-white font-mono font-bold uppercase leading-none text-black',
        FONT_SIZE[size],
        className,
      )}
    >
      <span aria-hidden="true" className="flex flex-col items-center justify-center gap-[0.08em] px-[0.22em] py-[0.12em]">
        <KzFlag />
        <span className="font-sans text-[0.42em] font-extrabold tracking-wide text-[#0077A3]">KZ</span>
      </span>
      <span aria-hidden="true" className="flex items-center whitespace-nowrap px-[0.3em] py-[0.22em] tracking-[0.05em]">
        {main}
      </span>
      {region && (
        <span aria-hidden="true" className="flex items-center border-l-[0.09em] border-black px-[0.28em] py-[0.22em] tracking-[0.03em]">
          {region}
        </span>
      )}
    </span>
  );
}
