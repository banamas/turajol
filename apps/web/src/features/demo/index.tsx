/**
 * Демо-пульт: /demo. Монтируется внутри <AuthScope audience="admin"> + <RealtimeProvider> + <StaffShell>
 * (см. App.tsx). Эндпоинты /api/demo/* сервер принимает только в демо-режиме.
 */
import { SlidersHorizontal } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { usePlantModel } from '@/lib/plantModel';
import { useT } from '@/lib/i18n';
import { EmptyState } from '@/ui';
import { DemoScreen } from './DemoScreen';

function DemoRoute() {
  const t = useT();
  // В режиме показа пульт не виден в меню, но открывается по прямому адресу (вход администратора по PIN).
  if (!usePlantModel()) {
    return (
      <EmptyState
        size="lg"
        icon={SlidersHorizontal}
        title={t('demo.disabled')}
        description={t('demo.disabledHint')}
      />
    );
  }
  return <DemoScreen />;
}

export default function DemoApp() {
  return (
    <Routes>
      <Route index element={<DemoRoute />} />
    </Routes>
  );
}
