/**
 * Экран диспетчера — одна страница на весь рабочий день и на проектор жюри. Карта — главное,
 * всё лишнее убрано: три главных числа, плоская карта без кнопок слоёв, панель — вкладками.
 *
 * Широкий экран (≥ 1440 px, мониторы диспетчерской и проектор):
 *   ┌──────────── три главных числа · «Записать водителя» · настройки ИИ ─────────────┐
 *   │  ГИС-карта: завод, подъезды, машины вживую          │ [Сейчас][В пути][Склад][Окна]│
 *   │  (поиск, «К заводу», легенда, карточки)             │ Требует решения            │
 *   │                                                     │ Кто следующий              │
 * Ноутбук (1024–1439): то же, панель сворачивается кнопкой у края карты — карта на всю ширину.
 * Планшет и телефон (< 1024): карта на весь экран, числа — одной строкой, разделы панели — во вкладках
 * нижнего листа, карточка выбранной машины — тоже в листе.
 */
import { ChevronLeft, ChevronRight, RefreshCw, ServerCrash } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { MapController, MapInsets } from '@/features/map';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useLang, useT } from '@/lib/i18n';
import { Button, cn, EmptyState, Spinner } from '@/ui';
import { DispatcherDataProvider, useDispatcherData, useSnapshotQuery } from './data/snapshot';
import { VisitDrawer } from './drawer/VisitDrawer';
import { MobileSheet } from './layout/MobileSheet';
import { useLayoutMode, usePanelCollapsed } from './layout/useLayoutMode';
import { DispatcherMap } from './map/DispatcherMap';
import { MapFocusProvider, useMapFocusState, type MapFocusState } from './map/mapFocus';
import { CreateVisitModal } from './modals/CreateVisitModal';
import { SettingsModal } from './modals/SettingsModal';
import { decisionItems } from './model/board';
import { SidePanel } from './side/SidePanel';
import { useAlertToasts } from './side/useAlertToasts';
import { CompactTopLine } from './top/CompactTopLine';
import { TopLine } from './top/TopLine';

type ModalKind = 'create' | 'settings';

/** Тосты о новых тревогах — внутри MapFocusProvider: по кнопке тоста машина показывается на карте. */
function AlertToasts() {
  useAlertToasts();
  return null;
}

/** Кнопка у правого края карты: свернуть панель / вернуть её (с числом решений, если панель скрыта). */
function PanelToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const t = useT();
  const { snapshot } = useDispatcherData();
  const pending = useMemo(() => decisionItems(snapshot.alerts, snapshot.decisions).length, [snapshot.alerts, snapshot.decisions]);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      title={collapsed ? t('dispatcher.panel.show') : t('dispatcher.panel.hide')}
      className="absolute right-0 top-1/2 z-20 flex min-h-20 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-l-xl border border-r-0 border-line bg-surface px-1.5 py-2 text-ink shadow-card hover:bg-surface-2"
    >
      {collapsed ? <ChevronLeft aria-hidden="true" className="size-5" /> : <ChevronRight aria-hidden="true" className="size-5" />}
      <span className="sr-only">{collapsed ? t('dispatcher.panel.show') : t('dispatcher.panel.hide')}</span>
      {collapsed && pending > 0 && <span className="min-w-5 rounded-full bg-danger px-1 text-center text-xs font-bold leading-5 text-white">{pending}</span>}
    </button>
  );
}

