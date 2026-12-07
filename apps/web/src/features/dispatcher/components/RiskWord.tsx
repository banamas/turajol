/**
 * Риск опоздания словом и иконкой («риск опоздания: высокий») — без процентов и вероятностей.
 */
import { CircleAlert, CircleCheck, TriangleAlert, type LucideIcon } from 'lucide-react';
import { lateRisk, type LateRisk } from '@/features/map/trucks/style';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { cn, TONE_TEXT, type Tone } from '@/ui';

const RISK_VIEW: Readonly<Record<LateRisk, { tone: Tone; icon: LucideIcon }>> = {
  low: { tone: 'success', icon: CircleCheck },
  medium: { tone: 'warning', icon: TriangleAlert },
  high: { tone: 'danger', icon: CircleAlert },
};

export function useLateRisk(pLate: number | null): LateRisk | null {
  const { settings } = useBootstrap();
  return pLate === null ? null : lateRisk(pLate, settings.pLateThreshold);
}

/** short — только слово уровня (в строке «Риск опоздания: …» карточки). */
export function RiskWord({ level, short = false, className }: { level: LateRisk; short?: boolean; className?: string }) {
  const t = useT();
  const view = RISK_VIEW[level];
  const word = t(`dispatcher.risk.${level}`);
  return (
    <span className={cn('inline-flex items-center gap-1 font-semibold', TONE_TEXT[view.tone], className)}>
      <view.icon aria-hidden="true" className="size-3.5 shrink-0" />
      {short ? word : t('dispatcher.risk.label', { level: word })}
    </span>
  );
}
