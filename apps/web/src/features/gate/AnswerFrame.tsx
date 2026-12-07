/**
 * Рамка главного ответа КПП: крупное слово-решение (цвет + иконка + слово), под ним — почему,
 * справа — служебная строка (шлагбаум, время, кнопка «Скрыть»). Тело — кто у ворот или кнопки решения.
 */
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn, TONE_BORDER, TONE_SOLID, type Tone } from '@/ui';

export interface AnswerFrameProps {
  tone: Tone;
  icon: LucideIcon;
  word: string;
  /** Почему — одна строка простыми словами. */
  reason: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  /** Новое чтение — перерисовываем с анимацией, чтобы смена ответа бросалась в глаза. */
  animationKey?: string;
}

export function AnswerFrame({
  tone,
  icon: Icon,
  word,
  reason,
  aside,
  children,
  animationKey,
}: AnswerFrameProps) {
  return (
    <div
      key={animationKey}
      className={cn(
        'flex flex-col gap-4 rounded-2xl border-2 bg-surface p-4 text-ink shadow-raised sm:p-5',
        animationKey && 'motion-safe:animate-pop-in',
        TONE_BORDER[tone],
      )}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p
          className={cn(
            'inline-flex items-center gap-3 rounded-2xl px-5 py-2.5 font-display text-3xl font-extrabold leading-tight sm:text-4xl',
            TONE_SOLID[tone],
          )}
        >
          <Icon aria-hidden="true" className="size-9 shrink-0" />
          {word}
        </p>
        <p className="min-w-0 flex-1 text-lg font-semibold text-ink sm:text-xl">{reason}</p>
        {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children}
    </div>
  );
}
