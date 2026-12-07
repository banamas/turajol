import type { Lang } from '@tz/shared';
import { ChevronDown, Globe } from 'lucide-react';
import { LANG_OPTIONS, useLang, useT } from '@/lib/i18n';
import { cn } from './cn';
import { Segmented, type SegmentedSize } from './Segmented';

export interface LangSwitchProps {
  size?: SegmentedSize;
  tone?: 'default' | 'onDark';
  /** full — «Қазақша / Русский / English» (первый экран водителя), short — «ҚАЗ / РУС / ENG». */
  labels?: 'short' | 'full';
  block?: boolean;
  /** Сообщить наружу (например, сохранить язык в профиле водителя на сервере). */
  onChange?: (lang: Lang) => void;
  className?: string;
}

export function LangSwitch({
  size = 'sm',
  tone = 'default',
  labels = 'short',
  block,
  onChange,
  className,
}: LangSwitchProps) {
  const t = useT();
  const { lang, setLang } = useLang();
  return (
    <Segmented
      label={t('common.lang.label')}
      value={lang}
      onChange={(next) => {
        setLang(next);
        onChange?.(next);
      }}
      size={size}
      tone={tone}
      block={block}
      className={className}
      options={LANG_OPTIONS.map((option) => ({
        value: option.lang,
        lang: option.lang,
        label: labels === 'full' ? option.label : option.short,
        ariaLabel: option.label,
      }))}
    />
  );
}

export interface LangSelectProps {
  tone?: 'default' | 'onDark';
  onChange?: (lang: Lang) => void;
  className?: string;
}

/**
 * Компактный выбор языка для узкой шапки (телефон, планшет): видно «РУС ▾», а список — системный
 * <select>: на телефоне это родное окно выбора, удобное пальцем, и экранный диктор его знает.
 */
export function LangSelect({ tone = 'default', onChange, className }: LangSelectProps) {
  const t = useT();
  const { lang, setLang } = useLang();
  const current = LANG_OPTIONS.find((option) => option.lang === lang) ?? LANG_OPTIONS[0];
  const onDark = tone === 'onDark';
  return (
    <span
      className={cn(
        'relative inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold',
        'has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-amber',
        onDark ? 'bg-white/10 text-white hover:bg-white/15' : 'bg-surface-2 text-ink hover:bg-surface-3',
        className,
      )}
    >
      <Globe aria-hidden="true" className="size-3.5 opacity-80" />
      <span aria-hidden="true" lang={current?.lang}>
        {current?.short}
      </span>
      <ChevronDown aria-hidden="true" className="size-3.5 opacity-70" />
      <select
        aria-label={t('common.lang.label')}
        value={lang}
        onChange={(event) => {
          const next = LANG_OPTIONS.find((option) => option.lang === event.target.value)?.lang;
          if (!next) return;
          setLang(next);
          onChange?.(next);
        }}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      >
        {LANG_OPTIONS.map((option) => (
          <option key={option.lang} value={option.lang} lang={option.lang}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}