/** Широкий экран и ноутбук: числа сверху, карта с «Окнами» и правая панель. */
function DeskLayout({ focus, collapsible, onCreate, onSettings }: { focus: MapFocusState; collapsible: boolean; onCreate: () => void; onSettings: () => void }) {
  const t = useT();
  const [collapsedPref, setCollapsed] = usePanelCollapsed();
  const collapsed = collapsible && collapsedPref;
  return (
    <div className="absolute inset-0 flex flex-col">
      <h1 className="sr-only">{t('dispatcher.screenLabel')}</h1>
      <TopLine onCreate={onCreate} onSettings={onSettings} />
      <div className="flex min-h-0 flex-1 flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <DispatcherMap focus={focus} />
            {collapsible && <PanelToggle collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />}
          </div>
        </div>
        <SidePanel
          className={cn(
            'min-h-0 shrink-0 overflow-hidden border-l border-line bg-surface',
            collapsed ? 'hidden' : 'w-[22rem] min-[1440px]:w-[24rem] 2xl:w-[27rem]',
          )}
        />
      </div>
    </div>
  );
}

/** Телефон и планшет: строка чисел, карта на весь экран, нижний лист с вкладками. */
function TouchLayout({ focus, onCreate, onSettings }: { focus: MapFocusState; onCreate: () => void; onSettings: () => void }) {
  const t = useT();
  const [controller, setController] = useState<MapController | null>(null);
  const [sheetHeight, setSheetHeight] = useState(0);
  const insets = useMemo((): MapInsets => ({ bottom: sheetHeight }), [sheetHeight]);
  const onController = useCallback((instance: MapController | null) => setController(instance), []);
  return (
    <div className="absolute inset-0 flex flex-col">
      <h1 className="sr-only">{t('dispatcher.screenLabel')}</h1>
      <CompactTopLine onCreate={onCreate} onSettings={onSettings} />
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <DispatcherMap focus={focus} touch insets={insets} onController={onController} />
        <MobileSheet focus={focus} controller={controller} onHeight={setSheetHeight} />
      </div>
    </div>
  );
}

/** Всё, что работает со снимком: внутри DispatcherDataProvider. */
function DispatcherLayout() {
  const { lang } = useLang();
  const { data } = useBootstrap();
  const focus = useMapFocusState(data.site, lang);
  const mode = useLayoutMode();
  const [modal, setModal] = useState<ModalKind | null>(null);
  const closeModal = () => setModal(null);
  const openCreate = () => setModal('create');
  const openSettings = () => setModal('settings');

  return (
    <MapFocusProvider api={focus.api}>
      <AlertToasts />
      {/* Обёртка растягивается на остаток окна, содержимое встаёт в неё абсолютно —
          у карты и панели точная высота окна, страница не прокручивается. */}
      <div className="relative flex min-h-[32rem] flex-1 flex-col">
        {mode === 'compact' ? (
          <TouchLayout focus={focus} onCreate={openCreate} onSettings={openSettings} />
        ) : (
          <DeskLayout focus={focus} collapsible={mode === 'medium'} onCreate={openCreate} onSettings={openSettings} />
        )}
        <VisitDrawer />
        <CreateVisitModal open={modal === 'create'} onClose={closeModal} />
        <SettingsModal open={modal === 'settings'} onClose={closeModal} />
      </div>
    </MapFocusProvider>
  );
}

export function DispatcherScreen() {
  const t = useT();
  const describeError = useErrorMessage();
  const query = useSnapshotQuery();

  if (query.data) {
    return (
      <DispatcherDataProvider snapshot={query.data} updatedAt={query.dataUpdatedAt}>
        <DispatcherLayout />
      </DispatcherDataProvider>
    );
  }

  if (query.isError) {
    return (
      <div className="grid flex-1 place-items-center">
        <EmptyState
          size="lg"
          icon={ServerCrash}
          title={t('dispatcher.load.error')}
          description={
            <>
              {t('dispatcher.load.errorBody')}
              <span className="mt-1 block text-sm text-ink-subtle">{describeError(query.error)}</span>
            </>
          }
          action={
            <Button icon={<RefreshCw aria-hidden="true" />} loading={query.isFetching} onClick={() => void query.refetch()}>
              {t('common.actions.retry')}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="grid flex-1 place-items-center py-24 text-primary">
      <Spinner size="lg" label={t('common.state.loading')} />
    </div>
  );
}
