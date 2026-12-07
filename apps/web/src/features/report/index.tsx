/**
 * Отчёт за смену: /report?date=YYYY-MM-DD&shift=<id> (shift=day-all — за сутки).
 * Монтируется внутри <AuthScope audience="manager"> + <RealtimeProvider> + <StaffShell> (см. App.tsx).
 */
import { Route, Routes } from 'react-router';
import { ReportScreen } from './ReportScreen';

export default function ReportApp() {
  return (
    <Routes>
      <Route index element={<ReportScreen />} />
    </Routes>
  );
}
