/**
 * Весовая: /scale (весы выбираются переключателем или параметром ?scale=wb2).
 * Монтируется внутри <AuthScope audience="scale"> + <RealtimeProvider> + <StaffShell> (см. App.tsx).
 */
import { Scale } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { useT } from '@/lib/i18n';
import { EmptyState } from '@/ui';
import { ScaleScreen } from './ScaleScreen';
import { useScaleSelection } from './useScale';

function ScaleRoute() {
  const t = useT();
  const { scaleId, select } = useScaleSelection();
  if (!scaleId) return <EmptyState size="lg" icon={Scale} title={t('scale.noScales')} />;
  // key: при смене весов сбрасываем выбранный итог и локальные таймеры.
  return <ScaleScreen key={scaleId} scaleId={scaleId} onSelectScale={select} />;
}

export default function ScaleApp() {
  return (
    <Routes>
      <Route index element={<ScaleRoute />} />
    </Routes>
  );
}
