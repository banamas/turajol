/**
 * Оболочка вошедшего водителя — как нативное приложение: три раздела в нижнем меню («Рейс» — карта,
 * «Записи», «Профиль»), вложенные экраны поверх них (запись, билет, пропуск, уведомления), фоновые
 * службы (геолокация в рейсе, очередь без связи, живые подсказки) и всплывающие экраны системы
 * (вызов на КПП, режим вождения, вопросы).
 *
 * Меню разделов видно только на корне раздела и прячется на время вызова и режима вождения;
 * его высоту оболочка пишет в CSS-переменную --driver-tabbar-h (карта «Рейса» и экраны не заходят под него).
 *
 * Вкладка «Рейс» (карта) рисуется вне маршрутов и не размонтируется: на других экранах она скрыта,
 * а WebGL, плитки, камера и шторка сохраняются — возвращение на «Рейс» без белого экрана.
 */
import { useEffect, useLayoutEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { BottomNav, TABBAR_HEIGHT } from './components/BottomNav';
import { PromptHost, usePromptKind } from './components/PromptHost';
import { useCurrentVisit } from './hooks/useCurrentVisit';
import { useGpsTracker } from './hooks/useGpsTracker';
import { useLiveFeedback } from './hooks/useLiveFeedback';
import { useNotifications } from './hooks/useNotifications';
import { useOutboxFlusher } from './hooks/useOutboxFlusher';
import { driverPaths } from './routes';
import { AddVehicleScreen } from './screens/AddVehicleScreen';
import { BookedScreen } from './screens/booking/BookedScreen';
import { BookingCargoScreen } from './screens/booking/BookingCargoScreen';
import { BookingMaterialScreen } from './screens/booking/BookingMaterialScreen';
import { BookingSlotScreen } from './screens/booking/BookingSlotScreen';
import { BookingSupplierScreen } from './screens/booking/BookingSupplierScreen';
import { RescheduleScreen } from './screens/booking/RescheduleScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HomeScreen } from './screens/HomeScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { PassScreen } from './screens/PassScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TripScreen } from './screens/TripScreen';

/** Корни разделов нижнего меню — на них меню видно. */
const TAB_ROOTS: ReadonlySet<string> = new Set([driverPaths.home, driverPaths.records, driverPaths.profile]);

function isTabRoot(pathname: string): boolean {
  return TAB_ROOTS.has(pathname.replace(/\/+$/, '') || '/');
}

/** Новый экран открывается с начала, а не с середины прошлой прокрутки. */
function useScrollToTopOnNavigate(pathname: string): void {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
}

/** Высота меню разделов для раскладки экранов (0 — меню скрыто). */
function useTabBarHeight(visible: boolean): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--driver-tabbar-h', visible ? TABBAR_HEIGHT : '0px');
  }, [visible]);
  useLayoutEffect(
    () => () => {
      document.documentElement.style.removeProperty('--driver-tabbar-h');
    },
    [],
  );
}

/** Старые адреса раздела «Записи» (история) ведут туда же, сохраняя запрос. */
function RecordsRedirect() {
  const { search } = useLocation();
  return <Navigate to={`${driverPaths.records}${search}`} replace />;
}

/** Старый шаг «день» — день теперь выбирается на экране окна; груз в адресе сохраняется. */
function DayStepRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/driver/book/slot${search}`} replace />;
}

export function DriverShell() {
  const current = useCurrentVisit();
  const { notifications } = useNotifications();
  const { pathname } = useLocation();
  const visit = current.data?.visit ?? null;
  const prompt = usePromptKind(visit);
  const tabBarVisible = isTabRoot(pathname) && prompt !== 'call' && prompt !== 'driving';
  const onTrip = (pathname.replace(/\/+$/, '') || '/') === driverPaths.home;

  useGpsTracker(visit);
  useOutboxFlusher();
  useLiveFeedback();
  useScrollToTopOnNavigate(pathname);
  useTabBarHeight(tabBarVisible);

  return (
    <>
      <Routes>
        {/* Карта «Рейса» — ниже, вне маршрутов (см. шапку). */}
        <Route index element={null} />
        <Route path="records" element={<HistoryScreen />} />
        <Route path="history" element={<RecordsRedirect />} />
        <Route path="profile" element={<ProfileScreen />} />
        <Route path="pass" element={<PassScreen />} />
        <Route path="notifications" element={<NotificationsScreen />} />
        <Route path="vehicles/new" element={<AddVehicleScreen />} />
        <Route path="book" element={<BookingCargoScreen />} />
        <Route path="book/material" element={<BookingMaterialScreen />} />
        <Route path="book/supplier" element={<BookingSupplierScreen />} />
        <Route path="book/day" element={<DayStepRedirect />} />
        <Route path="book/slot" element={<BookingSlotScreen />} />
        <Route path="book/done/:visitId" element={<BookedScreen />} />
        <Route path="reschedule" element={<RescheduleScreen />} />
        <Route path="trip/:visitId" element={<TripScreen />} />
        <Route path="*" element={<Navigate to={driverPaths.home} replace />} />
      </Routes>
      <HomeScreen active={onTrip} />
      {tabBarVisible && <BottomNav />}
      <PromptHost visit={visit} notifications={notifications} />
    </>
  );
}
