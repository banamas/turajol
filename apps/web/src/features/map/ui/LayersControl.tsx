/**
 * Управление видом карты справа сверху: подложка «Спутник / Схема» (видна сразу, выбор запоминается),
 * 3D-объёмы завода и «Слои» — что показывать поверх. Спутник без интернета недоступен — кнопка выключена,
 * причина — в подсказке и в панели слоёв.
 * Варианты: full — с подписями; dense — узкая карта (ноутбук с панелью): только значки;
 * touch — телефон и планшет: столбик кнопок 44 px, подложка — одна кнопка-переключатель.
 */
import { Box, Layers, Map as MapIcon, Satellite, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn, Switch } from '@/ui';
import type { OverlayGroup } from '../engine/layers';
import type { BaseLayer, OverlayToggles } from '../engine/style';
import type { SatelliteBlock } from '../useMapPreferences';

const GROUPS: readonly OverlayGroup[] = ['trucks', 'routes', 'geofence', 'buildings3d', 'labels'];

export interface LayersControlProps {
  /** Подложка, которая сейчас на карте. */
  readonly base: BaseLayer;
  readonly overlays: OverlayToggles;
  readonly satelliteBlock: SatelliteBlock;
  readonly onBase: (base: BaseLayer) => void;
  readonly onToggle: (group: OverlayGroup, value: boolean) => void;
  readonly variant?: LayersVariant;
}

export type LayersVariant = 'full' | 'dense' | 'touch';

const CHIP = 'inline-flex items-center justify-center gap-1.5 border font-semibold shadow-card transition-colors disabled:cursor-not-allowed disabled:opacity-50';

function ToolButton({
  active,
  variant,
  label,
  icon,
  text,
  disabled,
  onClick,
  pressed,
}: {
  active: boolean;
  variant: LayersVariant;
  label: string;
  icon: ReactNode;
  text?: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={variant !== 'full' || !text ? label : undefined}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        CHIP,
        'rounded-xl text-sm [&_svg]:size-4',
        variant === 'touch' ? 'size-11 [&_svg]:size-5' : variant === 'dense' ? 'size-10' : 'h-10 px-3',
        active ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:bg-surface-2',
      )}
    >
      {icon}
      {variant === 'full' && text}
    </button>
  );
}

/** Подложка: две кнопки рядом (на широком экране) или одна, переключающая на другую (на телефоне). */
function BaseSwitch({ base, satelliteBlock, onBase, variant }: Pick<LayersControlProps, 'base' | 'satelliteBlock' | 'onBase'> & { variant: LayersVariant }) {
  const t = useT();
  const blocked = satelliteBlock !== null;
  const satelliteTitle = blocked ? t(`map.layers.${satelliteBlock}`) : t('map.layers.satelliteHint');
  if (variant === 'touch') {
    const next: BaseLayer = base === 'satellite' ? 'scheme' : 'satellite';
    return (
      <ToolButton
        active={false}
        variant="touch"
        label={next === 'satellite' ? satelliteTitle : t('map.layers.schemeHint')}
        icon={next === 'satellite' ? <Satellite aria-hidden="true" /> : <MapIcon aria-hidden="true" />}
        disabled={next === 'satellite' && blocked}
        onClick={() => onBase(next)}
      />
    );
  }
  const option = (value: BaseLayer, icon: ReactNode, label: string, title: string, disabled: boolean) => (
    <button
      type="button"
      role="radio"
      aria-checked={base === value}
      aria-label={variant === 'dense' ? label : undefined}
      title={title}
      disabled={disabled}
      onClick={() => onBase(value)}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-lg text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-4',
        variant === 'dense' ? 'px-2' : 'px-2.5',
        base === value ? 'bg-navy text-white shadow-sm' : 'text-ink hover:bg-surface-2',
      )}
    >
      {icon}
      {variant === 'full' && label}
    </button>
  );
  return (
    <div role="radiogroup" aria-label={t('map.layers.base')} className="inline-flex h-10 items-center gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-card">
      {option('satellite', <Satellite aria-hidden="true" />, t('map.layers.satellite'), satelliteTitle, blocked)}
      {option('scheme', <MapIcon aria-hidden="true" />, t('map.layers.scheme'), t('map.layers.schemeHint'), false)}
    </div>
  );
}

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

export function LayersControl({ base, overlays, satelliteBlock, onBase, onToggle, variant = 'full' }: LayersControlProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const panelRef = useDismiss(open, () => setOpen(false));

  return (
    <div ref={panelRef} className={cn('relative flex items-start', variant === 'touch' ? 'flex-col gap-2' : 'gap-2')}>
      <BaseSwitch base={base} satelliteBlock={satelliteBlock} onBase={onBase} variant={variant} />
      <ToolButton
        active={overlays.buildings3d}
        pressed={overlays.buildings3d}
        variant={variant}
        label={t('map.layers.buildings3dHint')}
        icon={<Box aria-hidden="true" />}
        text="3D"
        onClick={() => onToggle('buildings3d', !overlays.buildings3d)}
      />
      <ToolButton
        active={open}
        variant={variant}
        label={t('map.layers.title')}
        icon={<Layers aria-hidden="true" />}
        text={t('map.layers.button')}
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <div
          role="dialog"
          aria-label={t('map.layers.title')}
          className={cn('absolute z-30 w-72 max-w-[calc(100vw-5rem)] rounded-2xl border border-line bg-surface p-3 shadow-raised', variant === 'touch' ? 'right-14 top-0' : 'right-0 top-12')}
        >
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">{t('map.layers.title')}</h3>
            <button type="button" onClick={() => setOpen(false)} aria-label={t('common.actions.close')} className="grid size-9 place-items-center rounded-lg text-ink-muted hover:bg-surface-2">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          {satelliteBlock && <p className="mb-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs text-ink-muted">{t(`map.layers.${satelliteBlock}`)}</p>}
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('map.layers.overlays')}</p>
          <div className="flex flex-col gap-2">
            {GROUPS.map((group) => (
              <Switch key={group} checked={overlays[group]} onChange={(value) => onToggle(group, value)} label={t(`map.layers.${group}`)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
