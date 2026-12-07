/**
 * Демо-пульт ведущего (/demo). Четыре шага в порядке сценария показа (docs/DEMO.md, раздел c):
 * 1 — время и режим ИИ, 2 — сценарии (и интернет), 3 — живые участники (жюри, кнопочный телефон),
 * 4 — сброс дня и ссылки на экраны. На проекторе 1920 px шаги идут четырьмя колонками слева направо
 * (сценарии — шире остальных), на ноутбуке — двумя, на телефоне-пульте — одной колонкой сверху вниз.
 */
import type { ReactNode } from 'react';
import { useT, type TKey } from '@/lib/i18n';
import { AiModeCard } from './AiModeCard';
import { ClockCard } from './ClockCard';
import { InternetCard } from './InternetCard';
import { CountersCard, LiveVisitsCard, useSnapshot } from './LiveCards';
import { JoinQr, LinksCard } from './LinksCard';
import { ResetCard } from './ResetCard';
import { ScenarioCard } from './ScenarioCard';
import { SmsPhone } from './sms/SmsPhone';
import { useDemoActions } from './useDemoActions';

function Step({ index, title, children }: { index: number; title: TKey; children: ReactNode }) {
  const t = useT();
  const id = `demo-step-${index}`;
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h2
        id={id}
        className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-muted"
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-navy font-mono text-sm text-amber"
        >
          {index}
        </span>
        {t(title)}
      </h2>
      {children}
    </section>
  );
}

export function DemoScreen() {
  const t = useT();
  const actions = useDemoActions();
  const snapshot = useSnapshot().data;
  return (
    // От 1800 px шаг «Сценарии» шире остальных: одиннадцать кнопок встают в две колонки,
    // а не уходят лентой на два экрана вниз.
    <div className="mx-auto grid w-full max-w-[1920px] items-start gap-5 p-3 sm:p-4 lg:grid-cols-2 2xl:grid-cols-4 [@media(min-width:1800px)]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <h1 className="sr-only">{t('demo.title')}</h1>
      <Step index={1} title="demo.steps.time">
        <ClockCard actions={actions} />
        <CountersCard snapshot={snapshot} />
        <AiModeCard actions={actions} />
      </Step>
      <Step index={2} title="demo.steps.scenarios">
        <ScenarioCard actions={actions} snapshot={snapshot} />
        <InternetCard actions={actions} />
      </Step>
      <Step index={3} title="demo.steps.live">
        <JoinQr />
        <LiveVisitsCard snapshot={snapshot} actions={actions} />
        <SmsPhone />
      </Step>
      <Step index={4} title="demo.steps.reset">
        <ResetCard actions={actions} />
        <LinksCard />
      </Step>
    </div>
  );
}
