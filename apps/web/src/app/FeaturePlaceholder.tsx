import { Construction, House } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { ButtonLink, EmptyState } from '@/ui';

export type FeatureSection = 'driver' | 'dispatcher' | 'gate' | 'scale' | 'report' | 'demo' | 'split';

/** Временный экран раздела, пока владелец фичи не заменил её index.tsx. */
export function FeaturePlaceholder({ section, path }: { section: FeatureSection; path?: string }) {
  const t = useT();
  const name = t(`common.nav.${section}`);
  return (
    <div className="grid flex-1 place-items-center">
      <EmptyState
        size="lg"
        icon={Construction}
        title={t('common.placeholder.title')}
        description={
          <>
            {t('common.placeholder.body', { section: name })}
            {path && <code className="mt-2 block font-mono text-sm text-ink-subtle">{path}</code>}
          </>
        }
        action={
          <ButtonLink to="/" variant="secondary" icon={<House aria-hidden="true" />}>
            {t('common.notFound.home')}
          </ButtonLink>
        }
      />
    </div>
  );
}
