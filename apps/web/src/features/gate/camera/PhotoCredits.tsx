/**
 * «Фото: Wikimedia Commons» — откуда кадры демо-камер: название, автор, лицензия и ссылка на оригинал
 * для каждого фото библиотеки (CAMERA_PHOTOS). Свободные лицензии требуют указать автора — указываем.
 */
import { CAMERA_PHOTOS } from '@tz/shared';
import { ExternalLink, Images } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, cn, Modal } from '@/ui';
import { BARRIER_PHOTO } from '../lane/barrierPhoto';

/** Название фотобанка — имя собственное, не переводится. */
const SOURCE_NAME = 'Wikimedia Commons';

/** onDark — ссылка под тёмным кадром камеры. */
export function PhotoCredits({ onDark = false }: { onDark?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex items-center gap-1 rounded text-xs underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary',
          onDark ? 'text-white/60 hover:text-white' : 'text-ink-subtle hover:text-ink',
        )}
      >
        <Images aria-hidden="true" className="size-3.5" />
        {t('gate.credits.link', { source: SOURCE_NAME })}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={t('gate.credits.title')}
        description={t('gate.credits.description', { source: SOURCE_NAME })}
        footer={<Button onClick={() => setOpen(false)}>{t('gate.credits.close')}</Button>}
      >
        <ul className="flex flex-col divide-y divide-line">
          {[...CAMERA_PHOTOS, BARRIER_PHOTO].map((photo) => (
            <li key={photo.id} className="flex items-center gap-3 py-2.5">
              <img
                src={photo.file}
                alt=""
                loading="lazy"
                className="h-14 w-20 shrink-0 rounded-md object-cover"
              />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-semibold text-ink">{photo.credit.title}</p>
                <p className="text-ink-muted">
                  {t('gate.credits.line', { author: photo.credit.author, license: photo.credit.license })}
                </p>
              </div>
              <a
                href={photo.credit.source}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary-ink hover:underline"
              >
                {t('gate.credits.source')}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
