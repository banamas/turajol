/**
 * Большой переключатель «Интернет есть / нет» (слайд 7 питча): показываем жюри, что КПП, камера и весы
 * работают локально, а без интернета меняется только то, что действительно зависит от сети.
 */
import { Globe, WifiOff } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useClock } from '@/lib/store';
import { Card, cn, Switch } from '@/ui';
import type { DemoActions } from './useDemoActions';

export function InternetCard({ actions }: { actions: DemoActions }) {
  const t = useT();
  const online = useClock()?.dto.online ?? true;
  const Icon = online ? Globe : WifiOff;
  return (
    <Card as="section" aria-labelledby="demo-internet-title" className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-2xl',
            online ? 'bg-success-soft text-success-ink' : 'bg-warning-soft text-warning-ink',
          )}
        >
          <Icon className="size-7" />
        </span>
        <div className="min-w-0">
          <h2 id="demo-internet-title" className="text-lg font-extrabold">
            {online ? t('demo.internet.on') : t('demo.internet.off')}
          </h2>
          <p className="text-sm text-ink-muted">
            {online ? t('demo.internet.onHint') : t('demo.internet.offHint')}
          </p>
        </div>
      </div>
      <Switch
        size="lg"
        checked={online}
        disabled={actions.internet.isPending}
        onChange={(value) => actions.internet.mutate(value)}
        label={t('demo.internet.switch')}
      />
    </Card>
  );
}
