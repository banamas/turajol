/**
 * Режим автономности ИИ: на демо — «Авто» (DEMO.md, подготовка), на пилоте первые недели —
 * «Предлагать». В любом режиме решения пишутся в журнал и отменяются в один клик.
 * Четыре кнопки сеткой 2×2: длинные названия режимов не помещаются в одну строку узкой колонки пульта.
 */
import { AI_MODES, type AiMode } from '@tz/shared';
import { BrainCircuit } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { Card, CardHeader, cn } from '@/ui';
import type { DemoActions } from './useDemoActions';

export function AiModeCard({ actions }: { actions: DemoActions }) {
  const t = useT();
  const { settings } = useBootstrap();
  // Пока запрос летит, показываем выбранное — настройки придут событием `settings`.
  const mode: AiMode =
    actions.aiMode.isPending && actions.aiMode.variables ? actions.aiMode.variables : settings.aiMode;
  return (
    <Card as="section" aria-labelledby="demo-ai-title">
      <CardHeader
        className="mb-3"
        icon={<BrainCircuit aria-hidden="true" />}
        title={<span id="demo-ai-title">{t('demo.ai.title')}</span>}
      />
      <div role="radiogroup" aria-labelledby="demo-ai-title" className="grid grid-cols-2 gap-2">
        {AI_MODES.map((value) => {
          const active = value === mode;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={actions.aiMode.isPending}
              onClick={() => actions.aiMode.mutate(value)}
              className={cn(
                'min-h-11 rounded-xl border-2 px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-70',
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-line bg-surface text-ink hover:border-primary',
              )}
            >
              {t(`demo.ai.modes.${value}`)}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-ink-muted">{t(`demo.ai.hints.${mode}`)}</p>
    </Card>
  );
}
