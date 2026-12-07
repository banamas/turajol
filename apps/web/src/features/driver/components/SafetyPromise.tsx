import { ShieldCheck } from 'lucide-react';
import { useT, type TKey } from '@/lib/i18n';
import type { InstructionKind } from '../model/instruction';
import { Note } from '../ui';

/**
 * «Не потеряю ли я место?» — одно обещание на том этапе, где этот страх сильнее всего:
 * до выезда и в пути — что опоздание не сожжёт запись; на стоянке — что без записи никто не обгонит
 * (обгоны разрушают доверие к очереди сильнее, чем само ожидание, — Ларсон, 1987).
 * Спокойной серой строкой: это обещание, а не статус.
 */
const PROMISE: Partial<Record<InstructionKind, TKey>> = {
  leave_later: 'driver.safety.late',
  leave_now: 'driver.safety.late',
  drive: 'driver.safety.late',
  reslot: 'driver.safety.place',
  wait: 'driver.safety.fair',
  standby: 'driver.safety.fair',
};

export function SafetyPromise({ kind }: { kind: InstructionKind }) {
  const t = useT();
  const key = PROMISE[kind];
  if (key === undefined) return null;
  return (
    <Note icon={ShieldCheck} className="px-1">
      {t(key)}
    </Note>
  );
}
