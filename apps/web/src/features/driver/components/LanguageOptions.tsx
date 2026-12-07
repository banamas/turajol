/**
 * Выбор языка строками списка — в профиле и на шагах первого входа. Названия — самоназвания,
 * каждое со своим lang (так их правильно читает диктор).
 */
import type { Lang } from '@tz/shared';
import { LANG_OPTIONS } from '@/lib/i18n';
import { CheckMark, ListButton, ListGroup } from '../ui';

export interface LanguageOptionsProps {
  value: Lang;
  /** Подпись группы для диктора. */
  label: string;
  onChoose: (lang: Lang) => void;
}

export function LanguageOptions({ value, label, onChoose }: LanguageOptionsProps) {
  return (
    <ListGroup role="radiogroup" label={label}>
      {LANG_OPTIONS.map((option) => {
        const checked = option.lang === value;
        return (
          <ListButton
            key={option.lang}
            role="radio"
            aria-checked={checked}
            lang={option.lang}
            title={option.label}
            trailing={<CheckMark checked={checked} />}
            onClick={() => onChoose(option.lang)}
          />
        );
      })}
    </ListGroup>
  );
}
