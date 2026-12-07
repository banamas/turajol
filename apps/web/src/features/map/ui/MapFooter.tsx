/**
 * Нижняя строка карты справа: координаты под курсором (°, 5 знаков ≈ 1 м) и источники данных
 * (OpenStreetMap, Protomaps, снимок Esri — когда включён спутник, генплан).
 * Координаты пишутся прямо в DOM — без перерисовки React на каждое движение мыши.
 * На сенсорном экране курсора нет — координаты не показываем, источники — короче.
 */
import { useEffect, useRef, type MutableRefObject } from 'react';
import { INTL_LOCALE, useLang, useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { formatCoordinate } from '../geo/geodesy';
import { SATELLITE_ATTRIBUTION, type BaseLayer } from '../engine/style';

export interface MapFooterProps {
  readonly base: BaseLayer;
  readonly pointerRef: MutableRefObject<(at: readonly [number, number] | null) => void>;
  readonly compact?: boolean;
}

export function MapFooter({ base, pointerRef, compact = false }: MapFooterProps) {
  const t = useT();
  const { lang } = useLang();
  const coordsRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const locale = INTL_LOCALE[lang];
    const labels = { n: t('map.coords.n'), s: t('map.coords.s'), e: t('map.coords.e'), w: t('map.coords.w') };
    pointerRef.current = (at) => {
      const el = coordsRef.current;
      if (!el) return;
      el.textContent = at
        ? `${formatCoordinate(at[1], labels.n, labels.s, locale)}, ${formatCoordinate(at[0], labels.e, labels.w, locale)}`
        : '';
    };
  }, [t, lang, pointerRef]);

  const imagery = base === 'satellite' ? [compact ? 'Esri' : SATELLITE_ATTRIBUTION] : [];
  const sources = ['© OpenStreetMap', ...(compact ? [] : ['Protomaps']), ...imagery, t('map.attribution.site')];

  return (
    <div
      className={cn(
        'pointer-events-none absolute bottom-[var(--tz-map-inset-bottom,0px)] right-0 z-10 flex max-w-full items-center gap-3 rounded-tl-lg bg-surface/85 px-2 py-0.5 text-ink-muted backdrop-blur-sm',
        compact ? 'text-[0.625rem]' : 'text-[0.6875rem]',
      )}
    >
      {!compact && <span ref={coordsRef} aria-label={t('map.coords.label')} className="font-mono tabular-nums empty:hidden" />}
      <span className="truncate">{sources.join(' · ')}</span>
    </div>
  );
}
