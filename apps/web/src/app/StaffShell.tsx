import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { OfflineBanner, TopBar } from '@/ui';

export interface StaffShellProps {
  children: ReactNode;
  /** none — без шапки (экран для жюри сам решает, что показывать). */
  chrome?: 'full' | 'none';
}

/**
 * Каркас рабочих мест персонала: шапка, полоса «нет связи» и <main>, растянутый на оставшуюся высоту
 * (flex-колонка — экран фичи может занять всю высоту через flex-1).
 * ?kiosk в адресе прячет шапку — для планшета на КПП и для окон внутри экрана жюри.
 */
export function StaffShell({ children, chrome = 'full' }: StaffShellProps) {
  const [searchParams] = useSearchParams();
  const showTopBar = chrome === 'full' && !searchParams.has('kiosk');
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {showTopBar && <TopBar />}
      <OfflineBanner />
      <main id="main" className="flex min-h-0 flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}
