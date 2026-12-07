import { useMemo } from 'react';
import { useOptionalBootstrap } from './bootstrap';
import { createFormatter, DEFAULT_UTC_OFFSET_MIN, type Formatter } from './format';
import { useLang, useT } from './i18n';

/** Форматтер для текущего языка и часового пояса завода. */
export function useFormat(): Formatter {
  const { lang } = useLang();
  const t = useT();
  const utcOffsetMin = useOptionalBootstrap()?.settings.utcOffsetMin ?? DEFAULT_UTC_OFFSET_MIN;
  return useMemo(() => createFormatter({ lang, utcOffsetMin, t }), [lang, utcOffsetMin, t]);
}
