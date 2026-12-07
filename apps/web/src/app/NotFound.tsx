import { House, SignpostBig } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { ButtonLink, EmptyState } from '@/ui';

export function NotFound() {
  const t = useT();
  return (
    <main className="grid min-h-dvh place-items-center bg-bg">
      <EmptyState
        size="lg"
        icon={SignpostBig}
        title={t('common.notFound.title')}
        description={t('common.notFound.body')}
        action={
          <ButtonLink to="/" icon={<House aria-hidden="true" />}>
            {t('common.notFound.home')}
          </ButtonLink>
        }
      />
    </main>
  );
}
