/**
 * Экран для жюри: /split?view=dispatcher|gate|scale|report.
 * Монтируется внутри <AuthScope audience="admin"> + <RealtimeProvider> + <StaffShell chrome="none"> (см. App.tsx).
 * Тексты — в неймспейсе 'demo' (demo.split.*).
 */
import { Route, Routes } from 'react-router';
import { SplitScreen } from './SplitScreen';

export default function SplitApp() {
  return (
    <Routes>
      <Route index element={<SplitScreen />} />
    </Routes>
  );
}
