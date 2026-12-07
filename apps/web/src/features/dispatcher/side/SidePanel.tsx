/**
 * Правая панель диспетчера — вкладками, чтобы на экране было одно дело за раз:
 *  - «Сейчас» — что требует решения и кто следующий (открыта всегда по умолчанию);
 *  - «В пути» — кто едет и кто опаздывает;
 *  - «Склад» — какого сырья осталось мало;
 *  - «Окна» — запись по окнам на сегодня.
 * Числа на ярлыках подсказывают, куда заглянуть: красное — срочно.
 */
import { useState, type ReactNode } from 'react';
import { useT, type TKey } from '@/lib/i18n';
import { cn, TabPanel, Tabs, type TabItem } from '@/ui';
import { WindowsList } from '../windows/WindowsList';
import { DecideSection } from './DecideSection';
import { NextSection } from './NextSection';
import { RoadSection } from './RoadSection';
import { StockSection } from './StockSection';
import { CountBadge, useTabCounts, type TabCount } from './tabCounts';

type PanelTab = 'now' | 'road' | 'stock' | 'windows';

const TABS: readonly { value: PanelTab; label: TKey; body: () => ReactNode }[] = [
  {
    value: 'now',
    label: 'dispatcher.sheet.tabs.now',
    body: () => (
      <>
        <DecideSection />
        <NextSection />
      </>
    ),
  },
  { value: 'road', label: 'dispatcher.sheet.tabs.road', body: () => <RoadSection /> },
  { value: 'stock', label: 'dispatcher.sheet.tabs.stock', body: () => <StockSection /> },
  { value: 'windows', label: 'dispatcher.sheet.tabs.windows', body: () => <WindowsList /> },
];

const ID_BASE = 'dispatcher-panel';

export function SidePanel({ className }: { className?: string }) {
  const t = useT();
  const [tab, setTab] = useState<PanelTab>('now');
  const counts = useTabCounts();
  const badges: Record<PanelTab, TabCount | null> = {
    now: { count: counts.decide.count, urgent: counts.decide.urgent },
    road: counts.road.urgent ? counts.road : null,
    stock: counts.stock,
    windows: null,
  };
  const items: TabItem<PanelTab>[] = TABS.map(({ value, label }) => {
    const badge = badges[value];
    return { value, label: t(label), badge: badge ? <CountBadge {...badge} /> : undefined };
  });

  return (
    <aside className={cn('flex flex-col', className)}>
      <Tabs
        items={items}
        value={tab}
        onChange={setTab}
        label={t('dispatcher.sheet.label')}
        idBase={ID_BASE}
        className="shrink-0 border-b border-line px-1 [&>button]:h-11 [&>button]:flex-1 [&>button]:justify-center [&>button]:gap-1.5 [&>button]:px-1"
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {TABS.map(({ value, body }) => (
          <TabPanel key={value} idBase={ID_BASE} value={value} active={tab === value}>
            {body()}
          </TabPanel>
        ))}
      </div>
    </aside>
  );
}
