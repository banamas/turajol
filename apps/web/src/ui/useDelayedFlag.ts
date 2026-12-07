import { useEffect, useState } from 'react';

/**
 * true, только если флаг держится дольше delayMs. Короткие провалы связи (переподключение
 * за секунду) не должны мигать баннером и пугать водителя.
 */
export function useDelayedFlag(flag: boolean, delayMs: number): boolean {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!flag) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [flag, delayMs]);
  return flag && delayed;
}
