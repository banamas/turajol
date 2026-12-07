/**
 * Решение ИИ одной объяснимой фразой (что сделал, почему, какая гарантия), статус словом и иконкой,
 * «Применить / Отклонить» для предложений и «Отменить» для сделанных. Используется в карточке рейса
 * и в списке «ИИ сделал сам».
 */
import type { AiDecisionDTO, AiDecisionKind, AiDecisionStatus, VisitStatus } from '@tz/shared';
import {
  CalendarArrowUp,
  CalendarClock,
  CalendarX2,
  Check,
  ChevronsUp,
  CircleCheck,
  CircleX,
  Hourglass,
  Megaphone,
  Send,
  TimerOff,
  Undo2,
  UserX,
  X,
  type LucideIcon,
} from 'lucide-react';
import { memo } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Button, StatusPill, type Tone } from '@/ui';
import { useDecisionCommand, type DecisionAction } from '../data/actions';
import { canRevert, needsDecision } from '../model/decisions';
import { useDecisionText } from '../text/decisionText';

export const KIND_ICON: Readonly<Record<AiDecisionKind, LucideIcon>> = {
  move_later: CalendarClock,
  offer_earlier: CalendarArrowUp,
  release: CalendarX2,
  call: Megaphone,
  priority: ChevronsUp,
  no_show: UserX,
};

const STATUS_VIEW: Readonly<Record<AiDecisionStatus, { tone: Tone; icon: LucideIcon }>> = {
  suggested: { tone: 'brand', icon: Hourglass },
  offered: { tone: 'info', icon: Send },
  applied: { tone: 'success', icon: CircleCheck },
  rejected: { tone: 'neutral', icon: CircleX },
  declined: { tone: 'neutral', icon: UserX },
  expired: { tone: 'neutral', icon: TimerOff },
  reverted: { tone: 'warning', icon: Undo2 },
};

/** Кнопки решения: применить/отклонить предложение или отменить сделанное. */
export function DecisionButtons({ decision, visitStatus }: { decision: AiDecisionDTO; visitStatus: VisitStatus | undefined }) {
  const t = useT();
  const command = useDecisionCommand();
  const pendingAction = command.isPending ? command.variables?.action : null;
  const run = (action: DecisionAction) => command.mutate({ id: decision.id, visitId: decision.visitId, action });
  if (needsDecision(decision)) {
    return (
      <>
        <Button size="sm" variant="success" icon={<Check aria-hidden="true" />} loading={pendingAction === 'apply'} disabled={command.isPending} onClick={() => run('apply')}>
          {t('dispatcher.decisions.apply')}
        </Button>
        <Button size="sm" variant="secondary" icon={<X aria-hidden="true" />} loading={pendingAction === 'reject'} disabled={command.isPending} onClick={() => run('reject')}>
          {t('dispatcher.decisions.reject')}
        </Button>
      </>
    );
  }
  if (!canRevert(decision, visitStatus)) return null;
  return (
    <Button size="sm" variant="secondary" icon={<Undo2 aria-hidden="true" />} loading={pendingAction === 'revert'} disabled={command.isPending} onClick={() => run('revert')}>
      {t('dispatcher.decisions.revert')}
    </Button>
  );
}

function DecisionRowBase({ decision, visitStatus }: { decision: AiDecisionDTO; visitStatus: VisitStatus | undefined }) {
  const t = useT();
  const f = useFormat();
  const explain = useDecisionText();
  const KindIcon = KIND_ICON[decision.kind];
  const status = STATUS_VIEW[decision.status];
  return (
    <li className="flex gap-2.5 px-3.5 py-2.5">
      <span aria-hidden="true" className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-ink">
        <KindIcon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="text-sm leading-snug text-ink">{explain(decision)}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
          <StatusPill tone={status.tone} icon={status.icon} label={t(`dispatcher.decisions.status.${decision.status}`)} size="sm" />
          <span>{t(decision.by === 'ai' ? 'dispatcher.decisions.by.ai' : 'dispatcher.decisions.by.staff')}</span>
          <time dateTime={new Date(decision.at).toISOString()} className="font-mono">
            {f.time(decision.at)}
          </time>
        </div>
        <div className="flex flex-wrap gap-1.5 empty:hidden">
          <DecisionButtons decision={decision} visitStatus={visitStatus} />
        </div>
      </div>
    </li>
  );
}

export const DecisionRow = memo(DecisionRowBase);
