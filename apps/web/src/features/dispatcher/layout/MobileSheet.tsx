/**
 * Нижний лист диспетчера на телефоне и планшете: вкладки «Решения / Очередь / В пути / Склад»
 * с числами на ярлыках — те же разделы, что в правой панели на широком экране. Выбрали машину на карте —
 * лист показывает её карточку (кнопка «Закрыть» возвращает вкладки).
 */
import { useState, type ReactNode } from 'react';
import type { MapController } from '@/features/map';
import { useT, type TKey } from '@/lib/i18n';
import { TabPanel, Tabs, type TabItem } from '@/ui';
import { TruckCard } from '../map/TruckCard';
import type { MapFocusState } from '../map/mapFocus';
import { DecideSection } from '../side/DecideSection';
import { NextSection } from '../side/NextSection';
import { RoadSection } from '../side/RoadSection';
import { StockSection } from '../side/StockSection';
import { CountBadge, useTabCounts } from '../side/tabCounts';
import { BottomSheet, type SheetSnap } from './BottomSheet';

type SheetTab = 'decide' | 'queue' | 'road' | 'stock';

/** Ярлыки без значков: на телефоне 390 px четыре вкладки с числами помещаются в одну строку. */
const TABS: readonly { value: SheetTab; label: TKey; body: () => ReactNode }[] = [
  { value: 'decide', label: 'dispatcher.sheet.tabs.decide', body: () => <DecideSection /> },
  { value: 'queue', label: 'dispatcher.sheet.tabs.queue', body: () => <NextSection /> },
  { value: 'road', label: 'dispatcher.sheet.tabs.road', body: () => <RoadSection /> },
  { value: 'stock', label: 'dispatcher.sheet.tabs.stock', body: () => <StockSection /> },
];

export interface MobileSheetProps {
  readonly focus: MapFocusState;
  readonly controller: MapController | null;
  readonly onHeight: (height: number) => void;
}

export function MobileSheet({ focus, controller, onHeight }: MobileSheetProps) {
  const t = useT();
  const [tab, setTab] = useState<SheetTab>('decide');
  const [snap, setSnap] = useState<SheetSnap>('peek');
  const counts = useTabCounts();
  const { selection, setSelection, followId, setFollowId } = focus;
  const truckId = selection.kind === 'truck' ? selection.visitId : null;
  const [shownTruck, setShownTruck] = useState<string | null>(null);

  // Выбрали машину — лист поднимается до половины и показывает её карточку.
  if (truckId !== shownTruck) {
    setShownTruck(truckId);
    if (truckId && snap === 'peek') setSnap('half');
  }

  const items: TabItem<SheetTab>[] = TABS.map(({ value, label }) => ({ value, label: t(label), badge: <CountBadge {...counts[value]} /> }));

  const pickTab = (value: SheetTab) => {
    setTab(value);
    if (truckId) setSelection({ kind: 'none' });
    if (snap === 'peek') setSnap('half');
  };

  const closeTruck = () => {
    setSelection({ kind: 'none' });
    setFollowId(null);
  };

  return (
    <BottomSheet
      snap={snap}
      onSnap={setSnap}
      onHeight={onHeight}
      label={t('dispatcher.sheet.label')}
      header={<Tabs items={items} value={tab} onChange={pickTab} label={t('dispatcher.sheet.label')} idBase="dispatcher-sheet" className="px-1 [&>button]:h-12 [&>button]:flex-1 [&>button]:justify-center [&>button]:gap-1.5 [&>button]:px-1" />}
    >
      {truckId && controller ? (
        <div className="p-2">
          <TruckCard
            key={truckId}
            visitId={truckId}
            controller={controller}
            following={followId === truckId}
            onFollow={(follow) => setFollowId(follow ? truckId : null)}
            onClose={closeTruck}
            className="w-full shadow-none"
            touch
          />
        </div>
      ) : (
        TABS.map(({ value, body }) => (
          <TabPanel key={value} idBase="dispatcher-sheet" value={value} active={tab === value}>
            {body()}
          </TabPanel>
        ))
      )}
    </BottomSheet>
  );
}
