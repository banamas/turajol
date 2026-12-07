/**
 * КПП: /gate — пост охраны (камера, шлагбаум, решения), /gate/plates — печатные таблички для демо.
 * Пост выбирается параметром ?gate=<id> (по умолчанию — первый пост завода).
 * Монтируется внутри <AuthScope audience="gate"> + <RealtimeProvider> + <StaffShell> (см. App.tsx).
 */
import { ScanLine } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { useT } from '@/lib/i18n';
import { EmptyState } from '@/ui';
import { GateScreen } from './GateScreen';
import { PlatesPage } from './plates/PlatesPage';
import { useGateId } from './useGate';

export default function GateApp() {
  const t = useT();
  const gateId = useGateId();
  if (!gateId) return <EmptyState size="lg" icon={ScanLine} title={t('gate.noGates')} />;
  return (
    <Routes>
      <Route index element={<GateScreen key={gateId} gateId={gateId} />} />
      <Route path="plates" element={<PlatesPage gateId={gateId} />} />
    </Routes>
  );
}
