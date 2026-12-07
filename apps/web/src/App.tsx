/**
 * Маршруты. Каждая фича — отдельный лениво загружаемый модуль: водитель на бюджетном телефоне
 * не скачивает графики диспетчера и распознавание номеров КПП.
 *
 * Контракт фич: features/<имя>/index.tsx — default export компонента, смонтированного на /<имя>/*.
 * Вложенные экраны фича описывает сама через <Routes> (пути относительные: <Route path="plates" …>).
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { AuthScope, type StaffAudience } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { RealtimeProvider } from '@/lib/realtime';
import { ErrorBoundary, Spinner } from '@/ui';
import { NotFound } from './app/NotFound';
import { StaffGate } from './app/StaffGate';
import { StaffShell, type StaffShellProps } from './app/StaffShell';

const LandingPage = lazy(() => import('@/features/landing'));
const DriverApp = lazy(() => import('@/features/driver'));
const DispatcherApp = lazy(() => import('@/features/dispatcher'));
const GateApp = lazy(() => import('@/features/gate'));
const ScaleApp = lazy(() => import('@/features/scale'));
const ReportApp = lazy(() => import('@/features/report'));
const DemoApp = lazy(() => import('@/features/demo'));
const SplitApp = lazy(() => import('@/features/split'));

function PageLoader() {
  const t = useT();
  return (
    <div className="grid flex-1 place-items-center py-24 text-primary">
      <Spinner size="lg" label={t('common.state.loading')} />
    </div>
  );
}

/** Ошибка или загрузка одного экрана не трогает остальное; при смене адреса ошибка сбрасывается. */
function FeatureBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageLoader />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

function PublicRoute({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <FeatureBoundary>{children}</FeatureBoundary>
    </div>
  );
}

/** Водитель: своя зона авторизации (вход по телефону — внутри фичи), шрифт 18 px, живые обновления. */
function DriverRoute({ children }: { children: ReactNode }) {
  return (
    <AuthScope audience="driver">
      <RealtimeProvider>
        <div className="driver-root flex min-h-dvh flex-col bg-bg">
          <FeatureBoundary>{children}</FeatureBoundary>
        </div>
      </RealtimeProvider>
    </AuthScope>
  );
}

interface StaffRouteProps {
  audience: StaffAudience;
  chrome?: StaffShellProps['chrome'];
  children: ReactNode;
}

/** Персонал: зона роли → вход (в демо — сам) → живые обновления → шапка → экран. */
function StaffRoute({ audience, chrome, children }: StaffRouteProps) {
  return (
    <AuthScope audience={audience}>
      <StaffGate>
        <RealtimeProvider>
          <StaffShell chrome={chrome}>
            <FeatureBoundary>{children}</FeatureBoundary>
          </StaffShell>
        </RealtimeProvider>
      </StaffGate>
    </AuthScope>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <PublicRoute>
              <LandingPage />
            </PublicRoute>
          }
        />
        <Route
          path="/driver/*"
          element={
            <DriverRoute>
              <DriverApp />
            </DriverRoute>
          }
        />
        <Route
          path="/dispatcher/*"
          element={
            <StaffRoute audience="dispatcher">
              <DispatcherApp />
            </StaffRoute>
          }
        />
        <Route
          path="/gate/*"
          element={
            <StaffRoute audience="gate">
              <GateApp />
            </StaffRoute>
          }
        />
        <Route
          path="/scale/*"
          element={
            <StaffRoute audience="scale">
              <ScaleApp />
            </StaffRoute>
          }
        />
        <Route
          path="/report/*"
          element={
            <StaffRoute audience="manager">
              <ReportApp />
            </StaffRoute>
          }
        />
        <Route
          path="/demo/*"
          element={
            <StaffRoute audience="admin">
              <DemoApp />
            </StaffRoute>
          }
        />
        <Route
          path="/split/*"
          element={
            <StaffRoute audience="admin" chrome="none">
              <SplitApp />
            </StaffRoute>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
