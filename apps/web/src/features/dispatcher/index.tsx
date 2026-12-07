/**
 * Фича «Диспетчер» (/dispatcher) — рабочее место диспетчера завода и экран для проектора жюри.
 *
 * Смонтирована внутри AuthScope('dispatcher') → StaffGate → RealtimeProvider → StaffShell (см. App.tsx).
 * Ссылка /dispatcher?visit=<id> сразу открывает карточку рейса — ей могут пользоваться другие экраны.
 * ?kiosk прячет шапку (экран жюри /split).
 */
import { DispatcherScreen } from './DispatcherScreen';
import { VisitDrawerProvider } from './data/visitDrawer';

export default function DispatcherApp() {
  return (
    <VisitDrawerProvider>
      <DispatcherScreen />
    </VisitDrawerProvider>
  );
}
