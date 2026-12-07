/**
 * Легенда карты: состояние машины — цветная рамка на земле вокруг грузовика (как на карте), всегда вместе
 * со словом и значком «!» у требующих внимания; обозначения объектов генплана и области.
 * Свёрнута в кнопку, чтобы не закрывать карту; раскрывается по нажатию.
 */
import { ListTree, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { STATE_COLORS } from '../engine/palette';
import { TRUCK_TONE_COLOR, TRUCK_TONES, type TruckTone } from '../trucks/style';

/** Грузовик сверху (кабиной вправо) в рамке цвета состояния + «!» у требующих внимания — как на карте. */
export function TruckGlyph({ tone, faded = false }: { tone: TruckTone; faded?: boolean }) {
  const color = TRUCK_TONE_COLOR[tone];
  const badge = tone === 'action' || tone === 'attention';
  return (
    <svg viewBox="0 0 34 22" aria-hidden="true" className="h-[1.375rem] w-[2.125rem] shrink-0" style={{ opacity: faded ? 0.55 : 1 }}>
      <rect x="1.5" y="4" width="29" height="14" rx="4" fill={color} fillOpacity="0.25" stroke="#fff" strokeWidth="2.6" />
      <rect x="1.5" y="4" width="29" height="14" rx="4" fill="none" stroke={color} strokeWidth="1.6" />
      <rect x="5" y="7.6" width="16" height="6.8" rx="0.8" fill="#8A8F95" stroke="#3b4046" strokeWidth="0.5" />
      <rect x="21.6" y="8.4" width="2" height="5.2" fill="#2A2D31" />
      <rect x="23.4" y="7.6" width="4.6" height="6.8" rx="1.3" fill="#EEF0F0" stroke="#3b4046" strokeWidth="0.5" />
      <rect x="27" y="8.3" width="0.9" height="5.4" fill="#26303B" />
      {badge && (
        <g>
          <circle cx="28.5" cy="5.5" r="5" fill="#fff" />
          <circle cx="28.5" cy="5.5" r="4" fill={color} />
          <rect x="27.85" y="2.9" width="1.3" height="3.3" rx="0.65" fill="#fff" />
          <circle cx="28.5" cy="7.6" r="0.75" fill="#fff" />
        </g>
      )}
    </svg>
  );
}

function Swatch({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 16" aria-hidden="true" className="h-4 w-6 shrink-0">
      {children}
    </svg>
  );
}

function Row({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <li className="flex items-center gap-2 text-xs leading-tight text-ink">
      <span className="flex w-[2.125rem] shrink-0 justify-center">{icon}</span>
      <span>{label}</span>
    </li>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <p className="mb-1 mt-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-ink-muted first:mt-0">{children}</p>;
}

export function MapLegend({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={compact ? t('map.legend.show') : undefined}
        title={t('map.legend.show')}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface/95 text-sm font-semibold text-ink shadow-card hover:bg-surface-2',
          compact ? 'size-11' : 'h-9 px-3',
        )}
      >
        <ListTree aria-hidden="true" className={compact ? 'size-5' : 'size-4'} />
        {!compact && t('map.legend.title')}
      </button>
    );
  }

  return (
    <section
      aria-label={t('map.legend.title')}
      className="max-h-[min(34rem,calc(100dvh-12rem))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface/97 p-3 shadow-raised backdrop-blur-sm"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-sm font-bold">{t('map.legend.title')}</h3>
        <button type="button" onClick={() => setOpen(false)} aria-label={t('map.legend.hide')} className="grid size-9 place-items-center rounded-lg text-ink-muted hover:bg-surface-2">
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <Heading>{t('map.legend.trucks')}</Heading>
      <ul className="flex flex-col gap-1">
        {TRUCK_TONES.map((tone) => (
          <Row key={tone} icon={<TruckGlyph tone={tone} />} label={t(`map.legend.tone.${tone}`)} />
        ))}
        <Row icon={<TruckGlyph tone="process" faded />} label={t('map.legend.estimated')} />
        <Row
          icon={
            <Swatch>
              <rect x="2" y="1" width="20" height="14" rx="4" fill="#F2A900" fillOpacity="0.3" stroke="#F2A900" strokeWidth="2" />
            </Swatch>
          }
          label={t('map.legend.selected')}
        />
        <Row
          icon={
            <Swatch>
              <path d="M12 1.5 L18 14 L12 11 L6 14 Z" fill={TRUCK_TONE_COLOR.process} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
            </Swatch>
          }
          label={t('map.legend.arrow')}
        />
        <Row
          icon={
            <Swatch>
              <circle cx="12" cy="8" r="7" fill={TRUCK_TONE_COLOR.attention} stroke="#fff" strokeWidth="1.5" />
              <text x="12" y="10.8" textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff">
                12
              </text>
            </Swatch>
          }
          label={t('map.legend.cluster')}
        />
      </ul>
      <Heading>{t('map.legend.objects')}</Heading>
      <ul className="grid grid-cols-1 gap-1">
        <Row icon={<Swatch><rect x="2" y="6" width="20" height="4" rx="2" fill={STATE_COLORS.action} /></Swatch>} label={t('map.legend.barrierClosed')} />
        <Row icon={<Swatch><rect x="2" y="6" width="20" height="4" rx="2" fill={STATE_COLORS.ok} /></Swatch>} label={t('map.legend.barrierOpen')} />
        <Row icon={<Swatch><rect x="1" y="4" width="22" height="8" fill="#1F5FAE" /></Swatch>} label={t('map.legend.scaleBusy')} />
        <Row icon={<Swatch><rect x="1" y="2" width="22" height="12" fill="#8B95A5" fillOpacity="0.5" stroke="#8B95A5" strokeWidth="1.5" /></Swatch>} label={t('map.legend.bay')} />
        <Row icon={<Swatch><rect x="1" y="2" width="22" height="12" fill="#FDE7B0" stroke="#D97706" strokeDasharray="3 2" strokeWidth="1.5" /></Swatch>} label={t('map.legend.hold')} />
        <Row icon={<Swatch><path d="M1 12 Q12 2 23 12" fill="none" stroke="#1F5FAE" strokeWidth="1.6" strokeDasharray="3 2" /></Swatch>} label={t('map.legend.geofence')} />
        <Row icon={<Swatch><path d="M1 8 H23" stroke="#fff" strokeWidth="6" /><path d="M1 8 H23" stroke="#2F80ED" strokeWidth="3" /><path d="M10 6 L13 8 L10 10" fill="none" stroke="#fff" strokeWidth="1.2" /></Swatch>} label={t('map.legend.route')} />
        <Row icon={<Swatch><path d="M1 8 H23" stroke="#fff" strokeWidth="7" /><path d="M1 8 H23" stroke="#F2A900" strokeWidth="4" /></Swatch>} label={t('map.legend.routeSelected')} />
        <Row icon={<Swatch><circle cx="12" cy="7" r="6" fill="#1F5FAE" stroke="#fff" strokeWidth="1.2" /><path d="M8 10 L10 8 L12 8 L13.5 5.5 L16 5.5 L16 10 Z" fill="#fff" /></Swatch>} label={t('map.legend.originSupplier')} />
        <Row icon={<Swatch><circle cx="12" cy="7" r="6" fill="#0E7490" stroke="#fff" strokeWidth="1.2" /><path d="M8 10.5 V7 L10 5.8 V7 L12 5.8 V7 L13.5 6 V3.5 H15 V10.5 Z" fill="#fff" /></Swatch>} label={t('map.legend.originCustomer')} />
      </ul>
    </section>
  );
}
